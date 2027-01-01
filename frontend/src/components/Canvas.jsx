import { lazy, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CodeXml, GripHorizontal, Maximize, MessageSquare, Minus, Plus, RotateCcw, Terminal, UserPlus, X } from 'lucide-react'
import { languageName } from '../languages'
import { api } from '../store/api'
import { useWorkspace } from '../store/useStore'
import { Chat, Console, Editor } from './Tile'
import { NewWindow } from './Desktop'
import { useProject } from '../store/useProject'
import { Explorer, ProjectDialog } from './Explorer'
import { PanelLeft, PanelsTopLeft, LayoutGrid } from 'lucide-react'
import { Eye } from 'lucide-react'
import Preview from './Preview'
import DemoDialog from './DemoDialog'
import Help from './Help'
import ToolPanel from './ToolPanel'
import QuickOpen from './QuickOpen'
import Walkthrough from './Walkthrough'
import { ShareTeam } from './Team'
import History from './History'
import DatabaseExplorer from './DatabaseExplorer'
import { WorkspaceDrafts } from './Drafts'
import { useRecovery } from '../store/recovery'
import { GitBranch, History as HistoryIcon } from 'lucide-react'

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

const EditorBoard = lazy(() => import('./Git').then(m => ({ default:m.EditorBoard })))
const SourceControl = lazy(() => import('./Git'))

export default function Canvas({ room, user, leave, settings }) {
  const state = useWorkspace(room)
  const [share, setShare] = useState(false)
  const [code, setCode] = useState('')
  const pending = state.sharing?.guests.filter(g => g.status === 'pending').length
  const name = state.guest?.name || room.name
  const { status, error, setError, people, send } = state
  const [personal, setPersonal] = useState(Boolean(room.invite))
  const [positions, setPositions] = useState(null)
  const layout = personal && positions ? positions : state.layout
  const model = useProject(state, state.guest?.user.id || user.id)
  const recovery = useRecovery(user.id, room._id || state.settings.workspaceId, name, model)
  const [showDrafts, setShowDrafts] = useState(false)
  const [git, setGit] = useState(room.openGit ? 'Changes' : null)
  const databaseButton = useRef(null)
  const helpButton = useRef(null)
  const [focused, setFocused] = useState(false)
  const [history, setHistory] = useState(false)
  const owner = room.tenantId === user.id
  const { file, dirty, save } = model
  const [canvas, setCanvas] = useState(false)
  const [privatePreview, setPrivatePreview] = useState(false)
  const [guided, setGuided] = useState(!!room.guided)
  const [previewed, setPreviewed] = useState(null)
  const [exported, setExported] = useState(null)
  const [guideRun, setGuideRun] = useState(0)
  const [offer, setOffer] = useState(null)
  const available = state.demo?.id && state.demo.seq === state.project?.seq && status === 'Live' ? state.demo : null
  const demo = available && available.approved === state.project ? available : null
  const preview = privatePreview || !!demo
  function closePreview() {
    if (demo || state.demo?.ended) state.leaveDemo()
    setPrivatePreview(false)
    setGuideRun(0)
  }
  function openDemo(id, mine) {
    setFocused(false)
    setOffer(null)
    setCanvas(false)
    setGuideRun(0)
    setPrivatePreview(false)
    if (innerWidth <= 800) setShowTree(false)
    state.approveDemo(id, mine)
  }
  const [jump, setJump] = useState(null)
  const pages = model.entries.filter(f => !f.archive && !f.folder && /\.html$/i.test(f.path))
  const home = pages.find(p => p.path === 'index.html')
  const script = model.entries.find(f => !f.archive && !f.folder && f.path === 'main.js')
  const sample = owner && home && script && (room.guided || home.code.includes('id="events"'))
  const walking = guided && sample && !canvas && !demo
  function editTitle() {
    model.open(script.id)
    setJump({ id: script.id, find: 'Robotics lab', line: 3 })
    if (innerWidth <= 800) setShowTree(false)
  }
  function showSite() {
    setFocused(false)
    setGuideRun(n => n + 1)
    setPrivatePreview(true)
    if (innerWidth <= 800) {
      setShowTree(false)
      requestAnimationFrame(() => document.querySelector('.previewPanel')?.scrollIntoView({ block: 'start' }))
    }
  }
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
    if (room.invite && id && !personal) return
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
    d.position = place(d.id, x, y)
  }
  function place(id, x, y) {
    const clamp = n => Math.max(-5000, Math.min(5000, Math.round(n)))
    const position = { x: clamp(x), y: clamp(y) }
    const update = personal ? setPositions : state.setLayout
    update(old => ({ ...(old || layout), [id]: position }))
    return position
  }
  function nudge(event, id) {
    if (!canvas || (!personal && room.invite)) return
    const delta = { ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0] }[event.key]
    if (!delta) return
    event.preventDefault()
    const { x, y } = layout[id] || defaults[id]
    const step = event.shiftKey ? 50 : 10
    const position = place(id, x + step * delta[0], y + step * delta[1])
    if (!personal) send('tile-moved', { tile: id, ...position })
  }
  function end() {
    const d = drag.current
    drag.current = null
    if (!personal && d?.id && d.position) send('tile-moved', { tile: d.id, ...d.position })
  }
  function zoom(factor, px = innerWidth / 2, py = (innerHeight - 64) / 2) {
    const scale = Math.max(.06, Math.min(2.5, camera.scale * factor))
    setView({ scale, x: px - (px - camera.x) * scale / camera.scale, y: py - (py - camera.y) * scale / camera.scale })
  }
  function reset() {
    drag.current = null
    setView(fit({}))
    if (personal) return setPositions({})
    for (const [tile, { x, y }] of Object.entries(defaults)) send('tile-moved', { tile, x, y })
  }
  function switchView() {
    setFocused(false)
    closePreview()
    if (personal && !positions && file) setPositions(state.layout)
    setCanvas(!canvas)
  }
  function togglePreview() {
    setFocused(false)
    setCanvas(false)
    if (preview) closePreview()
    else setPrivatePreview(true)
    if (innerWidth <= 800) setShowTree(false)
  }
  function jumpTo(place) {
    if (!model.open(place.id)) return
    setCanvas(false)
    if (innerWidth <= 800) setShowTree(false)
    setJump(place)
  }
  function openGit(tab) {
    closePreview()
    setGit(tab)
  }
  const live = status === 'Live'
  const editor = !model.viewer && !model.busy
  const database = state.settings.database && model.databaseAccess?.mode !== 'none'
  const commands = [
    editor && ['New file','Project',()=>model.ask('file'),'create'],
    editor && ['New folder','Project',()=>model.ask('folder'),'create'],
    editor && ['Export project','Project',()=>model.ask('export'),'zip backup download'],
    !canvas && !preview && [focused ? 'Exit focus' : 'Focus editor','View',()=>setFocused(!focused),'distraction free maximize'],
    !canvas && !focused && [showTree ? 'Hide explorer' : 'Show explorer','View',()=>setShowTree(!showTree),'files'],
    (preview || pages.length) && [preview ? 'Close preview' : 'Open website preview','View',togglePreview,'html site'],
    innerWidth > 800 && [canvas ? 'Switch to editor' : 'Switch to canvas','View',switchView,'layout'],
    live && database && !model.busy && ['Database explorer','Data',()=>databaseButton.current?.click(),'sql csv tables sync'],
    live && !model.viewer && state.settings.history && [owner ? 'Version history' : 'Checkpoint','Project',()=>setHistory(true),'restore checkpoint'],
    !model.viewer && !!recovery.items.length && ['Recover drafts','Project',()=>{closePreview();setShowDrafts(true)}],
    live && owner && ['Git changes','Git',()=>openGit('Changes'),'source control commit'],
    live && owner && ['Compare branches','Git',()=>openGit('Branches'),'merge switch'],
    live && owner && ['GitHub pull requests','Git',()=>openGit('Pull requests'),'pr reviews'],
    live && owner && ['GitHub repository','Git',()=>openGit('GitHub'),'push pull fetch'],
    live && !model.viewer && ['Branch board','Team',()=>openGit('Team'),'proposal review'],
    live && owner && ['Share workspace','Team',()=>setShare(true),'internet wifi relay'],
    owner && ['Invite local member','Team',()=>setInvite(true)],
    ['Help and settings','Synvora',()=>helpButton.current?.click(),'preferences shortcuts'],
  ]
  const content = {
    editor: file && <Editor model={model} reportError={setError} jump={jump} showOutput={() => setFocused(false)}/>,
    console: <Console state={state} model={model} run={() => save(true)} />,
    chat: <Chat state={state} python={model.isPython && state.settings.python} sql={model.isSql && state.settings.sql}
      user={state.guest?.user || user}/>,
  }
  return <div style={{ '--code-size': settings.preferences.size }}
    className={'workspace' + (canvas ? '' : ' docked') + (focused ? ' focused' : showTree && !canvas ? ' withTree' : '') + (preview ? ' previewing' : '')}>
    <header>
      <button title="All workspaces" onClick={() => {
        if (!dirty || confirm(recovery.flush() ? 'Leave and keep unsaved edits in local Drafts?' :
          'Local storage failed. Leave and lose unsaved edits?')) leave()
      }}><ArrowLeft/></button>
      {!canvas && !focused && <button title="Toggle explorer" aria-pressed={showTree} onClick={() => setShowTree(!showTree)}><PanelLeft/></button>}
      {file && <QuickOpen model={model} commands={commands} jump={jumpTo}/>}
      {focused && <button className="focusExit" onClick={()=>setFocused(false)}>Exit focus</button>}
      <img width="25" src="/favicon.svg" alt="Synvora"/>
      <strong className="project">{name}</strong>
      {state.guest && <span className="guestRole">{state.guest.role}</span>}
      <span className={'status ' + (status === 'Live' ? 'live' : '')}><i className="dot"/>{status}</span>
      {status === 'Sync paused' && <button className="primary" onClick={state.retrySync}>Retry sync</button>}
      <div className="spacer"/>
      <Help {...settings} trigger={helpButton} action={sample && !demo && !canvas ? () => setGuided(!guided) : null}
        label={guided ? 'Hide walkthrough' : 'Show walkthrough'}/>
      {file && database && <DatabaseExplorer trigger={databaseButton} initialOpen={!!room.openDatabase} model={model} state={state} owner={owner}/>}
      {!!recovery.items.length && !model.viewer && file &&
        <button onClick={() => { closePreview(); setShowDrafts(true) }}>Recover · {recovery.items.length}</button>}
      {!owner && !model.viewer && file && <button disabled={status !== 'Live'} onClick={() => openGit('Changes')}><GitBranch/>Branch board</button>}
      {owner && file && <button disabled={status !== 'Live'} onClick={() => openGit('Changes')} title="Source control"><GitBranch/>Git</button>}
      {file && !model.viewer && state.settings.history && <button disabled={status !== 'Live'} onClick={() => setHistory(true)}>
        <HistoryIcon/>{owner ? 'History' : 'Checkpoint'}</button>}
      {available && !demo && (available.mine ?
        <button onClick={state.leaveDemo}>Stop presenting</button> :
        <button className="followDemo" title={available.presenter + ' is presenting'} onClick={() => setOffer(available)}>Follow demo</button>)}
      {file && (pages.length > 0 || preview) && <button className="previewToggle" aria-pressed={preview}
        title="Run trusted website code on this device" onClick={togglePreview}><Eye/>Preview</button>}
      <button className="viewToggle" onClick={switchView}>{canvas ? <><PanelsTopLeft/> Editor</> : <><LayoutGrid/> Canvas</>}</button>
      <div className="people" title={people.join(', ')}>{people.slice(0, 4).map(p => <span className="avatar" key={p}>{p[0]}</span>)}{people.length} online</div>
      {window.synvoraDesktop && !room.invite && <NewWindow/>}
      {room.tenantId === user.id && <button onClick={() => setInvite(true)}><UserPlus/> Invite</button>}
      {room.tenantId === user.id && <button className={state.sharing ? 'hosting' : ''} disabled={status !== 'Live'}
        onClick={() => setShare(true)}>{pending ? pending + ' waiting' : state.sharing ? 'Sharing' : 'Share'}</button>}
    </header>
    {walking && <Walkthrough model={model} script={script} seq={state.project.seq} previewed={previewed} exported={exported}
      edit={editTitle} preview={showSite} close={() => setGuided(false)} share={() => setShare(true)}/>}
    {recovery.problem && <p className="draftWarning" role="alert">Draft storage unavailable. Save or export before leaving.</p>}
    {showDrafts && <WorkspaceDrafts recovery={recovery} model={model} close={() => setShowDrafts(false)}/>}
    {git && (owner || !model.viewer) && file && live && <ToolPanel name={owner ? 'Git' : 'Branch board'} close={() => setGit(null)}>
      {owner ? <SourceControl initialTab={git} state={state} model={model} close={() => setGit(null)}/>
        : <EditorBoard state={state} close={() => setGit(null)}/>}
    </ToolPanel>}
    {history && <History state={state} model={model} owner={owner} close={() => setHistory(false)}/>}
    {invite && <Invite id={room._id} close={() => setInvite(false)}/>}
    {offer && <DemoDialog offer={offer} state={state} owner={owner} close={() => setOffer(null)} open={openDemo}/>}
    {state.demo?.ended && !error && <div className="toast" role="status">Demo ended. New saves require a fresh demo.
      <button onClick={state.leaveDemo} title="Dismiss"><X/></button></div>}
    {share && <ShareTeam state={state} code={code} setCode={setCode} close={() => setShare(false)}/>}
    {model.dialog && <ProjectDialog model={model} name={name} seq={state.project.seq} exported={setExported}/>}
    <div className="workspaceBody">
    {file && !focused && !canvas && showTree && <Explorer model={model} owner={room.tenantId === user.id}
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
              <div className="handle" onPointerDown={e => start(e, id)} tabIndex={canvas && (personal || !room.invite) ? 0 : undefined}
                title={canvas && (personal || !room.invite) ? 'Drag or use arrow keys to move. Hold Shift for larger steps.' : undefined}
                onKeyDown={e => nudge(e, id)}>
                {box.icon}<strong>{id === 'editor' ? file.path : box.title}</strong>
                <small>{id === 'editor' ? file.missing ? 'Draft' : languageName(file.path) + ' · v' + file.revision : id === 'console' ?
                  model.isSql ? 'SQLite' : model.isPython ? 'Python 3.14' : state.settings.useDocker ? 'Docker · Bash' : 'QuickJS' : ''}</small>
                <div className="spacer"/><GripHorizontal/>
              </div>
              {content[id]}
            </section>
          })}
          {preview && <Preview key={demo ? 'demo-' + demo.id : 'private-' + guideRun} project={state.project} pages={pages}
            active={guideRun ? home?.id : file.id} drafts={model.drafts} savedOnly={!!guideRun}
            manual={settings.preferences.manual} onReady={demo ? undefined : setPreviewed}
            connection={state.connection} close={closePreview} owner={owner} demo={demo}
            present={state.settings.demos && !available && !model.viewer && status === 'Live' ? setOffer : null}
            select={(pageId, narrow) => send('present', { action: 'select', id: demo.id, seq: demo.seq, pageId, narrow })}
            end={() => send('present', { action: 'stop', id: demo.id })}
            jump={(id, line) => { model.open(id); setJump({ id, line }) }}/>}
        </div>}
    </main>
    </div>
    {canvas && <nav aria-label="Canvas controls">
      <button aria-pressed={personal} title={personal ? 'Use the shared layout' : 'Arrange tiles just for this window'}
        onClick={() => {
          drag.current = null
          if (!positions) setPositions(state.layout)
          setPersonal(!personal)
          setView(fit(personal ? state.layout : positions || state.layout))
        }}>{personal ? 'My layout' : room.invite ? 'Shared · view only' : 'Shared layout'}</button>
      <button onClick={() => zoom(.85)} title="Zoom out"><Minus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit canvas">{Math.round(camera.scale * 100)}%</button>
      <button onClick={() => zoom(1.15)} title="Zoom in"><Plus/></button>
      <button onClick={() => setView(fit(layout))} title="Fit all tiles"><Maximize/></button>
      {(personal || !room.invite) && <button onClick={reset} title={personal ? 'Reset my layout' : 'Reset shared layout'}><RotateCcw/></button>}
    </nav>}
  </div>
}
