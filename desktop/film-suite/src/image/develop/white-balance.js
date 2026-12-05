// White balance read from the picture (Edit > Adjust > Color): the picker, Auto and As Shot.
// Temp and Tint stay relative to the picture as rendered (groups/color.js). These find the values
// whose white-balance matrix makes a sample neutral (R = G = B in linear Rec.2020): the method of
// darktable's "from image area" and RawTherapee's spot white balance; Auto is the "RGB grey"
// (grey world) estimate over the unclipped pixels. Procedures only, no code from either.
import { SRGB_TO_2020, mat3Apply, srgbToLinear } from './develop-math.js'
import { colorWbMatrix } from './groups/color.js'

const LUT = (() => { const t = new Float64Array(256); for (let i = 0; i < 256; i++) t[i] = srgbToLinear(i / 255); return t })()
// A sample with a channel at or above CLIP (linear, about sRGB 251) is blown out: its colour is
// not the light's. Below DARK (luminance) it is noise. Neither takes part.
const CLIP = 0.97, DARK = 0.003
// Light-source presets (Color > WB): RawTherapee offers them for every file and takes a non-raw one
// as rendered for D65 (rtengine/procparams.cc, stdimagesource.cc); Lightroom and Capture One only for
// raw. Each is the relative Temp of its Kelvin from the 6500 K render (the inverse of relTempKelvin,
// groups/color.js) with Tint 0, in Lightroom's order. Tungsten (2856 K) and Fluorescent need Temp
// beyond -100 and are not offered.
export const wbPresetTemp = k => Math.round((1e6 / 6500 - 1e6 / k) / 0.8)
export const WB_PRESETS = [['daylight', 'Daylight', 5300], ['cloudy', 'Cloudy', 6200], ['shade', 'Shade', 7600], ['flash', 'Flash', 5500]]
  .map(([id, label, kelvin]) => ({ id, label, kelvin, temp: wbPresetTemp(kelvin), tint: 0 }))
// A click averages (2 R + 1)^2 pixels, like the spot size of the raw developers.
export const WB_PICK_RADIUS = 2
// Auto reads at most about this many pixels (an even grid over the picture).
const AUTO_SAMPLES = 200000

function meanOf(rgba, w, h, x0, y0, x1, y1, stride) {
  const [[a0, a1, a2], [b0, b1, b2], [c0, c1, c2]] = SRGB_TO_2020
  let r = 0, g = 0, b = 0, n = 0
  for (let y = y0; y < y1; y += stride) for (let x = x0; x < x1; x += stride) {
    const j = (y * w + x) * 4, s0 = LUT[rgba[j]], s1 = LUT[rgba[j + 1]], s2 = LUT[rgba[j + 2]]
    if (Math.max(s0, s1, s2) >= CLIP) continue
    const R = a0 * s0 + a1 * s1 + a2 * s2, G = b0 * s0 + b1 * s1 + b2 * s2, B = c0 * s0 + c1 * s1 + c2 * s2
    if (0.2627 * R + 0.678 * G + 0.0593 * B < DARK) continue
    r += R; g += G; b += B; n++
  }
  return n ? { rgb: [r / n, g / n, b / n], n } : null
}

// How far from neutral `rgb` is after Temp `t` / Tint `n`: squared log ratios to green.
function cast(rgb, t, n) {
  const m = colorWbMatrix({ temp: t, tint: n }), v = m ? mat3Apply(m, rgb) : rgb
  if (!(v[0] > 0 && v[1] > 0 && v[2] > 0)) return Infinity
  const a = Math.log(v[0] / v[1]), c = Math.log(v[2] / v[1])
  return a * a + c * c
}

// The whole-step Temp / Tint (-100..100) that make linear Rec.2020 `rgb` neutral: a coarse grid,
// then two finer ones around the best. `clamped`: the spot needs more than the controls reach.
export function wbSolve(rgb) {
  let best = [0, 0], be = cast(rgb, 0, 0)
  const scan = (ct, cn, span, step) => {
    for (let t = ct - span; t <= ct + span; t += step) for (let n = cn - span; n <= cn + span; n += step) {
      if (t < -100 || t > 100 || n < -100 || n > 100) continue
      const e = cast(rgb, t, n)
      if (e < be) { be = e; best = [t, n] }
    }
  }
  scan(0, 0, 100, 10); scan(best[0], best[1], 10, 2); scan(best[0], best[1], 2, 1)
  const edge = Math.abs(best[0]) === 100 || Math.abs(best[1]) === 100
  return { temp: best[0] + 0, tint: best[1] + 0, clamped: edge && be > 1e-4 }
}

// The picker: Temp / Tint that make the pixels in `box` ([x, y, w, h] in picture px, clipped to
// the picture) neutral; null when every pixel there is blown out or black.
export function wbPick(rgba, w, h, box) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(box[0]))), y0 = Math.max(0, Math.min(h - 1, Math.floor(box[1])))
  const x1 = Math.max(x0 + 1, Math.min(w, Math.ceil(box[0] + box[2]))), y1 = Math.max(y0 + 1, Math.min(h, Math.ceil(box[1] + box[3])))
  const m = meanOf(rgba, w, h, x0, y0, x1, y1, 1)
  return m ? wbSolve(m.rgb) : null
}

// The click's box: the spot of WB_PICK_RADIUS around the pixel.
export const wbSpot = (x, y) => [x - WB_PICK_RADIUS, y - WB_PICK_RADIUS, 2 * WB_PICK_RADIUS + 1, 2 * WB_PICK_RADIUS + 1]

// Auto: the mean of the unclipped pixels made neutral (grey world); null for an empty picture.
export function wbAuto(rgba, w, h) {
  const stride = Math.max(1, Math.round(Math.sqrt((w * h) / AUTO_SAMPLES)))
  const m = meanOf(rgba, w, h, 0, 0, w, h, stride)
  return m ? wbSolve(m.rgb) : null
}
