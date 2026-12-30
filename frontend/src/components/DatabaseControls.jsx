import { useEffect, useState } from 'react'
import { LockKeyhole, Server } from 'lucide-react'
import { Rules, SourceQuery } from './DatabaseTools'
import { Grid } from './SqlResults'

export function Access({ state, close, names }) {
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
    <Rules state={state} policy={policy} change={setPolicy} names={names}/>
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

function SourceRow({ title, view, index, save, cancel, busy }) {
  const original = view.rows[index]
  const [fields, setFields] = useState({})
  return <section className="dbSourceRow">
    <h3>{original ? 'Edit ' : 'Insert '}{title} row</h3>
    <p>Only changed fields are sent. Omitted fields use their defaults on insert.</p>
    {view.columns.map((column, i) => {
      const value = Object.hasOwn(fields, column) ? fields[column] : original ? original[i] : ''
      return <div key={column} className="dbControls">
        <label>{column}<input value={value ?? ''} disabled={value === null || busy}
          onChange={e => setFields({ ...fields, [column]: e.target.value })}/></label>
        <label className="dbMode"><input type="checkbox" checked={value === null} disabled={busy}
          onChange={e => setFields({ ...fields, [column]: e.target.checked ? null : '' })}/>NULL</label>
      </div>
    })}
    <div className="dbControls"><button disabled={busy} onClick={cancel}>Cancel</button>
      {original && <button disabled={busy} onClick={() => save('delete', {})}>Delete source row</button>}
      <button className="primary" disabled={busy || !Object.keys(fields).length}
        onClick={() => save(original ? 'update' : 'insert', fields)}>Save to {title}</button></div>
  </section>
}

export function ExternalDatabase({ state, close, engine, setUploading }) {
  const { settings, connection } = state
  const target = settings[engine]
  const mysql = engine === 'mysql'
  const title = mysql ? 'MySQL' : 'PostgreSQL'
  const prefix = mysql ? 'SYNVORA_MYSQL_' : 'SYNVORA_PG_'
  const [tables, setTables] = useState(null)
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState(false)
  const [writable, setWritable] = useState(false)
  const [index, setIndex] = useState(null)
  const [direct, setDirect] = useState(false)
  const [seconds, setSeconds] = useState(15)
  const [twoWay, setTwoWay] = useState(false)
  const [remembered, setRemembered] = useState(false)
  const [background, setBackground] = useState(false)
  const [autoStart, setAutoStart] = useState(false)
  const profile = settings.profiles?.[engine]
  const [manual, setManual] = useState(false)
  const saved = profile && !profile.locked && !manual
  const enabled = settings.profiles?.enabled
  const linked = state.liveLinks.length >= 4
  const selected = tables?.find(t => t.id === view?.table)
  const delimiter = mysql ? String.fromCharCode(96) : '"'
  const quote = value => delimiter + value.replaceAll(delimiter, delimiter + delimiter) + delimiter
  const example = selected ? 'SELECT * FROM ' + quote(selected.schema) + '.' + quote(selected.name) + ' LIMIT 25;' : 'SELECT 1 AS example;'
  const [name, setName] = useState(mysql ? 'mysql_sample' : 'pg_sample')
  useEffect(() => () => {
    if (connection.connected) connection.emit('postgres', { engine, action: 'disconnect' })
  }, [connection, engine])
  async function request(body) {
    setBusy(true)
    setError('')
    const reply = await state.send('postgres', { engine, ...body }, setError)
    setBusy(false)
    if (reply?.tables) {
      setTables(reply.tables)
      setWritable(reply.writable)
      setRemembered(!!reply.remembered)
      setBackground(false)
      setAutoStart(false)
    }
    if (reply?.view) setView({ ...reply.view, table: body.table, seq: state.project.seq })
    if (reply?.closed || !reply) {
      setDirect(false); setTables(null); setView(null); setIndex(null); setWritable(false)
      if (!reply && connection.connected) connection.emit('postgres', { engine, action: 'disconnect' })
    }
    return reply
  }
  function connect(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    if (form.elements.password) form.elements.password.value = ''
    setNotice('')
    request({ action: 'connect', ...data, writable: data.writable === 'on', saved: !!saved, remember: data.remember === 'on' })
  }
  async function forget() {
    if (!confirm('Forget the saved ' + title + ' login and stop all its links in this workspace? Project copies will remain.')) return
    const result = await request({ action: 'forget', confirm: true })
    if (result) { setManual(false); setRemembered(false); setBackground(false) }
  }
  async function startSync() {
    if (!confirm((twoWay ? 'Enable two-way sync with owner review for ' : 'Sync ') + selected.schema + '.' + selected.name + ' into a new project table called ' + name +
      ' every ' + seconds + ' seconds?' + (background && autoStart ? ' This link starts automatically when you sign in and runs while the host is active.' : background ? ' This link will continue outside this workspace while signed in and resume when you reopen it.' : '') + ' This includes future changes and deletions. People with access can see and copy the data. Snapshots may remain in history and backups.')) return
    setError('')
    setBusy(true)
    const reply = await state.send('database-sync', {
      engine, action: 'start', background, autoStart:background && autoStart, twoWay: twoWay && view.twoWay, confirm: true, preview: view.preview, seq: view.seq, table: name, interval: seconds,
    }, setError)
    setBusy(false)
    if (reply?.started) close()
  }
  async function copy(full) {
    const policy = state.project.dbPolicy
    const shared = [policy.member, policy.editor, policy.viewer, ...(policy.users || []).map(u => u.mode)].some(mode => mode !== 'none')
    if (!confirm('Copy ' + (full ? 'the entire current source table' : view.rows.length + ' rows') + ' to ' + name + '? ' +
        (shared ? 'Other participants with database access may see the data. ' : 'Only you have access. ') +
        'Copies may remain in backups and history.')) return
    setBusy(true)
    setCopying(full)
    setUploading(true)
    setError('')
    const result = await state.send('database', { engine, action: full ? 'copy-table' : 'copy-page', seq: view.seq, preview: view.preview, table: name }, setError)
    setBusy(false)
    setCopying(false)
    setUploading(false)
    if (result) close('Copied ' + result.imported + ' ' + title + ' rows to ' + name + '.', name)
  }
  function browse(table, offset = 0) {
    setTwoWay(false)
    setView(null)
    setIndex(null)
    request({ action: 'browse', table, offset })
  }
  async function save(action, values) {
    const table = tables.find(t => t.id === view.table)
    if (!confirm('Confirm ' + action + ' on ' + table.schema + '.' + table.name + ' at ' + target.host +
      '? This changes ' + title + ' directly. Project history cannot undo it.')) return
    setUploading(true)
    const reply = await request({ action, values, index, preview: view.preview, confirm: true })
    setUploading(false)
    if (reply?.changed) {
      setNotice(title + ' ' + action + ' completed.')
      browse(view.table, action === 'delete' && view.rows.length === 1 ? Math.max(0, view.offset - 25) : view.offset)
    }
  }
  return <div className="dbImport dbPrivacy">
    <div className="dbControls"><Server/><h2>{title}</h2><span>Owner only · {writable ? 'Writes enabled' : 'Read-only'}</span><div className="spacer"/>
      {tables && <button disabled={busy} onClick={() => request({ action: 'disconnect' })}>Disconnect</button>}</div>
    {!target ? <>
      <p>To enable this workspace, set the following on the computer running the browser server and restart Synvora.</p>
      <code>{prefix}WORKSPACE={settings.workspaceId}</code>
      <p>Windows desktop connects to {title} on this computer by default. Set {prefix}HOST and {prefix}PORT on the host for a different server.</p>
    </> : <>
      <p>{target.host}:{target.port} · {target.tls ? 'Verified TLS required' : 'Local connection'} · The preview stays private until you copy rows. Sessions close after five minutes of inactivity.</p>
      {profile && <section className="dbProfile" aria-label="Saved database connection">
        <div className="dbControls"><strong>{profile.locked ? 'Saved login locked' : 'Saved connection'}</strong>
          <div className="spacer"/>
          {!tables && !profile.locked && <button disabled={busy} onClick={() => setManual(!manual)}>{manual ? 'Use saved login' : 'Use another login'}</button>}
          <button disabled={busy} onClick={forget}>Forget connection</button></div>
        <p>{profile.locked ? 'Restore your original host key or forget this login and its links.' :
          profile.user + ' · ' + profile.database + ' · ' + profile.host + ':' + profile.port + ' · ' + profile.links + ' saved links'}</p>
      </section>}
      {!tables ? <form className="dbConnect" onSubmit={connect} autoComplete="off">
        {!saved && <>
        <label>Database name<input name="database" required maxLength={63} placeholder="analytics"/></label>
        <label>Username<input name="user" required maxLength={63} placeholder="report_reader"/></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" required maxLength={512}/></label>
        {enabled && !profile && <label className="dbMode"><input type="checkbox" name="remember"/>Save login on this host for this workspace</label>}
        </>}
        <label className="dbMode"><input type="checkbox" name="writable"/>Allow {title} writes for this connection</label>
        <button className="primary" disabled={busy}>{saved ? 'Connect with saved login' : 'Connect'}</button>
        {mysql && !target.tls && <p>For MySQL 8 set SYNVORA_MYSQL_PUBLIC_KEY on the host to the trusted public_key.pem file before starting Synvora.</p>}
        <p>Use a dedicated login with minimal privileges. {enabled ? 'Saved logins are encrypted on the host and excluded from project backups. Anyone using this owner account can reconnect.' :
          'Session only. Saving requires Windows desktop secure storage or a server configured with SYNVORA_SYNC_KEY.'}</p>
      </form> : <>
        <div className="dbControls"><button aria-pressed={!direct} disabled={busy} onClick={() => setDirect(false)}>Browse tables</button>
          <button aria-pressed={direct} disabled={busy || index !== null} onClick={() => setDirect(true)}>Direct SQL</button></div>
        {direct ? <SourceQuery state={state} engine={engine} example={example}/> : <>
        {tables.length ? <label>Source table<select disabled={busy} value={view?.table || ''} onChange={e => browse(e.target.value)}>
          <option value="" disabled>Choose a {title} table</option>
          {tables.map(t => <option key={t.id} value={t.id}>{t.schema}.{t.name}</option>)}
        </select></label> : <p>No readable tables found.</p>}
        {notice && <p role="status">{notice}</p>}
        {view && (index !== null ? <SourceRow title={title} view={view} index={index} save={save} busy={busy} cancel={() => setIndex(null)}/> : <>
          <Grid columns={view.columns} rows={view.rows} label={title + ' preview'}
            edit={view.editable && !busy ? row => setIndex(view.rows.indexOf(row)) : undefined}/>
          <div className="dbControls"><span>{view.rows.length} rows · Page {1 + view.offset / 25}</span>
            <button disabled={!view.offset || busy} onClick={() => browse(view.table, view.offset - 25)}>Previous page</button>
            <button disabled={!view.more || busy} onClick={() => browse(view.table, view.offset + 25)}>Next page</button>
            <button disabled={busy} onClick={() => browse(view.table, view.offset)}>Refresh preview</button>
            {view.editable && <button disabled={busy} onClick={() => setIndex(-1)}>Add source row</button>}</div>
          {writable && !view.editable && <p>Editing requires an InnoDB table with a primary key.</p>}
          <div className="dbControls"><label>New project table<input value={name} disabled={busy} onChange={e => setName(e.target.value)} maxLength={63}/></label>
            <button disabled={busy || !view.rows.length || !name || view.seq !== state.project.seq} onClick={() => copy(false)}>Copy page to project</button>
            <button className="primary" disabled={busy || !name || view.seq !== state.project.seq} onClick={() => copy(true)}>Copy full table</button></div>
          <p>{view.seq !== state.project.seq ? 'Project changed. Refresh the preview before copying.' :
            'Imports create a text snapshot with NULLs preserved. Full copies read the source again and include every page.'}</p>
          <div className="dbLive">
            <div className="dbControls"><h3>Live sync</h3><span>{state.liveLinks.length} of 4 linked · {twoWay ? 'Source ↔ project' : 'Source → project'}</span></div>
            <label className="dbMode"><input type="checkbox" checked={twoWay} disabled={!view.twoWay || busy}
              onChange={e => setTwoWay(e.target.checked)}/>Two-way sync with owner review</label>
            {!view.twoWay && <p>Enable writes and choose a table with a primary key and no generated columns for two-way sync.</p>}
            {remembered && profile && <label className="dbMode"><input type="checkbox" checked={background} disabled={busy}
              onChange={e => setBackground(e.target.checked)}/>Keep syncing in the background and save this link</label>}
            {background && <label className="dbMode"><input type="checkbox" checked={autoStart} disabled={busy}
              onChange={e => setAutoStart(e.target.checked)}/>Start this link automatically at sign-in</label>}
            <p>{twoWay ? 'Up to 2,000 rows and 1 MiB. Review project changes before writing to the source. Key changes become a delete and an insert.' :
              'Each check reads up to 16 MiB. A local edit to this table stops its one-way sync.'} {background && autoStart ? 'After signing in, this table syncs before you open the project. Source writes still require review.' : background ? 'Checks continue after leaving this workspace while signed in. After restart, reopen this workspace to resume. Project writes to the source still need approval.' :
              'Leave this workspace to end the link. Save the login and enable background sync to keep it.'}</p>
            <div className="dbControls"><label>Check source<select value={seconds} disabled={busy} onChange={e => setSeconds(Number(e.target.value))}>
              {[5,15,60,300,900,3600].map(n => <option key={n} value={n}>Every {n < 300 ? n + ' seconds' : n / 60 + ' minutes'}</option>)}</select></label>
              <button disabled={linked || busy || !name || view.seq !== state.project.seq} onClick={startSync}>
                {linked ? 'Four links active' : 'Start live sync'}</button></div>
          </div>
        </>)}
        </>}
      </>}
    </>}
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}
    <div className="dbControls">{copying ? <button onClick={() => state.send('database', { action: 'cancel' })}>Cancel copy</button> :
      <button disabled={busy} onClick={() => close()}>Back to tables</button>}</div>
  </div>
}
