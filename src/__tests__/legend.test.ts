import { describe, expect, test } from 'bun:test'
import { parseMapi } from '../parse'
import { renderMap } from '../render-map'

const aboutColours = (errors: { message: string }[]) =>
  errors.map((e) => e.message).filter((m) => m.startsWith('legend') || m.includes('not in the legend'))

const OWNERS = `kind flow
summary s
legend purple IaC executionBot
legend green IaC flujo_requerimientos
a: Enviar corrida [color=purple]
b: Tabla de corridas [color=green]
1 a -> b: crea la fila`

describe('legend', () => {
  test('keeps one entry per colour, in source order', () => {
    const { doc, errors } = parseMapi(OWNERS)
    expect(errors.filter((e) => e.level !== 'warning')).toEqual([])
    expect(doc.legend.map((e) => [e.color, e.text])).toEqual([
      ['purple', 'IaC executionBot'],
      ['green', 'IaC flujo_requerimientos'],
    ])
  })

  test('rejects an unknown or repeated colour', () => {
    const { errors } = parseMapi('legend teal Algo\nlegend blue Uno\nlegend blue Dos\nx: X [color=blue]')
    expect(aboutColours(errors)).toEqual([
      'legend: unknown color "teal" (purple | pink | orange | green | blue | gray | red)',
      'legend: "blue" is already explained',
    ])
  })

  test('warns about a colour it does not explain and one no box uses', () => {
    const { errors } = parseMapi('legend purple Uno\nlegend red Dos\nx: X [color=purple]\ny: Y [color=blue]')
    expect(aboutColours(errors)).toEqual([
      'legend: no box uses "red"',
      'y: color "blue" is not in the legend',
    ])
  })

  test('a map without a legend never warns about colours', () => {
    const { errors } = parseMapi('x: X [color=purple]')
    expect(aboutColours(errors)).toEqual([])
  })

  test('a line from a box called legend is still a line', () => {
    const { doc } = parseMapi('legend: Leyenda\nx: X\nlegend -> x: va')
    expect(doc.legend).toEqual([])
    expect(doc.edges).toHaveLength(1)
  })

  test('is drawn under the map, below every box', async () => {
    const out = await renderMap(OWNERS)
    expect(out.errors).toEqual([])
    expect(out.svg).toContain('data-legend="purple"')
    expect(out.svg).toContain('IaC flujo_requerimientos')
    const svgHeight = Number(out.svg.match(/height="([\d.]+)"/)![1])
    expect(svgHeight).toBeGreaterThan(out.placed.height)
    expect(out.placement).toContain('legend: purple = IaC executionBot · green = IaC flujo_requerimientos')
  })
})
