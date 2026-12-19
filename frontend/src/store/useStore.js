import { useEffect, useState } from 'react'
import { io } from 'socket.io-client'

export async function api(path, body) {
  const res = await fetch('/api/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status })
  return data
}

function mergeMessages(a, b) {
  return Array.from(new Map([...a, ...b].map(m => [m._id, m])).values()).slice(-100)
    .map(m => m.sender === 'Nexus Agent' ? { ...m, sender: 'Synvora Agent' } : m)
}

export function useWorkspace(workspace) {
  const [sharing, setSharing] = useState(null)
  const [guest, setGuest] = useState(null)
  const [edits, setEdits] = useState({})
  const [connection, setConnection] = useState(null)
  const [status, setStatus] = useState('Connecting')
  const [error, setError] = useState('')
  const [project, setProject] = useState(null)
  const [messages, setMessages] = useState([])
  const [layout, setLayout] = useState({})
  const [people, setPeople] = useState([])
  const [lines, setLines] = useState([])
  const [thinking, setThinking] = useState(false)
  const [settings, setSettings] = useState({})
  function append(line) { setLines(prev => [...prev.slice(-99), line]) }
  function updateProject({ project: next }, local = false) {
    if (!next) throw new Error('Restart the Synvora server to enable project files.')
    setProject(old => {
      if (old && old.seq >= next.seq) return old
      // A skipped revision can contain a peer's changes even on our own save acknowledgement.
      const review = local && old && next.seq === old.seq + 1 ? old.review : next.seq
      return { ...next, review }
    })
  }
  useEffect(() => {
    const auth = workspace.invite ? { invite: workspace.invite, name: workspace.displayName } : { workspace: workspace._id }
    const socket = io({ auth, forceNew: true })
    let epoch = 0
    socket.on('share-state', data => setSharing(data.address ? data : null))
    socket.on('team-waiting', check => setStatus('Waiting for host approval · ' + check))
    function offline(message) {
      epoch++
      setStatus(message)
      setPeople([])
      setEdits({})
      setSharing(null)
      setThinking(false)
    }
    socket.on('team-reconnecting', () => offline('Reconnecting'))
    socket.on('team-ended', reason => { offline('Session ended'); setError(reason) })
    socket.on('live-edit', edit => setEdits(old => {
      const next = { ...old }
      if (edit.fileId) next[edit.peer] = edit
      else delete next[edit.peer]
      return next
    }))
    socket.on(workspace.invite ? 'team-ready' : 'connect', async info => {
      if (workspace.invite) setGuest(info)
      const attempt = ++epoch
      try {
        const snapshot = await socket.timeout(17000).emitWithAck('snapshot', {})
        if (!socket.connected || epoch !== attempt) return
        if (snapshot.error) throw new Error(snapshot.error)
        updateProject(snapshot)
        setMessages(prev => mergeMessages(snapshot.messages, prev.filter(m =>
          m.timestamp > (snapshot.messages.at(-1)?.timestamp || ''))))
        setLayout(snapshot.layout || {})
        setSettings({ useDocker: snapshot.useDocker, model: snapshot.model })
        setConnection(socket)
        setStatus('Live')
        setError('')
      } catch (e) { if (socket.connected && epoch === attempt) setError(e.message + ' Reopen the workspace to try again.') }
    })
    socket.on('disconnect', () => {
      offline(socket.active ? 'Reconnecting' : 'Signed out')
    })
    socket.on('connect_error', e => {
      setStatus(socket.active ? 'Reconnecting' : 'Disconnected')
      setError(e.message)
    })
    socket.on('presence', setPeople)
    socket.on('saved', event => updateProject(event))
    socket.on('thinking', setThinking)
    socket.on('chat-message', m => setMessages(prev => mergeMessages(prev, [m])))
    socket.on('tile-moved', ({ tile, x, y }) => setLayout(prev => ({ ...prev, [tile]: { x, y } })))
    socket.on('command', data => append(data))
    socket.on('output', data => append(data))
    return () => { socket.removeAllListeners(); socket.disconnect() }
  }, [workspace])

  async function send(event, body, report = setError) {
    try {
      if (status !== 'Live' || !connection?.connected) throw new Error('No connection. Reconnect before continuing.')
      const response = await connection.timeout(70000).emitWithAck(event, body)
      if (response.error) throw new Error(response.error)
      if (response.project) updateProject(response, !response.conflict)
      return response
    } catch (e) { report(e.message); return null }
  }
  return { status, error, setError, people, project, connection, messages, layout, setLayout, settings, sharing, guest, edits,
    thinking, lines, clear: () => setLines([]), send }
}
