'use strict'
// Section W25CutfixRefused (lane w25-cutfix item 4; --only W25CutfixRefused). Orchestrator decision: a request
// refused before sending creates nothing in Media; it keeps only its quiet Jobs row "Refused · <reason>" with Details
// and Dismiss. Reference: Resolve's render queue / Media Encoder never add a refused job to the pool or the queue.
// The fake /jobs/list answers like job_causes_1._job_refusals_for_scope (refused_<hex>, raw_state refused) beside a
// real failure (the Media tile it keeps). Conditions only.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, at = 'W25CutfixRefused'
  const PROJECT = { project_id: 'prj_' + 'd'.repeat(32), name: 'Harbour Demo', revision: 1 }
  const n = Date.now() / 1000
  const JOBS = [
    { module: 'shoot', job_id: 'refused_' + '1'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Gull over the pier', target_id: 'minimax-h3-t2v', created_at: n - 30, started_at: null, finished_at: n - 30, error: 'Media folders changed', reason_code: 'folders_changed' },
    { module: 'image', job_id: 'refused_' + '2'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Harbour at dusk', target_id: 'krea2-turbo-t2i-create', created_at: n - 20, started_at: null, finished_at: n - 20, error: 'This provider does not offer that model', reason_code: 'unknown_target' },
    { module: 'image', job_id: 'imgjob_' + '3'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Harbour at dawn', target_id: 'krea2-turbo-t2i-create', created_at: n - 10, started_at: n - 9, finished_at: n - 8, error: 'missing', reason_code: 'missing_model' }
  ]
  const FAKE = `(() => { const base = window.fakeRest; const J = ${JSON.stringify(JOBS)}
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/jobs/list') { const out = await base(url, opts); const rows = J.map(j => ({ ...j, dismissed: false })); return { ...out, jobs: rows, counts: { running: 0, waiting: 0, failed: 1 } } }
      return base(url, opts) } })()`
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
  PL.shootLive = false
  await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, FAKE] })
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2504 }) }, PROJECT)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  await page.waitForSelector(`${TOGGLE}[data-failed="1"]`, { timeout: 8000 })
  await page.click(TOGGLE)
  await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${JOBS[1].job_id}"]`, { state: 'attached', timeout: 8000 })
  const rows = await page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => ({ id: li.dataset.jobId, state: li.dataset.state,
    status: (li.querySelector('.fsp-job-status') || {}).textContent || '', details: Boolean(li.querySelector('[data-testid="film-suite-job-details"]')), dismiss: Boolean(document.querySelector(`${sel} [data-testid="film-suite-job-dismiss"][data-job-id="${li.dataset.jobId}"]`)) })), POP)
  const refusedRows = rows.filter(r => /^refused_/.test(r.id))
  PL.step(refusedRows.length === 2 && refusedRows.every(r => r.state === 'refused' && /^Refused · /.test(r.status) && r.details && r.dismiss),
    `${at}: each refused request keeps its quiet Jobs row "Refused · <reason>" with Details and Dismiss ${JSON.stringify(rows)}`)
  await page.keyboard.press('Escape')
  await page.click('[data-testid="film-suite-media-tab"]')
  await page.waitForSelector(`[data-testid="media-job-tile"][data-job-id="${JOBS[2].job_id}"]`, { state: 'attached', timeout: 8000 })
  const tiles = await page.evaluate(() => [...document.querySelectorAll('[data-testid="media-job-tile"]')].map(t => ({ id: t.dataset.jobId, state: t.dataset.state })))
  PL.step(!tiles.some(t => /^refused_/.test(t.id) || t.state === 'refused') && tiles.some(t => t.id === JOBS[2].job_id && t.state === 'failed'),
    `${at}: a request refused before sending makes no Media tile; the real failure keeps its tile ${JSON.stringify(tiles)}`)
  await PL.shot('w25-cutfix-refused-media-1600')
}
