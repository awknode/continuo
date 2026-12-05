'use strict'
// Film Suite page-live section FrameBar (lane w1-frame, item 1; run alone with --only FrameBar).
// The Continuo bar R2 (board E1v3-r2b, approval 1, the frame): our own bar at the BOTTOM of the plugin,
// project switcher left, Start + the pages in the middle, jobs right; the same bar on the full page and in
// the 496 px split tile (icons only there except the current page). Measured:
// - present at the bottom of the plugin area, 34 px high, full width, in both sizes
// - page order Script · Audio · Image · Video · Cut · Deliver (Script first, always present, even with no script)
// - the current page is marked (aria-selected, aria-current) and keeps its label at 496; the others are icons
// - keyboard: one tab stop on the pages (roving), Arrow keys move along, Tab order project -> Media -> pages -> jobs
// - every page mounts its existing module on a click (Image workbench, Shoot, Music, Timeline, Deliver sheet, Script)
// - the agent opens a page through the same handler (continuo_suite_action open_page) and reads the same state
// - the dirty guard still asks: with an unsaved Audio timing draft the project switcher shows the existing
//   decision dialog in Audio and nothing changes until it is answered
// - Hermes' status bar keeps only the running-job item (no project chip)
const { FRAME_FAKE, agentOpenPage, frameData, lastBridge, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'FrameBar'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const BAR = '[data-testid="frame-bar"]'
  const bar = () => page.evaluate(sel => {
    const b = document.querySelector(sel); if (!b) return null
    const host = document.querySelector('#page').getBoundingClientRect(), r = b.getBoundingClientRect()
    const tabs = [...b.querySelectorAll('[role="tab"]')].map(t => ({ id: t.dataset.page, label: t.getAttribute('aria-label'), text: t.textContent.trim(), on: t.getAttribute('aria-selected') === 'true', cur: t.getAttribute('aria-current'), tab: t.tabIndex, h: Math.round(t.getBoundingClientRect().height), w: Math.round(t.getBoundingClientRect().width) }))
    const work = document.querySelector('[data-testid="film-suite-work"]')
    return { top: Math.round(r.top - host.top), bottom: Math.round(host.bottom - r.bottom), h: Math.round(r.height), w: Math.round(r.width), hostW: Math.round(host.width), compact: b.dataset.compact,
      workAbove: work ? Math.round(work.getBoundingClientRect().bottom) <= Math.round(r.top) + 1 : null,
      left: Math.round(b.querySelector('[data-testid="film-suite-project"]').getBoundingClientRect().left - r.left), right: Math.round(r.right - b.querySelector('[data-testid="film-suite-jobs-toggle"]').getBoundingClientRect().right),
      project: b.querySelector('[data-testid="film-suite-project"]').textContent.trim(), caret: b.querySelectorAll('[data-testid="film-suite-project"] svg.fsb-caret').length, tabs }
  }, BAR)
  const pageAttr = () => page.evaluate(() => { const p = document.querySelector('[data-testid="film-suite-page"]'); return { page: p.dataset.page, module: p.dataset.module, screen: p.dataset.screen } })
  // The page slots only (top-level [data-slot]); the Cut editor's own data-slot parts inside a slot are not page slots.
  const shownSlot = () => page.evaluate(() => [...document.querySelectorAll('[data-slot]')].filter(s => !(s.parentElement && s.parentElement.closest('[data-slot]')) && !s.hidden && s.getClientRects().length).map(s => s.dataset.slot))
  const boot = async size => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    // p0-fix item 1: the Cut is a real, read cut without clips (the sample fixture with every track emptied); before,
    // the fake had no cut at all, so Cut showed its read error and "Deliver without clips" was never exercised.
    const emptyCut = (() => { const s = JSON.parse(JSON.stringify(frameData().booth)); for (const t of s.timelines) { for (const k of t.tracks) { k.items = []; delete k.music }; t.transitions = []; t.markers = [] } return s })()
    await PL.install('full', { before: [seedScript(frameData({ views, timeline: emptyCut })), FRAME_FAKE] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 77 }) }, PROJECT)
    await page.waitForSelector(BAR, { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(400)
  }

  for (const size of SIZES) {
    const W = size.tag
    await boot(size)
    const b = await bar()
    // A build without the bar (7b13841: the top header) fails here and stops: everything below needs the bar.
    PL.step(Boolean(b), `${at} ${W}: the Continuo bar is rendered ([data-testid=frame-bar])`)
    if (!b) return
    // 1. Present at the bottom of the plugin area, full width, one 34 px row; the work sits above it.
    PL.step(b && b.bottom === 0 && b.h === 36 && b.w === b.hostW && b.workAbove && b.left <= 8 && b.right <= 8,
      `${at} ${W}: the bar is the plugin's bottom row (36 px, DESIGN.md Shared components 8, full width ${b && b.w}/${b && b.hostW}, work above it), project at the left edge, jobs at the right ${JSON.stringify(b && { top: b.top, bottom: b.bottom, h: b.h, left: b.left, right: b.right })}`)
    // 2. Order and labels (approved names; internal ids unchanged).
    const order = b ? b.tabs.map(t => t.id) : []
    const labels = b ? b.tabs.map(t => t.label) : []
    PL.step(JSON.stringify(order) === '["start","script","music","image","shoot","timeline","deliver"]' && JSON.stringify(labels) === '["Start","Script","Audio","Image","Video","Cut","Deliver"]',
      `${at} ${W}: Start, then Script · Audio · Image · Video · Cut · Deliver (ids start,script,music,image,shoot,timeline,deliver) ${JSON.stringify(labels)}`)
    PL.step(b && !b.tabs.some(t => /media/i.test(t.label)), `${at} ${W}: Media is not a page of the bar (stage 3 A)`)
    // 3. Current page marked; at 496 only it keeps its label (board).
    const on = b ? b.tabs.filter(t => t.on) : []
    const named = b ? b.tabs.filter(t => t.text).map(t => t.id) : []
    const wantNamed = size.frame ? ['image'] : ['script', 'music', 'image', 'shoot', 'timeline', 'deliver']
    PL.step(on.length === 1 && on[0].id === 'image' && on[0].cur === 'page' && JSON.stringify(named) === JSON.stringify(wantNamed) && b.compact === (size.frame ? 'true' : 'false'),
      `${at} ${W}: Image is the current page (aria-selected + aria-current); labels shown on ${JSON.stringify(named)} (Start is the house alone; at 496 only the current page)`)
    PL.step(b && b.tabs.every(t => t.h >= 24 && t.w >= 24), `${at} ${W}: every page control is >= 24 x 24 px ${JSON.stringify(b && b.tabs.map(t => [t.id, t.w, t.h]))}`)
    if (size.frame) PL.step(b.project === '' && b.caret === 1, `${at} 496: the project switcher is its icon and caret only (name in its label; w15-shell FRM-041: the caret is a drawn chevron) "${b.project}" caret ${b.caret}`)
    else PL.step(/^Harbour film/.test(b.project), `${at} 1600: the project switcher names the project "${b.project}"`)

    // 4. Every page mounts its existing module, by click.
    const want = { script: 'script', music: 'shoot', image: 'image', shoot: 'shoot', timeline: 'timeline' }
    const seen = {}
    for (const id of ['script', 'music', 'shoot', 'timeline', 'image']) {
      await page.click(`${BAR} [data-testid="frame-page-${id}"]`); await page.waitForTimeout(500)
      const a = await pageAttr(), slots = await shownSlot()
      const inside = await page.evaluate(id => ({
        script: Boolean(document.querySelector('[data-slot="script"] [data-testid="script-shell"]')),
        music: Boolean(document.querySelector('[data-slot="shoot"] [data-side="music"]:not([hidden]) [data-testid="fmu"]')),
        shoot: Boolean(document.querySelector('[data-slot="shoot"] [data-side="shoot"]:not([hidden]) [data-testid="fsh"]')),
        timeline: Boolean(document.querySelector('[data-slot="timeline"] [data-testid="tl"]')),
        image: Boolean(document.querySelector('[data-slot="image"] [data-image-workbench="true"]'))
      })[id], id)
      const sel = await page.evaluate(() => (document.querySelector('[data-testid="frame-bar"] [role="tab"][aria-selected="true"]') || { dataset: {} }).dataset.page)
      seen[id] = { page: a.page, slots, inside, sel }
    }
    PL.step(Object.entries(seen).every(([id, s]) => s.page === id && s.sel === id && s.inside && s.slots.length === 1 && s.slots[0] === want[id]),
      `${at} ${W}: each page tab shows its existing module in its own slot (Script shell, Music, Shoot, Timeline, Image workbench) and marks itself ${JSON.stringify(seen)}`)
    PL.step((await page.evaluate(() => window.__storage['filmSuite.page.module'])) === 'image', `${at} ${W}: the open page is remembered under the old key (filmSuite.page.module = image)`)
    // p0-fix item 1 (maintainer review): Deliver ALWAYS opens, also on a cut without clips (the
    // fake cut is empty): the page is Deliver, its one primary is disabled with the action + shortcut as tooltip, and
    // no sentence explains why (VISION Never 1). The base dropped the request and stayed on Cut.
    await page.click(`${BAR} [data-testid="frame-page-deliver"]`)
    await page.waitForSelector('[data-slot="timeline"] [data-testid="tl-deliver-go"]', { timeout: 6000 }).catch(() => {})
    const dv = await pageAttr()
    const dg = await page.evaluate(() => { const b = document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver-go"]'); return b ? { disabled: b.disabled, title: b.title, primary: b.classList.contains('fw-btn-primary'), blocked: Boolean(document.querySelector('[data-testid="tl-deliver-blocked"]')), note: Boolean(document.querySelector('[data-testid="tl-deliver-note"]')) } : null })
    PL.step(dv.module === 'timeline' && dv.page === 'deliver' && await page.locator('[data-testid="tl-deliver"]').count() === 1 && dg && dg.primary && dg.disabled === true && dg.title === 'Add to render queue (Ctrl+Enter)' && !dg.blocked && !dg.note,
      `${at} ${W}: Deliver on a cut without clips opens the Deliver page; its primary is disabled (tooltip = action + shortcut), no explaining text ${JSON.stringify({ dv, dg })}`)
    await page.click(`${BAR} [data-testid="frame-page-image"]`); await page.waitForTimeout(400)

    // 5. Keyboard: Tab order project -> Media -> the current page (one stop) -> jobs; arrows move the pages.
    await page.focus(`${BAR} [data-testid="film-suite-project"]`)
    const order2 = [await page.evaluate(() => document.activeElement.dataset.testid)]
    // w2-shell: the Media column's toggle follows Media in the bar. Design change w39-p2-chrome: it is there at every
    // width (shown or hidden), not only for the closed 496 drawer.
    const col = ['media-col-show']
    for (let i = 0; i < 3 + col.length; i++) { await page.keyboard.press('Tab'); order2.push(await page.evaluate(() => document.activeElement.dataset.testid || document.activeElement.dataset.page)) }
    PL.step(JSON.stringify(order2) === JSON.stringify(['film-suite-project', 'film-suite-media-tab', ...col, 'frame-page-image', 'film-suite-jobs-toggle']), `${at} ${W}: Tab walks project -> Media${col.length ? ' -> Show Media' : ''} -> the current page (one stop for all pages) -> jobs ${JSON.stringify(order2)}`)
    await page.focus(`${BAR} [data-testid="frame-page-image"]`)
    await page.keyboard.press('ArrowLeft'); const l1 = await page.evaluate(() => document.activeElement.dataset.page)
    await page.keyboard.press('Home'); const h1 = await page.evaluate(() => document.activeElement.dataset.page)
    await page.keyboard.press('End'); const e1 = await page.evaluate(() => document.activeElement.dataset.page)
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
    const ent = await pageAttr()
    const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + ' ' + s.outlineWidth })
    PL.step(l1 === 'music' && h1 === 'start' && e1 === 'deliver' && ent.page === 'timeline' && /solid 2px/.test(ring),
      `${at} ${W}: ArrowLeft/Home/End move the focus along Start + pages (${l1}, ${h1}, ${e1}); Enter opens the focused page (Cut); the focus draws a ring (${ring})`)
    await page.click(`${BAR} [data-testid="frame-page-image"]`); await page.waitForTimeout(300)

    // 6. Agent parity: the state Hermes reads names the page; open_page goes through the bar's handler.
    await page.waitForFunction(() => window.__fm.bridge.states.length > 0, null, { timeout: 6000 }).catch(() => {})
    const st0 = await lastBridge(page)
    PL.step(st0 && st0.schema === 'studio.suite-ui-state/1' && st0.page === 'image' && st0.screen === 'page' && st0.project && st0.project.project_id === PROJECT.project_id && st0.project.name === 'Harbour film' && !JSON.stringify(st0).includes('C:'),
      `${at} ${W}: the agent's page state (continuo_suite_state) says page image, the project, path-free ${JSON.stringify(st0 && { page: st0.page, screen: st0.screen, project: st0.project })}`)
    const ack = await agentOpenPage(page, 'music')
    await page.waitForTimeout(500)
    const ag = await pageAttr(), agSel = await page.evaluate(() => document.querySelector('[data-testid="frame-bar"] [role="tab"][aria-selected="true"]').dataset.page)
    const st1 = await lastBridge(page)
    PL.step(ack && ack.ok === true && ack.applied && ack.applied.page === 'music' && ack.applied.label === 'Audio' && ag.page === 'music' && agSel === 'music' && st1.page === 'music',
      `${at} ${W}: open_page music from the agent = a click on Audio: the page, the bar and the published state all say music ${JSON.stringify({ ack, ag, agSel, st: st1 && st1.page })}`)
    const ackD = await agentOpenPage(page, 'deliver')
    await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page === 'deliver', null, { timeout: 4000 }).catch(() => {})
    PL.step(ackD && ackD.ok === true && ackD.applied && ackD.applied.page === 'deliver' && (await pageAttr()).page === 'deliver',
      `${at} ${W}: the agent's open_page deliver on a cut without clips opens Deliver, like the bar (no redirect to Cut) ${JSON.stringify(ackD)}`)
    await page.click(`${BAR} [data-testid="frame-page-image"]`); await page.waitForTimeout(300)

    // 7. Theme pass: the bar's text and controls in dark and light (measured).
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(150)
      const m = await audit(page, BAR)
      PL.step(m && m.n >= 1 && m.lowC.length === 0 && m.small.length === 0 && m.lowCtl.length === 0 && m.roundCtl.length === 0 && m.sizes.every(px => [11, 12, 14].includes(px)),
        `${at} ${W} ${mode}: bar text ${JSON.stringify(m && m.sizes)} px, contrast >= 4.5:1 (lowest ${m && m.minC}), ${m && m.nCtl} controls >= 24 px, radius <= 4 px ${JSON.stringify(m && { low: m.lowC, ctl: m.lowCtl, round: m.roundCtl })}`)
      await PL.shot(`frame-image-${W}-${mode}`)
      for (const id of ['script', 'music', 'shoot', 'timeline']) { await page.click(`${BAR} [data-testid="frame-page-${id}"]`); await page.waitForTimeout(450); await PL.shot(`frame-${id}-${W}-${mode}`) }
      await page.click(`${BAR} [data-testid="frame-page-image"]`); await page.waitForTimeout(300)
    }
    await theme(page, 'dark')
  }

  // 8. Hermes' status bar: only the running-job item, no project chip (B3 revised).
  const reg = await page.evaluate(() => window.__registered.filter(c => String(c.area).startsWith('statusBar')).map(c => c.area + ':' + c.id))
  PL.step(JSON.stringify(reg) === '["statusBar.right:status"]', `${at}: Hermes' status bar keeps only the job item; no project chip ${JSON.stringify(reg)}`)

  // 9. Changed by w17-gatefix (maintainer decision, Audio inspector after Tafel 2: no Save / Discard, every timing edit is stored
  //    at once as one undo step): a BPM typed in the inspector's Tempo section is stored at once, so the bar's project switcher
  //    and Start open without a decision dialog and the edit stays stored (revision +1, nothing discarded).
  await setSize(PL, SIZES[0])
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music' })
  PL.shootLive = true
  await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE] })
  await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
  await PL.decideNoProject()
  const SH = '[data-slot="shoot"] ', MT = SH + '[data-testid="fmu-timing"] '
  await page.click(`${BAR} [data-testid="frame-page-music"]`); await page.waitForTimeout(400)
  await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
  await require('./audio-edit-open-song.cjs')(page, SH)
  const BPM = SH + '[data-blk="tempo"] input[aria-label="BPM in beats per minute"]'
  await page.waitForSelector(BPM, { timeout: 9000 })
  const tmNow = () => page.evaluate(() => { const by = window.__fake.tm.by, k = Object.keys(by)[0]; return k ? { revision: by[k].revision, tempo: by[k].body && by[k].body.tempo } : { revision: 0, tempo: null } })
  const t0 = await tmNow()
  await page.fill(BPM, '90')
  const stored = await page.waitForFunction(r0 => { const by = window.__fake.tm.by, k = Object.keys(by)[0]; return Boolean(k && by[k].revision === r0 + 1 && by[k].body && by[k].body.tempo && by[k].body.tempo.mode === 'fixed' && by[k].body.tempo.bpm === 90) }, t0.revision, { timeout: 8000 }).then(() => true, () => false)
  const t1 = await tmNow()
  const dlg = page.locator('[role="alertdialog"][aria-label="Unsaved timing changes"]')
  const saveBtns = await page.locator(SH + 'button:has-text("Save"), ' + SH + 'button:has-text("Discard")').count()
  PL.step(stored && t1.revision === t0.revision + 1 && t1.tempo.bpm === 90 && saveBtns === 0 && await dlg.count() === 0,
    `${at}: a BPM typed in Audio's Tempo section (90) is stored at once (revision ${t0.revision} -> ${t1.revision}); no Save / Discard, no unsaved draft ${JSON.stringify({ stored, t1, saveBtns })}`)
  await page.click(`${BAR} [data-testid="frame-page-image"]`)
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page === 'image', null, { timeout: 4000 }).catch(() => {})
  await page.click(`${BAR} [data-testid="film-suite-project"]`); await page.click('[data-testid="project-menu-all"]') // p5d-frm: name -> project menu -> All projects
  await page.waitForSelector('[data-testid="project-start"]', { timeout: 4000 }).catch(() => {})
  const g1 = await pageAttr()
  PL.step(await dlg.count() === 0 && g1.screen === 'start' && await page.locator('[data-testid="project-start"]').count() === 1,
    `${at}: after the stored timing edit the bar's project switcher opens Start at once; no decision dialog ${JSON.stringify(g1)}`)
  const t2 = await tmNow()
  PL.step(t2.revision === t1.revision && t2.tempo && t2.tempo.mode === 'fixed' && t2.tempo.bpm === 90,
    `${at}: the switch keeps the stored edit (90 BPM, revision ${t2.revision}); nothing discarded ${JSON.stringify(t2)}`)
  // Back in Audio, a second stored edit (100 BPM), then the bar's Start: it opens without a question as well.
  await page.click(`${BAR} [data-testid="frame-page-music"]`)
  await page.waitForSelector(BPM, { timeout: 9000 })
  await page.fill(BPM, '100')
  const stored2 = await page.waitForFunction(r0 => { const by = window.__fake.tm.by, k = Object.keys(by)[0]; return Boolean(k && by[k].revision === r0 + 1 && by[k].body && by[k].body.tempo && by[k].body.tempo.bpm === 100) }, t2.revision, { timeout: 8000 }).then(() => true, () => false)
  await page.click(`${BAR} [data-testid="frame-page-start"]`)
  await page.waitForSelector('[data-testid="project-start"]', { timeout: 4000 }).catch(() => {})
  const g3 = await pageAttr(), t3 = await tmNow()
  PL.step(stored2 && await dlg.count() === 0 && await page.locator('[data-testid="project-start"]').count() === 1 && g3.screen === 'start' && t3.revision === t2.revision + 1 && t3.tempo.bpm === 100,
    `${at}: Start opens without a question as well after a second stored edit (100 BPM, revision ${t3.revision}) ${JSON.stringify({ stored2, g3, t3 })}`)
  PL.shootLive = false
  PL.frame = null
}
