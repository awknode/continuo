// Grading: the colour wheels. The look and the drag follow DaVinci Resolve (a thin hue ring, a dark
// field with a crosshair, a puck that moves relative to the pointer and never jumps on grab); one
// region at a time in four tabs, the layout the artist approved.
// When the panel is wide enough for three usable wheels, Shadows, Midtones and Highlights sit side
// by side (Lightroom's "3-Way" view; Global stays its own view there, as in Lightroom), each with
// its Luminance strip at wheel width under it (Resolve's per-wheel master).
// The puck's distance from the centre is the strength (0..100); its angle the hue (HSV degrees, the
// hue the engine reads), turned like Resolve's wheels and a vectorscope: red at about 11 o'clock,
// yellow left, green below, cyan lower right, blue right, magenta upper right.
import { FwButton, FwSeg, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "../../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

export const GRADE_ZONES = [['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights'], ['global', 'Global']]
const RANGE_ZONES = GRADE_ZONES.slice(0, 3)
// Relative drag: 100 px of pointer travel move the puck 38% of the way to the rim; Shift is five times finer.
const DRAG_PER_PX = 0.0038, FINE = 0.2
// Arrow keys move the puck one strength unit (Shift: a fifth).
const KEY_STEP = 0.01, KEY_FINE = 0.002
// Full strength sits at the inner edge of the hue ring (fraction of the wheel's radius).
export const WHEEL_REACH = 0.88
// Where hue 0 (red) sits: degrees counter-clockwise from 3 o'clock (Rec.709 vectorscope red).
export const WHEEL_RED_AT = 103
// The smallest wheel that stays a precise control: eight puck widths (14 px puck), a hue ring of
// at least 4 px, half a pixel per strength unit for Alt+click. Three of them and two gutters are
// the width the 3-Way view needs (the reset column of the rows stays outside it).
export const WHEEL_MIN_D = 112, WHEEL_GAP = 16, GRADE_RESET_COL = 24
export const GRADE_3WAY_MIN = 3 * WHEEL_MIN_D + 2 * WHEEL_GAP
const hsvRgb = (h, s, v) => { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0) }; return [f(5), f(3), f(1)].map(x => Math.round(x * 255)) }
// The ring: full saturation and brightness like Resolve's (the artist's choice over pastel).
const vecOf = (hue, sat) => { const a = (hue + WHEEL_RED_AT) * Math.PI / 180, r = Math.min(1, sat / 100); return [Math.cos(a) * r, -Math.sin(a) * r] }
// Back from a puck position (x right, y down, 1 = full strength); the hue is kept at the centre.
const valsOf = (x, y, keepHue) => { const r = Math.min(1, Math.hypot(x, y)); return { sat: Math.round(r * 100), hue: r < 0.005 ? keepHue : Math.round((Math.atan2(-y, x) * 180 / Math.PI - WHEEL_RED_AT + 720) % 360) % 360 } }

function paintWheel(el) {
  const dpr = window.devicePixelRatio || 1, n = Math.max(2, Math.round(el.clientWidth * dpr))
  if (el.width === n && el.dataset.painted === '1') return
  el.width = n; el.height = n
  const g = el.getContext('2d'), c = n / 2, rim = c - dpr, inner = c * WHEEL_REACH, gap = 2 * dpr
  g.clearRect(0, 0, n, n)
  g.fillStyle = '#1d1d20'; g.beginPath(); g.arc(c, c, rim, 0, 2 * Math.PI); g.fill()
  // Canvas conic gradients turn clockwise from the start angle; the hues turn counter-clockwise from 3 o'clock.
  const cg = g.createConicGradient(0, c, c)
  for (let i = 0; i <= 24; i++) { const f = i / 24; cg.addColorStop(f, `rgb(${hsvRgb((720 - f * 360 - WHEEL_RED_AT) % 360, 1, 1).join(',')})`) }
  const ring = rim - inner - gap
  g.strokeStyle = cg; g.lineWidth = ring; g.beginPath(); g.arc(c, c, inner + gap + ring / 2, 0, 2 * Math.PI); g.stroke()
  g.fillStyle = '#121214'; g.beginPath(); g.arc(c, c, inner, 0, 2 * Math.PI); g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = dpr
  g.beginPath(); g.moveTo(c - inner, c); g.lineTo(c + inner, c); g.moveTo(c, c - inner); g.lineTo(c, c + inner); g.stroke()
  el.dataset.painted = '1'
}

// Whether the Grading body is wide enough for the 3-Way view: measured on the body itself (its width
// follows the panel, never the view), so the view cannot flip back and forth. A panel drag re-renders
// the module, and the layout effect decides in that same frame (no frame of the old view at the new
// width); the observer covers window resizes.
// `compact`: the four region names do not fit the tab strip at 13 px (each needs its text and 6 px
// padding on both sides); the tabs then show Lightroom's tone circles (named in their tooltips).
let gradeMeasure = null
function gradeTextFits(el) {
  const bar = el.querySelector('.fw-grade-tabs'), bs = bar ? [...bar.querySelectorAll('button')] : []
  if (bs.length !== GRADE_ZONES.length) return true
  if (!gradeMeasure) gradeMeasure = document.createElement('canvas').getContext('2d')
  // Every name semibold (the look of a changed region, so a change never switches the strip), at
  // least 8 px between two names and 4 px to the strip's edges.
  const cs = getComputedStyle(bs[0])
  gradeMeasure.font = `600 ${cs.fontSize} ${cs.fontFamily}`
  const need = GRADE_ZONES.reduce((n, [, l]) => n + Math.ceil(gradeMeasure.measureText(l).width), 0) + 3 * 8 + 2 * 4
  bar.dataset.need = String(need)
  return bar.clientWidth >= need
}
export function useGradeWide() {
  const [view, setView] = useState({ wide: false, compact: false })
  const elRef = useRef(null), obsRef = useRef(null)
  const read = el => { const wide = el.clientWidth - GRADE_RESET_COL >= GRADE_3WAY_MIN, compact = !wide && !gradeTextFits(el); setView(v => (v.wide === wide && v.compact === compact ? v : { wide, compact })) }
  const ref = useCallback(el => {
    if (obsRef.current) { obsRef.current.disconnect(); obsRef.current = null }
    elRef.current = el
    if (!el) return
    read(el)
    const ro = new ResizeObserver(() => read(el)); ro.observe(el); obsRef.current = ro
  }, [])
  useLayoutEffect(() => { const el = elRef.current; if (el) read(el) })
  return { ...view, ref }
}

// One wheel: the same drag, Alt+click, double-click reset and keys in both views.
function GradeWheel({ zone, vals, onWheel, onPointer, onSelect, testid }) {
  const canvasRef = useRef(null), dragRef = useRef(null)
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return undefined
    paintWheel(el)
    const ro = new ResizeObserver(() => paintWheel(el)); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const label = (GRADE_ZONES.find(z => z[0] === zone) || ['', ''])[1]
  const sat = vals[`${zone}Sat`], hue = vals[`${zone}Hue`], [x, y] = vecOf(hue, sat)
  const set = (nx, ny, how) => { const v = valsOf(nx, ny, hue); onWheel(zone, v.sat, v.hue, how) }
  const down = e => {
    if (e.button !== 0) return
    e.preventDefault(); e.currentTarget.focus()
    if (onSelect) onSelect(zone)
    // Alt+click puts the puck where the pointer is (absolute); a plain drag moves it relative.
    if (e.altKey) { const r = e.currentTarget.getBoundingClientRect(), half = r.width / 2; set((e.clientX - r.left - half) / (half * WHEEL_REACH), (e.clientY - r.top - half) / (half * WHEEL_REACH), 'set'); return }
    onPointer()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y }
  }
  const move = e => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    const k = DRAG_PER_PX * (e.shiftKey ? FINE : 1)
    d.x += (e.clientX - d.px) * k; d.y += (e.clientY - d.py) * k; d.px = e.clientX; d.py = e.clientY
    const m = Math.hypot(d.x, d.y); if (m > 1) { d.x /= m; d.y /= m }
    set(d.x, d.y, 'drag')
  }
  const up = e => { if (dragRef.current && dragRef.current.id === e.pointerId) dragRef.current = null }
  const key = e => {
    const s = e.shiftKey ? KEY_FINE : KEY_STEP, step = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
    if (e.key === 'Home') { e.preventDefault(); set(0, 0, 'set'); return }
    if (step) { e.preventDefault(); set(x + step[0], y + step[1], 'drag') }
  }
  return jsxs('div', {
    className: 'fw-dev-wheel', 'data-testid': testid, 'data-zone': zone, role: 'slider', tabIndex: 0, 'aria-label': `${label} tint`,
    'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': sat, 'aria-valuetext': `hue ${hue}°, strength ${sat}`,
    title: `${label} (Shift: finer · Alt+click: jump) · Reset (double-click)`,
    onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up,
    onDoubleClick: () => onWheel(zone, 0, 0, 'set'), onKeyDown: key, onFocus: onSelect ? () => onSelect(zone) : undefined,
    children: [
      jsx('canvas', { ref: canvasRef, 'aria-hidden': 'true' }, 'c'),
      jsx('span', { className: 'fw-dev-wheel-knob' + (sat > 0 ? ' is-on' : ''), 'data-testid': 'fw-dev-wheel-puck', style: { left: `${50 + x * WHEEL_REACH * 50}%`, top: `${50 + y * WHEEL_REACH * 50}%` } }, 'p')
    ] })
}

const zoneOn = (vals, id) => vals[`${id}Sat`] > 0 || vals[`${id}Lum`] !== 0

// `onWheel(zone, sat, hue, how)`: how 'drag' (one History row per gesture) or 'set'. `number(id)`
// renders a control's number field; `onReset(zone)` puts the region's tint and luminance back.
// `wide` / `measureRef` come from useGradeWide; `onLum(zone, value, how)` and `onLumPointer(event, id)`
// drive the 3-Way view's Luminance strips like the rows' sliders.
export function GradingWheels({ vals, zone, onZone, onWheel, onPointer, onReset, number, wide = false, compact = false, measureRef = null, onLum = null, onLumPointer = null }) {
  // The range wheel the 3-Way tab returns to when Global was open.
  const lastRef = useRef('shadows')
  if (zone !== 'global') lastRef.current = zone
  const three = wide && zone !== 'global'
  const tabs = wide
    ? [{ id: '3way', label: '3-Way', on: RANGE_ZONES.some(([id]) => zoneOn(vals, id)) }, { id: 'global', label: 'Global', on: zoneOn(vals, 'global') }]
    : GRADE_ZONES.map(([id, l]) => ({ id, label: l, on: zoneOn(vals, id) }))
  const seg = jsx(FwSeg, { label: 'Grading region', fill: true, testid: 'fw-dev-grade-tabs', className: 'fw-grade-tabs', value: wide ? (zone === 'global' ? 'global' : '3way') : zone,
    onChange: id => onZone(id === '3way' ? lastRef.current : id),
    options: tabs.map(t => ({ id: t.id, label: compact && !wide ? jsx('span', { className: `fw-grade-dot is-${t.id}`, 'aria-hidden': 'true' }) : t.label,
      attrs: { 'data-changed': t.on ? 'true' : 'false', 'data-zone': t.id, title: t.on ? `${t.label}: adjusted` : compact && !wide ? t.label : undefined, 'aria-label': compact && !wide ? t.label : undefined } })) }, 'tabs')
  const resetBtn = (id, label, changed, cls = '') => jsx(FwButton, { variant: 'ghost', icon: 'restore', className: cls + (changed ? '' : ' is-off'), 'data-testid': 'fw-dev-wheel-reset', 'aria-label': `Reset ${label}`, title: `Reset ${label}`, tabIndex: changed ? 0 : -1, 'aria-hidden': changed ? undefined : 'true', onClick: () => onReset(id) }, 'r')
  if (three) {
    return jsxs('div', { ref: measureRef, className: 'fw-grade is-3way', 'data-testid': 'fw-dev-grade', 'data-view': '3way', children: [seg,
      jsx('div', { className: 'fw-grade3', 'data-testid': 'fw-dev-grade-3way', children: RANGE_ZONES.map(([id, label]) => {
        const lum = vals[`${id}Lum`], changed = zoneOn(vals, id), reset = () => onLum && onLum(id, 0, 'reset')
        return jsxs('div', { className: 'fw-grade3-col' + (changed ? ' is-changed' : ''), 'data-zone': id, children: [
          jsxs('div', { className: 'fw-grade3-head', children: [
            jsx('span', { className: 'fw-lbl', title: `${label} · double-click resets`, onClick: () => onZone(id), onDoubleClick: () => onReset(id), children: label }, 'l'),
            resetBtn(id, label, changed)
          ] }, 'h'),
          jsx(GradeWheel, { zone: id, vals, onWheel, onPointer, onSelect: onZone, testid: `fw-dev-wheel-${id}` }, 'w'),
          jsx('div', { className: 'fw-grade3-lum', 'data-testid': `fw-dev-grade-lum-${id}`, onPointerDown: e => { onZone(id); if (onLumPointer) onLumPointer(e, `${id}Lum`) }, onDoubleClick: reset,
            children: jsx(FwSlider, { label: `${label} Luminance slider`, origin: 0, min: -100, max: 100, step: 1, value: lum, onChange: n => onLum && onLum(id, n, 'drag') }) }, 's'),
          number(`${id}Lum`)
        ] }, id)
      }) }, 'three')
    ] })
  }
  const label = (GRADE_ZONES.find(z => z[0] === zone) || ['', ''])[1]
  return jsxs('div', { ref: measureRef, className: 'fw-grade', 'data-testid': 'fw-dev-grade', 'data-view': 'single', children: [seg,
    jsx(GradeWheel, { zone, vals, onWheel, onPointer, testid: 'fw-dev-wheel' }, 'wheel'),
    jsxs('div', { className: 'fw-dev-wheel-read', children: [
      jsx('span', { className: 'fw-lbl', title: `${label} Hue`, children: 'H' }, 'hl'), number(`${zone}Hue`),
      jsx('span', { className: 'fw-lbl', title: `${label} Saturation`, children: 'S' }, 'sl'), number(`${zone}Sat`),
      resetBtn(zone, label, zoneOn(vals, zone))
    ] }, 'read')
  ] })
}
