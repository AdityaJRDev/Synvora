const catalog = require('./python-packages.json')
// Used by both the Python host and the package dialog. Only the host decides
// what is mounted. Project text can select catalog entries, never paths or URLs.
const catalogId = catalog.map(p => p.name + '==' + p.version).join(',')
const requirementsFile = entries => entries.find(item =>
  !item.folder && !item.archive && item.path.toLowerCase() === 'requirements.txt')

const normalize = name => name.toLowerCase().replace(/[-_.]+/g, '-')

function resolveRequirements(text = '') {
  const byName = new Map(catalog.map(item => [item.name, item]))
  const direct = new Set()
  const packages = new Map()
  const lines = text.split(/\r\n?|\n/)
  const names = []
  function include(item) {
    if (packages.has(item.name)) return
    packages.set(item.name, item)
    for (const name of item.dependencies) include(byName.get(name))
  }
  for (const [index, line] of lines.entries()) {
    const value = line.split('#', 1)[0].trim()
    if (!value) continue
    const prefix = 'requirements.txt line ' + (index + 1) + ' — '
    const match = /^([a-z0-9][a-z0-9_.-]{0,79})(?:\s*==\s*([a-z0-9.+-]{1,64}))?$/i.exec(value)
    if (!match) return { error: prefix + 'Use a package name or name==version from Packages.' }
    const name = normalize(match[1])
    const item = byName.get(name)
    if (!item) return { error: prefix + name + ' is not in the offline catalog. Open Packages to see available libraries.' }
    if (match[2] && match[2] !== item.version)
      return { error: prefix + 'The offline version is ' + name + '==' + item.version + '.' }
    names[index] = name
    direct.add(name)
    include(item)
  }
  return { direct, packages, lines, names }
}

// Retain comments, blank lines and other pins when managing a hand-written file.
function changeRequirement(text, item) {
  const { direct, lines, names, error } = resolveRequirements(text)
  if (error) throw new Error(error)
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  if (!direct.has(item.name)) {
    const separator = text && !/[\r\n]$/.test(text) ? newline : ''
    return text + separator + item.name + '==' + item.version + newline
  }
  return lines.flatMap((line, index) => {
    if (names[index] !== item.name) return [line]
    const comment = line.indexOf('#')
    return comment === -1 ? [] : [line.slice(comment)]
  }).join(newline)
}

module.exports = { catalog, catalogId, requirementsFile, resolveRequirements, changeRequirement }
