// Shared lookups for the timeline verbs. Twin of the helper block of
// backend/film-suite/dashboard/timeline/ops.py; keep the two in step (shared fixtures).

import { MAX_FRAME, clipSourceFrames, effectiveRate, fail, frozen, handles, isInt, reversedClip } from './timeline-schema.js'
import { toSrc } from './timeline-time.js'
import { shiftPart } from './timeline-frame.js'

export const INF = MAX_FRAME
export const has = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k)
export const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
export const clone = v => JSON.parse(JSON.stringify(v))
export const bad = message => fail('invalid_op', message)

export function checkArgs(args, required, optional = []) {
  const allowed = new Set([...required, ...optional, 'op', 'timeline'])
  for (const key of Object.keys(args)) if (!allowed.has(key)) bad(`${args.op}: unknown argument ${key}`)
  for (const key of required) if (!has(args, key)) bad(`${args.op}: missing argument ${key}`)
}

export function int(value, name, minimum = -INF, maximum = INF) {
  if (!isInt(value) || value < minimum || value > maximum) bad(`${name} must be an integer in ${minimum}..${maximum}`)
  return value
}

export function idList(value, name) {
  if (!Array.isArray(value) || !value.length || value.some(v => typeof v !== 'string') || new Set(value).size !== value.length) bad(`${name} must be a non-empty list of distinct ids`)
  return value
}

export const clamp = (value, lo, hi) => Math.max(lo, Math.min(value, Math.max(lo, hi)))

export function timelineOf(state, args) {
  const wanted = has(args, 'timeline') ? args.timeline : state.active
  const found = state.timelines.find(t => t.id === wanted)
  if (!found) fail('not_found', `timeline ${wanted} does not exist`)
  return found
}

export function trackOf(timeline, trackId) {
  const found = timeline.tracks.find(t => t.id === trackId)
  if (!found) fail('not_found', `track ${trackId} does not exist`)
  return found
}

export const videoTracks = timeline => timeline.tracks.filter(t => t.kind === 'video')
export const audioTracks = timeline => timeline.tracks.filter(t => t.kind === 'audio')
// Every track that holds items: pictures (V1, V2) and sound (A1-A3).
export const itemTracks = timeline => timeline.tracks.filter(t => t.kind === 'video' || t.kind === 'audio')
// Items at their own record frames (V2 and the sound tracks), not a magnetic storyline.
export const isFree = track => track.kind === 'audio' || track.role === 'overlay'
export const storyline = timeline => timeline.tracks.find(t => t.role === 'storyline')

export function unlocked(track) {
  if (track.locked) fail('locked', `track ${track.id} is locked`)
  return track
}

export function find(timeline, itemId) {
  for (const track of itemTracks(timeline)) {
    const index = track.items.findIndex(i => i.id === itemId)
    if (index >= 0) return [track, index]
  }
  return fail('not_found', `clip ${itemId} does not exist`)
}

export function clipOf(timeline, itemId) {
  const [track, index] = find(timeline, itemId)
  const item = track.items[index]
  if (item.type !== 'clip') bad(`${itemId} is a gap, not a clip`)
  return [track, index, item]
}

// A picture clip (V1/V2): the verbs only pictures have (swap, clip sound, markers).
export function pictureOf(timeline, itemId) {
  const found = clipOf(timeline, itemId)
  if (found[0].kind !== 'video') bad(`${itemId} is a sound clip; this verb is for picture clips`)
  return found
}

export function notLinked(item) {
  if (item.link !== undefined && item.link !== null) fail('linked', `${item.id} is the linked sound of ${item.link.clip}`)
}

export function starts(track) {
  if (isFree(track)) return track.items.map(i => i.record_start_frame)
  let at = 0
  return track.items.map(i => { const s = at; at += i.duration_frames; return s })
}

export function end(track) {
  if (!track.items.length) return 0
  const s = starts(track)
  return s[s.length - 1] + track.items[track.items.length - 1].duration_frames
}

export function allIds(state) {
  const ids = new Set(state.slots.map(s => s.id))
  for (const t of state.timelines) {
    ids.add(t.id)
    for (const m of t.markers) ids.add(m.id)
    for (const x of t.transitions || []) ids.add(x.id)
    for (const track of t.tracks) { ids.add(track.id); for (const i of track.items || []) ids.add(i.id) }
  }
  return ids
}

// Deterministic: one past the highest `<prefix><n>` in use (both twins).
export function newId(state, prefix, reserved = new Set()) {
  const pattern = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\d{1,9})$')
  let highest = 0
  for (const id of [...allIds(state), ...reserved]) {
    const m = pattern.exec(id)
    if (m) highest = Math.max(highest, Number(m[1]))
  }
  return `${prefix}${highest + 1}`
}

export const moving = item => item.type === 'clip' && item.media_info.frames !== null

// Record frames of media before the in point / after the out point (unbounded for stills, gaps, freezes).
export const head = (item, rate) => moving(item) ? handles(item, rate)[0] : INF
export const tail = (item, rate) => moving(item) ? handles(item, rate)[1] : INF

export const retimed = item => item.type === 'clip' && item.retime !== undefined && item.retime !== null

// After a retimed clip's `edge` moved (its duration is already new): the source end that edge shows
// follows, the other end stays. A forward clip's in edge shows its lowest source frame, a reversed
// clip's out edge does; a freeze keeps its one frame.
function edgeMoved(item, edge, oldDuration, rate) {
  if (!moving(item) || frozen(item)) return
  if ((edge === 'in') !== reversedClip(item)) {
    const high = item.source_in_frame + clipSourceFrames({ ...item, duration_frames: oldDuration }, rate)
    item.source_in_frame = high - clipSourceFrames(item, rate)
  }
}
// The in edge moved `applied` record frames later and the duration shrank by it.
export function shiftIn(item, applied, rate) {
  shiftPart(item, applied) // lane w47-p3: a part of a split move keeps its frames of the move
  if (retimed(item)) { item.duration_frames -= applied; edgeMoved(item, 'in', item.duration_frames + applied, rate); return }
  if (moving(item)) item.source_in_frame += toSrc(applied, item.source_rate, rate)
  item.duration_frames -= applied
}
// The out edge moved `applied` record frames later (the duration grew by it).
export function shiftOut(item, applied, rate) {
  item.duration_frames += applied
  if (retimed(item)) edgeMoved(item, 'out', item.duration_frames - applied, rate)
}
// Source ranges of the two parts of a retimed clip (durations already set).
export function splitRetimed(left, right, whole, rate) {
  if (frozen(left) || !moving(left)) return
  if (reversedClip(left)) {
    const high = left.source_in_frame + clipSourceFrames({ ...left, duration_frames: whole }, rate)
    left.source_in_frame = high - clipSourceFrames(left, rate)
  } else right.source_in_frame = left.source_in_frame + toSrc(left.duration_frames, effectiveRate(left), rate)
}

export function sortOverlay(track) {
  if (isFree(track)) track.items.sort((a, b) => a.record_start_frame - b.record_start_frame)
}
