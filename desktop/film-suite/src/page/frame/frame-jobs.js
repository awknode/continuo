// Jobs of every kind for the frame bar (R2, right end) and its popover.
// Image and Video (Shoot) come from POST /jobs/list (the backend ledger). Kinds the
// ledger does not hold report here while they run in this window: the Cut's export
// (Deliver) and the Audio analysis. One list, one order: failures first.
import { elapsedClock } from "../../shared/api/jobs/normalize-status.js";
import { rest } from "../../shared/api/runtime.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { atom, useQuery } from "@hermes/plugin-sdk";

// { [key]: { key, module: 'export' | 'music', jobId, state, label, startedAt, finishedAt, error, progress, cancel } }
const $frameJobs = atom({})
const FRAME_JOB_KEEP = 8

function putFrameJob(entry) {
  const all = { ...$frameJobs.get(), [entry.key]: entry }
  // Keep the newest finished ones only.
  const done = Object.values(all).filter(j => j.state !== 'running' && j.state !== 'queued').sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0))
  for (const old of done.slice(FRAME_JOB_KEEP)) delete all[old.key]
  $frameJobs.set(all)
}

// Audio analysis (one call, no backend job record): wraps the request it reports.
async function frameJob(module, label, run) {
  const key = module + ':' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const startedAt = Date.now()
  putFrameJob({ key, module, jobId: key, state: 'running', label, startedAt, finishedAt: null, error: null, progress: null, cancel: null })
  try {
    const result = await run()
    const failed = result && result.error
    putFrameJob({ key, module, jobId: key, state: failed ? 'failed' : 'done', label, startedAt, finishedAt: Date.now(), error: failed ? String(result.error.message || result.error) : null, progress: null, cancel: null })
    return result
  } catch (error) {
    putFrameJob({ key, module, jobId: key, state: 'failed', label, startedAt, finishedAt: Date.now(), error: String((error && error.message) || error), progress: null, cancel: null })
    throw error
  }
}

const EXPORT_STATE = { waiting: 'queued', running: 'running', done: 'done', failed: 'failed', cancelled: 'cancelled' }
const EXPORT_KIND = { film: 'Film', fcpxml: 'FCPXML', fcp7: 'FCP7', edl: 'EDL', otio: 'OTIO' }
// The Deliver sheet's export job (studio.timeline-export-job/1 snapshot) as a frame job.
function reportExportJob(job, cancel) {
  if (!job || typeof job.job_id !== 'string') return
  const key = 'export:' + job.job_id
  const prev = $frameJobs.get()[key]
  const state = EXPORT_STATE[job.state] || 'running'
  const startedAt = prev ? prev.startedAt : Date.now() - (Number(job.elapsed_ms) || 0)
  const active = state === 'running' || state === 'queued'
  putFrameJob({ key, module: 'export', jobId: job.job_id, state, label: `Export ${EXPORT_KIND[job.kind] || ''}`.trim(), startedAt,
    finishedAt: active ? null : (prev && prev.finishedAt) || Date.now(), error: job.error ? String(job.error.message || job.error.code || 'failed') : null,
    progress: typeof job.progress === 'number' ? job.progress : null, cancel: active && typeof cancel === 'function' ? cancel : null })
}

// Read-only VRAM line: GET /system/gpu (nvidia-smi, cached 2 s by the backend), while the popover is open.
function useGpu(open) {
  return useQuery({
    queryKey: ['film-suite', 'gpu'],
    queryFn: async () => {
      const payload = await rest('/system/gpu', { method: 'GET', timeoutMs: 8_000 })
      if (!payload || payload.schema !== 'studio.gpu-status/1') throw new Error('unavailable')
      return payload
    },
    refetchInterval: open ? 2_000 : false,
    enabled: Boolean(rest) && open,
    retry: false
  })
}

function gpuLine(payload) {
  if (!payload || payload.available !== true || !Array.isArray(payload.gpus) || !payload.gpus.length) return null
  const gb = mb => (mb / 1024).toFixed(1)
  return payload.gpus.map(g => ({ name: g.name, text: `${gb(g.memory_used_mb)} / ${gb(g.memory_total_mb)} GB`, used: g.memory_used_mb, total: g.memory_total_mb }))
}

function useClock(active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

// Typical length of a kind: the median of its finished runs with both times (measured, never made up).
function estimateMs(jobs, module) {
  const d = jobs.filter(j => j.module === module && j.state === 'done' && j.startedAt && j.finishedAt && j.finishedAt > j.startedAt).map(j => j.finishedAt - j.startedAt).sort((a, b) => a - b)
  return d.length ? d[Math.floor(d.length / 2)] : null
}

// Lane w25-imgfix item 1 (IMG-212, seen in the window: chip "0:08 / ~0:00" while the Image pane said "about 22 s"): one
// estimate for an Image run, read by the pane's run line, the Jobs chip and the running tile. Rendered runs only: an
// imported picture (target filmsuite-import-v1) has no run time and pulled the median to 0.
const IMAGE_IMPORT_TARGET_ID = 'filmsuite-import-v1'
function kindEstimateMs(jobs, module) {
  const ms = estimateMs(module === 'image' ? jobs.filter(j => j.targetId !== IMAGE_IMPORT_TARGET_ID) : jobs, module)
  return ms && ms >= 1000 ? ms : null
}

const clock = ms => elapsedClock(Math.max(0, ms))

// lane p5c-frm (frame decision 3): Dismiss / Clear failed. A failure the backend lists goes through POST /jobs/dismiss
// (the same route as Hermes' continuo_jobs_dismiss; the list then leaves it out). A failure only this window holds
// (Export, Audio analysis, a refused take Video keeps as its own card) is left out here, for this window.
const $frameDismissed = atom(new Set())
const LOCAL_FAILURE = job => job.module === 'export' || job.module === 'music' || String(job.jobId).startsWith('local-')

async function dismissFailedJobs(ownerScope, failed) {
  const local = failed.filter(LOCAL_FAILURE)
  const listed = failed.filter(job => !LOCAL_FAILURE(job)).map(job => job.jobId)
  if (local.length) {
    const next = new Set($frameDismissed.get())
    for (const job of local) next.add(job.module + ':' + job.jobId)
    $frameDismissed.set(next)
  }
  if (!listed.length) return { ok: true, reason_code: null, dismissed: [] }
  try {
    const out = await rest('/jobs/dismiss', { method: 'POST', body: { owner_scope: ownerScope, job_ids: listed }, timeoutMs: 15_000 })
    return out && typeof out === 'object' ? out : { ok: false, reason_code: 'jobs_unavailable' }
  } catch (error) {
    return { ok: false, reason_code: 'jobs_unavailable', message: String((error && error.message) || error) }
  }
}

const notDismissedHere = (jobs, dismissed) => (dismissed && dismissed.size ? jobs.filter(job => !dismissed.has(job.module + ':' + job.jobId)) : jobs)

// lane p12-shlb (GEM-054, owner answer 5): a failed Media job tile asks the frame for the same one remedy as its
// Jobs row; the frame bar owns Project settings and the page switch, so it runs the request (same action, same result).
const $jobRemedyRequest = atom(null)
let jobRemedySeq = 0
function requestJobRemedy(kind, job) { jobRemedySeq += 1; $jobRemedyRequest.set({ kind, job, seq: jobRemedySeq }) }

export { $jobRemedyRequest, requestJobRemedy };
export { $frameDismissed, $frameJobs, clock, dismissFailedJobs, estimateMs, frameJob, kindEstimateMs, gpuLine, notDismissedHere, putFrameJob, reportExportJob, useClock, useGpu };
