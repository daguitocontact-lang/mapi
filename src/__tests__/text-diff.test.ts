import { describe, expect, test } from 'bun:test'
import { diffCounts, diffLines } from '../text-diff'

describe('text diff', () => {
  test('marks added and removed lines in place', () => {
    const lines = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne')
    expect(lines).toEqual([
      { op: ' ', text: 'a' },
      { op: '-', text: 'b' },
      { op: '+', text: 'B' },
      { op: ' ', text: 'c' },
      { op: ' ', text: 'd' },
      { op: '+', text: 'e' },
    ])
    expect(diffCounts(lines)).toEqual({ added: 2, removed: 1 })
  })

  test('the same text has no changes', () => {
    expect(diffCounts(diffLines('x\ny', 'x\ny'))).toEqual({ added: 0, removed: 0 })
  })
})
