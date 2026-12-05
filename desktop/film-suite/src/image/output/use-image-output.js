// Image output (board E19, w3-image item 2): Upscale in the Edit tool bar (2x / 4x with the local
// SeedVR2; the result is a NEW picture of the same work, opened in Edit) and Export… in the File row
// (PNG 8/16, JPEG, WebP, TIFF 8/16, size, metadata on/off; written to the project's exports). The
// backend routes exist (/image/upscale, /image/export); the agent tools continuo_image_upscale and
// continuo_image_export (ROUTE_TOOLS) call the same routes with the same bodies (exportBody).
import { rest } from "../../shared/api/runtime.js";
import { FwButton, FwNumber, FwSelect } from "../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
const errText = (error, fallback) => { const raw = String((error && error.message) || error || ''); const m = raw.match(/"message"\s*:\s*"([^"]{1,200})"/); return (m ? m[1] : raw.replace(/^\d+:\s*/, '').slice(0, 200)) || fallback }
const TERMINAL = new Set(['published', 'failed', 'cancelled', 'quarantined'])
const POLL_MS = 1500
const POLL_ROUNDS = 400
// The export formats as the File row offers them (route image/export: format + bit_depth).
export const EXPORT_FORMATS = [
  { id: 'png8', label: 'PNG 8-bit', format: 'png', bit_depth: 8 },
  { id: 'png16', label: 'PNG 16-bit', format: 'png', bit_depth: 16 },
  { id: 'jpeg', label: 'JPEG', format: 'jpeg', quality: true },
  { id: 'webp', label: 'WebP', format: 'webp', quality: true },
  { id: 'tiff8', label: 'TIFF 8-bit', format: 'tiff', bit_depth: 8 },
  { id: 'tiff16', label: 'TIFF 16-bit', format: 'tiff', bit_depth: 16 }
]
export const EXPORT_DEFAULT = { kind: 'png8', quality: 90, size: 'original', long: 2048, percent: 50, metadata: true }
const SIZE_LABEL = { original: 'Original size', long_edge: 'Long edge', percent: 'Percent' }

/** The /image/export body for these settings. */
// M-43: `pixels` is the picture as Edit shows it ({ png_b64, sha256, recipe }); without it the file is the
// published picture (the backend refuses that when the picture has saved edits, unless `original`).
export function exportBody(scope, jobId, s, name = '', pixels = null, original = false) {
  const f = EXPORT_FORMATS.find(x => x.id === s.kind) || EXPORT_FORMATS[0]
  return { schema: 'studio.image-export-request/1', owner_scope: scope, source: { image_producer_job_id: jobId }, ...(pixels ? { pixels } : {}), ...(original ? { original: true } : {}), format: f.format,
    ...(f.bit_depth ? { bit_depth: f.bit_depth } : {}), ...(f.quality ? { quality: s.quality } : {}),
    size: s.size === 'long_edge' ? { mode: 'long_edge', value: s.long } : s.size === 'percent' ? { mode: 'percent', value: s.percent } : { mode: 'original' },
    metadata: Boolean(s.metadata), ...(name ? { name: String(name).slice(0, 100) } : {}) }
}

export function useImageOutput(ctx) {
  const [up, setUp] = useState(null) // { state, factor, text?, jobId? }
  const [exp, setExp] = useState({ ...EXPORT_DEFAULT })
  const [expOpen, setExpOpen] = useState(false)
  const [expJob, setExpJob] = useState(null) // { state: 'saving' | 'done' | 'failed', text }
  const seqRef = useRef(0)
  const canUpscale = Boolean(ctx.ownerScope && ctx.stageId && ctx.selDoc)
  const upBusy = Boolean(up && (up.state === 'sending' || up.state === 'queued' || up.state === 'running'))
  const upWhy = !canUpscale ? 'No picture of this project open' : upBusy ? 'An upscale is running' : ''

  // ---- Upscale: POST /image/upscale, poll the producer job, open the new picture in Edit ----
  const upscale = async factor => {
    if (upWhy) return { ok: false, reason: upWhy }
    if (factor !== 2 && factor !== 4) return { ok: false, reason: 'Upscale is 2x or 4x' }
    const seq = ++seqRef.current, scope = ctx.ownerScope, source = ctx.stageId
    setUp({ state: 'sending', factor })
    try {
      let s = await rest('/image/upscale', { method: 'POST', body: { schema: 'studio.image-upscale-request/1', owner_scope: scope, operation_id: 'imgop_' + hex(16), source: { image_producer_job_id: source }, factor }, timeoutMs: 60_000 })
      if (!s || s.error || !s.image_producer_job_id) throw new Error((s && s.error && s.error.message) || 'The upscale was not accepted')
      const jobId = s.image_producer_job_id, size = `${s.width} × ${s.height}`
      for (let round = 0; round < POLL_ROUNDS && !TERMINAL.has(s.state); round++) {
        if (seq !== seqRef.current) return { ok: false, reason: 'Replaced' }
        setUp({ state: s.state === 'queued' ? 'queued' : 'running', factor, jobId, size })
        await new Promise(r => setTimeout(r, POLL_MS))
        s = await rest('/projects/image-producer/status', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_status', owner_scope: scope, image_producer_job_id: jobId }, timeoutMs: 30_000 })
        if (!s || s.error) throw new Error((s && s.error && s.error.message) || 'The upscale status could not be read')
      }
      if (s.state !== 'published') throw new Error(s.failure_reason || s.quarantine_reason || (s.state === 'failed' ? 'The image engine could not upscale' : 'The upscale did not finish in time'))
      if (seq !== seqRef.current) return { ok: false, reason: 'Replaced' }
      setUp({ state: 'done', factor, jobId, size })
      if (ctx.openResult) await ctx.openResult(jobId, `Upscale ${factor}×`)
      return { ok: true, job_id: jobId, size }
    } catch (error) {
      const text = errText(error, 'The upscale failed')
      if (seq === seqRef.current) setUp({ state: 'failed', factor, text })
      return { ok: false, reason: text }
    }
  }
  const upTitle = f => (upWhy ? upWhy : `Upscale ${f}× (a new picture; the Original stays)`)
  const upLine = up && up.state !== 'done' ? jsxs('div', { className: cn('fw-out-line', up.state === 'failed' && 'is-err'), role: up.state === 'failed' ? 'alert' : 'status', 'data-testid': 'fw-upscale-job', 'data-state': up.state, children: [
    jsx('span', { className: 'fw-grow', children: up.state === 'failed' ? up.text : up.state === 'sending' ? `Upscale ${up.factor}×…` : `Upscale ${up.factor}× · ${up.size || ''}`.trim() }, 't'),
    up.state === 'failed' ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-upscale-close', onClick: () => setUp(null), children: 'OK' }, 'x') : null
  ] }, 'upline') : null
  // The Upscale button sits in the Edit tool rail (E19 G1: Relight, Upscale); its menu offers 2x / 4x.
  const [menu, setMenu] = useState(false)
  // M-44: the menu closes on Escape wherever focus is (a click leaves it on the rail button, outside the
  // menu) and on any click outside it; no scrim, so a click on the rail reaches its tool at once.
  const upBtnRef = useRef(null), upMenuRef = useRef(null)
  useEffect(() => {
    if (!menu) return undefined
    const key = e => { if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); setMenu(false); if (upBtnRef.current) upBtnRef.current.focus({ preventScroll: true }) } }
    const away = e => { const m = upMenuRef.current, b = upBtnRef.current; if ((m && m.contains(e.target)) || (b && b.contains(e.target))) return; setTimeout(() => setMenu(false), 0) }
    window.addEventListener('keydown', key, true)
    // Closed after the click went through: closing re-renders the rail, which detaches the icon under
    // the pressed tool, and React then drops that click (measured: click target detached).
    document.addEventListener('click', away, true)
    return () => { window.removeEventListener('keydown', key, true); document.removeEventListener('click', away, true) }
  }, [menu])
  const railButton = jsx('button', { ref: upBtnRef, type: 'button', className: cn('fw-btn fw-btn-ghost fw-btn-icon fw-tool', upBusy && 'is-busy'), 'data-tool': 'upscale', 'data-testid': 'fw-upscale', 'aria-label': 'Upscale', 'aria-haspopup': 'menu', 'aria-expanded': menu, 'aria-disabled': upWhy && !upBusy ? 'true' : undefined, title: upWhy || 'Upscale: 2× or 4× as a new picture', onClick: () => { if (!upWhy) setMenu(!menu) }, children: jsx('svg', { className: 'fw-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', dangerouslySetInnerHTML: { __html: '<path d="M4 20V14M4 20h6M4 20l7-7M20 4v6M20 4h-6M20 4l-7 7"/>' } }) }, 'upscale')
  const railMenu = menu ? jsxs('div', { ref: upMenuRef, className: 'fw-up-menu', role: 'menu', 'aria-label': 'Upscale', 'data-testid': 'fw-upscale-menu', onKeyDown: e => {
    const items = [...e.currentTarget.querySelectorAll('[role=menuitem]')], i = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; if (n) n.focus() }
  }, children: [
    ...[2, 4].map(f => jsx('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'data-testid': `fw-upscale-${f}x`, title: upTitle(f), onClick: () => { setMenu(false); void upscale(f) }, children: `Upscale ${f}×` }, f))
  ] }, 'upmenu') : null

  // ---- Export… ----
  const exportNow = async (over = {}) => {
    const s = { ...exp, ...over }
    if (!ctx.ownerScope || !ctx.stageId) return { ok: false, reason: 'No picture of this project open' }
    setExpJob({ state: 'saving', text: 'Writing…' })
    try {
      // M-43: the file is what Edit shows. An edited picture is flattened exactly like Accept as version.
      const shown = ctx.shown ? await ctx.shown() : { pixels: null }
      if (shown && shown.why) throw new Error(shown.why)
      const pixels = shown && shown.pixels ? shown.pixels : null
      const r = await rest('/image/export', { method: 'POST', body: exportBody(ctx.ownerScope, ctx.stageId, s, ctx.name ? ctx.name() : '', pixels), timeoutMs: 120_000 })
      if (!r || r.error) throw new Error((r && r.error && r.error.message) || 'The export failed')
      const as = r.shown ? 'as shown' : 'Original'
      const text = `${r.file} · ${r.width} × ${r.height} · ${as}`
      setExpJob({ state: 'done', text, file: r.file })
      return { ok: true, file: r.file, width: r.width, height: r.height, bit_depth: r.bit_depth, format: r.format, metadata: r.metadata, shown: Boolean(r.shown) }
    } catch (error) {
      const text = errText(error, 'The export failed')
      setExpJob({ state: 'failed', text })
      return { ok: false, reason: text }
    }
  }
  const fmt = EXPORT_FORMATS.find(x => x.id === exp.kind) || EXPORT_FORMATS[0]
  const set = patch => setExp(e => ({ ...e, ...patch }))
  const exportChanged = JSON.stringify(exp) !== JSON.stringify(EXPORT_DEFAULT)
  const row = (label, control, testid) => jsxs('div', { className: 'fw-prow', 'data-testid': testid, children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsx('div', { className: 'fw-pctl', children: control }, 'c')] }, testid)
  const exportPanel = expOpen ? jsxs('div', { className: 'fw-export', role: 'group', 'aria-label': 'Export', 'data-testid': 'fw-export', children: [
    row('Format', jsx(FwSelect, { label: 'Format', value: exp.kind, options: EXPORT_FORMATS.map(f => f.id), labels: Object.fromEntries(EXPORT_FORMATS.map(f => [f.id, f.label])), onChange: v => set({ kind: v }) }), 'fw-export-format'),
    fmt.quality ? row('Quality', jsx(FwNumber, { label: 'Quality', testid: 'fw-export-quality', value: exp.quality, min: 1, max: 100, integer: true, onCommit: v => set({ quality: Math.max(1, Math.min(100, Math.round(v))) }) }), 'fw-export-quality-row') : null,
    row('Size', jsx(FwSelect, { label: 'Size', value: exp.size, options: ['original', 'long_edge', 'percent'], labels: SIZE_LABEL, onChange: v => set({ size: v }) }), 'fw-export-size'),
    exp.size === 'long_edge' ? row('Long edge', jsx(FwNumber, { label: 'Long edge px', testid: 'fw-export-long', value: exp.long, min: 16, max: 16384, integer: true, onCommit: v => set({ long: Math.round(v) }) }), 'fw-export-long-row') : null,
    exp.size === 'percent' ? row('Percent', jsx(FwNumber, { label: 'Percent', testid: 'fw-export-percent', value: exp.percent, min: 1, max: 400, integer: true, onCommit: v => set({ percent: Math.round(v) }) }), 'fw-export-percent-row') : null,
    jsxs('label', { className: 'fw-check', title: 'Write the settings (model, prompt, seed) into the file', children: [jsx('input', { type: 'checkbox', checked: exp.metadata, 'data-testid': 'fw-export-metadata', onChange: e => set({ metadata: e.target.checked }) }, 'i'), jsx('span', { children: 'Metadata' }, 't')] }, 'meta'),
    jsxs('div', { className: 'fw-btnrow', children: [
      exportChanged ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-export-reset', title: 'Reset the export settings', onClick: () => setExp({ ...EXPORT_DEFAULT }), children: 'Reset' }, 'r') : null,
      jsx('span', { className: 'fw-grow' }, 'g'),
      jsx(FwButton, { 'data-testid': 'fw-export-run', disabled: Boolean(expJob && expJob.state === 'saving') || !ctx.stageId, title: ctx.stageId ? 'Write the file into the project exports' : 'No picture open', onClick: () => void exportNow(), children: 'Export' }, 'x')
    ] }, 'btns'),
    expJob ? jsx('p', { className: cn('fw-faint fw-export-note', expJob.state === 'failed' && 'is-err'), role: expJob.state === 'failed' ? 'alert' : 'status', 'data-testid': 'fw-export-note', 'data-state': expJob.state, title: expJob.text, children: expJob.text }, 'note') : null
  ] }, 'export') : null
  const exportButton = jsx(FwButton, { className: 'fw-export-open', 'data-testid': 'fw-export-open', 'aria-expanded': expOpen, title: 'Export the picture as a file', onClick: () => setExpOpen(true) /* w45-s15 IMG-101: opens, never hides the open form */, children: 'Export…' }, 'export-open')
  const agentApi = { upscale: f => upscale(f), export: p => { const over = {}; if (p.format) over.kind = p.format; if (Number.isInteger(p.quality)) over.quality = p.quality; if (p.size) { over.size = p.size.mode; if (p.size.mode === 'long_edge') over.long = p.size.value; if (p.size.mode === 'percent') over.percent = p.size.value } if (typeof p.metadata === 'boolean') over.metadata = p.metadata; if (Object.keys(over).length) setExp(e => ({ ...e, ...over })); return exportNow(over) },
    state: () => ({ upscale: up ? { state: up.state, factor: up.factor, ...(up.jobId ? { job_id: up.jobId } : {}) } : null, export: { ...exp, ...(expJob ? { last: { state: expJob.state, text: String(expJob.text).slice(0, 240) } } : {}) } }) }
  return { railButton, railMenu, upLine, exportButton, exportPanel, agentApi, upBusy }
}

export const OUTPUT_CSS = `
.fw-tool.is-busy{color:var(--fw-accent)}
.fw-up-menu{position:absolute;left:52px;bottom:48px;z-index:40;display:grid;min-width:150px;padding:4px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s1);box-shadow:var(--fw-shadow)}
.fw-out-line{display:flex;align-items:center;gap:8px;min-height:var(--fw-ctl-h,1.75rem);padding:0 8px;font-size:var(--fw-fs,.75rem);color:var(--fw-t3)}
.fw-out-line.is-err{color:var(--fw-err)}
.fw-export{display:grid;gap:8px;min-width:0;padding:8px 0 0}
.fw-export-note{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`
