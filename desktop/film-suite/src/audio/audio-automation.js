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
import { bakeLane, scaleLane, segmentValue, tensionFor, withShape } from "./audio-automation-edit.js";
import { jsx, jsxs } from "react/jsx-runtime";

const LANES_KEY = 'filmSuite.fxAutomation.v1'
const KEEP_SONGS = 40          // lane sets kept (oldest go first)
const MAX_POINTS = 5000        // per lane, as the engine takes
const DRAW_TOLERANCE = 0.008   // a drawn stroke keeps the points it needs to stay within 0.8 % of knob travel
const SHAPES = ['linear', 'smooth', 'hold']
const SHAPE_WORD = { linear: 'Straight', smooth: 'Smooth', hold: 'Hold', curve: 'Bent' }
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

/** The lanes as Apply sends them: only lanes whose stage is still the same plugin at that place in the chain; bent
 * stretches as short straight steps and positions inside the lane's range (the engine knows straight, smooth, hold). */
function lanesForEngine(lanes, stageNames) {
  const usable = (lanes || []).filter(l => l.points && l.points.length && (!stageNames || stageNames[l.stage] === l.stageName))
  return usable.length ? usable.map(l => ({ stage: l.stage, param: l.param,
    points: scaleLane(bakeLane(l.points), Number.isFinite(l.min) ? l.min : 0, Number.isFinite(l.max) ? l.max : 1) })) : null
}

// The Effects context the lanes edit (set by Effects): { key, chain, stages: [{ index, name, bypass }], seconds, beats }.
const $automation = atom(null)
// The editing state: the lane edited on the waveform (its id), the tool, the snap, whether the lanes show, and the
// chosen stretch of one lane ({ lane, from, to, lo, hi }: the box's time and height).
const $automationUi = atom({ armed: null, tool: 'point', snap: 'beat', shown: true, sel: null })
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
    const [t0, x0] = points[i - 1], [t1, x1, shape, tension] = points[i]
    if (t1 < viewStart || t0 > viewEnd) { d.push(`L${X(t1)} ${Y(shape === 'hold' ? x0 : x1)}`, `L${X(t1)} ${Y(x1)}`); continue }
    if (shape === 'hold') d.push(`L${X(t1)} ${Y(x0)}`, `L${X(t1)} ${Y(x1)}`)
    else if (shape === 'smooth' || shape === 'curve') for (let k = 1; k <= 24; k++) { const f = k / 24; d.push(`L${X(t0 + (t1 - t0) * f)} ${Y(segmentValue(x0, x1, shape, tension, f))}`) }
    else d.push(`L${X(t1)} ${Y(x1)}`)
  }
  d.push(`L${Math.max(1000, X(points[points.length - 1][0]))} ${Y(points[points.length - 1][1])}`)
  return d.join(' ')
}

/** One lane's curve, editable when `editable`. Points tool: click adds a (snapped) point, drag moves it (a selected one
 * moves the whole selection), right-click on a point removes it, right-click on the curve cycles straight / smooth /
 * hold, the round handle in the middle of a stretch bends it (double-click: straight again). Select tool, or Ctrl+drag:
 * a box chooses a stretch (its height is the range a pattern fill uses). Draw tool: paint. Shift: no snap. A gesture is
 * committed (one Undo step) when it ends. */
function AutomationCurve({ lane, viewStart, viewEnd, seconds, grid, tool = 'point', editable = true, color, onCommit, faint = false, testid = 'fxa-area', sel = null, onSelect = null }) {
  const area = useRef(null)
  const drag = useRef(null)
  const [draft, setDraft] = useState(null)     // the points while a gesture runs
  const [box, setBox] = useState(null)         // the box while it is drawn
  const [focus, setFocus] = useState(null)     // { t, x, left, top } shown beside the pointer
  const points = draft || lane.points
  const span = Math.max(1e-6, viewEnd - viewStart)
  const lo = Number.isFinite(lane.min) ? lane.min : 0, hi = Number.isFinite(lane.max) ? lane.max : 1
  const text = x => knobText(lane.knob || {}, lo + x * (hi - lo))   // the knob's own words at the lane's range
  const at = (event, free = false) => {
    const r = area.current.getBoundingClientRect()
    const fx = (event.clientX - r.left) / Math.max(1, r.width), fy = (event.clientY - r.top) / Math.max(1, r.height)
    const raw = Math.max(0, Math.min(seconds, viewStart + fx * span))
    const t = Math.round((free || event.shiftKey ? raw : Math.max(0, Math.min(seconds, snapTime(raw, grid)))) * 1000) / 1000
    return { t, x: Math.round(Math.max(0, Math.min(1, 1 - fy)) * 10000) / 10000, left: event.clientX - r.left, top: event.clientY - r.top }
  }
  const put = (list, idx, t, x) => {
    const before = idx > 0 ? list[idx - 1][0] : 0, after = idx < list.length - 1 ? list[idx + 1][0] : seconds
    const next = list.slice(); next[idx] = [Math.max(before, Math.min(after, t)), x, ...list[idx].slice(2)]
    return next
  }
  const selected = sel ? points.map(q => q[0] >= sel.from - 1e-9 && q[0] <= sel.to + 1e-9) : points.map(() => false)
  const commit = (next, label) => { setDraft(null); if (onCommit) onCommit(next, label) }
  const down = event => {
    if (!editable || event.button !== 0) return
    event.stopPropagation()
    const boxing = tool === 'select' || event.ctrlKey || event.metaKey
    const p = at(event, tool === 'draw')  // a drawn stroke follows the hand, never the grid
    area.current.setPointerCapture(event.pointerId)
    if (boxing) { drag.current = { box: true, t0: p.t, x0: p.x }; setBox({ from: p.t, to: p.t, lo: p.x, hi: p.x }); return }
    if (sel && onSelect) onSelect(null)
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
    if (d.box) { setBox({ from: Math.min(d.t0, p.t), to: Math.max(d.t0, p.t), lo: Math.min(d.x0, p.x), hi: Math.max(d.x0, p.x) }); return }
    if (d.draw) {
      d.samples.push([p.t, p.x])
      const a = Math.min(d.from, p.t), b = Math.max(d.from, p.t)
      const drawn = d.samples.filter(q => q[0] >= a && q[0] <= b).sort((x, y) => x[0] - y[0])
      setDraft([...d.base.filter(q => q[0] < a || q[0] > b), ...drawn].sort((x, y) => x[0] - y[0]))
      return
    }
    if (d.bend) {  // the handle follows the pointer: the stretch's middle sits at the pointer's height
      const list = lane.points.slice(), q = list[d.bend - 1]
      list[d.bend] = withShape(list[d.bend], 'curve', tensionFor(q, list[d.bend], p.x))
      setDraft(list); return
    }
    if (d.group) {
      const dt = Math.max(d.minDt, Math.min(d.maxDt, p.t - d.t0)), dx = p.x - d.x0
      setDraft(lane.points.map((q, i) => (i >= d.i0 && i <= d.i1 ? [Math.round((q[0] + dt) * 1000) / 1000, Math.round(Math.max(0, Math.min(1, q[1] + dx)) * 10000) / 10000, ...q.slice(2)] : q)))
      d.dt = dt
      return
    }
    setDraft(cur => put(cur || lane.points, d.idx, p.t, p.x))
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (d && d.box) {
      const b = box
      setBox(null)
      if (onSelect) onSelect(b && b.to - b.from > 1e-3 ? { lane: laneId(lane), ...b, ...(b.hi - b.lo < 0.05 ? { lo: 0, hi: 1 } : {}) } : null)
      return
    }
    if (!d || !draft) { setDraft(null); return }
    if (d.draw) {
      const times = d.samples.map(q => q[0]), a = Math.min(...times), b = Math.max(...times)
      const sorted = d.samples.slice().sort((x, y) => x[0] - y[0]).filter((q, i, all) => i === 0 || q[0] > all[i - 1][0])
      commit([...d.base.filter(q => q[0] < a || q[0] > b), ...simplifyStroke(sorted)].sort((x, y) => x[0] - y[0]).slice(0, MAX_POINTS), 'Draw')
      return
    }
    if (d.group) {
      commit(draft, 'Move selection')
      if (onSelect && sel && d.dt) onSelect({ ...sel, from: Math.round((sel.from + d.dt) * 1000) / 1000, to: Math.round((sel.to + d.dt) * 1000) / 1000 })
      return
    }
    commit(draft, d.bend ? 'Bend' : d.label || 'Move point')
  }
  const grab = (event, idx) => {
    if (!editable || event.button !== 0 || tool === 'draw' || tool === 'select' || event.ctrlKey || event.metaKey) return
    event.stopPropagation()
    area.current.setPointerCapture(event.pointerId)
    const p = at(event)
    if (selected[idx]) {  // the whole selection moves, between the points around it
      const idxs = lane.points.map((_q, i) => i).filter(i => selected[i]), i0 = idxs[0], i1 = idxs[idxs.length - 1]
      const minDt = (i0 > 0 ? lane.points[i0 - 1][0] : 0) - lane.points[i0][0]
      const maxDt = (i1 < lane.points.length - 1 ? lane.points[i1 + 1][0] : seconds) - lane.points[i1][0]
      drag.current = { group: true, i0, i1, t0: p.t, x0: p.x, minDt, maxDt, dt: 0 }
    } else drag.current = { idx, label: 'Move point' }
    setDraft(lane.points)
  }
  const bendGrab = (event, idx) => {
    if (!editable || event.button !== 0) return
    event.stopPropagation()
    area.current.setPointerCapture(event.pointerId)
    drag.current = { bend: idx }
    setDraft(lane.points)
  }
  const unbend = (event, idx) => { event.stopPropagation(); const list = lane.points.slice(); list[idx] = withShape(list[idx], 'linear'); commit(list, 'Straight') }
  const remove = idx => { if (lane.points.length > 1) commit(lane.points.filter((_q, k) => k !== idx), 'Remove point') }
  const reshape = event => {
    event.preventDefault()
    if (!editable || tool === 'draw') return
    const p = at({ clientX: event.clientX, clientY: event.clientY, shiftKey: true })
    const j = lane.points.findIndex(q => q[0] > p.t)
    if (j <= 0) return
    const shape = lane.points[j][2] === 'curve' ? 'hold' : lane.points[j][2] || 'linear', next = SHAPES[(SHAPES.indexOf(shape) + 1) % SHAPES.length]
    const list = lane.points.slice(); list[j] = withShape(list[j], next)
    commit(list, SHAPE_WORD[next])
  }
  const key = (event, idx) => {
    const step = grid && !Array.isArray(grid) ? grid.step : 0.1
    const q = lane.points[idx]
    if (event.key === 'Delete' || event.key === 'Backspace') { if (sel) return; event.preventDefault(); remove(idx) }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); commit(put(lane.points, idx, q[0], Math.round(Math.max(0, Math.min(1, q[1] + (event.key === 'ArrowUp' ? 0.01 : -0.01))) * 10000) / 10000), 'Move point') }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); commit(put(lane.points, idx, Math.round((q[0] + (event.key === 'ArrowRight' ? step : -step)) * 1000) / 1000, q[1]), 'Move point') }
  }
  const inView = t => t >= viewStart - 1e-9 && t <= viewEnd + 1e-9
  const xPct = t => `${((t - viewStart) / span) * 100}%`
  const shownBox = box || (sel && sel.lane === laneId(lane) ? sel : null)
  // A bend handle in the middle of every stretch that rises or falls (a held stretch has none).
  const handles = editable && tool !== 'draw' ? points.map((p, i) => {
    if (i === 0 || p[2] === 'hold' || Math.abs(p[1] - points[i - 1][1]) < 0.02) return null
    const q = points[i - 1], mt = (q[0] + p[0]) / 2
    if (!inView(mt) || (p[0] - q[0]) / span < 0.012) return null
    return jsx('span', { role: 'button', tabIndex: -1, className: 'fxa-bend', 'data-testid': 'fxa-bend', 'data-bent': p[2] === 'curve' ? 'true' : 'false',
      style: { left: xPct(mt), top: `${(1 - segmentValue(q[1], p[1], p[2], p[3], 0.5)) * 100}%` }, 'aria-label': `Bend the stretch into point ${i + 1}`,
      onPointerDown: e => bendGrab(e, i), onDoubleClick: e => unbend(e, i) }, `b${i}`)
  }) : []
  return jsxs('div', { ref: area, className: `fxa-area${faint ? ' is-faint' : ''}${editable ? ' is-editable' : ''}`, 'data-tool': tool, 'data-testid': testid, 'data-lane': laneId(lane), style: { '--fxa-c': color },
    onPointerDown: down, onPointerMove: editable ? move : undefined, onPointerUp: up, onPointerCancel: up,
    onPointerLeave: () => { if (!drag.current) setFocus(null) }, onContextMenu: editable ? reshape : undefined, children: [
      shownBox ? jsx('span', { className: 'fxa-band', 'data-testid': 'fxa-sel', style: { left: xPct(shownBox.from), width: `${((shownBox.to - shownBox.from) / span) * 100}%` },
        children: jsx('i', { className: 'fxa-band-box', style: { top: `${(1 - shownBox.hi) * 100}%`, height: `${(shownBox.hi - shownBox.lo) * 100}%` } }) }, 'sel') : null,
      jsxs('svg', { className: 'fxa-svg', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', children: [
        jsx('path', { d: lanePath(points, viewStart, viewEnd), className: 'fxa-halo' }, 'h'),  // a dark edge, so the line reads over the waveform
        jsx('path', { d: lanePath(points, viewStart, viewEnd), className: 'fxa-curve', 'data-testid': 'fxa-curve' }, 'c')] }, 'svg'),
      ...handles,
      ...(editable ? points.map((q, i) => (inView(q[0]) ? jsx('span', { role: 'button', tabIndex: 0, className: 'fxa-pt', 'data-testid': 'fxa-point', 'data-shape': q[2] || 'linear', 'data-sel': selected[i] ? 'true' : undefined,
        style: { left: xPct(q[0]), top: `${(1 - q[1]) * 100}%` },
        'aria-label': `Point ${i + 1} · ${clock(q[0])} · ${text(q[1])} · ${SHAPE_WORD[q[2] === 'curve' ? 'curve' : q[2] || 'linear']}`,
        onPointerDown: event => grab(event, i), onKeyDown: event => key(event, i),
        onContextMenu: event => { event.preventDefault(); event.stopPropagation(); remove(i) } }, `p${i}`) : null)) : []),
      editable && focus ? jsx('span', { className: 'fxa-tip', 'data-testid': 'fxa-lane-value', style: { left: `${Math.round(focus.left) + 10}px`, top: `${Math.max(0, Math.round(focus.top) - 18)}px` },
        children: `${text(focus.x)} · ${clock(focus.t)}` }, 'tip') : null
    ] })
}

const AUTOMATION_CURVE_CSS = `
/* Automation sizes (DESIGN.md §1 size/radius): lane rows are event lanes (22); dots and pucks are round. */
.fmu{--fxa-row:22px;--fxa-ctl:20px;--fxa-btn:18px;--fxa-slider:16px;--fxa-tag-lh:14px;--fxa-pt:10px;--fxa-dot:8px;--fxa-track:3px;--fxa-round:50%}
.fxa-area{position:relative;height:100%;width:100%;touch-action:none;user-select:none}
.fxa-area.is-editable{cursor:crosshair}
.fxa-area.is-editable[data-tool=draw]{cursor:cell}
.fxa-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.fxa-curve{fill:none;stroke:var(--fxa-c);stroke-width:2;vector-effect:non-scaling-stroke}
.fxa-halo{fill:none;stroke:var(--ui-bg-editor,#16181c);stroke-width:4;opacity:.7;vector-effect:non-scaling-stroke}
.fxa-area.is-faint .fxa-curve{stroke-width:1.5;opacity:.7}
.fxa-area.is-faint .fxa-halo{stroke-width:3;opacity:.45}
.fxa-pt{position:absolute;box-sizing:border-box;width:var(--fxa-pt);height:var(--fxa-pt);margin:-5px 0 0 -5px;border-radius:var(--fxa-round);border:2px solid var(--ui-bg-editor,#16181c);background:var(--fxa-c);cursor:grab;z-index:1}
.fxa-pt[data-shape=hold]{border-radius:var(--fw-r0,2px)}
.fxa-pt:hover{transform:scale(1.25)}
.fxa-pt:focus-visible{outline:2px solid var(--ui-text-primary,#fff);outline-offset:1px}
.fxa-bend{position:absolute;box-sizing:border-box;width:var(--fxa-dot);height:var(--fxa-dot);margin:-4px 0 0 -4px;border-radius:var(--fxa-round);border:1.5px solid var(--fxa-c);background:var(--ui-bg-editor,#16181c);cursor:ns-resize;z-index:1;opacity:.75}
.fxa-bend[data-bent=true],.fxa-bend:hover{opacity:1;background:color-mix(in srgb,var(--fxa-c) 35%,var(--ui-bg-editor,#16181c))}
.fxa-pt[data-sel=true]{box-shadow:0 0 0 2px var(--ui-text-primary,#fff)}
.fxa-band{position:absolute;top:0;bottom:0;background:color-mix(in srgb,var(--fxa-c) 10%,transparent);border-left:1px solid color-mix(in srgb,var(--fxa-c) 70%,transparent);border-right:1px solid color-mix(in srgb,var(--fxa-c) 70%,transparent);pointer-events:none}
.fxa-band-box{position:absolute;left:0;right:0;border-top:1px dashed color-mix(in srgb,var(--fxa-c) 60%,transparent);border-bottom:1px dashed color-mix(in srgb,var(--fxa-c) 60%,transparent)}
.fxa-area.is-editable[data-tool=select]{cursor:text}
.fxa-tip{position:absolute;z-index:2;pointer-events:none;white-space:nowrap;padding:1px 5px;border-radius:var(--fw-r1,3px);font-size:.6875rem;font-variant-numeric:tabular-nums;color:var(--ui-text-primary);background:color-mix(in srgb,var(--ui-bg-chrome,#111) 88%,transparent);border:1px solid color-mix(in srgb,var(--fxa-c) 60%,transparent)}
`

export { $automation, $automationUi, AUTOMATION_CURVE_CSS, AutomationCurve, editLanes, laneColor, laneId, laneKey, lanePath, lanesForEngine, lanesOf, setAutomationUi,
  setLanes, simplifyStroke, snapChoices, snapGrid, snapTime, useLanes }
