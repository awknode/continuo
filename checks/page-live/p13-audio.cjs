'use strict'
// Film Suite page-live section P13Audio (run alone with --only P13Audio): lane p13-aud (wave 13).
// Item 2 (AUD-007): Bar 1 and the meter by hand and by Hermes. Reference: R4 (p12-research/R4-bar-one-and-meter.md):
// Serato X sets the Downbeat Marker and rebuilds the grid from it, Ableton "Set 1.1.1 Here", Logic downbeat / time
// signature hints re-run into the tempo map; what is stored is the anchor + BPM + meter next to the audio. Here: B on the
// waveform = Bar 1 on the nearest beat (70 ms), stored in /music/interpretation, the bars re-resolved (/music/map/resolve);
// the meter select fixes beats per bar; Hermes has jump_bars and set_meter. Item 3 (AUD-061): the tempo is a number with
// a quiet mark, never "unsure" behind the key, and no generation length on a song. Each step fails on the base (7f0fdac5).
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  // The song as the artist's song-a.mp3 reads after the analysis (bench P3 f4): beats, no downbeats, meter unsure.
  const FAKE = () => {
    const base = window.fakeRest
    const S = window.__p13a = { puts: [] }
    const store = () => (window.__p13aStore = window.__p13aStore || {})
    const resolve = body => {
      const bpm = body && body.tempo && body.tempo.mode === 'fixed' ? body.tempo.bpm : 120
      const beat = 60 / bpm
      const anchor = body && body.downbeat && body.downbeat.mode === 'anchor' ? body.downbeat.anchor_seconds : null
      const n = body && body.meter && body.meter.mode === 'fixed' ? body.meter.numerator : 4
      const beats = Array.from({ length: 59 }, (_, i) => ({ time_seconds: (i + 1) * 0.5 }))
      const bars = []
      // As the resolver (music_core/resolver.py _bars): bars need a meter; with the evidence meter ambiguous and the
      // meter inherited there are none (bench song-a.mp3).
      const meterKnown = body && body.meter && body.meter.mode === 'fixed'
      if (anchor !== null && meterKnown) for (let t = anchor, k = 1; t < 30 - 1e-6; t += n * beat, k++) bars.push({ bar_id: 'bar.' + String(k).padStart(6, '0'), number: k, start_seconds: Math.round(t * 1000) / 1000, end_seconds: Math.round(Math.min(30, t + n * beat) * 1000) / 1000 })
      return { tempo: { grid_source: anchor !== null ? 'regular_grid' : 'detected_beats', bpm }, beats, downbeats: anchor !== null ? [{ time_seconds: anchor }] : [], bars,
        meter: anchor !== null ? { status: body.meter && body.meter.mode === 'fixed' ? 'fixed' : 'beats_per_bar_only', beats_per_bar: n } : { status: 'ambiguous', beats_per_bar: null } }
    }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze' && String(b.path || '').includes('long-song')) {
        const a = await base(url, opts)
        return a && typeof a === 'object' && !a.error ? { ...a, downbeats: [], meter: { status: 'ambiguous', candidates: [{ value: 4 }] }, tempo_global: { bpm: 120, confidence: 0.35, status: 'fixed' }, key: 'G#', mode: 'minor', key_confidence: 0.4 } : a
      }
      if (url === '/music/evidence/read') return { ok: true, evidence: { schema: 'studio.music-evidence/1', families: { tempo: { candidates: [{ candidate_id: 'cand1', bpm: 120, source: 'beat tracker', relation: 'none', confidence: 0.35 }] }, meter: { status: 'ambiguous', candidates: [] }, downbeats: { status: 'unavailable', events: [] } } } }
      if (url === '/music/interpretation/read') { const R = store()[b.track_sha256]; return R ? { ok: true, exists: true, revision: R.revision, interpretation: R.body } : { ok: true, exists: false } }
      if (url === '/music/interpretation' && opts.method === 'PUT') {
        const R = store()[b.track_sha256] || { revision: 0 }
        S.puts.push(JSON.parse(JSON.stringify(b.value)))
        store()[b.track_sha256] = { revision: R.revision + 1, body: b.value }
        return { ok: true, revision: R.revision + 1, interpretation: b.value }
      }
      if (url === '/music/map/resolve') { const R = store()[b.track_sha256]; return { ok: true, map: { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), interpretation: { scope: R ? { kind: 'project' } : { kind: 'default' }, revision: R ? R.revision : 0 }, ...resolve(R ? R.body : null) } } }
      if (url === '/music/map/preview') return { ok: true, preview: { schema: 'studio.music-map-preview/1', track_sha256: b.track_sha256, evidence_id: b.evidence_id, ...resolve(b.value) } }
      if (url === '/audio/stems/read') return { ok: true, result: null, splits: { four: { ready: true, reasons: [] }, vocals_rest: { ready: true, reasons: [] } }, models: { four: 'HDEMUCS', vocals_rest: 'Mel-Band RoFormer' } }
      if (url === '/voice/history/read') return { entries: [] }
      if (url === '/voice/history/add') return { entry: { by: 'artist', text: b.text, at: Date.now() / 1000 } }
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' }
      return base(url, opts)
    }
  }
  let seed = '{}'
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [FAKE, `window.__p13aStore = ${seed}`] })
    await page.evaluate(() => { window.__fake.unanalysed = false; window.__fake.analyseMs = 400; window.__fake.tm = { calls: [], by: {}, conflict: false } })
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
    // Signal: Tempo & meter has read the song's timing (the state badge shows).
    await page.waitForSelector(SH + '[data-testid="fmu-timing-state"]', { timeout: 15000 })
  }
  const sendAction = (action, payload) => page.evaluate(([action, payload]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
    const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
    window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
    window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
    if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
        if (url === '/music/bridge/actions') { const out = A.queue.splice(0); return { ok: true, actions: out } }
        if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
        return prev(url, opts) } }
    return id
  }, [action, payload])
  const ackOf = id => page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 6000 })
    .then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id), () => null)
  const putsAfter = n => page.waitForFunction(k => window.__p13a.puts.length > k, n, { timeout: 8000 }).then(() => page.evaluate(() => window.__p13a.puts[window.__p13a.puts.length - 1]), () => null)
  const downs = () => page.evaluate(s => [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t)), SH)
  // Changed by w16-tv item 2 (DESIGN.md: the bar numbers are their own Bars lane, numbers only; was mpro-bl in the ruler).
  const rulerBars = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].map(e => e.textContent), SH)
  const published = () => page.evaluate(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return st && st.music ? st.music.timing : null })
  const playhead = () => page.evaluate(s => Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')), SH)

  // ---- Item 2: Bar 1 by hand (B) ----
  seed = '{}'
  await boot({ width: 1600, height: 1000 })
  // ---- Item 3: honest tempo readout, on the detected tempo (before any edit makes it "Your tempo") ----
  const head = await page.evaluate(s => { const q = x => document.querySelector(s + x); const h = q('[data-testid="fmu-controls"]'); const t = q('[data-testid="aud-tempo"]'), k = q('[data-testid="aud-key"]'); return { text: h ? h.textContent : '', tempo: t ? t.textContent : null, tempoTitle: t ? t.title : '', key: k ? k.textContent : null, keySure: k ? k.dataset.sure : null, clip: q('[data-testid="mpro-clip"]') ? q('[data-testid="mpro-clip"]').textContent : null, tool: q('[data-testid="mpro-facts"]') ? q('[data-testid="mpro-facts"]').textContent : '' } }, SH)
  PL.step(!/tempo (unsure|varies)/.test(head.text + head.tool) && !/unsure/.test(head.text) && head.clip === null && /^\d+(\.\d)?\? BPM$/.test(head.tempo || '') && /unsure · low confidence/.test(head.tempoTitle) && head.key === 'G♯ minor?' && head.keySure === 'false' /* Changed by w18-aedit2 item 5 (the tempo's "?" convention for the key; was 'G♯ minor · unsure') */ /* Changed by w18-aedit item 5 (owner audit 9: the Key row under Meter writes "G♯ minor" and the word "unsure" below the sure threshold; was 'G# minor' in the header) */ && !/minor|BPM/.test(head.text) /* AUD-136: the header names the file only */,
    `P13A-3 1600: the tempo is a number with a quiet mark ("${head.tempo}", title "${head.tempoTitle}"), no "tempo unsure" without a number, the key has no trailing "unsure" ("${head.key}", sure ${head.keySure}), no generation length on a song (head "${head.text}", toolbar "${head.tool}", clip "${head.clip}")`)
  await PL.shot('p13-audio-tempo-detected-1600')
  const before = { bars: await rulerBars(), nobars: await page.locator(SH + '[data-testid="mpro-nobars"]').count() }
  const seekId = await sendAction('seek', { position: 2.03 }); await ackOf(seekId)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 2.03) < 0.01, SH, { timeout: 4000 }).catch(() => {})
  const n0 = await page.evaluate(() => window.__p13a.puts.length)
  // Bench finding: focus is wherever the song was opened from (here the Change track button); the artist clicks the
  // waveform and presses B. Signal: the click moved the keyboard focus into the Music timeline region.
  const wave = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { x: r.left + r.width * (2.03 / 30), y: r.top + r.height / 2 } }, SH)
  await page.mouse.click(wave.x, wave.y)
  const focusIn = await page.evaluate(s => Boolean(document.activeElement && document.activeElement.closest(s + '[role="region"][aria-label="Music timeline"]')), SH)
  const sk = await sendAction('seek', { position: 2.03 }); await ackOf(sk)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 2.03) < 0.01, SH, { timeout: 4000 }).catch(() => {})
  PL.step(focusIn, `P13A-2 1600: a click on the waveform puts the keys on the Music timeline (focus in region: ${focusIn})`)
  await page.keyboard.press('b')
  const put1 = await putsAfter(n0)
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="aud-bar-n"]').length >= 3, SH, { timeout: 6000 }).catch(() => {})
  const after = { bars: await rulerBars(), nobars: await page.locator(SH + '[data-testid="mpro-nobars"]').count(), downs: await downs() }
  PL.step(before.bars.length === 0 && before.nobars === 1 && put1 && put1.downbeat.mode === 'anchor' && put1.downbeat.anchor_seconds === 2 && put1.downbeat.confirmed_by_artist === true && put1.meter.mode === 'fixed' && put1.meter.numerator === 4,
    `P13A-2 1600: B puts Bar 1 on the beat nearest the playhead (2.03 s -> 2.0 s, 70 ms) and stores it with the meter the select shows (4) in /music/interpretation (before: ruler bars ${before.bars.length}, nobars ${before.nobars}; stored ${JSON.stringify(put1 && put1.downbeat)})`)
  PL.step(after.nobars === 0 && after.bars.length >= 3 && after.bars[0] === '1' && after.bars[1] === '2' && after.downs[0] === 2 && Math.abs(after.downs[1] - after.downs[0] - 2) < 1e-6,
    `P13A-2 1600: the ruler numbers the bars from Bar 1 and the bar lines are 4 beats apart; "Beats only · meter unsure" is gone (ruler ${JSON.stringify(after.bars.slice(0, 4))}, lines ${JSON.stringify(after.downs.slice(0, 3))}, nobars ${after.nobars})`)
  const undoTitle = await page.getAttribute(SH + '[data-testid="aud-undo-b"]', 'title').catch(() => null)
  PL.step(undoTitle === 'Undo Bar 1 at 0:02.0 (Ctrl+Z)', `P13A-2 1600: Bar 1 is one undo step ("${undoTitle}")`)
  const pub1 = await page.waitForFunction(() => { const M = window.__fake.music; const st = M.states[M.states.length - 1]; return st && st.music && st.music.timing && st.music.timing.bar_one === 2 }, null, { timeout: 4000 }).then(() => true, () => false)
  PL.step(pub1, `P13A-2: the published state Hermes reads names Bar 1 at 2 s (${JSON.stringify(await published())})`)
  // ---- Meter 3 by hand ----
  const n1 = await page.evaluate(() => window.__p13a.puts.length)
  // Changed by w17-ainsp item 2 (Tafel 2 D2.s2a; charta audio decision 14): the meter select sits in the inspector's Meter
  // section and the edit is stored at once (no Save); the step still waits for the stored PUT below.
  await (async () => { if (!(await page.$(SH + '[data-blk="meter"] .fw-sec-b'))) { await page.click(SH + '[data-blk="meter"] .fw-sec-h'); await page.waitForSelector(SH + '[data-blk="meter"] .fw-sec-b', { timeout: 4000 }) } })()
  await page.selectOption(SH + '[data-blk="meter"] select[aria-label="Beats per bar"]', '3')
  PL.step(await page.locator(SH + '[data-testid="fmu-aside"] button[aria-label="Save"]').count() === 0, 'P13A-2: no Save button: the meter is stored by the edit itself') // Changed by w17-ainsp item 2 (was: click Save)
  const put2 = await putsAfter(n1)
  await page.waitForFunction(s => { const d = [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t)); return d.length > 1 && Math.abs(d[1] - d[0] - 1.5) < 1e-6 }, SH, { timeout: 6000 }).catch(() => {})
  const d3 = await downs()
  PL.step(put2 && put2.meter.mode === 'fixed' && put2.meter.numerator === 3 && put2.downbeat.anchor_seconds === 2 && d3[0] === 2 && Math.abs(d3[1] - d3[0] - 1.5) < 1e-6,
    `P13A-2 1600: meter 3 is stored with Bar 1 and the bars are 3 beats (1.5 s) apart (stored ${JSON.stringify(put2 && put2.meter)}, lines ${JSON.stringify(d3.slice(0, 3))})`)
  await PL.shot('p13-audio-bar1-meter3-1600')
  // ---- Reload keeps both ----
  seed = JSON.stringify(await page.evaluate(() => window.__p13aStore))
  await boot({ width: 1600, height: 1000 })
  await page.waitForFunction(s => document.querySelectorAll(s + '.mpro-mk.is-down').length > 1, SH, { timeout: 6000 }).catch(() => {})
  const d4 = await downs()
  const meterSel = await (async () => { await (async () => { if (!(await page.$(SH + '[data-blk="meter"] .fw-sec-b'))) { await page.click(SH + '[data-blk="meter"] .fw-sec-h'); await page.waitForSelector(SH + '[data-blk="meter"] .fw-sec-b', { timeout: 4000 }) } })(); return page.inputValue(SH + '[data-blk="meter"] select[aria-label="Beats per bar"]') })().catch(() => null) /* Changed by w17-ainsp item 2: the Meter section */
  PL.step(d4[0] === 2 && Math.abs(d4[1] - d4[0] - 1.5) < 1e-6 && meterSel === '3' && (await rulerBars())[0] === '1',
    `P13A-2 1600: after a reload Bar 1 (2 s) and meter 3 are still there (lines ${JSON.stringify(d4.slice(0, 3))}, meter ${meterSel})`)
  // ---- Hermes: jump_bars and set_meter ----
  const s1 = await sendAction('seek', { position: 2 }); await ackOf(s1)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 2) < 0.01, SH, { timeout: 4000 }).catch(() => {})
  const j1 = await sendAction('jump_bars', { count: 2 }); const ackJ = await ackOf(j1)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 5) < 0.01, SH, { timeout: 4000 }).catch(() => {})
  const ph = await playhead()
  PL.step(ackJ && ackJ.ok === true && ackJ.applied.unit === 'bar' && Math.abs(ph - 5) < 0.01, `P13A-2: Hermes jump_bars {count: 2} moves 2 bars of 3 beats (2 s -> 5 s) (${JSON.stringify(ackJ)}, playhead ${ph})`)
  const n2 = await page.evaluate(() => window.__p13a.puts.length)
  const m1 = await sendAction('set_meter', { beats_per_bar: 4 }); const ackM = await ackOf(m1)
  const put3 = await putsAfter(n2)
  const pubM = await page.waitForFunction(() => { const M = window.__fake.music; const st = M.states[M.states.length - 1]; return st && st.music && st.music.timing && st.music.timing.beats_per_bar === 4 }, null, { timeout: 4000 }).then(() => true, () => false)
  const meterSel4 = await (async () => { await (async () => { if (!(await page.$(SH + '[data-blk="meter"] .fw-sec-b'))) { await page.click(SH + '[data-blk="meter"] .fw-sec-h'); await page.waitForSelector(SH + '[data-blk="meter"] .fw-sec-b', { timeout: 4000 }) } })(); return page.inputValue(SH + '[data-blk="meter"] select[aria-label="Beats per bar"]') })().catch(() => null) /* Changed by w17-ainsp item 2: the Meter section */
  PL.step(ackM && ackM.ok === true && put3 && put3.meter.numerator === 4 && put3.meter.mode === 'fixed' && pubM && meterSel4 === '4',
    `P13A-2: Hermes set_meter {beats_per_bar: 4} stores the meter, the select follows and the published state says 4 (${JSON.stringify(ackM)}, stored ${JSON.stringify(put3 && put3.meter)}, select ${meterSel4}, published ${JSON.stringify(await published())})`)
  // ---- Hermes set_bar_one is the same verb as B and stores itself too (beat_here stays the inspector's draft edit, music.cjs S3) ----
  const s2 = await sendAction('seek', { position: 3.98 }); await ackOf(s2)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 3.98) < 0.01, SH, { timeout: 4000 }).catch(() => {})
  const n3 = await page.evaluate(() => window.__p13a.puts.length)
  const h1 = await sendAction('set_bar_one', {}); const ackH = await ackOf(h1)
  const put4 = await putsAfter(n3)
  PL.step(ackH && ackH.ok === true && ackH.applied.bar_one === 4 && put4 && put4.downbeat.anchor_seconds === 4 && put4.meter.numerator === 4,
    `P13A-2: Hermes set_bar_one at 3.98 s stores Bar 1 at 4.0 s like B (${JSON.stringify(ackH && ackH.applied)}, stored ${JSON.stringify(put4 && put4.downbeat)})`)

  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
