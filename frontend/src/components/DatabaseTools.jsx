import { useEffect, useRef, useState } from 'react'
import { Activity as Pulse, Play, Plus, Trash2 } from 'lucide-react'
import { Grid } from './SqlResults'

function useAdmin(connection, action) {
  const [data, setData] = useState({})
  const [version, reload] = useState(0)
  useEffect(() => {
    let active = true
    connection.timeout(15000).emitWithAck('database-admin', { action }).then(result => {
      if (active) setData(result)
    }).catch(() => { if (active) setData({ error: 'Reconnect and try again.' }) })
    return () => { active = false }
  }, [connection, action, version])
  return [data, () => reload(v => v + 1)]
}

export function Activity({ state, close }) {
  const [{ events, error }, refresh] = useAdmin(state.connection, 'activity')
  const [filter, search] = useState('')
  const rows = events?.map(e => [new Date(e.time).toLocaleString(), e.actor, e.operation, e.outcome])
    .filter(row => row.join(' ').toLowerCase().includes(filter.toLowerCase()))
  return <section className="dbImport">
    <div className="dbControls"><Pulse/><h2>Database activity</h2><div className="spacer"/>
      <button onClick={refresh}>Refresh activity</button><button onClick={() => close()}>Back to tables</button></div>
    <p>The latest 500 operations on this host. SQL, passwords and row values are excluded.</p>
    <input aria-label="Filter activity" placeholder="Search people, operations or outcomes" value={filter} onChange={e => search(e.target.value)}/>
    {error && <p role="alert">{error}</p>}
    {rows && <Grid columns={['Local time', 'Participant', 'Operation', 'Outcome']} rows={rows} label="Database audit log"/>}
  </section>
}

const groups = { all: 'All teammates', member: 'Local members', editor: 'Guest editors', viewer: 'Guest viewers' }
export function Rules({ state, policy, change, names }) {
  const [{ people = [], error }, refresh] = useAdmin(state.connection, 'people')
  const { users = [], tables = [] } = policy
  const ids = new Set([...users.map(u => u.id), ...tables.map(t => t.who).filter(id => !groups[id])])
  const list = [...people, ...[...ids].filter(id => !people.some(p => p.id === id))
    .map(id => ({ id, email: 'Offline · ' + id.slice(0, 8), role: 'unknown' }))]
  function override(id, mode) {
    const next = users.filter(u => u.id !== id)
    if (mode) next.push({ id, mode })
    change({ ...policy, users: next })
  }
  function update(i, patch) {
    change({ ...policy, tables: tables.map((rule, index) => i === index ? { ...rule, ...patch } : rule) })
  }
  return <>
    <div className="dbControls"><h3>Individual access</h3><div className="spacer"/>
      <button type="button" onClick={refresh}>Refresh people</button></div>
    <p>Personal choices override the role. Guest rules follow the current invitation session. A new join uses the role defaults.</p>
    {error && <p role="alert">{error}</p>}
    {!list.length && <p>No other members or connected guests.</p>}
    {list.map(p => <label className="dbAccessRow" key={p.id}>{p.email} · {p.role}
      <select value={users.find(u => u.id === p.id)?.mode || ''} onChange={e => override(p.id, e.target.value)}>
        <option value="">Use role</option><option value="none">No access</option><option value="read">Browse only</option>
        {p.role !== 'viewer' && <option value="edit">Browse and edit</option>}
      </select>
    </label>)}
    <div className="dbControls"><h3>Table restrictions</h3><div className="spacer"/>
      <button type="button" disabled={!names.length || tables.length >= 200}
        onClick={() => change({ ...policy, tables: [...tables, { name: names[0], who: 'all', mode: 'none' }] })}><Plus/>Add restriction</button></div>
    <p>Rules follow table names. The strictest rule wins. Restricted people lose access to views, schema changes, imports, shared results and database copies.</p>
    {tables.map(({ who, name, mode }, i) => <div key={i} className="dbRule">
      <select aria-label="Restricted table" value={name} onChange={e => update(i, { name: e.target.value })}>
        {[...new Set([name, ...names])].map(n => <option key={n}>{n}</option>)}</select>
      <select aria-label="Applies to" value={who} onChange={e => update(i, { who: e.target.value })}>
        {Object.entries(groups).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        {list.map(p => <option key={p.id} value={p.id}>{p.email}</option>)}</select>
      <select aria-label="Restriction" value={mode} onChange={e => update(i, { mode: e.target.value })}>
        <option value="none">Hidden</option><option value="read">Read only</option></select>
      <button type="button" aria-label="Remove restriction" onClick={() => change({ ...policy, tables: tables.filter((_, j) => j !== i) })}><Trash2/></button>
    </div>)}
  </>
}

export function Workbench({ state, page, close }) {
  const editor = useRef(null)
  const [bindings, setBindings] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [recent, setRecent] = useState([])
  const example = page?.name ? 'SELECT * FROM "' + page.name.replaceAll('"', '""') + '" LIMIT 25;' : 'SELECT 1 AS example;'
  async function run(explain = false) {
    if (busy) return
    const { value, selectionStart, selectionEnd } = editor.current
    const source = (value.slice(selectionStart, selectionEnd) || value).trim()
    let params
    try { params = JSON.parse(bindings.trim() || '[]') } catch { return setError('Enter parameters as a JSON array.') }
    setError('')
    setResult(null)
    setBusy(true)
    const reply = await state.send('database', { action: 'query', seq: state.project.seq, source, params, explain }, setError)
    setBusy(false)
    if (reply) {
      setResult(reply)
      setRecent([source, ...recent.filter(q => q !== source)].slice(0, 10))
    }
  }
  return <section className="dbImport dbWorkbench">
    <div className="dbControls"><h2>SQL workspace</h2><span>Project SQLite</span><div className="spacer"/>
      <button disabled={busy} onClick={() => close()}>Back to tables</button></div>
    <p>SQL and results stay in this panel. Writes change the shared project database. Select text to run just that part.</p>
    <textarea aria-label="SQL editor" ref={editor} defaultValue={example} spellCheck={false}
      onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run() } }}/>
    <div className="dbControls"><label>Parameters for ? placeholders<input value={bindings}
      onChange={e => setBindings(e.target.value)} placeholder='[42, "example", null]'/></label>
      <button disabled={busy} onClick={() => run(true)}>Explain</button>
      <button className="primary" disabled={busy} onClick={() => run()}><Play/>{busy ? 'Running…' : 'Run SQL · Ctrl+Enter'}</button></div>
    {!!recent.length && <select value="" aria-label="Recent SQL" onChange={e => { editor.current.value = e.target.value; setBindings('') }}>
      <option disabled value="">Recent queries in this panel</option>{recent.map((sql, i) => <option key={i} value={sql}>{sql.slice(0, 90)}</option>)}</select>}
    {error && <p role="alert">{error}</p>}
    {result && <><p role="status">{result.output} · {result.ms} ms</p>
      {result.tables.map(t => <div key={t.statement}>
        <Grid label={'SQL result ' + t.statement} columns={t.columns} rows={t.rows}/>
        {t.truncated && <p>Result clipped. Use LIMIT and OFFSET to see more.</p>}
      </div>)}</>}
  </section>
}

export function SourceQuery({ state, engine, example }) {
  const mysql = engine === 'mysql'
  const [sql, setSql] = useState(example)
  const [raw, setRaw] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run() {
    if (busy) return
    setResult(null)
    setError('')
    let params
    try { params = JSON.parse(raw.trim() || '[]') }
    catch { return setError('Enter parameters as a JSON array.') }
    setBusy(true)
    const reply = await state.send('postgres', { engine, action: 'query', source: sql, params }, setError)
    setBusy(false)
    if (reply?.result) setResult({ ...reply.result, ms: reply.ms })
  }
  return <section className="dbWorkbench dbDirect">
    <h3>Query {mysql ? 'MySQL' : 'PostgreSQL'} directly</h3>
    <p>Run one read-only SELECT or WITH statement against the source. Only you see the results. Use unique column names and omit comments.</p>
    <textarea aria-label="External SQL" spellCheck={false} value={sql} onChange={e => setSql(e.target.value)}
      onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run() } }}/>
    <div className="dbControls"><label>Query parameters · {mysql ? '? placeholders' : '$1, $2, …'}
      <input value={raw} onChange={e => setRaw(e.target.value)} placeholder='[80, "Sam"]'/></label>
      <button className="primary" disabled={busy || !sql.trim()} onClick={run}><Play/>{busy ? 'Running…' : 'Run external SQL'}</button></div>
    {error && <p role="alert">{error}</p>}
    {result && <><p role="status">{result.rows.length} rows · {result.ms} ms{result.truncated ? ' · Results clipped. Select fewer columns or use LIMIT.' : ''}</p>
      <Grid columns={result.columns} rows={result.rows} label="External SQL results"/></>}
  </section>
}

export function SyncStatus({ state }) {
  const sync = state.sync
  const [error, setError] = useState('')
  if (!sync) return null
  const active = ['live', 'checking', 'waiting'].includes(sync.state)
  async function control(action) {
    setError('')
    await state.send('database-sync', { action }, setError)
  }
  return <div className="dbSync dbControls" aria-label="Live sync status" role="region">
    <div><strong>{sync.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'} → {sync.table}</strong>
      <p role="status">{sync.message}{active && sync.checked ?
        ' · ' + sync.count + ' rows · Checked ' + new Date(sync.checked).toLocaleTimeString() + ' · Every ' + sync.interval + 's' : ''}</p>
      {error && <p role="alert">{error}</p>}</div>
    <div className="spacer"/>
    {active ? <>
      <button disabled={sync.state === 'checking'} onClick={() => control('refresh')}>Sync now</button>
      <button onClick={() => control('stop')}>Stop sync</button>
    </> : <button onClick={state.dismissSync}>Dismiss</button>}
  </div>
}
