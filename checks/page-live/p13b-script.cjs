'use strict'
// Film Suite page-live section P13bScript (lane p13b-scr; run alone with --only P13bScript).
// Against the REAL script modules (checks/lib/script-backend.py) on the committed copy of the artist's screenplay
// (tests/backend/fixtures/script/p14-bootsverleiherin.fountain), like P13Script.
// 1. HER-005 as board D-1 Tafel 1 A (w14, SCR-071) has it: Hermes' mark only on the Hermes line above the page (the
//    Nous Girl, the theme's variant, 14 px, its rim >= 3:1 against the line in pixels); the scene Hermes changed carries
//    a neutral dot in the scene list (no chroma, 6 px, >= 3:1 against its row in pixels, in the chevron column, the row
//    heading keeps its edge, width and lines); no mark on the sheet's heading (its x unchanged). After a Hermes
//    continuo_script_scene_write on the artist's scene 3 exactly that row carries the dot; Hermes reads the scene in
//    the published state (script.hermes_did.scene, accepted by suite_bridge). Accept all removes the dot and the line and
//    keeps the text; a hand edit of another scene keeps them; a hand edit of the changed scene outside the change keeps
//    the change open and never marks the typed text as Hermes'; a hand edit inside the change accepts it; Undo all
//    removes the dot, the line and the text.
// 2. Width sweep 496-1920 in 40 px steps + 840, dark and light, on a long Hermes write: the line, its arrows, Undo all
//    and Accept all, the line's mark, the row's dot and the In this scene chips inside their boxes, no mark on the
//    sheet; the current change's Undo/Accept pair right of the paper or after the change's text, never over an asterisk
//    or across the paper edge; the text cut only with an ellipsis and the full text in the tooltip, no page scroll.
// No fixed waits: every step waits for two animation frames and a DOM signal or the published state.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const REAL = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleiherin.fountain'), 'utf8')
const SCENE3 = 'INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'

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

function P13B_SCRIPT() {
  const base = window.fakeRest
  // GEM-089 (w15-scr): every scheduled emit is tracked; __p13bDrain stops new ones, awaits the pending ones and unhooks
  // the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  window.__p13b = { calls: [], pending: new Set(), off: false }
  window.__p13bEmit = async () => { if (window.__p13b.off) return; for (const e of await window.__p13bEvents()) window.__emit('script.changed', e) }
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p13bEmit()).catch(() => null).finally(() => window.__p13b.pending.delete(p)); window.__p13b.pending.add(p) }
  window.__p13bDrain = async () => { window.__p13b.off = true; while (window.__p13b.pending.size) await Promise.all([...window.__p13b.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p13b.calls.push({ url, body })
    const out = await window.__p13bCall(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

/** Hermes on the page (runs in the page): the scene rows with the review dot, every mark left on the sheet or in the
 * list (none since w14), the Hermes line's text and its time. */
function MARKS(s) {
  const rgba = c => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
  const chroma = c => { const x = rgba(c); return x ? Math.max(x.r, x.g, x.b) - Math.min(x.r, x.g, x.b) : 999 }
  const dots = [...document.querySelectorAll(s + '[data-testid="script-scene-review"]')].map(e => {
    const cs = getComputedStyle(e), r = e.getBoundingClientRect(), row = e.closest('[data-testid="script-scene"]'), hd = row.querySelector('.fss2-head')
    return { scene: row.dataset.id, w: r.width, h: r.height, r: r.right, headL: hd ? hd.getBoundingClientRect().left : null, chroma: chroma(cs.backgroundColor), vis: cs.visibility, op: cs.opacity, title: e.getAttribute('title') || '', text: (e.textContent || '').trim() }
  })
  const marks = document.querySelectorAll(s + '[data-testid="script-scene-hmark"], [data-testid="script-heading-hmark"], .sp-hmark').length
  const hd = document.querySelector(s + '[data-testid="script-hermes-text"]')
  const at = hd ? ((/^Hermes (\d\d:\d\d)/.exec(hd.textContent) || [])[1] || '') : ''
  return { dots, marks, at, line: hd ? hd.textContent : null }
}

/** p14-sam (HER-050): the heading on the sheet and the row's heading of scene `sid`, with or without the mark (runs in
 * the page): x of the heading text from the paper's left edge, the Courier ch, the mark's box and its gap to the text;
 * the row heading's offset, width, height and line count. */
function HEADGEO([s, sid, head]) {
  const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
  const own = l => [...l.childNodes].filter(c => !(c.classList && (c.classList.contains('sp-snum') || c.classList.contains('sp-hmark')))).map(c => c.textContent).join('').trim()
  const row = document.querySelector(s + `[data-testid="script-scene"][data-id="${sid}"]`)
  const hd = row && row.querySelector('.fss2-head')
  const lh = hd ? parseFloat(getComputedStyle(hd).lineHeight) : 0
  const rowHead = hd && row.getClientRects().length ? { l: R(hd).l - R(row).l, w: R(hd).w, h: R(hd).h, lines: Math.round(R(hd).h / lh) } : null
  const line = [...document.querySelectorAll(s + '.cm-content .cm-line')].find(l => own(l).startsWith(head))
  if (!line) return { rowHead, line: false }
  const tn = [...line.childNodes].find(c => c.nodeType === 3 && c.textContent.trim())
  const range = document.createRange(); range.selectNodeContents(tn)
  const TX = R(range), sheet = R(line.closest('.cm-content'))
  const ch = TX.w / tn.textContent.length
  const hm = line.querySelector('[data-testid="script-heading-hmark"]')
  const H = hm ? R(hm) : null
  return { rowHead, line: true, x: TX.l - sheet.l, ch, text: TX, mark: H, gap: H ? TX.l - H.r : null, above: H ? TX.t - H.b : null }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P13bScript'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p13b-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__p13bCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p13bEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  // p14-sam (HER-050): the mark's edge against the page, in screenshot pixels (never a look): the paper 4 px left of
  // the mark against the brightest-contrast pixel of the mark's first three columns on its middle row.
  const { PNG } = require(path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
  const rimContrast = async sel => {
    // The sheet renders only what is in view: the mark is scrolled into the middle of its scroller first.
    await page.evaluate(q => { const e = document.querySelector(q); if (e) e.scrollIntoView({ block: 'center', inline: 'nearest' }) }, sel)
    await frames()
    const b = await page.evaluate(q => { const e = document.querySelector(q); if (!e || !e.complete) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, sel)
    if (!b) return null
    const clip = { x: Math.floor(b.x) - 4, y: Math.floor(b.y), width: Math.ceil(b.w) + 8, height: Math.ceil(b.h) }
    const png = PNG.sync.read(await page.screenshot({ clip }))
    const at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    const lum = ([r, g, bl]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl) }
    const cr = (p, q) => { const x = lum(p), y = lum(q); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const my = Math.round(b.h / 2), left = Math.round(b.x) - clip.x, paper = at(0, my)
    const rim = [0, 1, 2].map(k => Math.round(cr(at(left + k, my), paper) * 100) / 100)
    return { paper, rim, best: Math.max(...rim) }
  }
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async (size, text) => {
    const PROJECT = { project_id: 'prj_' + '0123456789'[n++].repeat(32), name: 'Bootsverleiherin', revision: 1 }
    const reset = await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: text })
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P13B_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 820 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
    return { reset, PROJECT }
  }
  const read = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(r => r.body)
  const published = () => page.evaluate(() => { const b = window.__fm.bridge.states; return b[b.length - 1] })
  const didIs = want => until(w => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; const d = l && l.script ? l.script.hermes_did : undefined; return w === null ? d === null : Boolean(d && d.scene === w) }, want, 3000)
  const hermesWrite = async (sid, add) => {
    const r0 = await read()
    const was = r0.state.scenes[sid].text
    const hw = (await request(port, 'POST', '/call', { url: '/projects/script/scene/write', body: { by: 'hermes', scene: sid, text: was + '\n\n' + add, expected_revision: r0.revision } })).body
    await page.evaluate(() => window.__p13bEmit())
    const seen = await until(s => Boolean(document.querySelector(s + '[data-testid="script-hermes"]')), SS, 4000)
    await didIs(sid)
    await frames()
    return { hw, seen, was }
  }
  const showList = async () => {
    // <= 900 px the scene list is a drawer (decision 15): the bar's Scenes button shows only there.
    const vis = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="script-show-scenes"]'); return !(b && b.getClientRects().length && b.getBoundingClientRect().width > 0 && b.getAttribute('aria-pressed') !== 'true') }, SS)
    if (!vis) { await page.click(SS + '[data-testid="script-show-scenes"]'); await until(s => { const b = document.querySelector(s + '[data-testid="script-scene"]'); return Boolean(b && b.getClientRects().length && b.getBoundingClientRect().width > 0) }, SS) }
    await frames()
  }
  // A hand edit: click the end of the first action line under the heading `head` on the sheet and type; then wait until
  // the autosave stored it (a later Hermes write starts from the saved text).
  const handEdit = async (sid, head, typed) => {
    // The sheet renders only the lines in view: the scene's row brings its heading on screen first.
    await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
    await until(([s, i]) => { const b = document.querySelector(s + `[data-testid="script-scene"][data-id="${i}"]`); return Boolean(b && b.getAttribute('aria-current') === 'true') }, [SS, sid])
    await frames()
    const spot = () => page.evaluate(([s, h]) => {
      const own = l => [...l.childNodes].filter(c => !(c.classList && (c.classList.contains('sp-snum') || c.classList.contains('sp-hmark')))).map(c => c.textContent).join('').trim()
      const lines = [...document.querySelectorAll(s + '.cm-content .cm-line')]
      const k = lines.findIndex(l => own(l).startsWith(h))
      const target = k < 0 ? null : lines.slice(k + 1).find(l => l.dataset.el === 'action' && own(l))
      if (!target) return null
      target.scrollIntoView({ block: 'center' })
      const r = target.getBoundingClientRect()
      return { x: r.right - 2, y: r.top + r.height / 2 }
    }, [SS, head])
    if (!(await spot())) return false
    await frames()
    const at2 = await spot()
    await page.mouse.click(at2.x, at2.y)
    await page.keyboard.press('End')
    await page.keyboard.type(typed)
    await frames()
    const mark = typed.trim()
    await until(m => window.__p13b.calls.some(c => c.url === '/projects/script/scene/write' && String(c.body.text || '').includes(m)), mark)
    return true
  }
  // The dot and the line's mark against what lies under them, in screenshot pixels (never a look): the centre pixel of
  // the dot (or the brightest-contrast pixel of the mark's first three columns) against the pixel 4 px left of it.
  const edgeContrast = async (sel, kind) => {
    await page.evaluate(q => { const e = document.querySelector(q); if (e) e.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, sel)
    await frames()
    const b = await page.evaluate(q => { const e = document.querySelector(q); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, sel)
    if (!b) return null
    const clip = { x: Math.floor(b.x) - 4, y: Math.floor(b.y), width: Math.ceil(b.w) + 8, height: Math.max(1, Math.ceil(b.h)) }
    const png = PNG.sync.read(await page.screenshot({ clip }))
    const px = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    const lum = ([r, g, bl]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl) }
    const cr = (p, q) => { const x = lum(p), y = lum(q); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const my = Math.floor(png.height / 2), left = Math.round(b.x) - clip.x, under = px(0, my)
    const cols = kind === 'dot' ? [left + Math.floor(b.w / 2)] : [0, 1, 2].map(k => left + k)
    const vals = cols.map(x => Math.round(cr(px(x, my), under) * 100) / 100)
    return { under, vals, best: Math.max(...vals) }
  }
  try {
    for (const W of [1600, 840]) {
      const { reset } = await open({ tag: 'hmark-' + W, w: W, h: 1000, frame: { w: W, h: 1000 } }, REAL)
      await theme(page, 'dark')
      const state = (await read()).state
      const sid = reset.ids.find(id => state.scenes[id].text.startsWith(SCENE3))
      const other = reset.ids.find(id => id !== sid && id !== reset.ids[0] && !state.scenes[id].omitted)
      await showList()
      const g0 = await page.evaluate(HEADGEO, [SS, sid, SCENE3])
      // ---- 1a. A Hermes scene_write: exactly that scene's row carries the review dot; Hermes' mark is on the line only.
      const w1 = await hermesWrite(sid, 'Draußen bellt ein Hund.')
      await showList()
      await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
      await until(([s, i]) => { const b = document.querySelector(s + `[data-testid="script-scene"][data-id="${i}"]`); return Boolean(b && b.getAttribute('aria-current') === 'true') }, [SS, sid])
      await frames()
      await showList()
      const m = await page.evaluate(MARKS, SS)
      const g1 = await page.evaluate(HEADGEO, [SS, sid, SCENE3])
      const num = String(reset.ids.filter(id => !state.scenes[id].omitted).indexOf(sid) + 1)
      const dotOk = d => d.scene === sid && Math.abs(d.w - 6) <= 0.5 && Math.abs(d.h - 6) <= 0.5 && d.chroma <= 8 && d.vis === 'visible' && d.op === '1' && d.text === '' && d.title.length > 0 && d.headL !== null && d.r <= d.headL + 0.5
      PL.step(Boolean(w1.hw && w1.hw.saved) && w1.seen && m.dots.length === 1 && dotOk(m.dots[0]) && m.marks === 0 && Boolean(m.at) && new RegExp(`^Hermes ${m.at} · Scene \\d+ · 1 change$`).test(m.line || ''),
        `${at} review dot (${W}): after a Hermes scene_write only the changed scene's row carries the neutral dot (6 px, no chroma, left of its heading), no mark on the sheet or in the list, the line reads "Hermes ${m.at} · Scene n · 1 change" ${JSON.stringify({ ...m, num, saved: Boolean(w1.hw && w1.hw.saved), seen: w1.seen, errors: PL.errors.slice(-3) })}`)
      const ok = await didIs(sid)
      const pub = await published()
      const valid = await request(port, 'POST', '/py', { fn: 'bridge_state', state: { schema: 'studio.suite-ui-state/1', ...pub } })
      PL.step(ok && valid.ok === true && pub.script.hermes_did.scene === sid && pub.script.hermes_did.changes.length === 1 && pub.script.hermes_did.changes[0].after.includes('Draußen bellt ein Hund.'),
        `${at} review dot (${W}): Hermes reads the changed scene and its one change in the published state, suite_bridge accepts it ${JSON.stringify({ did: pub.script && pub.script.hermes_did, error: valid.error || '' })}`)
      await PL.shot(`p13b-script-hmark-${W}-dark`)
      // The sheet's heading keeps its x with Hermes' change open (no mark beside it); the row heading keeps its edge,
      // width and line count with the dot.
      const sameRow = g0.rowHead && g1.rowHead && Math.abs(g0.rowHead.l - g1.rowHead.l) < 0.5 && Math.abs(g0.rowHead.w - g1.rowHead.w) < 0.5 && g0.rowHead.lines === g1.rowHead.lines
      PL.step(Boolean(g1.line && g0.line) && g1.mark === null && Math.abs(g1.x - g0.x) < 0.5 && sameRow, `${at} heading (${W}): no mark on the sheet's heading, its x unchanged (${g1.x && g1.x.toFixed(2)} / ${g0.x && g0.x.toFixed(2)} px); the row heading keeps its edge, width and ${g0.rowHead && g0.rowHead.lines} lines ${JSON.stringify({ g1, g0 })}`)
      const dotC = await edgeContrast(SS + '[data-testid="script-scene-review"]', 'dot')
      PL.step(Boolean(dotC) && dotC.best >= 3, `${at} review dot (${W}, dark): the dot stands >= 3:1 against its row in pixels ${JSON.stringify(dotC)}`)
      const lineMark = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="script-hermes"] .fss2-hd-mark'); const t = document.querySelector(s + '[data-testid="script-hermes-text"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { tag: e.tagName, variant: e.dataset.variant, hidden: e.getAttribute('aria-hidden'), w: r.width, h: r.height, title: t.getAttribute('title') || '', text: t.textContent } }, SS)
      PL.step(Boolean(lineMark) && lineMark.tag === 'IMG' && lineMark.variant === 'dark' && lineMark.hidden === 'true' && Math.abs(lineMark.w - 14) <= 0.5 && Math.abs(lineMark.h - 14) <= 0.5 && lineMark.title.startsWith(lineMark.text.split(' · ')[0]) && lineMark.title.includes('Draußen bellt ein Hund.'), `${at} line mark (${W}): the Hermes line shows Hermes' mark (dark, decorative, 14 px) and its tooltip holds the whole change ${JSON.stringify(lineMark)}`)
      if (W === 1600) {
        const rimD = await edgeContrast(SS + '[data-testid="script-hermes"] .fss2-hd-mark', 'rim')
        PL.step(Boolean(rimD) && rimD.best >= 3, `${at} mark edge (${W}, dark): the mark's rim stands >= 3:1 against the Hermes line in pixels ${JSON.stringify(rimD)}`)
      }
      // ---- 1b. Accept all: the dot and the line go, the text stays.
      await page.click(SS + '[data-testid="script-hermes-accept-all"]')
      const gone1 = await until(s => !document.querySelector(s + '[data-testid="script-scene-review"]') && !document.querySelector(s + '[data-testid="script-hermes"]') && !document.querySelector(s + '[data-testid="script-change-new"]'), SS, 3000)
      const pubGone = await didIs(null)
      const kept1 = (await read()).state.scenes[sid].text
      PL.step(gone1 && pubGone && kept1.includes('Draußen bellt ein Hund.'), `${at} review dot (${W}): Accept all removes the line, the dot and the green text, keeps the text; the published entry is null ${JSON.stringify(await page.evaluate(MARKS, SS))}`)
      if (W !== 1600) continue
      // ---- 1c. A hand edit elsewhere keeps the change; a hand edit of the changed scene outside the change keeps it
      //      open and is never shown as Hermes' text; a hand edit inside the change accepts it.
      const w2 = await hermesWrite(sid, 'Ein Telefon klingelt.')
      const typedOther = await handEdit(other, state.scenes[other].text.split('\n')[0].trim(), ' xq')
      await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
      await frames()
      const kept = await page.evaluate(MARKS, SS)
      PL.step(w2.seen && typedOther && kept.dots.length === 1 && kept.dots[0].scene === sid && /· 1 change$/.test(kept.line || ''), `${at} review dot: a hand edit of another scene keeps the dot and the line ${JSON.stringify({ ...kept, seen: w2.seen, typedOther })}`)
      const typedOwn = await handEdit(sid, SCENE3, ' yq')
      await frames()
      const own = await page.evaluate(([s]) => ({ green: [...document.querySelectorAll(s + '[data-testid="script-change-new"]')].map(e => e.textContent), doc: document.querySelector(s + '.cm-content').textContent.includes(' yq') }), [SS])
      const ownPub = await published()
      const ownM = await page.evaluate(MARKS, SS)
      PL.step(typedOwn && own.doc && !own.green.some(x => x.includes('yq')) && ownM.dots.length === 1 && /· 1 change$/.test(ownM.line || '') && ownPub.script.hermes_did && ownPub.script.hermes_did.changes.length === 1 && !ownPub.script.hermes_did.changes[0].after.includes('yq'),
        `${at} review dot: a hand edit of the changed scene outside the change keeps the one change open and never shows the typed text as Hermes' ${JSON.stringify({ ...own, ...ownM, did: ownPub.script.hermes_did })}`)
      const spot = await page.evaluate(s => { const e = [...document.querySelectorAll(s + '[data-testid="script-change-new"]')].find(x => x.textContent.includes('Ein Telefon klingelt.')); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + 2, y: r.top + r.height / 2 } }, SS)
      await frames()
      const spot2 = spot && await page.evaluate(s => { const e = [...document.querySelectorAll(s + '[data-testid="script-change-new"]')].find(x => x.textContent.includes('Ein Telefon klingelt.')); const r = e.getBoundingClientRect(); return { x: r.left + 2, y: r.top + r.height / 2 } }, SS)
      if (spot2) { await page.mouse.click(spot2.x, spot2.y); await page.keyboard.press('End'); await page.keyboard.type(' zq'); await frames() }
      const saved2 = await until(() => window.__p13b.calls.some(c => c.url === '/projects/script/scene/write' && String(c.body.text || '').includes('klingelt. zq')))
      const gone2 = await until(s => !document.querySelector(s + '[data-testid="script-scene-review"]') && !document.querySelector(s + '[data-testid="script-hermes"]') && !document.querySelector(s + '[data-testid="script-change-new"]'), SS, 4000)
      const pubGone2 = await didIs(null)
      const in2 = (await read()).state.scenes[sid].text
      PL.step(Boolean(spot2) && gone2 && pubGone2 && in2.includes('Ein Telefon klingelt. zq'), `${at} review dot: a hand edit inside the change accepts it: the dot, the line and the published entry go, the text keeps the edit ${JSON.stringify({ ...(await page.evaluate(MARKS, SS)), spot: spot2, gone2, pubGone2, saved2, stored: in2.slice(-160), sheet: await page.evaluate(s => { const t = document.querySelector(s + '.cm-content').textContent; const i = t.indexOf('klingelt'); return t.slice(Math.max(0, i - 40), i + 60) }, SS), writes: await page.evaluate(() => window.__p13b.calls.filter(c => c.url === '/projects/script/scene/write').slice(-3).map(c => String(c.body.text || '').slice(-80))) })}`)
      // ---- 1d. Undo all: the dot and the line go with Hermes' text.
      await page.click(SS + '.cm-content')
      const w3 = await hermesWrite(sid, 'Ein Fenster klirrt.')
      const before3 = await page.evaluate(MARKS, SS)
      await page.click(SS + '[data-testid="script-hermes-undo-all"]')
      const gone3 = await until(s => !document.querySelector(s + '[data-testid="script-scene-review"]') && !document.querySelector(s + '[data-testid="script-hermes"]'), SS, 8000)
      const pubGone3 = await didIs(null)
      const back = await read()
      PL.step(w3.seen && before3.dots.length === 1 && gone3 && pubGone3 && !back.state.scenes[sid].text.includes('Ein Fenster klirrt.') && back.state.scenes[sid].text.includes('Ein Telefon klingelt. zq'), `${at} review dot: Undo all removes the dot and the line with Hermes' text, the accepted text stays ${JSON.stringify({ before3, gone3, pubGone3 })}`)
    }

    // ---- 2. Width sweep 496-1920 (40 px steps) + the split width 840, dark and light: the Hermes line, its arrows,
    // Undo all and Accept all, the line's mark, the row's dot and "In this scene" are never clipped or overlapped; no
    // mark on the sheet; the current change's pair sits right of the paper or after the change's text, never over an
    // asterisk or across the paper edge; the line's text truncates with an ellipsis and its tooltip holds the whole
    // change; the page never scrolls sideways.
    {
      const settled = () => page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 4000 }).then(() => true).catch(() => false)
      const paneTo = async w => {
        await page.evaluate(w => { const p = document.getElementById('page'); p.style.flex = `0 0 ${w}px`; p.style.width = w + 'px'; p.style.height = '790px' }, w)
        await frames(); await settled(); await frames()
      }
      const widths = []
      for (let w = 496; w <= 1920; w += 40) widths.push(w)
      if (widths[widths.length - 1] !== 1920) widths.push(1920)
      widths.push(840)
      const { reset } = await open({ tag: 'sweep', w: 1920, h: 790, frame: { w: 1920, h: 790 } }, REAL)
      const state = (await read()).state
      const sid = reset.ids.find(id => state.scenes[id].text.startsWith(SCENE3))
      const LONG = 'Draußen bellt ein Hund, lange, bis jemand im Hof das Fenster schließt und es still wird.'
      const w4 = await hermesWrite(sid, LONG)
      await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
      await frames()
      PL.step(w4.seen, `${at} sweep: the Hermes line is shown for a long write on the artist's scene 3`)
      const GEO = ([s, long, mode]) => {
        const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
        const vis = e => Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0)
        const inside = (a, b, e = 0.5) => a.l >= b.l - e && a.r <= b.r + e && a.t >= b.t - e && a.b <= b.b + e
        const over = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t))
        const page = document.getElementById('page'), P = R(page)
        const bad = []
        const line = document.querySelector(s + '[data-testid="script-hermes"]')
        if (!vis(line)) return { bad: ['no line'] }
        const L = R(line)
        if (!inside(L, P)) bad.push({ line: L, page: P })
        const text = line.querySelector('[data-testid="script-hermes-text"]'), T = R(text)
        const cut = text.scrollWidth > text.clientWidth + 0.5
        const cs = getComputedStyle(text)
        if (cut && (cs.textOverflow !== 'ellipsis' || cs.whiteSpace !== 'nowrap')) bad.push({ cut, overflow: cs.textOverflow })
        if (!(text.getAttribute('title') || '').includes(long)) bad.push({ title: text.getAttribute('title') })
        if (T.w < 40) bad.push({ textWidth: T.w })
        const ctl = []
        for (const id of ['script-hermes-prev', 'script-hermes-pos', 'script-hermes-next', 'script-hermes-undo-all', 'script-hermes-accept-all']) {
          const b = line.querySelector(`[data-testid="${id}"]`)
          if (!vis(b)) { bad.push({ hidden: id }); continue }
          const B = R(b)
          if (!inside(B, L) || over(B, T) > 0.5 || (id !== 'script-hermes-pos' && (B.w < 23.5 || B.h < 23.5))) bad.push({ [id]: B, text: T })
          for (const o of ctl) if (over(B, o.B) > 0.5) bad.push({ overlap: [id, o.id] })
          ctl.push({ id, B })
        }
        const pic = e => e.tagName === 'IMG' && e.dataset.variant === mode && e.complete && e.naturalWidth >= 36 && Math.abs(R(e).w - 14) <= 0.5 && Math.abs(R(e).h - 14) <= 0.5
        const mk = line.querySelector('.fss2-hd-mark')
        if (!mk || !pic(mk) || !inside(R(mk), L) || over(R(mk), T) > 0.5) bad.push({ lineMark: mk ? R(mk) : null, variant: mk && mk.dataset.variant })
        // No mark on the sheet or in the list (board D-1 Tafel 1 A).
        const marks = document.querySelectorAll(s + '[data-testid="script-scene-hmark"], [data-testid="script-heading-hmark"], .sp-hmark').length
        if (marks) bad.push({ marks })
        // The current change's pair: right of the paper or right after the change's text; never over an asterisk,
        // never across the paper edge, never over the line above the page.
        const box = document.querySelector(s + '[data-testid="script-change-actions"]')
        const content = document.querySelector(s + '.cm-content'), CR = R(content), textRight = CR.r - parseFloat(getComputedStyle(content).paddingRight)
        const curs = [...document.querySelectorAll(s + '.sp-rev-ins.is-cur')]
        const curVis = curs.some(e => { const r = e.getBoundingClientRect(); const sc = R(content.closest('.cm-scroller')); return r.bottom > sc.t && r.top < sc.b })
        if (curVis) {
          if (!vis(box) || getComputedStyle(box).visibility !== 'visible') bad.push('no change pair')
          else {
            const X = R(box)
            const ast = [...document.querySelectorAll(s + '.sp-rev-ast')].map(R)
            if (ast.some(a => over(X, a) > 0.5)) bad.push({ pairOverAsterisk: X })
            if (X.l < CR.r - 0.5 && X.r > CR.r + 0.5) bad.push({ pairAcrossEdge: X, paper: CR.r })
            if (X.l < CR.r - 0.5 && X.r > textRight + 0.5) bad.push({ pairInMargin: X, textRight })
            if (over(X, L) > 0.5) bad.push({ pairOverLine: X })
            if (!inside(X, P)) bad.push({ pairOutside: X })
          }
        }
        // The row's dot and "In this scene" where the scene list and the inspector are shown (drawers below 900).
        const dot = document.querySelector(s + '[data-testid="script-scene-review"]')
        if (vis(dot)) {
          const rowE = dot.closest('[data-testid="script-scene"]'), row = R(rowE), D = R(dot), nav = R(rowE.closest('.fss2-scenes')), Hd = R(rowE.querySelector('.fss2-head'))
          if (!inside(D, row) || !inside(row, nav, 1) || D.r > Hd.l + 0.5 || Math.abs(D.w - 6) > 0.5) bad.push({ dot: D, row, nav, head: Hd })
        }
        const names = document.querySelector(s + '[data-testid="script-names"]')
        if (vis(names)) {
          const nb = R(names.closest('[data-testid="script-inspector"]') || names)
          for (const ch of names.querySelectorAll('.fss2-name')) { const C = R(ch); if (!inside(C, nb, 1) || ch.scrollWidth > ch.clientWidth + 1) bad.push({ chip: ch.dataset.name, C, box: nb }) }
        }
        const se = document.scrollingElement
        if (se.scrollWidth > se.clientWidth || page.scrollWidth > page.clientWidth + 1) bad.push({ pageScroll: [se.scrollWidth, se.clientWidth, page.scrollWidth, page.clientWidth] })
        const scR = R(content.closest('.cm-scroller'))
        return { bad, cut, dot: vis(dot), names: vis(names), pair: curVis, diag: { cur: curs.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] }), ins: document.querySelectorAll(s + '.sp-rev-ins').length, scroller: [Math.round(scR.t), Math.round(scR.b)], box: box ? getComputedStyle(box).visibility : null } }
      }
      let pairs = 0
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        for (const w of widths) {
          await paneTo(w)
          // The current change in view the artist's way (↓ on the Hermes line): the pair is measured at every width.
          await page.click(SS + '[data-testid="script-hermes-next"]')
          await until(s => Boolean(document.querySelector(s + '.sp-rev-ins.is-cur')), SS, 3000)
          await frames(); await frames()
          const g = await page.evaluate(GEO, [SS, LONG, mode])
          if (g.pair) pairs++
          PL.step(g.bad.length === 0 && g.pair, `${at} sweep ${mode} ${w}: Hermes line, arrows, Undo all, Accept all, its mark, the change pair, the dot and In this scene inside their boxes, no mark on the sheet, text ${g.cut ? 'cut with an ellipsis' : 'whole'}, full change in the tooltip, no page scroll (dot shown ${g.dot}, chips shown ${g.names}) ${JSON.stringify(g.bad).slice(0, 600)} ${g.pair ? '' : JSON.stringify(g.diag)}`)
          if (w === 496 || w === 840 || w === 1600) {
            await PL.shot(`p13b-script-sweep-${w}-${mode}`)
            const rimW = await edgeContrast(SS + '[data-testid="script-hermes"] .fss2-hd-mark', 'rim')
            PL.step(Boolean(rimW) && rimW.best >= 3, `${at} sweep ${mode} ${w}: the line mark's rim stands >= 3:1 against the Hermes line in pixels ${JSON.stringify(rimW)}`)
          }
        }
      }
      PL.step(pairs === widths.length * 2, `${at} sweep: the change pair was measured at all ${widths.length * 2} widths (${pairs})`)
    }
  } finally {
    await page.evaluate(() => (window.__p13bDrain ? window.__p13bDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
