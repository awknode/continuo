// Migrated declarations: original text and comments preserved.
import { CONTINUATION_MAX_SECONDS, MAX_CONTINUATION_BYTES } from "../../shared/util/constants.js";
import { basename, formatBytes, parentPath } from "../../shared/util/paths/is-url.js";


function formatMediaAuditTime(value) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'time unavailable'
}

function continuationPreflightMessage(details) {
  const reasons = []
  const duration = Number(details && details.duration)
  const bytes = Number(details && details.bytes)
  if (duration > CONTINUATION_MAX_SECONDS) {
    reasons.push(`this take is ${Math.round(duration)} s; continuation caps at ${CONTINUATION_MAX_SECONDS} s`)
  }
  if (bytes > MAX_CONTINUATION_BYTES) {
    reasons.push(`this file is ${formatBytes(bytes)}; continuation caps at 50 MB`)
  }
  return reasons.length ? reasons.join(' and ') : ''
}

function continuationDestination(source) {
  const folder = parentPath(source)
  const stem = basename(source).replace(/\.[^.]+$/, '') || 'clip'
  return `${folder}\\${stem}-continuation-${Date.now()}.mp4`
}

function continuationRangesMatch(left, right) {
  if (!left || !right) return false
  const leftIn = Number.isInteger(left.inFrame) ? left.inFrame : left.in_frame
  const leftOut = Number.isInteger(left.outFrame) ? left.outFrame : left.out_frame
  const rightIn = Number.isInteger(right.inFrame) ? right.inFrame : right.in_frame
  const rightOut = Number.isInteger(right.outFrame) ? right.outFrame : right.out_frame
  return (
    Number.isInteger(leftIn) &&
    Number.isInteger(leftOut) &&
    leftIn === rightIn &&
    leftOut === rightOut &&
    Math.abs(Number(left.start) - Number(right.start)) < 1e-6 &&
    Math.abs(Number(left.end) - Number(right.end)) < 1e-6
  )
}

function releaseOwnedContinuationPrepare(ownerRef, token) {
  if (!token || token.released) return false
  token.released = true
  if (ownerRef?.current === token) ownerRef.current = null
  token.setBusy(false)
  return true
}

function invalidateContinuationPrepare(ownerRef) {
  const token = ownerRef?.current
  if (ownerRef) ownerRef.current = null
  releaseOwnedContinuationPrepare(ownerRef, token)
}

function invalidateContinuationEdit(ownerRef, editEpochRef) {
  const nextEpoch = (Number(editEpochRef?.current) || 0) + 1
  if (editEpochRef) editEpochRef.current = nextEpoch
  invalidateContinuationPrepare(ownerRef)
  return nextEpoch
}

async function executeOwnedContinuationPrepare(
  ownerRef,
  { key, isCurrent, setBusy, request, onFulfilled, onRejected }
) {
  releaseOwnedContinuationPrepare(ownerRef, ownerRef?.current)
  const token = {
    sequence: (Number(ownerRef?.sequence) || 0) + 1,
    key,
    setBusy,
    released: false
  }
  ownerRef.sequence = token.sequence
  ownerRef.current = token
  setBusy(true)

  const owns = () => ownerRef.current === token && isCurrent(key)

  let outcome
  try {
    outcome = { fulfilled: true, value: await request(owns) }
  } catch (error) {
    outcome = { fulfilled: false, error }
  }

  if (ownerRef.current !== token) return { status: 'stale' }
  if (!isCurrent(key)) {
    releaseOwnedContinuationPrepare(ownerRef, token)
    return { status: 'stale' }
  }

  releaseOwnedContinuationPrepare(ownerRef, token)
  if (outcome.fulfilled) {
    onFulfilled(outcome.value)
    return { status: 'fulfilled', value: outcome.value }
  }
  onRejected(outcome.error)
  return { status: 'rejected', error: outcome.error }
}

async function prepareOwnedContinuationForEnqueue(
  ownerRef,
  { entry, key, isCurrent, setBusy, probe, onProbed = () => {}, prepare, onFulfilled, onRejected, maxDuration, maxBytes }
) {
  return executeOwnedContinuationPrepare(ownerRef, {
    key,
    isCurrent,
    setBusy,
    request: async owns => {
      const payload = await probe(entry)
      const issue = {
        path: key.source,
        duration: Number(payload?.duration) || 0,
        bytes: Number(payload?.bytes) || 0
      }
      issue.exceedsLimits = issue.duration > Number(maxDuration) || issue.bytes > Number(maxBytes)
      if (!owns()) return { entry, issue }
      onProbed(issue)
      return { entry: await prepare(entry), issue }
    },
    onFulfilled,
    onRejected
  })
}

function continuationSubmissionHash(entry) {
  if (entry?.mode !== 'video_continuation') return null
  const source = String(entry?.args?.input_video || '').trim()
  if (/^(?:https?:\/\/|data:)/i.test(source)) return null
  const hash = typeof entry?.parent?.prepared_sha256 === 'string' ? entry.parent.prepared_sha256.trim() : ''
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error('The local continuation source is no longer byte-verified.')
  }
  return hash
}

function continuationPreparePlan(entry) {
  const source = String(entry?.args?.input_video || '').trim()
  const parentEntry = entry?.parent && typeof entry.parent === 'object' ? entry.parent : null
  const preparedPath = typeof parentEntry?.prepared_path === 'string' ? parentEntry.prepared_path.trim() : ''
  const preparedHash = typeof parentEntry?.prepared_sha256 === 'string' ? parentEntry.prepared_sha256.trim() : ''
  const selection =
    entry?.continuation_selection && typeof entry.continuation_selection === 'object'
      ? entry.continuation_selection
      : null
  const previousTrim = parentEntry?.trim && typeof parentEntry.trim === 'object' ? parentEntry.trim : null
  const trim = selection || previousTrim
  const selectionIn = Number.isInteger(selection?.inFrame) ? selection.inFrame : selection?.in_frame
  const selectionOut = Number.isInteger(selection?.outFrame) ? selection.outFrame : selection?.out_frame
  const preparedFrameCount = Number(parentEntry?.prepared_frame_count)
  const selectsWholePreparedClip = Boolean(
    selection &&
      Number.isInteger(preparedFrameCount) &&
      preparedFrameCount > 0 &&
      selectionIn === 0 &&
      selectionOut === preparedFrameCount - 1
  )
  return {
    source,
    parentEntry,
    trim,
    alreadyPrepared: Boolean(
      preparedPath &&
        /^[0-9a-f]{64}$/.test(preparedHash) &&
        preparedPath === source &&
        (!trim || selectsWholePreparedClip || (!selection && continuationRangesMatch(previousTrim, trim)))
    )
  }
}

function continuationParentAfterPrepare(parentEntry, source, preparedPath, trim, provenance = {}) {
  const current = parentEntry && typeof parentEntry === 'object' ? parentEntry : {}
  const rootJobId =
    typeof provenance.root_job_id === 'string' && provenance.root_job_id.trim()
      ? provenance.root_job_id.trim()
      : typeof current.job_id === 'string' && current.job_id.trim()
        ? current.job_id.trim()
        : ''
  const derivations = Array.isArray(provenance.derivations)
    ? provenance.derivations.map(item => ({ ...item, params: { ...(item?.params || {}) } }))
    : Array.isArray(current.derivations)
      ? current.derivations.map(item => ({ ...item, params: { ...(item?.params || {}) } }))
      : []
  const next = {
    method: 'continuation',
    source_path: source,
    prepared_path: preparedPath,
    trim
  }
  if (rootJobId) next.job_id = rootJobId
  if (typeof provenance.prepared_sha256 === 'string' && provenance.prepared_sha256) {
    next.prepared_sha256 = provenance.prepared_sha256
  }
  if (Number.isInteger(provenance.frame_count) && provenance.frame_count > 0) {
    next.prepared_frame_count = provenance.frame_count
  }
  if (derivations.length) next.derivations = derivations
  return next
}

export { continuationDestination, continuationParentAfterPrepare, continuationPreflightMessage, continuationPreparePlan, continuationRangesMatch, continuationSubmissionHash, executeOwnedContinuationPrepare, formatMediaAuditTime, invalidateContinuationEdit, invalidateContinuationPrepare, prepareOwnedContinuationForEnqueue, releaseOwnedContinuationPrepare };
