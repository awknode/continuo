// File QC in Deliver's Render queue (lane w5-review item 2): after a film render finishes the WRITTEN movie is
// measured (POST /projects/timeline/qc, the agent's continuo_timeline_qc, the same JSON): sound vs picture start
// offset, freeze and black spans, loudness / true peak, video vs audio length. The job row shows one line per
// finding (or a green "Checked" when all pass); a finding with a time jumps Deliver's viewer there. The rules
// live in backend/film-suite/dashboard/review/file_qc.py (named constants, echoed as `thresholds`).
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

// One answer per job and window: the queue re-renders every second, the measurement runs once.
const QC = new Map()
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn({}) }

async function runQc(project, jobId, refresh = false) {
  const ref = musicProjectRef(project)
  if (!ref) return
  QC.set(jobId, { state: 'running' }); emit()
  const out = await rest('/projects/timeline/qc', { method: 'POST', body: { project_ref: ref, job_id: jobId, ...(refresh ? { refresh: true } : {}) }, timeoutMs: 600_000 })
    .catch(e => ({ error: { message: String((e && e.message) || e) } }))
  QC.set(jobId, out && !out.error && Array.isArray(out.findings) ? { state: 'done', qc: out } : { state: 'error', message: (out && out.error && out.error.message) || 'The check failed.' })
  emit()
}

/** The job's QC state; a done film job is measured once on first sight. */
function useJobQc(project, row) {
  const [, tick] = useState(0)
  useEffect(() => { const fn = () => tick(t => t + 1); listeners.add(fn); return () => { listeners.delete(fn) } }, [])
  const eligible = Boolean(row && row.state === 'done' && row.kind === 'film')
  useEffect(() => { if (eligible && !QC.has(row.job_id)) void runQc(project, row.job_id) }, [eligible, row && row.job_id])
  return eligible ? QC.get(row.job_id) || { state: 'running' } : null
}

/** Jump Deliver's viewer to a frame of the cut (the program monitor's own engine). */
function jumpViewer(node, frame) {
  const page = node && node.closest('[data-testid="tl-deliver"]')
  const box = page && page.querySelector('[data-testid="tl-frame"]')
  const engine = box && box.__timelineEngine
  if (engine && typeof engine.seek === 'function') { engine.seek(Math.max(0, Math.round(frame))); return true }
  return false
}

const CODE_LABEL = { av_offset: 'Sync', freeze: 'Freeze', black: 'Black', duration_mismatch: 'Length', true_peak: 'Peak', quiet: 'Level', no_sound: 'Sound' }

/** The QC lines under a done film job: "Checked" (green) or one line per finding; click = jump. */
function DeliverQc({ project, row, rangeIn = 0, compact = false, tcOf = null }) {
  // The finding's time on the cut's own clock (the viewer's, e.g. 01:00:02:00), not the file's 00:00.
  const at = f => (tcOf ? tcOf(rangeIn + f.frame) : f.timecode)
  const qc = useJobQc(project, row)
  if (!qc) return null
  // Compact queue (496): one short chip; the full lines are on the wide page.
  if (compact) {
    const n = qc.state === 'done' ? qc.qc.findings.filter(f => f.severity !== 'info').length : 0
    const text = qc.state === 'running' ? 'Checking…' : qc.state === 'error' ? 'Not checked' : n ? `${n} to check` : 'Checked'
    const tip = qc.state === 'done' && n ? qc.qc.findings.map(f => `${at(f)} ${f.message}`).join('\n') : 'File check of the written movie'
    // w22-cut (CUT-006 polish): a check still running is neutral (amber is for findings and Missing only).
    return jsx('span', { className: `tldq-val tlqc-chip ${qc.state === 'done' && !n ? 'tlqc-ok' : qc.state === 'running' ? 'tlqc-run' : 'tldq-warn'}`, 'data-testid': 'tl-deliver-qc', 'data-state': qc.state === 'done' ? (n ? 'findings' : 'ok') : qc.state, title: tip, children: text })
  }
  if (qc.state === 'running') return jsx('span', { className: 'tldq-val tlqc-run', 'data-testid': 'tl-deliver-qc', 'data-state': 'running', title: 'Measuring the written movie', children: 'Checking the file…' })
  if (qc.state === 'error') return jsxs('span', { className: 'tldq-val tlqc-err', 'data-testid': 'tl-deliver-qc', 'data-state': 'error', children: [
    jsx('span', { children: `Not checked: ${qc.message}` }, 't'),
    jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-deliver-qc-again', title: 'Measure the written movie again', onClick: () => void runQc(project, row.job_id, true), children: 'Check again' }, 'b')
  ] })
  const r = qc.qc
  const loud = r.loudness && r.loudness.integrated_lufs !== null && r.loudness.integrated_lufs !== undefined ? ` · ${r.loudness.integrated_lufs.toFixed(1)} LUFS · ${Number(r.loudness.true_peak_dbtp).toFixed(1)} dBTP` : ''
  const sync = r.offset ? ` · sync ${r.offset.frames >= 0 ? '+' : ''}${r.offset.frames} f` : ''
  const title = `Measured on the written file${r.file ? ` (${r.file})` : ''}: sound vs picture start, freeze, black, loudness, lengths`
  if (r.ok) return jsx('span', { className: 'tldq-val tlqc-ok', 'data-testid': 'tl-deliver-qc', 'data-state': 'ok', title, children: `Checked${sync}${loud}` })
  const n = r.findings.filter(f => f.severity !== 'info').length
  return jsx('ul', { className: 'tlqc-list', 'data-testid': 'tl-deliver-qc', 'data-state': 'findings', 'aria-label': 'File check', title, children: [jsx('li', { className: 'tlqc-sum tldq-warn', 'data-testid': 'tl-deliver-qc-sum', children: `${n} to check${sync}${loud}` }, 'sum'), ...r.findings.map((f, i) =>
    jsx('li', { children: jsxs('button', { type: 'button', className: `tlqc-f is-${f.severity}`, 'data-testid': 'tl-deliver-qc-finding', 'data-code': f.code, 'data-frame': String(f.frame),
      // Sync source (lane w6-scene): the scene engine's mouth measure when installed, else the streams' start times.
      ...(f.code === 'av_offset' ? { 'data-source': f.source || 'file_start' } : {}),
      title: `${f.message}${f.code === 'av_offset' ? ` Measured by: ${f.source === 'scene_engine' ? 'scene engine (mouth vs sound)' : 'file start times'}.` : ''} Click to show ${at(f)} in the viewer`, onClick: e => jumpViewer(e.currentTarget, rangeIn + f.frame), children: [
        jsx('span', { className: 'tlqc-tc', children: at(f) }, 'tc'),
        jsx('span', { className: 'tlqc-k', children: CODE_LABEL[f.code] || f.code }, 'k'),
        jsx('span', { className: 'tlqc-m', children: f.message }, 'm')
      ] }) }, f.code + i))] })
}

const DELIVER_QC_CSS = `
.tlqc-ok{color:var(--fw-ok,var(--ui-green))}
.tlqc-run{color:var(--fw-t2)}
.tlqc-err{display:flex;align-items:center;gap:6px;color:var(--fw-warn);white-space:normal}
.tlqc-list{list-style:none;margin:0;padding:0;display:grid;gap:2px;min-width:0}
.tlqc-f{display:grid;grid-template-columns:auto 48px minmax(0,1fr);gap:6px;align-items:center;width:100%;min-height:var(--fw-ctl-h-sm);padding:0 4px;border:0;border-radius:var(--fw-r0,2px);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.tlqc-f:hover{background:var(--fw-hover,transparent)}
.tlqc-f:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.tlqc-tc{font-variant-numeric:tabular-nums;color:var(--fw-t2)}
.tlqc-k{color:var(--fw-warn);font-weight:600}
.tlqc-f.is-info .tlqc-k{color:var(--fw-t2)}
.tlqc-m{min-width:0;white-space:normal;overflow-wrap:normal;word-break:normal}
.tlqc-sum{padding:0 4px}
`

export { DELIVER_QC_CSS, DeliverQc, jumpViewer, runQc };
