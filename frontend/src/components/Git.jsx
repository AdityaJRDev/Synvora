import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, CircleCheck, FileDiff, GitBranch, GitCommitHorizontal, GitMerge, History, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { api } from '../store/api'
import './Git.css'

function Panel({ title, busy, close, children, compact }) {
  const modal = useRef(null)
  useEffect(() => {
    const el = modal.current
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog className={'gitPanel' + (compact ? ' gitCompact' : '')} ref={modal} aria-label={title}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <div className="gitBar"><GitBranch/><h2>{title}</h2><div className="spacer"/>
      {busy && <span role="status" className="gitProgress">{busy}</span>}
      <button aria-label="Close Git" disabled={!!busy} onClick={close}><X/></button>
    </div>
    {children}
  </dialog>
}

export function Clone({ user, open, close }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  async function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy('Cloning…')
    try {
      const room = await api('git/clone', { ...data, authenticated:data.authenticated === 'on' })
      open({ ...room, openGit:true })
    } catch (e) { setError(e.message); setBusy('') }
  }
  return <Panel title="Clone from GitHub" busy={busy} close={close} compact>
    <form className="gitStack" onSubmit={submit}>
      <p>Create a new workspace from a small GitHub repository. Git must be installed on this computer or the Synvora host.</p>
      <label>GitHub repository<input name="repo" required placeholder="owner/repository or GitHub HTTPS URL" maxLength={180} autoComplete="off"/></label>
      <label>New workspace name<input name="name" maxLength={60} placeholder="Use repository name"/></label>
      {user.email === 'This device' ? <label className="gitCheck"><input type="checkbox" name="authenticated"/>Use Git Credential Manager for private repositories</label> :
        <p>Public repositories only. Use the personal desktop session to access private repositories.</p>}
      <p>Choose trusted repositories. Supported text files open in the editor. Other files stay in Git. All workspace members can read imported code.</p>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!!busy}><ArrowDownToLine/>Clone repository</button>
    </form>
  </Panel>
}

function Patch({ diff }) {
  if (!diff) return <p className="gitBlank">Select a file to compare its saved text with the latest commit.</p>
  if (!diff.lines.length) return <p className="gitBlank">Empty file. Only the file entry changed.</p>
  let old = 0, next = 0
  const rows = []
  for (const line of diff.lines) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (hunk) { old = Number(hunk[1]); next = Number(hunk[2]) }
    const kind = line[0] === '+' ? 'plus' : line[0] === '-' ? 'minus' : hunk ? 'hunk' : ''
    const note = hunk || line.startsWith('\\')
    rows.push({ kind, line, a:note || kind === 'plus' ? '' : old++, b:note || kind === 'minus' ? '' : next++ })
  }
  return <div className="gitPatch" tabIndex={0} aria-label="Line differences">
    {diff.clipped && <p role="alert">Preview limited to 2,500 lines. Committing includes the whole file.</p>}
    <div>{rows.map(({ a,b,kind,line },i) => <div className={kind} key={i}>
      <span>{a}</span><span>{b}</span><code>{line}</code>
    </div>)}</div>
  </div>
}

function Changes({ data, disabled, call, run }) {
  const [selected, setSelected] = useState([])
  const [focus, setFocus] = useState(null)
  const [diff, setDiff] = useState(null)
  const [message, setMessage] = useState('')
  const [author, setAuthor] = useState('Synvora user')
  const [email, setEmail] = useState('author@synvora.invalid')
  const candidates = data.rows.filter(row => !row.conflict)
  async function inspect(row) {
    setFocus(row)
    setDiff(null)
    setDiff(await call('diff', { path:row.path }, 'Comparing…'))
  }
  async function commit(e) {
    e.preventDefault()
    if (await run('commit', { message,author,email,paths:selected }, 'Committing…')) {
      setMessage('')
      setSelected([])
      setFocus(null)
      setDiff(null)
    }
  }
  if (!data.rows.length) return <div className="gitBlank"><CircleCheck/><h3>All saved files committed</h3><p>New changes appear here after you save them.</p></div>
  return <div className="gitSplit">
    <div className="gitFiles">
      <div className="gitInline">
        <label className="gitCheck"><input type="checkbox" disabled={disabled || !candidates.length}
          checked={!!candidates.length && selected.length === candidates.length}
          onChange={e => setSelected(e.target.checked ? candidates.map(r => r.path) : [])}/>Select all</label>
        <span>{selected.length} selected</span>
      </div>
      <div className="gitList">{data.rows.map(row => <div key={row.path} className={focus?.path === row.path ? 'current' : ''}>
        <input type="checkbox" disabled={disabled || row.conflict} aria-label={'Include ' + row.path} checked={selected.includes(row.path)}
          onChange={e => setSelected(e.target.checked ? [...selected,row.path] : selected.filter(p => p !== row.path))}/>
        <button onClick={() => inspect(row)} disabled={disabled} title={row.path}>
          <b className={row.kind}>{row.kind[0]}</b><span>{row.path}</span><ChevronRight/>
        </button>
      </div>)}</div>
      <form onSubmit={commit} className="gitStack">
        <p>Review selected files for secrets. Git ignore rules are not applied.</p>
        <label>Commit message<input value={message} maxLength={240} required placeholder="Describe the change" onChange={e => setMessage(e.target.value)}/></label>
        <details><summary>Commit as {author}</summary>
          <label>Author name<input value={author} onChange={e => setAuthor(e.target.value)} maxLength={80}/></label>
          <label>Author email<input type="email" value={email} onChange={e => setEmail(e.target.value)}/></label>
          <p>Both are recorded in Git history and shared when you push.</p>
        </details>
        <button className="primary" disabled={disabled || !selected.length || !message.trim()}><GitCommitHorizontal/>Commit selected</button>
      </form>
    </div>
    <div className="gitViewer">
      <div className="gitInline"><strong>{focus?.path || 'Line differences'}</strong><span>{focus?.kind || 'HEAD → Saved'}</span></div>
      {focus?.conflict && <p role="alert">This path overlaps an unsupported repository file. Rename the workspace file first.</p>}
      <Patch diff={diff}/>
    </div>
  </div>
}

function Branches({ data, disabled, run, dirty }) {
  const [name, setName] = useState('')
  const branches = [...new Set([...data.branches,...data.remoteBranches])]
  const blocked = disabled || !!data.rows.length || dirty
  const change = (action,target) => {
    const label = action === 'switch' ? 'Switch to ' + target : 'Fast-forward ' + data.branch + ' to ' + target
    if (confirm(label + '? This updates the shared workspace files and saves a safety copy in History.'))
      run(action,{ target, confirm:true },'Updating…')
  }
  return <div className="gitStack">
    <form className="gitInline" onSubmit={async e => {
      e.preventDefault()
      if (await run('create',{ target:name.trim() },'Creating…')) setName('')
    }}>
      <input aria-label="New branch name" placeholder="feature/new-page" maxLength={100} value={name} onChange={e => setName(e.target.value)}/>
      <button className="primary" disabled={disabled || !data.head || !name.trim()}><Plus/>Create and switch</button>
    </form>
    <p>{!data.head ? 'Make your first commit to create a branch.' : 'A new branch keeps current edits. Before switching or merging, save and commit changes, leave Co-edit and close other workspace sessions. Merges are fast-forward only.'}</p>
    {branches.map(target => <div key={target} className="gitBranch">
      <GitBranch/><strong>{target}</strong><span>{data.branches.includes(target) ? 'Local' : 'GitHub'}</span><div className="spacer"/>
      {target === data.branch ? <b>Current</b> : <>
        <button disabled={blocked} onClick={() => change('switch',target)}>Switch</button>
        <button disabled={blocked} onClick={() => change('merge',target)}><GitMerge/>Merge</button>
        {data.branches.includes(target) && <button aria-label={'Delete ' + target} disabled={disabled}
          onClick={() => confirm('Delete merged local branch ' + target + '? The GitHub branch stays intact.') &&
            run('delete',{target,confirm:true},'Deleting…')}><Trash2/></button>}
      </>}
    </div>)}
  </div>
}

function Remote({ data, disabled, run, dirty }) {
  const [destination, setDestination] = useState('')
  const [authenticated, setAuth] = useState(false)
  if (!data.repo) return <form className="gitStack" onSubmit={e => {
    e.preventDefault()
    if (confirm('Link this workspace to ' + destination + '? Check the address. A workspace has one GitHub destination.'))
      run('connect',{destination,confirm:true},'Connecting…')
  }}>
    <label>Existing GitHub repository<input placeholder="owner/repository" value={destination} maxLength={180} onChange={e => setDestination(e.target.value)}/></label>
    <p>Use an empty GitHub repository for a new project. To work with an existing codebase, clone it from the dashboard. Linking alone sends no code.</p>
    <button className="primary" disabled={disabled || !destination.trim()}>Link GitHub repository</button>
  </form>
  return <div className="gitStack">
    <div className="gitBranch"><GitBranch/><strong>github.com/{data.repo}</strong><span>{data.branch}</span></div>
    <p>{data.remote ? 'Last known GitHub branch · ' + data.ahead + ' ahead · ' + data.behind + ' behind' : 'Fetch to check for the current branch on GitHub.'}</p>
    {data.personal ? <label className="gitCheck"><input type="checkbox" checked={authenticated} onChange={e => setAuth(e.target.checked)}/>Use Git Credential Manager for private access and push</label> :
      <p>Sign in with Continue on this device in the desktop app to push or access private repositories.</p>}
    <p>Fetch checks GitHub without changing workspace files. Pull applies the last fetched version only when it can fast-forward. Push shares committed history, including author details and files outside the editor.</p>
    <div className="gitActions">
      <button disabled={disabled} onClick={() => run('fetch',{authenticated},'Fetching…')}><RefreshCw/>Fetch</button>
      <button disabled={disabled || dirty || !data.head || !!data.rows.length || !data.behind || !!data.ahead}
        onClick={() => confirm('Update the shared project to fetched commit ' + data.remote.slice(0,8) + '? A safety copy will be saved.') &&
          run('pull',{target:data.branch,remote:data.remote,confirm:true},'Pulling…')}><ArrowDownToLine/>Pull fetched</button>
      {data.personal && <button className="primary" disabled={disabled || !authenticated || !data.head || !!data.behind}
        onClick={() => confirm('Share all committed history through ' + data.head.slice(0,8) + ' with github.com/' + data.repo + ' on ' + data.branch + '? Check for secrets first.') &&
          run('push',{ authenticated,confirm:true },'Pushing…')}><ArrowUpFromLine/>Push branch</button>}
    </div>
    {!!data.ahead && !!data.behind && <p>Branches diverged. Resolve on GitHub or push your work on a new branch.</p>}
  </div>
}

const tabs = [['Changes',FileDiff],['Branches',GitBranch],['Commits',History],['GitHub',ArrowUpFromLine]]

export default function SourceControl({ state, model, close }) {
  const [tab, setTab] = useState('Changes')
  const [busy, setBusy] = useState('Reading…')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [data, setData] = useState(null)
  const [generation, setGeneration] = useState(0)
  async function refresh() {
    setBusy('Reading…')
    setError('')
    const result = await state.send('git',{ action:'status' },setError)
    setData(result)
    setGeneration(n => n + 1)
    setBusy('')
  }
  const initial = useRef(refresh)
  useEffect(() => {
    const timer = setTimeout(() => initial.current(),0)
    return () => clearTimeout(timer)
  },[])
  async function call(action, params, label) {
    setBusy(label)
    setNotice('')
    setError('')
    const result = await state.send('git',{ action, branch:data.branch, head:data.head, repo:data.repo, seq:data.seq, ...params },setError)
    if (!result || action === 'diff') setBusy('')
    return result
  }
  async function run(action, params, label) {
    const result = await call(action,params,label)
    if (result) {
      setNotice(result.notice)
      await refresh()
    }
    return result
  }
  const stale = data?.initialized && data.seq !== state.project?.seq
  const disabled = !!busy || stale || state.status !== 'Live'
  const props = { data, run, call, disabled, dirty:model.dirty }
  return <Panel title="Source control" busy={busy} close={close}>
    <div className="gitInline gitMeta">
      <strong>{data?.branch || 'Local Git'}</strong><span>{data?.head ? data.head.slice(0,8) : data?.initialized ? 'No commits' : 'Workspace files'}</span>
      <div className="spacer"/><button disabled={!!busy} onClick={refresh}><RefreshCw/>Refresh Git</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && !error && <p className="gitNotice" role="status">{notice}</p>}
    {stale && <p role="alert">Workspace changed. Refresh Git to review the latest saved files.</p>}
    {model.dirty && <p role="alert">Unsaved drafts are excluded. Save your work before committing.</p>}
    {data && !data.initialized && <div className="gitBlank">
      <GitBranch/><h3>Track this project with Git</h3>
      <p>Start a local repository for your saved source files. Database contents, drafts and archived files stay out. Install Git on the host first. Git history stays on this device outside library backups.</p>
      <button disabled={disabled} className="primary" onClick={() => run('init',{},'Initializing…')}>Initialize Git</button>
    </div>}
    {data?.initialized && <>
      <div className="gitTabs">{tabs.map(([label,Icon]) => <button key={label} aria-pressed={tab === label}
        disabled={!!busy} onClick={() => setTab(label)}><Icon/>{label}{label === 'Changes' ? ' · ' + data.rows.length : ''}</button>)}</div>
      {!!data.hidden && <p>{data.hidden} unsupported or hidden entries stay in Git outside the editor.</p>}
      {tab === 'Changes' && <Changes key={generation} {...props} disabled={disabled || model.dirty}/>}
      {tab === 'Branches' && <Branches {...props}/>}
      {tab === 'GitHub' && <Remote {...props}/>}
      {tab === 'Commits' && <div className="gitStack">
        {!data.history.length && <p>No commits yet. Select saved files under Changes to get started.</p>}
        {data.history.map(item => <div key={item.hash} className="gitBranch"><GitCommitHorizontal/>
          <code title={item.hash}>{item.hash.slice(0,8)}</code><strong>{item.message}</strong>
          <span>{item.author} · {new Date(item.date * 1000).toLocaleDateString()}</span></div>)}
        {data.history.length === 15 && <p>Showing the latest 15 commits on this branch.</p>}
      </div>}
    </>}
  </Panel>
}
