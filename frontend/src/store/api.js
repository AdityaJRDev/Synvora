// The dashboard needs HTTP only. Load Socket.IO and CodeMirror with the workspace.
export async function api(path, body) {
  const res = await fetch('/api/' + path, body === undefined ? { signal: AbortSignal.timeout(15000) } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status })
  return data
}
