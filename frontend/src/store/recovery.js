import { useEffect, useLayoutEffect, useRef, useState } from 'react'

function access(account, action, slot, body) {
  if (window.synvoraDesktop) {
    const result = window.synvoraDesktop.drafts({ account, action, slot, body })
    if (!result) throw Error('Draft storage unavailable')
    return result
  }
  const prefix = 'synvora:recovery:1:' + account + ':'
  if (action === 'list') return Object.keys(localStorage).filter(key => key.startsWith(prefix))
    .map(key => ({ slot: key.slice(prefix.length), body: localStorage.getItem(key) }))
  if (action === 'save') localStorage.setItem(prefix + slot, body)
  else localStorage.removeItem(prefix + slot)
}

export function readDrafts(account) {
  return access(account, 'list').flatMap(({ slot, body }) => {
    try {
      const item = JSON.parse(body)
      if (!item || typeof item.code !== 'string' || typeof item.path !== 'string' ||
          typeof item.name !== 'string' || !Number.isSafeInteger(item.time) ||
          !/^(main|[a-f0-9-]{36})$/.test(item.id)) return []
      return [{ ...item, slot }]
    } catch { return [] }
  }).sort((a, b) => b.time - a.time)
}

export function removeDraft(account, slot) {
  access(account, 'remove', slot)
}

// A unique prefix per open workspace keeps simultaneous windows from erasing
// each other's unsaved edits. Never persist an invitation or session credential.
export function useRecovery(account, workspace, name, model) {
  const [prefix] = useState(() => crypto.randomUUID() + ':')
  const [problem, setProblem] = useState(false)
  const [previous, setPrevious] = useState(() => {
    try { return readDrafts(account) } catch { return [] }
  })
  const saved = useRef(new Map())
  const write = useRef(null)
  const { drafts, pending, sessionFile } = model
  useLayoutEffect(() => {
    if (!workspace) return
    const current = Object.entries(drafts).filter(([, draft]) => draft)
    if (sessionFile && pending !== null)
      current.push([sessionFile.file.id, { ...sessionFile.file, code: pending }])
    function flush() {
      let failed = false
      for (const id of saved.current.keys()) {
        if (current.some(([key]) => key === id)) continue
        try {
          removeDraft(account, prefix + id)
          saved.current.delete(id)
        } catch { failed = true }
      }
      for (const [id, { path, revision, code }] of current) {
        if (saved.current.get(id) === code) continue
        try {
          const body = JSON.stringify({ workspace, name, id, path, revision, code, time: Date.now() })
          access(account, 'save', prefix + id, body)
          saved.current.set(id, code)
        } catch { failed = true }
      }
      return !failed
    }
    write.current = flush
    // Throttle continuous typing. Clear acknowledged or explicitly discarded copies immediately.
    if (!current.length || current.length < saved.current.size) flush()
  }, [account, workspace, name, prefix, drafts, pending, sessionFile])
  useEffect(() => {
    const flush = () => { if (write.current) setProblem(!write.current()) }
    const timer = setInterval(flush, 350)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('beforeunload', flush)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('beforeunload', flush)
      write.current?.()
    }
  }, [])
  return {
    problem, flush: () => write.current?.() ?? true,
    items: previous.filter(item => item.workspace === workspace),
    remove(slot) {
      removeDraft(account, slot)
      setPrevious(old => old.filter(item => item.slot !== slot))
    },
  }
}
