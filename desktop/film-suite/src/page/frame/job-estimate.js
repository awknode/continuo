// Lane w24-rest (Deliver QC d): one estimate for a running job, read by the Jobs chip and the Render queue row.
// A job that reports its progress (an export) is timed by its own pace: total = elapsed / progress, the row's
// "about m:ss left" and the chip's "~total" then agree (Resolve's render queue: time remaining from the job's own
// progress). Without progress the typical length of its kind (median of finished runs) is the estimate.
export const PROGRESS_MIN = 0.05

export function leftMs(elapsedMs, progress) {
  const p = Number(progress)
  return Number.isFinite(p) && p > PROGRESS_MIN && p <= 1 && elapsedMs > 0 ? (elapsedMs * (1 - p)) / p : null
}

export function totalMs(elapsedMs, progress, typicalMs) {
  const left = leftMs(elapsedMs, progress)
  if (left !== null) return elapsedMs + left
  return typicalMs || null
}

// Lane w39-p2-detail2 (Deliver, artist's note 15): a time left is shown only once it is measured: the job's progress has
// moved in two consecutive polls. Before that the row shows the elapsed time. Once shown it never jumps back up (a stage
// that holds its percentage would otherwise grow the extrapolation): the shown value is the lowest so far.
// prev: what the last poll returned for this job (or null). Returns { p, moves, left } for the next poll; left is null
// while not measured yet.
export function steadyLeft(prev, progress, elapsedMs) {
  const p = Number(progress) || 0
  const moved = prev && p > prev.p
  const moves = prev ? (moved ? prev.moves + 1 : (prev.moves >= 2 ? prev.moves : 0)) : 0
  const est = moves >= 2 ? leftMs(elapsedMs, p) : null
  const left = est === null ? (prev && prev.left !== null && moves >= 2 ? prev.left : null) : prev && prev.left !== null ? Math.min(prev.left, est) : est
  return { p, moves, left }
}
