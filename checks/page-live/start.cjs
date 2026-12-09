'use strict'
// Film Suite page-live section Start (lane w1-frame, item 2; run alone with --only Start).
// The start screen B-S1 (approval B, Start, board B-start-s1) with lockup A of C-lockup (approval
// of the name): "Film Suite" small and spaced above the CONTINUO wordmark, one line, at most two buttons, Recent
// as a picture grid with Loose work last, the whole surface takes a drop and shows its target only while
// something is dragged over it. Measured, at 1600 x 1000 and 496 x 790, dark and light:
// - the lockup: the kicker reads Film Suite and sits above the wordmark Continuo, much smaller, letter-spaced,
//   both centred on one axis; the wordmark is the page's heading
// - one line of text; exactly two buttons (New project…, Open folder…), one primary
// - Recent: tiles with a 16:9 picture (radius 0), a name and the backend's item count; Loose work last;
//   3 columns wide, 2 in the split tile; "All projects" when there are more
// - very first start: the line changes to the drop-first wording, no project tiles
// - drag: no drop target in the DOM before; one dashed target over the whole screen while dragging; gone on
//   leave; a dropped picture on the very first start chooses Loose work and opens it in Image
// - the bar R2 under Start once a project is decided (Start is a page of the bar)
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const path = require('path')
const { PNG } = require(path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
const { SIZES, audit, noHScroll, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'Start'
  const START = '[data-testid="project-start"]'
  const PROJECTS = [['7', 'Harbour film'], ['8', 'Night bus'], ['9', 'Project A'], ['a', 'Meadow suit test'], ['b', 'Lighthouse grade'], ['c', 'Old reel']]
  const recentFake = list => `(() => { const base = window.fakeRest; const list = ${JSON.stringify(list)}
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: list.map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true })) })
      : u === '/projects/open-recent' ? Promise.resolve({ project: { project_id: o.body.project_id, name: (list.find(([c]) => 'prj_' + c.repeat(32) === o.body.project_id) || [0, 'x'])[1], revision: 1 }, shoot: { revision: 1, state: {} } })
      : base(u, o) })()`
  const read = () => page.evaluate(s => {
    const root = document.querySelector(s); if (!root) return null
    const R = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2 } }
    const k = root.querySelector('[data-testid="start-kicker"]'), w = root.querySelector('[data-testid="start-wordmark"]')
    if (!k || !w) return { missing: 'lockup', h1: [...document.querySelectorAll('[data-testid="film-suite-page"] h1')].map(h => h.textContent) }
    const kc = getComputedStyle(k), wc = getComputedStyle(w)
    // Lane 1.2.6: the gear is the row's last button now (FRM-050); the actions it counts are the text buttons.
    const btns = [...root.querySelectorAll('[data-testid="start-actions"] button:not([data-testid="start-settings"])')].map(b => ({ t: b.textContent.trim(), primary: b.dataset.variant !== 'secondary' && b.dataset.variant !== 'ghost' }))
    const tiles = [...root.querySelectorAll('.fss-tile')].map(t => { const pic = t.querySelector('.fss-pic'); const pr = pic.getBoundingClientRect()
      return { id: t.dataset.testid, name: (t.querySelector('.fss-name') || {}).textContent, sub: (t.querySelector('.fss-sub') || {}).textContent || '', ratio: Math.round((pr.width / pr.height) * 100) / 100, rad: parseFloat(getComputedStyle(pic).borderTopLeftRadius), x: Math.round(pr.left), y: Math.round(pr.top), img: Boolean(pic.querySelector('img')) } })
    const lines = [...root.querySelectorAll('p')].filter(p => p.getClientRects().length && !p.closest('.fss-tile') && !p.closest('[data-testid="start-lockup"]')).map(p => p.textContent.trim())
    return { kicker: k.textContent, word: w.textContent, wordTag: w.tagName, kPx: parseFloat(kc.fontSize), wPx: parseFloat(wc.fontSize), kSpacing: parseFloat(kc.letterSpacing) / parseFloat(kc.fontSize), kUpper: kc.textTransform, wUpper: wc.textTransform,
      kAbove: R(k).y + R(k).h <= R(w).y + 1, axis: Math.abs(R(k).cx - R(w).cx), lines, btns, tiles, cols: new Set(tiles.map(t => t.x)).size, all: Boolean(root.querySelector('[data-testid="start-all"]')),
      drop: root.querySelectorAll('[data-testid="start-drop"]').length, first: root.classList.contains('is-first'), h1: [...document.querySelectorAll('[data-testid="film-suite-page"] h1')].map(h => h.textContent) }
  }, START)
  const drag = (type, files = []) => page.evaluate(([s, type, files]) => {
    const dt = new DataTransfer(); for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }))
    const el = document.querySelector(s); el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, relatedTarget: type === 'dragleave' ? document.body : null }))
  }, [START, type, files])
  const PNG1 = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 15, 4, 0, 9, 251, 3, 253, 227, 85, 242, 156, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]

  for (const size of SIZES) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, recentFake(PROJECTS)] })
    await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 6000 }).catch(() => {})
    await page.waitForTimeout(600)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(200)
      const s = await read()
      // A build without lockup A (7b13841: the heading "Projects") fails here and stops: the rest measures the lockup.
      PL.step(Boolean(s && !s.missing), `${at} ${W} ${mode}: the start screen carries the Continuo lockup ${JSON.stringify(s && s.missing ? s : 'present')}`)
      if (!s || s.missing) return
      // The ink gap between the kicker and the wordmark, read from the pixels of the lockup (C-lockup A: 9 px of gap
      // over a 54 px high wordmark = 0.17; accepted 0.12-0.25).
      const ink = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } }, START + ' [data-testid="start-lockup"]')
      const buf = await page.screenshot({ clip: ink })
      const png = PNG.sync.read(buf), lum = (x, y) => { const i = (y * png.width + x) * 4; return 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2] }
      const bgL = lum(0, 0), inked = []
      for (let y = 0; y < png.height; y++) { let on = false; for (let x = 0; x < png.width && !on; x++) on = Math.abs(lum(x, y) - bgL) > 50; inked.push(on) }
      const runs = []; inked.forEach((on, y) => { if (on && (y === 0 || !inked[y - 1])) runs.push([y, y]); else if (on) runs[runs.length - 1][1] = y })
      const big = runs.length >= 2 ? runs.slice(1).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a)) : null
      const gap = big ? big[0] - runs[0][1] - 1 : null, ratio = big ? gap / (big[1] - big[0] + 1) : null
      PL.step(ratio !== null && ratio >= 0.12 && ratio <= 0.25, `${at} ${W} ${mode}: the kicker sits ${gap} px above the wordmark's ink (${ratio && ratio.toFixed(2)} of its ${big && big[1] - big[0] + 1} px height; C-lockup A: 0.17) ${JSON.stringify(runs)}`)
      PL.step(s && s.kicker === 'Film Suite' && s.word === 'Continuo' && s.wordTag === 'H1' && s.kUpper === 'uppercase' && s.wUpper === 'uppercase' && s.kAbove && s.axis <= 1.5 && s.wPx >= 4 * s.kPx && s.kSpacing >= 0.25 && JSON.stringify(s.h1) === '["Continuo"]',
        `${at} ${W} ${mode}: lockup A: FILM SUITE (${s && s.kPx} px, spacing ${s && s.kSpacing.toFixed(2)} em) above CONTINUO (${s && s.wPx} px, the only heading), centred on one axis (${s && s.axis.toFixed(1)} px)`)
      // Lane w46-eg G-b (FRM-048): one quiet gear, names Continuo settings.
      // Design change (not a weakened check): lane 1.2.6 (FRM-050, issue #18, approved by the artist) moves the gear from the
      // screen's top right corner (under Hermes' self-drawn window buttons in its new look) to the LAST button of the
      // actions row, after New project… and Open folder…; was "top right (<= 24 px from the corner), outside New/Open".
      // Everything else is kept: Hermes' ghost Button, its radius, >= 24 px, the glyph, >= 3:1; now also: 28 px as
      // before, vertically centred on the two buttons, right of them in the same row, and nothing in the corner.
      const g = await page.evaluate(s => { const b = document.querySelector(s + ' [data-testid="start-settings"]'); if (!b) return null; const r = b.getBoundingClientRect(), root = document.querySelector(s).getBoundingClientRect(), cs = getComputedStyle(b)
        const bar = b.closest('[data-testid="start-actions"]'), all = bar ? [...bar.querySelectorAll('button')] : [], text = all.filter(x => x !== b).map(x => x.getBoundingClientRect())
        const mid = x => x.top + x.height / 2
        return { label: b.getAttribute('aria-label'), variant: b.dataset.variant, inBar: Boolean(bar), last: all[all.length - 1] === b, text: b.textContent.trim(), right: Math.round(root.right - r.right), top: Math.round(r.top - root.top), w: Math.round(r.width), h: Math.round(r.height), rad: parseFloat(cs.borderTopLeftRadius), svg: Boolean(b.querySelector('svg.fw-ic')),
          centred: text.length === 2 && text.every(t => Math.abs(mid(t) - mid(r)) <= 1), afterOpen: text.length === 2 && r.left >= Math.max(...text.map(t => t.right)),
          // the glyph's stroke against the composited page background (non-text contrast, WCAG 1.4.11: >= 3:1)
          contrast: (() => { const rgb = v => (v.match(/[\d.]+/g) || []).map(Number); const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
            let bg = [255, 255, 255]; const chain = []; for (let n = b.parentElement; n; n = n.parentElement) chain.push(n); for (const n of chain.reverse()) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3) { const a = c.length > 3 ? c[3] : 1; bg = bg.map((v, i) => v * (1 - a) + c[i] * a) } }
            const ink = rgb(getComputedStyle(b.querySelector('svg')).stroke), a = ink.length > 3 ? ink[3] : 1, fg = bg.map((v, i) => v * (1 - a) + ink[i] * a)
            return Math.round(((Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05)) * 100) / 100 })() } }, START)
      PL.step(g && g.label === 'Continuo settings' && g.variant === 'ghost' && g.inBar && g.last && g.text === '' && g.centred && g.afterOpen && !(g.right <= 24 && g.top <= 24) && g.w === 28 && g.h === 28 && g.svg && g.contrast >= 3,
        `${at} ${W} ${mode}: a quiet gear (Hermes' ghost Button, its radius; ${g && g.w}x${g && g.h}, contrast ${g && g.contrast}:1), icon only, is the last button of the actions row after New/Open, centred on them, not in the corner, labelled "Continuo settings" ${JSON.stringify(g)}`)
      PL.step(s && s.lines.length === 0 && JSON.stringify(s.btns.map(b => b.t)) === '["New project…","Open folder…"]' && s.btns.filter(b => b.primary).length === 1,
        `${at} ${W} ${mode}: one line and exactly two buttons, New project… the one primary ${JSON.stringify(s && { lines: s.lines, btns: s.btns })}`)
      const projects = s ? s.tiles.filter(t => t.id === 'project-recent') : []
      const want = size.frame ? 3 : 5
      PL.step(s && projects.length === want && s.tiles[s.tiles.length - 1].id === 'project-loose' && s.tiles[s.tiles.length - 1].name === 'Loose work' && s.cols === (size.frame ? 2 : 3) && s.all && s.tiles.every(t => Math.abs(t.ratio - 16 / 9) < 0.03 && t.rad === 0),
        `${at} ${W} ${mode}: Recent is a picture grid of ${s && s.cols} columns: ${projects.length} projects then Loose work last, 16:9 pictures with radius 0, "All projects" for the rest ${JSON.stringify(s && s.tiles.map(t => [t.name, t.ratio, t.rad]))}`)
      PL.step(s && projects.every(t => /^\d+ items?$/.test(t.sub)) && /^Not in a project · \d+ items?$/.test(s.tiles[s.tiles.length - 1].sub) && s.tiles.some(t => t.img),
        `${at} ${W} ${mode}: each tile names the backend's item count (no invented dates), Loose work says "Not in a project"; covers come from the media feed ${JSON.stringify(s && s.tiles.map(t => t.sub))}`)
      // Radius: our own controls (tiles, All projects); New project… / Open folder… are Hermes' Button (its radius).
      const m = await audit(page, START, { ownOnly: true })
      PL.step(m && m.lowC.length === 0 && m.small.length === 0 && m.lowCtl.length === 0 && m.roundCtl.length === 0, `${at} ${W} ${mode}: start text >= 11 px and >= 4.5:1 (lowest ${m && m.minC}), controls >= 24 px, our controls radius <= 4 px ${JSON.stringify(m && { low: m.lowC, small: m.small, ctl: m.lowCtl, round: m.roundCtl })}`)
      const nh = await noHScroll(page)
      PL.step(nh.ok, `${at} ${W} ${mode}: no horizontal scroll ${JSON.stringify(nh.off)}`)
      await PL.shot(`start-${W}-${mode}`)
    }
    await theme(page, 'dark')
    // Drag: no target before, one over the whole screen while dragging, none after leaving.
    const s0 = await read()
    await drag('dragenter', [{ name: 'beacon.png', type: 'image/png', bytes: PNG1 }]); await drag('dragover', [{ name: 'beacon.png', type: 'image/png', bytes: PNG1 }]); await page.waitForTimeout(150)
    const d1 = await page.evaluate(s => { const d = document.querySelector(s + ' [data-testid="start-drop"]'); const root = document.querySelector(s).getBoundingClientRect(); if (!d) return null; const r = d.getBoundingClientRect(); const cs = getComputedStyle(d)
      return { text: d.textContent.trim(), dashed: cs.borderTopStyle, cover: r.width >= root.width - 20 && r.height >= root.height - 20, events: cs.pointerEvents } }, START)
    await PL.shot(`start-drag-${W}`)
    await drag('dragleave'); await page.waitForTimeout(150)
    const s2 = await read()
    PL.step(s0.drop === 0 && d1 && /^drop to open$/i.test(d1.text) && d1.dashed === 'dashed' && d1.cover && d1.events === 'none' && s2.drop === 0,
      `${at} ${W}: no drop target before a drag; while dragging one dashed target covers the whole screen ("Drop to open"); gone after leaving ${JSON.stringify({ before: s0.drop, during: d1, after: s2.drop })}`)
  }

  // Lane w46-eg G-b (FRM-048): the gear opens Continuo's page in Hermes Settings > Plugins (host.navigate with the
  // SDK's pluginSettingsHref('film-suite'): Hermes lands on the entry's own page, no ppage needed); a host whose SDK
  // gives no settings link shows no gear.
  await page.evaluate(() => { window.__navigated.length = 0 })
  await page.click(START + ' [data-testid="start-settings"]')
  const nav = await page.evaluate(() => window.__navigated.slice())
  PL.step(JSON.stringify(nav) === '["/settings?tab=plugins&plugin=film-suite"]', `${at}: the gear navigates once to Continuo's settings page ${JSON.stringify(nav)}`)
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, recentFake(PROJECTS), '(() => { window.__noSettingsHref = true })()'] })
  await page.waitForSelector(START, { timeout: 6000 })
  const hidden = await page.evaluate(s => document.querySelectorAll(s + ' [data-testid="start-settings"]').length, START)
  await page.evaluate(() => { window.__noSettingsHref = false })
  PL.step(hidden === 0, `${at}: without a settings link from the SDK no gear is shown (${hidden})`)

  // Very first start: no projects yet -> the drop-first line, Loose work only, centred.
  await setSize(PL, SIZES[0])
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, recentFake([])] })
  await page.waitForSelector(START, { timeout: 6000 }); await page.waitForTimeout(500)
  const f = await read()
  // Changed by w21-pkg (BCK-212): the very first start also offers the Sample film tile, before Loose work (still last).
  PL.step(f && f.first && f.lines.length === 0 && f.tiles.length === 2 && f.tiles[0].id === 'start-sample' && f.tiles[1].id === 'project-loose',
    `${at} first start: the drop-first line, no project tiles, the Sample film, Loose work stays one click away ${JSON.stringify(f && { first: f.first, lines: f.lines, tiles: f.tiles.map(t => t.name) })}`)
  PL.step(await page.locator('[data-testid="frame-bar"]').count() === 0, `${at} first start: no bar before the first decision (the start screen is alone)`)
  await PL.shot('start-first-1600')
  // A picture dropped here: Loose work is chosen and the picture opens in Image (the same import as the canvas).
  await drag('dragenter', [{ name: 'beacon.png', type: 'image/png', bytes: PNG1 }])
  await page.evaluate(([s, bytes]) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], 'beacon.png', { type: 'image/png' })); document.querySelector(s).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })) }, [START, PNG1])
  await page.waitForFunction(() => window.__fm.imports.length === 1, null, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(600)
  const dr = await page.evaluate(() => ({ imports: window.__fm.imports, page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, start: Boolean(document.querySelector('[data-testid="project-start"]')), project: (document.querySelector('[data-testid="film-suite-project"]') || {}).textContent }))
  PL.step(dr.imports.length === 1 && dr.imports[0].file_name === 'beacon.png' && dr.imports[0].keys.includes('data_b64') && dr.page === 'image' && !dr.start && /^Loose work/.test(dr.project || ''),
    `${at} first start: a dropped picture chooses Loose work, is imported once (bytes, its name) and Image opens with it ${JSON.stringify(dr)}`)
  // Start as a page of the bar: back to Start, the bar stays with Start current, the page waits underneath.
  await page.click('[data-testid="frame-page-start"]'); await page.waitForTimeout(500)
  const sb = await page.evaluate(() => ({ start: Boolean(document.querySelector('[data-testid="project-start"]')), cur: (document.querySelector('[data-testid="frame-bar"] [aria-selected="true"]') || { dataset: {} }).dataset.page, bar: document.querySelector('[data-testid="frame-bar"]').getBoundingClientRect().bottom === document.querySelector('#page').getBoundingClientRect().bottom, image: Boolean(document.querySelector('[data-slot="image"] [data-image-workbench]')) }))
  PL.step(sb.start && sb.cur === 'start' && sb.bar && sb.image, `${at}: Start from the bar shows the start screen above the bar (Start current) and keeps Image mounted underneath ${JSON.stringify(sb)}`)
  await PL.shot('start-in-bar-1600')
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  PL.step(await page.locator(START).count() === 0 && (await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page)) === 'image', `${at}: Esc returns from Start to the page it came from (Image)`)
  PL.frame = null
}
