// Lane p5b-vid (VID-058 / VID-016, charter Video decision 1): the Video page's ONE Mode switch, derived from what the
// selected model's catalog targets declare; no target id is named here or in the view.
//   mode text_to_video                      -> Text
//   mode image_to_video (one first-frame image role) -> Picture
//   mode keyframes_to_video                 -> Keyframes
//   mode references_to_video                -> References
//   mode video_continuation (with or without continuation_role) -> Continue
// Inside Continue the Direction is the target's continuation_role: extend -> Extend, prepend -> Prepend,
// bridge -> Fill gap (only the roles the model declares).
// Sampling is not a mode. Rule (read from the catalog): when one model holds two targets of the same mode and only
// one of them declares the sampling controls (steps / sampler_name / scheduler) the other lacks, the target WITHOUT
// them is that mode's target and the other one is its sampling variant; it is reached from the Sampling section
// (a switch there), and choosing it never changes Mode. Two same-mode targets that both (or neither) declare those
// controls are not variants: the first in catalog order is the mode's target.

const VIDEO_MODES = [['text', 'Text'], ['picture', 'Picture'], ['keyframes', 'Keyframes'], ['references', 'References'], ['continue', 'Continue']]
const CATALOG_MODE = { text_to_video: 'text', image_to_video: 'picture', keyframes_to_video: 'keyframes', references_to_video: 'references', video_continuation: 'continue' }
const DIRECTIONS = [['extend', 'Extend'], ['prepend', 'Prepend'], ['bridge', 'Fill gap']]
const SAMPLING_IDS = ['steps', 'sampler_name', 'scheduler']

/** The Mode id of one catalog target ('' when the catalog mode is none the page knows). */
function videoModeOf(target) {
  if (!target) return ''
  if (target.continuation_role) return 'continue'
  return CATALOG_MODE[target.mode] || CATALOG_MODE[target.input_kind] || ''
}

const hasSampling = target => Array.isArray(target && target.controls) && target.controls.some(c => c && SAMPLING_IDS.includes(c.id))

/** [{ id, label, target, targets, variant }] in the order Text · Picture · Keyframes · References · Continue, only declared modes.
 *  target = the mode's own target (Continue: the first declared direction); targets = every target the mode covers;
 *  variant = the sampling variant of that mode (or null). */
function videoModes(list) {
  const targets = (list || []).filter(Boolean)
  const out = []
  for (const [id, label] of VIDEO_MODES) {
    const own = targets.filter(t => videoModeOf(t) === id)
    if (!own.length) continue
    if (id === 'continue') {
      const dirs = continueDirections(own)
      out.push({ id, label, target: dirs.length ? dirs[0].target : own[0], targets: own, variant: null })
      continue
    }
    const plain = own.filter(t => !hasSampling(t)), rich = own.filter(hasSampling)
    const variant = plain.length && rich.length ? rich[0] : null
    out.push({ id, label, target: variant ? plain[0] : own[0], targets: own, variant })
  }
  return out
}

/** [{ id, label, target }] for the continuation roles the model declares, in the order Extend · Prepend · Fill gap. */
function continueDirections(list) {
  const targets = (list || []).filter(t => t && t.continuation_role)
  return DIRECTIONS.map(([id, label]) => { const target = targets.find(t => t.continuation_role === id); return target ? { id, label, target } : null }).filter(Boolean)
}

/** The Mode entry that holds the target id (or null). */
function videoModeFor(modes, targetId) {
  return (modes || []).find(m => m.targets.some(t => t.id === targetId)) || null
}

export { continueDirections, videoModeFor, videoModeOf, videoModes }
