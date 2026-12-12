import type { Placed, PlacedEdge, PlacedNode } from '../layout'
import { CHIP_FONT, CHIP_LOGO, CHIP_LOGO_GAP, DESC_SIZE, EDGE_LABEL_SIZE, FONT_SIZE, GROUP_ICON, STEP_BADGE, crossingPoints } from '../layout'
import type { Palette, RenderTheme } from './theme'
import { branchColor, paletteFor } from './theme'
import { isSubStep } from '../model'
import { ICON_TILE, ID_SIZE } from '../layout/build'
import { labelOffsetY, roundedRectPath, shapePath } from './shapes'
import { getIcon } from '../icons'
import { textWidth } from '../measure'
import { NOTE_TITLE } from '../docs'
import { drawChart } from '../chart'
import { drawTable } from '../table'
import { drawTree } from '../tree'

const ARROW_LEN = 10

type Stroke = { stroke: string; strokeWidth: number; fill?: string }

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function strokePath(d: string, s: Stroke, dashed: boolean): string {
  const dash = dashed ? ' stroke-dasharray="6 6"' : ''
  return `<path d="${d}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" fill="${s.fill ?? 'none'}"${dash}/>`
}

function polylinePath(pts: Array<[number, number]>): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ')
}

type TextArgs = { text: string; x: number; y: number; size: number; color: string; anchor: string; weight?: number; font?: string }

function textBlock(args: TextArgs): string {
  const lines = args.text.split('\n')
  const lineHeight = args.size * 1.35
  const startY = args.y - ((lines.length - 1) * lineHeight) / 2
  return lines
    .map(
      (line, i) =>
        `<text x="${args.x}" y="${startY + i * lineHeight}" font-size="${args.size}" fill="${args.color}"${args.weight ? ` font-weight="${args.weight}"` : ''}${args.font ? ` font-family="${args.font.replace(/"/g, "'")}"` : ''} ` +
        `text-anchor="${args.anchor}" dominant-baseline="middle">${escapeXml(line)}</text>`,
    )
    .join('')
}

type BoxLabelArgs = { text: string; x: number; y: number; titleSize: number; descSize: number; titleColor: string; descColor: string; weight?: number }

/**
 * A centred box label with a heading: the first line is the title, every line after it
 * a smaller, muted description. One line falls back to a plain title. Must match
 * labelBox() in the layout, or the text spills out of the box.
 */
function boxLabel(a: BoxLabelArgs): string {
  const lines = a.text.split('\n')
  if (lines.length === 1) {
    return textBlock({ text: a.text, x: a.x, y: a.y, size: a.titleSize, color: a.titleColor, anchor: 'middle', weight: a.weight })
  }
  const titleHeight = a.titleSize * 1.35
  const descHeight = a.descSize * 1.35
  const total = titleHeight + (lines.length - 1) * descHeight
  const top = a.y - total / 2
  const line = (text: string, y: number, size: number, color: string, weight?: number): string =>
    `<text x="${a.x}" y="${y}" font-size="${size}" fill="${color}"${weight ? ` font-weight="${weight}"` : ''} text-anchor="middle" dominant-baseline="middle">${escapeXml(text)}</text>`
  const parts = [line(lines[0]!, top + titleHeight / 2, a.titleSize, a.titleColor, a.weight)]
  for (let i = 1; i < lines.length; i++) {
    parts.push(line(lines[i]!, top + titleHeight + (i - 1) * descHeight + descHeight / 2, a.descSize, a.descColor))
  }
  return parts.join('')
}

const STACK_OFFSET = 6
const ID_TAG_H = 15

function drawIdTag(node: PlacedNode, palette: Palette): string {
  const w = node.id.length * ID_SIZE * 0.62 + 12
  const x = node.x + 10
  const y = node.y - ID_TAG_H / 2
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${ID_TAG_H}" rx="${ID_TAG_H / 2}" fill="${palette.background}" stroke="${palette.muted}" stroke-width="0.8"/>` +
    `<text x="${x + w / 2}" y="${y + ID_TAG_H / 2}" font-size="${ID_SIZE}" fill="${palette.muted}" text-anchor="middle" dominant-baseline="middle" font-family="ui-monospace, Menlo, monospace">${escapeXml(node.id)}</text>`
  )
}
const LOGO_PLATE = 26
const LOGO_GAP = 9

function linkIcon(x: number, y: number, palette: Palette): string {
  const s = 9
  const d = `M${x + 4},${y} H${x + s} V${y + s - 4} M${x + s},${y} L${x + 2},${y + 7} M${x},${y + 3} V${y + s} H${x + 6}`
  return `<path d="${d}" stroke="${palette.muted}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`
}

/** Cloud-diagram style: a big logo with the name centred under it, no box around. */
/** The named outline colours a map may use (`[color=…]`), cloud-diagram style. */
const OUTLINE: Record<string, string> = {
  purple: '#8c4fff',
  pink: '#e7157b',
  orange: '#ed7100',
  green: '#7aa116',
  blue: '#147eba',
  gray: '#7d8998',
  red: '#dd344c',
}
const BADGE = 22

/** A numbered marker (`[badge=4]`) in the top-right corner — like a reference diagram's callouts. */
function drawBadge(node: PlacedNode, x: number, y: number): string {
  if (!node.badge) return ''
  return (
    `<rect x="${x}" y="${y}" width="${BADGE}" height="${BADGE}" rx="4" fill="#147eba"/>` +
    `<text x="${x + BADGE / 2}" y="${y + BADGE / 2}" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif">${escapeXml(node.badge)}</text>`
  )
}

function drawIconTile(node: PlacedNode, palette: Palette, showIds: boolean): string {
  const logo = node.icon ? getIcon(node.icon) : null
  const cx = node.x + node.w / 2
  const art = logo
    ? `<svg x="${cx - ICON_TILE / 2}" y="${node.y + 4}" width="${ICON_TILE}" height="${ICON_TILE}" viewBox="0 0 ${logo.width} ${logo.height}" color="${palette.text}">${logo.body}</svg>`
    : `<rect x="${cx - ICON_TILE / 2}" y="${node.y + 4}" width="${ICON_TILE}" height="${ICON_TILE}" rx="10" fill="none" stroke="${palette.muted}"/>`
  const label = textBlock({ text: node.label, x: cx, y: node.y + ICON_TILE + 14 + (node.h - ICON_TILE - 18) / 2, size: FONT_SIZE, color: palette.text, anchor: 'middle', weight: palette.labelWeight })
  const idTag = showIds ? drawIdTag(node, palette) : ''
  const ref = node.cloneOf ? ` data-ref="${escapeXml(node.cloneOf)}"` : ''
  const badge = drawBadge(node, cx + ICON_TILE / 2 + 6, node.y + 4)
  return `<g data-id="${escapeXml(node.id)}"${ref} cursor="pointer">${art + label + idTag + badge}</g>`
}

const NOTE_FONT = 12
const NOTE_FOLD = 12

/** A sticky note: paper with a folded corner, text aligned left like something written. */
function drawNote(node: PlacedNode, palette: Palette, doc: string | null): string {
  const { x, y, w, h } = node
  const f = NOTE_FOLD
  const paper = `M ${x} ${y} H ${x + w - f} L ${x + w} ${y + f} V ${y + h} H ${x} Z`
  const fold = `M ${x + w - f} ${y} V ${y + f} H ${x + w}`
  // The author's title (if any) reads as a heading over the excerpt of the document.
  const lines = node.label.split('\n')
  const titled = lines[0]!.startsWith(NOTE_TITLE)
  const lineHeight = NOTE_FONT * 1.35
  const top = y + h / 2 - ((lines.length - 1) * lineHeight) / 2
  const text = lines
    .map((line, i) => {
      const bold = titled && i === 0
      return `<text x="${x + 14}" y="${top + i * lineHeight}" font-size="${NOTE_FONT}" fill="${palette.text}"${bold ? ' font-weight="600"' : ''} text-anchor="start" dominant-baseline="middle">${escapeXml(bold ? line.slice(NOTE_TITLE.length) : line)}</text>`
    })
    .join('')
  const mark = doc ? ` data-doc="${escapeXml(doc)}"` : ''
  return (
    `<g data-id="${escapeXml(node.id)}"${mark} cursor="pointer">` +
    `<path d="${paper}" fill="${palette.noteFill}" stroke="${palette.noteStroke}" stroke-width="1"/>` +
    `<path d="${fold}" fill="none" stroke="${palette.noteStroke}" stroke-width="1"/>` +
    `${text}${doc ? docIcon(x + w - 22, y + h - 18, palette) : ''}</g>`
  )
}

/** "Has a document" mark: three short lines, bottom-right — click the box to read it. */
function docIcon(x: number, y: number, palette: Palette): string {
  const line = (dy: number, len: number) =>
    `<line x1="${x}" y1="${y + dy}" x2="${x + len}" y2="${y + dy}" stroke="${palette.muted}" stroke-width="1.4" stroke-linecap="round"/>`
  return `<g pointer-events="none">${line(0, 12) + line(4, 12) + line(8, 7)}</g>`
}

/** A chart card: same card as a box, its title top-left, the numbers drawn inside. */
function drawChartBox(node: PlacedNode, palette: Palette, showIds: boolean, doc: string | null): string {
  const card = strokePath(roundedRectPath(node, palette.radius), { stroke: node.color ? OUTLINE[node.color]! : palette.nodeStroke, strokeWidth: 1.2, fill: palette.fill }, node.style === 'dashed')
  const chart = drawChart(node.chart!, node.label, node, {
    text: palette.text,
    muted: palette.muted,
    grid: palette.grid,
    surface: palette.fill,
    series: palette.branches,
    font: palette.font,
  })
  const idTag = showIds ? drawIdTag(node, palette) : ''
  const icon = node.link ? linkIcon(node.x + node.w - 16, node.y + 8, palette) : ''
  const badge = drawBadge(node, node.x + node.w - BADGE - 8, node.y + 8)
  const docMark = doc ? docIcon(node.x + node.w - 22, node.y + 16, palette) : ''
  const link = node.link ? ` data-link="${escapeXml(node.link)}"` : ''
  const docAttr = doc ? ` data-doc="${escapeXml(doc)}"` : ''
  return `<g data-id="${escapeXml(node.id)}" data-chart="${node.chart!.kind}"${docAttr}${link} cursor="pointer"><g filter="url(#soft)">${card}</g>${chart + icon + idTag + badge + docMark}</g>`
}

/** A table card: same card as a box, its title top-left, the rows drawn inside. */
function drawTableBox(node: PlacedNode, palette: Palette, showIds: boolean, doc: string | null): string {
  const card = strokePath(roundedRectPath(node, palette.radius), { stroke: node.color ? OUTLINE[node.color]! : palette.nodeStroke, strokeWidth: 1.2, fill: palette.fill }, node.style === 'dashed')
  const table = drawTable(node.table!, node.label, node, { text: palette.text, muted: palette.muted, grid: palette.grid, font: palette.font })
  const idTag = showIds ? drawIdTag(node, palette) : ''
  const icon = node.link ? linkIcon(node.x + node.w - 16, node.y + 8, palette) : ''
  const badge = drawBadge(node, node.x + node.w - BADGE - 8, node.y + 8)
  const docMark = doc ? docIcon(node.x + node.w - 22, node.y + 16, palette) : ''
  const link = node.link ? ` data-link="${escapeXml(node.link)}"` : ''
  const docAttr = doc ? ` data-doc="${escapeXml(doc)}"` : ''
  return `<g data-id="${escapeXml(node.id)}" data-table="${node.table!.rows.length}"${docAttr}${link} cursor="pointer"><g filter="url(#soft)">${card}</g>${table + icon + idTag + badge + docMark}</g>`
}

/** A tree card: same card as a box, its title top-left, the folder tree drawn inside. */
function drawTreeBox(node: PlacedNode, palette: Palette, showIds: boolean, doc: string | null): string {
  const card = strokePath(roundedRectPath(node, palette.radius), { stroke: node.color ? OUTLINE[node.color]! : palette.nodeStroke, strokeWidth: 1.2, fill: palette.fill }, node.style === 'dashed')
  const tree = drawTree(node.tree!, node.label, node, { text: palette.text, muted: palette.muted, line: palette.muted })
  const idTag = showIds ? drawIdTag(node, palette) : ''
  const icon = node.link ? linkIcon(node.x + node.w - 16, node.y + 8, palette) : ''
  const badge = drawBadge(node, node.x + node.w - BADGE - 8, node.y + 8)
  const docMark = doc ? docIcon(node.x + node.w - 22, node.y + 16, palette) : ''
  const link = node.link ? ` data-link="${escapeXml(node.link)}"` : ''
  const docAttr = doc ? ` data-doc="${escapeXml(doc)}"` : ''
  return `<g data-id="${escapeXml(node.id)}" data-tree="true"${docAttr}${link} cursor="pointer"><g filter="url(#soft)">${card}</g>${tree + icon + idTag + badge + docMark}</g>`
}

function drawNode(node: PlacedNode, palette: Palette, showIds: boolean, branch: string | null, doc: string | null = null): string {
  if (node.style === 'note' && !node.isGroup) return drawNote(node, palette, doc)
  if (node.chart && !node.isGroup) return drawChartBox(node, palette, showIds, doc)
  if (node.table && !node.isGroup) return drawTableBox(node, palette, showIds, doc)
  if (node.tree && !node.isGroup) return drawTreeBox(node, palette, showIds, doc)
  const opts: Stroke = {
    // Reference chips (copies of a shared box) read lighter than the boxes that use them.
    stroke: node.color ? OUTLINE[node.color]! : node.style === 'dashed' || node.attachedTo ? palette.muted : branch ?? palette.nodeStroke,
    strokeWidth: branch ? 1.6 : 1.2,
    fill: node.isGroup ? undefined : palette.fill,
  }
  // Groups are always plain containers; leaves draw the shape that says what they are.
  const shape = node.isGroup ? 'step' : node.shape
  // A collapsed group reads as a stack of cards. Both cards live INSIDE the laid-out
  // box (front shrunk, back offset) so edges meet a real outline, never a gap.
  const inset = node.stacked ? STACK_OFFSET : 0
  const card = { w: node.w - inset, h: node.h - inset }
  const outline = (dx: number) =>
    strokePath(
      shapePath(shape, { x: node.x + dx, y: node.y + dx, ...card }, node.attachedTo ? card.h / 2 : palette.radius),
      opts,
      node.style === 'dashed',
    )
  const stack = node.stacked ? outline(STACK_OFFSET) : ''
  const chip = node.attachedTo !== null
  const shadowed = !node.isGroup && !chip && node.style === 'solid' ? ' filter="url(#soft)"' : ''
  const fontSize = chip ? CHIP_FONT : FONT_SIZE
  const plate = chip ? CHIP_LOGO : LOGO_PLATE
  const plateGap = chip ? CHIP_LOGO_GAP : LOGO_GAP
  const body = node.style === 'text' ? '' : `<g${shadowed}>${outline(0)}</g>`
  if (shape === 'icon' && !node.isGroup) return drawIconTile(node, palette, showIds)
  // Logo + label read as ONE centred unit: plate, fixed gap, then the text.
  const logo = node.icon && !node.isGroup ? getIcon(node.icon) : null
  let textStart: number | null = null
  let logoSvg = ''
  if (logo) {
    const textW = Math.max(...node.label.split('\n').map((l) => textWidth(l, fontSize)))
    const unit = plate + plateGap + textW
    const left = node.x + card.w / 2 - unit / 2
    const cy = node.y + card.h / 2 + labelOffsetY(shape)
    textStart = left + plate + plateGap
    const inset = chip ? 2 : 4
    const inner = plate - inset * 2
    // A small light plate keeps dark logos (Expo, GitHub…) visible on dark themes.
    logoSvg =
      `<rect x="${left}" y="${cy - plate / 2}" width="${plate}" height="${plate}" rx="${chip ? 4 : 7}" fill="${palette.logoPlate}"/>` +
      `<svg x="${left + inset}" y="${cy - inner / 2}" width="${inner}" height="${inner}" viewBox="0 0 ${logo.width} ${logo.height}" color="${palette.logoInk}">${logo.body}</svg>`
  }
  // A group may carry an icon left of its title (AWS Cloud, VPC, a factory…).
  const groupIcon = node.isGroup && node.icon ? getIcon(node.icon) : null
  const titleX = node.x + 16 + (groupIcon ? GROUP_ICON + 6 : 0)
  const groupIconSvg = groupIcon
    ? `<svg x="${node.x + 14}" y="${node.y + 10}" width="${GROUP_ICON}" height="${GROUP_ICON}" viewBox="0 0 ${groupIcon.width} ${groupIcon.height}" color="${palette.text}">${groupIcon.body}</svg>`
    : ''
  // A plain centred box (no logo, not a chip) renders its first line as a title and the
  // rest as a smaller, muted description. Logo boxes and chips keep one uniform text size.
  const titledBox = textStart === null && !chip
  const label = node.isGroup
    ? groupIconSvg + textBlock({ text: node.label, x: titleX, y: node.y + (groupIcon ? 26 : 22), size: FONT_SIZE - 1, color: palette.text, anchor: 'start' })
    : titledBox
      ? boxLabel({
          text: node.label,
          x: node.x + card.w / 2,
          y: node.y + card.h / 2 + labelOffsetY(shape),
          titleSize: fontSize,
          descSize: DESC_SIZE,
          titleColor: palette.text,
          descColor: palette.muted,
          weight: palette.labelWeight,
        })
      : textBlock({
          text: node.label,
          // With a logo the lines align left right after it; otherwise they are centred.
          x: textStart ?? node.x + card.w / 2,
          y: node.y + card.h / 2 + labelOffsetY(shape),
          size: fontSize,
          color: chip ? palette.muted : palette.text,
          anchor: textStart === null ? 'middle' : 'start',
          weight: palette.labelWeight,
        })
  // The id is a small tag sitting ON the top border (its own background), so turning
  // ids on never changes the layout — boxes stay exactly where they were.
  const idTag = showIds && !node.isGroup ? drawIdTag(node, palette) : ''
  const drill = node.drillable ? ' data-drill="1"' : ''
  const link = node.link ? ` data-link="${escapeXml(node.link)}"` : ''
  const ref = node.cloneOf ? ` data-ref="${escapeXml(node.cloneOf)}"` : ''
  // "Opens another map" mark: a small box-with-arrow drawn in the top-right corner.
  const icon = node.link ? linkIcon(node.x + card.w - 16, node.y + 8, palette) : ''
  const badge = drawBadge(node, node.x + card.w - BADGE - 8, node.y + 8)
  // A diamond has no bottom-right corner: its mark sits inside, under the question.
  const docMark =
    doc && !node.isGroup
      ? shape === 'decision'
        ? docIcon(node.x + card.w / 2 - 6, node.y + card.h * 0.7, palette)
        : docIcon(node.x + card.w - 22, node.y + card.h - 14, palette)
      : ''
  const docAttr = doc ? ` data-doc="${escapeXml(doc)}"` : ''
  return `<g data-id="${escapeXml(node.id)}"${drill}${ref}${docAttr} ${link} cursor="pointer">${stack + body + logoSvg + label + icon + idTag + badge + docMark}</g>`
}

function arrowHead(tip: [number, number], from: [number, number], opts: Stroke): string {
  const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0])
  const wing = (offset: number): [number, number] => [
    tip[0] - ARROW_LEN * Math.cos(angle + offset),
    tip[1] - ARROW_LEN * Math.sin(angle + offset),
  ]
  return strokePath(polylinePath([wing(0.45), tip, wing(-0.45)]), opts, false)
}

const HOP_RADIUS = 9
const HOP_HALO = 7

type Hopped = { runs: Array<Array<[number, number]>>; arcs: string[] }

/** Split a polyline at every crossing on its horizontal runs: each hop becomes a semicircle. */
function splitAtHops(pts: Array<[number, number]>, hops: Array<[number, number]>): Hopped {
  const runs: Array<Array<[number, number]>> = [[pts[0]!]]
  const arcs: string[] = []
  pts.slice(1).forEach((b, i) => {
    const a = pts[i]!
    const dir = Math.sign(b[0] - a[0])
    const onRun =
      Math.abs(a[1] - b[1]) < 1
        ? hops
            .filter((h) => Math.abs(h[1] - a[1]) < 1 && (h[0] - a[0]) * dir > HOP_RADIUS && (b[0] - h[0]) * dir > HOP_RADIUS)
            .sort((p, q) => (p[0] - q[0]) * dir)
        : []
    for (const h of onRun) {
      const start: [number, number] = [h[0] - HOP_RADIUS * dir, h[1]]
      const end: [number, number] = [h[0] + HOP_RADIUS * dir, h[1]]
      runs[runs.length - 1]!.push(start)
      arcs.push(`M${start[0]},${start[1]} A${HOP_RADIUS},${HOP_RADIUS} 0 0 ${dir > 0 ? 1 : 0} ${end[0]},${end[1]}`)
      runs.push([end])
    }
    runs[runs.length - 1]!.push(b)
  })
  return { runs, arcs }
}

type EdgeDraw = { edge: PlacedEdge; palette: Palette; hops: Array<[number, number]>; hasStory: boolean }

/** The numbered story is drawn bold; unnumbered context edges recede (thin, muted). */
function drawEdge({ edge, palette, hops, hasStory }: EdgeDraw): string {
  if (edge.points.length < 2) return ''
  const isContext = hasStory && (edge.step === null || isSubStep(edge.step))
  const branch = branchColor(palette, edge.step)
  const opts: Stroke = {
    stroke: isContext ? palette.muted : branch ?? palette.stroke,
    strokeWidth: isContext ? 0.8 : hasStory ? 1.8 : 1.1,
  }
  const dashed = edge.kind === 'dashed'
  const pts = edge.points
  const { runs, arcs } = splitAtHops(pts, hops)
  let out = runs.map((run) => strokePath(polylinePath(run), opts, dashed)).join('')
  // The halo (background-coloured, wider) cuts the line underneath so the hop clearly
  // passes OVER it instead of reading as a junction.
  for (const d of arcs) {
    out += `<path d="${d}" stroke="${palette.background}" stroke-width="${HOP_HALO}" fill="none"/>`
    out += `<path d="${d}" stroke="${opts.stroke}" stroke-width="${opts.strokeWidth}" fill="none" stroke-linecap="round"/>`
  }
  out += arrowHead(pts[pts.length - 1]!, pts[pts.length - 2]!, opts)
  if (edge.kind === 'both') out += arrowHead(pts[0]!, pts[1]!, opts)
  if (edge.labelBox) out += drawEdgeLabel(edge, palette, isContext)
  // Invisible wide stroke: a thin line is hard to click otherwise.
  const hit = `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke"/>`
  const step = edge.step ? ` data-step="${escapeXml(edge.step)}"` : ''
  const label = edge.step && edge.label ? ` data-label="${escapeXml(edge.label)}"` : ''
  return `<g data-from="${escapeXml(edge.from)}" data-to="${escapeXml(edge.to)}"${step}${label} cursor="pointer">${hit}${out}</g>`
}

function drawEdgeLabel(edge: PlacedEdge, palette: Palette, isContext: boolean): string {
  const b = edge.labelBox!
  let out = ''
  let textX = b.x
  if (edge.step !== null) {
    // A step from the outer story is shown as ↑5 so it never reads as this level's own 5.
    const shown = edge.outer ? `↑${edge.step}` : edge.step
    const w = STEP_BADGE + (shown.length - 1) * 8
    const cy = b.y + b.h / 2
    const fill = isContext ? palette.muted : branchColor(palette, edge.step) ?? palette.stroke
    // Outer-story steps and context sub-steps are outlined; own story steps are solid.
    const outlined = edge.outer || isContext
    const pill = outlined
      ? `fill="${palette.background}" stroke="${fill}" stroke-width="1.5"`
      : `fill="${fill}"`
    out += `<rect x="${b.x + 0.75}" y="${cy - STEP_BADGE / 2 + 0.75}" width="${w - 1.5}" height="${STEP_BADGE - 1.5}" rx="${STEP_BADGE / 2}" ${pill}/>`
    const numberColor = outlined ? fill : palette.background
    out += textBlock({ text: shown, x: b.x + w / 2, y: cy + 1, size: EDGE_LABEL_SIZE, color: numberColor, anchor: 'middle', weight: 600 })
    textX += w + 6
  }
  if (edge.label && edge.step === null) {
    // Inline label: a background pill cuts the line so the text sits cleanly on it.
    out += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.h / 2}" fill="${palette.background}"/>`
    out += textBlock({ text: edge.label, x: b.x + b.w / 2, y: b.y + b.h / 2, size: EDGE_LABEL_SIZE, color: palette.muted, anchor: 'middle' })
    return out
  }
  if (edge.label) {
    const color = isContext ? palette.muted : palette.text
    out += textBlock({ text: edge.label, x: textX, y: b.y + b.h / 2, size: EDGE_LABEL_SIZE, color, anchor: 'start' })
  }
  return out
}

/** A soft plate behind a box and its reference chips, so the chips read as "this box uses…". */
function drawUsePlates(placed: Placed, palette: Palette): string {
  const owners = [...new Set(placed.nodes.flatMap((n) => (n.attachedTo ? [n.attachedTo] : [])))]
  return owners
    .map((id) => {
      const members = placed.nodes.filter((n) => n.id === id || n.attachedTo === id)
      const pad = 10
      const x = Math.min(...members.map((n) => n.x)) - pad
      const y = Math.min(...members.map((n) => n.y)) - pad
      const w = Math.max(...members.map((n) => n.x + n.w)) - x + pad
      const h = Math.max(...members.map((n) => n.y + n.h)) - y + pad
      const plate = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${palette.radius + 6}" fill="${palette.grid}" fill-opacity="0.7"/>`
      return plate + drawUseTree(placed.nodes.find((n) => n.id === id)!, members.filter((n) => n.id !== id), palette)
    })
    .join('')
}

const TREE_ARROW = 4

/**
 * Short lines INSIDE the plate: from the box's side to a spine, one branch into each chip —
 * the "uses" relation stays visible without lines wandering across the map.
 */
function drawUseTree(owner: PlacedNode, chips: PlacedNode[], palette: Palette): string {
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${palette.muted}" stroke-width="1.1"/>`
  const head = (x: number, y: number, dir: 1 | -1) =>
    `<path d="M${x - dir * TREE_ARROW * 1.4},${y - TREE_ARROW} L${x},${y} L${x - dir * TREE_ARROW * 1.4},${y + TREE_ARROW}" fill="none" stroke="${palette.muted}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>`
  const midY = owner.y + owner.h / 2
  const side = (cs: PlacedNode[], dir: 1 | -1) => {
    if (cs.length === 0) return ''
    const from = dir === 1 ? owner.x + owner.w : owner.x
    const spine = from + dir * 16
    const ys = cs.map((c) => c.y + c.h / 2)
    let out = line(from, midY, spine, midY) + line(spine, Math.min(midY, ...ys), spine, Math.max(midY, ...ys))
    for (const c of cs) {
      const cy = c.y + c.h / 2
      const edge = dir === 1 ? c.x : c.x + c.w
      out += line(spine, cy, edge, cy) + head(edge, cy, dir)
    }
    return out
  }
  return side(chips.filter((c) => c.x >= owner.x + owner.w), 1) + side(chips.filter((c) => c.x + c.w <= owner.x), -1)
}

function drawLanes(placed: Placed, palette: Palette): string {
  return placed.lanes
    .map((lane) => {
      const frame = strokePath(roundedRectPath(lane.box, palette.radius + 4), { stroke: palette.muted, strokeWidth: 1 }, true)
      const title = textBlock({ text: lane.name, x: lane.box.x + 16, y: lane.box.y + 16, size: FONT_SIZE - 1, color: palette.muted, anchor: 'start' })
      return frame + title
    })
    .join('')
}

function drawBands(placed: Placed, palette: Palette): string {
  return placed.bands
    .map((band) => {
      const label = textBlock({ text: band.name, x: placed.width - 200, y: band.top + 12, size: FONT_SIZE, color: palette.text, anchor: 'start' })
      if (band.dividerY === null) return label
      const y = band.dividerY
      return label + strokePath(`M40,${y} L${placed.width - 20},${y}`, { stroke: palette.muted, strokeWidth: 0.8 }, true)
    })
    .join('')
}

/** A box takes a path's colour when every story edge touching it is on that one path. */
function nodeBranch(placed: Placed, id: string, palette: Palette): string | null {
  const touching = placed.edges.filter((e) => e.step !== null && !isSubStep(e.step) && (e.from === id || e.to === id))
  const colours = new Set(touching.map((e) => branchColor(palette, e.step)))
  if (touching.length === 0 || colours.size !== 1) return null
  return [...colours][0] ?? null
}

const LEGEND_SWATCH = 18
const LEGEND_ROW = 30
const LEGEND_GAP = 36

/** Rows of legend items that fit the canvas width, left to right. */
function legendRows(placed: Placed): { color: string; text: string; x: number }[][] {
  const rows: { color: string; text: string; x: number }[][] = []
  let x = 60
  for (const item of placed.legend) {
    const w = LEGEND_SWATCH + 10 + textWidth(item.text, FONT_SIZE - 1)
    if (rows.length === 0 || (x + w > placed.width - 40 && x > 60)) {
      rows.push([])
      x = 60
    }
    rows[rows.length - 1]!.push({ ...item, x })
    x += w + LEGEND_GAP
  }
  return rows
}

/** The legend sits under everything else, so it can never cover a box or a line. */
function drawLegend(rows: ReturnType<typeof legendRows>, top: number, palette: Palette): string {
  return rows
    .flatMap((row, r) =>
      row.map((item) => {
        const cy = top + r * LEGEND_ROW + LEGEND_ROW / 2
        const swatch = strokePath(roundedRectPath({ x: item.x, y: cy - LEGEND_SWATCH / 2, w: LEGEND_SWATCH, h: LEGEND_SWATCH }, 4), { stroke: OUTLINE[item.color]!, strokeWidth: 2, fill: palette.fill }, false)
        const text = textBlock({ text: item.text, x: item.x + LEGEND_SWATCH + 10, y: cy, size: FONT_SIZE - 1, color: palette.text, anchor: 'start' })
        return `<g data-legend="${item.color}">${swatch}${text}</g>`
      }),
    )
    .join('')
}

export type RenderOptions = {
  theme: RenderTheme
  background?: boolean
  /** Print each box's id under its label so a screenshot maps straight to the source. */
  showIds?: boolean
  /** Ids that have a `doc` (full or short form); their boxes get the document mark. */
  docIds?: Set<string>
}

export function renderSvg(placed: Placed, options: RenderOptions): string {
  const p = paletteFor(options.theme)
  const docOf = (id: string): string | null => {
    const ids = options.docIds
    if (!ids) return null
    const short = id.split('.').pop()!
    return ids.has(id) ? id : ids.has(short) ? short : null
  }
  const background =
    options.background === false
      ? ''
      : `<rect width="100%" height="100%" fill="${p.background}"/><rect width="100%" height="100%" fill="url(#grid)"/>`
  const legend = legendRows(placed)
  const legendTop = placed.height
  const { width } = placed
  const height = placed.height + (legend.length > 0 ? legend.length * LEGEND_ROW + 30 : 0)
  const grid =
    `<defs><pattern id="grid" width="${p.gridSize}" height="${p.gridSize}" patternUnits="userSpaceOnUse">` +
    `<path d="M ${p.gridSize} 0 L 0 0 0 ${p.gridSize}" fill="none" stroke="${p.grid}" stroke-width="1"/></pattern>` +
    `<filter id="soft" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000" flood-opacity="${options.theme === 'dark' ? 0.5 : 0.08}"/></filter></defs>`
  const title = placed.title
    ? textBlock({ text: placed.title, x: 60, y: 56, size: 26, color: p.text, anchor: 'start', weight: 700, font: p.titleFont })
    : ''
  const hops = crossingPoints(placed.edges)
  const hasStory = placed.edges.some((e) => e.step !== null && !e.outer && !isSubStep(e.step))
  const groups = placed.nodes.filter((n) => n.isGroup)
  const leaves = placed.nodes.filter((n) => !n.isGroup)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="${p.font.replace(/"/g, "'")}">`,
    grid,
    background,
    title,
    drawBands(placed, p),
    drawLanes(placed, p),
    drawUsePlates(placed, p),
    ...groups.map((n) => drawNode(n, p, options.showIds ?? false, null, docOf(n.id))),
    // Edges that hop over others are drawn last so their hop sits on top.
    ...placed.edges
      .map((e, i) => ({ i, hopsAt: hops.filter((h) => h.edge === i).map((h) => h.at) }))
      .sort((p, q) => p.hopsAt.length - q.hopsAt.length)
      .map(({ i, hopsAt }) => drawEdge({ edge: placed.edges[i]!, palette: p, hops: hopsAt, hasStory })),
    ...leaves.map((n) => drawNode(n, p, options.showIds ?? false, nodeBranch(placed, n.id, p), docOf(n.id))),
    drawLegend(legend, legendTop, p),
    '</svg>',
  ].join('')
}
