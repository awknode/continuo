'use strict'
// Continuo page-live section P6Cut (lane p6-cut; run alone with --only P6Cut). F5: the Cut carries the edit
// (charter cut decision 13). Fixture checks/fixtures/timeline/sample-cut.json, reshaped per case; the fake apply runs
// the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, published state, recorded requests), never
// fixed waits. Items (P6_CUT_ITEMS, default all):
//   1 End goes to the timeline end = the head length (end of the last item on any track, the song included; markers
//     are not items), Home to 0 (CUT-028)
//   2 the black tail (CUT-096/097, decision 13): Deliver's Check before render names it as one fact row with both
//     timecodes and the primary stays enabled; Range: picture sets IN-OUT to the picture; the 496 mini cut draws the
//     music lane with its waveform; the music clip menu's Trim song to picture sends the agent's trim_to_picture and
//     Ctrl+Z restores the song
//   3 filmstrip + waveform (CUT-098, MED-045): V1 takes AND folder files (/media/thumb) draw a filmstrip, a clip
//     without a poster its neutral tile with its name, the song its waveform with its clip bar on its lane's row
//   4 CUT-099: Snap = magnet, Blade = razor-blade glyph; the playhead frame count has its label
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { LENGTH } = require('../lib/cut-ui.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P6Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P6_CUT_ITEMS || '1,2,3,4').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const sourcesOf = state => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') }))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        ;(T.exports = T.exports || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        ;(T.calls = T.calls || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-29T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        // Undo (Ctrl+Z) = read the kept revision, write it back, as routes/projects/timeline_1.py answers it.
        if (url === '/projects/timeline/revisions' && body.revision === undefined) return { revisions: Object.keys(Object.assign({}, T.kept, { [T.revision]: 1 })).map(Number).map(r => ({ revision: r, label: '', by: 'artist', updated_at: '2026-10-29T12:00:00Z' })) }
        if (url === '/projects/timeline/revisions') { const kept = T.kept && T.kept[body.revision]; return kept ? { exists: true, revision: body.revision, updated_at: '2026-10-29T11:00:00Z', label: '', by: 'artist', state: kept } : { error: { code: 'revision_unknown', message: 'no such revision' } } }
        if (url === '/projects/timeline/write') {
          if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = body.state; T.by = body.by; T.label = body.label
          return { revision: T.revision, updated_at: '2026-10-29T12:00:00Z', created: [], removed: [], changed: [] }
        }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        if (url === '/projects/timeline/peaks') { const n = 50 * 300; return { ref: body.ref, buckets_per_second: 50, samples: n * 960, sample_rate: 48000, channels: 2, loudness: null, peaks: Array.from({ length: n }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 9)); return [-a, a] }) } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 13200, duration_seconds: 264, buckets: Array.from({ length: 13200 }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 7)); return [-a, a] }) } }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async (w, h, state) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] } }, [state, sourcesOf(state), SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 6061 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  }
  // The playhead after a key on the focused timeline: waits for the engine's frame to settle on the published value.
  const press = async key => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press(key)
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
    return page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return { engine: f.__timelineEngine.current, shown: Number(f.dataset.frame), length: document.querySelector(s + '[data-testid="tl-length"]').textContent } }, TL)
  }
  const tc = (f, fps = 24, start = 86400) => { const t = f + start, s = Math.floor(t / fps), p = n => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(t % fps)}` }
  const dur = (f, fps = 24) => { const s = Math.floor(f / fps), fr = String(f % fps).padStart(2, '0'); return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s ${fr} f` : `${s} s ${fr} f` }

  // Case A: 0:32 15 f picture (V1, 783 f) under a 4:24 09 f song (6345 f) and a marker past the song (markers are not
  // items: they never move the end). Case B: no song, V2 ends after V1.
  const SONG = 6345, PIC = 783
  const caseA = () => {
    const s = clone(SAMPLE_CUT.state), t = s.timelines[0]
    const v1 = t.tracks.find(x => x.id === 'V1')
    v1.items = v1.items.slice(0, 1); v1.items[0].duration_frames = PIC; v1.items[0].media_info.frames = PIC + 10
    t.tracks = t.tracks.filter(x => x.id !== 'V2')
    t.tracks.find(x => x.id === 'M1').music.duration_frames = SONG
    t.markers = [{ id: 'mk_1', frame: SONG + 240, duration_frames: 0, name: 'Note', kind: 'note', color: '', by: 'artist' }]
    return s
  }
  const caseB = () => {
    const s = clone(SAMPLE_CUT.state), t = s.timelines[0]
    t.tracks = t.tracks.filter(x => x.id !== 'M1')
    const v1end = t.tracks.find(x => x.id === 'V1').items.reduce((a, i) => a + i.duration_frames, 0)
    const v2 = t.tracks.find(x => x.id === 'V2')
    v2.items[0].record_start_frame = v1end - 6; v2.items[0].duration_frames = 30
    return { s, end: v1end - 6 + 30, v1end }
  }

  // ---- item 1: End = the timeline end (CUT-028, decision 13) ----
  if (ITEMS.includes('1')) {
    await boot(1600, 1000, caseA())
    const a = await press('End')
    PL.step(a.engine === SONG - 1 && a.shown === SONG - 1 && a.length === 'Length ' + dur(SONG),
      `${at} 1 A (0:32 picture, 4:24 song, a marker after the song): End lands on the timeline's last frame ${SONG - 1} (${tc(SONG - 1)}) = the head length "${'Length ' + dur(SONG)}", not on the marker ${JSON.stringify(a)}`)
    const h = await press('Home')
    PL.step(h.engine === 0, `${at} 1 A: Home goes to 0 ${JSON.stringify(h)}`)
    const B = caseB()
    await boot(1600, 1000, B.s)
    const b = await press('End')
    PL.step(b.engine === B.end - 1 && b.length === 'Length ' + dur(B.end) && B.end > B.v1end,
      `${at} 1 B (no song, V2 ends ${B.end - B.v1end} f after V1): End lands on ${B.end - 1} = the head length "${'Length ' + dur(B.end)}" ${JSON.stringify(b)}`)
  }

  // ---- item 2: the black tail (CUT-096/097, decision 13) ----
  // Case C: the song as Use in Cut places it, a sound clip on the music track A1 (file:<sha256>, map pinned).
  const caseC = () => {
    const s = caseA(), t = s.timelines[0]
    t.markers = []
    t.tracks.find(x => x.id === 'M1').music = null
    t.tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: SONG, source: { kind: 'media', ref: 'file:' + 'c'.repeat(64) }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: SONG + 10, sample_rate: 48000, channels: 2 }, record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 24, enabled: true, label: 'Song', note: '', map_id: 'd'.repeat(64) }] })
    return s
  }
  if (ITEMS.includes('2')) {
    const D = TL + '[data-testid="tl-deliver"] '
    const openDeliver = async () => {
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Control+m')
      await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    }
    const checkRows = () => page.evaluate(s => {
      const d = document.querySelector(s.trim())
      const open = d.querySelector('[data-testid="tl-deliver-check-open"]'); if (open) open.click()
      const rows = [...d.querySelectorAll('[data-testid="tl-deliver-check"] li')].map(l => ({ text: l.querySelector('.tld-ct').textContent, sev: l.dataset.sev, btn: l.querySelector('[data-testid="tl-deliver-picture-range"]') ? l.querySelector('[data-testid="tl-deliver-picture-range"]').textContent : null }))
      return { rows, go: !document.querySelector(s + '[data-testid="tl-deliver-go"]').disabled, range: d.querySelector('[data-testid="tl-deliver-range-text"]').textContent }
    }, D)
    for (const [name, make] of [['M1 song', caseA], ['song clip on A1', caseC]]) {
      const st = make(); st.timelines[0].markers = []
      await boot(1600, 1000, st)
      await openDeliver()
      const c = await checkRows()
      const want = `Picture ends ${tc(PIC - 1)} · song ${tc(SONG - 1)}` // w17-pcut CUT-120: ends name their last frame
      const tail = c.rows.filter(r => /^Picture ends/.test(r.text))
      PL.step(tail.length === 1 && tail[0].text === want && tail[0].btn === 'Range: picture' && c.go && /^Entire timeline/.test(c.range),
        `${at} 2 ${name}: Check before render names the black tail as one fact row "${want}" with Range: picture; Entire timeline stays and the primary stays enabled ${JSON.stringify(c)}`)
      await page.click(D + '[data-testid="tl-deliver-picture-range"]')
      await page.waitForFunction(s => /^IN – OUT/.test(document.querySelector(s + '[data-testid="tl-deliver-range-text"]').textContent), D, { timeout: 3000 })
      const r = await checkRows()
      PL.step(r.range === `IN – OUT · ${tc(0)} – ${tc(PIC - 1)}` /* w17-pcut CUT-120: the last picture frame, = the OUT field; the length stands once, in the render bar */ && r.rows.every(x => !/^Picture ends/.test(x.text)),
        `${at} 2 ${name}: Range: picture sets IN–OUT to 0…the picture end (render range "${r.range}"), the fact row goes ${JSON.stringify(r.rows.map(x => x.text))}`)
      if (name === 'song clip on A1') {
        await PL.shot('p6-cut-deliver-tail-1600-dark')
        // The 496 mini cut: V1 + the music lane with its waveform (CUT-097).
        await boot(496, 790, caseC())
        await openDeliver()
        await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-tracks"] [data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.sounds || '[]').some(x => x.wave > 0) }, D, { timeout: 6000 }).catch(() => {})
        const mini = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-tracks"] [data-testid="tl-canvas"]'); return c ? { layout: document.querySelector(s.trim()).dataset.layout, rows: JSON.parse(c.dataset.rows || '[]'), sounds: JSON.parse(c.dataset.sounds || '[]').map(x => ({ id: x.id, wave: x.wave })) } : null }, D)
        PL.step(mini && mini.layout === 'compact' && mini.rows.includes('track:V1') && mini.rows.includes('track:A1') && mini.sounds.some(x => x.id === 'a_1' && x.wave > 0),
          `${at} 2 496: Deliver's mini cut draws V1 and the music lane with the song's waveform (columns > 0) ${JSON.stringify(mini)}`)
        await PL.shot('p6-cut-deliver-tail-496-dark')
      }
    }
    // The music clip menu: Trim song to picture = the agent's trim_to_picture; Ctrl+Z restores the song.
    await boot(1600, 1000, caseC())
    await page.waitForSelector(TL + '.tlv-head[data-row="track:A1"]', { timeout: 4000 })
    const g = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(); const h = document.querySelector(s + '.tlv-head[data-row="track:A1"]'), hb = h.getBoundingClientRect(), lb = document.querySelector(s + '.tlv-head').getBoundingClientRect(); return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), y: r.top + (hb.top - lb.top) + hb.height / 2 } }, TL)
    const n0 = await page.evaluate(() => window.__tl.applied.length)
    await page.mouse.click(g.x + (300 - g.start) * g.ppf, g.y, { button: 'right' })
    await page.waitForSelector(TL + '[data-testid="tl-menu"]', { timeout: 3000 })
    const item = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="tl-menu"]'), b = m.querySelector('[data-cmd="trim-to-picture"]'); return { cmds: [...m.querySelectorAll('[data-cmd]')].map(x => x.dataset.cmd), head: (m.querySelector('.fw-menu-h') || {}).textContent, text: b ? b.querySelector('.tlv-menu-t').textContent : null, dis: b ? b.getAttribute('aria-disabled') : null } }, TL)
    PL.step(item.text === 'Trim song to picture' && !item.dis, `${at} 2: the music clip menu offers Trim song to picture, enabled ${JSON.stringify(item)}`)
    await page.click(TL + '[data-testid="tl-menu"] [data-cmd="trim-to-picture"]')
    await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 4000 })
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="tl"]').dataset.revision === String(window.__tl.revision), TL, { timeout: 4000 })
    const sent = await page.evaluate(() => window.__tl.calls.filter(c => c.url === '/projects/timeline/apply').map(c => c.body.ops))
    const after = await page.evaluate(() => window.__tl.state.timelines[0].tracks.find(t => t.id === 'A1').items[0].duration_frames)
    const len = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-length"]').textContent, TL)
    PL.step(item.text === 'Trim song to picture' && !item.dis && JSON.stringify(sent) === JSON.stringify([[{ op: 'trim_to_picture' }]]) && after === PIC && len === 'Length ' + dur(PIC),
      `${at} 2: the music clip menu's Trim song to picture sends the agent's [{op:'trim_to_picture'}]; the song ends with the picture (${after} f), the head says "${len}" ${JSON.stringify({ item, sent })}`)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    const r0 = await page.evaluate(() => window.__tl.revision)
    await page.keyboard.press('Control+z')
    await page.waitForFunction(r => window.__tl.revision > r, r0, { timeout: 4000 })
    const undone = await page.evaluate(() => window.__tl.state.timelines[0].tracks.find(t => t.id === 'A1').items[0].duration_frames)
    PL.step(undone === SONG, `${at} 2: Ctrl+Z restores the song (${undone} f = ${SONG})`)
  }

  // ---- item 3: filmstrip and waveform on clips (CUT-098, MED-045) ----
  // Case D: V1 = a take, a folder file (file:<sha256>, its stream URL names the path), a folder file without a poster;
  // the song on A1 (music). The fake /media/thumb answers a poster for clip-a.mp4 only; the feed poster route answers
  // studio jobs only (the take), as the backend does: a file:<sha256> is no job.
  if (ITEMS.includes('3')) {
    const POSTER = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAG0lEQVR4nGNkYPjPQApgIkn1qIZRDaMaBpMGAKLmAhHlFrGUAAAAAElFTkSuQmCC'
    const s = caseC(), t = s.timelines[0]
    const v1 = t.tracks.find(x => x.id === 'V1')
    const take = v1.items[0]; take.duration_frames = 96; take.media_info.frames = 361
    const file = (id, name) => ({ ...clone(take), id, label: name, source: { kind: 'media', ref: 'file:' + (id === 'c_f1' ? 'a' : 'b').repeat(64) } })
    v1.items = [take, file('c_f1', 'clip-a'), file('c_f2', 'clip-b')]
    const sources = s.timelines[0].tracks.flatMap(x => x.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', ...(i.source.kind === 'media' && i.id !== 'a_1' ? { stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\footage\\' + (i.id === 'c_f1' ? 'clip-a.mp4' : 'clip-b.mp4')) } : { stream_url: 'hermes-media://stream/x.webm' }) }))
    // Boot with these sources, then re-install the thumb fake on top of the booted page's fakeRest.
    PL.frame = { w: 840, h: 1000 }
    await page.setViewportSize({ width: 1920 + 960, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    const THUMBS = new Function('src', `const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => { const body = opts.body || {}; if (url === '/media/thumb') { (window.__thumbs = window.__thumbs || []).push(body.path); return /clip-a\\.mp4$/.test(body.path) ? { data_url: src } : { error: 'thumbnail unavailable' } } if (url === '/media/feed/poster') return /^studio:/.test(String(body.studio_job_id)) ? { mime_type: 'image/png', data_base64: src.split(',')[1] } : { error: { code: 'not_found', message: 'no such job' } }; return base(url, opts) }`)
    const THUMB_INJECT = new Function(`(${THUMBS.toString()})(${JSON.stringify(POSTER)})`)
    await PL.install('full', { before: [INJECT, FAKE, THUMB_INJECT] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] } }, [s, sources, SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 6063 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    const tilesOf = () => page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return { tiles: JSON.parse(c.dataset.tiles || '[]'), sounds: JSON.parse(c.dataset.sounds || '[]'), thumbs: window.__thumbs || [] } }, TL)
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const t = c ? JSON.parse(c.dataset.tiles || '[]') : []; return ['c_1', 'c_f1'].every(id => t.some(x => x.id === id && x.filmstrip > 0)) }, TL, { timeout: 6000 }).catch(() => {})
    const d = await tilesOf()
    const by = id => d.tiles.find(x => x.id === id) || {}
    PL.step(by('c_1').filmstrip > 0 && by('c_f1').filmstrip > 0 && d.thumbs.some(p => /clip-a\.mp4$/.test(p)),
      `${at} 3 840: V1 draws a filmstrip on the take (${by('c_1').filmstrip} frames) and on the folder file via /media/thumb (${by('c_f1').filmstrip} frames) ${JSON.stringify({ tiles: d.tiles.map(x => [x.id, x.filmstrip, x.poster]), thumbs: d.thumbs })}`)
    PL.step(by('c_f2').poster === 'tile' && by('c_f2').filmstrip === 0 && by('c_f2').text === 'clip-b',
      `${at} 3 840: a folder file without a poster draws its neutral tile with its name, no empty box ${JSON.stringify(by('c_f2'))}`)
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.sounds || '[]').some(x => x.id === 'a_1' && x.wave > 0) }, TL, { timeout: 6000 }).catch(() => {})
    const w = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'), cb = c.getBoundingClientRect(); const song = JSON.parse(c.dataset.sounds || '[]').find(x => x.id === 'a_1'); const h = document.querySelector(s + '.tlv-head[data-row="track:A1"]').getBoundingClientRect(); const lanes = document.querySelector(s + '[data-testid="tl-lanes"]').getBoundingClientRect(); const head0 = document.querySelector(s + '.tlv-head').getBoundingClientRect(); return { song, headTop: Math.round(h.top - head0.top), headH: Math.round(h.height), laneTop: Math.round(lanes.top - cb.top) } }, TL)
    PL.step(w.song && w.song.wave > 0 && Math.abs(w.song.y - w.headTop) <= 1 && Math.abs(w.song.h - w.headH) <= 1,
      `${at} 3 840: the song on its music track draws its waveform (${w.song && w.song.wave} columns) and its clip bar sits on its lane's row (clip y ${w.song && w.song.y} h ${w.song && w.song.h} = head y ${w.headTop} h ${w.headH}) ${JSON.stringify(w)}`)
    await PL.shot('p6-cut-filmstrip-840-dark')
  }

  // ---- item 4a: Snap = magnet, Blade = blade glyph, the frame count labelled (CUT-099) ----
  if (ITEMS.includes('4')) {
    await boot(840, 1000, caseC())
    const g = await page.evaluate(s => {
      const svg = id => { const b = document.querySelector(s + `[data-testid="tl-tool-${id}"] svg`); return b ? b.innerHTML : '' }
      const lab = document.querySelector(s + '[data-testid="tl-frame-label"]'), fr = document.querySelector(s + '[data-testid="tl-frame-no"]')
      const lb = lab ? lab.getBoundingClientRect() : null, fb = fr.getBoundingClientRect()
      return { snap: svg('snap'), blade: svg('blade'), label: lab ? lab.textContent : null, frame: fr.textContent, aria: fr.getAttribute('aria-label'), before: lb ? lb.right <= fb.left + 0.5 && Math.abs((lb.top + lb.height / 2) - (fb.top + fb.height / 2)) <= 2 : false }
    }, TL)
    // Changed by w39-p2-icons (third pass: Blade is the cut itself, one clip split by a vertical line that runs past its top and bottom; study w39-icons): the blade must be
    // exactly the FW_ICONS 'blade' drawing, every path d in order (was: starts with the old flat rectangle), at least as strict.
    const BLADE = require('../lib/glyph-row.cjs').FW.blade, ds = h => (String(h || '').match(/ d="[^"]+"/g) || []).join('')
    PL.step(/^<path d="m6 15-4-4 6\.75-6\.77/.test(g.snap) && Boolean(BLADE) && /^<path d="M9\.5 8\.5h-6a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h6M14\.5 8\.5h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-6"/.test(g.blade) && ds(g.blade) === ds(BLADE) && ds(BLADE).length > 40,
      `${at} 4 CUT-099: Snap draws the magnet, Blade the cut glyph (a clip split by one vertical line; no camera, no crop shape) ${JSON.stringify({ snap: g.snap.slice(0, 40), blade: g.blade.slice(0, 40) })}`)
    PL.step(g.label === 'Frame' && g.before && /^\d+ f$/.test(g.frame) && /^Frame \d+$/.test(g.aria || ''),
      `${at} 4 CUT-099: the frame count beside the length carries its label "Frame" on its left ${JSON.stringify(g)}`)
    await PL.shot('p6-cut-toolrow-840-dark')
  }
}
