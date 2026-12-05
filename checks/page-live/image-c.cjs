'use strict'
// Film Suite page-live section W16IMG (--only W16Img), lane w16-img. Every step is red on the base bundle (53b407a7).
// Register rows IMG-134 (zoom off without a picture), the 496 picture-count chip (control heights), FRM-041 (project name ellipsis).
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const fresh = async (size = { width: 1600, height: 1000 }) => {
    PL.frame = null
    await P().setViewportSize(size)
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  }
  const generate = async () => {
    await P().fill(q('textarea[aria-label="Prompt"]'), 'a quay at dawn, 35mm')
    await P().click(q('[data-testid="fim-generate"]'))
    await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, { timeout: 15000 })
  }
  const settled = () => P().waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || (a.effect && a.effect.getTiming().iterations === Infinity)), null, { timeout: 8000 })
  const toEdit = async () => {
    await P().click(q('[data-testid="fw-workspace"] [data-view="edit"]'))
    await P().waitForSelector(q('[data-testid="fim"][data-ws="edit"]'), { timeout: 8000 })
    await settled()
  }

  // ---- Item 1 (IMG-134): the zoom group (−, readout, +, Fit, 1:1) is disabled while no picture is on the stage, in Create
  // and Edit, each title naming the reason; with a picture every control is active again. Agent parity: state.image.canvas
  // (the zoom state Hermes reads; set_canvas refuses without it) is published exactly while the zoom is enabled.
  // Reference: Lightroom Classic / Photoshop without a document (View > Zoom commands greyed).
  const ZOOM = ['fw-zoom-out', 'fw-zoom-readout', 'fw-zoom-in', 'fw-zoom-fit', 'fw-zoom-100']
  const zoomState = () => P().evaluate(([s, ids]) => {
    const g = document.querySelector(s + '.fw-bar .fw-zoom')
    // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
    const ctl = ids.map(id => { const el = document.querySelector(s + `[data-testid="${id}"]`); return el ? { id, disabled: el.disabled || el.getAttribute('aria-disabled') === 'true', title: el.title, pressed: el.getAttribute('aria-pressed'), text: el.textContent.trim(), w: Math.round(el.getBoundingClientRect().width) } : { id, missing: true } })
    return { group: Boolean(g), enabledAttr: g ? g.getAttribute('data-enabled') : null, ctl }
  }, [IM, ZOOM])
  // The published state settles on the page's own publish: wait for the bridge state to match the stage, never for time.
  const publishedCanvas = want => P().waitForFunction(w => { const st = window.__fake.bridge.state; return Boolean(st) && Boolean(st.canvas) === w }, want, { timeout: 8000 }).then(() => true, () => false)
  // Off: no percentage in the readout (a dash; Photoshop leaves the field blank without a document).
  const allOff = z => z.group && z.enabledAttr === 'false' && z.ctl.every(c => !c.missing && c.disabled && /· No picture open$/.test(c.title) && c.pressed !== 'true') && z.ctl.find(c => c.id === 'fw-zoom-readout').text === '\u2013'
  const allOn = z => z.group && z.enabledAttr === 'true' && z.ctl.every(c => !c.missing && !c.disabled && !/No picture/.test(c.title)) && /^\d+%$/.test(z.ctl.find(c => c.id === 'fw-zoom-readout').text)
  await fresh()
  await settled()
  const createEmpty = await zoomState()
  const createEmptyAgent = await publishedCanvas(false)
  PL.step(allOff(createEmpty) && createEmptyAgent, `W16IMG item 1 (IMG-134): empty Create: all five zoom controls disabled with "· No picture open" in the title, none pressed; the agent state carries no canvas ${JSON.stringify({ createEmpty, createEmptyAgent })}`)
  await PL.shot('w16img-1-zoom-create-empty')
  await toEdit()
  const editEmpty = await zoomState()
  const editEmptyAgent = await publishedCanvas(false)
  PL.step(allOff(editEmpty) && editEmptyAgent, `W16IMG item 1 (IMG-134): empty Edit: all five zoom controls disabled with the reason, the agent state carries no canvas ${JSON.stringify({ editEmpty, editEmptyAgent })}`)
  await PL.shot('w16img-1-zoom-edit-empty')
  // Disabled means inert: a click on Fit / 1:1 / + changes nothing on an empty stage.
  for (const id of ['fw-zoom-fit', 'fw-zoom-100', 'fw-zoom-in']) await P().locator(q(`[data-testid="${id}"]`)).click({ force: true, timeout: 2000 }).catch(e => { PL.step(false, `W16IMG item 1: ${id} cannot be clicked at all: ${e.message.split('\n')[0]}`) })
  const editAfterClicks = await zoomState()
  PL.step(allOff(editAfterClicks), `W16IMG item 1 (IMG-134): clicking the disabled Fit / 1:1 / + on an empty Edit stage leaves the group off ${JSON.stringify(editAfterClicks)}`)
  // With a picture: Create and Edit are active again; the agent state publishes the canvas.
  await P().click(q('[data-testid="fw-workspace"] [data-view="result"]'))
  await P().waitForSelector(q('[data-testid="fim"]:not([data-ws="edit"])'), { timeout: 8000 })
  await generate()
  await settled()
  const createPic = await zoomState()
  const createPicAgent = await publishedCanvas(true)
  PL.step(allOn(createPic) && createPicAgent, `W16IMG item 1 (IMG-134): Create with a picture: all five zoom controls active, the agent state carries the canvas ${JSON.stringify({ createPic, createPicAgent })}`)
  await PL.shot('w16img-1-zoom-create-picture')
  // Widths stable across values (BRIEF 4a.3): the readout keeps its width between the dash and a percentage.
  const rw = z => z.ctl.find(c => c.id === 'fw-zoom-readout').w
  PL.step(rw(createEmpty) === rw(createPic) && rw(createEmpty) >= 64, `W16IMG item 1 (IMG-134): the zoom readout keeps its width with and without a picture (${rw(createEmpty)} vs ${rw(createPic)} px)`)
  await toEdit()
  const editPic = await zoomState()
  const editPicAgent = await publishedCanvas(true)
  PL.step(allOn(editPic) && editPicAgent, `W16IMG item 1 (IMG-134): Edit with a picture: all five zoom controls active, the agent state carries the canvas ${JSON.stringify({ editPic, editPicAgent })}`)
  await PL.shot('w16img-1-zoom-edit-picture')

  // ---- Item 2: the picture-count select beside Generate (.fim-batch-n, .fw-box-n-sel) is one of the control heights
  // {24, 28, 30, 36} (DESIGN.md §2 Inspector; checks/lib/design-grammar.cjs CONTROL_HEIGHTS) at 1600 and 496, dark and
  // light; it takes the footer row's height (the Generate primary's 36), as Lightroom's export count beside its button.
  const { CONTROL_HEIGHTS } = require('../lib/design-grammar.cjs')
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = light => P().evaluate(([on, css]) => { let s = document.getElementById('w16img-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w16img-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }, [light, LIGHT])
  // `own` is the height of the same chip class where the footer rule `.fw-insp-f>.fim-batch-n` does not stretch it (Box's
  // Variants select beside Apply is `.fw-box-n-sel` alone; the real app measured the strip at 32 in the w15 bench at 496
  // light): a clone without `fim-batch-n` in the same footer row, measured, then removed.
  const chip = () => P().evaluate(async s => {
    const box = document.querySelector(s + '[data-testid="fim-batch-n"]'); if (!box) return null
    const sel = box.querySelector('select, .fw-select, button'), gen = document.querySelector(s + '[data-testid="fim-generate"]')
    const r = e => e.getBoundingClientRect(), b = r(box), c = r(sel), g = gen ? r(gen) : null
    const twin = box.cloneNode(true); twin.className = 'fw-box-n-sel'; twin.removeAttribute('data-testid'); twin.setAttribute('aria-hidden', 'true')
    box.parentElement.appendChild(twin)
    await new Promise(f => requestAnimationFrame(f))
    const own = Math.round(r(twin.querySelector('.fw-select')).height)
    twin.remove()
    return { box: Math.round(b.height), select: Math.round(c.height), own, gen: g ? Math.round(g.height) : null, shown: b.width > 0 && c.width > 0, parent: box.parentElement.className, tok: getComputedStyle(box).getPropertyValue('--fw-box-sel').trim() }
  }, IM)
  for (const size of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    await fresh(size)
    await settled()
    for (const light of [false, true]) {
      await theme(light)
      const m = await chip()
      const tag = `${size.width} ${light ? 'light' : 'dark'}`
      PL.step(Boolean(m && m.shown && CONTROL_HEIGHTS.includes(m.box) && CONTROL_HEIGHTS.includes(m.select) && CONTROL_HEIGHTS.includes(m.own) && m.select === m.box && (m.gen === null || (m.select === m.gen && m.own === m.gen))),
        `W16IMG item 2 at ${tag}: the picture-count select beside Generate measures a control height {${CONTROL_HEIGHTS.join(',')}} and the Generate primary's height, in the Create footer and as Box's Variants select (the class without the footer rule) ${JSON.stringify(m)}`)
      await PL.shot(`w16img-2-chip-${size.width}-${light ? 'light' : 'dark'}`)
    }
    await theme(false)
  }

  // ---- Width sweep (BRIEF 4a.6): the Image bar with the zoom group and the footer count chip, with a picture and
  // without, at 496-1920 px in 40 px steps and at the artist's split (the suite tile beside the chat, 840 px): nothing
  // clipped in the bar (scrollWidth), no horizontal scroll of the page, every shown zoom control inside the bar and the
  // 36 px bar, the chip a control height and inside the footer.
  {
    const sweep = () => P().evaluate(([s, H]) => {
      const bar = document.querySelector(s + '[data-testid="fw-bar"]'), foot = document.querySelector(s + '.fw-insp-f')
      const root = document.querySelector(s + '[data-testid="fim"]') || document.querySelector('[data-slot="image"]')
      if (!bar) return { missing: 'bar' }
      const br = bar.getBoundingClientRect(), vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
      // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
      const zoom = [...bar.querySelectorAll('.fw-zoom button')].filter(vis).map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid, in: r.left >= br.left - 0.5 && r.right <= br.right + 0.5 && r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5, dis: (e.disabled || e.getAttribute('aria-disabled') === 'true') } })
      const chip = document.querySelector(s + '[data-testid="fim-batch-n"]'), cr = chip && vis(chip) ? chip.getBoundingClientRect() : null, fr = foot ? foot.getBoundingClientRect() : null
      const se = document.scrollingElement
      return { barH: Math.round(br.height), barClip: bar.scrollWidth - bar.clientWidth, pageScroll: se.scrollWidth - se.clientWidth, rootScroll: root ? root.scrollWidth - root.clientWidth : 0, zoom,
        chipH: cr ? Math.round(cr.height) : null, chipIn: cr && fr ? cr.left >= fr.left - 0.5 && cr.right <= fr.right + 0.5 : null, chipOk: cr ? H.includes(Math.round(cr.height)) : null }
    }, [IM, CONTROL_HEIGHTS])
    const ok = (m, pic) => !m.missing && m.barH === 36 && m.barClip <= 0 && m.pageScroll <= 0 && m.rootScroll <= 0 && m.zoom.length >= 3 && m.zoom.every(z => z.in && z.dis === !pic) && (m.chipH === null || (m.chipOk && m.chipIn))
    const widths = []; for (let x = 496; x <= 1920; x += 40) widths.push(x)
    widths.push(840) // the artist's split width (the suite tile of a 1456 px window)
    for (const pic of [false, true]) {
      await fresh({ width: 1600, height: 1000 })
      if (pic) await generate()
      await settled()
      const bad = []
      for (const width of widths) {
        await P().setViewportSize({ width, height: 1000 }); await settled()
        // The bar re-lays out on its ResizeObserver (useFrameWidth): wait until the root has the new width and the bar's
        // geometry is the same on two consecutive frames (a layout signal, never a time).
        await P().waitForFunction(([s, vw]) => {
          const root = document.querySelector(s + '[data-testid="fim"]'), bar = document.querySelector(s + '[data-testid="fw-bar"]'); if (!root || !bar) return false
          const k = [window.innerWidth === vw, root.clientWidth, bar.scrollWidth, bar.clientWidth, bar.children.length].join(',')
          const same = window.__w16sweep === k; window.__w16sweep = k; return same && window.innerWidth === vw
        }, [IM, width], { timeout: 8000, polling: 'raf' })
        const m = await sweep(); if (!ok(m, pic)) bad.push({ width, ...m })
      }
      PL.step(bad.length === 0, `W16IMG sweep ${pic ? 'with a picture' : 'empty'}: Image bar 36 px, nothing clipped, no page scroll, the zoom group inside the bar and ${pic ? 'active' : 'disabled'}, the count chip a control height inside the footer at ${widths.length} widths 496-1920 ${JSON.stringify(bad.slice(0, 4))}`)
    }
  }
  // ---- Item 3 (FRM-041): the project name in the bottom bar at 840 (Script, light and dark, long name) ends in the
  // ellipsis glyph, never cut at a letter; the chevron sits centred on the text line. Measured three ways: the text's
  // Range is wider than the name box (scrollWidth > clientWidth); the rightmost ink in the name box is the "…" (three
  // dots: a glyph no taller than a third of the x-line, sitting on the baseline, as wide as a probe "…" in the same
  // font); the chevron's box centre and ink centre within 1 px of the text line's centre (Range line box) and ink.
  // Reference: Resolve's / Premiere's project name in the status bar (one line, ellipsis, chevron on the line).
  {
    const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const { setSize, theme: frameTheme } = require('../lib/frame-measure.cjs')
    const { PNG } = require(require('path').join(process.env.NODE_PATH, 'pngjs'))
    const LONG = { project_id: 'prj_' + 'd5'.repeat(16), name: 'Die Bootsverleiherin am Hafen von Kappeln', revision: 1, approved_roots: [] }
    const SEED = p => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true, item_count: 0, cover: null }] }
        if (url === '/projects/open' || url === '/projects/open-recent') return { project: p, shoot: { revision: 1, state: {} } }
        return base(url, opts) } }
    const BAR = '[data-testid="frame-bar"]', CHIP = BAR + ' [data-testid="film-suite-project"]', START = '[data-testid="project-start"]'
    // Ink of a clip from the page's own pixels: rows and columns that differ from the clip's corner colour.
    const ink = async box => {
      const png = PNG.sync.read(await P().screenshot({ clip: box }))
      const lum = (x, y) => { const i = (y * png.width + x) * 4; return 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2] }
      const bg = lum(0, 0), on = (x, y) => Math.abs(lum(x, y) - bg) > 40
      const cols = []; for (let x = 0; x < png.width; x++) { let c = false; for (let y = 0; y < png.height && !c; y++) c = on(x, y); cols.push(c) }
      const rowsIn = (x0, x1) => { const rows = []; for (let y = 0; y < png.height; y++) { let c = false; for (let x = x0; x <= x1 && !c; x++) c = on(x, y); if (c) rows.push(y) } return rows }
      return { w: png.width, h: png.height, cols, rowsIn }
    }
    for (const mode of ['light', 'dark']) {
      await setSize(PL, { tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } })
      await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; window.__storage['filmSuite.page.jobsOpen'] = false })
      await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData({ views: scriptViews(LONG.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify(LONG)})`] })
      await frameTheme(P(), mode)
      await P().waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
      await P().click(START + ' [data-testid="project-recent"]')
      await P().waitForFunction(([c, n]) => ((document.querySelector(c) || {}).title || '').includes(n), [CHIP, LONG.name], { timeout: 8000 })
      await P().waitForFunction(() => document.fonts.status === 'loaded' && document.getAnimations().length === 0, null, { timeout: 5000 })
      const m = await P().evaluate(c => {
        const chip = document.querySelector(c), name = chip && chip.querySelector('.fsb-project-name'), caret = chip && chip.querySelector('.fsb-caret')
        if (!name || !caret) return { missing: true }
        const R = r => ({ x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom })
        const range = document.createRange(); range.selectNodeContents(name.firstChild || name)
        // one text line = one distinct line top among the Range's rects (the clipped overflow reports a second rect on the same line)
        const lines = [...range.getClientRects()].filter((r, i, all) => all.findIndex(o => Math.abs(o.top - r.top) < 1) === i)
        const cs = getComputedStyle(name)
        // A probe "…" in the same font: the width the ellipsis glyph takes.
        const probe = document.createElement('span'); probe.textContent = '\u2026'; probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font}`; document.body.appendChild(probe)
        const ellW = probe.getBoundingClientRect().width; probe.remove()
        const x = document.createElement('span'); x.textContent = 'x'; x.style.cssText = `position:absolute;visibility:hidden;font:${cs.font}`; document.body.appendChild(x)
        const xr = x.getBoundingClientRect(); x.remove()
        return { text: name.textContent, scrollW: name.scrollWidth, clientW: name.clientWidth, name: R(name.getBoundingClientRect()), textW: Math.round(range.getBoundingClientRect().width), lines: lines.length,
          line: lines.length ? R(lines[0]) : null, caret: R(caret.getBoundingClientRect()), chip: R(chip.getBoundingClientRect()), ellW, fontPx: parseFloat(cs.fontSize), xH: xr.height, css: [cs.display, cs.whiteSpace, cs.textOverflow, cs.overflowX].join(' ') }
      }, CHIP)
      if (m.missing) { PL.step(false, `W16IMG item 3 (FRM-041) at 840 ${mode}: no project name / chevron in the bar ${JSON.stringify(m)}`); continue }
      const nb = { x: Math.floor(m.name.x), y: Math.floor(m.chip.y), width: Math.max(1, Math.ceil(m.name.w)), height: Math.round(m.chip.h) }
      const ni = await ink(nb)
      // The tail of the name's ink must be the ellipsis: scanning from the right, the columns whose ink lies only in the
      // 3 rows above and on the text's baseline (dots) span about one "…" (>= 0.6 and <= 1 glyph + 1 px; the first dot may
      // touch the last letter in dark), hold 3 separate dots, and the column left of them carries a letter (ink above).
      const allRows = ni.rowsIn(0, ni.w - 1), textTop = allRows[0], baseRow = allRows[allRows.length - 1], textH = allRows.length ? baseRow - textTop + 1 : 0
      const glyphEnd = ni.cols.lastIndexOf(true)
      let first = glyphEnd + 1
      for (let x = glyphEnd; x >= 0; x--) { if (!ni.cols[x]) { first = x; continue } const r = ni.rowsIn(x, x); if (r[0] < baseRow - 2) break; first = x }
      while (first <= glyphEnd && !ni.cols[first]) first++
      let dotsN = 0; for (let x = first; x <= glyphEnd; x++) if (ni.cols[x] && (x === first || !ni.cols[x - 1])) dotsN++
      const span = glyphEnd - first + 1, tailRows = glyphEnd >= 0 && span > 0 ? ni.rowsIn(first, glyphEnd) : []
      const tailBot = baseRow, tailH = tailRows.length ? tailRows[tailRows.length - 1] - tailRows[0] + 1 : 0
      const dots = glyphEnd > 0 && dotsN === 3 && tailH <= 3 && span >= Math.floor(m.ellW * 0.6) && span <= Math.ceil(m.ellW) + 1 && first > 0
      const ci = await ink({ x: Math.floor(m.caret.x), y: Math.floor(m.chip.y), width: Math.max(1, Math.ceil(m.caret.w)), height: Math.round(m.chip.h) })
      const cRows = ci.rowsIn(0, ci.w - 1)
      // The text line's ink centre without descenders: from the top of the ink to the baseline (the dots' bottom).
      const nameInk = allRows.length ? nb.y + (textTop + tailBot + 1) / 2 : null
      const caretInk = cRows.length ? Math.floor(m.chip.y) + (cRows[0] + cRows[cRows.length - 1] + 1) / 2 : null
      const lineMid = m.line ? m.line.y + m.line.h / 2 : null, caretMid = m.caret.y + m.caret.h / 2
      const got = { ...m, tail: { first, glyphEnd, span, dotsN, tailH, textH, dots }, nameInk, caretInk, lineMid, caretMid }
      PL.step(m.text === LONG.name && m.scrollW > m.clientW && m.lines === 1 && m.textW > m.clientW && dots,
        `W16IMG item 3 (FRM-041) at 840 ${mode}: the long project name is cut with the ellipsis glyph: scrollWidth ${m.scrollW} > clientWidth ${m.clientW}, one line, the rightmost ink in the name box is "…" (dots ${tailH}px high of ${textH}px text, ${span}px wide, ${dotsN} dots, for a ${m.ellW.toFixed(1)}px glyph) ${JSON.stringify(got)}`)
      PL.step(lineMid !== null && Math.abs(caretMid - lineMid) <= 1 && nameInk !== null && caretInk !== null && Math.abs(caretInk - nameInk) <= 1,
        `W16IMG item 3 (FRM-041) at 840 ${mode}: the chevron sits centred on the text line: box centre ${caretMid.toFixed(1)} vs line ${lineMid && lineMid.toFixed(1)}, ink ${caretInk} vs text ink ${nameInk} (each <= 1 px) ${JSON.stringify(got)}`)
      await PL.shot(`w16img-3-project-840-${mode}`)
    }
  }
}
