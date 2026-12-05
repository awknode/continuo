'use strict'
// Continuo page-live section P5eFrame (lane p5e-frm; run alone with --only P5eFrame).
// Item 1 (SCR-070, script decision 17): act labels in the strip never shorten to two letters. On a script shaped like
// the artist's (tests/backend/fixtures/script/p14-bootsverleih-acts.fountain: COLD OPEN with one cell, AKT 1-5) against the
// REAL script modules (checks/lib/script-backend.py), at the artist's split width (840) and at 1600 dark + light,
// the COLD OPEN label reads "COLD OPEN" uncut (scrollWidth <= clientWidth), no two act labels overlap, and every label
// lies inside the strip; two narrow acts with long names: the one that runs into the next yields (ellipsis) and keeps
// its full name as tooltip.
// Conditions only (DOM attributes, published state, recorded requests), never fixed waits.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, audit, noHScroll, setSize, theme } = require('../lib/frame-measure.cjs')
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

// The page's script calls go to the real script modules; every change emits script.changed like the backend.
function P5E_SCRIPT() {
  const base = window.fakeRest
  window.__p5e = { calls: [], pending: new Set(), off: false }
  window.__p5eEmit = async () => { if (window.__p5e.off) return; for (const e of await window.__p5eEvents()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __p5eDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p5eEmit()).catch(() => null).finally(() => window.__p5e.pending.delete(p)); window.__p5e.pending.add(p) }
  window.__p5eDrain = async () => { window.__p5e.off = true; while (window.__p5e.pending.size) await Promise.all([...window.__p5e.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p5e.calls.push({ url, body })
    const out = await window.__p5eCall(url, body)
    // Reads push no events: the script read, the revisions and the review read (w14: no baselines/clear/undo).
    const reads = url === '/projects/script/read' || url === '/projects/script/revisions' || (url === '/projects/script/review' && !(body.baselines || body.clear || body.undo))
    if (!reads) later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

/** Every act label of the strip: text, box, cut or not, inside the strip (runs in the page). */
function ACT_LABELS(s) {
  const st = document.querySelector(s + '[data-testid="script-strip"]')
  if (!st) return null
  const sr = st.getBoundingClientRect()
  const labels = [...st.querySelectorAll('[data-testid="script-strip-act"] .fss2-strip-actl')].map(l => {
    const r = l.getBoundingClientRect(), cs = getComputedStyle(l)
    // Owner: cut = the drawn text is wider than its box, measured fractionally (scrollWidth/clientWidth round to whole
    // pixels and called a 28.3 px name in a 28 px box uncut while the app drew "AKT…").
    const tr = document.createRange(); tr.selectNodeContents(l); const tw = tr.getBoundingClientRect().width
    return { text: l.textContent, title: l.title, l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10, sw: Math.round(tw * 100) / 100, cw: Math.round(r.width * 100) / 100, cut: tw > r.width + 0.01, ellipsis: cs.textOverflow, inside: r.left >= sr.left - 0.5 && r.right <= sr.right - parseFloat(getComputedStyle(st).paddingRight) + 0.5 }
  })
  let overlap = 0
  for (let i = 1; i < labels.length; i++) if (labels[i].text.trim() && labels[i - 1].text.trim()) overlap = Math.max(overlap, labels[i - 1].r - labels[i].l)
  return { labels, overlap: Math.round(overlap * 10) / 10, sw: st.scrollWidth, cw: st.clientWidth }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5eFrame'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p5e-frame-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__p5eCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p5eEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const settled = () => page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 4000 }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async (size, text = SCRIPT) => {
    const PROJECT = { project_id: 'prj_' + '0123456789'[n++].repeat(32), name: 'Rathaus', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: text })
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P5E_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 320 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .sp-break')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    return PROJECT
  }
  const paneTo = async (w, h) => {
    await page.evaluate(([w, h]) => { const p = document.getElementById('page'); p.style.flex = `0 0 ${w}px`; p.style.width = w + 'px'; p.style.height = h + 'px' }, [w, h])
    await frames(); await settled(); await frames()
  }
  PL.p5e = { open, paneTo, until, settled, frames, port, request, SS }
  try {
    // ---- item 1: act labels (SCR-070, script decision 17).
    await open({ tag: 'acts', w: 1600, h: 790, frame: { w: 1600, h: 790 } })
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      for (const w of [840, 1600]) {
        await paneTo(w, 790)
        const a = await page.evaluate(ACT_LABELS, SS)
        const cold = a && a.labels.find(l => l.text.trim().startsWith('CO'))
        PL.step(Boolean(cold) && cold.text === 'COLD OPEN' && !cold.cut && cold.inside, `${at} ${mode} ${w}: the COLD OPEN label is written in full (scroll ${cold && cold.sw} <= client ${cold && cold.cw}) inside the strip ${JSON.stringify(cold)}`)
        PL.step(Boolean(a) && a.labels.length >= 6 && a.overlap <= 0 && a.labels.every(l => l.inside) && a.labels.filter(l => l.text.trim()).every(l => !l.cut || l.title === l.text), `${at} ${mode} ${w}: no two act labels overlap (${a && a.overlap}), each inside the strip, a cut one keeps its name as tooltip ${JSON.stringify(a && a.labels.map(l => [l.text, l.l, l.r, l.cut]))}`)
        if (mode === 'dark') await PL.shot(`p5e-acts-${w}-dark`)
      }
    }
    // Owner: a font with fractional advance widths (the real app's) must not cut a name either: widen every label by a
    // fraction of a pixel, re-lay out, and every act name still reads in full.
    // Several spacings, so the names' widths land on fractions below and above .5 px (whole-pixel rounding fails one).
    for (const sp of [0.1, 0.13, 0.17]) {
      await page.evaluate(v => { let st = document.getElementById('p5e-frac'); if (!st) { st = document.createElement('style'); st.id = 'p5e-frac'; document.head.appendChild(st) } st.textContent = `.fss2-strip-actl{letter-spacing:${v}px}` }, sp)
      for (const w of [1600, 840]) {
        await paneTo(w + 1, 790); await paneTo(w, 790)
        const f = await page.evaluate(ACT_LABELS, SS)
        PL.step(Boolean(f) && f.labels.length >= 6 && f.labels.filter(l => l.text.trim()).every(l => !l.cut) && f.overlap <= 0, `${at} ${w} spacing ${sp}: with fractional glyph widths every act name is drawn in full, none ends in an ellipsis ${JSON.stringify(f && f.labels.map(l => [l.text, l.sw, l.cw, l.cut]))}`)
      }
    }
    await page.evaluate(() => { const st = document.getElementById('p5e-frac'); if (st) st.remove() })
    // Two narrow acts with long names: the first runs into the second, so it yields with an ellipsis + tooltip.
    // COLD OPEN (one cell) then TEASER with one tiny scene: COLD OPEN cannot run over without meeting TEASER, so the
    // shorter name (TEASER) yields; COLD OPEN stays whole.
    const crowd = SCRIPT.replace('> AKT 1 <', '> TEASER <\n\nEXT. HOF - TAG\n\nKurz.\n\n> AKT 1 <')
    await open({ tag: 'crowd', w: 1600, h: 790, frame: { w: 1600, h: 790 } }, crowd)
    await theme(page, 'dark')
    await paneTo(840, 790)
    const c = await page.evaluate(ACT_LABELS, SS)
    const cold2 = c && c.labels.find(l => l.text === 'COLD OPEN'), teaser = c && c.labels.find(l => l.text === 'TEASER')
    PL.step(Boolean(c) && c.overlap <= 0 && Boolean(cold2) && !cold2.cut && Boolean(teaser) && teaser.cut && teaser.ellipsis === 'ellipsis' && teaser.title === 'TEASER', `${at} 840: COLD OPEN and a one-cell TEASER collide: COLD OPEN stays whole, TEASER (shorter) ends in an ellipsis with its name as tooltip, no overlap (${c && c.overlap}) ${JSON.stringify([cold2, teaser])}`)

    // ---- item 2: Lock scene numbers by hand (SCR-069/060, script decision 17): View > Lock scene numbers calls the
    // route Hermes' continuo_script_numbers calls; the sheet then draws each heading's number left and right (pdf.py
    // columns, the p5d-scr measure); Hermes reads numbers_locked from the published script state; unlocking asks once.
    const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
    await open({ tag: 'lock', w: 1600, h: 790, frame: { w: 1600, h: 790 } }, SCRIPT.replace(/\s*#\d+[A-Z]?#/g, ''))
    await theme(page, 'dark')
    await paneTo(1600, 790)
    const published = () => page.evaluate(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script ? l.script.numbers_locked : undefined })
    const drawn = () => page.evaluate(s => document.querySelectorAll(s + '.cm-content .sp-snum').length, SS)
    const r0 = await realRead()
    PL.step(r0.state.numbers_locked === false && (await drawn()) === 0 && (await published()) === false, `${at}: unlocked: no numbers on the sheet, Hermes reads numbers_locked false (stored ${r0.state.numbers_locked}, published ${await published()})`)
    await page.click(SS + '[data-testid="script-view-menu-button"]')
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]')), SS, 3000)
    const item = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]'); return b ? { role: b.getAttribute('role'), checked: b.getAttribute('aria-checked'), text: b.textContent, h: Math.round(b.getBoundingClientRect().height) } : null }, SS)
    PL.step(Boolean(item) && item.role === 'menuitemcheckbox' && item.checked === 'false' && item.text === 'Lock scene numbers' && item.h >= 24, `${at}: View holds "Lock scene numbers" as an unchecked menuitemcheckbox ${JSON.stringify(item)}`)
    await PL.shot('p5e-view-lock-1600-dark')
    await page.click(SS + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]')
    const lockedOk = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && l.script.numbers_locked === true) }, null, 8000)
    await until(s => document.querySelectorAll(s + '.cm-content .sp-snum').length >= 4, SS, 6000)
    const r1 = await realRead()
    const call = await page.evaluate(() => window.__p5e.calls.filter(c => c.url === '/projects/script/numbers').map(c => ({ locked: c.body.locked, by: c.body.by })))
    PL.step(lockedOk && r1.state.numbers_locked === true && JSON.stringify(call) === JSON.stringify([{ locked: true, by: 'artist' }]), `${at}: the hand lock calls POST /projects/script/numbers {locked:true} (Hermes' route) and Hermes reads numbers_locked true (stored ${r1.state.numbers_locked}, published ${await published()}) ${JSON.stringify(call)}`)
    const order = r1.state.order.filter(x => typeof x === 'string')
    const s3 = order.find(id => r1.derived.numbers[id] === '3')
    await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${s3}"]`)
    await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, s3])
    await frames()
    const nb = await page.evaluate(([s, head]) => {
      const ct = document.querySelector(s + '.cm-content'), cs = getComputedStyle(ct), c = ct.getBoundingClientRect()
      const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight), ch = (ct.clientWidth - padL - padR) / 60
      const line = [...ct.querySelectorAll('.cm-line.sp-heading')].find(l => l.textContent.replace(/\d+/g, '').includes(head))
      if (!line) return { line: false }
      const box = side => { const e = line.querySelector('.sp-snum-' + side); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent, l: Math.round(r.left * 10) / 10, top: Math.round(r.top) } }
      const lr = line.getBoundingClientRect()
      return { line: true, ch, textL: c.left + padL, textR: c.right - padR, top: Math.round(lr.top + parseFloat(getComputedStyle(line).paddingTop)), left: box('l'), right: box('r') }
    }, [SS, r1.state.scenes[s3].text.split('\n')[0].trim().slice(0, 20)])
    const wantL = nb.textL - 5 * nb.ch, wantR = nb.textR + 1.25 * nb.ch
    PL.step(nb.line && Boolean(nb.left && nb.right) && nb.left.text === '3' && nb.right.text === '3' && Math.abs(nb.left.l - wantL) <= 2 && Math.abs(nb.right.l - wantR) <= 2 && nb.left.top === nb.top && nb.right.top === nb.top, `${at} 1600: after the hand lock heading 3 shows "3" left at ${nb.left && nb.left.l} (want ${Math.round(wantL)}) and right at ${nb.right && nb.right.l} (want ${Math.round(wantR)}) ${JSON.stringify(nb)}`)
    await PL.shot('p5e-numbers-locked-1600-dark')
    // Unlocking asks once; Cancel keeps the lock, Unlock clears it.
    await page.click(SS + '[data-testid="script-view-menu-button"]')
    await until(s => (document.querySelector(s + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]') || {}).getAttribute?.('aria-checked') === 'true', SS, 3000)
    await page.click(SS + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]')
    const asked = await until(s => Boolean(document.querySelector(s + '[data-testid="script-unlock-ask"]')), SS, 3000)
    await PL.shot('p5e-unlock-ask-1600-dark')
    await page.click(SS + '[data-testid="script-unlock-cancel"]')
    const kept = (await realRead()).state.numbers_locked
    await page.click(SS + '[data-testid="script-view-menu-button"]')
    await page.click(SS + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]')
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-unlock-ask"]')), SS, 3000)
    await page.click(SS + '[data-testid="script-unlock-confirm"]')
    const unOk = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && l.script.numbers_locked === false) }, null, 8000)
    await until(s => document.querySelectorAll(s + '.cm-content .sp-snum').length === 0, SS, 6000)
    PL.step(asked && kept === true && unOk && (await realRead()).state.numbers_locked === false && (await drawn()) === 0, `${at}: unlocking asks once (asked ${asked}; Cancel kept ${kept}); Unlock clears the numbers (published ${await published()}, drawn ${await drawn()})`)
    // The reverse: Hermes locks through its verb (by: hermes); the page checks the item and draws the numbers.
    await page.evaluate(async () => { const r = await window.__p5eCall('/projects/script/read', { view: 'structured' }); await window.__p5eCall('/projects/script/numbers', { project_ref: { project_id: 'x' }, expected_revision: r.body.revision, by: 'hermes', locked: true }); await window.__p5eEmit() })
    const herm = await until(s => document.querySelectorAll(s + '.cm-content .sp-snum').length >= 4, SS, 8000)
    await page.click(SS + '[data-testid="script-view-menu-button"]')
    const chk = await until(s => (document.querySelector(s + '[data-testid="script-view-menu"] [data-testid="script-lock-numbers"]') || {}).getAttribute?.('aria-checked') === 'true', SS, 3000)
    PL.step(herm && chk, `${at}: Hermes' lock (by hermes) shows on the page: numbers drawn ${herm}, View item checked ${chk}`)
    await page.keyboard.press('Escape')
    const errs = PL.errors.filter(e => /script|codemirror|cm-|strip/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors (Script) ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__p5eDrain ? window.__p5eDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
  // GEM-091 (W-15 integration): projectSurfaces ends at the 496 frame; reset it, or the next section (Media3) renders
  // its library inside a 496 frame (narrow: a Bin select instead of the bin rows) and R-09 reads no bins.
  try { await projectSurfaces(PL, at) } finally { await setSize(PL, SIZES[0]) }
}

// ---- items 3-5: the project menu, Project settings, Start tiles (frame decision 10, project decision 9).
// The fake answers like the backend: GET /projects/recent (list_recent + cover + item_count), POST /projects/state
// with the folders (settings_1.py wrapper), PUT /projects/settings/output (artist only).
const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
const RECENT_COVER = 'D:/Footage/Harbour/stills/quay-0412.png'
const RECENT = [{ ...PROJECT, available: true, item_count: 24, cover: { path: 'D:/Footage/Harbour/stills/quay-0412.png', kind: 'image', root: 'D:/Footage/Harbour' } }, ...['Pier', 'Gulls', 'Ferry', 'Night bus', 'Lantern', 'Harbour B'].map((n, i) => ({ project_id: 'prj_' + String(i + 1).repeat(32), name: n, revision: 1, available: true, item_count: [1, 0, 7, 12, 3, 5][i] }))]
const PDIR = 'C:/Users/artist/Videos/Continuo/Harbour film'
// A 16 x 9 two-tone picture (the cover the fake /media/thumb answers).
const COVER_PNG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#2c4a63"/><rect y="56" width="160" height="34" fill="#8a6d3b"/></svg>').toString('base64')
function P5E_PROJECT_FAKE() {
  const base = window.fakeRest
  const S = window.__p5eP = { puts: [], picks: [], revealed: [], renames: [], output: null, recent: window.__p5eRecent, dir: window.__p5eDir, outDir: window.__p5eOut }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/projects/recent') { S.recentReads = (S.recentReads || 0) + 1; return { projects: JSON.parse(JSON.stringify(S.recent)) } }
    // /media/thumb as data_url for a cover inside its approved folder (the route refuses any other path with 403).
    if (url === '/media/thumb' && body.format === 'data_url') {
      S.thumbs = (S.thumbs || []).concat([{ path: body.path, roots: body.approved_roots, project: body.project_ref && body.project_ref.project_id }])
      const hit = (S.recent || []).find(p => p.cover && p.cover.path === body.path && (body.approved_roots || []).includes(p.cover.root))
      if (!hit) { const e = new Error('403'); e.statusCode = 403; throw e }
      return { data_url: window.__p5eCoverPng }
    }
    if (url === '/projects/state' && (opts.method || 'GET') === 'POST') {
      const out = await base(url, opts).catch(() => ({}))
      return { ...(out || {}), revision: (out && out.revision) || 1, state: (out && out.state) || {}, output_folder: S.output || S.outDir || S.dir + '/output', output_folder_default: !S.output && !S.outDir, project_folder: S.dir, approved_roots: ['D:/Footage/Harbour', 'D:/Stills'] }
    }
    if (url === '/projects/settings/output') {
      S.puts.push(JSON.parse(JSON.stringify(body)))
      if (body.output_folder !== null && !/^D:\/Renders/.test(String(body.output_folder))) return { ok: false, reason_code: 'folder_missing', message: 'That folder does not exist.' }
      S.output = body.output_folder
      return { ok: true, reason_code: null, message: null, output_folder: S.output || S.dir + '/output', output_folder_default: !S.output }
    }
    return base(url, opts)
  }
}
const CHIP = '[data-testid="frame-bar"] [data-testid="film-suite-project"]', MENU = '[data-testid="project-menu"]', SHEET = '[data-testid="project-settings"]'

async function projectSurfaces(PL, at) {
  const page = PL.page
  const views = scriptViews(PROJECT.name)
  const bootP = async (size, extra = {}) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, `window.__p5eCoverPng = ${JSON.stringify(COVER_PNG)};`, `window.__p5eRecent = ${JSON.stringify(extra.recent || RECENT)}; window.__p5eDir = ${JSON.stringify(extra.dir || PDIR)}; window.__p5eOut = ${JSON.stringify(extra.out || null)};`, P5E_PROJECT_FAKE] })
    await page.evaluate(() => { const S = window.__p5eP; Object.assign(window.hermesDesktop, { selectPaths: async opts => { S.picks.push(opts); return ['D:/Renders/Harbour'] }, revealPath: p => { S.revealed.push(p) } }) })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 81 }), PROJECT)
    await page.waitForFunction(([c, n]) => { const b = document.querySelector(c); return b && b.getAttribute('aria-label') === `Project: ${n} · Change project` && !b.disabled }, [CHIP, PROJECT.name], { timeout: 8000 }).catch(() => {})
  }
  const openMenu = async () => { await page.click(CHIP); await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 }).catch(() => {}) }
  // ---- item 3: the project menu carries a check mark and counts (FRM-038).
  for (const size of [SIZES[0], { tag: 'split840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }, SIZES[SIZES.length - 1]]) {
    await bootP(size)
    await openMenu()
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const M = await page.evaluate(m => {
        const n = document.querySelector(m); if (!n) return null
        const rows = [...n.querySelectorAll('[role^="menuitem"]')].map(i => { const ck = i.querySelector('.fpm-ck'), t = i.querySelector('.fpm-t'), c = i.querySelector('.fpm-m'), b = i.getBoundingClientRect(); return { role: i.getAttribute('role'), checked: i.getAttribute('aria-checked'), t: t ? t.textContent : i.textContent, count: c ? c.textContent : null, ck: Boolean(ck && ck.querySelector('svg')), ckL: ck ? Math.round(ck.getBoundingClientRect().left) : null, tL: t ? Math.round(t.getBoundingClientRect().left) : null, countR: c ? Math.round(c.getBoundingClientRect().right) : null, rowR: Math.round(b.right), bg: getComputedStyle(i).backgroundColor, countC: c ? getComputedStyle(c).color : null, tC: t ? getComputedStyle(t).color : null, cut: t ? t.scrollWidth > t.clientWidth : false } })
        return { rows }
      }, MENU)
      const recent = M ? M.rows.filter(r => r.role === 'menuitemradio') : []
      const cur = recent.find(r => r.checked === 'true')
      PL.step(recent.length === 5 && Boolean(cur) && cur.t === PROJECT.name && cur.ck && recent.filter(r => r.ck).length === 1 && recent.every(r => r.checked === (r === cur ? 'true' : 'false')), `${at} ${size.tag} ${mode}: the open project carries the check glyph (menuitemradio aria-checked), the other four recent none ${JSON.stringify(recent.map(r => [r.t, r.checked, r.ck]))}`)
      PL.step(JSON.stringify(recent.map(r => r.count)) === JSON.stringify(['24 items', '1 item', '0 items', '7 items', '12 items']) && recent.every(r => r.countC !== r.tC && r.countR >= r.rowR - 12) && cur.bg === recent[1].bg, `${at} ${size.tag} ${mode}: each recent row shows its item count as secondary text at the right edge; the open row has no fill of its own (bg ${cur && cur.bg} = neighbour ${recent[1] && recent[1].bg}) ${JSON.stringify(recent.map(r => [r.count, r.countC, r.countR, r.rowR]))}`)
      const all = M ? M.rows : []
      PL.step(all.length === 9 && new Set(all.map(r => r.tL)).size === 1 && all.every(r => !r.cut), `${at} ${size.tag} ${mode}: every row's label starts at one x (check column kept empty), none cut ${JSON.stringify(all.map(r => [r.t, r.tL]))}`)
      await PL.shot(`p5e-menu-${size.tag}-${mode}`)
    }
    // Keyboard as before: ArrowDown walks the rows, Esc returns focus to the chip.
    await page.keyboard.press('ArrowDown')
    const second = await page.evaluate(() => (document.activeElement && document.activeElement.querySelector('.fpm-t') || {}).textContent)
    await page.keyboard.press('Escape')
    const back = await page.evaluate(c => document.activeElement === document.querySelector(c), CHIP)
    PL.step(second === 'Pier' && back, `${at} ${size.tag}: ArrowDown moves to the next recent ("${second}"), Esc returns focus to the project name (${back})`)
  }
  // ---- item 4: Project settings is a sheet (PRJ-012, project decision 9).
  const LONG = 'C:/Users/artist/Documents/Example Arts University/Film projects 2026/Kurzfilme/Abschluss/Bootsverleiherin Rathaus Kessel 01'
  const OUT = LONG + '/output'
  const sheetLook = () => page.evaluate(([s, c]) => {
    const n = document.querySelector(s); if (!n) return null
    const scrim = document.querySelector('[data-testid="project-settings-scrim"]')
    const pane = document.querySelector('[data-testid="film-suite-page"]').getBoundingClientRect(), r = n.getBoundingClientRect()
    const sr = scrim ? scrim.getBoundingClientRect() : null
    // Every text node of the sheet: its own box inside its element's box (no clipped text) and inside the sheet.
    const cut = []
    const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.data.trim()) continue
      const el = t.parentElement, er = el.getBoundingClientRect()
      range.selectNodeContents(t)
      const tr = range.getBoundingClientRect()
      if (el.scrollWidth > el.clientWidth + 0.5 || tr.right > er.right + 0.5 || tr.left < er.left - 0.5 || tr.right > r.right + 0.5) cut.push({ t: t.data.slice(0, 30), sw: el.scrollWidth, cw: el.clientWidth })
    }
    const path = id => { const e = n.querySelector(`[data-testid="${id}"]`); return e ? { shown: e.textContent, full: e.dataset.path, title: e.title } : null }
    const btn = [...n.querySelectorAll('.fps-b')].map(b => { const cs = getComputedStyle(b); return { t: b.textContent, color: cs.color, weight: cs.fontWeight, border: cs.borderTopColor, bg: cs.backgroundColor } })
    const value = getComputedStyle(n.querySelector('[data-testid="project-settings-output"]')).color
    return { cut, w: Math.round(r.width), paneW: Math.round(pane.width), cx: Math.round((r.left + r.right) / 2 - (pane.left + pane.right) / 2), cy: Math.round((r.top + r.bottom) / 2 - (pane.top + pane.bottom) / 2),
      scrim: sr ? { cover: Math.abs(sr.left - pane.left) < 1 && Math.abs(sr.right - pane.right) < 1 && Math.abs(sr.top - pane.top) < 1 && Math.abs(sr.bottom - pane.bottom) < 1, bg: getComputedStyle(scrim).backgroundColor } : null,
      modal: n.getAttribute('aria-modal'), radius: parseFloat(getComputedStyle(n).borderTopLeftRadius), folder: path('project-settings-folder'), output: path('project-settings-output'), btn, value, focus: document.activeElement && document.activeElement.dataset.testid }
  }, [SHEET, CHIP])
  for (const size of [{ tag: 'split840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }, SIZES[SIZES.length - 1], SIZES[0]]) {
    await bootP(size, { dir: LONG, out: OUT })
    await page.evaluate(() => { window.__p5eClip = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__p5eClip.push(t) } } }) })
    await openMenu()
    await page.click(`${MENU} [data-testid="project-menu-settings"]`)
    await page.waitForSelector(`${SHEET}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    await page.waitForFunction(s => { const e = document.querySelector(s + ' [data-testid="project-settings-output"]'); return Boolean(e && e.textContent.length > 4) }, SHEET, { timeout: 4000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const S = await sheetLook()
      PL.step(Boolean(S && S.scrim) && S.scrim.cover && !/rgba\(0, 0, 0, 0\)/.test(S.scrim.bg) && S.modal === 'true' && Math.abs(S.cx) <= 1 && Math.abs(S.cy) <= 1 && S.w >= Math.min(520, S.paneW - 32) && S.w <= S.paneW - 32 && S.radius >= 2 && S.radius <= 4, `${at} ${size.tag} ${mode}: Project settings sits centred (dx ${S && S.cx}, dy ${S && S.cy}) over a scrim covering the pane, width ${S && S.w} >= min(520, pane ${S && S.paneW} - 32), aria-modal ${JSON.stringify(S && { scrim: S.scrim, modal: S.modal, radius: S.radius })}`)
      PL.step(Boolean(S) && S.cut.length === 0, `${at} ${size.tag} ${mode}: no text node of the sheet is clipped ${JSON.stringify(S && S.cut.slice(0, 4))}`)
      const sp = S && S.folder, op = S && S.output
      const midOk = p => Boolean(p) && p.full.length >= 120 && p.title === p.full && p.shown.startsWith('C:/') && p.shown.includes('\u2026') && p.shown.endsWith(p.full.split('/').pop())
      // p6-name (PRJ-013, project decision 10): only the project folder shows its path (middle-cut); the output folder
      // inside it shows relative (‹Project›/output), its full path as tooltip.
      const relOk = p => Boolean(p) && p.full === OUT && p.title === p.full && p.shown === '\u2039' + PROJECT.name + '\u203a/output'
      PL.step(midOk(sp) && relOk(op), `${at} ${size.tag} ${mode}: a ${sp && sp.full.length}-character project path shows the drive and the leaf folder, cut in the middle, the full path as tooltip; the output folder inside it shows relative ${JSON.stringify({ folder: sp && sp.shown, output: op && op.shown })}`)
      const acts = S ? S.btn : []
      PL.step(JSON.stringify(acts.map(b => b.t)) === JSON.stringify(['Show in Explorer', 'Copy path', 'Change…', 'Copy path', 'Reset']) && acts.every(b => b.border === 'rgba(0, 0, 0, 0)' && b.bg === 'rgba(0, 0, 0, 0)' && b.color !== S.value && Number(b.weight) >= 600), `${at} ${size.tag} ${mode}: Show in Explorer, Copy path, Change…, Copy path, Reset (output differs from the default) are ghost actions in the action tone, not the value tone (${S && S.value}) ${JSON.stringify(acts)}`)
      await PL.shot(`p5e-settings-${size.tag}-${mode}`)
    }
    await page.click(`${SHEET} [data-testid="project-settings-output-copy"]`)
    const clip = await page.evaluate(() => window.__p5eClip.slice())
    PL.step(JSON.stringify(clip) === JSON.stringify([OUT]), `${at} ${size.tag}: Copy path copies the full output path ${JSON.stringify(clip)}`)
    await page.keyboard.press('Escape')
    await page.waitForFunction(s => !document.querySelector(s), SHEET, { timeout: 4000 }).catch(() => {})
    const esc = await page.evaluate(([s, c]) => ({ sheet: Boolean(document.querySelector(s)), scrim: Boolean(document.querySelector('[data-testid="project-settings-scrim"]')), focus: document.activeElement === document.querySelector(c) }), [SHEET, CHIP])
    PL.step(!esc.sheet && !esc.scrim && esc.focus, `${at} ${size.tag}: Esc closes the sheet and its scrim, focus returns to the project name ${JSON.stringify(esc)}`)
  }
  // At the default output folder there is no Reset; a click on the scrim closes the sheet.
  await bootP(SIZES[0])
  await openMenu()
  await page.click(`${MENU} [data-testid="project-menu-settings"]`)
  await page.waitForSelector(`${SHEET}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
  const noReset = await page.evaluate(s => [...document.querySelectorAll(s + ' .fps-b')].map(b => b.textContent), SHEET)
  await page.mouse.click(8, 200)
  await page.waitForFunction(s => !document.querySelector(s), SHEET, { timeout: 4000 }).catch(() => {})
  const gone = await page.evaluate(s => !document.querySelector(s), SHEET)
  PL.step(!noReset.includes('Reset') && noReset.length === 4 && gone, `${at}: at the default output folder no Reset ${JSON.stringify(noReset)}; a click on the scrim closes the sheet (${gone})`)
  // ---- item 5: Start tiles with picture and count (FRM-029/031, frame decision 10).
  const tiles = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="project-start"] [data-testid="project-recent"]')].map(t => { const img = t.querySelector('.fss-pic img'); return { id: t.dataset.project, name: (t.querySelector('.fss-name') || {}).textContent, sub: (t.querySelector('.fss-sub') || {}).textContent, cover: (t.querySelector('.fss-pic') || { dataset: {} }).dataset.cover, img: Boolean(img && img.complete && img.naturalWidth > 0) } }))
  for (const size of [SIZES[0], SIZES[SIZES.length - 1]]) {
    await bootP(size)
    await openMenu()
    await page.click(`${MENU} [data-testid="project-menu-all"]`)
    await page.waitForSelector('[data-testid="project-start"] [data-testid="project-recent"]', { timeout: 8000 }).catch(() => {})
    await page.waitForFunction(() => { const i = document.querySelector('[data-testid="project-recent"] .fss-pic img'); return Boolean(i && i.complete && i.naturalWidth > 0) }, null, { timeout: 8000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const T = await tiles()
      const cur = T.find(t => t.id === PROJECT.project_id)
      const sent = await page.evaluate(() => (window.__p5eP.thumbs || []).slice(0, 2))
      PL.step(Boolean(cur) && cur.img && cur.cover === 'recent' && /24 items$/.test(cur.sub || '') && JSON.stringify(sent[0]) === JSON.stringify({ path: RECENT_COVER, roots: ['D:/Footage/Harbour'], project: PROJECT.project_id }), `${at} ${size.tag} ${mode}: the open project's tile shows its picture (Recent cover through /media/thumb) and "24 items" ${JSON.stringify({ cur, sent })}`)
      const others = T.filter(t => t.id !== PROJECT.project_id)
      PL.step(others.length >= 2 && others.every(t => /\d+ items?$/.test(t.sub || '')) && others.some(t => / 1 item$|^1 item$/.test(t.sub || '')) && !T.some(t => /^0 items$/.test(t.sub || '') && t.id === PROJECT.project_id), `${at} ${size.tag} ${mode}: every recent tile shows its real item count ${JSON.stringify(T.map(t => [t.name, t.sub]))}`)
      await PL.shot(`p5e-start-${size.tag}-${mode}`)
    }
    // A project made by a route (as Hermes' continuo_project_create does) announces media.changed for its scope:
    // the open Start re-reads Recent and shows it, no polling.
    const reads0 = await page.evaluate(() => window.__p5eP.recentReads || 0)
    await page.evaluate(() => { const S = window.__p5eP; S.recent = [{ project_id: 'prj_' + 'e'.repeat(32), name: 'Bootsverleiherin', revision: 1, available: true, item_count: 22, cover: null }, ...S.recent]; window.__emit('media.changed', { owner_scope: 'film_owner:prj_' + 'e'.repeat(32) }) })
    const shown = await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="project-recent"] .fss-name')].some(n => n.textContent === 'Bootsverleiherin'), null, { timeout: 4000 }).then(() => true).catch(() => false)
    const T2 = await tiles(), reads1 = await page.evaluate(() => window.__p5eP.recentReads || 0)
    const st = T2.find(t => t.name === 'Bootsverleiherin')
    PL.step(shown && Boolean(st) && /22 items$/.test(st.sub || '') && reads1 === reads0 + 1, `${at} ${size.tag}: a project made by a route appears on the open Start after media.changed (one re-read ${reads0} -> ${reads1}) with its count ${JSON.stringify(st)}`)
  }
  // __P5E_ITEMS__
}
