'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
process.env.DATA_FILE = path.join(os.tmpdir(), `retro-test-${process.pid}.json`);
const WebSocket = require('ws');
const { server } = require('../server');

let base;
before(() => new Promise((r) => server.listen(0, () => { base = `127.0.0.1:${server.address().port}`; r(); })));
after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));

async function createRoom() {
  const res = await fetch(`http://${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sprint 1', votesPerUser: 2 }) });
  return res.json();
}
function client(roomId, name, ownerToken) {
  const ws = new WebSocket(`ws://${base}/ws`);
  const c = { ws, state: null, errors: [], waiters: [] };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.type === 'state') c.state = m.state; else c.errors.push(m.message);
    c.waiters.splice(0).forEach((f) => f());
  });
  c.send = (type, p = {}) => ws.send(JSON.stringify({ type, ...p }));
  c.next = () => new Promise((r) => c.waiters.push(r));
  c.ready = new Promise((r) => ws.on('open', () => { c.send('join', { roomId, userId: name + '-user-id', name, ownerToken }); c.next().then(r); }));
  return c;
}
const settle = () => new Promise((r) => setTimeout(r, 80));

test('rooms are isolated and cards hidden while writing', async () => {
  const r1 = await createRoom();
  const r2 = await createRoom();
  const anna = client(r1.id, 'Anna', r1.ownerToken);
  const bob = client(r1.id, 'Bob');
  const other = client(r2.id, 'Ola');
  await Promise.all([anna.ready, bob.ready, other.ready]);
  await settle();
  assert.equal(anna.state.isOwner, true);
  assert.equal(bob.state.isOwner, false);
  assert.equal(anna.state.participants.length, 2);

  bob.send('addCard', { cardId: 'card-bob-1', x: 100, y: 200, color: '#ffb3c7', text: 'Tajny pomysł' });
  await settle();
  assert.equal(bob.state.cards[0].text, 'Tajny pomysł');
  assert.equal(anna.state.cards[0].text, null, 'hidden for others while writing');
  assert.equal(anna.state.cards[0].authorName, null, 'author hidden while writing');
  anna.send('updateCard', { cardId: 'card-bob-1', x: 500, y: 500 });
  await settle();
  assert.equal(bob.state.cards[0].x, 100, 'others cannot move a hidden card');
  assert.equal(other.state.cards.length, 0, 'other room unaffected');

  bob.send('setPhase', { phase: 'reveal' });
  await settle();
  assert.match(bob.errors.at(-1), /prowadzący/);
  anna.send('setPhase', { phase: 'vote' });
  await settle();
  assert.equal(anna.state.cards[0].text, 'Tajny pomysł');
  assert.equal(anna.state.cards[0].authorName, 'Bob', 'author shown after reveal');
  assert.equal(anna.state.cards[0].color, '#ffb3c7');
  anna.send('updateCard', { cardId: 'card-bob-1', x: 640, y: 320 });
  await settle();
  assert.deepEqual([bob.state.cards[0].x, bob.state.cards[0].y], [640, 320], 'anyone moves cards after reveal');

  const cardId = anna.state.cards[0].id;
  for (let i = 0; i < 3; i++) anna.send('vote', { cardId, delta: 1 });
  bob.send('vote', { cardId, delta: 1 });
  await settle();
  assert.equal(anna.state.votesUsed, 2, 'vote limit enforced');
  assert.equal(anna.state.cards[0].votes, null, 'totals hidden during voting');
  anna.send('setPhase', { phase: 'discuss' });
  await settle();
  assert.equal(bob.state.cards[0].votes, 3);

  anna.send('deleteCard', { cardId });
  await settle();
  assert.equal(bob.state.cards.length, 0, 'owner may delete any card');
  [anna, bob, other].forEach((c) => c.ws.close());
});

test('join requires a name and an existing room', async () => {
  const r = await createRoom();
  const c = client('nope', 'X');
  await c.ready;
  assert.equal(c.errors[0], 'Pokój nie istnieje');
  const d = client(r.id, '   ');
  await d.ready;
  assert.equal(d.errors[0], 'Podaj imię');
  c.ws.close(); d.ws.close();
});

test('images are stored, hidden while writing and served after reveal', async () => {
  const r = await createRoom();
  const anna = client(r.id, 'Anna', r.ownerToken);
  const bob = client(r.id, 'Bob');
  await Promise.all([anna.ready, bob.ready]);
  // 1x1 transparent PNG
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  bob.send('addCard', { cardId: 'img-bob-1', kind: 'image', img: png, x: 10, y: 10, w: 300, ar: 0.5 });
  bob.send('addCard', { kind: 'image', img: 'data:text/html;base64,PGgxPg==', x: 10, y: 10 });
  await settle();
  assert.match(bob.errors.at(-1), /format/);
  assert.equal(bob.state.cards.length, 1);
  const own = bob.state.cards[0];
  assert.equal(own.kind, 'image');
  assert.deepEqual([own.w, own.h], [300, 150]);
  assert.ok(own.imgUrl, 'author sees own image');
  assert.equal(anna.state.cards[0].imgUrl, null, 'hidden from others while writing');
  const res = await fetch(`http://${base}${own.imgUrl}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  anna.send('setPhase', { phase: 'reveal' });
  bob.send('updateCard', { cardId: 'img-bob-1', w: 400 });
  await settle();
  assert.equal(anna.state.cards[0].imgUrl, own.imgUrl);
  assert.deepEqual([anna.state.cards[0].w, anna.state.cards[0].h], [400, 200]);
  bob.send('deleteCard', { cardId: 'img-bob-1' });
  await settle();
  assert.equal((await fetch(`http://${base}${own.imgUrl}`)).status, 404);
  anna.ws.close(); bob.ws.close();
});

test('deleted cards can be restored by whoever deleted them', async () => {
  const r = await createRoom();
  const anna = client(r.id, 'Anna', r.ownerToken);
  const bob = client(r.id, 'Bob');
  await Promise.all([anna.ready, bob.ready]);
  bob.send('addCard', { cardId: 'undo-card-1', x: 50, y: 60, color: '#b9f0a8', text: 'Do cofnięcia' });
  await settle();
  bob.send('vote', { cardId: 'undo-card-1', delta: 1 });
  bob.send('deleteCard', { cardId: 'undo-card-1' });
  await settle();
  assert.equal(bob.state.cards.length, 0);
  bob.send('addCard', { cardId: 'undo-card-1', x: 0, y: 0, text: 'kolizja' });
  await settle();
  assert.notEqual(bob.state.cards[0].id, 'undo-card-1', 'a trashed id is not reused');
  const other = bob.state.cards[0].id;
  bob.send('deleteCard', { cardId: other });
  bob.send('restoreCard', { cardId: 'undo-card-1' });
  await settle();
  assert.equal(bob.state.cards.length, 1);
  assert.deepEqual([bob.state.cards[0].text, bob.state.cards[0].x, bob.state.cards[0].color], ['Do cofnięcia', 50, '#b9f0a8']);
  // a non-owner cannot restore what someone else deleted
  anna.send('deleteCard', { cardId: 'undo-card-1' });
  await settle();
  bob.send('restoreCard', { cardId: 'undo-card-1' });
  await settle();
  assert.equal(bob.state.cards.length, 0);
  assert.match(bob.errors.at(-1), /przywrócić/);
  anna.send('restoreCard', { cardId: 'undo-card-1' });
  await settle();
  assert.equal(bob.state.cards.length, 1);
  anna.ws.close(); bob.ws.close();
});
