// Colour constants of the develop engine. Working space: linear Rec.2020 (D65).
export const GREY = 0.18
export const LUMA_2020 = [0.2627, 0.678, 0.0593]
export const LUMA_SRGB = [0.2126, 0.7152, 0.0722]
// Row-major 3×3: linear sRGB → linear Rec.2020, and back.
export const SRGB_TO_2020 = [[0.627403895934699, 0.32928303837788375, 0.043313065687417274], [0.06909728935823199, 0.919540395075459, 0.011362315566309154], [0.016391438875150228, 0.08801330787722578, 0.895595253247624]]
export const REC2020_TO_SRGB = [[1.660491, -0.5876411, -0.07284986], [-0.12455048, 1.1328999, -0.008349422], [-0.018150764, -0.1005789, 1.1187297]]
export const srgbToLinear = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
export const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
// Row-major 3×3 helpers (f64) and the GLSL literal of one (GLSL mat3 is column-major).
export const mat3Mul = (a, b) => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]))
export const mat3Apply = (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
export const mat3Diag = (a, b, c) => [[a, 0, 0], [0, b, 0], [0, 0, c]]
export function mat3Inv(m) {
  const [[a, b, c], [d, e, f], [g, h, k]] = m
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g), i = 1 / det
  return [[(e * k - f * h) * i, (c * h - b * k) * i, (b * f - c * e) * i], [(f * g - d * k) * i, (a * k - c * g) * i, (c * d - a * f) * i], [(d * h - e * g) * i, (b * g - a * h) * i, (a * e - b * d) * i]]
}
export const glslMat3 = m => `mat3(${[0, 1, 2].flatMap(c => [0, 1, 2].map(r => m[r][c].toPrecision(9))).join(', ')})`

// log2 of Rec.2020 luminance over grey for 8-bit sRGB RGBA pixels (the base planes' input).
// `wb` (optional, row-major on linear Rec.2020): the white balance the planes are built after.
export function logLuminance(rgba, w, h, wb = null) {
  const dec = new Float64Array(256)
  for (let i = 0; i < 256; i++) dec[i] = Math.fround(srgbToLinear(i / 255))
  const out = new Float32Array(w * h)
  if (!wb) {
    // Rec.2020 luminance of an sRGB-linear colour: LUMA_2020 · SRGB_TO_2020, one row.
    const ly = [0, 1, 2].map(j => LUMA_2020[0] * SRGB_TO_2020[0][j] + LUMA_2020[1] * SRGB_TO_2020[1][j] + LUMA_2020[2] * SRGB_TO_2020[2][j])
    for (let i = 0, j = 0; i < out.length; i++, j += 4) {
      const y = ly[0] * dec[rgba[j]] + ly[1] * dec[rgba[j + 1]] + ly[2] * dec[rgba[j + 2]]
      out[i] = Math.log2(Math.max(y, 1e-7) / GREY)
    }
    return out
  }
  const lin = linearRec2020(rgba, w, h, wb)
  for (let i = 0, j = 0; i < out.length; i++, j += 3) {
    const y = LUMA_2020[0] * lin[j] + LUMA_2020[1] * lin[j + 1] + LUMA_2020[2] * lin[j + 2]
    out[i] = Math.log2(Math.max(y, 1e-7) / GREY)
  }
  return out
}

// log2 of Rec.2020 luminance over grey for linear Rec.2020 RGB (3 floats per pixel).
export function logLuminanceLinear(lin, w, h) {
  const out = new Float32Array(w * h)
  for (let i = 0, j = 0; i < out.length; i++, j += 3) out[i] = Math.log2(Math.max(LUMA_2020[0] * lin[j] + LUMA_2020[1] * lin[j + 1] + LUMA_2020[2] * lin[j + 2], 1e-7) / GREY)
  return out
}

// Linear Rec.2020 RGB (3 floats per pixel) of 8-bit sRGB RGBA, after the optional white balance
// `wb` (row-major), negatives clipped: the input of the dehaze dark channel.
export function linearRec2020(rgba, w, h, wb = null) {
  const dec = new Float64Array(256)
  for (let i = 0; i < 256; i++) dec[i] = Math.fround(srgbToLinear(i / 255))
  const out = new Float32Array(w * h * 3), f = Math.fround
  // Same arithmetic as mat3Apply (double sums, rounded to float per component), unrolled: no
  // per-pixel arrays, so a white-balance step on a large picture stays interactive.
  const [[a0, a1, a2], [b0, b1, b2], [c0, c1, c2]] = SRGB_TO_2020
  const [[p0, p1, p2], [q0, q1, q2], [r0, r1, r2]] = wb || [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let i = 0, j = 0; j < w * h * 4; i += 3, j += 4) {
    const s0 = dec[rgba[j]], s1 = dec[rgba[j + 1]], s2 = dec[rgba[j + 2]]
    const x = f(a0 * s0 + a1 * s1 + a2 * s2), y = f(b0 * s0 + b1 * s1 + b2 * s2), z = f(c0 * s0 + c1 * s1 + c2 * s2)
    if (wb) {
      out[i] = Math.max(f(p0 * x + p1 * y + p2 * z), 0); out[i + 1] = Math.max(f(q0 * x + q1 * y + q2 * z), 0); out[i + 2] = Math.max(f(r0 * x + r1 * y + r2 * z), 0)
    } else { out[i] = x; out[i + 1] = y; out[i + 2] = z }
  }
  return out
}
