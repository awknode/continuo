// Edit > Masks: the mask list, its components, Amount / Invert / Feather and the local sliders;
// the red overlay and the shape handles on the canvas (Resolve's power windows: a new shape starts
// centred and is shaped with its handles). Masks live in the develop document (develop/masks.js),
// so Undo, History, saving with the picture and the agent all go through the develop path.
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { FwButton, FwNumber, FwSection, FwSeg, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { developMasks, developSetMasks } from "../../develop/develop-doc.js";
import { logLuminance } from "../../develop/develop-math.js";
import { resize } from "../../develop/develop-planes.js";
import { segReady } from "../../develop/mask-segs.js";
import { MASK_AMOUNT, MASK_COMPONENTS_MAX, MASK_EDGE, MASK_GROW, MASK_KIND_LABEL, MASK_LOCAL, MASK_MAX, MASK_POINTS_MAX, MASK_REFINE, MASK_WORDS_MAX, maskAiKey, maskChanged, maskComponentRead, maskIsAi, maskLocalDefault, maskNextId, maskPlane, maskRead, masksRead } from "../../develop/masks.js";
import { useMaskFinder } from "./use-mask-finder.js";
import { useMaskBrush } from "./use-mask-brush.js";
import { useMaskRange } from "./use-mask-range.js";
import { useMaskDepth } from "./use-mask-depth.js";
import { useMaskPins } from "./use-mask-pins.js";
import { useMaskOverlay } from "./use-mask-overlay.js";
import { maskSourceKey, maskSourceOf } from "../../develop/mask-kinds.js";
import { COLOR_REFINE, RANGE_DEFAULT, RANGE_SMOOTH } from "../../develop/mask-kinds.js";
import { colorWbMatrix } from "../../develop/groups/color.js";
import { developValues } from "../../develop/develop-doc.js";
import { GlyphSpinner } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const OP_GLYPH = { add: '+', subtract: '−', intersect: '∩' }
const OP_WORD = { add: 'Add', subtract: 'Subtract', intersect: 'Intersect' }
const FEATHER = { id: 'feather', label: 'Feather', min: 0, max: 100, step: 1, def: 50 }
// The overlay is drawn from a small weight plane (masks are resolution-free), stretched over the picture.
const OVERLAY_EDGE = 512
const THUMB_EDGE = 48
// How the selected mask is shown: use-mask-overlay.js (Lightroom's overlay options).

// The list's preview of one mask: its weight as grey (white = full) at most 48 px, redrawn only when the
// shape, the picture size or a segmentation it reads changes. Refine is left out at this size.
function MaskThumb({ m, w, h, src }) {
  const ref = useRef(null), last = useRef('')
  const key = JSON.stringify([m.invert, m.components, m.components.map(k => (k.seg ? segReady(k.seg) : 0)), w, h, maskSourceKey(m, src)])
  useEffect(() => {
    const el = ref.current
    if (!el || last.current === key) return
    const s = Math.min(1, THUMB_EDGE / Math.max(w, h)), tw = Math.max(1, Math.round(w * s)), th = Math.max(1, Math.round(h * s))
    if (el.width !== tw || el.height !== th) { el.width = tw; el.height = th }
    const a = maskPlane({ ...m, refine: 0 }, tw, th, null, src), g = el.getContext('2d'), img = g.createImageData(tw, th), px = img.data
    for (let i = 0, j = 0; i < a.length; i++, j += 4) { const v = Math.round(a[i] * 255); px[j] = v; px[j + 1] = v; px[j + 2] = v; px[j + 3] = 255 }
    g.putImageData(img, 0, 0)
    last.current = key
  }, [key])
  return jsx('canvas', { ref, className: 'fw-mask-thumb', 'data-testid': 'fw-mask-thumb', 'aria-hidden': 'true' })
}
// Every handle hits within 12 screen px: a 24 px target (pins too, use-mask-pins.js).
const HIT_PX = 12
// A new shape, centred (positions 0..1 of the picture; radii a fraction of the long edge).
export const maskShapeNew = kind => maskComponentRead(kind === 'linear'
  ? { kind, a: [0.5, 0.3], b: [0.5, 0.7] }
  : kind === 'brush' ? { kind, strokes: [] }
  : RANGE_DEFAULT[kind] ? { kind, range: RANGE_DEFAULT[kind], smooth: RANGE_SMOOTH.def }
  : kind === 'color' ? { kind, samples: [], refine: COLOR_REFINE.def }
  : { kind, c: [0.5, 0.5], rx: 0.18, ry: 0.18, angle: 0, feather: FEATHER.def })
// The + menu: what the model finds, then what is drawn (Lightroom's order; mockup v3 groups).
const MENU_GROUPS = [
  { id: 'auto', label: 'Automatic', kinds: ['subject', 'sky', 'background', 'object', 'words'] },
  { id: 'drawn', label: 'Drawn', kinds: ['brush', 'linear', 'radial'] },
  { id: 'range', label: 'Range', kinds: ['color', 'luminance', 'depth'] }
]
const MENU_TITLE = { subject: 'Find the main subject', sky: 'Find the sky', background: 'Everything but the subject', object: 'Click the object on the picture, or drag a box around it', words: 'Describe what to find', linear: 'A gradient between two lines', radial: 'An ellipse with a soft edge', brush: 'Paint the mask (Alt erases)', color: 'Select by colour: click the colours on the picture', luminance: 'Select by brightness: a band of tones with a soft edge', depth: 'Select by distance from the camera' }
const compLabel = k => (k.kind === 'words' ? `“${k.text}”` : MASK_KIND_LABEL[k.kind])
const fmt = c => v => { const n = Number(v); if (!Number.isFinite(n)) return ''; const s = (Object.is(n, -0) ? 0 : n).toFixed(c.step < 1 ? 2 : 0); return c.min < 0 && n > 0 ? '+' + s : s }

export function useImageMasks({ doc, dev, commit, gestureRef, endBefore, mode, scope, pictureJob, pixels, bump, redraw }) {
  const masks = developMasks(dev)
  const [selId, setSelId] = useState(0)
  const [selK, setSelK] = useState(0)
  const ov = useMaskOverlay(), overlay = ov.show
  const setOverlay = v => ov.set(cur => ({ show: typeof v === 'function' ? v(cur.show) : v }))
  const cycleOverlay = ov.cycle
  const [menu, setMenu] = useState(null) // null | 'new' | 'add' | 'subtract' | 'intersect'
  // M-44: an open shape menu closes on Escape wherever focus is (the click leaves it on the opener).
  useEffect(() => {
    if (!menu) return undefined
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(null) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [menu])
  const sel = masks.find(m => m.id === selId) || masks[masks.length - 1] || null
  const comp = sel ? sel.components[Math.min(selK, sel.components.length - 1)] || null : null
  const kAt = sel ? Math.min(selK, sel.components.length - 1) : -1
  const on = mode === 'masks' && Boolean(doc)
  const [pick, setPick] = useState(null) // { op, mask: id | null, k: index | null } while Object is placed
  const [words, setWords] = useState(null) // { op, mask: id | null, text }
  const { jobOf, statusOf, retry, probe, kindOff } = useMaskFinder({ doc, masks, scope, pictureJob, bump, redraw })
  const brush = useMaskBrush({ doc, sel, comp, kAt, patchK: (...a) => patchK(...a), gestureRef, on })
  // The picture the range masks read, as the develop engine reads it (white balance, global exposure).
  const srcRef = useRef({ key: '', src: null })
  const source = () => {
    if (!doc || !pixels) return null
    const wb = colorWbMatrix(developValues(dev, 'color')), ex = developValues(dev, 'light').exposure, s = srcRef.current, key = [doc.key, doc.w, doc.h, wb ? wb.flat().join(',') : '', ex].join('|')
    if (s.key !== key || s.px !== pixels) { s.key = key; s.px = pixels; s.src = maskSourceOf(pixels, doc.w, doc.h, wb, ex) }
    return s.src
  }
  const depth = useMaskDepth({ doc, masks, scope, pictureJob, bump, redraw })
  const range = useMaskRange({ doc, sel, comp, kAt, patchK: (...a) => patchK(...a), gestureRef, on, source, depth })
  const selectAt = (id, k) => { setSelId(id); setSelK(k); setPick(null); setWords(null) }
  const pins = useMaskPins({ doc, masks, sel, kAt, on, source, select: selectAt })

  // One History row per gesture: a drag (or quick key repeats) on one thing merges into one row.
  const write = (next, label, how) => {
    if (!doc) return false
    const g = gestureRef.current, now = Date.now(), key = 'mask.' + label
    const merge = how === 'drag' && g.id === key && (g.pointer || now - g.at < 800)
    g.id = how === 'drag' ? key : ''; g.at = now
    endBefore()
    return commit(developSetMasks(dev, next), label, merge)
  }
  const patch = (id, fn, label, how) => write(masks.map(m => (m.id === id ? maskRead({ ...fn(m), id }) : m)), label, how)
  const patchK = (id, k, fn, label, how) => patch(id, m => ({ ...m, components: m.components.map((c, i) => (i === k ? fn(c) : c)) }), label, how)


  // A new mask (op 'new') or a new component of the selected one, from a ready shape.
  const place = (op, shape, label) => {
    if (op === 'new') {
      if (masks.length >= MASK_MAX) return false
      const id = maskNextId(masks)
      const m = maskRead({ id, components: [shape], local: maskLocalDefault() })
      if (!write([...masks, m], `New ${label}`, 'click')) return false
      setSelId(id); setSelK(0)
      return { id, k: 0 }
    }
    if (!sel || sel.components.length >= MASK_COMPONENTS_MAX) return false
    const k = sel.components.length
    patch(sel.id, m => ({ ...m, components: [...m.components, { ...shape, op }] }), `${sel.name} ${OP_WORD[op]} ${label}`, 'click')
    setSelK(k)
    return { id: sel.id, k }
  }
  const choose = (op, kind) => {
    setMenu(null); setPick(null); setWords(null)
    if (kind === 'object') { setPick({ op, mask: op === 'new' ? null : sel && sel.id, k: null }); return true }
    // Color Range starts with the eyedropper (Lightroom): a mask without a sample selects nothing.
    if (kind === 'color') range.start()
    if (kind === 'words') { setWords({ op, mask: op === 'new' ? null : sel && sel.id, text: '' }); return true }
    return Boolean(place(op, maskComponentRead({ ...maskShapeNew(kind), kind }), MASK_KIND_LABEL[kind]))
  }
  const add = kind => choose('new', kind)
  const addComponent = (op, kind) => choose(op, kind)
  const wordsGo = () => {
    const text = words ? words.text.trim() : ''
    if (!text) return
    const shape = maskComponentRead({ kind: 'words', text })
    if (shape && place(words.op, shape, `“${shape.text}”`)) setWords(null)
  }
  // Object on the picture (picture px): a click adds a point (Alt: a point to leave out), a drag a box.
  const pickAt = info => {
    if (!pick || !doc) return
    const W = doc.w, H = doc.h, pt = { x: Math.min(1, Math.max(0, (info.x + 0.5) / W)), y: Math.min(1, Math.max(0, (info.y + 0.5) / H)), label: info.negative ? 0 : 1 }
    const box = info.box ? [info.box[0] / W, info.box[1] / H, info.box[2] / W, info.box[3] / H] : null
    const m = pick.mask != null ? masks.find(x => x.id === pick.mask) : null
    const cur = m && pick.k != null ? m.components[pick.k] : null
    if (cur && cur.kind === 'object') {
      const next = box ? { ...cur, box, points: undefined } : { ...cur, box: undefined, points: [...(cur.box ? [] : cur.points), pt].slice(-MASK_POINTS_MAX) }
      if (!maskComponentRead(next)) return
      patchK(m.id, pick.k, () => next, `${m.name} Object ${box ? 'box' : info.negative ? 'point out' : 'point'}`, 'click')
      return
    }
    if (!box && info.negative) return
    const shape = maskComponentRead(box ? { kind: 'object', box } : { kind: 'object', points: [pt] })
    const at = shape && place(pick.op, shape, MASK_KIND_LABEL.object)
    if (at) setPick({ op: 'add', mask: at.id, k: at.k })
  }
  const pickEnd = () => { if (range.end()) return true; if (!pick && !words) return false; setPick(null); setWords(null); return true }
  const drop = id => { const m = masks.find(x => x.id === id); if (m) write(masks.filter(x => x.id !== id), `Delete ${m.name}`, 'click') }
  const dropK = k => {
    if (!sel) return
    if (sel.components.length <= 1) { drop(sel.id); return }
    patch(sel.id, m => ({ ...m, components: m.components.filter((_, i) => i !== k) }), `${sel.name} remove ${compLabel(sel.components[k])}`, 'click')
    setSelK(Math.max(0, k - 1)); setPick(null)
  }
  const setLocal = (id, value, how) => { if (sel) patch(sel.id, m => ({ ...m, local: { ...m.local, [id]: value } }), `${sel.name} ${MASK_LOCAL.find(c => c.id === id).label}`, how) }
  const resetLocal = () => { if (sel && maskChanged(sel).length) patch(sel.id, m => ({ ...m, local: maskLocalDefault() }), `Reset ${sel.name}`, 'click') }

  // ---- canvas: the red overlay of the selected mask (its weight before Amount) ----
  const ovRef = useRef({ el: null, key: '' })
  const overlayKey = on && overlay && sel ? JSON.stringify([ov.mode, ov.colour, ov.opacity, sel.invert, sel.refine, sel.components, sel.components.map(k => (k.seg ? segReady(k.seg) : 0)), doc.w, doc.h, maskSourceKey(sel, source())]) : ''
  const logRef = useRef({ src: null, w: 0, h: 0, l: null })
  const overlayLogL = (ow, oh) => () => {
    const c = logRef.current
    if (c.src !== pixels || c.w !== ow || c.h !== oh) { c.src = pixels; c.w = ow; c.h = oh; c.l = pixels ? resize(logLuminance(pixels, doc.w, doc.h), doc.w, doc.h, ow, oh, 'box') : new Float32Array(ow * oh) }
    return c.l
  }
  const paintOverlay = () => {
    const o = ovRef.current, el = o.el
    if (!el) return
    if (!overlayKey) { if (o.key) { el.getContext('2d').clearRect(0, 0, el.width, el.height); o.key = '' } el.dataset.mask = ''; el.style.backdropFilter = ''; return }
    if (o.key === overlayKey) return
    const k = Math.min(1, OVERLAY_EDGE / Math.max(doc.w, doc.h)), ow = Math.max(1, Math.round(doc.w * k)), oh = Math.max(1, Math.round(doc.h * k))
    if (el.width !== ow || el.height !== oh) { el.width = ow; el.height = oh }
    const a = maskPlane(sel, ow, oh, overlayLogL(ow, oh), source()), g = el.getContext('2d'), img = g.createImageData(ow, oh), px = img.data
    ov.fill(px, a, ow, oh)
    // On B&W: the picture under the overlay in black and white.
    el.style.backdropFilter = ov.backdrop
    g.putImageData(img, 0, 0)
    o.key = overlayKey; el.dataset.mask = String(sel.id); el.dataset.mode = ov.mode
  }
  // A stable ref callback: the stage keeps its canvas across renders, the plane is redrawn only when its key changes.
  const paintRef = useRef(paintOverlay)
  paintRef.current = paintOverlay
  const refCb = useRef(null)
  if (!refCb.current) refCb.current = el => { ovRef.current.el = el; ovRef.current.key = ''; if (el) paintRef.current() }
  const overlayRef = refCb.current
  useEffect(() => { paintOverlay() }, [overlayKey])

  // ---- canvas: handles of the selected component (picture px; hit radius in screen px) ----
  const L = doc ? Math.max(doc.w, doc.h) : 1
  const handles = () => {
    if (!on || !comp || (comp.kind !== 'linear' && comp.kind !== 'radial')) return []
    const W = doc.w, H = doc.h
    if (comp.kind === 'linear') {
      const a = [comp.a[0] * W, comp.a[1] * H], b = [comp.b[0] * W, comp.b[1] * H]
      return [{ id: 'a', p: a }, { id: 'b', p: b }, { id: 'm', p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }]
    }
    const c = [comp.c[0] * W, comp.c[1] * H], t = comp.angle * Math.PI / 180, U = [Math.cos(t), Math.sin(t)], V = [-Math.sin(t), Math.cos(t)]
    const rx = comp.rx * L, ry = comp.ry * L, inner = 1 - Math.max(comp.feather / 100, 0.01), s = Math.SQRT1_2 * inner
    // The feather handle sits on the inner ellipse (where the fall-off starts), on its lower right diagonal.
    return [{ id: 'f', p: [c[0] + (U[0] * rx + V[0] * ry) * s, c[1] + (U[1] * rx + V[1] * ry) * s] }, { id: 'c', p: c }, { id: 'rx', p: [c[0] + U[0] * rx, c[1] + U[1] * rx] }, { id: 'rx2', p: [c[0] - U[0] * rx, c[1] - U[1] * rx] },
      { id: 'ry', p: [c[0] + V[0] * ry, c[1] + V[1] * ry] }, { id: 'ry2', p: [c[0] - V[0] * ry, c[1] - V[1] * ry] }, { id: 'rot', p: [c[0] - V[0] * ry, c[1] - V[1] * ry], stalk: 22 }]
  }
  const handleAt = (h, scale) => (h.stalk ? (() => { const t = comp.angle * Math.PI / 180, V = [-Math.sin(t), Math.cos(t)]; return [h.p[0] - V[0] * h.stalk / scale, h.p[1] - V[1] * h.stalk / scale] })() : h.p)
  const dragRef = useRef(null)
  const drawnComp = comp && (comp.kind === 'linear' || comp.kind === 'radial') ? comp : null
  // Object points and box of the selected AI component (+ green, − red like Resolve's strokes).
  const paintAi = (g, fx, fy, dpr) => {
    const k = pick && pick.mask != null ? (masks.find(x => x.id === pick.mask) || { components: [] }).components[pick.k] : comp
    if (!k || k.kind !== 'object') return
    const W = doc.w, H = doc.h
    if (k.box) {
      const x0 = fx(k.box[0] * W), y0 = fy(k.box[1] * H), x1 = fx((k.box[0] + k.box[2]) * W), y1 = fy((k.box[1] + k.box[3]) * H)
      g.setLineDash([]); g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.lineWidth = 1 * dpr; g.strokeStyle = '#fff'; g.strokeRect(x0, y0, x1 - x0, y1 - y0)
      return
    }
    for (const p of k.points) {
      const x = fx(p.x * W), y = fy(p.y * H), r = 6 * dpr
      g.setLineDash([]); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#111'; g.fill(); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke()
      g.beginPath(); g.moveTo(x - 3 * dpr, y); g.lineTo(x + 3 * dpr, y); if (p.label === 1) { g.moveTo(x, y - 3 * dpr); g.lineTo(x, y + 3 * dpr) } g.stroke()
    }
  }
  const maskUi = on && (comp || pick) ? {
    // While Object is placed, the stage sends clicks and boxes here (Alt+click leaves a part out).
    pick: pick ? pickAt : range.sampling ? range.sampleAt : null,
    // A selected Brush component paints (use-mask-brush.js): the stage sends the stroke here.
    brush: pick || range.sampling ? null : brush.stroke,
    // The selected component's handles win; then the pins of the other components (a click selects).
    hit: (x, y, scale) => {
      if (pick || range.sampling) return null
      let best = null, bd = HIT_PX / scale
      if (drawnComp) for (const h of handles()) { const p = handleAt(h, scale), d = Math.hypot(p[0] - x, p[1] - y); if (d <= bd) { bd = d; best = h.id } }
      return best || pins.hit(x, y, scale)
    },
    cursor: id => (id.startsWith('pin:') ? 'pointer' : id === 'c' || id === 'm' ? 'move' : id === 'rot' ? 'grab' : id === 'f' ? 'nwse-resize' : 'crosshair'),
    // phase: 'start' | 'move' | 'end'; one History row per drag.
    drag: (id, x, y, phase) => {
      if (id.startsWith('pin:')) { if (phase === 'start') pins.pick(id); return }
      if (!sel || !comp) return
      const g = gestureRef.current
      if (phase === 'start') { dragRef.current = { id, x0: x, y0: y, comp, k: kAt }; g.pointer = true; g.id = ''; return }
      const d = dragRef.current
      if (!d) return
      if (phase === 'end') { g.pointer = false; dragRef.current = null; return }
      const W = doc.w, H = doc.h, c0 = d.comp, dx = (x - d.x0) / W, dy = (y - d.y0) / H
      let next = c0
      if (c0.kind === 'linear') {
        if (d.id === 'a') next = { ...c0, a: [c0.a[0] + dx, c0.a[1] + dy] }
        else if (d.id === 'b') next = { ...c0, b: [c0.b[0] + dx, c0.b[1] + dy] }
        else next = { ...c0, a: [c0.a[0] + dx, c0.a[1] + dy], b: [c0.b[0] + dx, c0.b[1] + dy] }
      } else {
        const cx = c0.c[0] * W, cy = c0.c[1] * H, t = c0.angle * Math.PI / 180, U = [Math.cos(t), Math.sin(t)], V = [-Math.sin(t), Math.cos(t)]
        const px = x - cx, py = y - cy
        if (d.id === 'c') next = { ...c0, c: [c0.c[0] + dx, c0.c[1] + dy] }
        else if (d.id === 'rx' || d.id === 'rx2') next = { ...c0, rx: Math.abs(px * U[0] + py * U[1]) / L }
        else if (d.id === 'ry' || d.id === 'ry2') next = { ...c0, ry: Math.abs(px * V[0] + py * V[1]) / L }
        else if (d.id === 'rot') { let a = Math.atan2(py, px) * 180 / Math.PI + 90; if (a > 180) a -= 360; next = { ...c0, angle: Math.round(a * 10) / 10 } }
        else if (d.id === 'f') {
          // The inner ellipse through the pointer (ellipse units): Feather = 100 (1 - that radius).
          const q = Math.hypot((px * U[0] + py * U[1]) / Math.max(c0.rx * L, 1e-6), (px * V[0] + py * V[1]) / Math.max(c0.ry * L, 1e-6))
          next = { ...c0, feather: Math.round(Math.min(100, Math.max(0, (1 - q) * 100))) }
        }
      }
      patchK(sel.id, d.k, () => next, d.id === 'f' ? `${sel.name} Feather` : `Shape ${sel.name}`, 'drag')
    },
    // Ants canvas (screen px): f(x, y) maps picture px to device px.
    paint: (g, fx, fy, dpr, scale, hover) => {
      if (!pick) pins.paint(g, fx, fy, dpr)
      if (brush.active && !pick) { brush.paintCursor(g, fx, fy, dpr, scale, hover); return }
      if (range.active && !pick) { range.paint(g, fx, fy, dpr); return }
      if (!drawnComp || pick) { paintAi(g, fx, fy, dpr); return }
      const line = path => { g.setLineDash([]); g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 3 * dpr; path(); g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1 * dpr; path(); g.stroke() }
      const dot = (p, big) => { const r = (big ? 5 : 4) * dpr; g.setLineDash([]); g.beginPath(); g.arc(fx(p[0]), fy(p[1]), r, 0, Math.PI * 2); g.fillStyle = big ? '#fff' : '#111'; g.fill(); g.lineWidth = 1.5 * dpr; g.strokeStyle = big ? '#111' : '#fff'; g.stroke() }
      const W = doc.w, H = doc.h
      if (comp.kind === 'linear') {
        const a = [comp.a[0] * W, comp.a[1] * H], b = [comp.b[0] * W, comp.b[1] * H], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len], far = 2 * L
        const across = (p, dash) => { const path = () => { g.beginPath(); g.moveTo(fx(p[0] - n[0] * far), fy(p[1] - n[1] * far)); g.lineTo(fx(p[0] + n[0] * far), fy(p[1] + n[1] * far)) }; if (dash) { g.setLineDash([5 * dpr, 4 * dpr]); g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(255,255,255,.85)'; path(); g.stroke(); g.setLineDash([]) } else line(path) }
        across(a, false); across(b, false); across([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], true)
        dot(a, false); dot(b, false); dot([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], true)
      } else {
        const c = [comp.c[0] * W, comp.c[1] * H], t = comp.angle * Math.PI / 180, rx = comp.rx * L * scale * dpr, ry = comp.ry * L * scale * dpr
        const ell = k => () => { g.beginPath(); g.ellipse(fx(c[0]), fy(c[1]), Math.max(0.5, rx * k), Math.max(0.5, ry * k), t, 0, Math.PI * 2) }
        line(ell(1))
        const inner = 1 - Math.max(comp.feather / 100, 0.01)
        if (inner > 0.02) { g.setLineDash([5 * dpr, 4 * dpr]); g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(255,255,255,.85)'; ell(inner)(); g.stroke(); g.setLineDash([]) }
        const hs = handles(), rot = hs.find(h => h.id === 'rot'), rp = handleAt(rot, scale)
        line(() => { g.beginPath(); g.moveTo(fx(rot.p[0]), fy(rot.p[1])); g.lineTo(fx(rp[0]), fy(rp[1])) })
        for (const h of hs) if (h.id !== 'f') dot(handleAt(h, scale), h.id === 'c')
        const fh = hs.find(h => h.id === 'f')
        if (fh) { const x = fx(fh.p[0]), y = fy(fh.p[1]), r = 5 * dpr; g.setLineDash([]); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(0,0,0,.75)'; g.stroke(); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke() }
      }
    },
    key: pick ? 'pick|' + JSON.stringify(pick) : [sel.id, kAt, comp.kind === 'brush' ? 'brush:' + comp.strokes.length : JSON.stringify(comp), pins.key()].join('|')
  } : null

  // ---- panel ----
  const localRow = (c, value, set, testid, onReset) => {
    const moved = value !== c.def, reset = onReset || (() => set(c.def, 'reset'))
    return jsxs(FieldRow, { className: 'fw-devrow' + (moved ? ' is-changed' : ''), 'data-control': c.id, children: [
      jsx('span', { className: 'fw-lbl', title: `${c.label} · double-click resets`, onDoubleClick: reset, children: c.label }, 'l'),
      jsx(FwNumber, { label: c.label, testid, steppers: false, value, min: c.min, max: c.max, step: c.step, integer: c.step >= 1, format: fmt(c), onCommit: n => set(n, 'type') }, 'n'),
      jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': `${testid}-reset`, 'aria-label': `Reset ${c.label}`, title: `Reset ${c.label}`, tabIndex: moved ? 0 : -1, 'aria-hidden': moved ? undefined : 'true', onClick: reset }, 'r'),
      jsx('div', { className: 'fw-devrow-track', onPointerDown: () => { const g = gestureRef.current; g.pointer = true; g.id = ''; window.addEventListener('pointerup', () => { g.pointer = false }, { once: true }) }, onDoubleClick: reset, children: jsx(FwSlider, { label: `${c.label} slider`, origin: c.def, track: c.track || null, min: c.min, max: c.max, step: c.step, value, onChange: n => set(n, 'drag') }) }, 's')
    ] }, c.id)
  }
  const kindMenu = (testid, choose1) => jsx('div', { className: 'fw-menu fw-mask-menu', role: 'menu', 'aria-label': 'Shape', 'data-testid': testid, children: MENU_GROUPS.flatMap((grp, gi) => [
    gi ? jsx('div', { className: 'fw-menu-sep', role: 'separator' }, 'sep' + gi) : null,
    jsx('div', { className: 'fw-menu-h', role: 'presentation', children: grp.label }, 'h' + grp.id),
    ...grp.kinds.map(kind => {
      const off = maskIsAi({ kind }) ? kindOff(kind) : ''
      return jsx('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'data-kind': kind, 'aria-disabled': off ? 'true' : undefined, title: off || MENU_TITLE[kind], onClick: () => { if (!off) choose1(kind) }, children: jsx('span', { className: 'fw-grow', children: MASK_KIND_LABEL[kind] + (kind === 'object' || kind === 'words' ? '…' : '') }) }, kind)
    })
  ]) }, testid)
  // A line under the list while Object is placed or words are typed (Esc ends it).
  const pickLine = pick ? jsxs('div', { className: 'fw-mask-pickline', 'data-testid': 'fw-mask-picking', children: [
    jsx('span', { className: 'fw-grow', children: pick.k == null ? 'No object picked' : 'Add point (click) · Leave out (Alt+click)' }, 't'),
    jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-mask-pick-done', onClick: () => setPick(null), children: 'Done' }, 'd')
  ] }, 'pick') : null
  const wordsLine = words ? jsxs('form', { className: 'fw-mask-pickline', 'data-testid': 'fw-mask-words', onSubmit: event => { event.preventDefault(); wordsGo() }, children: [
    jsx('input', { type: 'text', className: 'fw-input fw-grow', 'data-testid': 'fw-mask-words-input', 'aria-label': 'What to find', placeholder: 'What to find…', autoFocus: true, maxLength: MASK_WORDS_MAX, value: words.text, onChange: event => setWords({ ...words, text: event.target.value }), onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setWords(null) } } }, 'i'),
    jsx(FwButton, { type: 'submit', 'data-testid': 'fw-mask-words-go', disabled: !words.text.trim(), children: 'Find' }, 'g')
  ] }, 'words') : null
  // The mask row says it too (also when it is not selected): finding, or the first failure + Retry.
  const rowFail = m => { const k = m.components.find(c => statusOf(c) === 'failed' && jobOf(c)); return k ? { k, text: jobOf(k).text } : null }
  const rowStatus = m => {
    const f = rowFail(m)
    if (f) return jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-mask-st is-failed', 'data-testid': 'fw-mask-retry', 'aria-label': `Retry ${m.name}`, title: `${f.text} Click to retry.`, onClick: () => { for (const c of m.components) if (statusOf(c) === 'failed') retry(c) } }, 'st')
    if (m.components.some(c => maskIsAi(c) && statusOf(c) !== 'found')) return jsx('span', { className: 'fw-mask-st', role: 'status', 'data-testid': 'fw-mask-finding', title: 'Finding…', children: jsx(GlyphSpinner, {}) }, 'st')
    return null
  }
  const compStatus = (m, k, i) => {
    if (!maskIsAi(k)) return null
    const st = statusOf(k), j = jobOf(k)
    if (st === 'finding' || st === 'loading') return jsx('span', { className: 'fw-mask-st', role: 'status', 'data-testid': 'fw-mask-comp-finding', title: 'Finding…', children: jsx(GlyphSpinner, {}) }, 'st')
    if (st === 'failed') return jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-mask-st is-failed', 'data-testid': 'fw-mask-comp-retry', 'aria-label': `Retry ${compLabel(k)}`, title: `${j.text} Click to retry.`, onClick: () => retry(k) }, 'st')
    return null
  }
  const full = masks.length >= MASK_MAX
  const listSection = doc ? jsxs(FwSection, { id: 'masks', testid: 'fw-masks', title: masks.length ? `Masks · ${masks.length}` : 'Masks', fixed: true,
    action: jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fw-mask-new', 'aria-label': 'New mask', 'aria-expanded': menu === 'new', title: full ? `${MASK_MAX} masks at most` : 'New mask', disabled: full, onClick: () => { if (menu !== 'new') probe(); setMenu(menu === 'new' ? null : 'new') } }, 'new'),
    children: [
      menu === 'new' ? kindMenu('fw-mask-new-menu', add) : null,
      masks.length ? jsx('ul', { className: 'fw-masks', children: masks.map(m => {
        const n = maskChanged(m).length, cur = sel && m.id === sel.id
        return jsxs('li', { className: 'fw-mask', children: [
          jsxs('div', { className: 'fw-layer fw-mask-row' + (m.on ? '' : ' is-off'), 'data-testid': 'fw-mask-row', 'data-id': m.id, 'aria-current': cur ? 'true' : undefined, children: [
            jsx(MaskThumb, { m, w: doc.w, h: doc.h, src: source() }, 't'),
            jsxs('button', { type: 'button', className: 'fw-mask-pick', 'data-testid': 'fw-mask-pick', title: `Select ${m.name}`, onClick: () => { setSelId(m.id); setSelK(0) }, children: [
              jsx('b', { children: m.name }, 'b'), jsx('span', { className: 'fw-faint', title: rowFail(m) ? rowFail(m).text : undefined, children: rowFail(m) ? rowFail(m).text : n ? `${n} change${n === 1 ? '' : 's'}` : 'No changes' }, 's')
            ] }, 'p'),
            rowStatus(m),
            jsx(FwButton, { variant: 'ghost', icon: m.on ? 'eye' : 'eye-off', 'data-testid': 'fw-mask-on', 'aria-pressed': m.on, 'aria-label': `${m.name} on`, title: m.on ? `Turn ${m.name} off` : `Turn ${m.name} on`, onClick: () => patch(m.id, x => ({ ...x, on: !x.on }), `${m.name} ${m.on ? 'off' : 'on'}`, 'click') }, 'on'),
            jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fw-mask-delete', 'aria-label': `Delete ${m.name}`, title: `Delete ${m.name}`, onClick: () => drop(m.id) }, 'd')
          ] }, 'row'),
          cur ? jsx('ul', { className: 'fw-mask-comps', children: m.components.map((k, i) => jsxs('li', { className: 'fw-mask-comp', 'data-testid': 'fw-mask-comp', 'data-kind': k.kind, 'data-op': k.op, 'aria-current': i === kAt ? 'true' : undefined, children: [
            jsx('span', { className: 'fw-mask-op', 'aria-label': OP_WORD[k.op], title: OP_WORD[k.op], children: OP_GLYPH[k.op] }, 'o'),
            jsx('button', { type: 'button', className: 'fw-mask-pick', 'data-testid': 'fw-mask-comp-pick', 'data-status': maskIsAi(k) ? statusOf(k) : undefined, title: maskIsAi(k) ? (jobOf(k) && jobOf(k).state === 'failed' ? jobOf(k).text : compLabel(k)) : `Shape ${MASK_KIND_LABEL[k.kind]} on the canvas`, onClick: () => { setSelK(i); setPick(k.kind === 'object' ? { op: 'add', mask: m.id, k: i } : null) }, children: compLabel(k) + (k.invert ? ' · inverted' : '') }, 'p'),
            compStatus(m, k, i),
            jsx(FwButton, { variant: 'ghost', icon: 'swap', 'data-testid': 'fw-mask-comp-invert', 'aria-pressed': k.invert, 'aria-label': `Invert ${compLabel(k)}`, title: `Invert ${compLabel(k)}`, onClick: () => patchK(m.id, i, c => ({ ...c, invert: !c.invert }), `${m.name} invert ${compLabel(k)}`, 'click') }, 'i'),
            jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fw-mask-comp-delete', 'aria-label': `Remove ${compLabel(k)}`, title: m.components.length > 1 ? `Remove ${compLabel(k)}` : `Delete ${m.name}`, onClick: () => dropK(i) }, 'd')
          ] }, i)) }, 'comps') : null
        ] }, m.id)
      }) }, 'list') : jsx('p', { className: 'fw-faint', 'data-testid': 'fw-masks-none', children: 'No masks' }, 'none'),
      sel ? jsx('div', { className: 'fw-btnrow fw-mask-ops', children: ['add', 'subtract', 'intersect'].map(op => jsx(FwButton, { 'data-testid': `fw-mask-${op}`, 'aria-expanded': menu === op, disabled: sel.components.length >= MASK_COMPONENTS_MAX, title: `${OP_WORD[op]} a shape to ${sel.name}`, onClick: () => { if (menu !== op) probe(); setMenu(menu === op ? null : op) }, children: OP_WORD[op] }, op)) }, 'ops') : null,
      sel && menu && menu !== 'new' ? kindMenu('fw-mask-op-menu', kind => addComponent(menu, kind)) : null,
      pickLine, wordsLine
    ] }, 'masks') : null
  const editSection = sel ? jsxs(FwSection, { id: 'mask-edit', testid: 'fw-mask-edit', title: sel.name, fixed: true, children: [
    localRow(MASK_AMOUNT, sel.amount, (v, how) => patch(sel.id, m => ({ ...m, amount: v }), `${sel.name} Amount`, how), 'fw-mask-amount'),
    comp && comp.kind === 'radial' ? localRow(FEATHER, comp.feather, (v, how) => patchK(sel.id, kAt, c => ({ ...c, feather: v }), `${sel.name} Feather`, how), 'fw-mask-feather') : null,
    comp && maskIsAi(comp) ? localRow(MASK_GROW, comp.grow, (v, how) => patchK(sel.id, kAt, c => ({ ...c, grow: v }), `${sel.name} ${compLabel(comp)} Grow`, how), 'fw-mask-grow') : null,
    comp && maskIsAi(comp) ? localRow(MASK_EDGE, comp.edge, (v, how) => patchK(sel.id, kAt, c => ({ ...c, edge: v }), `${sel.name} ${compLabel(comp)} Edge`, how), 'fw-mask-edge') : null,
    localRow(MASK_REFINE, sel.refine, (v, how) => patch(sel.id, m => ({ ...m, refine: v }), `${sel.name} Refine Edge`, how), 'fw-mask-refine'),
    jsxs('div', { className: 'fw-checks', children: [
      jsxs('label', { className: 'fw-check', title: 'Invert the whole mask', children: [jsx('input', { type: 'checkbox', checked: sel.invert, 'data-testid': 'fw-mask-invert', onChange: () => patch(sel.id, m => ({ ...m, invert: !m.invert }), `${sel.name} invert`, 'click') }, 'i'), jsx('span', { children: 'Invert' }, 't')] }, 'inv'),
      jsxs('label', { className: 'fw-check', title: 'Show the pins of the masks on the picture', children: [jsx('input', { type: 'checkbox', checked: pins.show, 'data-testid': 'fw-mask-pins', onChange: () => pins.setShow(!pins.show) }, 'i'), jsx('span', { children: 'Pins' }, 't')] }, 'pins'),
      jsxs('label', { className: 'fw-check', title: 'Show the selected mask (O)', children: [jsx('input', { type: 'checkbox', checked: overlay, 'data-testid': 'fw-mask-overlay', onChange: () => setOverlay(v => !v) }, 'i'), jsx('span', { children: 'Overlay' }, 't')] }, 'ov')
    ] }, 'chk'),
    ...(overlay ? ov.rows(localRow) : [])
  ] }, 'mask-edit') : null
  const changedN = sel ? maskChanged(sel).length : 0
  const localSection = sel ? jsxs(FwSection, { id: 'mask-local', testid: 'fw-mask-local', className: 'fw-dev-sec', title: `${sel.name} · Develop`, fixed: true,
    action: jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-dev-sec-reset', 'data-testid': 'fw-mask-local-reset', 'aria-hidden': changedN ? undefined : 'true', tabIndex: changedN ? 0 : -1, disabled: !changedN, 'aria-label': `Reset ${sel.name}`, title: changedN ? `Reset the sliders of ${sel.name} (one undo step)` : `${sel.name}: nothing to reset`, onClick: resetLocal }, 'r'),
    children: MASK_LOCAL.map(c => localRow(c, sel.local[c.id], (v, how) => setLocal(c.id, v, how), `fw-mask-local-${c.id}`)) }, 'mask-local') : null
  // Lightroom keeps the brush settings in their own block above the mask's Amount.
  const brushRows = brush.rows(localRow)
  const brushSection = brushRows.length ? jsxs(FwSection, { id: 'mask-brush', testid: 'fw-mask-brush', title: 'Brush', fixed: true, children: brushRows }, 'mask-brush') : null
  const rangeRows = range.rows(localRow)
  const rangeSection = rangeRows.length ? jsxs(FwSection, { id: 'mask-range', testid: 'fw-mask-rangesec', title: range.title, fixed: true, children: rangeRows }, 'mask-range') : null
  const section = doc ? [listSection, brushSection, rangeSection, editSection, localSection] : null

  // ---- agent: the whole list, read and replaced like the panel does it (one History row) ----
  const agentSet = raw => {
    const list = (Array.isArray(raw) ? raw : []).filter(m => m && typeof m === 'object').slice(0, MASK_MAX)
    // A kept id changes that mask; a new mask gets the next free id (never one the list names).
    const named = new Set(list.map(m => m.id).filter(id => Number.isInteger(id) && id > 0)), used = new Set()
    let free = maskNextId(masks)
    const withIds = list.map(m => {
      let id = Number.isInteger(m.id) && m.id > 0 && !used.has(m.id) ? m.id : 0
      if (!id) { while (named.has(free) || used.has(free)) free += 1; id = free; free += 1 }
      used.add(id)
      return { ...m, id }
    })
    // The agent never sees segmentations: a kept AI shape that asks the same keeps its found one.
    const known = new Map()
    for (const m of masks) for (const k of m.components) if (maskIsAi(k) && k.seg) known.set(maskAiKey(k), { seg: k.seg, segFor: k.segFor })
    const next = masksRead(withIds.map(m => ({ ...m, components: (Array.isArray(m.components) ? m.components : []).map(k => {
      const r = maskComponentRead(k)
      return r && maskIsAi(r) && known.has(maskAiKey(r)) ? { ...k, ...known.get(maskAiKey(r)) } : k
    }) })))
    if (JSON.stringify(next) === JSON.stringify(masks)) return { changed: false, masks }
    gestureRef.current.id = ''
    endBefore()
    commit(developSetMasks(dev, next), 'Masks (Hermes)', false)
    if (next.length && !next.some(m => sel && m.id === sel.id)) { setSelId(next[next.length - 1].id); setSelK(0) }
    return { changed: true, masks: next }
  }
  // The agent sees whether each AI shape is found (finding | found | failed with the reason).
  const agentMasks = () => masks.map(m => ({ ...m, local: { ...m.local }, components: m.components.map(k => {
    const c = { ...k }
    delete c.seg; delete c.segFor
    if (maskIsAi(k)) { const st = statusOf(k); c.status = st === 'loading' ? 'finding' : st; if (st === 'failed') c.reason = jobOf(k).text }
    // The agent sees whether the picture's depth is read (reading | ready | failed with the reason).
    if (k.kind === 'depth') { c.status = depth.state === 'idle' ? 'reading' : depth.state; if (depth.state === 'failed') c.reason = depth.text }
    return c
  }) }))
  return { brushKey: brush.key, section, maskUi, overlayRef, overlayOn: on && overlay && Boolean(sel), toggleOverlay: () => setOverlay(v => !v), cycleOverlay, agentSet, agentMasks, masks, selected: sel ? sel.id : null, component: sel ? kAt : null, overlayState: ov.agent(), setOverlayState: p => ov.agentSet(p), pinsShown: pins.show, setPins: v => pins.setShow(Boolean(v)), agentSelect: (id, k = 0) => { const m = masks.find(x => x.id === id); if (!m) return false; selectAt(id, Math.max(0, Math.min(m.components.length - 1, k))); return true }, pickEnd, picking: Boolean(pick) }
}
