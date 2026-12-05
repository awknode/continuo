// Migrated declarations: original text and comments preserved.
import { HISTORICAL_PROVIDER_ID, restoredNoRowFlux, historicalSubmissionKind } from "../../../catalog/legacy-state-migration.js";
import { generationSubmissionContract } from "../../../catalog/targets/derive-provider-target.js";


function pollRequestBody(jobOrId, target, providerId, targetId) {
  const job =
    jobOrId && typeof jobOrId === 'object'
      ? jobOrId
      : { id: jobOrId, saveTo: target, providerId, targetId }
  const id = job.id
  if (job.rowContract === 4) {
    return { id, expected_project_id: job.expectedProjectId ?? null }
  }
  if (restoredNoRowFlux(job)) {
    // Historical saveTo remains on the object for display, but is not sent.
    // Restored no-row FLUX jobs stay in the global no-project state and poll historically until terminal.
    return { id }
  }
  const submissionContract = generationSubmissionContract(job)
  if (job.rowContract === 3 || submissionContract === historicalSubmissionKind) {
    const body = { id: job.id, save_to: job.saveTo || target || '' }
    if (job.providerId && job.providerId !== HISTORICAL_PROVIDER_ID) {
      body.provider_id = job.providerId
      body.target_id = job.targetId || targetId || ''
    }
    return body
  }
  return { id: job.id, expected_project_id: job.expectedProjectId ?? null }
}

function cancelRequestBody(job) {
  if (!job || typeof job.id !== 'string' || !job.id.trim()) return null
  if (job.rowContract === 4) {
    return { id: job.id, expected_project_id: job.expectedProjectId ?? null }
  }
  if (job.rowContract === 3) return { id: job.id }
  // no-row cancel is unsupported; there is deliberately no fallback body.
  return null
}

/** A submission holding for its rate-limit slot. Same shape language as a job
 *  card so the list reads as one timeline. */
/** Service errors are written for a model: several sentences, a job id, and
 *  instructions to poll it. The footer is two short lines wide, so keep the
 *  first sentence and drop the ids no human can act on. */
function receiptFields(payload) {
  const body = payload && typeof payload === 'object' ? payload : {}
  const details = body.details && typeof body.details === 'object' ? body.details : {}
  const first = (...values) => values.find(value => value !== undefined && value !== null) ?? null
  const fallbackStatus = String(body.error || '').match(/\bHTTP\s+(\d{3})\b/i)
  return {
    submitHttpStatus: first(
      body.http_status,
      body.status_code,
      details.http_status,
      details.status_code,
      fallbackStatus ? Number(fallbackStatus[1]) : null
    ),
    providerRetryAfter: first(body.retry_after, details.retry_after, details.retryAfter),
    // Finite human text the backend writes for a failed row (GMI: credit gate,
    // tidied GMI error). details.requested holds path HMACs: never shown.
    reasonText: typeof body.reason_text === 'string' && body.reason_text ? body.reason_text : null,
    requestedBasename: first(details.requested_basename, details.requestedBasename),
    providerJobId: first(details.provider_job_id, details.providerJobId),
    queuedAt: first(details.queued_at, details.queuedAt),
    runningAt: first(details.running_at, details.runningAt),
    completedAt: first(details.completed_at, details.completedAt),
    rawVendorDetail: first(
      body.raw_vendor_detail,
      body.error && Object.keys(details).length ? details : null,
      body.error,
      body.result
    )
  }
}

function tidyError(text) {
  const first = String(text || '')
    .replace(/\bbfl_[\w-]+/gi, 'the running job')
    .split(/(?<=[.!?])\s+/)[0]
    .trim()
  if (!first) return 'Generation request was refused.'
  return first.length > 120 ? `${first.slice(0, 119).trimEnd()}…` : first
}

export { cancelRequestBody, pollRequestBody, receiptFields, tidyError };
