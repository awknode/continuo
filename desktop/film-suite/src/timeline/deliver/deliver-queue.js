// Deliver's Render queue (board E7-resolve, right column): the project's export jobs as
// POST /projects/timeline/export/queue answers them (the in-process queue: one renders at a time,
// the rest wait in order; the list lasts until the backend restarts). Every button is an agent
// tool: Stop = continuo_timeline_export_cancel, remove / Clear finished = continuo_timeline_export_queue,
// Show in folder = continuo_timeline_export_reveal, Render again = continuo_timeline_export with the
// job's own body. The frame bar's job chip shows the running export (reportExportJob, read only).
import { EmptyWell } from "../../shared/ui/components/empty-well.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { isEventMode, usePluginEvent } from "../../shared/api/plugin-events.js";
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { reportExportJob } from "../../page/frame/frame-jobs.js";
import { jobFormatText, rowQuality } from "./deliver-formats.js";
import { DELIVER_QC_CSS, DeliverQc } from "./deliver-qc.js";
import { steadyLeft } from "../../page/frame/job-estimate.js";
import { formatBytes } from "../../shared/util/paths/is-url.js";

const QUEUE_ACTIVE_MS = 1_000
const QUEUE_IDLE_MS = 4_000
const STAGE = { remux: 'Copying media', write: 'Writing', verify: 'Verifying', segments: 'Rendering', overlays: 'Rendering V2', film: 'Encoding', mix: 'Mixing', checking: 'Checking frames', done: 'Done' }
const pct = p => `${Math.round(Math.max(0, Math.min(1, Number(p) || 0)) * 100)} %`
const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
// Lane w16-dlv (CUT-070, DESIGN.md Job row, cut charter decision 7): one word per job state, the same word in the queue
// header, the job row and the Jobs popover (film-suite-path.js jobState: Waiting, Running, Done, Failed, Cancelled).
// Lane w22-cut (CUT-006 polish; Resolve marks a file that is gone as offline): a done job whose files are gone
// (files_missing from the queue route) is its own state, Missing, never Done.
const STATE_WORD = { waiting: 'Waiting', running: 'Running', done: 'Done', missing: 'Missing', failed: 'Failed', cancelled: 'Cancelled' }
const STATE_ORDER = ['running', 'waiting', 'done', 'missing', 'failed', 'cancelled']
const shownState = row => (row.state === 'done' && row.files_missing === true ? 'missing' : row.state)
// Details of a card (range, loudness, master, file check, sound files, folder, warnings) open per job, per window.
const OPEN = new Set()
// Lane w24-rest (CUT-006): identical repeats (finished, same stored settings) fold into the newest card with a
// "×n" count, like Media Encoder's / Resolve's duplicate jobs read as one line; the count opens the group (every job's
// own check stays reachable). The key is the backend's stored settings (path-free) AND the card's label (name · kind · quality).
const GROUPS_OPEN = new Set()
const repeatKey = row => row && row.state === 'done' && row.settings && typeof row.settings === 'object' ? JSON.stringify([row.settings, row.label || '', row.kind]) : null
function foldRepeats(rows) {
  const by = new Map()
  for (const r of rows) { const k = repeatKey(r); if (k && shownState(r) === 'done') by.set(k, [...(by.get(k) || []), r]) }
  const out = []
  for (const r of rows) {
    const k = repeatKey(r), group = k && by.get(k)
    if (!group || group.length < 2 || GROUPS_OPEN.has(k)) { out.push({ row: r, repeats: group && group.length > 1 && group[0] === r ? group : null, groupKey: k }); continue }
    if (group[0] === r) out.push({ row: r, repeats: group, groupKey: k })
  }
  return out
}
const dbText = v => (Number.isFinite(Number(v)) ? `${Number(v) < 0 ? '−' : ''}${Math.abs(Number(v)).toFixed(1)}` : '–')

/** "−18.9 LUFS → −14.0 LUFS · −1.5 dBTP · LRA 7.9 LU": result.audio.loudness, measured on the written film. */
function loudnessText(audio) {
  const l = audio && audio.loudness
  if (!l || !l.after) return ''
  const before = l.before && l.before.integrated_lufs !== null && l.before.integrated_lufs !== undefined ? `${dbText(l.before.integrated_lufs)} LUFS → ` : ''
  const lra = l.after.lra_lu !== null && l.after.lra_lu !== undefined && Number.isFinite(Number(l.after.lra_lu)) ? ` · LRA ${Number(l.after.lra_lu).toFixed(1)} LU` : ''
  return `${before}${dbText(l.after.integrated_lufs)} LUFS · ${dbText(l.after.true_peak_dbtp)} dBTP${lra}`
}

/** The sound files of a film package (mix first, then the stems). */
function soundFiles(result) {
  const files = result && result.files ? result.files : {}
  return ['audio:mix', 'audio:dialogue', 'audio:music', 'audio:effects'].filter(k => typeof files[k] === 'string').map(k => files[k])
}

/** The check result of a done job: "Verified: 12 V1 clips, song, 9 media files decoded" / frames counted. */
function verifyText(result, kind = 'film') {
  const v = result && result.verification
  // Lane w20-dlv: only a movie renders frames; a timeline file (EDL) is written, its length named in frames.
  if (!v && kind !== 'film') return result && result.total_frames ? `Written · ${result.total_frames} frames long` : 'Done'
  if (!v) return result && result.total_frames ? `${result.total_frames} frames, all counted` : 'Done'
  return `${v.ok ? 'Verified' : 'Not verified'}: ${v.storyline_clips} V1 clips${v.music_clips ? ', song' : ''}${v.moving_media_checked !== null && v.moving_media_checked !== undefined ? `, ${v.moving_media_checked} media files decoded` : ''}`
}

/** A film master's ffprobe read-back: "prores 4444 · yuv444p12le · 864 frames". */
function masterText(master) {
  if (!master || !master.codec) return ''
  return [`${master.codec} ${master.profile || ''}`.trim(), master.pix_fmt || '', master.frames ? `${master.frames} frames` : ''].filter(Boolean).join(' · ')
}

// One queue per window, outside React: it keeps polling while a job waits or renders even after the
// Deliver page closes, so the frame bar's job chip follows the export to its end (read only).
const Q = { ref: null, rows: [], left: new Map(), error: '', busy: false, timer: null, viewers: 0, listeners: new Set(), bodies: new Map(), ranges: new Map(), own: new Map(), pushed: 0, stopping: new Set() }
// Lane w28-fix item 0 (P1 CUT-181; Resolve's / Media Encoder's queue: Stop shows "Stopping" until the encoder lets go): the
// backend answers Stop with the job still running and stops it at its next cancel check (a long frame check took ~60 s),
// so the card says Stopping at once and Stop is disabled until the job's state ends.
const emit = () => { for (const fn of Q.listeners) fn({}) }
const qActive = () => Q.rows.some(r => r.state === 'running' || r.state === 'waiting')

// Without a readable queue (an older backend): this window's own jobs, each read with /export/status.
async function qOwn() {
  const rows = []
  for (const [jobId, known] of Q.own) {
    if (known.state === 'running' || known.state === 'waiting') {
      const out = await rest('/projects/timeline/export/status', { method: 'POST', body: { job_id: jobId, wait_ms: 0 }, timeoutMs: 30_000 }).catch(() => null)
      if (out && out.state) Q.own.set(jobId, { ...known, ...out, number: out.number || known.number, label: known.label })
    }
    rows.push(Q.own.get(jobId))
  }
  return rows
}

async function qCall(action, jobId) {
  const ref = Q.ref
  if (!ref) return null
  const out = await rest('/projects/timeline/export/queue', { method: 'POST', body: { project_ref: ref, action, ...(jobId ? { job_id: jobId } : {}) }, timeoutMs: 30_000 })
    .catch(e => ({ error: { message: String((e && e.message) || e) } }))
  if (Q.ref !== ref) return out
  if (!out || out.error || !Array.isArray(out.jobs)) {
    if (action === 'clear_finished') for (const [id, j] of Q.own) if (j.state !== 'running' && j.state !== 'waiting') Q.own.delete(id)
    if (action === 'remove' && jobId) { await rest('/projects/timeline/export/cancel', { method: 'POST', body: { job_id: jobId }, timeoutMs: 30_000 }).catch(() => null); Q.own.delete(jobId) }
    Q.rows = await qOwn()
    Q.error = Q.own.size ? '' : (out && out.error && out.error.message) || 'The render queue could not be read.'
  } else {
    Q.error = ''
    Q.rows = out.jobs
  }
  // w39-p2-detail2: each poll of a running job feeds its time left (measured after two moves, never back up).
  const seen = new Map()
  for (const r of Q.rows) if (r.state === 'running') seen.set(r.job_id, steadyLeft(Q.left.get(r.job_id) || null, r.progress, Number(r.elapsed_ms) || 0))
  Q.left = seen
  for (const r of Q.rows) reportExportJob(r, () => void qCancel(r.job_id))
  for (const id of [...Q.stopping]) if (!Q.rows.some(r => r.job_id === id && (r.state === 'running' || r.state === 'waiting'))) Q.stopping.delete(id)
  emit()
  return out
}

function qSchedule() {
  clearTimeout(Q.timer); Q.timer = null
  if (!Q.ref || (!Q.viewers && !qActive())) return
  // Push (lane w4-cutdel item 6): with events confirmed and Deliver closed, waiting jobs are followed by
  // jobs.changed alone; only a rendering job's progress is still read, at the slow rate.
  if (isEventMode() && !Q.viewers && !Q.rows.some(r => r.state === 'running')) return
  Q.timer = setTimeout(async () => { await qCall('list'); qSchedule() }, qActive() && (Q.viewers || !isEventMode()) ? QUEUE_ACTIVE_MS : QUEUE_IDLE_MS)
}

async function qCancel(jobId) {
  if (Q.stopping.has(jobId)) return
  Q.stopping.add(jobId); emit()
  await rest('/projects/timeline/export/cancel', { method: 'POST', body: { job_id: jobId }, timeoutMs: 30_000 }).catch(() => null)
  await qCall('list'); qSchedule()
}

async function qAdd(body, rangeText) {
  // One job per click (GEM-066, Resolve's Add to Render Queue): a press while the add request is in flight is
  // ignored here, synchronously (the disabled button only follows on the next render, a double click beats it).
  if (Q.busy) return { ignored: true }
  Q.busy = true; emit()
  const out = await rest('/projects/timeline/export', { method: 'POST', body: { ...body, wait_ms: 0 }, timeoutMs: 30_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
  Q.busy = false
  if (!out || out.error || !out.job_id) { emit(); return { error: (out && out.error) || { message: 'The job was not added.' } } }
  const already = Q.rows.some(r => r.job_id === out.job_id && (r.state === 'running' || r.state === 'waiting'))
  Q.bodies.set(out.job_id, body); Q.ranges.set(out.job_id, rangeText)
  if (!Q.own.has(out.job_id)) Q.own.set(out.job_id, { ...out, number: out.number || Q.own.size + 1, label: `${body.name || ''} · ${body.kind}${body.kind === 'film' ? ' · ' + body.quality : ''}` })
  reportExportJob(out, () => void qCancel(out.job_id))
  await qCall('list'); qSchedule()
  const row = Q.rows.find(r => r.job_id === out.job_id)
  return { job_id: out.job_id, number: (row && row.number) || out.number || (Q.own.get(out.job_id) || {}).number, already }
}

function useRenderQueue(project, visible) {
  const [, setTick] = useState(0)
  const ref = musicProjectRef(project)
  const pid = ref ? ref.project_id : ''
  useEffect(() => {
    const fn = () => setTick(t => t + 1)
    Q.listeners.add(fn)
    return () => { Q.listeners.delete(fn) }
  }, [])
  useEffect(() => {
    if (!visible || !pid) return undefined
    if (!Q.ref || Q.ref.project_id !== pid) { Q.ref = ref; Q.rows = []; Q.error = ''; Q.bodies.clear(); Q.ranges.clear(); Q.own.clear() }
    Q.viewers += 1
    void qCall('list').then(qSchedule)
    return () => { Q.viewers -= 1; qSchedule() }
  }, [visible, pid])
  return {
    rows: Q.rows, error: Q.error, busy: Q.busy, add: qAdd, cancel: qCancel,
    remove: jobId => qCall('remove', jobId), again: jobId => qCall('again', jobId), clearFinished: () => qCall('clear_finished'), refresh: () => qCall('list'),
    reveal: jobId => rest('/projects/timeline/export/reveal', { method: 'POST', body: { job_id: jobId }, timeoutMs: 30_000 }).catch(() => null),
    bodyOf: jobId => Q.bodies.get(jobId) || null, rangeOf: jobId => Q.ranges.get(jobId) || ''
  }
}

/**
 * Export push (lane w4-cutdel item 6): the queue announces every change as jobs.changed with export job ids
 * (tlexp_...) in the project's scope (film_owner:<project_id>). Any window that has the Cut page mounted
 * reads the queue once per event, so the frame's job chip follows exports Hermes started from another
 * window, without a poll. Returns the number of export events taken in (test hook on the Cut page).
 */
const EXPORT_JOB_RE = /^tlexp_[0-9a-f]{32}$/
function useExportEvents(project) {
  const ref = musicProjectRef(project)
  const pid = ref ? ref.project_id : ''
  usePluginEvent('jobs.changed', payload => {
    const ids = Array.isArray(payload.job_ids) ? payload.job_ids.filter(id => EXPORT_JOB_RE.test(String(id))) : []
    if (!ids.length || !pid) return
    if (payload.owner_scope && payload.owner_scope !== 'film_owner:' + pid) return
    if (!Q.ref || Q.ref.project_id !== pid) { Q.ref = ref; Q.rows = []; Q.error = ''; Q.bodies.clear(); Q.ranges.clear(); Q.own.clear() }
    Q.pushed += 1
    void qCall('list').then(qSchedule)
  })
}

function jobTitle(row) { return `${row.number ? `Job ${row.number}` : 'Job'} · ${jobFormatText(row.kind, rowQuality(row))}` }

function JobRow({ row, queue, rows, compact, onLocate, mark, tcOf, repeats = null, groupKey = null, onGroup }) {
  const [, setOpenTick] = useState(0)
  const st = row.state
  const shown = shownState(row)
  const missing = shown === 'missing'
  const failed = st === 'failed' || st === 'cancelled' || missing
  const open = !compact && OPEN.has(row.job_id)
  const r = row.result || {}
  const body = queue.bodyOf(row.job_id)
  const ahead = st === 'waiting' ? rows.find(x => x.state === 'running') || rows.filter(x => x.state === 'waiting' && x.number < row.number).pop() : null
  const p = Number(row.progress) || 0
  // w39-p2-detail2: a time left only once measured (two moves in a row), else the time elapsed; never under 1 s.
  const est = st === 'running' ? Q.left.get(row.job_id) : null
  const rowLeft = est ? est.left : null
  const left = st !== 'running' ? '' : rowLeft !== null ? (rowLeft >= 1000 ? ` · about ${clock(rowLeft)} left` : '') : Number(row.elapsed_ms) >= 1000 ? ` · ${clock(Number(row.elapsed_ms))} elapsed` : ''
  const offline = failed && row.error && row.error.code === 'source_offline'
  const stopping = st === 'running' && Q.stopping.has(row.job_id)
  const status = stopping ? `Stopping · ${pct(p)}` : st === 'running' ? `${row.stage === 'done' ? 'Finishing' : STAGE[row.stage] || 'Rendering'} · ${pct(p)}${left}`
    : st === 'waiting' ? (ahead ? `Waits for Job ${ahead.number}` : '')
    : missing ? 'Files not found'
    : st === 'done' ? verifyText(r, row.kind)
    : st === 'cancelled' ? 'Nothing kept'
    : (row.error && row.error.message) || 'The export failed'
  const sub = [queue.rangeOf(row.job_id), String(row.label || '').split(' · ')[0]].filter(Boolean)[0] || ''
  const actions = []
  const lineActions = [] // w22-cut: text actions of a failed card sit on its status line, not beside the title
  // w22-cut (CUT-006 polish, Resolve's queue): Stop is the stop icon, in the same fixed action slot as every card's.
  if (st === 'running') actions.push(jsx(FwButton, { variant: 'ghost', icon: 'stop', 'data-testid': 'tl-deliver-cancel', 'aria-label': `Stop Job ${row.number}`, title: stopping ? `Stop Job ${row.number} · Stopping` : `Stop Job ${row.number}; nothing is kept`, disabled: stopping, onClick: () => void queue.cancel(row.job_id) }, 'stop'))
  if (st === 'waiting') actions.push(jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'tl-deliver-remove', 'aria-label': `Remove Job ${row.number}`, title: `Remove Job ${row.number} from the queue`, onClick: () => void queue.remove(row.job_id) }, 'rm'))
  // w22-cut (CUT-006 polish, Resolve's card): Show in folder is the folder icon at every width, so the format stays whole.
  if (st === 'done' && !missing) actions.push(jsx(FwButton, { variant: 'ghost', icon: 'reveal', 'data-testid': 'tl-deliver-reveal', 'aria-label': 'Show in folder', title: `Show Job ${row.number}'s folder`, onClick: () => void queue.reveal(row.job_id) }, 'rv'))
  if (failed && offline) (compact ? actions : lineActions).push(jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-deliver-row-locate', title: 'Locate the offline file in Check before render', onClick: onLocate, children: 'Locate…' }, 'loc'))
  // Lane p12-cut (CUT-006): a job read back after a restart (or added by Hermes) renders again from its stored request.
  const stored = !body && row.settings
  if (failed && !compact) lineActions.push(jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-deliver-again', disabled: !body && !stored, title: body || stored ? `Render Job ${row.number}'s settings again` : 'Added elsewhere: settings not recorded here', onClick: () => { if (body) void queue.add(body, queue.rangeOf(row.job_id)); else if (stored) void queue.again(row.job_id) }, children: 'Render again' }, 'ag'))
  const loud = st === 'done' ? loudnessText(r.audio) : ''
  const sound = st === 'done' ? soundFiles(r) : []
  const master = st === 'done' ? masterText(r.master) : ''
  const qcShown = st === 'done' && !missing && row.kind === 'film' && Q.ref
  const hasDetails = !compact && Boolean(sub || loud || master || qcShown || sound.length || (st === 'done' && r.folder) || (st === 'done' && Array.isArray(r.warnings) && r.warnings.length))
  // w22-cut (CUT-006 polish, Resolve's Render Queue card): details behind a disclosure, so every closed card has one height.
  if (hasDetails) actions.push(jsx(FwButton, { variant: 'ghost', icon: open ? 'chev' : 'chev-r', 'data-testid': 'tl-deliver-details', 'aria-expanded': open ? 'true' : 'false', 'aria-label': `Details of Job ${row.number}`, title: open ? 'Hide details' : 'Show details', onClick: () => { if (OPEN.has(row.job_id)) OPEN.delete(row.job_id); else OPEN.add(row.job_id); setOpenTick(t => t + 1) } }, 'det'))
  const more = open ? [
    sub ? jsx('span', { className: 'tldq-sub', children: sub }, 'sub') : null,
    loud ? jsx('span', { className: 'tldq-val', 'data-testid': 'tl-deliver-loudness', title: 'Measured on the written film: integrated loudness, true peak and loudness range', children: loud }, 'l') : null,
    master ? jsx('span', { className: 'tldq-val', 'data-testid': 'tl-deliver-master', title: 'Read back with ffprobe', children: master }, 'm') : null,
    // File QC of the written movie (lane w5-review): one line per finding, click = jump the viewer.
    qcShown ? jsx(DeliverQc, { project: Q.ref, row, compact, tcOf, rangeIn: ((body && body.range) || {}).in_frame || 0 }, 'qc') : null,
    sound.length ? jsx('ul', { className: 'tldq-files', 'data-testid': 'tl-deliver-sound', 'aria-label': 'Sound files', children: sound.map(n => jsx('li', { title: n, children: n }, n)) }, 'snd') : null,
    st === 'done' && r.folder ? jsx('span', { className: 'tldq-val tldq-path', 'data-testid': 'tl-deliver-out', title: r.folder, children: r.folder }, 'f') : null,
    st === 'done' && Array.isArray(r.warnings) && r.warnings.length ? jsx('span', { className: 'tldq-val tldq-warn', 'data-testid': 'tl-deliver-warnings', 'data-kind': r.warnings.some(w => /solo|not in the mix|clips in mix/.test(w)) ? 'sound' : '', title: r.warnings.join('\n'), children: (r.warnings.find(w => /solo|not in the mix|clips in mix/.test(w)) || r.warnings[0]) + (r.warnings.length > 1 ? ` (+${r.warnings.length - 1})` : '') }, 'w') : null
  ] : []
  return jsxs('li', { className: open ? 'tldq-job is-open' : 'tldq-job', 'data-testid': 'tl-deliver-job', 'data-state': st, 'data-missing': missing ? 'true' : undefined, 'data-number': String(row.number), 'data-mark': mark ? '1' : undefined, children: [
    jsxs('div', { className: 'tldq-top', children: [
      // w20-dlv (CUT-006): "Job N" on the first line, the format whole beneath it (Resolve's Render Queue card); the text stays
      // "Job N · <format>" for readers and checks, the separator only hides in the two-line layout.
      jsxs('span', { className: 'tldq-title', title: row.label || '', children: [
        jsx('span', { className: 'tldq-num', children: row.number ? `Job ${row.number}` : 'Job' }, 'n'),
        jsx('span', { className: 'tldq-sep', children: ' · ' }, 's'),
        jsx('span', { className: 'tldq-fmt', children: jobTitle(row).replace(/^Job \d* ?· /, '') }, 'f')] }, 't'),
      repeats ? jsx('button', { type: 'button', className: 'tldq-rep', 'data-testid': 'tl-deliver-repeats', 'aria-expanded': GROUPS_OPEN.has(groupKey) ? 'true' : 'false',
        title: `${GROUPS_OPEN.has(groupKey) ? 'Fold' : 'Show'} Jobs ${repeats.map(x => x.number).sort((a, b) => a - b).join(', ')} (same settings)`, onClick: () => onGroup && onGroup(groupKey), children: `\u00d7${repeats.length}` }, 'rep') : null,
      // The state: a coloured dot + one word, at every width (DESIGN.md Job row).
      jsxs('span', { className: `tldq-state is-${shown}`, 'data-testid': 'tl-deliver-job-status', 'data-state': shown, title: status ? `${STATE_WORD[shown] || shown}: ${status}` : STATE_WORD[shown] || shown, children: [jsx('span', { className: 'tldq-dot', 'aria-hidden': 'true' }, 'd'), STATE_WORD[shown] || shown] }, 's'),
      // w22-cut (CUT-006 polish): the actions sit in a fixed slot, so the state word keeps its place on every card.
      jsx('span', { className: 'tldq-acts', children: actions }, 'acts')
    ] }, 'top'),
    st === 'running' ? jsx('div', { className: 'tld-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p * 100), 'aria-label': `Job ${row.number} progress`, children: jsx('div', { className: 'tld-fill', style: { width: pct(p) } }) }, 'bar') : null,
    // One status line on every closed card (empty for a waiting job with nothing ahead), so every card has one height; a
    // done film's file check rides on that line as its one-word chip while the card is closed (the full list is in Details).
    !compact ? jsxs('div', { className: 'tldq-line', children: [
      jsx('span', { className: `tldq-status is-${shown}`, 'data-testid': missing ? 'tl-deliver-missing' : st === 'done' ? 'tl-deliver-verified' : st === 'failed' || st === 'cancelled' ? 'tl-deliver-error' : 'tl-deliver-stage', title: status, children: status || '\u00a0' }, 'st'),
      st === 'done' && !missing && Number(r.bytes) > 0 ? jsx('span', { className: 'tldq-size', 'data-testid': 'tl-deliver-size', 'data-bytes': String(r.bytes), title: 'Size of the written files', children: formatBytes(r.bytes) }, 'sz') : null,
      qcShown && !open ? jsx(DeliverQc, { project: Q.ref, row, compact: true, tcOf, rangeIn: ((body && body.range) || {}).in_frame || 0 }, 'qc') : null,
      ...lineActions
    ] }, 'line') : null,
    // The compact queue (496) keeps its one-line file-check chip.
    compact && qcShown ? jsx(DeliverQc, { project: Q.ref, row, compact, tcOf, rangeIn: ((body && body.range) || {}).in_frame || 0 }, 'qc') : null,
    ...more
  ] })
}

function RenderQueue({ queue, compact = false, onLocate, mark = '', tcOf, onRender = null }) {
  const rows = [...queue.rows].sort((a, b) => b.number - a.number) // newest first, like the board
  const [, setGroupTick] = useState(0)
  const onGroup = key => { if (GROUPS_OPEN.has(key)) GROUPS_OPEN.delete(key); else GROUPS_OPEN.add(key); setGroupTick(t => t + 1) }
  const n = s => rows.filter(r => shownState(r) === s).length
  // Each state counted separately, in its own word (a cancelled job is never counted as failed).
  const counts = STATE_ORDER.map(k => [n(k), STATE_WORD[k].toLowerCase()]).filter(c => c[0]).map(c => `${c[0]} ${c[1]}`).join(' · ')
  const finished = rows.some(r => r.state === 'done' || r.state === 'failed' || r.state === 'cancelled')
  return jsxs('section', { className: compact ? 'tldq is-compact' : 'tldq', 'data-testid': 'tl-deliver-queue', 'aria-label': 'Render queue', children: [
    // Lane w16-dlv (Tafel 4c): the title row of the inspector grammar (36 px, title left, the counts right).
    jsxs('div', { className: 'fw-dtabs fw-ins-row is-title tldq-head', children: [jsx('h3', { className: 'fw-ins-title tld-h', children: 'Render queue' }, 'h'), jsx('span', { className: 'fw-grow' }, 'g'), jsx('span', { className: 'tldq-count', 'data-testid': 'tl-deliver-queue-count', children: counts }, 'c')] }, 'head'),
    jsx('style', { children: DELIVER_QC_CSS }, 'qc-css'),
    queue.error ? jsx('div', { className: 'tldq-err', role: 'alert', 'data-testid': 'tl-deliver-queue-error', children: queue.error }, 'e') : null,
    rows.length ? jsx('ol', { className: 'tldq-list', children: foldRepeats(rows).map(({ row: r, repeats, groupKey }) => jsx(JobRow, { row: r, queue, rows: queue.rows, compact, onLocate, tcOf, mark: mark === r.job_id, repeats, groupKey, onGroup }, r.job_id)) }, 'l')
      // An empty queue is the shared quiet well (DESIGN.md Shared components 11, w33-design): no sentence, one button naming the
      // next step (Render, the same action as the render bar's).
      : jsx(EmptyWell, { as: 'ol', className: 'tldq-list', testid: 'tl-deliver-queue-empty', 'aria-label': 'Render queue: empty', icon: 'film', action: onRender ? { label: 'Render', title: 'Render the cut with these settings', testid: 'tl-deliver-queue-render', run: onRender } : null }, 'none'),
    // Clear finished only when finished jobs exist (one job renders at a time, in order: the list's own order says it).
    finished ? jsx('div', { className: 'tldq-foot', children:
      jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-deliver-clear', title: 'Clear finished jobs from the list (their files stay)', onClick: () => void queue.clearFinished(), children: 'Clear finished' }, 'c')
    }, 'foot') : null
  ] })
}

export { RenderQueue, loudnessText, masterText, soundFiles, useExportEvents, useRenderQueue, verifyText }
