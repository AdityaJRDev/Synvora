const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { sql } = require('../runner');
const access = require('../access');
const audit = require('../audit');

function store(t) {
  const dir = mkdtempSync(join(tmpdir(), 'synvora-access-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return { file: join(dir, 'library.sqlite'), workspace: 'demo' };
}

test('personal overrides respect viewer ceilings and table denials outrank read grants', () => {
  const id = 'abcd'.repeat(6);
  const project = { entries: [], dbPolicy: { ...access.rules({}), allowCopies: true, member: 'none',
    users: [{ id, mode: 'edit' }], tables: [{ who: id, name: 'A', mode: 'read' }, { who: 'all', name: 'a', mode: 'none' }] } };
  assert.equal(access.valid(project.dbPolicy), true);
  const member = { user: { id } };
  assert.equal(access.level(project, member), 'edit');
  assert.equal(access.level(project, { ...member, role: 'viewer' }), 'read');
  assert.equal(access.tableMode(access.limits(project, member), 'a'), 'none');
  assert.equal(access.permitted(project, member, 'portable'), false);
  assert.equal(access.present(project, member).dbAccess.shareResults, false);
  assert.equal(access.valid({ ...project.dbPolicy, tables: [{ who: id, name: 'A', mode: 'edit' }] }), false);
});

test('project SQLite enforces restrictions on queries, row changes, joins and schema', async t => {
  const database = store(t);
  const seed = await sql('CREATE TABLE hidden(secret); INSERT INTO hidden VALUES(42); CREATE TABLE shared(x); INSERT INTO shared VALUES(3); CREATE TABLE notes(x); CREATE VIEW leak AS SELECT * FROM hidden;', null, { database });
  assert.ok(seed.image, seed.output);
  database.ref = seed.image;
  database.limits = [{ name: 'HIDDEN', mode: 'none' }, { name: 'shared', mode: 'read' }];
  const inspect = await sql('', null, { database, action: 'inspect', offset: 0, table: 'shared' });
  assert.ok(inspect.ok, inspect.output);
  assert.deepEqual(inspect.view.names, ['notes', 'shared']);
  assert.equal(inspect.view.ids, undefined);
  const result = await sql('SELECT x FROM shared WHERE x=?', null, { database, params: [3] });
  assert.ok(result.ok, result.output);
  assert.deepEqual(result.tables[0].rows, [['3']]);
  for (const source of ['SELECT * FROM hidden','SELECT count(*) FROM hidden','SELECT * FROM leak',
    'SELECT x FROM shared JOIN hidden ON x=secret','DELETE FROM shared', 'SELECT * FROM sqlite_schema',
    'CREATE TABLE t(x)', 'SELECT * FROM pragma_table_list']) {
    const rejected = await sql(source, null, { database });
    assert.equal(rejected.ok, false, source);
    assert.equal(rejected.image, undefined);
  }
  const { python } = require('../python');
  const blocked = await python("from synvora import query\nprint(query('SELECT secret FROM hidden'))", 'main.py', '', null, { database });
  assert.equal(blocked.ok, false);
  assert.match(blocked.output, /authorized|prohibited/i);
  const changed = await sql('INSERT INTO notes VALUES (2)', null, { database });
  assert.ok(changed.image, changed.output);
});

test('activity isolates workspaces and excludes SQL and credentials', t => {
  const { file } = store(t);
  const event = audit.describe('postgres', { engine: 'mysql', action: 'connect', password: 'private' });
  audit.log(file, 'alpha', 'member', event, 'Success');
  assert.equal(audit.log(file, 'alpha')[0].operation, 'MySQL connect');
  assert.deepEqual(audit.log(file, 'beta'), []);
  assert.equal(audit.describe('database', { action: 'query', source: 'private' }), 'Database query');
});

test('full imports preserve multiline Unicode and NULLs across blocks and reject incomplete snapshots', async t => {
  const database = store(t);
  const upload = database.file + '.jsonl';
  const { writeFileSync } = require('node:fs');
  const page = { columns: ['id', 'note'], count: 3 };
  const note = '語'.repeat(30000) + '\nline two';
  const rows = [['1', note], ['2', null], ['3', '']];
  const content = rows.map(row => JSON.stringify(row) + '\n').join('');
  const copy = () => sql('', null, { database, action: 'copy-table', page, table: 'records', upload });
  writeFileSync(upload, content.slice(0, -1));
  const broken = await copy();
  assert.equal(broken.ok, false);
  assert.equal(broken.image, undefined);
  writeFileSync(upload, content);
  const result = await copy();
  assert.ok(result.ok, result.output);
  assert.equal(result.imported, 3);
  database.ref = result.image;
  const duplicate = await copy();
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.image, undefined);
  const check = await sql('SELECT id, length(note), substr(note, -9) FROM records ORDER BY id', null, { database });
  assert.ok(check.ok, check.output);
  assert.deepEqual(check.tables[0].rows, [['1', '30009', '\nline two'], ['2', null, null], ['3', '0', '']]);
  writeFileSync(upload, '');
  const empty = await sql('', null, { database, action: 'copy-table', page: { ...page, count: 0 }, table: 'empty', upload });
  assert.ok(empty.ok, empty.output);
  assert.equal(empty.imported, 0);
});

test('MySQL stays bound to its own host endpoint and never permits writes without a writable PostgreSQL preview', async () => {
  const { target, session } = require('../postgres');
  const env = { SYNVORA_PG_WORKSPACE: 'other', SYNVORA_MYSQL_WORKSPACE: 'lab' };
  assert.equal(target('other', false, env, 'mysql'), null);
  assert.deepEqual(target('lab', false, env, 'mysql'), { host: '127.0.0.1', port: 3306, tls: false });
  assert.equal(target('lab', false, { ...env, SYNVORA_MYSQL_HOST: 'db.example.org' }, 'mysql').tls, true);
  const connector = session('lab', false, env, 'mysql');
  assert.match((await connector.request({ action: 'delete', writable: true, confirm: true })).error, /expired/);
  assert.equal(connector.page('invented'), undefined);
  assert.match((await connector.exportTable('invented', new AbortController().signal)).error, /Refresh/);
  connector.close();
});
