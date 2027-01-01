import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowRight, GitBranch, ChevronRight, CodeXml, Layers, LogOut, MessageSquare, Plus, RefreshCw, Terminal } from 'lucide-react'
import { api } from './store/api'
import { LibraryButton, NewWindow, Welcome } from './components/Desktop'
import { FileUp, Braces, ListChecks, ChartColumn, CalendarDays, FolderOpen } from 'lucide-react'
import { campus } from './campus'
import { JoinTeam } from './components/Team'
import { DashboardDrafts } from './components/Drafts'
import LanguageStart from './components/LanguageStart'
import { extensions, languageName, sourceProject } from './languages'
import Help from './components/Help'
import ToolPanel from './components/ToolPanel'
import WorkspaceList from './components/WorkspaceList'
import './components/Home.css'
import { GraduationCap } from 'lucide-react'

const Clone = lazy(() => import('./components/Git').then(m => ({ default:m.Clone })))
const SyncCenter = lazy(() => import('./components/SyncCenter'))

const templates = [
  { ...campus, icon: <CalendarDays/> },
  { name: 'Blank script', icon: <Braces/>, code: '' },
  { name: 'Quiz scorer', icon: <ListChecks/>, code: [
    '// Try changing the answers and run again.',
    'const answers = ["A", "C", "B", "A"];',
    'const key = ["A", "B", "B", "A"];',
    '',
    'const score = answers.filter((value, i) => value === key[i]).length;',
    'console.log("Score", score, "out of", key.length);',
    'console.log((100 * score / key.length) + "%");',
  ].join('\n') },
  { name: 'Study tracker', icon: <ChartColumn/>, code: [
    '// Hours spent studying this week',
    'const hours = { Mon: 2, Tue: 4, Wed: 1, Thu: 3, Fri: 2 };',
    'let total = 0;',
    'for (const [day, count] of Object.entries(hours)) {',
    '  console.log(day, "█".repeat(count), count);',
    '  total += count;',
    '}',
    'console.log("Total hours", total);',
  ].join('\n') },
]

const Canvas = lazy(() => import('./components/Canvas'))

class WorkspaceBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <main className="loading">
      <Brand/>
      <h2>Workspace could not load</h2>
      <p role="alert">Check the local service and reload. Look in Drafts for any unsaved edits.</p>
      <button className="primary" onClick={() => location.reload()}>Reload workspace</button>
      <button onClick={this.props.leave}>Back to workspaces</button>
    </main>
  }
}

function Brand() {
  return <div className="brand"><img src="/favicon.svg" width="32" alt="" />Synvora</div>
}

function Illustration() {
  return <div className="diagram" aria-hidden="true">
    <svg viewBox="0 0 480 320" fill="none">
      <defs>
        <linearGradient id="plane" x2="0.7" y2="1">
          <stop stopColor="#353c40"/><stop offset="1" stopColor="#17191f"/>
        </linearGradient>
        <linearGradient id="lime" x2=".75" y2="1">
          <stop stopColor="#e1ffad"/><stop offset="1" stopColor="#9de755"/>
        </linearGradient>
        <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r=".9" fill="#a4b19b"/></pattern>
        <path id="slab" d="M96 96 Q84 90 96 84 L228 18 Q240 12 252 18 L384 84 Q396 90 384 96 L252 162 Q240 168 228 162Z"/>
      </defs>
      <g stroke="#656c72" strokeDasharray="4 6"><path d="M14 142L240 255 466 142M14 206L240 93 466 206M90 92V226M390 92V226M240 166V306"/></g>
      {[130,65,0].map(y => <g key={y} transform={'translate(0 '+y+')'}>
        <use href="#slab" y="8" fill={y ? '#101216' : '#6ead3f'} stroke={y ? '#737881' : '#c5f895'}/>
        <use href="#slab" fill={y ? 'url(#plane)' : 'url(#lime)'} stroke={y ? '#868b96' : '#efffdc'}/>
        {y > 0 && <use href="#slab" fill="url(#dots)"/>}
      </g>)}
      <path transform="matrix(2.15 1.075 -2.15 1.075 240 52)" fill="#202b17"
        d="M11 2H35L28 9H14L11 12L28 16L35 23L24 34H1L8 27H21L25 23L8 19L1 12Z"/>
    </svg>
    <span className="node n1"><CodeXml/></span><span className="node n2"><Terminal/></span><span className="node n3"><MessageSquare/></span>
  </div>
}

function Auth({ onLogin }) {
  const [welcome, setWelcome] = useState(Boolean(window.synvoraDesktop))
  const [signup, setSignup] = useState(!window.synvoraDesktop)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try { onLogin(await api(signup ? 'register' : 'login', Object.fromEntries(new FormData(e.target)))) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <main className="auth">
    <section className="feature dotted">
      <Brand/>
      <Illustration/>
      <h1>A new space to <span>build together.</span></h1>
    </section>
    <section className="authRight">
      <div className="compactBrand"><Brand/><p>A new space to build together.</p></div>
      {welcome ? <Welcome onLogin={onLogin} accounts={() => setWelcome(false)}/> : <form className="stack login" onSubmit={submit}>
        <div className="eyebrow"><span className="dot"/> LOCAL SERVER</div>
        <div><h2>{signup ? 'Create an account' : 'Welcome back'}</h2>
          <p>{signup ? 'Set up your profile on this Synvora server.' : 'Sign in to open your workspaces.'}</p></div>
        <label>Email address<input name="email" autoComplete="email" type="email" placeholder="you@example.com" required /></label>
        <label>Password<input name="password" minLength="10" maxLength="128" autoComplete={signup ? 'new-password' : 'current-password'} type="password" placeholder="At least 10 characters" required /></label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{signup ? 'Create account' : 'Sign in'} <ArrowRight/></button>
        <p className="center">{signup ? 'Already have an account? ' : 'New to Synvora? '}
          <button type="button" className="link" onClick={() => { setSignup(!signup); setError('') }}>{signup ? 'Sign in' : 'Create account'}</button></p>
        {window.synvoraDesktop && <button type="button" className="link" onClick={() => setWelcome(true)}>Back to device</button>}
      </form>}
    </section>
  </main>
}

function Dashboard({ user, onOpen, logout, settings, notice }) {
  const [cloning, setCloning] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [joining, setJoining] = useState(false)
  const picker = useRef(null)
  const projectPicker = useRef(null)
  const [rooms, setRooms] = useState(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function load() {
    api('workspaces').then(data => { setRooms(data); setError('') }).catch(e => setError(e.message))
  }
  useEffect(load, [])
  const names = new Set(rooms?.map(room => room.name))
  function starterName(base) {
    if (!names.has(base)) return base
    let number = 2
    while (names.has(base + ' (' + number + ')')) number++
    return base + ' (' + number + ')'
  }
  function walkthrough() {
    return create({ ...campus, name: 'My first website' }, true)
  }
  async function create(project, guided = false) {
    setBusy(true)
    try {
      const room = await api('workspaces', { name: project.name, code: project.code, project: project.project })
      onOpen({ ...room, guided })
    }
    catch (e) { setError(e.message); setBusy(false) }
  }
  async function importScript(e, project = false) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      if (project) {
        if (!/\.(synvora|nexus)\.json$/i.test(file.name) || file.size > 3200000) throw new Error('Choose a .synvora.json or legacy .nexus.json project up to 3.2 MB.')
        const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
        if (!data?.project || typeof data.name !== 'string') throw new Error('Invalid Synvora project copy.')
        await create({ name: data.name, project: data.project })
        return
      }
      if (!languageName(file.name) || file.size > 256000) throw new Error('Choose a supported source file up to 64,000 characters.')
      const code = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (code.includes('\0') || code.length > 64000) throw new Error('Use UTF-8 text up to 64,000 characters.')
      await create({ name: file.name.slice(0, 60), project: sourceProject(file.name, code) })
    } catch (err) { setError(err.message); setBusy(false) }
  }
  return <div className="dashboard home">
    <header><Brand/><ChevronRight/><span>Home</span><span className="betaBadge">2.0 RC 1</span><div className="spacer"/><span className="email">{user.email}</span>
      {window.synvoraDesktop && <><NewWindow/><LibraryButton/></>}
      <Help {...settings} action={walkthrough} label="Start website walkthrough" disabled={busy}/>
      <button onClick={logout} title="Sign out"><LogOut/> Sign out</button></header>
    <main>

      {notice && <p role="alert">{notice}</p>}
      <div className="row homeTitle"><h1>Workspaces</h1><div className="spacer"/>
        <DashboardDrafts account={user.id} open={onOpen}/>
        <button className="primary" onClick={() => setJoining(true)}><MessageSquare/> Join team</button></div>
      {choosing && <LanguageStart close={() => setChoosing(false)} busy={busy} error={error}
        create={(title, project) => create({ name: starterName(title + ' project'), project })}/>}
      {cloning && <ToolPanel name="GitHub" close={() => setCloning(false)}><Clone user={user} open={onOpen} close={() => setCloning(false)}/></ToolPanel>}
      {joining && <JoinTeam close={() => setJoining(false)} open={onOpen}/>}
      <div className="homeLaunch">
      <section className="quickCreate">
        <svg className="homeArt" viewBox="0 0 310 175" fill="none" aria-hidden="true">
          {Array.from({length:23},(_,i)=><rect key={i} x={34 + i*5.7} y={18+i*.86} width="123" height="123" rx="23"
            stroke="currentColor" strokeOpacity={.08+i*.024} transform={'rotate('+(38-i*2.7)+' '+(96+i*5.7)+' '+(80+i*.86)+')'}/>)}
        </svg>
        <div className="eyebrow"><Layers/> NEW WORKSPACE</div>
        <h2>Start a project</h2>
      <form className="create" onSubmit={e => { e.preventDefault(); create({ name }) }}>
        <input aria-label="Workspace name" placeholder="Name your workspace" maxLength="60" required value={name} onChange={e => setName(e.target.value)} />
        <button className="primary" disabled={busy || !name.trim()}><Plus/> Create workspace</button>
      </form>
      <div className="starters" role="group" aria-label="Start a new workspace">
        <input hidden type="file" accept={extensions.join(',')} ref={picker} onChange={importScript} aria-label="Import source file"/>
        <input hidden type="file" accept=".synvora.json,.nexus.json" ref={projectPicker} onChange={e => importScript(e, true)} aria-label="Import Synvora project"/>
        <button disabled={busy || !rooms} onClick={() => { setError(''); setChoosing(true) }}><CodeXml/> Start by language</button>
        <button disabled={busy} onClick={() => setCloning(true)}><GitBranch/>Clone from GitHub</button>
        <button disabled={busy} onClick={() => projectPicker.current.click()}><FolderOpen/> Import project</button>
        <button disabled={busy} onClick={() => picker.current.click()}><FileUp/> Import source</button>
      </div>
      </section>
      <section className="exampleGrid" aria-label="Project examples">
        <div className="row"><h3>Examples</h3><span>Opens a new copy</span></div>
        {templates.map(t => <button key={t.name} disabled={busy || !rooms}
          onClick={() => create({ ...t, name: starterName(t.name) })}>
          {t.icon}<span>{names.has(t.name) ? 'New copy · ' + t.name : t.name}</span><ArrowRight/>
        </button>)}
      </section>
      </div>
      {error && <p role="alert">{error}</p>}
      {syncOpen && <ToolPanel name="Sync Center" close={() => setSyncOpen(false)}>
        <SyncCenter rooms={rooms} onOpen={onOpen} close={() => { setSyncOpen(false); load() }}/>
      </ToolPanel>}
      <div className="row workspaceListHeader"><h3>{rooms?.length === 0 ? 'No workspaces yet' : 'All workspaces' + (rooms ? ' · ' + rooms.length : '')}</h3><div className="spacer"/><button onClick={() => setSyncOpen(true)}>Sync Center</button><button onClick={load} title="Refresh workspaces"><RefreshCw/></button></div>
      {rooms?.length === 0 && <section className="firstSite">
        <GraduationCap/>
        <div><div className="eyebrow">GUIDED PROJECT</div><h2>Build your first website</h2>
          <p>Rename an event, see it on the page and export your own copy.</p></div>
        <button className="primary" disabled={busy} onClick={walkthrough}>Start walkthrough <ArrowRight/></button>
      </section>}
      {!!rooms?.length && <WorkspaceList rooms={rooms} user={user} open={onOpen} update={setRooms}/>}
      {!rooms && !error && <p role="status">Loading workspaces…</p>}
    </main>
  </div>
}

export default function App() {
  const [preferences, setPreferences] = useState({ size: '', manual: false })
  const settings = { preferences, setPreferences }
  const [user, setUser] = useState()
  const [room, setRoom] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api('me').then(async profile => {
      const id = location.hash.slice(1)
      if (id) setRoom((await api('workspaces')).find(w => w._id === id))
      setUser(profile)
    }).catch(e => e.status === 401 ? setUser(null) : setError('Cannot reach Synvora. Check the server and reload.'))
  }, [])
  function open(w) {
    history.replaceState(null, '', w?._id ? '#' + w._id : '/')
    setRoom(w)
  }
  async function logout() {
    try { await api('logout', {}) }
    catch (e) { if (e.status !== 401) { setError(e.message); return } }
    setUser(null)
    open(null)
  }
  const loading = <div className="loading"><Brand/>{error ? <><p role="alert">{error}</p>
    <button onClick={() => location.reload()}>Try again</button></> : 'Loading workspace…'}</div>
  if (user === undefined) return loading
  if (!user) return <Auth onLogin={setUser}/>
  if (!room) return <Dashboard user={user} onOpen={open} logout={logout} settings={settings} notice={error}/>
  return <WorkspaceBoundary leave={() => open(null)}>
    <Suspense fallback={loading}><Canvas user={user} room={room} leave={() => open(null)} settings={settings} /></Suspense>
  </WorkspaceBoundary>
}
