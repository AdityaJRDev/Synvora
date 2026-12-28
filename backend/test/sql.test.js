const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sql } = require('../runner');

test('SQLite handles statement boundaries, multiple results and precise integers', async () => {
  const result = await sql(`
    -- A semicolon ; in a comment
    CREATE TABLE events(label TEXT, total INTEGER);
    INSERT INTO events VALUES ('one; two', 9223372036854775807);
    /* keep ; */ SELECT label, total, NULL AS missing, 0.5 AS rate, x'0afe' AS bytes FROM events;
    SELECT label FROM events WHERE 0; -- end`);
  assert.equal(result.ok, true, result.output);
  assert.equal(result.output, '4 statements · 1 row changed');
  assert.deepEqual(result.tables, [
    { statement: 3, columns: ['label', 'total', 'missing', 'rate', 'bytes'],
      rows: [['one; two', '9223372036854775807', null, 0.5, "X'0afe'"]], truncated: false },
    { statement: 4, columns: ['label'], rows: [], truncated: false },
  ]);
});

test('SQL runs start fresh, respect foreign keys and report failing statement numbers', async () => {
  assert.equal((await sql('CREATE TABLE grades(score);')).ok, true);
  assert.match((await sql('SELECT 1; SELECT * FROM grades')).output, /statement 2 .*no such table/i);
  assert.match((await sql('CREATE TABLE a(i PRIMARY KEY); CREATE TABLE b(j REFERENCES a(i)); INSERT INTO b VALUES(7)')).output,
    /statement 3 .*foreign key/i);
  assert.match((await sql('-- no query')).output, /Write a query/);
  assert.match((await sql('SELECT char(0)')).output, /null byte/);
  for (const command of ['ATTACH', 'PRAGMA', 'VACUUM', 'DETACH']) {
    const blocked = await sql('SELECT 1; ; -- comment\n/* example */ ' + command);
    assert.equal(blocked.ok, false);
    assert.match(blocked.output, /statement 2 .*unavailable/);
  }
});

test('SQL bounds tables, statements and shared result size', async () => {
  const rows = await sql('WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n) SELECT * FROM n');
  assert.equal(rows.tables[0].rows.length, 100);
  assert.equal(rows.tables[0].truncated, true);
  assert.equal((await sql("SELECT printf('%30000s','x')")).tables[0].truncated, true);
  assert.match((await sql('SELECT 1;'.repeat(7))).output, /6 result tables/);
  assert.match((await sql('SELECT ' + Array(25).fill('1').join(','))).output, /24 columns/);
  assert.match((await sql('CREATE TABLE IF NOT EXISTS demo(n);'.repeat(65))).output, /64 statements/);
});

test('runaway SQL stops on request and on timeout, leaving subsequent runs usable', async () => {
  const loop = 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n) SELECT SUM(i) FROM n';
  const controller = new AbortController();
  const run = sql(loop, controller.signal);
  controller.abort();
  assert.match((await run).output, /stopped/);
  assert.match((await sql(loop)).output, /timed out/);
  assert.deepEqual((await sql('SELECT 42')).tables[0].rows, [['42']]);
});
