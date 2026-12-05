// Migrated declarations: original text and comments preserved.
import { IMAGE_PRESENTATION } from "../../catalog/image-presentation.js";




/* ---------------------------------------------------------------------------
 * Image workbench
 *
 * Talks only to the project-owned producer routes. Three rules shape this
 * component and none of them are cosmetic:
 *
 *   - the owner scope is derived from the opened project, never typed by a user
 *   - one operation id per user-initiated run, reused on retry, so a repeated
 *     submit replays the existing job instead of paying for a second run
 *   - generation is reachable only from an explicit control; no effect, no
 *     retry loop and no mount may start one
 *
 * Storage stays in the backend: this file never reads a publication path.
 * ------------------------------------------------------------------------- */

const STATUS_POLL_LIMIT = 150
const STATUS_POLL_INTERVAL_MS = 2_000
// A failed status read is asked again after 2, 4, 8, 16, then every 30 s.
const STATUS_POLL_BACKOFF_MAX_MS = 30_000
// Only the backend not knowing the job ends following it; anything else retries.
const imageJobUnknown = errorOrPayload => {
  const e = errorOrPayload || {}
  if (e.error && e.error.code === 'job_unknown') return true
  return e.statusCode === 404 || /^404\b/.test(String(e.message || '')) || /"job_unknown"/.test(String(e.message || ''))
}
const IMAGE_TERMINAL_STATES = new Set(['ready', 'published', 'failed', 'cancelled', 'quarantined'])
// A run is finished for the user only once its picture is home. The backend
// fetches it on the status poll that sees the run finish; a failed fetch is
// retried a few times before the pane says so.
const PICTURE_FETCH_RETRIES = 3
// WP2: a failed picture read is retried after 1, 2, 4 and 8 s, then the stage says so.
const PICTURE_FETCH_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000]
const PICTURE_LOAD_FAILED = 'Couldn\u2019t load the picture'
const imageRunDone = state => state === 'ready' || state === 'published'
const imageRunSettled = payload => {
  const state = payload && payload.state
  if (!IMAGE_TERMINAL_STATES.has(state)) return false
  return state !== 'ready' || (payload && payload.picture === 'available')
}

const newOperationId = () => {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return 'imgop_' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

// Working with no project open is a first-class case, not a missing project:
// images and jobs are profile-scoped storage anyway. Scratch is its own place,
// so nothing made here lands in a project's catalog.
const SCRATCH_SCOPE = 'film_owner:scratch'

const imageOwnerScope = project => {
  const id = project && typeof project.project_id === 'string' ? project.project_id.trim() : ''
  return id ? `film_owner:${id}` : SCRATCH_SCOPE
}

const IMAGE_RUN_SPEC = Object.freeze({ ...IMAGE_PRESENTATION.run_spec })
const IMAGE_BUILDER_AXES = [
  ['character', 'Character'], ['shot', 'Framing'], ['outfit', 'Outfit'],
  ['scene', 'Scene'], ['style', 'Style'], ['lora', 'LoRA']
]
const IMAGE_BUILDER_DEFAULTS = { character: null, shot: 'none', outfit: 'free', scene: 'none', style: 'none', loras: [] }
// Free-prompt-first starts with nothing picked: a template adds only what the
// user chose, never a default character or scene.
const IMAGE_FREE_DEFAULTS = { character: null, shot: 'none', outfit: 'free', scene: 'none', style: 'none', loras: [] }
// Legend order follows the order the compiler writes the prompt in.
const IMAGE_SEGMENT_AXES = [
  ['intent', 'Intent'], ['character', 'Character'], ['palette', 'Palette'], ['shot', 'Framing'],
  ['outfit', 'Outfit'], ['scene', 'Scene'], ['style', 'Style'], ['lora', 'LoRA']
]
const IMAGE_SEGMENT_TONE = {
  intent: 'var(--ui-accent, #d9ae6b)',
  character: 'var(--ui-cyan, #6f9ba6)',
  palette: 'var(--ui-cyan, #6f9ba6)',
  shot: 'var(--ui-purple, #9e94d5)',
  outfit: 'var(--ui-orange, #db704b)',
  scene: 'var(--ui-green, #55a583)',
  style: 'var(--ui-yellow, #c08532)',
  lora: 'var(--ui-red, #e75e78)'
}
const imageAxisLabel = axis => (IMAGE_SEGMENT_AXES.find(([key]) => key === axis) || [null, axis])[1]
const isNousGirlKey = key => String(key || '').startsWith('nousgirl')
const countPromptWords = text => {
  const trimmed = (text || '').trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}
const wordCountLabel = count => `${count} ${count === 1 ? 'word' : 'words'}`
const loraInitials = label => String(label || '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const formatStrength = value => (typeof value === 'number' ? value.toFixed(1) : String(value))

// Lane w27-model item 2: a renamed tile key (catalog.key_aliases, e.g. style old_key -> new_key) still
// resolves, so a selection or a call made with the old key picks the same tile.
const imageTileKey = (catalog, axis, key) => {
  const table = catalog && catalog.key_aliases && catalog.key_aliases[axis]
  return table && typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key
}

// The deterministic assembly order of the builder prompt: the
// artist's text goes in verbatim; nothing is rewritten, only ordered.
function compileKrea2Prompt(catalog, selections, intent) {
  const kept = (intent || '').trim()
  if (!catalog || !Array.isArray(catalog.options)) {
    return { prompt: kept, segments: kept ? [{ axis: 'intent', text: kept }] : [], omitted: [], nousGirlWording: [] }
  }
  const find = (axis, key) => { const k = imageTileKey(catalog, axis, key); return catalog.options.find(option => option.axis === axis && option.key === k) }
  const segments = []
  const add = (axis, text) => { if (text) segments.push({ axis, text }) }
  const picked = {}
  for (const axis of ['character', 'shot', 'outfit', 'scene', 'style']) picked[axis] = find(axis, selections[axis])
  const loras = (Array.isArray(selections.loras) ? selections.loras : []).map(key => find('lora', key)).filter(Boolean)
  if (picked.character) add('character', picked.character.text)
  if (picked.outfit) add('outfit', picked.outfit.text)
  if (isNousGirlKey(selections.character)) add('palette', catalog.palette)
  if (picked.shot) add('shot', picked.shot.text)
  if (picked.scene && picked.scene.text) add('scene', 'She is ' + picked.scene.text + '. ')
  for (const lora of loras) if (lora.text) add('lora', lora.text + ' ')
  if (picked.style && picked.style.text) add('style', picked.style.text + ' ')
  if (kept) add('intent', kept)
  const omitted = []
  for (const axis of ['shot', 'outfit', 'scene', 'style']) {
    const option = picked[axis]
    if (!option || !option.text) omitted.push({ axis, label: imageAxisLabel(axis), option: option ? option.label : 'None', reason: 'nothing added' })
  }
  if (!loras.length) omitted.push({ axis: 'lora', label: 'LoRA', option: 'None', reason: 'nothing added' })
  for (const lora of loras) if (!lora.text) omitted.push({ axis: 'lora', label: 'LoRA', option: lora.label, reason: 'no trigger word' })
  if (!kept) omitted.push({ axis: 'intent', label: 'Intent', option: 'empty', reason: 'nothing added' })
  // The artist's framing/scene texts are written for Nous Girl. Say so when
  // another character is picked; never rewrite the text.
  const nousGirlWording = isNousGirlKey(selections.character) || !picked.character
    ? []
    : ['shot', 'outfit', 'scene', 'style'].filter(axis => picked[axis] && picked[axis].written_for_nous_girl).map(imageAxisLabel)
  return { prompt: segments.map(part => part.text).join('').trim(), segments, omitted, nousGirlWording }
}

// The catalog carries each option's English name (label_en, group_en) next to the
// artist's label; the page shows the English one. Anything without one shows as is.
const imageOptionLabel = option => (option ? (option.neutral ? 'None' : option.label_en || option.label) : '')
const imageGroupLabel = option => (option ? option.group_en || option.group || '' : '')

const joinWithAnd = items => items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]

export { imageTileKey, IMAGE_BUILDER_AXES, IMAGE_BUILDER_DEFAULTS, IMAGE_FREE_DEFAULTS, IMAGE_RUN_SPEC, IMAGE_SEGMENT_AXES, IMAGE_SEGMENT_TONE, IMAGE_TERMINAL_STATES, PICTURE_FETCH_BACKOFF_MS, PICTURE_FETCH_RETRIES, PICTURE_LOAD_FAILED, SCRATCH_SCOPE, STATUS_POLL_BACKOFF_MAX_MS, STATUS_POLL_INTERVAL_MS, STATUS_POLL_LIMIT, compileKrea2Prompt, countPromptWords, formatStrength, imageAxisLabel, imageGroupLabel, imageJobUnknown, imageOptionLabel, imageOwnerScope, imageRunDone, imageRunSettled, isNousGirlKey, joinWithAnd, loraInitials, newOperationId, wordCountLabel };
