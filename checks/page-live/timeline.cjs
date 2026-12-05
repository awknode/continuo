'use strict'
// Film Suite page-live section Tl (run alone with --only Tl): the Timeline module.
// T1 is read-only. The timeline routes belong to the edit lane (fs-tl) and are
// faked here with their documented shapes: read -> { ok, schema, project_id,
// revision, state, sources }. Media come from tiny generated H.264 fixtures
// (checks/fixtures/timeline/tl-*.mp4: one solid colour each, the frame number
// as 8 black/white bits in the top band) served at the hermes-media test origin.
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs
  const TL = '[data-slot="timeline"] '
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const SHA = 'c'.repeat(64), MAP = 'd'.repeat(64)
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const MEDIA = { 'tl-red': 48, 'tl-green': 48, 'tl-blue': 36, 'tl-yellow': 24 }
  const page = PL.page
  // H.264 fixtures at the routed hermes-media origin. Registered after every install (the
  // harness registers its own catch-all there, and the newest route answers first).
  const FIXRX = /http:\/\/fsh\.local\/stream\/.*tl-(red|green|blue|yellow)\.mp4/
  const fixtureRoute = route => {
    const name = /tl-(red|green|blue|yellow)\.mp4/.exec(decodeURIComponent(route.request().url()))[0]
    const body = fs.readFileSync(path.join(FIX, name))
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: { 'accept-ranges': 'bytes' }, body })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
  }
  const routeFixtures = async () => { await page.unroute(FIXRX, fixtureRoute).catch(() => {}); await page.route(FIXRX, fixtureRoute) }
  // The backend's form: hermes-media://stream/ + encodeURIComponent(Windows path) (timeline/resolver.py stream_url).
  const stream = name => 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + name + '.mp4')
  const uuid = n => 'studio:' + ('0000000' + n.toString(16)).slice(-8) + '-0000-4000-8000-' + ('00000000000' + n.toString(16)).slice(-12)
  const clip = (n, o = {}) => ({ id: 'c_' + n, type: 'clip', duration_frames: o.d || 48, source: { kind: o.kind || 'take', ref: o.ref || uuid(n) }, source_in_frame: o.in || 0, source_rate: { num: 24, den: 1 },
    media_info: { frames: o.kind === 'picture' ? null : (o.frames || 361), width: 1280, height: 704, has_audio: true }, audio: 'off', enabled: true, label: o.label || '', note: '', anchors: { in: null, out: null }, ...(o.at !== undefined ? { record_start_frame: o.at } : {}) })
  const doc = (v1, v2 = [], { markers = [], music = true } = {}) => ({ active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers,
    tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: v1 }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: v2 },
      { id: 'M1', kind: 'music', enabled: true, locked: false, music: music ? { track_sha256: SHA, map_id: MAP, record_start_frame: 0, source_in_frame: 0, duration_frames: 720, gain_db: 0 } : null }] }] })
  const twelve = () => { const v1 = []; for (let i = 1; i <= 12; i++) v1.push(clip(i, { d: 24 + (i % 4) * 12, label: i === 3 ? 'Night bus pan, wide' : '' })); v1.splice(6, 0, { id: 'g_1', type: 'gap', duration_frames: 12 })
    return doc(v1, [clip(20, { at: 60, d: 36, label: 'Insert' }), clip(21, { at: 200, d: 24, kind: 'picture', ref: 'imgjob_' + '1'.repeat(32), label: 'Title card' })],
      { markers: [{ id: 'm1', frame: 48, duration_frames: 0, name: 'Chorus in', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' }, { id: 'm2', frame: 240, duration_frames: 24, name: 'Hold', note: '', kind: 'note', color: '', shot_id: null, by: 'hermes' }] }) }
  const many = n => { const v1 = []; for (let i = 1; i <= n; i++) v1.push(clip(i, { d: 12 + (i % 5) * 6 })); return doc(v1) }
  // Fake answers: the timeline document (S.tl), the music lane, posters and pictures.
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') { if (T.fail) return { error: { code: 'timeline_unavailable', message: 'Timeline is unavailable' } }
          // The real route's keys (routes/projects/timeline_1.py; pinned by tests/backend/test_timeline_wiring.py).
          return T.state ? { exists: true, revision: T.revision, updated_at: '2026-10-19T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] } : { exists: false, revision: 0, updated_at: null, label: '', by: 'artist', state: null, sources: [] } }
        if (url === '/projects/timeline/revisions') { const kept = T.kept && T.kept[body.revision]; return kept ? { exists: true, revision: body.revision, updated_at: '2026-10-19T11:00:00Z', label: '', by: 'artist', state: kept } : { error: { code: 'revision_unknown', message: `revision ${body.revision} is not kept`, retryable: false, next: 'List the kept revisions.' } } }
        if (url === '/projects/timeline/write') { if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = body.state; T.by = body.by; T.label = body.label; return { revision: T.revision, updated_at: '2026-10-19T12:00:00Z', created: [], removed: [], changed: [] } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        (T.music = T.music || []).push({ url, sha: body.track_sha256, keys: Object.keys(body).sort() })
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 200, bucket_count: 1500, duration_seconds: 30, buckets: Array.from({ length: 1500 }, (_, i) => { const a = 0.12 + 0.75 * Math.abs(Math.sin(i / 23)); return [-a, a * 0.9] }) } }
        if (url === '/music/map/resolve') return { ok: true, map: { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), beats: Array.from({ length: 59 }, (_, i) => ({ time_seconds: (i + 1) * 0.5 })), downbeats: Array.from({ length: 15 }, (_, i) => ({ time_seconds: i * 2 })), sections: [{ start_seconds: 0, end_seconds: 8, label: 'Intro' }, { start_seconds: 8, end_seconds: 16, label: 'Verse' }, { start_seconds: 16, end_seconds: 30, label: 'Chorus' }] } }
      }
      if (T && url === '/media/feed/poster') { T.posters = (T.posters || 0) + 1; const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#6a8'; g.fillRect(0, 0, 64, 36); return { mime_type: 'image/png', data_base64: c.toDataURL('image/png').split(',')[1] } }
      if (T && url === '/projects/image-producer/picture' && String(body.image_producer_job_id).startsWith('imgjob_1')) { const c = document.createElement('canvas'); c.width = 128; c.height = 72; const g = c.getContext('2d'); g.fillStyle = '#ff00ff'; g.fillRect(0, 0, 128, 72); return { mime_type: 'image/png', width: 128, height: 72, data_base64: c.toDataURL('image/png').split(',')[1] } }
      return base(url, opts)
    }
  }
  const setDoc = (state, extra = {}) => page.evaluate(([state, extra]) => { window.__tl = Object.assign(window.__tl || { calls: [], revision: 1 }, { state, ...extra }) }, [state, extra])
  const boot = async (state, extra = {}) => {
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: FAKE })
    await routeFixtures()
    await setDoc(state, { revision: 1, ...extra })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 901 }) }, PROJECT)
    await page.waitForTimeout(200)
  }
  const openTimeline = async () => {
    await page.click('[data-seg="timeline"]', { timeout: 3000 })
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"], ' + TL + '[data-testid="tl-empty"]', { timeout: 6000 })
    await page.waitForTimeout(400)
  }
  const geom = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) } }
    const canvas = q('[data-testid="tl-canvas"]'), lanes = q('[data-testid="tl-lanes"]')
    // w16-cut (Tafel 4): the inspector head's meta value is the shared 11 px meta tier (DESIGN.md type: meta); a section header button is titled by its visible title.
    const small = [...document.querySelectorAll(s + '*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < __typeFloor && !(e.classList.contains('fw-ins-meta') && e.parentElement.classList.contains('fw-ins-head') && parseFloat(getComputedStyle(e).fontSize) === 11)).map(e => e.textContent.slice(0, 20))
    const btns = [...document.querySelectorAll(s + 'button, ' + s + '[role="slider"]')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return { t: e.getAttribute('aria-label') || e.textContent, w: Math.round(b.width), h: Math.round(b.height), title: e.title || (e.classList.contains('fw-sec-h') && e.hasAttribute('aria-expanded') && e.querySelector('.fw-sec-t') ? e.querySelector('.fw-sec-t').textContent.trim() : '') } })
    return { tl: r(q('[data-testid="tl"]')), monitor: r(q('[data-testid="tl-monitor"]')), frame: r(q('[data-testid="tl-frame"]')), bar: r(q('[data-testid="tl-bar"]')), tracks: r(q('[data-testid="tl-tracks"]')), lanes: r(lanes), canvas: r(canvas), ph: r(q('[data-testid="tl-playhead"]')),
      heads: [...document.querySelectorAll(s + '.tlv-head')].map(h => ({ row: h.dataset.row, text: h.textContent, h: Math.round(h.getBoundingClientRect().height) })), drawMs: canvas ? Number(canvas.dataset.drawMs) : null, painted: canvas ? Number(canvas.dataset.painted) : null,
      tc: (q('[data-testid="tl-tc"]') || {}).textContent, fr: (q('[data-testid="tl-frame-no"]') || {}).textContent, small, btns, vw: window.innerWidth }
  }, TL)
  // Canvas pixel at a lane-local point (the canvas is ours: not tainted).
  const px = (x, y) => page.evaluate(([s, x, y]) => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const d = window.devicePixelRatio || 1; const p = c.getContext('2d').getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data; return [p[0], p[1], p[2]] }, [TL, x, y])

  // a) Module: a 4th segment "Timeline" after Image, Shoot, Music; its own slot.
  await page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 })
  PL.frame = null
  await boot(twelve(), { sources: [{ ref: uuid(5), status: 'offline', reason: 'not_found' }, { ref: SHA, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\AppData\\Local\\hermes\\film-suite\\analysis\\' + SHA + '.wav') }] })
  // R2 (w1-frame): the Continuo bar names the pages in the approved order (was the module switch Image, Shoot, Music, Timeline).
  const segs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="frame-bar"] [role="tab"][data-seg]')].map(b => b.getAttribute('aria-label')))
  PL.step(JSON.stringify(segs) === '["Script","Audio","Image","Video","Cut","Deliver"]', `TL: the bar reads Script, Audio, Image, Video, Cut, Deliver ${JSON.stringify(segs)}`)
  await openTimeline()
  const slots = await page.evaluate(() => ({ module: document.querySelector('[data-testid="film-suite-page"]').dataset.module, shown: [...document.querySelectorAll('.fsp-slot')].filter(s => !s.hidden).map(s => s.dataset.slot), stored: window.__storage['filmSuite.page.module'] }))
  PL.step(slots.module === 'timeline' && JSON.stringify(slots.shown) === '["timeline"]' && slots.stored === 'timeline', `TL: Timeline is its own module slot, remembered like the others ${JSON.stringify(slots)}`)
  // Changed by w23-bins: Media's Cuts group reads the same route with detail "cuts" (CUT-180); the document read is
  // the one without it, and every read (the cuts read too) names the project id and no directory.
  const allReads = await page.evaluate(() => window.__tl.calls.filter(c => c.url === '/projects/timeline/read').map(c => c.body))
  const reads = allReads.filter(b => b.detail !== 'cuts')
  const named = allReads.every(b => b.project_ref && b.project_ref.project_id === PROJECT.project_id && !('directory' in b.project_ref))
  PL.step(reads.length >= 1 && named && reads[0].project_ref && reads[0].project_ref.project_id === PROJECT.project_id && reads[0].resolve === true && !('directory' in reads[0].project_ref), `TL: the document is read once through /projects/timeline/read with the project id and resolve=true ${JSON.stringify(reads[0])}`)

  // b) Layout 1600x1000: monitor on top, then the bar, then ruler / markers / V2 / V1 / music.
  const g1 = await geom()
  console.log('TL geometry 1600: ' + JSON.stringify({ ...g1, btns: undefined, small: undefined }))
  // w33-design (DESIGN.md Shared components 1): the page bar is the top row of the work column, the monitor under it.
  const order = g1.monitor && g1.bar && g1.tracks && g1.bar.b <= g1.monitor.y + 1 && g1.monitor.b <= g1.tracks.y + 1
  // w3-cut (board E5-A): the inspector (Clip · Audio · History) takes the right 272 px of the pane; the monitor fills the rest.
  const insp1 = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-inspector"]'); return e ? Math.round(e.getBoundingClientRect().width) : 0 }, TL)
  PL.step(order && g1.monitor.h >= 300 && insp1 >= 260 && g1.monitor.w >= g1.tl.w - insp1 - 1 && g1.monitor.w >= 1300, `TL 1600: program monitor on top (${g1.monitor && g1.monitor.w}x${g1.monitor && g1.monitor.h}, the pane ${g1.tl && g1.tl.w} px less the inspector ${insp1} px), readouts, tracks below`)
  PL.step(JSON.stringify(g1.heads.map(h => h.row + ':' + h.text)) === '["ruler:","markers:Markers","track:V2:V2","track:V1:V1","clipsound:A1","music:Music"]', `TL: rows top to bottom are ruler, markers, V2, V1, A1 (the V1 clips' own sound, w4-cutdel), music ${JSON.stringify(g1.heads.map(h => h.text))}`)
  PL.step(g1.tc === '01:00:00:00' && g1.fr === '0 f', `TL: timecode starts at 01:00:00:00, frame 0 (${g1.tc}, ${g1.fr})`)
  PL.step(g1.small.length === 0, `TL 1600: every text >= 12 px ${JSON.stringify(g1.small)}`)
  PL.step(g1.btns.every(b => b.h >= 24 && b.w >= 12) && g1.btns.filter(b => b.t !== 'Playhead').every(b => b.w >= 24 && b.title), `TL 1600: controls >= 24 px with a title naming the shortcut; playhead handle >= 12x24 ${JSON.stringify(g1.btns)}`)
  const look = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-tools"] button[data-testid^="tl-zoom"]')].map(b => { const svg = b.querySelector('svg'), cs = getComputedStyle(b); return { t: b.getAttribute('aria-label'), icon: Boolean(svg && svg.getBoundingClientRect().width >= 12), bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) } }), TL)
  PL.step(look.length === 3 && look.every(b => b.icon && (m => !m || (m[4] !== undefined && Number(m[4]) <= 0.1) || (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 <= 128)(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(b.bg)) && b.radius >= 2 && b.radius <= 4), `TL: the zoom buttons are Hermes workstation buttons: icon drawn, quiet background, 2-4 px radius ${JSON.stringify(look)}`)
  const nh1 = await PL.noHScroll()
  PL.step(nh1.scroll && nh1.page && !nh1.offenders.length, `TL 1600: no horizontal page scroll ${JSON.stringify(nh1.offenders)}`)
  // The canvas draws the 12 clips at fit, the offline clip as offline, the poster frames and the music lane.
  const fitted = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); return { ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), w: l.clientWidth } }, TL)
  const story = { y0: 28 + 22 + 44, h: 58 }
  // positions in frames of the storyline clips (same rule as the fixture)
  const starts = []; { let at = 0; for (let i = 1; i <= 12; i++) { if (i === 7) at += 12; starts.push(at); at += 24 + (i % 4) * 12 } }
  const xOf = f => (f - fitted.start) * fitted.ppf
  const off = await px(xOf(starts[4]) + 30, story.y0 + 40)
  const on = await px(xOf(starts[5]) + 30, story.y0 + 40)
  PL.step(g1.painted === 14 && off[0] > on[0] && off[0] > off[1] + 50 && off[0] > off[2] + 40, `TL: all 14 clips are painted (12 on V1, 2 on V2); the offline clip is drawn red-hatched, never dropped (painted ${g1.painted}, offline ${off}, online ${on})`)
  const posterPx = await px(xOf(starts[0]) + 6, story.y0 + 20)
  PL.step(Math.abs(posterPx[0] - 0x66) < 12 && Math.abs(posterPx[1] - 0xaa) < 12, `TL: a clip tile shows its poster frame at its head (${posterPx})`)
  // The music row's top from the row heads (the rows grow with the monitor splitter; V1 is no longer fixed at 58 px).
  const musicY = g1.heads.slice(0, g1.heads.findIndex(h => h.row === 'music')).reduce((n, h) => n + h.h, 0)
  const wave = await page.evaluate(([s, y]) => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const d = window.devicePixelRatio || 1; const g = c.getContext('2d'); let blue = 0, gold = 0; const img = g.getImageData(0, Math.round(y * d), c.width, Math.round(54 * d)).data; for (let i = 0; i < img.length; i += 4) { if (img[i + 2] > 120 && img[i] < 140 && img[i + 1] > 120) blue++; if (img[i] > 150 && img[i + 1] > 120 && img[i + 2] < 120) gold++ } return { blue, gold } }, [TL, musicY + 18])
  PL.step(wave.blue > 200 && wave.gold > 20, `TL: the music lane draws the waveform and the downbeat ticks ${JSON.stringify(wave)}`)
  const sec = await page.evaluate(() => (window.__tl.music || []).filter(r => ['/music/waveform', '/music/map/resolve'].includes(r.url)).map(r => r.url + ':' + r.keys.join(',')))
  PL.step(sec.length === 2 && sec.every(k => !/path/.test(k)), `TL: the music lane reads the waveform and the resolved map by the song's hash only ${JSON.stringify(sec)}`)
  await PL.shot('timeline-12-wide')

  // c) Zoom = / -, Shift+Z fit, horizontal scroll.
  await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 300, y: 10 } })
  const z0 = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-ppf'))
  await page.keyboard.press('='); await page.keyboard.press('='); await page.waitForTimeout(150)
  const z1 = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-ppf'))
  await page.keyboard.press('-'); await page.waitForTimeout(150)
  const z2 = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-ppf'))
  await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-scroll"]'); e.scrollLeft = 400; e.dispatchEvent(new Event('scroll')) }, TL); await page.waitForTimeout(150)
  const sc = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-start'))
  await page.keyboard.press('Shift+Z'); await page.waitForTimeout(150)
  const z3 = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-ppf')), s3 = Number(await page.getAttribute(TL + '[data-testid="tl-lanes"]', 'data-start'))
  PL.step(z1 > z0 * 2 && z2 < z1 && sc > 0 && Math.abs(z3 - z0) < 1e-3 && s3 === 0, `TL: = zooms in, - zooms out, the scroll bar moves the view, Shift+Z fits again ${JSON.stringify({ z0, z1, z2, sc, z3, s3 })}`)

  // d) Playhead slider + ruler scrub + frame keys update the SMPTE readout.
  await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: Math.round(xOf(48)) + 1, y: 12 } }); await page.waitForTimeout(120)
  const r1 = await geom()
  PL.step(r1.tc === '01:00:02:00' && r1.fr === '48 f' && r1.ph && Math.abs(r1.ph.x + 6 - (r1.lanes.x + Math.round(xOf(48)))) <= 2 && r1.ph.h >= 24 && r1.ph.w >= 12, `TL: a click on the ruler puts the playhead there (${r1.tc}, ${r1.fr}, handle ${JSON.stringify(r1.ph)})`)
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(80)
  const r2 = await geom()
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(80)
  const r3 = await geom()
  await page.keyboard.press('ArrowUp'); await page.waitForTimeout(80)
  const r4 = await geom()
  PL.step(r2.fr === '50 f' && r3.fr === '60 f' && r4.fr === `${starts[1]} f`, `TL: → steps one frame; ↓/↑ jump to the next/previous edit point on any track (V2 starts at 60) (${r2.fr}, ${r3.fr}, ${r4.fr})`)
  const ph = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-playhead"]'); return { role: e.getAttribute('role'), now: e.getAttribute('aria-valuenow'), text: e.getAttribute('aria-valuetext') } }, TL)
  PL.step(ph.role === 'slider' && ph.now === String(starts[1]) && ph.text === '01:00:01:12', `TL: the playhead is a DOM slider handle with the frame and timecode ${JSON.stringify(ph)}`)

  // e) Split pane 496x790 (P10): same module, no horizontal page scroll, readable.
  PL.frame = { w: 496, h: 790 }
  await page.setViewportSize({ width: 496 + 960, height: 790 })
  await boot(twelve(), { sources: [{ ref: uuid(5), status: 'offline', reason: 'not_found' }] })
  await page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'timeline' })
  await openTimeline()
  const gn = await geom()
  console.log('TL geometry 496: ' + JSON.stringify({ ...gn, btns: undefined, small: undefined }))
  const nhn = await PL.noHScroll()
  const pane = await page.evaluate(() => { const p = document.getElementById('page').getBoundingClientRect(); return { x: Math.round(p.left), r: Math.round(p.right) } })
  PL.step(nhn.scroll && nhn.page && !nhn.offenders.length && gn.tracks.r <= pane.r && gn.bar.r <= pane.r, `TL 496: no horizontal scroll; tracks and readouts fit the pane ${JSON.stringify({ off: nhn.offenders, pane, tracks: gn.tracks, bar: gn.bar })}`)
  PL.step(gn.monitor.h >= 140 && gn.bar.b <= gn.monitor.y + 1 && gn.monitor.b <= gn.tracks.y + 1 && gn.tracks.b <= 790, `TL 496: monitor on top (${gn.monitor.w}x${gn.monitor.h}), all tracks in view (bottom ${gn.tracks.b})`)
  PL.step(gn.small.length === 0 && gn.btns.every(b => b.h >= 24), `TL 496: text >= 12 px, controls >= 24 px ${JSON.stringify({ small: gn.small, btns: gn.btns.map(b => b.h) })}`)
  // w4-cutdel item 1 (board E5-A, replaced behaviour): at 496 V2 is hidden and the first view is 2x Fit;
  // Fit (Shift+Z) paints every V1 clip (was: all 14 clips of V1 + V2 at the first view).
  await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL); await page.keyboard.press('Shift+Z'); await page.waitForTimeout(250)
  const gnFit = await geom()
  PL.step(gnFit.painted === 12 && !gnFit.heads.some(h => h.row === 'track:V2'), `TL 496: Fit paints all 12 V1 clips, V2 hidden (${gnFit.painted}, rows ${gnFit.heads.map(h => h.row).join(' ')})`)
  await PL.shot('timeline-12-narrow')

  // f) Empty state (t3c-2b-1 replaces the heading-only screen): the editor with an empty sequence,
  // and in V1 a drop hint plus one action that opens Media (no paragraph). TlHand measures the rest.
  PL.frame = null
  await page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 })
  await boot(null)
  await openTimeline()
  const em = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-empty"]'); return e ? { why: e.dataset.why, hint: (e.querySelector('.tlv-drophint-t') || {}).textContent, btns: [...e.querySelectorAll('button')].map(b => b.textContent), p: e.querySelectorAll('p').length, inLanes: Boolean(e.closest('[data-testid="tl-lanes"]')), monitor: Boolean(document.querySelector(s + '[data-testid="tl-monitor"]')) } : null }, TL)
  PL.step(em && em.why === 'no-clips' && em.hint === undefined && JSON.stringify(em.btns) === '[]' /* lane w14-cut item 4 (GEM-003): the Media column is docked beside the empty cut, so V1 carries no button */ && em.p === 0 && em.inLanes && em.monitor, `TL: the empty cut shows the editor; V1 holds the drop hint and one action ${JSON.stringify(em)}`)
  await PL.shot('timeline-empty-wide')
  await page.click(TL + '[data-testid="tl-add-media"]'); await page.waitForTimeout(300) // lane w14-cut item 4: pick mode is the head's + (Add from Media)
  const toMedia = await page.evaluate(() => ({ screen: document.querySelector('[data-testid="film-suite-page"]').dataset.screen, back: (document.querySelector('[data-testid="film-suite-media"]') || { textContent: '' }).textContent.includes('Back to Cut') }))
  // R2: Back names the page by its bar label (Timeline -> Cut).
  PL.step(toMedia.screen === 'media' && toMedia.back, `TL: the head's + (Add from Media) on the empty cut opens Media in pick mode, which offers "Back to Cut" ${JSON.stringify(toMedia)}`)

  // g) 200 clips: one frame of the track canvas draws in < 16 ms.
  await boot(many(200))
  await page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'timeline' })
  await openTimeline()
  const perf = []
  for (const k of ['=', '=', '=', '-', '-', 'Shift+Z']) { await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 200, y: 10 } }); await page.keyboard.press(k); await page.waitForTimeout(60); perf.push(await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return { ms: Number(c.dataset.drawMs), painted: Number(c.dataset.painted) } }, TL)) }
  const worst = Math.max(...perf.map(p => p.ms))
  console.log('TL 200-clip draw ms: ' + JSON.stringify(perf))
  PL.step(perf[perf.length - 1].painted === 200 && worst < 16, `TL: a 200-clip cut draws one frame in < 16 ms (worst ${worst.toFixed(2)} ms over ${perf.length} draws, ${perf[perf.length - 1].painted} tiles at fit)`)
  await PL.shot('timeline-200-wide')

  // ---- Item 2: preview A (dual <video> per picture track, music <audio> master clock) ----
  // The fixtures carry their own frame number (8 bits in the top band) and one solid colour,
  // so a pixel read of what the monitor really presents proves both the clip and the frame.
  // Pixels: the test lets the routed fixtures answer with CORS and asks for anonymous loads
  // (harness emulation only; the product never reads pixels, hermes-media:// needs no CORS).
  const CORS = () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get() { return desc.get.call(this) }, set(v) { if (/tl-(red|green|blue|yellow)\.mp4/.test(decodeURIComponent(String(v)))) this.crossOrigin = 'anonymous'; desc.set.call(this, v) } })
  }
  const fixtureCors = route => {
    const name = /tl-(red|green|blue|yellow)\.mp4/.exec(decodeURIComponent(route.request().url()))[0]
    const body = fs.readFileSync(path.join(FIX, name))
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
  }
  const PIC = 'imgjob_' + '1'.repeat(32), OFF = uuid(99)
  const pv = doc([clip(1, { ref: uuid(1), in: 4, d: 20, frames: 48 }), clip(2, { ref: uuid(2), in: 2, d: 24, frames: 48 }), { id: 'g_1', type: 'gap', duration_frames: 6 },
    clip(3, { ref: PIC, kind: 'picture', d: 12, label: 'Title card' }), clip(4, { ref: uuid(4), in: 6, d: 24, frames: 36 }), clip(5, { ref: OFF, d: 12, frames: 48 })],
  [clip(6, { ref: uuid(6), in: 3, d: 6, frames: 24, at: 30 })], { markers: [] })
  const pvSources = [[uuid(1), 'tl-red'], [uuid(2), 'tl-green'], [uuid(4), 'tl-blue'], [uuid(6), 'tl-yellow']].map(([ref, n]) => ({ ref, status: 'online', stream_url: stream(n) }))
    .concat([{ ref: PIC, status: 'online' }, { ref: OFF, status: 'offline', reason: 'not_found' }, { ref: SHA, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\AppData\\Local\\hermes\\film-suite\\analysis\\' + SHA + '.wav') }])
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false
  await PL.install('full', { before: [FAKE, CORS] })
  await page.unroute(FIXRX).catch(() => {}); await page.route(FIXRX, fixtureCors)
  await setDoc(pv, { revision: 1, sources: pvSources })
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 902 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 6000 }); await page.waitForTimeout(800)
  const caps = await page.evaluate(() => { const v = document.createElement('video'); return { avc: v.canPlayType('video/mp4; codecs="avc1.640028"'), rvfc: typeof v.requestVideoFrameCallback === 'function', ua: navigator.userAgent.replace(/.*(HeadlessChrome\/[\d.]+|Chrome\/[\d.]+).*/, '$1') } })
  console.log('TL preview capabilities: ' + JSON.stringify(caps))
  PL.step(caps.avc === 'probably' && caps.rvfc, `TL preview: this Chromium decodes H.264 High (avc1.640028 "${caps.avc}") and has requestVideoFrameCallback (${caps.rvfc}); ${caps.ua}`)
  // What the monitor presents: the top visible layer's picture, read at 128x72 (centre colour + frame bits).
  const SAMPLE = () => {
    const box = document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]')
    const c = window.__tlc || (window.__tlc = document.createElement('canvas')); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 72)
    let el = null, clip = ''
    for (const layer of [...box.querySelectorAll('.tlp-layer')].sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex))) {
      const vis = [...layer.querySelectorAll('.tlp-media')].find(m => m.style.visibility === 'visible')
      if (vis) { el = vis; clip = layer.dataset.clip }
    }
    if (el) g.drawImage(el, 0, 0, 128, 72)
    const d = g.getImageData(0, 0, 128, 72).data, at = (x, y) => { const i = (y * 128 + x) * 4; return [d[i], d[i + 1], d[i + 2]] }
    const [r, gg, b] = at(64, 50)
    const colour = Math.max(r, gg, b) < 40 ? 'black' : r > 150 && gg > 150 && b < 100 ? 'yellow' : r > 150 && b > 150 && gg < 100 ? 'magenta' : r > 150 && gg < 100 && b < 100 ? 'red' : gg > 150 && r < 100 && b < 100 ? 'green' : b > 150 && r < 100 && gg < 100 ? 'blue' : `rgb(${r},${gg},${b})`
    let bits = 0
    if (el && el.tagName === 'VIDEO') for (let k = 0; k < 8; k++) if (at(16 * k + 8, 12)[0] > 128) bits |= 1 << k
    const note = [...box.querySelectorAll('.tlp-note')].find(n => !n.hidden)
    const engine = box.__timelineEngine
    const audio = box.querySelector('audio')
    return { clock: engine ? engine.current : -1, colour, src: el && el.tagName === 'VIDEO' ? bits : null, clip, note: note ? note.textContent : '', audio: audio ? audio.currentTime : null, audioPaused: audio ? audio.paused : null }
  }
  const settle = () => page.waitForFunction(() => { const box = document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]'); const v = [...box.querySelectorAll('video')].filter(e => e.style.visibility === 'visible'); return v.every(e => !e.seeking && e.readyState >= 2 && e.dataset.presented !== undefined) }, null, { timeout: 4000 }).catch(() => {})
  const seekTo = async f => { await page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), f); await page.waitForTimeout(60); await settle(); await page.waitForTimeout(120); return page.evaluate(SAMPLE) }
  const EXPECT = [[0, 'red', 4], [7, 'red', 11], [19, 'red', 23], [20, 'green', 2], [21, 'green', 3], [31, 'yellow', 4], [35, 'yellow', 8], [36, 'green', 18], [43, 'green', 25], [45, 'black', null], [55, 'magenta', null], [62, 'blue', 6], [70, 'blue', 14], [85, 'blue', 29], [90, 'black', null], [3, 'red', 7], [64, 'blue', 8], [20, 'green', 2]]
  const seen = []
  for (const [f, colour, src] of EXPECT) { const s = await seekTo(f); seen.push({ f, want: colour + (src === null ? '' : '#' + src), got: s.colour + (s.src === null ? '' : '#' + s.src), ok: s.colour === colour && s.src === src && s.clock === f }) }
  console.log('TL preview seeks: ' + JSON.stringify(seen))
  const exact = seen.filter(s => s.ok).length
  PL.step(exact === EXPECT.length, `TL preview: after a seek to frame N the monitor presents the clip that owns N at its exact source frame (${exact}/${EXPECT.length} exact, incl. V2 over V1, a held still, a gap and a cut in both directions) ${JSON.stringify(seen.filter(s => !s.ok))}`)
  // fs-t2 PLAYBACK.md: on real takes a clip after a short (8-12 f) clip came 1-3 f late with two
  // elements per track. The next TWO playable clips are loaded and pre-seeked (stills, gaps and
  // offline clips are skipped): at frame 0 V1 holds Clip 1 shown, Clip 2 and Clip 4 ready at their in points.
  await seekTo(0); await page.waitForTimeout(300)
  const ahead = await page.evaluate(() => { const layer = document.querySelector('[data-slot="timeline"] .tlp-layer[data-track="V1"]'); return [...layer.querySelectorAll('video')].map(v => ({ clip: v.dataset.clip || '', shown: v.style.visibility === 'visible', t: Number(v.currentTime.toFixed(3)), ready: v.readyState })) })
  const held = ahead.map(a => a.clip).filter(Boolean).sort()
  const c4 = ahead.find(a => a.clip === 'c_4')
  PL.step(JSON.stringify(held) === '["c_1","c_2","c_4"]' && ahead.find(a => a.clip === 'c_1').shown && c4 && !c4.shown && Math.abs(c4.t - 6.5 / 24) < 0.01, `TL preview: V1 holds the shown clip and pre-seeks the next two playable clips (stills and offline skipped) ${JSON.stringify(ahead)}`)
  const offl = await seekTo(90)
  PL.step(offl.colour === 'black' && offl.note === 'Clip 6 · Offline', `TL preview: an offline clip shows black with its name and "Offline" (${JSON.stringify(offl.note)})`)
  await PL.shot('timeline-preview-still-wide')
  // Playing across cuts: sample every animation frame (rAF) while the transport runs from frame 10.
  await seekTo(10)
  await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 300, y: 10 } }); await seekTo(10)
  await page.evaluate(SAMPLE => { window.__tlSamples = []; const f = new Function('return (' + SAMPLE + ')()'); const loop = () => { window.__tlSamples.push({ t: performance.now(), ...f() }); if (window.__tlSamples.length < 400) window.__tlRaf = requestAnimationFrame(loop) }; window.__tlRaf = requestAnimationFrame(loop) }, SAMPLE.toString())
  // Drift is measured per presented frame: requestVideoFrameCallback on every preview <video> reads,
  // in that one callback, the frame really presented (pixel bits drawn there + metadata.mediaTime)
  // and the engine clock at that frame's expectedDisplayTime (its anchor carried forward to that instant).
  // The rAF loop above reads the clock and the element at different instants, which under CPU
  // load skews by a frame without the preview being late (w7-fest item 1).
  await page.evaluate(() => {
    const box = document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]'), engine = box.__timelineEngine
    const c = document.createElement('canvas'); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true })
    window.__tlVf = []; window.__tlVfOn = true
    for (const el of box.querySelectorAll('.tlp-layer video')) {
      const cb = (now, meta) => {
        if (!window.__tlVfOn) return
        if (engine.speed > 0 && el.style.visibility === 'visible' && el.dataset.clip) {
          const at = Number.isFinite(meta.expectedDisplayTime) ? meta.expectedDisplayTime : now
          const clock = engine.anchor.f + ((at - engine.anchor.t) / 1000) * engine.model.fps * engine.speed
          g.drawImage(el, 0, 0, 128, 72); const d = g.getImageData(0, 12, 128, 1).data
          let bits = 0; for (let k = 0; k < 8; k++) if (d[(16 * k + 8) * 4] > 128) bits |= 1 << k
          window.__tlVf.push({ clip: el.dataset.clip, clock: +clock.toFixed(3), bits, media: Math.round(meta.mediaTime * 24), pf: meta.presentedFrames })
        }
        el.requestVideoFrameCallback(cb)
      }
      el.requestVideoFrameCallback(cb)
    }
  })
  await page.keyboard.press(' ')
  await page.waitForFunction(() => { const s = window.__tlSamples; return s.length && s[s.length - 1].clock >= 44 }, null, { timeout: 8000 }).catch(() => {})
  await page.keyboard.press('k')
  const play = await page.evaluate(() => { cancelAnimationFrame(window.__tlRaf); return window.__tlSamples })
  const vf = await page.evaluate(() => { window.__tlVfOn = false; return window.__tlVf })
  const owner = f => f >= 30 && f < 36 ? ['yellow', 3 + f - 30] : f < 20 ? ['red', 4 + f] : f < 44 ? ['green', 2 + f - 20] : ['black', null]
  const cuts = [20, 30, 36].map(C => {
    const after = play.filter(s => s.clock >= C && s.clock < C + 6)
    const want = owner(C)[0]
    const firstOk = after.find(s => s.colour === want)
    return { cut: C, want, late: firstOk ? firstOk.clock - C : null, wrongAfter2: after.filter(s => s.clock >= C + 2 && s.colour !== want).length, black: after.filter(s => s.colour === 'black').length }
  })
  const steady = play.filter(s => s.clock > 10 && s.clock < 44 && ![20, 21, 30, 31, 36, 37].includes(s.clock) && s.src !== null)
  const signed = steady.map(s => s.src - owner(s.clock)[1])
  const drift = signed.map(Math.abs)
  const vsAudio = steady.filter(s => s.audio !== null).map(s => +(s.src - (owner(Math.floor(s.audio * 24))[1] + (s.audio * 24 % 1))).toFixed(2))
  const maxDrift = drift.length ? Math.max(...drift) : null
  const audioSync = play.filter(s => s.clock > 12 && s.audio !== null && !s.audioPaused).map(s => Math.abs(s.clock - s.audio * 24))
  // Per presented frame: the element's own clip (start, source in) maps the clock to the source frame it owes;
  // the first 2 frames after a clip's start are the cut steps' business (as above).
  const CLIPS = { c_1: [0, 20, 4], c_2: [20, 44, 2], c_6: [30, 36, 3] }
  const vfIn = vf.filter(r => CLIPS[r.clip] && Math.floor(r.clock) >= CLIPS[r.clip][0] + 2 && Math.floor(r.clock) < CLIPS[r.clip][1] && r.clock > 10)
  const vfSigned = vfIn.map(r => r.bits - (CLIPS[r.clip][2] + Math.floor(r.clock) - CLIPS[r.clip][0]))
  const vfMax = vfSigned.length ? Math.max(...vfSigned.map(Math.abs)) : null
  const vfBitsVsMedia = vfIn.filter(r => r.bits !== r.media).length
  console.log('TL preview playback: ' + JSON.stringify({ samples: play.length, cuts, maxDrift, vfMax, vfN: vfIn.length, vfBitsVsMedia, vfSigned: vfSigned.slice(0, 80), vfRows: vfIn.map(r => [r.clip, r.clock, r.bits, r.media, r.pf]), signed: signed.slice(0, 80), vsAudio: vsAudio.slice(0, 80), audioMax: audioSync.length ? Math.max(...audioSync).toFixed(2) : null, audioN: audioSync.length }))
  PL.step(play.length > 20 && cuts.every(c => c.late !== null && c.late <= 2 && c.wrongAfter2 === 0), `TL preview: playing across a cut shows the next clip's colour within 2 frames ${JSON.stringify(cuts)}`)
  PL.step(vfIn.length >= 24 && vfMax !== null && vfMax <= 2 && vfBitsVsMedia === 0, `TL preview: while playing, every presented source frame stays within 2 frames of the clock read in the same video-frame callback (max ${vfMax} over ${vfIn.length} presented frames; pixel bits = mediaTime in all but ${vfBitsVsMedia}; rAF-sampled max ${maxDrift})`)
  PL.step(audioSync.length > 10 && Math.max(...audioSync) <= 2, `TL preview: the music <audio> is the master clock: playhead = song time x 24 within 2 frames (${audioSync.length} samples, max ${audioSync.length ? Math.max(...audioSync).toFixed(2) : '-'} f)`)
  // J/K/L, Space, I/O, Shift+arrows (beats), arrows (frames).
  const tstate = () => page.evaluate(() => { const box = document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]'); const e = box.__timelineEngine; const l = document.querySelector('[data-slot="timeline"] [data-testid="tl-lanes"]'); return { speed: e.speed, frame: e.current, in: l.dataset.in, out: l.dataset.out, tc: document.querySelector('[data-slot="timeline"] [data-testid="tl-tc"]').textContent } })
  await seekTo(40)
  await page.keyboard.press('l'); await page.waitForTimeout(60); const l1 = await tstate()
  await page.keyboard.press('l'); await page.waitForTimeout(60); const l2 = await tstate()
  await page.keyboard.press('k'); await page.waitForTimeout(60); const k1 = await tstate()
  await page.keyboard.press('j'); await page.waitForTimeout(300); const j1 = await tstate()
  await page.keyboard.press('k'); await page.waitForTimeout(60); const k2 = await tstate()
  PL.step(l1.speed === 1 && l2.speed === 2 && k1.speed === 0 && j1.speed === -1 && j1.frame < k1.frame && k2.speed === 0, `TL: L plays (L again ×2), K stops, J plays backwards ${JSON.stringify({ l1: l1.speed, l2: l2.speed, k1: k1.speed, j1: [j1.speed, k1.frame, j1.frame], k2: k2.speed })}`)
  await seekTo(13)
  await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(60); const b1 = await tstate()
  await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(60); const b2 = await tstate()
  await page.keyboard.press('Shift+ArrowLeft'); await page.waitForTimeout(60); const b3 = await tstate()
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(60); const b4 = await tstate()
  PL.step(b1.frame === 24 && b2.frame === 36 && b3.frame === 24 && b4.frame === 23 && b4.tc === '01:00:00:23', `TL: Shift+→/← jump to the next/previous beat (every 12 f here), ← one frame ${JSON.stringify([b1.frame, b2.frame, b3.frame, b4.frame, b4.tc])}`)
  await page.keyboard.press('i'); await seekTo(60); await page.keyboard.press('o'); await page.waitForTimeout(80); const io = await tstate()
  PL.step(io.in === '23' && io.out === '60', `TL: I and O mark IN and OUT at the playhead (${io.in} → ${io.out})`)
  await page.keyboard.press(' '); await page.waitForTimeout(250); const sp = await tstate(); await page.keyboard.press(' '); await page.waitForTimeout(80); const sp2 = await tstate()
  PL.step(sp.speed === 1 && sp2.speed === 0 && sp2.frame > 60, `TL: Space plays and pauses (${sp.speed} → ${sp2.speed}, frame ${sp2.frame})`)
  await seekTo(32)
  await PL.shot('timeline-preview-wide')
  // Switching module away pauses; nothing plays behind another surface.
  await page.keyboard.press(' '); await page.waitForTimeout(150)
  await page.click('[data-seg="music"]'); await page.waitForTimeout(250)
  const away = await page.evaluate(() => { const box = document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]'); return { speed: box.__timelineEngine.speed, playing: [...box.querySelectorAll('video,audio')].filter(e => !e.paused).length } })
  PL.step(away.speed === 0 && away.playing === 0, `TL: leaving the Timeline pauses it; no media element keeps playing ${JSON.stringify(away)}`)
  await page.click('[data-seg="timeline"]'); await page.waitForTimeout(250)

  // ---- Item 3: readouts + "Hermes did" (read-only part) ----
  // Cut readout: V1 = 50 f + 46 f + 48 f; downbeats every 2 s (48 f) -> the first cut lands 2 f after downbeat 2.
  const cutDoc = () => doc([clip(1, { d: 50 }), clip(2, { d: 46 }), clip(3, { d: 48 })])
  await page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 })
  await boot(cutDoc(), { sources: [] })
  await page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'timeline' })
  await openTimeline()
  await page.waitForTimeout(400)
  const lanesBox = async () => page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); const r = l.getBoundingClientRect(); return { x: r.left, y: r.top, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start) } }, TL)
  const lb = await lanesBox()
  await page.mouse.click(lb.x + (50 - lb.start) * lb.ppf + 1, lb.y + 94 + 30); await page.waitForTimeout(150)
  const selText = () => page.textContent(TL + '[data-testid="tl-selection"]')
  const c1 = await selText()
  PL.step(c1 === 'Cut Clip 1 → Clip 2 at 01:00:02:02 · lands 2 f after downbeat 2', `TL: a click on a storyline cut selects it; the readout says where it lands on the music (${JSON.stringify(c1)})`)
  // The playhead is at 0: ↓ goes to the first cut (50), ↓ again to the second (96 = 4 s).
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100)
  const c2a = await selText()
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100)
  const c2 = await selText(), tc2 = await page.textContent(TL + '[data-testid="tl-tc"]')
  PL.step(c2a === c1 && c2 === 'Cut Clip 2 → Clip 3 at 01:00:04:00 · lands on downbeat 3' && tc2 === '01:00:04:00', `TL: ↓ goes to the next edit point and selects the cut there (${JSON.stringify([c2a, c2])}, ${tc2})`)
  await page.mouse.click(lb.x + (20 - lb.start) * lb.ppf, lb.y + 94 + 30); await page.waitForTimeout(100)
  const c3 = await selText()
  // Spec change (fs-t2 F1/D11): the playhead stands at 96 (Clip 3), so the readout marks the selection as such.
  PL.step(c3 === 'Selected: Clip 1 · V1 · 50 f · 01:00:00:00 – 01:00:02:01' /* w17-pcut CUT-120: the last frame */, `TL: a click on a clip selects it and names track, length and timecodes; with the playhead in another clip it says "Selected:" (${JSON.stringify(c3)})`)
  await PL.shot('timeline-cut-readout-wide')
  // Hermes writes revision 2 (Clip 2 46 f -> 58 f = one beat of 12 f, so Clip 3 moves 96 -> 108): the line appears with before -> after, Undo, Dismiss.
  const hermesDoc = () => { const d = cutDoc(); d.timelines[0].tracks[0].items[1].duration_frames = 58; return d }
  const firstState = cutDoc()
  await page.evaluate(([after, before]) => { const T = window.__tl; T.kept = { 1: before }; T.state = after; T.revision = 2; T.by = 'hermes'; T.label = 'Hermes: extend Clip 2 by one beat' }, [hermesDoc(), firstState])
  // The backend announces the write (plugin event timeline.changed); the line must show within 1 s (C22).
  const t0 = Date.now()
  await page.evaluate(id => window.__emit('timeline.changed', { project_id: id, revision: 2 }), PROJECT.project_id)
  await page.waitForSelector(TL + '[data-testid="tl-hermes"]', { timeout: 9000 }).catch(() => {})
  const seenAfter = Date.now() - t0
  PL.step(seenAfter < 1000, `TL: on timeline.changed the Hermes line is visible within 1 s (${seenAfter} ms; without the event the 4 s read is the fallback)`)
  const hl = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-hermes"]'); if (!e) return null; const b = e.getBoundingClientRect(), t = e.querySelector('[data-testid="tl-hermes-text"]'); return { text: t.textContent, title: t.title, before: e.dataset.before, after: e.dataset.after, btns: [...e.querySelectorAll('button')].map(x => ({ t: x.textContent || x.getAttribute('aria-label'), title: x.title, h: Math.round(x.getBoundingClientRect().height), primary: /fw-btn-primary/.test(x.className) })), y: Math.round(b.top), h: Math.round(b.height), monitorY: Math.round(document.querySelector(s + '[data-testid="tl-monitor"]').getBoundingClientRect().top), toolsB: Math.round(document.querySelector(s + '[data-testid="tl-tools"]').getBoundingClientRect().bottom), tracksY: Math.round(document.querySelector(s + '[data-testid="tl-tracks"]').getBoundingClientRect().top) } }, TL)
  console.log('TL hermes line: ' + JSON.stringify({ seenAfter, hl }))
  PL.step(hl && /^Hermes \d\d:\d\d · extend Clip 2 by one beat: Clip 2 46 f → 58 f · Clip 3 starts 96 f → 108 f · length 144 f → 156 f$/.test(hl.text) && hl.before === '1' && hl.after === '2', `TL: an agent write shows a "Hermes did" line on the timeline with before → after (${hl && JSON.stringify(hl.text)})`)
  // w3-cut (board E5-A): the line sits between the tool row and the tracks: "Hermes … · Show change · Undo".
  PL.step(hl && JSON.stringify(hl.btns.map(b => b.t)) === '["Show change","Undo","Dismiss"]' && hl.btns.every(b => b.h >= 24 && b.title && !b.primary) && hl.y >= hl.toolsB - 1 && hl.y + hl.h <= hl.tracksY + 1, `TL: the line sits between the tool row and the tracks with Show change, Undo and Dismiss (>= 24 px, titled, no second primary) ${JSON.stringify(hl)}`)
  // Lane w39-p2-mark: the changed clips carry the Nous mark (pixels against the Hermes line's DOM mark), never an "H";
  // Clip 2's badge sits at its right end (50 + 58 f), 17 px in.
  await page.waitForFunction(s => /"badge":"mark"/.test(document.querySelector(s + '[data-testid="tl-canvas"]').dataset.hermes || ''), TL, { timeout: 4000 }).catch(() => {})
  const lb2 = await lanesBox()
  const hd = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return { tiles: JSON.parse(c.dataset.hermes || '[]'), pal: JSON.parse(c.dataset.palette || '{}') } }, TL)
  const hm = hd.tiles.filter(h => h.badge === 'mark'), c2end = Math.round(lb2.x + (50 + 58 - lb2.start) * lb2.ppf - lb2.x)
  const hmk = hm.find(h => Math.abs(h.bx + 17 - c2end) <= 1)
  const hbp = hmk ? await require('./hermes-badge-pixels.cjs')(page, TL, hmk, hd.pal.hermes || '#9e94d5') : { ok: false }
  PL.step(hm.length >= 2 && Boolean(hmk) && hbp.ok, `TL: the changed clips carry the Nous mark on the track, not a letter (${hm.length} marks; Clip 2's vs the Hermes line's mark ${JSON.stringify(hbp)})`)
  await PL.shot('timeline-hermes-did-wide')
  // Undo: the kept revision before the write is read and written back as a new revision (an undo is undoable).
  const callsBefore = await page.evaluate(() => window.__tl.calls.length)
  await page.click(TL + '[data-testid="tl-hermes-undo"]')
  await page.waitForSelector(TL + '[data-testid="tl-hermes"]', { state: 'detached', timeout: 4000 }).catch(() => {})
  await page.waitForTimeout(300)
  const un = await page.evaluate(([n, before]) => { const T = window.__tl, c = T.calls.slice(n).filter(x => x.url !== '/projects/timeline/read'); return { calls: c.map(x => x.url.replace('/projects/timeline/', '')), rev: c[0] && c[0].body.revision, write: c[1] && { expected: c[1].body.expected_revision, by: c[1].body.by, label: c[1].body.label, same: JSON.stringify(c[1].body.state) === JSON.stringify(before) }, revision: T.revision, line: Boolean(document.querySelector('[data-slot="timeline"] [data-testid="tl-hermes"]')), docRev: document.querySelector('[data-slot="timeline"] [data-testid="tl"]').dataset.revision } }, [callsBefore, firstState])
  PL.step(JSON.stringify(un.calls) === '["revisions","write"]' && un.rev === 1 && un.write && un.write.expected === 2 && un.write.by === 'artist' && un.write.same && un.write.label === 'Undo Hermes: extend Clip 2 by one beat' && un.revision === 3 && !un.line && un.docRev === '3', `TL: Undo reads revision 1 and writes it back as revision 3 (the same two routes an agent uses); the line goes ${JSON.stringify(un)}`)
  const clip2 = async () => { const b = await lanesBox(); await page.mouse.click(b.x + (70 - b.start) * b.ppf, b.y + 94 + 30); await page.waitForTimeout(120); return selText() }
  const afterUndo = await clip2()
  // Spec change (fs-t2 F1/D11): after the undo the playhead (96) is in Clip 3, so "Selected:" leads.
  PL.step(afterUndo === 'Selected: Clip 2 · V1 · 46 f · 01:00:02:02 – 01:00:03:23' /* w17-pcut CUT-120 */, `TL: after Undo Clip 2 is 46 f again (${afterUndo})`)
  // A refused undo (the timeline moved on) keeps the line and says it was not undone.
  await page.evaluate(([after]) => { const T = window.__tl; T.kept[3] = T.state; T.state = after; T.revision = 4; T.by = 'hermes'; T.label = 'Hermes: extend Clip 2 by one beat' }, [hermesDoc()])
  await page.evaluate(id => window.__emit('timeline.changed', { project_id: id, revision: 4 }), PROJECT.project_id)
  await page.waitForSelector(TL + '[data-testid="tl-hermes"]', { timeout: 9000 }).catch(() => {})
  await page.evaluate(() => { const T = window.__tl; const w = window.fakeRest; window.fakeRest = async (u, o) => { if (u === '/projects/timeline/write') { window.fakeRest = w; return { error: { code: 'timeline_conflict', message: 'The timeline changed meanwhile; nothing was undone.' } } } return w(u, o) } })
  await page.click(TL + '[data-testid="tl-hermes-undo"]'); await page.waitForTimeout(300)
  const ref = await page.evaluate(s => ({ line: Boolean(document.querySelector(s + '[data-testid="tl-hermes"]')), err: (document.querySelector(s + '[data-testid="tl-hermes-error"]') || {}).textContent, title: (document.querySelector(s + '[data-testid="tl-hermes-error"]') || {}).title, rev: window.__tl.revision }), TL)
  PL.step(ref.line && ref.err === 'Not undone' && /changed meanwhile/.test(ref.title) && ref.rev === 4, `TL: a refused Undo keeps the line and says "Not undone" with the reason ${JSON.stringify(ref)}`)
  await page.click(TL + '[data-testid="tl-hermes-dismiss"]'); await page.waitForTimeout(200)
  const dis = await page.evaluate(s => ({ line: Boolean(document.querySelector(s + '[data-testid="tl-hermes"]')), rev: window.__tl.revision }), TL)
  dis.clip2 = await clip2()
  PL.step(!dis.line && dis.rev === 4 && dis.clip2 === 'Clip 2 · V1 · 58 f · 01:00:02:02 – 01:00:04:11' /* w17-pcut CUT-120 */, `TL: Dismiss hides the line and keeps the change ${JSON.stringify(dis)}`)
  // An artist write (by: artist) never shows the line.
  await page.evaluate(([after]) => { const T = window.__tl; T.state = after; T.revision = 5; T.by = 'artist'; T.label = 'trim' }, [cutDoc()])
  await page.evaluate(id => window.__emit('timeline.changed', { project_id: id, revision: 5 }), PROJECT.project_id)
  await page.waitForTimeout(600)
  const art = await page.evaluate(s => ({ line: Boolean(document.querySelector(s + '[data-testid="tl-hermes"]')), rev: document.querySelector(s + '[data-testid="tl"]').dataset.revision }), TL)
  PL.step(!art.line && art.rev === '5', `TL: the artist's own writes show no Hermes line ${JSON.stringify(art)}`)
  // Narrow pane: the line fits.
  PL.frame = { w: 496, h: 790 }
  await page.setViewportSize({ width: 496 + 960, height: 790 })
  await page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'timeline' })
  await PL.install('full', { before: FAKE }); await routeFixtures()
  await page.evaluate(([after, before]) => { window.__tl = { calls: [], kept: { 5: before }, state: after, revision: 6, by: 'hermes', label: 'Hermes: extend Clip 2 by one beat', sources: [] } }, [hermesDoc(), cutDoc()])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 903 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl-hermes"]', { timeout: 9000 }).catch(() => {})
  const hn = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-hermes"]'); if (!e) return null; const p = document.getElementById('page').getBoundingClientRect(); const t = e.querySelector('[data-testid="tl-hermes-text"]'); return { r: Math.round(e.getBoundingClientRect().right), pr: Math.round(p.right), btns: [...e.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().right)), undoCut: (u => !u || u.scrollWidth > u.clientWidth + 1)(e.querySelector('[data-testid="tl-hermes-undo"] .fw-btn-t')), trunc: t.scrollWidth > t.clientWidth, title: Boolean(t.title),
    // Opened straight on Timeline (no Image module mounted before): the module brings its own button styles.
    look: [...document.querySelectorAll(s + 'button')].filter(b => b.getClientRects().length).map(b => { const cs = getComputedStyle(b), svg = b.querySelector('svg'); return { t: b.textContent || b.getAttribute('aria-label'), white: (m => Boolean(m) && (m[4] === undefined || Number(m[4]) > 0.1) && (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 > 128)(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(cs.backgroundColor)), icon: !svg || svg.getBoundingClientRect().width >= 12, r: parseFloat(cs.borderTopLeftRadius) } }) } }, TL)
  const nh3 = await PL.noHScroll()
  PL.step(hn && hn.r <= hn.pr && hn.btns.every(r => r <= hn.pr) && !hn.undoCut && (!hn.trunc || hn.title) && nh3.scroll && !nh3.offenders.length && hn.look.length >= 5 && hn.look.every(b => !b.white && b.icon && b.r >= 2 && b.r <= 4), `TL 496 (opened straight on Timeline): the Hermes line fits the pane, cut text has its full text as title, every button is a styled workstation button with its icon ${JSON.stringify(hn)}`)
  await PL.shot('timeline-hermes-did-narrow')
  PL.frame = null
  await page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 })
  PL.step(PL.errors.length === 0, 'TL: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
