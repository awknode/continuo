// Masks (Edit > Masks): local adjustments in a soft area of the picture, like Lightroom's masks.
// A mask is vectors, never pixels: components combined in order (add = max, subtract = a·(1−c),
// intersect = a·c; each may be inverted), then the mask's own invert; Amount (0–200 %) scales its
// weight. Positions are 0..1 of the picture, radii a fraction of its long edge, so one mask fits
// every resolution. The engine adds Σ weight · local value to the global controls per pixel in one
// pass (no blending of per-mask renders). Formulas: LightCraft 0da998f masks.rs / finish.rs, AI shapes
// f34c7a8 (MIT/Apache).
import { smoothstep } from './develop-math.js'
import { gaussian, growPlane, resize } from './develop-planes.js'
import { segReady, segSample } from './mask-segs.js'
import { MASK_GPU_KINDS, maskKindPlane, maskKindRead, maskSourceKey } from './mask-kinds.js'

export const MASK_PROCESS = 1
export const MASK_MAX = 8
export const MASK_COMPONENTS_MAX = 8
// Drawn shapes are vectors; AI shapes are a model's segmentation, kept by sha (mask-segs.js) with
// what asked for it (points, box, words), so a lost segmentation can be found again the same way.
export const MASK_DRAWN = ['linear', 'radial', 'brush']
export const MASK_AI = ['subject', 'background', 'sky', 'object', 'words']
// Range masks (Lightroom's Color / Luminance / Depth Range): a band of the picture's own values.
export const MASK_RANGE = ['color', 'luminance', 'depth']
export const MASK_KINDS = [...MASK_DRAWN, ...MASK_AI, ...MASK_RANGE]
export const MASK_OPS = ['add', 'subtract', 'intersect']
export const MASK_KIND_LABEL = { linear: 'Linear Gradient', radial: 'Radial Gradient', brush: 'Brush', color: 'Color Range', luminance: 'Luminance Range', depth: 'Depth Range', subject: 'Subject', background: 'Background', sky: 'Sky', object: 'Object', words: 'Words' }
export const maskIsAi = k => MASK_AI.includes(k.kind)
// Edge of an AI shape: below 0 harder (up to 8x the logit), above 0 feathered (up to 2 % of the
// long edge). Refine Edge (whole mask): a guided filter on log luminance, window up to 4 % of the
// long edge (LightCraft f34c7a8 pipeline/src/masks.rs).
export const MASK_EDGE = { id: 'edge', label: 'Edge', min: -100, max: 100, step: 1, def: 0 }
// Grow of an AI shape: moves its outline out (up to 3 % of the long edge) or in, before Edge.
export const MASK_GROW = { id: 'grow', label: 'Grow', min: -100, max: 100, step: 1, def: 0 }
export const MASK_REFINE = { id: 'refine', label: 'Refine Edge', min: 0, max: 100, step: 1, def: 0 }
export const MASK_POINTS_MAX = 16
export const MASK_WORDS_MAX = 120
// The sliders inside a mask (Lightroom's local adjustments), our ids and ranges.
export const MASK_LOCAL = [
  { id: 'temp', label: 'Temp', min: -100, max: 100, step: 1, def: 0, track: 'temp' },
  { id: 'tint', label: 'Tint', min: -100, max: 100, step: 1, def: 0, track: 'tint' },
  { id: 'exposure', label: 'Exposure', min: -4, max: 4, step: 0.01, def: 0 },
  { id: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, def: 0 },
  { id: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, def: 0 },
  { id: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, def: 0 },
  { id: 'whites', label: 'Whites', min: -100, max: 100, step: 1, def: 0 },
  { id: 'blacks', label: 'Blacks', min: -100, max: 100, step: 1, def: 0 },
  { id: 'texture', label: 'Texture', min: -100, max: 100, step: 1, def: 0 },
  { id: 'clarity', label: 'Clarity', min: -100, max: 100, step: 1, def: 0 },
  { id: 'dehaze', label: 'Dehaze', min: -100, max: 100, step: 1, def: 0 },
  { id: 'hue', label: 'Hue', min: -100, max: 100, step: 1, def: 0 },
  { id: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, def: 0 }
]
export const MASK_AMOUNT = { id: 'amount', label: 'Amount', min: 0, max: 200, step: 1, def: 100 }
// Geometry bounds: gradients may reach past the picture; radii up to twice the long edge.
const POS = [-1, 2], RADIUS = [0.002, 2], ANGLE = [-180, 180], FEATHER = [0, 100]

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v, [lo, hi], def) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : def }
const point = (v, def) => (Array.isArray(v) && v.length === 2 ? [num(v[0], POS, def[0]), num(v[1], POS, def[1])] : def)
export const maskLocalDefault = () => Object.fromEntries(MASK_LOCAL.map(c => [c.id, c.def]))

// One component, read safely; null when it is not a known shape.
export function maskComponentRead(raw) {
  if (!raw || typeof raw !== 'object' || !MASK_KINDS.includes(raw.kind)) return null
  const base = { kind: raw.kind, op: MASK_OPS.includes(raw.op) ? raw.op : 'add', invert: raw.invert === true }
  if (MASK_AI.includes(raw.kind)) {
    // seg: the stored segmentation (sha256); segFor: the request it answers (maskAiKey). A changed
    // request keeps the old plane on screen until the new one is found.
    const ai = { ...base, grow: num(raw.grow, [MASK_GROW.min, MASK_GROW.max], 0), edge: num(raw.edge, [MASK_EDGE.min, MASK_EDGE.max], 0), seg: typeof raw.seg === 'string' && /^[0-9a-f]{64}$/.test(raw.seg) ? raw.seg : null,
      segFor: typeof raw.segFor === 'string' && /^[0-9a-f]{8}$/.test(raw.segFor) ? raw.segFor : null }
    if (raw.kind === 'object') {
      const pts = (Array.isArray(raw.points) ? raw.points : []).filter(p => p && typeof p === 'object').slice(0, MASK_POINTS_MAX)
        .map(p => ({ x: num(p.x, [0, 1], 0.5), y: num(p.y, [0, 1], 0.5), label: p.label === 0 ? 0 : 1 }))
      const b = Array.isArray(raw.box) && raw.box.length === 4 ? raw.box.map(v => num(v, [0, 1], 0)) : null
      const box = b && b[2] > 0.002 && b[3] > 0.002 ? [b[0], b[1], Math.min(b[2], 1 - b[0]), Math.min(b[3], 1 - b[1])] : null
      if (!box && !pts.some(p => p.label === 1)) return null
      return box ? { ...ai, box } : { ...ai, points: pts }
    }
    if (raw.kind === 'words') {
      const text = typeof raw.text === 'string' ? raw.text.split(/\s+/).join(' ').trim().slice(0, MASK_WORDS_MAX) : ''
      return text ? { ...ai, text } : null
    }
    return ai
  }
  if (MASK_GPU_KINDS.includes(raw.kind)) return maskKindRead(raw, base)
  if (raw.kind === 'linear') return { ...base, a: point(raw.a, [0.5, 0.25]), b: point(raw.b, [0.5, 0.75]) }
  return { ...base, c: point(raw.c, [0.5, 0.5]), rx: num(raw.rx, RADIUS, 0.2), ry: num(raw.ry, RADIUS, 0.2), angle: num(raw.angle, ANGLE, 0), feather: num(raw.feather, FEATHER, 50) }
}
// One mask, read safely (unknown keys dropped, numbers clamped); null without an id.
export function maskRead(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.id) || raw.id < 1) return null
  const local = maskLocalDefault()
  if (raw.local && typeof raw.local === 'object') for (const c of MASK_LOCAL) { const v = Number(raw.local[c.id]); if (Number.isFinite(v)) local[c.id] = clamp(v, c.min, c.max) }
  const components = (Array.isArray(raw.components) ? raw.components : []).map(maskComponentRead).filter(Boolean).slice(0, MASK_COMPONENTS_MAX)
  return {
    id: raw.id, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : `Mask ${raw.id}`,
    on: raw.on !== false, invert: raw.invert === true, amount: num(raw.amount, [MASK_AMOUNT.min, MASK_AMOUNT.max], MASK_AMOUNT.def),
    refine: num(raw.refine, [MASK_REFINE.min, MASK_REFINE.max], 0), components, local
  }
}
export const masksRead = raw => {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).map(maskRead).filter(m => m && !seen.has(m.id) && seen.add(m.id)).slice(0, MASK_MAX)
}
export const maskLocalNeutral = m => MASK_LOCAL.every(c => m.local[c.id] === c.def)
// A mask draws when it is on, has a shape, a weight and a local value.
export const maskDraws = m => m.on && m.components.length > 0 && m.amount > 0 && !maskLocalNeutral(m)
export const masksDraw = masks => (masks || []).filter(maskDraws).slice(0, MASK_MAX)
export const maskNextId = masks => (masks || []).reduce((n, m) => Math.max(n, m.id), 0) + 1
// The changed local controls of a mask, in panel order.
export const maskChanged = m => MASK_LOCAL.filter(c => m.local[c.id] !== c.def)
// What decides the weight plane (amount is applied by the engine, so dragging it is free).
// AI shapes add whether their segmentation is loaded, so the plane is rebuilt when it arrives.
export const maskShapeKey = (m, src = null) => JSON.stringify([m.invert, m.refine, m.components, m.components.map(k => (k.seg ? segReady(k.seg) : 0)), maskSourceKey(m, src)])
// What an AI component asks the model (picture-size free), as a short key: Subject and Background
// share one answer, Sky is the words "sky".
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 } return h.toString(16).padStart(8, '0') }
const r4 = v => Math.round(v * 1e4) / 1e4
export const maskAiKey = k => fnv(JSON.stringify(k.kind === 'subject' || k.kind === 'background' ? ['subject'] : k.kind === 'sky' ? ['words', 'sky'] : k.kind === 'words' ? ['words', k.text]
  : k.box ? ['box', k.box.map(r4)] : ['points', k.points.map(p => [r4(p.x), r4(p.y), p.label])]))
export const maskAiFound = k => Boolean(k.seg) && k.segFor === maskAiKey(k)
// The mask job that finds an AI component on a w x h picture (studio.image-mask-job/1 fields).
// Background asks for the subject (its plane is the subject's, inverted).
export function maskAiRequest(k, w, h) {
  if (k.kind === 'subject' || k.kind === 'background') return { mode: 'background' }
  if (k.kind === 'sky') return { mode: 'text', text: 'sky' }
  if (k.kind === 'words') return { mode: 'text', text: k.text }
  if (k.box) {
    const x = Math.min(Math.round(k.box[0] * w), w - 2), y = Math.min(Math.round(k.box[1] * h), h - 2)
    return { mode: 'box', box: [x, y, Math.max(2, Math.min(Math.round(k.box[2] * w), w - x)), Math.max(2, Math.min(Math.round(k.box[3] * h), h - y))] }
  }
  return { mode: 'points', points: k.points.map(p => ({ x: Math.min(w - 1, Math.max(0, Math.floor(p.x * w))), y: Math.min(h - 1, Math.max(0, Math.floor(p.y * h))), label: p.label })) }
}
// The segmentations a mask list names (to load them when a picture opens).
export const masksSegs = masks => [...new Set((masks || []).flatMap(m => m.components.map(k => k.seg).filter(Boolean)))]

// The weight of one component at every pixel centre, row 0 at the top. Pixel centres are in long-edge
// units like LightCraft's (x + 0.5) / long, so a mask is the same at any resolution.
function componentPlane(k, w, h, out, src) {
  const L = Math.max(w, h)
  if (MASK_GPU_KINDS.includes(k.kind)) maskKindPlane(k, w, h, out, src)
  else if (MASK_AI.includes(k.kind)) {
    // Not found yet (or lost): nothing selected, like LightCraft's uncomputed Object.
    if (!segSample(k.seg, w, h, out)) { out.fill(0); return out }
    if (k.kind === 'background') for (let i = 0; i < out.length; i++) out[i] = 1 - out[i]
    if (k.grow) out.set(growPlane(out, w, h, k.grow / 100 * 0.03 * L))
    if (k.edge < 0) {
      const gain = 1 - 7 * k.edge / 100
      for (let i = 0; i < out.length; i++) { const a = Math.min(Math.max(out[i], 1 / 512), 1 - 1 / 512), l = Math.log(a / (1 - a)); out[i] = 1 / (1 + Math.exp(-l * gain)) }
    } else if (k.edge > 0) out.set(gaussian(out, w, h, k.edge / 100 * 0.02 * L))
  } else if (k.kind === 'linear') {
    const ax = k.a[0] * w / L, ay = k.a[1] * h / L, dx = k.b[0] * w / L - ax, dy = k.b[1] * h / L - ay
    const len2 = Math.max(dx * dx + dy * dy, 1e-12)
    for (let y = 0, i = 0; y < h; y++) {
      const py = (y + 0.5) / L - ay
      for (let x = 0; x < w; x++, i++) out[i] = 1 - smoothstep(0, 1, (((x + 0.5) / L - ax) * dx + py * dy) / len2)
    }
  } else {
    const cx = k.c[0] * w / L, cy = k.c[1] * h / L, rad = -k.angle * Math.PI / 180, s = Math.sin(rad), co = Math.cos(rad)
    const rx = Math.max(k.rx, 1e-6), ry = Math.max(k.ry, 1e-6), e0 = 1 - Math.max(clamp(k.feather / 100, 0, 1), 0.01)
    for (let y = 0, i = 0; y < h; y++) {
      const dy = (y + 0.5) / L - cy
      for (let x = 0; x < w; x++, i++) {
        const dx = (x + 0.5) / L - cx, u = (dx * co - dy * s) / rx, v = (dx * s + dy * co) / ry
        out[i] = 1 - smoothstep(e0, 1, Math.sqrt(u * u + v * v))
      }
    }
  }
  if (k.invert) for (let i = 0; i < out.length; i++) out[i] = 1 - out[i]
  return out
}

// The weight plane of mask `m` (before Amount): its components combined, Refine Edge (needs
// `logL()`, log luminance of the picture at w x h), then inverted. `src` (mask-kinds.js maskSourceOf):
// the picture the range components read; without it the last one given.
export function maskPlane(m, w, h, logL = null, src = null) {
  const alpha = new Float32Array(w * h), c = new Float32Array(w * h)
  let first = true
  for (const k of m.components) {
    componentPlane(k, w, h, c, src)
    if (first && k.op !== 'intersect') alpha.set(c)
    else if (k.op === 'add') { for (let i = 0; i < alpha.length; i++) if (c[i] > alpha[i]) alpha[i] = c[i] }
    else if (k.op === 'subtract') { for (let i = 0; i < alpha.length; i++) alpha[i] *= 1 - c[i] }
    else for (let i = 0; i < alpha.length; i++) alpha[i] *= c[i]
    first = false
  }
  if (m.refine > 0 && logL) {
    const g = logL(), k = Math.min(m.refine / 100, 1), sigma = Math.max(0.04 * Math.max(w, h) * k, 1), q = guidedCross(g, alpha, w, h, sigma, 0.02), t = Math.sqrt(k)
    for (let i = 0; i < alpha.length; i++) alpha[i] += (q[i] - alpha[i]) * t
  }
  if (m.invert) for (let i = 0; i < alpha.length; i++) alpha[i] = 1 - alpha[i]
  return alpha
}

// Guided filter of `p` steered by `guide` (He et al.), clamped to 0..1: p's edges snap to the guide's.
// Fast guided filter (He & Sun 2015): a and b are smooth, so they are found at most GUIDED_EDGE px on
// the long side (the window stays >= 2 px there) and applied to the full-size guide.
const GUIDED_EDGE = 640
export function guidedCross(guide, p, w, h, sigma, eps) {
  const s = Math.min(Math.max(w, h) / GUIDED_EDGE, sigma / 2)
  if (s > 1.5) {
    const lw = Math.max(1, Math.round(w / s)), lh = Math.max(1, Math.round(h / s))
    const [a, b] = guidedAB(resize(guide, w, h, lw, lh, 'box'), resize(p, w, h, lw, lh, 'box'), lw, lh, sigma * lw / w, eps)
    const A = resize(a, lw, lh, w, h, 'linear'), B = resize(b, lw, lh, w, h, 'linear'), q = new Float32Array(p.length)
    for (let i = 0; i < q.length; i++) q[i] = Math.min(Math.max(A[i] * guide[i] + B[i], 0), 1)
    return q
  }
  const [ma, mb] = guidedAB(guide, p, w, h, sigma, eps), q = new Float32Array(p.length)
  for (let i = 0; i < q.length; i++) q[i] = Math.min(Math.max(ma[i] * guide[i] + mb[i], 0), 1)
  return q
}
// The smoothed linear coefficients (mean a, mean b) of the guided filter.
function guidedAB(guide, p, w, h, sigma, eps) {
  const n = p.length, gp = new Float32Array(n), gg = new Float32Array(n)
  for (let i = 0; i < n; i++) { gp[i] = guide[i] * p[i]; gg[i] = guide[i] * guide[i] }
  const mi = gaussian(guide, w, h, sigma), mp = gaussian(p, w, h, sigma), cip = gaussian(gp, w, h, sigma), cii = gaussian(gg, w, h, sigma)
  const a = new Float32Array(n), b = new Float32Array(n)
  for (let i = 0; i < n; i++) { const v = Math.max(cii[i] - mi[i] * mi[i], 0), k = (cip[i] - mi[i] * mp[i]) / (v + eps); a[i] = k; b[i] = mp[i] - k * mi[i] }
  return [gaussian(a, w, h, sigma), gaussian(b, w, h, sigma)]
}

// The per-pixel terms of a mask as the engine sums them (LightCraft mask_terms), Amount folded in:
// [exposure EV, temp, tint, contrast], [highlights, shadows, whites, blacks],
// [texture, clarity, dehaze, saturation], [hue (OkLCh radians), 0, 0, 0].
export function maskTerms(m) {
  const j = m.local, a = m.amount / 100
  return [j.exposure, j.temp / 100, j.tint / 100, j.contrast / 100, j.highlights / 100, j.shadows / 100, j.whites / 100, j.blacks / 100,
    j.texture / 100, j.clarity / 100, j.dehaze / 100, j.saturation / 100, j.hue / 100 * 0.6, 0, 0, 0].map(v => v * a)
}
// Which shared planes the drawn masks need (the engine builds each once per source).
export const masksNeed = masks => ({
  base: masks.some(m => m.local.highlights !== 0 || m.local.shadows !== 0),
  clarity: masks.some(m => m.local.clarity !== 0),
  texture: masks.some(m => m.local.texture !== 0),
  dark: masks.some(m => m.local.dehaze !== 0)
})

// GLSL: the summed local terms at pixel `p` (uMasks layer i = mask i of the drawn list).
export const MASKS_GLSL = `
uniform highp sampler2DArray uMasks; uniform int uMkN; uniform vec4 uMkT[${MASK_MAX * 4}];
vec4 mk0, mk1, mk2, mk3;
void masksSum(ivec2 p) {
  mk0 = vec4(0.0); mk1 = vec4(0.0); mk2 = vec4(0.0); mk3 = vec4(0.0);
  for (int i = 0; i < ${MASK_MAX}; i++) {
    if (i >= uMkN) break;
    float a = texelFetch(uMasks, ivec3(p, i), 0).r;
    if (a <= 0.0) continue;
    mk0 += a * uMkT[i * 4]; mk1 += a * uMkT[i * 4 + 1]; mk2 += a * uMkT[i * 4 + 2]; mk3 += a * uMkT[i * 4 + 3];
  }
}`
