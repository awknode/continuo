// The chain on the Video page outside the track (lane w9-chain-ui, w9-chain-spec.md §5): the Shoot button
// that reads status ("Shoot again · N changes"), the camera transfer line of a chain take (§4) and "Use in
// cut" (the take on V1 and the guide on the track above at the same start, one timeline revision).
import { rest } from "../../shared/api/runtime.js";
import { projectRefForContext } from "../../project/context/project-state-keys.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { jsx, jsxs } from "react/jsx-runtime";

/** The footer primary while the shot has a chain: Shoot, or Shoot again with the changes in its tooltip. */
function ChainShootButton({ chain, short }) {
  const takes = chain.chain && Array.isArray(chain.chain.takes) ? chain.chain.takes.length : 0
  const n = chain.why.length
  const again = takes > 0 && n > 0
  const full = again ? `Generate again · ${n} change${n === 1 ? '' : 's'}` : 'Generate'
  const text = chain.busy === 'shoot' ? 'Sending…' : again && short ? `Again · ${n}` : full
  const title = !chain.ready ? chain.reason || 'Not ready' : again ? `${full}:\n${chain.why.join('\n')}` : takes ? 'Generate: nothing changed since the last take' : 'Generate: the pictures at their marks, the guide as motion'
  return jsx('button', { type: 'button', className: 'fw-btn fw-btn-primary fw-btn-lg fw-generate fsh-chain-shoot', 'data-testid': 'fsh-chain-shoot', 'data-changes': n, 'aria-label': full, disabled: !chain.ready || Boolean(chain.busy), title,
    onClick: () => void chain.shoot(), children: jsx('span', { className: 'fsh-ch-shoot-t', children: text }) })
}

const AXES = [['zoom', 'Zoom', v => `${v.toFixed(2)}×`], ['tx', 'Pan', v => `${v >= 0 ? '+' : ''}${Math.round(v)}`], ['ty', 'Tilt', v => `${v >= 0 ? '+' : ''}${Math.round(v)}`], ['rot_deg', 'Roll', v => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`]]
const num = v => typeof v === 'number' && Number.isFinite(v)

/** The camera transfer of a chain take: the note, then guide -> take per axis; Measure when none yet. */
function ChainTakeCamera({ chain, jobId, done }) {
  const take = chain.takeOf(jobId)
  if (!take) return null
  const cam = take.camera
  return jsxs('div', { className: 'fsh-ch-cam', 'data-testid': 'fsh-chain-camera', children: [
    cam
      ? jsx('p', { className: 'fsh-ch-note', 'data-testid': 'fsh-chain-camera-note', title: 'Camera transfer, measured on the guide and the take', children: cam.note }, 'n')
      : jsx(FwButton, { variant: 'secondary', 'data-testid': 'fsh-chain-measure', disabled: !done || Boolean(chain.busy), title: done ? 'Measure how much of the guide’s camera the take keeps' : 'Only a finished take is measured', onClick: () => void chain.measure(jobId), children: chain.busy === 'measure' ? 'Measuring…' : 'Measure camera' }, 'm'),
    cam ? jsx('div', { className: 'fsh-ch-axes', 'data-testid': 'fsh-chain-axes', children: AXES.map(([key, label, fmt]) => {
      const g = cam.guide && num(cam.guide[key]) ? fmt(cam.guide[key]) : '–', t = cam.take && num(cam.take[key]) ? fmt(cam.take[key]) : '–'
      const kept = cam.transfer && num(cam.transfer[key]) ? ` · keeps ${Math.round(cam.transfer[key] * 100)} %` : ''
      return jsxs('span', { className: 'fsh-ch-ax', 'data-testid': 'fsh-chain-axis', 'data-axis': key, title: `${label}: guide ${g} → take ${t}${kept}`, children: [jsx('span', { className: 'fsh-ch-axl', children: label }, 'l'), jsx('span', { className: 'fsh-ch-axv', children: `${g} → ${t}` }, 'v')] }, key)
    }) }, 'a') : null
  ] })
}

/** The ops of "Use in cut": the take at the end of V1, the guide at the same start on the track above. */
function chainCutOps(state, takeId, takeLabel, guideRef, guideLabel) {
  const tl = state && Array.isArray(state.timelines) ? state.timelines.find(t => t.id === state.active) || state.timelines[0] : null
  const tracks = tl ? tl.tracks.filter(t => t.kind === 'video') : []
  const story = tracks.find(t => t.role === 'storyline') || { id: 'V1', items: [] }
  const above = tracks[tracks.indexOf(story) + 1] || tracks.find(t => t.role === 'overlay') || { id: 'V2' }
  const start = (story.items || []).reduce((n, item) => n + (Number(item.duration_frames) || 0), 0)
  return { start, track: above.id, ops: [
    { op: 'append', clip: { source: { kind: 'take', ref: takeId }, label: String(takeLabel || '').slice(0, 80) } },
    { op: 'insert', track: above.id, at_frame: start, clip: { source: { kind: 'media', ref: guideRef }, label: String(guideLabel || 'Guide').slice(0, 80) } }
  ] }
}

/** One /projects/timeline/apply with both clips; answers { ok, text }. */
async function chainToCut(project, chain, job, label) {
  const ref = projectRefForContext(project)
  const guide = chain.guide
  if (!ref || !guide) return { ok: false, text: 'This take has no guide' }
  // The guide clip is a file of the artist's folders: registered like Cut's own footage (file:<sha256>).
  const reg = await rest('/projects/timeline/footage/add', { method: 'POST', body: { project_ref: ref, paths: [guide.path] }, timeoutMs: 120_000 }).catch(() => null)
  const guideRef = reg && Array.isArray(reg.footage) && reg.footage[0] && reg.footage[0].ref ? reg.footage[0].ref : guide.media_id
  const guideName = guide.label || 'Guide'
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const read = await rest('/projects/timeline/read', { method: 'POST', body: { project_ref: ref, resolve: false }, timeoutMs: 30_000 })
    if (!read || read.error) return { ok: false, text: tidyError(String((read && read.error && (read.error.message || read.error)) || 'The cut could not be read')) }
    const plan = chainCutOps(read.state, job.id, label, guideRef, guideName)
    const body = { project_ref: ref, expected_revision: Number(read.revision) || 0, by: 'artist', label: `Video: ${label} on V1, guide ${guideName} on ${plan.track}`.slice(0, 120), ops: plan.ops }
    const out = await rest('/projects/timeline/apply', { method: 'POST', body, timeoutMs: 60_000 })
    const code = out && out.error && (out.error.code || '')
    if (code === 'timeline_conflict' && attempt === 0) continue
    if (!out || out.error) return { ok: false, text: tidyError(String((out && out.error && (out.error.message || out.error)) || 'The take could not be placed')) }
    return { ok: true, revision: out.revision, text: `${label} is on V1 and its guide on ${plan.track} at the same start · Ctrl+Z in Cut undoes both` }
  }
  return { ok: false, text: 'The cut changed meanwhile' }
}

const CHAIN_VIEW_CSS = `
.fsh-chain-shoot{min-width:0}
.fsh-ch-shoot-t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.fsh-ch-cam{display:grid;gap:4px;min-width:0}
.fsh-ch-note{margin:0;font-size:var(--fw-fs,.75rem);line-height:1rem;color:var(--fw-t1)}
.fsh-ch-axes{display:flex;flex-wrap:wrap;gap:4px 10px;min-width:0}
.fsh-ch-ax{display:inline-flex;gap:4px;align-items:baseline;font-variant-numeric:tabular-nums}
.fsh-ch-axl{font-size:var(--fw-fs-sm,.6875rem);color:var(--fw-t2)}
.fsh-ch-axv{font-size:var(--fw-fs,.75rem);color:var(--fw-t1)}
`

export { CHAIN_VIEW_CSS, ChainShootButton, ChainTakeCamera, chainCutOps, chainToCut };
