import { useEffect, useRef, useState } from 'react'
import { Database, Download, FilePlus2, Maximize2, Search, Square, Trash2, X } from 'lucide-react'
import './SqlResults.css'

function csv(columns, rows) {
  function cell(value) {
    if (value === null) return ''
    const text = String(value)
    // Neutralize formula-like values in both headings and data before export.
    const protect = /^\s*[=+@\-＝＋＠－]/u.test(text) && !/^-\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)
    return '"' + (protect ? "'" : '') + text.replaceAll('"', '""') + '"'
  }
  return [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function Grid({ columns, rows, label, edit }) {
  return <div className="sqlGrid" tabIndex={0}>
    <table aria-label={label}>
      <thead><tr>{edit && <th scope="col">Row</th>}{columns.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>
        {edit && <td><button onClick={() => edit(row)}>Edit</button></td>}
        {row.map((value, j) => <td key={j}>{value === null ? <i>NULL</i> : value}</td>)}
      </tr>)}</tbody>
    </table>
    {!rows.length && <p>No rows to show.</p>}
  </div>
}

function Explore({ table, close, model, state }) {
  const ref = useRef(null)
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('result-' + table.statement + '.csv')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current.showModal() }, [])
  const rows = table.rows.filter(row => row.some(value => String(value).toLowerCase().includes(filter.toLowerCase())))
  const exists = model.entries.some(entry => !entry.archive && entry.path.toLowerCase() === name.toLowerCase())
  async function save(project) {
    setBusy(true)
    setError('')
    setSaved('')
    const code = csv(table.columns, rows)
    try {
      if (project) {
        const reply = await state.send('project', { action: 'create', path: name, code, folder: false, seq: state.project.seq }, setError)
        if (reply?.created) setSaved('Added ' + name + ' to the project.')
      } else {
        const filename = 'result-' + table.statement + '.csv'
        if (window.synvoraDesktop) {
          const reply = await window.synvoraDesktop.exportCode(code, filename)
          if (reply.error) setError(reply.error)
        } else {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([code], { type: 'text/csv;charset=utf-8' }))
          link.download = filename
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        }
      }
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <dialog ref={ref} className="sqlDialog" aria-label="SQL results"
    onCancel={event => busy ? event.preventDefault() : close()}>
    <div className="row"><div className="eyebrow"><Database/> SQLITE · STATEMENT {table.statement}</div>
      <button disabled={busy} aria-label="Close SQL results" onClick={close}><X/></button></div>
    <div className="row sqlTools">
      <label><Search/><input type="search" aria-label="Filter rows" placeholder="Filter rows" value={filter}
        disabled={busy} onChange={event => setFilter(event.target.value)}/></label>
      <span>{rows.length} of {table.rows.length} rows</span>
      <button disabled={busy} onClick={() => save(false)}><Download/> Export CSV</button>
    </div>
    <Grid columns={table.columns} rows={rows} label="Filtered results"/>
    {table.truncated && <p className="sqlLimit">Partial result. Use LIMIT and OFFSET to fetch a smaller page.</p>}
    <p>CSV includes the displayed rows. NULL becomes an empty field. Formula-like text gets a leading apostrophe.</p>
    {!model.viewer && <div className="row sqlSave">
      <input aria-label="Project CSV filename" value={name} disabled={busy} maxLength={80}
        onChange={e => { setName(e.target.value); setSaved(''); setError('') }}/>
      <button className="primary" disabled={busy || exists || !/^[^/\\]+\.csv$/i.test(name)} onClick={() => save(true)}>
        <FilePlus2/> Add to project</button>
    </div>}
    {saved ? <p role="status">{saved}</p> : exists && !model.viewer && <p>Choose a new filename to keep both copies.</p>}
    {error && <p role="alert">{error}</p>}
  </dialog>
}

export function SqlResults({ result, model, state }) {
  const [selection, select] = useState(null)
  const [expanded, expand] = useState(null)
  const tables = result.tables
  const table = tables.includes(selection) ? selection : tables[0]
  if (!table) return <pre>{result.output} · {result.databaseStatus || 'Temporary database cleared'}</pre>
  return <div className="sqlResult">
    <div className="sqlTools">
      {tables.length > 1 ? <select aria-label="Result table" value={tables.indexOf(table)}
        onChange={e => select(tables[e.target.value])}>
        {tables.map((t, index) => <option key={index} value={index}>Statement {t.statement}</option>)}
      </select> : <Database/>}
      <span>{table.rows.length}{table.truncated && '+'} {table.rows.length === 1 ? 'row' : 'rows'}</span>
      <span className="hint">{result.output}{result.databaseStatus && ' · ' + result.databaseStatus}</span>
      <div className="spacer"/>
      <button onClick={() => expand(table)}><Maximize2/> Explore &amp; export</button>
    </div>
    <Grid columns={table.columns} rows={table.rows.slice(0, 3)} label={'Statement ' + table.statement}/>
    {table.truncated && <p className="sqlLimit">Partial result · Narrow the query to see more.</p>}
    {table.rows.length > 3 && <p>Showing the first 3 rows. Open Explore &amp; export to see all returned rows.</p>}
    {expanded === table && <Explore table={table} close={() => expand(null)} model={model} state={state}/>}
  </div>
}

export function DatabaseMode({ model }) {
  if (!model.databaseEnabled || model.viewer) return null
  return <label className="dbMode" title="Save successful database changes for the whole project">
    <input type="checkbox" disabled={model.busy} checked={model.persistent}
      onChange={event => model.setPersistent(event.target.checked)}/> Project database
  </label>
}

export function SqlBar({ model, clear }) {
  return <div className="sqlBar">
    {model.sqlRun ? <><span role="status">Running SQL…</span>
      <button onClick={model.stopRun}><Square/> Stop</button></> :
      <><DatabaseMode model={model}/><Database/>{model.viewer ? 'Shared results' :
        model.persistent ? (model.databaseAccess.shareResults ? 'Shared changes · 5 s' : 'Private output · 5 s') : 'Temporary · 5 s'}</>}
    <div className="spacer"/>
    <button title="Clear console" onClick={clear}><Trash2/></button>
  </div>
}
