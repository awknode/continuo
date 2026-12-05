'use strict'
// Film Suite page-live section W24RestDlv (--only W24RestDlv), lane w24-rest, Deliver QC (e) / CUT-006:
// each finished card shows the size of its written files; identical repeats (done, same stored settings: Jobs 4/5/6/8/9
// of the owner's queue) fold into the newest card with "×5" (Resolve / Media Encoder read duplicates as one line);
// the count opens the group, every job's card comes back. Red on 306caf0a (no size, five cards).
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W24RestDlv'
  const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-11-07T09:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/qc') return { schema: 'studio.file-qc/1', ok: true, fps: 24, offset: { ms: 0, frames: 0 }, duration: { video_s: 11, audio_s: 11, delta_frames: 0 }, loudness: { integrated_lufs: -14, true_peak_dbtp: -1.5 }, findings: [], thresholds: {}, file: 'x.mp4', bytes: 1, job_id: body.job_id }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs, running: null, waiting: 0 }
      if (T && url.startsWith('/projects/timeline/export')) return { ok: true }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false
  await PL.install('full', { before: [FAKE] })
  await page.evaluate(state => {
    const same = { kind: 'film', timeline_id: 'tl1', quality: 'review', loudness: null, range: null, name: null, folder: 'project output', music_dry: false }
    const job = (n, settings, bytes) => ({ job_id: 'tlexp_' + String(n).repeat(32).slice(0, 32), kind: 'film', state: 'done', number: n, progress: 1, stage: 'done', elapsed_ms: 12000, label: 'Sample film · film · review', position: null, settings,
      result: { folder: 'output/Sample-film_deliver_free_' + n, files: { film: 'Sample-film.mp4' }, media_files: 0, total_frames: 264, verification: null, warnings: [], audio: null, master: null, bytes } })
    window.__tl = { state, jobs: [4, 5, 6, 8, 9].map(n => job(n, same, 2_400_000 + n)).concat([job(7, { ...same, quality: 'prores_422' }, 98_000_000)]) }
  }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 924 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
  await page.keyboard.press('Control+m')
  await page.waitForSelector(D + '[data-testid="tl-deliver-job"]', { timeout: 8000 })
  const read = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => ({ n: j.dataset.number, size: (j.querySelector('[data-testid="tl-deliver-size"]') || {}).textContent || '', rep: (j.querySelector('[data-testid="tl-deliver-repeats"]') || {}).textContent || '', clipped: [...j.querySelectorAll('.tldq-top > *')].some(e => e.scrollWidth > e.clientWidth + 1 && !e.classList.contains('tldq-title')) })), D)
  const r1 = await read()
  PL.step(r1.length === 2 && r1[0].n === '9' && r1[0].rep === '\u00d75' && r1[0].size === '2.3 MB' && r1[1].n === '7' && r1[1].rep === '' && r1[1].size === '93.5 MB' && !r1.some(x => x.clipped),
    `${at}: five identical finished jobs fold into Job 9 "×5", the ProRes job stays its own card, each card shows its size ${JSON.stringify(r1)}`)
  await page.click(D + '[data-testid="tl-deliver-repeats"]')
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="tl-deliver-job"]').length === 6, D, { timeout: 4000 })
  const r2 = await read()
  PL.step(r2.map(x => x.n).join() === '9,8,7,6,5,4' && r2.filter(x => x.rep).length === 1 && r2.every(x => x.size),
    `${at}: the count opens the group: every job's own card is back, newest first ${JSON.stringify(r2)}`)
  await PL.shot('w24-rest-dlv-1600')
  await page.click(D + '[data-testid="tl-deliver-repeats"]')
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="tl-deliver-job"]').length === 2, D, { timeout: 4000 })
  PL.step(true, `${at}: the count folds the group again`)
}
