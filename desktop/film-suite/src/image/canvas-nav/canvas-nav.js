// Canvas navigation (Part B): zoom around a point, wheel pan, zoom presets and
// the Navigator panel. The view is { scale, x, y }: x / y are the offsets of the
// picture centre from the canvas centre in screen px (the same numbers the
// stage, the Edit overlays and the marching ants read through picLeft / picTop).
import { FwIcon } from "../../shared/ui/icons.js";
import { useLayoutEffect, useRef } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

const NAV_MIN = 0.05
const NAV_MAX = 32
const NAV_STEP = 1.25
// At least this much of the picture stays on the canvas while panning.
const NAV_KEEP_PX = 48
const NAV_PRESETS = [
  { id: 'fit', label: 'Fit', keys: 'Shift 1' },
  { id: 'fill', label: 'Fill', keys: 'F' },
  { id: '25', label: '25%', scale: 0.25 },
  { id: '50', label: '50%', scale: 0.5 },
  { id: '100', label: '100%', scale: 1, keys: 'Shift 0' },
  { id: '200', label: '200%', scale: 2 },
  { id: '400', label: '400%', scale: 4 }
]

// The canvas zoom keys (Figma): Shift+1 fit, Shift+0 100 %, + / − zoom; Ctrl/⌘+Alt+0 is
// 100 % too (Photoshop). Read from the physical key (event.code), so a layout that puts
// a digit or the plus on a shifted key still gets the action printed on its tooltip
// (on German keys Shift+0 types '=', which must not zoom in). Ctrl/⌘ alone never zooms
// here: the app window owns Ctrl/⌘+0, + and −, and Hermes owns Ctrl/⌘+1.
function navZoomKey(event) {
  const c = String(event.code || ''), k = String(event.key || '')
  const mod = event.ctrlKey || event.metaKey
  if (mod && event.altKey && !event.shiftKey && (c === 'Digit0' || c === 'Numpad0')) return '100'
  if (mod || event.altKey) return null
  if (event.shiftKey && c === 'Digit1') return 'fit'
  if (event.shiftKey && c === 'Digit0') return '100'
  if (c === 'NumpadAdd') return 'in'
  if (c === 'NumpadSubtract') return 'out'
  if (c === 'Digit0' || c === 'Digit1') return null
  if (k === '+' || (k === '=' && !event.shiftKey)) return 'in'
  if (k === '-') return 'out'
  return null
}

const navClampScale = s => Math.min(NAV_MAX, Math.max(NAV_MIN, Number.isFinite(Number(s)) && Number(s) > 0 ? Number(s) : 1))

/** The view on screen: Fit / Fill are computed scales centred on the canvas. */
function navView(zoom, fitScale, fillScale) {
  if (zoom.fit) return { scale: zoom.fill ? fillScale : fitScale, x: 0, y: 0 }
  return { scale: zoom.scale, x: zoom.x, y: zoom.y }
}

/** Keep at least NAV_KEEP_PX of the picture on the canvas on each axis. */
function navClampPan(view, box, natW, natH) {
  if (!box || !box.w || !box.h) return view
  const lim = (b, p) => { const keep = Math.min(NAV_KEEP_PX, p, b); return Math.max(0, (b + p) / 2 - keep) }
  const lx = lim(box.w, natW * view.scale), ly = lim(box.h, natH * view.scale)
  return { ...view, x: Math.max(-lx, Math.min(lx, view.x)), y: Math.max(-ly, Math.min(ly, view.y)) }
}

/**
 * Zoom to `nextScale` so the picture point under `cursor` (canvas-local px)
 * stays under it. No cursor = the canvas centre (buttons, keys, presets).
 */
function navZoomAt(view, nextScale, cursor, box, natW, natH) {
  const s = navClampScale(nextScale), k = s / (view.scale || 1)
  const bw = (box && box.w) || 0, bh = (box && box.h) || 0
  const cx = cursor ? cursor.x - bw / 2 : 0, cy = cursor ? cursor.y - bh / 2 : 0
  const next = { fit: false, fill: false, scale: s, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }
  return natW && natH ? navClampPan(next, box, natW, natH) : next
}

/** One wheel event's zoom factor: a mouse notch is x1.26, a pinch is smooth. */
function navWheelFactor(deltaY) {
  const d = Number(deltaY) || 0
  return Math.exp(-Math.sign(d) * Math.min(Math.abs(d) * 0.01, 0.23))
}

/** Plain wheel pans vertically, Shift+wheel horizontally; only an axis the picture overflows moves. */
function navWheelPan(view, dx, dy, shift, box, natW, natH) {
  const h = shift ? (dx || dy) : dx, v = shift ? 0 : dy
  const pw = natW * view.scale, ph = natH * view.scale
  const next = { fit: false, fill: false, scale: view.scale, x: pw > box.w ? view.x - h : view.x, y: ph > box.h ? view.y - v : view.y }
  return navClampPan(next, box, natW, natH)
}

/** The part of the picture the canvas shows, in picture px (clamped to the picture). */
function navVisible(view, box, natW, natH) {
  const left = (box.w - natW * view.scale) / 2 + view.x, top = (box.h - natH * view.scale) / 2 + view.y
  const x0 = Math.max(0, -left / view.scale), y0 = Math.max(0, -top / view.scale)
  const x1 = Math.min(natW, (box.w - left) / view.scale), y1 = Math.min(natH, (box.h - top) / view.scale)
  return { x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) }
}

/** Centre the canvas on picture point (u, v). */
function navCentreOn(view, u, v, box, natW, natH) {
  return navClampPan({ fit: false, fill: false, scale: view.scale, x: -(u - natW / 2) * view.scale, y: -(v - natH / 2) * view.scale }, box, natW, natH)
}

/** View frame drag / click-to-centre on a thumbnail of the picture (shared by the minimap). */
function useNavThumb({ natW, natH, view, box, onView }) {
  const thumbRef = useRef(null)
  const dragRef = useRef(null)
  const vis = natW && natH && box && box.w ? navVisible(view, box, natW, natH) : { x0: 0, y0: 0, x1: 0, y1: 0 }
  const toPic = event => { const r = thumbRef.current.getBoundingClientRect(), k = r.width / natW || 1; return [(event.clientX - r.left) / k, (event.clientY - r.top) / k] }
  const onPointerDown = event => {
    event.stopPropagation()
    if (event.button !== 0 || !thumbRef.current) return
    event.preventDefault()
    if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId)
    const [u, v] = toPic(event)
    const inside = u >= vis.x0 && u <= vis.x1 && v >= vis.y0 && v <= vis.y1
    const base = inside ? view : navCentreOn(view, u, v, box, natW, natH)
    if (!inside) onView(base)
    dragRef.current = { u, v, x: base.x, y: base.y }
  }
  const onPointerMove = event => {
    const d = dragRef.current
    if (!d) return
    const [u, v] = toPic(event)
    onView(navClampPan({ fit: false, fill: false, scale: view.scale, x: d.x - (u - d.u) * view.scale, y: d.y - (v - d.v) * view.scale }, box, natW, natH))
  }
  const end = () => { dragRef.current = null }
  return { thumbRef, vis, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } }
}

const NAV_MINI_W = 200
const NAV_MINI_H = 150
/** E11: the Navigator as a minimap in the canvas corner, shown only while the picture is larger than the canvas. */
function FwMinimap({ src, natW, natH, view, box, onView }) {
  const nav = useNavThumb({ natW, natH, view, box, onView })
  if (!src || !natW || !natH || !box || !box.w || !box.h) return null
  if (natW * view.scale <= box.w + 0.5 && natH * view.scale <= box.h + 0.5) return null
  // At most 200 x 150 and never more than a quarter of the canvas side.
  const k = Math.min(NAV_MINI_W / natW, NAV_MINI_H / natH, box.w * 0.25 / natW, box.h * 0.25 / natH)
  const { vis } = nav
  return jsxs('div', { ref: nav.thumbRef, className: 'fw-mini', 'data-testid': 'fw-nav-thumb', 'aria-label': 'Navigator', role: 'img', title: 'Navigator', style: { width: Math.round(natW * k) + 'px', height: Math.round(natH * k) + 'px' }, ...nav.handlers, onContextMenu: event => event.stopPropagation(), children: [
    jsx('img', { src, alt: '', draggable: false }, 'img'),
    jsx('div', { className: 'fw-mini-view', 'data-testid': 'fw-nav-view', style: { left: vis.x0 / natW * 100 + '%', top: vis.y0 / natH * 100 + '%', width: (vis.x1 - vis.x0) / natW * 100 + '%', height: (vis.y1 - vis.y0) / natH * 100 + '%' } }, 'view')
  ] })
}

/** The zoom preset menu under the readout. */
function FwZoomMenu({ at, checked, onPick, onClose }) {
  const listRef = useRef(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const on = list.querySelector('[aria-checked="true"]') || list.querySelector('button')
    if (on) on.focus({ preventScroll: true })
  }, [])
  const move = (event, by) => {
    const items = [...listRef.current.querySelectorAll('button')]
    const i = items.indexOf(event.target)
    const next = items[(i + by + items.length) % items.length]
    if (next) next.focus()
  }
  return [
    jsx('div', { className: 'fw-menu-scrim', 'aria-hidden': 'true', onPointerDown: onClose }, 'zscrim'),
    jsx('div', { ref: listRef, className: 'fw-menu fw-zoom-menu', role: 'menu', 'aria-label': 'Zoom presets', 'data-testid': 'fw-zoom-menu', style: { left: at.left + 'px', top: at.top + 'px' },
      onKeyDown: event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); move(event, event.key === 'ArrowDown' ? 1 : -1) }
        else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); onClose() }
      },
      children: NAV_PRESETS.map((preset, i) => [
        i === 2 ? jsx('div', { className: 'fw-menu-sep', role: 'separator' }, 'sep') : null,
        jsxs('button', { type: 'button', role: 'menuitemradio', className: 'fw-menu-i', 'aria-checked': checked(preset), 'data-testid': 'fw-zoom-preset', 'data-zoom': preset.id, onClick: () => onPick(preset), children: [
          jsx('span', { className: 'fw-zoom-chk', 'aria-hidden': 'true', children: checked(preset) ? jsx(FwIcon, { name: 'check' }) : null }, 'c'),
          jsx('span', { className: 'fw-grow', children: preset.label }, 'l'),
          preset.keys ? jsx('span', { className: 'fw-menu-k', children: preset.keys }, 'k') : null
        ] }, preset.id)
      ]).flat().filter(Boolean) }, 'zmenu')
  ]
}

const FW_NAV_CSS = `
.fw-zoom-menu{min-width:160px}
.fw-zoom-menu .fw-menu-k{font-size:var(--fw-fs,.75rem)}
.fw .fw-zoomv{display:inline-flex;align-items:center;justify-content:center;gap:2px}
.fw-zoomv-chev{width:14px;height:14px;flex:none;color:var(--fw-t3)}
.fw-zoom-chk{display:inline-flex;width:16px;flex:none}
.fw-zoom-chk .fw-ic{width:14px;height:14px}
.fw-mini{position:absolute;right:12px;bottom:12px;z-index:5;overflow:hidden;background:var(--fw-stage);box-shadow:0 0 0 1px var(--fw-line-2),0 4px 16px rgb(0 0 0 / .5);cursor:pointer;touch-action:none;user-select:none}
.fw-mini img{display:block;width:100%;height:100%;object-fit:fill;pointer-events:none}
.fw-mini-view{position:absolute;box-sizing:border-box;border:1px solid var(--fw-pick);box-shadow:0 0 0 1px rgb(0 0 0 / .55),0 0 0 9999px rgb(0 0 0 / .45);pointer-events:none}
`

export { FW_NAV_CSS, FwMinimap, FwZoomMenu, NAV_MINI_H, NAV_MINI_W, NAV_KEEP_PX, NAV_MAX, NAV_MIN, NAV_PRESETS, NAV_STEP, navCentreOn, navClampPan, navClampScale, navView, navVisible, navWheelFactor, navWheelPan, navZoomAt, navZoomKey };
