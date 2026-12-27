import { useEffect, useRef, useState } from 'react'
import { GitMerge, X } from 'lucide-react'
import './MergeReview.css'

function Source({ label, text, other }) {
  const highlight = useRef(null)
  let from = 0, end = 0
  const n = Math.min(text.length, other.length)
  while (from < n && text[from] === other[from]) from++
  while (end + from < n && text.at(-1 - end) === other.at(-1 - end)) end++
  useEffect(() => {
    const mark = highlight.current
    if (mark) mark.parentNode.scrollTop = Math.max(0, mark.offsetTop - 36)
  }, [text, other])
  return <section>
    <h3>{label}</h3>
    <pre tabIndex={0} aria-label={label}>{!text ? '(Empty file)' : <>
      {text.slice(0, from)}
      <mark ref={highlight}>{text.slice(from, text.length - end)}</mark>
      {text.slice(text.length - end)}
    </>}</pre>
  </section>
}

export default function MergeReview({ model }) {
  const { file, draft, closeReview, busy, status, mergeReview, applyMerge } = model
  const dialog = useRef(null)
  const [base, setBase] = useState(file)
  const [result, setResult] = useState(file.code)
  const [error, setError] = useState('')
  const stale = base.revision !== file.revision || base.code !== file.code
  useEffect(() => { dialog.current.showModal() }, [])
  function close() {
    if (busy) return
    if (result !== base.code && result !== draft.code && !confirm('Discard the unsaved merge? Your original draft will stay on this device.')) return
    closeReview()
  }
  function refresh() {
    if (result === base.code) setResult(file.code)
    setBase(file)
    setError('')
  }
  return <dialog ref={dialog} className="mergeReview" aria-labelledby="mergeTitle"
    onCancel={e => { e.preventDefault(); close() }} onKeyDown={e => e.stopPropagation()}>
    <div className="row"><div className="eyebrow"><GitMerge/> {file.path}</div>
      <button aria-label="Close review" disabled={busy} onClick={close}><X/></button></div>
    <h2 id="mergeTitle">Review changes</h2>
    <p>{draft.reason || 'Your draft differs from the shared file.'} Your draft stays private until you save.</p>
    <div className="mergeSources">
      <Source label="Your draft" text={draft.code} other={base.code}/>
      <Source label={'Shared · version ' + base.revision} text={base.code} other={draft.code}/>
    </div>
    <div className="row">
      <label htmlFor="mergeCode">Merged result</label>
      <button disabled={busy} onClick={() => setResult(draft.code)}>Start from draft</button>
      <button disabled={busy} onClick={() => setResult(base.code)}>Start from shared</button>
    </div>
    <textarea id="mergeCode" value={result} disabled={busy} spellCheck={false}
      onChange={e => setResult(e.target.value)}/>
    {stale ? <div role="alert" className="row">The shared file changed. Check the latest version before saving.
      <button disabled={busy} onClick={refresh}>Review latest</button></div> :
      !mergeReview ? <p role="alert">Update the host to save a reviewed merge.</p> :
      status !== 'Live' ? <p role="alert">Reconnect before saving.</p> :
      error ? <p role="alert">{error}</p> :
      <p>Check the entire result. Saving updates this file for everyone.</p>}
    <div className="row">
      <button disabled={busy} onClick={close}>Keep original draft</button>
      <button className="primary" disabled={busy || stale || !mergeReview || status !== 'Live' || result === base.code}
        onClick={() => applyMerge(base, result, setError)}>{busy ? 'Saving…' : 'Save merge'}</button>
    </div>
  </dialog>
}
