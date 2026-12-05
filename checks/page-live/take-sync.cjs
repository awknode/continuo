'use strict'
// Film Suite page-live section TakeSync (run alone with --only TakeSync), lane w6-scene item 4: the Sync row in
// the Video page's Take tab. One take is generated (fake /submit + /poll, the frame-numbered fixture
// tl-green.mp4); /scene/analyse and /scene/map are faked with the answers of routes/scene/scene_1.py (pinned by
// tests/backend/test_scene_routes.py). Measured: the row reads "+2 f · 83 ms" (no ".0") after Measure sync; the
// analyse body equals the agent's continuo_scene_analyse body; frozen + drift windows become marks over the
// scrub bar at their share of the length (±2 px); clicking a mark jumps the take to its start (±1 frame);
// a song map reads "Offset only" and draws no drift mark; without the engine the row says "Not installed" and
// offers no Measure; geometry at 1600×1000 and 496×790 (row inside the dock, controls ≥ 24 px), light and dark.
const path = require('path')
module.exports = PL => async () => {
  const page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Pier', revision: 1, shoot: { revision: 1, state: {} } }
  const RX = /http:\/\/fsh\.local\/stream\/.*clips.*\.mp4/
  const fixture = route => {
    const body = fs.readFileSync(path.join(FIX, 'tl-green.mp4'))
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
  }
  const FAKE = () => {
    const base = window.fakeRest
    const at = (f, fps) => ({ frame: f, s: Math.round(f / fps * 10000) / 10000 })
    window.__sceneMaps = {
      speech: fps => ({ schema: 'studio.scene-map/1', source: {}, clock: { fps, frames: 96, seconds: 96 / fps }, cuts: [], speakers: null, motion: null, errors: {},
        sync: { available: true, offset_frames: 2, offset_ms: Math.round(2000 / fps), text: `+2 f · ${Math.round(2000 / fps)} ms`, offset_only: false, offset_only_reason: null, material: 'speech', foreign: false,
          drift: { frames: 3, slope_frames_per_s: 0.75, found: true }, frozen: [{ start: at(24, fps), end: at(48, fps) }], face_rate: 1 },
        engine: { id: 'scene-analysis', state: 'ok', job: { device: 'cpu' } } }),
      song: fps => ({ schema: 'studio.scene-map/1', source: {}, clock: { fps, frames: 96, seconds: 96 / fps }, cuts: [], speakers: null, motion: null, errors: {},
        sync: { available: true, offset_frames: 11, offset_ms: 458, text: '+11 f · 458 ms', offset_only: true, offset_only_reason: 'music', material: 'music', foreign: null, drift: null, frozen: [], face_rate: 1 },
        engine: { id: 'scene-analysis', state: 'ok' } }),
      nocomfy: fps => ({ schema: 'studio.scene-map/1', source: {}, clock: { fps, frames: 96, seconds: 96 / fps }, cuts: [], speakers: null, motion: null, errors: {},
        sync: { available: false, reason: 'no_comfyui' }, engine: { id: 'scene-analysis', state: 'ok' } }),
      none: () => ({ schema: 'studio.scene-map/1', source: {}, clock: null, cuts: null, speakers: null, sync: null, motion: null, errors: {}, engine: { id: 'scene-analysis', state: 'not_installed', label: 'Not installed' } })
    }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, S = window.__sc
      if (url === '/poll' && window.__fake && window.__fake.shootJobs[body.id]) window.__fake.shootJobs[body.id].fail = false
      if (S && url.startsWith('/scene/')) {
        S.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        const map = () => window.__sceneMaps[S.mode](24)
        if (url === '/scene/analyse') return S.mode === 'none' ? { job_id: null, state: 'done', map: map() } : { job_id: 'scn_' + '1'.repeat(32), state: 'running', source: { take_id: body.take_id } }
        if (url === '/scene/map') {
          if (body.job_id) return { job_id: body.job_id, state: 'done', source: {}, map: map() }
          return S.stored ? { job_id: null, state: 'done', map: map() } : (S.mode === 'none' ? { job_id: null, state: 'done', map: map() } : { job_id: null, state: 'none', source: {} })
        }
      }
      return base(url, opts)
    }
  }
  const tap = sel => page.click(sel, { timeout: 3000 }).catch(() => null)
  const settle = (ms = 400) => page.waitForTimeout(ms)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  const errors0 = PL.errors.length

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', { before: [FAKE] })
  await page.unroute(RX).catch(() => {}); await page.route(RX, fixture)
  await PL.decideNoProject()
  await page.evaluate(() => { window.__sc = { calls: [], mode: 'speech', stored: false } })
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 661 }) }, PROJECT); await settle(900)
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})
  await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('comfyui-local'); await settle(500)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 3] The red boat slips out of the harbour.').catch(() => null)
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await tap(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 25000 }).catch(() => {})
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="done"]').length >= 1, SH, { timeout: 25000 }).catch(() => {})
  await settle(600)
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle(400)
  await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return v && v.readyState >= 1 && v.duration > 0 }, SH, { timeout: 8000 }).catch(() => {})

  const row = () => page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-take-sync"]'); if (!r) return null
    const b = r.getBoundingClientRect(), d = (document.querySelector(s + '[data-testid="fsh-dock-take"]') || r).getBoundingClientRect(), m = r.querySelector('[data-testid="fsh-take-sync-measure"]')
    return { state: r.dataset.state, value: (r.querySelector('[data-testid="fsh-take-sync-value"]') || {}).textContent, measure: Boolean(m), mh: m ? Math.round(m.getBoundingClientRect().height) : 0, inside: b.left >= d.left - 0.5 && b.right <= d.right + 0.5, w: Math.round(b.width) } }, SH)
  const first = await row()
  const diag = await page.evaluate(s => ({ takes: [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].map(t => t.dataset.state), acts: (document.querySelector(s + '[data-testid="fsh-take-actions"]') || {}).textContent || null, dock: Boolean(document.querySelector(s + '[data-testid="fsh-dock-take"]')), review: Boolean(document.querySelector(s + '[data-testid="review-compare"]')), jobs: Object.values(window.__fake.shootJobs).map(j => j.state), submits: window.__fake.shootSubmits.length }), SH)
  PL.step(Boolean(first) && first.value === 'Not measured' && first.measure, `TakeSync: the Take tab has a Sync row with Measure sync before any measure ${JSON.stringify(first)} ${JSON.stringify(diag)}`)
  if (!first) return

  // 1) Measure sync: the body is the agent's continuo_scene_analyse body; the row reads the short form.
  await tap(SH + '[data-testid="fsh-take-sync-measure"]')
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-take-sync-value"]') || {}).textContent !== 'Measuring…' && /f ·/.test((document.querySelector(s + '[data-testid="fsh-take-sync-value"]') || {}).textContent || ''), SH, { timeout: 8000 }).catch(() => {})
  const after = await row()
  const call = await page.evaluate(() => window.__sc.calls.find(c => c.url === '/scene/analyse'))
  const jobId = await page.evaluate(() => Object.keys(window.__fake.shootJobs)[0])
  PL.step(Boolean(call) && call.body.take_id === jobId && call.body.project_ref && call.body.project_ref.project_id === 'prj_' + '6'.repeat(32) && JSON.stringify(call.body.parts) === '["sync","motion"]',
    `TakeSync agent parity: the Measure body = continuo_scene_analyse {project_ref, take_id, parts} ${JSON.stringify(call && call.body)}`)
  PL.step(after.value === '+2 f · 83 ms · drift +3 f · still mouth ×1' && !/\.0\b/.test(after.value) && after.state === 'ok', `TakeSync: the row reads "+2 f · 83 ms" (no ".0") with drift and frozen ${JSON.stringify(after)}`)
  const rowGeo = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-take-sync"]'); const k = r && r.querySelector('dt'), v = r && r.querySelector('dd'), b = r && r.querySelector('[data-testid="fsh-take-sync-measure"]'); if (!k || !v || !b) return null; const kr = k.getBoundingClientRect(), vr = v.getBoundingClientRect(), br = b.getBoundingClientRect(), rr = r.getBoundingClientRect(); return { kLeft: Math.round(kr.left - rr.left), vRight: Math.round(rr.right - vr.right), sameLine: Math.abs(kr.top - vr.top) < 2, btnH: Math.round(br.height), btnGhost: b.className.includes('ghost'), align: getComputedStyle(v).textAlign } }, SH)
  PL.step(Boolean(rowGeo) && rowGeo.kLeft <= 1 && rowGeo.vRight <= 1 && rowGeo.sameLine && rowGeo.align === 'right' && rowGeo.btnH >= 24 && !rowGeo.btnGhost,
    `TakeSync: Sync is a key/value row like the Take facts (key left, value right, one line) and Measure sync is a button >= 24 px ${JSON.stringify(rowGeo)}`)
  PL.step(after.inside && after.mh >= 24, `TakeSync 1600: the row sits inside the Take tab, Measure ≥ 24 px ${JSON.stringify(after)}`)

  // 2) Marks over the scrub bar at their share of the length; click = jump.
  const marks = () => page.evaluate(s => { const sc = document.querySelector(s + '[data-testid="fsh-scrub"]'), v = document.querySelector(s + '[data-testid="fsh-video"]'); if (!sc) return null
    const r = sc.getBoundingClientRect()
    return { dur: v ? v.duration : 0, scrub: [r.left, r.width], marks: [...document.querySelectorAll(s + '[data-testid="fsh-sync-mark"]')].map(m => { const b = m.getBoundingClientRect(); return { kind: m.dataset.kind, start: Number(m.dataset.start), x: b.left, w: b.width, h: b.height, above: b.bottom <= r.top + 2 } }) } }, SH)
  const mk = await marks()
  const fz = mk && mk.marks.find(m => m.kind === 'frozen'), dr = mk && mk.marks.find(m => m.kind === 'drift')
  const wantX = fz ? mk.scrub[0] + (1.0 / mk.dur) * mk.scrub[1] : 0, wantW = fz ? (1.0 / mk.dur) * mk.scrub[1] : 0
  // Owner (w6 merge, spec change): drift is a property of the whole take, named in the Sync row; only still-mouth
  // windows are marks (the full-length drift mark read as a second progress bar and hid the window under it).
  PL.step(Boolean(fz) && !dr && Math.abs(fz.x - wantX) <= 2 && Math.abs(fz.w - wantW) <= 2,
    `TakeSync marks: the still-mouth window 1.00–2.00 s sits on the scrub bar at its share (±2 px), no drift mark ${JSON.stringify({ mk, wantX, wantW })}`)
  // Seen, not only placed: the pixel at the mark's centre IS the mark's own colour (nothing drawn over it; the old
  // full-length drift mark covered it) and stands out against the scrub bar's track below it (>= 3:1), both themes.
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05) }
  const { PNG } = require('pngjs')
  const px = buf => { const p = PNG.sync.read(buf); return [p.data[0], p.data[1], p.data[2]] }
  const seen = {}
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => document.documentElement.classList.toggle('dark', t === 'dark'), theme); await settle(150)
    const g = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="fsh-sync-mark"][data-kind="frozen"]'), sc = document.querySelector(s + '[data-testid="fsh-scrub"]'); if (!m || !sc) return null; const b = m.getBoundingClientRect(), r = sc.getBoundingClientRect(); const bg = getComputedStyle(m).backgroundColor.match(/\d+/g).slice(0, 3).map(Number); return { x: Math.round(b.left + b.width * 0.75), y: Math.floor(b.top + b.height / 2), ty: Math.floor(r.top + r.height / 2), bg } }, SH)
    if (!g) { seen[theme] = null; continue }
    // The track right of the playhead (the mark is at 75 % of its window, the playhead sits at the window start).
    const mark = px(await page.screenshot({ clip: { x: g.x, y: g.y, width: 1, height: 1 } }))
    const track = px(await page.screenshot({ clip: { x: g.x, y: g.ty, width: 1, height: 1 } }))
    // The mark's edge (its 1 px outline) against the track: what separates the mark from a light or dark track.
    const edge = px(await page.screenshot({ clip: { x: g.x, y: g.y - Math.ceil(3) - 1, width: 1, height: 1 } }))
    seen[theme] = { mark, own: g.bg, track, edge, own_shown: mark.every((v, i) => Math.abs(v - g.bg[i]) <= 10), ratio: Number(Math.max(ratio(mark, track), ratio(edge, track)).toFixed(2)) }
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  PL.step(['light', 'dark'].every(t => seen[t] && seen[t].own_shown && seen[t].ratio >= 3), `TakeSync: the still-mouth mark shows its own colour (nothing over it) and stands out against the scrub track (>= 3:1) in both themes ${JSON.stringify(seen)}`)
  await page.evaluate(s => document.querySelector(s + '[data-testid="fsh-sync-mark"][data-kind="frozen"]').click(), SH).catch(() => null); await settle(400)
  const t = await page.evaluate(s => document.querySelector(s + '[data-testid="fsh-video"]').currentTime, SH)
  PL.step(Math.abs(t - 1.0) <= 1 / 24 + 1e-3, `TakeSync: clicking the frozen mark shows 1.00 s (±1 frame) — currentTime ${t}`)
  await shot('take-sync-1600-light')
  await page.evaluate(() => document.documentElement.classList.add('dark')); await settle(200); await shot('take-sync-1600-dark')
  const contrast = await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-take-sync-value"]'); const c = getComputedStyle(v).color; return c }, SH)
  await page.evaluate(() => document.documentElement.classList.remove('dark'))

  // 3) 496 × 790: the row stays inside the dock (the Take side sheet).
  await page.setViewportSize({ width: 496, height: 790 }); await settle(500)
  await page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="fw-sheetbtn-take"]') || [...document.querySelectorAll('[data-slot="shoot"] .fw-sheetbtns button')].find(x => /take/i.test(x.title || x.textContent)); if (b) b.click() }); await settle(500)
  await tap(SH + '[data-testid="fsh-take-sync-measure"]'); await page.waitForFunction(s => /still mouth/.test((document.querySelector(s + '[data-testid="fsh-take-sync-value"]') || {}).textContent || ''), SH, { timeout: 8000 }).catch(() => {})
  const narrow = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-take-sync"]'); if (!r) return null; const b = r.getBoundingClientRect(); return { right: b.right, vw: innerWidth, value: r.querySelector('[data-testid="fsh-take-sync-value"]').textContent, clipped: r.scrollWidth > r.clientWidth + 1 } }, SH)
  PL.step(Boolean(narrow) && /^\+2 f · 83 ms/.test(narrow.value) && narrow.right <= narrow.vw + 0.5 && !narrow.clipped, `TakeSync 496: the row fits the window, nothing clipped ${JSON.stringify(narrow)} color ${contrast}`)
  await shot('take-sync-496-light')
  await page.setViewportSize({ width: 1600, height: 1000 }); await settle(400)
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle(300)

  // 4) A song: Offset only, no drift mark; 5) no engine: Not installed, no Measure.
  await page.evaluate(() => { window.__sc.mode = 'song' })
  await tap(SH + '[data-testid="fsh-take-sync-measure"]')
  await page.waitForFunction(s => /Offset only/.test((document.querySelector(s + '[data-testid="fsh-take-sync-value"]') || {}).textContent || ''), SH, { timeout: 8000 }).catch(() => {})
  const song = await row(), songMarks = await marks()
  PL.step(song.value === '+11 f · 458 ms · Offset only' && song.state === 'offset_only' && songMarks.marks.length === 0, `TakeSync song: "+11 f · 458 ms · Offset only", no drift or frozen marks ${JSON.stringify({ song, n: songMarks.marks.length })}`)
  // w43: the scene engine without a ComfyUI folder names that fact; Measure stays (the folder can be set later).
  await page.evaluate(() => { window.__sc.mode = 'nocomfy' })
  await tap(SH + '[data-testid="fsh-take-sync-measure"]')
  await page.waitForFunction(s => /No ComfyUI/.test((document.querySelector(s + '[data-testid="fsh-take-sync-value"]') || {}).textContent || ''), SH, { timeout: 8000 }).catch(() => {})
  const noComfy = await row()
  PL.step(noComfy.value === 'No ComfyUI' && noComfy.state === 'unavailable' && noComfy.measure, `TakeSync: without ComfyUI's landmarker the row says "No ComfyUI" and keeps Measure ${JSON.stringify(noComfy)}`)
  await page.evaluate(() => { window.__sc.mode = 'none' })
  await tap(SH + '[data-testid="fsh-take-sync-measure"]'); await settle(600)
  const none = await row()
  PL.step(none.value === 'Not installed' && !none.measure && none.state === 'not_installed', `TakeSync: without the engine the row says "Not installed" and offers no Measure ${JSON.stringify(none)}`)
  PL.step(PL.errors.length === errors0, `TakeSync: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
