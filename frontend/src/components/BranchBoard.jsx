import { useEffect, useState } from 'react'
import { GitBranch, Users } from 'lucide-react'

function Post({ board, state, feedback }) {
  const [pending,setPending] = useState(false)
  const [error,setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    const body = Object.fromEntries(new FormData(form))
    setError('')
    setPending(true)
    if (await state.send('branch-board',{ ...body,id:board.id,action:feedback ? 'feedback' : 'propose' },setError)) form.reset()
    setPending(false)
  }
  return <form className="gitStack boardForm" onSubmit={submit}>
    {feedback ? <label>Review decision<select name="decision"><option>Comment</option><option>Approve</option><option>Request changes</option></select></label> :
      <label>Branch name<input name="target" required maxLength={100} placeholder="feature/new-page"/></label>}
    <label>{feedback ? 'Review note' : 'Reason for this branch'}<input name="message" required maxLength={600} autoComplete="off"/></label>
    {error && <p role="alert">{error}</p>}
    <button disabled={pending} className="primary">{feedback ? 'Post to team' : 'Propose branch'}</button>
  </form>
}

export default function BranchBoard({ state, data, run, disabled, Patch }) {
  const [snapshot,setSnapshot] = useState(null)
  const [error,setError] = useState('')
  const { connection } = state
  useEffect(() => {
    let revision = 0
    async function read() {
      const version = ++revision
      try {
        const result = await connection.timeout(18000).emitWithAck('branch-board',{action:'read'})
        if (version !== revision) return
        currentId = result.board?.id
        setError(result.error || '')
        setSnapshot(result)
      } catch {
        if (version === revision) setError('Cannot load the board. Check that both devices use Synvora v1.18 or later.')
      }
    }
    // One read per new board. Notes and proposals arrive without resending the patch.
    function update({board}) {
      if (board?.file && board.id !== currentId) { read(); return }
      currentId = board?.id
      revision++
      setError('')
      setSnapshot(old => ({board,patch:old?.board?.id === board?.id ? old?.patch : null}))
    }
    let currentId = null
    connection.on('branch-update',update)
    read()
    return () => { revision++; connection.off('branch-update',update) }
  },[connection])
  if (error) return <p role="alert">{error}</p>
  if (!snapshot) return <p>Checking the team board…</p>
  const { board, patch } = snapshot
  if (!board) return <div className="gitBlank">
    <Users/><h3>No active branch board</h3>
    {data ? <>
      <p>Invite workspace editors to propose branches from the latest commit. To review code, select a file in Branches → Compare → Branch differences and share its diff.</p>
      <button className="primary" disabled={disabled || !data.head} onClick={() => {
        if (confirm('Share the active branch name, commit ID and board activity with all current and joining editors?'))
          run('boardStart',{confirm:true},'Opening board…')
      }}>Start branch board</button>
      {!data.head && <p>Make the first commit to start.</p>}
    </> : <p>The owner can share a branch or a file difference here. You can then suggest a new branch or leave feedback.</p>}
  </div>
  const { id,branch,head,file,proposals,reviews } = board
  function decide(target,decision) {
    const action = decision === 'accept' ? 'Create a local branch from ' + head.slice(0,8) + ' named ' : 'Decline '
    if (confirm(action + target + '?')) run('boardDecide',{id,target,decision,confirm:true},'Updating branch…')
  }
  return <div className="gitStack gitBoard" key={id}>
    <div className="gitBranch"><GitBranch/><strong>{branch}</strong><code>{head.slice(0,8)}</code><b>Live board</b>
      {data && <button disabled={disabled} onClick={() => confirm('End the board and clear all proposals and feedback?') &&
        run('boardStop',{confirm:true,id},'Closing…')}>End board</button>}
    </div>
    <p>Shared with all editors until the last owner leaves, the active commit changes or this board ends. Messages show your workspace identity. Feedback stays in Synvora.</p>
    {file && <>
      <div className="gitViewer"><div className="gitInline"><strong>{file.path}</strong>
        <span>{file.number ? 'Pull request #' + file.number + ' · ' + file.baseHash.slice(0,8) + ' → ' :
          branch + ' → ' + (file.remote ? 'origin/' : '') + file.target + ' · '}{file.tip.slice(0,8)}</span></div><Patch diff={patch}/></div>
      <h3>File review · {reviews.length}</h3>
      {reviews.map((item,i) => <div className="gitBranch" key={i}><span>{item.author}</span><b>{item.decision}</b><div>{item.message}</div></div>)}
      <Post feedback state={state} board={board}/>
    </>}
    <h3>Branch proposals · {proposals.length}</h3>
    <p>Approved branches start at local {branch} · {head.slice(0,8)}. Creating one leaves everyone on {branch}.</p>
    {proposals.map(item => <div key={item.target} className="gitBranch">
      <strong>{item.target}</strong><span>{item.author}</span><div>{item.message}</div>
      {data && item.status === 'Pending' ? <>
        <button disabled={disabled} onClick={() => decide(item.target,'decline')}>Decline</button>
        <button disabled={disabled} onClick={() => decide(item.target,'accept')}>Create branch</button>
      </> : <b>{item.status}</b>}
    </div>)}
    <Post state={state} board={board}/>
  </div>
}
