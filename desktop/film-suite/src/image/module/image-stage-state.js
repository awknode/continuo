import { IMAGE_TERMINAL_STATES, imageRunDone } from "../builder-model/status-poll-limit.js";
import { liveOverlayLine } from "../live-preview/live-poll-ms.js";

// WP2: the one place a run's stage status is decided. The stage centre is the
// only per-run status on the Image surface (the page's jobs pill is the only
// other one); caption, footer and button never repeat it.
//
//   idle | queued | running (step n/N when the live preview knows it)
//   | fetching (the run is done, its picture is on its way) | shown
//   | failed (reason, and which Retry applies: follow | picture | generate)
//
// Inputs are the followed job, the pane issue, the picture on the stage, the
// live-preview answer for this job and the elapsed clock.
// The backend's finite reason codes (generation/contract.py REASON_CODES) in plain words. A raw code never
// reaches the stage; an unknown code shows the state word alone.
const IMAGE_FAILURE_TEXT = {
  execution_failed: 'the image engine stopped with an error',
  out_of_memory: 'not enough memory', // lane w24-rest (GEM-056)
  output_invalid: 'the picture came back unreadable',
  output_missing: 'no picture came back',
  save_failed: 'the picture could not be saved',
  unreachable: 'the image engine is unreachable',
  provider_busy: 'the image engine is busy',
  provider_refused: 'refused by the image engine',
  rate_limited: 'too many runs at once',
  job_lost: 'the run was lost',
  submission_unknown: 'unclear whether the run started',
  missing_model: 'a model file is missing',
  missing_node: 'a node the model needs is missing',
  incompatible_node_schema: 'setup check failed',
  unverified_runtime: 'setup check failed',
  workflow_drift: 'setup check failed',
  invalid_request: 'the settings were refused',
  auth_required: 'no access key set up',
  moderated: 'moderated',
  // w6-gptimage: GPT Image through the ChatGPT (Codex) subscription.
  not_connected: 'Not connected',
  limit_reached: 'Limit reached'
}
const imageFailureText = code => (typeof code === 'string' && IMAGE_FAILURE_TEXT[code]) || ''

function imageStageState({ job, issue, picture, live, elapsed }) {
  const state = job && typeof job.state === 'string' ? job.state : ''
  if (!state) return { kind: 'idle', text: '', reason: '', retry: '' }
  if (picture) return { kind: 'shown', text: '', reason: '', retry: '' }
  const reason = String(issue || '')
  const clock = elapsed ? ` · ${elapsed}` : ''
  if (!IMAGE_TERMINAL_STATES.has(state)) {
    if (reason) return { kind: 'failed', text: reason, reason, retry: 'follow' }
    const steps = live && Number.isInteger(live.step) && Number.isInteger(live.total) && live.total > 0
    if (steps) return { kind: 'running', text: liveOverlayLine(live), reason: '', retry: '', step: live.step, total: live.total }
    if (state === 'queued') return { kind: 'queued', text: `Waiting${clock}`, reason: '', retry: '' }
    return { kind: 'running', text: `Running${clock}`, reason: '', retry: '' }
  }
  if (imageRunDone(state)) {
    if (reason) return { kind: 'failed', text: reason, reason, retry: 'picture' }
    return { kind: 'fetching', text: 'Bringing the picture in…', reason: '', retry: '' }
  }
  const word = state === 'failed' ? 'Failed' : state === 'cancelled' ? 'Cancelled' : 'Needs your OK'
  const why = imageFailureText(job.failure_reason || job.quarantine_reason) || reason
  return { kind: 'failed', text: why ? `${word} — ${why}` : word, reason: why || word, retry: state === 'cancelled' ? '' : 'generate' }
}

/** w35-ui item 15 (critic run 2 #17): the stage after Stop. A run cancelled before its picture came home never leaves
 *  a black stage: the picture shown before it (with its prompt, settings, kept name and id) comes back, "Cancelled"
 *  only as a quiet pill (``back``). ``ref`` remembers the last stage that had a picture. */
function stageAfterCancel(ref, { job, jobId, shownPicture, opened, picture, prompt, spec, keptAs, id, title = '' }) {
  if (picture && id) ref.current = { picture, prompt, spec, keptAs, id, title }
  const last = ref.current
  const back = Boolean(job && job.state === 'cancelled' && !shownPicture && !opened && last && last.id !== jobId)
  return back ? { ...last, back } : { picture, prompt, spec, keptAs, id, back, title }
}

export { imageFailureText, imageStageState, stageAfterCancel };
