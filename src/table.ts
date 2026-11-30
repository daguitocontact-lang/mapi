import { textWidth } from './measure'

/**
 * Tables: a box that draws rows instead of a label — a catalogue, a price sheet, the rows a
 * database holds — so business data sits on the map next to the boxes that use it.
 *   plans: Planes [table]
 *   cols plans id | Plan | Días
 *   row plans P1 | Todo incluido | 3
 *   row plans P2 | Express | 2
 * Cells are separated by `|` so a value may carry commas and dots (549.000, «PR1, PR4»).
 * Pure (no node:fs) — the parser and the renderer also run in browsers.
 */
export type TableSpec = {
  columns: string[]
  rows: string[][]
}

/** `a | b | c` → ['a', 'b', 'c']. */
export function splitCells(raw: string): string[] {
  return raw.split('|').map((c) => c.trim())
}

/** Numbers and amounts read right-aligned, like a spreadsheet: 599.000 · +30.000 · 12% · $45. */
export function isNumeric(cell: string): boolean {
  return /^[+\-−]?[$€£]?\s?\d[\d.,]*\s?(?:k|K|M|%|USD|COP)?[°?]?$/.test(cell)
}

/** A column reads right-aligned when most of its filled cells are numbers, so one «por definir»
 *  in a price column doesn't break its alignment. */
export function numericColumns(spec: TableSpec, n: number): boolean[] {
  return Array.from({ length: n }, (_, i) => {
    const filled = spec.rows.map((r) => r[i] ?? '').filter(Boolean)
    return filled.length > 0 && filled.filter(isNumeric).length * 2 >= filled.length
  })
}

/** A trailing `°` or `?` marks a value still to confirm: drawn muted. */
export function isTentative(cell: string): boolean {
  return /[°?]$/.test(cell)
}

// ---- Size: the layout reserves exactly what the renderer draws. --------------------------

export const TABLE_TITLE_SIZE = 14
export const TABLE_TEXT = 12
const HEAD_TEXT = 11
const PAD = 16
const CELL_X = 10
const ROW_H = 26
const HEAD_H = 26

function titleHeight(label: string): number {
  return label.split('\n').length * TABLE_TITLE_SIZE * 1.35 + 14
}

function titleWidth(label: string): number {
  return Math.max(...label.split('\n').map((l) => textWidth(l, TABLE_TITLE_SIZE)))
}

/** The id column (first) is drawn semibold: Inter Medium metrics plus a little room. */
function cellWidth(cell: string, col: number): number {
  return textWidth(cell, TABLE_TEXT) * (col === 0 ? 1.04 : 1)
}

export function columnWidths(spec: TableSpec): number[] {
  const n = Math.max(spec.columns.length, ...spec.rows.map((r) => r.length))
  return Array.from({ length: n }, (_, i) =>
    Math.ceil(
      Math.max(
        textWidth(spec.columns[i] ?? '', HEAD_TEXT),
        ...spec.rows.map((r) => cellWidth(r[i] ?? '', i)),
        12,
      ) + CELL_X * 2,
    ),
  )
}

export function tableSize(spec: TableSpec, label: string): { width: number; height: number } {
  const body = columnWidths(spec).reduce((a, b) => a + b, 0)
  const head = spec.columns.length > 0 ? HEAD_H : 0
  return {
    width: Math.max(body, titleWidth(label), 120) + PAD * 2,
    height: titleHeight(label) + head + spec.rows.length * ROW_H + PAD - 4,
  }
}

// ---- Drawing ---------------------------------------------------------------------------

export type TableColors = { text: string; muted: string; grid: string; font: string }

type Box = { x: number; y: number; w: number; h: number }

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const r1 = (n: number) => Math.round(n * 10) / 10

function cell(x: number, y: number, s: string, size: number, color: string, o: { anchor?: string; weight?: number } = {}): string {
  const w = o.weight ? ` font-weight="${o.weight}"` : ''
  return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" fill="${color}"${w} text-anchor="${o.anchor ?? 'start'}" dominant-baseline="middle">${esc(s)}</text>`
}

/** Title + header + rows inside the box the layout reserved (the card is drawn by the caller).
 *  Each row is its own `<g data-row>` so the viewer can point at one. */
export function drawTable(spec: TableSpec, label: string, box: Box, c: TableColors): string {
  const lines = label.split('\n')
  let out = lines
    .map((l, i) => cell(box.x + PAD, box.y + PAD + 4 + i * TABLE_TITLE_SIZE * 1.35, l, TABLE_TITLE_SIZE, c.text, { weight: 600 }))
    .join('')
  const widths = columnWidths(spec)
  const left = box.x + PAD
  const right = box.x + box.w - PAD
  const xs = widths.reduce<number[]>((acc, w, i) => [...acc, (acc[i] ?? left) + w], [left])
  // The last column takes whatever the title made wider, so the right edge stays flush.
  const colLeft = (i: number) => xs[i]!
  const colRight = (i: number) => (i === widths.length - 1 ? right : xs[i + 1]!)
  let y = box.y + titleHeight(label)

  const numeric = numericColumns(spec, widths.length)
  if (spec.columns.length > 0) {
    spec.columns.forEach((name, i) => {
      const alignRight = numeric[i]!
      const x = alignRight ? colRight(i) - CELL_X : colLeft(i) + CELL_X
      out += cell(x, y + HEAD_H / 2, name, HEAD_TEXT, c.muted, { anchor: alignRight ? 'end' : 'start', weight: 500 })
    })
    y += HEAD_H
    out += `<line x1="${left}" y1="${r1(y)}" x2="${right}" y2="${r1(y)}" stroke="${c.text}" stroke-opacity="0.25" stroke-width="1"/>`
  }

  spec.rows.forEach((row, r) => {
    let g = ''
    if (r > 0) g += `<line x1="${left}" y1="${r1(y)}" x2="${right}" y2="${r1(y)}" stroke="${c.grid}" stroke-width="1"/>`
    row.forEach((value, i) => {
      if (i >= widths.length || !value) return
      const alignRight = numeric[i]!
      const x = alignRight ? colRight(i) - CELL_X : colLeft(i) + CELL_X
      const color = isTentative(value) ? c.muted : c.text
      g += cell(x, y + ROW_H / 2, value, TABLE_TEXT, color, { anchor: alignRight ? 'end' : 'start', weight: i === 0 ? 600 : undefined })
    })
    out += `<g data-row="${esc(row[0] ?? String(r))}">${g}</g>`
    y += ROW_H
  })
  return out
}
