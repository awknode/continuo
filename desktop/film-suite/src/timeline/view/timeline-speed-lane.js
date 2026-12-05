// The speed lane (lane w6-tempo, board E5-A inspector, Clip tab): a picture clip's speed curve under
// the clip's facts. x = the clip's own record frames, y = speed in %; keys are points, a hold is a flat
// segment on the 0 % line. Gestures, each ONE agent verb on release (P12, the same apply route):
//   drag a key                 move it in time and speed (move_speed_key; the first key only in speed)
//   Alt+click the lane         add a key there at the curve's speed (add_speed_key)
//   Delete / Backspace         remove the selected key (remove_speed_key)
//   snapping on (N)            a dragged key lands on the nearest beat of the cut's song within 10 px
//                              (snap_speed_key in the same apply: the backend picks the beat)
//   Hold                       stop the picture at the playhead for 1 s (add_hold)
//   Linear / Smooth / Step     the shape of the segment after the selected key (move_speed_key ease)
//   Reset                      one speed of 100 % (set_speed_curve [{0, 100}]: the retime goes); w17-pcut: the Speed
//                              section's reset icon (Tafel 4 D4.cutClip), the lane's readout is the section's head value
// The curve is drawn from timeline-speed.js, the twin of the backend mapping (speed_curve.py).
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { FwButton, FwSeg } from "../../shared/ui/primitives/slider.js";
import { PropRow } from "../../shared/ui/components/inspector.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { keysOf, qOf, sourceMap, speedAt } from "../ops/timeline-speed.js";

const H = 72, PAD = 6, R = 5, HIT = 9, SNAP_PX = 10
const EASES = [['linear', 'Linear', 'Straight change to the next key'], ['smooth', 'Smooth', 'Eased in and out to the next key'], ['step', 'Step', 'Keep this speed until the next key']]

/** The raw document item of a clip id on the active cut. */
function rawClip(state, id) {
  const tl = state ? state.timelines.find(t => t.id === state.active) || state.timelines[0] : null
  return tl ? { item: tl.tracks.flatMap(t => t.items || []).find(i => i.id === id) || null, rate: tl.rate } : { item: null, rate: null }
}

/** The clip's keys as the lane shows them: its curve, or its one speed as a single key. */
function laneKeys(item) {
  const keys = keysOf(item)
  if (keys) return keys
  const s = item.retime ? item.retime.speed : { num: 1, den: 1 }
  return [{ frame: 0, percent: Math.round((s.num * 100) / s.den), ease: 'linear' }]
}

const topOf = keys => Math.max(200, ...keys.map(k => k.percent)) * 1.1
const pctText = p => `${Math.round(p * 10) / 10} %`

/** Beat frames of the song inside the clip (record frames), by the backend's nearest-frame rule. */
function beatFrames(model, music, clipStart, duration) {
  const lane = model.music, map = music && music.map
  if (!lane || lane.empty || !map || !Array.isArray(map.beats)) return []
  const base = lane.start - lane.sourceIn, out = []
  for (const b of map.beats) {
    const t = Number(b && b.time_seconds)
    if (!Number.isFinite(t)) continue
    const f = base + Math.floor(t * model.fps + 0.5)
    if (f > clipStart && f < clipStart + duration && f >= lane.start && f <= lane.end) out.push(f)
  }
  return out
}

function SpeedLane({ model, state, clip, edit, run, music = null, snapOn = true, playhead = 0, onReadout = null }) {
  const { item, rate } = rawClip(state, clip.id)
  const boxRef = useRef(null)
  const [width, setWidth] = useState(240)
  const [sel, setSel] = useState(null) // selected key frame
  const [drag, setDrag] = useState(null) // { from, frame, percent }
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => setWidth(Math.max(120, Math.round(el.getBoundingClientRect().width))))
    ro.observe(el); setWidth(Math.max(120, Math.round(el.getBoundingClientRect().width)))
    return () => ro.disconnect()
  }, [])
  if (!item || clip.still || (item.retime && item.retime.speed.num === 0 && !keysOf(item))) return null
  const keys = laneKeys(item)
  const shown = drag ? keys.map(k => (k.frame === drag.from ? { ...k, frame: drag.frame, percent: drag.percent } : k)).sort((a, b) => a.frame - b.frame) : keys
  const duration = clip.duration
  const top = topOf(shown)
  const x = f => PAD + (f / Math.max(1, duration - 1)) * (width - 2 * PAD)
  const y = p => PAD + (1 - p / top) * (H - 2 * PAD)
  const frameAt = px => Math.max(0, Math.min(duration - 1, Math.round(((px - PAD) / (width - 2 * PAD)) * Math.max(1, duration - 1))))
  const pctAt = py => Math.max(0, Math.min(10000, Math.round((1 - (py - PAD) / (H - 2 * PAD)) * top)))
  // The curve as a polyline, one point per record frame (exact speeds from the twin).
  const pts = []
  for (let f = 0; f < duration; f += Math.max(1, Math.floor(duration / 240))) pts.push(`${x(f).toFixed(1)},${y(speedAt(shown, f)).toFixed(1)}`)
  pts.push(`${x(duration - 1).toFixed(1)},${y(speedAt(shown, duration - 1)).toFixed(1)}`)
  const holds = shown.map((k, i) => (k.percent === 0 ? [k.frame, i + 1 < shown.length ? shown[i + 1].frame : duration] : null)).filter(Boolean)
  const beats = beatFrames(model, music, clip.start, duration)
  const selKey = sel === null ? null : keys.find(k => k.frame === sel) || null
  const label = clip.label || 'clip'
  const local = e => { const r = boxRef.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const keyAt = (px, py) => {
    let best = null
    for (const k of keys) { const d = Math.hypot(x(k.frame) - px, y(k.percent) - py); if (d <= HIT && (!best || d < best.d)) best = { k, d } }
    return best ? best.k : null
  }
  const snapFrame = f => {
    if (!snapOn || !beats.length) return null
    const near = beats.map(b => b - clip.start).reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a))
    return Math.abs(x(near) - x(f)) <= SNAP_PX ? near : null
  }
  const onPointerDown = e => {
    if (!edit.enabled || e.button !== 0) return
    if (e.currentTarget.focus) e.currentTarget.focus({ preventScroll: true })
    const [px, py] = local(e)
    const hit = keyAt(px, py)
    if (e.altKey) {
      e.preventDefault()
      if (hit) return
      const f = frameAt(px)
      if (f < 1 || keys.some(k => k.frame === f)) return
      setSel(f)
      run([{ op: 'add_speed_key', clip: clip.id, frame: f }], `Speed key ${label} at ${f} f`)
      return
    }
    if (!hit) { setSel(null); return }
    e.preventDefault()
    setSel(hit.frame)
    const target = e.currentTarget
    if (target.setPointerCapture) target.setPointerCapture(e.pointerId)
    const x0 = e.clientX, y0 = e.clientY
    let moved = false, cur = { from: hit.frame, frame: hit.frame, percent: hit.percent }
    const idx = keys.indexOf(hit)
    const lo = idx ? keys[idx - 1].frame + 1 : 0, hi = idx + 1 < keys.length ? keys[idx + 1].frame - 1 : duration - 1
    const move = ev => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      const [mx, my] = local(ev)
      let f = idx === 0 ? 0 : Math.max(lo, Math.min(hi, frameAt(mx)))
      const snapped = idx === 0 ? null : snapFrame(f)
      if (snapped !== null && snapped >= lo && snapped <= hi) f = snapped
      cur = { from: hit.frame, frame: f, percent: ev.shiftKey ? hit.percent : pctAt(my), snapped: snapped !== null && snapped === f }
      setDrag(cur)
      if (edit.onDrag) edit.onDrag(`Speed key → ${f} f · ${pctText(cur.percent)}${cur.snapped ? ' · on beat' : ''}`)
    }
    const done = () => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel)
      setDrag(null); if (edit.onDrag) edit.onDrag('')
    }
    const up = () => {
      done()
      if (!moved || (cur.frame === hit.frame && cur.percent === hit.percent)) return
      const op = { op: 'move_speed_key', clip: clip.id, frame: hit.frame }
      if (cur.frame !== hit.frame) op.to_frame = cur.frame
      if (cur.percent !== hit.percent) op.percent = cur.percent
      const ops = [op]
      if (cur.snapped && music && music.map) ops.push({ op: 'snap_speed_key', clip: clip.id, frame: cur.frame, grid: 'beat', map: music.map })
      setSel(cur.frame)
      run(ops, `Speed key ${label} ${cur.frame} f · ${cur.percent} %${cur.snapped ? ' on beat' : ''}`)
    }
    const cancel = () => done()
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
  }
  const onKeyDown = e => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selKey && keys.indexOf(selKey) > 0) {
      e.preventDefault(); e.stopPropagation()
      run([{ op: 'remove_speed_key', clip: clip.id, frame: selKey.frame }], `Remove speed key ${label} ${selKey.frame} f`)
      setSel(null)
    } else if (e.key === 'Escape' && sel !== null) { e.stopPropagation(); setSel(null) }
  }
  const inside = playhead - clip.start
  const second = Math.max(1, Math.round(model.rate.num / model.rate.den))
  const isCurve = Boolean(keysOf(item))
  const q = rate ? qOf(item.source_rate, rate) : null
  const srcOf = f => (q ? sourceMap(item, rate, f, 1)[0] : null)
  const readout = drag ? `${drag.frame} f · ${pctText(drag.percent)}` : selKey ? `Key ${selKey.frame} f · ${pctText(selKey.percent)} · source ${srcOf(selKey.frame)}` : isCurve ? `${keys.length} keys · ${holds.length ? `${holds.length} hold${holds.length > 1 ? 's' : ''} · ` : ''}${duration} f` : `${pctText(keys[0].percent)} · ${duration} f`
  // w17-pcut (CUT-122, Tafel 4 D4.cutClip): no Keys row; the readout stands once, as the Speed section's head value.
  useEffect(() => { if (onReadout) onReadout(readout) }, [readout])
  const holdOk = inside >= 0 && inside < duration
  return jsxs('div', { className: 'tls', 'data-testid': 'tl-speed', 'data-clip': clip.id, children: [
    jsx('div', { ref: boxRef, className: 'tls-box', children: jsxs('svg', {
      className: 'tls-svg', width, height: H, role: 'application', tabIndex: 0, 'data-testid': 'tl-speed-lane', 'data-top': String(top), 'data-pad': String(PAD), 'data-frames': String(duration),
      'aria-label': `Speed of ${label} · Add key (Alt+click) · Remove key (Delete)`,
      onPointerDown, onKeyDown,
      children: [
        jsx('line', { className: 'tls-ref', x1: PAD, x2: width - PAD, y1: y(100), y2: y(100), 'data-testid': 'tl-speed-100' }, 'r'),
        jsx('line', { className: 'tls-zero', x1: PAD, x2: width - PAD, y1: y(0), y2: y(0) }, 'z'),
        ...beats.map(b => jsx('line', { className: 'tls-beat', 'data-beat': String(b), x1: x(b - clip.start), x2: x(b - clip.start), y1: PAD, y2: H - PAD }, 'b' + b)),
        ...holds.map(([a, b]) => jsx('line', { className: 'tls-hold', 'data-testid': 'tl-speed-hold', 'data-start': String(a), 'data-end': String(b), x1: x(a), x2: x(Math.min(b, duration - 1)), y1: y(0), y2: y(0) }, 'h' + a)),
        jsx('polyline', { className: 'tls-curve', points: pts.join(' '), 'data-testid': 'tl-speed-curve' }, 'c'),
        inside >= 0 && inside < duration ? jsx('line', { className: 'tls-play', x1: x(inside), x2: x(inside), y1: PAD, y2: H - PAD }, 'p') : null,
        ...shown.map(k => jsx('circle', { className: 'tls-key', 'data-testid': 'tl-speed-key', 'data-frame': String(k.frame), 'data-percent': String(k.percent), 'aria-selected': (drag ? k.frame === drag.frame : k.frame === sel) ? 'true' : 'false', cx: x(k.frame), cy: y(k.percent), r: R }, 'k' + k.frame))
      ] }) }, 'b'),
    // Tafel 4 (D4.cutClip): Hold as a property row, its button the row's control; the key's shape as ONE segmented group.
    jsx(PropRow, { label: 'Hold', children: jsx(FwButton, { variant: 'secondary', className: 'tls-hold-btn', 'data-testid': 'tl-speed-hold-add', disabled: !holdOk, title: holdOk ? `Hold the frame at the playhead for 1 s (${second} f)` : 'Hold · Playhead outside the clip', onClick: () => run([{ op: 'add_hold', clip: clip.id, frame: inside, duration_frames: second }], `Hold ${label} at ${inside} f`), children: `At playhead · ${second === 24 ? '1 s' : `${second} f`}` }) }, 'h'),
    jsx(PropRow, { label: 'Shape', title: 'Interpolation after the selected key: Linear, Smooth or Step', children: jsx(FwSeg, { label: 'Shape after the selected key', testid: 'tl-speed-ease', className: 'tls-ease', fill: true, value: selKey && isCurve ? selKey.ease : null,
      options: EASES.map(([id, word, title]) => ({ id, label: word, title: selKey && isCurve ? title : `${word} · No key selected`, disabled: !selKey || !isCurve, attrs: { className: 'fw-seg-b', 'data-ease': id } })),
      onChange: id => { if (selKey && selKey.ease !== id) run([{ op: 'move_speed_key', clip: clip.id, frame: selKey.frame, ease: id }], `${EASES.find(e => e[0] === id)[1]} after ${label} ${selKey.frame} f`) } }) }, 'e'),
    isCurve && clip.hasAudio ? jsx('div', { className: 'tls-note', 'data-testid': 'tl-speed-sound', title: 'Clip sound follows one speed of 50–200 % forward only', children: 'Clip sound off (ramp)' }, 'n') : null
  ] })
}

const SPEED_CSS = `
.tls{display:flex;flex-direction:column;gap:4px;margin-top:4px}
.tls-head{display:flex;align-items:center;gap:8px;min-height:var(--fw-ctl-h-sm,1.5rem)}
.tls-box{width:100%;min-width:0}
.tls-svg{display:block;width:100%;height:${H}px;background:var(--fw-s0);border:1px solid var(--fw-line);border-radius:0;cursor:default;touch-action:none}
.tls-svg:focus-visible{outline:2px solid var(--fw-accent-ring,var(--fw-accent));outline-offset:-1px}
.tls-ref{stroke:var(--fw-line-2);stroke-dasharray:3 3}
.tls-zero{stroke:var(--fw-line)}
.tls-beat{stroke:var(--fw-t3);stroke-opacity:.45}
.tls-hold{stroke:var(--fw-warn,var(--fw-accent));stroke-width:3}
.tls-curve{fill:none;stroke:var(--fw-accent);stroke-width:2}
.tls-play{stroke:var(--fw-t2)}
.tls-key{fill:var(--fw-s2);stroke:var(--fw-accent);stroke-width:2;cursor:grab}
.tls-key[aria-selected=true]{fill:var(--ui-text-primary)}
.tls .tls-hold-btn{flex:1 1 auto;min-width:0}
.tls-note{color:var(--fw-t2)}
`

export { SPEED_CSS, SpeedLane, beatFrames, laneKeys }
