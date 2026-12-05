// Stage F3a: useShootContinuation; preserve call position and hook order.
import { isLegacyProvider } from "../../catalog/legacy-state-migration.js";
import { targetDescriptor } from "../../catalog/descriptors.js";
import { catalogControls, deriveProviderTarget, draftKey, isCatalogMediaKind, selectedTargetFromCatalog } from "../../catalog/targets/derive-provider-target.js";
import { managedEntryForContext } from "../../project/context/project-state-keys.js";
import { entryGenerationBlocked, generationGateEpoch, setGenerationTargetIdentity } from "../../shared/api/health/generation-health-request.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { rest } from "../../shared/api/runtime.js";
import { ASPECT_RATIOS, CONTINUATION_MAX_SECONDS, IDLE_STATUS, MAX_CONTINUATION_BYTES, MAX_QUEUED, MODES } from "../../shared/util/constants.js";
import { approvedRootsForPath, newKeyframe } from "../../shared/util/media/by-frame.js";
import { basename, cryptoRandomId, formatBytes, isUrl } from "../../shared/util/paths/is-url.js";
import { useCallback } from "../../shared/util/react.js";
import { shootEntryReplayable } from "../classic/shoot-entry-replayable.js";
import { continuationParentAfterPrepare, continuationPreflightMessage, continuationPreparePlan, executeOwnedContinuationPrepare, prepareOwnedContinuationForEnqueue } from "../continuation-prepare/format-media-audit-time.js";
import { haptic } from "@hermes/plugin-sdk";
import { samplingFromArgs } from "./sampling-controls.js";
import { catalogKeyframesControl, catalogKeyframesFromArgs, nextSeedArgs } from "../../catalog/targets/catalog-keyframes.js";
import { isSoundControl, soundControlIds, soundFromArgs } from "../../catalog/targets/catalog-sound.js";
import { requestContext } from "../../project/context/request-context.js";

export function useShootContinuation(ctx) {
  const prepareContinuationEntry = useCallback(
    async entry => {
      if (entry.mode !== 'video_continuation') return entry
      const plan = continuationPreparePlan(entry)
      const { source, parentEntry, trim } = plan
      if (!source || isUrl(source)) return entry
      if (plan.alreadyPrepared) return entry
      if (!trim) {
        throw new Error('The continuation timeline is still loading.')
      }
      const start = Number(trim.start)
      const end = Number(trim.end)
      const inFrame = Number.isInteger(trim.inFrame) ? trim.inFrame : trim.in_frame
      const outFrame = Number.isInteger(trim.outFrame) ? trim.outFrame : trim.out_frame
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw new Error('The continuation selection has no valid time range.')
      }
      if (!Number.isInteger(inFrame) || !Number.isInteger(outFrame) || outFrame < inFrame) {
        throw new Error('The continuation selection has no valid frame range.')
      }
      const payload = await rest('/media/prepare', {
        method: 'POST',
        body: {
          src: source,
          start,
          end,
          in_frame: inFrame,
          out_frame: outFrame,
          ...requestContext(approvedRootsForPath(source, null, ctx.approvedRoots, ctx.jobsRef.current), ctx.activeProject)
        },
        timeoutMs: 190_000
      })
      if (payload.error) throw new Error(tidyError(payload.error))
      const preparedPath = payload.prepared_path || payload.dest
      if (!preparedPath) throw new Error('Media preparation returned no prepared file.')
      if (Number(payload.duration) > CONTINUATION_MAX_SECONDS) {
        throw new Error(`The prepared continuation is ${Number(payload.duration).toFixed(3)} s; the cap is 15 s.`)
      }
      if (Number(payload.bytes) > MAX_CONTINUATION_BYTES) {
        throw new Error(`The prepared continuation is ${formatBytes(Number(payload.bytes))}; the cap is 50 MB.`)
      }

      const preparedTrim = {
        ...trim,
        start: payload.start ?? start,
        end: payload.end ?? end,
        inFrame: payload.in_frame ?? inFrame,
        outFrame: payload.out_frame ?? outFrame,
        in_frame: payload.in_frame ?? inFrame,
        out_frame: payload.out_frame ?? outFrame,
        fps: payload.fps ?? trim.fps,
        frame_accurate: true,
        actual_duration: payload.duration,
        actual_bytes: payload.bytes
      }
      return {
        ...entry,
        args: { ...entry.args, input_video: preparedPath },
        parent: continuationParentAfterPrepare(parentEntry, source, preparedPath, preparedTrim, payload)
      }
    },
    [ctx.approvedRoots]
  )

  const playContinuationSelection = useCallback(
    async range => {
      const source = ctx.video.trim()
      if (!source || isUrl(source)) {
        ctx.note('Playback is available for local continuation sources only.', 'warn')
        return
      }
      const key = {
        source,
        gateEpoch: generationGateEpoch(ctx.generationGateRef),
        editEpoch: Number(ctx.continuationEditEpochRef.current)
      }
      const parentEntry = ctx.parent && typeof ctx.parent === 'object' ? ctx.parent : {}
      const entry = {
        mode: 'video_continuation',
        args: { input_video: source },
        parent: parentEntry,
        continuation_selection: { ...range, frame_accurate: true }
      }
      ctx.note('Preparing selection for playback…')
      return executeOwnedContinuationPrepare(ctx.continuationPrepareGuardRef, {
        key,
        isCurrent: current =>
          current.source === String(ctx.continuationSourceRef.current || '').trim() &&
          current.gateEpoch === generationGateEpoch(ctx.generationGateRef) &&
          current.editEpoch === Number(ctx.continuationEditEpochRef.current),
        setBusy: ctx.setPreparingPlayback,
        request: () => prepareContinuationEntry(entry),
        onFulfilled: preparedEntry => {
          const preparedPath = preparedEntry.args.input_video
          const preparedTrim = preparedEntry.parent && preparedEntry.parent.trim ? preparedEntry.parent.trim : range
          ctx.setPreviewAsset({
            kind: 'video',
            path: preparedPath,
            name: 'Prepared continuation selection',
            bytes: Number(preparedTrim.actual_bytes) || 0,
            duration: Number(preparedTrim.actual_duration) || Math.max(0, Number(range.end) - Number(range.start))
          })
          ctx.note('Playing prepared selection.')
          haptic('success')
        },
        onRejected: error => {
          const message = error instanceof Error ? error.message : 'Could not prepare the selection for playback.'
          ctx.note(tidyError(message), 'error')
          haptic('error')
        }
      })
    },
    [ctx.note, ctx.parent, prepareContinuationEntry, ctx.video]
  )

  const enqueue = useCallback(
    async entry => {
      const frozenEntry = managedEntryForContext(entry, ctx.activeProject)
      if (entryGenerationBlocked(frozenEntry, ctx.generationGateRef.current)) {
        ctx.note('The selected generation target is no longer ready.', 'warn')
        return false
      }
      if (ctx.pending.length >= MAX_QUEUED) {
        ctx.note(`Queue full (${MAX_QUEUED} submissions)`, 'warn')
        haptic('error')
        return false
      }

      const commitQueuedEntry = queuedEntry => {
        if (entryGenerationBlocked(queuedEntry, ctx.generationGateRef.current)) {
          ctx.note('The selected generation target changed or is no longer ready.', 'warn')
          return false
        }
        const persistedEntry = managedEntryForContext(queuedEntry, ctx.activeProject)
        ctx.setPending(current => [...current, persistedEntry])
        ctx.setSequence(current => current + 1)
        ctx.note(`${queuedEntry.name} queued.`)
        haptic('submit')
        return true
      }

      const source = String(entry?.args?.input_video || '').trim()
      if (frozenEntry.mode === 'video_continuation' && source && !isUrl(source)) {
        const key = {
          source,
          gateEpoch: generationGateEpoch(ctx.generationGateRef),
          editEpoch: Number(ctx.continuationEditEpochRef.current)
        }
        let committed = false
        ctx.note('Preparing continuation source…')
        const outcome = await prepareOwnedContinuationForEnqueue(ctx.continuationPrepareGuardRef, {
          entry: frozenEntry,
          key,
          isCurrent: current =>
            current.source === String(ctx.continuationSourceRef.current || '').trim() &&
            current.gateEpoch === generationGateEpoch(ctx.generationGateRef) &&
            current.editEpoch === Number(ctx.continuationEditEpochRef.current),
          setBusy: ctx.setPreparingSource,
          probe: async () => {
            const payload = await rest('/media/probe', {
              method: 'POST',
              body: {
                path: source,
                ...requestContext(approvedRootsForPath(source, null, ctx.approvedRoots, ctx.jobsRef.current), ctx.activeProject)
              },
              timeoutMs: 190_000
            })
            if (payload.error) throw new Error(tidyError(payload.error))
            return payload
          },
          onProbed: issue => {
            if (issue.exceedsLimits) {
              ctx.setContinuationPreflight(issue)
              ctx.note(continuationPreflightMessage(issue), 'warn')
            } else {
              ctx.setContinuationPreflight(null)
            }
          },
          prepare: prepareContinuationEntry,
          onFulfilled: ({ entry: queuedEntry }) => {
            committed = commitQueuedEntry(queuedEntry)
          },
          onRejected: error => {
            const message = error instanceof Error ? error.message : 'Could not prepare the continuation source.'
            ctx.note(tidyError(message), 'error')
            haptic('error')
          },
          maxDuration: CONTINUATION_MAX_SECONDS,
          maxBytes: MAX_CONTINUATION_BYTES
        })
        return outcome.status === 'fulfilled' && committed
      }

      return commitQueuedEntry(frozenEntry)
    },
    [ctx.activeProject, ctx.approvedRoots, ctx.note, ctx.pending.length, prepareContinuationEntry]
  )

  // Retry a failed take: the SAME recorded request goes through the same
  // enqueue -> drain -> send path Generate uses. Only the per-submission
  // identity is new (queue key, client request id, attempts), so the backend
  // sees a new job instead of replaying the failed one. The prompt and every
  // argument stay exactly as they were recorded.
  const retryJob = useCallback(
    async job => {
      const entry = shootEntryReplayable(job && job.entry) ? job.entry : null
      if (!entry) return false
      return enqueue({
        ...entry,
        retryOf: typeof job.id === 'string' ? job.id : undefined,
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        attempts: 0,
        clientRequestId: cryptoRandomId(),
        contextEpoch: ctx.contextEpochRef.current,
        originContextKey: ctx.contextKey
      })
    },
    [ctx.contextKey, enqueue]
  )

  // New seed for a take that barely moves: the same recorded request through
  // the same path as Retry, with seed + 1 and every other argument unchanged.
  const newSeedJob = useCallback(
    async job => {
      const entry = shootEntryReplayable(job && job.entry) ? job.entry : null
      if (!entry) return false
      const target = selectedTargetFromCatalog(ctx.catalogRef.current, entry.providerId, entry.targetId)
      return enqueue({
        ...entry,
        args: nextSeedArgs(entry.args, target),
        retryOf: undefined,
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        attempts: 0,
        clientRequestId: cryptoRandomId(),
        contextEpoch: ctx.contextEpochRef.current,
        originContextKey: ctx.contextKey
      })
    },
    [ctx.contextKey, enqueue]
  )

  const runSubmit = useCallback(async () => {
    // The same guard the Generate button shows: an unavailable target (loading,
    // failed, or missing from a loaded catalog) must not be enqueued by the
    // keyboard shortcut or form submit either.
    if (ctx.generateDisabled) return
    await enqueue(ctx.buildEntry())
  }, [ctx.buildEntry, enqueue, ctx.generateDisabled])

  const prepareContinuation = useCallback(async () => {
    const issue = ctx.continuationPreflight
    if (!issue || ctx.preparingContinuation || ctx.preparingSelection) return
    if (String(issue.path || '').trim() !== String(ctx.continuationSourceRef.current || '').trim()) return
    const start = Math.max(0, issue.duration - CONTINUATION_MAX_SECONDS)
    const key = {
      source: String(issue.path || '').trim(),
      gateEpoch: generationGateEpoch(ctx.generationGateRef),
      editEpoch: Number(ctx.continuationEditEpochRef.current)
    }
    return executeOwnedContinuationPrepare(ctx.continuationPrepareGuardRef, {
      key,
      isCurrent: current =>
        current.source === String(ctx.continuationSourceRef.current || '').trim() &&
        current.gateEpoch === generationGateEpoch(ctx.generationGateRef) &&
        current.editEpoch === Number(ctx.continuationEditEpochRef.current),
      setBusy: ctx.setPreparingContinuation,
      request: () =>
        rest('/media/prepare', {
          method: 'POST',
          body: {
            src: issue.path,
            start,
            end: issue.duration,
            ...requestContext(approvedRootsForPath(issue.path, null, ctx.approvedRoots, ctx.jobsRef.current), ctx.activeProject)
          },
          timeoutMs: 190_000
        }),
      onFulfilled: payload => {
        if (payload.error) {
          ctx.note(tidyError(payload.error), 'error')
          haptic('error')
          return
        }
        const preparedPath = payload.prepared_path || payload.dest
        if (!preparedPath) {
          ctx.note('Media preparation returned no prepared file.', 'error')
          haptic('error')
          return
        }
        ctx.setContinuationVideo(preparedPath)
        ctx.setContinuationRange(null)
        ctx.setParent(current =>
          continuationParentAfterPrepare(
            current,
            issue.path,
            preparedPath,
            {
              start: payload.start ?? start,
              end: payload.end ?? issue.duration,
              in_frame: payload.in_frame,
              out_frame: payload.out_frame,
              fps: payload.fps,
              frame_accurate: true
            },
            payload
          )
        )
        ctx.setContinuationPreflight(null)
        ctx.note(`Prepared ${basename(preparedPath)} from the final ${CONTINUATION_MAX_SECONDS} seconds.`)
        haptic('success')
      },
      onRejected: error => {
        const message = error instanceof Error ? error.message : 'Could not prepare the continuation source.'
        ctx.note(tidyError(message), 'error')
        haptic('error')
      }
    })
  }, [ctx.approvedRoots, ctx.continuationPreflight, ctx.note, ctx.preparingContinuation, ctx.preparingSelection])

  const prepareSelectedContinuation = useCallback(
    async range => {
      if (ctx.preparingSelection || ctx.preparingContinuation || !ctx.video.trim()) return
      const source = ctx.video.trim()
      if (String(ctx.continuationSourceRef.current || '').trim() !== source) return
      const key = {
        source,
        gateEpoch: generationGateEpoch(ctx.generationGateRef),
        editEpoch: Number(ctx.continuationEditEpochRef.current)
      }
      return executeOwnedContinuationPrepare(ctx.continuationPrepareGuardRef, {
        key,
        isCurrent: current =>
          current.source === String(ctx.continuationSourceRef.current || '').trim() &&
          current.gateEpoch === generationGateEpoch(ctx.generationGateRef) &&
          current.editEpoch === Number(ctx.continuationEditEpochRef.current),
        setBusy: ctx.setPreparingSelection,
        request: () =>
          rest('/media/prepare', {
            method: 'POST',
            body: {
              src: source,
              start: range.start,
              end: range.end,
              in_frame: range.inFrame,
              out_frame: range.outFrame,
              ...requestContext(approvedRootsForPath(source, null, ctx.approvedRoots, ctx.jobsRef.current), ctx.activeProject)
            },
            timeoutMs: 190_000
          }),
        onFulfilled: payload => {
          if (payload.error) {
            ctx.note(tidyError(payload.error), 'error')
            haptic('error')
            return
          }
          if (Number(payload.duration) > CONTINUATION_MAX_SECONDS || Number(payload.bytes) > MAX_CONTINUATION_BYTES) {
            const details = []
            if (Number(payload.duration) > CONTINUATION_MAX_SECONDS) {
              details.push(`the prepared clip is ${Number(payload.duration).toFixed(3)} s`)
            }
            if (Number(payload.bytes) > MAX_CONTINUATION_BYTES) {
              details.push(`the prepared file is ${formatBytes(Number(payload.bytes))}`)
            }
            ctx.note(`${details.join(' and ')}; continuation caps at 15 s and 50 MB.`, 'warn')
            haptic('error')
            return
          }
          const preparedPath = payload.prepared_path || payload.dest
          if (!preparedPath) {
            ctx.note('Media preparation returned no prepared file.', 'error')
            haptic('error')
            return
          }
          ctx.setContinuationVideo(preparedPath)
          ctx.setContinuationRange(null)
          ctx.setParent(current =>
            continuationParentAfterPrepare(
              current,
              source,
              preparedPath,
              {
                ...range,
                start: payload.start ?? range.start,
                end: payload.end ?? range.end,
                inFrame: payload.in_frame ?? range.inFrame,
                outFrame: payload.out_frame ?? range.outFrame,
                in_frame: payload.in_frame ?? range.inFrame,
                out_frame: payload.out_frame ?? range.outFrame,
                fps: payload.fps,
                frame_accurate: true,
                actual_duration: payload.duration
              },
              payload
            )
          )
          ctx.setContinuationPreflight(null)
          ctx.note(`Prepared ${basename(preparedPath)} from frames ${range.inFrame}–${range.outFrame}.`)
          haptic('success')
        },
        onRejected: error => {
          const message = error instanceof Error ? error.message : 'Could not prepare the selected continuation range.'
          ctx.note(tidyError(message), 'error')
          haptic('error')
        }
      })
    },
    [ctx.approvedRoots, ctx.note, ctx.preparingContinuation, ctx.preparingSelection, ctx.video]
  )

  /** Put a past attempt back on the bench: every setting it was submitted with
   *  lands in the form, and the user decides what to change before spending
   *  another generation. Never resubmits on its own — a paid action stays
   *  behind the Generate button. */
  const editInCreate = useCallback(job => {
    const entry = job.entry
    if (!entry) return
    const args = entry.args || {}

    // Provider/target are restored first so target-specific arguments land on
    // the same surface they were frozen against.
    const identity = deriveProviderTarget(entry)
    // Same target as selected: keep the gate (and its health). Resetting it
    // here would null the health without a re-check (the health effect only
    // runs when the target changes), so the next Generate was refused as
    // "no longer ready" while the UI still showed Ready.
    const gateNow = ctx.generationGateRef.current
    if (!gateNow || gateNow.providerId !== identity.providerId || gateNow.targetId !== identity.targetId) {
      setGenerationTargetIdentity(
        ctx.generationGateRef,
        ctx.setSelectedProviderId,
        ctx.setSelectedTargetId,
        identity.providerId,
        identity.targetId
      )
    }
    // H3 jobs restore the catalog-driven control fields; FLUX jobs restore
    // the legacy form fields.  Never reinterpret fields across targets.
    if (targetDescriptor(identity.providerId, identity.targetId, ctx.catalogRef.current)?.state_binding === 'sampling_v1') {
      ctx.setH3Prompt(typeof args.prompt === 'string' ? args.prompt : '')
      ctx.setH3Duration(Number.isFinite(Number(args.duration_seconds)) ? Number(args.duration_seconds) : 5)
      ctx.setH3Seed(typeof args.seed === 'number' ? String(args.seed) : '')
      ctx.setH3Aspect(typeof args.aspect_ratio === 'string' ? args.aspect_ratio : '')
      ctx.setH3Megapixels(typeof args.megapixels === 'number' ? String(args.megapixels) : '')
      const sampling = samplingFromArgs(args)
      ctx.setH3Steps(sampling.h3Steps)
      ctx.setH3Sampler(sampling.h3Sampler)
      ctx.setH3Scheduler(sampling.h3Scheduler)
      ctx.setMode('text_to_video')
      ctx.setOutputFolder(entry.folder || '')
      ctx.setFilename(entry.filename || '')
      ctx.setStatus(IDLE_STATUS)
      ctx.setTab('create')
      haptic('selection')
      return
    }
    // Any other catalog target: its recorded args go back into that target's
    // draft (prompt, values, media), by control kind.
    if (!isLegacyProvider(identity.providerId) && targetDescriptor(identity.providerId, identity.targetId, ctx.catalogRef.current)?.form_kind !== 'directed') {
      const target = selectedTargetFromCatalog(ctx.catalogRef.current, identity.providerId, identity.targetId)
      const values = {}, media = {}
      for (const control of catalogControls(target)) {
        if (!Object.prototype.hasOwnProperty.call(args, control.id) || control.id === 'prompt' || control.kind === 'keyframes' || isSoundControl(control)) continue
        const value = args[control.id]
        if (isCatalogMediaKind(control.kind)) media[control.id] = (Array.isArray(value) ? value : [value]).filter(item => typeof item === 'string' && item)
        else if (control.kind === 'boolean') values[control.id] = Boolean(value)
        else values[control.id] = String(value)
      }
      const key = draftKey(identity.providerId, identity.targetId)
      // H3 sound (fs-h3aud): voice/music, the clips' own sound and the sound track come back too.
      const sound = soundControlIds(target).length ? { sound: soundFromArgs(args, media) } : {}
      ctx.setCatalogDrafts(current => ({ ...current, [key]: { prompt: typeof args.prompt === 'string' ? args.prompt : '', values, media, ...sound } }))
      // A keyframe track's rows come back as the Shoot keyframe state.
      if (catalogKeyframesControl(target) && Array.isArray(args.keyframes) && args.keyframes.length) ctx.setKeyframes(catalogKeyframesFromArgs(args.keyframes, newKeyframe))
      ctx.setOutputFolder(entry.folder || '')
      ctx.setFilename(entry.filename || '')
      ctx.setStatus(IDLE_STATUS)
      ctx.setTab('create')
      haptic('selection')
      return
    }
    ctx.setMode(MODES[entry.mode] ? entry.mode : 'text_to_video')
    ctx.setPrompt(args.prompt || '')
    ctx.setAspectRatio(ASPECT_RATIOS.includes(args.aspect_ratio) ? args.aspect_ratio : 'auto')
    ctx.setDurationText(typeof args.duration === 'number' ? String(args.duration) : '')
    ctx.setAudio(args.generate_audio !== false)
    ctx.setGrounding(args.grounding !== false)
    ctx.setSeed(typeof args.seed === 'number' ? String(args.seed) : '')
    ctx.setVersion(args.version || '')
    ctx.setImage(args.input_image || '')
    ctx.setContinuationVideo(args.input_video || '')
    ctx.setKeyframes(
      Array.isArray(args.input_images) && args.input_images.length
        ? args.input_images.map((source, index) => ({
            ...newKeyframe(Number((args.keyframe_indices || [])[index]) || 0),
            source: (entry.keyframeSources || [])[index] || source,
            fit: (entry.keyframeFits || [])[index] || 'original'
          }))
        : [newKeyframe(0)]
    )
    ctx.setOutputFolder(entry.folder || '')
    ctx.setFilename(entry.filename || '')
    ctx.setParent(entry.parent || job.parent || null)
    ctx.setContinuationRange(null)
    ctx.setContinuationPreflight(null)
    ctx.setStatus(IDLE_STATUS)
    ctx.setTab('create')
    haptic('selection')
  }, [])
  return {
  prepareContinuationEntry, playContinuationSelection, enqueue, retryJob,
  runSubmit, prepareContinuation, prepareSelectedContinuation, editInCreate, newSeedJob
  };
}
