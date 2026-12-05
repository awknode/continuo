// The receiving side of the Script -> Image handoff (lane w6-link items 1 and 3).
// "+ Frame" on a Script shot hands Image { shot_id, reference }. The shot stays with the Image create
// entry until another "Use these settings" replaces it: every Generate sends it (shot_id on submit, kept
// in the job's studio.recipe/1), and Keep makes the picture that shot's frame on the backend, so a reload
// between Generate and Keep keeps the link. The reference is the previous shot's kept frame of the same
// scene: it goes into the chosen model's reference slot when the catalog gives it one, else nowhere; the
// artist removes it with the slot's x like any reference.
import { atom, useValue } from "@hermes/plugin-sdk";
import { useEffect, useRef } from "../../shared/util/react.js";
import { $imageRestoreRequest, $shootContext } from "../../shared/api/state.js";
import { bindKeptPicture } from "../../shoot/chain/chain-api.js";
import { $chainStale } from "../../shoot/chain/use-shot-chain.js";

// { shot_id, label, reference: imgjob id | null, placed: false } or null.
const $imageFrameShot = atom(null)
// Lane w9-chain-ui: "Refine in Image" on a Video mark hands { chain_id, mark_id, reference: the still } the
// same way. The first picture kept after it (not kept before the hand-off) comes back to that mark through
// /projects/chain/apply bind_picture, once; any other restore clears it.
const $imageFrameMark = atom(null)
const CHAIN_ID = /^ch-[0-9a-f]{8}$/
const MARK_ID = /^mk-[0-9a-f]{8}$/
const SHOT_ID = /^sh-[0-9a-f]{8}$/
const JOB_ID = /^imgjob_[0-9a-f]{32}$/

/** A restore request from the Script sets the frame shot; any other restore clears it. */
function takeFrameRequest(request) {
  const shot = request && SHOT_ID.test(String(request.shot_id || '')) ? request.shot_id : null
  const mark = request && CHAIN_ID.test(String(request.chain_id || '')) && MARK_ID.test(String(request.mark_id || '')) ? request : null
  const reference = request && JOB_ID.test(String(request.reference || '')) ? request.reference : null
  $imageFrameShot.set(shot || mark ? { shot_id: shot, label: String(request.label || ''), reference, placed: false } : null)
  $imageFrameMark.set(mark ? { chain_id: mark.chain_id, mark_id: mark.mark_id, reference, before: new Set(reference ? [reference] : []), bound: false } : null)
}

/** The shot the next Generate makes a frame for (submit body field), or {}. */
function frameShotBody() {
  const f = $imageFrameShot.get()
  return f && f.shot_id ? { shot_id: f.shot_id } : {}
}

/** The model's reference slot (catalog media_roles): an image role that takes 'reference'. */
function referenceSlot(descriptor) {
  const roles = (descriptor && Array.isArray(descriptor.media_roles)) ? descriptor.media_roles : []
  return roles.find(r => r && (r.kind === 'image' || !r.kind) && Array.isArray(r.roles) && r.roles.includes('reference') && (r.max || 0) >= 1) || null
}

/** Place the pending reference once the model is known: its reference slot gets exactly it; no slot, none. */
function placeFrameReference(target) {
  const f = $imageFrameShot.get()
  if (!f || f.placed || !target) return null
  $imageFrameShot.set({ ...f, placed: true })
  const slot = referenceSlot(target.descriptor)
  if (!f.reference || !slot) return { placed: false, slot: slot ? slot.id : null }
  // First in the slot; references the artist already chose there stay behind it (within the slot's max).
  const rows = ((target.media || {})[slot.id] || []).filter(r => r.image_producer_job_id !== f.reference)
  target.setMedia(slot.id, [{ image_producer_job_id: f.reference, role: 'reference' }, ...rows].slice(0, slot.max || 1))
  return { placed: true, slot: slot.id }
}

/** In the Image module: "Use these settings" (Media) and "+ Frame" (Script) arrive as one restore request. */
function useRestoreRequest({ ready, setView, setCompare, restoreSettings }) {
  const restoreRequest = useValue($imageRestoreRequest)
  useEffect(() => {
    if (!restoreRequest || !ready) return
    $imageRestoreRequest.set(null)
    setView('result')
    setCompare(null)
    takeFrameRequest(restoreRequest)
    restoreSettings({ prompt: restoreRequest.prompt, render_spec: restoreRequest.render_spec }, restoreRequest.label)
  }, [restoreRequest, ready])
}

/** The mark hand-off: the result kept in Image after it is bound to the mark (exactly one bind_picture). */
async function bindKeptToMark(fresh) {
  const m = $imageFrameMark.get()
  if (!m || m.bound || !JOB_ID.test(String(fresh || '')) || m.before.has(fresh)) return null
  $imageFrameMark.set({ ...m, bound: true })
  const context = $shootContext.get()
  const out = await bindKeptPicture(context && context.project, m.chain_id, m.mark_id, fresh)
  if (!out.error) $chainStale.set($chainStale.get() + 1)
  return { image_job_id: fresh, ...out }
}

/** In the Image module: place the "+ Frame" reference once the chosen model (and so its reference slot) is known. */
function useFrameReferencePlacement(w) {
  const frameShot = useValue($imageFrameShot)
  const frameMark = useValue($imageFrameMark)
  useEffect(() => {
    if (frameShot && !frameShot.placed && w.modelCatalogState !== 'loading') placeFrameReference(w.imageTarget)
  }, [frameShot, w.modelCatalogState, w.imageTarget.targetId])
  // A result is "kept there" when this window saw it unkept and then kept (Keep, or Keep in a Vary cell
  // opened large); opening a picture kept long ago binds nothing.
  const unkept = useRef(new Set())
  const jobId = w.job && w.job.image_producer_job_id
  useEffect(() => {
    if (!frameMark || frameMark.bound || !jobId) return
    if (!w.keptAs) { unkept.current.add(jobId); return }
    if (unkept.current.has(jobId)) void bindKeptToMark(jobId)
  }, [frameMark, jobId, w.keptAs])
}

/** w15-img item 4 (GEM-049; DESIGN-PRINCIPLES §1 "Making and assigning are separate places"): the plan slot this
 * Create entry was started from ("Script · Scene 1 · Shot 1.1"), shown as one quiet context line; '' when none. */
function useFrameContext() {
  const frameShot = useValue($imageFrameShot)
  return frameShot ? String(frameShot.label || '').slice(0, 120) : ''
}

export { $imageFrameMark, $imageFrameShot, bindKeptToMark, frameShotBody, placeFrameReference, referenceSlot, takeFrameRequest, useFrameContext, useFrameReferencePlacement, useRestoreRequest };
