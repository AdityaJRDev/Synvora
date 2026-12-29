const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { sql } = require('../runner');
const { python } = require('../python');
const { parseCsv } = require('../csv');
const { importProject } = require('../project');
const { sqliteStore } = require('../config/db');

const run = (source, database = null) => sql(source, undefined, { database });
const report = (source, database) => python(source, 'report.py', '', undefined, { database });

test('CSV handles quotes, multiline fields, BOM, numeric types and ambiguous IDs', () => {
  const text = '\uFEFFroll,student,amount,score\r\n001,"A, ""B""\nC",1.25,10\r\n002,Zoë,,20\r\n';
  const result = parseCsv(text);
  assert.deepEqual(result.columns, ['roll', 'student', 'amount', 'score']);
  assert.deepEqual(result.rows[0], ['001', 'A, "B"\nC', '1.25', '10']);
  assert.deepEqual(result.types, ['TEXT', 'TEXT', 'REAL', 'INTEGER']);
  assert.ok(parseCsv(text, true).types.every(type => type === 'TEXT'));
  for (const bad of ['a,A\n1,2', 'a,b\n1', 'a\n"broken', 'x\ny"z', 'a,\n1,2', 'a,'.repeat(513) + 'end'])
    assert.throws(() => parseCsv(bad));
});

test('import binds data and preserves identifiers, paging and numeric blanks', async () => {
  const text = 'user id,"say ""hi""",amount\n' + Array.from({ length: 27 }, (_, i) =>
    '00' + i + ",O'Brien," + (i || '')).join('\n');
  const { image, imported } = await sql('', null, { database: null, action: 'import', table: 'grades', text });
  assert.equal(imported, 27);
  const first = await sql('', null, { database: image, action: 'inspect', offset: 0 });
  assert.equal(first.view.rows.length, 25);
  assert.deepEqual(first.view.rows[0], ['000', "O'Brien", null]);
  const last = await sql('', null, { database: image, action: 'inspect', offset: 25 });
  assert.equal(last.view.rows.length, 2);
  assert.equal(last.view.schema[1].name, 'say "hi"');
  assert.equal((await sql('', null, { database: image, action: 'import', table: 'grades', text })).ok, false);
  assert.equal((await sql('', null, { database: image, action: 'import', table: 'bad name', text })).ok, false);
});

test('database survives SQLite shutdown, portable copies and remains isolated from other projects', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'synvora-persistence-'));
  const file = join(directory, 'library.sqlite');
  let store = sqliteStore(file);
  try {
    const { image } = await run('CREATE TABLE data (id INTEGER PRIMARY KEY); INSERT INTO data VALUES (12)');
    const copy = { version: 1, database: image, entries: [{ path: 'query.sql', code: 'SELECT * FROM data', folder: false }] };
    assert.throws(() => importProject({ ...copy, database: 'invalid' }));
    store.createUser({ _id: 'owner', email: 'test@example.org', passwordHash: 'example' });
    store.createWorkspace({ _id: 'a', tenantId: 'owner', name: 'Saved', code: '', project: importProject(copy) });
    store.createWorkspace({ _id: 'b', tenantId: 'owner', name: 'Fresh', code: '' });
    store.close();
    store = sqliteStore(file);
    const restored = store.workspace('a').project;
    const read = await run(restored.entries[0].code, restored.database);
    assert.deepEqual(read.tables[0].rows, [['12']]);
    assert.equal(read.image, undefined);
    assert.equal((await run('SELECT * FROM data', store.workspace('b').project?.database)).ok, false);
  } finally { store.close(); unlinkSync(file); rmdirSync(directory); }
});

test('Python and SQL share typed values and parameters, with no commits after failures', async () => {
  const { image } = await run('CREATE TABLE data (name TEXT, score INTEGER)');
  const py = await report(`from synvora import query, execute
execute("INSERT INTO data VALUES (?, ?)", ["Mira's score", 71])
print(query("SELECT score FROM data WHERE score > ?", (70,))[0]["score"] + 1)`, image);
  assert.equal(py.output, '72');
  assert.deepEqual((await run('SELECT * FROM data', py.image)).tables[0].rows, [["Mira's score", '71']]);
  const failed = await report('from synvora import execute\nexecute("DROP TABLE data")\nraise ValueError()', image);
  assert.equal(failed.ok, false);
  assert.equal(failed.image, undefined);
  const invalid = await report('from synvora import execute\ntry: execute("DELETE FROM data; DROP TABLE data")\nexcept ValueError: pass', image);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.image, undefined);
  assert.match((await report('from synvora import query\nquery("SELECT 1")')).output, /Enable Project database/);
  for (const sqlText of ['DELETE FROM data; SELECT * FROM missing', 'BEGIN; DROP TABLE data',
    "INSERT INTO data VALUES (zeroblob(300000), 1)"]) {
    const result = await run(sqlText, image);
    assert.equal(result.ok, false);
    assert.equal(result.image, undefined);
  }
});

test('migrated database versions are immutable, workspace scoped and independently reclaimable', async t => {
  const store = sqliteStore(':memory:');
  t.after(() => store.close());
  const database = { file: store.engineFile(), workspace: 'room' };
  const legacy = await run("CREATE TABLE items(code TEXT, n INTEGER); INSERT INTO items VALUES('0001',123)");
  const migrated = await sql('', null, { database: { ...database, legacy: legacy.image }, action: 'migrate' });
  assert.ok(migrated.image, migrated.output);
  database.ref = migrated.image;
  const view = () => sql('', null, { database, action: 'inspect', offset: 0 });
  assert.deepEqual((await view()).view.rows, [['0001', '123']]);
  assert.equal((await run('SELECT * FROM items', { ...database, workspace: 'other' })).ok, false);
  assert.equal((await run('SELECT * FROM engine_blocks', database)).ok, false);
  assert.equal((await run("ATTACH 'x' AS other", database)).ok, false);
  const edit = change => sql('', null, { database, action: 'edit', table: 'items', change });
  const updated = await edit({ action: 'update', id: '1', values: { code: "Ali's", n: null } });
  assert.ok(updated.image, updated.output);
  assert.deepEqual((await view()).view.rows, [['0001', '123']]);
  database.ref = updated.image;
  require('../pages').retire(database.file, database.workspace, [migrated.image.id]);
  assert.deepEqual((await view()).view.rows, [["Ali's", null]]);
  const added = await edit({ action: 'insert', values: { code: '0002', n: '12' } });
  assert.ok(added.image, added.output);
  database.ref = added.image;
  assert.deepEqual((await view()).view.rows[1], ['0002', '12']);
  const removed = await edit({ action: 'delete', id: '1' });
  database.ref = removed.image;
  assert.deepEqual((await view()).view.rows, [['0002', '12']]);
  assert.equal((await run('DELETE FROM items; SELECT * FROM missing', database)).image, undefined);
  assert.equal((await view()).view.total, 1);
});

test('wide tables, incremental CSV boundaries and bounded previews', async t => {
  const store = sqliteStore(':memory:');
  t.after(() => store.close());
  const input = 'one,two\r\n"ab""c",20\r\n"multi\nline",3';
  const rows = [];
  const feed = require('../csv').decoder(row => rows.push(row));
  for (const c of input) feed(c);
  feed('', true);
  assert.deepEqual(rows, [['one', 'two'], ['ab"c', '20'], ['multi\nline', '3']]);
  const database = { file: store.engineFile(), workspace: 'wide' };
  const values = Array.from({ length: 512 }, (_, i) => String(i));
  const text = values.map(n => 'col' + n).join(',') + '\n' + values.join(',');
  const saved = await sql('', null, { action: 'import', database, table: 'wide', text });
  assert.ok(saved.image, saved.output);
  database.ref = saved.image;
  const last = await sql('', null, { action: 'inspect', database, offset: 0, column: 500 });
  assert.deepEqual(last.view.rows[0], values.slice(500));
  assert.equal(last.view.schema.length, 512);
});

test('chunked uploads reject gaps, unrelated tokens and early finalization', () => {
  const upload = require('../upload').uploads();
  const { token } = upload.start(5, 2);
  try {
    assert.ok(upload.chunk({ token, offset: 1, bytes: Buffer.from('bad') }).error);
    assert.ok(upload.chunk({ token: 'another', offset: 0, bytes: Buffer.from('bad') }).error);
    assert.equal(upload.finish(token, 2), undefined);
    assert.equal(upload.chunk({ token, offset: 0, bytes: Buffer.from('a\nabc') }).offset, 5);
    assert.equal(upload.finish(token, 3), undefined);
  } finally { upload.clear(); }
});
