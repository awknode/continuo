// Color Mixer group (process 1): Hue, Saturation and Luminance per colour band (Red, Orange,
// Yellow, Green, Aqua, Blue, Purple, Magenta), like Lightroom's HSL mixer, on display-linear values
// in OkLCh right before Vibrance / Saturation. A pixel's hue weights its two neighbouring bands with
// a raised cosine (the weights sum to 1), so adjacent bands blend without seams; neutral colours
// are left alone (hue and lightness act in proportion to chroma).
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): pipeline/src/colorops.rs `band_hues` / `band_weights` 19-49, the mixer branch
// of `ColorOps::apply` 216-228 and its scales in `ColorOps::new` 162-164; band centres
// develop/src/settings.rs MIXER_HUES 394. The GLSL uses the OkLab matrices of COLOR_GLSL (included
// before it). The approved reference renders in checks/fixtures/develop are the contract, not that code.
import { okHueOfSrgbHue } from './color.js'

export const MIXER_PROCESS = 1
// Band id, label and centre as an HSV hue in degrees.
export const MIXER_BANDS = [['red', 'Red', 0], ['orange', 'Orange', 30], ['yellow', 'Yellow', 60], ['green', 'Green', 120], ['aqua', 'Aqua', 180], ['blue', 'Blue', 225], ['purple', 'Purple', 270], ['magenta', 'Magenta', 315]]
// The three views of the panel (Lightroom: Hue · Saturation · Luminance), the control suffix each shows.
export const MIXER_VIEWS = [['hue', 'Hue', 'Hue'], ['sat', 'Saturation', 'Sat'], ['lum', 'Luminance', 'Lum']]
// Track colours (muted like the Temp / Tint / Hue tracks): Hue runs from the band's cooler-side
// neighbour through the band to its warmer-side one, Saturation from grey to the band, Luminance dark to light.
const hsl = (h, s, l) => `hsl(${((h % 360) + 360) % 360} ${s}% ${l}%)`
const gradient = (field, h) => field === 'Hue' ? `linear-gradient(90deg,${hsl(h - 30, 33, 51)},${hsl(h, 33, 51)} 50%,${hsl(h + 30, 33, 51)})`
  : field === 'Sat' ? `linear-gradient(90deg,${hsl(h, 0, 51)},${hsl(h, 45, 51)})` : `linear-gradient(90deg,${hsl(h, 33, 22)},${hsl(h, 33, 51)} 50%,${hsl(h, 33, 78)})`
// Ids redHue, redSat, redLum, ...; the row label is the band, `name` the full name (History, summaries).
export const MIXER_CONTROLS = MIXER_VIEWS.flatMap(([, view, field]) => MIXER_BANDS.map(([id, label, h]) =>
  ({ id: `${id}${field}`, label, name: `${label} ${view}`, min: -100, max: 100, step: 1, unit: '', def: 0, gradient: gradient(field, h) })))

export const mixerNeutral = m => MIXER_BANDS.every(([id]) => m[`${id}Hue`] === 0 && m[`${id}Sat`] === 0 && m[`${id}Lum`] === 0)

// Per band [hue shift (radians), saturation, lightness] for uniform3fv (colorops.rs 162-164).
export function mixerBands(m) {
  return new Float32Array(MIXER_BANDS.flatMap(([id]) => [Math.fround(m[`${id}Hue`] / 100) * 0.5, m[`${id}Sat`] / 100, Math.fround(m[`${id}Lum`] / 100) * 0.18]))
}
export const mixerUniforms = m => ({ uMixOn: mixerNeutral(m) ? 0 : 1 })

// The band centres as OkLCh hues (radians), constants of the shader.
const BAND_HUES = MIXER_BANDS.map(([, , h]) => okHueOfSrgbHue(h))

export const MIXER_GLSL = `
uniform float uMixOn; uniform vec3 uMix[8];
const float MIX_HUE[8] = float[8](${BAND_HUES.map(h => h.toFixed(7)).join(', ')});
vec3 mixerDisplay(vec3 d) {
  if (uMixOn == 0.0) return d;
  vec3 lms = OK_TO_LMS * d;
  vec3 lab = OK_TO_LAB * (sign(lms) * pow(abs(lms), vec3(1.0 / 3.0)));
  float c = length(lab.yz);
  // A neutral pixel has no hue: every mixer term scales with chroma, so it stays as it is.
  if (c < 1e-7) return d;
  float h = atan(lab.z, lab.y), l = lab.x;
  vec3 k = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    int j = (i + 1) % 8;
    float span = mod(okWrap(MIX_HUE[j] - MIX_HUE[i]), 6.28318531), dd = mod(okWrap(h - MIX_HUE[i]), 6.28318531);
    if (dd <= span) { float s = 0.5 - 0.5 * cos(dd / span * 3.14159265); k = (1.0 - s) * uMix[i] + s * uMix[j]; break; }
  }
  float cw = min(c / 0.12, 1.0);
  h += k.x * cw;
  c *= max(1.0 + k.y, 0.0);
  l += k.z * cw * sqrt(max(l, 0.05));
  lms = OK_FROM_LAB * vec3(l, c * cos(h), c * sin(h));
  return OK_FROM_LMS * (lms * lms * lms);
}`
