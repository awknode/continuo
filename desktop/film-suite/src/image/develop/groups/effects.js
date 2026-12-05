// Effects group (process 1): Texture, Clarity, Dehaze (scene-linear), Vignette (display linear,
// whole frame, highlight priority) and Grain (encoded output, stable per picture).
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): scene-linear stage of finish_with (pipeline/src/finish.rs: dehaze 449-461,
// clarity 495-501, texture 503-511; vignette 71-85 and 555-582, grain 91-106, 221-224 and
// 640-651), defaults from develop/src/settings.rs 591-611, plane radii and airlight (pipeline/src/local.rs: 503-512,
// 466 dark_of, 615-628 airlight). The approved reference renders in checks/fixtures/develop are
// the contract, not that code.
import { gaussian, guidedFast } from '../develop-planes.js'

export const EFFECTS_PROCESS = 1
export const EFFECTS_CONTROLS = [
  { id: 'texture', label: 'Texture', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'clarity', label: 'Clarity', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'dehaze', label: 'Dehaze', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'vignette', label: 'Vignette', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'vigMidpoint', label: 'Midpoint', name: 'Vignette Midpoint', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'vignette' },
  { id: 'vigFeather', label: 'Feather', name: 'Vignette Feather', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'vignette' },
  { id: 'vigRoundness', label: 'Roundness', name: 'Vignette Roundness', min: -100, max: 100, step: 1, unit: '', def: 0, sub: 'vignette' },
  { id: 'vigHighlights', label: 'Highlights', name: 'Vignette Highlights', min: 0, max: 100, step: 1, unit: '', def: 0, sub: 'vignette' },
  { id: 'grain', label: 'Grain', min: 0, max: 100, step: 1, unit: '', def: 0 },
  { id: 'grainSize', label: 'Size', name: 'Grain Size', min: 0, max: 100, step: 1, unit: '', def: 25, sub: 'grain' },
  { id: 'grainRoughness', label: 'Roughness', name: 'Grain Roughness', min: 0, max: 100, step: 1, unit: '', def: 50, sub: 'grain' }
]

// Planes, built once per picture from its log luminance / linear pixels and reused while dragging.
// Clarity: edge-aware (guided, eps 0.8 EV²) at 1.2% of the long edge. Texture: Gaussian at 0.18%.
// Dehaze: Gaussian of the dark channel (min of R,G,B, linear, before exposure) at 2%.
export const CLARITY_EPS = 0.8
export const claritySigma = longEdge => Math.max(1, 0.012 * longEdge)
export const textureSigma = longEdge => Math.max(0.6, 0.0018 * longEdge)
export const darkSigma = longEdge => Math.max(1, 0.02 * longEdge)
export const clarityPlane = (logLum, w, h) => guidedFast(logLum, w, h, claritySigma(Math.max(w, h)), CLARITY_EPS)
export const texturePlane = (logLum, w, h) => gaussian(logLum, w, h, textureSigma(Math.max(w, h)))
export function darkPlane(linRgb, w, h) {
  const d = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) d[i] = Math.min(linRgb[i * 3], linRgb[i * 3 + 1], linRgb[i * 3 + 2])
  return gaussian(d, w, h, darkSigma(Math.max(w, h)))
}
// Airlight: the 99.5th percentile of every AIRLIGHT_STEP-th dark value, at least 0.05.
export const AIRLIGHT_STEP = 7
export function airlight(dark) {
  const v = []
  for (let i = 0; i < dark.length; i += AIRLIGHT_STEP) v.push(dark[i])
  if (!v.length) return 1
  v.sort((a, b) => a - b)
  return Math.max(0.05, v[Math.min(v.length - 1, Math.floor(v.length * 0.995))])
}
export const effectsNeeds = fx => ({ clarity: fx.clarity !== 0, texture: fx.texture !== 0, dark: fx.dehaze !== 0 })

// GLSL. effectsDehaze runs on scene-linear `c` after exposure, before local tone; its result
// shifts the tone base. effectsDetail returns an EV delta (added to the local tone delta).
export const EFFECTS_GLSL = `
uniform float uTex, uClar, uDehaze, uAir, uAirPre;
uniform highp sampler2D uClarity, uTexture, uDark;
float fxSmooth(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// dz, clar, tex: the global value plus the masks' sum at this pixel.
vec3 effectsDehaze(vec3 c, ivec2 p, float dz) {
  if (dz == 0.0) return c;
  float d = clamp(texelFetch(uDark, p, 0).r / uAirPre, 0.0, 1.0);
  if (dz > 0.0) {
    float t = max(1.0 - 0.95 * min(dz, 1.0) * d, 0.12);
    return max((c - vec3(uAir * (1.0 - t))) / t, vec3(0.0));
  }
  float k = min(-dz, 1.0) * 0.7 * (0.35 + 0.65 * d);
  return c + (vec3(uAir * 0.9) - c) * k;
}
float effectsDetail(float lPre, float base, ivec2 p, float clar, float tex) {
  float delta = 0.0;
  if (clar != 0.0) {
    float det = clamp(lPre - texelFetch(uClarity, p, 0).r, -2.5, 2.5);
    float mid = exp(-pow(base / 3.2, 2.0));
    delta += clar * 0.85 * det * (0.35 + 0.65 * mid);
  }
  if (tex != 0.0) {
    float det = lPre - texelFetch(uTexture, p, 0).r;
    float tame = 1.0 - 0.6 * fxSmooth(0.4, 1.6, abs(det));
    delta += tex * 1.1 * clamp(det, -1.0, 1.0) * tame;
  }
  return delta;
}
// Vignette on display-linear Rec.2020 \`d\` (after the tone map, before the gamut map).
uniform float uVigAmt, uVigStart, uVigWidth, uVigMix, uVigPow, uVigHl;
vec3 effectsVignette(vec3 d, ivec2 p, ivec2 size) {
  if (uVigAmt == 0.0) return d;
  float aspect = float(size.x) / float(size.y);
  float u = (float(p.x) + 0.5) / float(size.x) * 2.0 - 1.0, v = (float(p.y) + 0.5) / float(size.y) * 2.0 - 1.0;
  float sx = 1.0 + (aspect - 1.0) * uVigMix, sy = 1.0 + (1.0 / aspect - 1.0) * uVigMix;
  float ax = abs(u * max(sx, 1.0) / max(sx, sy)), ay = abs(v * max(sy, 1.0) / max(sx, sy));
  float dist = pow(pow(ax, uVigPow) + pow(ay, uVigPow), 1.0 / uVigPow);
  float t = fxSmooth(uVigStart, uVigStart + uVigWidth, dist);
  if (t <= 0.0) return d;
  if (uVigAmt < 0.0) {
    float lum = clamp(dot(d, LUMA_2020), 0.0, 1.0), f = 1.0 + uVigAmt * t;
    f += (1.0 - f) * uVigHl * fxSmooth(0.4, 1.0, lum);
    return d * f;
  }
  return d + (vec3(1.0) - d) * uVigAmt * t * 0.85;
}
// Grain on the encoded sRGB value \`e\` (0..1), value noise hashed per cell, seed per picture.
uniform float uGrainAmt, uGrainCell, uGrainRough; uniform uint uGrainSeed;
float fxHash(int i, int j, uint seed) {
  uint v = (uint(i) * 0x8da6b343u) ^ (uint(j) * 0xd8163841u) ^ (seed * 0xcb1ab31fu);
  v ^= v >> 13u; v *= 0x5bd1e995u; v ^= v >> 15u;
  return float(v & 0xffffu) / 32768.0 - 1.0;
}
float fxNoise(float x, float y, uint seed) {
  float x0 = floor(x), y0 = floor(y), fx = x - x0, fy = y - y0;
  int i = int(x0), j = int(y0);
  float u = fx * fx * (3.0 - 2.0 * fx), v = fy * fy * (3.0 - 2.0 * fy);
  float a = fxHash(i, j, seed) + (fxHash(i + 1, j, seed) - fxHash(i, j, seed)) * u;
  float b = fxHash(i, j + 1, seed) + (fxHash(i + 1, j + 1, seed) - fxHash(i, j + 1, seed)) * u;
  return a + (b - a) * v;
}
vec3 effectsGrain(vec3 e, ivec2 p, ivec2 size) {
  if (uGrainAmt == 0.0) return e;
  float lng = float(max(size.x, size.y)), sc = lng / uGrainCell;
  float gx = (float(p.x) + 0.5) / lng * sc, gy = (float(p.y) + 0.5) / lng * sc;
  float g = fxNoise(gx, gy, uGrainSeed) * (1.0 - uGrainRough * 0.5) + fxNoise(gx * 2.3, gy * 2.3, uGrainSeed ^ 0x55u) * uGrainRough * 0.7;
  float lum = dot(e, vec3(0.2126, 0.7152, 0.0722));
  return e + vec3(uGrainAmt * g * (0.35 + 2.6 * lum * (1.0 - lum)));
}`

// `airPre`: airlight of the picture before exposure (airlight(darkPlane)); `longEdge`: px of the
// rendered frame. The grain seed (uGrainSeed, uint) is set by the engine, stable per picture.
export function effectsUniforms(fx, airPre, exposure, longEdge) {
  const r = fx.vigRoundness / 100
  return {
    uTex: fx.texture / 100, uClar: fx.clarity / 100, uDehaze: fx.dehaze / 100,
    uAirPre: airPre, uAir: airPre * Math.pow(2, exposure),
    uVigAmt: fx.vignette / 100, uVigStart: 0.15 + fx.vigMidpoint / 100 * 0.95, uVigWidth: 0.05 + fx.vigFeather / 100 * 1.1,
    uVigMix: Math.min(1, Math.max(0, (r + 1) / 2)), uVigPow: r >= 0 ? 2 : 2 + -r * 6, uVigHl: fx.vigHighlights / 100,
    uGrainAmt: fx.grain / 100 * 0.13, uGrainCell: Math.max(0.6, (0.0006 + fx.grainSize / 100 * 0.0024) * longEdge), uGrainRough: fx.grainRoughness / 100
  }
}
