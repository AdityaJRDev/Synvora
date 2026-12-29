import { useEffect, useState } from 'react'
import { LockKeyhole, Server } from 'lucide-react'
import { Grid } from './SqlResults'

export function Access({ state, close }) {
  const [policy, setPolicy] = useState(state.project.dbPolicy)
  const [start] = useState(state.project.seq)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stale = start !== state.project.seq
  async function apply(e) {
    e.preventDefault()
    setBusy(true)
    const reply = await state.send('database-policy', { seq: start, policy }, setError)
    setBusy(false)
    if (reply) close('Database access updated.')
  }
  return <form onSubmit={apply} className="dbImport dbPrivacy">
    <div className="dbControls"><LockKeyhole/><h2>Database access</h2><div className="spacer"/>
      <button type="button" onClick={() => setPolicy({ member: 'none', editor: 'none', viewer: 'none', shareResults: false, allowCopies: false })}>Only me</button>
    </div>
    <p>You own this database. Choose who can browse tables or change data using SQL, Python, imports and row edits. Code access stays the same.</p>
    {Object.entries({ member: 'Local members', editor: 'Guest editors', viewer: 'Guest viewers' }).map(([key, label]) =>
      <label className="dbAccessRow" key={key}>{label}
        <select value={policy[key]} onChange={e => setPolicy({ ...policy, [key]: e.target.value })}>
          <option value="none">No access</option><option value="read">Browse only</option>
          {key !== 'viewer' && <option value="edit">Browse and edit</option>}
        </select>
      </label>)}
    <label className="dbMode"><input type="checkbox" checked={policy.shareResults}
      onChange={e => setPolicy({ ...policy, shareResults: e.target.checked })}/> Share project database results with people who can browse</label>
    <label className="dbMode"><input type="checkbox" checked={policy.allowCopies}
      onChange={e => setPolicy({ ...policy, allowCopies: e.target.checked })}/> Include small databases in their Synvora exports</label>
    <p>Anyone who can browse can copy visible values. Saved files, chat and temporary runs are shared. These changes cannot recall data someone already received.</p>
    {(error || stale) && <p role="alert">{error || 'Project changed. Reopen Access and review the latest settings.'}</p>}
    <div className="dbControls"><button type="button" onClick={() => close()}>Cancel</button><div className="spacer"/>
      <button className="primary" disabled={busy || stale}>Save access</button></div>
  </form>
}

export function Postgres({ state, close }) {
  const { settings: { postgres: target, workspaceId }, connection } = state
  const [tables, setTables] = useState(null)
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('pg_sample')
  useEffect(() => () => {
    if (connection.connected) connection.emit('postgres', { action: 'disconnect' })
  }, [connection])
  async function request(body) {
    setBusy(true)
    setError('')
    const reply = await state.send('postgres', body, setError)
    setBusy(false)
    if (reply?.tables) setTables(reply.tables)
    if (reply?.view) setView({ ...reply.view, table: body.table, seq: state.project.seq })
    if (reply?.closed) { setTables(null); setView(null) }
  }
  function connect(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    form.elements.password.value = ''
    request({ action: 'connect', ...data })
  }
  async function copy() {
    const policy = state.project.dbPolicy
    const shared = [policy.member, policy.editor, policy.viewer].some(mode => mode !== 'none')
    if (!confirm('Copy ' + view.rows.length + ' rows into the project database? ' +
        (shared ? 'Other participants with database access will see the data. ' : 'Only you have access. ') +
        'Copies may remain in backups and history.')) return
    setBusy(true)
    setError('')
    const result = await state.send('database', { action: 'copy-page', seq: view.seq, preview: view.preview, table: name }, setError)
    setBusy(false)
    if (result) close('Copied ' + result.imported + ' PostgreSQL rows to ' + name + '.', name)
  }
  function browse(table, offset = 0) {
    setView(null)
    request({ action: 'browse', table, offset })
  }
  return <div className="dbImport dbPrivacy">
    <div className="dbControls"><Server/><h2>PostgreSQL</h2><span>Owner only · Read-only</span><div className="spacer"/>
      {tables && <button disabled={busy} onClick={() => request({ action: 'disconnect' })}>Disconnect</button>}</div>
    {!target ? <>
      <p>To enable this workspace, set the following on the computer running the browser server and restart Synvora.</p>
      <code>SYNVORA_PG_WORKSPACE={workspaceId}</code>
      <p>Windows desktop connects to PostgreSQL on this computer by default. Set SYNVORA_PG_HOST and SYNVORA_PG_PORT on the host for a different server.</p>
    </> : <>
      <p>{target.host}:{target.port} · {target.tls ? 'Verified TLS required' : 'Local connection'} · The preview stays private until you copy rows. Sessions close after five minutes of inactivity.</p>
      {!tables ? <form className="dbConnect" onSubmit={connect} autoComplete="off">
        <label>Database name<input name="database" required maxLength={63} placeholder="analytics"/></label>
        <label>Username<input name="user" required maxLength={63} placeholder="report_reader"/></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" required maxLength={512}/></label>
        <button className="primary" disabled={busy}>Connect</button>
        <p>Use a dedicated read-only login. Synvora keeps credentials in memory for this session.</p>
      </form> : <>
        {tables.length ? <label>Source table<select disabled={busy} value={view?.table || ''} onChange={e => browse(e.target.value)}>
          <option value="" disabled>Choose a PostgreSQL table</option>
          {tables.map(t => <option key={t.id} value={t.id}>{t.schema}.{t.name}</option>)}
        </select></label> : <p>No readable tables found.</p>}
        {view && <>
          <Grid columns={view.columns} rows={view.rows} label="PostgreSQL preview"/>
          <div className="dbControls"><span>{view.rows.length} rows · Page {1 + view.offset / 25}</span>
            <button disabled={!view.offset || busy} onClick={() => browse(view.table, view.offset - 25)}>Previous page</button>
            <button disabled={!view.more || busy} onClick={() => browse(view.table, view.offset + 25)}>Next page</button></div>
          <div className="dbControls"><label>New project table<input value={name} onChange={e => setName(e.target.value)} maxLength={63}/></label>
            <button disabled={busy || !view.rows.length || !name || view.seq !== state.project.seq} onClick={copy}>Copy page to project</button></div>
          <p>{view.seq !== state.project.seq ? 'Project changed. Refresh the preview before copying.' :
            'Copies the displayed page as text and preserves NULL. Project permissions apply to the new table.'}</p>
        </>}
      </>}
    </>}
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}
    <div className="dbControls"><button onClick={() => close()}>Back to tables</button></div>
  </div>
}
