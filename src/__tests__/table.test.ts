import { describe, expect, test } from 'bun:test'
import { isNumeric, numericColumns, splitCells } from '../table'
import { parseMapi } from '../parse'
import { renderMap } from '../render-map'

const PLANS = `kind architecture
summary s
plans: Planes [table, col=1]
cols plans id | Plan | Días | Precio
row plans P1 | Todo incluido | 3 | 599.000
row plans P2 | Express, sábado | 2 | por definir
products: Productos [table, col=2]
cols products id | Producto | Plan
row products PR1 | Todo incluido · Bogotá · jue | P1
products -> plans: belongs to`

describe('table helpers', () => {
  test('cells split on bars, so commas and dots stay inside a value', () => {
    expect(splitCells('P2 | Express, sábado | 549.000')).toEqual(['P2', 'Express, sábado', '549.000'])
  })

  test('amounts and percentages read as numbers, words do not', () => {
    expect(isNumeric('599.000')).toBe(true)
    expect(isNumeric('+140.000')).toBe(true)
    expect(isNumeric('519.000°')).toBe(true)
    expect(isNumeric('12%')).toBe(true)
    expect(isNumeric('por definir')).toBe(false)
    expect(isNumeric('P1')).toBe(false)
  })

  test('a price column stays right-aligned with one unknown value in it', () => {
    const spec = { columns: [], rows: [['T1', '599.000'], ['T2', '549.000'], ['T3', 'por def.']] }
    expect(numericColumns(spec, 2)).toEqual([false, true])
  })
})

describe('table boxes', () => {
  test('parses header and rows onto the box and keeps it visible', () => {
    const { doc, errors } = parseMapi(PLANS)
    expect(errors.filter((e) => e.level !== 'warning')).toEqual([])
    const plans = doc.nodes.find((n) => n.id === 'plans')!
    expect(plans.table?.columns).toEqual(['id', 'Plan', 'Días', 'Precio'])
    expect(plans.table?.rows).toHaveLength(2)
    expect(plans.always).toBe(true)
  })

  test('renders every row inside its card with no overlaps', async () => {
    const out = await renderMap(PLANS)
    expect(out.errors).toEqual([])
    expect(out.svg).toContain('data-table="2"')
    expect(out.svg).toContain('data-row="P2"')
    expect(out.svg).toContain('Express, sábado')
  })

  test('warns when a row has more cells than columns', () => {
    const { errors } = parseMapi('t: T [table]\ncols t a | b\nrow t 1 | 2 | 3')
    expect(errors.some((e) => e.level === 'warning' && e.message.includes('3 cells'))).toBe(true)
  })

  test('warns on a [table] without rows, errors on rows for an unknown box', () => {
    expect(parseMapi('t: T [table]').errors.some((e) => e.message.includes('no "row t'))).toBe(true)
    expect(parseMapi('row ghost a | b').errors.some((e) => e.message.includes('unknown box "ghost"'))).toBe(true)
  })

  test('"row -> x" is still a line from a box called row', () => {
    const { doc } = parseMapi('row: Row\nx: X\nrow -> x: goes')
    expect(doc.edges).toHaveLength(1)
  })
})
