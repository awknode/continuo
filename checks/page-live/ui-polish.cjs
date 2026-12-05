'use strict'
// Film Suite page-live section W16Ui (lane w16-ui; run alone with --only W16Ui).
// MED-055: in the large view (lightbox) the previous/next arrows and the action icons are clearly visible at rest:
// non-text contrast >= 3:1 against the ground they sit on (WCAG 2.2 SC 1.4.11), measured in PIXELS of a screenshot
// (anti-aliased strokes included), each arrow a ghost icon button with a grab area >= 28 px whose drawn arrow is a real
// icon (ink >= 12 px tall, base: a 14 px text glyph "‹" of ~4x7 px ink), and the icon row flush with the meta line
// (the first icon's glyph box starts on the meta text's left edge, +-1 px; DOM). 1600 and 496, light and dark.
// Reference: DESIGN.md Controls (ghost icon button `.fw-btn-icon`, square, tooltip), Lightroom Loupe / macOS Photos
// (large chevrons beside the picture, toolbar glyphs aligned with the info text), WCAG 2.2 SC 1.4.11.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W16Ui'
  const START = '[data-testid="project-start"]', LB = '[data-testid="lightbox"]', LIB = '[data-testid="film-suite-media"]', BAR = '[data-testid="frame-bar"]'
  // Harbour Demo shape (as W15Shell): a folder of pictures and one clip.
  const ROOT = 'D:/harbour-demo'
  const FILES = (() => { const now = Date.now() / 1000, out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60 })
    out.push({ path: `${ROOT}/clips/c0.mp4`, name: 'c0.mp4', kind: 'video', bytes: 9000, modified: now - 7200, duration: 5, fps: 24, frame_count: 120, stream_count: 1 })
    return out })()
  const PROJECT = { project_id: 'prj_' + 'c8'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
  const SEED = ([files, root, p]) => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/media/list') return { assets: files, errors: [], summary: { files_found: files.length, files_returned: files.length, truncated: false, truncated_reason: null, max_depth: 2, per_root: [{ root, files_found: files.length, dirs_skipped: 0 }], sounds_unread: 0 } }
      if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true, item_count: files.length, cover: null }] }
      if (url === '/projects/open' || url === '/projects/open-recent') return { project: p, shoot: { revision: 1, state: { approvedRoots: [root] } } }
      return base(url, opts)
    }
  }
  // Pixels: screenshot a box, decode it in the page (canvas), return the ground colour (the most frequent pixel), the
  // highest WCAG contrast of any pixel against it, and the ink bounding box (pixels at >= 1.5:1 against the ground).
  const pixels = async (box, pad = 0) => {
    const clip = { x: Math.max(0, Math.floor(box.x - pad)), y: Math.max(0, Math.floor(box.y - pad)), width: Math.ceil(box.w + 2 * pad), height: Math.ceil(box.h + 2 * pad) }
    const png = (await page.screenshot({ clip })).toString('base64')
    return page.evaluate(async ([b64, clip]) => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob())
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0)
      const d = cx.getImageData(0, 0, img.width, img.height).data, sx = img.width / clip.width
      const count = new Map(); for (let i = 0; i < d.length; i += 4) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; count.set(k, (count.get(k) || 0) + 1) }
      const g = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0], G = [(g >> 16) & 255, (g >> 8) & 255, g & 255]
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
      const LG = lum(G); let max = 1, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const i = (y * img.width + x) * 4, L = lum([d[i], d[i + 1], d[i + 2]]), r = (Math.max(L, LG) + 0.05) / (Math.min(L, LG) + 0.05)
        if (r > max) max = r; if (r >= 1.5) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) } }
      return { ground: G.join(','), contrast: Math.round(max * 100) / 100, ink: x1 < 0 ? null : { x: clip.x + x0 / sx, y: clip.y + y0 / sx, w: (x1 - x0 + 1) / sx, h: (y1 - y0 + 1) / sx } }
    }, [png, clip])
  }
  const boxOf = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }, sel)
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))))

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
    // Design change fix-141 W16Ui (not a weakened check): at 496 the place select names a folder as folder:<root> (no 'files' option since the place select).
    if (src) await src.click(); else await page.selectOption(LIB + ' [data-testid="media-lib-bin"]', 'folder:' + ROOT)
    if (await page.locator(LIB + ' [data-testid="media-show-files"]').count()) await page.click(LIB + ' [data-testid="media-show-files"]')
    await page.waitForSelector(LIB + ` [data-testid="media-file-tile"][data-id="${ROOT}/pictures/p1.png"]`, { timeout: 8000 })
    await page.click(LIB + ` [data-testid="media-file-tile"][data-id="${ROOT}/pictures/p1.png"]`)
    await page.click(LIB + ' [data-testid="media-file-large"]')
    await page.waitForFunction(lb => (document.querySelector(lb + ' [data-testid="lb-file-title"]') || {}).textContent === 'p1.png', LB, { timeout: 8000 })
    for (const mode of ['dark', 'light']) {
      const tag = `${size.tag} ${mode}`
      await theme(page, mode)
      await page.mouse.move(1, 1)
      await settle()
      // ---- the arrows: ghost icon buttons, grab area >= 28 px, a drawn icon, >= 3:1 at rest ----
      const arrows = []
      for (const id of ['lb-prev', 'lb-next']) {
        const sel = `${LB} [data-testid="${id}"]`
        const dom = await page.evaluate(s => { const e = document.querySelector(s), c = getComputedStyle(e), r = e.getBoundingClientRect(), ic = e.querySelector('svg')
          return { w: Math.round(r.width), h: Math.round(r.height), ghost: e.classList.contains('fw-btn-icon') && (c.backgroundColor === 'rgba(0, 0, 0, 0)' || c.backgroundColor === 'transparent'), svg: Boolean(ic), text: [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()), label: e.getAttribute('aria-label'), title: e.title, disabled: e.disabled } }, sel)
        const px = await pixels(await boxOf(sel))
        arrows.push({ id, ...dom, ...px })
      }
      PL.step(arrows.every(a => !a.disabled && a.ghost && a.svg && !a.text && a.w >= 28 && a.h >= 28 && a.label && /\(←\)|\(→\)/.test(a.title)), `${at} ${tag} MED-055: previous/next are ghost icon buttons (an icon, no text glyph), grab area >= 28 px, label + tooltip with the key ${JSON.stringify(arrows.map(a => ({ id: a.id, w: a.w, h: a.h, ghost: a.ghost, svg: a.svg, text: a.text })))}`)
      PL.step(arrows.every(a => a.ink && a.ink.h >= 12 && a.ink.w >= 6 && a.contrast >= 3), `${at} ${tag} MED-055: each arrow is drawn >= 12 px tall and reaches >= 3:1 against its ground at rest (pixels) ${JSON.stringify(arrows.map(a => ({ id: a.id, ink: a.ink && { w: Math.round(a.ink.w), h: Math.round(a.ink.h) }, contrast: a.contrast, ground: a.ground })))}`)
      // ---- the action icons at rest: >= 3:1 (pixels), grab area >= 28 px, the row flush with the meta line ----
      const acts = await page.evaluate(lb => [...document.querySelectorAll(lb + ' [data-testid="lb-info"] .fsp-lb-act')].filter(e => e.getClientRects().length && !e.disabled)
        .map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid, x: r.left, y: r.top, w: r.width, h: r.height } }), LB)
      const icons = []
      for (const a of acts) { const px = await pixels(a); icons.push({ id: a.id, w: Math.round(a.w), h: Math.round(a.h), contrast: px.contrast, ink: px.ink }) }
      const meta = await page.evaluate(lb => { const m = document.querySelector(lb + ' [data-testid="lb-file-meta"]'); const rg = document.createRange(); rg.selectNodeContents(m); const r = rg.getBoundingClientRect()
        const ic = document.querySelector(lb + ' [data-testid="lb-info"] .fsp-lb-act svg'); return { x: r.left, glyph: ic ? ic.getBoundingClientRect().left : null } }, LB)
      const first = icons[0]
      PL.step(icons.length >= 3 && icons.every(i => i.w >= 28 && i.h >= 28 && i.contrast >= 3), `${at} ${tag} MED-055: the action icons are >= 28 px and reach >= 3:1 against their ground at rest (pixels) ${JSON.stringify(icons.map(i => [i.id, i.w, i.h, i.contrast]))}`)
      PL.step(first && meta.glyph !== null && Math.abs(meta.glyph - meta.x) <= 1, `${at} ${tag} MED-055: the icon row stands flush with the meta line (first icon's glyph box ${Math.round(meta.glyph * 10) / 10} vs meta text ${Math.round(meta.x * 10) / 10})`)
      await PL.shot(`w16-lightbox-${size.tag}-${mode}`)
    }
    await theme(page, 'dark')
    // The keys and the arrows still move: click next, then previous.
    await page.click(`${LB} [data-testid="lb-next"]`)
    await page.waitForFunction(lb => (document.querySelector(lb + ' [data-testid="lb-file-title"]') || {}).textContent === 'p2.png', LB, { timeout: 4000 })
    await page.click(`${LB} [data-testid="lb-prev"]`)
    await page.waitForFunction(lb => (document.querySelector(lb + ' [data-testid="lb-file-title"]') || {}).textContent === 'p1.png', LB, { timeout: 4000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(lb => !document.querySelector(lb), LB, { timeout: 4000 })
    PL.step(await page.locator(LB).count() === 0, `${at} ${size.tag} MED-055: the arrows still step (p1 -> p2 -> p1) and Esc closes`)
  }
}
