// Migrated declarations: original text and comments preserved.
import { normaliseRememberedJob, QUEUE_SCHEMA_VERSION, migrateQueue } from "../../../catalog/legacy-state-migration.js";
import { targetDescriptor } from "../../../catalog/descriptors.js";
import { FAILED, TERMINAL } from "../../util/constants.js";
import { basename } from "../../util/paths/is-url.js";


// Status compatibility helper.  The service reports title-case statuses
// ('Ready', 'Failed', 'Request Moderated', ...) while the studio ledger uses
// normalized lowercase ('queued', 'running', 'ready', 'failed', 'moderated',
// 'cancelled').  ONE helper maps legacy title-case values to the normalized
// form and passes normalized values through, and every status predicate goes
// through it — so a restored title-case job and a fresh normalized job are
// judged identically, and a terminal job never re-enters a poll loop.
const normalizeStatus = status => {
  const value = String(status || '').trim()
  if (!value) return ''
  const legacy = {
    Ready: 'ready',
    Failed: 'failed',
    Error: 'failed',
    Cancelled: 'cancelled',
    Canceled: 'cancelled',
    'Request Moderated': 'moderated',
    'Content Moderated': 'moderated',
    'Task not found': 'cancelled'
  }
  return legacy[value] || value.toLowerCase()
}
const isActive = job =>
  normalizeStatus(job && job.status) === 'ready'
    ? !Boolean(job && job.savedPath)
    : !TERMINAL.has(normalizeStatus(job && job.status))
// A live take the page counts as running or waiting work: a take whose cancel is kept but not settled (the backend's
// cancel_pending) will be cancelled and is neither, as its tile and its Jobs row read.
const countsAsLive = job => isActive(job) && !(job && job.cancelPending === true)
const isFailed = job => FAILED.has(normalizeStatus(job && job.status))
const outcomeFor = (status, savedPath) => {
  const value = normalizeStatus(status)
  if (value === 'ready') return savedPath ? 'ready' : 'saved_failed'
  if (value === 'moderated') return 'moderated'
  if (value === 'failed') return 'failed_remote'
  if (value === 'cancelled') return 'cancelled'
  return 'accepted'
}
const shootTakeOf = (labels, id) => (labels && id && typeof labels[id] === 'string' ? labels[id] : '')

/** Poll fast while a job is young, then back off — generations run for minutes. */
function pollCadence(ageMs) {
  if (ageMs < 60_000) return 5_000
  if (ageMs < 300_000) return 10_000
  return 20_000
}

/** A running clock for a job in flight — seconds tick, so the card reads as
 *  live rather than as a stale "4 min. ago". */
function elapsedClock(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const pad = value => String(value).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`
}

function ledgerSecondsToMilliseconds(value) {
  let seconds
  if (typeof value === 'number') seconds = value
  else if (typeof value === 'string' && value.trim()) seconds = Number(value.trim())
  else return null
  const milliseconds = seconds * 1000
  return Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds : null
}

function generationDurationMilliseconds(job) {
  const completed = ledgerSecondsToMilliseconds(job && job.completedAt)
  const started = ledgerSecondsToMilliseconds(job && (job.runningAt ?? job.queuedAt))
  if (completed === null || started === null || completed < started) return null
  return completed - started
}

function generationDurationLabel(job) {
  const duration = generationDurationMilliseconds(job)
  return duration === null ? '' : `Generated in ${elapsedClock(duration)}`
}

function canCancelJob(job) {
  if (!job || typeof job !== 'object' || typeof job.status !== 'string') return false
  const status = job.status.trim().toLowerCase()
  const studioJobId = typeof job.id === 'string' ? job.id : ''
  const providerJobId = typeof job.providerJobId === 'string' ? job.providerJobId : ''
  return (
    // A take whose cancel is kept but not settled was already stopped: there is nothing to stop again.
    job.cancelPending !== true &&
    studioJobId === studioJobId.trim() &&
    studioJobId.startsWith('studio:') &&
    Boolean(studioJobId.slice('studio:'.length).trim()) &&
    targetDescriptor(job.providerId, job.targetId)?.capabilities?.cancel === true &&
    providerJobId === providerJobId.trim() &&
    // Lane w46-a7 (VID-172): a take waiting in the backend's video line has no engine job yet; leaving the line cancels it.
    ((Boolean(providerJobId) && (status === 'queued' || status === 'running')) || (!providerJobId && status === 'waiting'))
  )
}

/** A quiet, stable label for a clip that has no file yet. Deliberately NOT the
 *  prompt: the card shows the prompt in full on its own line, and a title that
 *  repeats it verbatim reads like a placeholder nobody finished. The service's
 *  real filename takes over the moment it writes one. */
function jobTitle(filename, sequence) {
  return basename(String(filename || '').trim()) || `Clip ${sequence}`
}

export { QUEUE_SCHEMA_VERSION, canCancelJob, countsAsLive, elapsedClock, generationDurationLabel, generationDurationMilliseconds, isActive, isFailed, jobTitle, ledgerSecondsToMilliseconds, migrateQueue, normaliseRememberedJob, normalizeStatus, outcomeFor, pollCadence, shootTakeOf };
