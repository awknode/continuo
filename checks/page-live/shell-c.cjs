'use strict'
// Film Suite page-live section W15Shell (lane w15-shell; run alone with --only W15Shell).
// Item 1 (FRM-009): Continuo is findable. Reference: Hermes' own Ctrl+K ranking (apps/desktop/src/app/command-palette/
//   index.tsx scoreItem: every typed word must be in the label or the keywords; label hits rank first) and its plugin list
//   (contrib/runtime-loader.ts: the row shows plugin.name). VS Code / Resolve name a command "<Product>: <verb>".
// Item 2 (FRM-039): Start centred. Reference: board S1 (Start) and Lightroom's / Resolve's project grid: the Recent cards
//   sit on the axis of the logotype and the buttons; a short list does not hang off the left edge.
const { importCandidate } = require('../lib/mount.cjs')
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

// A copy of Hermes' scoreItem (index.tsx), so the step ranks the rows the way the palette does.
const scoreItem = (item, needle) => {
  const label = item.label.toLowerCase(), keys = (item.keywords || []).join(' ').toLowerCase()
  const terms = needle.split(/\s+/).filter(Boolean)
  if (terms.some(t => !label.includes(t) && !keys.includes(t))) return 0
  if (label === needle) return 1
  if (label.startsWith(needle)) return 0.9
  const words = label.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.includes(needle)) return 0.85
  if (words.some(w => w.startsWith(needle))) return 0.8
  if (label.includes(needle)) return 0.7
  if (terms.every(t => label.includes(t))) return 0.6
  return 0.4
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W15Shell'

  // ---- item 1: FRM-009 ------------------------------------------------------
  const { plugin } = importCandidate(PL.FILE)
  PL.step(plugin.id === 'film-suite' && plugin.name === 'Continuo', `${at} FRM-009: the plugin is listed as "Continuo" (id stays film-suite) ${JSON.stringify({ id: plugin.id, name: plugin.name })}`)
  PL.step(typeof plugin.description === 'string' && /^Continuo\b/.test(plugin.description) && !/Shoot|Film Making/.test(plugin.description), `${at} FRM-009: the plugin description names Continuo, not Shoot ${JSON.stringify(plugin.description)}`)
  await PL.install('full', {})
  const reg = await page.evaluate(() => window.__registered.map(c => ({ area: c.area, id: c.id, title: c.title || '', data: c.data ? { id: c.data.id, label: c.data.label, path: c.data.path, keywords: c.data.keywords || [], hasRun: typeof c.data.run === 'function' } : null })))
  const rows = reg.filter(c => c.area === 'palette' && c.data && c.data.label && c.data.hasRun).map(c => c.data)
  const route = reg.find(c => c.area === 'routes')
  const nav = reg.find(c => c.area === 'sidebar.nav')
  PL.step(route && route.title === 'Continuo' && nav && nav.data.label === 'Continuo' && nav.data.path === route.data.path, `${at} FRM-009: the page tab and the sidebar row say Continuo and open the page ${JSON.stringify({ route: route && route.title, nav: nav && nav.data })}`)
  for (const q of ['continuo', 'continuo open', 'film suite', 'open film suite']) {
    const ranked = rows.map(r => ({ label: r.label, score: scoreItem(r, q) })).filter(r => r.score > 0).sort((a, b) => b.score - a.score)
    PL.step(ranked.length > 0 && ranked[0].label === 'Continuo: Open', `${at} FRM-009: Ctrl+K "${q}" ranks "Continuo: Open" first ${JSON.stringify(ranked.slice(0, 3))}`)
  }
  // Reopen without a restart: the row navigates to the page's route, which Hermes' host.navigate fronts (sdk navigate
  // calls syncWorkspaceRoute even when the hash does not change).
  await page.evaluate(() => { window.__navigated.length = 0 })
  const ran = await page.evaluate(() => window.__runPalette('Continuo: Open'))
  const navd = await page.evaluate(() => window.__navigated.slice())
  PL.step(ran && navd.length === 1 && navd[0] === route.data.path, `${at} FRM-009: "Continuo: Open" opens the page route ${JSON.stringify({ ran, navd, path: route && route.data.path })}`)

  // ---- item 2: FRM-039 ------------------------------------------------------
  const START = '[data-testid="project-start"]'
  const recentFake = list => `(() => { const base = window.fakeRest; const list = ${JSON.stringify(list)}
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: list.map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true })) }) : base(u, o) })()`
  const LISTS = [[['7', 'Harbour Demo']], [['7', 'Harbour Demo'], ['8', 'Night bus']], [['7', 'Harbour Demo'], ['8', 'Night bus'], ['9', 'Project A'], ['a', 'Meadow suit test']]]
  for (const size of [{ tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }, { tag: '1280', w: 1280, h: 900, frame: null }, { tag: '1600', w: 1600, h: 1000, frame: null }]) {
    for (const list of LISTS) {
      await setSize(PL, size)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
      await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, recentFake(list)] })
      await page.waitForFunction(([s, n]) => document.querySelectorAll(s + ' .fss-tile').length === n + 1 && document.fonts.status === 'loaded' && document.getAnimations().length === 0, [START, list.length], { timeout: 8000 })
      const m = await page.evaluate(s => {
        const root = document.querySelector(s), R = e => e.getBoundingClientRect()
        const w = R(root.querySelector('[data-testid="start-wordmark"]')), b = R(root.querySelector('[data-testid="start-actions"]'))
        const tiles = [...root.querySelectorAll('.fss-tile')].map(R)
        const left = Math.min(...tiles.map(t => t.left)), right = Math.max(...tiles.map(t => t.right))
        const head = R(root.querySelector('.fss-h'))
        return { word: (w.left + w.right) / 2, bar: (b.left + b.right) / 2, grid: (left + right) / 2, left, right, headLeft: head.left, rows: new Set(tiles.map(t => Math.round(t.top))).size }
      }, START)
      PL.step(Math.abs(m.grid - m.word) <= 1 && Math.abs(m.bar - m.word) <= 1 && Math.abs(m.headLeft - m.left) <= 1,
        `${at} ${size.tag} FRM-039 (${list.length} recent + Loose work): the Recent cards sit on the axis of the logotype and the buttons, the "Recent" head on the cards' left edge ${JSON.stringify(m)}`)
      if (list.length === 2) await PL.shot(`w15-start-${size.tag}`)
    }
  }

  // ---- item 3: MED-051 ------------------------------------------------------
  // Reference: Lightroom Loupe / the Image page bar (src/image/module/film-suite-image-module.js fw-bar): ghost icon
  // buttons, tooltip = action + key, no key legend under the picture. Harbour Demo shape: a folder of pictures and clips.
  const ROOT = 'D:/harbour-demo'
  const FILES = (() => { const now = Date.now() / 1000, out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60 })
    out.push({ path: `${ROOT}/clips/c0.mp4`, name: 'c0.mp4', kind: 'video', bytes: 9000, modified: now - 7200, duration: 5, fps: 24, frame_count: 120, stream_count: 1 })
    return out })()
  const PROJECT = { project_id: 'prj_' + 'b7'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
  const SEED = ([files, root, p]) => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/media/list') return { assets: files, errors: [], summary: { files_found: files.length, files_returned: files.length, truncated: false, truncated_reason: null, max_depth: 2, per_root: [{ root, files_found: files.length, dirs_skipped: 0 }], sounds_unread: 0 } }
      if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true, item_count: files.length, cover: null }] }
      if (url === '/projects/open' || url === '/projects/open-recent') return { project: p, shoot: { revision: 1, state: { approvedRoots: [root] } } }
      return base(url, opts)
    }
  }
  const LB = '[data-testid="lightbox"]', LIB = '[data-testid="film-suite-media"]', BAR = '[data-testid="frame-bar"]'
  const lbRead = () => page.evaluate(lb => {
    const L = document.querySelector(lb); if (!L) return null
    const btns = [...L.querySelectorAll('button, [role=status].fw-btn')].filter(b => b.getClientRects().length && !b.closest('.fsh-player') && !b.closest('[data-testid="lb-marks"]') && !b.classList.contains('fsp-lb-nav'))
    const framed = btns.filter(b => { const c = getComputedStyle(b); return parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== 'none' && !/rgba\(0, 0, 0, 0\)|transparent/.test(c.borderTopColor) })
    const text = btns.filter(b => [...b.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || [...b.querySelectorAll('span:not(.fw-sr)')].some(e => e.textContent.trim()))
    const notSquare = btns.filter(b => { const r = b.getBoundingClientRect(); return Math.abs(r.width - r.height) > 0.5 || r.height < 24 })
    const untitled = btns.filter(b => !b.title || !b.getAttribute('aria-label'))
    return { n: btns.length, ids: btns.map(b => b.dataset.testid), framed: framed.map(b => b.dataset.testid), text: text.map(b => b.dataset.testid), notSquare: notSquare.map(b => b.dataset.testid), untitled: untitled.map(b => b.dataset.testid),
      titles: Object.fromEntries(btns.map(b => [b.dataset.testid, b.title])), keys: L.querySelectorAll('[data-testid="lb-keys"]').length, legend: /Esc close|← → files|← → results/.test(L.textContent) }
  }, LB)
  for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, ROOT, PROJECT])})`] })
    await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
    await page.click(START + ' [data-testid="project-recent"]')
    await page.waitForFunction(([b, n]) => ((document.querySelector(b + ' [data-testid="film-suite-project"]') || {}).title || '').includes(n), [BAR, PROJECT.name], { timeout: 8000 })
    await page.click(BAR + ' [data-testid="film-suite-media-tab"]')
    await page.waitForSelector(LIB, { timeout: 8000 })
    const src = await page.$(LIB + ' [data-testid="media-source-files"]')
    // Design change fix-141 W15Shell (not a weakened check): at 496 the place select names a folder as folder:<root> (no 'files' option since the place select).
    if (src) await src.click(); else await page.selectOption(LIB + ' [data-testid="media-lib-bin"]', 'folder:' + ROOT)
    if (await page.locator(LIB + ' [data-testid="media-show-files"]').count()) await page.click(LIB + ' [data-testid="media-show-files"]')
    await page.waitForSelector(LIB + ` [data-testid="media-file-tile"][data-id="${ROOT}/pictures/p0.png"]`, { timeout: 8000 })
    await page.click(LIB + ` [data-testid="media-file-tile"][data-id="${ROOT}/pictures/p0.png"]`)
    await page.click(LIB + ' [data-testid="media-file-large"]')
    await page.waitForSelector(LB + ' [data-testid="lb-zoom"]', { timeout: 8000 })
    await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 5000 })
    const r = await lbRead()
    PL.step(r && r.n >= 4 && r.framed.length === 0 && r.text.length === 0 && r.notSquare.length === 0 && r.untitled.length === 0,
      `${at} ${size.tag} MED-051: the large view's actions are ghost icon buttons (0 framed, 0 text, square >= 24 px, tooltip + label) ${JSON.stringify(r)}`)
    PL.step(r && /Esc/.test(r.titles['lb-close'] || '') && r.keys === 0 && !r.legend, `${at} ${size.tag} MED-051: no key legend line; Close names its key in the tooltip ${JSON.stringify(r && { keys: r.keys, legend: r.legend, close: r.titles['lb-close'] })}`)
    await PL.shot(`w15-lightbox-${size.tag}`)
    // The keys stay: right arrow = next file, left arrow = back, Esc closes.
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(lb => (document.querySelector(lb + ' [data-testid="lb-file-title"]') || {}).textContent === 'p1.png', LB, { timeout: 4000 })
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction(lb => (document.querySelector(lb + ' [data-testid="lb-file-title"]') || {}).textContent === 'p0.png', LB, { timeout: 4000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(lb => !document.querySelector(lb), LB, { timeout: 4000 })
    PL.step(await page.locator(LB).count() === 0, `${at} ${size.tag} MED-051: the keys still work (right arrow p1.png, left arrow p0.png, Esc closes)`)
  }
  // ---- item 4: FRM-041 ------------------------------------------------------
  // Reference: Resolve's / Premiere's project name in the status bar: one line, cut with an ellipsis, the disclosure
  // chevron centred on the text line. Register acceptance: Script at 840 with a long name, light and dark.
  {
    const LONG = { project_id: 'prj_' + 'c4'.repeat(16), name: 'Die Bootsverleiherin am Hafen von Kappeln', revision: 1, approved_roots: [] }
    const SEED4 = p => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true, item_count: 0, cover: null }] }
        if (url === '/projects/open' || url === '/projects/open-recent') return { project: p, shoot: { revision: 1, state: {} } }
        return base(url, opts) } }
    const CHIP = BAR + ' [data-testid="film-suite-project"]'
    // Ink rows of a box (Pillow-style, from the page's own pixels): the vertical centre of what is drawn.
    const inkCentre = async box => {
      const { PNG } = require(require('path').join(process.env.NODE_PATH, 'pngjs'))
      const png = PNG.sync.read(await page.screenshot({ clip: box }))
      const lum = (x, y) => { const i = (y * png.width + x) * 4; return 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2] }
      const bg = lum(0, 0), rows = []
      for (let y = 0; y < png.height; y++) { let on = false; for (let x = 0; x < png.width && !on; x++) on = Math.abs(lum(x, y) - bg) > 40; if (on) rows.push(y) }
      return rows.length ? box.y + (rows[0] + rows[rows.length - 1] + 1) / 2 : null
    }
    for (const size of [{ tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }, { tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      for (const mode of ['dark', 'light']) {
        await setSize(PL, size)
        await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; window.__storage['filmSuite.page.jobsOpen'] = false })
        await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData({ views: scriptViews(LONG.name) })), FRAME_FAKE, `(${SEED4})(${JSON.stringify(LONG)})`] })
        await theme(page, mode)
        await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
        await page.click(START + ' [data-testid="project-recent"]')
        await page.waitForFunction(([c, n]) => ((document.querySelector(c) || {}).title || '').includes(n), [CHIP, LONG.name], { timeout: 8000 })
        await page.waitForFunction(() => document.fonts.status === 'loaded' && document.getAnimations().length === 0, null, { timeout: 5000 })
        const m = await page.evaluate(c => {
          const chip = document.querySelector(c), name = chip.querySelector('.fsb-project-name'), caret = chip.querySelector('.fsb-caret')
          const R = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom } }
          const bar = R(document.querySelector('[data-testid="frame-bar"]'))
          if (!name) return { compact: true, chip: R(chip), caret: caret && R(caret), bar, clipped: chip.scrollWidth > chip.clientWidth + 1 }
          const cs = getComputedStyle(name)
          return { compact: false, chip: R(chip), name: R(name), caret: R(caret), bar, text: name.textContent, over: name.scrollWidth > name.clientWidth, block: /^(block|inline-block)$/.test(cs.display), nowrap: cs.whiteSpace === 'nowrap', ellipsis: cs.textOverflow === 'ellipsis', lines: Math.round(name.getBoundingClientRect().height / parseFloat(cs.lineHeight || '16')) }
        }, CHIP)
        if (m.compact) {
          PL.step(size.tag === '496' && m.caret && m.caret.r <= m.chip.r + 0.5 && !m.clipped, `${at} ${size.tag} ${mode} FRM-041: the compact bar shows the project as an icon + chevron, nothing cut ${JSON.stringify(m)}`)
          continue
        }
        // Changed by w39-regress: right after a project opens the chip is locked for the 400 ms state save (1aec74e5,
        // w11-shell M-23: "Locked while work runs"), and since 6c3e1846 (w33-design GEM-201 point 12; DESIGN.md Controls
        // "Disabled") a locked chip is drawn at 40 % ink (was 55 %). At 1600 the ink was read inside that lock, where the
        // 1.75 px chevron is too faint for the pixel reader (caretInk null in dark). The alignment is a fact of the
        // resting chip: the step waits for the lock to end (a condition, no fixed time), requires that it did end, and
        // then measures exactly as before.
        const rest = await page.waitForFunction(c => { const e = document.querySelector(c); let op = 1; for (let n = e; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity); return e.getAttribute('aria-disabled') !== 'true' && !e.disabled && op === 1 && / · Change project$/.test(e.title) }, CHIP, { timeout: 8000 }).then(() => true, () => false)
        m.rest = rest
        const nameInk = await inkCentre({ x: Math.round(m.name.x), y: Math.round(m.chip.y), width: Math.max(1, Math.round(m.name.w)), height: Math.round(m.chip.h) })
        const caretInk = await inkCentre({ x: Math.round(m.caret.x), y: Math.round(m.chip.y), width: Math.max(1, Math.round(m.caret.w)), height: Math.round(m.chip.h) })
        m.nameInk = nameInk; m.caretInk = caretInk
        const cut = size.tag === '840'
        PL.step(m.rest && m.text === LONG.name && m.nowrap && m.ellipsis && m.block && (!cut || m.over) && m.caret.r <= m.chip.r + 0.5 && m.chip.r <= m.bar.r && nameInk !== null && caretInk !== null && Math.abs(caretInk - nameInk) <= 1.5,
          `${at} ${size.tag} ${mode} FRM-041: the project name is one line${cut ? ' cut with an ellipsis' : ''} (block box, nowrap, text-overflow ellipsis) and the chevron's ink sits on the text line (|${caretInk} - ${nameInk}| <= 1.5) ${JSON.stringify(m)}`)
        if (cut) await PL.shot(`w15-project-name-840-${mode}`)
      }
    }
    await theme(page, 'dark')
  }

  // Leave the harness as the shared sections expect it (1600 page, no split frame).
  await setSize(PL, { tag: '1600', w: 1600, h: 1000, frame: null })
}
