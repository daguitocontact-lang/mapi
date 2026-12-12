import { execFile } from 'node:child_process'
import { basename, dirname, join, relative, sep } from 'node:path'
import * as vscode from 'vscode'
import { listLibrary, resolveMapPath } from '../../src/library'
import { renderMap } from '../../src/render-map'
import { readFileSync } from 'node:fs'
import { docFor, extractSection, readDocFile } from '../../src/docs'
import { listVersions, readVersion, recordContent } from '../../src/history'
import { parseMapi } from '../../src/parse'
import { diffCounts, diffLines } from '../../src/text-diff'

/** What to compare the map against: off, the previous version, the last git commit, or one version. */
type CompareBase = null | 'prev' | 'git' | string
type DrawRequest = { type: 'draw'; seq: number; focus: string | null; compare?: CompareBase }
type OpenMapRequest = { type: 'openMap'; name: string }
type OpenDocRequest = { type: 'openDoc'; id: string }
type ReadDocRequest = { type: 'readDoc'; id: string; compare?: CompareBase }
type ViewMessage = DrawRequest | OpenMapRequest | OpenDocRequest | ReadDocRequest

async function findMapsFolder(): Promise<string | null> {
  const workspace = vscode.workspace.workspaceFolders?.[0]
  if (!workspace) return null
  const configured = vscode.workspace.getConfiguration('mapi').get<string>('mapsFolder')
  if (configured) return join(workspace.uri.fsPath, configured)
  const found = await vscode.workspace.findFiles('**/*.mapi', '**/{node_modules,.mapi-history}/**', 500)
  if (found.length === 0) return null
  // The deepest folder holding every map, so sections (1-platform, 2-clients…) stay visible.
  const dirs = found.map((f) => dirname(f.fsPath).split(sep))
  const first = dirs[0]!
  let depth = 0
  while (depth < first.length && dirs.every((d) => d[depth] === first[depth])) depth++
  return first.slice(0, depth).join(sep) || sep
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

function listHtml(root: string | null): string {
  const style = `<style>
body{padding:4px 8px;font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-foreground)}
h3{margin:14px 0 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--vscode-descriptionForeground)}
button{display:block;width:100%;text-align:left;background:none;border:none;border-radius:4px;padding:5px 6px;color:inherit;font:inherit;cursor:pointer}
button:hover{background:var(--vscode-list-hoverBackground)}
small{display:block;color:var(--vscode-descriptionForeground)}
p{color:var(--vscode-descriptionForeground)}
</style>`
  if (!root) return `${style}<p>No .mapi maps in this workspace. Set <b>mapi.mapsFolder</b> to point at them.</p>`
  const sections = new Map<string, string[]>()
  for (const entry of listLibrary(root)) {
    const section = entry.section.join(' / ') || 'Maps'
    const item = `<button data-path="${escapeHtml(entry.path)}">${escapeHtml(entry.title ?? entry.name)}<small>${escapeHtml(entry.path)}</small></button>`
    sections.set(section, [...(sections.get(section) ?? []), item])
  }
  const body = [...sections].map(([name, items]) => `<h3>${escapeHtml(name)}</h3>${items.join('')}`).join('')
  return `${style}${body}<script>
const vscode = acquireVsCodeApi()
document.addEventListener('click', (e) => {
  const path = e.target.closest('button')?.dataset.path
  if (path) vscode.postMessage({ open: path })
})
</script>`
}

function viewHtml(webview: vscode.Webview, media: vscode.Uri): string {
  const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'view.css'))
  const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'view.js'))
  const csp = `default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource};`
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${css}"></head>
<body><div id="app"></div><script src="${js}"></script></body></html>`
}

/** The file as it is in the last commit, or null outside git or when it is not committed. */
function gitHead(file: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['-C', dirname(file), 'show', `HEAD:./${basename(file)}`], { maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
      resolve(err ? null : out),
    )
  })
}

const isLight = () =>
  [vscode.ColorThemeKind.Light, vscode.ColorThemeKind.HighContrastLight].includes(vscode.window.activeColorTheme.kind)

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const libraryRoot = await findMapsFolder()
  const media = vscode.Uri.joinPath(context.extensionUri, 'media')
  /** The library folder when the map lives in it, so [map=…] links resolve; else its own folder. */
  const rootOf = (file: string): string =>
    libraryRoot && !relative(libraryRoot, file).startsWith('..') ? libraryRoot : dirname(file)
  const openWith = (uri: vscode.Uri, editor: string) => vscode.commands.executeCommand('vscode.openWith', uri, editor)

  // Every version the editor sees of a map is kept outside the workspace, so the map can
  // be compared with how it was before (git-style highlights of what changed).
  const historyRoot = context.globalStorageUri.fsPath
  const historyKey = (file: string) => file.replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '')
  const snapshot = (document: vscode.TextDocument) => {
    try {
      recordContent(historyRoot, historyKey(document.uri.fsPath), document.getText())
    } catch (err) {
      console.error('[mapi] history', err)
    }
  }
  /** The text to compare against, plus the bases the view can offer. */
  const compareSource = async (document: vscode.TextDocument, base: CompareBase) => {
    const file = document.uri.fsPath
    const current = document.getText()
    const versions = listVersions(historyRoot, historyKey(file))
    const read = (id: string) => readVersion(historyRoot, historyKey(file), id)
    const previous = versions.find((v) => read(v.id) !== current) ?? null
    const head = await gitHead(file)
    const bases = [
      ...(previous ? [{ id: 'prev', at: previous.at, label: 'Previous version' }] : []),
      ...(head !== null && head !== current ? [{ id: 'git', at: null, label: 'Last commit' }] : []),
      ...versions.filter((v) => read(v.id) !== current).slice(0, 20).map((v) => ({ id: v.id, at: v.at, label: 'Version' })),
    ]
    // "Previous version" also covers the boxes' documents, so it is offered even when the
    // map itself did not change.
    if (!previous) bases.unshift({ id: 'prev', at: null, label: 'Previous version' })
    let text: string | null = null
    if (base === 'prev') text = previous ? read(previous.id) : null
    else if (base === 'git') text = head
    else if (base) text = read(base)
    return { text, bases }
  }

  // The documents boxes point at (prompts, specs) get the same history as the map.
  const readWhole = (path: string): string | null => {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  }
  /** Every box with a doc: its id in the drawing and the file + section it points at. */
  const docsOf = (document: vscode.TextDocument) => {
    const file = document.uri.fsPath
    const doc = parseMapi(document.getText()).doc
    const ids: string[] = []
    const walk = (nodes: typeof doc.nodes) => nodes.forEach((n) => (ids.push(n.id), walk(n.children)))
    walk(doc.nodes)
    const out: Array<{ id: string; path: string; section: string | null }> = []
    for (const id of ids) {
      const ref = docFor(doc, id)
      const found = ref ? readDocFile(file, ref, rootOf(file)) : null
      if (found) out.push({ id, path: found.path, section: ref!.section })
    }
    return out
  }
  const snapshotDocs = (document: vscode.TextDocument) => {
    for (const path of new Set(docsOf(document).map((d) => d.path))) {
      const text = readWhole(path)
      if (text === null) continue
      try {
        recordContent(historyRoot, historyKey(path), text)
      } catch (err) {
        console.error('[mapi] doc history', err)
      }
    }
  }
  /** The document as it was at the chosen base (whole file), or null when there is none. */
  const docBase = async (path: string, base: CompareBase): Promise<string | null> => {
    if (!base) return null
    if (base === 'git') return gitHead(path)
    const current = readWhole(path)
    const key = historyKey(path)
    const versions = listVersions(historyRoot, key)
    if (base === 'prev') {
      const prev = versions.find((v) => readVersion(historyRoot, key, v.id) !== current)
      return prev ? readVersion(historyRoot, key, prev.id) : null
    }
    // A map version: the document as it was at that moment.
    const at = versions.find((v) => Number(v.id) <= Number(base))
    return at ? readVersion(historyRoot, key, at.id) : null
  }
  const sectionOf = (text: string, section: string | null) => extractSection(text, section)?.text ?? ''

  const resolveMapEditor = (document: vscode.TextDocument, panel: vscode.WebviewPanel) => {
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] }
    panel.webview.html = viewHtml(panel.webview, media)
    const file = document.uri.fsPath
    snapshot(document)
    snapshotDocs(document)
    panel.webview.onDidReceiveMessage(async (message: ViewMessage) => {
      if (message.type === 'openMap') {
        const root = rootOf(file)
        const target = resolveMapPath(root, message.name)
        if (target) await openWith(vscode.Uri.file(join(root, target)), 'mapi.preview')
        return
      }
      if (message.type === 'readDoc') {
        // Show the box's long text in a reader over the map, without leaving it.
        const parsedMap = parseMapi(document.getText()).doc
        const ref = docFor(parsedMap, message.id)
        const found = ref ? readDocFile(file, ref, rootOf(file)) : null
        if (!found) {
          await panel.webview.postMessage({
            type: 'doc',
            id: message.id,
            error: ref ? `"${ref.path}" not found next to the map` : `no doc for "${message.id}"`,
          })
          return
        }
        // With Changes on, the reader marks the lines added and removed since that base.
        // A `since` line in the map fixes the earlier version (e.g. V4 since V3): always shown.
        const sinceRef = parsedMap.since?.[message.id] ?? parsedMap.since?.[message.id.split('.').pop()!] ?? null
        const since = sinceRef ? readDocFile(file, sinceRef, rootOf(file)) : null
        const base = since ? since.text : await docBase(found.path, message.compare ?? null)
        const baseText = since ? since.text : base === null ? null : sectionOf(base, found.section)
        const diff = baseText === null ? null : diffLines(baseText, found.text)
        const counts = diff ? diffCounts(diff) : null
        recordContent(historyRoot, historyKey(found.path), readWhole(found.path) ?? '')
        await panel.webview.postMessage({
          type: 'doc',
          id: message.id,
          path: relative(rootOf(file), found.path),
          section: found.section,
          line: found.line,
          text: found.text,
          diff: counts && counts.added + counts.removed > 0 ? diff : null,
          counts,
          since: since ? relative(rootOf(file), since.path) : null,
        })
        return
      }
      if (message.type === 'openDoc') {
        // The box's long text opens beside the map, at its section.
        const ref = docFor(parseMapi(document.getText()).doc, message.id)
        const found = ref ? readDocFile(file, ref, rootOf(file)) : null
        if (!found) {
          void vscode.window.showWarningMessage(`Mapi: no document for "${message.id}"`)
          return
        }
        const text = await vscode.workspace.openTextDocument(found.path)
        const at = new vscode.Position(found.line - 1, 0)
        await vscode.window.showTextDocument(text, { viewColumn: vscode.ViewColumn.Beside, selection: new vscode.Range(at, at), preview: true })
        return
      }
      try {
        const compare = await compareSource(document, message.compare ?? null)
        // Boxes whose prompt changed since the base light up as changed too.
        const changedDocs: string[] = []
        if (message.compare) {
          const bases = new Map<string, string | null>()
          for (const d of docsOf(document)) {
            if (!bases.has(d.path)) bases.set(d.path, await docBase(d.path, message.compare))
            const before = bases.get(d.path)
            const now = readWhole(d.path)
            if (before != null && now != null && sectionOf(before, d.section) !== sectionOf(now, d.section)) changedDocs.push(d.id)
          }
        }
        snapshotDocs(document)
        const r = await renderMap(document.getText(), {
          focus: message.focus,
          theme: isLight() ? 'light' : 'dark',
          background: false,
          readDoc: (ref) => readDocFile(file, ref, rootOf(file))?.text ?? null,
          compareTo: compare.text,
          changedDocs,
        })
        const res = {
          svg: r.svg,
          title: r.doc.title,
          summary: r.doc.summary,
          errors: r.errors,
          warnings: r.warnings,
          diff: r.diff ? r.diff.counts : null,
          bases: compare.bases,
        }
        await panel.webview.postMessage({ type: 'drawn', seq: message.seq, res, fileName: basename(file, '.mapi') })
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err)
        console.error('[mapi] render failed', file, err)
        await panel.webview.postMessage({ type: 'failed', seq: message.seq, message: text })
      }
    })
    // Typing (or the file changing on disk) redraws, debounced: layout runs on every change.
    let timer: ReturnType<typeof setTimeout> | undefined
    const redraw = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void panel.webview.postMessage({ type: 'changed' }), 200)
    }
    // A save, or the file changing on disk (not typing), is a new version.
    let snapTimer: ReturnType<typeof setTimeout> | undefined
    const snapshotSoon = () => {
      clearTimeout(snapTimer)
      snapTimer = setTimeout(() => snapshot(document), 400)
    }
    const subscriptions = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document !== document) return
        if (!document.isDirty) snapshotSoon()
        redraw()
      }),
      vscode.workspace.onDidSaveTextDocument((d) => d === document && snapshotSoon()),
      vscode.window.onDidChangeActiveColorTheme(redraw),
    ]
    panel.onDidDispose(() => subscriptions.forEach((s) => s.dispose()))
  }

  let view: vscode.WebviewView | null = null
  const refresh = () => {
    if (view) view.webview.html = listHtml(libraryRoot)
  }

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      'mapi.preview',
      { resolveCustomTextEditor: resolveMapEditor },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.window.registerWebviewViewProvider('mapi.maps', {
      resolveWebviewView(webviewView) {
        view = webviewView
        webviewView.webview.options = { enableScripts: true }
        webviewView.webview.onDidReceiveMessage((message: { open?: string }) => {
          if (message.open && libraryRoot) openWith(vscode.Uri.file(join(libraryRoot, message.open)), 'mapi.preview')
        })
        refresh()
      },
    }),
    vscode.commands.registerCommand('mapi.showSource', (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.tabGroups.activeTabGroup.activeTab?.input
      if (target instanceof vscode.Uri) return openWith(target, 'default')
      if (target instanceof vscode.TabInputCustom) return openWith(target.uri, 'default')
    }),
    vscode.commands.registerCommand('mapi.showMap', (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri
      if (target) return openWith(target, 'mapi.preview')
    }),
  )

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.mapi')
  watcher.onDidCreate(refresh)
  watcher.onDidDelete(refresh)
  watcher.onDidChange(refresh)
  context.subscriptions.push(watcher)
}

export function deactivate(): void {}
