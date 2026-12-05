// Light group (process 1): Exposure, Contrast, Highlights, Shadows, Whites, Blacks.
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): ToneMap::display_hdr at SDR peak (pipeline/src/tone.rs), the local tone
// term of finish_with (pipeline/src/finish.rs) and its edge-aware base (pipeline/src/local.rs).
// The approved reference renders in checks/fixtures/develop are the contract, not that code.
import { GREY, smoothstep } from '../develop-math.js'
import { edgeAwareBase } from '../develop-planes.js'

export const LIGHT_PROCESS = 1
export const LIGHT_CONTROLS = [
  { id: 'exposure', label: 'Exposure', min: -5, max: 5, step: 0.01, unit: 'EV', def: 0 },
  { id: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'whites', label: 'Whites', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'blacks', label: 'Blacks', min: -100, max: 100, step: 1, unit: '', def: 0 }
]

// The tone table maps scene luminance (log2 over grey, TONE_MIN_EV..TONE_MAX_EV) to display
// luminance. Identity at neutral settings below 0.95, then a short shoulder to 1.
export const TONE_MIN_EV = -14, TONE_MAX_EV = 10, TONE_N = 4096
function toneAt(c, w, b, m, ev) {
  let p = Math.pow(GREY * Math.pow(2, ev), 1 / 2.2)
  if (p <= 1) {
    p += c * 0.35 * (p - m) * (1 - (2 * p - 1) ** 2)
    p += w * 0.12 * smoothstep(0.45, 1, p) * (1 - p * 0.5)
    p += b * 0.07 * (1 - smoothstep(0, 0.45, p)) * Math.min(p * 2, 1)
  } else p += w * 0.12 * 0.5
  let o = Math.pow(Math.max(p, 0), 2.2)
  if (o > 0.95) { const d = Math.min(o - 0.95, 0.1); o = 0.95 + d - d * d / 0.2 }
  return Math.min(1, Math.max(0, o))
}
export function toneTable(light) {
  const c = light.contrast / 100, w = light.whites / 100, b = light.blacks / 100
  const m = Math.pow(GREY, 1 / 2.2), lut = new Float32Array(TONE_N)
  for (let i = 0; i < TONE_N; i++) lut[i] = toneAt(c, w, b, m, TONE_MIN_EV + (TONE_MAX_EV - TONE_MIN_EV) * i / (TONE_N - 1))
  return lut
}
// The display luminance of one scene EV (log2 over grey, after exposure and local tone): the tone
// table's curve, exact (the engine reads the table; Auto tone solves against this).
export const toneOf = (light, ev) => toneAt(light.contrast / 100, light.whites / 100, light.blacks / 100, Math.pow(GREY, 1 / 2.2), ev)

// Highlights/Shadows move tones by an edge-aware base of log luminance, so local contrast and
// edges stay (no halos). The base depends only on the picture: built once, reused while dragging.
export const BASE_EPS = 0.35
export const baseSigma = longEdge => Math.max(1, 0.015 * longEdge)
export const baseDetail = longEdge => Math.min(24, Math.max(0, Math.round(0.0015 * longEdge)))
export const lightBase = (logLum, w, h) => edgeAwareBase(logLum, w, h, baseSigma(Math.max(w, h)), baseDetail(Math.max(w, h)), BASE_EPS)
export const lightNeedsBase = light => light.highlights !== 0 || light.shadows !== 0

// GLSL: the scene-linear local tone and the tone map. `c` is linear Rec.2020. The engine applies
// the gain (uGain), then reads the tone base (lightBaseAt, log2 over grey before exposure) and adds
// lightLocal(base) to the EV delta it applies once.
export const LIGHT_GLSL = `
uniform float uGain, uEv, uHl, uSh;
uniform highp sampler2D uBase, uTone;
float lcSmooth(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
bool lightLocalOn() { return uHl != 0.0 || uSh != 0.0; }
float lightBaseAt(ivec2 p) { return texelFetch(uBase, p, 0).r; }
// hl / sh: the global value plus the masks' sum at this pixel.
float lightLocal(float base, float hl, float sh) {
  if (hl == 0.0 && sh == 0.0) return 0.0;
  float ws = 1.0 - lcSmooth(-4.8, 0.3, base), wh = lcSmooth(-1.0, 2.8, base);
  return sh * 1.7 * ws * sqrt(ws) + hl * 1.7 * wh;
}
float toneApply(float y) {
  if (y <= 0.0) return 0.0;
  float ev = log2(y / ${GREY.toFixed(2)});
  float f = clamp((ev - (${TONE_MIN_EV.toFixed(1)})) / ${(TONE_MAX_EV - TONE_MIN_EV).toFixed(1)}, 0.0, 1.0) * ${(TONE_N - 1).toFixed(1)};
  int i = min(int(f), ${TONE_N - 2});
  float t = f - float(i), a = texelFetch(uTone, ivec2(i, 0), 0).r, b = texelFetch(uTone, ivec2(i + 1, 0), 0).r;
  float v = a + (b - a) * t;
  return ev < ${TONE_MIN_EV.toFixed(1)} ? v * (y / (${GREY.toFixed(2)} * exp2(${TONE_MIN_EV.toFixed(1)}))) : v;
}
vec3 lightTone(vec3 c) {
  float y = dot(c, LUMA_2020), o = toneApply(y);
  vec3 d = y > 1e-9 ? c * o / y : vec3(0.0);
  float mx = max(d.r, max(d.g, d.b));
  if (mx > 1.0) d += (vec3(o) - d) * clamp((mx - 1.0) / max(mx - o, 1e-6), 0.0, 1.0);
  return d;
}`

export const lightUniforms = light => ({ uGain: Math.pow(2, light.exposure), uEv: light.exposure, uHl: light.highlights / 100, uSh: light.shadows / 100 })
