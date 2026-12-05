'use strict'
// Film Suite page-live section W20Dlv (lane w20-dlv; run alone with --only W20Dlv).
// Item 5 (GEM-056, HER-031): the Jobs list (/jobs/list, Hermes' continuo_jobs_list) holds the project's Deliver render
// jobs (module export, routes/generation/jobs_1.py after this lane). A Deliver job this window did not start (Hermes or
// another window started it) shows in the Jobs popover as an Export row with its number's label and state, never as an
// Image row; its Stop posts /projects/timeline/export/cancel with its job_id (the same route as Hermes'
// continuo_timeline_export_cancel), and the next list shows it Cancelled. Conditions only (DOM attributes, recorded
// requests), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

const JOB = 'tlexp_' + 'a'.repeat(32), DONE = 'tlexp_' + 'b'.repeat(32), CLOSED = 'tlexp_' + 'c'.repeat(32)

function W20_FAKE() {
  const base = window.fakeRest
  const D = window.__w20d = { cancels: [], state: 'running' }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      const n = Date.now() / 1000
      // Exactly the rows _export_jobs_for_scope answers (newest number first).
      const rows = [
        { module: 'export', job_id: 'tlexp_' + 'a'.repeat(32), state: D.state, raw_state: D.state, kind: 'film', number: 2, label: 'Harbour-Demo · film · review',
          progress: 0.35, stage: 'rendering', position: null, settings: { kind: 'film' }, result_name: null, created_at: n - 12, started_at: n - 12, finished_at: null,
          error: D.state === 'cancelled' ? 'The export was cancelled.' : null, reason_code: D.state === 'cancelled' ? 'cancelled' : null, by: 'hermes', dismissed: false },
        { module: 'export', job_id: 'tlexp_' + 'b'.repeat(32), state: 'done', raw_state: 'done', kind: 'fcpxml', number: 1, label: 'Harbour-Demo · fcpxml',
          progress: 1, stage: 'done', position: null, settings: { kind: 'fcpxml' }, result_name: null, created_at: n - 60, started_at: n - 60, finished_at: null,
          error: null, reason_code: null, by: 'artist', dismissed: false },
        // A job the app was rendering when it closed (export_jobs APP_CLOSED): the row names that, never a guess.
        { module: 'export', job_id: 'tlexp_' + 'c'.repeat(32), state: 'failed', raw_state: 'failed', kind: 'film', number: 0, label: 'Harbour-Demo · film · prores_4444xq',
          progress: 0.27, stage: 'segments', position: null, settings: { kind: 'film' }, result_name: null, created_at: n - 300, started_at: n - 300, finished_at: null,
          error: 'App closed while rendering', reason_code: 'app_closed', by: 'artist', dismissed: false }
      ]
      return { ...out, jobs: [...rows, ...(out.jobs || [])], sources: { ...(out.sources || {}), export: 'ok' } }
    }
    if (url === '/projects/timeline/export/cancel') {
      D.cancels.push(body.job_id)
      D.state = 'cancelled'
      return { schema: 'studio.timeline-export-job/1', job_id: body.job_id, kind: 'film', state: 'running', number: 2, progress: 0.35, stage: 'rendering' }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W20Dlv'
  const PROJECT = { project_id: 'prj_' + 'd'.repeat(32), name: 'Harbour Demo', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const row = id => `${POP} [data-testid="film-suite-job"][data-job-id="${id}"]`
  PL.frame = null
  await setSize(PL, { tag: '1600', w: 1600, h: 1000, frame: null })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
  PL.shootLive = false
  await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, W20_FAKE] })
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 120 }) }, PROJECT)
  await theme(page, 'light')
  await page.waitForSelector(`${TOGGLE}`, { timeout: 8000 })
  await page.click(TOGGLE)
  await page.waitForSelector(row(JOB), { state: 'attached', timeout: 8000 })

  const read = () => page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].filter(li => li.dataset.jobId.startsWith('tlexp_')).map(li => ({
    id: li.dataset.jobId, module: li.dataset.module, state: li.dataset.state, kind: (li.querySelector('[data-testid="film-suite-job-workflow"]') || {}).textContent || '',
    label: (li.querySelector('.fsp-job-label') || {}).textContent || '', status: (li.querySelector('.fsp-job-status') || {}).textContent || '',
    stop: Boolean(li.querySelector('[data-testid="film-suite-job-cancel"]')) })), POP)

  const rows = await read()
  const ids = rows.map(r => r.id)
  const run = rows.find(r => r.id === JOB), done = rows.find(r => r.id === DONE)
  PL.step(ids.filter(i => i === JOB).length === 1 && ids.filter(i => i === DONE).length === 1 && rows.every(r => r.module === 'export' && r.kind === 'Export'),
    `${at}: the Jobs popover lists both Deliver jobs of the project once each, as Export rows (never Image) ${JSON.stringify(rows)}`)
  // Design change w35-ui 13 (not a weakened check): the row reads "Export" (workflow) + "Film" once, never "Export Export Film" (critic run 2 #15)
  PL.step(Boolean(run) && run.state === 'running' && run.kind + ' ' + run.label === 'Export Film' && /^Running /.test(run.status) && run.stop,
    `${at}: the running Deliver job Hermes started reads Export Film, Running <clock>, with a Stop ${JSON.stringify(run)}`)
  PL.step(Boolean(done) && done.state === 'done' && done.kind + ' ' + done.label === 'Export FCPXML' && !done.stop, `${at}: the finished one reads Export FCPXML, Done, no Stop ${JSON.stringify(done)}`)
  const closed = rows.find(r => r.id === CLOSED)
  PL.step(Boolean(closed) && closed.state === 'failed' && closed.status === 'Failed · App closed while rendering.' && !/did not finish/.test(closed.status),
    `${at}: a failed Deliver job names the backend's reason (App closed while rendering), never "It did not finish." ${JSON.stringify(closed)}`)
  if (run && run.stop) {
    await page.click(`${row(JOB)} [data-testid="film-suite-job-cancel"]`)
    await page.waitForFunction(id => (window.__w20d.cancels || []).includes(id), JOB, { timeout: 8000 })
    await page.waitForSelector(`${row(JOB)}[data-state="cancelled"]`, { state: 'attached', timeout: 8000 })
  }
  const cancels = await page.evaluate(() => window.__w20d.cancels.slice())
  const after = (await read()).find(r => r.id === JOB)
  PL.step(cancels.length === 1 && cancels[0] === JOB && Boolean(after) && after.state === 'cancelled' && after.status === 'Cancelled' && !after.stop,
    `${at}: Stop posts /projects/timeline/export/cancel with that job_id (Hermes' continuo_timeline_export_cancel); the row turns Cancelled ${JSON.stringify({ cancels, after })}`)
  await PL.shot('w20dlv-jobs-export-1600-light')

  // ---- Item 7 (CUT-006 queue rows; vision finding on the bench): the Render queue card names its format whole
  // (Resolve's Render Queue shows "Job N" + the format/codec in full) and a timeline format never says it rendered frames.
  const fs = PL.fs || require('fs'), path = require('path')
  const TL = '[data-slot="timeline"] ', DL = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const QFAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w20q
      if (T && url === '/projects/timeline/read') return { exists: true, revision: 4, updated_at: '2026-11-05T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs, running: null, waiting: 0 }
      if (T && url === '/projects/timeline/qc') return { error: { code: 'not_a_film', message: 'x' } }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const qDone = (n, kind, quality, result) => ({ job_id: 'tlexp_' + String(n).padStart(32, 'e'), kind, number: n, state: 'done', progress: 1, stage: 'done', elapsed_ms: 1000,
    label: 'W20-' + kind + ' · ' + kind + (kind === 'film' ? ' · ' + quality : ''), position: null, settings: { kind }, result: { folder: 'output/W20-' + kind, files: {}, total_frames: 1047, warnings: [], ...result } })
  const JOBS = [qDone(1, 'film', 'review', {}), qDone(2, 'film', 'prores_4444xq', {}), qDone(3, 'edl', null, {}), qDone(4, 'otio', null, { verification: { ok: true, storyline_clips: 10, music_clips: 0, moving_media_checked: null } }),
    { job_id: 'tlexp_' + '5'.padStart(32, 'e'), kind: 'film', number: 5, state: 'failed', progress: 0.27, stage: 'segments', elapsed_ms: 1000, label: 'W20-stop2 · film · prores_4444xq', position: null, settings: { kind: 'film' }, error: { code: 'app_closed', message: 'App closed while rendering' } }]
  for (const [w, h, frame] of [[1600, 1000, null], [1456, 900, { w: 840, h: 900 }]]) {
    PL.frame = frame
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [QFAKE] })
    await page.evaluate(([state, jobs]) => { window.__w20q = { state, jobs } }, [JSON.parse(JSON.stringify(SAMPLE_CUT.state)), JOBS])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2001 }) }, { ...PROJECT, shoot: { revision: 1, state: {} } })
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(DL + '[data-testid="tl-deliver-job"][data-number="5"]', { timeout: 8000 })
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)))
    const cards = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => {
      const t = j.querySelector('.tldq-title'), st = j.querySelector('.tldq-status')
      const f = j.querySelector('.tldq-fmt'), n = j.querySelector('.tldq-num'), top = j.querySelector('.tldq-top').getBoundingClientRect()
      const fr = f ? f.getBoundingClientRect() : null, nr = n ? n.getBoundingClientRect() : null
      const sibs = [...j.querySelectorAll('.tldq-top > :not(.tldq-title)')].map(e => e.getBoundingClientRect())
      if (j.closest('.tldq.is-compact')) return { n: j.dataset.number, title: t.textContent, compact: true, clipped: t.scrollWidth > t.clientWidth, oneLine: true, below: true, tw: t.clientWidth, sw: t.scrollWidth, status: st ? st.textContent : '' }
      return { n: j.dataset.number, title: t.textContent, clipped: !f || f.scrollWidth > f.clientWidth || fr.right > top.right + 0.5 || sibs.some(b => b.left < fr.right && b.right > fr.left && b.top < fr.bottom && b.bottom > fr.top),
        oneLine: Boolean(fr) && fr.height < 20 && Boolean(nr) && nr.height < 20, below: Boolean(fr && nr) && fr.top >= nr.bottom - 0.5, tw: fr ? Math.round(fr.width) : 0, sw: f ? f.scrollWidth : 0, status: st ? st.textContent : '' }
    }), DL)
    const tag = frame ? 'split840' : String(w)
    PL.step(cards.length === 5 && cards.every(c => !c.clipped && c.oneLine && c.below), `${at} 7 ${tag}: every Render queue card shows Job N, then its format whole on one line beneath (no ellipsis, no overlap with state or buttons) ${JSON.stringify(cards.map(c => [c.title, c.tw, c.sw]))}`)
    const byN = Object.fromEntries(cards.map(c => [c.n, c]))
    PL.step(byN['1'].title === 'Job 1 · MP4 · H.264 CRF 18' && byN['2'].title === 'Job 2 · MOV · ProRes 4444 XQ' && byN['3'].title === 'Job 3 · EDL (CMX 3600)' && byN['4'].title === 'Job 4 · OpenTimelineIO',
      `${at} 7 ${tag}: the card titles name number and full format ${JSON.stringify(cards.map(c => c.title))}`)
    if (!frame) PL.step(byN['1'].status === '1047 frames, all counted' && !/rendered/.test(byN['3'].status) && byN['3'].status === 'Written · 1047 frames long' && byN['4'].status === 'Verified: 10 V1 clips',
      `${at} 7 ${tag}: a movie says its frames were all counted (one line, w39-p2-detail2); a timeline file never claims rendered frames ${JSON.stringify(cards.map(c => [c.n, c.status]))}`)
    await PL.shot(`w20dlv-queue-cards-${tag}-light`)
  }
  PL.frame = null
}
