// Lane p5-vid (VID-020, charter Video decision 2): the backend catalog is the one authority and lists only local
// targets, so the list holds only the group "Local"; a group without models is never shown (no empty heading).
// Video page Model list (board E10, lane w10-video): names only, grouped "Local" and "Cloud · paid"
// (the provider's catalog location). One entry per model: the targets of one catalog model_family on
// one provider fold into one entry (MiniMax H3), Mode then picks the target; a directed provider (FLUX)
// is one entry too. Where a model runs is its group: there is no second select. When two providers in
// the same group carry a model of the same name, the entry names its provider ("Wan 3.0 · GMI Cloud").
import { providerDescriptor, targetDescriptor } from "../../catalog/descriptors.js";

const MODEL_GROUPS = ['Local', 'Cloud · paid']
// Mode words (board E10/E12): Frames | References | Text first, then the rest in catalog order.
const MODE_WORDS = { keyframes_to_video: 'Frames', references_to_video: 'References', text_to_video: 'Text' }
const MODE_ORDER = ['keyframes_to_video', 'references_to_video', 'text_to_video']
const familyKey = target => target.form_kind === 'directed' ? 'p:' + target.provider_id
  : target.model_family ? 'f:' + target.provider_id + ':' + target.model_family : 't:' + target.provider_id + ':' + target.id
const modelName = target => (target.form_kind === 'directed' && target.display_label) || String(target.label || target.id).split(' · ')[0]
const lastPart = target => { const parts = String(target.label || '').split(' · '); return parts[parts.length - 1] }
const modeRank = target => { const i = MODE_ORDER.indexOf(target.mode); return target.continuation_role ? 10 : i < 0 ? 5 : i }

/** The Mode choices of one model: one per target, the board's words, an own word where two share a mode. */
function familyModes(list) {
  const sorted = list.map((target, index) => ({ target, index })).sort((a, b) => modeRank(a.target) - modeRank(b.target) || a.index - b.index).map(x => x.target)
  const seen = new Set()
  return sorted.map(target => {
    const word = !target.continuation_role && MODE_WORDS[target.mode] && !seen.has(target.mode) ? MODE_WORDS[target.mode] : lastPart(target)
    seen.add(target.mode)
    return { id: target.id, label: word, mode: target.mode, target }
  })
}

/** [[group, [{ key, name, providerId, where, targets, value }]]] in board order. */
function shootModelGroups(wb) {
  const models = new Map()
  for (const target of wb.catalog || []) {
    const key = familyKey(target)
    if (!models.has(key)) {
      const d = providerDescriptor(target.provider_id, wb.catalog)
      const local = d.location === 'local'
      models.set(key, { key, name: modelName(target), providerId: target.provider_id, group: local ? MODEL_GROUPS[0] : MODEL_GROUPS[1], where: d.display_label || d.label || target.provider_id, targets: [] })
    }
    models.get(key).targets.push(target)
  }
  for (const model of models.values()) {
    const own = model.targets.find(t => t.id === wb.selectedTargetId && t.provider_id === wb.selectedProviderId)
    const first = model.targets[0].form_kind === 'directed' ? model.targets.find(t => t.mode === wb.mode) || model.targets[0] : familyModes(model.targets)[0].target
    model.value = (own || first).id
    model.selected = Boolean(own)
  }
  const groups = MODEL_GROUPS.map(group => [group, [...models.values()].filter(m => m.group === group)])
  for (const [, list] of groups) for (const m of list) if (list.some(o => o !== m && o.name === m.name)) m.label = `${m.name} · ${m.where}`
  return groups.filter(([, list]) => list.length).map(([group, list]) => [group, list.map(m => ({ ...m, label: m.label || m.name }))])
}

/** The model entry of the selected target (its Mode choices when it holds more than one target). */
function selectedModel(groups) {
  for (const [, list] of groups) { const hit = list.find(m => m.selected); if (hit) return hit }
  return null
}

// A failed take's levers: named only when the catalog really offers a smaller value than the take used.
function failedTakeLevers(stageEntry, catalog) {
  if (!stageEntry) return []
  if (targetDescriptor(stageEntry.providerId, stageEntry.targetId, catalog)?.form_kind === 'directed') return []
  const target = (catalog || []).find(item => item.provider_id === stageEntry.providerId && item.id === stageEntry.targetId)
  const controls = target && Array.isArray(target.controls) ? target.controls : []
  const control = id => controls.find(item => item && item.id === id) || null
  const args = stageEntry.args || {}
  // A lever is named only when the catalog really offers a smaller value
  // than the one this take used.
  const mp = control('megapixels')
  const mpLower = mp && Array.isArray(mp.options) && mp.options.some(option => Number(option) < Number(args.megapixels))
  const dur = control('duration_seconds')
  const durLower = dur && Number.isFinite(Number(dur.min)) && Number(args.duration_seconds) > Number(dur.min)
  return [mpLower ? `Megapixels (this take: ${args.megapixels})` : '', durLower ? `Duration (this take: ${args.duration_seconds} s, minimum ${dur.min} s)` : ''].filter(Boolean)
}

export { failedTakeLevers, familyModes, selectedModel, shootModelGroups }
