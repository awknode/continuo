'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section P7Jobs (lane p7-jobs; run alone with --only P7Jobs).
// Item 1 (VID-102): a job the artist cancelled reads "Cancelled" (quiet row, no error tone), is never counted as
// failed in the bar, and Dismiss / Clear failed clear it like a failure. The fake answers /jobs/list and /jobs/dismiss
// exactly like routes/generation/jobs_1.py + jobs_dismiss_1.py after this lane (failed and cancelled are dismissable;
// only failed is counted). Conditions only (DOM attributes, recorded requests), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, setSize, theme } = require('../lib/frame-measure.cjs')

function P7_FAKE() {
  const base = window.fakeRest
  const D = window.__p7j = { dismissed: new Set(), bodies: [], extra: [] }
  const DISMISSABLE = ['failed', 'cancelled']
  const all = async opts => { const out = await base('/jobs/list', opts); return [...D.extra, ...(out.jobs || [])] }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      const seen = new Set()
      const rows = [...D.extra, ...(out.jobs || []).filter(j => !D.only || !['running', 'queued', 'failed'].includes(j.state))].filter(j => !seen.has(j.job_id) && seen.add(j.job_id)).map(j => ({ ...j, dismissed: DISMISSABLE.includes(j.state) && D.dismissed.has(j.job_id) }))
      const counts = { running: rows.filter(j => j.state === 'running').length, waiting: rows.filter(j => j.state === 'queued').length, failed: rows.filter(j => j.state === 'failed' && !j.dismissed).length }
      return { ...out, jobs: body.include_dismissed ? rows : rows.filter(j => !j.dismissed), counts }
    }
    if (url === '/jobs/dismiss') {
      D.bodies.push(JSON.parse(JSON.stringify(body)))
      const rows = await all({ method: 'POST', body: { schema: 'studio.jobs-list/1', owner_scope: body.owner_scope } })
      if (!body.all_failed && !(Array.isArray(body.job_ids) && body.job_ids.length)) return { ok: false, reason_code: 'invalid_request', message: 'Name the jobs to dismiss, or all failed.', dismissed: [] }
      const want = body.all_failed ? rows.filter(j => DISMISSABLE.includes(j.state)).map(j => j.job_id) : body.job_ids
      for (const id of want) {
        const j = rows.find(x => x.job_id === id)
        if (!j) return { ok: false, reason_code: 'job_not_found', message: 'That job is not in this list.', dismissed: [] }
        if (j.state === 'running' || j.state === 'queued') return { ok: false, reason_code: 'job_running', message: 'A running job cannot be dismissed. Stop it first.', dismissed: [] }
        if (!DISMISSABLE.includes(j.state)) return { ok: false, reason_code: 'job_not_failed', message: 'Only a failed or cancelled job can be dismissed.', dismissed: [] }
      }
      want.forEach(id => D.dismissed.add(id))
      return { ok: true, reason_code: null, message: null, owner_scope: body.owner_scope, dismissed: want }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P7Jobs'
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'test', revision: 1 }
  const SCOPE = 'film_owner:' + PROJECT.project_id
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  // The artist's four stopped Krea runs as /jobs/list lists them after this lane.
  const CANCELLED = [0, 1, 2, 3].map(n => ({ module: 'image', job_id: 'imgjob_c' + String(n).repeat(31), state: 'cancelled', raw_state: 'quarantined', label: `Krea study ${n + 1}`,
    target_id: 'krea2-turbo-t2i-create', created_at: 1760342400 + n, started_at: 1760342401 + n, finished_at: 1760342460 + n, error: 'cancel_unknown' }))

  const look = () => page.evaluate(sel => {
    const b = document.querySelector(sel); if (!b) return null
    const words = []; const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); while (tw.nextNode()) { const t = tw.currentNode.textContent.trim(); if (t) words.push(t) }
    return { text: words.join(' '), failed: b.dataset.failed, title: b.title, red: Boolean(b.querySelector('[data-testid="film-suite-failed"]')) }
  }, TOGGLE)
  const rows = () => page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => {
    const d = li.closest('.fsb-jobrow') && li.closest('.fsb-jobrow').querySelector('[data-testid="film-suite-job-dismiss"]')
    const st = li.querySelector('.fsp-job-status')
    const dot = li.querySelector('.fsp-job-dot'), ring = dot ? getComputedStyle(dot, '::before') : null
    return { id: li.dataset.jobId, state: li.dataset.state, status: st ? st.textContent : '', color: st ? getComputedStyle(st).color : '', ring: ring ? ring.borderTopStyle : '', details: Boolean(li.querySelector('[data-testid="film-suite-job-details"]')),
      dismiss: d ? { title: d.title, label: d.getAttribute('aria-label') } : null }
  }), POP)
  const neutral = () => page.evaluate(sel => { const p = document.querySelector(sel); return p ? getComputedStyle(p).getPropertyValue('--fsp-dim').trim() && getComputedStyle(p).color : '' }, POP)

  for (const size of SIZES) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, P7_FAKE] })
    await page.evaluate(([p, extra]) => { window.__p7j.extra.push(...extra); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 107 }) }, [PROJECT, CANCELLED])
    await page.waitForSelector(TOGGLE, { timeout: 8000 })
    await theme(page, 'light')
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${CANCELLED[0].job_id}"]`, { timeout: 8000 })
    const L = await look()
    const R0 = await rows()
    const failed0 = R0.filter(r => r.state === 'failed').length
    // The bar counts only real failures: the fixture's own failure(s), never the four cancels.
    PL.step(L && Number(L.failed) === failed0 && !new RegExp(`\\b${failed0 + 4} failed`).test(L.text) && !/cancel/i.test(L.text),
      `${at} ${W}: four cancelled jobs are not counted as failed in the bar (data-failed = the real failures only) ${JSON.stringify({ L, failed0 })}`)
    const C0 = R0.filter(r => CANCELLED.some(c => c.id === r.id || c.job_id === r.id))
    const tone = await neutral()
    PL.step(C0.length === 4 && C0.every(r => r.state === 'cancelled' && r.status === 'Cancelled' && !r.details && r.color === tone),
      `${at} ${W}: each cancelled job is a quiet "Cancelled" row (the popover's own text tone, no failure details) ${JSON.stringify({ C0, tone })}`)
    // Owner after p7-jobs (bench vision): a dashed ring reads as waiting; a cancelled job is over, so its ring is solid (with a slash).
    PL.step(C0.every(r => r.ring === 'solid'), `${at} ${W}: a cancelled row's glyph is a solid ring, never the dashed 'pending' look ${JSON.stringify(C0.map(r => r.ring))}`)
    PL.step(C0.every(r => r.dismiss && r.dismiss.title === 'Dismiss' && /^Dismiss Krea study \d$/.test(r.dismiss.label)),
      `${at} ${W}: every cancelled row has Dismiss like a failure ${JSON.stringify(C0.map(r => r.dismiss))}`)
    await PL.shot(`p7-jobs-cancelled-pop-${W}-light`)
    // Dismiss one cancelled row by hand: it goes through POST /jobs/dismiss and leaves the list.
    await page.click(`${POP} [data-testid="film-suite-job-dismiss"][data-job-id="${CANCELLED[0].job_id}"]`)
    await page.waitForFunction(([sel, id]) => !document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"]`), [POP, CANCELLED[0].job_id], { timeout: 8000 })
    const sent = await page.evaluate(() => window.__p7j.bodies.slice())
    PL.step(sent.length === 1 && JSON.stringify(sent[0]) === JSON.stringify({ owner_scope: SCOPE, job_ids: [CANCELLED[0].job_id] }), `${at} ${W}: Dismiss on a cancelled row sends exactly that job ${JSON.stringify(sent)}`)
    // Clear failed takes the remaining cancels with the failures.
    await page.click(`${POP} [data-testid="film-suite-jobs-clear"]`)
    await page.waitForFunction(sel => ![...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].some(li => ['failed', 'cancelled'].includes(li.dataset.state)), POP, { timeout: 8000 })
    const L2 = await look()
    const sent2 = await page.evaluate(() => window.__p7j.bodies.slice())
    PL.step(L2.failed === '0' && sent2.length === 2 && CANCELLED.slice(1).every(c => sent2[1].job_ids.includes(c.job_id)),
      `${at} ${W}: Clear failed also clears the cancelled rows ${JSON.stringify({ L2, sent2 })}`)
    await page.keyboard.press('Escape')
  }

  // ---- item 2 (PRJ-016): one job, one name. The bar's running job (the status pill) and the running Media tile show
  // the job's result_name like its Jobs row (cut in the middle: the take/date/extension end stays whole), the prompt
  // is the tooltip; a job without a result name keeps its prompt. Measured at 1600 and at the split width 840.
  const NAME = 'Die-Bootsverleiherin_image_free_12_20261029-171829.png'
  const PROMPT = 'Pier at dusk, long lens, film still, the substitute teacher waits'
  const RUN = { module: 'image', job_id: 'imgjob_' + 'd'.repeat(32), state: 'running', raw_state: 'running', label: PROMPT, result_name: NAME,
    target_id: 'krea2-turbo-t2i-create', created_at: Date.now() / 1000 - 3, started_at: Date.now() / 1000 - 2, finished_at: null, error: null }
  const LEAD = `${TOGGLE} [data-testid="frame-jobs-lead"]`
  // "The end stays whole": the name's last character is painted inside the name box, the bar button and the
  // tile (a Range on that character), whatever the start had to give up.
  const defineEnd = () => page.evaluate(() => { window.__p7end = (n, ...boxes) => { const b = n && n.querySelector('.fw-jobname-b'); const t = b && b.querySelector('bdi'); if (!t || !t.firstChild) return null
    const r = document.createRange(); const len = t.firstChild.length; r.setStart(t.firstChild, len - 1); r.setEnd(t.firstChild, len); const c = r.getBoundingClientRect(), bb = b.getBoundingClientRect()
    return c.width > 0 && c.right <= bb.right + 0.5 && c.left >= bb.left - 0.5 && boxes.every(x => x && c.right <= x.getBoundingClientRect().right + 0.5) } })
  const TILE = `[data-testid="media-col-running"][data-job-id="${RUN.job_id}"]`
  for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }]) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    // The fixture's own running, waiting and failed jobs are left out: this lane's run is the one active job (the artist's
    // usual case), so it leads the bar and the bar's room at 840 is the name's.
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, P7_FAKE] })
    await page.evaluate(([p, row]) => { window.__p7j.extra.push(row); window.__p7j.only = true; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 108 }) }, [PROJECT, RUN])
    await page.waitForSelector(LEAD, { timeout: 8000 })
    await theme(page, 'light')
    await defineEnd()
    const lead = await page.evaluate(([sel, run]) => {
      const t = document.querySelector(sel); if (!t) return null
      const n = t.querySelector('[data-testid="frame-jobs-name"]')
      const b = n && n.querySelector('.fw-jobname-b'), nb = n && n.getBoundingClientRect(), bb = b && b.getBoundingClientRect()
      const tb = t.getBoundingClientRect(), gb = t.closest('button').getBoundingClientRect()
      return { text: t.textContent, id: run, name: n ? n.dataset.name : null, nameText: n ? n.textContent : null, title: n ? n.title : t.title, endWhole: window.__p7end(n, t, t.closest('button'), t.closest('[data-testid="frame-bar"]')) === true && b.textContent === run.slice(-24),
        barFits: (() => { const bar = t.closest('[data-testid="frame-bar"]'); return bar.scrollWidth <= bar.clientWidth + 1 && gb.right <= bar.getBoundingClientRect().right + 0.5 })(),
        geo: b ? [bb.left, bb.right, nb.left, nb.right, tb.left, tb.right, gb.left, gb.right, ...[...t.children].map(c => Math.round(c.getBoundingClientRect().width))].map(Math.round) : null }
    }, [LEAD, NAME])
    PL.step(lead && lead.name === NAME && lead.nameText === NAME && lead.title === `${NAME} · ${PROMPT}` && lead.endWhole && lead.barFits && !lead.text.includes(PROMPT),
      `${at} ${W}: the bar's running job shows its result name (not the prompt), its last characters visible, the bar not overflowing, the prompt as tooltip ${JSON.stringify(lead)}`)
    const tile = await page.evaluate(sel => {
      const li = document.querySelector(sel); if (!li) return null
      const n = li.querySelector('.fmc-name'), b = li.querySelector('.fw-jobname-b')
      const nb = n && n.getBoundingClientRect(), bb = b && b.getBoundingClientRect()
      return { text: n ? n.textContent : null, name: n ? n.dataset.name : null, title: li.title, endWhole: window.__p7end(n, li) === true,
        geo: b ? [bb.left, bb.right, b.scrollWidth, b.clientWidth, nb.left, nb.right].map(Math.round) : null }
    }, TILE)
    if (tile) PL.step(tile.text === NAME && tile.name === NAME && tile.title === `${NAME} · ${PROMPT}` && tile.endWhole,
      `${at} ${W}: the running Media tile shows the same result name (end whole), the prompt as tooltip ${JSON.stringify(tile)}`)
    else PL.step(W === '840' && await page.locator(MC.SHOW_COL).count() === 1, `${at} ${W}: no running tile only where the Media column is folded away (Show Media in the bar)`)
    // The Jobs row names the job the same way (one name in three places).
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${RUN.job_id}"] [data-testid="film-suite-job-name"]`, { timeout: 8000 })
    const row = await page.evaluate(([sel, id]) => document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"] [data-testid="film-suite-job-name"]`).dataset.name, [POP, RUN.job_id])
    PL.step(row === NAME && lead && lead.name === row && (!tile || tile.name === row), `${at} ${W}: Jobs row, bar and tile carry one name ${JSON.stringify({ row, bar: lead && lead.name, tile: tile && tile.name })}`)
    await PL.shot(`p7-jobs-name-${W}-light`)
    await page.keyboard.press('Escape')
    // A job without a result name (an old job) keeps its prompt in the bar.
    await page.evaluate(id => { const r = window.__p7j.extra.find(x => x.job_id === id); r.result_name = null; window.__emit('jobs.changed', { owner_scope: 'film_owner:' + 'prj_' + '8'.repeat(32), job_ids: [id], reason: 'state' }) }, RUN.job_id)
    await page.waitForFunction(sel => { const t = document.querySelector(sel); return t && !t.querySelector('[data-testid="frame-jobs-name"]') }, LEAD, { timeout: 8000 })
    const old = await page.evaluate(sel => document.querySelector(sel).textContent, LEAD)
    PL.step(old.startsWith(PROMPT), `${at} ${W}: a job without a result name keeps its prompt in the bar "${old}"`)
  }

  // ---- item 3 (IMG-119): an Image run in flight. Under the artboard no unlabelled dark bar; the Media column counts the
  // running job ("1 running" in its footer), never "0 of 0 results" while the run is on.
  const IM = '[data-slot="image"] '
  for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }, { tag: '496', w: 496, h: 900, frame: { w: 496, h: 900 } }]) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = 'kj'
    await PL.install('empty', { before: [seedScript(frameData({ views })), FRAME_FAKE, P7_FAKE] })
    await page.evaluate(p => { window.__p7j.only = true; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 109 }) }, PROJECT)
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    // The run's caption on the artboard (fw-live-line) is watched from the click on: it may never be on screen as a
    // dark box without words (bench p6-name n07: an empty ~100 x 32 px pill at the artboard's foot before the first step).
    // The live route first answers "connecting" without a step, the state the bench met.
    await page.evaluate(() => { window.__fake.holdAll = true; const W = window.__p7cap = { seen: 0, empty: [] }
      const base = window.fakeRest; let held = 2
      window.fakeRest = async (url, opts = {}) => { if (url.startsWith('/image/preview/live') && held > 0) { held -= 1; const id = new URLSearchParams(url.split('?')[1] || '').get('job'); return { image_producer_job_id: id, state: 'connecting', rev: 0, unchanged: false, source: 'progress', step: null, total: null } } return base(url, opts) }
      new MutationObserver(() => { const c = document.querySelector('[data-slot="image"] [data-testid="fw-live-line"]'); if (!c) return; W.seen += 1; const r = c.getBoundingClientRect()
        if (r.width && !c.textContent.trim() && !c.querySelector('.fw-livebar')) W.empty.push(Math.round(r.width) + 'x' + Math.round(r.height)) }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }) })
    await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a harbour crane at dusk')
    await page.click(IM + '[data-testid="fim-generate"]')
    await page.waitForFunction(() => Object.keys(window.__fake.runs || {}).length > 0, null, { timeout: 8000 })
    // The backend lists the submitted run as a running job with its result name (what /jobs/list answers).
    await page.evaluate(([scope, name]) => { const id = Object.keys(window.__fake.runs)[0]
      window.__p7j.extra.push({ module: 'image', job_id: id, state: 'running', raw_state: 'running', label: 'a harbour crane at dusk', result_name: name, target_id: 'krea2-turbo-t2i-create', created_at: Date.now() / 1000 - 1, started_at: Date.now() / 1000, finished_at: null, error: null })
      window.__emit('jobs.changed', { owner_scope: scope, job_ids: [id], reason: 'state' }) }, [SCOPE, 'test_image_free_1_20261029-180000.png'])
    await page.waitForSelector(`${TOGGLE}[data-running="1"]`, { timeout: 8000 })
    await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); return l && /Step \d/.test(l.textContent) }, IM, { timeout: 15000 })
    await require('./stage-contrast.cjs')(PL, IM + '[data-testid="fw-live-line"] .fw-livecap-t', IM + '[data-testid="fw-live-line"]', `w36 Image running ${W}`)
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null))))
    await theme(page, 'dark')
    // Every box inside the Image page below the artboard that paints a dark fill and names nothing (no text, no label, no title).
    const probe = await page.evaluate(s => {
      const root = document.querySelector(s.trim()); const stage = root && root.querySelector('[data-testid="fim-stage"]'); if (!stage) return null
      const sb = stage.getBoundingClientRect()
      const parse = c => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { l: (p[0] * 0.2126 + p[1] * 0.7152 + p[2] * 0.0722) / 255, a: p.length > 3 ? p[3] : 1 } }
      const bars = [...root.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); if (r.width < 40 || r.height < 4 || r.height > 60 || r.top < sb.bottom - 80 || r.top > sb.bottom + 80) return false
        const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false
        const c = parse(cs.backgroundColor); if (!c || c.a < 0.5 || c.l > 0.25) return false
        const named = (e.textContent || '').trim() || e.getAttribute('aria-label') || e.title || e.querySelector('[aria-label],[title],img,svg,canvas')
        return !named }).map(e => { const r = e.getBoundingClientRect(); return { cls: String(e.className).slice(0, 60), testid: e.dataset.testid || null, role: e.getAttribute('role'), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(e).backgroundColor } })
      return { stageBottom: Math.round(sb.bottom), bars }
    }, IM)
    PL.step(probe && probe.bars.length === 0, `${at} ${W}: while an Image job runs no unlabelled dark bar sits under the artboard ${JSON.stringify(probe)}`)
    const cap = await page.evaluate(() => ({ seen: window.__p7cap.seen, empty: [...new Set(window.__p7cap.empty)], now: (document.querySelector('[data-slot="image"] [data-testid="fw-live-line"]') || {}).textContent || null }))
    PL.step(cap.seen > 0 && cap.empty.length === 0 && /^Step \d+\/\d+/.test(cap.now || ''), `${at} ${W}: the run's caption on the artboard always names the run (never an empty dark box, from the click to the steps) ${JSON.stringify(cap)}`)
    const media = await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); if (!c || c.hidden || !c.getBoundingClientRect().width) return null
      return { count: (c.querySelector('[data-testid="media-col-count"]') || {}).textContent || '', title: (c.querySelector('[data-testid="media-col-count"]') || {}).title || '', tiles: c.querySelectorAll('[data-testid="media-col-running"]').length,
        bin: (c.querySelector('select option:checked') || {}).textContent || '' } })
    if (media) PL.step(media.tiles === 1 && /\b1 running\b/.test(media.count) && !/^0 of 0\b/.test(media.count) && /· 1 running$/.test(media.title),
      `${at} ${W}: the Media column counts the running job (its tile, "1 running" in the footer, never "0 of 0 results") ${JSON.stringify(media)}`)
    // Design change w36-disabled 3 (not a weakened check): 496 is another folded-column width.
    else PL.step((W === '840' || W === '496') && await page.locator(MC.SHOW_COL).count() === 1, `${at} ${W}: the Media column is folded away at this width (Show Media in the bar)`)
    await PL.shot(`p7-jobs-image-running-${W}-dark`)
    await page.evaluate(() => { window.__fake.holdAll = false })
  }
}
