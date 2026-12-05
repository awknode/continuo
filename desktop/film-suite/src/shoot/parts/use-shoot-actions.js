// Stage F3a: useShootActions; preserve call position and hook order.
import { catalogReferenceControl } from "../../catalog/targets/derive-provider-target.js";
import { catalogKeyframesControl } from "../../catalog/targets/catalog-keyframes.js";
import { pictureOnFirstKeyframe } from "./use-shoot-catalog.js";
import { resumeHeldEntry } from "../../project/context/project-state-keys.js";
import { generationHealthBlocks, generationHealthLabel } from "../../shared/api/health/generation-health-request.js";
import { elapsedClock } from "../../shared/api/jobs/normalize-status.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { rest, revealPath } from "../../shared/api/runtime.js";
import { $shootMediaFolders, $shootOpeningFrameRequest, $shootTakesReferences, $shotFrameHandOff } from "../../shared/api/state.js";
import { $imageFrameShot } from "../../image/entry/frame-request.js";
import { atom } from "@hermes/plugin-sdk";
import { imageOwnerScope } from "../../image/builder-model/status-poll-limit.js";

// P3S-4: the Script shot a handed-over opening frame belongs to ({ shot_id, label, prompt }) or null; the Video
// page shows its context line. Set with every opening-frame hand-over (null when it is not a shot's frame).
export const $shootShotContext = atom(null)

// Lane w20-vid (VID-083, F6): a kept + Frame picture handed over later (Media › Use in Video) keeps its shot. Resolve
// keeps a clip's scene/shot metadata across pages; here the picture's recipe names the shot (image-producer status
// shot_id) and the script read gives the words. The prompt is the one Script's + Frame writes (script-write.js
// framePrompt); null when the picture belongs to no shot of this project.
const IMAGE_JOB_RE = /^imgjob_[0-9a-f]{32}$/
async function shotOfPicture(jobId, project) {
  const ownerScope = imageOwnerScope(project)
  const ref = project && project.project_id ? { project_id: project.project_id } : null
  if (!rest || !ownerScope || !ref || !IMAGE_JOB_RE.test(String(jobId || ''))) return null
  try {
    const status = await rest('/projects/image-producer/status', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_status', owner_scope: ownerScope, image_producer_job_id: jobId }, timeoutMs: 30_000 })
    const shotId = status && typeof status.shot_id === 'string' ? status.shot_id : ''
    if (!shotId) return null
    const script = await rest('/projects/script/read', { method: 'POST', body: { project_ref: ref, view: 'both' }, timeoutMs: 30_000 })
    const shot = ((script && script.derived && script.derived.shots) || []).find(row => row && row.id === shotId)
    const scene = shot && script.state && script.state.scenes ? script.state.scenes[shot.scene] : null
    if (!shot) return null
    const number = ((script.derived && script.derived.numbers) || {})[shot.scene] || ''
    const heading = String((scene && scene.text) || '').split('\n').map(line => line.trim()).find(Boolean) || ''
    const where = heading.replace(/^\./, '').replace(/^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)\.?\s+/i, '')
    const text = String(shot.text || '')
    const prompt = `${text.charAt(0) + text.slice(1).toLowerCase()}. ${where.charAt(0) + where.slice(1).toLowerCase()}.`.replace(/\s+-\s+/g, ', ')
    return { shot_id: shotId, label: `Script · Scene ${number} · Shot ${shot.number}`, prompt }
  } catch { return null }
}
/** The Script shot of this hand-over: only while Image still makes that shot's frame (+ Frame set it, no other restore since). */
function shotOfHandOff() {
  const shot = $shotFrameHandOff.get(), frame = $imageFrameShot.get()
  return shot && frame && frame.shot_id && frame.shot_id === shot.shot_id ? shot : null
}
import { CONTINUATION_MAX_SECONDS, MAX_CONTINUATION_BYTES, MAX_KEYFRAMES, MAX_QUEUED } from "../../shared/util/constants.js";
import { approvedRootsForPath, newKeyframe } from "../../shared/util/media/by-frame.js";
import { DROP_NO_PATH, basename, droppedFiles, extensionOf, pathsFromDrop, pickPaths } from "../../shared/util/paths/is-url.js";
import { useCallback, useEffect, useState } from "../../shared/util/react.js";
import { continuationPreflightMessage } from "../continuation-prepare/format-media-audit-time.js";
import { rememberAssetName } from "../keyframes/asset-field.js";
import { useValue } from "@hermes/plugin-sdk";
import { $shootControlRequest, withCameraPart } from "../../media/control/media-control.js";
import { withBlockoutLines } from "../../planning/blockout-plan.js";
import { blockoutClips, fileName } from "../../planning/blockout-clips.js";
import { catalogMediaControls, catalogMediaMax } from "../../catalog/targets/derive-provider-target.js";
import { $shootModelPick, foreignContinuationBlock } from "../../catalog/continuation-policy.js";
import { requestContext } from "../../project/context/request-context.js";
import { secondsText } from "./take-length.js";

export function useShootActions(ctx) {
  const useMediaImage = useCallback(
    asset => {
      ctx.setMode('image_to_video')
      ctx.setImage(asset.path)
      ctx.setTab('create')
      ctx.note(`Loaded ${asset.name} as the opening image.`)
    },
    [ctx.note]
  )

  // "Use as opening frame" from Image / Media: the staged picture becomes the
  // opening frame. The mode switch may swap the target's draft; the prompt
  // the user sees on FLUX is put back exactly as it was (never rewritten).
  const openingFrameRequest = useValue($shootOpeningFrameRequest)
  useEffect(() => {
    const request = openingFrameRequest
    if (!request || typeof request.path !== 'string' || !request.path) return
    $shootOpeningFrameRequest.set(null)
    rememberAssetName(request.path, request.label)
    // P3S-4: a shot's frame brings the shot's prompt and its context line (same words as Image shows).
    const shot = shotOfHandOff()
    $shootShotContext.set(shot)
    const carryPrompt = () => { if (!shot || !shot.prompt) return; if (ctx.targetIsCatalog) ctx.setCatalogPrompt(shot.prompt); else ctx.setPrompt(shot.prompt) }
    // Lane w20-vid (VID-083): no live Script hand-off for this picture: read its shot; an empty prompt takes the
    // shot's words, a typed one stays.
    if (!shot && request.jobId) {
      const typed = String((ctx.targetIsCatalog ? ctx.catalogPrompt : ctx.prompt) || '').trim()
      void shotOfPicture(request.jobId, ctx.activeProject).then(found => {
        if (!found) return
        $shootShotContext.set(found)
        if (!typed) { if (ctx.targetIsCatalog) ctx.setCatalogPrompt(found.prompt); else ctx.setPrompt(found.prompt) }
      })
    }
    // A model with References (Wan 3.0 …) takes the picture as a reference;
    // the artist can give it another role on its thumbnail. Others keep the
    // FLUX opening frame.
    const refs = !ctx.targetUsesSamplingState && ctx.targetIsCatalog ? catalogReferenceControl(ctx.selectedTarget) : null
    if (refs) {
      void ctx.placeCatalogMedia(refs.id, [request.path], { label: request.label || 'Your picture' })
      // Lane p10-vid (VID-025): the hand-over is keyframe 1 too, so switching to a keyframe model (MiniMax H3 Frames)
      // keeps it there (as the opening-frame path below does).
      ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, request.path, { replace: true }))
      carryPrompt()
      ctx.setTab('create')
      return
    }
    // Lane w11-video items 1 + 3 (M-18 / M-83): a model with a keyframe track (MiniMax H3 Frames, the local default)
    // takes the picture as keyframe 1 and stays selected: Use in Shoot never switches to a paid model.
    if (ctx.targetIsCatalog && catalogKeyframesControl(ctx.selectedTarget)) {
      ctx.setImage(request.path)
      ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, request.path, { replace: true }))
      carryPrompt()
      ctx.setTab('create')
      ctx.note(`Keyframe 1: ${request.label || 'your picture'}.`)
      return
    }
    const keptPrompt = ctx.prompt
    const wasFlux = !ctx.targetUsesSamplingState
    ctx.selectWorkMode('image_to_video')
    if (wasFlux) ctx.setPrompt(shot && shot.prompt ? shot.prompt : keptPrompt)
    else carryPrompt()
    ctx.setImage(request.path)
    // Item 3: the hand-over is keyframe 1 too, so switching to a keyframe model (MiniMax H3 Frames) keeps it.
    ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, request.path, { replace: true }))
    ctx.setTab('create')
    ctx.note(`Opening frame: ${request.label || 'your picture'}.`)
  }, [openingFrameRequest])
  // Control layers from Media (lane fs-ctrl): "Use as motion guide" fills the Motion guide slot
  // (control_video) of a model that has one; "Use as camera" puts the sentence into the prompt's
  // camera part. Same hand-off as the agent's continuo_control_use.
  const controlRequest = useValue($shootControlRequest)
  useEffect(() => {
    const request = controlRequest
    if (!request) return
    $shootControlRequest.set(null)
    if (request.kind === 'motion_guide' && typeof request.path === 'string' && request.path) {
      const slot = !ctx.targetUsesSamplingState && ctx.targetIsCatalog && ctx.selectedTarget && Array.isArray(ctx.selectedTarget.controls) ? ctx.selectedTarget.controls.find(control => control && control.id === 'control_video') : null
      if (!slot) { ctx.note('This model has no Motion guide.', 'warn'); return }
      rememberAssetName(request.path, request.label)
      void ctx.placeCatalogMedia('control_video', [request.path], { label: request.label || 'Motion guide' })
      ctx.setTab('create')
      return
    }
    if (request.kind === 'camera' && typeof request.text === 'string' && request.text) {
      const catalog = ctx.targetIsCatalog
      const before = catalog ? ctx.catalogPrompt : ctx.prompt
      const next = withCameraPart(before, request.text)
      if (catalog) ctx.setCatalogPrompt(next)
      else ctx.setPrompt(next)
      ctx.setTab('create')
      ctx.note(request.reliable === false ? 'Camera part set. The solve was unsure.' : 'Camera part of the prompt set.')
    }
  }, [controlRequest]) // eslint-disable-line react-hooks/exhaustive-deps -- one request, read once like the opening frame
  // VID-214 Use as blockout (Previz > More, or Hermes' script_previz_blockout): References with the clip as Reference
  // clip 1 (never the Motion guide), the kept frame as keyframe 1, the shot's length and size, the <Video 1> lines.
  // The target is selected first; the next render (the References target shown) places the rest.
  const [blockoutStep, setBlockoutStep] = useState(null)
  useEffect(() => {
    const request = controlRequest
    if (!request || request.kind !== 'camera_reference' || typeof request.path !== 'string' || !request.path) return
    $shootControlRequest.set(null)
    if (ctx.selectedTargetId !== request.targetId || ctx.selectedProviderId !== request.providerId) ctx.selectTarget(request.providerId, request.targetId)
    setBlockoutStep(request)
  }, [controlRequest]) // eslint-disable-line react-hooks/exhaustive-deps -- one request, read once
  useEffect(() => {
    const request = blockoutStep
    if (!request || ctx.selectedTargetId !== request.targetId || !ctx.selectedTarget) return
    setBlockoutStep(null)
    rememberAssetName(request.path, request.label)
    // The clip lies in the project's own media/, a folder the submit reads for every project, so no folder is added
    // to the approved ones (placeCatalogMedia would). Reference clip 1: the blockout leads the clip list, and it is the
    // one blockout there (planning/blockout-clips.js); the artist's own clips follow in their order.
    const control = catalogMediaControls(ctx.selectedTarget).find(c => c.id === 'reference_videos')
    const placed = blockoutClips(ctx.catalogMedia.reference_videos, request.path, request.blockouts, catalogMediaMax(control))
    ctx.setCatalogMedia('reference_videos', placed.clips)
    ctx.setCatalogValue('duration_seconds', String(request.duration))
    // after the length control: setting it drops an earlier kept length; this one goes with the second just set
    if (request.length) ctx.setTakeLength(request.length)
    if (request.aspect) ctx.setCatalogValue('aspect_ratio', request.aspect)
    if (request.megapixels) ctx.setCatalogValue('megapixels', String(request.megapixels))
    if (request.keyframe) ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, request.keyframe, { replace: true }))
    if (request.fragment) ctx.setCatalogPrompt(withBlockoutLines(ctx.catalogPrompt, request.fragment, withCameraPart))
    ctx.setTab('create')
    // A take shorter than the shot (the shot is longer than the model's longest take) is a warning that stays in the
    // footer; any other hand-off is a 'done' note (the footer's done line, film-suite-shoot-view.js). The length is the
    // take's own (5.88 s, 141 frames), never the whole second of the length control; it leads, as the done line is one
    // line and ends in an ellipsis.
    const length = request.length ? `${secondsText(request.length.seconds)} s (${request.length.frames} frames)` : `${request.duration} s`
    // A clip of the artist's own that left References is said in words, as a warning that stays (never silently).
    const words = [request.note, placed.note].filter(Boolean).join(' ')
    ctx.note(`${request.label}, ${length} → Reference clip 1, its kept frame → keyframe 1.${words ? ' ' + words : ''}`, request.holdsShot === false || placed.note ? 'warn' : 'done')
    // Hermes gets what the slot now holds, in the same words.
    if (typeof request.settle === 'function') request.settle({ reference_clips: placed.clips.map(fileName), ...(placed.note ? { pushed_out: placed.pushedOut.map(fileName), reference_note: placed.note } : {}) })
  }, [blockoutStep, ctx.selectedTargetId, ctx.selectedTarget]) // eslint-disable-line react-hooks/exhaustive-deps -- placed once the target shows
  // Media and Image say "Use in Shoot" when the model takes references.
  const shootTakesReferences = Boolean(!ctx.targetUsesSamplingState && ctx.targetIsCatalog && catalogReferenceControl(ctx.selectedTarget))
  useEffect(() => { $shootTakesReferences.set(shootTakesReferences) }, [shootTakesReferences])
  // M-203: the chosen model, for the Media hand-over's Continue action (disabled with its reason).
  useEffect(() => { $shootModelPick.set(ctx.selectedProviderId ? { providerId: ctx.selectedProviderId, targetId: ctx.selectedTargetId || null } : null) }, [ctx.selectedProviderId, ctx.selectedTargetId])
  useEffect(() => () => { $shootTakesReferences.set(false) }, [])

  const useMediaKeyframe = useCallback(
    asset => {
      ctx.setMode('keyframes_to_video')
      ctx.setKeyframes(current => {
        const empty = current.findIndex(row => !row.source.trim())
        if (empty >= 0) return current.map((row, index) => (index === empty ? { ...row, source: asset.path } : row))
        if (current.length >= MAX_KEYFRAMES) return current
        return [...current, { ...newKeyframe(0), source: asset.path }]
      })
      ctx.setTab('create')
      ctx.note(`Added ${asset.name} as a keyframe.`)
    },
    [ctx.note]
  )

  const useMediaContinuation = useCallback(
    asset => {
      ctx.setMode('video_continuation')
      ctx.setContinuationVideo(asset.path)
      ctx.setContinuationRange(null)
      ctx.setParent(null)
      const issue = {
        path: asset.path,
        duration: Number(asset.duration) || 0,
        bytes: Number(asset.bytes) || 0
      }
      ctx.setContinuationPreflight(
        issue.duration > CONTINUATION_MAX_SECONDS || issue.bytes > MAX_CONTINUATION_BYTES ? issue : null
      )
      ctx.setTab('create')
      ctx.note(
        continuationPreflightMessage(issue) || `Loaded ${asset.name} as a continuation source.`,
        continuationPreflightMessage(issue) ? 'warn' : 'info'
      )
    },
    [ctx.note]
  )

  const revealMedia = useCallback(asset => {
    void revealPath(asset.path)
  }, [])

  // The page's Media screen ("Your folders"): a file from an approved folder
  // goes through the SAME handlers as the old Media tab. The FLUX target
  // follows the mode (like the page's mode buttons), and the FLUX prompt the
  // user sees is put back exactly as it was (the target switch may swap drafts).
  const applyMediaFile = useCallback(
    (action, asset) => {
      // A picture for a model with References goes there (default role).
      if (action === 'image' && shootTakesReferences && asset && typeof asset.path === 'string' && asset.path) {
        void ctx.placeCatalogMedia(catalogReferenceControl(ctx.selectedTarget).id, [asset.path], { label: asset.name || basename(asset.path) })
        // Lane p10-vid (VID-025): the folder picture is keyframe 1 too, so MiniMax H3 Frames keeps it after the switch.
        ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, asset.path, { replace: true }))
        ctx.setTab('create')
        return true
      }
      const handler = action === 'image' ? useMediaImage : action === 'keyframe' ? useMediaKeyframe : action === 'continuation' ? useMediaContinuation : null
      if (!handler || !asset || typeof asset.path !== 'string' || !asset.path) return false
      // Lane w11-fixa (M-18 x M-84 collision): a model with a keyframe track (the local default) keeps a picture from
      // Media on that track and stays selected, like Use in Shoot from Image: the opening frame is keyframe 1, Add as
      // keyframe fills the next keyframe. Switching to FLUX here picked a paid model and hid the typed prompt.
      if ((action === 'image' || action === 'keyframe') && ctx.targetIsCatalog && catalogKeyframesControl(ctx.selectedTarget)) {
        rememberAssetName(asset.path, asset.name || basename(asset.path))
        if (action === 'image') {
          ctx.setImage(asset.path)
          ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, asset.path, { replace: true }))
          ctx.note(`Keyframe 1: ${asset.name || basename(asset.path)}.`)
        } else {
          ctx.setKeyframes(current => {
            const empty = current.findIndex(row => !row.source.trim())
            if (empty >= 0) return current.map((row, index) => (index === empty ? { ...row, source: asset.path } : row))
            if (current.length >= MAX_KEYFRAMES) return current
            return [...current, { ...newKeyframe(0), source: asset.path }]
          })
          ctx.note(`Added ${asset.name || basename(asset.path)} as a keyframe.`)
        }
        ctx.setTab('create')
        return true
      }
      // Lane w12-o-shoot-cut item 5 (M-203): a model that cannot continue a foreign clip keeps the artist's choice; the
      // hand-over is refused with its reason (the selectWorkMode fallback picked the first directed target = FLUX).
      if (action === 'continuation') {
        const why = foreignContinuationBlock(undefined, ctx.selectedProviderId)
        if (why) { ctx.note(`${why}.`, 'warn'); return false }
      }
      const nextMode = action === 'image' ? 'image_to_video' : action === 'keyframe' ? 'keyframes_to_video' : 'video_continuation'
      const keptPrompt = ctx.prompt
      const wasFlux = !ctx.targetUsesSamplingState
      ctx.selectWorkMode(nextMode)
      if (wasFlux) ctx.setPrompt(keptPrompt)
      handler(asset)
      return true
    },
    [ctx.selectedProviderId, ctx.prompt, ctx.targetUsesSamplingState, ctx.targetIsCatalog, ctx.selectWorkMode, useMediaImage, useMediaKeyframe, useMediaContinuation, shootTakesReferences, ctx.placeCatalogMedia, ctx.selectedTarget]
  )

  // The path half of the recipe restore: the classic drop and the page's
  // "Restore from a video file…" button both end here (same /recipe/read call,
  // same fallbacks, same editInCreate).
  const restoreFromPath = useCallback(
    async picked => {
      try {
        const payload = await rest('/recipe/read', {
          method: 'POST',
          body: {
            path: picked,
            ...requestContext(approvedRootsForPath(picked, null, ctx.approvedRoots, ctx.jobsRef.current), ctx.activeProject)
          },
          timeoutMs: 190_000
        })
        if (payload.recipe && payload.recipe.entry) {
          // Provider-neutral provenance: the normalized projection carries
          // the stable entry (and provider/target identity) whatever the
          // stored schema; fall back to the legacy recipe.entry for old
          // stamps that predate the projection.
          const restoredEntry =
            (payload.normalized_recipe && payload.normalized_recipe.entry) || payload.recipe.entry
          ctx.editInCreate({ entry: restoredEntry })
          ctx.note(`Recipe restored from ${basename(picked)}.`)
          return
        }
      } catch {
        // A recipe miss is deliberately not a dead end; the remembered-job and
        // continuation fallbacks below still make the dropped clip useful.
      }

      const remembered = ctx.jobsRef.current.find(
        job => basename(job.savedPath).toLowerCase() === basename(picked).toLowerCase() && job.entry
      )
      if (remembered) {
        ctx.editInCreate(remembered)
        ctx.note(`Recipe restored from remembered job ${basename(picked)}.`)
        return
      }

      ctx.setMode('video_continuation')
      ctx.setContinuationVideo(picked)
      ctx.setContinuationRange(null)
      ctx.setContinuationPreflight(null)
      ctx.setParent(null)
      ctx.setTab('create')
      ctx.note(
        extensionOf(picked) === 'mp4'
          ? `No recipe found in ${basename(picked)} — loaded it as a continuation source.`
          : 'No recipe found — loaded the drop as a continuation source; file validation still applies.',
        'warn'
      )
    },
    [ctx.approvedRoots, ctx.editInCreate, ctx.note]
  )

  const restoreFromDrop = useCallback(
    async event => {
      event.preventDefault()
      ctx.setRecipeDropOver(false)
      const [picked] = pathsFromDrop(event)
      if (!picked) {
        ctx.note(droppedFiles(event).length ? DROP_NO_PATH : 'No readable file in the drop', 'warn')
        return
      }
      await restoreFromPath(picked)
    },
    [ctx.note, restoreFromPath]
  )

  // Page "Restore from a video file…": the native picker, then the same path as a drop.
  const restoreFromFile = useCallback(async () => {
    const [picked] = await pickPaths({ title: 'Choose a video to restore its recipe', filters: [{ name: 'Video', extensions: ['mp4', 'm4v', 'mov', 'webm'] }] })
    if (picked) await restoreFromPath(picked)
  }, [restoreFromPath])

  // Held legacy queue (boundary 14): only an explicit click moves anything. Same
  // bodies the classic Jobs tab uses; nothing here runs on its own.
  const resumeHeld = useCallback(
    key => {
      const resumed = ctx.heldQueue.find(item => item.key === key)
      const remaining = ctx.heldQueue.filter(item => item.key !== key)
      if (resumed) {
        const resumedCopy = resumeHeldEntry(resumed, ctx.activeProject)
        if (resumedCopy.copy) ctx.setPending(queue => [...queue, resumedCopy.copy])
      }
      ctx.setHeldQueue(remaining)
      if (!remaining.length) ctx.setMigrationHold(false)
    },
    [ctx.activeProject, ctx.heldQueue]
  )
  const discardHeld = useCallback(
    key => {
      const remaining = key ? ctx.heldQueue.filter(item => item.key !== key) : []
      ctx.setHeldQueue(remaining)
      if (!remaining.length) ctx.setMigrationHold(false)
    },
    [ctx.heldQueue]
  )

  const backfillRecipes = useCallback(async () => {
    if (ctx.backfilling) return
    ctx.setBackfilling(true)
    try {
      const result = await rest('/recipe/backfill', {
        method: 'POST',
        body: {
          jobs: ctx.jobsRef.current,
          ...requestContext([
            ...new Set(
              ctx.jobsRef.current.flatMap(job =>
                approvedRootsForPath(job.savedPath, job.entry, ctx.approvedRoots, ctx.jobsRef.current)
              )
            )
          ], ctx.activeProject)
        },
        timeoutMs: 190_000
      })
      if (result.error) {
        const text = tidyError(result.error)
        ctx.note(text, 'error')
        return { text, tone: 'error' }
      }
      ctx.setJobs(current =>
        current.map(job => (job.savedPath && job.entry ? { ...job, recipeBackfillAt: Date.now() } : job))
      )
      const text = `Settings added to ${result.stamped || 0} older ${(result.stamped || 0) === 1 ? 'video' : 'videos'}; ${result.skipped || 0} skipped, ${result.failed || 0} failed.`
      ctx.note(text, result.failed ? 'warn' : 'info')
      return { text, tone: result.failed ? 'warn' : 'info' }
    } catch (error) {
      const text = error instanceof Error ? tidyError(error.message) : 'Could not run recipe backfill.'
      ctx.note(text, 'error')
      return { text, tone: 'error' }
    } finally {
      ctx.setBackfilling(false)
    }
  }, [ctx.approvedRoots, ctx.backfilling, ctx.note])

  // Enter in a single-line field must never fire a paid generation — only the
  // button and the ⌘/Ctrl+Enter accelerator advertised on it do.
  const onFormKeyDown = event => {
    if (event.key !== 'Enter') return
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      // Both panels stay mounted, so the accelerator has to check which one
      // the user is actually looking at before spending a generation.
      if (ctx.tab === 'create') void ctx.runSubmit()
      return
    }
    if (event.target && event.target.tagName === 'INPUT') event.preventDefault()
  }

  const healthLabel = generationHealthLabel(
    ctx.generationHealth,
    ctx.targetUsesSamplingState,
    ctx.selectedProviderId,
    ctx.selectedTargetId
  )

  // The footer answers one question at a time, most urgent first: what the
  // form still needs, what the console is doing right now, and what the last
  // thing to go wrong was. Nothing here is service prose.
  const oldestActive = ctx.activeJobs.length
    ? ctx.activeJobs.reduce((a, b) => ((a.startedAt || 0) <= (b.startedAt || 0) ? a : b))
    : null
  const runningText = !oldestActive
    ? ''
    : `${ctx.activeJobs.length > 1 ? `${ctx.activeJobs.length} running` : 'Running'} · ${elapsedClock(ctx.now - (oldestActive.startedAt || ctx.now))}` // p13-vid GEM-058

  // Two different waits, and the countdown is a lie during the longer one.
  const nextSlotMs = Math.max(0, ctx.submitIntervalMs - (ctx.now - ctx.lastSubmitAt))
  const queuedText = !ctx.pending.length
    ? ''
    : `${ctx.pending.length} waiting · ${ctx.heldByRun ? 'after the current clip' : `next in ${elapsedClock(nextSlotMs)}`}`
  const liveText = [queuedText, runningText].filter(Boolean).join('  ·  ')

  const blocked = Boolean(ctx.directedBlocker || ctx.catalogBlock || ctx.outputBlock) && !ctx.submitting
  const footerText = ctx.preparingSource
    ? 'Preparing continuation source…'
    : blocked
      ? ctx.directedBlocker || ctx.catalogBlock || ctx.outputBlock
      : ctx.submitting
        ? 'Submitting generation…'
        : // An error, or a drop the console refused, outranks the clock — it is
          // the thing the user has to act on.
          ctx.status.tone === 'error' || ctx.status.tone === 'warn'
          ? ctx.status.text
          : liveText || ctx.status.text
  const footerTone = blocked
    ? 'text-(--ui-text-quaternary)'
    : ctx.status.tone === 'error'
      ? 'text-destructive'
      : ctx.status.tone === 'warn'
        ? 'text-amber-600 dark:text-amber-300'
        : 'text-(--ui-text-tertiary)'

  ctx.shootRetryApi = {
    retry: ctx.retryJob,
    edit: ctx.editInCreate,
    providerId: ctx.selectedProviderId,
    targetId: ctx.selectedTargetId,
    blocked: generationHealthBlocks(ctx.generationHealth, ctx.selectedProviderId, ctx.selectedTargetId)
      ? healthLabel
      : ctx.pending.length >= MAX_QUEUED
        ? `The queue holds ${MAX_QUEUED} clips`
        : ''
  }
  useEffect(() => () => { ctx.shootRetryApi = null }, [])

  // "Your folders" on the page's Media screen: the SAME approved-root state and
  // handlers as the old Media tab, published by this one workbench (the
  // $shootOwner lease). Data goes through an atom so Media re-renders; the
  // handlers are read at click time from shootMediaApi (always the latest).
  ctx.shootMediaApi = { add: ctx.addMediaRoots, remove: ctx.removeMediaRoot, refresh: ctx.refreshMedia, cancel: ctx.cancelMediaList, apply: applyMediaFile, reveal: revealMedia }
  useEffect(() => {
    $shootMediaFolders.set({
      roots: ctx.approvedRoots,
      addedAt: Object.fromEntries(ctx.mediaFolderAddedAt),
      removed: ctx.removedMediaFolders,
      music: ctx.mediaMusicRoots,
      assets: ctx.mediaAssets,
      listed: ctx.mediaListedRoots,
      loading: ctx.mediaLoading,
      loadingSince: ctx.mediaLoadingSince,
      error: ctx.mediaError,
      summary: ctx.mediaSummary
    })
  }, [ctx.approvedRoots, ctx.mediaFolderAddedAt, ctx.removedMediaFolders, ctx.mediaMusicRoots, ctx.mediaAssets, ctx.mediaListedRoots, ctx.mediaLoading, ctx.mediaLoadingSince, ctx.mediaError, ctx.mediaSummary])
  useEffect(() => () => { ctx.shootMediaApi = null; $shootMediaFolders.set(null) }, [])
  return {
  useMediaImage, shootTakesReferences, useMediaKeyframe, useMediaContinuation,
  revealMedia, restoreFromDrop, restoreFromFile, resumeHeld,
  discardHeld, backfillRecipes, onFormKeyDown, healthLabel,
  oldestActive, runningText, nextSlotMs, queuedText,
  liveText, blocked, footerText, footerTone
  };
}
