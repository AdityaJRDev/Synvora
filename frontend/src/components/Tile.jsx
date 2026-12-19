import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Bot, Check, Play, Save, Trash2 } from 'lucide-react'
import CodeMirror from '@uiw/react-codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { oneDark } from '@codemirror/theme-one-dark'

const extensions = [javascript()]

export function Editor({ code, onChange, dirty, save, conflict, discard, busy }) {
  return <div className="column" onKeyDownCapture={e => {
    if ((e.metaKey || e.ctrlKey) && ['s', 'Enter'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      save(e.key === 'Enter')
    }
  }}>
    <div className="code"><CodeMirror height="100%" theme={oneDark} extensions={extensions}
      value={code} onChange={onChange} readOnly={busy} basicSetup={{ foldGutter: false, highlightActiveLine: true }}/></div>
    <footer>
      {conflict ? <><span>New version saved by a teammate</span>
        <button onClick={discard}>Load theirs</button><button onClick={() => save(false, true)}>Replace with mine</button></> :
        <><span>{dirty ? 'Unsaved edits' : <><Check/> Saved</>}</span>
          <button onClick={() => save()} disabled={!dirty || busy} title="Save (Ctrl+S)"><Save/> Save</button>
          <button className="primary" onClick={() => save(true)} disabled={busy} title="Save and run (Ctrl+Enter)"><Play fill="currentColor"/> Run</button></>}
    </footer>
  </div>
}

function useBottom(list) {
  const ref = useRef(null)
  useEffect(() => { ref.current.scrollTop = ref.current.scrollHeight }, [list])
  return ref
}

export function Console({ state, run }) {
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
    <div className="output" ref={ref} role="log" aria-label="Console output">
      <div className="hint">{settings.useDocker ? 'Bash · Each command runs in a fresh shell.' : 'QuickJS · Enter a JavaScript expression or type run.'}</div>
      {lines.map((line, i) => line.command ?
        <div key={i} className="command">{line.sender.split('@')[0]} › {line.command}</div> :
        <pre key={i} className={line.ok ? '' : 'failed'}>{line.output || (line.ok ? 'Done' : 'Execution failed')}</pre>)}
    </div>
    <form onSubmit={submit}><b>›</b>
      <input aria-label="Console command" maxLength="4000" placeholder={settings.useDocker ? 'Enter a shell command' : 'Try 6 * 7'} value={input} onChange={e => setInput(e.target.value)} />
      <button title="Clear console" type="button" onClick={clear}><Trash2/></button>
    </form>
  </div>
}

export function Chat({ state, user }) {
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
      <div className="intro"><Bot/><strong>Nexus Agent</strong>
        <p>{settings.model ? 'Mention @agent to ask the local model about saved main.js.' : 'Type @agent check to check saved JavaScript syntax. Local AI is off.'}</p></div>
      {messages.map(m => <div key={m._id} className="message">
        <span className={'avatar ' + (m.sender === user.email ? 'self' : '')}>{m.sender === 'Nexus Agent' ? <Bot/> : m.sender[0]}</span>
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
