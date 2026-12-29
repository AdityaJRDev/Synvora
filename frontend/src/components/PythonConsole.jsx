import { useEffect, useRef, useState } from 'react'
import { Keyboard, Square, Trash2, X } from 'lucide-react'
import PythonPackages from './PythonPackages'
import { DatabaseMode } from './SqlResults'
import './PythonConsole.css'

function InputDialog({ model, close }) {
  const ref = useRef(null)
  const [value, setValue] = useState(model.stdin)
  useEffect(() => { ref.current.showModal() }, [])
  return <dialog ref={ref} className="pythonDialog" aria-label="Program input" onCancel={close}>
    <div className="row"><div className="eyebrow">PYTHON 3.14</div>
      <button onClick={close} aria-label="Cancel input"><X/></button></div>
    <h2>Program input</h2>
    <p>Enter one answer per <code>input()</code> call. The script reads them in order when you press Run.</p>
    <label>{model.file.path}
      <textarea autoFocus aria-label="Python input lines" rows="6" maxLength={4000} spellCheck={false}
        placeholder={'First answer\nSecond answer'} value={value} onChange={e => setValue(e.target.value)}/>
    </label>
    <p>Input stays in this window until you leave. Each run sends it to the host. Temporary output is shared. Project database output follows the owner’s access settings. Avoid secrets.</p>
    <div className="row">
      <button disabled={!value} onClick={() => setValue('')}>Clear input</button>
      <button className="primary" onClick={() => { model.setStdin(value); close() }}>Apply input</button>
    </div>
  </dialog>
}

export function PythonBar({ model, state }) {
  const [editing, setEditing] = useState(false)
  const { pythonRun, stdin, viewer, runnable, busy } = model
  const count = stdin ? stdin.replace(/\n$/, '').split('\n').length : 0
  return <div className="pythonBar">
    {pythonRun ? <>
      <span role="status">Running Python…</span>
      <button className="stopPython" onClick={model.stopRun}><Square/> Stop</button>
    </> : runnable && !viewer && <>
      <DatabaseMode model={model}/>
      <button disabled={busy} onClick={() => setEditing(true)}><Keyboard/> Program input</button>
      <select aria-label="Python limits" disabled={busy} value={model.extended ? 'extended' : 'standard'}
        onChange={event => model.setExtended(event.target.value === 'extended')}>
        <option value="standard">5 s · 64 MiB</option>
        <option value="extended">10 s · 128 MiB</option>
      </select>
      {count > 0 && <span>{count} {count === 1 ? 'line' : 'lines'}</span>}
      {editing && <InputDialog model={model} close={() => setEditing(false)}/>}
    </>}
    {!pythonRun && state.settings.pythonPackages && <PythonPackages model={model} state={state}/>}
    <div className="spacer"/>
    <button title="Clear console" onClick={state.clear}><Trash2/></button>
  </div>
}
