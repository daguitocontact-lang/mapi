<p align="center">
  <img src="./assets/logo-dark.svg" alt="Daguito" width="140">
</p>

<h1 align="center">Mapi</h1>

<p align="center">
  <strong>One text language to map business, infrastructure and code.</strong><br>
  A person or an AI writes a <code>.mapi</code> file; Mapi draws it — and tells the AI where everything landed.
</p>

---

## What it is

Diagrams drift because nobody can read them back. Mapi keeps a map as **plain text** that
lives next to the code, and draws it for humans:

1. **A tiny language** — boxes, groups, lines with an action, and a handful of attributes.
2. **A layout engine** — nothing is ever drawn on top of anything (boxes, lines, labels,
   titles), columns stay where you put them, lines take the fewest turns.
3. **Eyes for the AI** — every render returns a short **placement text**: the ruler cell of
   each box and the route of each line (`G1↓G4←F4`, length, bends, crossings), so an assistant
   can find and fix a confusing spot without looking at an image.

> "Write what the system is. Mapi works out where everything goes."

## Quick start

```bash
pnpm install
pnpm dev                      # viewer on http://localhost:4080 (live reload, version history)
bun src/cli.ts dev ./my-maps  # view any folder of .mapi files
pnpm test                     # every example: zero overlaps at every level
```

## A map in 10 lines

```mapi
kind architecture
title Payments
summary The customer pays in the store; the API charges the card and saves the order.

customer: Customer [actor, top]
api: Payments API [icon=aws-ecs]
db: Database [store, clone]
stripe: Stripe [external, icon=stripe]

customer -> api: pays
api -> stripe: charges
api -> db: saves the order
about api Takes the payment, charges it and saves the order.
```

More in [`examples/`](./examples) — a payments demo and a copy of a public cloud reference
architecture drawn with exact placement and cloud icons.

## MCP server

Give any AI assistant Mapi as tools: it can read your maps, see where everything landed
(the placement text), fix the layout and write maps back — validated, never drawn on top of
anything.

```bash
# Claude Code — maps in the current folder
claude mcp add mapi -- npx -y @daguito/mapi mcp .
```

<details>
<summary>Claude Desktop · Cursor · VS Code · any MCP client</summary>

```json
{
  "mcpServers": {
    "mapi": {
      "command": "npx",
      "args": ["-y", "@daguito/mapi", "mcp", "/absolute/path/to/your/maps"]
    }
  }
}
```

- **Claude Desktop**: `claude_desktop_config.json`
- **Cursor**: `.cursor/mcp.json` (project) or `~/.cursor/mcp.json`
- **VS Code**: `.vscode/mcp.json` — use the key `"servers"` instead of `"mcpServers"`

Until the package is on npm, run it from GitHub: `npx -y github:daguitocontact-lang/mapi mcp .`
</details>

| Tool | What it does |
|---|---|
| `get_language_reference` | The Mapi syntax — read it before writing a map. |
| `list_maps` | Every `.mapi` in the folder: path, title, kind. |
| `read_map` | The source text of a map. |
| `write_map` | Create or overwrite a map; validated first (not saved if it has errors unless `force`). Returns the placement text. |
| `validate_map` | Errors (syntax, unknown boxes, anything drawn on top of anything), warnings, crossings. |
| `get_placement` | **See the map as text**: ruler cell of every box, the route of every line (`G1↓G4←F4`), lengths, bends, crossings. |
| `render_map` | The SVG (or write it to a file) — `light`/`dark`. |

Resource: `mapi://language` (the same reference). Inspect it locally with `pnpm inspector`.

## Stack

- **Language & engine**: TypeScript, own grid placer + orthogonal router, ELK for flows
- **Rendering**: SVG — one clean, minimal look
- **Icons**: Iconify `logos` (brands, cloud services) and `lucide` (generic glyphs), offline
- **Viewer**: single-page dev server with live reload, drill-in, history and drag-to-move
- **Tooling**: Bun (dev, tests) · tsup (build) · pnpm

## Structure

```
src/
  parse.ts        .mapi → document (attributes, about, steps)
  focus.ts        levels, drill-in, essentials vs context
  clones.ts       [clone] reference chips
  layout/         grid placer, router, ELK build, overlap inspector
  render/         SVG, shapes, themes
  describe.ts     the placement text for AI
  dev-server.ts   viewer server (live reload, history, move)
  viewer-page.ts  the viewer UI
  render-map.ts   the one pipeline: text → layout → SVG + placement
  mcp/            MCP server: server.ts, stdio.ts, tools/ (one file per tool)
  cli.ts          `mapi dev <folder>` · `mapi mcp <folder>`
  __tests__/      maps + language rules
examples/         generic sample maps
```

## The language

### Header

| Line | Meaning |
|---|---|
| `kind flow` / `kind architecture` | A numbered story (flow) or a map of pieces (architecture). |
| `title …` / `summary …` | Name and the one idea a reader must get first. |
| `layers A, B, C` + `layer A` | Optional bands (flows). Architecture maps usually skip them. |
| `about <id> <text>` | Plain-language "what is this piece", shown in the side panel. |
| `doc <id> <file>[#Section]` | Its long text (a prompt, a spec) kept in its own file, relative to the map. The box gets a document mark; click it to read that section (viewer: side reader; VS Code / Kiro: opens the file there). A section runs from its heading — `## Name` or an ALL-CAPS `NAME:` label — to the next one. |

### Boxes — `id: Label\nsecond line [attributes]`

| Attribute | Meaning |
|---|---|
| `actor` `store` `external` `decision` `icon` | Shape: person, data, third party, diamond, big logo over its name. |
| `dashed` `text` | Optional/failure box; a note (explains the box next to it). |
| `note` | Sticky note on the canvas showing an excerpt of the box's `doc` (its label, if any, goes first). |
| `icon=aws-lambda` / `icon=lucide:users` | Logo (Iconify `logos`, plus the built-in `daguito`) or line glyph (`lucide:` prefix). On a group: left of its title. |
| `col=2` / `col=1.85` | Column (architecture). Fractions sit between columns; the number counts. |
| `row=services` | Every box with the same row name sits at the same height. |
| `top` / `bottom` | Pin to the first row (entries — nothing else shares it) or the last (asides). |
| `lane=Name` | Dashed frame around every box that shares it, across rows. |
| `clone` | Shared piece (database, queue…): drawn as a small chip beside each box that uses it, no long lines. Stores on the left, services on the right, same order everywhere. |
| `same=alb` | The same real resource drawn twice (one load balancer, two routes): lit together, aligned. |
| `at=B3` / `at=4.3/2` / `at=2.5/0.7:9/3.8` | Exact placement: ruler cell, exact point, or a group's frame. Use it to copy a diagram as is. |
| `color=purple` | Outline colour: `purple` `pink` `orange` `green` `blue` `gray` `red` (cloud-diagram frames). Say what each one means with `legend`. |
| `badge=4` | Numbered blue marker in the corner, like a reference diagram's callouts. |
| `collapsed` | Group drawn as a stacked card; double-click to open it. |
| `map=other` | Opens another map (another world). |
| `code=path:line` | Where it lives in the code; the viewer opens it, the validator flags it when stale. |
| `always` | Stays visible in the essentials view. |

Groups: `id: Title [attrs] { … }`. A line can start from a box inside a group (`app.c -> mf`).

### Charts — a box that draws numbers

```mapi
cost: Monthly cost [chart=bar, unit=$]
data cost Compute 120, Database 80, Cache 45

growth: Cost per month [chart=line, unit=$]
series growth 2025, 2026
data growth Jan 280 320, Feb 290 330, Mar 300 345
```

| Line | Meaning |
|---|---|
| `[chart=bar]` `hbar` `line` `pie` | The box draws a chart of its `data`: vertical bars, horizontal bars (rankings, long names), a line (over time), a donut (parts of a whole). The label is the chart's title. |
| `[unit=$]` | `$` `€` `£` go before the number; anything else after it (`%`, `ms`, `USD`). |
| `data <id> Name 120, Other 80` | The numbers: `name number` items separated by commas (`1.5k`, `2M` work). `data` alone, without `[chart=…]`, draws bars. |
| `series <id> 2025, 2026` | Several numbers per item (`Jan 280 320`): grouped bars or one line per series, with a legend. A pie uses only the first number. |

A chart is a box like any other: it takes `col=`, `row=`, `at=`, lines in and out, `about` and
`doc`, and is always shown in the essentials view.

### Tables — a box that draws rows

```mapi
plans: Planes [table]
cols plans id | Plan | Días | Precio
row plans P1 | Todo incluido | 3 | 599.000
row plans P2 | Express | 2 | 549.000°

products: Productos [table]
cols products id | Producto | Plan
row products PR1 | Todo incluido · Bogotá · jue | P1

plans -> products: sold as
```

| Line | Meaning |
|---|---|
| `[table]` | The box draws a table of its `cols` / `row` lines; the label is the table's title. |
| `cols <id> a \| b \| c` | The header. Cells are split by `\|`, so a value can hold commas and dots (`549.000`, `PR1, PR4`). |
| `row <id> a \| b \| c` | One row; write one `row` line per row, in order. The first cell is drawn bold (the row's id). |
| `°` or `?` at the end of a cell | A value still to confirm: drawn muted. |

A column whose cells are mostly numbers (`599.000`, `+30.000`, `12%`) is right-aligned, like a
spreadsheet. A table is a box like any other: it takes `col=`, `row=`, `at=`, lines in and out,
`about` and `doc`, and is always shown in the essentials view. Each row is drawn as its own
`<g data-row="<first cell>">`.

### Trees — a box that draws folders, like `tree`

```mapi
changes: Cambios del reporte [tree]
tree changes iac/transversal/s3.tf: CORS y política
tree changes iac/transversal/locals.tf
tree changes iac/inbox/s3.tf: aviso a la lanzadora
tree changes iac/anl-reporte-nlp/

upload: Lambda de subida
upload -> changes: signs in that bucket
```

| Line | Meaning |
|---|---|
| `[tree]` | The box draws a folder tree of its `tree` lines; the label is the tree's title. |
| `tree <id> a/b/c.tf` | One path. Folders shared by several paths are drawn once, in the order written. |
| `tree <id> a/b/: note` | A trailing `/` marks a folder with nothing listed under it; text after `: ` is the entry's note, drawn muted. |

Folders are drawn bold with a trailing `/`, joined by rails like `tree` on Linux. A tree is a box like
any other: it takes `col=`, `row=`, `at=`, lines in and out, `about` and `doc`, and is always shown
in the essentials view. Each entry is drawn as its own `<g data-path="a/b/c.tf">`.

### Legend — `legend <color> <text>`

When colours mean something (who owns a box, which repo creates it), say it once per colour:

```mapi
legend purple IaC executionBot · Lambdas del API
legend green  IaC flujo_requerimientos · tabla y tasks
legend blue   IaC cuenta · lanzadora, bucket y cluster

subir: Enviar corrida [color=purple]
```

The legend is drawn under the map, one swatch per line in source order, so it never covers a
box or a line. With a legend, the validator warns about a colour on a box that it doesn't
explain and about a legend colour no box uses.

### Lines — `[step] from -> to: action`

| Form | Meaning |
|---|---|
| `a -> b: label` | Solid line with an action. |
| `a --> b: label` | Dashed: optional, failure, or **planned but not deployed**. |
| `a <-> b` | Both ways. |
| `1 a -> b`, `2a`, `3.1` | Story steps (flows): `2a/2b` alternatives, `3.1` context sub-steps. |

A line that closes a loop back toward the entries is detected as a **return** and never pushes
boxes down.

## How layout works

- **Architecture with `col=`** — Mapi's grid: exact columns, depth by line flow, columns pack
  sideways, entries slide to drop their lines straight, own orthogonal router (fewest turns,
  no shared tracks, tries several orders to avoid crossings).
- **`at=` anywhere** — free placement: every box where the author put it; Mapi only routes.
- **Flows** — ELK layered layout with step badges.

Hard rule everywhere: nothing is drawn on top of anything (boxes, lines, labels, titles).
The tests in `src/__tests__/` enforce it for every map in `examples/`.

Reading rule: every map reads in ONE direction from ONE starting place — top to bottom, or
left to right. The start sits at that edge, the story only moves forward, and the results sit
at the opposite edge. Parallel options become side-by-side columns (or rows) that start at the
same height and each run straight to their own result; draw a shared result twice with
`same=` instead of pulling lines back across the map. If a reader's eye has to jump back or
sideways to follow a path, restructure the map.

## License

MIT © Daguito, LLC
