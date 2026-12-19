const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io } = require('socket.io-client');
const { randomBytes, randomUUID } = require('node:crypto');
const { createHub } = require('../server');
const { sqliteStore } = require('../config/db');
const { privateIP, parseInvite } = require('../team');

async function wait(socket, event) {
  try { return (await once(socket, event, { signal: AbortSignal.timeout(8000) }))[0]; }
  catch (error) { throw new Error('No ' + event + ' received', { cause: error }); }
}
const ask = (socket, event, data = {}) => socket.timeout(5000).emitWithAck(event, data);

async function device(t) {
  const hub = createHub({ db: sqliteStore(':memory:'), teamLoopback: true });
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  t.after(() => hub.close());
  const base = 'http://127.0.0.1:' + hub.server.address().port;
  let cookie = '';
  async function post(path, body) {
    const response = await fetch(base + '/api/' + path, { method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(response.ok);
    cookie ||= response.headers.get('set-cookie').split(';')[0];
    return response.json();
  }
  await post('register', { email: 'device@example.org', password: 'temporary-password' });
  return { post, open(auth) {
    const socket = io(base, { auth, forceNew: true, reconnection: false, extraHeaders: { cookie } });
    t.after(() => socket.disconnect());
    return socket;
  } };
}

test('only IPv4 private network or CGNAT addresses are eligible', () => {
  for (const ip of ['100.64.0.1', '10.0.1.2', '172.31.1.1', '192.168.1.35']) assert.ok(privateIP(ip));
  for (const ip of ['127.0.0.1', '0.0.0.0', '100.128.0.1', '172.32.1.1', '169.254.1.1', 'example.org', '8.8.8.8'])
    assert.ok(!privateIP(ip));
});

test('two independent hubs share one workspace only after approval, with revocable roles', { timeout: 30000 }, async t => {
  const host = await device(t);
  const other = await device(t);
  const room = await host.post('workspaces', { name: 'Study group', code: 'console.log(1)' });
  const owner = host.open({ workspace: room._id });
  await wait(owner, 'connect');
  const control = (action, data) => ask(owner, 'share-control', { action, ...data });
  assert.ok((await control('start', { address: '0.0.0.0' })).error);
  assert.deepEqual(await control('start', { address: '127.0.0.1' }), {});
  const { invitation: cancelled } = await control('invite', { role: 'viewer' });
  await control('cancel');
  const invalid = other.open({ invite: cancelled, name: 'River' });
  assert.match(await wait(invalid, 'team-ended'), /expired/);
  const hidden = await ask(owner, 'project', { action: 'create', seq: 0, path: 'old.txt', code: 'old notes' });
  await ask(owner, 'project', { action: 'archive', seq: 1, id: hidden.created });
  async function request(role) {
    const { invitation } = await control('invite', { role });
    assert.throws(() => parseInvite(invitation, false));
    const pending = wait(owner, 'share-state');
    const guest = other.open({ invite: invitation, name: 'River' });
    const check = await wait(guest, 'team-waiting');
    const { guests } = await pending;
    const approval = guests.find(g => g.status === 'pending');
    assert.match(check, /^\d{6}$/);
    assert.equal(approval.check, check);
    const id = approval.id;
    assert.ok((await ask(guest, 'snapshot')).error);
    const replay = other.open({ invite: invitation, name: 'Second' });
    assert.match(await wait(replay, 'team-ended'), /expired/);
    return { guest, id };
  }
  async function approve(role) {
    const { guest, id } = await request(role);
    const ready = wait(guest, 'team-ready');
    await control('approve', { id });
    assert.equal((await ready).role, role);
    return { guest, id };
  }
  const denied = await request('editor');
  const declined = wait(denied.guest, 'team-ended');
  await control('remove', { id: denied.id });
  assert.match(await declined, /declined/);
  const { guest, id } = await approve('editor');
  const { guest: viewer } = await approve('viewer');
  assert.equal((await ask(guest, 'snapshot')).code, 'console.log(1)');
  assert.equal((await ask(guest, 'snapshot')).project.entries.length, 1);
  assert.equal((await ask(owner, 'snapshot')).project.entries.length, 2);
  assert.ok((await ask(guest, 'project', { action: 'restore', seq: 2, id: hidden.created })).error);
  assert.ok((await ask(guest, 'preview-session')).ticket);
  const edit = { revision: 0, fileId: 'main', code: 'console.log(42)' };
  const watching = wait(viewer, 'live-edit');
  await ask(guest, 'live-edit', edit);
  assert.equal((await watching).code, edit.code);
  assert.equal((await ask(owner, 'snapshot')).code, 'console.log(1)');
  for (const event of ['save', 'execute', 'project', 'live-edit', 'co-edit']) assert.match((await ask(viewer, event, edit)).error, /read-only/);
  const saved = wait(owner, 'saved');
  assert.equal((await ask(guest, 'save', edit)).revision, 1);
  assert.equal((await saved).project.entries[0].code, edit.code);
  assert.ok((await ask(owner, 'save', { ...edit, code: 'stale' })).conflict);
  assert.ok((await ask(guest, 'execute', { command: '2+2' })).error);
  assert.ok((await ask(guest, 'chat-message', { text: '@agent check' })).error);
  const output = wait(viewer, 'output');
  await ask(guest, 'execute', { command: 'run', revision: 1 });
  assert.equal((await output).output, '42');
  const chat = wait(owner, 'chat-message');
  await ask(viewer, 'chat-message', { text: 'Got it', sender: 'Host' });
  assert.match((await chat).sender, /^River · Guest/);
  const removed = wait(guest, 'team-ended');
  await control('remove', { id });
  assert.match(await removed, /removed/);
  assert.ok((await ask(guest, 'snapshot')).error);
  const ended = wait(viewer, 'team-ended');
  await control('stop');
  assert.match(await ended, /stopped|closed/);
  assert.equal((await ask(owner, 'snapshot')).code, edit.code);
  await control('start', { address: '127.0.0.1' });
  const { invitation: fresh } = await control('invite', { role: 'editor' });
  const changed = fresh.split('~');
  changed[3] = cancelled.split('~')[3];
  const mismatch = other.open({ invite: changed.join('~'), name: 'River' });
  assert.match(await wait(mismatch, 'team-ended'), /verify/);
  await control('stop');
});

test('an interrupted connection resumes with its own secret until the owner signs out', { timeout: 20000 }, async t => {
  const host = await device(t);
  const room = await host.post('workspaces', { name: 'Reconnect', code: '//' });
  const owner = host.open({ workspace: room._id });
  await wait(owner, 'connect');
  const control = (action, data) => ask(owner, 'share-control', { action, ...data });
  await control('start', { address: '127.0.0.1' });
  const { invitation } = await control('invite', { role: 'editor' });
  const { host: address, port, cert, token } = parseInvite(invitation, true);
  const resume = randomBytes(32).toString('base64url');
  const pending = wait(owner, 'share-state');
  const peer = io('https://' + address + ':' + port, {
    transports: ['websocket'], ca: cert.toString(), auth: { token, resume, name: 'Guest' },
  });
  t.after(() => peer.disconnect());
  const { guests } = await pending;
  const first = wait(peer, 'team-ready');
  await control('approve', { id: guests[0].id });
  const { user } = await first;
  const edit = { fileId: 'main', version: 0, client: randomUUID() };
  assert.equal((await ask(peer, 'co-edit', edit)).revision, 0);
  assert.match((await ask(owner, 'save', { code: 'overwrite', revision: 0 })).error, /co-edited/);
  const offline = wait(owner, 'share-state');
  const resumed = wait(peer, 'team-ready');
  peer.io.engine.close();
  assert.equal((await offline).guests[0].status, 'offline');
  await ask(owner, 'co-edit', { ...edit, client: randomUUID(), changes: [[2, [0, ' host']]] });
  assert.deepEqual((await resumed).user, user);
  const offlineEdit = { ...edit, changes: [[2, [0, ' guest']]] };
  assert.equal((await ask(peer, 'co-edit', offlineEdit)).revision, 2);
  assert.equal((await ask(peer, 'co-edit', offlineEdit)).revision, 2);
  assert.equal((await ask(peer, 'snapshot')).code, '// host guest');
  assert.equal((await ask(owner, 'snapshot')).code, '// host guest');
  const ended = wait(peer, 'team-ended');
  await host.post('logout', {});
  assert.match(await ended, /stopped/);
});
