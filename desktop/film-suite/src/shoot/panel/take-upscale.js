// Video page, Take tab: Upscale… (lane w23-vsr, VID-153). RelayVSR is the default video upscaler: a done video take
// becomes a NEW take (POST /generation/take/upscale, the agent's continuo_video_upscale, same body). Every setting is
// the artist's own and nothing is hidden: model (auto / x2 / x4), detail 0.00–1.00, output size (auto, native, 1080p,
// 1440p, 2160p or custom W×H), downscale filter and seed. Choices, defaults, the project's remembered settings and the
// job this take would be (size, frames, memory) come from POST /generation/take/upscale/settings
// (continuo_video_upscale_settings); the page names no model file. Reference: Resolve's Super Scale (factor, detail,
// output size on a clip, rendered as a new file).
import { projectRefForContext, versionedOutputDestination } from "../../project/context/project-state-keys.js";
import { rest } from "../../shared/api/runtime.js";
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { FwButton, FwSelect, FwSlider } from "../../shared/ui/primitives/slider.js";
import { cryptoRandomId } from "../../shared/util/paths/is-url.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../../project/context/request-context.js";

const MODEL_LABELS = { auto: 'Auto', x2: '2×', x4: '4×' }
const SIZE_LABELS = { auto: 'Auto', native: 'As computed', '1080p': '1080p', '1440p': '1440p', '2160p': '2160p', custom: 'Custom' }
const FILTER_LABELS = { lanczos: 'Lanczos', bicubic: 'Bicubic', bilinear: 'Bilinear', area: 'Area', 'nearest-exact': 'Nearest' }

/** Can this take be upscaled? Any done video take with its file (H3, Wan, finished or already upscaled). */
// w28-fix VID-157: a typed Detail value, "0.3" or "0,3"; NaN for an empty or partial text.
const detailOf = text => { const t = String(text).trim().replace(',', '.'); return /^\d*\.?\d+$/.test(t) ? Number(t) : NaN }

function upscaleOffered(job) {
  return Boolean(job && job.savedPath && /\.mp4$/i.test(String(job.savedPath)))
}

const gb = n => `${(Number(n) / 1024 ** 3).toFixed(1)} GB`

/** The body both hands send: only the settings, the take and where the result goes. */
function upscaleBody(wb, job, s) {
  const project = wb.activeProject
  const ref = projectRefForContext(project)
  const dest = versionedOutputDestination(wb.outputFolder, wb.filename)
  const settings = { model: s.model, detail: Number(s.detail), size: s.size, filter: s.filter, seed: Number(s.seed) }
  if (s.size === 'custom') Object.assign(settings, { width: Number(s.width), height: Number(s.height) })
  return { client_request_id: cryptoRandomId(), studio_job_id: job.id, ...settings, ...requestContext([...(wb.approvedRoots || [])], project),
    ...(dest.saveTo !== undefined ? { save_to: dest.saveTo } : {}), ...(dest.requestedBasename !== undefined ? { requested_basename: dest.requestedBasename } : {}),
    ...(ref ? { project_id: ref.project_id, project_ref: ref } : {}) }
}

function FshUpscaleBox({ wb, job }) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState(null)
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(false)
  const [detailDraft, setDetailDraft] = useState(null) // w28-fix VID-157: the typed Detail text while focused
  const [issue, setIssue] = useState('')
  const project = wb.activeProject
  const ref = projectRefForContext(project)
  const scope = ref ? { project_id: ref.project_id, project_ref: ref } : {}
  const settingsOf = v => { const o = { model: v.model, detail: v.detail, size: v.size, filter: v.filter, seed: v.seed }; if (v.size === 'custom') Object.assign(o, { width: v.width, height: v.height }); return o }
  // The plan (output size, frames, memory) follows every change, read from the backend, never computed here.
  useEffect(() => {
    if (!open || !job) return undefined
    let live = true
    const body = { studio_job_id: job.id, settings: s ? settingsOf(s) : {}, ...scope }
    rest('/generation/take/upscale/settings', { method: 'POST', body, timeoutMs: 30_000 }).then(answer => {
      if (!live) return
      if (!answer || answer.error) { setIssue(tidyError(String((answer && answer.error) || 'The settings could not be read.'))); setInfo(answer && answer.options ? answer : info); return }
      setIssue(''); setInfo(answer)
      if (!s) setS({ ...answer.settings, width: answer.plan ? answer.plan.canvas.width : 1920, height: answer.plan ? answer.plan.canvas.height : 1080 })
    }).catch(error => { if (live) setIssue(tidyError(error instanceof Error ? error.message : 'The settings could not be read.')) })
    return () => { live = false }
  }, [open, job && job.id, s && JSON.stringify(settingsOf(s))])
  if (!upscaleOffered(job)) return null
  const set = patch => setS(before => ({ ...before, ...patch }))
  const run = async () => {
    if (busy || !s) return
    setBusy(true); setIssue('')
    const body = upscaleBody(wb, job, s)
    try {
      const payload = await rest('/generation/take/upscale', { method: 'POST', body, timeoutMs: 190_000 })
      const id = payload && payload.details && payload.details.id
      // A refusal keeps its numbers and its fix (vsr_memory names both); only the transport prefix goes.
      if (!id) { setIssue(String((payload && (payload.reason_text || payload.error)) || 'The take could not be upscaled.').replace(/^Generation submission failed: /, '')); return }
      const entry = { key: `${Date.now()}-upscale`, mode: 'text_to_video', args: { take: job.id, ...settingsOf(s) }, providerId: payload.details.provider_id || job.providerId, targetId: payload.details.target_id || '',
        providerLabel: job.providerLabel || '', targetLabel: `Upscale of ${job.targetLabel || 'take'}`, rowContract: 4, expectedProjectId: project ? project.project_id : null,
        approvedRoots: [...(wb.approvedRoots || [])], clientRequestId: body.client_request_id, upscaleOf: job.id }
      wb.applyPayload(id, payload, { mode: 'text_to_video', name: `Upscale · ${job.name || job.id.slice(7, 15)}`, prompt: job.prompt || '', saveTo: body.save_to, entry })
      wb.lastPolled.current.set(id, Date.now())
      setOpen(false)
    } catch (error) {
      setIssue(tidyError(error instanceof Error ? error.message : 'The take could not be upscaled.'))
    } finally { setBusy(false) }
  }
  if (!open) return jsx(FwButton, { 'data-testid': 'fsh-upscale', title: 'Upscale this take into a new take (RelayVSR)', onClick: () => { setS(null); setInfo(null); setIssue(''); setOpen(true) }, children: 'Upscale…' })
  const o = (info && info.options) || null
  const plan = info && info.plan
  const mem = info && info.memory
  const row = (label, control, key) => jsxs('label', { className: 'fsh-up-row', children: [jsx('span', { className: 'fsh-up-l', children: label }, 'l'), jsx('span', { className: 'fsh-up-c', children: control }, 'c')] }, key)
  const fields = s && o ? [
    row('Model', jsx(FwSelect, { label: 'Model', value: s.model, options: o.model, labels: MODEL_LABELS, onChange: v => set({ model: v }) }), 'm'),
    row('Detail', jsxs('span', { className: 'fsh-up-detail', 'data-testid': 'fsh-upscale-detail', children: [
      jsx(FwSlider, { label: 'Detail', value: s.detail, min: o.detail.min, max: o.detail.max, step: o.detail.step, onChange: v => set({ detail: Math.round(v * 100) / 100 }) }, 's'),
      // w28-fix item 4b (VID-157; Resolve's number fields take the typed text until Enter or focus leaves): a text field that
      // keeps what is typed while focused ("0." is no 0.00) and reads either decimal separator ("0,3" = 0.30).
      jsx('input', { type: 'text', inputMode: 'decimal', className: 'fw-input fsh-up-num', 'aria-label': 'Detail value', 'data-testid': 'fsh-upscale-detail-value', value: detailDraft === null ? Number(s.detail).toFixed(2) : detailDraft,
        'aria-invalid': detailDraft !== null && !Number.isFinite(detailOf(detailDraft)) ? 'true' : undefined,
        onFocus: event => setDetailDraft(event.target.value), onBlur: () => setDetailDraft(null),
        onKeyDown: event => { if (event.key === 'Enter') event.currentTarget.blur() },
        onChange: event => { const typed = event.target.value; setDetailDraft(typed); const n = detailOf(typed); if (Number.isFinite(n)) set({ detail: Math.max(0, Math.min(1, Math.round(n * 100) / 100)) }) } }, 'n')] }), 'd'),
    row('Size', jsx(FwSelect, { label: 'Size', value: s.size, options: o.size, labels: SIZE_LABELS, onChange: v => set({ size: v }) }), 'z'),
    s.size === 'custom' ? row('W × H', jsxs('span', { className: 'fsh-up-wh', children: [
      jsx('input', { type: 'number', className: 'fw-input fsh-up-num', 'aria-label': 'Width', 'data-testid': 'fsh-upscale-width', min: o.custom.min, max: o.custom.max, step: 2, value: s.width, onChange: event => set({ width: Number(event.target.value) }) }, 'w'),
      jsx('span', { className: 'fw-faint', children: '×' }, 'x'),
      jsx('input', { type: 'number', className: 'fw-input fsh-up-num', 'aria-label': 'Height', 'data-testid': 'fsh-upscale-height', min: o.custom.min, max: o.custom.max, step: 2, value: s.height, onChange: event => set({ height: Number(event.target.value) }) }, 'h')] }), 'wh') : null,
    row('Resize', jsx(FwSelect, { label: 'Filter', value: s.filter, options: o.filter, labels: FILTER_LABELS, onChange: v => set({ filter: v }) }), 'f'),
    row('Seed', jsx('input', { type: 'number', className: 'fw-input fsh-up-num', 'aria-label': 'Seed', 'data-testid': 'fsh-upscale-seed', min: 0, max: o.seed.max, step: 1, value: s.seed, onChange: event => set({ seed: Math.max(0, Math.floor(Number(event.target.value) || 0)) }) }), 'sd'),
  ] : []
  const readout = plan ? `${MODEL_LABELS[plan.model]} → ${plan.canvas.width}×${plan.canvas.height} · ${plan.frames} frames` : ''
  const memLine = mem ? `Memory ${gb(mem.need_bytes)}${mem.free_bytes != null ? ` · ${gb(mem.free_bytes)} free` : ''}` : ''
  return jsxs('div', { className: 'fsh-finish fsh-upscale', 'data-testid': 'fsh-upscale-box', role: 'group', 'aria-label': 'Upscale', children: [
    jsx('div', { className: 'fsh-up-h', children: 'Upscale · RelayVSR' }, 'h'),
    jsx('div', { className: 'fsh-up-fields', children: fields.filter(Boolean) }, 'fields'),
    readout ? jsx('p', { className: 'fsh-up-out', 'data-testid': 'fsh-upscale-plan', title: 'Output size keeps the take\'s aspect', children: readout }, 'p') : null,
    memLine ? jsx('p', { className: 'fsh-up-out', 'data-testid': 'fsh-upscale-memory', 'data-fits': mem && mem.fits === false ? 'false' : 'true', children: memLine }, 'm') : null,
    jsxs('div', { className: 'fsh-actions', children: [
      jsx(FwButton, { 'data-testid': 'fsh-upscale-run', disabled: busy || !s, title: 'Make a new take from this one; this take stays as it is', onClick: () => void run(), children: busy ? 'Sending…' : 'Upscale' }, 'go'),
      jsx(FwButton, { variant: 'ghost', 'data-testid': 'fsh-upscale-cancel', onClick: () => setOpen(false), children: 'Cancel' }, 'x')
    ] }, 'a'),
    issue ? jsx('p', { className: 'fsh-why', role: 'alert', 'data-testid': 'fsh-upscale-issue', children: issue }, 'e') : null
  ] })
}

const FSH_UPSCALE_CSS = `
.fsh-up-row{display:grid;grid-template-columns:72px minmax(0,1fr);gap:8px;align-items:center;min-height:var(--fw-ctl-h);min-width:0}
.fsh-up-l{color:var(--fw-t2)}
.fsh-up-h{font-weight:600;color:var(--fw-t1)}
.fsh-up-row .fsh-up-num{text-align:right}
.fsh-up-c{display:block;min-width:0}
.fsh-up-c>.fw-select{width:100%}
.fsh-up-fields{display:grid;gap:6px;min-width:0}
.fsh-up-detail{display:grid;grid-template-columns:minmax(0,1fr) 64px;gap:8px;align-items:center;min-width:0}
.fsh-up-wh{display:flex;gap:6px;align-items:center;min-width:0}
.fsh-up-num{width:64px;font-variant-numeric:tabular-nums}
.fsh-up-out{margin:0;color:var(--fw-t2);font-variant-numeric:tabular-nums}
.fsh-up-out[data-fits=false]{color:var(--fw-warn)}
`

export { FSH_UPSCALE_CSS, FshUpscaleBox, upscaleBody, upscaleOffered };
