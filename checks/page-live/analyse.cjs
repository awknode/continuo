'use strict'
// Film Suite page-live section Analyse (run alone with --only Analyse): song analysis only on trigger (lane fs-inout, owner board E18).
// Opening a song never analyses it (/music/open; no /music/analyze, no /music/analyse/start). Before: time only (no bars,
// sections or beat lines; no tempo / meter facts; the length is in the head), IN-OUT works in seconds, "Beat here" is disabled,
// playback, hand markers and IN-OUT work. "Beats and sections" offers the engine (Beat This! the default, librosa) and Analyse.
// Running: a progress line over the waveform, "Analysing · N %" and Stop; Stop ends it and keeps nothing. Done: sections, bars and
// beat lines appear, the IN-OUT stays, the box is gone; reopening reuses the stored result (no second job). The agent's bridge
// actions analyse / stop_analysis do the same on the page. Both sizes (1600, 496 split pane).
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const boot = async () => {
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
    }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    // Changed by w17-ainspb item 1: the timing fake every other Audio section uses (4c2, music, audio-edit-tabs), so the map
    // resolves after the analysis; without it the Analysis section rightly offers "Read tempo again" instead of Re-analyse (Music R-17).
    await PL.page.evaluate(() => { window.__fake.unanalysed = true; window.__fake.analyseMs = 2500; window.__fake.tm = { calls: [], by: {}, conflict: false } })
    await PL.decideNoProject()
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForTimeout(400)
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForTimeout(1200)
  }
  const read = () => PL.page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const box = q('[data-testid="mpro-analyse-box"]'), prog = q('[data-testid="mpro-progress"]')
    const urls = (window.__fake.calls || []).map(c => typeof c === 'string' ? c : c.url)
    return {
      tl: !!q('[data-testid="mpro-tl"]'), mpro: (q('[data-testid="mpro"]') || {}).dataset ? q('[data-testid="mpro"]').dataset.analysis : null,
      sections: qa('[data-testid="mpro-section"]').length, downs: qa('.mpro-mk.is-down').length, beats: qa('.mpro-mk[data-kind="beat"], .mpro-dot').length,
      // p12-audb (AUD-019, charter audio owner decision 1): the tempo is read once, in the Audio header (aud-tempo).
      tempo: !!q('[data-testid="aud-tempo"]') && !q('[data-testid="mpro-tempo"]'), // Changed by w16-tv item 1 (Tafel 2 MOVED "toolbar facts -> bar facts": the meter is read in the bar's facts, the
      // length is the transport's song length; was mpro-meter / mpro-length in the old toolbar).
      meter: /^\d+\/\d+$/.test((q('[data-testid="aud-sec-meter-v"]') || {}).textContent || '') /* Changed by w18-aedit item 5 (AUD-136): the meter is read in the inspector Meter head; the header names the file only */, length: (q('[data-testid="mpro-transport"] [data-testid="mpro-total"]') || {}).textContent || null,
      box: box ? box.dataset.state : null, boxTitle: box ? ((box.querySelector('h3') || (box.closest('[data-blk="analysis"]') || box).querySelector('.fw-sec-t')) || {}).textContent : null, // Changed by w17-ainsp item 1 (Tafel 2 D2.s2b1: the box is the inspector's Analysis section)
      engine: (q('[data-testid="mpro-engine"]') || {}).value || null, engines: qa('[data-testid="mpro-engine"] option').map(o => o.textContent),
      analyse: q('[data-testid="mpro-analyse"]') ? q('[data-testid="mpro-analyse"]').textContent : null,
      beatHere: q('[data-testid="mpro-beat-here-off"]') ? q('[data-testid="mpro-beat-here-off"]').disabled : q('[data-testid="aud-tool-beat"]') ? q('[data-testid="aud-tool-beat"]').getAttribute('aria-disabled') === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */ : null, // Changed by w17-ainsp item 1: in Audio the one Beat here is the tool row's (Tafel 2a)
      status: (q('[data-testid="mpro-analyse-status"]') || {}).textContent || null, stop: !!q('[data-testid="mpro-analyse-stop"]'),
      prog: prog ? { w: prog.getBoundingClientRect().width, now: prog.getAttribute('aria-valuenow'), h: prog.getBoundingClientRect().height } : null,
      tlW: q('[data-testid="mpro-tl"]') ? q('[data-testid="mpro-tl"]').getBoundingClientRect().width : 0,
      inT: (q('[data-testid="mpro-in"]') || {}).value, outT: (q('[data-testid="mpro-out"]') || {}).value, len: (q('[data-testid="mpro-len"]') || q('[data-testid="mpro-length-field"]') || {}).value,
      io: (q('[data-testid="mpro-io"]') || {}).dataset ? q('[data-testid="mpro-io"]').dataset.state : null,
      starts: (window.__fake.analyseStarts || []).length, stops: window.__fake.analyseStops || 0, opens: window.__fake.openCalls || 0,
      analyzeCalls: urls.filter(u => u === '/music/analyze').length, startUrls: urls.filter(u => u === '/music/analyse/start').length,
      aside: !!q('[data-testid="fmu-aside"]'),
      overlap: (() => { const b = box && box.getBoundingClientRect(), t = q('[data-testid="mpro-tl"]') && q('[data-testid="mpro-tl"]').getBoundingClientRect(); return b && t ? !(b.left >= t.right - 1 || b.top >= t.bottom - 1 || b.right <= t.left + 1 || b.bottom <= t.top + 1) : null })()
    }
  }, SH)
  const setField = async (f, v) => { await PL.page.fill(SH + `[data-testid="mpro-${f}"]`, v); await PL.page.press(SH + `[data-testid="mpro-${f}"]`, 'Enter'); await PL.page.waitForTimeout(250) }
  const sizes = [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]
  for (const size of sizes) {
    PL.frame = size.frame
    await PL.page.setViewportSize(size.frame ? { width: 496 + 960, height: 790 } : { width: size.w, height: size.h })
    await boot()
    const at = `Analyse ${size.w}`
    // 1. Before: opening analysed nothing; time only.
    const r0 = await read()
    PL.step(r0.tl && r0.opens >= 1 && r0.starts === 0 && r0.startUrls === 0 && r0.mpro === 'none' && r0.sections === 0 && r0.downs === 0 && r0.beats === 0 && !r0.tempo && !r0.meter && r0.length === '0:30.000',
      `${at}: opening the song analyses nothing (opens ${r0.opens}, analyse starts ${r0.starts}); time only: no sections (${r0.sections}), bars (${r0.downs}) or beat lines (${r0.beats}), no tempo/meter, length ${r0.length}`)
    PL.step(r0.box === 'none' && ['Beats and sections', 'Analysis'].includes(r0.boxTitle) /* Changed by w17-ainsp item 1 */ && r0.engine === 'beat_this' && JSON.stringify(r0.engines) === '["Beat This!","librosa"]' && r0.analyse === 'Analyse' && r0.beatHere === true && !r0.status && !r0.prog && r0.overlap === false,
      `${at}: "Beats and sections" offers ${JSON.stringify(r0.engines)} (default ${r0.engine}) and "${r0.analyse}"; Beat here disabled (${r0.beatHere}); no progress yet; the box clears the timeline (${r0.overlap})`)
    // IN-OUT works before the analysis, in seconds.
    await setField('in', '0:10'); await setField('out', '0:12.5')
    const r1 = await read()
    PL.step(r1.io === 'range' && r1.inT === '0:10.000' && r1.outT === '0:12.500', `${at}: IN-OUT works without the analysis (${r1.inT}-${r1.outT}, ${r1.io})`)
    await PL.shot(`analyse-before-${size.w}`)
    // 2. Running: progress line + "Analysing · N %" + Stop; Stop keeps nothing.
    if (size.frame) {
      await PL.page.evaluate(() => { window.__fake.analyseHold = true })
      await PL.page.click(SH + '[data-testid="mpro-analyse"]'); await PL.page.waitForTimeout(1500)
      const r2 = await read()
      PL.step(r2.box === 'running' && /^Analysing · \d{1,2} %/.test(r2.status || '') && r2.stop && r2.prog && r2.prog.h === 2 && r2.prog.w > 0 && r2.prog.w < r2.tlW && r2.mpro === 'running' && r2.starts === 1,
        `${at}: running shows "${r2.status}", a 2 px progress line over the waveform (${r2.prog && Math.round(r2.prog.w)} of ${Math.round(r2.tlW)} px) and Stop`)
      await PL.shot(`analyse-running-${size.w}`)
      await PL.page.click(SH + '[data-testid="mpro-analyse-stop"]'); await PL.page.waitForTimeout(1200)
      const r3 = await read()
      PL.step(r3.stops === 1 && r3.box === 'none' && !r3.prog && r3.sections === 0 && r3.mpro === 'none' && r3.analyse === 'Analyse',
        `${at}: Stop ends it and keeps nothing (stops ${r3.stops}; back to "${r3.analyse}", sections ${r3.sections})`)
      await PL.page.evaluate(() => { window.__fake.analyseHold = false })
    }
    // 3. Done: choose librosa, Analyse; sections, bars and beats appear, IN-OUT stays, the box goes.
    await PL.page.selectOption(SH + '[data-testid="mpro-engine"]', 'librosa')
    await PL.page.click(SH + '[data-testid="mpro-analyse"]'); await PL.page.waitForTimeout(500)
    await PL.page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 9000 }).catch(() => {})
    await PL.page.waitForTimeout(500)
    const r4 = await read()
    const lastStart = await PL.page.evaluate(() => { const a = window.__fake.analyseStarts || []; return a[a.length - 1] || null })
    // Changed by w17-ainspb item 1: in Audio the analysis box is the inspector's Analysis section (Tafel 2 D2.s2a). Done = the
    // section stays, its head reads "<engine> · done", its body offers Re-analyse (no Analyse, no Stop, no progress).
    const head4 = await PL.page.evaluate(s => { const v = document.querySelector(s + '[data-testid="aud-sec-analysis-v"]'), sec = document.querySelector(s + '[data-testid="aud-sec-analysis"]'); return { v: v ? v.textContent : null, collapsed: sec ? sec.classList.contains('is-collapsed') : null } }, SH)
    if (head4.collapsed) { await PL.page.click(SH + '[data-testid="aud-sec-analysis"] .fw-sec-h'); await PL.page.waitForSelector(SH + '[data-testid="mpro-analyse-box"]', { timeout: 3000 }) }
    const r4b = await read()
    PL.step(r4.mpro === 'done' && r4.sections === 4 && r4.downs > 0 && r4.tempo && r4.meter && /^\S.* · done$/.test(head4.v || '') && r4b.box === 'done' && r4b.analyse === 'Re-analyse' && !r4b.stop && !r4b.status && !r4b.prog && r4.inT === '0:10.000' && r4.outT === '0:12.500' && lastStart && lastStart.engine === 'librosa',
      `${at}: done: sections ${r4.sections}, bars ${r4.downs}, tempo + meter shown; the Analysis section reads "${head4.v}" and offers "${r4b.analyse}" (state ${r4b.box}, stop ${r4b.stop}); the IN-OUT stays (${r4.inT}-${r4.outT}); the chosen engine was sent (${lastStart && lastStart.engine})`)
    await PL.shot(`analyse-done-${size.w}`)
    // 4. Reopen: the stored result is reused (no new job).
    const before = r4.starts
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH); await PL.page.waitForTimeout(900)
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH); await PL.page.waitForTimeout(1200)
    const r5 = await read()
    PL.step(r5.mpro === 'done' && r5.sections === 4 && r5.starts === before && (r5.box === null || r5.box === 'done') /* Changed by w17-ainsp item 1 */, `${at}: reopening the song reuses the stored analysis (sections ${r5.sections}; analyse starts ${before} -> ${r5.starts})`)
  }
  // 5. Agent parity: the bridge's analyse / stop_analysis act on the page like the buttons.
  PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 }); await boot()
  const send = (action, payload) => PL.page.evaluate(([action, payload]) => {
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
  const ack = id => PL.page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 6000 }).then(() => PL.page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
  await PL.page.evaluate(() => { window.__fake.analyseHold = true })
  const s1 = await ack(await send('analyse', { engine: 'beat_this' })); await PL.page.waitForTimeout(800)
  const ra = await read()
  const snap = await PL.page.evaluate(() => { const M = window.__fake.music; const st = M.states[M.states.length - 1]; return st && st.analysis })
  const s2 = await ack(await send('stop_analysis', {})); await PL.page.waitForTimeout(900)
  const rb = await read()
  PL.step(s1 && s1.ok && s1.applied && s1.applied.engine === 'beat_this' && ra.box === 'running' && snap && snap.status === 'loading' && s2 && s2.ok && rb.box === 'none' && rb.stops >= 1,
    `Analyse agent parity: the bridge's analyse starts the same job the button does (${JSON.stringify(s1 && s1.applied)}; page ${ra.box}, snapshot ${snap && snap.status}); stop_analysis = Stop (${JSON.stringify(s2 && s2.applied)}, page ${rb.box})`)
  await PL.page.evaluate(() => { window.__fake.analyseHold = false; window.__fake.unanalysed = false })
  PL.frame = null
}
