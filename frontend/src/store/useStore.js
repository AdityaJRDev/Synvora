import { useEffect, useRef, useState } from 'react'
import { ChangeSet, Text } from '@codemirror/state'
import { io } from 'socket.io-client'

function mergeMessages(a, b) {
  return Array.from(new Map([...a, ...b].map(m => [m._id, m])).values()).slice(-100)
    .map(m => m.sender === 'Nexus Agent' ? { ...m, sender: 'Synvora Agent' } : m)
}

export function useWorkspace(workspace) {
  const [demo, setDemo] = useState(null)
  function approveDemo(id, mine) {
    // Keep the exact saved files approved here, even if a later event reuses an ID.
    setDemo(old => old?.id === id && old.seq === project.seq ? { ...old, approved: project, mine } : old)
  }
  function leaveDemo() {
    setDemo(old => old?.ended ? null : old && { ...old, approved: null })
    if (demo?.mine) send('present', { action: 'stop', id: demo.id })
  }
  const [sync, setSync] = useState([])
  const [sharing, setSharing] = useState(null)
  const [guest, setGuest] = useState(null)
  const [edits, setEdits] = useState({})
  const [coauthors, setCoauthors] = useState([])
  const latest = useRef(null)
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
  const retry = useRef(null)
  function append(line) { setLines(prev => [...prev.slice(-99), line]) }
  function updateProject({ project: next }, local = false) {
    if (!next) throw new Error('Restart the Synvora server to enable project files.')
    const old = latest.current
    if (old && old.seq >= next.seq) return
    // A skipped revision can contain a peer's changes even on our own save acknowledgement.
    if (old?.dbAccess && (old.dbAccess.revision !== next.dbAccess?.revision || next.dbAccess?.mode === 'none' || (old.dbAccess.shareResults && !next.dbAccess?.shareResults)))
      setLines(lines => lines.filter(line => !line.persistent))
    const review = local && old && next.seq === old.seq + 1 ? old.review : next.seq
    latest.current = { ...next, review }
    setProject(latest.current)
  }
  useEffect(() => {
    const auth = workspace.invite ? { invite: workspace.invite, name: workspace.displayName } : { workspace: workspace._id }
    const socket = io({ auth, forceNew: true })
    let epoch = 0
    function presentation(data) {
      if (!data || typeof data.id !== 'string' || typeof data.presenter !== 'string' ||
          typeof data.pageId !== 'string' || typeof data.narrow !== 'boolean' || !Number.isSafeInteger(data.seq)) {
        setDemo(old => old?.approved ? { ended: true } : null)
        return
      }
      const { id, seq, presenter, pageId, narrow } = data
      setDemo(old => old?.id === id && old.seq === seq
        ? { ...old, pageId, narrow } : { id, seq, presenter, pageId, narrow })
    }
    socket.on('presentation', presentation)
    socket.on('share-state', data => setSharing(data.address ? data : null))
    socket.on('relay-ended', setError)
    socket.on('team-waiting', check => setStatus('Waiting for host approval · ' + check))
    function offline(message) {
      epoch++
      retry.current = null
      setStatus(message)
      setPeople([])
      setEdits({})
      setCoauthors([])
      setSharing(null)
      setDemo(null)
      setThinking(false)
    }
    socket.on('team-reconnecting', () => offline('Reconnecting'))
    socket.on('co-presence', setCoauthors)
    socket.on('co-update', async ({ fileId, from, updates, seq }) => {
      const project = latest.current
      if (project && project.seq >= seq) return
      const file = project?.entries.find(f => f.id === fileId)
      try {
        if (!file || file.revision !== from || seq !== project.seq + 1) throw Error()
        let doc = Text.of(file.code.replace(/\r\n?/g, '\n').split('\n'))
        for (const step of updates) doc = ChangeSet.fromJSON(step.changes).apply(doc)
        const next = { ...file, revision: from + updates.length, code: doc.toString() }
        // Every shared commit requires review before the local preview can run it.
        updateProject({ project: { ...project, seq, entries: project.entries.map(f => f === file ? next : f) } })
      } catch {
        try { updateProject(await socket.timeout(17000).emitWithAck('snapshot', {})) }
        catch { setError('Could not refresh the shared project. Check the connection.') }
      }
    })
    socket.on('team-ended', reason => { offline('Session ended'); setError(reason) })
    socket.on('live-edit', edit => setEdits(old => {
      const next = { ...old }
      if (edit.fileId) next[edit.peer] = edit
      else delete next[edit.peer]
      return next
    }))
    async function refresh() {
      if (!socket.connected) return
      retry.current = null
      const attempt = ++epoch
      try {
        const snapshot = await socket.timeout(17000).emitWithAck('snapshot', {})
        if (!socket.connected || epoch !== attempt) return
        if (snapshot.error) throw new Error(snapshot.error)
        updateProject(snapshot)
        setMessages(prev => mergeMessages(snapshot.messages, prev.filter(m =>
          m.timestamp > (snapshot.messages.at(-1)?.timestamp || ''))))
        setLayout(snapshot.layout || {})
        presentation(snapshot.presentation)
        setSync(snapshot.sync || [])
        setSettings({ profiles: snapshot.profiles, postgres: snapshot.postgres, mysql: snapshot.mysql, database: snapshot.database, sql: snapshot.sql, python: snapshot.pythonProjects, pythonPackages: snapshot.pythonPackages,
          useDocker: snapshot.useDocker, model: snapshot.model, coedit: snapshot.coedit,
          workspaceId: snapshot.workspaceId, history: snapshot.history, mergeReview: snapshot.mergeReview, demos: snapshot.presentation !== undefined })
        setConnection(socket)
        setStatus('Live')
        setError('')
      } catch (e) {
        if (!socket.connected || epoch !== attempt) return
        retry.current = refresh
        setStatus('Sync paused')
        setError(e.message + ' Check your connection and retry sync.')
      }
    }
    socket.on(workspace.invite ? 'team-ready' : 'connect', info => {
      if (workspace.invite) setGuest(info)
      refresh()
    })
    socket.on('database-profiles', profiles => setSettings(old => ({ ...old, profiles })))
    socket.on('database-sync-status', item => setSync(old => {
      const current = old.filter(link => link.linkId !== item.linkId && (link.table !== item.table || !['stopped','error'].includes(link.state)))
      if (old.some(link => link.linkId === item.linkId)) return old.map(link => link.linkId === item.linkId ? item : link)
      return [...current.filter(link => !['stopped','error'].includes(link.state)), ...current.filter(link => ['stopped','error'].includes(link.state)).slice(-3), item]
    }))
    socket.on('disconnect', () => {
      setSync(old => old.map(link => ({ ...link, review: null, state: 'stopped', message: link.background ? 'Checking background links on reconnect.' : 'Connection lost. Reconnect to start a new sync.' })))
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
    return () => { epoch++; retry.current = null; socket.removeAllListeners(); socket.disconnect() }
  }, [workspace])

  async function send(event, body, report = setError) {
    try {
      if (status !== 'Live' || !connection?.connected) throw new Error('No connection. Reconnect before continuing.')
      const response = await connection.timeout(event === 'git' ? 150000 : event === 'database' && body.action === 'copy-table' ? 445000 : event === 'database' && body.action === 'import' ? 325000 : 70000).emitWithAck(event, body)
      if (response.error) throw new Error(response.error)
      if (response.project) updateProject(response, !response.conflict && !response.restored)
      return response
    } catch (e) { report(e.message); return null }
  }
  return { status, error, setError, sync, liveLinks: sync.filter(link => !['stopped','error'].includes(link.state)), dismissSync: id => setSync(old => old.filter(link => link.linkId !== id)), people, project, connection, messages, layout, setLayout, settings, sharing, guest, edits,
    retrySync: () => {
      if (!retry.current) return
      setStatus('Syncing')
      setError('')
      retry.current()
    },
    demo, approveDemo, leaveDemo, coauthors, thinking, lines, clear: () => setLines([]), send }
}
