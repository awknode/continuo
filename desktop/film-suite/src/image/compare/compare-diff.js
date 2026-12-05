// Compare and Survey labels: only the settings that differ between the pictures. The
// fields come from the Vary strip's own diff (varyDiffFields), so a Vary cell
// and a Compare pane always name the same difference the same way.
import { VARY_FIELD_LABEL, loraShortName, varyDiffFields } from "../vary/vary-max-cells.js";
import { fimNumberText } from "../../shared/ui/primitives/slider.js";

// Read on first use: the bundle may evaluate this module before vary-max-cells.js (import cycle).
let labelKeys = null
const labelKey = field => { if (!labelKeys) labelKeys = Object.fromEntries(Object.entries(VARY_FIELD_LABEL).map(([key, label]) => [label, key])); return labelKeys[field] || field }
// Bookkeeping, not a setting: a batch member's index never reads as a difference.
const CMP_SKIP = ['batch_index', 'schema']

// A v2 target spec compares per control; a Krea spec per field (the Vary strip's keys).
function cmpFlat(spec) {
  if (!spec || typeof spec !== 'object') return null
  if (spec.controls && typeof spec.controls === 'object') {
    const out = { target_id: spec.target_id }
    for (const [id, value] of Object.entries(spec.controls)) out['control:' + id] = value
    return out
  }
  const out = { ...spec }
  for (const key of CMP_SKIP) delete out[key]
  return out
}

function cmpValue(field, spec, prompt) {
  const key = labelKey(field)
  if (key === 'seed') return `seed ${spec.seed}`
  if (key === 'steps') return `${spec.steps} steps`
  if (key === 'cfg') return `cfg ${fimNumberText(Number(spec.cfg))}`
  if (key === 'profile') return spec.profile === 'raw' ? 'Raw' : 'Turbo'
  if (key === 'sampler' || key === 'scheduler') return String(spec[key])
  if (key === 'negative') return spec.negative ? 'negative set' : 'no negative'
  if (key === 'width' || key === 'height') return `${spec.width} × ${spec.height}`
  if (key === 'batch_size') return `batch ${spec.batch_size}`
  if (key === 'target_id') return String(spec.target_id)
  if (key === 'prompt') { const t = String(prompt || '').trim(); return t.length > 28 ? `“${t.slice(0, 27)}…”` : `“${t}”` }
  if (key.startsWith('control:')) return `${key.slice(8).replace(/_/g, ' ')} ${spec['control:' + key.slice(8)]}`
  if (/ strength$/.test(field)) {
    const name = field.replace(/ strength$/, '')
    const lora = (spec.loras || []).find(item => loraShortName(item.file) === name)
    return lora ? `${name} ${fimNumberText(Number(lora.strength))}` : `no ${name}`
  }
  const v = spec[key]
  return `${key} ${typeof v === 'object' ? JSON.stringify(v) : v}`
}


/**
 * What differs across the pictures: the field names (as the Vary strip says
 * them) and, per picture, the value of each. `recorded` is false when any
 * picture has no spec. A prompt only counts when every picture knows its own.
 */
function compareDiffN(items) {
  const flat = items.map(item => cmpFlat(item && item.spec))
  if (items.length < 2 || flat.some(spec => !spec)) return { recorded: false, fields: [], parts: items.map(() => []) }
  const prompts = items.map(item => (item.prompt == null ? null : String(item.prompt).trim()))
  const known = prompts.every(p => p != null)
  const fields = varyDiffFields(flat.map((spec, i) => ({ spec, prompt: known ? prompts[i] : '' })))
  const out = { recorded: true, fields: [], parts: items.map(() => []) }
  let sized = false
  for (const field of fields) {
    // Width and Height say one size.
    const size = field === 'Width' || field === 'Height'
    if (size && sized) continue
    if (size) sized = true
    out.fields.push(size ? 'Size' : field)
    flat.forEach((spec, i) => out.parts[i].push(cmpValue(field, spec, prompts[i])))
  }
  return out
}

/** Two pictures: the same diff, as { recorded, fields, a, b }. */
function compareDiff(a, b) {
  const d = compareDiffN([a, b])
  return { recorded: d.recorded, fields: d.fields, a: d.parts[0], b: d.parts[1] }
}

export { compareDiff, compareDiffN };
