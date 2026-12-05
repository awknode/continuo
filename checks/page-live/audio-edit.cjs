'use strict'
// Film Suite page-live section AudioEdit (run alone with --only AudioEdit): the Audio page's Edit half (lane w3-audio,
// boards E15 ① and E18). Create | Edit in the header with the open file; before an analysis the header says only what
// the file says ("0:30 · 48 kHz · stereo", from /media/probe) and the ruler has no bars; "Beats and sections" offers
// Analyse; after it the header reads the analysis ("0:30 · 120 BPM · 4/4 · A minor") and bars appear. The IN-OUT sign
// is the shared E17 one. 1600x1000, 1280x800, 1024x768 and the 496x790 pane, dark and light.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  const PROBE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) { (window.__probeCalls = window.__probeCalls || []).push(b.path); return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' } }
      if (url === '/music/analyze') { const a = await base(url, opts); return a && typeof a === 'object' ? { ...a, key: 'A', mode: 'minor', key_confidence: 0.8 } : a }
      return base(url, opts)
    }
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: PROBE })
    await page.evaluate(() => { window.__fake.unanalysed = true; window.__fake.analyseMs = 1200 })
    await PL.decideNoProject()
    await page.click('[data-seg="music"]'); await page.waitForTimeout(400)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForTimeout(1300)
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const vis = e => e && e.getClientRects().length
    const head = q('[data-testid="fmu-controls"]'), file = q('[data-testid="aud-file"]')
    const hb = head && head.getBoundingClientRect(), fb = file && file.getBoundingClientRect()
    const seg = qa('[data-testid="aud-mode"] button').filter(vis).map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)
    const small = (head ? [...head.querySelectorAll('*')] : []).filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < (window.__typeFloor || 12)).map(e => e.textContent.slice(0, 30))
    const tiny = (head ? [...head.querySelectorAll('button')] : []).filter(vis).filter(b => b.getBoundingClientRect().height < 24).map(b => b.textContent)
    return { seg, name: (q('[data-testid="fmu-track"]') || {}).textContent || '', facts: (q('[data-testid="aud-file-facts"]') || {}).textContent || '', tempoV: (q('[data-testid="aud-sec-tempo-v"]') || {}).textContent || '', keyV: (q('[data-testid="aud-sec-key-v"]') || {}).textContent || '', meterV: (q('[data-testid="aud-sec-meter-v"]') || {}).textContent || '', len: (q('[data-testid="mpro-total"]') || {}).textContent || '',
      // Changed by w16-tv item 2 (DESIGN.md Time view: the bar numbers are their own Bars lane; was mpro-bl in the ruler).
      bars: qa('[data-testid="aud-bar-n"]').length, box: q('[data-testid="mpro-analyse-box"]') && q('[data-blk="analysis"] [data-testid="mpro-analyse"]') && q('[data-testid="mpro-analyse"]').textContent === 'Analyse' ? (q('[data-blk="analysis"] .fw-sec-t') || {}).textContent || null : null, /* Changed by w17-ainsp item 1 (Tafel 2 D2.s2b1: the analyse box is the inspector's Analysis section; was the h3 "Beats and sections"); the section must also hold Analyse */ analysis: (q('[data-testid="mpro"]') || {}).dataset ? q('[data-testid="mpro"]').dataset.analysis : null,
      inside: hb && fb ? fb.right <= hb.right + 1 && fb.left >= hb.left - 1 : false, small, tiny, probes: (window.__probeCalls || []).length }
  }, SH)
  const SIZES = [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }, { width: 496, height: 790 }]
  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    const r0 = await read()
    PL.step(JSON.stringify(r0.seg) === '["Create","Edit*"]' && r0.name === 'long-song.wav' && r0.facts === '' /* Changed by w18-aedit item 5 (AUD-136; board 2a header = file name; was ' · 0:30 · 48 kHz · stereo'): the length is the transport's */ && r0.len === '0:30.000' && r0.bars === 0 && r0.box === 'Analysis' && r0.analysis === 'none' && r0.probes === 0 /* Changed by w18-aedit item 5 (AUD-136; was probes >= 1): the header no longer shows rate/channels, so the file is not probed for them */ && r0.inside,
      `AE ${W}: Create | Edit with the open file; before the analysis only the file's facts ("${r0.name}${r0.facts}"), no bars (${r0.bars}), the Analysis section offers Analyse ${JSON.stringify({ len: r0.len, box: r0.box, analysis: r0.analysis, probes: r0.probes, inside: r0.inside })}`)
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await page.waitForTimeout(200)
      const r = await read()
      PL.step(r.small.length === 0 && r.tiny.length === 0 && r.inside, `AE ${W} ${mode}: the Edit header has nothing under the type floor, controls >= 24 px, the file line inside ${JSON.stringify({ small: r.small, tiny: r.tiny })}`)
      await PL.shot(`audio-edit-before-${W}-${mode}`)
    }
    await paint(null)
    await page.click(SH + '[data-testid="mpro-analyse"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 9000 }).catch(() => {})
    await page.waitForTimeout(500)
    const r1 = await read()
    PL.step(r1.analysis === 'done' && r1.facts === '' && r1.tempoV === '120? BPM' && r1.meterV === '4/4' && r1.keyV === 'A minor' /* Changed by p13-aud item 3 (AUD-061; was '120 BPM'): confidence 0.35 carries the one mark; Changed by w18-aedit item 5 (AUD-136; was the header facts ' · 0:30 · 120? BPM · 4/4 · A minor'): the inspector heads Tempo, Meter, Key read the analysis, the header stays the file name */ && r1.bars > 0 && r1.box === null,
      `AE ${W}: after Analyse the inspector reads the analysis (Tempo ${r1.tempoV}, Meter ${r1.meterV}, Key ${r1.keyV}; header facts "${r1.facts}"), bars appear (${r1.bars}), the box is gone`)
    await PL.shot(`audio-edit-done-${W}`)
  }
  await page.evaluate(() => { window.__fake.unanalysed = false })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
