// Auto tone (Edit > Adjust > Light > Auto, Ctrl+U): the six Light sliders from the picture's
// luminance histogram, like Lightroom's Auto ("maximize the tonal scale and minimize highlight and
// shadow clipping", Adobe Help, Lightroom Classic "Tone and color"). Exposure and Contrast follow
// RawTherapee's Auto Levels (rtengine/improcfun.cc getAutoExp) in what they read: the clip points
// (RawTherapee's "Clip %", the share of pixels allowed to clip at white and at black), the middle of
// the histogram and its spread. Exposure and Contrast are then solved together against our own
// Light curves (groups/light.js) so the clip points move towards white and black and the median
// towards mid grey; Highlights pull a clipped white point back, Shadows lift a sunken darkest
// eighth, Whites and Blacks set the two ends. Procedures only, no code from RawTherapee.
// The result depends on the picture and its white balance alone: a second press changes nothing.
import { GREY, LUMA_2020, REC2020_TO_SRGB, SRGB_TO_2020, mat3Mul, smoothstep, srgbToLinear } from './develop-math.js'
import { toneOf } from './groups/light.js'

export const AUTO_IDS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']
// RawTherapee's clip for its thumbnails: 0.2 % of the pixels may clip at either end.
export const AUTO_CLIP = 0.002
// Auto reads at most about this many pixels (an even grid over the picture), like white balance.
const AUTO_SAMPLES = 200000
// Where the clip points land (8-bit display values): just inside white and black.
const WHITE_8 = 250, BLACK_8 = 5, MID_8 = 118, CONTRAST_MAX = 60, CONTRAST_COST = 0.05, CLIP_COST = 4, MID_COST = 0.003
// Whites / Blacks: a slider unit must move its clip point by at least this many 8-bit levels, so a
// slider that barely reaches the point stays at 0 instead of running to its end.
const LEVEL_PER_UNIT = 0.05, END_MAX = 60
// Shadows lifts the darkest eighth (pure black left out) to this many stops under mid grey, at most +40.
const SHADOW_FLOOR = -4, SHADOW_MAX = 40, SHADOW_BLACK = srgbToLinear(2 / 255)

// The input of autoTone from 8-bit sRGB RGBA after the white balance `wb` (row-major on linear
// Rec.2020, or null): `y` the scene-linear Rec.2020 luminances, sorted; `hi` / `lo` the white and
// black clip points per channel, like the histogram counts clipping (any channel at 255 / at 0):
// the pixel at the AUTO_CLIP share from the top of its largest channel ({ y, r }: its luminance and
// the ratio of that channel to it, in linear sRGB) and from the bottom of its smallest one.
export function autoToneSamples(rgba, w, h, wb = null) {
  const m = wb ? mat3Mul(wb, SRGB_TO_2020) : SRGB_TO_2020
  const [l0, l1, l2] = [0, 1, 2].map(j => LUMA_2020[0] * m[0][j] + LUMA_2020[1] * m[1][j] + LUMA_2020[2] * m[2][j])
  const o = wb ? mat3Mul(REC2020_TO_SRGB, m) : null
  const lut = new Float64Array(256)
  for (let i = 0; i < 256; i++) lut[i] = srgbToLinear(i / 255)
  const stride = Math.max(1, Math.round(Math.sqrt((w * h) / AUTO_SAMPLES)))
  const cap = Math.ceil(w / stride) * Math.ceil(h / stride)
  const ys = new Float32Array(cap), mx = new Float32Array(cap), mn = new Float32Array(cap)
  let n = 0
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
    const j = (y * w + x) * 4, s0 = lut[rgba[j]], s1 = lut[rgba[j + 1]], s2 = lut[rgba[j + 2]]
    const r = o ? o[0][0] * s0 + o[0][1] * s1 + o[0][2] * s2 : s0, g = o ? o[1][0] * s0 + o[1][1] * s1 + o[1][2] * s2 : s1, b = o ? o[2][0] * s0 + o[2][1] * s1 + o[2][2] * s2 : s2
    ys[n] = Math.max(0, l0 * s0 + l1 * s1 + l2 * s2); mx[n] = Math.max(r, g, b); mn[n] = Math.max(0, Math.min(r, g, b)); n++
  }
  const idx = Uint32Array.from({ length: n }, (_, i) => i)
  const pick = (key, q) => { const s = idx.slice().sort((a, b) => key[a] - key[b]), i = s[Math.min(n - 1, Math.max(0, Math.floor(q * n)))]; return { y: ys[i], r: ys[i] > 1e-9 ? key[i] / ys[i] : 1 } }
  return { y: ys.slice(0, n).sort(), hi: n ? pick(mx, 1 - AUTO_CLIP) : null, lo: n ? pick(mn, AUTO_CLIP) : null }
}

const enc8 = o => 255 * (o <= 0.0031308 ? 12.92 * o : 1.055 * Math.pow(o, 1 / 2.4) - 0.055)
// The local tone term of groups/light.js (lightLocal), with the pixel as its own base.
const localEv = (base, hl, sh) => { const ws = 1 - smoothstep(-4.8, 0.3, base), wh = smoothstep(-1, 2.8, base); return sh * 1.7 * ws * Math.sqrt(ws) + hl * 1.7 * wh }
// The display-linear luminance scene luminance `y` gets under the Light values `light`.
const shownLin = (light, y) => { const base = Math.log2(Math.max(y, 1e-7) / GREY) + light.exposure; return toneOf(light, base + localEv(base, light.highlights / 100, light.shadows / 100)) }
// Its 8-bit display value; with `r`, of the channel `r` times the luminance (clipped at white).
export const autoShown = (light, y, r = 1) => enc8(Math.min(1, r * shownLin(light, y)))
// The whole slider step (-100..100) that brings `at(v)` nearest `target`, each unit costing LEVEL_PER_UNIT.
function fit(at, target) {
  let best = 0, be = Math.abs(at(0) - target)
  for (let v = -END_MAX; v <= END_MAX; v++) { const e = Math.abs(at(v) - target) + LEVEL_PER_UNIT * Math.abs(v); if (e < be - 1e-9) { be = e; best = v } }
  return best
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// The Light values for autoToneSamples `S`; null when there are none.
export function autoTone(S) {
  const Y = S.y, n = Y.length
  if (!n) return null
  let sum = 0
  for (let i = 0; i < n; i++) sum += Y[i]
  const mean = sum / n
  if (!(mean > 1e-6)) return { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 }
  const at = q => Y[clamp(Math.floor(q * n), 0, n - 1)]
  const L = y => Math.log2(Math.max(y, 1e-7))
  // Octiles in stops under white: 12.5 % steps, the last at 93.75 % (getAutoExp).
  const oct = [1, 2, 3, 4, 5, 6, 7].map(k => L(at(k / 8))).concat(L(at(15 / 16)))
  oct.unshift(null) // oct[1..8] = RawTherapee's octile[0..7]
  const o = i => oct[i + 1]
  // The scale is read on luminance (1st..99th percentile, what the eye calls the tonal range); the
  // clip points per channel (what the histogram calls clipping).
  const hiY = Math.max(S.hi.y, 1e-7), hiR = S.hi.r, loY = Math.max(S.lo.y, 1e-7), loR = S.lo.r, ym = at(0.5), ytop = at(0.99), ybot = at(0.01)
  // One tone (no octile spread, getAutoExp's "blackframe"): only the exposure moves.
  let spread = 0
  for (let i = 1; i < 6; i++) spread += (o(i + 1) - o(i)) / Math.max(0.5, i > 2 ? o(i + 1) - o(3) : o(3) - o(i))
  spread /= 5
  // Exposure (0.05 EV) and Contrast (5) together, against the Light curves, as Lightroom words it:
  // the widest tonal scale (white clip point minus black clip point, 8-bit) with neither point past
  // WHITE_8 / BLACK_8 (each level past costs CLIP_COST levels of scale), the median pulled half way
  // to mid grey (the picture keeps its key, like getAutoExp's blend of the mean to grey with the top
  // to white). Contrast costs a little, so the flatter answer wins a tie.
  const zero = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 }
  const midTo = (autoShown(zero, ym) + MID_8) / 2
  const cost = l => {
    const w = autoShown(l, hiY, hiR), b = autoShown(l, loY, loR), m = autoShown(l, ym), tw = autoShown(l, ytop), tb = autoShown(l, ybot)
    return -(Math.min(tw, WHITE_8) - Math.max(tb, BLACK_8)) + CLIP_COST * (Math.max(0, w - WHITE_8) + Math.max(0, BLACK_8 - b)) + MID_COST * (m - midTo) ** 2 + CONTRAST_COST * (Math.abs(l.contrast) + Math.abs(l.whites))
  }
  // Exposure, Contrast and Whites in one search (whites lift the top back after a lower exposure, so
  // a bright picture can spread down): a coarse grid, then a fine one around its best.
  let best = zero, bc = Infinity
  const cMax = spread > 0 ? CONTRAST_MAX : 0, wMax = spread > 0 ? END_MAX : 0
  const scan = (e0, e1, de, c0, c1, dc, w0, w1, dw) => {
    for (let e = e0; e <= e1 + 1e-9; e += de) for (let c = c0; c <= c1; c += dc) for (let w = w0; w <= w1; w += dw) {
      const l = { ...zero, exposure: Math.round(clamp(e, -5, 5) * 100) / 100, contrast: clamp(c, -cMax, cMax), whites: clamp(w, -wMax, wMax) }, v = cost(l)
      if (v < bc - 1e-9) { bc = v; best = l }
    }
  }
  scan(-5, 5, 0.1, -cMax, cMax, 10, -wMax, wMax, 10)
  scan(best.exposure - 0.1, best.exposure + 0.1, 0.05, best.contrast - 10, best.contrast + 10, 5, best.whites - 10, best.whites + 10, 5)
  const exposure = best.exposure, contrast = best.contrast, gain = Math.pow(2, exposure)
  // Highlights: the white clip point back to white when the exposure pushed it over.
  const yHi = hiY * hiR * gain
  let highlights = 0
  if (yHi > 1) highlights = clamp(Math.round(100 * -Math.log2(yHi) / (1.7 * Math.max(0.05, smoothstep(-1, 2.8, Math.log2(yHi / GREY))))), -100, 0)
  // Shadows: the darkest eighth (pure black left out) up to SHADOW_FLOOR stops under grey.
  let first = 0
  while (first < n && Y[first] < SHADOW_BLACK) first++
  let shadows = 0
  if (first < n) {
    const lo = Math.log2(Math.max(Y[first + Math.floor((n - first) / 8)] * gain, 1e-7) / GREY)
    if (lo < SHADOW_FLOOR) { const ws = 1 - smoothstep(-4.8, 0.3, lo); shadows = clamp(Math.round(100 * (SHADOW_FLOOR - lo) / (1.7 * Math.max(0.05, ws * Math.sqrt(ws)))), 0, SHADOW_MAX) }
  }
  // Whites and Blacks: the clip points to just inside white and black (the tonal scale's ends).
  const whites = best.whites
  const light = { exposure, contrast, highlights, shadows, whites, blacks: 0 }
  const blacks = fit(v => autoShown({ ...light, whites, blacks: v }, loY, loR), BLACK_8)
  return { exposure: exposure + 0, contrast, highlights: highlights + 0, shadows, whites: whites + 0, blacks: blacks + 0 }
}
