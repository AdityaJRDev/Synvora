import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CodeXml, GripHorizontal, Maximize, MessageSquare, Minus, Plus, RotateCcw, Terminal, UserPlus, X } from 'lucide-react'
import { api, useWorkspace } from '../store/useStore'
import { Chat, Console, Editor } from './Tile'

const defaults = {
  editor: { x: 0, y: 0, width: 713, height: 382, title: 'main.js', icon: <CodeXml/> },
  console: { x: 0, y: 398, width: 713, height: 242, title: 'Console', icon: <Terminal/> },
  chat: { x: 729, y: 0, width: 355, height: 640, title: 'Team chat', icon: <MessageSquare/> },
}

function fit(layout) {
  const boxes = Object.entries(defaults).map(([id, box]) => ({ ...box, ...layout[id] }))
  const left = Math.min(...boxes.map(b => b.x))
  const top = Math.min(...boxes.map(b => b.y))
  const width = Math.max(...boxes.map(b => b.x + b.width)) - left
  const height = Math.max(...boxes.map(b => b.y + b.height)) - top
  const scale = Math.max(.06, Math.min(1.25, (innerWidth - 56) / width, (innerHeight - 158) / height))
  return { scale, x: (innerWidth - width * scale) / 2 - left * scale,
    y: (innerHeight - 126 - height * scale) / 2 - top * scale }
}

function Invite({ id, close }) {
  const ref = useRef(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { ref.current.showModal() }, [])
  async function add(e) {
    e.preventDefault()
    setError('')
    setNotice('')
    const email = e.target.email.value
    try {
      await api('workspaces/' + id + '/members', { email })
      setNotice(email + ' can now open this workspace. Ask them to refresh their list.')
    } catch (err) { setError(err.message) }
  }
  return <dialog ref={ref} onCancel={close} aria-label="Add member">
    <form className="stack" onSubmit={add}>
      <div className="row"><h2>Add a teammate</h2><button type="button" onClick={close} title="Close"><X/></button></div>
      <p>Use an account registered on this server. Members can edit and run code and read chat history.</p>
      <label>Email address<input name="email" type="email" required /></label>
      {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
      <button className="primary"><UserPlus/> Add member</button>
    </form>
  </dialog>
}

export default function Canvas({ room, user, leave }) {
  const state = useWorkspace(room._id)
  const { status, error, setError, people, layout, setLayout, file, updateFile, send } = state
  const [invite, setInvite] = useState(false)
  const [front, setFront] = useState('editor')
  const [view, setView] = useState(null)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const drag = useRef(null)
  const initial = useRef(null)
  const camera = view || fit(layout)
  const conflict = draft && draft.revision !== file.revision && draft.code !== file.code
  useEffect(() => {
    if (!file || initial.current) return
    initial.current = true
    setView(fit(layout))
  }, [file, layout])
  useEffect(() => {
    function resize() { setView(fit(layout)) }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [layout])
  useEffect(() => {
    if (!draft) return
    function before(e) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [draft])

  async function save(run = false, replace = false) {
    if (busy || (conflict && !replace)) return
    setBusy(true)
    try {
      let current = file
      if (draft && draft.code !== file.code) {
        current = await send('save', { ...draft, revision: replace ? file.revision : draft.revision })
        if (!current) return
        updateFile(current)
        if (current.conflict) return
      }
      setDraft(null)
      if (run) await send('execute', { command: 'run', revision: current.revision })
    } finally { setBusy(false) }
  }

  function start(e, id) {
    if (e.button !== 0 || window.matchMedia('(max-width: 800px)').matches) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id, x: e.clientX, y: e.clientY, start: id ? layout[id] || defaults[id] : camera }
  }
  function move(e) {
    const d = drag.current
    if (!d) return
    const delta = d.id ? camera.scale : 1
    const x = d.start.x + (e.clientX - d.x) / delta
    const y = d.start.y + (e.clientY - d.y) / delta
    if (!d.id) return setView({ x, y, scale: camera.scale })
    const clamp = n => Math.max(-5000, Math.min(5000, Math.round(n)))
    d.position = { x: clamp(x), y: clamp(y) }
    setLayout(old => ({ ...old, [d.id]: d.position }))
  }
  function end() {
    const d = drag.current
    drag.current = null
    if (d?.id && d.position) send('tile-moved', { tile: d.id, ...d.position })
  }
  function zoom(factor, px = innerWidth / 2, py = (innerHeight - 64) / 2) {
    const scale = Math.max(.06, Math.min(2.5, camera.scale * factor))
    setView({ scale, x: px - (px - camera.x) * scale / camera.scale, y: py - (py - camera.y) * scale / camera.scale })
  }
  function reset() {
    setView(fit({}))
    for (const [tile, { x, y }] of Object.entries(defaults)) send('tile-moved', { tile, x, y })
  }
  const content = {
    editor: file && <Editor code={draft?.code ?? file.code} dirty={Boolean(draft)} conflict={conflict} busy={busy}
      onChange={code => setDraft(old => code === file.code ? null : { code, revision: old?.revision ?? file.revision })}
      save={save} discard={() => setDraft(null)} />,
    console: <Console state={state} run={() => save(true)} />,
    chat: <Chat state={state} user={user}/>,
  }
  return <div className="workspace">
    <header>
      <button title="All workspaces" onClick={() => { if (!draft || confirm('Discard your unsaved edits?')) leave() }}><ArrowLeft/></button>
      <img width="25" src="/favicon.svg" alt="Nexus"/>
      <strong className="project">{room.name}</strong>
      <span className={'status ' + (status === 'Live' ? 'live' : '')}><i className="dot"/>{status}</span>
      <div className="spacer"/>
      <div className="people" title={people.join(', ')}>{people.slice(0, 4).map(p => <span className="avatar" key={p}>{p[0]}</span>)}{people.length} online</div>
      {room.tenantId === user.id && <button onClick={() => setInvite(true)}><UserPlus/> Invite</button>}
    </header>
    {invite && <Invite id={room._id} close={() => setInvite(false)}/>}
    {error && <div className="toast" role="alert">{error}<button onClick={() => setError('')} title="Dismiss"><X/></button></div>}
    <main className="surface dotted" onPointerDown={e => start(e)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onWheel={e => { if (!e.target.closest('.tile')) zoom(e.deltaY > 0 ? .9 : 1.1, e.clientX, e.clientY - 64) }}
      style={{ backgroundPosition: camera.x + 'px ' + camera.y + 'px', backgroundSize: 24 * camera.scale + 'px ' + 24 * camera.scale + 'px' }}>
      {!file ? <div className="loading">{status}</div> :
        <div className="plane" style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')' }}>
          {Object.entries(defaults).map(([id, box]) => {
            const { x, y } = layout[id] || box
            return <section key={id} className={'tile ' + id} style={{ left: x, top: y, width: box.width, height: box.height, zIndex: front === id ? 2 : 1 }}
              onPointerDownCapture={() => setFront(id)} onPointerDown={e => e.stopPropagation()}>
              <div className="handle" onPointerDown={e => start(e, id)}>
                {box.icon}<strong>{box.title}</strong>
                <small>{id === 'editor' ? 'JavaScript' : id === 'console' ? state.settings.useDocker ? 'Docker · Bash' : 'QuickJS' : ''}</small>
                <div className="spacer"/><GripHorizontal/>
              </div>
              {content[id]}
            </section>
          })}
        </div>}
    </main>
    <nav aria-label="Canvas controls">
      <button onClick={() => zoom(.85)} title="Zoom out"><Minus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit canvas">{Math.round(camera.scale * 100)}%</button>
      <button onClick={() => zoom(1.15)} title="Zoom in"><Plus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit all tiles"><Maximize/></button>
      <button onClick={reset} title="Reset shared layout"><RotateCcw/></button>
    </nav>
  </div>
}
