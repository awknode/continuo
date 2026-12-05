// Targeted adjustment (Lightroom's Targeted Adjustment tool, Capture One's curve point picker):
// the pure math shared by the drag on the picture and the agent action `targeted_adjust`, so both
// give the same develop values for the same pixel and amount.
//
// Units of `amount` (the agent's and the drag's): one CSS px of vertical drag is 1; up is positive.
// Tone Curve: 1 = one 8-bit output level (the point's output rises by amount / 255).
import { LUMA_SRGB } from '../develop-math.js'
import { CURVE_POINTS_MAX, curveBase, curvePointsIdentity, lutEval, monotoneCurve, pointLut } from '../groups/curve.js'

export const TAT_AMOUNT_MAX = 255
// A point this close (in input, 0..1) to the sampled value is moved instead of adding one (6 / 255).
export const TAT_CURVE_NEAR = 6 / 255
const clamp01 = v => Math.min(1, Math.max(0, v))
const STRAIGHT = [[0, 0], [1, 1]]

// The input of `channel`'s point curve for a pixel whose encoded r, g, b (`rgb`, 0..1) enter the
// curve stage: the curve stage applies the parametric regions, then the RGB point curve, then the
// channel's (curve.js curveTable), so Red reads after RGB and RGB after the regions; RGB takes the
// Rec. 709 luma of the three channels.
export function tatCurveInput(curve, channel, rgb) {
  const parametric = curve.highlights !== 0 || curve.lights !== 0 || curve.darks !== 0 || curve.shadows !== 0
  const base = parametric ? curveBase(curve) : null
  const b = rgb.map(v => (base ? lutEval(base, v) : clamp01(v)))
  if (channel === 'master') return clamp01(b[0] * LUMA_SRGB[0] + b[1] * LUMA_SRGB[1] + b[2] * LUMA_SRGB[2])
  const k = channel === 'red' ? 0 : channel === 'green' ? 1 : 2
  return curvePointsIdentity(curve.master) ? b[k] : lutEval(pointLut(curve.master), b[k])
}

// The point list after a targeted drag of `amount` at `input` on `pts` (a stored list; [] = straight):
// the nearest point within TAT_CURVE_NEAR moves (its input stays), else a point is added on the
// curve at `input` and moves; its output rises by amount / 255. Null when nothing can change (16 points).
export function tatCurvePoints(pts, input, amount) {
  const list = (curvePointsIdentity(pts) ? STRAIGHT : pts).map(p => p.slice())
  let i = -1, best = TAT_CURVE_NEAR
  list.forEach(([x], k) => { const d = Math.abs(x - input); if (d <= best) { best = d; i = k } })
  let added = false
  if (i < 0) {
    if (list.length >= CURVE_POINTS_MAX) return null
    list.push([input, clamp01(monotoneCurve(list)(input))]); list.sort((a, b) => a[0] - b[0])
    i = list.findIndex(p => p[0] === input); added = true
  }
  list[i] = [list[i][0], clamp01(list[i][1] + amount / 255)]
  return { points: list, index: i, added }
}

// Color Mixer: `bands` = [[band id, weight], [band id, weight]] of the sampled pixel, exactly the
// two neighbouring bands and raised-cosine weights the mixer blends it with (tat-probe.js). Each band's
// `field` (Hue, Sat or Lum) moves by amount x its weight (one unit = one slider step), clamped.
export function tatMixerValues(mixer, bands, field, amount) {
  return bands.map(([band, weight]) => {
    const id = `${band}${field}`
    return { band, id, weight, value: Math.min(100, Math.max(-100, mixer[id] + Math.round(amount * weight))) }
  })
}
