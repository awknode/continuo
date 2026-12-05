'use strict'
// Film Suite page-live section StartBridge (FRM-028; run alone with --only StartBridge).
// Measured in the real app: the suite stood open on Start with no project chosen and Hermes saw 0 connected
// windows (last state file hours old): the suite bridge mounted only after the project decision
// (context-shell.js FilmSuitePage). Now, before any decision:
// 1. the window publishes page start, no project, and the Recent tiles (id, name, available) as start.recent;
// 2. open_page to a page is refused with a reason (no project yet); open_project on a missing folder is refused;
// 3. open_project on a Recent tile opens it exactly like the tile (the same /projects/open-recent), the page leaves
//    Start, and the window keeps ONE id (no second connected window: suite_window_ambiguous for 20 s);
// 4. back on Start (open_page start), no_project chooses Loose work, and the published state follows.
// 5. Measured in the bench (install100): right after open_project the backend timed out once (5 s, project load) and
//    the bridge rested 60 s: Hermes saw no window for a minute. A timeout is not a missing route: the next state and the
//    next action read come within the agent's 4 s; only a refusal (not ok / 404) rests.
// 7. FRM-026: on a decided page (Image, Loose work) open_project switches the open window to the project through the bar's
//    steps (the project chip, then Start's tile: the same /projects/open-recent) and the window keeps its one id;
//    before, the answer was start_not_open and the window stayed on Loose work.
// 8. With an unsaved Audio timing draft the hand sees the decision dialog; Hermes is refused unsaved_changes, the dialog
//    stays for the artist, the draft (90 BPM) and the project are unchanged, nothing is opened.
// 6. HER-048: the Image and Music bridges follow the same rule. In event mode they beat every 15 s; one backend timeout
//    on a state publish used to leave the window unpublished until the next beat (Hermes: connected for 20 s, so a
//    window could drop out). Now a failed publish is sent again within 3 s.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'StartBridge'
  const HARBOUR = 'prj_' + '7'.repeat(32), OLD = 'prj_' + '8'.repeat(32)
  const RECENT = () => { const base = window.fakeRest; window.__sb = { windows: [], opens: [], failState: 0, failActions: 0, stateFailAt: 0, actionsFailAt: 0, okStates: [] }
    window.fakeRest = (u, o) => {
      if (u === '/suite/bridge/state' && window.__sb.failState > 0) { window.__sb.failState -= 1; window.__sb.stateFailAt = Date.now(); return Promise.reject(new Error('Timed out connecting to Hermes backend after 5000ms')) }
      if (u === '/suite/bridge/actions' && window.__sb.failActions > 0) { window.__sb.failActions -= 1; window.__sb.actionsFailAt = Date.now(); return Promise.reject(new Error('Timed out connecting to Hermes backend after 5000ms')) }
      if (u === '/suite/bridge/state') window.__sb.okStates.push(Date.now())
      if (u === '/suite/bridge/state' && o && o.body && !window.__sb.windows.includes(o.body.window_id)) window.__sb.windows.push(o.body.window_id)
      if (u === '/projects/recent') return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', available: true }, { project_id: 'prj_' + '8'.repeat(32), name: 'Old reel', available: false }] })
      if (u === '/projects/open-recent') { window.__sb.opens.push(o.body.project_id); return Promise.resolve({ project: { project_id: o.body.project_id, name: 'Harbour film', revision: 1 }, shoot: { revision: 1, state: {} } }) }
      return base(u, o) } }
  // The agent as continuo_suite_action does it: enqueue, push the hint, wait for the ack (open_project: 20 s).
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const last = () => page.evaluate(() => { const s = window.__fm.bridge.states; return s.length ? s[s.length - 1] : null })
  const pageAttr = () => page.evaluate(() => { const p = document.querySelector('[data-testid="film-suite-page"]'); return p ? { page: p.dataset.page || null, screen: p.dataset.screen || null } : null })

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, RECENT] })
  await page.waitForSelector('[data-testid="project-start"] [data-testid="project-recent"]', { timeout: 8000 }).catch(() => {})

  // 1. Start before any decision: connected, page start, the Recent tiles.
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.start && l.start.recent.length === 2 }, null, { timeout: 6000 }).catch(() => {})
  const s0 = await last()
  PL.step(Boolean(s0) && s0.page === 'start' && s0.screen === 'start' && s0.project === null && s0.start && s0.start.busy === ''
    && JSON.stringify(s0.start.recent) === JSON.stringify([{ project_id: HARBOUR, name: 'Harbour film', available: true }, { project_id: OLD, name: 'Old reel', available: false }]),
    `${at} 1: on Start before any project decision the window publishes page start, no project, and the two Recent tiles with their availability ${JSON.stringify(s0 && { page: s0.page, screen: s0.screen, project: s0.project, start: s0.start })}`)

  // 2. Refusals with a reason; nothing opens.
  const r1 = await agent('open_page', { page: 'image' })
  const r2 = await agent('open_project', { project_id: OLD })
  const p2 = await pageAttr(), opens2 = await page.evaluate(() => window.__sb.opens.length)
  PL.step(r1 && r1.ok === false && r1.reason_code === 'project_not_chosen' && r2 && r2.ok === false && r2.reason_code === 'project_folder_missing' && p2.screen === 'start' && opens2 === 0,
    `${at} 2: before a decision open_page image is refused (no project) and open_project on the missing folder is refused; Start stays, nothing is opened ${JSON.stringify({ r1, r2, p2, opens2 })}`)

  // 3. open_project = the Recent tile: the same open, the page leaves Start, one window id throughout.
  const r3 = await agent('open_project', { project_id: HARBOUR })
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen !== 'start', null, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id }, HARBOUR, { timeout: 6000 }).catch(() => {})
  const p3 = await pageAttr(), s3 = await last(), sb3 = await page.evaluate(() => ({ windows: window.__sb.windows.slice(), opens: window.__sb.opens.slice() }))
  const chip = await page.evaluate(() => (document.querySelector('[data-testid="film-suite-project"]') || {}).textContent || '')
  PL.step(r3 && r3.ok === true && r3.applied && r3.applied.project_id === HARBOUR && sb3.opens.length === 1 && sb3.opens[0] === HARBOUR && p3.screen !== 'start' && p3.page === 'image'
    && s3 && s3.page === 'image' && s3.project && s3.project.name === 'Harbour film' && s3.start === null && /Harbour film/.test(chip) && sb3.windows.length === 1,
    `${at} 3: open_project opens the Recent tile's project once (same /projects/open-recent), the page leaves Start for Image, the chip and the published state name it, and the window kept one id ${JSON.stringify({ r3, p3, s3: s3 && { page: s3.page, project: s3.project, start: s3.start }, chip, sb3 })}`)

  // 4. Back on Start from the decided page, then Loose work by the agent.
  const r4 = await agent('open_page', { page: 'start' })
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.page === 'start' && l.start && l.start.recent.length === 2 }, null, { timeout: 6000 }).catch(() => {})
  const s4 = await last()
  const r5 = await agent('no_project', {})
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.page !== 'start' && l.project === null }, null, { timeout: 6000 }).catch(() => {})
  const s5 = await last(), p5 = await pageAttr(), w5 = await page.evaluate(() => window.__sb.windows.length)
  PL.step(r4 && r4.ok === true && s4 && s4.page === 'start' && s4.project && s4.project.project_id === HARBOUR && s4.start && s4.start.recent.length === 2
    && r5 && r5.ok === true && s5 && s5.project === null && s5.page !== 'start' && s5.start === null && p5.screen !== 'start' && w5 === 1,
    `${at} 4: open_page start shows Start over the project with the Recent tiles in the state; no_project then chooses Loose work like its tile, same window ${JSON.stringify({ r4, s4: s4 && { page: s4.page, project: s4.project }, r5, s5: s5 && { page: s5.page, project: s5.project, start: s5.start }, p5, w5 })}`)
  await PL.shot('start-bridge-loose')

  // 5. A backend timeout on the state and on the action read is retried, not rested for a minute.
  await page.evaluate(() => { window.__sb.failState = 1; window.__sb.failActions = 1 })
  await page.waitForFunction(() => window.__sb.stateFailAt > 0 && window.__sb.actionsFailAt > 0, null, { timeout: 20000 }).catch(() => {})
  await page.waitForFunction(() => window.__sb.okStates.some(t => t > window.__sb.stateFailAt), null, { timeout: 6000 }).catch(() => {})
  const g5 = await page.evaluate(() => { const S = window.__sb, next = S.okStates.find(t => t > S.stateFailAt); return { stateFailed: S.stateFailAt > 0, actionsFailed: S.actionsFailAt > 0, stateGapMs: next && S.stateFailAt ? next - S.stateFailAt : null } })
  const r6 = await page.evaluate(async () => {
    const B = window.__fm.bridge, t0 = Date.now()
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: 'open_page', payload: { page: 'timeline' }, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 80; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return { ok: k.ack.ok, ms: Date.now() - t0 }; await new Promise(r => setTimeout(r, 50)) }
    return { ok: false, ms: Date.now() - t0 }
  })
  PL.step(g5.stateFailed && g5.actionsFailed && g5.stateGapMs != null && g5.stateGapMs < 3000 && r6.ok === true && r6.ms < 4000,
    `${at} 5: after one backend timeout on the state and one on the action read, the state is published again within 3 s and an agent action without a push hint is acknowledged within the agent's 4 s, no 60 s rest ${JSON.stringify({ g5, r6 })}`)
  // 6. Image and Music: one backend timeout on a state publish is retried within 3 s (event mode, 15 s heartbeat).
  const FAIL_PANES = () => { const base = window.fakeRest; window.__pb = { fail: { image: 0, music: 0 }, failAt: { image: 0, music: 0 }, ok: { image: [], music: [] } }
    window.fakeRest = (u, o) => {
      const kind = u === '/image/bridge/state' ? 'image' : u === '/music/bridge/state' ? 'music' : null
      if (kind && window.__pb.fail[kind] > 0) { window.__pb.fail[kind] -= 1; window.__pb.failAt[kind] = Date.now(); return Promise.reject(new Error('Timed out connecting to Hermes backend after 5000ms')) }
      if (kind) window.__pb.ok[kind].push(Date.now())
      return base(u, o) } }
  PL.pushEvents = true
  try {
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'music' })
    await PL.install('full', { before: [seedScript(frameData()), FRAME_FAKE, FAIL_PANES] })
    await page.waitForFunction(() => window.__fake.pings >= 1 && window.__pb.ok.music.length > 0, null, { timeout: 10000 }).catch(() => {})
    const r7 = await agent('open_page', { page: 'image' })
    await page.waitForFunction(() => window.__pb.ok.image.length > 0 && window.__pb.ok.music.length > 0, null, { timeout: 10000 }).catch(() => {})
    await page.evaluate(() => { window.__pb.fail.image = 1; window.__pb.fail.music = 1 })
    await page.waitForFunction(() => window.__pb.failAt.image > 0 && window.__pb.failAt.music > 0, null, { timeout: 20000 }).catch(() => {})
    await page.waitForFunction(() => ['image', 'music'].every(k => window.__pb.ok[k].some(t => t > window.__pb.failAt[k])), null, { timeout: 6000 }).catch(() => {})
    const g7 = await page.evaluate(() => Object.fromEntries(['image', 'music'].map(k => { const P = window.__pb, next = P.ok[k].find(t => t > P.failAt[k]); return [k, { failed: P.failAt[k] > 0, gapMs: next && P.failAt[k] ? next - P.failAt[k] : null }] })))
    PL.step(r7 && r7.ok === true && ['image', 'music'].every(k => g7[k].failed && g7[k].gapMs != null && g7[k].gapMs < 3000),
      `${at} 6: in event mode (15 s heartbeat) one backend timeout on the Image and on the Music state publish is retried within 3 s, so neither window drops out of Hermes' 20 s freshness ${JSON.stringify({ r7, g7 })}`)
  } finally {
    PL.pushEvents = false
  }
  // 7. open_project from a decided page (Image, Loose work): the window switches to the project, one window id.
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { session: null, before: [seedScript(frameData()), FRAME_FAKE, RECENT] })
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.page === 'image' && l.project === null }, null, { timeout: 8000 }).catch(() => {})
  const r8 = await agent('open_project', { project_id: HARBOUR })
  await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id }, HARBOUR, { timeout: 6000 }).catch(() => {})
  const p8 = await pageAttr(), s8 = await last(), sb8 = await page.evaluate(() => ({ windows: window.__sb.windows.slice(), opens: window.__sb.opens.slice() }))
  const chip8 = await page.evaluate(() => (document.querySelector('[data-testid="film-suite-project"]') || {}).textContent || '')
  PL.step(r8 && r8.ok === true && r8.applied && r8.applied.project_id === HARBOUR && sb8.opens.length === 1 && sb8.opens[0] === HARBOUR && p8.screen !== 'start'
    && s8 && s8.project && s8.project.name === 'Harbour film' && /Harbour film/.test(chip8) && sb8.windows.length === 1,
    `${at} 7: on a decided page (Image, Loose work) open_project switches the open window to the project with the same /projects/open-recent as Start's tile; chip and state name it; one window id ${JSON.stringify({ r8, p8, s8: s8 && { page: s8.page, project: s8.project }, chip8, sb8 })}`)

  // 8. Changed by w17-gatefix (maintainer decision, Audio inspector after Tafel 2: no Save / Discard, every timing edit is stored
  //    at once as one undo step): a BPM typed in the inspector's Tempo section is stored at once, so no unsaved draft is left;
  //    open_project by Hermes is not refused, no decision dialog appears, the project opens and the edit stays stored (revision +1).
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'music' })
  PL.shootLive = true
  try {
    await PL.install('full', { session: null, before: [seedScript(frameData()), FRAME_FAKE, RECENT] })
    await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    const SH = '[data-slot="shoot"] ', MT = SH + '[data-testid="fmu-timing"] '
    await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 9000 }).catch(() => {})
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    const BPM = SH + '[data-blk="tempo"] input[aria-label="BPM in beats per minute"]'
    await page.waitForSelector(BPM, { timeout: 9000 })
    const tmNow = () => page.evaluate(() => { const by = window.__fake.tm.by, k = Object.keys(by)[0]; return k ? { revision: by[k].revision, tempo: by[k].body && by[k].body.tempo } : { revision: 0, tempo: null } })
    const t0 = await tmNow()
    await page.fill(BPM, '90')
    const stored9 = await page.waitForFunction(r0 => { const by = window.__fake.tm.by, k = Object.keys(by)[0]; return Boolean(k && by[k].revision === r0 + 1 && by[k].body && by[k].body.tempo && by[k].body.tempo.mode === 'fixed' && by[k].body.tempo.bpm === 90) }, t0.revision, { timeout: 8000 }).then(() => true, () => false)
    const r9 = await agent('open_project', { project_id: HARBOUR })
    await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id }, HARBOUR, { timeout: 6000 }).catch(() => {})
    const dlg = page.locator('[role="alertdialog"][aria-label="Unsaved timing changes"]')
    const s9 = await last(), p9 = await pageAttr(), opens9 = await page.evaluate(() => window.__sb.opens.slice()), t9 = await tmNow()
    PL.step(stored9 && r9 && r9.ok === true && r9.applied && r9.applied.project_id === HARBOUR && await dlg.count() === 0 && opens9.length === 1 && opens9[0] === HARBOUR
      && s9 && s9.project && s9.project.project_id === HARBOUR && p9.screen !== 'start' && t9.revision === t0.revision + 1 && t9.tempo && t9.tempo.mode === 'fixed' && t9.tempo.bpm === 90,
      `${at} 8: a BPM typed in Audio's Tempo section (90) is stored at once (revision ${t0.revision} -> ${t9.revision}), so open_project is not refused: no decision dialog, the project opens, the stored timing keeps the edit ${JSON.stringify({ stored9, r9, dialogs: await dlg.count(), opens9, p9, project: s9 && s9.project, t9 })}`)
  } finally {
    PL.shootLive = false
  }
}
