import { useEffect, useRef, useState } from 'react'
import { Download, FileClock, Trash2, X } from 'lucide-react'
import { readDrafts, removeDraft } from '../store/recovery'
import { api } from '../store/api'
import './History.css'

function Inbox({ items, close, remove, recover, dashboard }) {
  const ref = useRef(null)
  const [selected, select] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = items.find(item => item.slot === selected) || items[0]
  useEffect(() => { ref.current.showModal() }, [])
  async function saveText() {
    setBusy(true)
    setError('')
    setNotice('')
    // The original path may come from a remote project. Always suggest a plain text file.
    const name = 'Draft-' + draft.path.split('/').at(-1).replace(/[^\p{L}\p{N}_.-]/gu, '_').slice(0, 64) + '.txt'
    try {
      if (window.synvoraDesktop) {
        const result = await window.synvoraDesktop.exportCode(draft.code, name)
        if (result.error) throw new Error(result.error)
        if (result.saved) setNotice('Text copy saved.')
      } else {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob([draft.code], { type: 'text/plain;charset=utf-8' }))
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        setNotice('Download requested. Check your downloads.')
      }
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  async function restore() {
    setBusy(true)
    setNotice('')
    try { await recover(draft); close() }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <dialog className="historyPanel" ref={ref} onCancel={close} aria-label="Local drafts">
    <div className="row"><h2>Local drafts</h2><button onClick={close} title="Close drafts"><X/></button></div>
    <p>Recovery copies on this device. Review before using. The original copy stays here until you delete it.</p>
    {!draft ? <p>No local drafts.</p> : <>
      <div className="historyBody">
        <div className="versionList">
          {items.map(item => <button key={item.slot} aria-pressed={draft.slot === item.slot}
            disabled={busy} onClick={() => { select(item.slot); setError(''); setNotice('') }}>
            <strong>{item.path}</strong><span>{item.name}</span><small>{new Date(item.time).toLocaleString()}</small>
          </button>)}
        </div>
        <div className="reviewVersion"><strong>{draft.path}</strong>
          <pre>{draft.code || '(Empty file)'}</pre>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="row historyActions">
        <button disabled={busy} onClick={() => {
          if (!confirm('Delete this local recovery copy?')) return
          setNotice('')
          setError('')
          try { remove(draft.slot) } catch { setError('Could not delete draft.') }
        }}><Trash2/>Delete draft</button>
        <button disabled={busy} onClick={saveText}><Download/>Save text copy</button>
        <button className="primary" disabled={busy} onClick={restore}>
          {dashboard ? 'Recover as new workspace' : 'Open as private draft'}</button>
      </div>
    </>}
  </dialog>
}

export function WorkspaceDrafts({ recovery, model, close }) {
  return <Inbox items={recovery.items} remove={recovery.remove} close={close} recover={model.recover}/>
}

export function DashboardDrafts({ account, open }) {
  const [show, setShow] = useState(false)
  const [items, setItems] = useState(() => {
    try { return readDrafts(account) } catch { return null }
  })
  if (!items) return <small role="alert">Draft storage unavailable</small>
  async function recover({ code, path }) {
    const file = path.split('/').at(-1)
    const project = { version: 1, entries: [{ folder: false, path: file, code }] }
    open(await api('workspaces', { name: ('Recovered · ' + file).slice(0, 60), project }))
  }
  return <>
    <button onClick={() => {
      try { setItems(readDrafts(account)); setShow(true) } catch { setItems(null) }
    }}><FileClock/>Drafts · {items.length}</button>
    {show && <Inbox dashboard items={items} close={() => setShow(false)} recover={recover} remove={slot => {
      removeDraft(account, slot)
      setItems(old => old.filter(item => item.slot !== slot))
    }}/>}
  </>
}
