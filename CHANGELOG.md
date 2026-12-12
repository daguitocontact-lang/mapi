# Changelog

## Unreleased

### Added

- A gallery of example maps (`examples/3-gallery/`) — one per feature: a numbered flow,
  decisions with diamonds, an architecture map, a colour legend, tables, charts, a folder tree,
  levels linked with `[map=…]`, notes/docs, and a full generic platform (flat, grouped and an
  overview). Covered by the overlap test like every example.
- Trees: `[tree]` + `tree <id> a/b/c.tf: note` turn a box into a folder tree (like `tree` on
  Linux) — the files a change touches, the layout of a repo or a bucket. Folders shared by
  several paths are drawn once; a trailing `/` marks an empty folder.
- Legend: `legend <color> <text>` explains what each outline colour means, drawn once under the
  map. The validator warns about a box colour with no legend and a legend colour no box uses.
- Diff between two versions of a map, git-style: boxes and lines added, removed (drawn back as
  ghosts) or changed, and a line diff of a box's long text — shown in VS Code / Kiro.
- Charts: `[chart=bar|hbar|line|pie]` + `data <id> Name 120, …` (and `series <id> …` for several
  numbers per item) turn a box into a bar, horizontal bar, line or donut chart, with `[unit=…]`.
  Works in the viewer, VS Code / Kiro and the MCP renders, light and dark.
- `doc <id> <file>[#Section]`: a box's long text (a prompt, a spec) lives in its own file. The box
  gets a document mark and opens that section: in a reader beside the map (viewer) or in the
  editor at that line (VS Code / Kiro).
- `[note]`: a sticky note on the canvas that shows an excerpt of its `doc`.

## 0.1.0 — 2026-11-21

### Added

- The Mapi language, layout engine and viewer (`mapi dev`).
- MCP server (`mapi mcp`) with tools to list, read, write, validate, place and render maps,
  and the language reference as a tool and a resource.
