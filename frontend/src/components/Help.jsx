import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CircleHelp, Search, X } from 'lucide-react'
import { version } from '../../package.json'
import { api } from '../store/api'
import './Help.css'

const topics = [
  ['Quick open and search', 'Use Ctrl+K for commands, Ctrl+Shift+O for files or Ctrl+Shift+F for code. Pick a matching line with the arrow keys and press Enter. Code search includes local drafts and skips archived files. Search for Focus editor to hide chat and output while writing.'],
  ['Organize workspaces', 'Search by name, pin projects or archive them for your profile only. Open Archived to restore one. Archiving leaves access, backups and background sync unchanged. Use Shared with me to find projects shared with your local account.'],
  ['Build your first website', 'On the dashboard, choose Start walkthrough. You get a separate Campus events project to edit, preview and export. Reopen the project and choose Show walkthrough in Help to continue.'],
  ['Git and GitHub', 'Install Git on the host. Clone from GitHub on the dashboard, or open Git in a workspace you own. Save edits, select files, review differences and commit. Branch changes require closing other workspace sessions and leaving Co-edit. Use Continue on this device for private repositories and pushes. Browse requests under Git → Pull requests. Share a reviewed patch with your team to see local feedback next to the GitHub review. Install GitHub CLI and run gh auth login for publishing. Open Git → Team to collect branch proposals, or share a file from Branch differences for editor feedback.'],
  ['Start by language', 'Choose a sample or blank file on the dashboard, or import a source file. All supported formats can be edited together and exported. Use your own tools to run Java, C++, Go and other languages outside Synvora.'],
  ['Project database', 'Open Database to import a CSV, edit rows, review recent SQL or create a Python report. Set the default for all SQL and Python files here, or change it per file below the console. Successful changes are shared. Back up creates a checkpoint. Owners can restore only the database from History. In Database → Access, owners choose who can browse, edit or copy data and who sees results. PostgreSQL previews are private until copied.'],
  ['Run SQL', 'Start by language → SQL. Run or Ctrl+Enter uses a temporary database by default. Include setup and queries in one file. Your team sees result tables. Expand a table to browse it or export the displayed rows as CSV. Runs stop after five seconds.'],
  ['Run Python', 'Select Python under Start by language. Save your other files before pressing Run or Ctrl+Enter. Python imports modules and reads data from a temporary copy. Review files in the console to save new copies. For input(), open Program input below the console and enter one answer per line. The host receives your input and the team sees output. Avoid secrets. Choose a 5 or 10 second limit. No pip or network.'],
  ['Python packages', 'Open a .py file and choose Packages below the console. Install or remove a cached library, or paste your requirements.txt. Each saved change applies to the whole team on the next run. Use one supported name or name==version per line. Save any requirements.txt draft first.'],
  ['Save and run scripts', 'Ctrl+S saves the current file. Ctrl+Enter saves and runs .py projects or standalone .sql, .js and .ts files. TypeScript runs in QuickJS with erasable types only. Type checking, imports and JSX are unavailable. Use Preview for sites that need browser features like document or window.'],
  ['Move around with the keyboard', 'Press F1 for help. In the editor, press Escape then Tab to move to the next control. In Canvas, focus a tile handle and use arrow keys to move it. Hold Shift for larger steps.'],
  ['Preview a website', 'Open an HTML file and select Preview. Only run code you trust. Live edits includes local drafts. Switch to Saved only to exclude them. After teammates save, review the new files before choosing Load changes.'],
  ['Join a team on Wi-Fi or VPN', 'Open Synvora on both computers. In Share choose Wi-Fi / VPN for a private network, or Internet for a trusted Synvora Relay. Keep the host awake. Send one private invite per guest. Choose Join team and compare the six digits before approving.'],
  ['Co-edit the same file', 'Editors can save their drafts, open the same file and choose Co-edit. Typing saves automatically. Wait for Synced before leaving. Share typing lets teammates watch a private draft without editing it.'],
  ['Review offline changes', 'If edits overlap after reconnecting, compare Your draft and Shared in Review changes. Edit Merged result, then choose Save merge to update the team. If another save arrives, use Review latest first. Keep original draft returns to your private copy.'],
  ['Present a demo', 'Choose Preview, then Present to show a saved website. Others can choose Follow demo after reviewing the site. A new save ends the demo. Filters and form inputs stay local.'],
  ['Recover a draft or restore a checkpoint', 'Open Drafts on the dashboard after a crash or disconnect. In a workspace, choose Recover to inspect local copies. Owners can use History to compare versions and restore a checkpoint.'],
  ['Export and submit your work', 'Save each file first. Select Export site from an HTML tab. Choose Source files for a ZIP, or Synvora copy for a file you can import later. Check the contents for secrets before sharing.'],
  ['Troubleshoot a slow preview', 'Turn on Manual refresh below to avoid reloading after each pause in typing. Use Reload preview to run your latest changes. Stop preview removes the running page. Close the preview to see chat.'],
]

function BuildInfo() {
  const [service, setService] = useState(null)
  useEffect(() => {
    let active = true
    api('health').then(data => {
      if (active) setService(data?.ok && data.service === 'synvora-workspace' &&
        typeof data.version === 'string' && /^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(data.version) &&
        data.version.length <= 64 ? data.version : '')
    }).catch(() => { if (active) setService('') })
    return () => { active = false }
  }, [])
  return <div className="helpFoot">
    <span>Synvora {version} · {window.synvoraDesktop ? 'Desktop' : 'Browser'} · Offline help</span>
    {service === version && <span> · Local service {service}</span>}
    {service === '' && <p role="status">Local service version unavailable. Reopen Help to check again.</p>}
    {service && service !== version && <p role="alert">Local service {service} differs from this app.
      Save your work, restart Synvora and reload before sharing.</p>}
  </div>
}

export default function Help({ preferences, setPreferences, action, label, disabled, trigger }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const dialog = useRef(null)
  const search = useRef(null)
  // Register before paint so an immediate F1 on a newly visible screen works.
  useLayoutEffect(() => {
    function shortcut(event) {
      if (event.key !== 'F1' || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      if (!document.querySelector('dialog[open]')) setOpen(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    if (open) {
      dialog.current.showModal()
      search.current.focus()
    }
  }, [open])
  function close() {
    dialog.current.close()
    setOpen(false)
    setQuery('')
  }
  const terms = query.trim().toLowerCase().split(/\s+/)
  const results = topics.filter(topic => terms.every(term => topic.join(' ').toLowerCase().includes(term)))
  return <>
    <button ref={trigger} onClick={() => setOpen(true)} title="Help and settings (F1)" aria-label="Help and settings"><CircleHelp/></button>
    {open && <dialog className="helpPanel" aria-labelledby="helpTitle" ref={dialog} onCancel={close}>
      <div className="row">
        <h2 id="helpTitle">Help and settings</h2>
        <button title="Close help" onClick={close}><X/></button>
      </div>
      <label className="helpSearch">
        <Search/><input ref={search} type="search" placeholder="Search help and shortcuts" aria-label="Search help"
          value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={event => {
            // A populated search input consumes Escape before the dialog can close.
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              close()
            }
          }}/>
      </label>
      {!query.trim() && <>
        <fieldset>
          <legend>In this window</legend>
          <label>Code size
            <select value={preferences.size} onChange={e => setPreferences({ ...preferences, size: e.target.value })}>
              <option value="">Default</option>
              {[14, 16, 18, 20, 24].map(n => <option key={n} value={n + 'px'}>{n} px</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={preferences.manual}
            onChange={e => setPreferences({ ...preferences, manual: e.target.checked })}/>Manual refresh</label>
        </fieldset>
        {action && <button className="guideLink" disabled={disabled} onClick={() => { close(); action() }}>{label}</button>}
      </>}
      <div className="helpTopics">
        {results.map(([title, text]) => <details key={title} open={!!query.trim()}>
          <summary>{title}</summary><p>{text}</p>
        </details>)}
        {!results.length && <p role="status">No matches. Try “preview”, “team” or “save”.</p>}
      </div>
      <BuildInfo/>
    </dialog>}
  </>
}
