const { randomUUID } = require('node:crypto');

// Only the host operator selects an endpoint. Never accept SQL or a URI from the client.
function target(id, desktop, env = process.env) {
  if (!desktop && env.SYNVORA_PG_WORKSPACE !== id) return null;
  const host = env.SYNVORA_PG_HOST || '127.0.0.1';
  const port = Number(env.SYNVORA_PG_PORT || 5432);
  if (!/^[a-z0-9][a-z0-9.-]{0,252}$/i.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port, tls: host !== '127.0.0.1' && host !== 'localhost' };
}

const quote = name => '"' + name.replaceAll('"', '""') + '"';
const catalog = 'SELECT n.nspname AS schema, c.relname AS name, c.oid::text AS id ' +
  'FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid ' +
  "WHERE c.relkind='r' AND n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' " +
  "AND pg_catalog.has_schema_privilege(n.oid,'USAGE') AND pg_catalog.has_table_privilege(c.oid,'SELECT') " +
  'ORDER BY n.nspname,c.relname LIMIT 100';

function session(id, desktop, env) {
  const endpoint = target(id, desktop, env);
  let client, timer, preview, busy = false, tables = [];
  function close() {
    clearTimeout(timer);
    const old = client;
    client = preview = undefined;
    tables = [];
    if (old) old.end().catch(() => {});
  }
  function renew() {
    clearTimeout(timer);
    timer = setTimeout(close, 300000).unref();
  }
  async function request({ action, database, user, password, table, offset = 0 }) {
    if (action === 'disconnect') { close(); return { closed: true }; }
    if (!endpoint) return { error: 'The host has not enabled PostgreSQL for this workspace.' };
    if (busy) return { error: 'Wait for the active PostgreSQL request.' };
    busy = true;
    try {
      if (action === 'connect') {
        close();
        if (![database, user, password].every(v => typeof v === 'string' && v.length && v.length <= 512 && !v.includes('\0')))
          return { error: 'Enter a database, username and password.' };
        const { Client } = require('pg');
        const db = client = new Client({
          host: endpoint.host, port: endpoint.port, user, database, password,
          ssl: endpoint.tls ? { rejectUnauthorized: true } : false,
          application_name: 'Synvora', options: '-c default_transaction_read_only=on -c search_path=pg_catalog',
          connectionTimeoutMillis: 5000, statement_timeout: 5000, query_timeout: 6500,
        });
        db.on('error', () => { if (client === db) close(); });
        await db.connect();
        const result = await db.query(catalog);
        if (client !== db) return { error: 'Connection closed.' };
        tables = result.rows;
        renew();
        return { tables };
      }
      if (!client) return { error: 'Connection expired. Reconnect to PostgreSQL.' };
      const selected = tables.find(t => t.id === table);
      if (action !== 'browse' || !selected || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
        return { error: 'Choose an available PostgreSQL table and page.' };
      const db = client;
      preview = undefined;
      const fields = await db.query('SELECT attname FROM pg_catalog.pg_attribute WHERE attrelid=$1::oid AND attnum>0 AND NOT attisdropped ORDER BY attnum LIMIT 25', [table]);
      const columns = fields.rows.map(r => r.attname);
      if (!columns.length || columns.length > 24)
        return { error: 'Choose a table with 1–24 columns.' };
      const names = columns.map(name => 'left(' + quote(name) + '::text, 2049)');
      const sql = 'SELECT ' + names.join(',') + ' FROM ONLY ' + quote(selected.schema) + '.' + quote(selected.name) +
        ' ORDER BY ctid LIMIT 26 OFFSET $1';
      const { rows } = await db.query({ text: sql, values: [offset], rowMode: 'array' });
      if (db !== client) return { error: 'Connection closed.' };
      const view = { columns, rows: rows.slice(0, 25), offset, more: rows.length > 25, preview: randomUUID() };
      if (view.rows.some(row => row.some(value => value?.length > 2048)) || Buffer.byteLength(JSON.stringify(view)) > 64000)
        return { error: 'This page is too large. Choose a smaller table.' };
      renew();
      preview = view;
      return { view };
    } catch {
      close();
      // Driver errors can include server-supplied or private details.
      return { error: 'PostgreSQL connection closed. Check credentials, permissions, TLS and server availability.' };
    } finally { busy = false; }
  }
  return { endpoint, request, close, page: key => preview && key === preview.preview ? preview : undefined };
}

module.exports = { session, target };
