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
    const socket = io({ auth: { workspace }, forceNew: true })
    socket.on('connect', async () => {
      try {
        const snapshot = await socket.timeout(8000).emitWithAck('snapshot', {})
        if (!socket.connected) return
        if (snapshot.error) throw new Error(snapshot.error)
        updateProject(snapshot)
        setMessages(prev => mergeMessages(snapshot.messages, prev.filter(m =>
          m.timestamp > (snapshot.messages.at(-1)?.timestamp || ''))))
        setLayout(snapshot.layout || {})
        setSettings({ useDocker: snapshot.useDocker, model: snapshot.model })
        setConnection(socket)
        setStatus('Live')
        setError('')
      } catch (e) { if (socket.connected) setError(e.message + ' Reload to try again.') }
    })
    socket.on('disconnect', () => {
      setStatus(socket.active ? 'Reconnecting' : 'Signed out')
      setPeople([])
      setThinking(false)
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
  return { status, error, setError, people, project, connection, messages, layout, setLayout, settings,
    thinking, lines, clear: () => setLines([]), send }
}
