// Historical persisted-state migration. Model names are allowed ONLY here.
import { outcomeFor } from "../shared/api/jobs/normalize-status.js";
// Migrated declarations: original text and comments preserved.



// Provider/target identity.  Legacy state and jobs carry no identity and are
// derived to FLUX; versioned items keep theirs and are never silently
// downgraded to a FLUX form.
const FLUX_PROVIDER_ID = 'flux3-managed'
const FLUX_TARGET_ID = 'text-to-video'
const FLUX_TARGET_BY_MODE = Object.freeze({
  text_to_video: 'text-to-video',
  image_to_video: 'image-to-video',
  keyframes_to_video: 'keyframes-to-video',
  video_continuation: 'video-continuation'
})
const fluxTargetForMode = mode => FLUX_TARGET_BY_MODE[mode] || FLUX_TARGET_ID

const restoredNoRowFlux = job =>
  Boolean(job && job.providerId === FLUX_PROVIDER_ID && !job.rowContract && job.restoredNoRowFlux)

/** Pure derivation: only truly absent provider/target identity means legacy FLUX. */
const deriveProviderTarget = item => {
  const job = item || {}
  if (generationIdentityState(job) === 'absent') {
    return { providerId: FLUX_PROVIDER_ID, targetId: FLUX_TARGET_ID }
  }
  return { providerId: job.providerId, targetId: job.targetId }
}

/** Classify persisted generation identity without conflating absence and corruption. */
const generationIdentityState = item => {
  const job = item && typeof item === 'object' ? item : {}
  const hasProviderField = Object.prototype.hasOwnProperty.call(job, 'providerId')
  const hasTargetField = Object.prototype.hasOwnProperty.call(job, 'targetId')
  if (!hasProviderField && !hasTargetField) return 'absent'
  const providerValid = typeof job.providerId === 'string' && job.providerId.trim().length > 0
  const targetValid = typeof job.targetId === 'string' && job.targetId.trim().length > 0
  return providerValid && targetValid ? 'complete' : 'malformed'
}

const generationSubmissionContract = item => {
  const job = item || {}
  const identityState = generationIdentityState(job)
  if (identityState === 'malformed') {
    throw new Error('Saved generation identity is incomplete. Review or discard this waiting item.')
  }
  if (job.rowContract === 4) return 'studio_versioned'
  return identityState === 'complete' && job.providerId !== FLUX_PROVIDER_ID
    ? 'studio_versioned'
    : 'legacy_flux'
}


const normaliseRememberedJob = job => {
  if (generationIdentityState(job) === 'malformed') {
    return {
      ...job,
      status: 'Error',
      message: 'Saved generation identity is incomplete.',
      tidiedMessage: 'Saved generation identity is incomplete.',
      outcome: 'rejected_local'
    }
  }
  if (job && job.outcome) {
    if (!job.rowContract && job.providerId === FLUX_PROVIDER_ID) {
      return {
        ...job,
        restoredNoRowFlux: true,
        originContextKey: job.originContextKey || 'no-project'
      }
    }
    return job
  }
  const identity = deriveProviderTarget(job)
  const normalised = { ...job, ...identity }
  if (normalised.providerId !== FLUX_PROVIDER_ID && !normalised.rowContract) {
    normalised.rowContract = 3
  }
  // A legacy FLUX item interrupted after dispatch is restored as
  // submission_unknown and is never auto-retried because the legacy endpoint
  // is not idempotent. Accepted no-row jobs remain in the global no-project
  // state and poll historically until terminal.
  if (
    identity.providerId === FLUX_PROVIDER_ID &&
    normalised.status &&
    !normalised.savedPath &&
    !normalised.outcome
  ) {
    return {
      ...normalised,
      status: 'Error',
      outcome: 'submission_unknown',
      restoredNoRowFlux: true,
      originContextKey: normalised.originContextKey || 'no-project'
    }
  }
  if (identity.providerId === FLUX_PROVIDER_ID && !normalised.rowContract) {
    return { ...normalised, restoredNoRowFlux: true, originContextKey: normalised.originContextKey || 'no-project' }
  }
  return { ...normalised, outcome: outcomeFor(normalised.status, normalised.savedPath) }
}
const QUEUE_SCHEMA_VERSION = 2

/**
 * Pure queue migration.  On the first upgraded mount any existing pending or
 * outgoing item is held and cannot auto-drain until the artist explicitly
 * reviews and resumes or discards it.  Legacy entries without identity derive
 * FLUX; a versioned entry is never reinterpreted as FLUX.  The legacy endpoint
 * is not idempotent, so an interrupted legacy FLUX item is never auto-retried.
 */
const migrateQueue = saved => {
  const raw = (saved && typeof saved === 'object' ? saved : {})
  const previousVersion = Number(raw.queueSchemaVersion) || 0
  const upgraded = previousVersion < QUEUE_SCHEMA_VERSION
  const rawPending = Array.isArray(raw.pending) ? raw.pending : []
  const normalisedPending = rawPending.map(entry => {
    if (entry && entry.providerId && entry.targetId) return entry
    if (!entry || (!entry.providerId && !entry.targetId)) {
      const identity = deriveProviderTarget(entry)
      return { ...entry, ...identity }
    }
    return entry
  })
  const malformedPending = normalisedPending.filter(entry => generationIdentityState(entry) === 'malformed')
  const pending = normalisedPending.filter(entry => generationIdentityState(entry) !== 'malformed')
  const rawOutgoing = raw.outgoing && typeof raw.outgoing === 'object' ? raw.outgoing : null
  // The in-flight entry's identity is normalized the same way pending/jobs
  // are: a raw legacy outgoing (no providerId) must be recognisable as FLUX
  // so the never-auto-retry invariant applies to it too.
  const outgoing = rawOutgoing ? { ...rawOutgoing, ...deriveProviderTarget(rawOutgoing) } : null
  const persistedHeld = Array.isArray(raw.heldQueue) ? raw.heldQueue : []
  let heldQueue = [...persistedHeld, ...malformedPending]
  if (upgraded && (rawPending.length || rawOutgoing)) {
    // Legacy held entries stay byte-for-byte unchanged; only an intentional
    // resume may create a new V4 copy with current context ownership.
    heldQueue = [...rawPending, ...(rawOutgoing ? [rawOutgoing] : [])]
  }
  // A mid-dispatch entry restored on a non-upgraded reload: versioned entries
  // are re-queued at the head so they retry with the same clientRequestId.
  // A legacy FLUX entry is never auto-retried (the legacy endpoint is not
  // idempotent), so it is held for an explicit artist decision instead.
  let restoredOutgoing = upgraded ? null : outgoing
  if (
    restoredOutgoing &&
    (restoredOutgoing.providerId === FLUX_PROVIDER_ID ||
      generationIdentityState(restoredOutgoing) === 'malformed')
  ) {
    heldQueue = [...heldQueue, restoredOutgoing]
    restoredOutgoing = null
  }
  return {
    queueSchemaVersion: QUEUE_SCHEMA_VERSION,
    upgraded,
    pending: upgraded ? [] : restoredOutgoing ? [restoredOutgoing, ...pending] : pending,
    // The in-flight slot is always cleared on restore: a versioned entry is
    // re-queued at the head, a legacy entry is held, so nothing should render
    // as a stuck "Submitting" row.
    outgoing: null,
    heldQueue,
    jobs: Array.isArray(raw.jobs)
      ? raw.jobs.map(job => {
          if (job && (job.providerId || job.targetId)) return job
          if (!job) return job
          const identity = deriveProviderTarget(job)
          return { ...job, ...identity }
        })
      : []
  }
}


// Lane w11-video item 1 (M-18): a paid model is never the default. With no stored selection (fresh Video page,
// Use in Shoot into an empty Shoot, a fresh project whose backend default still names the legacy FLUX target and
// that never held work) the selection stays empty and the Shoot picks the first local catalog target once the
// catalog is there (defaultGenerationTarget in descriptors.js). A stored choice the artist made is kept.
// Lane w11-fixa (renderer-lifecycle): a state stored before provider ids existed (no selectedProviderId) was FLUX work;
// it is the same legacy default as an explicit FLUX id, so it keeps FLUX when it holds work and is a fresh page when not.
const untouchedLegacyDefault = saved => (saved.selectedProviderId === FLUX_PROVIDER_ID || saved.selectedProviderId === undefined) &&
  !(Array.isArray(saved.jobs) && saved.jobs.length) && !(Array.isArray(saved.pending) && saved.pending.length) && !saved.outgoing &&
  !(Array.isArray(saved.heldQueue) && saved.heldQueue.length) && !(saved.drafts && typeof saved.drafts === 'object' && Object.keys(saved.drafts).length) &&
  !(typeof saved.prompt === 'string' && saved.prompt.trim()) && !(typeof saved.image === 'string' && saved.image) &&
  !(Array.isArray(saved.keyframes) && saved.keyframes.some(row => row && row.source))
// Lane p5-vid (VID-020, charter Video decision 2): paid video targets are not offered. A shot stored on FLUX 3
// (Nous Portal) or Wan 3.0 (GMI Cloud) whose provider the catalog no longer lists opens on the local default
// (use-shoot-catalog, paidSelectionFallback) and is not saved for that alone; its takes stay listed under their
// historical provider label.
const PAID_VIDEO_PROVIDER_IDS = Object.freeze([FLUX_PROVIDER_ID, 'gmi-cloud'])
const isPaidVideoProvider = providerId => PAID_VIDEO_PROVIDER_IDS.includes(providerId)
/** The local default for a stored paid selection the catalog does not offer; null when the selection stands. */
const paidSelectionFallback = (catalog, providerId, pickDefault) => {
  if (!Array.isArray(catalog) || !isPaidVideoProvider(providerId) || catalog.some(target => target && target.provider_id === providerId)) return null
  return pickDefault(catalog) || null
}
const initialGenerationSelection = saved => {
  if (untouchedLegacyDefault(saved)) return { providerId: '', targetId: '' }
  if (saved.selectedProviderId !== undefined && (typeof saved.selectedProviderId !== 'string' || !saved.selectedProviderId)) return { providerId: '', targetId: '' }
  const providerId = saved.selectedProviderId === undefined ? FLUX_PROVIDER_ID : saved.selectedProviderId
  const mode = saved.mode || 'text_to_video'
  return { providerId, targetId: providerId === FLUX_PROVIDER_ID ? fluxTargetForMode(mode) : typeof saved.selectedTargetId === 'string' ? saved.selectedTargetId : FLUX_TARGET_ID }
}
const legacyDraftKind = draft => draft?.kind === 'flux' ? 'directed' : draft?.kind === 'h3' ? 'sampling' : ''
const persistedDraftKind = binding => binding === 'directed_v1' ? 'flux' : 'h3'
// Owner decision (the design notes, lane w10-video item 1): the local provider reads "Local". Rows stored
// before that carry the old artist label "This PC"; they are shown with the current word (the stored row is not rewritten).
const LEGACY_PROVIDER_LABELS = { 'This PC': 'Local' }
const currentProviderLabel = label => (typeof label === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_PROVIDER_LABELS, label) ? LEGACY_PROVIDER_LABELS[label] : label)
const historicalProviderLabel = providerId => ({ 'comfyui-local': 'Local', 'flux3-managed': 'Nous Portal', 'gmi-cloud': 'GMI Cloud' })[providerId] || providerId || 'Provider'
const historicalTargetLabel = entry => entry?.providerId === FLUX_PROVIDER_ID || !entry?.providerId ? 'FLUX 3' : entry?.targetLabel || (entry?.providerId === 'comfyui-local' ? 'ComfyUI' : historicalProviderLabel(entry?.providerId))
function historicalModelDisplayName(targetId) {
  const id = String(targetId || '')
  if (!id) return ''
  if (/^minimax-h3/i.test(id)) return 'MiniMax H3'
  if (/^krea2-turbo/i.test(id)) return 'Krea 2 Turbo'
  if (/^krea2-raw/i.test(id)) return 'Krea 2 Raw'
  if (/^flux3|^flux-3|flux/i.test(id)) return 'FLUX 3'
  return 'Video model'
}

const historicalSubmissionKind = 'legacy_flux'
const isLegacyProvider = providerId => providerId === FLUX_PROVIDER_ID
export { paidSelectionFallback, isPaidVideoProvider, PAID_VIDEO_PROVIDER_IDS, currentProviderLabel, FLUX_PROVIDER_ID as HISTORICAL_PROVIDER_ID, FLUX_TARGET_ID as HISTORICAL_TARGET_ID, FLUX_TARGET_BY_MODE, fluxTargetForMode, restoredNoRowFlux, deriveProviderTarget, generationIdentityState, generationSubmissionContract, normaliseRememberedJob, QUEUE_SCHEMA_VERSION, migrateQueue, initialGenerationSelection, legacyDraftKind, persistedDraftKind, historicalProviderLabel, historicalTargetLabel, historicalSubmissionKind, isLegacyProvider, historicalModelDisplayName };
