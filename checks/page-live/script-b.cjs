'use strict'
// Film Suite page-live section W15Script (lane w15-scr; run alone with --only W15Script).
// Against the REAL script modules (checks/lib/script-backend.py), on the committed test screenplay
// tests/backend/fixtures/script/p14-bootsverleiherin.fountain.
// 1. SCR-072 (reference: Final Draft 13 revision attribution / Google Docs suggestion author): Hermes' page actions
//    through the bridge (script_replace, script_hermes_undo) save as Hermes' revisions and show as Hermes History rows;
//    the artist's typing stays the artist's.
// 2. SCR-074 (board D-1 Tafel 1 A; Final Draft revision marks sit in the margin): the ✕/✓ pair of a change in the
//    middle of a full line covers no glyph of that row, the row above or below, nor the change's asterisk.
// 4. GEM-087 (owner decision D-1 Tafel 3; Image / Cut panes): the scene list and the inspector resize with the shared
//    handle, inside the shared limits; the sheet keeps >= 40 %; double-click resets; arrows 8 / 32 px; the widths stay
//    after a page switch and a reload; no handle below 900 px.
// 5. GEM-084 (DESIGN.md §2 Bar; Image fw-bar; Final Draft 13): the Script bar is 36 px, frames only on the element
//    selector (with chevron), Undo/Redo/Focus ghost icons, Import/Export in one File menu, groups >= 12 px apart,
//    nothing clipped 496-1920 px.
// The section awaits every emit it scheduled before it stops its backend (GEM-089 lesson) and unhooks its fetch.
// No fixed waits: every step waits for a DOM state, the published bridge state, a stored call or two animation frames.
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

function W15_SCRIPT() {
  const base = window.fakeRest
  window.__w15 = { calls: [], pending: new Set(), off: false }
  window.__w15Emit = async () => { if (window.__w15.off) return; for (const e of await window.__w15Events()) window.__emit('script.changed', e) }
  // Every scheduled emit is tracked so the section can await them before it stops its backend.
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__w15Emit()).catch(() => null).finally(() => window.__w15.pending.delete(p)); window.__w15.pending.add(p) }
  window.__w15Drain = async () => { window.__w15.off = true; while (window.__w15.pending.size) await Promise.all([...window.__w15.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__w15.calls.push({ url, body })
    const out = await window.__w15Call(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    if (out.body && out.body.error) { const e = new Error('400: ' + JSON.stringify(out.body)); e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W15Script'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'w15-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__w15Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__w15Events', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const mount = async (size, PROJECT, storage = null) => {
    await setSize(PL, size)
    await page.evaluate(st => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; if (st) Object.assign(window.__storage, st) }, storage)
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, W15_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2820 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
  }
  const fresh = async (size, storage = null) => {
    const PROJECT = { project_id: 'prj_' + 'abcdef0123'[n++].repeat(32), name: 'Bootsverleiherin', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
    await mount(size, PROJECT, storage)
    return PROJECT
  }
  const read = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(r => r.body)
  const call = (url, body) => request(port, 'POST', '/call', { url, body }).then(r => r.body)
  const revisions = async () => (await call('/projects/script/revisions', {})).revisions
  const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
  }, [action, payload])
  const waitRev = async (label, ms = 8000) => {
    const t0 = Date.now()
    for (;;) {
      const top = (await revisions())[0]
      if (top && label(top)) return top
      if (Date.now() - t0 > ms) return top || null
      await frames()
    }
  }
  const HIST = s => [...document.querySelectorAll(s + '[data-testid="script-history-row"]')].map(r => ({ by: r.dataset.by, label: (r.querySelector('.fss2-hl') || r).textContent, title: r.getAttribute('title') || '' }))
  try {
    // ---- 1. SCR-072: Hermes' page actions save as Hermes, the hand stays the artist's.
    {
      await fresh({ tag: 'w15-author', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } })
      await theme(page, 'dark')
      await page.click(SS + '.cm-content')
      const a0 = await agent('script_find_next', { query: 'Mit was?' })
      const a1 = await agent('script_replace', { query: 'Mit was?', replacement: 'Womit?' })
      const top1 = await waitRev(r => /Womit/.test(JSON.stringify(r)) || r.label.startsWith('Hermes: '))
      const st1 = (await read()).state
      const hasWomit = Object.values(st1.scenes).some(x => x.text.includes('Womit?'))
      PL.step(Boolean(a0 && a0.ok) && Boolean(a1 && a1.ok) && hasWomit && top1 && top1.by === 'hermes' && top1.label.startsWith('Hermes: '),
        `${at} author: the agent's script_replace through the page saves as Hermes' revision ${JSON.stringify({ ack: a1, top: top1, saved: hasWomit })}`)
      // Hermes undoes his change through the bridge: Hermes' revision "Hermes: Undo Hermes change", a Hermes History row.
      await until(() => { const b = window.__fm.bridge.states; const d = b[b.length - 1].script.hermes_did; return Boolean(d && d.changes && d.changes.length) }, null, 6000)
      const a2 = await agent('script_hermes_undo', {})
      const top2 = await waitRev(r => r.label.includes('Undo Hermes change'))
      await page.click(SS + '[data-testid="script-insp-tab-history"]')
      await until(s => document.querySelectorAll(s + '[data-testid="script-history-row"]').length >= 3, SS, 6000)
      await until(s => { const r = document.querySelector(s + '[data-testid="script-history-row"]'); return Boolean(r && /Undo Hermes change/.test(r.getAttribute('title') || r.textContent)) }, SS, 6000)
      const h2 = await page.evaluate(HIST, SS)
      PL.step(Boolean(a2 && a2.ok) && top2 && top2.by === 'hermes' && top2.label === 'Hermes: Undo Hermes change' && h2[0] && h2[0].by === 'hermes' && /Undo Hermes change/.test(h2[0].title + h2[0].label) && h2[1] && h2[1].by === 'hermes',
        `${at} author: the agent's script_hermes_undo through the page is Hermes' revision and a Hermes History row ${JSON.stringify({ ack: a2, top: top2, rows: h2.slice(0, 3) })}`)
      // The artist types: his revision.
      const before = (await read()).revision
      // The caret is on the line Hermes changed (the replace selected it); type at its end.
      await page.focus(SS + '.cm-content')
      await page.keyboard.press('End')
      await page.keyboard.type(' Ende.')
      const top3 = await waitRev(r => r.revision > before, 8000)
      PL.step(top3 && top3.revision > before && top3.by === 'artist' && !top3.label.startsWith('Hermes'),
        `${at} author: the artist's typing stays the artist's revision ${JSON.stringify({ top: top3, before })}`)
    }
    // ---- 2. SCR-074: a Hermes change in the middle of a full line at a narrow Script window (~780 px): the ✕/✓ pair
    // covers no glyph of that visual row, the row above or below, and the current change's asterisk stays visible.
    for (const W of [780, 840, 1600]) {
      await fresh({ tag: 'w15-pair-' + W, w: W, h: 1000, frame: { w: W, h: 1000 } })
      await theme(page, 'dark')
      const st = (await read()).state
      const sid = Object.keys(st.scenes).find(id => st.scenes[id].text.includes('einer tropfenden Decke'))
      const hw = await call('/projects/script/scene/write', { by: 'hermes', scene: sid, text: st.scenes[sid].text.replace('Daneben ein Schild', 'Daneben ein kleines Schild'), expected_revision: (await read()).revision })
      await page.evaluate(() => window.__w15Emit())
      await until(s => document.querySelectorAll(s + '[data-testid="script-change-new"]').length >= 1, SS, 6000)
      const go = () => page.evaluate(s => { const m = document.querySelector(s + '.sp-rev-ins.is-cur'); if (!m) return false; const sc = m.closest('.cm-scroller'); sc.scrollTop += m.getBoundingClientRect().top - sc.getBoundingClientRect().top - 220; return true }, SS)
      await go(); await frames(); await go(); await frames()
      await until(s => { const b = document.querySelector(s + '[data-testid="script-change-actions"]'); return Boolean(b && getComputedStyle(b).visibility !== 'hidden') }, SS, 4000)
      await frames()
      const m = await page.evaluate(s => {
        const box = document.querySelector(s + '[data-testid="script-change-actions"]')
        const b = box.getBoundingClientRect()
        const cur = [...document.querySelectorAll(s + '.sp-rev-ins.is-cur')].flatMap(e => [...e.getClientRects()]).filter(r => r.width >= 1)
        const row = cur[0]
        const mid = (row.top + row.bottom) / 2, lh = row.bottom - row.top
        const content = document.querySelector(s + '.cm-content').getBoundingClientRect()
        const range = document.createRange()
        const glyphs = []
        for (const line of document.querySelectorAll(s + '.cm-content .cm-line')) {
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
          for (let t = walker.nextNode(); t; t = walker.nextNode()) for (let i = 0; i < t.length; i++) {
            if (!t.data[i].trim()) continue
            range.setStart(t, i); range.setEnd(t, i + 1)
            const r = range.getBoundingClientRect()
            const rm = (r.top + r.bottom) / 2
            if (r.width >= 1 && Math.abs(rm - mid) < lh * 1.6) glyphs.push({ ch: t.data[i], l: r.left, r: r.right, t: r.top, b: r.bottom, row: Math.round((rm - mid) / lh) })
          }
        }
        const under = glyphs.filter(g => g.r > b.left && g.l < b.right && g.b > b.top && g.t < b.bottom)
        const ast = [...document.querySelectorAll(s + '.sp-rev-ast')].map(e => e.getBoundingClientRect()).filter(r => r.width >= 1 && Math.abs((r.top + r.bottom) / 2 - mid) < lh / 2)
        const astCovered = ast.filter(a => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)
        const rowGlyphs = glyphs.filter(g => g.row === 0)
        const curEnd = Math.max(...cur.filter(r => Math.abs((r.top + r.bottom) / 2 - mid) < lh / 2).map(r => r.right))
        const rowEnd = Math.max(...rowGlyphs.map(g => g.r))
        return { box: { l: b.left, r: b.right, t: b.top, b: b.bottom }, under: under.map(g => g.ch + '@' + g.row), rows: [...new Set(glyphs.map(g => g.row))], ast: ast.length, astCovered: astCovered.length, curEnd, rowEnd, paperRight: content.right, midLine: rowEnd - curEnd > 40 }
      }, SS)
      PL.step(Boolean(hw.saved) && m.midLine && m.rows.includes(0) && (m.rows.includes(-1) || m.rows.includes(1)) && m.under.length === 0 && m.ast === 1 && m.astCovered === 0,
        `${at} pair (${W}): a change mid-line in a full line: no glyph of that row, the row above or below lies under ✕/✓, its asterisk stays visible ${JSON.stringify(m)}`)
      if (W === 780) await PL.shot('w15-script-pair-780-dark')
    }
    // ---- 4. GEM-087: the scene list and the inspector resize with the shared pane frame (panes.js), like Image / Cut.
    {
      const KEYS = { insp: 'filmSuite.script.inspectorWidth', dock: 'filmSuite.script.dockWidth' }
      const INSP = SS + '[data-testid="script-inspector"]', LIST = SS + '.fss2-scenes'
      const HI = SS + '[data-testid="script-split-insp"]', HD = SS + '[data-testid="script-split-scenes"]'
      const box = sel => page.evaluate(q => { const e = document.querySelector(q); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, sel)
      const stored = () => page.evaluate(k => ({ insp: window.__storage[k.insp], dock: window.__storage[k.dock] }), KEYS)
      const widthIs = (sel, w) => until(([q, w]) => { const e = document.querySelector(q); return Boolean(e && Math.round(e.getBoundingClientRect().width) === w && !document.getAnimations().length) }, [sel, w], 3000)
      const drag = async (sel, dx) => {
        const b = await box(sel); if (!b) return
        await page.mouse.move(b.x + b.w / 2, b.y + 200); await page.mouse.down()
        await page.mouse.move(b.x + b.w / 2 + dx / 2, b.y + 200); await page.mouse.move(b.x + b.w / 2 + dx, b.y + 200); await page.mouse.up()
      }
      const PROJECT = await fresh({ tag: 'w15-panes', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } })
      await theme(page, 'dark')
      const h0 = await page.evaluate(([hi, hd]) => [hi, hd].map(q => { const e = document.querySelector(q); return e ? { title: e.title, role: e.getAttribute('role'), min: e.getAttribute('aria-valuemin'), max: e.getAttribute('aria-valuemax') } : null }), [HI, HD])
      const i0 = await box(INSP), d0 = await box(LIST)
      PL.step(Boolean(h0[0] && h0[1]) && h0[0].role === 'separator' && h0[0].title === 'Inspector width · Reset (double-click)' && h0[1].title === 'Scenes width · Reset (double-click)' && h0[0].min === '220' && h0[1].min === '200' && i0 && Math.round(i0.w) === 260 && d0 && Math.round(d0.w) === 240,
        `${at} panes 1600: a drag handle on the inspector and on the scene list, shared limits (handles ${JSON.stringify(h0)}, inspector ${i0 && i0.w}, list ${d0 && d0.w})`)
      await drag(HI, -100); await widthIs(INSP, 360)
      const i1 = await box(INSP), hb = await box(HI), s1 = await stored()
      PL.step(i1 && Math.round(i1.w) === 360 && s1.insp === 360 && hb && Math.abs(hb.x + hb.w / 2 - i1.x) <= 1,
        `${at} panes 1600: dragging the inspector edge 100 px left makes it 360 px, stored, the handle on its edge ${JSON.stringify({ w: i1 && i1.w, s1, handle: hb && hb.x + hb.w / 2, edge: i1 && i1.x })}`)
      await drag(HI, -900)
      await until(q => { const e = document.querySelector(q); return Boolean(e && Number(e.getAttribute('aria-valuenow')) === Number(e.getAttribute('aria-valuemax'))) }, HI, 3000)
      await drag(HD, 900)
      await until(q => { const e = document.querySelector(q); return Boolean(e && Number(e.getAttribute('aria-valuenow')) === Number(e.getAttribute('aria-valuemax'))) }, HD, 3000)
      const lim = await page.evaluate(([i, l, s]) => { const v = document.querySelector(s + '[data-testid="script-view"]').getBoundingClientRect(), a = document.querySelector(i).getBoundingClientRect(), b = document.querySelector(l).getBoundingClientRect(), d = document.querySelector(s + '.fss2-desk').getBoundingClientRect(); const c = document.querySelector(s + '.cm-content'); return { page: v.width, insp: a.width, list: b.width, sheet: d.width, paper: c.getBoundingClientRect().width, paperFits: c.getBoundingClientRect().right <= d.right + 0.5 && c.getBoundingClientRect().left >= d.left - 0.5 } }, [INSP, LIST, SS])
      PL.step(lim.insp <= 520 && lim.insp >= 220 && lim.list <= 480 && lim.list >= 200 && lim.sheet >= 0.4 * lim.page - 1 && lim.paperFits,
        `${at} panes 1600: both stop inside the shared limits and the sheet keeps >= 40 % of the page with the whole paper ${JSON.stringify(lim)}`)
      await page.dblclick(HI); await widthIs(INSP, 260)
      await page.dblclick(HD); await widthIs(LIST, 240)
      const i2 = await box(INSP), d2 = await box(LIST), s2 = await stored()
      PL.step(i2 && Math.round(i2.w) === 260 && d2 && Math.round(d2.w) === 240 && s2.insp == null && s2.dock == null,
        `${at} panes 1600: double-click restores 260 / 240 px and clears the keys ${JSON.stringify({ insp: i2 && i2.w, list: d2 && d2.w, s2 })}`)
      await page.focus(HI); await page.keyboard.press('ArrowLeft'); await widthIs(INSP, 268)
      await page.keyboard.press('Shift+ArrowLeft'); await widthIs(INSP, 300)
      await page.focus(HD); await page.keyboard.press('ArrowRight'); await widthIs(LIST, 248)
      await page.keyboard.press('Shift+ArrowRight'); await widthIs(LIST, 280)
      const i3 = await box(INSP), d3 = await box(LIST), s3 = await stored()
      PL.step(i3 && Math.round(i3.w) === 300 && d3 && Math.round(d3.w) === 280 && s3.insp === 300 && s3.dock === 280,
        `${at} panes 1600: ArrowLeft/Right move 8 px, Shift 32 px (inspector 260 → 268 → 300, list 240 → 248 → 280) ${JSON.stringify({ insp: i3 && i3.w, list: d3 && d3.w, s3 })}`)
      await PL.shot('w15-script-panes-dragged-1600-dark')
      await page.click('[data-testid="frame-page-image"]')
      await until(() => Boolean(document.querySelector('[data-slot="script"][hidden]')), null, 4000)
      await page.click('[data-testid="frame-page-script"]')
      await until(() => Boolean(document.querySelector('[data-slot="script"]:not([hidden])')), null, 4000)
      await widthIs(INSP, 300); await widthIs(LIST, 280)
      const a = await box(INSP), b = await box(LIST)
      PL.step(a && Math.round(a.w) === 300 && b && Math.round(b.w) === 280, `${at} panes 1600: after Image and back the widths stay (inspector ${a && a.w}, list ${b && b.w})`)
      await mount({ tag: 'w15-panes-reload', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, PROJECT, { [KEYS.insp]: s3.insp, [KEYS.dock]: s3.dock })
      await widthIs(INSP, 300); await widthIs(LIST, 280)
      const a2 = await box(INSP), b2 = await box(LIST)
      PL.step(a2 && Math.round(a2.w) === 300 && b2 && Math.round(b2.w) === 280, `${at} panes 1600: after a reload the widths stay (inspector ${a2 && a2.w}, list ${b2 && b2.w})`)
      for (const W of [1024, 840, 496]) {
        await mount({ tag: 'w15-panes-' + W, w: W, h: 790, frame: { w: W, h: 790 } }, PROJECT, { [KEYS.insp]: s3.insp, [KEYS.dock]: s3.dock })
        const hs = await page.evaluate(([hi, hd]) => [hi, hd].map(q => { const e = document.querySelector(q); return Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0) }), [HI, HD])
        const vw = await page.evaluate(s => document.querySelector(s + '[data-testid="script-view"]').getBoundingClientRect().width, SS)
        const ok = W >= 1040 ? hs[0] && hs[1] : W > 900 ? !hs[0] && hs[1] : !hs[0] && !hs[1]
        PL.step(ok, `${at} panes ${W}: ${W > 900 ? 'the inspector is a drawer, no inspector handle; the list keeps its handle' : 'no handle below 900 px'} ${JSON.stringify({ hs, view: vw })}`)
      }
    }
    // ---- 5. GEM-084 (Script part): the Script bar follows DESIGN.md §2 Bar (Image fw-bar; Final Draft 13 toolbar):
    // height --fw-bar-h (36), no framed action button (frames only on value fields / selectors with a chevron), icon
    // buttons square inside the bar, Undo/Redo/Focus as icons with tooltip action + shortcut, Import/Export in one File
    // menu, groups >= 12 px apart, nothing clipped or overlapping 496-1920 px (40 px steps) and at the split width 840.
    {
      const BAR = s => {
        const bar = document.querySelector(s + '[data-testid="script-toolbar"]')
        const b = bar.getBoundingClientRect()
        const vis = e => e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden'
        const btns = [...bar.querySelectorAll('button')].filter(vis).filter(e => !e.closest('[role="menu"]'))
        const framed = btns.filter(e => { const cs = getComputedStyle(e); const w = parseFloat(cs.borderTopWidth); const c = cs.borderTopColor; const field = e.getAttribute('aria-haspopup') && e.querySelector('.fss2-chev, .fw-ic[data-icon="chev"], svg'); return w > 0 && !/rgba\([^)]*,\s*0\)|transparent/.test(c) && !(field && e.classList.contains('fw-btn-field')) })
        const icons = btns.filter(e => e.classList.contains('fw-btn-icon'))
        const iconBad = icons.filter(e => { const r = e.getBoundingClientRect(); return Math.abs(r.width - r.height) > 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5 })
        const words = btns.filter(e => /^(Undo|Redo|Focus|Import…|Export)$/.test(e.textContent.trim())).map(e => e.textContent.trim())
        const tips = ['script-undo', 'script-redo', 'script-focus'].map(id => { const e = bar.querySelector(`[data-testid="${id}"]`); return e && vis(e) ? e.title : null })
        const groups = [...bar.children].filter(e => e.classList.contains('fss2-grp') && vis(e)).map(e => { const r = e.getBoundingClientRect(); return { g: e.dataset.group, l: r.left, r: r.right } }).sort((x, y) => x.l - y.l)
        const gaps = groups.slice(1).map((g, i) => Math.round((g.l - groups[i].r) * 10) / 10)
        const kids = [...bar.querySelectorAll('button, .fss2-page-name, .fss2-title, .fss2-count')].filter(vis).filter(e => !e.closest('[role="menu"]')).map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid || e.className, l: r.left, r: r.right, t: r.top, bt: r.bottom, clip: e.scrollWidth > e.clientWidth + 1 && !e.classList.contains('fss2-title') } })
        const outside = kids.filter(k => k.l < b.left - 0.5 || k.r > b.right + 0.5)
        const overlap = []
        for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) { const a = kids[i], c = kids[j]; if (a.r > c.l + 0.5 && c.r > a.l + 0.5 && a.bt > c.t + 0.5 && c.bt > a.t + 0.5 && !(a.id === 'fss2-page-name' || c.id === 'fss2-page-name')) overlap.push([a.id, c.id]) }
        const clipped = kids.filter(k => k.clip).map(k => k.id)
        const fileBtn = bar.querySelector('[data-testid="script-file"]')
        return { h: Math.round(b.height * 10) / 10, framed: framed.map(e => e.dataset.testid || e.textContent.trim()), iconBad: iconBad.map(e => e.dataset.testid), words, tips, gaps, groups: groups.map(g => g.g), outside: outside.map(k => k.id), overlap, clipped, file: Boolean(fileBtn && vis(fileBtn)), hscroll: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth + 1 }
      }
      const PROJECT = await fresh({ tag: 'w15-bar-1600', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } })
      for (const mode of ['dark', 'light']) {
        for (const W of [1600, 496]) {
          if (!(mode === 'dark' && W === 1600)) await mount({ tag: `w15-bar-${W}-${mode}`, w: W, h: W === 496 ? 790 : 1000, frame: { w: W, h: W === 496 ? 790 : 1000 } }, PROJECT)
          await theme(page, mode); await frames()
          const m = await page.evaluate(BAR, SS)
          // Design change w36-disabled 1 Script (not a weakened check): an off Undo/Redo is aria-disabled, focusable, and names why.
          const tipsOk = W === 496 ? m.tips[0] === 'Undo · Nothing to undo' && m.tips[1] === 'Redo · Nothing to redo' : JSON.stringify(m.tips) === JSON.stringify(['Undo · Nothing to undo', 'Redo · Nothing to redo', 'Focus (Ctrl+Shift+D)'])
          PL.step(m.h === 36 && m.framed.length === 0 && m.iconBad.length === 0 && m.words.length === 0 && tipsOk && m.gaps.every(g => g >= 12) && (W === 496 || m.file) && m.outside.length === 0 && m.overlap.length === 0 && m.clipped.length === 0,
            `${at} bar ${W} ${mode}: 36 px, no framed action, square icons inside, Undo/Redo/Focus as icons with action + shortcut, File menu, groups >= 12 px apart, nothing clipped ${JSON.stringify(m)}`)
          await PL.shot(`w15-script-bar-${W}-${mode}`)
        }
      }
      // The File menu holds Import… and the three exports (the same handlers and test ids inside).
      await mount({ tag: 'w15-bar-file', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      const hasFile = await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="script-file"]')), SS)
      if (hasFile) await page.click(SS + '[data-testid="script-file"]')
      const menu = hasFile ? await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="script-file-menu"]'); return m ? [...m.querySelectorAll('[role^="menuitem"]')].map(e => e.dataset.testid || 'export:' + e.dataset.format) : null }, SS) : null
      PL.step(Boolean(menu) && menu.includes('script-import') && JSON.stringify(menu.filter(x => /^export:/.test(x))) === '["export:pdf","export:fountain","export:fdx"]',
        `${at} bar: one File menu holds Import… and the three exports ${JSON.stringify(menu)}`)
      await page.keyboard.press('Escape')
      // Width sweep 496-1920 in 40 px steps plus the artist's split width 840: nothing clipped, overlapping or scrolling.
      const bad = []
      PL.frame = null
      const widths = []
      for (let W = 496; W <= 1920; W += 40) widths.push(W)
      widths.push(840)
      for (const W of widths) {
        for (const w of [W]) {
          await page.setViewportSize({ width: w, height: 900 })
          await until(x => innerWidth === x, w, 3000)
          await frames()
          const m = await page.evaluate(BAR, SS)
          if (m.h !== 36 || m.framed.length || m.iconBad.length || m.outside.length || m.overlap.length || m.clipped.length || m.hscroll || !m.gaps.every(g => g >= 12)) bad.push({ w, m })
        }
      }
      PL.step(bad.length === 0, `${at} bar sweep 496-1920 (40 px) + 840: nothing clipped, overlapping or framed, groups >= 12 px ${JSON.stringify(bad.slice(0, 3))}`)
    }
  } finally {
    await page.evaluate(() => (window.__w15Drain ? window.__w15Drain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
