'use strict'
// Film Suite page-live section W46Queue (--only W46Queue), lane w46-a7 (VID-172 page half, items 2 and 3).
// The backend keeps one line for local video takes (routes/generation/video_line_1.py): a take sent while another runs
// waits there with its place, and /jobs/list lists it as state queued, raw_state waiting, position N (by hermes or the
// artist), with line_total (the line's length). The Jobs list says "Waiting · N of M" for it, and its Stop sends /cancel with the take's id and the open
// project (expected_project_id) even though this window never held the take; the backend removes it from the line.
// Proven at 1600x1000 and 496x790, dark and light (screenshots w46-queue-<size>-<theme>.png with --shots).
const fs = require('fs'), path = require('path')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page, at = 'W46Queue', SH = '[data-slot="shoot"] '
  const START = '[data-testid="project-start"]', BAR = '[data-testid="frame-bar"]', LIST = '[data-testid="film-suite-jobs"]'
  const LIGHT = /const LIGHT = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, 'shoot-continue.cjs'), 'utf8'))[1]
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const theme = async light => { await page.evaluate(([on, css]) => { let s = document.getElementById('w46q-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w46q-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await frames() }
  // The fake line: two waiting takes Hermes sent (positions 1 and 2), removed by /cancel like _vq_remove.
  const LINE = `(() => { const base = window.fakeRest; const now = Date.now() / 1000
    const take = (n, label) => ({ module: 'shoot', job_id: 'studio:w46a7000-0000-0000-0000-00000000000' + n, state: 'queued', raw_state: 'waiting', label, target_id: 'minimax-h3-t2v', result_name: null, created_at: now - 30 + n, started_at: null, finished_at: null, error: null, by: 'hermes' })
    const Q = window.__w46q = { line: [take(1, 'Harbour crane at dusk'), take(2, 'Rain on the tram window')], cancels: [], lists: 0, project: null }
    window.fakeRest = (u, o) => {
      const b = (o && o.body) || {}
      // The page saves its Video state on the project (PUT /projects/state): answered like the backend, next revision.
      if (u === '/projects/state' && o && o.method === 'PUT') { Q.rev = (Q.rev || 1) + 1; return Promise.resolve({ project: { project_id: Q.project, revision: Q.rev }, shoot: { revision: Q.rev, state: b.state }, revision: Q.rev, state: b.state }) }
      if (u === '/projects/recent') return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', available: true }] })
      if (u === '/projects/open-recent') { Q.project = b.project_id; return Promise.resolve({ project: { project_id: b.project_id, name: 'Harbour', revision: 1, approved_roots: ['D:/harbour'] }, shoot: { revision: 1, state: { approvedRoots: ['D:/harbour'], outputFolder: 'D:/harbour/takes' } } }) }
      if (u === '/cancel' && Q.line.some(t => t.job_id === b.id)) { Q.cancels.push(b); Q.line = Q.line.filter(t => t.job_id !== b.id)
        return Promise.resolve({ result: null, details: { id: b.id, provider_job_id: null, status: 'cancelled', row_contract: 4, project_id: b.expected_project_id }, reason_code: 'cancelled', retry_after: null }) }
      if (u === '/jobs/list') return Promise.resolve(base(u, o)).then(r => { Q.lists++; const line = Q.line.map((t, i) => ({ ...t, position: i + 1, line_total: Q.line.length })); return { ...r, jobs: [...line, ...((r && r.jobs) || [])] } })
      return base(u, o) } })()`
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' })
  PL.shootLive = false
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, LINE] })
  await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
  await page.click(START + ' [data-testid="project-recent"]')
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 })
  const rowsOf = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"][data-module="shoot"]')]
    .filter(r => /^studio:w46a7/.test(r.dataset.jobId || '')).map(r => ({ id: r.dataset.jobId, state: r.dataset.state, status: ((r.querySelector('.fsp-job-status') || {}).textContent || '').trim(), stop: Boolean(r.querySelector('[data-testid="film-suite-job-cancel"]')),
      clipped: [...r.querySelectorAll('.fsp-job-status')].some(e => e.scrollWidth > e.clientWidth + 1) })))
  const open = async () => { if (!(await page.locator(LIST).count())) await page.click(BAR + ' [data-testid="film-suite-jobs-toggle"]'); await page.waitForSelector(LIST, { timeout: 8000 }) }
  await open()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"][data-job-id^="studio:w46a7"]').length === 2, null, { timeout: 12000 }).catch(() => {})
  const rows = await rowsOf()
  // 1) item 3: each waiting take says its place and the line's length once ("Waiting · 1 of 2"), no clock, no prefix
  PL.step(rows.length === 2 && rows.map(r => r.status).join('|') === 'Waiting · 1 of 2|Waiting · 2 of 2' && rows.every(r => r.state === 'queued'),
    `${at} 1 jobs: the backend line's waiting takes read "Waiting · 1 of 2" and "Waiting · 2 of 2" ${JSON.stringify(rows)}`)
  // 2) item 2: a waiting take this window never held still has its Stop
  PL.step(rows.length === 2 && rows.every(r => r.stop), `${at} 2 jobs: each waiting take has Stop ${JSON.stringify(rows)}`)
  // 3) both sizes, both themes: the place is whole and the rows stand (screenshots looked at by the lane)
  const seen = {}
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await frames(); await open()
    for (const light of [false, true]) {
      await theme(light)
      // Stop shows on hover or focus (house rule for every Jobs row): the picture hovers the first waiting take.
      await page.hover(`${LIST} [data-testid="film-suite-job"][data-job-id="studio:w46a7000-0000-0000-0000-000000000001"]`); await frames()
      const r = await rowsOf()
      const lit = await page.evaluate(l => { const b = document.querySelector(l + ' [data-job-id="studio:w46a7000-0000-0000-0000-000000000001"] [data-testid="film-suite-job-cancel"]'); return Boolean(b) && getComputedStyle(b).opacity === '1' }, LIST)
      r.forEach(x => { x.lit = lit })
      seen[`${w}-${light ? 'light' : 'dark'}`] = r.map(x => x.status + (x.clipped ? ' (clipped)' : '') + (x.stop ? ' +stop' : '')) .concat(r.length && r[0].lit ? ['lit'] : [])
      await PL.shot(`w46-queue-${w}-${light ? 'light' : 'dark'}`)
    }
    await theme(false)
  }
  PL.step(Object.values(seen).every(s => s.join('|') === 'Waiting · 1 of 2 +stop|Waiting · 2 of 2 +stop|lit'), `${at} 3 sizes x themes: "Waiting · N of M" whole with Stop (shown on hover) at 1600x1000 and 496x790, dark and light ${JSON.stringify(seen)}`)
  await page.setViewportSize({ width: 1600, height: 1000 }); await frames(); await open()
  // 4) Stop on the first waiting take: /cancel with its id and the open project; the second moves up to place 1
  await page.click(`${LIST} [data-testid="film-suite-job"][data-job-id="studio:w46a7000-0000-0000-0000-000000000001"] [data-testid="film-suite-job-cancel"]`)
  await page.waitForFunction(() => window.__w46q.cancels.length === 1, null, { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(() => { const r = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"][data-job-id^="studio:w46a7"]')]; return r.length === 1 }, null, { timeout: 12000 }).catch(() => {})
  const q = await page.evaluate(() => ({ cancels: window.__w46q.cancels, project: window.__w46q.project }))
  const after = await rowsOf()
  const c = q.cancels[0] || {}
  PL.step(q.cancels.length === 1 && c.id === 'studio:w46a7000-0000-0000-0000-000000000001' && Object.keys(c).sort().join() === 'expected_project_id,id' && c.expected_project_id === q.project && typeof q.project === 'string',
    `${at} 4 cancel: Stop sends /cancel with the take's id and the open project ${JSON.stringify(q)}`)
  PL.step(after.length === 1 && after[0].status === 'Waiting · 1 of 1' && after[0].id.endsWith('2'), `${at} 5 jobs: the cancelled take is gone, the other moves up to "Waiting · 1 of 1" ${JSON.stringify(after)}`)
  const banner = await page.evaluate(s => Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')), SH)
  PL.step(!banner, `${at} 6 the page shows no save alert around the cancel`)
  await PL.shot('w46-queue-after-cancel-1600-dark')
  // 7) VID-211: a take whose cancel is kept but not settled (cancel_pending, the cancel answer's sentence) reads
  // "Will be cancelled": no place in the line, and no Stop even on hover (the stop was already taken).
  const barWaiting = () => page.evaluate(b => { const t = document.querySelector(b + ' [data-testid="film-suite-jobs-toggle"]'); return t ? Number(t.dataset.waiting) : null }, BAR)
  const waitingBefore = await barWaiting()
  await page.evaluate(() => { window.__w46q.line = window.__w46q.line.map(t => ({ ...t, cancel_pending: true, reason_text: 'This take is still being started; the cancel is kept: it will be cancelled on the engine once it has started.' })) })
  await page.waitForFunction(() => { const r = document.querySelector('[data-testid="film-suite-jobs"] [data-job-id="studio:w46a7000-0000-0000-0000-000000000002"]'); return Boolean(r) && r.dataset.cancelPending === 'true' }, null, { timeout: 12000 }).catch(() => {})
  await page.hover(`${LIST} [data-testid="film-suite-job"][data-job-id="studio:w46a7000-0000-0000-0000-000000000002"]`).catch(() => {}); await frames()
  const pend = await rowsOf()
  const waitingAfter = await barWaiting()
  PL.step(pend.length === 1 && pend[0].status === 'Will be cancelled' && !pend[0].stop && !pend[0].clipped, `${at} 7 jobs: a take whose cancel is being settled reads "Will be cancelled", no place, no Stop ${JSON.stringify(pend)}`)
  PL.step(Number.isInteger(waitingBefore) && waitingAfter === waitingBefore - 1, `${at} 8 the frame bar's waiting count leaves the take that will be cancelled out (${waitingBefore} -> ${waitingAfter})`)
  await PL.shot('w46-queue-will-be-cancelled-1600-dark')
  await page.keyboard.press('Escape')
}
