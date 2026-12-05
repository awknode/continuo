// Timeline edit verbs, part 1: placement and cutting (append, insert, overwrite, split).
// Twin of backend/film-suite/dashboard/timeline/ops.py. Shape after storytold/filmcraft
// crates/edit/src/lib.rs (MIT OR Apache-2.0): overwrite :260, insert :278, split :309-341.

import { fail } from './timeline-schema.js'
import { toSrc, toRec } from './timeline-time.js'
import {
  allIds, bad, checkArgs, clipOf, clone, end, has, int, idList, isObj, moving, newId,
  sortOverlay, starts, storyline, timelineOf, trackOf, unlocked, itemTracks, isFree, pictureOf,
  retimed, shiftIn, shiftOut, splitRetimed,
} from './timeline-lookup.js'
import { splitLinked } from './timeline-audio-sync.js'
import { splitFrame } from './timeline-frame.js'

const CLIP_FIELDS = ['id', 'source', 'source_in_frame', 'duration_frames', 'source_rate', 'media_info', 'audio', 'enabled', 'label', 'note']

export function makeClip(state, timeline, spec, overlay, start, reserved) {
  if (!isObj(spec)) bad('clip must be an object')
  for (const key of Object.keys(spec)) if (!CLIP_FIELDS.includes(key)) bad(`clip: unknown field ${key}`)
  for (const key of ['source', 'media_info']) if (!has(spec, key)) bad(`clip: missing field ${key}`)
  const id = spec.id || newId(state, 'c', reserved)
  if (allIds(state).has(id) || reserved.has(id)) bad(`clip id ${id} is already used`)
  const item = {
    id, type: 'clip', duration_frames: 0,
    source: clone(spec.source),
    source_in_frame: has(spec, 'source_in_frame') ? spec.source_in_frame : 0,
    source_rate: clone(has(spec, 'source_rate') ? spec.source_rate : timeline.rate),
    media_info: clone(spec.media_info),
    audio: has(spec, 'audio') ? spec.audio : 'off',
    enabled: has(spec, 'enabled') ? spec.enabled : true,
    label: has(spec, 'label') ? spec.label : '',
    note: has(spec, 'note') ? spec.note : '',
    anchors: { in: null, out: null },
  }
  const rate = item.source_rate
  if (!isObj(item.media_info) || !Number.isInteger(item.source_in_frame) || !isObj(rate)
      || ['num', 'den'].some(k => !Number.isInteger(rate[k]) || rate[k] < 1)) bad('clip: media_info, source_in_frame or source_rate is invalid')
  if (has(spec, 'duration_frames')) item.duration_frames = spec.duration_frames
  else if (item.media_info.frames !== null && item.media_info.frames !== undefined && Number.isInteger(item.media_info.frames)) {
    item.duration_frames = toRec(item.media_info.frames - item.source_in_frame, item.source_rate, timeline.rate)
  } else bad('clip: a still needs duration_frames')
  if (overlay) item.record_start_frame = start
  return item
}

// Blade one item at record frame `at` (strictly inside). Returns the right part's id.
export function splitItem(state, timeline, track, index, at, reserved) {
  const item = track.items[index]
  const offset = at - starts(track)[index]
  const right = clone(item)
  right.id = newId(state, item.type === 'gap' ? 'g' : track.kind === 'audio' ? 'a' : 'c', reserved)
  reserved.add(right.id)
  right.duration_frames = item.duration_frames - offset
  item.duration_frames = offset
  if (item.type === 'clip') {
    if (item.frame) splitFrame(item, right, item.duration_frames + right.duration_frames) // lane w47-p3: both parts keep the original move (move.part)
    if (retimed(item)) splitRetimed(item, right, item.duration_frames + right.duration_frames, timeline.rate)
    else if (moving(item)) right.source_in_frame = item.source_in_frame + toSrc(offset, item.source_rate, timeline.rate)
    if (item.anchors !== undefined) {
      right.anchors = { in: null, out: item.anchors.out }
      item.anchors = { in: item.anchors.in, out: null }
    } else { // a sound clip: the left part keeps the fade in, the right part the fade out
      right.fade_in_frames = 0; item.fade_out_frames = 0
      item.fade_in_frames = Math.min(item.fade_in_frames, item.duration_frames)
      right.fade_out_frames = Math.min(right.fade_out_frames, right.duration_frames)
    }
    if (isFree(track)) {
      right.record_start_frame = at
      if (right.attach !== undefined && right.attach !== null) right.attach.offset_frames += offset
    }
  }
  track.items.splice(index + 1, 0, right)
  if (track.kind === 'video' && item.type === 'clip') splitLinked(state, timeline, item.id, right.id, reserved)
  return right.id
}

function place(state, args, append) {
  if (append) checkArgs(args, ['clip'], ['track', 'attach'])
  else checkArgs(args, ['clip', 'at_frame'], ['track', 'attach'])
  const timeline = timelineOf(state, args)
  const track = unlocked(trackOf(timeline, has(args, 'track') ? args.track : storyline(timeline).id))
  if (track.kind !== 'video') bad('clips go on a video track')
  const at = append ? end(track) : int(args.at_frame, 'at_frame', 0)
  const reserved = new Set()
  const result = { op: args.op }
  let clip
  if (track.role === 'storyline') {
    if (has(args, 'attach')) bad('attach is for overlay clips')
    if (at > end(track)) fail('out_of_range', `at_frame ${at} is past the end (${end(track)})`)
    const s = starts(track)
    let index = track.items.length
    for (let i = 0; i < s.length; i++) {
      const stop = s[i] + track.items[i].duration_frames
      if (s[i] === at) { index = i; break }
      if (s[i] < at && at < stop) { result.split = splitItem(state, timeline, track, i, at, reserved); index = i + 1; break }
    }
    clip = makeClip(state, timeline, args.clip, false, 0, reserved)
    track.items.splice(index, 0, clip)
  } else {
    clip = makeClip(state, timeline, args.clip, true, at, reserved)
    if (has(args, 'attach') && args.attach !== null) {
      const [targetTrack, targetIndex] = pictureOf(timeline, args.attach)
      if (targetTrack.role !== 'storyline') bad('attach names a storyline clip')
      clip.attach = { clip: args.attach, offset_frames: at - starts(targetTrack)[targetIndex] }
    }
    const stop = Number.isInteger(clip.duration_frames) ? at + clip.duration_frames : at
    for (const item of track.items) {
      if (item.record_start_frame < stop && at < item.record_start_frame + item.duration_frames) fail('overlap', `${clip.id} would overlap ${item.id} on ${track.id}`)
    }
    track.items.push(clip)
    sortOverlay(track)
  }
  result.created = [clip.id]
  return result
}

export const opAppend = (state, args) => place(state, args, true)
export const opInsert = (state, args) => place(state, args, false)

export function opOverwrite(state, args) {
  checkArgs(args, ['clip', 'at_frame'], ['track'])
  const timeline = timelineOf(state, args)
  const track = unlocked(trackOf(timeline, has(args, 'track') ? args.track : 'V2'))
  if (track.kind !== 'video' || track.role !== 'overlay') fail('not_on_storyline', 'overwrite places on an overlay track; the storyline is always rippled')
  const at = int(args.at_frame, 'at_frame', 0)
  const reserved = new Set()
  const clip = makeClip(state, timeline, args.clip, true, at, reserved)
  reserved.add(clip.id)
  const stop = at + int(clip.duration_frames, 'duration_frames', 1)
  const removed = []
  let index = 0
  while (index < track.items.length) {
    const item = track.items[index]
    const s = item.record_start_frame, e = s + item.duration_frames
    if (e <= at || s >= stop) { index++; continue }
    if (s >= at && e <= stop) { removed.push(item.id); track.items.splice(index, 1); continue }
    if (s < at && e > stop) { splitItem(state, timeline, track, index, stop, reserved); continue }
    if (s < at) { shiftOut(item, (at - s) - item.duration_frames, timeline.rate); item.anchors.out = null }
    else {
      const cut = stop - s
      shiftIn(item, cut, timeline.rate)
      item.record_start_frame = stop
      item.anchors.in = null
      if (item.attach !== undefined && item.attach !== null) item.attach.offset_frames += cut
    }
    index++
  }
  track.items.push(clip)
  sortOverlay(track)
  return { op: 'overwrite', created: [clip.id], removed }
}

export function opSplit(state, args) {
  checkArgs(args, ['at_frame'], ['tracks'])
  const timeline = timelineOf(state, args)
  const at = int(args.at_frame, 'at_frame', 1)
  const tracks = has(args, 'tracks') ? idList(args.tracks, 'tracks').map(t => unlocked(trackOf(timeline, t))) : itemTracks(timeline).filter(t => !t.locked)
  const created = []
  const reserved = new Set()
  for (const track of tracks) {
    if (track.kind !== 'video' && track.kind !== 'audio') bad('split cuts picture and sound tracks')
    const s = starts(track)
    for (let index = 0; index < track.items.length; index++) {
      const item = track.items[index]
      if (item.link !== undefined && item.link !== null) continue // a linked sound is cut with its picture
      if (item.type === 'clip' && s[index] < at && at < s[index] + item.duration_frames) {
        created.push(splitItem(state, timeline, track, index, at, reserved))
        break
      }
    }
  }
  if (!created.length) fail('nothing_to_split', `no clip runs across frame ${at}`)
  return { op: 'split', created }
}
