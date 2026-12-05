// Edit > Masks > Range (Lightroom Classic's Luminance / Color / Depth Range): the panel block of a
// selected range component and its eyedropper on the canvas. Luminance and Depth: a range bar with
// two handles (the band that is fully in) and Smoothness (the fall-off outside it); the eyedropper
// sets the band from a click (the sampled value +/- 0.1) or from a dragged area (its min .. max).
// Values are 0..1: luminance is the lightness (cube root of linear luminance) of the picture in the
// develop working space after white balance and exposure; depth is 0 near .. 1 far.
// Color: up to 5 samples (a click sets one, Shift+click adds one, a drag samples an area) and Refine
// (how far from the samples a colour still counts, OkLab distance); the samples show as pins.
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { FwButton } from "../../../shared/ui/primitives/slider.js";
import { useRef, useState } from "../../../shared/util/react.js";
import { COLOR_REFINE, MASK_COLOR_SAMPLES_MAX, RANGE_DEFAULT, RANGE_SMOOTH, maskSampleValue } from "../../develop/mask-kinds.js";
import { MASK_RANGE_CSS } from "./mask-range-css.js";
import { GlyphSpinner } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const BAND = { luminance: 'linear-gradient(90deg,#000,#fff)', depth: 'linear-gradient(90deg,#fff,#000)' }
const pct = v => Math.round(v * 100)

export function useMaskRange({ doc, sel, comp, kAt, patchK, gestureRef, on, source, depth }) {
  const [sampling, setSampling] = useState(false)
  const barRef = useRef(null), dragRef = useRef(null)
  const kind = comp && (comp.kind === 'luminance' || comp.kind === 'color' || comp.kind === 'depth') ? comp.kind : null
  const active = Boolean(on && doc && sel && kind)
  const label = { luminance: 'Luminance', color: 'Color', depth: 'Depth' }[kind] || ''
  const setBand = (band, how) => patchK(sel.id, kAt, c => ({ ...c, range: band }), `${sel.name} ${label} Range`, how)
  // The eyedropper (picture px from the stage): a click sets the band around the value, a drag spans the area.
  const sampleAt = info => {
    if (!active) return
    const W = doc.w, H = doc.h
    if (kind === 'color') {
      const r4 = v => Math.round(v * 1e4) / 1e4
      const s = info.box ? { x: r4(info.box[0] / W), y: r4(info.box[1] / H), w: r4(info.box[2] / W), h: r4(info.box[3] / H) } : { x: r4((info.x + 0.5) / W), y: r4((info.y + 0.5) / H) }
      if (info.more && comp.samples.length >= MASK_COLOR_SAMPLES_MAX) return
      patchK(sel.id, kAt, c => ({ ...c, samples: info.more ? [...c.samples, s] : [s] }), `${sel.name} Color Range ${info.more ? 'add sample' : 'sample'}`, 'click')
      return
    }
    const s = info.box ? { x: info.box[0] / W, y: info.box[1] / H, w: info.box[2] / W, h: info.box[3] / H } : { x: (info.x + 0.5) / W, y: (info.y + 0.5) / H, w: 0, h: 0 }
    const v = maskSampleValue(kind, source(), s)
    if (!v) return
    const band = info.box ? [v[0], v[1]] : [Math.max(0, v[0] - 0.1), Math.min(1, v[1] + 0.1)]
    setBand(band.map(x => Math.round(x * 1e4) / 1e4), 'click')
  }
  const valueAt = event => { const r = barRef.current.getBoundingClientRect(); return Math.min(1, Math.max(0, (event.clientX - r.left) / Math.max(1, r.width))) }
  const onDown = event => {
    if (!barRef.current || event.button !== 0) return
    const v = valueAt(event), [lo, hi] = comp.range
    // The nearer handle within 12 px (a 24 px target); inside the band away from both, the band
    // moves; outside it, the nearer handle jumps to the press and follows.
    const r = barRef.current.getBoundingClientRect(), px = Math.abs(v - lo) * r.width, qx = Math.abs(v - hi) * r.width
    const id = Math.min(px, qx) <= 12 ? (px <= qx ? 'lo' : 'hi') : v > lo && v < hi ? 'band' : v <= lo ? 'lo' : 'hi'
    const jump = Math.min(px, qx) > 12 && id !== 'band'
    dragRef.current = { id, v0: jump ? (id === 'lo' ? lo : hi) : v, lo, hi }
    event.currentTarget.setPointerCapture && event.currentTarget.setPointerCapture(event.pointerId)
    const g = gestureRef.current; g.pointer = true; g.id = ''
    onMove(event)
  }
  const onMove = event => {
    const d = dragRef.current
    if (!d) return
    const v = valueAt(event)
    let band
    // The grabbed point keeps its offset to the handle: pressing never makes a handle jump.
    const dv = v - d.v0
    if (d.id === 'lo') band = [Math.min(Math.max(0, d.lo + dv), d.hi), d.hi]
    else if (d.id === 'hi') band = [d.lo, Math.max(Math.min(1, d.hi + dv), d.lo)]
    else { const m = Math.min(1 - d.hi, Math.max(-d.lo, dv)); band = [d.lo + m, d.hi + m] }
    band = band.map(x => Math.round(x * 1e4) / 1e4)
    if (band[0] !== comp.range[0] || band[1] !== comp.range[1]) setBand(band, 'drag')
  }
  const onUp = () => { dragRef.current = null; gestureRef.current.pointer = false }
  const pickRow = hint => (sampling
    ? jsxs('div', { className: 'fw-mask-pickline fw-mask-rangepick', 'data-testid': 'fw-mask-range-picking', children: [
      jsx('span', { className: 'fw-grow', children: hint }, 't'),
      jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-mask-range-pick-done', onClick: () => setSampling(false), children: 'Done' }, 'd')
    ] }, 'picking')
    : jsx('div', { className: 'fw-btnrow fw-btnrow2', children: jsx(FwButton, { icon: 'pipette', 'data-testid': 'fw-mask-range-pick', title: `Sample the ${label.toLowerCase()} on the picture: a click takes the ${{ color: 'colour', depth: 'distance' }[kind] || 'tone'}, a drag the area`, onClick: () => setSampling(true), children: 'Sample' }) }, 'pick'))
  const colorRows = row => {
    const n = comp.samples.length, clear = () => patchK(sel.id, kAt, c => ({ ...c, samples: [] }), `${sel.name} Color Range samples`, 'reset')
    return [
      jsx('style', { children: MASK_RANGE_CSS }, 'css'),
      jsxs(FieldRow, { className: 'fw-devrow' + (n ? ' is-changed' : ''), 'data-control': 'samples', children: [
        jsx('span', { className: 'fw-lbl', title: 'Samples · double-click clears', onDoubleClick: clear, children: 'Samples' }, 'l'),
        jsx('span', { className: 'fw-num-t fw-mask-range-val', 'data-testid': 'fw-mask-color-n', children: `${n} of ${MASK_COLOR_SAMPLES_MAX}` }, 'n'),
        jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': 'fw-mask-color-reset', 'aria-label': 'Clear the samples', title: 'Clear the samples', tabIndex: n ? 0 : -1, 'aria-hidden': n ? undefined : 'true', onClick: clear }, 'r')
      ] }, 'samples'),
      row(COLOR_REFINE, comp.refine, (v, how) => patchK(sel.id, kAt, c => ({ ...c, refine: v }), `${sel.name} Color Range Refine`, how), 'fw-mask-color-refine'),
      pickRow('Click a colour, Shift+click adds')
    ]
  }
  // The colour samples on the canvas (device px from picture px): a point is a ring, an area its box.
  const paint = (g, fx, fy, dpr) => {
    if (!active || kind !== 'color') return
    const W = doc.w, H = doc.h
    for (const s of comp.samples) {
      g.setLineDash([])
      const draw = () => { g.beginPath(); if (s.w > 0 || s.h > 0) g.rect(fx(s.x * W), fy(s.y * H), fx((s.x + s.w) * W) - fx(s.x * W), fy((s.y + s.h) * H) - fy(s.y * H)); else g.arc(fx(s.x * W), fy(s.y * H), 6 * dpr, 0, Math.PI * 2) }
      draw(); g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(0,0,0,.75)'; g.stroke()
      draw(); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke()
    }
  }
  const rows = row => {
    if (!active) return []
    if (kind === 'color') return colorRows(row)
    const [lo, hi] = comp.range, def = RANGE_DEFAULT[kind], moved = lo !== def[0] || hi !== def[1], reset = () => setBand(def, 'reset')
    // Depth: while the picture's depth is read the band waits (busy); a failure says why, with Retry.
    const busy = kind === 'depth' && depth && depth.state !== 'ready' ? (depth.state === 'failed'
      ? jsxs('div', { className: 'fw-mask-pickline fw-mask-rangepick', 'data-testid': 'fw-mask-depth-state', 'data-state': 'failed', role: 'status', children: [
        jsx('span', { className: 'fw-grow', title: depth.text, children: depth.text }, 't'),
        jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-mask-st is-failed', 'data-testid': 'fw-mask-depth-retry', 'aria-label': 'Retry the depth', title: 'Retry the depth', onClick: () => depth.retry() }, 'r')
      ] }, 'depth')
      : jsxs('div', { className: 'fw-mask-pickline fw-mask-rangepick', 'data-testid': 'fw-mask-depth-state', 'data-state': 'reading', role: 'status', children: [
        jsx(GlyphSpinner, {}, 's'), jsx('span', { className: 'fw-grow', children: 'Reading the depth…' }, 't')
      ] }, 'depth')) : null
    const f = comp.smooth / 100 * 0.5, fl = lo > 0 ? Math.min(f, lo) : 0, fr = hi < 1 ? Math.min(f, 1 - hi) : 0
    return [
      jsx('style', { children: MASK_RANGE_CSS }, 'css'),
      jsxs(FieldRow, { className: 'fw-devrow fw-mask-rangerow' + (moved ? ' is-changed' : ''), 'data-control': 'range', children: [
        jsx('span', { className: 'fw-lbl', title: `${label} range · double-click resets`, onDoubleClick: reset, children: 'Range' }, 'l'),
        jsx('span', { className: 'fw-num-t fw-mask-range-val', 'data-testid': 'fw-mask-range-val', children: `${pct(lo)} – ${pct(hi)}` }, 'n'),
        jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': 'fw-mask-range-reset', 'aria-label': `Reset ${label} range`, title: `Reset ${label} range`, tabIndex: moved ? 0 : -1, 'aria-hidden': moved ? undefined : 'true', onClick: reset }, 'r'),
        // The tones outside the band are veiled; Smoothness shows as the veil's soft edge.
        jsxs('div', { ref: barRef, className: 'fw-mask-range', role: 'group', 'aria-label': `${label} range`, 'data-testid': 'fw-mask-range', 'data-kind': kind, style: { background: BAND[kind] }, onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onDoubleClick: reset, children: [
          jsx('span', { className: 'fw-mask-range-veil', style: { left: 0, width: `${Math.max(0, lo - fl) * 100}%` } }, 'vl'),
          fl ? jsx('span', { className: 'fw-mask-range-veil is-soft-l', style: { left: `${(lo - fl) * 100}%`, width: `${fl * 100}%` } }, 'sl') : null,
          fr ? jsx('span', { className: 'fw-mask-range-veil is-soft-r', style: { left: `${hi * 100}%`, width: `${fr * 100}%` } }, 'sr') : null,
          jsx('span', { className: 'fw-mask-range-veil', style: { left: `${Math.min(1, hi + fr) * 100}%`, right: 0 } }, 'vr'),
          jsx('span', { className: 'fw-mask-range-band', style: { left: `${lo * 100}%`, right: `${(1 - hi) * 100}%` } }, 'band'),
          jsx('span', { className: 'fw-mask-range-h', 'data-testid': 'fw-mask-range-lo', style: { left: `${lo * 100}%` } }, 'lo'),
          jsx('span', { className: 'fw-mask-range-h', 'data-testid': 'fw-mask-range-hi', style: { left: `${hi * 100}%` } }, 'hi')
        ] }, 'bar')
      ] }, 'range'),
      row(RANGE_SMOOTH, comp.smooth, (v, how) => patchK(sel.id, kAt, c => ({ ...c, smooth: v }), `${sel.name} ${label} Smoothness`, how), 'fw-mask-range-smooth'),
      busy || pickRow(kind === 'depth' ? 'Click a distance, or drag an area' : 'Click a tone, or drag an area')
    ]
  }
  return { active, title: `${label} Range`, sampling: active && sampling, sampleAt, rows, paint, start: () => setSampling(true), end: () => { if (!sampling) return false; setSampling(false); return true } }
}
