'use strict'
// Film Suite page-live section ScriptBoard (lane w10-script; run alone with --only ScriptBoard).
// The Script page Write brought to board E21 (all panels), against the REAL script modules
// (checks/lib/script-backend.py, as ScriptWrite / ScriptShots):
// 1. Strip under the page: one cell per scene in screenplay order, width = its pages, act titles above, the
//    scene's picture (first shot with one) or a plain frame + number; click = caret into that scene.
// 2. Top bar: Script · name · Shots · Undo · Redo · Import… · Export…; Undo/Redo are the editor's history;
//    Import… replaces the script through /projects/script/import (agent: continuo_script_import).
// 3. Inspector tabs Scene | History; History lists your and Hermes' revisions; Undo brings the version before
//    back through /projects/script/restore (agent: continuo_script_restore).
// 4. Inspector Scene: Summary, In this scene, Shots (number, label, kept frame), Lines (speaker, text, line id
//    = derived.lines, the ids Voice uses).
// 5. 496: a cut title carries its full text as tooltip; the page has a paper edge (Courier page type).
// Measured at 1600 x 1000 and 496 x 790, dark and light. No fixed waits (wait ratchet: this file starts at 0).
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, lastBridge, seedScript } = require('../lib/frame-fake.cjs')
const { audit, setSize, theme } = require('../lib/frame-measure.cjs')
const { scriptBar } = require('../lib/script-bar.cjs') // lane p5c-scr: the toolbar's entries at every width (More at <= 900 px)
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'

const SCRIPT = `Title: Harbour film at dawn and after

# ACT ONE

EXT. HARBOUR - DAWN

Pink sky over still water. A red fishing boat sits at the quay.

WIDE ON THE QUAY

MARA comes down the stone steps, a letter in her hand.

CLOSE ON THE LETTER

MARA
(quiet)
You kept the boat.

JONAS
Someone had to.

# ACT TWO

INT. BUS - NIGHT

Rain on the window.

ANGLE ON MARA

MARA
I'm not staying.
`
const PLAIN = `Title: Plain

INT. KITCHEN - MORNING

Coffee. Nobody speaks.
`
const IMPORTED = `Title: Imported

EXT. ROOFTOP - NIGHT

Wind.

INT. LAB - DAY

Hum.
`

// w41-safe SCR-084: three scenes to import over.
const THREE = `Title: Three

INT. HALL - DAY

Footsteps.

EXT. YARD - DUSK

Rain starts.

INT. KITCHEN - NIGHT

Coffee. Nobody speaks.
`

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

// In the page: /projects/script/* -> the real backend (409 thrown as the SDK throws it); every saved write's
// script.changed reaches the page as the gateway's broadcast. /media/feed answers window.__sb.feed.
function SCRIPT_BOARD() {
  const base = window.fakeRest
  window.__sb = { calls: [], feed: [], pending: new Set(), off: false }
  window.__sbEmit = async () => { if (window.__sb.off) return; for (const e of await window.__sbEvents()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __sbDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__sbEmit()).catch(() => null).finally(() => window.__sb.pending.delete(p)); window.__sb.pending.add(p) }
  window.__sbDrain = async () => { window.__sb.off = true; while (window.__sb.pending.size) await Promise.all([...window.__sb.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: JSON.parse(JSON.stringify(window.__sb.feed)), sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__sb.calls.push({ url, body })
    const out = await window.__sbCall(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'ScriptBoard'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'script-board-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  const hermes = async (url, body) => (await request(port, 'POST', '/call', { url, body: { by: 'hermes', ...body } })).body
  await page.exposeFunction('__sbCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__sbEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 6000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const calls = url => page.evaluate(u => window.__sb.calls.filter(c => c.url === u), url)
  // The text of the editor line the caret is on.
  const caretLine = () => page.evaluate(() => { const s = getSelection(); let n = s && s.anchorNode; while (n && !(n.classList && n.classList.contains('cm-line'))) n = n.parentNode; return n ? n.textContent : null })
  const pushBefore = PL.pushEvents
  const fix = frameData()
  const PIC = 'imgjob_' + 'c'.repeat(32)
  let n = 0
  const open = async (size, fountain, epoch) => {
    const PROJECT = { project_id: 'prj_' + 'abcd'[n++].repeat(32), name: 'Harbour film', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain })
    const real = await realRead()
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, SCRIPT_BOARD] })
    const shots = real.derived.shots
    if (shots.length > 1) await page.evaluate(f => { window.__sb.feed = f }, [{ kind: 'image', module: 'image', item_id: PIC, label: 'Take 2 · the letter', kept: true, kept_name: 'Take 2 · the letter', prompt: 'the letter', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [shots[1].tag] }])
    await page.evaluate(([p, e]) => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: e }) }, [PROJECT, epoch])
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content')), SS, 10000)
    return { PROJECT, real }
  }
  const strip = () => page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="script-view"]'); if (!root) return null
    const st = root.querySelector('[data-testid="script-strip"]')
    const desk = root.querySelector('.fss2-desk').getBoundingClientRect()
    if (!st) return { on: false, cells: [], acts: [] }
    const r = st.getBoundingClientRect()
    return { on: st.getClientRects().length > 0 && getComputedStyle(st).display !== 'none', top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height), deskBottom: Math.round(desk.bottom), deskLeft: Math.round(desk.left), deskRight: Math.round(desk.right),
      acts: [...st.querySelectorAll('[data-testid="script-strip-act"]')].map(a => ({ label: ((a.querySelector('.fss2-strip-actl') || {}).textContent || '').trim(), first: (a.querySelector('[data-testid="script-strip-cell"]') || { dataset: {} }).dataset.scene || null })),
      cells: [...st.querySelectorAll('[data-testid="script-strip-cell"]')].map(c => { const f = c.querySelector('.fss2-strip-frame'); const b = c.getBoundingClientRect(); return { scene: c.dataset.scene, eighths: Number(c.dataset.eighths), picture: c.dataset.picture || null, img: Boolean(c.querySelector('img')), num: (c.querySelector('.fss2-strip-num') || {}).textContent || '', h: Math.round(b.height), w: Math.round(b.width), radius: f ? getComputedStyle(f).borderTopLeftRadius : null, dashed: f ? getComputedStyle(f).borderTopStyle === 'dashed' : false, fill: f ? getComputedStyle(f).backgroundColor : '', title: c.title } }) }
  }, SS)
  const toolbar = () => page.evaluate(s => {
    const top = document.querySelector(s + '[data-testid="script-toolbar"]'); if (!top) return null
    const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'
    // p5c-scr: the bar's entries in order (the page name, the title, every shown control outside an open menu).
    const items = [...top.querySelectorAll('[data-testid="script-page-name"],[data-testid="script-title"],button')].filter(e => shown(e) && !e.closest('[role="menu"]'))
    return items.map(e => ({ id: e.dataset.testid || '', label: (e.getAttribute('aria-label') || e.textContent || '').trim(), button: e.tagName === 'BUTTON', disabled: e.disabled === true || e.getAttribute('aria-disabled') === 'true', /* Design change w36-disabled 1 Script (not a weakened check): off is aria-disabled */ h: Math.round(e.getBoundingClientRect().height) }))
  }, SS)
  const insp = () => page.evaluate(s => {
    const i = document.querySelector(s + '[data-testid="script-inspector"]'); if (!i) return null
    const shown = e => e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'
    const tabs = [...i.querySelectorAll('[role="tablist"] [role="tab"]')].map(t => ({ label: t.textContent.trim(), on: t.getAttribute('aria-selected') === 'true', id: t.dataset.tab }))
    return {
      shown: shown(i), scene: i.dataset.scene || null, tabs,
      labels: [...i.querySelectorAll('.fw-sec-t')].filter(shown).map(l => l.textContent.trim()), // w16-scr: FwSection titles
      shots: [...i.querySelectorAll('[data-testid="script-insp-shot"]')].map(r => ({ shot: r.dataset.shot, num: (r.querySelector('.fss2-ishot-num') || {}).textContent || '', label: (r.querySelector('.fss2-ishot-label') || {}).textContent || '', img: Boolean(r.querySelector('img')), picture: r.dataset.picture || null })),
      lines: [...i.querySelectorAll('[data-testid="script-insp-line"]')].map(r => ({ id: r.dataset.line, who: (r.querySelector('.fss2-line-who') || {}).textContent || '', text: (r.querySelector('.fss2-line-text') || {}).textContent || '' })),
      history: [...i.querySelectorAll('[data-testid="script-history-row"]')].map(r => ({ revision: Number(r.dataset.revision), by: r.dataset.by, label: (r.querySelector('.fss2-hl') || {}).textContent || '', tip: r.getAttribute('title') || '', act: (r.querySelector('button') || {}).textContent || '' }))
    }
  }, SS)
  try {
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      const W = size.tag
      const { real } = await open(size, SCRIPT, 80 + n)
      const shots = real.derived.shots
      // Owner at the w10 merge (spec change, board E21 panel 1 + note 3: the strip is the order, its width the pages;
      // a scene shown more than once in the strip is struck): one cell per SCENE in screenplay order, its width
      // from the scene's page eighths, the act titles above, the scene's picture = the first shot of it with a
      // picture. The w10 task file had said "one cell per shot"; that contradicted the board.
      const sceneIds = real.state.order.filter(x => typeof x === 'string' && real.state.scenes[x] && !real.state.scenes[x].omitted)
      const eighths = id => ((real.derived.pages && real.derived.pages.scenes && real.derived.pages.scenes[id]) || {}).eighths || 0
      await until(([s, k]) => document.querySelectorAll(s + '[data-testid="script-strip-cell"]').length === k, [SS, sceneIds.length])
      // 1. The strip.
      const s0 = await strip()
      PL.step(Boolean(s0 && s0.on && JSON.stringify(s0.cells.map(c => c.scene)) === JSON.stringify(sceneIds) && JSON.stringify(s0.cells.map(c => c.num)) === JSON.stringify(sceneIds.map(id => String(real.derived.numbers[id])))),
        `${at} ${W}: a strip under the page has one cell per scene, in screenplay order, with the scene number ${JSON.stringify(s0 && { on: s0.on, got: s0.cells.map(c => c.num), want: sceneIds.map(id => String(real.derived.numbers[id])) })}`)
      if (s0 && s0.on) {
      // p5d-scr (SCR-061): the eighths scaled to the strip's width (was 12 px per eighth): every cell proportional to its
      // eighths (+-1 px) at the same px-per-eighth, at least 24 px; the scenes differ, so do the widths.
      const per = s0.cells.reduce((n, c) => n + c.w, 0) / s0.cells.reduce((n, c) => n + Math.max(1, eighths(c.scene)), 0)
      const wide = s0.cells.map(c => ({ n: c.num, e: c.eighths, w: c.w, want: Math.max(24, Math.round(Math.max(1, eighths(c.scene)) * per)) }))
      PL.step(wide.every(c => c.e === eighths(sceneIds[wide.indexOf(c)]) && Math.abs(c.w - c.want) <= 1 && c.w >= 24) && new Set(wide.map(c => c.w)).size > 1,
        `${at} ${W}: cell width = page length scaled to the strip (${Math.round(per * 10) / 10} px per eighth, at least 24 px); the scenes differ, so do the widths ${JSON.stringify(wide)}`)
      const picScene = shots[1].scene
      const pic = s0.cells.find(c => c.scene === picScene), bare = s0.cells.filter(c => c.scene !== picScene)
      PL.step(Boolean(pic && pic.picture === PIC && pic.img && pic.radius === '0px' && bare.every(c => !c.img && !c.dashed && !/rgba\(0, 0, 0, 0\)|transparent/.test(c.fill)) /* maintainer review, spec change (decision 13 revised, SCR-067): a filled neutral tile, never dashed (was: dashed) */ && s0.cells.every(c => c.h >= 24) && new Set(s0.cells.map(c => c.h)).size === 1),
        `${at} ${W}: a scene with a shot picture shows it (radius 0); the others a filled neutral tile (decision 13 revised) with number and place; one height >= 24 px ${JSON.stringify(s0.cells.map(c => ({ n: c.num, img: c.img, dashed: c.dashed, r: c.radius, h: c.h })))}`)
      await PL.shot(`script-board-strip-${W}`)
      PL.step(JSON.stringify(s0.acts.map(a => a.label)) === JSON.stringify(['ACT ONE', 'ACT TWO']) && s0.acts[1].first === shots[2].scene,
        `${at} ${W}: the act titles stand above their first scene ${JSON.stringify(s0.acts)}`)
      PL.step(s0.top >= s0.deskBottom - 1 && s0.left >= s0.deskLeft - 1 && s0.right <= s0.deskRight + 1,
        `${at} ${W}: the strip sits under the page, inside the page's column ${JSON.stringify({ top: s0.top, deskBottom: s0.deskBottom, left: s0.left, right: s0.right, desk: [s0.deskLeft, s0.deskRight] })}`)
      await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${shots[2].scene}"]`)
      await until(([s, sc]) => { const b = window.__fm && window.__fm.bridge.states; const last = b && b[b.length - 1]; return last && last.script && last.script.current_scene === sc }, [SS, shots[2].scene])
      const b1 = await lastBridge(page)
      PL.step(b1.script.current_scene === shots[2].scene, `${at} ${W}: a click on a scene cell puts the caret into that scene (${b1.script.current_scene})`)
      }
      // The caret into scene 1 through the scene list (the inspector follows the caret).
      if (W === '496') await page.click(SS + '[data-testid="script-show-scenes"]')
      await page.click(SS + `[data-testid="script-scene"][data-id="${shots[0].scene}"]`)
      await until(([s, sc]) => { const i = document.querySelector(s + '[data-testid="script-inspector"]'); return i && i.dataset.scene === sc }, [SS, shots[0].scene])

      // 2. The top bar.
      const t0 = await toolbar()
      // p5b-scr (charter decision 5): the element switcher first, Shots and Typewriter in the View menu.
      // p5c-scr (decision 5 revised): Export is a menu button with a chevron (no ellipsis); at <= 900 px More (⋯) holds the
      // file and view groups. Spec change; same checks (order, heights, fit).
      // w15-scr (GEM-084): Import… and Export are one File menu (Final Draft 13 File menu). Same checks (order, heights, fit).
      // Changed by w20-plan (planning board round 2, variant A): Write | Board follows the name; every other button as strict.
      // Changed by w20-plan2 (Previz stage 1): the view control reads Write · Board · Previz; the order stays exact.
      const wantBtns = W === '1600' ? ['Write', 'Board', 'Previz', 'Element', 'Undo', 'Redo', 'File', 'View'] : ['Scenes', 'Write', 'Board', 'Previz', 'Element', 'Undo', 'Redo', 'More', 'Scene inspector'] // p5d-scr decision 15: the inspector drawer is an icon button named "Scene inspector"
      // Focus (a view switch of the base, not on the board) may follow the board's row at 1600 only.
      const btns = t0.filter(x => x.button).map(x => (x.id === 'script-element' ? 'Element' : x.label)).filter(l => !(W === '1600' && l === 'Focus'))
      const named = t0.filter(x => !(W === '496' && x.id === 'script-show-scenes'))
      const fits = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="script-toolbar"]'); return [...t.querySelectorAll('button')].filter(b => b.getClientRects().length && getComputedStyle(b).display !== 'none').every(b => b.getBoundingClientRect().right <= t.getBoundingClientRect().right + 0.5) }, SS)
      PL.step(named[0] && named[0].label === 'Script' && !named[0].button && named[1] && named[1].id === 'script-title' && JSON.stringify(btns) === JSON.stringify(wantBtns) && t0.filter(x => x.button).every(x => x.h >= 24) && fits,
        `${at} ${W}: the top bar reads Script · name · ${wantBtns.join(' · ')} ${JSON.stringify(t0.map(x => x.label))} fits=${fits} h=${JSON.stringify(t0.filter(x => x.button).map(x => x.h))}`)
      if (W === '496') {
        const tt = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="script-title"]'); return { cut: t.scrollWidth > t.clientWidth, title: t.title, text: t.textContent } }, SS)
        PL.step(tt.title === tt.text && tt.text === 'Harbour film at dawn and after', `${at} 496: the title carries its full text as tooltip (${JSON.stringify(tt)})`)
      }

      // 4. Inspector Scene: Summary, In this scene, Shots, Lines (caret in scene 1).
      if (W === '496') await page.click(SS + '[data-testid="script-show-scene"]')
      await until(([s, sc]) => { const i = document.querySelector(s + '[data-testid="script-inspector"]'); return i && i.dataset.scene === sc && i.querySelectorAll('[data-testid="script-insp-line"]').length > 0 }, [SS, shots[0].scene], 3000)
      const i0 = await insp()
      const sceneLines = real.derived.lines ? real.derived.lines.filter(l => l.scene === shots[0].scene) : []
      const sceneShots = shots.filter(x => x.scene === shots[0].scene)
      PL.step(Boolean(i0 && JSON.stringify(i0.tabs.map(t => t.label)) === '["Scene","History"]' && i0.tabs[0].on && JSON.stringify(i0.labels) === '["Summary","In this scene","Shots","Lines"]'),
        `${at} ${W}: the inspector has tabs Scene | History (Scene on) and the sections Summary, In this scene, Shots, Lines ${JSON.stringify(i0 && { tabs: i0.tabs, labels: i0.labels })}`)
      PL.step(Boolean(i0 && JSON.stringify(i0.shots.map(x => [x.shot, x.num])) === JSON.stringify(sceneShots.map(x => [x.id, x.number])) && i0.shots.find(x => x.shot === shots[1].id).img && i0.shots.filter(x => x.shot !== shots[1].id).every(x => !x.img) && i0.shots.every((x, k) => x.label === sceneShots[k].text)),
        `${at} ${W}: Shots lists the scene's shots (number, label, the kept frame where there is one) ${JSON.stringify(i0 && i0.shots)}`)
      PL.step(Boolean(i0 && sceneLines.length === 2 && sceneLines[0].direction === '(quiet)' && JSON.stringify(i0.lines.map(l => [l.id, l.who, l.text])) === JSON.stringify(sceneLines.map(l => [l.id, l.character, l.text])) && i0.lines.every(l => /^line_[0-9a-f]{12}$/.test(l.id))),
        `${at} ${W}: Lines lists the scene's dialogue lines with speaker and line id (derived.lines, Voice's ids) ${JSON.stringify(i0 && i0.lines)}`)
      await page.click(SS + `[data-testid="script-insp-shot"][data-shot="${shots[1].id}"]`).catch(() => {})
      await until(t => { const s = getSelection(); let n = s && s.anchorNode; while (n && !(n.classList && n.classList.contains('cm-line'))) n = n.parentNode; return n && n.textContent === t }, shots[1].text, 3000)
      PL.step((await caretLine()) === shots[1].text, `${at} ${W}: a click on a shot in the inspector puts the caret on its line`)
      if (W === '496') {
        if (!(await page.evaluate(s => document.querySelector(s + '[data-testid="script-view"]').classList.contains('is-scene'), SS))) await page.click(SS + '[data-testid="script-show-scene"]')
        await until(s => { const i = document.querySelector(s + '[data-testid="script-inspector"]'); return i && i.getClientRects().length > 0 }, SS, 3000)
        // The drawer covers what is under it: opaque background, and every point of it hits the drawer, not the page or a margin shot.
        for (const mode of ['light', 'dark']) {
          await theme(page, mode)
          const cover = await page.evaluate(s => {
            const i = document.querySelector(s + '[data-testid="script-inspector"]'), r = i.getBoundingClientRect()
            const bg = getComputedStyle(i).backgroundColor, alpha = /rgba\(.*,\s*([\d.]+)\)$/.exec(bg)
            const miss = []
            for (let x = r.left + 4; x < r.right - 2; x += 20) for (let y = r.top + 4; y < r.bottom - 2; y += 20) { const e = document.elementFromPoint(x, y); if (!e || !i.contains(e)) miss.push([Math.round(x), Math.round(y), e && (e.dataset.testid || e.className || e.tagName)]) }
            return { bg, opaque: !alpha || Number(alpha[1]) === 1, miss: miss.slice(0, 4), n: miss.length }
          }, SS)
          PL.step(cover.opaque && cover.n === 0, `${at} 496 ${mode}: the Scene drawer is opaque and nothing of the page or the shots margin shows over it ${JSON.stringify(cover)}`)
          await PL.shot(`script-board-496-${mode}-drawer`)
        }
        await theme(page, 'dark')
        await page.click(SS + '[data-testid="script-show-scene"]')
      }

      if (W === '1600') {
        // 2. Undo / Redo: the editor's history.
        const und0 = (await toolbar()).find(x => x.label === 'Undo')
        await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="script-show-scenes"]'); void b }, SS)
        const line = await page.$(`xpath=//div[contains(@class,"cm-line") and starts-with(normalize-space(.),"Rain on the window")]`)
        await line.click(); await page.keyboard.press('End'); await page.keyboard.type(' Typed now.')
        // Design change w36-disabled 1 Script (not a weakened check): an off Undo/Redo is aria-disabled, focusable, and names why.
        await until(s => { const b = document.querySelector(s + '[data-testid="script-undo"]'); return b && !(b.disabled || b.getAttribute('aria-disabled') === 'true') }, SS, 3000)
        await page.click(SS + '[data-testid="script-undo"]', { timeout: 2000 }).catch(() => {})
        const gone = await until(s => !/Typed now\./.test(document.querySelector(s + '.cm-content').innerText), SS, 3000)
        await page.click(SS + '[data-testid="script-redo"]', { timeout: 2000 }).catch(() => {})
        const back = await until(s => /Typed now\./.test(document.querySelector(s + '.cm-content').innerText), SS, 3000)
        PL.step(und0 && und0.disabled && gone && back, `${at}: Undo (disabled with nothing to undo) takes the typing back, Redo brings it again ${JSON.stringify({ disabledAtStart: und0 && und0.disabled, gone, back })}`)
        // The autosave of the typing has landed (its scene/write answered) before Hermes writes.
        await until(() => window.__sb.calls.some(c => c.url === '/projects/script/scene/write' && /Typed now\./.test(c.body.text || '')), null, 6000)

        // 3. History: Hermes writes scene 2, the list names it; Undo on the newest row brings the version before back.
        const r0 = await realRead()
        const bus = r0.state.order.find(id => typeof id === 'string' && /BUS/.test(r0.state.scenes[id].text))
        const hw = await hermes('/projects/script/scene/write', { scene: bus, text: r0.state.scenes[bus].text + '\n\nHermes wrote this.', expected_revision: r0.revision })
        await page.evaluate(() => window.__sbEmit())
        await until(s => /Hermes wrote this/.test(document.querySelector(s + '.cm-content').innerText), SS)
        await page.click(SS + '[data-testid="script-insp-tab-history"]', { timeout: 2000 }).catch(() => {})
        await until(s => document.querySelectorAll(s + '[data-testid="script-history-row"]').length > 0, SS)
        const h0 = await insp()
        PL.step(Boolean(hw.saved && h0.tabs.length === 2 && h0.tabs[1].on && h0.history.length === hw.revision && h0.history[0].revision === hw.revision && h0.history[0].by === 'hermes' && /^Scene \d+ · 1 change$/.test(h0.history[0].label) && / · Write scene · Version \d+\n/.test(h0.history[0].tip) && h0.history.filter(r => r.by === 'artist').every(r => r.label === 'Write scene' || r.label === 'Imported Fountain') && h0.history.some(r => r.by === 'artist') && h0.history[0].act === 'Undo'),
          `${at}: History lists the revisions newest first, Hermes' and yours, the newest with Undo ${JSON.stringify(h0.history.slice(0, 4))}`)
        await PL.shot('script-board-1600-history')
        await page.click(SS + '[data-testid="script-history-row"] button', { timeout: 2000 }).catch(() => {})
        await until(s => !/Hermes wrote this/.test(document.querySelector(s + '.cm-content').innerText), SS)
        const rs = await calls('/projects/script/restore'), r1 = await realRead()
        PL.step(rs.length === 1 && rs[0].body.revision === hw.revision - 1 && rs[0].body.expected_revision === hw.revision && rs[0].body.by === 'artist' && !/Hermes wrote this/.test(r1.state.scenes[bus].text) && !/Hermes wrote this/.test(await page.evaluate(s => document.querySelector(s + '.cm-content').innerText, SS)),
          `${at}: Undo in History restores version ${hw.revision - 1} through /projects/script/restore (agent: continuo_script_restore); page and backend without Hermes' line ${JSON.stringify(rs.map(c => c.body))}`)
        await page.click(SS + '[data-testid="script-insp-tab-scene"]', { timeout: 2000 }).catch(() => {})

        // 2. Import… replaces the script (picker -> /projects/script/import at the current revision).
        // w39-p4-sdk: Import… reads the file in the page (the app's open dialog through a file input), no desktop bridge.
        const rBefore = (await realRead()).revision
        const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), scriptBar(page, SS).click('import')])
        await chooser.setFiles({ name: 'imported.fountain', mimeType: 'text/plain', buffer: Buffer.from(IMPORTED, 'utf8') })
        // Design change w41-safe SCR-084 (not a weakened check): over a script with scenes Import… asks first; Replace imports.
        const asked2 = await until(s => Boolean(document.querySelector(s + '[data-testid="script-import-ask"]')), SS, 4000)
        PL.step(asked2 && (await calls('/projects/script/import')).length === 0, `${at}: Import… over the script's scenes asks before it replaces anything (asked ${asked2})`)
        await page.click(SS + '[data-testid="script-import-confirm"]')
        await until(s => /ROOFTOP/.test((document.querySelector(s + '[data-testid="script-scenes"]') || {}).textContent || ''), SS)
        const im = await calls('/projects/script/import'), sc = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-scene"] .fss2-head')].map(e => e.textContent), SS)
        PL.step(im.length === 1 && im[0].body.format === 'fountain' && im[0].body.expected_revision === rBefore && im[0].body.name === 'imported.fountain' && JSON.stringify(sc) === '["EXT. ROOFTOP - NIGHT","INT. LAB - DAY"]',
          `${at}: Import… in Write replaces the script through /projects/script/import at revision ${rBefore}; the list shows the imported scenes ${JSON.stringify({ body: im[0] && { format: im[0].body.format, rev: im[0].body.expected_revision, name: im[0].body.name }, sc })}`)
        const imStrip = await strip()
        PL.step(Boolean(imStrip && imStrip.on && imStrip.cells.length === 2), `${at}: after the import the strip shows the imported scenes (2) ${JSON.stringify(imStrip && imStrip.cells.map(c => c.num))}`)
      }

      // 5. The page: a paper edge, Courier page type; AA and controls in both themes.
      const paper = await page.evaluate(s => { const c = document.querySelector(s + '.cm-content'); const cs = getComputedStyle(c); return { edge: cs.boxShadow !== 'none' || cs.borderLeftStyle !== 'none', family: cs.fontFamily } }, SS)
      PL.step(paper.edge && /Courier/.test(paper.family), `${at} ${W}: the page shows a paper edge and Courier page type ${JSON.stringify(paper)}`)
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        const a = await audit(page, SS + '[data-testid="script-shell"]') // disabled Undo/Redo included (bench: 3.45:1 before)
        PL.step(a && a.lowC.length === 0 && a.small.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `${at} ${W} ${mode}: text ${JSON.stringify(a && a.sizes)} px, contrast >= 4.5:1 (lowest ${a && a.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(a && { low: a.lowC.slice(0, 4), ctl: a.lowCtl.slice(0, 4), round: a.roundCtl })}`)
        await PL.shot(`script-board-${W}-${mode}`)
      }
      await theme(page, 'dark')
    }
    // A script without shot lines still has its order: one scene = one plain cell (the strip is the order, not the shots).
    await open({ tag: '1600', w: 1600, h: 1000, frame: null }, PLAIN, 90)
    const plain = await strip()
    PL.step(Boolean(plain && plain.on && plain.cells.length === 1 && !plain.cells[0].img && !plain.cells[0].dashed && !/rgba\(0, 0, 0, 0\)|transparent/.test(plain.cells[0].fill)) /* maintainer review, spec change: a filled neutral tile (was: dashed) */, `${at}: a script without shots shows its one scene as a plain cell ${JSON.stringify(plain && plain.cells)}`)
    // w41-safe SCR-084: Import… over 3 scenes asks (naming 3 scenes and the file); Cancel changes nothing; Replace imports;
    // one Undo brings the 3 scenes back (/projects/script/restore to the revision before the import). An empty script imports
    // without a question.
    {
      await open({ tag: '1600', w: 1600, h: 1000, frame: null }, THREE, 95)
      const heads = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-scene"] .fss2-head')].map(e => e.textContent), SS)
      await until(s => document.querySelectorAll(s + '[data-testid="script-scene"]').length === 3, SS)
      const h3 = await heads(), rev0 = (await realRead()).revision
      const pick = async () => { const [ch] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), scriptBar(page, SS).click('import')]); await ch.setFiles({ name: 'rooftop.fountain', mimeType: 'text/plain', buffer: Buffer.from(IMPORTED, 'utf8') }) }
      await pick()
      const shown = await until(s => Boolean(document.querySelector(s + '[data-testid="script-import-ask"]')), SS, 4000)
      const ask = await page.evaluate(s => { const a = document.querySelector(s + '[data-testid="script-import-ask"]'); if (!a) return null; const r = a.getBoundingClientRect(), bar = document.querySelector(s + '[data-testid="script-toolbar"]').getBoundingClientRect(); return { role: a.getAttribute('role'), scenes: a.dataset.scenes, title: (a.querySelector('.fss2-ask-t') || {}).textContent, file: (a.querySelector('.fss2-ask-m') || {}).textContent, buttons: [...a.querySelectorAll('button')].map(b => ({ t: b.textContent, fw: b.classList.contains('fw-btn'), h: Math.round(b.getBoundingClientRect().height) })), focus: document.activeElement && document.activeElement.dataset.testid, below: r.top >= bar.bottom - 1, inView: r.right <= innerWidth && r.left >= 0 } }, SS)
      await PL.shot('w41-safe-import-ask-1600-dark')
      PL.step(shown && ask && ask.role === 'alertdialog' && ask.scenes === '3' && ask.title === 'Replace 3 scenes?' && ask.file === 'rooftop.fountain' && JSON.stringify(ask.buttons.map(b => b.t)) === '["Cancel","Replace"]' && ask.buttons.every(b => b.fw && b.h === 28) && ask.focus === 'script-import-cancel' && ask.below && ask.inView && (await calls('/projects/script/import')).length === 0,
        `${at} SCR-084: Import… over 3 scenes asks "Replace 3 scenes?" naming the file, Cancel focused, nothing imported yet ${JSON.stringify(ask)}`)
      await page.click(SS + '[data-testid="script-import-cancel"]')
      const gone = await until(s => !document.querySelector(s + '[data-testid="script-import-ask"]'), SS, 3000)
      PL.step(gone && (await calls('/projects/script/import')).length === 0 && (await realRead()).revision === rev0 && JSON.stringify(await heads()) === JSON.stringify(h3), `${at} SCR-084: Cancel closes the question and changes nothing (revision ${rev0}, ${JSON.stringify(await heads())})`)
      await pick()
      await until(s => Boolean(document.querySelector(s + '[data-testid="script-import-ask"]')), SS, 4000)
      await page.click(SS + '[data-testid="script-import-confirm"]')
      await until(s => /ROOFTOP/.test((document.querySelector(s + '[data-testid="script-scenes"]') || {}).textContent || ''), SS)
      const im3 = await calls('/projects/script/import'), after = await heads()
      PL.step(im3.length === 1 && im3[0].body.expected_revision === rev0 && JSON.stringify(after) === '["EXT. ROOFTOP - NIGHT","INT. LAB - DAY"]', `${at} SCR-084: Replace imports the file at revision ${rev0} ${JSON.stringify({ calls: im3.length, after })}`)
      const undoOn = await until(s => { const b = document.querySelector(s + '[data-testid="script-undo"]'); return b && !(b.disabled || b.getAttribute('aria-disabled') === 'true') }, SS, 4000)
      await page.click(SS + '[data-testid="script-undo"]')
      await until(s => document.querySelectorAll(s + '[data-testid="script-scene"]').length === 3 && !/ROOFTOP/.test(document.querySelector(s + '[data-testid="script-scenes"]').textContent), SS, 6000)
      const back = await heads(), real3 = await realRead(), rs3 = await calls('/projects/script/restore')
      const realHeads = real3.state.order.filter(id => typeof id === 'string' && real3.state.scenes[id] && !real3.state.scenes[id].omitted).map(id => real3.state.scenes[id].text.split(String.fromCharCode(10))[0].trim())
      PL.step(undoOn && JSON.stringify(back) === JSON.stringify(h3) && JSON.stringify(realHeads) === JSON.stringify(h3) && rs3.length === 1 && rs3[0].body.revision === rev0 && /Coffee/.test(await page.evaluate(s => document.querySelector(s + '.cm-content').innerText, SS)),
        `${at} SCR-084: one Undo brings the 3 scenes back (restore to ${rev0}) on the page and in the project ${JSON.stringify({ undoOn, back, realHeads, restore: rs3.map(c => c.body.revision) })}`)
      await PL.shot('w41-safe-import-undone-1600-dark')
    }
    const errs = PL.errors.filter(e => /script|codemirror|cm-|shot|strip/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__sbDrain ? window.__sbDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
