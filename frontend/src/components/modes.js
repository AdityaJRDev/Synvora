import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { StreamLanguage } from '@codemirror/language'
import { c, cpp, java, csharp, kotlin, dart } from '@codemirror/legacy-modes/mode/clike'
import { go } from '@codemirror/legacy-modes/mode/go'
import { rust } from '@codemirror/legacy-modes/mode/rust'
import { standardSQL } from '@codemirror/legacy-modes/mode/sql'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { languageName } from '../languages'

const modes = {
  JavaScript: javascript(), TypeScript: javascript({ typescript: true }),
  JSX: javascript({ jsx: true }), TSX: javascript({ typescript: true, jsx: true }),
  HTML: html(), CSS: css(), JSON: json(), Markdown: markdown(), Python: python(),
}
for (const [name, spec] of Object.entries({
  C: c, 'C++': cpp, 'C#': csharp, Java: java, Kotlin: kotlin, Dart: dart,
  Go: go, Rust: rust, SQL: standardSQL, YAML: yaml, Ruby: ruby, Swift: swift,
})) modes[name] = StreamLanguage.define(spec)

export function modeFor(path) {
  return modes[languageName(path)] ?? []
}

