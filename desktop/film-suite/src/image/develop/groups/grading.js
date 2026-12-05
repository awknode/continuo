// Grading group (process 1): three-way colour grading (Shadows, Midtones, Highlights) plus a Global
// tint, Blending and Balance, on display-linear values right after Vibrance / Saturation. Each
// wheel is an OkLab offset (a, b) and a lightness shift, weighted by the pixel's OkLab lightness.
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): pipeline/src/colorops.rs `wheel` 149-153 and `ColorOps::grade` 250-266
// (smooth 321-324), the wheel hue as the OkLCh hue of the pure sRGB HSV colour (colorops.rs 12-17,
// color/src/perceptual.rs hsv_to_rgb 92-106), ranges and defaults develop/src/controls.rs 229-242.
// The GLSL uses the OkLab matrices of COLOR_GLSL (included before it). The approved reference
// renders in checks/fixtures/develop are the contract, not that code.
import { okHueOfSrgbHue } from './color.js'

export const GRADING_PROCESS = 1
const REGIONS = [['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights'], ['global', 'Global']]
// Per region: the strength of the tint leads (0 = off), its hue and a lightness shift sit under it.
// `name`: the full name where the short row label repeats (History, accessible names, summaries).
export const GRADING_CONTROLS = [
  ...REGIONS.flatMap(([id, label]) => [
    { id: `${id}Sat`, label, min: 0, max: 100, step: 1, unit: '', def: 0 },
    { id: `${id}Hue`, label: 'Hue', name: `${label} Hue`, min: 0, max: 360, step: 1, unit: '°', def: 0, sub: `${id}Sat`, track: 'hue' },
    { id: `${id}Lum`, label: 'Luminance', name: `${label} Luminance`, min: -100, max: 100, step: 1, unit: '', def: 0, sub: `${id}Sat` }
  ]),
  { id: 'blending', label: 'Blending', min: 0, max: 100, step: 1, unit: '', def: 50 },
  { id: 'balance', label: 'Balance', min: -100, max: 100, step: 1, unit: '', def: 0 }
]

export const gradingNeutral = g => REGIONS.every(([id]) => g[`${id}Sat`] === 0 && g[`${id}Lum`] === 0)

// Four wheels as [a, b, lum] (shadows, midtones, highlights, global), for uniform3fv.
export function gradingWheels(g) {
  return new Float32Array(REGIONS.flatMap(([id]) => {
    const h = okHueOfSrgbHue(g[`${id}Hue`]), s = Math.fround(g[`${id}Sat`] / 100) * Math.fround(0.09)
    return [s * Math.cos(h), s * Math.sin(h), Math.fround(g[`${id}Lum`] / 100) * Math.fround(0.12)]
  }))
}

export const gradingUniforms = g => ({ uGradeOn: gradingNeutral(g) ? 0 : 1, uGradeMid: 0.5 - g.balance / 100 * 0.25, uGradeWidth: 0.15 + g.blending / 100 * 0.5 })

export const GRADING_GLSL = `
uniform float uGradeOn, uGradeMid, uGradeWidth; uniform vec3 uWheel[4];
vec3 gradingDisplay(vec3 d) {
  if (uGradeOn == 0.0) return d;
  vec3 lms = OK_TO_LMS * d;
  vec3 lab = OK_TO_LAB * (sign(lms) * pow(abs(lms), vec3(1.0 / 3.0)));
  float m = uGradeMid, w = uGradeWidth;
  float ws = 1.0 - smoothstep(m - w, m + w * 0.25, lab.x), wh = smoothstep(m - w * 0.25, m + w, lab.x);
  float wm = max(1.0 - ws - wh, 0.0);
  vec4 wt = vec4(ws, wm, wh, 1.0);
  for (int k = 0; k < 4; k++) lab += wt[k] * vec3(uWheel[k].z, uWheel[k].x, uWheel[k].y);
  lms = OK_FROM_LAB * lab;
  return OK_FROM_LMS * (lms * lms * lms);
}`
