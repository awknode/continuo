// Lane w16-tv item 2 (D-2 Tafel 2a; DESIGN.md "Time view"): the pure rules of the Audio Edit lanes, one place for the
// page and the checks.
//   Ruler     m:ss labels at least 84 px apart, minor ticks at least 8 px apart: the Cut ruler's rule (rulerTicks in
//             timeline-model.js: the first step whose spacing reaches 84 px, the minor step the largest divisor >= 8 px),
//             on seconds instead of frames.
//   Bars lane numbers only (never the word "bar"); a number needs 20 px before the end line and 20 px to the next one,
//             else only every 2^n-th bar is numbered.
//   Grid      beat lines only at >= 12 px spacing, bar lines at >= 8 px, otherwise every 2^n-th bar (AUD-064: the
//             waveform of a whole song stays readable).
const AUDIO_RULER_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]
const AUDIO_LABEL_MIN_PX = 84
const AUDIO_MINOR_MIN_PX = 8
const AUDIO_BEAT_MIN_PX = 12
const AUDIO_BAR_MIN_PX = 8
const AUDIO_BAR_NUM_PX = 20
// w18-aedit item 1 (AUD-132; Logic Pro's bar ruler thins its numbers until they read as a scale, never a barcode): two
// bar numbers stand at least 40 px apart at every zoom; the stride follows the narrowest drawn pair (audioThin).
const AUDIO_BAR_GAP_PX = 40

const near = (a, b) => Math.abs(a - b) < 1e-6
const divides = (small, big) => near(Math.round(big / small) * small, big)

/** m:ss of a ruler tick (whole seconds; tenths only when the step is below a second). */
function audioClock(seconds, step = 1) {
  const t = Math.max(0, Number(seconds) || 0)
  const m = Math.floor(t / 60)
  if (step < 1) { const s = (t - m * 60).toFixed(step < 0.5 ? 2 : 1).padStart(step < 0.5 ? 5 : 4, '0'); return `${m}:${s}` }
  return `${m}:${String(Math.round(t - m * 60)).padStart(2, '0')}`
}

/** { major: [{ time, label }], minor: [time], step, minorStep } for the view at `width` px. */
function audioRulerTicks(viewStart, viewEnd, width) {
  const span = viewEnd - viewStart
  if (!(width > 0) || !(span > 0)) return { major: [], minor: [], step: 0, minorStep: 0 }
  const pps = width / span
  const step = AUDIO_RULER_STEPS.find(s => s * pps >= AUDIO_LABEL_MIN_PX) || AUDIO_RULER_STEPS[AUDIO_RULER_STEPS.length - 1]
  const minorStep = [...AUDIO_RULER_STEPS].reverse().find(s => s < step && divides(s, step) && s * pps >= AUDIO_MINOR_MIN_PX) || 0
  const major = [], minor = []
  for (let i = Math.ceil(viewStart / step - 1e-9); i * step <= viewEnd + 1e-9; i += 1) { const time = Number((i * step).toFixed(6)); major.push({ time, label: audioClock(time, step) }) }
  if (minorStep) for (let i = Math.ceil(viewStart / minorStep - 1e-9); i * minorStep <= viewEnd + 1e-9; i += 1) { const time = Number((i * minorStep).toFixed(6)); if (!major.some(m => near(m.time, time))) minor.push(time) }
  return { major, minor, step, minorStep }
}

/** The smallest power of two n so that `gap * n >= min` (1 when gap already reaches it). */
function audioStride(gap, min) {
  if (!(gap > 0)) return 1
  let n = 1
  while (gap * n < min && n < 4096) n *= 2
  return n
}

/** The narrowest spacing in px between neighbouring times inside the view (Infinity with fewer than two). */
function audioMinGap(times, viewStart, viewEnd, width) {
  const span = viewEnd - viewStart
  if (!(width > 0) || !(span > 0)) return Infinity
  const xs = (times || []).filter(t => Number.isFinite(t) && t >= viewStart && t <= viewEnd).sort((a, b) => a - b)
  let gap = Infinity
  for (let i = 1; i < xs.length; i += 1) gap = Math.min(gap, ((xs[i] - xs[i - 1]) / span) * width)
  return gap
}

// w17-aedit item 1 (AUD-064): the stride is the smallest 2^n for which EVERY drawn pair inside the view keeps the rule,
// so a long first bar (a real song's irregular intro), a tempo change or a 0-length bar never lets two drawn lines come closer than
// the rule anywhere (the wave-16 rule measured only list[1] - list[0]). A 0-length bar (a downbeat at the time of the one
// before) is never drawn twice. `fits(prev, next)` is the pair rule.
function audioThin(list, viewStart, viewEnd, fits) {
  const inView = list.filter((b, i) => b.time >= viewStart && b.time <= viewEnd && !(i > 0 && b.time - list[i - 1].time < 1e-6))
  for (let n = 1; n <= 4096; n *= 2) {
    const drawn = inView.filter(b => b.index % n === 0)
    if (drawn.every((b, i) => i === 0 || fits(drawn[i - 1], b))) return drawn
  }
  return inView.slice(0, 1)
}

/** Bar times thinned for drawing: all at >= 8 px, else every 2^n-th bar (counted from bar 1). */
function audioBarLines(bars, viewStart, viewEnd, width) {
  const list = (bars || []).map((time, index) => ({ time, index })).filter(b => Number.isFinite(b.time))
  const span = viewEnd - viewStart
  if (list.length < 2 || !(width > 0) || !(span > 0)) return list.filter(b => b.time >= viewStart && b.time <= viewEnd).map(b => b.time)
  const px = t => ((t - viewStart) / span) * width
  return audioThin(list, viewStart, viewEnd, (a, b) => px(b.time) - px(a.time) >= AUDIO_BAR_MIN_PX - 1e-9).map(b => b.time)
}

/** Beat lines: drawn only when they are >= 12 px apart (pass the narrowest gap in view, audioMinGap). */
const audioBeatsShown = beatGap => beatGap >= AUDIO_BEAT_MIN_PX

/** Numbers of the Bars lane: [{ n, x }] with 40 px to the next number (w18-aedit; was 20), 8 px between their boxes and 20 px before the end line.
 * w18-aedit2 item 1 (owner review: on a real 4:24 song the "1" stood at 0:00 while Bar 1 = 0:10.519; Logic's bar ruler counts from the
 * song's bar 1 and draws no number before it): with `barOne` the count starts at the first downbeat at or after Bar 1
 * (1 ms tolerance); downbeats before it get no number. Every number stands at its own downbeat time. */
function audioBarNumbers(bars, viewStart, viewEnd, width, textWidth = n => 7 * String(n).length, barOne = null) {
  const times = (bars || []).filter(t => Number.isFinite(t))
  const hasOne = barOne !== null && barOne !== undefined && Number.isFinite(Number(barOne))
  let from = times
  if (hasOne) {
    // Bar 1 is the artist's (or the detected) anchor: when no downbeat stands on it (a real song: the analysis' downbeats
    // 10.66 s against the anchor 10.519 s), bar 1 is drawn AT the anchor and a downbeat closer than half a bar after it
    // is not a bar of its own.
    const one = Number(barOne), gaps = times.slice(1).map((t, i) => t - times[i]).filter(g => g > 1e-6).sort((a, b) => a - b)
    const half = gaps.length ? gaps[Math.floor(gaps.length / 2)] / 2 : 0
    const after = times.filter(t => t >= one - 1e-3)
    from = after.length && Math.abs(after[0] - one) <= 1e-3 ? after : [one, ...after.filter(t => t - one >= half)]
  }
  const list = from.map((time, index) => ({ time, index, n: index + 1 }))
  const span = viewEnd - viewStart
  if (!list.length || !(width > 0) || !(span > 0)) return []
  const px = t => ((t - viewStart) / span) * width
  const room = list.filter(b => px(b.time) <= width - AUDIO_BAR_NUM_PX)
  return audioThin(room, viewStart, viewEnd, (a, b) => { const d = px(b.time) - px(a.time); return d >= AUDIO_BAR_GAP_PX - 1e-9 && d - textWidth(a.n) >= 8 - 1e-9 })
    .map(b => ({ n: b.n, x: px(b.time), t: b.time }))
}

/** w18-aedit item 4 (owner audit 6; kit .d2-tick: 1 px, height by value, neutral): the event ticks of a drum lane at this
 * zoom: [{ t, x, h, value }], two ticks never closer than 2 px (the stronger one stays), height 3..16 px by value, so a
 * dense Hat lane reads as ticks, never as a solid slab. */
function audioTicks(events, viewStart, viewEnd, width, maxH = 16) {
  const span = viewEnd - viewStart
  if (!(width > 0) || !(span > 0)) return []
  const kept = []
  ;(events || []).map(e => ({ t: Number(e.t), value: Math.max(0, Math.min(1, Number(e.value) || 0.5)) }))
    .filter(e => Number.isFinite(e.t) && e.t >= viewStart && e.t <= viewEnd).sort((a, b) => a.t - b.t)
    .forEach(e => {
      const x = Math.round(((e.t - viewStart) / span) * width), last = kept[kept.length - 1]
      if (last && x - last.x < 2) { if (e.value > last.value) kept[kept.length - 1] = { ...e, x } } else kept.push({ ...e, x })
    })
  return kept.map(e => ({ ...e, h: Math.max(3, Math.round(maxH * Math.max(0.25, e.value))) }))
}

/** w18-aedit2 item 4 (owner review: a real song's Kick/Snare/Hat read as solid barcodes at whole song; Logic and Pro Tools thin
 * dense events at low zoom into a density strip): when two hits come closer than 3 px, the lane draws one neutral column
 * per pixel that holds hits, its opacity = hits in that column / the most hits in any column, at least 4 (0.2 floor so one hit stays
 * visible); null when every pair is >= 3 px apart (then the single ticks of audioTicks). */
const AUDIO_DENSE_PX = 3
function audioHitDensity(events, viewStart, viewEnd, width) {
  const span = viewEnd - viewStart
  if (!(width > 0) || !(span > 0)) return null
  const xs = (events || []).map(e => Number(e?.t)).filter(t => Number.isFinite(t) && t >= viewStart && t <= viewEnd).sort((a, b) => a - b).map(t => ((t - viewStart) / span) * width)
  // Full ink needs at least 4 hits in one pixel column: a lane of single hits per column reads as a quarter-tone strip,
  // never as a solid barcode.
  if (!xs.some((x, i) => i > 0 && x - xs[i - 1] < AUDIO_DENSE_PX)) return null
  const per = new Map()
  xs.forEach(x => { const c = Math.round(x); per.set(c, (per.get(c) || 0) + 1) })
  const top = Math.max(4, ...per.values())
  return { top, cols: [...per.entries()].sort((a, b) => a[0] - b[0]).map(([x, n]) => ({ x, n, a: Math.round(Math.max(0.2, n / top) * 1000) / 1000 })) }
}

/** w18-amapc item 3 (AUD-141; Ableton's / Logic's overview of dense events draws a smoothed envelope, not per-pixel
 * noise): when hits come closer than 3 px (audioHitDensity's threshold) the lane draws ONE filled area whose height
 * follows the hit rate, smoothed with a triangular window of one beat (`beat` s, from the clock) and never narrower than
 * AUDIO_ENV_MIN_PX columns (a beat is ~1.6 px of a 4:24 song at whole song: one beat alone would still flicker). Returns
 * { ys: height 0..1 per column 0..width-1, rate: the reference rate in hits per beat (w18-amapd: the song's 95th
 * percentile) }, or null (then the single ticks). */
const AUDIO_ENV_MIN_PX = 8
const AUDIO_ENV_TICKS_S = 8
function audioHitEnvelope(events, viewStart, viewEnd, width, beat = 0.5, songEnd = 0) {
  const span = viewEnd - viewStart
  const W = Math.floor(width)
  if (!(W > 0) || !(span > 0) || span <= AUDIO_ENV_TICKS_S) return null   // zoomed in: single ticks, one per hit
  const ts = (events || []).map(e => Number(e?.t)).filter(t => Number.isFinite(t)).sort((a, b) => a - b)
  const xs = ts.filter(t => t >= viewStart && t <= viewEnd).map(t => ((t - viewStart) / span) * width)
  if (!xs.some((x, i) => i > 0 && x - xs[i - 1] < AUDIO_DENSE_PX)) return null
  const spp = span / width
  const half = Math.max(Number(beat) > 0 ? Number(beat) : 0.5, AUDIO_ENV_MIN_PX * spp) // half-width of the triangle (s)
  const raw = []
  let lo = 0
  for (let x = 0; x < W; x += 1) {
    const c = viewStart + (x + 0.5) * spp
    while (lo < ts.length && ts[lo] < c - half) lo += 1
    let s = 0
    for (let i = lo; i < ts.length && ts[i] <= c + half; i += 1) s += 1 - Math.abs(ts[i] - c) / half
    raw.push(s / half * (Number(beat) > 0 ? Number(beat) : 0.5))   // hits per beat around this column
  }
  // w18-amapd D1 (owner decision, AUD-141): normalised per lane over the WHOLE song by the 95th percentile of the drawn
  // columns, not the maximum, so one burst does not flatten the rest (values above it draw at full height). The song is
  // sampled with the same window at this zoom's pixel pitch (at most 4000 samples), so the scale never jumps with the view.
  const top = Math.max(1e-9, audioRateP95(ts, half, spp, Number(beat) > 0 ? Number(beat) : 0.5, songEnd))
  return { ys: raw.map(v => Math.round(Math.min(1, v / top) * 1000) / 1000), rate: Math.round(top * 100) / 100 }
}

/** w18-amapd D1: the 95th percentile of the non-zero smoothed hit rate (hits per beat) over the whole song. */
function audioRateP95(ts, half, spp, beat, songEnd) {
  if (!ts.length) return 0
  const end = Math.max(Number(songEnd) || 0, ts[ts.length - 1])
  const step = Math.max(spp, end / 4000)
  const vals = []
  let lo = 0
  for (let c = step / 2; c < end; c += step) {
    while (lo < ts.length && ts[lo] < c - half) lo += 1
    let s = 0
    for (let i = lo; i < ts.length && ts[i] <= c + half; i += 1) s += 1 - Math.abs(ts[i] - c) / half
    if (s > 0) vals.push(s / half * beat)
  }
  if (!vals.length) return 0
  vals.sort((a, b) => a - b)
  return vals[Math.min(vals.length - 1, Math.floor(0.95 * (vals.length - 1)))]
}

/** w18-aedit2 item 2 ("C…" / "Ve…" are stubs that name nothing): the label a song part shows in `room` px:
 * the full name, else the longest prefix of at least 3 letters + "…" that fits.
 * w18-amapd D2 (owner decision, AUD-140; replaces w18-amapc's lone initial, which read like a divider or the bar "1"):
 * else the two-letter short form (audioPartShort) as a label chip, when the part's box (`box` px) holds the chip (glyphs
 * + 1 px padding each side) + 4 px; only below that no text (the boundary stays, the tooltip names the part).
 * `pad`: what textWidth adds beyond the glyphs. */
function audioPartLabel(label, room, textWidth = s => 7 * String(s).length, box = room + 12, pad = 0) {
  const name = String(label || '')
  if (!name || textWidth(name) <= room) return name
  for (let k = name.length - 1; k >= 3; k -= 1) { const t = `${name.slice(0, k)}…`; if (textWidth(t) <= room) return t }
  const short = audioPartShort(name)
  return short && textWidth(short) - pad + 2 + AUDIO_CHIP_GAP_PX <= box ? short : ''
}
const AUDIO_CHIP_GAP_PX = 4

/** w18-amapd D2: the two-letter short form of a song part (owner list): Intro In, Verse Ve, Chorus Ch, Bridge Br, Outro Ou,
 * Pre-chorus Pr, Solo So, Instrumental Is; any other name its first two letters (first upper case). */
const AUDIO_PART_SHORT = { intro: 'In', verse: 'Ve', chorus: 'Ch', bridge: 'Br', outro: 'Ou', 'pre-chorus': 'Pr', prechorus: 'Pr', 'pre chorus': 'Pr', solo: 'So', instrumental: 'Is' }
function audioPartShort(label) {
  const name = String(label || '').trim()
  const key = name.toLowerCase().replace(/\s+\d+$/, '')
  if (AUDIO_PART_SHORT[key]) return AUDIO_PART_SHORT[key]
  const letters = name.replace(/[^\p{L}\p{N}]/gu, '')
  return letters ? letters.charAt(0).toUpperCase() + letters.slice(1, 2).toLowerCase() : ''
}

/** w18-aedit item 5 (AUD-083; DESIGN.md "Audio writes positions and lengths as m:ss.mmm"): a length in the audio format. */
function audioLength(seconds) {
  const ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000))
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000
  return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`
}

export { AUDIO_PART_SHORT, audioPartShort, AUDIO_BAR_GAP_PX, AUDIO_DENSE_PX, AUDIO_ENV_MIN_PX, audioHitEnvelope, audioHitDensity, audioLength, audioPartLabel, audioTicks, AUDIO_BAR_MIN_PX, AUDIO_BAR_NUM_PX, AUDIO_BEAT_MIN_PX, AUDIO_LABEL_MIN_PX, AUDIO_MINOR_MIN_PX, audioBarLines, audioBarNumbers, audioBeatsShown, audioClock, audioMinGap, audioRulerTicks, audioStride }
