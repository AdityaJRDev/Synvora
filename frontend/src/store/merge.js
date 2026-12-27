import { ChangeSet } from '@codemirror/state'

// Compose each writer's steps in the common base coordinate space before
// comparing them. Adjacent ranges and concurrent insertions still use OT.
function ranges(updates) {
  let combined = updates[0].changes
  for (let i = 1; i < updates.length; i++) combined = combined.compose(updates[i].changes)
  const result = []
  combined.iterChangedRanges((from, to) => result.push([from, to]))
  return result
}

export function overlaps(local, remote) {
  if (!local.length || !remote.length) return false
  const left = ranges(local), right = ranges(remote)
  for (let i = 0, j = 0; i < left.length && j < right.length;) {
    const [a, b] = left[i], [c, d] = right[j]
    if (b <= c) i++
    else if (d <= a) j++
    else return true
  }
  return false
}

// Keep unchanged edges intact for other editors' cursor and undo mapping.
export function mergeStep(before, after) {
  let start = 0, tail = 0
  const size = Math.min(before.length, after.length)
  while (start < size && before[start] === after[start]) start++
  if (start && /[\uD800-\uDBFF]/.test(before[start - 1])) start--
  while (start + tail < size && before.at(-1 - tail) === after.at(-1 - tail)) tail++
  if (tail && /[\uDC00-\uDFFF]/.test(before.at(-tail))) tail--
  return ChangeSet.of({ from: start, to: before.length - tail,
    insert: after.slice(start, after.length - tail) }, before.length).toJSON()
}
