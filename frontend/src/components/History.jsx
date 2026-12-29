import { useEffect, useRef, useState } from 'react'
import { BookmarkPlus, RotateCcw, Trash2, X } from 'lucide-react'
import './History.css'

function differences(current, selected) {
  const a = new Map(current.entries.map(e => [e.id, e]))
  const b = new Map(selected.entries.map(e => [e.id, e]))
  return [...new Set([...a.keys(), ...b.keys()])].map(id => {
    const before = a.get(id), after = b.get(id)
    const status = !before ? 'Added' : !after ? 'Removed' : before.archive !== after.archive ?
      (after.archive ? 'Archived' : 'Unarchived') : before.path !== after.path ? 'Moved' :
        before.code !== after.code ? 'Edited' : 'Unchanged'
    return { id, before, after, status }
  }).sort((a, b) => Number(a.status === 'Unchanged') - Number(b.status === 'Unchanged'))
}

function Comparison({ current, selected }) {
  const rows = differences(current, selected)
  const leftDb = current.databaseRef || current.database
  const rightDb = selected.databaseRef || selected.database
  if ((leftDb?.id || leftDb) !== (rightDb?.id || rightDb)) {
    const info = image => image && { path: 'Project database', code: Math.floor((image.bytes ?? image.length * 0.75) / 1024) + ' KiB · saved database' }
    rows.unshift({ id: 'database', before: info(leftDb), after: info(rightDb),
      status: !leftDb ? 'Added' : !rightDb ? 'Removed' : 'Edited' })
  }
  const [file, pick] = useState('')
  const row = rows.find(r => r.id === file) || rows[0]
  const count = rows.filter(r => r.status !== 'Unchanged').length
  const left = row.before?.code?.split('\n') || []
  const right = row.after?.code?.split('\n') || []
  let start = 0, tail = 0
  const shortest = Math.min(left.length, right.length)
  while (start < shortest && left[start] === right[start]) start++
  while (tail < shortest - start && left.at(-1 - tail) === right.at(-1 - tail)) tail++
  function pane(item, title, lines) {
    const end = lines.length - tail
    return <section><h3>{title}</h3><p>{item ? (item.archive ? 'Archive · ' : '') + item.path : 'Absent'}</p>
      <pre>{!item ? '—' : item.folder ? 'Folder' : !item.code ? '(Empty file)' : <>
        {lines.slice(0, start).map(line => line + '\n').join('')}
        {end > start && <mark>{lines.slice(start, end).join('\n') + '\n'}</mark>}
        {lines.slice(end).join('\n')}
      </>}</pre></section>
  }
  return <div className="reviewVersion">
    <strong>{count ? count + ' changed ' + (count === 1 ? 'entry' : 'entries') + ' if restored' : 'Matches the current project'}</strong>
    <select aria-label="Compare file" value={row.id} onChange={e => pick(e.target.value)}>
      {rows.map(({ id, status, before, after }) => <option key={id} value={id}>{status} · {(after || before).path}</option>)}
    </select>
    <div className="comparePanes">
      {pane(row.before, 'Current save', left)}
      {pane(row.after, 'Selected version', right)}
    </div>
  </div>
}

export default function History({ state, model, owner, close }) {
  const dialog = useRef(null)
  const [versions, setVersions] = useState([])
  const [selected, select] = useState(null)
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const { connection, project, send, coauthors } = state
  useEffect(() => {
    dialog.current.showModal()
    if (!owner) return
    let active = true
    connection.timeout(10000).emitWithAck('history', { action: 'list' }).then(data => {
      if (!active) return
      if (data.error) setError(data.error)
      else setVersions(data.versions)
    }).catch(() => { if (active) setError('Could not load history.') })
    return () => { active = false }
  }, [connection, owner])
  async function act(action, item) {
    if (action === 'restore' && !confirm('Restore “' + item.label + '” for everyone? The current project will be saved in history first.')) return
    if (action === 'restore-database' && !confirm('Replace the shared database with this backup? Files will stay unchanged.')) return
    if (action === 'delete' && !confirm('Permanently delete this named checkpoint?')) return
    setError('')
    setNotice('')
    setBusy(true)
    const result = await send('history', { action, version: item?.id, seq: project.seq, label }, setError)
    setBusy(false)
    if (!result) return
    if (result.versions) setVersions(result.versions)
    if (action === 'inspect') select({ item, snapshot: result.snapshot, seq: project.seq })
    if (action === 'create') { setLabel(''); setNotice('Checkpoint saved.'); select(null) }
    if (action === 'delete') { setNotice('Checkpoint deleted.'); select(null) }
    if (action === 'restore' || action === 'restore-database') close()
  }
  const changed = selected && selected.seq !== project.seq
  const blocked = changed || model.dirty || coauthors.length > 0 || model.sessionFile
  return <dialog className={'historyPanel' + (owner ? '' : ' compact')} ref={dialog} onCancel={close} aria-label="Version history">
    <div className="row"><div className="eyebrow">PROJECT · SAVE {project.seq}</div>
      <button title="Close history" onClick={close}><X/></button></div>
    <h2>{owner ? 'Version history' : 'Create a checkpoint'}</h2>
    <p>Checkpoints capture saved files, the database and the archive. Unsent drafts, chat and settings stay separate.</p>
    <form className="checkpointForm" onSubmit={e => { e.preventDefault(); act('create') }}>
      <input aria-label="Checkpoint name" maxLength="64" value={label} placeholder="Name this checkpoint" onChange={e => setLabel(e.target.value)}/>
      <button className="primary" disabled={!label.trim() || busy}><BookmarkPlus/>Save checkpoint</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {owner && <>
      <div className="historyBody">
        <div className="versionList">
          {versions.map(item => <button key={item.id} disabled={busy} aria-pressed={selected?.item.id === item.id}
            onClick={() => act('inspect', item)}>
            <small>{item.kind === 'checkpoint' ? 'CHECKPOINT' : item.kind === 'safety' ? 'SAFETY COPY' : 'AUTO'} · {item.seq}</small>
            <strong>{item.label}</strong><span>{item.author}</span><small>{new Date(item.time).toLocaleString()}</small>
          </button>)}
          {!versions.length && <p>No earlier versions yet.</p>}
        </div>
        {selected ? <Comparison key={selected.item.id} current={project} selected={selected.snapshot}/> :
          <div className="reviewVersion emptyHistory"><RotateCcw/><strong>Compare before restoring</strong>
            <p>Select a saved version to review changes across the project.</p></div>}
      </div>
      <div className="row historyActions">
        {selected?.item.kind === 'checkpoint' && <button title="Delete checkpoint" onClick={() => act('delete', selected.item)} disabled={busy}><Trash2/></button>}
        <p>{changed ? 'Project changed. Select the version again to review it.' :
          blocked ? 'Save local drafts and ask everyone to leave Co-edit before restoring.' :
          'Restoring saves a safety copy. Restore version includes files and data.'}</p>
        {(selected?.snapshot.databaseRef || selected?.snapshot.database) && <button disabled={busy || !!blocked}
          onClick={() => act('restore-database', selected.item)}>Restore database only</button>}
        <button className="primary" disabled={busy || !selected || !!blocked} onClick={() => act('restore', selected.item)}><RotateCcw/>Restore version</button>
      </div>
    </>}
  </dialog>
}
