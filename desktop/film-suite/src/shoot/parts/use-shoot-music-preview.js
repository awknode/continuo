// Stage F3a: useShootMusicPreview; preserve call position and hook order.
import { MUSIC_TIMING_PREVIEW_DEBOUNCE_MS, musicGhostPreviewShouldCommit, musicTimingDraftFingerprint, musicTimingEditDraft, musicTimingPreviewRequest, musicTimingPreviewSchedule, musicTimingPreviewShouldCommit, musicTimingWriteFence } from "../../music/timing/music-timing-preview-debounce-ms.js";
import { rest } from "../../shared/api/runtime.js";
import { useCallback, useRef } from "../../shared/util/react.js";

export function useShootMusicPreview(ctx) {
  const musicPreviewSchedulerRef = useRef({ inFlight: null, pendingLatest: null, lastValid: null, debounceDueAt: null, lastToken: 0 })
  const musicPreviewDebounceRef = useRef(null)
  const musicTimingDraftRef = useRef(null)
  const musicPlayheadRef = useRef(null)

  const dispatchTimingPreview = useCallback(async dispatch => {
    const epoch = ctx.contextEpochRef.current
    try {
      const preview = await rest('/music/map/preview', {
        method: 'POST',
        body: musicTimingPreviewRequest(dispatch.draft),
        timeoutMs: 30_000
      })
      const step = musicTimingPreviewSchedule(musicPreviewSchedulerRef.current, { kind: 'settled', token: dispatch.token, ok: true, preview })
      musicPreviewSchedulerRef.current = step.state
      ctx.setMusicPreviewPending(step.dispatch !== null || step.state.inFlight !== null || step.state.debounceDueAt !== null)
      if (!step.accepted) return null
      if (epoch !== ctx.contextEpochRef.current) return null
      if (!musicTimingPreviewShouldCommit(dispatch, musicTimingDraftRef.current)) return null
      if (!musicGhostPreviewShouldCommit(preview, musicTimingDraftRef.current)) return null
      ctx.musicPreviewFingerprintRef.current = musicTimingDraftFingerprint(musicTimingDraftRef.current)
      ctx.setMusicMapPreview(preview)
      if (step.dispatch) void dispatchTimingPreview(step.dispatch)
      return preview
    } catch {
      const failed = musicTimingPreviewSchedule(musicPreviewSchedulerRef.current, { kind: 'settled', token: dispatch.token, ok: false, preview: null })
      musicPreviewSchedulerRef.current = failed.state
      ctx.setMusicPreviewPending(failed.dispatch !== null || failed.state.inFlight !== null || failed.state.debounceDueAt !== null)
      if (failed.dispatch) void dispatchTimingPreview(failed.dispatch)
      return null
    }
  }, [])

  const scheduleTimingPreviewStep = useCallback(step => {
    musicPreviewSchedulerRef.current = step.state
    ctx.setMusicPreviewPending(step.dispatch !== null || step.state.inFlight !== null || step.state.debounceDueAt !== null)
    if (step.dispatch) {
      if (musicPreviewDebounceRef.current) {
        clearTimeout(musicPreviewDebounceRef.current)
        musicPreviewDebounceRef.current = null
      }
      void dispatchTimingPreview(step.dispatch)
      return
    }
    if (step.state.inFlight || step.state.debounceDueAt === null || !step.state.pendingLatest) return
    if (musicPreviewDebounceRef.current) clearTimeout(musicPreviewDebounceRef.current)
    const wait = Math.max(0, step.state.debounceDueAt - Date.now())
    musicPreviewDebounceRef.current = setTimeout(() => {
      musicPreviewDebounceRef.current = null
      scheduleTimingPreviewStep(
        musicTimingPreviewSchedule(musicPreviewSchedulerRef.current, { kind: 'tick', now: Date.now() }, MUSIC_TIMING_PREVIEW_DEBOUNCE_MS)
      )
    }, wait)
  }, [dispatchTimingPreview])

  const applyTimingDraftEdit = useCallback(nextBody => {
    if (musicTimingWriteFence({ saveInFlight: ctx.musicSaveInFlightRef.current !== null || ctx.musicSaveBusy }).editsBlocked) return null
    const current = musicTimingDraftRef.current
    if (!current) return null
    const next = musicTimingEditDraft(current, nextBody)
    musicTimingDraftRef.current = next
    ctx.setMusicTimingDraft(next)
    scheduleTimingPreviewStep(
      musicTimingPreviewSchedule(musicPreviewSchedulerRef.current, { kind: 'edit', draft: next, now: Date.now() }, MUSIC_TIMING_PREVIEW_DEBOUNCE_MS)
    )
    return next
  }, [scheduleTimingPreviewStep])

  const flushTimingPreviewNow = useCallback(() => {
    const current = musicTimingDraftRef.current
    if (!current) return null
    scheduleTimingPreviewStep(
      musicTimingPreviewSchedule(musicPreviewSchedulerRef.current, { kind: 'pointer-release', draft: current }, MUSIC_TIMING_PREVIEW_DEBOUNCE_MS)
    )
    return current
  }, [scheduleTimingPreviewStep])
  return {
  musicPreviewSchedulerRef, musicPreviewDebounceRef, musicTimingDraftRef, musicPlayheadRef,
  dispatchTimingPreview, scheduleTimingPreviewStep, applyTimingDraftEdit, flushTimingPreviewNow
  };
}
