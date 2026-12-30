import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Database, Pause, Play, RefreshCw, X } from 'lucide-react'
import { api } from '../store/api'
import './SyncCenter.css'

const labels = { live:'Live', waiting:'Waiting', paused:'Paused', idle:'Ready', retrying:'Reconnecting',
  checking:'Checking', review:'Review needed', locked:'Locked', blocked:'Check both copies' }
const attention = link => ['retrying','review','blocked','locked','waiting'].includes(link.state)
const quiet = link => ['paused','idle'].includes(link.state)
const options = [[5,'5 seconds'],[15,'15 seconds'],[60,'1 minute'],[300,'5 minutes'],[900,'15 minutes'],[3600,'1 hour']]
const time = value => new Date(value).toLocaleString(undefined, { dateStyle:'short', timeStyle:'short' })

function LinkRow({ link, run, open, busy }) {
  const { state, table, interval, autoStart, twoWay, pending } = link
  const locked = state === 'locked'
  const editable = !locked && state !== 'blocked'
  const disabled = busy || state === 'checking'
  const start = state === 'idle'
  const configure = patch => run(link, 'configure', { interval, autoStart, ...patch })
  return <article className="syncEntry" aria-label={link.name + ' · ' + (table || 'Locked login')}>
    <div className="syncLine">
      <div className="syncIdentity">
        <small>{link.name} · {link.engine === 'mysql' ? 'MySQL' : 'PostgreSQL'}</small>
        <h3>{locked ? 'Saved login unavailable' : <>{link.source} <span>{twoWay ? '↔' : '→'}</span> {table}</>}</h3>
      </div>
      <strong className={'syncState ' + (attention(link) ? 'attention' : quiet(link) ? 'idle' : '')}>{labels[state] || state}</strong>
    </div>
    {!locked && <p className="syncDetails">
      {twoWay ? 'Two-way' : 'One-way'} · {link.count} rows
      {link.checked && ' · Checked ' + time(link.checked)}
      {link.updated && ' · Last change ' + time(link.updated)}
    </p>}
    {attention(link) && <p className="syncNotice">{locked ? 'Check the host key or open Database to forget the login.' :
      pending ? pending + ' changes awaiting owner review · ' + link.conflicts + ' conflicting rows' :
        link.message || 'Check the source and the project before replacing this link.'}</p>}
    {editable && <div className="syncPreferences">
      <label>Check every
        <select value={interval} disabled={disabled} onChange={event => configure({interval:Number(event.target.value)})}>
          {options.map(([seconds, label]) => <option value={seconds} key={seconds}>{label}</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={autoStart} disabled={disabled}
        onChange={event => configure({autoStart:event.target.checked})}/> Start at sign-in</label>
    </div>}
    <div className="syncLine">
      {editable && !pending && <>
        {quiet(link) ? <button disabled={disabled} onClick={() => run(link,'resume')}><Play/>{start ? 'Start sync' : 'Resume sync'}</button> :
          <><button disabled={disabled} onClick={() => run(link,'refresh')}><RefreshCw/>{state === 'retrying' ? 'Retry now' : 'Sync now'}</button>
            <button disabled={disabled} onClick={() => run(link,'pause')}><Pause/>Pause</button></>}
      </>}
      {!locked && <button className="syncStop" disabled={disabled} onClick={() => run(link,'stop')}>Stop sync</button>}
      <div className="spacer"/>
      <button className={pending ? 'primary' : 'link'} disabled={busy} onClick={() => open(link)}>
        {pending ? 'Open for review' : 'Open database'}<ArrowUpRight/>
      </button>
    </div>
  </article>
}

export default function SyncCenter({ close, onOpen, rooms }) {
  const modal = useRef(null)
  const request = useRef(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const load = useCallback(async () => {
    const ticket = ++request.current
    try {
      const next = await api('sync-center')
      if (ticket === request.current) setData(next)
    } catch {
      if (ticket === request.current) setError('Unable to refresh saved links. Check the host connection.')
    }
  }, [])
  useEffect(() => {
    const dialog = modal.current
    dialog.showModal()
    const first = setTimeout(load, 0)
    const timer = setInterval(() => { if (!document.hidden) load() }, 10000)
    return () => { clearTimeout(first); clearInterval(timer); dialog.close() }
  }, [load])
  async function run(link, action, extra = {}) {
    if (action === 'stop' && !confirm('Stop syncing ' + link.table + ' in ' + link.name +
      '? This removes the saved link. The project copy and saved login remain.')) return
    setBusy(true)
    setError('')
    try {
      await api('sync-center', { action, workspace:link.workspace, linkId:link.linkId, confirm:action === 'stop',
        expectedInterval:link.interval, expectedAutoStart:link.autoStart, ...extra })
    } catch (e) { setError(e.message) }
    await load()
    setBusy(false)
  }
  function open(link) {
    const room = rooms?.find(r => r._id === link.workspace)
    if (!room) return setError('Refresh the workspace list before opening this project.')
    onOpen({ ...room, openDatabase:true })
  }
  const links = data?.links || []
  const groups = { All:links, 'Needs attention':links.filter(attention), 'Paused or ready':links.filter(quiet) }
  const visible = groups[filter].filter(link =>
    [link.name,link.table,link.source,link.engine].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <dialog ref={modal} className="syncCenter" aria-labelledby="syncTitle" onCancel={close}>
    <div className="syncLine">
      <div className="eyebrow"><Database/> BACKGROUND SYNC</div><div className="spacer"/>
      <button aria-label="Refresh saved links" disabled={busy} onClick={() => { setError(''); load() }}><RefreshCw/></button>
      <button aria-label="Close Sync Center" onClick={close}><X/></button>
    </div>
    <h2 id="syncTitle">Sync Center</h2>
    <p>Manage saved tables across your workspaces. Sign-in starts selected links on this host. Paused links stay paused.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading saved links…</p>}
    {data && !links.length && <section className="syncEmpty">
      <Database/><h3>No saved links yet</h3>
      <p>{data.enabled ? 'In a workspace, open Database, save a MySQL or PostgreSQL login, then enable background sync for a table.' :
        'Use Windows desktop with secure storage or ask the server operator to set SYNVORA_SYNC_KEY. Session-only links stay in the workspace.'}</p>
    </section>}
    {!!links.length && <>
      <div className="syncFilters">
        {Object.entries(groups).map(([name, items]) => <button key={name} aria-pressed={filter === name}
          onClick={() => setFilter(name)}>{name} · {items.length}</button>)}
        <input type="search" aria-label="Search saved links" placeholder="Find a workspace or table" value={query}
          onChange={e => setQuery(e.target.value)}/>
      </div>
      {visible.map(link => <LinkRow key={link.linkId || link.workspace + link.engine} link={link} open={open} busy={busy} run={run}/>)}
      {!visible.length && <p role="status">No matching links. Try another filter or search.</p>}
      <p className="syncFoot">Updates every 10 seconds while visible. Source writes always require review in the workspace.</p>
    </>}
  </dialog>
}
