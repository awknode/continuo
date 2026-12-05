'use strict'
// Film Suite page-live section P12Script (lane p12-scr; run alone with --only P12Script).
// Against the REAL script modules (checks/lib/script-backend.py), like P5dScript.
// 1. SCR-013, the element-flow table of SCHREIB-QOL part 3 (FD, Arc, WriterDuet, OpenDraft majority; owner decision 6:
//    Dialogue + Enter = Character with the guessed partner grey, Enter on that cue = Action). Every row is typed by hand
//    at the end of a paragraph with text (7 elements x Enter and Tab), the empty-line rules, Shift+Enter and a cue typed
//    on an Action line + Tab; each asserts the element of the caret line (the line's data-el, the bar's Element field and
//    the element Hermes reads in the published suite state).
// 2. SCR-003/SCR-057, the strip is the screenplay order with width by page length (Scrite structure strip, scene width
//    by length; the design notes), fitted to the pane as SCR-061 (owner-accepted): a
//    3-page scene is three times a 1-page scene (+-1 px), every cell above 24 px at one common px-per-eighth, only cells
//    under 24 px clamped; at 1600 every cell fits without scrolling; no timecode, no playhead; Ctrl+click selects two cells (neutral selection, never accent), a
//    drag of one moves both together in the text (real backend order), Undo restores the order in one step.
// 3. SCR-012, the toolbar as board E21 (+ charter decision 5, the Image fw-bar idiom; one element switcher with chevron
//    and tooltip, OpenDraft Toolbar.tsx:1039-1070): "Script" 600 primary, the title regular weight in the muted tier (also
//    a **bold** title), text only on the Element field and the document actions (Import…, Export, View), never a word
//    button for Scenes/Undo/Redo/Focus/Inspector; one Element field with chevron; frames only on the value field; then a
//    width sweep 496-1920 px (40 px steps) + the artist's split tile 856, dark and light: no control label clipped, no
//    control overlaps another or leaves the 36 px bar, no horizontal scroll of the bar or the page.
// 4. SCR-069/SCR-060, scene numbers like Final Draft (Scene Numbers, "Keep Existing Numbers" -> 3A): at the artist's
//    split width 856 the writer opens More (the View items) -> Lock scene numbers by hand; Hermes reads numbers_locked;
//    a heading typed between 3 and 4 is saved as scene 3A and the sheet draws "3A" left and right of it; the backend's
//    Fountain export keeps #3A#.
// No fixed waits: every step waits for two animation frames and the published state.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'

// Scenes of 1/8, 1 and 3 pages (8/8, 24/8: the real page engine's eighths), then a scene with MARA and JONAS talking.
const lines = n => Array.from({ length: n }, (_, k) => `Line ${k} of the scene.\n\n`).join('')
const SCRIPT = 'Title: Strip\n\n' +
  'INT. ROOM ONE - DAY\n\n' + lines(1) +
  'INT. ROOM TWO - DAY\n\n' + lines(26) +
  'INT. ROOM THREE - DAY\n\n' + lines(80) +
  'EXT. HARBOUR - DAWN\n\nThe boat sits at the quay.\n\nMARA\nYou kept the boat.\n\nJONAS\nSomeone had to.\n\n'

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

function P12_SCRIPT() {
  const base = window.fakeRest
  window.__p12 = { calls: [], pending: new Set(), off: false }
  window.__p12Emit = async () => { if (window.__p12.off) return; for (const e of await window.__p12Events()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __p12Drain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p12Emit()).catch(() => null).finally(() => window.__p12.pending.delete(p)); window.__p12.pending.add(p) }
  window.__p12Drain = async () => { window.__p12.off = true; while (window.__p12.pending.size) await Promise.all([...window.__p12.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p12.calls.push({ url, body })
    const out = await window.__p12Call(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

/** The caret line (runs in the page): its element, its own text (without hint/ghost widgets), whether a grey
 *  guessed cue shows on it, the bar's Element field and the number of lines. */
function CARET(s) {
  const sel = getSelection()
  const node = sel && sel.anchorNode
  const el = node ? (node.nodeType === 1 ? node : node.parentElement) : null
  const line = el && el.closest(s + '.cm-line') ? el.closest('.cm-line') : null
  const own = l => [...l.childNodes].filter(c => !(c.classList && (c.classList.contains('sp-hint') || c.classList.contains('sp-ghost') || c.classList.contains('sp-auto-contd') || c.classList.contains('sp-snum')))).map(c => c.textContent).join('')
  const ghost = line ? line.querySelector('.sp-ghost') : null
  const all = [...document.querySelectorAll(s + '.cm-content .cm-line')]
  const k = line ? all.indexOf(line) : -1
  return {
    el: line ? line.dataset.el || null : null, text: line ? own(line).replace(/\u200b/g, '') : null, ghost: ghost ? ghost.textContent : null,
    prev: k > 0 ? { el: all[k - 1].dataset.el || null, text: own(all[k - 1]) } : null,
    bar: (document.querySelector(s + '[data-testid="script-element"]') || {}).dataset?.element || null, n: all.length
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P12Script'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p12-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__p12Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p12Events', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async (size, text = SCRIPT) => {
    const PROJECT = { project_id: 'prj_' + 'fedcba9876'[n++].repeat(32), name: 'Strip', revision: 1 }
    const reset = await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: text })
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P12_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 520 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    return reset
  }
  const caret = async () => { await frames(); return page.evaluate(CARET, SS) }
  /** The element Hermes reads (the last published suite state) once it equals `want` (or the last one after 3 s). */
  const published = async want => {
    await until(w => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.element === w) }, want, 3000)
    return page.evaluate(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script ? l.script.element : null })
  }
  const DIGIT = { heading: 1, action: 2, character: 3, parenthetical: 4, dialogue: 5, transition: 6, shot: 7 }
  /** A fresh paragraph of `type` at the end of the script with `text` typed into it (caret at its end). */
  const paragraph = async (type, text) => {
    await page.click(SS + '.cm-content')
    await page.keyboard.press('Control+End')
    let c = await caret()
    if (c.text && c.text.trim()) { await page.keyboard.press('Enter'); c = await caret() } // a blank "()" + Enter = an empty Action line
    if (c.el !== type) await page.keyboard.press(`Alt+Digit${DIGIT[type]}`)
    // Alt+4 leaves "()" with the caret inside: the words go between the brackets, End puts the caret after ")".
    if (text) await page.keyboard.type(type === 'parenthetical' ? text.replace(/^\(|\)$/g, '') : text)
    if (type === 'parenthetical') await page.keyboard.press('End')
    return caret()
  }
  /** Two speakers before the next dialogue (the guessed partner needs someone to answer): JONAS "Go.", then MARA. */
  const exchange = async () => {
    await paragraph('character', 'JONAS'); await page.keyboard.press('Enter'); await page.keyboard.type('Go.')
    await paragraph('character', 'MARA'); await page.keyboard.press('Enter')
  }
  try {
    await open({ tag: 'flow', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } })
    await theme(page, 'dark')
    // ---- 1. The flow table (SCHREIB-QOL part 3), at the end of a paragraph with text.
    const TABLE = [
      // [element, text, key, next element, extra check]
      ['heading', 'INT. DOCK - NIGHT', 'Enter', 'action'],
      ['heading', 'INT. DOCK - NIGHT', 'Tab', 'action'],
      ['action', 'She waits.', 'Enter', 'action'],
      ['action', 'She waits.', 'Tab', 'character'],
      ['character', 'MARA', 'Enter', 'dialogue'],
      ['character', 'MARA', 'Tab', 'parenthetical'],
      ['parenthetical', '(softly)', 'Enter', 'dialogue'],
      ['parenthetical', '(softly)', 'Tab', 'dialogue'],
      ['dialogue', 'Not now.', 'Enter', 'character', 'ghost'],
      ['dialogue', 'Not now.', 'Tab', 'parenthetical'],
      ['transition', 'CUT TO:', 'Enter', 'heading'],
      ['transition', 'CUT TO:', 'Tab', 'heading'],
      ['shot', 'CLOSE ON THE ROPE', 'Enter', 'action'],
      ['shot', 'CLOSE ON THE ROPE', 'Tab', 'shot', 'stay']
    ]
    for (const [type, text, key, want, extra] of TABLE) {
      if (extra === 'ghost') await exchange()
      const before = await paragraph(type, text)
      await page.keyboard.press(key)
      const c = await caret()
      const hermes = await published(want)
      const newLine = c.n === before.n + 1 && c.prev && c.prev.text === before.text && c.prev.el === type
      const ok = before.el === type && before.text === text && c.el === want && c.bar === want && hermes === want &&
        (extra === 'stay' ? c.n === before.n && c.text === text : newLine) && (extra === 'ghost' ? Boolean(c.ghost) && c.text === '' : true)
      PL.step(ok, `${at} flow: ${type} "${text}" + ${key} -> ${want}${extra === 'ghost' ? ' (empty cue, the guessed partner grey)' : ''}${extra === 'stay' ? ' (no next element, the line stays)' : ''}: line ${c.el}, bar ${c.bar}, Hermes ${hermes} ${JSON.stringify({ before, after: c })}`)
    }
    // A second Enter on the guessed cue = Action (owner decision 6).
    await exchange()
    await paragraph('dialogue', 'Not now.')
    await page.keyboard.press('Enter')
    const cue = await caret()
    await page.keyboard.press('Enter')
    const cue2 = await caret()
    PL.step(Boolean(cue.ghost) && cue2.el === 'action' && cue2.n === cue.n && cue2.text === '' && cue2.bar === 'action' && (await published('action')) === 'action', `${at} flow: dialogue + Enter + Enter on the guessed cue "${cue.ghost}" -> the same line becomes Action ${JSON.stringify({ cue, cue2 })}`)
    // Empty lines: Tab on an empty Action -> Character, Tab on an empty Character -> Action, Enter on an empty
    // Dialogue / Character -> Action (same line).
    for (const [type, key, want] of [['action', 'Tab', 'character'], ['character', 'Tab', 'action'], ['dialogue', 'Enter', 'action'], ['character', 'Enter', 'action']]) {
      await paragraph('action', 'Beat.') // the line before is no speech: no guessed cue on an empty Character
      const before = await paragraph(type, '')
      await page.keyboard.press(key)
      const c = await caret()
      PL.step(before.el === type && before.text === '' && c.el === want && c.n === before.n && c.text === '' && c.bar === want && (await published(want)) === want, `${at} flow: empty ${type} + ${key} -> ${want} on the same line ${JSON.stringify({ before, after: c })}`)
    }
    // Shift+Enter: a soft break inside the same element (Action, Dialogue).
    for (const [type, text] of [['action', 'She waits.'], ['dialogue', 'Not now.']]) {
      const before = await paragraph(type, text)
      await page.keyboard.press('Shift+Enter')
      const c = await caret()
      PL.step(c.el === type && c.n === before.n + 1 && c.text === '' && c.bar === type && (await published(type)) === type, `${at} flow: ${type} + Shift+Enter stays ${type} ${JSON.stringify({ before, after: c })}`)
      await page.keyboard.press('Backspace') // the soft break out again: the next paragraph starts on its own line
    }
    // A cue typed in full on an Action line + Tab = the Character line with its Parenthetical (never a second cue).
    {
      const before = await paragraph('action', 'MARA')
      await page.keyboard.press('Tab')
      const c = await caret()
      PL.step(c.el === 'parenthetical' && c.prev && c.prev.el === 'character' && c.prev.text === 'MARA' && c.bar === 'parenthetical' && (await published('parenthetical')) === 'parenthetical', `${at} flow: a typed cue MARA on an Action line + Tab -> Character MARA with a Parenthetical under it ${JSON.stringify({ before, after: c })}`)
    }
    await PL.shot('p12-script-flow-1600-dark')

    // ---- 2. The strip by page length, multi-select and move together.
    const reset = await open({ tag: 'strip', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } })
    const ids = reset.ids
    const strip = () => page.evaluate(s => {
      const st = document.querySelector(s + '[data-testid="script-strip"]'); if (!st) return null
      const cells = [...st.querySelectorAll('[data-testid="script-strip-cell"]')].map(c => { const r = c.getBoundingClientRect(); return { id: c.dataset.scene, e: Number(c.dataset.eighths), w: Math.round(r.width * 100) / 100, sel: c.dataset.selected === 'true', bg: getComputedStyle(c).backgroundColor } })
      return { cells, sw: st.scrollWidth, cw: st.clientWidth, text: st.textContent, clock: Boolean(st.querySelector('[data-testid*="playhead"],[class*="playhead"],[class*="timecode"]')) }
    }, SS)
    const paneTo = async (pw, ph) => { await page.evaluate(([w, h]) => { const p = document.getElementById('page'); p.style.flex = `0 0 ${w}px`; p.style.width = w + 'px'; p.style.height = h + 'px' }, [pw, ph]); await frames(); await frames() }
    /** Width by pages, fitted to the pane: every cell above 24 px at one px per eighth, only cells under 24 px clamped. */
    const fitted = sw => {
      const big = sw.cells.filter(c => c.w > 24.5)
      const per = big.length ? big.reduce((n, c) => n + c.w, 0) / big.reduce((n, c) => n + Math.max(1, c.e), 0) : 0
      return { per: Math.round(per * 100) / 100, off: big.filter(c => Math.abs(c.w - Math.max(1, c.e) * per) > 1).map(c => [c.e, c.w]), small: sw.cells.filter(c => c.w <= 24.5).every(c => Math.abs(c.w - 24) <= 0.5 && Math.max(1, c.e) * per < 24 + 0.5) }
    }
    const s1 = await strip()
    const w = s1 ? s1.cells.map(c => c.w) : []
    const f1 = s1 ? fitted(s1) : null
    PL.step(Boolean(s1) && s1.cells.length === 4 && JSON.stringify(s1.cells.slice(0, 3).map(c => c.e)) === '[1,8,24]' && Math.abs(w[2] - 3 * w[1]) <= 1 && f1.off.length === 0 && f1.small && s1.sw <= s1.cw,
      `${at} strip 1600: the 3-page scene is three times the 1-page scene (${w[2]} = 3 x ${w[1]} +-1), every cell above 24 px at ${f1 && f1.per} px per eighth (off ${JSON.stringify(f1 && f1.off)}), clamped only under 24 px, all in one row without scrolling (${s1 && s1.sw}/${s1 && s1.cw}) ${JSON.stringify(s1 && s1.cells.map(c => [c.e, c.w]))}`)
    for (const pw of [856, 496]) {
      await paneTo(pw, 790)
      const sw = await strip()
      const f = sw ? fitted(sw) : null
      PL.step(Boolean(sw) && Math.abs(sw.cells[2].w - 3 * sw.cells[1].w) <= 1 && f.off.length === 0 && f.small, `${at} strip ${pw}: still 3:1 (${sw && sw.cells[2].w} / ${sw && sw.cells[1].w}) and proportional above 24 px at ${f && f.per} px per eighth (off ${JSON.stringify(f && f.off)}) ${JSON.stringify(sw && sw.cells.map(c => [c.e, c.w]))}`)
    }
    await paneTo(1600, 1000)
    PL.step(Boolean(s1) && !s1.clock && !/\d+:\d\d/.test(s1.text), `${at} strip: no timecode and no playhead ${JSON.stringify(s1 && s1.text.slice(0, 80))}`)
    const cellSel = id => SS + `[data-testid="script-strip-cell"][data-scene="${id}"]`
    await page.click(cellSel(ids[0]))
    await page.click(cellSel(ids[1]), { modifiers: ['Control'] })
    await frames()
    const s2 = await strip()
    const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim())
    PL.step(Boolean(s2) && JSON.stringify(s2.cells.map(c => c.sel)) === '[true,true,false,false]' && s2.cells[0].bg !== s2.cells[2].bg, `${at} strip: Ctrl+click selects a second cell (two selected, neutral fill ${s2 && s2.cells[0].bg} vs ${s2 && s2.cells[2].bg}; accent ${accent} not used)`)
    const order = async () => (await request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body.state.order.filter(x => typeof x === 'string')
    const o0 = await order()
    const box = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: r.width, h: r.height } }, cellSel(ids[3]))
    await page.dragAndDrop(cellSel(ids[0]), cellSel(ids[3]), { targetPosition: { x: Math.max(1, box.w - 4), y: Math.round(box.h / 2) } })
    const wantMoved = JSON.stringify([ids[2], ids[3], ids[0], ids[1]])
    await until(([s, want]) => JSON.stringify([...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => c.dataset.scene)) === want, [SS, wantMoved])
    const o1 = await order()
    // The page's own order: the editor's scene list (CodeMirror renders only the lines in view, the long scene hides the rest).
    const pageText = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-scene"]')].map(r => r.textContent.replace(/\s+/g, ' ').trim()), SS)
    PL.step(JSON.stringify(o0) === JSON.stringify(ids) && JSON.stringify(o1) === wantMoved && /ROOM THREE/.test(pageText[0] || '') && /ROOM ONE/.test(pageText[2] || '') && /ROOM TWO/.test(pageText[3] || ''),
      `${at} strip: dragging one of two selected cells behind scene 4 moves both together in the text (order ${JSON.stringify(o0.map(x => ids.indexOf(x) + 1))} -> ${JSON.stringify(o1.map(x => ids.indexOf(x) + 1))}, page headings ${JSON.stringify(pageText)})`)
    const moveCalls = await page.evaluate(() => window.__p12.calls.filter(c => c.url === '/projects/script/move').map(c => c.body.items))
    PL.step(moveCalls.length === 1 && JSON.stringify(moveCalls[0]) === JSON.stringify([ids[0], ids[1]]), `${at} strip: one move with both scenes ${JSON.stringify(moveCalls)}`)
    // Design change w36-disabled 1 Script (not a weakened check): an off Undo/Redo is aria-disabled, focusable, and names why.
    const undoLive = await until(s => { const b = document.querySelector(s + '[data-testid="script-undo"]'); return Boolean(b && !(b.disabled || b.getAttribute('aria-disabled') === 'true')) }, SS, 4000)
    // A disabled Undo (base: a move was no undo step) is a failed step below, not an aborted section.
    if (undoLive) await page.click(SS + '[data-testid="script-undo"]')
    await until(([s, want]) => JSON.stringify([...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => c.dataset.scene)) === want, [SS, JSON.stringify(ids)])
    const o2 = await order()
    PL.step(undoLive && JSON.stringify(o2) === JSON.stringify(ids), `${at} strip: Undo (enabled ${undoLive}) puts the order back in one step ${JSON.stringify(o2.map(x => ids.indexOf(x) + 1))}`)
    await PL.shot('p12-script-strip-1600-dark')
    const RATHAUS = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleih-acts.fountain'), 'utf8')
    await open({ tag: 'rathaus', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, RATHAUS)
    for (const pw of [1600, 856]) {
      await paneTo(pw, 790)
      const sl = await strip()
      const f = sl ? fitted(sl) : { off: ['no strip'] }
      const e = sl ? sl.cells.map(c => c.e) : []
      PL.step(Boolean(sl) && sl.cells.length === 21 && f.off.length === 0 && f.small && new Set(e).size > 3 && sl.sw <= sl.cw, `${at} strip rathaus ${pw}: all 21 cells in one row (${sl && sl.sw}/${sl && sl.cw}), proportional above 24 px at ${f.per} px per eighth (off: ${JSON.stringify(f.off.slice(0, 6))}) ${JSON.stringify(sl && sl.cells.map(c => [c.e, c.w]))}`)
    }
    await PL.shot('p12-script-strip-rathaus-856-dark')
    // ---- 2b. (lane p12-scrb item 1) A drop at an act's edge keeps the scenes in the act they were dropped into (Final
    // Draft Navigator / Scrite structure: a scene dropped next to a scene joins that scene's act; act breaks move only
    // when the writer moves them; charter decision 14). The Rathaus script: cell 1 = COLD OPEN, cells 2-5 = AKT 1,
    // cell 6 opens AKT 2. Cells 2+3 Ctrl-selected and dropped behind cell 5 (the right half), and again before cell 6
    // (its left half): both give the order 1,4,5,2,3,6 with AKT 1 over cells 4,5,2,3 and AKT 2 still over cell 6 for
    // the first gesture; dropped before cell 6 they join AKT 2 (2,3,6 under it), AKT 1 over 4,5.
    const acts = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-strip-act"]')].map(g => ({ title: g.querySelector('.fss2-strip-actl').getAttribute('title') || g.querySelector('.fss2-strip-actl').textContent.trim(), cells: [...g.querySelectorAll('[data-testid="script-strip-cell"]')].map(c => c.dataset.scene) })), SS)
    for (const [side, label] of [['after', 'behind cell 5'], ['before', 'before cell 6']]) {
      await open({ tag: 'rathaus-' + side, w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, RATHAUS)
      await frames()
      const c0 = (await strip()).cells.map(c => c.id)
      const a0 = await acts()
      await page.click(cellSel(c0[1]))
      await page.click(cellSel(c0[2]), { modifiers: ['Control'] })
      await frames()
      const target = side === 'after' ? c0[4] : c0[5]
      const tb = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: r.width, h: r.height } }, cellSel(target))
      await page.dragAndDrop(cellSel(c0[1]), cellSel(target), { targetPosition: { x: side === 'after' ? Math.max(1, tb.w - 3) : 3, y: Math.round(tb.h / 2) } })
      const want = [c0[0], c0[3], c0[4], c0[1], c0[2], ...c0.slice(5)]
      const moved = await until(([s, w]) => JSON.stringify([...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => c.dataset.scene)) === w, [SS, JSON.stringify(want)])
      await frames()
      const a1 = await acts()
      const real = (await request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
      const realActs = Object.fromEntries((real.derived.acts || []).map(a => [a.title, a.first_scene]))
      const of = t => (a1.find(g => g.title === t) || { cells: [] }).cells
      const pos = ids => ids.map(id => c0.indexOf(id) + 1)
      const ok = side === 'after'
        ? JSON.stringify(pos(of('AKT 1'))) === '[4,5,2,3]' && pos(of('AKT 2'))[0] === 6 && realActs['AKT 2'] === c0[5]
        : JSON.stringify(pos(of('AKT 1'))) === '[4,5]' && JSON.stringify(pos(of('AKT 2')).slice(0, 3)) === '[2,3,6]' && realActs['AKT 2'] === c0[1]
      const start = JSON.stringify(pos((a0.find(g => g.title === 'AKT 1') || { cells: [] }).cells)) === '[2,3,4,5]' && pos((a0.find(g => g.title === 'AKT 2') || { cells: [] }).cells)[0] === 6
      PL.step(start && moved && ok,
        `${at} strip rathaus acts: cells 2+3 dropped ${label} -> order ${JSON.stringify(pos(want))} (moved ${moved}), AKT 1 over ${JSON.stringify(pos(of('AKT 1')))}, AKT 2 over ${JSON.stringify(pos(of('AKT 2')).slice(0, 4))}, backend AKT 2 opens at cell ${c0.indexOf(realActs['AKT 2']) + 1}`)
      // (lane p12-scrb item 2) The page shows the moved scene: the first moved scene's heading line is drawn inside the
      // page's visible box after the editor reload (the same as clicking its cell; charter script: list, strip,
      // inspector and page show the same scene). Waits for the end of the scroll (no running animations).
      // The signal: scene 2's heading line drawn inside the page box (the editor reload ends after the strip reorders).
      await until(([s, head]) => { const box = document.querySelector(s + '.cm-scroller'); if (!box) return false; const b = box.getBoundingClientRect(); return [...document.querySelectorAll(s + '.cm-line[data-el="heading"]')].some(l => { const r = l.getBoundingClientRect(); return l.textContent.includes(head) && r.top >= b.top && r.bottom <= b.bottom }) }, [SS, 'INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'])
      await until(() => document.getAnimations().length === 0, null)
      await frames()
      const seen = await page.evaluate(([s, head]) => {
        const box = document.querySelector(s + '.cm-scroller') || document.querySelector(s + '[data-testid="script-page"]')
        const b = box.getBoundingClientRect()
        const line = [...document.querySelectorAll(s + '.cm-line[data-el="heading"]')].find(l => l.textContent.replace(/\s+/g, ' ').includes(head))
        const r = line ? line.getBoundingClientRect() : null
        return { box: [Math.round(b.top), Math.round(b.bottom)], line: r ? [Math.round(r.top), Math.round(r.bottom)] : null, top: box.scrollTop }
      }, [SS, 'INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'])
      PL.step(Boolean(seen.line) && seen.line[0] >= seen.box[0] && seen.line[1] <= seen.box[1],
        `${at} strip rathaus acts (${label}): the page shows the first moved scene (scene 2's heading at ${JSON.stringify(seen.line)} inside the page ${JSON.stringify(seen.box)}, scrollTop ${seen.top})`)
      if (side === 'after') await PL.shot('p12-scrb-strip-acts-after-1600-dark')
    }
    // ---- 3. The toolbar as board E21 (the Rathaus script: its title is **DIE BOOTSVERLEIHERIN**, bold in the source).
    const BAR = s => {
      const top = document.querySelector(s + '[data-testid="script-toolbar"]'); if (!top) return null
      const tr = top.getBoundingClientRect()
      const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'
      const name = top.querySelector('[data-testid="script-page-name"]'), title = top.querySelector('[data-testid="script-title"]')
      const weights = el => [el, ...el.querySelectorAll('*')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())).map(e => Number(getComputedStyle(e).fontWeight))
      const ctl = [...top.querySelectorAll('button')].filter(b => shown(b) && !b.closest('[role="menu"]'))
      const words = ctl.filter(b => { const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) { if (t.data.trim() && t.parentElement && shown(t.parentElement) && !t.parentElement.closest('.is-ghost')) return true } return false }).map(b => b.dataset.testid)
      const boxes = ctl.map(b => { const r = b.getBoundingClientRect(); return { id: b.dataset.testid, l: r.left, r: r.right, t: r.top, b: r.bottom } })
      let overlap = 0
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) overlap = Math.max(overlap, Math.min(boxes[i].r, boxes[j].r) - Math.max(boxes[i].l, boxes[j].l))
      const outside = boxes.filter(x => x.l < tr.left - 0.5 || x.r > tr.right + 0.5 || x.t < tr.top - 0.5 || x.b > tr.bottom + 0.5).map(x => x.id)
      const clipped = ctl.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.dataset.testid)
      const framed = ctl.filter(b => { const cs = getComputedStyle(b); return parseFloat(cs.borderTopWidth) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.borderTopColor) }).map(b => b.dataset.testid)
      const el = top.querySelector('[data-testid="script-element"]')
      const body = document.getElementById('pane-body')
      return {
        h: Math.round(tr.height), name: { w: weights(name), c: getComputedStyle(name).color }, title: { w: weights(title), c: getComputedStyle(title).color, text: title.textContent },
        words, framed, elements: top.querySelectorAll('[data-testid="script-element"]').length, chev: Boolean(el && el.querySelector('svg')), tip: el ? el.title : '',
        overlap: Math.round(overlap * 10) / 10, outside, clipped, barScroll: top.scrollWidth - top.clientWidth, pageScroll: body ? body.scrollWidth - body.clientWidth : 0, n: ctl.length
      }
    }
    await open({ tag: 'bar', w: 1920, h: 790, frame: { w: 1920, h: 790 } }, RATHAUS)
    // w15-scr (GEM-084): Import… and Export are one File menu now (one word instead of two).
    // Changed by w20-plan (planning board round 2, variant A): the Write | Board segmented control is the bar's view selector;
    // its two segments carry words at every width (a segmented control, not action buttons). Every other id stays as strict.
    // Changed by w21-gatefix (w20-plan2, owner-approved planning board 6): the switch is Write | Board | Previz, the third
    // segment carries its word like the other two; no other id may carry words.
    const VIEWS = ['script-view-write', 'script-view-board', 'script-view-previz']
    const WORDS_WIDE = [...VIEWS, 'script-element', 'script-file', 'script-view-menu-button']
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      for (const pw of [1600, 856]) {
        await paneTo(pw, 790)
        const b = await page.evaluate(BAR, SS)
        const sec = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-text-secondary').trim())
        const allowed = pw > 900 ? WORDS_WIDE : [...VIEWS, 'script-element']
        PL.step(Boolean(b) && b.name.w.every(x => x === 600) && b.title.w.length > 0 && b.title.w.every(x => x <= 400) && b.title.c !== b.name.c,
          `${at} bar ${pw} ${mode}: "Script" weight ${JSON.stringify(b && b.name.w)} (600), the title "${b && b.title.text}" regular ${JSON.stringify(b && b.title.w)} (<= 400) in the muted tier ${b && b.title.c} (secondary ${sec}) vs ${b && b.name.c}`)
        PL.step(Boolean(b) && b.words.every(id => allowed.includes(id)) && b.elements === 1 && b.chev && /Element/.test(b.tip) && JSON.stringify(b.framed) === '["script-element"]',
          `${at} bar ${pw} ${mode}: words only on ${allowed.join(', ')} (got ${JSON.stringify(b && b.words)}), one Element field with chevron and tooltip "${b && b.tip}", frames only on it ${JSON.stringify(b && b.framed)}`)
        await PL.shot(`p12-script-bar-${pw}-${mode}`)
      }
      const bad = []
      const sweep = []
      for (let x = 496; x <= 1920; x += 40) sweep.push(x)
      sweep.push(856)
      for (const pw of sweep) {
        await paneTo(pw, 790)
        const b = await page.evaluate(BAR, SS)
        if (!b || b.h !== 36 || b.overlap > 0.5 || b.outside.length || b.clipped.length || b.barScroll > 0 || b.pageScroll > 0) bad.push({ pw, h: b && b.h, overlap: b && b.overlap, outside: b && b.outside, clipped: b && b.clipped, barScroll: b && b.barScroll, pageScroll: b && b.pageScroll })
      }
      PL.step(bad.length === 0, `${at} bar sweep ${mode} 496-1920 (40 px) + 856: 36 px bar, no control overlaps, leaves the bar or clips its label, no horizontal scroll (${sweep.length} widths; bad ${JSON.stringify(bad.slice(0, 4))})`)
    }
    await theme(page, 'dark')

    // ---- 4. Lock scene numbers by hand at 856, then 3A.
    const plain = 'Title: Numbers\n\n' + [1, 2, 3, 4, 5].map(k => `INT. ROOM ${k} - DAY\n\nSomeone waits in room ${k}.\n\n`).join('')
    const nr = await open({ tag: 'numbers', w: 1600, h: 790, frame: { w: 1600, h: 790 } }, plain)
    await paneTo(856, 790)
    await page.click(SS + '[data-testid="script-more"]')
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-more-menu"] [data-testid="script-lock-numbers"]')), SS, 3000)
    const item = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="script-more-menu"] [data-testid="script-lock-numbers"]'); return b ? { text: b.textContent, checked: b.getAttribute('aria-checked') } : null }, SS)
    await PL.shot('p12-script-numbers-menu-856-dark')
    await page.click(SS + '[data-testid="script-more-menu"] [data-testid="script-lock-numbers"]')
    const lockedNow = await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.numbers_locked === true) }, null, 6000)
    const real1 = (await request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
    PL.step(Boolean(item) && /Lock scene numbers/.test(item.text) && item.checked === 'false' && lockedNow && real1.state.numbers_locked === true,
      `${at} numbers 856: More holds "Lock scene numbers" (unchecked ${JSON.stringify(item)}); one click locks them in the script (${real1.state.numbers_locked}) and Hermes reads numbers_locked ${lockedNow}`)
    // A heading typed by hand at the end of scene 3.
    await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${nr.ids[2]}"]`)
    await until(([s, id]) => (document.querySelector(s + '[data-testid="script-inspector"]') || {}).dataset?.scene === id, [SS, nr.ids[2]])
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('End') // the heading, then its one Action line (no blank lines in the editor)
    await page.keyboard.press('Enter'); await page.keyboard.type('INT. CORRIDOR - DAY'); await page.keyboard.press('Enter'); await page.keyboard.type('A door.')
    const saved = await until(() => window.__p12.calls.some(c => c.url === '/projects/script/scene/add' && /CORRIDOR/.test(c.body.text || '')), null, 8000)
    const drawn = await until(s => { const l = [...document.querySelectorAll(s + '.cm-content .cm-line[data-el="heading"]')].find(x => /CORRIDOR/.test(x.textContent)); return Boolean(l && l.querySelectorAll('.sp-snum').length === 2 && [...l.querySelectorAll('.sp-snum')].every(n => n.textContent.trim() === '3A')) }, SS, 8000)
    const g = await page.evaluate(s => {
      const l = [...document.querySelectorAll(s + '.cm-content .cm-line[data-el="heading"]')].find(x => /CORRIDOR/.test(x.textContent)); if (!l) return null
      const ct = document.querySelector(s + '.cm-content'), c = ct.getBoundingClientRect(), cs = getComputedStyle(ct)
      return { nums: [...l.querySelectorAll('.sp-snum')].map(n => { const r = n.getBoundingClientRect(); return { t: n.textContent.trim(), l: Math.round(r.left), r: Math.round(r.right) } }), text: [Math.round(c.left + parseFloat(cs.paddingLeft)), Math.round(c.right - parseFloat(cs.paddingRight))] }
    }, SS)
    const real2 = (await request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
    const order2 = real2.state.order.filter(x => typeof x === 'string')
    const nums2 = order2.map(id => String(real2.derived.numbers[id] || ''))
    const exp = await request(port, 'POST', '/call', { url: '/projects/script/export', body: { format: 'fountain', name: 'p12-numbers-' + Date.now() } })
    let fountainText = ''
    const walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, f.name); if (f.isDirectory()) walk(q); else if (exp.body && exp.body.file && q.replace(/\\/g, '/').endsWith(exp.body.file.split('/').pop())) fountainText = fs.readFileSync(q, 'utf8') } }
    walk(scr)
    PL.step(saved && drawn && JSON.stringify(nums2) === '["1","2","3","3A","4","5"]' && Boolean(g) && g.nums.length === 2 && g.nums[0].r <= g.text[0] && g.nums[1].l >= g.text[1] && /INT\. CORRIDOR - DAY #3A#/.test(fountainText),
      `${at} numbers 856: a heading typed between 3 and 4 is 3A (${JSON.stringify(nums2)}), drawn left and right of it outside the text block ${JSON.stringify(g)}, the Fountain export keeps #3A# (${/#3A#/.test(fountainText)})`)
    await PL.shot('p12-script-numbers-3A-856-dark')
    const errs = PL.errors.filter(e => /script|codemirror|cm-|shot|strip/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__p12Drain ? window.__p12Drain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
