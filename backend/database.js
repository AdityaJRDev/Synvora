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

function execute(db, source, parameters, python = true) {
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
      if (parameters && count) throw new Error('Use one statement per parameterized call.');
      const stmt = statements.next().value;
      if (!stmt) break;
      if (parameters) stmt.bind(parameters);
      const columns = stmt.getColumnNames();
      if (!columns.length) { stmt.step(); count++; continue; }
      if (tables.length >= 6 || columns.length > 24)
        throw new Error('Limit the script to 6 result tables with up to 24 columns each.');
      remaining -= Buffer.byteLength(JSON.stringify(columns));
      if (remaining < 0) throw new Error('Result exceeds the shared output limit. Select fewer columns.');
      const table = { statement: count + 1, columns, rows: [], truncated: false };
      while (stmt.step()) {
        if (table.rows.length === 100) { table.truncated = true; break; }
        const row = stmt.get(null, { useBigInt: true }).map(value => python && parameters && typeof value === 'bigint' ? JSON.rawJSON(value.toString()) : display(value));
        if (row.some(value => typeof value === 'string' && value.length > remaining)) {
          table.truncated = true;
          break;
        }
        const bytes = Buffer.byteLength(JSON.stringify(row));
        if (bytes > remaining) { table.truncated = true; break; }
        remaining -= bytes;
        table.rows.push(row);
      }
      if (parameters && table.truncated) throw new Error('Result too large. Use LIMIT and OFFSET.');
      tables.push(table);
      count++;
    }
    if (!count) throw new Error('Write a query before running.');
    const changes = db.exec('SELECT total_changes()')[0].values[0][0];
    return { ok: true, output: count + (count === 1 ? ' statement' : ' statements') +
      ' · ' + changes + (changes === 1 ? ' row changed' : ' rows changed'), tables };
  } catch (error) {
    return { ok: false, output: 'SQL statement ' + (count + 1) + ' — ' + String(error.message || error).slice(0, 500) };
  } finally { statements.return(); }
}

const quote = name => '"' + name.replaceAll('"', '""') + '"';
const scalar = (db, sql) => db.exec(sql)[0].values[0][0];

async function openDatabase(image) {
  if (image && typeof image === 'object') return require('./engine').open(image);
  const SQL = await initSql();
  const db = new SQL.Database(image ? Buffer.from(image, 'base64') : undefined);
  db.run('PRAGMA hard_heap_limit=16777216; PRAGMA max_page_count=2048; PRAGMA temp_store=MEMORY;' +
    'PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;');
  if (image && scalar(db, 'PRAGMA quick_check(1)') !== 'ok') throw new Error('Damaged project database.');
  return db;
}

function snapshot(db, original) {
  // An unfinished transaction must never look like a successful save.
  try { db.run('BEGIN; ROLLBACK;'); }
  catch { throw new Error('Finish the transaction with COMMIT or ROLLBACK before saving.'); }
  if (!original && !scalar(db, 'SELECT count(*) FROM sqlite_schema')) return;
  if (db.publish) return db.publish();
  const bytes = db.export();
  if (!bytes.length) return;
  if (bytes.length > 262144) throw new Error('Project database exceeds 256 KiB.');
  const image = Buffer.from(bytes).toString('base64');
  return image === original ? undefined : image;
}

function tableInfo(db, name) {
  if (typeof name !== 'string' || name.includes('\0') || name.length > 180 || /^sqlite_/i.test(name))
    throw new Error('Choose a table.');
  const meta = db.exec('PRAGMA table_list(' + quote(name) + ')')[0]?.values.find(row => row[0] === 'main' && row[1] === name);
  if (!meta) throw new Error('Table no longer available.');
  const schema = db.exec('PRAGMA table_xinfo(' + quote(name) + ')')[0].values
    .filter(column => column[6] !== 1).map(([, name, type, required, , key, hidden]) =>
      ({ name, type: type || 'ANY', required: !!required, key: !!key, generated: !!hidden }));
  const key = meta[2] === 'table' && !meta[4] && ['rowid', '_rowid_', 'oid'].find(alias =>
    !schema.some(col => col.name.toLowerCase() === alias));
  return { schema, key };
}

function editRow(db, table, change) {
  const { schema, key } = tableInfo(db, table);
  const { action, id, values } = change || {};
  if (!key || !['insert', 'update', 'delete'].includes(action)) throw new Error('Choose an editable table.');
  if (action !== 'insert' && (typeof id !== 'string' || !/^-?\d{1,19}$/.test(id))) throw new Error('Invalid row.');
  const entries = Object.entries(values || {});
  if (entries.some(([name, value]) => !schema.some(c => c.name === name && !c.generated) ||
      (value !== null && (typeof value !== 'string' || value.length > 64000 || value.includes('\0')))))
    throw new Error('Invalid column or value.');
  const fields = entries.map(([name]) => quote(name));
  const args = entries.map(([, value]) => value);
  const target = quote(table);
  if (action === 'insert') {
    db.run('INSERT INTO ' + target + (fields.length ? ' (' + fields.join(',') + ') VALUES (' +
      fields.map(() => '?').join(',') + ')' : ' DEFAULT VALUES'), args);
  } else {
    if (action === 'update' && !fields.length) throw new Error('Change a value before saving.');
    const sql = action === 'delete' ? 'DELETE FROM ' + target : 'UPDATE ' + target + ' SET ' + fields.map(f => f + '=?').join(',');
    db.run(sql + ' WHERE ' + key + '=?', [...(action === 'delete' ? [] : args), id]);
  }
  if (scalar(db, 'SELECT changes()') !== 1) throw new Error('Row unchanged. Refresh and try again.');
}

function inspect(db, table, offset, column = 0) {
  const names = db.rights ? null : db.exec("SELECT name FROM sqlite_schema WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*' ORDER BY name LIMIT 101")[0];
  const namesList = db.rights ? [...db.rights.keys()].sort() : names?.values.flat() || [];
  if (namesList.length > 100 || namesList.some(name => name.length > 180))
    throw new Error('Explorer supports up to 100 tables and views with names up to 180 characters.');
  if (!namesList.length) return { names: [] };
  const name = table ?? namesList[0];
  if (!namesList.includes(name) || !Number.isSafeInteger(offset) || offset < 0)
    throw new Error('Refresh the database and choose a table.');
  const id = quote(name);
  const { schema, key } = tableInfo(db, name);
  if (!Number.isSafeInteger(column) || column < 0 || column >= schema.length) throw new Error('Choose a column.');
  const visible = schema.slice(column, column + 20);
  const total = scalar(db, 'SELECT count(*) FROM ' + id);
  const result = execute(db, 'SELECT ' + (key ? key + ',' : '') + visible.map(col => quote(col.name)).join(',') +
    ' FROM ' + id + ' LIMIT 25 OFFSET ' + offset);
  if (!result.ok) throw new Error(result.output);
  const grid = result.tables[0];
  if (key) {
    grid.columns.shift();
    const ids = grid.rows.map(row => row.shift());
    if (!db.rights || db.rights.get(name) === 'edit') grid.ids = ids;
  }
  return { names: namesList, name, schema, total, column, ...grid };
}

// Inspect only a plain table created by the connector. A full-table refresh
// must not run newly added triggers or cascade deletions into unrelated tables.
function mirror(db, table, page) {
  const fields = page.columns.map(name => quote(name) + ' TEXT');
  const schema = db.exec("SELECT name, sql FROM sqlite_schema WHERE type='table'")[0].values;
  const expected = 'CREATE TABLE ' + quote(table) + ' (' + fields.join(',') + ')';
  if (!schema.some(([name, sql]) => name === table && sql === expected) ||
      db.exec("SELECT tbl_name FROM sqlite_schema WHERE type='trigger'")[0].values.some(([name]) => name.toLowerCase() === table.toLowerCase()) ||
      schema.some(([name]) => db.exec('PRAGMA foreign_key_list(' + quote(name) + ')')[0].values
        .some(entry => entry[2].toLowerCase() === table.toLowerCase())))
    throw Error('Linked table structure changed. Check schema, triggers and foreign keys.');
  const hash = require('node:crypto').createHash('sha256');
  const rows = [];
  let bytes = 0;
  const hasNul = page.columns.map(name => 'instr(' + quote(name) + ',char(0))>0').join(' OR ');
  const cursor = db.iterateStatements('SELECT *, (' + hasNul + ') FROM ' + quote(table) + ' NOT INDEXED');
  try {
    const stmt = cursor.next().value;
    while (stmt.step()) {
      const row = stmt.get();
      if (row.pop() || row.some(cell => cell !== null && (typeof cell !== 'string' || cell.includes('\0'))))
        throw Error('Unsupported value in linked table.');
      const line = JSON.stringify(row) + '\n';
      bytes += Buffer.byteLength(line);
      if (bytes > (page.twoWay ? 1048576 : 16777216) || rows.length >= 2000)
        throw Error('Linked table exceeds sync limits.');
      hash.update(line);
      if (page.twoWay) rows.push(row);
    }
  } finally { cursor.return(); }
  return { ok: true, digest: hash.digest('hex'), rows };
}

function importCsv(db, { table, text, allText, upload, page }) {
  if (typeof table !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/i.test(table) || /^sqlite_/i.test(table))
    throw new Error('Use a new table name with letters, digits and underscores.');
  if (page) {
    if (!upload && !page.refresh && !page.rows?.length) throw new Error('Choose a nonempty preview page.');
    const fields = page.columns.map(name => quote(name) + ' TEXT');
    db.run('BEGIN');
    if (page.refresh) db.run('DELETE FROM ' + quote(table));
    else db.run('CREATE TABLE ' + quote(table) + ' (' + fields.join(',') + ')');
    const insert = db.prepare('INSERT INTO ' + quote(table) + ' VALUES (' + fields.map(() => '?').join(',') + ')');
    let count = 0;
    try {
      if (upload) {
        const fs = require('node:fs');
        const fd = fs.openSync(upload, 'r');
        const bytes = Buffer.alloc(65536);
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let pending = '', n;
        try {
          while ((n = fs.readSync(fd, bytes))) {
            const lines = (pending + decoder.decode(bytes.subarray(0, n), { stream: true })).split('\n');
            pending = lines.pop();
            for (const line of lines) { insert.run(JSON.parse(line)); count++; }
          }
          if (pending || decoder.decode() || count !== page.count) throw new Error('Incomplete external snapshot.');
        } finally { fs.closeSync(fd); }
      } else { for (const row of page.rows) { insert.run(row); count++; } }
    }
    finally { insert.free(); }
    db.run('COMMIT');
    return count;
  }
  const { analyze, decoder } = require('./csv');
  function read(accept) {
    const feed = decoder(accept);
    if (!upload) {
      if (typeof text !== 'string' || text.length > 64000 || !text.isWellFormed()) throw new Error('Choose a UTF-8 CSV file.');
      return feed(text.replace(/^\uFEFF/, ''), true);
    }
    const fs = require('node:fs');
    const fd = fs.openSync(upload, 'r');
    const bytes = Buffer.alloc(65536);
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    try {
      let n;
      while ((n = fs.readSync(fd, bytes))) feed(utf8.decode(bytes.subarray(0, n), { stream: true }));
      feed(utf8.decode(), true);
    } finally { fs.closeSync(fd); }
  }
  const { columns, count, types } = analyze(read, allText === true);
  db.run('BEGIN');
  db.run('CREATE TABLE ' + quote(table) + ' (' + columns.map((col, i) => quote(col) + ' ' + types[i]).join(',') + ')');
  const insert = db.prepare('INSERT INTO ' + quote(table) + ' VALUES (' + columns.map(() => '?').join(',') + ')');
  try {
    read((row, number) => {
      if (number === 1) return;
      for (let i = 0; i < row.length; i++) if (types[i] !== 'TEXT') row[i] = row[i] === '' ? null : Number(row[i]);
      insert.run(row);
    });
  } finally { insert.free(); }
  db.run('COMMIT');
  return count;
}

module.exports = { openDatabase, execute, snapshot, inspect, editRow, importCsv, mirror };
