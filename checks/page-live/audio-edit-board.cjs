'use strict'
// Film Suite page-live section W18Aedit (run alone with --only W18Aedit): lane w18-aedit, Audio Edit as board D2-TAFEL-2a
// ("Vorschlag"; kit tafel2-kit/variants-d2.js) on the REAL bar lists, song maps, keys and basic sections of song-a.mp3 and
// song B (audio-edit-songs.json, cut from the cached Beat This! analyses and SongFormer maps of both songs), whole
// song, 1600 / 1456 / 496, light and dark. Rows: AUD-132 (Bars lane >= 40 px, one m:ss ruler, one recessive grid through
// Sections and Waveform only, no dashes, no barcode, no legend), AUD-133/129 (named parts in band, Markers, bridge),
// AUD-128 (one "needs the song engine" row), owner audit 6 (monochrome thin drum ticks), AUD-136 (header = file name),
// owner audit 9 (Key row), AUD-137 (one Analysis select, row gaps), AUD-083 (Length m:ss.mmm).
// Every wait waits for a signal (DOM state, published bridge state, the end of animations), never for time.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const SONGS = require('./audio-edit-songs.json')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const FAKE = () => {
    const { songs, missingEngine } = window.__w18Aedit
    const base = window.fakeRest
    const pick = p => (/song-a/i.test(String(p || '')) ? songs.songA : /song-b/i.test(String(p || '')) ? songs.songB : null)
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze') {
        const s = pick(b.path)
        if (s) {
          const db = s.downbeats, spb = (db[db.length - 1] - db[0]) / (db.length - 1)
          const beats = db.flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4])
          return { proxy_path: null, source_sha256: (s === songs.songA ? 'a' : 'b').repeat(64), decoded_audio: { duration_seconds: s.duration }, beats, downbeats: db,
            sections: s.basic_sections, accents: db.map((t, i) => ({ time: t, salience: (i % 4) / 3 })), energy: db.map((t, i) => ({ time: t, value: 0.3 + (i % 5) / 10 })),
            key: s.key, mode: s.mode, key_confidence: s.key_confidence,
            tempo_global: { bpm: s.bpm, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
        }
      }
      if (url === '/music/peaks' && pick(b.path)) { const s = pick(b.path); return { peaks: Array.from({ length: Math.ceil(s.duration * 20) }, (_, i) => { const a = 0.35 + 0.45 * Math.abs(Math.sin(i / 37)); return [-a, a] }), buckets_per_sec: 20 } }
      if (url.startsWith('/music/song-map?')) {
        const s = /song-a/i.test(decodeURIComponent(url)) ? songs.songA : /song-b/i.test(decodeURIComponent(url)) ? songs.songB : null
        if (s) {
          const curve = { hop_s: 1, unit: 'dBFS', values: Array.from({ length: Math.ceil(s.duration) }, (_, i) => -30 + 18 * Math.sin(i / 9)) }
          const ready = (id, name, kind, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data })
          const none = (id, name, kind) => ({ id, name, kind, status: 'not_installed', status_label: 'Not installed', reason: 'not_installed', reason_text: 'The song engine is not installed', engine: null, confidence: null, data: null })
          const tracks = missingEngine
            ? [['sections', 'Sections', 'spans'], ['loudness_mix', 'Level', 'curve'], ['novelty', 'Novelty', 'curve'], ['kick', 'Kick', 'events'], ['snare', 'Snare', 'events'], ['hat', 'Hat', 'events'], ['crash', 'Crash', 'events'], ['melody', 'Melody', 'curve']].map(r => none(...r))
            : [ready('sections', 'Sections', 'spans', s.sections.map(x => ({ ...x, bar: 1, value: null }))), ready('loudness_mix', 'Level', 'curve', curve), ready('novelty', 'Novelty', 'curve', curve),
              ready('kick', 'Kick', 'events', s.hat.filter((_, i) => i % 4 === 0).map(h => ({ t: h.t, bar: 1, value: h.value }))), ready('snare', 'Snare', 'events', s.hat.filter((_, i) => i % 4 === 2).map(h => ({ t: h.t, bar: 1, value: h.value }))),
              ready('hat', 'Hat', 'events', s.hat.map(h => ({ t: h.t, bar: 1, value: h.value }))), ready('crash', 'Crash', 'events', [{ t: s.duration * 0.45, bar: 1, value: 0.4 }]),
              ready('risers', 'Risers', 'spans', [{ start: s.duration * 0.3, end: s.duration * 0.34, bar: 1, value: 1 }])]
          return { ok: true, schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), duration: s.duration, tracks }, engine: { installed: !missingEngine, engine_sha256: 'e'.repeat(64) }, job: null }
        }
      }
      // Changed by w39-regress (fixture, not an assertion): the core fake's /music/map/resolve answers one fixed 5 s grid
    // (bars 0, 2, 4) for every song. Since 71de1ed4 (w34-fix item 2, AUD-155 rest) the page numbers the Bars lane from the
    // resolved map's bars, so that grid replaced this song's own bars. The real resolver gives a detected-beats map with
    // a fixed 4/4 bars on the song's own beats (music_core/resolver.py; in this fixture every 4th beat = its downbeats); the fake now answers that
    // while the artist stored no interpretation of the track.
      if (url === '/music/map/resolve') {
        const out = await base(url, opts), sha = String(b.track_sha256 || ''), s = sha === 'a'.repeat(64) ? songs.songA : sha === 'b'.repeat(64) ? songs.songB : null
        const stored = window.__fake && window.__fake.tm && window.__fake.tm.by[sha]
        if (s && out && out.map && !(stored && stored.exists)) { const db = s.downbeats, spb = (db[db.length - 1] - db[0]) / (db.length - 1)
          return { ...out, map: { ...out.map, tempo: { grid_source: 'detected_beats', bpm: s.bpm }, beats: db.flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4]), downbeats: db, bars: db } } }
        return out
      }
      return base(url, opts)
    }
  }
  const FILES = { songA: 'C:/music/song-a.mp3', songB: "C:/music/song-b.mp3" }
  const boot = async (vp, mode, song, opts = {}) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.audio.lanesNarrowDefault'] = true } })
    await page.goto('about:blank') // w18-amapd (D5 cause, same race as W18Amap): leave the previous page so its debounced Shoot context save cannot write the old track back into the storage PL.install seeds from
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
    const arg = { songs: SONGS, missingEngine: Boolean(opts.missingEngine) }
    await PL.install('full', { before: [new Function(`window.__w18Aedit = ${JSON.stringify(arg)}`), FAKE] })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1818 }), { project_id: 'prj_' + '8'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    // The timing map service on (as 4c2.cjs): the artist's grid and the Bar 1 handle exist.
    await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(f => { window.hermesDesktop.selectPaths = async () => [f] }, FILES[song])
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); const m = document.querySelector(s + '[data-testid="smap"]'); return e && e.dataset.analysis === 'done' && m && m.dataset.state === 'done' && document.querySelector(s + '[data-testid="aud-bar-n"]') }, SH, { timeout: 15000 })
    if (!opts.missingEngine) await page.waitForFunction(s => (document.querySelector(s + '[data-testid="mpro-sections"]') || {}).dataset?.source === 'song-map', SH, { timeout: 8000 }).catch(() => {})
    // The Analysis section is closed once the song is analysed (Tafel 2a); open it so its rows can be measured.
    await page.evaluate(s => { const h = document.querySelector(s + '[data-testid="aud-sec-analysis"] [aria-expanded="false"]'); if (h) h.click() }, SH)
    await page.waitForSelector(SH + '[data-testid="mpro-analyse-box"]', { timeout: 5000 }).catch(() => {})
    await paint(mode)
    await settled()
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const vis = e => e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'
    const B = e => e.getBoundingClientRect()
    const R = n => Math.round(n * 10) / 10
    const nums = qa('[data-testid="aud-bar-n"]').filter(vis).map(e => ({ n: e.textContent, l: B(e).left })).sort((a, b) => a.l - b.l)
    const numGap = nums.slice(1).reduce((m, x, i) => Math.min(m, x.l - nums[i].l), Infinity)
    const barsl = q('[data-testid="trk-barsl"]')
    const laneTicks = barsl ? [...barsl.querySelectorAll('.mpro-barline')].filter(vis).length : 0
    // Grid lines: where are they drawn?
    const gridIn = sel => qa(sel).reduce((n, el) => n + [...el.querySelectorAll('.mpro-barline,.mpro-mk.is-down,.mpro-mk.is-beat')].filter(vis).length, 0)
    const gl = q('[data-testid="mpro-wave"] .mpro-mk.is-down')
    const alpha = c => { const m = /\/\s*([\d.]+)\)$/.exec(c) || /rgba\([^)]*,\s*([\d.]+)\)$/.exec(c); return m ? Number(m[1]) : 1 }
    const secLine = q('[data-testid="mpro-sections"] .mpro-barline')
    const glStyle = gl ? { w: R(B(gl).width), c: getComputedStyle(gl).backgroundColor, a: R(alpha(getComputedStyle(gl).backgroundColor) * 100) / 100, same: secLine ? getComputedStyle(secLine).backgroundColor === getComputedStyle(gl).backgroundColor : false } : null
    const dashed = qa('*').filter(vis).filter(e => /dashed/.test(getComputedStyle(e).borderLeftStyle) && B(e).height > 20).map(e => e.className)
    const sec = qa('[data-testid="mpro-section"]').filter(vis).map(e => ({ label: e.dataset.label || e.textContent /* Changed by w18-aedit2 item 2: the part's name (its text may be empty when narrow) */, text: e.textContent, room: B(e).width /* Changed by w18-amapc item 2 */, title: e.title, clipped: e.firstChild && e.firstChild.scrollWidth > e.firstChild.clientWidth + 0.5, bg: getComputedStyle(e).backgroundColor }))
    const marks = qa('[data-testid="mmk-row"], .mmk-row').filter(vis).map(e => e.textContent.replace(/\s+/g, ' ').trim())
    const ticks = qa('.smap-row[data-id="hat"] .smap-tick, .smap-row[data-id="kick"] .smap-tick, .smap-row[data-id="snare"] .smap-tick, .smap-row .smap-dens>i').filter(vis) /* Changed by w18-aedit2 item 4: a dense lane's density columns are its marks */
    const tickCol = [...new Set([...ticks.map(e => getComputedStyle(e).backgroundColor), ...qa('.smap-row .smap-env path').filter(vis).map(e => getComputedStyle(e).fill)])] /* Changed by w18-amapc item 3: a dense lane's envelope fill counts as its mark colour */
    const hatX = qa('.smap-row[data-id="hat"] .smap-tick').filter(vis).map(e => B(e).left).sort((a, b) => a - b)
    const hatGap = hatX.slice(1).reduce((m, x, i) => Math.min(m, x - hatX[i]), Infinity)
    const tickW = Math.max(0, ...ticks.map(e => B(e).width))
    const crash = qa('.smap-row[data-id="crash"] .smap-tick').filter(vis).map(e => R(B(e).height))
    const head = q('[data-testid="aud-file"]')
    const an = q('[data-testid="mpro-analyse-box"]')
    const anRows = an ? [...an.querySelectorAll(':scope > .fw-prow')].filter(vis).map(e => B(e)) : []
    const anGaps = anRows.slice(1).map((r, i) => R(r.top - anRows[i].bottom))
    const b1 = q('[data-testid="mpro-bar1"]')
    // w18-aedit2: every bar number against its own downbeat on the lane clock; Bar 1's time (the handle's).
    const tlc = q('[data-testid="mpro-tl"]'), laneB = barsl ? B(barsl.querySelector('.mpro-barsl') || barsl) : null
    const numAt = laneB && tlc ? qa('[data-testid="aud-bar-n"]').filter(vis).map(e => { const vs = Number(tlc.dataset.viewStart), ve = Number(tlc.dataset.viewEnd), t = Number(e.dataset.t); return { n: Number(e.textContent), t, dx: R(B(e).left - 3 - (laneB.left + (t - vs) / (ve - vs) * laneB.width)) } }) : []
    // contrast of a text against the first opaque ground behind it (WCAG 2.x relative luminance)
    const rgb = c => { const m = /rgba?\(([^)]+)\)/.exec(c) || /color\(srgb ([^)]+)\)/.exec(c); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return /srgb/.test(c) ? { r: v[0] * 255, g: v[1] * 255, b: v[2] * 255, a: v[3] ?? 1 } : { r: v[0], g: v[1], b: v[2], a: v[3] ?? 1 } }
    const ground = e => { let n = e; const stack = []; while (n && n.nodeType === 1) { const c = rgb(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break } n = n.parentElement } let out = { r: 255, g: 255, b: 255 }; for (const c of stack.reverse()) out = { r: c.r * c.a + out.r * (1 - c.a), g: c.g * c.a + out.g * (1 - c.a), b: c.b * c.a + out.b * (1 - c.a) }; return out }
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
    const contrast = e => { if (!e) return null; const f = rgb(getComputedStyle(e).color), g = ground(e); const fg = f ? { r: f.r * f.a + g.r * (1 - f.a), g: f.g * f.a + g.g * (1 - f.a), b: f.b * f.a + g.b * (1 - f.a) } : g; const a = lum(fg), b2 = lum(g); return R((Math.max(a, b2) + 0.05) / (Math.min(a, b2) + 0.05)) }
    const ins = qa('.atl .mpro-in').filter(vis)
    const ml = q('[data-testid="mpro-marker-list"]')
    return {
      numAt, barOneT: b1 ? Number(b1.dataset.time) : null,
      cr: { bpm: contrast(q('[data-blk="tempo"] input[aria-label="BPM in beats per minute"]')), grid: contrast(q('input[aria-label="Grid offset in milliseconds"]')), transport: ins.map(contrast) },
      timeHead: (() => { const h = q('[data-testid="trk-ruler"] [data-testid="trk-head"]'); return h ? h.textContent : null })(), keyTitle: (q('[data-testid="aud-key"]') || {}).title || null,
      secShown: qa('[data-testid="mpro-section"]').filter(vis).map(e => ({ name: e.dataset.label, text: e.textContent, room: B(e).width, chip: !!e.querySelector('[data-testid="mpro-sec-chip"]'), need: (() => { const c = document.createElement('canvas').getContext('2d'); c.font = `${getComputedStyle(e).fontSize} ${getComputedStyle(e).fontFamily}`; return c.measureText(String(e.dataset.label).slice(0, 2)).width + 2 + 4 })() })), // Changed by w18-amapd D2: chip + its measured need
      mlRows: ml ? ml.querySelectorAll('li').length : 0, mlClip: ml ? ml.scrollHeight - ml.clientHeight : null,
      dens: ['kick', 'snare', 'hat'].map(id => { const r = q('.smap-row[data-id="' + id + '"]'); const d = r && r.querySelector('[data-testid="smap-dens"]'); return { id, dens: !!d, ticks: r ? r.querySelectorAll('.smap-tick').length : 0, paths: d ? d.querySelectorAll('path').length : 0, ys: d ? String(d.dataset.ys || '').split(',').filter(Boolean).map(Number) : [] } }), /* Changed by w18-amapc item 3: the envelope's per-column top edge replaces per-column opacity */
      nums: nums.length, numGap: R(numGap), firstNum: nums[0] && nums[0].n, laneTicks,
      rulers: qa('[data-testid="mpro-rl"]').filter(vis).map(e => e.textContent).slice(0, 3), barLabelsInRuler: qa('[data-testid="mpro-bl"]').filter(vis).length,
      gridSec: gridIn('[data-testid="mpro-sections"]'), gridWave: gridIn('[data-testid="mpro-wave"]'), gridRows: gridIn('[data-testid="smap-rows"]') + gridIn('[data-testid="trk-energy"]'),
      glStyle, dashed, tg: qa('[data-testid="mpro-tgrid"]').filter(vis).length, legend: qa('[data-testid="mpro-tgrid-label"]').filter(vis).length, accents: qa('[data-testid="mpro-accents"] .mpro-acc-tick').filter(vis).length,
      energy: !!q('[data-testid="trk-energy"]'), sec, secSource: (q('[data-testid="mpro-sections"]') || {}).dataset?.source || null, marks, markersHead: (q('[data-testid="aud-sec-markers-v"]') || {}).textContent || '',
      tickCol, tickW: R(tickW), hatGap: R(hatGap), crash, accent: getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim(),
      install: qa('[data-testid="smap-need-install"]').length,
      need: qa('[data-testid="smap-need-engine"]').filter(vis).map(e => e.textContent), notInstalled: qa('[data-testid="smap-state"]').filter(vis).filter(e => /Not installed/.test(e.textContent)).length,
      head: head ? head.textContent : null, key: (q('[data-testid="aud-sec-key-v"]') || {}).textContent || null, keySure: (q('[data-testid="aud-key"]') || {}).dataset?.sure || null,
      tempoHead: (q('[data-testid="aud-sec-tempo-v"]') || {}).textContent || null,
      anSelects: an ? an.querySelectorAll('select').length : null, shown: !!q('[data-testid="mpro-engine-shown"]'), anGaps,
      len: (q('[data-testid="mpro-length"]') || {}).value || null,
      // The handle's own time on the lane's clock (the fake timing service's grid starts at 0 s; the bench compares it with
      // the real bar 1 of each song).
      b1: b1 && barsl ? (() => { const tl = q('[data-testid="mpro-tl"]'), vs = Number(tl.dataset.viewStart), ve = Number(tl.dataset.viewEnd), lane = B(barsl.querySelector('.mpro-barsl') || barsl)
        return { inLane: B(b1).top >= B(barsl).top - 0.5 && B(b1).bottom <= B(barsl).bottom + 0.5, x: R(B(b1).left + B(b1).width / 2), one: R(lane.left + (Number(b1.dataset.time) - vs) / (ve - vs) * lane.width), t: b1.dataset.time } })() : null
    }
  }, SH)
  const pub = () => page.evaluate(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return st && st.music ? st.music : null })
  const IOL_PARTS = ['Intro 0:00', 'Verse 0:08.6', 'Chorus 0:25.8', 'Verse 0:51.1', 'Chorus 1:15.6', 'Outro 1:37.7']
  const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; const r = Math.round(s * 10) / 10; return `${m}:${(Number.isInteger(r) ? String(r).padStart(2, '0') : r.toFixed(1).padStart(4, '0'))}` }
  for (const song of ['songA', 'songB']) {
    for (const vp of [{ width: 1600, height: 1000 }, { width: 1456, height: 1000 }, { width: 496, height: 790 }]) {
      for (const mode of ['dark', 'light']) {
        const W = vp.width, tag = `${song} ${W} ${mode}`
        await boot(vp, mode, song)
        const g = await read()
        PL.step(g.nums >= 2 && g.numGap >= 40 && g.firstNum === '1' && g.laneTicks === g.nums && g.barLabelsInRuler === 0,
          `W18Aedit AUD-132 ${tag}: Bars lane numbers >= 40 px apart (${g.nums}, min ${g.numGap} px), first "1", a tick only at each number (${g.laneTicks} ticks), no bar labels in the m:ss ruler (${g.barLabelsInRuler}; ${JSON.stringify(g.rulers)})`)
        PL.step(g.gridSec > 0 && g.gridWave > 0 && g.gridRows === 0 && g.glStyle && g.glStyle.w <= 1.01 && g.glStyle.a <= 0.25 && g.glStyle.same,
          `W18Aedit AUD-132 ${tag}: one recessive grid, 1 px, --fw-line-2 (base 22 %: alpha ${g.glStyle && g.glStyle.a} <= 0.25), the same line in Sections and Waveform (${JSON.stringify(g.glStyle)}), only in Sections (${g.gridSec}) and Waveform (${g.gridWave}), none in other lanes (${g.gridRows})`)
        PL.step(g.dashed.length === 0 && g.tg === 0 && g.legend === 0 && g.accents === 0 && !g.energy,
          `W18Aedit AUD-132 ${tag}: no dashed lines (${JSON.stringify(g.dashed.slice(0, 3))}), no timing layer (${g.tg}) or legend chip (${g.legend}), no accents barcode (${g.accents}), Energy off (${g.energy})`)
        PL.step(g.secSource === 'song-map' && g.sec.length >= 4 && g.sec.every(x => /^[A-Z][a-z]+( \d+)?$/.test(x.label) /* Changed by w25-audio2 item 3 (Audio board 2 addition B: sections are coloured numbered blocks, Verse 1 / Verse 2, one hue per kind) */ && x.title.startsWith(x.label) && (x.text === x.label || (x.text === '' && x.room < 12) || (/^[A-Z][a-z]{2,}( \d*)?…$/.test(x.text) && x.label.startsWith(x.text.slice(0, -1))) || (x.text.length === 2 && x.text === { Intro: 'In', Verse: 'Ve', Chorus: 'Ch', Bridge: 'Br', Outro: 'Ou', Solo: 'So', Instrumental: 'Is' }[x.label.replace(/ \d+$/, '')]))) /* Changed by w18-aedit2 item 2 (no stubs: a narrow part shows its name, >= 3 letters + …, or no text) */ /* Changed by w18-amapc item 2 (AUD-140: else its initial; no text only below 12 px) */ /* Changed by w18-amapd D2 (owner: the two-letter short form, never a lone initial) */ && new Set(g.sec.map(x => x.bg)).size === new Set(g.sec.map(x => x.label.replace(/ \d+$/, ''))).size /* Changed by w25-audio2 item 3 (Audio board 2 addition B: sections are coloured numbered blocks, Verse 1 / Verse 2, one hue per kind): one ground per kind; was one neutral ground */,
          `W18Aedit AUD-133 ${tag}: the band names the song map's parts (${g.secSource}; ${JSON.stringify(g.sec.map(x => x.label))}), one ground per kind (${JSON.stringify([...new Set(g.sec.map(x => x.bg))])})`)
        if (song === 'songB') {
          const band = g.sec.map(x => `${x.label} ${x.title.split(' · ')[1] || ''}`)
          PL.step(JSON.stringify(g.sec.map(x => x.label.replace(/ \d+$/, ''))) === JSON.stringify(IOL_PARTS.map(p => p.split(' ')[0])) /* Changed by w25-audio2 item 3 (Audio board 2 addition B: sections are coloured numbered blocks, Verse 1 / Verse 2, one hue per kind) */ && /^6 sections/.test(g.markersHead),
            `W18Aedit AUD-133 ${tag}: song B band = Intro, Verse, Chorus, Verse, Chorus, Outro (${JSON.stringify(band)}); Markers head ${JSON.stringify(g.markersHead)}`)
          const rows = g.marks.filter(r => /^(Intro|Verse|Chorus|Outro)/.test(r))
          const secs = r => { const m = /(\d):(\d\d(?:\.\d+)?)$/.exec(r) /* Changed by w25-audio2 item 2: the Bar column stands before the time ("Verse 1 4 0:08.640"), so the time is the row's last m:ss.mmm */; return m ? Number(m[1]) * 60 + Number(m[2]) : NaN }
          PL.step(rows.length === 6 && IOL_PARTS.every((p, i) => { const [n, t] = p.split(' '); return rows[i].startsWith(n) && Math.abs(secs(rows[i]) - secs(t)) < 0.05 }),
            `W18Aedit AUD-133 ${tag}: inspector Markers rows read the same parts and times (${JSON.stringify(rows)})`)
        }
        PL.step(g.tickCol.length === 1 && g.tickCol[0] !== g.accent && g.tickW <= 1.01 && g.hatGap >= 2 && g.crash.length === 1 && g.crash[0] >= 3,
          `W18Aedit audit-6 ${tag}: drum ticks monochrome (${JSON.stringify(g.tickCol)}), 1 px (${g.tickW}), Hat ticks >= 2 px apart (${g.hatGap}), Crash visible (${JSON.stringify(g.crash)} px)`)
        PL.step(g.head === (song === 'songA' ? 'song-a.mp3' : "song-b.mp3"), `W18Aedit AUD-136 ${tag}: header = file name only (${JSON.stringify(g.head)})`)
        PL.step(song === 'songA' ? /^G♯ minor\?$/.test(g.key || '') && g.keySure === 'false' : /^E minor\?$/.test(g.key || '') /* Changed by w18-aedit2 item 5 (task: the tempo's "?" convention; was "· unsure") */, `W18Aedit audit-9 ${tag}: Key row under Meter reads ${JSON.stringify(g.key)} (sure ${g.keySure}; confidence 0.50 < 0.6)`)
        PL.step(g.anSelects === 1 && !g.shown && g.anGaps.every(x => x >= 4), `W18Aedit AUD-137 ${tag}: Analysis has one select (${g.anSelects}, Shown ${g.shown}), row gaps ${JSON.stringify(g.anGaps)} (>= 4 px)`)
        PL.step(g.len === (song === 'songA' ? '4:24.384' : '1:56.481'), `W18Aedit AUD-083 ${tag}: transport Length in m:ss.mmm (${JSON.stringify(g.len)})`)
        PL.step(g.b1 && g.b1.inLane && Math.abs(g.b1.x - g.b1.one) <= 1.5, `W18Aedit audit-8 ${tag}: the Bar 1 handle sits in the Bars lane at bar 1 (${JSON.stringify(g.b1)})`)
        // w18-aedit2 item 1: every number exactly at its downbeat (<= 1 px), none before Bar 1, Bar 1 numbered "1".
        PL.step(g.numAt.length >= 2 && g.numAt.every(b => Math.abs(b.dx) <= 1 && b.t >= g.barOneT - 1e-3) && g.numAt[0].n === 1 && Math.abs(g.numAt[0].t - g.barOneT) < 1e-3,
          `W18Aedit2 item-1 ${tag}: bar numbers at their downbeats (max |dx| ${Math.max(...g.numAt.map(b => Math.abs(b.dx)))} px), first ${JSON.stringify(g.numAt[0])}, Bar 1 at ${g.barOneT}`)
        // item 2: no adjacent equal names in band and Markers; a label is the full name, >= 3 letters + "…", or none.
        const mk = g.marks.map(x => x.replace(/\s*\d+:\d\d\.\d{3}$/, ''))
        PL.step(g.secShown.length >= 2 && g.secShown.every((x, i) => i === 0 || x.name !== g.secShown[i - 1].name) && mk.every((x, i) => i === 0 || x !== mk[i - 1]) && g.secShown.every(x => (x.text === '' && x.room < x.need) || x.text === x.name || (/^.{3,}…$/.test(x.text) && x.name.startsWith(x.text.slice(0, -1)) && !x.chip) || (x.chip && x.text === { Intro: 'In', Verse: 'Ve', Chorus: 'Ch', Bridge: 'Br', Outro: 'Ou', Solo: 'So', Instrumental: 'Is' }[x.name.replace(/ \d+$/, '')])) /* Changed by w25-audio2 item 3 (Audio board 2 addition B: sections are coloured numbered blocks, Verse 1 / Verse 2, one hue per kind) */ /* Changed by w18-amapc item 2 (AUD-140: an initial; no text only below 12 px) */ /* Changed by w18-amapd D2: the two-letter chip; no text only below the chip's measured width + 4 px */,
          `W18Aedit2 item-2 ${tag}: parts merged, no stubs (band ${JSON.stringify(g.secShown.map(x => x.text || '·'))}, Markers ${JSON.stringify(mk)})`)
        // item 3: the Markers list holds every counted row, unclipped inside itself (the inspector scrolls).
        PL.step(g.mlRows > 0 && g.mlRows === Number((/^(\d+) section/.exec(g.markersHead) || [])[1]) && g.mlClip === 0,
          `W18Aedit2 item-3 ${tag}: Markers "${g.markersHead}" = ${g.mlRows} rows in the list, clipped inside the list ${g.mlClip} px`)
        // item 4 (song-a whole song): drum lanes as density; no full-ink run > 40 px over an empty column.
        if (song === 'songA') {
          // Changed by w18-amapc item 3 (AUD-141): one filled envelope per lane, its top edge calm (<= 3 px between neighbouring
          // columns in >= 95 %), no ticks; replaces the per-column opacity strip of w18-aedit2 item 4.
          const calm = d => { let ok = 0; for (let i = 1; i < d.ys.length; i++) if (Math.abs(d.ys[i] - d.ys[i - 1]) <= 3) ok++; return d.ys.length > 1 ? ok / (d.ys.length - 1) : 0 }
          PL.step(g.dens.every(d => d.dens && d.ticks === 0 && d.paths === 1 && d.ys.length > 100 && calm(d) >= 0.95 && Math.min(...d.ys) < Math.max(...d.ys)),
            `W18Aedit2 item-4 ${tag}: Kick/Snare/Hat draw one calm hit-density envelope (${JSON.stringify(g.dens.map(d => ({ id: d.id, dens: d.dens, ticks: d.ticks, paths: d.paths, cols: d.ys.length, calm: Math.round(calm(d) * 1000) / 10 })))})`)
        }
        // item 5: blank ruler gutter, Key "?" with tooltip "Key · unsure", light contrast >= 4.5:1.
        PL.step(g.timeHead === '' && g.keyTitle === 'Key · unsure', `W18Aedit2 item-5 ${tag}: ruler head ${JSON.stringify(g.timeHead)}, key title ${JSON.stringify(g.keyTitle)}`)
        if (mode === 'light') PL.step([g.cr.bpm, g.cr.grid, ...g.cr.transport].every(c => c >= 4.5) && g.cr.transport.length >= 3,
          `W18Aedit2 item-5 ${tag}: light contrast BPM ${g.cr.bpm}, Grid ${g.cr.grid}, transport ${JSON.stringify(g.cr.transport)} (>= 4.5:1)`)
        await PL.shot(`w18-aedit-${song}-${W}-${mode}`)
      }
    }
  }
  // Hermes reads the same parts: the published Markers head counts the song map's parts.
  const m = await pub()
  PL.step(m && m.inspector && /^6 sections/.test(m.inspector.markers || '') && m.layers && m.layers.accents === false && m.layers.energy === false,
    `W18Aedit AUD-133 bridge: Hermes reads the Markers head "${m && m.inspector && m.inspector.markers}" and layers ${JSON.stringify(m && m.layers)}`)
  // Missing song engine: ONE row with count and action (AUD-128).
  await boot({ width: 1456, height: 1000 }, 'dark', 'songA', { missingEngine: true })
  const e = await read()
  PL.step(e.need.length === 1 && e.need[0] === 'Song engine' /* Changed by w39-p2-detail2 (decided, rule 8): the lane holds no sentence; '7 lanes' is the row's tooltip */ && e.install === 0 /* Changed by w18-aedit2 item 5 (owner Q1: no control without an action, Install… removed) */ && e.notInstalled === 0 && e.secSource === 'analysis' && e.sec.every((x, i) => x.label === `Part ${i + 1}`),
    `W18Aedit AUD-128 song-a 1456 dark: one row ${JSON.stringify(e.need)} instead of ${e.notInstalled} "Not installed" rows; without a map the band reads ${JSON.stringify(e.sec.map(x => x.label))}`)
  await PL.shot('w18-aedit-song-a-noengine-1456-dark')
  await paint('dark')
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
