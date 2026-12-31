import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Database, FileCode2, KeyRound, RefreshCw, Search, Table2, Upload, X } from 'lucide-react'
import parser from 'synvora-csv'
import { Activity, Workbench, SyncStatus } from './DatabaseTools'
import { Access, ExternalDatabase } from './DatabaseControls'
import { Grid } from './SqlResults'
import './DatabaseExplorer.css'

function CsvImport({ model, state, close, imported, setUploading }) {
  const [source, setSource] = useState(null)
  const [name, setName] = useState('')
  const [allText, setAllText] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const cancel = useRef(false)
  const files = model.entries.filter(f => !f.folder && !f.archive && /\.csv$/i.test(f.path))
  function choose(path, text, file, partial = false) {
    setError('')
    setSource({ path, text, file, partial, seq: state.project.seq })
    setName(path.split('/').at(-1).slice(0, -4).replace(/[^a-z0-9_]/gi, '_').replace(/^(?=\d|sqlite_)/i, 'data_').slice(0, 63))
  }
  async function load(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setSource(null)
    setBusy(true)
    try {
      if (file.size > 1024 ** 3) throw new Error('Choose a CSV up to 1 GiB.')
      // Extend the sample only when the header or first record spans chunks.
      const decoder = new TextDecoder('utf-8', { fatal: true })
      let text = '', partial = false, records = 0
      const feed = parser.decoder(() => { records++ })
      for (let offset = 0; offset < file.size && records < 6; offset += 65536) {
        const bytes = await file.slice(offset, offset + 65536).arrayBuffer()
        partial = offset + bytes.byteLength < file.size
        const chunk = decoder.decode(bytes, { stream: partial })
        text += chunk
        feed(chunk, !partial)
        if (text.length > 2097152 && records >= 2) break
      }
      choose(file.name, text, file, partial)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  let preview, problem
  if (source) {
    try { preview = parser.parseCsv(source.text, allText, source.partial) } catch (e) { problem = e.message }
  }
  async function submit() {
    setBusy(true)
    setError('')
    setUploading(true)
    cancel.current = false
    const { file, seq, text } = source
    let token
    try {
      if (file) {
        const reply = await state.send('database', { action: 'start', size: file.size, seq }, setError)
        if (!reply) return
        token = reply.token
        for (let offset = 0; offset < file.size;) {
          setProgress('Uploading · ' + Math.floor(100 * offset / file.size) + '%')
          const bytes = await file.slice(offset, offset + 262144).arrayBuffer()
          if (cancel.current) return
          const sent = await state.send('database', { action: 'chunk', token, offset, bytes }, setError)
          if (!sent) return
          offset = sent.offset
        }
      }
      if (cancel.current) return
      setProgress('Checking rows and creating table…')
      const result = await state.send('database', {
        action: 'import', seq, table: name, token, text: file ? undefined : text, allText,
      }, setError)
      if (result) { token = null; imported(name, result.imported, result.ms) }
    } catch (e) { setError(e.message) }
    finally {
      if (token) await state.send('database', { action: 'cancel' }, setError)
      setBusy(false)
      setProgress('')
      setUploading(false)
    }
  }
  const stale = source && source.seq !== state.project.seq
  return <div className="dbImport">
    <h2>Import CSV</h2>
    <p>Choose a UTF-8 file with a header row, up to 1 GiB and 512 columns. Import creates a new shared table. Existing tables stay intact.</p>
    <div className="dbControls">
      <label>From this device<input type="file" accept=".csv,text/csv" aria-label="Choose CSV file" disabled={busy} onChange={load}/></label>
      {!!files.length && <label>From saved project files
        <select aria-label="Saved CSV" value="" disabled={busy} onChange={e => {
          const file = files.find(f => f.id === e.target.value)
          if (file) choose(file.path, file.code)
        }}>
          <option value="">Choose saved CSV…</option>
          {files.map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
        </select>
      </label>}
    </div>
    {preview && <>
      <div className="dbControls">
        <label>New table name<input value={name} maxLength={63} disabled={busy}
          onChange={e => { setName(e.target.value); setError('') }}/></label>
        <label className="dbMode"><input type="checkbox" checked={allText} disabled={busy}
          onChange={e => setAllText(e.target.checked)}/> Keep every column as text</label>
      </div>
      <p>{source.path} · {source.partial ? 'Sample only · types checked on import' : preview.rows.length + ' rows'} · Preview of the first {Math.min(preview.rows.length, 5)}</p>
      <Grid label="CSV preview" columns={preview.columns.map((col, i) => col + ' · ' + preview.types[i])}
        rows={preview.rows.slice(0, 5)}/>
      <p>Blank numeric cells become NULL. Leading zeros stay intact in text columns.</p>
      {!/^(?!sqlite_)[a-z_][a-z0-9_]*$/i.test(name) && <p role="alert">Start with a letter or underscore. Use letters, numbers and underscores. Avoid sqlite_.</p>}
    </>}
    {stale && <p role="alert">The project changed. Select the file again to refresh the preview.</p>}
    {(error || problem) && <p role="alert">{error || problem}</p>}
    <div className="dbControls">
      {progress && <><span role="status">{progress}</span><button onClick={() => {
        cancel.current = true
        state.send('database', { action: 'cancel' }, setError)
      }}>Cancel import</button></>}
      <button disabled={busy} onClick={close}>Back to tables</button>
      <button className="primary" disabled={busy || stale || !preview || !/^(?!sqlite_)[a-z_][a-z0-9_]*$/i.test(name)}
        onClick={submit}><Upload/> Create table</button>
    </div>
  </div>
}

function RowEditor({ page, row, save, close, disabled }) {
  const [values, change] = useState({})
  const id = page.ids[page.rows.indexOf(row)]
  const fields = row ? page.schema.slice(page.column, page.column + page.columns.length) : page.schema
  return <form className="dbImport" onSubmit={e => {
    e.preventDefault()
    save({ action: row ? 'update' : 'insert', id, values })
  }}>
    <h2>{row ? 'Edit row ' + id : 'Add row'} · {page.name}</h2>
    <p>{row ? 'Only changed fields will be saved.' : 'Untouched fields use table defaults.'} Changes are visible to everyone.</p>
    <div className="dbFields">{fields.map(({ name, type, generated }, i) => {
      if (generated) return null
      const value = Object.hasOwn(values, name) ? values[name] : row?.[i]
      const update = next => change(old => ({ ...old, [name]: next }))
      return <div key={name}>
        <label>{name} · {type}<textarea rows={1} aria-label={name} disabled={value === null || disabled}
          maxLength={64000} value={value ?? ''} onChange={e => update(e.target.value)}/></label>
        <label className="dbMode"><input type="checkbox" checked={value === null} disabled={disabled}
          onChange={e => update(e.target.checked ? null : '')}/> NULL</label>
      </div>
    })}</div>
    <div className="dbControls">
      <button type="button" onClick={close}>Cancel</button>
      {row && <button type="button" disabled={disabled} onClick={() => {
        if (confirm('Delete this row for everyone?')) save({ action: 'delete', id })
      }}>Delete row</button>}
      <div className="spacer"/>
      <button className="primary" disabled={disabled || (row && !Object.keys(values).length)}>Save row</button>
    </div>
  </form>
}

function Panel({ model, state, close, owner }) {
  const [tool, setTool] = useState('')
  const readOnly = model.databaseAccess.mode !== 'edit'
  const policy = state.project.dbPolicy
  const scope = readOnly ? 'Browse only' : !policy ? 'Database editor' :
    policy.users?.length || policy.tables?.length ? 'Custom access' :
    [policy.member, policy.viewer, policy.editor].every(v => v === 'none') ? 'Only you' :
      [policy.member, policy.viewer, policy.editor].includes('none') ? 'Restricted access' : 'Visible to all participants'
  function finish(message, table) {
    setTool('')
    if (message) browse(table, 0, message)
  }
  const dialog = useRef(null)
  const backgroundRead = useRef(null)
  const [page, setPage] = useState(null)
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [history, setHistory] = useState(false)
  const [schema, setSchema] = useState(false)
  const [importing, setImporting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [notice, setNotice] = useState('')
  const { connection } = state
  useEffect(() => {
    dialog.current.showModal()
    let active = true
    const timer = setTimeout(() => connection.timeout(15000).emitWithAck('database', { action: 'inspect' }).then(data => {
      if (!active) return
      if (data.error) setError(data.error)
      else setPage({ ...data.view, ms: data.ms, seq: data.seq, offset: 0 })
    }).catch(() => { if (active) setError('Reconnect to inspect tables.') })
      .finally(() => { if (active) setBusy(false) }), 0)
    return () => { active = false; clearTimeout(timer) }
  }, [connection])
  async function browse(table, offset = 0, message = '', column = 0) {
    setBusy(true)
    setError('')
    setNotice(message)
    // Only one table inspection per connection. Let an automatic refresh
    // finish before following the user's table selection.
    await backgroundRead.current?.catch(() => {})
    const reply = await state.send('database', { action: 'inspect', table, offset, column }, setError)
    if (reply) {
      setFilter('')
      setSchema(false)
      setPage({ ...reply.view, ms: reply.ms, seq: reply.seq, offset })
    }
    setBusy(false)
  }
  async function save(change) {
    setBusy(true)
    setError('')
    const reply = await state.send('database', { action: 'edit', table: page.name, seq: page.seq, change }, setError)
    if (!reply) return setBusy(false)
    setEditing(null)
    const offset = change.action === 'delete' && page.rows.length === 1 ? Math.max(0, page.offset - 25) : page.offset
    await browse(page.name, offset, change.action === 'delete' ? 'Row deleted.' : 'Row saved.', page.column)
  }
  async function backup() {
    setBusy(true)
    setError('')
    const reply = await state.send('history', { action: 'create', label: 'Database · ' + new Date().toISOString(), seq: page.seq }, setError)
    if (reply) setNotice('Checkpoint saved. The owner can restore just the database in History.')
    setBusy(false)
  }
  async function create(python, previous) {
    const query = previous?.query ?? 'SELECT * FROM "' + page.name.replaceAll('"', '""') + '" LIMIT 25'
    const code = previous ? query : python ? 'from synvora import query\n\nfor row in query(' + JSON.stringify(query) + '):\n    print(row)\n'
      : query + ';\n'
    const base = python ? 'report' : 'query'
    const ext = python ? '.py' : '.sql'
    let path = base + ext
    for (let i = 2; model.entries.some(f => f.path.toLowerCase() === path); i++) path = base + i + ext
    setError('')
    setBusy(true)
    const reply = await state.send('project', { action: 'create', seq: page.seq, path, code }, setError)
    setBusy(false)
    if (reply?.created) {
      model.setPersistent(previous?.persistent ?? true, reply.created)
      model.open(reply.created)
      close()
    }
  }
  const stale = page && page.seq !== state.project.seq
  // Never replace an editor's in-progress form with another person's save.
  useEffect(() => {
    if (!stale || busy || editing || importing || history || error || tool) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const inspect = table => {
          backgroundRead.current = connection.timeout(15000).emitWithAck('database',
            { action: 'inspect', table, offset: table ? page.offset : 0, column: table ? page.column : 0 })
          return backgroundRead.current
        }
        await backgroundRead.current?.catch(() => {})
        if (!active) return
        let reply = await inspect(page.name)
        if (active && reply.error && page.name) reply = await inspect()
        if (!active) return
        if (reply.error) return setError(reply.error)
        setNotice('Showing the latest shared version.')
        setPage({ ...reply.view, seq: reply.seq, ms: reply.ms, offset: reply.view.name === page.name ? page.offset : 0 })
      } catch { if (active) setError('Reconnect to refresh this table.') }
    }, 400)
    return () => { active = false; clearTimeout(timer) }
  }, [connection, stale, state.project.seq, page, busy, editing, importing, history, error, tool])
  const rows = page?.rows?.filter(row => row.some(cell => String(cell).toLowerCase().includes(filter.toLowerCase()))) || []
  const next = page?.offset + page?.rows?.length
  const size = model.database?.bytes ?? (model.database?.length || 0) * 0.75
  const canEdit = !readOnly && !!page?.ids && !busy && !stale
  const summary = size < 1048576 ? Math.round(size / 1024) + ' KiB' : (size / 1048576).toFixed(2) + ' MiB'
  return <dialog className="dbDialog" ref={dialog} aria-label="Database explorer" onCancel={e => uploading ? e.preventDefault() : close()}>
    <div className="row dbHead">
      <div className="eyebrow"><Database/> PROJECT DATABASE</div>
      <span>{summary} / 1 GiB</span><div className="spacer"/>
      {!importing && !editing && !tool && <>
        {owner && policy && <>
          <button disabled={busy} onClick={() => setTool('access')}>Access</button>
          <button disabled={busy} onClick={() => setTool('activity')}>Activity</button>
          <button disabled={busy} onClick={() => setTool('mysql')}>MySQL</button>
          <button disabled={busy} onClick={() => setTool('postgres')}>PostgreSQL</button>
        </>}
        {!readOnly && <button disabled={busy} onClick={() => setTool('workbench')}>SQL workspace</button>}
        {!readOnly && !model.guest && <button aria-pressed={history} onClick={() => setHistory(!history)}>Queries</button>}
        {!readOnly && <button disabled={busy || stale || !size} onClick={backup}>Back up</button>}
        <button aria-label="Refresh database" title="Refresh database" disabled={busy} onClick={() => browse()}><RefreshCw/></button>
        {!readOnly && !model.databaseAccess.limited && <button className="primary" disabled={busy} onClick={() => { setHistory(false); setImporting(true) }}><Upload/> Import CSV</button>}
      </>}
      <button aria-label="Close database" disabled={uploading} onClick={close}><X/></button>
    </div>
    {owner && state.sync?.length > 0 && <SyncStatus state={state}/>}
    {tool === 'access' ? <Access names={page?.names || []} state={state} close={finish}/> :
      tool === 'activity' ? <Activity state={state} close={finish}/> :
      tool === 'workbench' ? <Workbench state={state} page={page} close={finish}/> :
      ['mysql','postgres'].includes(tool) ? <ExternalDatabase setUploading={setUploading} engine={tool} state={state} close={finish}/> :
      importing ? <CsvImport setUploading={setUploading} model={model} state={state} close={() => setImporting(false)}
      imported={(name, count, ms) => { setImporting(false); browse(name, 0, 'Imported ' + count + ' rows into ' + name + ' in ' + ms + ' ms.') }}/> :
    <>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {busy && <p>Loading database…</p>}
      {stale && !busy && <p className="sqlLimit">The project changed. Refresh the database to see the latest save.</p>}
      {editing ? <RowEditor page={page} row={editing.row} save={save} disabled={busy || stale}
        close={() => { setEditing(null); setError('') }}/> : history ? <div className="dbImport">
        <div className="dbControls"><h2>Recent SQL</h2><div className="spacer"/>
          <button onClick={model.clearQueries}>Clear history</button><button onClick={() => setHistory(false)}>Tables</button></div>
        <label className="dbMode"><input type="checkbox" checked={model.recordQueries}
          onChange={e => model.setRecordQueries(e.target.checked)}/> Remember queries on this device</label>
        <p>Last 10 distinct queries on this device. Opening a query creates a shared file without running it.</p>
        {model.queries.map(item => <div key={item.started} className="dbRecent">
          <span>{new Date(item.started).toLocaleString()} · {item.ms} ms · {item.persistent ? 'Project' : 'Temporary'}</span>
          <pre>{item.query}</pre><button disabled={busy || stale || !page || !!model.sessionFile}
            onClick={() => create(false, item)}>Open as SQL file</button>
        </div>)}
      </div> : page && (page.name ? <div className="dbBody">
        <aside><h3>Tables &amp; views · {page.names.length}</h3>
          {page.names.map(name => <button key={name} disabled={busy} aria-pressed={name === page.name}
            onClick={() => browse(name)}><Table2/>{name}</button>)}
        </aside>
        <section>
          <div className="dbControls">
            <h2>{page.name}</h2><span>{page.total} rows</span><div className="spacer"/>
            {canEdit && <button onClick={() => setEditing({})}>Add row</button>}
            <button aria-pressed={!schema} onClick={() => setSchema(false)}>Data</button>
            <button aria-pressed={schema} onClick={() => setSchema(true)}>Structure</button>
          </div>
          {schema ? <div className="dbSchema">{page.schema.map(col => <div key={col.name}>
            <span>{col.name}</span><code>{col.type}</code>{col.required && 'Required'}{col.key && <span><KeyRound/> Primary key</span>}
          </div>)}</div> : <>
            <label className="dbSearch"><Search/><input type="search" aria-label="Filter this page" placeholder="Filter this page"
              value={filter} onChange={e => setFilter(e.target.value)}/></label>
            <Grid columns={page.columns} rows={rows} label="Database rows" edit={canEdit ? row => setEditing({ row }) : undefined}/>
            {page.truncated && <p>Some rows exceed the preview limit. Select fewer columns in a query.</p>}
            <div className="dbControls dbPager">
              <span>{page.rows.length ? page.offset + 1 : 0}–{next} of {page.total} · {page.ms} ms</span>
              {page.schema.length > 20 && <select aria-label="Visible columns" value={page.column} disabled={busy}
                onChange={e => browse(page.name, page.offset, '', Number(e.target.value))}>
                {page.schema.filter((_, i) => i % 20 === 0).map((_, i) => <option key={i} value={i * 20}>
                  Columns {i * 20 + 1}–{Math.min(page.schema.length, i * 20 + 20)}</option>)}
              </select>}
              {page.total > 25 && <form onSubmit={event => {
                event.preventDefault()
                browse(page.name, Number(event.target.elements.start.value) - 1, '', page.column)
              }}><input name="start" aria-label="Go to row" type="number" required min={1} max={page.total} placeholder="Row"/>
                <button disabled={busy}>Go</button></form>}
              <button disabled={busy || !page.offset} onClick={() => browse(page.name, Math.max(0, page.offset - 25), '', page.column)}
                aria-label="Previous rows"><ArrowLeft/></button>
              <button disabled={busy || !page.rows.length || next >= page.total} onClick={() => browse(page.name, next, '', page.column)}
                aria-label="Next rows"><ArrowRight/></button>
            </div>
          </>}
          {!readOnly && <div className="dbControls">
            <button disabled={busy || stale || !!model.sessionFile} onClick={() => create(false)}><FileCode2/> New SQL query</button>
            <button disabled={busy || stale || !!model.sessionFile} onClick={() => create(true)}><FileCode2/> New Python report</button>
            {model.sessionFile && <p>Leave Co-edit to create a file.</p>}
          </div>}
        </section>
      </div> : <div className="dbEmpty"><Database/><h2>No saved tables yet</h2>
        <p>{readOnly ? 'An editor can import a CSV or run a script.' :
          'Import a CSV here or enable Project database below the console and run a CREATE TABLE statement.'}</p></div>)}
      <div className="dbFoot dbControls">
        {!readOnly && <label className="dbMode" title="Resets per-file choices for this project on this device">
          <input type="checkbox" disabled={busy} checked={model.defaultMode}
            onChange={e => model.setDefaultMode(e.target.checked)}/> Use project database for all SQL and Python files</label>}
        <div className="spacer"/><span>{scope}</span>
      </div>
    </>}
  </dialog>
}

export default function DatabaseExplorer({ model, state, owner, initialOpen = false, trigger }) {
  const [open, setOpen] = useState(initialOpen)
  return <>
    <button ref={trigger} title="Database explorer" aria-label="Database" disabled={state.status !== 'Live' || model.busy}
      onClick={() => setOpen(true)}><Database/><span className="dbLabel">Database</span>
      {owner && state.sync?.length > 0 && <span className="dbPulse" title="Live tables">
        {state.liveLinks.some(link => link.review) ? 'Review' : state.liveLinks.length ? state.liveLinks.length + ' linked' : 'Sync off'}</span>}</button>
    {open && state.connection && <Panel key={owner ? 'owner' : model.databaseAccess.mode + ':' + model.databaseAccess.revision} owner={owner} model={model} state={state} close={() => setOpen(false)}/>}
  </>
}
