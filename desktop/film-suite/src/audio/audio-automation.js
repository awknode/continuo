// Audio page, Edit, Effects: automation lanes. A lane moves one knob of one stage of the chosen chain over the song,
// like a DAW's automation clip: points of [seconds, position 0..1, shape], the shape saying how the knob travels INTO
// the point (linear, smooth, hold). Click adds a point, drag moves it, right-click or Delete removes it, a right-click
// on the curve between points changes that segment's shape; the Draw tool paints a curve. Points snap to the song's beats when it has some (Shift
// while dragging: free), else to the chosen seconds. Lanes are kept per project, song and chain (the host's storage)
// and Apply sends them with the chain (/audio/effects/start automation, the pack's own lanes).
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, atom, useValue } from "@hermes/plugin-sdk";
import { rest } from "../shared/api/runtime.js";
import { storageGet, storageSet } from "../shared/api/storage.js";
import { useEffect, useRef, useState } from "../shared/util/react.js";
import { FwButton, FwSeg, FwSelect } from "../shared/ui/primitives/slider.js";
import { FW_TOKENS } from "../shared/ui/theme.js";
import { knobText, readKnobs } from "./audio-chain-knobs.js";
import { jsx, jsxs } from "react/jsx-runtime";

const LANES_KEY = 'filmSuite.fxAutomation.v1'
const KEEP_SONGS = 40          // lane sets kept (oldest go first)
const MAX_POINTS = 5000        // per lane, as the engine takes
const SHAPES = ['linear', 'smooth', 'hold']
const SHAPE_WORD = { linear: 'Straight', smooth: 'Smooth', hold: 'Hold' }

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
function useLanes(key) { useValue($laneVersion); return key ? lanesOf(key) : [] }

/** The lanes as Apply sends them: only lanes whose stage is still the same plugin at that place in the chain. */
function lanesForEngine(lanes, stageNames) {
  const usable = (lanes || []).filter(l => l.points && l.points.length && (!stageNames || stageNames[l.stage] === l.stageName))
  return usable.length ? usable.map(l => ({ stage: l.stage, param: l.param, points: l.points.map(p => (p[2] && p[2] !== 'linear' ? [p[0], p[1], p[2]] : [p[0], p[1]])) })) : null
}

// ---- Time and snapping -------------------------------------------------------------------------------------------
const clock = s => { const t = Math.max(0, Number(s) || 0); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` }
const SNAP_BEATS = [{ id: 'beat', label: 'Beat', div: 1 }, { id: 'half', label: '1/2 beat', div: 2 }, { id: 'quarter', label: '1/4 beat', div: 4 }, { id: 'off', label: 'Off' }]
const SNAP_SECONDS = [{ id: '1', label: '1 s', step: 1 }, { id: '0.5', label: '0.5 s', step: 0.5 }, { id: '0.1', label: '0.1 s', step: 0.1 }, { id: 'off', label: 'Off' }]

/** The snap grid in seconds (sorted), or null for free movement. */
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

// ---- One lane's curve ----------------------------------------------------------------------------------------------
/** The curve as an SVG path in a 1000 x 100 box (time across, knob up): flat before the first and after the last point. */
function lanePath(points, seconds) {
  if (!points.length || !(seconds > 0)) return ''
  const X = t => (Math.max(0, Math.min(seconds, t)) / seconds) * 1000, Y = x => (1 - x) * 100
  const d = [`M0 ${Y(points[0][1])}`, `L${X(points[0][0])} ${Y(points[0][1])}`]
  for (let i = 1; i < points.length; i++) {
    const [t0, x0] = points[i - 1], [t1, x1, shape] = points[i]
    if (shape === 'hold') d.push(`L${X(t1)} ${Y(x0)}`, `L${X(t1)} ${Y(x1)}`)
    else if (shape === 'smooth') for (let k = 1; k <= 16; k++) { const f = k / 16, e = (1 - Math.cos(Math.PI * f)) / 2; d.push(`L${X(t0 + (t1 - t0) * f)} ${Y(x0 + (x1 - x0) * e)}`) }
    else d.push(`L${X(t1)} ${Y(x1)}`)
  }
  d.push(`L1000 ${Y(points[points.length - 1][1])}`)
  return d.join(' ')
}

function AutomationLane({ lane, seconds, grid, tool, onChange, onRemove, guides }) {
  const area = useRef(null)
  const drag = useRef(null)
  const [focus, setFocus] = useState(null)   // { t, x } shown in the header while pointing or dragging
  const points = lane.points
  const at = event => {
    const r = area.current.getBoundingClientRect()
    const t = Math.max(0, Math.min(seconds, ((event.clientX - r.left) / Math.max(1, r.width)) * seconds))
    const x = Math.max(0, Math.min(1, 1 - (event.clientY - r.top) / Math.max(1, r.height)))
    return { t: event.shiftKey ? t : snapTime(t, grid), x: Math.round(x * 10000) / 10000 }
  }
  const put = (list, idx, t, x) => {
    const lo = idx > 0 ? list[idx - 1][0] : 0, hi = idx < list.length - 1 ? list[idx + 1][0] : seconds
    const next = list.slice(); next[idx] = [Math.max(lo, Math.min(hi, t)), x, ...(list[idx][2] ? [list[idx][2]] : [])]
    return next
  }
  const down = event => {
    if (event.button !== 0) return
    const p = at(event)
    area.current.setPointerCapture(event.pointerId)
    if (tool === 'draw') { drag.current = { draw: true, from: p.t, samples: [[p.t, p.x]], base: points }; return }
    if (points.length >= MAX_POINTS) return
    let idx = points.findIndex(q => q[0] > p.t); if (idx < 0) idx = points.length
    const next = [...points.slice(0, idx), [p.t, p.x], ...points.slice(idx)]
    drag.current = { idx }
    onChange(next); setFocus(p)
  }
  const move = event => {
    const p = at(event)
    const d = drag.current
    if (!d) { setFocus(p); return }
    if (d.draw) {
      const last = d.samples[d.samples.length - 1]
      if (Math.abs(p.t - last[0]) >= (grid && !Array.isArray(grid) ? grid.step : 0.05) || !d.samples.length) d.samples.push([p.t, p.x])
      const lo = Math.min(d.from, p.t), hi = Math.max(d.from, p.t)
      const drawn = d.samples.filter(s => s[0] >= lo && s[0] <= hi).sort((a, b) => a[0] - b[0])
      const kept = d.base.filter(q => q[0] < lo || q[0] > hi)
      onChange([...kept, ...drawn].sort((a, b) => a[0] - b[0]).slice(0, MAX_POINTS)); setFocus(p)
      return
    }
    onChange(put(points, d.idx, p.t, p.x)); setFocus(p)
  }
  const up = () => { drag.current = null }
  const grab = (event, idx) => {
    if (event.button !== 0 || tool === 'draw') return
    event.stopPropagation()
    area.current.setPointerCapture(event.pointerId)
    drag.current = { idx }
  }
  const remove = idx => { if (points.length > 1) onChange(points.filter((_q, k) => k !== idx)) }
  const reshape = event => {
    event.preventDefault()
    if (tool === 'draw') return
    const p = at({ clientX: event.clientX, clientY: event.clientY, shiftKey: true })
    const j = points.findIndex(q => q[0] > p.t)
    if (j <= 0) return
    const shape = points[j][2] || 'linear'
    const next = points.slice(); next[j] = [points[j][0], points[j][1], SHAPES[(SHAPES.indexOf(shape) + 1) % SHAPES.length]]
    onChange(next)
  }
  const key = (event, idx) => {
    const step = grid && !Array.isArray(grid) ? grid.step : 0.1
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(idx) }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); onChange(put(points, idx, points[idx][0], Math.max(0, Math.min(1, points[idx][1] + (event.key === 'ArrowUp' ? 0.01 : -0.01))))) }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); onChange(put(points, idx, points[idx][0] + (event.key === 'ArrowRight' ? step : -step), points[idx][1])) }
  }
  const shown = focus || (points.length === 1 ? { t: points[0][0], x: points[0][1] } : null)
  return jsxs('div', { className: 'fxa-lane', 'data-testid': 'fxa-lane', 'data-param': lane.param, 'data-stage': String(lane.stage), children: [
    jsxs('div', { className: 'fxa-lane-h', children: [
      jsx('span', { className: 'fxa-lane-name', children: `${lane.stageName} · ${lane.label}` }, 'n'),
      jsx('span', { className: 'fxa-lane-v', 'data-testid': 'fxa-lane-value', children: shown ? `${knobText(lane.knob || {}, shown.x)} · ${clock(shown.t)}` : `${points.length} points` }, 'v'),
      jsx(FwButton, { icon: 'x', 'aria-label': `Remove the ${lane.label} lane`, title: 'Remove lane', onClick: onRemove, 'data-testid': 'fxa-lane-remove' }, 'x')
    ] }, 'h'),
    jsxs('div', { ref: area, className: 'fxa-area', 'data-tool': tool, 'data-testid': 'fxa-area', onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up,
      onPointerLeave: () => { if (!drag.current) setFocus(null) }, onContextMenu: reshape, children: [
        jsxs('svg', { className: 'fxa-svg', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', children: [
          ...guides.map((t, i) => jsx('line', { x1: (t / seconds) * 1000, x2: (t / seconds) * 1000, y1: 0, y2: 100, className: 'fxa-guide' }, `g${i}`)),
          jsx('path', { d: lanePath(points, seconds), className: 'fxa-curve', 'data-testid': 'fxa-curve' }, 'c')
        ] }, 'svg'),
        ...points.map((q, i) => jsx('span', { role: 'button', tabIndex: 0, className: 'fxa-pt', 'data-testid': 'fxa-point', 'data-shape': q[2] || 'linear',
          style: { left: `${(q[0] / seconds) * 100}%`, top: `${(1 - q[1]) * 100}%` },
          'aria-label': `Point ${i + 1} · ${clock(q[0])} · ${knobText(lane.knob || {}, q[1])} · ${SHAPE_WORD[q[2] || 'linear']}`,
          onPointerDown: event => grab(event, i), onKeyDown: event => key(event, i),
          onContextMenu: event => { event.preventDefault(); event.stopPropagation(); remove(i) } }, `p${i}`))
      ] }, 'area')
  ] })
}

// ---- The editor ----------------------------------------------------------------------------------------------------
// null = closed; { key, chain, seconds, beats } = open.
const $automation = atom(null)
const openAutomation = open => $automation.set(open)
const closeAutomation = () => $automation.set(null)

function AutomationEditor() {
  const open = useValue($automation)
  const lanes = useLanes(open && open.key)
  const [detail, setDetail] = useState(null)
  const [stage, setStage] = useState('')
  const [knobs, setKnobs] = useState(null)
  const [param, setParam] = useState('')
  const [tool, setTool] = useState('point')
  const [snap, setSnap] = useState('beat')
  const [note, setNote] = useState('')
  const hasBeats = Boolean(open && open.beats && open.beats.length > 1)

  useEffect(() => {
    if (!open) return undefined
    let live = true
    setDetail(null); setStage(''); setKnobs(null); setParam(''); setNote(''); setSnap(hasBeats ? 'beat' : '1')
    void rest('/audio/effects/chain', { method: 'POST', body: { name: open.chain }, timeoutMs: 30_000 }).catch(() => null).then(out => {
      if (!live) return
      if (!out || !out.ok) { setNote((out && out.error && (out.error.message || out.error)) || 'The chain could not be read.'); return }
      setDetail(out.chain)
      const first = out.chain.stages.find(s => !s.bypass)
      if (first) setStage(String(first.index))
    })
    return () => { live = false }
  }, [open && open.key])
  useEffect(() => {
    if (!open || !detail || stage === '') return undefined
    let live = true
    setKnobs(null); setParam('')
    void readKnobs({ chain: detail.name, stage: Number(stage) }).then(out => {
      if (!live) return
      if (!out || out.ok === false) { setNote(out && out.error ? String(out.error) : 'The knobs could not be read.'); return }
      setKnobs(out.knobs.filter(k => !k.locked))
    })
    return () => { live = false }
  }, [detail && detail.revision, stage])

  if (!open) return null
  const seconds = Math.max(0.1, Number(open.seconds) || 0)
  const grid = snapGrid(open.beats, snap, seconds)
  const beats = open.beats || []
  const guides = beats.length > 1 ? beats.filter((_t, i) => beats.length <= 400 || i % 4 === 0) : Array.from({ length: Math.floor(seconds) }, (_v, i) => i + 1).filter(t => seconds <= 120 || t % 5 === 0)
  const stages = detail ? detail.stages.filter(s => !s.bypass) : []
  const taken = new Set(lanes.filter(l => String(l.stage) === stage).map(l => l.param))
  const choices = (knobs || []).filter(k => !taken.has(k.param))
  const pickedKnob = choices.find(k => k.param === param) || choices[0] || null
  const change = (idx, points) => setLanes(open.key, lanes.map((l, k) => (k === idx ? { ...l, points } : l)))
  const addLane = () => {
    if (!pickedKnob || !detail) return
    const st = detail.stages.find(s => String(s.index) === stage)
    const knob = { param: pickedKnob.param, label: pickedKnob.label, ...(pickedKnob.table ? { table: pickedKnob.table } : {}), ...(pickedKnob.steps ? { steps: pickedKnob.steps } : {}),
      ...(pickedKnob.range ? { range: pickedKnob.range, scale: pickedKnob.scale } : {}) }
    setLanes(open.key, [...lanes, { stage: st.index, stageName: st.name, param: pickedKnob.param, label: pickedKnob.label, knob, points: [[0, pickedKnob.position]] }])
    setParam('')
  }
  // Ruler: round times, about eight of them.
  const tickStep = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(step => seconds / step <= 10) || 600
  const ticks = Array.from({ length: Math.floor(seconds / tickStep) + 1 }, (_v, i) => i * tickStep)
  return jsx(Dialog, { open: true, onOpenChange: next => { if (!next) closeAutomation() }, children:
    jsxs(DialogContent, { className: 'fxa', 'data-testid': 'fxa', fitContent: true, children: [
      jsx(DialogHeader, { children: jsx(DialogTitle, { children: `Automation · ${open.chain}` }) }, 'h'),
      jsxs('div', { className: 'fxa-bar', children: [
        jsx(FwSelect, { label: 'Stage', value: stage, options: stages.map(s => String(s.index)), labels: Object.fromEntries(stages.map(s => [String(s.index), `${s.index + 1} · ${s.name}`])), onChange: setStage }, 's'),
        jsx(FwSelect, { label: 'Knob', value: pickedKnob ? pickedKnob.param : '', options: choices.map(k => k.param), labels: Object.fromEntries(choices.map(k => [k.param, k.label])), onChange: setParam }, 'k'),
        jsx(FwButton, { variant: 'secondary', icon: 'plus', disabled: !pickedKnob, disabledReason: pickedKnob ? '' : knobs ? 'Add lane · every knob of this stage has one' : 'Add lane · reading the knobs', onClick: addLane, 'data-testid': 'fxa-add', children: 'Add lane' }, 'a'),
        jsx('span', { className: 'fxa-gap' }, 'gap'),
        jsx(FwSeg, { label: 'Tool', testid: 'fxa-tool', value: tool, onChange: setTool, options: [{ id: 'point', label: 'Points' }, { id: 'draw', label: 'Draw' }] }, 't'),
        jsx(FwSeg, { label: 'Snap', testid: 'fxa-snap', value: snap, onChange: setSnap, options: (hasBeats ? SNAP_BEATS : SNAP_SECONDS).map(s => ({ id: s.id, label: s.label })) }, 'n')
      ] }, 'bar'),
      jsx('div', { className: 'fxa-ruler', children: ticks.map((t, i) => jsx('span', { style: { left: `${(t / seconds) * 100}%` }, children: clock(t).replace(/\.0$/, '') }, i)) }, 'ruler'),
      lanes.length
        ? jsx('div', { className: 'fxa-lanes', 'data-testid': 'fxa-lanes', children: lanes.map((lane, i) => jsx(AutomationLane, { lane, seconds, grid, tool, guides,
            onChange: points => change(i, points), onRemove: () => setLanes(open.key, lanes.filter((_l, k) => k !== i)) }, `${lane.stage}:${lane.param}`)) }, 'lanes')
        : jsx('div', { className: 'fxa-empty', 'data-testid': 'fxa-empty', children: 'No lanes' }, 'empty'),
      note ? jsx('p', { className: 'aei-note', role: 'status', 'data-testid': 'fxa-note', children: note }, 'note') : null,
      jsxs(DialogFooter, { children: [
        jsx('span', { className: 'fxa-help', children: 'Click adds · drag moves · right-click a point removes it · right-click the curve changes its shape · Shift: no snap' }, 'help'),
        jsx(FwButton, { variant: 'secondary', disabled: !lanes.length, disabledReason: lanes.length ? '' : 'Clear · no lanes', onClick: () => setLanes(open.key, []), 'data-testid': 'fxa-clear', children: 'Clear all' }, 'c'),
        jsx(FwButton, { variant: 'primary', onClick: closeAutomation, 'data-testid': 'fxa-done', children: 'Done' }, 'd')
      ] }, 'f')
    ] }) })
}

const AUTOMATION_CSS = `
[data-slot="dialog-content"].fxa{width:min(1320px,96vw);max-width:96vw}
.fxa{${FW_TOKENS}}
.fxa-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fxa-bar .fw-select{min-width:160px;max-width:260px}
.fxa-gap{flex:1 1 auto}
.fxa-ruler{position:relative;height:16px;margin:0 6px;color:var(--fw-t3,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fxa-ruler>span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.fxa-ruler>span:first-child{transform:none}

.fxa-lanes{display:flex;flex-direction:column;gap:8px;max-height:min(520px,58vh);overflow:auto;padding:0 6px}
.fxa-lane-h{display:flex;align-items:center;gap:8px;min-height:24px}
.fxa-lane-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fxa-lane-v{flex:1 1 auto;text-align:right;color:var(--fw-t2,inherit);font-variant-numeric:tabular-nums}
.fxa-area{position:relative;height:88px;border-radius:var(--fw-r1,4px);background:var(--fw-s2,rgba(255,255,255,.04));border:1px solid var(--fw-line,rgba(255,255,255,.08));cursor:crosshair;touch-action:none;user-select:none}
.fxa-area[data-tool=draw]{cursor:cell}
.fxa-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.fxa-guide{stroke:var(--fw-line,rgba(255,255,255,.08));stroke-width:1;vector-effect:non-scaling-stroke}
.fxa-curve{fill:none;stroke:var(--fw-accent,#5b9cff);stroke-width:2;vector-effect:non-scaling-stroke}
.fxa-pt{position:absolute;box-sizing:border-box;appearance:none;width:12px;height:12px;min-width:0;min-height:0;margin:-6px 0 0 -6px;padding:0;line-height:0;border-radius:50%;border:2px solid var(--fw-s1,#222);background:var(--fw-accent,#5b9cff);cursor:grab}
.fxa-pt[data-shape=hold]{border-radius:2px}
.fxa-pt:focus-visible{outline:2px solid var(--fw-t1,#fff);outline-offset:1px}
.fxa-empty{padding:24px;text-align:center;color:var(--fw-t3,var(--ui-text-secondary))}
.fxa-help{margin-right:auto;align-self:center;color:var(--fw-t3,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem)}
`

export { $automation, AUTOMATION_CSS, AutomationEditor, closeAutomation, laneKey, lanePath, lanesForEngine, lanesOf, openAutomation, setLanes, snapGrid, snapTime, useLanes }
