// Relight stage 1b: the light's colour. A light carries its colour as sRGB hex (what the picker
// and the agent read), and where it came from: one of the five stage-1 tones (kept as presets), a
// colour temperature (Kelvin), or a free pick. The shader takes the colour as linear RGB with its
// brightest channel at 1 (the strength sets the brightness).
//
// Kelvin -> colour: the CIE 1931 Planckian locus in the cubic approximation of Kang et al. (2002,
// valid 1667-25000 K), xy -> XYZ (Y = 1) -> linear sRGB (IEC 61966-2-1).
export const KELVIN_MIN = 1700, KELVIN_MAX = 12000
// Photography's named temperatures (camera white balance presets, NIST: incandescent about 3000 K,
// daylight 5000-5600 K).
export const KELVIN_PRESETS = [['Candle', 1900], ['Tungsten', 2850], ['Halogen', 3200], ['Fluorescent', 3800], ['Daylight', 5500], ['Overcast', 6500], ['Shade', 7500]]

const clamp01 = v => Math.min(1, Math.max(0, v))
export const srgbDecode = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const srgbEncode = c => { c = clamp01(c); return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055 }
const maxOne = rgb => { const m = Math.max(rgb[0], rgb[1], rgb[2]) || 1; return rgb.map(v => Math.max(0, v) / m) }

export function kelvinXy(k) {
  const T = Math.min(25000, Math.max(1667, k)), t1 = 1e3 / T, t2 = t1 * t1, t3 = t2 * t1
  const x = T <= 4000 ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t1 + 0.179910 : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t1 + 0.240390
  const y = T <= 2222 ? -1.1063814 * x ** 3 - 1.34811020 * x ** 2 + 2.18555832 * x - 0.20219683
    : T <= 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.0817580 * x ** 3 - 5.87338670 * x ** 2 + 3.75112997 * x - 0.37001483
  return [x, y]
}
// Linear RGB of a blackbody at `k` kelvin, brightest channel 1.
export function kelvinRgb(k) {
  const [x, y] = kelvinXy(k), X = x / y, Z = (1 - x - y) / y
  return maxOne([3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.2040 + 1.0570 * Z])
}

export const hexOk = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
export const hexOf = rgb8 => '#' + rgb8.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
export const hexRgb8 = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
// Linear colour (any scale) -> sRGB hex and back (the hex's linear colour, brightest channel 1).
export const linearHex = rgb => hexOf(maxOne(rgb).map(v => srgbEncode(v) * 255))
export const hexLinear = hex => maxOne(hexRgb8(hex).map(v => srgbDecode(v / 255)))
export const kelvinHex = k => linearHex(kelvinRgb(k))

// HSV in the picker's units: h 0..360, s and v 0..100 (Photoshop's HSB).
export function hexHsv(hex) {
  const [r, g, b] = hexRgb8(hex).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  let h = 0
  if (d > 0) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return [Math.round(h * 10) / 10, Math.round((mx ? d / mx : 0) * 1000) / 10, Math.round(mx * 1000) / 10]
}
export function hsvHex(h, s, v) {
  h = ((h % 360) + 360) % 360; s = clamp01(s / 100); v = clamp01(v / 100)
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return hexOf([f(5), f(3), f(1)].map(c => c * 255))
}

// The words the edit model reads for a colour (stage 2 renders from the lit picture and these).
export function kelvinWords(k) {
  return k < 2500 ? 'amber' : k < 3500 ? 'warm tungsten' : k < 4500 ? 'warm white' : k < 5800 ? 'daylight' : k < 7000 ? 'cool daylight' : 'cool blue'
}
export function hexWords(hex) {
  const [h, s, v] = hexHsv(hex)
  if (s < 12) return v < 35 ? 'dim white' : 'white'
  const name = h < 15 ? 'red' : h < 40 ? 'orange' : h < 65 ? 'golden' : h < 160 ? 'green' : h < 195 ? 'cyan' : h < 250 ? 'blue' : h < 290 ? 'violet' : h < 335 ? 'magenta' : 'red'
  return (s < 40 ? 'pale ' : '') + name
}
