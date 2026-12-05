'use strict'
// Film Suite page-live section W11Shell (lane w11-shell; run alone with --only W11Shell).
// 1. M-23 (U-152/U-153): with nothing running the project chip and Start are never locked. The bench case: a
//    project whose Shoot state save failed ("Saving Shoot failed. Your local changes are kept") and a rejected
//    Shoot submit (only a failed card left, pending []): the chip stayed disabled "Finish active work before
//    changing projects." and Start on Cut kept the Cut page. Now: chip enabled, a click shows Start (Recent),
//    Start from Cut shows Start; a running take still locks the chip (the existing Chooser rule).
// 3. M-35 page half (U-157/U-57): the same rejected take shows its cause: the card's line, Details and Copy error
//    carry the backend's reason (not "It did not finish."), and the Jobs popover lists the refused Video take
//    (it never reached the jobs ledger) beside the ledger's Image and Video rows, failures first.
// 4. M-166 (U-43, R-157): the agent's page-bridge action is never withdrawn on an idle window. The agent waits
//    4 s for the ack (_handle_suite_action); in push mode the suite bridge read actions only on the bridge.action
//    hint, so an action whose push never reached the window (tool run out of process, U-43) or arrived while a
//    read was in flight was never read. Idle window (push on, no input, document hidden): an action without a push
//    and a second action pushed during a held read are both acknowledged within the agent's 4 s.
// 2. M-153 (U-37, L-33): the Media library over Image is opaque. Hermes' --ui-bg-primary is a translucent
//    fill (styles.css: color-mix(accent, color-mix(--ui-base 10%, transparent))), set here as in the app. Measured
//    at 1600 x 1000 and 496 x 790, dark and light: the library's own background alpha is 1, every probe point
//    over the library (grid, Compare pair, Close compare) hits the library, never the Image page under it.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W11Shell'
    const START = '[data-testid="project-start"]', CHIP = '[data-testid="film-suite-project"]', SH = '[data-slot="shoot"] '
  // Every shoot-state save fails (the bench's save issue) and every Shoot submit is refused by the backend
  // (a validation refusal: the _v4_exception shape with its problem field, health_scope_1.py).
  // Lane w11-fixb: since M-1 (w11-video) Generate stays blocked until the output folder lies under an approved
  // root, so the project opens with D:/lighthouse approved and D:/lighthouse/takes as output folder, and the
  // backend refuses the take for the reason that still reaches it: the approved folder runs through a link
  // (_V4_PROJECT_MESSAGES "reparse components are not allowed"); reason_text carries the bare reason (M-2 / item 3).
  const FAILING = `(() => { const base = window.fakeRest; window.__w11 = { puts: 0, submits: 0 }
    window.fakeRest = (u, o) => u === '/projects/state' && o && o.method === 'PUT' ? (window.__w11.puts++, Promise.resolve({ error: { code: 'project_save_failed', message: 'Project state could not be saved' } }))
      : u === '/submit' ? (window.__w11.submits++, Promise.resolve({ error: 'Generation request is invalid: A chosen path runs through a link', reason_code: 'invalid_request', problem: 'save_to', reason_text: 'A chosen path runs through a link' }))
      : u === '/projects/open-recent' ? Promise.resolve({ project: { project_id: o.body.project_id, name: o.body.project_id === 'prj_' + '7'.repeat(32) ? 'Lighthouse Clip' : 'Harbour Demo', revision: 1, approved_roots: ['D:/lighthouse'] }, shoot: { revision: 1, state: { approvedRoots: ['D:/lighthouse'], outputFolder: 'D:/lighthouse/takes' } } })
      : u === '/projects/recent' ? Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Lighthouse Clip', available: true }, { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour Demo', available: true }] })
      : base(u, o) })()`

  // ---- 1. M-23 -------------------------------------------------------------
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'shoot' })
  PL.shootLive = false
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, FAILING] })
  // Opened like the artist does: the Recent tile of Start (/projects/open-recent).
  await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 }).catch(() => {})
  await page.locator(START + ' [data-testid="project-recent"]', { hasText: 'Lighthouse Clip' }).first().click().catch(e => console.log('note: open recent ' + String(e).slice(0, 120)))
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 }).catch(() => {})
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'slow push-in on a white lighthouse at dusk')
  await page.waitForFunction(() => window.__w11.puts >= 1, null, { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await page.click(SH + '[data-testid="fsh-generate"]').catch(() => {})
  await page.waitForFunction(() => window.__w11.submits >= 1, null, { timeout: 15000 }).catch(() => {})
  // Settled: the save after the rejection has answered (failed) and the chip has re-rendered.
  await page.waitForFunction(n => window.__w11.puts > n, await page.evaluate(() => window.__w11.puts), { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(s => document.querySelector(s + '[data-testid="fsh-box"][data-state="failed"]'), SH, { timeout: 8000 }).catch(() => {})
  // The chip follows the work state: the save's end (pending -> failed) re-renders it, nothing else has to happen.
  const chipAt = Date.now()
  // Design change w36-disabled 1 (not a weakened check): a locked chip is aria-disabled (reachable, with its reason), not disabled.
  await page.waitForFunction(c => { const b = document.querySelector(c); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' }, CHIP, { timeout: 3000 }).catch(() => {})
  const chipMs = Date.now() - chipAt
  const c1 = await page.evaluate(([c, s]) => { const b = document.querySelector(c)
    return { disabled: b ? (b.disabled || b.getAttribute('aria-disabled') === 'true') : null, title: b ? b.title : null, failedCard: Boolean(document.querySelector(s + '[data-testid="fsh-box"][data-state="failed"]')),
      saveIssue: /Saving Video failed|Project save failed/.test(document.body.innerText), submits: window.__w11.submits, puts: window.__w11.puts } }, [CHIP, SH])
  c1.chipMs = chipMs
  PL.step(c1.failedCard && c1.saveIssue && c1.submits === 1 && c1.disabled === false && c1.title === 'Project: Lighthouse Clip · Change project',
    `${at} M-23: after a rejected take (only its failed card left) and a failed Shoot save, nothing runs and the project chip is enabled ${JSON.stringify(c1)}`)
  await page.click(CHIP).catch(() => {})
  await page.click('[data-testid="project-menu-all"]') // p5d-frm: name -> project menu -> All projects (Start)
  await page.waitForSelector(START, { timeout: 3000 }).catch(() => {})
  const c2 = await page.evaluate(s => ({ start: Boolean(document.querySelector(s)), recent: [...document.querySelectorAll(s + ' [data-testid="project-recent"]')].map(b => (b.querySelector('.fss-name') || b).textContent.trim()) }), START)
  PL.step(c2.start && c2.recent.includes('Harbour Demo'), `${at} M-23: a click on the chip shows Start with Recent (the switcher) ${JSON.stringify(c2)}`)
  await page.keyboard.press('Escape')
  await page.waitForFunction(s => !document.querySelector(s), START, { timeout: 3000 }).catch(() => {})
  await page.click('[data-testid="frame-page-timeline"]').catch(() => {})
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page === 'timeline', null, { timeout: 4000 }).catch(() => {})
  await page.click('[data-testid="frame-page-start"]').catch(() => {})
  await page.waitForSelector(START, { timeout: 3000 }).catch(() => {})
  const c3 = await page.evaluate(s => ({ start: Boolean(document.querySelector(s)), page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, cur: (document.querySelector('[data-testid="frame-bar"] [aria-selected="true"]') || { dataset: {} }).dataset.page }), START)
  PL.step(c3.start && c3.page === 'start' && c3.cur === 'start', `${at} M-23: Start from Cut opens Start (it kept the Cut page) ${JSON.stringify(c3)}`)
  await PL.shot('w11-m23-start-from-cut')
  await page.keyboard.press('Escape')

  // ---- 3. M-35 (page half) -------------------------------------------------
  const CAUSE = 'A chosen path runs through a link.'
  await page.waitForFunction(s => !document.querySelector(s), START, { timeout: 3000 }).catch(() => {})
  await page.click('[data-testid="frame-page-shoot"]').catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh-box"][data-state="failed"]', { timeout: 5000 }).catch(() => {})
  await page.evaluate(() => { window.__clip = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__clip = t; return Promise.resolve() } } }) })
  await page.click(SH + '[data-testid="fsh-copy-error"]').catch(() => {})
  await page.waitForFunction(() => window.__clip !== null, null, { timeout: 3000 }).catch(() => {})
  const f1 = await page.evaluate(s => ({ plain: (document.querySelector(s + '[data-testid="fsh-fail-plain"]') || {}).textContent || null, details: (document.querySelector(s + '[data-testid="fsh-fail-reason"]') || {}).textContent || null, copied: window.__clip }), SH)
  // Changed by w39-regress: since 17ac98ce (w35-ui-3 item 3, critic run 3 #19) a refused submit keeps the backend's own
  // reason_text on the take, and the card shows it as it is; before, the stage rebuilt a sentence from the raw error
  // string (plainFailure, which added the full stop this step expected). The fake's /submit
  // answers reason_text 'A chosen path runs through a link' (the literal of routes/generation/health_scope_1.py:54);
  // card, Details and Copy error must all be exactly that text (was: card with a full stop, Details by pattern).
  const REASON = CAUSE.replace(/\.$/, '')
  PL.step(f1.plain === REASON && f1.details === REASON && f1.copied === REASON && !/Generation request is invalid/.test(String(f1.plain) + f1.details + f1.copied),
    `${at} M-35 + M-204: the refused take's card says the backend's cause; Details carry it; Copy error copies exactly the reason (all three the backend's reason_text, byte for byte), no "Generation request is invalid:" prefix ${JSON.stringify(f1)}`)
  await page.click('[data-testid="film-suite-jobs-toggle"]').catch(() => {})
  await page.waitForSelector('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]', { timeout: 5000 }).catch(() => {})
  const f2 = await page.evaluate(() => { const rows = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')]
    const mine = rows.find(r => r.dataset.module === 'shoot' && /^local-/.test(r.dataset.jobId || ''))
    return { kinds: [...new Set(rows.map(r => (r.querySelector('.fsp-job-module') || {}).textContent))].sort(), n: rows.length, firstState: rows[0] && rows[0].dataset.state,
      mine: mine ? { state: mine.dataset.state, kind: (mine.querySelector('.fsp-job-module') || {}).textContent, status: (mine.querySelector('.fsp-job-status') || {}).textContent, raw: (mine.querySelector('[data-testid="film-suite-job-details-raw"]') || {}).textContent } : null,
      failedCount: (document.querySelector('[data-testid="film-suite-jobs-toggle"]') || { dataset: {} }).dataset.failed } })
  // Changed by w24-rest (maintainer review): a take refused before sending is Refused (never Failed); same exact status.
  PL.step(f2.mine && f2.mine.state === 'refused' && f2.mine.kind === 'Video' && f2.mine.status === 'Refused · ' + CAUSE && f2.mine.raw === CAUSE.replace(/\.$/, '') && f2.kinds.includes('Image') && f2.kinds.includes('Video') && f2.firstState === 'failed',
    `${at} M-35: the Jobs popover lists the refused Video take with its cause (Details: the backend's words) beside Image and Video, failures first ${JSON.stringify(f2)}`)
  // Lane w11-fixb item 3: the Jobs card and the Video message show only the reason (the backend's reason_text),
  // never the prefix "Generation request is invalid: ..." (vocabulary gate word "request").
  const f3 = await page.evaluate(s => { const rows = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')]
    const mine = rows.find(r => r.dataset.module === 'shoot' && /^local-/.test(r.dataset.jobId || ''))
    return { row: mine ? mine.innerText.replace(/\s+/g, ' ').trim() : null, raw: mine ? (mine.querySelector('[data-testid="film-suite-job-details-raw"]') || {}).textContent || null : null,
      issue: (document.querySelector(s + '[data-testid="fsh-issue"]') || {}).textContent || null } }, SH)
  PL.step(f3.raw === CAUSE.replace(/\.$/, '') && f3.row && !/request|Generation/i.test(f3.row) && f3.issue === CAUSE.replace(/\.$/, ''),
    `${at} M-35: the Jobs card (line and Details) and the Video message show only the reason, no "Generation request is invalid:" prefix ${JSON.stringify(f3)}`)
  await PL.shot('w11-m35-jobs')
  await page.keyboard.press('Escape')

  // ---- 2. M-153 ------------------------------------------------------------
  const HERMES_FILL = () => { const st = document.createElement('style'); st.id = 'w11-hermes-fill'
    st.textContent = ':root{--ui-bg-primary:color-mix(in srgb,var(--ui-accent) 0%,color-mix(in srgb,var(--ui-base) 10%,transparent))}'; document.head.appendChild(st) }
  const LIB = '[data-testid="film-suite-media"]'
  for (const size of SIZES) {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    await PL.install('full', { before: [HERMES_FILL] })
    await page.waitForSelector('[data-slot="image"] [data-image-workbench]', { timeout: 8000 }).catch(() => {})
    await page.click('[data-testid="film-suite-media-tab"]').catch(() => {})
    await page.waitForSelector(LIB + ' [data-testid="media-tile"]', { timeout: 8000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const tag = `${size.tag} ${mode}`
      const probe = () => page.evaluate(l => {
        const lib = document.querySelector(l); if (!lib) return null
        const alpha = c => { const f = c.match(/^color\(\w[\w-]*\s+([^)]+)\)$/); if (f) { const a = f[1].split('/')[1]; return a === undefined ? 1 : Number(a.trim()) }
          const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return p.length > 3 ? p[3] : 1 }
        const r = lib.getBoundingClientRect()
        const pts = []
        for (const fx of [0.05, 0.3, 0.55, 0.8, 0.97]) for (const fy of [0.15, 0.5, 0.85]) pts.push([r.left + r.width * fx, r.top + r.height * fy])
        for (const sel of ['[data-testid="media-compare"] .fsp-m-cbox', '[data-testid="media-compare-close"]']) for (const e of lib.querySelectorAll(sel)) { const b = e.getBoundingClientRect(); pts.push([b.left + 2, b.top + 2], [b.right - 2, b.bottom - 2], [b.left + b.width / 2, b.top + b.height / 2]) }
        const leaks = pts.map(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && !lib.contains(hit) ? { x: Math.round(x), y: Math.round(y), hit: (hit.closest('[data-testid]') || hit).getAttribute('data-testid') || hit.className } : null }).filter(Boolean)
        const cmp = [...lib.querySelectorAll('[data-testid="media-compare"] .fsp-m-cbox')].map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)] })
        const close = lib.querySelector('[data-testid="media-compare-close"]'); const cb = close && close.getBoundingClientRect()
        const slot = lib.closest('[data-slot="media"]'); const translucent = [lib, slot].filter(Boolean).map(e => alpha(getComputedStyle(e).backgroundColor)).filter(a => a > 0 && a < 1)
        return { bg: getComputedStyle(lib).backgroundColor, alpha: alpha(getComputedStyle(lib).backgroundColor), translucent, libRight: Math.round(r.right), points: pts.length, leaks, cmp, close: cb ? [Math.round(cb.left), Math.round(cb.right)] : null }
      }, LIB)
      const g = await probe()
      PL.step(g && g.alpha === 1 && !g.translucent.length && g.leaks.length === 0, `${at} M-153 ${tag}: the Media library has its own opaque background and no point of it shows the Image page ${JSON.stringify(g)}`)
      if (mode === 'dark') {
        // Compare two pictures: the pair and Close compare stay inside the library, over nothing of Image.
        await page.click(LIB + ' [data-testid="media-select"]').catch(() => {})
        for (const c of ['b', 'c']) await page.click(LIB + ' [data-testid="media-tile"][data-id="imgjob_' + c.repeat(32) + '"]').catch(() => {})
        await page.click(LIB + ' [data-testid="media-compare-open"]').catch(() => {})
        await page.waitForFunction(l => document.querySelectorAll(l + ' [data-testid="media-compare"] img').length === 2, LIB, { timeout: 5000 }).catch(() => {})
        const c = await probe()
        PL.step(c && c.cmp.length === 2 && c.close && c.leaks.length === 0 && c.cmp[1][1] <= c.libRight && c.close[1] <= c.libRight,
          `${at} M-153 ${tag}: Compare A | B and Close compare lie inside the library, nothing of the Image inspector or prompt over or under them ${JSON.stringify(c)}`)
        await PL.shot('w11-m153-compare-' + size.tag)
        await page.click(LIB + ' [data-testid="media-compare-close"]').catch(() => {})
        await page.waitForFunction(l => !document.querySelector(l + ' [data-testid="media-compare"]'), LIB, { timeout: 3000 }).catch(() => {})
      } else await PL.shot('w11-m153-library-' + size.tag + '-light')
    }
    await theme(page, 'dark')
  }
  PL.frame = null

  // ---- 4. M-166 ------------------------------------------------------------
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
  PL.pushEvents = true
  const HOLD = () => { const base = window.fakeRest; window.__w11b = { hold: false, reads: 0 }
    window.fakeRest = async (u, o) => { if (u !== '/suite/bridge/actions') return base(u, o); window.__w11b.reads++; const out = await base(u, o); if (window.__w11b.hold) await new Promise(r => setTimeout(r, 600)); return out } }
  await PL.install('full', { before: [seedScript(frameData()), FRAME_FAKE, HOLD] })
  await page.waitForFunction(() => (window.__emitted || []).some(e => e.name === 'hello') && window.__fm.bridge.window, null, { timeout: 8000 }).catch(() => {})
  // Idle: the document is hidden (no input, nothing visible), as on the bench.
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')) })
  await page.waitForFunction(() => window.__w11b.reads >= 0, null, { timeout: 1000 })
  // The agent, as continuo_suite_action does it: enqueue, (maybe) push, wait 4 s for the ack, else withdraw.
  const agent = (want, opts) => page.evaluate(async ([p, o]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000, t0 = Date.now()
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: 'open_page', payload: { page: p }, created_at: now, expires_at: now + 30 })
    if (o.push) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 80; i++) { const a = B.acks.find(x => x.action_id === id); if (a) return { ok: a.ack.ok, ms: Date.now() - t0 }; await new Promise(r => setTimeout(r, 50)) }
    const at = B.pending.findIndex(x => x.action_id === id); if (at >= 0) B.pending.splice(at, 1)
    return { ok: false, withdrawn: true, ms: Date.now() - t0 }
  }, [want, opts])
  const a1 = await agent('script', { push: false })
  const pg1 = await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page)
  PL.step(a1.ok === true && pg1 === 'script', `${at} M-166: idle window, push on, the action's push never arrives: the page still reads and acknowledges it within the agent's 4 s ${JSON.stringify({ ...a1, page: pg1 })}`)
  // A push that lands while a read is in flight: the first action's read is held 600 ms, the second is pushed meanwhile.
  await page.evaluate(() => { window.__w11b.hold = true })
  const [b1, b2] = await Promise.all([agent('image', { push: true }), page.waitForFunction(() => window.__w11b.reads > 0, null, { timeout: 1000 }).then(() => agent('timeline', { push: true }))])
  await page.evaluate(() => { window.__w11b.hold = false })
  const pg2 = await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page)
  PL.step(b1.ok === true && b2.ok === true && b2.ms < 4000 && pg2 === 'timeline', `${at} M-166: a second action pushed while the first one's read is in flight is read too, both acknowledged within 4 s ${JSON.stringify({ b1, b2, page: pg2 })}`)

  // ---- 5. M-202 (lane w11-fixb) ---------------------------------------------
  // The Image and Music bridges follow the suite bridge's rule: in event mode actions are polled every 2 s under the
  // push hint. Before, an idle window (document hidden) read them only on the bridge.action hint (Image safety net
  // 10 s while visible, none hidden; Music the same), while the agent waits 4 s (Image) / 3 s (Music) for the ack.
  // Idle window on Shoot, push on, the action's push never arrives: both hidden bridges read and acknowledge it in time.
  const MUSICQ = () => { const base = window.fakeRest; window.__w11m = { windows: [], pending: [], acks: {} }
    window.fakeRest = async (u, o) => { const M = window.__w11m, b = (o && o.body) || {}
      if (u === '/music/bridge/state' && b.window_id && !M.windows.includes(b.window_id)) M.windows.push(b.window_id)
      if (u === '/music/bridge/actions') return { ok: true, actions: M.pending.filter(a => a.window_id === b.window_id) }
      if (u === '/music/bridge/ack') { M.pending = M.pending.filter(a => a.action_id !== b.action_id); M.acks[b.action_id] = b.ack; return { ok: true } }
      return base(u, o) } }
  // Image opened first, then Shoot: Image and Music stay mounted behind Shoot (their bridges publish, as in PUSH c).
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { before: [seedScript(frameData()), FRAME_FAKE, MUSICQ] })
  await page.waitForFunction(() => (window.__emitted || []).some(e => e.name === 'hello') && window.__fake.bridge.window && window.__fake.bridge.state, null, { timeout: 8000 }).catch(() => {})
  await page.click('[data-testid="frame-page-shoot"]').catch(() => {})
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page === 'shoot' && window.__w11m.windows.length > 0, null, { timeout: 8000 }).catch(() => {})
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')) })
  // The agent as _handle_image_action / _handle_music_action do it: enqueue without a push, wait for the ack, else withdraw.
  const agentOn = (surface, waitMs) => page.evaluate(async ([sf, w]) => {
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000, t0 = Date.now()
    const Q = sf === 'image' ? window.__fake.bridge : window.__w11m
    const win = sf === 'image' ? Q.window : Q.windows[Q.windows.length - 1]
    Q.pending.push(sf === 'image'
      ? { schema: 'studio.image-ui-action/1', action_id: id, window_id: win, action: 'set_seed', payload: { seed: 4242 }, expected_revision: null, context_key: Q.state.context_key, created_at: now, expires_at: now + 30 }
      : { schema: 'studio.music-ui-action/1', action_id: id, window_id: win, action: 'pause', payload: {}, created_at: now, expires_at: now + 30 })
    while (Date.now() - t0 < w) { const a = Q.acks[id]; if (a) return { ok: a.ok, ms: Date.now() - t0 }; await new Promise(r => setTimeout(r, 50)) }
    const i = Q.pending.findIndex(x => x.action_id === id); if (i >= 0) Q.pending.splice(i, 1)
    return { ok: false, withdrawn: true, ms: Date.now() - t0 }
  }, [surface, waitMs])
  const m1 = await agentOn('image', 4000)
  PL.step(m1.ok === true && m1.ms < 4000, `${at} M-202: idle window, push on, the Image action's push never arrives: the hidden Image bridge reads and acknowledges it within the agent's 4 s ${JSON.stringify(m1)}`)
  const m2 = await agentOn('music', 3000)
  PL.step(m2.ok === true && m2.ms < 3000, `${at} M-202: idle window, push on, the Music action's push never arrives: the hidden Music bridge reads and acknowledges it within the agent's 3 s ${JSON.stringify(m2)}`)
  PL.pushEvents = false
}
