const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { io } = require('../../frontend/node_modules/socket.io-client');
const { createHub } = require('../server');
const { readProject, editProject } = require('../project');
const { sqliteStore, mongoStore } = require('../config/db');
const { javascript, dockerArgs, docker } = require('../runner');
const { mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const http = require('node:http');

function startOn(server) {
  return promisify(execFile)(process.execPath, [require.resolve('../server')], {
    env: { ...process.env, PORT: String(server.address().port), SYNVORA_DB: 'sqlite', SQLITE_FILE: ':memory:' },
    timeout: 10000,
  });
}

test('a duplicate start reports the live Synvora URL and exits successfully', async t => {
  const hub = createHub({ db: sqliteStore(':memory:') });
  t.after(() => hub.close());
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  const { stdout } = await startOn(hub.server);
  assert.ok(stdout.includes('already running at http://127.0.0.1:' + hub.server.address().port));
  assert.ok(stdout.includes('version ' + require('../package.json').version));
  assert.ok(hub.server.listening);
});

test('a different or unidentified Synvora version cannot masquerade as the new build', async t => {
  let version = '1.0.0-rc.2';
  const server = http.createServer((req, res) => res.end(JSON.stringify({ ok: true, service: 'synvora-workspace', version })));
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (const value of ['1.0.0-rc.2', undefined, 'unsafe\ntext']) {
    version = value;
    await assert.rejects(startOn(server), error => {
      assert.equal(error.code, 1);
      assert.ok(error.stderr.includes('version ' + (value === '1.0.0-rc.2' ? value : 'unknown')));
      assert.ok(error.stderr.includes('This checkout is ' + require('../package.json').version));
      assert.match(error.stderr, /Ctrl\+C/);
      assert.doesNotMatch(error.stderr, /unsafe/);
      return true;
    });
    assert.ok(server.listening);
  }
});

test('an unrelated healthy server gets a port hint and stays running', async t => {
  const server = http.createServer((req, res) => res.end('{"ok":true}'));
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await assert.rejects(startOn(server), err => {
    assert.equal(err.code, 1);
    assert.ok(err.stderr.includes('Port ' + server.address().port + ' is busy'));
    assert.ok(err.stderr.includes('$env:PORT='));
    assert.doesNotMatch(err.stderr, /Unhandled|EADDRINUSE/);
    return true;
  });
  assert.ok(server.listening);
});

test('browser service validates the listening host and origin for HTTP and realtime traffic', async t => {
  const hub = createHub({ db: sqliteStore(':memory:') });
  t.after(() => hub.close());
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  const port = hub.server.address().port;
  const url = 'http://127.0.0.1:' + port;
  const response = await fetch(url + '/api/health', { headers: { origin: url } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.includes("script-src 'self';"));
  assert.ok(csp.includes('frame-src http://localhost:' + port + '/__synvora_preview/;'));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  function status(path, headers) {
    return new Promise((resolve, reject) => {
      http.get(url + path, { headers }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject);
    });
  }
  for (const path of ['/api/health', '/socket.io/?EIO=4&transport=polling']) {
    assert.equal(await status(path, { host: 'outside.invalid' }), 403);
    assert.equal(await status(path, { origin: 'null' }), 403);
    assert.equal(await status(path, { origin: 'http://localhost:' + port }), 403);
    assert.equal(await status(path, { host: 'localhost:' + port, origin: 'http://localhost:' + port }), 200);
  }
});

test('SQLite reopens saved projects after a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'synvora-test-'));
  const path = join(dir, 'test.sqlite');
  const first = sqliteStore(path);
  first.createUser({ _id: 'owner', email: 'test@example.org', passwordHash: 'example' });
  first.createWorkspace({ _id: 'room', tenantId: 'owner', name: 'Example', code: '' });
  const initial = readProject(first.workspace('room'));
  const { project } = editProject(initial, { action: 'save', id: 'main', revision: 0, code: 'console.log(7)' });
  assert.ok(first.saveProject('room', null, project));
  assert.equal(first.saveProject('room', null, project), false);
  first.move('room', 'chat', { x: 3, y: 6 });
  first.close();
  const second = sqliteStore(path);
  try {
    const data = second.workspace('room');
    assert.equal(data.project.entries[0].revision, 1);
    assert.equal(data.project.entries[0].code, 'console.log(7)');
    assert.deepEqual(data.layout.chat, { x: 3, y: 6 });
  } finally {
    second.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
});

if (process.env.TEST_DOCKER === '1') {
  test('Docker runs JavaScript and keeps files separate', async () => {
    const { randomBytes } = require('node:crypto');
    const { execFileSync } = require('node:child_process');
    const [a, b] = [1, 2].map(() => randomBytes(12).toString('hex'));
    try {
      assert.deepEqual(await docker(a, 'node', 'console.log(6*7)'), { ok: true, output: '42' });
      assert.equal((await docker(a, 'bash', 'echo hello > note')).ok, true);
      assert.equal((await docker(a, 'bash', 'cat note')).output, 'hello');
      assert.equal((await docker(b, 'bash', 'test ! -f note')).ok, true);
    } finally {
      execFileSync('docker', ['volume', 'rm', 'nexus-' + a, 'nexus-' + b]);
    }
  });
}

test('JavaScript runner limits execution and does not expose Node', async () => {
  assert.deepEqual(await javascript('console.log(typeof process, typeof require, typeof fetch)'), {
    ok: true, output: 'undefined undefined undefined',
  });
  assert.equal((await javascript('6*7', true)).output, '42');
  assert.equal((await javascript('throw Error("must not run")', false, true)).ok, true);
  assert.equal((await javascript('const = 4', false, true)).ok, false);
  assert.equal((await javascript('while (true) {}')).ok, false);
  assert.equal((await javascript('throw Error("stop")')).ok, false);
  assert.equal((await javascript('console.log("a".repeat(20000))')).output.length, 16000);
});

test('Docker uses a named volume per workspace, never a host directory', () => {
  const id = 'a'.repeat(24);
  const args = dockerArgs(id, 'test', 'bash');
  assert.ok(args.includes('nexus-' + id + ':/workspace'));
  assert.ok(args.includes('--network=none'));
  assert.ok(args.includes('--read-only'));
  assert.throws(() => dockerArgs('../', 'test', 'bash'));
});

test('rooms, authentication, revision conflicts, persistence and sign-out', { timeout: 25000 }, async t => {
  const db = process.env.TEST_MONGO_URI ? await mongoStore(process.env.TEST_MONGO_URI) : sqliteStore(':memory:');
  const hub = createHub({ db });
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  const base = 'http://127.0.0.1:' + hub.server.address().port;
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    await hub.close();
  });
  async function request(path, cookie = '', body, expected = 200) {
    const response = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET', headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return { cookie: response.headers.get('set-cookie')?.split(';')[0], data };
  }
  async function connect(cookie, workspace, { denied = false, events } = {}) {
    const client = io(base, { auth: { workspace }, extraHeaders: { cookie }, forceNew: true, reconnection: false, autoConnect: false });
    clients.push(client);
    if (events) client.onAny((...packet) => events.push(packet));
    const ready = once(client, denied ? 'connect_error' : 'connect');
    client.connect();
    await ready;
    return client;
  }
  const send = (socket, event, body = {}) => socket.timeout(5000).emitWithAck(event, body);
  const suffix = Date.now() + '@example.org';
  const alice = { email: 'alice' + suffix, password: 'some-long-password' };
  const bob = { ...alice, email: 'bob' + suffix };
  await request('workspaces', '', undefined, 401);
  await request('register', '', { ...bob, password: 'short' }, 400);
  const a = (await request('register', '', alice)).cookie;
  const b = (await request('register', '', bob)).cookie;
  await request('register', '', alice, 409);
  await request('login', '', { ...alice, password: 'bad-password' }, 401);
  await request('workspaces', a, { name: 'Invalid', code: { source: 'invalid' } }, 400);
  await request('workspaces', a, { name: 'Too long', code: 'x'.repeat(64001) }, 400);
  for (const code of ['', '// ' + 'a'.repeat(63997)]) {
    const imported = await request('workspaces', a, { name: 'Local copy', code }, 201);
    const socket = await connect(a, imported.data._id);
    assert.equal((await send(socket, 'snapshot')).code, code);
    socket.disconnect();
  }
  const id = (await request('workspaces', a, { name: 'Project' }, 201)).data._id;
  const otherId = (await request('workspaces', b, { name: 'Private' }, 201)).data._id;
  await connect('', id, { denied: true });
  await connect(b, id, { denied: true });
  const home = 'workspaces/' + id + '/home';
  await request(home,b,{field:'pinned',value:true},403);
  await request(home,a,{field:'opened',value:true},400);
  await request(home,a,{field:'archived',value:'false'},400);
  await request(home,a,{field:'pinned',value:true});
  const members = 'workspaces/' + id + '/members';
  await request(members, b, { email: alice.email }, 403);
  await request(members, a, { email: bob.email });
  assert.equal((await request('workspaces', b)).data.length, 2);
  await request(home,b,{field:'archived',value:true});
  const owner = await connect(a, id);
  const mine = (await request('workspaces',a)).data.find(w=>w._id===id);
  const theirs = (await request('workspaces',b)).data.find(w=>w._id===id);
  assert.ok(mine.opened && mine.pinned && !mine.archived);
  assert.ok(theirs.archived && !theirs.pinned && !theirs.opened);
  await request(home,b,{field:'archived',value:false});
  const launch = await send(owner, 'preview-session');
  const url = base + '/__synvora_preview/' + launch.ticket;
  const preview = await fetch(url);
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-security-policy'), /sandbox allow-scripts;/);
  assert.ok((await preview.text()).includes(launch.proof));
  assert.equal((await fetch(url)).status, 404);
  const peer = await connect(b, id);
  const policy = { member: 'edit', editor: 'edit', viewer: 'read', allowCopies: true, shareResults: true };
  assert.match((await send(peer, 'database-policy', { seq: 0, policy, owner: true })).error, /owner/);
  assert.match((await send(peer, 'postgres', { action: 'browse', owner: true })).error, /owner/);
  assert.match((await send(owner, 'database-policy', { seq: 0, policy: { ...policy, viewer: 'edit' } })).error, /valid access/);
  assert.match((await send(owner, 'database-policy', { seq: 100, policy })).error, /project changed/);
  const access = await send(peer, 'snapshot');
  assert.equal(access.project.dbPolicy, undefined);
  assert.equal(access.project.dbAccess.copy, false);
  assert.equal(access.postgres, undefined);
  const privateEvents = [];
  const outsider = await connect(b, otherId, { events: privateEvents });
  // Both presence packets are sent on join. The snapshot acknowledgement comes
  // after them on this socket, even if they arrive separately from 'connect'.
  const initial = await send(outsider, 'snapshot');
  assert.equal(initial.workspaceId, otherId);
  assert.deepEqual(privateEvents, [['presence', [bob.email]], ['co-presence', []]]);
  privateEvents.length = 0;
  const received = once(peer, 'chat-message');
  await send(owner, 'chat-message', { text: 'hello', sender: 'Agent', workspaceId: otherId });
  assert.equal((await received)[0].sender, alice.email);
  await send(peer, 'chat-message', { text: '@agent echo hello' });
  // Bob is in both workspaces. Only his socket in the shared room should see Alice.
  const edit = { fileId: 'main', version: 0, client: randomUUID() };
  const joined = once(peer, 'co-presence');
  assert.equal((await send(owner, 'co-edit', edit)).revision, 0);
  assert.deepEqual((await joined)[0].map(person => person.name), [alice.email]);
  const left = once(peer, 'co-presence');
  await send(owner, 'co-edit', { ...edit, exit: true });
  assert.deepEqual((await left)[0], []);
  assert.ok((await send(owner, 'tile-moved', { tile: '__proto__', x: 2, y: 3 })).error);
  await send(owner, 'tile-moved', { tile: 'chat', x: 50, y: -22 });
  const code = 'console.log(7 * 6)';
  const changes = await Promise.all([owner, peer].map(client => send(client, 'save', { revision: 0, code })));
  assert.equal(changes.filter(c => c.conflict).length, 1);
  assert.ok((await send(owner, 'execute', { command: 'run', revision: 0 })).error);
  const result = once(peer, 'output');
  await send(owner, 'execute', { command: 'run', revision: 1 });
  assert.equal((await result)[0].output, '42');
  const snapshot = await send(await connect(a, id), 'snapshot');
  assert.equal(snapshot.code, code);
  assert.equal(snapshot.messages.length, 3);
  assert.deepEqual(snapshot.layout.chat, { x: 50, y: -22 });
  const extra = await send(owner, 'project', { action: 'create', seq: snapshot.project.seq, path: 'extra.js' });
  const saves = await Promise.all([
    send(peer, 'save', { fileId: extra.created, revision: 0, code: 'console.log(123)' }),
    send(owner, 'save', { fileId: 'main', revision: 1, code: 'console.log(456)' }),
  ]);
  assert.ok(saves.every(s => s.project && !s.conflict));
  const latest = (await send(peer, 'snapshot')).project;
  assert.deepEqual(latest.entries.map(e => e.code), ['console.log(456)', 'console.log(123)']);
  const output = once(owner, 'output');
  await send(peer, 'execute', { command: 'run', fileId: extra.created, revision: 1 });
  assert.equal((await output)[0].output, '123');
  const archived = await send(owner, 'project', { action: 'archive', seq: latest.seq, id: extra.created });
  assert.ok((await send(peer, 'project', { action: 'purge', seq: archived.project.seq, id: extra.created })).error);
  assert.ok((await send(peer, 'save', { fileId: extra.created, revision: 1, code: 'new' })).conflict);
  let seq = archived.project.seq;
  for (const path of ['notes.rb', 'types.d.ts', 'button.tsx']) {
    const other = await send(owner, 'project', { action: 'create', seq, path });
    seq = other.project.seq;
    const blocked = await send(peer, 'execute', { command: 'run', fileId: other.created, revision: 0 });
    assert.match(blocked.error, /JavaScript, TypeScript, Python or SQL/);
  }
  const query = await send(owner, 'project', { action: 'create', seq, path: 'team.SQL', code: 'SELECT 6 * 7 AS result' });
  assert.equal(snapshot.sql, true);
  const sqlRequest = { command: 'run', fileId: query.created, path: 'team.SQL', revision: 0 };
  assert.ok((await send(peer, 'execute', { ...sqlRequest, revision: 1 })).error);
  assert.ok((await send(peer, 'execute', { ...sqlRequest, path: 'old.sql' })).error);
  const sharedTable = once(owner, 'output');
  await send(peer, 'execute', sqlRequest);
  assert.deepEqual((await sharedTable)[0].tables[0].rows, [['42']]);
  seq = query.project.seq;
  const script = await send(owner, 'project', { action: 'create', seq, path: 'grade.PY' });
  const fileId = script.created;
  const pythonSave = await send(owner, 'save', { fileId, revision: 0,
    code: 'import os\nassert os.path.exists("main.js")\nassert not os.path.exists("extra.js")\nprint(int(input()) * 2)' });
  const payload = { command: 'run', fileId, revision: 1, seq: pythonSave.project.seq, stdin: '21' };
  for (const bad of [{ revision: 0 }, { seq: undefined }, { seq: 0 }, { extended: 'invalid' }, { path: 'old.py' }, { stdin: 'x'.repeat(4001) }, { stdin: null }]) {
    assert.ok((await send(peer, 'execute', { ...payload, ...bad })).error);
  }
  const commandEvent = once(owner, 'command');
  const pythonOutput = once(owner, 'output');
  await send(peer, 'execute', payload);
  assert.equal((await commandEvent)[0].command, 'run grade.PY · v1');
  assert.deepEqual((await pythonOutput)[0], { ok: true, output: '42' });
  const newHelper = await send(owner, 'project', { action: 'create', seq: payload.seq, path: 'helper.py' });
  assert.match((await send(peer, 'execute', payload)).error, /Project files have changed/);
  const loop = await send(owner, 'save', { fileId, revision: 1, code: 'while True: pass' });
  assert.equal(loop.project.seq, newHelper.project.seq + 1);
  const stopOutput = once(owner, 'output');
  const executing = send(peer, 'execute', { ...payload, seq: loop.project.seq, revision: 2, runId: 'cancel-early' });
  await send(peer, 'stop-python', { runId: 'cancel-early' });
  await executing;
  assert.match((await stopOutput)[0].output, /stopped/);
  const requirements = await send(owner, 'project', { action: 'create', seq: loop.project.seq, path: 'requirements.txt', code: 'six' });
  const next = await send(owner, 'project', { action: 'move', id: requirements.created, seq: requirements.project.seq, path: 'notes.txt' });
  const stale = await send(peer, 'project', { action: 'save', id: requirements.created, revision: 0,
    code: 'tabulate', seq: requirements.project.seq });
  assert.match(stale.error, /project changed/);
  assert.deepEqual((await send(owner, 'snapshot')).project, next.project);
  const invalid = { version: 1, entries: [{ path: '../bad.js', folder: false, code }] };
  const before = (await request('workspaces', a)).data;
  await request('workspaces', a, { name: 'Invalid copy', project: invalid }, 400);
  assert.deepEqual((await request('workspaces', a)).data, before);
  const final = await send(outsider, 'snapshot');
  assert.deepEqual(final.messages, []);
  assert.deepEqual(final.project, initial.project);
  assert.deepEqual(privateEvents, []);
  const closed = once(owner, 'disconnect');
  await request('logout', a, {});
  await closed;
  await request('me', a, undefined, 401);
  const signedIn = await request('login', '', alice);
  assert.equal(signedIn.data.email, alice.email);
  assert.ok(!signedIn.data.passwordHash);
});
