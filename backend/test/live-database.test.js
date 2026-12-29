const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const { synchronizer } = require('../database-sync');
const { validateQuery } = require('../external-query');
const { sql } = require('../runner');
const { describe } = require('../audit');

test('external SQL only accepts a single read query with bounded parameters', () => {
  assert.match(validateQuery(' SELECT * FROM t WHERE a=?; ', ['word']), /LIMIT 101$/);
  assert.match(validateQuery('WITH q AS (SELECT $1) SELECT * FROM q', [1]), /WITH q/);
  for (const source of ['DELETE FROM t', 'SELECT 1; SELECT 2', 'SELECT 1 INTO example',
    'WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x', 'SELECT 1 FOR UPDATE', 'SELECT 1 /* comment */'])
    assert.throws(() => validateQuery(source, []));
  for (const args of [{}, [true], [[1]], [Infinity], Array(101).fill(0), ['x'.repeat(32000)]])
    assert.throws(() => validateQuery('SELECT ?', args));
  assert.equal(describe('postgres', { engine: 'mysql', action: 'query', source: 'private' }), 'MySQL query');
});

const start = { action: 'start', confirm: true, engine: 'mysql', table: 'live_tests', interval: 60, preview: 'ok', seq: 0 };
function fixture(t, manager) {
  const folder = fs.mkdtempSync(join(tmpdir(), 'synvora-live-'));
  const file = join(folder, 'library.sqlite');
  const path = join(folder, 'copy.jsonl');
  const states = [];
  const project = { seq: 0 };
  let rows = [['1', 'Alice'], ['2', null]];
  const session = {
    close() { this.closed = true; },
    async exportTable(key, signal, live) {
      assert.equal(key, 'ok');
      assert.equal(live, true);
      signal.throwIfAborted();
      fs.writeFileSync(path, rows.map(row => JSON.stringify(row) + '\n').join(''));
      return { path, digest: JSON.stringify(rows), page: { columns: ['id','name'], count: rows.length } };
    },
  };
  const socket = { data: { owner: true }, connected: true, emit: (_, data) => states.push(data) };
  const databaseFor = current => ({ file, workspace: 'one', ref: current.databaseRef });
  const running = new Set(['one']);
  const sync = synchronizer({
    socket, manager, id: 'one', running, read: async () => ({ ...project }), databaseFor, record() {},
    take: (engine, key) => key === 'ok' ? session : undefined,
    async persist(seq, ref, signal, beforeSave) {
      if (seq !== project.seq || signal.aborted) return false;
      if (beforeSave) await beforeSave();
      if (!ref) return true;
      project.seq++;
      project.databaseRef = ref;
      return true;
    },
  });
  t.after(() => { sync.stop(); fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); });
  return { states, project, socket, session, sync, path, running,
    change(next) { rows = next; },
    async edit(source) {
      const result = await sql(source, null, { database: databaseFor(project) });
      assert.ok(result.image, result.output);
      project.databaseRef = result.image;
      project.seq++;
    },
    async refresh() {
      running.clear();
      assert.deepEqual(await sync.request({ action: 'refresh' }), {});
      const deadline = Date.now() + 8000;
      while (states.at(-1)?.state === 'checking' || fs.existsSync(path)) {
        if (Date.now() > deadline) throw Error('Expected a completed check');
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    },
    async contents() {
      const result = await sql('SELECT * FROM live_tests ORDER BY id', null, { database: databaseFor(project) });
      assert.ok(result.ok, result.output);
      return result.tables[0].rows;
    } };
}

test('live sync requires owner confirmation, a fresh preview and a new destination', async t => {
  const f = fixture(t);
  f.socket.data.owner = false;
  assert.match((await f.sync.request(start)).error, /owner/);
  f.socket.data.owner = true;
  for (const patch of [{ interval: 1 }, { table: 'x y' }, { confirm: false }, { preview: 'old' }, { seq: 1 }])
    assert.ok((await f.sync.request({ ...start, ...patch })).error);
  assert.ok((await f.sync.request(start)).started);
  assert.equal(f.states.at(-1).state, 'waiting');
  await f.refresh();
  assert.equal(f.project.seq, 1);
  f.sync.stop();
  f.running.add('one');
  assert.ok((await f.sync.request({ ...start, seq: 1 })).started);
  f.change([['3','Other']]);
  await f.refresh();
  assert.equal(f.states.at(-1).state, 'error');
  assert.deepEqual(await f.contents(), [['1','Alice'], ['2', null]]);
});

test('unchanged checks skip history, changed copies include deletions and local changes stop sync', async t => {
  const f = fixture(t);
  await f.sync.request(start);
  await f.refresh();
  assert.equal(f.states.at(-1).state, 'live');
  assert.equal(f.project.seq, 1);
  await f.refresh();
  assert.equal(f.project.seq, 1);
  f.project.seq++; // A saved code file alone is harmless.
  f.change([['2', 'Bob'], ['3', 'new']]);
  await f.refresh();
  assert.deepEqual(await f.contents(), [['2', 'Bob'], ['3', 'new']]);
  assert.equal(f.project.seq, 3);
  assert.ok(!fs.existsSync(f.path));
  f.change([]);
  await f.refresh();
  assert.deepEqual(await f.contents(), []);
  f.project.dbAccessRevision = 5;
  await f.refresh();
  assert.equal(f.states.at(-1).state, 'error');
  assert.ok(f.session.closed);
  assert.equal(f.project.seq, 4);
});

test('stopping a sync cancels a pending source read before any publish', async t => {
  const f = fixture(t);
  await f.sync.request(start);
  let signal;
  f.session.exportTable = (_, abort) => new Promise(resolve => {
    signal = abort;
    abort.addEventListener('abort', () => resolve({ error: 'Cancelled' }));
  });
  const pending = f.refresh();
  await new Promise(resolve => setImmediate(resolve));
  f.sync.stop();
  await pending;
  assert.ok(signal.aborted);
  assert.equal(f.states.at(-1).state, 'stopped');
  assert.equal(f.project.seq, 0);
  assert.equal(f.running.size, 0);
});

test('two accounts see live saves while source credentials, query results and sync controls stay private', async t => {
  const { once } = require('node:events');
  const { io } = require('socket.io-client');
  const { createHub } = require('../server');
  const { sqliteStore } = require('../config/db');
  const folder = fs.mkdtempSync(join(tmpdir(), 'synvora-sync-team-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  let value = 'first';
  const source = {
    endpoint: { host: 'private-source' }, close() {},
    page: key => key === 'ok' ? {} : null,
    async request() { return { result: { rows: [['private-value']] } }; },
    async exportTable() {
      const path = join(folder, 'rows.jsonl');
      fs.writeFileSync(path, JSON.stringify([value]) + '\n');
      return { path, digest: value, page: { columns: ['item'], count: 1 } };
    },
  };
  // Substitute only the remote connector. Exercise the production hub, auth,
  // socket routing, SQLite worker, save event, table permissions and history.
  t.mock.method(require('../postgres'), 'session', () => source);
  const hub = createHub({ db: sqliteStore(':memory:'), teamLoopback: true });
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  t.after(() => hub.close());
  const base = 'http://127.0.0.1:' + hub.server.address().port;
  async function account(email) {
    let cookie = '';
    async function post(path, body) {
      const response = await fetch(base + '/api/' + path, { method: 'POST',
        headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.ok(response.ok);
      cookie ||= response.headers.get('set-cookie').split(';')[0];
      return response.json();
    }
    await post('register', { email, password: 'temporary-password' });
    return { post, open(workspace) {
      const socket = io(base, { auth: { workspace }, extraHeaders: { cookie }, forceNew: true, reconnection: false });
      t.after(() => socket.disconnect());
      return (event, body = {}) => socket.timeout(8000).emitWithAck(event, body);
    } };
  }
  const a = await account('owner@example.org');
  const b = await account('member@example.org');
  const { _id } = await a.post('workspaces', { name: 'Test link' });
  await a.post('workspaces/' + _id + '/members', { email: 'member@example.org' });
  const owner = a.open(_id), member = b.open(_id);
  const current = await owner('snapshot');
  assert.equal((await member('snapshot')).mysql, undefined);
  for (const action of ['start','stop','refresh','review','apply','pause','resume'])
    assert.match((await member('database-sync', { ...start, action })).error, /owner/);
  const query = { engine: 'mysql', action: 'query', source: 'SELECT 1' };
  assert.match((await member('postgres', query)).error, /owner/);
  assert.deepEqual((await owner('postgres', query)).result.rows, [['private-value']]);
  assert.ok((await owner('database-sync', { ...start, seq: current.project.seq })).started);
  async function checkMirror(expected) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const response = await member('database', { action: 'inspect', table: 'live_tests' });
      if (response.view?.rows?.[0]?.[0] === expected) return;
      await new Promise(resolve => setTimeout(resolve, 70));
    }
    assert.fail('Missing shared row ' + expected);
  }
  await checkMirror('first');
  value = 'second';
  await owner('database-sync', { action: 'refresh' });
  await checkMirror('second');
  const saved = (await owner('snapshot')).project;
  assert.ok(!JSON.stringify(await member('snapshot')).includes('private-value'));
  const policy = { ...saved.dbPolicy, tables: [{ who: 'member', name: 'live_tests', mode: 'none' }] };
  assert.ok((await owner('database-policy', { seq: saved.seq, policy })).project);
  assert.deepEqual((await member('database', { action: 'inspect' })).view.names, []);
  await owner('database-sync', { action: 'stop' });
});

test('four independent link IDs, case-insensitive destinations and targeted stop', async t => {
  const { sync } = fixture(t);
  const first = await sync.request(start);
  assert.match((await sync.request({ ...start, table: 'LIVE_TESTS' })).error, /already linked/);
  for (const table of ['a','b','c']) assert.ok((await sync.request({ ...start, table })).started);
  assert.match((await sync.request({ ...start, table:'d' })).error, /Four/);
  assert.ok((await sync.request({ action:'stop' })).error);
  assert.deepEqual(await sync.request({ action:'stop', linkId:first.linkId }), {});
  assert.ok((await sync.request({ ...start, table:'d' })).started);
});

test('review is owner-only, requires confirmation, and rejects stale local data and tokens', async t => {
  const f = fixture(t);
  let commits = 0;
  f.session.page = () => ({ keys:[0], twoWay:true, source:'lab.people' });
  f.session.apply = () => { commits++; };
  const { linkId } = await f.sync.request({ ...start, twoWay:true });
  await f.refresh();
  await f.edit("UPDATE live_tests SET name='local' WHERE id='1'");
  f.change([['1','remote'], ['2',null]]);
  await f.refresh();
  const { token, conflicts } = f.states.at(-1).review;
  assert.equal(conflicts, 1);
  const body = { linkId, token, action:'apply', confirm:true, choices:[{ use:'merge', fields:{ 1:'project' } }] };
  const review = { action:'review', linkId, token, index:0 };
  f.socket.data.owner = false;
  assert.match((await f.sync.request(review)).error, /owner/);
  assert.match((await f.sync.request(body)).error, /owner/);
  f.socket.data.owner = true;
  assert.equal((await f.sync.request(review)).change.project[1], 'local');
  assert.ok((await f.sync.request({ ...body, confirm:false })).error);
  await f.edit("UPDATE live_tests SET name='other' WHERE id='1'");
  assert.match((await f.sync.request(body)).error, /Project rows changed/);
  await f.refresh();
  assert.match((await f.sync.request(body)).error, /current batch/);
  assert.equal(commits, 0);
  const latest = { ...body, token:f.states.at(-1).review.token };
  const seq = f.project.seq;
  assert.ok((await f.sync.request(latest)).applied);
  assert.equal(f.project.seq, seq);
  assert.ok((await f.sync.request(latest)).error);
  assert.equal(commits, 1);
});

test('duplicate project keys pause the link until corrected', async t => {
  const f = fixture(t);
  f.session.page = () => ({ keys:[0], twoWay:true });
  f.session.apply = () => assert.fail();
  await f.sync.request({ ...start, twoWay:true });
  await f.refresh();
  await f.edit("INSERT INTO live_tests VALUES('1','duplicate')");
  await f.refresh();
  assert.match(f.states.at(-1).message, /duplicate/);
  await f.edit("DELETE FROM live_tests WHERE name='duplicate'");
  await f.refresh();
  assert.equal(f.states.at(-1).state, 'live');
});

test('checking the local mirror rejects triggers, incoming foreign keys and embedded zeros', async t => {
  const f = fixture(t);
  await f.sync.request(start);
  await f.refresh();
  const database = () => ({ file: join(dirname(f.path), 'library.sqlite'),
    workspace: 'one', ref: f.project.databaseRef });
  const inspect = () => sql('', null, { action:'read-mirror', database:database(), table:start.table,
    page:{ columns:['id','name'], twoWay:true } });
  await f.edit('CREATE TABLE unrelated(id TEXT)');
  assert.equal((await inspect()).ok, true);
  await f.edit('CREATE TRIGGER on_refresh AFTER DELETE ON live_tests BEGIN DELETE FROM unrelated; END');
  assert.equal((await inspect()).ok, false);
  await f.edit('DROP TRIGGER on_refresh; CREATE TABLE child(person TEXT REFERENCES live_tests(id))');
  assert.equal((await inspect()).ok, false);
  await f.edit("DROP TABLE child; UPDATE live_tests SET name='Ada' || char(0) || 'more'");
  assert.equal((await inspect()).ok, false);
});

test('a pending review cannot publish after access changes or an owner disconnect', async t => {
  const f = fixture(t);
  f.session.page = () => ({ keys:[0], twoWay:true });
  f.session.apply = () => assert.fail('An expired link must never write to the source');
  const { linkId } = await f.sync.request({ ...start, twoWay:true });
  await f.refresh();
  await f.edit("DELETE FROM live_tests WHERE id='1'");
  await f.refresh();
  const { token } = f.states.at(-1).review;
  f.project.dbAccessRevision = 1;
  const payload = { linkId, token, action:'apply', confirm:true, choices:[{ use:'merge' }] };
  assert.match((await f.sync.request(payload)).error, /permissions changed/);
  assert.ok(f.session.closed);
  f.socket.connected = false;
  f.sync.stop();
  assert.match((await f.sync.request(payload)).error, /active link/);
});

test('a refresh requested immediately after Live is accepted before snapshot cleanup finishes', async t => {
  const f = fixture(t);
  const emit = f.socket.emit;
  const retry = Promise.withResolvers();
  f.socket.emit = (event, data) => {
    emit(event, data);
    if (data.state === 'live') queueMicrotask(() => {
      // Simulate a busy workspace so a second export cannot reuse the fixture path.
      f.running.add('one');
      retry.resolve(f.sync.request({ action:'refresh', linkId:data.linkId }));
    });
  };
  await f.sync.request(start);
  await f.refresh();
  assert.deepEqual(await retry.promise, {});
  assert.equal(f.states.at(-1).state, 'waiting');
});

test('transient source failures back off, stop after six attempts and resume without duplicating data', async t => {
  let available = false, attempts = 0;
  const f = fixture(t, { async reopen() { attempts++; return available; } });
  f.session.binding = () => ({});
  const read = f.session.exportTable;
  f.session.exportTable = async () => ({ retry:true, error:'temporary' });
  await f.sync.request(start);
  for (const seconds of [5,10,20,40,80]) {
    await f.refresh();
    assert.match(f.states.at(-1).message, new RegExp('in ' + seconds + ' seconds'));
  }
  await f.refresh();
  assert.equal(f.states.at(-1).state,'paused');
  assert.equal(attempts,5);
  assert.equal(f.project.seq,0);
  assert.ok((await f.sync.request({ action:'refresh' })).error);
  f.session.exportTable = read;
  available = true;
  f.running.add('one');
  assert.deepEqual(await f.sync.request({ action:'resume' }),{});
  await f.refresh();
  assert.equal(f.states.at(-1).state,'live');
  assert.equal(f.states.at(-1).attempts,0);
  assert.equal(f.project.seq,1);
});

test('background links need a saved login, survive leaving the editor and retain pause state', async t => {
  let saved = false, updates = [];
  const f = fixture(t, { matches:() => saved, update:(item,remove) => updates.push(remove ? 'removed' : item.paused ? 'paused' : 'live') });
  f.session.binding = () => ({});
  const request = { ...start, background:true };
  assert.match((await f.sync.request(request)).error,/saved login/);
  saved = true;
  const { linkId } = await f.sync.request(request);
  await f.refresh();
  f.sync.detach(f.socket);
  assert.equal(f.sync.list().length,1);
  assert.ok(!JSON.stringify(f.sync.list()).includes('Alice'));
  await f.sync.request({ action:'pause', linkId });
  assert.equal(f.sync.list()[0].paused,true);
  await f.sync.request({ action:'stop', linkId });
  assert.deepEqual(updates,['live','paused','removed']);
  assert.deepEqual(f.sync.list(),[]);
});
