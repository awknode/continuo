'use strict'
// Film Suite page-live section W16Dlv (lane w16-dlv; run alone with --only W16Dlv). Deliver after Tafel 4c.
// 1. CUT-087 / CUT-005 (reference: DaVinci Resolve Deliver: render settings start with Filename and Location, the
//    format is one dropdown; Tafel 4c draws no tile row): no preset tile row at 1600 and 496; the Format select lists
//    all six targets; each of the 13 old Deliver functions is driven once and reaches its request or its state.
// 2. GEM-088 Deliver (Tafel 4c, D4.deliver in tafel4-kit/variants.js; the Image inspector's blocks): the settings pass
//    assertInspector at 1600 and 1024, light and dark; title row "Render settings" 36 px with the reset icon; sections
//    Check before render (value ready / n warnings) and Writes (n files · n folder); pinned footer: range meta line,
//    primary 36 px full width; the queue's title row 36 px; 0 unclassed buttons on Deliver.
// 3. CUT-070 (DESIGN.md Job row: Waiting, Running, Done, Failed, Cancelled; header counts each state separately): one
//    stopped render reads "Cancelled" in the queue header ("1 cancelled", never "1 failed"), its row and the Jobs popover;
//    no "Stopped" and no "nothing was kept" as the state.
// The backend is faked like timeline-deliver.cjs: /export answers a job (done at once, so identical settings never
// collapse into a running job), one seeded running job for progress and Stop, /export/cancel, /export/reveal,
// /export/check passes. No fixed waits: every step waits for a recorded request or a DOM state.
const path = require('path')
const { assertInspector, unclassedButtons } = require('../lib/design-grammar.cjs')
const { theme } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'W16Dlv'
  const TL = '[data-slot="timeline"] '
  const D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const RUN_ID = 'tlexp_' + '9'.repeat(32)
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w16
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-03T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url.startsWith('/projects/timeline/export')) T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export') {
        T.number += 1
        const j = { job_id: 'tlexp_' + String(T.number).padStart(32, 'a'), kind: body.kind, quality: body.quality, number: T.number, state: 'done', progress: 1, stage: 'done', elapsed_ms: 1000, label: 'Cut 1 · ' + body.kind + (body.kind === 'film' ? ' · ' + body.quality : ''), position: null,
          result: { folder: 'output/Cut-1-' + body.kind + '-20261103-120000', files: {}, media_files: 3, total_frames: 720, warnings: [] } }
        T.jobs.push(j)
        return { schema: 'studio.timeline-export-job/1', ...j }
      }
      if (T && url === '/projects/timeline/export/queue') {
        if (body.action === 'clear_finished') T.jobs = T.jobs.filter(j => j.state === 'running' || j.state === 'waiting')
        return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs, running: (T.jobs.find(j => j.state === 'running') || {}).job_id || null, waiting: 0 }
      }
      if (T && url === '/projects/timeline/export/cancel') { const j = T.jobs.find(x => x.job_id === body.job_id); if (!j) return { error: { code: 'job_unknown', message: 'Export job is unknown' } }; if (j.state === 'running' || j.state === 'waiting') { j.state = 'cancelled'; j.error = { code: 'cancelled', message: 'Export was cancelled' } } return { ...j } }
      if (T && url === '/projects/timeline/export/status') { const j = T.jobs.find(x => x.job_id === body.job_id); return j ? { ...j } : { error: { code: 'job_unknown', message: 'Export job is unknown' } } }
      if (T && url === '/projects/timeline/export/reveal') return { ok: true, job_id: body.job_id, shown: true }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async (w, h) => {
    PL.frame = w === 496 ? { w: 496, h } : null
    await page.setViewportSize(w === 496 ? { width: 496 + 960, height: h } : { width: w, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(([state, runId]) => {
      window.__w16 = { revision: 4, state, calls: [], number: 0, jobs: [{ job_id: runId, kind: 'film', quality: 'review', number: 9, state: 'running', progress: 0.4, stage: 'film', elapsed_ms: 4000, label: 'Cut 1 · film · review', position: null }] }
      window.__w16picks = []
      window.hermesDesktop.selectPaths = async o => { window.__w16picks.push(o); return ['C:/renders/harbour'] }
    }, [JSON.parse(JSON.stringify(SAMPLE_CUT.state)), RUN_ID])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1603 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  }
  const openDeliver = async () => {
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="ok"]', { timeout: 8000 })
  }
  const calls = url => page.evaluate(u => window.__w16.calls.filter(c => c.url === u).map(c => c.body), url)
  // The Format / Codec / Quality choice: a native select or the shared FwSelect (button + menu of options).
  const choose = async (testid, value) => {
    const tag = await page.evaluate(([s, t]) => { const e = document.querySelector(s + `[data-testid="${t}"]`); return e ? e.tagName : '' }, [D, testid])
    if (tag === 'SELECT') await page.selectOption(D + `[data-testid="${testid}"]`, value)
    else { await page.click(D + `[data-testid="${testid}"]`); await page.click(`[data-testid="${testid}-opt-${value}"]`) }
    await page.waitForFunction(([s, t, v]) => { const e = document.querySelector(s + `[data-testid="${t}"]`); return e && (e.value === v || e.dataset.value === v) }, [D, testid, value])
  }
  const options = testid => page.evaluate(([s, t]) => {
    const e = document.querySelector(s + `[data-testid="${t}"]`)
    if (!e) return null
    if (e.tagName === 'SELECT') return [...e.options].map(o => ({ id: o.value, label: o.textContent, group: o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '' }))
    return JSON.parse(e.dataset.options || 'null')
  }, [D, testid])
  const add = async () => {
    const n0 = (await calls('/projects/timeline/export')).length
    await page.click(D + '[data-testid="tl-deliver-go"]')
    await page.waitForFunction(n => window.__w16.calls.filter(c => c.url === '/projects/timeline/export').length > n, n0)
    return (await calls('/projects/timeline/export'))[n0]
  }

  // ---- Item 1 (CUT-087, CUT-005): no tile row, Format first ----
  const SIX = [['mp4', 'Movie'], ['mov', 'Movie'], ['fcpxml', 'Timeline'], ['fcp7', 'Timeline'], ['otio', 'Timeline'], ['edl', 'Timeline']]
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await boot(w, h)
    await openDeliver()
    if (w === 496) { await page.click(D + '[data-testid="tl-deliver-summary"]'); await page.waitForSelector(D + '[data-testid="tl-deliver-format"]') }
    const tiles = await page.evaluate(s => ({ row: Boolean(document.querySelector(s + '[data-testid="tl-deliver-presets"]')), tiles: document.querySelectorAll(s + '.tld-preset, [data-preset]').length, radio: document.querySelectorAll(s + '[role="radiogroup"]').length }), D)
    PL.step(!tiles.row && tiles.tiles === 0 && tiles.radio === 0, `${at} 1 ${w}: Deliver shows no preset tile row (Resolve Deliver: Format is a dropdown) ${JSON.stringify(tiles)}`)
    const opts = await options('tl-deliver-format')
    PL.step(opts && JSON.stringify(opts.map(o => [o.id, o.group])) === JSON.stringify(SIX), `${at} 1 ${w}: the Format select lists all six targets in two groups (Movie: MP4, MOV; Timeline: FCPXML, FCP 7, OTIO, EDL) ${JSON.stringify(opts)}`)
    if (w === 1600) {
      // Render settings start with Name and Location (Resolve), Format is the first row of the Video tab.
      const order = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-settings"] .fw-lbl, ' + s + '[data-testid="tl-deliver-settings"] .tld-lbl')].filter(e => e.getClientRects().length).map(e => e.textContent).slice(0, 3), D)
      PL.step(JSON.stringify(order) === '["Name","Location","Format"]', `${at} 1: Render settings begin Name · Location · Format ${JSON.stringify(order)}`)
      await PL.shot('w16-dlv-1-no-tiles-1600')
    }
  }

  // The CUT-005 checklist: the 13 old Deliver functions, each driven once (Image/Take save count on Image/Video).
  await boot(1600, 1000)
  await openDeliver()
  const REF = { project_id: PROJECT.project_id }
  const done = {}
  const kindOf = async (fmt, extra = null) => { await choose('tl-deliver-format', fmt); if (extra) await choose(extra[0], extra[1]); const b = await add(); return b ? { kind: b.kind, quality: b.quality, ref: JSON.stringify(b.project_ref) === JSON.stringify(REF) } : null }
  let b = await kindOf('mp4', ['tl-deliver-quality', 'review']); done.film = b && b.kind === 'film' && b.quality === 'review' && b.ref
  b = await kindOf('mp4', ['tl-deliver-quality', 'lossless']); done.lossless = b && b.kind === 'film' && b.quality === 'lossless'
  b = await kindOf('mov', ['tl-deliver-codec', 'prores_422hq']); done.master = b && b.kind === 'film' && b.quality === 'prores_422hq'
  for (const k of ['fcpxml', 'fcp7', 'edl', 'otio']) { b = await kindOf(k); done[k] = b && b.kind === k && b.quality === undefined }
  // Range: OUT at the playhead (O) makes IN – OUT choosable; the body then carries the range; Entire timeline drops it.
  await page.click(D + '[data-testid="tl-deliver-strip"]', { position: { x: 40, y: 10 } })
  await page.keyboard.press('o')
  await page.waitForSelector(D + '[data-testid="tl-deliver-range"]:not([disabled]):not([aria-disabled="true"]) option[value="marks"]:not([disabled])' /* w36-disabled 1 Deliver (merge-141): the select is reachable and In–Out enabled */, { state: 'attached', timeout: 4000 })
  await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks')
  b = await add(); const ranged = b && b.range && b.range.in_frame === 0 && b.range.out_frame > 0
  await page.selectOption(D + '[data-testid="tl-deliver-range"]', 'all')
  b = await add(); done.range = Boolean(ranged && b && !b.range)
  // Location: Browse picks a folder; the next request writes into it.
  await page.click(D + '[data-testid="tl-deliver-choose"]')
  await page.waitForFunction(s => ((document.querySelector(s + '[data-testid="tl-deliver-folder"]') || {}).textContent || '') === 'C:/renders/harbour', D)
  b = await add(); done.folder = Boolean(b && b.folder === 'C:/renders/harbour')
  // Progress: the running job shows its bar; Stop cancels it.
  const job = await page.evaluate(([s, id]) => { const rows = [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"][data-state="running"]')]; const r = rows[0]; return r ? { bar: Number((r.querySelector('[role="progressbar"]') || { getAttribute: () => -1 }).getAttribute('aria-valuenow')), stop: Boolean(r.querySelector('[data-testid="tl-deliver-cancel"]')) } : null }, [D, RUN_ID])
  done.progress = Boolean(job && job.bar === 40)
  await page.click(D + '[data-testid="tl-deliver-job"][data-state="running"] [data-testid="tl-deliver-cancel"]')
  await page.waitForSelector(D + '[data-testid="tl-deliver-job"][data-number="9"][data-state="cancelled"]')
  done.stop = (await calls('/projects/timeline/export/cancel')).some(c => c.job_id === RUN_ID)
  // Check before render: the check ran for this cut and shows its state.
  // (a finished export re-runs the check: wait for its answer)
  await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="ok"]')
  done.check = (await calls('/projects/timeline/export/check')).length > 0
  // Show in folder on a done job.
  await page.click(D + '[data-testid="tl-deliver-job"][data-state="done"] [data-testid="tl-deliver-reveal"]')
  await page.waitForFunction(() => window.__w16.calls.some(c => c.url === '/projects/timeline/export/reveal'))
  done.reveal = (await calls('/projects/timeline/export/reveal')).length === 1
  const LIST = ['film', 'lossless', 'master', 'fcpxml', 'fcp7', 'edl', 'otio', 'range', 'folder', 'progress', 'stop', 'check', 'reveal']
  PL.step(LIST.every(k => done[k] === true), `${at} 1: the CUT-005 checklist (13 old functions) is reachable on the new Deliver ${JSON.stringify(LIST.map(k => [k, done[k] === true]))}`)
  await PL.shot('w16-dlv-1-checklist-1600')

  // ---- Item 2 (GEM-088 Deliver part, Tafel 4c): the settings and the queue on the inspector blocks ----
  const SET = D + '[data-testid="tl-deliver-settings"]'
  for (const mode of ['dark', 'light']) for (const w of [1600, 1024]) {
    await boot(w, 1000)
    await theme(page, mode)
    await openDeliver()
    await assertInspector(PL, page, SET.trim(), `${at} 2 ${w} ${mode} Render settings`)
    const g = await page.evaluate(s => {
      const set = document.querySelector(s + '[data-testid="tl-deliver-settings"]'), q = document.querySelector(s + '[data-testid="tl-deliver-queue"]')
      const r = e => e ? e.getBoundingClientRect() : null
      const head = set.querySelector(':scope > .fw-dtabs'), reset = head && head.querySelector('[data-testid="tl-deliver-reset"]')
      const secs = [...set.querySelectorAll('.fw-sec')].map(x => { const v = x.querySelector('.fw-sec-val'); return { t: (x.querySelector('.fw-sec-t') || {}).textContent, v: v ? v.textContent : '', cut: v ? v.scrollWidth > v.clientWidth + 1 : true } })
      const foot = set.querySelector(':scope > .fw-insp-f'), go = foot && foot.querySelector('[data-testid="tl-deliver-go"]'), range = foot && foot.querySelector('[data-testid="tl-deliver-range-text"]')
      const fr = r(foot), gr = r(go), sr = r(set), cs = foot ? getComputedStyle(foot) : null
      const inner = fr ? fr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : 0
      const qh = q.querySelector(':scope > .fw-dtabs')
      // Every field of the settings ends on one right edge (Name, Location, Format, Codec).
      const rights = [...new Set(['[data-testid="tl-deliver-name"]', '.tld-field', '[data-testid="tl-deliver-format"]', '[data-testid="tl-deliver-codec"]'].map(x => set.querySelector(x)).filter(Boolean).map(e => Math.round(r(e).right)))]
      return {
        head: head ? { h: Math.round(r(head).height), title: (head.querySelector('.fw-ins-title') || {}).textContent, reset: Boolean(reset && reset.classList.contains('fw-btn-icon')) } : null,
        secs,
        foot: foot ? { pinned: Math.abs(fr.bottom - sr.bottom) <= 1, goH: Math.round(gr.height), full: Math.abs(gr.width - inner) <= 1, primary: go.classList.contains('fw-btn-primary'), range: range ? range.textContent : '', rangeAbove: range ? r(range).bottom <= gr.top + 0.5 : false, meta: range ? parseFloat(getComputedStyle(range).fontSize) : 0 } : null,
        rights,
        queue: qh ? { h: Math.round(r(qh).height), title: (qh.querySelector('.fw-ins-title, .tld-h') || {}).textContent } : null
      }
    }, D)
    PL.step(g.head && g.head.h === 36 && g.head.title === 'Render settings' && g.head.reset, `${at} 2 ${w} ${mode}: the title row is 36 px "Render settings" with the reset icon ${JSON.stringify(g.head)}`)
    PL.step(JSON.stringify(g.secs.map(x => x.t)) === '["Check before render","Writes"]' && /^(ready|\d+ warnings?)$/.test(g.secs[0].v || '') && /^\d+ files?( · \d+ folders?)?$/.test(g.secs[1].v || '') && g.secs.every(x => !x.cut), `${at} 2 ${w} ${mode}: sections Check before render (ready / n warnings) and Writes (n files · n folder) carry their value, never cut ${JSON.stringify(g.secs)}`)
    PL.step(g.foot && g.foot.pinned && g.foot.goH === 36 && g.foot.full && g.foot.primary && /^Entire timeline · /.test(g.foot.range) && g.foot.rangeAbove && g.foot.meta === 11, `${at} 2 ${w} ${mode}: pinned footer: range meta line (11 px) above the 36 px full-width primary ${JSON.stringify(g.foot)}`)
    PL.step(g.rights.length === 1, `${at} 2 ${w} ${mode}: Name, Location, Format and Codec end on one right edge ${JSON.stringify(g.rights)}`)
    PL.step(g.queue && g.queue.h === 36 && g.queue.title === 'Render queue', `${at} 2 ${w} ${mode}: the Render queue has a 36 px title row ${JSON.stringify(g.queue)}`)
    const unc = await unclassedButtons(page, D.trim())
    PL.step(Array.isArray(unc) && unc.length === 0, `${at} 2 ${w} ${mode}: no unclassed button on Deliver ${JSON.stringify(unc)}`)
    if (w === 1600) await PL.shot(`w16-dlv-2-settings-1600-${mode}`)
  }

  // ---- Item 3 (CUT-070): one word per job state ----
  for (const w of [1600, 496]) {
    await boot(w, w === 496 ? 790 : 1000)
    await openDeliver()
    // Stop the running render (the fake answers like export_jobs.cancel: state cancelled).
    await page.click(D + '[data-testid="tl-deliver-job"][data-state="running"] [data-testid="tl-deliver-cancel"]')
    await page.waitForSelector(D + '[data-testid="tl-deliver-job"][data-number="9"][data-state="cancelled"]')
    // One more finished job, so the header has two states to count apart.
    await page.click(D + '[data-testid="tl-deliver-go"]')
    await page.waitForSelector(D + '[data-testid="tl-deliver-job"][data-state="done"]')
    await page.waitForFunction(s => /done/.test((document.querySelector(s + '[data-testid="tl-deliver-queue-count"]') || {}).textContent || ''), D)
    const q = await page.evaluate(s => {
      const row = document.querySelector(s + '[data-testid="tl-deliver-job"][data-number="9"]')
      const vis = [...row.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim())
      const st = row.querySelector('[data-testid="tl-deliver-job-status"]'), dot = st && st.querySelector('.tldq-dot')
      return { header: (document.querySelector(s + '[data-testid="tl-deliver-queue-count"]') || {}).textContent || '', state: st ? st.textContent : '', dot: Boolean(dot && getComputedStyle(dot, '::before').content.includes('\u25CF')), texts: vis }
    }, D)
    // The Jobs popover (frame bar): the same job by the same word.
    await page.click('[data-testid="film-suite-jobs-toggle"]')
    await page.waitForSelector(`[data-testid="film-suite-jobs"] [data-testid="film-suite-job"][data-job-id="${RUN_ID}"]`)
    // This export's row (the frame fixture brings its own image jobs).
    const pop = await page.evaluate(id => [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')].filter(li => li.dataset.jobId === id).map(li => li.dataset.state + '=' + ((li.querySelector('.fsp-job-status') || {}).textContent || '')), RUN_ID)
    const all = [q.header, q.state, ...q.texts, ...pop].join(' | ')
    PL.step(q.header === '1 done · 1 cancelled' && q.state === 'Cancelled' && q.dot && pop.length === 1 && pop[0] === 'cancelled=Cancelled' && !/Stopped|stopped|failed|Failed|nothing was kept/.test(all),
      `${at} 3 ${w}: one stopped render is "Cancelled" in the queue header (each state counted apart), its row and the Jobs popover ${JSON.stringify({ header: q.header, state: q.state, texts: q.texts, pop })}`)
    if (w === 1600) await PL.shot('w16-dlv-3-cancelled-1600')
    await page.keyboard.press('Escape')
  }
}
