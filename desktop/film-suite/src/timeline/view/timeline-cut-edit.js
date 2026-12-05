// Cut-page edit commands (lane w3-cut item 1): Lift / Extract of IN–OUT, copy / paste of clips and
// Match frame. Pure: model / document in, ops (agent verbs) out, so a key, the clip menu and Hermes
// (continuo_timeline_apply lift_range / extract_range / insert / overwrite) send the same thing.
//   ; or Delete (no clip selected, IN or OUT set)        lift_range    - leaves a gap
//   ' or Shift+Delete (no clip selected, IN or OUT set)  extract_range - closes the hole (ripple)
//   Ctrl+C / Ctrl+V                                       copy the selected picture clips / paste at the playhead
//                                                         (V1: insert, ripple; V2: overwrite at the same offsets)
//   F                                                     Match frame: the clip under the playhead opens in the
//                                                         viewer's Source side at the frame the cut shows
import { formatTimecode, sourceFrameAt, storylineOf } from "./timeline-model.js";
import { clipUnderPlayhead } from "./timeline-readouts.js";

// The fields of a document clip a paste carries (timeline-place.js CLIP_FIELDS minus the id).
const SPEC_FIELDS = ['source', 'source_in_frame', 'duration_frames', 'source_rate', 'media_info', 'audio', 'enabled', 'label', 'note']

const tc = (model, f) => formatTimecode(model.startTc + f, model.rate)

/** IN–OUT as record frames [a, b) of the cut (OUT inclusive in the marks), or null. */
function markRange(model, marks) {
  if (!model || !marks || (marks.in === null && marks.out === null)) return null
  const a = marks.in === null ? 0 : marks.in
  const b = marks.out === null ? model.cutEnd : marks.out + 1
  return b > a ? { a, b } : null
}

/** Lift (ripple false) or Extract (ripple true) of IN–OUT on every unlocked track: { ops, label } or { refuse }. */
// `linked` false (the tool row's Linked off): only the unlocked picture tracks; on: the verb's default
// (every unlocked picture and sound track).
function rangeOps(model, marks, ripple, { linked = true } = {}) {
  const r = markRange(model, marks)
  if (!r) return { refuse: 'No IN and OUT (I, O)' }
  const pictures = model.tracks.filter(t => t.role !== 'sound' && !t.locked).map(t => t.id)
  const hasSound = model.tracks.some(t => t.role === 'sound')
  const op = { op: ripple ? 'extract_range' : 'lift_range', in_frame: r.a, out_frame: r.b, ...(!linked && hasSound ? { tracks: pictures } : {}) }
  return { ops: [op], label: `${ripple ? 'Extract' : 'Lift'} IN–OUT ${tc(model, r.a)}–${tc(model, r.b - 1)} (${r.b - r.a} f)`, clearMarks: ripple }
}

const activeTimeline = state => (state && Array.isArray(state.timelines) ? state.timelines.find(t => t.id === state.active) || state.timelines[0] : null)

// The clipboard of this window: picture clips with their track and offset from the first one.
let board = null

/** Copy the clips `ids` (picture clips only) from the document `state`: { count, text } or { refuse }. */
function copyClips(model, state, ids) {
  const timeline = activeTimeline(state)
  if (!model || !timeline || !ids.length) return { refuse: 'No clip selected' }
  const picked = []
  for (const track of model.tracks) {
    if (track.role === 'sound') continue
    for (const item of track.items) {
      if (item.type !== 'clip' || !ids.includes(item.id)) continue
      const raw = (timeline.tracks.find(t => t.id === track.id) || { items: [] }).items.find(i => i.id === item.id)
      if (!raw) continue
      if (raw.retime) return { refuse: `${item.label} changes speed: speed is not copied yet` }
      const spec = {}
      for (const k of SPEC_FIELDS) if (raw[k] !== undefined) spec[k] = JSON.parse(JSON.stringify(raw[k]))
      picked.push({ track: track.id, storyline: track.role === 'storyline', start: item.start, spec })
    }
  }
  if (!picked.length) return { refuse: 'Copy takes picture clips (V1, V2)' }
  picked.sort((x, y) => x.start - y.start)
  const first = picked[0].start
  board = picked.map(p => ({ ...p, offset: p.start - first }))
  return { count: board.length, text: `Copied ${board.length === 1 ? board[0].spec.label || 'clip' : board.length + ' clips'} · Ctrl+V pastes at the playhead` }
}

/** The ops of a paste at `playhead`: V1 clips inserted there in order, V2 clips overwritten at their offsets. */
function pasteOps(model, playhead) {
  if (!board || !board.length) return { refuse: 'Nothing copied (Ctrl+C copies the selected clips)' }
  const story = storylineOf(model)
  const end = story && story.items.length ? story.items[story.items.length - 1].end : 0
  const at = Math.max(0, Math.min(playhead, end))
  const ops = []
  const v1 = board.filter(p => p.storyline)
  // Insert at one frame pushes the earlier insert right: the last clip goes in first.
  for (const p of [...v1].reverse()) ops.push({ op: 'insert', clip: JSON.parse(JSON.stringify(p.spec)), at_frame: at, track: story ? story.id : 'V1' })
  for (const p of board.filter(x => !x.storyline)) {
    const track = model.tracks.find(t => t.id === p.track && t.role === 'overlay') || model.tracks.find(t => t.role === 'overlay')
    if (!track) continue
    ops.push({ op: 'overwrite', clip: JSON.parse(JSON.stringify(p.spec)), at_frame: playhead + p.offset, track: track.id })
  }
  if (!ops.length) return { refuse: 'No picture track to paste on' }
  const what = board.length === 1 ? board[0].spec.label || 'clip' : `${board.length} clips`
  return { ops, label: `Paste ${what} at ${tc(model, v1.length ? at : playhead)}`.slice(0, 120) }
}

const clipboardCount = () => (board ? board.length : 0)

/** Match frame: the clip under the playhead and the source frame shown there, or { refuse }. */
function matchFrame(model, playhead) {
  const clip = model ? clipUnderPlayhead(model, playhead) : null
  if (!clip) return { refuse: 'No clip at the playhead' }
  if (clip.offline) return { refuse: `${clip.label} is offline` }
  return { clip, frame: sourceFrameAt(clip, playhead, model.rate) }
}

export { clipboardCount, copyClips, markRange, matchFrame, pasteOps, rangeOps }
