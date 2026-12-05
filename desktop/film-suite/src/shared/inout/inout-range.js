// One IN/OUT sign for every page (owner design E17, approved): Audacity-style.
// The range is a tint through every lane of its host (ruler, lanes, waveform, stems), the outside is
// dimmed, IN and OUT are thin accent lines. No text and no IN/OUT colours on the canvas: the times live in
// the host's transport fields and, while an edge is dragged, in one tooltip ("OUT 0:31.500 · 1.500 s").
// Each edge has a 12 px grab area centred on its line with the |◀ / ▶| cursor (24 px SVG, 48 px for 150 %,
// double arrow as fallback). A click elsewhere is the host's (playhead only); IN-OUT is a stored mark.
// States: 'none' (no range: nothing drawn), 'in-only' (IN set, highlighted to the end, OUT reads "–"),
// 'range'. Used by Music (src/music/pro), the Timeline source monitor and the Shoot trim.
import { useRef, useState } from "../util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { inoutCursor, inoutCursorSet } from "./inout-cursors.js";

const INOUT_GRAB_PX = 12
const EPS = 1e-6

/** m:ss.mmm (the transport's clock). */
function inoutClock(seconds) {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000))
  const m = Math.floor(total / 60000)
  return `${m}:${((total - m * 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

/** "OUT 0:31.500 · 1.500 s": the edge, its time and the length of the range. */
function inoutTooltip(handle, time, length) {
  return `${handle === 'out' ? 'OUT' : 'IN'} ${inoutClock(time)} · ${Math.max(0, Number(length) || 0).toFixed(3)} s`
}

/**
 * The state of a range on a file of `duration` seconds. `end` null / undefined means "to the end".
 * A range that covers the whole file is no range at all (nothing to show, nothing dimmed).
 */
function inoutState(start, end, duration, persistent = false) {
  const d = Number(duration)
  if (!(d > 0)) return 'none'
  const s = Number.isFinite(Number(start)) && start !== null ? Math.max(0, Math.min(d, Number(start))) : null
  const e = end === null || end === undefined || !Number.isFinite(Number(end)) ? null : Math.max(0, Math.min(d, Number(end)))
  if (s === null) return 'none'
  const openEnd = e === null || e >= d - EPS
  // A persistent range (the Shoot trim: IN and OUT always exist) is drawn even when it spans the whole file.
  if (persistent && e !== null && e > s + EPS) return 'range'
  if (openEnd && s <= EPS) return 'none'
  if (openEnd) return 'in-only'
  return e > s + EPS ? 'range' : 'none'
}

/** Percent geometry of the sign in a view [viewStart, viewEnd]. */
function inoutGeometry({ start, end, duration, viewStart = 0, viewEnd = duration, persistent = false }) {
  const state = inoutState(start, end, duration, persistent)
  const span = Math.max(EPS, Number(viewEnd) - Number(viewStart))
  const pct = t => ((t - viewStart) / span) * 100
  const clamp = v => Math.max(0, Math.min(100, v))
  if (state === 'none') return { state, inPct: null, outPct: null, inVisible: false, outVisible: false, band: null, dimL: null, dimR: null }
  const a = Math.max(0, Number(start))
  const b = state === 'in-only' ? Number(duration) : Math.min(Number(duration), Number(end))
  const inPct = pct(a), outPct = pct(b)
  const l = clamp(inPct), r = clamp(outPct)
  return {
    state, inPct, outPct, start: a, end: state === 'in-only' ? null : b, length: b - a,
    inVisible: inPct >= -EPS && inPct <= 100 + EPS,
    outVisible: state === 'range' && outPct >= -EPS && outPct <= 100 + EPS,
    band: { left: l, width: Math.max(0, r - l) },
    dimL: { left: 0, width: l },
    dimR: { left: r, width: Math.max(0, 100 - r) }
  }
}

/**
 * The sign, absolutely positioned over its host (the host is position:relative and owns the view).
 * onEdge(handle, time, { phase: 'move' | 'end', event }) is called while an edge is dragged and returns the
 * applied { start, end } (end null = to the end); `snap(time, event, handle)` lets the host snap;
 * `nudge(handle, event)` handles keys on a focused edge. `ids` names the parts for tests and hosts that
 * already had names for them (band, dimL, dimR, in, out, tip); `labels` the edges' accessible names; `aria` maps an edge's
 * time to the host's own slider units ({ max, now(handle, t), text(handle, t) }, e.g. frames).
 */
function InoutRange({ start, end, duration, viewStart = 0, viewEnd = duration, onEdge = null, snap = null, nudge = null, disabled = false, testid = 'io', ids = {}, labels = {}, className = '', z = 3, shortcuts = { in: 'I', out: 'O' }, aria = null, persistent = false }) {
  const rootRef = useRef(null)
  const drag = useRef(null)
  const [tip, setTip] = useState(null)
  const g = inoutGeometry({ start, end, duration, viewStart, viewEnd, persistent })
  const span = Math.max(EPS, viewEnd - viewStart)
  const id = { band: `${testid}-band`, dimL: `${testid}-dim-l`, dimR: `${testid}-dim-r`, in: `${testid}-in`, out: `${testid}-out`, tip: `${testid}-tip`, ...ids }
  const label = { in: 'IN', out: 'OUT', ...labels }
  const timeAt = clientX => {
    const box = rootRef.current ? rootRef.current.getBoundingClientRect() : null
    if (!box || !box.width) return null
    return Math.max(0, Math.min(duration, viewStart + ((clientX - box.left) / box.width) * span))
  }
  const begin = (handle, event) => {
    if (disabled || !onEdge) return
    event.preventDefault(); event.stopPropagation()
    // Lane w24-rest (Audio IN edge, maintainer review: a press ~1 px beside IN moved it 0:03.853 -> 0:03.891): the edge keeps
    // the grab offset (it moves by how far the pointer moved, never jumps to the pointer) and a press without a move changes
    // nothing. Reference: Logic / Resolve handles - grabbing does not move them.
    const at = timeAt(event.clientX)
    const edgeAt = handle === 'in' ? Number(start) : end === null || end === undefined ? duration : Number(end)
    drag.current = { handle, x: event.clientX, grab: at === null ? 0 : at - edgeAt, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const move = (event, phase) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.abs(event.clientX - d.x) < 1) { if (phase === 'end') { drag.current = null; setTip(null) } return }
    d.moved = true
    let time = timeAt(event.clientX)
    if (time === null) return
    time = Math.max(0, Math.min(duration, time - d.grab))
    if (snap) time = snap(time, event, d.handle)
    const applied = onEdge(d.handle, time, { phase, event }) || null
    const s = applied && Number.isFinite(applied.start) ? applied.start : d.handle === 'in' ? time : Number(start)
    const e = applied && applied.end !== undefined ? applied.end : d.handle === 'out' ? time : end
    const at = d.handle === 'in' ? s : e === null || e === undefined ? duration : e
    const length = (e === null || e === undefined ? duration : e) - s
    if (phase === 'end') { drag.current = null; setTip(null); return }
    setTip({ handle: d.handle, text: inoutTooltip(d.handle, at, length), pct: ((at - viewStart) / span) * 100 })
  }
  if (g.state === 'none') return jsx('div', { ref: rootRef, className: `io ${className}`, 'data-testid': testid, 'data-state': 'none', 'aria-hidden': 'true', style: { zIndex: z } })
  const edge = handle => {
    if (!(handle === 'in' ? g.inVisible : g.outVisible)) return null
    const pct = handle === 'in' ? g.inPct : g.outPct
    const time = handle === 'in' ? g.start : g.end
    return jsx('span', {
      className: `io-grab is-${handle}`, role: 'slider', tabIndex: disabled ? -1 : 0, 'data-testid': id[handle],
      'aria-label': label[handle], 'aria-valuemin': 0, 'aria-valuemax': aria ? aria.max : duration, 'aria-valuenow': aria ? aria.now(handle, time) : time,
      'aria-valuetext': aria ? aria.text(handle, time) : inoutClock(time),
      'aria-disabled': disabled ? 'true' : undefined, 'aria-keyshortcuts': shortcuts[handle] || undefined,
      title: `${handle === 'in' ? 'IN' : 'OUT'}${shortcuts[handle] ? ` (${shortcuts[handle]})` : ''}`,
      style: { left: `${pct}%`, cursor: inoutCursor(handle), '--io-cursor': inoutCursorSet(handle) },
      onPointerDown: event => begin(handle, event),
      onPointerMove: event => move(event, 'move'),
      onPointerUp: event => { move(event, 'end'); event.currentTarget.releasePointerCapture?.(event.pointerId) },
      onPointerCancel: () => { drag.current = null; setTip(null) },
      onKeyDown: event => { if (nudge && !disabled) nudge(handle, event) }
    }, `g${handle}`)
  }
  return jsxs('div', { ref: rootRef, className: `io ${className}`, 'data-testid': testid, 'data-state': g.state, 'data-start': g.start.toFixed(3), 'data-end': g.end === null ? '' : g.end.toFixed(3), style: { zIndex: z }, children: [
    jsx('i', { className: 'io-band', 'data-testid': id.band, style: { left: `${g.band.left}%`, width: `${g.band.width}%` } }, 'band'),
    jsx('i', { className: 'io-dim', 'data-testid': id.dimL, style: { left: 0, width: `${g.dimL.width}%` } }, 'dl'),
    jsx('i', { className: 'io-dim', 'data-testid': id.dimR, style: { left: `${g.dimR.left}%`, width: `${g.dimR.width}%` } }, 'dr'),
    edge('in'), edge('out'),
    tip ? jsx('span', { className: 'io-tip', role: 'status', 'data-testid': id.tip, 'data-edge': tip.handle, style: { left: `${Math.max(0, Math.min(100, tip.pct))}%` }, children: tip.text }, 'tip') : null
  ] })
}

// Tint and edge in the theme accent (dark blue, light green), outside at half the chrome colour.
const INOUT_CSS = `
.io{position:absolute;inset:0;pointer-events:none}
.io-band{position:absolute;top:0;bottom:0;background:color-mix(in srgb,var(--ui-accent) 10%,transparent)}
.io-dim{position:absolute;top:0;bottom:0;background:color-mix(in srgb,var(--ui-bg-chrome) 50%,transparent)}
.io-grab{position:absolute;top:0;bottom:0;width:${INOUT_GRAB_PX}px;margin-left:-${INOUT_GRAB_PX / 2}px;pointer-events:auto;touch-action:none;outline:none}
/* The edge line sits inside the range (IN to the right of its time, OUT to the left), so IN at 0 s clears the host's border. */
.io-grab::before{content:'';position:absolute;top:0;bottom:0;width:2px;background:var(--ui-accent)}
.io-grab.is-in::before{left:${INOUT_GRAB_PX / 2}px}
.io-grab.is-out::before{left:${INOUT_GRAB_PX / 2 - 2}px}
@supports (cursor:image-set(url("data:,") 1x) 0 0, auto){.io-grab{cursor:var(--io-cursor)!important}}
.io-grab:focus-visible{box-shadow:inset 0 0 0 2px var(--ui-accent)}
.io-grab[aria-disabled=true]{pointer-events:none}
.io-tip{position:absolute;top:2px;transform:translateX(-50%);padding:2px 6px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1);background:var(--fw-row-sel);color:var(--ui-text-primary);font-size:var(--fw-fs,.8125rem);line-height:1.4;white-space:nowrap;font-variant-numeric:tabular-nums;pointer-events:none;z-index:2}
`

export { INOUT_CSS, INOUT_GRAB_PX, InoutRange, inoutClock, inoutGeometry, inoutState, inoutTooltip }
