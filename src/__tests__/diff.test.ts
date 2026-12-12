import { describe, expect, test } from 'bun:test'
import { diffDocuments, withRemoved } from '../diff'
import { parseMapi } from '../parse'
import { renderMap } from '../render-map'

const before = `kind flow
title Pagos
g: Grupo {
  a: Cliente
  b: API
  c: Base vieja
  1 a -> b: paga
  2 b -> c: guarda
}
`

const after = `kind flow
title Pagos
g: Grupo {
  a: Cliente
  b: API de pagos
  d: Base nueva
  1 a -> b: paga
  2 b -> d: guarda
}
`

describe('map diff', () => {
  test('finds added, removed and changed boxes and lines', () => {
    const diff = diffDocuments(parseMapi(before).doc, parseMapi(after).doc)
    expect(diff.nodes).toEqual({ 'g.b': 'changed', 'g.d': 'added', 'g.c': 'removed' })
    expect(diff.edges).toEqual({ 'g.b->g.d': 'added', 'g.b->g.c': 'removed' })
    expect(diff.counts).toEqual({ added: 2, removed: 2, changed: 1 })
  })

  test('puts removed pieces back into their group as ghosts', () => {
    const old = parseMapi(before).doc
    const now = parseMapi(after).doc
    const merged = withRemoved(old, now, diffDocuments(old, now))
    const group = merged.nodes.find((n) => n.id === 'g')!
    expect(group.children.map((n) => n.id)).toEqual(['g.a', 'g.b', 'g.c', 'g.d'])
    expect(merged.edges.some((e) => e.from === 'g.b' && e.to === 'g.c')).toBe(true)
    // The current map itself is untouched.
    expect(now.nodes[0]!.children.map((n) => n.id)).toEqual(['g.a', 'g.b', 'g.d'])
  })

  test('marks the drawing and still overlaps nothing', async () => {
    const r = await renderMap(after, { compareTo: before })
    expect(r.diff?.counts).toEqual({ added: 2, removed: 2, changed: 1 })
    expect(r.svg).toContain('data-id="g.d" data-diff="added"')
    expect(r.svg).toContain('data-id="g.c" data-diff="removed"')
    expect(r.svg).toContain('data-id="g.b" data-diff="changed"')
    expect(r.svg).toMatch(/data-from="g\.b" data-to="g\.c"[^>]*data-diff="removed"/)
    expect(r.errors).toEqual([])
  })

  test('without compareTo nothing is marked', async () => {
    const r = await renderMap(after)
    expect(r.diff).toBeNull()
    expect(r.svg).not.toContain('data-diff')
  })
})

describe('since', () => {
  test('a since line names the earlier version of a box doc', () => {
    const { doc, errors } = parseMapi('kind flow\na: A\ndoc a prompts/v4.txt\nsince a prompts/v3.txt#Rules\n')
    expect(errors.filter((e) => e.level !== 'warning')).toEqual([])
    expect(doc.since).toEqual({ a: { path: 'prompts/v3.txt', section: 'Rules' } })
  })
})
