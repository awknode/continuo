// Edit > Masks > Brush (Lightroom Classic's Masking Brush, Photoshop's brush cursor): painting on the
// canvas adds strokes to the selected Brush component; Alt paints with the other mode (Add <-> Erase).
// A stroke is data (points 0..1 of the picture + Size, Feather, Flow, Density, mode), recorded while
// the pointer moves and kept as one History row; the GPU paints it at picture size (mask-gpu.js).
// [ and ] change Size, Shift+[ and Shift+] Feather. The cursor shows the size ring and, inside it,
// the feather ring (where the soft edge starts), like Lightroom's inner and outer circles.
import { FwSeg } from "../../../shared/ui/primitives/slider.js";
import { useRef, useState } from "../../../shared/util/react.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { BRUSH_CONTROLS, BRUSH_DEFAULT, MASK_STROKES_MAX } from "../../develop/mask-kinds.js";
import { jsx } from "react/jsx-runtime";

const BRUSH_KEY = 'filmSuite.image.maskBrush'
const MODES = [{ id: 'add', label: 'Add', title: 'Paint the mask in (Alt erases)' }, { id: 'erase', label: 'Erase', title: 'Paint the mask out (Alt adds)' }]
const brushRead = () => {
  const v = storageGet(BRUSH_KEY, null), out = { ...BRUSH_DEFAULT, mode: 'add' }
  if (v && typeof v === 'object') { for (const c of BRUSH_CONTROLS) { const n = Number(v[c.id]); if (Number.isFinite(n)) out[c.id] = Math.min(c.max, Math.max(c.min, Math.round(n))) } if (v.mode === 'erase') out.mode = 'erase' }
  return out
}

export function useMaskBrush({ doc, sel, comp, kAt, patchK, gestureRef, on }) {
  const [opts, setOptsState] = useState(brushRead)
  const setOpt = (id, v) => setOptsState(o => { const next = { ...o, [id]: v }; storageSet(BRUSH_KEY, next); return next })
  const liveRef = useRef(null)
  const active = Boolean(on && doc && sel && comp && comp.kind === 'brush')
  const push = L => patchK(L.id, L.k, () => ({ ...L.base, strokes: [...L.base.strokes, { ...L.s, points: L.s.points.slice() }].slice(-MASK_STROKES_MAX) }), `${L.name} ${L.s.mode === 'erase' ? 'Erase' : 'Brush'}`, 'drag')
  // phase: 'start' | 'move' | 'end' (picture px); one History row per stroke.
  const stroke = (x, y, phase, info) => {
    const g = gestureRef.current
    if (phase === 'start') {
      if (!active) return
      const mode = (opts.mode === 'erase') !== Boolean(info && info.alt) ? 'erase' : 'add'
      liveRef.current = { id: sel.id, k: kAt, name: sel.name, base: comp, s: { points: [[x / doc.w, y / doc.h]], size: opts.size, feather: opts.feather, flow: opts.flow, density: opts.density, mode } }
      g.pointer = true; g.id = ''
      push(liveRef.current)
      return
    }
    const L = liveRef.current
    if (!L) return
    if (phase === 'end') { g.pointer = false; liveRef.current = null; return }
    const last = L.s.points[L.s.points.length - 1]
    if (Math.hypot(x - last[0] * doc.w, y - last[1] * doc.h) < 1) return
    L.s.points.push([x / doc.w, y / doc.h])
    push(L)
  }
  // The size ring and the feather ring at the pointer (screen px through fx / fy).
  const paintCursor = (g, fx, fy, dpr, scale, at) => {
    if (!at) return
    const r = Math.max(1, opts.size / 400 * Math.max(doc.w, doc.h) * scale * dpr), hard = r * (1 - opts.feather / 100), x = fx(at[0]), y = fy(at[1])
    const ring = (rr, dash) => { g.setLineDash(dash ? [3 * dpr, 3 * dpr] : []); g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(0,0,0,.85)'; g.beginPath(); g.arc(x, y, rr + dpr, 0, Math.PI * 2); g.stroke(); g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.stroke() }
    ring(r, false)
    if (hard > 1 && hard < r - 1) ring(hard, true)
    g.setLineDash([])
  }
  // [ ] Size, { } (Shift+[ ]) Feather; true when the key was the brush's.
  const key = k => {
    if (!active) return false
    if (k === '[' || k === ']') { setOpt('size', Math.max(1, Math.min(100, opts.size + (k === ']' ? Math.max(1, Math.round(opts.size * 0.1)) : -Math.max(1, Math.round(opts.size * 0.1)))))); return true }
    if (k === '{' || k === '}') { setOpt('feather', Math.max(0, Math.min(100, opts.feather + (k === '}' ? 10 : -10)))); return true }
    return false
  }
  // The panel rows (row(control, value, set, testid) is the mask panel's slider row).
  const rows = row => (active ? [
    jsx(FwSeg, { label: 'Brush mode', testid: 'fw-mask-brush-mode', fill: true, value: opts.mode, onChange: id => setOpt('mode', id), options: MODES.map(m => ({ ...m, attrs: { 'data-mode': m.id } })) }, 'bmode'),
    ...BRUSH_CONTROLS.map(c => row(c, opts[c.id], v => setOpt(c.id, Math.round(v)), `fw-mask-brush-${c.id}`))
  ] : [])
  return { active, stroke: active ? stroke : null, paintCursor, key, rows, opts }
}
