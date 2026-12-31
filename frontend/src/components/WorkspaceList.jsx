import { useRef, useState } from 'react'
import { Archive, ArchiveRestore, Folder, Pin, Search, Users, X } from 'lucide-react'
import { api } from '../store/api'

function lastOpened(time) {
  if (!time) return 'Not opened yet'
  const date = new Date(time)
  const today = date.toDateString() === new Date().toDateString()
  return today ? 'Today, ' + date.toLocaleTimeString([], { hour:'2-digit',minute:'2-digit' }) :
    date.toLocaleDateString([], { day:'numeric',month:'short',year:'numeric' })
}

export default function WorkspaceList({ rooms, user, open, update }) {
  const [filter,setFilter] = useState('Active')
  const [query,setQuery] = useState('')
  const [sort,setSort] = useState('recent')
  const [saving,setSaving] = useState(null)
  const [error,setError] = useState('')
  const search = useRef(null)
  async function change(room,field) {
    setSaving(room._id)
    setError('')
    try {
      const patch = await api('workspaces/' + room._id + '/home',{field,value:!room[field]})
      update(old => old.map(r=>r._id === room._id ? {...r,...patch} : r))
    } catch (err) { setError(err.message) }
    finally { setSaving(null) }
  }
  const terms = query.trim().toLowerCase().split(/\s+/)
  const shown = rooms.filter(r => {
    if (!!r.archived !== (filter === 'Archived')) return false
    if (filter === 'Pinned' && !r.pinned) return false
    if (filter === 'Shared with me' && r.tenantId === user.id) return false
    return terms.every(term=>r.name.toLowerCase().includes(term))
  }).sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned) ||
    (sort === 'name' ? a.name.localeCompare(b.name,undefined,{numeric:true}) : (b.opened || 0)-(a.opened || 0)))
  return <>
    <div className="homeFilters">
      <div role="group" aria-label="Filter workspaces">
        {['Active','Pinned','Shared with me','Archived'].map(label=><button key={label} aria-pressed={filter === label}
          onClick={()=>setFilter(label)}>{label}</button>)}
      </div>
      <div className="findRoom"><Search/><input type="text" aria-label="Find workspace" placeholder="Find a workspace"
        ref={search} value={query} onChange={e=>setQuery(e.target.value)}
        onKeyDown={e=>{ if (e.key === 'Escape') setQuery('') }}/>
        {query && <button title="Clear workspace search" onClick={()=>{ setQuery(''); search.current.focus() }}><X/></button>}
      </div>
      <select value={sort} aria-label="Sort workspaces" onChange={e=>setSort(e.target.value)}>
        <option value="recent">Last opened</option><option value="name">Name A–Z</option>
      </select>
    </div>
    {filter === 'Archived' && <p>Archived only for you. Teammates keep access and background sync continues.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="projectList" role="group" aria-label="Saved workspaces">
      {shown.map(w => {
        const own = w.tenantId === user.id
        const action = w.archived ? 'Restore' : 'Archive'
        const pin = w.pinned ? 'Unpin' : 'Pin'
        return <div key={w._id} className="projectRow">
          <button className="openRoom" onClick={()=>open(w)} aria-label={w.name + ' ' + (own ? 'Owner' : 'Member')}>
            <i className={own ? 'mine' : 'joined'}>{own ? <Folder/> : <Users/>}</i>
            <strong>{w.name}</strong>
            <span>{own ? 'Owner' : 'Member'}</span>
            {w.syncStatus && <small>{w.syncStatus}</small>}
            <time>{lastOpened(w.opened)}</time>
          </button>
          {!w.archived && <button disabled={!!saving} aria-pressed={!!w.pinned} aria-label={pin+' '+w.name} title={pin+' workspace'} onClick={()=>change(w,'pinned')}><Pin/></button>}
          <button disabled={!!saving} aria-label={action+' '+w.name} title={action+' for me only'} onClick={()=>change(w,'archived')}>
            {w.archived ? <ArchiveRestore/> : <Archive/>}
          </button>
        </div>
      })}
      {!shown.length && <div className="homeEmpty" role="status">
        <p>{query ? 'No workspaces match your search.' : filter === 'Pinned' ? 'Use the pin beside a project to keep it at the top.' :
          filter === 'Shared with me' ? 'No one has added you to a workspace here yet.' : filter === 'Archived' ? 'Your archive is empty.' : 'All your workspaces are archived.'}</p>
        <button className="link" onClick={()=>{setQuery('');setFilter(!query && filter === 'Active' ? 'Archived' : 'Active')}}>
          {!query && filter === 'Active' ? 'View archive' : 'Show active projects'}
        </button>
      </div>}
    </div>
  </>
}
