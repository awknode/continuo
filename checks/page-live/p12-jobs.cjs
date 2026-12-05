'use strict'
// Film Suite page-live section P12Jobs (lane p12-shl; run alone with --only P12Jobs).
// Item 2 (GEM-053 "reason badge + link", GEM-054 "line 2 = exactly one remedy from measured state",
// davinci-resolve-mcp CHANGELOG:119-131): three failures with three finite codes -> three rows, each naming its reason
// (never "Error", never "It did not finish."), each with a different remedy that does the thing; raw backend text only
// inside Details (data-diagnostic). The fake answers /jobs/list like routes/generation/jobs_1.py after this lane
// (reason_code per failed row) and PUT /projects/settings/output like routes/projects/settings_1.py (folder_not_approved
// for Hermes; the hand writes). Conditions only (DOM attributes, recorded requests), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

function P12_FAKE() {
  const base = window.fakeRest
  const D = window.__p12j = { extra: [], only: false, outputPuts: [], picked: null }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      const rows = [...D.extra, ...(out.jobs || []).filter(j => !D.only)].map(j => ({ reason_code: null, ...j, dismissed: false }))
      const counts = { running: rows.filter(j => j.state === 'running').length, waiting: rows.filter(j => j.state === 'queued').length, failed: rows.filter(j => j.state === 'failed').length }
      return { ...out, jobs: rows, counts }
    }
    if (url === '/projects/settings/output') {
      D.outputPuts.push(JSON.parse(JSON.stringify(body)))
      if (!body.project_ref || typeof body.output_folder !== 'string') return { ok: false, reason_code: 'invalid_request', message: 'Name the output folder.' }
      return { ok: true, reason_code: null, output_folder: body.output_folder, output_folder_default: false }
    }
    if (url === '/projects/state' && (opts.method || 'GET') === 'POST') {
      const out = await base(url, opts).catch(() => ({}))
      return { ...(out || {}), revision: 1, state: (out && out.state) || {}, output_folder: 'D:\\Harbour\\output', output_folder_default: true, project_folder: 'D:\\Harbour',
        approved_roots: ['D:\\Harbour\\sound'], name_template: '{project}_{page}_{scene}_{take}_{date}', name_template_default: true, name_tokens: {}, name_example: 'x.png' }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P12Jobs'
  const PROJECT = { project_id: 'prj_' + 'c'.repeat(32), name: 'Harbour Demo', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const n = Date.now() / 1000
  // Three refusals the bench makes without an engine run (lane task: removed approved folder, invalid output folder,
  // unknown provider/target pair), with the raw text the backend would have had (path, stack) only as diagnostics.
  const FAILED = [
    { module: 'shoot', job_id: 'refused_' + '1'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Gull over the pier', target_id: 'minimax-h3-t2v',
      created_at: n - 30, started_at: null, finished_at: n - 30, error: 'Media folders changed', reason_code: 'folders_changed' },
    { module: 'shoot', job_id: 'refused_' + '2'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Night bus pan', target_id: 'minimax-h3-t2v',
      created_at: n - 20, started_at: null, finished_at: n - 20, error: 'No output folder', reason_code: 'output_folder_missing' },
    { module: 'image', job_id: 'imgjob_' + '3'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Harbour at dawn', target_id: 'krea2-turbo-t2i-create',
      created_at: n - 10, started_at: n - 9, finished_at: n - 8, error: 'Traceback (most recent call last):\n  File "C:\\ComfyUI\\nodes.py", line 12\nFileNotFoundError: C:\\models\\krea2.safetensors not found', reason_code: 'missing_model' }
  ]
  const rows = () => page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => {
    const remedy = li.querySelector('[data-testid="film-suite-job-remedy"]')
    // Visible text outside Details (the diagnostic area), as read.
    const words = []; const tw = document.createTreeWalker(li, NodeFilter.SHOW_TEXT)
    while (tw.nextNode()) { const t = tw.currentNode; if (t.parentElement.closest('[data-diagnostic]')) continue; const s = t.textContent.trim(); if (s) words.push(s) }
    const rb = remedy && remedy.getBoundingClientRect(), cs = remedy && getComputedStyle(remedy)
    return { id: li.dataset.jobId, state: li.dataset.state, reason: li.dataset.reason || null, status: (li.querySelector('.fsp-job-status') || {}).textContent || '', visible: words.join(' '),
      remedy: remedy ? { kind: remedy.dataset.remedy, label: remedy.textContent, title: remedy.title, h: Math.round(rb.height), border: cs.borderTopColor, bg: cs.backgroundColor, fs: parseFloat(cs.fontSize) } : null,
      raw: (li.querySelector('[data-diagnostic] [data-testid="film-suite-job-details-raw"]') || {}).textContent || '' }
  }), POP)
  const boot = async (size, mode) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, P12_FAKE] })
    await page.evaluate(([p, extra]) => { window.__p12j.extra.push(...extra); window.__p12j.only = true; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 121 }) }, [PROJECT, FAILED])
    // Changed by w24-rest (maintainer review): the two refused submits (raw_state refused) are Refused, never counted failed.
    await page.waitForSelector(`${TOGGLE}[data-failed="1"]`, { timeout: 8000 })
    await theme(page, mode)
    // At 496 the toggle's centre is the failed glyph: the click that opens Jobs must not close it again.
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${FAILED[2].job_id}"]`, { state: "attached", timeout: 8000 })
  }

  for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
    for (const mode of ['light', 'dark']) {
      const W = `${size.tag} ${mode}`
      await boot(size, mode)
      const R = (await rows()).filter(r => FAILED.some(f => f.job_id === r.id))
      PL.step(R.length === 3 && R.every(r => r.state === (FAILED.find(f => f.job_id === r.id).raw_state === 'refused' ? 'refused' : 'failed')) /* Changed by w24-rest: refused rows are refused */, `${at} ${W}: three failures = three rows ${JSON.stringify(R.map(r => r.id))}`)
      const want = { folders_changed: ['Refused · Media folders changed.', 'folders', 'Open project folders'], output_folder_missing: ['Refused · No output folder.', 'output', 'Choose output folder'], // Changed by w24-rest: refused rows read Refused
        missing_model: ['Failed · A model file is missing.', 'model', 'Show model'] }
      PL.step(R.every(r => r.reason && want[r.reason] && r.status === want[r.reason][0]) && new Set(R.map(r => r.status)).size === 3,
        `${at} ${W}: each row names its reason from its code (never "Error" / "It did not finish.") ${JSON.stringify(R.map(r => [r.reason, r.status]))}`)
      PL.step(R.every(r => r.remedy && r.remedy.kind === want[r.reason][1] && r.remedy.label === want[r.reason][2]) && new Set(R.map(r => r.remedy && r.remedy.kind)).size === 3,
        `${at} ${W}: line 2 is exactly one remedy per row, three different remedies ${JSON.stringify(R.map(r => r.remedy))}`)
      PL.step(R.every(r => !/Traceback|\.py|safetensors|[A-Za-z]:\\|\bError\b|invalid_request/.test(r.visible)) && R.find(r => r.reason === 'missing_model').raw.includes('Traceback'),
        `${at} ${W}: no raw path / stack text outside Details; the raw text sits in the diagnostic area ${JSON.stringify(R.map(r => r.visible))}`)
      PL.step(R.every(r => r.remedy && r.remedy.h >= 24 && r.remedy.border === 'rgba(0, 0, 0, 0)' && (r.remedy.bg === 'rgba(0, 0, 0, 0)' || r.remedy.bg === 'transparent') && [11, 12, 14].includes(Math.round(r.remedy.fs))),
        `${at} ${W}: a remedy is a frameless action (transparent border and fill), >= 24 px, 11/12/14 px text ${JSON.stringify(R.map(r => r.remedy))}`)
      await PL.shot(`p12-jobs-remedies-${size.tag}-${mode}`)
      await page.keyboard.press('Escape')
    }
  }

  // Each remedy does the thing (1600 light): folders -> Project settings; output -> picker + PUT output folder + settings;
  // model -> the page that sent it (Image).
  await boot({ tag: '1600', w: 1600, h: 1000, frame: null }, 'light')
  const SHEET = '[data-testid="project-settings"]'
  await page.click(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${FAILED[0].job_id}"]`)
  await page.waitForSelector(SHEET, { timeout: 8000 })
  PL.step(await page.locator(POP).count() === 0 && await page.locator(`${SHEET} [data-testid="project-settings-roots"]`).count() === 1, `${at}: "Open project folders" opens Project settings with the approved folders`)
  await PL.shot('p12-jobs-remedy-folders')
  await page.keyboard.press('Escape')
  await page.waitForSelector(SHEET, { state: 'detached', timeout: 8000 })
  await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['D:\\Harbour\\renders'] })  // the host's folder picker answers
  await page.click(TOGGLE)
  await page.click(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${FAILED[1].job_id}"]`)
  await page.waitForSelector(SHEET, { timeout: 8000 })
  const puts = await page.evaluate(() => window.__p12j.outputPuts.slice())
  PL.step(puts.length === 1 && puts[0].output_folder === 'D:\\Harbour\\renders' && puts[0].project_ref && puts[0].project_ref.project_id === PROJECT.project_id,
    `${at}: "Choose output folder" picks a folder, writes it as the project's output folder and shows Project settings ${JSON.stringify(puts)}`)
  await PL.shot('p12-jobs-remedy-output')
  await page.keyboard.press('Escape')
  await page.waitForSelector(SHEET, { state: 'detached', timeout: 8000 })
  await page.click(TOGGLE)
  await page.click(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${FAILED[2].job_id}"]`)
  await page.waitForSelector('[data-testid="frame-page-image"][aria-selected="true"]', { timeout: 8000 })
  PL.step(await page.locator(POP).count() === 0, `${at}: "Show model" closes Jobs and opens the page that sent the job (Image, from Script)`)
  await PL.shot('p12-jobs-remedy-model')

  // ---- item 3 (GEM-058, R3 "one state vocabulary"): each state renders the same word and glyph in Jobs and in Media;
  // no "queued", "generating", "In progress", "Stopped" anywhere in either surface.
  const ACTIVE = [
    { module: 'image', job_id: 'imgjob_' + '4'.repeat(32), state: 'queued', raw_state: 'queued', label: 'Pier wide waiting', created_at: n - 5, started_at: null, finished_at: null, error: null },
    { module: 'image', job_id: 'imgjob_' + '5'.repeat(32), state: 'running', raw_state: 'running', label: 'Gull close running', created_at: n - 4, started_at: n - 3, finished_at: null, error: null }
  ]
  await boot({ tag: '1600', w: 1600, h: 1000, frame: null }, 'light')
  // Changed by w25-cutfix (orchestrator decision): a refused request makes no Media tile, so the folders remedy on a Media
  // tile is proven on a job that ran and failed for the same reason (raw_state failed, folders_changed).
  const RAN = { module: 'shoot', job_id: 'studio:' + '6'.repeat(32), state: 'failed', raw_state: 'failed', label: 'Gull over the pier', target_id: 'minimax-h3-t2v',
    created_at: n - 6, started_at: n - 6, finished_at: n - 5, error: 'Media folders changed', reason_code: 'folders_changed' }
  await page.evaluate(extra => { window.__p12j.extra.push(...extra) }, [...ACTIVE, RAN])
  await page.keyboard.press('Escape')
  await page.click(TOGGLE)
  await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${ACTIVE[1].job_id}"]`, { state: 'attached', timeout: 8000 })
  const FORBIDDEN = /\b(queued|generating|in progress|stopped)\b/i
  const jobsSide = await page.evaluate(sel => { const p = document.querySelector(sel)
    return { text: p.innerText, rows: [...p.querySelectorAll('[data-testid="film-suite-job"]')].map(li => ({ id: li.dataset.jobId, state: li.dataset.state, word: li.dataset.word, glyph: li.dataset.vocabGlyph,
      status: (li.querySelector('.fsp-job-status') || {}).textContent || '' })) } }, POP)
  await page.keyboard.press('Escape')
  await page.click('[data-testid="film-suite-media-tab"]')
  await page.waitForSelector(`[data-testid="media-job-tile"][data-job-id="${ACTIVE[1].job_id}"]`, { state: 'attached', timeout: 8000 })
  const mediaSide = await page.evaluate(() => { const tiles = [...document.querySelectorAll('[data-testid="media-job-tile"]')]
    return { text: tiles.map(t => t.innerText).join(' | '), tiles: tiles.map(t => ({ id: t.dataset.jobId, state: t.dataset.state, word: t.dataset.word, glyph: t.dataset.vocabGlyph,
      status: (t.querySelector('[data-testid="media-job-status"]') || {}).textContent || '' })) } })
  const pairs = mediaSide.tiles.map(t => [t, jobsSide.rows.find(r => r.id === t.id)]).filter(([, r]) => r)
  PL.step(pairs.length === 4 && new Set(pairs.map(([t]) => t.state)).size === 3 /* Changed by w25-cutfix: refused requests have no Media tile (was 5 / 4 with them) */ && !mediaSide.tiles.some(t => /^refused_/.test(t.id) || t.state === 'refused') && pairs.every(([t, r]) => t.word && t.word === r.word && t.glyph === r.glyph && t.status.startsWith(t.word) && r.status.startsWith(r.word)),
    `${at}: queued, running and failed render the same word and glyph in Jobs and in Media ${JSON.stringify(pairs)}`)
  PL.step(['Waiting', 'Running', 'Failed'].every(w => pairs.some(([t]) => t.word === w)), `${at}: the words are Waiting / Running / Failed ${JSON.stringify(pairs.map(([t]) => t.word))}`)
  PL.step(!FORBIDDEN.test(jobsSide.text) && !FORBIDDEN.test(mediaSide.text), `${at}: no "queued", "generating", "In progress", "Stopped" in Jobs or Media ${JSON.stringify({ jobs: jobsSide.text.match(FORBIDDEN), media: mediaSide.text.match(FORBIDDEN) })}`)
  await PL.shot('p12-jobs-vocabulary-media')

  // ---- lane p12-shlb (GEM-054, owner answer 5): a failed Media job tile offers the same one remedy as its Jobs row
  // (shared/jobs/job-state.js failureRemedy: same kind, label and tooltip); clicking it does the same thing (folders ->
  // Project settings with the approved folders).
  const tileRemedies = await page.evaluate(ids => ids.map(id => { const t = document.querySelector(`[data-testid="media-job-tile"][data-job-id="${id}"]`)
    const b = t && t.querySelector('[data-testid="media-job-remedy"]'); const r = b && b.getBoundingClientRect()
    return { id, n: t ? t.querySelectorAll('[data-testid="media-job-remedy"]').length : -1, kind: b && b.dataset.remedy, label: b && b.textContent, title: b && b.title, h: r ? Math.round(r.height) : 0 } }), [RAN.job_id, FAILED[2].job_id]) // Changed by w25-cutfix: refused requests (FAILED[0], [1]) have no Media tile
  const tileWant = [['folders', 'Open project folders'], ['model', 'Show model']]
  const noRefusedTile = await page.evaluate(ids => ids.every(id => !document.querySelector(`[data-testid="media-job-tile"][data-job-id="${id}"]`)), [FAILED[0].job_id, FAILED[1].job_id])
  PL.step(noRefusedTile && tileRemedies.every((r, i) => r.n === 1 && r.kind === tileWant[i][0] && r.label === tileWant[i][1] && r.title && r.h >= 24),
    `${at}: each failed Media tile shows exactly one remedy, the same kind / label as its Jobs row, with a tooltip, >= 24 px ${JSON.stringify(tileRemedies)}`)
  await page.click(`[data-testid="media-job-tile"][data-job-id="${RAN.job_id}"] [data-testid="media-job-remedy"]`) // Changed by w25-cutfix (was FAILED[0], refused: no tile)
  await page.waitForSelector(`${SHEET}[data-ready="true"]`, { timeout: 8000 })
  const tileRoots = await page.evaluate(s => [...document.querySelectorAll(`${s} [data-testid="project-settings-roots"] [role="listitem"]`)].map(e => e.textContent), SHEET)
  PL.step(tileRoots.length === 1 && /sound/.test(tileRoots[0]), `${at}: the Media tile's "Open project folders" opens Project settings listing the approved folders ${JSON.stringify(tileRoots)}`)
  await PL.shot('p12-jobs-media-remedy-folders')
  await page.keyboard.press('Escape')
  await page.waitForSelector(SHEET, { state: 'detached', timeout: 8000 })

  // ---- lane p12-shlb (brief 4a.6): width sweep 496-1920 in 40 px steps + the split tile (840): the Jobs popover with
  // the three failures sits inside the window, no page scroll, no clipped label, rows and remedies never overlap.
  const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
  await boot({ tag: '1600', w: 1600, h: 1000, frame: null }, 'dark')
  const bad = []
  for (const w of widths) {
    await setSize(PL, { w, h: 1000, frame: null })
    await page.waitForFunction(w => innerWidth === w, w, { timeout: 8000 })
    if (await page.locator(POP).count() === 0) await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${FAILED[2].job_id}"]`, { timeout: 8000 })
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))))
    const m = await page.evaluate(sel => { const p = document.querySelector(sel), pr = p.getBoundingClientRect()
      const boxes = [...p.querySelectorAll('[data-testid="film-suite-job"], [data-testid="film-suite-job-remedy"], [data-testid="film-suite-job-dismiss"]')].map(e => ({ t: e.dataset.testid, id: e.dataset.jobId || '', r: e.getBoundingClientRect() }))
      const over = []; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]
        if (a.t === b.t && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) over.push(a.id + '/' + b.id) }
      const clipped = [...p.querySelectorAll('button, .fsp-job-status')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => e.textContent.slice(0, 24))
      const outside = [...p.querySelectorAll('[data-testid="film-suite-job-remedy"]')].filter(e => { const r = e.getBoundingClientRect(); return r.left < pr.left - 0.5 || r.right > pr.right + 0.5 }).length
      return { inView: pr.left >= 0 && pr.right <= innerWidth && pr.top >= 0 && pr.bottom <= innerHeight, scrollX: document.documentElement.scrollWidth > innerWidth, over, clipped, outside } }, POP)
    if (!m.inView || m.scrollX || m.over.length || m.clipped.length || m.outside) bad.push({ w, ...m })
  }
  PL.step(bad.length === 0, `${at}: width sweep ${widths.length} widths (496-1920 step 40 + 840): Jobs popover with three failures in view, no page scroll, no clipped label, no overlap ${JSON.stringify(bad.slice(0, 4))}`)
  await PL.shot('p12-jobs-sweep-last-840')
}
