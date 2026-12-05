// Relight stage 1b: the light rig the Relight panel and the agent edit (pure data, no React).
// Photoshop Relight (beta 27.12): at least one and at most three lights, each with its position,
// intensity, colour and diffusion and an eye; NKD Relight: lights dragged around a sphere.
// develop/relight-light.js lights the picture with the lights that are on.
import { RELIGHT_DEFAULT, RELIGHT_DIRS, RELIGHT_LIGHTS_MAX, RELIGHT_LIGHT_CONTROLS, RELIGHT_SCENE_CONTROLS, RELIGHT_TONES } from "./relight-light.js";
import { KELVIN_MAX, KELVIN_MIN, hexLinear, hexOk, hexWords, kelvinHex, kelvinWords, linearHex } from "./relight-color.js";

export const LIGHT_TONES = Object.keys(RELIGHT_TONES)
export const LIGHT_DIRS = Object.keys(RELIGHT_DIRS)
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
export const LIGHT_PRESET = Object.fromEntries(LIGHT_DIRS.map(k => [k, unit(RELIGHT_DIRS[k])]))
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
// The words for a direction (the edit model reads them): behind, else the nearest preset in front.
export const lightDirWord = d => (d[2] < -0.2 ? 'from behind' : LIGHT_DIRS.filter(k => k !== 'from behind').reduce((best, k) => (dot(LIGHT_PRESET[k], d) > dot(LIGHT_PRESET[best], d) ? k : best), 'from the front'))
// The pad: a point of the unit disc is where the light stands as seen from the camera; its depth
// follows (at least the presets' 0.35 towards the viewer, or away when the light is behind).
export const padDir = (x, y, behind) => {
  const r = Math.hypot(x, y), k = r > 1 ? 1 / r : 1, px = x * k, py = y * k
  const z = Math.sqrt(Math.max(0.12, 1 - px * px - py * py)) * (behind ? -1 : 1)
  return unit([px, py, z])
}
export const sameDir = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[2] - b[2]) < 1e-6
const r3 = n => Math.round(n * 1000) / 1000

// A light's colour: `tone` one of the five stage-1 tones (presets) or 'custom'; `color` its sRGB hex
// (always set); `kelvin` the colour temperature it came from, or null.
export const toneHex = tone => linearHex(RELIGHT_TONES[tone] || RELIGHT_TONES['neutral white'])
export const LIGHT_DEFAULT = { tone: 'warm golden', color: toneHex('warm golden'), kelvin: null, dir: LIGHT_PRESET['from the left'], strength: 1, softness: 0.15, on: true }
// A new light: neutral white from the other side of the selected one, half as strong and softer (a fill).
export const lightAdded = from => ({ tone: 'neutral white', color: toneHex('neutral white'), kelvin: null, dir: padDir(-from.dir[0], from.dir[1], from.dir[2] < 0), strength: 0.5, softness: 0.3, on: true })
export const RIG_DEFAULT = { lights: [LIGHT_DEFAULT], sel: 0, ...Object.fromEntries(RELIGHT_SCENE_CONTROLS.map(c => [c[0], c[5]])), live: true }
// The scene controls for relightRig() and the agent state.
export const rigScene = r => Object.fromEntries(RELIGHT_SCENE_CONTROLS.map(c => [c[0], r[c[0]]]))
export const rigSelected = r => r.lights[Math.min(r.sel, r.lights.length - 1)]
export const rigOn = r => r.lights.filter(l => l.on)
export const rigIsDefault = r => r.lights.length === 1 && JSON.stringify(r.lights[0]) === JSON.stringify(LIGHT_DEFAULT)
// The words the edit model reads (measured wording: colour, then where it comes from), one per light that is on.
export const colorWords = l => (l.tone !== 'custom' ? l.tone : l.kelvin ? kelvinWords(l.kelvin) : hexWords(l.color))
export const lightWords = l => `${colorWords(l)} light coming ${lightDirWord(l.dir)}`
export const rigWords = r => rigOn(r).map(lightWords).join(' and ')

const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
// One change of the rig, the same for a click and for set_edit_light: `light` (1..3) addresses a
// light and selects it, `add` adds one (and selects it), `remove` removes the addressed light; the
// light's own fields go to the addressed (else the selected) light, Contrast, Fill and Live to the scene.
export function rigSet(r, p) {
  const lights = r.lights.slice()
  let sel = Math.min(r.sel, lights.length - 1)
  if (p.add === true) {
    if (lights.length >= RELIGHT_LIGHTS_MAX) return { ok: false, reason: `At most ${RELIGHT_LIGHTS_MAX} lights`, rig: r }
    lights.push(lightAdded(lights[sel])); sel = lights.length - 1
  } else if (p.light !== undefined) {
    if (!Number.isInteger(p.light) || p.light < 1 || p.light > lights.length) return { ok: false, reason: `There is no light ${p.light}`, rig: r }
    sel = p.light - 1
  }
  if (p.remove === true) {
    if (lights.length <= 1) return { ok: false, reason: 'Relight needs at least one light', rig: r }
    lights.splice(sel, 1); sel = Math.min(sel, lights.length - 1)
    return { ok: true, rig: { ...r, lights, sel }, light: sel + 1 }
  }
  const l = { ...lights[sel] }
  // The colour: a tone preset, a temperature, or a free colour (hex); the last one given wins.
  if (typeof p.tone === 'string' && LIGHT_TONES.includes(p.tone)) Object.assign(l, { tone: p.tone, color: toneHex(p.tone), kelvin: null })
  if (typeof p.kelvin === 'number' && Number.isFinite(p.kelvin)) { const k = Math.round(clampTo(p.kelvin, KELVIN_MIN, KELVIN_MAX)); Object.assign(l, { tone: 'custom', color: kelvinHex(k), kelvin: k }) }
  if (hexOk(p.color)) { const c = p.color.toLowerCase(), preset = LIGHT_TONES.find(x => toneHex(x) === c); Object.assign(l, { tone: preset || 'custom', color: c, kelvin: null }) }
  let d = typeof p.from === 'string' && LIGHT_PRESET[p.from] ? LIGHT_PRESET[p.from] : l.dir
  if (typeof p.x === 'number' || typeof p.y === 'number' || typeof p.behind === 'boolean') d = padDir(typeof p.x === 'number' ? p.x : d[0], typeof p.y === 'number' ? p.y : d[1], typeof p.behind === 'boolean' ? p.behind : d[2] < 0)
  l.dir = d
  for (const [id, , min, max] of RELIGHT_LIGHT_CONTROLS) if (typeof p[id] === 'number') l[id] = clampTo(p[id], min, max)
  if (typeof p.on === 'boolean') l.on = p.on
  lights[sel] = l
  const next = { ...r, lights, sel }
  for (const [id, , min, max] of RELIGHT_SCENE_CONTROLS) if (typeof p[id] === 'number') next[id] = clampTo(p[id], min, max)
  if (typeof p.live === 'boolean') next.live = p.live
  return { ok: true, rig: next, light: sel + 1 }
}

// What state.develop.generative.light shows of one light.
export const lightState = l => ({ tone: l.tone, color: l.color, kelvin: l.kelvin, from: lightDirWord(l.dir), x: r3(l.dir[0]), y: r3(l.dir[1]), behind: l.dir[2] < 0, strength: l.strength, softness: l.softness, on: l.on })
// The lights for develop/relight-light.js relightRig(): a preset tone keeps its stage-1 colour exactly.
export const rigLights = r => r.lights.map(l => ({ tone: l.tone, rgb: l.tone !== 'custom' && RELIGHT_TONES[l.tone] ? RELIGHT_TONES[l.tone] : hexLinear(l.color), dir: l.dir, strength: l.strength, softness: l.softness, on: l.on }))
