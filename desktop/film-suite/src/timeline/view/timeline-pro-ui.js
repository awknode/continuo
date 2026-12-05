// Timeline pro parity, picture side (lane fs-tlpro): the Cut sheet (cuts, sequence format and rate,
// markers, kept revisions) and the clip menu's Speed and Transition items. Every button sends an
// agent verb through the same apply route (set_active, add_timeline, duplicate_timeline,
// rename_timeline, set_format, add_marker, set_marker, move_marker, remove_marker, set_retime,
// freeze_frame, add_transition, set_transition, remove_transition), or, for a revision, writes that
// kept state back like Undo does (P12: the agent can do what the buttons do).
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { FwButton, FwNumber, FwSeg } from "../../shared/ui/primitives/slider.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { formatTimecode, speedText } from "./timeline-model.js";
import { handles, soundFollows, transitionSplit } from "../ops/timeline-schema.js";
import { modChord } from "../../shared/util/constants.js";

const SIZES = [
  { id: '1280x704', w: 1280, h: 704, label: '1280×704' }, { id: '1920x1080', w: 1920, h: 1080, label: 'HD 1080' },
  { id: '3840x2160', w: 3840, h: 2160, label: 'UHD' }, { id: '2560x1080', w: 2560, h: 1080, label: 'Scope' }, { id: '1080x1920', w: 1080, h: 1920, label: 'Vertical' }, { id: '1080x1080', w: 1080, h: 1080, label: 'Square' }
]
import { FITS } from "./timeline-fits.js";
const RATES = [[24000, 1001, '23.976'], [24, 1, '24'], [25, 1, '25'], [30000, 1001, '29.97'], [30, 1, '30'], [48, 1, '48'], [50, 1, '50'], [60, 1, '60']]
const SPEEDS = [25, 50, 200, 400]
const SAMPLING = [['flow', 'Optical flow'], ['ai', 'AI frames (RIFE)'], ['blend', 'Frame blend'], ['nearest', 'Nearest frame']]
const KINDS = [['dissolve', 'Dissolve'], ['dip_black', 'Dip to black'], ['dip_white', 'Dip to white']]
const KIND_WORD = Object.fromEntries(KINDS)

const activeOf = state => (state ? state.timelines.find(t => t.id === state.active) || state.timelines[0] : null)
const rawItem = (state, id) => { const tl = activeOf(state); return tl ? tl.tracks.flatMap(t => t.items || []).find(i => i.id === id) || null : null }

/** The alignment a new transition of `d` frames can take at the cut after `left` (centre first), or null. */
function transitionFit(state, left, d) {
  const tl = activeOf(state)
  const story = tl && tl.tracks.find(t => t.role === 'storyline')
  const k = story ? story.items.findIndex(i => i.id === left) : -1
  if (k < 0 || k + 1 >= story.items.length || story.items[k].type !== 'clip' || story.items[k + 1].type !== 'clip') return null
  const after = handles(story.items[k], tl.rate)[1], before = handles(story.items[k + 1], tl.rate)[0]
  for (const alignment of ['center', 'end', 'start']) {
    const [b, a] = transitionSplit({ duration_frames: d, alignment })
    if (after >= a && before >= b) return { alignment, right: story.items[k + 1] }
  }
  return { alignment: null, right: story.items[k + 1] }
}

/** The clip menu's Speed and Transition items of one picture clip (`state` = the document state). */
function proMenuItems(model, state, clip, playhead) {
  const items = []
  if (!clip || clip.sound) return items
  const raw = rawItem(state, clip.id)
  if (!raw) return items
  const track = model.tracks.find(t => t.items.some(i => i.id === clip.id))
  const r = clip.retime
  if (!clip.still) {
    items.push({ head: r ? `Speed · ${speedText(r)}` : 'Speed' })
    const pct = r && !r.freeze ? Math.round((r.speed.num * 100) / r.speed.den) : 100
    for (const p of SPEEDS) items.push({ id: 'speed:' + p, label: `${p} %`, hint: pct === p ? 'On' : '', why: r && r.freeze ? 'A freeze frame has no speed' : '', run: 'pro', ops: [{ op: 'set_retime', clip: clip.id, percent: p }], text: `Speed ${clip.label} ${p} %` })
    if (r && !r.freeze) items.push({ id: 'speed:100', label: 'Normal speed', run: 'pro', ops: [{ op: 'set_retime', clip: clip.id, percent: 100, reverse: false }], text: `Speed ${clip.label} 100 %` })
    if (!(r && r.freeze)) items.push({ id: 'reverse', label: r && r.reverse ? 'Play forward' : 'Reverse', run: 'pro', ops: [{ op: 'set_retime', clip: clip.id, reverse: !(r && r.reverse) }], text: `${r && r.reverse ? 'Forward' : 'Reverse'} ${clip.label}` })
    if (r && !r.freeze) for (const [id, word] of SAMPLING) items.push({ id: 'sampling:' + id, label: word, hint: r.sampling === id ? 'On' : '', run: 'pro', ops: [{ op: 'set_retime', clip: clip.id, sampling: id }], text: `${clip.label}: ${word}` })
    const inside = clip.start <= playhead && playhead < clip.end
    const second = Math.max(1, Math.round(model.rate.num / model.rate.den))
    items.push({ id: 'freeze', label: 'Freeze frame at playhead', hint: '1 s', why: track && track.role !== 'storyline' ? 'Freeze frames are held on V1' : inside ? '' : 'Playhead outside the clip', run: 'pro', ops: [{ op: 'freeze_frame', clip: clip.id, at_frame: playhead, duration_frames: second }], text: `Freeze ${clip.label} at ${formatTimecode(model.startTc + playhead, model.rate)}` })
    items.push({ sep: true })
  }
  // The clip's own sound in the cut (set_audio); a retimed clip's sound stays off (not retimed yet).
  if (!clip.still && clip.hasAudio) {
    const on = raw.audio === 'on'
    items.push({ id: 'audio', label: on ? 'Own sound: on' : 'Own sound: off', hint: on ? 'Turn off' : 'Turn on', why: r && !soundFollows(raw) ? 'Sound follows one speed of 50–200 % forward only' : '', run: 'pro', ops: [{ op: 'set_audio', clip: clip.id, audio: on ? 'off' : 'on' }], text: `${clip.label} own sound ${on ? 'off' : 'on'}` })
    items.push({ sep: true })
  }
  if (track && track.role === 'storyline') {
    const existing = model.transitions.find(t => t.left === clip.id)
    const d = Math.max(2, Math.round((model.rate.num / model.rate.den) / 2))
    if (existing) {
      items.push({ head: `Transition · ${KIND_WORD[existing.kind]} ${existing.duration} f` })
      for (const [id, word] of KINDS) if (id !== existing.kind) items.push({ id: 'tkind:' + id, label: word, run: 'pro', ops: [{ op: 'set_transition', id: existing.id, kind: id }], text: `${word} after ${clip.label}` })
      items.push({ id: 'tremove', label: 'Remove transition', run: 'pro', danger: true, ops: [{ op: 'remove_transition', id: existing.id }], text: `Remove transition after ${clip.label}` })
    } else {
      const fit = transitionFit(state, clip.id, d)
      items.push({ head: `Transition to next · ${d} f` })
      const why = !fit ? 'No clip right after it on V1' : !fit.alignment ? 'No spare frames at this cut' : ''
      for (const [id, word] of KINDS) items.push({ id: 'trans:' + id, label: word, hint: fit && fit.alignment && fit.alignment !== 'center' ? (fit.alignment === 'end' ? 'Ends at cut' : 'Starts at cut') : '', why, run: 'pro', ops: fit && fit.alignment ? [{ op: 'add_transition', left: clip.id, kind: id, duration_frames: d, alignment: fit.alignment }] : [], text: `${word} ${clip.label} → ${fit && fit.right ? fit.right.label || 'next' : 'next'}` })
    }
    items.push({ sep: true })
  }
  return items
}

/** Kept revisions of the project's timeline: [{ revision, label, by, updated_at }], newest first. */
function useRevisions(project, revision, open) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    if (!open) return undefined
    const projectRef = musicProjectRef(project)
    if (!projectRef) { setRows([]); return undefined }
    let live = true
    rest('/projects/timeline/revisions', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 30_000 })
      .then(out => { if (live) setRows(out && Array.isArray(out.revisions) ? [...out.revisions].sort((a, b) => b.revision - a.revision) : []) }, () => { if (live) setRows([]) })
    return () => { live = false }
  }, [open, revision, project && project.project_id])
  return rows
}

function NameField({ value, label, testid, onCommit }) {
  const [draft, setDraft] = useState(null)
  const done = () => { const v = (draft === null ? value : draft).trim(); setDraft(null); if (v && v !== value) onCommit(v) }
  return jsx('input', { type: 'text', className: 'tlc-input', 'aria-label': label, 'data-testid': testid, value: draft === null ? value : draft, maxLength: 80,
    onChange: e => setDraft(e.target.value), onBlur: done, onKeyDown: e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } if (e.key === 'Escape') { e.preventDefault(); setDraft(null); e.currentTarget.blur() } } })
}

/** The Cut sheet: which cut, its format and rate, its markers, its kept revisions. */
function CutSheet({ project, doc, model, state, edit, playhead, onSeek, onClose }) {
  const rootRef = useRef(null)
  const revisions = useRevisions(project, doc ? doc.revision : 0, true)
  useEffect(() => {
    const key = event => { if (event.key === 'Escape' && !(event.target && event.target.tagName === 'INPUT')) { event.preventDefault(); event.stopPropagation(); onClose() } }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])
  const run = (ops, label) => void edit.commit(ops, label)
  const cuts = state ? state.timelines : []
  const fmt = model.format
  const size = SIZES.find(s => s.w === fmt.width && s.h === fmt.height)
  const rate = RATES.find(([n, d]) => n === model.rate.num && d === model.rate.den)
  const filled = model.clipCount > 0 || Boolean(model.music && !model.music.empty)
  const nextName = () => { let n = cuts.length + 1; while (cuts.some(t => t.name === `Cut ${n}`)) n += 1; return `Cut ${n}` }
  const row = (label, control, key) => jsxs('div', { className: 'tld-row', children: [jsx('span', { className: 'tld-lbl', children: label }, 'l'), jsx('div', { className: 'tld-ctl', children: control }, 'c')] }, key)
  return jsxs('div', { ref: rootRef, className: 'tld tlc', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Cut', 'data-testid': 'tl-cut', children: [
    jsxs('div', { className: 'tld-head', children: [jsx('h2', { children: 'Cut' }, 't'), jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Close', title: 'Close (Esc)', 'data-testid': 'tl-cut-close', onClick: onClose }, 'x')] }, 'h'),
    row('Cut', jsxs('div', { className: 'tld-inline', children: [
      jsx('select', { className: 'fw-select tlc-grow', 'aria-label': 'Active cut', 'data-testid': 'tl-cut-pick', value: model.id, onChange: e => run([{ op: 'set_active', id: e.target.value }], `Show ${(cuts.find(t => t.id === e.target.value) || {}).name || 'cut'}`),
        children: cuts.map(t => jsx('option', { value: t.id, children: t.name }, t.id)) }, 's'),
      jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-cut-new', title: 'A new empty cut (it becomes the one on screen)', onClick: () => { const name = nextName(); run([{ op: 'add_timeline', name, rate: { num: model.rate.num, den: model.rate.den } }], `New cut ${name}`) }, children: 'New' }, 'n'),
      jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-cut-duplicate', title: 'Duplicate cut', onClick: () => run([{ op: 'duplicate_timeline', name: `${model.name} copy` }], `Duplicate ${model.name}`), children: 'Duplicate' }, 'd')
    ] }), 'c'),
    row('Name', jsx(NameField, { value: model.name, label: 'Cut name', testid: 'tl-cut-name', onCommit: name => run([{ op: 'rename_timeline', name }], `Rename cut to ${name}`) }), 'nm'),
    row('Size', jsxs('div', { className: 'tld-inline', children: [
      jsx(FwSeg, { label: 'Size', testid: 'tl-cut-size', options: SIZES.map(s => ({ id: s.id, label: s.label, title: `${s.w}×${s.h}`, attrs: { className: 'fw-seg-b', 'data-size': s.id } })), value: size ? size.id : '', onChange: id => { const s = SIZES.find(x => x.id === id); run([{ op: 'set_format', width: s.w, height: s.h }], `Format ${s.w}×${s.h}`) } }),
    ] }), 'sz'),
    row('Custom', jsxs('div', { className: 'tld-inline', children: [
      jsx(FwNumber, { label: 'Width', prefix: 'W', value: fmt.width, min: 16, max: 8192, step: 2, integer: true, steppers: false, testid: 'tl-cut-w', onCommit: w => { if (w % 2 === 0 && w !== fmt.width) run([{ op: 'set_format', width: w }], `Format ${w}×${fmt.height}`) } }, 'w'),
      jsx(FwNumber, { label: 'Height', prefix: 'H', value: fmt.height, min: 16, max: 8192, step: 2, integer: true, steppers: false, testid: 'tl-cut-h', onCommit: h => { if (h % 2 === 0 && h !== fmt.height) run([{ op: 'set_format', height: h }], `Format ${fmt.width}×${h}`) } }, 'h'),
      jsx('span', { className: 'tld-val', children: 'even numbers' }, 'v')
    ] }), 'cs'),
    row('Fit', jsx(FwSeg, { label: 'Fit', testid: 'tl-cut-fit', options: FITS.map(f => ({ id: f.id, label: f.label, title: f.title, attrs: { className: 'fw-seg-b', 'data-fit': f.id } })), value: fmt.fit, onChange: fit => run([{ op: 'set_format', fit }], `Fit ${fit}`) }), 'ft'),
    row('Rate', jsx(FwSeg, { label: 'Frame rate', testid: 'tl-cut-rate', options: RATES.map(([n, d, word]) => ({ id: `${n}/${d}`, label: word, disabled: filled && !(n === model.rate.num && d === model.rate.den), title: filled ? 'Rate fixed once clips are in' : `${word} fps`, attrs: { className: 'fw-seg-b', 'data-rate': `${n}/${d}` } })), value: rate ? `${rate[0]}/${rate[1]}` : '', onChange: id => { const [num, den] = id.split('/').map(Number); run([{ op: 'set_format', rate: { num, den } }], `Rate ${id}`) } }), 'rt'),
    jsxs('div', { className: 'tlc-sec', children: [
      jsxs('div', { className: 'tlc-sech', children: [jsx('span', { children: `Markers · ${model.markers.length}` }, 't'), jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-marker-add', title: 'Marker at the playhead (M)', onClick: () => run([{ op: 'add_marker', frame: playhead, by: 'artist' }], `Marker at ${formatTimecode(model.startTc + playhead, model.rate)}`), children: 'Add at playhead' }, 'a')] }, 'h'),
      jsx('ul', { className: 'tlc-list', 'data-testid': 'tl-markers', children: model.markers.length ? [...model.markers].sort((a, b) => a.frame - b.frame).map(m => jsxs('li', { className: 'tlc-li', 'data-marker': m.id, children: [
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-marker-go', title: 'Move the playhead to this marker', onClick: () => onSeek(m.frame), children: formatTimecode(model.startTc + m.frame, model.rate) }, 'g'),
        jsx(NameField, { value: m.name || '', label: 'Marker name', testid: 'tl-marker-name', onCommit: name => run([{ op: 'set_marker', id: m.id, name }], `Name marker ${name}`) }, 'n'),
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-marker-here', title: 'Move this marker to the playhead', disabled: m.frame === playhead, onClick: () => run([{ op: 'move_marker', id: m.id, frame: playhead }], `Move marker ${m.name || ''} to ${formatTimecode(model.startTc + playhead, model.rate)}`.replace('  ', ' ')), children: 'To playhead' }, 'h'),
        jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Remove marker', 'data-testid': 'tl-marker-remove', title: 'Remove this marker', onClick: () => run([{ op: 'remove_marker', id: m.id }], `Remove marker ${m.name || ''}`.trim()) }, 'x')
      ] }, m.id)) : jsx('li', { className: 'tlc-li tld-val', children: 'No markers: M adds one at the playhead' }, 'none') }, 'l')
    ] }, 'mk'),
    jsxs('div', { className: 'tlc-sec', children: [
      jsx('div', { className: 'tlc-sech', children: jsx('span', { children: 'Versions' }) }, 'h'),
      jsx('ul', { className: 'tlc-list tlc-revs', 'data-testid': 'tl-revisions', children: revisions === null ? jsx('li', { className: 'tlc-li tld-val', children: 'Reading…' }, 'r') : revisions.slice(0, 50).map(r => jsxs('li', { className: 'tlc-li', 'data-revision': String(r.revision), children: [
        jsx('span', { className: 'tlc-rev', children: String(r.revision) }, 'n'),
        jsx('span', { className: 'tld-val tlc-grow', title: `${r.label || 'Edit'} · ${r.by === 'hermes' ? 'Hermes' : 'You'} · ${r.updated_at || ''}`, children: `${r.label || 'Edit'} · ${r.by === 'hermes' ? 'Hermes' : 'You'}` }, 'l'),
        r.revision === (doc ? doc.revision : 0) ? jsx('span', { className: 'tld-val', children: 'On screen' }, 'c')
          : jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-revision-restore', title: `Bring this version back (${modChord('Z')} undoes it)`, onClick: () => void edit.restoreTo(r.revision, `Back to version ${r.revision}${r.label ? ': ' + r.label : ''}`), children: 'Restore' }, 'b')
      ] }, r.revision)) }, 'l')
    ] }, 'rv')
  ] })
}

/** The marker whose flag (±6 px of its frame) is at lane x, or null. */
function markerAt(model, view, x) {
  let best = null
  for (const m of model.markers) { const d = Math.abs((m.frame - view.start) * view.ppf - x); if (d <= 6 && (!best || d < best.d)) best = { m, d } }
  return best ? best.m : null
}

/** Drag a marker along the markers row: the readout follows; release sends move_marker (one undo step). */
function startMarkerDrag(ctx, event, marker, frameAt) {
  const target = event.currentTarget, x0 = event.clientX
  let moved = false, frame = marker.frame
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  const move = e => {
    if (!moved && Math.abs(e.clientX - x0) < 4) return
    moved = true; frame = frameAt(e.clientX)
    ctx.setDrag({ snap: frame, text: `Marker${marker.name ? ' ' + marker.name : ''} → ${formatTimecode(ctx.model.startTc + frame, ctx.model.rate)}` })
  }
  const up = () => {
    target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel)
    ctx.setDrag(null)
    if (moved && frame !== marker.frame) void ctx.edit.commit([{ op: 'move_marker', id: marker.id, frame }], `Move marker${marker.name ? ' ' + marker.name : ''} to ${formatTimecode(ctx.model.startTc + frame, ctx.model.rate)}`)
  }
  const cancel = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel); ctx.setDrag(null) }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
}

const PRO_CSS = `
.tld.tlc{position:absolute;right:12px;top:12px;z-index:6;display:flex;flex-direction:column;gap:8px;width:min(460px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;padding:12px 14px;box-sizing:border-box;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1)}
.tlc .tld-head{display:flex;align-items:center;justify-content:space-between}
.tlc .tld-head h2{margin:0;font-size:var(--fw-fs-title,.875rem);font-weight:600}
.tlc .tld-row{display:grid;grid-template-columns:64px minmax(0,1fr);align-items:center;gap:8px}
.tlc .tld-lbl{color:var(--fw-t3)}
.tlc .fw-seg button{font-size:var(--fw-fs,.75rem)}
.tlc .tld-ctl,.tlc .tld-inline{display:flex;align-items:center;gap:8px;min-width:0}
.tlc .tld-val{color:var(--fw-t2);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@container tlv (max-width:620px){.tld.tlc{right:6px;left:6px;width:auto}}
.tlc-grow{flex:1 1 auto;min-width:0}
.tlc .tld-inline>.fw-btn{flex:0 0 auto}
.tlc .fw-num{width:96px;flex:0 0 auto}
.tlc-input{flex:1 1 auto;min-width:0;block-size:var(--fw-ctl-h);box-sizing:border-box;padding:0 6px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);font:inherit}
.tlc-input:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:-1px}
.tlc-sec{display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--fw-line);padding-top:8px}
.tlc-sech{display:flex;align-items:center;justify-content:space-between;color:var(--fw-t2)}
.tlc-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;max-height:180px;overflow:auto}
.tlc-li{display:flex;align-items:center;gap:6px;min-width:0}
.tlc-rev{min-width:28px;color:var(--fw-t3);text-align:right}
`

export { CutSheet, PRO_CSS, markerAt, proMenuItems, startMarkerDrag, transitionFit }
