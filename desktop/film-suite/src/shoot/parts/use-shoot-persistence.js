// Stage F3a: useShootPersistence; preserve call position and hook order.
import { projectRefForContext, sanitizeProjectState } from "../../project/context/project-state-keys.js";
import { QUEUE_SCHEMA_VERSION } from "../../shared/api/jobs/normalize-status.js";
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { rest, store } from "../../shared/api/runtime.js";
import { MAX_REMEMBERED_JOBS, STORAGE_KEY } from "../../shared/util/constants.js";
import { useCallback, useEffect, useRef } from "../../shared/util/react.js";
import { pictureOnFirstKeyframe } from "./use-shoot-catalog.js";

// Lane w10-video item 6: the shot's state without what the project manifest owns (approvedRoots mirror
// the manifest; the backend repairs them on read, which bumps the shoot revision). A save conflict whose
// remote state equals the last state this page knew, apart from these, is not a change of the shot.
// Lane w11-video item 5 (M-81): the shot fields Reload takes from the backend when this page did not change them
// itself since it last agreed with the backend (an agent's write lands; the artist's own edits stay). Work state
// (jobs, queue) stays this page's. approvedRoots always come from the backend (they mirror the manifest).
const RELOAD_KEYS = ['mode', 'aspectRatio', 'durationText', 'audio', 'grounding', 'outputFolder', 'filename', 'prompt', 'seed', 'version', 'image', 'video', 'parent', 'keyframes',
  'musicTrack', 'musicSelection', 'selectedProviderId', 'selectedTargetId', 'drafts', 'h3Prompt', 'h3Duration', 'h3Seed', 'h3Aspect', 'h3Megapixels', 'h3Steps', 'h3Sampler', 'h3Scheduler', 'catalogDrafts']
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
// Lane p7-vid (VID-098): fields where a Hermes write wins over the page's own not-yet-saved copy (both changed it):
// Hermes' value shows, the page's own edit is handed back as one undo step (see `displaced`).
const HERMES_WINS = ['keyframes']
function mergeReloaded(local, agreed, remote, { hermes = false } = {}) {
  const merged = { ...local }
  const took = {}
  const displaced = {}
  for (const key of RELOAD_KEYS) {
    if (!remote || !Object.prototype.hasOwnProperty.call(remote, key)) continue
    let mine = agreed && Object.prototype.hasOwnProperty.call(agreed, key) ? !same(local[key], agreed[key]) : false
    if (mine && hermes && HERMES_WINS.includes(key) && !same(remote[key], agreed[key])) { mine = false; displaced[key] = local[key] }
    if (!mine && !same(local[key], remote[key])) { merged[key] = remote[key]; took[key] = remote[key] }
  }
  if (remote && Array.isArray(remote.approvedRoots) && !same(local.approvedRoots, remote.approvedRoots)) { merged.approvedRoots = remote.approvedRoots; took.approvedRoots = remote.approvedRoots }
  return { merged, took, displaced }
}
/** Lane p7-vid (VID-098): the page's own keyframes a Hermes write replaced, offered to the open keyframe editor as
 *  one undo step (the editor of this project listens). */
const KF_DISPLACED_EVENT = 'film-suite:keyframes-displaced'
function offerDisplacedKeyframes(projectId, rows) {
  if (!Array.isArray(rows) || typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try { window.dispatchEvent(new CustomEvent(KF_DISPLACED_EVENT, { detail: { projectId, rows } })) } catch { /* no DOM */ }
}
/** Lane p13b-vid item 2: a stored shot revision this page took over without shoot.changed (written elsewhere: Hermes'
 *  tool in its own process, another window), offered to History as one row with Undo (the page's values before). */
const STORED_CHANGE_EVENT = 'film-suite:shoot-stored-change'
const STORED_CHECK_MS = 3000
function offerStoredChange(projectId, revision, keys, before) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try { window.dispatchEvent(new CustomEvent(STORED_CHANGE_EVENT, { detail: { projectId, revision, keys, before } })) } catch { /* no DOM */ }
}
const shotOnly = state => { if (!state || typeof state !== 'object') return null; const { approvedRoots, ...rest } = state; return JSON.stringify(sanitizeProjectState(rest)) }

export { KF_DISPLACED_EVENT, STORED_CHANGE_EVENT }
export function useShootPersistence(ctx) {
  // The last shoot state this page and the backend agreed on (loaded or saved), for item 6.
  const agreedRef = useRef(ctx.activeProject?.shoot?.state ? shotOnly(ctx.activeProject.shoot.state) : null)
  // Item 5: the same agreed state as an object (Reload's three-way merge).
  const agreedStateRef = useRef(ctx.activeProject?.shoot?.state ? sanitizeProjectState(ctx.activeProject.shoot.state) : null)
  // Lane p8-vid (VID-107, decision 13): one autosave in flight at a time. A change scheduled meanwhile waits and then
  // saves on the revision the running save returned (the newest waiting change replaces an older waiting one).
  const saveChainRef = useRef({ busy: false, next: null })
  const runSave = useCallback(job => {
    const chain = saveChainRef.current
    if (chain.busy) { chain.next = job; return }
    chain.busy = true
    const step = current => Promise.resolve().then(current).catch(() => {}).finally(() => {
      const next = chain.next
      chain.next = null
      if (next) step(next)
      else chain.busy = false
    })
    step(job)
  }, [])
  const rememberProjectSaveIssue = useCallback((value, state) => {
    const code = value?.error?.code || value?.code || ''
    const issue = {
      kind: code === 'project_conflict' ? 'conflict' : 'failed',
      code,
      state
    }
    ctx.projectSaveIssueRef.current = issue
    ctx.setProjectSaveIssue(issue)
  }, [])

  // Item 5: put the fields Reload took from the backend into the form (setters named after the state keys).
  const applyReloaded = useCallback(took => {
    for (const [key, value] of Object.entries(took || {})) {
      const setter = ctx['set' + key[0].toUpperCase() + key.slice(1)]
      if (typeof setter === 'function') setter(value)
    }
    // Lane w20-vid (VID-025, Hermes half): a picture Hermes hands to Video (continuo_use_in_shoot, then image in
    // continuo_project_state_write) is keyframe 1 too, exactly like the page's own Use in Video hand-over
    // (use-shoot-actions.js: pictureOnFirstKeyframe replace), so MiniMax H3 Frames shows it with or without a target
    // switch. Keyframes Hermes wrote in the same revision win.
    if (took && typeof took.image === 'string' && took.image && !Object.prototype.hasOwnProperty.call(took, 'keyframes') && typeof ctx.setKeyframes === 'function') {
      ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, took.image, { replace: true }))
    }
  }, [])
  // Lane p13b-vid item 1 (VID-062): a stored revision newer than the page's wins, like Script's reload follows the
  // stored revision and like the CAS rule below (never write over a newer remote revision). Reopening the open project
  // from Start keeps this workbench mounted (keyed by the project id; picking the open project's tile only closes Start,
  // project-start-screen.js), so the page reads the stored revision itself when it is shown again, and adopts a newer
  // project.shoot handed in by open-recent. The stored fields replace the page's copy; the adoption is no change of the
  // shot, so nothing is saved back (adoptedRef: the next save waits for a real edit); a standing conflict of the old
  // copy is void (the stored revision is now the page's).
  const adoptedRef = useRef(null)
  // keepOwn (item 2, the open page): the same three-way merge as shoot.changed, the artist's own unsaved edits stay
  // and are saved on the new revision by the next autosave; without keepOwn (reopen) the stored revision wins all.
  const adoptStored = useCallback((revision, state, { keepOwn = false } = {}) => {
    if (!Number.isInteger(revision) || revision <= (Number(ctx.projectRevisionRef.current) || 0) || !state || typeof state !== 'object') return false
    if (!keepOwn && ctx.projectSaveIssueRef.current) { ctx.projectSaveIssueRef.current = null; ctx.setProjectSaveIssue(null) }
    const local = {}
    for (const key of RELOAD_KEYS) local[key] = ctx[key]
    local.approvedRoots = ctx.approvedRoots
    // agreed = the page's own copy: no field counts as the page's edit, the stored revision wins every field it holds.
    const { took } = mergeReloaded(local, keepOwn ? agreedStateRef.current : local, state)
    // Lane w26-gatefix (P8Video 1; design: a foreign save over no unsaved edit is adopted silently, one over an unsaved
    // edit of the same field shows "Project changed elsewhere"): the open page never merges a clash away. A field the
    // artist changed and the stored revision changed to another value is left to the next save, which meets the newer
    // revision as a conflict and shows the banner with the local changes kept.
    const agreedNow = agreedStateRef.current
    if (keepOwn && agreedNow && RELOAD_KEYS.some(key => Object.prototype.hasOwnProperty.call(agreedNow, key) && Object.prototype.hasOwnProperty.call(state, key) && !same(local[key], agreedNow[key]) && !same(state[key], agreedNow[key]) && !same(state[key], local[key]))) return false
    const ownEdits = keepOwn && agreedStateRef.current && RELOAD_KEYS.some(key => Object.prototype.hasOwnProperty.call(agreedStateRef.current, key) && !same(local[key], agreedStateRef.current[key]))
    ctx.projectRevisionRef.current = revision
    agreedRef.current = shotOnly(sanitizeProjectState(state))
    agreedStateRef.current = sanitizeProjectState(state)
    adoptedRef.current = ownEdits ? null : { pending: Object.keys(took).length > 0 }
    // History (shot-history.js) records the change with the page's values before it, so Undo can put them back.
    const shotKeys = Object.keys(took).filter(key => key !== 'approvedRoots')
    if (shotKeys.length) offerStoredChange(ctx.activeProject?.project_id || null, revision, shotKeys, local)
    applyReloaded(took)
    return true
  }, [applyReloaded])
  // Item 2 (VID-062): the open page follows a write it was not told about. Hermes' tools announce shoot.changed only
  // where the gateway runs them (film_events._send); a tool in its own process writes the file silently. While the Video
  // page is shown, the page reads the stored revision every few seconds (and when the window regains focus), like a
  // shared project in Resolve picks up a collaborator's save; nothing is read while its own save runs or a conflict stands.
  useEffect(() => {
    if (!ctx.surfaceVisible || !ctx.activeProject || !rest || typeof window === 'undefined') return undefined
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!projectRef) return undefined
    let busy = false
    const check = () => {
      if (busy || (typeof document !== 'undefined' && document.hidden) || saveChainRef.current.busy || ctx.projectSaveIssueRef.current) return
      busy = true
      const epoch = ctx.contextEpochRef.current
      Promise.resolve(rest('/projects/state', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 })).then(remote => {
        if (!remote || remote.error || epoch !== ctx.contextEpochRef.current || saveChainRef.current.busy || ctx.projectSaveIssueRef.current) return
        adoptStored(Number(remote?.shoot?.revision ?? remote?.revision), remote?.shoot?.state ?? remote?.state, { keepOwn: true })
      }, () => {}).finally(() => { busy = false })
    }
    const timer = setInterval(check, STORED_CHECK_MS)
    window.addEventListener('focus', check)
    return () => { clearInterval(timer); window.removeEventListener('focus', check) }
  }, [ctx.surfaceVisible, ctx.activeProject, adoptStored])
  const openedShoot = ctx.activeProject?.shoot
  useEffect(() => { adoptStored(Number(openedShoot?.revision), openedShoot?.state) }, [openedShoot])
  const shownRef = useRef(ctx.surfaceVisible)
  useEffect(() => {
    const was = shownRef.current
    shownRef.current = ctx.surfaceVisible
    if (!ctx.surfaceVisible || was || !ctx.activeProject || !rest) return
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!projectRef) return
    const epoch = ctx.contextEpochRef.current
    Promise.resolve(rest('/projects/state', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 })).then(remote => {
      if (!remote || remote.error || epoch !== ctx.contextEpochRef.current) return
      adoptStored(Number(remote?.shoot?.revision ?? remote?.revision), remote?.shoot?.state ?? remote?.state)
    }, () => {})
  }, [ctx.surfaceVisible])

  // Persist the shape of the console plus in-flight jobs: a reload or a plugin
  // hot-swap must not strand a generation the user is still paying for.
  useEffect(() => {
    if (!store && !ctx.activeProject) return
    // Item 1: the render that adopted a reopened revision (and the one that shows its fields) saves nothing.
    if (adoptedRef.current) { const adopted = adoptedRef.current; adoptedRef.current = adopted.pending ? { pending: false } : null; ctx.setContextSavePending(false); return }
    // Lane w11-video item 1: the default model is chosen when the catalog arrives; nothing is saved before.
    if (!ctx.selectedProviderId || !ctx.selectedTargetId) return
    // Lane p5-vid (VID-020): a shot stored on a paid model that is no longer offered opens on the local default
    // without a write: nothing is saved while the catalog decides (pending) nor for the fallback itself (fallback);
    // the next change (the artist's or Hermes') saves as always.
    const paidOpen = ctx.paidSelectionOpenRef?.current
    // Pending ends here once the catalog is in and still offers the stored provider (a test fixture, or a future
    // catalog): the stored choice stands, so the changes held back while the catalog decided are saved now
    // (catalog is a dependency). When the catalog does not offer it, use-shoot-catalog sets the fallback phase.
    if (paidOpen && paidOpen.phase === 'pending' && Array.isArray(ctx.catalog) && ctx.catalog.some(t => t && t.provider_id === ctx.selectedProviderId)) {
      ctx.paidSelectionOpenRef.current = null
    } else if (paidOpen) {
      if (paidOpen.phase === 'fallback') ctx.paidSelectionOpenRef.current = { phase: 'opened' }
      else if (paidOpen.phase === 'opened') ctx.paidSelectionOpenRef.current = null
      if (paidOpen.phase !== 'opened') { ctx.setContextSavePending(false); return }
    }
    ctx.setContextSavePending(true)
    const contextEpochAtSchedule = ctx.contextEpochRef.current
    const request = ctx.activeProject ? ++ctx.projectSaveRequestRef.current : ctx.projectSaveRequestRef.current
    const timer = setTimeout(() => {
      const contextState = {
        mode: ctx.mode,
        aspectRatio: ctx.aspectRatio,
        durationText: ctx.durationText,
        audio: ctx.audio,
        grounding: ctx.grounding,
        outputFolder: ctx.outputFolder,
        filename: ctx.filename,
        prompt: ctx.prompt,
        seed: ctx.seed,
        version: ctx.version,
        image: ctx.image,
        video: ctx.video,
        parent: ctx.parent,
        approvedRoots: ctx.approvedRoots,
        mediaView: ctx.mediaView,
        mediaType: ctx.mediaType,
        mediaContinuationFilter: ctx.mediaContinuationFilter,
        mediaAudit: ctx.mediaAudit,
        musicTrack: ctx.musicTrack,
        musicSelection: ctx.musicSelection,
        keyframes: ctx.keyframes,
        jobs: ctx.jobs.slice(0, MAX_REMEMBERED_JOBS),
        pending: ctx.pending,
        outgoing: ctx.outgoing,
        lastSubmitAt: ctx.lastSubmitAt,
        sequence: ctx.sequence,
        // Provider/target selection is stored separately from frozen job
        // provider/target, and the queue schema version rides along so the
        // migration hold is only armed once.
        selectedProviderId: ctx.selectedProviderId,
        selectedTargetId: ctx.selectedTargetId,
        heldQueue: ctx.heldQueue,
        queueSchemaVersion: QUEUE_SCHEMA_VERSION,
        // Per-target drafts and the in-progress H3 form survive a reload so a
        // stashed draft is never silently dropped.
        drafts: ctx.drafts,
        h3Prompt: ctx.h3Prompt,
        h3Duration: ctx.h3Duration,
        h3Seed: ctx.h3Seed,
        h3Aspect: ctx.h3Aspect,
        h3Megapixels: ctx.h3Megapixels,
        // The sampling fields travel all three together, and only once one
        // holds text, so a project that never used them keeps its exact keys.
        ...(ctx.h3Steps || ctx.h3Sampler || ctx.h3Scheduler ? { h3Steps: ctx.h3Steps, h3Sampler: ctx.h3Sampler, h3Scheduler: ctx.h3Scheduler } : {}),
        // Lane w29-fix2 item 1 (VID-166): the catalog targets' drafts, only once one exists (a project without keeps its keys).
        ...(ctx.catalogDrafts && Object.keys(ctx.catalogDrafts).length ? { catalogDrafts: ctx.catalogDrafts } : {})
      }
      if (ctx.activeProject) {
        const projectRef = projectRefForContext(ctx.activeProject)
        if (!projectRef || !rest) {
          ctx.setContextSavePending(false)
          return
        }
        const epoch = contextEpochAtSchedule
        const latest = () => request === ctx.projectSaveRequestRef.current
        runSave(async () => {
          if (epoch !== ctx.contextEpochRef.current) return
          // A conflict pauses background writes until the user chooses Reload or
          // Retry. The locally composed state stays in the issue ref and is never
          // silently replaced or written over a newer remote revision.
          // CAS conflict: never overwrites a remote revision silently.
          if (ctx.projectSaveIssueRef.current?.kind === 'conflict') {
            // Item 5: while Reload publishes, its merged state stands (the form catches up with it a render later).
            if (ctx.projectSaveIssueRef.current.publishing) { if (latest()) ctx.setContextSavePending(false); return }
            ctx.projectSaveIssueRef.current = { ...ctx.projectSaveIssueRef.current, state: contextState }
            if (latest()) ctx.setContextSavePending(false)
            return
          }
          // Lane w30-fix3 item 1 (VID-168): a state equal to the stored one the page agreed with is no change; opening a
          // page never makes a revision (Resolve / Premiere save nothing because a page was shown).
          if (!ctx.projectSaveIssueRef.current && agreedStateRef.current && same(sanitizeProjectState(contextState), agreedStateRef.current)) {
            if (latest()) ctx.setContextSavePending(false)
            return
          }
          // The revision is read when this save runs (after the previous save's answer), never when it was scheduled.
          const put = () => rest('/projects/state', {
            method: 'PUT',
            body: {
              project_ref: projectRef,
              expected_revision: ctx.projectRevisionRef.current,
              state: sanitizeProjectState(contextState)
            },
            timeoutMs: 30_000
          })
          // Item 6: a conflict where only the project's folders / metadata moved (the shot is what this page last
          // agreed with the backend) re-reads the revision and saves once more; a real change elsewhere keeps the banner.
          const healMetadataOnly = async payload => {
            if (payload?.error?.code !== 'project_conflict') return payload
            const remote = await rest('/projects/state', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 }).catch(() => null)
            const revision = Number(remote?.revision)
            if (!remote || remote.error || !Number.isInteger(revision) || revision < 1 || shotOnly(remote.state) !== (agreedRef.current ?? shotOnly(sanitizeProjectState(contextState)))) return payload
            ctx.projectRevisionRef.current = revision
            return put()
          }
          try {
            const payload = await put().then(healMetadataOnly)
            if (epoch !== ctx.contextEpochRef.current) return
            if (payload?.error) {
              // a newer change waiting behind this save is the state the issue keeps
              rememberProjectSaveIssue(payload, contextState)
              return
            }
            const revision = Number(payload?.shoot?.revision ?? payload?.revision)
            if (Number.isInteger(revision) && revision >= 1) {
              // Decision 13: an answer always advances the page's revision, also when a newer change was scheduled
              // meanwhile (that change saves next, on this revision).
              ctx.projectRevisionRef.current = Math.max(revision, Number(ctx.projectRevisionRef.current) || 0)
              agreedRef.current = shotOnly(sanitizeProjectState(contextState))
              agreedStateRef.current = sanitizeProjectState(contextState)
              if (ctx.projectSaveIssueRef.current && !ctx.projectSaveIssueRef.current.publishing) {
                ctx.projectSaveIssueRef.current = null
                ctx.setProjectSaveIssue(null)
              }
            } else {
              rememberProjectSaveIssue({ code: 'project_save_failed' }, contextState)
            }
          } catch (error) {
            if (epoch !== ctx.contextEpochRef.current) return
            rememberProjectSaveIssue(error, contextState)
          } finally {
            if (epoch === ctx.contextEpochRef.current && latest()) ctx.setContextSavePending(false)
          }
        })
        return
      }
      try {
        store.set(STORAGE_KEY, contextState)
        ctx.projectSaveIssueRef.current = null
        ctx.setProjectSaveIssue(null)
      } catch {
        rememberProjectSaveIssue({ code: 'shoot_save_failed' }, contextState)
      } finally {
        ctx.setContextSavePending(false)
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [
    ctx.activeProject,
    ctx.aspectRatio,
    ctx.audio,
    ctx.durationText,
    ctx.filename,
    ctx.grounding,
    ctx.image,
    ctx.jobs,
    ctx.keyframes,
    ctx.lastSubmitAt,
    ctx.mode,
    ctx.outputFolder,
    ctx.outgoing,
    ctx.parent,
    ctx.approvedRoots,
    ctx.mediaView,
    ctx.mediaType,
    ctx.mediaContinuationFilter,
    ctx.mediaAudit,
    ctx.musicSelection,
    ctx.musicTrack,
    ctx.pending,
    ctx.prompt,
    ctx.seed,
    ctx.sequence,
    ctx.version,
    ctx.video,
    ctx.selectedProviderId,
    ctx.selectedTargetId,
    ctx.heldQueue,
    ctx.drafts,
    ctx.h3Prompt,
    ctx.h3Duration,
    ctx.h3Seed,
    ctx.h3Aspect,
    ctx.h3Megapixels,
    ctx.h3Steps,
    ctx.h3Sampler,
    ctx.h3Scheduler,
    ctx.catalogDrafts,
    // Only while a stored paid choice waits for the catalog: re-run once the catalog is in (see above). Constant
    // null otherwise, so a catalog refresh never triggers a write.
    ctx.paidSelectionOpenRef?.current?.phase === 'pending' ? Array.isArray(ctx.catalog) : null
  ])

  // Item 5: one save of the issue's state on the current revision (Reload and Retry); a success clears the issue.
  const publish = useCallback(async (issue, epoch) => {
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!projectRef || !rest) return
    // Background saves pause while the issue stands, so the issue (not the save counter) says whether this is current.
    const payload = await rest('/projects/state', { method: 'PUT', body: { project_ref: projectRef, expected_revision: ctx.projectRevisionRef.current, state: sanitizeProjectState(issue.state) }, timeoutMs: 30_000 })
    if (epoch !== ctx.contextEpochRef.current || ctx.projectSaveIssueRef.current?.state !== issue.state) return
    if (payload?.error) { rememberProjectSaveIssue(payload, issue.state); return }
    const revision = Number(payload?.shoot?.revision ?? payload?.revision)
    if (!Number.isInteger(revision) || revision < 1) { rememberProjectSaveIssue({ code: 'project_save_failed' }, issue.state); return }
    ctx.projectRevisionRef.current = revision
    agreedRef.current = shotOnly(sanitizeProjectState(issue.state))
    agreedStateRef.current = sanitizeProjectState(issue.state)
    ctx.projectSaveIssueRef.current = null
    ctx.setProjectSaveIssue(null)
  }, [ctx.activeProject, rememberProjectSaveIssue])

  const reloadProjectState = useCallback(async opts => {
    // Lane p7-vid (VID-098): a Hermes write that met this page's save conflict reloads with Hermes winning the keyframes.
    const hermes = Boolean(opts && opts.hermes === true)
    const issue = ctx.projectSaveIssueRef.current
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!issue || !projectRef || !rest) return
    // Participate in context-epoch ordering so a slow Reload that returns after
    // a context switch (or after the user already completed Retry) cannot
    // restore a stale revision or a stale conflict banner.
    const epoch = ctx.contextEpochRef.current
    try {
      const payload = await rest('/projects/state', {
        method: 'POST',
        body: { project_ref: projectRef },
        timeoutMs: 30_000
      })
      if (epoch !== ctx.contextEpochRef.current) return
      // If Retry (or a context change) already cleared or replaced the conflict
      // we opened, do not resurrect it on any path — success, error, or invalid.
      if (ctx.projectSaveIssueRef.current !== issue) return
      if (payload?.error) {
        rememberProjectSaveIssue(payload, issue.state)
        return
      }
      const revision = Number(payload?.shoot?.revision ?? payload?.revision)
      if (!Number.isInteger(revision) || revision < 1) {
        rememberProjectSaveIssue({ code: 'project_reload_failed' }, issue.state)
        return
      }
      // Lane w11-video item 5 (M-81): Reload takes the backend's latest revision and what changed there (an agent's
      // write, the project's folders) into the fields this page did not change itself, keeps the artist's own edits,
      // and saves that once on the new revision. It clears the conflict, so the page never stays jammed.
      ctx.projectRevisionRef.current = revision
      const remote = payload?.shoot?.state ?? payload?.state
      const { merged, took, displaced } = mergeReloaded(issue.state || {}, agreedStateRef.current, remote && typeof remote === 'object' ? remote : null, { hermes })
      applyReloaded(took)
      if (displaced.keyframes) offerDisplacedKeyframes(ctx.activeProject?.project_id || null, displaced.keyframes)
      const refreshed = { ...issue, latestRevision: revision, state: merged, publishing: true }
      ctx.projectSaveIssueRef.current = refreshed
      await publish(refreshed, epoch)
    } catch (error) {
      if (epoch !== ctx.contextEpochRef.current) return
      if (ctx.projectSaveIssueRef.current !== issue) return
      rememberProjectSaveIssue(error, issue.state)
    }
  }, [ctx.activeProject, rememberProjectSaveIssue, publish, applyReloaded])

  const retryProjectSave = useCallback(async () => {
    const issue = ctx.projectSaveIssueRef.current
    if (!issue) return
    if (!ctx.activeProject) {
      ctx.setContextSavePending(true)
      try {
        store.set(STORAGE_KEY, issue.state)
        ctx.projectSaveIssueRef.current = null
        ctx.setProjectSaveIssue(null)
      } catch {
        rememberProjectSaveIssue({ code: 'shoot_save_failed' }, issue.state)
      } finally {
        ctx.setContextSavePending(false)
      }
      return
    }
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!projectRef || !rest) return
    const epoch = ctx.contextEpochRef.current
    // Lane w11-video item 5 (U-158): Retry after a conflict is the artist's explicit "save my version": it reads the
    // latest revision first; sending the stale one again only failed the same way forever.
    if (issue.kind === 'conflict') {
      const remote = await rest('/projects/state', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 }).catch(() => null)
      const latest = Number(remote?.shoot?.revision ?? remote?.revision)
      if (epoch !== ctx.contextEpochRef.current || ctx.projectSaveIssueRef.current !== issue) return
      if (remote && !remote.error && Number.isInteger(latest) && latest >= 1) ctx.projectRevisionRef.current = latest
    }
    const request = ++ctx.projectSaveRequestRef.current
    try {
      const payload = await rest('/projects/state', {
        method: 'PUT',
        body: {
          project_ref: projectRef,
          expected_revision: ctx.projectRevisionRef.current,
          state: sanitizeProjectState(issue.state)
        },
        timeoutMs: 30_000
      })
      if (epoch !== ctx.contextEpochRef.current || request !== ctx.projectSaveRequestRef.current) return
      if (payload?.error) {
        rememberProjectSaveIssue(payload, issue.state)
        return
      }
      const revision = Number(payload?.shoot?.revision ?? payload?.revision)
      if (!Number.isInteger(revision) || revision < 1) {
        rememberProjectSaveIssue({ code: 'project_save_failed' }, issue.state)
        return
      }
      ctx.projectRevisionRef.current = revision
      agreedRef.current = shotOnly(sanitizeProjectState(issue.state))
      agreedStateRef.current = sanitizeProjectState(issue.state)
      ctx.projectSaveIssueRef.current = null
      ctx.setProjectSaveIssue(null)
    } catch (error) {
      if (epoch !== ctx.contextEpochRef.current || request !== ctx.projectSaveRequestRef.current) return
      rememberProjectSaveIssue(error, issue.state)
    }
  }, [ctx.activeProject, rememberProjectSaveIssue])

  // P3S-10 Video (register VID-084): Hermes' write of the shot (continuo_project_state_write -> PUT /projects/state ->
  // shoot.changed by hermes) lands on the open page at once. Same three-way merge as Reload: fields this page did not
  // change since it last agreed with the backend take Hermes' values; the artist's own unsaved edits stay and are saved
  // on the new revision by the next autosave. While a save conflict stands, the banner's Reload decides instead.
  const projectId = ctx.activeProject?.project_id || null
  usePluginEvent('shoot.changed', async payload => {
    if (!payload || payload.by !== 'hermes' || !projectId || payload.project_id !== projectId || !rest) return
    // Lane p7-vid (VID-098): the page's own save already met Hermes' revision (conflict): Reload, Hermes' keyframes win.
    const standing = ctx.projectSaveIssueRef.current
    if (standing) { if (standing.kind === 'conflict' && !standing.publishing) await reloadProjectState({ hermes: true }); return }
    const projectRef = projectRefForContext(ctx.activeProject)
    if (!projectRef) return
    const epoch = ctx.contextEpochRef.current
    const remote = await rest('/projects/state', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 }).catch(() => null)
    if (!remote || remote.error || epoch !== ctx.contextEpochRef.current) return
    // The page's in-flight save met Hermes' revision while this read ran: the conflict is decided by Reload (Hermes wins).
    const late = ctx.projectSaveIssueRef.current
    if (late) { if (late.kind === 'conflict' && !late.publishing) await reloadProjectState({ hermes: true }); return }
    const revision = Number(remote?.shoot?.revision ?? remote?.revision)
    const state = remote?.shoot?.state ?? remote?.state
    if (!Number.isInteger(revision) || revision < 1 || !state || typeof state !== 'object') return
    const local = {}
    for (const key of RELOAD_KEYS) local[key] = ctx[key]
    local.approvedRoots = ctx.approvedRoots
    const { took, displaced } = mergeReloaded(local, agreedStateRef.current, state, { hermes: true })
    ctx.projectRevisionRef.current = revision
    agreedRef.current = shotOnly(sanitizeProjectState(state))
    agreedStateRef.current = sanitizeProjectState(state)
    applyReloaded(took)
    if (displaced.keyframes) offerDisplacedKeyframes(projectId, displaced.keyframes)
  })

  // An error or a refusal is about one specific recipe. The moment the user
  // changes that recipe it is stale, so it clears itself instead of sitting in
  // the footer contradicting what is now on screen.
  const recipeKey = `${ctx.mode}|${ctx.prompt}|${ctx.durationText}|${ctx.image}|${ctx.video}|${ctx.keyframes.map(row => row.source).join('|')}`
  return {
  rememberProjectSaveIssue, reloadProjectState, retryProjectSave, recipeKey
  };
}
