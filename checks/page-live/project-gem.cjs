// Film Suite page-live section W17Pgem (lane w17-pgem; run alone with --only W17Pgem).
// Against the REAL script modules (checks/lib/script-backend.py) on tests/backend/fixtures/script/p14-bootsverleiherin.fountain.
// 1. SCR-075 (DESIGN.md §2 Inspector 1; in-product reference the Image page: ✕ fim-insp-collapse, Ctrl+[, the bar's
//    "Show controls" icon): the Script inspector hides and shows by ✕, Ctrl+[ and Hermes (script_inspector {on}) at every
//    width: from 1040 px the page widens to two columns and the bar's icon brings it back; below, the drawer opens and
//    closes the same way; the state survives a page switch; Hermes reads script.inspector.
// 2. SCR-076 (Tafel 4a, kit tafel4-kit/variants.js D4.script "3 · 1 place"; Cut's one reserved 32 px action slot): the In this
//    scene head shows "N · M place(s)" whole at the 260 px default width, and every section's head value ends on one edge.
// 3. GEM-095 (DESIGN.md Controls "Disabled"): on Image without a picture the disabled zoom icons' ink is 1.5-2.5:1 to the bar,
//    a resting bar icon >= 3:1, place and size kept (1600 and 496, light and dark).
//    GEM-094 (DESIGN.md §2 Inspector 6): the pinned footer casts its shadow (Image: its cue line) only while content runs
//    on under it, measured on Image Create and on Deliver at 1600 and 496, light and dark.
// No fixed waits: every step waits for a DOM state, the published bridge state, the end of animations or two frames.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const REAL = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleiherin.fountain'), 'utf8')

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

function W17_SCRIPT() {
  const base = window.fakeRest
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const out = await window.__w17Call(url, JSON.parse(JSON.stringify(opts.body || {})))
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    if (out.body && out.body.error) { const e = new Error('400: ' + JSON.stringify(out.body)); e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W17Pgem'
  const SS = '[data-slot="script"] '
  const INSP = SS + '[data-testid="script-inspector"]'
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'w17-pgem-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__w17Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  // The end of every finite animation (W16Img's form: an infinite one, a spinner, never finishes and is not waited on).
  const settled = () => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || (a.effect && a.effect.getTiming().iterations === Infinity)), null, { timeout: 8000 }).then(() => true)
  const pushBefore = PL.pushEvents
  const fix = frameData()
  const published = () => page.evaluate(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return l && l.script ? l.script.inspector : undefined })
  const waitPublished = v => until(want => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.inspector === want) }, v, 6000)
  const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
  }, [action, payload])
  const mount = async (size, PROJECT) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, W17_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 5160 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
  }
  // What is on screen: the inspector, its ✕, the bar's show button, the sheet's width.
  const look = () => page.evaluate(([s, i]) => {
    const vis = e => Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0)
    const insp = document.querySelector(i), x = insp && insp.querySelector('[data-testid="script-inspector-hide"]')
    const show = document.querySelector(s + '[data-testid="script-show-scene"]'), desk = document.querySelector(s + '.fss2-desk')
    const split = document.querySelector(s + '[data-testid="script-split-insp"]')
    const row = insp && insp.querySelector('.fw-dtabs')
    const xr = vis(x) && row ? { right: Math.round(row.getBoundingClientRect().right - x.getBoundingClientRect().right), w: Math.round(x.getBoundingClientRect().width), h: Math.round(x.getBoundingClientRect().height) } : null
    return { insp: vis(insp), x: vis(x), xr, show: vis(show), pressed: show ? show.getAttribute('aria-pressed') : null, desk: desk ? Math.round(desk.getBoundingClientRect().width) : 0, split: vis(split), page: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth + 1 }
  }, [SS, INSP])
  const shown = want => until(([i, w]) => { const e = document.querySelector(i); return Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0) === w }, [INSP, want], 6000)
  const calm = async () => { await settled(); await frames() }
  try {
    const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Bootsverleiherin', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
    // ---- 3. GEM-095 disabled ink on Image without a picture; GEM-094 footer shadow on Image and Deliver.
    const INK = s => page.evaluate(([s, ids]) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
      const rgba = str => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = str; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
      const over = (top, bot, a = top[3]) => [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1)
      const ground = el => { const layers = []; for (let e = el.parentElement; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break } let acc = [255, 255, 255, 1]; for (const l of layers.reverse()) acc = over(l, acc); return acc }
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100 }
      return ids.map(sel => { const el = [...document.querySelectorAll(sel.split(', ').map(x => s + x).join(', '))].find(e => e.getClientRects().length && e.getBoundingClientRect().width > 0); if (!el) return { sel, missing: true }
        let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity)
        const cs = getComputedStyle(el), g = ground(el), face = over(rgba(cs.backgroundColor), g, rgba(cs.backgroundColor)[3] * op), fg = over(rgba(cs.color), face, rgba(cs.color)[3] * op), b = el.getBoundingClientRect()
        return { sel, r: ratio(fg, face), op: Math.round(op * 100) / 100, w: Math.round(b.width), h: Math.round(b.height), disabled: el.disabled || el.getAttribute('aria-disabled') === 'true', title: el.title } }) // Design change w36-disabled 1 Image (not a weakened check): off zoom is aria-disabled and focusable
    }, s)
    const IM = '[data-slot="image"] '
    for (const W of [1600, 496]) {
      for (const mode of ['dark', 'light']) {
        const H = W === 496 ? 790 : 1000
        await setSize(PL, W === 496 ? { w: W, h: H, frame: { w: W, h: H } } : { w: W, h: H })
        await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
        PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
        await PL.install('full')
        await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
        await theme(page, mode); await calm()
        const tag = `${at} GEM-095 Image ${W} ${mode}`
        // Changed by w39-regress: at 496 the stage bar has no resting icon button any more. Its only one there was the
        // "Search commands" magnifier, removed on purpose by 63fdd895 (w35-ui item 1, GEM-218); the controls toggle is
        // hidden below 900 px by design. The rule under test is unchanged ("a disabled control never looks like a
        // resting ghost icon"): at 496 the resting reference is the nearest resting ghost icon of the same page, the
        // side-sheet buttons under the stage (11286e79), and the bar must really hold no resting icon button and no
        // magnifier. At 1600 the step is as before.
        const ink = await INK([IM, ['[data-testid="fw-zoom-in"]', '[data-testid="fw-zoom-fit"]', W < 900 ? '.fw-sheetbtns .fw-btn-ghost.fw-btn-icon:not(:disabled):not([aria-disabled=true]):not([aria-pressed=true])' : '.fw-bar .fw-btn-icon:not(:disabled):not([aria-disabled=true])']])
        const [zin, fit, rest] = ink
        const bar = await page.evaluate(s => { const b = document.querySelector(s + '.fw-bar'); const shown = e => e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0
          return { restingIcons: [...b.querySelectorAll('.fw-btn-icon:not(:disabled):not([aria-disabled=true])')].filter(shown).length, magnifier: [...b.querySelectorAll('button')].filter(e => shown(e) && /search commands/i.test((e.title || '') + (e.getAttribute('aria-label') || ''))).length } }, IM)
        PL.step(!zin.missing && !rest.missing && zin.disabled && zin.r >= 1.5 && zin.r <= 2.5 && (fit.missing ? W < 900 : fit.disabled && fit.r >= 1.5 && fit.r <= 2.5) && rest.r >= 3 && !rest.disabled && rest.w === rest.h && zin.w === zin.h && / · No picture open$/.test(zin.title) && bar.magnifier === 0 && (W < 900 ? bar.restingIcons === 0 : bar.restingIcons >= 1),
          `${tag}: zoom without a picture: disabled ink 1.5-2.5:1 to the bar, a resting ${W < 900 ? 'ghost icon of the page (side-sheet button; the bar holds none)' : 'bar icon'} >= 3:1, square, tooltip action · reason ${JSON.stringify(ink)} ${JSON.stringify(bar)}`)
        await PL.shot(`w17-gem095-image-${W}-${mode}`)
        // GEM-094 on Image: the footer's cast (Image draws it as the cue line above the footer) only with content under it.
        const cast = await page.evaluate(s => { const body = document.querySelector(s + '.fw-insp-b'), foot = document.querySelector(s + '.fw-insp-f'), cue = foot && foot.querySelector('.fw-cue')
          if (!body || !foot) return null
          return { under: body.scrollHeight - body.clientHeight - body.scrollTop > 1, shadow: getComputedStyle(foot).boxShadow, cue: cue ? getComputedStyle(cue).opacity : null } }, IM)
        PL.step(cast && (cast.shadow === 'none' || cast.under) && (cast.cue === null || cast.cue === '0' || cast.under), `${at} GEM-094 Image ${W} ${mode}: no footer shadow or cue over empty space ${JSON.stringify(cast)}`)
      }
    }
    {
      const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
      const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
      const DPROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
      const FAKE = () => {
        const base = window.fakeRest
        window.fakeRest = async (url, opts = {}) => {
          const T = window.__w17d
          if (T && url === '/projects/timeline/read') return { exists: true, revision: 4, updated_at: '2026-11-03T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
          if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
          if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
          if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
          return base(url, opts)
        }
      }
      for (const W of [1600, 496]) {
        for (const mode of ['dark', 'light']) {
          const H = W === 496 ? 790 : 1000
          await setSize(PL, W === 496 ? { w: W, h: H, frame: { w: W, h: H } } : { w: W, h: H })
          await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
          PL.shootLive = false
          await PL.install('full', { before: [FAKE] })
          await page.evaluate(state => { window.__w17d = { state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
          await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1703 }) }, DPROJECT)
          await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
          await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
          await page.keyboard.press('Control+m')
          await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="ok"]', { timeout: 8000 })
          await theme(page, mode); await calm()
          const tag = `${at} GEM-094 Deliver ${W} ${mode}`
          const read = () => page.evaluate(s => { const body = document.querySelector(s + '[data-testid="tl-deliver-settings-body"]'), foot = document.querySelector(s + '[data-testid="tl-deliver-foot"]')
            if (!body || !foot) return null
            return { under: body.scrollHeight - body.clientHeight - body.scrollTop > 1, shadow: getComputedStyle(foot).boxShadow, sh: body.scrollHeight, ch: body.clientHeight, st: Math.round(body.scrollTop) } }, D)
          const castIs = want => page.waitForFunction(([s, w]) => { const body = document.querySelector(s + '[data-testid="tl-deliver-settings-body"]'), foot = document.querySelector(s + '[data-testid="tl-deliver-foot"]')
            return Boolean(body && foot) && (body.scrollHeight - body.clientHeight - body.scrollTop > 1) === w && (getComputedStyle(foot).boxShadow !== 'none') === w }, [D, want], { timeout: 3000 }).then(() => true, () => false)
          const a = await read()
          const restOk = a && await castIs(a.under)
          PL.step(Boolean(a) && restOk, `${tag}: at rest the footer shadow follows the content under it (${a && a.under ? 'content under it: shadow' : 'nothing under it: no shadow'}) ${JSON.stringify(a)}`)
          await PL.shot(`w17-gem094-deliver-${W}-${mode}`)
          // Content under the footer: the body made taller than its box (open every section), then scrolled to its end.
          await page.evaluate(s => { for (const h of document.querySelectorAll(s + '[data-testid="tl-deliver-settings-body"] .fw-sec.is-collapsed > .fw-sec-hw > .fw-sec-h, ' + s + '[data-testid="tl-deliver-settings-body"] .fw-sec.is-collapsed > .fw-sec-h')) h.click() }, D)
          await calm()
          const b = await read()
          const tall = b && b.sh > b.ch + 1
          const under = tall ? await castIs(true) : true
          await page.evaluate(s => { const body = document.querySelector(s + '[data-testid="tl-deliver-settings-body"]'); body.scrollTop = body.scrollHeight }, D)
          const endOk = await castIs(false), c = await read()
          PL.step(under && endOk && c.shadow === 'none', `${tag}: with content under it the footer casts its shadow${tall ? '' : ' (the body does not overflow here)'}, scrolled to the end none ${JSON.stringify({ b, c })}`)
        }
      }
    }
    // ---- 2. SCR-076: "N · M place" whole in the In this scene head, head values on one edge.
    for (const W of [1600, 1024]) {
      for (const mode of ['dark', 'light']) {
        await mount({ tag: `w17-here-${W}-${mode}`, w: W, h: 1000, frame: { w: W, h: 1000 } }, PROJECT)
        await theme(page, mode); await calm()
        const st = (await request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
        // The scene with the most characters (a full In this scene head).
        const who = {}
        for (const l of (st.derived && st.derived.lines) || []) (who[l.scene] = who[l.scene] || new Set()).add(l.character || l.who || '')
        const sid = Object.keys(who).sort((a, b) => who[b].size - who[a].size)[0]
        await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
        await until(([s, id]) => { const e = document.querySelector(s); return Boolean(e && e.getAttribute('data-scene') === id) }, [INSP, sid], 6000)
        if (!(await page.evaluate(i => Boolean(document.querySelector(i).getClientRects().length), INSP))) { await page.click(SS + '[data-testid="script-show-scene"]'); await shown(true) }
        await calm()
        const m = await page.evaluate(i => {
          const root = document.querySelector(i)
          const secs = [...root.querySelectorAll('.fw-sec')].map(e => { const v = e.querySelector('.fw-sec-h .fw-sec-sum'); return v ? { id: e.dataset.blk, text: v.textContent.trim(), right: Math.round(v.getBoundingClientRect().right), cut: v.scrollWidth > v.clientWidth + 0.5, w: Math.round(root.getBoundingClientRect().width) } : null }).filter(Boolean)
          return { secs, insp: Math.round(root.getBoundingClientRect().width) }
        }, INSP)
        const here = m.secs.find(x => x.id === 'here') || {}
        const edges = [...new Set(m.secs.map(x => x.right))]
        PL.step(/^\d+ · \d+ places?$/.test(here.text || '') && !here.cut && m.secs.every(x => !x.cut) && edges.length === 1 && (W < 1040 || (m.insp >= 258 && m.insp <= 262)),
          `${at} SCR-076 ${W} ${mode}: In this scene head reads "N · M place" whole at the default width, head values on one edge ${JSON.stringify({ sid, m, edges })}`)
        await PL.shot(`w17-scr076-${W}-${mode}`)
      }
    }
    // ---- 1. SCR-075: hide and show the Script inspector at every width.
    for (const W of [1600, 1024]) {
      for (const mode of ['dark', 'light']) {
        await mount({ tag: `w17-hide-${W}-${mode}`, w: W, h: 1000, frame: { w: W, h: 1000 } }, PROJECT)
        await theme(page, mode); await calm()
        const tag = `${at} SCR-075 ${W} ${mode}`
        const drawer = !(await page.evaluate(i => { const e = document.querySelector(i); return Boolean(e && e.getClientRects().length) }, INSP))
        if (drawer) { await page.click(SS + '[data-testid="script-show-scene"]'); await shown(true); await calm() }
        const a = await look()
        PL.step(a.insp && a.x && a.xr && a.xr.right >= 0 && a.xr.right <= 8 && a.xr.w === a.xr.h && (drawer || !a.show) && await waitPublished(true),
          `${tag}: the inspector shows with its ✕ at the right end of the tab row (square), published script.inspector = true ${JSON.stringify({ drawer, a, pub: await published() })}`)
        await PL.shot(`w17-scr075-${W}-${mode}-shown`)
        // ✕ hides; the page widens (columns) or the drawer closes; the bar's icon is there to bring it back.
        await page.click(INSP + ' [data-testid="script-inspector-hide"]')
        const h1 = await shown(false); await calm()
        const b = await look()
        PL.step(h1 && !b.insp && b.show && b.pressed === 'false' && (drawer || (b.desk > a.desk + 200 && !b.split)) && !b.page && await waitPublished(false),
          `${tag}: ✕ hides the inspector, ${drawer ? 'the drawer closes' : 'the sheet widens (no inspector splitter)'}, the bar's icon brings it back, published false ${JSON.stringify(b)}`)
        await PL.shot(`w17-scr075-${W}-${mode}-hidden`)
        await page.click(SS + '[data-testid="script-show-scene"]')
        const s1 = await shown(true); await calm()
        const c = await look()
        PL.step(s1 && c.insp && c.pressed === 'true' && (drawer || c.desk === a.desk) && await waitPublished(true), `${tag}: the bar's icon shows it again at the same width ${JSON.stringify(c)}`)
        // Ctrl+[ hides and shows (focus in the sheet, as the artist types).
        await page.click(SS + '.cm-content')
        await page.keyboard.press('Control+BracketLeft')
        const k1 = await shown(false)
        await page.keyboard.press('Control+BracketLeft')
        const k2 = await shown(true); await calm()
        const d = await look()
        PL.step(k1 && k2 && d.insp && (drawer || d.desk === a.desk), `${tag}: Ctrl+[ hides and shows the inspector ${JSON.stringify({ k1, k2, d })}`)
        // Hermes: script_inspector {on:false} / {on:true}, the same handler; the published state follows.
        const off = await agent('script_inspector', { on: false })
        const g1 = await shown(false), p1 = await waitPublished(false)
        const on = await agent('script_inspector', { on: true })
        const g2 = await shown(true), p2 = await waitPublished(true)
        PL.step(Boolean(off && off.ok && on && on.ok) && g1 && p1 && g2 && p2, `${tag}: Hermes hides and shows it (script_inspector), script.inspector follows ${JSON.stringify({ off, on, g1, p1, g2, p2 })}`)
        if (!drawer) {
          // Hidden stays hidden across a page switch.
          await page.click(INSP + ' [data-testid="script-inspector-hide"]'); await shown(false)
          await page.click('[data-testid="frame-page-image"]')
          await until(() => { const s = document.querySelector('[data-slot="script"]'); return Boolean(s && s.hidden) }, null)
          await page.click('[data-testid="frame-page-script"]')
          await until(s => { const e = document.querySelector('[data-slot="script"]'); return Boolean(e && !e.hidden && document.querySelector(s + '.fss2-desk').getClientRects().length) }, SS)
          await calm()
          const e = await look()
          PL.step(!e.insp && e.show && e.desk === b.desk && await waitPublished(false), `${tag}: hidden stays hidden after Image and back ${JSON.stringify(e)}`)
          await page.click(SS + '[data-testid="script-show-scene"]'); await shown(true)
        }
      }
    }
  } finally {
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
