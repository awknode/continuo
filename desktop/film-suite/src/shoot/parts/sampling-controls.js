// Sampling controls (steps, sampler, scheduler) of a sampling-state target.
// A target gets them only when its catalog record declares them; the values
// live in the project-state fields h3Steps / h3Sampler / h3Scheduler (draft
// text, '' = not chosen yet). A target that declares none of them sends and
// stores exactly what it did before these fields existed.
import { catalogControls } from "../../catalog/targets/derive-provider-target.js";

const SAMPLING_FIELDS = Object.freeze({ steps: 'h3Steps', sampler_name: 'h3Sampler', scheduler: 'h3Scheduler' })
const SAMPLING_IDS = Object.freeze(Object.keys(SAMPLING_FIELDS))

/** The sampling controls the target declares, in catalog order. */
const samplingControls = target => catalogControls(target).filter(control => SAMPLING_IDS.includes(control.id))

/** The three draft texts from Shoot state, keyed by control id. */
const samplingValues = state => ({ steps: state.h3Steps, sampler_name: state.h3Sampler, scheduler: state.h3Scheduler })

/** The /submit args the declared sampling controls add (empty text = catalog default). */
function samplingArgs(target, state) {
  const values = samplingValues(state)
  const args = {}
  for (const control of samplingControls(target)) {
    const raw = values[control.id]
    if (control.kind === 'integer') args[control.id] = Number(raw === '' || raw === undefined ? control.default : raw)
    else args[control.id] = raw || control.default
  }
  return args
}

/** Why the sampling controls block Generate ('' = they do not). An empty Steps
 *  blocks too: the field would show nothing while a default is sent. */
function samplingBlocker(target, state, labelOf) {
  const values = samplingValues(state)
  for (const control of samplingControls(target)) {
    const text = String(values[control.id] ?? '').trim()
    if (control.kind === 'integer') {
      const n = Number(text)
      const min = Number(control.min), max = Number(control.max)
      if (!/^\d+$/.test(text) || (Number.isFinite(min) && n < min) || (Number.isFinite(max) && n > max)) return `${labelOf(control)} must be a whole number from ${min} to ${max}`
    } else if (text && !(Array.isArray(control.options) ? control.options : []).some(option => String(option) === text)) {
      return `${labelOf(control)} is not offered by this model`
    }
  }
  return ''
}

/** The catalog defaults as draft text, for a target seen for the first time. */
function samplingDefaults(target) {
  const out = {}
  for (const control of samplingControls(target)) out[SAMPLING_FIELDS[control.id]] = control.default === undefined || control.default === null ? '' : String(control.default)
  return out
}

/** The draft texts restored from a recorded take's args. */
const samplingFromArgs = args => ({
  h3Steps: typeof args.steps === 'number' ? String(args.steps) : '',
  h3Sampler: typeof args.sampler_name === 'string' ? args.sampler_name : '',
  h3Scheduler: typeof args.scheduler === 'string' ? args.scheduler : ''
})

/** Do the controls hold this take's sampling args? (A take without them matches.) */
const samplingMatches = (args, state) =>
  (args.steps === undefined || Number(args.steps) === Number(state.h3Steps)) &&
  (args.sampler_name === undefined || args.sampler_name === state.h3Sampler) &&
  (args.scheduler === undefined || args.scheduler === state.h3Scheduler)

export { SAMPLING_FIELDS, SAMPLING_IDS, samplingArgs, samplingBlocker, samplingControls, samplingDefaults, samplingFromArgs, samplingMatches, samplingValues };
