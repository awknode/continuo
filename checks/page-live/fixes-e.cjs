'use strict'
// Film Suite page-live section W34Fix (--only W34Fix): lane w34-fix. W34F_ITEMS picks items (default all).
// Item 1 (CUT-200, Install 138): Deliver's Writes line ("into <folder>") re-rendered every second and its folder name
// carried the live seconds, so the name ran like a clock while the artist read it. Wanted: the shown name holds still
// while it is looked at (minute precision, refreshed at most once a minute), for the project rule's name and for a typed
// name; the format stays the backend's <...>-YYYYMMDD-HHMMSS. Reference: Resolve's Deliver shows a fixed file name.
// Observed for 3.2 s on every animation frame; started away from a minute change so a legitimate minute step never lands
// inside the window. Conditions only, no fixed waits.
const path = require('path')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W34Fix'
  const ITEMS = (process.env.W34F_ITEMS || '1,2,3,4').split(',')

  if (ITEMS.includes('1')) {
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const PROJECT = { project_id: 'prj_' + '34'.repeat(16), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
    const FAKE = () => {
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const T = window.__w34
        if (!T) return base(url, opts)
        if (url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-11-09T10:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/revisions') return { revisions: [{ revision: 1, label: '', by: 'artist', updated_at: '2026-11-09T10:00:00Z' }] }
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], package_name: 'Sample-film_deliver_free_12_20261109-102954', package_stamp: '20261109-102954' }
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/media/feed/poster' || url === '/media/thumb') return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts)
      }
    }
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(s => { window.__w34 = { state: s } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3401 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    // Design change w39-face 1 (not a weakened check): open the list before timing its path.
    await page.waitForSelector(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]', { timeout: 8000 })
    await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    await page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="tl-deliver-into"]'); return i && i.title && !i.dataset.pending }, D, { timeout: 8000 })
    // Watch the Writes line for 3.2 s on every frame; begin at second 1..55 of a minute (a minute step is allowed).
    const watch = () => page.evaluate(s => new Promise(resolve => {
      const read = () => { const i = document.querySelector(s + '[data-testid="tl-deliver-into"]'); return i ? i.textContent + '|' + i.title : '' }
      const begin = () => {
        const t0 = performance.now(), seen = new Set([read()])
        const tick = () => { seen.add(read()); if (performance.now() - t0 < 3200) requestAnimationFrame(tick); else resolve([...seen]) }
        requestAnimationFrame(tick)
      }
      const wait = () => { const sec = new Date().getSeconds(); if (sec >= 1 && sec <= 55) begin(); else requestAnimationFrame(wait) }
      wait()
    }), D)
    const rule = await watch()
    PL.step(rule.length === 1 && /^into .*\/Sample-film_deliver_free_12_\d{8}-\d{6}\|/.test(rule[0]),
      `${at} 1a (CUT-200): the project rule's Writes name holds still for 3 s (${rule.length} distinct: ${JSON.stringify(rule.slice(0, 4))})`)
    await page.fill(D + '[data-testid="tl-deliver-name"]', 'Festival cut')
    await page.waitForFunction(s => /Festival-cut-film-/.test((document.querySelector(s + '[data-testid="tl-deliver-into"]') || {}).title || ''), D, { timeout: 4000 })
    const typed = await watch()
    // Zone guard (measured on c71e192f, backend pytest probe 09.11.): a typed name's folder is export_package's stamp,
    // time.gmtime() (UTC: 'Probe-cut-film-20261109-094729' at 10:47 local); the rule's name is naming.py's local time.
    // The preview predicts each one in the backend's own zone; minute precision, so the stamp's seconds read 00.
    const utc = await page.evaluate(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}` })
    const stamp = ((/-film-(\d{8}-\d{6})\|/.exec(typed[0] || '')) || [])[1] || ''
    PL.step(stamp.startsWith(utc), `${at} 1c (CUT-200): the typed name's stamp is in the backend's zone for that path (export_package, UTC) (${stamp}, UTC hour ${utc})`)
    PL.step(typed.length === 1 && /\/Festival-cut-film-\d{8}-\d{6}\|/.test(typed[0]),
      `${at} 1b (CUT-200): a typed name's Writes folder <name>-film-YYYYMMDD-HHMMSS holds still for 3 s (${typed.length} distinct: ${JSON.stringify(typed.slice(0, 4))})`)
    await PL.shot('w34-fix-cut200-writes-1600')
  }

  // Item 2 (AUD-155 rest, beat120-sample.wav, plan AUD-132: the detector's downbeats sit on EVERY beat from 14.26 s).
  // a) meter unknown (ambiguous, nothing set): no bar numbers, the lane says beats only, Hermes reads no bars.
  // b) the song's interpretation sets the meter (4/4, the artist's Tempo & meter) and the resolved map carries its bars
  //    (resolver: every 4th beat): the Bars lane numbers THOSE bars (2 s apart at 120), never the detector's downbeats
  //    (one 'bar' per 0.5 s beat). Reference: Logic / Ableton number bars from the time signature only.
  if (ITEMS.includes('2')) {
    const SH = '[data-slot="shoot"] '
    const PROJECT = { project_id: 'prj_' + '35'.repeat(16), name: 'Sample film 2', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
    const run = async meterSet => {
      const FAKE = `(${(set => {
        const base = window.fakeRest
        const beats = Array.from({ length: 59 }, (_, i) => i * 0.5 + 0.26)
        const downs = beats.filter(t => t >= 14.26)
        const meter = set ? { status: 'fixed', beats_per_bar: 4, numerator: 4, denominator: 4 } : { status: 'ambiguous', beats_per_bar: null }
        const starts = set ? beats.filter((t, i) => i % 4 === 0) : []
        const bars = starts.map((t, i) => ({ bar_id: 'bar.' + String(i + 1).padStart(6, '0'), number: i + 1, start_seconds: t, end_seconds: starts[i + 1] || 29.76 }))
        const map = { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), interpretation: set ? { scope: { kind: 'project' }, revision: 3 } : { scope: { kind: 'default' }, revision: 0 }, tempo: { grid_source: 'detected_beats', bpm: 120 },
          beats: beats.map(t => ({ time_seconds: t })), downbeats: downs.map(t => ({ time_seconds: t })), bars, meter }
        const interp = { tempo: { mode: 'inherit', selected_candidate_id: null, bpm: null, beat_unit: 'quarter', grid_source: 'inherit', confirmed_by_artist: false },
          meter: { mode: 'fixed', numerator: 4, denominator: 4, regions: [], confirmed_by_artist: true }, downbeat: { mode: 'inherit', anchor_seconds: null, confirmed_by_artist: false }, sections: [], lyrics: null }
        window.fakeRest = async (url, opts = {}) => {
          const b = opts.body || {}
          if (/^\/music\/(interp|map)/.test(url)) (window.__w34calls = window.__w34calls || []).push(url)
          if (url === '/music/analyze' && String(b.path || '').includes('long-song')) {
            const a = await base(url, opts)
            return a && !a.error ? { ...a, beats, downbeats: downs, meter: { status: 'ambiguous', candidates: [{ value: 4 }] }, tempo_global: { bpm: 120, confidence: 0.4, status: 'fixed' } } : a
          }
          if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
          if (url === '/music/evidence/read') return { ok: true, evidence: { schema: 'studio.music-evidence/1', families: { tempo: { candidates: [{ candidate_id: 'cand1', bpm: 120, source: 'beat tracker', relation: 'none', confidence: 0.4 }] }, meter: { status: 'ambiguous', candidates: [] }, downbeats: { status: 'available', events: downs.map(t => ({ time_seconds: t })) } } } }
          if (url === '/music/interpretation/read') return set ? { ok: true, exists: true, revision: 3, interpretation: interp } : { ok: true, exists: false }
          if (url === '/music/map/resolve') return { ok: true, map }
          if (url === '/music/map/preview') return { ok: true, preview: { ...map, schema: 'studio.music-map-preview/1', track_sha256: b.track_sha256, evidence_id: b.evidence_id } }
          return base(url, opts)
        }
      }).toString()})(${meterSet})`
      PL.frame = null
      await page.setViewportSize({ width: 1600, height: 1000 })
      await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
      await PL.install('full', { before: [FAKE] })
      await page.evaluate(() => { window.__fake.unanalysed = false; window.__fake.analyseMs = 100 })
      await page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
        window.__pickList = ['D:/harbour']; window.hermesDesktop.selectPaths = async () => ['D:/harbour']
        window.__changeShootContext('open-project')
      }, PROJECT)
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForSelector('[data-testid="project-start"]', { timeout: 250 }).catch(() => {}); await page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click()
      await page.waitForSelector('[data-seg="music"]', { timeout: 6000 })
      await page.click('[data-seg="music"]')
      await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 8000 })
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
      await require('./audio-edit-open-song.cjs')(page, SH)
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 15000 })
      await page.waitForSelector(SH + '[data-testid="fmu-timing-state"]', { timeout: 15000 })
      await page.waitForFunction(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return Boolean(st && st.music && st.music.timing) }, null, { timeout: 8000 })
      // b: the Bars lane shows once bars are known.
      if (meterSet) await page.waitForSelector(SH + '[data-testid="aud-bar-n"]', { timeout: 8000 }).catch(() => {})
      if (meterSet) await page.waitForFunction(() => { const M = window.__fake.music; const st = M.states[M.states.length - 1]; return st && st.music && st.music.timing && st.music.timing.beats_per_bar !== null }, null, { timeout: 4000 }).catch(() => {})
      return page.evaluate(s => { const M = window.__fake.music; const st = M.states[M.states.length - 1]
        const ns = [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')]
        return { nums: ns.map(e => Number(e.textContent)), ts: ns.map(e => Number(e.dataset.t)), nobars: (document.querySelector(s + '[data-testid="mpro-nobars"]') || {}).textContent || '', hermes: st.music.timing, calls: (window.__w34calls || []).slice(0, 20) } }, SH)
    }
    const amb = await run(false)
    PL.step(amb.nums.length === 0 && /Beats only/.test(amb.nobars) && (amb.hermes.bars === null || amb.hermes.bars === undefined),
      `${at} 2a (AUD-155): meter unknown: no bar numbers on beats (${amb.nums.length}), the lane says "${amb.nobars}", Hermes bars ${JSON.stringify(amb.hermes.bars)}`)
    const fix = await run(true)
    const gaps = fix.ts.slice(1).map((t, i) => t - fix.ts[i])
    PL.step(fix.nums.length >= 4 && Math.max(...fix.nums) <= 15 && gaps.every(g => g > 1.9) && !fix.nobars && fix.hermes.beats_per_bar === 4,
      `${at} 2b (AUD-155): the interpretation's 4/4: the Bars lane numbers the resolved bars (${fix.nums.length} shown, max ${Math.max(0, ...fix.nums)}, gaps ${JSON.stringify(gaps.slice(0, 6).map(g => Math.round(g * 100) / 100))} s, at most 15 in 30 s), never one per 0.5 s beat; Hermes beats_per_bar ${fix.hermes.beats_per_bar}, bars ${fix.hermes.bars}; calls ${JSON.stringify(fix.calls)}`)
    await PL.shot('w34-fix-aud155-meter-set-1600')
  }

  // Item 4 (VID-037 follow-up): a request refused before sending needs the artist's action; in a 64-row Jobs popover it
  // sorted last (JOB_STATE_ORDER refused 5), below 60 done renders. Wanted: refused with/above failed at the top, then
  // running, waiting, done. Reference: Resolve's render queue / Media Encoder put what needs attention first.
  if (ITEMS.includes('4')) {
    const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
    const PROJECT = { project_id: 'prj_' + '37'.repeat(16), name: 'Harbour Demo', revision: 1 }
    const n = Date.now() / 1000, hex = k => k.toString(16).padStart(32, '0')
    const JOBS = []
    for (let i = 0; i < 60; i++) JOBS.push({ module: 'export', job_id: 'export_' + hex(0xe00 + i), state: 'done', raw_state: 'done', label: 'Cut 1 · H.264', target_id: null, created_at: n - 100 - i * 60, started_at: n - 99 - i * 60, finished_at: n - 90 - i * 60, error: null, reason_code: null })
    JOBS.push({ module: 'image', job_id: 'imgjob_' + hex(0xa1), state: 'running', raw_state: 'running', label: 'Harbour at noon', target_id: 'krea2-turbo-t2i-create', created_at: n - 5, started_at: n - 4, finished_at: null, error: null, reason_code: null })
    JOBS.push({ module: 'image', job_id: 'imgjob_' + hex(0xa2), state: 'failed', raw_state: 'failed', label: 'Harbour at dawn', target_id: 'krea2-turbo-t2i-create', created_at: n - 8000, started_at: n - 7999, finished_at: n - 7990, error: 'missing', reason_code: 'missing_model' })
    JOBS.push({ module: 'shoot', job_id: 'refused_' + '1'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Gull over the pier', target_id: 'minimax-h3-t2v', created_at: n - 9000, started_at: null, finished_at: n - 9000, error: 'Media folders changed', reason_code: 'folders_changed' })
    JOBS.push({ module: 'image', job_id: 'refused_' + '2'.repeat(32), state: 'failed', raw_state: 'refused', label: 'Harbour at dusk', target_id: 'krea2-turbo-t2i-create', created_at: n - 9500, started_at: null, finished_at: n - 9500, error: 'This provider does not offer that model', reason_code: 'unknown_target' })
    const FAKE = `(() => { const base = window.fakeRest; const J = ${JSON.stringify(JOBS)}
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/jobs/list') { const out = await base(url, opts); return { ...out, jobs: J.map(j => ({ ...j, dismissed: false })), counts: { running: 1, waiting: 0, failed: 1 } } }
        return base(url, opts) } })()`
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, FAKE] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3404 }) }, PROJECT)
    const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
    await page.waitForSelector(`${TOGGLE}[data-failed]`, { timeout: 8000 })
    await page.click(TOGGLE)
    await page.waitForFunction(sel => document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`).length >= 64, POP, { timeout: 8000 })
    const rows = await page.evaluate(sel => [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].map(li => ({ id: li.dataset.jobId, state: li.dataset.state })), POP)
    const pos = id => rows.findIndex(r => r.id === id)
    const refused = rows.map((r, i) => r.state === 'refused' ? i : -1).filter(i => i >= 0)
    const failedAt = pos(JOBS[61].job_id), runningAt = pos(JOBS[60].job_id), firstDone = rows.findIndex(r => r.state === 'done')
    PL.step(rows.length === 64 && refused.length === 2 && Math.max(...refused) < runningAt && failedAt < runningAt && Math.max(...refused, failedAt) <= 2 && runningAt < firstDone,
      `${at} 4 (VID-037): in 64 rows the refused requests sort with the failure at the top (refused at ${JSON.stringify(refused)}, failed ${failedAt}, running ${runningAt}, first done ${firstDone})`)
    await page.keyboard.press('Escape')
  }

  // Item 3 (BCK-226 follow-up, backend ecad4599): POST /projects/state answers output_folder_reason when project.json names
  // an output folder this computer does not trust (outside the project and its approved folders, not chosen here). Project
  // settings and Deliver's Location show that reason in one short line and offer "Choose again…", which writes the pick
  // (PUT /projects/settings/output); without a reason no line shows.
  if (ITEMS.includes('3')) {
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
    const PROJECT = { project_id: 'prj_' + '36'.repeat(16), name: 'Night Drive', revision: 1 }
    const REASON = 'The output folder in Project settings is outside this project and its approved folders, and it was not chosen on this computer.'
    const FAKE = `(() => { const base = window.fakeRest; const W = window.__w34o = { puts: [], reason: ${JSON.stringify(REASON)}, out: 'E:/Foreign/Renders' }
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}, T = window.__tl
        if (url === '/projects/state' && (opts.method || 'POST') === 'POST') { const o = await base(url, opts).catch(() => ({}))
          return { ...(o || {}), revision: (o && o.revision) || 1, state: (o && o.state) || {}, output_folder: W.out, output_folder_default: false, project_folder: 'C:/Users/artist/Videos/Continuo/Night Drive', approved_roots: ['D:/footage'], ...(W.reason ? { output_folder_reason: W.reason } : {}) } }
        if (url === '/projects/settings/output') { W.puts.push(b); W.out = b.output_folder; W.reason = ''; return { ok: true, reason_code: null, message: null, output_folder: W.out, output_folder_default: false } }
        if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-11-09T10:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], package_name: 'Night-Drive_deliver_free_1_20261109-100000', package_stamp: '20261109-100000' }
        if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        if (T && (url === '/media/feed/poster' || url === '/media/thumb')) return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts) } })()`
    const read = sel => page.evaluate(s => { const w = document.querySelector(s); if (!w) return null; const r = w.querySelector('[data-testid$="-reason"]'), c = w.querySelector('[data-testid$="-choose"]'), wr = w.getBoundingClientRect(), rr = r.getBoundingClientRect()
      return { text: r.textContent, title: r.title, lines: Math.round(rr.height / parseFloat(getComputedStyle(r).lineHeight || '16')), oneLine: rr.height < 24, whole: r.scrollWidth <= r.clientWidth + 0.5, choose: c ? c.textContent : null, inside: rr.right <= wr.right + 0.5 && (c ? c.getBoundingClientRect().right <= wr.right + 0.5 : false) } }, sel)
    // a) Project settings
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, FAKE] })
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['D:/footage/renders'] })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3403 }), PROJECT)
    const CHIP = '[data-testid="frame-bar"] [data-testid="film-suite-project"]', SHEET = '[data-testid="project-settings"]'
    await page.waitForFunction(c => { const b = document.querySelector(c); return b && !b.disabled }, CHIP, { timeout: 8000 })
    await page.click(CHIP)
    await page.waitForSelector('[data-testid="project-menu"][data-ready="true"]', { timeout: 8000 }).catch(() => {})
    await page.click('[data-testid="project-menu"] [data-testid="project-menu-settings"]')
    await page.waitForSelector(`${SHEET}[data-ready="true"]`, { timeout: 8000 })
    await page.waitForSelector(`${SHEET} [data-testid="project-settings-output-refused"]`, { timeout: 3000 }).catch(() => {})
    const s0 = await read(`${SHEET} [data-testid="project-settings-output-refused"]`)
    PL.step(Boolean(s0) && s0.title === REASON && s0.oneLine && s0.whole && s0.inside && s0.choose === 'Choose again\u2026',
      `${at} 3a (BCK-226): Project settings shows a short unclipped line (the backend's output_folder_reason as its tooltip) with "Choose again…" ${JSON.stringify(s0)}`)
    await PL.shot('w34-fix-bck226-settings-1600')
    if (s0) await page.click(`${SHEET} [data-testid="project-settings-output-refused-choose"]`)
    await page.waitForFunction(() => window.__w34o.puts.length > 0, null, { timeout: 4000 }).catch(() => {})
    await page.waitForFunction(s => !document.querySelector(s + ' [data-testid="project-settings-output-refused"]'), SHEET, { timeout: 4000 }).catch(() => {})
    const put = await page.evaluate(() => window.__w34o.puts[0] || null), gone = await page.evaluate(s => !document.querySelector(s + ' [data-testid="project-settings-output-refused"]'), SHEET)
    PL.step(Boolean(put) && put.output_folder === 'D:/footage/renders' && put.project_ref && put.project_ref.project_id === PROJECT.project_id && gone,
      `${at} 3b (BCK-226): "Choose again…" writes the picked folder as the project's output folder and the reason goes (${JSON.stringify(put)}, gone ${gone})`)
    // c) Deliver's Location (nothing typed) shows the same reason; a typed Location shows none.
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(s => { window.__tl = { state: s } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3413 }), PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-deliver-folder"]'); return f && f.dataset.path }, D, { timeout: 8000 })
    await page.waitForSelector(D + '[data-testid="tl-deliver-folder-refused"]', { timeout: 3000 }).catch(() => {})
    const d0 = await read(D + '[data-testid="tl-deliver-folder-refused"]')
    PL.step(Boolean(d0) && d0.title === REASON && d0.oneLine && d0.whole && d0.inside && d0.choose === 'Choose again\u2026',
      `${at} 3c (BCK-226): Deliver's Location (the project's folder) shows the same short unclipped line with "Choose again…" ${JSON.stringify(d0)}`)
    await PL.shot('w34-fix-bck226-deliver-1600')
  }
}
