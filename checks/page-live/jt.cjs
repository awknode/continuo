'use strict'
// Film Suite page-live section JT (run alone with --only JT).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = true })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'
    await PL.install('full')
    await PL.page.waitForSelector('[data-testid="film-suite-jobs-toggle"]', { timeout: 10000 })
    if (!(await PL.page.$('[data-testid="film-suite-jobs"]'))) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
    await PL.page.waitForSelector('[data-testid="film-suite-job"][data-module="image"][data-state="running"]', { state: 'attached', timeout: 10000 })
    // The backend's next answer: the ghost finished in ComfyUI (reconciled on the list call).
    const calls = await PL.page.evaluate(() => { const S = window.__fake; const before = window.fakeRest; S.ghostFrom = S.jobsCalls
      window.fakeRest = async (url, opts) => { const out = await before(url, opts); if (url !== '/jobs/list') return out
        return { ...out, jobs: out.jobs.map(j => j.job_id === 'imgjob_' + 'a'.repeat(32) ? { ...j, state: 'done', raw_state: 'published', finished_at: Date.now() / 1000 } : j) } }
      return S.jobsCalls })
    await PL.page.waitForFunction(n => window.__fake.jobsCalls > n, calls, { timeout: 10000 })
    await PL.page.waitForTimeout(300)
    if (!(await PL.page.$('[data-testid="film-suite-jobs"]'))) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
    const ghost = await PL.page.evaluate(() => { const r = [...document.querySelectorAll('[data-testid="film-suite-job"][data-module="image"]')].find(e => /Lighthouse on the cliff/.test(e.textContent)); return { state: r && r.dataset.state, imageRunning: document.querySelectorAll('[data-testid="film-suite-job"][data-module="image"][data-state="running"]').length } })
    PL.step(ghost.state === 'done' && ghost.imageRunning === 0, `a ghost "running" image row is gone after one jobs poll once the backend reconciled it ${JSON.stringify(ghost)}`)
    // Stop: a held run, the primary button reads Stop and calls the cancel route.
    if (await PL.page.$('[data-testid="film-suite-jobs"]')) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
    await PL.page.evaluate(() => { const S = window.__fake; S.holdAll = true; S.cancels = []; const before = window.fakeRest
      window.fakeRest = async (url, opts) => { if (url === '/projects/image-producer/cancel') { const b = (opts && opts.body) || {}; S.cancels.push(b); S.holdAll = false; return { schema: 'studio.image-producer-operation/1', kind: 'image_producer_cancel_result', owner_scope: b.owner_scope, image_producer_job_id: b.image_producer_job_id, state: 'cancelled' } }
        if (url === '/projects/image-producer/status' && S.cancels.length) { const b = (opts && opts.body) || {}; return { image_producer_job_id: b.image_producer_job_id, state: 'cancelled' } }
        return before(url, opts) } })
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a stoppable apple')
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fim-stop"]')), IM, { timeout: 8000 }).catch(() => {})
    const stopLook = await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fim-generate"]'); const x = document.querySelector(s + '[data-testid="fim-stop"]'); return { text: g.textContent.replace(/\s+/g, ' ').trim(), disabled: (g.disabled || g.getAttribute('aria-disabled') === 'true'), stop: Boolean(x), stopTitle: x && x.title } }, IM) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    PL.step(/^Generate/.test(stopLook.text) && !stopLook.disabled && stopLook.stop && /Esc/.test(stopLook.stopTitle), `E1: while a run is in flight Generate stays Generate (it queues) and Stop sits next to it ${JSON.stringify(stopLook)}`)
    // WP2: one status location. The Image surface says Running/Waiting once (stage centre); the page pill is the global one.
    const once = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fim"]').innerText; return { n: (t.match(/Running|Waiting/g) || []).length, slop: /settings not recorded|matches the controls|one run at a time|Running…/.test(t) } }, IM)
    PL.step(once.n === 1 && !once.slop, `during a run "Running"/"Waiting" appears exactly once in the Image surface ${JSON.stringify(once)}`)
    await PL.page.click(IM + '[data-testid="fim-stop"]')
    await PL.page.waitForFunction(() => window.__fake.cancels.length > 0, null, { timeout: 8000 }).catch(() => {})
    const cancel = await PL.page.evaluate(() => ({ cancels: window.__fake.cancels, last: window.__fake.submits[window.__fake.submits.length - 1] }))
    PL.step(cancel.cancels.length >= 1 && cancel.cancels[0].kind === 'image_producer_cancel' && /^imgjob_[0-9a-f]{32}$/.test(cancel.cancels[0].image_producer_job_id) && cancel.cancels[0].owner_scope === 'film_owner:scratch', `Stop calls POST /projects/image-producer/cancel for the running job ${JSON.stringify(cancel.cancels)}`)
    await PL.page.waitForFunction(s => !document.querySelector(s + '[data-testid="fim-stop"]'), IM, { timeout: 8000 }).catch(() => {})
    PL.step(!(await PL.page.$(IM + '[data-testid="fim-stop"]')), 'after Stop the Stop button is gone')
  }
