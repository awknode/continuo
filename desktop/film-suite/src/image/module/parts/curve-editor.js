// The point curve editor of the Tone Curve group: one square graph over encoded 0..1 with the
// RGB / Red / Green / Blue curves and the picture's histogram behind them (Lightroom, Photoshop).
// Click adds a point, drag moves it. A point dragged off the graph or onto a neighbour is removed
// (Photoshop / Lightroom; dragged back before release it returns); double-click or Delete removes
// it too. The end points are the black and white points: they move, they are never removed.
// Arrow keys nudge the selected point. While a point is hovered, dragged or selected its
// input -> output (0..255) shows at the graph's top left. Values go through
// `onChange(channel, points)` like a slider's, so one drag is one History row.
import { FwButton, FwSeg } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { CURVE_POINTS, CURVE_POINTS_MAX, CURVE_POINT_GAP, curvePointsIdentity, monotoneCurve } from "../../develop/groups/curve.js";
import { jsx, jsxs } from "react/jsx-runtime";

const VIEW = 256
// Room around the plot (plot units) so the end handles are drawn whole inside the box.
const PAD = 6
// Hit radius of a point and how far past the plot edge a drag removes it (CSS px); nudge steps.
const HIT_PX = 9, OFF_PX = 14, NUDGE = 0.01, NUDGE_BIG = 0.05
const CHANNEL_STROKE = { master: 'var(--fw-t1)', red: '#e2726f', green: '#74c27a', blue: '#6f9de6' }
const STRAIGHT = [[0, 0], [1, 1]]
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const curveShown = pts => (curvePointsIdentity(pts) ? STRAIGHT : pts)
const pathOf = pts => { const fn = monotoneCurve(pts), d = []; for (let i = 0; i <= 128; i++) { const x = i / 128; d.push(`${i ? 'L' : 'M'}${(x * VIEW).toFixed(1)} ${((1 - fn(x)) * VIEW).toFixed(1)}`) } return d.join('') }
const byte = v => Math.round(v * 255)
// Keep x strictly between the neighbours (by the merge gap) so the order never changes mid-drag.
function placePoint(pts, i, x, y) {
  const lo = i === 0 ? 0 : pts[i - 1][0] + CURVE_POINT_GAP, hi = i === pts.length - 1 ? 1 : pts[i + 1][0] - CURVE_POINT_GAP
  const next = pts.map(p => p.slice()); next[i] = [clampTo(x, lo, Math.max(lo, hi)), clampTo(y, 0, 1)]
  return next
}

// The histogram behind the curve as a path in plot units: the channel's counts (RGB: their mean),
// scaled to the 99.5th percentile like the panel histogram so one clipped spike does not flatten it.
export function curveHistogramPath(H, channel) {
  if (!H) return ''
  const src = channel === 'red' ? [H.r] : channel === 'green' ? [H.g] : channel === 'blue' ? [H.b] : [H.r, H.g, H.b]
  const bins = Array.from({ length: 256 }, (_, i) => src.reduce((a, b) => a + b[i], 0) / src.length)
  const top = Math.max(1, bins.slice().sort((a, b) => a - b)[Math.floor(255 * 0.995)])
  const d = [`M0 ${VIEW}`]
  for (let i = 0; i < 256; i++) d.push(`L${((i + 0.5) / 256 * VIEW).toFixed(1)} ${(VIEW - Math.min(1, bins[i] / top) * VIEW * 0.85).toFixed(1)}`)
  d.push(`L${VIEW} ${VIEW}Z`)
  return d.join('')
}

// `hist`: the develop histogram holder ({ data, curve }); it calls `hist.curve()` after each count.
// `tat` (use-image-tat.js): while the targeted adjustment tool is on, the input of the pixel under
// the pointer is marked on the graph (a vertical line, its point on the curve and in -> out).
export function CurveEditor({ values, onChange, onReset, hist, tat }) {
  const [channel, setChannel] = useState('master')
  const [sel, setSel] = useState(-1)
  const [hover, setHover] = useState(-1)
  const [off, setOff] = useState(false)
  const svgRef = useRef(null), dragRef = useRef(null), histPathRef = useRef(null), chanRef = useRef(channel)
  chanRef.current = channel
  const markRef = useRef(null), markReadRef = useRef(null), shownPtsRef = useRef(null), markAtRef = useRef({ input: null, paint: null })
  if (tat) tat.channelRef.current = channel
  useEffect(() => {
    if (!tat) return undefined
    const paint = input => {
      markAtRef.current.input = Number.isFinite(input) ? input : null
      const g = markRef.current, read = markReadRef.current
      if (!g) return
      const on = Number.isFinite(input)
      g.style.display = on ? '' : 'none'; if (read) read.style.display = on ? '' : 'none'
      g.dataset.input = on ? (input * 255).toFixed(2) : ''
      if (!on) return
      const out = monotoneCurve(shownPtsRef.current || STRAIGHT)(input), x = input * VIEW, y = (1 - out) * VIEW
      const [line, dot] = g.children
      line.setAttribute('x1', x); line.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', y)
      if (read) read.textContent = `${byte(input)} → ${byte(out)}`
    }
    markAtRef.current.paint = paint
    tat.register(paint); paint(null)
    return () => { markAtRef.current.paint = null; tat.register(null) }
  }, [tat ? tat.register : null])
  // The marked point rides on the curve: when the curve or the channel changes, place it again.
  useEffect(() => { const m = markAtRef.current; if (m.paint && m.input !== null) m.paint(m.input) })
  useEffect(() => {
    if (!hist) return undefined
    const paint = () => { const el = histPathRef.current; if (el) el.setAttribute('d', curveHistogramPath(hist.data, chanRef.current)) }
    hist.curve = paint; paint()
    return () => { if (hist.curve === paint) hist.curve = null }
  }, [hist, channel])
  const item = CURVE_POINTS.find(p => p.id === channel), pts = curveShown(values[channel])
  shownPtsRef.current = pts
  // Pointer -> plot units; rx / ry keep the unclamped position to tell a drag off the graph.
  const at = e => {
    const r = svgRef.current.getBoundingClientRect(), k = (VIEW + 2 * PAD) / r.width
    const rx = ((e.clientX - r.left) * k - PAD) / VIEW, ry = 1 - ((e.clientY - r.top) * k - PAD) / VIEW
    return { x: clampTo(rx, 0, 1), y: clampTo(ry, 0, 1), rx, ry, scale: VIEW / k }
  }
  const hit = (p, list) => list.findIndex(([x, y]) => Math.hypot((x - p.x) * p.scale, (y - p.y) * p.scale) <= HIT_PX)
  const set = next => onChange(channel, next)
  const down = e => {
    if (e.button !== 0) return
    const p = at(e)
    let i = hit(p, pts), list = pts
    if (i < 0) {
      if (pts.length >= CURVE_POINTS_MAX || pts.some(([x]) => Math.abs(x - p.x) < CURVE_POINT_GAP)) return
      list = [...pts, [p.x, p.y]].sort((a, b) => a[0] - b[0]); i = list.findIndex(q => q[0] === p.x)
      set(list)
    }
    setSel(i); dragRef.current = { i, list, out: false }
    svgRef.current.setPointerCapture(e.pointerId); svgRef.current.focus({ preventScroll: true })
  }
  const move = e => {
    const d = dragRef.current, p = at(e)
    if (!d) { setHover(hit(p, pts)); return }
    const end = d.i === 0 || d.i === d.list.length - 1
    const beyond = Math.max(-p.rx, p.rx - 1, -p.ry, p.ry - 1) * p.scale
    const onto = [d.list[d.i - 1], d.list[d.i + 1]].some(q => q && Math.hypot((q[0] - p.x) * p.scale, (q[1] - p.y) * p.scale) <= HIT_PX)
    if (!end && (beyond > OFF_PX || onto)) {
      if (!d.out) { d.out = true; setOff(true); set(d.list.filter((_, k) => k !== d.i)) }
      return
    }
    if (d.out) { d.out = false; setOff(false) }
    d.list = placePoint(d.list, d.i, p.x, p.y); set(d.list)
  }
  const up = () => { const d = dragRef.current; dragRef.current = null; if (d && d.out) { setSel(-1); setOff(false) } }
  const remove = i => { if (i <= 0 || i >= pts.length - 1) return; set(pts.filter((_, k) => k !== i)); setSel(-1) }
  const dbl = e => { const i = hit(at(e), pts); if (i >= 0) remove(i) }
  const key = e => {
    if (sel < 0 || sel >= pts.length) return
    const step = e.shiftKey ? NUDGE_BIG : NUDGE, [x, y] = pts[sel]
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    if (moves[e.key]) { e.preventDefault(); set(placePoint(pts, sel, x + moves[e.key][0], y + moves[e.key][1])) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(sel) }
  }
  const others = CURVE_POINTS.filter(p => p.id !== channel && !curvePointsIdentity(values[p.id]))
  const grid = [0.25, 0.5, 0.75].flatMap(t => [
    jsx('line', { x1: t * VIEW, y1: 0, x2: t * VIEW, y2: VIEW, className: 'fw-curve-grid' }, `v${t}`),
    jsx('line', { x1: 0, y1: t * VIEW, x2: VIEW, y2: t * VIEW, className: 'fw-curve-grid' }, `h${t}`)
  ])
  const shown = off ? -1 : sel >= 0 && sel < pts.length ? sel : hover >= 0 && hover < pts.length ? hover : -1
  return jsxs('div', { className: 'fw-curve', 'data-testid': 'fw-dev-curve-points', children: [
    jsxs('div', { className: 'fw-curve-bar', children: [
      jsx(FwSeg, { label: 'Point Curve channel', testid: 'fw-dev-curve-channel', value: channel, onChange: id => { setChannel(id); setSel(-1); setHover(-1) },
        options: CURVE_POINTS.map(p => ({ id: p.id, label: p.label, attrs: { 'data-changed': curvePointsIdentity(values[p.id]) ? 'false' : 'true' } })) }, 'seg'),
      jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-curve-reset' + (curvePointsIdentity(values[channel]) ? ' is-idle' : ''), 'data-testid': 'fw-dev-curve-reset', 'aria-label': `Reset ${item.name}`, disabled: curvePointsIdentity(values[channel]), 'aria-hidden': curvePointsIdentity(values[channel]) ? 'true' : undefined, title: `Reset ${item.name}`, onClick: () => { onReset(channel); setSel(-1) } }, 'r')
    ] }, 'bar'),
    jsxs('div', { className: 'fw-curve-box', children: [
      jsxs('svg', {
        ref: svgRef, className: 'fw-curve-graph' + (off ? ' is-off' : ''), viewBox: `${-PAD} ${-PAD} ${VIEW + 2 * PAD} ${VIEW + 2 * PAD}`, tabIndex: 0, role: 'application', 'data-channel': channel,
        'aria-label': `${item.name}: ${pts.length} points${sel >= 0 && pts[sel] ? `, point ${sel + 1} at ${byte(pts[sel][0])}, ${byte(pts[sel][1])}` : ''}`,
        onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onPointerLeave: () => setHover(-1), onDoubleClick: dbl, onKeyDown: key, onBlur: () => setSel(-1),
        children: [
          jsx('rect', { x: 0, y: 0, width: VIEW, height: VIEW, className: 'fw-curve-bg', 'data-testid': 'fw-dev-curve-plot' }, 'bg'),
          jsx('path', { ref: histPathRef, className: 'fw-curve-hist', 'data-testid': 'fw-dev-curve-hist' }, 'hist'),
          ...grid,
          jsx('line', { x1: 0, y1: VIEW, x2: VIEW, y2: 0, className: 'fw-curve-diag' }, 'diag'),
          ...others.map(p => jsx('path', { d: pathOf(values[p.id]), className: 'fw-curve-ghost', style: { stroke: CHANNEL_STROKE[p.id] } }, `g-${p.id}`)),
          jsx('path', { d: pathOf(pts), className: 'fw-curve-line', style: { stroke: CHANNEL_STROKE[channel] } }, 'line'),
          ...pts.map(([x, y], i) => jsx('rect', { x: x * VIEW - 3.5, y: (1 - y) * VIEW - 3.5, width: 7, height: 7, className: 'fw-curve-pt' + (i === sel ? ' is-sel' : '') + (i === hover ? ' is-hover' : ''), 'data-i': i }, `p${i}`)),
          tat ? jsxs('g', { ref: markRef, className: 'fw-curve-tat', 'data-testid': 'fw-dev-curve-tat', style: { display: 'none' }, children: [
            jsx('line', { x1: 0, y1: 0, x2: 0, y2: VIEW, className: 'fw-curve-tat-line' }, 'l'),
            jsx('circle', { cx: 0, cy: 0, r: 4, className: 'fw-curve-tat-dot' }, 'd')
          ] }, 'tat') : null
        ]
      }, 'svg'),
      shown >= 0 ? jsx('span', { className: 'fw-curve-read', 'data-testid': 'fw-dev-curve-read', children: `${byte(pts[shown][0])} → ${byte(pts[shown][1])}` }, 'read') : null,
      tat && shown < 0 ? jsx('span', { ref: markReadRef, className: 'fw-curve-read', 'data-testid': 'fw-dev-curve-tat-read', style: { display: 'none' } }, 'tread') : null
    ] }, 'box')
  ] })
}
