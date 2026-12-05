'use strict'
// Film Suite page-live section P12Audio (run alone with --only P12Audio): lane p12-aud (wave 12), the Audio page works
// before and without an analysis. Reference: charter audio F4 and owner decisions 4 and 10 ("playback, IN-OUT, hand
// markers, stems, Use in Cut work without it"; a missing package is a fact at Analyse, never prose on the canvas);
// R3 AUD-059 class C "Waveform + transport independent of analysis". Each step fails on the base bundle (906ec041).
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const MT_INSP = SH + '[aria-label="Timing inspector"]'
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    const S = window.__p12a = { adds: [], applies: [], open: 0, tl: { revision: 3, state: { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
      tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] } } }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      ;(S.urls = S.urls || []).push(url)
      // The bench environment's fact (AUD-059 REV-52): the engine cannot load, /music/open answers 200 with the error.
      // The shared fsInoutRest answers /music/open from /music/analyze, so the fault is faked there (the open then answers it).
      // p12-audb finding 1: the open can be held by the step, so the page's busy line is read while it runs (the shared
      // fsInoutRest answers /music/open through /music/analyze, so the hold sits there, once).
      if (url === '/music/analyze' && window.__p12aHoldOpen && !S.held) { S.held = true; await new Promise(r => { S.releaseOpen = r }) }
      if (url === '/music/analyze' && S.engineMissing) { S.open += 1; return { error: 'numpy not installed' } }
      if (url === '/music/peaks' && S.engineMissing) { const p = await base(url, opts); return p && p.peaks ? { ok: true, ...p, duration: p.peaks.length / p.buckets_per_sec, analysed: false } : p }
      if (url === '/music/analyze' && !S.engineMissing) { const a = await base(url, opts); return a && typeof a === 'object' && !a.error ? { ...a, key: 'A', mode: 'minor', key_confidence: 0.8 } : a }
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' }
      if (url === '/audio/stems/read') return { ok: true, result: null, splits: { four: { ready: true, reasons: [] }, vocals_rest: { ready: true, reasons: [] } }, models: { four: 'HDEMUCS', vocals_rest: 'Mel-Band RoFormer' } }
      if (url === '/voice/history/read') return { entries: [] }
      // /music/range like range_1.py: per project + sha; kept in window.__p12aRanges so it outlives a page remount.
      if (url === '/music/range/read') { const R = window.__p12aRanges = window.__p12aRanges || {}; const v = R[b.project_ref.project_id + '|' + b.track_sha256]; return { ok: true, track_sha256: b.track_sha256, range: v || null } }
      if (url === '/music/range') { const R = window.__p12aRanges = window.__p12aRanges || {}; (S.rangeWrites = S.rangeWrites || []).push(JSON.parse(JSON.stringify(b)))
        if (b.start == null && b.end == null) { delete R[b.project_ref.project_id + '|' + b.track_sha256]; return { ok: true, track_sha256: b.track_sha256, range: null } }
        if (!(b.end > b.start)) return { ok: false, reason_code: 'music_range_invalid', message: 'OUT must be after IN.' }
        R[b.project_ref.project_id + '|' + b.track_sha256] = { start: b.start, end: b.end }; return { ok: true, track_sha256: b.track_sha256, range: { start: b.start, end: b.end } } }
      if (url === '/projects/timeline/read') return { exists: true, revision: S.tl.revision, updated_at: null, label: '', by: 'artist', state: S.tl.state }
      if (url === '/projects/timeline/apply') { S.applies.push(JSON.parse(JSON.stringify(b))); S.tl.revision += 1; return { revision: S.tl.revision, created: [] } }
      // The Cut's own route, as the backend answers it (timeline_audio_1.py): expected_revision must match.
      if (url === '/projects/timeline/audio/add') {
        S.adds.push(JSON.parse(JSON.stringify(b)))
        const place = b.place || {}
        if (place.expected_revision !== S.tl.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + S.tl.revision } }
        // As the real route answers when the song already lies on the music lane at 0 (bench Harbour Demo, finding 2).
        if (S.overlap) return { error: { code: 'overlap', message: 'a2 would overlap a1 on A1', retryable: false } }
        S.tl.revision += 1
        return { audio: [{ ref: 'file:' + 'c'.repeat(64), name: 'long-song.wav', kind: 'audio', samples: 1440000, sample_rate: 48000, channels: 2, duration_seconds: 30, codec: 'pcm_s16le', loudness: {} }], errors: [],
          placed: { track: 'A2', revision: S.tl.revision, label: 'Add 1 sound to A2', created: ['a9'], placed_refs: ['file:' + 'c'.repeat(64)] } }
      }
      return base(url, opts)
    }
  }
  let seedRanges = '{}'
  let holdOpen = false
  const boot = async (vp, engineMissing, analysed = false) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [FAKE, `window.__p12aRanges = ${seedRanges}; window.__p12aHoldOpen = ${holdOpen}`] })
    await page.evaluate(([m, a]) => { window.__p12a.engineMissing = m; window.__fake.unanalysed = !a; window.__fake.analyseMs = 400; window.__fake.tm = { calls: [], by: {}, conflict: false } }, [engineMissing, analysed])
    // Open the project the way the artist does (as w10-audio's opened boot): the page then has its active project.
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
    await page.waitForSelector(SH + '[data-testid="fmu"][data-track]', { timeout: 8000 })
    // Signal: the open request settled (canvas drawn, or the base's error/wait line shown).
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="mpro-canvas"]') || document.querySelector(s + '[data-testid="mpro-wait"]') || document.querySelector(s + '.mpro-err'), SH, { timeout: 15000 })
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const c = q('[data-testid="mpro-wave"] [data-testid="mpro-canvas"]') || q('[data-testid="mpro-canvas"]')
    let ink = 0
    if (c && c.width && c.height) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const r0 = d[0], g0 = d[1], b0 = d[2]; for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 24) ink++ }
    const go = q('[data-testid="aud-use-in-cut"]'), an = q('[data-testid="mpro-analyse"]'), err = q('.mpro-err'), wait = q('[data-testid="mpro-wait"]')
    return { canvas: !!c, ink, play: !!q('[data-testid="mpro-play-song"]'), go: go ? { dis: go.disabled, title: go.title } : null,
      analyse: an ? { dis: an.disabled, title: an.title } : null, err: err ? err.textContent : '', wait: wait ? wait.textContent : '',
      ph: (q('[data-testid="mpro-ruler"]') || { getAttribute: () => null }).getAttribute('aria-valuenow') }
  }, SH)
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, true)
    const r = await read()
    PL.step(r.canvas && r.ink > 50 && r.play && !r.err && !r.wait,
      `P12A-1 ${W}: "numpy not installed" from /music/open -> the waveform is drawn from /music/peaks (${r.ink} inked samples), the transport is there, no error on the canvas ${JSON.stringify({ err: r.err, wait: r.wait, canvas: r.canvas, play: r.play })}`)
    PL.step(r.analyse && r.analyse.dis && r.analyse.title === 'numpy not installed',
      `P12A-1 ${W}: the missing package is a fact at Analyse (disabled, tooltip) ${JSON.stringify(r.analyse)}`)
    PL.step(r.go && !r.go.dis, `P12A-1 ${W}: Use in Cut is enabled without an analysis ${JSON.stringify(r.go)}`)
    await PL.shot(`p12-audio-no-engine-${W}`)
    if (W === 1600) {
      const ready = await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="mpro-play-song"]'); return b && !b.disabled }, SH, { timeout: 8000 }).then(() => true, () => false)
      if (ready) await page.click(SH + '[data-testid="mpro-play-song"]')
      const moved = ready && await page.waitForFunction(s => Number((document.querySelector(s + '[data-testid="mpro-ruler"]') || { getAttribute: () => 0 }).getAttribute('aria-valuenow')) > 0.05, SH, { timeout: 8000 }).then(() => true, () => false)
      const r2 = await read()
      PL.step(moved, `P12A-1 1600: Play moves the playhead before any analysis (playhead ${r2.ph})`)
      if (ready) await page.click(SH + '[data-testid="mpro-play-song"]')
      const n = await page.evaluate(() => window.__p12a.adds.length)
      if (r.go && !r.go.dis) await page.click(SH + '[data-testid="aud-use-in-cut"]')
      const added = r.go && !r.go.dis && await page.waitForFunction(k => window.__p12a.adds.length > k, n, { timeout: 8000 }).then(() => true, () => false)
      const a = await page.evaluate(() => window.__p12a.adds.slice(-1)[0] || null)
      const mod = await page.waitForFunction(() => (document.querySelector('[data-testid="film-suite-page"]') || { dataset: {} }).dataset.module === 'timeline', null, { timeout: 8000 }).then(() => 'timeline', () => 'other')
      PL.step(added && a && JSON.stringify(a.paths) === '["C:/music/long-song.wav"]' && a.place && a.place.role === 'music' && a.place.at_frame === 0 && a.place.expected_revision === 3 && mod === 'timeline',
        `P12A-1 1600: Use in Cut without analysis puts the whole song on the music role through the Cut's audio route and shows Cut ${JSON.stringify({ a, mod, urls: await page.evaluate(() => window.__p12a.urls.slice(-8)) })}`)
    }
  }
  // Item 2 (AUD-025): opening a song sets no range; Use in Cut untouched places the whole song (30 s = 720 frames at 24).
  {
    await boot({ width: 1600, height: 1000 }, false, true)
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="aud-use-in-cut"]'); return b && !b.disabled }, SH, { timeout: 8000 })
    const title = await page.evaluate(s => document.querySelector(s + '[data-testid="aud-use-in-cut"]').title, SH)
    const n = await page.evaluate(() => window.__p12a.applies.length)
    await page.click(SH + '[data-testid="aud-use-in-cut"]')
    await page.waitForFunction(k => window.__p12a.applies.length > k, n, { timeout: 8000 })
    const op = await page.evaluate(() => (window.__p12a.applies.slice(-1)[0].ops || [])[0] || null)
    PL.step(op && op.op === 'place_music' && op.source_in_frame === 0 && op.duration_frames === 720 && /the whole song/.test(title),
      `P12A-2 1600: Use in Cut without touching IN-OUT places the whole song (${JSON.stringify(op && { op: op.op, in: op.source_in_frame, frames: op.duration_frames })}, "${title}")`)
  }
  // Item 3 (AUD-010): drag a range in the ruler, boot the page again (same backend store) -> the same IN-OUT.
  {
    const inout = () => page.evaluate(s => { const q = x => document.querySelector(s + x); return { in: (q('[data-testid="mpro-in"]') || {}).value || null, out: (q('[data-testid="mpro-out"]') || {}).value || null} }, SH)
    await boot({ width: 1600, height: 1000 }, false, true)
    await page.evaluate(() => { window.__p12aRanges = {} })
    await page.waitForSelector(SH + '[data-testid="mpro-ruler"]', { timeout: 8000 })
    const box = await page.locator(SH + '[data-testid="mpro-ruler"]').boundingBox()
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 6 })
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    const saved = await page.waitForFunction(() => Object.keys(window.__p12aRanges || {}).length === 1, null, { timeout: 8000 }).then(() => true, () => false)
    const before = await inout()
    const kept = await page.evaluate(() => JSON.stringify(window.__p12aRanges))
    seedRanges = kept // the backend store outlives the page: seeded before the bundle loads
    await boot({ width: 1600, height: 1000 }, false, true)
    seedRanges = '{}'
    await page.waitForFunction(() => (window.__p12a.urls || []).includes('/music/range/read'), null, { timeout: 8000 }).catch(() => {})
    const restored = await page.waitForFunction(([s, v]) => { const e = document.querySelector(s + '[data-testid="mpro-in"]'); return e && v && e.value === v }, [SH, before.in], { timeout: 8000 }).then(() => true, () => false)
    const after = await inout()
    PL.step(saved && restored && before.in && before.in !== '0:00.000' && after.in === before.in && after.out === before.out,
      `P12A-3 1600: a dragged IN-OUT is stored (${kept}) and the page opened again shows the same range (before ${JSON.stringify(before)}, after ${JSON.stringify(after)})`)
  }
  // Item 4 (AUD-019; maintainer decision 1): analysed song, a saved tempo of your own -> the work area
  // reads a BPM value once and in one format, and the key once.
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, false, true)
    await page.waitForSelector(MT_INSP, { timeout: 9000 })
    const r = await page.evaluate(s => {
      const root = document.querySelector(s + '[data-testid="fmu"]')
      // Changed by w17-ainsp item 2 (Tafel 2a D2.s2a: the inspector's Tempo section head carries the tempo as its value,
      // like every Tafel 4 section head): that one head value is counted on its own; the rest of the page holds one readout.
      const head = document.querySelector(s + '[data-testid="aud-sec-tempo-v"]'), headText = head ? head.textContent : ''
      if (head) head.setAttribute('data-p12-skip', '1')
      const clone = root ? root.cloneNode(true) : null
      if (head) head.removeAttribute('data-p12-skip')
      if (clone) for (const e of clone.querySelectorAll('[data-p12-skip]')) e.remove()
      if (clone) { clone.style.cssText = 'position:absolute;left:-99999px;top:0'; document.body.appendChild(clone) }
      const t = clone ? clone.innerText : ''
      if (clone) clone.remove()
      const vals = t.match(/\d+(?:\.\d+)?(?=\??\s*BPM)/g) || [] // Changed by p13-aud item 3: "120? BPM" is one readout too
      return { headText, readouts: vals, detected: (t.match(/Detected:\s*[\d.]+ BPM/g) || []).length, layer: (t.match(/(Your timing|Preview) · [\d.]+ BPM/g) || []).length, key: (t.match(/A minor/g) || []).length }
    }, SH)
    // Changed by owner (w18 merge, as W17A-2 in w18-aedit2 c4f85247): b73d9ef2 moved the unsure mark into the Tempo head, so with
    // the one unsure mark the head reads exactly "120? BPM"; without it the old pattern holds.
    const headOk = /\?/.test(r.headText) ? r.headText === '120? BPM' : /^\d+(\.\d)? BPM$/.test(r.headText)
    // Changed by owner (w18 merge): since w18-aedit AUD-136 (header = file name only) the Tempo head is the page's ONE BPM readout,
    // so the rest of the work area holds none (was: one, in the header). Still "the tempo once", as strict as before.
    PL.step(r.readouts.length === 0 && headOk && r.detected === 0 && r.layer === 0 && r.key === 1,
      `P12A-4 ${W}: no other BPM readout in the work area (${JSON.stringify(r.readouts)}) besides the Tempo section's head value ("${r.headText}"), no "Detected: … BPM" (${r.detected}), no BPM on the waveform label (${r.layer}), the key once (${r.key})`)
    await PL.shot(`p12-audio-bpm-once-${W}`)
  }
  // p12-audb finding 1 (bench: "Analysing this track…" during /music/open, no analysis runs): while the song opens
  // the page says what happens ("Opening…"), and no word of an analysis appears anywhere in the work area.
  {
    holdOpen = true
    await boot({ width: 1600, height: 1000 }, true)
    holdOpen = false
    const during = await page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fmu"]'); const w = document.querySelector(s + '[data-testid="mpro-wait"]')
      return { held: window.__p12a.held === true, wait: w ? w.textContent : null, analysing: /Analys/.test(root ? root.innerText : '') } }, SH)
    await page.evaluate(() => window.__p12a.releaseOpen && window.__p12a.releaseOpen())
    // Signal: the open settled (canvas, the error line, or a wait line that is no longer a busy line).
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="mpro-canvas"]') || document.querySelector(s + '.mpro-err') || ((w => w && !/…$/.test(w.textContent))(document.querySelector(s + '[data-testid="mpro-wait"]'))), SH, { timeout: 9000 })
    const after = await page.evaluate(s => ({ wait: !!document.querySelector(s + '[data-testid="mpro-wait"]'), play: (b => b && !b.disabled)(document.querySelector(s + '[data-testid="mpro-play-song"]')) }), SH)
    PL.step(during.held && during.wait === 'Opening…' && !during.analysing && !after.wait,
      `P12B-1 1600: during /music/open the page says "Opening…" (${JSON.stringify(during)}), the line is gone once the song is open (${JSON.stringify(after)})`)
  }
  // p12-audb finding 2 (bench: Use in Cut "did not switch to Cut"): the Harbour Demo's A1 already held song-a at 0, the
  // Cut's route refused with "overlap" and the page said nothing. A refusal is now said at the button; the page stays.
  {
    await boot({ width: 1600, height: 1000 }, true)
    await page.evaluate(() => { window.__p12a.overlap = true })
    const enabled = await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="aud-use-in-cut"]'); return b && !b.disabled }, SH, { timeout: 8000 }).then(() => true, () => false)
    const n = await page.evaluate(() => window.__p12a.adds.length)
    if (enabled) await page.click(SH + '[data-testid="aud-use-in-cut"]')
    const asked = enabled && await page.waitForFunction(k => window.__p12a.adds.length > k, n, { timeout: 8000 }).then(() => true, () => false)
    const note = asked ? await page.waitForSelector(SH + '[data-testid="aud-use-note"]', { timeout: 8000 }).then(e => e.textContent(), () => null) : null
    const mod = await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module)
    const box = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="aud-use-note"]'); if (!e) return null; const r = e.getBoundingClientRect(), p = e.closest('[data-testid="aud-use"]').getBoundingClientRect(); return { inside: r.left >= p.left - 1 && r.right <= p.right + 1, fs: parseFloat(getComputedStyle(e).fontSize) } }, SH)
    PL.step(asked && note === 'Not placed · The music lane already has a clip at the start' /* Changed by w39-p2-detail2 (decided: sentence case after ·) */ && mod === 'music' && box && box.inside && box.fs === 11,
      `P12B-2 1600: a refused Use in Cut (overlap) says why at the button and the page stays on Audio ("${note}", page ${mod}, ${JSON.stringify(box)})`)
    await PL.shot('p12-audio-use-refused-1600')
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
