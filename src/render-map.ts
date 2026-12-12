import type { DocRef, MapDocument, ParseError } from './model'
import type { MapView } from './focus'
import type { Placed } from './layout'
import type { RenderTheme } from './render/theme'
import { describePlacement } from './describe'
import { diffDocuments, markSvg, withRemoved, type MapDiff } from './diff'
import { markDocBoxes, resolveNotes } from './docs'
import { viewDocument } from './focus'
import { layoutMap } from './layout'
import { parseMapi } from './parse'
import { renderSvg } from './render/svg'

export type RenderOptions = {
  theme?: RenderTheme
  /** Drill into this group/box id (null = the whole map). */
  focus?: string | null
  /** Show the technical detail (stores, services) as well as the essentials. */
  context?: boolean
  /** Draw each box id as a small tag (handy for screenshots and for pointing at things). */
  showIds?: boolean
  /** Paint the page background (off when the viewer draws its own infinite canvas). */
  background?: boolean
  /** Reads the text a `doc` line points at; fills `[note]` boxes with an excerpt of it. */
  readDoc?: (ref: DocRef) => string | null
  /** An older version of the map: what was added, removed or changed since then is highlighted. */
  compareTo?: string | null
  /** Boxes whose document (`doc`) changed since the compared version: drawn as changed. */
  changedDocs?: string[]
}

export type RenderedMap = {
  doc: MapDocument
  view: MapView
  placed: Placed
  svg: string
  /** The placement text: ruler cells, line routes, lengths, bends, crossings. */
  placement: string
  /** Parse errors and overlaps — anything drawn on top of anything is an error. */
  errors: ParseError[]
  warnings: ParseError[]
  /** Set when compareTo was given: what changed since that version. */
  diff: MapDiff | null
}

/** The one pipeline every surface uses (viewer, MCP, CLI): text → layout → SVG + placement. */
export async function renderMap(source: string, options: RenderOptions = {}): Promise<RenderedMap> {
  const theme = options.theme ?? 'light'
  const parsed = parseMapi(source)
  let diff: MapDiff | null = null
  if (options.compareTo != null) {
    const before = parseMapi(options.compareTo).doc
    diff = diffDocuments(before, parsed.doc)
    parsed.doc = withRemoved(before, parsed.doc, diff)
  }
  if (options.changedDocs?.length) {
    diff ??= { nodes: {}, edges: {}, counts: { added: 0, removed: 0, changed: 0 } }
    for (const id of options.changedDocs) {
      if (diff.nodes[id]) continue
      diff.nodes[id] = 'changed'
      diff.counts.changed++
    }
  }
  const noteWarnings = options.readDoc ? resolveNotes(parsed.doc, options.readDoc) : []
  markDocBoxes(parsed.doc)
  const view = viewDocument(parsed.doc, { focusId: options.focus ?? null, context: options.context ?? false })
  const placed = await layoutMap(view.doc, { drillable: view.drillable, showIds: options.showIds ?? false })
  const drawn = renderSvg(placed, {
    theme,
    background: options.background ?? true,
    showIds: options.showIds ?? false,
    docIds: new Set(Object.keys(parsed.doc.docs)),
  })
  const svg = diff ? markSvg(drawn, diff, placed.edges) : drawn
  const overlaps: ParseError[] = placed.overlaps.map((o) => ({ line: 0, message: `overlap ${o.kind}: ${o.a} × ${o.b}` }))
  const all = [...parsed.errors, ...noteWarnings, ...overlaps]
  return {
    doc: parsed.doc,
    view,
    placed,
    svg,
    placement: describePlacement(placed),
    errors: all.filter((e) => e.level !== 'warning'),
    warnings: all.filter((e) => e.level === 'warning'),
    diff,
  }
}
