import { textWidth } from './measure'

/**
 * Trees: a box that draws a folder tree, like `tree` on Linux — the files a change touches,
 * the layout of a repo or a bucket — next to the boxes that use them.
 *   cambios: Cambios del reporte [tree]
 *   tree cambios iac/transversal/s3.tf: CORS y política
 *   tree cambios iac/inbox/s3.tf: aviso a la lanzadora
 *   tree cambios iac/anl-reporte-nlp/
 * Each line is a path; folders shared by several paths are drawn once. A trailing `/` marks a
 * folder with nothing listed under it. Text after `: ` is that entry's note.
 * Pure (no node:fs) — the parser and the renderer also run in browsers.
 */
export type TreeEntry = {
  name: string
  note: string | null
  folder: boolean
  children: TreeEntry[]
}

export type TreeSpec = { roots: TreeEntry[] }

const NOTE_SEPARATOR = ': '

/** `a/b/c.tf: note` → the path's parts, whether it ends in a folder, and the note. */
function splitLine(raw: string): { parts: string[]; folder: boolean; note: string | null } {
  const at = raw.indexOf(NOTE_SEPARATOR)
  const path = (at < 0 ? raw : raw.slice(0, at)).trim()
  const note = at < 0 ? null : raw.slice(at + NOTE_SEPARATOR.length).trim() || null
  return { parts: path.split('/').map((p) => p.trim()).filter(Boolean), folder: path.endsWith('/'), note }
}

/** Joins the paths into one tree, in the order they were written. */
export function buildTree(lines: string[]): TreeSpec {
  const roots: TreeEntry[] = []
  for (const raw of lines) {
    const { parts, folder, note } = splitLine(raw)
    let level = roots
    parts.forEach((name, i) => {
      const last = i === parts.length - 1
      let entry = level.find((e) => e.name === name)
      if (!entry) {
        entry = { name, note: null, folder: !last || folder, children: [] }
        level.push(entry)
      }
      if (!last) entry.folder = true
      if (last && note) entry.note = note
      if (last && folder) entry.folder = true
      level = entry.children
    })
  }
  return { roots }
}

/** One drawn line: its depth, the entry, and which of its ancestors still have siblings below. */
type TreeRow = { depth: number; entry: TreeEntry; parentRow: number | null }

export function treeRows(spec: TreeSpec): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (entries: TreeEntry[], depth: number, parentRow: number | null) => {
    for (const entry of entries) {
      const index = rows.length
      rows.push({ depth, entry, parentRow })
      walk(entry.children, depth + 1, index)
    }
  }
  walk(spec.roots, 0, null)
  return rows
}

/** `transversal/` for a folder, the plain name for a file. */
export function shownName(entry: TreeEntry): string {
  return entry.folder ? `${entry.name}/` : entry.name
}

// ---- Size: the layout reserves exactly what the renderer draws. --------------------------

export const TREE_TITLE_SIZE = 14
export const TREE_TEXT = 12
const PAD = 16
const ROW_H = 22
const INDENT = 18
const NOTE_GAP = 10

function titleHeight(label: string): number {
  return label.split('\n').length * TREE_TITLE_SIZE * 1.35 + 10
}

function titleWidth(label: string): number {
  return Math.max(...label.split('\n').map((l) => textWidth(l, TREE_TITLE_SIZE)))
}

/** Folders are drawn semibold: Inter Medium metrics plus a little room. */
function nameWidth(entry: TreeEntry): number {
  return textWidth(shownName(entry), TREE_TEXT) * (entry.folder ? 1.06 : 1)
}

function rowWidth(row: TreeRow): number {
  const note = row.entry.note ? NOTE_GAP + textWidth(row.entry.note, TREE_TEXT) : 0
  return row.depth * INDENT + nameWidth(row.entry) + note
}

export function treeSize(spec: TreeSpec, label: string): { width: number; height: number } {
  const rows = treeRows(spec)
  return {
    width: Math.ceil(Math.max(titleWidth(label), ...rows.map(rowWidth), 120) + PAD * 2),
    height: Math.ceil(titleHeight(label) + rows.length * ROW_H + PAD - 6),
  }
}

// ---- Drawing ---------------------------------------------------------------------------

export type TreeColors = { text: string; muted: string; line: string }

type Box = { x: number; y: number; w: number; h: number }

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const r1 = (n: number) => Math.round(n * 10) / 10

function text(x: number, y: number, s: string, size: number, color: string, weight?: number): string {
  const w = weight ? ` font-weight="${weight}"` : ''
  return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" fill="${color}"${w} dominant-baseline="middle">${esc(s)}</text>`
}

function line(x1: number, y1: number, x2: number, y2: number, color: string): string {
  return `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${color}" stroke-width="1"/>`
}

/** Title + the tree inside the box the layout reserved (the card is drawn by the caller).
 *  Each entry is its own `<g data-path>` so the viewer can point at one. */
export function drawTree(spec: TreeSpec, label: string, box: Box, c: TreeColors): string {
  let out = label
    .split('\n')
    .map((l, i) => text(box.x + PAD, box.y + PAD + 4 + i * TREE_TITLE_SIZE * 1.35, l, TREE_TITLE_SIZE, c.text, 600))
    .join('')
  const rows = treeRows(spec)
  const left = box.x + PAD
  const top = box.y + titleHeight(label)
  const centre = (i: number) => top + i * ROW_H + ROW_H / 2
  // The vertical rail of a folder sits under its name and ends at its last child's elbow.
  const railX = (depth: number) => left + depth * INDENT + 5
  const lastChild = new Map<number, number>()
  rows.forEach((row, i) => row.parentRow !== null && lastChild.set(row.parentRow, i))
  for (const [parent, last] of lastChild) {
    out += line(railX(rows[parent]!.depth), centre(parent) + 7, railX(rows[parent]!.depth), centre(last), c.line)
  }
  const paths: string[] = []
  rows.forEach((row, i) => {
    paths[row.depth] = row.entry.name
    const x = left + row.depth * INDENT
    let g = ''
    if (row.depth > 0) g += line(railX(row.depth - 1), centre(i), x - 3, centre(i), c.line)
    g += text(x, centre(i), shownName(row.entry), TREE_TEXT, c.text, row.entry.folder ? 600 : undefined)
    if (row.entry.note) g += text(x + nameWidth(row.entry) + NOTE_GAP, centre(i), row.entry.note, TREE_TEXT, c.muted)
    out += `<g data-path="${esc(paths.slice(0, row.depth + 1).join('/'))}">${g}</g>`
  })
  return out
}
