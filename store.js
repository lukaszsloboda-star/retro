'use strict';
// Persistence for rooms and images.
// With SUPABASE_URL and SUPABASE_SERVICE_KEY set, rooms go to a Postgres table and images to a private
// Storage bucket, so nothing is lost when the server sleeps, restarts or is redeployed.
// Without them, everything is kept in local files (local development and tests).
// The key is used only here, on the server: browsers never see it.

const fs = require('fs');
const path = require('path');

const TABLE = 'retro_rooms';
const BUCKET = 'retro-images';
const SAVE_DELAY_MS = 1500;

// Accepts the project's API address and also the usual mistakes: the dashboard link,
// a trailing slash or /rest/v1, missing https://, spaces around it.
function normalizeUrl(u) {
  u = (u || '').trim().replace(/^["']|["']$/g, '');
  if (!u) return '';
  const dash = /supabase\.com\/dashboard\/project\/([a-z0-9]+)/i.exec(u);
  if (dash) return `https://${dash[1].toLowerCase()}.supabase.co`;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u.replace(/\/(rest|storage)\/v1.*$/i, '').replace(/\/+$/, '');
}

function createStore({ dataFile, imgDir, supabaseUrl, supabaseKey }) {
  supabaseUrl = normalizeUrl(supabaseUrl);
  supabaseKey = (supabaseKey || '').trim();
  const remote = Boolean(supabaseUrl && supabaseKey);
  const base = remote ? supabaseUrl.replace(/\/+$/, '') : '';
  const authHeaders = remote
    ? { apikey: supabaseKey, ...(supabaseKey.startsWith('eyJ') ? { Authorization: `Bearer ${supabaseKey}` } : {}) }
    : {};

  async function sb(method, url, opts) {
    try {
      return await sbRaw(method, url, opts);
    } catch (e) {
      // "fetch failed" hides the real reason (wrong address, DNS, TLS) in e.cause
      if (e.cause) e.message += ` (${e.cause.code || ''} ${e.cause.message || e.cause}; adres: ${base})`;
      throw e;
    }
  }
  async function sbRaw(method, url, { body, headers = {}, raw = false } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { ...authHeaders, ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (raw) return res;
    if (!res.ok) throw new Error(`Supabase ${method} ${url.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`pod adresem ${base} jest zwykła strona, a nie API Supabase. SUPABASE_URL ma wyglądać tak: https://<identyfikator-projektu>.supabase.co`);
    }
  }

  // ---------- rooms ----------
  async function loadAll() {
    if (!remote) {
      try {
        return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') console.error('Nie udało się wczytać danych:', e.message);
        return [];
      }
    }
    const out = [];
    const page = 200;
    for (let offset = 0; ; offset += page) {
      const rows = await sb('GET', `/rest/v1/${TABLE}?select=data&order=id&limit=${page}&offset=${offset}`);
      for (const r of rows) if (r && r.data && r.data.id) out.push(r.data);
      if (rows.length < page) break;
    }
    return out;
  }

  let getRooms = () => [];
  const dirty = new Set();
  const deleted = new Set();
  let timer = null;
  let running = null;

  function markDirty(id) {
    deleted.delete(id);
    dirty.add(id);
    schedule();
  }
  function markDeleted(id) {
    dirty.delete(id);
    deleted.add(id);
    schedule();
  }
  function schedule(delay = SAVE_DELAY_MS) {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush().catch(() => {});
    }, delay);
  }

  async function writeOnce() {
    if (!dirty.size && !deleted.size) return;
    const ids = [...dirty];
    const gone = [...deleted];
    dirty.clear();
    deleted.clear();
    try {
      if (!remote) {
        fs.mkdirSync(path.dirname(dataFile), { recursive: true });
        const tmp = dataFile + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(getRooms()));
        fs.renameSync(tmp, dataFile);
        return;
      }
      const byId = new Map(getRooms().map((r) => [r.id, r]));
      const rows = ids.map((id) => byId.get(id)).filter(Boolean).map((r) => ({ id: r.id, data: r, updated_at: new Date().toISOString() }));
      for (let i = 0; i < rows.length; i += 20) {
        await sb('POST', `/rest/v1/${TABLE}?on_conflict=id`, { body: rows.slice(i, i + 20), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      }
      if (gone.length) {
        const list = gone.map((id) => `"${id}"`).join(',');
        await sb('DELETE', `/rest/v1/${TABLE}?id=in.(${encodeURIComponent(list)})`, { headers: { Prefer: 'return=minimal' } });
      }
    } catch (e) {
      console.error('Nie udało się zapisać danych:', e.message);
      // keep what failed for the next attempt, unless it changed state in the meantime
      for (const id of ids) if (!deleted.has(id)) dirty.add(id);
      for (const id of gone) if (!dirty.has(id)) deleted.add(id);
      schedule(10000);
      throw e;
    }
  }

  // one write at a time; returns when everything marked so far is written
  async function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    while (running) await running.catch(() => {});
    running = writeOnce();
    try { await running; } finally { running = null; }
  }

  // ---------- images ----------
  // Every image is also kept on local disk, so it can be served at once and quickly.
  // The disk is only a cache when Supabase is used: a missing file is fetched from Storage again.
  const imgPath = (key) => path.join(imgDir, key);
  const pending = new Map(); // key -> upload promise

  function putImage(key, buf, mime) {
    fs.mkdirSync(imgDir, { recursive: true });
    fs.writeFileSync(imgPath(key), buf);
    if (!remote) return;
    const upload = async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await sb('POST', `/storage/v1/object/${BUCKET}/${key}`, { body: buf, headers: { 'Content-Type': mime, 'x-upsert': 'true', 'Cache-Control': 'max-age=31536000' } });
        } catch (e) {
          if (attempt >= 4) return console.error('Nie udało się wysłać obrazka do Supabase:', e.message);
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    };
    const p = upload().finally(() => pending.delete(key));
    pending.set(key, p);
  }

  async function getImage(key) {
    try {
      return await fs.promises.readFile(imgPath(key));
    } catch {}
    if (!remote) return null;
    const res = await sb('GET', `/storage/v1/object/${BUCKET}/${key}`, { raw: true });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    fs.promises.mkdir(imgDir, { recursive: true }).then(() => fs.promises.writeFile(imgPath(key), buf)).catch(() => {});
    return buf;
  }

  function deleteImages(keys) {
    keys = keys.filter(Boolean);
    if (!keys.length) return;
    for (const k of keys) fs.rm(imgPath(k), { force: true }, () => {});
    if (!remote) return;
    Promise.all(keys.map((k) => pending.get(k)))
      .then(() => sb('DELETE', `/storage/v1/object/${BUCKET}`, { body: { prefixes: keys } }))
      .catch((e) => console.error('Nie udało się usunąć obrazków z Supabase:', e.message));
  }

  async function close() {
    await flush().catch(() => {});
    await Promise.all([...pending.values()]);
  }

  return {
    kind: remote ? 'supabase' : 'file',
    loadAll,
    setRoomsSource: (fn) => { getRooms = fn; },
    markDirty,
    markDeleted,
    flush,
    close,
    putImage,
    getImage,
    deleteImages,
  };
}

module.exports = { createStore, normalizeUrl };
