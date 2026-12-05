// Edit > Generative > Remove background (Photoshop: Properties > Quick actions > Remove Background):
// one action finds the subject (BiRefNet through /image/mask-job, no generation) and adds a layer
// that is only a layer mask (develop/layer-cutout.js). The Original stays; the hidden background
// becomes transparency, shown over a checkerboard and kept by Accept as version (PNG with alpha).
// The mask stays editable (Invert, Feather, Density) and the layer hides or deletes like any other.
import { useEffect, useState } from "../../../shared/util/react.js";
import { FwButton, FwNumber, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { maskJob, maskJobBody, maskJobFailText, maskJobThrownText } from "../../api/mask-job.js";
import { segLoad, segOnReady, segPut, segReady } from "../../develop/mask-segs.js";
import { CUTOUT_DENSITY, CUTOUT_FEATHER, LAYER_CUTOUT, cutoutAlpha, cutoutThumb } from "../../develop/layer-cutout.js";
import { LAYER_MAX, layerNextId } from "../../develop/layers.js";
import { sha256Bytes } from "../../selection/sel-history-max.js";
import { jsx, jsxs } from "react/jsx-runtime";

const SHA = /^[0-9a-f]{64}$/
const b64Bytes = b64 => { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }
const clampTo = (v, r) => Math.round(Math.min(r.max, Math.max(r.min, Number(v) || 0)))

export function useImageCutout({ doc, layers, latest, write, scope, pictureJob, job, setJob }) {
  const [, setTick] = useState(0)
  const cutouts = layers.filter(l => l.op === LAYER_CUTOUT)
  // Stored masks come back when the picture opens; a newly found one redraws the picture.
  const segs = cutouts.map(l => l.seg).join(',')
  useEffect(() => segOnReady(() => setTick(t => t + 1)), [])
  useEffect(() => { for (const sha of segs ? segs.split(',') : []) if (!segReady(sha)) void segLoad(sha) }, [doc ? doc.key : '', segs])
  const has = cutouts.length > 0
  const busy = Boolean(job && job.state !== 'failed')
  const why = !doc ? 'No picture open' : !pictureJob || !scope ? 'Remove background needs a picture from this project'
    : has ? 'The background is already removed' : busy ? 'An edit is running' : layers.length >= LAYER_MAX ? `At most ${LAYER_MAX} layers` : ''
  const run = async () => {
    if (why) return { ok: false, reason: why }
    const d0 = doc
    setJob({ state: 'running', text: 'Finding the subject…', at: Date.now(), cutout: true })
    try {
      const answer = await maskJob(maskJobBody(scope, pictureJob, { mode: 'background' }))
      if (answer.state !== 'done') { const text = maskJobFailText(answer.state === 'failed' ? answer.error : { code: 'mask_job_timeout' }, 'Remove background'); setJob({ state: 'failed', text }); return { ok: false, reason: text } }
      if (answer.empty || !answer.mask || !answer.mask.png_b64) { const text = 'No subject was found in this picture'; setJob({ state: 'failed', text }); return { ok: false, reason: text } }
      const b64 = answer.mask.png_b64, sha = typeof answer.mask.sha256 === 'string' && SHA.test(answer.mask.sha256) ? answer.mask.sha256 : sha256Bytes(b64Bytes(b64))
      await segPut(sha, b64)
      if (!doc || doc.key !== d0.key) { setJob(null); return { ok: false, reason: 'The picture changed' } }
      const id = layerNextId(latest())
      write([...latest(), { id, op: LAYER_CUTOUT, seg: sha, on: true, invert: false, feather: CUTOUT_FEATHER.def, density: CUTOUT_DENSITY.def }], 'Remove background')
      setJob(null)
      return { ok: true, layer: id, coverage: typeof answer.mask.coverage_pct === 'number' ? answer.mask.coverage_pct : null }
    } catch (error) {
      const text = maskJobThrownText(error, 'Remove background')
      setJob({ state: 'failed', text })
      return { ok: false, reason: text }
    }
  }
  // The agent starts it like the button and reads the layer from the state (a mask job takes seconds).
  const start = () => { if (why) return { ok: false, reason: why }; void run(); return { ok: true } }
  // Layer mask properties: one History row per change; a drag merges into one row.
  const setMask = (id, p, merge = false) => {
    const l = latest().find(x => x.id === id)
    if (!l || l.op !== LAYER_CUTOUT) return null
    const next = { ...l }
    if (typeof p.invert === 'boolean') next.invert = p.invert
    if (p.feather !== undefined) next.feather = clampTo(p.feather, CUTOUT_FEATHER)
    if (p.density !== undefined) next.density = clampTo(p.density, CUTOUT_DENSITY)
    const changed = next.invert !== l.invert || next.feather !== l.feather || next.density !== l.density
    if (changed) write(latest().map(x => (x.id === id ? next : x)), next.invert !== l.invert ? 'Invert layer mask' : next.feather !== l.feather ? 'Layer mask feather' : 'Layer mask density', merge)
    return { changed, mask: { invert: next.invert, feather: next.feather, density: next.density } }
  }
  const ready = l => Boolean(doc && cutoutAlpha(l, doc.w, doc.h))
  const thumb = l => (doc ? cutoutThumb(l, doc.w, doc.h) : null)
  const button = jsx(FwButton, { variant: 'secondary', className: 'fw-gen-cutout-run', 'data-testid': 'fw-gen-cutout', icon: 'object', disabled: Boolean(why), title: why || 'Remove background', onClick: () => { void run() }, children: 'Remove background' }, 'cutout')
  // The mask rows under the layer (Photoshop Properties > Masks: Density, Feather, Invert).
  const slider = (l, key, label, r, unit) => {
    const reset = () => setMask(l.id, { [key]: r.def })
    return jsxs('div', { className: 'fw-prow fw-gen-mrow', 'data-testid': `fw-gen-mask-${key}`, children: [
      jsx('span', { className: 'fw-lbl', title: `${label} · double-click resets`, onDoubleClick: reset, children: label }, 'l'),
      jsxs('div', { className: 'fw-pctl fw-gen-mctl', children: [
        jsx(FwSlider, { label: `${label} slider`, value: l[key], min: r.min, max: r.max, step: 1, onChange: v => setMask(l.id, { [key]: v }, true) }, 's'),
        jsx(FwNumber, { label, testid: `fw-gen-mask-${key}-n`, value: l[key], min: r.min, max: r.max, integer: true, steppers: false, format: v => `${Math.round(v)} ${unit}`, onCommit: v => setMask(l.id, { [key]: v }) }, 'n')
      ] }, 'c')
    ] }, key)
  }
  const maskRows = l => jsxs('div', { className: 'fw-gen-mask', 'data-testid': 'fw-gen-mask', children: [
    jsxs('div', { className: 'fw-prow fw-gen-mrow', children: [
      jsx('span', { className: 'fw-lbl', children: 'Mask' }, 'l'),
      jsx('div', { className: 'fw-pctl', children: jsx(FwButton, { variant: 'secondary', 'data-testid': 'fw-gen-mask-invert', 'aria-pressed': l.invert, title: 'Invert the layer mask', onClick: () => setMask(l.id, { invert: !l.invert }), children: 'Invert' }) }, 'c')
    ] }, 'inv'),
    slider(l, 'density', 'Density', CUTOUT_DENSITY, '%'),
    slider(l, 'feather', 'Feather', CUTOUT_FEATHER, 'px')
  ] }, 'mask')
  const agentLayer = l => ({ id: l.id, operation: 'remove_background', prompt: '', variants: 1, variant: 0, on: l.on, ready: ready(l), mask: { invert: l.invert, feather: l.feather, density: l.density } })
  return { button, maskRows, thumb, ready, start, run, setMask, agentLayer, why, has }
}
