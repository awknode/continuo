// Compare state and actions (Lightroom Compare / Photoshop Match Zoom and
// Location): the pair, side by side or wipe slider, one linked zoom and
// position, swap, close with Esc. The bar, the keys, the pointer and the
// agent (`compare`) all call the same functions below.
//
// The module's `compare` state is B (as click-to-compare always set it) with
// an optional A override `a`; without `a`, A is the picture on the canvas.
import { fimSpecLine } from "../components/fim-model-header.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { FwButton, FwSeg } from "../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { compareDiff } from "./compare-diff.js";
import { cmpItemOf, cmpLoad, cmpReady, cmpStageItem } from "./compare-items.js";
import { CMP_FIT, CompareView, cmpClamp, cmpFit, cmpNat, cmpPan, cmpZBounds, cmpZoomAt } from "./compare-view.js";
import { navZoomKey } from "../canvas-nav/canvas-nav.js";
import { jsx } from "react/jsx-runtime";

const CMP_MODE_KEY = 'filmSuite.image.compareMode'
const CMP_GAP = 8
const CMP_STEP = 1.25
const near1 = z => Math.abs(z - 1) < 1e-9
const cmpOther = side => (side === 'a' ? 'b' : 'a')
const cmpB = compare => { if (!compare) return null; const { a, ...b } = compare; void a; return b }
const cmpTyping = t => Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))

function cmpPanes(mode, box) {
  if (mode === 'slider') { const p = { x: 0, w: box.w, h: box.h }; return { a: p, b: p } }
  const w = Math.max(1, Math.floor((box.w - CMP_GAP) / 2))
  return { a: { x: 0, w, h: box.h }, b: { x: box.w - w, w, h: box.h } }
}

export function useImageCompare(ctx) {
  const [mode, setModeState] = useState(() => (storageGet(CMP_MODE_KEY, 'side') === 'slider' ? 'slider' : 'side'))
  const setMode = next => { if (next !== 'side' && next !== 'slider') return; setModeState(next); storageSet(CMP_MODE_KEY, next) }
  const [linked, setLinked] = useState(true)
  const [views, setViews] = useState({ a: CMP_FIT, b: CMP_FIT })
  const [wipe, setWipeState] = useState(0.5)
  const [active, setActive] = useState('a')
  const [box, setBox] = useState({ w: 0, h: 0 })
  const swapRef = useRef(false)
  const pendingZoomRef = useRef(null)
  const [, bump] = useState(0)

  const compare = ctx.compare && !ctx.compare.survey ? ctx.compare : null
  const open = Boolean(compare && (compare.a || ctx.stagePicture))
  const pair = open ? { a: compare.a || cmpStageItem(ctx), b: cmpB(compare) } : null
  const pairKey = pair ? `${pair.a.key}|${pair.b.key}` : ''
  useEffect(() => {
    if (swapRef.current) { swapRef.current = false; return }
    setViews({ a: CMP_FIT, b: CMP_FIT }); setActive('a')
  }, [pairKey])

  const linkedShown = mode === 'slider' || linked
  const panes = cmpPanes(mode, box)
  const nat = pair ? { a: cmpNat(pair.a), b: cmpNat(pair.b) } : { a: { w: 1, h: 1 }, b: { w: 1, h: 1 } }
  const ready = Boolean(pair && box.w > 0 && box.h > 0)
  const liveRef = useRef(null)
  liveRef.current = { panes, nat, linkedShown, ready }

  // The other side follows (Lightroom Link Focus, Photoshop Match Zoom and Location): Fit with Fit,
  // otherwise the same size relative to Fit at the same point of the picture, so two takes of
  // different pixel sizes still lie on top of each other under the wipe.
  const match = (view, from, to, L) => {
    if (near1(view.z)) return CMP_FIT
    const [lo, hi] = cmpZBounds(L.panes[to], L.nat[to])
    return cmpClamp({ z: Math.max(lo, Math.min(hi, view.z)), cx: view.cx, cy: view.cy }, L.panes[to], L.nat[to])
  }
  const applyTo = (side, fn) => setViews(current => {
    const L = liveRef.current
    if (!L.ready) return current
    const next = fn(current[side], L.panes[side], L.nat[side])
    const out = { ...current, [side]: next }
    if (L.linkedShown) out[cmpOther(side)] = match(next, side, cmpOther(side), L)
    return out
  })
  const activeShown = mode === 'slider' ? 'a' : active
  const zoomBy = (side, factor, cursor) => applyTo(side, (v, p, n) => cmpZoomAt(v, v.z * factor, cursor, p, n))
  const pan = (side, dx, dy) => applyTo(side, (v, p, n) => cmpPan(v, dx, dy, p, n))
  const zoomFit = (side = activeShown) => applyTo(side, () => CMP_FIT)
  // 100 %: actual pixels of the active picture (the other follows when linked).
  const zoomTo = (pct, cursor, side = activeShown) => applyTo(side, (v, p, n) => cmpZoomAt(v, pct / 100 / cmpFit(p, n), cursor, p, n))
  const clickZoom = (side, cursor) => {
    setActive(side)
    const L = liveRef.current
    if (!L.ready) return
    const fit = cmpFit(L.panes[side], L.nat[side])
    if (near1(views[side].z)) applyTo(side, (v, p, n) => cmpZoomAt(v, 1 / fit > 1.05 ? 1 / fit : 2, cursor, p, n))
    else applyTo(side, () => CMP_FIT)
  }
  const setWipe = v => setWipeState(Math.max(0, Math.min(1, Number(v) || 0)))
  const close = () => ctx.setCompare(null)
  const swap = () => {
    if (!pair) return
    swapRef.current = true
    ctx.setCompare({ ...pair.a, a: pair.b })
    setViews(v => ({ a: v.b, b: v.a }))
    setActive(s => cmpOther(s))
  }
  const setLink = next => {
    setLinked(next)
    if (next) setViews(v => { const L = liveRef.current; return L.ready ? { ...v, [cmpOther(active)]: match(v[active], active, cmpOther(active), { ...L, linkedShown: true }) } : v })
  }
  // Agent zoom arrives before the panes are measured on a fresh open.
  useEffect(() => {
    const z = pendingZoomRef.current
    if (z == null || !ready) return
    pendingZoomRef.current = null
    if (z === 'fit') zoomFit('a'); else zoomTo(z, null, 'a')
  })

  const hit = (clientX, clientY, node) => {
    if (!ready) return null
    const r = node.getBoundingClientRect()
    const lx = clientX - r.left - node.clientLeft, ly = clientY - r.top - node.clientTop
    const side = mode === 'slider' || lx < panes.b.x ? 'a' : 'b'
    return { side, x: lx - panes[side].x, y: ly }
  }

  const diff = pair ? compareDiff(pair.a, pair.b) : null
  const labelOf = side => {
    const item = pair[side]
    const parts = diff.recorded ? diff[side] : []
    return { parts, text: [side.toUpperCase(), ...parts].join(' · '), title: `${side.toUpperCase()} · ${item.named && item.label ? item.label + ' · ' : ''}${fimSpecLine(item.spec)}` }
  }
  const labels = pair ? { a: labelOf('a'), b: labelOf('b') } : null
  const pctOf = side => (ready ? Math.round(cmpFit(panes[side], nat[side]) * views[side].z * 100) : 100)
  const zoomed = Boolean(pair) && (!near1(views.a.z) || !near1(views.b.z))

  // Keys while Compare is open (the canvas zoom keys, aimed at the active picture); Esc closes.
  const key = event => {
    if (!open || cmpTyping(event.target)) return false
    const mod = event.ctrlKey || event.metaKey, k = event.key
    const run = fn => { event.preventDefault(); event.stopPropagation(); fn(); return true }
    if (k === 'Escape' && !mod) return run(close)
    // The canvas zoom keys (navZoomKey), aimed at the active picture.
    const zoomKey = navZoomKey(event)
    if (zoomKey === 'fit') return run(() => zoomFit())
    if (zoomKey === '100') return run(() => zoomTo(100))
    if (zoomKey === 'in') return run(() => zoomBy(activeShown, CMP_STEP))
    if (zoomKey === 'out') return run(() => zoomBy(activeShown, 1 / CMP_STEP))
    return false
  }

  const cmp = { pair, mode, setMode, linked, linkedShown, views, wipe, setWipe, active, activeShown, setActive, box, setBox, panes, labels, diff, hit, zoomBy, pan, zoomFit, zoomTo, clickZoom, swap, close, zoomed, pctOf }
  const view = pair ? jsx(CompareView, { cmp }, 'cmp') : null
  // The bar under the picture while comparing: mode, link, swap, zoom of the active picture.
  const bar = pair ? [
    jsx(FwSeg, { label: 'Compare mode', className: 'fcmp-mode', testid: 'fcmp-mode', value: mode, onChange: setMode, options: [
      { id: 'side', label: 'Side by side', attrs: { 'data-mode': 'side' }, title: 'Side by side' },
      { id: 'slider', label: 'Slider', attrs: { 'data-mode': 'slider' }, title: 'Wipe slider' }
    ] }, 'mode'),
    jsx(FwButton, { variant: 'ghost', icon: linkedShown ? 'link' : 'unlink', 'data-testid': 'fcmp-link', 'aria-pressed': linkedShown, disabled: mode === 'slider', title: linkedShown ? 'Linked zoom and position' : 'Unlinked zoom and position', 'aria-label': 'Link zoom and position', onClick: () => setLink(!linked) }, 'link'),
    jsx(FwButton, { variant: 'ghost', icon: 'swap', 'data-testid': 'fcmp-swap', title: 'Swap A and B', 'aria-label': 'Swap A and B', onClick: swap }, 'swap'),
    jsx('span', { className: 'fcmp-zoom fw-num-t', 'data-testid': 'fcmp-zoom', title: 'Zoom of the active picture', children: `${pctOf(activeShown)}%` }, 'zoom')
  ] : null

  // ---- agent: compare {a?, b?, mode?, swap?, linked?, wipe?, zoom?, close?} ----
  const stateRef = useRef(null)
  stateRef.current = { pair, mode, linked: linkedShown, wipe }
  const put = (key, patch) => ctx.setCompare(cur => (!cur || cur.survey ? cur : cur.a && cur.a.key === key && !cmpReady(cur.a) ? { ...cur, a: { ...cur.a, ...patch } } : cur.key === key && !cmpReady(cur) ? { ...cur, ...patch } : cur))
  const openPair = (a, b) => { ctx.setView('result'); ctx.setCompare({ ...b, a }); cmpLoad(ctx, a, put); cmpLoad(ctx, b, put) }
  const bridge = {
    snapshot: () => (pair ? {
      a: pair.a.key, b: pair.b.key, mode, linked: linkedShown, zoom: pctOf('a'), wipe: Math.round(wipe * 1000) / 1000,
      differs: diff.recorded ? diff.fields : null, a_label: labels.a.text, b_label: labels.b.text,
      loading: !cmpReady(pair.a) || !cmpReady(pair.b)
    } : null),
    apply: async p => {
      if (p.close) { const was = open; if (was) close(); return { ok: true, applied: { open: false }, note: was ? 'closed Compare' : null } }
      // The pair this action must leave on screen (a new pair, or the open one swapped).
      const want = p.a ? (p.swap ? [p.b, p.a] : [p.a, p.b]) : pair ? (p.swap ? [pair.b.key, pair.a.key] : [pair.a.key, pair.b.key]) : null
      if (p.a) {
        if (p.a === p.b) return { ok: false, reason: 'A and B are the same picture.' }
        const a = cmpItemOf(ctx, p.a), b = cmpItemOf(ctx, p.b)
        if (!a || !b) return { ok: false, reason: `No picture ${!a ? p.a : p.b} here (the canvas, the take, History, Kept or Recent).` }
        // A swap with a new pair opens it the other way round.
        if (p.swap) openPair(b, a); else openPair(a, b)
      } else if (!open) return { ok: false, reason: 'Compare is not open: give a and b.' }
      if (p.mode) setMode(p.mode)
      if (p.swap && !p.a) swap()
      if (typeof p.linked === 'boolean') setLink(p.linked)
      if (typeof p.wipe === 'number') setWipe(p.wipe)
      if (p.zoom != null) { pendingZoomRef.current = p.zoom; bump(n => n + 1) }
      // Answer when both pictures are on screen (or known missing) and the zoom is applied.
      for (let waited = 0; waited < 8000; waited += 50) {
        const s = stateRef.current.pair
        if (s && s.a.key === want[0] && s.b.key === want[1] && cmpReady(s.a) && cmpReady(s.b) && pendingZoomRef.current == null && waited > 0) break
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      const s = stateRef.current
      return { ok: true, applied: { a: s.pair ? s.pair.a.key : null, b: s.pair ? s.pair.b.key : null, mode: s.mode, linked: s.linked, wipe: s.wipe }, note: p.a ? `comparing ${s.pair ? (s.pair.a.label || 'A') + ' and ' + (s.pair.b.label || 'B') : 'A and B'}` : null }
    }
  }

  return { open, cmp, view, bar, key, bridge, openPair }
}

export { CMP_MODE_KEY, cmpPanes };
