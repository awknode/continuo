'use strict'
// Film Suite page-live section W47Line (--only W47Line), lane w47-p2 (A7 item 1, cr46 #3): the Video page's Generate
// goes into the backend's ONE shared take line (routes/generation/video_line_1.py). Fake /submit, /poll, /cancel in
// film-suite-page-live.cjs answer like the line: a local take sent while another runs comes back
// {status: 'waiting', position: N, provider_job_id: null}; /poll keeps it waiting with its live place until the takes
// ahead end; /cancel removes a waiting take. Proven: three Generates while take 1 runs are three /submit (no second
// queue on the page); the waiting takes read "Waiting · 1" / "Waiting · 2" on strip and stage from the receipts; Cancel
// on the Video page removes a waiting take with the same /cancel body as Jobs and the take behind it moves up; when
// take 1 ends the next one runs without a new /submit. 1600x1000 and 496x790, dark and light (w47-line-<size>-<theme>).
const fs = require('fs'), path = require('path')
module.exports = PL => async () => {
  const page = PL.page, at = 'W47Line', SH = '[data-slot="shoot"] '
  const LIGHT = /const LIGHT = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, 'shoot-continue.cjs'), 'utf8'))[1]
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const theme = async light => { await page.evaluate(([on, css]) => { let s = document.getElementById('w47l-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w47l-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await frames() }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', {})
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 })
  await page.evaluate(() => { window.__fake.shootJobs = {}; window.__fake.shootSubmits = []; window.__fake.shootCancels = []; window.__fake.shootHold = true })
  await require('./video-pick.cjs')(() => page, SH).pickTarget('minimax-h3-t2v')
  const gen = async (text, n) => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 })
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length >= n, n, { timeout: 8000 }).catch(() => {})
  }
  await gen('Harbour crane at dusk', 1)
  await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fsh-take"][data-state="running"]')), SH, { timeout: 10000 }).catch(() => {})
  await gen('Rain on the tram window', 2)
  await gen('Gull over the pier', 3)
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="queued"]').length === 2, SH, { timeout: 8000 }).catch(() => {})
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    return { subs: window.__fake.shootSubmits.map(b => b.args.prompt), stage: (q('[data-testid="fsh-stage-line"]') || {}).textContent || '', box: (q('[data-testid="fsh-box"]') || { dataset: {} }).dataset.state,
      tiles: qa('[data-testid="fsh-take"]').map(t => [t.dataset.label, t.dataset.state, ((t.querySelector('.fsh-st-plus') || {}).textContent || '')]),
      plusTile: Boolean(q('[data-testid="fsh-take-waiting"]')), live: (q('[data-testid="fsh-live"]') || {}).textContent || '', cancel: Boolean(q('[data-testid="fsh-cancel"]')) } }, SH)
  const r1 = await read()
  // 1) three Generates while take 1 runs are three /submit: the page holds nothing back (no second queue)
  PL.step(r1.subs.length === 3 && !r1.plusTile, `${at} 1 every Generate goes to /submit while take 1 runs; no local "+N" waiting tile ${JSON.stringify(r1)}`)
  // 2) the places come from the receipts: strip and stage
  const waits = r1.tiles.filter(t => t[1] === 'queued').map(t => t[0] + '=' + t[2]).sort()
  PL.step(JSON.stringify(waits) === '["Take 2=Waiting · 1","Take 3=Waiting · 2"]' && r1.tiles.some(t => t[1] === 'running') && r1.live === '1 running · 2 waiting',
    `${at} 2 the strip shows each waiting take with its place in the shared line ${JSON.stringify({ waits, tiles: r1.tiles, live: r1.live })}`)
  PL.step(r1.box === 'queued' && r1.stage === 'Waiting · 2' && r1.cancel, `${at} 3 the stage shows the newest take's place, no clock, with Cancel ${JSON.stringify({ box: r1.box, stage: r1.stage, cancel: r1.cancel })}`)
  // 3) sizes and themes: the stage line and Cancel stand whole inside the window (screenshots looked at by the lane)
  const seen = {}
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await frames()
    for (const light of [false, true]) {
      await theme(light)
      seen[`${w}-${light ? 'light' : 'dark'}`] = await page.evaluate(s => { const inside = e => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && e.scrollWidth <= e.clientWidth + 1 }
        return { line: inside(document.querySelector(s + '[data-testid="fsh-stage-line"]')), cancel: inside(document.querySelector(s + '[data-testid="fsh-cancel"]')), hscroll: document.documentElement.scrollWidth > innerWidth } }, SH)
      await PL.shot(`w47-line-${w}-${light ? 'light' : 'dark'}`)
    }
    await theme(false)
  }
  PL.step(Object.values(seen).every(v => v.line && v.cancel && !v.hscroll), `${at} 4 1600x1000 and 496x790, dark and light: the waiting line and Cancel are whole, no page scroll ${JSON.stringify(seen)}`)
  await page.setViewportSize({ width: 1600, height: 1000 }); await frames()
  // 4) Cancel the first waiting take from the Video page: the same /cancel as Jobs; the one behind moves up
  const take2 = await page.evaluate(s => { const t = [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].find(e => e.dataset.label === 'Take 2'); return t ? t.dataset.jobId : null }, SH)
  await page.click(`${SH}[data-testid="fsh-take"][data-job-id="${take2}"]`); await frames()
  const before = await read()
  await page.click(SH + '[data-testid="fsh-cancel"]')
  await page.waitForFunction(() => (window.__fake.shootCancels || []).length === 1, null, { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(s => { const t = [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].find(e => e.dataset.label === 'Take 3'); return t && /Waiting · 1/.test(t.textContent) }, SH, { timeout: 15000 }).catch(() => {})
  const cancels = await page.evaluate(() => window.__fake.shootCancels)
  const after = await read()
  PL.step(before.stage === 'Waiting · 1' && cancels.length === 1 && cancels[0].id === take2 && Object.keys(cancels[0]).sort().join() === 'expected_project_id,id' && cancels[0].expected_project_id === null,
    `${at} 5 Cancel on a waiting take sends /cancel with its id and the open context (Loose work: null) ${JSON.stringify({ stage: before.stage, cancels })}`)
  PL.step(after.tiles.some(t => t[0] === 'Take 2' && t[1] === 'failed') && after.tiles.some(t => t[0] === 'Take 3' && t[2] === 'Waiting · 1') && after.live === '1 running · 1 waiting',
    `${at} 6 the cancelled take reads cancelled; the take behind it moves up to "Waiting · 1" ${JSON.stringify({ tiles: after.tiles, live: after.live })}`)
  await PL.shot('w47-line-after-cancel-1600-dark')
  // 5) take 1 ends: the next take leaves the line and runs on its own (no new /submit)
  await page.evaluate(() => { window.__fake.shootHold = false })
  await page.waitForFunction(s => { const t = [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].find(e => e.dataset.label === 'Take 3'); return t && t.dataset.state !== 'queued' }, SH, { timeout: 25000 }).catch(() => {})
  const end = await read()
  PL.step(end.subs.length === 3 && end.tiles.some(t => t[0] === 'Take 1' && t[1] === 'done') && end.tiles.some(t => t[0] === 'Take 3' && t[1] !== 'queued'),
    `${at} 7 when take 1 ends the next take leaves the line by itself; still three /submit ${JSON.stringify({ subs: end.subs.length, tiles: end.tiles })}`)
}
