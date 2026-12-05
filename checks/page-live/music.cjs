'use strict'
// Film Suite page-live section Music (run alone with --only Music): the Music
// module as a work surface (lane fs-music). Waveform and Tempo & meter on screen
// together at 1600x1000 and in the 496x790 split pane, the edit preview drawn
// as a dashed grid ON the waveform, Bar 1 dragged on the waveform, key / energy
// / accents from the analysis, and the same values in the agent bridge snapshot.
// /music/* is the harness fake; this section only enriches its answers (key,
// accents, energy, a real regular grid for fixed tempi) through a wrapper.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  // Changed by w17-ainsp item 2 (Tafel 2 D2.s2a; charta audio decision 14): the timing editor is the inspector's Tempo,
  // Meter and Bar 1 sections and every edit is stored at once (no Save / Discard); Discard became Undo of every step.
  const MT = SH + '[data-testid="fmu-aside"] '
  const openSecs = async () => { for (const id of ['tempo', 'meter', 'bar1']) if (!(await PL.page.$(SH + `[data-blk="${id}"] .fw-sec-b`))) { const h = await PL.page.$(SH + `[data-blk="${id}"] .fw-sec-h`); if (h) { await h.click(); await PL.page.waitForSelector(SH + `[data-blk="${id}"] .fw-sec-b`, { timeout: 4000 }) } } }
  const putN = () => PL.page.evaluate(() => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length)
  const undoAll = async () => { for (let i = 0; i < 12; i++) { const b = await PL.page.$(SH + '[data-testid="aud-undo-b"]:not([disabled]):not([aria-disabled="true"])'); if (!b) break; const n = await putN(); await b.click(); await PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > k, n, { timeout: 6000 }).catch(() => {}) } }
  const factorClick = async id => { if (!(await PL.page.$(MT + '[data-testid="mti-factors"]'))) await PL.page.click(MT + '[data-testid="mti-more"]'); await PL.page.click(MT + `button[data-factor="${id}"]`) }
  const BPM = MT + 'input[aria-label="BPM in beats per minute"]'
  const LONG_SHA = 'b'.repeat(64), SHORT_SHA = 'a'.repeat(64)
  // Accents: 12 hits with known saliences; energy: 20 points per second.
  const ACCENTS = [1, 3.5, 6, 8, 9.5, 12, 14.25, 16, 18.5, 21, 24, 27.5].map((time, i) => ({ time, strength: 1, salience: [0.9, 0.2, 0.5, 1.4, 0.3, 0.7, 0.25, 1.1, 0.4, 0.8, 0.6, 0.35][i] }))
  const ENERGY = Array.from({ length: 600 }, (_, i) => ({ time: i / 20, value: Math.round((0.15 + 0.6 * Math.abs(Math.sin(i / 70)) + (i > 320 && i < 480 ? 0.25 : 0)) * 1e4) / 1e4 }))

  const boot = async () => {
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    await PL.page.evaluate(({ ACCENTS, ENERGY, LONG_SHA }) => {
      window.__fake.tm = { calls: [], by: {}, conflict: false }
      const base = window.fakeRest
      const dur = sha => sha === LONG_SHA ? 30 : 5
      // A real grid for the fake map: detected beats as analysed, or a regular grid from Bar 1 at a fixed BPM.
      const grid = (sha, body) => {
        const D = dur(sha), t = body && body.tempo, fixed = t && t.mode === 'fixed' && t.bpm
        if (!fixed) return sha === LONG_SHA
          ? { beats: Array.from({ length: 59 }, (_, i) => (i + 1) * 0.5), downbeats: Array.from({ length: 15 }, (_, i) => i * 2), bars: Array.from({ length: 15 }, (_, i) => i * 2) }
          : { beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5], downbeats: [0, 2, 4], bars: [0, 2, 4] }
        const anchor = body.downbeat && body.downbeat.mode === 'anchor' && Number.isFinite(body.downbeat.anchor_seconds) ? body.downbeat.anchor_seconds : 0
        const step = 60 / t.bpm, beats = []
        for (let k = Math.ceil(-anchor / step); anchor + k * step < D - 1e-9; k++) beats.push(Math.round((anchor + k * step) * 1e6) / 1e6)
        const bars = beats.filter(b => Math.abs(((b - anchor) / step) % 4) < 1e-6 || Math.abs(((b - anchor) / step) % 4) > 4 - 1e-6)
        return { beats, downbeats: bars, bars }
      }
      window.__fake.analyzeExtra = {
        [LONG_SHA]: { key: 'A', mode: 'minor', key_confidence: 0.82, accents: ACCENTS, energy: ENERGY },
        ['a'.repeat(64)]: { key: 'C', mode: 'major', key_confidence: 0.31, accents: [], energy: [] }
      }
      window.fakeRest = async (url, opts = {}) => {
        const out = await base(url, opts)
        const body = opts.body || {}
        if (url === '/music/analyze' && out && out.source_sha256) return { ...out, ...(window.__fake.analyzeExtra[out.source_sha256] || {}) }
        if (url === '/music/map/preview' && out && out.preview) return { ...out, preview: { ...out.preview, ...grid(body.track_sha256, body.value) } }
        if (url === '/music/map/resolve' && out && out.map) { const R = window.__fake.tm.by[body.track_sha256]; const g = grid(body.track_sha256, R && R.exists ? R.body : null)
          // Changed by w39-regress (fixture, not the assertion): the fake map answered bars for every song. The backend's
          // resolver gives a map NO bars while its meter is ambiguous and the artist set none (music_core/resolver.py
          // _resolve_meter "ambiguous" -> bars []; tests/backend/test_music_resolver.py "for meter_status in (ambiguous,
          // unavailable): bars == []"). Since 71de1ed4 (w34-fix item 2) the page numbers the lane from the resolved map's
          // bars, so the untruthful fixture drew bars on an ambiguous meter. The fake now answers as the backend does.
          const ambiguous = (window.__fake.meterOf || {})[body.track_sha256] === 'ambiguous' && !(R && R.exists)
          return { ...out, map: { ...out.map, ...g, ...(ambiguous ? { bars: [], meter: { status: 'ambiguous', beats_per_bar: null, numerator: null, denominator: null, regions: [], confidence: null, source_refs: [] } } : {}) } } }
        return out
      }
    }, { ACCENTS, ENERGY, LONG_SHA })
    await PL.decideNoProject()
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForTimeout(400)
  }
  const pick = async name => {
    await PL.page.evaluate(n => { window.hermesDesktop.selectPaths = async () => ['C:/music/' + n] }, name)
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForSelector(MT + '[aria-label="Timing inspector"]', { timeout: 9000 }).catch(() => {})
    await PL.page.waitForTimeout(700)
  }
  const tmCalls = url => PL.page.evaluate(u => window.__fake.tm.calls.filter(c => c.url === u).length, url)
  const tmLast = url => PL.page.evaluate(u => { const a = window.__fake.tm.calls.filter(c => c.url === u); return a.length ? a[a.length - 1].body : null }, url)
  const waitPreviews = n => PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/map/preview').length >= k, n, { timeout: 5000 }).catch(() => {})
  // The box the page lives in: the window, or the split pane (#page) when PL.frame is set.
  const coVisible = () => PL.page.evaluate(s => {
    const pane = document.getElementById('page').getBoundingClientRect()
    const box = { l: Math.max(0, pane.left), t: Math.max(0, pane.top), r: Math.min(innerWidth, pane.right), b: Math.min(innerHeight, pane.bottom) }
    const foot = document.querySelector('[data-testid="frame-bar"]'); const ft = foot && foot.getClientRects().length ? foot.getBoundingClientRect().top : box.b
    const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } }
    const inside = r => Boolean(r && r.w > 0 && r.h > 0 && r.l >= box.l - 1 && r.r <= box.r + 1 && r.t >= box.t - 1 && r.b <= Math.min(box.b, ft) + 1)
    const wave = R(document.querySelector(s + '[data-testid="mpro-wave"] canvas')), bpm = R(document.querySelector(s + '[data-testid="fmu-aside"] input[aria-label="BPM in beats per minute"]')) /* Changed by w17-ainsp item 2 */
    const aside = R(document.querySelector(s + '[data-testid="fmu-aside"]'))
    const hit = bpm ? document.elementFromPoint(bpm.l + bpm.w / 2, bpm.t + bpm.h / 2) : null
    return { wave, bpm, aside, box: [Math.round(box.l), Math.round(box.t), Math.round(box.r), Math.round(Math.min(box.b, ft))], waveIn: inside(wave), bpmIn: inside(bpm), bpmOnTop: Boolean(hit && hit.matches && hit.matches('input')) }
  }, SH)
  const toBpm = () => PL.page.evaluate(s => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }) }, BPM).then(() => PL.page.waitForTimeout(250))
  const grid = () => PL.page.evaluate(s => {
    const g = document.querySelector(s + '[data-testid="mpro-tgrid"]'); if (!g) return null
    const bar = g.querySelector('.mpro-tg.is-bar'), beat = g.querySelector('.mpro-tg.is-beat')
    const bars = [...g.querySelectorAll('.mpro-tg.is-bar')].map(e => Number(e.dataset.t))
    return { kind: g.dataset.kind, bpm: g.dataset.bpm, beats: Number(g.dataset.beatsDrawn), bars: Number(g.dataset.barsDrawn), barTimes: bars, barStyle: bar ? getComputedStyle(bar).borderLeftStyle : null, beatStyle: beat ? getComputedStyle(beat).borderLeftStyle : null, label: (g.querySelector('[data-testid="mpro-tgrid-label"]') || {}).textContent || '' }
  }, SH)

  // ---- 1. 1600x1000: waveform and Tempo & meter together (R-14) ----
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await boot()
  await pick('long-song.wav')
  // Agent bridge: queue a Music UI action and read its renderer ack (the fake /music/bridge routes).
  const sendAction = (action, payload) => PL.page.evaluate(([action, payload]) => {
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
  // The agent's snapshot is published on a heartbeat: wait for the editor block to show a value instead of a fixed sleep.
  const untilEditor = (key, value, ms = 3000) => PL.page.waitForFunction(([k, v]) => { const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null; return Boolean(st && st.music && st.music.editor && st.music.editor[k] === v) }, [key, value], { timeout: ms }).catch(() => {})
  const ackOf = id => PL.page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 4000 }).then(() => PL.page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
  // p12-aud item 2 (AUD-025): a song opens with no range; the steps that need the old IN 0 -> OUT 20 set it as Hermes does.
  const setRange = async (start, end) => { const id = await sendAction('set_selection', { start, end }); await ackOf(id)
    await PL.page.waitForSelector(SH + '[data-testid="mpro-h-out"]', { timeout: 6000 }) }
  // MUSIC_PARTS=1,3,4,2 (default: all) runs a subset, for counter-checks on an old bundle.
  const PARTS = (process.env.MUSIC_PARTS || '1,3,4,2,5,6,7,8,9,10,11,12,13,14').split(',')
  const part = n => PARTS.includes(String(n))
  if (part(1)) {
  await toBpm()
  const w1 = await coVisible()
  PL.step(w1.waveIn && w1.bpmIn && w1.bpmOnTop, `MUSIC 1600x1000: with the Tempo & meter editor open, the waveform canvas and the BPM field are both fully on screen ${JSON.stringify(w1)}`)
  PL.step(w1.aside && w1.wave && w1.aside.l >= w1.wave.r && w1.aside.w <= 340 && w1.aside.t <= w1.wave.t + 200, `MUSIC 1600x1000: Tempo & meter is a right-hand inspector beside the waveform, <= 340 px (${w1.aside && w1.aside.w} px at x ${w1.aside && w1.aside.l}, waveform ends at x ${w1.wave && w1.wave.r})`)
  PL.step(await PL.page.locator(SH + '[data-testid="mpro-tgrid"]').count() === 0, 'MUSIC: nothing edited yet: no dashed timing grid on the waveform')
  const pv0 = await tmCalls('/music/map/preview')
  await PL.page.fill(BPM, '128'); await waitPreviews(pv0 + 1); await PL.page.waitForTimeout(500)
  const g1 = await grid()
  // p12-audb (AUD-019, charter audio owner decision 1): the grid label names the layer; the BPM is the header tempo's.
  const headG1 = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return q('[data-testid="aud-tempo"]') ? { text: q('[data-testid="aud-tempo"]').textContent, own: q('[data-testid="aud-tempo"]').dataset.own, title: q('[data-testid="aud-tempo"]').title } : null }, SH)
  const pvBody = await tmLast('/music/map/preview')
  const expectBeats = 64, expectBars = 16 // 30 s at 128 BPM from bar 1 at 0: beats 0 .. 29.53 s, a bar every 4 beats
  const solid1 = g1 ? null : await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-marks"]'); const d = m ? [...m.querySelectorAll('.mpro-mk.is-down')].map(e => Number(e.dataset.t)) : []; return { bars: d.length, step: d.length > 1 ? Math.round((d[1] - d[0]) * 1000) / 1000 : null, legend: !!document.querySelector(s + '[data-testid="mpro-tgrid-label"]') } }, SH)
  PL.step((g1 ? g1.kind === 'preview' && g1.bpm === '128' && g1.beats === expectBeats && g1.bars === expectBars && g1.barStyle === 'dashed' && g1.beatStyle === 'dashed' && g1.label.trim() === 'Preview' : solid1.bars === expectBars && solid1.step === 1.875 && !solid1.legend) /* Changed by w17-ainsp item 2; Changed by w18-aedit item 2 (owner audit 2: once saved the artist's timing IS the grid, drawn solid once, no legend; dashed + legend only for the unsaved preview) */ && headG1 && headG1.text === '128 BPM' && headG1.own === 'true', `MUSIC: typing 128 BPM draws the preview as a second, dashed beat/bar grid on the waveform; its 128 is read in the header tempo only; Changed by w18-aedit item 2 (owner audit 2): once saved the 128 BPM bars ARE the one solid grid (no dashed layer, no legend) ${JSON.stringify(solid1)} (${JSON.stringify(g1)}; header ${JSON.stringify(headG1)}; preview body bpm ${pvBody && pvBody.value.tempo.bpm})`)
  PL.step(await PL.page.locator(SH + '[data-testid="ghost-diff"]').count() === 0 && !/Change: Tempo/.test(await PL.page.textContent(SH + '[data-testid="fmu"]')), 'MUSIC: the edit preview is no longer prose ("Change: Tempo 120 → 128 BPM" is gone)')
  const w1b = await coVisible()
  PL.step(w1b.waveIn && w1b.bpmIn, `MUSIC 1600x1000: after the edit the waveform and the BPM field are still both on screen ${JSON.stringify({ wave: w1b.wave, bpm: w1b.bpm })}`)
  await PL.shot('music-r14-preview-1600')
  // Bar 1 on the waveform: drag the flag to about 1.0 s; it snaps to the nearest preview beat (0.9375 s at 128 BPM).
  const b1 = await PL.page.evaluate(s => { const h = document.querySelector(s + '[data-testid="mpro-bar1"]'), w = document.querySelector(s + '[data-testid="mpro-wave"]'); if (!h || !w) return null; const r = h.getBoundingClientRect(), wr = w.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, t: Number(h.dataset.time), wl: wr.left, ww: wr.width, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === h || h.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) } }, SH)
  PL.step(b1 && Math.abs(b1.t) < 1e-6 && b1.hit, `MUSIC: a Bar 1 flag sits on the waveform at bar 1 (${JSON.stringify(b1)})`)
  if (b1) {
    const pv1 = await tmCalls('/music/map/preview')
    await PL.page.mouse.move(b1.x, b1.y); await PL.page.mouse.down(); await PL.page.mouse.move(b1.wl + b1.ww * (1.02 / 30), b1.y, { steps: 6 }); await PL.page.mouse.up()
    await waitPreviews(pv1 + 1); await PL.page.waitForTimeout(500)
    const body = await tmLast('/music/map/preview'), g2 = await grid()
    const b1t = await PL.page.getAttribute(SH + '[data-testid="mpro-bar1"]', 'data-time')
    PL.step(body && body.value.downbeat.mode === 'anchor' && Math.abs(body.value.downbeat.anchor_seconds - 0.9375) < 1e-6 && body.value.tempo.bpm === 128 && g2 && Math.abs(g2.barTimes[0] - 0.9375) < 1e-6 && Math.abs(Number(b1t) - 0.9375) < 0.001, `MUSIC: dragging Bar 1 on the waveform snaps it to the beat at 0.938 s, previews the re-phased grid (first dashed bar ${g2 && g2.barTimes[0]}) and keeps 128 BPM (${JSON.stringify(body && body.value.downbeat)})`)
  }
  await undoAll(); /* Changed by w17-ainsp item 2: Undo of every stored step (was Discard changes) */ await PL.page.waitForTimeout(400)

  }
  if (part(3)) {
  // ---- 3. Show what the analysis knows: key, accents, energy (+ the same values for the agent) ----
  const facts = () => PL.page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    // p12-audb (AUD-019): the key is read once, in the Audio header (aud-key); the toolbar copy (mpro-key) is gone.
    const key = q('[data-testid="aud-key"]'), acc = q('[data-testid="mpro-accents"]'), en = q('[data-testid="mpro-energy"]'), wave = q('[data-testid="mpro-wave"]')
    const ticks = acc ? [...acc.querySelectorAll('.mpro-acc-tick')].map(e => ({ t: Number(e.dataset.t), h: Math.round(e.getBoundingClientRect().height) })) : []
    let inked = 0, cols = 0
    if (en) { const c = en.querySelector('canvas'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; cols = c.width
      for (let x = 0; x < c.width; x++) { for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 40) { inked += 1; break } } }
    const er = en && en.getBoundingClientRect(), wr = wave && wave.getBoundingClientRect()
    return { key: key && { text: key.textContent, sure: key.dataset.sure, color: getComputedStyle(key).color, px: parseFloat(getComputedStyle(key).fontSize), title: key.title }, ticks,
      energy: en ? { points: Number(en.dataset.points), inked, cols, top: Math.round(er.top), h: Math.round(er.height), waveBottom: Math.round(wr.bottom), l: Math.round(er.left), w: Math.round(er.width), wl: Math.round(wr.left), ww: Math.round(wr.width) } : null,
      // Changed by w16-tv item 2 (Tafel 2 MOVED "Accents, Energy -> Lanes menu"; was the mpro-*-toggle checkboxes): the
      // Lanes button names the hidden lanes; a lane is on when it is offered and not hidden.
      toggles: (() => { const b = q('[data-testid="aud-lanes"]'); if (!b) return { acc: null, en: null }; const all = (b.dataset.lanes || '').split(','), off = (b.dataset.hiddenLanes || '').split(','); return { acc: all.includes('accents') ? !off.includes('accents') : null, en: all.includes('energy') ? !off.includes('energy') : null } })() }
  }, SH)
  const lastState = () => PL.page.evaluate(() => { const M = window.__fake.music; return M && M.states.length ? M.states[M.states.length - 1] : null })
  const waitState = pred => PL.page.waitForFunction(p => { const M = window.__fake.music; const s = M && M.states[M.states.length - 1]; return Boolean(s && new Function('s', 'return ' + p)(s)) }, pred, { timeout: 4000 }).catch(() => {})
  // Changed by w18-aedit item 2 (owner audit 3; board 2a): Accents and Energy are off by default; Hermes turns them on (set_layers), the same
  // action the Lanes menu runs, and the screen and the snapshot then show them.
  const off0 = await facts(); const st0 = await lastState()
  PL.step(off0.ticks.length === 0 && off0.energy === null && off0.toggles.acc === false && off0.toggles.en === false && st0 && st0.music && st0.music.layers.accents === false && st0.music.layers.energy === false, `MUSIC w18-aedit: Accents and Energy are off by default, offered in the Lanes menu ${JSON.stringify({ toggles: off0.toggles, layers: st0 && st0.music && st0.music.layers })}`)
  const a0 = await sendAction('set_layers', { accents: true, energy: true }); await ackOf(a0)
  await waitState("s.music && s.music.layers.accents === true && s.music.layers.energy === true")
  let f = await facts()
  PL.step(f.key && f.key.text === 'A minor' && f.key.sure === 'true' && f.key.px >= __typeFloor, `MUSIC: the head row shows the detected key, sure (${JSON.stringify(f.key)})`)
  const tallest = f.ticks.reduce((a, b) => (b.h > a.h ? b : a), { h: 0 }), weakest = f.ticks.reduce((a, b) => (b.h < a.h ? b : a), { h: 99 })
  PL.step(f.ticks.length === 12 && tallest.t === 8 && tallest.h === 28 && weakest.t === 3.5 && weakest.h <= 8 && f.ticks.every(x => x.h >= 4 && x.h <= 28), `MUSIC: 12 accents are ticks on the waveform, height by salience (strongest at 8 s = ${tallest.h} px, weakest at ${weakest.t} s = ${weakest.h} px)`)
  PL.step(f.energy && f.energy.points === 600 && f.energy.inked > f.energy.cols * 0.9 && f.energy.top >= f.energy.waveBottom - 1 && f.energy.h === 32 /* Changed by w16-tv item 2 (DESIGN.md Time view: curve lanes 32 px; was h <= 24) */ && Math.abs(f.energy.l - f.energy.wl) <= 1 && Math.abs(f.energy.w - f.energy.ww) <= 1, `MUSIC: the energy curve is a thin lane directly under the waveform, as wide as it, drawn over ${f.energy && f.energy.inked}/${f.energy && f.energy.cols} columns ${JSON.stringify(f.energy)}`)
  await waitState("s.music && s.music.accents.count === 12")
  let st = await lastState()
  PL.step(st && st.music && JSON.stringify(st.music.key) === JSON.stringify({ name: 'A', mode: 'minor', sure: true }) && st.music.accents.count === 12 && st.music.accents.strongest[0].time === 8 && st.music.accents.strongest[0].level === 1 && st.music.energy.points === 600 && st.music.layers.accents === true && st.music.layers.energy === true, `MUSIC agent parity: the bridge snapshot carries the same key, accents and energy the screen shows ${JSON.stringify(st && st.music)}`)
  await PL.shot('music-facts-1600')
  // Toggle by hand, then by the agent (bridge action set_layers): the same result.
  // Changed by w16-tv item 2 (was the Accents / Energy checkboxes): the same two toggles in the Lanes menu.
  await PL.page.click(SH + '[data-testid="aud-lanes"]'); await PL.page.click('[data-testid="aud-lane-accents"]'); await PL.page.click('[data-testid="aud-lane-energy"]'); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
  f = await facts()
  await waitState("s.music && s.music.layers.accents === false && s.music.layers.energy === false")
  st = await lastState()
  PL.step(f.ticks.length === 0 && f.energy === null && f.toggles.acc === false && f.toggles.en === false && st.music.layers.accents === false && st.music.layers.energy === false, `MUSIC: the Accents and Energy checkboxes hide both layers, and the snapshot says so ${JSON.stringify({ toggles: f.toggles, layers: st.music.layers })}`)
  const a1 = await sendAction('set_layers', { accents: true, energy: true }); const ack1 = await ackOf(a1); await PL.page.waitForTimeout(250)
  f = await facts()
  await waitState("s.music && s.music.layers.accents === true && s.music.layers.energy === true")
  st = await lastState()
  PL.step(ack1 && ack1.ok === true && f.ticks.length === 12 && f.energy && f.toggles.acc === true && f.toggles.en === true && st.music.layers.accents === true, `MUSIC agent parity: set_layers {accents, energy: true} from the agent shows both layers again and ticks the same checkboxes ${JSON.stringify({ ack: ack1, ticks: f.ticks.length, toggles: f.toggles })}`)
  const a2 = await sendAction('set_layers', { accents: false }); const ack2 = await ackOf(a2); await PL.page.waitForTimeout(250)
  f = await facts()
  PL.step(ack2 && ack2.ok === true && JSON.stringify(ack2.applied.layers) === JSON.stringify({ accents: false, energy: true }) && f.ticks.length === 0 && f.energy && f.toggles.acc === false, `MUSIC agent parity: set_layers {accents: false} hides only the accents, exactly like unticking the checkbox ${JSON.stringify(ack2)}`)
  await sendAction('set_layers', { accents: true }); await PL.page.waitForTimeout(800)
  // w7-spur: Energy has a track head; its eye = the Energy checkbox = the agent's set_layers {energy: false}; "+ 1 hidden" at the
  // foot of the head column brings it back, and the waveform keeps its height.
  {
    // Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; was the head's eye, the Energy
    // checkbox and the column foot): the Lanes menu hides Energy and brings it back; the Lanes button names it hidden.
    const eDom = () => PL.page.evaluate(s => ({ energy: !!document.querySelector(s + '[data-testid="mpro-energy"]'), foot: (document.querySelector(s + '[data-testid="aud-lanes"]') || { dataset: {} }).dataset.hiddenLanes || '', toggle: !((document.querySelector(s + '[data-testid="aud-lanes"]') || { dataset: {} }).dataset.hiddenLanes || '').split(',').includes('energy'), waveH: Math.round(document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect().height) }), SH)
    const e0 = await eDom()
    const lane = async () => { await PL.page.click(SH + '[data-testid="aud-lanes"]'); await PL.page.click('[data-testid="aud-lane-energy"]'); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250) }
    await lane()
    const eHand = await eDom()
    await lane()
    const eBack = await eDom()
    const e1 = await sendAction('set_layers', { energy: false }); const eAck = await ackOf(e1); await PL.page.waitForTimeout(250)
    const eAgent = await eDom()
    await sendAction('set_layers', { energy: true }); await PL.page.waitForTimeout(400)
    PL.step(e0.energy && !eHand.energy && eHand.toggle === false && eHand.foot === 'energy' && eBack.energy && eBack.toggle === true && !eBack.foot && eAck && eAck.ok === true && JSON.stringify(eAgent) === JSON.stringify(eHand) && eBack.waveH === e0.waveH && eHand.waveH >= e0.waveH /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220): a hidden lane's room goes to the waveform, it comes back with the lane */,
      `MUSIC w7-spur: Energy's eye hides the lane and unticks Energy ("${eHand.foot}" at the column foot brings it back); the agent's set_layers {energy: false} gives the same DOM ${JSON.stringify(eAgent)}; waveform ${e0.waveH} px throughout`)
  }
  // A weak major/minor decision is shown as unsure, and looks different.
  await pick('night-drive.wav')
  const fu = await facts()
  await waitState("s.music && s.music.key && s.music.key.sure === false")
  st = await lastState()
  PL.step(fu.key && fu.key.text === 'C major?' && fu.key.title === 'Key · unsure' /* Changed by w18-aedit2 item 5 (task: the key's unsure uses the tempo's convention "120? BPM": "C major?", tooltip "Key · unsure"; was 'C major · unsure') */ /* Changed by p13-aud item 3 (AUD-061; was 'C major · unsure'): no word behind the key, dimmer colour + title; Changed by w18-aedit item 5 (owner audit 9: the Key row says "unsure" in text below the sure threshold) */ && fu.key.sure === 'false' && fu.key.color !== f.key.color && /unsure/.test(fu.key.title) && st.music.key.sure === false && fu.ticks.length === 0 && fu.energy === null && fu.toggles.acc === null, `MUSIC: a low-confidence key reads "unsure" in a dimmer colour (no false certainty); a track without accents/energy shows neither lane nor checkbox ${JSON.stringify({ key: fu.key, was: f.key && f.key.color, agent: st.music.key })}`)
  // Every snapshot the module published passes the real backend validator (with the new "music" block).
  { const PYM = process.env.HERMES_PYTHON || 'python'
    const dump = PL.path.join(process.env.TMPDIR || '.', 'music-section-states.json')
    PL.fs.writeFileSync(dump, JSON.stringify(await PL.page.evaluate(() => window.__fake.music.states)))
    const r = require('child_process').spawnSync(PYM, ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('mb', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
d = json.load(open(sys.argv[2], encoding='utf-8')); bad = []
for i, s in enumerate(d):
    try: m._validate_state(s)
    except Exception as e: bad.append(f'state {i}: {e}')
print(json.dumps({'states': len(d), 'with_music': sum(1 for s in d if 'music' in s), 'bad': bad[:5]}))
`, PL.path.join(PL.builderRoot, 'backend/film-suite/dashboard/music_bridge.py'), dump], { encoding: 'utf8' })
    let v = null; try { v = JSON.parse(r.stdout.trim().split('\n').pop()) } catch { v = null }
    PL.step(v && v.bad.length === 0 && v.with_music >= 5, 'MUSIC: the real music_bridge validator accepts every snapshot, including the new music block: ' + (v ? JSON.stringify(v) : r.stderr.slice(0, 300))) }

  }
  if (part(4)) {
  // ---- 4. R-15 + R-16: the tempo editor at pro density (1600x1000) ----
  if ((await PL.page.textContent(SH + '[data-testid="fmu-track"]').catch(() => '')) !== 'long-song.wav') await pick('long-song.wav')
  await PL.page.waitForSelector(BPM, { timeout: 9000 }).catch(() => {}); await openSecs(); await PL.page.locator(BPM).scrollIntoViewIfNeeded().catch(() => {})
  const pv5 = await tmCalls('/music/map/preview'), putStart = await putN()
  await PL.page.fill(BPM, '128'); await waitPreviews(pv5 + 1); await PL.page.waitForTimeout(500)
  const dens = await PL.page.evaluate(s => {
    const insp = document.querySelector(s + '[data-testid="fmu-aside"]'), accent = 'rgb(217, 174, 107)' // Changed by w17-ainsp item 2: the three timing sections
    const R = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } }
    const look = b => { const c = getComputedStyle(b); return { bg: c.backgroundColor, bd: c.borderTopColor, fw: c.fontWeight } }
    const pressed = [...insp.querySelectorAll('.mti button[aria-pressed="true"]')].map(b => ({ t: b.textContent, ...look(b) }))
    const off = [...insp.querySelectorAll('.mti button[aria-pressed="false"]')].map(look)
    const filled = [...document.querySelectorAll(s + '[data-testid="fmu"] button')].filter(b => b.getClientRects().length && (b.classList.contains('fw-btn-primary') || getComputedStyle(b).backgroundColor === accent)).map(b => b.textContent)
    const bpm = insp.querySelector('input[aria-label="BPM in beats per minute"]'), ch = (() => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(bpm).font; return c.measureText('0').width })()
    const half = insp.querySelector('button[aria-label^="Half tempo"]'), dbl = insp.querySelector('button[aria-label^="Double tempo"]')
    const sels = [...insp.querySelectorAll('[data-blk="meter"] .mti select')].map(e => ({ aria: e.getAttribute('aria-label'), ...R(e), value: e.value }))
    return { pressed, offSample: off[0], filled, bpm: { ...R(bpm), ch: Math.round(R(bpm).w / ch * 10) / 10 }, half: { ...R(half), text: half.textContent, title: half.title }, dbl: { ...R(dbl), text: dbl.textContent, title: dbl.title }, sels, textInputs: insp.querySelectorAll('.mti input[type="text"],.mti input:not([type])').length, bpmB: Math.round(bpm.getBoundingClientRect().bottom) }
  }, SH)
  PL.step(dens.pressed.length >= 2 /* Changed by w17-ainsp item 2: Tempo mode is a select on Tafel 2, so Meter and Bar 1 are the segmented groups */ && dens.pressed.every(p => p.bg !== 'rgb(217, 174, 107)' && p.bd !== 'rgb(217, 174, 107)' && p.bg !== dens.offSample.bg /* look A: the neutral fill (DESIGN.md Segmented control), no weight rule */) && JSON.stringify(dens.filled) === '["Use in Cut"]' /* Changed by w17-ainsp item 2 (AUD-024: the page's one primary is Use in Cut; was Save) */, `R-15: selected segments use the neutral selected style (no gold), differ from unselected in fill/border + weight; Use in Cut is the only primary ${JSON.stringify({ pressed: dens.pressed.map(p => p.t + ' ' + p.bg + ' ' + p.bd), off: dens.offSample, filled: dens.filled })}`)
  PL.step(dens.bpm.w <= 96 && dens.bpm.ch <= 11 && dens.half.text === '×½' /* Changed by w17-ainsp item 2: Tafel 2 tempoBody writes ×½ (fs-music5 was ×1/2) */ && dens.dbl.text === '×2' && /^Half tempo: 64 BPM( |$)/.test(dens.half.title) && /^Double tempo: 256 BPM( |$)/.test(dens.dbl.title) && dens.half.w <= 48 && dens.dbl.w <= 48 && dens.half.t >= dens.bpmB && dens.half.t - dens.bpmB <= 12 && dens.half.h >= 24, `R-16: the BPM field is sized to its content (${dens.bpm.w} px = ${dens.bpm.ch} ch); the Fix row right under it holds compact ×½ / ×2 buttons (Tafel 2 tempoBody: BPM row, then Fix row) whose tooltips show the result for 128 (${dens.half.title}; ${dens.dbl.title})`)
  PL.step(dens.sels.length === 2 && dens.sels.every(x => x.w <= 72 && x.h >= 24) && Math.abs(dens.sels[0].t - dens.sels[1].t) <= 2 && dens.textInputs === 3 /* Changed by w17-ainsp item 2: Tafel 2 adds the Grid ms field */, `R-16: beats per bar and note value are selects in one row (${JSON.stringify(dens.sels)}); only BPM, Grid and Bar 1 are typed fields`)
  const pv6 = await tmCalls('/music/map/preview')
  await PL.page.click(MT + 'button[aria-label^="Double tempo"]'); await waitPreviews(pv6 + 1); await PL.page.waitForTimeout(400)
  const dblBody = await tmLast('/music/map/preview')
  PL.step(dblBody && dblBody.value.tempo.bpm === 256 && (await PL.page.inputValue(BPM)) === '256' && /^Half tempo: 128 BPM( |$)/.test(await PL.page.getAttribute(MT + 'button[aria-label^="Half tempo"]', 'title')), `R-16: ×2 acts on the edited value (128 → 256, not the detected 120 → 240) and the field follows (${await PL.page.inputValue(BPM)})`)
  await PL.page.selectOption(MT + 'select[aria-label="Beats per bar"]', '3'); await PL.page.waitForTimeout(500)
  const mBody = await tmLast('/music/map/preview')
  PL.step(mBody && mBody.value.meter.mode === 'fixed' && mBody.value.meter.numerator === 3 && mBody.value.meter.denominator === 4 && mBody.value.meter.confirmed_by_artist === true, `R-16: picking 3 in the Beats per bar select sets a fixed 3/4 meter in one step ${JSON.stringify(mBody && mBody.value.meter)}`)
  // P9: nothing typed is lost on a module switch (Music -> Shoot -> Music).
  await PL.page.click('[data-seg="shoot"]'); await PL.page.waitForTimeout(400); await PL.page.click('[data-seg="music"]'); await PL.page.waitForTimeout(600)
  PL.step((await PL.page.inputValue(BPM)) === '256' && (await PL.page.inputValue(MT + 'select[aria-label="Beats per bar"]')) === '3' && await PL.page.waitForFunction(s => (document.querySelector(s + '[data-testid="fmu-timing-state"]') || {}).textContent === 'Saved', SH, { timeout: 6000 }).then(() => true, () => false), 'P9: Music → Shoot → Music keeps 256 BPM, 3 beats per bar, stored ("Saved"; Changed by w17-ainsp item 2, was "Unsaved changes")')
  // One step to save: no confirm button between the edit and Save, and Save carries the guard.
  // Changed by w17-ainsp item 2: no Save: each of the three edits (128, ×2, meter 3) is one PUT with the stored revision guard.
  await PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length >= k, putStart + 3, { timeout: 8000 }).catch(() => {})
  const put = await PL.page.evaluate(() => { const a = window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT'); return { n: a.length, revs: a.map(c => c.body.expected_revision), body: a.length ? a[a.length - 1].body : null } })
  const put0 = putStart
  PL.step(put.n === put0 + 3 && put.revs.slice(-3).every((r, i, x) => i === 0 || r === x[i - 1] + 1) && put.body.value.tempo.bpm === 256 && put.body.value.tempo.confirmed_by_artist === true && put.body.value.meter.confirmed_by_artist === true && (await PL.page.textContent(SH + '[data-testid="fmu-timing-state"]')) === 'Saved', `R-15: every edit is stored at once (3 edits = 3 PUTs, consecutive revisions ${JSON.stringify(put.revs)}); the last PUT carries both values as yours ${JSON.stringify({ rev: put.body && put.body.expected_revision, bpm: put.body && put.body.value.tempo.bpm, t: put.body && put.body.value.tempo.confirmed_by_artist, m: put.body && put.body.value.meter.confirmed_by_artist })}`)
  await PL.shot('music-r15-editor-1600')
  // Reset returns to detected and clears "yours".
  const pv7 = await tmCalls('/music/map/preview')
  await PL.page.click(MT + 'button[aria-label="Reset to detected tempo"]'); await waitPreviews(pv7 + 1); await PL.page.waitForTimeout(400)
  const rBody = await tmLast('/music/map/preview')
  PL.step(rBody && rBody.value.tempo.mode === 'inherit' && rBody.value.tempo.bpm === null && rBody.value.tempo.confirmed_by_artist === false && (await PL.page.inputValue(BPM)) === '', `R-15: Reset returns the tempo to detected (mode inherit, not yours) ${JSON.stringify(rBody && rBody.value.tempo)}`)
  await undoAll(); /* Changed by w17-ainsp item 2: Undo of every stored step (was Discard changes) */ await PL.page.waitForTimeout(300)

  }
  if (part(2)) {
  // ---- 2. 496x790 split pane: the editor below a still-visible waveform ----
  PL.frame = { w: 496, h: 790 }
  await PL.page.setViewportSize({ width: 496 + 960, height: 790 })
  await boot()
  await pick('long-song.wav')
  await toBpm()
  const n1 = await coVisible()
  PL.step(n1.waveIn && n1.bpmIn && n1.bpmOnTop && n1.wave && n1.bpm.t >= n1.wave.b + 8 && n1.aside.w <= 496, `MUSIC 496x790: the BPM field scrolled into view sits below a still-visible waveform ${JSON.stringify(n1)}`)
  const pvN = await tmCalls('/music/map/preview')
  await PL.page.fill(BPM, '128'); await waitPreviews(pvN + 1); await PL.page.waitForTimeout(500)
  const gN = await grid(); const n2 = await coVisible()
  PL.step(gN && ['preview', 'saved'].includes(gN.kind) /* Changed by w17-ainsp item 2 */ && gN.bars === 16 && gN.barStyle === 'dashed' && n2.waveIn && n2.bpmIn || (!gN && n2.waveIn && n2.bpmIn && await PL.page.evaluate(s => (n => n >= 2 && n === document.querySelectorAll(s + '[data-testid="aud-bar-n"]').length)(document.querySelectorAll(s + '[data-testid="mpro-marks"] .mpro-mk.is-down').length), SH)) /* Changed by w25-audio2 item 1 (Audio board 2, deliberate: bar lines stand where the Bars lane numbers stand; was all 16 bars) */ /* Changed by w18-aedit item 2: once saved the 128 BPM bars are the one solid grid */, `MUSIC 496x790: 128 BPM draws the dashed preview grid on the visible waveform ${JSON.stringify({ g: gN && { bars: gN.bars, beats: gN.beats }, wave: n2.wave, bpm: n2.bpm })}`)
  const nh = await PL.noHScroll()
  PL.step(nh.scroll && nh.page, `MUSIC 496x790: no horizontal scroll with the editor open ${JSON.stringify(nh.offenders)}`)
  { const row = await PL.page.evaluate(s => { const pane = document.getElementById('page').getBoundingClientRect(); const insp = document.querySelector(s + '[aria-label="Timing inspector"]')
      const out = [...insp.querySelectorAll('button, input, select')].filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent).slice(0, 24), l: Math.round(r.left), r: Math.round(r.right), clipped: e.scrollWidth > e.clientWidth + 1 } }).filter(x => x.l < pane.left - 1 || x.r > pane.right + 1 || x.clipped)
      const half = insp.querySelector('button[aria-label^="Half tempo"]').getBoundingClientRect(), bpm = insp.querySelector('input[aria-label="BPM in beats per minute"]').getBoundingClientRect()
      return { out, sameRow: half.top >= bpm.bottom && half.top - bpm.bottom <= 12 /* Changed by w17-ainsp item 2: the Fix row right under BPM (Tafel 2) */ } }, SH)
    PL.step(row.out.length === 0 && row.sameRow, `MUSIC 496x790: every inspector control is inside the pane and unclipped; the Fix row (×½, ×2) sits right under BPM ${JSON.stringify(row)}`) }
  await PL.shot('music-r14-preview-496')
  }
  // ---- 5. R-17 / R-18 / R-29: one truthful status, short titles, a short empty state ----
  if (part(5)) {
    const words = s => s.trim().split(/\s+/).filter(Boolean).length
    // Map unavailable (the map routes fail): no second sentence, one "Read tempo again" action, the toolbar says "detected (unsure)".
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot()
    await PL.page.evaluate(() => { window.__fake.tm = null })
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForSelector(SH + '[data-testid="mpro-facts"]', { timeout: 9000 }).catch(() => {}); await PL.page.waitForTimeout(900)
    const un = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const root = q('[data-testid="fmu"]')
      return { text: root.innerText, map: !!q('[data-testid="fmu-map"]'), retry: [...root.querySelectorAll('[data-testid="fmu-map-retry"]')].map(b => b.textContent), analyse: !!q('[data-testid="mpro-analyse"]'), tempo: q('[data-testid="aud-tempo"]') ? { text: q('[data-testid="aud-tempo"]').textContent, own: q('[data-testid="aud-tempo"]').dataset.own, title: q('[data-testid="aud-tempo"]').title } : null, low: (q('[data-testid="mpro-lowconf"]') || {}).textContent, toolbarTempo: q('[data-testid="mpro-tempo"]') !== null } }, SH)
    PL.step(!un.map && !/unavailable/i.test(un.text) && !/only tempo and meter edits need them/.test(un.text) && JSON.stringify(un.retry) === '["Read tempo again"]' && !un.analyse && un.tempo && un.tempo.text === '120? BPM' && un.tempo.own === 'false' && /^Detected tempo · unsure · low confidence/.test(un.tempo.title) && !un.toolbarTempo && un.low === undefined /* Changed by p13-aud item 3 (AUD-061; was: '120 BPM' + toolbar '(unsure)'): the number carries the one mark */, `R-17: with tempo & meter unreadable the module says one thing: the header's detected "${un.tempo && un.tempo.text}" ("${un.tempo && un.tempo.title}") ${un.low} and one "Read tempo again" (no "unavailable" sentence beside a working grid, no second Retry/Re-analyse) ${JSON.stringify({ retry: un.retry, analyse: un.analyse })}`)
    await PL.page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    await PL.page.click(SH + '[data-testid="fmu-map-retry"]'); await PL.page.waitForSelector(MT + '[aria-label="Timing inspector"]', { timeout: 6000 }).catch(() => {}); await PL.page.waitForTimeout(500)
    // Changed by w17-ainsp item 1: Re-analyse lives in the inspector's Analysis section (collapsed once analysed): open it.
    if (!(await PL.page.$(SH + '[data-blk="analysis"] .fw-sec-b'))) { const hh = await PL.page.$(SH + '[data-blk="analysis"] .fw-sec-h'); if (hh) { await hh.click(); await PL.page.waitForSelector(SH + '[data-blk="analysis"] .fw-sec-b', { timeout: 4000 }).catch(() => {}) } }
    const back = await PL.page.evaluate(s => ({ retry: !!document.querySelector(s + '[data-testid="fmu-map-retry"]'), analyse: !!document.querySelector(s + '[data-testid="mpro-analyse"]'), insp: !!document.querySelector(s + '[aria-label="Timing inspector"]'), tempo: (document.querySelector(s + '[data-testid="aud-tempo"]') || {}).textContent, toolbarTempo: document.querySelector(s + '[data-testid="mpro-tempo"]') !== null }), SH)
    PL.step(!back.retry && back.analyse && back.insp && back.tempo === '120? BPM' /* Changed by p13-aud item 3 (was '120 BPM') */ && !back.toolbarTempo && await tmCalls('/music/map/resolve') >= 1, `R-17: "Read tempo again" reads them (map resolved), the editor opens and the button turns back into Re-analyse ${JSON.stringify(back)}`)
    // R-18: no permanent hint line; handle and section titles are short labels with the shortcut.
    // p12-aud item 2 (AUD-025, charter audio owner decision 4): opening a song sets no range; the step sets IN 0 -> OUT 20
    // the way Hermes does (bridge set_selection), then reads the IN/OUT titles as before.
    await setRange(0, 20)
    // R-18: no permanent hint line; handle and section titles are short labels with the shortcut.
    const t = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x)
      const long = [...document.querySelectorAll(s + '[data-testid="fmu"] [title]')].map(e => e.getAttribute('title')).filter(x => x.trim().split(/\s+/).length > 8)
      return { state: !!q('[data-testid="fmu-state"]'), hIn: q('[data-testid="mpro-h-in"]').title, hOut: q('[data-testid="mpro-h-out"]').title, sec: [...document.querySelectorAll(s + '[data-testid="mpro-section"]')].map(e => e.title), long } }, SH)
    PL.step(!t.state && t.hIn === 'IN (I)' && t.hOut === 'OUT (O)' && t.sec[0] === 'Intro · 0:00.000' /* Changed by w18-amapd D2: every part title is "<Name> · m:ss.mmm" (was 'Intro · 0:00') */ && t.sec.every(x => words(x) <= 3 && /^\S+ · \d+:\d{2}\.\d{3}$/.test(x)) && t.long.length === 0, `R-18: no permanent hint line; IN/OUT titles "${t.hIn}" / "${t.hOut}", sections "${t.sec.join('", "')}"; no title in Music is longer than 8 words ${JSON.stringify(t.long)}`)
    // R-29: the empty state is a short heading plus one action, no paragraph, no second hint in the header.
    await boot()
    const e = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const card = q('[data-testid="fmu-empty"]')
      return { h: (card.querySelector('h2') || {}).textContent, p: card.querySelectorAll('p').length, buttons: [...card.querySelectorAll('button')].map(b => b.textContent), chooses: document.querySelectorAll(s + '[data-testid="fmu-choose"]').length, head: q('[data-testid="fmu-controls"]').innerText.trim(), state: !!q('[data-testid="fmu-state"]') } }, SH)
    // AUD-055: the empty state has no heading, no paragraph and no file picker (was one "Choose track…" action); songs arrive from Media.
    PL.step(e.h === undefined && e.p === 0 && e.buttons.length === 0 && e.chooses === 0 && !e.state && !/stays on this desktop|No track/.test(e.head), `R-29/AUD-055: the empty state shows no prose and no file picker, and the header holds no hint ${JSON.stringify(e)}`)
    await PL.shot('music-empty-1600')
    PL.frame = { w: 496, h: 790 }; await PL.page.setViewportSize({ width: 496 + 960, height: 790 }); await boot()
    // AUD-055: the empty surface (the drop target; no Choose any more) is on screen.
    const en = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fmu-empty"]'); const r = b.getBoundingClientRect(); const pane = document.getElementById('page').getBoundingClientRect(); return { inside: r.left >= pane.left && r.right <= pane.right && r.bottom <= pane.bottom, h: Math.round(r.height) } }, SH)
    PL.step(en.inside && en.h >= 28, `R-29 496x790: the empty Audio surface is on screen ${JSON.stringify(en)}`)
    await PL.shot('music-empty-496')
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
  // ---- 6. P8 keys inside Music: Space, I / O, ←/→ (Shift: beat), F, and the same actions for the agent ----
  if (part(6)) {
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot(); await pick('long-song.wav')
    const st6 = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const ph = q('[data-testid="mpro-ruler"]')
      // fs-music4 (spec change, L5-02): Space plays the song from the playhead, so its state is the Song button's.
      return { ph: ph ? Number(ph.getAttribute('aria-valuenow')) : null, inT: (q('[data-testid="mpro-in"]') || {}).value, outT: (q('[data-testid="mpro-out"]') || {}).value, play: (q('[data-testid="mpro-play-song"]') || {}).getAttribute?.('aria-pressed'), focus: document.activeElement && (document.activeElement.getAttribute('data-testid') || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName) } }, SH)
    // The artist's path: click on the waveform (focus stays on the page), then the keys act on the module.
    const wave = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { x: r.left + r.width * 0.4, y: r.top + r.height / 2 } }, SH)
    await PL.page.mouse.click(wave.x, wave.y); await PL.page.waitForTimeout(300)
    // Seek to 8.000 by the agent (seek), then step with the keys.
    const a0 = await sendAction('seek', { position: 8 }); await ackOf(a0); await PL.page.waitForTimeout(250)
    const k0 = await st6()
    await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(150); const k1 = await st6()
    await PL.page.keyboard.press('Shift+ArrowRight'); await PL.page.waitForTimeout(150); const k2 = await st6()
    await PL.page.keyboard.press('Shift+ArrowLeft'); await PL.page.waitForTimeout(150); const k3 = await st6()
    PL.step(Math.abs(k0.ph - 8) < 1e-6 && Math.abs(k1.ph - (8 + 1 / 24)) < 1e-4 && Math.abs(k2.ph - 8.5) < 1e-6 && Math.abs(k3.ph - 8) < 1e-6, `P8: → moves one frame (8.000 → ${k1.ph.toFixed(4)} = 8 + 1/24), Shift+→ to the next beat (${k2.ph}), Shift+← back to the previous beat (${k3.ph})`)
    await PL.page.keyboard.press('i'); await PL.page.waitForTimeout(200); const kI = await st6()
    const a1 = await sendAction('seek', { position: 21.5 }); await ackOf(a1); await PL.page.waitForTimeout(200)
    await PL.page.keyboard.press('o'); await PL.page.waitForTimeout(250); const kO = await st6()
    PL.step(kI.inT === '0:08.000' && kO.outT === '0:21.500' && kO.inT === '0:08.000', `P8: I sets IN at the playhead (${kI.inT}), O sets OUT at the playhead (${kO.outT})`)
    const v0 = await PL.page.evaluate(s => ({ whole: document.querySelector(s + '[data-testid="mpro-whole"]').getAttribute('aria-disabled') === 'true' }), SH) /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */
    await PL.page.keyboard.press('f'); await PL.page.waitForTimeout(300)
    const v1 = await PL.page.evaluate(s => ({ whole: document.querySelector(s + '[data-testid="mpro-whole"]').getAttribute('aria-disabled') === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */, rl: [...document.querySelectorAll(s + '[data-testid="mpro-rl"]')].map(e => e.textContent) }), SH)
    PL.step(v0.whole === true && v1.whole === false && !v1.rl.includes('0:00') && v1.rl.some(t => /^0:(0[89]|1\d|2[01])/.test(t)), `P8: F fits the view to the selection, as "Fit selection" does (whole song no longer in view; ruler ${v1.rl.slice(0, 4).join(' ')} …)`)
    await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(500); const sp1 = await st6()
    await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(300); const sp2 = await st6()
    PL.step(sp1.play === 'true' && sp2.play === 'false', `P8: Space plays and pauses (${sp1.play} → ${sp2.play})`)
    // Typing never fires a shortcut: an "i" or Space in the BPM field stays in the field.
    await PL.page.click(BPM); await PL.page.fill(BPM, ''); await PL.page.keyboard.type('1i0 ')
    const typed = await st6(); const bpmVal = await PL.page.inputValue(BPM)
    PL.step(bpmVal === '1i0 ' && typed.inT === '0:08.000' && typed.play === 'false', `P8: keys typed into a field stay in the field ("${bpmVal}", IN unchanged ${typed.inT}, not playing)`)
    await PL.page.fill(BPM, ''); await PL.page.keyboard.press('Tab')
    const tt = await PL.page.evaluate(s => ({ inT: document.querySelector(s + '[data-testid="mpro-h-in"]').title, inK: document.querySelector(s + '[data-testid="mpro-h-in"]').getAttribute('aria-keyshortcuts'), fit: document.querySelector(s + '[data-testid="mpro-fit"]').title, play: document.querySelector(s + '[data-testid="mpro-play-song"]').title, ph: document.querySelector(s + '[data-testid="mpro-ruler"]').title }), SH)
    PL.step(tt.inT === 'IN (I)' && tt.inK === 'I' && /\(Shift\+Z\)$/.test(tt.fit) /* Changed by w16-tv (Tafel 2a tool row / transport; DESIGN.md Time view) */ && /\(Space\)/.test(tt.play) && /←\/→ frame, Shift beat/.test(tt.ph), `P8: every shortcut is in its control's tooltip ${JSON.stringify(tt)}`)
    // Agent parity: mark_in / mark_out / fit_selection do what I / O / F do.
    const a2 = await sendAction('seek', { position: 4 }); await ackOf(a2); await PL.page.waitForTimeout(200)
    const a3 = await sendAction('mark_in', {}); const ack3 = await ackOf(a3)
    const a4 = await sendAction('seek', { position: 14 }); await ackOf(a4)
    const a5 = await sendAction('mark_out', {}); const ack5 = await ackOf(a5)
    const a6 = await sendAction('fit_selection', {}); const ack6 = await ackOf(a6); await PL.page.waitForTimeout(300)
    const ag = await st6()
    PL.step(ack3 && ack3.ok && ack5 && ack5.ok && ack6 && ack6.ok && ag.inT === '0:04.000' && ag.outT === '0:14.000' && ack5.applied.selection.start === 4 && ack5.applied.selection.end === 14 && JSON.stringify(ack6.applied.fit) === JSON.stringify({ start: 4, end: 14 }), `P8 agent parity: mark_in / mark_out / fit_selection give the same IN/OUT and view as I / O / F ${JSON.stringify({ in: ag.inT, out: ag.outT, ack5: ack5 && ack5.applied, ack6: ack6 && ack6.applied })}`)
    await PL.shot('music-keys-1600')
  }
  // ---- 7. fs-beat S2: ONE tempo trust word (head = inspector = bridge), dashed "unsure" grid, engine named ----
  if (part(7)) {
    const T = { bpm: 120, source: 'signal', candidates: [{ bpm: 120, relation: 'none', source: 'signal', confidence: 0.9, selected_for_grid: true }] }
    const CASES = [
      { id: 'sure', tempo: { ...T, confidence: 0.9, status: 'fixed', reason: 'steady' }, meter: { value: 4, status: 'fixed' }, engine: { id: 'beat_this', decoder: 'minimal' }, want: 'sure' },
      // Today's contradiction (film-suite-page-live.cjs:574 / :585): analysis 0.35, evidence candidate 0.9.
      { id: 'unsure', tempo: { ...T, confidence: 0.35, status: 'fixed' }, meter: { value: 4, status: 'fixed' }, engine: { id: 'beat_this', decoder: 'minimal' }, want: 'unsure' },
      { id: 'varies', tempo: { ...T, confidence: 0.481, status: 'variable', reason: 'tempo_changes' }, meter: { value: null, status: 'ambiguous', candidates: [{ value: 4, label: 'signal_candidate' }] }, engine: { id: 'beat_this', decoder: 'minimal' }, want: 'varies', reason: 'tempo changes' },
      // Catalogue: status ambiguous, evidence candidate confidence 0.
      { id: 'catalogue', tempo: { ...T, confidence: 1, status: 'ambiguous', source: 'recording_catalog' }, meter: { value: 4, status: 'fixed' }, engine: { id: 'beat_this', decoder: 'minimal' }, evidenceConf: 0, want: 'unsure' },
      { id: 'fallback', tempo: { ...T, confidence: 0.9, status: 'fixed', reason: 'steady' }, meter: { value: 4, status: 'fixed' }, engine: { id: 'librosa_v6', decoder: null, fallback_reason: 'not_installed' }, want: 'sure' }
    ]
    const setCase = c => PL.page.evaluate(({ c, LONG_SHA }) => {
      window.__fake.analyzeExtra[LONG_SHA] = { ...window.__fake.analyzeExtra[LONG_SHA], tempo_global: c.tempo, meter: c.meter, engine: c.engine }
      window.__fake.meterOf = { ...(window.__fake.meterOf || {}), [LONG_SHA]: c.meter.status }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const out = await prev(url, opts)
        if (url === '/music/evidence/read' && out && out.evidence && c.evidenceConf !== undefined) {
          const tempo = out.evidence.families.tempo
          return { ...out, evidence: { ...out.evidence, families: { ...out.evidence.families, tempo: { ...tempo, status: 'ambiguous', candidates: tempo.candidates.map(r => ({ ...r, confidence: c.evidenceConf })) } } } }
        }
        return out }
    }, { c, LONG_SHA })
    const read = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x)
      const lc = q('[data-testid="mpro-lowconf"]'), tempo = q('[data-testid="aud-tempo"]') // p12-audb: the one tempo readout (header)
      // Changed by p13-aud item 3 (AUD-061; was: the toolbar word mpro-lowconf): the header's number carries the mark
      // ("120? BPM"); its word is data-trust, the toolbar word is gone on the Audio page (asserted below).
      const head = lc ? 'toolbar-word' : tempo ? (/\? BPM$/.test(tempo.textContent) ? tempo.dataset.trust : /^\d+(\.\d)? BPM$/.test(tempo.textContent) ? 'sure' : tempo.textContent) : 'none'
      // Changed by w17-ainsp item 2 (AUD-009 "one mark at the tempo"): the Tempo section carries the trust word (data-trust);
      // at most one unsure mark, and exactly none when the word is sure.
      const tp = document.querySelector(s + '[data-testid="fmu-aside"] [data-part="tempo"]')
      const marks = [...document.querySelectorAll(s + '[data-testid="fmu-aside"] [data-testid="mti-unsure"]')].length
      const words = tp && tp.dataset.trust ? [tp.dataset.trust] : []
      const other = tp && tp.dataset.trust === 'sure' ? marks : marks > 1 ? marks : 0
      // Changed by w17-ainsp item 1: the engine fact is the Analysis section's head value (mpro-engine-fact), its reason in the tooltip.
      const down = q('.mpro-mk.is-down'), engEl = q('[data-testid="mpro-engine-fact"]'), eng = engEl ? { textContent: engEl.textContent, title: engEl.title } : q('[data-testid="mpro-engine"]')
      const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null
      return { head, headText: tempo ? tempo.textContent : '', headTitle: (tempo || {}).title || '', tempoTitle: (tempo || {}).title || '', insp: words.length === 1 ? words[0] : JSON.stringify(words), sureWords: other,
        down: down ? { style: getComputedStyle(down).borderLeftStyle, cls: down.className, title: down.title, audio: Boolean(down.closest('.mpro.is-audio')) } : null, engine: eng ? eng.textContent : null, engineTitle: eng ? eng.title : null,
        nobars: (q('[data-testid="mpro-nobars"]') || {}).textContent || null,
        meter: (q('[data-testid="aud-file-facts"]') || {}).textContent, /* Changed by w16-tv (Tafel 2a tool row / transport; DESIGN.md Time view) */ bridge: st && st.music ? st.music.tempo || null : null }
    }, SH)
    for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      for (const c of CASES) {
        if (size.frame && !['sure', 'unsure', 'varies'].includes(c.id)) continue
        PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
        await boot(); await setCase(c); await pick('long-song.wav'); await PL.page.waitForTimeout(400)
        const r = await read()
        const at = `${size.w}x${size.h} ${c.id}`
        PL.step(r.head === c.want && r.insp === c.want && (c.want === 'sure' || r.sureWords === 0), `S2 ${at}: the head word equals the inspector word ("${r.head}" / "${r.insp}", want "${c.want}"; no stray "sure": ${r.sureWords}) ${JSON.stringify({ headText: r.headText })}`)
        if (!size.frame) {
          PL.step(r.bridge && r.bridge.word === c.want && r.bridge.engine === c.engine.id && r.bridge.decoder === (c.engine.decoder || null) && r.bridge.status === c.tempo.status && r.bridge.meter_status === c.meter.status, `S2 ${at} agent parity: the bridge snapshot carries the same word, engine, decoder and status ${JSON.stringify(r.bridge)}`)
          const unsureGrid = c.want !== 'sure' || c.meter.status !== 'fixed'
          // Changed by w20-song (AUD-132, Tafel 2a "no dashed lines" on Audio Edit): an unsure bar line on the Audio page is solid,
          // still marked (class is-unsure, title 'Bar · unsure'); elsewhere it stays dashed.
          // Changed by owner run 192 (AUD-155, w30-fix3 item 5): with the meter ambiguous no bars are drawn; the ruler says
          // 'Beats only · meter unsure' instead (Logic shows no bars without a time signature).
          if (c.meter.status === 'ambiguous') PL.step(!r.down && r.nobars === 'Beats only · meter unsure', `S2 ${at}: an ambiguous meter draws no bars and says why ${JSON.stringify({ down: r.down, nobars: r.nobars })}`)
          else PL.step(r.down && (unsureGrid ? (r.down.audio ? r.down.style !== 'dashed' && r.down.style !== 'dotted' : r.down.style === 'dashed') && /is-unsure/.test(r.down.cls) && r.down.title === 'Bar · unsure' : r.down.style !== 'dashed' && !/is-unsure/.test(r.down.cls)), `S2 ${at}: the bar grid is ${unsureGrid ? 'marked unsure (solid on Audio Edit), never hidden' : 'solid'} ${JSON.stringify(r.down)}`)
          if (c.reason) PL.step(r.headTitle.includes(c.reason) && /^\d+(\.\d)?\? BPM$/.test(r.headText) /* Changed by p13-aud item 3 (was 'tempo varies') */ && !/(^| · )4\/4( · |$)/.test(r.meter || '') /* Changed by w16-tv (Tafel 2 MOVED toolbar facts -> bar facts; was '4 beats/bar · unsure' in the toolbar): an unsure meter is never claimed in the bar; its candidate stays the Timing inspector's detected meter */, `S2 ${at}: the head says why ("${r.headTitle}") and keeps the meter candidate as unsure ("${r.meter}")`)
          if (c.id === 'fallback') PL.step(r.engine === 'Beats · basic' /* Changed by w39-p2-detail2 (decided): the whole Analysis value, was its first word 'basic beat finder' */ && /^Basic beats · Beat This! is not installed$/.test(r.engineTitle || '') /* Changed by w39-p2-detail2 (decided: Beats · basic, the reason in the tooltip) */, `S2 ${at}: the librosa fallback is named in the head ("${r.engine}", "${r.engineTitle}")`)
          if (c.id === 'sure') PL.step(r.engine === null && /Beat This!/.test(r.tempoTitle), `S2 ${at}: with the engine nothing extra is shown; the tempo title names it ("${r.tempoTitle}")`)
        }
        if (['sure', 'unsure', 'varies'].includes(c.id)) await PL.shot(`music-trust-${c.id}-${size.w}`)
      }
    }
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
  // ---- 8. fs-music4 L5-02: whole-song transport. Space plays the song from the playhead,
  // Shift+Space / the IN → OUT button play the range, L loops it; IN / OUT are no fence ----
  if (part(8)) {
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot(); await pick('long-song.wav'); await setRange(0, 20)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s); return b && !b.disabled }, SH + '[data-testid="mpro-play"]', { timeout: 6000 }).catch(() => {})
    const T8 = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const a = q('audio'); const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null
      return { ph: Number((q('[data-testid="mpro-ruler"]') || { getAttribute: () => NaN }).getAttribute('aria-valuenow')), playing: Boolean(a && !a.paused), song: (q('[data-testid="mpro-play-song"]') || { getAttribute: () => null }).getAttribute('aria-pressed'), range: (q('[data-testid="mpro-play"]') || { getAttribute: () => null }).getAttribute('aria-pressed'), loop: (q('[data-testid="mpro-loop"]') || { getAttribute: () => null }).getAttribute('aria-pressed'),
        inT: (q('[data-testid="mpro-in"]') || {}).value, outT: (q('[data-testid="mpro-out"]') || {}).value, len: (q('[data-testid="mpro-length"]') || {}).value, clip: (q('[data-testid="mpro-clip"]') || {}).textContent || '', editor: st && st.music ? st.music.editor || null : null, sel: st ? st.selection : null, tstate: st ? st.transport.playing : null } }, SH)
    const untilT = (pred, ms = 4000) => PL.page.waitForFunction(([s, p]) => { const q = x => document.querySelector(s + x); const a = q('audio'); const ph = Number(q('[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')); return new Function('ph', 'playing', 'return ' + p)(ph, Boolean(a && !a.paused)) }, [SH, pred], { timeout: ms }).catch(() => {})
    const waveBox = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { x: r.left + r.width * 0.1, y: r.top + r.height / 2 } }, SH)
    await PL.page.mouse.click(waveBox.x, waveBox.y); await PL.page.waitForTimeout(200)
    // Click the Outro section (24 s, outside IN 0 → OUT 20), then Space: the song plays from there.
    await PL.page.click(SH + '[data-testid="mpro-section"][title^="Outro"]'); await PL.page.waitForTimeout(200)
    const s0 = await T8()
    // Gate 129 (6 sections in parallel): the fixed 150 ms read the agent's state before it was published (play_mode
    // null while the Song button was already pressed); wait for the published state like the Shift+Space step does.
    await PL.page.keyboard.press('Space'); await untilT('playing && ph > 24.05'); await untilEditor('play_mode', 'song')
    const s1 = await T8()
    PL.step(Math.abs(s0.ph - 24) < 0.01 && s1.playing && s1.ph >= 24 && s1.song === 'true' && s1.range === 'false' && s1.editor && s1.editor.play_mode === 'song', `L5-02: click the Outro section (playhead ${s0.ph} s, outside IN 0 → OUT 20), Space plays the SONG from there (playing ${s1.playing}, playhead ${s1.ph.toFixed(2)} s; Song pressed ${s1.song}; agent sees ${JSON.stringify(s1.editor)})`)
    await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(300)
    const s2 = await T8()
    // Past OUT: from 18.5 s Space keeps playing through OUT (20 s); the 5-20 s cap no longer stops listening.
    const a0 = await sendAction('seek', { position: 18.5 }); await ackOf(a0); await PL.page.waitForTimeout(150)
    await PL.page.keyboard.press('Space'); await untilT('ph > 20.4', 5000)
    const s3 = await T8()
    await PL.page.keyboard.press('Space'); await PL.page.waitForTimeout(300)
    PL.step(!s2.playing && s3.playing && s3.ph > 20.4, `L5-02: Space pauses (${s2.playing}); from 18.5 s Space plays through OUT 20 s without stopping (playhead ${s3.ph.toFixed(2)} s, still playing ${s3.playing})`)
    // Shift+Space: IN → OUT. From 21 s (after OUT) it starts at IN; Shift+Space again pauses.
    await PL.page.keyboard.press('Shift+Space'); await untilT('playing'); await untilEditor('play_mode', 'range'); await PL.page.waitForTimeout(100)
    const s4 = await T8()
    await PL.page.keyboard.press('Shift+Space'); await PL.page.waitForTimeout(300)
    const s5 = await T8()
    PL.step(s4.playing && s4.ph < 1.5 && s4.range === 'true' && s4.song === 'false' && s4.editor && s4.editor.play_mode === 'range' && !s5.playing, `L5-02: Shift+Space plays IN → OUT (from IN: playhead ${s4.ph.toFixed(2)} s, IN → OUT pressed ${s4.range}, agent ${JSON.stringify(s4.editor)}) and pauses again (${s5.playing})`)
    // L loops IN → OUT (the Loop button's state and the agent's view follow).
    await PL.page.keyboard.press('l'); await untilEditor('loop', true); await PL.page.waitForTimeout(100)
    const s6 = await T8()
    await PL.page.keyboard.press('l'); await untilEditor('loop', false); await PL.page.waitForTimeout(100)
    const s7 = await T8()
    PL.step(s6.loop === 'true' && s6.editor && s6.editor.loop === true && s7.loop === 'false' && s7.editor && s7.editor.loop === false, `L5-02: L toggles Loop IN → OUT (${s6.loop} → ${s7.loop}; agent ${JSON.stringify(s6.editor)} → ${JSON.stringify(s7.editor)})`)
    const tips = await PL.page.evaluate(s => ['mpro-play-song', 'mpro-play', 'mpro-loop'].map(id => { const e = document.querySelector(s + `[data-testid="${id}"]`); return e ? { t: e.textContent.trim(), title: e.title, k: e.getAttribute('aria-keyshortcuts') } : null }), SH)
    PL.step(tips[0] && /\(Space\)$/.test(tips[0].title) && tips[0].k === 'Space' && tips[1] && /^Play IN–OUT \(Shift\+Space\)$/.test(tips[1].title) /* Changed by w16-tv (Tafel 2a tool row / transport; DESIGN.md Time view) */ && tips[1].k === 'Shift+Space' && tips[2] && /\(L\)$/.test(tips[2].title) && tips[2].k === 'L', `L5-02: each control names its key: ${JSON.stringify(tips)}`)
    // Agent parity: play_song from 24 s does what Space does.
    const a1 = await sendAction('seek', { position: 24 }); await ackOf(a1); await PL.page.waitForTimeout(150)
    const a2 = await sendAction('play_song', {}); const ack2 = await ackOf(a2); await untilT('playing && ph > 24.05'); const s8 = await T8()
    const a3 = await sendAction('pause', {}); await ackOf(a3); await PL.page.waitForTimeout(250)
    PL.step(ack2 && ack2.ok && ack2.applied.play_mode === 'song' && Math.abs(ack2.applied.from - 24) < 0.05 && s8.playing && s8.ph >= 24 && s8.song === 'true', `L5-02 agent parity: play_song plays the song from the playhead like Space ${JSON.stringify({ ack: ack2 && ack2.applied, ph: s8.ph, song: s8.song })}`)
    // IN / OUT are a range, not a fence: a 28 s range is kept (the take length is still 20 s), and the playhead stays where it is.
    const a4 = await sendAction('seek', { position: 25 }); await ackOf(a4); await PL.page.waitForTimeout(150)
    await PL.page.fill(SH + '[data-testid="mpro-out"]', '0:28.000'); await PL.page.press(SH + '[data-testid="mpro-out"]', 'Enter'); await PL.page.waitForTimeout(300)
    await PL.page.fill(SH + '[data-testid="mpro-in"]', '0:02.000'); await PL.page.press(SH + '[data-testid="mpro-in"]', 'Enter'); await PL.page.waitForTimeout(500)
    const s9 = await T8()
    PL.step(s9.outT === '0:28.000' && s9.inT === '0:02.000' && s9.len === '0:26.000' /* Changed by w18-aedit item 5 (AUD-083; was '26.000'): Length in m:ss.mmm */ && s9.clip === '' /* Changed by p13-aud item 3 (AUD-061; was /^Generated as 20 s/): a song on Audio has no generation length */ && Math.abs(s9.ph - 25) < 0.01 && s9.sel && s9.sel.end === 28, `L5-02: IN 0:02 → OUT 0:28 is kept as a 26 s range (fields ${s9.inT} / ${s9.outT} / ${s9.len}); only the take is capped ("${s9.clip}"); the playhead stays at ${s9.ph} s`)
    await PL.shot('music-transport-1600')
  }
  // ---- 9. fs-music4 L5-04: beats visible at every zoom, snap only to what is drawn, a Snap toggle (N),
  // and with the meter unsure the beats stand alone and the ruler says why. Song-scale fixtures:
  // "nometer" = 92.369 s at 117 BPM, meter ambiguous, no bars; "long-mix" = 300 s at 128 BPM ----
  const songFixtures = async () => {
    const wav = secs => { const rate = 4000, n = Math.round(secs * rate), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
      for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(3000 * Math.sin(i / 9)), 44 + i * 2); return b }
    const files = { nometer: wav(92.369), 'long-mix': wav(300) }
    await PL.page.route('http://fsh.local/**', route => { const u = decodeURIComponent(route.request().url()); const k = Object.keys(files).find(x => u.includes(x)); if (!k) return route.fallback(); const B = files[k]
      const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || ''); if (!m) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: B })
      const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), B.length - 1) : B.length - 1; return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${st}-${en}/${B.length}` }, body: B.subarray(st, en + 1) }) })
    await PL.page.evaluate(() => {
      const prev = window.fakeRest
      const song = (name, sha, dur, bpm, extra) => ({ proxy_path: `C:/proxy/${name}.wav`, source_sha256: sha, decoded_audio: { duration_seconds: dur }, beats: Array.from({ length: Math.floor((dur - 0.3) / (60 / bpm)) }, (_, i) => Math.round((0.3 + i * 60 / bpm) * 1e4) / 1e4), accents: [], ...extra })
      const SONGS = {
        nometer: song('nometer', 'c'.repeat(64), 92.369, 117, { downbeats: [], sections: [{ time: 0, label: 'A' }, { time: 23.824, label: 'B' }, { time: 28.77, label: 'C' }], tempo_global: { bpm: 117, confidence: 0.4, status: 'ambiguous' }, meter: { value: null, status: 'ambiguous', candidates: [{ value: 4 }] } }),
        'long-mix': song('long-mix', 'e'.repeat(64), 300, 128, { downbeats: Array.from({ length: 159 }, (_, i) => Math.round((0.3 + i * 4 * 60 / 128) * 1e4) / 1e4), sections: [{ time: 0, label: 'Intro' }, { time: 60, label: 'Verse' }, { time: 150, label: 'Chorus' }], tempo_global: { bpm: 128, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } })
      }
      window.__fake.meterOf = { ...(window.__fake.meterOf || {}), ...Object.fromEntries(Object.values(SONGS).map(song => [song.source_sha256, song.meter.status])) }
      window.fakeRest = async (url, opts = {}) => { const body = opts.body || {}; const k = Object.keys(SONGS).find(x => String(body.path || '').includes(x))
        if (k && url === '/music/analyze') return SONGS[k]
        if (k && url === '/music/peaks') { const d = SONGS[k].decoded_audio.duration_seconds; return { peaks: Array.from({ length: Math.round(d * 20) }, (_, i) => { const a = 0.12 + 0.75 * Math.abs(Math.sin(i / 37)) * (0.55 + 0.45 * Math.sin(i / 5 + 1)); return [-a, a * 0.9] }), buckets_per_sec: 20 } }
        return prev(url, opts) }
    })
  }
  const B9 = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x)
    const mk = q('[data-testid="mpro-marks"]'), wave = q('[data-testid="mpro-wave"]').getBoundingClientRect(), tl = q('[data-testid="mpro-tl"]')
    const span = Number(tl.dataset.viewEnd) - Number(tl.dataset.viewStart)
    const dots = [...document.querySelectorAll(s + '.mpro-bdot')].map(e => e.getBoundingClientRect()), ticks = mk.querySelectorAll('.is-beat').length
    const chip = q('[data-testid="mpro-beats-hidden"]'), nb = q('[data-testid="mpro-nobars"]'), snap = q('[data-testid="mpro-snap-toggle"]'), zoom = q('[data-testid="mpro-zoom-out"]') /* Changed by w16-tv (Tafel 2a tool row / transport; DESIGN.md Time view) */
    const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } }
    const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null
    return { mode: mk.dataset.beatMode, span, waveW: Math.round(wave.width), ticks, dots: dots.length, dotW: dots.length ? Math.max(...dots.map(d => d.width)) : 0, dotH: dots.length ? Math.max(...dots.map(d => d.height)) : 0, dotGap: dots.length > 1 ? Math.round((dots[1].left - dots[0].left) * 10) / 10 : null,
      dotIn: dots.every(d => d.left >= wave.left - 1 && d.right <= wave.right + 1 && d.bottom <= wave.bottom + 1), chip: chip ? { ...R(chip), text: chip.textContent, inWave: chip.getBoundingClientRect().right <= wave.right && chip.getBoundingClientRect().bottom <= wave.bottom } : null,
      nobars: nb ? { ...R(nb), text: nb.textContent, title: nb.title } : null, downs: mk.querySelectorAll('.is-down').length,
      snap: snap ? { pressed: snap.getAttribute('aria-pressed'), title: snap.title, k: snap.getAttribute('aria-keyshortcuts'), ...R(snap) } : null, zoom: R(zoom), outT: (q('[data-testid="mpro-out"]') || {}).value, notice: (q('[data-testid="mpro-snap"]') || {}).textContent || '', editor: st && st.music ? st.music.editor || null : null }
  }, SH)
  const nudgeOut = async () => { await PL.page.focus(SH + '[data-testid="mpro-h-out"]'); await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(250) }
  if (part(9)) {
    // 9a. 300 s mix in the full window: beats are under 2 px apart -> the chip, and OUT does not snap to an invisible beat.
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot(); await songFixtures(); await pick('long-mix.wav'); await PL.page.waitForTimeout(400); await setRange(0, 20)
    let b = await B9()
    const gapPx = b.waveW * (60 / 128) / b.span
    PL.step(b.mode === 'hidden' && gapPx < 2 && b.ticks === 0 && b.dots === 0 && !b.chip /* Changed by w16-tv item 2 (DESIGN.md: no status prose; beat lines only >= 12 px) */, `L5-04: 300 s at 128 BPM in ${b.waveW} px puts beats ${gapPx.toFixed(2)} px apart: none drawn, no prose chip (${JSON.stringify(b.chip)})`)
    const drawnDowns = await PL.page.evaluate(s => [...document.querySelectorAll(s + '.mpro-mk.is-down')].map(e => Number(e.dataset.t)), SH)
    await nudgeOut(); const n1 = await B9()
    const tsec = t => { const [m, x] = String(t).split(':'); return Number(m) * 60 + Number(x) }
    const landed = tsec(n1.outT)
    PL.step(!/Snapped to Beat/.test(n1.notice) && (n1.outT === '0:20.010' || drawnDowns.some(d => Math.abs(d - landed) < 0.0015)), `L5-04: OUT → by 10 ms never lands on a beat that is not drawn: ${n1.outT} ("${n1.notice || 'no snap'}"; ${drawnDowns.length} drawn bar lines are valid targets)`)
    await PL.shot('music-beats-hidden-1600')
    // 9b. Zoomed in, beats are ticks again and snapping to them works; N turns Snap off and the same nudge no longer snaps.
    const fitBtn = SH + '[data-testid="mpro-fit"]'; await PL.page.click(fitBtn); await PL.page.waitForTimeout(400)
    b = await B9()
    // OUT at 20.440 s: 10 ms later is 6 ms before the beat at 20.456 s (no bar line near).
    await PL.page.fill(SH + '[data-testid="mpro-out"]', '0:20.440'); await PL.page.press(SH + '[data-testid="mpro-out"]', 'Enter'); await PL.page.waitForTimeout(300)
    await nudgeOut(); const n2 = await B9()
    PL.step(b.mode === 'ticks' && b.ticks > 20 && b.chip === null && /^Snapped to Beat · 0:20\.456/.test(n2.notice) && n2.outT === '0:20.456', `L5-04: zoomed to the selection (${b.span.toFixed(1)} s view) the beats are ticks (${b.ticks}) and OUT snaps to them again ("${n2.notice}", OUT ${n2.outT})`)
    const s9 = b.snap
    PL.step(s9 && s9.pressed === 'true' && /\(N\)$/.test(s9.title) && s9.k === 'N' && s9.h >= 24 && b.zoom && Math.abs((s9.t + s9.b) / 2 - (b.zoom.t + b.zoom.b) / 2) <= 6 && s9.r <= b.zoom.l, `L5-04: a visible Snap toggle sits in the tool row with Zoom, left of it (${JSON.stringify({ snap: s9, zoom: b.zoom })})`)
    const outBefore = n2.outT
    await PL.page.evaluate(() => document.activeElement && document.activeElement.blur()); await PL.page.keyboard.press('n'); await untilEditor('snap', false); await PL.page.waitForTimeout(100)
    const off = await B9()
    await nudgeOut(); const n3 = await B9()
    const plus10 = t => { const [m, x] = t.split(':'); const v = Number(m) * 60 + Number(x) + 0.01; return `${Math.floor(v / 60)}:${(v % 60).toFixed(3).padStart(6, '0')}` }
    PL.step(off.snap && off.snap.pressed === 'false' && off.editor && off.editor.snap === false && n3.outT === plus10(outBefore), `L5-04: N turns Snap off (pressed ${off.snap && off.snap.pressed}, agent ${JSON.stringify(off.editor)}); the same 10 ms nudge then lands exactly (${outBefore} → ${n3.outT})`)
    const a1 = await sendAction('set_snap', { enabled: true }); const ack1 = await ackOf(a1); await untilEditor('snap', true); await PL.page.waitForTimeout(100)
    const on = await B9()
    PL.step(ack1 && ack1.ok && ack1.applied.snap === true && on.snap && on.snap.pressed === 'true' && on.editor && on.editor.snap === true, `L5-04 agent parity: set_snap {enabled: true} turns the same toggle back on ${JSON.stringify({ ack: ack1 && ack1.applied, pressed: on.snap && on.snap.pressed })}`)
    // 9c. The artist's song (92.4 s, 117 BPM, meter unsure): full window and split pane. Beats stay visible; no bars, and the ruler says why.
    for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await boot(); await songFixtures(); await pick('nometer.wav'); await PL.page.waitForTimeout(400)
      const o = await B9()
      const gap = o.waveW * (60 / 117) / o.span
      const drawnOk = o.mode === (gap >= 5 ? 'ticks' : gap >= 2 ? 'dots' : 'hidden') && (o.mode === 'ticks' ? o.ticks > 100 : o.mode === 'dots' ? o.dots > 100 && o.dotW <= 1.01 && o.dotH >= 4 && o.dotIn : o.chip !== null)
      PL.step(o.mode === (gap >= 12 ? 'ticks' : 'hidden') && o.dots === 0 /* Changed by w16-tv item 2 (DESIGN.md grid thinning: beat lines only >= 12 px; was ticks >= 5 px, dots 2-5 px) */, `L5-04 ${size.w}: the 92 s song at 117 BPM in ${o.waveW} px (beats ${gap.toFixed(2)} px apart) shows its beats as ${o.mode} (${o.ticks} ticks / ${o.dots} dots ${o.dotW}x${o.dotH} px, step ${o.dotGap} px)`)
      PL.step(o.downs === 0 && o.nobars && o.nobars.text === 'Beats only · meter unsure' && o.nobars.title === 'Set beats per bar in Tempo & meter', `L5-04 ${size.w}: meter unsure: no bar grid, beats alone, and the ruler says why ("${o.nobars && o.nobars.text}", title "${o.nobars && o.nobars.title}")`)
      await PL.shot(`music-beats-nometer-${size.w}`)
    }
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
  // ---- 10. fs-music4 S3: grid corrections. x2/3 x3/4 x4/3 x1.5 in the BPM area, each tooltip shows the result;
  // Beat here puts Bar 1 on the hit nearest the playhead; -10 / +10 ms shift the grid. The agent's verbs make the
  // identical draft edit (and so the identical PUT). long-song: 30 s, detected 120 BPM, an accent at 8.0 s ----
  if (part(10)) {
    for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await boot(); await pick('long-song.wav'); await toBpm()
      // Changed by w17-ainsp item 2 (Tafel 2 tempoBody: ×2/3 … ×1.5 in the More menu of the Fix row; Grid = ms field with
      // − / + steppers and the Beat here icon): open the menu first.
      if (await PL.page.$(MT + '[data-testid="mti-more"]') && !(await PL.page.$(MT + '[data-testid="mti-factors"]'))) await PL.page.click(MT + '[data-testid="mti-more"]')
      const F = await PL.page.evaluate(s => { const insp = document.querySelector(s + '[aria-label="Timing inspector"]'); if (!insp) return null
        const pane = document.getElementById('page').getBoundingClientRect()
        const R = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } }
        const fx = [...insp.querySelectorAll('[data-testid="mti-factors"] button')].map(b => ({ text: b.textContent, title: b.title, ...R(b), fs: parseFloat(getComputedStyle(b).fontSize), bg: getComputedStyle(b).backgroundColor }))
        const gs = [...insp.querySelectorAll('[data-testid="mti-grid-shift"] button, button[aria-label="Beat here"]')].map(b => ({ text: b.getAttribute('aria-label'), title: b.title, ...R(b), fs: parseFloat(getComputedStyle(b).fontSize) }))
        const half = insp.querySelector('button[aria-label^="Half tempo"]')
        return { fx, gs, half: half ? { ...R(half), fs: parseFloat(getComputedStyle(half).fontSize) } : null, pane: { l: Math.round(pane.left), r: Math.round(pane.right) } } }, MT)
      const inPane = b => b.l >= F.pane.l - 1 && b.r <= F.pane.r + 1
      PL.step(F && F.fx.map(b => b.text.split(' · ')[0]).join(' ') === '×2/3 ×3/4 ×4/3 ×1.5' && F.fx.map(b => b.title).join('|') === 'Two thirds: 80 BPM|Three quarters: 90 BPM|Four thirds: 160 BPM|One and a half: 180 BPM' && F.half && F.fx.every(b => b.h >= 24 && b.fs === F.half.fs && inPane(b) && b.bg !== 'rgb(217, 174, 107)') && F.fx[0].t >= F.half.b && F.fx[0].t - F.half.b <= 12 && F.fx.every(b => b.l === F.fx[0].l) /* Changed by w17-ainsp item 2: a menu column under the More button (was one row) */,
        `S3 ${size.w}: ×2/3 ×3/4 ×4/3 ×1.5 sit in one row right under ÷2 / ×2, each tooltip shows the result for 120 BPM, >= 24 px high, the same text size as ÷2 (${F && F.half && F.half.fs} px), inside the pane, not gold ${JSON.stringify(F && F.fx.map(b => [b.text, b.title, b.w + 'x' + b.h, b.fs]))}`)
      PL.step(F && F.gs.map(b => b.text).join(' | ') === 'Shift grid earlier by 10 ms | Shift grid later by 10 ms | Beat here' && F.gs.every(b => b.h >= 24 && inPane(b) && Math.abs((b.t + b.h / 2) - (F.gs[0].t + F.gs[0].h / 2)) <= 2) && /earlier by 10 ms/.test(F.gs[0].title) /* Changed by w17-ainsp item 2 */, `S3 ${size.w}: Beat here, −10 ms and +10 ms in one row ${JSON.stringify(F && F.gs.map(b => [b.text, b.w + 'x' + b.h]))}`)
      await PL.shot(`music-grid-corrections-${size.w}`)
    }
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot(); await pick('long-song.wav'); await toBpm()
    // x2/3 at 120: the draft says 80 BPM, yours; the preview grid has 2/3 the beats.
    const g0 = 60 // 30 s at 120 BPM from bar 1 at 0
    const pa = await tmCalls('/music/map/preview')
    await factorClick('2/3'); await waitPreviews(pa + 1); await PL.page.waitForTimeout(500)
    const b23 = await tmLast('/music/map/preview'), gr = await grid()
    PL.step(b23 && b23.value.tempo.mode === 'fixed' && b23.value.tempo.bpm === 80 && b23.value.tempo.confirmed_by_artist === true && (await PL.page.inputValue(BPM)) === '80' && ((gr && gr.beats === g0 * 2 / 3) || (!gr && await PL.page.evaluate(([s, n]) => { const d = [...document.querySelectorAll(s + '[data-testid="mpro-marks"] .mpro-mk.is-down')].map(e => Number(e.dataset.t)); return d.length > 1 && Math.abs((d[1] - d[0]) - 3) < 1e-6 && d.length === n / 4 }, [SH, g0 * 2 / 3]))) /* Changed by w18-aedit item 2: once stored, 80 BPM is the one solid grid (bars 3 s apart, 40 beats = 10 bars) */, `S3: ×2/3 at 120 BPM previews 80 BPM as yours, the field follows, and the grid has 2/3 the beats (${gr && gr.beats} of ${g0}) ${JSON.stringify(b23 && b23.value.tempo)}`)
    // Agent parity: discard, then set_tempo_factor {factor: 1.5} vs the ×1.5 click: the same draft, the same PUT.
    const discard = undoAll // Changed by w17-ainsp item 2: Undo of every stored step (was Discard changes)
    await discard()
    const pb = await tmCalls('/music/map/preview')
    await factorClick('3/2'); await waitPreviews(pb + 1); await PL.page.waitForTimeout(400)
    const ui = await tmLast('/music/map/preview')
    await discard()
    const pc = await tmCalls('/music/map/preview')
    // Changed by w17-ainsp item 2: Hermes' factor is stored at once like the hand's (no Save click): one PUT after the ack.
    const put0 = await putN()
    const f1 = await sendAction('set_tempo_factor', { factor: 1.5 }); const ackF = await ackOf(f1); await waitPreviews(pc + 1)
    await PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > k, put0, { timeout: 8000 }).catch(() => {})
    const ag = await tmLast('/music/map/preview')
    const put = await PL.page.evaluate(() => { const a = window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT'); return { n: a.length, value: a.length ? a[a.length - 1].body.value : null } })
    PL.step(ui && ag && JSON.stringify(ui.value) === JSON.stringify(ag.value) && ui.value.tempo.bpm === 180 && ackF && ackF.ok && ackF.applied.tempo.bpm === 180 && put.n === put0 + 1 && JSON.stringify(put.value) === JSON.stringify(ui.value) && (await PL.page.inputValue(BPM)) === '180',
      `S3 agent parity: set_tempo_factor {factor: 1.5} makes the same edit as clicking ×1.5 (${JSON.stringify(ag && ag.value.tempo)}), and the one PUT stores exactly it (ack ${JSON.stringify(ackF && ackF.applied)})`)
    // Beat here: playhead at 8.04 s, the accent at 8.0 s is 40 ms away: Bar 1 goes there; then +10 ms and the agent's -10 ms.
    const s1 = await sendAction('seek', { position: 8.04 }); await ackOf(s1); await PL.page.waitForTimeout(250)
    const pd = await tmCalls('/music/map/preview')
    await PL.page.click(MT + 'button[aria-label="Beat here"]'); await waitPreviews(pd + 1); await PL.page.waitForTimeout(400)
    const bh = await tmLast('/music/map/preview'), bar1 = await PL.page.getAttribute(SH + '[data-testid="mpro-bar1"]', 'data-time')
    PL.step(bh && bh.value.downbeat.mode === 'anchor' && bh.value.downbeat.anchor_seconds === 8 && bh.value.downbeat.confirmed_by_artist === true && bh.value.tempo.bpm === 180 && Math.abs(Number(bar1) - 8) < 0.001, `S3: Beat here at 8.04 s puts Bar 1 on the hit at 8.000 s (flag ${bar1}), tempo kept at 180 ${JSON.stringify(bh && bh.value.downbeat)}`)
    const pe = await tmCalls('/music/map/preview')
    await PL.page.click(MT + 'button[aria-label="Shift grid later by 10 ms"]'); await waitPreviews(pe + 1); await PL.page.waitForTimeout(400)
    const nu = await tmLast('/music/map/preview')
    const pf = await tmCalls('/music/map/preview')
    const n1 = await sendAction('nudge_grid', { ms: -10 }); const ackN = await ackOf(n1); await waitPreviews(pf + 1); await PL.page.waitForTimeout(400)
    const nb = await tmLast('/music/map/preview')
    PL.step(nu && nu.value.downbeat.anchor_seconds === 8.01 && nb && nb.value.downbeat.anchor_seconds === 8 && ackN && ackN.ok && ackN.applied.bar_one === 8, `S3: +10 ms moves Bar 1 8.000 → ${nu && nu.value.downbeat.anchor_seconds} s; the agent's nudge_grid {ms: -10} moves it back (${nb && nb.value.downbeat.anchor_seconds}; ack ${JSON.stringify(ackN && ackN.applied)})`)
    const s2 = await sendAction('seek', { position: 20.2 }); await ackOf(s2); await PL.page.waitForTimeout(250)
    const pg = await tmCalls('/music/map/preview')
    const h1 = await sendAction('beat_here', {}); const ackH = await ackOf(h1); await waitPreviews(pg + 1); await PL.page.waitForTimeout(400)
    const bh2 = await tmLast('/music/map/preview')
    PL.step(ackH && ackH.ok && ackH.applied.bar_one === 20.2 && ackH.applied.snapped_to === 'playhead' && bh2 && bh2.value.downbeat.anchor_seconds === 20.2, `S3 agent parity: beat_here at 20.2 s (no hit within 70 ms) puts Bar 1 at the playhead (${JSON.stringify(ackH && ackH.applied)})`)
    await PL.shot('music-grid-corrections-applied-1600')
    await discard()
  }
  // ---- 11. fs-music4 S4: markers and hot cues ARE the project's Timeline markers (kind "music"), written with the
  // Timeline's own add_marker / move_marker through /projects/timeline/apply; M, Shift+1-9 / 1-9, Ctrl / Alt+arrows;
  // the same verbs for the agent (by: hermes); a marker the Timeline or the agent adds shows up in Music ----
  if (part(11)) {
    const PRJ = { project_id: 'prj_' + '5'.repeat(32), name: 'Night Drive', revision: 1, approved_roots: ['C:/music'] }
    const fakeTimeline = () => PL.page.evaluate(() => {
      window.__mtl = { revision: 0, state: null, calls: [] }
      const prev = window.fakeRest
      const fresh = () => ({ active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
        tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] })
      window.fakeRest = async (url, opts = {}) => { const T = window.__mtl, body = opts.body || {}
        if (url === '/projects/timeline/read') { T.calls.push({ url, body }); return T.state ? { exists: true, revision: T.revision, updated_at: null, label: '', by: 'artist', state: T.state } : { exists: false, revision: 0, updated_at: null, label: '', by: 'artist', state: null } }
        if (url === '/projects/timeline/apply') { T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
          if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          const s = JSON.parse(JSON.stringify(T.state || fresh())), tl = s.timelines[0]
          for (const op of body.ops) {
            if (op.op === 'add_marker') tl.markers.push({ id: op.id, frame: op.frame, duration_frames: 0, name: op.name || '', note: '', kind: op.kind, color: '', shot_id: null, by: op.by })
            else if (op.op === 'move_marker') tl.markers.find(m => m.id === op.id).frame = op.frame
            else return { error: { code: 'invalid_op', message: 'not faked' } }
          }
          tl.markers.sort((a, b) => a.frame - b.frame); T.state = s; T.revision += 1
          return { dry_run: false, revision: T.revision, label: body.label, results: [] } }
        return prev(url, opts) }
    })
    const P11 = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const M = window.__fake.music, st = M && M.states.length ? M.states[M.states.length - 1] : null
      return { ph: Number(q('[data-testid="mpro-ruler"]').getAttribute('aria-valuenow')), flags: [...document.querySelectorAll(s + '[data-testid="mpro-mflag"]')].map(e => ({ id: e.dataset.id, t: Number(e.dataset.t), text: e.textContent })),
        rows: [...document.querySelectorAll(s + '[data-testid="mpro-marker-row"]')].map(e => e.textContent), snap: st && st.music ? st.music.markers || null : null,
        applies: window.__mtl.calls.filter(c => c.url === '/projects/timeline/apply').map(c => c.body) } }, SH)
    for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await boot(); await fakeTimeline()
      // Open the project through the REAL chooser (as wan.cjs does): Shoot's workbench follows the decision, not $shootContext alone.
      await PL.page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
        window.__pickList = ['D:/night-drive']; window.hermesDesktop.selectPaths = async () => ['D:/night-drive']
        window.__changeShootContext('open-project')
      }, PRJ)
      const chooser = PL.page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await PL.page.waitForTimeout(250); await PL.page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click(); await PL.page.waitForTimeout(800)
      await PL.page.click('[data-seg="music"]').catch(() => {}); await PL.page.waitForTimeout(400)
      await pick('long-song.wav')
      const wave = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height / 2 } }, SH)
      await PL.page.mouse.click(wave.x, wave.y); await PL.page.waitForTimeout(200)
      const a0 = await sendAction('seek', { position: 8 }); await ackOf(a0); await PL.page.waitForTimeout(200)
      await PL.page.keyboard.press('m'); await PL.page.waitForTimeout(900)
      const m1 = await P11()
      const op = m1.applies[0] && m1.applies[0].ops[0]
      PL.step(m1.applies.length === 1 && m1.applies[0].project_ref.project_id === PRJ.project_id && m1.applies[0].expected_revision === 0 && m1.applies[0].by === 'artist' && op && op.op === 'add_marker' && op.frame === 192 && op.kind === 'music' && op.by === 'artist' && /^music:bbbbbbbbbbbb:m1$/.test(op.id),
        `S4 ${size.w}: M at 8.0 s adds ONE Timeline marker through /projects/timeline/apply (add_marker, frame 192 at 24 fps, kind music, by artist, expected_revision 0) ${JSON.stringify(m1.applies)}`)
      PL.step(m1.flags.length === 1 && Math.abs(m1.flags[0].t - 8) < 1e-6 && m1.flags[0].text === 'Marker 1' /* fs-music5 item 2 (was 'M1'): the flag shows the list's name */ && m1.rows.length === 1 && /Marker 1/.test(m1.rows[0]) && /0:08\.000/.test(m1.rows[0]) && m1.snap && m1.snap.length === 1 && m1.snap[0].frame === 192 && m1.snap[0].by === 'artist',
        `S4 ${size.w}: the marker is a flag on the ruler (${JSON.stringify(m1.flags)}), a row in Markers (${JSON.stringify(m1.rows)}) and in the agent's snapshot (${JSON.stringify(m1.snap)})`)
      const geo = await PL.page.evaluate(s => { const pane = document.getElementById('page').getBoundingClientRect(); const R = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height), fs: parseFloat(getComputedStyle(e).fontSize), radius: parseFloat(getComputedStyle(e).borderTopLeftRadius), bg: getComputedStyle(e).backgroundColor } }
        const els = [s + '[data-testid="mpro-marker-add"]', s + '[data-testid="mpro-jump-size"]', s + '[data-testid="mpro-marker-row"]'].map(x => document.querySelector(x)); return { pane: [Math.round(pane.left), Math.round(pane.right)], els: els.map(e => (e ? R(e) : null)), add: document.querySelector(s + '[data-testid="mpro-marker-add"]').title } }, SH)
      PL.step(geo.els.every(e => e && e.h >= 24 && e.l >= geo.pane[0] - 1 && e.r <= geo.pane[1] + 1 && e.radius <= 4 && e.bg !== 'rgb(217, 174, 107)') && geo.els[2].fs === 12 /* w12 M-141 (was >= 13): the type scale 12/11/14 */ && /\(M\)/.test(geo.add),
        `S4 ${size.w}: Add marker, Jump size and the marker row are >= 24 px high, inside the pane, radius <= 4, not gold; the row text is 12 px (type scale); Add names its key ${JSON.stringify(geo)}`)
      await PL.shot(`music-markers-${size.w}`)
    }
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    // Bar jumps at 120 BPM 4/4 (downbeats every 2 s): Ctrl+→ one bar, Alt+→ four bars (the default jump size).
    const a1 = await sendAction('seek', { position: 8 }); await ackOf(a1); await PL.page.waitForTimeout(200)
    await PL.page.keyboard.press('Control+ArrowRight'); await PL.page.waitForTimeout(250); const j1 = await P11()
    await PL.page.keyboard.press('Alt+ArrowRight'); await PL.page.waitForTimeout(250); const j2 = await P11()
    await PL.page.keyboard.press('Control+ArrowLeft'); await PL.page.waitForTimeout(250); const j3 = await P11()
    PL.step(Math.abs(j1.ph - 10) < 1e-6 && Math.abs(j2.ph - 18) < 1e-6 && Math.abs(j3.ph - 16) < 1e-6, `S4: Ctrl+→ from 8.0 s → ${j1.ph} s (one bar), Alt+→ → ${j2.ph} s (4 bars), Ctrl+← → ${j3.ph} s`)
    // Hot cue: Shift+1 at 4 s, then 1 from 20 s brings the playhead back to 4 s; Shift+1 again moves the cue.
    const a2 = await sendAction('seek', { position: 4 }); await ackOf(a2); await PL.page.waitForTimeout(200)
    await PL.page.keyboard.press('Shift+Digit1'); await PL.page.waitForTimeout(900)
    const a3 = await sendAction('seek', { position: 20 }); await ackOf(a3); await PL.page.waitForTimeout(200)
    await PL.page.keyboard.press('Digit1'); await PL.page.waitForTimeout(300); const c1 = await P11()
    const cueOp = c1.applies[c1.applies.length - 1].ops[0]
    PL.step(Math.abs(c1.ph - 4) < 1e-6 && cueOp.op === 'add_marker' && cueOp.id === 'music:bbbbbbbbbbbb:cue1' && cueOp.frame === 96 && c1.flags.some(f => f.text === '1' && Math.abs(f.t - 4) < 1e-6), `S4: Shift+1 at 4 s sets hot cue 1 (${JSON.stringify(cueOp)}); 1 from 20 s puts the playhead at ${c1.ph} s`)
    const a4 = await sendAction('seek', { position: 6 }); await ackOf(a4); await PL.page.waitForTimeout(200)
    await PL.page.keyboard.press('Shift+Digit1'); await PL.page.waitForTimeout(900); const c2 = await P11()
    const mv = c2.applies[c2.applies.length - 1].ops[0]
    PL.step(mv.op === 'move_marker' && mv.frame === 144 && c2.flags.filter(f => f.text === '1').length === 1, `S4: Shift+1 again moves cue 1 (move_marker to frame ${mv.frame}), never a second cue 1`)
    // Agent parity: the same verbs, recorded as by: hermes.
    const g1 = await sendAction('seek', { position: 12 }); await ackOf(g1); await PL.page.waitForTimeout(200)
    const g2 = await sendAction('add_marker', {}); const ackM = await ackOf(g2); await PL.page.waitForTimeout(600)
    const g3 = await sendAction('jump_bars', { direction: 1, count: 2 }); const ackJ = await ackOf(g3); await PL.page.waitForTimeout(250); const p1 = await P11()
    const g4 = await sendAction('jump_cue', { n: 1 }); const ackC = await ackOf(g4); await PL.page.waitForTimeout(250); const p2 = await P11()
    const hop = p1.applies[p1.applies.length - 1]
    PL.step(ackM && ackM.ok && ackM.applied.marker.by === 'hermes' && ackM.applied.marker.frame === 288 && hop.by === 'hermes' && hop.ops[0].by === 'hermes' && hop.ops[0].kind === 'music' && ackJ && ackJ.ok && Math.abs(p1.ph - 16) < 1e-6 && ackJ.applied.unit === 'bar' && ackC && ackC.ok && Math.abs(p2.ph - 6) < 1e-6,
      `S4 agent parity: add_marker at 12 s → frame 288 by hermes (${JSON.stringify(ackM && ackM.applied)}); jump_bars {1, 2} → ${p1.ph} s; jump_cue {1} → ${p2.ph} s`)
    // Shared with the Timeline: a marker added there (or by continuo_timeline_apply) appears in Music on timeline.changed.
    await PL.page.evaluate(id => { const T = window.__mtl; T.state.timelines[0].markers.push({ id: 'music:bbbbbbbbbbbb:m9', frame: 480, duration_frames: 0, name: 'Drop', note: '', kind: 'music', color: '', shot_id: null, by: 'hermes' }); T.revision += 1; window.__emit('timeline.changed', { project_id: id, revision: T.revision }) }, PRJ.project_id)
    await PL.page.waitForTimeout(900); const e1 = await P11()
    PL.step(e1.flags.some(f => f.id === 'music:bbbbbbbbbbbb:m9' && Math.abs(f.t - 20) < 1e-6) && e1.rows.some(r => /Drop/.test(r) && /0:20\.000/.test(r)), `S4: a marker the Timeline adds (frame 480) shows up in Music at 20.000 s after timeline.changed ${JSON.stringify(e1.rows)}`)
    // Lane w39-p2-mark: the marker Hermes set carries the Nous mark (the DOM mark, 14 px) on its flag and in the Markers list.
    const hm = await PL.page.evaluate(() => { const f = document.querySelector('[data-testid="mpro-mflag"][data-id="music:bbbbbbbbbbbb:m9"]'), r = document.querySelector('[data-testid="mpro-marker-row"][data-id="music:bbbbbbbbbbbb:m9"]'); const im = e => { const i = e && e.querySelector('img.fw-hmark'); if (!i) return null; const b = i.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), ok: i.complete && i.naturalWidth > 0, src: /^data:image\/png/.test(i.getAttribute('src') || '') } }; const all = [...document.querySelectorAll('[data-testid="mpro-mflag"]')]; return { flag: im(f), row: im(r), flags: all.length, hermesFlags: all.filter(e => e.classList.contains('is-hermes')).length, mismatch: all.filter(e => e.classList.contains('is-hermes') !== Boolean(e.querySelector('img.fw-hmark'))).length, text: f && f.textContent } })
    PL.step(hm.flag && hm.flag.ok && hm.flag.src && hm.flag.w === 14 && hm.flag.h === 14 && hm.row && hm.row.ok && hm.row.w === 14 && hm.flags > hm.hermesFlags && hm.hermesFlags >= 1 && hm.mismatch === 0 && hm.text === 'Drop', `S4: a marker Hermes set carries the Nous mark on its flag and in the list, the artist's do not ${JSON.stringify(hm)}`)
    await PL.page.evaluate(() => window.__changeShootContext('no-project')).catch(() => {}); await PL.page.waitForTimeout(300)
  }
  // ---- 12. fs-music4 item 5: light + dark (the desktop's default skin, checks/page-live/music-themes.cjs) at 1600 and 496.
  // Every NEW text (grid corrections, markers, cue flags, jump size, Beats hidden chip, meter-unsure note, transport
  // buttons) measures >= 4.5:1 against the colour actually behind it (alpha-composited up the tree) ----
  if (part(12)) {
    const THEMES = require('./music-themes.cjs')
    const contrast = () => PL.page.evaluate(s => {
      // Any computed colour (rgb(), color(srgb ...) from color-mix, ...) -> straight rgba.
      const parse = c => { if (!c || c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
        let m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
        m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c); if (m) return { r: m[1] * 255, g: m[2] * 255, b: m[3] * 255, a: m[4] === undefined ? 1 : Number(m[4]) }
        return null }
      const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 })
      const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) layers.push(c); if (c && c.a >= 1) break }
        let acc = { r: 255, g: 255, b: 255, a: 1 }; const base = parse(getComputedStyle(document.body).backgroundColor); if (base && base.a >= 1) acc = base
        for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc); return acc }
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
      const ratio = el => { const bg = bgOf(el), fc = parse(getComputedStyle(el).color); if (!fc) return -1; const fg = over(fc, bg); const a = lum(fg), b = lum(bg); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
      const sel = ['[data-testid="mti-factors"] button', '[data-blk="tempo"] .fw-lbl', '[data-testid="mti-grid-shift"] button', '[data-blk="tempo"] .fw-num-u',
        // Changed by w17-ainspb item 3 (Tafel 2 marksList): the Markers list's texts are its row labels List / Jump, the Marks · Bars · Beats
        // segments and the list rows (sections + markers); the old h3, '+ Add marker' text, Jump span and empty prose are gone.
        '[data-testid="mpro-markers"] .fw-lbl', '[data-testid="mpro-marker-modes"] button', '[data-testid="mpro-list-row"] span', '[data-testid="mpro-jump-size"]', '[data-testid="mpro-marker-row"] span', '[data-testid="mpro-markers-empty"]',
        '[data-testid="mpro-mflag"] b', '[data-testid="mpro-snap-toggle"]', '[data-testid="mpro-play-song"]', '[data-testid="mpro-loop"]', '[data-testid="mpro-nobars"]', '[data-testid="mpro-beats-hidden"]', '[data-testid="aud-bar-n"]', '[data-testid="mpro-rl"]', '[data-testid="mpro-time"]', '.atl .mpro-field > span:first-child', '.mpro-hd-full'] /* Changed by w16-tv (Tafel 2a tool row / transport; DESIGN.md Time view) */
      const out = []
      for (const q of sel) for (const el of document.querySelectorAll(s + q)) { if (!el.getClientRects().length || !el.textContent.trim()) continue; out.push({ q, t: el.textContent.trim().slice(0, 16), r: ratio(el) }) }
      return out
    }, SH)
    const paint = mode => PL.page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) }
      st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important;color:' + vars['--ui-text-secondary'] + '!important}' +
        // The harness's stand-in for the host's SDK Button / Input chrome is fixed dark hex (film-suite-page-live.cjs THEME);
        // the real SDK controls are token-driven, so for this light/dark pass the stand-in follows the same tokens.
        '#root button:not([class*="fim-"]):not([class*="mpro-"]):not([class*="fmu-"]),#root .seg button[aria-pressed=true],#root input:not([type=checkbox]):not([type=range]),#root select{background:var(--ui-bg-tertiary)!important;color:var(--ui-text-primary)!important;border-color:var(--ui-stroke-secondary)!important}' +
        '#root .seg{background:var(--ui-bg-secondary)!important}#root button[data-variant=ghost]{background:transparent!important}' }, THEMES[mode])
    const PRJ = { project_id: 'prj_' + '5'.repeat(32), name: 'Night Drive', revision: 1, approved_roots: ['C:/music'] }
    for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await boot()
      await PL.page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        window.__mtl12 = { revision: 1, state: { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [],
          markers: [{ id: 'music:bbbbbbbbbbbb:cue1', frame: 96, duration_frames: 0, name: 'Cue 1', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' }, { id: 'music:bbbbbbbbbbbb:m1', frame: 192, duration_frames: 0, name: 'Marker 1', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' }, { id: 'music:bbbbbbbbbbbb:m2', frame: 480, duration_frames: 0, name: 'Drop', note: '', kind: 'music', color: '', shot_id: null, by: 'hermes' }],
          tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] } }
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } })
          : url === '/projects/timeline/read' ? Promise.resolve({ exists: true, revision: 1, updated_at: null, label: '', by: 'artist', state: window.__mtl12.state }) : before(url, opts)
        window.__pickList = ['D:/night-drive']; window.hermesDesktop.selectPaths = async () => ['D:/night-drive']
        window.__changeShootContext('open-project')
      }, PRJ)
      const chooser = PL.page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await PL.page.waitForTimeout(250); await PL.page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click(); await PL.page.waitForTimeout(800)
      await PL.page.click('[data-seg="music"]').catch(() => {}); await PL.page.waitForTimeout(300)
      await pick('long-song.wav'); await toBpm()
      for (const mode of ['light', 'dark']) {
        await paint(mode); await PL.page.waitForTimeout(250)
        const c = await contrast()
        const low = c.filter(x => x.r < 4.5)
        const kinds = new Set(c.map(x => x.q))
        PL.step(c.length >= 20 && kinds.size >= 12 && low.length === 0, `item 5 ${mode} ${size.w}: every new text >= 4.5:1 (${c.length} texts in ${kinds.size} kinds; lowest ${Math.min(...c.map(x => x.r))}:1${low.length ? ' FAILING ' + JSON.stringify(low) : ''})`)
        await PL.shot(`music-${mode}-${size.w}`)
        // The Markers list under the transport (the waveform stays sticky above it): scroll it into view and shoot it too.
        await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-markers"]'); if (m) m.scrollIntoView({ block: 'end' }) }, SH); await PL.page.waitForTimeout(200)
        const ov = await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-markers"]').getBoundingClientRect(), t = document.querySelector(s + '[data-testid="mpro-tl"]').getBoundingClientRect(); return { mTop: Math.round(m.top), tlBottom: Math.round(t.bottom), mLeft: Math.round(m.left), tlRight: Math.round(t.right) } }, SH) /* Changed by w17-aedit item 2 (AUD-074: the lanes fill the work column; the Markers list sits beside them in the inspector column) */
        PL.step(ov.mTop >= ov.tlBottom - 1 || ov.mLeft >= ov.tlRight - 1, `item 5 ${mode} ${size.w}: scrolled into view, the Markers list is below or beside the sticky waveform, not under it (${JSON.stringify(ov)})`)
        await PL.shot(`music-${mode}-${size.w}-markers`)
        await PL.page.evaluate(() => { const p = document.getElementById('page'); for (const e of [p, ...p.querySelectorAll('*')]) if (e.scrollTop) e.scrollTop = 0 }); await PL.page.waitForTimeout(150)
      }
      await PL.page.evaluate(() => { const st = document.getElementById('music-theme'); if (st) st.remove() })
      await PL.page.evaluate(() => window.__changeShootContext('no-project')).catch(() => {}); await PL.page.waitForTimeout(300)
    }
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
  // ---- 14. w11-small M-124 (U-76, U-82): ×1/2 and ×2 change the shown tempo and write /music/interpretation ----
  if (part(14)) {
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await boot(); await pick('long-song.wav'); await toBpm()
    const puts = () => PL.page.evaluate(() => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').map(c => c.body))
    // Changed by w18-aedit item 5 (AUD-136): the tempo is read in the inspector Tempo head (the header names the file only); padded so the
    // regexes below read it as before.
    const facts = () => PL.page.textContent(SH + '[data-testid="aud-sec-tempo-v"]').then(t => ` ${t} `).catch(() => '')
    const head0 = await facts(), p0 = (await puts()).length
    await PL.page.click(MT + 'button[aria-label^="Half tempo"]')
    await PL.page.waitForFunction(n => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > n, p0, { timeout: 6000 }).catch(() => {})
    await PL.page.waitForFunction(s => (document.querySelector(s + '[data-testid="fmu-timing-state"]') || {}).textContent === 'Saved', SH, { timeout: 4000 }).catch(() => {})
    const p1 = await puts(), h1 = await facts(), st1 = await PL.page.textContent(SH + '[data-testid="fmu-timing-state"]')
    const rd1 = await PL.page.evaluate(() => window.fakeRest('/music/interpretation/read', { method: 'POST', body: { track_sha256: 'b'.repeat(64) } }))
    PL.step(/ 120\?? BPM /.test(head0) /* Changed by p13-aud item 3: the detected 0.35-confidence tempo reads '120? BPM' */ && p1.length === p0 + 1 && p1[p1.length - 1].value.tempo.bpm === 60 && p1[p1.length - 1].value.tempo.mode === 'fixed' && p1[p1.length - 1].expected_revision === 0 && / 60 BPM /.test(h1) && !/120 BPM/.test(h1) && st1 === 'Saved' && (await PL.page.inputValue(BPM)) === '60' && rd1 && rd1.exists === true && rd1.interpretation.tempo.bpm === 60,
      `M-124: ×1/2 at 120 BPM shows 60 BPM in the header ("${head0.trim()}" -> "${h1.trim()}"), state "${st1}", and writes /music/interpretation once (${p1.length - p0} PUT, bpm ${p1.length ? p1[p1.length - 1].value.tempo.bpm : null}; read back ${rd1 && rd1.exists ? rd1.interpretation.tempo.bpm : 'nothing'})`)
    const p2n = (await puts()).length
    await PL.page.click(MT + 'button[aria-label^="Double tempo"]')
    await PL.page.waitForFunction(n => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > n, p2n, { timeout: 6000 }).catch(() => {})
    await PL.page.waitForFunction(s => (document.querySelector(s + '[data-testid="fmu-timing-state"]') || {}).textContent === 'Saved', SH, { timeout: 4000 }).catch(() => {})
    const p2 = await puts(), h2 = await facts()
    PL.step(p2.length === p2n + 1 && p2[p2.length - 1].value.tempo.bpm === 120 && p2[p2.length - 1].expected_revision === 1 && / 120 BPM /.test(h2) && (await PL.page.inputValue(BPM)) === '120',
      `M-124: ×2 then doubles it back to 120 BPM, shown ("${h2.trim()}") and written on revision 1 (${p2.length - p2n} PUT, expected_revision ${p2.length ? p2[p2.length - 1].expected_revision : null})`)
    // U-82 parity: the agent's continuo_music_interpretation_write (the same PUT) is what the page shows when it opens the song.
    const ag = await PL.page.evaluate(v => window.fakeRest('/music/interpretation', { method: 'PUT', body: { track_sha256: 'b'.repeat(64), expected_revision: 2, value: { ...v, tempo: { ...v.tempo, bpm: 87 } } } }), p2[p2.length - 1].value)
    await pick('night-drive.wav'); await pick('long-song.wav'); await toBpm()
    await PL.page.waitForFunction(s => /^87 BPM$/.test((document.querySelector(s + '[data-testid="aud-sec-tempo-v"]') || {}).textContent || ''), SH, { timeout: 5000 }).catch(() => {}) /* Changed by w18-aedit item 5: the Tempo head */
    const h3 = await facts()
    PL.step(ag && ag.ok && / 87 BPM /.test(h3) && (await PL.page.inputValue(BPM)) === '87', `M-124 / U-82: the agent's interpretation write (87 BPM, revision ${ag && ag.revision}) is what the page shows after opening the song again ("${h3.trim()}", field ${await PL.page.inputValue(BPM)})`)
    await PL.shot('music-m124-half-1600')
    // The bench song (song-a.mp3) has no detected downbeat: the real contract (music_core/contracts.py) refuses a
    // regular grid without a Bar 1, so the preview failed, Save never enabled and ×1/2 wrote nothing. The fake does the same here.
    await boot()
    await PL.page.evaluate(L => {
      window.__fake.analyzeExtra[L] = { ...window.__fake.analyzeExtra[L], downbeats: [] }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/music/map/preview' && b.track_sha256 === L && b.value && b.value.tempo.grid_source === 'regular_grid' && b.value.downbeat.mode !== 'anchor') { window.__fake.tm.calls.push({ url, method: 'POST', body: b, refused: true }); return { ok: false, reason_code: 'invalid_music_interpretation' } }
        const out = await prev(url, opts)
        if (url === '/music/map/resolve' && b.track_sha256 === L && out && out.map && !(out.map.interpretation && out.map.interpretation.revision)) return { ...out, map: { ...out.map, downbeats: [], bars: [] } }
        return out
      }
    }, 'b'.repeat(64))
    await pick('long-song.wav'); await toBpm()
    const q0 = (await puts()).length
    await PL.page.click(MT + 'button[aria-label^="Half tempo"]')
    await PL.page.waitForFunction(n => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > n, q0, { timeout: 6000 }).catch(() => {})
    const q1 = await puts(), refused = await PL.page.evaluate(() => window.__fake.tm.calls.filter(c => c.refused).length), hn = await facts()
    const last = q1[q1.length - 1]
    PL.step(q1.length === q0 + 1 && last.value.tempo.bpm === 60 && last.value.downbeat.mode === 'anchor' && last.value.downbeat.anchor_seconds === 0.5 && / 60 BPM /.test(hn),
      `M-124 bench case: on a song with no detected downbeat ×1/2 puts Bar 1 on the first beat (0.5 s) so the regular grid is valid, and writes 60 BPM (${q1.length - q0} PUT, ${refused} previews refused, downbeat ${JSON.stringify(last && last.value.downbeat)}, header "${hn.trim()}")`)
  }
  // ---- 13. fs-music5: the orchestrator's review of the fs-music4 shots (checks/page-live/music-polish.cjs) ----
  if (part(13)) await require('./music-polish.cjs')(PL, { SH, MT, boot, pick, toBpm, setRange })()
}
