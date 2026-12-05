// Readouts (timecode, frame number, what is selected, where a cut lands on the
// music) and the "Hermes did" line: every agent write to the timeline shows
// before -> after on the timeline itself, with Undo and Dismiss (P12).
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { rest } from "../../shared/api/runtime.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { UndoRedoPair } from "../../shared/ui/components/undo-redo.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { HermesMark } from "../../shared/ui/hermes-mark.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { atom } from "@hermes/plugin-sdk";
import { buildTimelineModel, cutLanding, describeChange, durationText, formatTimecode, speedText, storylineCuts } from "./timeline-model.js";
import { PHRASES, wordedLabel } from "../ops/timeline-words.js";
import { WholeText, lineForms } from "../../shared/ui/components/whole-text.js";

/** w17-pcut (CUT-120, DESIGN.md "Time in text"; Premiere's Out mark): the timecode of the LAST frame a span includes,
 *  `end` being the frame after it (the model's exclusive end). Every end on Cut and Deliver goes through here. */
/** w17-pcut (CUT-121): the docked Cut inspector's view state for Hermes ({ visible, docked }) and the agent's request
 *  ({ visible }); the Cut module runs a request through the same setter as its ✕, Ctrl+[ and bar button. */
const $cutInspector = atom({ visible: true, docked: false })
const $cutInspectorRequest = atom(null)

/** w17-pcut (CUT-124, maintainer decision): one clip count for Cut and Deliver: "clips" are picture clips, sounds
 *  and the song are named apart: "12 clips + song", "12 clips · 3 sounds + song", "song". */
function clipCountText(model) {
  if (!model) return ''
  const n = model.clipCount || 0, s = model.soundCount || 0, song = Boolean(model.music && !model.music.empty)
  const parts = [n || (!s && !song) ? `${n} clip${n === 1 ? '' : 's'}` : '', s ? `${s} sound${s === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')
  return song ? (parts ? `${parts} + song` : 'song') : parts
}

function lastFrameTc(model, end) {
  return formatTimecode(model.startTc + Math.max(0, Math.round(Number(end) || 0) - 1), model.rate)
}

/** w17-pcut (CUT-120): a length, written once per surface, frame-exact: "4 min 24 s 09 f", "2 s 12 f". */
function lengthText(frames, rate) {
  return durationText(frames, rate)
}

function selectionText(model, selection, music) {
  if (!selection) return ''
  if (selection.kind === 'clips') {
    if (selection.ids.length === 1) return selectionText(model, { kind: 'clip', id: selection.ids[0] }, music)
    let frames = 0
    for (const t of model.tracks) for (const c of t.items) if (c.type === 'clip' && selection.ids.includes(c.id)) frames += c.duration
    return `${selection.ids.length} clips · ${frames} f`
  }
  if (selection.kind === 'edge') {
    for (const t of model.tracks) for (const c of t.items) if (c.type === 'clip' && c.id === selection.id) {
      return `${c.label} ${selection.edge === 'in' ? 'start' : 'end'} · ${t.id} · ${c.duration} f · ${formatTimecode(model.startTc + (selection.edge === 'in' ? c.start : c.end), model.rate)}`
    }
    return ''
  }
  if (selection.kind === 'clip') {
    for (const t of model.tracks) for (const c of t.items) if (c.type === 'clip' && c.id === selection.id) {
      return `${c.label} · ${t.id} · ${c.duration} f · ${formatTimecode(model.startTc + c.start, model.rate)} – ${lastFrameTc(model, c.end)}${c.retime ? ' · ' + speedText(c.retime) : ''}${c.offline ? ' · Offline' : ''}`
    }
    return ''
  }
  const cut = storylineCuts(model).find(c => c.frame === selection.frame)
  if (!cut) return ''
  const name = i => (i.type === 'gap' ? 'gap' : i.label)
  const landing = music ? cutLanding(cut.frame, model.music, music.downbeats, model.fps) : null
  const tr = (model.transitions || []).find(t => t.cut === cut.frame)
  const trText = tr ? ` · ${({ dissolve: 'Dissolve', dip_black: 'Dip to black', dip_white: 'Dip to white' })[tr.kind]} ${tr.duration} f` : ''
  return `Cut ${name(cut.before)} → ${name(cut.after)} at ${formatTimecode(model.startTc + cut.frame, model.rate)}${trText}${landing ? ' · ' + landing.text : ''}`
}

/** The clip the monitor shows at `frame` (top picture track first), or null. */
function clipUnderPlayhead(model, frame) {
  const order = model.tracks.filter(t => t.role !== 'sound').sort((a, b) => (a.role === b.role ? 0 : a.role === 'overlay' ? -1 : 1))
  for (const t of order) {
    if (!t.enabled) continue
    for (const c of t.items) if (c.type === 'clip' && c.enabled && frame >= c.start && frame < c.end) return c
  }
  return null
}

function TimelineReadouts({ model, transport, selection, music, view, dragText = '', snapOn = true, onAdd = null, addTitle = '', onCut = null, cutOpen = false, onShowInspector = null, edit = null }) {
  void view
  const shown = clipUnderPlayhead(model, transport.frame)
  // The readout names the selection; when the monitor shows another clip it says so (D11).
  const base = selectionText(model, selection, music)
  const selId = selection && (selection.kind === 'clip' || selection.kind === 'edge') ? selection.id : null
  const sel = dragText || (base && selId && (!shown || shown.id !== selId) ? `Selected: ${base}` : base)
  const speed = transport.speed
  // w33-design GEM-201 points 1 + 2 (DESIGN.md Shared components): the page bar is the top row of the work column; the cut's
  // name (a selector) leads, Undo / Redo directly after it (the shared pair), then the readouts; the tool row stays above the lanes.
  const cutName = onCut ? jsxs('button', { type: 'button', className: 'fw-btn fw-btn-field tlv-cutname', 'data-testid': 'tl-cut-select', 'data-doc-title': '', 'aria-haspopup': 'dialog', 'aria-expanded': cutOpen, 'aria-label': `Cut: ${model.name}`, title: `${model.name} · ${model.format.width}×${model.format.height} · ${model.fps % 1 ? model.fps.toFixed(3) : model.fps} fps: cuts, format, markers, versions`, onClick: onCut, children: [
      jsx('span', { className: 'tlv-cutname-t', children: model.name }, 't'),
      jsx(FwIcon, { name: 'chev', className: 'tlv-cutname-chev' }, 'c')
    ] }, 'cut') : null
  const history = edit ? jsx(UndoRedoPair, { undo: { can: edit.canUndo, run: () => void edit.undo(), testid: 'tl-tool-undo' }, redo: { can: edit.canRedo, run: () => void edit.redo(), testid: 'tl-tool-redo' } }, 'undo') : null
  return jsxs('div', { className: 'tlv-bar', 'data-testid': 'tl-bar', children: [
    cutName, history,
    onAdd ? jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'tl-add-media', 'aria-label': 'Add from Media', title: addTitle, onClick: onAdd }, 'add') : null,
    jsx('span', { className: 'tlv-spacer' }, 'sp0'),
    // Lane p6-cut (CUT-099): the playhead's frame count carries its label (it is not a length).
    jsx('span', { className: 'tlv-frl', 'data-testid': 'tl-frame-label', 'aria-hidden': 'true', children: 'Frame' }, 'frl'),
    jsx('span', { className: 'tlv-fr', 'data-testid': 'tl-frame-no', 'aria-label': `Frame ${transport.frame}`, title: 'Frame number of the playhead from the start of the cut', children: `${transport.frame} f` }, 'fr'),
    speed ? jsx('span', { className: 'tlv-fr', 'data-testid': 'tl-speed', title: 'Playing (Space or K stops)', children: `${speed < 0 ? '◀︎' : '▶︎'} ×${Math.abs(speed)}` }, 'sp') : null,
    jsx('span', { className: 'tlv-sel', 'data-testid': 'tl-selection', 'data-drag': dragText ? '1' : '', title: sel || undefined, children: sel }, 'sel'),
    snapOn ? null : jsx('span', { className: 'tlv-fr', 'data-testid': 'tl-snap-off', title: 'Snapping is off (N turns it on)', children: 'Snap off' }, 'sn'),
    // Lane p5e-cut (cut decision 12): the one length readout, the timeline's end (last item on any track, as Resolve).
    jsx('span', { className: 'tlv-zoom', 'data-testid': 'tl-length', title: 'Length of the timeline (end of the last item on any track)', children: 'Length ' + durationText(model.length, model.rate) }, 'len'),
    // w17-pcut (CUT-121, Image's collapsed controls): with the inspector hidden, one ghost icon brings it back.
    onShowInspector ? jsx(FwButton, { variant: 'ghost', icon: 'sliders', 'data-testid': 'tl-insp-show', 'aria-label': 'Show the inspector', title: 'Show the inspector (Ctrl+[)', onClick: onShowInspector }, 'insp') : null,
  ] })
}

const timeOf = iso => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? new Date(t) : new Date() }
const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/**
 * Watches the document: a new revision written by Hermes becomes one entry
 * { before, after, label, lines, ids, at }. "Before" is the document this view last
 * showed, or (first read, or a skipped revision) the kept revision before it.
 */
function useHermesDid(project, doc, model, session) {
  const [entry, setEntry] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const prev = useRef(null)
  const projectId = project && project.project_id
  useEffect(() => { prev.current = null; setEntry(null); setError('') }, [projectId])
  useEffect(() => {
    if (!doc) return
    const before = prev.current
    prev.current = { revision: doc.revision, model, state: doc.state }
    if (before && before.revision === doc.revision) return
    if (doc.by !== 'hermes' || !doc.exists) { if (before && doc.revision !== before.revision && entry && doc.revision !== entry.after) setEntry(null); return }
    const show = (beforeModel, beforeState = null) => {
      // Lane w25-cutfix (CUT-183; Resolve: switching timelines is no edit): Hermes' cut switch (set_active) compares the
      // cut now shown with the SAME cut before the write, never with the cut shown before; a pure switch changes no clip.
      if (beforeModel && model && beforeModel.id !== model.id && beforeState && Array.isArray(beforeState.timelines) && beforeState.timelines.some(t => t && t.id === model.id)) {
        beforeModel = buildTimelineModel({ ...beforeState, active: model.id }, doc.sources) || beforeModel
      }
      const change = describeChange(beforeModel, model)
      setError('')
      // The apply route labels agent writes "Hermes: <phrases>"; the line already says Hermes. Lane w39-words: a label
      // stored before the phrase table ("Hermes: fit_to_fill, ...") reads in the same words.
      const label = wordedLabel(String(doc.label || '')).replace(/^Hermes:\s*/i, '') || 'changed the cut'
      setEntry({ before: doc.revision - 1, after: doc.revision, label, lines: change.lines, length: change.length, ids: change.ids, at: hhmm(timeOf(doc.updatedAt)) })
    }
    if (before && before.revision === doc.revision - 1) { show(before.model, before.state); return }
    if (doc.revision <= 1) { show(null); return }
    const projectRef = musicProjectRef(project)
    let live = true
    Promise.resolve(projectRef ? rest('/projects/timeline/revisions', { method: 'POST', body: { project_ref: projectRef, revision: doc.revision - 1 }, timeoutMs: 30_000 }) : null)
      .then(kept => { if (live) show(kept && kept.state ? buildTimelineModel(kept.state, doc.sources) : null, kept && kept.state) }, () => { if (live) show(null) })
    return () => { live = false }
  }, [doc])
  const undo = async () => {
    if (!entry || busy) return
    setBusy(true); setError('')
    // The same path as Ctrl+Z (the edit session): the kept revision before Hermes' write goes back.
    const out = await session.undoWrite(entry.before, entry.after, `Undo Hermes: ${entry.label}`)
    if (out.error) setError(out.error === 'Busy' ? 'Nothing was undone.' : out.error)
    else setEntry(null)
    setBusy(false)
  }
  const dismiss = () => { setEntry(null); setError('') }
  return { entry, busy, error, undo, dismiss }
}

function HermesDidLine({ entry, busy, error, onUndo, onDismiss, onShow = null }) {
  // Lane w39-words: the detail shows whole " · " segments only, as many as the measured width holds ("+N more" counts
  // the rest), never a value cut in the middle; Show change and the tooltip hold all of it.
  const segs = [...entry.lines.slice(0, 3), entry.lines.length > 3 ? `+${entry.lines.length - 3} more change${entry.lines.length - 3 === 1 ? '' : 's'}` : '', entry.length].filter(Boolean)
  // p14-sam (HER-050): the tooltip holds the whole line, its first line as shown ("Hermes HH:MM · label").
  const full = [`Hermes ${entry.at} · ${entry.label}`, ...entry.lines, entry.length].filter(Boolean).join('\n')
  return jsxs('div', { className: 'tlv-hermes', role: 'status', 'data-testid': 'tl-hermes', 'data-before': String(entry.before), 'data-after': String(entry.after), children: [
    // p14-sam (HER-050): Hermes' own mark (the Nous Girl), the same on every surface.
    jsx(HermesMark, { decorative: true, className: 'tlv-hmark' }, 'h'),
    segs.length ? jsx(WholeText, { className: 'tlv-htext', testid: 'tl-hermes-text', title: full, forms: lineForms(`Hermes ${entry.at} · `, entry.label, segs, PHRASES) }, 't')
      : jsx(WholeText, { className: 'tlv-htext', testid: 'tl-hermes-text', title: full, forms: lineForms(`Hermes ${entry.at} · `, entry.label, [], PHRASES) }, 't'),
    error ? jsx('span', { className: 'tlv-herr', 'data-testid': 'tl-hermes-error', title: error, children: 'Not undone' }, 'e') : null,
    onShow ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'tl-hermes-show', title: 'Show change', onClick: onShow, children: 'Show change' }, 's') : null,
    jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-hermes-undo', disabled: busy, title: 'Undo what Hermes changed (back to the cut before it)', onClick: onUndo, children: busy ? 'Undoing…' : 'Undo' }, 'u'),
    jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'tl-hermes-dismiss', 'aria-label': 'Dismiss', title: 'Dismiss', onClick: onDismiss }, 'x')
  ] })
}

/** One quiet line under the Hermes line when an artist edit was refused (conflict, locked ...). */
function EditNote({ note, onShow, onDismiss }) {
  return jsxs('div', { className: 'tlv-hermes tlv-note', role: 'status', 'data-testid': 'tl-edit-note', 'data-kind': note.kind, children: [
    jsx('span', { className: 'tlv-htext', title: note.text, children: note.text }, 't'),
    note.kind === 'conflict' ? jsx(FwButton, { variant: 'secondary', 'data-testid': 'tl-edit-note-show', title: 'Show the cut as it is now', onClick: onShow, children: 'Show change' }, 's') : null,
    jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'tl-edit-note-dismiss', 'aria-label': 'Dismiss', title: 'Dismiss', onClick: onDismiss }, 'x')
  ] })
}

export { $cutInspector, $cutInspectorRequest, EditNote, clipCountText, HermesDidLine, TimelineReadouts, clipUnderPlayhead, lastFrameTc, lengthText, selectionText, useHermesDid }
