// Audio page, Edit: the automation lanes on the timeline. Under the waveform: an Automation row (add a lane by effect
// and knob, the Points / Draw tool, the snap) and one row per lane, on the timeline's own clock and zoom, coloured by
// its effect. Over the waveform: every lane's curve, and the lane chosen by its name (the "armed" lane) is edited right
// there, on top of the sound it shapes; Esc or its name again ends that. The chain comes from Effects ($automation).
import { Tip, useValue } from "@hermes/plugin-sdk";
import { rest } from "../shared/api/runtime.js";
import { useEffect, useState } from "../shared/util/react.js";
import { $automation, $automationUi, AUTOMATION_CURVE_CSS, AutomationCurve, editLanes, laneColor, laneId, setAutomationUi, snapChoices, snapGrid, useLanes } from "./audio-automation.js";
import { readKnobs } from "./audio-chain-knobs.js";
import { jsx, jsxs } from "react/jsx-runtime";

const HEAD_ROW_H = 30, LANE_ROW_H = 44
// The Hermes tooltip, never the native title (DESIGN.md: tooltips).
const tip = (label, el) => (label ? jsx(Tip, { label, children: el }) : el)

/** The height the lanes take under the waveform (the waveform gives it up, down to its own minimum). */
function useAutomationHeight() {
  const ctx = useValue($automation), ui = useValue($automationUi)
  const lanes = useLanes(ctx && ui.shown ? ctx.key : null)
  return ctx && ui.shown ? HEAD_ROW_H + lanes.length * LANE_ROW_H : 0
}

/** The stages of the chosen chain ({ index, name, bypass }), read once per chain revision. */
function useStages(ctx) {
  const [stages, setStages] = useState(null)
  useEffect(() => {
    if (!ctx || !ctx.chain) { setStages(null); return undefined }
    let live = true
    void rest('/audio/effects/chain', { method: 'POST', body: { name: ctx.chain }, timeoutMs: 30_000 }).catch(() => null)
      .then(out => { if (live) setStages(out && out.ok ? out.chain.stages : []) })
    return () => { live = false }
  }, [ctx && ctx.chain, ctx && ctx.revision])
  return stages
}

function AddLane({ ctx, lanes, stages }) {
  const usable = (stages || []).filter(s => !s.bypass)
  const [stage, setStage] = useState('')
  const [knobs, setKnobs] = useState(null)
  const [param, setParam] = useState('')
  const pick = stage !== '' && usable.some(s => String(s.index) === stage) ? stage : (usable[0] ? String(usable[0].index) : '')
  useEffect(() => {
    if (pick === '' || !ctx) { setKnobs(null); return undefined }
    let live = true
    setKnobs(null); setParam('')
    void readKnobs({ chain: ctx.chain, stage: Number(pick) }).then(out => { if (live) setKnobs(out && out.ok !== false ? out.knobs.filter(k => !k.locked) : []) })
    return () => { live = false }
  }, [pick, ctx && ctx.chain, ctx && ctx.revision])
  const taken = new Set(lanes.filter(l => String(l.stage) === pick).map(l => l.param))
  const choices = (knobs || []).filter(k => !taken.has(k.param))
  const chosen = choices.find(k => k.param === param) || choices[0] || null
  const add = () => {
    const st = usable.find(s => String(s.index) === pick)
    if (!chosen || !st) return
    const knob = { param: chosen.param, label: chosen.label, ...(chosen.table ? { table: chosen.table } : {}), ...(chosen.steps ? { steps: chosen.steps } : {}),
      ...(chosen.range ? { range: chosen.range, scale: chosen.scale } : {}) }
    editLanes(ctx.key, [...lanes, { stage: st.index, stageName: st.name, param: chosen.param, label: chosen.label, knob, points: [[0, chosen.position]] }], `Add ${chosen.label}`)
    setAutomationUi({ armed: `${st.index}:${chosen.param}` })
  }
  const why = !usable.length ? 'Add lane · no effect to automate' : !knobs ? 'Add lane · reading the knobs' : !chosen ? 'Add lane · every knob of this effect has a lane' : ''
  return jsxs('span', { className: 'fxa-add', children: [
    jsx('i', { className: 'fxa-dot', style: { '--fxa-c': laneColor(Number(pick)) }, 'aria-hidden': 'true' }, 'dot'),
    jsx('select', { className: 'fw-select fxa-sel', 'aria-label': 'Effect', 'data-testid': 'fxa-stage', value: pick, onChange: e => setStage(e.target.value),
      children: usable.map(s => jsx('option', { value: String(s.index), children: `${s.index + 1} · ${s.name}` }, s.index)) }, 's'),
    jsx('select', { className: 'fw-select fxa-sel', 'aria-label': 'Knob', 'data-testid': 'fxa-knob', value: chosen ? chosen.param : '', disabled: !choices.length, onChange: e => setParam(e.target.value),
      children: choices.map(k => jsx('option', { value: k.param, children: k.label }, k.param)) }, 'k'),
    tip(why || 'Add a lane for this knob', jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fxa-btn', 'data-testid': 'fxa-add', 'aria-disabled': why ? 'true' : undefined, onClick: () => { if (!why) add() }, children: '+ Lane' }))
  ] })
}

const seg = (testid, value, options, onPick) => jsx('span', { className: 'fxa-seg', role: 'group', 'data-testid': testid, children: options.map(o =>
  jsx(Tip, { label: o.title || o.label, children: jsx('button', { type: 'button', className: 'fxa-segb', 'aria-pressed': value === o.id, 'data-id': o.id, onClick: () => onPick(o.id), children: o.label }) }, o.id)) })

/** The rows under the waveform (timing.underWave): the Automation row and one row per lane. */
function AutomationLanes({ viewStart = 0, viewEnd = 0 }) {
  const ctx = useValue($automation), ui = useValue($automationUi)
  const lanes = useLanes(ctx && ui.shown ? ctx.key : null)
  const stages = useStages(ui.shown ? ctx : null)
  if (!ctx || !ui.shown) return null
  const seconds = Math.max(0.1, Number(ctx.seconds) || 0)
  const choices = snapChoices(ctx.beats)
  const snap = choices.some(c => c.id === ui.snap) ? ui.snap : choices[0].id
  const grid = snapGrid(ctx.beats, snap, seconds)
  const names = stages ? Object.fromEntries(stages.map(s => [s.index, s.name])) : null
  const commit = (idx, label) => (points, what) => editLanes(ctx.key, lanes.map((l, k) => (k === idx ? { ...l, points } : l)), `${label} · ${what}`)
  return jsxs('section', { className: 'fxa-group', 'data-testid': 'fxa-group', 'aria-label': 'Automation', children: [
    jsxs('div', { className: 'mpro-trk fxa-row is-head', children: [
      jsx('div', { className: 'mpro-hd', 'data-testid': 'trk-head', 'data-id': 'automation', 'aria-label': `Automation · ${ctx.chain}`, children: jsx('span', { className: 'mpro-hd-name', children: jsx('span', { className: 'mpro-hd-full', children: 'Automation' }) }) }, 'hd'),
      jsxs('div', { className: 'fxa-bar', children: [
        jsx(AddLane, { ctx, lanes, stages }, 'add'),
        seg('fxa-tool', ui.tool, [{ id: 'point', label: 'Points', title: 'Click adds a point, drag moves it' }, { id: 'draw', label: 'Draw', title: 'Paint the curve' }], id => setAutomationUi({ tool: id })),
        seg('fxa-snap', snap, choices.map(c => ({ ...c, title: c.id === 'off' ? 'No snap' : `Snap to ${c.label}` })), id => setAutomationUi({ snap: id })),
        jsx('span', { className: 'fxa-hint', children: lanes.length ? 'Click a lane name to edit it on the waveform · right-click a point removes it, the curve changes its shape · Shift: no snap' : `Knobs of ${ctx.chain} that move over the song` }, 'h')
      ] }, 'bar')
    ] }, 'head'),
    ...lanes.map((lane, i) => {
      const id = laneId(lane), armed = ui.armed === id
      const stale = names && names[lane.stage] !== lane.stageName
      const color = laneColor(lane.stage)
      return jsxs('div', { className: `mpro-trk fxa-row${armed ? ' is-armed' : ''}${stale ? ' is-stale' : ''}`, 'data-testid': 'fxa-lane', 'data-param': lane.param, 'data-stage': String(lane.stage), style: { '--fxa-c': color }, children: [
        tip(stale ? `${lane.stageName} is no longer effect ${lane.stage + 1} of ${ctx.chain}: this lane is not sent` : armed ? `Editing ${lane.label} on the waveform (Esc ends)` : `${lane.stageName} · ${lane.label} · edit on the waveform`,
          jsxs('div', { className: 'mpro-hd fxa-hd', role: 'button', tabIndex: 0, 'aria-pressed': armed, 'data-testid': 'fxa-lane-head',
          onClick: () => setAutomationUi({ armed: armed ? null : id }), onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAutomationUi({ armed: armed ? null : id }) } }, children: [
            jsx('i', { className: 'fxa-dot', 'aria-hidden': 'true' }, 'd'),
            jsxs('span', { className: 'fxa-hd-t', children: [jsx('b', { children: lane.label }, 'l'), jsx('small', { children: lane.stageName }, 's')] }, 't'),
            jsx('button', { type: 'button', className: 'fxa-x', 'data-testid': 'fxa-lane-remove', 'aria-label': `Remove the ${lane.label} lane`,
              onClick: e => { e.stopPropagation(); if (armed) setAutomationUi({ armed: null }); editLanes(ctx.key, lanes.filter((_l, k) => k !== i), `Remove ${lane.label}`) }, children: '×' }, 'x')
          ] })),
        jsx('div', { className: 'fxa-body', children: jsx(AutomationCurve, { lane, viewStart, viewEnd, seconds, grid, tool: ui.tool, color, onCommit: commit(i, lane.label) }) }, 'b')
      ] }, id)
    })
  ] })
}

/** Over the waveform (timing.overWave): every lane's curve, the armed one editable on top of the sound. */
function AutomationOverlay({ viewStart = 0, viewEnd = 0 }) {
  const ctx = useValue($automation), ui = useValue($automationUi)
  const lanes = useLanes(ctx && ui.shown ? ctx.key : null)
  const armedLane = lanes.find(l => laneId(l) === ui.armed) || null
  useEffect(() => {
    if (!armedLane) return undefined
    const onKey = e => { if (e.key === 'Escape') setAutomationUi({ armed: null }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [Boolean(armedLane)])
  if (!ctx || !ui.shown || !lanes.length) return null
  const seconds = Math.max(0.1, Number(ctx.seconds) || 0)
  const choices = snapChoices(ctx.beats)
  const grid = snapGrid(ctx.beats, choices.some(c => c.id === ui.snap) ? ui.snap : choices[0].id, seconds)
  const idx = armedLane ? lanes.indexOf(armedLane) : -1
  return jsxs('div', { className: `fxa-over${armedLane ? ' is-armed' : ''}`, 'data-testid': 'fxa-over', children: [
    ...lanes.filter(l => l !== armedLane).map(l => jsx(AutomationCurve, { lane: l, viewStart, viewEnd, seconds, editable: false, faint: true, color: laneColor(l.stage), testid: 'fxa-over-curve' }, laneId(l))),
    armedLane ? jsx(AutomationCurve, { lane: armedLane, viewStart, viewEnd, seconds, grid, tool: ui.tool, color: laneColor(armedLane.stage), testid: 'fxa-over-area',
      onCommit: (points, what) => editLanes(ctx.key, lanes.map((l, k) => (k === idx ? { ...l, points } : l)), `${armedLane.label} · ${what}`) }, 'armed') : null,
    armedLane ? jsxs('span', { className: 'fxa-chip', style: { '--fxa-c': laneColor(armedLane.stage) }, 'data-testid': 'fxa-over-chip', children: [
      jsx('i', { className: 'fxa-dot', 'aria-hidden': 'true' }, 'd'),
      `${armedLane.stageName} · ${armedLane.label}`,
      jsx('button', { type: 'button', className: 'fxa-x', 'data-testid': 'fxa-over-done', 'aria-label': 'Done editing on the waveform (Esc)', onClick: () => setAutomationUi({ armed: null }), children: '×' }, 'x')
    ] }, 'chip') : null
  ] })
}

const AUTOMATION_LANES_CSS = AUTOMATION_CURVE_CSS + `
.fxa-group{display:block}
.fxa-row{height:${LANE_ROW_H}px;border-bottom:1px solid var(--fw-line);background:var(--ui-bg-editor,var(--ui-bg-chrome))}
.fxa-row.is-head{height:${HEAD_ROW_H}px;background:color-mix(in srgb,var(--ui-bg-chrome) 60%,var(--ui-bg-editor,var(--ui-bg-chrome)))}
.fxa-row.is-stale{opacity:.45}
.fxa-row.is-armed{background:color-mix(in srgb,var(--fxa-c) 7%,var(--ui-bg-editor,var(--ui-bg-chrome)))}
.fxa-body{position:absolute;inset:5px 0}
.fxa-hd{display:flex;align-items:center;gap:6px;cursor:pointer;padding-right:2px}
.fxa-hd:hover{background:var(--fw-hover,rgba(255,255,255,.04))}
.fxa-row.is-armed>.fxa-hd{box-shadow:inset 3px 0 0 var(--fxa-c);color:var(--ui-text-primary)}
.fxa-hd-t{display:flex;flex-direction:column;min-width:0;flex:1 1 auto;line-height:1.15}
.fxa-hd-t>b,.fxa-hd-t>small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fxa-hd-t>b{font-weight:600}
.fxa-hd-t>small{font-weight:400;font-size:.6875rem!important;color:var(--ui-text-tertiary,var(--ui-text-secondary))}
.fxa-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--fxa-c)}
.fxa-x{flex:none;width:18px;height:18px;padding:0;border:0;border-radius:3px;background:none;color:var(--ui-text-secondary);font-size:14px;line-height:1;cursor:pointer;opacity:.6}
.fxa-x:hover{opacity:1;background:var(--fw-hover,rgba(255,255,255,.06))}
.fxa-bar{position:absolute;inset:0;display:flex;align-items:center;gap:10px;padding:0 8px;font-size:.75rem;min-width:0;overflow:hidden}
.fxa-add{display:inline-flex;align-items:center;gap:4px;flex:none}
.fxa-sel{height:22px;min-height:22px;padding:0 20px 0 6px;font-size:.75rem;max-width:180px}
.fxa-btn{height:22px;min-height:22px;padding:0 8px;font-size:.75rem}
.fxa-seg{display:inline-flex;flex:none;border:1px solid var(--fw-line);border-radius:4px;overflow:hidden}
.fxa-segb{height:20px;padding:0 8px;border:0;background:none;color:var(--ui-text-secondary);font-size:.75rem;cursor:pointer}
.fxa-segb+.fxa-segb{border-left:1px solid var(--fw-line)}
.fxa-segb[aria-pressed=true]{background:var(--fw-row-sel,rgba(255,255,255,.08));color:var(--ui-text-primary)}
.fxa-hint{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ui-text-tertiary,var(--ui-text-secondary))}
.fxa-over{position:absolute;inset:8px 0;z-index:2;pointer-events:none}
.fxa-over.is-armed::before{content:'';position:absolute;inset:-8px 0;background:color-mix(in srgb,var(--ui-bg-editor,#16181c) 35%,transparent);pointer-events:none}
.fxa-over>.fxa-area{position:absolute;inset:0}
.fxa-over>.fxa-area.is-editable{pointer-events:auto}
.fxa-over.is-armed>.fxa-area.is-faint{opacity:.5}
.fxa-chip{position:absolute;left:6px;top:-2px;z-index:3;display:inline-flex;align-items:center;gap:6px;padding:1px 2px 1px 7px;border-radius:4px;pointer-events:auto;font-size:.6875rem;color:var(--ui-text-primary);background:color-mix(in srgb,var(--ui-bg-chrome,#111) 85%,transparent);border:1px solid color-mix(in srgb,var(--fxa-c) 55%,transparent)}
`

export { AUTOMATION_LANES_CSS, AutomationLanes, AutomationOverlay, useAutomationHeight }
