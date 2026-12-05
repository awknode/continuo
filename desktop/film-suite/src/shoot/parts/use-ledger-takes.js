// Lane w24-rest (VID-030/VID-035): a take of this project the page did not send (Hermes' continuo_video_submit, another
// window) is a take of the Video page too: it shows, plays, compares and is kept like the page's own. The Jobs list
// (/jobs/list, the cache this view already reads) names it; the page adopts it as a Contract-4 job of the project and
// reads it once through /poll, which answers its published file. Adopted: every take Hermes sent, and any take Media
// opens here. Reference: Resolve / Premiere bins show every clip of the project regardless of who rendered it.
import { useEffect, useRef } from "../../shared/util/react.js";

const TAKE_ID = /^studio:[0-9a-f-]{8,64}$/

function ledgerTakeJob(row, catalog, projectId) {
  const target = (catalog || []).find(item => item && item.id === row.targetId)
  if (!target || !target.provider_id) return null
  const at = Number(row.createdAt) || Date.now()
  const entry = { providerId: target.provider_id, targetId: row.targetId, targetLabel: target.label || '', rowContract: 4, expectedProjectId: projectId, args: { prompt: row.label || '' } }
  return { id: row.jobId, entry, mode: '', name: row.resultName || row.label || 'Take', prompt: row.label || '', startedAt: at, providerId: entry.providerId, targetId: entry.targetId,
    rowContract: 4, expectedProjectId: projectId, originContextKey: projectId ? `project:${projectId}` : 'no-project', saveTo: '', status: row.state === 'done' ? 'ready' : 'running', savedPath: '', by: row.by || 'artist', fromLedger: true }
}

function useLedgerTakes(wb, listedJobs, projectId, focusId) {
  const askedRef = useRef(new Set())
  useEffect(() => {
    if (!wb.catalog || !wb.catalog.length) return
    const held = new Set((wb.jobsRef.current || []).map(job => job && job.id))
    const adopt = []
    for (const row of listedJobs) {
      if (!row || row.module !== 'shoot' || !TAKE_ID.test(String(row.jobId)) || held.has(row.jobId) || askedRef.current.has(row.jobId)) continue
      if (row.state !== 'done' && row.state !== 'running' && row.state !== 'queued') continue
      if (row.by !== 'hermes' && row.jobId !== focusId) continue
      const job = ledgerTakeJob(row, wb.catalog, projectId)
      if (job) adopt.push(job)
    }
    if (!adopt.length) return
    for (const job of adopt) askedRef.current.add(job.id)
    // The poll below reads jobsRef before React renders the adopted jobs: hold them there now, so the poll's answer
    // updates the adopted job instead of adding it a second time (duplicate key, take shown twice).
    wb.jobsRef.current = [...(wb.jobsRef.current || []), ...adopt.filter(job => !(wb.jobsRef.current || []).some(item => item && item.id === job.id))]
    wb.setJobs(current => [...current, ...adopt.filter(job => !current.some(item => item.id === job.id))].sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0)))
    for (const job of adopt) void wb.pollJob(job)
  }, [listedJobs, wb.catalog, projectId, focusId])
}

export { ledgerTakeJob, useLedgerTakes }
