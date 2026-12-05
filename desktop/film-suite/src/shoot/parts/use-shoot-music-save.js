// Stage F3a: useShootMusicSave; preserve call position and hook order.
import { MUSIC_TIMING_PREVIEW_DEBOUNCE_MS, fetchMusicTimingDraft, musicGhostDraftLayer, musicTimingAdoptSaveSuccess, musicTimingConflictFromSaveError, musicTimingDiscardDraft, musicTimingDraftValidity, musicTimingInitialDraft, musicTimingMapRefreshPendingLabel, musicTimingPostSaveResolveRequest, musicTimingPreviewSchedule, musicTimingReadShouldCommit, musicTimingReapplyLatest, musicTimingResolveRetryRequest, musicTimingSaveEligibility, musicTimingSaveRequest, musicTimingSaveShouldCommit, musicTimingSaveTarget } from "../../music/timing/music-timing-preview-debounce-ms.js";
import { formatMusicTime } from "../../music/transport/format-music-time.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { rest } from "../../shared/api/runtime.js";
import { DURATION_MAX, DURATION_MIN, FPS, MAX_FRAME, MAX_KEYFRAMES } from "../../shared/util/constants.js";
import { byFrame, newKeyframe } from "../../shared/util/media/by-frame.js";
import { useCallback, useMemo, useRef, useState } from "../../shared/util/react.js";
import { formatFrameTimecode } from "../continuation/format-frame-timecode.js";

export function useShootMusicSave(ctx) {
  const musicSaveTokenRef = useRef(0)
  const musicSaveInFlightRef = useRef(null)
  const musicPreviewFingerprintRef = useRef(null)
  const musicTimingReadInFlightRef = useRef(false)
  const musicTimingRecoveryTokenRef = useRef(0)
  const [musicSaveBusy, setMusicSaveBusy] = useState(false)
  const [musicSaveConflict, setMusicSaveConflict] = useState(null)
  const [musicMapRefreshPending, setMusicMapRefreshPending] = useState(false)
  const [musicTimingRecoveryBusy, setMusicTimingRecoveryBusy] = useState(false)

  const timingSaveOwnership = useMemo(() => {
    const draft = ctx.musicTimingDraftRef.current
    if (!draft) return { eligibility: { enabled: false, reason: 'empty' }, target: null }
    const envelope = ctx.musicMapPreview && typeof ctx.musicMapPreview === 'object' && !Array.isArray(ctx.musicMapPreview)
      ? ctx.musicMapPreview.preview
      : null
    const echo = envelope && typeof envelope === 'object' && !Array.isArray(envelope)
      && envelope.track_sha256 === draft.trackSha256
      && envelope.evidence_id === draft.evidenceId
    const scheduler = ctx.musicPreviewSchedulerRef.current
    return {
      eligibility: musicTimingSaveEligibility({
        draft,
        previewFingerprint: echo ? musicPreviewFingerprintRef.current : null,
        conflict: musicSaveConflict,
        saveInFlight: musicSaveInFlightRef.current !== null || musicSaveBusy,
        readInFlight: musicTimingReadInFlightRef.current || musicTimingRecoveryBusy,
        previewInFlight: Boolean(scheduler && scheduler.inFlight),
        valid: musicTimingDraftValidity(draft.draftBody)
      }),
      target: musicTimingSaveTarget(draft)
    }
  }, [ctx.musicTimingDraft, ctx.musicMapPreview, musicSaveBusy, musicSaveConflict, musicTimingRecoveryBusy])

  const buildTimingSaveRequest = useCallback(() => {
    const draft = ctx.musicTimingDraftRef.current
    if (!draft) return null
    if (draft.scope === 'project') return musicTimingSaveRequest(draft, musicProjectRef(ctx.activeProject))
    return musicTimingSaveRequest(draft)
  }, [ctx.activeProject])

  const handleTimingSaveSuccess = useCallback(draftAndResponse => {
    const adopted = musicTimingAdoptSaveSuccess(draftAndResponse.draft, draftAndResponse.response)
    ctx.musicTimingDraftRef.current = adopted
    ctx.setMusicTimingDraft(adopted)
    return adopted
  }, [])

  const handleTimingSaveFailure = useCallback(({ draft, error }) => {
    const outcome = musicTimingConflictFromSaveError(draft, error)
    if (outcome) {
      ctx.musicTimingDraftRef.current = outcome.draft
      ctx.setMusicTimingDraft(outcome.draft)
      setMusicSaveConflict(outcome.conflict)
      return outcome
    }
    return null
  }, [])

  const applyTimingConflictLatest = useCallback(latestReadResult => {
    const current = ctx.musicTimingDraftRef.current
    if (!current) return null
    const next = musicTimingReapplyLatest(current, latestReadResult)
    ctx.musicTimingDraftRef.current = next
    ctx.setMusicTimingDraft(next)
    setMusicSaveConflict(null)
    ctx.scheduleTimingPreviewStep(
      musicTimingPreviewSchedule(ctx.musicPreviewSchedulerRef.current, { kind: 'edit', draft: next, now: Date.now() }, MUSIC_TIMING_PREVIEW_DEBOUNCE_MS)
    )
    return next
  }, [ctx.scheduleTimingPreviewStep])

  const clearTimingPreviewState = useCallback(() => {
    musicPreviewFingerprintRef.current = null
    if (ctx.musicPreviewDebounceRef.current) {
      clearTimeout(ctx.musicPreviewDebounceRef.current)
      ctx.musicPreviewDebounceRef.current = null
    }
    ctx.musicPreviewSchedulerRef.current = { inFlight: null, pendingLatest: null, lastValid: null, debounceDueAt: null, lastToken: 0 }
    ctx.setMusicMapPreview(null)
    ctx.setMusicPreviewPending(false)
  }, [])

  const discardTimingChanges = useCallback(() => {
    if (musicSaveInFlightRef.current !== null || musicSaveBusy || musicTimingRecoveryBusy) return null
    const current = ctx.musicTimingDraftRef.current
    if (!current || current.dirty !== true) return null
    const next = musicTimingDiscardDraft(current)
    ctx.musicTimingDraftRef.current = next
    ctx.setMusicTimingDraft(next)
    setMusicSaveConflict(null)
    clearTimingPreviewState()
    return next
  }, [clearTimingPreviewState, musicSaveBusy, musicTimingRecoveryBusy])

  const recoverTimingConflictLatest = useCallback(async action => {
    if (musicSaveBusy || musicTimingRecoveryBusy || musicTimingReadInFlightRef.current) return null
    const current = ctx.musicTimingDraftRef.current
    if (!current) return null
    const projectRef = current.scope === 'project' ? musicProjectRef(ctx.activeProject) : null
    if (current.scope === 'project' && !projectRef) return null
    const token = ++musicTimingRecoveryTokenRef.current
    const snapshot = {
      token,
      epoch: current.epoch,
      trackSha256: current.trackSha256,
      evidenceId: current.evidenceId,
      scope: current.scope,
      generation: current.generation
    }
    musicTimingReadInFlightRef.current = true
    setMusicTimingRecoveryBusy(true)
    try {
      const envelope = await fetchMusicTimingDraft(rest, {
        trackSha256: current.trackSha256,
        ...(projectRef ? { projectRef } : {}),
        epoch: current.epoch,
        token
      })
      const live = ctx.musicTimingDraftRef.current
      if (
        !live ||
        musicTimingRecoveryTokenRef.current !== snapshot.token ||
        ctx.contextEpochRef.current !== snapshot.epoch ||
        !musicTimingReadShouldCommit(envelope, { epoch: snapshot.epoch, token: snapshot.token }) ||
        live.trackSha256 !== snapshot.trackSha256 ||
        live.evidenceId !== snapshot.evidenceId ||
        live.scope !== snapshot.scope ||
        live.epoch !== snapshot.epoch ||
        live.generation !== snapshot.generation
      ) return null
      const latest = envelope.readResult
      if (!latest || latest.ok !== true) return null
      if (action === 'reload') {
        const next = musicTimingInitialDraft(latest, {
          trackSha256: snapshot.trackSha256,
          evidenceId: snapshot.evidenceId,
          scope: snapshot.scope,
          epoch: snapshot.epoch
        })
        ctx.musicTimingDraftRef.current = next
        ctx.setMusicTimingDraft(next)
        setMusicSaveConflict(null)
        clearTimingPreviewState()
        return next
      }
      if (action === 'review') return applyTimingConflictLatest(latest)
      return null
    } catch {
      return null
    } finally {
      if (musicTimingRecoveryTokenRef.current === snapshot.token) {
        musicTimingReadInFlightRef.current = false
        setMusicTimingRecoveryBusy(false)
      }
    }
  }, [ctx.activeProject, applyTimingConflictLatest, clearTimingPreviewState, musicSaveBusy, musicTimingRecoveryBusy])

  const reloadTimingConflictLatest = useCallback(() => recoverTimingConflictLatest('reload'), [recoverTimingConflictLatest])
  const reviewTimingConflictLatest = useCallback(() => recoverTimingConflictLatest('review'), [recoverTimingConflictLatest])

  const buildTimingPostSaveResolveRequest = useCallback(adopted => {
    const draft = adopted || ctx.musicTimingDraftRef.current
    if (!draft) return null
    if (draft.scope === 'project') return musicTimingPostSaveResolveRequest(draft, musicProjectRef(ctx.activeProject))
    return musicTimingPostSaveResolveRequest(draft)
  }, [ctx.activeProject])

  const handleTimingMapRefreshFailure = useCallback(() => {
    ctx.setMusicMap(null)
    ctx.setMusicMapPreview(null)
    setMusicMapRefreshPending(true)
    ctx.setMusicMapDiagnostic(musicTimingMapRefreshPendingLabel())
  }, [])

  const retryTimingMapRefresh = useCallback(async () => {
    const draft = ctx.musicTimingDraftRef.current
    if (!draft || musicSaveBusy || musicTimingRecoveryBusy) return null
    const token = ++musicSaveTokenRef.current
    const dispatched = {
      token,
      epoch: draft.epoch,
      trackSha256: draft.trackSha256,
      evidenceId: draft.evidenceId,
      scope: draft.scope,
      generation: draft.generation
    }
    const body = draft.scope === 'project'
      ? musicTimingResolveRetryRequest(draft, musicProjectRef(ctx.activeProject))
      : musicTimingResolveRetryRequest(draft)
    const liveSnapshot = () => {
      const live = ctx.musicTimingDraftRef.current
      return live
        ? {
          token: musicSaveTokenRef.current,
          epoch: live.epoch,
          trackSha256: live.trackSha256,
          evidenceId: live.evidenceId,
          scope: live.scope,
          generation: live.generation
        }
        : null
    }
    setMusicTimingRecoveryBusy(true)
    try {
      const resolved = await rest('/music/map/resolve', { method: 'POST', body, timeoutMs: 30_000 })
      if (!musicTimingSaveShouldCommit(dispatched, liveSnapshot())) return null
      if (!resolved || resolved.ok !== true || !resolved.map) {
        handleTimingMapRefreshFailure()
        return null
      }
      ctx.setMusicMap(resolved.map)
      setMusicMapRefreshPending(false)
      ctx.setMusicMapDiagnostic('')
      return resolved.map
    } catch {
      if (musicTimingSaveShouldCommit(dispatched, liveSnapshot())) handleTimingMapRefreshFailure()
      return null
    } finally {
      setMusicTimingRecoveryBusy(false)
    }
  }, [ctx.activeProject, handleTimingMapRefreshFailure, musicSaveBusy, musicTimingRecoveryBusy])

  const requestTimingSave = useCallback(async () => {
    const draft = ctx.musicTimingDraftRef.current
    if (!draft) return null
    if (!timingSaveOwnership.eligibility.enabled) return null
    if (musicSaveInFlightRef.current !== null || musicSaveBusy) return null
    const requestBody = draft.scope === 'project'
      ? musicTimingSaveRequest(draft, musicProjectRef(ctx.activeProject))
      : musicTimingSaveRequest(draft)
    const token = ++musicSaveTokenRef.current
    const dispatched = {
      token,
      epoch: draft.epoch,
      trackSha256: draft.trackSha256,
      evidenceId: draft.evidenceId,
      scope: draft.scope,
      generation: draft.generation
    }
    musicSaveInFlightRef.current = dispatched
    setMusicSaveBusy(true)
    const liveSnapshot = () => {
      const live = ctx.musicTimingDraftRef.current
      if (!live) return null
      return {
        token: musicSaveTokenRef.current,
        epoch: live.epoch,
        trackSha256: live.trackSha256,
        evidenceId: live.evidenceId,
        scope: live.scope,
        generation: live.generation
      }
    }
    try {
      const response = await rest('/music/interpretation', { method: 'PUT', body: requestBody, timeoutMs: 30_000 })
      if (!musicTimingSaveShouldCommit(dispatched, liveSnapshot())) return null
      if (musicTimingConflictFromSaveError(draft, response)) {
        return handleTimingSaveFailure({ draft, error: response })
      }
      if (!response || response.ok !== true) return null
      const adopted = handleTimingSaveSuccess({ draft, response })
      const resolveBody = adopted.scope === 'project'
        ? musicTimingPostSaveResolveRequest(adopted, musicProjectRef(ctx.activeProject))
        : musicTimingPostSaveResolveRequest(adopted)
      const resolved = await rest('/music/map/resolve', { method: 'POST', body: resolveBody, timeoutMs: 30_000 })
      if (!musicTimingSaveShouldCommit(dispatched, liveSnapshot())) return adopted
      if (!resolved || resolved.ok !== true || !resolved.map) {
        handleTimingMapRefreshFailure()
        return adopted
      }
      ctx.setMusicMap(resolved.map)
      musicPreviewFingerprintRef.current = null
      ctx.setMusicMapPreview(null)
      ctx.setMusicPreviewPending(false)
      setMusicMapRefreshPending(false)
      ctx.setMusicMapDiagnostic('')
      return adopted
    } finally {
      if (musicSaveInFlightRef.current === dispatched) musicSaveInFlightRef.current = null
      setMusicSaveBusy(false)
    }
  }, [ctx.activeProject, musicSaveBusy, handleTimingSaveSuccess, handleTimingSaveFailure, handleTimingMapRefreshFailure, timingSaveOwnership])
  ctx.latestTimingSaveRef.current = requestTimingSave

  const saveTimingChanges = useCallback(() => {
    if (!timingSaveOwnership.eligibility.enabled) return null
    return requestTimingSave()
  }, [requestTimingSave, timingSaveOwnership])

  const inspectorSequence = useMemo(() => {
    const previewLayer = musicGhostDraftLayer(ctx.musicMapPreview)
    const layer = previewLayer || ctx.musicMap
    const beats = layer && typeof layer === 'object' && !Array.isArray(layer) ? layer.beats : null
    return Array.isArray(beats) ? beats : []
  }, [ctx.musicMapPreview, ctx.musicMap])

  const insertMusicTimestamp = useCallback(
    seconds => {
      const token = `[${formatMusicTime(seconds, true)}] `
      const target = ctx.promptRef.current
      const start = Number.isFinite(target?.selectionStart) ? target.selectionStart : ctx.prompt.length
      const end = Number.isFinite(target?.selectionEnd) ? target.selectionEnd : start
      const next = `${ctx.prompt.slice(0, start)}${token}${ctx.prompt.slice(end)}`
      ctx.setPrompt(next)
      requestAnimationFrame(() => {
        target?.focus()
        target?.setSelectionRange(start + token.length, start + token.length)
      })
    },
    [ctx.prompt]
  )

  const addMusicKeyframe = useCallback(
    event => {
      const frame = Math.min(MAX_FRAME, Math.max(0, Math.round(Number(event?.frame) || 0)))
      ctx.setMode('keyframes_to_video')
      if (ctx.musicSelection) {
        const raw = Math.max(0, Number(ctx.musicSelection.end) - Number(ctx.musicSelection.start))
        ctx.setDurationText(String(Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(raw)))))
      }
      ctx.setKeyframes(current => {
        if (current.some(row => Number(row.frame) === frame && row.source.trim())) return current
        const empty = current.findIndex(row => Number(row.frame) === frame)
        if (empty >= 0) return current
        if (current.length >= MAX_KEYFRAMES) return current
        return [...current, newKeyframe(frame)].sort(byFrame)
      })
      ctx.setTab('create')
      ctx.note(`Added a musical keyframe at ${formatFrameTimecode(frame, FPS)}.`)
    },
    [ctx.musicSelection, ctx.note]
  )
  return {
  musicSaveTokenRef, musicSaveInFlightRef, musicPreviewFingerprintRef, musicTimingReadInFlightRef,
  musicTimingRecoveryTokenRef, musicSaveBusy, setMusicSaveBusy, musicSaveConflict,
  setMusicSaveConflict, musicMapRefreshPending, setMusicMapRefreshPending, musicTimingRecoveryBusy,
  setMusicTimingRecoveryBusy, timingSaveOwnership, buildTimingSaveRequest, handleTimingSaveSuccess,
  handleTimingSaveFailure, applyTimingConflictLatest, clearTimingPreviewState, discardTimingChanges,
  recoverTimingConflictLatest, reloadTimingConflictLatest, reviewTimingConflictLatest, buildTimingPostSaveResolveRequest,
  handleTimingMapRefreshFailure, retryTimingMapRefresh, requestTimingSave, saveTimingChanges,
  inspectorSequence, insertMusicTimestamp, addMusicKeyframe
  };
}
