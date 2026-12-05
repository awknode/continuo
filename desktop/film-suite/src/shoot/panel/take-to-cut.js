// Video page, Take tab primary "Add to cut" (lane w4-video, board E12): the shown take goes to the end
// of the cut's picture track in ONE /projects/timeline/apply with the agent's own verb (append, the
// body continuo_timeline_apply takes), one revision = one undo step in Cut. The page stays on Video;
// the Cut reads the change through timeline.changed. Only a finished take of an open project goes in.
import { rest } from "../../shared/api/runtime.js";
import { projectRefForContext } from "../../project/context/project-state-keys.js";
import { isTakeId } from "../../timeline/ops/timeline-take-ids.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";

/** Why the take cannot go in ('' = it can). */
function cutBlock(project, job, state) {
  if (!project) return 'No project open: the cut belongs to a project'
  if (!job || state !== 'done' || !job.savedPath) return 'Only a finished take goes into the cut'
  if (!isTakeId(job.id)) return 'This take is not in the project ledger'
  return ''
}

/** The apply body (also what Hermes sends with continuo_timeline_apply). */
function cutApplyBody(project, revision, job, label) {
  return { project_ref: projectRefForContext(project), expected_revision: revision, by: 'artist', label: `Video: add ${label} to the cut`.slice(0, 120),
    ops: [{ op: 'append', clip: { source: { kind: 'take', ref: job.id }, label: String(label || '').slice(0, 80) } }] }
}

/** Adds the take; answers { ok, text }. One retry when the cut moved between read and apply. */
async function addTakeToCut(project, job, label) {
  const ref = projectRefForContext(project)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const read = await rest('/projects/timeline/read', { method: 'POST', body: { project_ref: ref, resolve: false }, timeoutMs: 30_000 })
    if (!read || read.error) return { ok: false, text: tidyError(String((read && read.error && (read.error.message || read.error)) || 'The cut could not be read')) }
    const revision = Number(read.revision) || 0
    const out = await rest('/projects/timeline/apply', { method: 'POST', body: cutApplyBody(project, revision, job, label), timeoutMs: 60_000 })
    const code = out && out.error && (out.error.code || '')
    if (code === 'timeline_conflict' && attempt === 0) continue
    if (!out || out.error) return { ok: false, text: tidyError(String((out && out.error && (out.error.message || out.error)) || 'The take could not be added')) }
    return { ok: true, revision: out.revision, text: `${label} is in the cut, at the end of V1 · Ctrl+Z in Cut undoes` }
  }
  return { ok: false, text: 'The cut changed meanwhile' }
}

export { addTakeToCut, cutApplyBody, cutBlock };
