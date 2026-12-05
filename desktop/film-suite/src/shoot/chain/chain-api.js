// The shot chain "guide -> marks -> pictures -> shot" on the Video page (lane w9-chain-ui). Every call here
// is a route of the chain spec, the same routes Hermes calls (continuo_video_steps,
// continuo_chain_list/read/apply/plan/shoot/measure): agent result = UI result. No model name in this
// code: what a video step can do comes from its studio.video-step/1 manifest.
import { rest } from "../../shared/api/runtime.js";
import { projectRefForContext } from "../../project/context/project-state-keys.js";

const CHAIN_ID = /^ch-[0-9a-f]{8}$/
const MARK_ID = /^mk-[0-9a-f]{8}$/

/** A request id the routes accept (^[A-Za-z0-9_-]{8,64}$): one per gesture, reused on a retry. */
function chainRequestId(prefix = 'ui') {
  const rnd = Math.random().toString(36).slice(2, 12).padEnd(10, '0')
  return `${prefix}-${Date.now().toString(36)}-${rnd}`.slice(0, 64)
}

const errorText = out => {
  const e = out && out.error
  if (!e) return out ? '' : 'No answer'
  return typeof e === 'string' ? e : String(e.message || e.code || 'Refused')
}

// GET /generation/video-steps, once each time the Video page mounts (the manifests change only with the engine).
async function readVideoSteps() {
  const out = await rest('/generation/video-steps', { method: 'GET', timeoutMs: 20_000 }).catch(() => null)
  return out && Array.isArray(out.steps) ? out.steps.filter(s => s && s.schema === 'studio.video-step/1' && typeof s.id === 'string') : []
}

const post = (url, body, timeoutMs = 30_000) => rest(url, { method: 'POST', body, timeoutMs }).catch(error => ({ error: { message: String((error && error.message) || error) } }))

async function chainList(project) {
  const ref = projectRefForContext(project)
  if (!ref) return { chains: [] }
  const out = await post('/projects/chain/list', { project_ref: ref })
  return out && Array.isArray(out.chains) ? out : { chains: [], error: errorText(out) }
}

async function chainRead(project, chainId) {
  const ref = projectRefForContext(project)
  if (!ref || !CHAIN_ID.test(String(chainId || ''))) return null
  const out = await post('/projects/chain/read', { project_ref: ref, chain_id: chainId })
  return out && out.schema === 'studio.shot-chain/1' ? out : null
}

/** One apply = one revision: { revision, chain, status } or { error }. A conflict reads once and retries
 *  with the same request_id (the route replays a landed request instead of applying it twice). */
async function chainApply(project, chainId, revision, ops, { reason = '', requestId = chainRequestId() } = {}) {
  const ref = projectRefForContext(project)
  if (!ref) return { error: 'No project open: the chain belongs to a project' }
  let expected = Number(revision) || 0
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const body = { project_ref: ref, chain_id: chainId || null, expected_revision: expected, ops, by: 'artist', request_id: requestId, ...(reason ? { reason } : {}) }
    const out = await post('/projects/chain/apply', body, 120_000)
    const code = out && out.error && out.error.code
    if (code === 'chain_conflict' && attempt === 0 && chainId) {
      const fresh = await chainRead(project, chainId)
      if (fresh) { expected = fresh.revision; continue }
    }
    if (!out || out.error) return { error: errorText(out), code: code || '' }
    return out
  }
  return { error: 'The chain changed meanwhile' }
}

async function chainShoot(project, chainId, revision, clientRequestId) {
  const ref = projectRefForContext(project)
  return post('/projects/chain/shoot', { project_ref: ref, chain_id: chainId, expected_revision: revision, client_request_id: clientRequestId }, 120_000)
}

async function chainMeasure(project, chainId, studioJobId) {
  const ref = projectRefForContext(project)
  return post('/projects/chain/measure', { project_ref: ref, chain_id: chainId, studio_job_id: studioJobId }, 300_000)
}

/** The kept Image result of a "Refine in Image" hand-off comes back to its mark (bind_picture). */
async function bindKeptPicture(project, chainId, markId, imageJobId) {
  if (!CHAIN_ID.test(String(chainId || '')) || !MARK_ID.test(String(markId || ''))) return { error: 'No mark to bind to' }
  const doc = await chainRead(project, chainId)
  if (!doc) return { error: 'The chain could not be read' }
  return chainApply(project, chainId, doc.revision, [{ op: 'bind_picture', mark_id: markId, image_job_id: imageJobId }])
}

export { CHAIN_ID, MARK_ID, bindKeptPicture, chainApply, chainList, chainMeasure, chainRead, chainRequestId, chainShoot, errorText, readVideoSteps };
