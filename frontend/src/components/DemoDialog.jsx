import { useEffect, useRef, useState } from 'react'
import { Presentation, X } from 'lucide-react'

export default function DemoDialog({ offer, state, owner, close, open }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const following = !!offer.id
  const current = following ? state.demo : offer
  const page = state.project.entries.find(f => f.id === current?.pageId)
  const expired = state.status !== 'Live' || state.project.seq !== offer.seq || !page ||
    (following ? current?.id !== offer.id : !!state.demo?.id)
  useEffect(() => { ref.current.showModal() }, [])

  async function join() {
    if (following) return open(offer.id, false)
    setBusy(true)
    const result = await state.send('present', { ...offer, action: 'start' }, setError)
    setBusy(false)
    if (result) open(result.id, true)
  }

  return <dialog className="demoDialog" ref={ref} onCancel={event => busy ? event.preventDefault() : close()}
    aria-label="Team demo">
    <div className="stack">
      <div className="row">
        <h2>{following ? 'Follow this demo?' : 'Present your site'}</h2>
        <button disabled={busy} onClick={close} title="Cancel"><X/></button>
      </div>
      {expired ? <p role="status">This demo or project changed. Close this window and review the latest version.</p> :
        <>
          {following && <p><strong>{offer.presenter}</strong> is presenting.</p>}
          <div className="demoPage"><Presentation/> {page.path} · Saved v{offer.seq}</div>
          <p>{following ? 'The presenter can switch pages and widths until you leave.' :
            'Use the page menu and width buttons to guide teammates who choose to follow.'} Each device runs its own copy of the saved site. Only continue if you trust all its files.</p>
          <p>Drafts, form inputs and console output stay out of the demo. A new save ends it for everyone.</p>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy} onClick={join}>
            {following ? 'Follow saved site' : busy ? 'Starting…' : 'Present saved site'}
          </button>
          {following && owner && <button onClick={async () => {
            if (await state.send('present', { action: 'stop', id: offer.id }, setError)) close()
          }}>End for all</button>}
        </>}
    </div>
  </dialog>
}
