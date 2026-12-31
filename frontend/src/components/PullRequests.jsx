import { useEffect, useState } from 'react'
import { ArrowLeft, GitPullRequest, RefreshCw, Send } from 'lucide-react'

function NewPull({ data, disabled, publish }) {
  const bases = data.remoteBranches.filter(b => b !== data.branch)
  const [base,setBase] = useState(bases.includes('main') ? 'main' : bases[0])
  if (!data.head || data.remote !== data.head || !bases.length)
    return <p>Fetch GitHub branches and push your current branch. You need a different remote branch as the base.</p>
  return <form className="gitStack prForm" onSubmit={e => {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget))
    publish('create',{ ...form,draft:!!form.draft,base,baseHash:data.remoteTips[base] },
      'Open a pull request from ' + data.branch + ' at ' + data.head.slice(0,8) + ' into ' + base)
  }}>
    <div className="gitActions"><code>{data.branch} →</code>
      <label>Base branch<select value={base} onChange={e => setBase(e.target.value)}>{bases.map(name => <option key={name}>{name}</option>)}</select></label>
    </div>
    <label>Title<input name="title" required maxLength={180} placeholder="Summarize your change"/></label>
    <label>Description<textarea name="description" maxLength={6000} placeholder="What changed and how did you test it?"/></label>
    <label className="gitCheck"><input type="checkbox" name="draft"/>Open as a draft</label>
    <button className="primary" disabled={disabled}><GitPullRequest/>Create pull request</button>
  </form>
}

function TeamNotes({ connection, pr, file }) {
  const [board,setBoard] = useState(null)
  useEffect(() => {
    let active = true
    function update(result) {
      active = false
      setBoard(result.board)
    }
    connection.on('branch-update',update)
    connection.timeout(15000).emitWithAck('branch-board',{action:'read'}).then(result=>{
      if (active) update(result)
    }).catch(()=>{})
    return () => { active=false; connection.off('branch-update',update) }
  },[connection])
  const shared = board?.file
  if (!shared || shared.number !== pr.number || shared.path !== file?.path) return null
  if (shared.tip !== pr.hash || shared.baseHash !== pr.baseHash)
    return <p role="alert">The team board is reviewing an older version of this file.</p>
  return <div className="gitStack teamNotes">
    <h3>Team feedback · {board.reviews.length}</h3>
    <p>Visible to Synvora editors. These notes and decisions stay off GitHub. Manage the board in Team.</p>
    {board.reviews.map((note,i)=><div key={i} className="gitBranch">
      <strong>{note.author}</strong><b>{note.decision}</b><p>{note.message}</p>
    </div>)}
  </div>
}

function Detail({ pr, account, disabled, publish, Patch, share, connection }) {
  const [fileIndex,setFile] = useState(0)
  const [decision,setDecision] = useState('COMMENT')
  const file = pr.files[fileIndex]
  const canWrite = account && pr.state === 'open'
  const partial = pr.total !== pr.files.length || pr.files.some(f=>f.clipped)
  const self = pr.author.toLowerCase() === account.toLowerCase()
  const identity = {number:pr.number, hash:pr.hash, baseHash:pr.baseHash, base:pr.base}
  const ref = '#' + pr.number + ' at ' + pr.hash.slice(0,8)
  return <>
    <div className="gitStack prHeader">
      <h3><b>#{pr.number}</b> {pr.title}</h3>
      <div className="gitActions"><span>@{pr.author} · {pr.draft ? 'Draft' : pr.state}</span>
        <code>{pr.branch} → {pr.base}</code><span>{pr.hash.slice(0,8)}</span></div>
      {pr.description && <details><summary>Description</summary><p>{pr.description}</p></details>}
      {!!pr.reviewers.length && <p>Waiting for {pr.reviewers.map(name=>'@'+name).join(', ')}</p>}
      {partial && <p role="alert">Limited preview · {pr.files.length} of {pr.total} files listed. Check missing or truncated patches on GitHub before deciding.</p>}
    </div>
    <div className="gitSplit prFiles">
      <div className="gitFiles"><div className="gitInline"><strong>Changed files · {pr.total}</strong></div>
        <div className="gitList">{pr.files.map((item,i) => <div key={item.path} className={fileIndex === i ? 'current' : ''}>
          <button onClick={()=>setFile(i)} title={item.path}><span>{item.path}</span><b className="Added">+{item.add}</b><b className="Deleted">−{item.remove}</b></button>
        </div>)}</div>
      </div>
      <div className="gitViewer">
        {file && <div className="gitInline"><strong>{file.before && file.before + ' → '}{file.path}</strong><span>{file.kind}</span>
          {!file.clipped && <button disabled={disabled} onClick={()=>share(identity,file)}>Share patch with team</button>}</div>}
        {file?.patch ? <Patch diff={{lines:file.patch.split('\n')}}/> : <p className="gitBlank">No text patch available. Inspect the file on GitHub.</p>}
      </div>
    </div>
    <div className="gitStack">
      <TeamNotes connection={connection} pr={pr} file={file}/>
      <h3>GitHub reviews · {pr.reviews.length}</h3>
      {pr.reviews.map((review,i) => <div className="gitBranch" key={i}>
        <strong>@{review.author}</strong><b>{review.state.replaceAll('_',' ')}</b>
        {review.hash !== pr.hash && <span>Earlier commit</span>}<p>{review.body || 'No summary'}</p>
      </div>)}
      <p>Showing up to 100 review summaries. Copy the link above to check full comments, CI and branch rules on GitHub.</p>
      {canWrite && <>
        <form className="gitStack prForm" onSubmit={e=>{
          e.preventDefault()
          publish('review',{...identity,event:decision,message:new FormData(e.currentTarget).get('message')},'Publish ' + decision.replaceAll('_',' ').toLowerCase() + ' on ' + ref)
        }}>
          <label>Review decision<select value={decision} onChange={e=>setDecision(e.target.value)}>
            <option value="COMMENT">Comment</option>
            {!self && !partial && <option value="APPROVE">Approve</option>}
            {!self && <option value="REQUEST_CHANGES">Request changes</option>}
          </select></label>
          <label>Review summary<textarea name="message" maxLength={6000} required={decision !== 'APPROVE'} placeholder="Explain your feedback for the author"/></label>
          <button className="primary" disabled={disabled}><Send/>Submit review</button>
        </form>
        <form className="gitActions" onSubmit={e=>{
          e.preventDefault()
          const reviewer = new FormData(e.currentTarget).get('reviewer')
          publish('invite',{...identity,reviewer},'Request a review from @' + reviewer + ' on ' + ref)
        }}>
          <input required maxLength={39} name="reviewer" aria-label="GitHub reviewer" placeholder="GitHub username"/>
          <button disabled={disabled}>Request review</button>
        </form>
        {!pr.draft && !partial && <details><summary>Merge on GitHub</summary>
          <p>This updates {pr.base} remotely. Check required reviews and CI on GitHub first. Your local files stay unchanged.</p>
          <button disabled={disabled} onClick={()=>publish('merge',identity,'Merge ' + ref + ' into ' + pr.base + ' on GitHub')}>Create merge commit on GitHub</button>
        </details>}
      </>}
    </div>
  </>
}

export default function PullRequests({ data, disabled, call, Patch, connection }) {
  const [signed,setSigned] = useState(false)
  const [list,setList] = useState(null)
  const [pr,setPr] = useState(null)
  const [creating,setCreating] = useState(false)
  const [notice,setNotice] = useState('')
  const account = list?.account || ''
  const ask = (op,params) => call('pulls',{op,account,authenticated:signed,...params},'Contacting GitHub…')
  async function load(page) {
    const next = await ask('list',{page})
    if (next) { setList(next); setPr(null); setCreating(false) }
  }
  async function open(number) {
    const result = await ask('detail',{number})
    if (result) { setPr(result); setCreating(false) }
  }
  async function share(identity,file) {
    if (!confirm('Share ' + file.path + ' from pull request #' + identity.number + ' with all current and joining workspace editors, including guests? They can see the patch, deleted lines and commit IDs even without repository access. This replaces the previous team board. Check for secrets first.')) return
    setNotice('')
    const result = await ask('board',{...identity,path:file.path,patch:file.patch,confirm:true})
    if (result) setNotice('Shared ' + file.path + '. Editors can now open Branch board.')
  }
  async function publish(op,params,action) {
    if (!confirm(action + ' in ' + data.repo + ' as @' + account + '? This may notify people or run workflows.')) return
    setNotice('')
    const result = await ask(op,{...params,confirm:true})
    if (!result) return
    setNotice(result.notice)
    setPr(null)
    setCreating(false)
    setList(old=>({...old,items:null}))
    await open(result.number || params.number)
  }
  if (!data.repo) return <div className="gitBlank"><GitPullRequest/><h3>Connect a repository</h3><p>Link a repository in GitHub or clone one from the dashboard to browse pull requests.</p></div>
  const selected = pr || creating
  return <div className="gitPulls">
    <div className="gitActions prNav">
      {selected && <button disabled={disabled} onClick={()=>{setPr(null);setCreating(false);if (!list.items) load(1)}}><ArrowLeft/>All requests</button>}
      <strong>{data.repo}</strong><div className="spacer"/>
      {account && <span>@{account}</span>}
      {!creating && <button disabled={disabled} onClick={()=>pr ? open(pr.number) : load(1)}><RefreshCw/>{list ? 'Reload' : 'Load pull requests'}</button>}
      {!selected && account && <button className="primary" disabled={disabled} onClick={()=>setCreating(true)}>New pull request</button>}
    </div>
    {notice && <p className="gitNotice" role="status">{notice}</p>}
    {creating ? <NewPull {...{data,disabled,publish}}/> : pr ? <>
      <div className="gitActions prLink"><code>https://github.com/{data.repo}/pull/{pr.number}</code>
        <button onClick={async () => {
          try {
            await navigator.clipboard.writeText('https://github.com/' + data.repo + '/pull/' + pr.number)
            setNotice('Pull request link copied.')
          } catch { setNotice('Select the link and copy it manually.') }
        }}>Copy link</button>
      </div>
      <Detail key={pr.number + pr.hash + pr.baseHash} {...{pr,account,disabled,publish,Patch,share,connection}}/>
    </> : <div className="gitStack">
      {data.personal ? <>
        <label className="gitCheck"><input type="checkbox" checked={signed} disabled={disabled} onChange={e=>{
          setSigned(e.target.checked); setList(null); setNotice('')
        }}/>Use GitHub CLI for private repositories, reviews and publishing</label>
        <p>Install GitHub CLI and run <code>gh auth login</code> on this device. Check the account after loading. Never paste a token here.</p>
      </> : <p>Public read-only access. For private requests and publishing, use Continue on this device with GitHub CLI on Windows.</p>}
      {!list ? <div className="gitBlank"><GitPullRequest/><h3>Review changes from GitHub</h3>
        <p>Load open requests and inspect file patches without switching branches or downloading a checkout.</p></div> :
        <>
          <form className="gitActions" onSubmit={e=>{e.preventDefault();open(Number(new FormData(e.currentTarget).get('number')))}}>
            <input aria-label="Pull request number" type="number" min="1" required name="number" placeholder="PR number"/>
            <button disabled={disabled}>Open by number</button>
          </form>
          {list.items?.map(item=><button className="prRow" key={item.number} disabled={disabled} onClick={()=>open(item.number)}>
            <GitPullRequest/><div><strong>{item.title}</strong><span>#{item.number} · @{item.author} · {item.branch} → {item.base}</span></div>
            <b>{item.draft ? 'Draft' : 'Open'}</b>
          </button>)}
          {!list.items?.length && <p>{list.items ? 'No open pull requests on this page.' : 'Reload to see your changes.'}</p>}
          <div className="gitActions">
            {list.page > 1 && <button disabled={disabled} onClick={()=>load(list.page-1)}>Previous</button>}
            {list.items?.length === 20 && <button disabled={disabled} onClick={()=>load(list.page+1)}>Next page</button>}
          </div>
        </>}
    </div>}
  </div>
}
