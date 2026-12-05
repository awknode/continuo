// Detail group (process 1): Sharpening and its Masking, on the same fine detail band as Texture
// (log luminance minus its Gaussian at 0.18% of the long edge, effects.js texturePlane), as an EV
// delta before the tone map. Formula ported from LightCraft (MIT OR Apache-2.0,
// github.com/storytold/lightcraft @ 0da998f, see ../README.md): pipeline/src/finish.rs 246-247
// (amount / 150, masking / 100) and 503-515 (delta += amount * 1.3 * clamp(det, ±0.8) * mask),
// ranges develop/src/controls.rs 255-264. LightCraft's sharpening Radius / Detail and its noise
// Contrast are stored but never read by its pipeline, so they are not offered here.
// Noise reduction (applyNoiseReduction) runs on the CPU on the white-balanced linear picture before
// every other stage, as LightCraft's pipeline/src/local.rs nr_params / apply_nr (326-404, run at
// lib.rs 577): luminance by a self-guided filter on log luminance, colour by blurring the
// chromaticity (rgb / Y) and re-applying the luminance. The engine renders from its result.
import { boxSigma, gaussian, guided } from '../develop-planes.js'
import { GREY, LUMA_2020 } from '../develop-math.js'

export const DETAIL_PROCESS = 1
export const DETAIL_CONTROLS = [
  { id: 'sharpen', label: 'Sharpening', min: 0, max: 150, step: 1, unit: '', def: 0 },
  { id: 'sharpenMasking', label: 'Masking', name: 'Sharpening Masking', min: 0, max: 100, step: 1, unit: '', def: 0, sub: 'sharpen' },
  { id: 'nrLuminance', label: 'Noise', name: 'Noise Reduction', min: 0, max: 100, step: 1, unit: '', def: 0 },
  { id: 'nrDetail', label: 'Detail', name: 'Noise Detail', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'nrLuminance' },
  { id: 'nrColor', label: 'Color Noise', name: 'Color Noise Reduction', min: 0, max: 100, step: 1, unit: '', def: 0 },
  { id: 'nrColorDetail', label: 'Detail', name: 'Color Noise Detail', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'nrColor' },
  { id: 'nrColorSmoothness', label: 'Smoothness', name: 'Color Noise Smoothness', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'nrColor' }
]

// Noise reduction parameters at full size (LightCraft scale 1): null when off.
const NR_MIN_SIGMA = 1, NR_MIN_BLEND = 0.01, f = Math.fround
const nrRadius = sigma => sigma >= NR_MIN_SIGMA ? [sigma, 1] : [NR_MIN_SIGMA, Math.min(1, (sigma / boxSigma(NR_MIN_SIGMA)) ** 2)]
export function noiseParams(d) {
  const lum = f(d.nrLuminance / 100), col = f(d.nrColor / 100)
  let l = null, c = null
  if (lum > 0) {
    const [sigma, w] = nrRadius(f(1 + f(2.5 * lum)))
    const detail = f(d.nrDetail / 100)
    if (w >= NR_MIN_BLEND) l = { sigma, eps: Math.max(f(f(0.002 + f(f(f(lum * lum) * 0.25) * f(1 - f(0.7 * detail))))), 1e-7), k: f(Math.sqrt(lum) * w) }
  }
  if (col > 0) {
    const smooth = f(1 + f(d.nrColorSmoothness / 100))
    const [sigma, w] = nrRadius(f(f(1.5 + f(6 * col)) * smooth))
    const keep = f(f(d.nrColorDetail / 100) * 0.5)
    if (w >= NR_MIN_BLEND) c = { sigma, t: f(f(col * f(1 - keep)) * w) }
  }
  return l || c ? { l, c } : null
}
export const noiseKey = p => (p ? JSON.stringify(p) : '')

const lumOf = (lin, i) => f(f(f(lin[i] * LUMA_2020[0]) + f(lin[i + 1] * LUMA_2020[1])) + f(lin[i + 2] * LUMA_2020[2]))
// `lin`: linear Rec.2020, 3 floats per pixel (white-balanced); filtered in place.
export function applyNoiseReduction(lin, w, h, p) {
  const n = w * h
  if (p.l) {
    const l = new Float32Array(n)
    for (let i = 0; i < n; i++) l[i] = Math.log2(Math.max(lumOf(lin, i * 3), 1e-7) / GREY)
    const g = guided(l, w, h, p.l.sigma, p.l.eps)
    for (let i = 0; i < n; i++) { const m = f(2 ** f(f(g[i] - l[i]) * p.l.k)); lin[i * 3] = f(lin[i * 3] * m); lin[i * 3 + 1] = f(lin[i * 3 + 1] * m); lin[i * 3 + 2] = f(lin[i * 3 + 2] * m) }
  }
  if (p.c) {
    const ch = [0, 1, 2].map(() => new Float32Array(n))
    for (let i = 0; i < n; i++) { const y = Math.max(lumOf(lin, i * 3), 1e-6); for (let k = 0; k < 3; k++) ch[k][i] = f(lin[i * 3 + k] / y) }
    const b = ch.map(a => gaussian(a, w, h, p.c.sigma))
    for (let i = 0; i < n; i++) {
      const yl = lumOf(lin, i * 3)
      for (let k = 0; k < 3; k++) lin[i * 3 + k] = Math.max(f(f(ch[k][i] + f(f(b[k][i] - ch[k][i]) * p.c.t)) * yl), 0)
    }
  }
  return lin
}

export const detailNeedsTexture = d => d.sharpen !== 0
export const detailUniforms = d => ({ uSharp: d.sharpen / 150, uSharpMask: d.sharpenMasking / 100 })

// `det`: log luminance minus the texture band at this pixel (shared with Texture).
export const DETAIL_GLSL = `
uniform float uSharp, uSharpMask;
float detailSharpen(float det) {
  if (uSharp == 0.0) return 0.0;
  float m = uSharpMask > 0.0 ? smoothstep(uSharpMask * 0.25, uSharpMask * 0.25 + 0.15, abs(det)) : 1.0;
  return uSharp * 1.3 * clamp(det, -0.8, 0.8) * m;
}`
