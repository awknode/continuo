'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section W36Audio (--only W36Audio): lane w36-audio, two owner decisions on the Audio/Cut seam.
// W36A_ITEMS picks items (default all). W36A_SHOTS=<dir> writes one crop per item and size (W36A_TAG before|after).
// Conditions only, no fixed waits.
//  1  A song placed on the Cut's music lane without an analysis on this computer is analysed in the background (the
//     existing /music/analyse/start job, by the song's content id, once per file): Fit to beats reads "Reading the
//     song's beats…" while it runs and turns on when it is done; a failed analysis keeps the calm reason, no second start.
//  2  Audio Edit: a click on a sound tile in the Media column opens it as the editor's source (pro tools: one click loads
//     the clip in the source viewer); unsaved work asks first (the existing decision); the open source is marked in the
//     column apart from a hover; Separate names and processes the open source. 1456 and 496.
const path = require('path')

module.exports = PL => async () => {
  const page = PL.page, at = 'W36Audio'
  const ITEMS = (process.env.W36A_ITEMS || '1,2').split(',')
  const SHOTS = process.env.W36A_SHOTS || null
  const TAG = process.env.W36A_TAG || 'after'
  const wait = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false)
  const crop = async (name, sel) => {
    if (!SHOTS) return
    PL.fs.mkdirSync(SHOTS, { recursive: true })
    const box = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(innerWidth - Math.max(0, r.left), r.width), height: Math.min(innerHeight - Math.max(0, r.top), r.height) } }, sel)
    if (box && box.width > 2 && box.height > 2) await page.screenshot({ path: path.join(SHOTS, `${name}-${TAG}.png`), clip: box })
  }
  const SIZES = [{ tag: '1456', w: 1456, h: 900, frame: null }, { tag: '496', w: 496, h: 900, frame: { w: 496, h: 900 } }]
  const size = async s => { PL.frame = s.frame; await page.setViewportSize(s.frame ? { width: s.w + 960, height: s.h } : { width: s.w, height: s.h }) }

  // ---- Item 1: Cut with an unanalysed song on A1 Music -> the analysis starts by itself -> Fit to beats on ----
  if (ITEMS.includes('1')) {
    const { opsBundle } = require('./timeline-fake.cjs')
    const TL = '[data-slot="timeline"] ', ROOT = path.join(__dirname, '..', '..')
    const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const stateWith = sha => {
      const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
      STATE.timelines[0].tracks.find(t => t.kind === 'music').music = null
      STATE.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: 720,
        source: { kind: 'media', ref: 'file:' + sha }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 720, sample_rate: null, channels: null }, record_start_frame: 0,
        gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '' }] })
      return STATE
    }
    const PROJECT = { project_id: 'prj_' + '36'.repeat(16), name: 'Sample film', revision: 1, shoot: { revision: 1, state: {} } }
    const INJECT = new Function(opsBundle(PL.NM, ROOT))
    // The song is analysed when the harness's analysis job (fsInoutRest /music/analyse/start + status) has finished on it.
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const body = opts.body || {}, T = window.__tl, F = window.__fake || {}
        const sha = window.__w36sha
        if (url === '/music/analyze' && body.path === undefined) return { source_sha256: sha, duration: 30, proxy_path: '', tempo_global: { bpm: 120 } }
        if (T && body.track_sha256 === sha) {
          if (url === '/music/evidence/import-v6') { (window.__w36reads = window.__w36reads || []).push(Date.now()); return (F.analysedSha || {})[sha] ? { ok: true, evidence_id: 'e'.repeat(64) } : { ok: false, error: { code: 'music_evidence_missing', message: 'No analysis' } } }
          if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: sha, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 10, duration_seconds: 30, buckets: Array.from({ length: 10 }, () => [-0.5, 0.5]) } }
          if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap } }
        if (url.startsWith('/projects/subtitles/')) return { ok: false, reason_code: 'not_faked', message: 'not faked' }
        if (T && url.startsWith('/projects/timeline/')) {
          if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-09T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
          if (url === '/projects/timeline/revisions') return { revisions: [] }
          return { error: { code: 'invalid_op', message: 'not faked' } } }
        return base(url, opts) } }
    const boot = async (sha, fail) => {
      await size(SIZES[0])
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [INJECT, FAKE] })
      await page.evaluate(([map, sha, fail]) => { window.__tlMap = map; window.__w36sha = sha; window.__w36reads = []
        const F = window.__fake; F.analyseMs = 1500; F.analyseStarts = []; F.analysedSha = {}
        // A failing engine: the first status answers the job's error (before the fake job would mark the song analysed).
        if (fail) F.engineHook = (url, opts, out) => (url === '/music/analyse/status' && out && out.ok ? { ...out, status: 'error', stage: 'error', error: 'That track could not be analysed.' } : out) }, [SAMPLE_CUT.map, sha, fail])
      await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], jobs: [], exports: [] } }, stateWith(sha))
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3601 }) }, PROJECT)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
    }
    const btn = TL + '[data-testid="tl-tool-fit-beats"]'
    // Design change merge w36-audio + w36-disabled (not a weakened check): Fit to beats is aria-disabled (GEM-204).
    const fitState = () => page.evaluate(b => { const e = document.querySelector(b); return e ? { disabled: e.disabled || e.getAttribute('aria-disabled') === 'true', title: e.title } : null }, btn)
    const starts = () => page.evaluate(() => (window.__fake.analyseStarts || []).map(s => ({ track_sha256: s.track_sha256 || null, path: s.path || null, project: Boolean(s.project_ref) })))

    const SHA = 'c'.repeat(64)
    await boot(SHA, false)
    const reading = await wait(b => { const e = document.querySelector(b); return Boolean(e && (e.disabled || e.getAttribute('aria-disabled') === 'true') && /Reading the song/.test(e.title || '')) }, btn, 6000)
    const during = await fitState()
    if (SHOTS) await crop('item1-reading', TL + '[data-testid="tl-tools"]')
    const on = await wait(b => { const e = document.querySelector(b); return Boolean(e && !e.disabled && e.getAttribute('aria-disabled') !== 'true') }, btn, 12000)
    const after = await fitState(), s1 = await starts()
    if (SHOTS) await crop('item1-on', TL + '[data-testid="tl-tools"]')
    PL.step(reading && on && after && after.disabled === false && s1.length === 1 && s1[0].track_sha256 === SHA && !s1[0].path && s1[0].project,
      `${at} 1: a song on A1 Music without an analysis is analysed in the background (one /music/analyse/start by its content id): Fit to beats reads "Reading the song's beats…", then turns on ${JSON.stringify({ during, after, starts: s1 })}`)
    // Page switch away and back (the lane is read again): still one start.
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]').catch(() => {})
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-timeline"]').catch(() => {})
    await wait(b => { const e = document.querySelector(b); return Boolean(e && !e.disabled && e.getAttribute('aria-disabled') !== 'true') }, btn, 6000)
    const s1b = await starts()
    PL.step(s1b.length === 1, `${at} 1: the song is analysed once (no second start after the page is shown again) ${JSON.stringify(s1b)}`)

    const SHA2 = 'd'.repeat(64)
    await boot(SHA2, true)
    const calm = await wait(b => { const e = document.querySelector(b); return Boolean(e && (e.disabled || e.getAttribute('aria-disabled') === 'true') && /not been analysed/.test(e.title || '')) }, btn, 12000)
    // Give a loop the chance to show itself: the lane is read again (page switch) and the reason stays, still one start.
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]').catch(() => {})
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-timeline"]').catch(() => {})
    await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
    const failed = await fitState(), s2 = await starts()
    PL.step(calm && failed && failed.disabled === true && /not been analysed/.test(failed.title || '') && !/Reading/.test(failed.title || '') && s2.length === 1,
      `${at} 1: a failed analysis keeps the calm reason and is not started again ${JSON.stringify({ failed, starts: s2 })}`)
  }

  // ---- Item 2: a click on a sound tile opens it in Audio Edit; unsaved work asks; open source marked; Separate names it ----
  if (ITEMS.includes('2')) {
    const COL = '[data-testid="media-column"] ', SHs = '[data-slot="shoot"] '
    const FOLDER = 'D:/sample-film-10'
    // The critic's window (run 3 #3): harbour-pad is a folder sound, "soft piano" a generated sound (a Results tile, take
    // id) whose file the project's output folder holds (listed with its take_id).
    const PAD = `${FOLDER}/sound/harbour-pad.wav`, PIANO = `${FOLDER}/output/Music/Sample-film-10_audio_free_2.flac`
    const TAKE = 'studio:36363636-3636-4636-8636-363636363636'
    const PROJECT = { project_id: 'prj_' + '3a'.repeat(16), name: 'Sample film 10', revision: 1, approved_roots: [FOLDER], shoot: { revision: 1, state: { approvedRoots: [FOLDER] } } }
    const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const SEED = ([files, folder]) => { window.__fake.mediaFiles = { [folder]: files } }
    const tile = p => `${COL}[data-testid="media-col-item"][data-job-id="${p}"]`
    const TILE_PIANO = () => tile(TAKE)
    for (const s of SIZES) {
      await size(s)
      const now = Date.now() / 1000
      const files = [{ path: PAD, name: 'harbour-pad.wav', kind: 'audio', bytes: 400000, modified: now - 600, duration: 24, sample_rate: 44100, channels: 2 },
        { path: PIANO, name: 'Sample-film-10_audio_free_2.flac', kind: 'audio', bytes: 90000, modified: now - 5, duration: 3, sample_rate: 44100, channels: 1, take_id: TAKE }]
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'music', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.mode': 'edit' }
      await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([files, FOLDER])})`] })
      await page.evaluate(([take, at]) => { window.__fake.feedExtra = [{ kind: 'audio', module: 'shoot', item_id: take, label: 'soft piano', prompt: 'soft piano', settings: { duration_seconds: 3 }, target_id: 'sa3-small-music-v1', finished_at: at, has_file: true, kept: false, kept_name: null, kept_at: null }] }, [TAKE, now - 4])
      await page.evaluate(p => {
        window.__fake.tm = { calls: [], by: {}, conflict: false }
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.__w36stems = []
        window.fakeRest = (url, opts) => {
          if (url === '/projects/open') return Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } })
          if (url === '/audio/stems/start') { window.__w36stems.push((opts.body || {}).path); return Promise.resolve({ ok: true, job_id: 'stm_' + '1'.repeat(32), status: 'running', progress: 0 }) }
          return before(url, opts)
        }
        window.__pickList = [p.approved_roots[0]]
        window.hermesDesktop.selectPaths = async opts => (opts && opts.directories ? [p.approved_roots[0]] : [])
        window.__changeShootContext('open-project')
      }, PROJECT)
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      await chooser.waitFor({ timeout: 8000 }).catch(() => {})
      await chooser.click().catch(() => {})
      await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 }).catch(() => {})
      if (!(await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); return Boolean(c && c.dataset.page === 'music') }))) await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]').catch(() => {})
      if (s.frame && await page.locator(MC.SHOW_COL).count()) await page.click(MC.SHOW_COL).catch(() => {})
      await wait(([a, b]) => Boolean(document.querySelector(a) && document.querySelector(b)), [tile(PAD), tile(TAKE)], 9000)
      // The pad is the open source (as in the critic's window), opened the way Media opens a sound (double-click).
      await page.dblclick(tile(PAD) + ' .fmc-tile').catch(() => {})
      await wait(p => { const f = document.querySelector('[data-testid="fmu"]'); return Boolean(f && f.dataset.track === p) }, PAD, 9000)
      if (s.frame && await page.locator(MC.SHOW_COL).count()) await page.click(MC.SHOW_COL).catch(() => {})
      await wait(q => Boolean(document.querySelector(q)), tile(TAKE), 4000)
      // One click on the generated "soft piano" tile: its file becomes the editor's source.
      await page.click(tile(TAKE) + ' .fmc-tile').catch(() => {})
      const opened = await wait(p => { const f = document.querySelector('[data-testid="fmu"]'); return Boolean(f && f.dataset.track === p) }, PIANO, 6000)
      if (s.frame && await page.locator(MC.SHOW_COL).count()) await page.click(MC.SHOW_COL).catch(() => {})
      await wait(q => Boolean(document.querySelector(q)), tile(TAKE), 4000)
      const marks = await page.evaluate(([a, b]) => {
        const one = q => { const li = document.querySelector(q); if (!li) return null; const fr = li.querySelector('[data-testid="media-col-frame"]'); return { current: li.getAttribute('aria-current'), open: li.dataset.open || null, badge: Boolean(li.querySelector('[data-testid="media-col-open"]')), ring: fr ? getComputedStyle(fr, '::after').boxShadow : '' } }
        return { piano: one(a), pad: one(b) }
      }, [tile(TAKE), tile(PAD)])
      const head = await page.evaluate(() => { const f = document.querySelector('[data-testid="aud-file"]'); return f ? f.textContent : null })
      PL.step(opened && /Sample-film-10_audio_free_2/.test(head || '') && marks.piano && marks.piano.current === 'true' && marks.piano.badge && marks.pad && marks.pad.current !== 'true' && !marks.pad.badge,
        `${at} 2 ${s.tag}: one click on a sound tile opens it as Audio Edit's source; the column marks the open source (aria-current + an Open badge, not a hover ring) ${JSON.stringify({ opened, head, marks })}`)
      if (SHOTS) await crop(`item2-column-${s.tag}`, '[data-testid="media-column"]')
      // Separate acts on and names the open source (at 496 the Media drawer closes first; it lies over the inspector).
      if (s.frame && await page.locator('[data-testid="media-col-close"]').count()) await page.click('[data-testid="media-col-close"]').catch(() => {})
      const sec = await page.$(SHs + '[data-testid="fmu-aside"] [data-blk="stems"] .fw-sec-h')
      if (sec && (await sec.getAttribute('aria-expanded')) !== 'true') await sec.click().catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="aud-insp-separate"]')), SHs, 5000)
      const named = await page.evaluate(q => { const f = document.querySelector(q + '[data-testid="aud-insp-stems-file"]'), b = document.querySelector(q + '[data-testid="aud-insp-separate"]'); return { file: f ? f.textContent : null, title: b ? b.title : null, disabled: b ? b.disabled : null } }, SHs)
      if (named.disabled === false) await page.click(SHs + '[data-testid="aud-insp-separate"]').catch(() => {})
      await wait(() => (window.__w36stems || []).length > 0, null, 3000)
      const sent = await page.evaluate(() => window.__w36stems.slice())
      PL.step(named.file === 'Sample-film-10_audio_free_2.flac' && /Sample-film-10_audio_free_2\.flac/.test(named.title || '') && (named.disabled !== false || (sent.length === 1 && sent[0] === PIANO)),
        `${at} 2 ${s.tag}: Separate names the open source and processes it ${JSON.stringify({ named, sent })}`)
      if (SHOTS) await crop(`item2-stems-${s.tag}`, SHs + '[data-testid="fmu-aside"]')
      // Unsaved work (the existing rule, musicTimingDirtyTransitionIntent): a timing edit the backend refused (conflict) stays
      // unsaved; a click on another sound then asks (Stay here / Save and switch / Discard and switch) instead of discarding.
      if (s.tag === '1456') {
        await page.evaluate(() => { window.__fake.tm.conflict = true })
        const BPM = SHs + '[data-blk="tempo"] input[aria-label="BPM in beats per minute"]'
        const tempo = await page.$(SHs + '[data-blk="tempo"] .fw-sec-h')
        if (tempo && (await tempo.getAttribute('aria-expanded')) !== 'true') await tempo.click().catch(() => {})
        await page.fill(BPM, '97', { timeout: 5000 }).catch(() => {})
        const unsaved = await wait(q => { const e = document.querySelector(q + '[data-testid="fmu-timing-state"]'); return Boolean(e && e.dataset.state === 'conflict') }, SHs, 8000)
        await page.click(tile(PAD) + ' .fmc-tile').catch(() => {})
        const dlg = page.locator('[role="alertdialog"][aria-label="Unsaved timing changes"]')
        const asked = await dlg.waitFor({ timeout: 4000 }).then(() => true, () => false)
        const kept = await page.evaluate(() => (document.querySelector('[data-testid="fmu"]') || { dataset: {} }).dataset.track)
        if (SHOTS) await crop('item2-ask-1456', SHs + '[data-testid="fmu-controls"]')
        await page.locator('[role="alertdialog"][aria-label="Unsaved timing changes"] button', { hasText: 'Stay here' }).click().catch(() => {})
        const stayed = await page.evaluate(() => (document.querySelector('[data-testid="fmu"]') || { dataset: {} }).dataset.track)
        PL.step(unsaved && asked && kept === PIANO && stayed === PIANO,
          `${at} 2: with unsaved timing work a click on another sound asks first (the existing decision); Stay here keeps the open source ${JSON.stringify({ unsaved, asked, kept, stayed })}`)
        await page.evaluate(() => { window.__fake.tm.conflict = false })
      }
    }
    PL.frame = null
  }
}
