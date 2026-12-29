import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Braces, Check, Search, X } from 'lucide-react'
import { choices, canRun, sourceProject } from '../languages'
import './LanguageStart.css'

const examples = {
  js: 'const prices = [85, 120, 45]\nconst total = prices.reduce((a, b) => a + b, 0)\nconsole.log("Order total", total)',
  ts: 'type Reading = { city: string, temp: number }\n\nconst readings: Reading[] = [\n  { city: "Salem", temp: 29 },\n  { city: "Chennai", temp: 31 },\n]\n\nconst sum = readings.reduce((n, r) => n + r.temp, 0)\nconsole.log("Average temperature", sum / readings.length)',
  py: 'from statistics import mean\nfrom tracker import read_hours, save_report\n\nhours = read_hours("hours.csv")\nprint("Daily average", mean(hours))\nprint("Weekly total", sum(hours))\nsave_report(hours)',
  csv: 'course,hours\nPython,4\nDesign,2\nDatabases,3',
  java: 'public class Main {\n    public static void main(String[] args) {\n        int[] scores = {76, 94, 88};\n        int best = 0;\n        for (int score : scores) best = Math.max(best, score);\n        System.out.println("Top score " + best);\n    }\n}',
  c: '#include <stdio.h>\n\nint main(void) {\n    for (int i = 1; i <= 8; i *= 2)\n        printf("%d bytes = %d bits\\n", i, i * 8);\n    return 0;\n}',
  cpp: '#include <algorithm>\n#include <iostream>\n#include <vector>\n\nint main() {\n    std::vector<int> times = {23, 18, 21};\n    std::sort(times.begin(), times.end());\n    std::cout << "Best time " << times.front();\n}',
  cs: 'using System;\n\nint[] points = {10, 5, 20};\nint total = 0;\nforeach (int value in points) total += value;\nConsole.WriteLine($"Score {total}");',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n    for i, task := range []string{"Plan", "Build", "Test"} {\n        fmt.Println(i+1, task)\n    }\n}',
  rs: 'fn main() {\n    let values = [4, 8, 15, 16, 23, 42];\n    let total: i32 = values.iter().sum();\n    println!("Total {total}");\n}',
  sql: "-- Campus store · daily sales\nCREATE TABLE sales (product TEXT, amount INTEGER);\nINSERT INTO sales VALUES\n  ('Notebook', 40), ('Pen', 12), ('Pen', 8),\n  ('Sketchbook', 30), ('Notebook', 40);\n\nSELECT product, COUNT(*) AS orders, SUM(amount) AS revenue\nFROM sales\nGROUP BY product\nORDER BY revenue DESC;",
  html: '<!doctype html>\n<html lang="en">\n<title>Campus club</title>\n<style>\n  body { background: #121614; color: #c0fc76;\n         padding: 12vw; font: 22px system-ui; }\n</style>\n<h1>Build night</h1>\n<p>Friday at 6 PM · Studio 8</p>\n</html>',
  css: ':root {\n  --ink: #101114;\n  --accent: #c0fc76;\n}\n\nbody {\n  background: var(--ink);\n  color: var(--accent);\n}',
  jsx: 'export default function Greeting({ name }) {\n  return <h1>Welcome, {name}!</h1>\n}',
  tsx: 'type Props = { name: string }\n\nexport default function Greeting({ name }: Props) {\n  return <h1>Welcome, {name}!</h1>\n}',
  kt: 'fun main() {\n    val names = listOf("Mira", "Dev")\n    names.forEach { println("Welcome, $it!") }\n}',
  dart: "void main() {\n  final items = ['Design', 'Code', 'Review'];\n  for (final item in items) {\n    print(item);\n  }\n}",
  swift: 'let scores = [12, 6, 18]\nlet total = scores.reduce(0, +)\nprint("Total", total)',
  rb: 'scores = [72, 81, 95]\nputs scores.select { |score| score >= 80 }',
  json: '{\n  "name": "Campus club",\n  "members": ["Mira", "Dev"]\n}',
  yaml: 'name: Campus club\nmembers:\n  - Mira\n  - Dev',
  md: '# Project notes\n\n## Next steps\n\n- [ ] Create the first draft\n- [ ] Review with a teammate',
  txt: 'Project outline\n\nGoal\n\nAudience\n\nNext steps',
}

function starter(file, code) {
  const project = sourceProject(file, code)
  if (file === 'main.py' && code) project.entries.push(
    { path: 'tracker.py', folder: false, code: [
      'import csv',
      'import json',
      '',
      'def read_hours(path):',
      '    with open(path, encoding="utf-8") as data:',
      '        return [int(row["hours"]) for row in csv.DictReader(data)]',
      '',
      'def save_report(hours):',
      '    with open("report.json", "w", encoding="utf-8") as report:',
      '        json.dump({"days": len(hours), "total": sum(hours)}, report, indent=2)',
    ].join('\n') },
    { path: 'hours.csv', folder: false, code: 'day,hours\nMon,2\nTue,4\nWed,1\nThu,5\nFri,3' },
  )
  return project
}

export default function LanguageStart({ close, create, busy, error }) {
  const ref = useRef(null)
  const [search, searchFor] = useState('')
  const [selection, select] = useState('ts')
  const [blank, setBlank] = useState(false)
  useEffect(() => { ref.current.showModal() }, [])
  const query = search.trim().toLowerCase()
  const results = choices.filter(([ext, title]) => (title + ' .' + ext).toLowerCase().includes(query))
  const [ext, title] = results.find(row => row[0] === selection) || results[0] || []
  const file = ({ java: 'Main', html: 'index', css: 'styles', md: 'README', sql: 'query', yaml: 'config', json: 'data' }[ext] || 'main') + '.' + ext
  const code = blank ? '' : examples[ext]
  return <dialog ref={ref} className="languageStart" aria-label="Start by language" onCancel={close}>
    <div className="row"><div className="eyebrow"><Braces/> NEW WORKSPACE</div>
      <button aria-label="Close languages" onClick={close}><X/></button></div>
    <h2>Start by language</h2>
    <div className="languageBody">
      <section>
        <label className="languageSearch"><Search/><input autoFocus type="search" aria-label="Search languages"
          placeholder="Find a language" value={search} onChange={e => searchFor(e.target.value)}/></label>
        <div className="languageCount">{results.length} of {choices.length} formats</div>
        <div className="languages" role="group" aria-label="Languages">
          {results.map(([key, label]) => <button key={key} aria-pressed={key === ext} onClick={() => select(key)}>
            {label}<span>.{key}</span>{key === ext && <Check/>}</button>)}
          {!results.length && <p>No matching languages.</p>}
        </div>
      </section>
      {ext && <section className="languageSample">
        <div className="row"><strong>{file}</strong><span>{canRun(file) ? 'Run in Synvora' : ext === 'html' ? 'Website preview' : 'Edit and export'}</span></div>
        <pre>{blank ? 'Empty file' : code}</pre>
        <p>{ext === 'py' && blank ? 'Start with an empty main.py and add your own modules and data.' :
          ext === 'py' ? 'Python 3.14 · Run the study tracker with tracker.py and hours.csv. Review report.json in the console.' :
          ext === 'sql' ? 'Run SQLite offline. Start fresh or enable Project database to keep tables between runs.' :
          ext === 'ts' ? 'Run standalone scripts with erasable types. No type checking, imports or JSX.' :
          ext === 'js' ? 'Run a standalone script in the console.' : ext === 'html' ? 'Open Preview to see the page.' :
          'Edit, share and co-edit this file. Export it to use with your own tools.'}</p>
        <div className="row">
          <label><input type="checkbox" checked={blank} onChange={e => setBlank(e.target.checked)}/> Blank file</label>
          <button className="primary" disabled={busy} onClick={() => create(title, starter(file, code))}>Create {title} project <ArrowRight/></button>
        </div>
      </section>}
    </div>
    {error && <p role="alert">{error}</p>}
  </dialog>
}
