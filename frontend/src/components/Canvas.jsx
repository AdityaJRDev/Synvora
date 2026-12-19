import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CodeXml, GripHorizontal, Maximize, MessageSquare, Minus, Plus, RotateCcw, Terminal, UserPlus, X } from 'lucide-react'
import { api, useWorkspace } from '../store/useStore'
import { Chat, Console, Editor } from './Tile'
import { NewWindow } from './Desktop'
import { useProject } from '../store/useProject'
import { Explorer, ProjectDialog } from './Explorer'
import { PanelLeft, PanelsTopLeft, LayoutGrid } from 'lucide-react'
import { Eye } from 'lucide-react'
import Preview from './Preview'
import { ShareTeam } from './Team'

const defaults = {
  editor: { x: 0, y: 0, width: 713, height: 382, title: 'Editor', icon: <CodeXml/> },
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
      <p>Use an account registered on this computer. Members can edit and run code and read chat history. For another computer, use Share instead.</p>
      <label>Email address<input name="email" type="email" required /></label>
      {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
      <button className="primary"><UserPlus/> Add member</button>
    </form>
  </dialog>
}

export default function Canvas({ room, user, leave }) {
  const state = useWorkspace(room)
  const [share, setShare] = useState(false)
  const [code, setCode] = useState('')
  const pending = state.sharing?.guests.filter(g => g.status === 'pending').length
  const name = state.guest?.name || room.name
  const { status, error, setError, people, layout, setLayout, send } = state
  const model = useProject(state, state.guest?.user.id || user.id)
  const { file, dirty, save } = model
  const [canvas, setCanvas] = useState(false)
  const [preview, setPreview] = useState(false)
  const [jump, setJump] = useState(null)
  const pages = model.entries.filter(f => !f.archive && !f.folder && /\.html$/i.test(f.path))
  const [showTree, setShowTree] = useState(() => innerWidth > 800)
  const [invite, setInvite] = useState(false)
  const [front, setFront] = useState('editor')
  const [view, setView] = useState(null)
  const drag = useRef(null)
  const initial = useRef(null)
  const camera = view || fit(layout)
  useEffect(() => {
    if (!file || initial.current) return
    initial.current = true
    setView(fit(layout))
  }, [file, layout])
  useEffect(() => {
    function resize() { setView(fit(layout)) }
    const narrow = window.matchMedia('(max-width: 800px)')
    function switchLayout() {
      if (narrow.matches) {
        setCanvas(false)
        setShowTree(false)
      }
    }
    narrow.addEventListener('change', switchLayout)
    window.addEventListener('resize', resize)
    return () => {
      narrow.removeEventListener('change', switchLayout)
      window.removeEventListener('resize', resize)
    }
  }, [layout])

  function start(e, id) {
    if (room.invite && id) return
    if (!canvas || e.button !== 0 || window.matchMedia('(max-width: 800px)').matches) return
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
    editor: file && <Editor model={model} reportError={setError} jump={jump}/>,
    console: <Console state={state} run={() => save(true)} />,
    chat: <Chat state={state} user={state.guest?.user || user}/>,
  }
  return <div className={'workspace' + (canvas ? '' : ' docked') + (showTree && !canvas ? ' withTree' : '') + (preview ? ' previewing' : '')}>
    <header>
      <button title="All workspaces" onClick={() => { if (!dirty || confirm('Discard unsaved edits in all tabs?')) leave() }}><ArrowLeft/></button>
      {!canvas && <button title="Toggle explorer" aria-pressed={showTree} onClick={() => setShowTree(!showTree)}><PanelLeft/></button>}
      <img width="25" src="/favicon.svg" alt="Synvora"/>
      <strong className="project">{name}</strong>
      {state.guest && <span className="guestRole">{state.guest.role}</span>}
      <span className={'status ' + (status === 'Live' ? 'live' : '')}><i className="dot"/>{status}</span>
      <div className="spacer"/>
      {file && (pages.length > 0 || preview) && <button className="previewToggle" aria-pressed={preview}
        title="Run trusted website code on this device" onClick={() => {
          setCanvas(false)
          setPreview(!preview)
          if (innerWidth <= 800) setShowTree(false)
        }}><Eye/>Preview</button>}
      <button className="viewToggle" onClick={() => { setPreview(false); setCanvas(!canvas) }}>{canvas ? <><PanelsTopLeft/> Editor</> : <><LayoutGrid/> Canvas</>}</button>
      <div className="people" title={people.join(', ')}>{people.slice(0, 4).map(p => <span className="avatar" key={p}>{p[0]}</span>)}{people.length} online</div>
      {window.synvoraDesktop && !room.invite && <NewWindow/>}
      {room.tenantId === user.id && <button onClick={() => setInvite(true)}><UserPlus/> Invite</button>}
      {room.tenantId === user.id && <button className={state.sharing ? 'hosting' : ''} disabled={status !== 'Live'}
        onClick={() => setShare(true)}>{pending ? pending + ' waiting' : state.sharing ? 'Sharing' : 'Share'}</button>}
    </header>
    {invite && <Invite id={room._id} close={() => setInvite(false)}/>}
    {share && <ShareTeam state={state} code={code} setCode={setCode} close={() => setShare(false)}/>}
    {model.dialog && <ProjectDialog model={model} name={name}/>}
    {file && !canvas && showTree && <Explorer model={model} owner={room.tenantId === user.id}
      onPick={() => { if (innerWidth <= 800) setShowTree(false) }}/>}
    {error && <div className="toast" role="alert">{error}<button onClick={() => setError('')} title="Dismiss"><X/></button></div>}
    <main className="surface dotted" onPointerDown={e => start(e)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onWheel={e => { if (canvas && !e.target.closest('.tile')) zoom(e.deltaY > 0 ? .9 : 1.1, e.clientX, e.clientY - 64) }}
      style={{ backgroundPosition: camera.x + 'px ' + camera.y + 'px', backgroundSize: 24 * camera.scale + 'px ' + 24 * camera.scale + 'px' }}>
      {!file ? <div className="loading">{status}
        {status.startsWith('Waiting for host') && <p>Read these six digits to your host to confirm your request.</p>}
        {room.invite && <button onClick={leave}>Back to workspaces</button>}</div> :
        <div className="plane" style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')' }}>
          {Object.entries(defaults).map(([id, box]) => {
            const { x, y } = layout[id] || box
            return <section key={id} className={'tile ' + id} style={{ left: x, top: y, width: box.width, height: box.height, zIndex: front === id ? 2 : 1 }}
              onPointerDownCapture={() => setFront(id)} onPointerDown={e => e.stopPropagation()}>
              <div className="handle" onPointerDown={e => start(e, id)}>
                {box.icon}<strong>{id === 'editor' ? file.path : box.title}</strong>
                <small>{id === 'editor' ? file.missing ? 'Draft' : 'v' + file.revision : id === 'console' ? state.settings.useDocker ? 'Docker · Bash' : 'QuickJS' : ''}</small>
                <div className="spacer"/><GripHorizontal/>
              </div>
              {content[id]}
            </section>
          })}
          {preview && <Preview project={state.project} pages={pages} active={file.id} drafts={model.drafts}
            connection={state.connection} close={() => setPreview(false)}
            jump={(id, line) => { model.open(id); setJump({ id, line }) }}/>}
        </div>}
    </main>
    {canvas && <nav aria-label="Canvas controls">
      <button onClick={() => zoom(.85)} title="Zoom out"><Minus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit canvas">{Math.round(camera.scale * 100)}%</button>
      <button onClick={() => zoom(1.15)} title="Zoom in"><Plus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit all tiles"><Maximize/></button>
      {!room.invite && <button onClick={reset} title="Reset shared layout"><RotateCcw/></button>}
    </nav>}
  </div>
}
