// One client for /image/geometry-job (studio.image-geometry-job/1): the surface normals of a picture
// (MoGe-2 in the image engine), measured once per picture and cached by the backend.
import { rest } from "../../shared/api/runtime.js";

export const GEOMETRY_JOB_SCHEMA = 'studio.image-geometry-job/1'
const ROUNDS = 40 // each POST waits up to wait_ms on the backend: 40 x 15 s

// Polls until the job is not running. Answers the job, or null when `stale()` says the caller moved on.
export async function geometryJob(scope, pictureJob, stale = () => false) {
  const body = { schema: GEOMETRY_JOB_SCHEMA, owner_scope: scope, picture: { image_producer_job_id: pictureJob }, wait_ms: 15_000 }
  let answer = null
  for (let round = 0; round < ROUNDS; round++) {
    answer = await rest('/image/geometry-job', { method: 'POST', body, timeoutMs: 30_000 })
    if (stale()) return null
    if (!answer || answer.state !== 'running') break
  }
  if (!answer || (answer.error && !answer.state)) throw new Error((answer && answer.error && answer.error.message) || 'The shape could not be read')
  return answer
}

// What the artist reads when the shape cannot be measured.
export function geometryFailText(error) {
  const code = error && error.code
  if (code === 'comfyui_unreachable') return 'Image engine off'
  if (code === 'geometry_node_missing' || code === 'geometry_model_missing') return `Live light needs a part the image engine is missing: ${String((error && error.message) || '').replace(/^ComfyUI has no /, '')}`
  return 'The shape of the picture could not be read'
}
