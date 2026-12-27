import { useEffect, useRef, useState } from 'react'
import { Files, FilePlus2, X } from 'lucide-react'

function Review({ files, model, state, close }) {
  const ref = useRef(null)
  const [index, select] = useState(0)
  const [names, setNames] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState({})
  useEffect(() => { ref.current.showModal() }, [])
  const file = files[index]
  const name = names[index] ?? file.path
  const exists = model.entries.some(f => !f.archive && f.path.toLowerCase() === name.toLowerCase())
  async function save() {
    setError('')
    setBusy(true)
    try {
      const reply = await state.send('project', {
        action: 'create', path: name, code: file.code, folder: false, seq: state.project.seq,
      }, setError)
      if (reply?.created) setSaved(prev => ({ ...prev, [index]: name }))
    } finally { setBusy(false) }
  }
  return <dialog ref={ref} className="pythonDialog pythonReview" aria-label="Review Python files"
    onCancel={event => busy ? event.preventDefault() : close()}>
    <div className="row"><div className="eyebrow"><Files/> PYTHON OUTPUT</div>
      <button disabled={busy} aria-label="Close results" onClick={close}><X/></button></div>
    <h2>Review files</h2>
    <p>These files came from a temporary copy. Your saved project is unchanged until you add a new file.</p>
    <div className="pythonChoices" role="group" aria-label="Output files">
      {files.map((item, i) => <button key={item.path} disabled={busy} aria-pressed={i === index}
        onClick={() => { select(i); setError('') }}>{item.path}<small>{item.changed ? 'Changed' : 'New'}</small></button>)}
    </div>
    <pre aria-label="Generated file contents" tabIndex={0}>{file.code || 'Empty file'}</pre>
    {model.viewer ? <p>Only editors can add files to the project.</p> : saved[index] ?
      <p role="status">Added {saved[index]} to the project.</p> : <>
        <label>New project path<input value={name} maxLength={180} disabled={busy}
          onChange={e => { setNames({ ...names, [index]: e.target.value }); setError('') }}/></label>
        {exists && <p>That path already exists. Choose a different name to keep both versions.</p>}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || exists || !name.trim()} onClick={save}>
          <FilePlus2/> Add to project
        </button>
      </>}
  </dialog>
}

export default function PythonResults({ result, model, state }) {
  const [open, setOpen] = useState(null)
  const files = result.files
  return <>
    {result.omitted > 0 && <div className="hint">Some files exceeded the review limits or used unsupported formats.</div>}
    {files?.length > 0 && <button className="reviewOutput" onClick={() => setOpen(result)}>
      <Files/> Review files ({files.length})
    </button>}
    {open === result && <Review files={files} model={model} state={state} close={() => setOpen(null)}/>}
  </>
}
