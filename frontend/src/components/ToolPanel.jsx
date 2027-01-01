import { Component, Suspense } from 'react'

// A missing optional chunk must not unmount the editor or stop a live session.
export default class ToolPanel extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    const { name, close, children } = this.props
    if (this.state.failed) return <div role="alert" className="toast toolNotice">
      <span>{name} is unavailable. Save your work before reloading Synvora.</span>
      <button onClick={close}>Dismiss</button>
    </div>
    return <Suspense fallback={<div className="toast toolNotice" role="status">
      Opening {name}… <button onClick={close}>Cancel</button>
    </div>}>{children}</Suspense>
  }
}
