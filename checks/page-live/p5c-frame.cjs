'use strict'
// Film Suite page-live section P5cFrame (lane p5c-frm; run alone with --only P5cFrame).
// Item 1 (FRM-015/016, frame charter decision 3, as amended): failed jobs in the bar are text plus a Hermes status glyph
// (SVG outline), never a round dot or a filled pill; each failed row in the popover has a frameless Dismiss, the
// popover has "Clear failed", and a dismissed failure never counts again, whether the hand or Hermes dismissed it.
// The fake answers /jobs/dismiss exactly like the backend (job_running, job_not_found) and leaves dismissed rows out
// of /jobs/list. Conditions only (DOM attributes, recorded requests), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')

// Runs in the page after FRAME_FAKE: the backend's dismiss store in front of the shared /jobs/list.
function DISMISS_FAKE() {
  const base = window.fakeRest
  const D = window.__p5f = { dismissed: new Set(), bodies: [], extra: [] }
  const listed = async opts => { const out = await base('/jobs/list', opts); return [...(out.jobs || []), ...D.extra] }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      const all = [...(out.jobs || []), ...D.extra].map(j => ({ ...j, dismissed: (j.state === 'failed' || j.state === 'cancelled') && D.dismissed.has(j.job_id) }))
      const counts = { running: all.filter(j => j.state === 'running').length, waiting: all.filter(j => j.state === 'queued').length, failed: all.filter(j => j.state === 'failed' && !j.dismissed).length }
      return { ...out, jobs: body.include_dismissed ? all : all.filter(j => !j.dismissed), counts }
    }
    if (url === '/jobs/dismiss') {
      D.bodies.push(JSON.parse(JSON.stringify(body)))
      const all = await listed({ method: 'POST', body: { schema: 'studio.jobs-list/1', owner_scope: body.owner_scope } })
      if (!body.all_failed && !(Array.isArray(body.job_ids) && body.job_ids.length)) return { ok: false, reason_code: 'invalid_request', message: 'Name the jobs to dismiss, or all failed.', dismissed: [] }
      const want = body.all_failed ? all.filter(j => j.state === 'failed' || j.state === 'cancelled').map(j => j.job_id) : body.job_ids
      for (const id of want) {
        const j = all.find(x => x.job_id === id)
        if (!j) return { ok: false, reason_code: 'job_not_found', message: 'That job is not in this list.', dismissed: [] }
        if (j.state === 'running' || j.state === 'queued') return { ok: false, reason_code: 'job_running', message: 'A running job cannot be dismissed. Stop it first.', dismissed: [] }
        if (j.state !== 'failed' && j.state !== 'cancelled') return { ok: false, reason_code: 'job_not_failed', message: 'Only a failed or cancelled job can be dismissed.', dismissed: [] }
      }
      want.forEach(id => D.dismissed.add(id))
      return { ok: true, reason_code: null, message: null, owner_scope: body.owner_scope, dismissed: want }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5cFrame'
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour film', revision: 1 }
  const SCOPE = 'film_owner:' + PROJECT.project_id
  const views = scriptViews(PROJECT.name)
  const BAR = '[data-testid="frame-bar"]', TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const FAILED_ROWS = [
    { module: 'image', job_id: 'imgjob_' + '1'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Pier at dusk', created_at: null, started_at: null, finished_at: null, error: 'Generation request is invalid: The keyframe is outside the approved folders' },
    { module: 'image', job_id: 'imgjob_' + '2'.repeat(32), state: 'failed', raw_state: 'quarantined', label: 'Gull close-up', created_at: null, started_at: null, finished_at: null, error: 'A model file is missing: flux.safetensors not found' }
  ]
  const boot = async size => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, DISMISS_FAKE] })
    await page.evaluate(([p, rows]) => { window.__p5f.extra.push(...rows); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 78 }) }, [PROJECT, FAILED_ROWS])
    await page.waitForSelector(`${TOGGLE}[data-failed="3"]`, { timeout: 8000 }).catch(() => {})
  }
  const look = () => page.evaluate(sel => {
    const b = document.querySelector(sel); if (!b) return null
    const f = b.querySelector('[data-testid="film-suite-failed"]')
    const cs = getComputedStyle(b)
    // Every element of the toggle: none may paint a fill or a radius above 4 px (no dot, no pill).
    const painted = [...b.querySelectorAll('*')].filter(e => !(e instanceof SVGElement)).map(e => ({ c: String(e.className), bg: getComputedStyle(e).backgroundColor, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 }))
      .filter(x => (x.bg !== 'rgba(0, 0, 0, 0)' && x.bg !== 'transparent') || x.r > 4)
    const g = f && f.querySelector('svg')
    const gs = g && getComputedStyle(g)
    // The words as read: every text node in order, one space apart (the spans sit apart by the flex gap).
    const words = []; const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); while (tw.nextNode()) { const t = tw.currentNode.textContent.trim(); if (t) words.push(t) }
    return { text: words.join(' '), failed: b.dataset.failed, dot: Boolean(b.querySelector('.fsp-failed-dot, i')), bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) || 0, painted,
      glyph: g ? { w: Math.round(g.getBoundingClientRect().width), fill: gs.fill, stroke: gs.stroke } : null, h: Math.round(b.getBoundingClientRect().height), clipped: b.scrollWidth > b.clientWidth + 1 }
  }, TOGGLE)
  const rows = () => page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => {
    const d = li.closest('.fsb-jobrow') && li.closest('.fsb-jobrow').querySelector('[data-testid="film-suite-job-dismiss"]')
    const ds = d && getComputedStyle(d), r = d && d.getBoundingClientRect()
    return { id: li.dataset.jobId, state: li.dataset.state, status: (li.querySelector('.fsp-job-status') || {}).textContent || '', dismiss: d ? { title: d.title, label: d.getAttribute('aria-label'), border: ds.borderTopColor, bg: ds.backgroundColor, w: Math.round(r.width), h: Math.round(r.height), text: d.textContent.trim() } : null }
  }), POP)

  for (const size of SIZES) {
    const W = size.tag
    await boot(size)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const L = await look()
      PL.step(L && L.failed === '3' && !L.dot && L.glyph && L.glyph.w >= 12 && L.glyph.fill === 'none' && L.painted.length === 0 && (L.bg === 'rgba(0, 0, 0, 0)' || L.bg === 'transparent') && L.radius <= 4 && !L.clipped,
        `${at} ${W} ${mode}: 3 failed jobs are text + an outline status glyph (SVG, fill none); no dot element, no filled background, radius <= 4, nothing clipped ${JSON.stringify(L)}`)
      // The fixture also runs two jobs and waits one: the bar leads with the running job, then the scoped counts.
      if (W === '1600') PL.step(L && /^◌ Night bus pan · \d+:\d\d · 1 waiting · 3 failed$/.test(L.text), `${at} 1600 ${mode}: the bar reads "<running job> · m:ss · 1 waiting · 3 failed" (scoped text, frame decision 3) "${L && L.text}"`)
      else PL.step(L && /^◌ \d+:\d\d \+1 3$/.test(L.text), `${at} 496 ${mode}: narrow, elapsed, +waiting, then the glyph and the failed count "${L && L.text}"`)
      const m = await audit(page, TOGGLE)
      PL.step(m && m.lowC.length === 0 && m.sizes.every(px => [11, 12, 14].includes(px)), `${at} ${W} ${mode}: the jobs text is AA and 11/12/14 px ${JSON.stringify(m && { lowC: m.lowC, sizes: m.sizes })}`)
      await PL.shot(`p5c-frame-bar-failed-${W}-${mode}`)
    }
    await theme(page, 'light')
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"]`, { timeout: 8000 }).catch(() => {})
    const R0 = await rows()
    const failed0 = R0.filter(r => r.state === 'failed')
    // FRM-016: one row per failure, each with its own reason.
    PL.step(failed0.length === 3 && new Set(failed0.map(r => r.status)).size === 3 && failed0.every(r => /^Failed · /.test(r.status)), `${at} ${W}: three failures = three rows, each with its own reason ${JSON.stringify(failed0.map(r => r.status))}`)
    PL.step(failed0.every(r => r.dismiss && r.dismiss.title === 'Dismiss' && /^Dismiss /.test(r.dismiss.label) && r.dismiss.text === '' && r.dismiss.border === 'rgba(0, 0, 0, 0)' && r.dismiss.bg === 'rgba(0, 0, 0, 0)' && r.dismiss.w === r.dismiss.h && r.dismiss.w >= 24) && R0.filter(r => r.state !== 'failed' && r.state !== 'cancelled').every(r => !r.dismiss)
      && R0.filter(r => r.state === 'cancelled').every(r => r.dismiss && r.dismiss.title === 'Dismiss'),
      `${at} ${W}: every failed row and every cancelled row (lane p7-jobs; only those) has Dismiss: a frameless square icon button >= 24 px, tooltip "Dismiss" ${JSON.stringify(R0.map(r => [r.state, r.dismiss]))}`)
    const clear = await page.evaluate(sel => { const c = document.querySelector(`${sel} [data-testid="film-suite-jobs-clear"]`); if (!c) return null; const s = getComputedStyle(c); return { text: c.textContent.trim(), border: s.borderTopColor, bg: s.backgroundColor, h: Math.round(c.getBoundingClientRect().height) } }, POP)
    // Design change w35-ui 13 (not a weakened check): the bulk action names what it clears (critic run 2 #9)
    PL.step(clear && clear.text === (R0.some(r => r.state === 'cancelled') ? 'Clear failed and cancelled' : 'Clear failed') && clear.border === 'rgba(0, 0, 0, 0)' && clear.bg === 'rgba(0, 0, 0, 0)' && clear.h >= 24, `${at} ${W}: the popover has "Clear failed" (frameless) ${JSON.stringify(clear)}`)
    await PL.shot(`p5c-frame-jobs-pop-${W}-light`)
    // Dismiss the first failed row by hand: the row and the count go, the request names exactly that job.
    const first = failed0[0].id
    await page.click(`${POP} [data-testid="film-suite-job-dismiss"][data-job-id="${first}"]`)
    await page.waitForSelector(`${TOGGLE}[data-failed="2"]`, { timeout: 8000 }).catch(() => {})
    const R1 = await rows()
    const sent = await page.evaluate(() => window.__p5f.bodies.slice())
    PL.step(!R1.some(r => r.id === first) && R1.filter(r => r.state === 'failed').length === 2 && (await look()).failed === '2' && sent.length === 1 && JSON.stringify(sent[0]) === JSON.stringify({ owner_scope: SCOPE, job_ids: [first] }),
      `${at} ${W}: Dismiss removes the row and the count (3 -> 2) through POST /jobs/dismiss ${JSON.stringify({ sent, left: R1.map(r => r.id) })}`)
    // Clear failed: every failure goes, the waiting and running rows stay.
    await page.click(`${POP} [data-testid="film-suite-jobs-clear"]`)
    await page.waitForSelector(`${TOGGLE}[data-failed="0"]`, { timeout: 8000 }).catch(() => {})
    const R2 = await rows()
    const L2 = await look()
    PL.step(R2.filter(r => r.state === 'failed' || r.state === 'cancelled').length === 0 && R2.length === R0.length - 3 - R0.filter(r => r.state === 'cancelled').length && L2.failed === '0' && !/failed/.test(L2.text) && await page.locator(`${POP} [data-testid="film-suite-jobs-clear"]`).count() === 0,
      `${at} ${W}: Clear failed empties the failures (and, lane p7-jobs, the cancelled rows); the other rows stay; the bar no longer says failed ${JSON.stringify({ rows: R2.map(r => r.state), text: L2.text })}`)
    // The fake refuses like the backend: a running job cannot be dismissed (job_running).
    const refused = await page.evaluate(scope => window.fakeRest('/jobs/dismiss', { method: 'POST', body: { owner_scope: scope, job_ids: ['studio:clip-running'] } }), SCOPE)
    PL.step(refused && refused.ok === false && refused.reason_code === 'job_running', `${at} ${W}: a running job is refused job_running ${JSON.stringify(refused)}`)
    await page.keyboard.press('Escape')
    // Hermes: a new failure arrives (jobs.changed), the bar counts it; continuo_jobs_dismiss stores it on the backend and
    // the backend's jobs.changed hint makes the bar follow, without a click in this window.
    const hermesRow = { module: 'image', job_id: 'imgjob_' + '3'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Hermes study', created_at: null, started_at: null, finished_at: null, error: 'ComfyUI: out of VRAM' }
    await page.evaluate(([row, scope]) => { window.__p5f.extra.push(row); window.__emit('jobs.changed', { owner_scope: scope, job_ids: [row.job_id], reason: 'state' }) }, [hermesRow, SCOPE])
    await page.waitForSelector(`${TOGGLE}[data-failed="1"]`, { timeout: 8000 }).catch(() => {})
    const before = await look()
    const ack = await page.evaluate(([id, scope]) => window.fakeRest('/jobs/dismiss', { method: 'POST', body: { owner_scope: scope, job_ids: [id] } }).then(out => { window.__emit('jobs.changed', { owner_scope: scope, job_ids: [id], reason: 'state' }); return out }), [hermesRow.job_id, SCOPE])
    await page.waitForSelector(`${TOGGLE}[data-failed="0"]`, { timeout: 8000 }).catch(() => {})
    const after = await look()
    PL.step(before.failed === '1' && ack.ok === true && after.failed === '0' && !/failed/.test(after.text), `${at} ${W}: Hermes' dismiss updates the bar (1 failed -> none) ${JSON.stringify({ before: before.text, ack, after: after.text })}`)
  }
}
