import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Command, FileCode2, Search, X } from 'lucide-react'
import './QuickOpen.css'

const modes = ['Commands','Files','Code']

function matches(entries, drafts, currentId, mode, input, commands) {
  const query = input.trim().toLowerCase()
  const terms = query.split(/\s+/)
  const results = []
  if (mode === 'Commands') {
    for (const item of commands) {
      if (!item) continue
      const [label,group,run,keywords=''] = item
      const name = (label + ' ' + group + ' ' + keywords).toLowerCase()
      if (terms.every(t=>name.includes(t))) results.push({label,group,run,icon:ArrowRight})
    }
    if (!query) return results
  }
  if (mode === 'Code' && !input.trim()) return results
  // Literal matches only. Report one result per line, matching CodeMirror's line endings.
  const literal = mode === 'Code' && new RegExp(input.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),'iu')
  for (const file of entries) {
    if (file.archive || file.folder) continue
    const draft = drafts[file.id]
    const group = draft ? 'Draft' : file.id === currentId ? 'Current' : 'File'
    if (!literal) {
      if (terms.every(t=>file.path.toLowerCase().includes(t)))
        results.push({label:file.path,group,icon:FileCode2,place:{ id:file.id }})
      continue
    }
    const code = draft?.code ?? file.code
    if (!literal.test(code)) continue
    const lines = code.split(/\r\n?|\n/)
    for (const [index,text] of lines.entries()) {
      const match = literal.exec(text)
      if (!match) continue
      const left = match.index, right = left + match[0].length
      results.push({
        label:file.path + ':' + (index+1), group:draft ? 'Draft' : 'Saved', icon:FileCode2,
        snippet:<>{left > 42 && '…'}{text.slice(Math.max(0,left-42),left)}<mark>{match[0]}</mark>{text.slice(right,right+65)}{right+65 < text.length && '…'}</>,
        place:{ id:file.id,line:index+1,column:left,find:match[0] },
      })
      if (results.length > 100) return results
    }
  }
  return results
}

function Palette({ start, close, commands, model, jump }) {
  const [mode,setMode] = useState(start)
  const [query,setQuery] = useState('')
  const [index,setIndex] = useState(0)
  const dialog = useRef(null)
  const input = useRef(null)
  // Commands capture live workspace state. File hits only need the current text and selection.
  const { entries, drafts } = model
  const currentId = model.file?.id
  const actions = mode === 'Commands' ? commands : null
  const results = useMemo(() => matches(entries,drafts,currentId,mode,query,actions),
    [entries,drafts,currentId,mode,query,actions])
  const items = results.slice(0,100)
  const active = Math.max(0,Math.min(index,items.length-1))
  useEffect(()=>{
    const el = dialog.current
    el.showModal()
    input.current.focus()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    dialog.current.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[active,mode,query])
  function select(item) {
    dialog.current.close()
    close()
    if (item.place) jump(item.place)
    else item.run()
  }
  function change(next) {
    setIndex(0)
    setMode(next)
    input.current.focus()
  }
  function keydown(e) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && items.length) select(items[active])
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length)
      setIndex((active + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length)
    else if ((e.ctrlKey || e.metaKey) && ['1','2','3'].includes(e.key)) change(modes[Number(e.key)-1])
    else return
    e.preventDefault()
  }
  const empty = mode === 'Code' && !query.trim()
  return <dialog ref={dialog} className="quickPanel" aria-label="Quick open" onCancel={close}>
    <div className="quickInput"><Search/>
      <input ref={input} role="combobox" value={query} aria-label="Search commands, files and code"
        autoComplete="off" spellCheck={false} maxLength={160} aria-expanded="true" aria-controls="quickOptions"
        aria-activedescendant={items.length ? 'quick-'+active : undefined} onKeyDown={keydown}
        onChange={e=>{setIndex(0);setQuery(e.target.value)}}
        placeholder={mode === 'Code' ? 'Find text across the project' : mode === 'Files' ? 'Find a file by path' : 'Search commands and files'}/>
      <button title="Close quick open" onClick={close}><X/></button>
    </div>
    <div className="quickModes">{modes.map((m,i)=><button key={m} aria-pressed={m === mode} onClick={()=>change(m)}>
      {m}<kbd>Ctrl {i+1}</kbd></button>)}</div>
    <div role="listbox" aria-label="Search results" id="quickOptions">
      {items.map(({label,group,icon:Icon,snippet},i)=><button type="button" role="option" tabIndex={-1}
        key={i} aria-selected={active === i} id={'quick-'+i} onClick={()=>select(items[i])}>
        <Icon/><span>{label}{snippet && <code>{snippet}</code>}</span><small>{group}</small>
      </button>)}
    </div>
    {!items.length && <p className="quickEmpty">{empty ? 'Search active project files, including your local drafts.' : 'No matches. Try another search or category.'}</p>}
    <div className="quickHints"><span aria-live="polite">{results.length > 100 ? 'First 100 matches · refine your search' :
      mode === 'Code' && !empty ? items.length+' matching lines' : '↑ ↓ Navigate'}</span>
      <span>Enter to open</span><span>Esc to close</span></div>
  </dialog>
}

export default function QuickOpen(props) {
  const [mode,setMode] = useState(null)
  useEffect(() => {
    function shortcut(e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || document.querySelector('dialog[open]')) return
      const key = e.key.toLowerCase()
      const next = !e.shiftKey && key === 'k' ? 'Commands' : e.shiftKey && key === 'f' ? 'Code' :
        e.shiftKey && key === 'o' ? 'Files' : null
      if (!next) return
      e.preventDefault()
      e.stopPropagation()
      setMode(next)
    }
    window.addEventListener('keydown',shortcut,true)
    return ()=>window.removeEventListener('keydown',shortcut,true)
  },[])
  return <>
    <button className="quickLauncher" aria-label="Quick open" title="Quick open (Ctrl+K)" onClick={()=>setMode('Commands')}>
      <Command/><span>Quick open</span><kbd>Ctrl K</kbd>
    </button>
    {mode && <Palette {...props} start={mode} close={()=>setMode(null)}/>}
  </>
}
