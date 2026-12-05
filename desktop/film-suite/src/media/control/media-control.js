// Control layers in Media (lane fs-ctrl): Extract ▸ Pose · Depth · Edges · Line art · Camera move on a
// clip or picture, the layers grouped under their source, and their hand-off (Use as motion guide /
// Use as camera). Every call is a route the agent has as a tool too (continuo_control_*), with the
// same answer: POST /media/control/extract | status | stop | list | use.
import { atom, cn, useValue } from "@hermes/plugin-sdk";
import { rest } from "../../shared/api/runtime.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../../project/context/request-context.js";

const CONTROL_SCHEMA = 'studio.control-layers/1'
const CONTROL_LAYERS = [
  { id: 'pose', label: 'Pose', title: 'Body, hands and face as a skeleton' },
  { id: 'depth', label: 'Depth', title: 'Near is bright, far is dark' },
  { id: 'edges', label: 'Edges', title: 'Hard outlines (Canny)' },
  { id: 'lineart', label: 'Line art', title: 'Clean drawn lines' },
  { id: 'camera', label: 'Camera move', title: 'The camera move of a clip, in words for the prompt', clipOnly: true }
]
const CONTROL_LABEL = Object.fromEntries(CONTROL_LAYERS.map(layer => [layer.id, layer.label]))
const CONTROL_PICK_KEY = 'filmSuite.media.controlPick'

// One store per scope: the layers (from /media/control/list) and the running extraction per source.
const $control = atom({ scope: null, groups: [], jobs: {}, issue: '' })
// Media -> Shoot: { kind: 'motion_guide' | 'camera', path?, text?, label, approveRoot?, n }. The ONE Shoot
// workbench takes it (shoot/parts/use-shoot-actions.js) like $shootOpeningFrameRequest. Previz -> Shoot (VID-214,
// planning/previz-blockout.js): { kind: 'camera_reference', path (the clip in media/), label, keyframe (the staged kept
// frame), providerId, targetId (References), duration, aspect, megapixels, fragment {definition, retention}, note, holdsShot
// (false = the shot is longer than the model's longest take), blockouts (every Previz blockout clip of media/, the
// backend's camera_references), settle (called with what References then holds), n }.
const $shootControlRequest = atom(null)

// The camera part of a prompt is its own line "Camera: …" (a solve may say two sentences). Use as camera
// replaces that line whole, or adds it under the prompt; the rest of the prompt stays exactly as typed.
const CAMERA_PART = /(^|\n)[ \t]*Camera:[^\n]*/
function withCameraPart(prompt, sentence) {
  const said = String(sentence || '').trim().replace(/^The camera\s+/i, '').replace(/\.$/, '')
  const part = `Camera: ${said}.`
  const text = String(prompt || '')
  if (CAMERA_PART.test(text)) return text.replace(CAMERA_PART, (all, lead) => `${lead}${part}`)
  const trimmed = text.replace(/\s+$/, '')
  return trimmed ? `${trimmed}\n${part}` : part
}

const body = (scope, extra) => ({ schema: CONTROL_SCHEMA, owner_scope: scope, ...extra })
const failure = payload => (payload && payload.error && (payload.error.message || payload.error)) || ''

async function readControl(scope) {
  if (!rest || !scope) return
  try {
    const payload = await rest('/media/control/list', { method: 'POST', body: body(scope), timeoutMs: 30_000 })
    const groups = payload && !payload.error && Array.isArray(payload.groups) ? payload.groups : []
    const now = $control.get()
    $control.set({ ...now, scope, groups, issue: payload && payload.error ? failure(payload) : '' })
  } catch {
    const now = $control.get()
    $control.set({ ...now, scope, groups: now.scope === scope ? now.groups : [] })
  }
}

function setJob(sourceKey, job) {
  const now = $control.get()
  const jobs = { ...now.jobs }
  if (job) jobs[sourceKey] = job
  else delete jobs[sourceKey]
  $control.set({ ...now, jobs })
}

// The source of a Media item: a take or picture by id, a file of the folders by path.
function controlSource(item) {
  if (!item) return null
  if (item.source === 'file') return { key: item.path, request: { path: item.path, ...requestContext(item.approvedRoots || []) }, kind: item.kind }
  if (item.kind === 'video' || item.kind === 'image') return { key: item.id, request: { source_id: item.id }, kind: item.kind }
  return null
}

async function startExtract(scope, source, layers) {
  if (!rest || !scope || !source || !layers.length) return
  setJob(source.key, { state: 'waiting', layers, done: [], problems: [], current: layers[0] })
  let payload
  try {
    payload = await rest('/media/control/extract', { method: 'POST', body: body(scope, { ...source.request, layers }), timeoutMs: 60_000 })
  } catch (error) {
    payload = { error: { message: String((error && error.message) || error) } }
  }
  if (!payload || payload.error) { setJob(source.key, { state: 'failed', layers, done: [], problems: [{ layer: '', message: failure(payload) || 'Extraction is unavailable.' }] }); return }
  setJob(source.key, payload)
  if (payload.state === 'done') { void readControl(scope); return }
  // Long-poll the job; the server answers within 15 s or when it changes.
  let job = payload
  while (job && (job.state === 'waiting' || job.state === 'running')) {
    try {
      job = await rest('/media/control/status', { method: 'POST', body: body(scope, { job_id: payload.job_id, wait_ms: 15_000 }), timeoutMs: 30_000 })
    } catch {
      await new Promise(resolve => setTimeout(resolve, 2000))
      continue
    }
    if (!job || job.error) break
    setJob(source.key, job)
    if (job.done && job.done.length) void readControl(scope)
  }
  void readControl(scope)
}

async function stopExtract(scope, source) {
  const job = $control.get().jobs[source.key]
  if (!job || !job.job_id || !rest) return
  setJob(source.key, { ...job, stopping: true })
  try { await rest('/media/control/stop', { method: 'POST', body: body(scope, { job_id: job.job_id }), timeoutMs: 30_000 }) } catch { /* the poll reports the state */ }
}

async function useLayer(scope, layer, use) {
  if (!rest) return { error: 'Unavailable.' }
  let payload
  try { payload = await rest('/media/control/use', { method: 'POST', body: body(scope, { item_id: layer.id, use }), timeoutMs: 30_000 }) } catch (error) { return { error: `This layer cannot be used here: ${String((error && error.message) || error)}` } }
  if (!payload || payload.error) return { error: failure(payload) || 'This layer cannot be used here.' }
  return payload
}

function useControl(scope) {
  const state = useValue($control)
  useEffect(() => { if (scope && state.scope !== scope) void readControl(scope) }, [scope])
  return state.scope === scope ? state : { scope, groups: [], jobs: {}, issue: '' }
}

// A layer as a Media item (kind video | image | text) for tiles, marks and the large view.
function layerItem(raw) {
  return {
    id: raw.item_id, kind: raw.kind, source: 'layer', layer: raw.layer, label: `${CONTROL_LABEL[raw.layer] || raw.layer}`,
    path: raw.path || '', derivedFrom: raw.derived_from, sourceLabel: raw.source_label || '', sourceKind: raw.source_kind,
    sourcePath: raw.source_path || '', sentence: raw.sentence || '', camera: raw.camera || null, width: raw.width || null, height: raw.height || null,
    fps: raw.fps || 0, frames: raw.frames || 0, duration: raw.duration_seconds || 0, rangeIn: raw.range_in, rangeOut: raw.range_out,
    prompt: raw.sentence || '', settings: {}, rating: 0, rejected: false, tags: [], kept: false
  }
}

function layersOf(control, sourceKey) {
  const group = control.groups.find(entry => entry.derived_from === sourceKey || (entry.items[0] && entry.items[0].source_path === sourceKey))
  return group ? group.items.map(layerItem) : []
}

// --- UI ---------------------------------------------------------------------------------------------

// "Extract ▸ Pose · Depth · Edges · Line art · Camera move": multi-select, then one Extract. Shows the
// layer running, the ones done, a sentence per refusal, and Stop.
function ControlExtract({ ownerScope, item, testid = 'media-extract' }) {
  const control = useControl(ownerScope)
  const source = controlSource(item)
  const [picked, setPicked] = useState(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(CONTROL_PICK_KEY) || 'null'); if (Array.isArray(saved)) return saved } catch { /* default */ }
    return ['pose', 'depth']
  })
  const pick = next => { setPicked(next); try { window.localStorage.setItem(CONTROL_PICK_KEY, JSON.stringify(next)) } catch { /* fine */ } }
  if (!source) return null
  const job = control.jobs[source.key]
  const running = Boolean(job && (job.state === 'waiting' || job.state === 'running'))
  const choices = CONTROL_LAYERS.filter(layer => !(layer.clipOnly && source.kind !== 'video'))
  const wanted = picked.filter(id => choices.some(layer => layer.id === id))
  const have = new Set(layersOf(control, source.key).map(layer => layer.layer))
  return jsxs('section', { className: 'fsp-ctl', 'data-testid': testid, 'aria-label': 'Extract control layers', children: [
    jsxs('div', { className: 'fsp-ctl-row', children: [
      jsx('span', { className: 'fsp-m-dlabel', title: 'Double-click resets to Pose and Depth', onDoubleClick: () => pick(['pose', 'depth']), children: 'Extract' }, 'l'),
      jsx('span', { className: 'fsp-ctl-chips', role: 'group', 'aria-label': 'Layers', children: choices.map(layer => jsx('button', {
        type: 'button', className: 'fsp-ctl-chip fw-b', 'data-layer': layer.id, 'data-testid': testid + '-layer', 'aria-pressed': wanted.includes(layer.id), disabled: running,
        title: have.has(layer.id) ? `${layer.title} · made already` : layer.title,
        onClick: () => pick(wanted.includes(layer.id) ? wanted.filter(id => id !== layer.id) : [...wanted, layer.id]),
        children: [layer.label, have.has(layer.id) ? jsx('span', { className: 'fsp-ctl-have', 'aria-label': ' (made)', children: ' ✓' }, 'h') : null]
      }, layer.id)) }, 'c')
    ] }, 'r'),
    jsxs('div', { className: 'fsp-ctl-row', children: [
      running
        ? jsx('button', { type: 'button', className: 'fsp-m-btn fw-b', 'data-testid': testid + '-stop', disabled: Boolean(job.stopping), title: 'Stop after the layer running now', onClick: () => void stopExtract(ownerScope, source), children: job.stopping ? 'Stopping…' : 'Stop' }, 's')
        : jsx('button', { type: 'button', className: 'fsp-m-btn fw-b', 'data-testid': testid + '-go', disabled: !wanted.length, title: wanted.length ? `Make ${wanted.map(id => CONTROL_LABEL[id]).join(', ')} of this ${source.kind === 'video' ? 'clip' : 'picture'} (local)` : 'Pick at least one layer', onClick: () => void startExtract(ownerScope, source, wanted), children: 'Extract' }, 'g'),
      job ? jsx(ControlProgress, { job, testid }, 'p') : null
    ] }, 'a')
  ] })
}

function ControlProgress({ job, testid }) {
  const total = (job.layers || []).length
  const done = (job.done || []).length
  const running = job.state === 'waiting' || job.state === 'running'
  const text = running
    ? `${CONTROL_LABEL[job.current] || 'Starting'}… ${done} of ${total}`
    : job.state === 'stopped' ? `Stopped · ${done} of ${total} made` : job.state === 'failed' ? 'Nothing made' : `${done} of ${total} made`
  return jsxs('span', { className: 'fsp-ctl-prog', role: 'status', 'data-testid': testid + '-status', 'data-state': job.state, children: [
    running ? jsx('span', { className: 'fsp-ctl-bar', 'aria-hidden': 'true', children: jsx('i', { style: { width: `${Math.round((done / Math.max(total, 1)) * 100)}%` } }) }, 'b') : null,
    jsx('span', { className: 'fsp-ctl-ptext', children: text }, 't'),
    ...(job.problems || []).map((problem, index) => jsx('span', { className: 'fsp-m-hint is-error', 'data-testid': testid + '-problem', 'data-layer': problem.layer, children: problem.message }, 'e' + index))
  ] })
}

// The layers of one source, grouped under it (in the detail and in the large view).
function ControlLayers({ ownerScope, item, onOpenLayer, testid = 'media-layers', selectedId = '' }) {
  const control = useControl(ownerScope)
  const source = controlSource(item)
  if (!source) return null
  const layers = layersOf(control, source.key)
  if (!layers.length) return null
  return jsxs('section', { className: 'fsp-ctl-layers', 'data-testid': testid, 'data-source': source.key, 'aria-label': 'Layers of this source', children: [
    jsx('span', { className: 'fsp-m-dlabel', children: `Layers · ${layers.length}` }, 'l'),
    jsx('ul', { className: 'fsp-ctl-list', children: layers.map(layer => jsx('li', { children: jsx(ControlLayerRow, { ownerScope, layer, selected: selectedId === layer.id, onOpen: onOpenLayer }) }, layer.id)) }, 'u')
  ] })
}

function ControlLayerRow({ ownerScope, layer, selected, onOpen }) {
  const drag = layer.kind === 'video' ? {
    draggable: true,
    // The Shoot Motion guide slot reads this (application/x-fs-control); a drop elsewhere ignores it.
    onDragStart: event => { event.dataTransfer.setData(CONTROL_DRAG, JSON.stringify({ item_id: layer.id, layer: layer.layer, path: layer.path, label: `${layer.label} · ${layer.sourceLabel}`, owner_scope: ownerScope })); event.dataTransfer.effectAllowed = 'copy' }
  } : {}
  return jsxs('div', { className: cn('fsp-ctl-item', selected && 'is-selected'), 'data-testid': 'media-layer', 'data-layer': layer.layer, 'data-id': layer.id, 'data-kind': layer.kind, ...drag, children: [
    jsx('button', { type: 'button', className: 'fsp-ctl-open', 'data-testid': 'media-layer-open', title: layer.kind === 'text' ? 'Show the camera sentence' : `Open the ${layer.label.toLowerCase()} layer large (overlay, side by side)`, onClick: event => onOpen && onOpen(layer, event.currentTarget),
      children: [jsx('b', { children: layer.label }, 'n'), layer.kind === 'text' ? jsx('span', { className: 'fsp-ctl-say', 'data-user-text': 'camera', children: layer.sentence }, 's') : jsx('span', { className: 'fsp-ctl-meta', children: layer.kind === 'video' ? `${layer.frames || '?'} frames` : `${layer.width || '?'}×${layer.height || '?'}` }, 'm')] }, 'o'),
    jsx(ControlUse, { ownerScope, layer }, 'u')
  ] })
}

const CONTROL_DRAG = 'application/x-fs-control'

// "Use as motion guide" (a clip layer) / "Use as camera" (the camera sentence) / "Copy" (the sentence).
function ControlUse({ ownerScope, layer, testid = 'media-layer-use' }) {
  const [note, setNote] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const say = text => { setNote(text); clearTimeout(timer.current); timer.current = setTimeout(() => setNote(''), 6000) }
  const hand = async use => {
    const answer = await useLayer(ownerScope, layer, use)
    if (answer.error) { say(answer.error); return }
    if (use === 'motion_guide') $shootControlRequest.set({ kind: 'motion_guide', path: answer.path, label: answer.label, approveRoot: answer.approve_root, n: Date.now() })
    else $shootControlRequest.set({ kind: 'camera', text: answer.text, reliable: answer.reliable, n: Date.now() })
    say(use === 'motion_guide' ? 'Sent to Video: Motion guide.' : 'Sent to Video: camera part of the prompt.')
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(layer.sentence); say('Copied') } catch (error) { say(`Copy failed: ${String((error && error.message) || error)}`) }
  }
  return jsxs('span', { className: 'fsp-ctl-use', children: [
    layer.kind === 'video' ? jsx('button', { type: 'button', className: 'fsp-m-btn is-small fw-b', 'data-testid': testid + '-guide', title: 'Use as Motion guide in Video (or drag)', onClick: () => void hand('motion_guide'), children: 'Use as motion guide' }, 'g') : null,
    layer.kind === 'text' ? jsx('button', { type: 'button', className: 'fsp-m-btn is-small fw-b', 'data-testid': testid + '-camera', title: 'Put this sentence into the camera part of the Video prompt', onClick: () => void hand('camera'), children: 'Use as camera' }, 'c') : null,
    layer.kind === 'text' ? jsx('button', { type: 'button', className: 'fsp-m-btn is-small fw-b', 'data-testid': testid + '-copy', title: 'Copy the camera sentence', onClick: () => void copy(), children: 'Copy' }, 'y') : null,
    note ? jsx('span', { className: 'fsp-m-hint', role: 'status', 'data-testid': testid + '-note', children: note }, 'n') : null
  ] })
}

const CONTROL_CSS = `
.fsp-ctl{display:flex;flex-direction:column;gap:6px;min-width:0}
.fsp-ctl-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0}
.fsp-ctl-chips{display:inline-flex;flex-wrap:wrap;gap:4px}
.fsp-ctl-chip{height:var(--fw-ctl-h,1.5rem);padding:0 8px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer}
/* w12-o-frame M-159: a chosen Extract layer = the selection look, no accent border or tint. */
.fsp-ctl-chip[aria-pressed=true]{background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0.0625rem 0.125rem color-mix(in srgb,#000 5%,transparent));border-color:transparent;color:var(--ui-text-primary)}
.fsp-ctl-chip:disabled{opacity:.55;cursor:default}
.fsp-ctl-chip:focus-visible,.fsp-ctl-open:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}
.fsp-ctl-have{color:var(--fw-ok)}
.fsp-ctl-prog{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsp-ctl-bar{display:inline-block;width:72px;height:.25rem;border-radius:var(--fw-r1);background:var(--fw-line);overflow:hidden}
.fsp-ctl-bar i{display:block;height:100%;background:var(--ui-accent)}
.fsp-ctl-layers{display:flex;flex-direction:column;gap:4px;min-width:0}
.fsp-ctl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;border-left:2px solid var(--fw-line-strong);padding-left:8px}
.fsp-ctl-item{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0;padding:2px 0}
.fsp-ctl-item.is-selected .fsp-ctl-open b{color:var(--ui-text-primary);text-decoration:underline;text-decoration-color:color-mix(in srgb,currentColor 25%,transparent);text-underline-offset:3px}
.fsp-ctl-open{display:flex;align-items:baseline;gap:8px;min-width:0;flex:1 1 140px;min-height:var(--fw-ctl-h,1.5rem);border:0;background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer;padding:0}
.fsp-ctl-open b{font-weight:600;white-space:nowrap}
.fsp-ctl-meta{color:var(--ui-text-tertiary);font-variant-numeric:tabular-nums}
.fsp-ctl-say{color:var(--ui-text-secondary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.fsp-ctl-use{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px}
.fsp-ctl-fdetail{flex:0 0 380px;width:380px;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;border-left:1px solid var(--fw-line);background:var(--fw-row-sel);scrollbar-width:thin}
.fsp-ctl-fdetail > .fsp-m-detail{flex:0 0 auto;width:auto;max-height:none;overflow:visible;border:0;box-shadow:none}
.fsp-ctl-fdetail > .fsp-ctl-panel{padding:0 14px 14px}
.fsp-media.is-narrow .fsp-ctl-fdetail{flex:0 0 auto;width:auto;max-height:46%;border-left:0;border-top:1px solid var(--fw-line-strong)}
.fsp-media.is-narrow .fsp-ctl-fdetail > .fsp-ctl-panel{padding:0 10px 12px}
/* w12-fix: inside the scrolling file column the detail keeps its full height at 496 too; the narrow 46 % clamp (made for the standalone detail) let its actions overflow over the Extract chips. */
.fsp-media.is-narrow .fsp-ctl-fdetail > .fsp-m-detail{max-height:none}
.fsp-ctl-panel{display:flex;flex-direction:column;gap:10px;min-width:0}
`

export { $control, $shootControlRequest, CAMERA_PART, CONTROL_CSS, CONTROL_DRAG, CONTROL_LABEL, CONTROL_LAYERS, ControlExtract, ControlLayers, ControlUse, controlSource, layerItem, layersOf, readControl, useControl, withCameraPart };
