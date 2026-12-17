'use strict';
// Runs the server against a small fake of the Supabase REST and Storage APIs.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const KEY = 'sb_secret_test_key';
const db = new Map(); // id -> row
const objects = new Map(); // key -> { buf, type }
const calls = [];

const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    calls.push(`${req.method} ${url.pathname}`);
    if (req.headers.apikey !== KEY || req.headers.authorization) { res.writeHead(401); return res.end('{"message":"bad key"}'); }
    const json = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(v === undefined ? '' : JSON.stringify(v)); };
    if (url.pathname === '/rest/v1/retro_rooms') {
      if (req.method === 'GET') {
        const rows = [...db.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
        const off = +url.searchParams.get('offset'), lim = +url.searchParams.get('limit');
        return json(200, rows.slice(off, off + lim).map((r) => ({ data: r.data })));
      }
      if (req.method === 'POST') {
        assert.match(req.headers.prefer, /merge-duplicates/);
        for (const r of JSON.parse(body)) db.set(r.id, r);
        return json(201);
      }
      if (req.method === 'DELETE') {
        const ids = /^in\.\((.*)\)$/.exec(url.searchParams.get('id'))[1].split(',').map((s) => s.replace(/"/g, ''));
        ids.forEach((id) => db.delete(id));
        return json(204);
      }
    }
    const m = /^\/storage\/v1\/object\/retro-images(?:\/(.+))?$/.exec(url.pathname);
    if (m) {
      if (req.method === 'POST' && m[1]) { objects.set(m[1], { buf: body, type: req.headers['content-type'] }); return json(200, { Key: m[1] }); }
      if (req.method === 'GET' && m[1]) {
        const o = objects.get(m[1]);
        if (!o) return json(400, { error: 'not_found' });
        res.writeHead(200, { 'Content-Type': o.type });
        return res.end(o.buf);
      }
      if (req.method === 'DELETE' && !m[1]) { JSON.parse(body).prefixes.forEach((k) => objects.delete(k)); return json(200, []); }
    }
    json(404, { message: 'no route' });
  });
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-sb-'));
let mockUrl;
let app;
let base;

before(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mockUrl = `http://127.0.0.1:${mock.address().port}`;
  process.env.SUPABASE_URL = mockUrl + '/';
  process.env.SUPABASE_SERVICE_KEY = KEY;
  process.env.DATA_FILE = path.join(tmp, 'rooms.json');
  app = require('../server');
  await app.ready;
  await new Promise((r) => app.server.listen(0, r));
  base = `127.0.0.1:${app.server.address().port}`;
});
after(async () => {
  app.server.closeAllConnections?.();
  await new Promise((r) => app.server.close(r));
  await new Promise((r) => mock.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
});

const WebSocket = require('ws');
function client(b, roomId, name, ownerToken) {
  const ws = new WebSocket(`ws://${b}/ws`);
  const c = { ws, state: null, errors: [], waiters: [] };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.type === 'state') c.state = m.state; else if (m.message) c.errors.push(m.message);
    c.waiters.splice(0).forEach((f) => f());
  });
  c.send = (type, p = {}) => ws.send(JSON.stringify({ type, ...p }));
  c.ready = new Promise((r) => ws.on('open', () => { c.send('join', { roomId, userId: name + '-user-id', name, ownerToken }); c.waiters.push(r); }));
  return c;
}
const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('rooms and images are written to Supabase and survive a restart', async () => {
  assert.equal(app.store.kind, 'supabase');
  const room = await (await fetch(`http://${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Trwały pokój' }) })).json();
  const anna = client(base, room.id, 'Anna', room.ownerToken);
  await anna.ready;
  anna.send('addCard', { cardId: 'card-note-1', x: 300, y: 300, text: 'Zapisz mnie' });
  anna.send('addCard', { cardId: 'card-img-1', kind: 'image', img: PNG, ar: 1, w: 200, x: 600, y: 300 });
  await settle();
  assert.deepEqual(anna.errors, []);
  await app.store.flush();
  await settle(200); // image upload runs in the background

  const row = db.get(room.id);
  assert.ok(row, 'room row upserted');
  assert.equal(row.data.name, 'Trwały pokój');
  assert.equal(row.data.cards.length, 2);
  const img = row.data.cards.find((c) => c.kind === 'image');
  assert.ok(objects.has(img.imgKey), 'image uploaded to storage');
  assert.equal(objects.get(img.imgKey).type, 'image/png');

  // local disk is only a cache: with the file gone the image comes back from Storage
  fs.rmSync(path.join(tmp, 'img'), { recursive: true, force: true });
  const res = await fetch(`http://${base}${anna.state.cards.find((c) => c.kind === 'image').imgUrl}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await res.arrayBuffer()).length, objects.get(img.imgKey).buf.length);
  anna.ws.close();

  // a fresh server process (as after Render's sleep) loads the room from Supabase
  const port = 20000 + (process.pid % 20000);
  const env = { ...process.env, PORT: String(port), DATA_FILE: path.join(tmp, 'fresh', 'rooms.json') };
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  try {
    for (let i = 0; i < 50 && !out.includes('działa'); i++) await settle();
    assert.match(out, /Wczytano \d+ pokoi \(Supabase\)/);
    const info = await (await fetch(`http://127.0.0.1:${port}/api/rooms/${room.id}`)).json();
    assert.equal(info.name, 'Trwały pokój');
    const bob = client(`127.0.0.1:${port}`, room.id, 'Bob');
    await bob.ready;
    assert.equal(bob.state.cards.length, 2);
    const img2 = await fetch(`http://127.0.0.1:${port}/img/${room.id}/${img.imgKey}`);
    assert.equal(img2.status, 200, 'image fetched from Storage by the fresh server');

    // a change made just before shutdown is written on SIGTERM
    bob.send('addCard', { cardId: 'card-last-1', x: 900, y: 300, text: 'Ostatnia' });
    await settle();
    bob.ws.close();
    const exited = new Promise((r) => child.on('exit', r));
    child.kill('SIGTERM');
    await exited;
    assert.ok(db.get(room.id).data.cards.some((c) => c.id === 'card-last-1'), 'pending change flushed on SIGTERM');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('deleting a room removes its row and images', async () => {
  const room = await (await fetch(`http://${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  const anna = client(base, room.id, 'Anna', room.ownerToken);
  await anna.ready;
  anna.send('addCard', { cardId: 'card-img-2', kind: 'image', img: PNG, ar: 1, w: 200 });
  await settle();
  await app.store.flush();
  await settle(200);
  const key = db.get(room.id).data.cards[0].imgKey;
  assert.ok(objects.has(key));
  anna.send('deleteRoom');
  await settle();
  await app.store.flush();
  await settle(200);
  assert.equal(db.has(room.id), false, 'row deleted');
  assert.equal(objects.has(key), false, 'image deleted');
  anna.ws.close();
});
