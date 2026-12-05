// Color group (process 1): Temp, Tint, Vibrance, Saturation (the basic Color block).
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): the relative white balance of rendered files (ui-egui/src/panels/edit.rs
// rel_to_k; pipeline/src/local.rs wb_matrix_for; color/src/cct.rs temp_tint_to_xy, wb_matrix) and
// vibrance / saturation in OkLab (pipeline/src/colorops.rs ColorOps::apply, chroma-only path).
// The approved reference renders in checks/fixtures/develop are the contract, not that code.
import { SRGB_TO_2020, glslMat3, mat3Apply, mat3Diag, mat3Inv, mat3Mul, srgbToLinear } from '../develop-math.js'

export const COLOR_PROCESS = 1
// Temp and Tint are relative to the picture as rendered (0 = as is), like Lightroom on non-raw files.
export const COLOR_CONTROLS = [
  { id: 'temp', label: 'Temp', min: -100, max: 100, step: 1, unit: '', def: 0, track: 'temp' },
  { id: 'tint', label: 'Tint', min: -100, max: 100, step: 1, unit: '', def: 0, track: 'tint' },
  { id: 'vibrance', label: 'Vibrance', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, unit: '', def: 0 }
]

// --- white balance: CIE xy of a temperature / tint, Bradford adaptation (all f64 on the CPU) ---
const xyz = ([x, y]) => [x / y, 1, (1 - x - y) / y]
const D65 = [0.3127, 0.3290]
// Relative temperature to the source white in Kelvin: a mired shift around 6500 K (= as rendered).
export const relTempKelvin = r => 1e6 / (1e6 / 6500 - r * 0.8)
const TINT_SCALE = 3000, MIN_K = 1667, MAX_K = 25000
function kimXy(t) {
  t = Math.min(MAX_K, Math.max(MIN_K, t))
  const t2 = t * t, t3 = t2 * t
  const x = t <= 4000 ? -0.2661239e9 / t3 - 0.2343589e6 / t2 + 0.8776956e3 / t + 0.179910 : -3.0258469e9 / t3 + 2.1070379e6 / t2 + 0.2226347e3 / t + 0.240390
  const x2 = x * x, x3 = x2 * x
  const y = t <= 2222 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683
    : t <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
      : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483
  return [x, y]
}
const xyToUv = ([x, y]) => { const d = -2 * x + 12 * y + 3; return [4 * x / d, 6 * y / d] }
const uvToXy = (u, v) => { const d = 2 * u - 8 * v + 4; return [3 * u / d, 2 * v / d] }
function locusUv(t) {
  t = Math.max(1000, t)
  if (t >= MIN_K && t <= MAX_K) return xyToUv(kimXy(t))
  const [a, b] = t < MIN_K ? [MIN_K, MIN_K + 50] : [MAX_K - 500, MAX_K]
  const [ua, va] = xyToUv(kimXy(a)), [ub, vb] = xyToUv(kimXy(b))
  const s = (1e6 / t - 1e6 / a) / (1e6 / b - 1e6 / a)
  return [ua + (ub - ua) * s, va + (vb - va) * s]
}
function locusNormal(t) {
  const m = 1e6 / t
  const [u0, v0] = locusUv(1e6 / (m + 1)), [u1, v1] = locusUv(1e6 / Math.max(m - 1, 1))
  const du = u1 - u0, dv = v1 - v0, l = Math.max(Math.hypot(du, dv), 1e-12)
  const nx = -dv / l, ny = du / l
  return ny < 0 ? [-nx, -ny] : [nx, ny]
}
// Source white for temperature `t` (K) and tint (positive = magenta correction of a green source).
export function tempTintXy(t, tint) {
  const [u, v] = locusUv(t), [nu, nv] = locusNormal(t), duv = tint / TINT_SCALE
  return uvToXy(u + nu * duv, v + nv * duv)
}
const BRADFORD = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]]
function bradford(src, dst) {
  if (src[0] === dst[0] && src[1] === dst[1]) return mat3Diag(1, 1, 1)
  const s = mat3Apply(BRADFORD, xyz(src)), d = mat3Apply(BRADFORD, xyz(dst))
  return mat3Mul(mat3Mul(mat3Inv(BRADFORD), mat3Diag(d[0] / s[0], d[1] / s[1], d[2] / s[2])), BRADFORD)
}
// Linear Rec.2020 → XYZ (D65, white Y = 1), from the primaries.
const REC2020_TO_XYZ = (() => {
  const p = [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]].map(xyz)
  const m = [0, 1, 2].map(r => [p[0][r], p[1][r], p[2][r]])
  const s = mat3Apply(mat3Inv(m), xyz(D65))
  return mat3Mul(m, mat3Diag(s[0], s[1], s[2]))
})()
const wbMatrix = src => mat3Mul(mat3Mul(mat3Inv(REC2020_TO_XYZ), bradford(src, D65)), REC2020_TO_XYZ)

// The white-balance matrix on linear Rec.2020 (row-major), or null when the picture keeps its white.
// Adapts from the as-rendered white (6500 K / 0) to the chosen one; neutral luminance is kept.
export function colorWbMatrix(color) {
  if (color.temp === 0 && color.tint === 0) return null
  const t = relTempKelvin(color.temp), tint = color.tint
  if (Math.abs(t - 6500) < 1e-6 && Math.abs(tint) < 1e-6) return null
  const m = mat3Mul(wbMatrix(tempTintXy(t, tint)), mat3Inv(wbMatrix(tempTintXy(6500, 0))))
  const g = mat3Apply(m, [1, 1, 1]), y = g[0] * 0.2627 + g[1] * 0.6780 + g[2] * 0.0593
  return mat3Mul(m, mat3Diag(1 / y, 1 / y, 1 / y)).map(r => r.map(Math.fround))
}

// --- vibrance / saturation in OkLab (Björn Ottosson, 2020) on display-linear Rec.2020 ---
const XYZ_TO_LMS = [[0.8189330101, 0.3618667424, -0.1288597137], [0.0329845436, 0.9293118715, 0.0361456387], [0.0482003018, 0.2643662691, 0.6338517070]]
const LMS_TO_LAB = [[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]]
const TO_LMS = mat3Mul(XYZ_TO_LMS, REC2020_TO_XYZ)
const okLab = rgb => { const l = mat3Apply(TO_LMS, rgb).map(Math.cbrt); return mat3Apply(LMS_TO_LAB, l) }
// The OkLab hue (radians) of the pure sRGB colour at an HSV hue in degrees (LightCraft
// colorops.rs oklch_hue_of_srgb_hue); Grading's wheels use it too.
const hsv = deg => {
  const hp = (((deg % 360) + 360) % 360) / 60, x = 1 - Math.abs((hp % 2) - 1)
  return [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.min(5, Math.floor(hp))]
}
export const okHueOfSrgbHue = deg => { const lab = okLab(mat3Apply(SRGB_TO_2020, hsv(deg).map(srgbToLinear))); return Math.atan2(lab[2], lab[1]) }
// Vibrance protects skin: the hue of HSV 25°.
const SKIN_HUE = okHueOfSrgbHue(25)

export const COLOR_GLSL = `
uniform mat3 uWb; uniform int uWbOn; uniform float uVib, uSat;
const mat3 OK_TO_LMS = ${glslMat3(TO_LMS)}, OK_FROM_LMS = ${glslMat3(mat3Inv(TO_LMS))};
const mat3 OK_TO_LAB = ${glslMat3(LMS_TO_LAB)}, OK_FROM_LAB = ${glslMat3(mat3Inv(LMS_TO_LAB))};
// Scene linear, before exposure: the white balance.
vec3 colorScene(vec3 c) { return uWbOn == 1 ? max(uWb * c, vec3(0.0)) : c; }
float okWrap(float a) { return mod(a + 3.14159265, 6.28318531) - 3.14159265; }
// Display linear, after the tone map: chroma scaled in OkLab, lightness and hue kept.
// lsat / lhue: the masks' local Saturation and Hue (OkLCh radians) at this pixel (LightCraft
// ColorOps::apply: saturation adds to the global one, the hue turns after it).
vec3 colorDisplay(vec3 d, float lsat, float lhue) {
  if (uVib == 0.0 && uSat == 0.0 && lsat == 0.0 && lhue == 0.0) return d;
  vec3 lms = OK_TO_LMS * d;
  vec3 lab = OK_TO_LAB * (sign(lms) * pow(abs(lms), vec3(1.0 / 3.0)));
  float c0 = length(lab.yz), c = c0;
  if (uVib != 0.0) {
    float low = 1.0 - clamp(c / 0.22, 0.0, 1.0), skin = 1.0;
    if (uVib > 0.0 && c0 > 0.0) { float h = okWrap(atan(lab.z, lab.y) - ${SKIN_HUE.toFixed(7)}) / 0.35; skin = 1.0 - 0.6 * exp(-h * h); }
    c *= max(1.0 + uVib * low * low * skin * 1.2, 0.0);
  }
  if (uSat != 0.0 || lsat != 0.0) c *= max(1.0 + uSat + lsat, 0.0);
  if (c0 > 0.0) lab.yz *= c / c0;
  if (lhue != 0.0) { float s = sin(lhue), k = cos(lhue); lab.yz = vec2(lab.y * k - lab.z * s, lab.y * s + lab.z * k); }
  lms = OK_FROM_LAB * lab;
  return OK_FROM_LMS * (lms * lms * lms);
}`

export const colorUniforms = color => ({ uVib: color.vibrance / 100, uSat: color.saturation / 100 })
