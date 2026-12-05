// Stage F3a: useShootMusicMap; preserve call position and hook order.
import { normalizeMusicSelection } from "../../music/timing-ui/music-timing-inspector.js";
import { fetchMusicEvidence, fetchMusicTimingDraft, musicTimingInitialDraft, musicTimingReadShouldCommit } from "../../music/timing/music-timing-preview-debounce-ms.js";
import { musicEventsInRange, musicEvidenceDuration, musicKeyframeSlots } from "../../music/transport/format-music-time.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { rest } from "../../shared/api/runtime.js";
import { CONTINUATION_MAX_SECONDS, DURATION_MAX, DURATION_MIN } from "../../shared/util/constants.js";
import { useCallback } from "../../shared/util/react.js";

export function useShootMusicMap(ctx) {
  const loadNeutralMusicMap = useCallback(
    async (result, analyzedSource) => {
      const sourceSha256 = result?.source_sha256
      if (typeof sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sourceSha256)) return
      if (analyzedSource !== ctx.musicTrack) return
      const request = ++ctx.musicMapRequestRef.current
      const epoch = ctx.contextEpochRef.current
      const projectRef = musicProjectRef(ctx.activeProject)
      // The diagnostic stays the short label; the backend's own neutral message
      // (when it sent one) is kept separately so the Music module can say why.
      const markUnavailable = detail => {
        ctx.setMusicMapDiagnostic('Music Map unavailable')
        if (typeof ctx.setMusicMapReason === 'function') {
          ctx.setMusicMapReason(detail && typeof detail.message === 'string' ? detail.message.slice(0, 200) : '')
        }
      }
      if (typeof ctx.musicTimingReadInFlightRef !== 'undefined') ctx.musicTimingReadInFlightRef.current = true
      try {
        const imported = await rest('/music/evidence/import-v6', {
          method: 'POST',
          body: { track_sha256: sourceSha256 },
          timeoutMs: 30_000
        })
        if (epoch !== ctx.contextEpochRef.current || request !== ctx.musicMapRequestRef.current || analyzedSource !== ctx.musicTrack) return
        if (!imported || imported.ok !== true || !/^[0-9a-f]{64}$/.test(imported.evidence_id || '')) {
          markUnavailable(imported)
          return
        }
        const resolved = await rest('/music/map/resolve', {
          method: 'POST',
          body: {
            track_sha256: sourceSha256,
            evidence_id: imported.evidence_id,
            ...(projectRef ? { project_ref: projectRef } : {})
          },
          timeoutMs: 30_000
        })
        if (epoch !== ctx.contextEpochRef.current || request !== ctx.musicMapRequestRef.current || analyzedSource !== ctx.musicTrack) return
        const map = resolved?.map
        const mapId = map?.map_id
        const scope = map?.interpretation?.scope
        const revision = map?.interpretation?.revision
        if (
          !resolved ||
          resolved.ok !== true ||
          !/^[0-9a-f]{64}$/.test(mapId || '') ||
          !scope ||
          !['project', 'scratch', 'default'].includes(scope.kind) ||
          !Number.isInteger(revision) ||
          revision < 0 ||
          (scope.kind === 'default' && revision !== 0) ||
          (scope.kind !== 'default' && revision < 1)
        ) {
          markUnavailable(resolved)
          return
        }
        const interpretation =
          scope.kind === 'project'
            ? `Project r${revision}`
            : scope.kind === 'scratch'
              ? `Scratch r${revision}`
              : 'Default'
        if (epoch !== ctx.contextEpochRef.current || request !== ctx.musicMapRequestRef.current || analyzedSource !== ctx.musicTrack) return
        ctx.setMusicMapIdentity({ evidenceId: imported.evidence_id, mapId, interpretation })
        ctx.setMusicMap(map)
        ctx.setMusicMapDiagnostic('')
        try {
          const evidenceEnvelope = await fetchMusicEvidence(rest, {
            trackSha256: sourceSha256,
            evidenceId: imported.evidence_id,
            epoch,
            token: request
          })
          if (analyzedSource !== ctx.musicTrack) return
          if (!musicTimingReadShouldCommit(evidenceEnvelope, { epoch: ctx.contextEpochRef.current, token: ctx.musicMapRequestRef.current })) return
          ctx.setMusicEvidence(evidenceEnvelope.evidence && evidenceEnvelope.evidence.ok === true ? evidenceEnvelope.evidence.evidence : null)
        } catch {
          if (analyzedSource !== ctx.musicTrack) return
          ctx.setMusicEvidence(null)
        }
        const timingEnvelope = await fetchMusicTimingDraft(rest, {
          trackSha256: sourceSha256,
          ...(projectRef ? { projectRef } : {}),
          scope: projectRef ? 'project' : 'scratch',
          epoch,
          token: request
        })
        if (analyzedSource !== ctx.musicTrack) return
        if (!musicTimingReadShouldCommit(timingEnvelope, { epoch: ctx.contextEpochRef.current, token: ctx.musicMapRequestRef.current })) return
        const initialTimingDraft = musicTimingInitialDraft(timingEnvelope.readResult, {
          trackSha256: sourceSha256,
          evidenceId: imported.evidence_id,
          scope: projectRef ? 'project' : 'scratch',
          epoch: ctx.contextEpochRef.current
        })
        ctx.musicTimingDraftRef.current = initialTimingDraft
        ctx.setMusicTimingDraft(initialTimingDraft)
        ctx.musicPreviewFingerprintRef.current = null
        ctx.setMusicMapPreview(null)
        ctx.setMusicPreviewPending(false)
        if (ctx.musicPreviewDebounceRef.current) {
          clearTimeout(ctx.musicPreviewDebounceRef.current)
          ctx.musicPreviewDebounceRef.current = null
        }
        ctx.musicPreviewSchedulerRef.current = { inFlight: null, pendingLatest: null, lastValid: null, debounceDueAt: null, lastToken: 0 }
      } catch {
        if (epoch === ctx.contextEpochRef.current && request === ctx.musicMapRequestRef.current && analyzedSource === ctx.musicTrack) {
          ctx.setMusicMapDiagnostic('Music Map unavailable')
          if (typeof ctx.setMusicMapReason === 'function') ctx.setMusicMapReason('Tempo and meter could not be read just now.')
        }
      } finally {
        if (typeof ctx.musicTimingReadInFlightRef !== 'undefined') ctx.musicTimingReadInFlightRef.current = false
      }
    },
    [ctx.activeProject, ctx.musicTrack]
  )

  // w24-rest (maintainer review): the selected model's shot decides the slots: a catalog keyframe track (H3) ends at its
  // last frame for the set length and allows its own count; the classic form ends at its duration.
  const slotLimits = () => ctx.keyframesControl
    ? { maxFrame: Number(ctx.catalogMaxFrame) || 0, max: Number(ctx.keyframesControl.max) || undefined }
    : { maxFrame: Number(ctx.maxFrame) || 0 }
  // The beats the shot covers: the selection from its start for the shot's length (24 fps frames).
  const shotRange = sel => { const lim = slotLimits(); return sel && lim.maxFrame > 0 ? { ...sel, end: Math.min(Number(sel.end), Number(sel.start) + lim.maxFrame / 24) } : sel }
  const handleMusicAnalysis = useCallback(
    (result, analyzedSource) => {
      if (analyzedSource !== ctx.musicTrack) return
      ctx.setMusicAnalysis(result)
      ctx.setMusicPeaks(null)
      const cap = ctx.mode === 'video_continuation' ? CONTINUATION_MAX_SECONDS : DURATION_MAX
      const authoritativeDuration = typeof musicEvidenceDuration === 'function' ? musicEvidenceDuration(result) : 0
      // Lane w25-audio2 item 6 (P1 VID-154): opening a song (the hidden timeline opens the project's musicTrack as soon
      // as Video is shown) is a read. It keeps the stored selection and never writes the shot's length or keyframes:
      // a fresh Sample film got 10 empty guide keyframes past its 5 s end from merely opening Video. Beat slots come
      // only from the artist's own IN–OUT (handleMusicSelection), inside the shot (w24-rest).
      ctx.setMusicSelection(kept => (kept && Number(kept.end) > Number(kept.start) ? normalizeMusicSelection(kept, authoritativeDuration, cap) : null))
      ctx.setMusicMapIdentity(null)
      if (typeof ctx.setMusicMap === 'function') ctx.setMusicMap(null)
      if (typeof ctx.setMusicMapPreview === 'function') ctx.setMusicMapPreview(null)
      if (typeof ctx.setMusicPreviewPending === 'function') ctx.setMusicPreviewPending(false)
      if (typeof ctx.setMusicEvidence === 'function') ctx.setMusicEvidence(null)
      ctx.setMusicMapDiagnostic('')
      void loadNeutralMusicMap(result, analyzedSource)
    },
    [loadNeutralMusicMap, ctx.mode, ctx.musicTrack]
  )

  const handleMusicPeaks = useCallback(
    (result, analyzedSource) => {
      if (analyzedSource !== ctx.musicTrack) return
      ctx.setMusicPeaks(result)
    },
    [ctx.musicTrack]
  )

  // w25-audio2 item 6: `{ restore: true }` = the stored range coming back (Audio's /music/range read): shown, never slots.
  const handleMusicSelection = useCallback(
    (next, how = null) => {
      ctx.setMusicSelection(next)
      if (!next || (how && how.restore)) return
      const raw = Math.max(0, Number(next.end) - Number(next.start))
      const cap = ctx.mode === 'video_continuation' ? CONTINUATION_MAX_SECONDS : DURATION_MAX
      ctx.setDurationText(String(Math.min(cap, Math.max(DURATION_MIN, Math.round(raw)))))
      ctx.setKeyframes(current => musicKeyframeSlots(current, musicEventsInRange(ctx.musicAnalysis, shotRange(next), { limit: slotLimits().max }), slotLimits()))
    },
    [ctx.mode, ctx.musicAnalysis]
  )
  return {
  loadNeutralMusicMap, handleMusicAnalysis, handleMusicPeaks, handleMusicSelection
  };
}
