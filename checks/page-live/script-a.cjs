'use strict'
// Film Suite page-live section W14Script (lane w14-scr; run alone with --only W14Script).
// Against the REAL script modules (checks/lib/script-backend.py, its review record = dashboard/script/review.py), on the
// committed test screenplay tests/backend/fixtures/script/p14-bootsverleiherin.fountain.
// 1. SCR-071, Hermes' changes reviewed in the sheet (board D-1 Tafel 1 A, approved; reference Final Draft 13
//    Revision Mode + VS Code Keep/Undo): Hermes writes the board's three changes into the BOOTSVERLEIH scene (insert
//    "Draußen bellt ein Hund.", extend a sentence, "Mit was?" -> "Womit?") -> exactly those runs green with their text,
//    the replaced text struck before its new text (never document text), one asterisk per marked visual line right
//    of the text block, the Hermes line "Hermes hh:mm · Scene 2 · 3 changes" with ↑ 1/3 ↓, Undo all, Accept all (the
//    only primary), ✕/✓ beside the current change, a neutral dot on the scene's list row and no H mark anywhere;
//    Hermes reads script.hermes_did.changes (suite_bridge accepts it). The exports carry no struck text. ↓ then ✓
//    accepts change 2 (2 left, text kept); a reload shows the same 2; the agent's script_hermes_undo {change} brings
//    "Mit was?" back as a new Hermes revision "Hermes: Undo Hermes change" (w15-scr SCR-072); the agent's script_hermes_accept_all clears the rest.
// 2. 840 px: the line and the ✕/✓ pair sit inside the page area, nothing clipped.
// No fixed waits: every step waits for a DOM state, the published bridge state or two animation frames.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const REAL = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleiherin.fountain'), 'utf8')
const SCENE = 'INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'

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

function W14_SCRIPT() {
  const base = window.fakeRest
  // GEM-089 (w15-scr): every scheduled emit is tracked; __w14Drain stops new ones, awaits the pending ones and unhooks
  // the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  window.__w14 = { calls: [], pending: new Set(), off: false }
  window.__w14Emit = async () => { if (window.__w14.off) return; for (const e of await window.__w14Events()) window.__emit('script.changed', e) }
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__w14Emit()).catch(() => null).finally(() => window.__w14.pending.delete(p)); window.__w14.pending.add(p) }
  window.__w14Drain = async () => { window.__w14.off = true; while (window.__w14.pending.size) await Promise.all([...window.__w14.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__w14.calls.push({ url, body })
    const out = await window.__w14Call(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    if (out.body && out.body.error) { const e = new Error('400: ' + JSON.stringify(out.body)); e.body = out.body; throw e }
    return out.body
  }
}

/** The review on the sheet (runs in the page). */
function REVIEW(s) {
  const q = sel => [...document.querySelectorAll(s + sel)]
  const byChange = {}
  for (const e of q('[data-testid="script-change-new"]')) (byChange[e.dataset.change] = byChange[e.dataset.change] || { ins: [], old: [] }).ins.push(e.textContent)
  for (const e of q('[data-testid="script-change-old"]')) (byChange[e.dataset.change] = byChange[e.dataset.change] || { ins: [], old: [] }).old.push(e.textContent)
  const rows = []
  for (const m of q('.sp-rev-ins, .sp-rev-del')) for (const r of m.getClientRects()) { if (r.width < 1) continue; const mid = r.top + r.height / 2; if (!rows.some(t => Math.abs(t - mid) < r.height / 2)) rows.push(mid) }
  const content = document.querySelector(s + '.cm-content')
  const cr = content.getBoundingClientRect(), pad = parseFloat(getComputedStyle(content).paddingRight)
  const ast = q('.sp-rev-ast').map(e => { const r = e.getBoundingClientRect(); return { mid: r.top + r.height / 2, left: r.left, right: r.right, text: getComputedStyle(e, '::before').content } })
  const struck = q('[data-testid="script-change-old"]').map(e => { const cs = getComputedStyle(e); return { text: e.textContent, line: cs.textDecorationLine, inDoc: false } })
  const docText = (() => { const ed = document.querySelector(s + '.cm-content'); const clone = ed.cloneNode(true); for (const w of clone.querySelectorAll('[data-testid="script-change-old"]')) w.remove(); return clone.textContent })()
  const line = document.querySelector(s + '[data-testid="script-hermes-text"]')
  const box = document.querySelector(s + '[data-testid="script-change-actions"]')
  return {
    changes: byChange, rows: rows.sort((a, b) => a - b), ast, textRight: cr.right - pad, paperRight: cr.right, struck, docText,
    line: line ? line.textContent : null, pos: (document.querySelector(s + '[data-testid="script-hermes-pos"]') || {}).textContent || null,
    primaries: q('[data-testid="script-view"] .fw-btn-primary').map(e => e.dataset.testid),
    hmarks: q('[data-testid="script-scene-hmark"], [data-testid="script-heading-hmark"], .sp-hmark').length,
    lineMarks: q('[data-testid="script-hermes"] .fw-hmark').length,
    dots: q('[data-testid="script-scene-review"]').map(e => e.closest('[data-testid="script-scene"]').dataset.id),
    box: box ? (() => { const r = box.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, change: box.dataset.change, vis: getComputedStyle(box).visibility } })() : null,
    curEnd: (() => { let e = 0; for (const m of q('.sp-rev-ins.is-cur, .sp-rev-del.is-cur')) { const rs = [...m.getClientRects()].filter(x => x.width >= 1); if (rs.length) e = Math.max(e, rs[0].right) } return e })(),
    cur: q('.sp-rev-ins.is-cur').map(e => e.textContent)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W14Script'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'w14-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__w14Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__w14Events', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const mount = async (size, PROJECT) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, W14_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1820 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
  }
  const read = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(r => r.body)
  const call = (url, body) => request(port, 'POST', '/call', { url, body }).then(r => r.body)
  const published = () => page.evaluate(() => { const b = window.__fm.bridge.states; return b[b.length - 1] })
  const didCount = k => until(w => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; const d = l && l.script ? l.script.hermes_did : undefined; return w === 0 ? d === null : Boolean(d && d.changes && d.changes.length === w) }, k, 6000)
  const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
  }, [action, payload])
  const toScene = async () => {
    const go = () => page.evaluate(([s, h]) => {
      const own = l => [...l.childNodes].filter(c => !(c.classList && (c.classList.contains('sp-snum') || c.classList.contains('sp-hmark')))).map(c => c.textContent).join('').trim()
      const ln = [...document.querySelectorAll(s + '.cm-content .cm-line')].find(l => own(l).startsWith(h))
      if (!ln) return false
      const sc = ln.closest('.cm-scroller'); sc.scrollTop += ln.getBoundingClientRect().top - sc.getBoundingClientRect().top - 90
      return true
    }, [SS, SCENE])
    await go(); await frames(); await go(); await frames()
  }
  const hermesWrite = async () => {
    const st = (await read()).state
    const sid = Object.keys(st.scenes).find(id => st.scenes[id].text.startsWith(SCENE))
    const was = st.scenes[sid].text
    const text = was
      .replace('Marlen sitzt hinter dem Tresen. Herr Vossen steht davor, die Mütze in der Hand.', 'Marlen sitzt hinter dem Tresen. Herr Vossen steht davor, die Mütze in der Hand.\n\nDraußen bellt ein Hund.')
      .replace('Der Steg ist wieder einen Meter weiter weg vom Wasser.', 'Der Steg ist schon wieder einen Meter weiter weg vom Wasser. Jedes Jahr ein Stück.')
      .replace('Mit was?', 'Womit?')
    const hw = await call('/projects/script/scene/write', { by: 'hermes', scene: sid, text, expected_revision: (await read()).revision })
    await page.evaluate(() => window.__w14Emit())
    return { sid, was, text, hw }
  }
  try {
    for (const W of [1600, 840]) {
      const PROJECT = { project_id: 'prj_' + '0123456789'[n++].repeat(32), name: 'Bootsverleiherin', revision: 1 }
      await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
      await mount({ tag: 'w14-' + W, w: W, h: 1000, frame: { w: W, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      const { sid, hw } = await hermesWrite()
      const three = await didCount(3)
      await until(s => document.querySelectorAll(s + '[data-testid="script-change-new"]').length >= 3, SS, 6000)
      await toScene()
      const r = await page.evaluate(REVIEW, SS)
      const ids = Object.keys(r.changes)
      const c = ids.map(id => r.changes[id])
      const exact = c.length === 3 && c[0].ins.join('|') === 'Draußen bellt ein Hund.' && c[0].old.length === 0 &&
        c[1].ins.join('|') === 'schon|Jedes Jahr ein Stück.' && c[1].old.length === 0 && c[2].ins.join('|') === 'Womit?' && c[2].old.join('|') === 'Mit was?'
      PL.step(Boolean(hw.saved) && three && exact, `${at} sheet (${W}): exactly the three changed runs are green with their text, the replaced text struck before its new text ${JSON.stringify(r.changes)}`)
      PL.step(r.struck.length === 1 && r.struck[0].line.includes('line-through') && !r.docText.includes('Mit was?') && r.docText.includes('Womit?'),
        `${at} sheet (${W}): the old text is drawn struck through and is no document text ${JSON.stringify(r.struck)}`)
      const astOk = r.ast.length === r.rows.length && r.rows.every(m => r.ast.filter(a => Math.abs(a.mid - m) < 4).length === 1) && r.ast.every(a => a.left >= r.textRight && a.right <= r.paperRight + 0.5 && /\*/.test(a.text))
      PL.step(r.rows.length >= 4 && astOk, `${at} sheet (${W}): one asterisk per marked visual line (${r.rows.length} lines), right of the text block, on the paper ${JSON.stringify({ rows: r.rows.map(Math.round), ast: r.ast.map(a => [Math.round(a.mid), Math.round(a.left)]), textRight: Math.round(r.textRight), paperRight: Math.round(r.paperRight) })}`)
      PL.step(/^Hermes \d\d:\d\d · Scene 2 · 3 changes$/.test(r.line || '') && r.pos === '1/3' && JSON.stringify(r.primaries) === '["script-hermes-accept-all"]' && r.lineMarks === 1 && r.hmarks === 0 && JSON.stringify(r.dots) === JSON.stringify([sid]),
        `${at} line (${W}): "Hermes hh:mm · Scene 2 · 3 changes", 1/3, Accept all the only primary, the mark only on the line, a dot on the scene row ${JSON.stringify({ line: r.line, pos: r.pos, primaries: r.primaries, lineMarks: r.lineMarks, hmarks: r.hmarks, dots: r.dots })}`)
      const view = await page.evaluate(s => { const d = document.querySelector(s + '.fss2-desk').getBoundingClientRect(); const v = document.querySelector(s + '[data-testid="script-view"]').getBoundingClientRect(); const hd = document.querySelector(s + '[data-testid="script-hermes"]'); const kids = [...hd.querySelectorAll('button, .fss2-hd-pos')].map(e => { const q = e.getBoundingClientRect(); return { id: e.dataset.testid || e.className, l: q.left, r: q.right } }); const h = hd.getBoundingClientRect(); return { desk: { l: d.left, r: d.right }, view: { l: v.left, r: v.right }, line: { l: h.left, r: h.right }, kids } }, SS)
      const inside = r.box && r.box.vis !== 'hidden' && r.box.l >= view.desk.l - 0.5 && r.box.r <= view.desk.r + 0.5 && r.box.change === ids[0] && view.kids.every(k => k.l >= view.line.l - 0.5 && k.r <= view.line.r + 0.5)
      PL.step(Boolean(inside), `${at} actions (${W}): ✕/✓ beside the current change inside the page area, the line's controls unclipped ${JSON.stringify({ box: r.box, view })}`)
      // Owner fix after w14-scr (board D-1 Tafel 1 A / n-A): the pair sits right of the paper when the desk has room, else
      // right after the change's text on the paper; it never covers an asterisk and never crosses the paper edge.
      const overAst = r.box ? r.ast.filter(a => a.right > r.box.l - 0.5 && a.left < r.box.r + 0.5 && a.mid > r.box.t && a.mid < r.box.b) : []
      const crosses = r.box ? (r.box.l < r.paperRight - 0.5 && r.box.r > r.paperRight + 0.5) : true
      const placed = r.box ? (r.box.l >= r.paperRight + 8 || (r.box.r <= r.textRight + 0.5 && r.box.l >= r.curEnd + 4 && r.box.l <= r.curEnd + 20)) : false
      PL.step(Boolean(r.box) && overAst.length === 0 && !crosses && placed && r.ast.length === r.rows.length,
        `${at} actions (${W}): ✕/✓ right of the paper or right after the change's text, never over an asterisk or across the paper edge ${JSON.stringify({ box: r.box, paperRight: Math.round(r.paperRight), textRight: Math.round(r.textRight), curEnd: Math.round(r.curEnd), overAst, ast: r.ast.length, rows: r.rows.length })}`)
      let pub = await published()
      let valid = await request(port, 'POST', '/py', { fn: 'bridge_state', state: { schema: 'studio.suite-ui-state/1', ...pub } })
      const pc = pub.script && pub.script.hermes_did ? pub.script.hermes_did.changes : []
      PL.step(valid.ok === true && pc.length === 3 && pc[2].before === 'Mit was?' && pc[2].after === 'Womit?' && pc.every(x => x.scene === sid),
        `${at} agent (${W}): Hermes reads script.hermes_did.changes, suite_bridge accepts it ${JSON.stringify({ changes: pc, error: valid.error || '' })}`)
      await PL.shot(`w14-script-review-${W}-dark`)
      if (W === 840) break
      await theme(page, 'light'); await frames(); await toScene()
      await PL.shot(`w14-script-review-${W}-light`)
      await theme(page, 'dark'); await frames()
      // 2. History H1 (GEM-086): Hermes' and the artist's rows; the text starts at one x, no "Hermes"/"You" words,
      //    the action hidden until hover/focus and reachable by Tab, the tooltip carries the whole label.
      await call('/projects/script/scene/write', { by: 'artist', scene: Object.keys((await read()).state.scenes).find(id => id !== sid), text: (await read()).state.scenes[Object.keys((await read()).state.scenes).find(id => id !== sid)].text + '\n\nEin Möwenschrei.', expected_revision: (await read()).revision })
      await page.evaluate(() => window.__w14Emit())
      await page.click(SS + '[data-testid="script-insp-tab-history"]')
      await until(s => document.querySelectorAll(s + '[data-testid="script-history-row"]').length >= 3, SS, 6000)
      await page.mouse.move(5, 5); await frames()
      const HIST = s => [...document.querySelectorAll(s + '[data-testid="script-history-row"]')].map(r => {
        const w = r.querySelector('.fss2-hl'), b = r.querySelector('button'), ic = r.firstElementChild.getBoundingClientRect()
        return { by: r.dataset.by, x: w.getBoundingClientRect().left, text: r.textContent, title: r.getAttribute('title') || '', label: w.textContent, icon: [ic.width, ic.height], btn: b ? { op: getComputedStyle(b).opacity, tab: b.tabIndex } : null, dot: Boolean(r.querySelector('[data-testid="history-row-open"]')) }
      })
      const h1 = await page.evaluate(HIST, SS)
      const xs = [...new Set(h1.map(r => r.x.toFixed(2)))]
      PL.step(h1.some(r => r.by === 'hermes') && h1.some(r => r.by === 'artist') && xs.length === 1 && h1.every(r => !/\b(Hermes|You)\b/.test(r.text) && r.icon[0] === 14 && r.icon[1] === 14 && r.title.includes(r.label.replace(/…$/, ''))),
        `${at} history: Hermes and your rows start their text at one x (${xs.join(',')}), 14 px icon column, no "Hermes"/"You" words, whole label in the tooltip ${JSON.stringify(h1.map(r => ({ by: r.by, x: r.x, label: r.label, title: r.title })))}`)
      const withBtn = h1.filter(r => r.btn)
      await page.focus(SS + '[data-testid="script-history-row"] button')
      const focused = await page.evaluate(s => { const b = document.activeElement; return b && b.closest('[data-testid="script-history-row"]') ? getComputedStyle(b).opacity : null }, SS)
      PL.step(withBtn.length >= 2 && withBtn.every(r => r.btn.op === '0' && r.btn.tab === 0) && focused === '1' && h1.some(r => r.by === 'hermes' && r.dot && /3 changes/.test(r.label)),
        `${at} history: the action is hidden until hover/focus, keyboard-reachable, and the Hermes row with open changes carries the dot ${JSON.stringify({ btns: withBtn.map(r => r.btn), focused, rows: h1.map(r => [r.by, r.label, r.dot]) })}`)
      await PL.shot('w14-script-history-1600-dark')
      await page.click(SS + '[data-testid="script-insp-tab-scene"]')
      await didCount(3)
      // The exports carry the document only: no struck text.
      const out = {}
      for (const f of ['fountain', 'fdx', 'pdf']) {
        const e = await call('/projects/script/export', { format: f })
        const bytes = fs.readFileSync(path.join(scr, 'exports', path.basename(e.file)))
        // The PDF's page streams are deflated (pdf.py): read their text after inflating each stream.
        const text = f !== 'pdf' ? bytes.toString('utf8') : (() => { const z = require('zlib'); let t = '', k = 0; const raw = bytes.toString('latin1'); for (;;) { const a = raw.indexOf('stream\n', k); if (a < 0) break; const e = raw.indexOf('\nendstream', a); if (e < 0) break; try { t += z.inflateSync(Buffer.from(raw.slice(a + 7, e), 'latin1')).toString('latin1') } catch { /* not deflated */ } k = e + 10 } return t })()
        out[f] = { womit: text.includes('Womit?'), mitwas: text.includes('Mit was?'), chars: text.length }
      }
      PL.step(Object.values(out).every(o => o.womit && !o.mitwas), `${at} export: Fountain, FDX and PDF hold "Womit?" and never the struck "Mit was?" ${JSON.stringify(out)}`)
      // ↓ then ✓: change 2 accepted, its text stays.
      await page.click(SS + '[data-testid="script-hermes-next"]')
      await until(s => (document.querySelector(s + '[data-testid="script-hermes-pos"]') || {}).textContent === '2/3', SS, 3000)
      const cur2 = await page.evaluate(REVIEW, SS)
      await page.click(SS + '[data-testid="script-change-accept"]')
      const two = await didCount(2)
      await frames()
      const r2 = await page.evaluate(REVIEW, SS)
      const stored2 = (await read()).state.scenes[sid].text
      PL.step(cur2.cur.join('|') === 'schon|Jedes Jahr ein Stück.' && two && Object.keys(r2.changes).length === 2 && !Object.values(r2.changes).some(x => x.ins.includes('schon')) && r2.docText.includes('schon wieder') && stored2.includes('schon wieder') && r2.line.endsWith('2 changes'),
        `${at} accept: ↓ makes change 2 current, ✓ accepts it (2 left, its text kept, unmarked) ${JSON.stringify({ cur: cur2.cur, left: r2.changes, line: r2.line })}`)
      // Reload: the review lives in the project.
      await mount({ tag: 'w14-reload', w: W, h: 1000, frame: { w: W, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      const still = await didCount(2)
      await until(s => document.querySelectorAll(s + '[data-testid="script-change-new"]').length >= 2, SS, 6000)
      const r3 = await page.evaluate(REVIEW, SS)
      PL.step(still && Object.keys(r3.changes).length === 2 && Object.values(r3.changes).map(x => x.ins.join('|')).join(',') === 'Draußen bellt ein Hund.,Womit?', `${at} reload: the same 2 open changes are shown ${JSON.stringify(r3.changes)}`)
      // The agent undoes "Womit?" by its id: "Mit was?" again, as a new Hermes revision (w15-scr SCR-072).
      pub = await published()
      const womit = pub.script.hermes_did.changes.find(x => x.after === 'Womit?')
      const vr = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_hermes_undo', payload: { change: womit.id } })
      const vbad = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_hermes_accept', payload: { change: womit.id, all: true } })
      const before = (await read()).revision
      const a1 = await agent('script_hermes_undo', { change: womit.id })
      const one = await didCount(1)
      await until(s => document.querySelector(s + '.cm-content').textContent.includes('Mit was?'), SS, 4000)
      const after = await read()
      const revs = (await call('/projects/script/revisions', {})).revisions
      const pg = await page.evaluate(REVIEW, SS)
      PL.step(Boolean(a1 && a1.ok) && vr.ok && !vbad.ok && one && after.state.scenes[sid].text.includes('Mit was?') && !after.state.scenes[sid].text.includes('Womit?') && after.revision === before + 1 && revs[0].by === 'hermes' && revs[0].label === 'Hermes: Undo Hermes change' && pg.docText.includes('Mit was?') && pg.struck.length === 0,
        `${at} undo: the agent's script_hermes_undo {change} brings "Mit was?" back as one Hermes revision (w15-scr SCR-072); 1 left ${JSON.stringify({ ack: a1, revision: [before, after.revision], top: revs[0], left: pg.changes, bridge: [vr.ok, vbad.ok] })}`)
      // Accept all by the agent: nothing open, the line, the dot and the marks go; the text stays.
      const a2 = await agent('script_hermes_accept_all', {})
      const none = await didCount(0)
      await until(s => !document.querySelector(s + '[data-testid="script-hermes"]') && !document.querySelector(s + '[data-testid="script-change-new"]'), SS, 4000)
      const r4 = await page.evaluate(REVIEW, SS)
      const stored4 = (await read()).state.scenes[sid].text
      const a3 = await agent('script_hermes_accept', {})
      PL.step(Boolean(a2 && a2.ok) && none && r4.line === null && r4.dots.length === 0 && r4.ast.length === 0 && stored4.includes('Draußen bellt ein Hund.') && a3 && a3.ok === false && a3.reason_code === 'script_hermes_nothing',
        `${at} accept all: the agent's script_hermes_accept_all clears every mark and keeps the text; another accept names its reason ${JSON.stringify({ ack: a2, again: a3, line: r4.line, dots: r4.dots })}`)
    }
    // 3. w14-fix (S3, review_conflict): Accept all decided on an older record never accepts a later Hermes change. Hermes
    //    writes change A (the page shows it), then change B in ANOTHER scene without the event (the page's record is
    //    stale); the artist clicks Accept all -> the answer is the conflict, the page reads the record again and lists B
    //    (one change, its text green), and nothing of B was accepted (the backend record still holds B's scene).
    {
      const PROJECT = { project_id: 'prj_' + '0123456789'[n++].repeat(32), name: 'Bootsverleiherin', revision: 1 }
      await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
      await mount({ tag: 'w14-stale', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      const { sid } = await hermesWrite()
      const shownA = await didCount(3)
      const seenRev = (await call('/projects/script/review', {})).hermes_revision
      const st = (await read()).state
      const other = Object.keys(st.scenes).find(id => id !== sid && !st.scenes[id].omitted)
      const hb = await call('/projects/script/scene/write', { by: 'hermes', scene: other, text: st.scenes[other].text + '\n\nEin Möwenschrei.', expected_revision: (await read()).revision })
      const unseen = await page.evaluate(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l.script.hermes_did.changes.length })
      await page.evaluate(() => { window.__w14.calls.length = 0 })
      await page.click(SS + '[data-testid="script-hermes-accept-all"]')
      const four = await didCount(4)
      const greenB = await until(t => [...document.querySelectorAll('[data-slot="script"] [data-testid="script-change-new"]')].some(e => e.textContent.includes(t)), 'Ein Möwenschrei.', 6000)
      const pub = await published()
      const bChanges = pub.script && pub.script.hermes_did ? pub.script.hermes_did.changes.filter(x => x.scene === other) : []
      const sent = await page.evaluate(() => window.__w14.calls.filter(c => c.url === '/projects/script/review' && c.body.clear).map(c => c.body))
      const err = await page.evaluate(s => (document.querySelector(s + '[data-testid="script-hermes-error"]') || {}).textContent || null, SS)
      const backendRec = await call('/projects/script/review', {})
      PL.step(Boolean(hb.saved) && shownA && unseen === 3 && sent.length === 1 && sent[0].expected_hermes_revision === seenRev && err === 'Not accepted' &&
        four && greenB && bChanges.length === 1 && bChanges[0].after.includes('Ein Möwenschrei.') && other in backendRec.scenes && sid in backendRec.scenes,
        `${at} stale accept all: refused (review_conflict), the page lists Hermes' later change B (1 change, green), nothing accepted ${JSON.stringify({ unseen, sent, err, b: bChanges, record: Object.keys(backendRec.scenes), hermes: [seenRev, backendRec.hermes_revision] })}`)
    }
  } finally {
    await page.evaluate(() => (window.__w14Drain ? window.__w14Drain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
