'use strict'
// Film Suite page-live section W17Aedit (run alone with --only W17Aedit): lane w17-aedit, the Audio Edit work surface on
// a song-a.mp3-shaped song (4:24, 176.5 BPM, a 4 s intro bar, then 186 regular bars: irregular intervals, BRIEF-w17 5a).
// Item 1 (AUD-064): at Whole song, 1456 and 1920, light and dark, no two drawn bar lines closer than 8 px, no two bar
// numbers closer than 8 px between their boxes, the last number >= 20 px before the end line, no beat line under 12 px.
// Every wait waits for a signal (DOM state, the end of animations), never for time.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const SONG_A = () => {
    const base = window.fakeRest
    const dur = 264, spb = 60 / 176.5 * 4
    const downbeats = [0, ...Array.from({ length: 186 }, (_, i) => 4 + i * spb)]
    const beats = [0, 1, 2, 3, ...downbeats.slice(1).flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4])]
    window.__w17SongA = { downbeats: downbeats.length }
    const tracks = [['loudness_mix', 'Level', 'curve'], ['novelty', 'Novelty', 'curve'], ['kick', 'Kick', 'events'], ['snare', 'Snare', 'events'], ['risers', 'Risers', 'spans'], ['melody', 'Melody', 'curve'], ['words', 'Words', 'events']]
      .map(([id, name, kind]) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8,
        data: kind === 'curve' ? { hop_s: 1, unit: 'dBFS', values: Array.from({ length: dur }, (_, i) => -30 + 18 * Math.sin(i / 9)) } : kind === 'spans' ? [{ start: 60, end: 70, bar: 42, value: 1 }] : Array.from({ length: 40 }, (_, i) => ({ t: i * 6 + 1, bar: 1, value: 0.7, word: id === 'words' ? 'la' : undefined })) }))
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze' && /song-a/.test(String(b.path || ''))) return { proxy_path: null, source_sha256: 'd'.repeat(64), decoded_audio: { duration_seconds: dur },
        beats, downbeats, sections: [{ time: 0, label: 'Intro' }, { time: 40, label: 'Verse' }, { time: 120, label: 'Chorus' }, { time: 220, label: 'Outro' }], accents: [],
        tempo_global: { bpm: 176.5, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /song-a/.test(String(b.path || ''))) return { peaks: Array.from({ length: dur * 20 }, (_, i) => { const t = i / 20; const a = t < 40 ? 0.12 : t < 58 ? 0.12 + (t - 40) / 30 : 0.82 * (0.8 + 0.2 * Math.sin(i / 3)); return [-a, a] }), buckets_per_sec: 20 }
      if (url.startsWith('/music/song-map?')) return { ok: true, schema: 'studio.song-map/1', track_sha256: 'd'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'd'.repeat(64), duration: dur, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
      return base(url, opts)
    }
  }
  const boot = async (vp, mode) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: SONG_A })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1717 }), { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/song-a.mp3'] })
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); const m = document.querySelector(s + '[data-testid="smap"]'); return e && e.dataset.analysis === 'done' && m && m.dataset.state === 'done' && document.querySelector(s + '[data-testid="trk-barsl"] [data-testid="aud-bar-n"]') }, SH, { timeout: 15000 })
    await paint(mode)
    await settled()
  }
  const readGrid = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const vis = e => e && e.getClientRects().length && getComputedStyle(e).display !== 'none'
    const R = n => Math.round(n * 100) / 100
    const wave = q('[data-testid="mpro-wave"]'), wb = wave.getBoundingClientRect()
    const lefts = sel => [...wave.querySelectorAll(sel)].filter(vis).map(e => e.getBoundingClientRect().left).sort((a, b) => a - b)
    const gap = list => list.slice(1).reduce((m, x, i) => Math.min(m, x - list[i]), Infinity)
    const downs = lefts('.mpro-mk.is-down,.mpro-tg.is-bar'), beats = lefts('.mpro-mk.is-beat,.mpro-tg.is-beat')
    const bl = q('[data-testid="trk-barsl"]'), blb = bl.getBoundingClientRect()
    const nums = [...bl.querySelectorAll('[data-testid="aud-bar-n"]')].filter(vis).map(e => { const r = e.getBoundingClientRect(); return { n: e.textContent, l: r.left, r: r.right } }).sort((a, b) => a.l - b.l)
    const boxGap = nums.slice(1).reduce((m, x, i) => Math.min(m, x.l - nums[i].r), Infinity)
    const whole = q('[data-testid="mpro-whole"]')
    return { whole: !whole || whole.disabled || whole.getAttribute('aria-disabled') === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off Whole song is aria-disabled */ || whole.getAttribute('aria-pressed') === 'true', w: Math.round(wb.width), downs: downs.length, barGap: R(gap(downs)), beats: beats.length, beatGap: R(gap(beats)),
      nums: nums.length, numGap: R(boxGap), endRoom: nums.length ? R(blb.right - nums[nums.length - 1].l) : null, last: nums.length ? nums[nums.length - 1].n : null }
  }, SH)
  for (const W of [1456, 1920]) {
    for (const mode of ['dark', 'light']) {
      await boot({ width: W, height: 1000 }, mode)
      const g = await readGrid()
      PL.step(g.whole && g.downs >= 2 && g.barGap >= 8 && (g.beats === 0 || g.beatGap >= 12), `W17Aedit AUD-064 ${W} ${mode}: song-a shape (long intro bar) at Whole song: drawn bar lines >= 8 px apart everywhere (${g.downs} drawn, min ${g.barGap} px over ${g.w} px), beat lines only >= 12 px (${g.beats}, ${g.beatGap})`)
      PL.step(g.nums >= 2 && g.numGap >= 8 && g.endRoom >= 20, `W17Aedit AUD-064 ${W} ${mode}: bar numbers >= 8 px between boxes (${g.nums} numbers, min ${g.numGap} px), last number ${g.last} ${g.endRoom} px before the end line (>= 20)`)
      await PL.shot(`w17-aedit-grid-${W}-${mode}`)
    }
  }
  // Item 2 (AUD-074): the lane area fills the work column. The lanes (ruler .. last lane list) reach the transport with
  // no gap, the transport sits at the bottom of the work column, the waveform stays 220 px, the lane list scrolls only
  // when its lanes exceed the room, and at >= 900 px the page does not scroll. Below 900 px (inspector under the work)
  // the lane area still ends at the transport.
  const readFill = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const B = e => e.getBoundingClientRect()
    const R = n => Math.round(n * 10) / 10
    const col = q('[data-testid="mpro-col"]'), tl = q('[data-testid="mpro-tl"]'), tr = q('[data-testid="mpro-transport"]'), rows = q('[data-testid="smap-rows"]'), wave = q('[data-testid="mpro-wave"]'), main = q('.fmu-main')
    const tb = B(tr), lb = B(tl)
    const narrow = getComputedStyle(col).display === 'contents'
    return { gap: R(tb.top - lb.bottom), trBottom: R(tb.bottom), colBottom: narrow ? null : R(B(main).bottom - (parseFloat(getComputedStyle(main).paddingBottom) || 0)), narrow,
      wave: Math.round(B(wave).height), rowsH: rows ? Math.round(B(rows).height) : null, rowsGap: rows ? R(tb.top - B(rows).bottom) : null, rowsBg: rows ? getComputedStyle(rows).backgroundImage : null,
      rowsOverflow: rows ? rows.scrollHeight > rows.clientHeight + 1 : null, rowsY: rows ? getComputedStyle(rows).overflowY : null,
      colScroll: narrow ? null : col.scrollHeight - col.clientHeight, mainScroll: main ? main.scrollHeight - main.clientHeight : null,
      pageScroll: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight }
  }, SH)
  for (const vp of [{ width: 1024, height: 1000 }, { width: 1456, height: 1000 }, { width: 1920, height: 1000 }, { width: 496, height: 790 }]) {
    for (const mode of ['dark', 'light']) {
      const W = vp.width
      await boot(vp, mode)
      const f = await readFill()
      PL.step(Math.abs(f.gap) <= 0.5 && f.wave >= 220 /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220) */, `W17Aedit AUD-074 ${W} ${mode}: the lane area ends at the transport (gap ${f.gap} px), waveform >= 220 (${f.wave})`)
      if (!f.narrow) {
        PL.step(Math.abs(f.trBottom - f.colBottom) <= 1 && f.colScroll <= 1 && f.mainScroll <= 1, `W17Aedit AUD-074 ${W} ${mode}: the transport sits at the bottom of the work column (${f.trBottom} vs ${f.colBottom}), no column or page scroll (col ${f.colScroll}, main ${f.mainScroll}); lane list ${f.rowsH} px, overflow ${f.rowsOverflow} (${f.rowsY})`)
      }
      if (!f.narrow) PL.step(f.rowsH !== null && !f.rowsOverflow && Math.abs(f.rowsGap) <= 1.5 /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220): no room is left under the last lane, so no lane ground is needed there; was /gradient/ */, `W17Aedit AUD-074 ${W} ${mode}: the lanes fit in the room, the lane list does not scroll (overflow ${f.rowsOverflow}) and its box reaches the transport (${f.rowsH} px, gap ${f.rowsGap} px), the room under the last lane carries the head column and lane ground (${String(f.rowsBg).slice(0, 40)})`)
      await PL.shot(`w17-aedit-fill-${W}-${mode}`)
    }
  }
  // A short window: the lanes exceed the room, so the lane list (only it) scrolls and shows its scrollbar (AUD-063),
  // the transport still sits at the bottom of the work column.
  for (const mode of ['dark', 'light']) {
    await boot({ width: 1456, height: 620 }, mode)
    const f = await readFill()
    PL.step(Math.abs(f.gap) <= 0.5 && Math.abs(f.trBottom - f.colBottom) <= 1 && f.rowsOverflow && f.rowsY === 'auto' && f.colScroll <= 1 && f.mainScroll <= 1, `W17Aedit AUD-074 1456x620 ${mode}: lanes over the room scroll in the lane list only (overflow ${f.rowsOverflow}, ${f.rowsY}, ${f.rowsH} px), gap ${f.gap}, transport at the column bottom (${f.trBottom} vs ${f.colBottom}), col ${f.colScroll}, main ${f.mainScroll}`)
    await PL.shot(`w17-aedit-fill-1456x620-${mode}`)
  }
  // Item 3 (AUD-075, charta audio decision 15): one bar count = the analysed downbeats inside IN–OUT (the list the Bars
  // lane draws), never length x BPM; no transport child overflows its box at 1024/1456/1920. AUD-076: the bar facts read
  // "song-a.mp3 · 4:24 · ..." and the space before and after every dot is the same (measured on the rendered glyphs).
  const readCount = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x)
    const tr = q('[data-testid="mpro-transport"]'), bars = q('[data-testid="mpro-bars"]'), marks = q('[data-testid="mpro-marks"]')
    const over = [...tr.querySelectorAll('*')].filter(e => !e.closest('.fw-sr') && e.getClientRects().length && e.scrollWidth > e.clientWidth + 0.5 && getComputedStyle(e).display !== 'inline').map(e => `${e.dataset.testid || e.className}:${e.scrollWidth}>${e.clientWidth}`)
    const tb = tr.getBoundingClientRect()
    const out = [...tr.querySelectorAll('*')].filter(e => !e.closest('.fw-sr') && e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > tb.right + 0.5 || r.left < tb.left - 0.5) }).map(e => e.dataset.testid || e.className)
    return { text: bars ? bars.textContent.trim() : null, title: bars ? bars.getAttribute('title') : null, shown: Boolean(bars && bars.getClientRects().length), derivedTitle: ((tr.querySelector('[data-testid="mpro-length"]') || document.body).closest('.fw-num') || {}).title || '',
      downs: marks ? Number(marks.dataset.downbeats) : null, total: window.__w17SongA.downbeats, over, out }
  }, SH)
  const readFacts = () => page.evaluate(s => {
    const el = document.querySelector(s + '[data-testid="aud-file"]')
    const text = el.textContent
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const glyphs = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) for (let i = 0; i < n.data.length; i += 1) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); glyphs.push({ c: n.data[i], l: b.left, r: b.right, w: b.width }) }
    const ink = glyphs.filter(g => g.w > 0 && g.c !== ' ')
    const gaps = []
    ink.forEach((g, i) => { if (g.c === '·' && i > 0 && i < ink.length - 1) gaps.push({ before: Math.round((g.l - ink[i - 1].r) * 10) / 10, after: Math.round((ink[i + 1].l - g.r) * 10) / 10 }) })
    return { text, gaps }
  }, SH)
  for (const W of [1024, 1456, 1920]) {
    for (const mode of ['dark', 'light']) {
      await boot({ width: W, height: 1000 }, mode)
      const c = await readCount()
      const n = c.shown ? Number((c.text.match(/^(\d+) bars?$/) || [])[1]) : Number(((c.derivedTitle.match(/(\d+) bars?/) || [])[1]))
      PL.step(n === c.total && n === c.downs && !/≈|\./.test(c.text || ''), `W17Aedit AUD-075 ${W} ${mode}: one bar count = analysed downbeats in IN–OUT (${c.shown ? JSON.stringify(c.text) : 'in the tooltip ' + JSON.stringify(c.derivedTitle)}; downbeats ${c.downs} of ${c.total}), never length x BPM`)
      PL.step(c.over.length === 0 && c.out.length === 0, `W17Aedit AUD-075 ${W} ${mode}: no transport value overflows (scrollWidth > clientWidth ${JSON.stringify(c.over)}; outside the transport ${JSON.stringify(c.out)})`)
      const f = await readFacts()
      PL.step(f.text === 'song-a.mp3' && f.gaps.length === 0, `W17Aedit AUD-076 ${W} ${mode}: Changed by w18-aedit item 5 (AUD-136, board 2a; was "song-a.mp3 · 4:24 · …" with even dots): the header names the file only, no dot-separated facts (${JSON.stringify(f.text)}, ${f.gaps.length} dots)`)
      await PL.shot(`w17-aedit-count-${W}-${mode}`)
    }
  }
  // Width sweep (BRIEF 4a.6; found on the bench with song-a.mp3: at a 576 px work column the transport ran 27 px out of
  // its column): 496-1920 in 40 px steps plus the artist's split tile (~840), the work column never scrolls sideways,
  // no transport child leaves the transport, and the bar count is either shown or in the Length tooltip.
  await boot({ width: 1920, height: 1000 }, 'dark')
  const sweep = []
  for (let W = 496; W <= 1920; W += 40) sweep.push(W)
  sweep.push(840)
  const bad = []
  for (const W of sweep) {
    await page.setViewportSize({ width: W, height: 1000 })
    // rcfix2: the shell takes the new width a frame or two after the viewport (ResizeObserver): read the transport only
    // once its wide/narrow and dock/drawer classes match that width (context-shell.js: FILM_SUITE_WIDE_PX 980,
    // MEDIA_COLUMN_DOCK_PX 1156); before that the page still lays out for the previous width.
    await page.waitForFunction(() => { const f = document.querySelector('.fsp'); if (!f) return true; const cs = getComputedStyle(f), w = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return f.classList.contains('is-wide') === (w >= 980) && f.classList.contains('is-drawer-col') === (w < 1156) }, null, { timeout: 5000 })
    await settled()
    const r = await page.evaluate(s => {
      const q = x => document.querySelector(s + x)
      const col = q('[data-testid="mpro-col"]'), tr = q('[data-testid="mpro-transport"]'), tb = tr.getBoundingClientRect()
      const narrow = getComputedStyle(col).display === 'contents'
      const out = [...tr.querySelectorAll('*')].filter(e => !e.closest('.fw-sr') && e.getClientRects().length).filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > tb.right + 0.5 || b.left < tb.left - 0.5) }).map(e => e.dataset.testid || e.className)
      const bars = q('[data-testid="mpro-bars"]'), len = q('[data-testid="mpro-length"]')
      const lenTip = len ? ((len.closest('.fw-num') || {}).title || '') : ''
      return { colX: narrow ? 0 : col.scrollWidth - col.clientWidth, page: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth, out, count: (bars && bars.getClientRects().length) || lenTip.endsWith(' · 187 bars') }
    }, SH)
    if (r.colX > 0 || r.out.length || !r.count) bad.push({ W, ...r })
  }
  PL.step(bad.length === 0, `W17Aedit AUD-075 sweep 496-1920/40 + 840: the transport fits its column at every width, the bar count shown or in the Length tooltip (${JSON.stringify(bad).slice(0, 600)})`)
  await paint('dark')
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
