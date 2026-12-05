// Mask components beyond the vector shapes (Edit > Masks): Brush strokes and the Range masks
// (Luminance, Color, Depth), read safely and drawn on the GPU (mask-gpu.js). Like every component
// they are data, never pixels: a stroke is its points (0..1 of the picture) and its settings, a range
// is its band or its samples, so a mask fits every resolution and the agent can write it.
// Brush settings follow Lightroom Classic's Masking Brush (Size, Feather, Flow, Density; Alt erases);
// the formulas are LightCraft 0da998f masks.rs (see mask-gpu.js).
import { SRGB_TO_2020, mat3Apply, srgbToLinear } from './develop-math.js'
import { maskBrushPlane, maskOkLab, maskRangePlane } from './mask-gpu.js'

export const MASK_BRUSH = 'brush'
export const MASK_RANGES = ['luminance', 'color', 'depth']
export const MASK_GPU_KINDS = [MASK_BRUSH, ...MASK_RANGES]
export const MASK_STROKES_MAX = 100
export const MASK_STROKE_POINTS_MAX = 1000
export const MASK_COLOR_SAMPLES_MAX = 5
// Brush: Size is the diameter in 1/200 of the long edge (LightCraft UI: radius = size / 400).
export const BRUSH_CONTROLS = [
  { id: 'size', label: 'Size', min: 1, max: 100, step: 1, def: 10 },
  { id: 'feather', label: 'Feather', min: 0, max: 100, step: 1, def: 50 },
  { id: 'flow', label: 'Flow', min: 1, max: 100, step: 1, def: 100 },
  { id: 'density', label: 'Density', min: 1, max: 100, step: 1, def: 100 }
]
export const BRUSH_DEFAULT = Object.fromEntries(BRUSH_CONTROLS.map(c => [c.id, c.def]))
export const RANGE_SMOOTH = { id: 'smooth', label: 'Smoothness', min: 0, max: 100, step: 1, def: 20 }
export const COLOR_REFINE = { id: 'refine', label: 'Refine', min: 0, max: 100, step: 1, def: 50 }
export const RANGE_DEFAULT = { luminance: [0.5, 1], depth: [0, 0.5] }

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : def }
const r4 = v => Math.round(v * 1e4) / 1e4

// One stroke, read safely; null without a point. Points are [x, y] in 0..1 of the picture.
export function maskStrokeRead(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.points)) return null
  const pts = raw.points.filter(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(Number(v)))).map(p => [r4(clamp(Number(p[0]), -0.5, 1.5)), r4(clamp(Number(p[1]), -0.5, 1.5))])
  if (!pts.length) return null
  // Long strokes keep every k-th point (and the last), so a stroke stays small in the document.
  const k = Math.ceil(pts.length / MASK_STROKE_POINTS_MAX), points = k > 1 ? pts.filter((_, i) => i % k === 0 || i === pts.length - 1) : pts
  const s = { points }
  for (const c of BRUSH_CONTROLS) s[c.id] = num(raw[c.id], c.min, c.max, c.def)
  s.mode = raw.mode === 'erase' ? 'erase' : 'add'
  return s
}
const band = (v, def) => (Array.isArray(v) && v.length === 2 ? (() => { const a = num(v[0], 0, 1, def[0]), b = num(v[1], 0, 1, def[1]); return [r4(Math.min(a, b)), r4(Math.max(a, b))] })() : def)
const sample = s => {
  if (!s || typeof s !== 'object') return null
  const x = num(s.x, 0, 1, NaN), y = num(s.y, 0, 1, NaN)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x: r4(x), y: r4(y), w: r4(num(s.w, 0, 1 - x, 0)), h: r4(num(s.h, 0, 1 - y, 0)) }
}
// The kind's own fields of a brush or range component (base: kind, op, invert); null when unusable.
export function maskKindRead(raw, base) {
  if (raw.kind === MASK_BRUSH) return { ...base, strokes: (Array.isArray(raw.strokes) ? raw.strokes : []).map(maskStrokeRead).filter(Boolean).slice(-MASK_STROKES_MAX) }
  if (raw.kind === 'color') return { ...base, samples: (Array.isArray(raw.samples) ? raw.samples : []).map(sample).filter(Boolean).slice(-MASK_COLOR_SAMPLES_MAX), refine: num(raw.refine, 0, 100, COLOR_REFINE.def) }
  return { ...base, range: band(raw.range, RANGE_DEFAULT[raw.kind]), smooth: num(raw.smooth, 0, 100, RANGE_SMOOTH.def) }
}

// The picture the range masks read: 8-bit sRGB of the Original, the white balance (working-space
// matrix or null) and the global exposure gain, as the develop engine reads it; the last one given
// serves the callers that pass none (the list preview, the generative area).
let lastSource = null
let depthNow = null // { key, a: Uint8Array, w, h } the open picture's depth (0 near .. 255 far after flip)
export const maskSourceOf = (rgba, w, h, wb, exposure) => (rgba ? { rgba, w, h, wb: wb || null, gain: Math.pow(2, exposure || 0) } : null)
export const maskDepthSet = d => { depthNow = d && d.a ? d : null }
export const maskDepthKey = () => (depthNow ? depthNow.key : '')
export const maskNeedsSource = m => m.components.some(k => MASK_RANGES.includes(k.kind))
// What a range plane depends on beyond its own fields (the engine rebuilds the layer when it changes).
export const maskSourceKey = (m, src) => (maskNeedsSource(m) ? [src ? src.w + 'x' + src.h : '', src && src.wb ? src.wb.flat().map(r4).join(',') : '', src ? r4(src.gain) : 1, maskDepthKey()].join('|') : '')

// The mean working-space colour of a sample (a point reads a 5 x 5 px spot), as OkLab.
export function maskSampleLab(src, s) {
  const { rgba, w, h } = src, x0 = Math.floor(s.x * w), y0 = Math.floor(s.y * h)
  const xs = s.w > 0 ? [x0, Math.max(x0 + 1, Math.ceil((s.x + s.w) * w))] : [x0 - 2, x0 + 3], ys = s.h > 0 ? [y0, Math.max(y0 + 1, Math.ceil((s.y + s.h) * h))] : [y0 - 2, y0 + 3]
  const acc = [0, 0, 0]
  let n = 0
  for (let y = Math.max(0, ys[0]); y < Math.min(h, ys[1]); y++) for (let x = Math.max(0, xs[0]); x < Math.min(w, xs[1]); x++) {
    const j = (y * w + x) * 4, lin = [srgbToLinear(rgba[j] / 255), srgbToLinear(rgba[j + 1] / 255), srgbToLinear(rgba[j + 2] / 255)]
    let c = mat3Apply(SRGB_TO_2020, lin)
    if (src.wb) c = mat3Apply(src.wb, c)
    acc[0] += c[0] * src.gain; acc[1] += c[1] * src.gain; acc[2] += c[2] * src.gain; n++
  }
  return maskOkLab(n ? acc.map(v => v / n) : [0, 0, 0])
}
// The perceptual lightness (cube root of linear luminance, OkLab's L axis) of a sample, 0..1: what
// the luminance band reads. The same for the depth plane (0 near .. 1 far).
export function maskSampleValue(kind, src, s) {
  if (kind === 'depth') {
    if (!depthNow) return null
    const d = depthNow, x0 = Math.floor(s.x * d.w), y0 = Math.floor(s.y * d.h), x1 = s.w > 0 ? Math.ceil((s.x + s.w) * d.w) : x0 + 1, y1 = s.h > 0 ? Math.ceil((s.y + s.h) * d.h) : y0 + 1
    let lo = 1, hi = 0
    for (let y = Math.max(0, y0); y < Math.min(d.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(d.w, x1); x++) { const v = 1 - d.a[y * d.w + x] / 255; lo = Math.min(lo, v); hi = Math.max(hi, v) }
    return lo <= hi ? [lo, hi] : null
  }
  if (!src) return null
  const { rgba, w, h } = src, x0 = Math.floor(s.x * w), y0 = Math.floor(s.y * h), x1 = s.w > 0 ? Math.ceil((s.x + s.w) * w) : x0 + 1, y1 = s.h > 0 ? Math.ceil((s.y + s.h) * h) : y0 + 1
  let lo = 1, hi = 0
  for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
    const j = (y * w + x) * 4
    let c = mat3Apply(SRGB_TO_2020, [srgbToLinear(rgba[j] / 255), srgbToLinear(rgba[j + 1] / 255), srgbToLinear(rgba[j + 2] / 255)])
    if (src.wb) c = mat3Apply(src.wb, c)
    const v = Math.cbrt(clamp((0.2627 * c[0] + 0.678 * c[1] + 0.0593 * c[2]) * src.gain, 0, 1))
    lo = Math.min(lo, v); hi = Math.max(hi, v)
  }
  return lo <= hi ? [lo, hi] : null
}

// The weight plane of a brush or range component at w x h (row 0 at the top) into `out`.
export function maskKindPlane(k, w, h, out, src) {
  const s = src || lastSource
  if (src) lastSource = src
  let a = null
  if (k.kind === MASK_BRUSH) a = k.strokes.length ? maskBrushPlane(k.strokes, w, h) : null
  else if (k.kind === 'color') a = s && k.samples.length ? maskRangePlane(1, s, w, h, { labs: k.samples.map(x => maskSampleLab(s, x)), tol: 0.015 + 0.06 * k.refine / 100 }) : null
  else {
    const f = k.smooth / 100 * 0.5, b = [k.range[0], k.range[1], k.range[0] > 0 ? f : 0, k.range[1] < 1 ? f : 0]
    a = k.kind === 'depth' ? (depthNow ? maskRangePlane(2, { ...(s || {}), depth: depthNow }, w, h, { band: b }) : null) : s ? maskRangePlane(0, s, w, h, { band: b }) : null
  }
  if (a) out.set(a); else out.fill(0)
  return out
}

// Where a mask's pin sits (0..1 of the picture): the first component's own point, else the centre
// of its weight (a small plane).
export function maskPinOf(m, plane, pw, ph) {
  const k = m.components[0]
  if (!k) return null
  if (k.kind === 'radial') return k.c
  if (k.kind === 'linear') return [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2]
  if (k.kind === MASK_BRUSH && k.strokes.length) return k.strokes[0].points[0]
  if (!plane) return null
  let sx = 0, sy = 0, s = 0
  for (let y = 0, i = 0; y < ph; y++) for (let x = 0; x < pw; x++, i++) { const v = plane[i]; if (v > 0.5) { sx += v * (x + 0.5); sy += v * (y + 0.5); s += v } }
  return s ? [sx / s / pw, sy / s / ph] : null
}
