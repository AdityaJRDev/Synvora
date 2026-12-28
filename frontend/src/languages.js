import names from '../../backend/languages.json'

export const extensions = Object.keys(names).map(ext => '.' + ext)
export function languageName(path) {
  const ext = path.split('.').at(-1).toLowerCase()
  return path.includes('.') && Object.hasOwn(names, ext) ? names[ext] : null
}
export function canRun(path) {
  return /\.(js|ts|py|sql)$/i.test(path) && !/\.d\.ts$/i.test(path)
}
export function sourceProject(path, code) {
  return { version: 1, entries: [{ path, folder: false, code }] }
}
export const choices = Object.entries(names).filter(([ext, label]) =>
  Object.keys(names).find(key => names[key] === label) === ext)

