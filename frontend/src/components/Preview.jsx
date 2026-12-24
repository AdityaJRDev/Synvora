import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Maximize2, Minimize2, Monitor, Play, RefreshCw, Smartphone, Square, X } from 'lucide-react'
import './Preview.css'

function snapshot(project, drafts, page, live, serial) {
  const source = project.entries.filter(f => !f.archive && !f.folder)
  const files = source.map(f => [f.path, (live && drafts[f.id] ? drafts[f.id].code : f.code)])
  return {
    project, drafts, serial, live, entry: page?.path, id: page?.id, files,
    modified: live && source.some(f => drafts[f.id]),
  }
}

function Site({ run, connection, navigate, jump, stop, expanded, setExpanded, onReady }) {
  const frame = useRef(null)
  const output = useRef(null)
  const [logs, setLogs] = useState([])
  const [status, setStatus] = useState('Starting')
  const [failure, setFailure] = useState('')
  const errors = logs.filter(log => log.level === 'error').length
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight
  }, [logs, expanded])

  useEffect(() => {
    let closed = false
    let channel
    let proof
    let deadline = Date.now() + 10000
    let count = 0
    let startupError = false
    const iframe = frame.current
    let loaded = false
    function blocked() {
      stop('Navigation blocked. Use a link to another HTML file in this project.')
    }
    function load() {
      if (loaded) blocked()
      loaded = true
    }
    function policy(event) {
      if (event.effectiveDirective === 'frame-src') blocked()
    }
    function receive(event) {
      if (closed || channel || !proof || event.source !== iframe.contentWindow || event.origin !== 'null' ||
          event.data?.type !== 'synvora-preview' || event.data.proof !== proof || event.ports.length !== 1) return
      channel = event.ports[0]
      deadline = Date.now() + 5000
      channel.onmessage = ({ data }) => {
        if (closed || !data || typeof data !== 'object') return
        if (data.type === 'heartbeat') deadline = Date.now() + 5000
        if (data.type === 'ready') {
          setStatus('Running')
          if (!startupError && !run.modified && run.entry === 'index.html') onReady?.(run.project.seq)
        }
        if (data.type === 'failed') setStatus('Check files')
        if (data.type === 'navigate' && typeof data.path === 'string') navigate(data.path)
        if (data.type !== 'log' || ++count > 101 || typeof data.text !== 'string' ||
            !['warn', 'error', 'info', 'debug', 'log'].includes(data.level)) return
        const item = run.project.entries.find(f => !f.archive && !f.folder && f.path === data.path)
        const line = Number.isInteger(data.line) && data.line > 0 ? data.line : 0
        const log = { level: data.level, text: data.text.slice(0, 2000), item, line }
        setLogs(old => [...old, log])
        if (log.level === 'error') {
          startupError = true
          setExpanded(true)
        }
      }
      channel.postMessage({ entry: run.entry, files: run.files })
    }
    async function launch() {
      try {
        if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.protocol !== 'http:')
          throw new Error('Use the local Synvora app or loopback address for preview.')
        if (!connection?.connected) throw new Error('Reconnect to start a preview.')
        const bytes = new TextEncoder()
        if (run.files.some(([, text]) => text.length > 64000) ||
            run.files.reduce((n, [, text]) => n + bytes.encode(text).length, 0) > 512000)
          throw new Error('Preview supports 64,000 characters per file and 512 KB of text in total.')
        const result = await connection.timeout(8000).emitWithAck('preview-session', {})
        if (closed) return
        if (result.error) throw new Error(result.error)
        if (!/^[a-f0-9]{48}$/.test(result.ticket) || !result.proof) throw new Error('Preview unavailable.')
        proof = result.proof
        const host = location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'
        iframe.src = 'http://' + host + ':' + location.port + '/__synvora_preview/' + result.ticket
      } catch (err) {
        if (!closed) {
          deadline = Infinity
          setFailure(err.message)
        }
      }
    }
    iframe.addEventListener('load', load)
    document.addEventListener('securitypolicyviolation', policy)
    window.addEventListener('message', receive)
    const start = setTimeout(launch, 0)
    const watchdog = setInterval(() => {
      if (document.hidden) deadline = Math.max(deadline, Date.now() + 5000)
      if (Date.now() > deadline) stop('Preview stopped responding. Check your code and restart.')
    }, 500)
    return () => {
      closed = true
      clearTimeout(start)
      clearInterval(watchdog)
      iframe.removeEventListener('load', load)
      document.removeEventListener('securitypolicyviolation', policy)
      window.removeEventListener('message', receive)
      channel?.close()
    }
  }, [run, connection, navigate, stop, setExpanded, onReady])

  return <>
    <div className="previewStage">
      {!failure && <iframe ref={frame} title="Website preview" sandbox="allow-scripts" referrerPolicy="no-referrer"/>}
      {(failure || status === 'Starting') && <p className="previewNotice">{failure || 'Starting preview…'}</p>}
    </div>
    <div className="previewOutput">
      <button className="previewSummary" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? <ChevronDown/> : <ChevronUp/>} Browser console
        <span className={errors ? 'failed' : ''}>{errors ? errors + (errors === 1 ? ' error' : ' errors') : logs.length}</span>
        <span className="spacer"/><small>{failure ? 'Unavailable' : status}</small>
      </button>
      {expanded && <div ref={output} role="log" aria-label="Preview output">
        {!logs.length && 'No messages yet.'}
        {logs.map((log, i) => <div key={i} className={'previewLine ' + log.level}>
          {log.level === 'error' && log.item && <button onClick={() => jump(log.item.id, log.line)}>
            {log.item.path}{log.line ? ':' + log.line : ''}
          </button>}
          {log.text}
        </div>)}
      </div>}
    </div>
  </>
}

export default function Preview({ project, drafts, pages, active, connection, close, jump, demo, present, select, owner, end,
  manual, savedOnly, onReady }) {
  const [local, setRun] = useState(() => demo ? null : snapshot(project, drafts,
    pages.find(f => f.id === active) || pages.find(f => f.path === 'index.html') || pages[0], !savedOnly, 1))
  const [reload, setReload] = useState(0)
  const [hint, setHint] = useState(false)
  const [busy, setBusy] = useState(false)
  const approved = demo?.approved
  const pageId = demo?.pageId
  const run = useMemo(() => {
    if (!approved) return local
    const entry = approved.entries.find(f => !f.folder && !f.archive && f.id === pageId && /\.html$/i.test(f.path))
    return snapshot(approved, {}, entry, false, pageId + ':' + reload)
  }, [approved, pageId, reload, local])
  const [stopped, stop] = useState('')
  const [phone, setPhone] = useState(false)
  const narrow = demo ? demo.narrow : phone
  const locked = busy || (demo && !demo.mine)
  async function choose(entry, width) {
    if (!demo) {
      if (entry !== page) restart(entry)
      setPhone(width)
      return
    }
    setBusy(true)
    await select(entry.id, width)
    setBusy(false)
  }
  const [large, setLarge] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const stale = project.review !== run.project.review
  const page = pages.find(p => p.id === run.id) || pages[0]
  const pending = !demo && (project !== run.project || (run.live && drafts !== run.drafts))
  // Website scripts and links cannot drive another person's preview.
  const explainNavigation = useCallback(() => setHint(true), [])
  // A link can only switch to HTML already included in the approved snapshot.
  const follow = useCallback(path => {
    setRun(old => {
      const item = old.project.entries.find(f => f.path === path && !f.folder && !f.archive && /\.html$/i.test(f.path))
      return item ? { ...old, entry: path, id: item.id, serial: old.serial + 1 } : old
    })
  }, [])
  useEffect(() => {
    if (manual || stale || stopped || !pending || !run.live) return
    const timer = setTimeout(() => setRun(snapshot(project, drafts, page, true, run.serial + 1)), 500)
    return () => clearTimeout(timer)
  }, [manual, stale, stopped, pending, run, project, drafts, page])
  function restart(entry = page, live = run.live) {
    stop('')
    if (demo) return setReload(n => n + 1)
    setRun(snapshot(project, drafts, entry, live, run.serial + 1))
  }
  function goToSource(id, line) {
    if (!project.entries.some(f => f.id === id && !f.archive)) return
    setLarge(false)
    jump(id, line)
  }
  return <section className={'previewPanel' + (large ? ' enlarged' : '') + (narrow ? ' narrow' : '')}
    aria-label="Live website" onPointerDown={e => e.stopPropagation()}>
    <div className="previewTools">
      <select aria-label="Preview page" value={page?.id || ''} disabled={locked || stale || !pages.length}
        onChange={e => choose(pages.find(f => f.id === e.target.value), narrow)}>
        {stale ? <option value={page?.id || ''}>{run.entry}</option> :
          pages.map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
      </select>
      <button title="Fit width" disabled={locked} aria-pressed={!narrow} onClick={() => choose(page, false)}><Monitor/></button>
      <button title="Phone width" disabled={locked} aria-pressed={narrow} onClick={() => choose(page, true)}><Smartphone/></button>
      <span className="spacer"/>
      <button title="Reload preview" disabled={!page || stale} onClick={() => restart()}><RefreshCw/></button>
      {stopped ? <button title="Start preview" disabled={!page || stale} onClick={() => restart()}><Play/></button>
        : <button title="Stop preview" onClick={() => stop('Preview stopped.')}><Square/></button>}
      <button title={large ? 'Restore split view' : 'Expand preview'} onClick={() => setLarge(!large)}>
        {large ? <Minimize2/> : <Maximize2/>}</button>
      <button title="Close preview" onClick={close}><X/></button>
    </div>
    {demo ? <div className="previewInfo demoInfo">
      <strong><i className="dot"/>{demo.mine ? 'Presenting' : 'Following ' + demo.presenter}</strong>
      <span>Saved v{demo.seq}</span>
      <span className="spacer"/>
      {owner && !demo.mine && <button onClick={end}>End for all</button>}
      <button onClick={close}>{demo.mine ? 'Stop presenting' : 'Leave demo'}</button>
    </div> : <div className="previewInfo">
      <button disabled={stale} aria-pressed={run.live} title="Toggle whether to include local drafts"
        onClick={() => restart(page, !run.live)}><i className="dot"/> {run.live ? manual ? 'Manual · drafts' : 'Live edits' : 'Saved only'}</button>
      <span>{run.modified ? 'Draft on ' : 'Saved '}v{run.project.seq}</span>
      {pending && !stale && <span>{run.live && !stopped && !manual ? 'Updating…' : 'Changes pending'}</span>}
      {present && <button className="presentButton" disabled={stale || !page || pending || !!stopped}
        onClick={() => present({ seq: project.seq, pageId: page.id, narrow })}>Present</button>}
    </div>}
    {demo && hint && <div className="reviewNotice" role="status">Only the presenter’s page menu switches pages during a demo.
      <button onClick={() => setHint(false)}>Got it</button></div>}
    {stale && <div className="reviewNotice">New project version · v{project.seq}
      <button disabled={!page} onClick={() => restart()}>Load changes</button>
    </div>}
    {stopped || !run.entry ? <div className="previewNotice"><p>{!run.entry ? 'Add an HTML file to preview your site.' : stopped}</p>
      {page && !stale && <button onClick={() => restart()}><Play/>Restart preview</button>}</div> :
      <Site key={run.serial} run={run} connection={connection} navigate={demo ? explainNavigation : follow} jump={goToSource} stop={stop}
        expanded={expanded} setExpanded={setExpanded} onReady={onReady}/>}
  </section>
}
