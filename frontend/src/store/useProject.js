import { useCallback, useEffect, useRef, useState } from 'react'
import { canRun } from '../languages'
import { mergeStep } from './merge'

export function useProject({ project, send, setError, guest, edits, sharing, connection, status, settings, coauthors }, userId) {
  const viewer = guest?.role === 'viewer'
  const [sessionFile, setSessionFile] = useState(null)
  const [pending, setPending] = useState(null)
  const [broadcastSession, setBroadcastSession] = useState(null)
  const session = guest?.user?.id || sharing?.session
  const broadcast = Boolean(session && broadcastSession === session)
  const setBroadcast = enabled => setBroadcastSession(enabled ? session : null)
  const [selected, select] = useState(null)
  const [opened, setOpened] = useState([])
  const [drafts, setDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [reviewId, setReviewId] = useState(null)
  const entries = project?.entries ?? []
  const files = entries.filter(e => !e.folder && !e.archive)
  const lookup = id => files.find(f => f.id === id) || (drafts[id] && { ...drafts[id], id, missing: true })
    || (sessionFile && sessionFile.file.id === id && { ...sessionFile.file, missing: true })
  const draftIds = Object.keys(drafts).filter(id => drafts[id])
  const tabs = [...new Set([...opened, ...draftIds])].map(lookup).filter(Boolean)
  const file = lookup(selected) || tabs[0] || files[0]
  if (!tabs.length && file) tabs.push(file)
  const draft = drafts[file?.id]
  const dirty = draftIds.length > 0 || pending !== null
  const conflict = draft && (file.missing || draft.recovered || (draft.revision !== file.revision && draft.code !== file.code))
  const [inputs, setInputs] = useState({})
  const [extended, setExtended] = useState(false)
  const [activeRun, setActiveRun] = useState(null)
  const isSql = Boolean(file && /\.sql$/i.test(file.path))
  const isPython = Boolean(file && /\.py$/i.test(file.path))
  const runnable = file && !file.missing && canRun(file.path) && (!isPython || settings.python) && (!isSql || settings.sql)
  const scope = 'synvora.db.' + userId + '.' + settings.workspaceId
  const [local, setLocal] = useState(null)
  function preferences() {
    if (local?.scope === scope) return local
    try { return JSON.parse(localStorage.getItem(scope)) || {} } catch { return {} }
  }
  const prefs = preferences()
  function remember(update) {
    const next = { ...prefs, ...update, scope }
    setLocal(next)
    try { localStorage.setItem(scope, JSON.stringify(next)) }
    catch { setError('Database preferences are only available for this session.') }
  }
  const databaseAccess = project?.dbAccess || { mode: viewer ? 'read' : 'edit', copy: true, shareResults: true }
  const databaseEnabled = settings.database && databaseAccess.mode === 'edit'
  const persistent = !!(databaseEnabled && (isSql || isPython) && (prefs.files?.[file.id] ?? prefs.defaultMode))
  const setPersistent = (enabled, id = file.id) => remember({ files: { ...prefs.files, [id]: enabled } })
  async function portable(seq) {
    if (!databaseAccess.copy) return undefined
    if (!project.databaseRef) return project.database
    const data = await send('database', { action: 'portable' }, () => {})
    if (!data?.database || data.seq !== seq) throw new Error('Database unavailable or project changed. Refresh before exporting.')
    return data.database
  }
  const stdin = isPython ? inputs[file.id] ?? '' : ''
  function setStdin(value) {
    setInputs(previous => ({ ...previous, [file.id]: value }))
  }
  const live = status === 'Live' && Boolean(guest || sharing)
  const streams = Object.values(edits).filter(edit =>
    files.some(f => f.id === edit.fileId && f.revision === edit.revision))
  const liveDraft = broadcast && live && !viewer && !conflict ? draft : null
  const activeId = file?.id
  const authors = coauthors.filter(author => author.fileId === activeId)
  function startEditing(language) {
    if (viewer || draft || busy || !file || file.missing || status !== 'Live') return
    const client = crypto.randomUUID()
    setBroadcast(false)
    setSessionFile({ file, client, clientID: userId + ':' + client, language, mergeReview: settings.mergeReview })
    select(file.id)
  }
  const reviewOffline = useCallback((source, code, reason) => {
    setDrafts(old => ({ ...old, [source.id]: { code, path: source.path, revision: source.revision, recovered: true, reason } }))
    setReviewId(source.id)
    setPending(null)
    setSessionFile(null)
  }, [])
  async function applyMerge(base, result, report) {
    if (viewer || !settings.mergeReview || busy || !draft || file.missing || file.id !== base.id ||
        file.revision !== base.revision || file.code !== base.code) return report('Review the latest file first.')
    setBusy(true)
    try {
      const response = await send('co-edit', { fileId: base.id, client: crypto.randomUUID(), version: base.revision,
        resolution: true, changes: [mergeStep(base.code.replace(/\r\n?/g, '\n'), result)] }, report)
      if (!response) return
      if (response.retry || response.revision !== base.revision + 1)
        return report('Could not confirm the merge. Check the shared file before trying again.')
      discard(base.id)
      setReviewId(null)
    } finally { setBusy(false) }
  }
  function stopEditing() {
    if (pending !== null) {
      setDrafts(old => ({ ...old, [file.id]: { code: pending, path: file.path, revision: file.revision, recovered: true } }))
    }
    setPending(null)
    setSessionFile(null)
  }
  function canSwitch() {
    if (!sessionFile) return true
    if (pending !== null) {
      setError('Wait for sync or keep your edits as a draft before switching files.')
      return false
    }
    setSessionFile(null)
    return true
  }
  const latest = useRef(null)
  useEffect(() => { latest.current = liveDraft }, [liveDraft])
  const streaming = Boolean(liveDraft)
  useEffect(() => {
    if (!streaming || !connection) return
    let sent
    const timer = setInterval(() => {
      const current = latest.current
      if (connection.connected && current && sent !== current) {
        sent = current
        connection.timeout(16000).emit('live-edit',
          { fileId: activeId, code: current.code, revision: current.revision }, () => {})
      }
    }, 200)
    return () => {
      clearInterval(timer)
      if (connection.connected) connection.timeout(16000).emit('live-edit', {}, () => {})
    }
  }, [connection, streaming, activeId])

  useEffect(() => {
    if (!dirty) return
    function before(e) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty])

  function open(id) {
    if (id !== file.id && !canSwitch()) return false
    setOpened([...new Set([...tabs.map(t => t.id), id])])
    select(id)
    return true
  }
  function discard(id) {
    if (reviewId === id) setReviewId(null)
    setDrafts(old => ({ ...old, [id]: undefined }))
  }
  function recover({ id, code, path, revision }) {
    if (viewer || busy || sessionFile || drafts[id])
      throw Error('Leave Co-edit and save any existing draft for this file first.')
    setBroadcast(false)
    setDrafts(old => ({ ...old, [id]: { code, path, revision, recovered: true } }))
    open(id)
  }
  function close(id) {
    if (busy || (drafts[id] && !confirm('Discard unsaved edits in this tab?'))) return
    if (id === file.id && !canSwitch()) return
    discard(id)
    const rest = tabs.filter(t => t.id !== id).map(t => t.id)
    setOpened(rest)
    if (file.id === id) select(rest.at(-1))
  }
  const change = useCallback(code => {
    if (viewer) return
    setDrafts(old => ({ ...old, [file.id]: code === file.code && !file.missing ? undefined :
      { code, path: file.path, revision: old[file.id]?.revision ?? file.revision, recovered: old[file.id]?.recovered } }))
  }, [file, viewer])
  async function save(run = false, replace = false) {
    if (sessionFile && pending !== null) return setError('Wait for your changes to sync before running.')
    if (viewer || !file || busy || (conflict && !replace) || file.missing) return
    if (run && !runnable) return setError('Choose a runnable file supported by the host.')
    setBusy(true)
    try {
      let seq = project.seq
      let revision = file.revision
      if (draft && draft.code !== file.code) {
        const saved = await send('save', {
          fileId: file.id, code: draft.code, revision: replace ? file.revision : draft.revision,
        })
        if (!saved || saved.conflict) return
        revision = saved.revision
        seq++
      }
      discard(file.id)
      if (run) {
        const runId = isPython || isSql ? crypto.randomUUID() : undefined
        if (runId) setActiveRun({ runId, sql: isSql })
        const started = Date.now()
        const result = await send('execute', { command: 'run', fileId: file.id, revision, path: file.path, runId,
          persistent, seq: isPython || persistent ? seq : undefined, extended: isPython ? extended : undefined,
          stdin: isPython ? stdin : undefined })
        if (result && isSql && !guest && prefs.recordQueries !== false) {
          const query = draft?.code ?? file.code
          const record = { query, persistent, started, ms: Date.now() - started }
          remember({ queries: [record, ...(prefs.queries || []).filter(q => q.query !== query)].slice(0, 10) })
        }
      }
    } finally { setActiveRun(null); setBusy(false) }
  }

  function ask(action, item) {
    if (sessionFile && action !== 'export' && !canSwitch()) return
    setDialog({ action, item, seq: project.seq })
  }
  async function commit(path, report) {
    const { action, item, seq } = dialog
    const copy = action === 'copy'
    const create = ['file', 'folder', 'copy'].includes(action)
    setBusy(true)
    try {
      const result = await send('project', {
        action: create ? 'create' : action, id: item?.id, path, seq, folder: action === 'folder',
        code: copy ? drafts[item.id].code : undefined,
      }, report)
      if (!result) return
      if (copy) discard(item.id)
      if (result.created && action !== 'folder') open(result.created)
      setDialog(null)
    } finally { setBusy(false) }
  }

  return { entries, tabs, file, drafts, draft, dirty, busy, conflict, runnable, viewer, guest,
    database: project?.databaseRef || project?.database, portable, databaseAccess,
    defaultMode: !!prefs.defaultMode, setDefaultMode: defaultMode => remember({ defaultMode, files: {} }),
    recordQueries: prefs.recordQueries !== false, setRecordQueries: recordQueries => remember({ recordQueries }),
    queries: prefs.queries || [], clearQueries: () => remember({ queries: [] }),
    databaseEnabled, persistent, setPersistent,
    extended, setExtended, isPython, stdin, setStdin, isSql, sqlRun: activeRun?.sql,
    pythonRun: activeRun && !activeRun.sql,
    stopRun: () => send(activeRun.sql ? 'stop-run' : 'stop-python', { runId: activeRun.runId }),
    reviewOffline, reviewing: reviewId === file?.id, reviewDraft: () => setReviewId(file.id),
    closeReview: () => setReviewId(null), applyMerge, mergeReview: settings.mergeReview,
    canCoedit: Boolean(settings.coedit && !viewer && status === 'Live' && !file?.missing),
    sessionFile, pending, setPending, startEditing, stopEditing, authors, connection, status,
    live, broadcast, setBroadcast, streams,
    change, save, discard, recover, open, close, ask, commit, dialog, dismiss: () => setDialog(null) }
}
