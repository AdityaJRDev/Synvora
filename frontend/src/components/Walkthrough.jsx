import { CheckCircle2, X } from 'lucide-react'

function renamed(code) {
  const title = code.match(/\[\s*["']SEP 08["']\s*,\s*(["'])([^\n]*?)\1\s*,/)?.[2].trim()
  return !!title && title !== 'Robotics lab'
}

// Progress follows the saved project. A newer edit cannot inherit a preview or export.
export default function Walkthrough({ model, script, seq, previewed, exported, edit, preview, close, share }) {
  const draft = model.drafts[script.id]
  const changed = renamed(script.code)
  const current = script.id === model.file.id
  const live = model.status === 'Live'
  const step = !changed && !renamed(draft?.code || '') ? 0 : model.dirty ? 1 : previewed !== seq ? 2 : exported !== seq ? 3 : 4
  const steps = [
    ['Rename “Robotics lab” in main.js. Keep the quotes around the new title.', 'Select title', edit],
    ['Save your new title to the project. You can also press Ctrl+S.', 'Save changes', () => model.save()],
    ['Preview the saved site after reviewing its code. Fix any browser console errors.', 'Preview saved site', preview],
    ['Check your new title, then choose Source files (.zip) to take the site with you.', 'Export website', () => model.ask('export')],
    ['ZIP export requested. Check your saved file, then try sharing the site with a teammate.', 'Share project', share],
  ]
  let [message, label, action] = steps[step]
  if (model.sessionFile) {
    message = 'Wait for Synced and leave Co-edit to continue the walkthrough.'
    action = null
  } else if (draft && !current) {
    message = 'Return to main.js to finish editing your event.'
    label = 'Open main.js'
    action = () => model.open(script.id)
  } else if (draft && model.conflict) {
    message = 'Resolve the conflict in main.js before continuing.'
    action = null
  } else if (draft && !renamed(draft.code)) {
    message = 'Enter a title inside the quotes after “SEP 08”, for example “Coding club”.'
    label = 'Edit title'
    action = edit
  } else if (model.dirty && !draft) {
    message = 'Save the other open drafts before previewing and exporting.'
    action = null
  } else if (!live) {
    message = 'Waiting for the workspace to reconnect. Keep this window open.'
    action = null
  }
  return <section className="walkthrough" aria-label="Website walkthrough">
    <div className="guideProgress">
      <strong>{step === 4 ? <><CheckCircle2/> Complete</> : 'Step ' + (step + 1) + ' of 4'}</strong>
      <span aria-hidden="true">{[0,1,2,3].map(i => <i key={i} className={i <= step ? 'filled' : ''}/>)}</span>
    </div>
    <div aria-live="polite">{message}</div>
    {action && <button className="primary" disabled={model.busy || !live} onClick={action}>{label}</button>}
    <button title="Hide walkthrough" onClick={close}><X/></button>
  </section>
}
