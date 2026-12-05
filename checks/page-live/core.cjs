'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
const { SEL_LOOK, isSelLook, isRowLook } = require('../lib/sel-look.cjs')
// Film Suite page-live: the legacy full walk-through (runs only without --only).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
const { mediaBin, mediaToggle, mediaType, libTypesOn, libSetTypes, libOption } = require('../lib/media-filter.cjs') // w32-fix5 GEM-202: the funnel menu
module.exports = PL => async () => {
  // 1. Registration
  const reg = await PL.page.evaluate(() => window.__registered.map(c => ({ id: c.id, area: c.area, data: c.data ? JSON.parse(JSON.stringify(c.data)) : null, hasRun: Boolean(c.data && typeof c.data.run === 'function'), hasRender: typeof c.render === 'function' })))
  const route = reg.find(c => c.area === 'routes')
  const nav = reg.find(c => c.area === 'sidebar.nav')
  const pal = reg.find(c => c.area === 'palette' && c.data && c.data.label === 'Continuo: Open')
  PL.step(route && route.data.path === '/film-suite' && route.hasRender, 'route /film-suite is registered with a render')
  PL.step(nav && nav.data.path === '/film-suite' && nav.data.label === 'Continuo' && nav.data.codicon === 'device-camera-video', 'sidebar nav row "Continuo" points at /film-suite')
  PL.step(pal && pal.hasRun, 'palette command "Continuo: Open" is registered')
  await PL.page.evaluate(() => window.__registered.find(c => c.area === 'palette' && c.data.label === 'Continuo: Open').data.run())
  PL.step((await PL.page.evaluate(() => window.__navigated)).includes('/film-suite'), 'palette command navigates to /film-suite')
  // Step 4 (design change): the old side panes are retired. Before: 'old Shoot and Image side panes stay registered'.
  PL.step(!reg.some(c => c.area === 'panes') && !reg.some(c => c.id === 'reveal-image') && !reg.some(c => c.data && /pane/i.test(String(c.data.label || ''))), 'old Shoot and Image side panes and the "Show Image pane" palette row are no longer registered')
  // R2 / B3 revised (w1-frame): only the running-job item stays in Hermes' status bar; the project chip moved into the suite bar. Before: 'status bar item and project chip stay registered'.
  PL.step(reg.some(c => c.area === 'statusBar.right' && c.hasRender) && !reg.some(c => c.area === 'statusBar.left'), 'status bar job item stays registered; no project chip in the Hermes status bar')

  // 2. Header + default module + jobs
  PL.step(await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-module') === 'image', 'default module is Image')
  PL.step(await PL.page.locator('[data-slot="image"] [data-image-workbench="true"]').count() === 1, 'Image module mounts the existing Image workbench')
  // R1: on the wide Image module the jobs list opens on request as a popover (never over the canvas at start).
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 0, 'wide Image: the jobs list is closed at start (quiet jobs)')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForSelector('[data-testid="film-suite-job"]')
  const indicator = (await PL.page.textContent('[data-testid="film-suite-jobs-toggle"]')).replace(/\s+/g, ' ').trim()
  // R2 (w1-frame): the bar's right end names the running job with its elapsed time (board E1v3-r2b
  // "Take 5 · 1:23 / ~2:00 · 2 waiting"); the running count moves into data-running and the tooltip. Was: '2 running' in the text.
  const indAttr = await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="film-suite-jobs-toggle"]'); return { running: b.dataset.running, title: b.title } })
  PL.step(/ · \d+:\d\d/.test(indicator) && indAttr.running === '2' && /2 running/.test(indAttr.title) && indicator.includes('1 waiting') && indicator.includes('1 failed'), `bar indicator: running job · elapsed, 1 waiting, 1 failed (2 running in the tooltip): "${indicator}" ${JSON.stringify(indAttr)}`)
  const failedLook = await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="film-suite-jobs-toggle"]'); const f = b.querySelector('[data-testid="film-suite-failed"]'); return { tag: b.tagName, type: b.type, underline: getComputedStyle(f).textDecorationLine, cursor: getComputedStyle(b).cursor, controls: b.getAttribute('aria-controls') } })
  // R1 (quiet jobs): still the button that opens the list. Lane p5c-frm (frame decision 3) replaces R1's small red dot:
  // the failed count is text + an outline status glyph (SVG, fill none, error tone), never a dot element.
  const failDot = await PL.page.evaluate(() => { const f = document.querySelector('[data-testid="film-suite-failed"]'); const d = f && f.querySelector('svg'); const run = document.querySelector('[data-testid="film-suite-jobs-toggle"] .fw-spin'); return { dot: d ? getComputedStyle(d).stroke : null, fill: d ? getComputedStyle(d).fill : null, old: Boolean(f && f.querySelector('.fsp-failed-dot, i')), w: d ? Math.round(d.getBoundingClientRect().width) : 0, text: f ? getComputedStyle(f).color : null, run: run && run.querySelector('[data-spinner]') ? getComputedStyle(run).color : null } })
  PL.step(failedLook.tag === 'BUTTON' && failedLook.cursor === 'pointer' && failedLook.controls === 'film-suite-jobs' && !failDot.old && failDot.fill === 'none' && Boolean(failDot.dot) && failDot.w >= 12 && failDot.w <= 16 && failDot.text !== failDot.dot && failDot.run && failDot.run !== failDot.dot && !/231, 94, 120/.test(failDot.run), `quiet jobs: running is neutral, "1 failed" is an outline status glyph (no dot) + count on the button that controls the Jobs list ${JSON.stringify({ ...failedLook, ...failDot })}`)
  await PL.page.focus('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.keyboard.press('Shift+Tab'); await PL.page.keyboard.press('Tab')
  const ring = await PL.page.evaluate(() => { const b = document.activeElement; return b && b.dataset.testid === 'film-suite-jobs-toggle' ? getComputedStyle(b).outlineStyle + ' ' + getComputedStyle(b).outlineWidth : 'not focused' })
  PL.step(/^solid 2px$/.test(ring), `keyboard focus on the jobs indicator draws a ring (${ring})`)
  const body = await PL.page.evaluate(() => window.__fake.lastJobsBody)
  PL.step(body && body.schema === 'studio.jobs-list/1' && body.owner_scope === 'film_owner:scratch', 'jobs are read from POST /jobs/list for the current owner scope')
  const rows = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-job"]')].map(r => ({ state: r.dataset.state, module: r.dataset.module, text: r.textContent, diag: (r.querySelector('[data-diagnostic] [data-testid$="-raw"]') || {}).textContent || '' })))
  PL.step(rows.length === 8, `jobs panel lists all 8 jobs (${rows.length})`)
  const uncollected = rows.find(r => r.text.includes('Harbour at dawn (not loaded)'))
  PL.step(uncollected && uncollected.state === 'done' && uncollected.text.includes('Done · not loaded'), 'finished-but-uncollected image is not shown as active and says "Done · not loaded"')
  PL.step(new Set(rows.map(r => r.module)).size === 2, 'jobs panel mixes Image and Shoot jobs')
  PL.step(['queued', 'running', 'done', 'failed', 'cancelled'].every(st => rows.some(r => r.state === st)), 'jobs panel renders queued, running, done, failed and cancelled')
  const failedRow = rows.find(r => r.state === 'failed')
  PL.step(failedRow && failedRow.text.includes('Failed · Ran out of video memory.') && failedRow.diag === 'ComfyUI: out of VRAM at frame 61', 'failed row says what happened in plain words; the raw message sits behind Details (data-diagnostic)')
  const finishedRows = rows.filter(r => !['queued', 'running'].includes(r.state))
  PL.step(finishedRows[0] && finishedRows[0].state === 'failed', 'failed jobs sort first among finished jobs')
  const runningShoot = rows.find(r => r.state === 'running' && r.module === 'shoot')
  PL.step(runningShoot && /Running 1:1\d/.test(runningShoot.text), `running Shoot job shows elapsed from its ledger start, as "Running m:ss": "${runningShoot && runningShoot.text}"`)
  const runningImage = rows.find(r => r.state === 'running' && r.module === 'image')
  PL.step(runningImage && /Running 0:0\d/.test(runningImage.text) && !/≥/.test(runningImage.text), 'running Image job (no ledger time) shows elapsed since first seen, without an unexplained "≥" (the row title explains where the time comes from)')
  PL.step(rows.filter(r => r.state === 'queued').every(r => /Waiting \d+:\d\d/.test(r.text) && !/queued/i.test(r.text)) && rows.some(r => r.state === 'queued'), 'queued jobs read "Waiting m:ss" (one word per state, never "queued")')
  // E1: an active Image row has its own Stop (the cancel route is real);
  // Shoot rows and finished rows have none, and there is no Retry.
  const jobButtons = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] button')].map(b => ({ label: b.getAttribute('aria-label') || b.textContent, row: (b.closest('[data-testid="film-suite-job"]') || {}).dataset || null })).map(b => ({ label: b.label, module: b.row && b.row.module, state: b.row && b.row.state })))
  const activeImage = rows.filter(r => r.module === 'image' && ['queued', 'running'].includes(r.state)).length
  const stops = jobButtons.filter(b => /^Stop /.test(b.label))
  // Lane p5c-frm (frame decision 3): outside the rows the popover adds exactly "Clear failed" and one "Dismiss <label>" per failed row.
  // Lane p7-jobs (VID-102): and per cancelled row (cleared like a failure, never counted as one).
  const failedLabels = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]:is([data-state="failed"],[data-state="cancelled"])')].map(li => 'Dismiss ' + li.querySelector('.fsp-job-label').textContent))
  // Design change w35-ui 13 (not a weakened check): the bulk action names what it clears (critic run 2 #9)
  const clearWord = jobButtons.filter(b => !b.module).map(b => b.label)[0]
  PL.step(/^Clear (failed|cancelled|failed and cancelled)$/.test(clearWord) && jobButtons.filter(b => !b.module).map(b => b.label).slice(1).join() === ['Hide jobs', ...failedLabels].join() && failedLabels.length > 0 && stops.length === activeImage && activeImage > 0 && stops.every(b => b.module === 'image' && ['queued', 'running'].includes(b.state)) && !jobButtons.some(b => /retry/i.test(b.label)), `E1: only active Image rows carry a Stop; no Retry, nothing on Shoot or finished rows ${JSON.stringify(jobButtons)}`)
  const firstCalls = await PL.page.evaluate(() => window.__fake.jobsCalls)
  await PL.page.waitForTimeout(4600)
  PL.step((await PL.page.evaluate(() => window.__fake.jobsCalls)) > firstCalls, 'jobs list refetches on an interval (React Query)')
  // Was: 'wide: jobs panel is a right column'. R1: on Image the list is a popover under the indicator; Shoot/Music keep the column (asserted in their sections).
  const pop = await PL.page.evaluate(() => { const j = document.querySelector('[data-testid="film-suite-jobs"]'); const t = document.querySelector('[data-testid="film-suite-jobs-toggle"]').getBoundingClientRect(); const r = j.getBoundingClientRect(); return { cls: j.className, role: j.getAttribute('role'), pos: getComputedStyle(j).position, above: r.bottom <= t.top + 1, right: Math.abs(r.right - t.right) <= 12 } })
  // R2: the bar sits at the bottom, so the popover opens above its indicator (was: under it in the top header).
  PL.step(/is-pop/.test(pop.cls) && pop.role === 'dialog' && pop.pos === 'absolute' && pop.above && pop.right, `wide Image: the jobs list is a popover above the bar's indicator, not a column that narrows the canvas ${JSON.stringify(pop)}`)

  // 3. Filmstrip -> Media column (w2-shell, board E3-spalte). Same feed and the same assertions on the column's
  // tiles: every result of its type once, kept marked, real thumbnails. On Image the column shows pictures; the
  // clip is there with Videos switched on. Recent's collapse toggle became Hide/Show (remembered per page).
  const COLI = '[data-testid="media-col-item"]'
  await mediaToggle(PL.page, ['video']); await PL.page.waitForTimeout(300) /* Changed by w32-fix5 GEM-202: Type is a tick in the funnel menu */
  await PL.page.waitForSelector(COLI + ' img', { timeout: 5000 }).catch(() => {})
  const strip = await PL.page.evaluate(s => [...document.querySelectorAll(s)].map(i => ({ kept: Boolean(i.querySelector('[data-testid="media-col-kept"]')), img: Boolean(i.querySelector('img')), title: i.title })), COLI)
  const stripKinds = await PL.page.evaluate(s => [...document.querySelectorAll(s)].map(i => i.dataset.kind + ':' + i.dataset.kept), COLI)
  PL.step(strip.length === 5, `Media column shows every result of the media feed without duplicates, kept or not (${strip.length})`)
  PL.step(strip.filter(i => i.kept).length === 2 && strip.every(i => i.img), 'Media column marks kept items (flag) and loads real thumbnails (pictures and the clip poster)')
  PL.step(stripKinds.filter(k => k === 'image:false').length === 2 && strip.some(i => i.title === 'Apple study, vary take cfg 1.6'), `Media column includes unkept results, the vary take among them ${JSON.stringify(stripKinds)}`)
  PL.step(stripKinds.includes('video:false'), 'Media column includes the finished Shoot clip')
  const clipBadge = await PL.page.evaluate(s => { const t0 = document.querySelector(s + '[data-kind="video"]'); const b = t0 && t0.querySelector('[data-testid="media-col-duration"]'); if (!b) return null; const r = b.getBoundingClientRect(); const fr = t0.querySelector('[data-testid="media-col-frame"]'); const t = fr.getBoundingClientRect(); const img = fr.querySelector('img'); const ir = img ? img.getBoundingClientRect() : t
    return { t: [t.width, t.height], i: [ir.width, ir.height], inside: r.left >= ir.left + 1 && r.right <= ir.right - 1 && r.top >= ir.top + 1 && r.bottom <= ir.bottom - 1, imgFills: Math.abs(ir.width - t.width) <= 2.5 && Math.abs(ir.height - t.height) <= 2.5, bg: getComputedStyle(b).backgroundColor } }, COLI)
  PL.step(clipBadge && clipBadge.inside && clipBadge.imgFills && clipBadge.bg !== 'rgba(0, 0, 0, 0)', `Media column: the clip's duration badge sits on a pill inside its thumbnail, which fills the frame ${JSON.stringify(clipBadge)}`)
  await mediaToggle(PL.page, ['video']); await PL.page.waitForTimeout(200) /* Changed by w32-fix5 GEM-202 */
  // Design change w39-p2-chrome (maintainer review): the hide is the bar's ONE Media column toggle (pressed while shown),
  // no longer a head button. Was: the head's Hide Media. Same strictness: the toggle exists, is labelled, the head is "Media".
  const RT = MC.HIDE_COL
  const head0 = await PL.page.evaluate(t => { const b = document.querySelector(t); const s = document.querySelector('[data-testid="media-column"]'); return { toggle: Boolean(b), label: b && b.getAttribute('aria-label'), tip: b && b.title, inBar: Boolean(b && b.closest('[data-testid="frame-bar"]')), w: s && Math.round(s.getBoundingClientRect().width), title: (document.querySelector('[data-testid="media-column"] .fmc-title') || {}).textContent } }, RT)
  PL.step(head0.toggle && head0.label === 'Media column' && head0.tip === 'Hide the Media column' && head0.inBar && head0.title === 'Media' && head0.w === 256, `Media column head: titled "Media"; the bar's pressed column toggle hides it (was: Recent's toggle, then the head's Hide) ${JSON.stringify(head0)}`)
  await PL.page.click(RT); await PL.page.waitForTimeout(200)
  const head1 = await PL.page.evaluate(() => ({ col: Boolean([...document.querySelectorAll('[data-testid="media-column"]')].find(e => e.getClientRects().length)), items: [...document.querySelectorAll('[data-testid="media-col-item"]')].filter(e => e.getClientRects().length).length, saved: window.__storage && JSON.stringify(window.__storage['filmSuite.mediaColumn.visible']), show: Boolean(document.querySelector('[data-testid="media-col-show"]')) }))
  PL.step(!head1.col && head1.items === 0 && head1.saved === '{"image":false}' && head1.show, `the Media column hides (thumbnails gone), a Show button stays, and it is remembered ${JSON.stringify(head1)}`)
  await PL.page.click(MC.SHOW_COL); await PL.page.waitForTimeout(250)
  const head2 = await PL.page.evaluate(() => ({ items: document.querySelectorAll('[data-testid="media-col-item"]').length, saved: window.__storage && JSON.stringify(window.__storage['filmSuite.mediaColumn.visible']) }))
  PL.step(head2.items === 4 && head2.saved === '{"image":true}', `the Media column shows again with every picture ${JSON.stringify(head2)}`)
  const feedBody = await PL.page.evaluate(() => window.__fake.lastFeedBody)
  PL.step(feedBody && feedBody.schema === 'studio.media-feed/1' && feedBody.owner_scope === 'film_owner:scratch', 'the Media column reads POST /media/feed for the current owner scope')
  // R2: a click outside the popover (here the column's Hide/Show) closes it; open it again to measure (was: only a click into Image closed it).
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 0, 'a click outside the jobs popover closes it')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForSelector('[data-testid="film-suite-jobs"]')
  await PL.shot('page-image-wide')
  const wideLayout = await PL.page.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect()
    return { page: r('[data-testid="film-suite-page"]'), jobs: r('[data-testid="film-suite-jobs"]'), module: r('[data-testid="film-suite-module"]'), strip: r('[data-testid="media-column"]') }
  })
  // w2-shell: the module keeps the full width beside the 256 px Media column (was: the full 1600 above the filmstrip).
  PL.step(wideLayout.module.width >= 1599 - 256 && wideLayout.strip.right <= wideLayout.module.left + 1 && wideLayout.jobs.height < 600 && wideLayout.jobs.right <= 1600 && wideLayout.strip.bottom <= 1000,
    `1600x1000: the module keeps the full width beside the Media column (${Math.round(wideLayout.module.width)}px + ${Math.round(wideLayout.strip.width)}px), the jobs popover (${Math.round(wideLayout.jobs.width)}x${Math.round(wideLayout.jobs.height)}) floats over it`)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(200)
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 0, 'Esc closes the jobs popover')

  // 4. Module switch + persistence
  await PL.page.click('[data-testid="frame-page-shoot"]')
  await PL.page.waitForTimeout(400)
  PL.step(await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-module') === 'shoot', 'module switch: Shoot')
  PL.step(await PL.page.locator('[data-slot="shoot"]').count() === 1 && await PL.page.locator('[data-slot="image"]').getAttribute('hidden') !== null, 'Shoot mounts the existing Shoot pane; Image stays mounted but hidden (keeps its state)')
  PL.step((await PL.page.evaluate(() => window.__storage['filmSuite.page.module'])) === 'shoot', 'active module persists in plugin storage')
  await PL.shot('page-shoot-wide')
  // The project decision happened in install() through the suite dialog (was the in-Shoot chooser); check the Music tab preselection
  await PL.decideNoProject()
  await PL.page.click('[data-testid="frame-page-music"]')
  await PL.page.waitForTimeout(500)
  // Adapted in step 4b-2 (design change, not a bug): the Music module is a real
  // page module now; the classic Music tab is behind "Open classic Music".
  const MU = '[data-slot="shoot"] '
  PL.step(await PL.page.locator(MU + '[data-testid="fmu"]').count() === 1 && await PL.page.locator(MU + '[data-testid="fsh-old"]').count() === 0, `Music module renders its own layout, not the classic tabs`)
  PL.step(await PL.page.locator('[data-slot="shoot"] [data-side="music"]').getAttribute('hidden') === null && await PL.page.locator('[data-slot="shoot"] [data-side="shoot"]').getAttribute('hidden') !== null, 'Music shows; the Shoot canvas stays mounted but hidden')
  // -- Music module (step 4b-2): honest empty state, one bridge publisher --
  // AUD-055: with no song open Audio shows no prose and no system file picker; a song arrives from the Media column.
  const muEmpty = await PL.page.evaluate(s => { let asked = 0; const was = window.hermesDesktop.selectPaths; window.hermesDesktop.selectPaths = async () => { asked++; return [] }
    const host = document.querySelector(s + '[data-testid="fmu"]'); const buttons = [...host.querySelectorAll('[data-testid="fmu-main"] button')].filter(b => b.offsetParent)
    buttons.forEach(b => b.click()); window.hermesDesktop.selectPaths = was
    return { state: host.getAttribute('data-state'), prose: /No track|Choose track|No track loaded/i.test(host.innerText), notrack: !!host.querySelector('[data-testid="fmu-notrack"]'), choose: !!host.querySelector('[data-testid="fmu-choose"]'), empty: !!host.querySelector('[data-testid="fmu-empty"]'), asked } }, MU)
  PL.step(muEmpty.state === 'none' && !muEmpty.prose && !muEmpty.notrack && !muEmpty.choose && muEmpty.empty && muEmpty.asked === 0, `Audio with no song: no prose, no file picker (no button asks the system for a file), an empty surface and no fake waveform ${JSON.stringify(muEmpty)}`)
  PL.step(await PL.page.locator(MU + '[data-testid="aud-file-facts"], ' + MU + '[data-testid="mpro-facts"]').count() === 0 && await PL.page.locator(MU + '[aria-label="Music timeline"] canvas').count() === 0, 'no track: no analysis facts, no waveform canvas') /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Header facts -> bar facts") */
  await PL.page.waitForTimeout(500)
  await PL.shot('music-empty-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(400)
  const muN = await PL.noHScroll()
  // AUD-055: the empty surface (no note, no Choose any more) stays on screen.
  const muNotrack = await PL.page.evaluate(() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="fmu-empty"]'); const w = window.innerWidth; const r = e.getBoundingClientRect(); return { empty: r.right <= w && r.width > 100 } })
  PL.step(muN.scroll && muN.page && muNotrack.empty, `560x900 Music with no track: no horizontal scroll, the empty surface stays on screen ${JSON.stringify({ ...muNotrack, off: muN.offenders })}`)
  await PL.shot('music-empty-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
  const mus = () => PL.page.evaluate(() => { const M = window.__fake.music; return { windows: M ? [...M.windows] : [], last: M && M.states.length ? M.states[M.states.length - 1] : null, n: M ? M.states.length : 0 } })
  let mb = await mus()
  PL.step(mb.windows.length === 1 && /^win_[0-9a-f]{32}$/.test(mb.windows[0]) && mb.last && mb.last.surface_visible === true && mb.last.active_tab === 'music' && mb.last.track.selected === false && mb.last.analysis.status === 'none',
    `the Music module publishes exactly one bridge snapshot stream (one window id), honest: no track ${JSON.stringify({ w: mb.windows.length, v: mb.last && mb.last.surface_visible, t: mb.last && mb.last.active_tab })}`)
  await require('./audio-edit-open-song.cjs')(PL.page, MU)
  await PL.page.waitForSelector(MU + '[data-testid="fmu-track"]', { timeout: 4000 }).catch(() => {})
  // The timeline analyses a chosen track by itself (existing behaviour), so
  // "chosen, not analysed" is transient; the name is what must show.
  PL.step((await PL.page.textContent(MU + '[data-testid="fmu-track"]').catch(() => '')) === 'night-drive.wav', 'choosing a track shows its file name (never the full path)')
  // Changed by w16b-core (w16-tv 57d74304/888e987c; Tafel 2 MOVED "Header facts -> bar facts ... Each value appears once"): the toolbar
  // facts (mpro-facts) left the surface; tempo and meter are read once in the bar facts (aud-file-facts), the length in mpro-total.
  await PL.page.waitForFunction(s => / BPM( |$)/.test((document.querySelector(s + '[data-testid="aud-file-facts"]') || {}).textContent || ''), MU, { timeout: 6000 }).catch(() => {})
  const factsOnly = await PL.page.textContent(MU + '[data-testid="aud-file-facts"]').catch(() => '')
  const tempoHead = await PL.page.textContent(MU + '[data-testid="aud-tempo"]').catch(() => null)
  // Changed by w17-ainspc item 2 (Tafel 2 D2.s2a: bar facts `factsSong` "· 120 BPM · 4/4" AND the Tempo section head `meta: o.tempo`
  // "120 BPM"; DESIGN.md Inspector §3: the section value stays visible in its header): one BPM value per region, exactly one in the bar
  // facts and exactly one in the inspector Tempo head, and none anywhere else on the Audio surface (the whole-surface count = 1 + 1).
  const bpmRegions = await PL.page.evaluate(s => { const n = el => ((el ? el.innerText : '').match(/BPM/g) || []).length; return { facts: n(document.querySelector(s + '[data-testid="aud-file-facts"]')), head: n(document.querySelector(s + '[data-testid="aud-sec-tempo-v"]')), all: n(document.querySelector(s + '[data-testid="fmu"]')) } }, MU)
  // Changed by w18-aedit item 5 (AUD-136; board 2a header = file name; maintainer review): the bar facts are gone; the
  // tempo is read once, in the inspector Tempo head (aud-tempo moved there), the meter once in the Meter head, the length in the transport.
  const bpmOnce = bpmRegions.facts === 0 && bpmRegions.head === 1 && bpmRegions.all === 1 ? 1 : `facts ${bpmRegions.facts}, Tempo head ${bpmRegions.head}, surface ${bpmRegions.all}`
  const meterHeadW18 = await PL.page.textContent(MU + '[data-testid="aud-sec-meter-v"]').catch(() => '')
  const facts = factsOnly + ' ' + (await PL.page.textContent(MU + '[data-testid="mpro-total"]').catch(() => ''))
  PL.step(tempoHead === '120 BPM' && bpmOnce === 1 && await PL.page.locator(MU + '[data-testid="mpro-facts"]').count() === 0 && factsOnly === '' && meterHeadW18 === '4/4' && /0:05\.000$/.test(facts), `analysed: tempo and meter (bar facts, each once: ${bpmOnce} BPM), length (transport) come from the analysis (tempo ${tempoHead}; ${facts})`)
  // Changed by w16b-core (Tafel 2 MOVED "Events in selection list -> inspector Markers"): the counts are read from the marks layer
  // (beats / downbeats in the selection), the Sections lane bands and the Bars lane numbers (one per bar line).
  { const mk = await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-marks"]'); return { cnt: m && m.dataset.beats, dn: m && m.dataset.downbeats, sc: String(document.querySelectorAll(s + '[data-testid="mpro-section"]').length), nums: [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].map(e => e.textContent).join(',') } }, MU); PL.step(mk.cnt === '9' && mk.dn === '3' && mk.sc === '2' && mk.nums === '1,2,3', `beats/downbeats/sections counts come from the analysis (${mk.cnt}/${mk.dn}/${mk.sc}; Bars lane ${mk.nums})`) }
  PL.step(await PL.page.locator(MU + '[data-testid="mpro-canvas"]').count() >= 1 && (await PL.page.evaluate(s => { const o = document.querySelector(s + '[data-testid="mpro-overview"]'), w = o && o.querySelector('[data-testid="mpro-ov-window"]'); return Boolean(o && w && w.getBoundingClientRect().width >= o.getBoundingClientRect().width - 6) }, MU)) && (await PL.page.evaluate(() => window.__fake.musicAnalyzeCalls)) === 1, 'ready: the detail waveform canvas is drawn from the peaks (w10-audio item 3, E15: the overview strip is always there; its window spans the whole 5 s song); analysis ran once')
  await PL.page.waitForTimeout(700)
  const playBtn = PL.page.locator(MU + 'button[aria-label="Play IN–OUT"], ' + MU + 'button[aria-label="Pause IN–OUT"]') /* Changed by w16b-core (w16-tv 57d74304, Tafel 2 MOVED Transport "IN → OUT -> Play IN–OUT (Shift+Space)"; was "Play selection") */
  PL.step(await playBtn.isEnabled(), 'transport is enabled once the audio proxy is ready')
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  // ---- Part 1 (Music timeline polish): measured, not looked at ----
  await PL.page.evaluate(() => { window.__mp = {
    r: sel => { const e = document.querySelector('[data-slot="shoot"] ' + sel); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height } },
    rgb: c => { const m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return p.slice(0, 3) } const q = c.match(/color\(srgb ([^)]+)\)/); if (q) { return q[1].split(/[ /]+/).filter(Boolean).slice(0, 3).map(v => Number(v) * 255) } return null },
    dist: (a, b) => a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) : 0
  } })
  const mpLayout = await PL.page.evaluate(() => ({ dir: getComputedStyle(document.querySelector('[data-slot="shoot"] [data-testid="fmu"]')).flexDirection, tl: window.__mp.r('[data-testid="mpro-tl"]'), page: window.__mp.r('[data-testid="fmu"]'), head: window.__mp.r('[data-testid="fmu-controls"]'), aside: window.__mp.r('[data-testid="fmu-aside"]') }))
  // Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list -> inspector section Markers"): the inspector column sits at the right; the timeline fills the rest
  PL.step(mpLayout.tl && mpLayout.page && mpLayout.aside && mpLayout.aside.l >= mpLayout.tl.r - 0.5 && mpLayout.aside.l - mpLayout.tl.r <= 24 && mpLayout.tl.w >= (mpLayout.page.w - mpLayout.aside.w) * 0.8, `the timeline uses the module width beside the inspector column (${Math.round(mpLayout.tl && mpLayout.tl.w)} of ${Math.round(mpLayout.page && mpLayout.aside && mpLayout.page.w - mpLayout.aside.w)} px; inspector ${Math.round(mpLayout.aside && mpLayout.aside.w)} px at x ${Math.round(mpLayout.aside && mpLayout.aside.l)}; no dead column) ${JSON.stringify({ dir: mpLayout.dir })}`)
  const mpC = await PL.page.evaluate(() => {
    const cs = sel => { const e = document.querySelector('[data-slot="shoot"] ' + sel); return e ? getComputedStyle(e) : null }
    const bg = (sel, prop) => { const c = cs(sel); return c ? window.__mp.rgb(c[prop]) : null }
    return { ph: bg('[data-testid="mpro-playhead"]', 'backgroundColor'), inC: (() => { const p = document.createElement('i'); p.style.cssText = 'position:absolute;background:var(--ui-accent)'; document.querySelector('[data-slot="shoot"] [data-testid="mpro-tl"]').appendChild(p); const c = window.__mp.rgb(getComputedStyle(p).backgroundColor); p.remove(); return c })(), outC: null, flagEls: document.querySelectorAll('[data-slot="shoot"] .mpro-flag, [data-slot="shoot"] [data-testid^="mpro-flag-"]').length, grid: bg('.mpro-mk.is-down', 'backgroundColor'), gridA: (e => { const c = e ? getComputedStyle(e).backgroundColor : ''; const m = /\/\s*([\d.]+)\)$/.exec(c) || /rgba\([^)]*,\s*([\d.]+)\)$/.exec(c); return m ? Number(m[1]) : 1 })(document.querySelector('[data-slot="shoot"] .mpro-mk.is-down')), sec: bg('.mpro-sec', 'borderLeftColor') }
  })
  const dst = (a, b) => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))
  // fs-inout (E17, replaces: IN green / OUT orange flags pairwise distinct): one IN/OUT sign in the theme accent, no flag element,
  // and the accent edge stays distinct from the playhead and the downbeat grid.
  PL.step(mpC.ph && mpC.inC && mpC.grid && mpC.flagEls === 0 && dst(mpC.ph, mpC.inC) > 60 && (dst(mpC.ph, mpC.grid) > 30 || mpC.gridA <= 0.3) && (dst(mpC.inC, mpC.grid) > 30 || mpC.gridA <= 0.3), `playhead, IN/OUT edge (accent) and downbeat colours are pairwise distinct (Changed by w18-aedit item 1: board 2a's grid is the recessive neutral line --fw-line-2, told apart from the opaque playhead by its alpha ${mpC.gridA}), no IN/OUT flags (RGB distance ph-edge ${mpC.ph && dst(mpC.ph, mpC.inC)}, ph-grid ${mpC.ph && dst(mpC.ph, mpC.grid)}, edge-grid ${mpC.inC && dst(mpC.inC, mpC.grid)}, flags ${mpC.flagEls})`)
  const mpZ = await PL.page.evaluate(() => {
    const z = sel => { const e = document.querySelector('[data-slot="shoot"] ' + sel); return e ? Number(getComputedStyle(e).zIndex) || 0 : -1 }
    const ph = document.querySelector('[data-slot="shoot"] [data-testid="mpro-playhead"]'); const tl = document.querySelector('[data-slot="shoot"] [data-testid="mpro-tl"]')
    const stacked = e => { let n = e; while (n && n.parentElement !== tl) n = n.parentElement; return n }
    const top = document.elementFromPoint(ph.getBoundingClientRect().left + 1, ph.getBoundingClientRect().top + 60)
    return { ph: z('[data-testid="mpro-playhead"]'), hIn: z('[data-testid="mpro-h-in"]'), hOut: z('[data-testid="mpro-h-out"]'), marks: z('[data-testid="mpro-marks"]'), shade: z('[data-testid="mpro-shade-l"]'), phPointer: getComputedStyle(ph).pointerEvents, phSiblingOfWave: ph.parentElement === tl }
  })
  PL.step(mpZ.ph > mpZ.hIn && mpZ.ph > mpZ.hOut && mpZ.ph > mpZ.marks && mpZ.ph > mpZ.shade && mpZ.phSiblingOfWave && mpZ.phPointer === 'none', `the playhead is drawn above the IN/OUT handles, markers and shading (z ${JSON.stringify(mpZ)})`)
  const mpR = await PL.page.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-rl"], [data-slot="shoot"] [data-testid="mpro-bl"]')].map(e => { const b = e.getBoundingClientRect(); const lane = e.parentElement.getBoundingClientRect(); return { t: e.textContent, l: b.left, r: b.right, tp: b.top, bt: b.bottom, laneL: lane.left, laneR: lane.right, clipped: e.scrollWidth > e.clientWidth + 1 } })
    let overlap = 0; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.l < b.r && b.l < a.r && a.tp < b.bt && b.tp < a.bt) overlap += 1 }
    const outside = boxes.filter(b => b.l < b.laneL - 0.5 || b.r > b.laneR + 0.5).length
    const flags = [...document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-tl"] *')].filter(e => !e.children.length && /^(IN|OUT)$/.test((e.textContent || '').trim())).map(e => e.textContent)
    return { n: boxes.length, overlap, outside, clipped: boxes.filter(b => b.clipped).length, flags }
  })
  PL.step(mpR.n >= 3 && mpR.overlap === 0 && mpR.outside === 0 && mpR.clipped === 0 && mpR.flags.length === 0, `ruler labels: ${mpR.n} boxes, ${mpR.overlap} overlaps, ${mpR.outside} outside the lane, ${mpR.clipped} clipped; fs-inout: no IN/OUT text on the canvas (was: flag text inside the waveform) ${JSON.stringify(mpR.flags)}`)
  const mpS = await PL.page.evaluate(() => { const r = window.__mp.r; return { lane: r('[data-testid="mpro-sections"]'), wave: r('[data-testid="mpro-wave"]'), ruler: r('[data-testid="mpro-ruler"]'), bands: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-section"]')].map(e => ({ t: e.textContent, ...(() => { const b = e.getBoundingClientRect(); return { l: b.left, w: b.width } })() })) } })
  PL.step(mpS.bands.length === 2 && mpS.bands[0].t === 'Intro' && mpS.bands[1].t === 'Verse' && mpS.lane.t >= mpS.ruler.b - 1 && mpS.lane.b <= mpS.wave.t + 1 && Math.abs(mpS.bands[0].l + mpS.bands[0].w - mpS.bands[1].l) < 1.5 && mpS.bands.every(b => b.w > 40), `section lane: labelled bands (${mpS.bands.map(b => b.t + ' ' + Math.round(b.w) + 'px').join(', ')}) sit between the ruler and the waveform and touch each other`)
  const mpT = await PL.page.evaluate(() => { const r = window.__mp.r; return { tl: r('[data-testid="mpro-tl"]'), tr: r('[data-testid="mpro-transport"]'), wave: r('[data-testid="mpro-wave"]') } })
  PL.step(mpT.tr.t >= mpT.tl.b && mpT.tr.t - mpT.tl.b <= 24, `the transport sits directly under the detail view (gap ${Math.round(mpT.tr.t - mpT.tl.b)} px)`)
  const mpSel = await PL.page.evaluate(() => { const r = window.__mp.r; return { sel: r('[data-testid="mpro-sel"]'), wave: r('[data-testid="mpro-wave"]'), shadeL: r('[data-testid="mpro-shade-l"]'), shadeR: r('[data-testid="mpro-shade-r"]') } })
  // fs-inout (E17, replaces: the selection fill spans the whole waveform): IN-OUT over the whole song is no range, so nothing is
  // tinted or dimmed and no edge is drawn; the sign is there (state none) for when IN or OUT is set.
  const mpNone = await PL.page.evaluate(() => { const io = document.querySelector('[data-slot="shoot"] [data-testid="mpro-io"]'); return { state: io && io.dataset.state, edges: document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-h-in"], [data-slot="shoot"] [data-testid="mpro-h-out"]').length } })
  PL.step(mpNone.state === 'none' && !mpSel.sel && !mpSel.shadeL && !mpSel.shadeR && mpNone.edges === 0, `IN-OUT = the whole 5 s song is no range: no tint, no dim, no edges (sign state ${mpNone.state}, ${mpNone.edges} edges)`)
  await PL.shot('music-loaded-wide')
  await playBtn.click()
  await PL.page.waitForTimeout(700)
  PL.step(await playBtn.getAttribute('aria-pressed') === 'true' && (await PL.page.evaluate(() => { const a = document.querySelector('[data-slot="shoot"] audio'); return a ? !a.paused : false })), 'transport: Play starts the audio element')
  await PL.page.waitForTimeout(600)
  mb = await mus()
  PL.step(mb.last.transport.playing === true && mb.last.analysis.status === 'ready' && mb.last.track.selected === true && mb.last.track.name === 'night-drive.wav', 'the bridge snapshot follows: playing, analysis ready, track name only')
  await playBtn.click()
  await PL.page.waitForTimeout(500)
  PL.step(await playBtn.getAttribute('aria-pressed') === 'false' && (await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] audio').paused)), 'transport: Pause pauses the audio element')
  // ---- Part 1 (continued): playback, seek, loop, dedupe, markers, fonts ----
  const phX = () => PL.page.evaluate(() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="mpro-playhead"]'); return e ? { x: e.getBoundingClientRect().left, t: Number(e.getAttribute('data-time')) } : null })
  await PL.page.click(MU + '[data-testid="mpro-stop"]'); await PL.page.waitForTimeout(300)
  const ph0 = await phX()
  await playBtn.click()
  const samples = []
  for (let i = 0; i < 6; i++) { await PL.page.waitForTimeout(140); const p = await phX(); if (p) samples.push(p.x) }
  const ph1 = await phX()
  const monotone = samples.length >= 4 && samples.every((x, i) => i === 0 || x >= samples[i - 1] - 0.01)
  const distinct = new Set(samples.map(x => Math.round(x * 10))).size
  PL.step(ph0 && ph1 && ph1.x > ph0.x + 5 && monotone && distinct >= 3, `the playhead moves smoothly during playback (${samples.map(x => Math.round(x)).join(' → ')} px; ${distinct} distinct positions in 0.84 s; t ${ph0 && ph0.t} → ${ph1 && ph1.t} s)`)
  await playBtn.click(); await PL.page.waitForTimeout(300)
  const tcur = await PL.page.textContent(MU + '[data-testid="mpro-time"]')
  const ph2 = await phX()
  PL.step(/^0:0\d\.\d{3}$/.test(tcur) && Math.abs(parseFloat(tcur.split(':')[1]) - ph2.t) < 0.01, `the timecode shows the same time as the playhead (${tcur} vs ${ph2.t})`)
  // click on the ruler seeks
  const rulerBox = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-ruler"]').getBoundingClientRect(); return { l: b.left, w: b.width, t: b.top, h: b.height } })
  await PL.page.mouse.click(rulerBox.l + rulerBox.w * 0.8, rulerBox.t + rulerBox.h / 2); await PL.page.waitForTimeout(250)
  const phSeek = await phX()
  PL.step(phSeek && Math.abs(phSeek.t - 4.0) < 0.15, `clicking the ruler at 80% seeks there (playhead ${phSeek && phSeek.t} s, expected about 4.000)`)
  // fs-inout (E17, replaces: dragging along the ruler scrubs): a drag in the ruler sets IN-OUT (a stored mark), the playhead stays;
  // dragging on the waveform scrubs the playhead; Alt+X clears IN-OUT (the whole song again).
  await PL.page.mouse.move(rulerBox.l + rulerBox.w * 0.2, rulerBox.t + rulerBox.h / 2); await PL.page.mouse.down(); await PL.page.mouse.move(rulerBox.l + rulerBox.w * 0.5, rulerBox.t + rulerBox.h / 2, { steps: 4 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
  const rDrag = await PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="shoot"] ' + s); return { io: q('[data-testid="mpro-io"]').dataset.state, inT: q('[data-testid="mpro-in"]').value, outT: q('[data-testid="mpro-out"]').value, ph: Number(q('[data-testid="mpro-playhead"]').dataset.time) } })
  const waveBox = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-wave"]').getBoundingClientRect(); return { l: b.left, w: b.width, t: b.top, h: b.height } })
  await PL.page.mouse.move(waveBox.l + waveBox.w * 0.1, waveBox.t + waveBox.h / 2); await PL.page.mouse.down(); await PL.page.mouse.move(waveBox.l + waveBox.w * 0.5, waveBox.t + waveBox.h / 2, { steps: 4 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
  const phDrag = await phX()
  const rWave = await PL.page.evaluate(() => ({ inT: document.querySelector('[data-slot="shoot"] [data-testid="mpro-in"]').value, outT: document.querySelector('[data-slot="shoot"] [data-testid="mpro-out"]').value }))
  await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] .mpro-root').focus()); await PL.page.keyboard.press('Alt+x'); await PL.page.waitForTimeout(250)
  const rClear = await PL.page.evaluate(() => ({ io: document.querySelector('[data-slot="shoot"] [data-testid="mpro-io"]').dataset.state, inT: document.querySelector('[data-slot="shoot"] [data-testid="mpro-in"]').value, outT: document.querySelector('[data-slot="shoot"] [data-testid="mpro-out"]').value }))
  PL.step(rDrag.io === 'range' && rDrag.inT === '0:01.000' && rDrag.outT === '0:02.500' && Math.abs(rDrag.ph - 4.0) < 0.15 && phDrag && Math.abs(phDrag.t - 2.5) < 0.15 && rWave.inT === '0:01.000' && rWave.outT === '0:02.500' && rClear.io === 'none' && rClear.inT === '0:00.000' && rClear.outT === '0:05.000',
    `ruler drag sets IN-OUT ${rDrag.inT}-${rDrag.outT} (playhead stays at ${rDrag.ph.toFixed(2)} s); a waveform drag scrubs (playhead ${phDrag && phDrag.t} s, IN-OUT kept ${rWave.inT}-${rWave.outT}); Alt+X clears (${rClear.io}, ${rClear.inT}-${rClear.outT})`)
  // loop is a real toggle
  const loopBtn = PL.page.locator(MU + '[data-testid="mpro-loop"]')
  const l0 = await loopBtn.getAttribute('aria-pressed'); const lbg0 = await loopBtn.evaluate(e => getComputedStyle(e).backgroundColor)
  await loopBtn.click(); await PL.page.waitForTimeout(150)
  const l1 = await loopBtn.getAttribute('aria-pressed'); const lbg1 = await loopBtn.evaluate(e => getComputedStyle(e).backgroundColor); const ltxt = await loopBtn.getAttribute('title') /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Transport: Loop (L)") */
  await loopBtn.click(); await PL.page.waitForTimeout(150)
  const l2 = await loopBtn.getAttribute('aria-pressed')
  PL.step(l0 === 'false' && l1 === 'true' && l2 === 'false' && lbg0 !== lbg1 && /^Loop IN–OUT: on \(L\)$/.test(ltxt), `Loop is a real toggle: aria-pressed ${l0} → ${l1} → ${l2}, background ${lbg0} → ${lbg1}, label "${ltxt.trim()}"`)
  // Space toggles play when the timeline region is focused
  await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] .mpro-root').focus())
  await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(350)
  const sp1 = await PL.page.evaluate(() => !document.querySelector('[data-slot="shoot"] audio').paused)
  await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(300)
  const sp2 = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] audio').paused)
  PL.step(sp1 && sp2, `Space plays and pauses when the timeline is focused (playing ${sp1}, then paused ${sp2})`)
  // stop returns to IN
  await PL.page.click(MU + '[data-testid="mpro-stop"]'); await PL.page.waitForTimeout(300)
  const phStop = await phX()
  PL.step(phStop && phStop.t < 0.05, `Stop returns the playhead to IN (${phStop && phStop.t} s)`)
  // every value once
  const once = await PL.page.evaluate(() => {
    const root = document.querySelector('[data-slot="shoot"] [data-testid="fmu"]')
    const txt = root.innerText
    const inputs = [...root.querySelectorAll('input[type=text]')].map(i => i.getAttribute('aria-label'))
    const count = re => (txt.match(re) || []).length
    // w10-audio item 8: one BPM style ("120 BPM"). p12-aud (AUD-019): the panel no longer shows it, the Audio header (aud-tempo)
    // does, so the whole Audio surface ([data-testid="fmu"]) is counted: exactly one BPM.
    // Changed by w17-ainspc item 2 (Tafel 2 D2.s2a bar facts "· 120 BPM ·" + Tempo head `meta: o.tempo` "120 BPM"): one BPM per region,
    // one in the bar facts (aud-file-facts) and one in the inspector Tempo head (aud-sec-tempo-v), no third anywhere on the surface.
    const bpmIn = el => ((el ? el.innerText : '').match(/\d+(?:\.\d)? BPM/g) || []).length
    const bpmFacts = bpmIn(root.querySelector('[data-testid="aud-file-facts"]')), bpmHead = bpmIn(root.querySelector('[data-testid="aud-sec-tempo-v"]')), bpmAll = bpmIn(root)
    // Same rule for the meter (Tafel 2 D2.s2a Meter head `meta: o.meter` "4/4" next to the bar facts "· 4/4"): one in the bar facts, one in
    // the Meter head (aud-sec-meter-v), no third. The word Tempo may be the Tempo section's own title (board `title: 'Tempo'`) and nothing else.
    const meterRe = /(?:^|[\s·])4\/4(?=$|[\s·])/g
    const meterIn = el => ((el ? el.innerText : '').match(meterRe) || []).length
    const meterFacts = meterIn(root.querySelector('[data-testid="aud-file-facts"]')), meterHead = meterIn(root.querySelector('[data-testid="aud-sec-meter-v"]')), meterAll = count(meterRe)
    const tempoTitle = (root.querySelector('[data-testid="aud-sec-tempo"] .fw-sec-t') || {}).textContent === 'Tempo' ? 1 : 0
    return { inputs, bpm: bpmFacts === 0 && bpmHead === 1 && bpmAll === 1 ? 1 : `facts ${bpmFacts}, Tempo head ${bpmHead}, surface ${bpmAll}`, meter: meterFacts === 0 && meterHead === 1 && meterAll === 1 ? 1 : `facts ${meterFacts}, Meter head ${meterHead}, surface ${meterAll}` /* Changed by w18-aedit item 5 (AUD-136): no bar facts; one tempo and one meter, in the inspector heads */ /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Header facts -> bar facts 120 BPM · 4/4") */, total: count(/0:05\.000/g), lengthLabel: count(/\bLength\b/g), inLabel: [...root.querySelectorAll('.mpro-field > span:first-child')].filter(e => e.textContent === 'IN' && !e.className).length, outLabel: [...root.querySelectorAll('.mpro-field > span:first-child')].filter(e => e.textContent === 'OUT' && !e.className).length, selection: count(/\bSelection\b/g), generated: count(/\bGenerated\b/g), drift: count(/\bDrift\b/g), tempoWord: count(/\bTempo\b(?! & meter|: detected)/g) - tempoTitle /* Changed by w17-ainspc item 2: the Tempo section title is not a Tempo row */, fixedWord: count(/\bfixed\b/g) }
  })
  const totals = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fmu"] *')].filter(e => e.children.length === 0 && /^0:05\.000$/.test(e.textContent.trim())).length)
  // fs-inout (E17): the IN / OUT labels are neutral (no colour class): counted as one plain IN and one plain OUT label (was .is-in / .is-out).
  // fs-music R-17: with the map unavailable the one tempo fact reads "Tempo: detected 120 BPM" (still counted once as BPM).
  PL.step(once.bpm === 1 && once.meter === 1 && once.inputs.join() === 'In time,Out time,Length time' && once.inLabel === 1 && once.outLabel === 1 && once.selection === 0 && once.generated === 0 && once.drift === 0 && once.tempoWord === 0 && once.fixedWord === 0, `each value is rendered once: tempo ${once.bpm}, meter ${once.meter}, one IN, one OUT and one Length field (${once.inputs.join('/')}); no separate Selection/Generated/Drift/"fixed"/Tempo rows ${JSON.stringify({ sel: once.selection, gen: once.generated, drift: once.drift, tempoWord: once.tempoWord, fixed: once.fixedWord })}`)
  // in/out fields are compact
  const fw = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] .mpro-in')].map(i => Math.round(i.getBoundingClientRect().width)))
  PL.step(fw.length === 3 && fw.every(w => w >= 60 && w <= 120), `IN / OUT / Length fields are compact (widths ${fw.join(', ')} px, not 460)`)
  // bars honesty: 5 s at 120 bpm 4/4 = 2.5 bars
  const bars = await PL.page.textContent(MU + '[data-testid="mpro-bars"]'); const barsTitle = await PL.page.getAttribute(MU + '[data-testid="mpro-bars"]', 'title')
  PL.step(/^3 bars$/.test(bars.trim()) && /analysed downbeats/.test(barsTitle), `bars are counted in the selection: "${bars.trim()}" for 0-5 s with downbeats every 2 s (0, 2, 4), and the tooltip says how (${barsTitle})`) /* Changed by w17-aedit item 3 (AUD-075, charta audio decision 15: one bar count = analysed downbeats in the range, never length x BPM; was "2.5 bars" from 5 s x 120 BPM / 4) */
  // events as timeline markers, beat count equals events shown
  const mpMk = await PL.page.evaluate(() => { const m = document.querySelector('[data-slot="shoot"] [data-testid="mpro-marks"]'); return { beats: Number(m.dataset.beats), downs: Number(m.dataset.downbeats), beatsDrawn: m.querySelectorAll('.is-beat').length, downsDrawn: m.querySelectorAll('.is-down').length, secBands: document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-section"]').length } })
  const { barNums, barX, bandX, bandCount } = await PL.page.evaluate(s => { const q = x => [...document.querySelectorAll(s + x)]; const bands = q('[data-testid="mpro-section"]'); return { barNums: q('[data-testid="aud-bar-n"]').map(e => e.textContent), barX: q('[data-testid="aud-bars-lane"] .mpro-barline').map(e => e.getBoundingClientRect().left), bandX: { intro: bands[0] ? bands[0].getBoundingClientRect().left : NaN, verse: bands[1] ? bands[1].getBoundingClientRect().left : NaN }, bandCount: bands.length } }, MU)
  PL.step(mpMk.beatsDrawn === 9 && mpMk.downsDrawn === 3 && mpMk.secBands === 2 && mpMk.beats === 9 && mpMk.downs === barNums.length && mpMk.secBands === bandCount, `events are timeline markers: ${mpMk.beatsDrawn} beat ticks, ${mpMk.downsDrawn} downbeat lines, ${mpMk.secBands} section bands; the marks layer counts ${mpMk.beats} beats / ${mpMk.downs} bars = ${barNums.length} Bars lane numbers, ${bandCount} Sections lane bands`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  PL.step(barNums.join() === '1,2,3' && Math.abs(bandX.intro - barX[0]) < 1.5 && barX.every(x => Math.abs(bandX.verse - x) > 4), `compact by default: the Bars lane numbers bars only (${barNums.join(',')}, no beat numbers); the Intro section starts on bar 1's line (band ${Math.round(bandX.intro)} vs line ${Math.round(barX[0])}), the Verse at 2.5 s between bar lines (${Math.round(bandX.verse)} vs ${barX.map(Math.round).join('/')})`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  const insertBefore = await PL.page.locator(MU + '[data-testid="mpro-ev-insert"], ' + MU + '[data-testid="mpro-ev-keyframe"]').count()
  const mkList = await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-markers"]'), a = m && (m.querySelector('[data-testid="mpro-marker-add"]') || (m.closest('[data-blk="markers"]') && m.closest('[data-blk="markers"]').querySelector('.fw-sec-hw [data-testid="mpro-marker-add"]'))) /* Changed by w17-ainspb item 3: the + (M) sits in the Markers section head (Tafel 2 marksList) */, j = m && m.querySelector('[data-testid="mpro-jump-size"]'); return { inAside: Boolean(m && m.closest('[data-testid="fmu-aside"]')), addKey: a ? a.getAttribute('aria-keyshortcuts') : null, jump: j ? [...j.options].map(o => o.value).join(',') : null } }, MU)
  PL.step(insertBefore === 0 && mkList.inAside && mkList.addKey === 'M' && mkList.jump === '1,2,4,8', `the work surface carries no event-row actions (Insert/Keyframe: ${insertBefore}); the Markers list sits in the inspector column (${mkList.inAside}) with Add marker (M: ${mkList.addKey}) and the bar-jump sizes ${mkList.jump}`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  const barNumsBefore = await PL.page.locator(MU + '[data-testid="aud-bar-n"]').count()
  await PL.page.click(MU + '[data-testid="aud-lanes"]'); await PL.page.waitForSelector('[data-testid="aud-lanes-menu"][data-ready="true"]')
  const pressed = await PL.page.getAttribute('[data-testid="aud-lanes-menu"] [data-testid="aud-lane-bars"][role="menuitemcheckbox"]', 'aria-checked')
  await PL.page.click('[data-testid="aud-lanes-menu"] [data-testid="aud-lane-bars"][role="menuitemcheckbox"]'); await PL.page.keyboard.press('Escape'); await PL.page.waitForSelector('[data-testid="aud-lanes-menu"]', { state: 'detached' }); await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="aud-bar-n"]').length === 0, MU, { timeout: 3000 }).catch(() => {})
  const hidden = await PL.page.evaluate(s => ({ nums: document.querySelectorAll(s + '[data-testid="aud-bar-n"]').length, marks: document.querySelectorAll(s + '[data-testid="mpro-marks"] .is-down').length }), MU); const allRows = await PL.page.locator(MU + '[data-testid="mpro-ev"]').count()
  PL.step(pressed === 'true' && hidden.nums === 0 && hidden.marks === 3 && allRows === 0, `the Lanes menu's "Bars" is a checked toggle: off hides the Bars lane (${barNumsBefore} -> ${hidden.nums} numbers) and keeps the 3 bar lines on the waveform (${hidden.marks})`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  await PL.page.click(MU + '[data-testid="aud-lanes"]'); await PL.page.waitForSelector('[data-testid="aud-lanes-menu"][data-ready="true"]'); await PL.page.click('[data-testid="aud-lanes-menu"] [data-testid="aud-lane-bars"][role="menuitemcheckbox"]'); await PL.page.keyboard.press('Escape'); await PL.page.waitForSelector('[data-testid="aud-lanes-menu"]', { state: 'detached' })
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="aud-bar-n"]').length === 3, MU, { timeout: 3000 }).catch(() => {})
  // fonts + contrast in the music module
  await PL.page.evaluate(() => { if (window.__contrast) return
    const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
    window.__contrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
      let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fg = over(parse(getComputedStyle(el).color), base); const x = lum(fg), y = lum(base); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 } })
  const fonts = await PL.page.evaluate(() => {
    const root = document.querySelector('[data-slot="shoot"] [data-testid="fmu"]')
    const bad = []
    let n = 0
    for (const e of root.querySelectorAll('*')) {
      if (e.closest('[hidden], canvas, svg, audio, style')) continue
      if (![...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) continue
      if (!e.getClientRects().length) continue
      // a disabled control's ink is 1.5:1 to 2.5:1 by rule (DESIGN.md Controls, Disabled; measured by the design gate line 12)
      if (e.closest('button:disabled, [aria-disabled="true"]')) continue
      n += 1
      const px = parseFloat(getComputedStyle(e).fontSize); const c = window.__contrast(e)
      // Track-head labels are META text (design principles: labels 11 px); everything else reads at the body floor.
      const floor = e.closest('.mpro-hd, .mpro-foot') ? window.__typeMeta : __typeFloor
      if (px < floor || !(c >= 4.5)) bad.push((e.className && String(e.className).slice(0, 24) || e.tagName) + ':' + e.textContent.trim().slice(0, 14) + ' ' + px + 'px ' + c)
    }
    return { n, bad: bad.slice(0, 8) }
  })
  PL.step(fonts.n > 20 && fonts.bad.length === 0, `Music module: all ${fonts.n} text nodes are >= 12px and >= 4.5:1 contrast ${JSON.stringify(fonts.bad)}`)
  const inputsFont = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] .mpro-in')].map(i => ({ px: parseFloat(getComputedStyle(i).fontSize), c: window.__contrast(i) })))
  const inputsCss = await PL.page.evaluate(() => { const i = document.querySelector('[data-slot="shoot"] .mpro-in'); const c = getComputedStyle(i); return { color: c.color, bg: c.backgroundColor } })
  { // contrast computed here from the computed colours (an <input> has no text node for the shared helper)
    const nums = c => (c.match(/[0-9.]+/g) || []).map(Number)
    const lumN = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const bgN = nums(inputsCss.bg), fgN = nums(inputsCss.color); const al = fgN.length > 3 ? fgN[3] : 1
    const fgMix = [0, 1, 2].map(k => fgN[k] * al + bgN[k] * (1 - al))
    const l1 = lumN(fgMix), l2 = lumN(bgN); const ratio = Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100
    PL.step(inputsFont.every(i => i.px >= __typeFloor) && ratio >= 4.5, `IN/OUT/Length field text >= 12px and AA (${JSON.stringify(inputsFont.map(i => i.px))} px, contrast ${ratio} from ${JSON.stringify(inputsCss)})`) }
  await PL.page.evaluate(() => { document.querySelector('[data-slot="shoot"] [data-testid="mpro-play"]').blur() })
  await playBtn.click(); await PL.page.waitForTimeout(500)
  await PL.page.click('[data-testid="frame-page-shoot"]')
  await PL.page.waitForTimeout(1500)
  mb = await mus()
  // Changed by w20-song (AUD-013 "playback runs on when the page changes"; Logic/Resolve keep the transport running): leaving
  // Music still hides its surface and publishes surface_visible=false, and the song now plays on (was: pauses).
  PL.step(mb.last.surface_visible === false && mb.last.transport.playing === true && await PL.page.evaluate(() => !document.querySelector('[data-slot="shoot"] audio').paused) && await PL.page.locator('[data-slot="shoot"] [data-side="music"]').getAttribute('hidden') !== null, 'leaving Music hides its surface: playback runs on and the snapshot says surface_visible=false')
  await PL.page.click('[data-testid="frame-page-music"]')
  await PL.page.waitForTimeout(1500)
  mb = await mus()
  PL.step(mb.last.surface_visible === true && mb.windows.length === 1 && await PL.page.locator(MU + '[data-testid="fmu-track"]').count() === 1, 'returning to Music keeps the same track, the same single bridge window and republishes visible')
  // Step 4 (design change): "Open classic Music" and the Shoot old layout are gone; Music has
  // exactly one surface, and Shoot -> Music still publishes through the SAME bridge window.
  PL.step(await PL.page.locator(MU + '[data-testid="fmu-classic"]').count() === 0, 'the Music module has no "Open classic Music" escape hatch')
  await PL.page.click('[data-testid="frame-page-shoot"]'); await PL.page.waitForTimeout(400)
  PL.step(await PL.page.locator(MU + '[data-testid="fsh-old"]').count() === 0 && await PL.page.locator(MU + '.fsh-classic-body').count() === 0, 'no old layout: the old Music tab cannot be opened any more')
  await PL.page.click('[data-testid="frame-page-music"]')
  await PL.page.waitForTimeout(1500)
  mb = await mus()
  PL.step(mb.windows.length === 1 && mb.last.surface_visible === true && mb.last.track.name === 'night-drive.wav', 'Shoot -> Music republishes through the SAME window id (still exactly one)')
  PL.step(await PL.page.locator(MU + '[data-testid="fmu"]').count() === 1, 'Shoot, then Music, returns to the module')
  const PYM = process.env.HERMES_PYTHON || 'python'
  const mdump = PL.path.join(PL.work, 'music-bridge-dump.json')
  PL.fs.writeFileSync(mdump, JSON.stringify(await PL.page.evaluate(() => window.__fake.music.states)))
  const mpy = require('child_process').spawnSync(PYM, ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('mb', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
d = json.load(open(sys.argv[2], encoding='utf-8')); bad = []
for i, s in enumerate(d):
    try: m._validate_state(s)
    except Exception as e: bad.append(f'state {i}: {e}')
print(json.dumps({'states': len(d), 'bad': bad[:5]}))
`, PL.path.join(PL.builderRoot, 'backend/film-suite/dashboard/music_bridge.py'), mdump], { encoding: 'utf8' })
  let mpr = null; try { mpr = JSON.parse(mpy.stdout.trim().split('\n').pop()) } catch { mpr = null }
  PL.step(mpr && mpr.bad.length === 0 && mpr.states > 5, 'the real music_bridge validator accepts every snapshot the module and the classic tab published: ' + (mpr ? JSON.stringify(mpr) : mpy.stderr.slice(0, 300)))
  await PL.page.setViewportSize({ width: 560, height: 900 })
  await PL.page.waitForTimeout(500)
  const mnarrow = await PL.noHScroll()
  PL.step(mnarrow.scroll && mnarrow.page, `560x900 Music: no horizontal scroll ${JSON.stringify(mnarrow.offenders)}`)
  await PL.shot('music-loaded-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.waitForTimeout(300)
  // ---- Part 1 (30 s song): selection shading, overview, zoom, flags, reveal ----
  const parseTc = t => { const [m, s2] = String(t).split(':'); return Number(m) * 60 + Number(s2) }
  // Changed by w16b-core (w16-tv 888e987c; AUD-063, Tafel 2 MOVED "the full-width list is gone and the work gets the height"): the 30 s
  // song has a song map (the real backend's studio.song-map/1 shape, as W16Tv's LONG) so its lanes fill the lane area that scrolls.
  await PL.page.evaluate(() => { const base = window.fakeRest, dur = 30
    const tracks = [['loudness_mix', 'Level', 'curve'], ['loudness_instrumental', 'Level (instr.)', 'curve'], ['novelty', 'Novelty', 'curve'], ['kick', 'Kick', 'events'], ['snare', 'Snare', 'events'], ['crash', 'Crash', 'events'], ['silence', 'Silence', 'spans'], ['risers', 'Risers', 'spans'], ['melody', 'Melody', 'curve'], ['words', 'Words', 'events']]
      .map(([id, name, kind]) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8,
        data: kind === 'curve' ? { hop_s: 1, unit: 'dBFS', values: Array.from({ length: dur }, (_, i) => -30 + 18 * Math.sin(i / 9)) } : kind === 'spans' ? [{ start: 12, end: 16, bar: 7, value: 1 }] : Array.from({ length: 10 }, (_, i) => ({ t: i * 3 + 1, bar: 1, value: 0.7, word: id === 'words' ? 'la' : undefined })) }))
    window.fakeRest = async (url, opts = {}) => (url.startsWith('/music/song-map?') && /long-song/.test(decodeURIComponent(url))
      ? { ok: true, schema: 'studio.song-map/1', track_sha256: 'b'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'b'.repeat(64), duration: dur, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
      : base(url, opts)) })
  await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
  await require('./audio-edit-open-song.cjs')(PL.page, MU)
  await PL.page.waitForFunction(() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="mpro-total"]'); return e && e.textContent === '0:30.000' }, null, { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(1200)
  const LP = async () => PL.page.evaluate(() => { const r = window.__mp.r; return { wave: r('[data-testid="mpro-wave"]'), sel: r('[data-testid="mpro-sel"]'), shL: r('[data-testid="mpro-shade-l"]'), shR: r('[data-testid="mpro-shade-r"]'), ov: r('[data-testid="mpro-overview"]'), ovw: r('[data-testid="mpro-ov-window"]') } })
  let lp = await LP()
  PL.step((await PL.page.textContent(MU + '[data-testid="mpro-total"]')) === '0:30.000' && lp.wave && lp.ov && lp.ovw && lp.ovw.w >= lp.ov.w - 6 && lp.ov.b <= lp.wave.t, 'a 30 s song loads; the overview strip sits above the waveform and its window spans the whole song (w10-audio item 3, E15: the strip is always there)')
  // p12-aud item 2 (AUD-025): a song opens with no range (no 0-20 s preset any more). Set IN 0 -> OUT 20 the way Hermes does,
  // through the music bridge set_selection (same pattern as music.cjs sendAction + ackOf), then measure.
  const sendAction = (action, payload) => PL.page.evaluate(([action, payload]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
    const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
    window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
    window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
    if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
        if (url === '/music/bridge/actions') { const out = A.queue.splice(0); return { ok: true, actions: out } }
        if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
        return prev(url, opts) } }
    return id
  }, [action, payload])
  const ackOf = id => PL.page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 4000 }).then(() => PL.page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
  const selAck = await ackOf(await sendAction('set_selection', { start: 0, end: 20 }))
  await PL.page.waitForSelector(MU + '[data-testid="mpro-shade-r"]', { timeout: 6000 }).catch(() => {})
  PL.step(selAck && selAck.ok === true, `Hermes sets IN 0 -> OUT 20 through the music bridge set_selection (ack ${JSON.stringify(selAck)})`)
  lp = await LP()
  const w30 = lp.wave.w
  PL.step(Math.abs(lp.shR.w - w30 / 3) < 3 && lp.shL.w < 1 && Math.abs(lp.sel.w - (w30 * 2) / 3) < 3, `selection 0-20 s of 30 s: the outside (last third, ${Math.round(lp.shR.w)} of ${Math.round(w30)} px) is shaded, the selection (${Math.round(lp.sel.w)} px) is not`)
  const shadeAlpha = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-slot="shoot"] [data-testid="mpro-shade-r"]')).backgroundColor)
  PL.step(/0\.[4-7]\d*\)$/.test(shadeAlpha), `the dimmed outside is a real translucent shade (${shadeAlpha})`)
  await PL.shot('music-loaded-wide')
  // playing mid-song: seek by clicking the ruler, play, playhead is mid-song and moves
  const rb = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-ruler"]').getBoundingClientRect(); return { l: b.left, w: b.width, t: b.top, h: b.height } })
  await PL.page.mouse.click(rb.l + rb.w * 0.3, rb.t + rb.h / 2); await PL.page.waitForTimeout(250)
  const pl0 = await phX()
  // Play stays disabled until the audio element has loaded the song's metadata; wait for that (bounded) instead of clicking a disabled button.
  await PL.page.waitForFunction(s => { const b = document.querySelector(s); return b && !b.disabled }, MU + '[data-testid="mpro-play"]', { timeout: 5000 }).catch(() => {})
  await PL.page.click(MU + '[data-testid="mpro-play"]')
  // Measure from the moment playback really started (the headless audio clock can start late under load):
  // wait (bounded) until the playhead has left the seek point, then require real progress over a fixed window.
  await PL.page.waitForFunction(t0 => { const e = document.querySelector('[data-slot="shoot"] [data-testid="mpro-playhead"]'); return e && Number(e.getAttribute('data-time')) > t0 + 0.02 }, pl0 ? pl0.t : 0, { timeout: 4000 }).catch(() => {})
  const plStart = await phX()
  await PL.page.waitForTimeout(1300)
  const pl1 = await phX()
  PL.step(pl0 && pl1 && plStart && Math.abs(pl0.t - 9) < 0.4 && pl1.t > plStart.t + 0.8 && pl1.x > pl0.x + 10 && pl1.x > rb.l + rb.w * 0.25 && pl1.x < rb.l + rb.w * 0.6, `playing a 30 s song: the playhead is mid-song and advancing (${pl0 && pl0.t.toFixed(2)} s → started ${plStart && plStart.t.toFixed(2)} s → ${pl1 && pl1.t.toFixed(2)} s after 1.3 s, x ${pl0 && Math.round(pl0.x)} → ${pl1 && Math.round(pl1.x)} px)`)
  await PL.shot('music-playing-wide')
  // ---- Music timeline round 2: measured while playing (30 s song, selection 0-20 s, tempo confidence 0.35) ----
  const M2 = await PL.page.evaluate(() => {
    const q = s => document.querySelector('[data-slot="shoot"] ' + s)
    const qa = s => [...document.querySelectorAll('[data-slot="shoot"] ' + s)]
    const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height } }
    const tcs = t => { const m = String(t).match(/^(\d+):(\d+\.\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN }
    const rows = qa('[data-testid="mpro-ev"]').map(e => ({ cur: e.dataset.current === 'true', kind: e.dataset.kind, time: tcs(e.querySelector('.mpro-ev-time').textContent), label: e.querySelector('.mpro-ev-label').textContent, tag: (e.querySelector('[data-testid="mpro-ev-tag"]') || {}).textContent || '' }))
    const hIn = q('[data-testid="mpro-h-in"]')
    const fc = hIn.getBoundingClientRect()
    const root = q('[data-testid="fmu"]')
    const lc = q('[data-testid="mpro-lowconf"]')
    const nums = c => (String(c).match(/-?[0-9.]+(?:e-?\d+)?/g) || []).map(Number)
    const lumN = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const toRgb = c => { const n = nums(c); const s = String(c).startsWith('color(') ? n.slice(0, 3).map(v => v * 255) : n.slice(0, 3); return { rgb: s, a: n.length > 3 ? n[3] : 1 } }
    const ratioOf = el => { let base = null; for (let n = el; n && !base; n = n.parentElement) { const c = toRgb(getComputedStyle(n).backgroundColor); if (c.a >= 0.99) base = c.rgb }
      base = base || [23, 25, 27]; const f = toRgb(getComputedStyle(el).color); const fg = [0, 1, 2].map(i => f.rgb[i] * f.a + base[i] * (1 - f.a)); const x = lumN(fg), y = lumN(base); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 }
    return {
      ph: R(q('[data-testid="mpro-playhead"]')), head: R(q('[data-testid="mpro-playhead-head"]')), phTime: Number(q('[data-testid="mpro-playhead"]').dataset.time),
      labels: qa('[data-testid="mpro-rl"], [data-testid="mpro-bl"]').map(e => ({ txt: e.textContent, side: e.dataset.side || '', x: Number(e.dataset.x), ...R(e) })),
      ruler: R(q('[data-testid="mpro-ruler"]')), lane: R(q('[data-testid="mpro-sections"]')), wave: R(q('[data-testid="mpro-wave"]')), tl: R(q('[data-testid="mpro-tl"]')), sel: R(q('[data-testid="mpro-sel"]')),
      shL: R(q('[data-testid="mpro-shade-l"]')), shR: R(q('[data-testid="mpro-shade-r"]')),
      shZ: Number(getComputedStyle(q('[data-testid="mpro-shade-r"]')).zIndex), mkZ: Number(getComputedStyle(q('[data-testid="mpro-marks"]')).zIndex),
      hIn: R(hIn), hOut: R(q('[data-testid="mpro-h-out"]')), lineIn: (() => { const b = hIn.getBoundingClientRect(), st = getComputedStyle(hIn, '::before'); return { l: b.left + parseFloat(st.left), r: b.left + parseFloat(st.left) + parseFloat(st.width), t: b.top, b: b.bottom } })(),
      inLine: (() => { const s = getComputedStyle(hIn, '::before'); return { w: parseFloat(s.width), bg: s.backgroundColor } })(), tlBorder: getComputedStyle(q('[data-testid="mpro-tl"]')).borderTopColor,
      inTop: (() => { const e = document.elementFromPoint(fc.left + fc.width / 2, fc.top + fc.height / 2); return Boolean(e && hIn.contains(e)) })(),
      dsel: { secs: String(qa('[data-testid="mpro-section"]').filter(e => tcs((e.title.split(' · ')[1] || '') + '.000') < 20).length), marksBeats: q('[data-testid="mpro-marks"]').dataset.beats, marksDowns: q('[data-testid="mpro-marks"]').dataset.downbeats }, /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
      barLines: qa('[data-testid="aud-bars-lane"] .mpro-barline').map(e => ({ t: Number(e.dataset.t), x: e.getBoundingClientRect().left })), barNums: qa('[data-testid="aud-bar-n"]').map(e => ({ n: Number(e.textContent), l: e.getBoundingClientRect().left })), bands: qa('[data-testid="mpro-section"]').map(e => ({ label: e.textContent, l: e.getBoundingClientRect().left, t: tcs((e.title.split(' · ')[1] || '') + '.000') })),
      bars: q('[data-testid="mpro-bars"]').textContent.trim(), text: root.innerText, toggle: qa('[data-testid="mpro-beats-toggle"]').length, snapBeats: q('[data-testid="aud-snap-beats"]').title,
      // Design change w36-disabled 1 Audio (not a weakened check): off tools remain keyboard reachable.
      whole: { dis: q('[data-testid="mpro-whole"]').getAttribute('aria-disabled') === 'true', title: q('[data-testid="mpro-whole"]').title }, fit: { dis: q('[data-testid="mpro-fit"]').getAttribute('aria-disabled') === 'true' },
      lc: lc ? { text: lc.textContent, title: lc.title, c: ratioOf(lc), px: parseFloat(getComputedStyle(lc).fontSize) } : null,
      // Changed by p13-aud item 3 (AUD-061): the low-confidence mark is the header's "120? BPM" (aud-tempo), not a toolbar word.
      at: (e => e ? { text: e.textContent, title: e.title, c: ratioOf(e), px: parseFloat(getComputedStyle(e).fontSize) } : null)(q('[data-testid="aud-tempo"]')),
      tcur: R(q('[data-testid="mpro-time"]')), ttot: R(q('[data-testid="mpro-total"]')), tsep: q('.mpro-sep') ? q('.mpro-sep').textContent : null, tcFont: (s => `${s.fontSize}/${s.fontWeight}/${s.fontVariantNumeric}`)(getComputedStyle(q('[data-testid="mpro-time"]')))
    }
  })
  const anyHit = (a, list) => list.filter(b => a && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).length
  PL.step(M2.ph && M2.head && anyHit(M2.ph, M2.labels) === 0 && anyHit(M2.head, M2.labels) === 0 && M2.head.t >= M2.ruler.t && M2.head.b <= M2.ruler.b + 0.5 && M2.labels.length >= 6, `playhead never crosses a ruler label: line + head vs ${M2.labels.length} label rects = ${M2.ph && anyHit(M2.ph, M2.labels) + anyHit(M2.head, M2.labels)} overlaps; head y ${M2.head && Math.round(M2.head.t - M2.ruler.t)}-${M2.head && Math.round(M2.head.b - M2.ruler.t)} of ${Math.round(M2.ruler.h)} px ruler, labels end at y ${Math.round(Math.max(...M2.labels.map(l => l.b)) - M2.ruler.t)}`)
  PL.step(M2.shR.t <= M2.ruler.t + 1.5 && M2.shR.b >= M2.wave.b - 1.5 && M2.shR.t <= M2.lane.t && M2.shR.b >= M2.lane.b && Math.abs(M2.shR.l - M2.sel.r) < 2.5 && M2.shL.w < 2 && M2.shZ > M2.mkZ, `outside OUT the shade covers ruler + section lane + waveform (${Math.round(M2.shR.t - M2.ruler.t)} .. ${Math.round(M2.shR.b - M2.ruler.t)} of ${Math.round(M2.wave.b - M2.ruler.t)} px; starts at OUT x ${Math.round(M2.shR.l)} = ${Math.round(M2.sel.r)}), over the markers (z ${M2.shZ} > ${M2.mkZ})`)
  // fs-inout (E17, replaces the flag rules): the IN line at 0 s lies inside the box (clear of the border), 2 px, not the border colour,
  // and its grab area is what a press there hits.
  PL.step(M2.lineIn.l >= M2.tl.l + 0.5 && M2.inLine.w >= 2 && M2.inLine.bg !== M2.tlBorder && M2.inTop, `IN at 0 s is visible and separate from the border: line ${(M2.lineIn.l - M2.tl.l).toFixed(1)}..${(M2.lineIn.r - M2.tl.l).toFixed(1)} px inside the box, ${M2.inLine.w}px ${M2.inLine.bg} vs border ${M2.tlBorder}; the grab area is what a press at its centre hits`)
  // E17: the grab area is 12 px wide (owner value; was a 24 px flag), full height of ruler + lanes + waveform.
  PL.step(Math.round(M2.hIn.w) === 12 && Math.round(M2.hOut.w) === 12 && M2.hIn.h >= M2.wave.b - M2.ruler.t - 1.5 && M2.hOut.h >= M2.wave.b - M2.ruler.t - 1.5, `IN/OUT grab areas are 12 px wide and run the full height (${Math.round(M2.hIn.w)}x${Math.round(M2.hIn.h)} / ${Math.round(M2.hOut.w)}x${Math.round(M2.hOut.h)}, ruler-to-waveform ${Math.round(M2.wave.b - M2.ruler.t)} px)`)
  PL.step(M2.hOut.t <= M2.ruler.t + 1.5 && M2.hOut.b >= M2.wave.b - 1.5 && M2.hOut.r <= M2.tl.r + 0.5 && M2.lineIn.t <= M2.ruler.t + 1.5 && M2.lineIn.b >= M2.wave.b - 1.5, `the edge lines run through ruler, lanes and waveform, no flag over the audio (OUT ${Math.round(M2.hOut.t - M2.ruler.t)}..${Math.round(M2.hOut.b - M2.ruler.t)} px of ${Math.round(M2.wave.b - M2.ruler.t)}; right end ${Math.round(M2.hOut.r)} inside the box ${Math.round(M2.tl.r)})`)
  PL.step(M2.labels.filter(l => l.txt.match(/^\d+:\d\d$/)).length >= 4 && M2.labels.filter(l => /^\d+:\d\d(\.\d+)?$/.test(l.txt)).every(l => (l.side === 'right' && Math.abs((l.l - M2.ruler.l) - (l.x + 4)) < 1.2) || (l.side === 'left' && Math.abs((l.r - M2.ruler.l) - (l.x - 4)) < 1.2) || (l.l - M2.ruler.l) < 0.6), `every time label sits by ONE rule: 4 px right of its tick, or 4 px left of it at the far edge (${M2.labels.filter(l => l.side).map(l => l.txt + ':' + l.side).join(' ')})`)
  PL.step(M2.dsel.secs === '3' && M2.dsel.marksDowns === '10' && M2.dsel.marksBeats === '39' && M2.barLines.filter(l => l.t < 20).length === 10 && M2.barNums.filter(b => M2.barLines.some(l => l.t < 20 && Math.abs(l.x + 3 - b.l) < 1.5)).length === 10, `counts follow half-open [IN 0 s, OUT 20 s): ${M2.dsel.secs} sections, markers ${M2.dsel.marksDowns} bars / ${M2.dsel.marksBeats} beats = Bars lane ${M2.barNums.filter(b => M2.barLines.some(l => l.t < 20 && Math.abs(l.x + 3 - b.l) < 1.5)).length} numbers before OUT (the bar and beat at exactly 20 s are outside)`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  PL.step(M2.bars === '10 bars' && !M2.text.includes('≈'), `an exact bar count has no '≈': "${M2.bars}" (20 s at 120 bpm 4/4, tempo confidence 0.35)`)
  PL.step(M2.bands.length === 4 && ['Intro', 'Verse', 'Chorus'].every((s, i) => { const b = M2.bands[i], line = M2.barLines.find(l => l.t === [0, 8, 16][i]); return b && b.label === s && line && Math.abs(b.l - line.x) < 1.5 }) && M2.barNums.every(b => Number.isInteger(b.n)), `sections are a band that starts on its bar line, not extra rows or labels in the Bars lane: ${M2.bands.length} bands (${M2.bands.map(b => b.label + '@' + Math.round(b.l)).join(', ')}), bar lines 0/8/16 s at ${[0, 8, 16].map(t => (M2.barLines.find(l => l.t === t) || {}).x).map(Math.round).join('/')}`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  PL.step(!/Show all beats/.test(M2.text) && M2.toggle === 0 && /^Snap to beats and bars: (on|off)$/.test(M2.snapBeats) && !M2.text.includes('→') && !/Generated as/.test(M2.text) && (M2.text.match(/20\.000/g) || []).length === 0, `no duplicated values: no beat count or Beats checkbox on the work surface (${M2.toggle} found; the beat control is the tool row's "${M2.snapBeats}"), the 20 s length only in the Length field (no '→ 20 s clip' when nothing shifts)`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Events in selection list (full width) + Beats checkbox -> inspector section Markers") */
  const curBar = M2.barLines.filter(l => l.t <= M2.phTime + 1e-6).length; const curLine = M2.barLines[curBar - 1]; const nextLine = M2.barLines[curBar]; const curNum = M2.barNums.filter(b => b.l - 3 <= M2.ph.l + 0.5).pop() /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "quiet list with the current row grey (inspector Markers, next phase); the Bars lane numbers") */
  const curOk = Boolean(curNum && curLine && nextLine) && curNum.n === curBar && curLine.x <= M2.ph.l + 0.5 && nextLine.x > M2.ph.l - 0.5 && Math.abs(curNum.l - 3 - curLine.x) < 1.5
  PL.step(curOk, `the current bar is the Bars lane number left of the playhead while playing: playhead ${M2.phTime.toFixed(2)} s -> bar ${curNum && curNum.n} (line at ${curLine && curLine.t} s, ${curBar} bar lines up to the playhead)`)
  const vpLS = PL.page.viewportSize(); await PL.page.setViewportSize({ width: vpLS.width, height: 640 }); await PL.page.waitForFunction(() => { const l = document.querySelector('[data-slot="shoot"] [data-testid="smap-rows"]'); return l && l.scrollHeight > l.clientHeight + 20 && !document.getAnimations().some(a => a.playState === 'running') }, null, { timeout: 5000 }) /* Changed by w17-aedit item 2 (AUD-074: the lane area fills the work column and scrolls only when its lanes exceed it; the 216 px cap that made it overflow at 1000 px is gone, so the step measures in a 640 px high window where the lanes exceed the room) */
  await PL.page.locator(MU + '[data-testid="smap-rows"]').scrollIntoViewIfNeeded() /* Changed by w16b-core (w16-tv 888e987c; AUD-063; Tafel 2 MOVED "the full-width list is gone and the work gets the height") */
  const LS = await PL.page.evaluate(() => {
    const list = document.querySelector('[data-slot="shoot"] [data-testid="smap-rows"]'); const b = list.getBoundingClientRect()
    const cover = (x, y) => { const e = document.elementFromPoint(x, y); return Boolean(e && (list.contains(e) || list.parentElement.contains(e))) }
    const strip = document.querySelector('[data-testid="frame-bar"]'), jobs = document.querySelector('[data-testid="film-suite-jobs"]') // w2-shell: the bottom chrome is the bar
    const before = list.scrollTop; list.scrollTop = 60
    return { sh: list.scrollHeight, ch: list.clientHeight, oy: getComputedStyle(list).overflowY, moved: list.scrollTop - before, sbw: getComputedStyle(list).scrollbarWidth, more: getComputedStyle(list).scrollbarWidth !== 'none', tab: list.tabIndex, top: cover(b.left + b.width / 2, b.top + 4), bottom: cover(b.left + b.width / 2, b.bottom - 4), bBottom: b.bottom, stripTop: strip ? strip.getBoundingClientRect().top : null, jobsTop: jobs ? jobs.getBoundingClientRect().top : null }
  })
  PL.step(LS.sh > LS.ch + 20 && LS.oy === 'auto' && LS.moved >= 20 && LS.more && LS.tab === 0 && LS.top && LS.bottom, `the lane area scrolls inside its own box (content ${LS.sh} > box ${LS.ch} px, scrolled ${LS.moved} px, visible scrollbar ${LS.sbw}, keyboard-focusable ${LS.tab}) and both its top and bottom edge are on top of the page, not covered (${JSON.stringify({ strip: LS.stripTop, jobs: LS.jobsTop, listBottom: Math.round(LS.bBottom) })})`) /* Changed by w16b-core (w16-tv 888e987c; AUD-063; Tafel 2 MOVED "Events in selection list -> inspector Markers; the work gets the height") */
  await PL.page.setViewportSize(vpLS) /* Changed by w17-aedit item 2: back to the section's window */
  // fs-music R-17/R-18: the unsure word is "(unsure)" after "Tempo: detected ..." when the map is unavailable; the title is short.
  PL.step(M2.whole.dis === true && M2.whole.title === 'Whole song · Already in view' /* w36-disabled-2: Music R-18 8-word title limit */ /* Changed by w16b-core (w16-tv 888e987c; Tafel 2 MOVED "Whole song -> Whole (Z)" in the tool row) */ && M2.fit.dis === false && M2.lc === null && M2.at && M2.at.text === '120? BPM' && M2.at.c >= 4.5 && M2.at.px >= __typeFloor && /^Detected tempo · unsure · low confidence/.test(M2.at.title), `'Whole song' is disabled only because the whole song is in view and says so ("${M2.whole.title}"); 'Fit selection' stays enabled; low-confidence tempo "${M2.at && M2.at.text}" is readable (${M2.at && M2.at.c}:1)`)
  PL.step(M2.tsep === null && M2.ttot.w <= 1 && M2.tcFont === '14px/600/tabular-nums', `readout: the transport timecode is the playhead only (14/600 tabular: ${M2.tcFont}), the song length is not written twice (screen-reader text ${Math.round(M2.ttot.w)} px wide, separator ${JSON.stringify(M2.tsep)})`) /* Changed by w16b-core (w16-tv 57d74304; Tafel 2 MOVED "Transport: timecode left; DESIGN.md one length per surface") */
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(500)
  await PL.shot('music-playing-narrow')
  const NR = await PL.page.evaluate(() => {
    const q = s => document.querySelector('[data-slot="shoot"] ' + s); const R = e => { const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom, r: b.right, l: b.left } }
    const cv = q('[data-testid="mpro-wave"] canvas'); const ctx = cv.getContext('2d'); const w = cv.width, h = cv.height; const d = ctx.getImageData(0, 0, w, h).data
    let top = h, bot = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 3) if (d[(y * w + x) * 4 + 3] > 60) { if (y < top) top = y; if (y > bot) bot = y }
    return { tr: R(q('[data-testid="fmu-track"]')), cl: q('[data-testid="fmu-classic"]') ? 1 : 0, ff: R(q('[data-testid="aud-file-facts"]') || q('[data-testid="fmu-track"]')) /* Changed by w18-aedit item 5 (AUD-136): the header holds the file name only */, chN: document.querySelectorAll('[data-slot="shoot"] [data-testid="fmu-choose"]').length, st: q('[data-testid="fmu-state"]') ? 1 : 0, head: R(q('[data-testid="fmu-controls"]')), h, top, bot }
  })
  PL.step(!NR.cl && NR.chN === 0 && Math.abs(NR.ff.t - NR.tr.t) < 12 && NR.ff.r <= NR.head.r + 0.5 && NR.st === 0 && NR.top >= 6 && NR.h - NR.bot >= 6, `560: track and its facts share one bar row, no Change track and no old-layout button (facts y ${Math.round(NR.ff.t)} vs track ${Math.round(NR.tr.t)}, ${NR.chN} Change track; fs-music R-18: no permanent hint line, ${NR.st} found); the waveform has headroom (${NR.top} px above, ${NR.h - NR.bot} px below its tallest peak of ${NR.h})`) /* Changed by w16b-core (w16-tv item 1 c4; AUD-060; Tafel 2 MOVED "Change track -> dropped") */
  const narrowLong = await PL.noHScroll()
  PL.step(narrowLong.scroll && narrowLong.page, `560x900 Music (30 s song, playing): no horizontal scroll ${JSON.stringify(narrowLong.offenders)}`)
  await PL.page.click(MU + '[data-testid="mpro-play"]'); await PL.page.waitForTimeout(300)
  await PL.page.click(MU + '[data-testid="mpro-stop"]'); await PL.page.waitForTimeout(400)
  await PL.shot('music-loaded-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(500)
  // set IN/OUT by the compact fields, then zoom to the selection
  const inF = PL.page.locator(MU + '[data-testid="mpro-in"]'), outF = PL.page.locator(MU + '[data-testid="mpro-out"]')
  await inF.fill('0:10.000'); await inF.press('Enter'); await PL.page.waitForTimeout(200)
  await outF.fill('0:15.000'); await outF.press('Enter'); await PL.page.waitForTimeout(300)
  lp = await LP()
  PL.step(Math.abs(lp.shL.w - w30 / 3) < 3 && Math.abs(lp.shR.w - w30 / 2) < 3 && Math.abs(lp.sel.w - w30 / 6) < 3 && lp.sel.l > lp.shL.r - 2, `IN 10 s / OUT 15 s: both outsides shaded (${Math.round(lp.shL.w)} / ${Math.round(lp.shR.w)} px), the selection (${Math.round(lp.sel.w)} px) between them`)
  const inputsAfter = [await inF.inputValue(), await outF.inputValue(), await PL.page.locator(MU + '[data-testid="mpro-length"]').inputValue()]
  PL.step(inputsAfter[0] === '0:10.000' && inputsAfter[1] === '0:15.000' && inputsAfter[2] === '0:05.000', `IN/OUT/Length fields agree, the Length in m:ss.mmm (Changed by w18-aedit item 5, AUD-083; was 5.000) (${inputsAfter.join(' · ')})`)
  const barsLong = await PL.page.textContent(MU + '[data-testid="mpro-bars"]')
  PL.step(/^3 bars$/.test(barsLong.trim()), `IN 10 s / OUT 15 s counts the analysed downbeats 10, 12, 14: "${barsLong.trim()}" (no estimate, no '≈')`) /* Changed by w17-aedit item 3 (AUD-075, charta audio decision 15: a counted bar is never an estimate; was "≈ 2.5 bars" from length x BPM at confidence 0.35) */
  await PL.page.click(MU + '[data-testid="mpro-fit"]'); await PL.page.waitForTimeout(500)
  lp = await LP()
  const ovInfo = await PL.page.evaluate(() => { const ov = document.querySelector('[data-slot="shoot"] [data-testid="mpro-overview"]'); const w = document.querySelector('[data-slot="shoot"] [data-testid="mpro-ov-window"]'); const dim = ov.querySelector('.mpro-ov-dim'); return { border: getComputedStyle(w).borderTopColor, dim: getComputedStyle(dim).backgroundColor } })
  PL.step(lp.ov && lp.ovw && lp.ovw.w < lp.ov.w * 0.4 && lp.ovw.w > 20 && /rgb|color/.test(ovInfo.border), `zoomed: the overview appears and its viewport window is visibly distinct (${lp.ovw && Math.round(lp.ovw.w)} of ${lp.ov && Math.round(lp.ov.w)} px, border ${ovInfo.border}, outside dimmed ${ovInfo.dim})`)
  const zr = await PL.page.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-slot="shoot"] [data-testid="mpro-rl"], [data-slot="shoot"] [data-testid="mpro-bl"]')].map(e => { const b = e.getBoundingClientRect(); const lane = e.parentElement.getBoundingClientRect(); return { l: b.left, r: b.right, tp: b.top, bt: b.bottom, laneL: lane.left, laneR: lane.right, clipped: e.scrollWidth > e.clientWidth + 1 } })
    let overlap = 0; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.l < b.r && b.l < a.r && a.tp < b.bt && b.tp < a.bt) overlap += 1 }
    return { n: boxes.length, overlap, outside: boxes.filter(b => b.l < b.laneL - 0.5 || b.r > b.laneR + 0.5).length, clipped: boxes.filter(b => b.clipped).length }
  })
  PL.step(zr.n >= 4 && zr.overlap === 0 && zr.outside === 0 && zr.clipped === 0, `zoomed to a short window: ${zr.n} ruler labels, ${zr.overlap} overlaps, ${zr.outside} outside, ${zr.clipped} clipped`)
  const smooth = await PL.page.evaluate(() => {
    const cv = document.querySelector('[data-slot="shoot"] [data-testid="mpro-wave"] canvas'); const ctx = cv.getContext('2d'); const w = cv.width, hgt = cv.height
    const data = ctx.getImageData(0, 0, w, hgt).data
    const tops = []
    for (let x = 0; x < w; x++) { let top = -1; for (let y = 0; y < hgt; y++) { if (data[(y * w + x) * 4 + 3] > 60) { top = y; break } } tops.push(top) }
    const inked = tops.filter(t => t >= 0).length
    // Changed by w26-gatefix: w25-audio2 item 1 (63cd0a79, Audio board 2) draws the waveform to the song's peak in a lane that
    // fills the free height (data-fill = half height share, canvas >= 220 px), so the same smooth slope covers more pixels.
    // The 3 px limit was set for a 220 px canvas drawn at 0.4 (88 px half height); it now scales with the drawn half height,
    // so it still means the same amplitude step. A stair-step render jumps ~bucketPx x that step at each bucket edge.
    const fill = Number(cv.closest('[data-testid="mpro-wave"]').dataset.fill) || 0.4, half = hgt * fill, limit = Math.max(3, 3 * half / 88)
    let maxJump = 0, jumps = 0
    for (let x = 1; x < w; x++) { if (tops[x] < 0 || tops[x - 1] < 0) continue; const d = Math.abs(tops[x] - tops[x - 1]); maxJump = Math.max(maxJump, d); if (d >= limit) jumps += 1 }
    return { w, hgt, half: Math.round(half), limit: Math.round(limit * 10) / 10, inked, maxJump, jumps, span: Number(document.querySelector('[data-slot="shoot"] [data-testid="mpro-tl"]').dataset.viewEnd) - Number(document.querySelector('[data-slot="shoot"] [data-testid="mpro-tl"]').dataset.viewStart) }
  })
  const bucketPx = Math.round(smooth.w / (smooth.span * 50))
  PL.step(smooth.inked > smooth.w * 0.95 && smooth.maxJump < smooth.limit && smooth.jumps === 0, `the zoomed waveform is smooth, not stair-stepped: ${smooth.inked}/${smooth.w} columns inked; largest jump between adjacent pixel columns ${smooth.maxJump} px, ${smooth.jumps} jumps >= ${smooth.limit} px (= 3 px per 88 px half height; canvas ${smooth.hgt} px, half ${smooth.half} px; a stair-step render jumps at every ${bucketPx}-px data bucket edge)`)
  // drag the OUT flag
  const outBox = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-h-out"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
  await PL.page.mouse.move(outBox.x, outBox.y); await PL.page.mouse.down(); await PL.page.mouse.move(outBox.x + 120, outBox.y, { steps: 6 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(300)
  const outAfter = parseTc(await outF.inputValue())
  PL.step(outAfter > 15.5 && outAfter <= 20.2, `dragging the OUT edge right changed OUT from 15.000 to ${outAfter.toFixed(3)} s (the field follows)`)
  // reveal playhead: scroll the overview window away from the playhead, the button appears and works
  await PL.page.click(MU + '[data-testid="mpro-stop"]'); await PL.page.waitForTimeout(300)
  const ovBox = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-overview"]').getBoundingClientRect(); return { l: b.left, w: b.width, t: b.top, h: b.height } })
  await PL.page.mouse.click(ovBox.l + ovBox.w * 0.92, ovBox.t + ovBox.h / 2); await PL.page.waitForTimeout(400)
  const phGone = await PL.page.locator(MU + '[data-testid="mpro-playhead"]').count()
  const revealBtn = PL.page.locator(MU + '[data-testid="mpro-reveal"]')
  const revealShown = await revealBtn.count()
  const vs0 = await PL.page.getAttribute(MU + '[data-testid="mpro-tl"]', 'data-view-start')
  if (revealShown) await revealBtn.click()
  await PL.page.waitForTimeout(400)
  const vs1 = await PL.page.getAttribute(MU + '[data-testid="mpro-tl"]', 'data-view-start')
  const phBack = await PL.page.locator(MU + '[data-testid="mpro-playhead"]').count()
  PL.step(phGone === 0 && revealShown === 1 && phBack === 1 && Number(vs1) < Number(vs0) - 3 && (await PL.page.locator(MU + '[data-testid="mpro-reveal"]').count()) === 0, `"Reveal playhead" appears only when the playhead is off-screen and visibly does something: view start ${vs0} → ${vs1} s, playhead back on screen`)
  await PL.page.click(MU + '[data-testid="mpro-whole"]'); await PL.page.waitForTimeout(300)
  PL.step((await PL.page.evaluate(s => { const o = document.querySelector(s + '[data-testid="mpro-overview"]'), w = o && o.querySelector('[data-testid="mpro-ov-window"]'); return Boolean(o && w && w.getBoundingClientRect().width >= o.getBoundingClientRect().width - 6) }, MU)), '"Whole song" returns to the full view: the overview window spans the whole song again (w10-audio item 3: the strip stays, E15)')
  // back to the 5 s song for the flow steps below
  await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
  await require('./audio-edit-open-song.cjs')(PL.page, MU)
  await PL.page.waitForFunction(() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="mpro-total"]'); return e && e.textContent === '0:05.000' }, null, { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(1200)
  await PL.page.click('[data-testid="frame-page-shoot"]')
  await PL.page.waitForTimeout(300)
  // Adapted in step 4a (design change, not a bug): the page's Shoot module is
  // the canvas now; the classic Create tab is behind "Open classic Shoot".
  PL.step(await PL.page.locator('[data-slot="shoot"] [data-testid="fsh"]').count() === 1 && await PL.page.locator('[data-slot="shoot"] [data-testid="fsh-old"]').count() === 0, 'Shoot module shows the Shoot canvas, not the classic tabs')
  // Board E3-A (w4-library): the library lies OVER the page; the page stays mounted and shown under it.
  // Measured: the slot is mounted and not hidden, the library is present and covers the stage (the element at the
  // slot's centre belongs to the library), and Esc returns to the page as it was.
  const libOver = slot => PL.page.evaluate(([slot, M]) => { const s = document.querySelector('[data-slot="' + slot + '"]'); const lib = document.querySelector(M)
    if (!s || !lib) return { mounted: Boolean(s), lib: Boolean(lib) }
    const r = s.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { mounted: true, lib: true, hidden: s.hidden || getComputedStyle(s).display === 'none', w: Math.round(r.width), h: Math.round(r.height), covered: Boolean(hit && lib.contains(hit)) } }, [slot, '[data-testid="film-suite-media"]'])
  const libOk = o => o.mounted && o.lib && !o.hidden && o.w > 0 && o.h > 0 && o.covered
  const escBack = async slot => { await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
    return PL.page.evaluate(slot => { const s = document.querySelector('[data-slot="' + slot + '"]'); const r = s && s.getBoundingClientRect(); const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { lib: document.querySelectorAll('[data-testid="film-suite-media"]').length, hidden: s ? s.hidden : null, onPage: Boolean(hit && s.contains(hit)) } }, slot) }
  await MC.openLibrary(PL.page) // w2-shell: the column's Enlarge (G) replaces Recent's Open Media
  await PL.page.waitForTimeout(300)
  const lo1 = await libOver('shoot'); const fsh1 = await PL.page.locator('[data-slot="shoot"] [data-testid="fsh"]').count()
  // w4-fix 5 (board E3-A replaces "Shoot hidden underneath"): Shoot stays mounted AND shown under the library, which covers it.
  PL.step(await PL.page.locator('[data-testid="film-suite-media"]').count() === 1 && libOk(lo1) && fsh1 === 1,
    'Enlarge opens the page’s own Media screen over Shoot (E3-A): Shoot stays mounted and shown underneath, the library covers its stage ' + JSON.stringify(lo1))
  const esc1 = await escBack('shoot')
  PL.step(esc1.lib === 0 && esc1.hidden === false && esc1.onPage && await PL.page.locator('[data-slot="shoot"] [data-testid="fsh"]').count() === 1, 'Esc closes the library and returns to Shoot ' + JSON.stringify(esc1))
  await MC.openLibrary(PL.page); await PL.page.waitForTimeout(300)
  // R2: Back names the page by its bar label (Shoot -> Video). Was: 'Back to Shoot'.
  // w36-media (HANDWRITING 1): Back is the chevron of the one bar; it names its page in its label and tooltip.
  PL.step((await PL.page.textContent('[data-testid="media-back"]')).includes('Back to Video'), 'Media says where Back goes (Back to Video)')
  { // w39-p2-wins item 5: Back's chevron is the chev-l glyph (no typed ‹) and the button has the bar's radius (--fw-r1)
    const bk = await PL.page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="media-back"]')].find(e => e.getClientRects().length); const p = document.createElement('i'); p.style.borderRadius = 'var(--fw-r1)'; b.parentElement.appendChild(p); const want = getComputedStyle(p).borderTopLeftRadius; p.remove(); return { svg: Boolean(b.querySelector('svg.fw-ic path')), typed: b.textContent.includes('‹'), radius: getComputedStyle(b).borderTopLeftRadius, want } })
    PL.step(bk.svg && !bk.typed && bk.radius === bk.want && bk.radius !== '0px', `Media library Back: chev-l glyph, no typed chevron, the bar's radius ${JSON.stringify(bk)}`)
    await PL.shot('media-back-bar')
  }
  await PL.page.click('[data-testid="media-back"]')
  await PL.page.waitForTimeout(200)
  PL.step(await PL.page.locator('[data-testid="film-suite-media"]').count() === 0 && await PL.page.locator('[data-slot="shoot"]').getAttribute('hidden') === null && await PL.page.locator('[data-slot="shoot"] [data-testid="fsh"]').count() === 1,
    'Back returns to the Shoot canvas as it was')

  // 5. Shoot single owner: side pane opened while the page owns Shoot
  await PL.page.evaluate(() => window.__setWithPane(true))
  await PL.page.waitForTimeout(400)
  PL.step(await PL.page.locator('#side [data-testid="shoot-elsewhere"]').count() === 1 && await PL.page.locator('#page [data-testid="shoot-elsewhere"]').count() === 0,
    'second Shoot mount (side pane) does not start a second workspace; it offers a take-over')
  await PL.page.click('#side [data-testid="shoot-elsewhere"] button')
  await PL.page.waitForTimeout(400)
  await PL.shot('shoot-takeover-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(300); await PL.shot('shoot-takeover-narrow'); await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(200)
  PL.step(await PL.page.locator('#page [data-testid="shoot-elsewhere"]').count() === 1 && await PL.page.locator('#side [data-testid="shoot-elsewhere"]').count() === 0, 'take-over moves Shoot to the second view; the page now shows the hand-off note')
  await PL.page.evaluate(() => window.__setWithPane(false))
  await PL.page.waitForTimeout(400)
  PL.step(await PL.page.locator('[data-testid="shoot-elsewhere"]').count() === 0, 'closing the owning pane hands Shoot back to the page')

  // 5b. Shoot canvas (step 4a): the page's own Shoot layout over the shared
  // workbench. /submit and /poll are captured by the fake backend.
  const sh_SH = '[data-slot="shoot"] '
  PL.shootLive = true; await PL.page.evaluate(() => { window.__fake.shootLive = true })
  const sh_rect = sel => PL.page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height } }, sel)
  const sh_overlap = (a, b) => Boolean(a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
  // Is the element the top-most thing at its own centre (nothing covers it)?
  const sh_uncovered = sel => PL.page.evaluate(s => { const e = document.querySelector(s); if (!e) return 'missing'; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) return 'off-screen'; const top = document.elementFromPoint(x, y); return top && (top === e || e.contains(top)) ? 'ok' : 'covered by ' + (top ? (top.className || top.tagName) : 'nothing') }, sel)
  const sh_both = async name => { await PL.shot(name + '-wide'); await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
    const nh = await PL.noHScroll(); await PL.shot(name + '-narrow'); await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250); return nh }
  const sh_stageState = () => PL.page.getAttribute(sh_SH + '[data-testid="fsh-box"]', 'data-state')
  const sh_lay = await PL.page.evaluate(() => { const sh_q = s => { const e = document.querySelector('[data-slot="shoot"] ' + s); return e && e.getBoundingClientRect() }
    const c = sh_q('[data-testid="fsh-controls"]'), st = sh_q('[data-testid="fsh-stage"]'), ta = sh_q('[data-testid="fsh-prompt-input"]'), g = sh_q('[data-testid="fsh-generate"]')
    // Shoot P1a: the model head (select, health, Runs on) sits above the prompt as in Image; Generate is in the inspector's pinned footer.
    const f = sh_q('.fsh-foot')
    // Design change w3-video / board E12 (not a weakened check): the Shot · Take · History column sits RIGHT of the viewer; Model and Mode are
    // the fixed head above the prompt, so "prompt first" = the prompt comes before every collapsible section and Generate.
    const sec = sh_q('.fsh-sec')
    return c && st && ta && g && f && { right: c.left >= st.right - 1, promptFirst: ta.top < g.top && (!sec || ta.bottom <= sec.top + 1), genNear: g.top >= f.top && g.bottom <= c.bottom && g.bottom <= innerHeight } })
  PL.step(sh_lay && sh_lay.right && sh_lay.promptFirst && sh_lay.genNear, `Shoot canvas: stage left, controls right (E12); the prompt comes before the sections and Generate sits under it ${JSON.stringify(sh_lay)}`)
  PL.step(await sh_stageState() === 'empty' && (await PL.page.textContent(sh_SH + '[data-testid="fsh-box"]')).trim() === '', 'empty stage is a quiet empty well, no instruction (p0-fix item 2)')
  // Design change w36-disabled 1 Video (not a weakened check): the disabled control is reachable and says why.
  const sh_whyEmpty = await PL.page.evaluate(() => { const g = document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]'); return { disabled: g.getAttribute('aria-disabled') === 'true', title: g.title, why: document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate-why"]').textContent } })
  PL.step(sh_whyEmpty.disabled && sh_whyEmpty.why === '' && sh_whyEmpty.title === 'Generate · No prompt' /* Changed by w39-p2-detail2 (decided: the form Compare · No prompt uses) */, `Generate is off without a prompt and explains why in its tooltip ${JSON.stringify(sh_whyEmpty)}`)
  // Lane w10-video item 1 (spec change): no Runs on select; the Model groups name where a model runs (Local / Cloud · paid) and each option its provider.
  const sh_provs = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-target"] option')].map(o => o.dataset.provider + '=' + o.closest('optgroup').label + '/' + o.title.split(' · ').pop()))
  // Lane p5-vid (VID-020, replaces the Local + Cloud · paid step): the real catalog is local only, so every option is Local.
  PL.step(sh_provs.length > 0 && sh_provs.every(p => p === 'comfyui-local=Local/Local') && !sh_provs.some(p => /flux3-managed|gmi-cloud|Cloud · paid|Nous Portal/.test(p)) && !(await PL.page.$('[data-slot="shoot"] [data-testid="fsh-provider"]')), `providers come from the real generation catalog: Local only (not "This PC"), no Cloud · paid, no Runs on select ${JSON.stringify(sh_provs)}`)
  const sh_pick = require('./video-pick.cjs')(() => PL.page, sh_SH)
  const sh_emptyNh = await sh_both('shoot-empty')
  PL.step(sh_emptyNh.scroll && sh_emptyNh.page && !sh_emptyNh.offenders.length, `560x900 Shoot empty: no horizontal scroll ${JSON.stringify(sh_emptyNh.offenders)}`)
  await sh_pick.pickTarget('minimax-h3-t2v')
  // Lane w10-video item 3 (board E12): the sections start collapsed; the catalog controls live inside Generation, so open it the artist's way.
  if (await PL.page.$(sh_SH + '[data-testid="fsh-sec-generation"].is-collapsed')) await PL.page.click(sh_SH + '[data-testid="fsh-sec-generation"] .fw-sec-h')
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-settings"] [aria-label]').length > 0, sh_SH, { timeout: 3000 }).catch(() => {})
  const sh_h3 = await PL.page.evaluate(() => ({ target: document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]').value, fields: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-settings"] [aria-label]')].map(e => e.getAttribute('aria-label') + '=' + e.value) }))
  PL.step(sh_h3.target === 'minimax-h3-t2v' && sh_h3.fields.some(f => f.startsWith('Duration (s)=5')) && sh_h3.fields.some(f => f === 'Aspect=16:9 (Widescreen)') && sh_h3.fields.some(f => f.startsWith('Seed=')), `H3 settings are the catalog's controls with its defaults ${JSON.stringify(sh_h3)}`)
  const sh_PROMPT1 = '  The diver turns to camera,\n   soft window light — "no rewrite", 35mm.  '
  await PL.page.fill(sh_SH + '[data-testid="fsh-prompt-input"]', sh_PROMPT1)
  await PL.page.evaluate(() => { window.__fake.shootHold = true })
  await PL.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')), null, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await PL.page.click(sh_SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 1, null, { timeout: 8000 }).catch(() => {})
  const sh_sub1 = await PL.page.evaluate(() => window.__fake.shootSubmits[0] || null)
  PL.step(sh_sub1 && sh_sub1.args.prompt === sh_PROMPT1.trim() && sh_sub1.args.prompt.includes('\n   soft window light — "no rewrite"'), `the prompt reaches /submit as typed (ends trimmed like classic Shoot; nothing added or rewritten) ${JSON.stringify(sh_sub1 && sh_sub1.args.prompt)}`)
  PL.step(sh_sub1 && sh_sub1.schema === 'studio.generation-request/1' && sh_sub1.provider_id === 'comfyui-local' && sh_sub1.target_id === 'minimax-h3-t2v' && sh_sub1.args.duration_seconds === 5 && sh_sub1.args.aspect_ratio === '16:9 (Widescreen)', 'the submit body is the classic versioned request (same builder)')
  await PL.page.waitForTimeout(600)
  const sh_run1 = await PL.page.evaluate(() => ({ state: document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').dataset.state, line: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-stage-line"]') || {}).textContent || '', btn: document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]').textContent }))
  PL.step(sh_run1.state === 'running' && /^(Waiting|Running) · \d+:\d\d$/.test(sh_run1.line) && sh_run1.btn.startsWith('Generate'), `stage shows the running take with elapsed time; the primary stays Generate (standard §3: the "Queue" label is banned) ${JSON.stringify(sh_run1)}`)
  await PL.page.fill(sh_SH + '[data-testid="fsh-prompt-input"]', 'Apple slow turn on linen')
  await PL.page.click(sh_SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 2, null, { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(500)
  const sh_q = await PL.page.evaluate(() => ({ state: document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').dataset.state, line: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-stage-line"]') || {}).textContent, rail: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-takes"] [data-testid="fsh-take"]')].map(t => t.dataset.state), subs: window.__fake.shootSubmits.length }))
  // The shared line supplies the waiting place, not the page's local pending list.
  PL.step(sh_q.state === 'queued' && sh_q.line === 'Waiting · 1' && sh_q.subs === 2 && sh_q.rail.includes('running'), `the second take entered the shared line while the first runs ${JSON.stringify(sh_q)}`)
  PL.step(!/\d+:\d\d/.test(sh_q.line), `the waiting receipt has no running clock ${JSON.stringify(sh_q.line)}`)
  // Every backend waiting take remains separately selectable and cancellable.
  const sh_qTile = await PL.page.evaluate(() => { const t = document.querySelector('[data-slot="shoot"] [data-testid="fsh-take"][data-state="queued"]'); const w = t && t.querySelector('.fsh-st-plus'); return t && w && { word: w.textContent, label: t.getAttribute('aria-label'), fits: w.scrollWidth <= w.clientWidth + 1 && w.getBoundingClientRect().right <= t.getBoundingClientRect().right + 1, last: t === t.parentElement.lastElementChild } })
  PL.step(sh_qTile && sh_qTile.word === 'Waiting · 1' && /waiting · 1/.test(sh_qTile.label) && sh_qTile.fits && sh_qTile.last, `the selectable waiting take shows the backend place ${JSON.stringify(sh_qTile)}`)
  // Running and waiting differ by shape and motion, not colour alone.
  const sh_glyphs = await PL.page.evaluate(() => { const S = '[data-slot="shoot"] '; const r = document.querySelector(S + '[data-testid="fsh-take"][data-state="running"]'), w = document.querySelector(S + '[data-testid="fsh-take"][data-state="queued"]')
    const still = e => [e, ...e.querySelectorAll('*')].every(n => getComputedStyle(n).animationName === 'none')
    return { run: r && { hermesSpinner: Boolean(r.querySelector('.fw-spin [data-spinner]')), progress: Boolean(r.querySelector('[data-testid="fsh-take-progress"]')), border: getComputedStyle(r).borderTopStyle },
      queued: w && { hermesSpinner: Boolean(w.querySelector('.fw-spin')), border: getComputedStyle(w).borderTopStyle, still: still(w) } } })
  PL.step(sh_glyphs.run && sh_glyphs.run.hermesSpinner && sh_glyphs.run.progress && sh_glyphs.queued && !sh_glyphs.queued.hermesSpinner && sh_glyphs.queued.still && sh_glyphs.queued.border === 'dashed' && sh_glyphs.run.border !== 'dashed', `running and queued differ by shape and motion, not colour only; running uses the Hermes spinner (tiles) ${JSON.stringify(sh_glyphs)}`)
  // Wait for the Jobs list's next fetch (it polls); the list fetched before
  // the fake ledger went live still holds the static fixture rows.
  // R2: the list is the bar's popover (no column beside Shoot any more): open it to read the rows.
  if (!(await PL.page.locator('[data-testid="film-suite-jobs"]').count())) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForFunction(() => document.querySelectorAll('[data-testid="film-suite-job"][data-module="shoot"]').length === 2, null, { timeout: 12000 }).catch(() => {})
  const sh_rowG = await PL.page.evaluate(() => { const e = document.querySelector('[data-testid="film-suite-job"][data-module="shoot"][data-state="running"] .fsp-job-dot'); return e && { glyph: e.dataset.glyph, hermesSpinner: Boolean(e.querySelector('.fw-spin [data-spinner]')) } })
  PL.step(sh_rowG && sh_rowG.glyph === 'spinner' && sh_rowG.hermesSpinner, `Jobs panel: the running Shoot row has the Hermes spinner ${JSON.stringify(sh_rowG)}`)
  const sh_consistent = await PL.page.evaluate(() => ({ jobs: [...document.querySelectorAll('[data-testid="film-suite-job"][data-module="shoot"]')].map(r => r.dataset.state), live: document.querySelector('[data-slot="shoot"] [data-testid="fsh-live"]').textContent }))
  PL.step(sh_consistent.jobs.length === 2 && sh_consistent.jobs.includes('running') && sh_consistent.jobs.includes('queued') && sh_consistent.live === '1 running · 1 waiting', `Jobs and Video both show the shared waiting take ${JSON.stringify(sh_consistent)}`)
  const sh_queuedNh = await sh_both('shoot-queued')
  PL.step(sh_queuedNh.scroll && sh_queuedNh.page && !sh_queuedNh.offenders.length, `560x900 Shoot queued: no horizontal scroll ${JSON.stringify(sh_queuedNh.offenders)}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-takes"] [data-testid="fsh-take"][data-state="running"]')
  await PL.page.waitForTimeout(300)
  await sh_both('shoot-running')
  // Lease: a second Shoot mount while work runs renders no workbench and
  // cannot take over; the running take keeps ONE poll cadence.
  await PL.page.evaluate(() => { window.__fake.shootPolls.length = 0; window.__setWithPane(true) })
  await PL.page.waitForTimeout(12000)
  const sh_lease = await PL.page.evaluate(() => { const polls = window.__fake.shootPolls.filter(p => p.id.startsWith('studio:1111')).map(p => p.at); const gaps = polls.slice(1).map((t, i) => t - polls[i])
    const btn = document.querySelector('#side [data-testid="shoot-elsewhere"] button'); return { polls: polls.length, minGap: gaps.length ? Math.min(...gaps) : null, sideWorkbench: document.querySelectorAll('#side [data-testid="fsh"], #side form').length, blocked: Boolean(btn && btn.disabled) } })
  PL.step(sh_lease.sideWorkbench === 0 && sh_lease.blocked, `second mount shows the take-over note only; take-over is refused while a clip runs ${JSON.stringify(sh_lease)}`)
  PL.step(sh_lease.polls >= 1 && sh_lease.polls <= 3 && (sh_lease.minGap === null || sh_lease.minGap >= 4000), `one poll loop: the running take is polled on one cadence while sh_both mounts are open ${JSON.stringify(sh_lease)}`)
  await PL.page.evaluate(() => window.__setWithPane(false))
  await PL.page.evaluate(() => { window.__fake.shootHold = false })
  await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 2, null, { timeout: 25000 }).catch(() => {})
  PL.step((await PL.page.evaluate(() => window.__fake.shootSubmits.length)) === 2 && (await PL.page.evaluate(() => window.__fake.shootSubmits[1].args.prompt)) === 'Apple slow turn on linen', 'the waiting take was sent once, into the shared line (no second /submit when the first ends)') // w47-p2: was "sent once the first is done (same drain loop)"; the backend line now starts it
  await PL.page.waitForFunction(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-take"], [data-slot="shoot"] [data-testid="fsh-box"]')].some(e => e.dataset.state === 'failed'), null, { timeout: 25000 }).catch(() => {})
  const sh_failTake = PL.page.locator(sh_SH + '[data-testid="fsh-takes"] [data-testid="fsh-take"][data-state="failed"]')
  if (await sh_failTake.count()) { await sh_failTake.first().click(); await PL.page.waitForTimeout(300) }
  const sh_fail = await PL.page.evaluate(() => ({ state: document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').dataset.state, reason: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-fail-reason"]') || {}).textContent || '', plain: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-fail-plain"]') || {}).textContent || '', diag: Boolean(document.querySelector('[data-slot="shoot"] [data-diagnostic] [data-testid="fsh-fail-reason"]')) }))
  PL.step(sh_fail.state === 'failed' && sh_fail.plain === 'Ran out of video memory.' && sh_fail.diag && sh_fail.reason.includes('out of VRAM at frame 61'), `a failed take says why on the stage in plain words; the raw message is kept behind Details ${JSON.stringify(sh_fail)}`)
  await PL.page.waitForTimeout(4600)
  const sh_oom = await PL.page.evaluate(() => ({ hint: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-oom-hint"]') || {}).textContent || '', conc: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-oom-concurrent"]') || {}).textContent || '' }))
  PL.step(sh_oom.hint.startsWith('What to try:') && sh_oom.conc.includes('Image “Lighthouse on the cliff at night”') && !sh_oom.conc.includes('Nous Girl'), `OOM hint names the job the Jobs list records running at the same time (not the take that had finished) ${JSON.stringify(sh_oom)}`)
  PL.step(!/Megapixels/.test(sh_oom.hint) && /Duration \(this take: 5 s, minimum 4 s\)/.test(sh_oom.hint), `OOM levers come from the catalog: Megapixels has no lower option, Duration does ${JSON.stringify(sh_oom.hint)}`)
  // Design change w3-video / board E12 (not a weakened check): Use these settings and the match line sit in the Take tab: read them there.
  const sh_tab = async id => { await PL.page.click(sh_SH + '[data-testid="fw-dock-tab-' + id + '"]'); await PL.page.waitForTimeout(200) }
  await sh_tab('take')
  const sh_failTitle = await PL.page.evaluate(() => ({ showing: document.querySelector('[data-slot="shoot"] [data-testid="fsh-showing"]').textContent, rec: /* Design change w39-face 3 (not a weakened check): the recorded line is the take name's tooltip */ (document.querySelector('[data-slot="shoot"] [data-testid="fsh-showing"]') || {}).title || '', retry: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-retry"]') || {}).textContent || '', reuse: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-reuse"]').length, match: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-matches"]').length }))
  // Shoot P1b: the shown take's name sits in the viewer bar as "Take 2" (the bar is the "showing" place now).
  PL.step(sh_failTitle.showing === 'Take 2' && sh_failTitle.rec.includes('requested 5 s') && sh_failTitle.retry === 'Retry' && sh_failTitle.reuse === 0 && sh_failTitle.match === 1, `failed take: caption names the take, says the length was requested, Retry is offered, and Use these settings is hidden because the controls already hold them ${JSON.stringify(sh_failTitle)}`)
  await sh_tab('shot')
  const sh_failedNh = await sh_both('shoot-failed')
  PL.step(sh_failedNh.scroll && sh_failedNh.page && !sh_failedNh.offenders.length, `560x900 Shoot failed: no horizontal scroll ${JSON.stringify(sh_failedNh.offenders)}`)
  await PL.page.evaluate(() => { window.__fake.noOthers = true })
  await PL.page.waitForTimeout(4600)
  const sh_oom2 = await PL.page.evaluate(() => ({ hint: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-oom-hint"]') || {}).textContent || '', conc: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-oom-concurrent"]').length }))
  PL.step(sh_oom2.hint.startsWith('What to try:') && sh_oom2.conc === 0, `without a concurrent job in the Jobs list the hint claims none ${JSON.stringify(sh_oom2)}`)
  await PL.page.evaluate(() => { window.__fake.noOthers = false })
  await PL.page.evaluate(() => { window.__clip = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__clip = t; return Promise.resolve() } } }) })
  await PL.page.click(sh_SH + '[data-testid="fsh-copy-error"]')
  await PL.page.waitForTimeout(200)
  const sh_copied = await PL.page.evaluate(() => ({ clip: window.__clip, note: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-copy-note"]') || {}).textContent }))
  PL.step(sh_copied.clip === 'ComfyUI: out of VRAM at frame 61' && sh_copied.note === 'Copied', `Copy error writes the full error and says so ${JSON.stringify(sh_copied)}`)
  await PL.page.fill(sh_SH + '[data-testid="fsh-prompt-input"]', 'a different draft')
  await PL.page.waitForTimeout(150)
  const sh_before = await PL.page.evaluate(() => window.__fake.shootSubmits.length)
  await PL.page.click(sh_SH + '[data-testid="fsh-retry"]')
  await PL.page.waitForFunction(n => window.__fake.shootSubmits.length > n, sh_before, { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(3000)
  const sh_retry = await PL.page.evaluate(n => { const s = window.__fake.shootSubmits; return { count: s.length - n, prompt: s[s.length - 1].args.prompt, same: JSON.stringify(s[s.length - 1].args) === JSON.stringify(s[n - 1].args), target: s[s.length - 1].target_id, newId: s[s.length - 1].client_request_id !== s[n - 1].client_request_id, draft: document.querySelector('[data-slot="shoot"] [data-testid="fsh-prompt-input"]').value } }, sh_before)
  PL.step(sh_retry.count === 1 && sh_retry.prompt === 'Apple slow turn on linen' && sh_retry.same && sh_retry.target === 'minimax-h3-t2v' && sh_retry.newId && sh_retry.draft === 'a different draft', `Retry sends exactly one new /submit with the recorded request (literal prompt, same args, new request id), not the draft ${JSON.stringify(sh_retry)}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-takes"] [data-testid="fsh-take"][data-state="done"]')
  await PL.page.waitForFunction(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return v && v.readyState >= 1 }, null, { timeout: 8000 }).catch(() => {})
  const sh_done = await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); const r = v && v.getBoundingClientRect(); return { state: document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').dataset.state, ready: v ? v.readyState : -1, controls: Boolean(v && v.controls), w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, heads: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-takes"] h3')].map(e => e.textContent) } })
  // Adapted in 4b-1 (design change): the native controls are replaced by the
  // app's own bar under the picture; the takes list is one list ("Takes · N").
  const sh_bar = await PL.page.evaluate(() => Boolean(document.querySelector('[data-slot="shoot"] [data-testid="fsh-bar"] [data-testid="fsh-play"]')))
  PL.step(sh_done.state === 'done' && sh_done.ready >= 1 && !sh_done.controls && sh_bar && sh_done.w > 600 && Math.abs(sh_done.w / sh_done.h - 16 / 9) < 0.05, `a finished take plays on a big 16:9 stage with controls ${JSON.stringify({ ...sh_done, bar: sh_bar })}`)
  // Design change w3-video / board E12 (not a weakened check): the strip names its takes in its accessible name (no visible heading).
  const sh_takesName = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-takes"]').getAttribute('aria-label'))
  PL.step(sh_takesName === 'Takes · 3', `the rail lists the other takes ${JSON.stringify({ heads: sh_done.heads, name: sh_takesName })}`)
  const sh_fill = await PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="shoot"] ' + s).getBoundingClientRect(); const a = q('.fsh-playarea'), b = q('[data-testid="fsh-box"]'), bar = q('[data-testid="fsh-bar"]'), cap = q('[data-testid="fsh-caption"]'), st = q('[data-testid="fsh-takes"]')
    return { areaW: Math.round(a.width), areaH: Math.round(a.height), boxW: Math.round(b.width), boxH: Math.round(b.height), centred: Math.abs((b.left + b.right) / 2 - (a.left + a.right) / 2) < 2, barBelow: bar.top >= b.bottom - 0.5, used: Math.round((st.bottom - b.top) / a.height * 100) / 100, stripUnder: st.top >= cap.bottom - 1 } })
  PL.step(sh_fill.centred && (sh_fill.boxW >= sh_fill.areaW - 2 || sh_fill.used > 0.94), `the player fills the stage (full width, or the height is used up) and is centred ${JSON.stringify(sh_fill)}`)
  PL.step(sh_fill.barBelow, `the control bar sits under the picture, never over it ${JSON.stringify(sh_fill)}`)
  const sh_layout = await PL.page.evaluate(() => ({ layout: document.querySelector('[data-slot="shoot"] [data-testid="fsh-takes"]').dataset.layout, n: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-take"]').length }))
  PL.step(sh_layout.layout === 'strip' && sh_layout.n === 3 && sh_fill.stripUnder, `with 3 takes they form a strip under the player ${JSON.stringify(sh_layout)}`)
  await PL.page.waitForFunction(() => (document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').getAttribute('poster') || '').startsWith('data:image/'), null, { timeout: 5000 }).catch(() => {})
  const sh_pv = await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return { poster: (v.getAttribute('poster') || '').startsWith('data:image/'), loop: v.loop, tc: document.querySelector('[data-slot="shoot"] [data-testid="fsh-timecode"]').textContent, stepTitle: document.querySelector('[data-slot="shoot"] [data-testid="fsh-step-fwd"]').title } })
  PL.step(sh_pv.poster && sh_pv.loop && sh_pv.tc === '00:00:00:00 / 5 s 00 f' && sh_pv.stepTitle.includes('24 fps assumed'), `before play: poster shown, loop on by default, timecode current / length (Design change w39-p2-video (not a weakened check): the transport's total is the take's LENGTH (frames as "4 s 11 f"), the position stays SMPTE: the 5.00 s clip at the assumed 24 fps is 120 frames = 5 s 00 f), the frame step says it assumes 24 fps ${JSON.stringify(sh_pv)}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-play"]')
  await PL.page.waitForTimeout(700)
  const sh_playing = await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return { paused: v.paused, pressed: document.querySelector('[data-slot="shoot"] [data-testid="fsh-play"]').getAttribute('aria-pressed'), t: v.currentTime, tc: document.querySelector('[data-slot="shoot"] [data-testid="fsh-timecode"]').textContent } })
  await PL.page.click(sh_SH + '[data-testid="fsh-play"]')
  await PL.page.waitForTimeout(200)
  const sh_paused = await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return { paused: v.paused, pressed: document.querySelector('[data-slot="shoot"] [data-testid="fsh-play"]').getAttribute('aria-pressed'), t: v.currentTime } })
  PL.step(!sh_playing.paused && sh_playing.pressed === 'true' && sh_playing.t > 0 && sh_playing.tc !== '00:00:00:00 / 5 s 00 f' && / \/ 5 s 00 f$/.test(sh_playing.tc) && sh_paused.paused && sh_paused.pressed === 'false', `Play plays and Pause pauses; the timecode moves ${JSON.stringify({ sh_playing, sh_paused })}`)
  await PL.page.evaluate(() => { document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').currentTime = 1 })
  await PL.page.waitForTimeout(250)
  await PL.page.click(sh_SH + '[data-testid="fsh-step-fwd"]'); await PL.page.waitForTimeout(200)
  const sh_f1 = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').currentTime)
  await PL.page.click(sh_SH + '[data-testid="fsh-step-back"]'); await PL.page.click(sh_SH + '[data-testid="fsh-step-back"]'); await PL.page.waitForTimeout(200)
  const sh_f2 = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').currentTime)
  PL.step(Math.abs(sh_f1 - (1 + 1 / 24)) < 0.002 && Math.abs(sh_f2 - (1 - 1 / 24)) < 0.002, `frame step moves one frame (1/24 s) either way ${JSON.stringify({ sh_f1, sh_f2 })}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-loop"]'); await PL.page.waitForTimeout(100)
  const sh_loopOff = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').loop)
  await PL.page.click(sh_SH + '[data-testid="fsh-mute"]'); await PL.page.waitForTimeout(100)
  const sh_muted = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').muted)
  await PL.page.click(sh_SH + '[data-testid="fsh-mute"]')
  PL.step(sh_loopOff === false && sh_muted === true, `Loop toggles the loop attribute; Mute mutes ${JSON.stringify({ sh_loopOff, sh_muted })}`)
  await PL.page.focus(sh_SH + '[data-testid="fsh-player"]')
  await PL.page.keyboard.press('l'); await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(150)
  const sh_k1 = await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return { loop: v.loop, t: v.currentTime } })
  await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(400)
  const sh_k2 = await PL.page.evaluate(() => !document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').paused)
  await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(150)
  const sh_k3 = await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]').paused)
  PL.step(sh_k1.loop === true && Math.abs(sh_k1.t - (sh_f2 + 1 / 24)) < 0.002 && sh_k2 && sh_k3, `keyboard on the focused player: L loops, → steps a frame, Space plays and pauses ${JSON.stringify({ sh_k1, sh_k2, sh_k3 })}`)
  await PL.page.keyboard.press('f'); await PL.page.waitForTimeout(400)
  const sh_fs = await PL.page.evaluate(() => ({ fs: document.fullscreenElement ? document.fullscreenElement.dataset.testid : null, note: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-player-note"]') || {}).textContent || '' }))
  PL.step(sh_fs.fs === 'fsh-player' || /^Fullscreen (was refused|is not available)/.test(sh_fs.note), `F asks the player element for fullscreen; a refusal is said, not swallowed ${JSON.stringify(sh_fs)}`)
  if (sh_fs.fs) { await PL.page.evaluate(() => document.exitFullscreen().catch(() => {})); await PL.page.waitForTimeout(300) }
  await PL.page.evaluate(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); v.pause(); v.currentTime = 2.5 })
  await PL.page.waitForTimeout(300)
  await PL.shot('shoot-paused-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
  const sh_nbar = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').getBoundingClientRect(), bar = document.querySelector('[data-slot="shoot"] [data-testid="fsh-bar"]').getBoundingClientRect(); return { barBelow: bar.top >= b.bottom - 0.5, inside: bar.right <= innerWidth + 1 } })
  await PL.shot('shoot-paused-narrow'); await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)
  PL.step(sh_nbar.barBelow && sh_nbar.inside, `560: the control bar stays under the picture and inside the width ${JSON.stringify(sh_nbar)}`)
  // Caption follows the selected take (recorded values, not the draft).
  await PL.page.click(sh_SH + '[data-testid="fsh-take"][data-label="Take 2"]'); await PL.page.waitForTimeout(200)
  // Design change w3-video / board E12 (not a weakened check): the recorded prompt is read in the Take tab; the draft stays in the Shot tab.
  await sh_tab('take')
  const sh_capPrompt = await PL.page.evaluate(() => (document.querySelector('[data-slot="shoot"] [data-testid="fsh-take-prompt"]') || {}).textContent || '')
  await sh_tab('shot')
  const sh_cap = await PL.page.evaluate(() => ({ showing: document.querySelector('[data-slot="shoot"] [data-testid="fsh-showing"]').textContent, prompt: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-take-prompt"]') || {}).textContent || '', current: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-take"][aria-current="true"]')].map(t => t.dataset.label), draft: document.querySelector('[data-slot="shoot"] [data-testid="fsh-prompt-input"]').value }))
  // Shoot P1b: the caption keeps only the actions; the recorded prompt of the shown take is read in the dock Take tab.
  sh_cap.prompt = sh_capPrompt
  PL.step(sh_cap.showing === 'Take 2' && sh_cap.prompt === 'Apple slow turn on linen' && JSON.stringify(sh_cap.current) === '["Take 2"]' && sh_cap.draft === 'a different draft', `the caption follows the highlighted take and shows its recorded prompt, not the draft ${JSON.stringify(sh_cap)}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await PL.page.waitForTimeout(300)
  const sh_doneNh = await sh_both('shoot-done')
  PL.step(sh_doneNh.scroll && sh_doneNh.page && !sh_doneNh.offenders.length, `560x900 Shoot sh_done: no horizontal scroll ${JSON.stringify(sh_doneNh.offenders)}`)
  await PL.page.fill(sh_SH + '[data-testid="fsh-prompt-input"]', 'something else')
  // Design change w3-video / board E12 (not a weakened check): Use these settings is a Take-tab action.
  await sh_tab('take')
  await PL.page.click(sh_SH + '[data-testid="fsh-reuse"]')
  await PL.page.waitForTimeout(300)
  const sh_reuseLeft = await PL.page.locator(sh_SH + '[data-testid="fsh-reuse"]').count(), sh_matchShown = await PL.page.locator(sh_SH + '[data-testid="fsh-matches"]').count()
  await sh_tab('shot')
  PL.step((await PL.page.inputValue(sh_SH + '[data-testid="fsh-prompt-input"]')) === sh_PROMPT1.trim(), 'Use these settings puts the take\u2019s prompt back, unchanged')
  PL.step(sh_reuseLeft === 0 && sh_matchShown === 1, 'once the controls equal the take, Use these settings is hidden (as in Image)')
  const sh_model = await PL.page.evaluate(() => { const sel = document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]'); const cs = getComputedStyle(sel); const m = document.createElement('span'); m.style.font = cs.font; m.style.position = 'absolute'; m.style.whiteSpace = 'pre'; m.textContent = sel.options[sel.selectedIndex].text; document.body.appendChild(m); const w = m.getBoundingClientRect().width; m.remove()
    const hl = document.querySelector('[data-slot="shoot"] [data-testid="fsh-health"]'); return { text: sel.options[sel.selectedIndex].text, need: Math.ceil(w), room: Math.floor(sel.clientWidth - parseFloat(cs.paddingLeft) - 22), health: hl.textContent, tone: hl.dataset.tone, title: hl.title } })
  PL.step(sh_model.need <= sh_model.room && sh_model.health === '' && sh_model.tone === 'good' && /video memory not checked/.test(sh_model.title) && /not rendered/.test(sh_model.title), `the model name fits its select; readiness says what was checked and what it does not promise ${JSON.stringify(sh_model)}`)
  await PL.page.evaluate(() => {
    const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
    window.__shContrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
      let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fg = over(parse(getComputedStyle(el).color), base); const a = lum(fg), b = lum(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 } })
  const sh_small = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh"] *')].filter(e => !e.closest('[hidden], option, select, textarea, video') && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    .filter(e => !(e.closest('button') && (e.closest('button').disabled || e.closest('button').getAttribute('aria-disabled') === 'true')))
    .map(e => ({ t: e.textContent.trim().slice(0, 24), px: parseFloat(getComputedStyle(e).fontSize), c: window.__shContrast(e) })).filter(x => x.px < __typeFloor || x.c < 4.5))
  PL.step(sh_small.length === 0, `every visible text in the Shoot module is at least 12 px and AA (4.5:1) ${JSON.stringify(sh_small.slice(0, 8))}`)
  PL.step(await PL.page.locator(sh_SH + '[data-testid="fsh-open-classic"]').count() === 0, 'no "Open classic Shoot" in the Shoot header (step 4)')
  PL.step(await PL.page.locator(sh_SH + '[data-testid="fsh-open-old"]').count() === 0 && await PL.page.locator(sh_SH + '[data-testid="fsh-old"]').count() === 0 && await PL.page.locator(sh_SH + '[data-testid="fsh"]').count() === 1, 'no "Old layout" either: the canvas is the only Shoot view (approved folders live in Media)')

  // 4+ takes: the list becomes a rail beside the player.
  await PL.page.fill(sh_SH + '[data-testid="fsh-prompt-input"]', 'Harbour crane at dusk, slow tilt up')
  await PL.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')), null, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const sh_preIssue = await PL.page.evaluate(() => ({ issue: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-issue"]') || {}).textContent || '', health: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-health"]') || {}).textContent || '', target: document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]').value }))
  await PL.page.click(sh_SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(() => document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-take"]').length >= 4, null, { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(400)
  // Design change w3-video / board E12 (not a weakened check): takes stay ONE strip under the viewer at any count (no rail beside it);
  // every take is in it (numbered tiles + the waiting "+N"), and it sits below the picture.
  const sh_rail = await PL.page.evaluate(() => { const t = document.querySelector('[data-slot="shoot"] [data-testid="fsh-takes"]'); const box = document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]').getBoundingClientRect(); const r = t.getBoundingClientRect(); const w = t.querySelector('[data-testid="fsh-take-waiting"]'); return { layout: t.dataset.layout, n: t.querySelectorAll('[data-testid="fsh-take"]').length + (w ? Number(w.dataset.count) : 0), under: r.top >= box.bottom - 1 } })
  const sh_railWhy = await PL.page.evaluate(() => ({ why: document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate-why"]').textContent, issue: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-issue"]') || {}).textContent || '', subs: window.__fake.shootSubmits.length, disabled: (e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')) })) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  PL.step(sh_rail.layout === 'strip' && sh_rail.n >= 4 && sh_rail.under, `with more than 3 takes the list stays one strip under the player (E12) ${JSON.stringify({ ...sh_rail, ...sh_railWhy, sh_preIssue })}`)
  await PL.page.click(sh_SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await PL.page.waitForTimeout(400)
  // Shoot P1a: the inspector is the Image frame's column: the Generate footer is pinned to its bottom, so free
  // space sits between the settings and the footer by design. Measured instead: footer flush with the column end.
  const sh_void = await PL.page.evaluate(() => { const col = document.querySelector('[data-slot="shoot"] [data-testid="fsh-controls"]'); const foot = col.querySelector('.fsh-foot'); const c = col.getBoundingClientRect(); return { tail: Math.round(c.bottom - foot.getBoundingClientRect().bottom) } })
  PL.step(sh_void.tail <= 1, `the left column ends with the pinned Generate footer (no empty tail under it) ${JSON.stringify(sh_void)}`)
  await PL.shot('shoot-rail-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
  const sh_railN = await PL.noHScroll()
  await PL.shot('shoot-rail-narrow')
  PL.step(sh_railN.scroll && sh_railN.page && !sh_railN.offenders.length, `560x900 Shoot with 4+ takes: no horizontal scroll ${JSON.stringify(sh_railN.offenders)}`)
  // 560 with Jobs open (R2, w1-frame): the bar's popover floats above the bar over the module and closes
  // on Esc; it never moves the module. Was: a one-line sheet with an expand bar that pushed the module up.
  await PL.page.waitForTimeout(4500)
  if (!(await PL.page.locator('[data-testid="film-suite-jobs"]').count())) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForTimeout(300)
  const sh_jp = await PL.page.evaluate(() => { const j = document.querySelector('[data-testid="film-suite-jobs"]').getBoundingClientRect(); const bar = document.querySelector('[data-testid="frame-bar"]').getBoundingClientRect(); const m = document.querySelector('[data-slot="shoot"]').getBoundingClientRect(); return { above: j.bottom <= bar.top + 1, inside: j.left >= -1 && j.right <= window.innerWidth + 1 && j.top >= 0, moduleBottom: Math.round(m.bottom), barTop: Math.round(bar.top) } })
  PL.step(sh_jp.above && sh_jp.inside && Math.abs(sh_jp.moduleBottom - sh_jp.barTop) <= 220, `560: the Jobs popover sits above the bar inside the window; the module keeps its place ${JSON.stringify(sh_jp)}`)
  await PL.shot('shoot-jobs-open-narrow')
  const sh_unc = await PL.page.evaluate(() => { const r = [...document.querySelectorAll('[data-testid="film-suite-job"]')].find(x => x.textContent.includes('Harbour at dawn (not loaded)')); if (!r) return null; r.scrollIntoView(); const st = getComputedStyle(r.querySelector('.fsp-job-status')).color; const done = [...document.querySelectorAll('[data-testid="film-suite-job"][data-state="done"]')].find(x => !x.dataset.uncollected); const dot = e => getComputedStyle(e.querySelector('.fsp-job-dot'), '::before').backgroundColor
    return { flag: r.dataset.uncollected, cls: r.classList.contains('is-uncollected'), statusColor: st, dot: dot(r), doneDot: done ? dot(done) : null } })
  PL.step(sh_unc && sh_unc.flag === 'true' && sh_unc.dot !== sh_unc.doneDot, `"Done · not loaded" has its own look, not the green done dot ${JSON.stringify(sh_unc)}`)
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)
  // The lease still owns ONE poll loop after all of the above.
  await PL.page.evaluate(() => { window.__fake.shootPolls.length = 0 })
  await PL.page.waitForTimeout(6000)
  const sh_loop = await PL.page.evaluate(() => { const by = {}; for (const p of window.__fake.shootPolls) (by[p.id] = by[p.id] || []).push(p.at); return Object.values(by).map(a => a.slice(1).map((t, i) => t - a[i])).flat() })
  PL.step(sh_loop.every(g => g >= 2000), `still one poll loop: no job is polled twice within one tick ${JSON.stringify(sh_loop)}`)
  // 6. Persistence across reload
  // R2 (w1-frame): the Jobs popover opens on request only and is never remembered open (was: a panel whose open state was stored).
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 0 && !('filmSuite.page.jobsOpen' in (await PL.page.evaluate(() => window.__storage))), 'the bar indicator closes the jobs popover; nothing about it is stored')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.install('full')
  PL.step(await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-module') === 'shoot', 'after reload the page reopens on the remembered module')
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 0, 'after reload the jobs popover is closed even though it was open before')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 1, 'the indicator opens the jobs popover')

  // 7. Narrow (tile beside chat)
  await PL.page.setViewportSize({ width: 560, height: 900 })
  await PL.page.click('[data-testid="frame-page-image"]')
  await PL.page.waitForTimeout(600)
  const narrow = await PL.noHScroll()
  PL.step(narrow.scroll && narrow.page && !narrow.offenders.length, `560x900: no horizontal scroll ${JSON.stringify(narrow)}`)
  // R2: narrow, the jobs list is the bar's popover over the page; the filmstrip and the module keep their size (was: a bottom sheet above the filmstrip).
  // The page-tab click above closed it (a click outside closes a popover): open it again.
  if (!(await PL.page.locator('[data-testid="film-suite-jobs"]').count())) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForTimeout(250)
  const sheet = await PL.page.evaluate(() => { const j = document.querySelector('[data-testid="film-suite-jobs"]'); const s = document.querySelector('[data-testid="film-suite-row"]'); const m = document.querySelector('[data-testid="film-suite-module"]'); const bar = document.querySelector('[data-testid="frame-bar"]')
    return j && { pop: j.classList.contains('is-pop'), jobsBottom: j.getBoundingClientRect().bottom, barTop: bar.getBoundingClientRect().top, stripBottom: s.getBoundingClientRect().bottom, moduleH: m.getBoundingClientRect().height, jobsW: j.getBoundingClientRect().width } })
  PL.step(sheet && sheet.pop && sheet.jobsBottom <= sheet.barTop + 1 && sheet.stripBottom <= sheet.barTop + 1 && sheet.moduleH > 350 && sheet.jobsW <= 560, `narrow: the jobs popover sits above the bar; the page row (Media drawer + module) stays above the bar ${JSON.stringify(sheet)}`)
  await PL.shot('page-jobs-narrow')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForTimeout(300)
  await PL.shot('page-image-narrow')
  const narrow2 = await PL.noHScroll()
  PL.step(narrow2.scroll && narrow2.page, '560x900 with jobs closed: no horizontal scroll')
  await PL.page.click('[data-testid="frame-page-shoot"]')
  await PL.page.waitForTimeout(400)
  const narrow3 = await PL.noHScroll()
  PL.step(narrow3.scroll && narrow3.page, `560x900 Shoot: no horizontal scroll ${JSON.stringify(narrow3.offenders)}`)
  await PL.shot('page-shoot-narrow')


  // 9. Image module (Step 2): canvas-first, free prompt first, same hook.
  const inView = sel => PL.page.evaluate(s => { const e = document.querySelector(s); if (!e) return null
    const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth }, sel)
  const S2 = '[data-slot="image"] '
  const submitsNow = () => PL.page.evaluate(() => window.__fake.submits.length)
  const modelHead = () => PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="image"] ' + s); const h = q('[data-testid="fim-health"]')
    return { line: q('[data-testid="fim-model-line"]') ? q('[data-testid="fim-model-line"]').dataset.line : null, src: q('[data-testid="fim-model"]') ? q('[data-testid="fim-model"]').dataset.source : null,
      health: h ? h.getAttribute('aria-label') || '' : null, why: h ? h.title : null, row: (q('[data-testid="fim-health-row"]') || {}).textContent || '', hstate: h ? h.dataset.state : null, /* WP3 T4: a dot, reason in its tooltip */ pressed: [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-presets"] [aria-pressed="true"]')].map(b => b.dataset.preset).join(),
      steps: (q('input[aria-label="Steps"]') || {}).value, cfg: (q('input[aria-label="CFG"]') || {}).value, sampler: (q('select[aria-label="Sampler"]') || {}).value, scheduler: (q('select[aria-label="Scheduler"]') || {}).value } })
  // Package 2 part A, fallback first: a backend before the restart has no
  // POST /models/catalog (404). The header shows the local Krea 2 defaults,
  // says the files are not checked, presets still set values and Generate
  // still submits. "Check again" reads the layer once it is there.
  await PL.page.setViewportSize({ width: 560, height: 900 })
  await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */ })
  PL.modelMode = '404'
  await PL.install('full')
  await PL.page.waitForSelector(S2 + '[data-testid="fim-model"][data-source="local"]', { timeout: 5000 }).catch(() => {})
  await PL.page.waitForFunction(() => { const h = document.querySelector('[data-slot="image"] [data-testid="fim-health"]'); return h && h.dataset.state === 'unknown' }, null, { timeout: 5000 }).catch(() => {})
  // R1 split pane: the model header lives in the Controls side sheet (canvas first).
  // w10-image item 6: Sampling (steps, CFG, sampler, scheduler) starts collapsed with its summary; this section reads and types those
  // rows, so the Controls sheet opens it the artist's way (one click on its head) and waits for the Steps row.
  const openSampling = async () => { if (await PL.page.$(S2 + '[data-blk="sampling"].is-collapsed')) { await PL.page.click(S2 + '[data-blk="sampling"] .fw-sec-h'); await PL.page.waitForSelector(S2 + 'input[aria-label="Steps"]', { timeout: 3000 }).catch(() => {}) } }
  const ctlSheet = async open => { const on = await PL.page.evaluate(() => document.querySelector('[data-slot="image"] [data-testid="fim"]').dataset.sheet === 'controls'); if (on !== open) { await PL.page.click(S2 + (open ? '[data-testid="fw-sheet-btn-controls"]' : '[data-testid="fw-sheet-insp-close"]')); await PL.page.waitForTimeout(150) } if (open) await openSampling() }
  await ctlSheet(true)
  const fb0 = await modelHead()
  PL.step(fb0.src === 'local' && fb0.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && fb0.hstate === 'unknown' && /^Not checked/.test(fb0.health) && /no model list/.test(fb0.why) && !/restart/i.test(fb0.why),
    `404 (older backend): the header shows the local Krea 2 defaults and says the files are not checked ${JSON.stringify(fb0)}`)
  await PL.page.click(S2 + '[data-testid="fim-family"]')
  const fbFam = await PL.page.evaluate(() => ({ opts: document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]').length, note: (document.querySelector('[data-slot="image"] [data-testid="fim-family-fallback"]') || {}).textContent || '' }))
  // WP3 T6: the fallback names the one family; the why is a tooltip, not a restart sentence.
  PL.step(fbFam.opts === 0 && fbFam.note === 'Krea 2', `404: the family picker says only Krea 2 for now, no invented list ${JSON.stringify(fbFam)}`)
  await PL.page.click(S2 + '[data-testid="fim-family"]')
  await PL.page.click(S2 + '[data-preset="raw"]')
  const fbRaw = await modelHead()
  PL.step(fbRaw.pressed === 'raw' && fbRaw.line === 'Krea 2 · Raw · krea2_raw_int8_convrot' && fbRaw.steps === '40' && fbRaw.cfg === '3.5', `404: the Raw preset still sets the local Raw values (40 steps, CFG 3.5) ${JSON.stringify(fbRaw)}`)
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', 'fallback check')
  await PL.page.click(S2 + '[data-testid="fim-generate"]')
  await PL.page.waitForFunction(() => window.__fake.submits.length === 1, null, { timeout: 4000 }).catch(() => {})
  const fbSub = await PL.page.evaluate(() => window.__fake.submits[0])
  PL.step(fbSub && fbSub.render_spec.profile === 'raw' && fbSub.render_spec.steps === 40 && fbSub.render_spec.cfg === 3.5, '404: Generate still submits with the preset values (today’s controls keep working)')
  await PL.page.waitForSelector(S2 + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
  await PL.page.evaluate(() => { window.__fake.modelMode = 'unchecked' })
  await PL.page.click(S2 + '[data-testid="fim-health-recheck"]')
  await PL.page.waitForSelector(S2 + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 5000 }).catch(() => {})
  const fbUn = await modelHead()
  PL.step(fbUn.src === 'catalog' && fbUn.hstate === 'missing' && fbUn.health === 'Missing file: krea2_raw_int8_convrot.safetensors' && fbUn.row === fbUn.health && fbUn.line === 'Krea 2 · Raw · krea2_raw_int8_convrot',
    `Check again reads the model layer once it is there; Raw names its missing model file ${JSON.stringify(fbUn)}`)
  await PL.page.click(S2 + '[data-preset="turbo"]')
  const fbTu = await modelHead()
  PL.step(fbTu.hstate === 'unchecked' && /^Not checked/.test(fbTu.health) && /image engine/.test(fbTu.why) && fbTu.row === '' && fbTu.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot',
    `with the image engine off, Turbo (files present) says "Not checked", never "missing" for nodes ${JSON.stringify(fbTu)}`)
  PL.step(await PL.page.evaluate(() => window.__fake.modelCalls.every(b => JSON.stringify(b) === '{}')), 'every /models/catalog request has the strict request shape ({})')
  await ctlSheet(false)
  PL.modelMode = 'ready'
  await PL.page.setViewportSize({ width: 560, height: 900 })
  await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  await PL.install('full')
  await PL.page.waitForSelector(S2 + '[data-testid="fim"]')
  PL.step(await PL.page.locator('[data-slot="image"] [data-image-workbench="true"]').count() === 1 && await PL.page.locator('[data-slot="image"] .iwb-body').count() === 0, 'Image module is the canvas-first page layout, not the side-pane layout')
  // WP4: a fresh project starts in seed mode Random; this section's restore and vary steps expect the seed to stay 42, so pick Fixed.
  // A fresh project also opens on a drawn seed, so set 42 explicitly.
  await ctlSheet(true); await PL.page.click(S2 + '[data-testid="fw-seed-mode"]'); await PL.page.click('[data-testid="fw-seed-menu"] [data-mode="fixed"]'); await PL.page.fill(S2 + 'input[aria-label="Seed"]', '42'); await PL.page.waitForTimeout(60); await ctlSheet(false)
  PL.step(await PL.page.evaluate(() => JSON.stringify(Object.values(window.__storage['filmSuite.image.seed'] || {})[0] || {})) === '{"seed":42,"mode":"fixed"}', 'WP4: the base Image section runs with seed mode Fixed on seed 42')
  PL.step(await inView(S2 + '[data-testid="fim-generate"]'), '560x900: Generate is fully inside the viewport')
  PL.step(await inView(S2 + 'textarea[aria-label="Prompt"]'), '560x900: the free prompt is visible without scrolling')
  const n560 = await PL.noHScroll()
  PL.step(n560.scroll && n560.page && !n560.offenders.length, `560x900 image module: no horizontal scroll ${JSON.stringify(n560.offenders)}`)
  // R2 board (496 tile): the narrow bar shows the project as its icon; the full name is its label and tooltip (was: the header text not truncated).
  const head560 = await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="film-suite-project"]'); return { compact: b.classList.contains('is-compact'), label: b.getAttribute('aria-label'), title: b.title } })
  PL.step(head560.compact && /^Project: Loose work · Change project$/.test(head560.label) && head560.title === head560.label, `560: the bar's project switcher is its icon and names the project in full in its label and tooltip ${JSON.stringify(head560)}`)
  // Package 2 part A: the model header (family · preset · model file), health,
  // family picker over every family of POST /models/catalog, preset chips and
  // the model-file list. The stub is the real catalog projection (see above).
  await PL.page.waitForSelector(S2 + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 5000 }).catch(() => {})
  await ctlSheet(true)
  const mh0 = await modelHead()
  PL.step(mh0.src === 'catalog' && mh0.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && mh0.hstate === 'ready' && mh0.health === '' && mh0.row === '' && mh0.pressed === 'turbo', /* WP3 T4: ready = no dot, no text */
    `the model header reads family · preset · model file and a ready preset shows no health dot or text ${JSON.stringify(mh0)}`)
  const mhLook = await PL.page.evaluate(() => { const root = document.querySelector('[data-slot="image"] [data-testid="fim-model"]'); const small = []; let n = 0
    for (const e of root.querySelectorAll('*')) { if (!e.getClientRects().length || ![...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) continue; n += 1; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < __typeFloor) small.push(e.textContent.slice(0, 20) + ' ' + fs) }
    const hits = [...root.querySelectorAll('button')].filter(b => b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0, 16), h: Math.round(r.height), w: Math.round(r.width) } }).filter(r => r.h < 24 || r.w < 24)
    const body = document.querySelector('[data-slot="image"] [data-testid="image-workbench-body"]'); const ctl = body.getBoundingClientRect(); const top = root.getBoundingClientRect()
    return { n, small, hits, top: Math.round(top.top - ctl.top), firstChild: body.firstElementChild === root } })
  // WP6 M1: one row (model button, dot, preset chips, files icon): fewer text nodes than the old four rows.
  PL.step(mhLook.n >= 3 && !mhLook.small.length && !mhLook.hits.length && mhLook.firstChild, `the model header is the first thing in the controls; every text >= 12 px and every button >= 24 px ${JSON.stringify(mhLook)}`)
  PL.step(await inView(S2 + '[data-testid="fim-generate"]') && await inView(S2 + 'textarea[aria-label="Prompt"]'), '560x900 with the model header: prompt and Generate stay in view')
  await PL.shot('image-model-header-narrow')
  // Family picker: every fixture family, enabled iff a registered Image variant is runnable and healthy.
  await PL.page.click(S2 + '[data-testid="fim-family"]')
  // WP6 M3: runnable families one line each; the rest fold under "Not available (n)" (opened here to read them).
  const famsShut = await PL.page.evaluate(() => ({ opts: [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]')].map(b => b.dataset.family), more: (document.querySelector('[data-slot="image"] [data-testid="fim-model-unavailable"]') || {}).textContent || '', expanded: (document.querySelector('[data-slot="image"] [data-testid="fim-model-unavailable"]') || { getAttribute: () => null }).getAttribute('aria-expanded') }))
  // Runnable = the same rule as expectedPicker below (registered target, healthy, runnable descriptor).
  const runnableIds = PL.modelCatalogs.ready.families.filter(f => f.kind === 'image' && f.variants.some(v => v.suite_targets.length > 0 && v.health.selectable !== false && (!v.workflow || (v.workflow.availability === 'runnable' && (v.workflow.capabilities.create || v.workflow.capabilities.edit))))).map(f => f.id)
  PL.step(JSON.stringify(famsShut.opts) === JSON.stringify(runnableIds) && runnableIds.includes('krea2') && famsShut.more === `Not available (${PL.modelCatalogs.ready.families.length - runnableIds.length})` && famsShut.expanded === 'false', `the popover lists only runnable families; the rest are collapsed under Not installed ${JSON.stringify({ famsShut, runnableIds })}`)
  await PL.page.click(S2 + '[data-testid="fim-model-unavailable"]')
  const fams = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]')].map(b => ({ id: b.dataset.family, disabled: b.disabled, text: b.textContent, title: b.title })))
  const catIds = PL.modelCatalogs.ready.families.map(f => f.id)
  PL.step(catIds.length >= 6 && JSON.stringify([...fams.map(f => f.id)].sort()) === JSON.stringify([...catIds].sort()), `the family picker lists every family of the model layer (${catIds.length}) ${JSON.stringify(fams.map(f => f.id))}`)
  const expectedPicker = PL.modelCatalogs.ready.families.map(f => {
    const eligible = f.kind === 'image' && f.variants.some(v => {
      const descriptorReady = !v.workflow || (v.workflow.availability === 'runnable' &&
        (v.workflow.capabilities.create || v.workflow.capabilities.edit))
      return v.suite_targets.length > 0 && v.health.selectable !== false && descriptorReady
    })
    return { id: f.id, disabled: !eligible }
  })
  const byId = Object.fromEntries(fams.map(f => [f.id, f]))
  PL.step(expectedPicker.every(e => byId[e.id] && byId[e.id].disabled === e.disabled),
    `family pickability matches every catalog variant's registered target, descriptor capability and health ${JSON.stringify(fams.map(f => f.id + ':' + (f.disabled ? 'off' : 'on')))}`)
  // WP6 M3: the why is the tooltip only; rows hold just the name (no report prose, no file names).
  // img-models (replaces "every disabled tooltip says 'cannot be picked yet'"): proven targets are pickable with no
  // reason text in the row or tooltip; every unproven / missing-files / video family is disabled with its catalog
  // reason in the tooltip only; no row text names files or reasons.
  const reasonOf = id => { const f = PL.modelCatalogs.ready.families.find(x => x.id === id); const v = f && f.variants.find(x => x.evidence && x.evidence.availability === 'unavailable'); return f && f.kind === 'video' ? 'Video model: made on the Video page' : v ? v.evidence.reason : null }
  const provenIds = PL.modelCatalogs.ready.families.filter(f => f.kind === 'image' && f.variants.some(v => v.suite_targets.length && v.evidence && v.evidence.availability === 'runnable')).map(f => f.id)
  PL.step(fams.some(f => f.disabled) && byId.minimax_h3.disabled && byId.minimax_h3.title.includes('Video model: made on the Video page') &&
    fams.filter(f => !f.disabled).every(f => provenIds.includes(f.id) && !/cannot be picked|Not proven|Fails in|Coming next/.test(f.title)) &&
    fams.filter(f => f.disabled).every(f => f.title.includes('cannot be picked: ') && (!reasonOf(f.id) || f.title.includes(reasonOf(f.id)))) &&
    fams.every(f => !/safetensors|Coming next|Missing|Not proven|Fails in|cannot be picked/.test(f.text)),
    `proven families are pickable without a reason; every other family says why in its tooltip only; no row text names files or reasons ${JSON.stringify(fams.map(f => f.id + ': ' + f.text + ' | ' + (f.disabled ? f.title : 'on')))}`)
  PL.step(/krea2_raw_int8_convrot\.safetensors/.test(byId.krea2.title) && /anima-lllite-inpainting-v2\.safetensors/.test(byId.anima.title) && await PL.page.locator(S2 + '[data-testid="fim-model-copy-files"]').count() === 1,
    `missing files are named per family only in tooltips, with Copy file list ${JSON.stringify(fams.map(f => f.id + ': ' + f.title))}`)
  await PL.page.click(S2 + '[data-testid="fim-family"]')
  // Preset chips set the catalog preset values exactly; the file follows the preset.
  await PL.page.fill(S2 + 'input[aria-label="Steps"]', '13'); await PL.page.locator(S2 + 'input[aria-label="Steps"]').blur()
  await PL.page.click(S2 + '[data-preset="raw"]')
  const mhRaw = await modelHead()
  PL.step(mhRaw.pressed === 'raw' && mhRaw.steps === '52' && mhRaw.cfg === '3.5' && mhRaw.line === 'Krea 2 · Raw · krea2_raw_int8_convrot' && mhRaw.health === 'Missing file: krea2_raw_int8_convrot.safetensors' && mhRaw.row === mhRaw.health && mhRaw.hstate === 'missing',
    `the Raw preset chip sets the catalog Raw values (52 steps, CFG 3.5), shows the Raw model file and names it missing ${JSON.stringify(mhRaw)}`)
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', 'preset check')
  // Design change w36-disabled 1 Image (not a weakened check): disabled Generate remains focusable and names action + reason.
  const rawGen = await PL.page.evaluate(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); return { disabled: g.getAttribute('aria-disabled') === 'true', why: document.querySelector('[data-slot="image"] [data-testid="fim-generate-why"]').textContent, title: g.title } })
  PL.step(/* w39-p2-tester2: the reason shows once (model row), the line above Generate stays empty */ rawGen.disabled && rawGen.why === '' && rawGen.title === 'Generate · Missing file: krea2_raw_int8_convrot.safetensors', `with a required file missing (health: not selectable) Generate is off and says which file ${JSON.stringify(rawGen)}`)
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', '')
  await PL.page.fill(S2 + 'input[aria-label="CFG"]', '2.2'); await PL.page.locator(S2 + 'input[aria-label="CFG"]').blur()
  await PL.page.click(S2 + '[data-preset="turbo"]')
  const mhTurbo = await modelHead()
  PL.step(mhTurbo.pressed === 'turbo' && mhTurbo.steps === '8' && mhTurbo.cfg === '1' && mhTurbo.sampler === 'euler' && mhTurbo.scheduler === 'simple' && mhTurbo.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && mhTurbo.hstate === 'ready' && mhTurbo.health === '', /* WP3 T4 */
    `the Turbo preset chip sets the catalog Turbo values exactly (8 steps, CFG 1, euler / simple), over hand edits ${JSON.stringify(mhTurbo)}`)
  const presetLook = await PL.page.evaluate(() => { const [a, b] = ['turbo', 'raw'].map(id => getComputedStyle(document.querySelector(`[data-slot="image"] [data-preset="${id}"]`))); return { bg: a.backgroundColor !== b.backgroundColor, shadow: a.boxShadow !== b.boxShadow && a.boxShadow !== 'none', color: a.color !== b.color, sameBorder: a.borderColor === b.borderColor, sameWeight: a.fontWeight === b.fontWeight } })
  PL.step(presetLook.bg && presetLook.shadow && presetLook.color && presetLook.sameBorder && presetLook.sameWeight, `the selected preset = Hermes SegmentedControl active: background, shadow and text colour differ, border colour and weight do not (C5, wave 12 rule A) ${JSON.stringify(presetLook)}`)
  // Model file: an informational list of the preset's files, present / missing.
  await PL.page.click(S2 + '[data-testid="fim-model-file-toggle"]')
  const filesT = await PL.page.evaluate(() => ({ files: [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-model-file"]')].map(f => f.dataset.file + '=' + f.dataset.present), note: (document.querySelector('[data-slot="image"] [data-testid="fim-model-file-note"]') || {}).textContent || '', inputs: document.querySelectorAll('[data-slot="image"] [data-testid="fim-model-files"] input, [data-slot="image"] [data-testid="fim-model-files"] select, [data-slot="image"] [data-testid="fim-model-files"] button').length }))
  PL.step(JSON.stringify(filesT.files) === '["krea2_turbo_int8_convrot.safetensors=true","qwen3vl_4b_fp8_scaled.safetensors=true","qwen_image_vae.safetensors=true"]' && filesT.inputs === 0 && filesT.note === '', /* WP3 T6: no restart note under the file list */
    `Model file lists the Turbo files as present; no dead control; a backend without render spec v2 says honestly why there is no choice (R2 replaced the old "next update" note) ${JSON.stringify(filesT)}`)
  await PL.page.click(S2 + '[data-preset="raw"]')
  const filesR = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-model-file"]')].map(f => f.dataset.file + '=' + f.dataset.present + ':' + f.querySelector('.fim-model-fstate').textContent))
  PL.step(filesR[0] === 'krea2_raw_int8_convrot.safetensors=false:Missing' && filesR.slice(1).every(f => f.endsWith('=true:Present')), `with Raw the list marks the Raw model file Missing (word + glyph) ${JSON.stringify(filesR)}`)
  await PL.page.click(S2 + '[data-preset="turbo"]')
  await PL.page.click(S2 + '[data-testid="fim-model-file-toggle"]')
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-model-files"]').count() === 0 && await inView(S2 + '[data-testid="fim-generate"]'), 'the Model file list folds away again; Generate in view')
  await ctlSheet(false)
  // Design change (masterplan package 2 part B): Templates (project test tiles)
  // and the Recent prompts list are gone from Image; old prompts come back
  // through pictures (filmstrip / Media "Use these settings", asserted below).
  PL.step(await PL.page.locator(S2 + '[data-blk="templates"]').count() === 0 && await PL.page.locator(S2 + 'button.iwb-tile:not([data-axis="lora"])').count() === 0 && await PL.page.locator(S2 + '[data-testid="fim-recent"]').count() === 0 && !/Templates|Recent prompts/.test(await PL.page.textContent(S2 + '[data-testid="fim-controls"]')),
    'Image has no Templates section and no Recent prompts list (package 2: removed)')
  const genBox = await PL.page.locator(S2 + '[data-testid="fim-generate"]').textContent()
  PL.step(genBox.replace(/\s+/g, ' ').trim() === 'Generate' && await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="fim-generate"]'); return !b.querySelector('svg') && !b.querySelector('.fw-kbd') && getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)' }), `B7/D5 Generate is a plain primary label, no sparkle, no key chip: "${genBox}"`)
  PL.step(await PL.page.getAttribute(S2 + '[data-testid="fim-generate"]', 'aria-disabled') === 'true', 'Generate waits for a prompt')
  // Split-pane layout (replaces the old "short band" polish): the
  // empty stage is a real picture area, the prompt and Generate stay in view below it.
  const empty560 = await PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="image"] ' + s).getBoundingClientRect()
    return { promptTop: Math.round(q('textarea[aria-label="Prompt"]').top), genBottom: Math.round(q('[data-testid="fim-generate"]').bottom), stageH: Math.round(q('[data-testid="fim-stage"]').height), vh: window.innerHeight } })
  PL.step(empty560.stageH >= 0.45 * empty560.vh && empty560.genBottom <= empty560.vh && empty560.promptTop < empty560.genBottom, `560 empty state: the picture area is real (${empty560.stageH}px >= 45% of ${empty560.vh}), prompt (${empty560.promptTop}px) and Generate (bottom ${empty560.genBottom}px) in view`)
  // Generate sits right under the prompt, and says why it is off.
  const genNear = await PL.page.evaluate(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]').getBoundingClientRect(); const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]').getBoundingClientRect(); return Math.round(g.top - ta.bottom) })
  const why = await PL.page.evaluate(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); const d = g.getAttribute('aria-describedby'); return { title: g.title, described: d ? document.getElementById(d).textContent : '' } })
  PL.step(genNear >= 0 && genNear <= 24, `Generate sits directly under the prompt (${genNear}px gap)`)
  // Design change w36-disabled 1 Image (not a weakened check): the tooltip explains the disabled action, without visible prose.
  PL.step(why.title === 'Generate · No prompt' /* Changed by w39-p2-detail2 (decided: the form Compare · No prompt uses) */ && why.described === '', `disabled Generate explains the empty prompt in its tooltip (${JSON.stringify(why)})`)
  const genLook = await PL.page.evaluate(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); const cs = getComputedStyle(g); return { bg: cs.backgroundColor, color: cs.color, opacity: cs.opacity } })
  // w33-design (DESIGN.md Shared components 12, approved Q7 A: the disabled primary Generate switches from opacity 1 to 40 % in place).
  PL.step(genLook.opacity === '0.4', `disabled Generate is 40 % in place like every disabled control (DESIGN.md point 12): ${JSON.stringify(genLook)}`)
  const hints = await PL.page.evaluate(() => (document.querySelector('[data-slot="image"]').innerText.match(/type a prompt/gi) || []).length)
  // WP2/T2: retargeted. "Type a prompt first" was removed as slop; the placeholder and the disabled button say it, so no text repeats it.
  PL.step(hints === 0, `the "type a prompt" hint is not repeated as text (${hints})`)
  // Design change w36-disabled 1 Image (not a weakened check): off Compare is aria-disabled, focusable, its own tooltip names action + reason.
  const varyTab = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="image"] [data-view="vary"]'); const d = b.getAttribute('aria-describedby'); return { disabled: b.getAttribute('aria-disabled') === 'true' && !b.disabled, title: b.title, described: d ? document.getElementById(d).textContent : '', hasDesc: b.hasAttribute('aria-describedby') } })
  // w10-image item 7 (no hidden 1-px prose box): the reason is the toggle's own tooltip, exactly, and no aria-describedby box exists.
  PL.step(varyTab.disabled && varyTab.title === 'Compare · No prompt' && varyTab.described === '' && !varyTab.hasDesc, `"Vary one setting" is off without a prompt and says why in its tooltip ${JSON.stringify(varyTab)}`)
  await PL.shot('image-default-narrow')
  // Free prompt only: exactly the typed words go to the ordinary submit route.
  const typedPrompt = 'a red kite over grey dunes, overcast, 35mm'
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', typedPrompt)
  // WP3 P1: a character count, not words; quiet and only when there is text.
  PL.step((await PL.page.textContent(S2 + '[data-testid="prompt-count"]')) === '42 characters', 'the prompt counter follows the typed prompt (42 characters)')
  const genOn = await PL.page.evaluate(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); const cs = getComputedStyle(g); const acc = getComputedStyle(document.querySelector('[data-slot="image"] [data-testid="fim"]')).getPropertyValue('--fw-accent').trim()
    const probe = document.createElement('i'); probe.style.color = acc; document.body.appendChild(probe); const accRgb = getComputedStyle(probe).color; probe.remove(); return { bg: cs.backgroundColor, accRgb, disabled: g.disabled, why: document.querySelector('[data-slot="image"] [data-testid="fim-generate-why"]').textContent } })
  PL.step(!genOn.disabled && genOn.bg === genOn.accRgb && genOn.why === '', `with a prompt Generate is the accent-filled primary action and the reason clears (${genOn.bg})`)
  PL.step(await PL.page.getAttribute(S2 + '[data-view="vary"]', 'aria-disabled') === null && !(await PL.page.locator(S2 + '[data-view="vary"]').isDisabled()), 'with a prompt "Vary one setting" is available')
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-controls"] .fim-foot').count() === 0 && !(await PL.page.textContent(S2 + '[data-testid="fim-controls"] .fw-insp-f-row')).includes('steps'), 'no settings echo beside Generate (no footer summary)')
  await PL.page.click(S2 + '[data-testid="fim-generate"]')
  await PL.page.waitForFunction(() => window.__fake.submits.length === 1, null, { timeout: 4000 }).catch(() => {})
  const sub1 = await PL.page.evaluate(() => window.__fake.submits[0])
  PL.step(sub1 && sub1.prompt === typedPrompt && sub1.kind === 'image_producer_submit' && /^imgop_/.test(sub1.operation_id) && !sub1.context_id, 'free prompt only: the typed text is submitted as is, no template, through the existing submit route')
  PL.step(sub1 && sub1.render_spec.profile === 'turbo' && sub1.render_spec.steps === 8 && sub1.render_spec.cfg === 1 && sub1.render_spec.loras.length === 0, 'Turbo defaults reach submit (8 steps, cfg 1, no LoRA)')
  await PL.page.waitForSelector(S2 + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
  PL.step(await PL.page.locator(S2 + '[data-testid="image-result"] img').count() === 1, 'the finished picture fills the stage')
  const stageBox = await PL.page.evaluate(() => { const r = document.querySelector('[data-slot="image"] .fim-rbox').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } })
  PL.step(Math.abs(stageBox.w - stageBox.h) <= 1 && stageBox.w >= 300, `the stage is square and large at 560 (${stageBox.w}×${stageBox.h})`)
  PL.step(await inView(S2 + '[data-testid="fim-generate"]'), '560x900 with a result: Generate still inside the viewport')
  const sum = await PL.page.textContent(S2 + '[data-testid="fim-caption"] .fim-sum')
  // Polish item 1: the result line describes the RESULT and does not echo
  // the controls; the full recorded spec lives in Details.
  // WP2/T3: retargeted. The caption no longer says "Ready · matches the controls"; it is silent while the controls hold the result.
  PL.step(!/matches the controls|settings not recorded|Ready/.test(sum) && !sum.includes('8 steps') && !sum.includes('seed 42') && await PL.page.locator(S2 + '[data-testid="fim-details"]').count() === 0, `one result line, no state word, no echo of the controls: "${sum}"`)
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-restore"]').count() === 0 && await PL.page.locator(S2 + '[data-testid="fim-caption-restore"]').count() === 0 && !/Settings differ/.test(sum), 'Use these settings is not offered while the controls already hold this result (no dead or faded button)')
  // w15-img item 3 (IMG-117) replaces the compact layout: under the stage every section is a collapsed header with its
  // value; an open section is open in the inspector sheet, so the step reads it there (as strict: no summary when open).
  await ctlSheet(true)
  const samplingSumOpen = await PL.page.locator(S2 + '[data-blk="sampling"] .fw-sec-sum').count()
  const samplingIsOpen = await PL.page.locator(S2 + '[data-blk="sampling"] > .fw-sec-b').count()
  await ctlSheet(false)
  PL.step(samplingIsOpen === 1 && samplingSumOpen === 0, 'the open Sampling section shows no summary (its fields already say it)')
  // B2 / R2 (w1-frame): work without a project is "Loose work" (was "No project"); the narrow bar shows the project as its icon.
  const scopeTwice = await PL.page.evaluate(() => { const t = document.querySelector('[data-testid="film-suite-page"]').innerText; return { none: (t.match(/No project/gi) || []).length, loose: (t.match(/Loose work/gi) || []).length } })
  PL.step(scopeTwice.none === 0 && scopeTwice.loose <= 1, `"Loose work" is said at most once on the page, "No project" never ${JSON.stringify(scopeTwice)}`)
  // Was: a read-only Details popover. R1: the picture's settings live in the dock's Info tab. w4-image (G1): Info is the
  // top of the inspector's History tab (split: the History side sheet).
  await PL.page.click(S2 + '[data-testid="fw-sheet-btn-history"]'); await PL.page.waitForTimeout(150)
  const det = await PL.page.textContent(S2 + '[data-testid="fw-info"]')
  PL.step(det.includes('Krea 2 Turbo') && det.includes(typedPrompt) && await PL.page.locator(S2 + '[data-testid="fw-info"] input, [data-testid="fw-info"] select').count() === 0 && await inView(S2 + '[data-testid="fw-info"]'), 'Info (History side sheet at 560) is read-only and shows model and prompt')
  await PL.page.click(S2 + '[data-testid="fw-sheet-insp-close"]'); await PL.page.waitForTimeout(150)
  // Keep toggle
  PL.step((await PL.page.textContent(S2 + '[data-testid="fim-keep"]')).trim() === '☆ Keep', 'Keep toggle reads "☆ Keep" before keeping')
  await PL.page.click(S2 + '[data-testid="fim-keep"]')
  await PL.page.waitForSelector(S2 + '[data-testid="fim-keep"].is-kept', { timeout: 4000 }).catch(() => {})
  const keepCall = await PL.page.evaluate(() => window.__fake.keeps[0])
  const keptText = (await PL.page.textContent(S2 + '[data-testid="fim-keep"]')).trim()
  PL.step(keptText === '★ Kept' && /* WP3 T11: one mark, not ★ and ✓ */ keepCall && typedPrompt.startsWith(keepCall.name) && keepCall.name.length > 0,
    `Keep goes through the keep route and turns into "★ Kept" (${keepCall && keepCall.name})`)
  PL.step(await PL.page.locator(S2 + '.fim-rbox .fim-star').count() === 1, 'the kept result carries the ★ badge on the stage')
  await PL.shot('image-kept-narrow')
  // Second run with other words (was: through a template; templates are gone).
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', 'a pier at dusk')
  await PL.page.click(S2 + '[data-testid="fim-generate"]')
  await PL.page.waitForFunction(() => window.__fake.submits.length === 2, null, { timeout: 4000 }).catch(() => {})
  const sub2 = await PL.page.evaluate(() => window.__fake.submits[1])
  PL.step(sub2 && sub2.prompt === 'a pier at dusk', 'the typed words are submitted exactly as typed (no template text added)')
  await PL.page.waitForSelector(S2 + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', 'on a pier')
  // Sampling: '.' decimals, no overlap with the tiles.
  await ctlSheet(true)
  await PL.page.fill(S2 + 'input[aria-label="CFG"]', '1,3')
  await PL.page.locator(S2 + 'input[aria-label="CFG"]').blur()
  await PL.page.click(S2 + '[data-blk="sampling"] .fw-sec-h')
  const collapsedSum = await PL.page.textContent(S2 + '[data-blk="sampling"] .fw-sec-sum')
  await PL.page.click(S2 + '[data-blk="sampling"] .fw-sec-h')
  PL.step(await PL.page.inputValue(S2 + 'input[aria-label="CFG"]') === '1.3' && collapsedSum.includes('CFG 1.3'), `a typed comma becomes 1.3 everywhere (always "."): field and collapsed summary "${collapsedSum}"`)
  await PL.page.fill(S2 + 'input[aria-label="CFG"]', '1')
  await PL.page.locator(S2 + 'input[aria-label="CFG"]').blur()
  const overlap = await PL.page.evaluate(() => { const blocks = [...document.querySelectorAll('[data-slot="image"] .fim-model, [data-slot="image"] .fw-sec')].map(b => b.getBoundingClientRect())
    for (let i = 1; i < blocks.length; i += 1) if (blocks[i].top < blocks[i - 1].bottom - 1) return true; return false })
  PL.step(!overlap, '560x900: model header, prompt, sampling and LoRA blocks never overlap')
  const moreCue = await PL.page.evaluate(() => { const s = document.querySelector('[data-slot="image"] [data-testid="image-workbench-body"]'); return { scrolls: s.scrollHeight > s.clientHeight + 8, cue: !document.querySelector('[data-slot="image"] [data-testid="fim-more"]').classList.contains('is-gone') } })
  PL.step(!moreCue.scrolls || moreCue.cue, `a long controls panel shows the "more settings" cue ${JSON.stringify(moreCue)}`)
  PL.step((await PL.page.textContent(S2 + '[data-testid="fim-more"]')) === '', 'the more-settings cue is a shadow only: no text over the controls')
  PL.step(await inView(S2 + '[data-testid="fim-generate"]'), '560x900 after a result: Generate still in view')
  await ctlSheet(false)
  PL.step(await inView(S2 + '[data-testid="fim-generate"]') && await inView(S2 + 'textarea[aria-label="Prompt"]') && await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-rail"]'); return Boolean(r) && r.getBoundingClientRect().width === 0 }, S2), '560x900 sheet closed: prompt and Generate in view without scrolling; Generate has no tool rail (Edit only)')
  // w2-shell: the column grid scrolls (down) instead of clipping; at 560 it is the drawer, opened for the measure.
  await PL.page.click(MC.SHOW_COL).catch(() => {}); await PL.page.waitForTimeout(200)
  const stripAff = await PL.page.evaluate(() => { const r = document.querySelector('[data-testid="media-col-grid"]'); return r ? getComputedStyle(r).overflowY : null })
  await PL.page.click('[data-testid="media-col-close"]').catch(() => {}); await PL.page.waitForTimeout(200)
  PL.step(stripAff === 'auto', 'the Media column grid scrolls instead of clipping')

  // Vary one setting on the canvas, wide.
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.waitForTimeout(300)
  await PL.page.click(S2 + '[data-view="vary"]')
  await PL.page.selectOption(S2 + '[aria-label="Setting to vary"]', 'cfg')
  const chips = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-chips"] [data-vary-value]')].map(b => ({ v: b.dataset.varyValue, cur: Boolean(b.querySelector('.iwb-current')) })))
  PL.step(JSON.stringify(chips.map(c => c.v)) === '["1","1.3","1.6"]', `Turbo CFG sweep defaults to 1 / 1.3 / 1.6 (${JSON.stringify(chips.map(c => c.v))})`)
  PL.step(chips.length && chips[0].cur && chips.filter(c => c.cur).length === 1, 'the chip holding the current CFG is marked CURRENT')
  await PL.page.evaluate(() => { const S = window.__fake; S.hold = null })
  const vBefore = await submitsNow()
  await PL.page.click(S2 + '[data-testid="vary-strip"] button:has-text("Run 3 × CFG")')
  await PL.page.waitForFunction(() => { const s = [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-cell"]')].map(e => e.dataset.state); return s[1] === 'running' }, null, { timeout: 15000 }).catch(() => {})
  const chipStates = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-chips"] [data-vary-value]')].map(b => b.dataset.state || ''))
  const cellStates = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-cell"]')].map(e => e.dataset.state))
  PL.step(JSON.stringify(cellStates) === '["done","running","queued"]' && JSON.stringify(chipStates) === '["done","running","queued"]', `per-cell state shows on the cell and on its chip: cells ${JSON.stringify(cellStates)} chips ${JSON.stringify(chipStates)}`)
  PL.step(await PL.page.getAttribute(S2 + '[data-testid="fim-generate"]', 'aria-disabled') === 'true' /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */, 'Generate is blocked while Vary runs (one run at a time)')
  await PL.shot('image-vary-running-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(250)
  await PL.shot('image-vary-running-narrow')
  PL.step((await PL.noHScroll()).scroll, '560 during Vary: no horizontal scroll')
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.waitForFunction(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-cell"]')].every(e => e.dataset.state === 'done'), null, { timeout: 30000 }).catch(() => {})
  const vSubs = await PL.page.evaluate(n => window.__fake.submits.slice(n), vBefore)
  PL.step(vSubs.map(s => s.render_spec.cfg).join() === '1,1.3,1.6' && vSubs.every(s => s.render_spec.steps === 8 && s.seed === 42 && s.prompt === 'on a pier'), 'vary submits differ only in cfg, one after another ' + JSON.stringify(vSubs.map(s => [s.render_spec.cfg, s.render_spec.steps, s.seed])) + ' mode ' + await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="image"] [data-testid="fw-seed-mode"] button[aria-pressed="true"]'); return b ? b.dataset.mode : 'none' }))
  const cellInfo = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-cell"]')].map(c => ({ cur: c.dataset.current === 'true', keep: (c.querySelector('[data-testid="vary-cell-keep"]') || {}).textContent })))
  PL.step(cellInfo.length === 3 && cellInfo[0].cur && cellInfo.filter(c => c.cur).length === 1, `the cell made with the CURRENT value is marked on the cell itself (${JSON.stringify(cellInfo.map(c => c.cur))})`)
  const runBtn = (await PL.page.textContent(S2 + '[data-testid="vary-strip"] .iwb-run')).trim()
  PL.step(runBtn === 'Run again · 3 × CFG' && (await PL.page.getAttribute(S2 + '[data-testid="vary-strip"] .iwb-run', 'data-variant')) === 'ghost', `after a finished run the button reads "${runBtn}" and steps down from primary`)
  PL.step(await PL.page.locator(S2 + '[data-testid="vary-axis-note"]').count() === 0 && !(await PL.page.textContent(S2 + '[data-testid="vary-strip"]')).includes('cannot be varied'), 'no tile warning while a sampling setting is varied')
  // Keep the first cell from the result view; the cell must show the same kept state.
  await PL.page.click(S2 + '[data-testid="vary-cell"] >> nth=0 >> button.iwb-cell-pic')
  await PL.page.waitForTimeout(150)
  await PL.page.click(S2 + '[data-testid="fim-keep"]')
  await PL.page.waitForSelector(S2 + '[data-testid="fim-keep"].is-kept', { timeout: 4000 }).catch(() => {})
  await PL.page.click(S2 + '[data-view="vary"]')
  await PL.page.waitForTimeout(150)
  const keepTexts = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="vary-cell-keep"]')].map(k => ({ t: k.textContent.trim(), kept: k.classList.contains('is-kept'), cls: k.className })))
  PL.step(keepTexts[0] && keepTexts[0].t === '★ Kept' && /* WP3 T11 */ keepTexts[0].kept && keepTexts[1].t === '☆ Keep' && keepTexts.every(k => /fim-keep/.test(k.cls)), `a result kept elsewhere shows the same Keep toggle state in its Vary cell ${JSON.stringify(keepTexts.map(k => k.t))}`)
  const stripStars = await PL.page.evaluate(() => document.querySelectorAll('[data-testid="media-col-item"][data-kept="true"] [data-testid="media-col-kept"]').length)
  PL.step(stripStars >= 3, `the Media column's Kept flag follows the Keep toggle at once (${stripStars} flagged)`)
  // Tile warning only when it applies: an axis variable while templates are off.
  const axisOpt = await PL.page.evaluate(() => { const o = [...document.querySelectorAll('[data-slot="image"] [aria-label="Setting to vary"] option')].find(x => x.value.startsWith('axis:')); return o ? { v: o.value, disabled: o.disabled } : null })
  // The public catalog has no tile axes (the presets live in the private overlay): then no axis option is listed at all.
  PL.step(PL.catalogHasAxes ? (axisOpt && axisOpt.disabled) : (axisOpt === null || axisOpt.disabled), 'tile axes are unavailable in the variable list while templates are off')
  await PL.shot('image-vary-done-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(250)
  await PL.shot('image-vary-done-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)
  // Open a cell -> result view; takes on the right; click one -> A/B compare.
  await PL.page.click(S2 + '[data-testid="vary-cell"] >> nth=0 >> button.iwb-cell-pic')
  await PL.page.waitForTimeout(200)
  PL.step(await PL.page.locator(S2 + '[data-view="result"][aria-pressed="true"]').count() === 1 && await PL.page.locator(S2 + '[data-testid="image-result"] img').count() === 1, 'opening a vary cell shows it large on the result canvas')
  // Was: a takes rail beside the result ("Other takes of this prompt" + "Kept"). R1: the session's takes are the dock's History, kept pictures the dock's Kept tab.
  // w4-image (E19/G1): History is the inspector's tab; kept pictures are flagged in the Media column (Bin "Kept"); the
  // session's takes also sit under the picture as picture + number.
  await PL.page.click(S2 + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(150)
  const hist = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-controls"] [data-testid="fw-history"] [data-testid="fw-history-row"]')].map(r => ({ job: r.dataset.job, cur: r.getAttribute('aria-current') === 'true' })))
  PL.step(hist.length >= 3 && hist.filter(h => h.cur).length === 1, `wide: History in the inspector lists the takes of this session, the one on the canvas marked ${JSON.stringify(hist)}`)
  const kept = await PL.page.evaluate(() => ({ col: document.querySelectorAll('[data-testid="media-column"] [data-testid="media-col-item"][data-kept="true"] [data-testid="media-col-kept"]').length, tab: document.querySelectorAll('[data-slot="image"] [data-testid$="-kept"][role="tab"], [data-slot="image"] [data-testid="fw-kept"], [data-slot="image"] [data-testid="fw-dock"]').length, onStage: document.querySelectorAll('[data-slot="image"] [data-testid="fim-stage"] [data-testid="fim-take"]').length }))
  PL.step(kept.col >= 2 && kept.tab === 0 && kept.onStage === 0, `Kept lives in the Media column (${kept.col} flagged), no Kept tab or dock in Image, no kept column on the canvas ${JSON.stringify(kept)}`)
  // w4-fix 5: renamed (a second 'const strip' in this module made the whole section a SyntaxError on base 6a07b904).
  const takeTiles = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-takes-strip"] [data-testid="fim-tk"]')].map((t, i) => ({ n: t.textContent, img: Boolean(t.querySelector('img')), titled: t.title.startsWith('Take ' + (i + 1)), cur: t.getAttribute('aria-current') === 'true' })))
  PL.step(takeTiles.length >= 3 && takeTiles.every((t, i) => t.n === String(i + 1) && t.img && t.titled) && takeTiles.filter(t => t.cur).length === 1, 'the takes under the picture are picture + number only (the name in the tooltip), the open one marked ' + JSON.stringify(takeTiles))
  const geo = await PL.page.evaluate(() => { const r = s => document.querySelector('[data-slot="image"] ' + s).getBoundingClientRect(); const col = r('[data-testid="fim-stage"]'), box = r('[data-testid="image-result"]'), list = r('[data-testid="fim-takes-strip"]')
    const cards = [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-tk"]')].map(e => e.getBoundingClientRect())
    return { left: Math.round(box.left - col.left), right: Math.round(col.right - box.right), stripIn: list.left >= col.left - 1 && list.right <= col.right + 1 && list.top >= col.bottom - 1, sizes: [...new Set(cards.map(c => Math.round(c.width) + 'x' + Math.round(c.height)))] } })
  PL.step(Math.abs(geo.left - geo.right) <= 2, `the picture is centred on the canvas (gutters ${geo.left} / ${geo.right}px)`)
  PL.step(geo.stripIn && geo.sizes.length === 1 && Number(geo.sizes[0].split('x')[1]) >= 24, `the takes strip sits under the canvas, inside its column, every take the same size ${JSON.stringify(geo)}`)
  PL.step(await PL.page.locator(S2 + '[data-testid="fw-bar"] button:has-text("New")').count() === 0 && await PL.page.locator(S2 + '[data-testid="fim-clear"]').count() === 1, 'no detached New button: Clear sits with the result actions')
  // Click-to-compare: a take of this session (History) beside the open picture.
  await PL.page.click(S2 + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(150)
  await PL.page.click(S2 + '[data-testid="fw-history"] .fw-hist-btn:not([disabled]) >> nth=0')
  await PL.page.click(S2 + '[data-testid="fw-dock-tab-controls"]')
  await PL.page.waitForSelector(S2 + '[data-testid="fim-compare"]', { timeout: 3000 }).catch(() => {})
  const cmp = await PL.page.evaluate(() => { const b = [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-compare"] .fim-rbox')].map(e => e.getBoundingClientRect()); return b.length === 2 && b[0].right <= b[1].left && Math.abs(b[0].width - b[1].width) < 2 && b.every(r => Math.abs(r.width - r.height) < 2) })
  PL.step(cmp && await PL.page.locator(S2 + '[data-testid="fim-compare"] img').count() === 2, 'click-to-compare shows A and B side by side, same size, square')
  await PL.shot('image-compare-wide')
  await PL.page.click(S2 + '[data-testid="fim-close-compare"]')
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-compare"]').count() === 0, 'Close compare returns to the single result')
  const capGeo = await PL.page.evaluate(() => { const r = s => document.querySelector('[data-slot="image"] ' + s).getBoundingClientRect(); const cap = r('[data-testid="fim-caption"]'); const rail = r('[data-testid="fim-controls"]')
    const kids = [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-caption"] > *')].filter(e => !e.classList.contains('fim-pop')).map(e => e.getBoundingClientRect()); return { right: Math.round(Math.max(...kids.map(k => k.right))), rail: Math.round(rail.left), capR: Math.round(cap.right) } })
  PL.step(capGeo.right <= capGeo.rail, `1600: the picture actions stay under the canvas, left of the controls (${capGeo.right} <= ${capGeo.rail})`)
  // Old prompts come back through pictures: the filmstrip holds the earlier runs
  // (the Recent prompts list is gone, package 2). Restore from it: section 10.
  const stripPrompts = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-item"]')].map(i => i.title))
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-recent"]').count() === 0 && stripPrompts.some(t => t.includes('Apple study, vary take cfg 1.6')), `no prompt list in the controls; the Media column holds the earlier pictures with their prompts (${stripPrompts.length})`)
  await PL.page.evaluate(() => { document.querySelector('[data-slot="image"] [data-testid="image-workbench-body"]').scrollTop = 0 })
  await PL.shot('image-result-wide')
  // Restore: change controls, then Use these settings on the open result.
  await PL.page.fill(S2 + 'input[aria-label="Steps"]', '20')
  await PL.page.fill(S2 + 'input[aria-label="Seed"]', '999')
  await PL.page.click(S2 + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(150) // w4-image: Info is the top of History
  await PL.page.click(S2 + '[data-testid="fim-restore"]')
  await PL.page.click(S2 + '[data-testid="fw-dock-tab-controls"]'); await PL.page.waitForTimeout(100)
  await PL.page.waitForSelector(S2 + '[data-testid="restore-note"]', { timeout: 3000 }).catch(() => {})
  PL.step(await PL.page.inputValue(S2 + 'input[aria-label="Steps"]') === '8' && await PL.page.inputValue(S2 + 'input[aria-label="Seed"]') === '42' && await PL.page.locator(S2 + '[data-testid="restore-note"]').count() === 1, 'Use these settings puts the result’s settings back into the controls ' + JSON.stringify([await PL.page.inputValue(S2 + 'input[aria-label="Steps"]'), await PL.page.inputValue(S2 + 'input[aria-label="Seed"]')]))
  // Jobs open, wide, with the module.
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.waitForTimeout(300)
  // Was: '1600: jobs column sits beside the image canvas'. R1: a popover over the dock corner; a click on the canvas closes it.
  const wideJ = await PL.page.evaluate(() => { const j = document.querySelector('[data-testid="film-suite-jobs"]'); return Boolean(j && /is-pop/.test(j.className)) })
  PL.step(wideJ, '1600: the jobs list opens as a popover over the Image workstation')
  await PL.shot('image-jobs-wide')
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(300)
  PL.step(await inView(S2 + '[data-testid="fim-generate"]') && (await PL.noHScroll()).scroll, '560x900 with jobs open: Generate in view, no horizontal scroll')
  await PL.shot('image-jobs-narrow')
  await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)
  await PL.page.click(S2 + '[data-testid="fim-clear"]')
  await PL.page.waitForTimeout(150)
  await PL.shot('image-default-wide')
  // Model header at 1600: the same header, picker and file list, wide.
  await PL.page.evaluate(() => { document.querySelector('[data-slot="image"] [data-testid="image-workbench-body"]').scrollTop = 0 })
  const mhWide = await modelHead()
  const mhWideGeo = await PL.page.evaluate(() => { const r = document.querySelector('[data-slot="image"] [data-testid="fim-model-line"]'); return { clipped: r.scrollWidth > r.clientWidth + 1, title: r.title } })
  PL.step(mhWide.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && mhWide.hstate === 'ready' && mhWide.health === '' && /* WP3 T4 */ (!mhWideGeo.clipped || mhWideGeo.title === 'Krea 2 · Turbo · model file krea2_turbo_int8_convrot.safetensors'), `1600: the model header reads the same; a clipped line carries the full text (with the full file name) as title ${JSON.stringify(mhWideGeo)}`)
  await PL.shot('image-model-header-wide')
  // WP6 acceptance: the model header is ONE row at 1600 (button, dot, chips, files icon share a line).
  const oneRow = await PL.page.evaluate(() => { const root = document.querySelector('[data-slot="image"] [data-testid="fim-model"]'); const top = root.querySelector('.fim-model-top'); const kids = [...top.children].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect()); const mid = r => Math.round(r.top + r.height / 2)
    return { kids: kids.length, mids: [...new Set(kids.map(mid))], rows: root.querySelectorAll('.fim-model-presets').length, h: Math.round(root.getBoundingClientRect().height), text: top.textContent } })
  PL.step(oneRow.kids >= 4 && oneRow.mids.length === 1 && oneRow.rows === 0 && oneRow.h <= 64 && !/krea2_|safetensors/.test(oneRow.text) && (oneRow.text.match(/Turbo/g) || []).length === 1, `1600: the model header is one row; no file name and no duplicated preset text ${JSON.stringify(oneRow)}`)
  await PL.page.click(S2 + '[data-testid="fim-family"]')
  await PL.shot('image-family-picker-wide')
  await PL.page.fill(S2 + '[data-testid="fim-model-search"]', 'zzz')
  const srchNone = await PL.page.evaluate(() => ({ n: document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]').length, none: !!document.querySelector('[data-slot="image"] [data-testid="fim-model-none"]') }))
  await PL.page.fill(S2 + '[data-testid="fim-model-search"]', 'minimax')
  const srchIde = await PL.page.evaluate(() => ({ more: (document.querySelector('[data-slot="image"] [data-testid="fim-model-unavailable"]') || {}).textContent || '', n: document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]').length }))
  await PL.page.fill(S2 + '[data-testid="fim-model-search"]', 'kre')
  const srchKre = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]')].map(b => b.dataset.family))
  PL.step(srchNone.n === 0 && srchNone.none && srchIde.more === 'Not available (1)' && JSON.stringify(srchKre) === '["krea2"]', `1600: the popover search filters runnable and not-installed families ${JSON.stringify({ srchNone, srchIde, srchKre })}`)
  await PL.page.fill(S2 + '[data-testid="fim-model-search"]', '')
  const famWide = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]')].filter(e => /safetensors/.test(e.textContent)).map(e => e.textContent))
  const famTitled = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-family-option"]')].every(b => b.title.length > 10))
  PL.step(famTitled && !famWide.length, `1600: every family row carries its details as a title; file names only in tooltips (C10; rows naming files: ${JSON.stringify(famWide)})`)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(100)
  PL.step(await PL.page.locator(S2 + '[data-testid="fim-family-list"]').count() === 0, '1600: Escape closes the model popover')
  await PL.page.click(S2 + '[data-preset="raw"]')
  await PL.page.click(S2 + '[data-testid="fim-model-file-toggle"]')
  await PL.shot('image-model-file-wide')
  await PL.page.click(S2 + '[data-testid="fim-model-file-toggle"]')
  await PL.page.click(S2 + '[data-preset="turbo"]')
  PL.step((await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]')) === 'on a pier', 'Clear empties the stage but keeps the typed prompt')

  // 10. Media screen (Step 3): one read-only feed, real actions only.
  const M = '[data-testid="film-suite-media"] '
  await PL.page.click('[data-testid="frame-page-image"]'); await PL.page.waitForTimeout(200)
  await PL.page.fill(S2 + 'input[aria-label="Steps"]', '20')
  await PL.page.fill(S2 + 'input[aria-label="Seed"]', '999')
  const imgBefore = await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]')
  // Design change WP10 / A6 (not a weakened check): in Image a Recent PICTURE
  // opens on the Image canvas (proved in wp10.cjs); a CLIP still opens Media.
  // w2-shell: the column on Image shows pictures; Videos on brings the clip that Recent listed beside them.
  await mediaToggle(PL.page, ['video']); await PL.page.waitForTimeout(200) /* Changed by w32-fix5 GEM-202 */
  await PL.page.click('[data-testid="media-col-item"][data-kind="video"] >> nth=0 >> button')
  await mediaToggle(PL.page, ['video']).catch(() => {})
  await PL.page.waitForSelector(M, { timeout: 3000 }).catch(() => {})
  const lo2 = await libOver('image')
  // w4-fix 5 (board E3-A replaces "Image hidden underneath"): Image stays mounted and shown under the library, which covers it.
  PL.step(await PL.page.locator(M).count() === 1 && libOk(lo2), 'a Media column clip click on Image opens the Media screen over Image (E3-A): Image stays mounted and shown underneath, the library covers its stage ' + JSON.stringify(lo2))
  const esc2 = await escBack('image')
  PL.step(esc2.lib === 0 && esc2.hidden === false && esc2.onPage && await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]') === imgBefore, 'Esc closes the library and returns to Image as it was ' + JSON.stringify(esc2))
  // Back into the library for the steps below (the clip click again; Videos on only if the column hides them now).
  const vidOff = await PL.page.locator('[data-testid="media-col-item"][data-kind="video"]').count() === 0
  if (vidOff) { await mediaToggle(PL.page, ['video']); await PL.page.waitForTimeout(200) } /* Changed by w32-fix5 GEM-202 */
  await PL.page.click('[data-testid="media-col-item"][data-kind="video"] >> nth=0 >> button')
  if (vidOff) await mediaToggle(PL.page, ['video']).catch(() => {})
  await PL.page.waitForSelector(M, { timeout: 3000 }).catch(() => {})
  await PL.page.waitForSelector(M + '[data-testid="media-tile"].is-selected', { timeout: 3000 }).catch(() => {})
  const selTrace = await PL.page.evaluate(() => ({ sel: document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"].is-selected').length, tiles: document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]').length }))
  PL.step(selTrace.sel === 1, `the clicked Media column item is selected in Media ${JSON.stringify(selTrace)}`)
  // Board E3-A (lane w4-library) replaced the filter chips by bins (left list; a select at narrow width) and
  // type toggles (Pictures / Videos / Sound). "All" (bin All media + every type) is what the All chip was.
  // w36-media (board v2): Type is one select (All types | Pictures | Videos | Sound; a page's pair as "Pictures + Videos").
  const typesOn = () => libTypesOn(PL.page, M)
  const setTypes = async want => { await libSetTypes(PL.page, want.length === 3 ? ['image', 'video', 'audio'] : want, M); await PL.page.waitForTimeout(150) }
  const setBin = async id => {
    if (await PL.page.locator(M + `[data-testid="media-bin"][data-bin="${id}"]`).count()) await PL.page.click(M + `[data-testid="media-bin"][data-bin="${id}"]`)
    else await PL.page.selectOption(M + '[data-testid="media-lib-bin"]', id)
    await PL.page.waitForTimeout(150)
  }
  const allMedia = async () => { await setBin('all'); await setTypes(['image', 'video', 'audio']) }
  const binCounts = () => PL.page.evaluate(m => { const sel = document.querySelector(m + '[data-testid="media-lib-bin"]')
    if (sel) return Object.fromEntries([...sel.options].map(o => [o.value, (o.textContent.match(/(\d+)$/) || [])[1]]))
    return Object.fromEntries([...document.querySelectorAll(m + '[data-testid="media-bin"]')].map(b => [b.dataset.bin, (b.querySelector('.fml-bincount') || {}).textContent])) }, M)
  const shownNow = () => PL.page.evaluate(m => ({ tiles: [...document.querySelectorAll(m + '[data-testid="media-tile"]')].map(t => t.dataset.kind), jobs: [...document.querySelectorAll(m + '[data-testid="media-job-tile"]')].map(t => t.dataset.module) }), M)
  await allMedia()
  const chipText = await binCounts()
  const feedNow = await PL.page.evaluate(() => document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]').length)
  // Rule since step 4b-2 B (documented design change, not a weakened check):
  // queued / running / failed work is a tile at the head of the grid, so the
  // chips count TILES: All = results + job tiles, Image / Video add the job
  // tiles of their module. Finished results are counted exactly as before.
  const jobTilesNow = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-job-tile"]')].map(t => t.dataset.module))
  const jobImg = jobTilesNow.filter(m => m === 'image').length
  const jobVid = jobTilesNow.filter(m => m === 'shoot').length
  const feedKinds = await PL.page.evaluate(() => { const k = [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].map(t => t.dataset.kind); return { image: k.filter(x => x === 'image').length, video: k.filter(x => x === 'video').length } })
  // E3-A: a bin counts results (All media = every result); job tiles are counted by the Running / Failed bins.
  // The per-type counts the chips carried are now measured by turning one type on at a time.
  const jobStates = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-job-tile"]')].map(t => t.dataset.state + (/retried/.test((t.querySelector('[data-testid="media-job-status"]') || {}).textContent || '') ? '-resent' : '')))
  await setTypes(['image']); const onlyImg = await shownNow()
  await setTypes(['video']); const onlyVid = await shownNow()
  await setTypes(['audio']); const onlyAud = await shownNow()
  const audEmpty = await PL.page.locator(M + '[data-testid="media-empty"]').count()
  await setTypes(['image', 'video', 'audio'])
  PL.step(chipText.all === String(feedNow) && feedNow === feedKinds.image + feedKinds.video && chipText.kept !== undefined && chipText.running === String(jobStates.filter(s => s === 'running' || s === 'queued').length) && chipText.failed === String(jobStates.filter(s => s === 'failed').length)
    && onlyImg.tiles.length === feedKinds.image && onlyImg.tiles.every(k => k === 'image') && onlyImg.jobs.length === jobImg && onlyVid.tiles.length === feedKinds.video && onlyVid.tiles.every(k => k === 'video') && onlyVid.jobs.length === jobVid && feedKinds.video === 1,
    `bins carry honest counts (All media = results, Running / Failed = job tiles) and each type toggle shows exactly its results + job tiles (E3-A, was the filter chips) ${JSON.stringify({ chipText, feedKinds, jobImg, jobVid, jobStates, onlyImg: onlyImg.tiles.length, onlyVid: onlyVid.tiles.length })}`)
  PL.step(onlyAud.tiles.length === 0 && onlyAud.jobs.length === 0 && audEmpty === 1, `Sound alone shows no tile and says so: there is no audio source with recorded settings (no fake result; E3-A keeps the Sound toggle) ${JSON.stringify({ onlyAud, audEmpty })}`)
  const order = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].map(t => t.dataset.kind + ':' + t.title.split('\n')[0]))
  PL.step(order.indexOf('video:The diver turns to camera') > order.indexOf('image:Apple study, vary take cfg 1.6') && order[order.length - 1].includes('Kept apple'), `grid is newest first; a picture with no recorded time sorts last ${JSON.stringify(order.slice(-3))}`)
  await PL.shot('media-grid-all-wide')
  await setBin('kept')
  const keptTiles = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].map(t => t.dataset.kept))
  PL.step(keptTiles.length === Number(chipText.kept) && keptTiles.length > 0 && keptTiles.every(k => k === 'true') && (await PL.page.getAttribute(M + '[data-testid="media-bin"][data-bin="kept"]', 'aria-pressed')) === 'true', `the Kept bin shows only kept items (${keptTiles.length}, its count ${chipText.kept})`)
  await PL.shot('media-kept-wide')
  await allMedia(); await setTypes(['video']) // R-09: bin and types combine; All media clears Kept first
  await PL.page.click(M + '[data-testid="media-tile"] >> nth=0')
  await PL.page.waitForTimeout(300)
  const vid = await PL.page.evaluate(() => ({ kind: document.querySelector('[data-testid="media-detail"]').dataset.kind, video: Boolean(document.querySelector('[data-testid="media-video"]')), poster: Boolean(document.querySelector('[data-testid="media-video-poster"] img')), text: document.querySelector('[data-testid="media-detail"]').innerText, use: Boolean(document.querySelector('[data-testid="media-use-settings"]')) }))
  PL.step(vid.kind === 'video' && (vid.video || vid.poster) && /Duration\s*6 s/.test(vid.text) && vid.text.includes('MiniMax H3') && !vid.text.includes('minimax-h3-t2v'), `a clip shows its recorded settings and plays inline or shows an honest poster (${vid.video ? 'player' : 'poster'})`)
  PL.step(!vid.use && !vid.text.includes('start frame'), 'a clip offers no image-only action; no "Send to Shoot as start frame" (Shoot has no path for a producer picture)')
  await PL.shot('media-detail-video-wide')
  await PL.page.click(M + '[data-testid="media-open-shoot"]')
  await PL.page.waitForTimeout(300)
  await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
  // Adapted in step 4a (design change): Open in Shoot now lands on the Shoot
  // canvas with that clip on the stage, not on the classic Jobs tab.
  await PL.page.waitForTimeout(400)
  // Design change w3-video / board E12 (not a weakened check): the shown take's prompt is read in the Take tab.
  await PL.page.click('[data-slot="shoot"] [data-testid="fw-dock-tab-take"]').catch(() => {}); await PL.page.waitForTimeout(200)
  const landed = await PL.page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]'); const v = b && b.querySelector('video'); return { state: b && b.dataset.state, video: Boolean(v), src: v ? v.getAttribute('src') : '', caption: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-take-prompt"]') || {}).textContent || '' } })
  // Shoot P1b: "caption" is the shown take's prompt, now read in the dock Take tab (the canvas caption keeps only actions).
  PL.step(await PL.page.locator(M).count() === 0 && landed.state === 'done' && landed.video && landed.src.includes('11111111') && landed.caption.includes('The diver'), `Open in Shoot shows that clip on the Shoot stage, playable ${JSON.stringify(landed)}`)
  await PL.page.click('[data-testid="film-suite-media-tab"]')
  await PL.page.waitForSelector(M)
  PL.step((await PL.page.textContent('[data-testid="media-back"]')).includes('Back to Video'), 'the bar\'s Media entry opens Media from any page (Back names Video, was Shoot)')
  // 10b. Media polish: tile size, uniform cells, anatomy, states, contrast.
  await PL.page.evaluate(() => {
    const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
    window.__contrast = el => {
      const layers = []
      for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
      let base = [23, 25, 27]
      for (const l of layers.reverse()) base = over(l, base)
      const fg = over(parse(getComputedStyle(el).color), base)
      const a = lum(fg), b = lum(base)
      return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100
    }
    window.__accRgb = () => { const p = document.createElement('i'); p.style.color = getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim(); document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c }
  })
  await allMedia()
  await PL.page.click(M + '[data-testid="media-tile"][data-id="imgjob_' + '9'.repeat(32) + '"]')
  await PL.page.waitForFunction(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].every(t => t.querySelector('img')), null, { timeout: 5000 }).catch(() => {})
  const scopeText = await PL.page.textContent(M + '[data-testid="media-scope"]')
  PL.step(scopeText === 'Loose work' && !/this project|newest/i.test(scopeText), `scratch scope (Loose work, was No project): the subtitle does not claim a project or an order ("${scopeText}")`)
  // w12-fix (M-26/M-25, section 9 rule A): open = the Hermes selection look (--fw-sel-bg + --fw-sel-shadow, text primary, no border), no accent (sentinel).
  await PL.page.evaluate(SEL_LOOK)
  const tabLook = await PL.page.evaluate(() => { const t = document.querySelector('[data-testid="film-suite-media-tab"]'); return { pressed: t.getAttribute('aria-pressed'), look: window.__selLook(t) } })
  PL.step(tabLook.pressed === 'true' && isSelLook(tabLook.look), `the header Media entry shows its active state while open: the selection look (--fw-sel-bg, --fw-sel-shadow, text primary, no border, no accent; M-26) ${JSON.stringify(tabLook)}`)
  // w12-fix (section 9 rule 3): Back is navigation text, not the primary and not a selection: text primary, no border, no fill, no accent; underlined on hover only.
  const backRead = () => PL.page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="media-back"]')].find(e => e.getClientRects().length); return { look: window.__selLook(b), text: b.textContent, n: document.querySelectorAll('[data-testid="media-back"]').length } })
  const vp = PL.page.viewportSize(); await PL.page.mouse.move(vp.width - 2, vp.height - 2); await PL.page.waitForFunction(() => ![...document.querySelectorAll('[data-testid="media-back"]')].find(e => e.getClientRects().length).matches(':hover'))
  const backRest = await backRead()
  // Hover through DevTools (CSS.forcePseudoState) on the visible Back: the same computed style a pointer hover gives, independent of where the harness pointer sits.
  await PL.page.evaluate(() => { for (const e of document.querySelectorAll('[data-w12-back]')) e.removeAttribute('data-w12-back'); [...document.querySelectorAll('[data-testid="media-back"]')].find(e => e.getClientRects().length).setAttribute('data-w12-back', '') })
  const cdp = await PL.page.context().newCDPSession(PL.page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 }); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-w12-back]' })
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] })
  const backHover = await backRead()
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); await cdp.detach()
  const bl = backRest.look
  PL.step(bl && bl.color === bl.want.primary && bl.bw === 0 && /rgba\([^)]*,\s*0\)$/.test(bl.bg) && bl.shadow === 'none' && bl.armed && bl.accent === 0 && bl.deco === 'none' && backHover.look.deco === 'underline' && backHover.look.accent === 0 && /^ Back to /.test(backRest.text) /* w39-p2-wins item 5: the ‹ is the chev-l svg now (pinned in "Media library Back") */,
    `Back renders as a text link in the primary text colour, no accent (section 9 rule 3), underlined on hover only ${JSON.stringify({ rest: backRest, hover: backHover.look.deco })}`)
  // E3-A: the bins replace the chips; the pressed bin carries the theme's active-control fill (not the accent:
  // one primary per surface), every other bin none. Measured against the token, not a literal colour.
  // w12-fix (M-160) + w12-look2 (decision 4): the pressed bin is a selected list row (--fw-row-sel, text primary, no border, no accent); every other bin is unfilled, unshadowed, accent-free.
  const chipLook = await PL.page.evaluate(() => ({ bins: [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-bin"]')].map(c => ({ f: c.dataset.bin, p: c.getAttribute('aria-pressed'), look: window.__selLook(c) })) }))
  const binOn = chipLook.bins.filter(c => c.p === 'true'), binOff = chipLook.bins.filter(c => c.p !== 'true')
  PL.step(chipLook.bins.length >= 6 && binOn.length === 1 && binOn[0].f === 'all' && isRowLook(binOn[0].look) && binOff.every(c => c.look.bg === 'rgba(0, 0, 0, 0)' && c.look.shadow === 'none' && c.look.armed && c.look.accent === 0 && c.look.bg !== binOn[0].look.bg), `exactly one bin is pressed (All media) and only it is filled: the selected-row fill --fw-row-sel, no accent (w12-look2; M-160; E3-A, was the filter chips) ${JSON.stringify(chipLook.bins.map(c => ({ f: c.f, p: c.p, bg: c.look.bg, sh: c.look.shadow, acc: c.look.accent })))}`)
  const sortLook = await PL.page.evaluate(() => { const s = document.querySelector('[data-testid="film-suite-media"] [data-testid="media-sort-select"]'); const lab = s && s.closest('label'); return s ? { opts: [...s.options].map(o => o.value), sel: [...s.options].filter(o => o.selected).map(o => o.value), aria: s.getAttribute('aria-label'), label: lab ? lab.textContent.replace(s.textContent, '').trim() : '', n: document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-sort-select"]').length, oldButtons: document.querySelectorAll('[data-testid="film-suite-media"] [data-sort]').length } : null })
  PL.step(sortLook && sortLook.n === 1 && JSON.stringify(sortLook.opts) === '["newest","oldest","rating","kept","name"]' /* Changed by w24-media: + Name (Premiere Icon View Name sort); same exact list */ && JSON.stringify(sortLook.sel) === '["newest"]' && sortLook.aria === 'Sort' && sortLook.oldButtons === 0 /* w36-media: the bar's select has no visible label (HANDWRITING 1) */, `sort is one labelled control (a select "Sort", E3-A); exactly one option, Newest, is chosen ${JSON.stringify(sortLook)}`)
  const cells = () => PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].map(t => { const f = t.querySelector('[data-testid="media-tile-frame"]').getBoundingClientRect(); const c = t.querySelector('[data-testid="media-tile-caption"]').getBoundingClientRect(); const s = t.querySelector('[data-testid="media-tile-sub"]'); const sr = s.getBoundingClientRect(); const img = t.querySelector('img'); const ir = img ? img.getBoundingClientRect() : null
    return { id: t.dataset.id, kind: t.dataset.kind, fw: f.width, fh: f.height, ft: f.top, fb: f.bottom, fl: f.left, fr: f.right, th: t.getBoundingClientRect().height, capTop: c.top, capBottom: c.bottom, subTop: sr.top, cap: t.querySelector('[data-testid="media-tile-caption"]').textContent, sub: s.textContent, fill: ir ? Math.abs(ir.width - f.width) < 1.5 && Math.abs(ir.height - f.height) < 1.5 : false, fitOne: ir ? (Math.abs(ir.width - f.width) < 1.5 || Math.abs(ir.height - f.height) < 1.5) && ir.width <= f.width + 1 && ir.height <= f.height + 1 : false,
      capPx: parseFloat(getComputedStyle(t.querySelector('[data-testid="media-tile-caption"]')).fontSize), subPx: parseFloat(getComputedStyle(s).fontSize), capC: window.__contrast(t.querySelector('[data-testid="media-tile-caption"]')), subC: window.__contrast(s) } }))
  await PL.page.waitForTimeout(300)
  const c16 = await cells()
  const cols16 = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="media-grid"]')).gridTemplateColumns.split(' ').length)
  PL.step(c16.length >= 8 && c16[0].fw >= 200 && c16[0].fw <= 280, `1600 default: tiles are ${Math.round(c16[0] && c16[0].fw)}px wide in ${cols16} columns (200-280)`)
  const vCell = c16.find(c => c.kind === 'video'), iCell = c16.find(c => c.kind === 'image')
  PL.step(c16.every(c => Math.abs(c.fw / c.fh - 1.6) < 0.02 && Math.abs(c.fw - c16[0].fw) < 1 && Math.abs(c.th - c16[0].th) < 1) && vCell && Math.abs(vCell.fh - iCell.fh) < 1, `every cell is the same 16:10 frame (w36-media, was the square), every tile the same height; the clip cell is as tall as a picture cell (${vCell && Math.round(vCell.fh)} vs ${Math.round(iCell.fh)})`)
  PL.step(c16.every(c => c.fill || c.fitOne), 'the thumbnail fills its frame on one axis (aspect-fit, w36-media; no inner inset)')
  PL.step(c16.every(c => c.capTop >= c.fb - 0.5 && c.subTop >= c.capBottom - 0.5 && c.sub.length > 0), 'caption sits below the image, then a second muted line')
  const groups = {}
  for (const c of c16) (groups[c.cap] = groups[c.cap] || []).push(c.sub)
  const dupes = Object.entries(groups).filter(([, subs]) => subs.length > 1)
  PL.step(dupes.length >= 1 && dupes.every(([, subs]) => new Set(subs).size === subs.length), `tiles with the same caption differ on their second line ${JSON.stringify(dupes)}`)
  const vDur = await PL.page.evaluate(id => (document.querySelector(`[data-testid="film-suite-media"] [data-testid="media-tile"][data-id="${id}"] [data-testid="media-tile-duration"]`) || {}).textContent, vCell && vCell.id)
  PL.step(vCell && vCell.sub.startsWith('Video · MiniMax H3') && !vCell.sub.includes('minimax') && vDur === '0:06', `the video's second line names the model by its display name, its length is the m:ss badge (w36-media: said once; ${vDur}) ("${vCell && vCell.sub}")`)
  PL.step(c16.every(c => c.capPx >= __typeFloor && c.subPx >= __typeFloor), `1600: caption and second line are at least 12px (${c16[0].capPx}/${c16[0].subPx})`)
  PL.step(c16.every(c => c.capC >= 4.5 && c.subC >= 4.5), `caption and second line meet AA contrast (min ${Math.min(...c16.map(c => c.capC))} / ${Math.min(...c16.map(c => c.subC))})`)
  const badges = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"] .fml-bdg:not(.is-mark)')].map(b => { const r = b.getBoundingClientRect(); const f = b.closest('[data-testid="media-tile-frame"]').getBoundingClientRect(); return { cls: b.className, inset: Math.min(r.left - f.left, f.right - r.right, r.top - f.top, f.bottom - r.bottom), bg: getComputedStyle(b).backgroundColor } }))
  PL.step(badges.length >= 3 && badges.every(b => b.inset >= 4 && b.inset <= 10 && b.bg === badges[0].bg), `the corner badges (flag, in the cut, length) sit inset inside the frame on the same scrim (w36-media) ${JSON.stringify(badges.map(b => Math.round(b.inset)))}`)
  const small = await PL.page.evaluate(() => { const sel = ['[data-testid="media-scope"]', '[data-testid="media-bin"] .fml-binname', '[data-testid="media-bin"] .fml-bincount', '[data-testid="media-lib-type"]', '[data-testid="media-sort-select"]', '[data-testid="media-back"]']
    return sel.flatMap(s => [...document.querySelectorAll('[data-testid="film-suite-media"] ' + s + ', ' + s)].filter(e => e.closest('[data-testid="film-suite-media"]')).map(e => ({ s, px: parseFloat(getComputedStyle(e).fontSize), c: window.__contrast(e) }))) })
  PL.step(small.length >= 15 && ['media-scope', 'fml-binname', 'fml-bincount', 'media-lib-type', 'media-sort-select', 'media-back'].every(k => small.some(e => e.s.includes(k))) && small.every(e => e.px >= __typeFloor && e.c >= 4.5), `1600: header and control labels (bins, their counts, type toggles, sort) are >= 12px and AA (${small.length} read) ${JSON.stringify(small.filter(e => e.px < __typeFloor || e.c < 4.5))}`)
  // Selection ring and keyboard.
  // w12-fix (M-163): the selected tile's frame has a 2 px ring in --ui-text-primary (no accent: sentinel), no tint; an unselected frame keeps only its thin stroke (< 2 px, not primary); the tile still takes Tab.
  const selLook = await PL.page.evaluate(() => { const t = document.querySelector('[data-testid="film-suite-media"] [data-testid="media-tile"].is-selected'); if (!t) return null; const fr = t.querySelector('[data-testid="media-tile-frame"]'); const l = window.__selLook(fr); const tint = getComputedStyle(fr, '::after').backgroundColor
    const other = [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].find(x => x !== t && !x.classList.contains('is-picked')); const ol = other ? window.__selLook(other.querySelector('[data-testid="media-tile-frame"]')) : null
    return { w: l.outlineW, c: l.outline, primary: l.want.primary, accent: l.accent, armed: l.armed, tint, offW: ol ? ol.outlineW : null, offC: ol ? ol.outline : null, pressed: t.getAttribute('aria-pressed'), tab: t.tabIndex } })
  PL.step(selLook && selLook.w === 2 && selLook.c === selLook.primary && selLook.armed && selLook.accent === 0 && /rgba\([^)]*,\s*0\)$/.test(selLook.tint) && selLook.offW !== null && selLook.offW < 2 && selLook.offC !== selLook.primary && selLook.pressed === 'true' && selLook.tab === 0, `the selected tile has a 2px ring in the primary text colour, no accent and no tint (M-163), and takes Tab ${JSON.stringify(selLook)}`)
  const beforeKey = await PL.page.evaluate(() => { const t = [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')]; const i = t.findIndex(x => x.classList.contains('is-selected')); return { i, next: t[i + 1] && t[i + 1].dataset.id } })
  await PL.page.focus(M + '[data-testid="media-tile"].is-selected')
  await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(150)
  const afterKey = await PL.page.evaluate(() => ({ sel: (document.querySelector('[data-testid="film-suite-media"] [data-testid="media-tile"].is-selected') || {}).dataset, focus: document.activeElement && document.activeElement.dataset.id }))
  PL.step(beforeKey.next && afterKey.sel && afterKey.sel.id === beforeKey.next && afterKey.focus === beforeKey.next, 'ArrowRight moves selection and focus to the next tile')
  const tileRing = await PL.page.evaluate(() => { const f = getComputedStyle(document.activeElement); return f.outlineStyle + ' ' + f.outlineWidth })
  PL.step(/solid 2px/.test(tileRing), `the focused tile draws a keyboard focus ring (${tileRing})`)
  await PL.page.keyboard.press('ArrowLeft'); await PL.page.waitForTimeout(100)
  // Tile size control.
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="l"]')) /* w36-media: Tile size is in View options */; await PL.page.waitForTimeout(250)
  const colsL = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="media-grid"]')).gridTemplateColumns.split(' ').length)
  const cL = await cells()
  PL.step(colsL < cols16 && cL[0].fw > c16[0].fw + 40 && (await PL.page.evaluate(() => window.__storage['filmSuite.media.size'])) === 'l' && (await libOption(PL.page, M, 'media-size', sel => PL.page.getAttribute(sel + ' [data-size="l"]', 'aria-pressed'))) === 'true', `size L: fewer, larger tiles (${cols16} -> ${colsL} columns, ${Math.round(cL[0].fw)}px) and stored`)
  await PL.shot('media-grid-large-wide')
  await PL.page.click('[data-testid="media-back"]'); await PL.page.waitForTimeout(150)
  await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(M)
  PL.step((await PL.page.getAttribute(M + '[data-testid="media-grid"]', 'data-size')) === 'l', 'the tile size survives leaving and reopening Media (plugin storage)')
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="s"]')) /* w36-media: Tile size is in View options */; await PL.page.waitForTimeout(200)
  const colsS = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="media-grid"]')).gridTemplateColumns.split(' ').length)
  PL.step(colsS > cols16, `size S: more columns (${colsS} > ${cols16})`)
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="m"]')) /* w36-media: Tile size is in View options */; await PL.page.waitForTimeout(150)
  await PL.page.selectOption(M + '[data-testid="media-sort-select"]', 'kept'); await PL.page.waitForTimeout(150)
  const firstKept = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].slice(0, 3).map(t => t.dataset.kept))
  PL.step(firstKept.length === 3 && firstKept.every(k => k === 'true') && (await PL.page.inputValue(M + '[data-testid="media-sort-select"]')) === 'kept', `Kept first sorts kept items to the front and shows as chosen in the Sort select (E3-A) ${JSON.stringify(firstKept)}`)
  await PL.page.selectOption(M + '[data-testid="media-sort-select"]', 'newest'); await PL.page.waitForTimeout(150)
  await allMedia()
  await setTypes(['image'])
  // Detail of a picture: recorded settings + prompt; keep an unkept one.
  const vary = M + '[data-testid="media-tile"][data-id="imgjob_' + '9'.repeat(32) + '"]'
  await PL.page.click(vary)
  await PL.page.waitForTimeout(300)
  const det2 = await PL.page.evaluate(() => ({ text: document.querySelector('[data-testid="media-settings"]').innerText, prompt: document.querySelector('[data-testid="media-prompt"]').textContent, img: Boolean(document.querySelector('[data-testid="media-inspector"] [data-testid="media-preview"] img, [data-testid="media-detail"] .fsp-m-prev img')) }))
  PL.step(/CFG\s*1\.6/.test(det2.text) && /Seed\s*7/.test(det2.text) && det2.text.includes('Krea 2 Turbo') && det2.prompt === 'Apple study, vary take cfg 1.6' && det2.img, 'picture detail shows its recorded settings, prompt and the picture')
  await PL.shot('media-detail-image-wide')
  // 10c. Detail anatomy: preview, labelled prompt with copy, settings, actions.
  const dOrder = await PL.page.evaluate(() => { const d = document.querySelector('[data-testid="media-inspector"]') || document.querySelector('[data-testid="media-detail"]'); const pos = s => { const e = d.querySelector(s); return e ? e.getBoundingClientRect().top : -1 }
    const prev = d.querySelector('[data-testid="media-preview"]').getBoundingClientRect(); const use = d.querySelector('[data-testid="media-use-settings"]'); const cs = use ? getComputedStyle(use) : null
    return { prev: pos('[data-testid="media-preview"]'), prompt: pos('[data-testid="media-prompt-block"]'), settings: pos('[data-testid="media-settings"]'), actions: pos('[data-testid="media-actions"]'), prevW: prev.width, panelW: d.clientWidth,
      label: (d.querySelector('[data-testid="media-prompt-block"] .fw-sec-t') || d.querySelector('[data-testid="media-prompt-block"] .fsp-m-dlabel')).textContent, title: document.querySelector('[data-testid="media-insp-head"] .fw-ins-meta').textContent /* w36-media: the head's meta line */, copy: Boolean(d.querySelector('[data-testid="media-copy-prompt"]')),
      useBg: cs && cs.backgroundColor, acc: window.__accRgb(), prim: (() => { const p = document.createElement('i'); p.style.backgroundColor = 'var(--dt-primary-solid, var(--ui-accent))'; d.appendChild(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c })(), useH: use && use.getBoundingClientRect().height, keep: d.querySelector('[data-testid="media-keep"]').textContent, keepFlag: Boolean(d.querySelector('[data-testid="media-keep"] svg')), actionsBelowSettings: d.querySelector('[data-testid="media-actions"]').getBoundingClientRect().top > d.querySelector('[data-testid="media-settings"]').getBoundingClientRect().top } })
  PL.step(dOrder.prev < dOrder.prompt && dOrder.prompt < dOrder.settings && dOrder.settings < dOrder.actions && dOrder.label === 'Prompt', `detail order: preview, labelled Prompt, settings, actions ${JSON.stringify([dOrder.prev, dOrder.prompt, dOrder.settings, dOrder.actions].map(Math.round))}`)
  PL.step(dOrder.prevW >= 270 && dOrder.prevW >= dOrder.panelW - 30, `the preview fills the inspector width (w36-media: the 300 px inspector) (${Math.round(dOrder.prevW)} of ${dOrder.panelW}px)`)
  PL.step(!dOrder.title.includes('Apple study') && /^Picture · Krea 2 Turbo/.test(dOrder.title), `the head's line is a short label (Type · model), not the prompt again ("${dOrder.title}")`)
  // w10-shared item 5: the Media primary is Hermes' primary fill (--dt-primary-solid, falling back to the accent), AA on light too.
  PL.step(dOrder.useBg === dOrder.prim && dOrder.useH >= 30, `Use these settings is the filled primary button (Hermes --dt-primary-solid) (${dOrder.useBg} = ${dOrder.prim}, ${dOrder.useH}px)`)
  PL.step(dOrder.keep.trim() === 'Keep' && dOrder.keepFlag, `Keep reads "Keep" with the flag before keeping (w36-media approval 2: the flag, no star) ("${dOrder.keep.trim()}")`)
  await PL.page.evaluate(() => { window.__clip = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__clip = t; return Promise.resolve() } } }) })
  await PL.page.click(M + '[data-testid="media-copy-prompt"]'); await PL.page.waitForTimeout(150)
  const copied = await PL.page.evaluate(() => ({ clip: window.__clip, status: (document.querySelector('[data-testid="media-copy-status"]') || {}).textContent }))
  PL.step(copied.clip === 'Apple study, vary take cfg 1.6' && copied.status === 'Copied', `Copy prompt writes the full prompt to the clipboard and says so ${JSON.stringify(copied)}`)
  await PL.page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('Write permission denied.')) } }) })
  await PL.page.click(M + '[data-testid="media-copy-prompt"]'); await PL.page.waitForTimeout(150)
  const copyFail = await PL.page.evaluate(() => (document.querySelector('[data-testid="media-copy-status"]') || {}).textContent)
  PL.step(copyFail === 'Copy failed: Write permission denied.', `a refused clipboard write is reported, not swallowed ("${copyFail}")`)
  const detC = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="media-detail"] dt, [data-testid="media-detail"] dd, [data-testid="media-detail"] .fsp-m-dlabel, [data-testid="media-prompt"], [data-testid="media-title"]')].map(e => ({ t: e.textContent.slice(0, 12), px: parseFloat(getComputedStyle(e).fontSize), c: window.__contrast(e) })))
  PL.step(detC.every(e => e.px >= __typeFloor && e.c >= 4.5), `detail text is >= 12px and AA ${JSON.stringify(detC.filter(e => e.px < __typeFloor || e.c < 4.5))}`)
  const keepsBefore = await PL.page.evaluate(() => window.__fake.keeps.length)
  await PL.page.click(M + '[data-testid="media-keep"]')
  await PL.page.waitForSelector(M + '[data-testid="media-keep"].is-kept', { timeout: 4000 }).catch(() => {})
  const mk = await PL.page.evaluate(n => window.__fake.keeps.slice(n), keepsBefore)
  PL.step(mk.length === 1 && mk[0].image_producer_job_id === 'imgjob_' + '9'.repeat(32) && mk[0].name === 'Apple study, vary take cfg 1.6' && await PL.page.locator(vary + '[data-kept="true"]').count() === 1, 'Keep in Media goes through the keep route and the tile turns kept')
  PL.step(await PL.page.locator(M + 'button:has-text("Unkeep")').count() === 0, 'no Unkeep button: the backend has no unkeep path')
  // Multi-select + compare two pictures.
  await PL.page.click(M + '[data-testid="media-select"]')
  await PL.page.click(M + '[data-testid="media-tile"][data-id="imgjob_' + 'b'.repeat(32) + '"]')
  await PL.page.click(M + '[data-testid="media-tile"][data-id="imgjob_' + 'c'.repeat(32) + '"]')
  const sel = await PL.page.evaluate(() => ({ bar: document.querySelector('[data-testid="media-selbar"]').innerText, picked: document.querySelectorAll('[data-testid="media-tile"].is-picked').length }))
  PL.step(sel.picked === 2 && sel.bar.includes('2 selected') && await PL.page.locator(M + '[data-testid="media-compare-open"]').count() === 1, `Select… picks two tiles; the bar offers Compare these 2 (${JSON.stringify(sel.bar)})`)
  PL.step(await PL.page.locator(M + '[data-testid="media-keep-all"]').count() === 1 && (await PL.page.textContent(M + '[data-testid="media-keep-all"]')).includes('Keep 1'), 'Keep in the bar counts only the unkept pictures of the selection')
  await PL.shot('media-select-wide')
  await PL.page.click(M + '[data-testid="media-compare-open"]')
  await PL.page.waitForFunction(() => document.querySelectorAll('[data-testid="media-compare"] img').length === 2, null, { timeout: 4000 }).catch(() => {})
  const cmp2 = await PL.page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="media-compare"] .fsp-m-cbox')].map(e => e.getBoundingClientRect()); return { n: b.length, side: b.length === 2 && b[0].right <= b[1].left, same: b.length === 2 && Math.abs(b[0].width - b[1].width) < 1 && Math.abs(b[0].height - b[1].height) < 1, square: b.every(r => Math.abs(r.width - r.height) < 2), w: b[0] && Math.round(b[0].width) } })
  PL.step(cmp2.n === 2 && cmp2.side && cmp2.same && cmp2.square && cmp2.w > 300 && await PL.page.locator(M + '[data-testid="media-compare"] img').count() === 2, `Compare these 2 shows both pictures side by side, same size ${JSON.stringify(cmp2)}`)
  await PL.shot('media-compare-wide')
  await PL.page.click(M + '[data-testid="media-compare-close"]')
  await PL.page.click(M + '[data-testid="media-select"]')
  PL.step(await PL.page.locator(M + '[data-testid="media-selbar"]').count() === 0, 'Done leaves select mode and clears the selection')
  // Use these settings -> Image module, same restore handler, values restored.
  await PL.page.click(vary)
  await PL.page.click(M + '[data-testid="media-use-settings"]')
  await PL.page.waitForSelector(S2 + '[data-testid="restore-note"]', { timeout: 4000 }).catch(() => {})
  // The restore lands a tick after the note renders; wait for the value
  // instead of reading it at once (was a race in the step, not in the app).
  await PL.page.waitForFunction(sel => { const e = document.querySelector(sel); return e && e.value === '1.6' }, S2 + 'input[aria-label="CFG"]', { timeout: 3000 }).catch(() => {})
  const restored = { module: await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-module'), screen: await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-screen'), cfg: await PL.page.inputValue(S2 + 'input[aria-label="CFG"]'), seed: await PL.page.inputValue(S2 + 'input[aria-label="Seed"]'), steps: await PL.page.inputValue(S2 + 'input[aria-label="Steps"]'), prompt: await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]'), note: await PL.page.textContent(S2 + '[data-testid="restore-note"]').catch(() => '') }
  PL.step(restored.module === 'image' && restored.screen === 'module' && restored.cfg === '1.6' && restored.seed === '7' && restored.steps === '8' && restored.prompt === 'Apple study, vary take cfg 1.6' && /^Settings from/.test(restored.note) && /Undo/.test(restored.note), /* WP3 T9: a toast with Undo */
    `Use these settings lands in Image with the run’s values restored ${JSON.stringify(restored)}`)
  PL.step(imgBefore !== restored.prompt, 'the restore replaced what the controls held (it was not a no-op)')
  // Package 2: the Recent prompts list is gone; this filmstrip → Media → "Use
  // these settings" path is the way back to an old prompt. The model header
  // follows the restored preset.
  const restoredHead = await modelHead()
  PL.step(restoredHead.pressed === 'turbo' && restoredHead.line === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && await PL.page.locator(S2 + '[data-testid="fim-recent"]').count() === 0,
    `Use these settings (Media column → Media) restores prompt + settings; the header shows the restored preset ${JSON.stringify(restoredHead)}`)
  // Back returns to the module with its state intact.
  await PL.page.fill(S2 + 'textarea[aria-label="Prompt"]', 'state survives the Media screen')
  await PL.page.click('[data-testid="film-suite-media-tab"]')
  await PL.page.waitForSelector(M)
  PL.step((await PL.page.textContent('[data-testid="media-back"]')).includes('Back to Image'), 'from Image, Media offers Back to Image')
  await PL.page.click('[data-testid="media-back"]')
  await PL.page.waitForTimeout(200)
  PL.step((await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]')) === 'state survives the Media screen' && await PL.page.inputValue(S2 + 'input[aria-label="CFG"]') === '1.6', 'Back returns to Image with its prompt and settings intact')
  await PL.shot('image-result-after-media-wide')
  // 560: Media works in the side tile.
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(250)
  await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(M)
  await allMedia()
  const nm = await PL.noHScroll()
  PL.step(nm.scroll && nm.page && !nm.offenders.length, `560x900 Media: no horizontal scroll ${JSON.stringify(nm.offenders)}`)
  const ncols = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="media-grid"]')).gridTemplateColumns.split(' ').length)
  PL.step(ncols === 3, `560: the grid shows 3 columns (${ncols})`)
  // 10d. 560: filters and sort never collide; the hint only without a selection.
  // E3-A: the selection is one state with the Media column and survives reopening, so clear it first (the detail's Close).
  if (await PL.page.locator(M + '[data-testid="media-inspector-hide"]').count()) { await PL.page.click(M + '[data-testid="media-inspector-hide"]'); await PL.page.waitForTimeout(150) } // w36-media: the inspector's Close
  // E3-A at narrow width: the bins are one select and the type toggles wrap; both replace the sideways-scrolling chip row.
  // w36-media (board v2): at 560 the one bar is Back · place select (the sidebar) · search · View options · Select; Type,
  // Sort, Rating, Tiles sit in View options (was: bin select + wrapping type toggles + sort + size in the bar).
  const m560 = await PL.page.evaluate(() => { const q = s => document.querySelector('[data-testid="film-suite-media"] ' + s); const r = s => (q(s) || { getBoundingClientRect: () => null }).getBoundingClientRect()
    const els = ['[data-testid="media-back"]', 'select[data-testid="media-lib-bin"]', '[data-testid="media-search"]', '[data-testid="media-lib-more"]', '[data-testid="media-select"]'].map(r)
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const bar = r('[data-testid="media-lib-tools"]')
    return { all: els.every(Boolean), collide: els.some((a, i) => a && els.some((b, j) => b && j > i && hit(a, b))), inside: els.every(a => !a || (a.right <= window.innerWidth && a.left >= 0)), oneRow: Boolean(bar) && els.every(a => !a || (a.top >= bar.top - 0.5 && a.bottom <= bar.bottom + 0.5)), binButtons: document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-bin"]').length,
      hint: Boolean(document.querySelector('[data-testid="media-hint"]')), detail: Boolean(document.querySelector('[data-testid="media-detail"]')) } })
  PL.step(m560.all && !m560.collide && m560.inside && m560.oneRow && m560.binButtons === 0, `560: Back, the place select, search, View options and Select sit in the one bar, none overlaps, all inside; the bins are one select ${JSON.stringify(m560)}`)
  PL.step(await libOption(PL.page, M, 'media-sort-select', sel => PL.page.locator(sel).count()) === 1, '560: sort is one select (in View options)')
  // lane w14-shell (GEM-001): the hint line was the status sentence "No selection"; nothing selected = no line and no empty detail bar.
  PL.step(!m560.hint && !m560.detail && !/No selection/.test(await PL.page.textContent('[data-testid="film-suite-media"]')), '560: with nothing selected no status line shows and no empty detail bar takes space')
  const c560 = await cells()
  PL.step(c560.every(c => Math.abs(c.fw / c.fh - 1.6) < 0.02 && Math.abs(c.th - c560[0].th) < 1) && c560.every(c => c.capC >= 4.5 && c.subC >= 4.5), `560: uniform 16:10 cells (w36-media), captions AA (${Math.round(c560[0].fw)}px)`)
  await libOption(PL.page, M, 'media-sort-select', sel => PL.page.selectOption(sel, 'kept')); await PL.page.waitForTimeout(100)
  PL.step((await PL.page.evaluate(() => (window.__storage['filmSuite.mediaColumn.view'] || {}).sort)) === 'kept' && (await PL.page.evaluate(() => document.querySelector('[data-testid="film-suite-media"] [data-testid="media-tile"]').dataset.kept)) === 'true', '560: the sort select sorts and is stored')
  await libOption(PL.page, M, 'media-sort-select', sel => PL.page.selectOption(sel, 'newest'))
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="l"]')) /* w36-media: Tile size is in View options */; await PL.page.waitForTimeout(200)
  const cols560L = await PL.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="media-grid"]')).gridTemplateColumns.split(' ').length)
  PL.step(cols560L === 2 && (await PL.noHScroll()).scroll, `560 size L: 2 columns, no horizontal scroll (${cols560L})`)
  await PL.shot('media-grid-large-narrow')
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="m"]')) /* w36-media: Tile size is in View options */; await PL.page.waitForTimeout(150)
  await PL.shot('media-grid-all-narrow')
  await setBin('kept')
  await PL.shot('media-kept-narrow')
  await allMedia(); await setTypes(['image']) // R-09: bin and types combine; All media clears Kept first
  await PL.page.click(vary)
  await PL.page.waitForTimeout(300)
  const nd = await PL.page.evaluate(() => { const d = document.querySelector('[data-testid="media-inspector"]').getBoundingClientRect(); const g = document.querySelector('[data-testid="media-grid"]').getBoundingClientRect(); const u = document.querySelector('[data-testid="media-use-settings"]').getBoundingClientRect(); return { top: Math.round(d.top), gridBottom: Math.round(g.bottom), bottom: Math.round(d.bottom), useIn: u.bottom <= window.innerHeight && u.right <= window.innerWidth } })
  PL.step(nd.top >= nd.gridBottom - 1 && nd.bottom <= 901 && nd.useIn, `560: the inspector sits under the grid, inside the window, its pinned primary in view (w36-media) ${JSON.stringify(nd)}`)
  await PL.shot('media-detail-image-narrow')
  await setTypes(['video'])
  await PL.page.click(M + '[data-testid="media-tile"] >> nth=0'); await PL.page.waitForTimeout(300)
  await PL.shot('media-detail-video-narrow')
  await setTypes(['image'])
  await PL.page.click(M + '[data-testid="media-select"]')
  await PL.page.click(M + '[data-testid="media-tile"][data-id="imgjob_' + 'b'.repeat(32) + '"]')
  await PL.page.click(M + '[data-testid="media-tile"][data-id="imgjob_' + 'c'.repeat(32) + '"]')
  await PL.shot('media-select-narrow')
  PL.step(await PL.page.locator(M + '[data-testid="media-detail"] [data-testid="media-settings"]').count() === 0 && await PL.page.locator(M + '[data-testid="media-selbar"]').count() === 1, '560: picking two items shows no single detail; the selection bar holds the actions')
  await PL.page.click(M + '[data-testid="media-compare-open"]')
  await PL.page.waitForFunction(() => document.querySelectorAll('[data-testid="media-compare"] img').length === 2, null, { timeout: 4000 }).catch(() => {})
  const ncmp = await PL.page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="media-compare"] .fsp-m-cbox')].map(e => e.getBoundingClientRect()); return b.length === 2 && Math.abs(b[0].width - b[1].width) < 1 && b[1].right <= window.innerWidth })
  PL.step(ncmp && (await PL.noHScroll()).scroll, '560: compare shows both at the same size, inside the tile')
  await PL.shot('media-compare-narrow')
  await PL.page.click(M + '[data-testid="media-compare-close"]')
  await PL.page.click(M + '[data-testid="media-back"]')
  await PL.page.waitForTimeout(200)
  await PL.shot('image-result-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)

  // 11. Media job tiles (step 4b-2 B). The fake ledger already holds the Shoot
  // takes this session submitted; S.extraJobs adds rows the ledger cannot: a
  // failed picture, a failed clip the workbench never held, queued work, and
  // one row whose timestamps are garbage (must not reach relativeTime()).
  const nowS = Date.now() / 1000
  await PL.page.evaluate(n => {
    window.__fake.extraJobs = [
      { module: 'image', job_id: 'imgjob_' + 'q'.repeat(32), state: 'queued', raw_state: 'queued', label: 'Queued rooftop wide', created_at: n - 30, started_at: null, finished_at: null, error: null },
      { module: 'image', job_id: 'imgjob_' + 'x'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Failed lighthouse', created_at: n - 400, started_at: null, finished_at: 'soon', error: 'ComfyUI: checkpoint missing' },
      { module: 'shoot', job_id: 'studio:clip-failed', state: 'failed', raw_state: 'failed', label: 'Apple slow turn v2', created_at: n - 900, started_at: n - 880, finished_at: n - 700, error: 'ComfyUI: out of VRAM at frame 61' },
      { module: 'shoot', job_id: 'studio:clip-queued', state: 'queued', raw_state: 'queued', label: 'The diver turns to camera (10 s)', created_at: n - 42, started_at: null, finished_at: null, error: null },
      // Two failures that finished in the same second, listed in reverse key order: only the tie key orders them.
      { module: 'image', job_id: 'imgjob_' + 'z'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Tie z', created_at: n - 600, started_at: n - 590, finished_at: Math.floor(n) - 500, error: 'ComfyUI: checkpoint missing' },
      { module: 'image', job_id: 'imgjob_' + 'y'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Tie y', created_at: n - 600, started_at: n - 590, finished_at: Math.floor(n) - 500, error: 'ComfyUI: checkpoint missing' }
    ]
  }, nowS)
  await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(M)
  await allMedia()
  await PL.page.waitForSelector(M + '[data-testid="media-job-tile"][data-job="studio:clip-failed"]', { timeout: 10000 }).catch(() => {})
  await PL.page.waitForTimeout(400)
  const jexp = await PL.page.evaluate(async () => {
    const jobs = (await window.fakeRest('/jobs/list', { body: { owner_scope: 'x' } })).jobs
    const ids = (await window.fakeRest('/media/feed', { body: { owner_scope: 'x' } })).items.map(i => i.item_id)
    const t = jobs.filter(j => ['queued', 'running', 'failed'].includes(j.state) && !ids.includes(j.job_id))
    return { running: t.filter(j => j.state === 'running').length, queued: t.filter(j => j.state === 'queued').length, failed: t.filter(j => j.state === 'failed').length }
  })
  const readTiles = () => PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-job-tile"]')].map(t => ({ state: t.dataset.state, module: t.dataset.module, id: t.dataset.job, glyph: t.querySelector('.fsp-m-jobglyph').dataset.glyph, status: t.querySelector('[data-testid="media-job-status"]').textContent, label: t.querySelector('.fsp-m-name').textContent, at: Number(t.dataset.orderAt), reason: (t.querySelector('[data-testid="media-job-details-raw"]') || {}).textContent || '', plain: (t.querySelector('[data-testid="media-job-reason"]') || {}).textContent || '', diag: Boolean(t.querySelector('[data-diagnostic] [data-testid="media-job-details-raw"]')), retry: Boolean(t.querySelector('[data-testid="media-job-retry"]')), use: Boolean(t.querySelector('[data-testid="media-job-use"]')), note: (t.querySelector('[data-testid="media-job-noretry"], [data-testid="media-job-blocked"], [data-testid="media-job-requeued"]') || {}).textContent || '' })))
  const jt = await readTiles()
  const cnt = st => jt.filter(t => t.state === st).length
  PL.step(jt.length > 0 && cnt('running') === jexp.running && cnt('queued') === jexp.queued && cnt('failed') === jexp.failed && jexp.failed >= 3 && jexp.queued >= 2 && jexp.running >= 1, `Media shows exactly the jobs list's queued/running/failed work as tiles ${JSON.stringify({ tiles: jt.length, exp: jexp })}`)
  const cellOrder = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-grid"] > li > *')].map(e => e.dataset.testid))
  PL.step(cellOrder.indexOf('media-tile') === jt.length && cellOrder.slice(0, jt.length).every(t => t === 'media-job-tile'), `job tiles sit at the head of the grid, results after them (${jt.length} job tiles)`)
  const rank = { running: 0, queued: 1, failed: 2 }
  PL.step(jt.every((t, i) => i === 0 || rank[jt[i - 1].state] <= rank[t.state]), `running first, then queued, then failed ${JSON.stringify(jt.map(t => t.state))}`)
  PL.step(jt.filter(t => t.state === 'running').every(t => t.glyph === 'spinner') && jt.filter(t => t.state === 'queued').every(t => t.glyph === 'clock') && jt.filter(t => t.state === 'failed').every(t => t.glyph === 'failed') && new Set(jt.map(t => t.glyph)).size === 3, 'running, queued and failed have three distinct glyphs (spinner ring, clock, cross)')
  PL.step(await PL.page.locator(M + '[data-testid="media-job-tile"][data-state="running"] .fw-spin [data-spinner]').count() === jexp.running && await PL.page.locator(M + '[data-testid="media-job-tile"]:not([data-state="running"]) .fw-spin').count() === 0, 'only running tiles carry the Hermes spinner')
  PL.step(jt.filter(t => t.state !== 'failed').every(t => new RegExp('^' + (t.state === 'queued' ? 'Waiting' : 'Running') + ' \\d+:\\d\\d$').test(t.status)), `in-flight tiles carry an elapsed clock as "Running m:ss" / "Waiting m:ss", no "≥" ${JSON.stringify(jt.filter(t => t.state !== 'failed').map(t => t.status))}`)
  const clockA = (await readTiles()).find(t => t.id === 'studio:clip-queued').status
  await PL.page.waitForTimeout(2300)
  const clockB = (await readTiles()).find(t => t.id === 'studio:clip-queued').status
  PL.step(clockA !== clockB, `the clock ticks while the tile is on screen (${clockA} -> ${clockB})`)
  const resentIds = jt.filter(t => t.state === 'failed' && /^Failed · retried/.test(t.status)).map(t => t.id)
  const failedTiles = jt.filter(t => t.state === 'failed' && !resentIds.includes(t.id))
  PL.step(failedTiles.every(t => t.reason.length > 3 && t.diag && t.plain.length > 3 && t.status.startsWith('Failed')) && failedTiles.some(t => t.reason === 'ComfyUI: out of VRAM at frame 61' && t.plain === 'Ran out of video memory.') && failedTiles.some(t => t.reason === 'ComfyUI: checkpoint missing' && t.plain === 'A model file is missing.'), 'failed tiles say what happened in plain words first; the recorded reason stays in full behind Details (data-diagnostic)')
  const garbage = failedTiles.find(t => t.id === 'imgjob_' + 'x'.repeat(32))
  // The order key (w7-fest): newest first by the recorded finish time (else the creation time), ties by
  // module:job id - a total order, so the arrival order of the jobs list never shows. Each tile's key time
  // is the list's own time for that job, read from the same tiles (no second list read that could differ).
  const failRows = await PL.page.evaluate(async ids => { const rows = (await window.fakeRest('/jobs/list', { body: { owner_scope: 'x' } })).jobs; const at = j => ((typeof j.finished_at === 'number' && j.finished_at > 0 ? j.finished_at : 0) || (typeof j.created_at === 'number' && j.created_at > 0 ? j.created_at : 0)) * 1000; return Object.fromEntries(rows.filter(j => ids.includes(j.job_id)).map(j => [j.job_id, at(j)])) }, failedTiles.map(t => t.id))
  const tileKey = t => t.module + ':' + t.id
  const failOrder = [...failedTiles].sort((a, b) => b.at - a.at || (tileKey(a) < tileKey(b) ? -1 : tileKey(a) > tileKey(b) ? 1 : 0)).map(t => t.id)
  PL.step(failedTiles.length >= 3 && failedTiles.every(t => t.at === failRows[t.id]) && JSON.stringify(failedTiles.map(t => t.id)) === JSON.stringify(failOrder), `failed tiles are newest first, ties by module:job id (${failedTiles.length} tiles ${JSON.stringify(failedTiles.map(t => [t.id.slice(0, 14), t.at]))})`)
  PL.step(garbage && garbage.status === 'Failed', `a failed job with an unusable finish time still renders, without a time (\"${garbage && garbage.status}\")`)
  const chipsB = await binCounts()
  PL.step(chipsB.running === String(jexp.running + jexp.queued) && chipsB.failed === String(jexp.failed - resentIds.length), `the bins count job tiles (E3-A, was the chips): Running ${chipsB.running}, Failed ${chipsB.failed} (${jexp.failed} failed in the list, ${resentIds.length} of them already retried by the Shoot workbench and not counted)`)
  await setBin('running')
  PL.step(await PL.page.locator(M + '[data-testid="media-job-tile"]').count() === jexp.running + jexp.queued && await PL.page.locator(M + '[data-testid="media-tile"]').count() === 0 && await PL.page.locator(M + '[data-testid="media-job-tile"][data-state="failed"]').count() === 0, 'Running shows only waiting and running tiles, no results')
  await setBin('failed')
  PL.step(await PL.page.locator(M + '[data-testid="media-job-tile"]').count() === jexp.failed - resentIds.length && await PL.page.locator(M + '[data-testid="media-job-tile"]:not([data-state="failed"])').count() === 0 && await PL.page.locator(M + '[data-testid="media-tile"]').count() === 0, 'Failed shows only failed tiles (a failure that was sent again is not one)')
  await allMedia()
  await PL.shot('media-jobs-wide')
  // Retry exists only where a real path does: a Shoot job the workbench holds
  // a recorded request for. Everything else says why not, in words.
  const ledgerIds = await PL.page.evaluate(() => Object.keys(window.__fake.shootJobs))
  PL.step(failedTiles.every(t => (t.retry || t.use) ? t.module === 'shoot' && ledgerIds.includes(t.id) : /cannot be retried|Made before this session|Not retryable|Requeued/.test(t.note)), `Retry / Use these settings only on held Shoot jobs; every other failed tile says why not ${JSON.stringify(failedTiles.map(t => ({ id: t.id.slice(0, 14), retry: t.retry, use: t.use, note: t.note.slice(0, 32) })))}`)
  const notHeld = failedTiles.find(t => t.id === 'studio:clip-failed')
  // Wording changed to the standard's plain language (design change); the rule is the same: no Retry, and it says why.
  PL.step(notHeld && !notHeld.retry && !notHeld.use && /Made before this session/.test(notHeld.note), 'a failed take the workbench never held has no Retry and says so')
  const imgFails = failedTiles.filter(t => t.module === 'image')
  PL.step(imgFails.length >= 1 && imgFails.every(t => !t.retry && !t.use && /cannot be retried/.test(t.note)), 'a failed picture has no Retry (its settings are not recorded) and says so')
  const retryTile = failedTiles.find(t => t.retry)
  PL.step(Boolean(retryTile), `a failed Shoot job the workbench holds offers Retry (${retryTile ? retryTile.id.slice(0, 16) : 'none: ' + JSON.stringify(failedTiles.map(t => [t.id.slice(0, 14), t.retry, t.use, t.note.slice(0, 30)]))})`)
  if (retryTile) {
    const k = parseInt(retryTile.id.slice(7, 15), 10)
    const before = await PL.page.evaluate(() => window.__fake.shootSubmits.length)
    const orig = await PL.page.evaluate(k => window.__fake.shootSubmits[k - 1], k)
    // R2: pill = the failed count the bar's indicator carries (data-failed; narrow shows the number alone).
    const failCount = () => PL.page.evaluate(() => ({ pill: Number(((document.querySelector('[data-testid="film-suite-jobs-toggle"]') || { dataset: {} }).dataset.failed) || 0), chip: Number(((document.querySelector('[data-testid="film-suite-media"] [data-testid="media-bin"][data-bin="failed"] .fml-bincount') || { textContent: 'NaN' }).textContent)), rowsFailed: document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"][data-state="failed"]').length }))
    const panelWasOpen = (await PL.page.locator('[data-testid="film-suite-jobs"]').count()) > 0
    if (!panelWasOpen) { await PL.page.click('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForTimeout(400) }
    const failBefore = await failCount()
    await PL.page.click(M + `[data-testid="media-job-tile"][data-job="${retryTile.id}"] [data-testid="media-job-retry"]`)
    await PL.page.waitForFunction(n => window.__fake.shootSubmits.length > n, before, { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(1500)
    const after = await PL.page.evaluate(n => ({ count: window.__fake.shootSubmits.length - n, last: window.__fake.shootSubmits[window.__fake.shootSubmits.length - 1] }), before)
    PL.step(after.count === 1 && after.last.args.prompt === orig.args.prompt && JSON.stringify(after.last.args) === JSON.stringify(orig.args) && after.last.target_id === orig.target_id && after.last.client_request_id !== orig.client_request_id && orig.args.prompt.length > 3, `Retry on a Media tile sends exactly one /submit: literal recorded prompt \"${orig.args.prompt}\", same args, same target, new request id ${JSON.stringify({ n: after.count })}`)
    PL.step(await PL.page.locator(M + `[data-testid="media-job-tile"][data-job="${retryTile.id}"] [data-testid="media-job-requeued"]`).count() === 1 && await PL.page.locator(M + `[data-testid="media-job-tile"][data-job="${retryTile.id}"] [data-testid="media-job-retry"]`).count() === 0, 'the tile says it was queued again and offers no second Retry')
    // Round 2 (c): a re-sent failure is not a failure any more (chips, header pill, Jobs panel).
    await PL.page.waitForTimeout(600)
    // R2: the Retry click outside closed the jobs popover; open it again to count its rows.
    if (!(await PL.page.locator('[data-testid="film-suite-jobs"]').count())) { await PL.page.click('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForTimeout(400) }
    const failAfter = await failCount()
    const resentTile = await PL.page.evaluate(id => { const t = document.querySelector(`[data-testid="film-suite-media"] [data-testid="media-job-tile"][data-job="${id}"]`); return { status: t.querySelector('[data-testid="media-job-status"]').textContent, note: t.querySelector('[data-testid="media-job-requeued"]').textContent, newJob: t.querySelector('[data-testid="media-job-requeued"]').dataset.newJob } }, retryTile.id)
    const resentOrder = await readTiles()
    if (!panelWasOpen) { await PL.page.click('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForTimeout(300) }
    PL.step(failBefore.rowsFailed >= 1 && failAfter.chip === failBefore.chip - 1 && failAfter.pill === failBefore.pill - 1 && failAfter.rowsFailed === failBefore.rowsFailed - 1, `a re-sent failure no longer counts as failed: Media Failed bin ${failBefore.chip} -> ${failAfter.chip}, header pill ${failBefore.pill} -> ${failAfter.pill}, Jobs panel failed rows ${failBefore.rowsFailed} -> ${failAfter.rowsFailed}`)
    PL.step(resentTile.status === 'Failed · retried' && /^Retried\./.test(resentTile.note) && Boolean(resentTile.newJob) && resentOrder.findIndex(t => t.id === retryTile.id) > resentOrder.map(t => t.state === 'failed' && !/^Failed · retried/.test(t.status)).lastIndexOf(true), `the re-sent tile says "${resentTile.status}", sorts after the real failures and points to the new job: "${resentTile.note}" (new job ${resentTile.newJob})`)
  }
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(400)
  const mj = await PL.noHScroll()
  PL.step(mj.scroll && mj.page && await PL.page.locator(M + '[data-testid="media-job-tile"]').count() > 0, `560x900 Media with job tiles: no horizontal scroll ${JSON.stringify(mj.offenders)}`)
  const jobFit = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-job-tile"]')].every(t => { const r = t.getBoundingClientRect(), a = [...t.querySelectorAll('*')]; return r.right <= window.innerWidth + 1 && a.every(e => e.getBoundingClientRect().right <= r.right + 1) }))
  PL.step(jobFit, '560: everything in a job tile (reason, note, buttons) stays inside the tile')
  // E3-A at 560: the bin select and the type toggles replace the chip row; the select lists every bin with its count.
  const chipsAt560 = await PL.page.evaluate(() => {
    const m = document.querySelector('[data-testid="film-suite-media"]'); const mr = m.getBoundingClientRect()
    const binSel = m.querySelector('[data-testid="media-lib-bin"]')
    const chips = [binSel, ...m.querySelectorAll('[data-testid="media-search"], [data-testid="media-lib-more"], [data-testid="media-select"]')].filter(Boolean).map(b => { const r = b.getBoundingClientRect(); return { f: b.dataset.type || 'bin', l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, clipped: b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 1 } })
    const hit = chips.filter((a, i) => chips.some((b, j) => j > i && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5)).length
    const opts = binSel ? [...binSel.options].map(o => o.value + ':' + o.textContent) : []
    const running = m.querySelector('[data-testid="media-job-tile"][data-state="running"] .fsp-m-frame'); const probe = document.createElement('i'); probe.style.color = 'var(--ui-accent)'; m.appendChild(probe); const accent = getComputedStyle(probe).color; probe.remove()
    const live = m.querySelectorAll('[data-testid="media-job-tile"][data-state="running"], [data-testid="media-job-tile"][data-state="queued"]').length
    return { n: chips.length, inside: chips.every(c => c.l >= mr.left - 0.5 && c.r <= mr.right + 0.5 && c.w > 20), clippedText: chips.filter(c => c.clipped).length, hidden: m.scrollWidth > m.clientWidth + 1, hit, opts, live, progress: opts.find(o => /^running:Running \d+$/.test(o)), runOutline: running ? getComputedStyle(running).outlineColor : null, accent }
  })
  PL.step(chipsAt560.n === 4 /* w36-media: place select, search, View options, Select */ && chipsAt560.inside && chipsAt560.clippedText === 0 && !chipsAt560.hidden && chipsAt560.hit === 0 && chipsAt560.live > 0 && chipsAt560.progress === 'running:Running ' + chipsAt560.live && chipsAt560.opts.length >= 6, `560 Media: the place select and the ${chipsAt560.n - 1} bar controls lie fully inside the screen, none clipped (${chipsAt560.hidden ? 'library overflows' : 'no overflow'}), ${chipsAt560.hit} overlap; the select offers "${chipsAt560.progress}" (E3-A, was the chip row) ${JSON.stringify(chipsAt560)}`)
  PL.step(chipsAt560.runOutline && chipsAt560.runOutline !== chipsAt560.accent, `a running job tile does not use the selected/gold border: running outline ${chipsAt560.runOutline} vs selected colour ${chipsAt560.accent}`)
  await PL.shot('media-jobs-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  await PL.page.evaluate(() => { window.__fake.extraJobs = [] })

  // 12. Lightbox (step 4b-2 C)
  const LB = '[data-testid="lightbox"]'
  await allMedia()
  const tileIds = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].map(t => ({ id: t.dataset.id, kind: t.dataset.kind, kept: t.dataset.kept })))
  const firstImg = tileIds.find(t => t.kind === 'image')
  const bigImg = 'imgjob_' + 'c'.repeat(32)
  PL.step(await PL.page.locator(LB).count() === 0, 'no lightbox until asked')
  const bodyOverflowBefore = await PL.page.evaluate(() => document.body.style.overflow)
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${bigImg}"]`)
  await PL.page.waitForSelector(LB + ' [data-testid="lb-image"]', { timeout: 5000 }).catch(() => {})
  PL.step(await PL.page.locator(LB).count() === 1 && await PL.page.locator(LB).getAttribute('role') === 'dialog' && await PL.page.locator(LB).getAttribute('aria-modal') === 'true' && (await PL.page.locator(LB).getAttribute('aria-label')).startsWith('Large view'), 'double click on a tile opens the large view as a labelled modal dialog')
  const lbOpen = await PL.page.evaluate(() => { const l = document.querySelector('[data-testid="lightbox"]'); return { inside: l.contains(document.activeElement), ownFocus: document.activeElement === l } })
  PL.step(lbOpen.inside, `focus moves into the dialog on open ${JSON.stringify(lbOpen)}`)
  const lbGeo = await PL.page.evaluate(() => { const l = document.querySelector('[data-testid="lightbox"]').getBoundingClientRect(), p = document.querySelector('[data-testid="film-suite-page"]').getBoundingClientRect(); const img = document.querySelector('[data-testid="lb-image"]'); const st = document.querySelector('[data-testid="lb-stage"]').getBoundingClientRect(); const ir = img.getBoundingClientRect(); return { covers: Math.abs(l.width - p.width) < 2 && Math.abs(l.height - p.height) < 2, mode: img.dataset.mode, w: Math.round(ir.width), h: Math.round(ir.height), stageW: Math.round(st.width), stageH: Math.round(st.height), nat: img.naturalWidth, inside: ir.right <= st.right + 1 && ir.bottom <= st.bottom + 1 && ir.left >= st.left - 1 && ir.top >= st.top - 1 } })
  PL.step(lbGeo.covers && lbGeo.mode === 'fit' && lbGeo.nat === 1600 && lbGeo.inside && lbGeo.w < lbGeo.nat && (Math.abs(lbGeo.h - lbGeo.stageH) <= 20 || Math.abs(lbGeo.w - lbGeo.stageW) <= 20), `the overlay covers the page; a 1600 px picture is fitted into the stage, not left at natural size ${JSON.stringify(lbGeo)}`)
  await PL.shot('lightbox-image-wide')
  const lbLook = await PL.page.evaluate(() => { const l = document.querySelector('[data-testid="lightbox"]'); const bg = getComputedStyle(l).backgroundColor; const alpha = /^rgba/.test(bg) ? Number(bg.split(',')[3]) : 1
    const probe = ['lb-info', 'lb-count'].map(id => { const r = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect(); const e = document.elementFromPoint(r.left + 4, r.top + r.height / 2); return Boolean(e && l.contains(e)) })
    const nav = document.querySelector('[data-testid="lb-next"]'); const nr = nav.getBoundingClientRect()
    return { alpha, probe, navPx: parseFloat(getComputedStyle(nav).fontSize), navW: Math.round(nr.width), navH: Math.round(nr.height), navC: window.__contrast(nav) } })
  PL.step(lbLook.alpha === 1 && lbLook.probe.every(Boolean), `the overlay is opaque: the page behind cannot show through the bar or the details ${JSON.stringify(lbLook)}`)
  // w10-shared item 8 (type scale 12/11/14, lightbox 34 px glyphs removed): the arrow glyph is the title size; the target stays large.
  PL.step(lbLook.navPx === 14 && lbLook.navW >= 40 && lbLook.navH >= 200 && lbLook.navC >= 4.5, `the previous/next arrows: title-size glyph (${lbLook.navPx}px = 14), large ${lbLook.navW}x${lbLook.navH} target and AA contrast (${lbLook.navC})`)
  const lbBtn = await PL.page.evaluate(() => {
    const R = s => { const e = document.querySelector(`[data-testid="${s}"]`); const b = e.getBoundingClientRect(); return { w: b.width, h: b.height, l: b.left, r: b.right } }
    const st = document.querySelector('[data-testid="lb-stage"]').getBoundingClientRect(); const wrap = st.parentElement ? document.querySelector('.fsp-lb-stagewrap').getBoundingClientRect() : st
    // w15-shell MED-051: no key legend line any more; the contrast probe reads the Close icon button (ghost icon, AA).
    const hint = document.querySelector('[data-testid="lb-close"]')
    const nums = c => (String(c).match(/[0-9.]+/g) || []).map(Number); const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    let base = null; for (let n = hint; n && !base; n = n.parentElement) { const c = nums(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] >= 0.99) base = c.slice(0, 3) } base = base || [21, 23, 26]
    const fg = nums(getComputedStyle(hint).color).slice(0, 3); const a = lum(fg), b = lum(base)
    return { prev: R('lb-prev'), next: R('lb-next'), close: R('lb-close'), wrap: { l: wrap.left, r: wrap.right }, hintPx: parseFloat(getComputedStyle(hint).fontSize), hintC: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, hintText: hint.textContent, legend: document.querySelectorAll('.fsp-lb [data-testid="lb-keys"]').length }
  })
  PL.step(lbBtn.prev.w >= 40 && lbBtn.prev.h >= 40 && lbBtn.next.w >= 40 && lbBtn.next.h >= 40 && Math.abs(lbBtn.prev.w - lbBtn.next.w) < 0.5 && Math.abs(lbBtn.prev.h - lbBtn.next.h) < 0.5 && Math.abs((lbBtn.prev.l - lbBtn.wrap.l) - (lbBtn.wrap.r - lbBtn.next.r)) < 1.5 && lbBtn.close.w >= 28 && Math.abs(lbBtn.close.w - lbBtn.close.h) < 0.5 && lbBtn.legend === 0 && lbBtn.hintPx >= __typeFloor && lbBtn.hintC >= 4.5, `lightbox: Previous ${Math.round(lbBtn.prev.w)}x${Math.round(lbBtn.prev.h)} / Next ${Math.round(lbBtn.next.w)}x${Math.round(lbBtn.next.h)} px are symmetric (edge gaps ${Math.round(lbBtn.prev.l - lbBtn.wrap.l)} / ${Math.round(lbBtn.wrap.r - lbBtn.next.r)}), Close ${Math.round(lbBtn.close.w)}x${Math.round(lbBtn.close.h)} px (square ghost icon, --fw-ctl-h), no key legend (${lbBtn.legend}), Close at ${lbBtn.hintPx}px / ${lbBtn.hintC}:1`)
  await PL.page.click(LB + ' [data-testid="lb-zoom"]'); await PL.page.waitForTimeout(200)
  const lbActual = await PL.page.evaluate(() => { const img = document.querySelector('[data-testid="lb-image"]'); const r = img.getBoundingClientRect(); const st = document.querySelector('[data-testid="lb-stage"]'); return { mode: img.dataset.mode, w: Math.round(r.width), h: Math.round(r.height), nat: img.naturalWidth, pressed: document.querySelector('[data-testid="lb-zoom"]').getAttribute('aria-pressed'), label: document.querySelector('[data-testid="lb-zoom"]').textContent, scrolls: st.scrollHeight > st.clientHeight + 1 || st.scrollWidth > st.clientWidth + 1 } })
  PL.step(lbActual.mode === 'actual' && lbActual.w === lbActual.nat && lbActual.h === lbActual.nat && lbActual.pressed === 'true' && lbActual.label === 'Fit' && lbActual.scrolls, `1:1 shows one picture pixel per screen pixel, the button now says Fit, and the stage scrolls ${JSON.stringify(lbActual)}`)
  await PL.page.click(LB + ' [data-testid="lb-zoom"]'); await PL.page.waitForTimeout(200)
  PL.step((await PL.page.locator(LB + ' [data-testid="lb-image"]').getAttribute('data-mode')) === 'fit' && (await PL.page.textContent(LB + ' [data-testid="lb-zoom"]')) === '1:1', 'Fit toggles back to the fitted view')
  const cap = await PL.page.evaluate(() => ({ count: document.querySelector('[data-testid="lb-count"]').textContent, prompt: document.querySelector('[data-testid="lb-prompt"]').textContent, title: document.querySelector('.fsp-lb-title').textContent, settings: document.querySelector('[data-testid="lb-settings"]').textContent, useBtn: Boolean(document.querySelector('[data-testid="lb-use-settings"]')), keep: Boolean(document.querySelector('[data-testid="lb-keep"]')) }))
  PL.step(/^\d+ \/ \d+$/.test(cap.count) && cap.prompt === 'Apple study cfg 2' && cap.title === 'Apple study cfg 2' && /Seed\s*11/.test(cap.settings) && cap.useBtn && cap.keep, `label, literal prompt, settings, Keep and Use these settings are there ${JSON.stringify({ c: cap.count, t: cap.title })}`)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  PL.step(await PL.page.locator(LB).count() === 0 && await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.id) === bigImg, 'Esc closes the large view and focus returns to the tile that opened it')
  // Navigation from the first picture
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${firstImg.id}"]`)
  await PL.page.waitForSelector(LB + ' [data-testid="lb-image"]', { timeout: 5000 }).catch(() => {})
  PL.step(/^1 \/ \d+$/.test(await PL.page.textContent('[data-testid="lb-count"]')) && await PL.page.getAttribute(LB + ' [data-testid="lb-prev"]', 'aria-disabled') === 'true' && await PL.page.getAttribute(LB + ' [data-testid="lb-next"]', 'aria-disabled') === null /* Design change w36-disabled 1 Media (not a weakened check): an off control is aria-disabled, focusable, and names why */, 'first item: Previous is disabled, Next is not (no wrap)')
  await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(250)
  PL.step(/^2 \//.test(await PL.page.textContent('[data-testid="lb-count"]')), 'Right arrow moves to the next result')
  await PL.page.keyboard.press('ArrowLeft'); await PL.page.waitForTimeout(200)
  PL.step(/^1 \//.test(await PL.page.textContent('[data-testid="lb-count"]')), 'Left arrow moves back')
  await PL.page.click(LB + ' [data-testid="lb-next"]'); await PL.page.waitForTimeout(200)
  PL.step(/^2 \//.test(await PL.page.textContent('[data-testid="lb-count"]')), 'the Next button does the same')
  await PL.page.click(LB + ' [data-testid="lb-prev"]'); await PL.page.waitForTimeout(200)
  const nItems = tileIds.length
  await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="film-suite-media-tab"]'); if (b) b.focus() })
  PL.step(await PL.page.evaluate(() => Boolean(document.activeElement.closest('[data-testid="lightbox"]'))), 'focus sent to the page behind is pulled back into the dialog')
  const trap = []
  for (let i = 0; i < 16; i += 1) { await PL.page.keyboard.press('Tab'); trap.push(await PL.page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-testid="lightbox"]')))) }
  for (let i = 0; i < 6; i += 1) { await PL.page.keyboard.press('Shift+Tab'); trap.push(await PL.page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-testid="lightbox"]')))) }
  PL.step(trap.every(Boolean), `Tab and Shift+Tab never leave the dialog (${trap.length} presses)`)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  PL.step(await PL.page.locator(LB).count() === 0 && await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.id) === firstImg.id, 'after Tab presses, Esc still closes and focus returns to the opener tile')
  await PL.page.focus(M + `[data-testid="media-tile"][data-id="${firstImg.id}"]`)
  await PL.page.keyboard.press('Enter'); await PL.page.waitForSelector(LB, { timeout: 3000 }).catch(() => {})
  PL.step(await PL.page.locator(LB).count() === 1, 'Enter on a focused tile opens the large view')
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  PL.step(await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.id) === firstImg.id, 'Esc after Enter returns focus to that tile')
  await PL.page.click(M + `[data-testid="media-tile"][data-id="${firstImg.id}"]`)
  await PL.page.click(M + '[data-testid="media-open-large"]'); await PL.page.waitForSelector(LB, { timeout: 3000 }).catch(() => {})
  PL.step(await PL.page.locator(LB).count() === 1, 'the detail panel has an \"Open large\" button that opens it too')
  await PL.page.click(LB + ' [data-testid="lb-close"]'); await PL.page.waitForTimeout(250)
  PL.step(await PL.page.locator(LB).count() === 0 && await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.testid) === 'media-open-large', 'closing with the Close button returns focus to \"Open large\"')
  // Keep from the large view: same route as Media, once
  const unkept = tileIds.filter(t => t.kind === 'image' && t.kept === 'false' && t.id !== bigImg).map(t => t.id)
  const keepsB4 = await PL.page.evaluate(() => window.__fake.keeps.length)
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${unkept[0]}"]`); await PL.page.waitForSelector(LB + ' button[data-testid="lb-keep"]', { timeout: 3000 }).catch(() => {})
  // w36-media approval 2: Keep is the flag (no star) in the large view too; the word stays for screen readers.
  PL.step(await PL.page.evaluate(q => { const b = document.querySelector(q); return Boolean(b && b.querySelector('svg') && b.textContent.trim() === 'Keep' && !/[☆★]/.test(b.textContent)) }, LB + ' [data-testid="lb-keep"]'), 'an unkept picture offers Keep (the flag) in the large view')
  await PL.page.click(LB + ' [data-testid="lb-keep"]')
  await PL.page.waitForSelector(LB + ' [data-testid="lb-keep"].is-kept', { timeout: 4000 }).catch(() => {})
  const kk = await PL.page.evaluate(n => window.__fake.keeps.slice(n), keepsB4)
  PL.step(kk.length === 1 && kk[0].image_producer_job_id === unkept[0] && (await PL.page.textContent(LB + ' [data-testid="lb-keep"]')).includes('Kept') && await PL.page.locator(LB + ' button[data-testid="lb-keep"]').count() === 0, 'Keep in the large view goes through the /keep route once and the control turns into \"Kept\"')
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(300)
  await PL.page.waitForFunction(id => { const t = document.querySelector(`[data-testid="media-tile"][data-id="${id}"]`); return t && t.dataset.kept === 'true' }, unkept[0], { timeout: 5000 }).catch(() => {})
  PL.step(await PL.page.locator(M + `[data-testid="media-tile"][data-id="${unkept[0]}"]`).getAttribute('data-kept') === 'true', 'the Media tile behind is kept too')
  // Use these settings
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${bigImg}"]`); await PL.page.waitForSelector(LB + ' [data-testid="lb-use-settings"]', { timeout: 3000 }).catch(() => {})
  const subsB4 = await PL.page.evaluate(() => window.__fake.submits.length)
  await PL.page.click(LB + ' [data-testid="lb-use-settings"]'); await PL.page.waitForTimeout(600)
  PL.step(await PL.page.locator(LB).count() === 0 && await PL.page.locator('[data-testid="film-suite-page"]').getAttribute('data-module') === 'image' && await PL.page.locator('[data-slot="image"]').getAttribute('hidden') === null && await PL.page.evaluate(n => window.__fake.submits.length === n, subsB4) && await PL.page.inputValue(S2 + 'input[aria-label="Seed"]') === '11', 'Use these settings closes the large view and puts the picture\'s settings into Image; nothing starts')
  // Clip: the SAME player as Shoot
  await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(M)
  await allMedia()
  const clipTile = await PL.page.evaluate(() => { const t = [...document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"]')].find(x => x.dataset.kind === 'video'); return t ? t.dataset.id : null })
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${clipTile}"]`); await PL.page.waitForSelector(LB + ' [data-testid="fsh-player"]', { timeout: 4000 }).catch(() => {})
  await PL.page.waitForFunction(() => { const v = document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]'); return v && v.readyState >= 1 }, null, { timeout: 6000 }).catch(() => {})
  const clipLb = await PL.page.evaluate(() => { const l = document.querySelector('[data-testid="lightbox"]'); const v = l.querySelector('[data-testid="fsh-video"]'); return { kind: l.dataset.kind, player: Boolean(l.querySelector('[data-testid="fsh-player"]')), bar: Boolean(l.querySelector('[data-testid="fsh-bar"] [data-testid="fsh-play"]')), step: Boolean(l.querySelector('[data-testid="fsh-step-fwd"]')), tc: (l.querySelector('[data-testid="fsh-timecode"]') || {}).textContent, ready: v ? v.readyState : -1, poster: Boolean(l.querySelector('[data-testid="lb-poster"]')), w: v ? Math.round(v.getBoundingClientRect().width) : 0, native: v ? v.controls : null } })
  PL.step(clipLb.kind === 'video' && clipLb.player && clipLb.bar && clipLb.step && /\/ 5 s 00 f$/.test(clipLb.tc || '') /* w39-p2-video: total = length */ && clipLb.ready >= 1 && !clipLb.poster && clipLb.native === false, `a clip opens in the SAME custom player as Shoot (bar, frame step, timecode, no native controls) ${JSON.stringify(clipLb)}`)
  PL.step(clipLb.w > 500, `the clip is shown large (${clipLb.w}px wide)`)
  await PL.shot('lightbox-clip-wide')
  await PL.page.click(LB + ' [data-testid="fsh-play"]'); await PL.page.waitForTimeout(700)
  const playing = await PL.page.evaluate(() => { const v = document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]'); return { paused: v.paused, t: v.currentTime } })
  PL.step(!playing.paused && playing.t > 0, `the clip plays in the large view (${playing.t.toFixed(2)} s)`)
  await PL.page.click(LB + ' [data-testid="fsh-play"]'); await PL.page.waitForTimeout(200)
  await PL.page.evaluate(() => { document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime = 1 }); await PL.page.waitForTimeout(250)
  const countBefore = await PL.page.textContent('[data-testid="lb-count"]')
  const tBefore = await PL.page.evaluate(() => document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime)
  await PL.page.focus(LB + ' [data-testid="fsh-player"]')
  await PL.page.keyboard.press('.'); await PL.page.waitForTimeout(300) // R-04 (lane fs-media): frame step is , / . in the large view; the arrows always move between results (Media3)
  const tAfter = await PL.page.evaluate(() => document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime)
  PL.step(await PL.page.textContent('[data-testid="lb-count"]') === countBefore && tAfter > tBefore, `in the large view . steps one frame (${tBefore.toFixed(3)} -> ${tAfter.toFixed(3)}) and do not change the result (${countBefore})`)
  PL.step(await PL.page.locator(LB + ' [data-testid="lb-zoom"]').count() === 0, 'no 1:1 toggle for a clip (no dead button)')
  PL.step(await PL.page.locator(LB + ' [data-testid="lb-open-shoot"]').count() === 1 && await PL.page.locator(LB + ' [data-testid="lb-use-settings"]').count() === 0 && await PL.page.locator(LB + ' [data-testid="lb-keep"]').count() === 0, 'a clip offers Open in Shoot, not the picture-only actions')
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  PL.step(await PL.page.locator(LB).count() === 0 && await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.id) === clipTile, 'Esc with the player focused still closes; focus returns to the clip tile')
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${clipTile}"]`); await PL.page.waitForSelector(LB, { timeout: 3000 }).catch(() => {})
  await PL.page.click(LB + ' [data-testid="lb-next"]'); await PL.page.waitForTimeout(400)
  PL.step(await PL.page.locator(LB).getAttribute('data-kind') === 'image' && await PL.page.locator('[data-testid="fsh-player"]').count() === await PL.page.locator('[data-slot="shoot"] [data-testid="fsh-player"]').count(), 'Next from a clip lands on a picture; its player is gone (no stray video)')
  await PL.page.click(LB + ' [data-testid="lb-prev"]'); await PL.page.waitForTimeout(500)
  PL.step(await PL.page.locator(LB).getAttribute('data-kind') === 'video' && await PL.page.locator(LB + ' [data-testid="fsh-player"]').count() === 1, 'Previous returns to the clip with its player')
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(200)
  // 560 x 900: image and clip
  await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(500)
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="l"]')); await PL.page.waitForTimeout(300)
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${bigImg}"]`); await PL.page.waitForSelector(LB + ' [data-testid="lb-image"]', { timeout: 5000 }).catch(() => {})
  await PL.page.waitForTimeout(300)
  const lbN = await PL.noHScroll()
  const lbInfo = await PL.page.evaluate(() => { const i = document.querySelector('[data-testid="lb-info"]').getBoundingClientRect(); const st = document.querySelector('[data-testid="lb-stage"]').getBoundingClientRect(); const ir = document.querySelector('[data-testid="lb-image"]').getBoundingClientRect(); const top = document.querySelector('.fsp-lb-top').getBoundingClientRect(); return { infoInside: i.right <= window.innerWidth + 1 && i.bottom <= window.innerHeight + 1, stageH: Math.round(st.height), imgInside: ir.right <= st.right + 1 && ir.bottom <= st.bottom + 1, topInside: top.right <= window.innerWidth + 1 } })
  PL.step(lbN.scroll && lbN.page && lbInfo.infoInside && lbInfo.imgInside && lbInfo.topInside && lbInfo.stageH > 200, `560x900 large view of a picture: no horizontal scroll, picture and details inside the screen ${JSON.stringify(lbInfo)}`)
  await PL.shot('lightbox-image-narrow')
  // The page behind does not scroll while the overlay is open: no wheel event over the overlay
  // reaches the page behind, and the document itself does not scroll. scrollTop of the grid is
  // reported but not asserted: with live job tiles the grid re-lays out under the overlay and
  // moves by a few dozen px with no input at all (seen while idle), which is not wheel leakage.
  const behind = () => PL.page.evaluate(() => { const grid = document.querySelector('[data-testid="film-suite-media"] [data-testid="media-grid"]'); const out = []; for (let e = grid; e && e !== document.documentElement; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2) out.push({ cls: String(e.className).slice(0, 24), top: e.scrollTop }); return { scrollers: out, doc: document.scrollingElement.scrollTop } })
  await PL.page.evaluate(() => { window.__wheelBehind = 0; const grid = document.querySelector('[data-testid="film-suite-media"] [data-testid="media-grid"]'); window.__wheelGrid = () => { window.__wheelBehind += 1 }; grid.addEventListener('wheel', window.__wheelGrid, { passive: true }) })
  const b0 = await behind()
  await PL.page.waitForTimeout(300)
  const bIdle = await behind()
  await PL.page.mouse.move(280, 400)
  const overOverlay = await PL.page.evaluate(() => { const hit = document.elementFromPoint(280, 400); return Boolean(hit && hit.closest('[data-testid="lightbox"]')) })
  await PL.page.mouse.wheel(0, 600); await PL.page.waitForTimeout(300)
  const b1 = await behind()
  const wheelBehind = await PL.page.evaluate(() => { const grid = document.querySelector('[data-testid="film-suite-media"] [data-testid="media-grid"]'); grid.removeEventListener('wheel', window.__wheelGrid); return window.__wheelBehind })
  PL.step(b0.scrollers.length >= 1 && overOverlay && wheelBehind === 0 && b1.doc === 0, `the page behind does not scroll under the overlay: pointer over overlay=${overOverlay}, wheel events reaching the grid=${wheelBehind} (grid scrollTop before/idle/after wheel: ${JSON.stringify(b0.scrollers)} / ${JSON.stringify(bIdle.scrollers)} / ${JSON.stringify(b1.scrollers)})`)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  await libOption(PL.page, M, 'media-size', sel => PL.page.click(sel + ' [data-size="m"]')); await PL.page.waitForTimeout(200)
  await PL.page.dblclick(M + `[data-testid="media-tile"][data-id="${clipTile}"]`); await PL.page.waitForSelector(LB + ' [data-testid="fsh-player"]', { timeout: 4000 }).catch(() => {})
  await PL.page.waitForTimeout(700)
  const clipN = await PL.page.evaluate(() => { const v = document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]'); const r = v.getBoundingClientRect(); const bar = document.querySelector('[data-testid="lightbox"] [data-testid="fsh-bar"]').getBoundingClientRect(); const i = document.querySelector('[data-testid="lb-info"]').getBoundingClientRect(); return { vw: Math.round(r.width), inside: r.right <= window.innerWidth + 1 && bar.right <= window.innerWidth + 1 && bar.bottom <= i.top + 1, ar: r.width / r.height } })
  const clipNs = await PL.noHScroll()
  PL.step(clipNs.scroll && clipNs.page && clipN.inside && clipN.vw > 300 && Math.abs(clipN.ar - 16 / 9) < 0.15, `560x900 large view of a clip: player and its bar inside the screen, above the details ${JSON.stringify(clipN)}`)
  await PL.shot('lightbox-clip-narrow')
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(150)
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  // Module takes: Image and Shoot "Open large"
  await PL.page.click('[data-testid="media-back"]'); await PL.page.waitForTimeout(200)
  await PL.page.click('[data-testid="frame-page-image"]'); await PL.page.waitForTimeout(300)
  const imgLarge = PL.page.locator('[data-slot="image"] [data-testid="fim-open-large"]:not([disabled]):not([aria-disabled="true"])')
  if (await imgLarge.count()) {
    await imgLarge.first().click(); await PL.page.waitForSelector('[data-slot="image"] .fw.is-viewer', { timeout: 3000 }).catch(() => {})
    PL.step(await PL.page.locator('[data-slot="image"] .fw.is-viewer').count() === 1 && await PL.page.locator(LB).count() === 0, 'Image module: \"Full view\" shows the picture alone on the page (no lightbox)')
    await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
    PL.step(await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.testid) === 'fim-open-large', 'closing returns focus to the module button')
  } else {
    PL.step(await PL.page.locator('[data-slot="image"] [data-testid="image-result"] img').count() === 0 || (await PL.page.locator('[data-slot="image"] [data-testid="fim-keep"]:not([disabled]):not([aria-disabled="true"])').count()) === 0, 'Image module: no finished, listed picture on screen, so no \"Open large\" button is offered')
  }
  await PL.page.click('[data-testid="frame-page-shoot"]'); await PL.page.waitForTimeout(400)
  await PL.page.click('[data-slot="shoot"] [data-testid="fsh-takes"] [data-testid="fsh-take"][data-state="done"]').catch(() => {})
  await PL.page.waitForTimeout(400)
  const shLarge = PL.page.locator('[data-slot="shoot"] [data-testid="fsh-open-large"]')
  PL.step(await shLarge.count() === 1, 'Shoot module: a finished, listed take offers \"Open large\"')
  if (await shLarge.count()) {
    await shLarge.first().click(); await PL.page.waitForSelector(LB + ' [data-testid="fsh-player"]', { timeout: 4000 }).catch(() => {})
    PL.step(await PL.page.locator(LB).getAttribute('data-kind') === 'video' && await PL.page.locator(LB + ' [data-testid="fsh-player"]').count() === 1, 'Shoot module: \"Open large\" opens the shown clip in the shared player')
    await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
    PL.step(await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.testid) === 'fsh-open-large', 'closing returns focus to the Shoot button')
  }
  await PL.page.click('[data-testid="frame-page-image"]'); await PL.page.waitForTimeout(200)

  // Bridge through the page mount: same handlers as clicks, own window id.
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 600; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  await PL.page.waitForTimeout(1800)
  const bw = await PL.page.evaluate(() => ({ windows: [...window.__fake.bridge.windows], state: window.__fake.bridge.state }))
  PL.step(bw.windows.length === 1 && /^win_[0-9a-f]{32}$/.test(bw.windows[0]) && bw.state.surface_visible === true && bw.state.mode === 'manual', `the page mount publishes its own bridge snapshot (${bw.windows.length} window, mode ${bw.state && bw.state.mode})`)
  let ack = await agent('set_manual_prompt', { text: 'a lighthouse at dusk' })
  PL.step(ack && ack.ok && (await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]')) === 'a lighthouse at dusk', 'agent: set_manual_prompt writes the page prompt')
  ack = await agent('select_tile', { axis: 'style', key: 'example_style' })
  const noteText = await PL.page.textContent(S2 + '[data-testid="agent-note"]').catch(() => '')
  // Design change (package 2): Image has no template tiles, so the agent's
  // select_tile on a tile axis is refused with a reason, like a missing control.
  PL.step(ack && !ack.ok && (ack.reason_code === 'image_templates_removed' || (!PL.catalogHasAxes && ack.reason_code === 'image_option_unknown')) && await PL.page.locator(S2 + '[data-blk="templates"]').count() === 0 && (await PL.page.inputValue(S2 + 'textarea[aria-label="Prompt"]')) === 'a lighthouse at dusk', `agent: select_tile is refused (templates are gone) and the prompt is unchanged (${JSON.stringify(ack && { ok: ack.ok, reason: ack.reason_code })}; note “${noteText}”)`)
  await PL.shot('image-hermes-note-wide')
  ack = await agent('clear_axis', { axis: 'style' })
  ack = await agent('set_mode', { mode: 'manual' })
  const gBefore = await submitsNow()
  ack = await agent('generate')
  const gSub = await PL.page.evaluate(n => window.__fake.submits[n], gBefore)
  PL.step(ack && ack.ok && gSub && gSub.prompt === 'a lighthouse at dusk' && ack.applied.job_id, 'agent: generate from the page submits exactly the page prompt')
  await PL.page.waitForSelector(S2 + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
  await PL.page.waitForTimeout(500)
  ack = await agent('keep', { name: 'Agent lighthouse' })
  // A real agent reads the state and retries once on image_state_conflict (the bridge tells it to):
  // the finished picture is fetched after the job reports done, so the pane may publish one more
  // revision between the agent's read and its keep. The refusal itself is the intended guard.
  const keepConflict = Boolean(ack && ack.ok === false && ack.reason_code === 'image_state_conflict')
  if (keepConflict) { await PL.page.waitForTimeout(400); ack = await agent('keep', { name: 'Agent lighthouse' }) }
  // The bridge acks once the keep request is accepted; the toggle re-renders right after. Wait for it (bounded).
  await PL.page.waitForFunction(s => { const e = document.querySelector(s); return e && e.textContent.trim() === '★ Kept' }, S2 + '[data-testid="fim-keep"]', { timeout: 3000 }).catch(() => {})
  const keepSeen = await PL.page.evaluate(s => { const e = document.querySelector(s); return { text: e ? e.textContent.trim() : null, keeps: window.__fake.keeps ? window.__fake.keeps.length : null, stage: (document.querySelector(s.replace('[data-testid="fim-keep"]', '[data-testid="image-result"]')) || {}).dataset || null } }, S2 + '[data-testid="fim-keep"]')
  PL.step(ack && ack.ok && keepSeen.text === '★ Kept', /* WP3 T11 */ `agent: keep flips the same Keep toggle${keepConflict ? ' (first try refused as image_state_conflict, retried once like a real agent)' : ''} ${keepSeen.text === '★ Kept ✓' ? '' : JSON.stringify({ ack, keepSeen })}`)
  await PL.page.click('[data-testid="frame-page-shoot"]'); await PL.page.waitForTimeout(1900)
  PL.step((await PL.page.evaluate(() => window.__fake.bridge.state.surface_visible)) === false, 'switching to Shoot marks the Image snapshot as not visible')
  await PL.page.click('[data-testid="frame-page-image"]'); await PL.page.waitForTimeout(300)
  const PY = process.env.HERMES_PYTHON || 'python'
  const dumpFile = PL.path.join(PL.work, 'bridge-dump.json')
  PL.fs.writeFileSync(dumpFile, JSON.stringify(await PL.page.evaluate(() => ({ states: window.__fake.bridge.states, acks: window.__fake.bridge.ackLog }))))
  const pyCheck = require('child_process').spawnSync(PY, ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('ib', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
d = json.load(open(sys.argv[2], encoding='utf-8')); bad = []
for i, s in enumerate(d['states']):
    try: m._validate_state(s)
    except Exception as e: bad.append(f'state {i}: {e}')
for i, a in enumerate(d['acks']):
    try: m._validate_ack(a)
    except Exception as e: bad.append(f'ack {i}: {e}')
print(json.dumps({'states': len(d['states']), 'acks': len(d['acks']), 'bad': bad[:5]}))
`, PL.path.join(PL.builderRoot, 'backend/film-suite/dashboard/image_bridge.py'), dumpFile], { encoding: 'utf8' })
  let py = null; try { py = JSON.parse(pyCheck.stdout.trim().split('\n').pop()) } catch { py = null }
  PL.step(py && py.bad.length === 0 && py.states > 5 && py.acks >= 6, 'the real image_bridge validator accepts every page snapshot and ack: ' + (py ? JSON.stringify(py) : pyCheck.stderr.slice(0, 300)))

  }
