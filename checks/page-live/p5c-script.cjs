'use strict'
// Film Suite page-live section P5cScript (lane p5c-scr; run alone with --only P5cScript).
// The Script page Write to ship standard (charter Script decisions 5 revised, 11, 12, 13), against the REAL
// script modules (checks/lib/script-backend.py) and a script shaped like the artist's (tests/backend/fixtures/
// script/p14-bootsverleih-preamble.fountain: a preamble with the cast, then 21 headings, 14 of them "INT. RATHAUS ...").
// 1. Toolbar = the Image bar idiom: Element (value field + chevron, fixed width) | Undo Redo (frameless square
//    icons) | Import… Export (frameless text) | View Focus; groups >= 12 px apart; 36 px bar; at <= 900 px the
//    file and view groups fold into More (⋯), nothing clips at 496.
// 2. The preamble is not a scene: "21 scenes", list row 1 unnumbered (meta tier), the first heading is 1, no strip
//    cell, its inspector shows only its length; Hermes' suite state lists 21 scenes.
// 3. The page is a sheet: paper vs desk Δ >= 12 (screenshot pixels, 20x20 patches) in both themes, >= 16 px desk
//    between pages, the page number "N." top right of the next page where pdf.py prints it (baseline 36+12 pt).
// 4. Scene list rows: the heading wraps to two lines, every row's visible text unique, lengths on one right edge,
//    never "8/8"; the current row a neutral fill with pixel Δ >= 12 to its neighbour.
// 5. Strip: number + shortened place per cell, a dashed tile without picture, the current scene's cell selected
//    (neutral) and in view. Inspector "In this scene" = the scene's speakers; never a status sentence.
// Measured at 1600 x 1000 and 496 x 790, dark and light. No fixed waits.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, lastBridge, seedScript } = require('../lib/frame-fake.cjs')
const { audit, setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const SCRIPT = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleih-preamble.fountain'), 'utf8')
const { scriptBar } = require('../lib/script-bar.cjs')

function startBackend(dir) {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, [path.join(ROOT, 'checks', 'lib', 'script-backend.py'), path.join(ROOT, 'backend', 'film-suite'), dir], { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    child.stderr.on('data', d => { err += d })
    child.stdout.once('data', d => { try { resolve({ child, port: JSON.parse(String(d)).port }) } catch (e) { reject(new Error('script backend: ' + d + err)) } })
    child.once('exit', code => reject(new Error('script backend exited ' + code + ': ' + err)))
  })
}
const request = (port, method, p, body) => new Promise((resolve, reject) => {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const rq = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
    let out = ''; res.on('data', d => { out += d }); res.on('end', () => { try { resolve(JSON.parse(out)) } catch (e) { reject(e) } })
  })
  rq.on('error', reject); rq.end(raw)
})

function P5C_SCRIPT() {
  const base = window.fakeRest
  window.__p5c = { calls: [], pending: new Set(), off: false }
  window.__p5cEmit = async () => { if (window.__p5c.off) return; for (const e of await window.__p5cEvents()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __p5cDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p5cEmit()).catch(() => null).finally(() => window.__p5c.pending.delete(p)); window.__p5c.pending.add(p) }
  window.__p5cDrain = async () => { window.__p5c.off = true; while (window.__p5c.pending.size) await Promise.all([...window.__p5c.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p5c.calls.push({ url, body })
    const out = await window.__p5cCall(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

/** Mean RGB of a w x h patch of a PNG screenshot (pngjs). */
function patchMean(png, x, y, w = 20, h = 20) {
  const sum = [0, 0, 0]
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = ((y + j) * png.width + (x + i)) * 4; for (let c = 0; c < 3; c++) sum[c] += png.data[k + c] }
  return sum.map(v => Math.round(v / (w * h)))
}
// Hermes sets --ui-bg-editor (the live window, install 103: editor (12,13,16) on chrome (15,16,19), Δ 3); the frame
// fake does not, so the section sets it as the live theme does: a hair darker than chrome in dark, white in light.
async function hermesTheme(page, mode) {
  await theme(page, mode)
  await page.evaluate(m => {
    let s = document.getElementById('p5c-editor-bg')
    if (!s) { s = document.createElement('style'); s.id = 'p5c-editor-bg'; document.head.appendChild(s) }
    s.textContent = `:root{--ui-bg-editor:${m === 'dark' ? 'color-mix(in srgb,#000 15%,var(--ui-bg-chrome))' : '#ffffff'}}`
  }, mode)
}
const delta = (a, b) => Math.max(...[0, 1, 2].map(i => Math.abs(a[i] - b[i])))

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5cScript'
  const SS = '[data-slot="script"] '
  const { PNG } = require(path.join(process.env.NODE_PATH || '', 'pngjs'))
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p5c-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  await page.exposeFunction('__p5cCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p5cEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const settled = () => page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 4000 }).then(() => true).catch(() => false)
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async size => {
    const PROJECT = { project_id: 'prj_' + '0123456789'[n++].repeat(32), name: 'Rathaus', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: SCRIPT })
    const real = await realRead()
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P5C_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 120 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .sp-break')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    return real
  }
  // The bar: every shown control in order, its box, frame colour, label clipping, square-ness.
  const bar = () => page.evaluate(s => {
    const top = document.querySelector(s + '[data-testid="script-toolbar"]'); if (!top) return null
    const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'
    const tb = top.getBoundingClientRect()
    const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 1; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return p.length > 3 ? p[3] : 1 }
    const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;height:var(--fw-bar-h)'; top.appendChild(probe); const barH = probe.getBoundingClientRect().height; probe.remove()
    const ctl = [...top.querySelectorAll('button')].filter(b => shown(b) && !b.closest('[role="menu"]')).map(b => {
      const r = b.getBoundingClientRect(), cs = getComputedStyle(b)
      return { id: b.dataset.testid || '', label: b.getAttribute('aria-label') || b.textContent.trim(), text: b.textContent.trim(), framed: cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0 && alpha(cs.borderTopColor) > 0, chev: Boolean(b.querySelector('svg')) && b.textContent.trim() !== '', svg: Boolean(b.querySelector('svg')),
        x: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, top: Math.round(r.top - tb.top), bottom: Math.round(tb.bottom - r.bottom), clip: b.scrollWidth > b.clientWidth + 0.5, out: r.right > tb.right + 0.5 || r.left < tb.left - 0.5, group: (b.closest('[data-group]') || {}).dataset ? (b.closest('[data-group]').dataset.group || '') : '', bg: cs.backgroundColor, accent: cs.backgroundColor === getComputedStyle(document.documentElement).getPropertyValue('--dt-primary-solid').trim() }
    })
    const groups = [...top.querySelectorAll('[data-group]')].filter(shown).map(g => { const r = g.getBoundingClientRect(); return { g: g.dataset.group, x: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10 } })
    return { h: Math.round(tb.height * 10) / 10, barH, sw: top.scrollWidth, cw: top.clientWidth, ctl, groups }
  }, SS)
  try {
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      const W = size.tag
      const real = await open(size)
      const order = real.state.order.filter(x => typeof x === 'string')
      const pre = order[0], first = order[1]
      for (const mode of ['dark', 'light']) {
        await hermesTheme(page, mode)
        await settled()
        // ---- 1. The toolbar.
        const b = await bar()
        const ids = b.ctl.map(c => c.id)
        // Changed by w20-plan (planning board round 2, variant A): Write | Board sits after the document name, before Element.
        // Changed by w21-gatefix (w20-plan2, owner-approved planning board 6: the view switch is Write | Board | Previz): Previz follows Board; exact order, as strict.
        const want = W === '1600' ? ['script-view-write', 'script-view-board', 'script-view-previz', 'script-element', 'script-undo', 'script-redo', 'script-file', 'script-view-menu-button', 'script-focus'] : ['script-show-scenes', 'script-view-write', 'script-view-board', 'script-view-previz', 'script-element', 'script-undo', 'script-redo', 'script-more', 'script-show-scene']
        PL.step(JSON.stringify(ids) === JSON.stringify(want), `${at} ${W} ${mode}: the bar's controls in order ${want.join(' · ')} (got ${ids.join(' · ')})`)
        const el = b.ctl.find(c => c.id === 'script-element')
        const framed = b.ctl.filter(c => c.framed).map(c => c.id)
        PL.step(JSON.stringify(framed) === '["script-element"]' && Boolean(el && el.chev), `${at} ${W} ${mode}: only the Element value field has a frame, and it has a chevron (framed: ${JSON.stringify(framed)}, chevron ${el && el.chev})`)
        const icons = b.ctl.filter(c => ['script-undo', 'script-redo', 'script-focus', 'script-more'].includes(c.id))
        PL.step(icons.length === (W === '1600' ? 3 : 3) && icons.every(c => c.svg && c.text === '' && Math.abs(c.w - c.h) < 0.5 && c.label && !c.framed), `${at} ${W} ${mode}: Undo, Redo, ${W === '1600' ? 'Focus' : 'More'} are square frameless icon buttons with aria-label ${JSON.stringify(icons.map(c => [c.id, c.label, c.w, c.h, c.svg, c.text]))}`)
        const gaps = b.groups.slice(1).map((g, i) => Math.round((g.x - b.groups[i].r) * 10) / 10)
        PL.step(b.groups.length >= (W === '1600' ? 4 : 3) && gaps.every(g => g >= 12), `${at} ${W} ${mode}: the groups ${JSON.stringify(b.groups.map(g => g.g))} stand >= 12 px apart ${JSON.stringify(gaps)}`)
        PL.step(b.barH === 36 && Math.abs(b.h - 36) < 0.5 && b.ctl.every(c => c.top >= 0 && c.bottom >= 0 && c.h >= 24) && Boolean(el && Math.abs(el.h - 28) < 0.5), `${at} ${W} ${mode}: the bar is --fw-bar-h (${b.barH}) = ${b.h} px high, every control inside it and >= 24 px, the Element field 28 px (tokens resolve) ${JSON.stringify(b.ctl.map(c => [c.id, c.h, c.top, c.bottom]))}`)
        PL.step(b.sw <= b.cw && b.ctl.every(c => !c.clip && !c.out), `${at} ${W} ${mode}: nothing in the bar clipped or outside it (bar ${b.sw}/${b.cw}) ${JSON.stringify(b.ctl.filter(c => c.clip || c.out).map(c => c.id))}`)
        const a = await audit(page, SS + '[data-testid="script-toolbar"]')
        PL.step(a && a.lowC.length === 0 && a.small.length === 0 && a.roundCtl.length === 0 && JSON.stringify(a.sizes.filter(px => ![11, 12, 14].includes(px))) === '[]', `${at} ${W} ${mode}: bar text tiers ${JSON.stringify(a && a.sizes)} in 11/12/14, contrast AA (lowest ${a && a.minC}), radius <= 4 ${JSON.stringify(a && { low: a.lowC.slice(0, 3), round: a.roundCtl })}`)
        // Maintainer review (SCR-068): the narrow bar's scene-list toggle is a square icon button (no word), and the document title is
        // set apart from the page name by tone (secondary text after the primary page name, board E21).
        const sc = b.ctl.find(c => c.id === 'script-show-scenes')
        const tone = await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="script-page-name"]'), t = document.querySelector(s + '[data-testid="script-title"]'); return n && t && { name: getComputedStyle(n).color, title: getComputedStyle(t).color } }, SS)
        PL.step((W === '1600' || Boolean(sc && sc.svg && sc.text === '' && sc.label === 'Scenes' && Math.abs(sc.w - sc.h) < 0.5 && !sc.framed)) && Boolean(tone && tone.name !== tone.title), `${at} ${W} ${mode}: Scenes is a square icon button, the title's tone differs from the page name ${JSON.stringify({ sc: sc && [sc.label, sc.text, sc.svg, sc.w, sc.h], tone })}`)
        await PL.shot(`p5c-script-bar-${W}-${mode}`)
      }
      await hermesTheme(page, 'dark')
      // Element: the same width for Action and Parenthetical (Hermes sets it; the field never jumps).
      // On a new empty line (an element switch on a typed Action line is re-read from its text).
      await page.click(SS + '.cm-content .cm-line[data-el="action"]')
      await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
      await until(s => (document.querySelector(s + '[data-testid="script-element"]') || {}).dataset?.element === 'action', SS)
      const w1 = await page.evaluate(s => document.querySelector(s + '[data-testid="script-element"]').getBoundingClientRect().width, SS)
      // A parenthetical is one only under a cue: a cue first (Hermes), then the line under it becomes the parenthetical.
      await agent('script_set_element', { type: 'character' })
      await page.keyboard.type('MARLEN'); await page.keyboard.press('Enter')
      const set = await agent('script_set_element', { type: 'parenthetical' })
      await until(s => (document.querySelector(s + '[data-testid="script-element"]') || {}).dataset?.element === 'parenthetical', SS)
      const w2 = await page.evaluate(s => document.querySelector(s + '[data-testid="script-element"]').getBoundingClientRect().width, SS)
      const pubEl = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.element === 'parenthetical' }, null, 3000)
      const domEl = await page.evaluate(s => document.querySelector(s + '[data-testid="script-element"]').dataset.element, SS)
      const bEl = await lastBridge(page)
      PL.step(Boolean(set && set.ok) && pubEl && domEl === 'parenthetical' && Math.abs(w1 - w2) < 0.5, `${at} ${W}: the Element field is ${w1} px for Action and ${w2} px for Parenthetical (Hermes' script_set_element ${JSON.stringify(set)}, published ${bEl.script.element}, field ${domEl})`)
      for (let u = 0; u < 4; u++) await agent('script_undo', {})
      if (W === '496') {
        // The More menu holds the folded entries; its rows run the same handlers (Focus here, Hermes reads it).
        const opened = await scriptBar(page, SS).open('more')
        const more = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="script-more-menu"]'); if (!m) return null; const r = m.getBoundingClientRect(); return { ids: [...m.querySelectorAll('button')].map(x => x.dataset.testid || x.dataset.format || ''), inside: r.left >= 0 && r.right <= innerWidth } }, SS)
        PL.step(Boolean(opened && more && more.inside && JSON.stringify(more.ids) === JSON.stringify(['script-more-import', 'pdf', 'fountain', 'fdx', 'script-shots-toggle', 'script-typewriter', 'script-lock-numbers', 'script-page-size', 'script-page-size', 'script-more-focus'])), `${at} 496: More holds Import…, Export PDF/Fountain/FDX, View (Shots, Typewriter, Lock scene numbers (p5e-frm), page size) and Focus, inside the window ${JSON.stringify(more)}`)
        await page.click(SS + '[data-testid="script-more-focus"]')
        const fo = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.focus_mode === true }, null, 3000)
        await page.keyboard.press('Escape')
        await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.focus_mode === false }, null, 3000)
        PL.step(fo, `${at} 496: More > Focus turns Focus on (Hermes reads script.focus_mode true)`)
      }

      // ---- 2. The preamble is not a scene.
      const head = await page.evaluate(s => (document.querySelector(s + '[data-testid="script-summary-line"]') || {}).textContent || '', SS)
      if (W === '496') await scriptBar(page, SS).drawer('scenes')
      const rows = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-scenes"] > li')].map(li => { const b = li.querySelector('button') || li; return { id: b.dataset.id || '', pre: b.dataset.preamble === 'true', num: ((b.querySelector('.fss2-num') || {}).textContent || '').trim(), head: ((b.querySelector('.fss2-head') || {}).textContent || '').trim(), fs: parseFloat(getComputedStyle(b.querySelector('.fss2-head') || b).fontSize) } }), SS)
      // p5d-scr decision 16: the bar shows the page count only; the 21 scenes are counted in the navigator's header (was: "21 scenes · N pages").
      const navCount = await page.evaluate(s => ((document.querySelector(s + '.fss2-scenes-h .fss2-count') || {}).textContent || '').trim(), SS)
      // Design change w35-ui GEM-214 (not a weakened check): the bar names no page count any more (maintainer review).
      PL.step(W === '496' || (head === '' && navCount === '21'), `${at} ${W}: the bar names no page count ("${head}"), the navigator counts ${navCount} scenes (want 21)`)
      PL.step(rows[0] && rows[0].id === pre && rows[0].pre && rows[0].num === '' && rows[0].fs === 11 && rows[1].id === first && rows[1].num === '1' && rows.filter(r => r.num).length === 21, `${at} ${W}: list row 1 is the preamble, unnumbered in the meta tier (11 px); the first heading is scene 1; 21 numbered rows ${JSON.stringify(rows.slice(0, 2))}`)
      const bs = await lastBridge(page)
      PL.step(bs.script.scenes.length === 21 && bs.script.scenes[0].id === first && bs.script.scenes[0].number === '1', `${at} ${W}: Hermes' suite state lists 21 scenes from scene 1 (${bs.script.scenes.length}, first ${JSON.stringify(bs.script.scenes[0])})`)
      // ---- 4. Scene list rows (the real script's shared prefix "INT. RATHAUS ..." stays distinguishable).
      const lr = await page.evaluate(s => {
        const out = []
        for (const b of document.querySelectorAll(s + '[data-testid="script-scene"]')) {
          if (b.dataset.preamble === 'true') continue
          // The row's visible text: number and heading characters whose rects lie inside the row's and the heading's box.
          const h = b.querySelector('.fss2-head'), box = h.getBoundingClientRect(), rb = b.getBoundingClientRect(), range = document.createRange()
          let vis = ''
          for (const part of [b.querySelector('.fss2-num'), h]) {
            const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
            for (let t = walk.nextNode(); t; t = walk.nextNode()) for (let i = 0; i < t.length; i++) { range.setStart(t, i); range.setEnd(t, i + 1); const r = range.getClientRects()[0]; if (r && r.width > 0 && r.bottom <= Math.min(box.bottom, rb.bottom) + 0.5 && r.top >= rb.top - 0.5 && r.right <= rb.right + 0.5) vis += t.data[i] }
            vis += ' '
          }
          const len = b.querySelector('.fss2-pages')
          out.push({ vis, lines: Math.round(box.height / parseFloat(getComputedStyle(h).lineHeight)), lenRight: len && len.textContent ? Math.round(len.getBoundingClientRect().right) : null, len: len ? len.textContent : '', tab: len ? getComputedStyle(len).fontVariantNumeric : '' })
        }
        return out
      }, SS)
      const vis = lr.map(r => r.vis)
      const rights = [...new Set(lr.filter(r => r.lenRight !== null).map(r => r.lenRight))]
      PL.step(new Set(vis).size === vis.length && lr.every(r => r.lines <= 2) && lr.some(r => r.lines === 2), `${at} ${W}: every row's visible heading is unique, at most two lines ${JSON.stringify(vis.filter((v, i) => vis.indexOf(v) !== i).slice(0, 3))} lines ${JSON.stringify(lr.map(r => r.lines))}`)
      PL.step(rights.length >= 1 && Math.max(...rights) - Math.min(...rights) <= 1 && lr.every(r => !/(^|\s)8\/8$/.test(r.len) && /tabular-nums/.test(r.tab)), `${at} ${W}: lengths share one right edge ${JSON.stringify(rights)}, tabular, never 8/8 ${JSON.stringify(lr.map(r => r.len))}`)
      // Current row = neutral fill, pixel Δ >= 12 to its neighbour (both themes).
      await page.click(SS + `[data-testid="script-scene"][data-id="${order[3]}"]`)
      if (W === '496') await scriptBar(page, SS).drawer('scenes')
      for (const mode of ['dark', 'light']) {
        await hermesTheme(page, mode); await settled()
        const boxes = await page.evaluate(([s, a, c]) => [a, c].map(id => { const r = document.querySelector(s + `[data-testid="script-scene"][data-id="${id}"]`).getBoundingClientRect(); return { x: Math.round(r.left + r.width - 30), y: Math.round(r.top + 2) } }), [SS, order[3], order[4]])
        const png = PNG.sync.read(await page.screenshot())
        const on = patchMean(png, boxes[0].x, boxes[0].y, 20, 6), off = patchMean(png, boxes[1].x, boxes[1].y, 20, 6)
        const acc = await page.evaluate(([s, id]) => { const b = document.querySelector(s + `[data-testid="script-scene"][data-id="${id}"]`); return { bg: getComputedStyle(b).backgroundColor, accent: getComputedStyle(document.documentElement).getPropertyValue('--dt-primary-solid') } }, [SS, order[3]])
        PL.step(delta(on, off) >= 12, `${at} ${W} ${mode}: the current row's fill differs from its neighbour by Δ ${delta(on, off)} >= 12 (${on} vs ${off}; neutral ${acc.bg})`)
        await PL.shot(`p5c-script-list-${W}-${mode}`)
      }
      await hermesTheme(page, 'dark')
      if (W === '496') await page.keyboard.press('Escape')
      // ---- 5. The strip and the inspector.
      const st = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => { const f = c.querySelector('.fss2-strip-frame'), l = c.querySelector('.fss2-strip-label'); return { scene: c.dataset.scene, on: c.getAttribute('aria-current') === 'true', label: l ? l.textContent : '', ell: l ? getComputedStyle(l).textOverflow : '', dashed: f ? getComputedStyle(f).borderTopStyle === 'dashed' : false, fill: f ? getComputedStyle(f).backgroundColor : '', inView: (() => { const r = c.getBoundingClientRect(), p = c.closest('[data-testid="script-strip"]').getBoundingClientRect(); return r.left >= p.left - 0.5 && r.right <= p.right + 0.5 })() } }), SS)
      const place = h => h.replace(/^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)\.?\s+/i, '').replace(/\s+-\s+[^-]*$/, '').trim()
      const wantLabels = order.slice(1).map((id, i) => `${i + 1} ${place(real.state.scenes[id].text.split('\n')[0])}`)
      PL.step(st.length === 21 && !st.some(c => c.scene === pre) && JSON.stringify(st.map(c => c.label)) === JSON.stringify(wantLabels) && st.every(c => c.ell === 'ellipsis'), `${at} ${W}: 21 strip cells (no preamble cell), each "number place" without INT./EXT. and time, ellipsis inside ${JSON.stringify(st.slice(0, 3).map(c => c.label))} want ${JSON.stringify(wantLabels.slice(0, 3))}`)
      // Maintainer review (spec change, charter Script 13 revised, SCR-067): a cell without picture is a FILLED neutral tile; dashed only
      // marks a drop target. 21 dashed outlines read as a wireframe (was: every cell dashed and transparent).
      PL.step(st.every(c => !c.dashed && !/rgba\(0, 0, 0, 0\)|transparent/.test(c.fill)), `${at} ${W}: a cell without picture is a filled neutral tile, never a dashed outline ${JSON.stringify(st.slice(0, 2).map(c => [c.dashed, c.fill]))}`)
      const cur = st.find(c => c.on)
      PL.step(Boolean(cur && cur.scene === order[3] && cur.inView), `${at} ${W}: the current scene's cell is selected and in view ${JSON.stringify(cur)}`)
      // The tiles are visible on the strip and the current one stands out: screenshot pixels, both themes (Δ >= 12, as the list row).
      for (const mode of ['dark', 'light']) {
        await hermesTheme(page, mode); await settled()
        const bx = await page.evaluate(([s, a, c]) => { const strip = document.querySelector(s + '[data-testid="script-strip"]').getBoundingClientRect(); return { cells: [a, c].map(id => { const r = document.querySelector(s + `[data-testid="script-strip-cell"][data-scene="${id}"] .fss2-strip-frame`).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2 - 4), y: Math.round(r.top + r.height / 2 - 2) } }), bg: { x: Math.round(strip.right - 10), y: Math.round(strip.top + 3) } } }, [SS, order[3], order[4]])
        const png = PNG.sync.read(await page.screenshot())
        const on = patchMean(png, bx.cells[0].x, bx.cells[0].y, 8, 4), off = patchMean(png, bx.cells[1].x, bx.cells[1].y, 8, 4), bg = patchMean(png, bx.bg.x, bx.bg.y, 6, 2)
        PL.step(delta(on, off) >= 12 && delta(off, bg) >= 8, `${at} ${W} ${mode}: the current tile differs from its neighbour by Δ ${delta(on, off)} >= 12, a tile from the strip by Δ ${delta(off, bg)} >= 8 (${on} / ${off} / ${bg})`)
      }
      await hermesTheme(page, 'dark')
      if (W === '496') await scriptBar(page, SS).drawer('scene')
      const ins = await page.evaluate(s => { const i = document.querySelector(s + '[data-testid="script-inspector"]'); return { scene: i.dataset.scene, labels: [...i.querySelectorAll('.fss2-label')].map(l => l.textContent.trim()), names: [...i.querySelectorAll('.fss2-name')].map(x => x.dataset.name), text: i.textContent } }, SS)
      const speakers = real.derived.characters.filter(c => c.scenes.includes(order[3])).map(c => c.name)
      PL.step(ins.scene === order[3] && speakers.length >= 2 && speakers.every(x => ins.names.includes(x)) && !/Nobody|yet/.test(ins.text), `${at} ${W}: "In this scene" names the scene's speakers ${JSON.stringify(speakers)} ${JSON.stringify(ins.names)}`)
      if (W === '496') await page.keyboard.press('Escape')
      // The preamble: its inspector shows only its length (no Summary, no "In this scene", no sentence).
      if (W === '496') await scriptBar(page, SS).drawer('scenes')
      await page.click(SS + `[data-testid="script-scene"][data-id="${pre}"]`)
      await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, pre])
      if (W === '496') await scriptBar(page, SS).drawer('scene')
      const ip = await page.evaluate(s => { const i = document.querySelector(s + '[data-testid="script-inspector"]'); const pane = i.querySelector('[role="tabpanel"]'); return { scene: i.dataset.scene, labels: [...pane.querySelectorAll('.fss2-label')].map(l => l.textContent.trim()), text: pane.textContent.trim() } }, SS)
      // p5d-scr decision 16: "Preamble" + its length (was: only its length).
      PL.step(ip.scene === pre && ip.labels.length === 0 && /^Preamble(?:\d+(?: \d\/8)?|\d\/8) pg$/.test(ip.text) && !/Nobody|yet|Scene/.test(ip.text), `${at} ${W}: the preamble's inspector shows "Preamble" and its length ${JSON.stringify(ip)}`)
      if (W === '496') await page.keyboard.press('Escape')

      // ---- 3. The page is a sheet (pixels; both themes) and the page number top right.
      await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${order[2]}"]`).catch(() => {})
      await page.evaluate(s => { const b = document.querySelector(s + '.sp-break[data-page="2"]'); if (b) b.scrollIntoView({ block: 'center' }) }, SS)
      await until(s => { const b = document.querySelector(s + '.sp-break[data-page="2"]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight }, SS)
      for (const mode of ['dark', 'light']) {
        await hermesTheme(page, mode); await settled()
        const g = await page.evaluate(s => {
          const c = document.querySelector(s + '.cm-content').getBoundingClientRect(), d = document.querySelector(s + '.fss2-desk').getBoundingClientRect()
          const br = document.querySelector(s + '.sp-break[data-page="2"]'), gap = br.querySelector('.sp-gap').getBoundingClientRect(), num = br.querySelector('.sp-num')
          const ed = document.querySelector(s + '.sp-editor'), cs = getComputedStyle(ed), em = parseFloat(getComputedStyle(document.querySelector(s + '.cm-content')).fontSize)
          const mt = 6 * em, mr = parseFloat(getComputedStyle(document.querySelector(s + '.cm-content')).paddingRight)
          const nr = num.getBoundingClientRect()
          return { c: { l: c.left, r: c.right, t: c.top }, d: { l: d.left, r: d.right }, gap: { t: gap.top, b: gap.bottom, h: gap.height }, em, mt, mr, num: { t: nr.top, r: nr.right, text: num.textContent, h: nr.height }, pageTop: gap.bottom - mt }
        }, SS)
        const png = PNG.sync.read(await page.screenshot())
        const px = Math.round((g.c.l + g.c.r) / 2 - 10) // the page centre in the empty top margin (at 496 the right margin is ~0)
        const paper = patchMean(png, px, Math.round(g.pageTop + 2))
        const deskX = g.c.l - g.d.l >= 30 ? Math.round(g.d.l + (g.c.l - g.d.l) / 2 - 10) : Math.round(g.c.l + 4)
        const desk = patchMean(png, deskX, Math.round(g.gap.t + g.mt + 1), 20, 6)
        // Desk rows between page 1 and page 2: a column inside the page's width.
        let deskRows = 0
        for (let y = Math.round(g.gap.t); y < Math.round(g.gap.b); y++) { const k = (y * png.width + px + 10) * 4; if (delta([png.data[k], png.data[k + 1], png.data[k + 2]], desk) <= 3) deskRows++ }
        PL.step(delta(paper, desk) >= 12, `${at} ${W} ${mode}: paper ${paper} vs desk ${desk}: Δ ${delta(paper, desk)} >= 12`)
        if (W === '1600') PL.step(g.c.l - g.d.l >= 16 && g.d.r - g.c.r >= 16, `${at} 1600 ${mode}: the desk shows beside the sheet (left ${Math.round(g.c.l - g.d.l)} px, right ${Math.round(g.d.r - g.c.r)} px, >= 16)`)
        PL.step(deskRows >= 16, `${at} ${W} ${mode}: ${deskRows} px of desk between page 1 and page 2 (>= 16)`)
        // pdf.py: "N." right-aligned at the Action line's right end, baseline 36 + 12 pt from the page top = the row
        // 3em..4em of the page at the editor's scale (12 pt = 1em).
        const wantTop = g.pageTop + 3 * g.em, wantRight = g.c.r - g.mr
        PL.step(g.num.text === '2.' && Math.abs(g.num.t - wantTop) <= 2 && Math.abs(g.num.r - wantRight) <= 2, `${at} ${W} ${mode}: page number "${g.num.text}" sits top right of page 2 where pdf.py prints it (top ${Math.round(g.num.t)} want ${Math.round(wantTop)}, right ${Math.round(g.num.r)} want ${Math.round(wantRight)})`)
        const a = await audit(page, SS + '.cm-content')
        PL.step(a && a.lowC.length === 0, `${at} ${W} ${mode}: body text on paper keeps AA (lowest ${a && a.minC}) ${JSON.stringify(a && a.lowC.slice(0, 3))}`)
        await PL.shot(`p5c-script-sheet-${W}-${mode}`)
      }
      await hermesTheme(page, 'dark')
    }
    const errs = PL.errors.filter(e => /script|codemirror|cm-|shot|strip/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__p5cDrain ? window.__p5cDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
