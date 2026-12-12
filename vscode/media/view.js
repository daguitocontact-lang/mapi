'use strict'

// A Mapi map in a Kiro / VS Code tab — the same view as the Daguito IDE's Visual panel:
// title + one-line summary, the drawing with pan/zoom, and only + − ⊡. The extension
// host draws the SVG with the Mapi engine; this page only shows it and wires the clicks
// Mapi defines (a map link opens that map, double-clicking a group drills into it).
;(() => {
  const vscode = acquireVsCodeApi()
  const MIN_SCALE = 0.1
  const MAX_SCALE = 4
  const PAD = 24
  const host = document.getElementById('app')
  const clamp = (v) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, v))

  // Drill-down path, pan/zoom per level and whether the summary is unfolded survive
  // re-renders and reopening the tab (webview state is kept by the editor).
  const saved = vscode.getState() || {}
  const state = {
    focus: Array.isArray(saved.focus) ? saved.focus : [],
    views: new Map(Object.entries(saved.views || {})),
    summaryOpen: saved.summaryOpen === true,
    // What the map is compared against (null = off, 'prev', 'git' or a version id).
    compare: saved.compare || null,
  }
  const save = () =>
    vscode.setState({
      focus: state.focus,
      views: Object.fromEntries(state.views),
      summaryOpen: state.summaryOpen,
      compare: state.compare,
    })

  document.addEventListener('click', () =>
    document.querySelectorAll('.mapi-changes-menu.open').forEach((m) => m.classList.remove('open')),
  )

  const when = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    const pad = (n) => String(n).padStart(2, '0')
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  /** "Changes": pick what to compare with; added, changed and removed pieces glow on the map. */
  function changesControl(res) {
    const wrap = node('div', 'mapi-changes')
    const counts = res.diff
    const btn = node('button', 'mapi-changes-btn' + (state.compare ? ' on' : ''))
    btn.title = 'Highlight what was added, changed or removed'
    btn.append(node('span', null, 'Changes'))
    if (counts) {
      const total = counts.added + counts.removed + counts.changed
      if (!total) btn.append(node('span', 'mapi-changes-none', 'none'))
      if (counts.added) btn.append(node('span', 'mapi-diff-added', '+' + counts.added))
      if (counts.removed) btn.append(node('span', 'mapi-diff-removed', '−' + counts.removed))
      if (counts.changed) btn.append(node('span', 'mapi-diff-changed', '~' + counts.changed))
    }
    const menu = node('div', 'mapi-changes-menu')
    const pick = (value) => {
      state.compare = value
      save()
      menu.classList.remove('open')
      draw()
    }
    const item = (value, label, sub) => {
      const b = node('button', 'mapi-changes-item' + (state.compare === value ? ' on' : ''))
      b.append(node('span', null, label))
      if (sub) b.append(node('small', null, sub))
      b.onclick = () => pick(value)
      menu.append(b)
    }
    item(null, 'Off')
    const bases = res.bases || []
    for (const base of bases) {
      if (base.id === 'prev') item('prev', 'Previous version', when(base.at))
      else if (base.id === 'git') item('git', 'Last commit')
    }
    const versions = bases.filter((b) => b.id !== 'prev' && b.id !== 'git')
    if (versions.length) menu.append(node('div', 'mapi-changes-sep', 'Versions'))
    for (const v of versions) item(v.id, when(v.at))
    if (!bases.length) menu.append(node('div', 'mapi-changes-sep', 'No earlier version yet'))
    btn.onclick = (e) => {
      e.stopPropagation()
      menu.classList.toggle('open')
    }
    menu.onclick = (e) => e.stopPropagation()
    wrap.append(btn, menu)
    return wrap
  }

  function node(tag, cls, text) {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  function issuesBox(errors, warnings) {
    const all = [...errors.map((e) => ({ ...e, level: 'error' })), ...warnings]
    if (!all.length) return null
    const box = node('div', 'mapi-issues')
    for (const issue of all.slice(0, 6)) {
      const row = node('div', 'mapi-issue mapi-issue-' + (issue.level || 'warning'))
      row.textContent = (issue.line ? `L${issue.line} · ` : '') + issue.message
      box.append(row)
    }
    if (all.length > 6) box.append(node('div', 'mapi-issue', `+${all.length - 6} more`))
    return box
  }

  function attachPanZoom(stage, canvas, svgSize, view) {
    // will-change keeps panning smooth but freezes the SVG as a bitmap at its old
    // scale, so zooming in blurs it. Hold it only while moving.
    let settleTimer = null
    const apply = () => {
      canvas.classList.add('moving')
      canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`
      clearTimeout(settleTimer)
      settleTimer = setTimeout(() => canvas.classList.remove('moving'), 150)
      save()
    }
    const fit = () => {
      const w = stage.clientWidth
      const h = stage.clientHeight
      if (!w || !h) return
      view.s = clamp(Math.min(1, (w - PAD * 2) / svgSize.w, (h - PAD * 2) / svgSize.h))
      view.x = (w - svgSize.w * view.s) / 2
      view.y = Math.max(PAD, (h - svgSize.h * view.s) / 2)
      apply()
    }
    const zoomAt = (factor, mx, my) => {
      const ns = clamp(view.s * factor)
      view.x = mx - (mx - view.x) * (ns / view.s)
      view.y = my - (my - view.y) * (ns / view.s)
      view.s = ns
      apply()
    }
    // Until the user pans or zooms, keep the map fitted as the tab resizes.
    const ro = new ResizeObserver(() => !view.touched && fit())
    ro.observe(stage)
    apply()
    // Pinch (ctrlKey) or Cmd+wheel zooms around the cursor; plain wheel/trackpad pans.
    stage.onwheel = (e) => {
      e.preventDefault()
      view.touched = true
      const r = stage.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
        return
      }
      view.x -= e.deltaX
      view.y -= e.deltaY
      apply()
    }
    let drag = null
    stage.onmousedown = (e) => {
      if (e.button !== 0) return
      drag = { x: e.clientX - view.x, y: e.clientY - view.y, moved: 0 }
      stage.classList.add('dragging')
    }
    stage.onmousemove = (e) => {
      if (!drag) return
      const nx = e.clientX - drag.x
      const ny = e.clientY - drag.y
      drag.moved += Math.abs(nx - view.x) + Math.abs(ny - view.y)
      if (drag.moved > 4) view.touched = true
      view.x = nx
      view.y = ny
      apply()
    }
    stage.onmouseup = stage.onmouseleave = () => {
      if (drag) stage.dataset.dragged = drag.moved > 4 ? '1' : ''
      drag = null
      stage.classList.remove('dragging')
    }
    const centre = (factor) => {
      view.touched = true
      zoomAt(factor, stage.clientWidth / 2, stage.clientHeight / 2)
    }
    const refit = () => {
      view.touched = false
      fit()
    }
    // Moves the map only when the step is (partly) out of view, centring it.
    const reveal = (els) => {
      const s = stage.getBoundingClientRect()
      const rects = els.map((el) => el.getBoundingClientRect())
      const l = Math.min(...rects.map((r) => r.left)) - s.left
      const t = Math.min(...rects.map((r) => r.top)) - s.top
      const r = Math.max(...rects.map((r) => r.right)) - s.left
      const b = Math.max(...rects.map((r) => r.bottom)) - s.top
      const m = 40
      if (l >= m && t >= m && r <= s.width - m && b <= s.height - m) return
      view.touched = true
      view.x += s.width / 2 - (l + r) / 2
      view.y += s.height / 2 - (t + b) / 2
      apply()
    }
    return { in: () => centre(1.2), out: () => centre(1 / 1.2), fit: refit, reveal, stop: () => ro.disconnect() }
  }

  // Steps: clicking a numbered line opens « ◀ 8 / 19 ▶ » at the bottom right, with that
  // step's text; ◀ ▶ (or ← →) walk the story, lighting the line and its two boxes.
  // The step survives re-renders, so editing the file keeps your place.
  let currentStep = null
  let steps = null
  const byNumber = (a, b) => a.localeCompare(b, undefined, { numeric: true })

  function attachSteps(root, canvas) {
    const lines = [...canvas.querySelectorAll('g[data-step]')]
    const order = [...new Set(lines.map((g) => g.getAttribute('data-step')))].sort(byNumber)
    if (!order.length) return null
    const bar = node('div', 'mapi-steps')
    const row = node('div', 'mapi-steps-row')
    const prev = node('button', 'mapi-steps-btn', '◀')
    const count = node('span', 'mapi-steps-count')
    const next = node('button', 'mapi-steps-btn', '▶')
    const close = node('button', 'mapi-steps-btn mapi-steps-close', '×')
    prev.title = 'Previous step (←)'
    next.title = 'Next step (→)'
    close.title = 'Close (Esc)'
    const label = node('div', 'mapi-steps-label')
    row.append(prev, count, next, close)
    bar.append(row, label)
    bar.hidden = true
    root.append(bar)

    const show = (step, move) => {
      canvas.querySelectorAll('.mapi-on').forEach((el) => el.classList.remove('mapi-on'))
      currentStep = step
      if (step == null) {
        canvas.classList.remove('mapi-stepping')
        bar.hidden = true
        return
      }
      const on = lines.filter((g) => g.getAttribute('data-step') === step)
      const ends = new Set(on.flatMap((g) => [g.getAttribute('data-from'), g.getAttribute('data-to')]))
      const boxes = [...canvas.querySelectorAll('g[data-id]')].filter((g) => ends.has(g.getAttribute('data-id')))
      for (const el of [...on, ...boxes]) {
        el.classList.add('mapi-on')
        // A box inside a group: the group must stay lit or its opacity would dim the box.
        for (let p = el.parentElement && el.parentElement.closest('g[data-id]'); p; p = p.parentElement && p.parentElement.closest('g[data-id]'))
          p.classList.add('mapi-on')
      }
      const i = order.indexOf(step)
      count.textContent = `${i + 1} / ${order.length}`
      const texts = [...new Set(on.map((g) => g.getAttribute('data-label')).filter(Boolean))]
      label.textContent = `${step} · ${texts.join(' · ') || 'no text'}`
      prev.disabled = i === 0
      next.disabled = i === order.length - 1
      canvas.classList.add('mapi-stepping')
      bar.hidden = false
      if (move) zoom.reveal([...on, ...boxes])
    }
    const go = (delta) => {
      if (currentStep == null) return show(order[delta > 0 ? 0 : order.length - 1], true)
      const j = order.indexOf(currentStep) + delta
      if (j >= 0 && j < order.length) show(order[j], true)
    }
    prev.onclick = () => go(-1)
    next.onclick = () => go(1)
    close.onclick = () => show(null)
    show(order.includes(currentStep) ? currentStep : null, false)
    return { show, go, isOpen: () => currentStep != null }
  }

  let zoom = null
  function paint(res, fileName) {
    const focusId = state.focus[state.focus.length - 1] || ''
    if (!state.views.has(focusId)) state.views.set(focusId, { s: 1, x: 0, y: 0, touched: false })
    const view = state.views.get(focusId)

    const root = node('div', 'mapi-view')
    const head = node('div', 'mapi-head')
    if (state.focus.length) {
      const back = node('button', 'mapi-back', '← Back')
      back.onclick = () => {
        state.focus.pop()
        save()
        draw()
      }
      head.append(back)
    }
    // One line by default (title + clipped summary) so the map keeps the room;
    // clicking it unfolds the whole summary.
    const line = node('div', 'mapi-head-line')
    line.append(node('span', 'mapi-title', res.title || fileName))
    if (res.summary) {
      line.append(node('span', 'mapi-summary', res.summary))
      line.append(node('span', 'mapi-summary-toggle', '▾'))
      head.classList.toggle('expanded', state.summaryOpen)
      line.onclick = () => {
        state.summaryOpen = !state.summaryOpen
        head.classList.toggle('expanded', state.summaryOpen)
        save()
      }
    }
    const text = node('div', 'mapi-head-text')
    text.append(line)
    head.append(text)
    head.append(changesControl(res))
    root.append(head)

    const issues = issuesBox(res.errors || [], res.warnings || [])
    if (issues) root.append(issues)

    const stage = node('div', 'mapi-stage')
    const canvas = node('div', 'mapi-canvas')
    canvas.innerHTML = res.svg
    stage.append(canvas)
    root.append(stage)

    const svg = canvas.querySelector('svg')
    const size = {
      w: Number(svg && svg.getAttribute('width')) || 800,
      h: Number(svg && svg.getAttribute('height')) || 600,
    }
    if (zoom) zoom.stop()
    zoom = attachPanZoom(stage, canvas, size, view)

    stage.onclick = (e) => {
      if (stage.dataset.dragged) return
      const link = e.target.closest('g[data-link]')
      if (link) return vscode.postMessage({ type: 'openMap', name: link.getAttribute('data-link') })
      const doc = e.target.closest('g[data-doc]')
      if (doc) return vscode.postMessage({ type: 'readDoc', id: doc.getAttribute('data-doc'), compare: state.compare })
      const line = e.target.closest('g[data-step]')
      if (line && steps) return steps.show(line.getAttribute('data-step'), true)
      if (steps && !e.target.closest('g[data-id], g[data-from]')) steps.show(null)
    }
    stage.ondblclick = (e) => {
      const group = e.target.closest('g[data-drill]')
      if (!group) return
      state.focus.push(group.getAttribute('data-id'))
      save()
      draw()
    }

    const controls = node('div', 'mapi-zoom')
    for (const [label, fn] of [
      ['+', zoom.in],
      ['−', zoom.out],
      ['⊡', zoom.fit],
    ]) {
      const b = node('button', 'mapi-zoom-btn', label)
      b.onclick = fn
      controls.append(b)
    }
    root.append(controls)
    host.replaceChildren(root)
    steps = attachSteps(root, canvas)
    if (!steps) currentStep = null
  }

  function showError(message) {
    // Keep the last good drawing while the text is mid-edit; show the error above it.
    const prev = host.querySelector('.mapi-view')
    const box = node('div', 'mapi-issues')
    box.append(node('div', 'mapi-issue mapi-issue-error', message))
    if (!prev) return host.replaceChildren(box)
    prev.querySelector('.mapi-issues')?.remove()
    prev.querySelector('.mapi-head').after(box)
  }

  // Reader: the full text behind a box's doc line, floating over the map. It lives on
  // <body>, not in the drawing, so a re-render (the file changed) doesn't close it.
  let reader = null
  function closeReader() {
    if (reader) reader.remove()
    reader = null
  }
  function showReader(doc) {
    closeReader()
    reader = node('div', 'mapi-reader')
    const head = node('div', 'mapi-reader-head')
    head.append(node('span', 'mapi-reader-path', doc.error ? doc.id : doc.path + (doc.section ? ' # ' + doc.section : '') + ' · line ' + doc.line))
    if (!doc.error) {
      // Changes right here: compare this text with its previous version without leaving it.
      const changes = node('button', 'mapi-reader-btn' + (state.compare ? ' on' : ''), state.compare ? 'Changes: on' : 'Changes')
      changes.title = state.compare ? 'Stop comparing' : 'Show what changed since the previous version'
      changes.onclick = () => {
        state.compare = state.compare ? null : 'prev'
        save()
        draw()
        vscode.postMessage({ type: 'readDoc', id: doc.id, compare: state.compare })
      }
      head.append(changes)
      const open = node('button', 'mapi-reader-btn', 'Open file')
      open.title = 'Open the file at this section'
      open.onclick = () => vscode.postMessage({ type: 'openDoc', id: doc.id })
      head.append(open)
    }
    const close = node('button', 'mapi-reader-btn mapi-reader-close', '×')
    close.title = 'Close (Esc)'
    close.onclick = closeReader
    head.append(close)
    if (doc.diff) reader.append(head, diffBar(doc), diffText(doc.diff))
    else {
      const note = doc.counts ? 'no changes' : state.compare && !doc.error ? 'no earlier version yet' : null
      if (note) head.insertBefore(node('span', 'mapi-changes-none', note), head.children[1] || null)
      reader.append(head, node('pre', 'mapi-reader-text', doc.error || doc.text))
    }
    document.body.append(reader)
    const first = reader.querySelector('.mapi-line-add, .mapi-line-del')
    if (first) first.scrollIntoView({ block: 'center' })
  }

  // Changes on: the reader shows the text with the lines added (green) and removed
  // (red, struck through) since the compared version, like a diff.
  let changesOnly = false
  function diffBar(doc) {
    const bar = node('div', 'mapi-reader-diffbar')
    bar.append(node('span', 'mapi-diff-added', '+' + doc.counts.added))
    bar.append(node('span', 'mapi-diff-removed', '−' + doc.counts.removed))
    bar.append(node('span', 'mapi-reader-diffnote', doc.since ? 'compared with ' + doc.since : 'lines since the compared version'))
    const only = node('button', 'mapi-reader-btn' + (changesOnly ? ' on' : ''), changesOnly ? 'Show all' : 'Changes only')
    only.onclick = () => {
      changesOnly = !changesOnly
      showReader(doc)
    }
    bar.append(only)
    return bar
  }
  /** Words of a and b, each marked changed or not (longest common subsequence on words). */
  function wordDiff(a, b) {
    const ta = a.match(/\s+|[^\s]+/g) || []
    const tb = b.match(/\s+|[^\s]+/g) || []
    const n = ta.length
    const m = tb.length
    const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[i][j] = ta[i] === tb[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    const outA = []
    const outB = []
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (ta[i] === tb[j]) {
        outA.push({ text: ta[i++], changed: false })
        outB.push({ text: tb[j++], changed: false })
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) outA.push({ text: ta[i++], changed: true })
      else outB.push({ text: tb[j++], changed: true })
    }
    while (i < n) outA.push({ text: ta[i++], changed: true })
    while (j < m) outB.push({ text: tb[j++], changed: true })
    const same = outB.filter((p) => !p.changed && p.text.trim()).length
    const total = tb.filter((t) => t.trim()).length || 1
    return { a: outA, b: outB, similar: same / total >= 0.4 }
  }

  /** Pairs each run of removed lines with the added lines right after it, line by line. */
  function pairWords(lines) {
    const out = new Map()
    let i = 0
    while (i < lines.length) {
      if (lines[i].op !== '-') {
        i++
        continue
      }
      const del = []
      while (i < lines.length && lines[i].op === '-') del.push(i++)
      const add = []
      while (i < lines.length && lines[i].op === '+') add.push(i++)
      for (let k = 0; k < Math.min(del.length, add.length); k++) {
        const w = wordDiff(lines[del[k]].text, lines[add[k]].text)
        if (!w.similar) continue
        out.set(del[k], w.a)
        out.set(add[k], w.b)
      }
    }
    return out
  }

  function diffText(lines) {
    const pre = node('pre', 'mapi-reader-text mapi-reader-diff')
    const CONTEXT = 2
    const near = lines.map((_, i) =>
      lines.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((l) => l.op !== ' '),
    )
    const words = pairWords(lines)
    let skipped = 0
    const flush = () => {
      if (skipped) pre.append(node('div', 'mapi-line-skip', `… ${skipped} unchanged line${skipped > 1 ? 's' : ''}`))
      skipped = 0
    }
    lines.forEach((l, i) => {
      if (changesOnly && !near[i]) return void skipped++
      flush()
      const cls = l.op === '+' ? 'mapi-line-add' : l.op === '-' ? 'mapi-line-del' : 'mapi-line'
      const row = node('div', cls)
      row.append(node('span', 'mapi-line-op', l.op === ' ' ? ' ' : l.op === '+' ? '+' : '−'))
      const text = node('span', 'mapi-line-text')
      const parts = words.get(i)
      if (parts) {
        // A line that was edited, not replaced: the words that changed stand out.
        for (const p of parts) text.append(p.changed ? node('mark', 'mapi-word', p.text) : document.createTextNode(p.text))
      } else text.textContent = l.text || ' '
      row.append(text)
      pre.append(row)
    })
    flush()
    return pre
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (reader) closeReader()
      else if (steps) steps.show(null)
      return
    }
    if (!steps) return
    if (e.key === 'ArrowRight') steps.go(1)
    else if (e.key === 'ArrowLeft') steps.go(-1)
  })

  let seq = 0
  function draw() {
    seq++
    vscode.postMessage({
      type: 'draw',
      seq,
      focus: state.focus[state.focus.length - 1] || null,
      compare: state.compare,
    })
  }

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'changed') return draw()
    if (data.type === 'doc') return showReader(data)
    if (data.seq !== seq) return
    if (data.type === 'drawn') return paint(data.res, data.fileName)
    if (data.type === 'failed') {
      // A remembered drill-down whose group no longer exists: fall back to the whole map.
      if (state.focus.length) {
        state.focus = []
        save()
        return draw()
      }
      showError(data.message)
    }
  })

  draw()
})()
