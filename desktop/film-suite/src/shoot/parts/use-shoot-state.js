// Stage F3a: useShootState; preserve call position and hook order.
import { initialGenerationSelection, isPaidVideoProvider } from "../../catalog/legacy-state-migration.js";
import { SHOOT_TABS } from "../../project/context/project-state-keys.js";
import { writeGenerationGate } from "../../shared/api/health/generation-health-request.js";
import { normaliseRememberedJob } from "../../shared/api/jobs/normalize-status.js";
import { store } from "../../shared/api/runtime.js";
import { storageGet } from "../../shared/api/storage.js";
import { CATALOG_DRAFTS_KEY } from "../../catalog/targets/derive-provider-target.js";
import { IDLE_STATUS, MEDIA_AUDIT_LIMIT, MODES } from "../../shared/util/constants.js";
import { MEDIA_MUSIC_ROOTS_KEY, newKeyframe } from "../../shared/util/media/by-frame.js";
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { invalidateContinuationEdit } from "../continuation-prepare/format-media-audit-time.js";

export function useShootState(ctx) {
  const projectRevisionRef = useRef(Number(ctx.activeProject?.shoot?.revision) || 1)
  const projectMetadataRevisionRef = useRef(Number(ctx.activeProject?.revision) || 1)
  const initialSelection = initialGenerationSelection(ctx.saved)
  const initialProviderId = initialSelection.providerId
  // Lane p5-vid: a stored paid selection waits for the catalog (pending); when the catalog no longer offers it, it
  // falls back to the local default (use-shoot-catalog) and use-shoot-persistence saves nothing until a real change.
  const paidSelectionOpenRef = useRef(isPaidVideoProvider(initialSelection.providerId) ? { phase: 'pending' } : null)
  const initialMode = ctx.saved.mode && MODES[ctx.saved.mode] ? ctx.saved.mode : 'text_to_video'

  const [catalog, setCatalog] = useState(null)
  const catalogSeqRef = useRef(0)
  const [selectedProviderId, setSelectedProviderId] = useState(initialProviderId)
  const [selectedTargetId, setSelectedTargetId] = useState(
    initialSelection.targetId
  )
  // Per-target drafts: each provider|target keeps its own form state so
  // switching targets never reinterprets fields across them.
  const [drafts, setDrafts] = useState(
    ctx.saved && typeof ctx.saved.drafts === 'object' && ctx.saved.drafts ? ctx.saved.drafts : {}
  )
  // Lane w29-fix2 item 1 (P2 VID-166; M-84 / M-197 for the rest of the draft): the catalog targets' drafts live in the
  // project's shoot state (catalogDrafts), so a copied project keeps its Sound track. In a project the old plugin-storage
  // drafts are only read (use-shoot-catalog: a target's old draft moves into the project with its first change, opening
  // writes nothing); Loose work keeps them in plugin storage as before.
  const [catalogDrafts, setCatalogDrafts] = useState(() => {
    const own = ctx.activeProject ? ctx.saved && ctx.saved.catalogDrafts : storageGet(CATALOG_DRAFTS_KEY, {})
    return own && typeof own === 'object' && !Array.isArray(own) ? own : {}
  })
  const [h3Prompt, setH3Prompt] = useState(typeof ctx.saved.h3Prompt === 'string' ? ctx.saved.h3Prompt : '')
  const [h3Duration, setH3Duration] = useState(Number.isFinite(Number(ctx.saved.h3Duration)) ? Number(ctx.saved.h3Duration) : 5)
  const [h3Seed, setH3Seed] = useState(typeof ctx.saved.h3Seed === 'string' ? ctx.saved.h3Seed : '')
  const [h3Aspect, setH3Aspect] = useState(typeof ctx.saved.h3Aspect === 'string' ? ctx.saved.h3Aspect : '')
  const [h3Megapixels, setH3Megapixels] = useState(
    typeof ctx.saved.h3Megapixels === 'string' ? ctx.saved.h3Megapixels : ''
  )
  // Sampling controls of a target that declares them (steps, sampler, scheduler):
  // draft text; '' means the catalog default.
  const [h3Steps, setH3Steps] = useState(typeof ctx.saved.h3Steps === 'string' ? ctx.saved.h3Steps : '')
  const [h3Sampler, setH3Sampler] = useState(typeof ctx.saved.h3Sampler === 'string' ? ctx.saved.h3Sampler : '')
  const [h3Scheduler, setH3Scheduler] = useState(typeof ctx.saved.h3Scheduler === 'string' ? ctx.saved.h3Scheduler : '')
  const [heldQueue, setHeldQueue] = useState(Array.isArray(ctx.migrated.heldQueue) ? ctx.migrated.heldQueue : [])
  // The hold is armed only when there is actually something held: an upgrade
  // with an empty legacy queue must not block the first new submission.
  const [migrationHold, setMigrationHold] = useState(
    Boolean(ctx.migrated.upgraded && ctx.migrated.heldQueue.length)
  )

  const [tab, setTab] = useState(() => (ctx.tabRequest && SHOOT_TABS.has(ctx.tabRequest.tab) ? ctx.tabRequest.tab : 'create'))
  // The Film Suite page drives the internal tab (Shoot -> Create, Music ->
  // Music, Open Media -> Media). A request is a {tab, n} pair so asking for
  // the same tab twice still lands after the user moved away inside the pane.
  const tabRequestN = ctx.tabRequest ? ctx.tabRequest.n : 0
  useEffect(() => {
    if (ctx.tabRequest && SHOOT_TABS.has(ctx.tabRequest.tab)) setTab(ctx.tabRequest.tab)
  }, [tabRequestN])
  const [mode, setMode] = useState(initialMode)
  const [prompt, setPrompt] = useState(typeof ctx.saved.prompt === 'string' ? ctx.saved.prompt : '')
  const [aspectRatio, setAspectRatio] = useState(ctx.saved.aspectRatio || 'auto')
  const [durationText, setDurationText] = useState(typeof ctx.saved.durationText === 'string' ? ctx.saved.durationText : '')
  const [audio, setAudio] = useState(ctx.saved.audio !== false)
  const [grounding, setGrounding] = useState(ctx.saved.grounding !== false)
  const [seed, setSeed] = useState(typeof ctx.saved.seed === 'string' ? ctx.saved.seed : '')
  const [version, setVersion] = useState(typeof ctx.saved.version === 'string' ? ctx.saved.version : '')
  const [image, setImage] = useState(typeof ctx.saved.image === 'string' ? ctx.saved.image : '')
  const [keyframes, setKeyframes] = useState(
    Array.isArray(ctx.saved.keyframes) && ctx.saved.keyframes.length ? ctx.saved.keyframes : [newKeyframe(0)]
  )
  const [video, setVideo] = useState(typeof ctx.saved.video === 'string' ? ctx.saved.video : '')
  const [parent, setParent] = useState(ctx.saved.parent && typeof ctx.saved.parent === 'object' ? ctx.saved.parent : null)
  const [approvedRoots, setApprovedRoots] = useState(
    Array.isArray(ctx.saved.approvedRoots)
      ? ctx.saved.approvedRoots.filter(root => typeof root === 'string' && root.trim())
      : []
  )
  const [mediaView, setMediaView] = useState(ctx.saved.mediaView === 'grid' ? 'grid' : 'list')
  const [mediaType, setMediaType] = useState(
    ['all', 'image', 'video'].includes(ctx.saved.mediaType) ? ctx.saved.mediaType : 'all'
  )
  const [mediaContinuationFilter, setMediaContinuationFilter] = useState(
    ctx.saved.mediaContinuationFilter === 'usable' ? 'usable' : 'all'
  )
  const [mediaAudit, setMediaAudit] = useState(
    Array.isArray(ctx.saved.mediaAudit) ? ctx.saved.mediaAudit.slice(0, MEDIA_AUDIT_LIMIT) : []
  )
  const [musicTrack, setMusicTrack] = useState(typeof ctx.saved.musicTrack === 'string' ? ctx.saved.musicTrack : '')
  const [musicAnalysis, setMusicAnalysis] = useState(null)
  const [musicPeaks, setMusicPeaks] = useState(null)
  const [musicMapIdentity, setMusicMapIdentity] = useState(null)
  const [musicMap, setMusicMap] = useState(null)
  const [musicMapDiagnostic, setMusicMapDiagnostic] = useState('')
  const [musicMapReason, setMusicMapReason] = useState('')
  const [musicTimingDraft, setMusicTimingDraft] = useState(null)
  const [musicMapPreview, setMusicMapPreview] = useState(null)
  const [musicPreviewPending, setMusicPreviewPending] = useState(false)
  const [musicEvidence, setMusicEvidence] = useState(null)
  const musicMapRequestRef = useRef(0)
  const musicPreviewRequestRef = useRef(0)
  const [musicSelection, setMusicSelection] = useState(
    ctx.saved.musicSelection && typeof ctx.saved.musicSelection === 'object' ? ctx.saved.musicSelection : null
  )
  const [previewAsset, setPreviewAsset] = useState(null)
  const [outputFolder, setOutputFolder] = useState(typeof ctx.saved.outputFolder === 'string' ? ctx.saved.outputFolder : '')
  const [filename, setFilename] = useState(typeof ctx.saved.filename === 'string' ? ctx.saved.filename : '')
  const [advanced, setAdvanced] = useState(false)
  const [jobs, setJobs] = useState(
    Array.isArray(ctx.migrated.jobs) ? ctx.migrated.jobs.map(normaliseRememberedJob) : []
  )
  const [status, setStatus] = useState(IDLE_STATUS)
  const [generationHealth, setGenerationHealth] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [pollingIds, setPollingIds] = useState([])
  const [cancellingIds, setCancellingIds] = useState([])
  const [pending, setPending] = useState(Array.isArray(ctx.migrated.pending) ? ctx.migrated.pending : [])
  const [outgoing, setOutgoing] = useState(ctx.migrated.outgoing || null)
  const [lastSubmitAt, setLastSubmitAt] = useState(Number(ctx.saved.lastSubmitAt) || 0)
  const [sequence, setSequence] = useState(Number(ctx.saved.sequence) || 1)
  const [recipeDropOver, setRecipeDropOver] = useState(false)
  const [backfilling, setBackfilling] = useState(false)
  const [continuationPreflight, setContinuationPreflight] = useState(null)
  const [continuationRange, setContinuationRangeState] = useState(null)
  const [preparingContinuation, setPreparingContinuation] = useState(false)
  const [preparingSelection, setPreparingSelection] = useState(false)
  const [preparingSource, setPreparingSource] = useState(false)
  const [preparingPlayback, setPreparingPlayback] = useState(false)
  const [mediaAssets, setMediaAssets] = useState([])
  const [mediaLoading, setMediaLoading] = useState(false)
  const [mediaError, setMediaError] = useState('')
  // Folders are read only when the artist asks ("Show files"), never on open.
  // mediaListedRoots: the folders the assets in memory were read for (null =
  // not read this session). mediaListSeqRef ignores a cancelled/late reply.
  const [mediaListedRoots, setMediaListedRoots] = useState(null)
  const [mediaLoadingSince, setMediaLoadingSince] = useState(0)
  // The bounded /media/list's summary (files found, cap, depth); null on an
  // older backend that sends none.
  const [mediaSummary, setMediaSummary] = useState(null)
  const mediaListSeqRef = useRef(0)
  // Folders Music added so it can read a song: root -> song name (shown on the pill).
  const [mediaMusicRoots, setMediaMusicRoots] = useState(() => {
    const saved = storageGet(MEDIA_MUSIC_ROOTS_KEY, {})
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  })
  const [musicFolderNote, setMusicFolderNote] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [projectSaveIssue, setProjectSaveIssue] = useState(null)
  const [contextSavePending, setContextSavePending] = useState(Boolean(store || ctx.activeProject))

  const jobsRef = useRef(jobs)
  const projectSaveIssueRef = useRef(null)
  const projectSaveRequestRef = useRef(0)
  const promptRef = useRef(null)
  useEffect(() => () => {
    musicMapRequestRef.current += 1
  }, [])
  const pollRef = useRef(null)
  const inFlight = useRef(new Set())
  const cancellingRef = useRef(new Set())
  const lastPolled = useRef(new Map())
  const sending = useRef(false)
  const healthRetryUntilRef = useRef(0)
  const generationGateRef = useRef({
    providerId: selectedProviderId,
    targetId: selectedTargetId,
    health: null,
    epoch: 0
  })
  const continuationPrepareGuardRef = useRef(null)
  const continuationEditEpochRef = useRef(0)
  const continuationSourceRef = useRef(video)
  const setContinuationVideo = useCallback(value => {
    invalidateContinuationEdit(continuationPrepareGuardRef, continuationEditEpochRef)
    continuationSourceRef.current = typeof value === 'string' ? value : ''
    setVideo(value)
  }, [])
  const setContinuationRange = useCallback(value => {
    invalidateContinuationEdit(continuationPrepareGuardRef, continuationEditEpochRef)
    setContinuationRangeState(value)
  }, [])
  useEffect(() => {
    invalidateContinuationEdit(continuationPrepareGuardRef, continuationEditEpochRef)
  }, [selectedProviderId, selectedTargetId])
  if (continuationSourceRef.current !== video) continuationSourceRef.current = video
  if (
    generationGateRef.current.providerId !== selectedProviderId ||
    generationGateRef.current.targetId !== selectedTargetId
  ) {
    writeGenerationGate(generationGateRef, selectedProviderId, selectedTargetId, null)
  }

  const note = useCallback((text, tone = 'info') => setStatus({ tone, text }), [])
  return {
  projectRevisionRef, projectMetadataRevisionRef, initialProviderId, initialMode, paidSelectionOpenRef,
  catalog, setCatalog, catalogSeqRef, selectedProviderId,
  setSelectedProviderId, selectedTargetId, setSelectedTargetId, drafts,
  setDrafts, catalogDrafts, setCatalogDrafts, h3Prompt, setH3Prompt, h3Duration,
  setH3Duration, h3Seed, setH3Seed, h3Aspect,
  setH3Aspect, h3Megapixels, setH3Megapixels, h3Steps,
  setH3Steps, h3Sampler, setH3Sampler, h3Scheduler,
  setH3Scheduler, heldQueue,
  setHeldQueue, migrationHold, setMigrationHold, tab,
  setTab, tabRequestN, mode, setMode,
  prompt, setPrompt, aspectRatio, setAspectRatio,
  durationText, setDurationText, audio, setAudio,
  grounding, setGrounding, seed, setSeed,
  version, setVersion, image, setImage,
  keyframes, setKeyframes, video, setVideo,
  parent, setParent, approvedRoots, setApprovedRoots,
  mediaView, setMediaView, mediaType, setMediaType,
  mediaContinuationFilter, setMediaContinuationFilter, mediaAudit, setMediaAudit,
  musicTrack, setMusicTrack, musicAnalysis, setMusicAnalysis,
  musicPeaks, setMusicPeaks, musicMapIdentity, setMusicMapIdentity,
  musicMap, setMusicMap, musicMapDiagnostic, setMusicMapDiagnostic,
  musicMapReason, setMusicMapReason, musicTimingDraft, setMusicTimingDraft,
  musicMapPreview, setMusicMapPreview, musicPreviewPending, setMusicPreviewPending,
  musicEvidence, setMusicEvidence, musicMapRequestRef, musicPreviewRequestRef,
  musicSelection, setMusicSelection, previewAsset, setPreviewAsset,
  outputFolder, setOutputFolder, filename, setFilename,
  advanced, setAdvanced, jobs, setJobs,
  status, setStatus, generationHealth, setGenerationHealth,
  submitting, setSubmitting, pollingIds, setPollingIds,
  cancellingIds, setCancellingIds, pending, setPending,
  outgoing, setOutgoing, lastSubmitAt, setLastSubmitAt,
  sequence, setSequence, recipeDropOver, setRecipeDropOver,
  backfilling, setBackfilling, continuationPreflight, setContinuationPreflight,
  continuationRange, setContinuationRangeState, preparingContinuation, setPreparingContinuation,
  preparingSelection, setPreparingSelection, preparingSource, setPreparingSource,
  preparingPlayback, setPreparingPlayback, mediaAssets, setMediaAssets,
  mediaLoading, setMediaLoading, mediaError, setMediaError,
  mediaListedRoots, setMediaListedRoots, mediaLoadingSince, setMediaLoadingSince,
  mediaSummary, setMediaSummary, mediaListSeqRef, mediaMusicRoots,
  setMediaMusicRoots, musicFolderNote, setMusicFolderNote, now,
  setNow, projectSaveIssue, setProjectSaveIssue, contextSavePending,
  setContextSavePending, jobsRef, projectSaveIssueRef, projectSaveRequestRef,
  promptRef, pollRef, inFlight, cancellingRef,
  lastPolled, sending, healthRetryUntilRef, generationGateRef,
  continuationPrepareGuardRef, continuationEditEpochRef, continuationSourceRef, setContinuationVideo,
  setContinuationRange, note
  };
}
