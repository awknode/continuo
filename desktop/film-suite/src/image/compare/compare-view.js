// Compare view: two pictures side by side or under one wipe slider, at one
// linked zoom (Lightroom Compare with Link Focus, Photoshop Match Zoom and
// Location). A view is { z, cx, cy }: z multiplies each picture's own fit,
// (cx, cy) is the point of the picture (0..1) at the pane centre, so two
// pictures of the same aspect line up pixel for pixel at every zoom.
import { FimKeptBadge } from "../components/fim-model-header.js";
import { navWheelFactor } from "../canvas-nav/canvas-nav.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { useEffect, useLayoutEffect, useRef } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

// Space around a fitted picture inside its pane, and the largest zoom (canvas: 3200 %).
const CMP_INSET = 12
const CMP_MAX_SCALE = 32
const CMP_FIT = Object.freeze({ z: 1, cx: 0.5, cy: 0.5 })
const cmpClampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

const cmpFit = (pane, nat) => Math.max(0.005, Math.min((pane.w - 2 * CMP_INSET) / nat.w, (pane.h - 2 * CMP_INSET) / nat.h))
// Zoom bounds per pane: never below Fit unless 100 % is smaller than Fit.
const cmpZBounds = (pane, nat) => { const fit = cmpFit(pane, nat); return [Math.min(1, 1 / fit), CMP_MAX_SCALE / fit] }

/** The picture's rectangle in its pane; an axis that fits stays centred, a larger one never shows past its edge. */
function cmpLayout(view, pane, nat) {
  const s = cmpFit(pane, nat) * view.z, W = nat.w * s, H = nat.h * s
  const cx = W <= pane.w ? 0.5 : cmpClampN(view.cx, pane.w / 2 / W, 1 - pane.w / 2 / W)
  const cy = H <= pane.h ? 0.5 : cmpClampN(view.cy, pane.h / 2 / H, 1 - pane.h / 2 / H)
  return { s, W, H, left: pane.w / 2 - cx * W, top: pane.h / 2 - cy * H, cx, cy }
}
const cmpClamp = (view, pane, nat) => { const L = cmpLayout(view, pane, nat); return { z: view.z, cx: L.cx, cy: L.cy } }

/** Zoom to z so the picture point under `cursor` (pane px) stays under it; no cursor = the pane centre. */
function cmpZoomAt(view, z, cursor, pane, nat) {
  const [lo, hi] = cmpZBounds(pane, nat), z2 = cmpClampN(z, lo, hi)
  const L = cmpLayout(view, pane, nat)
  const px = cursor ? cursor.x : pane.w / 2, py = cursor ? cursor.y : pane.h / 2
  const u = (px - L.left) / L.W, v = (py - L.top) / L.H
  const s2 = cmpFit(pane, nat) * z2
  return cmpClamp({ z: z2, cx: u - (px - pane.w / 2) / (nat.w * s2), cy: v - (py - pane.h / 2) / (nat.h * s2) }, pane, nat)
}
/** Move the picture by (dx, dy) screen px. */
function cmpPan(view, dx, dy, pane, nat) {
  const L = cmpLayout(view, pane, nat)
  return cmpClamp({ z: view.z, cx: L.cx - dx / L.W, cy: L.cy - dy / L.H }, pane, nat)
}

const cmpNat = item => ({
  w: Math.max(1, Number((item && item.picture && item.picture.width) || (item && item.spec && item.spec.width)) || 1024),
  h: Math.max(1, Number((item && item.picture && item.picture.height) || (item && item.spec && item.spec.height)) || 1024)
})

function CmpPicture({ item, L, side }) {
  return jsxs('div', { className: cn('fim-rbox fcmp-pic', L.s >= 2 && 'is-px'), 'data-testid': 'fcmp-pic', 'data-side': side, 'data-job': item.key,
    style: { width: L.W + 'px', height: L.H + 'px', left: L.left + 'px', top: L.top + 'px' },
    children: [
      item.picture
        ? jsx('img', { src: item.picture.src, alt: item.label || (side === 'a' ? 'Picture A' : 'Picture B'), draggable: false }, 'i')
        : jsx('span', { className: 'fcmp-empty', children: item.missing ? 'Picture unavailable' : 'Loading…' }, 'e'),
      item.kept ? jsx(FimKeptBadge, {}, 'k') : null
    ] })
}

function CmpLabel({ side, label, right }) {
  return jsxs('div', { className: cn('fcmp-label', right && 'is-right'), 'data-testid': 'fcmp-label', 'data-side': side, title: label.title, children: [
    jsx('b', { children: side.toUpperCase() }, 'b'),
    label.parts.length ? jsx('span', { children: ' · ' + label.parts.join(' · ') }, 't') : null
  ] })
}

/**
 * The compare surface. `cmp` (use-image-compare.js) owns the pair, the mode,
 * the views and the wipe; this component draws them and turns pointer and
 * wheel input into the same zoom / pan / wipe calls the toolbar makes.
 */
function CompareView({ cmp }) {
  const rootRef = useRef(null)
  const dragRef = useRef(null)
  const liveRef = useRef(cmp)
  liveRef.current = cmp
  useLayoutEffect(() => {
    const node = rootRef.current
    if (!node) return undefined
    const read = () => liveRef.current.setBox(b => (b.w === node.clientWidth && b.h === node.clientHeight ? b : { w: node.clientWidth, h: node.clientHeight }))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  // The canvas pans and zooms with the wheel; inside Compare the wheel drives this view only.
  useEffect(() => {
    const node = rootRef.current
    if (!node) return undefined
    const onWheel = event => {
      event.preventDefault()
      event.stopPropagation()
      const c = liveRef.current, hit = c.hit(event.clientX, event.clientY, node)
      if (!hit) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? c.box.h || 800 : 1
      const dx = event.deltaX * unit, dy = event.deltaY * unit
      if (event.altKey || event.ctrlKey || event.metaKey) c.zoomBy(hit.side, navWheelFactor(dy || dx), hit)
      else c.pan(hit.side, event.shiftKey ? -(dx || dy) : -dx, event.shiftKey ? 0 : -dy)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  const down = side => event => {
    if (event.button !== 0 && event.button !== 1) return
    event.preventDefault()
    if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId)
    const r = event.currentTarget.getBoundingClientRect()
    dragRef.current = { side, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, left: r.left, top: r.top, moved: false, button: event.button }
    cmp.setActive(side === 'both' ? 'a' : side)
    if (rootRef.current) rootRef.current.focus({ preventScroll: true })
  }
  const move = event => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved && Math.hypot(event.clientX - d.x0, event.clientY - d.y0) > 3) d.moved = true
    if (d.moved) { cmp.pan(d.side === 'both' ? 'a' : d.side, event.clientX - d.x, event.clientY - d.y); d.x = event.clientX; d.y = event.clientY }
  }
  const up = event => {
    const d = dragRef.current
    dragRef.current = null
    // A click (no drag) zooms like Lightroom's loupe click: Fit <-> 100 % at that point.
    if (d && !d.moved && d.button === 0) cmp.clickZoom(d.side === 'both' ? 'a' : d.side, { x: event.clientX - d.left, y: event.clientY - d.top })
  }
  const paneProps = (side, pane, extra) => ({ className: cn('fcmp-pane', extra, cmp.activeShown === side && 'is-active'), 'data-testid': 'fcmp-pane', 'data-side': side,
    style: { left: pane.x + 'px', width: pane.w + 'px', height: pane.h + 'px' }, onPointerDown: down(side), onPointerMove: move, onPointerUp: up, onPointerCancel: () => { dragRef.current = null } })

  const { pair, mode, box } = cmp
  const ready = box.w > 0 && box.h > 0
  let body = null
  if (ready && mode === 'slider') {
    const pane = cmp.panes.a
    const La = cmpLayout(cmp.views.a, pane, cmpNat(pair.a)), Lb = cmpLayout(cmp.views.b, pane, cmpNat(pair.b))
    const pct = Math.round(cmp.wipe * 1000) / 10
    const wipeDown = event => {
      event.stopPropagation()
      event.preventDefault()
      if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId)
      // The handle keeps the keyboard after a drag (← → move it on).
      event.currentTarget.focus({ preventScroll: true })
      const r = rootRef.current.getBoundingClientRect()
      dragRef.current = null
      const at = e => cmp.setWipe((e.clientX - r.left - rootRef.current.clientLeft) / pane.w)
      event.currentTarget.onpointermove = at
      event.currentTarget.onpointerup = e => { e.currentTarget.onpointermove = null; e.currentTarget.onpointerup = null }
    }
    const wipeKey = event => {
      const step = event.shiftKey ? 0.1 : 0.01
      const next = { ArrowLeft: cmp.wipe - step, ArrowRight: cmp.wipe + step, Home: 0, End: 1 }[event.key]
      if (next === undefined) return
      event.preventDefault()
      event.stopPropagation()
      cmp.setWipe(next)
    }
    body = jsxs('div', { ...paneProps('both', pane, 'is-wipe'), children: [
      jsx(CmpPicture, { item: pair.a, L: La, side: 'a' }, 'a'),
      jsx('div', { className: 'fcmp-wipe-b', style: { clipPath: `inset(0 0 0 ${pct}%)` }, children: jsx(CmpPicture, { item: pair.b, L: Lb, side: 'b' }) }, 'b'),
      jsx('div', { className: 'fcmp-wipe-line', 'data-testid': 'fcmp-wipe-line', style: { left: pct + '%' }, children: jsx('div', {
        className: 'fcmp-wipe-h', role: 'slider', tabIndex: 0, 'data-testid': 'fcmp-wipe', 'aria-label': 'Wipe between A and B', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct), 'aria-valuetext': `${Math.round(pct)}% A`,
        title: 'Wipe (← →)', onPointerDown: wipeDown, onKeyDown: wipeKey, children: jsx(FwIcon, { name: 'grip' })
      }) }, 'line'),
      jsx(CmpLabel, { side: 'a', label: cmp.labels.a }, 'la'),
      jsx(CmpLabel, { side: 'b', label: cmp.labels.b, right: true }, 'lb')
    ] }, 'wipe')
  } else if (ready) {
    body = ['a', 'b'].map(side => {
      const pane = cmp.panes[side]
      return jsxs('div', { ...paneProps(side, pane), 'data-job': pair[side].key, children: [
        jsx(CmpPicture, { item: pair[side], L: cmpLayout(cmp.views[side], pane, cmpNat(pair[side])), side }, 'p'),
        jsx(CmpLabel, { side, label: cmp.labels[side] }, 'l')
      ] }, side)
    })
  }
  return jsx('div', { ref: rootRef, className: cn('fcmp', 'is-' + mode, cmp.zoomed && 'is-zoomed'), 'data-testid': 'fim-compare', 'data-mode': mode, 'data-linked': cmp.linkedShown ? 'true' : 'false',
    'data-a': pair.a.key, 'data-b': pair.b.key, tabIndex: -1, 'aria-label': `Compare A and B, ${mode === 'slider' ? 'slider' : 'side by side'}`, children: body })
}

export { CMP_FIT, CMP_INSET, CompareView, cmpClamp, cmpFit, cmpLayout, cmpNat, cmpPan, cmpZBounds, cmpZoomAt };
