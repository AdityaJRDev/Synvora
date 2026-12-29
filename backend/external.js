const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const catalog = 'SELECT n.nspname AS schema, c.relname AS name, c.oid::text AS id ' +
  'FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid ' +
  "WHERE c.relkind='r' AND n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' " +
  "AND pg_catalog.has_schema_privilege(n.oid,'USAGE') AND pg_catalog.has_table_privilege(c.oid,'SELECT') " +
  'ORDER BY n.nspname,c.relname LIMIT 100';

const validString = v => typeof v === 'string' && v.length <= 64000 && !v.includes('\0');
const pgQuote = name => '"' + name.replaceAll('"', '""') + '"';
const tick = String.fromCharCode(96);
const myQuote = name => tick + name.replaceAll(tick, tick + tick) + tick;

const mysqlText = column => 'CAST(' + myQuote(column) + ' AS CHAR CHARACTER SET utf8mb4)';

async function metadata(db, table, mysql) {
  if (mysql) {
    const [fields] = await db.promise().execute(
      'SELECT c.COLUMN_NAME AS n,c.DATA_TYPE AS kind,c.COLUMN_TYPE AS type,' +
      "CASE WHEN EXISTS (SELECT 1 FROM information_schema.KEY_COLUMN_USAGE k WHERE k.TABLE_SCHEMA=c.TABLE_SCHEMA " +
      "AND k.TABLE_NAME=c.TABLE_NAME AND k.COLUMN_NAME=c.COLUMN_NAME AND k.CONSTRAINT_NAME='PRIMARY') THEN 'PRI' ELSE '' END AS keyType," +
      't.ENGINE AS engine,c.GENERATION_EXPRESSION AS generationExpr ' +
      'FROM information_schema.COLUMNS c JOIN information_schema.TABLES t USING(TABLE_SCHEMA,TABLE_NAME) ' +
      "WHERE c.TABLE_SCHEMA=DATABASE() AND c.TABLE_NAME=? AND t.TABLE_TYPE='BASE TABLE' ORDER BY c.ORDINAL_POSITION LIMIT 25",
      [table.name]);
    return fields;
  }
  const result = await db.query(
    'SELECT a.attname AS n,a.atttypid::text AS type,a.atttypmod AS modifier,' +
    "a.attgenerated AS generated,a.attidentity AS identity,CASE WHEN EXISTS (" +
    "SELECT FROM pg_catalog.pg_index i, unnest(i.indkey) WITH ORDINALITY AS k(num,pos) " +
    "WHERE i.indrelid=c.oid AND i.indisprimary AND k.pos<=i.indnkeyatts AND k.num=a.attnum) THEN 'PRI' ELSE '' END AS \"keyType\" " +
    'FROM pg_catalog.pg_attribute a ' +
    'JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace ' +
    "WHERE a.attrelid=$1::oid AND n.nspname=$2 AND c.relname=$3 AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped " +
    'ORDER BY attnum LIMIT 25', [table.id, table.schema, table.name]);
  return result.rows;
}

function primaryFields(fields) {
  return fields.filter(field => field.keyType === 'PRI').map(field => field.n);
}

// Require a transactional table and a real primary key. Bound, byte-exact
// comparisons against the host's preview also detect concurrent changes to
// nullable and case-insensitive text. A mismatch rolls back the whole action.
async function writeMySQL(db, cached, action, index, entries) {
  const { target, table, view, fields } = cached;
  const keys = primaryFields(fields);
  if (!keys.length || fields[0].engine !== 'InnoDB')
    return { error: 'MySQL editing requires an InnoDB table with a primary key.' };
  const row = Number.isInteger(index) && index >= 0 && view.rows[index];
  if (action !== 'insert' && !row) return { error: 'Choose a current row.' };
  const args = entries.map(([, value]) => value);
  const columns = entries.map(([column]) => myQuote(column));
  let sql;
  if (action === 'insert') {
    sql = 'INSERT INTO ' + target + ' (' + columns.join(',') + ') VALUES (' + columns.map(() => '?').join(',') + ')';
  } else {
    sql = action === 'delete' ? 'DELETE FROM ' + target :
      'UPDATE ' + target + ' SET ' + columns.map(col => col + '=?').join(',');
    const match = keys.map(key => {
      args.push(row[view.columns.indexOf(key)]);
      return myQuote(key) + '=?';
    });
    for (const [i, col] of view.columns.entries()) {
      match.push('CAST(' + mysqlText(col) + ' AS BINARY) <=> CAST(? AS BINARY)');
      args.push(row[i]);
    }
    sql += ' WHERE ' + match.join(' AND ');
  }
  const conn = db.promise();
  await conn.query('START TRANSACTION READ WRITE');
  try {
    // Acquire the metadata lock before rechecking columns and engine.
    await conn.query('SELECT * FROM ' + target + ' LIMIT 0');
    if (JSON.stringify(await metadata(db, table, true)) === JSON.stringify(fields)) {
      const [result] = await conn.execute(sql, args);
      if (result.affectedRows === 1 && !result.warningStatus) {
        await conn.commit();
        return { changed: true };
      }
    }
    await conn.rollback();
    return { error: 'Table or row changed. Refresh before retrying.' };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  }
}

// Only identifiers from the server catalog are interpolated. Row addresses
// and versions stay on the host and expire on the next browse or write.
async function writeRow(db, cached, { action, index, values, confirm, preview }, mysql) {
  if (!cached || cached.view.preview !== preview || confirm !== true)
    return { error: 'Refresh the preview and confirm this change.' };
  const { target, versions, view } = cached;
  const entries = Object.entries(values || {});
  if (entries.some(([key, value]) => !view.columns.includes(key) || !(value === null || validString(value))) ||
      (action !== 'delete' && !entries.length) || (action === 'delete' && entries.length))
    return { error: 'Choose valid columns and values.' };
  if (mysql) return writeMySQL(db, cached, action, index, entries);
  const fields = entries.map(([key]) => pgQuote(key));
  const args = entries.map(([, value]) => value);
  const binds = fields.map((_, i) => '$' + (i + 1));
  let sql;
  if (action === 'insert') {
    sql = 'INSERT INTO ' + target + ' (' + fields.join(',') + ') VALUES (' + binds.join(',') + ')';
  } else {
    if (!Number.isInteger(index) || index < 0 || index >= versions.length) return { error: 'Choose a current row.' };
    sql = action === 'delete' ? 'DELETE FROM ONLY ' + target :
      'UPDATE ONLY ' + target + ' SET ' + fields.map((name, i) => name + '=' + binds[i]).join(',');
    const [tid, xmin] = versions[index];
    sql += ' WHERE ctid=$' + args.push(tid) + '::tid AND xmin::text=$' + args.push(xmin);
    // Recheck the preview as a physical rewrite can reuse a row address.
    view.columns.forEach((column, i) => {
      sql += ' AND ' + pgQuote(column) + '::text IS NOT DISTINCT FROM $' + args.push(view.rows[index][i]) + '::text';
    });
  }
  await db.query('BEGIN READ WRITE');
  await db.query('LOCK TABLE ONLY ' + target + ' IN ROW EXCLUSIVE MODE');
  const current = await db.query('SELECT $1::regclass::oid::text AS id', [target]);
  if (current.rows[0].id === cached.table.id && (await db.query(sql, args)).rowCount === 1) {
    await db.query('COMMIT');
    return { changed: true };
  }
  await db.query('ROLLBACK');
  return { error: 'Table or row changed. Refresh before retrying.' };
}

async function* pgRows(db, sql) {
  const Cursor = require('pg-cursor');
  const cursor = db.query(new Cursor(sql, [], { rowMode: 'array' }));
  try {
    for (;;) {
      const rows = await cursor.read(32);
      if (!rows.length) break;
      yield* rows;
    }
  } finally { if (cursor.state !== 'error') await cursor.close(); }
}

// Re-read the entire bounded table inside the source transaction. Never
// retry a COMMIT after losing the connection. The owner must check the source.
async function commitBatch(db, mysql, cached, plan, resolution, signal) {
  const { indexRows, equivalent, same, SyncError } = require('./sync-merge');
  const { target, table, fields, select, view } = cached;
  const { columns, keys } = plan;
  const conn = mysql ? db.promise() : db;
  const quote = mysql ? myQuote : pgQuote;
  const stale = () => new SyncError('Source changed since review. Check again before applying.');
  const checkSchema = async () => {
    if (!same(await metadata(db, table, mysql), fields)) throw stale();
  };
  async function scan() {
    const sql = select + ' LIMIT 2001' + (mysql ? ' FOR UPDATE' : '');
    const cursor = mysql ? db.query({ sql, rowsAsArray: true }).stream({ highWaterMark: 4 }) : pgRows(db, sql);
    const rows = [];
    let bytes = 0;
    for await (const row of cursor) {
      signal.throwIfAborted();
      bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
      if (bytes > 1048576 || rows.length >= 2000) throw stale();
      rows.push(row);
    }
    return indexRows(rows, keys, columns.length);
  }
  if (!view.twoWay || !same(keys, view.keys) || !same(view.columns, columns)) throw stale();
  signal.throwIfAborted();
  if (mysql) {
    await conn.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    await conn.query('START TRANSACTION READ WRITE');
  } else await conn.query('BEGIN READ WRITE');
  let committing = false;
  try {
    if (mysql) await conn.query('SELECT * FROM ' + target + ' LIMIT 0');
    else await conn.query('LOCK TABLE ONLY ' + target + ' IN SHARE ROW EXCLUSIVE MODE');
    await checkSchema();
    if (!equivalent(await scan(), plan.source)) throw stale();
    // Deletes first so replacing a key does not collide with its old row.
    for (const { before, after } of [...resolution.writes].sort((a,b) => Number(!!a.after) - Number(!!b.after))) {
      signal.throwIfAborted();
      const args = [];
      const bind = value => { args.push(value); return mysql ? '?' : '$' + args.length; };
      let sql;
      if (!before) {
        sql = 'INSERT INTO ' + target + ' (' + columns.map(quote).join(',') +
          ') VALUES (' + after.map(bind).join(',') + ')';
      } else {
        const name = (mysql ? '' : 'ONLY ') + target;
        sql = after ? 'UPDATE ' + name + ' SET ' + columns.flatMap((col, i) =>
          before[i] === after[i] ? [] : [quote(col) + '=' + bind(after[i])]).join(',') :
          'DELETE FROM ' + name;
        sql += ' WHERE ' + keys.map(i => quote(columns[i]) + '=' + bind(before[i])).join(' AND ');
      }
      if (mysql) {
        const [result] = await conn.execute(sql, args);
        if (result.affectedRows !== 1 || result.warningStatus) throw stale();
      } else if ((await conn.query(sql, args)).rowCount !== 1) throw stale();
    }
    if (resolution.writes.length && !equivalent(await scan(), resolution.desired))
      throw new SyncError('Source converted values or changed extra rows. Batch rolled back. Check the source types.');
    signal.throwIfAborted();
    committing = true;
    await conn.query('COMMIT');
  } catch (error) {
    if (committing) throw new SyncError('Commit outcome unknown. Check the source and project before reconnecting.');
    await conn.query('ROLLBACK').catch(() => {});
    if (error instanceof SyncError) throw error;
    throw new SyncError('Source rejected the batch. Check permissions, constraints and column types.');
  }
}

function session(endpoint, engine, publicKeyPath) {
  const mysql = engine === 'mysql';
  const name = mysql ? 'MySQL' : 'PostgreSQL';
  const quote = mysql ? myQuote : pgQuote;
  let client, timer, cached, credentials, queryController, writable = false, busy = false, tables = [];
  function close() {
    clearTimeout(timer);
    const old = client;
    queryController?.abort();
    credentials = client = cached = undefined;
    tables = [];
    writable = false;
    if (old) {
      if (mysql) old.destroy();
      else old.end().catch(() => {});
    }
  }
  function renew() {
    clearTimeout(timer);
    if (client) timer = setTimeout(close, 300000).unref();
  }
  function page(key) {
    if (cached && key === cached.view.preview) return cached.view;
  }
  async function connect({ database, user, password, writable: requested }) {
    close();
    if (![database, user, password].every(v => validString(v) && v.length && v.length <= 512))
      return { error: 'Enter a database, username and password.' };
    const config = { host: endpoint.host, port: endpoint.port, user, database, password,
      ssl: endpoint.tls ? { rejectUnauthorized: true, verifyIdentity: true } : false };
    if (mysql && !endpoint.tls && publicKeyPath)
      config.serverPublicKey = require('node:fs').readFileSync(publicKeyPath);
    const db = client = mysql ? require('mysql2').createConnection({
      ...config, connectTimeout: 5000, multipleStatements: false, flags: '-LOCAL_FILES', charset: 'UTF8MB4_BIN',
    }) : new (require('pg').Client)({
      ...config, application_name: 'Synvora', options: '-c default_transaction_read_only=on -c search_path=pg_catalog',
      connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 6500,
    });
    db.on('error', () => { if (client === db) close(); });
    let list;
    if (mysql) {
      const conn = db.promise();
      await conn.query('SET SESSION TRANSACTION READ ONLY');
      await conn.query('SET SESSION MAX_EXECUTION_TIME=10000');
      await conn.query('SET SESSION innodb_lock_wait_timeout=5, lock_wait_timeout=5');
      await conn.query("SET SESSION sql_mode=CONCAT_WS(',',NULLIF(@@SESSION.sql_mode,''),'STRICT_ALL_TABLES')");
      const [rows] = await conn.query("SELECT TABLE_NAME AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME LIMIT 100");
      list = rows.map(({ n }, i) => ({ name: n, schema: database, id: String(i) }));
    } else {
      await db.connect();
      list = (await db.query(catalog)).rows;
    }
    if (client !== db) throw Error();
    tables = list;
    credentials = config;
    writable = requested === true;
    return { tables, writable };
  }
  async function browse(db, table, offset) {
    cached = undefined;
    const fields = await metadata(db, table, mysql);
    if (mysql && fields.some(f => /^(binary|varbinary|.*blob|bit|geometry.*|point|linestring|polygon|multi.*)$/i.test(f.kind)))
      return { error: 'Choose a table without binary or spatial columns.' };
    const columns = fields.map(r => r.n);
    if (!columns.length || columns.length > 24) return { error: 'Choose a table with 1–24 columns.' };
    const target = quote(table.schema) + '.' + quote(table.name);
    const from = ' FROM ' + (mysql ? '' : 'ONLY ') + target;
    const cast = columns.map(col => mysql ? mysqlText(col) : quote(col) + '::text');
    const keys = primaryFields(fields);
    const order = mysql ? (keys.length ? ' ORDER BY ' + keys.map(quote).join(',') : '') : ' ORDER BY ctid';
    const sql = 'SELECT ' + cast.map(c => 'left(' + c + ',2049)').join(',') +
      (mysql ? '' : ',ctid::text AS synvora_tid,xmin::text AS synvora_version') + from + order + ' LIMIT 26 OFFSET ' + offset;
    const rows = mysql ? (await db.promise().query({ sql, rowsAsArray: true }))[0]
      : (await db.query({ text: sql, rowMode: 'array' })).rows;
    if (db !== client) throw Error();
    const view = { editable: writable && (!mysql || (fields[0].engine === 'InnoDB' && keys.length > 0)), columns, rows: rows.slice(0, 25), offset, more: rows.length > 25, preview: randomUUID() };
    view.keys = keys.map(key => columns.indexOf(key));
    view.twoWay = view.editable && !!keys.length && !fields.some(f => f.generationExpr || f.generated || f.identity === 'a');
    view.source = table.schema + '.' + table.name;
    const versions = view.rows.map(row => row.splice(columns.length));
    if (view.rows.some(row => row.some(v => v !== null && (!validString(v) || v.length > 2048))) ||
        Buffer.byteLength(JSON.stringify(view)) > 64000) return { error: 'This page is too large. Choose a smaller table.' };
    cached = { view, target, table, fields, versions, select: 'SELECT ' + cast.join(',') + from + order };
    return { view };
  }

  // Used only by the host to re-open an exact, previously previewed table.
  // Never include these fields in a socket reply or activity entry.
  function binding(key) {
    if (!page(key) || !credentials) return;
    const { database, user, password } = credentials;
    const { schema, name, id } = cached.table;
    return { login: { database, user, password }, endpoint, schema, name,
      oid: mysql ? undefined : id, fields: cached.fields };
  }
  async function request(body) {
    const { action, table, offset = 0 } = body;
    if (action === 'disconnect') { close(); return { closed: true }; }
    if (!endpoint) return { error: 'The host has not enabled ' + name + ' for this workspace.' };
    if (busy) return { error: 'Wait for the active request.' };
    busy = true;
    clearTimeout(timer);
    try {
      if (action === 'connect') return await connect(body);
      if (!client) return { error: 'Connection expired. Reconnect to ' + name + '.', closed: true };
      if (action === 'query') {
        queryController = new AbortController();
        try { return await require('./external-query').query(credentials, mysql, body, queryController.signal); }
        finally { queryController = undefined; }
      }
      if (['insert','update','delete'].includes(action)) {
        if (!writable) return { error: 'This connection is read-only.' };
        const result = await writeRow(client, cached, body, mysql);
        cached = undefined;
        return result;
      }
      const selected = tables.find(t => t.id === table);
      if (action !== 'browse' || !selected || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
        return { error: 'Choose an available table and page.' };
      return await browse(client, selected, offset);
    } catch (error) {
      close();
      if (action === 'connect' && ['28P01','28000','ER_ACCESS_DENIED_ERROR','ER_DBACCESS_DENIED_ERROR'].includes(error.code))
        return { closed:true, denied:true, error:'Source login rejected. Check the account and permissions.' };
      if (mysql && action === 'connect' && !endpoint.tls && !publicKeyPath)
        return { closed: true, error: 'MySQL login failed. Check credentials, port and SYNVORA_MYSQL_PUBLIC_KEY for local MySQL 8 authentication.' };
      return { closed: true, error: name + ' connection closed. Check credentials, permissions, values, TLS and server availability. Refresh before retrying a write.' };
    } finally { busy = false; renew(); }
  }

  // One source SELECT streams into a private temporary file. The caller
  // cleans up on success and publishes SQLite only after a complete import.
  async function exportTable(key, signal, live = false) {
    if (busy || !page(key) || !client || signal.aborted) return { retry: !client, error: 'Refresh the external preview before copying.' };
    busy = true;
    clearTimeout(timer);
    const limit = setTimeout(close, 120000).unref();
    signal.addEventListener('abort', close, { once: true });
    const path = join(tmpdir(), 'synvora-' + randomUUID() + '.jsonl');
    const db = client;
    const { select, view: { columns }, fields, table } = cached;
    const hash = live && require('node:crypto').createHash('sha256');
    let file, count = 0, bytes = 0, buffer = '';
    try {
      if (live && JSON.stringify(await metadata(db, table, mysql)) !== JSON.stringify(fields))
        return { error: 'Source schema changed. Review a new preview before syncing.' };
      file = await fs.open(path, 'wx', 0o600);
      const rows = mysql ? db.query({ sql: select, rowsAsArray: true }).stream({ highWaterMark: 4 }) : pgRows(db, select);
      for await (const row of rows) {
        if (signal.aborted || db !== client || row.some(v => v !== null && (typeof v !== 'string' || v.includes('\0')))) throw Error();
        const line = JSON.stringify(row) + '\n';
        const size = Buffer.byteLength(line);
        if (size > 1048576 || (bytes += size) > (live ? 16777216 : 1073741824)) throw new RangeError();
        count++;
        if (live) hash.update(line);
        buffer += line;
        if (buffer.length >= 65536) { await file.writeFile(buffer); buffer = ''; }
      }
      if (live && JSON.stringify(await metadata(db, table, mysql)) !== JSON.stringify(fields)) throw Error();
      if (buffer) await file.writeFile(buffer);
      await file.close();
      if (signal.aborted || db !== client) throw Error();
      return { path, page: { columns, count }, digest: live ? hash.digest('hex') : undefined };
    } catch (error) {
      close();
      if (file) {
        await file.close().catch(() => {});
        await fs.rm(path, { force: true, maxRetries: 3 });
      }
      return { retry: !(error instanceof RangeError) && !['42501','ER_TABLEACCESS_DENIED_ERROR','ENOSPC'].includes(error.code), error: 'Copy stopped. Check the connection, time and size limits, then reconnect.' };
    } finally {
      signal.removeEventListener('abort', close);
      clearTimeout(limit);
      busy = false;
      renew();
    }
  }
  async function apply(key, plan, resolution, signal) {
    if (!client || busy || !writable || !page(key)?.twoWay)
      throw new (require('./sync-merge').SyncError)('Writable preview expired. Reconnect before syncing.');
    busy = true;
    clearTimeout(timer);
    const deadline = setTimeout(close, 30000).unref();
    try { await commitBatch(client, mysql, cached, plan, resolution, signal); }
    finally { clearTimeout(deadline); busy = false; renew(); }
  }
  return { endpoint, request, close, page, binding, exportTable, apply, get busy() { return busy; } };
}
module.exports = { session };
