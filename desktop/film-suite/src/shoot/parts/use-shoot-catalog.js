// Stage F3a: useShootCatalog; preserve call position and hook order.
import { legacyDraftKind, persistedDraftKind } from "../../catalog/legacy-state-migration.js";
import { defaultGenerationTarget, rememberGenerationCatalog, targetForMode } from "../../catalog/descriptors.js";
import { paidSelectionFallback } from "../../catalog/legacy-state-migration.js";
import { CATALOG_DRAFTS_KEY, buildCatalogArgs, catalogAdmissionMs, catalogBlocker, catalogControlLabel, catalogControls, catalogHasDefault, draftKey, selectedTargetFromCatalog, targetLabelFromCatalog } from "../../catalog/targets/derive-provider-target.js";
import { generationOutputBlocker } from "../../project/context/project-state-keys.js";
import { commitGenerationHealth, generationGateEpoch, generationHealthBlocks, generationHealthRequest, setGenerationTargetIdentity, writeGenerationGate } from "../../shared/api/health/generation-health-request.js";
import { usePollInterval } from "../../shared/api/plugin-events.js";
import { rest } from "../../shared/api/runtime.js";
import { storageGet, storageRemove, storageSet } from "../../shared/api/storage.js";
import { ASPECT_RATIOS, IDLE_STATUS, MAX_QUEUED, MODES, SUBMIT_INTERVAL_MS } from "../../shared/util/constants.js";
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { haptic } from "@hermes/plugin-sdk";
import { samplingBlocker, samplingControls, samplingDefaults, samplingValues } from "./sampling-controls.js";
import { h3xArgs, h3xBlocker } from "../panel/shot-sections.js";
import { catalogKeyframeProblems, catalogKeyframesControl, catalogLastFrame } from "../../catalog/targets/catalog-keyframes.js";
import { soundBlocker, soundControlIds } from "../../catalog/targets/catalog-sound.js";
import { useShootSound } from "../sound/use-shoot-sound.js";
import { newKeyframe } from "../../shared/util/media/by-frame.js";
import { takeLengthArgs, takeLengthOf } from "./take-length.js";

// Lane w11-video item 3: a picture lands on the keyframe at frame 0. A target switch fills it only when that row is
// empty; an explicit hand-over (Use in Shoot / opening frame) replaces it (`replace`).
export function pictureOnFirstKeyframe(rows, path, { replace = false } = {}) {
  const list = Array.isArray(rows) && rows.length ? rows : [newKeyframe(0)]
  const at0 = list.find(row => row && Number(row.frame) === 0)
  if (at0 && at0.source === path) return list
  if (!replace && list.some(row => row && row.source === path)) return list
  if (!replace && at0 && at0.source && at0.source.trim()) return list
  return at0 ? list.map(row => (row === at0 ? { ...row, source: path } : row)) : [{ ...newKeyframe(0), source: path }, ...list]
}

// Lane w11-fixa item 5: a target belongs to a model whose state lives in the project when its catalog family (same
// provider, same model_family) has a target bound to project sampling state. Catalog data only, no model names.
export function familyInShootState(catalog, target) {
  if (!target || typeof target.model_family !== 'string' || !target.model_family) return false
  return (Array.isArray(catalog) ? catalog : []).some(item => item && item.provider_id === target.provider_id && item.model_family === target.model_family && item.state_binding === 'sampling_v1')
}
export function useShootCatalog(ctx) {
  const [catalogLoading, setCatalogLoading] = useState(true)
  const fetchCatalog = useCallback(() => {
    if (!rest) {
      ctx.setCatalog(null)
      setCatalogLoading(false)
      return
    }
    const seq = ++ctx.catalogSeqRef.current
    rest('/generation/catalog', { method: 'GET', timeoutMs: 30_000 })
      .then(payload => {
        if (seq !== ctx.catalogSeqRef.current) return
        // The catalog is {schema, providers:[{id, label, targets:[...]}]};
        // flatten to target records that carry their provider identity.
        const providers = Array.isArray(payload && payload.providers) ? payload.providers : []
        const flat = []
        for (const provider of providers) {
          if (!provider || typeof provider !== 'object') continue
          const targets = Array.isArray(provider.targets) ? provider.targets : []
          for (const target of targets) {
            if (target && typeof target === 'object') {
              flat.push({ ...target, provider_id: target.provider_id || provider.id, provider_label: target.provider_label || provider.label || '', provider_descriptor: { ...provider, targets: undefined } })
            }
          }
        }
        ctx.setCatalog(rememberGenerationCatalog(flat))
        setCatalogLoading(false)
      })
      .catch(() => {
        if (seq !== ctx.catalogSeqRef.current) return
        ctx.setCatalog(null)
        setCatalogLoading(false)
      })
  }, [])
  useEffect(() => {
    let live = true
    const controller = new AbortController()
    const seq = ++ctx.catalogSeqRef.current
    if (rest) {
      rest('/generation/catalog', { method: 'GET', signal: controller.signal, timeoutMs: 30_000 })
        .then(payload => {
          if (!live || seq !== ctx.catalogSeqRef.current) return
          // The catalog is {schema, providers:[{id, label, targets:[...]}]};
          // flatten to target records that carry their provider identity.
          const providers = Array.isArray(payload && payload.providers) ? payload.providers : []
          const flat = []
          for (const provider of providers) {
            if (!provider || typeof provider !== 'object') continue
            const targets = Array.isArray(provider.targets) ? provider.targets : []
            for (const target of targets) {
              if (target && typeof target === 'object') {
                flat.push({ ...target, provider_id: target.provider_id || provider.id, provider_label: target.provider_label || provider.label || '', provider_descriptor: { ...provider, targets: undefined } })
              }
            }
          }
          ctx.setCatalog(rememberGenerationCatalog(flat))
          setCatalogLoading(false)
        })
        .catch(() => {
          if (!live || seq !== ctx.catalogSeqRef.current) return
          ctx.setCatalog(null)
          setCatalogLoading(false)
        })
    } else {
      setCatalogLoading(false)
    }
    return () => {
      live = false
      controller.abort()
    }
  }, [])

  const healthSeqRef = useRef(0)
  // Weg A1: in event mode the 30 s health re-check runs only while Shoot is
  // visible (the first check on a target change always runs).
  const healthEvery = usePollInterval(30_000, 30_000, { visible: ctx.surfaceVisible !== false })
  const healthEveryRef = useRef(healthEvery)
  healthEveryRef.current = healthEvery
  useEffect(() => {
    let live = true
    let wasReady = false
    const controller = new AbortController()
    writeGenerationGate(ctx.generationGateRef, ctx.selectedProviderId, ctx.selectedTargetId, null)
    ctx.setGenerationHealth(null)
    const check = () => {
      const seq = ++healthSeqRef.current
      if (!rest || !ctx.selectedProviderId || !ctx.selectedTargetId) return
      const requestGateEpoch = generationGateEpoch(ctx.generationGateRef)
      const healthRequest = generationHealthRequest(ctx.selectedProviderId, ctx.selectedTargetId)
      rest(healthRequest.path, {
        ...healthRequest.options,
        signal: controller.signal,
        timeoutMs: 30_000
      })
        .then(data => {
          if (live && seq === healthSeqRef.current) {
            const nextHealth =
              data && typeof data === 'object' && typeof data.state === 'string'
                ? data
                : {
                    provider_id: ctx.selectedProviderId,
                    target_id: ctx.selectedTargetId,
                    state: 'unreachable',
                    checks: {},
                    inference_tested: false,
                    reason_code: 'unreachable'
                  }
            if (
              !commitGenerationHealth(
                ctx.generationGateRef,
                ctx.selectedProviderId,
                ctx.selectedTargetId,
                nextHealth,
                requestGateEpoch
              )
            ) return
            const isReady = nextHealth.state === 'ready_static'
            // The catalog fetch has no automatic retry of its own; when the
            // backend recovers (e.g. a gateway restart while the pane was
            // open), refetch the catalog so a previously-unavailable target
            // can become selectable again instead of bricking Generate until
            // remount.
            if (isReady && !wasReady) fetchCatalog()
            wasReady = isReady
            ctx.setGenerationHealth(nextHealth)
          }
        })
        .catch(() => {
          if (live && seq === healthSeqRef.current) {
            const failedHealth = {
              provider_id: ctx.selectedProviderId,
              target_id: ctx.selectedTargetId,
              state: 'unreachable',
              checks: {},
              inference_tested: false,
              reason_code: 'unreachable'
            }
            if (
              !commitGenerationHealth(
                ctx.generationGateRef,
                ctx.selectedProviderId,
                ctx.selectedTargetId,
                failedHealth,
                requestGateEpoch
              )
            ) return
            wasReady = false
            ctx.setGenerationHealth(failedHealth)
          }
        })
    }
    check()
    const timer = setInterval(() => { if (healthEveryRef.current != null) check() }, 30_000)
    return () => {
      live = false
      controller.abort()
      clearInterval(timer)
    }
  }, [fetchCatalog, ctx.selectedProviderId, ctx.selectedTargetId])

  // A persisted versioned target that is loading, unavailable, or missing from
  // a changed catalog stays retained: its draft/identity is kept, Generate is
  // disabled, and a FLUX form is never silently shown in its place.  An
  // in-flight catalog (catalog === null while loading) is treated as
  // unavailable, and a loaded catalog that no longer lists the target is
  // unavailable too.
  // The FLUX blocker is neutralized for H3 (computed after target derivation
  // via directedBlocker), so this lives before the target derivation block.
  const targetUnavailable = Boolean(
    ctx.selectedTargetId &&
      ((catalogLoading || ctx.catalog === null) ||
        !(ctx.catalog || []).some(
          target => target && target.provider_id === ctx.selectedProviderId && target.id === ctx.selectedTargetId
        ))
  )

  // The selected target drives which control surface renders.  H3 is the
  // catalog's local ComfyUI target; everything else is a FLUX target.
  const selectedTarget = selectedTargetFromCatalog(ctx.catalog, ctx.selectedProviderId, ctx.selectedTargetId)
  const targetUsesSamplingState = Boolean(
    selectedTarget && selectedTarget.state_binding === 'sampling_v1'
  )
  // Every target that is not FLUX renders its controls from the catalog (H3,
  // GMI Cloud, any later one). H3 keeps its project-state fields (h3Prompt …)
  // so a project saved before stays valid and H3 sends exactly what it sent;
  // every other catalog target keeps a draft per target in plugin storage.
  const targetIsCatalog = Boolean(selectedTarget && selectedTarget.form_kind !== 'directed')
  const catalogRef = useRef(ctx.catalog)
  catalogRef.current = ctx.catalog
  // Lane w29-fix2 item 1 (VID-166): the drafts are shoot state (use-shoot-state.js); Loose work keeps plugin storage.
  // In a project an old plugin-storage draft is read as long as the project has none for that target; its first change
  // stores it in the project and drops it from plugin storage (migrated once, per target; opening writes nothing).
  const catalogDrafts = ctx.catalogDrafts, setCatalogDrafts = ctx.setCatalogDrafts
  const legacyDrafts = useRef(null)
  if (legacyDrafts.current === null) { const stored = ctx.activeProject ? storageGet(CATALOG_DRAFTS_KEY, {}) : {}; legacyDrafts.current = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {} }
  const draftsSeen = useRef(catalogDrafts)
  useEffect(() => {
    if (draftsSeen.current === catalogDrafts) return
    draftsSeen.current = catalogDrafts
    if (!ctx.activeProject) { storageSet(CATALOG_DRAFTS_KEY, catalogDrafts); return }
    const legacy = legacyDrafts.current, moved = Object.keys(catalogDrafts).filter(key => Object.prototype.hasOwnProperty.call(legacy, key))
    if (!moved.length) return
    const rest = { ...legacy }
    for (const key of moved) delete rest[key]
    legacyDrafts.current = rest
    if (Object.keys(rest).length) storageSet(CATALOG_DRAFTS_KEY, rest); else storageRemove(CATALOG_DRAFTS_KEY)
  }, [catalogDrafts])
  const draftOf = (all, key) => (all[key] && typeof all[key] === 'object' ? all[key] : legacyDrafts.current[key] && typeof legacyDrafts.current[key] === 'object' ? legacyDrafts.current[key] : null)
  const catalogKey = draftKey(ctx.selectedProviderId, ctx.selectedTargetId)
  const catalogDraft = (!targetUsesSamplingState && draftOf(catalogDrafts, catalogKey)) || {}
  const h3Values = { duration_seconds: String(ctx.h3Duration), seed: ctx.h3Seed, aspect_ratio: ctx.h3Aspect, megapixels: ctx.h3Megapixels, ...samplingValues(ctx) }
  // Lane w11-video item 4 (M-84): every target of a model whose catalog has a project-state (sampling_v1) target keeps
  // its typed prompt in the project's shoot state (h3Prompt), so it survives a reload; plugin storage lost it.
  // Lane w11-fixa item 5: decided by catalog data (state binding of a sibling in the same model family), never by name.
  const promptInShootState = targetUsesSamplingState || familyInShootState(ctx.catalog, selectedTarget)
  const catalogPrompt = promptInShootState ? ctx.h3Prompt : typeof catalogDraft.prompt === 'string' ? catalogDraft.prompt : ''
  // Lane w11-fixa item 6 (M-197): the take length of such a model lives in the project's shoot state (h3Duration) like its
  // prompt (M-84), not only in plugin storage, so it survives a reload and travels with the project.
  const durationInShootState = promptInShootState && !targetUsesSamplingState && catalogControls(selectedTarget).some(control => control.id === 'duration_seconds')
  const draftValues = catalogDraft.values && typeof catalogDraft.values === 'object' ? catalogDraft.values : {}
  const catalogValues = targetUsesSamplingState ? h3Values : durationInShootState ? { ...draftValues, duration_seconds: String(ctx.h3Duration) } : draftValues
  const catalogMedia = targetUsesSamplingState ? {} : catalogDraft.media && typeof catalogDraft.media === 'object' ? catalogDraft.media : {}
  const updateCatalogDraft = useCallback((key, change) => {
    setCatalogDrafts(current => {
      const before = draftOf(current, key) || {}
      return { ...current, [key]: { prompt: '', values: {}, media: {}, ...before, ...change(before) } }
    })
  }, [])
  const setCatalogPrompt = useCallback(value => {
    if (promptInShootState) { ctx.setH3Prompt(String(value)); return }
    updateCatalogDraft(catalogKey, () => ({ prompt: String(value) }))
  }, [catalogKey, promptInShootState, updateCatalogDraft])
  // Lane w11-fixa (submit-equivalence, M-84 migration): a prompt typed before M-84 sits in the target's plugin-storage
  // draft. It moves once into the project's shoot state (when that is still empty) and leaves the draft, so it is
  // neither lost nor brought back after the artist clears the prompt.
  const legacyDraftPrompt = promptInShootState && !targetUsesSamplingState && typeof catalogDraft.prompt === 'string' ? catalogDraft.prompt : ''
  useEffect(() => {
    if (!legacyDraftPrompt) return
    if (!String(ctx.h3Prompt || '').trim()) ctx.setH3Prompt(legacyDraftPrompt)
    updateCatalogDraft(catalogKey, () => ({ prompt: '' }))
  }, [catalogKey, legacyDraftPrompt])
  // M-197: a length kept in the plugin-storage draft before moves once into the shoot state and leaves the draft.
  const legacyDraftDuration = durationInShootState && Object.prototype.hasOwnProperty.call(draftValues, 'duration_seconds') ? String(draftValues.duration_seconds) : ''
  useEffect(() => {
    if (!legacyDraftDuration) return
    if (/^\d+$/.test(legacyDraftDuration.trim())) ctx.setH3Duration(Number(legacyDraftDuration))
    updateCatalogDraft(catalogKey, before => { const values = { ...(before.values || {}) }; delete values.duration_seconds; return { values } })
  }, [catalogKey, legacyDraftDuration])
  // The value a field shows: the draft's, else the catalog default.
  const catalogValue = useCallback(id => {
    if (Object.prototype.hasOwnProperty.call(catalogValues, id) && catalogValues[id] !== undefined) return catalogValues[id]
    const control = catalogControls(selectedTarget).find(item => item.id === id)
    if (!control || !catalogHasDefault(control)) return control && control.kind === 'boolean' ? false : ''
    return control.kind === 'boolean' ? Boolean(control.default) : String(control.default)
  }, [catalogValues, selectedTarget])
  const setCatalogValue = useCallback((id, value) => {
    if (targetUsesSamplingState) {
      // H3's fields stay where projects already store them.
      if (id === 'duration_seconds') ctx.setH3Duration(value)
      else if (id === 'seed') ctx.setH3Seed(value)
      else if (id === 'aspect_ratio') ctx.setH3Aspect(value)
      else if (id === 'megapixels') ctx.setH3Megapixels(value)
      else if (id === 'steps') ctx.setH3Steps(String(value))
      else if (id === 'sampler_name') ctx.setH3Sampler(String(value))
      else if (id === 'scheduler') ctx.setH3Scheduler(String(value))
      return
    }
    // A hand-off's take length (take-length.js) goes with the whole second it came with: touching the length drops it.
    if (id === 'duration_seconds') updateCatalogDraft(catalogKey, before => { const values = { ...(before.values || {}) }; delete values.take_length; return { values } })
    if (durationInShootState && id === 'duration_seconds') { ctx.setH3Duration(/^\d+$/.test(String(value).trim()) ? Number(value) : value); return }
    updateCatalogDraft(catalogKey, before => ({ values: { ...(before.values || {}), [id]: value } }))
  }, [catalogKey, durationInShootState, targetUsesSamplingState, updateCatalogDraft])
  const setTakeLength = useCallback(kept => updateCatalogDraft(catalogKey, before => ({ values: { ...(before.values || {}), take_length: kept } })), [catalogKey, updateCatalogDraft])
  const setCatalogMedia = useCallback((id, list, key = catalogKey) => {
    updateCatalogDraft(key, before => ({ media: { ...(before.media || {}), [id]: (Array.isArray(list) ? list : []).filter(Boolean) } }))
  }, [catalogKey, updateCatalogDraft])
  // The settings the next take of a catalog target sends (H3 builds its own below).
  // A catalog keyframe track (capabilities.keyframes + a keyframes control):
  // its last frame comes from the take's real frame count (5 s -> 123).
  const keyframesControl = targetIsCatalog && !targetUsesSamplingState ? catalogKeyframesControl(selectedTarget) : null
  const durationText = String(catalogValue('duration_seconds') ?? '')
  // The take length a hand-off kept (the backend's answer on the model's frame grid), while the control still shows its second.
  const takeLength = targetIsCatalog && !targetUsesSamplingState ? takeLengthOf(catalogValues.take_length, durationText) : null
  const catalogMaxFrame = keyframesControl ? (takeLength ? takeLength.frames - 1 : catalogLastFrame(selectedTarget, /^\d+$/.test(durationText.trim()) ? Number(durationText) : 5)) : 0
  // Lane p7-vid (VID-101): the set shot's last frame in every mode (Text included): the take a Generate would make.
  const shotLastFrame = targetIsCatalog && catalogControls(selectedTarget).some(control => control.id === 'duration_seconds')
    ? (takeLength ? takeLength.frames - 1 : catalogLastFrame(selectedTarget, /^\d+$/.test(durationText.trim()) ? Number(durationText) : 5)) : 0
  const keyframeCheck = keyframesControl ? catalogKeyframeProblems(ctx.keyframes, catalogMaxFrame, Number(keyframesControl.max) || 10) : { invalid: new Set(), why: '' }
  // H3 sound (lane fs-h3aud): the draft's `sound`, measured by the backend's sound check.
  const soundTarget = targetIsCatalog && !targetUsesSamplingState && soundControlIds(selectedTarget).length > 0
  const { sound: catalogSound, setSound: setCatalogSound, check: soundCheck } = useShootSound({
    target: selectedTarget, draft: catalogDraft.sound, media: catalogMedia, roots: ctx.approvedRoots, duration: durationText, lengthArgs: takeLengthArgs(takeLength),
    catalogKey, updateCatalogDraft, enabled: soundTarget
  })
  // Video page (lane w3-video): the H3 Frames / References extras of the Shot sections (sampling, LoRAs,
  // performance, camera, Generate x N), kept in the target's draft and sent after the catalog args.
  const h3x = catalogDraft.h3x && typeof catalogDraft.h3x === 'object' ? catalogDraft.h3x : {}
  const setH3x = useCallback(patch => updateCatalogDraft(catalogKey, before => ({ h3x: { ...(before.h3x || {}), ...patch } })), [catalogKey, updateCatalogDraft])
  // Lane p7-vid (VID-097): Continue from a chosen frame. The OUT frame the artist set in the IN window ({ path, frame },
  // per target draft) is sent as args.source_frame while that take is the source (Extend / Prepend only).
  const continueOut = catalogDraft.continueOut && typeof catalogDraft.continueOut === 'object' ? catalogDraft.continueOut : null
  const setContinueOut = useCallback((path, frame) => updateCatalogDraft(catalogKey, () => ({ continueOut: path && Number.isInteger(frame) && frame >= 0 ? { path, frame } : null })), [catalogKey, updateCatalogDraft])
  const continueRole = selectedTarget && selectedTarget.continuation_role
  const continueSource = ((catalogMedia && catalogMedia.source) || [])[0] || ''
  const sourceFrame = (continueRole === 'extend' || continueRole === 'prepend') && continueOut && continueOut.path === continueSource && Number.isInteger(continueOut.frame) ? continueOut.frame : null
  const catalogArgs = targetIsCatalog && !targetUsesSamplingState ? { ...buildCatalogArgs(selectedTarget, { prompt: catalogPrompt, values: catalogValues, media: catalogMedia, keyframes: keyframesControl ? ctx.keyframes : [], sound: catalogSound }), ...takeLengthArgs(takeLength), ...h3xArgs(selectedTarget, h3x), ...(sourceFrame === null ? {} : { source_frame: sourceFrame }) } : null
  const soundWhy = soundTarget ? soundBlocker(selectedTarget, catalogSound, catalogMedia, soundCheck.answer) || (soundCheck.pending ? 'Checking the sound…' : '') : ''
  const catalogBlock = targetIsCatalog ? catalogBlocker(selectedTarget, { prompt: catalogPrompt, values: targetUsesSamplingState ? {} : catalogValues, media: catalogMedia }) ||
    (targetUsesSamplingState ? samplingBlocker(selectedTarget, ctx, control => catalogControlLabel(selectedTarget, control)) : keyframeCheck.why || soundWhy || h3xBlocker(selectedTarget, catalogArgs)) : '' // w46-b: the passes against Steps
  // H3 and GMI share Contract 4: only projectless blank destinations default
  // to Downloads. A project must choose its output folder before enqueueing.
  const outputBlock = targetIsCatalog ? generationOutputBlocker(ctx.activeProject, ctx.outputFolder, ctx.filename, ctx.approvedRoots) : ''
  const submitIntervalMs = catalogAdmissionMs(selectedTarget, SUBMIT_INTERVAL_MS)

  // The FLUX blocker (empty prompt, missing assets, bad keyframes) only
  // applies to the FLUX surface.  H3 has its own catalog controls and must
  // not be gated by a stale or empty FLUX draft — typing in the H3 prompt
  // never recomputes the FLUX blocker, so it cannot be allowed to disable
  // H3's Generate.
  const directedBlocker = targetIsCatalog ? '' : ctx.blocker

  // targetUnavailable && Generate is disabled — the unavailable target never
  // silently falls back to the FLUX form.
  const generateDisabled =
    Boolean(directedBlocker) ||
    Boolean(catalogBlock) ||
    Boolean(outputBlock) ||
    targetUnavailable ||
    generationHealthBlocks(ctx.generationHealth, ctx.selectedProviderId, ctx.selectedTargetId) ||
    ctx.preparingSource ||
    ctx.preparingContinuation ||
    ctx.preparingSelection ||
    ctx.pending.length >= MAX_QUEUED

  // Draft per target: switching to a target restores its draft; switching
  // away stashes the current target's draft.  The FLUX fields are the legacy
  // form state; H3 keeps its own literal-prompt/controls draft.
  const currentDraftKey = draftKey(ctx.selectedProviderId, ctx.selectedTargetId)
  const stashDraft = useCallback(
    () => {
      if (!ctx.selectedProviderId || !ctx.selectedTargetId) return
      if (targetUsesSamplingState) {
        // The six-field draft stays exact for every sampling target; only a
        // target that declares sampling controls adds their three texts.
        const legacyDraft = {
            kind: persistedDraftKind('sampling_v1'),
            prompt: ctx.h3Prompt,
            duration: ctx.h3Duration,
            seed: ctx.h3Seed,
            aspect: ctx.h3Aspect,
            megapixels: ctx.h3Megapixels
          }
        ctx.setDrafts(current => ({
          ...current,
          [currentDraftKey]: samplingControls(selectedTarget).length
            ? { ...legacyDraft, steps: ctx.h3Steps, sampler_name: ctx.h3Sampler, scheduler: ctx.h3Scheduler }
            : legacyDraft
        }))
      } else if (selectedTarget?.state_binding === 'directed_v1') {
        ctx.setDrafts(current => ({
          ...current,
          [currentDraftKey]: {
            kind: persistedDraftKind('directed_v1'),
            mode: ctx.mode,
            prompt: ctx.prompt,
            image: ctx.image,
            video: ctx.video,
            parent: ctx.parent,
            continuationRange: ctx.continuationRange,
            keyframes: ctx.keyframes,
            aspectRatio: ctx.aspectRatio,
            durationText: ctx.durationText,
            audio: ctx.audio,
            grounding: ctx.grounding,
            version: ctx.version,
            seed: ctx.seed
          }
        }))
      }
    },
    [
      ctx.audio,
      ctx.aspectRatio,
      currentDraftKey,
      ctx.durationText,
      ctx.grounding,
      ctx.h3Aspect,
      ctx.h3Duration,
      ctx.h3Megapixels,
      ctx.h3Prompt,
      ctx.h3Seed,
      ctx.h3Steps,
      ctx.h3Sampler,
      ctx.h3Scheduler,
      ctx.image,
      ctx.keyframes,
      ctx.mode,
      ctx.parent,
      ctx.prompt,
      ctx.continuationRange,
      ctx.seed,
      ctx.selectedProviderId,
      ctx.selectedTargetId,
      selectedTarget,
      targetUsesSamplingState,
      ctx.version,
      ctx.video
    ]
  )

  // A target with sampling controls starts from their catalog defaults (first
  // selection, or a saved state from before these fields existed).
  const seedSampling = useCallback(target => {
    const sampling = samplingDefaults(target)
    if ('h3Steps' in sampling) ctx.setH3Steps(sampling.h3Steps)
    if ('h3Sampler' in sampling) ctx.setH3Sampler(sampling.h3Sampler)
    if ('h3Scheduler' in sampling) ctx.setH3Scheduler(sampling.h3Scheduler)
  }, [])
  const samplingUnset = !ctx.h3Steps && !ctx.h3Sampler && !ctx.h3Scheduler
  useEffect(() => {
    if (targetUsesSamplingState && samplingUnset && samplingControls(selectedTarget).length) seedSampling(selectedTarget)
  }, [selectedTarget, targetUsesSamplingState, samplingUnset, seedSampling])

  const applyDraft = useCallback(
    draft => {
      if (!draft) return
      if (legacyDraftKind(draft) === 'sampling') {
        ctx.setH3Prompt(typeof draft.prompt === 'string' ? draft.prompt : '')
        ctx.setH3Duration(Number.isFinite(Number(draft.duration)) ? Number(draft.duration) : 5)
        ctx.setH3Seed(typeof draft.seed === 'string' ? draft.seed : '')
        ctx.setH3Aspect(typeof draft.aspect === 'string' ? draft.aspect : '')
        ctx.setH3Megapixels(typeof draft.megapixels === 'string' ? draft.megapixels : '')
        ctx.setH3Steps(typeof draft.steps === 'string' ? draft.steps : '')
        ctx.setH3Sampler(typeof draft.sampler_name === 'string' ? draft.sampler_name : '')
        ctx.setH3Scheduler(typeof draft.scheduler === 'string' ? draft.scheduler : '')
        return
      }
      if (legacyDraftKind(draft) === 'directed') {
        if (draft.mode && MODES[draft.mode]) ctx.setMode(draft.mode)
        if (typeof draft.prompt === 'string') ctx.setPrompt(draft.prompt)
        if (typeof draft.image === 'string') ctx.setImage(draft.image)
        if (typeof draft.video === 'string') ctx.setContinuationVideo(draft.video)
        ctx.setParent(draft.parent && typeof draft.parent === 'object' ? draft.parent : null)
        ctx.setContinuationRange(
          draft.continuationRange && typeof draft.continuationRange === 'object' ? draft.continuationRange : null
        )
        if (Array.isArray(draft.keyframes)) ctx.setKeyframes(draft.keyframes)
        if (ASPECT_RATIOS.includes(draft.aspectRatio)) ctx.setAspectRatio(draft.aspectRatio)
        if (typeof draft.durationText === 'string') ctx.setDurationText(draft.durationText)
        if (typeof draft.audio === 'boolean') ctx.setAudio(draft.audio)
        if (typeof draft.grounding === 'boolean') ctx.setGrounding(draft.grounding)
        if (typeof draft.version === 'string') ctx.setVersion(draft.version)
        if (typeof draft.seed === 'string') ctx.setSeed(draft.seed)
      }
    },
    []
  )

  const selectTarget = useCallback(
    (providerId, targetId) => {
      if (providerId === ctx.selectedProviderId && targetId === ctx.selectedTargetId) return
      stashDraft()
      setGenerationTargetIdentity(
        ctx.generationGateRef,
        ctx.setSelectedProviderId,
        ctx.setSelectedTargetId,
        providerId,
        targetId
      )
      const key = draftKey(providerId, targetId)
      const draft = ctx.drafts[key]
      applyDraft(draft)
      // Lane w11-video item 3 (M-83): the handed-over picture (Use in Shoot / opening frame) stays keyframe 1 on a
      // target with a keyframe track (MiniMax H3 Frames) instead of leaving keyframe 1 "No picture yet".
      const nextTarget = selectedTargetFromCatalog(ctx.catalog, providerId, targetId)
      if (catalogKeyframesControl(nextTarget) && ctx.image) ctx.setKeyframes(rows => pictureOnFirstKeyframe(rows, ctx.image))
      // Lane w30-fix3 item 4 (VID-167): the shared take length (h3Duration) clamps to the new mode's range on the switch
      // (Extend 2-14 -> Frames 4-15: 3 s becomes 4 s), as Resolve / Premiere clamp a value to the new field's limits.
      const lengthControl = catalogControls(nextTarget).find(control => control.id === 'duration_seconds')
      if (lengthControl && nextTarget?.state_binding !== 'sampling_v1' && familyInShootState(ctx.catalog, nextTarget)) {
        const lo = Number(lengthControl.min), hi = Number(lengthControl.max), now = Number(ctx.h3Duration)
        if (Number.isFinite(lo) && Number.isFinite(hi) && Number.isInteger(now) && (now < lo || now > hi)) ctx.setH3Duration(Math.min(hi, Math.max(lo, now)))
      }
      if (draft) {
        ctx.note(`Restored the ${targetLabelFromCatalog(ctx.catalog, providerId, targetId)} draft.`)
      } else if (selectedTargetFromCatalog(ctx.catalog, providerId, targetId)?.state_binding === 'sampling_v1') {
        // First time on H3: seed the catalog-driven controls with their
        // declared defaults so the UI matches what buildEntry would submit.
        const target = selectedTargetFromCatalog(ctx.catalog, providerId, targetId)
        const controls = Array.isArray(target && target.controls) ? target.controls : []
        const byId = {}
        for (const control of controls) {
          if (control && typeof control.id === 'string') byId[control.id] = control
        }
        if (byId.duration_seconds) ctx.setH3Duration(Number(byId.duration_seconds.default) || 5)
        if (byId.seed) ctx.setH3Seed(String(Number(byId.seed.default) || 0))
        if (byId.aspect_ratio) ctx.setH3Aspect(String(byId.aspect_ratio.default) || '')
        if (byId.megapixels) ctx.setH3Megapixels(String(Number(byId.megapixels.default) || 1))
        seedSampling(target)
        ctx.note(`Selected ${targetLabelFromCatalog(ctx.catalog, providerId, targetId)}.`)
      } else if (selectedTargetFromCatalog(ctx.catalog, providerId, targetId)?.form_kind !== 'directed') {
        ctx.note(`Selected ${targetLabelFromCatalog(ctx.catalog, providerId, targetId)}.`)
      }
      haptic('selection')
    },
    [applyDraft, ctx.catalog, ctx.drafts, ctx.h3Duration, ctx.image, ctx.note, ctx.selectedProviderId, ctx.selectedTargetId, stashDraft]
  )
  // Lane w11-video item 1 (M-18): no stored selection -> the first local target once the catalog is there.
  useEffect(() => {
    if (ctx.selectedTargetId || !Array.isArray(ctx.catalog)) return
    const first = defaultGenerationTarget(ctx.catalog)
    if (first) setGenerationTargetIdentity(ctx.generationGateRef, ctx.setSelectedProviderId, ctx.setSelectedTargetId, first.provider_id, first.id)
  }, [ctx.catalog, ctx.selectedTargetId])
  // Lane p5-vid (VID-020): a stored paid selection the catalog does not offer opens on the local default; the
  // fallback alone is never saved (paidSelectionOpenRef, use-shoot-persistence). Nothing switches to a paid model.
  useEffect(() => {
    if (!Array.isArray(ctx.catalog)) return
    const fallback = paidSelectionFallback(ctx.catalog, ctx.selectedProviderId, defaultGenerationTarget)
    if (!fallback) { if (ctx.paidSelectionOpenRef?.current?.phase === 'pending') ctx.paidSelectionOpenRef.current = null; return }
    if (ctx.paidSelectionOpenRef) ctx.paidSelectionOpenRef.current = { phase: 'fallback' }
    setGenerationTargetIdentity(ctx.generationGateRef, ctx.setSelectedProviderId, ctx.setSelectedTargetId, fallback.provider_id, fallback.id)
  }, [ctx.catalog, ctx.selectedProviderId])
  const selectWorkMode = useCallback(
    nextMode => {
      if (!MODES[nextMode]) return
      const target = targetForMode(ctx.catalog, ctx.selectedProviderId, nextMode) || (ctx.catalog || []).find(item => item.mode === nextMode && item.form_kind === 'directed')
      if (!target) return
      selectTarget(target.provider_id, target.id)
      ctx.setMode(nextMode)
    },
    [selectTarget, ctx.catalog, ctx.selectedProviderId]
  )
  useEffect(() => {
    ctx.setStatus(current => (current.tone === 'info' ? current : IDLE_STATUS))
  }, [ctx.recipeKey])
  return {
  catalogLoading, setCatalogLoading, fetchCatalog, healthSeqRef,
  targetUnavailable, selectedTarget, targetUsesSamplingState, targetIsCatalog,
  catalogRef, setCatalogDrafts, catalogKey, catalogPrompt,
  catalogMedia, updateCatalogDraft, setCatalogPrompt, catalogValue,
  setCatalogValue, setCatalogMedia, catalogArgs, catalogBlock,
  keyframesControl, catalogMaxFrame, shotLastFrame, catalogInvalidKeyframeIds: keyframeCheck.invalid, takeLength, setTakeLength,
  catalogSound, setCatalogSound, soundCheck, h3x, setH3x, continueOut, setContinueOut,
  outputBlock, submitIntervalMs, directedBlocker, generateDisabled,
  currentDraftKey, stashDraft, applyDraft, selectTarget,
  selectWorkMode
  };
}
