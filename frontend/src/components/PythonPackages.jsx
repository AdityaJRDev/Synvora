import { useEffect, useRef, useState } from 'react'
import { Check, FileText, HardDrive, Package, Plus, Search, X } from 'lucide-react'
import requirements from 'synvora-requirements'
import './PythonPackages.css'

const { catalog, catalogId, requirementsFile, resolveRequirements, changeRequirement } = requirements

function Manager({ model, state, close }) {
  const dialog = useRef(null)
  const picker = useRef(null)
  const [query, search] = useState('')
  const [view, setView] = useState('catalog')
  const [pending, setPending] = useState(false)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { dialog.current.showModal() }, [])
  const file = requirementsFile(model.entries)
  const saved = file?.code ?? ''
  const version = file ? file.id + ':' + file.revision + ':' + file.path : ''
  const text = draft?.text ?? saved
  const result = resolveRequirements(saved)
  const preview = draft ? resolveRequirements(text) : result
  const count = result.packages?.size
  const reason = state.settings.pythonPackages !== catalogId ? 'Update both devices to the same Synvora version to manage dependencies.'
    : model.viewer ? 'Only editors can change project packages.'
    : state.status !== 'Live' ? 'Reconnect to change project packages.'
    : file && model.drafts[file.id] ? 'Save or discard your requirements.txt draft in the editor first.'
    : draft && draft.version !== version ? 'A teammate changed requirements.txt. Copy your edits and reload the saved file.'
    : ''
  const locked = pending || model.busy || !!reason
  const visible = catalog.filter(p => (view !== 'project' || result.packages?.has(p.name)) &&
    [p.name, p.module, p.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  function changeView(next) {
    setView(next)
    search('')
    setError('')
    setNotice('')
  }
  function edit(value) {
    setDraft({ text: value, version: draft?.version ?? version })
    setError('')
    setNotice('')
  }
  async function importFile(event) {
    const input = event.target.files[0]
    event.target.value = ''
    if (!input || locked) return
    if (input.size > 256000) return setError('Choose a requirements file up to 64,000 characters.')
    if (draft && !confirm('Replace your unsaved requirements with this file?')) return
    setPending(true)
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer())
      if (value.length > 64000 || value.includes('\0')) throw Error()
      edit(value)
      setNotice('Review this file before replacing the shared requirements.')
    } catch { setError('Choose a UTF-8 text file up to 64,000 characters.') }
    finally { setPending(false) }
  }
  function dismiss() {
    if (!pending && (!draft || text === saved || confirm('Discard your unsaved requirements changes?'))) close()
  }
  async function save(code, message) {
    if (locked) return
    setPending(true)
    setError('')
    setNotice('')
    try {
      const op = file ? { action: 'save', id: file.id, revision: file.revision }
        : { action: 'create', path: 'requirements.txt', folder: false }
      const response = await state.send('project', { ...op, code, seq: state.project.seq }, setError)
      if (!response) return
      if (response.conflict) return setError('Requirements changed. Review the latest file before trying again.')
      setDraft(null)
      setNotice(message)
    } finally { setPending(false) }
  }
  return <dialog ref={dialog} className="pythonDialog packageManager" aria-label="Python packages"
    onCancel={event => { event.preventDefault(); dismiss() }}>
    <div className="row">
      <div className="eyebrow"><HardDrive/> OFFLINE CACHE</div>
      <button aria-label="Close packages" disabled={pending} onClick={dismiss}><X/></button>
    </div>
    <h2>Python packages</h2>
    <p>Changes update <code>requirements.txt</code> for everyone. The host loads packages on the next run.</p>
    <div className="packageViews" role="group" aria-label="Package views">
      <button aria-pressed={view === 'catalog'} disabled={pending || !!draft} onClick={() => changeView('catalog')}>Catalog ({catalog.length})</button>
      <button aria-pressed={view === 'project'} disabled={pending || !!draft} onClick={() => changeView('project')}>In project ({count ?? '–'})</button>
      <button aria-pressed={view === 'file'} onClick={() => changeView('file')}><FileText/> requirements.txt</button>
    </div>
    {reason && <p className="packageNote">{reason}</p>}
    {(error || preview.error) && <p role="alert">{error || preview.error}</p>}
    {notice && <p role="status"><Check/> {notice}</p>}
    {view === 'file' ? <div className="requirementEdit">
      <p>Use one name or exact version per line. Comments start with #. Only catalog packages are supported.</p>
      <textarea aria-label="Project requirements" spellCheck={false} rows={8} maxLength={64000} readOnly={locked}
        value={text} placeholder={'# Data tools\ntabulate\nsix==1.17.0'} onChange={e => edit(e.target.value)}/>
      <div className="row">
        {draft ? <button disabled={pending} onClick={() => { setDraft(null); setError('') }}>Reload saved file</button> :
          file && <button disabled={pending} onClick={() => { model.open(file.id); close() }}>Open in editor</button>}
        {!model.viewer && <>
          <input type="file" hidden ref={picker} aria-label="Import requirements.txt" accept=".txt" onChange={importFile}/>
          <button disabled={locked} onClick={() => picker.current.click()}>Import file</button>
        </>}
        {!model.viewer && <button className="primary" disabled={locked || text === saved || !!preview.error}
          onClick={() => save(text, 'Saved shared requirements.')}>Save requirements</button>}
      </div>
    </div> : <>
      <div className="packageSearch"><Search/>
        <input type="search" aria-label="Search packages" placeholder="Find a library or import name" value={query} onChange={e => search(e.target.value)}/>
      </div>
      <ul aria-label="Package list">
        {visible.map(item => {
          const direct = result.direct?.has(item.name)
          const included = result.packages?.has(item.name)
          const parents = catalog.filter(p => result.packages?.has(p.name) && p.dependencies.includes(item.name))
          return <li key={item.name}>
            <div>
              <strong>{item.name}</strong> <small>{item.version}</small>
              <div>{item.description}</div>
              <code>import {item.module}</code>
              {item.dependencies.length > 0 && <small>Includes {item.dependencies.join(', ')}</small>}
              {parents.length > 0 && <small>Required by {parents.map(p => p.name).join(', ')}</small>}
            </div>
            {model.viewer || (included && !direct) ? <span>{included && (direct ? 'Installed' : 'Dependency')}</span> :
              <button disabled={locked || !!result.error} className={direct ? 'removePackage' : 'installPackage'}
                aria-label={(direct ? 'Remove ' : 'Install ') + item.name}
                onClick={() => save(changeRequirement(saved, item), direct ?
                  (parents.length ? 'Removed the direct pin. Still required by another package.' : 'Removed ' + item.name + '.') :
                  'Installed ' + item.name + ' from the offline cache.')}>
                {!direct && <Plus/>}{direct ? 'Remove' : 'Install'}
              </button>}
          </li>
        })}
      </ul>
      {!visible.length && <p>{query ? 'No matching packages. Only the bundled libraries are available.' : 'Choose a library in the catalog to get started.'}</p>}
    </>}
  </dialog>
}

export default function PythonPackages({ model, state }) {
  const [open, setOpen] = useState(false)
  return <>
    <button onClick={() => setOpen(true)} disabled={model.busy}><Package/> Packages</button>
    {open && <Manager model={model} state={state} close={() => setOpen(false)}/>}
  </>
}
