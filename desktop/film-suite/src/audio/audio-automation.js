// Audio page, Edit, Effects: automation lanes, the store and one lane's curve editor. A lane moves one knob of one
// stage of the chosen chain over the song (like a DAW's automation clip): points of [seconds, position 0..1, shape], the
// shape saying how the knob travels INTO the point (linear, smooth = raised cosine, hold), exactly as the pack plays
// them. Lanes are kept per project, song and chain (the host's storage); every finished gesture is one step of the
// page's Undo (header and Ctrl+Z). The lanes are drawn under the waveform and over it (audio-automation-lanes.js).
import { atom, useValue } from "@hermes/plugin-sdk";
import { storageGet, storageSet } from "../shared/api/storage.js";
import { useRef, useState } from "../shared/util/react.js";
import { knobText } from "./audio-chain-knobs.js";
import { pushAudioUndo } from "./audio-undo.js";
import { jsx, jsxs } from "react/jsx-runtime";

const LANES_KEY = 'filmSuite.fxAutomation.v1'
const KEEP_SONGS = 40          // lane sets kept (oldest go first)
const MAX_POINTS = 5000        // per lane, as the engine takes
const DRAW_TOLERANCE = 0.008   // a drawn stroke keeps the points it needs to stay within 0.8 % of knob travel
const SHAPES = ['linear', 'smooth', 'hold']
const SHAPE_WORD = { linear: 'Straight', smooth: 'Smooth', hold: 'Hold' }
// One colour per effect (stage), in chain order; the lanes of one effect share it. The first ones stand apart from the
// waveform's own blue-grey, since the curves are drawn over it.
const LANE_COLORS = ['var(--ui-yellow,#d8b545)', 'var(--ui-purple,#a07ce8)', 'var(--ui-orange,#e08a43)', 'var(--ui-green,#5fb36f)',
  'var(--ui-red,#e0605a)', 'var(--ui-blue,#5b9cff)', 'var(--ui-cyan,#3fb8c9)']
const laneColor = stage => LANE_COLORS[Math.max(0, Number(stage) || 0) % LANE_COLORS.length]
const laneId = lane => `${lane.stage}:${lane.param}`

// ---- Lanes, kept per project + song + chain ---------------------------------------------------------------------
const $laneVersion = atom(0)
let laneStore = null
const readAll = () => { if (!laneStore) { const kept = storageGet(LANES_KEY, {}); laneStore = kept && typeof kept === 'object' ? kept : {} } return laneStore }
const laneKey = (project, track, chain) => [(project && project.project_id) || '-', track || '', chain || ''].join('|')
const lanesOf = key => { const row = readAll()[key]; return row && Array.isArray(row.lanes) ? row.lanes : [] }
function setLanes(key, lanes) {
  const all = { ...readAll() }
  if (lanes.length) all[key] = { at: Date.now(), lanes }; else delete all[key]
  const old = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)).slice(KEEP_SONGS)
  for (const k of old) delete all[k]
  laneStore = all
  storageSet(LANES_KEY, all)
  $laneVersion.set($laneVersion.get() + 1)
}
/** A change the artist made: stored, and one step of the page's Undo. */
function editLanes(key, next, label) {
  const before = lanesOf(key)
  if (JSON.stringify(before) === JSON.stringify(next)) return
  setLanes(key, next)
  pushAudioUndo({ label: `Automation · ${label}`, undo: () => setLanes(key, before), redo: () => setLanes(key, next) })
}
function useLanes(key) { useValue($laneVersion); return key ? lanesOf(key) : [] }

/** The lanes as Apply sends them: only lanes whose stage is still the same plugin at that place in the chain. */
function lanesForEngine(lanes, stageNames) {
  const usable = (lanes || []).filter(l => l.points && l.points.length && (!stageNames || stageNames[l.stage] === l.stageName))
  return usable.length ? usable.map(l => ({ stage: l.stage, param: l.param, points: l.points.map(p => (p[2] && p[2] !== 'linear' ? [p[0], p[1], p[2]] : [p[0], p[1]])) })) : null
}

// The Effects context the lanes edit (set by Effects): { key, chain, stages: [{ index, name, bypass }], seconds, beats }.
const $automation = atom(null)
// The editing state: the lane edited on the waveform (its id), the tool, the snap and whether the lanes show.
const $automationUi = atom({ armed: null, tool: 'point', snap: 'beat', shown: true })
const setAutomationUi = patch => $automationUi.set({ ...$automationUi.get(), ...patch })

// ---- Time and snapping -------------------------------------------------------------------------------------------
const clock = s => { const t = Math.max(0, Number(s) || 0); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` }
const SNAP_BEATS = [{ id: 'beat', label: 'Beat', div: 1 }, { id: 'half', label: '½', div: 2 }, { id: 'quarter', label: '¼', div: 4 }, { id: 'off', label: 'Off' }]
const SNAP_SECONDS = [{ id: '1', label: '1 s', step: 1 }, { id: '0.5', label: '½ s', step: 0.5 }, { id: '0.1', label: '0.1 s', step: 0.1 }, { id: 'off', label: 'Off' }]
const snapChoices = beats => (beats && beats.length > 1 ? SNAP_BEATS : SNAP_SECONDS)

/** The snap grid in seconds (sorted), { step } for plain seconds, or null for free movement. */
function snapGrid(beats, choice, seconds) {
  if (choice === 'off') return null
  if (beats && beats.length > 1) {
    const div = (SNAP_BEATS.find(s => s.id === choice) || SNAP_BEATS[0]).div || 1
    const grid = [0]
    for (let i = 0; i < beats.length; i++) {
      const a = beats[i], b = i + 1 < beats.length ? beats[i + 1] : a + (a - beats[i - 1])
      for (let k = 0; k < div; k++) grid.push(a + (b - a) * k / div)
    }
    grid.push(seconds)
    return grid.filter(t => t >= 0 && t <= seconds).sort((x, y) => x - y)
  }
  const step = (SNAP_SECONDS.find(s => s.id === choice) || SNAP_SECONDS[0]).step || 1
  return { step }
}
function snapTime(t, grid) {
  if (!grid) return t
  if (!Array.isArray(grid)) return Math.round(t / grid.step) * grid.step
  let lo = 0, hi = grid.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (grid[mid] <= t) lo = mid; else hi = mid }
  return Math.abs(grid[lo] - t) <= Math.abs(grid[hi] - t) ? grid[lo] : grid[hi]
}

/** A drawn stroke with only the points it needs: none of the dropped ones was more than `tolerance` off the line. */
function simplifyStroke(points, tolerance = DRAW_TOLERANCE) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length); keep[0] = 1; keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ta, xa] = points[a], [tb, xb] = points[b]
    let idx = -1, max = 0
    for (let i = a + 1; i < b; i++) {
      const f = tb > ta ? (points[i][0] - ta) / (tb - ta) : 0
      const d = Math.abs(points[i][1] - (xa + (xb - xa) * f))
      if (d > max) { max = d; idx = i }
    }
    if (idx > 0 && max > tolerance) { keep[idx] = 1; stack.push([a, idx], [idx, b]) }
  }
  return points.filter((_p, i) => keep[i])
}

// ---- One lane's curve --------------------------------------------------------------------------------------------
/** The curve as an SVG path in a 1000 x 100 box for the view viewStart..viewEnd: flat before the first and after the last point. */
function lanePath(points, viewStart, viewEnd) {
  const span = viewEnd - viewStart
  if (!points.length || !(span > 0)) return ''
  const X = t => ((t - viewStart) / span) * 1000, Y = x => (1 - x) * 100
  const d = [`M${Math.min(0, X(points[0][0]))} ${Y(points[0][1])}`, `L${X(points[0][0])} ${Y(points[0][1])}`]
  for (let i = 1; i < points.length; i++) {
    const [t0, x0] = points[i - 1], [t1, x1, shape] = points[i]
    if (t1 < viewStart || t0 > viewEnd) { d.push(`L${X(t1)} ${Y(shape === 'hold' ? x0 : x1)}`, `L${X(t1)} ${Y(x1)}`); continue }
    if (shape === 'hold') d.push(`L${X(t1)} ${Y(x0)}`, `L${X(t1)} ${Y(x1)}`)
    else if (shape === 'smooth') for (let k = 1; k <= 24; k++) { const f = k / 24, e = (1 - Math.cos(Math.PI * f)) / 2; d.push(`L${X(t0 + (t1 - t0) * f)} ${Y(x0 + (x1 - x0) * e)}`) }
    else d.push(`L${X(t1)} ${Y(x1)}`)
  }
  d.push(`L${Math.max(1000, X(points[points.length - 1][0]))} ${Y(points[points.length - 1][1])}`)
  return d.join(' ')
}

/** One lane's curve, editable when `editable`: click adds a (snapped) point, drag moves it, right-click on a point removes
 * it, right-click on the curve between two points changes that stretch's shape, the Draw tool paints a stretch; Shift: no
 * snap. Arrow keys move a focused point, Delete removes it. A gesture is committed (and one Undo step) when it ends. */
function AutomationCurve({ lane, viewStart, viewEnd, seconds, grid, tool = 'point', editable = true, color, onCommit, faint = false, testid = 'fxa-area' }) {
  const area = useRef(null)
  const drag = useRef(null)
  const [draft, setDraft] = useState(null)     // the points while a gesture runs
  const [focus, setFocus] = useState(null)     // { t, x, left, top } shown beside the pointer
  const points = draft || lane.points
  const span = Math.max(1e-6, viewEnd - viewStart)
  const at = (event, free = false) => {
    const r = area.current.getBoundingClientRect()
    const fx = (event.clientX - r.left) / Math.max(1, r.width), fy = (event.clientY - r.top) / Math.max(1, r.height)
    const raw = Math.max(0, Math.min(seconds, viewStart + fx * span))
    const t = Math.round((free || event.shiftKey ? raw : Math.max(0, Math.min(seconds, snapTime(raw, grid)))) * 1000) / 1000
    return { t, x: Math.round(Math.max(0, Math.min(1, 1 - fy)) * 10000) / 10000, left: event.clientX - r.left, top: event.clientY - r.top }
  }
  const put = (list, idx, t, x) => {
    const lo = idx > 0 ? list[idx - 1][0] : 0, hi = idx < list.length - 1 ? list[idx + 1][0] : seconds
    const next = list.slice(); next[idx] = [Math.max(lo, Math.min(hi, t)), x, ...(list[idx][2] ? [list[idx][2]] : [])]
    return next
  }
  const commit = (next, label) => { setDraft(null); if (onCommit) onCommit(next, label) }
  const down = event => {
    if (!editable || event.button !== 0) return
    event.stopPropagation()
    const p = at(event, tool === 'draw')  // a drawn stroke follows the hand, never the grid
    area.current.setPointerCapture(event.pointerId)
    if (tool === 'draw') { drag.current = { draw: true, from: p.t, samples: [[p.t, p.x]], base: lane.points }; setDraft(lane.points); return }
    if (lane.points.length >= MAX_POINTS) return
    let idx = lane.points.findIndex(q => q[0] > p.t); if (idx < 0) idx = lane.points.length
    drag.current = { idx, label: 'Add point' }
    setDraft([...lane.points.slice(0, idx), [p.t, p.x], ...lane.points.slice(idx)]); setFocus(p)
  }
  const move = event => {
    const d = drag.current
    const p = at(event, Boolean(d && d.draw))
    setFocus(p)
    if (!d) return
    if (d.draw) {
      d.samples.push([p.t, p.x])
      const lo = Math.min(d.from, p.t), hi = Math.max(d.from, p.t)
      const drawn = d.samples.filter(s => s[0] >= lo && s[0] <= hi).sort((a, b) => a[0] - b[0])
      setDraft([...d.base.filter(q => q[0] < lo || q[0] > hi), ...drawn].sort((a, b) => a[0] - b[0]))
      return
    }
    setDraft(cur => put(cur || lane.points, d.idx, p.t, p.x))
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d || !draft) { setDraft(null); return }
    if (d.draw) {
      const times = d.samples.map(s => s[0]), lo = Math.min(...times), hi = Math.max(...times)
      const sorted = d.samples.slice().sort((a, b) => a[0] - b[0]).filter((s, i, all) => i === 0 || s[0] > all[i - 1][0])
      commit([...d.base.filter(q => q[0] < lo || q[0] > hi), ...simplifyStroke(sorted)].sort((a, b) => a[0] - b[0]).slice(0, MAX_POINTS), 'Draw')
      return
    }
    commit(draft, d.label || 'Move point')
  }
  const grab = (event, idx) => {
    if (!editable || event.button !== 0 || tool === 'draw') return
    event.stopPropagation()
    area.current.setPointerCapture(event.pointerId)
    drag.current = { idx, label: 'Move point' }
    setDraft(lane.points)
  }
  const remove = idx => { if (lane.points.length > 1) commit(lane.points.filter((_q, k) => k !== idx), 'Remove point') }
  const reshape = event => {
    event.preventDefault()
    if (!editable || tool === 'draw') return
    const p = at({ clientX: event.clientX, clientY: event.clientY, shiftKey: true })
    const j = lane.points.findIndex(q => q[0] > p.t)
    if (j <= 0) return
    const shape = lane.points[j][2] || 'linear', next = SHAPES[(SHAPES.indexOf(shape) + 1) % SHAPES.length]
    const list = lane.points.slice(); list[j] = [list[j][0], list[j][1], ...(next === 'linear' ? [] : [next])]
    commit(list, SHAPE_WORD[next])
  }
  const key = (event, idx) => {
    const step = grid && !Array.isArray(grid) ? grid.step : 0.1
    const q = lane.points[idx]
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(idx) }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); commit(put(lane.points, idx, q[0], Math.round(Math.max(0, Math.min(1, q[1] + (event.key === 'ArrowUp' ? 0.01 : -0.01))) * 10000) / 10000), 'Move point') }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); commit(put(lane.points, idx, Math.round((q[0] + (event.key === 'ArrowRight' ? step : -step)) * 1000) / 1000, q[1]), 'Move point') }
  }
  const inView = t => t >= viewStart - 1e-9 && t <= viewEnd + 1e-9
  return jsxs('div', { ref: area, className: `fxa-area${faint ? ' is-faint' : ''}${editable ? ' is-editable' : ''}`, 'data-tool': tool, 'data-testid': testid, 'data-lane': laneId(lane), style: { '--fxa-c': color },
    onPointerDown: down, onPointerMove: editable ? move : undefined, onPointerUp: up, onPointerCancel: up,
    onPointerLeave: () => { if (!drag.current) setFocus(null) }, onContextMenu: editable ? reshape : undefined, children: [
      jsxs('svg', { className: 'fxa-svg', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', children: [
        jsx('path', { d: lanePath(points, viewStart, viewEnd), className: 'fxa-halo' }, 'h'),  // a dark edge, so the line reads over the waveform
        jsx('path', { d: lanePath(points, viewStart, viewEnd), className: 'fxa-curve', 'data-testid': 'fxa-curve' }, 'c')] }, 'svg'),
      ...(editable ? points.map((q, i) => (inView(q[0]) ? jsx('span', { role: 'button', tabIndex: 0, className: 'fxa-pt', 'data-testid': 'fxa-point', 'data-shape': q[2] || 'linear',
        style: { left: `${((q[0] - viewStart) / span) * 100}%`, top: `${(1 - q[1]) * 100}%` },
        'aria-label': `Point ${i + 1} · ${clock(q[0])} · ${knobText(lane.knob || {}, q[1])} · ${SHAPE_WORD[q[2] || 'linear']}`,
        onPointerDown: event => grab(event, i), onKeyDown: event => key(event, i),
        onContextMenu: event => { event.preventDefault(); event.stopPropagation(); remove(i) } }, `p${i}`) : null)) : []),
      editable && focus ? jsx('span', { className: 'fxa-tip', 'data-testid': 'fxa-lane-value', style: { left: `${Math.round(focus.left) + 10}px`, top: `${Math.max(0, Math.round(focus.top) - 18)}px` },
        children: `${knobText(lane.knob || {}, focus.x)} · ${clock(focus.t)}` }, 'tip') : null
    ] })
}

const AUTOMATION_CURVE_CSS = `
.fxa-area{position:relative;height:100%;width:100%;touch-action:none;user-select:none}
.fxa-area.is-editable{cursor:crosshair}
.fxa-area.is-editable[data-tool=draw]{cursor:cell}
.fxa-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.fxa-curve{fill:none;stroke:var(--fxa-c);stroke-width:2;vector-effect:non-scaling-stroke}
.fxa-halo{fill:none;stroke:var(--ui-bg-editor,#16181c);stroke-width:4;opacity:.7;vector-effect:non-scaling-stroke}
.fxa-area.is-faint .fxa-curve{stroke-width:1.5;opacity:.7}
.fxa-area.is-faint .fxa-halo{stroke-width:3;opacity:.45}
.fxa-pt{position:absolute;box-sizing:border-box;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid var(--ui-bg-editor,#16181c);background:var(--fxa-c);cursor:grab;z-index:1}
.fxa-pt[data-shape=hold]{border-radius:2px}
.fxa-pt:hover{transform:scale(1.25)}
.fxa-pt:focus-visible{outline:2px solid var(--ui-text-primary,#fff);outline-offset:1px}
.fxa-tip{position:absolute;z-index:2;pointer-events:none;white-space:nowrap;padding:1px 5px;border-radius:3px;font-size:.6875rem;font-variant-numeric:tabular-nums;color:var(--ui-text-primary);background:color-mix(in srgb,var(--ui-bg-chrome,#111) 88%,transparent);border:1px solid color-mix(in srgb,var(--fxa-c) 60%,transparent)}
`

export { $automation, $automationUi, AUTOMATION_CURVE_CSS, AutomationCurve, editLanes, laneColor, laneId, laneKey, lanePath, lanesForEngine, lanesOf, setAutomationUi,
  setLanes, simplifyStroke, snapChoices, snapGrid, snapTime, useLanes }
