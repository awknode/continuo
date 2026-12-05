// Edit keys of the Timeline (BUILD-SPEC §4, P8). Pure: an event -> an intent, an intent
// -> the ops it sends. The module executes them through the edit session, so a key and
// a drag send the same verbs (and an agent can send them too, R-parity).
//   Ctrl+Z undo · Ctrl+Shift+Z / Ctrl+Y redo
//   [ / ] select the head / tail of the selected clip
//   Alt+← / Alt+→ trim the selected edge, or roll the selected cut, 1 f (Shift: 5 f)
//   Ctrl+Alt+← / → slip the selected clip 1 f (Shift: 5 f)
//   Q / W ripple-trim the previous / next edit to the playhead (Premiere, filmcraft)
//   M marker at the playhead · N snapping on/off · Z zoom to the selection
//   Ctrl+Shift+K razor at the playhead on every unlocked track (Premiere's "Add Edit to All Tracks"). Lane w11-cut
//   item 3 (M-101): Ctrl+K is Hermes' command palette and Ctrl+B (Resolve) Hermes' sidebar (apps/desktop
//   lib/keybinds/actions.ts: nav.commandPalette mod+k, view.toggleSidebar mod+b): neither may reach the page.
//   Shift+Delete delete and close the gap · Delete lift (leave a gap on V1; V2 has gaps anyway)
//   Ctrl+A select every clip · Esc clears (module)
//   ; lift IN–OUT · ' extract IN–OUT (ripple); Delete / Shift+Delete do the same with no clip selected
//   Ctrl+C / Ctrl+V copy the selected clips / paste at the playhead · F match frame (lane w3-cut)
//   A Select · B Blade · T Trim · Y Slip · U Slide (the tool row)
import { formatTimecode, itemAt, storylineCuts, storylineOf } from "./timeline-model.js";
import { editLabel, nameOf, signed } from "./timeline-hit.js";
import { rangeOps } from "./timeline-cut-edit.js";

// The razor's chord as menus and tooltips print it (one source: the key handler above reads the same chord).
const RAZOR_KEY = 'Ctrl+Shift+K'

// The tool row's tools and their keys (Resolve: A select, B blade, T trim; Premiere: Y slip, U slide).
const TOOL_KEYS = { a: 'select', b: 'blade', t: 'trim', y: 'slip', u: 'slide' }

/** A keydown -> an intent, or null when the key is not an edit key. */
function editIntent(event) {
  const k = event.key, ctrl = event.ctrlKey || event.metaKey
  const lower = typeof k === 'string' ? k.toLowerCase() : ''
  if (ctrl && !event.altKey) {
    if (lower === 'z') return { type: event.shiftKey ? 'redo' : 'undo' }
    if (lower === 'y' && !event.shiftKey) return { type: 'redo' }
    if (lower === 'k' && event.shiftKey) return { type: 'razor' }
    if (lower === 'k') return null
    if (lower === 'a' && !event.shiftKey) return { type: 'selectAll' }
    if (lower === 'c' && !event.shiftKey) return { type: 'copy' }
    if (lower === 'v' && !event.shiftKey) return { type: 'paste' }
    return null
  }
  if (event.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) {
    const delta = (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 5 : 1)
    return ctrl ? { type: 'slip', delta } : { type: 'nudge', delta }
  }
  if (ctrl || event.altKey) return null
  if (k === 'Delete' || k === 'Backspace') return { type: 'delete', ripple: event.shiftKey }
  if (k === ';') return { type: 'range', ripple: false }
  if (k === "'") return { type: 'range', ripple: true }
  if (k === '[' || k === ']') return { type: 'edge', edge: k === '[' ? 'in' : 'out' }
  if (event.shiftKey) return null
  if (lower === 'q') return { type: 'trimToPlayhead', side: 'previous' }
  if (lower === 'w') return { type: 'trimToPlayhead', side: 'next' }
  if (lower === 'm') return { type: 'marker' }
  if (lower === 'n') return { type: 'snap' }
  if (lower === 'z') return { type: 'zoomSelection' }
  if (lower === 'f') return { type: 'match' }
  if (TOOL_KEYS[lower]) return { type: 'tool', tool: TOOL_KEYS[lower] }
  return null
}

function clipById(model, id) {
  for (const t of model.tracks) for (const c of t.items) if (c.type === 'clip' && c.id === id) return { track: t, item: c }
  return null
}

/** The clip ids of a selection (one clip, an edge's clip, or a multi-selection). */
function selectedIds(selection) {
  if (!selection) return []
  if (selection.kind === 'clips') return [...selection.ids]
  if (selection.kind === 'clip' || selection.kind === 'edge') return [selection.id]
  return []
}

/** The hit-like target of the selection (same shape timeline-hit.js returns), or null. */
function selectionTarget(model, selection) {
  if (!model || !selection) return null
  if (selection.kind === 'clips') return selection.ids.length === 1 ? selectionTarget(model, { kind: 'clip', id: selection.ids[0] }) : null
  if (selection.kind === 'cut') {
    const cut = storylineCuts(model).find(c => c.frame === selection.frame)
    return cut ? { kind: 'cut', track: storylineOf(model), left: cut.before, right: cut.after, frame: cut.frame } : null
  }
  const found = clipById(model, selection.id)
  if (!found) return null
  if (selection.kind === 'edge') return { kind: 'edge', track: found.track, item: found.item, edge: selection.edge }
  return { kind: 'body', track: found.track, item: found.item }
}

/**
 * The ops of an intent: { ops, label, hit? } to send, { refuse } to say why not, or
 * { local } for a view-only intent the module handles itself.
 */
function intentOps(intent, { model, selection, playhead, rate, marks = null, linked = true }) {
  if (!model) return { refuse: '' }
  // Lift / Extract of IN–OUT: ; and ', or Delete / Shift+Delete while no clip is selected and a mark is set.
  const marked = marks && (marks.in !== null || marks.out !== null)
  if (intent.type === 'range' || (intent.type === 'delete' && marked && !selectedIds(selection).length)) return rangeOps(model, marks, intent.ripple, { linked })
  const target = selectionTarget(model, selection)
  if (intent.type === 'nudge') {
    if (!target || target.kind === 'body') return { refuse: 'No edge or cut selected ([ or ])' }
    const op = target.kind === 'cut' ? { op: 'roll', left: target.left.id, right: target.right.id, delta: intent.delta } : { op: 'trim', clip: target.item.id, edge: target.edge, delta: intent.delta }
    return { ops: [op], label: editLabel(target, op), hit: target }
  }
  if (intent.type === 'slip') {
    if (!target || !target.item || target.item.type !== 'clip') return { refuse: 'No clip selected' }
    const op = { op: 'slip', clip: target.item.id, delta: intent.delta }
    return { ops: [op], label: `Slip ${nameOf(target.item)} ${signed(intent.delta)} f`, hit: target }
  }
  if (intent.type === 'trimToPlayhead') {
    const story = storylineOf(model)
    const item = itemAt(story, playhead)
    if (!item || item.type !== 'clip') return { refuse: 'The playhead is not on a clip of V1' }
    if (intent.side === 'previous') {
      const delta = playhead - item.start
      if (!delta) return { refuse: '' }
      const op = { op: 'trim', clip: item.id, edge: 'in', delta }
      return { ops: [op], label: `Trim ${nameOf(item)} start to the playhead ${signed(delta)} f`, seek: item.start }
    }
    const delta = playhead - item.end
    if (!delta) return { refuse: '' }
    const op = { op: 'trim', clip: item.id, edge: 'out', delta }
    return { ops: [op], label: `Trim ${nameOf(item)} end to the playhead ${signed(delta)} f`, seek: playhead }
  }
  if (intent.type === 'razor') {
    // Every unlocked picture track with a clip under the playhead is cut there (the agent's split).
    const under = model.tracks.filter(t => !t.locked).map(t => itemAt(t, playhead)).filter(i => i && i.type === 'clip' && i.start < playhead)
    if (!under.length) return { refuse: 'No clip to cut at the playhead' }
    return { ops: [{ op: 'split', at_frame: playhead }], label: `Cut ${under.map(nameOf).join(', ')} at ${formatTimecode(model.startTc + playhead, model.rate)}` }
  }
  if (intent.type === 'delete') {
    const ids = selectedIds(selection)
    if (!ids.length) return { refuse: 'No clip selected' }
    const names = ids.map(id => { const c = clipById(model, id); return c ? nameOf(c.item) : id })
    const locked = ids.map(id => clipById(model, id)).filter(c => c && c.track.locked)
    if (locked.length) return { refuse: `${locked[0].track.id} is locked` }
    return { ops: [{ op: 'delete', clips: ids, ripple: intent.ripple }], label: `${intent.ripple ? 'Delete and close gap' : 'Lift'}: ${names.join(', ')}`.slice(0, 120), clear: true }
  }
  if (intent.type === 'marker') {
    return { ops: [{ op: 'add_marker', frame: playhead, by: 'artist' }], label: `Marker at ${formatTimecode(model.startTc + playhead, model.rate)}` }
  }
  return { local: intent.type }
}

export { RAZOR_KEY, TOOL_KEYS, clipById, editIntent, intentOps, selectedIds, selectionTarget }
