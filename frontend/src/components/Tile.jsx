import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Bot, Check, Database, Download, Play, Save, Trash2 } from 'lucide-react'
import CodeMirror from '@uiw/react-codemirror'
import { editorAccess } from './editorAccess'
import { modeFor } from './modes'
import { languageName } from '../languages'
import { Tabs } from './Explorer'
import { PythonBar } from './PythonConsole'
import PythonResults from './PythonResults'
import { SqlBar, SqlResults } from './SqlResults'
import SharedEditor from './SharedEditor'
import MergeReview from './MergeReview'
import { oneDark } from '@codemirror/theme-one-dark'

const setup = { foldGutter: false, highlightActiveLine: true }

export function Editor({ model, reportError, jump, showOutput }) {
  const { file, draft, save, change, conflict, discard, busy, runnable, ask } = model
  const [watch, setWatch] = useState(null)
  const watching = watch?.jump === jump && model.streams.find(edit => edit.peer === watch?.peer && edit.fileId === file.id)
  const stream = watching || model.streams.find(edit => edit.fileId === file.id) || model.streams[0]
  const path = model.entries.find(e => e.id === stream?.fileId)?.path
  const code = draft?.code ?? file.code
  const name = file.path.split('/').at(-1)
  const editor = useRef(null)
  useEffect(() => {
    if (!jump) return
    const handle = requestAnimationFrame(() => {
      const view = editor.current
      if (!view) return
      const line = view.state.doc.line(Math.min(jump.line || 1, view.state.doc.lines))
      const match = jump.column !== undefined ?
        (line.text.slice(jump.column,jump.column+jump.find.length) === jump.find ? line.from+jump.column : -1) :
        jump.find ? view.state.doc.toString().indexOf(jump.find) : -1
      const anchor = match >= 0 ? match : line.from
      view.dispatch({ selection: { anchor, head: match >= 0 ? anchor + jump.find.length : anchor }, scrollIntoView: true })
      view.focus()
    })
    return () => cancelAnimationFrame(handle)
  }, [jump])
  const extensions = useMemo(() => [modeFor(file.path)], [file.path])
  const named = useMemo(() => [...extensions, editorAccess('Code editor for ' + file.path)], [extensions, file.path])
  if (model.sessionFile) return <SharedEditor key={model.sessionFile.client} model={model} editor={editor}/>
  async function exportCode() {
    if (window.synvoraDesktop) {
      try {
        const result = await window.synvoraDesktop.exportCode(code, name)
        if (result.error) reportError(result.error)
      } catch (e) { reportError(e.message) }
      return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return <div className="column" onKeyDownCapture={e => {
    if ((e.metaKey || e.ctrlKey) && ['s', 'Enter'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      if (!watching) {
        if (e.key === 'Enter') showOutput()
        save(e.key === 'Enter')
      }
    }
  }}>
    <Tabs model={model}/>
    {model.authors.length > 0 && <div className="coBar"><strong>{model.authors.length} co-editing</strong>
      <span>{model.authors.map(person => person.name).join(', ')}</span></div>}
    {stream && <div className="watchBar">
      <span>{stream.sender} · editing {path}</span>
      <button onClick={() => {
        if (!watching) model.open(stream.fileId)
        setWatch(watching ? null : { peer: stream.peer, jump })
      }}>{watching ? 'Stop watching' : 'Watch live'}</button>
    </div>}
    <div className="code"><CodeMirror key={watching ? 'watch-' + file.id : file.id} height="100%" theme={oneDark} extensions={named}
      onCreateEditor={view => { editor.current = view }}
      value={watching?.code ?? code} onChange={watching ? undefined : change}
      editable={!model.viewer && !watching} readOnly={busy || model.viewer || !!watching}
      basicSetup={setup}/></div>
    <footer>
      {watching ? <span>Watching unsaved changes · read only</span> : model.viewer ? <span>Viewer · read only</span> : <>
      {model.canCoedit && !draft && <button className="coStart" disabled={busy} onClick={() => model.startEditing(extensions)}
        title="Automatically merge and save changes with teammates on this file">Co-edit</button>}
      {!!draft && !conflict && model.authors.length > 0 && <button onClick={() => ask('copy', file)}>Save a copy</button>}
      {model.live && <button className="typing" aria-pressed={model.broadcast}
        title="Let the team watch unsaved edits in your active file" onClick={() => model.setBroadcast(!model.broadcast)}>
        {model.broadcast ? 'Typing shared' : 'Share typing'}</button>}
      <button onClick={exportCode} title={'Export ' + name} aria-label={'Export ' + (languageName(file.path) || 'file')}><Download/></button>
      {conflict ? <><span>{file.missing ? 'File removed · draft kept' : draft.recovered ? 'Recovered draft' : 'New version saved'}</span>
        {!file.missing && <button className="coStart" onClick={model.reviewDraft}>Review changes</button>}
        <button onClick={() => ask('copy', file)}>Save a copy</button>
        {!file.missing && <><button disabled={busy} onClick={() => {
          if (confirm('Discard your edits to ' + file.path + ' and load the shared version?')) discard(file.id)
        }}>Load theirs</button>
          <button disabled={busy} onClick={() => {
            if (confirm('Replace the shared version of ' + file.path + ' with your draft for everyone?')) save(false, true)
          }}>Replace with mine</button></>}</> :
        <><span>{draft ? 'Unsaved edits' : <><Check/> Saved</>}</span>
          <button onClick={() => save()} disabled={!draft || busy} title="Save (Ctrl+S)"><Save/> Save</button>
          {/\.html$/i.test(name) && <button className="primary" onClick={() => ask('export')} disabled={busy}>Export site</button>}
          {runnable && <button className="primary" onClick={() => { showOutput(); save(true) }} disabled={busy} title="Save and run (Ctrl+Enter)"><Play fill="currentColor"/> Run</button>}</>}
      </>}
    </footer>
    {model.reviewing && conflict && !file.missing && <MergeReview model={model}/>}
  </div>
}

function useBottom(list) {
  const ref = useRef(null)
  useEffect(() => { ref.current.scrollTop = ref.current.scrollHeight }, [list])
  return ref
}

export function Console({ state, model, run }) {
  const { lines, settings, clear, send } = state
  const [input, setInput] = useState('')
  const ref = useBottom(lines)
  function submit(e) {
    e.preventDefault()
    if (!input.trim()) return
    if (input.trim() === 'run') run()
    else if (input.trim() === 'clear') clear()
    else send('execute', { command: input })
    setInput('')
  }
  return <div className="column terminal">
    <div className={'output' + (model.isSql ? ' sqlOutput' : '')} ref={ref} role="log" aria-label="Console output">
      <div className="hint">{model.isSql ? !settings.sql ? 'Update the host to run SQL.' :
        'Run a saved SQLite script to share results. Choose Project database for persistent tables.' :
        model.isPython ? !settings.python ? 'Update the host to run Python.' :
        model.viewer ? 'Python · View shared output.' : 'Python 3.14 · Uses saved files · Results shared with your team' :
        state.guest ? 'Team output · Guests can see shared runs.' : settings.useDocker ? 'Bash · Each command runs in a fresh shell.' : 'QuickJS · Enter a JavaScript expression or type run.'}</div>
      {lines.map((line, i) => line.command ?
        <div key={i} className="command">{line.sender.split('@')[0]} › {line.command}</div> :
        line.tables ? <SqlResults key={i} result={line} model={model} state={state}/> :
        <div key={i}><pre className={line.ok ? '' : 'failed'}>{line.output || (line.ok ? 'Done' : 'Execution failed')}</pre>
          {line.databaseStatus && <div className="hint">{line.databaseStatus}</div>}
          {(line.files || line.omitted) && <PythonResults result={line} model={model} state={state}/>}
        </div>)}
    </div>
    {model.sqlRun || (model.isSql && !model.pythonRun) ? <SqlBar model={model} clear={clear}/> :
      model.isPython || model.pythonRun ? <PythonBar key={model.file.id} model={model} state={state}/> :
      !state.guest && <form onSubmit={submit}><b>›</b>
      <input aria-label="Console command" maxLength="4000" placeholder={settings.useDocker ? 'Enter a shell command' : 'Try 6 * 7'} value={input} onChange={e => setInput(e.target.value)} />
      <button title="Clear console" type="button" onClick={clear}><Trash2/></button>
    </form>}
  </div>
}

export function Chat({ state, user, python, sql }) {
  const { messages, send, thinking, settings } = state
  const [input, setInput] = useState('')
  const ref = useBottom(messages)
  function submit(e) {
    e.preventDefault()
    if (!input.trim()) return
    send('chat-message', { text: input })
    setInput('')
  }
  return <div className="column">
    <div className="messages" ref={ref} role="log" aria-label="Team messages">
      {sql ? <div className="intro"><Database/><strong>Running SQL together</strong>
        <p>{state.guest?.role === 'viewer' ? 'Explore shared results and export the rows you need as CSV.' :
          'Start fresh or choose Project database to keep changes. Everyone sees results. Filters stay private.'}</p>
      </div> : python ? <div className="intro"><Play/><strong>Running Python together</strong>
        <p>{state.guest?.role === 'viewer' ? 'Follow the team’s results in the console.' :
          'Save imported modules and data before running. Review generated files in the console. Use Program input for input().'}</p>
      </div> : !state.guest && <div className="intro"><Bot/><strong>Synvora Agent</strong>
        <p>{settings.model ? 'Mention @agent to ask the local model about saved main.js.' : 'Type @agent check to check saved JavaScript syntax. Local AI is off.'}</p></div>}
      {messages.map(m => <div key={m._id} className="message">
        <span className={'avatar ' + (m.sender === user.email ? 'self' : '')}>{m.sender === 'Synvora Agent' ? <Bot/> : m.sender[0]}</span>
        <div><strong title={m.sender}>{m.sender === user.email ? 'You' : m.sender}</strong>
          <time>{new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
          <p>{m.message}</p></div>
      </div>)}
      {thinking && <p>Agent is thinking…</p>}
    </div>
    <form onSubmit={submit}>
      <input aria-label="Team message" placeholder="Message your team…" value={input} onChange={e => setInput(e.target.value)} maxLength="2000" />
      <button className="primary" title="Send message" disabled={!input.trim()}><ArrowUp/></button>
    </form>
  </div>
}
