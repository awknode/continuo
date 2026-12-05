import { useShootDirtyDecision } from "./parts/use-shoot-dirty-decision.js";
import { useShootState } from "./parts/use-shoot-state.js";
import { useShootValidation } from "./parts/use-shoot-validation.js";
import { useShootPersistence } from "./parts/use-shoot-persistence.js";
import { useShootCatalog } from "./parts/use-shoot-catalog.js";
import { useShootJobs } from "./parts/use-shoot-jobs.js";
import { useShootSubmission } from "./parts/use-shoot-submission.js";
import { useShootContinuation } from "./parts/use-shoot-continuation.js";
import { useShootMediaSlots } from "./parts/use-shoot-media-slots.js";
import { useShootMusicMap } from "./parts/use-shoot-music-map.js";
import { useShootMusicPreview } from "./parts/use-shoot-music-preview.js";
import { useShootMusicSave } from "./parts/use-shoot-music-save.js";
import { useShootActions } from "./parts/use-shoot-actions.js";
// Migrated declarations: original text and comments preserved.








import { projectContextKey } from "../project/context/project-state-keys.js";
import { useProjectOutput } from "../project/settings/project-output.js";



















// Retry / reuse of a Shoot job, published by the ONE mounted Shoot workbench
// (the $shootOwner lease). The Media screen uses it only for jobs that
// workbench really holds a replayable request for; null when Shoot is not mounted.
let shootRetryApi = null
// Approved media folders ("Your folders" in Media), published by the same ONE
// workbench: handlers here, the data in $shootMediaFolders. null = no workbench.
let shootMediaApi = null
let shootWorkState = {
  submitting: false,
  sending: false,
  outgoing: null,
  pending: [],
  jobs: [],
  heldQueue: [],
  savePending: false,
  saveIssue: false
}

function useShootWorkbench({ project: activeProject = null, contextKey = projectContextKey(activeProject), contextEpoch = null, tabRequest = null, suite = null } = {}) {
  // Weg A1: the classic pane (no suite) is always visible.
  const surfaceVisible = !suite || suite.visible !== false
  const {
    saved, migrated, contextEpochRef, musicBridgeWindowId,
    musicDirtyTransitionRef, latestTimingSaveRef, musicDirtyTransitionTokenRef, musicDirtyDecision,
    setMusicDirtyDecision, requestMusicDirtyDecision, resolveMusicDirtyDecision, musicDirtyDecisionDialog
  } = useShootDirtyDecision({
    get activeProject() { return activeProject }, get contextEpoch() { return contextEpoch }, get musicTimingDraftRef() { return musicTimingDraftRef }, get commitMusicTrackSelection() { return commitMusicTrackSelection }
  });
  // Shoot state and project.json metadata are separate CAS domains on the
  // backend: write_shoot_state checks the shoot revision, write_metadata checks
  // the manifest revision, and the two diverge as soon as either is written
  // independently. Track them in separate refs so a state save never poisons a
  // metadata CAS (or vice versa).
  const {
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
  } = useShootState({
    get activeProject() { return activeProject }, get saved() { return saved }, get migrated() { return migrated }, get tabRequest() { return tabRequest }
  });

  // Lane p5b-vid (VID-056, charter Video decision 4 / Project 2): a project needs no output folder of its own. The backend
  // (managed_media_1._v4_destination) refuses a project submit without save_to and never creates a folder, so a blank
  // folder in a project silently means the project's first approved folder (its own folder); nothing is written as prose.
  // Lane p5c-frm (Project charter decision 2): in a project the backend writes into the project's output folder (no save_to);
  // the old Video field is gone, so a project never sends a folder of its own.
  // Without a project the saved folder stays as it was (Loose-work output is the Loose-work item's, OPEN QUESTION in p5c-frm).
  const projectFolder = activeProject ? '' : outputFolder.trim()
  // Lane p13-prj item 2a (PRJ-001, VID-061; Resolve Working Folders): Video has no output folder of its own in a project;
  // it reads the project's one folder (Project settings) to show it. Every consumer of wb.outputFolder (Finish…, the
  // classic pane) reads projectFolder, so a stale saved Video folder is never sent in a project.
  const projectOutput = useProjectOutput(activeProject)
  const {
    durationCap, durationRaw, durationSeconds, durationOk,
    autoLength, maxFrame, outputPath, reframed,
    setReframed, reframeJobs, reframePending, blocker,
    invalidKeyframeIds, activeJobs, heldByRun, doneJobs
  } = useShootValidation({
    get mode() { return mode }, get durationText() { return durationText }, get outputFolder() { return projectFolder }, get filename() { return filename },
    get aspectRatio() { return aspectRatio }, get keyframes() { return keyframes }, get image() { return image }, get prompt() { return prompt },
    get video() { return video }, get jobs() { return jobs }, get shootWorkState() { return shootWorkState }, set shootWorkState(value) { shootWorkState = value },
    get submitting() { return submitting }, get sending() { return sending }, get outgoing() { return outgoing }, get pending() { return pending },
    get heldQueue() { return heldQueue }, get contextSavePending() { return contextSavePending }, get projectSaveIssue() { return projectSaveIssue }, get tab() { return tab },
    get setDurationText() { return setDurationText }, get now() { return now }, get jobsRef() { return jobsRef }, get setNow() { return setNow }
  });

  const {
    rememberProjectSaveIssue, reloadProjectState, retryProjectSave, recipeKey
  } = useShootPersistence({
    paidSelectionOpenRef,
    get catalog() { return catalog },
    get activeProject() { return activeProject }, get aspectRatio() { return aspectRatio }, get audio() { return audio }, get durationText() { return durationText },
    get filename() { return filename }, get grounding() { return grounding }, get image() { return image }, get jobs() { return jobs },
    get keyframes() { return keyframes }, get lastSubmitAt() { return lastSubmitAt }, get mode() { return mode }, get outputFolder() { return outputFolder },
    get outgoing() { return outgoing }, get parent() { return parent }, get approvedRoots() { return approvedRoots }, get mediaView() { return mediaView },
    get mediaType() { return mediaType }, get mediaContinuationFilter() { return mediaContinuationFilter }, get mediaAudit() { return mediaAudit }, get musicSelection() { return musicSelection },
    get musicTrack() { return musicTrack }, get pending() { return pending }, get prompt() { return prompt }, get seed() { return seed },
    get sequence() { return sequence }, get version() { return version }, get video() { return video }, get selectedProviderId() { return selectedProviderId },
    get selectedTargetId() { return selectedTargetId }, get heldQueue() { return heldQueue }, get drafts() { return drafts }, get catalogDrafts() { return catalogDrafts }, get setCatalogDrafts() { return setCatalogDrafts }, get h3Prompt() { return h3Prompt },
    get h3Duration() { return h3Duration }, get h3Seed() { return h3Seed }, get h3Aspect() { return h3Aspect }, get h3Megapixels() { return h3Megapixels },
    get h3Steps() { return h3Steps }, get h3Sampler() { return h3Sampler }, get h3Scheduler() { return h3Scheduler },
    get projectSaveIssueRef() { return projectSaveIssueRef }, get setProjectSaveIssue() { return setProjectSaveIssue }, get setContextSavePending() { return setContextSavePending }, get contextEpochRef() { return contextEpochRef },
    get projectSaveRequestRef() { return projectSaveRequestRef }, get projectRevisionRef() { return projectRevisionRef }, get surfaceVisible() { return surfaceVisible },
    // Lane w11-video item 5: Reload puts the fields it took from the backend into the form.
    get setMode() { return setMode }, get setAspectRatio() { return setAspectRatio }, get setDurationText() { return setDurationText }, get setAudio() { return setAudio }, get setGrounding() { return setGrounding }, get setOutputFolder() { return setOutputFolder }, get setFilename() { return setFilename }, get setPrompt() { return setPrompt }, get setSeed() { return setSeed }, get setVersion() { return setVersion }, get setImage() { return setImage }, get setVideo() { return setVideo }, get setParent() { return setParent }, get setKeyframes() { return setKeyframes }, get setMusicTrack() { return setMusicTrack }, get setMusicSelection() { return setMusicSelection }, get setSelectedProviderId() { return setSelectedProviderId }, get setSelectedTargetId() { return setSelectedTargetId }, get setDrafts() { return setDrafts }, get setH3Prompt() { return setH3Prompt }, get setH3Duration() { return setH3Duration }, get setH3Seed() { return setH3Seed }, get setH3Aspect() { return setH3Aspect }, get setH3Megapixels() { return setH3Megapixels }, get setH3Steps() { return setH3Steps }, get setH3Sampler() { return setH3Sampler }, get setH3Scheduler() { return setH3Scheduler }, get setApprovedRoots() { return setApprovedRoots }
  });

  // Catalog state: fetched after mount with an abort/sequence guard so an
  // older response cannot overwrite a newer selected target or health request.
  const {
    catalogLoading, setCatalogLoading, fetchCatalog, healthSeqRef,
    targetUnavailable, selectedTarget, targetUsesSamplingState, targetIsCatalog,
    catalogRef, catalogKey, catalogPrompt,
    catalogMedia, updateCatalogDraft, setCatalogPrompt, catalogValue,
    setCatalogValue, setCatalogMedia, catalogArgs, catalogBlock,
    keyframesControl, catalogMaxFrame, shotLastFrame, catalogInvalidKeyframeIds, takeLength, setTakeLength,
    catalogSound, setCatalogSound, soundCheck, h3x, setH3x, continueOut, setContinueOut,
    outputBlock, submitIntervalMs, directedBlocker, generateDisabled,
    currentDraftKey, stashDraft, applyDraft, selectTarget,
    selectWorkMode
  } = useShootCatalog({
    paidSelectionOpenRef,
    get catalogDrafts() { return catalogDrafts }, get setCatalogDrafts() { return setCatalogDrafts },
    get surfaceVisible() { return surfaceVisible },
    get selectedProviderId() { return selectedProviderId }, get selectedTargetId() { return selectedTargetId }, get catalog() { return catalog }, get h3Duration() { return h3Duration },
    get h3Seed() { return h3Seed }, get h3Aspect() { return h3Aspect }, get h3Megapixels() { return h3Megapixels }, get h3Prompt() { return h3Prompt },
    get h3Steps() { return h3Steps }, get h3Sampler() { return h3Sampler }, get h3Scheduler() { return h3Scheduler }, get setH3Steps() { return setH3Steps }, get setH3Sampler() { return setH3Sampler }, get setH3Scheduler() { return setH3Scheduler },
    get activeProject() { return activeProject }, get outputFolder() { return projectFolder }, get filename() { return filename }, get blocker() { return blocker },
    get generationHealth() { return generationHealth }, get preparingSource() { return preparingSource }, get preparingContinuation() { return preparingContinuation }, get preparingSelection() { return preparingSelection },
    get pending() { return pending }, get audio() { return audio }, get aspectRatio() { return aspectRatio }, get durationText() { return durationText },
    get grounding() { return grounding }, get image() { return image }, get keyframes() { return keyframes }, get mode() { return mode },
    get parent() { return parent }, get prompt() { return prompt }, get continuationRange() { return continuationRange }, get seed() { return seed },
    get version() { return version }, get video() { return video }, get drafts() { return drafts }, get note() { return note },
    get recipeKey() { return recipeKey }, get catalogSeqRef() { return catalogSeqRef }, get setCatalog() { return setCatalog }, get generationGateRef() { return generationGateRef },
    get setGenerationHealth() { return setGenerationHealth }, get setH3Prompt() { return setH3Prompt }, get setH3Duration() { return setH3Duration }, get setH3Seed() { return setH3Seed },
    get setH3Aspect() { return setH3Aspect }, get setH3Megapixels() { return setH3Megapixels }, get setDrafts() { return setDrafts }, get setMode() { return setMode },
    get setPrompt() { return setPrompt }, get setImage() { return setImage }, get setContinuationVideo() { return setContinuationVideo }, get setParent() { return setParent },
    get setContinuationRange() { return setContinuationRange }, get setKeyframes() { return setKeyframes }, get setAspectRatio() { return setAspectRatio }, get setDurationText() { return setDurationText },
    get setAudio() { return setAudio }, get setGrounding() { return setGrounding }, get setVersion() { return setVersion }, get setSeed() { return setSeed },
    get setSelectedProviderId() { return setSelectedProviderId }, get setSelectedTargetId() { return setSelectedTargetId }, get setStatus() { return setStatus },
    get approvedRoots() { return approvedRoots }
  });

  const {
    applyPayload, pollJob, cancelJob, browseFolder
  } = useShootJobs({
    get surfaceVisible() { return surfaceVisible },
    get approvedRoots() { return approvedRoots }, get note() { return note }, get jobsRef() { return jobsRef }, get setJobs() { return setJobs },
    get inFlight() { return inFlight }, get cancellingRef() { return cancellingRef }, get setPollingIds() { return setPollingIds }, get lastPolled() { return lastPolled },
    get setCancellingIds() { return setCancellingIds }, get catalogRef() { return catalogRef }, get pollRef() { return pollRef }, get outputFolder() { return outputFolder },
    get setOutputFolder() { return setOutputFolder },
    get activeProject() { return activeProject }, get commitApprovedRoots() { return commitApprovedRoots }, get recordMediaAudit() { return recordMediaAudit }
  });

  /** Everything the service needs for one generation, frozen at the moment the
   *  user pressed Generate — so editing the form afterwards can't rewrite a
   *  submission that is already waiting its turn, and a re-run replays exactly
   *  what was sent. */
  const {
    buildEntry, recordOutcome, send
  } = useShootSubmission({
    get activeProject() { return activeProject }, get approvedRoots() { return approvedRoots }, get aspectRatio() { return aspectRatio }, get audio() { return audio },
    get catalog() { return catalog }, get continuationRange() { return continuationRange }, get contextKey() { return contextKey }, get durationSeconds() { return durationSeconds },
    get filename() { return filename }, get grounding() { return grounding }, get h3Aspect() { return h3Aspect }, get h3Duration() { return h3Duration },
    get h3Megapixels() { return h3Megapixels }, get h3Prompt() { return h3Prompt }, get h3Seed() { return h3Seed }, get image() { return image },
    get h3Steps() { return h3Steps }, get h3Sampler() { return h3Sampler }, get h3Scheduler() { return h3Scheduler },
    get keyframes() { return keyframes }, get maxFrame() { return maxFrame }, get mode() { return mode }, get outputFolder() { return projectFolder },
    get outputPath() { return outputPath }, get parent() { return parent }, get prompt() { return prompt }, get reframed() { return reframed },
    get seed() { return seed }, get selectedProviderId() { return selectedProviderId }, get selectedTarget() { return selectedTarget }, get selectedTargetId() { return selectedTargetId },
    get sequence() { return sequence }, get targetUsesSamplingState() { return targetUsesSamplingState }, get targetIsCatalog() { return targetIsCatalog }, get catalogArgs() { return catalogArgs },
    get version() { return version }, get video() { return video }, get applyPayload() { return applyPayload }, get note() { return note },
    get heldByRun() { return heldByRun }, get heldQueue() { return heldQueue }, get lastSubmitAt() { return lastSubmitAt }, get migrationHold() { return migrationHold },
    get now() { return now }, get pending() { return pending }, get submitIntervalMs() { return submitIntervalMs }, get submitting() { return submitting },
    get contextEpochRef() { return contextEpochRef }, get setJobs() { return setJobs }, get setSubmitting() { return setSubmitting }, get jobsRef() { return jobsRef },
    get lastPolled() { return lastPolled }, get setPending() { return setPending }, get catalogRef() { return catalogRef }, get healthRetryUntilRef() { return healthRetryUntilRef },
    get setLastSubmitAt() { return setLastSubmitAt }, get sending() { return sending }, get setOutgoing() { return setOutgoing }
  });

  const {
    prepareContinuationEntry, playContinuationSelection, enqueue, retryJob,
    runSubmit, prepareContinuation, prepareSelectedContinuation, editInCreate, newSeedJob
  } = useShootContinuation({
    get approvedRoots() { return approvedRoots }, get note() { return note }, get parent() { return parent }, get video() { return video },
    get activeProject() { return activeProject }, get pending() { return pending }, get contextKey() { return contextKey }, get buildEntry() { return buildEntry },
    get generateDisabled() { return generateDisabled }, get continuationPreflight() { return continuationPreflight }, get preparingContinuation() { return preparingContinuation }, get preparingSelection() { return preparingSelection },
    get jobsRef() { return jobsRef }, get generationGateRef() { return generationGateRef }, get continuationEditEpochRef() { return continuationEditEpochRef }, get continuationPrepareGuardRef() { return continuationPrepareGuardRef },
    get setPreparingPlayback() { return setPreparingPlayback }, get continuationSourceRef() { return continuationSourceRef }, get setPreviewAsset() { return setPreviewAsset }, get setPending() { return setPending },
    get setSequence() { return setSequence }, get setPreparingSource() { return setPreparingSource }, get setContinuationPreflight() { return setContinuationPreflight }, get contextEpochRef() { return contextEpochRef },
    get setPreparingContinuation() { return setPreparingContinuation }, get setContinuationVideo() { return setContinuationVideo }, get setContinuationRange() { return setContinuationRange }, get setParent() { return setParent },
    get setPreparingSelection() { return setPreparingSelection }, get catalogRef() { return catalogRef }, get setMode() { return setMode }, get setPrompt() { return setPrompt },
    get setAspectRatio() { return setAspectRatio }, get setDurationText() { return setDurationText }, get setAudio() { return setAudio }, get setGrounding() { return setGrounding },
    get setSeed() { return setSeed }, get setVersion() { return setVersion }, get setImage() { return setImage }, get setKeyframes() { return setKeyframes },
    get setOutputFolder() { return setOutputFolder }, get setFilename() { return setFilename }, get setStatus() { return setStatus }, get setTab() { return setTab },
    get setSelectedProviderId() { return setSelectedProviderId }, get setSelectedTargetId() { return setSelectedTargetId }, get setH3Prompt() { return setH3Prompt }, get setH3Duration() { return setH3Duration },
    get setH3Seed() { return setH3Seed }, get setH3Aspect() { return setH3Aspect }, get setH3Megapixels() { return setH3Megapixels }, get setCatalogDrafts() { return setCatalogDrafts },
    get setH3Steps() { return setH3Steps }, get setH3Sampler() { return setH3Sampler }, get setH3Scheduler() { return setH3Scheduler }
  });

  const {
    recordMediaAudit, commitApprovedRoots, addMediaRoots, placeCatalogMedia,
    moveCatalogMedia, pickCatalogMedia, removeMediaRoot, visibleMediaAssets,
    mediaFolderAddedAt, removedMediaFolders, refreshMedia, cancelMediaList,
    commitMusicTrackSelection, chooseMusicTrack
  } = useShootMediaSlots({
    get activeProject() { return activeProject }, get note() { return note }, get approvedRoots() { return approvedRoots }, get catalogKey() { return catalogKey },
    get catalogMedia() { return catalogMedia }, get selectedTarget() { return selectedTarget }, get targetUsesSamplingState() { return targetUsesSamplingState }, get updateCatalogDraft() { return updateCatalogDraft },
    get mediaAssets() { return mediaAssets }, get mediaContinuationFilter() { return mediaContinuationFilter }, get mediaType() { return mediaType }, get mediaAudit() { return mediaAudit },
    get requestMusicDirtyDecision() { return requestMusicDirtyDecision }, get setMediaAudit() { return setMediaAudit }, get setApprovedRoots() { return setApprovedRoots }, get projectMetadataRevisionRef() { return projectMetadataRevisionRef },
    get setMediaMusicRoots() { return setMediaMusicRoots }, get setMediaAssets() { return setMediaAssets }, get setMediaListedRoots() { return setMediaListedRoots }, get mediaListSeqRef() { return mediaListSeqRef },
    get setMediaLoading() { return setMediaLoading }, get setMediaLoadingSince() { return setMediaLoadingSince }, get setMediaError() { return setMediaError }, get setMediaSummary() { return setMediaSummary },
    get setMusicFolderNote() { return setMusicFolderNote }, get setMusicTrack() { return setMusicTrack }, get musicMapRequestRef() { return musicMapRequestRef }, get setMusicAnalysis() { return setMusicAnalysis },
    get setMusicPeaks() { return setMusicPeaks }, get setMusicMapIdentity() { return setMusicMapIdentity }, get setMusicMap() { return setMusicMap }, get setMusicMapPreview() { return setMusicMapPreview },
    get setMusicPreviewPending() { return setMusicPreviewPending }, get setMusicEvidence() { return setMusicEvidence }, get setMusicMapDiagnostic() { return setMusicMapDiagnostic }, get musicPreviewFingerprintRef() { return musicPreviewFingerprintRef },
    get musicTimingDraftRef() { return musicTimingDraftRef }, get setMusicTimingDraft() { return setMusicTimingDraft }, get setMusicSelection() { return setMusicSelection }, get setTab() { return setTab },
    get musicSaveInFlightRef() { return musicSaveInFlightRef }
  });

  const {
    loadNeutralMusicMap, handleMusicAnalysis, handleMusicPeaks, handleMusicSelection
  } = useShootMusicMap({
    get activeProject() { return activeProject }, get musicTrack() { return musicTrack }, get mode() { return mode }, get musicAnalysis() { return musicAnalysis },
    get musicMapRequestRef() { return musicMapRequestRef }, get contextEpochRef() { return contextEpochRef }, get musicTimingReadInFlightRef() { return musicTimingReadInFlightRef }, get setMusicMapDiagnostic() { return setMusicMapDiagnostic },
    get setMusicMapReason() { return setMusicMapReason }, get setMusicMapIdentity() { return setMusicMapIdentity }, get setMusicMap() { return setMusicMap }, get musicTimingDraftRef() { return musicTimingDraftRef },
    get setMusicTimingDraft() { return setMusicTimingDraft }, get musicPreviewFingerprintRef() { return musicPreviewFingerprintRef }, get setMusicMapPreview() { return setMusicMapPreview }, get setMusicPreviewPending() { return setMusicPreviewPending },
    get musicPreviewDebounceRef() { return musicPreviewDebounceRef }, get musicPreviewSchedulerRef() { return musicPreviewSchedulerRef }, get setMusicEvidence() { return setMusicEvidence }, get setMusicAnalysis() { return setMusicAnalysis },
    get setMusicPeaks() { return setMusicPeaks }, get setMusicSelection() { return setMusicSelection }, get setDurationText() { return setDurationText }, get setKeyframes() { return setKeyframes },
    get keyframesControl() { return keyframesControl }, get catalogMaxFrame() { return catalogMaxFrame }, get maxFrame() { return maxFrame }
  });

  const {
    musicPreviewSchedulerRef, musicPreviewDebounceRef, musicTimingDraftRef, musicPlayheadRef,
    dispatchTimingPreview, scheduleTimingPreviewStep, applyTimingDraftEdit, flushTimingPreviewNow
  } = useShootMusicPreview({
    get contextEpochRef() { return contextEpochRef }, get setMusicPreviewPending() { return setMusicPreviewPending }, get musicPreviewFingerprintRef() { return musicPreviewFingerprintRef }, get setMusicMapPreview() { return setMusicMapPreview },
    get musicSaveInFlightRef() { return musicSaveInFlightRef }, get musicSaveBusy() { return musicSaveBusy }, get setMusicTimingDraft() { return setMusicTimingDraft }
  });

  const {
    musicSaveTokenRef, musicSaveInFlightRef, musicPreviewFingerprintRef, musicTimingReadInFlightRef,
    musicTimingRecoveryTokenRef, musicSaveBusy, setMusicSaveBusy, musicSaveConflict,
    setMusicSaveConflict, musicMapRefreshPending, setMusicMapRefreshPending, musicTimingRecoveryBusy,
    setMusicTimingRecoveryBusy, timingSaveOwnership, buildTimingSaveRequest, handleTimingSaveSuccess,
    handleTimingSaveFailure, applyTimingConflictLatest, clearTimingPreviewState, discardTimingChanges,
    recoverTimingConflictLatest, reloadTimingConflictLatest, reviewTimingConflictLatest, buildTimingPostSaveResolveRequest,
    handleTimingMapRefreshFailure, retryTimingMapRefresh, requestTimingSave, saveTimingChanges,
    inspectorSequence, insertMusicTimestamp, addMusicKeyframe
  } = useShootMusicSave({
    get musicTimingDraft() { return musicTimingDraft }, get musicMapPreview() { return musicMapPreview }, get activeProject() { return activeProject }, get scheduleTimingPreviewStep() { return scheduleTimingPreviewStep },
    get latestTimingSaveRef() { return latestTimingSaveRef }, get musicMap() { return musicMap }, get prompt() { return prompt }, get musicSelection() { return musicSelection },
    get note() { return note }, get musicTimingDraftRef() { return musicTimingDraftRef }, get musicPreviewSchedulerRef() { return musicPreviewSchedulerRef }, get setMusicTimingDraft() { return setMusicTimingDraft },
    get musicPreviewDebounceRef() { return musicPreviewDebounceRef }, get setMusicMapPreview() { return setMusicMapPreview }, get setMusicPreviewPending() { return setMusicPreviewPending }, get contextEpochRef() { return contextEpochRef },
    get setMusicMap() { return setMusicMap }, get setMusicMapDiagnostic() { return setMusicMapDiagnostic }, get promptRef() { return promptRef }, get setPrompt() { return setPrompt },
    get setMode() { return setMode }, get setKeyframes() { return setKeyframes }, get setTab() { return setTab }, get setDurationText() { return setDurationText }
  });

  // Folders are never read on their own (a big folder froze the app): the
  // Media tab reads them only when the artist presses "Show files".

  const {
    useMediaImage, shootTakesReferences, useMediaKeyframe, useMediaContinuation,
    revealMedia, restoreFromDrop, restoreFromFile, resumeHeld,
    discardHeld, backfillRecipes, onFormKeyDown, healthLabel,
    oldestActive, runningText, nextSlotMs, queuedText,
    liveText, blocked, footerText, footerTone
  } = useShootActions({
    get note() { return note }, get targetUsesSamplingState() { return targetUsesSamplingState }, get targetIsCatalog() { return targetIsCatalog }, get selectedTarget() { return selectedTarget },
    get prompt() { return prompt }, get selectWorkMode() { return selectWorkMode }, get placeCatalogMedia() { return placeCatalogMedia }, get approvedRoots() { return approvedRoots },
    get editInCreate() { return editInCreate }, get activeProject() { return activeProject }, get heldQueue() { return heldQueue }, get backfilling() { return backfilling },
    get generationHealth() { return generationHealth }, get selectedProviderId() { return selectedProviderId }, get selectedTargetId() { return selectedTargetId }, get activeJobs() { return activeJobs },
    get now() { return now }, get submitIntervalMs() { return submitIntervalMs }, get lastSubmitAt() { return lastSubmitAt }, get pending() { return pending },
    get heldByRun() { return heldByRun }, get directedBlocker() { return directedBlocker }, get catalogBlock() { return catalogBlock }, get outputBlock() { return outputBlock },
    get submitting() { return submitting }, get preparingSource() { return preparingSource }, get status() { return status }, get shootRetryApi() { return shootRetryApi },
    set shootRetryApi(value) { shootRetryApi = value }, get retryJob() { return retryJob }, get shootMediaApi() { return shootMediaApi }, set shootMediaApi(value) { shootMediaApi = value },
    get addMediaRoots() { return addMediaRoots }, get removeMediaRoot() { return removeMediaRoot }, get refreshMedia() { return refreshMedia }, get cancelMediaList() { return cancelMediaList },
    get mediaFolderAddedAt() { return mediaFolderAddedAt }, get removedMediaFolders() { return removedMediaFolders }, get mediaMusicRoots() { return mediaMusicRoots }, get mediaAssets() { return mediaAssets },
    get mediaListedRoots() { return mediaListedRoots }, get mediaLoading() { return mediaLoading }, get mediaLoadingSince() { return mediaLoadingSince }, get mediaError() { return mediaError },
    get mediaSummary() { return mediaSummary }, get setMode() { return setMode }, get setImage() { return setImage }, get setTab() { return setTab },
    get setPrompt() { return setPrompt }, get setKeyframes() { return setKeyframes }, get setContinuationVideo() { return setContinuationVideo }, get setContinuationRange() { return setContinuationRange },
    get setParent() { return setParent }, get setContinuationPreflight() { return setContinuationPreflight }, get jobsRef() { return jobsRef }, get setRecipeDropOver() { return setRecipeDropOver },
    get setHeldQueue() { return setHeldQueue }, get setMigrationHold() { return setMigrationHold }, get setPending() { return setPending }, get setBackfilling() { return setBackfilling },
    get setJobs() { return setJobs }, get tab() { return tab }, get runSubmit() { return runSubmit },
    // lane fs-ctrl: "Use as camera" writes the camera part of the catalog prompt.
    get catalogPrompt() { return catalogPrompt }, get setCatalogPrompt() { return setCatalogPrompt },
    // VID-214 Use as blockout: select References, then fill its clip, length, size and keyframe.
    get selectTarget() { return selectTarget }, get setCatalogMedia() { return setCatalogMedia }, get setCatalogValue() { return setCatalogValue },
    get catalogMedia() { return catalogMedia }, get setTakeLength() { return setTakeLength }
  });

  return {
    activeJobs, activeProject, addMediaRoots, addMusicKeyframe, advanced, applyDraft, applyPayload,
    applyTimingConflictLatest, applyTimingDraftEdit, approvedRoots, aspectRatio, audio, autoLength,
    backfillRecipes, backfilling, blocked, blocker, browseFolder, buildEntry,
    buildTimingPostSaveResolveRequest, buildTimingSaveRequest, cancelJob, cancellingIds, cancellingRef,
    catalog, catalogLoading, catalogSeqRef, chooseMusicTrack, clearTimingPreviewState, commitApprovedRoots,
    commitMusicTrackSelection, contextEpoch, contextEpochRef, contextKey, contextSavePending,
    continuationEditEpochRef, continuationPreflight, continuationPrepareGuardRef, continuationRange,
    continuationSourceRef, currentDraftKey, discardTimingChanges, dispatchTimingPreview, doneJobs, drafts,
    durationCap, durationOk, durationRaw, durationSeconds, durationText, editInCreate, enqueue, fetchCatalog,
    filename, flushTimingPreviewNow, directedBlocker, footerText, footerTone, generateDisabled,
    generationGateRef, generationHealth, grounding, h3Aspect, h3Duration, h3Megapixels, h3Prompt, h3Seed,
    h3Steps, h3Sampler, h3Scheduler, setH3Steps, setH3Sampler, setH3Scheduler,
    handleMusicAnalysis, handleMusicPeaks, handleMusicSelection, handleTimingMapRefreshFailure,
    handleTimingSaveFailure, handleTimingSaveSuccess, healthLabel, healthRetryUntilRef, healthSeqRef,
    heldByRun, heldQueue, image, inFlight, initialMode, initialProviderId, insertMusicTimestamp,
    inspectorSequence, invalidKeyframeIds, jobs, jobsRef, keyframes, lastPolled, lastSubmitAt, liveText,
    loadNeutralMusicMap, maxFrame, mediaAssets, mediaAudit, mediaContinuationFilter, mediaError,
    mediaFolderAddedAt, mediaLoading, mediaType, mediaView, migrated, migrationHold, mode, musicAnalysis,
    musicBridgeWindowId, musicDirtyDecision, musicDirtyDecisionDialog, musicDirtyTransitionRef,
    musicDirtyTransitionTokenRef, musicEvidence, musicMap, musicMapDiagnostic, musicMapIdentity, musicMapReason,
    musicMapPreview, musicMapRefreshPending, musicMapRequestRef, musicPeaks, musicPlayheadRef,
    musicPreviewDebounceRef, musicPreviewFingerprintRef, musicPreviewPending, musicPreviewRequestRef,
    musicPreviewSchedulerRef, musicSaveBusy, musicSaveConflict, musicSaveInFlightRef, musicSaveTokenRef,
    musicSelection, musicTimingDraft, musicTimingDraftRef, musicTimingReadInFlightRef,
    musicTimingRecoveryBusy, musicTimingRecoveryTokenRef, musicTrack, musicFolderNote, setMusicFolderNote, nextSlotMs, note, now, oldestActive,
    onFormKeyDown, outgoing, outputBlock, outputFolder: activeProject ? '' : outputFolder, projectOutput, outputPath, parent, pending, playContinuationSelection, pollJob,
    pollRef, pollingIds, prepareContinuation, prepareContinuationEntry, prepareSelectedContinuation,
    preparingContinuation, preparingPlayback, preparingSelection, preparingSource, previewAsset,
    projectMetadataRevisionRef, projectRevisionRef, projectSaveIssue, projectSaveIssueRef,
    projectSaveRequestRef, prompt, promptRef, queuedText, recipeDropOver, recipeKey, recordMediaAudit,
    recordOutcome, recoverTimingConflictLatest, reframeJobs, reframePending, reframed, refreshMedia,
    reloadProjectState, reloadTimingConflictLatest, rememberProjectSaveIssue, removeMediaRoot,
    removedMediaFolders, requestMusicDirtyDecision, requestTimingSave, resolveMusicDirtyDecision,
    discardHeld, restoreFromDrop, restoreFromFile, resumeHeld, retryJob, retryProjectSave, retryTimingMapRefresh, revealMedia, reviewTimingConflictLatest,
    runSubmit, runningText, saveTimingChanges, saved, scheduleTimingPreviewStep, seed, selectWorkMode,
    selectTarget, selectedProviderId, selectedTarget, selectedTargetId, send, sending, sequence, setAdvanced,
    setApprovedRoots, setAspectRatio, setAudio, setBackfilling, setCancellingIds, setCatalog,
    setCatalogLoading, setContextSavePending, setContinuationPreflight, setContinuationRange,
    setContinuationRangeState, setContinuationVideo, setDrafts, setDurationText, setFilename,
    setGenerationHealth, setGrounding, setH3Aspect, setH3Duration, setH3Megapixels, setH3Prompt, setH3Seed,
    setHeldQueue, setImage, setJobs, setKeyframes, setLastSubmitAt, setMediaAssets, setMediaAudit,
    setMediaContinuationFilter, setMediaError, setMediaLoading, setMediaType, setMediaView, setMigrationHold,
    setMode, setMusicAnalysis, setMusicDirtyDecision, setMusicEvidence, setMusicMap, setMusicMapDiagnostic,
    setMusicMapIdentity, setMusicMapPreview, setMusicMapRefreshPending, setMusicPeaks,
    setMusicPreviewPending, setMusicSaveBusy, setMusicSaveConflict, setMusicSelection, setMusicTimingDraft,
    setMusicTimingRecoveryBusy, setMusicTrack, setNow, setOutgoing, setOutputFolder, setParent, setPending,
    setPollingIds, setPreparingContinuation, setPreparingPlayback, setPreparingSelection, setPreparingSource,
    setPreviewAsset, setProjectSaveIssue, setPrompt, setRecipeDropOver, setReframed, setSeed,
    setSelectedProviderId, setSelectedTargetId, setSequence, setStatus, setSubmitting, setTab, setVersion,
    setVideo, stashDraft, status, submitIntervalMs, submitting, tab, tabRequest, tabRequestN, targetUsesSamplingState,
    targetUnavailable, timingSaveOwnership, useMediaContinuation, useMediaImage, useMediaKeyframe, version,
    video, visibleMediaAssets,
    // Catalog-driven targets (H3, GMI Cloud …): one renderer for all of them.
    targetIsCatalog, catalogPrompt, setCatalogPrompt, catalogValue, setCatalogValue, catalogMedia, setCatalogMedia,
    placeCatalogMedia, moveCatalogMedia, pickCatalogMedia, catalogBlock, catalogArgs, shootTakesReferences,
    keyframesControl, catalogMaxFrame, shotLastFrame, catalogInvalidKeyframeIds, newSeedJob, takeLength, setTakeLength,
    catalogSound, setCatalogSound, soundCheck, h3x, setH3x, continueOut, setContinueOut
  }
}

export { shootMediaApi, shootRetryApi, shootWorkState, useShootWorkbench };
