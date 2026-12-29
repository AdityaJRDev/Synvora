import { useEffect, useRef, useState } from 'react'
import { Archive, ArchiveRestore, Braces, ChevronDown, ChevronRight, CodeXml, Download, FileCode2,
  FilePlus2, FileText, Folder, FolderOpen, FolderPlus, Hash, Pencil, Search, Trash2, X } from 'lucide-react'
import { extensions } from '../languages'
import './Explorer.css'

const basename = path => path.split('/').at(-1)
const parent = path => path.slice(0, path.lastIndexOf('/') + 1)
const labels = { file: 'New file', folder: 'New folder', move: 'Rename or move', copy: 'Save a copy',
  archive: 'Archive', restore: 'Restore', purge: 'Delete permanently', export: 'Export project' }

function FileIcon({ path }) {
  const ext = path.split('.').at(-1).toLowerCase()
  const Icon = { html: CodeXml, css: Hash, js: Braces, ts: Braces, txt: FileText, md: FileText }[ext] || FileCode2
  return <Icon className={'ext-' + ext}/>
}

export function Tabs({ model }) {
  const { tabs, file, open, close, drafts } = model
  const active = useRef(null)
  useEffect(() => {
    const node = active.current
    if (node) node.parentElement.scrollLeft = node.offsetLeft + node.offsetWidth - node.parentElement.clientWidth
  }, [file.id])
  return <div className="tabs" aria-label="Open files">
    {tabs.map(t => <div className={'tab' + (file.id === t.id ? ' selected' : '')} key={t.id}
      ref={file.id === t.id ? active : null}>
      <button title={t.path} onClick={() => open(t.id)} aria-pressed={file.id === t.id}>
        <FileIcon path={t.path}/><span>{basename(t.path)}</span>{drafts[t.id] && <i className="dot"/>}
      </button>
      {(tabs.length > 1 || t.missing) && <button aria-label={'Close ' + t.path} onClick={() => close(t.id)}><X/></button>}
    </div>)}
  </div>
}

function Action({ action, ask, item, children }) {
  return <button title={labels[action]} aria-label={labels[action] + (item ? ' ' + item.path : '')}
    onClick={() => ask(action, item)}>{children}</button>
}

export function Explorer({ model, owner, onPick }) {
  const { file, drafts, entries, open, ask } = model
  const [collapsed, setCollapsed] = useState({})
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const term = query.trim().toLowerCase()
  const active = entries.filter(e => !e.archive)
  const trash = new Map()
  for (const item of entries) {
    if (item.archive && (!trash.has(item.archive) || trash.get(item.archive).path.length > item.path.length))
      trash.set(item.archive, item)
  }
  function row(item, level = 0) {
    const { path, id, folder } = item
    const closed = collapsed[id]
    return <div key={id}>
      <div className={'treeRow' + (file.id === id ? ' current' : '')} style={{ paddingLeft: 6 + level * 12 }}>
        <button className="fileName" title={path} aria-label={'Open ' + path} aria-expanded={folder ? !closed : undefined}
          onClick={() => {
            if (folder) setCollapsed({ ...collapsed, [id]: !closed })
            else { open(id); onPick() }
          }}>
          {folder ? closed ? <><ChevronRight/><Folder/></> : <><ChevronDown/><FolderOpen/></> : <FileIcon path={path}/>}
          <span>{term ? path : basename(path)}</span>{drafts[id] && <i className="dot"/>}
        </button>
        {!model.viewer && <div className="treeTools">
          {folder && <Action ask={ask} action="file" item={item}><FilePlus2/></Action>}
          <Action ask={ask} action="move" item={item}><Pencil/></Action>
          {!model.guest && <Action ask={ask} action="archive" item={item}><Archive/></Action>}
        </div>}
      </div>
      {folder && !closed && !term && branch(path + '/', level + 1)}
    </div>
  }
  function branch(prefix, level) {
    return active.filter(e => parent(e.path) === prefix)
      .sort((a, b) => Number(b.folder) - Number(a.folder) || a.path.localeCompare(b.path))
      .map(e => row(e, level))
  }
  const results = active.filter(e => e.path.toLowerCase().includes(term)
    || (drafts[e.id]?.code ?? e.code)?.toLowerCase().includes(term))
  return <aside className="explorer" aria-label="Project files">
    <div className="treeHead"><strong>Explorer</strong><div className="spacer"/>
      {!model.viewer && <><Action ask={ask} action="file"><FilePlus2/></Action>
      <Action ask={ask} action="folder"><FolderPlus/></Action>
      <Action ask={ask} action="export"><Download/></Action></>}
    </div>
    <label className="treeSearch"><Search/><input type="search" aria-label="Search project" placeholder="Search files and code"
      value={query} onChange={e => setQuery(e.target.value)}/></label>
    <div className="tree">
      {term ? results.length ? results.map(e => row(e)) : <p>No matching files</p> : branch('', 0)}
    </div>
    {!model.guest && <button className="archiveLink" aria-expanded={archived} onClick={() => setArchived(!archived)}>
      <Archive/> Archive · {trash.size}<div className="spacer"/>{archived ? <ChevronDown/> : <ChevronRight/>}
    </button>}
    {archived && <div className="archived">
      {!trash.size && <p>Archive is empty</p>}
      {[...trash.values()].map(item => <div className="treeRow" key={item.archive}>
        <span title={item.path}>{item.path}</span>
        <Action ask={ask} action="restore" item={item}><ArchiveRestore/></Action>
        {owner && <Action ask={ask} action="purge" item={item}><Trash2/></Action>}
      </div>)}
    </div>}
  </aside>
}

async function exportProject(name, files, format, database) {
  const zip = format === 'zip'
  let data
  if (zip) {
    const { zipSync, strToU8 } = await import('fflate')
    data = zipSync(Object.fromEntries(files.map(f => f.folder
      ? [f.path + '/', new Uint8Array()] : [f.path, strToU8(f.code)])))
  } else {
    data = JSON.stringify({ name, project: { version: 1, database, entries: files.map(({ path, folder, code }) => ({ path, folder, code })) } })
  }
  if (window.synvoraDesktop) {
    const result = await window.synvoraDesktop.exportProject(data, format)
    if (result.error) throw new Error(result.error)
    return result.saved
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type: zip ? 'application/zip' : 'application/json' }))
  link.download = name.replace(/[^\p{L}\p{N}_ -]/gu, '_') + '.' + format
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  return true
}

export function ProjectDialog({ model, name, seq, exported }) {
  const { dialog: { action, item }, busy, commit, dismiss, entries, dirty } = model
  const ref = useRef(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { ref.current.showModal() }, [])
  const input = ['file', 'folder', 'move', 'copy'].includes(action)
  const title = labels[action]
  const files = entries.filter(e => !e.archive)
  async function download(format) {
    setSaving(true)
    try {
      const database = format === 'zip' ? undefined : await model.portable(seq)
      if (await exportProject(name, files, format, database)) {
        if (format === 'zip') exported(seq)
        dismiss()
      }
    }
    catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }
  const initial = action === 'move' ? item.path : action === 'copy' ? 'copy-' + basename(item.path) : item ? item.path + '/' : ''
  return <dialog aria-label={title} ref={ref} onCancel={dismiss}>
    <form className="stack" onSubmit={e => {
      e.preventDefault()
      commit(e.target.elements.path?.value, setError)
    }}>
      <div className="row"><h2>{title}</h2><button type="button" title="Cancel" onClick={dismiss}><X/></button></div>
      {action === 'export' ? <>
        <p>{!model.databaseAccess.copy ? 'Exports contain source files only. Database copies are restricted.' : model.database?.bytes > 262144 ? 'Large database. Use Libraries → Save backup to keep your data. Source ZIP excludes tables.' : model.database ? 'Synvora copies include the saved database. ZIP files contain only source files and folders.' : 'Only saved source files and folders are included.'} Check your code for secrets before sharing. Chat, accounts and archived files stay here.</p>
        <div className="exportList">{files.map(f => <div key={f.id}>{f.path}{f.folder && '/'}</div>)}</div>
        {dirty && <p role="alert">Unsaved edits will be excluded.</p>}
        <button type="button" disabled={saving || (model.databaseAccess.copy && model.database?.bytes > 262144)} className="primary" onClick={() => download('synvora.json')}>Synvora copy (.synvora.json)</button>
        <button type="button" disabled={saving} onClick={() => download('zip')}>Source files (.zip)</button>
        {files.some(f => f.path === 'index.html') && <p>To try your site, extract the ZIP and open index.html in a browser. Only open code you trust.</p>}
      </> : <>
        {input ? <>
          <label>Project path<input name="path" autoFocus required maxLength={180} defaultValue={initial}
            placeholder={action === 'folder' ? 'styles' : 'styles/site.css'}/></label>
          <p>Use / between existing folders. Supported extensions include {extensions.join(', ')}.</p>
        </> : <p>{title} <strong>{item.path}</strong>{item.folder && ' and its contents'}?{' '}
          {action === 'archive' ? 'You can restore it from the archive.' : action === 'purge' && 'This also deletes every saved version and checkpoint containing this item. This cannot be undone.'}</p>}
        <button disabled={busy} className={action === 'purge' ? 'danger' : 'primary'}>{input ? action === 'move' ? 'Apply' : 'Create' : title}</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </form>
  </dialog>
}
