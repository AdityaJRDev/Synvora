const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io } = require('socket.io-client');
const { randomBytes, randomUUID } = require('node:crypto');
const { ChangeSet } = require('@codemirror/state');
const { createHub } = require('../server');
const { sqliteStore } = require('../config/db');
const { WebSocketServer } = require('ws');
const { RelayAgent, endpoint } = require('../relay');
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

async function route(t, internet) {
  if (!internet) return { address: '127.0.0.1' };
  if (process.env.TEST_SYNVORA_RELAY) return { mode: 'internet', relay: process.env.TEST_SYNVORA_RELAY };
  const { createRelay } = await import('../../relay/server.mjs');
  const relay = createRelay(WebSocketServer);
  t.after(() => relay.close());
  relay.server.listen(0, '127.0.0.1');
  await once(relay.server, 'listening');
  // The noServer adapter handles upgrades directly, so observe the switch itself.
  const forward = relay.rooms.message.bind(relay.rooms);
  let frames = 0;
  relay.rooms.message = (ws, data) => {
    if (typeof data !== 'string') frames++;
    for (const sample of ['console.log', 'Study group', 'River', 'chat-message', 'Guest'])
      assert.ok(!data.includes(sample), 'No plaintext project or guest data at relay');
    forward(ws, data);
  };
  t.after(() => assert.ok(frames > 0, 'Observed binary relay traffic'));
  return { mode: 'internet', relay: 'ws://127.0.0.1:' + relay.server.address().port };
}

test('custom relay endpoints require a public WSS hostname without credentials, paths or ports', () => {
  for (const value of ['ws://127.0.0.1:8787','wss://127.0.0.1','wss://localhost','wss://a.internal',
    'wss://relay.example.org:8080', 'wss://user:pass@example.org', 'wss://example.org/?token=bad', 'http://example.org'])
    assert.throws(() => endpoint(value));
  assert.equal(endpoint('wss://relay.example.org'), 'wss://relay.example.org');
});

for (const internet of [false, true]) {
const mode = internet ? 'relay' : 'private';
test(mode + ': two independent hubs share one workspace only after approval, with revocable roles', { timeout: 60000 }, async t => {
  const network = await route(t, internet);
  const host = await device(t);
  const other = await device(t);
  const room = await host.post('workspaces', { name: 'Study group', code: 'console.log(1)' });
  const owner = host.open({ workspace: room._id });
  await wait(owner, 'connect');
  const control = (action, data) => ask(owner, 'share-control', { action, ...data });
  assert.ok((await control('start', { address: '0.0.0.0' })).error);
  assert.deepEqual(await control('start', network), {});
  const { invitation: cancelled } = await control('invite', { role: 'viewer' });
  await control('cancel');
  const invalid = other.open({ invite: cancelled, name: 'River' });
  assert.match(await wait(invalid, 'team-ended'), /expired/);
  const hidden = await ask(owner, 'project', { action: 'create', seq: 0, path: 'old.txt', code: 'old notes' });
  await ask(owner, 'project', { action: 'archive', seq: 1, id: hidden.created });
  async function request(role) {
    const { invitation } = await control('invite', { role });
    if (network.relay?.startsWith('wss://')) assert.equal(parseInvite(invitation, false).relay, network.relay);
    else assert.throws(() => parseInvite(invitation, false));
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
  const named = { action: 'create', seq: 2, label: 'Review' };
  assert.match((await ask(viewer, 'history', named)).error, /read-only/);
  assert.match((await ask(viewer, 'branch-board', {action:'read'})).error, /read-only/);
  assert.match((await ask(viewer, 'branch-board', {action:'propose'})).error, /read-only/);
  assert.deepEqual(await ask(guest, 'history', named), { ok: true });
  const { versions } = await ask(owner, 'history', { action: 'list' });
  assert.equal(versions[0].label, 'Review');
  assert.equal(versions[0].data, undefined);
  for (const action of ['list', 'inspect', 'restore', 'delete']) {
    const result = await ask(guest, 'history', { action, version: versions[0].id, seq: 2 });
    assert.match(result.error, /owner/);
  }
  assert.equal((await ask(guest, 'snapshot')).code, 'console.log(1)');
  assert.equal((await ask(guest, 'snapshot')).project.entries.length, 1);
  assert.equal((await ask(owner, 'snapshot')).project.entries.length, 2);
  const large = { fileId: 'main', revision: 0, code: 'あ'.repeat(63000) };
  const largeUpdate = wait(viewer, 'live-edit');
  assert.ok(!(await ask(guest, 'live-edit', large)).error);
  assert.equal((await largeUpdate).code.length, large.code.length);
  assert.ok((await ask(guest, 'project', { action: 'restore', seq: 2, id: hidden.created })).error);
  assert.ok((await ask(guest, 'preview-session')).ticket);
  const html = await ask(owner, 'project', { action: 'create', seq: 2, path: 'index.html', code: '<p>Hello</p>' });
  const start = { action: 'start', seq: 3, pageId: html.created, narrow: false, presenter: 'Host', code: 'private' };
  assert.match((await ask(viewer, 'present', start)).error, /read-only/);
  assert.ok((await ask(guest, 'present', { ...start, seq: 2 })).error);
  assert.ok((await ask(owner, 'present', { ...start, pageId: 'main' })).error);
  assert.ok((await ask(guest, 'present', { ...start, narrow: 'true' })).error);
  const notice = wait(viewer, 'presentation');
  const demo = await ask(guest, 'present', start);
  const shown = await notice;
  assert.match(shown.presenter, /^River · Guest/);
  assert.deepEqual(shown, { presenter: shown.presenter, id: demo.id, seq: 3, pageId: html.created, narrow: false });
  assert.deepEqual((await ask(owner, 'snapshot')).presentation, shown);
  assert.ok((await ask(owner, 'present', start)).error);
  const select = { ...start, id: demo.id, action: 'select', narrow: true };
  assert.ok((await ask(owner, 'present', select)).error);
  const resized = wait(viewer, 'presentation');
  await ask(guest, 'present', select);
  assert.equal((await resized).narrow, true);
  const stopped = wait(viewer, 'presentation');
  assert.deepEqual(await ask(owner, 'present', { action: 'stop', id: demo.id }), {});
  assert.equal(await stopped, null);
  const next = await ask(owner, 'present', start);
  assert.notEqual(next.id, demo.id);
  assert.ok((await ask(guest, 'present', select)).error);
  const edit = { revision: 0, fileId: 'main', code: 'console.log(42)' };
  const watching = wait(viewer, 'live-edit');
  await ask(guest, 'live-edit', edit);
  assert.equal((await watching).code, edit.code);
  assert.equal((await ask(owner, 'snapshot')).code, 'console.log(1)');
  for (const event of ['save', 'execute', 'stop-run', 'project', 'live-edit', 'co-edit'])
    assert.match((await ask(viewer, event, edit)).error, /read-only/);
  const saved = wait(owner, 'saved');
  const cancelledDemo = wait(owner, 'presentation');
  assert.equal((await ask(guest, 'save', edit)).revision, 1);
  assert.equal(await cancelledDemo, null);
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
  const upload = { action: 'import', seq: 4, table: 'grades', text: 'score\n85' };
  assert.match((await ask(viewer, 'database', upload)).error, /read-only/);
  const bytes = Buffer.from(upload.text);
  const { token } = await ask(guest, 'database', { action: 'start', seq: 4, size: bytes.length });
  assert.ok(token);
  assert.equal((await ask(guest, 'database', { action: 'chunk', token, offset: 0, bytes })).offset, bytes.length);
  assert.equal((await ask(guest, 'database', { ...upload, text: undefined, token })).imported, 1);
  const projectSnapshot = (await ask(viewer, 'snapshot')).project;
  assert.ok(projectSnapshot.databaseRef?.bytes);
  assert.equal(projectSnapshot.database, undefined);
  const change = { action: 'edit', seq: 5, table: 'grades', change: { action: 'delete', id: '1' } };
  assert.match((await ask(viewer, 'database', change)).error, /read-only/);
  assert.match((await ask(guest, 'database', { ...change, seq: 4 })).error, /project changed/);
  assert.match((await ask(guest, 'database', upload)).error, /project changed/);
  const view = await ask(viewer, 'database', { action: 'inspect' });
  assert.deepEqual(view.view.rows, [['85']]);
  assert.equal(view.seq, 5);
  assert.match((await ask(guest, 'database', { action: 'portable' })).error, /denied/);
  const query = await ask(owner, 'project', { action: 'create', seq: 5, path: 'marks.sql', code: 'SELECT * FROM grades' });
  const settings = { member: 'read', editor: 'read', viewer: 'none', shareResults: false, allowCopies: false };
  assert.equal((await ask(viewer, 'snapshot')).project.seq, 6);
  const received = wait(viewer, 'saved');
  const restricted = await ask(owner, 'database-policy', { seq: 6, policy: settings });
  assert.deepEqual(restricted.project.dbPolicy, settings);
  const hiddenData = (await received).project;
  assert.equal(hiddenData.databaseRef, undefined);
  assert.equal(hiddenData.dbPolicy, undefined);
  assert.equal(hiddenData.dbAccess.mode, 'none');
  assert.match((await ask(viewer, 'database', { action: 'inspect' })).error, /denied/);
  assert.equal((await ask(viewer, 'snapshot')).project.databaseRef, undefined);
  assert.match((await ask(guest, 'database', { ...change, seq: 7 })).error, /denied/);
  assert.match((await ask(guest, 'database', { action: 'start', size: 5, seq: 7 })).error, /denied/);
  assert.deepEqual((await ask(guest, 'database', { action: 'inspect' })).view.rows, [['85']]);
  const run = { command: 'run', seq: 7, persistent: true, fileId: query.created, revision: 0 };
  assert.match((await ask(guest, 'execute', run)).error, /denied/);
  const leaks = [];
  for (const peer of [guest, viewer]) peer.on('output', data => leaks.push(data));
  const privateResult = wait(owner, 'output');
  await ask(owner, 'execute', run);
  assert.deepEqual((await privateResult).tables[0].rows, [['85']]);
  await ask(guest, 'snapshot');
  await ask(viewer, 'snapshot');
  assert.equal(leaks.length, 0);
  const people = await ask(owner, 'database-admin', { action: 'people' });
  assert.ok(people.people.some(person => person.id === id && person.role === 'editor'));
  const rules = { ...settings, users: [{ id, mode: 'edit' }], shareResults: true, allowCopies: true,
    tables: [{ name: 'grades', who: id, mode: 'none' }] };
  assert.equal((await ask(owner, 'database-policy', { seq: 7, policy: rules })).project.seq, 8);
  assert.deepEqual((await ask(guest, 'database', { action: 'inspect' })).view.names, []);
  assert.match((await ask(guest, 'database', { action: 'query', seq: 8, source: 'SELECT * FROM grades' })).error, /authorized|prohibited/i);
  assert.match((await ask(guest, 'database', { action: 'portable' })).error, /denied/);
  const ownOutput = wait(owner, 'output');
  await ask(owner, 'execute', { ...run, seq: 8 });
  assert.deepEqual((await ownOutput).tables[0].rows, [['85']]);
  await ask(guest, 'snapshot');
  assert.equal(leaks.length, 0);
  const { events } = await ask(owner, 'database-admin', { action: 'activity' });
  assert.ok(events.some(e => e.operation === 'Database query' && e.outcome === 'Failed'));
  assert.ok((await ask(guest, 'present', { ...start, seq: 8 })).id);
  const departed = wait(owner, 'presentation');
  const removed = wait(guest, 'team-ended');
  await control('remove', { id });
  assert.match(await removed, /removed/);
  assert.equal(await departed, null);
  assert.ok((await ask(guest, 'snapshot')).error);
  const ended = wait(viewer, 'team-ended');
  await control('stop');
  assert.match(await ended, /stopped|closed/);
  assert.equal((await ask(owner, 'snapshot')).code, edit.code);
  await control('start', network);
  const { invitation: fresh } = await control('invite', { role: 'editor' });
  const changed = fresh.split('~');
  changed[3] = cancelled.split('~')[3];
  const mismatch = other.open({ invite: changed.join('~'), name: 'River' });
  assert.match(await wait(mismatch, 'team-ended'), /verify/);
  await control('stop');
});

test(mode + ': a full team receives 100 ordered edits across five independent hubs', { timeout: 60000 }, async t => {
  const network = await route(t, internet);
  const host = await device(t);
  const room = await host.post('workspaces', { name: 'Team capacity', code: 'OK' });
  const owner = host.open({ workspace: room._id });
  await wait(owner, 'connect');
  const control = (action, data) => ask(owner, 'share-control', { action, ...data });
  assert.deepEqual(await control('start', network), {});
  const clients = [owner];
  for (let i = 1; i <= 4; i++) {
    const peer = await device(t);
    const { invitation } = await control('invite', { role: 'editor' });
    const state = wait(owner, 'share-state');
    const guest = peer.open({ invite: invitation, name: 'Writer ' + i });
    const check = await wait(guest, 'team-waiting');
    const request = (await state).guests.find(g => g.status === 'pending');
    assert.equal(request.check, check);
    const ready = wait(guest, 'team-ready');
    await control('approve', { id: request.id });
    assert.equal((await ready).role, 'editor');
    clients.push(guest);
  }
  assert.match((await control('invite', { role: 'editor' })).error, /four/);
  const ids = clients.map(() => randomUUID());
  const events = clients.map(() => []);
  clients.forEach((socket, i) => socket.on('co-update', update => events[i].push(update.seq)));
  let code = 'OK';
  for (let round = 0; round < 20; round++) {
    // All writers append at the same position from the same base revision.
    const inserts = clients.map((_, i) => '[' + round + '-' + i + ']');
    const replies = await Promise.all(clients.map((socket, i) => ask(socket, 'co-edit', {
      client: ids[i], fileId: 'main', version: round * clients.length,
      changes: [ChangeSet.of({ from: code.length, insert: inserts[i] }, code.length).toJSON()],
    })));
    for (const reply of replies) assert.ok(!reply.error && !reply.retry);
    const snapshots = await Promise.all(clients.map(socket => ask(socket, 'snapshot')));
    const next = snapshots[0].project.entries[0].code;
    assert.ok(next.startsWith(code));
    for (const insert of inserts) assert.equal(next.split(insert).length, 2);
    code = next;
    for (const snapshot of snapshots) {
      const file = snapshot.project.entries[0];
      assert.equal(file.revision, (round + 1) * clients.length);
      assert.equal(file.code, code);
    }
  }
  for (const list of events) assert.deepEqual(list, Array.from({ length: 100 }, (_, i) => i + 1));
  const ended = clients.slice(1).map(socket => wait(socket, 'team-ended'));
  await control('stop');
  await Promise.all(ended);
  assert.equal((await ask(owner, 'snapshot')).project.entries[0].code, code);
});

test(mode + ': an interrupted connection resumes with its own secret until the owner signs out', { timeout: 30000 }, async t => {
  const network = await route(t, internet);
  const host = await device(t);
  const room = await host.post('workspaces', { name: 'Reconnect', code: '//' });
  const owner = host.open({ workspace: room._id });
  await wait(owner, 'connect');
  const control = (action, data) => ask(owner, 'share-control', { action, ...data });
  await control('start', network);
  const { invitation } = await control('invite', { role: 'editor' });
  const { host: address, port, cert, token, relay, room: channel } = parseInvite(invitation, true);
  const resume = randomBytes(32).toString('base64url');
  const pending = wait(owner, 'share-state');
  const peer = io('https://' + address + ':' + port, {
    ...(relay ? { agent: new RelayAgent(relay, channel) } : {}),
    transports: ['websocket'], ca: cert.toString(), auth: { token, resume, name: 'Guest' },
  });
  t.after(() => peer.disconnect());
  const { guests } = await pending;
  const first = wait(peer, 'team-ready');
  await control('approve', { id: guests[0].id });
  const { user } = await first;
  const { versions } = await ask(owner, 'history', { action: 'create', seq: 0, label: 'Before joining' });
  const edit = { fileId: 'main', version: 0, client: randomUUID() };
  assert.equal((await ask(peer, 'co-edit', edit)).revision, 0);
  assert.match((await ask(owner, 'history', { action: 'restore', seq: 0, version: versions[0].id })).error, /Co-edit/);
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
}
