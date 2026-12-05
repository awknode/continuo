import { renderClassicCreate } from "./parts/render-classic-create.js";
import { renderClassicJobs } from "./parts/render-classic-jobs.js";
// Migrated declarations: original text and comments preserved.
import { targetForMode } from "../../catalog/descriptors.js";
import { providerLabelFromCatalog, targetSelectorLabel } from "../../catalog/targets/derive-provider-target.js";
import { MEDIA_FILE_PAGE } from "../../media/files/media-file-of.js";
import { MusicTimeline } from "../../music/timeline/music-timeline.js";
import { MusicGhost, MusicTimingInspector } from "../../music/timing-ui/music-timing-inspector.js";
import { tempoTrust } from "../../music/timing/tempo-trust.js";
import { musicEvidenceDuration } from "../../music/transport/format-music-time.js";
import { requestShootContextChange } from "../../project/session/project-session.js";
import { contextSwitchBlocked } from "../../project/context/project-state-keys.js";
import { generationHealthTone, setGenerationTargetIdentity } from "../../shared/api/health/generation-health-request.js";

import { Field, GroupLabel } from "../../shared/ui/primitives/slider.js";

import { CONTINUATION_MAX_SECONDS, DURATION_MAX, MEDIA_CONTINUATION_OPTIONS, MEDIA_TYPE_OPTIONS, MEDIA_VIEW_OPTIONS } from "../../shared/util/constants.js";
import { basename } from "../../shared/util/paths/is-url.js";
import { MediaAssetCard, MediaPreview } from "../cards/pending-row.js";
import { formatMediaAuditTime } from "../continuation-prepare/format-media-audit-time.js";



import { shootWorkState } from "../workbench.js";
import { Button, EmptyState, Input, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusDot, Tip, cn, icons } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// Classic Shoot pane render (Create / Music / Media / Jobs tabs).
function ShootWorkspaceView({ wb }) {
  const {
    activeJobs, activeProject, addMediaRoots, addMusicKeyframe, advanced, applyTimingDraftEdit,
    approvedRoots, aspectRatio, audio, backfillRecipes, backfilling, browseFolder, cancelJob, cancellingIds,
    catalog, chooseMusicTrack, contextEpochRef, contextKey, continuationPreflight, discardTimingChanges,
    doneJobs, durationCap, durationRaw, durationSeconds, editInCreate, filename, footerText, footerTone,
    generateDisabled, generationGateRef, generationHealth, grounding, h3Aspect, h3Duration, h3Megapixels,
    h3Prompt, h3Seed, handleMusicAnalysis, handleMusicPeaks, handleMusicSelection, healthLabel, heldByRun,
    heldQueue, discardHeld, resumeHeld, image, insertMusicTimestamp, inspectorSequence, invalidKeyframeIds, jobs, keyframes, maxFrame,
    mediaAssets, mediaContinuationFilter, mediaError, mediaFolderAddedAt, mediaLoading, mediaType, mediaView,
    mode, musicAnalysis, musicBridgeWindowId, musicDirtyDecisionDialog, musicEvidence, musicMap,
    musicMapDiagnostic, musicMapIdentity, musicMapPreview, musicMapRefreshPending, musicPeaks,
    musicPlayheadRef, musicPreviewPending, musicSaveBusy, musicSaveConflict, musicSelection,
    musicTimingDraft, musicTimingRecoveryBusy, musicTrack, nextSlotMs, note, now, onFormKeyDown, outgoing,
    outputFolder, outputPath, pending, playContinuationSelection, pollJob, pollingIds, prepareContinuation,
    prepareSelectedContinuation, preparingContinuation, preparingPlayback, preparingSelection,
    preparingSource, previewAsset, projectSaveIssue, prompt, promptRef, recipeDropOver, reloadProjectState,
    reloadTimingConflictLatest, refreshMedia, removeMediaRoot, removedMediaFolders, restoreFromDrop, retryProjectSave,
    retryTimingMapRefresh, revealMedia, reviewTimingConflictLatest, runSubmit, saveTimingChanges, saved,
    seed, selectWorkMode, selectTarget, selectedProviderId, selectedTarget, selectedTargetId, setAdvanced,
    setAspectRatio, setAudio, setContinuationPreflight, setContinuationRange, setContinuationVideo,
    setDurationText, setFilename, setGrounding, setH3Aspect, setH3Duration, setH3Megapixels, setH3Prompt,
    setH3Seed, setHeldQueue, setImage, setJobs, setKeyframes, setMediaContinuationFilter, setMediaType,
    setMediaView, setMigrationHold, setOutputFolder, setParent, setPending, setPreviewAsset, setPrompt,
    setRecipeDropOver, setSeed, setSelectedProviderId, setSelectedTargetId, setTab, setVersion, status,
    submitting, tab, targetUsesSamplingState, targetIsCatalog, catalogPrompt, setCatalogPrompt, catalogValue, targetUnavailable, timingSaveOwnership, useMediaContinuation, useMediaImage,
    useMediaKeyframe, version, video, visibleMediaAssets
  } = wb
  return jsxs('form', {
    onSubmit: event => {
      event.preventDefault()
      void runSubmit()
    },
    onKeyDown: onFormKeyDown,
    className: 'flex h-full min-h-0 flex-col',
    children: [
      // -- header: identity, health, and the view switch, in one row ----------
      jsxs('header', {
        className: 'flex shrink-0 items-center gap-2 border-b border-(--fw-line) px-2.5 py-1.5',
        children: [
          jsx(Tip, {
            label: healthLabel,
            children: jsxs('span', {
              className: 'flex min-w-0 items-center gap-1.5',
              children: [
                jsx(StatusDot, {
                  tone: generationHealthTone(generationHealth, selectedProviderId, selectedTargetId)
                }),
                jsx('span', { className: 'truncate text-xs font-medium', children: 'Video' })
              ]
            })
          }),
          jsx(Button, {
            type: 'button',
            variant: 'ghost',
            className: 'min-w-0 max-w-48 truncate px-1.5 text-xs',
            disabled: contextSwitchBlocked(shootWorkState, heldQueue),
            onClick: () => requestShootContextChange && requestShootContextChange('open-project'),
            'aria-label': 'Change project',
            title: contextSwitchBlocked(shootWorkState, heldQueue)
              ? 'Finish active work before changing projects.'
              : activeProject
                ? `Change project: ${activeProject.name}`
                : 'Choose a project',
            children: activeProject ? `Project: ${activeProject.name}` : 'No Project'
          }),
          jsx(SegmentedControl, {
            className: 'ml-auto',
            value: tab,
            onChange: setTab,
            options: [
              { id: 'create', label: 'Create' },
              { id: 'music', label: 'Music' },
              { id: 'media', label: 'Media' },
              { id: 'jobs', label: 'Jobs' }
            ]
          })
        ]
      }),
      projectSaveIssue
        ? jsxs('div', {
            className: 'flex shrink-0 items-center gap-2 border-b border-(--fw-line) px-2.5 py-2 text-xs',
            children: [
              jsx('p', {
                className: projectSaveIssue.kind === 'conflict' ? 'text-amber-600 dark:text-amber-300' : 'text-destructive',
                children:
                  projectSaveIssue.kind === 'conflict'
                    ? 'Project changed elsewhere. Your local changes are kept.'
                    : activeProject ? 'Project save failed. Your local changes are kept.' : 'Video save failed. Your local changes are kept.'
              }),
              projectSaveIssue.kind === 'conflict'
                ? jsxs('div', {
                    className: 'ml-auto flex shrink-0 gap-1',
                    children: [
                      jsx(Button, { type: 'button', variant: 'ghost', size: 'micro', onClick: reloadProjectState, children: 'Reload' }),
                      jsx(Button, { type: 'button', size: 'micro', onClick: retryProjectSave, children: 'Retry' })
                    ]
                  })
                : jsx(Button, {
                    className: 'ml-auto',
                    type: 'button',
                    size: 'micro',
                    onClick: retryProjectSave,
                    children: 'Retry'
                  })
            ]
          })
        : null,
      // -- provider / workflow selectors ------------------------------------
      // Two selectors driven by the catalog: Provider then Workflow / Model.
      // The catalog's flattened targets each carry provider_id; the provider
      // list is derived from that, never hardcoded.
      jsxs('div', {
        className: 'flex shrink-0 items-center gap-2 border-b border-(--fw-line) px-2.5 py-1.5',
        children: [
          jsx(Field, {
            id: 'film-suite-provider',
            label: 'Provider',
            className: 'w-32 shrink-0',
            children: jsxs(Select, {
              value: selectedProviderId,
              onValueChange: value => {
                const providerTargets = (catalog || []).filter(target => target.provider_id === value)
                const firstTarget = providerTargets[0]
                if (firstTarget) {
                  selectTarget(value, firstTarget.form_kind === 'directed' ? targetForMode(catalog, value, mode)?.id || firstTarget.id : firstTarget.id)
                } else {
                  setGenerationTargetIdentity(
                    generationGateRef,
                    setSelectedProviderId,
                    setSelectedTargetId,
                    value,
                    ''
                  )
                }
              },
              children: [
                jsx(SelectTrigger, { id: 'film-suite-provider', size: 'sm', children: jsx(SelectValue, {}) }),
                jsx(SelectContent, {
                  children: [...new Set((catalog || []).map(target => target.provider_id))]
                    .filter(Boolean)
                    .map(providerId =>
                      jsx(
                        SelectItem,
                        { value: providerId, children: providerLabelFromCatalog(catalog, providerId) },
                        providerId
                      )
                    )
                })
              ]
            })
          }),
          !targetIsCatalog
            ? jsx(Field, {
                id: 'film-suite-model',
                label: targetSelectorLabel(selectedProviderId, catalog),
                className: 'min-w-0 flex-1',
                children: jsx(Input, {
                  id: 'film-suite-model',
                  size: 'sm',
                  value: selectedTarget?.display_label || selectedTarget?.label || 'Model',
                  readOnly: true
                })
              })
            : jsx(Field, {
                id: 'film-suite-workflow',
                label: targetSelectorLabel(selectedProviderId, catalog),
                className: 'min-w-0 flex-1',
                children: jsxs(Select, {
                  value: selectedTargetId,
                  onValueChange: value => selectTarget(selectedProviderId, value),
                  children: [
                    jsx(SelectTrigger, { id: 'film-suite-workflow', size: 'sm', children: jsx(SelectValue, {}) }),
                    jsx(SelectContent, {
                      children: (catalog || [])
                        .filter(target => target.provider_id === selectedProviderId)
                        .map(target => jsx(SelectItem, { value: target.id, children: target.label }, target.id))
                    })
                  ]
                })
              })
        ]
      }),
      // BOTH panels stay mounted and the inactive one is hidden, never
      // unmounted. Unmounting tore down every <video> on each tab switch, so
      // returning to Jobs refetched them all; it also meant a draft prompt
      // only survived because it is held here. Hiding costs one hidden
      // subtree and makes switching instant.
      renderClassicCreate({
    get tab() { return tab }, get targetIsCatalog() { return targetIsCatalog }, get mode() { return mode }, get selectWorkMode() { return selectWorkMode },
    get selectedTarget() { return selectedTarget }, get catalogValue() { return catalogValue }, get catalogPrompt() { return catalogPrompt }, get wb() { return wb },
    get catalog() { return catalog }, get selectedProviderId() { return selectedProviderId }, get restoreFromDrop() { return restoreFromDrop }, get recipeDropOver() { return recipeDropOver },
    get promptRef() { return promptRef }, get prompt() { return prompt }, get musicAnalysis() { return musicAnalysis }, get musicSelection() { return musicSelection },
    get musicTrack() { return musicTrack }, get image() { return image }, get setImage() { return setImage }, get keyframes() { return keyframes },
    get setKeyframes() { return setKeyframes }, get maxFrame() { return maxFrame }, get invalidKeyframeIds() { return invalidKeyframeIds }, get aspectRatio() { return aspectRatio },
    get setAspectRatio() { return setAspectRatio }, get durationCap() { return durationCap }, get video() { return video }, get approvedRoots() { return approvedRoots },
    get preparingSelection() { return preparingSelection }, get preparingPlayback() { return preparingPlayback }, get setContinuationRange() { return setContinuationRange }, get durationSeconds() { return durationSeconds },
    get durationRaw() { return durationRaw }, get browseFolder() { return browseFolder }, get outputFolder() { return outputFolder }, get filename() { return filename },
    get outputPath() { return outputPath }, get advanced() { return advanced }, get seed() { return seed }, get version() { return version },
    get audio() { return audio }, get setAudio() { return setAudio }, get grounding() { return grounding }, get setGrounding() { return setGrounding },
    get preparingSource() { return preparingSource }, get submitting() { return submitting }, get footerTone() { return footerTone }, get targetUnavailable() { return targetUnavailable },
    get footerText() { return footerText }, get continuationPreflight() { return continuationPreflight }, get preparingContinuation() { return preparingContinuation }, get generateDisabled() { return generateDisabled },
    get setCatalogPrompt() { return setCatalogPrompt }, get setRecipeDropOver() { return setRecipeDropOver }, get setPrompt() { return setPrompt }, get setTab() { return setTab },
    get note() { return note }, get setDurationText() { return setDurationText }, get setContinuationVideo() { return setContinuationVideo }, get setParent() { return setParent },
    get setContinuationPreflight() { return setContinuationPreflight }, get setPreviewAsset() { return setPreviewAsset }, get prepareSelectedContinuation() { return prepareSelectedContinuation }, get playContinuationSelection() { return playContinuationSelection },
    get setOutputFolder() { return setOutputFolder }, get setFilename() { return setFilename }, get setAdvanced() { return setAdvanced }, get setSeed() { return setSeed },
    get setVersion() { return setVersion }, get prepareContinuation() { return prepareContinuation }
  }),

      // -- music ------------------------------------------------------------
      jsxs('div', {
        className: cn('flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3', tab !== 'music' && 'hidden'),
        children: [
          musicDirtyDecisionDialog,
          jsx(GroupLabel, { label: 'Music timeline' }),
          musicMapDiagnostic
            ? jsx('div', {
                className: 'text-[0.6875rem] text-(--ui-text-secondary)',
                children: musicMapDiagnostic
              })
            : musicMapIdentity
              ? jsx('div', {
                  className: 'text-[0.6875rem] text-(--ui-text-secondary)',
                  children: `Evidence ${musicMapIdentity.evidenceId.slice(0, 8)} · Interpretation ${musicMapIdentity.interpretation} · Map ${musicMapIdentity.mapId.slice(0, 8)}`
                })
              : null,
          jsx(MusicGhost, {
            saved: musicMap,
            preview: musicMapPreview,
            draftBody: musicTimingDraft ? musicTimingDraft.draftBody : null,
            previewPending: musicPreviewPending
          }),
          jsx(MusicTimeline, {
            source: musicTrack,
            analysis: musicAnalysis,
            peaks: musicPeaks,
            selection: musicSelection,
            approvedRoots,
            onPickTrack: () => void chooseMusicTrack(),
            onAnalysis: handleMusicAnalysis,
            onPeaks: handleMusicPeaks,
            onSelection: handleMusicSelection,
            onInsertTimestamp: insertMusicTimestamp,
            onAddKeyframe: addMusicKeyframe,
            surfaceVisible: tab === 'music',
            maxGenerationSeconds: mode === 'video_continuation' ? CONTINUATION_MAX_SECONDS : DURATION_MAX,
            playheadRef: musicPlayheadRef,
            bridgeWindowId: musicBridgeWindowId,
            bridgeProjectId: activeProject?.project_id || null,
            bridgeContextKey: contextKey,
            bridgeContextEpoch: String(contextEpochRef.current),
            activeTab: tab,
            workspaceNotice: status
          }),
          musicTimingDraft
            ? jsx(MusicTimingInspector, {
              draftBody: musicTimingDraft.draftBody,
              evidence: musicEvidence,
              trust: tempoTrust(musicAnalysis, musicEvidence),
              playheadRef: musicPlayheadRef,
              durationSeconds: musicEvidenceDuration(musicAnalysis),
              sequenceTimes: inspectorSequence,
              onEdit: applyTimingDraftEdit,
              dirty: musicTimingDraft.dirty === true,
              saveEligibility: timingSaveOwnership.eligibility,
              saveTarget: timingSaveOwnership.target,
              saveBusy: musicSaveBusy,
              saveConflict: musicSaveConflict,
              recoveryBusy: musicTimingRecoveryBusy,
              mapRefreshPending: musicMapRefreshPending,
              onSave: saveTimingChanges,
              onDiscard: discardTimingChanges,
              onReloadLatest: reloadTimingConflictLatest,
              onReviewLatest: reviewTimingConflictLatest,
              onRetryMapRefresh: retryTimingMapRefresh
            })
            : null
        ]
      }),

      // -- jobs -------------------------------------------------------------
      renderClassicJobs({
    get tab() { return tab }, get backfilling() { return backfilling }, get jobs() { return jobs }, get backfillRecipes() { return backfillRecipes },
    get heldQueue() { return heldQueue }, get outgoing() { return outgoing }, get pending() { return pending }, get heldByRun() { return heldByRun },
    get selectedTarget() { return selectedTarget }, get activeJobs() { return activeJobs }, get doneJobs() { return doneJobs }, get discardHeld() { return discardHeld },
    get resumeHeld() { return resumeHeld }, get setPending() { return setPending }, get nextSlotMs() { return nextSlotMs }, get now() { return now },
    get editInCreate() { return editInCreate }, get pollJob() { return pollJob }, get cancelJob() { return cancelJob }, get pollingIds() { return pollingIds },
    get cancellingIds() { return cancellingIds }, get setJobs() { return setJobs }
  }),

      // -- media -------------------------------------------------------------
      jsxs('div', {
        className: cn('flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3', tab !== 'media' && 'hidden'),
        children: [
          jsx(GroupLabel, {
            label: 'Media folders',
            action: jsx(Button, {
              type: 'button',
              variant: 'text',
              size: 'micro',
              onClick: async () => {
                const result = await addMediaRoots()
                // A whole drive / home folder / parent of an added folder: ask first.
                if (result && typeof result === 'object' && Array.isArray(result.ask)) {
                  const what = result.large.map(entry => `${basename(entry.root) || entry.root} (${entry.why})`).join(', ')
                  const yes = typeof window !== 'undefined' && typeof window.confirm === 'function' && window.confirm(`This folder is large: ${what}. Add anyway?`)
                  if (yes) await addMediaRoots(result.ask)
                }
              },
              children: [jsx(icons.Plus, {}), 'Add folder']
            })
          }),
          jsx('p', {
            className: 'text-[0.6875rem] leading-snug text-(--ui-text-quaternary)',
            children:
              'Only you can add folders, with the folder picker. Hermes cannot. Changes are listed here.'
          }),
          approvedRoots.length || removedMediaFolders.length
            ? jsxs('div', {
                className: 'flex flex-col gap-1',
                children: [
                  ...approvedRoots.map(root => {
                    const addedAt = mediaFolderAddedAt.get(root)
                    return jsxs(
                      'div',
                      {
                        className: 'flex items-start gap-1 border-b border-(--fw-line) py-1',
                        children: [
                          jsx(icons.FolderOpen, { className: 'size-3 shrink-0 text-(--ui-text-quaternary)' }),
                          jsxs('div', {
                            className: 'min-w-0 flex-1',
                            children: [
                              jsx('span', { className: 'block truncate text-[0.6875rem]', children: root }),
                              jsx('span', {
                                className: 'block truncate text-[0.6875rem] text-(--ui-text-quaternary)',
                                children: addedAt
                                  ? `Added ${formatMediaAuditTime(addedAt)}`
                                  : 'Added before activity logging.'
                              })
                            ]
                          }),
                          jsx(Button, {
                            type: 'button',
                            variant: 'ghost',
                            size: 'icon-xs',
                            'aria-label': `Remove ${root}`,
                            onClick: () => removeMediaRoot(root),
                            children: jsx(icons.XIcon, {})
                          })
                        ]
                      },
                      root
                    )
                  }),
                  ...removedMediaFolders.map(entry => {
                    const removedAt = formatMediaAuditTime(entry.at)
                    return jsx(
                      'p',
                      {
                        className: 'truncate text-[0.6875rem] text-(--ui-text-quaternary)',
                        title: `Removed ${entry.root} · ${removedAt}`,
                        children: `Removed ${basename(entry.root)} · ${removedAt}`
                      },
                      `${entry.at}-${entry.action}-${entry.root}`
                    )
                  })
                ]
              })
            : jsx(EmptyState, {
                className: 'min-h-20',
                title: 'No folders selected',
                description: ''
              }),
          jsx(GroupLabel, { label: 'Media' }),
          jsx(SegmentedControl, {
            className: 'w-full',
            value: mediaView,
            onChange: setMediaView,
            options: MEDIA_VIEW_OPTIONS
          }),
          jsx(SegmentedControl, {
            className: 'w-full',
            value: mediaType,
            onChange: setMediaType,
            options: MEDIA_TYPE_OPTIONS
          }),
          jsx(SegmentedControl, {
            className: 'w-full',
            value: mediaContinuationFilter,
            onChange: setMediaContinuationFilter,
            options: MEDIA_CONTINUATION_OPTIONS
          }),
          jsxs('div', {
            className: 'flex items-center gap-2',
            children: [
              jsx(Button, {
                type: 'button',
                variant: 'outline',
                size: 'sm',
                disabled: mediaLoading || !approvedRoots.length,
                onClick: () => void refreshMedia(),
                children: 'Show files'
              }),
              jsx('p', {
                className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
                children: `${Math.min(visibleMediaAssets.length, MEDIA_FILE_PAGE)} of ${mediaAssets.length} files shown · newest first`
              })
            ]
          }),
          mediaError ? jsx('p', { className: 'text-xs text-destructive', children: mediaError }) : null,
          mediaLoading
            ? jsx('p', { className: 'text-xs text-(--ui-text-tertiary)', title: 'Large folders take a while', children: 'Reading folders…' })
            : visibleMediaAssets.length
              ? jsx('div', {
                  className: mediaView === 'grid' ? 'flex flex-wrap' : 'flex flex-col',
                  children: visibleMediaAssets.slice(0, MEDIA_FILE_PAGE).map(asset =>
                    jsx(
                      MediaAssetCard,
                      {
                        asset,
                        grid: mediaView === 'grid',
                        onUseImage: useMediaImage,
                        onKeyframe: useMediaKeyframe,
                        onContinuation: useMediaContinuation,
                        onReveal: revealMedia,
                        onPreview: setPreviewAsset
                      },
                      asset.path
                    )
                  )
                })
              : jsx(EmptyState, {
                  className: 'min-h-24',
                  title: approvedRoots.length ? 'No media matches' : 'No folders',
                  description: approvedRoots.length
                    ? 'Supported media: PNG, JPEG, WebP, and MP4.'
                    : ''
                })
        ]
      }),

      previewAsset ? jsx(MediaPreview, { asset: previewAsset, onClose: () => setPreviewAsset(null) }) : null
    ]
  })
}

export { ShootWorkspaceView };
