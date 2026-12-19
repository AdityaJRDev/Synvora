import { useEffect, useState } from 'react'

export function useProject({ project, send, setError }) {
  const [selected, select] = useState(null)
  const [opened, setOpened] = useState([])
  const [drafts, setDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const entries = project?.entries ?? []
  const files = entries.filter(e => !e.folder && !e.archive)
  const lookup = id => files.find(f => f.id === id) || (drafts[id] && { ...drafts[id], id, missing: true })
  const draftIds = Object.keys(drafts).filter(id => drafts[id])
  const tabs = [...new Set([...opened, ...draftIds])].map(lookup).filter(Boolean)
  const file = lookup(selected) || tabs[0] || files[0]
  if (!tabs.length && file) tabs.push(file)
  const draft = drafts[file?.id]
  const dirty = draftIds.length > 0
  const conflict = draft && (file.missing || (draft.revision !== file.revision && draft.code !== file.code))
  const runnable = file && !file.missing && /\.js$/i.test(file.path)

  useEffect(() => {
    if (!dirty) return
    function before(e) { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty])

  function open(id) {
    setOpened([...new Set([...tabs.map(t => t.id), id])])
    select(id)
  }
  function discard(id) {
    setDrafts(old => ({ ...old, [id]: undefined }))
  }
  function close(id) {
    if (busy || (drafts[id] && !confirm('Discard unsaved edits in this tab?'))) return
    discard(id)
    const rest = tabs.filter(t => t.id !== id).map(t => t.id)
    setOpened(rest)
    if (file.id === id) select(rest.at(-1))
  }
  function change(code) {
    setDrafts(old => ({ ...old, [file.id]: code === file.code && !file.missing ? undefined :
      { code, path: file.path, revision: old[file.id]?.revision ?? file.revision } }))
  }
  async function save(run = false, replace = false) {
    if (!file || busy || (conflict && !replace) || file.missing) return
    if (run && !runnable) return setError('Select a standalone JavaScript file to run in the console.')
    setBusy(true)
    try {
      let revision = file.revision
      if (draft && draft.code !== file.code) {
        const saved = await send('save', {
          fileId: file.id, code: draft.code, revision: replace ? file.revision : draft.revision,
        })
        if (!saved || saved.conflict) return
        revision = saved.revision
      }
      discard(file.id)
      if (run) await send('execute', { command: 'run', fileId: file.id, revision })
    } finally { setBusy(false) }
  }

  function ask(action, item) {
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

  return { entries, tabs, file, drafts, draft, dirty, busy, conflict, runnable,
    change, save, discard, open, close, ask, commit, dialog, dismiss: () => setDialog(null) }
}
