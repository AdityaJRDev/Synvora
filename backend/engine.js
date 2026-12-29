const { pages } = require('./pages');

// Each worker opens exactly one project file. Rollback journals and SQL
// temporaries live in WASM memory. No client-controlled path reaches the OS.
function install({ capi: c, wasm: w, vfs }, disk) {
  const io = new c.sqlite3_io_methods();
  const v = new c.sqlite3_vfs();
  const base = new c.sqlite3_vfs(c.sqlite3_vfs_find(null));
  io.$iVersion = v.$iVersion = 1;
  v.$szOsFile = c.sqlite3_file.structInfo.sizeof;
  v.$mxPathname = 128;
  v.$zName = w.allocCString('synvora');
  for (const name of ['$xRandomness', '$xSleep', '$xCurrentTime']) v[name] = base[name];
  let opened = false;
  function guard(method) {
    return (...args) => {
      try { return method(...args); } catch { return c.SQLITE_IOERR; }
    };
  }
  vfs.installVfs({
    io: { struct: io, methods: {
      xClose: () => 0, xLock: () => 0, xUnlock: () => 0, xSync: () => 0,
      xFileControl: () => c.SQLITE_NOTFOUND, xSectorSize: () => 4096, xDeviceCharacteristics: () => 0,
      xCheckReservedLock(_f, out) { w.poke(out, 0, 'i32'); return 0; },
      xFileSize(_f, out) { w.poke(out, BigInt(disk.size), 'i64'); return 0; },
      xRead: guard((_f, p, length, pos) => {
        const offset = Number(pos);
        const count = Math.min(length, Math.max(0, disk.size - offset));
        const bytes = w.heap8u().subarray(p, p + length);
        if (count) disk.transfer(bytes.subarray(0, count), offset, false);
        if (count === length) return 0;
        bytes.fill(0, count);
        return c.SQLITE_IOERR_SHORT_READ;
      }),
      xWrite: guard((_f, p, length, pos) => {
        disk.transfer(w.heap8u().subarray(p, p + length), Number(pos), true);
        return 0;
      }),
      xTruncate: guard((_f, n) => { disk.truncate(Number(n)); return 0; }),
    } },
    vfs: { struct: v, methods: {
      xAccess(_v, _name, _flags, out) { w.poke(out, 0, 'i32'); return 0; },
      xFullPathname(_v, name, length, out) { w.cstrncpy(out, name, length); return 0; },
      xOpen(_v, _name, file, flags, out) {
        if (opened || !(flags & c.SQLITE_OPEN_MAIN_DB)) return c.SQLITE_CANTOPEN;
        opened = true;
        w.pokePtr(file, io.pointer);
        if (out) w.poke(out, flags, 'i32');
        return 0;
      },
    } },
  });
}

async function open(options) {
  const s = await (await import('@sqlite.org/sqlite-wasm')).default({ printErr() {} });
  const c = s.capi;
  const disk = pages(options);
  let db;
  try {
    install(s, disk);
    db = new s.oo1.DB('/project', 'c', 'synvora');
    db.exec('PRAGMA page_size=4096; PRAGMA hard_heap_limit=67108864; PRAGMA temp_store=MEMORY; PRAGMA journal_mode=MEMORY;' +
      'PRAGMA cache_size=-4096; PRAGMA max_page_count=262144; PRAGMA trusted_schema=OFF;' +
      'PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;');
    if (options.legacy && db.selectValue('PRAGMA quick_check(1)') !== 'ok') throw new Error('Damaged project database.');
    const forbidden = new Set([c.SQLITE_ATTACH, c.SQLITE_DETACH]);
    // Resolve ordinary tables before installing the SQLite authorizer. Never
    // expose virtual/shadow tables, schema SQL or views to limited principals.
    const limits = options.limits || [];
    const rights = new Map();
    if (limits.length) {
      const { tableMode } = require('./access');
      for (const [schema, name, type] of db.selectArrays('PRAGMA table_list')) {
        const mode = tableMode(limits, name);
        if (schema === 'main' && type === 'table' && !/^sqlite_/i.test(name) && mode !== 'none')
          rights.set(name, mode);
      }
    }
    const common = new Set([c.SQLITE_SELECT, c.SQLITE_TRANSACTION, c.SQLITE_SAVEPOINT, c.SQLITE_RECURSIVE]);
    const writes = new Set([c.SQLITE_INSERT, c.SQLITE_UPDATE, c.SQLITE_DELETE]);
    function authorize(_p, action, name, column, schema, via) {
      if (forbidden.has(action)) return c.SQLITE_DENY;
      if (!limits.length || common.has(action)) return c.SQLITE_OK;
      if (via) return c.SQLITE_DENY;
      if (action === c.SQLITE_FUNCTION)
        return /^(?:sqlite_|pragma_|load_extension)/i.test(column) ? c.SQLITE_DENY : c.SQLITE_OK;
      if (action === c.SQLITE_PRAGMA)
        return ['table_list','table_xinfo'].includes(name) && rights.has(column) ? c.SQLITE_OK : c.SQLITE_DENY;
      if (!rights.has(name) || (schema && schema !== 'main')) return c.SQLITE_DENY;
      if (action === c.SQLITE_READ || (writes.has(action) && rights.get(name) === 'edit')) return c.SQLITE_OK;
      return c.SQLITE_DENY;
    }
    db.checkRc(c.sqlite3_set_authorizer(db.pointer, authorize, 0));
    return {
      rights: limits.length ? rights : null,
      close() { db.close(); disk.close(); },
      publish() { return disk.publish(); },
      portable() {
        if (disk.size > 262144) throw new Error('Use a library backup for databases above 256 KiB.');
        const bytes = Buffer.alloc(disk.size);
        disk.transfer(bytes, 0, false);
        return bytes.toString('base64');
      },
      exec(sql) { return [{ values: db.selectArrays(sql) }]; },
      run(sql, bind) { db.exec({ sql, bind }); },
      prepare(sql) {
        const stmt = db.prepare(sql);
        return { run: row => stmt.bind(row).stepReset(), free: () => stmt.finalize() };
      },
      iterateStatements(source) {
        let stmt;
        return {
          getRemainingSQL: () => source,
          next() {
            stmt?.finalize();
            stmt = null;
            let end = source.indexOf(';');
            while (end >= 0 && !c.sqlite3_complete(source.slice(0, end + 1))) end = source.indexOf(';', end + 1);
            if (end < 0) end = source.length;
            stmt = db.prepare(source.slice(0, end + 1));
            source = source.slice(end + 1);
            return { value: {
              getColumnNames: () => stmt.columnCount ? stmt.getColumnNames([]) : [],
              bind: values => {
                if (values.length !== stmt.parameterCount) throw new Error('Parameter count does not match the query.');
                if (values.length) stmt.bind(values);
              },
              step: () => stmt.step(),
              get: () => stmt.get([]).map((value, i) =>
                typeof value === 'number' && c.sqlite3_column_type(stmt.pointer, i) === c.SQLITE_INTEGER ? BigInt(value) : value),
            } };
          },
          return() { stmt?.finalize(); },
        };
      },
    };
  } catch (error) { db?.close(); disk.close(); throw error; }
}

module.exports = { open };
