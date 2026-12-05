// The develop document: our own values per group, versioned per group so an improved
// algorithm never changes an old picture silently. Nothing here names another engine's format.
import { COLOR_CONTROLS, COLOR_PROCESS } from './groups/color.js'
import { CURVE_CONTROLS, CURVE_POINTS, CURVE_POINTS_MAX, CURVE_PROCESS, curvePointsRead, curvePointsSame } from './groups/curve.js'

export const DEVELOP_CURVE_POINTS_MAX = CURVE_POINTS_MAX
import { GRADING_CONTROLS, GRADING_PROCESS } from './groups/grading.js'
import { MIXER_CONTROLS, MIXER_PROCESS } from './groups/mixer.js'
import { DETAIL_CONTROLS, DETAIL_PROCESS } from './groups/detail.js'
import { EFFECTS_CONTROLS, EFFECTS_PROCESS } from './groups/effects.js'
import { LIGHT_CONTROLS, LIGHT_PROCESS } from './groups/light.js'
import { MASK_PROCESS, masksRead } from './masks.js'
import { layersRead } from './layers.js'
import { cropRead } from './crop.js'

export const DEVELOP_SCHEMA = 'studio.image-develop/1'
// The groups in panel order: id, label, controls (numbers), process number; `points` are curve
// values (lists of [x, y]) read by `readPoints` and compared by `samePoints`.
export const DEVELOP_GROUPS = [
  { id: 'light', label: 'Light', controls: LIGHT_CONTROLS, process: LIGHT_PROCESS },
  { id: 'color', label: 'Color', controls: COLOR_CONTROLS, process: COLOR_PROCESS },
  { id: 'mixer', label: 'Color Mixer', controls: MIXER_CONTROLS, process: MIXER_PROCESS },
  { id: 'grading', label: 'Grading', controls: GRADING_CONTROLS, process: GRADING_PROCESS },
  { id: 'curve', label: 'Tone Curve', controls: CURVE_CONTROLS, points: CURVE_POINTS, readPoints: curvePointsRead, samePoints: curvePointsSame, process: CURVE_PROCESS },
  { id: 'detail', label: 'Detail', controls: DETAIL_CONTROLS, process: DETAIL_PROCESS },
  { id: 'effects', label: 'Effects', controls: EFFECTS_CONTROLS, process: EFFECTS_PROCESS }
]
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const groupPoints = g => g.points || []
const defaults = g => ({ ...Object.fromEntries(g.controls.map(c => [c.id, c.def])), ...Object.fromEntries(groupPoints(g).map(p => [p.id, p.def])) })
export const developGroup = id => DEVELOP_GROUPS.find(g => g.id === id) || null

export function developDefault() {
  const d = { schema: DEVELOP_SCHEMA, process: {} }
  for (const g of DEVELOP_GROUPS) { d.process[g.id] = g.process; d[g.id] = defaults(g) }
  return d
}

// Read any stored value safely: unknown keys dropped, numbers clamped to their control. A
// document from before a group existed reads that group as neutral.
export function developRead(raw) {
  const d = developDefault()
  if (!raw || typeof raw !== 'object' || raw.schema !== DEVELOP_SCHEMA) return d
  for (const g of DEVELOP_GROUPS) {
    const vals = raw[g.id] && typeof raw[g.id] === 'object' ? raw[g.id] : null
    for (const c of g.controls) {
      const v = vals && Number(vals[c.id])
      if (Number.isFinite(v)) d[g.id][c.id] = clamp(v, c.min, c.max)
    }
    for (const p of groupPoints(g)) if (vals && p.id in vals) d[g.id][p.id] = g.readPoints(vals[p.id])
    if (raw.process && Number.isInteger(raw.process[g.id])) d.process[g.id] = raw.process[g.id]
  }
  const off = developOff(raw)
  if (off.length) d.off = off
  // Masks (masks.js): absent when there are none, like `off`.
  const masks = masksRead(raw.masks)
  if (masks.length) { d.masks = masks; d.process.masks = Number.isInteger(raw.process && raw.process.masks) ? raw.process.masks : MASK_PROCESS }
  // Generative layers (layers.js): pixel patches under develop, absent when there are none.
  const layers = layersRead(raw.layers)
  if (layers.length) d.layers = layers
  // Crop (crop.js): absent for the whole picture.
  const crop = cropRead(raw.crop)
  if (crop) d.crop = crop
  return d
}
export const developCrop = d => (d && d.crop ? cropRead(d.crop) : null)
export const developSetCrop = (d, crop) => { const next = { ...d }, c = cropRead(crop); if (c) next.crop = c; else delete next.crop; return next }
export const developLayers = d => (d && Array.isArray(d.layers) ? d.layers : [])
export const developSetLayers = (d, layers) => { const next = { ...d }; if (layers.length) next.layers = layers; else delete next.layers; return next }
// The masks of a document ([] without any) and a copy with new ones (absent when empty).
export const developMasks = d => (d && Array.isArray(d.masks) ? d.masks : [])
export const developSetMasks = (d, masks) => {
  const next = { ...d, process: { ...(d.process || {}) } }
  if (masks.length) { next.masks = masks; next.process.masks = MASK_PROCESS } else { delete next.masks; delete next.process.masks }
  return next
}

// Groups switched off (the header eye, like Lightroom's panel switch): their values are kept and
// drawn as neutral. `off` is absent when every group is on, in panel order otherwise.
export const developOff = d => (d && Array.isArray(d.off) ? DEVELOP_GROUPS.map(g => g.id).filter(id => d.off.includes(id)) : [])
export const developSetOn = (d, id, on) => {
  const off = developOff(d).filter(x => x !== id), next = { ...d }
  if (!on) off.push(id)
  const sorted = DEVELOP_GROUPS.map(g => g.id).filter(x => off.includes(x))
  if (sorted.length) next.off = sorted; else delete next.off
  return next
}
// What is drawn: off groups at their defaults.
export const developEffective = d => { const off = developOff(d); if (!off.length) return d; const n = developDefault(); return { ...d, ...Object.fromEntries(off.map(id => [id, n[id]])) } }

// A group's values, with defaults for a document from before the group existed.
export const developValues = (d, id) => { const g = developGroup(id); return { ...defaults(g), ...(d && d[id] ? d[id] : {}) } }
// Every changeable item of a group: its number controls, then its curves (kind 'points').
export const developItems = g => [...g.controls.map(c => ({ ...c, kind: 'number' })), ...groupPoints(g).map(p => ({ ...p, kind: 'points' }))]
const itemSame = (g, item, a, b) => (item.kind === 'points' ? g.samePoints(a, b) : a === b)
export const developGroupNeutral = (d, id) => { const g = developGroup(id), v = developValues(d, id); return developItems(g).every(c => itemSame(g, c, v[c.id], c.def)) }
export const developIsNeutral = d => DEVELOP_GROUPS.every(g => developGroupNeutral(d, g.id))
// Nothing to keep or draw: neutral globals and no mask.
export const developIsEmpty = d => developIsNeutral(d) && !developMasks(d).length && !developLayers(d).length && !developCrop(d)
// The changed items of every group, in panel order: [{ group, control }].
export const developChanged = d => DEVELOP_GROUPS.flatMap(g => { const v = developValues(d, g.id); return developItems(g).filter(c => !itemSame(g, c, v[c.id], c.def)).map(c => ({ group: g.id, control: c })) })
// True when `a` and `b` differ in any item of group `id`.
export const developGroupDiffers = (a, b, id) => { const g = developGroup(id), va = developValues(a, id), vb = developValues(b, id); return developItems(g).some(c => !itemSame(g, c, va[c.id], vb[c.id])) }
// Set one item: a number (clamped) or a curve (read like a stored one). Unknown items return `d`.
export const developSet = (d, group, id, value) => {
  const g = developGroup(group), c = g && g.controls.find(x => x.id === id), p = g && groupPoints(g).find(x => x.id === id)
  if (!g || (!c && !p) || (c && !Number.isFinite(value)) || (p && !Array.isArray(value))) return d
  const process = d.process && Number.isInteger(d.process[g.id]) ? d.process : { ...(d.process || {}), [g.id]: g.process }
  // Moving a control of a group that is off turns the group on (Lightroom).
  return { ...developSetOn(d, g.id, true), process, [g.id]: { ...developValues(d, g.id), [id]: c ? clamp(value, c.min, c.max) : g.readPoints(value) } }

}
