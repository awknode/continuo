// Audio page, Edit, Effects automation: the editing rules of one lane, without any page (the lanes and the checks read
// the same functions). Points are [seconds, position 0..1, shape?, tension?]: the shape says how the knob travels INTO
// the point (linear, smooth, hold, or curve: bent by its tension, -1..1). The engine knows linear, smooth and hold, so a
// bent stretch is sent as short straight steps (bakeLane) and a lane's own range (min..max of the knob's travel) is
// applied on the way out (scaleLane).

const TENSION_LIMIT = 0.98
const BAKE_STEPS = 24            // straight steps per bent stretch (the engine sets knobs about every 5 ms anyway)
const MAX_POINTS = 5000

const clamp01 = x => Math.max(0, Math.min(1, x))
const curveExponent = tension => Math.pow(8, Math.max(-TENSION_LIMIT, Math.min(TENSION_LIMIT, Number(tension) || 0)))

/** The position between two points at fraction u (0..1) of the stretch, for the shape of the point it runs into. */
function segmentValue(x0, x1, shape, tension, u) {
  if (shape === 'hold') return u >= 1 ? x1 : x0
  if (shape === 'smooth') return x0 + (x1 - x0) * (1 - Math.cos(Math.PI * u)) / 2
  if (shape === 'curve') return x0 + (x1 - x0) * Math.pow(Math.max(0, u), curveExponent(tension))
  return x0 + (x1 - x0) * u
}

/** The lane's position at time t (flat before the first and after the last point; two points at one time jump). */
function valueAt(points, t) {
  if (!points.length) return 0
  if (t <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const p = points[i]
    if (t < p[0]) {
      const q = points[i - 1]
      return segmentValue(q[1], p[1], p[2], p[3], p[0] > q[0] ? (t - q[0]) / (p[0] - q[0]) : 1)
    }
  }
  return points[points.length - 1][1]
}

/** The tension that puts the middle of the stretch q -> p at position `mid` (a handle dragged up or down). */
function tensionFor(q, p, mid) {
  const span = p[1] - q[1]
  if (Math.abs(span) < 1e-6) return 0
  const r = Math.max(0.02, Math.min(0.98, (mid - q[1]) / span))
  const tension = Math.log(Math.log(r) / Math.log(0.5)) / Math.log(8)
  return Math.round(Math.max(-TENSION_LIMIT, Math.min(TENSION_LIMIT, tension)) * 1000) / 1000
}

/** A point with a new shape (linear drops the word; a curve keeps its tension; a tension near 0 is a straight line). */
function withShape(point, shape, tension = 0) {
  if (shape === 'curve') return Math.abs(tension) < 0.01 ? [point[0], point[1]] : [point[0], point[1], 'curve', tension]
  return shape && shape !== 'linear' ? [point[0], point[1], shape] : [point[0], point[1]]
}

/** The points as the engine plays them: every bent stretch as short straight steps; at most MAX_POINTS. */
function bakeLane(points) {
  const curved = points.filter(p => p[2] === 'curve').length
  const steps = curved ? Math.max(4, Math.min(BAKE_STEPS, Math.floor((MAX_POINTS - points.length) / curved))) : 0
  const out = []
  points.forEach((p, i) => {
    if (p[2] === 'curve' && i > 0) {
      const q = points[i - 1]
      for (let k = 1; k < steps; k++) {
        const u = k / steps
        out.push([Math.round((q[0] + (p[0] - q[0]) * u) * 1000) / 1000, Math.round(segmentValue(q[1], p[1], 'curve', p[3], u) * 10000) / 10000])
      }
      out.push([p[0], p[1]])
    } else out.push(p[2] && p[2] !== 'linear' && p[2] !== 'curve' ? [p[0], p[1], p[2]] : [p[0], p[1]])
  })
  return out.filter((p, i) => i === 0 || p[0] >= out[i - 1][0])
}

/** The positions mapped into the lane's range: 0 is the range's low end, 1 its high end. */
function scaleLane(points, min = 0, max = 1) {
  if (min === 0 && max === 1) return points
  return points.map(p => [p[0], Math.round(clamp01(min + p[1] * (max - min)) * 10000) / 10000, ...p.slice(2)])
}

// ---- Ranges: copy, paste, repeat, remove -------------------------------------------------------------------------
/** The stretch from..to as a clip: its points relative to `from`, with the lane's position at both ends. */
function copyRange(points, from, to) {
  const span = Math.max(0, to - from)
  const inner = points.filter(p => p[0] > from && p[0] < to).map(p => [Math.round((p[0] - from) * 1000) / 1000, ...p.slice(1)])
  return { span: Math.round(span * 1000) / 1000, points: [[0, valueAt(points, from)], ...inner, [Math.round(span * 1000) / 1000, valueAt(points, to)]] }
}

/** The clip laid in at `at` (replacing the points there), cut at the song's end. */
function pasteAt(points, clip, at, seconds = Infinity) {
  const end = at + clip.span
  const laid = clip.points.map(p => [Math.round((p[0] + at) * 1000) / 1000, ...p.slice(1)]).filter(p => p[0] <= seconds)
  return [...points.filter(p => p[0] < at || p[0] > end), ...laid].sort((a, b) => a[0] - b[0]).slice(0, MAX_POINTS)
}

/** The points from..to taken out (a lane keeps at least one point). */
function removeRange(points, from, to) {
  const kept = points.filter(p => p[0] < from || p[0] > to)
  return kept.length ? kept : [[from, valueAt(points, from)]]
}

// ---- Pattern fill on the song's beats ------------------------------------------------------------------------------
/** Seconds <-> beats along the song's beats (straight on past the ends); without beats one "beat" is one second. */
function beatClock(beats) {
  const b = (beats || []).filter(Number.isFinite)
  if (b.length < 2) return { toBeat: t => t, toTime: n => n, real: false }
  const step0 = b[1] - b[0], stepN = b[b.length - 1] - b[b.length - 2]
  const toBeat = t => {
    if (t <= b[0]) return (t - b[0]) / step0
    if (t >= b[b.length - 1]) return b.length - 1 + (t - b[b.length - 1]) / stepN
    let lo = 0, hi = b.length - 1
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (b[mid] <= t) lo = mid; else hi = mid }
    return lo + (t - b[lo]) / (b[hi] - b[lo])
  }
  const toTime = n => {
    if (n <= 0) return b[0] + n * step0
    if (n >= b.length - 1) return b[b.length - 1] + (n - (b.length - 1)) * stepN
    const i = Math.floor(n)
    return b[i] + (b[i + 1] - b[i]) * (n - i)
  }
  return { toBeat, toTime, real: true }
}

/** The stretch from..to filled with a pattern between lo and hi: whole cycles of about `periodBeats` each, fitted to
 * the stretch. sine: smooth swings, saw: ramps up then drops, square: holds high then low. */
function fillPattern(points, { from, to, lo, hi }, kind, periodBeats, beats) {
  const clock = beatClock(beats)
  const b0 = clock.toBeat(from), b1 = clock.toBeat(to)
  const cycles = Math.max(1, Math.round((b1 - b0) / Math.max(0.0625, periodBeats)))
  const at = k => Math.round(clock.toTime(b0 + ((b1 - b0) * k) / cycles) * 1000) / 1000
  const half = k => Math.round(clock.toTime(b0 + ((b1 - b0) * (k + 0.5)) / cycles) * 1000) / 1000
  const out = []
  if (kind === 'sine') {
    out.push([at(0), lo])
    for (let k = 0; k < cycles; k++) out.push([half(k), hi, 'smooth'], [at(k + 1), lo, 'smooth'])
  } else if (kind === 'saw') {
    for (let k = 0; k < cycles; k++) out.push([at(k), lo], [at(k + 1), hi])
  } else {
    out.push([at(0), hi])
    for (let k = 0; k < cycles; k++) out.push([half(k), lo, 'hold'], ...(k + 1 < cycles ? [[at(k + 1), hi, 'hold']] : [[at(k + 1), lo]]))
  }
  return [...points.filter(p => p[0] < from || p[0] > to), ...out].sort((a, b) => a[0] - b[0]).slice(0, MAX_POINTS)
}

export { beatClock, bakeLane, copyRange, curveExponent, fillPattern, pasteAt, removeRange, scaleLane, segmentValue, tensionFor, valueAt, withShape }
