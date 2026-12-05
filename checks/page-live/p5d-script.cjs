'use strict'
// Film Suite page-live section P5dScript (lane p5d-scr; run alone with --only P5dScript).
// The Script page Write at EVERY width (charter Script decisions 12, 14, 15, 16), against the REAL script modules
// (checks/lib/script-backend.py) and a script shaped like the artist's (tests/backend/fixtures/script/
// p14-bootsverleih-acts.fountain: a preamble, the act marks COLD OPEN, AKT 1-5, ENDE PILOTFOLGE, 21 numbered headings).
// 1. The sheet: a width sweep 496-1920 px in 40 px steps plus the artist's split tile (856 x 700), dark and light:
//    the editor scroller never scrolls sideways, every line of text lies inside the sheet's text block, >= 2ch paper
//    inside each edge, >= 12 px desk outside it, the font never below 12 px, no grid column over another, no
//    horizontal scroll of the page.
// 2. Locked scene numbers on the sheet (SCR-060): heading 3 carries "3" left (text left - 0.5 in = 5ch) and right
//    (text right + 0.25 in = 1.25ch) where pdf.py prints them (72/549 pt vs 108/540 pt), +-2 px; the Fountain export is
//    byte-identical to the one before the page drew them; an unlocked script shows none.
// 3. The whole script in the strip (SCR-061): at 1600 and at 856 all 21 cells visible without horizontal scroll, the
//    cell widths proportional to the eighths (+-1 px) above the 24 px minimum; at 496 the strip scrolls and the cell of
//    the scene Hermes went to (script_go_to_scene) is in view.
// 4. The inspector (decision 16): head = number + the heading with the same characters as the list row and the page;
//    the length as meta; Summary an unfilled field (transparent, no resize grip) that grows with its text; "In this
//    scene" as chips, characters first, then the place with a glyph labelled "Place"; a character chip puts the caret
//    on its cue; "Lines N"; every line at most two lines, never cut mid-word; the preamble shows "Preamble" + length.
// 5. Acts (decision 14): the author's centered act marks are act rows in the list (COLD OPEN, AKT 1-5 above their
//    first scenes, meta tier, foldable) and act labels above their first strip cell; Hermes' suite state names each
//    scene's act; ENDE PILOTFOLGE is no act.
// 6. Toolbar finish (decisions 5/16): meta = the page count only; "Import…" with the real U+2026; the Focus glyph is
//    the focus-mode text frame (Lucide scan-text), not the old target; every icon 16 px in a 28 px square inside the
//    36 px bar; Undo enabled keeps AA against the bar, disabled sits at the disabled tier (lower than enabled).
// No fixed waits: a width change waits for two animation frames and the end of CSS animations.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const SCRIPT = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleih-acts.fountain'), 'utf8')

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

function P5D_SCRIPT() {
  const base = window.fakeRest
  window.__p5d = { calls: [], pending: new Set(), off: false }
  window.__p5dEmit = async () => { if (window.__p5d.off) return; for (const e of await window.__p5dEvents()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __p5dDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p5dEmit()).catch(() => null).finally(() => window.__p5d.pending.delete(p)); window.__p5d.pending.add(p) }
  window.__p5dDrain = async () => { window.__p5d.off = true; while (window.__p5d.pending.size) await Promise.all([...window.__p5d.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p5d.calls.push({ url, body })
    const out = await window.__p5dCall(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

// The live theme's editor background (p5c-script.cjs hermesTheme): a hair darker than chrome in dark, white in light.
async function hermesTheme(page, mode) {
  await theme(page, mode)
  await page.evaluate(m => {
    let s = document.getElementById('p5d-editor-bg')
    if (!s) { s = document.createElement('style'); s.id = 'p5d-editor-bg'; document.head.appendChild(s) }
    s.textContent = `:root{--ui-bg-editor:${m === 'dark' ? 'color-mix(in srgb,#000 15%,var(--ui-bg-chrome))' : '#ffffff'}}`
  }, mode)
}

/** The sheet's geometry at the current width (runs in the page). */
function SHEET_GEOMETRY(s) {
  const q = sel => document.querySelector(s + sel)
  const shown = e => Boolean(e) && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'
  const sc = q('.cm-scroller'), ct = q('.cm-content'), wr = q('[data-testid="script-view"]'), body = document.getElementById('pane-body')
  if (!sc || !ct || !wr) return null
  const scr = sc.getBoundingClientRect(), c = ct.getBoundingClientRect(), cs = getComputedStyle(ct)
  const font = parseFloat(cs.fontSize), padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight)
  const ch = (ct.clientWidth - padL - padR) / 60
  const textL = c.left + padL, textR = c.right - padR
  // Every rendered line's characters (CodeMirror renders the viewport): their boxes inside the text block and the
  // scroller's visible box.
  const visL = scr.left + sc.clientLeft, visR = scr.left + sc.clientLeft + sc.clientWidth
  const range = document.createRange()
  let lines = 0, worst = null
  for (const line of ct.querySelectorAll('.cm-line')) {
    const lr = line.getBoundingClientRect()
    if (lr.bottom < scr.top || lr.top > scr.bottom) continue
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.data.trim() || (t.parentElement && t.parentElement.closest('.sp-hint,.sp-snum'))) continue
      range.selectNodeContents(t)
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue
        const out = Math.max(textL - r.left, r.right - textR, visL - r.left, r.right - visR)
        if (out > 0.5 && (!worst || out > worst.out)) worst = { out: Math.round(out * 10) / 10, text: t.data.slice(0, 24), l: Math.round(r.left), r: Math.round(r.right) }
      }
    }
    lines++
  }
  const cols = ['.fss2-scenes', '.fss2-desk', '.fss2-insp'].map(sel => q(sel)).filter(shown).map(e => { const r = e.getBoundingClientRect(); return { c: e.className.split(' ')[0], l: r.left, r: r.right } })
  let overlap = 0
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) overlap = Math.max(overlap, Math.min(cols[i].r, cols[j].r) - Math.max(cols[i].l, cols[j].l))
  let numOut = 0
  for (const e of ct.querySelectorAll('.sp-snum')) { const r = e.getBoundingClientRect(); if (r.bottom < scr.top || r.top > scr.bottom) continue; numOut = Math.max(numOut, c.left - r.left, r.right - c.right) }
  return {
    numOut: Math.round(numOut * 10) / 10,
    sw: sc.scrollWidth, cw: sc.clientWidth, font, ch: Math.round(ch * 100) / 100, padL: Math.round(padL * 10) / 10, padR: Math.round(padR * 10) / 10,
    deskL: Math.round((c.left - visL) * 10) / 10, deskR: Math.round((visR - c.right) * 10) / 10, sheet: Math.round(c.width), lines, worst,
    cols: cols.map(x => [x.c, Math.round(x.l), Math.round(x.r)]), overlap: Math.round(overlap * 10) / 10,
    pageScroll: (body ? body.scrollWidth - body.clientWidth : 0) + Math.max(0, wr.scrollWidth - wr.clientWidth),
    inspector: shown(q('.fss2-insp')), list: shown(q('.fss2-scenes'))
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5dScript'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p5d-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  await page.exposeFunction('__p5dCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p5dEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const settled = () => page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 4000 }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async (size, text = SCRIPT) => {
    const PROJECT = { project_id: 'prj_' + 'abcdef0123'[n++].repeat(32), name: 'Rathaus', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: text })
    const real = await realRead()
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P5D_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 220 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .sp-break')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    return real
  }
  /** The pane (Hermes' split tile) at w x h: the frame's #page resized in place; waits for layout. */
  const paneTo = async (w, h) => {
    await page.evaluate(([w, h]) => { const p = document.getElementById('page'); p.style.flex = `0 0 ${w}px`; p.style.width = w + 'px'; p.style.height = h + 'px' }, [w, h])
    await frames(); await settled(); await frames()
  }
  const widths = []
  for (let w = 496; w <= 1920; w += 40) widths.push(w)
  if (widths[widths.length - 1] !== 1920) widths.push(1920)
  try {
    // ---- 1. The sheet at every width (decision 15).
    const real = await open({ tag: 'sweep', w: 1920, h: 790, frame: { w: 1920, h: 790 } })
    // Scene 3 at the top of the viewport (the real script's long action lines and dialogue are on screen).
    for (const mode of ['dark', 'light']) {
      await hermesTheme(page, mode)
      const bad = []
      for (const w of widths) {
        await paneTo(w, 790)
        const g = await page.evaluate(SHEET_GEOMETRY, SS)
        const ok = Boolean(g) && g.sw <= g.cw && g.font >= 12 && !g.worst && g.lines > 0 && g.padL >= 2 * g.ch - 0.5 && g.padR >= 2 * g.ch - 0.5 && g.deskL >= 12 && g.deskR >= 12 && g.overlap <= 0.5 && g.pageScroll <= 0 && g.numOut <= 0.5
        if (!ok) bad.push({ w, ...g })
        PL.step(ok, `${at} sweep ${mode} ${w}: sheet uncut (scroller ${g && g.sw}/${g && g.cw}), text inside the sheet ${JSON.stringify(g && g.worst)}, paper ${g && g.padL}/${g && g.padR} >= 2ch (${g && g.ch}), desk ${g && g.deskL}/${g && g.deskR} >= 12, font ${g && g.font} >= 12, columns ${JSON.stringify(g && g.cols)} overlap ${g && g.overlap}, page scroll ${g && g.pageScroll}, scene numbers outside the sheet by ${g && g.numOut}`)
      }
      if (bad.length) fs.writeFileSync(path.join(process.env.TMPDIR || scr, `p5d-sweep-${mode}.json`), JSON.stringify(bad, null, 1))
    }
    // The artist's window: Hermes' split tile at a 1456 px window, the suite pane 856 x 700.
    await hermesTheme(page, 'dark')
    await paneTo(856, 700)
    const g = await page.evaluate(SHEET_GEOMETRY, SS)
    PL.step(Boolean(g) && g.sw <= g.cw && !g.worst && g.padL >= 2 * g.ch - 0.5 && g.padR >= 2 * g.ch - 0.5 && g.deskL >= 12 && g.deskR >= 12 && g.font >= 12 && g.overlap <= 0.5 && g.pageScroll <= 0, `${at} split 856x700: the sheet whole with paper and desk on both sides ${JSON.stringify(g)}`)
    await PL.shot('p5d-script-split-856-dark')

    // ---- 2. Scene numbers on the sheet.
    const exportFountain = async () => {
      const out = await request(port, 'POST', '/call', { url: '/projects/script/export', body: { format: 'fountain', name: 'p5d-' + Date.now() } })
      const hit = []
      const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (out.body && out.body.file && p.replace(/\\/g, '/').endsWith(out.body.file.split('/').pop())) hit.push(p) } }
      walk(scr)
      return hit.length ? fs.readFileSync(hit[0]) : null
    }
    const numbersAt = async sid => {
      await paneTo(1600, 790)
      await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${sid}"]`)
      await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, sid])
      await frames()
      return page.evaluate(([s, head]) => {
        const ct = document.querySelector(s + '.cm-content'), cs = getComputedStyle(ct), c = ct.getBoundingClientRect()
        const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight), ch = (ct.clientWidth - padL - padR) / 60
        const line = [...ct.querySelectorAll('.cm-line.sp-heading')].find(l => l.textContent.replace(/\d+/g, '').includes(head))
        const nums = [...ct.querySelectorAll('.sp-snum')].length
        if (!line) return { nums, line: false }
        const box = side => { const e = line.querySelector('.sp-snum-' + side); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent, l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10, top: Math.round(r.top), ink: getComputedStyle(e).color } }
        const lr = line.getBoundingClientRect()
        return { nums, line: true, ch, textL: c.left + padL, textR: c.right - padR, top: Math.round(lr.top + parseFloat(getComputedStyle(line).paddingTop)), left: box('l'), right: box('r'), lineText: line.textContent }
      }, [SS, real.state.scenes[sid].text.split('\n')[0].replace(/\s*#[^#]*#\s*$/, '').trim().slice(0, 20)])
    }
    const before = await exportFountain()
    const order = real.state.order.filter(x => typeof x === 'string')
    const s3 = order.find(id => real.derived.numbers[id] === '3')
    const nb = await numbersAt(s3)
    const wantL = nb.textL - 5 * nb.ch, wantR = nb.textR + 1.25 * nb.ch
    PL.step(real.state.numbers_locked === true && nb.line && nb.left && nb.right && nb.left.text === '3' && nb.right.text === '3' && Math.abs(nb.left.l - wantL) <= 2 && Math.abs(nb.right.l - wantR) <= 2 && nb.left.top === nb.top && nb.right.top === nb.top && nb.nums >= 4,
      `${at} 1600: heading 3 shows "3" left at ${nb.left && nb.left.l} (want ${Math.round(wantL)}) and right at ${nb.right && nb.right.l} (want ${Math.round(wantR)}) on its first line ${JSON.stringify(nb)}`)
    const after = await exportFountain()
    PL.step(Boolean(before && after) && Buffer.compare(before, after) === 0, `${at}: the Fountain export is byte-identical with the numbers drawn (${before && before.length} / ${after && after.length} bytes)`)
    await PL.shot('p5d-script-numbers-1600-dark')

    // ---- 3. The whole script in the strip.
    const agent = (action, payload) => page.evaluate(async ([a, p]) => {
      const B = window.__fm.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
      window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
      for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
      return null
    }, [action, payload])
    const strip = () => page.evaluate(s => {
      const st = document.querySelector(s + '[data-testid="script-strip"]'); if (!st) return null
      const sr = st.getBoundingClientRect()
      const cells = [...st.querySelectorAll('[data-testid="script-strip-cell"]')].map(c => { const r = c.getBoundingClientRect(); return { id: c.dataset.scene, e: Number(c.dataset.eighths), w: Math.round(r.width * 100) / 100, vis: r.left >= sr.left - 0.5 && r.right <= sr.right + 0.5, on: c.getAttribute('aria-current') === 'true', tip: c.title } })
      return { sw: st.scrollWidth, cw: st.clientWidth, cells }
    }, SS)
    for (const w of [1600, 856]) {
      await paneTo(w, 790)
      const sp = await strip()
      const big = sp ? sp.cells.filter(c => c.w > 24.5) : []
      const per = big.length ? big.reduce((n, c) => n + c.w, 0) / big.reduce((n, c) => n + Math.max(1, c.e), 0) : 0
      const off = big.map(c => Math.round(Math.abs(c.w - Math.max(1, c.e) * per) * 100) / 100)
      const tight = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => { const l = c.querySelector('.fss2-strip-label'), p = c.querySelector('.fss2-strip-place'); const shown = p && p.getClientRects().length > 0; return { w: Math.round(c.getBoundingClientRect().width), shown, cut: l.scrollWidth > l.clientWidth + 0.5, num: c.querySelector('.fss2-strip-num').textContent } }).filter(x => x.shown && x.cut && x.w <= 52), SS)
      const actGaps = await page.evaluate(s => { const g = [...document.querySelectorAll(s + '[data-testid="script-strip-act"]')].map(e => e.getBoundingClientRect()); return g.slice(1).map((r, i) => Math.round((r.left - g[i].right) * 10) / 10) }, SS)
      PL.step(tight.length === 0 && actGaps.length >= 5 && actGaps.every(x => x >= 12), `${at} ${w}: no strip cell <= 52 px shows a cut place (number only there) ${JSON.stringify(tight.slice(0, 4))}; act groups >= 12 px apart ${JSON.stringify(actGaps)}`)
      PL.step(Boolean(sp) && sp.cells.length === 21 && sp.cells.every(c => c.vis) && sp.sw <= sp.cw && sp.cells.every(c => c.w >= 23.5) && big.length >= 10 && off.every(d => d <= 1),
        `${at} ${w}: all 21 strip cells visible without scrolling (strip ${sp && sp.sw}/${sp && sp.cw}, visible ${sp && sp.cells.filter(c => c.vis).length}), widths proportional to the eighths above 24 px (off by ${JSON.stringify(off)}) ${JSON.stringify(sp && sp.cells.map(c => [c.e, c.w]))}`)
      await PL.shot(`p5d-script-strip-${w}-dark`)
    }
    await paneTo(496, 790)
    const lastScene = order[order.length - 1]
    const went = await agent('script_go_to_scene', { scene: lastScene })
    await until(([s, id]) => { const c = document.querySelector(s + `[data-testid="script-strip-cell"][data-scene="${id}"]`); return Boolean(c && c.getAttribute('aria-current') === 'true') }, [SS, lastScene])
    await frames()
    const sn = await strip()
    const cur = sn && sn.cells.find(c => c.on)
    PL.step(Boolean(went && went.ok) && Boolean(cur && cur.id === lastScene && cur.vis) && sn.sw > sn.cw, `${at} 496: the strip scrolls (${sn && sn.sw}/${sn && sn.cw}) and the cell of the scene Hermes went to is in view ${JSON.stringify({ ack: went && went.ok, cur })}`)
    await paneTo(1600, 790)

    // ---- 4. The inspector at 1600 (scene 3, then the preamble).
    await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${s3}"]`)
    await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, s3])
    await frames()
    const ins = await page.evaluate(([s, id]) => {
      const i = document.querySelector(s + '[data-testid="script-inspector"]')
      const head = i.querySelector('.fss2-insp-t'), meta = i.querySelector('.fw-ins-meta > .fss2-count') /* w16-scr: InspectorHead meta */
      const row = document.querySelector(s + `[data-testid="script-scene"][data-id="${id}"] .fss2-head`)
      const pageLine = [...document.querySelectorAll(s + '.cm-content .cm-line.sp-heading')].map(l => [...l.childNodes].filter(n => !(n.classList && n.classList.contains('sp-snum'))).map(n => n.textContent).join('')).find(t => row && t === row.textContent)
      const sum = i.querySelector('[data-testid="script-summary"]'), sc = sum ? getComputedStyle(sum) : null
      const chips = [...i.querySelectorAll('.fss2-name')].map(li => ({ name: li.dataset.name, kind: li.dataset.kind || '', button: Boolean(li.querySelector('button')), place: Boolean(li.querySelector('[aria-label="Place"] svg')) }))
      // w16-scr: "Lines N" = the Lines section's title and its header value.
      const lsec = i.querySelector('[data-testid="script-insp-lines-head"]'), lh = lsec && lsec.querySelector('.fw-sec-t') && lsec.querySelector('.fw-sec-h .fw-sec-sum') ? { textContent: lsec.querySelector('.fw-sec-t').textContent + ' ' + lsec.querySelector('.fw-sec-h .fw-sec-sum').textContent } : null
      const lines = [...i.querySelectorAll('[data-testid="script-insp-line"] .fss2-line-text')].map(e => { const cs = getComputedStyle(e); return { shown: e.textContent, full: e.dataset.full || e.parentElement.title || '', h: e.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4, clipX: e.scrollWidth > e.clientWidth + 0.5, clipY: e.scrollHeight > e.clientHeight + 0.5 } })
      return { head: head ? head.textContent : '', meta: meta ? meta.textContent : '', row: row ? row.textContent : '', pageLine: pageLine || null, sum: sc ? { bg: sc.backgroundColor, resize: sc.resize, border: sc.borderTopColor } : null, chips, linesHead: lh ? lh.textContent : '', lines }
    }, [SS, s3])
    const want3 = `3 ${ins.row}`
    PL.step(ins.head === want3 && ins.pageLine === ins.row && /^(\d+ )?(\d\/8|\d+) pg$/.test(ins.meta), `${at}: the inspector head is "${ins.head}" (want "${want3}", the list row's and the page's characters: page ${JSON.stringify(ins.pageLine)}), length "${ins.meta}" as meta`)
    PL.step(Boolean(ins.sum) && /rgba\(0, 0, 0, 0\)|transparent/.test(ins.sum.bg) && ins.sum.resize === 'none' && /rgba\(0, 0, 0, 0\)|transparent/.test(ins.sum.border), `${at}: Summary is an unfilled field without a resize grip and without a resting border ${JSON.stringify(ins.sum)}`)
    const longText = Array.from({ length: 8 }, (_, k) => `Zeile ${k + 1}: Marlen wartet vor dem Sitzungssaal.`).join('\n')
    const sumH0 = await page.evaluate(s => document.querySelector(s + '[data-testid="script-summary"]').getBoundingClientRect().height, SS)
    await page.fill(SS + '[data-testid="script-summary"]', longText)
    await frames()
    const sumG = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="script-summary"]'); return { h: t.getBoundingClientRect().height, sh: t.scrollHeight, ch: t.clientHeight } }, SS)
    PL.step(sumG.h >= sumH0 + 48 && sumG.sh <= sumG.ch + 1, `${at}: Summary grows with its text (${Math.round(sumH0)} -> ${Math.round(sumG.h)} px, content ${sumG.sh}/${sumG.ch})`)
    await page.keyboard.press('Escape')
    const speakers3 = real.derived.characters.filter(c => c.scenes.includes(s3)).map(c => c.name)
    const places3 = real.derived.places.filter(p => p.scenes.includes(s3)).map(p => p.name)
    const kinds = ins.chips.map(c => c.kind)
    PL.step(ins.chips.length === speakers3.length + places3.length && ins.chips.every(c => c.button) && JSON.stringify(ins.chips.map(c => c.name)) === JSON.stringify(speakers3.concat(places3)) && kinds.lastIndexOf('character') < kinds.indexOf('place') && ins.chips.filter(c => c.kind === 'place').every(c => c.place) && places3.length === 1,
      `${at}: "In this scene" as chips, characters ${JSON.stringify(speakers3)} first, then the place ${JSON.stringify(places3)} with its glyph labelled Place ${JSON.stringify(ins.chips)}`)
    const nLines = real.derived.lines.filter(l => l.scene === s3).length
    const cutMid = ins.lines.filter(l => { if (l.shown === l.full) return l.clipX || l.clipY; if (!l.shown.endsWith('\u2026')) return true; const pre = l.shown.slice(0, -1); return !l.full.startsWith(pre) || !/^\s/.test(l.full.slice(pre.length)) || l.clipX || l.clipY })
    PL.step(ins.linesHead === `Lines ${nLines}` && ins.lines.length === nLines && ins.lines.every(l => l.h <= 2 * l.lh + 1) && cutMid.length === 0, `${at}: "${ins.linesHead}" (want Lines ${nLines}); every line at most two lines, never cut mid-word ${JSON.stringify(cutMid.slice(0, 2))} ${JSON.stringify(ins.lines.map(l => [Math.round(l.h), l.shown.slice(-14)]))}`)
    await PL.shot('p5d-script-inspector-1600-dark')
    // A character chip puts the caret on that character's first cue in the scene (Hermes reads the element).
    const chipName = speakers3[speakers3.length - 1]
    const chip = await page.$(SS + `.fss2-name[data-name="${chipName}"] button`)
    if (chip) await chip.click()
    const onCue = Boolean(chip) && await until(([s, name]) => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; const sel = getSelection(), node = sel && sel.anchorNode, el = node && (node.nodeType === 3 ? node.parentElement : node), line = el && el.closest && el.closest(s + '.cm-line'); return Boolean(l && l.script && l.script.element === 'character' && line && line.textContent.trim().toUpperCase().startsWith(name)) }, [SS, chipName], 3000)
    PL.step(onCue, `${at}: the chip ${chipName} puts the caret on its cue (Hermes reads element character)`)
    // The preamble.
    const pre = order[0]
    await page.click(SS + `[data-testid="script-scene"][data-id="${pre}"]`)
    await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, pre])
    const ip = await page.evaluate(s => { const p = document.querySelector(s + '[data-testid="script-inspector"] [role="tabpanel"]'); const h = p.querySelector('.fss2-insp-t'); return { head: h ? h.textContent : '', text: p.textContent } }, SS)
    PL.step(ip.head === 'Preamble' && /^Preamble(\d+(?: \d\/8)?|\d\/8) pg$/.test(ip.text), `${at}: the preamble's inspector shows "Preamble" and its length ${JSON.stringify(ip)}`)

    // ---- 5. Acts in the list and the strip, and for Hermes.
    const wantActs = [['COLD OPEN', '1'], ['AKT 1', '2'], ['AKT 2', '6'], ['AKT 3', '9'], ['AKT 4', '12'], ['AKT 5', '15']]
    const acts = await page.evaluate(s => {
      const out = []
      const items = [...document.querySelectorAll(s + '[data-testid="script-scenes"] > li')]
      items.forEach((li, k) => { if (li.dataset.testid !== 'script-act') return; const next = items.slice(k + 1).find(x => x.querySelector('[data-testid="script-scene"]:not([data-preamble])')); const b = li.querySelector('button'); out.push({ title: li.textContent.trim(), first: next ? next.querySelector('.fss2-num').textContent : '', fs: parseFloat(getComputedStyle(li).fontSize), expanded: b ? b.getAttribute('aria-expanded') : null }) })
      const strip = [...document.querySelectorAll(s + '[data-testid="script-strip-act"]')].map(g => ({ label: g.querySelector('.fss2-strip-actl').textContent.trim(), first: (g.querySelector('.fss2-strip-num') || {}).textContent || '' }))
      return { out, strip }
    }, SS)
    PL.step(JSON.stringify(acts.out.map(a => [a.title, a.first])) === JSON.stringify(wantActs) && acts.out.every(a => a.fs === 11 && a.expanded === 'true'), `${at}: the list shows the act rows COLD OPEN, AKT 1-5 above their first scenes in the meta tier (11 px), foldable ${JSON.stringify(acts.out)}`)
    PL.step(JSON.stringify(acts.strip.map(a => [a.label, a.first])) === JSON.stringify(wantActs), `${at}: the strip labels each act above its first cell ${JSON.stringify(acts.strip)}`)
    // Fold AKT 2 (scenes 6-8): its rows leave the list, the act row stays; unfold brings them back.
    const rowsIn = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-scene"]:not([data-preamble])')].map(b => b.querySelector('.fss2-num').textContent), SS)
    const all = await rowsIn()
    await page.evaluate(s => { const b = [...document.querySelectorAll(s + '[data-testid="script-act"] button')].find(x => x.textContent.trim() === 'AKT 2'); if (b) b.click() }, SS)
    await until(s => { const b = [...document.querySelectorAll(s + '[data-testid="script-act"] button')].find(x => x.textContent.trim() === 'AKT 2'); return b && b.getAttribute('aria-expanded') === 'false' }, SS, 3000)
    const foldedRows = await rowsIn()
    await page.evaluate(s => { const b = [...document.querySelectorAll(s + '[data-testid="script-act"] button')].find(x => x.textContent.trim() === 'AKT 2'); if (b) b.click() }, SS)
    await until(s => { const b = [...document.querySelectorAll(s + '[data-testid="script-act"] button')].find(x => x.textContent.trim() === 'AKT 2'); return b && b.getAttribute('aria-expanded') === 'true' }, SS, 3000)
    const back = await rowsIn()
    PL.step(all.length === 21 && JSON.stringify(foldedRows) === JSON.stringify(all.filter(x => !['6', '7', '8'].includes(x))) && JSON.stringify(back) === JSON.stringify(all), `${at}: AKT 2 folds its scenes 6-8 out of the list and back (${all.length} -> ${foldedRows.length} -> ${back.length})`)
    const bs = await page.evaluate(() => { const b = window.__fm.bridge.states; return b[b.length - 1].script.scenes })
    const actFor = num => (bs.find(x => x.number === num) || {}).act
    PL.step(bs.length === 21 && actFor('1') === 'COLD OPEN' && actFor('2') === 'AKT 1' && actFor('5') === 'AKT 1' && actFor('6') === 'AKT 2' && actFor('15') === 'AKT 5' && actFor('21') === 'AKT 5' && !bs.some(x => /ENDE/.test(x.act || '')), `${at}: Hermes' suite state names each scene's act ${JSON.stringify(bs.map(x => [x.number, x.act]))}`)
    await PL.shot('p5d-script-acts-1600-dark')

    // ---- 6. Toolbar finish (1600, dark and light).
    for (const mode of ['dark', 'light']) {
      await hermesTheme(page, mode); await settled()
      // w15-scr (GEM-084): Import… sits in the bar's File menu: open it to read the label, close it after.
      await page.click(SS + '[data-testid="script-file"]')
      await page.waitForSelector(SS + '[data-testid="script-file-menu"] [data-testid="script-import"]', { timeout: 4000 })
      const tb = await page.evaluate(s => {
        const top = document.querySelector(s + '[data-testid="script-toolbar"]'), tr = top.getBoundingClientRect()
        const parse = c => { let m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] } m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c); return m ? [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : Number(m[4])] : [0, 0, 0, 0] }
        const bgOf = e => { const stack = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] >= 1) break } let out = [255, 255, 255]; for (const c of stack.reverse()) out = [0, 1, 2].map(i => c[i] * c[3] + out[i] * (1 - c[3])); return out }
        const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
        const contrast = b => { const cs = getComputedStyle(b), fg = parse(cs.color), bg = bgOf(b), a = fg[3] * parseFloat(cs.opacity); const ink = [0, 1, 2].map(i => fg[i] * a + bg[i] * (1 - a)); const L1 = lum(ink), L2 = lum(bg); return Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100 }
        const icons = [...top.querySelectorAll('button.fw-btn-icon')].filter(b => b.getClientRects().length && getComputedStyle(b).display !== 'none').map(b => { const r = b.getBoundingClientRect(), v = b.querySelector('svg').getBoundingClientRect(); return { id: b.dataset.testid, w: r.width, h: r.height, sw: v.width, sh: v.height, inBar: r.top >= tr.top && r.bottom <= tr.bottom } })
        const imp = top.querySelector('[data-testid="script-import"]')
        const focus = top.querySelector('[data-testid="script-focus"] svg')
        const undo = top.querySelector('[data-testid="script-undo"]')
        return { meta: ((top.querySelector('[data-testid="script-summary-line"]') || {}).textContent || ''), imp: imp ? [...imp.textContent].map(c => c.codePointAt(0).toString(16)).slice(-1)[0] : '', focus: focus ? focus.innerHTML : '', icons, undo: { disabled: undo.getAttribute('aria-disabled') === 'true' && !undo.disabled && undo.tabIndex >= 0, c: contrast(undo) } /* Design change w36-disabled 1 Script (not a weakened check): off Undo is aria-disabled and focusable */ }
      }, SS)
      await page.click(SS + '[data-testid="script-file"]')
      await page.waitForSelector(SS + '[data-testid="script-file-menu"]', { state: 'detached', timeout: 4000 })
      // Design change w35-ui GEM-214 (not a weakened check): the bar carries no page count (maintainer review).
      PL.step(tb.meta === '', `${at} ${mode}: the bar names no page count "${tb.meta}"`)
      PL.step(tb.imp === '2026' && /M7 8h8/.test(tb.focus) && !/r="3"/.test(tb.focus), `${at} ${mode}: "Import…" ends in U+${tb.imp}; Focus is the focus-mode text frame (scan-text) ${JSON.stringify(tb.focus.slice(0, 60))}`)
      PL.step(tb.icons.length >= 3 && tb.icons.every(i => Math.abs(i.w - 28) < 0.5 && Math.abs(i.h - 28) < 0.5 && Math.abs(i.sw - 16) < 0.5 && Math.abs(i.sh - 16) < 0.5 && i.inBar), `${at} ${mode}: every toolbar icon 16 px in a 28 px square inside the bar ${JSON.stringify(tb.icons)}`)
      const off = tb.undo
      // Enabled: a typed character makes Undo live.
      await page.click(SS + '.cm-content .cm-line[data-el="action"]'); await page.keyboard.press('End'); await page.keyboard.type('x')
      // Design change w36-disabled 1 Script (not a weakened check): an off Undo/Redo is aria-disabled, focusable, and names why.
      await until(s => document.querySelector(s + '[data-testid="script-undo"]').getAttribute('aria-disabled') !== 'true', SS, 3000)
      const onC = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="script-undo"]'); const cs = getComputedStyle(b); return { disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', color: cs.color, opacity: cs.opacity } }, SS)
      const tb2 = await page.evaluate(([s, fn]) => (new Function('return ' + fn))()(s), [SS, `(${(s => { const b = document.querySelector(s + '[data-testid="script-undo"]'); const parse = c => { let m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] } m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c); return m ? [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : Number(m[4])] : [0, 0, 0, 0] }; const stack = []; for (let n = b; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] >= 1) break } let bg = [255, 255, 255]; for (const c of stack.reverse()) bg = [0, 1, 2].map(i => c[i] * c[3] + bg[i] * (1 - c[3])); const cs = getComputedStyle(b), fg = parse(cs.color), a = fg[3] * parseFloat(cs.opacity); const ink = [0, 1, 2].map(i => fg[i] * a + bg[i] * (1 - a)); const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }; const L1 = lum(ink), L2 = lum(bg); return Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100 }).toString()})`])
      PL.step(off.disabled && !onC.disabled && tb2 >= 4.5 && off.c < tb2, `${at} ${mode}: Undo enabled contrast ${tb2} >= 4.5 (AA), disabled ${off.c} at the lower disabled tier`)
      await page.keyboard.press('Control+z')
      await until(s => document.querySelector(s + '[data-testid="script-undo"]').getAttribute('aria-disabled') === 'true', SS, 3000)
      await PL.shot(`p5d-script-bar-1600-${mode}`)
    }
    await hermesTheme(page, 'dark')
    // Unlocked: the same script without its #n# numbers draws none.
    await open({ tag: 'unlocked', w: 1600, h: 790, frame: { w: 1600, h: 790 } }, SCRIPT.replace(/\s*#\d+[A-Z]?#/g, ''))
    const un = await page.evaluate(s => document.querySelectorAll(s + '.cm-content .sp-snum').length, SS)
    const unReal = await realRead()
    PL.step(unReal.state.numbers_locked === false && un === 0, `${at}: an unlocked script draws no scene numbers (locked ${unReal.state.numbers_locked}, ${un} drawn)`)
    const errs = PL.errors.filter(e => /script|codemirror|cm-|shot|strip/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__p5dDrain ? window.__p5dDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
