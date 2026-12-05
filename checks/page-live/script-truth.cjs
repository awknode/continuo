'use strict'
// Film Suite page-live section ScriptTruth (lane p5b-scr; run alone with --only ScriptTruth).
// Script's page truth against the REAL script modules (checks/lib/script-backend.py):
// 1. The title: the header renders the title's Fountain emphasis without markers; Hermes'
//    continuo_suite_state script.title is the plain text (SCR-011 rest).
// 2. The toolbar (charter decision 5, SCR-012): element switcher (current element, tooltip with
//    its key), Undo, Redo, Import…, Export…, Focus, View; one height, radius 2-4, no accent fill.
//    The View menu: Shots, Typewriter, Page size US Letter / A4 (no Highlight characters until
//    the characters item lands: no stub).
// 3. One page engine (charter decision 4, SCR-018/041/047, SCR-017, HER-008): a 10+ page script
//    in US Letter and A4: the editor's page breaks (DOM, scrolled through), the PDF exported from
//    the page and derived.pages (Hermes) have the same page count, the same first row per page,
//    and the same cue column in order (cues, automatic (CONT'D), (MORE), NAME (CONT'D)).
//    A4 through the View menu, back to Letter through Hermes (/projects/script/page-size =
//    continuo_script_page_size): the open page re-breaks at once. The page number is plain text.
// Measured at 1600 x 1000 and 496 x 790, dark and light.
const fs = require('fs')
const path = require('path')
const http = require('http')
const zlib = require('zlib')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, lastBridge, seedScript } = require('../lib/frame-fake.cjs')
const { audit, setSize, theme } = require('../lib/frame-measure.cjs')
const { scriptBar } = require('../lib/script-bar.cjs') // lane p5c-scr: the toolbar's entries at every width (More at <= 900 px)
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const SCRIPT = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p5b-page-truth.fountain'), 'utf8')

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

/** Rows of a PDF written by script/pdf.py: per page [{line, x, text}] (runs on one baseline joined). */
function pdfRows(file) {
  const data = fs.readFileSync(file)
  const heights = [...data.toString('latin1').matchAll(/\/MediaBox \[0 0 \d+ (\d+)\]/g)].map(m => Number(m[1]))
  const pages = []
  const re = /stream\n([\s\S]*?)\nendstream/g
  const raw = data.toString('latin1')
  let m, k = 0
  while ((m = re.exec(raw))) {
    const body = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')
    const rows = new Map()
    for (const t of body.matchAll(/BT \/F\d 12 Tf ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj/g)) {
      const top = Math.round(heights[k] - Number(t[2]))
      if (top < 72) continue // page numbers
      const list = rows.get(top) || []
      list.push([Number(t[1]), t[3].replace(/\\(.)/g, '$1')])
      rows.set(top, list)
    }
    pages.push([...rows.keys()].sort((a, b) => a - b).map(top => { const parts = rows.get(top).sort((a, b) => a[0] - b[0]); return { line: Math.round((top - 72) / 12), x: parts[0][0], text: parts.map(p => p[1]).join('').trim() } }))
    k++
  }
  return pages
}

function SCRIPT_TRUTH() {
  const base = window.fakeRest
  window.__st = { calls: [], pending: new Set(), off: false }
  window.__stEmit = async () => { if (window.__st.off) return; for (const e of await window.__stEvents()) window.__emit('script.changed', e) }
  // GEM-089 (W-15 integration): every scheduled emit is tracked; __stDrain stops new ones, awaits the pending ones and
  // unhooks the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__stEmit()).catch(() => null).finally(() => window.__st.pending.delete(p)); window.__st.pending.add(p) }
  window.__stDrain = async () => { window.__st.off = true; while (window.__st.pending.size) await Promise.all([...window.__st.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__st.calls.push({ url, body })
    const out = await window.__stCall(url, body)
    if (url !== '/projects/script/read') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'ScriptTruth'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'script-truth-'))
  const exportsDir = path.join(scr, 'exports')
  const { child, port } = await startBackend(exportsDir)
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  const hermes = async (url, body) => (await request(port, 'POST', '/call', { url, body: { by: 'hermes', ...body } })).body
  await page.exposeFunction('__stCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__stEvents', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async size => {
    const PROJECT = { project_id: 'prj_' + 'ef'[n++].repeat(32), name: 'Page truth', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: SCRIPT })
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, SCRIPT_TRUTH] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 91 }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .sp-break')), SS, 10000)
  }
  // The editor's page markers, scrolled through the whole document (CodeMirror draws the viewport only):
  // breaks {page, more, contd, first (the text of the first line on the page)} and the cue column in order.
  const editorPages = () => page.evaluate(async s => {
    const root = document.querySelector(s + '[data-testid="script-page"]')
    const sc = root.querySelector('.cm-scroller'), content = root.querySelector('.cm-content')
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const own = l => { const c = l.cloneNode(true); for (const x of c.querySelectorAll('.sp-hint,.sp-ghost')) x.remove(); return c.textContent }
    const breaks = new Map(), column = new Map()
    const top = e => Math.round(e.getBoundingClientRect().top - content.getBoundingClientRect().top)
    // Pass 1 lets CodeMirror measure every line (estimated heights become exact), pass 2 reads.
    for (let y = 0; y < sc.scrollHeight; y += Math.max(200, sc.clientHeight / 2)) { sc.scrollTop = y; await frame() }
    for (let y = 0; ; y += Math.max(200, sc.clientHeight / 2)) {
      sc.scrollTop = y
      await frame()
      for (const b of content.querySelectorAll('.sp-break')) {
        const next = b.nextElementSibling
        const more = b.querySelector('.sp-more'), contd = b.querySelector('.sp-contd')
        breaks.set(Number(b.dataset.page), { page: Number(b.dataset.page), more: more ? more.textContent : null, contd: contd ? contd.textContent : null, first: next && next.classList.contains('cm-line') ? own(next) : null, num: (b.querySelector('.sp-num') || {}).textContent || null })
        if (more) column.set(top(more), more.textContent)
        if (contd) column.set(top(contd), contd.textContent)
      }
      for (const l of content.querySelectorAll('.cm-line[data-el="character"]')) column.set(top(l) + 0.5, own(l))
      if (y >= sc.scrollHeight - sc.clientHeight) break
    }
    sc.scrollTop = 0
    await frame()
    const num = content.querySelector('.sp-num')
    const ns = num ? getComputedStyle(num) : null
    return { size: root.dataset.pageSize, breaks: [...breaks.values()].sort((a, b) => a.page - b.page), column: [...column.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]), auto: content.querySelectorAll('.sp-auto-contd').length,
      num: ns && { bg: ns.backgroundColor, radius: ns.borderTopLeftRadius, border: ns.borderTopWidth, text: num.textContent } }
  }, SS)
  const exportPdf = async () => {
    const before = new Set(fs.existsSync(exportsDir) ? fs.readdirSync(exportsDir) : [])
    await scriptBar(page, SS).open('export')
    await page.click(SS + '[data-testid="script-export-menu"] [data-format="pdf"]')
    const fresh = () => (fs.existsSync(exportsDir) ? fs.readdirSync(exportsDir) : []).filter(f => f.endsWith('.pdf') && !before.has(f))
    for (let k = 0; k < 200 && !fresh().length; k++) await new Promise(r => setTimeout(r, 50)) // the new file is the signal
    await until(s => /PDF exported/.test((document.querySelector(s + '[data-testid="script-export-note"]') || {}).textContent || ''), SS)
    const made = fresh()
    return made.length === 1 ? path.join(exportsDir, made[0]) : null
  }
  // One page engine: editor (DOM) = PDF (exported from the page) = derived.pages (Hermes).
  const compare = async (size, how) => {
    const real = await realRead()
    const d = real.derived.pages
    const ed = await editorPages()
    const file = await exportPdf()
    const pdf = file ? pdfRows(file).slice(1) : [] // page 1 of the file is the title page
    const pdfFirst = pdf.map(p => (p[0] || {}).text || '')
    const pdfColumn = pdf.flatMap(p => p.filter(r => r.x === 252).map(r => r.text))
    PL.step(d.size === size && ed.size === size && pdf.length === d.total && ed.breaks.length === d.total - 1 && d.total >= 10,
      `${at} ${how}: ${size}: page count editor ${ed.breaks.length + 1} = PDF ${pdf.length} = derived.pages ${d.total} (>= 10 pages; size editor ${ed.size}, Hermes ${d.size})`)
    const firsts = ed.breaks.map(b => ({ page: b.page, editor: b.contd || b.first, pdf: pdfFirst[b.page - 1] }))
    PL.step(firsts.length > 0 && firsts.every(f => f.pdf && f.editor && f.editor.startsWith(f.pdf)) && JSON.stringify(ed.breaks.map(b => b.more ? b.contd : null)) === JSON.stringify(d.breaks.map(b => b.more ? `${b.more} (CONT'D)` : null)),
      `${at} ${how}: ${size}: every page starts on the same row in the editor and the PDF; (MORE)/(CONT'D) breaks = derived.pages.breaks ${JSON.stringify(firsts.filter(f => !(f.pdf && f.editor && f.editor.startsWith(f.pdf))).slice(0, 3))}`)
    PL.step(ed.breaks.some(b => b.more === '(MORE)') && JSON.stringify(ed.column) === JSON.stringify(pdfColumn) && ed.column.filter(c => / \(CONT'D\)$/.test(c)).length >= d.contd.length + 1 && d.contd.length >= 10,
      `${at} ${how}: ${size}: the cue column (cues, automatic (CONT'D), (MORE), NAME (CONT'D)) is identical in editor and PDF (${ed.column.length} rows, ${d.contd.length} automatic) ${JSON.stringify(ed.column.map((c, i) => c === pdfColumn[i] ? null : [i, c, pdfColumn[i]]).filter(Boolean).slice(0, 3))}`)
    return { ed, d }
  }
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
    return ack
  }
  const toolbar = () => page.evaluate(s => {
    const top = document.querySelector(s + '[data-testid="script-toolbar"]')
    const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'
    const accent = (() => { const p = document.createElement('span'); p.style.cssText = 'position:absolute;background:var(--dt-primary-solid,var(--ui-accent))'; top.appendChild(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c })()
    const right = top.getBoundingClientRect().right
    return [...top.querySelectorAll('button')].filter(b => shown(b) && !b.closest('[role="menu"]')).map(b => { const c = getComputedStyle(b); return { id: b.dataset.testid, label: b.textContent.trim(), aria: b.getAttribute('aria-label'), title: b.title, h: Math.round(b.getBoundingClientRect().height), r: parseFloat(c.borderTopLeftRadius), accent: c.backgroundColor === accent, over: Math.round(b.getBoundingClientRect().right - right), w: Math.round(b.getBoundingClientRect().width) } })
  }, SS)
  try {
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      const W = size.tag
      await open(size)
      // 1. The title.
      await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
      const t = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="script-title"]'); const b = e && [...e.querySelectorAll('span[data-emph="bold"]')].find(x => Number(getComputedStyle(x).fontWeight) <= 400); return e && { text: e.textContent, tip: e.title, bold: b ? b.textContent : null } }, SS)
      const bt = await lastBridge(page)
      PL.step(Boolean(t && t.text === 'DIE BOOTSVERLEIHERIN' && t.tip === 'DIE BOOTSVERLEIHERIN' && t.bold === 'DIE BOOTSVERLEIHERIN' && bt.script.title === 'DIE BOOTSVERLEIHERIN'),
        // p12-scr (SCR-012, board E21, spec change): the bold run is kept as the title's emphasis but drawn in the bar's muted regular weight (was: weight 700).
        `${at} ${W}: the title **DIE BOOTSVERLEIHERIN** shows without markers, its bold run in the bar's regular weight (E21); Hermes' script.title is plain ${JSON.stringify({ t, hermes: bt.script.title })}`)
      // 2. The toolbar and the View menu.
      const tb = await toolbar()
      // p5c-scr (charter decision 5, revised): Element | Undo Redo | Import… Export | View Focus; at <= 900 px the
      // file and view groups fold into More. The tooltip is the action + its keys ("Element (Alt+1…7)"), the field names
      // the element (aria-label "Element: <name>", text = the name). Spec change, at least as strict: same height/radius/accent/fit.
      // Changed by w20-plan (planning board round 2, variant A): the Write | Board segments follow the name; the rest as strict.
      // Changed by w21-gatefix (w20-plan2, owner-approved planning board 6): Write | Board | Previz, Previz after Board; exact ids, as strict.
      const want = W === '1600' ? ['script-view-write', 'script-view-board', 'script-view-previz', 'script-element', 'script-undo', 'script-redo', 'script-file', 'script-view-menu-button', 'script-focus'] : ['script-show-scenes', 'script-view-write', 'script-view-board', 'script-view-previz', 'script-element', 'script-undo', 'script-redo', 'script-more', 'script-show-scene']
      const el = tb.find(x => x.id === 'script-element')
      PL.step(JSON.stringify(tb.map(x => x.id)) === JSON.stringify(want) && new Set(tb.map(x => x.h)).size === 1 && tb[0].h >= 24 && tb.every(x => x.r >= 2 && x.r <= 4 && !x.accent && x.over <= 0) && Boolean(el && el.title === 'Element (Alt+1…7)' && el.aria === `Element: ${el.label}` && ['Scene heading', 'Action', 'Character', 'Parenthetical', 'Dialogue', 'Transition', 'Shot'].includes(el.label)),
        `${at} ${W}: the toolbar is ${want.join(' · ')}: one height, radius 2-4, no accent; the element switcher names the element and its key ${JSON.stringify(tb.map(x => [x.label, x.h, x.r, x.accent, x.over, x.w]))} ${el && el.title}`)
      await scriptBar(page, SS).open('view')
      await until(s => Boolean(document.querySelector(s + '[data-testid="script-view-menu"]')), SS)
      const vm = await page.evaluate(s => [...document.querySelector(s + '[data-testid="script-view-menu"]').children].map(e => ({ text: e.firstChild && e.children.length ? e.children[0].textContent : e.textContent, role: e.getAttribute('role'), on: e.getAttribute('aria-checked') })), SS)
      PL.step(JSON.stringify(vm.map(x => x.text)) === JSON.stringify(['Shots', 'Typewriter', 'Lock scene numbers', 'Page size', 'US Letter', 'A4']) && vm[0].on === 'true' && vm[1].on === 'false' && vm[2].role === 'menuitemcheckbox' && vm[4].on === 'true' && vm[5].on === 'false' && vm[4].role === 'menuitemradio',
        // p5e-frm (script decision 17): View gains "Lock scene numbers" (menuitemcheckbox) after Typewriter.
        `${at} ${W}: the View menu holds Shots (on), Typewriter, Lock scene numbers, Page size US Letter (on) / A4 ${JSON.stringify(vm)}`)
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        const a = await audit(page, SS + '[data-testid="script-shell"]')
        PL.step(a && a.lowC.length === 0 && a.small.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `${at} ${W} ${mode}: toolbar and View menu: contrast >= 4.5:1 (lowest ${a && a.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(a && { low: a.lowC.slice(0, 3), ctl: a.lowCtl.slice(0, 3), round: a.roundCtl })}`)
        await PL.shot(`script-truth-${W}-${mode}-view`)
      }
      await theme(page, 'dark')
      // Hermes switches Typewriter: the View menu follows.
      await page.keyboard.press('Escape')
      const tw = await agent('script_typewriter', { on: true })
      await scriptBar(page, SS).open('view')
      const twOn = await until(s => (document.querySelector(s + '[data-testid="script-typewriter"]') || {}).getAttribute?.('aria-checked') === 'true', SS)
      await page.click(SS + '[data-testid="script-typewriter"]')
      await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.typewriter === false }, null, 3000)
      const tw2 = await lastBridge(page)
      PL.step(Boolean(tw && tw.ok && twOn && tw2.script.typewriter === false), `${at} ${W}: Hermes' script_typewriter {on: true} checks Typewriter in the View menu; the menu entry turns it off again ${JSON.stringify({ tw, twOn, now: tw2.script.typewriter })}`)
      // Hermes switches View > Shots (owner, p5b-scr open question): the menu and the suite state follow.
      await page.keyboard.press('Escape')
      const sh = await agent('script_shots', { on: false })
      const shOff = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.shots === false }, null, 3000)
      await scriptBar(page, SS).open('view')
      const shUn = await until(s => (document.querySelector(s + '[data-testid="script-shots-toggle"]') || {}).getAttribute?.('aria-checked') === 'false', SS)
      await page.click(SS + '[data-testid="script-shots-toggle"]')
      const shBack = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.shots === true }, null, 3000)
      PL.step(Boolean(sh && sh.ok && shOff && shUn && shBack), `${at} ${W}: Hermes' script_shots {on: false} unchecks Shots in the View menu and suite state script.shots; the menu entry turns it on again ${JSON.stringify({ sh, shOff, shUn, shBack })}`)
      if (W === '1600') {
        // The element switcher: the current element, Alt+1..7 rows; a row sets the element at the caret.
        await page.click(SS + '.cm-content .cm-line[data-el="action"]')
        await until(s => (document.querySelector(s + '[data-testid="script-element"]') || {}).textContent === 'Action', SS)
        await page.click(SS + '[data-testid="script-element"]')
        const rows = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-element-menu"] [data-element]')].map(r => r.textContent), SS)
        await page.click(SS + '[data-testid="script-element-menu"] [data-element="transition"]')
        const done = await until(s => (document.querySelector(s + '[data-testid="script-element"]') || {}).textContent === 'Transition', SS)
        await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script && l.script.element === 'transition' }, null, 3000)
        const bel = await lastBridge(page)
        PL.step(JSON.stringify(rows) === JSON.stringify(['Scene headingAlt+1', 'ActionAlt+2', 'CharacterAlt+3', 'ParentheticalAlt+4', 'DialogueAlt+5', 'TransitionAlt+6', 'ShotAlt+7']) && done && bel.script.element === 'transition',
          `${at}: the element switcher lists the seven elements with Alt+1..7; Transition sets it at the caret (Hermes reads ${bel.script.element}) ${JSON.stringify(rows)}`)
        await agent('script_undo', {})
        await until(s => (document.querySelector(s + '[data-testid="script-element"]') || {}).textContent === 'Action', SS)

        // 3. One page engine: Letter, A4 through the View menu, Letter again through Hermes.
        const letter = await compare('letter', 'Letter')
        PL.step(Boolean(letter.ed.num && letter.ed.num.bg === 'rgba(0, 0, 0, 0)' && letter.ed.num.radius === '0px' && letter.ed.num.border === '0px' && letter.ed.num.text === '2.'),
          `${at}: the page number sits in the corner as plain text (no fill, no radius, no border) ${JSON.stringify(letter.ed.num)}`)
        const wLetter = await page.evaluate(s => document.querySelector(s + '.cm-content').getBoundingClientRect().width, SS)
        await scriptBar(page, SS).open('view')
        await page.click(SS + '[data-testid="script-page-size"][data-size="a4"]')
        await until(s => { const e = document.querySelector(s + '[data-testid="script-page"]'); return e && e.dataset.pageSize === 'a4' }, SS)
        const sizeCall = await page.evaluate(() => window.__st.calls.filter(c => c.url === '/projects/script/page-size').map(c => ({ size: c.body.size, by: c.body.by })))
        const g = await page.evaluate(s => { const c = document.querySelector(s + '.cm-content'); const cs = getComputedStyle(c); const p = document.createElement('span'); p.textContent = '0'.repeat(100); p.style.cssText = 'position:absolute;white-space:pre'; c.appendChild(p); const ch = p.getBoundingClientRect().width / 100; p.remove(); return { w: c.getBoundingClientRect().width, ml: parseFloat(cs.paddingLeft) / ch, mr: parseFloat(cs.paddingRight) / ch, text: (c.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / ch } }, SS)
        PL.step(JSON.stringify(sizeCall) === JSON.stringify([{ size: 'a4', by: 'artist' }]) && Math.abs(g.w / wLetter - 8.27 / 8.5) < 0.004 && Math.abs(g.ml - 15) < 0.05 && Math.abs(g.mr - 7.7) < 0.05 && Math.abs(g.text - 60) < 0.05,
          `${at}: View > A4 sets the document's page size (by artist); the page is 8.27 in wide (ratio ${(g.w / wLetter).toFixed(4)}), left margin 15ch, right 7.7ch, the 60ch text line kept ${JSON.stringify({ sizeCall, g })}`)
        const a4 = await compare('a4', 'View menu')
        PL.step(a4.d.total !== letter.d.total || JSON.stringify(a4.d.breaks) !== JSON.stringify(letter.d.breaks), `${at}: A4 re-breaks the editor (Letter ${letter.d.total} pages, A4 ${a4.d.total})`)
        await PL.shot('script-truth-1600-a4')
        const rv = await realRead()
        const back = await hermes('/projects/script/page-size', { size: 'letter', expected_revision: rv.revision })
        await page.evaluate(() => window.__stEmit())
        const followed = await until(s => { const e = document.querySelector(s + '[data-testid="script-page"]'); return e && e.dataset.pageSize === 'letter' }, SS, 4000)
        PL.step(Boolean(back.saved && followed), `${at}: Hermes' continuo_script_page_size {size: letter} re-breaks the open page at once ${JSON.stringify({ saved: back.saved, followed })}`)
        await compare('letter', 'Hermes')
        await PL.shot('script-truth-1600-letter')
      }
    }
    const errs = PL.errors.filter(e => /script|codemirror|cm-/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    await page.evaluate(() => (window.__stDrain ? window.__stDrain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
