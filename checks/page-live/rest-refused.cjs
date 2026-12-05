'use strict'
// Film Suite page-live section W24RestRefused (--only W24RestRefused), lane w24-rest, maintainer acceptance:
// History listed three "Generate · The old ferr…" rows although two requests were refused before sending
// (unknown_target, payload_invalid), and the Jobs bar counted them as "2 failed". A request refused before sending is
// not a job: it reads "Refused · <named reason>" (its own quiet row), never a Generate row in History, never in the
// failed count. Reference: Resolve's render queue / Premiere's export queue list only jobs that were queued; a
// refused add is a message, not a failed render.
// The fake backend refuses /submit exactly like routes/generation (reason_code + reason_text) and lists each refusal
// like job_causes_1._job_refusals_for_scope (job_id refused_<hex>, raw_state refused). Red on 306caf0a.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page, at = 'W24RestRefused', SH = '[data-slot="shoot"] '
  const START = '[data-testid="project-start"]', BAR = '[data-testid="frame-bar"]'
  const REASONS = [['unknown_target', 'This provider does not offer that model'], ['payload_invalid', 'Some settings are missing or not valid']]
  const REFUSING = `(() => { const base = window.fakeRest; const R = ${JSON.stringify(REASONS)}; window.__w24r = { submits: 0, lists: 0, refused: [] }
    window.fakeRest = (u, o) => {
      const b = (o && o.body) || {}
      if (u === '/submit') { const [code, text] = R[window.__w24r.submits % R.length]; window.__w24r.submits++
        const prompt = String((b.args && b.args.prompt) || '').split(' ').filter(Boolean).join(' ')
        window.__w24r.refused.push({ module: 'shoot', job_id: 'refused_' + String(window.__w24r.submits).padStart(32, '0'), state: 'refused', raw_state: 'refused', label: prompt, target_id: b.target_id || null, created_at: Date.now() / 1000, started_at: null, finished_at: Date.now() / 1000, error: text, reason_code: code, by: 'artist' })
        return Promise.resolve({ error: 'Generation submission failed: ' + text, reason_code: code, reason_text: text }) }
      if (u === '/jobs/list') return Promise.resolve(base(u, o)).then(r => { if (window.__w24r.refused.length) window.__w24r.lists++; return { ...r, jobs: [...window.__w24r.refused, ...((r && r.jobs) || [])] } })
      if (u === '/projects/open-recent') return Promise.resolve({ project: { project_id: b.project_id, name: 'Old Ferry', revision: 1, approved_roots: ['D:/ferry'] }, shoot: { revision: 1, state: { approvedRoots: ['D:/ferry'], outputFolder: 'D:/ferry/takes' } } })
      if (u === '/projects/recent') return Promise.resolve({ projects: [{ project_id: 'prj_' + '5'.repeat(32), name: 'Old Ferry', available: true }] })
      return base(u, o) } })()`
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' })
  PL.shootLive = false
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, REFUSING] })
  await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
  await page.click(START + ' [data-testid="project-recent"]')
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 })
  for (let n = 1; n <= 2; n++) {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', `The old ferry leaves the pier, take ${n}`)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__w24r.submits >= n, n, { timeout: 15000 })
    await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="fsh-box"][data-state="failed"], ' + s + '[data-testid="fsh-take"][data-state="failed"]').length >= 1 && !document.querySelector(s + '[data-testid="fsh-generate"][disabled]'), [SH, n], { timeout: 15000 }).catch(() => {})
  }
  // The ledger has been read with both refusals in it.
  // The backend announces a refusal on the jobs channel (film_events.jobs_changed); the page reads the list then.
  const n0 = await page.evaluate(() => { const n = window.__w24r.lists; window.__emit('jobs.changed', { v: 1, at: Date.now() }); return n })
  await page.waitForFunction(n => window.__w24r.lists > n, n0, { timeout: 12000 })
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  // The fixture's own jobs (FRAME_FAKE: a failed, a running, a waiting clip) stay; this take's rows are local-/refused_.
  const bar = await page.evaluate(b => { const t = document.querySelector(b + ' [data-testid="film-suite-jobs-toggle"]'); return { failed: t ? Number(t.dataset.failed) : null, title: t ? t.title : null } }, BAR)
  await page.click(BAR + ' [data-testid="film-suite-jobs-toggle"]')
  await page.waitForSelector('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]', { timeout: 8000 })
  const all = await page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')]
    .map(r => ({ id: r.dataset.jobId, module: r.dataset.module, state: r.dataset.state, word: r.dataset.word, status: (r.querySelector('.fsp-job-status') || {}).textContent || '' })))
  const rows = all.filter(r => r.module === 'shoot' && /^(local-|refused_)/.test(r.id || ''))
  const others = all.filter(r => r.state === 'failed' && !rows.includes(r)).length
  // 1) the Jobs bar never counts a refusal as failed
  PL.step(bar.failed === others, `${at} 1 bar: two requests refused before sending are not counted as failed (data-failed = the fixture's other failures only) ${JSON.stringify({ bar, others })}`)
  // 2) the Jobs popover lists each refusal once, quiet, with its named reason
  const want = ['Refused · This provider does not offer that model.', 'Refused · Some settings are missing or not valid.']
  PL.step(rows.length === 2 && rows.every(r => r.state === 'refused' && r.word === 'Refused') && want.every(w => rows.some(r => r.status === w)) && !rows.some(r => /Failed|did not finish/.test(r.status)),
    `${at} 2 jobs: each refused request is one row "Refused · <named reason>", never "Failed" ${JSON.stringify(rows)}`)
  await PL.shot('w24-rest-refused-jobs-1600')
  await page.keyboard.press('Escape')
  // 3) History: no Generate row for a request that was never sent
  await page.click(SH + '[data-testid="fw-dock-tab-history"]')
  await page.waitForSelector(SH + '[data-testid="fsh-history"], ' + SH + '[data-testid="fsh-history-empty"]', { timeout: 4000 })
  const hist = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-history-row"]')].map(r => ({ who: r.dataset.who, kind: r.dataset.kind, text: r.innerText.replace(/\s+/g, ' ').trim() })), SH)
  PL.step(!hist.some(r => r.kind === 'take' || /Generate ·/.test(r.text)), `${at} 3 history: a refused request is no "Generate" row in History ${JSON.stringify(hist)}`)
  await PL.shot('w24-rest-refused-history-1600')
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]')
}
