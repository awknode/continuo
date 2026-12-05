'use strict'
// Film Suite page-live section W30Fix3 (--only W30Fix3): lane w30-fix3.
// Item 1 (P1 VID-168, the artist's window: Sample film 9 Video, Sample film 2 Audio): opening Video or Audio said
// "Media folders could not be updated (the project changed)": the Video view (mounted, hidden, under Audio too) added the
// keyframe pictures' folders to the project's approved roots on open, including Image's staged opening frame in the app
// cache (prepared/opening-frames, which the backend accepts as staged input without any root). Reference: Resolve /
// Premiere never change a project's media management by opening a page; a folder joins only on the artist's action.
// Step: the project state holds a staged opening frame and a picture from an unapproved folder as keyframes; opening
// Video and then Audio writes nothing (no metadata PUT, no state PUT, no warning). Generate (the artist's action) adds
// only the unapproved folder, never the app-cache folder.
const path = require('path')
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const ITEMS = (process.env.W30F_ITEMS || '1,4,5').split(',')
  if (ITEMS.includes('1')) {
    const SROOT = 'D:\\Sample film 9', STAGED = 'C:\\Users\\artist\\AppData\\Local\\hermes\\film-suite\\prepared\\opening-frames\\' + 'ab'.repeat(32) + '.png'
    const OTHER = 'D:\\Stills\\harbour-dawn.png'
    const W27 = fs.readFileSync(path.join(__dirname, 'video-rows.cjs'), 'utf8')
    const FRESH = { ...JSON.parse(W27.match(/const FRESH = (\{.*\})\r?\n/)[1]), approvedRoots: [SROOT],
      keyframes: [{ id: 'a'.repeat(32), source: STAGED, frame: 0, fit: 'original' }, { id: 'b'.repeat(32), source: OTHER, frame: 96, fit: 'original' }], h3Prompt: 'Harbour at dawn, slow push in', musicTrack: '' }
    const SPROJECT = { project_id: 'prj_' + '30'.repeat(16), name: 'Sample film 9', revision: 2, approved_roots: [SROOT] }
    const SH = '[data-slot="shoot"] '
    const SEED = () => {
      const base = window.fakeRest
      const P = window.__w30v = { calls: 0, rev: 3, state: null, puts: [], meta: [], notes: [] }
      P.calls = 0
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        P.calls += 1
        if (url === '/projects/state' && opts.method === 'PUT') { P.puts.push(b); P.rev += 1; P.state = JSON.parse(JSON.stringify(b.state || {})); return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-08T13:40:00Z', state: P.state } }
        if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-08T13:40:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
        if (url === '/projects/metadata' && opts.method === 'PUT') { P.meta.push(JSON.parse(JSON.stringify(b))); return { revision: (b.expected_revision || 2) + 1 } }
        return base(url, opts)
      }
    }
    PL.frame = null
    await page.goto('about:blank')
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'timeline', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(SPROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: 3, state: FRESH }
    await page.evaluate(([p, shoot]) => {
      window.__w30v.state = JSON.parse(JSON.stringify(shoot.state))
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: { ...p, shoot }, shoot }) : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, [SPROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    // Signal: the restored keyframe track shows both pictures (the state is applied).
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]')
    await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return !c || c.dataset.page === 'music' }, null, { timeout: 6000 })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]:not([hidden])', { timeout: 8000 })
    // Signal for "nothing more comes": the page's backend calls stop (the call count holds over 30 animation frames).
    await page.evaluate(() => new Promise(done => { let last = -1, still = 0; const tick = () => { const n = window.__w30v.calls; if (n === last) still += 1; else { still = 0; last = n } if (still >= 30) done(); else requestAnimationFrame(tick) }; tick() }))
    const r = await page.evaluate(([s, fresh]) => ({ meta: window.__w30v.meta.map(m => m.approved_roots), puts: window.__w30v.puts.length,
      changed: window.__w30v.puts.map(p => Object.keys({ ...fresh, ...p.state }).filter(k => JSON.stringify(p.state[k]) !== JSON.stringify(fresh[k])).map(k => [k, fresh[k], p.state[k]])),
      warn: [...document.querySelectorAll('[role="status"], [role="alert"], .is-warn')].map(e => e.textContent).filter(t => /folder/i.test(t)) }), [SH, FRESH])
    PL.step(r.meta.length === 0 && r.puts === 0 && r.warn.length === 0,
      `W30F-1a 1600 (VID-168): opening Video and Audio with a staged opening frame and an unapproved picture as keyframes writes nothing: metadata PUTs ${JSON.stringify(r.meta)}, state PUTs ${r.puts} (changed keys ${JSON.stringify(r.changed)}), folder notes ${JSON.stringify(r.warn)}`)
    await PL.shot('w30-fix3-vid168-open-1600')
    // Audio (Sample film 2): a song of the project's sound/ subfolder opens without a folder write.
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]')
    const AUD = '[data-slot="shoot"] '
    await page.waitForSelector(AUD + '[data-testid="fmu"]', { timeout: 8000 })
    const metaBefore = await page.evaluate(() => window.__w30v.meta.length)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['D:\\Sample film 9\\sound\\song-a.mp3'] })
    await require('./audio-edit-open-song.cjs')(page, AUD)
    const opened = await page.waitForFunction(() => /song-a/.test(window.__fake && JSON.stringify(window.__fake.musicStates || '') || '') || [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fmu-track"], [data-slot="shoot"] [data-testid="aud-file-facts"]')].some(e => /song-a/.test(e.textContent)), null, { timeout: 8000 }).then(() => true, () => false)
    await page.evaluate(() => new Promise(done => { let last = -1, still = 0; const tick = () => { const n = window.__w30v.calls; if (n === last) still += 1; else { still = 0; last = n } if (still >= 30) done(); else requestAnimationFrame(tick) }; tick() }))
    const ra = await page.evaluate(() => ({ meta: window.__w30v.meta.map(m => m.approved_roots), note: (document.querySelector('[data-testid="fmu-folder-note-ok"]') || {}).isConnected || false }))
    PL.step(opened && ra.meta.length === metaBefore && !ra.note,
      `W30F-1c 1600 (VID-168 Audio): opening sound\\song-a.mp3 of the approved project folder writes no folder (metadata PUTs ${JSON.stringify(ra.meta)}, folder note ${ra.note}, opened ${opened})`)
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]:not([hidden])', { timeout: 8000 })
    // The artist's action: Generate adds the unapproved picture's folder, never the app-cache folder.
    const gen = SH + '[data-testid="fsh-generate"]'
    const hasGen = await page.waitForSelector(gen + ':not([disabled])', { timeout: 6000 }).then(() => true, () => false)
    const why = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-generate"]') || {}).title || '', SH)
    if (hasGen) await page.click(gen)
    const asked = await page.waitForFunction(() => window.__w30v.meta.length > 0, null, { timeout: 6000 }).then(() => true, () => false)
    const m = await page.evaluate(() => window.__w30v.meta.map(x => x.approved_roots))
    const flat = m.flat()
    PL.step(hasGen && asked && flat.includes('D:\\Stills') && !flat.some(x => /prepared/i.test(x)),
      `W30F-1b 1600 (VID-168): Generate (enabled ${hasGen}, title "${why}") adds the picture's folder only: ${JSON.stringify(m)}`)
  }
  // Item 4 (P2 VID-167 + VID-165, Sample film 9): Video on Extend with Duration 3 s (Extend 2-14), then the Mode switch to
  // Keyframes (H3 Frames, 4-15): the length clamps to 4 s (Resolve / Premiere clamp a value to the new field's limits);
  // typed out of range (16) the field says its range next to it, and the sound never says "This sound cannot be used here"
  // for a length (the sound check answers problem_field duration_seconds, as continuo_h3_sound_check does).
  if (ITEMS.includes('4')) {
    const SROOT = 'D:\\Sample film 9', PAD = SROOT + '\\sound\\harbour-pad.mp3'
    const W27 = fs.readFileSync(path.join(__dirname, 'video-rows.cjs'), 'utf8')
    const FRESH = { ...JSON.parse(W27.match(/const FRESH = (\{.*\})\r?\n/)[1]), approvedRoots: [SROOT], selectedTargetId: 'minimax-h3-extend-mctx-v1', h3Duration: 3,
      catalogDrafts: { 'comfyui-local|minimax-h3-frames-v1': { prompt: '', values: {}, media: {}, sound: { audios: [], clipSound: [], track: { source: PAD, start: null, end: null } } } } }
    const SPROJECT = { project_id: 'prj_' + '31'.repeat(16), name: 'Sample film 9', revision: 2, approved_roots: [SROOT] }
    const SH = '[data-slot="shoot"] '
    const SEED = () => {
      const base = window.fakeRest
      const P = window.__w30d = { rev: 3, checks: [] }
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/projects/state' && opts.method === 'PUT') { P.rev += 1; return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-08T13:40:00Z', state: b.state } }
        if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 2) + 1 }
        if (url === '/generation/sound/check') {
          const d = b.args && b.args.duration_seconds
          P.checks.push(d)
          // The backend's answer (h3_sound_1.py, w30-fix3): a length outside 4-15 is a Duration problem, never the sound's.
          if (!(Number.isInteger(d) && d >= 4 && d <= 15)) return { limit_seconds: 15, min_seconds: 2, max_seconds: 15, items: [], total_seconds: 0, problem: 'Duration must be a whole number from 4 to 15 s', problem_field: 'duration_seconds', duration_range: { min: 4, max: 15 } }
          return { limit_seconds: 15, min_seconds: 2, max_seconds: 15, items: [{ key: 'sound_track/0', seconds: 7, used_seconds: 5.2, start: 0, role: 'sound_track' }], total_seconds: 0, problem: null, shot_seconds: d + 0.2 }
        }
        return base(url, opts)
      }
    }
    PL.frame = null
    await page.goto('about:blank')
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'timeline', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(SPROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: 3, state: FRESH }
    await page.evaluate(([p, shoot]) => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: { ...p, shoot }, shoot }) : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, [SPROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-extend-mctx-v1', SH, { timeout: 8000 })
    const ctl = SH + '[data-testid="fsh-ctl-duration_seconds"]'
    const showCtl = async () => { if (!(await page.evaluate(c => { const e = document.querySelector(c); return Boolean(e && e.getClientRects().length) }, ctl))) { await page.click(SH + '[data-testid="fsh-sec-generation"] .fw-sec-h', { timeout: 3000 }); await page.waitForSelector(ctl, { timeout: 3000 }) } }
    await showCtl()
    const v0 = await page.inputValue(ctl)
    const mode = SH + '[data-testid="fsh-mode-switch"] [data-mode="keyframes"]'
    await page.waitForSelector(mode, { timeout: 4000 })
    await page.click(mode)
    await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-frames-v1', SH, { timeout: 4000 })
    await showCtl()
    await page.waitForFunction(c => (document.querySelector(c) || {}).value === '4', ctl, { timeout: 3000 }).catch(() => {})
    const a = await page.evaluate(([s, c]) => { const e = document.querySelector(c); const row = e && e.closest('.fw-prow')
      return { value: e && e.value, invalid: e && e.getAttribute('aria-invalid'), rowInvalid: Boolean(row && row.classList.contains('is-invalid')), why: (document.querySelector(s + '[data-testid="fsh-generate-why"]') || {}).textContent || '' } }, [SH, ctl])
    PL.step(v0 === '3' && a.value === '4' && a.invalid !== 'true' && !a.rowInvalid && !/sound cannot be used/i.test(a.why),
      `W30F-4a 1600 (VID-167): Extend 3 s -> Keyframes (H3 Frames 4-15) clamps the Duration to ${a.value} (was ${v0}); field valid ${a.invalid !== 'true'}, no sound sentence ("${a.why}")`)
    await page.fill(ctl, '16')
    await page.waitForFunction(c => (document.querySelector(c) || {}).getAttribute('aria-invalid') === 'true', ctl, { timeout: 3000 }).catch(() => {})
    await page.waitForFunction(() => window.__w30d.checks.includes(16), null, { timeout: 4000 }).catch(() => {})
    await page.waitForFunction(s => !/Checking the sound/.test((document.querySelector(s + '[data-testid="fsh-generate-why"]') || {}).textContent || ''), SH, { timeout: 4000 }).catch(() => {})
    const b = await page.evaluate(([s, c]) => { const e = document.querySelector(c); const w = document.querySelector(s + '[data-testid="fsh-ctl-duration_seconds-why"]'); const wr = w && w.getBoundingClientRect(), er = e && e.getBoundingClientRect()
      return { invalid: e && e.getAttribute('aria-invalid'), near: (w && w.textContent) || '', sameRow: Boolean(wr && er && Math.abs((wr.top + wr.bottom) / 2 - (er.top + er.bottom) / 2) < er.height), why: (document.querySelector(s + '[data-testid="fsh-generate-why"]') || {}).textContent || '',
        sound: [...document.querySelectorAll(s + '[data-testid^="fsh-sound"]')].map(x => x.textContent).join(' | ') } }, [SH, ctl])
    PL.step(b.invalid === 'true' && /4–15/.test(b.near) && b.sameRow && !/sound cannot be used/i.test(b.why + ' ' + b.sound),
      `W30F-4b 1600 (VID-165): Duration 16 on H3 Frames says its range next to the field ("${b.near}", same row ${b.sameRow}); the sound says nothing about it (why "${b.why}", sound "${b.sound.slice(0, 120)}")`)
    await PL.shot('w30-fix3-vid165-duration-1600')
  }
  // Item 5 (P2 AUD-155, beat120-sample.wav: the map's downbeats equal the beats from 14.26 s; the Bars lane numbered 1-81 in
  // 48 s, Hermes said bars 81 with beats_per_bar null and the meter ambiguous). Reference: Logic / Ableton show bars only
  // from a time signature; without one, beats. With the meter ambiguous the page numbers no bars and says "Beats only ·
  // meter unsure"; Hermes' music.timing.bars is null. With the meter confirmed (fixed 4, a downbeat every 4th beat) the bars
  // come from that grid.
  if (ITEMS.includes('5')) {
    const SH = '[data-slot="shoot"] '
    const PROJECT = { project_id: 'prj_' + '55'.repeat(16), name: 'Sample film 2', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
    const run = async meterFixed => {
      const FAKE = `(${(fixed => {
        const base = window.fakeRest
        // 30 s (the fake file's length) at 120 BPM: beats every 0.5 s; from 14.26 s the downbeats sit on EVERY beat (the
        // detector's error on beat120-sample.wav).
        const beats = Array.from({ length: 59 }, (_, i) => i * 0.5 + 0.26)
        const downs = fixed ? beats.filter((t, i) => i % 4 === 0) : beats.filter(t => t >= 14.26)
        const meter = fixed ? { status: 'fixed', beats_per_bar: 4 } : { status: 'ambiguous', beats_per_bar: null }
        const bars = fixed ? Array.from({ length: 14 }, (_, i) => ({ bar_id: 'bar.' + String(i + 1).padStart(6, '0'), number: i + 1, start_seconds: 0.26 + i * 2, end_seconds: 0.26 + (i + 1) * 2 })) : []
        const map = { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), interpretation: { scope: { kind: 'default' }, revision: 0 }, tempo: { grid_source: 'detected_beats', bpm: 120 },
          beats: beats.map(t => ({ time_seconds: t })), downbeats: downs.map(t => ({ time_seconds: t })), bars, meter }
        window.fakeRest = async (url, opts = {}) => {
          const b = opts.body || {}
          if (url === '/music/analyze' && String(b.path || '').includes('long-song')) {
            const a = await base(url, opts)
            return a && !a.error ? { ...a, beats, downbeats: downs, meter: fixed ? { value: 4, status: 'fixed' } : { status: 'ambiguous', candidates: [{ value: 4 }] }, tempo_global: { bpm: 120, confidence: 0.4, status: 'fixed' } } : a
          }
          if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
          if (url === '/music/evidence/read') return { ok: true, evidence: { schema: 'studio.music-evidence/1', families: { tempo: { candidates: [{ candidate_id: 'cand1', bpm: 120, source: 'beat tracker', relation: 'none', confidence: 0.4 }] }, meter: fixed ? { status: 'fixed', candidates: [{ value: 4 }] } : { status: 'ambiguous', candidates: [] }, downbeats: { status: 'available', events: downs.map(t => ({ time_seconds: t })) } } } }
          if (url === '/music/interpretation/read') return { ok: true, exists: false }
          if (url === '/music/map/resolve') return { ok: true, map }
          return base(url, opts)
        }
      }).toString()})(${meterFixed})`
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
      // As P13bAudio's boot: on the shoot module the Start screen arrives after the first context request is answered.
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForSelector('[data-testid="project-start"]', { timeout: 250 }).catch(() => {}); await page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click()
      await page.waitForSelector('[data-seg="music"]', { timeout: 6000 })
      await page.click('[data-seg="music"]')
      await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 8000 })
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
      await require('./audio-edit-open-song.cjs')(page, SH)
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 15000 })
      await page.waitForSelector(SH + '[data-testid="fmu-timing-state"]', { timeout: 15000 })
      // Signal: the published state carries the timing block of this song.
      await page.waitForFunction(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return Boolean(st && st.music && st.music.timing) }, null, { timeout: 8000 })
      return page.evaluate(s => { const M = window.__fake.music; const st = M.states[M.states.length - 1]
        return { nums: [...document.querySelectorAll(s + '[data-testid="aud-bar-n"]')].map(e => Number(e.textContent)), nobars: (document.querySelector(s + '[data-testid="mpro-nobars"]') || {}).textContent || '',
          hermes: st.music.timing } }, SH)
    }
    const amb = await run(false)
    PL.step(amb.nums.length === 0 && /Beats only/.test(amb.nobars) && (amb.hermes.bars === null || amb.hermes.bars === undefined),
      `W30F-5a 1600 (AUD-155): meter ambiguous, downbeats on every beat from 14.26 s: no bar numbers (${amb.nums.length}, max ${Math.max(0, ...amb.nums)}), the ruler says "${amb.nobars}", Hermes reads bars ${JSON.stringify(amb.hermes.bars)} beats_per_bar ${JSON.stringify(amb.hermes.beats_per_bar)}`)
    await PL.shot('w30-fix3-aud155-ambiguous-1600')
    const fix = await run(true)
    PL.step(fix.nums.length >= 8 && Math.max(...fix.nums) <= 15 && !fix.nobars,
      `W30F-5b 1600 (AUD-155): meter fixed 4: bars from the grid, numbered ${fix.nums[0]}..${Math.max(0, ...fix.nums)} (${fix.nums.length} shown, at most 15 bars in 30 s of 4/4 at 120), Hermes bars ${JSON.stringify(fix.hermes.bars)}`)
  }
}
