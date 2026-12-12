import type { MapDocument, MapEdge, MapNode } from './model'

/**
 * What changed between two versions of a map, git-style: boxes and lines that were
 * added, removed or changed. Removed pieces are put back into the drawing as ghosts
 * so the reader sees them where they used to be.
 */
export type DiffMark = 'added' | 'removed' | 'changed'

export type MapDiff = {
  /** Per box id. Boxes that did not change are absent. */
  nodes: Record<string, DiffMark>
  /** Per line key (`from->to`, `#2` for a repeated pair). Lines that did not change are absent. */
  edges: Record<string, DiffMark>
  counts: { added: number; removed: number; changed: number }
}

type Indexed = { node: MapNode; parent: string | null; index: number }

function indexNodes(nodes: MapNode[], parent: string | null = null, out = new Map<string, Indexed>()): Map<string, Indexed> {
  nodes.forEach((node, index) => {
    out.set(node.id, { node, parent, index })
    indexNodes(node.children, node.id, out)
  })
  return out
}

/** `a->b`, and `a->b#2` for the second line between the same boxes. */
export function edgeKeys(edges: MapEdge[]): string[] {
  const seen = new Map<string, number>()
  return edges.map((e) => {
    const base = `${e.from}->${e.to}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}#${n}`
  })
}

function nodeChanged(a: MapNode, b: MapNode): boolean {
  return (
    a.label !== b.label ||
    a.style !== b.style ||
    a.shape !== b.shape ||
    a.color !== b.color ||
    a.icon !== b.icon ||
    a.link !== b.link
  )
}

function edgeChanged(a: MapEdge, b: MapEdge): boolean {
  return (a.label ?? '') !== (b.label ?? '') || a.kind !== b.kind
}

export function diffDocuments(before: MapDocument, after: MapDocument): MapDiff {
  const old = indexNodes(before.nodes)
  const now = indexNodes(after.nodes)
  const nodes: Record<string, DiffMark> = {}
  for (const [id, { node }] of now) {
    const prev = old.get(id)
    if (!prev) nodes[id] = 'added'
    else if (nodeChanged(prev.node, node)) nodes[id] = 'changed'
  }
  for (const id of old.keys()) if (!now.has(id)) nodes[id] = 'removed'

  const oldKeys = edgeKeys(before.edges)
  const newKeys = edgeKeys(after.edges)
  const oldEdges = new Map(oldKeys.map((k, i) => [k, before.edges[i]!]))
  const edges: Record<string, DiffMark> = {}
  newKeys.forEach((k, i) => {
    const prev = oldEdges.get(k)
    if (!prev) edges[k] = 'added'
    else if (edgeChanged(prev, after.edges[i]!)) edges[k] = 'changed'
  })
  const newSet = new Set(newKeys)
  for (const k of oldKeys) if (!newSet.has(k)) edges[k] = 'removed'

  const counts = { added: 0, removed: 0, changed: 0 }
  for (const mark of [...Object.values(nodes), ...Object.values(edges)]) counts[mark]++
  return { nodes, edges, counts }
}

function cloneNode(node: MapNode): MapNode {
  return { ...node, children: node.children.map(cloneNode) }
}

/**
 * The current map plus the removed boxes and lines of the old one, so the drawing can
 * show them as ghosts in place. Removed boxes go back into their old group (or the top
 * level when that group is gone too) at their old position, and are always shown.
 */
export function withRemoved(before: MapDocument, after: MapDocument, diff: MapDiff): MapDocument {
  const merged: MapDocument = { ...after, nodes: after.nodes.map(cloneNode), edges: [...after.edges], layers: [...after.layers] }
  const old = indexNodes(before.nodes)
  const live = indexNodes(merged.nodes)
  const ghost = (node: MapNode): MapNode => ({ ...node, always: true, children: node.children.map(ghost) })
  for (const [id, { node, parent, index }] of old) {
    if (diff.nodes[id] !== 'removed') continue
    if (parent && diff.nodes[parent] === 'removed') continue // comes back with its group
    const copy = ghost(node)
    const host = parent ? live.get(parent)?.node : undefined
    const siblings = host ? host.children : merged.nodes
    siblings.splice(Math.min(index, siblings.length), 0, copy)
    indexNodes([copy], parent, live)
    if (copy.layer && !merged.layers.includes(copy.layer)) merged.layers.push(copy.layer)
  }
  const oldKeys = edgeKeys(before.edges)
  oldKeys.forEach((k, i) => {
    const edge = before.edges[i]!
    if (diff.edges[k] === 'removed' && live.has(edge.from) && live.has(edge.to)) merged.edges.push({ ...edge })
  })
  return merged
}

const COLOR: Record<DiffMark, string> = { added: '#22c55e', changed: '#f59e0b', removed: '#ef4444' }

/** A coloured glow around whatever it is applied to. SVG filters, so every viewer draws it. */
function glowFilter(mark: DiffMark): string {
  return (
    `<filter id="mapi-diff-${mark}" x="-20%" y="-40%" width="140%" height="180%">` +
    `<feMorphology in="SourceAlpha" operator="dilate" radius="2" result="grown"/>` +
    `<feFlood flood-color="${COLOR[mark]}" flood-opacity="0.95"/>` +
    `<feComposite in2="grown" operator="in" result="ring"/>` +
    `<feGaussianBlur in="ring" stdDeviation="2.5" result="glow"/>` +
    `<feMerge><feMergeNode in="glow"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  )
}

function attrs(mark: DiffMark): string {
  const fade = mark === 'removed' ? ' opacity="0.45"' : ''
  return ` data-diff="${mark}" filter="url(#mapi-diff-${mark})"${fade}`
}

/** Tags each box and line of the drawing with `data-diff` and a coloured glow. */
export function markSvg(svg: string, diff: MapDiff, edges: Array<{ from: string; to: string }>): string {
  let out = svg.replace(/<g data-id="([^"]+)"/g, (whole, id: string) => {
    const mark = diff.nodes[id]
    return mark ? whole + attrs(mark) : whole
  })
  // Lines appear in the SVG in a different order than in the document: key them by
  // their own from/to, counting repeats the same way edgeKeys does.
  const keys = edgeKeys(edges as MapEdge[])
  const queue = new Map<string, string[]>()
  edges.forEach((e, i) => {
    const base = `${e.from}->${e.to}`
    queue.set(base, [...(queue.get(base) ?? []), keys[i]!])
  })
  out = out.replace(/<g data-from="([^"]+)" data-to="([^"]+)"/g, (whole, from: string, to: string) => {
    const key = queue.get(`${from}->${to}`)?.shift()
    const mark = key ? diff.edges[key] : undefined
    return mark ? whole + attrs(mark) : whole
  })
  const defs = (Object.keys(COLOR) as DiffMark[]).map(glowFilter).join('')
  return out.replace(/(<svg[^>]*>)/, `$1<defs>${defs}</defs>`)
}
