'use strict'
// Film Suite page-live section W25Imgfix (--only W25Imgfix), lane w25-imgfix.
// Item 1 (IMG-212, the artist's window on Install 130): a Generate x4 run read in the Jobs popover as
// "Local · Krea 2 · Sample-film_image_free_9_….png · Done · took 0:21" and the running chip as
// "Sample-film_i…_7_….png · 0:08 / ~0:00" while the Image pane said "about 22 s". Reference: Lightroom's activity bar
// names the task, Resolve's render queue names the preset + clip and keeps the output path in the job's details.
// Wanted: the row and the chip name the run "Krea 2 Turbo · ×4 · <prompt start>" (file only behind Details), and the
// chip's estimate is the pane's estimate. The fake /jobs/list answers like routes/generation/jobs_1.py after this lane
// (model_label, run {size, settled, failed}, imports with target filmsuite-import-v1). Conditions only, no fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

function W25_FAKE() {
  const base = window.fakeRest
  const D = window.__w25 = { extra: [], lists: 0 }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      D.lists += 1
      // This section's jobs are the only ones (the artist's case: one run on, earlier runs and imports done).
      return { ...out, jobs: D.extra.slice(), counts: { running: D.extra.filter(j => j.state === 'running').length, waiting: 0, failed: D.extra.filter(j => j.state === 'failed').length } }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page, at = 'W25Imgfix'
  const PROJECT = { project_id: 'prj_' + '2'.repeat(32), name: 'Sample film', revision: 1 }
  const SCOPE = 'film_owner:' + PROJECT.project_id
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]', IM = '[data-slot="image"] '
  const PROMPT = 'An old harbour ferry at dawn, fog on the water, a woman in a red coat waits on the pier, film still'
  const now = Date.now() / 1000
  const KREA = 'krea2-turbo-t2i-create', IMPORT = 'filmsuite-import-v1'
  const job = (id, extra) => ({ module: 'image', job_id: 'imgjob_' + id.repeat(32).slice(0, 32), raw_state: 'collected', label: PROMPT, target_id: KREA, workflow_label: 'Local · Krea 2',
    model_label: 'Krea 2 Turbo', error: null, reason_code: null, by: 'artist', dismissed: false, ...extra })
  // Two finished rendered runs of 22 s, three imported pictures (no run time: done the moment they were sent).
  const DONE = job('a', { state: 'done', result_name: 'Sample-film_image_free_9_20261107-183449.png', created_at: now - 600, started_at: now - 599, finished_at: now - 577, run: { size: 4, settled: 4, failed: 0 } })
  const DONE2 = job('b', { state: 'done', result_name: 'Sample-film_image_free_5_20261107-182000.png', created_at: now - 900, started_at: now - 899, finished_at: now - 877 })
  const IMPORTS = ['c', 'd', 'e'].map((id, n) => job(id, { state: 'done', label: `pier-${n}.png`, target_id: IMPORT, workflow_label: 'Local · filmsuite-import-v1', model_label: null, result_name: null,
    created_at: now - 300 - n, started_at: now - 300 - n, finished_at: now - 300 - n + 0.2 }))
  const RUN = job('f', { state: 'running', raw_state: 'running', result_name: 'Sample-film_image_free_7_20261107-184001.png', created_at: now - 9, started_at: now - 8, finished_at: null, run: { size: 4, settled: 1, failed: 0 } })
  const WANT = 'Krea 2 Turbo · ×4 · An old harbour ferry at dawn, fog on the water…' // the prompt cut at a word
  for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '840', w: 840, h: 1000, frame: { w: 840, h: 1000 } }]) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, W25_FAKE] })
    await page.evaluate(([p, rows]) => { window.__w25.extra.push(...rows); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 251 }) }, [PROJECT, [RUN, DONE, DONE2, ...IMPORTS]])
    await page.evaluate(scope => window.__emit('jobs.changed', { owner_scope: scope, reason: 'state' }), SCOPE)
    await page.waitForSelector(`${TOGGLE}[data-running="1"]`, { timeout: 8000 })
    await theme(page, 'light')
    // 1) the chip names the run (model · ×N · prompt start), never the file, and its estimate is the pane's
    const chip = await page.evaluate(sel => { const t = document.querySelector(sel + ' [data-testid="frame-jobs-lead"]'); return t ? { text: t.textContent, file: Boolean(t.querySelector('[data-testid="frame-jobs-name"]')) } : null }, TOGGLE)
    const pane = await page.evaluate(s => (document.querySelector(s + '[data-testid="fim-run-line"]') || {}).textContent || null, IM)
    const paneS = pane && /about (\d+) s/.exec(pane), chipEst = chip && /~(\d+):(\d\d)/.exec(chip.text)
    PL.step(Boolean(chip && !chip.file && !/\.png|_free_/.test(chip.text) && (W === '840' || chip.text.startsWith('Krea 2 Turbo · ×4 · An old harbour'))),
      `${at} ${W} 1a chip: the running chip names the run (Krea 2 Turbo · ×4 · prompt), never the file ${JSON.stringify(chip)}`)
    // Design change w35-ui GEM-220 (not a weakened check): the pane no longer prints an estimate (maintainer review); the chip
    // carries the measured one (22 s runs -> ~0:22), never ~0:00.
    if (W === '1600') PL.step(Boolean(!paneS && pane === null && chipEst && Number(chipEst[1]) * 60 + Number(chipEst[2]) === 22),
      `${at} ${W} 1b estimate: the chip's estimate is the measured 22 s and the pane shows none (w35-ui GEM-220) ${JSON.stringify({ chip: chip && chip.text, pane })}`)
    // 2) the Jobs rows name the run; the file sits behind Details only
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${DONE.job_id}"]`, { timeout: 8000 })
    const rows = await page.evaluate(([sel, ids]) => ids.map(id => { const li = document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"]`); if (!li) return null
      const title = li.querySelector('.fsp-job-title'), det = li.querySelector('[data-testid="film-suite-job-file"]'), tb = title.getBoundingClientRect(), lb = li.getBoundingClientRect()
      return { id, title: title.textContent, file: det ? (det.querySelector('[data-testid="film-suite-job-file-name"]') || {}).textContent : null, open: det ? det.open : null, status: (li.querySelector('.fsp-job-status') || {}).textContent || '',
        fits: tb.right <= lb.right + 0.5 && title.scrollWidth <= title.clientWidth + 1 } }), [POP, [DONE.job_id, RUN.job_id]])
    PL.step(rows.every(Boolean) && rows[0].title === WANT && rows[1].title === WANT && rows.every(r => !/\.png|_free_|Local ·/.test(r.title)) && rows[0].file === DONE.result_name && rows[0].open === false && /^Done · took 0:22$/.test(rows[0].status),
      `${at} ${W} 1c rows: a Generate ×4 run reads "${WANT}"; the file only behind Details ${JSON.stringify(rows)}`)
    const imp = await page.evaluate(([sel, id]) => { const li = document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"]`); return li ? li.querySelector('.fsp-job-title').textContent : null }, [POP, IMPORTS[0].job_id])
    // Changed by w39-p2-detail (a37933a8, decided): an import row reads "Import · <file stem, separators as spaces>", never a model.
    PL.step(imp === 'Import · pier 0', `${at} ${W} 1d: a row without a known model keeps one stable name, the import's "Import · pier 0" ${JSON.stringify(imp)}`)
    await PL.shot(`w25-imgfix-jobs-${W}-light`)
    await page.keyboard.press('Escape')
  }

  // ---- item 2 (IMG-212 stale failed): a Krea run that died with the previous process ("Failed ·
  // It did not finish") kept the bar red for a day and sat on top of the list across restarts. The fake answers like
  // jobs_dismiss_1._jobs_mark_dismissed after this lane: a failure settled before this backend started carries
  // interrupted: true, and counts never count it. Dismissed ids persist (one store across the two installs = a restart).
  const DEAD = job('9', { state: 'failed', raw_state: 'failed', result_name: 'Sample-film_image_free_1_20261106-212619.png', created_at: now - 86000, started_at: now - 85999, finished_at: now - 85975,
    error: 'execution_failed', reason_code: null, interrupted: true })
  const NEWER = job('8', { state: 'done', result_name: 'Sample-film_image_free_3_20261107-090000.png', created_at: now - 40000, started_at: now - 39999, finished_at: now - 39977 })
  const OLDER = job('7', { state: 'done', result_name: 'Sample-film_image_free_0_20261106-100000.png', created_at: now - 120000, started_at: now - 119999, finished_at: now - 119977 })
  // The dismissed store outlives the page (the backend's jobs-dismissed JSON): kept here across the two installs.
  let stored = []
  const STALE_FAKE = keep => `(() => { const base = window.fakeRest; const D = window.__w25s = { dismissed: ${JSON.stringify(keep)}, bodies: [] }
    window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
      if (url === '/jobs/dismiss') { D.bodies.push(b); for (const id of b.job_ids || []) if (!D.dismissed.includes(id)) D.dismissed.push(id); return { ok: true, reason_code: null, dismissed: b.job_ids || [] } }
      if (url === '/jobs/list') { const out = await base(url, opts); const jobs = (out.jobs || []).filter(j => !D.dismissed.includes(j.job_id)); return { ...out, jobs, counts: { running: 0, waiting: 0, failed: jobs.filter(j => j.state === 'failed' && !j.interrupted).length } } }
      return base(url, opts) } })()`
  for (const pass of ['first', 'restart']) {
    await setSize(PL, { tag: '1600', w: 1600, h: 1000, frame: null })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, W25_FAKE, STALE_FAKE(stored)] })
    await page.evaluate(([p, rows]) => { window.__w25.extra.push(...rows); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 252 }) }, [PROJECT, [NEWER, DEAD, OLDER]])
    const n0 = await page.evaluate(scope => { const n = window.__w25.lists; window.__emit('jobs.changed', { owner_scope: scope, reason: 'state' }); return n }, SCOPE)
    await page.waitForFunction(n => window.__w25.lists > n, n0, { timeout: 8000 })
    await page.waitForFunction(sel => { const t = document.querySelector(sel); return t && t.dataset.running === '0' }, TOGGLE, { timeout: 8000 })
    const bar = await page.evaluate(sel => { const t = document.querySelector(sel); return { failed: t.dataset.failed, red: Boolean(t.querySelector('[data-testid="film-suite-failed"]')), text: t.textContent } }, TOGGLE)
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"]`, { timeout: 8000 })
    const list = await page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => ({ id: li.dataset.jobId, state: li.dataset.state, status: (li.querySelector('.fsp-job-status') || {}).textContent || '',
      dot: getComputedStyle(li.querySelector('.fsp-job-dot'), '::before').backgroundColor, clear: Boolean(document.querySelector('[data-testid="film-suite-jobs-clear"]')) })), POP)
    if (pass === 'first') {
      const order = list.map(r => r.id)
      const dead = list.find(r => r.id === DEAD.job_id)
      PL.step(bar.failed === '0' && !bar.red && Boolean(dead) && dead.state === 'interrupted' && dead.status === 'Interrupted' && !/Failed|did not finish/.test(dead.status)
        && order.indexOf(NEWER.job_id) < order.indexOf(DEAD.job_id) && order.indexOf(DEAD.job_id) < order.indexOf(OLDER.job_id),
        `${at} 2a: a job that died with the previous process reads "Interrupted" in its place by time, the bar is not red ${JSON.stringify({ bar, list })}`)
      await PL.shot('w25-imgfix-interrupted-1600-light')
      PL.step(list[0].clear === true, `${at} 2b: Clear failed is offered for it ${JSON.stringify(list.map(r => r.clear))}`)
      await page.click('[data-testid="film-suite-jobs-clear"]')
      await page.waitForFunction(([sel, id]) => !document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"]`), [POP, DEAD.job_id], { timeout: 8000 })
      const sent = await page.evaluate(() => window.__w25s.bodies.slice())
      stored = await page.evaluate(() => window.__w25s.dismissed.slice())
      PL.step(sent.length === 1 && sent[0].job_ids.includes(DEAD.job_id), `${at} 2c: Clear failed sends it to /jobs/dismiss (persisted like Hermes' continuo_jobs_dismiss) ${JSON.stringify(sent)}`)
      await page.keyboard.press('Escape')
    } else {
      PL.step(!list.some(r => r.id === DEAD.job_id) && bar.failed === '0' && !bar.red, `${at} 2d: after a restart the cleared job stays gone and the bar stays quiet ${JSON.stringify({ bar, ids: list.map(r => r.id) })}`)
      await page.keyboard.press('Escape')
    }
  }

  // ---- item 3 (IMG-213): Image's History shows who made each step. Hermes generates with its own free prompt (the
  // bridge's set_manual_prompt + generate, as continuo_image_action sends them), then the artist switches Turbo -> Raw by
  // hand. Reference: Cut's Versions ("Rough cut from the script · Hermes", "Trim … · You"), Lightroom's History panel.
  {
    const IM = '[data-slot="image"] '
    await setSize(PL, { tag: '1600', w: 1600, h: 1000, frame: null })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    await page.waitForFunction(() => Boolean(window.__fake.bridge && window.__fake.bridge.state && window.__fake.bridge.window), null, { timeout: 8000 })
    const agentOnce = (action, payload = {}) => page.evaluate(async ([action, payload]) => {
      const B = window.__fake.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
      return null
    }, [action, payload])
    const agent = async (action, payload) => { for (let n = 0; n < 4; n += 1) { const rev = await page.evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a
      await page.waitForFunction(r => window.__fake.bridge.revision > r, rev, { timeout: 8000 }) } return agentOnce(action, payload) }
    const a1 = await agent('set_manual_prompt', { text: 'a lighthouse keeper mends a red net, film still' })
    const a2 = await agent('generate', {})
    await page.click(IM + '[data-testid="fim-presets"] [data-preset="raw"]')
    await page.waitForSelector(IM + '[data-testid="fim-presets"] [data-preset="raw"][aria-pressed="true"]', { timeout: 8000 })
    await page.click(IM + '[data-testid="fw-dock-tab-history"]')
    await page.waitForSelector(IM + '[data-testid="fim-pane-history"]:not([hidden])', { timeout: 8000 })
    const rows = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-pane-history"] [data-testid="fim-step"]')].map(r => ({ by: r.dataset.by, what: (r.querySelector('.fw-hrow-what') || {}).textContent || '',
      at: (r.querySelector('.fw-hrow-at') || {}).textContent || '', who: (r.querySelector('.fw-hrow-who [aria-label]') || {}).getAttribute ? r.querySelector('.fw-hrow-who [aria-label]').getAttribute('aria-label') : null })), IM)
    const hermesGen = rows.find(r => r.by === 'hermes' && /^Generate/.test(r.what))
    const handRaw = rows.find(r => r.by === 'artist' && /Raw/.test(r.what))
    PL.step(Boolean(a1 && a1.ok && a2 && a2.ok && hermesGen && handRaw && hermesGen.who === 'Hermes' && handRaw.who === 'You' && /^\d\d:\d\d$/.test(hermesGen.at) && /^\d\d:\d\d$/.test(handRaw.at) && rows.indexOf(handRaw) < rows.indexOf(hermesGen)),
      `${at} 3: Image History lists Hermes' Generate (Hermes mark) and the hand's Turbo -> Raw (You), each with its time, newest first ${JSON.stringify({ a1: a1 && a1.ok, a2: a2 && (a2.ok || a2.reason_code), rows })}`)
    await PL.shot('w25-imgfix-history-1600-light')
  }

  // ---- item 4 (Rule 5 Quiet): the Image top bar's Hermes chip showed the tool's raw answer ("Hermes: started; follow
  // state.develop.generative.job, the layer appears in state.develop.generative…", bench picture w24edit2-fill-1600).
  // Chips name the action in artist words ("Hermes · Fill · a red boat"). An observer reads every Hermes chip/line on the
  // pages (Image agent-note, Cut tl-hermes, Script script-hermes, Previz previz-hermes) for the whole step and fails on
  // agent words: "state.", "follow", "recorded OK", snake_case verbs.
  {
    const IM = '[data-slot="image"] ', q = s => IM + s
    await page.setViewportSize({ width: 256 + 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
    PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
    await page.evaluate(() => {
      const seen = window.__w25chips = []
      const SEL = '[data-testid="agent-note"],[data-testid="tl-hermes-text"],[data-testid="script-hermes-text"],[data-testid="previz-hermes"]'
      const read = () => { for (const n of document.querySelectorAll(SEL)) { const t = (n.textContent || '').trim(); if (t && !seen.includes(t)) seen.push(t) } }
      new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true })
      const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#d9a67a'; g.fillRect(0, 0, 600, 400)
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (url.startsWith('/image/edit/capabilities')) { const op = { available: true }; return { schema: 'studio.image-edit-capabilities/1', families: [{ family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { fill: op, replace: op, remove: op, restyle: { available: true, strength: true }, relight: op, outpaint: op } }] } }
        if (url === '/image/edit' && opts.method === 'POST') return { error: { code: 'execution_failed', message: 'The edit failed.' } }
        return prev(url, opts)
      }
    })
    const agentOnce = (action, payload = {}) => page.evaluate(async ([action, payload]) => {
      const B = window.__fake.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
      return null
    }, [action, payload])
    const agent = async (action, payload) => { for (let n = 0; n < 4; n += 1) { const rev = await page.evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a
      await page.waitForFunction(r => window.__fake.bridge.revision > r, rev, { timeout: 8000 }) } return agentOnce(action, payload) }
    await page.fill(q('textarea[aria-label="Prompt"]'), 'a harbour at sunset')
    await page.click(q('[data-testid="fim-generate"]'))
    await page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 })
    await page.click(q('[data-ws="edit"]'))
    await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM, { timeout: 8000 })
    if (await page.locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await page.click(q('[data-testid="fw-dock-tab-controls"]'))
    await page.click(q('[data-testid="fw-emode-generate"]'))
    await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-op"]')), IM, { timeout: 8000 })
    await page.click(q('[data-testid="fw-sel-all"]'))
    const fill = await agent('generate_edit', { operation: 'fill', prompt: 'a red boat' })
    await page.waitForFunction(() => window.__w25chips.some(t => /Hermes/.test(t)), null, { timeout: 8000 })
    const chipNow = await page.evaluate(s => (document.querySelector(s + '[data-testid="agent-note"]') || {}).textContent || null, IM)
    await PL.shot('w25-imgfix-hermes-chip-fill-1856-light')
    const refused = await agent('accept_outpaint', {})
    await page.waitForFunction(n => window.__w25chips.length > n, 1, { timeout: 8000 }).catch(() => {})
    // Cut and Script with their Hermes lines while the observer runs.
    for (const pg of ['timeline', 'script']) { await page.click(`[data-testid="frame-page-${pg}"]`); await page.waitForSelector(`[data-testid="frame-page-${pg}"].is-on`, { timeout: 8000 }) }
    const chips = await page.evaluate(() => window.__w25chips.slice())
    const bad = chips.filter(t => /\bstate\.|\bfollow\b|recorded OK|\b[a-z]+_[a-z_]+\b/.test(t))
    PL.step(Boolean(fill && fill.ok && chipNow === 'Hermes · Fill · a red boat' && chips.length >= 2 && bad.length === 0),
      `${at} 4: every Hermes chip/line names the action in artist words ("Hermes · Fill · a red boat"); none carries state paths, follow-up instructions or debug words ${JSON.stringify({ fill: fill && fill.ok, refused: refused && refused.reason_code, chipNow, chips, bad })}`)
  }

  // ---- item 5 (PRJ-005, the artist's window: seed 777 -> 42 by hand, Ctrl+Z -> 777, Script and back, click into the
  // panel, Ctrl+Shift+Z -> stayed 777). Reference: Photoshop / Resolve keep a document's undo stack across panels and
  // pages. Create's settings undo/redo survives leaving and re-entering the Image page.
  {
    const IM = '[data-slot="image"] ', q = s => IM + s
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    // A project with the test screenplay (the frame fixture), so Script has its editor as in the artist's window.
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE] })
    await page.evaluate(p => { const F = window.__fm; F.script[p.project_id] = { revision: 1, view: F.views.imported }; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 255 }) }, PROJECT)
    await page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
    const SEED = q('[data-testid="fw-seed"]')
    if (!(await page.locator(SEED).count())) await page.click(q('[data-testid="fim-sec-generation"] .fw-sec-h, [data-testid="fim-generation"] .fw-sec-h')).catch(() => {})
    await page.waitForSelector(SEED, { timeout: 8000 })
    const seedNow = () => page.inputValue(SEED)
    await page.fill(SEED, '777'); await page.locator(SEED).blur()
    await page.waitForFunction(s => document.querySelector(s).value === '777', SEED, { timeout: 4000 })
    // As the artist did: in the Seed field, select all, type 42, Ctrl+Z there.
    await page.click(SEED); await page.keyboard.press('Control+a'); await page.keyboard.type('42')
    await page.waitForFunction(s => document.querySelector(s).value === '42', SEED, { timeout: 4000 })
    const panelSpot = q('[data-testid="fim-generation"] .fw-prow .fw-lbl:text-is("Seed")')
    await page.keyboard.press('Control+z')
    await page.waitForFunction(s => document.querySelector(s).value === '777', SEED, { timeout: 4000 }).catch(() => {})
    const afterUndo = await seedNow()
    // Script and back, click into the panel, redo.
    await page.click('[data-testid="frame-page-script"]'); await page.waitForSelector('[data-testid="frame-page-script"].is-on', { timeout: 8000 })
    // On Script the artist's page has its editor: a click into the page there (the editor or its empty desk) and a key.
    await page.waitForFunction(() => Boolean(document.querySelector('[data-slot="script"] .cm-content')), null, { timeout: 12000 })
    const scriptSpot = 'cm-content'
    await page.click('[data-slot="script"] .cm-content'); await page.keyboard.press('End'); await page.keyboard.type(' x'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')
    await page.click('[data-testid="frame-page-image"]'); await page.waitForSelector('[data-testid="frame-page-image"].is-on', { timeout: 8000 })
    await page.waitForSelector(SEED, { timeout: 8000 })
    await page.click(SEED) // click into the panel: the Seed field, as in the artist's picture 44
    await page.keyboard.press('Control+Shift+z')
    await page.waitForFunction(s => document.querySelector(s).value === '42', SEED, { timeout: 4000 }).catch(() => {})
    const afterRedo = await seedNow()
    await page.keyboard.press('Control+z')
    await page.waitForFunction(s => document.querySelector(s).value === '777', SEED, { timeout: 4000 }).catch(() => {})
    const afterUndo2 = await seedNow()
    PL.step(afterUndo === '777' && afterRedo === '42' && afterUndo2 === '777',
      `${at} 5 PRJ-005 Image: seed 777 -> 42, Ctrl+Z -> 777, Script and back, Ctrl+Shift+Z -> 42 (the stack survives the page switch), Ctrl+Z -> 777 ${JSON.stringify({ afterUndo, afterRedo, afterUndo2, scriptSpot })}`)
  }

  // ---- item 5b (PRJ-005 neighbours, quick): Cut keeps its undo stack in its edit session (a ref of the mounted Cut
  // module) and Audio in a module atom ($audioUndo): both survive a page switch only if the module is not remounted.
  // One step each: the module's root node is the same node after Image -> Script -> back (no remount, so the stack stays).
  {
    for (const [pg, slot] of [['timeline', 'timeline'], ['music', 'shoot']]) {
      await page.click(`[data-testid="frame-page-${pg}"]`); await page.waitForSelector(`[data-testid="frame-page-${pg}"].is-on`, { timeout: 8000 })
      await page.waitForFunction(s => { const n = document.querySelector(`[data-slot="${s}"]`); return n && n.firstElementChild }, slot, { timeout: 8000 })
      await page.evaluate(s => { window.__w25node = document.querySelector(`[data-slot="${s}"]`).firstElementChild }, slot)
      await page.click('[data-testid="frame-page-script"]'); await page.waitForSelector('[data-testid="frame-page-script"].is-on', { timeout: 8000 })
      await page.click(`[data-testid="frame-page-${pg}"]`); await page.waitForSelector(`[data-testid="frame-page-${pg}"].is-on`, { timeout: 8000 })
      const same = await page.evaluate(s => { const n = document.querySelector(`[data-slot="${s}"]`); return Boolean(n && window.__w25node && n.firstElementChild === window.__w25node && window.__w25node.isConnected) }, slot)
      PL.step(same, `${at} 5b PRJ-005 ${pg === 'timeline' ? 'Cut' : 'Audio'}: the page is not remounted by Script and back, so its undo/redo stack stays ${JSON.stringify({ same })}`)
    }
  }
}
