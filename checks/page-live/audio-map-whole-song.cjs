// Film Suite page-live section W18Amapd (run alone with --only W18Amapd): lane w18-amapd, the Audio Edit picture at whole
// song on the real song-a.mp3 / song B song maps (audio-map-songs.json: their stored kick/snare/hat events,
// parts and clock, copied from the artist's pre-update maps; times only, no audio, no lyric).
// D1 (AUD-141): drum envelopes are a secondary lane: fill --fw-t3 at 35 %, dimmer than the waveform, 80 % of the lane
//   with >= 2 px headroom, baseline at the lane bottom, no outline, normalised per lane by the 95th percentile.
// D2 (AUD-140): a part below "Xxx…" shows its two-letter short form in a label chip, never a lone initial.
// D3 (AUD-135/139): at whole song every region >= 28 px shows its first content word; the head names the line count.
// Every boot leaves the previous page first (about:blank) and seeds its own storage (D5). Every wait waits for a signal.
'use strict'
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const SONGS = JSON.parse(JSON.stringify(require('./audio-map-songs.json')))
  const FILES = { songA: 'C:/music/song-a.mp3', songB: "C:/music/song-b.mp3" }
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const FAKE = () => {
    const { songs, extra } = window.__w18Amapd
    const base = window.fakeRest
    const pick = p => (/song-a/i.test(String(p || '')) ? songs.songA : /song-b/i.test(String(p || '')) ? songs.songB : null)
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze' && pick(b.path)) { const s = pick(b.path)
        return { proxy_path: null, source_sha256: (s === songs.songA ? 'a' : 'b').repeat(64), decoded_audio: { duration_seconds: s.duration }, beats: s.beats, downbeats: s.downbeats,
          sections: s.sections.map(x => ({ time: x.start, label: x.label })), accents: [], tempo_global: { bpm: 120, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } } }
      if (url === '/music/peaks' && pick(b.path)) { const s = pick(b.path); return { peaks: Array.from({ length: Math.ceil(s.duration * 20) }, (_, i) => { const a = 0.35 + 0.45 * Math.abs(Math.sin(i / 37)); return [-a, a] }), buckets_per_sec: 20 } }
      if (url.startsWith('/music/song-map?') && pick(decodeURIComponent(url))) {
        const s = pick(decodeURIComponent(url))
        const ready = (id, name, kind, data, more = {}) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data, ...more })
        const ev = a => a.map(([t, value]) => ({ t, bar: 1, value }))
        const tracks = [ready('sections', 'Sections', 'spans', s.sections.map(x => ({ ...x, bar: 1, value: null }))), ready('kick', 'Kick', 'events', ev(s.kick)), ready('snare', 'Snare', 'events', ev(s.snare)), ready('hat', 'Hat', 'events', ev(s.hat)),
          ...(extra === 'words' && s.lines ? [ready('words', 'Words', 'events', s.words, { engine: { id: 'faster-whisper-large-v3', version: '1.2.1' }, source: 'transcribed', lines: s.lines })] : [])]
        return { ok: true, schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), duration: s.duration, clock: { beats: s.beats, downbeats: s.downbeats }, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
      }
      return base(url, opts)
    }
  }
  const boot = async (w, h, mode, song, extra = null, songs = SONGS) => {
    PL.frame = null
    await page.goto('about:blank')
    await page.setViewportSize({ width: w, height: h })
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
    await PL.install('full', { before: [new Function(`window.__w18Amapd = ${JSON.stringify({ songs, extra })}`), FAKE] })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1830 }), { project_id: 'prj_' + '3'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(f => { window.hermesDesktop.selectPaths = async () => [f] }, FILES[song])
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && (document.querySelector(s + '[data-testid="mpro-sections"]') || {}).dataset?.source === 'song-map' && document.querySelector(s + '.smap-row[data-id="hat"]') }, SH, { timeout: 15000 })
    await paint(mode)
    await settled()
  }
  // Pixels: the ground = the most frequent colour of the ground strip, the ink = the most frequent colour of the ink strip
  // that differs from the ground by >= 4 in a channel; WCAG contrast of ink on ground (how loud the fill reads).
  const inkOn = async (groundClip, inkClip) => {
    const grab = async c => (await page.screenshot({ clip: c })).toString('base64')
    const [g64, i64] = [await grab(groundClip), await grab(inkClip)]
    return page.evaluate(async ([g64, i64]) => {
      const counts = async b64 => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x2 = c.getContext('2d'); x2.drawImage(img, 0, 0); const d = x2.getImageData(0, 0, c.width, c.height).data, cnt = {}; for (let i = 0; i < d.length; i += 4) { const k = d[i] + ',' + d[i + 1] + ',' + d[i + 2]; cnt[k] = (cnt[k] || 0) + 1 } return Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k]) => k.split(',').map(Number)) }
      const ground = (await counts(g64))[0], inks = await counts(i64), ink = inks.find(p => Math.max(...p.map((v, i) => Math.abs(v - ground[i]))) >= 4) || ground
      const lum = p => { const [r, g, b] = p.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const [hi, lo] = [lum(ink), lum(ground)].sort((a, b) => b - a)
      return { ground, ink, inkLum: Math.round(lum(ink) * 1000) / 1000, groundLum: Math.round(lum(ground) * 1000) / 1000, contrast: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100 }
    }, [g64, i64])
  }
  const drums = () => page.evaluate(s => ['kick', 'snare', 'hat'].map(id => {
    const r = document.querySelector(s + '.smap-row[data-id="' + id + '"]'); if (r) r.scrollIntoView({ block: 'nearest' })
    const lane = r && r.querySelector('[data-testid="smap-lane"]'), d = r && r.querySelector('[data-testid="smap-dens"]'), svg = d && d.querySelector('svg'), p = svg && svg.querySelector('path')
    const lb = lane ? lane.getBoundingClientRect() : null, sb = svg ? svg.getBoundingClientRect() : null
    const ys = d ? String(d.dataset.ys || '').split(',').filter(Boolean).map(Number) : []
    const cs = p ? getComputedStyle(p) : null
    return { id, lane: lb ? { x: lb.left, y: lb.top, w: lb.width, h: lb.height } : null, svg: sb ? { top: sb.top, bottom: sb.bottom, h: sb.height } : null, ys, eh: svg ? Number(svg.getAttribute('height')) : null,
      fill: cs ? cs.fill : null, fillOpacity: cs ? Number(cs.fillOpacity) : null, stroke: cs ? cs.stroke : null, strokeWidth: cs ? cs.strokeWidth : null,
      t3: getComputedStyle(r).getPropertyValue('--fw-t3').trim(), t3rgb: (() => { const e = document.createElement('i'); e.style.color = 'var(--fw-t3)'; r.appendChild(e); const v = getComputedStyle(e).color; e.remove(); return v })() }
  }), SH)

  // D1 (AUD-141; Logic's / Ableton's overview: a secondary lane under the waveform, never louder than it).
  for (const [w, h, mode] of [[1456, 1000, 'dark'], [1600, 1000, 'light'], [1600, 1000, 'dark'], [1456, 1000, 'light']]) {
    for (const song of ['songA', 'songB']) {
      const tag = `${song} ${w} ${mode}`
      await boot(w, h, mode, song)
      const g = await drums()
      // Geometry: 80 % of the lane (rounded), >= 2 px headroom, baseline on the lane bottom, no outline, fill --fw-t3 at 35 %.
      const geo = g.map(d => ({ id: d.id, laneH: d.lane && d.lane.h, eh: d.eh, want: d.lane ? Math.round(d.lane.h * 0.8) : null, head: d.lane && d.svg ? Math.round((d.svg.top - d.lane.y) * 10) / 10 : null, base: d.lane && d.svg ? Math.round((d.lane.y + d.lane.h - d.svg.bottom) * 10) / 10 : null, fo: d.fillOpacity, stroke: d.stroke, fill: d.fill, t3: d.t3rgb }))
      PL.step(geo.every(x => x.eh !== null && Math.abs(x.eh - x.want) <= 1 && x.head >= 2 && Math.abs(x.base) <= 0.5 && Math.abs(x.fo - 0.35) <= 0.005 && (x.stroke === 'none' || x.stroke === '') && x.fill === x.t3),
        `W18Amapd D1 ${tag}: each drum envelope is 80 % of its lane (>= 2 px headroom), baseline on the lane bottom, fill --fw-t3 at 35 %, no outline (${JSON.stringify(geo)})`)
      // 95th percentile, not the maximum: the columns at full height are the top ~5 % (2..10 %), so one burst flattens nothing.
      const full = g.map(d => { const top = Math.min(...d.ys); const at = d.ys.filter(y => y <= top + 0.05).length; const lit = d.ys.filter(y => y < d.eh - 0.05).length; return { id: d.id, pct: lit ? Math.round(at / lit * 1000) / 10 : 0, top } })
      PL.step(full.every(x => x.pct >= 2 && x.pct <= 10 && x.top <= 0.05), `W18Amapd D1 ${tag}: normalised by the 95th percentile: 2..10 % of the drawn columns reach full height (${JSON.stringify(full)})`)
      // Kick, Snare and Hat differ where the data differs: no pair equal within 2 px over >= 30 % of the columns.
      const pairs = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => { const A = g[a].ys, B = g[b].ys, n = Math.min(A.length, B.length); let diff = 0; for (let i = 0; i < n; i++) if (Math.abs(A[i] - B[i]) > 2) diff++; return { pair: g[a].id + '/' + g[b].id, differ: Math.round(diff / Math.max(1, n) * 1000) / 10 } })
      PL.step(pairs.every(x => x.differ >= 30), `W18Amapd D1 ${tag}: Kick, Snare and Hat differ by > 2 px in >= 30 % of the columns (${JSON.stringify(pairs)})`)
      // Dimmer than the waveform, measured in pixels: the drum fill's contrast on its lane ground below the waveform fill's on its ground.
      const hat = g[2], L = hat.lane
      // Drum: ground = the lane's 2 px headroom strip, ink = the bottom pixel row (inside the filled area).
      const dr = await inkOn({ x: Math.ceil(L.x) + 2, y: Math.ceil(L.y), width: Math.floor(L.w) - 4, height: 2 }, { x: Math.ceil(L.x) + 2, y: Math.floor(L.y + L.h) - 2, width: Math.floor(L.w) - 4, height: 1 })
      // Waveform: ground = the canvas's top strip (above the envelope's 80 %), ink = the rows around the centre line.
      const wb = await page.evaluate(s => { const c = document.querySelector(s + '.mpro-wave .mpro-canvas'); c.scrollIntoView({ block: 'nearest' }); const b = c.getBoundingClientRect(); return { x: Math.ceil(b.left) + 2, y: Math.ceil(b.top), w: Math.floor(b.width) - 4, h: b.height } }, SH)
      const wv = await inkOn({ x: wb.x, y: wb.y + 1, width: wb.w, height: 3 }, { x: wb.x, y: Math.round(wb.y + wb.h / 2) - 4, width: wb.w, height: 3 })
      PL.step(dr.contrast < wv.contrast, `W18Amapd D1 ${tag}: the drum fill is dimmer than the waveform fill (contrast on ground ${dr.contrast} < ${wv.contrast}; luminance drum ${dr.inkLum} ink ${dr.ink} on ${dr.ground}, wave ${wv.inkLum} ink ${wv.ink} on ${wv.ground})`)
      if (song === 'songA' && w === 1456) await PL.shot(`w18amapd-d1-drums-${song}-${w}-${mode}`)
    }
  }


  // D2 (AUD-140; owner decision; Logic's Arrangement track keeps a name on every region): whole song on song-a and It's Only
  // Love (+ irregular 3.1 s parts and a 1.1 s solo, brief 5a) at 1456 / 1600 / 2560: every part shows its full name, >= 3
  // letters + "…", or below that its two-letter short form in a label chip (--fw-hover fill, 2 px radius, 1 px sides); no
  // text only when the box is narrower than the chip + 4 px; every title is "<Name> · m:ss.mmm".
  const SHORT = { intro: 'In', verse: 'Ve', chorus: 'Ch', bridge: 'Br', outro: 'Ou', 'pre-chorus': 'Pr', solo: 'So', instrumental: 'Is', silence: 'Si' }
  const SONGS2 = JSON.parse(JSON.stringify(SONGS))
  SONGS2.short = { ...SONGS2.songB, sections: [{ start: 0, end: 3.1, label: 'intro' }, { start: 3.1, end: 6.2, label: 'instrumental' }, { start: 6.2, end: 9.3, label: 'pre-chorus' }, { start: 9.3, end: 10.4, label: 'solo' }, ...SONGS2.songB.sections.map((x, i) => (i === 0 ? { ...x, start: 10.4, label: 'verse' } : x))] }
  FILES.short = "C:/music/song-b short-intro.mp3"
  for (const [w, h, mode, song] of [[1456, 1000, 'dark', 'songA'], [1456, 1000, 'light', 'songB'], [1600, 1000, 'dark', 'songB'], [1600, 1000, 'light', 'songA'], [2560, 1392, 'dark', 'songA'], [1456, 1000, 'dark', 'short'], [1600, 1000, 'light', 'short']]) {
    const tag = `${song} ${w} ${mode}`
    await boot(w, h, mode, song === 'short' ? 'songB' : song, null, song === 'short' ? { ...SONGS2, songB: SONGS2.short } : SONGS2)
    const g = await page.evaluate(s => {
      const hover = (() => { const e = document.createElement('i'); e.style.background = 'var(--fw-hover)'; const host = document.querySelector(s + '[data-testid="mpro-sections"]'); host.appendChild(e); const v = getComputedStyle(e).backgroundColor; e.remove(); return v })()
      const cv = document.createElement('canvas').getContext('2d')
      return { hover, parts: [...document.querySelectorAll(s + '[data-testid="mpro-section"]')].filter(e => e.getClientRects().length).map(e => {
        const b = e.getBoundingClientRect(), sp = e.firstElementChild, sb = sp ? sp.getBoundingClientRect() : null, cs = sp ? getComputedStyle(sp) : null
        cv.font = `${getComputedStyle(e).fontSize} ${getComputedStyle(e).fontFamily}`
        return { name: e.dataset.label, text: e.textContent, title: e.getAttribute('title'), box: Math.round(b.width * 10) / 10, chip: !!(sp && sp.dataset.testid === 'mpro-sec-chip'),
          bg: cs ? cs.backgroundColor : null, radius: cs ? cs.borderTopLeftRadius : null, padL: cs ? cs.paddingLeft : null, padR: cs ? cs.paddingRight : null, chipW: sb ? Math.round(sb.width * 10) / 10 : 0,
          inside: !sb || sb.width === 0 || (sb.left >= b.left - 0.5 && sb.right <= b.right + 0.5), clipped: sp ? sp.scrollWidth > sp.clientWidth + 0.5 : false,
          need3: cv.measureText(e.dataset.label.slice(0, 3) + '…').width + 12, needChip: cv.measureText(e.dataset.label.slice(0, 2)).width + 2 + 4 }
      }) }
    }, SH)
    const bad = g.parts.filter(x => {
      const short = SHORT[x.name.toLowerCase()] || (x.name.charAt(0).toUpperCase() + x.name.slice(1, 2).toLowerCase())
      const titleOk = new RegExp('^' + x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' · \\d+:\\d{2}\\.\\d{3}$').test(x.title || '')
      const full = x.text === x.name || /^.{3,}…$/.test(x.text)
      const chipOk = x.chip && x.text === short && x.bg === g.hover && x.radius === '2px' && x.padL === '1px' && x.padR === '1px' && x.inside
      const none = x.text === '' && x.box < x.needChip
      if (!titleOk || !x.inside || x.clipped) return true
      if (x.box >= x.need3) return !full || x.chip   // room for "Xxx…": the name, never the chip
      return !(chipOk || none) || x.text.length === 1
    })
    const chips = g.parts.filter(x => x.chip).map(x => `${x.text}@${x.box}`)
    PL.step(g.parts.length >= 4 && bad.length === 0 && (song !== 'short' || (g.parts.slice(0, 2).every(x => x.chip) && (w === 1456 || g.parts[2].chip) && g.parts[3].text === '')),
      `W18Amapd D2 ${tag}: every part shows its name, "Xxx…" or its two-letter chip (chips ${JSON.stringify(chips)}; parts ${JSON.stringify(g.parts.map(x => `${x.text || '·'}@${x.box}`))}; bad ${JSON.stringify(bad)})`)
    if (song === 'short' && w === 1456) await PL.shot(`w18amapd-d2-parts-${song}-${w}-${mode}`)
  }


  // D3 (AUD-135/139; owner decision; Logic names every region, Descript shows the transcript at its time): whole song on
  // the real line times of song-a (83 lines) and song B (20 lines; invented words, no lyric): every region of
  // >= 28 px shows text that holds its line's first content word (12 px, --fw-t1, cut with "…" only where it must be);
  // a region under 28 px stays text-less; the Words head reads "Words · N lines", unclipped. Zoomed (<= 20 s) unchanged:
  // no "content" labels, single words where they fit (W18Amap holds the zoomed rules).
  const FNW = new Set(('a an the and but or nor so yet to of in on at by for from with as if than that this these those i me my mine we us our you your he him his she her it its they them their is am are was were be been being do does did have has had will would shall should can could may might must not no oh ah yes just very when why what how who where').split(' '))
  const firstContent = line => { const ws = String(line).split(/\s+/).filter(Boolean); const k = ws.findIndex(w => !FNW.has(w.toLowerCase().replace(/[^a-z0-9']/g, ''))); return (ws[k < 0 ? 0 : k] || '').replace(/[,.;:!?]+$/, '') }
  for (const [w, h, mode, song] of [[1456, 1000, 'dark', 'songA'], [1600, 1000, 'light', 'songA'], [1456, 1000, 'light', 'songB'], [1600, 1000, 'dark', 'songB'], [2560, 1392, 'dark', 'songA']]) {
    const tag = `${song} ${w} ${mode}`
    await boot(w, h, mode, song, 'words')
    await page.waitForSelector(SH + '.smap-row[data-id="words"] [data-testid="words-region"]', { timeout: 8000 })
    const read = () => page.evaluate(s => {
      const row = document.querySelector(s + '.smap-row[data-id="words"]'); row.scrollIntoView({ block: 'nearest' })
      const t1 = (() => { const e = document.createElement('i'); e.style.color = 'var(--fw-t1)'; row.appendChild(e); const v = getComputedStyle(e).color; e.remove(); return v })()
      const name = row.querySelector('[data-testid="smap-name"]'), cnt = row.querySelector('[data-testid="trk-count"]'), hd = row.querySelector('[data-testid="trk-head"]')
      const tl = document.querySelector(s + '[data-testid="mpro-tl"]')
      return { t1, head: name ? (name.textContent + (cnt && cnt.getClientRects().length ? ' ' + cnt.textContent : '')).replace(/\s+/g, ' ') : null,
        headClipped: !name || name.scrollWidth > name.clientWidth + 0.5 || (cnt && (cnt.getBoundingClientRect().right > hd.getBoundingClientRect().right - 2 || cnt.scrollWidth > cnt.clientWidth + 0.5)), span: tl ? Number(tl.dataset.viewEnd) - Number(tl.dataset.viewStart) : null,
        regions: [...row.querySelectorAll('[data-testid="words-region"]')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(), x = e.querySelector('[data-testid="words-line"]'), cs = x ? getComputedStyle(x) : null
          return { w: Math.round(b.width * 10) / 10, line: (e.getAttribute('title') || '').replace(/ · \d+:\d+\.\d+$/, ''), text: x ? x.textContent : '', kind: x ? x.dataset.kind : null, size: cs ? cs.fontSize : null, color: cs ? cs.color : null, clipped: x ? x.scrollWidth > x.clientWidth + 0.5 : false } }) }
    }, SH)
    const f = await read()
    const fx = SONGS[song]
    // Changed by w25-audio2 item 1 (Audio board 2, approved: lyric words are whole, a word is never cut): the first
    // content word stands whole (no "Wat…"); only a region whose whole word does not fit (measured, 12 px, +10 %, 4 px insets)
    // stays text-less, as the quiet mark.
    const fcw = await page.evaluate(([s, words]) => { const x = document.querySelector(s + '[data-testid="words-line"]') || document.body; const c = document.createElement('canvas').getContext('2d'); c.font = `12px ${getComputedStyle(x).fontFamily}`; return words.map(w => c.measureText(w).width) }, [SH, f.regions.map(g => firstContent(g.line))])
    const bad = f.regions.filter((g, i) => {
      if (g.w < 28) return g.text !== ''
      const fc = firstContent(g.line)
      if (!g.text) return fcw[i] * 1.1 <= g.w - 8
      const holds = g.text.split(/\s+/).map(x => x.replace(/…$/, '').replace(/[,.;:!?]+$/, '')).includes(fc)
      return !holds || g.size !== '12px' || g.color !== f.t1 || g.clipped
    })
    const big = f.regions.filter(g => g.w >= 28).length
    PL.step((big >= 3 || (song === 'songA' && f.regions.length === fx.lines.length)) && bad.length === 0, `W18Amapd D3 ${tag}: whole song: every region >= 28 px shows its first content word (12 px --fw-t1), smaller ones none (${big} of ${f.regions.length} >= 28 px, widest ${Math.max(...f.regions.map(g => g.w))} px; bad ${JSON.stringify(bad.slice(0, 6))})`)
    PL.step(f.head === `Words · ${fx.lines.length} lines` && !f.headClipped, `W18Amapd D3 ${tag}: the Words head reads "${f.head}" (want "Words · ${fx.lines.length} lines", clipped ${f.headClipped})`)
    if (w === 1456) await PL.shot(`w18amapd-d3-words-${song}-${w}-${mode}`)
    if (w === 1600) {
      // Zoomed to <= 20 s: unchanged behaviour (no first-word labels; the head names the track only).
      for (let i = 0; i < 12; i++) { const v = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return Number(t.dataset.viewEnd) - Number(t.dataset.viewStart) }, SH); if (v <= 20 || (await page.getAttribute(SH + '[data-testid="mpro-zoom-in"]', 'aria-disabled')) === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */) break; await page.click(SH + '[data-testid="mpro-zoom-in"]'); await settled() }
      const z = await read()
      PL.step(z.span <= 20 && z.regions.every(g => g.kind !== 'content') && z.head === 'Words', `W18Amapd D3 ${tag}: zoomed to ${z.span && z.span.toFixed(1)} s no first-word labels (${z.regions.filter(g => g.kind === 'content').length}) and the head is "${z.head}"`)
      await PL.shot(`w18amapd-d3-words-zoom-${song}-${w}-${mode}`)
    }
  }

  PL.frame = null
  await page.goto('about:blank')
  await page.setViewportSize({ width: 1600, height: 1000 })
}
