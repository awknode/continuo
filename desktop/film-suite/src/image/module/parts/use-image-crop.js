// Edit > Crop (P3a + P3b): a rectangle of the picture in the develop document (develop/crop.js) with
// its geometry (develop/geometry.js: quarter turns, a mirror, a fine angle); the Original never
// changes. Crop mode shows the whole turned picture with the frame (outside dimmed, thirds while
// dragging, a grid while turning, Lightroom / Capture One); every other mode frames the crop. The
// frame works in px of the turned picture (`space: 'view'`). One History row per drag, per aspect
// change, per turn, per size entry and per reset. A larger canvas is Outpaint (use-image-outpaint.js).
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { FwButton, FwNumber, FwSection, FwSeg, FwSelect, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { useRef, useState } from "../../../shared/util/react.js";
import { CROP_ASPECTS, CROP_MIN, cropAspectRatio, cropBoxDrag, cropFit, cropPx, cropRead } from "../../develop/crop.js";
import { cropGeomOf, cropOpAngle, cropOpFlip, cropOpRotate, cropOpSize, cropOpStraighten, cropPlain } from "../../develop/crop-ops.js";
import { GEOM_ANGLE_MAX, geomClamp, geomDims, geomFit, geomInside, geomTurn } from "../../develop/geometry.js";
import { developCrop, developSetCrop } from "../../develop/develop-doc.js";
import { jsx, jsxs } from "react/jsx-runtime";

const ASPECT_KEY = 'filmSuite.image.cropAspect'
const HIT_PX = 10
const ROT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M5 12a7 7 0 0 1 12-5" fill="none" stroke="#000" stroke-width="3"/><path d="M5 12a7 7 0 0 1 12-5" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M17 3v4h-4" fill="none" stroke="#fff" stroke-width="1.5"/></svg>')}") 12 12, crosshair`
const CURSORS = { m: 'move', none: 'default', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', rot: ROT_CURSOR, level: 'crosshair' }
const angleText = v => { const n = Number(v); if (!Number.isFinite(n)) return ''; const s = (Object.is(n, -0) ? 0 : n).toFixed(2); return (n > 0 ? '+' : '') + s + '°' }

export function useImageCrop({ doc, dev, commit, gestureRef, endBefore, mode, done }) {
  const crop = developCrop(dev)
  const on = mode === 'crop' && Boolean(doc)
  const W = doc ? doc.w : 1, H = doc ? doc.h : 1
  const geom = cropGeomOf(crop)
  const [FW, FH] = geomDims(geom, W, H)
  const devRef = useRef(dev); devRef.current = dev
  const dragRef = useRef(null)
  // The frame an angle change keeps (centre and aspect): the one before the angle first moved.
  const baseRef = useRef({ key: '', rect: null })
  const [dragging, setDragging] = useState('')
  const [level, setLevel] = useState(false) // the Straighten tool: drag along the horizon
  const [line, setLine] = useState(null)
  // The aspect is a preference (like the tool options), not part of the picture.
  const [pref, setPrefState] = useState(() => { const v = storageGet(ASPECT_KEY, null) || {}; return { aspect: CROP_ASPECTS.some(a => a.id === v.aspect) ? v.aspect : 'free', portrait: typeof v.portrait === 'boolean' ? v.portrait : null } })
  const setPref = next => { setPrefState(next); storageSet(ASPECT_KEY, next) }
  const portrait = pref.portrait == null ? FH > FW : pref.portrait
  const ratio = doc ? cropAspectRatio(pref.aspect, portrait, FW, FH) : 0
  const box = cropPlain(crop)

  const write = (next, label, how) => {
    if (!doc) return false
    const g = gestureRef.current, now = Date.now()
    const merge = (how === 'drag' || how === 'angle' || how === 'size') && g.id === 'crop-' + how && (g.pointer || now - g.at < 800)
    g.id = how === 'drag' || how === 'angle' || how === 'size' ? 'crop-' + how : ''; g.at = now
    const cur = developCrop(devRef.current), n = cropRead(next)
    if (how !== 'angle') baseRef.current = { key: '', rect: null }
    if (JSON.stringify(cur) === JSON.stringify(n)) return false
    endBefore()
    return commit(developSetCrop(devRef.current, n), label, merge)
  }
  // A plain rectangle (0..1 of the turned picture) with this picture's geometry, kept on the picture.
  const withGeom = rect => cropRead({ ...(geom.angle ? geomClamp(geom, W, H, null, rect) : rect), ...geom })
  const aspectLabel = id => (CROP_ASPECTS.find(a => a.id === id) || CROP_ASPECTS[0]).label
  const fitRatio = r => { const f = cropFit(box, r, FW, FH) || { x: 0, y: 0, w: 1, h: 1 }; return geom.angle ? geomFit(geom, W, H, f) : f }
  const setAspect = id => {
    const next = { ...pref, aspect: id }; setPref(next)
    const r = cropAspectRatio(id, next.portrait == null ? FH > FW : next.portrait, FW, FH)
    if (r) write(withGeom(fitRatio(r)), `Crop ${aspectLabel(id)}`)
  }
  const setPortrait = p => {
    if (p === portrait) return false
    setPref({ ...pref, portrait: p })
    const r = cropAspectRatio(pref.aspect, p, FW, FH)
    if (r) write(withGeom(fitRatio(r)), `Crop ${aspectLabel(pref.aspect)} ${p ? 'portrait' : 'landscape'}`)
    return true
  }
  const flip = () => (ratio && ratio !== 1 ? setPortrait(!portrait) : false)
  const reset = () => { setLevel(false); return write(null, 'Reset crop') }
  const baseRect = () => {
    const key = JSON.stringify(crop)
    if (baseRef.current.key !== key || !baseRef.current.rect) baseRef.current = { key: '', rect: box }
    return baseRef.current.rect
  }
  // The committed crop is keyed by its value (devRef follows only on the next render).
  const commitAngle = (next, label, how) => { const b = baseRect(); const ok = write(next, label, how); baseRef.current = { key: JSON.stringify(cropRead(next)), rect: b }; return ok }
  const setAngle = (a, how = 'angle') => commitAngle(cropOpAngle(crop, Math.max(-GEOM_ANGLE_MAX, Math.min(GEOM_ANGLE_MAX, Number(a) || 0)), W, H, baseRect()), 'Straighten', how)
  const rotate = dir => { setLevel(false); return write(cropOpRotate(crop, dir), dir === 'right' ? 'Rotate right' : 'Rotate left') }
  const mirror = axis => write(cropOpFlip(crop, axis), axis === 'horizontal' ? 'Flip horizontal' : 'Flip vertical')
  // W x H in px (Photoshop / Capture One crop size): the frame keeps its centre; with an aspect the other
  // side follows; it stays on the (turned) picture.
  const setSize = (w, h, side, how = 'size') => write(cropOpSize(crop, w, h, side, ratio, W, H), 'Crop size', how)

  // ---- the frame on the stage, in px of the turned picture (hit, cursor, drag, paint) ----
  const cropUi = on ? {
    space: 'view',
    hit: (x, y, scale) => {
      if (level) return 'level'
      const x0 = box.x * FW, y0 = box.y * FH, x1 = (box.x + box.w) * FW, y1 = (box.y + box.h) * FH, t = HIT_PX / scale
      const nx = Math.abs(x - x0) <= t ? 'w' : Math.abs(x - x1) <= t ? 'e' : '', ny = Math.abs(y - y0) <= t ? 'n' : Math.abs(y - y1) <= t ? 's' : ''
      if (nx && ny) return ny + nx
      if (nx && y > y0 - t && y < y1 + t) return nx
      if (ny && x > x0 - t && x < x1 + t) return ny
      if (x > x0 && x < x1 && y > y0 && y < y1) return 'm'
      return 'rot' // outside the frame a drag turns the picture (Lightroom)
    },
    cursor: id => CURSORS[id] || 'default',
    drag: (id, x, y, phase) => {
      const g = gestureRef.current
      if (phase === 'start') { if (id === 'none') return; dragRef.current = { id, x0: x, y0: y, c0: box, a0: geom.angle }; g.pointer = true; g.id = ''; setDragging(id); if (id === 'level') setLine({ x0: x, y0: y, x1: x, y1: y }); return }
      const d = dragRef.current
      if (!d) return
      if (phase === 'end') {
        g.pointer = false; dragRef.current = null; setDragging('')
        if (d.id === 'level') {
          setLine(null)
          if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) >= 8) { commitAngle(cropOpStraighten(crop, { x0: d.x0 / FW, y0: d.y0 / FH, x1: d.x1 / FW, y1: d.y1 / FH }, W, H, FW, FH, baseRect()), 'Straighten'); setLevel(false) }
        }
        return
      }
      if (d.id === 'level') { d.x1 = x; d.y1 = y; setLine({ x0: d.x0, y0: d.y0, x1: x, y1: y }); return }
      if (d.id === 'rot') { const c = d.c0, cx = (c.x + c.w / 2) * FW, cy = (c.y + c.h / 2) * FH; setAngle(geomTurn(d.a0, cx, cy, d.x0, d.y0, x, y), 'angle'); return }
      const c = d.c0, b = cropBoxDrag({ x0: c.x * FW, y0: c.y * FH, x1: (c.x + c.w) * FW, y1: (c.y + c.h) * FH }, d.id, x - d.x0, y - d.y0, ratio, { x0: 0, y0: 0, x1: FW, y1: FH }, CROP_MIN * FW, CROP_MIN * FH)
      const rect = { x: b.x0 / FW, y: b.y0 / FH, w: (b.x1 - b.x0) / FW, h: (b.y1 - b.y0) / FH }
      write(cropRead({ ...(geom.angle ? geomClamp(geom, W, H, c, rect) : rect), ...geom }), 'Crop', 'drag')
    },
    paint: (g, fx, fy, dpr) => {
      const cw = g.canvas.width, ch = g.canvas.height
      const a = fx(box.x * FW), b = fy(box.y * FH), c = fx((box.x + box.w) * FW), e = fy((box.y + box.h) * FH)
      g.setLineDash([]); g.fillStyle = 'rgba(0,0,0,.72)'
      g.beginPath(); g.rect(0, 0, cw, ch); g.rect(a, b, c - a, e - b); g.fill('evenodd')
      g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeRect(a + 0.5, b + 0.5, c - a - 1, e - b - 1)
      const n = dragging === 'rot' ? 8 : dragging ? 3 : 0
      if (n) {
        g.strokeStyle = n === 8 ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.5)'; g.beginPath()
        for (let i = 1; i < n; i++) { const k = i / n; g.moveTo(a + (c - a) * k, b); g.lineTo(a + (c - a) * k, e); g.moveTo(a, b + (e - b) * k); g.lineTo(c, b + (e - b) * k) }
        g.stroke()
      }
      const L = 22 * dpr, T = 4 * dpr, mx = (a + c) / 2, my = (b + e) / 2
      g.fillStyle = '#fff'
      for (const [x, y, sx, sy] of [[a, b, 1, 1], [c, b, -1, 1], [a, e, 1, -1], [c, e, -1, -1]]) { g.fillRect(sx > 0 ? x : x - T, sy > 0 ? y : y - L, T, L); g.fillRect(sx > 0 ? x : x - L, sy > 0 ? y : y - T, L, T) }
      g.fillRect(mx - L / 2, b, L, T); g.fillRect(mx - L / 2, e - T, L, T); g.fillRect(a, my - L / 2, T, L); g.fillRect(c - T, my - L / 2, T, L)
      if (line) {
        g.lineWidth = 1.5 * dpr; g.strokeStyle = 'rgba(0,0,0,.8)'; g.beginPath(); g.moveTo(fx(line.x0), fy(line.y0)); g.lineTo(fx(line.x1), fy(line.y1)); g.stroke()
        g.lineWidth = 1 * dpr; g.strokeStyle = '#fff'; g.setLineDash([6 * dpr, 4 * dpr]); g.beginPath(); g.moveTo(fx(line.x0), fy(line.y0)); g.lineTo(fx(line.x1), fy(line.y1)); g.stroke(); g.setLineDash([])
      }
    },
    key: ['crop', box.x, box.y, box.w, box.h, geom.angle, geom.rot, geom.flip ? 1 : 0, dragging, level ? 1 : 0, line ? [line.x1, line.y1].join(',') : ''].join('|')
  } : null

  // ---- panel ----
  const size = doc ? cropPx(crop || { x: 0, y: 0, w: 1, h: 1 }, W, H) || { x: 0, y: 0, w: W, h: H } : null
  const angleMoved = geom.angle !== 0
  const angleReset = () => setAngle(0, 'reset')
  const angleRow = jsxs('div', { className: 'fw-devrow fw-crop-angle' + (angleMoved ? ' is-changed' : ''), 'data-control': 'angle', children: [
    jsx('span', { className: 'fw-lbl', title: 'Angle (degrees) · double-click resets', onDoubleClick: angleReset, children: 'Angle' }, 'l'),
    jsx(FwNumber, { label: 'Angle', testid: 'fw-crop-angle', steppers: false, value: geom.angle, min: -GEOM_ANGLE_MAX, max: GEOM_ANGLE_MAX, step: 0.01, format: angleText, onCommit: n => setAngle(n, 'type') }, 'n'),
    jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': 'fw-crop-angle-reset', 'aria-label': 'Reset Angle', title: 'Reset Angle', tabIndex: angleMoved ? 0 : -1, 'aria-hidden': angleMoved ? undefined : 'true', onClick: angleReset }, 'r'),
    jsx('div', { className: 'fw-devrow-track', onPointerDown: () => { const g = gestureRef.current; g.pointer = true; g.id = ''; window.addEventListener('pointerup', () => { g.pointer = false }, { once: true }) }, onDoubleClick: angleReset, children: jsx(FwSlider, { label: 'Angle slider', origin: 0, min: -GEOM_ANGLE_MAX, max: GEOM_ANGLE_MAX, step: 0.01, value: geom.angle, onChange: n => setAngle(n, 'angle') }) }, 's')
  ] }, 'angle')
  const tools = jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Rotate' }, 'l'), jsxs('div', { className: 'fw-pctl fw-crop-tools', children: [
    jsx(FwButton, { icon: 'level', 'data-testid': 'fw-crop-level', 'aria-pressed': level, 'aria-label': 'Straighten tool', title: 'Straighten tool', onClick: () => setLevel(!level) }, 'lv'),
    jsx('span', { className: 'fw-crop-gap', 'aria-hidden': 'true' }, 'g1'),
    jsx(FwButton, { icon: 'rot-l', 'data-testid': 'fw-crop-rot-left', 'aria-label': 'Rotate left', title: 'Rotate left ([)', onClick: () => rotate('left') }, 'rl'),
    jsx(FwButton, { icon: 'rot-r', 'data-testid': 'fw-crop-rot-right', 'aria-label': 'Rotate right', title: 'Rotate right (])', onClick: () => rotate('right') }, 'rr'),
    jsx('span', { className: 'fw-crop-gap', 'aria-hidden': 'true' }, 'g2'),
    jsx(FwButton, { icon: 'flip-h', 'data-testid': 'fw-crop-flip-h', 'aria-label': 'Flip horizontal', title: 'Flip horizontal', onClick: () => mirror('horizontal') }, 'fh'),
    jsx(FwButton, { icon: 'flip-v', 'data-testid': 'fw-crop-flip-v', 'aria-label': 'Flip vertical', title: 'Flip vertical', onClick: () => mirror('vertical') }, 'fv')
  ] }, 'c')] }, 'tools')
  const section = on ? [jsxs(FwSection, { id: 'crop', testid: 'fw-crop', title: 'Crop', icon: 'crop', fixed: true, children: [
    jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Aspect' }, 'l'), jsx('div', { className: 'fw-pctl', 'data-testid': 'fw-crop-aspect', children: jsx(FwSelect, { label: 'Aspect', value: pref.aspect, options: CROP_ASPECTS.map(a => a.id), labels: Object.fromEntries(CROP_ASPECTS.map(a => [a.id, a.label])), onChange: setAspect }) }, 'c')] }, 'aspect'),
    ratio && Math.abs(ratio - 1) > 1e-9 ? jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Orientation' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsx(FwSeg, { label: 'Orientation', testid: 'fw-crop-orient', fill: true, value: portrait ? 'portrait' : 'landscape', onChange: v => setPortrait(v === 'portrait'), options: [{ id: 'landscape', label: 'Landscape', title: 'Landscape (X)' }, { id: 'portrait', label: 'Portrait', title: 'Portrait (X)' }] }) }, 'c')] }, 'orient') : null,
    jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Size' }, 'l'), jsxs('div', { className: 'fw-pctl fw-wh fw-crop-wh', 'data-testid': 'fw-crop-size', 'data-crop': crop ? [crop.x, crop.y, crop.w, crop.h].join(',') : '', 'data-size': size ? `${size.w} × ${size.h} px` : '', title: ratio ? 'Crop size in px; the aspect is kept' : 'Crop size in px', children: [
      jsx(FwNumber, { label: 'Width', prefix: 'W', testid: 'fw-crop-w', value: size ? size.w : 0, min: 1, max: 65536, integer: true, steppers: false, onCommit: n => setSize(n, size ? size.h : FH, 'w') }, 'w'),
      jsx('span', { className: 'fw-wh-x', 'aria-hidden': 'true', children: '×' }, 'x'),
      jsx(FwNumber, { label: 'Height', prefix: 'H', testid: 'fw-crop-h', value: size ? size.h : 0, min: 1, max: 65536, integer: true, steppers: false, onCommit: n => setSize(size ? size.w : FW, n, 'h') }, 'h'),
      jsx('span', { className: 'fw-wh-x', 'aria-hidden': 'true', children: 'px' }, 'u')
    ] }, 'v')] }, 'size'),
    angleRow,
    tools
  ] }, 'crop')] : null
  const foot = on ? [
    jsx(FwButton, { large: true, 'data-testid': 'fw-crop-reset', disabled: !crop, title: crop ? 'Reset crop' : 'Nothing to reset', onClick: reset, children: 'Reset crop' }, 'reset'),
    jsx('span', { className: 'fw-grow' }, 'g'),
    jsx(FwButton, { variant: 'primary', large: true, 'data-testid': 'fw-crop-done', title: 'Done (Enter)', onClick: done, children: 'Done' }, 'done')
  ] : null

  // The agent runs the panel's own operations in this order: crop (null = Reset crop: the whole
  // Original, no turn), rotate, flip, angle, straighten.
  const agentSet = p => {
    let c = crop
    const labels = []
    if (p.crop !== undefined) { c = p.crop == null ? null : cropRead({ ...p.crop, ...cropGeomOf(c) }); labels.push(p.crop == null ? 'Reset crop' : 'Crop') }
    if (p.rotate) { c = cropOpRotate(c, p.rotate); labels.push(p.rotate === 'right' ? 'Rotate right' : 'Rotate left') }
    if (p.flip) { c = cropOpFlip(c, p.flip); labels.push(p.flip === 'horizontal' ? 'Flip horizontal' : 'Flip vertical') }
    if (p.angle !== undefined) { c = cropOpAngle(c, p.angle, W, H, cropPlain(c)); labels.push('Straighten') }
    if (p.straighten) { const [fw, fh] = geomDims(cropGeomOf(c), W, H); c = cropOpStraighten(c, p.straighten, W, H, fw, fh, cropPlain(c)); labels.push('Straighten') }
    // Size as the W / H fields: the agent gives both sides, so the panel's aspect does not apply.
    if (p.size) { c = cropOpSize(c, p.size.w, p.size.h, '', 0, W, H); labels.push('Crop size') }
    const gg = cropGeomOf(c)
    if (c && gg.angle && !geomInside(gg, W, H, cropPlain(c))) c = cropRead({ ...geomFit(gg, W, H, cropPlain(c)), ...gg })
    const changed = write(c, `${labels.join(' + ') || 'Crop'} (Hermes)`)
    const n = changed ? cropRead(c) : developCrop(devRef.current)
    return { changed: Boolean(changed), crop: n, px: n ? cropPx(n, W, H) : null }
  }
  return { crop, section, foot, cropUi, flip, rotate, agentSet }
}
