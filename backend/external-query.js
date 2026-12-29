// Ad hoc SQL gets an isolated, short-lived connection. Even a failed query
// cannot leave session settings, locks or an open transaction on the editor.
function validateQuery(source, params) {
  if (typeof source !== 'string' || source.length > 32000 || source.includes('\0') || !source.isWellFormed())
    throw Error('Use up to 32,000 characters of SQL.');
  const sql = source.trim().replace(/;$/, '').trim();
  // Conservative subset, including inside literals. Use binds for free text.
  // Read-only transactions and dedicated database privileges are essential.
  if (!/^(select|with)\b/i.test(sql) || /;|--|\/\*|#|@|\\|\b(?:into|insert|update|delete|merge|replace|create|alter|drop|truncate|grant|revoke|call|execute|prepare|set|lock|unlock|copy|load_file|outfile|dumpfile|sleep|benchmark|get_lock|release_lock|nextval|setval|set_config|pg_sleep\w*|pg_advisory\w*|pg_terminate_backend|pg_cancel_backend|dblink\w*)\b/i.test(sql))
    throw Error('Use one read-only SELECT or WITH query. Omit comments and use parameters for text.');
  if (!Array.isArray(params) || params.length > 100 ||
      !params.every(v => v === null || Number.isFinite(v) ||
        (typeof v === 'string' && !v.includes('\0') && v.isWellFormed())) ||
      Buffer.byteLength(JSON.stringify(params)) > 32000)
    throw Error('Use a JSON array of up to 100 numbers, strings or nulls.');
  return 'SELECT * FROM (\n' + sql + '\n) AS synvora_rows LIMIT 101';
}

function results() {
  const rows = [];
  let columns, bytes = 0, truncated = false;
  function add(row, fields) {
    if (!columns) {
      columns = fields.map(f => f.name);
      bytes += Buffer.byteLength(JSON.stringify(columns));
      if (columns.length > 64 || bytes > 8000) throw Error();
    }
    if (!row) return;
    const cells = row.map(v => v === null ? null : Buffer.isBuffer(v)
      ? '0x' + v.toString('hex') : typeof v === 'object' ? JSON.stringify(v) : String(v));
    bytes += Buffer.byteLength(JSON.stringify(cells));
    if (rows.length >= 100 || bytes > 64000) truncated = true;
    if (!truncated) rows.push(cells);
  }
  return { add, value: () => ({ rows, columns, truncated }) };
}

async function mysqlQuery(db, sql, params, output) {
  const conn = db.promise();
  await conn.query('SET SESSION MAX_EXECUTION_TIME=5000');
  await conn.query('START TRANSACTION READ ONLY');
  const query = db.execute({ sql, rowsAsArray: true, values: params });
  let fields;
  query.once('fields', list => { fields = list; });
  for await (const row of query.stream({ highWaterMark: 2 })) output.add(row, fields);
  output.add(null, fields);
  await conn.rollback();
}

async function pgQuery(db, sql, params, output) {
  await db.connect();
  await db.query('BEGIN READ ONLY');
  await db.query('SET LOCAL search_path TO pg_catalog,public');
  const Cursor = require('pg-cursor');
  const cursor = db.query(new Cursor(sql, params, { rowMode: 'array', types: { getTypeParser: () => v => v } }));
  try {
    for (;;) {
      const { rows, fields } = await new Promise((resolve, reject) =>
        cursor.read(8, (error, rows, result) => error ? reject(error) : resolve({ rows, fields: result?.fields })));
      output.add(null, fields);
      for (const row of rows) output.add(row, fields);
      if (rows.length < 8) break;
    }
  } finally { if (cursor.state !== 'error') await cursor.close(); }
  await db.query('ROLLBACK');
}

async function query(config, mysql, { source, params = [] }, signal) {
  let sql;
  try { sql = validateQuery(source, params); }
  catch (e) { return { error: e.message }; }
  const start = Date.now();
  const output = results();
  const db = mysql ? require('mysql2').createConnection({ ...config, connectTimeout: 5000,
    flags: '-LOCAL_FILES', multipleStatements: false, charset: 'UTF8MB4_BIN', dateStrings: true,
    supportBigNumbers: true, bigNumberStrings: true, jsonStrings: true })
    : new (require('pg').Client)({ ...config, application_name: 'Synvora SQL', connectionTimeoutMillis: 5000,
      statement_timeout: 5000, query_timeout: 6500, options: '-c default_transaction_read_only=on -c search_path=pg_catalog' });
  const stop = () => { if (mysql) db.destroy(); else db.end().catch(() => {}); };
  db.on('error', () => {}); // driver error details stay private
  let timer;
  try {
    signal.throwIfAborted();
    await Promise.race([
      (mysql ? mysqlQuery : pgQuery)(db, sql, params, output),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error()), 12000);
        signal.addEventListener('abort', () => reject(Error()), { once: true });
      }),
    ]);
    return { result: output.value(), ms: Date.now() - start };
  } catch {
    return { error: 'Query failed. Check SQL, column aliases, parameters, permissions and time limits.' };
  } finally { clearTimeout(timer); stop(); }
}

module.exports = { validateQuery, query };
