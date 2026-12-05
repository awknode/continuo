'use strict'
// Continuo page-live section P12Cut (lane p12-cut; run alone with --only P12Cut). Fixture checks/fixtures/timeline/sample-cut.json,
// reshaped per case; the fake apply runs the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, published
// state, finished animations), never fixed waits. Items (P12_CUT_ITEMS, default all):
//   1 CUT-043 / GEM-007 (charter cut decision 1, board E7-resolve): Deliver shows the cut read-only, never a second multitrack:
//     no tl-tracks inside Deliver, exactly one cut strip (tl-deliver-strip) with the render range, no control inside it
//     (button, input, select, contenteditable, tabindex), a click on it moves the playhead only (no apply sent); the
//     offline fact "Offline: 1 picture clip." appears exactly once on the page (text nodes, screen-reader text included);
//     1600 and 496, dark and light
//   2 (lane p12-cutb; owner answers 2, 3; Resolve's Deliver timeline [board E7-resolve]): the read-only strip has a plain,
//     non-interactive name column, one name per row (V1, V2, A-tracks, Music; Markers only when the cut has markers: a
//     cut without markers has no Markers row), every name whole and not clipped; the strip fits the render range: Entire
//     timeline = frame 0 to the end of the cut including a black tail past the picture, IN–OUT = that range; 1600 and 856, dark
//   3 GEM-045 (charter cut decision 3; OpenMontage README:600): the bundle's rateOfFps keeps 47.952 as 48000/1001 (never
//     48/1) and 47.95 as its own rational; a 47.952 fps clip (source_rate 48000/1001) in a 24 fps cut is named once in Cut
//     (tl-rate-notice "<clip> 47.952 fps · cut 24 fps"), a cut of 24 fps clips only shows no notice; 1600, dark
//   5 CUT-043 (lane p12-cutb; Premiere Essential Sound auto-ducking [PR-DUCK], filmcraft [FC-A:504-507]): ducking is on by
//     default in the cut: adding a dialogue sound (the + Sound menu, one audio/add) leaves the music clip with auto volume
//     keys drawn on its line and a ducked span (canvas hook), in the same revision as the add; the Duck popover reads On and
//     offers Off; after Off it reads Off and a further dialogue add draws no keys; the backend's notice ("Speech detector not
//     installed · ducking is off") is shown once in Cut; 1600, dark
//   4 CUT-006 (Resolve render queue [RV-RQ]; filmcraft queue snapshot [FC-A:696-700]): after an app restart the queue the
//     backend read back from the project is complete on Deliver (done, cancelled, and the job that was rendering as
//     "Failed: App closed while rendering"); its Render again is enabled although this page never added it and sends
//     the queue's again action; a cancelled job reads "Cancelled · nothing was kept" (GEM-058 words); 1600, dark
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P12Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '12'.repeat(16), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P12_CUT_ITEMS || '1,2,3,4,5').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const OFFLINE_ID = 'c_3'
  const sourcesOf = (state, offline = true) => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => offline && i.id === OFFLINE_ID
    ? { ref: i.source.ref, status: 'offline', reason: 'missing file' }
    : { ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') })
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        if (url === '/projects/timeline/export/queue') {
          ;(T.queueCalls = T.queueCalls || []).push(body)
          // routes/projects/timeline_deliver_1.py: again renders a stored job's request as a new job (404 when unknown).
          if (body.action === 'again') {
            const old = (T.jobs || []).find(j => j.job_id === body.job_id)
            if (!old || !old.settings) return { error: { code: 'job_unknown', message: 'Export job is unknown' } }
            const n = Math.max(...T.jobs.map(j => j.number)) + 1
            const job = { job_id: 'tlexp_' + String(n).padStart(32, '0'), kind: old.kind, state: 'waiting', number: n, progress: 0, stage: '', elapsed_ms: 0, label: old.label, settings: old.settings, position: 1 }
            T.jobs.push(job)
            return { schema: 'studio.timeline-export-queue/1', action: 'again', again: job.job_id, jobs: T.jobs, running: null, waiting: 1 }
          }
          return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs || [], running: null, waiting: 0 }
        }
        if (url === '/projects/timeline/export/check') {
          const gone = (T.offline || []).filter(id => { if (!body.range) return true; const a = T.at[id]; return a && a[0] < body.range.out_frame && body.range.in_frame < a[1] })
          const items = gone.length ? [{ code: 'offline', severity: 'block', clips: gone, fix: 'locate', message: `Offline: ${gone.length} picture clip${gone.length > 1 ? 's' : ''}.`, hint: 'The files moved; the export refuses offline sources.' }] : []
          return { schema: 'studio.timeline-export-check/1', ok: !gone.length, blocking: gone.length ? 1 : 0, warnings: 0, rate: { num: 24, den: 1 }, items, package_name: 'Harbour-Demo_deliver_free_1_20261031-120000', package_stamp: '20261031-120000' }
        }
        if (url === '/projects/timeline/export') { ;(T.exports = T.exports || []).push(body); return { error: { code: 'source_offline', message: 'not faked' } } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-31T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [], ...(T.ducking ? { ducking: T.ducking } : {}) }
        // routes/projects/timeline_audio_1.py + timeline_duck_1.py (p12-cutb): place the sound, then re-key every music track
        // whose ducking is on (no duck record = on) with the detector's regions, in the same revision.
        if (url === '/projects/timeline/audio/add') {
          ;(T.adds = T.adds || []).push(JSON.parse(JSON.stringify(body)))
          const place = body.place || {}
          if (place.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          const ref = T.soundRef
          const op = { op: 'place_audio', clip: { source: { kind: 'media', ref }, media_info: { frames: 48, sample_rate: 48000, channels: 1 }, source_rate: { num: 24, den: 1 }, label: 'line.wav' }, at_frame: place.at_frame, role: place.role || 'dialogue' }
          const O = window.__tlOps
          let out
          try { out = O.applyOps(T.state, [op]) } catch (e) { return { error: { code: e.code || 'invalid_op', message: String(e.message || e) } } }
          let state = out.state
          if (T.notice) T.ducking = { tracks: {}, notice: T.notice }
          else {
            const tl = state.timelines[0]
            const on = tl.tracks.filter(t => t.kind === 'audio' && t.role === 'music' && !(t.duck && t.duck.on === false))
            if (on.length) {
              const speech = {}
              for (const t of tl.tracks) if (t.kind === 'audio' && t.role === 'dialogue') for (const i of t.items) speech[i.source.ref] = T.speech
              const kept = on.map(t => [t.id, t.duck ? JSON.parse(JSON.stringify(t.duck)) : null])
              state = O.applyOps(state, [{ op: 'auto_duck', speech }]).state
              for (const [id, duck] of kept) { const t = state.timelines[0].tracks.find(x => x.id === id); if (duck) t.duck = duck; else delete t.duck }
            }
          }
          T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = state
          return { audio: [{ ref, name: 'line.wav', kind: 'audio', samples: 96000, sample_rate: 48000, channels: 1, duration_seconds: 2, codec: 'pcm', loudness: null }], errors: [],
            placed: { track: out.results[0].track, revision: T.revision, label: 'Add 1 sound', created: out.results[0].created, placed_refs: [ref], ...(T.notice ? { ducking: { notice: T.notice } } : {}) } }
        }
        if (url === '/projects/timeline/revisions') return { revisions: [{ revision: T.revision, label: '', by: 'artist', updated_at: '2026-10-31T12:00:00Z' }] }
        if (url === '/projects/timeline/apply') { T.applied.push(body); return window.__tlApply(T, body) }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      return base(url, opts)
    }
  }
  const fg = '#1f2328', primary = '#0053fd'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef1f6;--ui-bg-tertiary:#f2f4f8;--ui-text-primary:${fg};--ui-text-secondary:#4b5057;--ui-text-tertiary:#62676e;--ui-stroke-primary:#d0d6e0;--ui-stroke-secondary:#dde2ea;--ui-stroke-tertiary:#e7ebf0;--ui-bg-elevated:#ffffff;--ui-bg-primary:#ffffff}`
  const THEMES = [['dark', ''], ['light', LIGHT]]
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.tlTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const boot = async (w, h, state, offline = true) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map, off]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], checks: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [], offline: sources.filter(x => x.status === 'offline').length ? [off] : [], at: {} }
      let f = 0; for (const i of state.timelines[0].tracks.find(t => t.id === 'V1').items) { window.__tl.at[i.id] = [f, f + i.duration_frames]; f += i.duration_frames } }, [state, sourcesOf(state, offline), SAMPLE_CUT.map, OFFLINE_ID])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 12121 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  }
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))))
  const cut = () => clone(SAMPLE_CUT.state)
  const D = TL + '[data-testid="tl-deliver"] '
  const openDeliver = async () => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    await settle()
  }

  // ---- item 1: Deliver = one read-only cut strip, the offline fact once (CUT-043, GEM-007) ----
  if (ITEMS.includes('1')) for (const [name, css] of THEMES) for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await boot(w, h, cut()); await theme(css)
    await openDeliver()
    const g = await page.evaluate(s => {
      const root = document.querySelector(s.trim())
      const strips = [...root.querySelectorAll('[data-testid="tl-deliver-strip"]')]
      const strip = strips[0] || null
      const controls = strip ? [...strip.querySelectorAll('button, input, select, textarea, [contenteditable="true"], [tabindex]')].map(e => e.tagName + (e.dataset.testid ? '#' + e.dataset.testid : '')) : []
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let all = ''; for (let n = walk.nextNode(); n; n = walk.nextNode()) all += '\u0001' + n.textContent
      const fact = 'Offline: 1 picture clip.'
      const times = all.split(fact).length - 1
      const box = strip ? strip.getBoundingClientRect() : null
      return { tracks: root.querySelectorAll('[data-testid="tl-tracks"]').length, heads: root.querySelectorAll('.tlv-head, [data-testid^="tl-mute-"], [data-testid^="tl-locked-"]').length, strips: strips.length, controls, times,
        box: box ? { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) } : null,
        rows: strip && strip.querySelector('.tlv-tracks') ? strip.querySelector('.tlv-tracks').dataset.rows || '' : '', range: Boolean(strip && strip.querySelector('[data-testid="tl-deliver-dim-l"]')), layout: root.dataset.layout }
    }, D)
    PL.step(g.tracks === 0 && g.heads === 0 && g.strips === 1 && g.controls.length === 0 && g.box && g.box.w > 0 && g.box.h > 0 && g.range && / track:V1 /.test(' ' + g.rows + ' '),
      `${at} 1 ${w} ${name}: Deliver shows the cut as one read-only strip with the render range, no second multitrack (tl-tracks ${g.tracks}, track heads/mute/lock ${g.heads}, strips ${g.strips}, controls inside ${JSON.stringify(g.controls)}, strip ${JSON.stringify(g.box)}, rows "${g.rows}", range shade ${g.range}, layout ${g.layout})`)
    PL.step(g.times === 1, `${at} 1 ${w} ${name}: the offline fact "Offline: 1 picture clip." appears exactly once on Deliver (found ${g.times})`)
    if (g.strips === 1) {
      // A click on the strip seeks (the transport's timecode moves), never edits (no apply).
      const before = await page.evaluate(s => ({ tc: document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, applied: window.__tl.applied.length }), D)
      const b = g.box
      await page.mouse.click(b.x + Math.round(b.w * 0.6), b.y + Math.round(b.h / 2))
      await page.waitForFunction(([s, tc]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== tc, [D, before.tc], { timeout: 3000 }).catch(() => {})
      const after = await page.evaluate(s => ({ tc: document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, applied: window.__tl.applied.length }), D)
      PL.step(after.tc !== before.tc && after.applied === before.applied, `${at} 1 ${w} ${name}: a click on the strip moves the playhead (${before.tc} -> ${after.tc}) and edits nothing (applies ${before.applied} -> ${after.applied})`)
    }
    await PL.shot(`p12-cut-deliver-${w}-${name}`)
  }
  // ---- item 2 (p12-cutb): Deliver strip with names, no empty Markers band, fit to the render range ----
  if (ITEMS.includes('2')) for (const [w, h] of [[1600, 1000], [856, 1000]]) {
    // the sample cut (V1 314 f, V2, the song on M1 to frame 720, no markers) + a music clip on A1: the timeline ends at 720,
    // a black tail of 406 f past the picture.
    const tail = () => { const st = cut(); st.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [
      { id: 'mu1', type: 'clip', duration_frames: 400, source: { kind: 'media', ref: 'file:' + 'e'.repeat(64) }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 960, sample_rate: 48000, channels: 2 },
        record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '' }] }); return st }
    const strip = () => page.evaluate(s => {
      const st = document.querySelector(s + '[data-testid="tl-deliver-strip"]'), tr = st && st.querySelector('.tlv-tracks'), lanes = st && st.querySelector('[data-testid="tl-lanes"]')
      const names = st ? [...st.querySelectorAll('[data-testid="tl-ro-names"] .tlv-roname')].map(e => ({ row: e.dataset.row, text: e.textContent, whole: e.scrollWidth <= e.clientWidth + 1, h: Math.round(e.getBoundingClientRect().height) })) : []
      const ctl = st ? st.querySelectorAll('button, input, select, textarea, [contenteditable="true"], [tabindex]').length : -1
      return { rows: tr ? tr.dataset.rows : '', fit: tr ? tr.dataset.fit : '', names, ctl, start: lanes ? Number(lanes.dataset.start) : NaN, ppf: lanes ? Number(lanes.dataset.ppf) : NaN, w: lanes ? lanes.clientWidth : 0 }
    }, D)
    await boot(w, h, tail(), false)
    await openDeliver()
    const a = await strip()
    const rowKeys = a.rows.split(' ').filter(k => k !== 'ruler')
    const named = a.names.filter(n => n.row !== 'ruler')
    const end = a.start + a.w / a.ppf
    const want = rowKeys.map(k => (k === 'markers' ? 'Markers' : k === 'music' ? 'Music' : k.replace(/^track:/, ''))).join(',')
    PL.step(!rowKeys.includes('markers') && named.length === rowKeys.length && named.every(n => n.text && n.whole && n.h > 0) && a.ctl === 0 && named.map(n => n.text).join(',') === want && (w === 1600 ? want === 'V2,V1,A1,Music' : want === 'V1,Music'),
      `${at} 2 ${w} dark: the read-only strip names every row in a plain column (${JSON.stringify(named.map(n => n.text))}, whole ${named.every(n => n.whole)}, controls ${a.ctl}); a cut without markers has no Markers row (rows "${a.rows}")`)
    // Lane p13b-cut (CUT-117; Resolve Zoom to fit): the fit keeps a 20 px pad (RULER_LABEL_DX + RULER_EDGE) at both ends: frame 0 sits
    // 20 px (±0.5) right of the strip's left edge and frame 720 20 px (±1) left of its right edge (was: exactly the edges).
    PL.step(a.fit === '0-720' && Math.abs((0 - a.start) * a.ppf - 20) < 0.5 && Math.abs((end - 720) * a.ppf - 20) <= 1,
      `${at} 2 ${w} dark: Entire timeline: the strip fits frame 0 to 720 with a 20 px pad at both ends (the song's black tail past the 314 f picture included): fit ${a.fit}, view ${a.start.toFixed(1)}..${end.toFixed(1)} (${a.w} px, ppf ${a.ppf})`)
    if (w === 1600) await PL.shot('p12-cutb-deliver-strip-1600-dark')
    // IN–OUT: the strip fits that range (I / O at frames 48 and 143, then the IN – OUT render range).
    if (w === 1600) {
      const seek = f => page.evaluate(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.seek(f), [D, f])
      const tcNow = () => page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
      const t0 = await tcNow(); await seek(48); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t0], { timeout: 3000 })
      await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i')
      const t1 = await tcNow(); await seek(143); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t1], { timeout: 3000 })
      await page.keyboard.press('o')
      await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks')
      // Changed by w24-rest (maintainer review, replaces answer 3): IN–OUT keeps the whole cut in view; wait for the IN line.
      await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="tl-deliver-in-line"]')), D, { timeout: 4000 })
      await settle()
      const b = await strip()
      const fit = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks').dataset.fit, D)
      const e2 = b.start + b.w / b.ppf
      const dim = await page.evaluate(s => { const w = q => { const e = document.querySelector(s + q); return e ? Math.round(e.getBoundingClientRect().width) : -1 }; return { l: w('[data-testid="tl-deliver-dim-l"]'), r: w('[data-testid="tl-deliver-dim-r"]') } }, D)
      PL.step(fit === '0-720' && Math.abs((0 - b.start) * b.ppf - 20) < 0.5 && Math.abs((e2 - 720) * b.ppf - 20) <= 1 && Math.abs(dim.l - (20 + 48 * b.ppf)) <= 1 && dim.r >= Math.floor((720 - 144) * b.ppf),
        `${at} 2 1600 dark: IN–OUT 48..143: the strip keeps the whole cut 0..720 (20 px pad) and the dimmed outside reads at that scale (fit ${fit}, view ${b.start.toFixed(1)}..${e2.toFixed(1)}, dim ${JSON.stringify(dim)})`)
    }
    // A cut WITH markers keeps its named Markers row.
    const marked = tail(); marked.timelines[0].markers = [{ id: 'm1', frame: 96, duration_frames: 0, name: 'Shot 2', note: '', kind: 'note', color: '', shot_id: null, by: 'artist' }]
    await boot(w, h, marked, false)
    await openDeliver()
    const c = await strip()
    PL.step(c.rows.split(' ').includes('markers') && c.names.some(n => n.row === 'markers' && n.text === 'Markers' && n.whole),
      `${at} 2 ${w} dark: a cut with markers keeps the named Markers row (rows "${c.rows}", names ${JSON.stringify(c.names.map(n => [n.row, n.text, n.whole, n.h]))})`)
  }

  // ---- item 3: no silent fps rounding (GEM-045) ----
  if (ITEMS.includes('3')) {
    // The built rateOfFps with its module-level helpers (esbuild names them: STANDARD, gcd2, ...), run as the page runs it.
    const bundle = fs.readFileSync(process.argv[2], 'utf8')
    const m = bundle.match(/var STANDARD = [^\n]*\n(?:var [^\n]*\n)*function rateOfFps\(fps\) \{[\s\S]*?\n\}/)
    const fn = m ? new Function(`${m[0]}; return rateOfFps`)() : null
    const r1 = fn ? fn(47.952) : null, r2 = fn ? fn(47.95) : null
    PL.step(Boolean(fn) && r1.num === 48000 && r1.den === 1001 && Math.abs(r2.num / r2.den - 47.95) < 1e-9,
      `${at} 3: rateOfFps keeps the exact rate (47.952 -> ${JSON.stringify(r1)}, 47.95 -> ${JSON.stringify(r2)}), never the nearest integer`)
    const odd = cut(); const v1 = odd.timelines[0].tracks.find(t => t.id === 'V1')
    v1.items[1] = { ...v1.items[1], label: 'Harbour 48', source_rate: { num: 48000, den: 1001 } }
    for (const [state, want] of [[odd, 'Harbour 48 47.952 fps · cut 24 fps'], [cut(), null]]) {
      if (want === null) for (const t of state.timelines[0].tracks) for (const i of t.items || []) if (i.source_rate) i.source_rate = { num: 24, den: 1 }
      await boot(1600, 1000, state, false)
      await settle()
      const n = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-rate-notice"]')].map(e => ({ text: e.textContent, clips: e.dataset.clips, title: e.title })), TL)
      PL.step(want === null ? n.length === 0 : n.length === 1 && n[0].text === want && n[0].clips === v1.items[1].id && /48000\/1001/.test(n[0].title),
        `${at} 3 1600 dark: ${want === null ? 'a cut of 24 fps clips shows no rate notice' : 'a 47.952 fps clip in a 24 fps cut is named once with both rates'} ${JSON.stringify(n)}`)
      if (want) await PL.shot('p12-cut-rate-notice-1600-dark')
    }
  }
  // ---- item 4: the render queue after a restart (CUT-006) ----
  if (ITEMS.includes('4')) {
    await boot(1600, 1000, cut(), false)
    const label = 'Cut 1 · film · review'
    const jobs = [
      { job_id: 'tlexp_' + '1'.padStart(32, '0'), kind: 'fcpxml', state: 'done', number: 1, progress: 1, stage: 'done', elapsed_ms: 0, label: 'Cut 1 · fcpxml', settings: { kind: 'fcpxml', range: null }, result: { folder: 'output/Cut-1', files: { fcpxml: 'Cut-1.fcpxml' }, verification: { ok: true, storyline_clips: 12, music_clips: 1, moving_media_checked: 12 }, warnings: [] }, position: null },
      { job_id: 'tlexp_' + '2'.padStart(32, '0'), kind: 'film', state: 'cancelled', number: 2, progress: 0.3, stage: 'video', elapsed_ms: 0, label, settings: { kind: 'film', quality: 'review', range: null }, error: { code: 'cancelled', message: 'The export was cancelled.' }, position: null },
      { job_id: 'tlexp_' + '3'.padStart(32, '0'), kind: 'film', state: 'failed', number: 3, progress: 0.5, stage: 'video', elapsed_ms: 0, label, settings: { kind: 'film', quality: 'review', range: null }, error: { code: 'app_closed', message: 'App closed while rendering' }, position: null }]
    await page.evaluate(j => { window.__tl.jobs = j }, jobs)
    await openDeliver()
    await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="tl-deliver-job"]').length === 3, D, { timeout: 6000 }).catch(() => {})
    const q = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => ({ n: j.dataset.number, st: j.dataset.state, status: (j.querySelector('.tldq-status') || {}).textContent || '', word: (j.querySelector('.tldq-state') || {}).textContent || '' /* w16-dlv CUT-070 */, again: (b => b ? { disabled: b.disabled, title: b.title } : null)(j.querySelector('[data-testid="tl-deliver-again"]')) })), D)
    const by = n => q.find(x => x.n === String(n)) || {}
    PL.step(q.length === 3 && by(1).st === 'done' && by(2).word === 'Cancelled' && by(2).status === 'Nothing kept' && by(3).word === 'Failed' && by(3).status === 'App closed while rendering' /* w16-dlv CUT-070: one state word, the detail below */ && by(3).again && by(3).again.disabled === false && by(2).again && by(2).again.disabled === false,
      `${at} 4 1600 dark: after a restart the read-back queue is complete on Deliver, the job that was rendering reads "Failed: App closed while rendering" and renders again from its stored settings ${JSON.stringify(q)}`)
    await page.click(D + '[data-testid="tl-deliver-job"][data-number="3"] [data-testid="tl-deliver-again"]')
    await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="tl-deliver-job"]').length === 4, D, { timeout: 4000 }).catch(() => {})
    const sent = await page.evaluate(() => ({ again: (window.__tl.queueCalls || []).filter(c => c.action === 'again').map(c => c.job_id), exports: window.__tl.exports.length, rows: document.querySelectorAll('[data-testid="tl-deliver-job"]').length }))
    PL.step(sent.again.length === 1 && sent.again[0] === jobs[2].job_id && sent.exports === 0 && sent.rows === 4, `${at} 4 1600 dark: Render again on a read-back job sends the queue's again action for that job (no page-made body) and the new job is listed ${JSON.stringify(sent)}`)
    await PL.shot('p12-cut-queue-after-restart-1600-dark')
  }
  // ---- item 5 (p12-cutb): ducking is on by default in the cut (CUT-043) ----
  if (ITEMS.includes('5')) {
    const SONG = 'file:' + 'e'.repeat(64), LINE = 'file:' + 'd'.repeat(64)
    const withSong = () => { const st = cut(); st.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [
      { id: 'mu1', type: 'clip', duration_frames: 300, source: { kind: 'media', ref: SONG }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 960, sample_rate: 48000, channels: 2 },
        record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '' }] }); return st }
    const addLine = async () => {
      const n = await page.evaluate(() => (window.__tl.adds || []).length)
      await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl"]'); e.focus() }, TL)
      await page.click(TL + '[data-testid="tl-add-sound"]')
      await page.waitForSelector(TL + '[data-testid="tl-sound-menu"] [data-cmd="files:dialogue"]', { timeout: 3000 })
      await page.click(TL + '[data-testid="tl-sound-menu"] [data-cmd="files:dialogue"]')
      await page.waitForFunction(([s, n]) => (window.__tl.adds || []).length > n && document.querySelector(s + '[data-testid="tl"]').dataset.revision === String(window.__tl.revision), [TL, n], { timeout: 6000 })
      await settle()
    }
    const music = () => page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const m = JSON.parse(c.dataset.sounds || '[]').find(x => x.id === 'mu1'); const t = window.__tl.state.timelines[0].tracks.find(x => x.id === 'A1')
      return { keys: m && m.keys ? m.keys.length : 0, ducked: m ? m.ducked : null, auto: (t.items[0].volume_keys || []).filter(k => k.auto).length, duck: t.duck || null, revision: window.__tl.revision, adds: (window.__tl.adds || []).length } }, TL)
    const popover = async () => {
      await page.click(TL + '[data-testid="tl-duck-A1"]')
      await page.waitForSelector(TL + '[data-testid="tl-duck-pop"]', { timeout: 3000 })
      const p = await page.evaluate(s => ({ state: (document.querySelector(s + '[data-testid="tl-duck-state"]') || {}).textContent || '', off: Boolean(document.querySelector(s + '[data-testid="tl-duck-off"]')),
        pressed: document.querySelector(s + '[data-testid="tl-duck-A1"]').getAttribute('aria-pressed') }), TL)
      return p
    }
    await boot(1600, 1000, withSong(), false)
    await page.evaluate(([line]) => { const T = window.__tl; T.soundRef = line; T.speech = [[500, 1500]]; window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => ['D:/sound/line.wav'] }) }, [LINE])
    const m0 = await music()
    const p0 = await popover()
    await page.keyboard.press('Escape')
    PL.step(m0.auto === 0 && m0.duck === null && p0.state === 'On' && p0.off && p0.pressed === 'true',
      `${at} 5 1600 dark: a cut whose music track has no duck record reads ducking On (popover "${p0.state}", Off offered ${p0.off}, button pressed ${p0.pressed}) and has no keys yet (${m0.auto})`)
    await addLine()
    const m1 = await music()
    PL.step(m1.adds === 1 && m1.revision === 2 && m1.auto >= 4 && m1.keys === m1.auto && m1.ducked && m1.ducked.length >= 1 && m1.ducked[0][1] > m1.ducked[0][0],
      `${at} 5 1600 dark: adding a dialogue line (one audio/add) keys the music in the same revision (revision ${m1.revision}, auto keys ${m1.auto}), and the music lane draws ${m1.keys} key dots and the ducked span ${JSON.stringify(m1.ducked)}`)
    await PL.shot('p12-cutb-duck-after-dialogue-1600-dark')
    const p1 = await popover()
    const n = await page.evaluate(() => window.__tl.applied.length)
    await page.click(TL + '[data-testid="tl-duck-off"]')
    await page.waitForFunction(([s, n]) => window.__tl.applied.length > n && document.querySelector(s + '[data-testid="tl"]').dataset.revision === String(window.__tl.revision), [TL, n], { timeout: 6000 })
    await settle()
    const m2 = await music()
    const p2 = await popover()
    await page.keyboard.press('Escape')
    await addLine()
    const m3 = await music()
    PL.step(p1.state === 'On' && m2.auto === 0 && m2.duck && m2.duck.on === false && p2.state === 'Off' && p2.pressed === 'false' && !p2.off && m3.adds === 2 && m3.auto === 0 && m3.keys === 0,
      `${at} 5 1600 dark: Off clears the auto keys and keeps ducking off (duck ${JSON.stringify(m2.duck)}, popover "${p2.state}", pressed ${p2.pressed}); a further dialogue add draws no keys (auto ${m3.auto}, drawn ${m3.keys})`)
    // Without the speech detector: the edit lands, no keys, one named notice in Cut.
    await boot(1600, 1000, withSong(), false)
    await page.evaluate(([line]) => { const T = window.__tl; T.soundRef = line; T.speech = [[500, 1500]]; T.notice = 'Speech detector not installed · ducking is off'; window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => ['D:/sound/line.wav'] }) }, [LINE])
    await addLine()
    const m4 = await music()
    const notes = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-duck-notice"]')].map(e => e.textContent), TL)
    PL.step(m4.auto === 0 && notes.length === 1 && notes[0] === 'Speech detector not installed · ducking is off',
      `${at} 5 1600 dark: without the speech detector the line lands without keys (${m4.auto}) and Cut names it once ${JSON.stringify(notes)}`)
    await PL.shot('p12-cutb-duck-notice-1600-dark')
  }

}
