import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { basicSetup } from '@uiw/react-codemirror'
import { modeFor } from './modes'
import { Compartment, ChangeSet, StateEffect, StateField } from '@codemirror/state'
import { EditorView, Decoration, WidgetType, keymap } from '@codemirror/view'
import { indentWithTab, undo, redo } from '@codemirror/commands'
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab'
import { oneDark } from '@codemirror/theme-one-dark'
import { Check, Play, Undo2, Redo2, Users } from 'lucide-react'
import { Tabs } from './Explorer'
import { editorAccess } from './editorAccess'
import { overlaps } from '../store/merge'
import './SharedEditor.css'

const colors = ['#80c9ff', '#ffb68f', '#d3a8ff', '#75ecc6', '#ff92bc']
function color(id) {
  return colors[parseInt(id.slice(-4), 16) % colors.length]
}
class Caret extends WidgetType {
  constructor(peer) { super(); this.peer = peer }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'peerCaret'
    el.title = this.peer.name
    el.style.color = color(this.peer.clientID)
    const label = document.createElement('span')
    label.dataset.name = this.peer.name.split('@')[0]
    el.appendChild(label)
    return el
  }
}
const showCursors = StateEffect.define()
const cursors = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(showCursors)) return effect.value
    return value.map(tr.changes)
  },
  provide: field => EditorView.decorations.from(field),
})

function mount(parent, session, socket, setPending, setMessage, reviewOffline) {
  const { file, client, clientID, language } = session
  let active = true, online = false, sending = false, paused = false
  let peers = [], requested = true, lastCursor = -1, lastRevision = -1
  let recovering = false, pullFirst = false
  function interrupted() { recovering = pullFirst = true; online = false }
  function review(reason) {
    paused = true
    reviewOffline(file, view.state.doc.toString(), reason)
  }
  function fail(message) {
    paused = true
    setMessage(message)
  }
  const syntax = new Compartment()
  let currentPath = file.path
  const configure = (path, mode) => [mode, editorAccess('Shared code editor for ' + path)]
  const view = new EditorView({
    parent, doc: file.code,
    extensions: [
      basicSetup({ foldGutter: false }), oneDark, keymap.of([indentWithTab]),
      syntax.of(configure(currentPath, language)),
      collab({ startVersion: file.revision, clientID }), cursors,
      EditorView.updateListener.of(update => {
        if (!active || !update.transactions.length) return
        const pending = sendableUpdates(update.state)
        setPending(pending.length ? update.state.doc.toString() : null)
      }),
    ],
  })

  function paint() {
    const revision = getSyncedVersion(view.state)
    const decorations = []
    for (const peer of peers) {
      if (peer.clientID === clientID || peer.revision !== revision || !Number.isInteger(peer.cursor)) continue
      let pos = peer.cursor
      try {
        for (const u of sendableUpdates(view.state)) pos = u.changes.mapPos(pos)
        if (pos >= 0 && pos <= view.state.doc.length)
          decorations.push(Decoration.widget({ widget: new Caret(peer), side: 1 }).range(pos))
      } catch { /* Wait for the next position if a participant is behind. */ }
    }
    view.dispatch({ effects: showCursors.of(Decoration.set(decorations, true)) })
  }

  function receive({ fileId, from, updates }) {
    if (!active || fileId !== file.id || paused) return
    const offset = getSyncedVersion(view.state) - from
    if (offset < 0) { requested = true; return }
    if (offset >= updates.length) return
    try {
      const remaining = updates.slice(offset).map(step =>
        ({ clientID: step.clientID, changes: ChangeSet.fromJSON(step.changes) }))
      if (recovering && sendableUpdates(view.state).length) {
        // An acknowledgement may have been lost. Confirm already committed
        // work first so it isn't mistaken for a competing offline edit.
        const echoed = remaining.findLastIndex(u => u.clientID === clientID) + 1
        if (echoed) view.dispatch(receiveUpdates(view.state, remaining.splice(0, echoed)))
        if (overlaps(sendableUpdates(view.state), remaining))
          return review('You and a teammate changed the same text while disconnected.')
      }
      if (remaining.length) view.dispatch(receiveUpdates(view.state, remaining))
      if (!sendableUpdates(view.state).length) recovering = false
      paint()
    } catch { fail('Cannot merge the latest changes. Keep your edits as a draft.') }
  }

  // A single in-flight batch plus versioned echoes make retries safe after a lost acknowledgement.
  async function flush() {
    if (!active || sending || paused || !online || !socket.connected) return
    const { state } = view
    const version = getSyncedVersion(state)
    const cursor = state.selection.main.head
    const pending = sendableUpdates(state)
    if (recovering && pending.length && !session.mergeReview)
      return review('This host needs an update to merge offline changes safely.')
    if (!requested && !pending.length && lastCursor === cursor && lastRevision === version) return
    const changes = []
    let bytes = 0
    // Read the missed updates before sending offline text. The host also
    // checks the base version on subsequent batches to close the race.
    for (const u of pending.slice(0, pullFirst ? 0 : 64)) {
      const json = u.changes.toJSON()
      bytes += new TextEncoder().encode(JSON.stringify(json)).length
      if (bytes > 480000) break
      changes.push(json)
    }
    if (!pullFirst && pending.length && !changes.length) return fail('Edit too large. Keep a draft and reduce its size.')
    requested = false
    sending = true
    lastCursor = cursor
    lastRevision = version
    try {
      const reply = await socket.timeout(17000).emitWithAck('co-edit',
        { fileId: file.id, client, version, changes, recovering, cursor: changes.length === pending.length ? cursor : null })
      if (!active || !online) return
      if (reply.retry) { requested = true; return }
      if (reply.error) {
        if (reply.review && sendableUpdates(view.state).length)
          return review('The host no longer has the edit history needed to merge automatically.')
        if (/Waiting for the host|No valid reply/.test(reply.error)) { requested = true; return }
        return fail(reply.error)
      }
      pullFirst = false
      receive(reply)
      if (!sendableUpdates(view.state).length) recovering = false
      if (!paused) setMessage('')
    } catch {
      if (active) { requested = true; setMessage('Retrying sync…') }
    } finally { sending = false }
  }
  const timer = setInterval(flush, 180)
  socket.on('co-update', receive)
  socket.on('disconnect', interrupted)
  socket.on('team-reconnecting', interrupted)
  view.focus()
  return {
    view,
    refresh(status, authors, path) {
      if (path !== currentPath) {
        currentPath = path
        view.dispatch({ effects: syntax.reconfigure(configure(path, modeFor(path))) })
      }
      const connected = status === 'Live'
      if (!connected && online) interrupted()
      if (connected && !online) requested = true
      online = connected
      peers = authors
      paint()
    },
    destroy() {
      active = false
      clearInterval(timer)
      socket.off('co-update', receive)
      socket.off('disconnect', interrupted)
      socket.off('team-reconnecting', interrupted)
      if (online && socket.connected)
        socket.timeout(17000).emit('co-edit', { client, exit: true }, () => {})
      view.destroy()
    },
  }
}

export default function SharedEditor({ model, editor }) {
  const { sessionFile, connection, status, setPending, pending, authors, runnable, save, stopEditing, reviewOffline } = model
  const parent = useRef(null)
  const controller = useRef(null)
  const [message, setMessage] = useState('Joining…')
  useLayoutEffect(() => {
    const instance = mount(parent.current, sessionFile, connection, setPending, setMessage, reviewOffline)
    controller.current = instance
    return () => instance.destroy()
  }, [sessionFile, connection, setPending, reviewOffline])
  useImperativeHandle(editor, () => controller.current.view)
  useEffect(() => { controller.current.refresh(status, authors, model.file.path) }, [status, authors, model.file.path])
  const peers = authors.filter(a => a.clientID !== sessionFile.clientID)
  const synced = pending === null && status === 'Live' && !message
  const label = status !== 'Live' ? 'Offline · edits kept in this tab' : message || (synced ? 'Synced' : 'Syncing…')
  return <div className="column" onKeyDownCapture={e => {
    if ((e.metaKey || e.ctrlKey) && ['s', 'Enter'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      if (synced && e.key === 'Enter') save(true)
    }
  }}>
    <Tabs model={model}/>
    <div className="coBar">
      <Users/><strong>Co-editing</strong>
      {!peers.length && <span>Ask a teammate to click Co-edit on this file</span>}
      {peers.map(peer => <span key={peer.clientID} style={{ color: color(peer.clientID) }} title={peer.name}>{peer.name}</span>)}
    </div>
    <div className="code sharedCode" ref={parent}/>
    <footer>
      <span className={synced ? 'coSynced' : ''}>{synced && <Check/>}{label}</span>
      <button title="Undo my edit" onClick={() => undo(editor.current)}><Undo2/></button>
      <button title="Redo my edit" onClick={() => redo(editor.current)}><Redo2/></button>
      <button onClick={stopEditing}>{pending !== null ? 'Keep as draft' : 'Leave co-edit'}</button>
      {runnable && <button disabled={!synced || model.busy} className="primary" onClick={() => save(true)}><Play/> Run</button>}
    </footer>
  </div>
}
