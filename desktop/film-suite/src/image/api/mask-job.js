// One client for /image/mask-job (studio.image-mask-job/1): the R3 Object tool and the AI masks
// both ask through it, so they poll the same way and say the same thing when it fails.
import { rest } from "../../shared/api/runtime.js";

export const MASK_JOB_SCHEMA = 'studio.image-mask-job/1'
const ROUNDS = 60 // each POST waits up to wait_ms on the backend: 60 x 15 s

// The request body for one picture made by the image engine.
export const maskJobBody = (scope, pictureJob, req) => ({ schema: MASK_JOB_SCHEMA, owner_scope: scope, picture: { image_producer_job_id: pictureJob }, ...req, wait_ms: 15_000 })

// Polls until the job is not running. Answers the job, or null when `stale()` says the caller moved on.
// A route error (no state) throws; a failed job is answered as it is.
export async function maskJob(body, stale = () => false) {
  let answer = null
  for (let round = 0; round < ROUNDS; round++) {
    answer = await rest('/image/mask-job', { method: 'POST', body, timeoutMs: 30_000 })
    if (stale()) return null
    if (!answer || answer.state !== 'running') break
  }
  if (!answer || (answer.error && !answer.state)) throw new Error((answer && answer.error && answer.error.message) || 'The mask job failed')
  return answer
}

// What the artist reads (UI standard §3: the suite says what they get, not what the engine is).
// `what` names the thing: 'Object selection', 'AI masks'.
export function maskJobFailText(error, what = 'AI masks') {
  const code = error && error.code
  if (code === 'comfyui_unreachable') return 'Image engine off'
  if (code === 'mask_node_missing' || code === 'mask_model_missing') return `${what} needs a part the image engine is missing: ${String((error && error.message) || '').replace(/^ComfyUI has no /, '')}`
  if (code === 'mask_job_timeout') return 'Finding took too long'
  return 'The mask could not be found'
}

// A thrown request (no answer at all): the engine or the route.
export function maskJobThrownText(error, what = 'AI masks') {
  const raw = String((error && error.message) || error || '')
  if (/^404\b/.test(raw)) return `${what} ${what.endsWith('s') ? 'are' : 'is'} not available in this version.`
  if (/unreachable|ECONN|Failed to fetch/i.test(raw)) return maskJobFailText({ code: 'comfyui_unreachable' })
  return 'The mask could not be found'
}

// Which AI kinds the engine can run now (GET /image/mask-capabilities, read-only). Answers
// { engine: 'on' | 'off', kinds: { subject: { ok, missing? }, ... } }, or null when the route is
// not there (an older backend) or the answer is not understood: then nothing is held back.
export async function maskCapabilities() {
  try {
    const a = await rest('/image/mask-capabilities', { method: 'GET', timeoutMs: 10_000 })
    return a && a.schema === 'studio.image-mask-capabilities/1' && (a.engine === 'on' || a.engine === 'off') && a.kinds && typeof a.kinds === 'object' ? a : null
  } catch { return null }
}

// Why a kind cannot be chosen now ('' = it can). Unknown capabilities hold nothing back.
export function maskKindOffText(caps, kind) {
  if (!caps) return ''
  if (caps.engine === 'off') return maskJobFailText({ code: 'comfyui_unreachable' })
  const k = caps.kinds[kind]
  return k && k.ok === false ? `Needs ${String(k.missing || 'a part')} in the image engine.` : ''
}
