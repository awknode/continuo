// Migrated declarations: original text and comments preserved.
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { FW_OBJECT_LIVE } from "../feature-flags.js";
import { SEL_CURSOR_MOVE, SEL_CURSOR_ROTATE, SEL_MODE_WORD, SEL_XF_HANDLES, selCanvas, selCombine, selFull, selMaskCanvas, selModeOf, selOutline, selOutlineOf, selPaintTint, selShape, selShift, selStroke, selWand, selXfPoint } from "../selection/sel-history-max.js";
import { cropLayerStyle, cropStagePaint, cropStageToSrc, cropUiPaint, cropUiPt } from "../module/parts/crop-stage.js";
import { geomApply } from "../develop/geometry.js";
import { GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

function FwEditStage({ doc, ver, picture, geo, tool, opts, show, onCommit, apiRef, focusStage, panOn, spaceOn, objectJob, onObject, preview, previewKey, override, xform, onXform, onMenu, onBrushOpt, getPixels, antsOff, devRef, devOn, cutout, maskUi, maskOverlayRef, cropShade, view = null }) {
  const tintRef = useRef(null)
  const antsRef = useRef(null)
  const hitRef = useRef(null)
  const drawRef = useRef(null) // the gesture in progress
  const polyRef = useRef(null)
  const hoverRef = useRef(null)
  const liveRef = useRef(null) // brush stroke mask before commit, when the canvas shows it
  const strokeRef = useRef(null) // the buffer the brush paints into
  const maskCRef = useRef(null)
  const shownRef = useRef({ key: '', outline: null })
  const sizeUsedRef = useRef(0)
  const [liveTick, setLiveTick] = useState(0)
  const dashRef = useRef(0)
  const w = doc.w, h = doc.h
  const wand = tool === 'wand' || (tool === 'object' && opts.objKind === 'wand')
  const brushy = tool === 'brush' || tool === 'eraser'
  const toSrc = (event, el) => { const r = el.getBoundingClientRect(); return cropStageToSrc(view, geo, event.clientX - r.left, event.clientY - r.top) }
  const shownMask = () => liveRef.current || preview || doc.mask
  const shownKey = () => (liveRef.current ? 'live' : preview ? 'p:' + previewKey : 'd:' + doc.key + ':' + doc.ver)
  const moveXf = () => { const d = drawRef.current; return d && d.kind === 'move' ? { dx: d.dx, dy: d.dy } : xform ? xform : null }
  const edgeC = useMemo(() => {
    if (!show || !show.edge) return null
    const c = selCanvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), px = img.data
    for (let i = 0, j = 3; i < show.edge.length; i++, j += 4) px[j] = show.edge[i] ? 0 : 217
    g.putImageData(img, 0, 0)
    return c
  }, [show && show.edge, w, h])
  // The display at source size; the mask canvas is rebuilt only when the shown mask changes.
  const drawTint = rebuild => {
    const c = tintRef.current
    if (!c) return
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    if (!maskCRef.current || maskCRef.current.width !== w || maskCRef.current.height !== h) { maskCRef.current = selCanvas(w, h); rebuild = true }
    const mask = shownMask()
    if (rebuild) selMaskCanvas(maskCRef.current, mask, w, h)
    selPaintTint(c, w, h, mask ? maskCRef.current : null, show, moveXf(), edgeC)
    c.dataset.ver = shownKey()
  }
  useEffect(() => { drawTint(true) }, [ver, previewKey, Boolean(preview), w, h])
  const showKey = show ? [show.id, show.opacity, String(show.colour), show.where, show.fill].join('|') : ''
  useEffect(() => { drawTint(false) }, [showKey, xform, edgeC])
  // Ants + gesture overlay at screen resolution; the dash moves every 100 ms.
  const paint = () => {
    const c = antsRef.current
    if (!c) return
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    const cw = Math.max(1, Math.round(geo.boxW * dpr)), ch = Math.max(1, Math.round(geo.boxH * dpr))
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch }
    const g = c.getContext('2d')
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch)
    // A turned or framed crop (crop-stage.js): picture px are drawn through the view's affine.
    const [gl0, gt0] = cropStagePaint(g, view, geo, dpr)
    const sx = x => Math.round((gl0 + x * geo.scale) * dpr) + 0.5, sy = y => Math.round((gt0 + y * geo.scale) * dpr) + 0.5
    const fx = x => (gl0 + x * geo.scale) * dpr, fy = y => (gt0 + y * geo.scale) * dpr
    const ants = path => {
      g.lineWidth = 1
      g.setLineDash([]); g.strokeStyle = '#fff'; path(); g.stroke()
      g.setLineDash([4 * dpr, 4 * dpr]); g.lineDashOffset = -dashRef.current * dpr; g.strokeStyle = '#000'; path(); g.stroke()
    }
    let drawn = 0
    const d = drawRef.current
    const showAnts = show && show.ants !== false && !antsOff && !liveRef.current
    if (showAnts) {
      const key = shownKey()
      if (shownRef.current.key !== key) { const m = shownMask(); shownRef.current = { key, outline: m ? (preview ? selOutline(m, w, h) : selOutlineOf(doc)) : null } }
      const segs = shownRef.current.outline
      if (segs && segs.length) {
        const mv = d && d.kind === 'move' ? d : null
        if (xform) {
          const P = (x, y) => selXfPoint(xform.box, xform.t, x, y)
          ants(() => { g.beginPath(); for (let i = 0; i < segs.length; i += 4) { const a = P(segs[i], segs[i + 1]), b = P(segs[i + 2], segs[i + 3]); g.moveTo(fx(a[0]), fy(a[1])); g.lineTo(fx(b[0]), fy(b[1])) } })
        } else {
          const ox = mv ? mv.dx : 0, oy = mv ? mv.dy : 0
          ants(() => { g.beginPath(); for (let i = 0; i < segs.length; i += 4) { g.moveTo(sx(segs[i] + ox), sy(segs[i + 1] + oy)); g.lineTo(sx(segs[i + 2] + ox), sy(segs[i + 3] + oy)) } })
        }
        drawn = segs.length / 4
      }
    }
    if (xform) {
      const b = xform.box, P = (hx, hy) => selXfPoint(b, xform.t, b[0] + b[2] * (hx + 1) / 2, b[1] + b[3] * (hy + 1) / 2)
      g.setLineDash([]); g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.9)'
      g.beginPath(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([hx, hy], i) => { const p = P(hx, hy); i ? g.lineTo(fx(p[0]), fy(p[1])) : g.moveTo(fx(p[0]), fy(p[1])) }); g.closePath(); g.stroke()
      for (const [hx, hy] of SEL_XF_HANDLES) { const p = P(hx, hy), s = 4 * dpr; g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.fillRect(fx(p[0]) - s, fy(p[1]) - s, 2 * s, 2 * s); g.strokeRect(fx(p[0]) - s + 0.5, fy(p[1]) - s + 0.5, 2 * s - 1, 2 * s - 1) }
      const cp = P(0, 0); g.strokeStyle = '#fff'; g.beginPath(); g.arc(fx(cp[0]), fy(cp[1]), 3 * dpr, 0, Math.PI * 2); g.stroke()
    }
    if (d && (d.kind === 'rect' || d.kind === 'ellipse' || d.kind === 'object') && d.shape) {
      const s = d.shape, x0 = sx(Math.min(s.x0, s.x1)), y0 = sy(Math.min(s.y0, s.y1)), x1 = sx(Math.max(s.x0, s.x1)), y1 = sy(Math.max(s.y0, s.y1))
      ants(() => { g.beginPath(); if (d.kind !== 'ellipse') g.rect(x0, y0, x1 - x0, y1 - y0); else g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max(0.5, (x1 - x0) / 2), Math.max(0.5, (y1 - y0) / 2), 0, 0, Math.PI * 2) })
    }
    if (d && d.kind === 'lasso' && d.points.length > 1) ants(() => { g.beginPath(); d.points.forEach(([x, y], i) => (i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y)))) })
    const p = polyRef.current
    if (p && p.points.length) {
      ants(() => { g.beginPath(); p.points.forEach(([x, y], i) => (i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y)))); if (p.at) g.lineTo(sx(p.at[0]), sy(p.at[1])) })
      if (p.near) { g.setLineDash([]); g.strokeStyle = '#fff'; g.beginPath(); g.arc(sx(p.points[0][0]), sy(p.points[0][1]), 6 * dpr, 0, Math.PI * 2); g.stroke() }
    }
    const hv = d && d.kind === 'size' ? d.at : hoverRef.current
    if (hv && (brushy || override) && !xform && !(maskUi && maskUi.brush)) {
      const rr = Math.max(1, (opts.size / 2) * geo.scale * dpr)
      g.setLineDash([]); g.lineWidth = 1
      g.strokeStyle = 'rgba(0,0,0,.85)'; g.beginPath(); g.arc(sx(hv[0]), sy(hv[1]), rr + 1, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = '#fff'; g.beginPath(); g.arc(sx(hv[0]), sy(hv[1]), rr, 0, Math.PI * 2); g.stroke()
      if (opts.hardness < 100) { const rh = Math.max(0.5, rr * opts.hardness / 100); g.setLineDash([3 * dpr, 3 * dpr]); g.beginPath(); g.arc(sx(hv[0]), sy(hv[1]), rh, 0, Math.PI * 2); g.stroke(); g.setLineDash([]) }
      if (d && d.kind === 'size') {
        const text = `${Math.round(opts.size)} px · ${Math.round(opts.hardness)} %`
        g.font = `${12 * dpr}px system-ui, sans-serif`; const tw = g.measureText(text).width
        const tx = sx(hv[0]) + rr + 8 * dpr, ty = sy(hv[1])
        g.fillStyle = 'rgba(8,8,10,.86)'; g.fillRect(tx - 4 * dpr, ty - 10 * dpr, tw + 8 * dpr, 20 * dpr); g.fillStyle = '#fff'; g.fillText(text, tx, ty + 4 * dpr)
      }
    }
    // Crop outside Crop mode: what is cut away is covered with the canvas colour (the frame is the picture).
    if (cropShade && view) {
      // In view px: the framed crop is the whole view; else the crop of the turned picture.
      const r = view.framed ? [0, 0, view.w, view.h] : [cropShade.x * view.fw, cropShade.y * view.fh, cropShade.w * view.fw, cropShade.h * view.fh]
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = getComputedStyle(c).getPropertyValue('--fw-s0').trim() || '#08080a'
      g.beginPath(); g.rect(0, 0, cw, ch); g.rect((geo.left + r[0] * geo.scale) * dpr, (geo.top + r[1] * geo.scale) * dpr, r[2] * geo.scale * dpr, r[3] * geo.scale * dpr); g.fill('evenodd')
      g.setTransform(1, 0, 0, 1, 0, 0)
      const [l1, t1] = cropStagePaint(g, view, geo, dpr); void l1; void t1
    } else if (cropShade) {
      const X0 = fx(0), Y0 = fy(0), X1 = fx(w), Y1 = fy(h), a = fx(cropShade.x * w), b = fy(cropShade.y * h), cc = fx((cropShade.x + cropShade.w) * w), e = fy((cropShade.y + cropShade.h) * h)
      g.fillStyle = getComputedStyle(c).getPropertyValue('--fw-s0').trim() || '#08080a'
      g.fillRect(X0 - 1, Y0 - 1, X1 - X0 + 2, b - Y0 + 1); g.fillRect(X0 - 1, e, X1 - X0 + 2, Y1 - e + 1); g.fillRect(X0 - 1, b, a - X0 + 1, e - b); g.fillRect(cc, b, X1 - cc + 1, e - b)
    }
    c.dataset.crop = cropShade ? [cropShade.x, cropShade.y, cropShade.w, cropShade.h].join(',') : ''
    // Masks: the selected shape's outline and handles (use-image-masks.js); Crop: the frame (use-image-crop.js).
    if (maskUi && !cropUiPaint(maskUi, g, view, geo, dpr)) maskUi.paint(g, fx, fy, dpr, geo.scale, hoverRef.current)
    g.setTransform(1, 0, 0, 1, 0, 0)
    c.dataset.mask = maskUi ? maskUi.key : ''
    c.dataset.drawn = String(drawn)
    c.dataset.dash = String(dashRef.current)
  }
  useEffect(paint)
  useEffect(() => {
    const id = setInterval(() => { dashRef.current = (dashRef.current + 1) % 8; if (doc.mask || preview || drawRef.current || polyRef.current) paint() }, 100)
    return () => clearInterval(id)
  })
  const commitShape = (shape, mode, label) => {
    const raster = selShape(w, h, shape)
    if (!raster) return
    onCommit(selCombine(doc.mask, raster, mode), label + SEL_MODE_WORD[mode])
  }
  const finishPoly = () => {
    const p = polyRef.current
    polyRef.current = null
    if (p && p.points.length >= 3) commitShape({ kind: 'poly', points: p.points }, p.mode, 'Polygon lasso')
    paint()
  }
  if (apiRef) apiRef.current = {
    key: event => {
      const p = polyRef.current
      if (!p) return false
      if (event.key === 'Enter') { finishPoly(); return true }
      if (event.key === 'Escape') { polyRef.current = null; paint(); return true }
      if (event.key === 'Backspace') { p.points.pop(); if (!p.points.length) polyRef.current = null; paint(); return true }
      return false
    },
    busy: () => Boolean(drawRef.current || polyRef.current)
  }
  useEffect(() => { polyRef.current = null; drawRef.current = null; liveRef.current = null }, [tool, doc.key])
  useEffect(() => { const el = hitRef.current; if (el) { el.dataset.hover = ''; el.style.cursor = '' } }, [tool, opts.mode, opts.objKind, Boolean(xform), Boolean(override)])
  const insideSel = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); return Boolean(doc.mask) && xi >= 0 && yi >= 0 && xi < w && yi < h && doc.mask[yi * w + xi] >= 128 }
  // Transform box hit test in screen px: a handle, inside (move) or outside (rotate).
  const xfHit = (x, y) => {
    if (!xform) return null
    const b = xform.box, t = xform.t, P = (hx, hy) => selXfPoint(b, t, b[0] + b[2] * (hx + 1) / 2, b[1] + b[3] * (hy + 1) / 2)
    for (const [hx, hy] of SEL_XF_HANDLES) { const q = P(hx, hy); if (Math.hypot((q[0] - x) * geo.scale, (q[1] - y) * geo.scale) <= 7) return { kind: 'scale', hx, hy } }
    const cx = b[0] + b[2] / 2 + t.tx, cy = b[1] + b[3] / 2 + t.ty, co = Math.cos(-t.rot), si = Math.sin(-t.rot)
    const lx = (co * (x - cx) - si * (y - cy)) / t.sx, ly = (si * (x - cx) + co * (y - cy)) / t.sy
    return Math.abs(lx) <= b[2] / 2 && Math.abs(ly) <= b[3] / 2 ? { kind: 'move' } : { kind: 'rotate' }
  }
  const hoverCursor = (x, y) => {
    const el = hitRef.current
    if (!el) return
    let v = ''
    const mh = maskUi && !xform ? maskUi.hit(...cropUiPt(maskUi, view, x, y), geo.scale) : null
    if (mh) { if (el.dataset.hover !== 'mask-' + mh) { el.dataset.hover = 'mask-' + mh; el.style.cursor = maskUi.cursor(mh) } return }
    if (xform) { const hit = xfHit(x, y); v = !hit ? '' : hit.kind === 'scale' ? (hit.hx && hit.hy ? (hit.hx === hit.hy ? 'xf-nwse' : 'xf-nesw') : hit.hx ? 'xf-ew' : 'xf-ns') : 'xf-' + hit.kind }
    else if ((tool === 'rect' || (tool === 'lasso' && !polyRef.current) || wand) && opts.mode === 'new' && !override && insideSel(x, y)) v = 'move-sel'
    if (el.dataset.hover !== v) { el.dataset.hover = v; el.style.cursor = v === 'move-sel' || v === 'xf-move' ? SEL_CURSOR_MOVE : v === 'xf-rotate' ? SEL_CURSOR_ROTATE : '' }
  }
  const onDown = event => {
    const el = event.currentTarget
    const [x, y] = toSrc(event, el)
    if (event.button === 2) {
      if (event.altKey && (brushy || override)) {
        event.preventDefault()
        focusStage() // a focused number field would keep showing its typed value
        el.setPointerCapture && el.setPointerCapture(event.pointerId)
        drawRef.current = { kind: 'size', cx: event.clientX, cy: event.clientY, size0: opts.size, hard0: opts.hardness, at: [x, y] }
        sizeUsedRef.current = Date.now()
      }
      return
    }
    // A mask handle wins over Move, Hand and the selection tools (only Space pans over it); one History row per drag.
    const mh = event.button === 0 && maskUi && !xform && !override && !spaceOn() ? maskUi.hit(...cropUiPt(maskUi, view, x, y), geo.scale) : null
    if (mh) {
      event.preventDefault(); event.stopPropagation()
      focusStage()
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'mask', id: mh }
      maskUi.drag(mh, ...cropUiPt(maskUi, view, x, y), 'start')
      return
    }
    // Masks > Brush: a stroke on the selected Brush component (Alt erases); wins over Move and Hand.
    if (event.button === 0 && maskUi && maskUi.brush && !xform && !override && !spaceOn()) {
      event.preventDefault(); focusStage()
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'maskBrush' }
      maskUi.brush(x, y, 'start', { alt: event.altKey })
      return
    }
    // Masks > Object: a click places a point (Alt leaves out), a drag a box; wins over Move and Hand.
    if (event.button === 0 && maskUi && maskUi.pick && !xform && !override && !spaceOn()) {
      event.preventDefault(); focusStage()
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'object', pick: true, mode: 'new', sx: event.clientX, sy: event.clientY, x0: x, y0: y, shape: null, alt: event.altKey, shift: event.shiftKey }
      return
    }
    if (event.button !== 0 || panOn()) return
    event.preventDefault()
    focusStage()
    if (xform) {
      const hit = xfHit(x, y)
      if (!hit) return
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'xf', hit, t0: { ...xform.t }, p0: [x, y] }
      return
    }
    const mode = selModeOf(event, opts.mode)
    const canMove = !override && (tool === 'rect' || (tool === 'lasso' && !polyRef.current) || wand) && mode === 'new'
    if (canMove && insideSel(x, y)) {
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'move', x0: x, y0: y, dx: 0, dy: 0, sx: event.clientX, sy: event.clientY }
      return
    }
    if (override || brushy) {
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      const erase = (tool === 'eraser') !== event.altKey
      const base = override ? override.base().slice() : doc.mask ? doc.mask.slice() : show && show.quick ? selFull(w * h) : new Uint8Array(w * h)
      strokeRef.current = base
      liveRef.current = override && override.hidden ? null : base
      drawRef.current = { kind: 'brush', erase, x, y }
      selStroke(base, w, h, x, y, x, y, opts.size, opts.hardness / 100, erase, (opts.opacity ?? 100) / 100)
      drawTint(true); setLiveTick(t => t + 1)
    } else if (tool === 'rect') {
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: opts.shape, mode, sx: event.clientX, sy: event.clientY, x0: x, y0: y, px: x, py: y, shift: event.shiftKey, alt: event.altKey, shape: null }
    } else if (tool === 'lasso' && opts.lasso === 'free') {
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'lasso', mode, points: [[x, y]], last: [event.clientX, event.clientY] }
    } else if (tool === 'lasso') {
      const p = polyRef.current
      if (!p) { polyRef.current = { mode, points: [[x, y]], at: [x, y], near: false }; paint(); return }
      const f = p.points[0], near = Math.hypot((x - f[0]) * geo.scale, (y - f[1]) * geo.scale) <= 8
      if (near && p.points.length >= 3) { finishPoly(); return }
      if (event.detail >= 2 && p.points.length >= 3) { finishPoly(); return }
      p.points.push([x, y]); paint()
    } else if (wand) {
      drawRef.current = { kind: 'wand', mode, x, y, sx: event.clientX, sy: event.clientY }
    } else if (tool === 'object' && onObject) {
      el.setPointerCapture && el.setPointerCapture(event.pointerId)
      drawRef.current = { kind: 'object', mode, sx: event.clientX, sy: event.clientY, x0: x, y0: y, shape: null, alt: event.altKey, shift: event.shiftKey }
    }
  }
  const onMove = event => {
    const el = event.currentTarget
    const [x, y] = toSrc(event, el)
    hoverRef.current = [x, y]
    const d = drawRef.current
    const p = polyRef.current
    if (!d) hoverCursor(x, y)
    if (p) { p.at = [x, y]; const f = p.points[0]; p.near = p.points.length >= 3 && Math.hypot((x - f[0]) * geo.scale, (y - f[1]) * geo.scale) <= 8; paint(); return }
    if (!d) { if (brushy || override || (maskUi && maskUi.brush)) paint(); return }
    if (d.kind === 'mask') { maskUi && maskUi.drag(d.id, ...cropUiPt(maskUi, view, x, y), 'move'); return }
    if (d.kind === 'maskBrush') { maskUi && maskUi.brush && maskUi.brush(x, y, 'move'); paint(); return }
    if (d.kind === 'size') {
      onBrushOpt({ size: Math.round(Math.max(1, Math.min(1000, d.size0 + 2 * (event.clientX - d.cx) / geo.scale))), hardness: Math.round(Math.max(0, Math.min(100, d.hard0 - (event.clientY - d.cy) * 0.5))) })
    } else if (d.kind === 'move') {
      let dx = x - d.x0, dy = y - d.y0
      if (event.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); dx = l * Math.cos(a); dy = l * Math.sin(a) }
      d.dx = Math.round(dx); d.dy = Math.round(dy)
      drawTint(false); paint()
      if (antsRef.current) antsRef.current.dataset.move = `${d.dx},${d.dy}`
    } else if (d.kind === 'xf') {
      const t0 = d.t0, b = xform.box, t = { ...t0 }
      if (d.hit.kind === 'move') {
        let dx = x - d.p0[0], dy = y - d.p0[1]
        if (event.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); dx = l * Math.cos(a); dy = l * Math.sin(a) }
        t.tx = t0.tx + dx; t.ty = t0.ty + dy
      } else if (d.hit.kind === 'rotate') {
        const cx = b[0] + b[2] / 2 + t0.tx, cy = b[1] + b[3] / 2 + t0.ty
        let rot = t0.rot + Math.atan2(y - cy, x - cx) - Math.atan2(d.p0[1] - cy, d.p0[0] - cx)
        if (event.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12)
        t.rot = rot
      } else {
        const { hx, hy } = d.hit, cx0 = b[0] + b[2] / 2 + t0.tx, cy0 = b[1] + b[3] / 2 + t0.ty, co = Math.cos(-t0.rot), si = Math.sin(-t0.rot)
        const qx = co * (x - cx0) - si * (y - cy0), qy = si * (x - cx0) + co * (y - cy0)
        const a = b[2] * t0.sx / 2, bb = b[3] * t0.sy / 2, centre = event.altKey
        let nw = hx ? Math.max(1, centre ? 2 * hx * qx : hx * qx + a) : 2 * a, nh = hy ? Math.max(1, centre ? 2 * hy * qy : hy * qy + bb) : 2 * bb
        if (hx && hy && !event.shiftKey) { const f = Math.max(nw / (2 * a), nh / (2 * bb)); nw = 2 * a * f; nh = 2 * bb * f }
        const ux = centre || !hx ? 0 : -hx * a + hx * nw / 2, uy = centre || !hy ? 0 : -hy * bb + hy * nh / 2
        const cr = Math.cos(t0.rot), sr = Math.sin(t0.rot)
        t.sx = nw / b[2]; t.sy = nh / b[3]; t.tx = t0.tx + cr * ux - sr * uy; t.ty = t0.ty + sr * ux + cr * uy
      }
      onXform(t)
    } else if (d.kind === 'rect' || d.kind === 'ellipse' || d.kind === 'object') {
      if (d.kind !== 'object' && spaceOn && spaceOn()) { d.x0 += x - d.px; d.y0 += y - d.py; d.spaced = true }
      d.px = x; d.py = y
      let dx = x - d.x0, dy = y - d.y0
      if (d.kind !== 'object' && event.shiftKey && !d.shift) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m }
      const centre = d.kind !== 'object' && event.altKey && !d.alt
      d.shape = centre ? { x0: d.x0 - dx, y0: d.y0 - dy, x1: d.x0 + dx, y1: d.y0 + dy } : { x0: d.x0, y0: d.y0, x1: d.x0 + dx, y1: d.y0 + dy }
      paint()
      if (d.shape) { const s = d.shape; const c = antsRef.current; if (c) c.dataset.box = [s.x0, s.y0, s.x1, s.y1].map(Math.round).join(',') }
    } else if (d.kind === 'lasso') {
      if (Math.hypot(event.clientX - d.last[0], event.clientY - d.last[1]) >= 1) { d.points.push([x, y]); d.last = [event.clientX, event.clientY]; paint() }
    } else if (d.kind === 'brush') {
      const box = selStroke(strokeRef.current, w, h, d.x, d.y, x, y, opts.size, opts.hardness / 100, d.erase, (opts.opacity ?? 100) / 100)
      d.x = x; d.y = y
      if (liveRef.current && maskCRef.current && box[2] >= box[0]) { selMaskCanvas(maskCRef.current, liveRef.current, w, h, box); drawTint(false) }
      setLiveTick(t => t + 1)
    }
  }
  const onUp = event => {
    const d = drawRef.current
    if (!d) return
    drawRef.current = null
    if (d.kind === 'mask') { maskUi && maskUi.drag(d.id, 0, 0, 'end'); return }
    if (d.kind === 'maskBrush') { maskUi && maskUi.brush && maskUi.brush(0, 0, 'end'); paint(); return }
    const moved = Math.hypot(event.clientX - (d.sx || event.clientX), event.clientY - (d.sy || event.clientY))
    if (d.kind === 'size') { sizeUsedRef.current = Date.now() } else if (d.kind === 'move') {
      if (d.dx || d.dy) onCommit(selShift(doc.mask, w, h, d.dx, d.dy), 'Move selection')
      else if (moved < 2) onCommit(null, 'Deselect')
      if (antsRef.current) delete antsRef.current.dataset.move
      drawTint(false)
    } else if (d.kind === 'rect' || d.kind === 'ellipse') {
      if (moved < 2 || !d.shape) { if (d.mode === 'new' && doc.mask) onCommit(null, 'Deselect'); paint(); return }
      commitShape({ kind: d.kind, ...d.shape }, d.mode, d.kind === 'rect' ? 'Rectangle' : 'Ellipse')
    } else if (d.kind === 'lasso') {
      if (d.points.length >= 3) commitShape({ kind: 'poly', points: d.points }, d.mode, 'Lasso')
    } else if (d.kind === 'brush') {
      const mask = strokeRef.current
      liveRef.current = null; strokeRef.current = null
      if (override) { override.done(mask, d.erase); drawTint(true) } else onCommit(mask, d.erase ? 'Eraser' : 'Brush')
    } else if (d.kind === 'wand') {
      const rgba = getPixels && getPixels()
      if (rgba && moved < 4) { const m = selWand(rgba, w, h, d.x, d.y, opts.tolerance ?? 32, opts.contiguous !== false, opts.antialias !== false); if (m) onCommit(selCombine(doc.mask, m, d.mode), 'Magic wand' + SEL_MODE_WORD[d.mode]) }
    } else if (d.kind === 'object') {
      const box = moved >= 4 && d.shape ? [Math.min(d.shape.x0, d.shape.x1), Math.min(d.shape.y0, d.shape.y1), Math.abs(d.shape.x1 - d.shape.x0), Math.abs(d.shape.y1 - d.shape.y0)].map(Math.round) : null
      const to = d.pick ? maskUi && maskUi.pick : onObject
      if (to) to({ x: Math.min(w - 1, Math.max(0, Math.floor(d.x0))), y: Math.min(h - 1, Math.max(0, Math.floor(d.y0))), box, negative: d.alt && !d.shift, more: d.shift && !d.alt, mode: d.mode, at: [event.clientX, event.clientY] })
    }
    paint()
  }
  const onMenuEvent = event => {
    event.preventDefault()
    if (Date.now() - sizeUsedRef.current < 600 || drawRef.current || polyRef.current) return
    const [x, y] = toSrc(event, event.currentTarget)
    onMenu && onMenu({ clientX: event.clientX, clientY: event.clientY, inside: insideSel(x, y) })
  }
  const picStyle = cropLayerStyle(view, geo, w, h)
  const pixelated = geo.scale >= 2
  const spinner = objectJob && objectJob.state === 'running' ? objectJob : null
  const spinAt = spinner ? (view ? geomApply(view.m, spinner.x, spinner.y) : [spinner.x, spinner.y]) : null
  void liveTick
  return jsxs('div', { className: 'fw-edit', 'data-testid': 'fw-edit', children: [
    jsx('div', { className: cn('fim-rbox fw-pic fw-edit-pic', pixelated && 'is-px', cutout && 'is-cutout'), 'data-testid': 'image-result', 'data-doc': doc.key, style: picStyle, children: jsx('img', { src: picture.src, alt: 'Original picture', draggable: false, 'data-testid': 'fw-edit-img' }) }, 'pic'),
    // Develop: the render of the Original with the light adjustments (non-destructive; hidden at neutral).
    devRef ? jsx('canvas', { ref: devRef, className: cn('fw-dev-canvas', pixelated && 'is-px'), 'data-testid': 'fw-dev-canvas', 'data-on': devOn ? 'true' : 'false', 'aria-hidden': 'true', style: { ...picStyle, visibility: devOn ? 'visible' : 'hidden' } }, 'dev') : null,
    // Masks: the selected mask in red, from a small weight plane stretched over the picture.
    maskOverlayRef ? jsx('canvas', { ref: maskOverlayRef, className: 'fw-mask-ov', 'data-testid': 'fw-mask-ov', 'aria-hidden': 'true', style: picStyle }, 'mask-ov') : null,
    jsx('canvas', { ref: tintRef, className: cn('fw-sel-tint', pixelated && 'is-px'), 'data-testid': 'fw-sel-tint', 'data-mode': show ? show.id : 'off', 'aria-hidden': 'true', style: picStyle }, 'tint'),
    jsx('canvas', { ref: antsRef, className: 'fw-sel-ants', 'data-testid': 'fw-ants', 'aria-hidden': 'true', style: { width: geo.boxW + 'px', height: geo.boxH + 'px' } }, 'ants'),
    jsx('div', { ref: hitRef, className: 'fw-edit-hit', 'data-testid': 'fw-edit-hit', 'data-geo': [geo.left, geo.top, geo.scale].join(','), 'data-view': view ? [...view.m, view.w, view.h, view.framed ? 1 : 0].join(',') : '', 'data-tool': override ? 'brush' : maskUi && maskUi.brush ? 'brush' : maskUi && maskUi.pick ? 'object' : wand ? 'wand' : tool, onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onContextMenu: onMenuEvent, onPointerCancel: () => { drawRef.current = null; liveRef.current = null; drawTint(true); setLiveTick(t => t + 1) }, onPointerLeave: () => { hoverRef.current = null; if (maskUi && maskUi.leave) maskUi.leave(); if (!drawRef.current) paint() } }, 'hit'),
    spinner ? jsxs('div', { className: 'fw-obj-wait', role: 'status', 'data-testid': 'fw-obj-wait', style: { left: Math.round(geo.left + spinAt[0] * geo.scale) + 'px', top: Math.round(geo.top + spinAt[1] * geo.scale) + 'px' }, children: [jsx(GlyphSpinner, {}, 's'), jsx('span', { children: spinner.text }, 't')] }, 'wait') : null
  ] })
}

// Board E19 / G1 (w4-image): the inspector's tabs follow the workspace. The old left dock (Info, History,
// Kept) is gone: the Media column holds the kept pictures, Info lives in History (Create) and Layers (Edit).
const IMAGE_INSP_TABS = {
  create: [
    { id: 'controls', label: 'Settings', title: 'Settings: model, prompt, references, generation' },
    { id: 'history', label: 'History', title: 'History: this picture and the takes of this session' }
  ],
  edit: [
    { id: 'controls', label: 'Properties', title: 'Properties of the tool in use' },
    { id: 'layers', label: 'Layers', title: 'Layers: the locked Original, the edits, the selection' },
    { id: 'history', label: 'History', title: 'History: every step on this picture' }
  ]
}
// The rail: tools that work are live; the others are announced, never faked.
// Selection tools open the Edit workspace (R3).
const FW_TOOLS = [
  { id: 'move', label: 'Move', icon: 'move', key: 'V', live: true, title: 'Move (V)' },
  { id: 'hand', label: 'Hand', icon: 'hand', key: 'H', live: true, title: 'Hand (H)' },
  { sep: true, id: 'sep1' },
  { id: 'rect', label: 'Marquee select', icon: 'rect', live: true, edit: true, title: 'Marquee (M)' },
  { id: 'lasso', label: 'Lasso', icon: 'lasso', live: true, edit: true, title: 'Lasso (L)' },
  { id: 'object', label: 'Select an object', icon: 'object', live: FW_OBJECT_LIVE, edit: true, title: 'Object (W)' },
  // w23-img (IMG-007): the Magic wand is its own tool, as in Photoshop's W group and Krita's Contiguous Selection.
  { id: 'wand', label: 'Magic wand', icon: 'wand', live: true, edit: true, title: 'Magic wand (W, Shift+W cycles)' },
  { id: 'crop', label: 'Crop', icon: 'crop' },
  { id: 'brush', label: 'Selection brush', icon: 'brush', live: true, edit: true, title: 'Selection brush (B)' },
  { id: 'eraser', label: 'Selection eraser', icon: 'eraser', live: true, edit: true, title: 'Selection eraser (E)' },
  { id: 'type', label: 'Text', icon: 'type' },
  // Image Box (E19): boxes with an intent for the box-reading edit models.
  { sep: true, id: 'sep2' },
  { id: 'box', label: 'Box', icon: 'box', live: true, edit: true, title: 'Box (X)' }
]

export { FW_TOOLS, FwEditStage, IMAGE_INSP_TABS };
