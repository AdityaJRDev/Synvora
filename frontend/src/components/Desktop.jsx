import { useEffect, useRef, useState } from 'react'
import { Archive, ArrowRight, Check, Download, FolderOpen, Import, Laptop, Library, PanelsTopLeft, UserRound, X } from 'lucide-react'
import { api } from '../store/api'
import './Desktop.css'

const desktop = window.synvoraDesktop

function LibraryDialog({ close }) {
  const modal = useRef(null)
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({})
  useEffect(() => {
    modal.current.showModal()
    desktop.info().then(setInfo).catch(err => setMessage({ error: err.message }))
  }, [])
  async function perform(action, argument) {
    setBusy(true)
    setMessage({})
    try {
      const result = await desktop[action](argument)
      setMessage(result)
      setInfo(await desktop.info())
    } catch (e) { setMessage({ error: e.message }) }
    finally { setBusy(false) }
  }
  return <dialog className="libraryDialog" ref={modal} onCancel={close} aria-label="Local libraries">
    <div className="stack">
      <div className="row"><h2>Local libraries</h2><button title="Close" onClick={close}><X/></button></div>
      <p>Each library holds all local profiles, workspaces and chat. Keep backups private and only import your own Synvora databases.</p>
      <div className="libraryRows">
        {info?.libraries.map(name => <div className="row" key={name}>
          <Archive/><strong>{name}</strong>
          {name === info.current ? <span className="activeLibrary"><Check/> Active</span> :
            <button disabled={busy} onClick={() => perform('switchLibrary', name)}>Open</button>}
        </div>)}
      </div>
      <div className="libraryActions">
        <button className="primary" disabled={busy} onClick={() => perform('backup')}><Download/> Save backup</button>
        <button disabled={busy} onClick={() => perform('importCopy')}><Import/> Import a copy</button>
      </div>
      {message.error && <p role="alert">{message.error}</p>}
      {message.notice && <p role="status">{message.notice}</p>}
      <div className="libraryLocation"><button className="link" disabled={busy} onClick={() => perform('showFolder')}><FolderOpen/> Open data folder</button>
        <p>{info?.root}</p><p>Synvora Desktop {info?.version}</p>
        {info?.checkedFiles > 0 && <p>{info.checkedFiles} application files verified at startup</p>}</div>
    </div>
  </dialog>
}

export function LibraryButton() {
  const [open, setOpen] = useState(false)
  return <><button onClick={() => setOpen(true)}><Library/> Libraries</button>
    {open && <LibraryDialog close={() => setOpen(false)}/>}</>
}

export function NewWindow() {
  return <button title="Open an independent session on this device" onClick={() => desktop.newWindow()}><PanelsTopLeft/> New window</button>
}

export function Welcome({ onLogin, accounts }) {
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { desktop.info().then(setInfo).catch(e => setError(e.message)) }, [])
  async function enter() {
    setBusy(true)
    try { onLogin(await api('personal', {})) }
    catch (e) { setError(e.message); setBusy(false) }
  }
  return <div className="login stack desktopWelcome">
    <div className="eyebrow"><Laptop/> SYNVORA DESKTOP · {info?.version}</div>
    <div><h2>Welcome to Synvora</h2><p>Start coding on this computer. Your projects stay in your local library.</p></div>
    <button className="primary" disabled={busy} onClick={enter}>Continue on this device <ArrowRight/></button>
    <p className="accessNote">No account required. Anyone using this Windows profile can open the device workspace.</p>
    <button className="accountButton" onClick={accounts}><UserRound/> Sign in or create a local account</button>
    {error && <p role="alert">{error}</p>}
    <div className="currentLibrary row"><span>{info?.current}</span><LibraryButton/></div>
  </div>
}
