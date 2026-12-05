// Lane w27-model (HER-013): Hermes chooses the Image model the way the hand does. Create: the family button's list
// (fim-model-header.js pick: imageTarget.select + recents), its preset chips (a catalog model's variants; Krea 2's
// Turbo / Raw = applyPreset) and Krea 2's Model files (setFileChoice for the Model role). A family under
// "Not available" is refused with the row's own reason (its tooltip text). Edit: the operation's Model select
// (use-image-generative.js setEditModel), where a model the matrix measured weak (the † mark) is chosen and answers
// its measured reason as applied.warning. Reference: Photoshop / Lightroom scripting set the control the panel shows;
// a choice the panel refuses is an error naming why.
import { IMAGE_PRESENTATION } from "../../catalog/image-presentation.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { IMAGE_PRESET_IDS, imageFamilyRows, imageVariantRunnable } from "../model/fim-controls-open-key.js";

const FIM_MODEL_RECENTS_KEY = 'filmSuite.image.modelRecents'

/** The picker's recents (most recent first, at most 8). */
function imageModelRecents() {
  const saved = storageGet(FIM_MODEL_RECENTS_KEY, [])
  return Array.isArray(saved) ? saved.filter(id => typeof id === 'string').slice(0, 8) : []
}

/** One pick of a family (and preset) as the picker makes it: the target follows, the family moves to the top of recents. */
function imagePickFamily(imageTarget, familyId, variantId) {
  if (imageTarget) imageTarget.select(familyId, variantId)
  const next = [familyId, ...imageModelRecents().filter(id => id !== familyId)].slice(0, 8)
  storageSet(FIM_MODEL_RECENTS_KEY, next)
  return next
}

const builtIn = () => IMAGE_PRESENTATION.family.id

function createModel(p, live, refuse) {
  const cat = live.modelCatalog
  if (!cat || !Array.isArray(cat.families)) return refuse('image_model_list_unavailable', 'The model list is not loaded.')
  const rows = imageFamilyRows(cat)
  const row = rows.find(r => r.id === p.family)
  if (!row) return refuse('image_model_unknown', `No model ${p.family} (${rows.filter(r => r.runnable).map(r => r.id).join(', ')}).`)
  if (!row.runnable) return refuse('image_model_unavailable', `${row.label} cannot be picked: ${row.reason}`)
  const family = cat.families.find(f => f.id === p.family)
  const isBuiltIn = p.family === builtIn()
  let variantId
  if (p.variant !== undefined) {
    if (isBuiltIn) {
      // The built-in model's chips are Turbo and Raw (applyPreset), as in the header.
      if (!IMAGE_PRESET_IDS.includes(p.variant)) return refuse('image_model_variant_unknown', `${row.label} presets are ${IMAGE_PRESET_IDS.join(', ')}.`)
    } else {
      const chips = family.variants.filter(v => v.suite_targets && v.suite_targets.length)
      const v = chips.find(x => x.id === p.variant)
      if (!v) return refuse('image_model_variant_unknown', `${row.label} presets are ${chips.map(x => x.id).join(', ')}.`)
      if (!imageVariantRunnable(v)) return refuse('image_model_unavailable', `${row.label} ${v.label} cannot be picked: ${(v.evidence && v.evidence.reason) || 'not runnable'}`)
      variantId = v.id
    }
  }
  let fileChoice = null
  if (p.file !== undefined) {
    // Only the built-in model has a Model files chooser; a catalog model's files are its descriptor's.
    if (!isBuiltIn) return refuse('image_control_not_offered', `${row.label} has no Model files choice.`)
    const spec = live.specV2
    if (!spec || !live.setFileChoice) return refuse('image_control_not_offered', 'Model files are not offered by this backend.')
    const prof = p.variant || live.profile
    const defaults = ((spec.profiles[prof] || spec.profiles.turbo) || {}).files || {}
    const offered = (Array.isArray(spec.files.diffusion_model) ? spec.files.diffusion_model : []).filter(item => item.installed).map(item => item.name)
    const listed = live.liveFiles && live.liveFiles.roles && Array.isArray(live.liveFiles.roles.diffusion_model) ? live.liveFiles.roles.diffusion_model.map(item => item.name) : []
    const all = [...new Set([...offered, ...listed])]
    if (!all.includes(p.file)) return refuse('image_model_file_invalid', `${p.file} is not in the Model files list (${all.join(', ')}).`)
    fileChoice = [prof, p.file === defaults.diffusion_model ? null : p.file]
  }
  imagePickFamily(live.imageTarget, p.family, variantId)
  if (isBuiltIn && p.variant !== undefined && live.applyPreset) live.applyPreset(p.variant)
  if (fileChoice) live.setFileChoice(fileChoice[0], 'diffusion_model', fileChoice[1])
  const preset = isBuiltIn ? (p.variant || live.profile) : variantId || (family.variants.find(imageVariantRunnable) || {}).id
  const applied = { surface: 'create', family: p.family, model: row.label, variant: preset, ...(p.file !== undefined ? { file: p.file } : {}) }
  return { ok: true, applied, note: `model · ${row.label}${preset ? ` ${preset}` : ''}${p.file ? ` · ${p.file}` : ''}` }
}

async function editModel(p, live, refuse) {
  const dev = live.develop
  if (!dev || !dev.setEditModel) return refuse('image_no_edit_picture', 'No picture open in Edit')
  if (p.variant !== undefined || p.file !== undefined) return refuse('image_control_not_offered', "Edit's Model has no presets or files.")
  if (dev.mode() !== 'generate' && !dev.setMode('generate')) return refuse('image_mode_not_ready', 'generate is not available now.')
  const done = await dev.setEditModel(p.family)
  if (!done.ok) return refuse(done.code || 'image_model_unavailable', done.reason)
  return { ok: true, applied: { surface: 'edit', family: p.family, model: done.label, operation: done.operation, ...(done.warning ? { warning: done.warning.slice(0, 240) } : {}) },
    note: done.warning ? `edit model · ${done.label} (warning: ${done.warning.slice(0, 200)})` : `edit model · ${done.label}` }
}

/** set_model {family, variant?, file?, surface?}: the picker's own path, or a refusal naming why. */
function modelBridgeAction(p, live, refuse) {
  return (p.surface || 'create') === 'edit' ? editModel(p, live, refuse) : createModel(p, live, refuse)
}

// The Ctrl+K row "Choose model…" opens the picker the header shows (null while no header is on screen).
const PICKER_OPENERS = new Set()
const onOpenModelPicker = fn => { PICKER_OPENERS.add(fn); return () => { PICKER_OPENERS.delete(fn) } }
const openModelPicker = () => { for (const fn of PICKER_OPENERS) fn(); return PICKER_OPENERS.size > 0 }
const modelPickerShown = () => PICKER_OPENERS.size > 0

export { FIM_MODEL_RECENTS_KEY, imageModelRecents, imagePickFamily, modelBridgeAction, modelPickerShown, onOpenModelPicker, openModelPicker }
