// Edit > Adjust: the targeted adjustment tool of the Tone Curve and the Color Mixer (Lightroom's
// Targeted Adjustment tool, Capture One's curve point picker). While it is on, hovering the picture
// marks what the pixel feeds: its curve input on the graph, or the mixer bands its hue falls into
// (with their weights). Dragging up or down there bends the active curve channel at that input, or
// moves the shown property (Hue, Saturation, Luminance) of those bands by their weights; one History
// row per drag. Esc, the header button or another mode ends it. The agent action `targeted_adjust`
// runs the same math (tat-math.js) for a point of the visible picture.
import { FwButton } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { developGroupDiffers, developSet, developValues } from "../../develop/develop-doc.js";
import { CURVE_POINTS } from "../../develop/groups/curve.js";
import { MIXER_BANDS, MIXER_VIEWS } from "../../develop/groups/mixer.js";
import { TAT_AMOUNT_MAX, tatCurveInput, tatCurvePoints, tatMixerValues } from "../../develop/tat/tat-math.js";
import { jsx } from "react/jsx-runtime";

const viewName = field => (MIXER_VIEWS.find(v => v[2] === field) || MIXER_VIEWS[0])[1]
const bandName = id => (MIXER_BANDS.find(b => b[0] === id) || ['', id])[1]
const TAT_GROUPS = { curve: { keys: { t: null }, title: () => 'Targeted adjustment (Ctrl+Alt+Shift+T)' },
  mixer: { keys: { h: 'Hue', s: 'Sat', l: 'Lum' }, title: field => `Targeted adjustment: ${viewName(field)} (Ctrl+Alt+Shift+H / S / L)` } }
// The agent's property names -> the mixer's control suffix.
const TAT_PROPERTY = { hue: 'Hue', saturation: 'Sat', luminance: 'Lum' }
const tatCursorSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round">'
  + ['#000', '#fff'].map((c, k) => `<g stroke="${c}" stroke-width="${k ? 1.4 : 3.2}"><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v4M12 18.5v4M9.5 3.8L12 1.5l2.5 2.3M9.5 20.2l2.5 2.3 2.5-2.3"/></g>`).join('')
  + '<circle cx="12" cy="12" r="1.2" fill="#fff"/></svg>'
const TAT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(tatCursorSvg)}") 12 12, ns-resize`
const q4 = v => Math.round(v * 10000) / 10000

// `probe(x, y, mode, exact)`: what enters the curve (mode 1) at picture px x, y (develop engine).
// `cropRect()`: the visible part of the picture in px, or null. `onStart`: ends the other picker.
// `mixerView` / `setMixerView`: the Color Mixer tab ('Hue' | 'Sat' | 'Lum' | 'All').
export function useImageTat({ doc, dev, commit, gestureRef, endBefore, mode, probe, cropRect, onStart, openGroup, mixerView, setMixerView }) {
  const [active, setActive] = useState(null)
  const chanRef = useRef('master')
  // The mixer property the tool moves: the shown tab, or (in All) the last single one.
  const fieldRef = useRef('Hue')
  if (mixerView && mixerView !== 'All') fieldRef.current = mixerView
  const paintRef = useRef({ curve: null, mixer: null })
  const mixRowsRef = useRef(null)
  const hoverRef = useRef({ at: null, raf: 0 })
  const dragRef = useRef(null)
  const scaleRef = useRef(1)
  const liveRef = useRef(null)
  liveRef.current = { doc, dev, active }
  const registerRef = useRef(fn => { paintRef.current.curve = fn })
  const end = () => { if (!active) return false; setActive(null); return true }
  useEffect(() => { if (mode !== 'adjust') setActive(null) }, [mode])
  useEffect(() => { setActive(null) }, [doc ? doc.key : ''])
  useEffect(() => { if (active !== 'curve' && paintRef.current.curve) paintRef.current.curve(null); if (active !== 'mixer') markMixer(null) }, [active])
  useEffect(() => () => cancelAnimationFrame(hoverRef.current.raf), [])
  const toggle = (group, on) => {
    const next = on === undefined ? active !== group : Boolean(on)
    if (next) { endBefore(); if (onStart) onStart(); if (openGroup) openGroup(group) }
    setActive(next && doc ? group : active === group ? null : active)
    return next
  }

  // The curve input of the pixel at x, y on the channel, and the points after `amount` there.
  const curveAt = (base, px, py, channel, amount, exact) => {
    const s = probe(px, py, 1, exact)
    if (!s) return null
    const cv = developValues(base, 'curve'), input = q4(tatCurveInput(cv, channel, s.rgb))
    const r = tatCurvePoints(cv[channel], input, amount)
    return r ? { input, ...r } : { input, points: null }
  }
  const nameOf = channel => (CURVE_POINTS.find(p => p.id === channel) || CURVE_POINTS[0]).name
  // The mixer bands at x, y and their values after `amount` on `field`; null while loading.
  const mixerAt = (base, px, py, field, amount, exact) => {
    const s = probe(px, py, 2, exact)
    if (!s) return null
    if (s.neutral) return { neutral: true }
    const bands = s.bands.filter(([, w]) => w > 1e-4)
    return { neutral: false, bands, values: tatMixerValues(developValues(base, 'mixer'), bands, field, amount) }
  }
  const mixerNext = (base, values) => values.reduce((v, x) => developSet(v, 'mixer', x.id, x.value), base)
  const mixerLabel = (values, field) => `${values.map(x => bandName(x.band)).join(' + ')} ${viewName(field)}`
  // The rows of the bands the pixel feeds get an accent bar as strong as its weight (data-tat).
  function markMixer(bands) {
    const el = mixRowsRef.current
    if (!el) return
    const w = Object.fromEntries((bands || []).map(([b, x]) => [b, x]))
    for (const row of el.querySelectorAll('.fw-devrow[data-control]')) {
      const band = MIXER_BANDS.find(b => row.dataset.control === b[0] + fieldRef.current)
      const x = band ? w[band[0]] : undefined
      if (x > 1e-4) { row.dataset.tat = x.toFixed(3); row.style.setProperty('--tat-w', String(Math.max(0.25, x))) } else if (row.dataset.tat !== undefined) { delete row.dataset.tat; row.style.removeProperty('--tat-w') }
    }
  }

  // Hover: one probe per frame at most; the graph's marker follows (curve-editor.js paints it).
  const hover = at => {
    const h = hoverRef.current
    h.at = at
    if (h.raf) return
    h.raf = requestAnimationFrame(() => {
      h.raf = 0
      const L = liveRef.current, paint = paintRef.current.curve
      if (L.active === 'mixer') {
        if (dragRef.current) return
        const s = h.at && L.doc ? probe(Math.floor(h.at[0]), Math.floor(h.at[1]), 2, false) : null
        markMixer(s && !s.neutral ? s.bands : null)
        return
      }
      if (L.active !== 'curve' || !paint) return
      if (!h.at || !L.doc) { paint(null); return }
      const s = probe(Math.floor(h.at[0]), Math.floor(h.at[1]), 1, false)
      paint(s ? tatCurveInput(developValues(L.dev, 'curve'), chanRef.current, s.rgb) : null)
    })
  }
  const finish = () => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    gestureRef.current.pointer = false
  }
  // The stage sends pointer events here while the tool is on (the same path as the mask handles).
  const ui = active && doc ? {
    key: 'tat-' + active,
    hit: (x, y, scale) => {
      scaleRef.current = scale
      const inside = x >= 0 && y >= 0 && x < doc.w && y < doc.h
      hover(inside ? [x, y] : null)
      return inside ? 'tat' : null
    },
    cursor: () => TAT_CURSOR,
    leave: () => hover(null),
    drag: (id, x, y, phase) => {
      if (phase === 'start' && active === 'mixer') {
        const px = Math.floor(x), py = Math.floor(y), field = fieldRef.current
        const r = mixerAt(dev, px, py, field, 0, true)
        if (!r || r.neutral) return
        endBefore()
        gestureRef.current.pointer = true; gestureRef.current.id = ''
        dragRef.current = { px, py, y0: y, field, bands: r.bands, dev0: dev, amount: 0, rows: 0, mixer: true }
        markMixer(r.bands)
        window.addEventListener('pointerup', finish, { once: true })
        return
      }
      if (phase === 'start') {
        const px = Math.floor(x), py = Math.floor(y), channel = chanRef.current
        const r = curveAt(dev, px, py, channel, 0, true)
        if (!r) return
        endBefore()
        gestureRef.current.pointer = true; gestureRef.current.id = ''
        dragRef.current = { px, py, y0: y, channel, input: r.input, dev0: dev, amount: 0, rows: 0 }
        if (paintRef.current.curve) paintRef.current.curve(r.input)
        window.addEventListener('pointerup', finish, { once: true })
        return
      }
      const d = dragRef.current
      if (!d) return
      if (phase === 'end') { finish(); return }
      // One CSS px of vertical drag is one unit of `amount` (up = brighter).
      const amount = Math.max(-TAT_AMOUNT_MAX, Math.min(TAT_AMOUNT_MAX, Math.round((d.y0 - y) * scaleRef.current)))
      if (amount === d.amount) return
      d.amount = amount
      if (d.mixer) {
        const values = tatMixerValues(developValues(d.dev0, 'mixer'), d.bands, d.field, amount), next = mixerNext(d.dev0, values)
        if (!d.rows && !developGroupDiffers(next, d.dev0, 'mixer')) return
        commit(next, mixerLabel(values, d.field), d.rows > 0)
        d.rows += 1
        return
      }
      const pts = tatCurvePoints(developValues(d.dev0, 'curve')[d.channel], d.input, amount)
      if (!pts) return
      const next = developSet(d.dev0, 'curve', d.channel, pts.points)
      if (!d.rows && !developGroupDiffers(next, d.dev0, 'curve')) return
      commit(next, nameOf(d.channel), d.rows > 0)
      d.rows += 1
      if (paintRef.current.curve) paintRef.current.curve(d.input)
    },
    // The sampled pixel while dragging: a small ring, so the source of the change stays visible.
    paint: (g, fx, fy, dpr) => {
      const d = dragRef.current
      if (!d) return
      const cx = fx(d.px + 0.5), cy = fy(d.py + 0.5)
      g.setLineDash([]); g.lineWidth = 1
      g.strokeStyle = 'rgba(0,0,0,.85)'; g.beginPath(); g.arc(cx, cy, 5 * dpr, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 4 * dpr, 0, Math.PI * 2); g.stroke()
    }
  } : null

  // Ctrl+Alt+Shift+T / H / S / L (Lightroom) toggle the tool; H / S / L also show that mixer tab.
  const key = letter => {
    const g = Object.keys(TAT_GROUPS).find(id => letter in TAT_GROUPS[id].keys)
    if (!g || !doc) return false
    const field = TAT_GROUPS[g].keys[letter]
    if (field) { const same = active === g && fieldRef.current === field; fieldRef.current = field; if (setMixerView && mixerView !== 'All') setMixerView(field); if (same) setActive(null); else toggle(g, true); return true }
    toggle(g); return true
  }
  const button = group => (TAT_GROUPS[group] ? jsx(FwButton, { variant: 'ghost', icon: 'tat', className: 'fw-dev-sec-tat', 'data-testid': `fw-dev-tat-${group}`, 'aria-pressed': active === group, 'aria-label': 'Targeted adjustment', title: TAT_GROUPS[group].title(fieldRef.current), onClick: () => toggle(group) }, 'tat') : null)

  // The agent: { group: curve|mixer, x, y (0..1 of the visible picture), amount (drag units), channel?, property? }.
  const agentSet = p => {
    if (!doc) return { ok: false, reason: 'No picture open in Edit' }
    const r = cropRect() || { x: 0, y: 0, w: doc.w, h: doc.h }
    const px = Math.min(doc.w - 1, Math.max(0, Math.floor(r.x + p.x * r.w))), py = Math.min(doc.h - 1, Math.max(0, Math.floor(r.y + p.y * r.h)))
    if (p.group === 'mixer') {
      const field = TAT_PROPERTY[p.property] || fieldRef.current
      const m = mixerAt(dev, px, py, field, p.amount, true)
      if (!m) return { ok: false, reason: 'The picture is still loading' }
      if (m.neutral) return { ok: false, reason: 'That spot has no colour: the Color Mixer leaves neutral greys alone' }
      const next = mixerNext(dev, m.values), changed = developGroupDiffers(next, dev, 'mixer')
      if (changed) { endBefore(); gestureRef.current.id = ''; commit(next, `${mixerLabel(m.values, field)} (Hermes)`, false) }
      const mv = developValues(changed ? next : dev, 'mixer')
      return { ok: true, changed, group: 'mixer', property: Object.keys(TAT_PROPERTY).find(k => TAT_PROPERTY[k] === field), bands: m.values.map(x => ({ band: x.band, weight: Math.round(x.weight * 1000) / 1000, value: mv[x.id] })), pixel: [px, py] }
    }
    const channel = p.channel || chanRef.current
    const res = curveAt(dev, px, py, channel, p.amount, true)
    if (!res) return { ok: false, reason: 'The picture is still loading' }
    if (!res.points) return { ok: false, reason: `${nameOf(channel)} already has 16 points` }
    const next = developSet(dev, 'curve', channel, res.points), changed = developGroupDiffers(next, dev, 'curve')
    if (changed) { endBefore(); gestureRef.current.id = ''; commit(next, `${nameOf(channel)} (Hermes)`, false) }
    const stored = developValues(changed ? next : dev, 'curve')[channel]
    return { ok: true, changed, group: 'curve', channel, input: res.input, added: res.added, points: stored, pixel: [px, py] }
  }
  const curve = { on: active === 'curve', channelRef: chanRef, register: registerRef.current }
  const mixer = { on: active === 'mixer', rowsRef: el => { mixRowsRef.current = el } }
  return { ui, end, key, button, curve, mixer, agentSet, active }
}
