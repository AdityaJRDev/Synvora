const { parentPort, workerData } = require('node:worker_threads');
const initSql = require('sql.js');

// Let SQLite find statement boundaries (including semicolons in strings and
// triggers). Check the first keyword before prepare, since some PRAGMAs run then.
function keyword(sql) {
  let i = 0;
  while (i < sql.length) {
    if (/[\s;]/.test(sql[i])) { i++; continue; }
    if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i + 2);
      i = end < 0 ? sql.length : end + 1;
    } else if (sql.startsWith('/*', i)) {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? sql.length : end + 2;
    } else return sql.slice(i).match(/^[a-z]+/i)?.[0].toUpperCase() || '?';
  }
  return '';
}

const allowed = new Set(['SELECT', 'VALUES', 'WITH', 'INSERT', 'UPDATE', 'DELETE', 'REPLACE',
  'CREATE', 'ALTER', 'DROP', 'BEGIN', 'END', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'EXPLAIN']);

function display(value) {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string' && value.includes('\0'))
    throw new Error('Text contains a null byte. Use hex() to return binary data.');
  if (value instanceof Uint8Array) {
    if (value.length > 8192) throw new Error('BLOB too large. Select fewer bytes with substr().');
    return "X'" + Buffer.from(value).toString('hex') + "'";
  }
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}

function execute(db, source) {
  db.run('PRAGMA hard_heap_limit=16777216; PRAGMA max_page_count=2048; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON;');
  const tables = [];
  let count = 0;
  let remaining = 24000;
  const statements = db.iterateStatements(source);
  try {
    for (;;) {
      const verb = keyword(statements.getRemainingSQL());
      if (!verb) break;
      if (!allowed.has(verb)) throw new Error(verb + ' is unavailable in the SQL playground.');
      if (count >= 64) throw new Error('Run up to 64 statements at once.');
      const stmt = statements.next().value;
      if (!stmt) break;
      const columns = stmt.getColumnNames();
      if (!columns.length) { stmt.step(); count++; continue; }
      if (tables.length >= 6 || columns.length > 24)
        throw new Error('Limit the script to 6 result tables with up to 24 columns each.');
      remaining -= Buffer.byteLength(JSON.stringify(columns));
      if (remaining < 0) throw new Error('Result exceeds the shared output limit. Select fewer columns.');
      const table = { statement: count + 1, columns, rows: [], truncated: false };
      while (stmt.step()) {
        if (table.rows.length === 100) { table.truncated = true; break; }
        const row = stmt.get(null, { useBigInt: true }).map(display);
        if (row.some(value => typeof value === 'string' && value.length > remaining)) {
          table.truncated = true;
          break;
        }
        const bytes = Buffer.byteLength(JSON.stringify(row));
        if (bytes > remaining) { table.truncated = true; break; }
        remaining -= bytes;
        table.rows.push(row);
      }
      tables.push(table);
      count++;
    }
    if (!count) throw new Error('Write a query before running.');
    const changes = db.exec('SELECT total_changes()')[0].values[0][0];
    return { ok: true, output: count + (count === 1 ? ' statement' : ' statements') +
      ' · ' + changes + (changes === 1 ? ' row changed' : ' rows changed'), tables };
  } catch (error) {
    return { ok: false, output: 'SQL statement ' + (count + 1) + ' — ' + String(error.message || error).slice(0, 500) };
  }
}

// sql.js uses a private Emscripten memory filesystem. No host paths, native
// SQLite handles, extensions or project data are passed to the worker.
initSql().then(SQL => {
  const db = new SQL.Database();
  try { parentPort.postMessage(execute(db, workerData)); }
  finally { db.close(); }
});
