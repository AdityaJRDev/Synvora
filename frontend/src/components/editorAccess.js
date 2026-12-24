import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export function editorAccess(label) {
  return [
    EditorView.contentAttributes.of({
      'aria-label': label, 'aria-description': 'Press Escape then Tab to leave the editor.',
    }),
    // An active selection or autocomplete menu can consume Escape before the default handler.
    Prec.highest(EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.key === 'Escape') view.setTabFocusMode(2000)
        return false
      },
    })),
  ]
}
