import { test, expect } from '@playwright/test'
import { ChangeSet, Text } from '@codemirror/state'
import { mergeStep, overlaps } from '../src/store/merge'

test('compare replacements and multi-step changes in the original coordinate space', () => {
  const edit = (from, to, insert, length = 8) => ({ changes: ChangeSet.of({ from, to, insert }, length) })
  const local = [edit(0, 0, '!!'), edit(5, 8, 'A', 10)]
  expect(overlaps(local, [edit(4, 6, 'B')])).toBe(true)
  expect(overlaps(local, [edit(1, 3, '')])).toBe(false)
  expect(overlaps(local, [edit(6, 7, '')])).toBe(false)
  expect(overlaps(local, [edit(4, 4, '?')])).toBe(true)
  expect(overlaps([edit(3, 3, 'a')], [edit(3, 3, 'b')])).toBe(false)
  expect(overlaps([edit(0, 8, '')], [edit(2, 3, '')])).toBe(true)
})

test('reviewed changes preserve line breaks, empty files and surrogate pairs', () => {
  for (const [before, after] of [['a🌱z', 'a🌻z'], ['a\nb', 'a\n'], ['', 'text'], ['text', ''], ['🌱', '🬱']]) {
    const change = ChangeSet.fromJSON(mergeStep(before, after))
    expect(change.apply(Text.of(before.split('\n'))).toString()).toBe(after)
    change.iterChanges((_a, _b, _x, _y, inserted) => expect(inserted.toString().isWellFormed()).toBe(true))
  }
})
