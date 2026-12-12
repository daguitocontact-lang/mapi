import { describe, expect, test } from 'bun:test'
import { parseMapi } from '../parse'
import { renderMap } from '../render-map'
import { buildTree, treeRows, treeSize } from '../tree'

const MAP = `kind flow
title Cambios
iac: Cambios del reporte [tree]
lambda: Lambda de subida
tree iac repo/transversal/s3.tf: CORS y política
tree iac repo/transversal/locals.tf
tree iac repo/inbox/s3.tf: aviso
tree iac repo/anl-reporte-nlp/
1 lambda -> iac: firma la subida
`

describe('buildTree', () => {
  test('shares the folders of several paths and keeps the written order', () => {
    const { roots } = buildTree(['repo/a/x.tf', 'repo/b/y.tf', 'repo/a/z.tf'])

    expect(roots.map((r) => r.name)).toEqual(['repo'])
    expect(roots[0]!.children.map((c) => c.name)).toEqual(['a', 'b'])
    expect(roots[0]!.children[0]!.children.map((c) => c.name)).toEqual(['x.tf', 'z.tf'])
  })

  test('reads the note after ": " and a trailing / as a folder', () => {
    const { roots } = buildTree(['repo/s3.tf: CORS: GET y PUT', 'repo/empty/'])
    const [file, folder] = roots[0]!.children

    expect(file).toMatchObject({ name: 's3.tf', note: 'CORS: GET y PUT', folder: false })
    expect(folder).toMatchObject({ name: 'empty', note: null, folder: true })
  })

  test('a path that later gets children becomes a folder', () => {
    const { roots } = buildTree(['repo/a', 'repo/a/b.tf'])

    expect(roots[0]!.children[0]!.folder).toBe(true)
  })
})

describe('tree box', () => {
  test('the parser joins the tree lines to their box', () => {
    const { doc, errors } = parseMapi(MAP)
    const box = doc.nodes.find((n) => n.id === 'iac')!

    expect(errors.filter((e) => e.level !== 'warning')).toEqual([])
    expect(treeRows(box.tree!).map((r) => `${r.depth}:${r.entry.name}`)).toEqual([
      '0:repo',
      '1:transversal',
      '2:s3.tf',
      '2:locals.tf',
      '1:inbox',
      '2:s3.tf',
      '1:anl-reporte-nlp',
    ])
  })

  test('the box is as tall as its rows', () => {
    const one = treeSize(buildTree(['a.tf']), 'T')
    const three = treeSize(buildTree(['a.tf', 'b.tf', 'c.tf']), 'T')

    expect(three.height - one.height).toBe(44)
  })

  test('draws every entry, its note and the rails, with nothing on top of anything', async () => {
    const r = await renderMap(MAP)

    expect(r.errors).toEqual([])
    expect(r.svg).toContain('data-tree="true"')
    expect(r.svg).toContain('data-path="repo/inbox/s3.tf"')
    expect(r.svg).toContain('>transversal/<')
    expect(r.svg).toContain('>aviso<')
  })

  test('a tree line for an unknown box is an error', () => {
    const { errors } = parseMapi('kind flow\na: A\ntree nope x/y.tf\n')

    expect(errors.some((e) => e.message.includes('unknown box "nope"'))).toBe(true)
  })

  test('a box cannot draw a table and a tree', () => {
    const { errors } = parseMapi('kind flow\na: A [table]\nrow a 1 | 2\ntree a x/y.tf\n')

    expect(errors.some((e) => e.message.includes('a chart, a table or a tree'))).toBe(true)
  })
})
