// Migrated declarations: original text and comments preserved.



/** Build the provider-neutral static-health request for the selected target. */
function generationHealthRequest(providerId, targetId) {
  return {
    path: '/generation/health',
    options: {
      method: 'POST',
      body: {
        provider_id: providerId,
        target_id: targetId
      }
    }
  }
}

/** Static health is fail-closed: missing, loading, or non-ready blocks Generate. */
function generationHealthMatches(health, providerId, targetId) {
  return Boolean(
    health && health.provider_id === providerId && health.target_id === targetId
  )
}

function generationHealthBlocks(health, providerId, targetId) {
  return !generationHealthMatches(health, providerId, targetId) || health.state !== 'ready_static'
}

function generationHealthReasonLabel(reasonCode) {
  const labels = {
    unreachable: 'Provider unavailable',
    unverified_runtime: 'Runtime not verified',
    missing_node: 'Required node missing',
    incompatible_node_schema: 'Provider input schema is incompatible',
    missing_model: 'Required model missing',
    workflow_drift: 'Setup check failed',
    auth_required: 'No access key set up',
    invalid_request: 'Generation request is invalid',
    unknown: 'Check unavailable'
  }
  return labels[reasonCode] || 'Check unavailable'
}

// A pinned local model whose engine changed a part it needs: name the part
// (node · input) so the artist knows what the update broke.
const ENGINE_PART = /^[A-Za-z0-9_][A-Za-z0-9_.+-]{0,79}$/

// w39-p2-tester item 2: the backend names why the local engine is unreachable ("No ComfyUI answers at 127.0.0.1:8188
// or 127.0.0.1:8000"). Shown whole; only plain text of bounded length is taken.
const ENGINE_REASON = /^No ComfyUI answers at [0-9A-Za-z.:\[\]-]+(?: or [0-9A-Za-z.:\[\]-]+)*$|^FILM_SUITE_COMFY_URL is not a valid address$|^ComfyUI at [0-9A-Za-z.:\[\]-]+ answers; this model's check failed$/

function generationHealthLabel(health, targetUsesSamplingState, providerId, targetId) {
  if (!generationHealthMatches(health, providerId, targetId)) return 'Checking…'
  if (health.state === 'ready_static') return 'Ready'
  if (health.reason_code === 'unreachable' && typeof health.reason === 'string' && health.reason.length <= 160 && ENGINE_REASON.test(health.reason)) return health.reason
  const part = typeof health.reason_detail === 'string' && ENGINE_PART.test(health.reason_detail) ? health.reason_detail : ''
  if (part && (health.reason_code === 'incompatible_node_schema' || health.reason_code === 'missing_node')) {
    return `Engine update changed ${part.replace('.', ' · ')}`
  }
  return generationHealthReasonLabel(health.reason_code)
}

// Ready on an engine version nobody tested with this model yet: one quiet line.
function generationRuntimeNote(health, providerId, targetId) {
  if (!generationHealthMatches(health, providerId, targetId) || health.state !== 'ready_static' || health.runtime_tested !== false) return ''
  const version = health.runtime && typeof health.runtime.comfyui_version === 'string' ? health.runtime.comfyui_version : ''
  return /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/.test(version)
    ? `Engine version ${version} is untested with this model. The first take checks it.`
    : 'This engine version is not tested with this model. The first take checks it.'
}

function generationHealthTone(health, providerId, targetId) {
  if (!generationHealthMatches(health, providerId, targetId)) return 'muted'
  return health.state === 'ready_static' ? 'good' : 'bad'
}

function entryGenerationBlocked(entry, gate) {
  return (
    !entry ||
    !gate ||
    entry.providerId !== gate.providerId ||
    entry.targetId !== gate.targetId ||
    generationHealthBlocks(gate.health, gate.providerId, gate.targetId)
  )
}

function generationHealthRetryable(payload) {
  return Boolean(
    payload &&
      [
        'unreachable',
        'unverified_runtime',
        'missing_node',
        'incompatible_node_schema',
        'missing_model',
        'workflow_drift',
        'unknown'
      ].includes(payload.reason_code)
  )
}

function writeGenerationGate(gateRef, providerId, targetId, health, forceEpoch = false) {
  const previous = gateRef && gateRef.current ? gateRef.current : null
  const previousEpoch = Number(previous && previous.epoch) || 0
  const previousHealth = previous && previous.health ? previous.health : null
  const previousHealthKey = previousHealth
    ? `${previousHealth.provider_id || ''}\u0000${previousHealth.target_id || ''}\u0000${previousHealth.state || ''}\u0000${previousHealth.reason_code || ''}`
    : ''
  const nextHealthKey = health
    ? `${health.provider_id || ''}\u0000${health.target_id || ''}\u0000${health.state || ''}\u0000${health.reason_code || ''}`
    : ''
  const gateChanged = Boolean(
    forceEpoch ||
      !previous ||
      previous.providerId !== providerId ||
      previous.targetId !== targetId ||
      previousHealthKey !== nextHealthKey
  )
  const next = {
    providerId,
    targetId,
    health,
    epoch: previousEpoch + (gateChanged ? 1 : 0)
  }
  gateRef.current = next
  return next
}

function commitGenerationHealth(gateRef, providerId, targetId, health, expectedEpoch) {
  const gate = gateRef && gateRef.current ? gateRef.current : null
  if (
    !gate ||
    gate.providerId !== providerId ||
    gate.targetId !== targetId ||
    Number(gate.epoch) !== Number(expectedEpoch)
  ) return false
  writeGenerationGate(gateRef, providerId, targetId, health)
  return true
}

function generationGateEpoch(gateRef) {
  return Number(gateRef && gateRef.current && gateRef.current.epoch) || 0
}

function generationGateChanged(gateRef, epoch) {
  return !gateRef.current || generationGateEpoch(gateRef) !== Number(epoch)
}

function setGenerationTargetIdentity(
  gateRef,
  setProviderId,
  setTargetId,
  providerId,
  targetId
) {
  writeGenerationGate(gateRef, providerId, targetId, null, true)
  setProviderId(providerId)
  setTargetId(targetId)
}

function generationHealthQueueDisposition(payload, now) {
  if (!generationHealthRetryable(payload)) return null
  return {
    requeue: true,
    terminal: false,
    retryAt: Number(now) + 30_000,
    message: generationHealthReasonLabel(payload.reason_code)
  }
}

function generationHealthRetryPending(now, retryAt) {
  return Number(now) < Number(retryAt)
}

export { commitGenerationHealth, entryGenerationBlocked, generationGateChanged, generationGateEpoch, generationHealthBlocks, generationHealthLabel, generationHealthMatches, generationHealthQueueDisposition, generationHealthReasonLabel, generationHealthRequest, generationHealthRetryPending, generationHealthRetryable, generationHealthTone, generationRuntimeNote, setGenerationTargetIdentity, writeGenerationGate };
