'use strict'
// Film Suite page-live section W18Amap (run alone with --only W18Amap): lane w18-amap item 2 (AUD-135) and item 4 (AUD-063).
// The Words lane (src/music/map/words-lane.js) on a song map whose words track came from the recognizer (source
// "transcribed", lines + words; the fixture text is invented). Board 2a: monochrome, no bar grid through the words;
// Premiere text-based editing / Descript: text at its time, a press seeks. At 1600 and 496, light and dark: the text is
// visible, labels are clipped to their span and never overlap, no full-height grid column crosses the lane (pixel probe
// on a screenshot of the lane), a press on a line moves the playhead to its start; zoomed in, single words show. A
// width sweep 496..1920 (40 px) and 840 keeps labels inside the lane without overlap. The Lanes menu names Melody and
// Words (AUD-063). Every wait waits for a signal (DOM state, the end of animations), never for time.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const SONG = () => {
    const base = window.fakeRest
    const dur = 30, spb = 2
    const downbeats = Array.from({ length: 15 }, (_, i) => i * spb)
    const beats = downbeats.flatMap(t => [t, t + 0.5, t + 1, t + 1.5])
    // Invented lines (no lyric of a real song in the repo), word onsets every 0.45 s inside each line.
    const text = ['Harbour lights are calling me home', 'over the water slow and low', 'every wave a word I never said', 'hold the line',
      'Harbour lights are calling me home', 'over the water slow and low', 'night is long and the rope is cold', 'hold the line', 'hold the line']
    const starts = [2.1, 5.25, 8.4, 11.5, 13.1, 16.2, 19.3, 23.9, 26.6]
    const words = [], lines = []
    // Word onsets every 0.42 s inside each line (a line runs into the next one where it is long: the clip case).
    text.forEach((ln, i) => {
      const ws = ln.split(' ')
      const step = Math.min(0.42, ((starts[i + 1] || dur) - starts[i] - 0.3) / ws.length)
      ws.forEach((w, k) => words.push({ t: +(starts[i] + step * k).toFixed(2), end: +(starts[i] + step * k + step * 0.85).toFixed(2), bar: 1, word: w, value: 0.9 }))
      lines.push({ t: starts[i], end: +(starts[i] + step * (ws.length - 1) + step * 0.85).toFixed(2), bar: 1, text: ln })
    })
    window.__w18Words = { lines, words }
    const row = (id, name, kind, data, extra = {}) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data, ...extra })
    const tracks = [
      row('loudness_mix', 'Level', 'curve', { hop_s: 1, unit: 'dBFS', values: Array.from({ length: dur }, (_, i) => -30 + 12 * Math.sin(i / 7)) }),
      row('kick', 'Kick', 'events', Array.from({ length: 15 }, (_, i) => ({ t: i * 2, bar: i + 1, value: 0.8 }))),
      row('melody', 'Melody', 'curve', { hop_s: 0.5, unit: 'Hz', f0_hz: Array.from({ length: dur * 2 }, (_, i) => (i % 9 < 6 ? 220 + 40 * Math.sin(i / 5) : 0)), notes: [], peaks: [] }),
      row('words', 'Words', 'events', words, { engine: { id: 'faster-whisper-large-v3', version: '1.2.1' }, source: 'transcribed', lines })
    ]
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze' && /harbour-words/.test(String(b.path || ''))) return { proxy_path: 'C:/proxy/long-song-words.wav', source_sha256: 'f'.repeat(64), decoded_audio: { duration_seconds: dur },
        beats, downbeats, sections: [{ time: 0, label: 'Intro' }, { time: 2, label: 'Verse' }, { time: 13.1, label: 'Chorus' }, { time: 26, label: 'Outro' }], accents: [],
        tempo_global: { bpm: 120, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /harbour-words/.test(String(b.path || ''))) return { peaks: Array.from({ length: dur * 20 }, (_, i) => { const a = 0.3 + 0.4 * Math.abs(Math.sin(i / 17)); return [-a, a] }), buckets_per_sec: 20 }
      if (url.startsWith('/music/song-map?')) return { ok: true, schema: 'studio.song-map/1', track_sha256: 'f'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'f'.repeat(64), duration: dur, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
      return base(url, opts)
    }
  }
  const boot = async (vp, mode) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    // The narrow default (map lanes hidden below 900 px) already applied; every lane shows.
    // w18-amapd (D5): leave the previous page first. Its Shoot context save is a 400 ms debounce (use-shoot-persistence.js)
    // that, on a loaded machine (full gate, jobs=4), fired AFTER the clear below and wrote `console.musicTrack` back into
    // window.__storage; PL.install seeds the new page from that live storage, the track was restored and the empty state's
    // fmu-choose never drew (30 s timeout at the first boot). On about:blank no timer of the old page can write, and
    // PL.install seeds from PL.savedStorage alone.
    await page.goto('about:blank')
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
    await PL.install('full', { before: SONG })
    // w18-amapd (D5): the new page starts from the seeded storage only (no track restored from the previous boot).
    const restored = await page.evaluate(() => ((window.__storage || {}).console || {}).musicTrack || '')
    PL.step(restored === '', `W18Amap amapd ${vp.width} ${mode}: the boot starts without a track of the previous boot (musicTrack "${restored}")`)
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1818 }), { project_id: 'prj_' + '8'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/harbour-words.mp3'] })
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); const m = document.querySelector(s + '[data-testid="smap"]'); return e && e.dataset.analysis === 'done' && m && m.dataset.state === 'done' && document.querySelector(s + '.smap-row[data-id="words"]') }, SH, { timeout: 15000 })
    await paint(mode)
    await settled()
  }
  // The Words row into view (the lane list scrolls when the lanes exceed the room).
  const reveal = () => page.evaluate(s => { const r = document.querySelector(s + '.smap-row[data-id="words"]'); if (r) r.scrollIntoView({ block: 'nearest' }) }, SH)
  const readLane = () => page.evaluate(s => {
    // The renderer's function words (words-lane.js WORDS_FUNCTION), copied: a label must reach the first word not in it.
    const FNW = ["a", "an", "the", "and", "but", "or", "nor", "so", "yet", "to", "of", "in", "on", "at", "by", "for", "from", "with", "as", "if", "than", "that", "this", "these", "those", "i", "me", "my", "mine", "we", "us", "our", "you", "your", "he", "him", "his", "she", "her", "it", "its", "they", "them", "their", "is", "am", "are", "was", "were", "be", "been", "being", "do", "does", "did", "have", "has", "had", "will", "would", "shall", "should", "can", "could", "may", "might", "must", "not", "no", "oh", "ah", "yes", "just", "very", "when", "why", "what", "how", "who", "where", "i'm", "i'll", "i've", "i'd", "it's", "that's", "you're", "we're", "they're", "don't", "can't", "won't", "isn't"]
    const row = document.querySelector(s + '.smap-row[data-id="words"]')
    const lane = row && row.querySelector('[data-testid="smap-lane"]')
    const wl = row && row.querySelector('[data-testid="words-lane"]')
    if (!lane) return { lane: false }
    const lb = lane.getBoundingClientRect()
    const R = n => Math.round(n * 10) / 10
    const labels = [...row.querySelectorAll('[data-testid="words-line"],[data-testid="words-word"]')].filter(e => e.getClientRects().length).map(e => {
      const b = e.getBoundingClientRect(), cs = getComputedStyle(e)
      return { kind: e.dataset.testid, label: e.dataset.kind || null /* w18-amapd D3: 'content' = the first content word at whole song */, text: e.textContent, t: Number(e.dataset.wt), title: e.closest('[data-testid="words-region"]')?.getAttribute('title') || null, l: b.left, r: b.right, top: b.top, bottom: b.bottom, w: b.width,
        sw: e.scrollWidth, cw: e.clientWidth, color: cs.color, size: cs.fontSize, overflow: cs.overflow }
    }).sort((a, b) => a.l - b.l)
    const overlap = labels.slice(1).filter((x, i) => x.l < labels[i].r - 0.5).map(x => x.text)
    const outside = labels.filter(x => x.l < lb.left - 0.5 || x.r > lb.right + 0.5 || x.top < lb.top - 0.5 || x.bottom > lb.bottom + 0.5).map(x => `${x.text}@${R(x.l)}-${R(x.r)}/${R(lb.left)}-${R(lb.right)} y${R(x.top)}-${R(x.bottom)}/${R(lb.top)}-${R(lb.bottom)}`)
    const grid = [...row.querySelectorAll('.mpro-barline,.smap-tick')].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none').length  // .wl-tick (onsets, 4 px) is not grid
    const ph = document.querySelector(s + '[data-testid="mpro-playhead"]')
    // w18-amapb: one region per lyric line; its text contrast (WCAG 2.1) is read from the computed colours.
    const rgb = v => { const m = String(v).match(/[\d.]+/g) || []; const k = /^color\(srgb/.test(v) ? 255 : 1; return m.slice(0, 3).map(n => Number(n) * k) }
    const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return Math.round((x + 0.05) / (y + 0.05) * 100) / 100 }
    const regions = [...row.querySelectorAll('[data-testid="words-region"]')].filter(e => e.getClientRects().length).map(e => {
      const b = e.getBoundingClientRect(), tx = e.querySelector('[data-testid="words-line"],[data-testid="words-word"]'), bg = getComputedStyle(e).backgroundColor
      return { t: Number(e.dataset.t), end: Number(e.dataset.end), level: e.dataset.level, title: e.getAttribute('title'), l: b.left, r: b.right, top: b.top, bottom: b.bottom,
        text: [...e.querySelectorAll('[data-testid="words-line"],[data-testid="words-word"]')].map(x => x.textContent).join(' '), ticks: e.querySelectorAll('.wl-tick').length,
        need: (() => { const full = (e.getAttribute('title') || '').replace(/ · \d+:\d+\.\d+$/, ''); const ws = full.split(/\s+/).filter(Boolean); const cv = document.createElement('canvas').getContext('2d'); cv.font = `12px ${getComputedStyle(document.body).fontFamily}`; const m = x => cv.measureText(x).width * 1.1; const FN = new Set(FNW); const bare = w => w.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, ''); const k = ws.findIndex(w => bare(w) && !FN.has(bare(w))); const n = k < 0 ? ws.length : k + 1; return Math.min(m(full), n < ws.length ? m(ws.slice(0, n).join(' ').replace(/[,.;:!?]+$/, '') + '…') : Infinity) + 8 })(),
        needWord: (() => { const full = (e.getAttribute('title') || '').replace(/ · \d+:\d+\.\d+$/, ''); const ws = full.split(/\s+/).filter(Boolean); const cv = document.createElement('canvas').getContext('2d'); cv.font = `12px ${getComputedStyle(document.body).fontFamily}`; const FN = new Set(FNW); const bare = w => w.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, ''); const k = ws.findIndex(w => bare(w) && !FN.has(bare(w))); const w = String(ws[k < 0 ? 0 : k] || '').replace(/[,.;:!?]+$/, ''); return Math.min(cv.measureText(full).width, cv.measureText(w).width) * 1.1 + 8 })(), // w25-audio2 item 1: the whole first content word
        bg, alpha: (String(bg).match(/[\d.]+/g) || [])[3], contrast: tx ? ratio(getComputedStyle(tx).color, bg) : null, size: tx ? getComputedStyle(tx).fontSize : null }
    }).sort((a, b) => a.l - b.l)
    const head = row.querySelector('[data-testid="trk-head"]')
    return { lane: true, regions, headTitle: head ? head.getAttribute('title') : null, ticksAll: row.querySelectorAll('.wl-tick').length, wl: Boolean(wl), source: wl ? wl.dataset.source : null, lb: { l: lb.left, t: lb.top, w: lb.width, h: lb.height }, labels, overlap, outside, grid,
      ph: ph ? Number(ph.dataset.time) : null, phX: ph ? ph.getBoundingClientRect().left : null, R: R(lb.width),
      pageScroll: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth }
  }, SH)
  // Pixel probe: a screenshot of the Words lane, decoded in the page; a grid line is a column whose pixels all differ
  // from the lane ground over the full lane height (text and the 4 px onset ticks never span it). The playhead's column
  // and the lane's own edge columns are skipped.
  const probe = async f => {
    const clip = { x: Math.ceil(f.lb.l) + 1, y: Math.ceil(f.lb.t) + 1, width: Math.floor(f.lb.w) - 3, height: Math.floor(f.lb.h) - 2 }
    const buf = await page.screenshot({ clip })
    return page.evaluate(async ([b64, skip]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
      const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const px = (x, y) => { const i = (y * c.width + x) * 4; return [d[i], d[i + 1], d[i + 2]] }
      // The ground: the most frequent colour of the first row (above the text's cap height).
      // w18-amapb: the lane holds regions, so the ground is the three most frequent colours of the lane (lane ground,
      // region fill, region edge); a grid line covers one column only and is never among them.
      const count = {}
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const k = px(x, y).join(','); count[k] = (count[k] || 0) + 1 }
      const grounds = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0].split(',').map(Number))
      const diff1 = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
      const ground = null
      const diff = (a) => Math.min(...grounds.map(g => diff1(a, g)))
      const cols = []
      for (let x = 0; x < c.width; x++) {
        if (skip.some(s => Math.abs(x - s) <= 2)) continue
        let all = true
        for (let y = 0; y < c.height; y++) if (diff(px(x, y)) < 8) { all = false; break }
        if (all) cols.push(x)
      }
      // Ink: pixels of the text tier inside the lane (the text is drawn).
      let ink = 0
      for (let y = 0; y < c.height - 5; y++) for (let x = 0; x < c.width; x++) if (diff(px(x, y)) >= 40) ink++
      return { cols: cols.length, first: cols.slice(0, 6), ink, w: c.width, h: c.height }
    }, [buf.toString('base64'), [...(f.phX === null ? [] : [Math.round(f.phX - clip.x)]), ...(f.regions || []).flatMap(g => [Math.round(g.l - clip.x), Math.round(g.r - clip.x) - 1])]])
  }
  // w18-amapd D3: the renderer's function words (as readLane's FNW) for the first-content-word check.
  const W18AMAPD_FNW = new Set((["a", "an", "the", "and", "but", "or", "nor", "so", "yet", "to", "of", "in", "on", "at", "by", "for", "from", "with", "as", "if", "than", "that", "this", "these", "those", "i", "me", "my", "mine", "we", "us", "our", "you", "your", "he", "him", "his", "she", "her", "it", "its", "they", "them", "their", "is", "am", "are", "was", "were", "be", "been", "being", "do", "does", "did", "have", "has", "had", "will", "would", "shall", "should", "can", "could", "may", "might", "must", "not", "no", "oh", "ah", "yes", "just", "very", "when", "why", "what", "how", "who", "where", "i'm", "i'll", "i've", "i'd", "it's", "that's", "you're", "we're", "they're", "don't", "can't", "won't", "isn't"]))
  // Zoom in n steps or to the deepest zoom (the button disables there).
  const zoomIn = async n => { for (let i = 0; i < n; i++) { if ((await page.getAttribute(SH + '[data-testid="mpro-zoom-in"]', 'aria-disabled')) === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */) break; await page.click(SH + '[data-testid="mpro-zoom-in"]'); await settled() } }

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    for (const mode of ['light', 'dark']) {
      const W = vp.width
      await boot(vp, mode)
      await reveal()
      await settled()
      let f = await readLane()
      PL.step(f.lane && f.wl && f.source === 'transcribed', `W18Amap AUD-135 ${W} ${mode}: the Words row draws the words lane of the map (source ${f.source})`)
      const lines = f.labels ? f.labels.filter(x => x.kind === 'words-line') : []
      // A label is whole words (never a letter stub such as "Ju…"): its text minus the ellipsis is a word prefix of the line.
      // Changed by w18-amapd D3 (owner: at whole song a region >= 28 px shows its first content word, "…" if cut): a
      // 'content' label is a prefix of the line's first content word; every other label is still whole words of the line start.
      const cut = lines.filter(x => { const base = x.text.replace(/…$/, ''); const full = (x.title || '').replace(/ · \d+:\d+\.\d+$/, ''); if (x.label === 'content') { const fn = W18AMAPD_FNW; const ws = full.split(/\s+/); const k = ws.findIndex(w => !fn.has(w.toLowerCase().replace(/[^a-z0-9']/g, ''))); const cw = (ws[k < 0 ? 0 : k] || '').replace(/[,.;:!?]+$/, ''); return x.sw > x.cw + 0.5 || !base || !cw.startsWith(base) || (base !== cw && !x.text.endsWith('…')) } return x.sw > x.cw + 0.5 || !full.startsWith(base) || !(full.length === base.length || /^[\s,.;:!?]/.test(full.slice(base.length))) })
      const gaps = lines.slice(1).map((x, i) => x.l - lines[i].r)
      PL.step((W === 496 || lines.length >= 3) && lines.every(x => x.overflow === 'hidden' && x.size === '12px') && cut.length === 0 && f.overlap.length === 0 && f.outside.length === 0 && Math.min(...gaps) >= 5.5,
        `W18Amap AUD-135 ${W} ${mode}: whole song shows lines as text inside their span (${lines.length} lines, 12 px), a long line cut at a word with an ellipsis, never inside a glyph (${cut.map(x => x.text).join('|') || 'none'}), >= 6 px between lines (min ${Math.min(...gaps).toFixed(1)}), none overlap (${f.overlap.join('|') || 'none'}), none outside the lane (${f.outside.join('|') || 'none'})`)
      // Changed by w18-amapd D3: at whole song text also shows (the first content word) when the region is >= 28 px.
      const wrongText = f.regions.filter(g => g.level === 'line' && g.l > f.lb.l + 0.5 && Math.abs((g.r - g.l) - g.need) > 0.5 && Math.abs((g.r - g.l) - 28) > 0.5 && Boolean(g.text) !== (g.r - g.l >= Math.min(g.need, 28) && (g.r - g.l >= g.need || g.r - g.l >= g.needWord))) /* Changed by w25-audio2 item 1 (Audio board 2: lyric words whole, never cut: a region narrower than its whole first content word shows no text) */.map(g => `${g.title}:${(g.r - g.l).toFixed(1)}/${g.need.toFixed(1)}:${g.text}`)
      PL.step(wrongText.length === 0 && (W === 496 || f.regions.filter(g => g.text).length >= 3),
        `W18Amap amapb ${W} ${mode}: a region shows its text exactly when its first whole word fits (${f.regions.filter(g => g.text).length} of ${f.regions.length} with text; wrong ${wrongText.join('|') || 'none'})`)
      PL.step(f.grid === 0, `W18Amap AUD-135 ${W} ${mode}: no bar line or tick element drawn through the Words lane (${f.grid})`)
      // w18-amapb (owner decisions 2, 3, 5): every line is a region spanning its time; the last ends at the last line's end.
      const fx = await page.evaluate(() => window.__w18Words)
      const lastL = fx.lines[fx.lines.length - 1]
      const xOf = t => f.lb.l + (t - 0) / 30 * f.lb.w
      const lastR = f.regions.length ? f.regions[f.regions.length - 1] : null
      PL.step(f.regions.length === fx.lines.length && fx.lines.every(ln => f.regions.some(g => Math.abs(g.t - ln.t) < 0.001)) && lastR && Math.abs(lastR.r - Math.min(xOf(lastL.end), f.lb.l + f.lb.w)) <= 1.5,
        `W18Amap amapb ${W} ${mode}: one region per sung line (${f.regions.length} regions, ${fx.lines.length} lines); the last region ends at the last line's end (x ${lastR && lastR.r.toFixed(1)} vs ${xOf(lastL.end).toFixed(1)})`)
      const filled = f.regions.filter(g => g.alpha === undefined || Number(g.alpha) > 0)
      PL.step(f.regions.length >= 3 && filled.length === f.regions.length && f.regions.every(g => g.r - g.l >= 1.5 && g.top >= f.lb.t - 0.5 && g.bottom <= f.lb.t + f.lb.h + 0.5) && f.regions.slice(1).every((g, i) => g.l >= f.regions[i].r - 0.5),
        `W18Amap amapb ${W} ${mode}: each region has a fill and an extent (${f.regions.map(g => `${(g.r - g.l).toFixed(0)}px`).join(' ')}), inside the lane, none overlap`)
      const lowC = f.regions.filter(g => g.contrast !== null && g.contrast < 4.5).map(g => `${g.text}:${g.contrast}`)
      const withText = f.regions.filter(g => g.contrast !== null)
      PL.step((W === 496 || withText.length >= 3) && lowC.length === 0 && withText.every(g => g.size === '12px'),
        `W18Amap amapb ${W} ${mode}: region text 12 px at AA contrast >= 4.5:1 measured on the region fill (min ${Math.min(...withText.map(g => g.contrast))}:1; low ${lowC.join('|') || 'none'})`)
      PL.step(f.regions.every(g => g.level === 'line' && g.ticks === 0) && f.ticksAll === 0,
        `W18Amap amapb ${W} ${mode}: at line level no word ticks (${f.ticksAll} ticks; levels ${[...new Set(f.regions.map(g => g.level))].join(',')})`)
      // A label is the start of its own line (never the tail of the previous one); an empty region is narrower than its first word.
      const own = f.regions.filter(g => { const full = (g.title || '').replace(/ · \d+:\d+\.\d+$/, ''); const ln = fx.lines.find(x => Math.abs(x.t - g.t) < 0.001); return !ln || full !== ln.text || (g.text && !full.startsWith(g.text.replace(/…$/, ''))) })
      const silent = f.regions.filter(g => !g.text && g.r - g.l >= 60)
      // Owner review: a label of function words only ("I…", "Is it…", "To make…") says nothing; each label holds a content word.
      const FN = ['a', 'an', 'the', 'and', 'but', 'or', 'so', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'is', 'it', 'i', 'my', 'me', 'you', 'we', 'when', 'why', 'that', 'are']
      const hollow = f.regions.filter(g => g.text && g.text.replace(/…$/, '').split(/\s+/).every(w => FN.includes(w.toLowerCase().replace(/[^a-z']/g, '')))).map(g => g.text)
      PL.step(hollow.length === 0, `W18Amap amapb ${W} ${mode}: no label is function words only (${hollow.join('|') || 'none'})`)
      PL.step(own.length === 0 && silent.length === 0,
        `W18Amap amapb ${W} ${mode}: every label starts its own line, none with the previous line's tail (${own.map(g => g.text).join('|') || 'none'}); no region >= 60 px without text (${silent.length})`)
      PL.step(f.headTitle === 'Words · transcribed', `W18Amap amapb ${W} ${mode}: the Words head's tooltip names the source ("${f.headTitle}")`)
      const px = await probe(f)
      PL.step(px.cols === 0 && px.ink >= (lines.length ? 40 : 0), `W18Amap AUD-135 ${W} ${mode}: pixel probe: no full-height grid column crosses the words (${px.cols} columns ${px.first.join(',')}), text ink drawn (${px.ink} px over ${px.w}x${px.h})`)
      const first = f.regions.find(x => x.t === 2.1)
      PL.step(Boolean(first) && /^Harbour lights are calling me home( .*)? · 0:02\.10$/.test(first.title || ''), `W18Amap AUD-135 ${W} ${mode}: the tooltip names the full line and its time (${first && first.title})`)
      await PL.shot(`w18-amap-words-${W}-${mode}`)
      // A press on the second line moves the playhead to its start.
      const target = f.regions.find(x => x.t >= 8 && x.t <= 20)   // a region in the middle of the 30 s fixture (whole song)
      await page.mouse.click((target.l + Math.min(target.r, target.l + 30)) / 2, (target.top + target.bottom) / 2)
      await page.waitForFunction(([s, t]) => { const p = document.querySelector(s + '[data-testid="mpro-playhead"]'); return p && Math.abs(Number(p.dataset.time) - t) < 0.05 }, [SH, target.t], { timeout: 5000 })
      f = await readLane()
      PL.step(f.ph !== null && Math.abs(f.ph - target.t) < 0.05, `W18Amap AUD-135 ${W} ${mode}: a press on "${target.text}" seeks the playhead to its start (${f.ph} vs ${target.t})`)
      // Zoomed in: single words where each has room (>= text width + 6 px).
      await zoomIn(W === 496 ? 12 : 4)   // w18-amapb: 496 zooms to the deepest step (regions hold only their own time)
      await reveal(); await settled()
      f = await readLane()
      const words = f.labels.filter(x => x.kind === 'words-word')
      const clipped = words.filter(x => x.sw > x.cw + 0.5).map(x => `${x.text}:${x.sw}>${x.cw}`)
      // 1600: words have room (>= text + 6 px) and show alone; 496: the line under the playhead shows whole instead.
      const whole = f.labels.filter(x => x.kind === 'words-line' && x.sw <= x.cw + 0.5 && !x.text.endsWith('…'))
      // Changed by w18-amapb (owner decision 2: a line's text stays inside its own region): 1600 shows single words; at 496
      // the deepest zoom gives a line less room than its text, so a region shows >= 3 whole words of its own line.
      const longest = Math.max(0, ...f.regions.filter(g => g.level === 'line').map(g => g.text.replace(/…$/, '').split(/\s+/).filter(Boolean).length))
      PL.step((W === 496 ? longest >= 3 : words.length >= 3) && clipped.length === 0 && f.overlap.length === 0 && f.outside.length === 0,
        `W18Amap AUD-135 ${W} ${mode}: zoomed in, ${W === 496 ? `a region shows ${longest} whole words` : 'single words show'} (lines whole: ${whole.map(x => x.text).join('|') || 'none'}) unclipped (${words.length} words, e.g. ${words.slice(0, 4).map(x => x.text).join(' ')}; clipped ${clipped.join('|') || 'none'}), none overlap (${f.overlap.join('|') || 'none'}) or leave the lane (${f.outside.join('|') || 'none'})`)
      const wordRegs = f.regions.filter(g => g.level === 'word'), lineRegs = f.regions.filter(g => g.level === 'line')
      const tickOut = await page.evaluate(s => { const lb = document.querySelector(s + '.smap-row[data-id="words"] [data-testid="smap-lane"]').getBoundingClientRect(); return [...document.querySelectorAll(s + '.smap-row[data-id="words"] .wl-tick')].filter(e => { const b = e.getBoundingClientRect(); return b.left < lb.left - 0.5 || b.right > lb.right + 0.5 }).length }, SH)
      PL.step((W === 496 || wordRegs.length >= 1) && wordRegs.every(g => g.ticks >= 1) && lineRegs.every(g => g.ticks === 0) && tickOut === 0,
        `W18Amap amapb ${W} ${mode}: zoomed in, word ticks only in regions that show single words (${wordRegs.map(g => g.ticks).join(',') || 'none'} ticks in ${wordRegs.length} word regions; ${lineRegs.reduce((a, g) => a + g.ticks, 0)} in ${lineRegs.length} line regions; ${tickOut} outside the view)`)
      const zText = f.regions.filter(g => g.contrast !== null), zLow = zText.filter(g => g.contrast < 4.5).map(g => `${g.text}:${g.contrast}`)
      PL.step(zText.length >= 1 && zLow.length === 0 && zText.every(g => g.size === '12px'),
        `W18Amap amapb ${W} ${mode}: zoomed in, region text 12 px at AA contrast >= 4.5:1 on the region fill (min ${Math.min(...zText.map(g => g.contrast))}:1 over ${zText.length} regions; low ${zLow.join('|') || 'none'})`)
      const px2 = await probe(f)
      PL.step(px2.cols === 0, `W18Amap AUD-135 ${W} ${mode}: zoomed in, no full-height grid column crosses the words (${px2.cols}: ${px2.first.join(',')})`)
      await PL.shot(`w18-amap-words-zoom-${W}-${mode}`)
    }
  }
  // AUD-063: the Lanes menu names Melody and Words (findable without searching).
  await boot({ width: 1600, height: 1000 }, 'dark')
  await page.click(SH + '[data-testid="aud-lanes"]')
  await page.waitForSelector('[data-testid="aud-lanes-menu"]')
  const menu = await page.evaluate(() => [...document.querySelectorAll('[data-testid="aud-lanes-menu"] [role="menuitemcheckbox"]')].map(e => e.textContent.trim()))
  PL.step(menu.includes('Melody') && menu.includes('Words'), `W18Amap AUD-063: the Lanes menu names Melody and Words (${menu.join(', ')})`)
  await PL.shot('w18-amap-lanes-menu-1600-dark')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="aud-lanes-menu"]', { state: 'detached' })
  // Width sweep 496..1920 (40 px) and the split width 840: labels inside the lane, no overlap, no page scroll.
  const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
  PL.frame = null
  // w22-words: the Words lane publishes the timeline width its layout was computed for (data-width), equal to the
  // timeline's measured width, and its regions lie inside that width (the signal the sweep below waits for).
  const pub = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); const l = document.querySelector(s + '[data-testid="words-lane"]'); const regs = l ? [...l.querySelectorAll('[data-testid="words-region"]')] : []; return { dw: l ? l.dataset.width ?? null : null, tw: t ? Math.round(t.clientWidth) : null, right: Math.max(0, ...regs.map(e => e.offsetLeft + e.offsetWidth)) } }, SH)
  PL.step(pub.dw !== null && pub.dw === String(pub.tw) && pub.right <= pub.tw + 0.5, `W18Amap w22-words 1600 dark: the Words lane publishes the width it was laid out for (data-width ${pub.dw} vs timeline ${pub.tw}), regions inside it (right ${pub.right})`)
  const bad = []
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 })
    // Changed by w22-words (flaky sweep, gate 177): the boxes are CSS-sized and settle before the timeline's ResizeObserver
    // re-renders the regions, so the read could see the previous width's layout (labels at 1920 px x in an 840 px lane).
    // The wait now also waits for the render laid out for this width (words-lane data-width == the timeline's clientWidth,
    // the value its ResizeObserver measures); every earlier condition stays.
    await page.waitForFunction(([s, w0]) => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); const l = document.querySelector(s + '[data-testid="words-lane"]'); const ln = l && l.closest('[data-testid="smap-lane"]'); const mk = l && l.closest('.smap') && document.querySelector(s + '[data-testid="mpro-wave"]'); return t && l && ln && mk && t.getBoundingClientRect().right <= w0 + 0.5 && Math.abs(ln.getBoundingClientRect().width - mk.getBoundingClientRect().width) <= 1.5 && l.dataset.width === String(Math.round(t.clientWidth)) && document.getAnimations().every(a => a.playState !== 'running') }, [SH, w], { timeout: 8000 })
    await reveal()
    const f = await readLane()
    if (!f.wl || f.overlap.length || f.outside.length || f.pageScroll > 0 || f.regions.length !== 9 || (w >= 840 && !f.labels.length)) bad.push(`${w}:${f.wl}/${f.overlap.length}/${f.outside.join(';')}/${f.pageScroll}/${f.labels.length}`)
  }
  PL.step(bad.length === 0, `W18Amap AUD-135 sweep 496..1920 + 840 dark: Words labels inside the lane, none overlap, all 9 line regions drawn (text from 840 px), no page scroll at ${widths.length} widths (${bad.join(' ') || 'all clean'})`)
}
