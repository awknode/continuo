'use strict'
// Film Suite page-live section P13bAudio (run alone with --only P13bAudio): lane p13b-aud (wave 13 fix round).
// Item 1: the meter and bars the artist set are what the toolbar, the header, the counts and the events list say
// (by hand and by Hermes). Reference: Serato / Rekordbox grid edit and Ableton "Set 1.1.1 Here": once the artist set the
// downbeat and the time signature, every readout (bar counter, beat counter, grid) follows the artist's grid, never the
// detector's. Item 2: the engine select decides which stored analysis is shown (maintainer decision).
// Every step fails on the base (9d818dfa). The fake and the boot are the ones of p13-audio.cjs (same resolver rules).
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
  const rulerBars = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].map(e => e.textContent), SH) /* Changed by w16-tv (Tafel 2 MOVED: the toolbar meter fact -> bar facts, the Events list -> inspector Markers next phase, bar labels -> the Bars lane) */
  const published = () => page.evaluate(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return st && st.music ? st.music.timing : null })
  const playhead = () => page.evaluate(s => Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')), SH)
  const readouts = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const ev = q('[data-testid="mpro-events"]')
    const rows = ev ? [...ev.querySelectorAll('[data-testid="mpro-ev"]')] : []
    return {
      // The Bars lane numbers every drawn bar line at this zoom (30 s at 1600 px: 2^0); the toolbar fact and the
      // events list are gone from the work surface. /* Changed by w16-tv (Tafel 2 MOVED: the toolbar meter fact -> bar facts, the Events list -> inspector Markers next phase, bar labels -> the Bars lane) */
      laneNums: [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].map(e => e.textContent),
      head: q('[data-testid="aud-sec-meter-v"]') ? q('[data-testid="aud-sec-meter-v"]').textContent : null, /* Changed by w18-aedit item 5 (AUD-136): the meter is read in the Meter head (was the header facts) */
      counts: q('[data-testid="mpro-counts"]') ? q('[data-testid="mpro-counts"]').textContent : null,
      sections: ev ? Number(ev.dataset.sections) : null,
      barRows: rows.filter(r => r.dataset.kind === 'downbeat').map(r => r.querySelector('[data-testid="mpro-ev-label"]').textContent),
      drawn: [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t))
    }
  }, SH)
  const agree = (r, n) => new RegExp(`(^| · )${n}/4( · |$)`).test(r.head || '') && r.drawn.length > 1 &&
    r.laneNums.length === r.drawn.length && r.laneNums[0] === '1' && r.laneNums.every((t, i) => t === String(i + 1)) /* Changed by w16-tv (Tafel 2 MOVED: the toolbar meter fact -> bar facts, the Events list -> inspector Markers next phase, bar labels -> the Bars lane) */

  // ---- Item 1: Bar 1 (B) + meter 3 by hand ----
  seed = '{}'
  await boot({ width: 1600, height: 1000 })
  const sk = await sendAction('seek', { position: 2.03 }); await ackOf(sk)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 2.03) < 0.01, SH, { timeout: 4000 })
  const wave = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { x: r.left + r.width * (2.03 / 30), y: r.top + r.height / 2 } }, SH)
  await page.mouse.click(wave.x, wave.y)
  const sk2 = await sendAction('seek', { position: 2.03 }); await ackOf(sk2)
  await page.waitForFunction(s => Math.abs(Number(document.querySelector(s + '[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')) - 2.03) < 0.01, SH, { timeout: 4000 })
  const n0 = await page.evaluate(() => window.__p13a.puts.length)
  await page.keyboard.press('b')
  await putsAfter(n0)
  const n1 = await page.evaluate(() => window.__p13a.puts.length)
  // Changed by w17-ainsp item 2 (Tafel 2 D2.s2a; charta audio decision 14): the meter select sits in the inspector's Meter
  // section and the edit is stored at once (no Save); the step still waits for the stored PUT below.
  await (async () => { if (!(await page.$(SH + '[data-blk="meter"] .fw-sec-b'))) { await page.click(SH + '[data-blk="meter"] .fw-sec-h'); await page.waitForSelector(SH + '[data-blk="meter"] .fw-sec-b', { timeout: 4000 }) } })()
  await page.selectOption(SH + '[data-blk="meter"] select[aria-label="Beats per bar"]', '3')
  PL.step(await page.locator(SH + '[data-testid="fmu-aside"] button[aria-label="Save"]').count() === 0, 'P13bA-1: no Save button: the meter is stored by the edit itself') // Changed by w17-ainsp item 2 (was: click Save)
  const put = await putsAfter(n1)
  // Signal: the bar lines are 3 beats (1.5 s) apart, i.e. the stored meter 3 was re-resolved.
  await page.waitForFunction(s => { const d = [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t)); return d.length > 1 && Math.abs(d[1] - d[0] - 1.5) < 1e-6 }, SH, { timeout: 6000 })
  const r3 = await readouts()
  PL.step(put && put.meter.numerator === 3 && agree(r3, 3),
    `P13bA-1 1600: after Bar 1 + meter 3 the toolbar, header, counts and events agree with the ${r3.drawn.length} drawn bar lines (lane ${JSON.stringify(r3.laneNums.slice(0, 4))}, header "${r3.head}", counts "${r3.counts}", bar rows ${r3.barRows.length} [${r3.barRows.slice(0, 2).join(', ')}…])`)
  PL.step(typeof r3.head === 'string' && r3.head.length > 0 && !/unsure|downbeat/.test(`${r3.head} ${r3.laneNums.join(' ')}`), `P13bA-1 1600: no "unsure" at the artist's meter and no detector word "downbeat" in the bar facts and the Bars lane ("${r3.head}") ` /* Changed by w16-tv: the toolbar meter fact and the counts left the work surface (Tafel 2 MOVED) */)
  await PL.shot('p13b-audio-meter3-1600')
  // ---- Hermes set_meter 4: the same readouts follow, and the published state ----
  const n2 = await page.evaluate(() => window.__p13a.puts.length)
  const m1 = await sendAction('set_meter', { beats_per_bar: 4 }); const ackM = await ackOf(m1)
  await putsAfter(n2)
  await page.waitForFunction(s => { const d = [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t)); return d.length > 1 && Math.abs(d[1] - d[0] - 2) < 1e-6 }, SH, { timeout: 6000 })
  const r4 = await readouts()
  // Signal: the published state Hermes reads names meter 4 and the drawn bar count (the page republishes after the re-resolve).
  await page.waitForFunction(n => { const M = window.__fake.music; const st = M.states[M.states.length - 1]; return st && st.music && st.music.timing && st.music.timing.beats_per_bar === 4 && st.music.timing.bars === n }, r4.drawn.length, { timeout: 4000 }).catch(() => {})
  const pub = await published()
  PL.step(ackM && ackM.ok === true && agree(r4, 4) && pub.beats_per_bar === 4 && pub.bars === r4.drawn.length,
    `P13bA-1: Hermes set_meter 4 shows 4 everywhere (lane ${JSON.stringify(r4.laneNums.slice(0, 4))}, header "${r4.head}", counts "${r4.counts}", bar rows ${r4.barRows.length}, drawn ${r4.drawn.length}; published ${JSON.stringify(pub)})`)
  await PL.shot('p13b-audio-hermes-meter4-1600')

  // ---- Item 5: width sweep 496-1920 in 40 px steps + 840 (the split tile), light and dark: the header (tempo, meter,
  // key), the toolbar (meter fact, engine, actions) and Bar 1 on the ruler are never clipped, never overlap and the page
  // never scrolls sideways (ship standard 4a.6). State: Bar 1 at 2 s, meter 4 (Hermes), bars drawn. ----
  const FM = require('../lib/frame-measure.cjs')
  const measure = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const box = e => e.getBoundingClientRect()
    const vis = e => e && e.getClientRects().length && box(e).width > 0
    const inside = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5
    const bad = []
    // Changed by w18-aedit item 5 (AUD-136): the header is the file name only (facts gone); the meter, tempo and key are the inspector heads,
    // each unclipped inside its own section head.
    const facts = q('[data-testid="aud-file-facts"]'), file = q('[data-testid="aud-file"]'), meterV = q('[data-testid="aud-sec-meter-v"]')
    if (facts || !vis(file) || !meterV || !/^4\/4$/.test(meterV.textContent)) bad.push(`header ${file ? JSON.stringify(file.textContent) : 'missing'}, meter head ${meterV ? JSON.stringify(meterV.textContent) : 'missing'}`)
    for (const id of ['aud-tempo', 'aud-key']) { const e = q(`[data-testid="${id}"]`); const h = e && e.closest('.fw-sec-h'); if (e && vis(e) && (!h || !inside(box(e), box(h)) || e.scrollWidth > e.clientWidth + 1)) bad.push(`${id} clipped`) }
    const bar = q('[data-testid="aud-toolrow"]') /* Changed by w16-tv (Tafel 2 MOVED: the toolbar meter fact -> bar facts, the Events list -> inspector Markers next phase, bar labels -> the Bars lane) */
    if (!vis(bar)) bad.push('toolbar missing')
    else {
      const b = box(bar)
      if (bar.scrollWidth > bar.clientWidth + 1) bad.push(`toolbar scrolls ${bar.scrollWidth}>${bar.clientWidth}`)
      const kids = [...bar.querySelectorAll('button, select, label, input')].filter(vis)
      kids.forEach(k => { const r = box(k); if (!inside(r, b)) bad.push(`toolbar ${k.dataset.testid || k.textContent.trim().slice(0, 16)} outside`) ; if (k.scrollWidth > k.clientWidth + 1 && getComputedStyle(k).overflow !== 'visible') bad.push(`toolbar ${k.dataset.testid || k.textContent.trim().slice(0, 16)} text clipped`) })
      const rs = kids.map(box)
      rs.forEach((a, i) => rs.forEach((c, j) => { if (j > i && !kids[i].contains(kids[j]) && !kids[j].contains(kids[i]) && a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5) bad.push(`toolbar overlap ${kids[i].dataset.testid || kids[i].textContent.trim().slice(0, 12)}/${kids[j].dataset.testid || kids[j].textContent.trim().slice(0, 12)}`) }))
      const m = q('[data-testid="aud-sec-meter-v"]'); if (!vis(m) || m.textContent !== '4/4') bad.push(`meter fact ${m ? JSON.stringify(m.textContent) : 'missing'}`) /* Changed by w18-aedit item 5 (AUD-136): the meter is the Meter head */
    }
    const tl = q('[data-testid="mpro-tl"]'), one = [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].find(e => e.textContent === '1')
    if (!one || !vis(one) || !inside(box(one), box(tl))) bad.push('Bar 1 label missing or clipped')
    const down = q('.mpro-mk.is-down'); if (!down || Number(down.dataset.t) !== 2) bad.push('Bar 1 line missing')
    const doc = document.scrollingElement || document.documentElement
    if (doc.scrollWidth > doc.clientWidth + 1) bad.push(`page scrolls ${doc.scrollWidth}>${doc.clientWidth}`)
    return bad
  }, SH)
  const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
  PL.frame = null
  for (const mode of ['dark', 'light']) {
    await FM.theme(page, mode)
    const bad = []
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 1000 })
      // The toolbar (which tools fit) and the Bars lane re-measure in a ResizeObserver and render again: the layout is
      // read two frames after the resize, not in the frame that still shows the previous width's layout.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      // Signal: the waveform measured the new width (ResizeObserver) and the CSS transitions ended.
      await page.waitForFunction(([s, w0]) => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return t && t.getBoundingClientRect().right <= w0 + 0.5 && document.querySelector(s + '[data-testid="aud-bar-n"]') && document.getAnimations().every(a => a.playState !== 'running') }, [SH, w], { timeout: 8000 }).catch(() => {})
      const b = await measure()
      if (b.length) bad.push({ w, b: b.slice(0, 4) })
      if (w === 1600 || w === 840 || w === 496) await PL.shot(`p13b-audio-sweep-${w}-${mode}`)
    }
    PL.step(bad.length === 0, `P13bA-5 ${mode}: width sweep ${widths.length} widths (496-1920 step 40 + 840): header, toolbar and Bar 1 unclipped, no overlap, no page scroll ${JSON.stringify(bad.slice(0, 5))}`)
  }
  await FM.theme(page, 'dark')
  await page.setViewportSize({ width: 1600, height: 1000 })

  // ---- Item 2: the engine select decides the analysis shown (maintainer decision) ----
  // Changed by w17-ainsp item 1 (Tafel 2 D2.s2a: Model / Run / Shown live in the inspector's Analysis section, collapsed once
  // analysed): open it once (the section stays open), signal = its body.
  const openAnalysis = async () => { if (!(await page.$(SH + '[data-blk="analysis"] .fw-sec-b'))) { const h = await page.$(SH + '[data-blk="analysis"] .fw-sec-h'); if (h) { await h.click(); await page.waitForSelector(SH + '[data-blk="analysis"] .fw-sec-b', { timeout: 4000 }) } } }
  const engineView = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null
    return { sel: q('[data-testid="mpro-engine"]') ? q('[data-testid="mpro-engine"]').value : null, /* Changed by w18-aedit item 5 (AUD-137): the one Model select (was mpro-engine-shown) */ box: q('[data-testid="mpro-engine"]') ? q('[data-testid="mpro-engine"]').value : null,
      analysis: q('[data-testid="mpro"]') ? q('[data-testid="mpro"]').dataset.analysis : null, tempo: q('[data-testid="aud-tempo"]') ? q('[data-testid="aud-tempo"]').textContent : null,
      tempoTitle: q('[data-testid="aud-tempo"]') ? q('[data-testid="aud-tempo"]').title : '', analyse: !!q('[data-testid="mpro-analyse"]'),
      starts: (window.__fake.analyseStarts || []).length, opens: window.__p13bEng.opens, published: st && st.music && st.music.tempo ? st.music.tempo.engine : null }
  }, SH)
  // Signal: the select, the header tempo and the state Hermes reads all name the engine.
  const shownIs = (eng, tempoRe) => page.waitForFunction(([s, eng, re]) => { const q = x => document.querySelector(s + x); const sel = q('[data-testid="mpro-engine"]'), t = q('[data-testid="aud-tempo"]'); /* Changed by w18-aedit item 5 (AUD-137) */ const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null
    return sel && sel.value === eng && t && new RegExp(re).test(t.textContent) && st && st.music && st.music.tempo && st.music.tempo.engine === (eng === 'beat_this' ? 'beat_this' : 'librosa_v6') }, [SH, eng, tempoRe], { timeout: 6000 }).catch(() => {})
  seed = '{}'
  await boot({ width: 1600, height: 1000 })
  await openAnalysis()
  // Per-engine stored results like the backend (p13b-aud /music/open: the named engine's stored result only, else time
  // only; without a name the default's, else the other one; a finished run is stored under the engine that ran).
  await page.evaluate(() => {
    const E = window.__p13bEng = { stored: ['beat_this'], opens: 0 }
    const dress = (a, eng) => eng === 'beat_this'
      ? { ...a, engine: { id: 'beat_this', decoder: 'minimal' }, tempo_global: { bpm: 176.47, confidence: 0.88, status: 'fixed' } }
      : { ...a, engine: { id: 'librosa_v6', decoder: null, fallback_reason: 'chosen' }, tempo_global: { bpm: 174.01, confidence: 0.08, status: 'fixed' } }
    window.__fake.engineHook = (url, opts, r) => {
      const b = opts.body || {}
      if (!r || r.ok !== true || !String(b.path || r.path || '').includes('long-song') && url === '/music/open') return r
      if (url === '/music/open') {
        E.opens += 1
        const named = b.engine || null
        const shown = named ? (E.stored.includes(named) ? named : null) : ['beat_this', 'librosa'].find(e => E.stored.includes(e)) || null
        return { ...r, analysed: Boolean(shown), analysis: shown ? dress(r.analysis, shown) : null, engine: shown || named, stored_engines: [...E.stored] }
      }
      if (r.status === 'done' && r.analysis) { if (!E.stored.includes(r.engine)) E.stored.push(r.engine); return { ...r, analysis: dress(r.analysis, r.engine) } }
      return r
    }
  })
  // Reopen the song so the per-engine fake answers (the boot opened it before the fake knew the engines).
  const reopen = async () => {
    const n = await page.evaluate(() => window.__p13bEng.opens)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForFunction(s => /night-drive/.test((document.querySelector(s + '[data-testid="fmu-track"]') || {}).textContent || ''), SH, { timeout: 8000 })
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForFunction(k => window.__p13bEng.opens > k, n, { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && (e.dataset.analysis === 'done' || e.dataset.analysis === 'none') && /long-song/.test((document.querySelector(s + '[data-testid="fmu-track"]') || {}).textContent || '') }, SH, { timeout: 8000 })
  }
  await reopen()
  await shownIs('beat_this', '^176\\.5 BPM$')
  const e0 = await engineView()
  PL.step(e0.sel === 'beat_this' && e0.analysis === 'done' && e0.tempo === '176.5 BPM' && /Beat This!/.test(e0.tempoTitle),
    `P13bA-2 1600: the select starts on the default engine with its stored result and names it (select ${e0.sel}, tempo "${e0.tempo}", title "${e0.tempoTitle}")`)
  // librosa has no stored result: choosing it shows Analyse on librosa, never Beat This!'s numbers under its name.
  await openAnalysis(); await page.selectOption(SH + '[data-testid="mpro-engine"]', 'librosa') /* Changed by w18-aedit item 5 (AUD-137): the one Model select; no catch: the select must exist */
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'none' }, SH, { timeout: 6000 }).catch(() => {})
  const e1 = await engineView()
  PL.step(e1.analysis === 'none' && e1.box === 'librosa' && e1.analyse && e1.tempo === null && e1.starts === e0.starts,
    `P13bA-2 1600: an engine without a stored result shows Analyse on that engine, no numbers (surface ${e1.analysis}, Analyse engine ${e1.box}, tempo ${e1.tempo}, analyse starts ${e0.starts} -> ${e1.starts})`)
  // A librosa run (Hermes analyse {engine: librosa}) shows librosa under its name.
  const an = await sendAction('analyse', { engine: 'librosa' }); await ackOf(an)
  await shownIs('librosa', '^174\\? BPM$')
  const e2 = await engineView()
  PL.step(e2.sel === 'librosa' && e2.tempo === '174? BPM' && e2.published === 'librosa_v6', `P13bA-2: the librosa run is shown under its name (select ${e2.sel}, tempo "${e2.tempo}", published engine ${e2.published})`)
  // Reopen after the librosa run: Beat This! (the default, stored) is shown again with its name (bench song-a.mp3 on 9d818dfa: librosa's 174?).
  await reopen()
  await shownIs('beat_this', '^176\\.5 BPM$')
  const e3 = await engineView()
  PL.step(e3.sel === 'beat_this' && e3.tempo === '176.5 BPM' && e3.published === 'beat_this',
    `P13bA-2 1600: a librosa run after Beat This! still opens on Beat This! with its name (select ${e3.sel}, tempo "${e3.tempo}", published ${e3.published})`)
  await PL.shot('p13b-audio-engine-beat-this-1600')
  // Select librosa: its stored numbers under its name, no new analysis; back: Beat This!.
  await openAnalysis(); await page.selectOption(SH + '[data-testid="mpro-engine"]', 'librosa') /* Changed by w18-aedit item 5 (AUD-137): the one Model select; no catch: the select must exist */
  await shownIs('librosa', '^174\\? BPM$')
  const e4 = await engineView()
  await PL.shot('p13b-audio-engine-librosa-1600')
  const hb = await sendAction('show_engine', { engine: 'beat_this' }); const ackB = await ackOf(hb)
  await shownIs('beat_this', '^176\\.5 BPM$')
  const e5 = await engineView()
  PL.step(e4.sel === 'librosa' && e4.tempo === '174? BPM' && e4.starts === e3.starts && e5.sel === 'beat_this' && e5.tempo === '176.5 BPM' && e5.starts === e3.starts && ackB && ackB.ok === true && ackB.applied.engine === 'beat_this',
    `P13bA-2: the select shows librosa's stored result (${e4.sel}, "${e4.tempo}") and Hermes show_engine beat_this brings Beat This! back (${e5.sel}, "${e5.tempo}", ack ${JSON.stringify(ackB)}) without a new analysis (starts ${e3.starts} -> ${e5.starts})`)

  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
