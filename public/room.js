'use strict';
{
const $ = (s) => document.querySelector(s);
const roomId = decodeURIComponent(location.pathname.split('/').pop());
const BOARD = { w: 4000, h: 2600 }; // updated from the room: the board grows
const AREA_W = 2600; // width of the template sections, used for the starting zoom
const PAD = 1200; // empty space (screen px) around the board, so it can always be dragged around
const NOTE_W = 200, NOTE_H = 150;
const COLORS = ['#ffe066', '#ffb3c7', '#b9f0a8', '#a8d8ff', '#ffc38a', '#d4bfff'];
const COLOR_NAMES = ['żółty', 'różowy', 'zielony', 'niebieski', 'pomarańczowy', 'fioletowy'];
const ZONE_COLORS = ['#1a7f37', '#e4002b', '#1f5fbf', '#b26b00', '#6d3fc0', '#0e7c86', '#c2185b', '#555555'];
const STICKER = 84;
const STICKERS = ['👍', '👎', '❤️', '🔥', '🎉', '😂', '😍', '🤔', '😮', '😢', '😡', '🙏', '👏', '💡', '⭐', '✅', '❌', '❓', '⚠️', '🚀', '🐛', '☕', '🍕', '🏆'];
const REACTIONS = ['👍', '❤️', '😂', '🎉', '🤔', '😮', '👏', '🔥'];
const PHASES = [
  { id: 'write', label: 'Pisanie', hint: 'Kliknij dwa razy w tablicę albo „+ Karteczka”. Obrazek wklejasz Cmd + V. Cudze karteczki są zakryte. Gdy skończysz, kliknij „Jestem gotowy/a” w panelu.' },
  { id: 'reveal', label: 'Odkrycie', hint: 'Wszystko widać, razem z autorami. Przeciągajcie karteczki, żeby pogrupować tematy.' },
  { id: 'vote', label: 'Głosowanie', hint: 'Głosuj przyciskami + i − na karteczkach. Wyniki zobaczycie w dyskusji.' },
  { id: 'discuss', label: 'Dyskusja', hint: 'Ranking tematów po prawej. Zapisujcie akcje.' },
];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const rid = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.setAttribute('style', v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
};
const hex = (c, d = '#111111') => (/^#[0-9a-f]{6}$/i.test(c) ? c : d);
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const num = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) % 360; return `hsl(${h} 65% 42%)`; };
const plural = (n) => (n === 1 ? 'głos' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'głosy' : 'głosów');

let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200); }

// ---------- identity ----------
let userId = store.get('retro:userId');
if (!userId || !/^[\w-]{8,40}$/.test(userId)) { userId = rid(16); store.set('retro:userId', userId); }
let ownerToken = store.get('retro:owner:' + roomId) || undefined;
let userName = store.get('retro:name:' + roomId) || '';

// ---------- connection ----------
let ws = null, state = null, clockOffset = 0, retry = 500, gone = false;
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  const t = setTimeout(() => ($('#conn').hidden = false), 1000);
  ws.onopen = () => { clearTimeout(t); $('#conn').hidden = true; retry = 500; ws.send(JSON.stringify({ type: 'join', roomId, userId, name: userName, ownerToken })); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'state') { state = m.state; clockOffset = state.serverNow - Date.now(); render(); }
    else if (m.type === 'owner') { ownerToken = m.token; store.set('retro:owner:' + roomId, m.token); toast('Jesteś teraz prowadzącym'); }
    else if (m.type === 'presence') onPresence(m);
    else if (m.type === 'deleted') showGone();
    else if (m.type === 'error') { if (m.message === 'Pokój nie istnieje') showGone(); else toast(m.message); }
  };
  ws.onclose = () => {
    clearTimeout(t);
    if (gone) return;
    $('#conn').hidden = false;
    setTimeout(connect, retry); retry = Math.min(retry * 2, 8000);
  };
}
function send(type, payload = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ type, ...payload })); return true; }
  toast('Brak połączenia z serwerem'); return false;
}
function showGone() {
  gone = true; ws?.close();
  $('#room').hidden = true; document.querySelector('.tools').hidden = true; $('#notfound').hidden = false;
  document.body.classList.remove('inroom'); $('#rname').textContent = '';
  if ($('#name-dlg').open) $('#name-dlg').close();
}

// presence: our cursor and the note we drag, sent at most once a frame
let pendingPresence = null;
function sendPresence(patch) {
  pendingPresence = { ...(pendingPresence || {}), ...patch };
  if (pendingPresence.queued) return;
  pendingPresence.queued = true;
  requestAnimationFrame(() => {
    const p = pendingPresence; pendingPresence = null;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'presence', cur: p.cur ?? lastCur, drag: p.drag ?? null }));
  });
}
let lastCur = null;
const peers = new Map(); // connId -> {userId, name, cur, drag}
function onPresence(m) {
  if (m.gone) peers.delete(m.connId);
  else peers.set(m.connId, { userId: m.userId, name: m.name, cur: m.cur, drag: m.drag });
  renderCursors(); renderNotes();
}

// ---------- name ----------
async function askName() {
  const res = await fetch('/api/rooms/' + encodeURIComponent(roomId)).catch(() => null);
  if (!res || !res.ok) { showGone(); return false; }
  const info = await res.json();
  $('#name-room').textContent = 'Pokój: ' + info.name;
  $('#rname').textContent = info.name;
  $('#name-in').value = userName || store.get('retro:lastName') || '';
  const d = $('#name-dlg'); d.showModal(); $('#name-in').select();
  return new Promise((resolve) => {
    d.oncancel = (e) => e.preventDefault(); // imię jest wymagane
    $('#name-form').onsubmit = (e) => {
      e.preventDefault();
      const n = clip($('#name-in').value, 40); if (!n) return;
      d.close(); userName = n;
      store.set('retro:name:' + roomId, n); store.set('retro:lastName', n);
      resolve(true);
    };
  });
}

// ---------- dialogs ----------
function editText(title, value) {
  const d = $('#edit-dlg'); $('#edit-h').textContent = title; $('#edit-in').value = value || '';
  d.showModal(); $('#edit-in').focus();
  return new Promise((res) => {
    const done = (v) => { d.close(); res(v); };
    $('#edit-form').onsubmit = (e) => { e.preventDefault(); done(clip($('#edit-in').value, 1000) || null); };
    $('#edit-no').onclick = () => done(null);
    d.oncancel = () => done(null);
  });
}
function ask(title) {
  const d = $('#ask-dlg'); $('#ask-h').textContent = title; d.showModal();
  return new Promise((res) => {
    const done = (v) => { d.close(); res(v); };
    $('#ask-form').onsubmit = (e) => { e.preventDefault(); done(true); };
    $('#ask-no').onclick = () => done(false);
    d.oncancel = () => done(false);
  });
}

// ---------- render ----------
let pickColor = COLORS.includes(store.get('retro:color')) ? store.get('retro:color') : COLORS[0];
let scale = 1, selected = null, editing = null, sideOpen = true, firstState = true;
const phase = () => state?.phase || 'write';
const isFac = () => !!state?.isOwner;

function rememberRoom() {
  let recent = [];
  try { recent = JSON.parse(store.get('retro:recent') || '[]'); } catch {}
  recent = recent.filter((r) => r.id !== roomId);
  recent.unshift({ id: roomId, name: state.name, visitedAt: Date.now() });
  store.set('retro:recent', JSON.stringify(recent.slice(0, 12)));
}

function render() {
  if (!state) return;
  if (firstState) { firstState = false; rememberRoom(); requestAnimationFrame(startView); }
  $('#rname').textContent = state.name;
  document.title = state.name + ' – Retro';
  if (state.board && (state.board.w !== BOARD.w || state.board.h !== BOARD.h)) { BOARD.w = state.board.w; BOARD.h = state.board.h; applyScale(scale); }
  if (!state.isOwner && ownerToken && state.participants.some((p) => p.isOwner)) {
    // facilitation was handed to someone else: the old key no longer works
    ownerToken = undefined; try { localStorage.removeItem('retro:owner:' + roomId); } catch {}
  }
  $('#fac').hidden = !isFac();
  $('#ctrl').hidden = !isFac();
  $('#add-zone').hidden = $('#zsep').hidden = !isFac();
  renderPhases(); renderZones(); renderNotes(); renderSide(); renderTimer(); renderPeople(); renderReady(); renderMusic();
  $('#handover').hidden = !isFac();
}

function renderPeople() {
  const w = phase() === 'write';
  $('#people').replaceChildren(...state.participants.map((p) => el('span', { class: 'chip', style: `background:${hue(p.id)}`, title: [p.isOwner ? 'Prowadzący' : '', w ? (p.ready ? 'Gotowy/a do odkrycia' : 'Jeszcze pisze') : ''].filter(Boolean).join(' · ') },
    (w && p.ready ? '✓ ' : '') + (p.id === state.me.id ? p.name + ' (Ty)' : p.name) + (p.isOwner ? ' ★' : ''))));
  const ids = new Set(state.participants.map((p) => p.id));
  for (const [k, p] of peers) if (!ids.has(p.userId)) peers.delete(k);
}

function renderPhases() {
  const idx = Math.max(0, PHASES.findIndex((p) => p.id === phase()));
  $('#phases').replaceChildren(...PHASES.map((p, i) => el('li', {
    class: (i === idx ? 'on' : i < idx ? 'done' : '') + (isFac() ? ' click' : ''),
    onclick: isFac() ? () => setPhase(p.id) : null,
  }, el('b', {}, String(i + 1)), p.label)));
  $('#hint').textContent = PHASES[idx].hint;
  $('#next').hidden = idx === PHASES.length - 1;
  if (idx < PHASES.length - 1) $('#next').textContent = PHASES[idx + 1].label + ' →';
  $('#votes').hidden = phase() !== 'vote';
  $('#votes').textContent = `Twoje głosy: ${Math.max(0, state.votesPerUser - state.votesUsed)} z ${state.votesPerUser}`;
}
function setPhase(p) { selected = null; send('setPhase', { phase: p }); }

// ---------- zoom & viewport ----------
const vp = $('#vp');
function applyScale(s, cx, cy) {
  const old = scale; scale = clamp(s, 0.1, 2);
  const rect = vp.getBoundingClientRect();
  cx ??= rect.width / 2; cy ??= rect.height / 2;
  const bx = (vp.scrollLeft + cx - PAD) / old, by = (vp.scrollTop + cy - PAD) / old;
  $('#sizer').style.width = BOARD.w * scale + 2 * PAD + 'px'; $('#sizer').style.height = BOARD.h * scale + 2 * PAD + 'px';
  Object.assign($('#stage').style, { width: BOARD.w + 'px', height: BOARD.h + 'px', left: PAD + 'px', top: PAD + 'px', transform: `scale(${scale})` });
  vp.scrollLeft = PAD + bx * scale - cx; vp.scrollTop = PAD + by * scale - cy;
  $('#z-val').textContent = Math.round(scale * 100) + '%';
  renderCursors();
}
// show everything that is on the board: sections, notes and images
function fit() {
  const r = vp.getBoundingClientRect(), boxes = [...(state?.zones || []).map((z) => ({ x: z.x, y: z.y - 60, w: z.w, h: z.h + 60 })), ...(state?.cards || []).map((c) => ({ x: c.x, y: c.y, ...sizeOf(c) }))];
  if (!boxes.length) return startView();
  const x0 = Math.min(...boxes.map((b) => b.x)) - 40, y0 = Math.min(...boxes.map((b) => b.y)) - 40;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 40, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 40;
  applyScale(Math.min(r.width / (x1 - x0), r.height / (y1 - y0), 1.5));
  vp.scrollLeft = PAD + ((x0 + x1) / 2) * scale - r.width / 2; vp.scrollTop = PAD + ((y0 + y1) / 2) * scale - r.height / 2;
}
function startView() { const r = vp.getBoundingClientRect(); applyScale(clamp(r.width / AREA_W, 0.6, 1)); vp.scrollLeft = PAD; vp.scrollTop = PAD; }
$('#z-in').onclick = () => applyScale(scale * 1.2);
$('#z-out').onclick = () => applyScale(scale / 1.2);
$('#z-fit').onclick = fit;
$('#z-fit').title = 'Pokaż całą zawartość tablicy';
vp.addEventListener('wheel', (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const r = vp.getBoundingClientRect();
  applyScale(scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
applyScale(1);
const toBoard = (e) => { const r = $('#stage').getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; };

let pan = null;
vp.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.sticky,.zt,.zrs')) return;
  if (editing) finishEdit();
  if (selected) { selected = null; renderNotes(); }
  pan = { x: e.clientX, y: e.clientY, sl: vp.scrollLeft, st: vp.scrollTop, id: e.pointerId };
  vp.setPointerCapture(e.pointerId); vp.classList.add('panning');
});
vp.addEventListener('pointermove', (e) => {
  if (pan && e.pointerId === pan.id) { vp.scrollLeft = pan.sl - (e.clientX - pan.x); vp.scrollTop = pan.st - (e.clientY - pan.y); }
  const p = toBoard(e); lastCur = { x: Math.round(p.x), y: Math.round(p.y) };
  sendPresence({ cur: lastCur });
});
const endPan = () => { pan = null; vp.classList.remove('panning'); };
vp.addEventListener('pointerup', endPan); vp.addEventListener('pointercancel', endPan);
vp.addEventListener('pointerleave', () => { lastCur = null; sendPresence({ cur: null }); });
vp.addEventListener('dblclick', (e) => {
  if (e.target.closest('.sticky,.zt,.zrs')) return;
  const p = toBoard(e); addNote(p.x - NOTE_W / 2, p.y - 30);
});

// ---------- toolbar ----------
function renderSwatches() {
  $('#swatches').replaceChildren(...COLORS.map((c, i) => el('button', {
    class: 'sw' + (c === pickColor ? ' on' : ''), type: 'button', style: `background:${c}`, 'aria-label': 'Kolor ' + COLOR_NAMES[i], 'aria-pressed': String(c === pickColor),
    onclick: () => { pickColor = c; store.set('retro:color', c); renderSwatches(); },
  })));
}
renderSwatches();
$('#add-note').onclick = () => {
  const c = viewCenter();
  addNote(c.x - NOTE_W / 2 + (Math.random() * 60 - 30), c.y - NOTE_H / 2 + (Math.random() * 60 - 30));
};
function addNote(x, y) {
  if (!state) return;
  const card = { id: rid(), x: Math.round(clamp(x, 0, BOARD.w - NOTE_W)), y: Math.round(clamp(y, 0, BOARD.h - NOTE_H)), z: Date.now(), color: pickColor, text: '', authorName: state.me.name, mine: true, myVotes: 0, votes: null, reactions: [], createdAt: Date.now() };
  if (!send('addCard', { cardId: card.id, x: card.x, y: card.y, color: card.color, text: '' })) return;
  state.cards.push(card);
  editing = card.id; selected = card.id; newNotes.add(card.id);
  renderNotes();
}

// ---------- zones ----------
let zonePal = null; // section whose colour palette is open
function renderZones() {
  const fac = isFac();
  $('#zones').replaceChildren(...state.zones.map((z) => {
    const zEl = el('div', { class: 'zone' + (fac ? ' fac' : ''), style: `left:${num(z.x, 0)}px;top:${num(z.y, 0)}px;width:${num(z.w, 600)}px;height:${num(z.h, 600)}px;--zc:${hex(z.color)}` },
      el('div', { class: 'zt' }, el('h2', {}, clip(z.title, 60)),
        fac ? el('button', { class: 'ib zcol', type: 'button', 'aria-label': 'Kolor sekcji', title: 'Kolor sekcji', 'aria-expanded': String(zonePal === z.id), onclick: () => { zonePal = zonePal === z.id ? null : z.id; renderZones(); } }, el('i', { style: `background:${hex(z.color)}` })) : null,
        fac && zonePal === z.id ? el('span', { class: 'zpal' }, ...ZONE_COLORS.map((col) => el('button', { class: 'sw' + (col === z.color ? ' on' : ''), type: 'button', style: `background:${col}`, 'aria-label': 'Kolor ' + col, onclick: () => { zonePal = null; saveZones(state.zones.map((x) => (x.id === z.id ? { ...x, color: col } : x))); } }))) : null,
        fac ? el('button', { class: 'ib', type: 'button', 'aria-label': 'Zmień nazwę sekcji', onclick: () => renameZone(z.id) }, '✎') : null,
        fac ? el('button', { class: 'ib', type: 'button', 'aria-label': 'Usuń sekcję', onclick: () => deleteZone(z.id) }, '✕') : null),
      fac ? el('div', { class: 'zrs', title: 'Zmień rozmiar' }) : null);
    if (fac) {
      dragZone(zEl.querySelector('h2'), z, (dx, dy, o) => ({ x: Math.round(clamp(o.x + dx, 0, BOARD.w - o.w)), y: Math.round(clamp(o.y + dy, 60, BOARD.h - 60)) }), zEl);
      dragZone(zEl.querySelector('.zrs'), z, (dx, dy, o) => ({ w: Math.round(clamp(o.w + dx, 240, BOARD.w - o.x)), h: Math.round(clamp(o.h + dy, 200, BOARD.h - o.y)) }), zEl);
    }
    return zEl;
  }));
}
function dragZone(handle, z, calc, zEl) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,.zpal')) return;
    e.preventDefault(); e.stopPropagation();
    const start = toBoard(e), o = { x: num(z.x, 0), y: num(z.y, 0), w: num(z.w, 600), h: num(z.h, 600) };
    let patch = null;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const p = toBoard(ev); patch = calc(p.x - start.x, p.y - start.y, o);
      const v = { ...o, ...patch };
      Object.assign(zEl.style, { left: v.x + 'px', top: v.y + 'px', width: v.w + 'px', height: v.h + 'px' });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      if (patch) saveZones(state.zones.map((x) => (x.id === z.id ? { ...x, ...patch } : x)));
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}
function saveZones(list, rec = true) {
  const prev = state.zones;
  if (!isFac() || !send('setZones', { zones: list })) return false;
  state.zones = list; renderZones();
  if (rec) record('zmiana sekcji', () => saveZones(prev, false), () => saveZones(list, false));
  return true;
}
async function renameZone(zid) { const z = state.zones.find((x) => x.id === zid); const t = await editText('Nazwa sekcji', z.title); if (t) saveZones(state.zones.map((x) => (x.id === zid ? { ...x, title: clip(t, 60) } : x))); }
async function deleteZone(zid) { if (await ask('Usunąć sekcję? Karteczki zostaną na tablicy.')) saveZones(state.zones.filter((x) => x.id !== zid)); }
$('#add-zone').onclick = async () => {
  const t = await editText('Nazwa nowej sekcji', ''); if (!t) return;
  const c = viewCenter();
  const x = clamp(c.x - 350, 0, BOARD.w - 700), y = clamp(c.y - 250, 60, BOARD.h - 500);
  saveZones([...state.zones, { id: rid(6), title: clip(t, 60), color: ZONE_COLORS[state.zones.length % ZONE_COLORS.length], x: Math.round(x), y: Math.round(y), w: 700, h: 500 }]);
};

// ---------- undo / redo (your own changes, newest first) ----------
const undoStack = [], redoStack = [];
function record(label, undo, redo) {
  undoStack.push({ label, undo, redo });
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  renderHistory();
}
function runHistory(from, to, dir) {
  const step = from.pop();
  if (!step) return toast(dir === 'undo' ? 'Nie ma nic do cofnięcia' : 'Nie ma nic do przywrócenia');
  if (step[dir]() === false) { toast('Tego już nie da się cofnąć: element zmienił się albo zniknął'); renderHistory(); return; }
  to.push(step);
  toast((dir === 'undo' ? 'Cofnięto: ' : 'Przywrócono: ') + step.label);
  renderHistory();
}
const undo = () => runHistory(undoStack, redoStack, 'undo');
const redo = () => runHistory(redoStack, undoStack, 'redo');
function renderHistory() { $('#undo-btn').disabled = !undoStack.length; $('#redo-btn').disabled = !redoStack.length; }
$('#undo-btn').onclick = undo;
$('#redo-btn').onclick = redo;
const LABELS = { x: 'przesunięcie', text: 'zmiana tekstu', color: 'zmiana koloru', w: 'zmiana rozmiaru' };
const newNotes = new Set(); // notes created and still being written for the first time

// ---------- notes ----------
const noteEls = new Map();
let dragging = null;
const findCard = (id) => state.cards.find((c) => c.id === id);
const sizeOf = (c) => (c.kind === 'image' ? { w: num(c.w, 320), h: num(c.h, 240) } : c.kind === 'sticker' ? { w: STICKER, h: STICKER } : { w: NOTE_W, h: NOTE_H });
const canEdit = (c) => c.mine || isFac();
const canMove = (c) => (phase() === 'write' ? c.mine : true);

function renderNotes() {
  if (!state) return;
  const list = [...state.cards].sort((a, b) => num(a.z, a.createdAt) - num(b.z, b.createdAt));
  const ph = phase(), noVotesLeft = state.votesUsed >= state.votesPerUser;
  const peerDrag = {};
  for (const p of peers.values()) if (p.drag?.id) peerDrag[p.drag.id] = p.drag;
  const box = $('#notes'), ids = new Set(list.map((c) => c.id));
  for (const [id, n] of noteEls) if (!ids.has(id)) { n.remove(); noteEls.delete(id); }
  if (selected && !ids.has(selected)) selected = null;
  list.forEach((c, i) => {
    let n = noteEls.get(c.id);
    if (!n) { n = el('div', { class: 'sticky' }); n.dataset.id = c.id; bindNote(n); noteEls.set(c.id, n); }
    if (box.children[i] !== n) box.insertBefore(n, box.children[i] || null);
    const hidden = c.text === null;
    const isImg = c.kind === 'image', isStk = c.kind === 'sticker';
    if (!(dragging && dragging.id === c.id)) {
      const pd = peerDrag[c.id];
      n.style.left = num(pd?.x, c.x) + 'px'; n.style.top = num(pd?.y, c.y) + 'px';
    }
    n.style.setProperty('--nc', hex(c.color, COLORS[0]));
    n.classList.toggle('image', isImg);
    n.classList.toggle('stk', isStk);
    n.classList.toggle('hid', hidden);
    n.classList.toggle('editing', editing === c.id);
    if (isImg) { const sz = sizeOf(c); n.style.width = sz.w + 'px'; n.style.height = sz.h + 'px'; }
    else { n.style.width = ''; n.style.height = ''; }
    n.style.zIndex = String(i + 1 + (selected === c.id ? 10000 : 0));
    n.classList.toggle('mov', canMove(c));
    n.classList.toggle('sel', selected === c.id && !hidden);
    n.title = isStk ? 'Emotka od: ' + (c.mine ? 'Ciebie' : clip(c.authorName, 40) || 'kogoś') : '';
    if (editing === c.id && n.querySelector('textarea')) return; // keep the field being typed in
    // rebuild the inside only when something visible changed: rebuilding on every cursor move
    // swapped buttons under the mouse and lost clicks (votes)
    const sig = JSON.stringify([c.text, c.kind, c.imgUrl, c.authorName, c.mine, c.myVotes, c.votes, c.color, c.reactions, ph, noVotesLeft, canEdit(c), editing === c.id]);
    if (n._sig === sig) return;
    n._sig = sig;
    const kids = [];
    if (isStk) {
      kids.push(el('span', { class: 'emo' }, c.text));
      if (canEdit(c)) kids.push(el('div', { class: 'nt' }, el('button', { class: 'ib', type: 'button', 'aria-label': 'Usuń emotkę', title: 'Usuń', onclick: () => deleteCard(c.id) }, '✕')));
    } else if (hidden && isImg) {
      kids.push(el('div', { class: 'lock' }, 'Zakryty obrazek'));
    } else if (hidden) {
      kids.push(el('div', { class: 'bars' }, el('i', { style: 'width:90%' }), el('i', { style: 'width:70%' }), el('i', { style: 'width:40%' })), el('div', { class: 'lock' }, 'Zakryta do odkrycia'));
    } else {
      if (isImg) {
        kids.push(c.imgUrl ? el('img', { src: c.imgUrl, alt: 'Obrazek dodany przez ' + (c.mine ? 'Ciebie' : clip(c.authorName, 40) || 'kogoś'), draggable: 'false' }) : el('div', { class: 'lock' }, 'Wysyłanie…'));
      } else if (editing === c.id) {
        const ta = el('textarea', { maxlength: 1000, 'aria-label': 'Treść karteczki', placeholder: 'Napisz coś… (pustą karteczkę możesz od razu przesunąć)' });
        ta.value = c.text || '';
        const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
        ta.addEventListener('input', grow);
        // an empty note can be dragged straight away; with text, dragging selects text
        ta.addEventListener('pointerdown', (e) => { if (ta.value.trim()) e.stopPropagation(); });
        ta.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finishEdit(); } });
        ta.addEventListener('blur', () => setTimeout(() => { if (editing === c.id && document.activeElement !== ta) finishEdit(); }, 0));
        kids.push(ta);
        requestAnimationFrame(() => { grow(); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); });
      } else if (!c.text) {
        kids.push(el('div', { class: 'tx ph' }, canEdit(c) ? 'Pusta karteczka. Kliknij dwa razy, żeby pisać.' : 'Pusta karteczka'));
      } else {
        kids.push(el('div', { class: 'tx' }, clip(c.text, 1000)));
      }
      kids.push(el('div', { class: 'who' }, c.mine ? 'Ty' : clip(c.authorName, 40) || 'Ktoś'));
      if (ph === 'vote') {
        kids.push(el('div', { class: 'vb' },
          el('button', { type: 'button', 'aria-label': 'Cofnij głos', disabled: !c.myVotes, onclick: () => vote(c.id, -1) }, '−'),
          el('span', {}, String(c.myVotes)),
          el('button', { type: 'button', 'aria-label': 'Oddaj głos', disabled: noVotesLeft, onclick: () => vote(c.id, 1) }, '+')));
      } else if (ph === 'discuss') {
        const v = c.votes || 0;
        kids.push(el('div', { class: 'badge' + (v ? '' : ' z'), title: v + ' ' + plural(v) }, String(v)));
      }
      kids.push(el('div', { class: 'rx' },
        ...(c.reactions || []).map((r) => el('button', { class: 'rp' + (r.mine ? ' mine' : ''), type: 'button', title: r.names.map((x) => clip(x, 40)).join(', '), onclick: () => send('react', { cardId: c.id, emoji: r.e }) }, r.e + ' ' + r.n)),
        el('button', { class: 'rp add', type: 'button', 'aria-label': 'Dodaj reakcję', title: 'Dodaj reakcję', onclick: (e) => openReact(c.id, e.currentTarget) }, '☺+')));
      if (canEdit(c)) {
        kids.push(el('div', { class: 'nt' },
          ...(isImg ? [] : COLORS.map((col, k) => el('button', { class: 'sw' + (col === c.color ? ' on' : ''), type: 'button', style: `background:${col}`, 'aria-label': 'Kolor ' + COLOR_NAMES[k], onclick: () => updateCard(c.id, { color: col }) }))),
          isImg ? null : el('button', { class: 'ib', type: 'button', 'aria-label': 'Edytuj', title: 'Edytuj', onclick: () => { editing = c.id; selected = c.id; renderNotes(); } }, '✎'),
          el('button', { class: 'ib', type: 'button', 'aria-label': 'Usuń', title: 'Usuń', onclick: async () => { if (await ask('Usunąć tę karteczkę?')) deleteCard(c.id); } }, '✕')));
      }
    }
    if (isImg && !hidden && canEdit(c)) kids.push(resizeHandle(c));
    n.replaceChildren(...kids);
    n.querySelectorAll('button').forEach((b) => b.addEventListener('pointerdown', (e) => e.stopPropagation()));
  });
}

// votes show up at once; the server's answer then confirms or corrects them
function vote(cid, delta) {
  const c = findCard(cid); if (!c || phase() !== 'vote') return;
  if (delta > 0 && state.votesUsed >= state.votesPerUser) return toast('Wykorzystałeś(-aś) wszystkie głosy');
  if (delta < 0 && !c.myVotes) return;
  if (!send('vote', { cardId: cid, delta })) return;
  c.myVotes += delta; state.votesUsed += delta;
  renderNotes(); renderPhases();
}

// ---------- reactions & stickers ----------
let reactFor = null;
function openReact(cid, anchor) {
  const pop = $('#react-pop');
  if (reactFor === cid && !pop.hidden) { closePops(); return; }
  closePops();
  reactFor = cid;
  pop.replaceChildren(...REACTIONS.map((e) => el('button', { type: 'button', class: 'emob', 'aria-label': 'Reakcja ' + e, onclick: () => { send('react', { cardId: cid, emoji: e }); closePops(); } }, e)));
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.min(r.left, innerWidth - 300) + 'px'; pop.style.top = r.bottom + 6 + 'px';
  pop.hidden = false;
}
function closePops() {
  reactFor = null;
  $('#react-pop').hidden = true; $('#sticker-pop').hidden = true; $('#music-pop').hidden = true;
  $('#music-btn').setAttribute('aria-expanded', 'false');
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop,#add-sticker,#music-btn,.rp.add')) closePops(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePops(); });

$('#sticker-pop').replaceChildren(...STICKERS.map((e) => el('button', { type: 'button', class: 'emob', 'aria-label': 'Naklej ' + e, onclick: () => { addSticker(e); closePops(); } }, e)));
$('#add-sticker').onclick = () => { const p = $('#sticker-pop'), open = p.hidden; closePops(); p.hidden = !open; };
function addSticker(emoji) {
  if (!state) return;
  const c = viewCenter();
  const card = { id: rid(), kind: 'sticker', x: Math.round(clamp(c.x - STICKER / 2 + (Math.random() * 120 - 60), 0, BOARD.w - STICKER)), y: Math.round(clamp(c.y - STICKER / 2 + (Math.random() * 80 - 40), 0, BOARD.h - STICKER)), z: Date.now(), color: COLORS[0], text: emoji, authorName: state.me.name, mine: true, myVotes: 0, votes: null, reactions: [], createdAt: Date.now() };
  if (!send('addCard', { cardId: card.id, kind: 'sticker', emoji, x: card.x, y: card.y })) return;
  state.cards.push(card);
  recordAdd(card.id, 'dodanie emotki');
  renderNotes();
}

function bindNote(n) {
  n.addEventListener('pointerdown', (e) => {
    const c = findCard(n.dataset.id); if (!c) return;
    e.stopPropagation();
    if (editing && editing !== c.id) finishEdit();
    if (!canMove(c)) return;
    const start = toBoard(e);
    dragging = { id: c.id, ox: start.x - c.x, oy: start.y - c.y, moved: false, x: c.x, y: c.y };
    n.setPointerCapture(e.pointerId);
  });
  n.addEventListener('pointermove', (e) => {
    if (!dragging || dragging.id !== n.dataset.id) return;
    const p = toBoard(e);
    const sz = sizeOf(findCard(dragging.id) || {});
    const x = Math.round(clamp(p.x - dragging.ox, 0, BOARD.w - sz.w)), y = Math.round(clamp(p.y - dragging.oy, 0, BOARD.h - sz.h));
    if (!dragging.moved && Math.abs(x - dragging.x) + Math.abs(y - dragging.y) < 4) return;
    if (!dragging.moved) { dragging.moved = true; n.classList.add('drag'); n.style.zIndex = '99999'; }
    dragging.x = x; dragging.y = y;
    n.style.left = x + 'px'; n.style.top = y + 'px';
    lastCur = { x: Math.round(p.x), y: Math.round(p.y) };
    sendPresence({ cur: lastCur, drag: { id: dragging.id, x, y } });
  });
  const up = () => {
    if (!dragging || dragging.id !== n.dataset.id) return;
    const d = dragging; dragging = null; n.classList.remove('drag');
    sendPresence({ drag: null });
    if (d.moved) updateCard(d.id, { x: d.x, y: d.y, z: Date.now() });
    else { selected = d.id; renderNotes(); }
  };
  n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up);
  n.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    if (e.target.closest('button,textarea')) return; // fast clicks on + or − are not a double click on the note
    const c = findCard(n.dataset.id);
    if (!c || c.text === null || c.kind === 'image' || c.kind === 'sticker' || !canEdit(c)) return;
    editing = c.id; selected = c.id; renderNotes();
  });
}

function updateCard(cid, patch, rec = true) {
  const c = findCard(cid); if (!c) return false;
  const { z, ...wire } = patch;
  const prev = Object.fromEntries(Object.keys(wire).map((k) => [k, c[k]]));
  if (!send('updateCard', { cardId: cid, ...wire })) return false;
  Object.assign(c, patch);
  if (rec) record(LABELS[Object.keys(wire).find((k) => LABELS[k])] || 'zmiana', () => updateCard(cid, prev, false), () => updateCard(cid, wire, false));
  renderNotes(); renderSide();
  return true;
}
function deleteCard(cid, rec = true) {
  const c = findCard(cid); if (!c) return false;
  if (!send('deleteCard', { cardId: cid })) return false;
  const copy = { ...c };
  state.cards = state.cards.filter((x) => x.id !== cid);
  if (selected === cid) selected = null;
  if (rec) record(c.kind === 'image' ? 'usunięcie obrazka' : 'usunięcie karteczki', () => restoreCard(copy), () => deleteCard(cid, false));
  renderNotes(); renderSide();
  return true;
}
function restoreCard(copy) {
  if (findCard(copy.id) || !send('restoreCard', { cardId: copy.id })) return false;
  state.cards.push({ ...copy, z: Date.now() });
  renderNotes(); renderSide();
  return true;
}
// a new card counts as one step: undo removes it, redo brings it back
function recordAdd(cid, label) {
  record(label, () => { const c = findCard(cid); if (!c) return false; const copy = { ...c }; recordAdd.copies.set(cid, copy); return deleteCard(cid, false); },
    () => restoreCard(recordAdd.copies.get(cid) || { id: cid }));
}
recordAdd.copies = new Map();
function finishEdit() {
  const cid = editing; if (!cid) return;
  const ta = noteEls.get(cid)?.querySelector('textarea');
  editing = null;
  const c = findCard(cid); if (!c) return;
  const text = clip(ta ? ta.value : c.text, 1000);
  const isNew = newNotes.delete(cid);
  // an empty note stays on the board, so it can be moved and written later
  if (isNew) { if (text) updateCard(cid, { text }, false); recordAdd(cid, 'dodanie karteczki'); renderNotes(); }
  else if (text !== (c.text || '')) updateCard(cid, { text });
  else renderNotes();
}
document.addEventListener('keydown', (e) => {
  if (!state || editing || e.target.closest('input,textarea,dialog')) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && (k === 'z' || k === 'y')) {
    e.preventDefault();
    if (k === 'y' || e.shiftKey) redo(); else undo();
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
    const c = findCard(selected);
    if (c && canEdit(c) && c.text !== null) { e.preventDefault(); ask('Usunąć tę karteczkę?').then((ok) => ok && deleteCard(c.id)); }
  }
});

// ---------- images ----------
function resizeHandle(c) {
  const h = el('div', { class: 'irs', title: 'Zmień rozmiar', 'aria-label': 'Zmień rozmiar obrazka' });
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const n = noteEls.get(c.id), start = toBoard(e), w0 = sizeOf(c).w, ar = sizeOf(c).h / w0;
    let w = w0;
    h.setPointerCapture(e.pointerId);
    const move = (ev) => {
      w = Math.round(clamp(w0 + toBoard(ev).x - start.x, 60, Math.min(1200, BOARD.w - c.x)));
      n.style.width = w + 'px'; n.style.height = Math.round(w * ar) + 'px';
    };
    const up = () => {
      h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
      if (w !== w0) updateCard(c.id, { w, h: Math.round(w * ar) });
    };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  });
  return h;
}

// shrink to at most 1200 px and ~550 KB so the free server stays fast
async function compress(file) {
  const bmp = await createImageBitmap(file);
  let max = 1200, quality = 0.85;
  for (let i = 0; i < 6; i++) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    let url = cv.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = cv.toDataURL('image/jpeg', quality);
    if (url.length * 0.75 < 550 * 1024) return { url, w: cv.width, h: cv.height };
    max = Math.round(max * 0.8); quality = Math.max(0.6, quality - 0.08);
  }
  throw new Error('too big');
}

async function addImage(file, x, y) {
  if (!state || !file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast('Obsługiwane są obrazki PNG, JPG, WebP i GIF'); return; }
  let img;
  try { img = await compress(file); } catch { toast('Nie udało się wczytać obrazka'); return; }
  const ar = img.h / img.w;
  const w = Math.round(Math.min(img.w, ar > 1 ? 280 : 400));
  const h = Math.round(w * ar);
  const card = { id: rid(), kind: 'image', x: Math.round(clamp(x - w / 2, 0, BOARD.w - w)), y: Math.round(clamp(y - h / 2, 0, BOARD.h - h)), w, h, z: Date.now(), imgUrl: null, color: COLORS[0], text: '', authorName: state.me.name, mine: true, myVotes: 0, votes: null, createdAt: Date.now() };
  if (!send('addCard', { cardId: card.id, kind: 'image', img: img.url, x: card.x, y: card.y, w, ar })) return;
  state.cards.push(card); selected = card.id;
  recordAdd(card.id, 'dodanie obrazka');
  renderNotes();
}
function viewCenter() { const r = vp.getBoundingClientRect(); return { x: clamp((vp.scrollLeft - PAD + r.width / 2) / scale, 0, BOARD.w), y: clamp((vp.scrollTop - PAD + r.height / 2) / scale, 0, BOARD.h) }; }
const pastePoint = () => lastCur || viewCenter();

$('#add-img').onclick = () => $('#img-file').click();
$('#img-file').addEventListener('change', (e) => {
  const c = viewCenter();
  [...e.target.files].forEach((f, i) => addImage(f, c.x + i * 40, c.y + i * 40));
  e.target.value = '';
});
document.addEventListener('paste', (e) => {
  if (!state || editing || e.target.closest?.('input,textarea,dialog')) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  const p = pastePoint();
  if (files.length) { e.preventDefault(); files.forEach((f, i) => addImage(f, p.x + i * 40, p.y + i * 40)); return; }
  const text = clip(e.clipboardData?.getData('text/plain'), 1000);
  if (text) {
    e.preventDefault();
    const card = { id: rid(), x: Math.round(clamp(p.x - NOTE_W / 2, 0, BOARD.w - NOTE_W)), y: Math.round(clamp(p.y - 30, 0, BOARD.h - NOTE_H)), z: Date.now(), color: pickColor, text, authorName: state.me.name, mine: true, myVotes: 0, votes: null, createdAt: Date.now() };
    if (send('addCard', { cardId: card.id, x: card.x, y: card.y, color: card.color, text })) { state.cards.push(card); recordAdd(card.id, 'wklejenie karteczki'); renderNotes(); }
  }
});
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
vp.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; $('#dropmask').hidden = false; } });
vp.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('#dropmask').hidden = true; } });
vp.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
vp.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('#dropmask').hidden = true;
  const p = toBoard(e);
  [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')).forEach((f, i) => addImage(f, p.x + i * 40, p.y + i * 40));
});

// ---------- cursors ----------
function renderCursors() {
  const box = $('#cursors'); if (!box) return;
  const seen = new Set();
  box.replaceChildren(...[...peers.values()].filter((p) => p.cur && p.userId !== userId && !seen.has(p.userId) && seen.add(p.userId)).map((p) => {
    const col = hue(p.userId);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '18'); svg.setAttribute('height', '22'); svg.setAttribute('viewBox', '0 0 18 22');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M1 1l15 9-7 1.5L5.5 20z'); path.setAttribute('fill', col); path.setAttribute('stroke', '#fff'); path.setAttribute('stroke-width', '1.5');
    svg.append(path);
    return el('div', { class: 'cursor', style: `left:${num(p.cur.x, 0)}px;top:${num(p.cur.y, 0)}px;transform:scale(${1 / scale});transform-origin:0 0` },
      svg, el('span', { style: `background:${col}` }, clip(p.name, 40)));
  }));
}

// ---------- side panel ----------
$('#side-btn').onclick = () => { sideOpen = !sideOpen; $('#work').classList.toggle('noside', !sideOpen); $('#side').hidden = !sideOpen; };
function renderSide() {
  if (!state) return;
  const ph = phase();
  $('#rank-box').hidden = ph !== 'discuss';
  if (ph === 'discuss') {
    const top = state.cards.filter((c) => c.kind !== 'sticker' && (c.text || c.imgUrl)).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 10);
    $('#rank').replaceChildren(...(top.length ? top.map((c) => el('li', { onclick: () => focusNote(c), title: 'Pokaż na tablicy' },
      el('b', {}, String(c.votes || 0)), el('span', {}, c.kind === 'image' ? el('img', { src: c.imgUrl, alt: 'Obrazek' }) : clip(c.text, 200), el('small', {}, c.mine ? 'Ty' : clip(c.authorName, 40))))) : [el('li', { class: 'empty' }, 'Brak karteczek.')]));
  }
  const list = $('#alist');
  if (!state.actions.length) { list.replaceChildren(el('li', { class: 'empty' }, 'Brak akcji. Dopiszcie je w trakcie dyskusji.')); return; }
  list.replaceChildren(...state.actions.map((a) => el('li', { class: a.done ? 'done' : '' },
    el('input', { type: 'checkbox', checked: !!a.done, 'aria-label': 'Zrobione', onchange: (e) => send('updateAction', { actionId: a.id, done: e.target.checked }) }),
    el('div', { class: 'ab' }, el('span', { class: 'at' }, clip(a.text, 500)), a.assignee ? el('small', {}, 'Odpowiada: ' + clip(a.assignee, 40)) : null),
    el('button', { class: 'ib', type: 'button', 'aria-label': 'Edytuj akcję', onclick: async () => { const t = await editText('Edytuj akcję', a.text); if (t) send('updateAction', { actionId: a.id, text: t }); } }, '✎'),
    el('button', { class: 'ib', type: 'button', 'aria-label': 'Usuń akcję', onclick: async () => { if (await ask('Usunąć tę akcję?')) send('deleteAction', { actionId: a.id }); } }, '✕'))));
}
function focusNote(c) {
  const r = vp.getBoundingClientRect(), s = sizeOf(c);
  vp.scrollTo({ left: PAD + (c.x + s.w / 2) * scale - r.width / 2, top: PAD + (c.y + s.h / 2) * scale - r.height / 2, behavior: 'smooth' });
  selected = c.id; renderNotes();
}
$('#aform').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = clip($('#a-text').value, 500); if (!text) return;
  if (send('addAction', { text, assignee: clip($('#a-who').value, 40) })) e.target.reset();
});

// ---------- timer & facilitator ----------
let timerI = null, lastEnd = null;
function renderTimer() {
  clearInterval(timerI);
  const end = state.timerEndsAt, box = $('#timer');
  if (!end) { box.hidden = true; return; }
  const tick = () => {
    const s = Math.max(0, Math.ceil((end - (Date.now() + clockOffset)) / 1000));
    box.hidden = false;
    box.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    box.classList.toggle('end', s <= 30);
    if (!s) { clearInterval(timerI); if (lastEnd !== end) { lastEnd = end; toast('Czas minął'); } }
  };
  tick(); timerI = setInterval(tick, 500);
}
document.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => send('startTimer', { seconds: Number(b.dataset.t) })));
$('#t-stop').onclick = () => send('stopTimer');
$('#next').onclick = () => { const i = PHASES.findIndex((p) => p.id === phase()); if (i < PHASES.length - 1) setPhase(PHASES[i + 1].id); };
$('#del-room').onclick = async () => { if (await ask('Usunąć cały pokój razem z karteczkami i akcjami?')) send('deleteRoom'); };
$('#rename-btn').onclick = async () => { if (await askName()) send('join', { roomId, userId, name: userName, ownerToken }); };
$('#share-btn').onclick = async () => {
  const url = location.origin + '/r/' + encodeURIComponent(roomId);
  try { await navigator.clipboard.writeText(url); toast('Link skopiowany. Wyślij go zespołowi.'); }
  catch { await editText('Link do pokoju', url); }
};

function summary() {
  const zs = state.zones, list = state.cards.filter((c) => c.kind !== 'sticker' && (c.text || c.imgUrl));
  const inZone = (c, z) => { const s = sizeOf(c), cx = c.x + s.w / 2, cy = c.y + s.h / 2; return cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h; };
  const groups = zs.map((z) => ({ title: z.title, cards: list.filter((c) => inZone(c, z)) }));
  const rest = list.filter((c) => !zs.some((z) => inZone(c, z)));
  if (rest.length || !zs.length) groups.push({ title: zs.length ? 'Poza sekcjami' : 'Karteczki', cards: rest });
  const out = [`# ${state.name}`, '', `Data: ${new Date().toLocaleDateString('pl-PL')}`, ''];
  for (const g of groups) {
    out.push(`## ${g.title}`, '');
    if (!g.cards.length) out.push('(brak karteczek)');
    g.cards.sort((a, b) => (b.votes || 0) - (a.votes || 0)).forEach((c) => out.push(`- ${c.kind === 'image' ? '[obrazek: ' + location.origin + c.imgUrl + ']' : String(c.text).replace(/\s*\n+\s*/g, ' ')} (${c.mine ? state.me.name : c.authorName || 'ktoś'}${c.votes ? `, ${c.votes} gł.` : ''})`));
    out.push('');
  }
  out.push('## Akcje do podjęcia', '');
  if (!state.actions.length) out.push('(brak akcji)');
  state.actions.forEach((a) => out.push(`- [${a.done ? 'x' : ' '}] ${a.text}${a.assignee ? ` (${a.assignee})` : ''}`));
  return out.join('\n');
}
$('#copy-btn').onclick = async () => {
  if (!state) return;
  if (phase() === 'write') return toast('Podsumowanie będzie dostępne po odkryciu karteczek');
  try { await navigator.clipboard.writeText(summary()); toast('Podsumowanie skopiowane do schowka'); }
  catch { await editText('Skopiuj podsumowanie', summary()); }
};

// ---------- ready to reveal ----------
let allReadyShown = false;
function renderReady() {
  const box = $('#ready-box');
  box.hidden = phase() !== 'write';
  if (box.hidden) { allReadyShown = false; return; }
  const ps = state.participants, done = ps.filter((p) => p.ready).length;
  const me = ps.find((p) => p.id === state.me.id);
  $('#ready-count').textContent = `${done} z ${ps.length} ${ps.length === 1 ? 'osoby' : 'osób'} gotowych`;
  $('#ready-btn').textContent = me?.ready ? 'Jednak jeszcze piszę' : '✓ Jestem gotowy/a';
  $('#ready-btn').classList.toggle('red', !me?.ready);
  $('#ready-list').replaceChildren(...[...ps].sort((a, b) => b.ready - a.ready).map((p) => el('li', { class: p.ready ? 'ok' : '' },
    el('span', { class: 'dot', style: `background:${hue(p.id)}` }), el('span', {}, p.id === state.me.id ? p.name + ' (Ty)' : p.name), el('b', {}, p.ready ? '✓ gotowy/a' : 'pisze…'))));
  const all = ps.length > 0 && done === ps.length;
  if (all && !allReadyShown && isFac() && ps.length > 1) toast('Wszyscy są gotowi. Możesz odkryć karteczki.');
  allReadyShown = all;
}
$('#ready-btn').onclick = () => { const me = state?.participants.find((p) => p.id === state.me.id); send('setReady', { ready: !me?.ready }); };

// ---------- hand over facilitation ----------
$('#handover').onclick = () => {
  const others = state.participants.filter((p) => p.id !== state.me.id);
  const d = $('#pick-dlg');
  $('#pick-h').textContent = 'Przekaż prowadzenie';
  $('#pick-p').textContent = others.length ? 'Wybrana osoba przejmie sterowanie etapami, timerem, muzyką i sekcjami. Ty zostaniesz zwykłym uczestnikiem.' : 'W pokoju nie ma teraz nikogo innego.';
  $('#pick-list').replaceChildren(...others.map((p) => el('button', { class: 'btn', type: 'button', onclick: () => { d.close(); send('transferOwner', { userId: p.id }); toast('Prowadzenie przekazane: ' + clip(p.name, 40)); } },
    el('span', { class: 'dot', style: `background:${hue(p.id)}` }), clip(p.name, 40))));
  $('#pick-no').onclick = () => d.close();
  d.showModal();
};

// ---------- bigger board ----------
$('#grow').onclick = () => {
  if (BOARD.w >= 12000 && BOARD.h >= 8000) return toast('Tablica ma już największy możliwy rozmiar');
  if (send('growBoard', {})) toast('Tablica powiększona: więcej miejsca w prawo i w dół');
};

// ---------- music ----------
const M = window.RetroMusic;
try {
  const v = Number(store.get('retro:vol')); if (store.get('retro:vol') !== null && Number.isFinite(v)) M.setVolume(v / 100);
  M.setMuted(store.get('retro:mute') === '1');
} catch {}
$('#music-vol').value = Math.round(M.volume * 100);
$('#music-mute').checked = M.muted;
$('#music-vol').addEventListener('input', (e) => { M.setVolume(e.target.value / 100); store.set('retro:vol', e.target.value); });
$('#music-mute').addEventListener('change', (e) => { M.setMuted(e.target.checked); store.set('retro:mute', e.target.checked ? '1' : '0'); });
$('#music-btn').onclick = () => { const p = $('#music-pop'), open = p.hidden; closePops(); p.hidden = !open; $('#music-btn').setAttribute('aria-expanded', String(open)); M.unlock(); };
$('#unmute').onclick = async () => { await M.unlock(); renderMusic(); };
// any click on the page allows sound
document.addEventListener('pointerdown', () => { if (state?.music && M.blocked) Promise.resolve(M.unlock()).then(renderMusic); }, true);
function renderMusic() {
  const mu = state?.music;
  const fac = isFac();
  $('#music-fac').hidden = !fac;
  $('#tracks').replaceChildren(...Object.entries(M.TRACKS).map(([id, t]) => el('button', { class: 'btn sm' + (mu?.track === id ? ' red' : ''), type: 'button', onclick: () => send('setMusic', { track: id }) }, t.name)),
    el('button', { class: 'btn sm', type: 'button', disabled: !mu, onclick: () => send('setMusic', { track: null }) }, 'Wyłącz'));
  $('#music-name').textContent = mu ? M.TRACKS[mu.track]?.name || 'Muzyka' : 'Muzyka';
  $('#music-btn').classList.toggle('on', !!mu);
  $('#music-info').textContent = mu ? 'Gra dla wszystkich w pokoju. Głośność ustawiasz tylko u siebie.' : fac ? '' : 'Muzykę włącza prowadzący.';
  if (mu) M.play(mu.track, mu.startedAt - clockOffset); else M.stop();
  $('#unmute').hidden = !(mu && M.blocked && !M.muted);
}

// ---------- start ----------
(async () => {
  if (!userName && !(await askName())) return;
  if (!gone) connect();
})();
}
