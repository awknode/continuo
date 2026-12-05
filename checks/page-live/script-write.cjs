'use strict'
// Film Suite page-live section ScriptWrite (lane w2-script; run alone with --only ScriptWrite).
// The Script page Write (board E21 panel 1) on the editor core, against the REAL script modules:
// every /projects/script/* call goes to checks/lib/script-backend.py (ops/schema/fountain/pdf in
// memory, answers shaped like routes/projects/script_1.py), and every saved write there announces
// script.changed exactly like the route, played into the page as the gateway's broadcast.
// 1. Write: scene list (number, heading, length in eighths = derived.pages; omitted shown as
//    OMITTED, act break, aside), the editor on the page, the inspector (summary saved through
//    scene/write synopsis, "In this scene" = derived names, a picture only when Media has one).
//    Click / Alt+Down jump; drag reorders through /projects/script/move. Focus mode Ctrl+Shift+D
//    (only the page), Esc leaves; typewriter scrolling keeps the caret line at one third of the height.
//    Every editor action is a palette row (Script: ...) and a continuo_suite_action script_*;
//    continuo_suite_state.script carries current_scene, element, focus_mode, typewriter
//    (validated by suite_bridge.validate_state).
// 2. script.changed: Hermes' scene write lands in the open editor within 1 s of the event (push
//    mode: the poll is 30 s) as one undo step; a new scene by Hermes appears in list and page;
//    the artist's own write does not bounce (no second read-in, undo depth and text unchanged).
// 3. Export PDF from the page and by the agent: pages = derived.pages.total, a %PDF-1.4 file.
// 4. 496 px: Courier never below 12 px, margins shrink first, the 60-character lines and the page
//    breaks equal pages.py's (wrap and derived.pages); horizontal scroll only below that (400 px).
// Measured at 1600 x 1000 and 496 x 790, dark and light.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, lastBridge, seedScript } = require('../lib/frame-fake.cjs')
const { audit, setSize, theme } = require('../lib/frame-measure.cjs')
const { scriptBar } = require('../lib/script-bar.cjs') // lane p5c-scr: the toolbar's entries at every width (More at <= 900 px)
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'

const BEATS = Array.from({ length: 40 }, (_, i) => `Beat ${i + 1}, the bus rocks through the dark.`).join('\n\n')
const LONG = 'A red boat leaves the quay while the gulls lift off the bollards and circle once over the water before they go.'
const SCRIPT = `Title: Harbour
Author: Test

# ACT ONE

EXT. HARBOUR - DAWN

${LONG}

MARA
We go now.

JONAS
Someone had to.

INT. BUS - NIGHT

${BEATS}

EXT. QUAY - DAY

The boat pulls away.

INT. KITCHEN - MORNING

Coffee.

/*
EXT. ROOFTOP - NIGHT

Wind.
*/
`

function startBackend(exportsDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, [path.join(ROOT, 'checks', 'lib', 'script-backend.py'), path.join(ROOT, 'backend', 'film-suite'), exportsDir], { stdio: ['ignore', 'pipe', 'pipe'] })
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

// In the page: /projects/script/* -> the real backend; 409 thrown as the SDK throws it; after a
// write the route's script.changed events reach the page ~40 ms later, as the gateway delivers them.
function SCRIPT_REAL() {
  const base = window.fakeRest
  window.__sw = { calls: [], emitted: [], pending: new Set(), off: false }
  window.__swEmit = async () => { if (window.__sw.off) return;
    const events = await window.__scriptEvents()
    for (const e of events) { window.__sw.emitted.push(e); window.__emit('script.changed', e) }
  }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __swDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__swEmit()).catch(() => null).finally(() => window.__sw.pending.delete(p)); window.__sw.pending.add(p) }
  window.__swDrain = async () => { window.__sw.off = true; while (window.__sw.pending.size) await Promise.all([...window.__sw.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__sw.calls.push({ url, body, at: Date.now() })
    const out = await window.__scriptCall(url, body)
    if (url !== '/projects/script/read') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'ScriptWrite'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'script-write-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  const py = (fn, args) => request(port, 'POST', '/py', { fn, ...args })
  const hermes = async (url, body) => { const out = await request(port, 'POST', '/call', { url, body: { by: 'hermes', ...body } }); return out.body }
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  await page.exposeFunction('__scriptCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__scriptEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  try {
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      const W = size.tag
      const PROJECT = { project_id: 'prj_' + (['7', '8'][n++]).repeat(32), name: 'Harbour film', revision: 1 }
      const seeded = await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: SCRIPT, omit: [3], synopsis: { 1: 'The bus at night.' } })
      const ids = seeded.ids
      await setSize(PL, size)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
      PL.shootLive = false
      PL.pushEvents = true
      await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, SCRIPT_REAL] })
      // Media has a picture named MARA (kept name), none for JONAS or HARBOUR.
      await page.evaluate(() => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => {
        if (url === '/media/feed') return { items: [{ kind: 'image', module: 'image', item_id: 'imgjob_' + 'a'.repeat(32), label: 'Mara', kept: true, kept_name: 'Mara', prompt: 'portrait', width: 64, height: 64, finished_at: Date.now() / 1000 }], sources: {} }
        return base(url, opts) } })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 71 }) }, PROJECT)
      await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 10000 }).catch(() => {})
      await page.waitForTimeout(900)
      const view = () => page.evaluate(s => {
        const root = document.querySelector(s + '[data-testid="script-view"]'); if (!root) return null
        const shown = e => Boolean(e && e.getClientRects().length && !e.closest('[hidden]') && getComputedStyle(e).display !== 'none')
        const cm = root.querySelector('.cm-content')
        return {
          revision: root.dataset.revision, focus: root.dataset.focus,
          rows: [...root.querySelectorAll('[data-testid="script-scenes"] > li')].map(li => { const b = li.querySelector('[data-testid="script-scene"]'); const t = sel => (b.querySelector(sel) || {}).textContent || ''; return b ? { id: b.dataset.id, num: t('.fss2-num'), head: t('.fss2-head'), len: t('.fss2-pages'), on: b.classList.contains('is-on') } : { act: li.textContent } }),
          editable: cm && cm.getAttribute('contenteditable'), text: cm ? cm.innerText : '', breaks: root.querySelectorAll('.sp-break').length,
          insp: (() => { const i = root.querySelector('[data-testid="script-inspector"]'); return i ? { scene: i.dataset.scene || null, shown: shown(i), summary: (i.querySelector('textarea') || {}).value, names: [...i.querySelectorAll('.fss2-name')].map(x => ({ name: x.dataset.name, pic: Boolean(x.querySelector('img')) })) } : null })(),
          list: shown(root.querySelector('.fss2-scenes')), top: shown(root.querySelector('[data-testid="script-toolbar"]')),
          deskW: Math.round(root.querySelector('.fss2-desk').getBoundingClientRect().width), viewW: Math.round(root.getBoundingClientRect().width)
        }
      }, SS)
      const calls = url => page.evaluate(u => window.__sw.calls.filter(c => c.url === u), url)
      const v0 = await view()
      PL.step(Boolean(v0 && v0.editable === 'true'), `${at} ${W}: a project with a script opens Write with the editor on the page (contenteditable) ${JSON.stringify(v0 && { editable: v0.editable, rows: v0.rows.length })}`)
      if (!v0 || v0.editable !== 'true') continue
      const real = await realRead()
      const eighths = id => { const e = real.derived.pages.scenes[id].eighths; const w = Math.floor(e / 8), r = e % 8; return [w ? String(w) : '', r ? `${r}/8` : ''].filter(Boolean).join(' ') }
      const want = [{ act: 'ACT ONE' }, ...ids.map((id, i) => ({ id, num: real.derived.numbers[id], head: i === 3 ? 'OMITTED' : real.state.scenes[id].text.split('\n')[0], len: i === 3 ? '' : eighths(id) }))]
      const got = v0.rows.map(r => (r.act ? r : { id: r.id, num: r.num, head: r.head, len: r.len })).filter(r => !r.act || r.act === 'ACT ONE')
      PL.step(JSON.stringify(got.slice(0, want.length)) === JSON.stringify(want) && v0.rows.some(r => r.act === 'Aside') && real.derived.pages.total >= 2,
        `${at} ${W}: the scene list is number · heading · length in eighths from derived.pages, the act break above, the omitted scene as OMITTED, then Aside ${JSON.stringify({ got, total: real.derived.pages.total })}`)
      PL.step(v0.breaks === real.derived.pages.total - 1 && /A red boat leaves the quay/.test(v0.text) && !/\[\[s-/.test(v0.text) && !/Coffee/.test(v0.text),
        `${at} ${W}: the page shows the printed scenes (no id notes, the omitted one not printed) with derived.pages.total - 1 = ${real.derived.pages.total - 1} page breaks (${v0.breaks})`)

      // Click scene 3 -> caret there; the inspector and the agent follow. Alt+Down -> next scene.
      if (W === '496') { await page.click(SS + '[data-testid="script-show-scenes"]'); await page.waitForTimeout(200) }
      await page.click(SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`); await page.waitForTimeout(450)
      const top = await page.evaluate(([s, head]) => { const l = [...document.querySelectorAll(s + '.cm-line')].find(x => x.textContent === head); const sc = document.querySelector(s + '.cm-scroller'); const f = parseFloat(getComputedStyle(sc.querySelector('.cm-content')).fontSize); return { dy: Math.round(l.getBoundingClientRect().top + parseFloat(getComputedStyle(l).paddingTop) - sc.getBoundingClientRect().top), six: 6 * f, scrolled: Math.round(sc.scrollTop) } }, [SS, 'INT. BUS - NIGHT'])
      PL.step(top.scrolled > 0 && Math.abs(top.dy - top.six) <= 2, `${at} ${W}: a clicked scene's heading lands one top margin (6 lines = ${top.six} px) below the view's top (${top.dy} px, scrolled ${top.scrolled})`)
      if (W === '496') { await page.click(SS + '[data-testid="script-show-scenes"]'); await page.waitForTimeout(200) }
      await page.click(SS + `[data-testid="script-scene"][data-id="${ids[2]}"]`); await page.waitForTimeout(450)
      const v1 = await view(), b1 = await lastBridge(page)
      PL.step(v1.rows.find(r => r.id === ids[2]).on && b1.script.current_scene === ids[2] && b1.script.element === 'heading' && b1.script.focus_mode === false,
        `${at} ${W}: a click on scene 3 puts the caret on its heading; list, inspector and agent read scene 3 ${JSON.stringify({ agent: b1 && { cur: b1.script.current_scene, el: b1.script.element }, insp: v1.insp && v1.insp.scene })}`)
      await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(450)
      const b2 = await lastBridge(page)
      PL.step(b2.script.current_scene === ids[1], `${at} ${W}: Alt+Up in the page goes to the scene before (${b2.script.current_scene === ids[1] ? 'scene 2' : b2.script.current_scene})`)
      const valid = await py('bridge_state', { state: { schema: 'studio.suite-ui-state/1', ...b2 } })
      PL.step(valid.ok === true && valid.state.script.current_scene === ids[1], `${at} ${W}: suite_bridge.validate_state accepts the page's state with current_scene, element, focus_mode, typewriter ${JSON.stringify(valid.error || '')}`)

      if (W === '1600') {
        // Inspector: summary and "In this scene" (scene 1 has MARA, JONAS, HARBOUR; only MARA has a picture).
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`); await page.waitForTimeout(500)
        const i1 = (await view()).insp
        PL.step(i1.scene === ids[0] && JSON.stringify(i1.names.map(x => x.name).sort()) === JSON.stringify(['HARBOUR', 'JONAS', 'MARA']) && i1.names.find(x => x.name === 'MARA').pic && !i1.names.find(x => x.name === 'JONAS').pic && !i1.names.find(x => x.name === 'HARBOUR').pic,
          `${at}: "In this scene" lists the derived names; only MARA (a Media picture named Mara) shows a picture ${JSON.stringify(i1.names)}`)
        await page.click(SS + '[data-testid="script-summary"]'); await page.keyboard.type('Mara leaves.')
        await page.click(SS + '[data-testid="script-title"]'); await page.waitForTimeout(700)
        const sw = (await calls('/projects/script/scene/write')).filter(c => 'synopsis' in c.body)
        const stored = (await realRead()).state.scenes[ids[0]].synopsis
        const ta = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="script-summary"]'); const cs = getComputedStyle(e); return { bg: cs.backgroundColor, fs: cs.fontSize, rad: cs.borderTopLeftRadius } }, SS)
        PL.step(ta.fs === '12px' && ta.bg !== 'rgb(31, 34, 37)', `${at}: the summary field uses the page's own style (12 px, theme background ${ta.bg}, not the harness' host stand-in)`)
        PL.step(sw.length === 1 && sw[0].body.scene === ids[0] && sw[0].body.synopsis === 'Mara leaves.' && sw[0].body.by === 'artist' && !('text' in sw[0].body) && stored === 'Mara leaves.',
          `${at}: the summary saves on leaving the field through scene/write {scene, synopsis} by artist (stored: ${JSON.stringify(stored)})`)
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`); await page.waitForTimeout(400)
        PL.step((await view()).insp.summary === 'The bus at night.', `${at}: the inspector follows the caret to scene 2 and shows its summary`)

        // Drag scene 3 (QUAY) above scene 2 (BUS): /projects/script/move, list and page follow.
        const before = await realRead()
        await page.dragAndDrop(SS + `[data-testid="script-scene"][data-id="${ids[2]}"]`, SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`, { targetPosition: { x: 20, y: 3 } })
        await page.waitForTimeout(1200)
        const mv = await calls('/projects/script/move'), after = await realRead(), v3 = await view()
        const order = after.state.order.filter(x => typeof x === 'string')
        PL.step(mv.length === 1 && JSON.stringify(mv[0].body.items) === JSON.stringify([ids[2]]) && JSON.stringify(mv[0].body.at) === JSON.stringify({ before: ids[1] }) && mv[0].body.expected_revision === before.revision && order[1] === ids[2] && order[2] === ids[1]
          && v3.rows.filter(r => r.id).map(r => r.id).join() === order.join() && v3.text.indexOf('EXT. QUAY') < v3.text.indexOf('INT. BUS'),
          `${at}: dragging scene 3 above scene 2 moves it through /projects/script/move {items, at: before}; list and page show the new order ${JSON.stringify({ body: mv[0] && mv[0].body.at, nums: v3.rows.filter(r => r.id).map(r => r.num + ' ' + r.head.slice(0, 9)) })}`)

        // Palette rows and agent actions: one list.
        const rows = await page.evaluate(() => window.__paletteRows().filter(r => r.label.startsWith('Script: ')).map(r => r.label + ' ' + r.detail))
        const wantRows = ['Scene heading Alt+1', 'Action Alt+2', 'Character Alt+3', 'Parenthetical Alt+4', 'Dialogue Alt+5', 'Transition Alt+6', 'Shot Alt+7', 'Dual dialogue Alt+D', 'Previous scene Alt+↑', 'Next scene Alt+↓', 'Find and replace Ctrl+H', 'Undo Ctrl+Z', 'Redo Ctrl+Y', 'Paste Fountain as elements Ctrl+Shift+V', 'Focus mode Ctrl+Shift+D', 'Typewriter scrolling ', 'Shots at the margin ', 'Export PDF ', 'Export Fountain ', 'Export Final Draft (.fdx) ']
        PL.step(JSON.stringify(rows) === JSON.stringify(wantRows.map(r => 'Script: ' + r)), `${at}: every editor action is a row of Hermes' palette with its key ${JSON.stringify(rows)}`)
        // A palette row runs: caret on BUS's first action line, "Script: Character" turns it into a cue.
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`); await page.waitForTimeout(300)
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200)
        await page.evaluate(() => window.__runPalette('Script: Character')); await page.waitForTimeout(400)
        const b4 = await lastBridge(page)
        PL.step(b4.script.element === 'character', `${at}: the palette row "Script: Character" sets the element at the caret (agent reads element ${b4.script.element})`)
        await page.evaluate(() => window.__runPalette('Script: Undo')); await page.waitForTimeout(400)
        const agent = async (action, payload) => {
          const ack = await page.evaluate(async ([a, p]) => {
            const B = window.__fm.bridge
            const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
            const now = Date.now() / 1000
            B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
            window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
            for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
            return null
          }, [action, payload])
          await page.waitForTimeout(250)
          return ack
        }
        const vp = await py('bridge_action', { action: 'script_set_element', payload: { type: 'transition' } })
        const a1 = await agent('script_set_element', { type: 'transition' }), b5 = await lastBridge(page)
        PL.step(vp.ok && a1 && a1.ok && b5.script.element === 'transition', `${at}: the agent's script_set_element {type: transition} (validated by suite_bridge) runs the same command: ack ok, element ${b5.script.element}`)
        await agent('script_undo', {})
        const a2 = await agent('script_go_to_scene', { scene: ids[0] }), b6 = await lastBridge(page)
        PL.step(a2 && a2.ok && b6.script.current_scene === ids[0], `${at}: script_go_to_scene puts the caret in scene 1 (${b6.script.current_scene === ids[0]})`)
        const a3 = await agent('script_go_to_scene', { scene: ids[3] })
        PL.step(a3 && a3.ok === false && a3.reason_code === 'script_scene_unknown', `${at}: an omitted scene is not on the page: script_go_to_scene answers script_scene_unknown ${JSON.stringify(a3)}`)

        // Typewriter: caret line kept at about one third of the page while typing far down (SCR-022: the artist's 'about one third', not the middle).
        // p5b-scr (charter decision 5): Typewriter lives in the View menu.
        await scriptBar(page, SS).open('view'); await page.click(SS + '[data-testid="script-typewriter"]'); await page.waitForTimeout(200)
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`); await page.waitForTimeout(300)
        for (let k = 0; k < 36; k++) await page.keyboard.press('ArrowDown')
        await page.keyboard.type('x'); await page.waitForTimeout(400)
        const tw = await page.evaluate(s => { const sc = document.querySelector(s + '.cm-scroller').getBoundingClientRect(); const c = document.querySelector(s + '.cm-cursor') || document.querySelector(s + '.cm-cursorLayer'); const r = window.getSelection().getRangeAt(0).getBoundingClientRect(); void c; return { mid: Math.round(sc.top + sc.height / 3), caret: Math.round(r.top + r.height / 2), h: Math.round(sc.height) } }, SS)
        const b7 = await lastBridge(page)
        PL.step(Math.abs(tw.caret - tw.mid) <= 24 && b7.script.typewriter === true, `${at}: typewriter scrolling keeps the caret line at one third of the page (caret ${tw.caret} vs one third ${tw.mid} px, agent typewriter ${b7.script.typewriter})`)
        await page.keyboard.press('Backspace'); await page.waitForTimeout(100)
        await scriptBar(page, SS).open('view'); await page.click(SS + '[data-testid="script-typewriter"]')

        // Focus mode: Ctrl+Shift+D -> only the page; Esc leaves. Hermes' Ctrl+D stays Hermes'.
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`); await page.waitForTimeout(200)
        const appKeys0 = await page.evaluate(() => window.__appKeys.length)
        await page.keyboard.press('Control+Shift+D'); await page.waitForTimeout(400)
        const f1 = await view(), b8 = await lastBridge(page)
        PL.step(f1.focus === 'true' && !f1.list && !f1.top && !f1.insp.shown && f1.deskW === f1.viewW && b8.script.focus_mode === true && (await page.evaluate(() => window.__appKeys.length)) === appKeys0,
          `${at}: Ctrl+Shift+D: focus mode shows only the page (desk ${f1.deskW} px of ${f1.viewW}); Hermes saw no key; the agent reads focus_mode ${b8.script.focus_mode}`)
        await PL.shot('script-write-focus-1600')
        await page.keyboard.press('Escape'); await page.waitForTimeout(300)
        const f2 = await view()
        PL.step(f2.focus === 'false' && f2.list && f2.top && f2.insp.shown, `${at}: Esc leaves focus mode (list, toolbar and inspector back)`)
        const a4 = await agent('script_focus_mode', { on: true }), f3 = await view()
        await agent('script_focus_mode', { on: false })
        PL.step(a4 && a4.ok && f3.focus === 'true', `${at}: the agent's script_focus_mode {on: true} is the same switch (${f3.focus})`)

        // 2. script.changed: Hermes rewrites scene 3 (QUAY) while the caret is in scene 1.
        const reads0 = (await calls('/projects/script/read')).length
        const r0 = await realRead()
        const hw = await hermes('/projects/script/scene/write', { scene: ids[2], text: 'EXT. QUAY - DAY\n\nThe boat pulls away. Hermes wrote this.', expected_revision: r0.revision })
        const t0 = Date.now()
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => /Hermes wrote this/.test(document.querySelector(s + '.cm-content').innerText), SS, { timeout: 3000 }).catch(() => {})
        const landed = Date.now() - t0, v5 = await view()
        PL.step(hw.saved && /Hermes wrote this/.test(v5.text) && landed < 1000 && (await calls('/projects/script/read')).length > reads0,
          `${at}: Hermes' scene write reaches the open editor on script.changed in ${landed} ms (push mode, the poll is 30 s)`)
        await page.keyboard.press('Control+z'); await page.waitForTimeout(300)
        const v6 = await view()
        PL.step(!/Hermes wrote this/.test(v6.text) && /The boat pulls away\./.test(v6.text), `${at}: Hermes' change is one undo step (Ctrl+Z takes exactly it back)`)
        await page.keyboard.press('Control+y'); await page.waitForTimeout(1600)
        // Hermes adds a scene after scene 1: list and page show it (the editor reads the script again).
        const r1 = await realRead()
        const add = await hermes('/projects/script/scene/add', { text: 'INT. LIGHTHOUSE - NIGHT\n\nThe beam turns.', expected_revision: r1.revision, at: { after: ids[0] } })
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => /LIGHTHOUSE/.test(document.querySelector(s + '.cm-content').innerText), SS, { timeout: 3000 }).catch(() => {})
        await page.waitForTimeout(300)
        const v7 = await view()
        PL.step(add.saved && v7.rows.some(r => r.id === add.scene && /LIGHTHOUSE/.test(r.head)) && v7.text.indexOf('LIGHTHOUSE') > v7.text.indexOf('EXT. HARBOUR') && v7.text.indexOf('LIGHTHOUSE') < v7.text.indexOf('EXT. QUAY'),
          `${at}: a scene Hermes adds after scene 1 appears in the list and on the page in its place`)
        // The artist's own write announces too, but does not bounce: the editor does not read it in again.
        const structured = async () => (await calls('/projects/script/read')).filter(c => c.body.view === 'structured').length
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`); await page.waitForTimeout(200)
        const sr0 = await structured(), em0 = await page.evaluate(() => window.__sw.emitted.length)
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('End'); await page.keyboard.type(' Quiet.')
        await page.waitForTimeout(2600)
        const own = await page.evaluate(n => window.__sw.emitted.slice(n), em0)
        const ownWrite = (await calls('/projects/script/scene/write')).filter(c => 'text' in c.body).slice(-1)[0]
        const v8 = await view()
        PL.step(own.length >= 1 && own.every(e => e.by === 'artist') && own.some(e => e.scenes.includes(ids[0])) && ownWrite && ownWrite.body.by === 'artist' && /Quiet\./.test(ownWrite.body.text) && /Quiet\./.test(v8.text) && (await structured()) === sr0,
          `${at}: the artist's own autosave announces script.changed (by artist, scene 1) and does not bounce: the editor reads nothing in again (${(await structured()) - sr0} reads) ${JSON.stringify({ own, write: ownWrite && { by: ownWrite.body.by, scene: ownWrite.body.scene, text: ownWrite.body.text.slice(0, 40) }, page: /Quiet\./.test(v8.text), id: ids[0] })}`)

        // P3S-3 (SCR-052): a cue typed in full on a new Action line, then Tab = Parenthetical under it (SCHREIB-QOL §3:
        // Character + Tab -> Parenthetical), never a second Character line ("softly" must not become the cue SOFTLY).
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[2]}"]`)
        await page.waitForFunction(s => document.activeElement && document.activeElement.closest(s + '.cm-content'), SS, { timeout: 3000 }).catch(() => {})
        await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('MARA'); await page.keyboard.press('Tab'); await page.keyboard.type('softly')
        await page.waitForFunction(s => [...document.querySelectorAll(s + '.cm-line')].some(l => /softly/i.test(l.textContent)), SS, { timeout: 3000 }).catch(() => {})
        const cueTab = await page.evaluate(s => { const ls = [...document.querySelectorAll(s + '.cm-line')]; const k = ls.findIndex(l => /softly/i.test(l.textContent)); const own = l => [...l.childNodes].filter(c => !(c.classList && c.classList.contains('sp-hint'))).map(c => c.textContent).join(''); const at = i => (ls[i] ? { text: own(ls[i]), el: ls[i].dataset.el || null } : null); return { cue: at(k - 1), next: at(k) } }, SS)
        await page.keyboard.press('Enter'); await page.keyboard.type('We wait.')
        await page.waitForFunction(() => window.__sw.calls.some(c => c.url === '/projects/script/scene/write' && /MARA\n\(softly\)\nWe wait\./.test(c.body.text || '')), null, { timeout: 6000 }).catch(() => {})
        const cueSaved = (await calls('/projects/script/scene/write')).filter(c => /We wait\./.test(c.body.text || '')).slice(-1)[0]
        PL.step(Boolean(cueTab.cue && cueTab.cue.text === 'MARA' && cueTab.cue.el === 'character' && cueTab.next && cueTab.next.text === '(softly)' && cueTab.next.el === 'parenthetical' && cueSaved && /\nMARA\n\(softly\)\nWe wait\.$/.test(cueSaved.body.text)),
          `${at}: P3S-3: MARA + Tab + "softly" on a new line = cue MARA with the Parenthetical (softly) under it, saved as MARA/(softly)/We wait. ${JSON.stringify({ cueTab, saved: cueSaved && cueSaved.body.text.slice(-40) })}`)

        // P3S-10 Script (SCR-053): Hermes rewrites the scene the caret is in (page open, editor focused, nothing unsaved):
        // the page shows it within 2 s without a reload. Then with an unsaved edit of the hand: both kept (the 409 path).
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`)
        await page.waitForFunction(s => document.activeElement && document.activeElement.closest(s + '.cm-content'), SS, { timeout: 3000 }).catch(() => {})
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('End')
        let caretIn = null
        for (let k = 0; k < 40 && caretIn !== ids[0]; k++) { caretIn = (await lastBridge(page)).script.current_scene; if (caretIn !== ids[0]) await page.waitForFunction(() => true, null, { polling: 50, timeout: 200 }).catch(() => {}) }
        const rh = await realRead(), hereText = rh.state.scenes[ids[0]].text
        const hw2 = await hermes('/projects/script/scene/write', { scene: ids[0], text: hereText + '\n\nThe gulls settle. Hermes, live.', expected_revision: rh.revision })
        const th = Date.now()
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => /Hermes, live\./.test(document.querySelector(s + '.cm-content').innerText), SS, { timeout: 4000 }).catch(() => {})
        const hereMs = Date.now() - th
        const hv = await page.evaluate(s => ({ text: document.querySelector(s + '.cm-content').innerText, focus: Boolean(document.activeElement && document.activeElement.closest(s + '.cm-content')), reloads: 0 }), SS)
        PL.step(hw2.saved && caretIn === ids[0] && hv.focus && /Hermes, live\./.test(hv.text) && hereMs < 2000,
          `${at}: P3S-10: Hermes' write to the scene under the caret (editor focused, nothing unsaved) shows on the open page in ${hereMs} ms (< 2000) ${JSON.stringify({ saved: hw2.saved, focus: hv.focus, caretIn: caretIn === ids[0] })}`)
        await page.keyboard.type(' Mine.')
        const rk = await realRead()
        const hw3 = await hermes('/projects/script/scene/write', { scene: ids[0], text: rk.state.scenes[ids[0]].text.replace('Hermes, live.', 'Hermes, again.'), expected_revision: rk.revision })
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => /yours kept/.test((document.querySelector(s + '.sp-status') || {}).textContent || ''), SS, { timeout: 4000 }).catch(() => {})
        const both = await page.evaluate(s => ({ text: document.querySelector(s + '.cm-content').innerText, status: (document.querySelector(s + '.sp-status') || {}).textContent || '' }), SS)
        const storedNow = (await realRead()).state.scenes[ids[0]].text
        PL.step(hw3.saved && /Mine\./.test(both.text) && /Hermes, again\./.test(storedNow) && !/Mine\./.test(storedNow) && /Hermes changed this scene/.test(both.status),
          `${at}: P3S-10: an unsaved edit of the hand meeting a Hermes write keeps both: the page keeps "Mine.", the store keeps Hermes', the line offers the choice ${JSON.stringify({ status: both.status })}`)
        await page.click(SS + '.sp-status button').catch(() => {})
        await page.waitForFunction(s => !/yours kept/.test((document.querySelector(s + '.sp-status') || {}).textContent || ''), SS, { timeout: 3000 }).catch(() => {})
        // Back to the scene as it was, so the page measurements below see the seeded script.
        const rb = await realRead()
        await hermes('/projects/script/scene/write', { scene: ids[0], text: hereText, expected_revision: rb.revision })
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => !/Hermes, (live|again)\./.test(document.querySelector(s + '.cm-content').innerText), SS, { timeout: 4000 }).catch(() => {})

        // p5-scr SCR-011 (charter decision 3): Fountain emphasis renders while typing. **bold**, *italic*,
        // _underline_ show styled at once; markers and escape backslashes are hidden off the caret line and
        // visible on it; a lone * stays text; the PDF prints the same runs in Courier-Bold/Oblique.
        const EMPH = 'Steam rises. **BOLD** and *it* here, _under_; a lone * stays, \\*so\\* does this.'
        const rq = await realRead()
        const quayText = rq.state.scenes[ids[2]].text
        await hermes('/projects/script/scene/write', { scene: ids[2], text: 'EXT. QUAY - DAY\n\n' + EMPH, expected_revision: rq.revision })
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => [...document.querySelectorAll(s + '.cm-line')].some(l => /Steam rises/.test(l.textContent)), SS, { timeout: 4000 }).catch(() => {})
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`)
        await page.waitForFunction(s => { const l = [...document.querySelectorAll(s + '.cm-line')].find(x => /Steam rises/.test(x.textContent)); return l && !/\*\*/.test(l.textContent) }, SS, { timeout: 3000 }).catch(() => {})
        const emLine = () => page.evaluate(s => {
          const l = [...document.querySelectorAll(s + '.cm-line')].find(x => /Steam rises/.test(x.textContent)); if (!l) return null
          const em = [...l.querySelectorAll('[data-em]')].map(e => ({ em: e.dataset.em, text: e.textContent, weight: getComputedStyle(e).fontWeight, style: getComputedStyle(e).fontStyle, deco: getComputedStyle(e).textDecorationLine }))
          // w14 (SCR-071): Hermes' write shows the replaced text struck before the new text; it is no document text.
          const own = l.cloneNode(true); for (const o of own.querySelectorAll('[data-testid="script-change-old"]')) o.remove()
          return { text: own.textContent, em, struck: [...l.querySelectorAll('[data-testid="script-change-old"]')].map(e => e.textContent) }
        }, SS)
        const off = await emLine()
        const find = (o, k) => o && o.em.find(e => e.em === k)
        PL.step(Boolean(off && off.text === 'Steam rises. BOLD and it here, under; a lone * stays, *so* does this.' && find(off, 'b').text === 'BOLD' && Number(find(off, 'b').weight) >= 700
          && find(off, 'i').text === 'it' && find(off, 'i').style === 'italic' && find(off, 'u').text === 'under' && /underline/.test(find(off, 'u').deco)),
          `${at}: SCR-011: **BOLD**, *it*, _under_ render bold, italic, underlined without markers off the caret line; a lone * stays, \* prints * ${JSON.stringify(off)}`)
        await page.click(SS + '.cm-line:has([data-em="b"])')
        await page.waitForFunction(s => { const l = [...document.querySelectorAll(s + '.cm-line')].find(x => /Steam rises/.test(x.textContent)); return l && /\*\*BOLD\*\*/.test(l.textContent) }, SS, { timeout: 3000 }).catch(() => {})
        const on = await emLine()
        PL.step(Boolean(on && on.text === EMPH && find(on, 'b') && find(on, 'b').text === 'BOLD'),
          `${at}: SCR-011: on the caret line the markers are visible and editable, the text stays styled ${JSON.stringify(on && on.text)}`)
        await page.keyboard.press('End'); await page.keyboard.type(' **NOW**')
        await page.click(SS + `[data-testid="script-scene"][data-id="${ids[0]}"]`)
        await page.waitForFunction(s => [...document.querySelectorAll(s + '.cm-line [data-em="b"]')].some(e => e.textContent === 'NOW'), SS, { timeout: 3000 }).catch(() => {})
        const typed = await emLine()
        PL.step(Boolean(typed && typed.em.some(e => e.em === 'b' && e.text === 'NOW') && !/\*\*/.test(typed.text)),
          `${at}: SCR-011: typed **NOW** is bold at once and its stars hide once the caret leaves the line ${JSON.stringify(typed && typed.em)}`)
        await page.waitForFunction(() => window.__sw.calls.some(c => c.url === '/projects/script/scene/write' && /\*\*NOW\*\*/.test(c.body.text || '')), null, { timeout: 6000 }).catch(() => {})
        await scriptBar(page, SS).open('export')
        await page.waitForSelector(SS + '[data-testid="script-export-menu"] [data-format="pdf"]', { timeout: 3000 }).catch(() => {})
        const exportsBefore = (await calls('/projects/script/export')).length
        await page.click(SS + '[data-testid="script-export-menu"] [data-format="pdf"]')
        await page.waitForFunction(n => window.__sw.calls.filter(c => c.url === '/projects/script/export').length > n, exportsBefore, { timeout: 4000 }).catch(() => {})
        await page.waitForFunction(s => /PDF exported/.test((document.querySelector(s + '[data-testid="script-export-note"]') || {}).textContent || ''), SS, { timeout: 4000 }).catch(() => {})
        const re = await realRead()
        const pdfFile = path.join(scr, 'exports', `script-r${re.revision}.pdf`)
        const streams = fs.existsSync(pdfFile) ? [...fs.readFileSync(pdfFile).toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m => require('zlib').inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')).join('\n') : ''
        PL.step(/\/F3 12 Tf [\d.]+ [\d.]+ Td \(BOLD\) Tj/.test(streams) && /\/F2 12 Tf [\d.]+ [\d.]+ Td \(it\) Tj/.test(streams) && /\/F3 12 Tf [\d.]+ [\d.]+ Td \(NOW\) Tj/.test(streams) && !/\*\*/.test(streams) && /\(stays, \*so\* does this\.|\*so\* does this\./.test(streams),
          `${at}: SCR-011: the PDF exported from the page prints BOLD and NOW in Courier-Bold, it in Courier-Oblique, no ** (${pdfFile.split(/[\/]/).pop()})`)
        const rr = await realRead()
        await hermes('/projects/script/scene/write', { scene: ids[2], text: quayText, expected_revision: rr.revision })
        await page.evaluate(() => window.__swEmit())
        await page.waitForFunction(s => ![...document.querySelectorAll(s + '.cm-line')].some(l => /Steam rises/.test(l.textContent)), SS, { timeout: 4000 }).catch(() => {})

        // 3. Export PDF from the page: the file and its page count = derived.pages.total.
        await scriptBar(page, SS).open('export'); await page.waitForTimeout(150)
        await page.click(SS + '[data-testid="script-export-menu"] [data-format="pdf"]'); await page.waitForTimeout(900)
        const ex = (await calls('/projects/script/export')).slice(-1)[0], r2 = await realRead()
        const note = await page.evaluate(s => (document.querySelector(s + '[data-testid="script-export-note"]') || {}).textContent || '', SS)
        const file = path.join(scr, 'exports', `script-r${r2.revision}.pdf`)
        const head = fs.existsSync(file) ? fs.readFileSync(file).subarray(0, 8).toString('latin1') : ''
        PL.step(ex && ex.body.format === 'pdf' && head === '%PDF-1.4' && note === `PDF exported · ${r2.derived.pages.total} pages`,
          `${at}: Export… PDF writes exports/script/script-r${r2.revision}.pdf (%PDF-1.4) and says its ${r2.derived.pages.total} pages = derived.pages.total ("${note}")`)
        const a5 = await agent('script_export', { format: 'pdf' })
        PL.step(a5 && a5.ok && a5.applied.pages === r2.derived.pages.total && a5.applied.file === `exports/script/script-r${r2.revision}.pdf`, `${at}: the agent's script_export {format: pdf} answers the same file and pages ${JSON.stringify(a5 && a5.applied)}`)
      }

      // 4. The page measured: Courier >= 12 px, the 60-character lines and page breaks of pages.py.
      if (W === '496') {
        await page.keyboard.press('Escape').catch(() => {}); await page.click(SS + '[data-testid="script-show-scenes"]').catch(() => {}); await page.waitForTimeout(200)
        const g = await page.evaluate(s => { const l = document.querySelector(s + '.fss2-scenes').getBoundingClientRect(); const top = document.querySelector(s + '[data-testid="script-toolbar"]').getBoundingClientRect(); const v = document.querySelector(s + '[data-testid="script-view"]').getBoundingClientRect(); return { gap: Math.round(l.top - top.bottom), left: Math.round(l.left - v.left), w: Math.round(l.width), of: Math.round(v.width) } }, SS)
        PL.step(g.gap === 0 && g.left === 0 && g.w <= Math.round(g.of * 0.86), `${at} 496: Scenes opens the list as a drawer flush under the toolbar at the left (${JSON.stringify(g)})`)
      }
      const measure = () => page.evaluate(([s, long]) => {
        const content = document.querySelector(s + '.cm-content'), cs = getComputedStyle(content)
        const font = parseFloat(cs.fontSize)
        const probe = document.createElement('span'); probe.textContent = 'x'.repeat(60); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit'
        content.appendChild(probe); const ch = probe.getBoundingClientRect().width / 60; probe.remove()
        const line = [...content.querySelectorAll('.cm-line')].find(l => l.textContent.startsWith(long))
        const said = line ? line.textContent : ''
        const lines = line ? Math.round((line.getBoundingClientRect().height - parseFloat(getComputedStyle(line).paddingTop)) / font) : null
        const sc = content.closest('.cm-scroller')
        return { said, font, ch: +ch.toFixed(3), ml: +parseFloat(cs.paddingLeft).toFixed(1), mr: +parseFloat(cs.paddingRight).toFixed(1), text: +(content.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)).toFixed(1), lines, breaks: document.querySelectorAll(s + '.sp-break').length, scrollW: sc.scrollWidth, clientW: sc.clientWidth, family: cs.fontFamily }
      }, [SS, LONG])
      const m = await measure(), wrap = await py('wrap', { text: m.said || LONG, cpl: 60 }), r3 = await realRead()
      PL.step(m.font >= 12 && Math.abs(m.text - 60 * m.ch) <= 1 && m.lines === wrap.lines.length && m.breaks === r3.derived.pages.total - 1 && m.scrollW <= m.clientW && /Courier/.test(m.family) && (W === '1600' ? m.font === 16 && Math.abs(m.ml - 15 * m.ch) < 1 : m.font === 12 && m.ml < 15 * m.ch && m.ml >= 2 * m.ch - 0.5 && m.mr >= 2 * m.ch - 0.5 && m.ml >= m.mr - 0.5), // p5d-scr decision 15: the margins shrink to 2ch paper each (was: left:right > 1.4 down to 0)
        `${at} ${W}: Courier ${m.font} px (>= 12), text block 60ch = ${m.text} px, margins L ${m.ml} / R ${m.mr} px, the long action line wraps into ${m.lines} lines = pages.wrap ${wrap.lines.length}, ${m.breaks} page breaks = derived ${r3.derived.pages.total - 1}, no horizontal scroll (${m.scrollW}/${m.clientW})`)
      if (W === '496') {
        // Below 60ch + margin room: the font stays 12 px, margins keep 2ch of paper (p5d-scr decision 15; was 0) and the page scrolls sideways.
        await setSize(PL, { tag: '400', w: 400, h: 790, frame: { w: 400, h: 790 } })
        await page.evaluate(() => { const p = document.getElementById('page'); p.style.flexBasis = '400px'; p.style.width = '400px' })
        await page.waitForTimeout(400)
        const m4 = await measure()
        void m4.said
        PL.step(m4.font === 12 && Math.abs(m4.ml - 2 * m4.ch) < 0.5 && Math.abs(m4.mr - 2 * m4.ch) < 0.5 && m4.scrollW > m4.clientW && m4.lines === wrap.lines.length, `${at} 400: below that the font stays 12 px, margins 2ch (${m4.ml}/${m4.mr}), lines unchanged (${m4.lines}) and only now the page scrolls sideways (${m4.scrollW} > ${m4.clientW})`)
        await page.evaluate(() => { const p = document.getElementById('page'); p.style.flexBasis = '496px'; p.style.width = '496px' })
        await setSize(PL, size); await page.waitForTimeout(300)
      }

      // w12 M-146/M-152: the selected scene and the pressed Shots toggle = the Hermes selection (--fw-sel-bg + --fw-sel-shadow,
      // no accent tint, no border colour); the inspector tab Scene = Hermes TextTab (text primary + 2 px inset underline currentColor 40 %, w12-look2);
      // the scene numbers under the page are plain text under their frame (no chip, no fill).
      const optics = () => page.evaluate(s => {
        const root = document.querySelector(s + '[data-testid="script-shell"]'); if (!root) return null
        const probe = css => { const p = document.createElement('span'); p.style.cssText = 'position:absolute;width:1px;height:1px;' + css; root.appendChild(p); const c = getComputedStyle(p); const o = { bg: c.backgroundColor, sh: c.boxShadow, color: c.color }; p.remove(); return o }
        const SELCSS = 'position:absolute;width:1px;height:1px;pointer-events:none;background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent));color:var(--ui-text-primary)'
        const want = probe('background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent));color:var(--ui-text-primary)')
        const sec = probe('color:var(--ui-text-secondary)').color
        const sel = e => { if (!e) return null; const p = document.createElement('span'); p.style.cssText = SELCSS; e.parentElement.appendChild(p); const w = getComputedStyle(p), c = getComputedStyle(e); const o = { bg: c.backgroundColor, sh: c.boxShadow, color: c.color, border: c.borderTopWidth === '0px' ? 'none' : c.borderTopColor, want: w.backgroundColor, wantSh: w.boxShadow, wantColor: w.color }; p.remove(); return o }
        // The probe sits beside the measured element, so the selection tokens resolve in the same scope.
        const isSel = o => Boolean(o && o.bg === o.want && o.sh === o.wantSh && o.color === o.wantColor && /^(none|rgba\(0, 0, 0, 0\))$/.test(o.border))
        const A = x => { const m = /\/\s*([\d.]+)\)$/.exec(x) || /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(x); return m ? Number(m[1]) : 1 }
        const tabE = root.querySelector('[data-testid="script-insp-tab-scene"]'), tc = tabE && getComputedStyle(tabE)
        const tu = tc && /^(rgba?\([^)]*\)|color\([^)]*\)) 0px -2px 0px 0px inset$/.exec(tc.boxShadow)
        const tab = tc && { on: tabE.getAttribute('aria-selected'), color: tc.color, line: tc.textDecorationLine, ratio: tu ? Math.round(A(tu[1]) / A(tc.color) * 100) / 100 : null, bg: tc.backgroundColor, sh: tc.boxShadow, bw: tc.borderTopWidth }
        const scene = sel(root.querySelector('[data-testid="script-scene"].is-on')), shots = sel(root.querySelector('[data-testid="script-shots-toggle"][aria-checked="true"]'))
        const nums = [...root.querySelectorAll('[data-testid="script-strip-cell"]')].map(c => { const n = c.querySelector('.fss2-strip-num'), f = c.querySelector('.fss2-strip-frame'); const cs = getComputedStyle(n); return { n: n.textContent, bg: cs.backgroundColor, color: cs.color, below: Math.round(n.getBoundingClientRect().top - f.getBoundingClientRect().bottom) } })
        const ROWCSS = 'position:absolute;width:1px;height:1px;pointer-events:none;background:var(--fw-row-sel)'
        const isRow = (o, el) => { if (!o || !el) return false; const p = document.createElement('span'); p.style.cssText = ROWCSS; el.parentElement.appendChild(p); const w = getComputedStyle(p).backgroundColor; p.remove(); return o.bg === w && o.sh === 'none' && o.color === o.wantColor && /^(none|rgba\(0, 0, 0, 0\))$/.test(o.border) }
        // w12-look2 (decision 4): the selected scene is a list row: --fw-row-sel, no shadow, text primary.
        return { scene, sceneOk: isRow(scene, root.querySelector('[data-testid="script-scene"].is-on')), shots, shotsOk: (() => { const el = root.querySelector('[data-testid="script-shots-toggle"][aria-checked="true"]'); if (!shots || !el) return false; return (el.querySelector('.fss2-check') || {}).textContent === '\u2713' && shots.bg === 'rgba(0, 0, 0, 0)' && shots.sh === 'none' && shots.color === shots.wantColor && /^(none|rgba\(0, 0, 0, 0\))$/.test(shots.border) })(), tab, tabOk: Boolean(tab && tab.on === 'true' && tab.color === want.color && tab.line === 'none' && tab.ratio !== null && Math.abs(tab.ratio - 0.40) < 0.02 && tab.bg === 'rgba(0, 0, 0, 0)' && tab.bw === '0px'),
          nums: nums.slice(0, 4), numsOk: nums.length > 0 && nums.every(x => x.bg === 'rgba(0, 0, 0, 0)' && x.color === sec && x.below >= 0) }
      }, SS)
      // p5b-scr: Shots is a checked entry of the View menu (open for the measurement; a click elsewhere closes it).
      for (const mode of ['dark', 'light']) {
        await scriptBar(page, SS).open('view')
        await page.waitForSelector(SS + '[data-testid="script-view-menu"]')
        await theme(page, mode); await page.waitForTimeout(200)
        const a = await audit(page, SS + '[data-testid="script-shell"]')
        PL.step(a && a.lowC.length === 0 && a.small.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `${at} ${W} ${mode}: text ${JSON.stringify(a && a.sizes)} px, contrast >= 4.5:1 (lowest ${a && a.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(a && { low: a.lowC.slice(0, 4), ctl: a.lowCtl.slice(0, 4), round: a.roundCtl })}`)
        const op = await optics()
        PL.step(op && op.sceneOk && op.shotsOk && (W === '496' || op.tabOk), `${at} ${W} ${mode}: M-146 + w12-look2: selected scene = selected row (--fw-row-sel), Shots on = View menu entry checked (✓, no fill, no accent); inspector tab Scene = TextTab ${JSON.stringify(op && { scene: op.scene, shots: op.shots, tab: op.tab })}`)
        PL.step(op && op.numsOk, `${at} ${W} ${mode}: M-152: the scene numbers under the page are plain secondary text under their frame, no chip ${JSON.stringify(op && op.nums)}`)
        await PL.shot(`script-write-${W}-${mode}`)
        if (W === '496') {
          await page.click(SS + '[data-testid="script-show-scene"]'); await page.waitForTimeout(250)
          const d = await page.evaluate(s => { const i = document.querySelector(s + '[data-testid="script-inspector"]').getBoundingClientRect(); const v = document.querySelector(s + '[data-testid="script-view"]').getBoundingClientRect(); const top = document.querySelector(s + '[data-testid="script-toolbar"]').getBoundingClientRect(); const desk = document.querySelector(s + '.fss2-desk').getBoundingClientRect(); return { w: Math.round(i.width), of: Math.round(v.width), gap: Math.round(i.top - top.bottom), right: Math.round(v.right - i.right), bottom: Math.round(desk.bottom - i.bottom) } }, SS)
          const a2 = await audit(page, SS + '[data-testid="script-shell"]')
          PL.step(d.w > 0 && d.w <= Math.round(d.of * 0.86) && d.gap === 0 && d.right === 0 && d.bottom === 0 && a2.lowC.length === 0 && a2.lowCtl.length === 0, `${at} 496 ${mode}: Scene opens the inspector as a drawer over the page (${d.w} of ${d.of} px, flush under the toolbar and to the right: ${JSON.stringify(d)}), AA, controls >= 24 px`)
          await PL.shot(`script-write-496-${mode}-scene`)
          await page.click(SS + '[data-testid="script-show-scene"]'); await page.waitForTimeout(150)
        }
      }
      await theme(page, 'dark')
    }
    const errs = PL.errors.filter(e => /script|codemirror|cm-/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__swDrain ? window.__swDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
