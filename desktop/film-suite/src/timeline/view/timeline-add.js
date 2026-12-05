// "Add to cut" without drag (lane fs-t3c, item 2b-2). The Timeline opens Media in a pick-for-the-cut
// mode; Media, its lightbox and the selection bar send the picked Shoot takes and Image pictures here
// ($timelineCutRequest), and the Timeline places them with the agent's own verbs through
// /projects/timeline/apply: `append` at the end of V1, or `insert` at the playhead when the playhead
// is inside the cut. One request = one apply = one undo step; the new clips come back selected.
// Lane fs-t4: a file of the artist's folders goes in too ({ kind: 'media', path }): the Timeline first
// registers it (/projects/timeline/footage/add -> file:<sha256>, the path stays in the backend), then
// places it with the same verbs. A source may carry the source monitor's IN-OUT (in_frame / out_frame,
// source frames, both inclusive, at `rate`): only that range goes in.
import { atom, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { formatTimecode } from "./timeline-model.js";
import { toRec } from "../ops/timeline-time.js";
import { modChord } from "../../shared/util/constants.js";

// { sources: [{ kind: 'take' | 'picture' | 'media', ref?, path?, still?, label, in_frame?, out_frame?, rate? }],
//   where?: 'end' | 'playhead', n } — set by the page, read by the Timeline.
const $timelineCutRequest = atom(null)
// A picture is a still: it goes into the cut 3 s long (the artist trims it like any clip).
const STILL_SECONDS = 3
// The picked or dragged file of the artist's folders (Media "Your folders" tile, lightbox).
const FOOTAGE_DRAG = 'application/x-fs-footage'
// Why a job tile cannot go in (pick mode shows the disabled button with this reason).
const JOB_REASON = { running: 'Still running', queued: 'Waiting', failed: 'Failed — nothing to add' }

/** A file of the artist's folders as a cut source (registered by the Timeline before it is placed). */
function fileCutSource(file) {
  if (!file || typeof file.path !== 'string' || !file.path) return null
  if (file.kind !== 'video' && file.kind !== 'image' && file.kind !== 'audio') return null
  // A sound file (kind audio, once Media lists them) goes onto a sound track, not V1 (fs-a3).
  return { kind: 'media', path: file.path, still: file.kind === 'image', ...(file.kind === 'audio' ? { audio: true } : {}), label: String(file.label || file.name || '').slice(0, 80) }
}

/** Plain words for where an add lands (the pick bar): track name, position and the still length. */
function placeWords(place) {
  const where = place.where === 'playhead' ? `Inserts at the playhead on the picture track (${place.track})` : `Adds at the end of the picture track (${place.track})`
  return `${where} · a picture lands ${STILL_SECONDS} s long`
}

/** Where an add lands with the playhead at `playhead`: { where, frame?, title } (the button title says it). */
function cutPlace(model, playhead) {
  const story = model ? model.tracks.find(t => t.role === 'storyline') : null
  const id = story ? story.id : 'V1'
  if (model && model.clipCount && playhead > 0 && playhead < model.cutEnd) {
    return { where: 'playhead', frame: playhead, track: id, tc: formatTimecode(model.startTc + playhead, model.rate), title: `Add to cut: insert at the playhead ${formatTimecode(model.startTc + playhead, model.rate)} on ${id}` }
  }
  return { where: 'end', track: id, title: `Add to cut: append at the end of ${id}` }
}

/** Record frames of a source range (in..out inclusive, source frames at `rate`), floored, >= 1. */
function rangeFrames(source, model) {
  const rate = source.rate && source.rate.num > 0 && source.rate.den > 0 ? source.rate : null
  if (!rate || !model || !Number.isInteger(source.in_frame) || !Number.isInteger(source.out_frame) || source.out_frame < source.in_frame) return null
  return Math.max(1, toRec(source.out_frame - source.in_frame + 1, rate, model.rate))
}

/** The ops of one add: the sources in selection order, at the end of V1 or at the playhead. */
function addOps(model, sources, place) {
  const fps = model ? model.rate.num / model.rate.den : 24
  const still = Math.max(1, Math.round(STILL_SECONDS * fps))
  const clip = s => {
    const range = s.still || s.kind === 'picture' ? null : rangeFrames(s, model)
    return { source: { kind: s.kind, ref: s.ref }, label: s.label || '',
      ...(s.kind === 'picture' || s.still ? { duration_frames: still } : range ? { source_in_frame: s.in_frame, duration_frames: range } : {}) }
  }
  // Insert at one frame pushes the earlier insert right, so the last source goes in first.
  const ops = place.where === 'playhead'
    ? [...sources].reverse().map(s => ({ op: 'insert', clip: clip(s), at_frame: place.frame, track: place.track }))
    : sources.map(s => ({ op: 'append', clip: clip(s), track: place.track }))
  const what = sources.length === 1 ? sources[0].label || (sources[0].kind === 'picture' ? 'picture' : sources[0].kind === 'media' ? 'clip' : 'take') : `${sources.length} clips`
  const label = place.where === 'playhead' ? `Insert ${what} at ${formatTimecode(model.startTc + place.frame, model.rate)}` : `Add ${what} to the end of ${place.track}`
  const n = sources.length, clips = `${n} clip${n === 1 ? '' : 's'}`
  // The statement the Timeline bar shows after the add (never a button; Ctrl+Z is the undo).
  const note = place.where === 'playhead' ? `Inserted ${clips} at ${formatTimecode(model.startTc + place.frame, model.rate)} on ${place.track} · ${modChord('Z')} undoes` : `Added ${clips} to ${place.track} · ${modChord('Z')} undoes`
  return { ops, label: label.slice(0, 120), note }
}

/**
 * Files of the artist's folders -> registered sources (one /projects/timeline/footage/add for all).
 * `register(paths)` answers { footage: [{ref, name, rate, ...}], errors: [{index, code, message}] } in
 * request order. Answers { sources, refused } with the other sources untouched.
 */
async function registerFootage(sources, register) {
  const files = sources.filter(s => s.kind === 'media' && !s.ref && s.path)
  if (!files.length) return { sources, refused: [] }
  const answer = await register(files.map(s => s.path))
  const failed = new Map((answer && Array.isArray(answer.errors) ? answer.errors : []).map(e => [e.index, e]))
  const got = answer && Array.isArray(answer.footage) ? answer.footage : []
  let next = 0
  const done = new Map(), refused = []
  files.forEach((s, i) => {
    if (failed.has(i)) { refused.push({ source: s, message: failed.get(i).message || 'The file could not be added.' }); return }
    const f = got[next++]
    // Maintainer review: the backend's probe also names the clip's length; the Source side needs it before (or without) the
    // element's metadata, else its frame keys stop at frame 0 (W11Cut after p5d-med: the stream never reached readyState 1).
    if (f && /^file:[0-9a-f]{64}$/.test(f.ref)) done.set(s, { ...s, ref: f.ref, still: f.kind === 'still', rate: f.rate || s.rate || null, frames: Number.isInteger(f.frames) && f.frames > 0 ? f.frames : s.frames, path: undefined })
    else refused.push({ source: s, message: 'The file could not be added.' })
  })
  return { sources: sources.filter(s => !(s.kind === 'media' && !s.ref && s.path) || done.has(s)).map(s => done.get(s) || s), refused }
}

/** The clip ids an apply created (its per-op results), for the selection after the add. */
function createdIds(results) {
  return (Array.isArray(results) ? results : []).flatMap(r => (r && Array.isArray(r.created) ? r.created : []))
}

/**
 * The "Add to cut" action of one Media tile / the lightbox. `source` null = cannot go in: the button
 * stays (aria-disabled, never a silent nothing) and the reason shows in its title and, on hover or
 * focus, under it.
 */
function AddToCut({ source, reason = '', title, onAdd, testid = 'media-add-cut', className = '' }) {
  const off = !source
  // A sound file goes onto a sound track: the role is chosen right here (Dialogue / Music / Effects).
  if (source && source.audio) return jsxs('span', { className: cn('fsp-m-cutact fsp-m-cutrole', className), role: 'group', 'aria-label': 'Add to cut as', children: [
    jsx('span', { className: 'fsp-m-cutrole-t', children: 'Add to cut as' }, 't'),
    jsx('span', { className: 'fsp-m-cutrole-b', children: SOUND_ROLE_LIST.map(([role, word]) => jsx('button', { type: 'button', className: 'fsp-m-btn fsp-m-addcut fw-b', 'data-testid': testid, 'data-role': role,
      title: `Add to cut on the ${word} track at the playhead`,
      onClick: event => { event.stopPropagation(); onAdd([{ ...source, role }]) }, children: word }, role)) }, 'b')
  ] })
  return jsxs('span', { className: cn('fsp-m-cutact', className), children: [
    jsx('button', {
      type: 'button', className: 'fsp-m-btn fsp-m-addcut fw-b', 'data-testid': testid, 'aria-disabled': off ? 'true' : undefined,
      'aria-describedby': undefined, title: off ? reason : title, 'data-ref': source ? source.ref : undefined,
      onClick: event => { event.stopPropagation(); if (!off) onAdd([source]) }, children: 'Add to cut'
    }, 'b'),
    off ? jsx('span', { className: 'fsp-m-why', role: 'note', 'data-testid': testid + '-why', children: reason }, 'w') : null
  ] })
}

const SOUND_ROLE_LIST = [['dialogue', 'Dialogue'], ['music', 'Music'], ['effects', 'Effects']]

const ADD_CUT_CSS = `
.fsp-m-cutrole-t{color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem)}
.fsp-m-cutrole-b{display:grid;grid-template-columns:repeat(auto-fit,minmax(4.5rem,1fr));gap:4px}
.fsp-m-cutrole-b .fsp-m-addcut{flex:1 1 0;min-width:0;padding:0 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fsp-m-cutact{position:relative;display:flex;flex-direction:column;gap:4px;margin-top:4px}
.fsp-m-addcut{width:100%}
.fsp-m-addcut[aria-disabled=true]{opacity:.6;cursor:not-allowed}
.fsp-m-why{display:none;color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem);line-height:1.35;white-space:normal}
.fsp-m-addcut[aria-disabled=true]:hover+.fsp-m-why,.fsp-m-addcut[aria-disabled=true]:focus+.fsp-m-why{display:block}
.fsp-m-cutbar{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;flex:0 0 auto;min-width:0;padding:6px 12px;border-bottom:1px solid var(--fw-line);background:var(--fw-track);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem)}
.fsp-m-cutbar b{font-weight:600}
.fsp-m-cutbar .fsp-m-cutwhere{color:var(--ui-text-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fsp-m-btn.is-cut{background:var(--dt-primary-solid);border-color:var(--dt-primary-solid);color:var(--dt-primary-solid-foreground);font-weight:600}
.fsp-m-btn.is-cut:disabled{opacity:.55}
`

export { $timelineCutRequest, ADD_CUT_CSS, AddToCut, FOOTAGE_DRAG, JOB_REASON, STILL_SECONDS, addOps, createdIds, cutPlace, fileCutSource, placeWords, rangeFrames, registerFootage }
