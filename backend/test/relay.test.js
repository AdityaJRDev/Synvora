const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const key = () => randomBytes(32).toString('base64url');
const fake = () => ({
  readyState: 1, bufferedAmount: 0, sent: [],
  send(frame) { this.sent.push(frame); },
  close() { this.readyState = 3; },
});

test('relay separates rooms and channels, rejects browser origins and closes stale routes', async () => {
  const { Switch, handshake } = await import('../../relay/room.mjs');
  const rooms = new Switch();
  const a = key(), b = key();
  assert.equal(handshake('/v1/host', a, 'https://example.org'), null);
  assert.equal(handshake('/v1/host', 'short'), null);
  assert.equal(handshake('/v1/host?key', a), null);
  const join = room => rooms.reserve(handshake('/v1/join', room), 'guest');
  const host = room => rooms.reserve(handshake('/v1/host', room), 'host');
  assert.equal(join(a), 404);
  const [one, two, guest, other] = [fake(), fake(), fake(), fake()];
  rooms.attach(one, host(a));
  rooms.attach(two, host(b));
  assert.equal(host(a), 409);
  rooms.attach(guest, join(a));
  rooms.attach(other, join(b));
  rooms.message(guest, Buffer.from([22, 3, 1]));
  const frame = one.sent.at(-1);
  assert.deepEqual(Array.from(frame.slice(4)), [22, 3, 1]);
  rooms.message(one, frame);
  assert.equal(guest.sent.length, 1);
  assert.equal(other.sent.length, 0);
  assert.equal(two.sent.length, 2);
  rooms.message(other, 'forged-close');
  assert.equal(other.readyState, 3);
  rooms.hosts.get(a).expires = Date.now() - 1;
  rooms.expire();
  assert.equal(guest.readyState, 3);
  assert.equal(join(a), 404);
  assert.equal(two.readyState, 1);
  rooms.drop(two);
  assert.equal(rooms.peers.size, 0);
});

test('relay limits traffic, rooms, unauthenticated attempts and simultaneous guest channels', async () => {
  const { Switch, maxFrame } = await import('../../relay/room.mjs');
  const rooms = new Switch();
  const room = key();
  for (let i = 0; i < 12; i++) rooms.attach(fake(), rooms.reserve({ room: i ? key() : room, host: true }, 'host'));
  assert.equal(rooms.reserve({ room: key(), host: true }, 'host'), 503);
  const guests = [fake(), fake(), fake(), fake()];
  const join = () => rooms.reserve({ room, host: false }, 'client');
  for (const ws of guests) rooms.attach(ws, join());
  assert.equal(join(), 503);
  rooms.message(guests[0], new Uint8Array(maxFrame + 1));
  rooms.message(guests[1], Buffer.from('unframed'));
  for (let i = 0; i < 257; i++) rooms.message(guests[2], Buffer.from([22]));
  assert.deepEqual(guests.map(g => g.readyState), [3, 3, 3, 1]);
  for (let i = 0; i < 40; i++) rooms.reserve({ room: key(), host: false }, 'another');
  assert.equal(rooms.reserve({ room, host: false }, 'another'), 429);
});
