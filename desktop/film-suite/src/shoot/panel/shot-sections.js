// Video page, Shot tab (lane w3-video, board E12/E11): the collapsible sections under Model, Mode,
// Prompt, References and Audio. Each section is one line with its summary while closed, a reset
// only when something differs from the default, and only the options the backend reports:
// the catalog controls of the target plus, where the catalog names a control_extension, the controls
// of POST /generation/<extension>/controls (the same route as the agent tool continuo_h3_controls). An
// option the backend has not rendered yet is offered like any other; that fact is only its tooltip
// (w39-p2-open); the default stays the pinned recipe's (a quality choice); an option the engine lacks is
// disabled with its reason. Upscale and Finishing are a take action (Take tab,
// POST /generation/take/finish). Lane w10-video (board E11): eight sections, all collapsed on open.
// Editing = the model's continuation targets the catalog declares (continuation_role: Off | Extend |
// Prepend | Fill gap, the same target choice as Mode) plus any descriptor control of section "editing";
// Sequence = the target's studio.video-step/1 manifest (GET /generation/video-steps: run, marks, motion
// guide) plus any descriptor control of section "sequence". A section with no declared field is omitted.
import { catalogControlLabel, catalogControls, catalogHasDefault, catalogOptionText, isCatalogMediaKind } from "../../catalog/targets/derive-provider-target.js";
import { rest } from "../../shared/api/runtime.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { FwButton, FwSection, FwSeg } from "../../shared/ui/primitives/slider.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { FshCatalogChips, FshSwitch, fshRow } from "../composer/fsh-prompt-max.js";
import { FshDirectedChips } from "../directed-chips.js";
import { sizeTierText, isSizeTierControl } from "../parts/size-tier-label.js";
import { familyModes } from "../view/shoot-model-groups.js";
import { videoModeFor, videoModes } from "../../catalog/video-modes.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { useValue } from "@hermes/plugin-sdk";
import { $shootShotContext } from "../parts/use-shoot-actions.js";
import { FshPasses, PASSES_CSS, firstPasses, passArgs, passesBlocker } from "./sampling-passes.js";
import { CURVE_CSS, FshSigmaCurve, curveBlocker } from "./sigma-curve.js";
import { secondsText } from "../parts/take-length.js";

/** P3S-4: the same context line Image shows for a + Frame run ("Settings from Script · Scene 1 · Shot 1.1"), or nothing. */
function FshShotContext() {
  const shot = useValue($shootShotContext)
  return shot ? jsx('div', { className: 'fsh-shot-context', 'data-testid': 'fsh-shot-context', 'data-shot': shot.shot_id, title: shot.label, style: { fontSize: 'var(--fw-fs,.75rem)', color: 'var(--ui-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: `Settings from ${shot.label}` }) : null
}

const H3X_SECTIONS_KEY = 'filmSuite.shoot.sections'
const SAMPLING_CATALOG = ['steps', 'sampler_name', 'scheduler']
// The backend's labels, in the page's words ("Recipe" is not a page word: passes).
const H3X_LABELS = { recipe: 'Passes', sigma_shift_video: 'Shift video', sigma_shift_audio: 'Shift audio', turbo_strength: 'Turbo strength' }
const labelOf = control => H3X_LABELS[control.id] || control.label
const H3X_OPTION_WORDS = { native: 'Native', sandwich: 'Sandwich', fast_0903: 'Fast 0903', custom: 'Custom', shark: 'Shark', comfy_kitchen: 'Comfy Kitchen', sage: 'Sage', pytorch: 'PyTorch', off: 'Off', sla: 'SLA', none: 'No cache', t8: 'T8', spectrum: 'Spectrum' }
// The closed camera vocabulary of h3_conditioning.CAMERA_MOVES (Arc L/R, Push In, Shake).
const H3X_CAMERAS = [['', 'None'], ['arc_left', 'Arc left'], ['arc_right', 'Arc right'], ['push_in', 'Push In'], ['shake', 'Shake']]
const cameraArg = id => id === 'arc_left' ? { move: 'arc_shot', direction: 'left' } : id === 'arc_right' ? { move: 'arc_shot', direction: 'right' } : id === 'push_in' ? { move: 'push_in' } : id === 'shake' ? { move: 'shake' } : null
const cameraId = camera => !camera || typeof camera !== 'object' ? '' : camera.move === 'arc_shot' ? (camera.direction === 'right' ? 'arc_right' : 'arc_left') : camera.move === 'push_in' ? 'push_in' : camera.move === 'shake' ? 'shake' : ''
const cameraLabel = camera => (H3X_CAMERAS.find(([id]) => id === cameraId(camera)) || ['', ''])[1]

// A target with extra controls names its descriptor route in the catalog (control_extension); no ids here. A bare
// {provider_id, id} (a take's entry: Use these settings) counts when a loaded descriptor lists it in its targets (w46-b:
// without this the take's extras were never put back).
const isH3x = target => Boolean(target && ((typeof target.control_extension === 'string' && target.control_extension) ||
  (target.id && [...h3xCache.values()].some(d => Array.isArray(d.targets) && d.targets.includes(target.id)))))

// One read per page (the descriptor changes only with the engine); a failed read leaves the catalog controls.
const h3xCache = new Map()
function useH3Descriptor(extension) {
  const [answer, setAnswer] = useState(() => (extension ? h3xCache.get(extension) || null : null))
  useEffect(() => {
    if (!extension || h3xCache.has(extension) || !rest) return undefined
    let live = true
    rest(`/generation/${extension}/controls`, { method: 'POST', body: {}, timeoutMs: 30_000 })
      .then(out => { if (out && Array.isArray(out.controls)) { h3xCache.set(extension, out); if (live) setAnswer(out) } })
      .catch(() => {})
    return () => { live = false }
  }, [extension])
  return extension ? answer : null
}

/** The /submit args the H3 extras add: only values that differ from the backend's default, then count (2-8). */
// Only what the artist changed is sent (a reset removes the key): the pinned graph stays otherwise.
const H3X_KEYS = ['turbo', 'turbo_strength', 'recipe', 'passes', 'sigmas', 'sigma_shift_video', 'sigma_shift_audio', 'engine', 'loras', 'attention', 'sparse', 'sparsity', 'cache']
function h3xArgs(target, h3x) {
  if (!isH3x(target) || !h3x) return {}
  const out = {}
  const values = h3x.values && typeof h3x.values === 'object' ? h3x.values : {}
  for (const id of H3X_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(values, id)) continue
    const value = values[id]
    if (id === 'passes') { if (values.recipe === 'custom') out.passes = passArgs(value); continue }
    if (id === 'sigmas') { if (Array.isArray(value) && value.length) out.sigmas = value.map(Number); continue }
    if (id === 'loras') { const list = (Array.isArray(value) ? value : []).filter(row => row && row.file); if (list.length) out.loras = list.map(row => ({ file: row.file, strength: Number(row.strength) })); continue }
    if (value === '' || value === undefined) continue
    out[id] = value
  }
  if (out.turbo_strength !== undefined && values.turbo === false) delete out.turbo_strength
  if (out.sparsity !== undefined && !['sla', 'native'].includes(values.sparse)) delete out.sparsity
  const camera = cameraArg(h3x.camera)
  if (camera) out.camera = camera
  const count = Number(h3x.count)
  if (Number.isInteger(count) && count >= 2 && count <= 8) out.count = count
  return out
}

/** Why Generate cannot send the H3 extras (w46-b: the passes against Steps), or ''. */
const h3xBlocker = (target, args) => (isH3x(target) ? passesBlocker(args) || curveBlocker(args) : '')

/** The extras recorded in a take's args (Use these settings). */
function h3xFromArgs(args) {
  const values = {}
  for (const key of H3X_KEYS) if (args && Object.prototype.hasOwnProperty.call(args, key)) values[key] = args[key]
  return { values, camera: cameraId(args && args.camera), count: Number.isInteger(args && args.count) ? args.count : 1 }
}

const optionWord = value => (value === null || value === '' ? 'Pinned' : H3X_OPTION_WORDS[value] || String(value))
const numText = value => (Number.isFinite(Number(value)) ? String(Number(value)) : '')

function useSectionOpen() {
  const [open, setOpenState] = useState(() => { const s = storageGet(H3X_SECTIONS_KEY, null); return s && typeof s === 'object' && !Array.isArray(s) ? s : {} })
  const set = (id, next) => { const map = { ...open, [id]: next }; setOpenState(map); storageSet(H3X_SECTIONS_KEY, map) }
  return [open, set]
}

/** One descriptor control as a property row. */
function H3xControl({ control, value, values, setValue }) {
  const testid = 'fsh-h3x-' + control.id
  control = { ...control, label: labelOf(control) }
  const shown = value === undefined ? control.default : value
  if (control.kind === 'boolean') return jsx(FshSwitch, { label: control.label, testid, checked: shown === true, onChange: next => setValue(control.id, next) })
  if (control.kind === 'number') {
    let range = control
    if (control.id === 'sparsity') {
      const sparse = values.sparse === undefined ? 'off' : values.sparse
      if (!control[sparse]) return null
      range = control[sparse]
    }
    if (control.id === 'turbo_strength' && values.turbo === false) return null
    const def = control.id === 'sparsity' ? range.default : control.default
    return fshRow(control.id, control.label, jsx('input', { type: 'number', className: 'fw-input', 'aria-label': control.label, 'data-testid': testid, min: range.min, max: range.max, step: control.step || 0.05,
      title: `${control.label}: ${range.min} to ${range.max}${control.proof === 'untested' ? ' · No render on record' : ''}`, placeholder: numText(def), value: value === undefined || value === null ? '' : String(value),
      onChange: event => setValue(control.id, event.target.value === '' ? undefined : Number(event.target.value)) }))
  }
  if (control.kind === 'select') {
    const options = Array.isArray(control.options) ? control.options : []
    const cur = shown === null ? '' : String(shown)
    return fshRow(control.id, control.label, jsxs('select', { className: 'fw-select', 'aria-label': control.label, 'data-testid': testid, value: cur, onChange: event => setValue(control.id, event.target.value === '' ? null : event.target.value), children: [
      control.default === null ? jsx('option', { value: '', children: 'Pinned' }, '_') : null,
      ...options.map(option => {
        const untested = option.evidence && option.evidence.state !== 'rendered' && option.value !== control.default
        const off = option.state === 'unavailable'
        return jsx('option', { value: String(option.value), disabled: off, 'data-proof': untested ? 'untested' : 'rendered',
          title: off ? option.reason || 'Unavailable' : untested ? `${optionWord(option.value)} · No render on record` : undefined,
          children: optionWord(option.value) + (off ? ' · Unavailable' : '') }, String(option.value))
      })
    ] }))
  }
  return null
}

function H3xLoras({ control, value, setValue }) {
  const rows = Array.isArray(value) ? value : []
  const files = Array.isArray(control.files) ? control.files : []
  const max = Number(control.max) || 8
  const put = next => setValue('loras', next.length ? next : undefined)
  return jsxs('div', { className: 'fsh-h3x-loras', 'data-testid': 'fsh-h3x-loras', children: [
    ...rows.map((row, index) => jsxs('div', { className: 'fsh-h3x-lora', 'data-testid': 'fsh-h3x-lora', children: [
      jsx('select', { className: 'fw-select', 'aria-label': `LoRA ${index + 1}`, value: row.file || '', onChange: event => put(rows.map((r, i) => (i === index ? { ...r, file: event.target.value } : r))),
        children: [jsx('option', { value: '', children: 'No LoRA' }, '_'), ...files.map(file => jsx('option', { value: file, children: String(file).split('/').pop().replace(/\.safetensors$/, '') }, file))] }, 'f'),
      jsx('input', { type: 'number', className: 'fw-input fsh-h3x-str', 'aria-label': `LoRA ${index + 1} strength`, min: 0, max: 2, step: 0.05, value: String(row.strength ?? 1), onChange: event => put(rows.map((r, i) => (i === index ? { ...r, strength: Number(event.target.value) } : r))) }, 's'),
      jsx(FwButton, { icon: 'x', 'aria-label': `Remove LoRA ${index + 1}`, title: 'Remove this LoRA', onClick: () => put(rows.filter((_, i) => i !== index)) }, 'x')
    ] }, index)),
    jsx(FwButton, { icon: 'plus', 'data-testid': 'fsh-h3x-lora-add', disabled: rows.length >= max || !files.length || control.state === 'unavailable', title: !files.length ? 'The engine lists no LoRA for this model' : control.state === 'unavailable' ? control.reason || 'Unavailable' : `Add a LoRA (at most ${max})`, onClick: () => put([...rows, { file: files[0], strength: 1 }]), children: 'LoRA' }, 'add')
  ] })
}

/** Every section of the Shot tab. */
function FshShotSections({ wb, target, steps = [], chainActive = false }) {
  const ext = isH3x(target)
  const descriptor = useH3Descriptor(ext ? target.control_extension : '')
  const [open, setOpen] = useSectionOpen()
  const h3x = wb.h3x || {}
  const values = h3x.values || {}
  const setValue = (id, value) => {
    const next = { ...values }; if (value === undefined) delete next[id]; else next[id] = value
    // w46-b: Custom starts with one pass over every step; leaving Custom drops the passes.
    if (id === 'recipe') { if (value === 'custom' && !Array.isArray(next.passes)) next.passes = firstPasses(dcontrols.find(c => c.id === 'passes') || {}, Number(wb.catalogValue('steps')), String(wb.catalogValue('sampler_name') || '')); if (value !== 'custom') delete next.passes }
    wb.setH3x({ values: next })
  }
  const dcontrols = descriptor ? descriptor.controls : []
  const dOf = section => dcontrols.filter(control => control.section === section)
  const isCat = wb.targetIsCatalog
  const ctl = isCat ? catalogControls(target).filter(control => control.id !== 'prompt' && !isCatalogMediaKind(control.kind) && control.kind !== 'informational') : []
  const catLabel = control => (control.page_label || catalogControlLabel(target, control)).replace(/\s*\(s\)$/, '')
  const catText = control => { const v = wb.catalogValue(control.id); return control.kind === 'select' ? sizeTierText(control, v, catalogOptionText(control, v).replace(/ \(.*\)$/, ''), true) : String(v ?? '') }
  const catChanged = list => list.some(control => catalogHasDefault(control) && String(wb.catalogValue(control.id) ?? '') !== String(control.default))
  const catReset = list => list.forEach(control => { if (catalogHasDefault(control)) wb.setCatalogValue(control.id, control.kind === 'boolean' ? Boolean(control.default) : String(control.default)) })
  const dChanged = list => list.some(control => Object.prototype.hasOwnProperty.call(values, control.id))
  const dReset = list => { const next = { ...values }; list.forEach(control => delete next[control.id]); wb.setH3x({ values: next }) }
  const sampCat = ctl.filter(control => SAMPLING_CATALOG.includes(control.id))
  const genCat = ctl.filter(control => !SAMPLING_CATALOG.includes(control.id))
  const reset = (id, run, testid) => jsx(FwButton, { icon: 'restore', className: 'fsh-sec-reset', 'data-testid': testid, 'aria-label': `Reset ${id}`, title: `Reset ${id} to the defaults`, onClick: run })

  // Generation: length, aspect, size (seed and camera inside, never in the summary).
  const genSummary = isCat
    ? genCat.filter(control => control.id !== 'seed' && control.kind !== 'textarea' && control.kind !== 'boolean').map(control => {
        const t = catText(control)
        // a hand-off's take length (take-length.js) is the take's own, not the whole second of the length control
        return control.id === 'duration_seconds' ? (wb.takeLength ? `${secondsText(wb.takeLength.seconds)} s` : `${t} s`) : control.id === 'megapixels' && !isSizeTierControl(control) ? `${t} MP` : t
      }).filter(Boolean).join(' · ')
    : [wb.durationRaw ? `${wb.durationSeconds} s` : 'Auto length', wb.aspectRatio === 'auto' ? 'Auto aspect' : wb.aspectRatio].join(' · ')
  const genChanged = isCat && catChanged(genCat.filter(control => control.id !== 'seed'))
  const sections = [
    jsx(FwSection, { id: 'generation', testid: 'fsh-sec-generation', className: 'fsh-sec', title: 'Generation', summary: genSummary, open: open.generation === true, onToggle: () => setOpen('generation', open.generation !== true),
      action: genChanged ? reset('Generation', () => catReset(genCat.filter(control => control.id !== 'seed')), 'fsh-sec-reset-generation') : null,
      children: jsx('div', { className: 'fsh-settings', 'data-testid': 'fsh-settings', children: isCat ? jsx(FshCatalogChips, { wb, target }) : jsx(FshDirectedChips, { wb }) }) }, 'generation')
  ]
  const sampD = dOf('sampling')
  // Lane p5b-vid (charter Video decision 1): Sampling is not a Mode. When the selected Mode has a sampling variant
  // (catalog/video-modes.js: a same-mode target that alone declares steps / sampler / scheduler), this section holds
  // the switch to it; choosing it never changes Mode.
  const family = target && target.model_family ? (wb.catalog || []).filter(t => t.provider_id === target.provider_id && t.model_family === target.model_family) : []
  const modeHere = target ? videoModeFor(videoModes(family), target.id) : null
  const variant = modeHere && modeHere.variant ? modeHere.variant : null
  if (!ext && variant) {
    const on = target.id === variant.id
    const steps = sampCat.find(control => control.id === 'steps')
    const summary = on ? [...sampCat.filter(control => control.id !== 'steps').map(catText), steps ? `${catText(steps)} steps` : ''].filter(Boolean).join(' · ') : 'Pinned'
    const pick = next => { const t = next ? variant : modeHere.target; if (t.id !== wb.selectedTargetId) wb.selectTarget(t.provider_id, t.id) }
    sections.push(jsx(FwSection, { id: 'sampling', testid: 'fsh-sec-sampling', className: 'fsh-sec', title: 'Sampling', summary, open: open.sampling === true, onToggle: () => setOpen('sampling', open.sampling !== true),
      action: on ? reset('Sampling', () => pick(false), 'fsh-sec-reset-sampling') : null,
      children: jsx('div', { className: 'fsh-chips', children: jsx(FshSwitch, { label: 'Steps, sampler and scheduler', testid: 'fsh-sampling-variant', checked: on, onChange: pick }) }) }, 'sampling'))
  }
  if (ext && (sampCat.length || sampD.length)) {
    const recipe = values.recipe ?? 'native', engine = values.engine ?? 'native'
    // w35-ui GEM-224 (maintainer review): sampler, scheduler and steps are the Generation fields; this row never repeats them,
    // and Turbo | Raw is the preset control under the model (FshPresetSeg), as on Image. It names only what differs here.
    const passText = recipe === 'custom' && Array.isArray(values.passes) ? values.passes.map(row => `${row.steps} ${row.sampler}`).join(' + ') : ''
    const summary = [engine !== 'native' ? optionWord(engine) : '', recipe !== 'native' ? optionWord(recipe) : '', passText, Array.isArray(values.sigmas) ? 'Drawn schedule' : ''].filter(Boolean).join(' · ') || 'Native'
    const sampRow = control => control.kind === 'pass_list'
      ? (recipe === 'custom' ? jsx(FshPasses, { control, value: values.passes, steps: Number(wb.catalogValue('steps')), setValue }, control.id) : null)
      : control.kind === 'sigma_curve'
        ? jsxs('div', { className: 'fsh-curve-row', children: [jsx('span', { className: 'fw-lbl', children: labelOf(control) }, 'l'), jsx(FshSigmaCurve, { control, value: values.sigmas, extension: target.control_extension, steps: Number(wb.catalogValue('steps')),
            scheduler: String(wb.catalogValue('scheduler') || ''), shift: values.sigma_shift_video ?? 12, setValue }, 'c')] }, control.id)
        : jsx(H3xControl, { control, value: values[control.id], values, setValue }, control.id)
    sections.push(jsx(FwSection, { id: 'sampling', testid: 'fsh-sec-sampling', className: 'fsh-sec', title: 'Sampling', summary, open: open.sampling === true, onToggle: () => setOpen('sampling', open.sampling !== true),
      action: catChanged(sampCat) || dChanged(sampD) ? reset('Sampling', () => { catReset(sampCat); dReset(sampD) }, 'fsh-sec-reset-sampling') : null,
      children: jsxs('div', { className: 'fsh-chips', children: [jsx('style', { children: PASSES_CSS + CURVE_CSS }, 'css'), ...sampD.filter(control => control.id !== 'turbo').map(sampRow)] }) }, 'sampling'))
  }
  const loraD = dOf('loras')[0]
  if (ext && loraD) {
    const rows = Array.isArray(values.loras) ? values.loras.filter(row => row && row.file) : []
    sections.push(jsx(FwSection, { id: 'loras', testid: 'fsh-sec-loras', className: 'fsh-sec', title: 'LoRAs', summary: rows.length ? rows.map(row => String(row.file).split('/').pop().replace(/\.safetensors$/, '')).join(' · ') : 'None', open: open.loras === true, onToggle: () => setOpen('loras', open.loras !== true),
      action: rows.length ? reset('LoRAs', () => dReset([loraD]), 'fsh-sec-reset-loras') : null,
      children: jsx(H3xLoras, { control: loraD, value: values.loras, setValue }) }, 'loras'))
  }
  const perfD = dOf('performance')
  if (ext && perfD.length) {
    const summary = [optionWord(values.attention ?? null), (values.sparse ?? 'off') !== 'off' ? `sparse ${optionWord(values.sparse)}` : '', optionWord(values.cache ?? 'none').toLowerCase()].filter(Boolean).join(' · ')
    sections.push(jsx(FwSection, { id: 'performance', testid: 'fsh-sec-performance', className: 'fsh-sec', title: 'Performance', summary, open: open.performance === true, onToggle: () => setOpen('performance', open.performance !== true),
      action: dChanged(perfD) ? reset('Performance', () => dReset(perfD), 'fsh-sec-reset-performance') : null,
      children: jsx('div', { className: 'fsh-chips', children: perfD.map(control => jsx(H3xControl, { control, value: values[control.id], values, setValue }, control.id)) }) }, 'performance'))
  }
  // Upscale and Finishing: what Finish… on a take does (POST /generation/take/finish); nothing here changes Generate.
  if (ext) {
    const fin = { upscale: true, rife: false, ...(h3x.finish || {}) }
    const setFin = patch => wb.setH3x({ finish: { ...fin, ...patch } })
    const finChanged = key => (h3x.finish || {})[key] !== undefined && (h3x.finish || {})[key] !== (key === 'upscale')
    const clear = key => { const next = { ...(h3x.finish || {}) }; delete next[key]; wb.setH3x({ finish: next }) }
    sections.push(jsx(FwSection, { id: 'upscale', testid: 'fsh-sec-upscale', className: 'fsh-sec', title: 'Upscale', summary: fin.upscale ? 'LBH · 1.5 MP' : 'Off', open: open.upscale === true, onToggle: () => setOpen('upscale', open.upscale !== true),
      action: finChanged('upscale') ? reset('Upscale', () => clear('upscale'), 'fsh-sec-reset-upscale') : null,
      children: jsx(FshSwitch, { label: 'Latent upscale · LBH · 1.5 MP (Finish…)', testid: 'fsh-fin-upscale', checked: fin.upscale, onChange: next => setFin({ upscale: next }) }) }, 'upscale'))
    sections.push(jsx(FwSection, { id: 'finishing', testid: 'fsh-sec-finishing', className: 'fsh-sec', title: 'Finishing', summary: fin.rife ? 'RIFE · 48 fps' : 'Off', open: open.finishing === true, onToggle: () => setOpen('finishing', open.finishing !== true),
      action: finChanged('rife') ? reset('Finishing', () => clear('rife'), 'fsh-sec-reset-finishing') : null,
      children: jsx(FshSwitch, { label: 'RIFE · 48 fps (Finish…)', testid: 'fsh-fin-rife', checked: fin.rife, onChange: next => setFin({ rife: next }) }) }, 'finishing'))
  }
  // Editing: the continuation targets of this model (catalog continuation_role) + descriptor "editing" controls.
  const edits = family.filter(t => t.continuation_role)
  const editD = dOf('editing')
  if (edits.length || editD.length) {
    const base = familyModes(family.filter(t => !t.continuation_role))[0]
    const editWord = t => familyModes(family).find(m => m.id === t.id)?.label || t.label
    const cur = target && target.continuation_role ? target : null
    const pickEdit = id => { const t = id ? edits.find(x => x.id === id) : base && base.target; if (t && t.id !== wb.selectedTargetId) wb.selectTarget(t.provider_id, t.id) }
    const summary = [cur ? editWord(cur) : 'Off', ...editD.filter(c => Object.prototype.hasOwnProperty.call(values, c.id)).map(c => `${labelOf(c)} ${optionWord(values[c.id])}`)].join(' · ')
    sections.push(jsx(FwSection, { id: 'editing', testid: 'fsh-sec-editing', className: 'fsh-sec', title: 'Editing', summary, open: open.editing === true, onToggle: () => setOpen('editing', open.editing !== true),
      action: cur || dChanged(editD) ? reset('Editing', () => { dReset(editD); pickEdit('') }, 'fsh-sec-reset-editing') : null,
      children: jsx('div', { className: 'fsh-chips', children: [
        edits.length ? fshRow('edit', 'Edit', jsxs('select', { className: 'fw-select', 'aria-label': 'Edit', 'data-testid': 'fsh-edit', value: cur ? cur.id : '', title: 'Edit: the same choice as Mode', onChange: event => pickEdit(event.target.value),
          children: [jsx('option', { value: '', children: 'Off' }, '_'), ...edits.map(t => jsx('option', { value: t.id, children: editWord(t) }, t.id))] })) : null,
        ...editD.map(control => jsx(H3xControl, { control, value: values[control.id], values, setValue }, control.id))
      ] }) }, 'editing'))
  }
  // Sequence: what the target's video-step manifest declares (the shot chain).
  const step = (steps || []).find(item => target && item.id === target.id && item.provider_id === target.provider_id) || null
  const seqD = dOf('sequence')
  if (step || seqD.length) {
    const kf = step && step.keyframes ? step.keyframes : null
    const rows = step ? [
      ['Run', chainActive ? 'Chain' : 'Single shot'],
      kf ? ['Marks', `up to ${kf.max}${kf.placement === 'first_last' ? ' · first and last' : ''}`] : null,
      ['Motion guide', step.motion_guide ? `${step.motion_guide.max} clip` : 'None'],
      step.frame_grid ? ['Frames', `${step.frame_grid.fps} fps · ${step.frame_grid.min_seconds}–${step.frame_grid.max_seconds} s`] : null
    ].filter(Boolean) : []
    const summary = [chainActive ? 'Chain' : 'Single shot', ...seqD.filter(c => Object.prototype.hasOwnProperty.call(values, c.id)).map(c => `${labelOf(c)} ${optionWord(values[c.id])}`)].join(' · ')
    sections.push(jsx(FwSection, { id: 'sequence', testid: 'fsh-sec-sequence', className: 'fsh-sec', title: 'Sequence', summary, open: open.sequence === true, onToggle: () => setOpen('sequence', open.sequence !== true),
      action: dChanged(seqD) ? reset('Sequence', () => dReset(seqD), 'fsh-sec-reset-sequence') : null,
      children: jsx('div', { className: 'fsh-chips', children: [
        rows.length ? jsx('dl', { className: 'fw-meta fsh-seq-meta', 'data-testid': 'fsh-seq-meta', children: rows.flatMap(([k, v]) => [jsx('dt', { children: k }, k + '-t'), jsx('dd', { title: v, children: v }, k + '-d')]) }, 'm') : null,
        ...seqD.map(control => jsx(H3xControl, { control, value: values[control.id], values, setValue }, control.id))
      ] }) }, 'sequence'))
  }
  // Board order (E11): Generation · Sampling · LoRAs · Upscale · Finishing · Editing · Sequence · Performance.
  const order = ['generation', 'sampling', 'loras', 'upscale', 'finishing', 'editing', 'sequence', 'performance']
  sections.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  return jsx('div', { className: 'fsh-sections', 'data-testid': 'fsh-sections', 'data-engine': descriptor ? descriptor.engine || 'checked' : 'none', children: sections })
}

/** w35-ui GEM-224: Turbo | Raw under the model, the same shared preset control as Image's (fw-seg, data-preset); only for a
 *  model whose descriptor declares the turbo switch. Raw sends turbo false (the backend's own control); Turbo is its default. */
function FshPresetSeg({ wb, target }) {
  const ext = isH3x(target)
  const descriptor = useH3Descriptor(ext ? target.control_extension : '')
  const control = descriptor && Array.isArray(descriptor.controls) ? descriptor.controls.find(c => c.id === 'turbo' && c.kind === 'boolean') : null
  if (!ext || !control) return null
  const values = (wb.h3x && wb.h3x.values) || {}
  const on = values.turbo === undefined ? control.default !== false : values.turbo !== false
  const pick = id => { const next = { ...values }; if ((id === 'turbo') === (control.default !== false)) delete next.turbo; else next.turbo = id === 'turbo'; if (id === 'raw') delete next.turbo_strength; wb.setH3x({ values: next }) }
  return jsx('div', { className: 'fsh-cmode fsh-preset', children: jsx(FwSeg, { label: 'Preset', testid: 'fsh-presets', fill: true, value: on ? 'turbo' : 'raw', onChange: pick,
    options: [{ id: 'turbo', label: 'Turbo', title: 'Turbo: the turbo LoRA, few steps', attrs: { 'data-preset': 'turbo' } }, { id: 'raw', label: 'Raw', title: 'Raw: without the turbo LoRA', attrs: { 'data-preset': 'raw' } }] }) })
}

/** The camera of the next take (Take tab): the closed vocabulary only; None sends no camera. */
function FshCameraField({ wb, target }) {
  if (!isH3x(target)) return null
  return fshRow('camera', 'Camera', jsx('select', { className: 'fw-select', 'aria-label': 'Camera', 'data-testid': 'fsh-h3x-camera', value: (wb.h3x && wb.h3x.camera) || '', title: 'The camera move of the next take (one per shot)',
    onChange: event => wb.setH3x({ camera: event.target.value }), children: H3X_CAMERAS.map(([id, label]) => jsx('option', { value: id, children: label }, id)) }))
}

/** Generate × N (1-8): the count the backend reports for H3 Frames / References. */
function FshCount({ wb, target }) {
  if (!isH3x(target)) return null
  const count = Number(wb.h3x && wb.h3x.count) || 1
  return jsx('select', { className: 'fw-select fsh-count-n', 'aria-label': 'Takes per Generate', 'data-testid': 'fsh-count-n', title: 'Takes per Generate: each take gets the next seed; they run one after another',
    value: String(count), onChange: event => wb.setH3x({ count: Number(event.target.value) }), children: Array.from({ length: 8 }, (_, i) => jsx('option', { value: String(i + 1), children: `× ${i + 1}` }, i)) })
}

export { FshCameraField, FshCount, FshPresetSeg, FshShotContext, FshShotSections, H3X_CAMERAS, cameraLabel, h3xArgs, h3xBlocker, h3xFromArgs, isH3x, labelOf as h3xLabel };
