// Video page, Take and History tabs (lane w3-video, board E12): the shown take's recipe and its
// actions. Kept and rating are the Media marks of the take (POST /media/marks/write, the agent's
// continuo_media_marks_write); Finish… makes a NEW take from a finished local MiniMax H3 take
// (POST /generation/take/finish, the agent's continuo_take_finish: latent upscale LBH to 1.5 MP
// and/or RIFE 48 fps); the camera field sets the next take's camera (closed vocabulary).
import { useMediaMarks, writeMediaMarks } from "../../media/feed/media-marks.js";
import { buildGenerationPayload, projectRefForContext, versionedOutputDestination } from "../../project/context/project-state-keys.js";
import { rest } from "../../shared/api/runtime.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { cryptoRandomId } from "../../shared/util/paths/is-url.js";
import { useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { HISTORY_ROW_CSS, HistoryRow } from "../../shared/ui/components/history-row.js";
import { EmptyWell } from "../../shared/ui/components/empty-well.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FshReview } from "../review/take-review.js";
import { FSH_SYNC_CSS, FshTakeSync } from "./take-sync.js";
import { FSH_UPSCALE_CSS, FshUpscaleBox } from "./take-upscale.js";
import { FimKeepToggle } from "../../image/components/fim-model-header.js";
import { SEL } from "../../timeline/view/sel-look.js";
import { requestContext } from "../../project/context/request-context.js";

// Which takes can be finished, and by which operation, is catalog data (finish_operation on the
// target that made the take); the page names no model or provider.
const finishOperationOf = (catalog, job) => {
  if (!job || !Array.isArray(catalog)) return ''
  const target = catalog.find(t => t && t.provider_id === job.providerId && t.id === job.targetId)
  return target && typeof target.finish_operation === 'string' ? target.finish_operation : ''
}

/** Can this take be finished? A done take whose target names a finish operation, with its continuation data (the backend needs the sidecar). */
function finishOffered(job, catalog) {
  return Boolean(job && job.savedPath && job.mctxState === 'paired' && finishOperationOf(catalog, job))
}

/** Kept flag and 1-5 stars, written as the take's Media marks. */
function FshTakeMarks({ scope, id }) {
  const marks = useMediaMarks(scope)
  const mark = (marks.items && marks.items[id]) || {}
  const ready = marks.state === 'ok'
  const rating = Number(mark.rating) || 0
  const write = change => { if (ready) void writeMediaMarks(scope, [{ item_id: id, ...change }]) }
  // w39-p2-open: the picture's Keep control (FimKeepToggle: ☆ Keep / ★ Kept), the same word and key (K) as on Image.
  return jsxs('div', { className: 'fsh-marks', 'data-testid': 'fsh-take-marks',
    onKeyDown: event => { if ((event.key === 'k' || event.key === 'K') && !event.ctrlKey && !event.metaKey && !event.altKey && ready) { event.preventDefault(); write({ kept: !mark.kept }) } }, children: [
    jsx(FimKeepToggle, { keptAs: mark.kept ? 'this take' : '', what: 'take', small: true, testid: 'fsh-take-kept', disabled: ready ? false : marks.state === 'unknown' ? 'Marks are loading' : 'Marks are unavailable',
      onKeep: () => write({ kept: true }), onUnkeep: () => write({ kept: false }) }, 'k'),
    jsx('span', { className: 'fsh-stars', role: 'group', 'aria-label': 'Rating', 'data-testid': 'fsh-take-rating', 'data-rating': rating, children: [1, 2, 3, 4, 5].map(n =>
      jsx('button', { type: 'button', className: cn('fsh-star fw-b', n <= rating && 'is-on'), 'aria-label': `${n} star${n > 1 ? 's' : ''}`, 'aria-pressed': n <= rating, 'aria-disabled': ready ? undefined : 'true', title: !ready ? `Rate ${n} of 5 · ${marks.state === 'unknown' ? 'Marks are loading' : 'Marks are unavailable'}` : n === rating ? 'Clear rating' : `Rate ${n} of 5`, onClick: () => write({ rating: n === rating ? 0 : n }), children: '★' }, n)) }, 's'),
    marks.issue ? jsx('span', { className: 'fsh-why', role: 'alert', children: marks.issue }, 'i') : null
  ] })
}

/** Take tab actions of a done take: Compare… (Take A/B, lane w5-review) and Finish…. */
function FshFinish({ wb, job }) {
  // w39-p2-video: Compare… · Upscale… · Finish… are one row of equal columns (.fsh-tk-row); Sync is its own row.
  return jsxs('div', { className: 'fsh-tk-more', children: [
    jsxs('div', { className: 'fsh-tk-row', role: 'group', 'aria-label': 'Take tools', children: [jsx(FshReview, { wb, job }, 'rv'), jsx(FshUpscaleBox, { wb, job }, 'up'), jsx(FshFinishBox, { wb, job }, 'fin')] }, 'row-b'),
    jsx(FshTakeSync, { wb, job }, 'sync')] })
}

/** Finish… : upscale and/or RIFE 48 fps; the result is a new take that polls like any take. */
function FshFinishBox({ wb, job }) {
  const [open, setOpen] = useState(false)
  const fin = { upscale: true, rife: false, ...((wb.h3x && wb.h3x.finish) || {}) }
  const [upscale, setUpscale] = useState(fin.upscale)
  const [rife, setRife] = useState(fin.rife)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  if (!finishOffered(job, wb.catalog)) return null
  const run = async () => {
    if (busy || (!upscale && !rife)) return
    setBusy(true); setIssue('')
    const project = wb.activeProject
    const ref = projectRefForContext(project)
    const dest = versionedOutputDestination(wb.outputFolder, wb.filename)
    const body = { client_request_id: cryptoRandomId(), studio_job_id: job.id, upscale, rife, ...requestContext([...(wb.approvedRoots || [])], project),
      ...(dest.saveTo !== undefined ? { save_to: dest.saveTo } : {}), ...(dest.requestedBasename !== undefined ? { requested_basename: dest.requestedBasename } : {}),
      ...(ref ? { project_id: ref.project_id, project_ref: ref } : {}) }
    try {
      const payload = await rest('/generation/take/finish', { method: 'POST', body, timeoutMs: 190_000 })
      const id = payload && payload.details && payload.details.id
      if (!id) { setIssue(tidyError(String((payload && (payload.reason_text || payload.error)) || 'The take could not be finished.'))); return }
      const entry = { key: `${Date.now()}-finish`, mode: 'text_to_video', args: { take: job.id, upscale, rife }, providerId: job.providerId, targetId: finishOperationOf(wb.catalog, job),
        providerLabel: job.providerLabel || '', targetLabel: `Finish of ${job.targetLabel || 'take'}`, rowContract: 4, expectedProjectId: project ? project.project_id : null,
        approvedRoots: [...(wb.approvedRoots || [])], clientRequestId: body.client_request_id, finishOf: job.id }
      wb.applyPayload(id, payload, { mode: 'text_to_video', name: `Finish · ${job.name || job.id.slice(7, 15)}`, prompt: job.prompt || '', saveTo: body.save_to, entry })
      wb.lastPolled.current.set(id, Date.now())
      setOpen(false)
    } catch (error) {
      setIssue(tidyError(error instanceof Error ? error.message : 'The take could not be finished.'))
    } finally { setBusy(false) }
  }
  if (!open) return jsx(FwButton, { 'data-testid': 'fsh-finish', title: 'Finish this take into a new take: upscale and frame interpolation', onClick: () => { setUpscale(fin.upscale); setRife(fin.rife); setOpen(true) }, children: 'Finish…' })
  return jsxs('div', { className: 'fsh-finish', 'data-testid': 'fsh-finish-box', role: 'group', 'aria-label': 'Finish', children: [
    jsxs('label', { className: 'fsh-switch', children: [jsx('input', { type: 'checkbox', role: 'switch', 'data-testid': 'fsh-finish-upscale', checked: upscale, onChange: event => setUpscale(event.target.checked) }, 'i'), jsx('span', { className: 'fsh-switch-t', children: 'Upscale · LBH · 1.5 MP' }, 't')] }, 'u'),
    jsxs('label', { className: 'fsh-switch', children: [jsx('input', { type: 'checkbox', role: 'switch', 'data-testid': 'fsh-finish-rife', checked: rife, onChange: event => setRife(event.target.checked) }, 'i'), jsx('span', { className: 'fsh-switch-t', children: 'RIFE · 48 fps' }, 't')] }, 'r'),
    jsxs('div', { className: 'fsh-actions', children: [
      jsx(FwButton, { 'data-testid': 'fsh-finish-run', disabled: busy || (!upscale && !rife), title: !upscale && !rife ? 'Choose upscale, RIFE or both' : 'Make a new take from this one; this take stays as it is', onClick: () => void run(), children: busy ? 'Sending…' : 'Finish' }, 'go'),
      jsx(FwButton, { variant: 'ghost', 'data-testid': 'fsh-finish-cancel', onClick: () => setOpen(false), children: 'Cancel' }, 'x')
    ] }, 'a'),
    issue ? jsx('p', { className: 'fsh-why', role: 'alert', 'data-testid': 'fsh-finish-issue', children: issue }, 'e') : null
  ] })
}

/** History: what you and Hermes did on this shot, newest first. `takes` are this page's takes (You);
 *  `ledger` the job ledger's Video jobs (/jobs/list, the agent's continuo_jobs_list): a take this page
 *  did not send was sent by Hermes. `changes` are the settings changes (useShotHistory), each with Undo. */
function FshHistory({ takes, ledger = [], changes = [], onUndo = null, ownIds = null, since = 0, catalog = [] }) {
  // w24-rest (VID-030): a take adopted from the job ledger (useLedgerTakes) is not the page's own: the ledger rows say who.
  const own = new Set([...takes.filter(take => take.kind === 'job' && !(take.job && take.job.fromLedger)).map(take => take.id), ...(ownIds || [])])
  const finishOps = new Set((catalog || []).map(t => t && t.finish_operation).filter(Boolean))
  // w24-rest (maintainer review): a request refused before sending made nothing: no History row (neither yours nor Hermes').
  const rows = takes.filter(take => take.kind === 'job' && take.job && !take.job.refused && !take.job.fromLedger).map(take => {
    const job = take.job
    const entry = job.entry || {}
    const what = entry.upscaleOf ? `Upscale · ${take.label}` : entry.finishOf ? `Finish · ${take.label}` : entry.retryOf ? `Retry · ${take.label}` : `Generate · ${take.label}`
    return { id: take.id, who: 'You', what, at: Number(job.startedAt) || 0 }
  })
  for (const job of ledger) {
    // A take before History kept this project's own takes cannot be told apart: it is left out.
    if (!job || job.module !== 'shoot' || job.state === 'refused' || own.has(job.jobId) || !since || !(Number(job.createdAt) >= since)) continue
    rows.push({ id: job.jobId, who: 'Hermes', what: `${/upscale/.test(String(job.targetId || '')) ? 'Upscale' : finishOps.has(job.targetId) ? 'Finish' : 'Generate'} · ${job.label}`, at: Number(job.createdAt) || 0 })
  }
  for (const change of changes) rows.push({ id: change.id, who: change.who === 'hermes' ? 'Hermes' : change.who === 'elsewhere' ? 'Elsewhere' : 'You', what: change.what, at: change.at, change })
  rows.sort((a, b) => b.at - a.at)
  // w39-p2-detail2 (decided, rule 8): an empty History is the quiet well (icon, no sentence), never "Nothing.".
  if (!rows.length) return jsx(EmptyWell, { icon: 'history', testid: 'fsh-history-empty' })
  const clock = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
  // w33-design GEM-231: the shared History row (Hermes' mark, the artist's icon, what, action, time), as on Image.
  return jsx('ol', { className: 'fsh-history fw-hist', 'data-testid': 'fsh-history', children: rows.map(row => jsx(HistoryRow, {
    by: row.who === 'Hermes' ? 'hermes' : 'artist', whoWord: row.who === 'Elsewhere' ? 'Elsewhere' : '', what: row.what, at: row.at ? clock(row.at) : '',
    tip: row.change && row.change.detail ? row.change.detail : row.what, testid: 'fsh-history-row', whatClass: 'fsh-hwhat',
    className: cn('fsh-hrow', row.change && row.change.undone && 'is-undone'), attrs: { 'data-who': row.who.toLowerCase(), 'data-kind': row.change ? 'settings' : 'take' },
    action: row.change && onUndo ? { word: row.change.undone ? 'Undone' : 'Undo', className: 'fsh-hundo', testid: 'fsh-history-undo', disabled: Boolean(row.change.undone), title: row.change.undone ? 'Undone' : `Undo: ${row.change.detail || row.what}`, onClick: () => onUndo(row.change) } : null
  }, row.id)) })
}

const FSH_TAKE_CSS = FSH_SYNC_CSS + FSH_UPSCALE_CSS + HISTORY_ROW_CSS + `
.fsh-marks{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.fsh-kept{display:inline-flex;align-items:center;gap:4px;height:var(--fw-ctl-h,1.75rem);padding:0 8px}
.fsh-kept.is-on{${SEL}}
.fsh-stars{display:inline-flex;gap:0}
.fsh-star{width:24px;height:var(--fw-ctl-h,1.75rem);padding:0;border:0;background:transparent;color:var(--fw-t3);font-size:var(--fw-fs-title,.875rem);cursor:pointer;border-radius:var(--fw-r0,2px)}
.fsh-star.is-on{color:var(--fw-warn)}
.fsh-star:focus-visible,.fsh-kept:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fsh-finish{display:grid;gap:6px;padding:8px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1)}
.fsh-tk-more{display:contents}
/* w39-p2-video (the artist's circle): the Take actions are whole rows of equal columns on ONE right edge, one gap
   (6 px). A row of two = two columns, a row of three = three; an open box or picker takes its own full row. Below
   290 px (a two-column cell would cut "Continue from this take") every row is one column: whole rows, no remainder.
   Buttons stay FwButton; only their width and side padding follow the cell. */
.fsh-tk-acts{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0;container:fsh-acts/inline-size}
.fsh-tk-acts .fw-btn{min-height:var(--fw-ctl-h,1.75rem)}
.fsh-tk-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px;min-width:0}
.fsh-tk-row:empty{display:none}
.fsh-tk-row>*{min-width:0;box-sizing:border-box}
.fsh-tk-row:has(>.fsh-finish,>.frv .frv-pick,>.frv .frv-verdict,>.frv .frv-pending){grid-auto-flow:row;grid-template-columns:minmax(0,1fr)}
.fsh-tk-row>.fw-btn,.fsh-tk-row>.frv>.fw-btn{width:100%;padding:0 6px;justify-content:center}
.fsh-tk-acts .fsh-sync>.fw-btn{align-self:stretch}
@container fsh-acts (max-width:289.98px){.fsh-tk-row{grid-auto-flow:row;grid-template-columns:minmax(0,1fr)}}
.fsh-tk-sec{display:grid;gap:8px;padding:10px 12px;border-bottom:1px solid var(--fw-line);min-width:0}
.fsh-history{list-style:none;margin:0;padding:0;display:grid}
.fsh-history>li.fsh-hrow{padding:0 12px}
.fsh-hwho{color:var(--fw-t2)}
.fsh-hwhat{min-width:0;color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsh-hat{color:var(--fw-t2);font-variant-numeric:tabular-nums}
.fsh-hwho.is-hermes{color:var(--fw-t1);font-weight:600}
.fsh-hrow.is-undone .fsh-hwhat{color:var(--fw-t2);text-decoration:line-through}
.fsh-hundo{min-height:var(--fw-ctl-h,1.75rem);padding:0 6px}
`

export { FSH_TAKE_CSS, FshFinish, FshHistory, FshTakeMarks, finishOffered };
