'use strict'
// Film Suite page-live section W25Audio2 (--only W25Audio2), lane w25-audio2: Audio board 2 (AUD-067, approved)
// with the orchestrator's additions, measured on song-a.mp3 (the Harbour Demo copy's song: 4:24.384, 176.47 BPM, Bar 1 at
// 0:10.519, irregular intro bars): peaks = the board-2 envelope cut from the real file (audio-board2-song-a.json), bars and
// sections = the cached Beat This! analysis and SongFormer map, lyric lines = the real line times (audio-map-songs.json).
// References: Audition / RX (the editor is the waveform, scaled to the file's peak), Logic (grid thins with the ruler; LCD
// Bar.Beat beside the time; Arrangement track numbered coloured parts; count-in bars before bar 1 never negative), Resolve
// Fairlight (meter beside the transport; M/S head buttons). 1600 and 496, light and dark. Every wait waits for a signal.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const REAL = require('./audio-board2-song-a.json')
  const MAP = require('./audio-map-songs.json').songA
  const at = 'W25Audio2'
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const FAKE = () => {
    const { real, map } = window.__w25a
    const base = window.fakeRest
    const S = window.__w25s = { calls: [] }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      // The Harbour copy's stored interpretation: Bar 1 at 0:10.519, 4/4, 176.47 BPM (resolved as music_core/resolver.py: bars
      // from the anchor; a downbeat closer than half a bar after it is not a bar of its own).
      const bars = [real.bar1, ...map.downbeats.filter(t => t >= real.bar1 + 0.6)]
      const interp = { tempo: { mode: 'fixed', selected_candidate_id: null, bpm: real.bpm, beat_unit: 'quarter', grid_source: 'regular_grid', confirmed_by_artist: true }, meter: { mode: 'fixed', numerator: 4, denominator: 4, regions: [], confirmed_by_artist: true }, downbeat: { mode: 'anchor', anchor_seconds: real.bar1, confirmed_by_artist: true }, sections: [], lyrics: null }
      const grid = { tempo: { grid_source: 'regular_grid', bpm: real.bpm }, beats: map.beats, downbeats: bars, bars: bars.map((t, i) => ({ bar_id: 'bar.' + String(i + 1).padStart(6, '0'), number: i + 1, start_seconds: t, end_seconds: bars[i + 1] || real.duration })), meter: { status: 'fixed', beats_per_bar: 4 } }
      if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
      if (url === '/music/evidence/read') return { ok: true, evidence: { schema: 'studio.music-evidence/1', families: { tempo: { candidates: [{ candidate_id: 'cand1', bpm: real.bpm, source: 'beat tracker', relation: 'none', confidence: 0.9 }] }, meter: { candidates: [{ beats_per_bar: 4 }] } } } }
      if (url === '/music/interpretation/read') return { ok: true, exists: true, revision: 1, interpretation: interp }
      if (url === '/music/map/resolve') return { ok: true, map: { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), interpretation: { scope: { kind: 'project' }, revision: 1 }, ...grid } }
      if (url === '/music/map/preview') return { ok: true, preview: { schema: 'studio.music-map-preview/1', track_sha256: b.track_sha256, evidence_id: b.evidence_id, ...grid } }
      if (url === '/music/analyze' && /song-a/i.test(String(b.path || ''))) return { proxy_path: 'C:/proxy/song-a-proxy.wav', source_sha256: 'a'.repeat(64), decoded_audio: { duration_seconds: real.duration }, beats: map.beats, downbeats: map.downbeats,
        sections: real.sections, accents: [], tempo_global: { bpm: real.bpm, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /song-a/i.test(String(b.path || ''))) return { peaks: real.peaks.map(a => [-a, a * 0.97]), buckets_per_sec: real.peaks.length / real.duration }
      if (url.startsWith('/music/song-map?') && /song-a/i.test(decodeURIComponent(url))) {
        const ready = (id, name, kind, data, more = {}) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data, ...more })
        const tracks = [ready('sections', 'Sections', 'spans', map.sections.map(x => ({ ...x, bar: 1, value: null }))), ready('words', 'Words', 'events', map.words, { engine: { id: 'faster-whisper-large-v3', version: '1.2.1' }, source: 'transcribed', lines: map.lines })]
        return { ok: true, schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), duration: real.duration, clock: { beats: map.beats, downbeats: map.downbeats }, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
      }
      return base(url, opts)
    }
  }
  const boot = async (w, mode, extra = []) => {
    PL.frame = w === 496 ? { w: 496, h: 790 } : null
    await page.goto('about:blank')
    await page.setViewportSize(w === 496 ? { width: 496 + 960, height: 790 } : { width: w, height: 1000 })
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
    await PL.install('full', { before: [new Function(`window.__w25a = ${JSON.stringify({ real: REAL, map: MAP })}`), FAKE, ...extra] })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2525 }), { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.route('http://fsh.local/**song-a-proxy**', serveWav)
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/song-a.mp3'] })
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && (document.querySelector(s + '[data-testid="mpro-sections"]') || {}).dataset?.source === 'song-map' && document.querySelector(s + '.smap-row[data-id="words"] [data-testid="words-region"]') && document.querySelector(s + '[data-testid="aud-bar-n"]') }, SH, { timeout: 15000 })
    await paint(mode)
    await settled()
  }
  // The proxy the transport plays: a silent WAV of exactly song A's length (8 kHz mono 8-bit), so the media duration equals
  // the evidence duration as on the bench (the level meter reads the file's peaks, not the speaker).
  const WAV = (() => { const n = Math.round(REAL.duration * 8000), b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b })()
  const serveWav = route => { const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || ''); if (!m) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: WAV }); const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), WAV.length - 1) : WAV.length - 1; return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${st}-${en}/${WAV.length}` }, body: WAV.subarray(st, en + 1) }) }
  const WIDTHS = [[1600, 'dark'], [1600, 'light'], [496, 'dark'], [496, 'light']]

  // Item 1: layout + waveform.
  const readLayout = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const R = n => Math.round(n * 10) / 10
    const tl = q('[data-testid="mpro-tl"]'), tr = q('[data-testid="mpro-transport"]'), wave = q('[data-testid="mpro-wave"]'), cv = wave.querySelector('canvas')
    const kids = [...tl.children].filter(e => e.getClientRects().length && getComputedStyle(e).position !== 'absolute')
    const lanesBottom = Math.max(...kids.map(e => { const rows = e.querySelector && e.querySelector('[data-testid="smap-rows"]'); const last = rows ? [...rows.children].filter(c => c.getClientRects().length).pop() : null; return (last || e).getBoundingClientRect().bottom }))
    // Ink rows of the waveform canvas (device px): the topmost and bottommost row with ink over the ground.
    const ink = c => { const x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data; let top = c.height, bot = -1; const cols = new Set()
      for (let y = 0; y < c.height; y++) for (let i = 0; i < c.width; i++) if (d[(y * c.width + i) * 4 + 3] > 40) { if (y < top) top = y; if (y > bot) bot = y; cols.add(i) }
      return { h: c.height, w: c.width, top, bot, cols: cols.size } }
    const wi = ink(cv)
    const ov = q('[data-testid="mpro-overview"]'), oi = ov ? ink(ov.querySelector('canvas')) : null
    const downs = [...wave.querySelectorAll('.mpro-mk.is-down,.mpro-tg.is-bar')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect().left).sort((a, b) => a - b)
    const gap = downs.slice(1).reduce((m, x, i) => Math.min(m, x - downs[i]), Infinity)
    const regions = [...document.querySelectorAll(s + '.smap-row[data-id="words"] [data-testid="words-region"]')].filter(e => e.getClientRects().length)
    const cut = regions.map(e => { const x = e.querySelector('[data-testid="words-line"]'), t = x ? x.textContent : ''; const line = (e.getAttribute('title') || '').replace(/ · \d+:\d+\.\d+$/, ''); const words = line.split(/\s+/).map(w => w.replace(/[,.;:!?]+$/, ''))
      const shown = t.replace(/…$/, '').split(/\s+/).filter(Boolean); return shown.length && !shown.every(w => words.includes(w.replace(/[,.;:!?]+$/, ''))) ? t : null }).filter(Boolean)
    return { lanesBottom: R(lanesBottom), trTop: R(tr.getBoundingClientRect().top), band: R(tr.getBoundingClientRect().top - lanesBottom), waveH: R(wave.getBoundingClientRect().height),
      peakShare: wi.bot >= 0 ? R(100 * (wi.bot - wi.top) / wi.h) : 0, ovCols: oi ? R(100 * oi.cols / oi.w) : 0, ovShare: oi && oi.bot >= 0 ? R(100 * (oi.bot - oi.top) / oi.h) : 0,
      downs: downs.length, gridGap: R(gap), regions: regions.length, cut: cut.slice(0, 6), hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }
  }, SH)
  for (const [W, mode] of WIDTHS) {
    await boot(W, mode)
    const g = await readLayout()
    const tag = `${at} item 1 ${W} ${mode}`
    PL.step(g.band <= 1 && g.waveH >= 220, `${tag}: no empty band under the lanes (lanes end ${g.lanesBottom}, transport ${g.trTop}, band ${g.band} px <= 1), waveform ${g.waveH} px >= 220`)
    PL.step(g.peakShare >= 85, `${tag}: waveform scaled to the song's loudest point: ink spans ${g.peakShare} % of the lane height (>= 85; song-a peak 0.88)`)
    PL.step(g.ovCols >= 95 && g.ovShare >= 60, `${tag}: overview shows the whole song: ink in ${g.ovCols} % of its columns (>= 95), ${g.ovShare} % of its height (>= 60)`)
    PL.step(g.downs >= 2 && g.gridGap >= 28, `${tag}: bar grid thinned at song zoom: ${g.downs} bar lines, min ${g.gridGap} px apart (>= 28, board 2)`)
    PL.step(g.regions >= 10 && g.cut.length === 0 && !g.hscroll, `${tag}: lyric words whole (${g.regions} regions, cut ${JSON.stringify(g.cut)}), no page h-scroll`)
    await PL.shot(`w25-audio2-item1-${W}-${mode}`)
  }
  // Item 1, zoomed in: the overview keeps the whole song; its window is the view.
  {
    await boot(1600, 'dark')
    await page.click(SH + '[data-testid="mpro-zoom-in"]')
    await page.click(SH + '[data-testid="mpro-zoom-in"]')
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return t && Number(t.dataset.viewEnd) - Number(t.dataset.viewStart) < 200 }, SH, { timeout: 5000 })
    const g = await readLayout()
    PL.step(g.ovCols >= 95, `${at} item 1 zoomed: the overview still shows the whole song (${g.ovCols} % of its columns inked)`)
  }
  // Item 2: level meter while playing, Bar.Beat beside the timecode, Bar column in the Marks list; Hermes reads both values.
  const states = () => page.evaluate(() => ((window.__fake.music || {}).states || []).map(x => x && x.music && x.music.readout).filter(Boolean))
  for (const [W, mode] of WIDTHS) {
    await boot(W, mode)
    const tag = `${at} item 2 ${W} ${mode}`
    // Bar.Beat: at 0:00 (pickup) '–'; at the first Chorus (1:12.483, a section start) its bar and beat.
    await page.waitForSelector(SH + '[data-testid="aud-barbeat"]', { timeout: 5000 }).catch(() => {})
    const bb0 = await page.evaluate(s => (document.querySelector(s + '[data-testid="aud-barbeat"]') || {}).textContent || null, SH)
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="mpro-play-song"]'); return b && !b.disabled }, SH, { timeout: 8000 })
    await page.click(SH + '[data-testid="mpro-section"][data-label^="Chorus"]')
    const bb1 = await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="aud-barbeat"]'); return e && /^\d+\.\d$/.test(e.textContent) && e.textContent }, SH, { timeout: 4000 }).then(h => h.jsonValue(), () => null)
    const geo = await page.evaluate(s => { const q = x => document.querySelector(s + x); const t = q('[data-testid="mpro-time"]'), b = q('[data-testid="aud-barbeat"]'), m = q('[data-testid="aud-meter"]'), tr = q('[data-testid="mpro-transport"]')
      if (!t || !b || !m) return null; const R = e => e.getBoundingClientRect(); const ov = (a, c) => a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom // boxes drawn over each other (a meter strip stacked under the timecode is not)
      return { bbRight: R(b).left >= R(t).right + 4, meterIn: R(m).top >= R(tr).top && R(m).bottom <= R(tr).bottom, overlap: ov(R(b), R(m)) || ov(R(t), R(m)), bbFs: getComputedStyle(b).fontSize } }, SH)
    PL.step(bb0 === '–' && bb1 && geo && geo.bbRight && geo.meterIn && !geo.overlap && geo.bbFs === '12px', `${tag}: Bar.Beat beside the timecode: '–' in the pickup (${bb0}), "${bb1}" at the first Chorus; meter inside the transport, nothing overlaps ${JSON.stringify(geo)}`)
    // The meter is empty while stopped and moves while playing.
    const idle = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="aud-meter"]'); return m ? { lvl: Number(m.dataset.level), playing: m.dataset.playing } : null }, SH)
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="mpro-play-song"]'); return b && !b.disabled }, SH, { timeout: 8000 })
    await page.click(SH + '[data-testid="mpro-play-song"]')
    const live = await page.waitForFunction(s => { const m = document.querySelector(s + '[data-testid="aud-meter"]'); return m && m.dataset.playing === 'true' && Number(m.dataset.level) > 20 && { lvl: Number(m.dataset.level) } }, SH, { timeout: 8000 }).then(h => h.jsonValue(), () => null)
    await page.click(SH + '[data-testid="mpro-play-song"]')
    PL.step(idle && idle.lvl === 0 && idle.playing === 'false' && live, `${tag}: level meter empty while stopped (${JSON.stringify(idle)}), moves while playing (${JSON.stringify(live)})`)
    // The Marks list has a Bar column: Intro '–' (before Bar 1), Chorus at its bar; the column never clips.
    await page.waitForSelector(SH + '[data-testid="mmk-bar"]', { timeout: 4000 }).catch(() => {})
    const col = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="mpro-list-row"]')].map(r => { const b = r.querySelector('[data-testid="mmk-bar"]'); return { n: r.querySelector('.mmk-n').textContent, bar: b ? b.textContent : null, clip: b ? b.scrollWidth > b.clientWidth + 0.5 || b.getBoundingClientRect().right > r.getBoundingClientRect().right : null } }), SH)
    const chorusBar = bb1 ? bb1.split('.')[0] : null
    PL.step(col.length >= 7 && col[0].bar === '–' && col.every(c => c.bar !== null && !c.clip) && col.some(c => /^Chorus/.test(c.n) && c.bar === chorusBar), `${tag}: Marks list has a Bar column (pickup '–', Chorus at bar ${chorusBar}) ${JSON.stringify(col.slice(0, 4))}`)
    // Hermes reads the same values (continuo_music_state: music.readout).
    // w39-p2-green4: Play/Pause above leaves the playhead where the pause landed (later under load), so the value to
    // compare is the Bar.Beat the stopped transport shows now, not the one read at the Chorus before playing.
    const bbNow = await page.waitForFunction(s => { const m = document.querySelector(s + '[data-testid="aud-meter"]'), e = document.querySelector(s + '[data-testid="aud-barbeat"]'); return m && m.dataset.playing === 'false' && e && /^\d+\.\d$/.test(e.textContent) && e.textContent }, SH, { timeout: 8000 }).then(h => h.jsonValue(), () => null)
    const pub = await page.waitForFunction(want => { const st = ((window.__fake.music || {}).states || []).map(x => x && x.music && x.music.readout).filter(Boolean); const last = st[st.length - 1]; return last && last.bar_beat === want && last }, bbNow, { timeout: 20000 }).then(h => h.jsonValue(), () => null)
    PL.step(Boolean(pub && bb1 && bbNow), `${tag}: Hermes reads Bar.Beat "${bbNow}" (shown after the pause; "${bb1}" at the Chorus) in the published music state (music.readout ${JSON.stringify(pub)}${pub ? '' : `; last published ${JSON.stringify((await states()).slice(-1)[0] || null)}`})`)
    await PL.shot(`w25-audio2-item2-${W}-${mode}`)
  }
  // Item 3: sections as coloured numbered blocks (one hue per kind), the pickup before Bar 1 shaded and never a negative bar.
  for (const [W, mode] of WIDTHS) {
    await boot(W, mode)
    const tag = `${at} item 3 ${W} ${mode}`
    const sec = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="mpro-section"]')].map(e => ({ label: e.dataset.label, kind: e.dataset.kind || null, bg: getComputedStyle(e).backgroundColor })), SH)
    const names = sec.map(x => x.label)
    const byKind = {}; sec.forEach(x => { (byKind[x.kind] = byKind[x.kind] || new Set()).add(x.bg) })
    const hues = Object.values(byKind).map(v => [...v])
    const distinct = new Set(hues.map(h => h[0])).size
    const want = ['Intro', 'Verse 1', 'Chorus 1', 'Verse 2', 'Chorus 2', 'Verse 3', 'Chorus 3']
    PL.step(JSON.stringify(names) === JSON.stringify(want) && hues.every(h => h.length === 1) && distinct === Object.keys(byKind).length && distinct >= 3, `${tag}: sections are numbered blocks, one colour per kind (${JSON.stringify(names)}; colours ${JSON.stringify(byKind && Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, [...v]])))})`)
    // Pixel: the Verse block and the Chorus block differ (Δ >= 12 in a channel) on the screenshot.
    const px = await page.evaluate(async s => { const pick = l => { const e = document.querySelector(s + `[data-testid="mpro-section"][data-label="${l}"]`) || document.querySelectorAll(s + '[data-testid="mpro-section"]')[l === 'Verse 1' ? 1 : 2]; const b = e.getBoundingClientRect(); return { x: Math.round(b.right - 6), y: Math.round(b.top + b.height / 2) } }; return { v: pick('Verse 1'), c: pick('Chorus 1') } }, SH)
    const shot = await page.screenshot()
    const rgb = await page.evaluate(async ([b64, pts]) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const at = p => [...g.getImageData(p.x, p.y, 1, 1).data].slice(0, 3); return { v: at(pts.v), c: at(pts.c) } }, [shot.toString('base64'), px])
    const delta = Math.max(...rgb.v.map((x, i) => Math.abs(x - rgb.c[i])))
    PL.step(delta >= 12, `${tag}: Verse and Chorus blocks differ on screen (Δ ${delta} >= 12; ${JSON.stringify(rgb)})`)
    // Pickup: shaded from 0 to Bar 1 (0:10.519), no bar number before it, Bars list starts with Pickup rows, never Bar 0 / -1.
    await page.click(SH + '[data-testid="mpro-marker-modes"] [data-mode="bars"]')
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="mpro-markers"]').dataset.mode === 'bars', SH, { timeout: 4000 })
    const pk = await page.evaluate(s => { const q = x => document.querySelector(s + x); const p = q('[data-testid="aud-pickup"]'), tl = q('[data-testid="mpro-tl"]'); const n1 = q('[data-testid="aud-bar-n"]')
      const rows = [...document.querySelectorAll(s + '[data-testid="mpro-list-row"]')].map(r => r.querySelector('.mmk-n').textContent)
      return { shaded: p ? Math.round(p.getBoundingClientRect().width) : 0, end: p ? Number(p.dataset.end) : null, tlW: tl.clientWidth, span: Number(tl.dataset.viewEnd) - Number(tl.dataset.viewStart), first: n1 ? { n: n1.textContent, t: Number(n1.dataset.t) } : null, rows: rows.slice(0, 6), neg: rows.some(r => /^Bar (0|-)/.test(r)) } }, SH)
    const wantW = Math.round(10.519 / pk.span * pk.tlW)
    PL.step(pk.end === 10.519 && Math.abs(pk.shaded - wantW) <= 2 && pk.first && pk.first.n === '1' && Math.abs(pk.first.t - 10.519) < 1e-3 && pk.rows[0] === 'Pickup' && pk.rows.includes('Bar 1') && !pk.neg, `${tag}: pickup before Bar 1 shaded (${pk.shaded} px, want ${wantW}), first number "1" at 0:10.519, Bars list ${JSON.stringify(pk.rows)} (no Bar 0 / negative)`)
    await page.click(SH + '[data-testid="mpro-marker-modes"] [data-mode="marks"]')
    const pub = await page.waitForFunction(() => { const st = ((window.__fake.music || {}).states || []).map(x => x && x.music && x.music.readout).filter(r => r && Array.isArray(r.sections)); const l = st[st.length - 1]; return l && l }, null, { timeout: 20000 }).then(h => h.jsonValue(), () => null)
    PL.step(pub && pub.pickup === 10.519 && pub.sections.map(x => x.name).join() === want.join() && pub.sections[0].bar === null && pub.sections[2].bar === 38, `${tag}: Hermes reads the numbered sections with their bars and the pickup (${JSON.stringify(pub && { pickup: pub.pickup, s: pub.sections.slice(0, 3) })})`)
    await PL.shot(`w25-audio2-item3-${W}-${mode}`)
  }
  // Item 4: stem M/S >= 24 px at 496 (Resolve Fairlight / Logic track heads), "Use in Cut" fixed at the inspector's bottom
  // at every height (DESIGN.md Inspector footer; the board draws it pinned under the body).
  const STEMS = () => {
    const base = window.fakeRest
    const peaks = f => Array.from({ length: 400 }, (_, i) => { const a = 0.1 + 0.6 * Math.abs(Math.sin(i / f)); return [-a, a] })
    const result = { schema: 'studio.audio-stems/1', split: 'four', label: '4 stems', model_label: 'HDEMUCS', sample_rate: 44100, channels: 2, seconds: 264.384, took_seconds: 40,
      stems: [['vocals', 'Vocals', 7], ['drums', 'Drums', 3], ['bass', 'Bass', 11], ['other', 'Other', 5]].map(([id, label, f]) => ({ id, label, seconds: 264.384, peaks: peaks(f) })),
      measured: { mix_frames: 1, stem_frames: {}, lengths_equal: true, max_length_difference_ms: 0, residual_db: -28.1 } }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/audio/stems/read') return { ok: true, split: 'four', result, splits: { vocals_rest: { ready: true, reasons: [] }, four: { ready: true, reasons: [] } }, labels: { vocals_rest: 'Vocals + rest', four: '4 stems' }, models: { vocals_rest: 'Mel-Band RoFormer', four: 'HDEMUCS' } }
      return base(url, opts)
    }
  }
  const readFoot = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), R = e => e.getBoundingClientRect()
    const btn = q('[data-testid="aud-use-in-cut"]'), host = q('[data-testid="fmu"]'), aside = q('[data-testid="fmu-aside"]')
    if (!btn || !host || !aside) return null
    // The visible bottom of the module's own scroller (fmu: the suite's footer bar sits below it).
    const page = document.getElementById('page'), vh = Math.min(window.innerHeight, R(page || host).bottom, R(host).bottom)
    return { btnTop: Math.round(R(btn).top), btnBottom: Math.round(R(btn).bottom), view: Math.round(vh), asideBottom: Math.round(Math.min(R(aside).bottom, vh)), foot: (f => f ? Math.round(R(f).bottom) : null)(q('[data-testid="aud-insp-foot"]')), visible: R(btn).top >= R(page || host).top && R(btn).bottom <= vh + 0.5 }
  }, SH)
  for (const [W, mode] of WIDTHS) {
    await boot(W, mode, [STEMS])
    const tag = `${at} item 4 ${W} ${mode}`
    await page.waitForSelector(SH + '[data-testid="aud-stem-mute"]', { timeout: 8000 })
    const ms = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="aud-stem-mute"],' + s + '[data-testid="aud-stem-solo"]')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 } }), SH)
    PL.step(ms.length >= 8 && ms.every(b => b.w >= 24 && b.h >= 24), `${tag}: stem M/S buttons >= 24 px (${ms.length} buttons, smallest ${JSON.stringify(ms.reduce((m, b) => (!m || b.w * b.h < m.w * m.h ? b : m), null))})`)
    // Use in Cut at every height: top and bottom of the module scroll, three window heights.
    const bad = []
    for (const H of (W === 496 ? [600, 790, 1000] : [700, 1000, 1200])) {
      await page.setViewportSize(W === 496 ? { width: 496 + 960, height: H } : { width: W, height: H })
      if (W === 496) await page.evaluate(h => { const p = document.getElementById('page'); if (p) p.style.height = h + 'px' }, H)
      await settled()
      for (const where of ['top', 'end']) {
        await page.evaluate(([s, w]) => { for (const m of [document.getElementById('pane-body'), document.querySelector(s + '[data-testid="fmu"]')]) if (m) m.scrollTop = w === 'top' ? 0 : m.scrollHeight; const b = document.querySelector(s + '[data-testid="aud-insp-edit"]'); if (b) b.scrollTop = w === 'top' ? 0 : b.scrollHeight }, [SH, where])
        const f = await readFoot()
        if (!f || !f.visible || f.asideBottom - f.btnBottom > 16) bad.push({ H, where, f })
      }
    }
    PL.step(bad.length === 0, `${tag}: Use in Cut stays fixed at the inspector's bottom at every height and scroll (misses ${JSON.stringify(bad.slice(0, 3))})`)
    await PL.shot(`w25-audio2-item4-${W}-${mode}`)
  }
  // W25A2_ITEM_5
}
