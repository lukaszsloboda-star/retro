'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { createStore } = require('./store');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'rooms.json');
const IMG_DIR = path.join(path.dirname(DATA_FILE), 'img');
const store = createStore({
  dataFile: DATA_FILE,
  imgDir: IMG_DIR,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SECRET_KEY,
});

const BOARD = { w: 4000, h: 2600 }; // starting size; the board grows as people use its edges
const BOARD_MAX = { w: 12000, h: 8000 };
const STICKER = 84;
const STICKERS = ['👍', '👎', '❤️', '🔥', '🎉', '😂', '😍', '🤔', '😮', '😢', '😡', '🙏', '👏', '💡', '⭐', '✅', '❌', '❓', '⚠️', '🚀', '🐛', '☕', '🍕', '🏆'];
const REACTIONS = ['👍', '❤️', '😂', '🎉', '🤔', '😮', '👏', '🔥'];
const MUSIC = ['lofi', 'calm', 'upbeat'];
const AREA = { w: 2600, h: 1500 }; // where template sections are laid out
const NOTE = { w: 200, h: 150 };
const COLORS = ['#ffe066', '#ffb3c7', '#b9f0a8', '#a8d8ff', '#ffc38a', '#d4bfff'];
const LIMITS = { name: 40, roomName: 80, text: 1000, zones: 12, cardsPerRoom: 1500, actionsPerRoom: 300, imageBytes: 600 * 1024, imagesPerRoom: 80, imageBytesPerRoom: 25 * 1024 * 1024 };
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const PHASES = ['write', 'reveal', 'vote', 'discuss'];
const TRASH_SIZE = 100; // deleted cards kept per room so a delete can be undone
const ROOM_TTL_MS = 1000 * 60 * 60 * 24 * 90; // rooms untouched for 90 days are removed

const TEMPLATES = {
  'dobrze-poprawa-pomysly': [['Co poszło dobrze', '#1a7f37'], ['Co możemy poprawić', '#e4002b'], ['Pomysły', '#1f5fbf']],
  'start-stop-continue': [['Start', '#1a7f37'], ['Stop', '#e4002b'], ['Continue', '#1f5fbf']],
  'mad-sad-glad': [['Mad', '#e4002b'], ['Sad', '#6d3fc0'], ['Glad', '#1a7f37']],
  '4l': [['Liked', '#1a7f37'], ['Learned', '#1f5fbf'], ['Lacked', '#e4002b'], ['Longed for', '#b26b00']],
  pusty: [],
};

// ---------- helpers ----------
const newId = (bytes = 6) => crypto.randomBytes(bytes).toString('base64url');
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const isId = (v) => typeof v === 'string' && /^[\w-]{4,40}$/.test(v);
const hex = (c, d) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : d);

const removeImages = (cards) => store.deleteImages(cards.filter((c) => c && c.imgKey).map((c) => c.imgKey));
const cardSize = (c) => (c.kind === 'image' ? { w: c.w, h: c.h } : c.kind === 'sticker' ? { w: STICKER, h: STICKER } : NOTE);
const boardOf = (room) => {
  if (!room.board) room.board = { ...BOARD };
  return room.board;
};
// make the board bigger when something gets close to its right or bottom edge
function growBoard(room, right, bottom) {
  const b = boardOf(room);
  if (right > b.w - 400) b.w = Math.min(BOARD_MAX.w, Math.ceil((right + 1200) / 500) * 500);
  if (bottom > b.h - 400) b.h = Math.min(BOARD_MAX.h, Math.ceil((bottom + 900) / 500) * 500);
}

function zoneLayout(list) {
  const n = list.length;
  if (!n) return [];
  const gap = 50, x0 = 60, y0 = 170;
  const w = Math.floor((AREA.w - x0 * 2 - gap * (n - 1)) / n);
  return list.map(([title, color], i) => ({ id: newId(4), title, color, x: x0 + i * (w + gap), y: y0, w, h: AREA.h - y0 - 60 }));
}

function cleanZone(z, B) {
  if (!z || typeof z !== 'object') return null;
  const title = clean(z.title, 60);
  if (!title) return null;
  const x = Math.round(clamp(num(z.x, 60), 0, B.w - 240));
  const y = Math.round(clamp(num(z.y, 170), 0, B.h - 200));
  return {
    id: isId(z.id) ? z.id : newId(4),
    title,
    color: hex(z.color, '#111111'),
    x, y,
    w: Math.round(clamp(num(z.w, 600), 240, B.w - x)),
    h: Math.round(clamp(num(z.h, 600), 200, B.h - y)),
  };
}

// ---------- persistence ----------
/** @type {Map<string, any>} */
const rooms = new Map();

store.setRoomsSource(() => [...rooms.values()]);

async function loadRooms() {
  let list;
  for (let attempt = 1; ; attempt++) {
    try {
      list = await store.loadAll();
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
      console.error(`Nie udało się wczytać pokoi (próba ${attempt}/3): ${e.message}`);
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
  for (const room of list) rooms.set(room.id, room);
  console.log(`Wczytano ${rooms.size} pokoi (${store.kind === 'supabase' ? 'Supabase' : DATA_FILE})`);
}

function createRoom({ name, template, votesPerUser }) {
  const room = {
    id: newId(6),
    name: clean(name, LIMITS.roomName) || 'Retrospektywa',
    ownerToken: newId(18),
    createdAt: Date.now(),
    touchedAt: Date.now(),
    phase: 'write',
    votesPerUser: clamp(parseInt(votesPerUser, 10) || 5, 1, 20),
    timerEndsAt: null,
    board: { ...BOARD },
    zones: zoneLayout(TEMPLATES[template] || TEMPLATES['dobrze-poprawa-pomysly']),
    cards: [],
    actions: [],
  };
  rooms.set(room.id, room);
  store.markDirty(room.id);
  return room;
}

// ---------- http ----------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/healthz', (_req, res) => res.send('ok'));

app.post('/api/rooms', (req, res) => {
  const room = createRoom(req.body || {});
  res.json({ id: room.id, ownerToken: room.ownerToken });
});

app.get('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Pokój nie istnieje' });
  res.json({ id: room.id, name: room.name, phase: room.phase });
});

app.get('/r/:id', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'room.html')));

// images are served by a key that only appears in a viewer's state once the image is visible to them
app.get('/img/:roomId/:key', async (req, res) => {
  const room = rooms.get(req.params.roomId);
  const card = room && room.cards.find((c) => c.kind === 'image' && c.imgKey === req.params.key);
  if (!card) return res.status(404).end();
  let buf = null;
  try {
    buf = await store.getImage(card.imgKey);
  } catch (e) {
    console.error('Nie udało się pobrać obrazka:', e.message);
  }
  if (!buf) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.type(card.mime).send(buf);
});

const server = http.createServer(app);

// ---------- websocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });
/** roomId -> Set<ws> */
const sockets = new Map();

function participants(roomId) {
  const byUser = new Map();
  for (const ws of sockets.get(roomId) || []) {
    if (!byUser.has(ws.userId)) byUser.set(ws.userId, { id: ws.userId, name: ws.userName, isOwner: ws.isOwner, ready: !!(rooms.get(roomId)?.ready || {})[ws.userId] });
  }
  return [...byUser.values()];
}

/** What one user may see: other people's notes are face down while writing, vote totals only in discussion. */
function viewFor(room, ws) {
  const me = ws.userId;
  const hide = room.phase === 'write';
  const showTotals = room.phase === 'discuss';
  const cards = room.cards.map((c) => {
    const mine = c.authorId === me;
    const hidden = hide && !mine && c.kind !== 'sticker';
    const size = cardSize(c);
    return {
      id: c.id,
      kind: c.kind === 'image' || c.kind === 'sticker' ? c.kind : 'note',
      x: c.x, y: c.y, z: c.z, w: size.w, h: size.h,
      imgUrl: c.kind === 'image' && !hidden ? `/img/${room.id}/${c.imgKey}` : null,
      color: c.color,
      text: hidden ? null : c.text,
      authorName: hidden ? null : c.authorName,
      mine,
      myVotes: c.votes[me] || 0,
      votes: showTotals ? Object.values(c.votes).reduce((a, b) => a + b, 0) : null,
      reactions: hidden ? [] : Object.entries(c.reactions || {}).map(([e, who]) => ({ e, n: Object.keys(who).length, mine: !!who[me], names: Object.values(who) })).filter((r) => r.n),
      createdAt: c.createdAt,
    };
  });
  return {
    id: room.id,
    name: room.name,
    phase: room.phase,
    votesPerUser: room.votesPerUser,
    votesUsed: room.cards.reduce((a, c) => a + (c.votes[me] || 0), 0),
    timerEndsAt: room.timerEndsAt,
    serverNow: Date.now(),
    board: boardOf(room),
    music: room.music || null,
    zones: room.zones,
    cards,
    actions: room.actions,
    isOwner: ws.isOwner,
    me: { id: me, name: ws.userName },
    participants: participants(room.id),
  };
}

function broadcast(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const ws of sockets.get(roomId) || []) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'state', state: viewFor(room, ws) }));
  }
}

function relay(roomId, from, payload) {
  const msg = JSON.stringify(payload);
  for (const ws of sockets.get(roomId) || []) {
    if (ws !== from && ws.readyState === ws.OPEN) ws.send(msg);
  }
}

const sendError = (ws, message) => ws.send(JSON.stringify({ type: 'error', message }));
const findCard = (room, id) => room.cards.find((c) => c.id === id);
const canEdit = (ws, card) => card.authorId === ws.userId || ws.isOwner;

const handlers = {
  addCard(room, ws, m) {
    if (room.cards.length >= LIMITS.cardsPerRoom) return sendError(ws, 'Osiągnięto limit karteczek w pokoju');
    const taken = (cid) => findCard(room, cid) || (room.trash || []).some((c) => c.id === cid);
    const id = isId(m.cardId) && !taken(m.cardId) ? m.cardId : newId(6);
    let image = null;
    if (m.kind === 'sticker') {
      if (!STICKERS.includes(m.emoji)) return sendError(ws, 'Nieznana emotka');
      image = { kind: 'sticker', text: m.emoji, w: STICKER, h: STICKER };
    } else if (m.kind === 'image') {
      const match = typeof m.img === 'string' && /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(m.img);
      if (!match) return sendError(ws, 'Nieobsługiwany format obrazka');
      const buf = Buffer.from(match[2], 'base64');
      if (!buf.length || buf.length > LIMITS.imageBytes) return sendError(ws, 'Obrazek jest za duży');
      const imgs = room.cards.filter((c) => c.kind === 'image');
      if (imgs.length >= LIMITS.imagesPerRoom) return sendError(ws, 'Osiągnięto limit obrazków w pokoju');
      if ([...imgs, ...(room.trash || []).filter((c) => c.kind === 'image')].reduce((a, c) => a + (c.bytes || 0), 0) + buf.length > LIMITS.imageBytesPerRoom) return sendError(ws, 'Osiągnięto limit miejsca na obrazki w pokoju');
      const key = newId(16);
      try {
        store.putImage(key, buf, match[1]);
      } catch {
        return sendError(ws, 'Nie udało się zapisać obrazka');
      }
      const ar = clamp(num(m.ar, 0.75), 0.05, 20);
      const w = Math.round(clamp(num(m.w, 320), 60, 1200));
      image = { kind: 'image', imgKey: key, mime: match[1], bytes: buf.length, ar, w, h: Math.max(30, Math.round(w * ar)) };
    }
    const size = image || NOTE;
    const B = boardOf(room);
    const card = {
      id,
      x: Math.round(clamp(num(m.x, 100), 0, B.w - size.w)),
      y: Math.round(clamp(num(m.y, 100), 0, B.h - size.h)),
      z: Date.now(),
      color: COLORS.includes(m.color) ? m.color : COLORS[0],
      text: clean(m.text, LIMITS.text),
      authorId: ws.userId,
      authorName: ws.userName,
      votes: {},
      createdAt: Date.now(),
      ...(image || {}),
    };
    if (card.kind === 'sticker') { delete card.w; delete card.h; }
    room.cards.push(card);
    growBoard(room, card.x + size.w, card.y + size.h);
  },
  updateCard(room, ws, m) {
    const card = findCard(room, m.cardId);
    if (!card) return;
    const moving = m.x !== undefined || m.y !== undefined;
    const editing = m.text !== undefined || m.color !== undefined || m.w !== undefined;
    if (moving) {
      if (room.phase === 'write' && card.authorId !== ws.userId) return sendError(ws, 'Do odkrycia możesz przesuwać tylko swoje karteczki');
      const size = cardSize(card);
      const B = boardOf(room);
      card.x = Math.round(clamp(num(m.x, card.x), 0, B.w - size.w));
      card.y = Math.round(clamp(num(m.y, card.y), 0, B.h - size.h));
      card.z = Date.now();
      growBoard(room, card.x + size.w, card.y + size.h);
    }
    if (editing) {
      if (!canEdit(ws, card)) return sendError(ws, 'Możesz zmieniać tylko swoje karteczki');
      if (typeof m.text === 'string' && card.kind !== 'sticker') card.text = clean(m.text, LIMITS.text);
      if (COLORS.includes(m.color)) card.color = m.color;
      if (card.kind === 'image' && typeof m.w === 'number') {
        card.w = Math.round(clamp(m.w, 60, Math.min(1200, boardOf(room).w - card.x)));
        card.h = Math.max(30, Math.round(card.w * card.ar));
      }
    }
  },
  deleteCard(room, ws, m) {
    const card = findCard(room, m.cardId);
    if (!card) return;
    if (!canEdit(ws, card)) return sendError(ws, 'Możesz usuwać tylko swoje karteczki');
    room.cards = room.cards.filter((c) => c !== card);
    room.trash = room.trash || [];
    room.trash.push({ ...card, deletedBy: ws.userId });
    if (room.trash.length > TRASH_SIZE) removeImages(room.trash.splice(0, room.trash.length - TRASH_SIZE));
  },
  restoreCard(room, ws, m) {
    const i = (room.trash || []).findIndex((c) => c.id === m.cardId);
    if (i < 0 || findCard(room, m.cardId)) return;
    const { deletedBy, ...card } = room.trash[i];
    if (deletedBy !== ws.userId && !ws.isOwner) return sendError(ws, 'Możesz przywrócić tylko karteczki usunięte przez siebie');
    if (room.cards.length >= LIMITS.cardsPerRoom) return sendError(ws, 'Osiągnięto limit karteczek w pokoju');
    room.trash.splice(i, 1);
    room.cards.push({ ...card, z: Date.now() });
  },
  vote(room, ws, m) {
    if (room.phase !== 'vote') return sendError(ws, 'Głosowanie nie jest teraz aktywne');
    const card = findCard(room, m.cardId);
    if (!card || card.kind === 'sticker') return;
    const used = room.cards.reduce((a, c) => a + (c.votes[ws.userId] || 0), 0);
    const current = card.votes[ws.userId] || 0;
    if (m.delta === 1) {
      if (used >= room.votesPerUser) return sendError(ws, 'Wykorzystałeś(-aś) wszystkie głosy');
      card.votes[ws.userId] = current + 1;
    } else if (m.delta === -1 && current > 0) {
      if (current === 1) delete card.votes[ws.userId];
      else card.votes[ws.userId] = current - 1;
    }
  },
  react(room, ws, m) {
    const card = findCard(room, m.cardId);
    if (!card || card.kind === 'sticker' || !REACTIONS.includes(m.emoji)) return;
    if (room.phase === 'write' && card.authorId !== ws.userId) return sendError(ws, 'Na zakryte karteczki można reagować po odkryciu');
    card.reactions = card.reactions || {};
    const who = (card.reactions[m.emoji] = card.reactions[m.emoji] || {});
    if (who[ws.userId]) delete who[ws.userId];
    else who[ws.userId] = ws.userName;
    if (!Object.keys(who).length) delete card.reactions[m.emoji];
  },
  setReady(room, ws, m) {
    room.ready = room.ready || {};
    if (m.ready) room.ready[ws.userId] = true;
    else delete room.ready[ws.userId];
  },
  growBoard(room, ws, m) {
    const b = boardOf(room);
    if (m.axis !== 'h') b.w = Math.min(BOARD_MAX.w, b.w + 1500);
    if (m.axis !== 'w') b.h = Math.min(BOARD_MAX.h, b.h + 1000);
  },
  addAction(room, ws, m) {
    const text = clean(m.text, 500);
    if (!text) return;
    if (room.actions.length >= LIMITS.actionsPerRoom) return sendError(ws, 'Osiągnięto limit akcji');
    room.actions.push({ id: newId(6), text, assignee: clean(m.assignee, LIMITS.name), done: false, createdAt: Date.now() });
  },
  updateAction(room, ws, m) {
    const a = room.actions.find((x) => x.id === m.actionId);
    if (!a) return;
    if (typeof m.done === 'boolean') a.done = m.done;
    if (clean(m.text, 500)) a.text = clean(m.text, 500);
    if (typeof m.assignee === 'string') a.assignee = clean(m.assignee, LIMITS.name);
  },
  deleteAction(room, ws, m) {
    room.actions = room.actions.filter((x) => x.id !== m.actionId);
  },
  // ----- facilitator only -----
  setPhase(room, ws, m) {
    if (!PHASES.includes(m.phase)) return;
    if (m.phase !== room.phase) room.ready = {};
    room.phase = m.phase;
  },
  setMusic(room, ws, m) {
    room.music = MUSIC.includes(m.track) ? { track: m.track, startedAt: Date.now() } : null;
  },
  transferOwner(room, ws, m) {
    const targets = [...(sockets.get(room.id) || [])].filter((s) => s.userId === m.userId);
    if (!targets.length || m.userId === ws.userId) return sendError(ws, 'Ta osoba nie jest teraz w pokoju');
    room.ownerToken = newId(18);
    for (const s of sockets.get(room.id) || []) {
      s.isOwner = s.userId === m.userId;
      if (s.isOwner && s.readyState === s.OPEN) s.send(JSON.stringify({ type: 'owner', token: room.ownerToken }));
    }
  },
  startTimer(room, ws, m) {
    room.timerEndsAt = Date.now() + clamp(parseInt(m.seconds, 10) || 0, 10, 3600) * 1000;
  },
  stopTimer(room) {
    room.timerEndsAt = null;
  },
  setZones(room, ws, m) {
    if (!Array.isArray(m.zones)) return;
    room.zones = m.zones.slice(0, LIMITS.zones).map((z) => cleanZone(z, boardOf(room))).filter(Boolean);
    for (const z of room.zones) growBoard(room, z.x + z.w, z.y + z.h);
  },
  deleteRoom(room) {
    rooms.delete(room.id);
    store.markDeleted(room.id);
    removeImages([...room.cards, ...(room.trash || [])]);
    for (const s of sockets.get(room.id) || []) {
      if (s.readyState === s.OPEN) s.send(JSON.stringify({ type: 'deleted' }));
    }
  },
};
const OWNER_ONLY = new Set(['setPhase', 'startTimer', 'stopTimer', 'setZones', 'deleteRoom', 'setMusic', 'transferOwner']);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.connId = newId(4);
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m.type !== 'string') return;

    if (m.type === 'join') {
      const room = rooms.get(m.roomId);
      if (!room) return sendError(ws, 'Pokój nie istnieje');
      const name = clean(m.name, LIMITS.name);
      if (!name) return sendError(ws, 'Podaj imię');
      if (ws.roomId) sockets.get(ws.roomId)?.delete(ws);
      ws.roomId = room.id;
      ws.userId = isId(m.userId) ? m.userId : newId(9);
      ws.userName = name;
      ws.isOwner = typeof m.ownerToken === 'string' && m.ownerToken === room.ownerToken;
      if (!sockets.has(room.id)) sockets.set(room.id, new Set());
      sockets.get(room.id).add(ws);
      for (const c of room.cards) if (c.authorId === ws.userId) c.authorName = name;
      room.touchedAt = Date.now();
      store.markDirty(room.id);
      return broadcast(room.id);
    }

    const room = ws.roomId && rooms.get(ws.roomId);
    if (!room) return sendError(ws, 'Najpierw dołącz do pokoju');

    // live cursor and drag position: passed on, never stored
    if (m.type === 'presence') {
      const pt = (p) => (p && typeof p === 'object' ? { x: Math.round(num(p.x, 0)), y: Math.round(num(p.y, 0)) } : null);
      const drag = m.drag && isId(m.drag.id) ? { id: m.drag.id, ...pt(m.drag) } : null;
      return relay(room.id, ws, { type: 'presence', connId: ws.connId, userId: ws.userId, name: ws.userName, cur: pt(m.cur), drag });
    }

    const handler = Object.prototype.hasOwnProperty.call(handlers, m.type) && handlers[m.type];
    if (!handler) return;
    if (OWNER_ONLY.has(m.type) && !ws.isOwner) return sendError(ws, 'Tylko prowadzący może to zrobić');
    handler(room, ws, m);
    if (!rooms.has(room.id)) return; // deleted
    room.touchedAt = Date.now();
    store.markDirty(room.id);
    broadcast(room.id);
  });

  ws.on('close', () => {
    if (!ws.roomId) return;
    const set = sockets.get(ws.roomId);
    set?.delete(ws);
    if (set && set.size === 0) sockets.delete(ws.roomId);
    relay(ws.roomId, ws, { type: 'presence', connId: ws.connId, gone: true });
    broadcast(ws.roomId);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000).unref();

const cleanup = setInterval(() => {
  const cutoff = Date.now() - ROOM_TTL_MS;
  for (const [id, r] of rooms) if ((r.touchedAt || r.createdAt) < cutoff && !sockets.has(id)) {
      rooms.delete(id);
      store.markDeleted(id);
      removeImages([...r.cards, ...(r.trash || [])]);
    }
}, 1000 * 60 * 60).unref();
wss.on('close', () => {
  clearInterval(heartbeat);
  clearInterval(cleanup);
});

const ready = loadRooms();

if (require.main === module) {
  ready
    .then(() => server.listen(PORT, () => console.log(`Retro działa na http://localhost:${PORT}`)))
    .catch((e) => {
      console.error('Nie udało się wczytać pokoi, serwer nie wystartuje:', e.message);
      process.exit(1);
    });
  // Render stops the server with SIGTERM (sleep, restart, redeploy): write pending changes first
  let stopping = false;
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      if (stopping) return;
      stopping = true;
      console.log('Zapisuję zmiany przed zatrzymaniem…');
      const done = () => process.exit(0);
      store.close().then(done, done);
      setTimeout(done, 8000).unref();
    });
  }
}

module.exports = { server, rooms, ready, store };
