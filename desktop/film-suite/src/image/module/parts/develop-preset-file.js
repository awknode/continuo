// Preset files (Adjust > Presets > Export… / Import…): the presets as one JSON document, like
// darktable's .dtstyle and Lightroom's preset files (no format of either). A group keeps only the
// values that differ from neutral; a group present with no values is neutral but part of the preset.
import { DEVELOP_GROUPS, DEVELOP_SCHEMA, developGroup, developItems } from "../../develop/develop-doc.js";

export const PRESET_FILE_SCHEMA = 'studio.image-develop-presets/1'
export const PRESET_FILE_CHARS = 524_288
const GROUP_IDS = DEVELOP_GROUPS.map(g => g.id)
const NAME_MAX = 40

function compactGroup(id, vals) {
  const out = {}
  for (const c of developItems(developGroup(id))) if (c.id in vals && JSON.stringify(vals[c.id]) !== JSON.stringify(c.def)) out[c.id] = vals[c.id]
  return out
}
/** The file document for `list` ([[name, { groups, off }], ...]), in list order. */
export function presetFileOf(list) {
  return { schema: PRESET_FILE_SCHEMA, develop: DEVELOP_SCHEMA, presets: list.map(([name, e]) => ({ name, groups: Object.fromEntries(Object.keys(e.groups).map(id => [id, compactGroup(id, e.groups[id])])), ...(e.off.length ? { off: [...e.off] } : {}) })) }
}
export const presetFileName = list => (list.length === 1 ? `${list[0][0].replace(/[\\/:*?"<>|]+/g, '').trim() || 'Preset'}.json` : `Continuo presets (${list.length}).json`)
/** `base`, or `base (2)`, `base (3)` … that is not in `taken` (cut to the name limit). */
export function presetUniqueName(base, taken) {
  if (!taken.has(base)) return base
  for (let k = 2; ; k++) { const s = ` (${k})`, n = base.slice(0, NAME_MAX - s.length).trimEnd() + s; if (!taken.has(n)) return n }
}
const isObj = v => v && typeof v === 'object' && !Array.isArray(v)
/**
 * Read a preset file. `read(raw)` turns { groups, off } into a stored entry. Every preset is checked
 * before any is used: one bad preset rejects the file with the reason.
 */
export function presetFileRead(text, read, max) {
  if (typeof text !== 'string' || text.length > PRESET_FILE_CHARS) return { ok: false, reason: 'Not a preset file: it is larger than 512 KB' }
  let doc
  try { doc = JSON.parse(text) } catch { return { ok: false, reason: 'Not a preset file: it is not JSON' } }
  if (!isObj(doc) || typeof doc.schema !== 'string' || !doc.schema.startsWith('studio.image-develop-presets/')) return { ok: false, reason: 'Not a Continuo preset file' }
  if (doc.schema !== PRESET_FILE_SCHEMA || doc.develop !== DEVELOP_SCHEMA) return { ok: false, reason: `This preset file version is not supported (${String(doc.schema).slice(0, 60)})` }
  if (Object.keys(doc).some(k => !['schema', 'develop', 'presets'].includes(k))) return { ok: false, reason: 'Not a preset file: unknown fields' }
  if (!Array.isArray(doc.presets) || !doc.presets.length) return { ok: false, reason: 'The file holds no presets' }
  if (doc.presets.length > max) return { ok: false, reason: `The file holds ${doc.presets.length} presets; up to ${max} fit` }
  const out = []
  for (const [i, p] of doc.presets.entries()) {
    const label = isObj(p) && typeof p.name === 'string' ? `Preset “${p.name.slice(0, NAME_MAX)}”` : `Preset ${i + 1}`
    if (!isObj(p) || Object.keys(p).some(k => !['name', 'groups', 'off'].includes(k))) return { ok: false, reason: `${label}: unknown fields` }
    const name = typeof p.name === 'string' ? p.name : ''
    if (!name || name.length > NAME_MAX || name !== name.trim().replace(/\s+/g, ' ')) return { ok: false, reason: `${label}: the name must be 1 to ${NAME_MAX} characters` }
    if (!isObj(p.groups) || !Object.keys(p.groups).length) return { ok: false, reason: `${label}: no adjustment groups` }
    for (const [id, vals] of Object.entries(p.groups)) {
      const g = developGroup(id)
      if (!g) return { ok: false, reason: `${label}: unknown group “${id.slice(0, 30)}”` }
      if (!isObj(vals)) return { ok: false, reason: `${label}: ${g.label} is not a list of values` }
      for (const [k, v] of Object.entries(vals)) {
        const c = developItems(g).find(x => x.id === k)
        if (!c) return { ok: false, reason: `${label}: ${g.label} has no control “${k.slice(0, 30)}”` }
        if (c.kind === 'points' ? !Array.isArray(v) || v.some(pt => !Array.isArray(pt) || pt.length !== 2 || pt.some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1))
          : typeof v !== 'number' || !Number.isFinite(v) || v < c.min || v > c.max) return { ok: false, reason: `${label}: ${g.label} ${c.name || c.label} is out of range` }
      }
    }
    if (p.off !== undefined && (!Array.isArray(p.off) || p.off.some(id => !GROUP_IDS.includes(id) || !(id in p.groups)))) return { ok: false, reason: `${label}: the switched-off groups are invalid` }
    const entry = read({ groups: p.groups, off: p.off || [] })
    if (!entry) return { ok: false, reason: `${label}: no adjustment groups` }
    out.push([name, entry])
  }
  return { ok: true, presets: out }
}
/** Save `text` as a file through the app's download door (Hermes asks where, Downloads by default). */
export function presetFileDownload(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a')
  a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
