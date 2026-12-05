// Range edits over IN-OUT and slide (lane w2-cutdel, Cut A: Resolve Cut style).
// Twin of backend/film-suite/dashboard/timeline/ops_cut.py; the shared fixtures
// tests/backend/fixtures/timeline/cut.json run against both.
//   lift_range {in_frame, out_frame, tracks?}    - [in, out) leaves the chosen tracks; V1 keeps a gap
//                                                  (none at the cut's end), V2/A1-A3 empty track time.
//   extract_range {in_frame, out_frame, tracks?} - the same, then the hole closes (ripple); with V1
//                                                  chosen the free markers ripple (inside: onto IN).
//   slide {clip, delta}                          - a V1 clip moves between its neighbours, keeping its
//                                                  source and length; the cut keeps its length.

import { fail } from './timeline-schema.js'
import {
  audioTracks, bad, checkArgs, clamp, end, has, head, idList, int, isFree, itemTracks, newId, notLinked, pictureOf,
  shiftIn, shiftOut, starts, storyline, tail, timelineOf, trackOf, unlocked, videoTracks,
} from './timeline-lookup.js'
import { splitItem } from './timeline-place.js'

const linked = item => item.link !== undefined && item.link !== null

function chosenTracks(timeline, args) {
  if (has(args, 'tracks')) {
    const tracks = idList(args.tracks, 'tracks').map(id => unlocked(trackOf(timeline, id)))
    for (const t of tracks) if (t.kind !== 'video' && t.kind !== 'audio') bad('a range edit cuts picture and sound tracks')
    return tracks
  }
  return itemTracks(timeline).filter(t => !t.locked)
}

function blade(state, timeline, track, at, reserved) {
  const s = starts(track)
  for (let index = 0; index < track.items.length; index++) {
    const item = track.items[index]
    if (linked(item)) continue // a linked sound is cut with its picture
    if (s[index] < at && at < s[index] + item.duration_frames) { splitItem(state, timeline, track, index, at, reserved); return }
  }
}

function pictureEdges(timeline) {
  const out = new Map()
  for (const track of videoTracks(timeline)) {
    const s = starts(track)
    track.items.forEach((item, i) => out.set(item.id, [s[i], s[i] + item.duration_frames]))
  }
  return out
}

function rangeEdit(state, args, ripple) {
  checkArgs(args, ['in_frame', 'out_frame'], ['tracks'])
  const timeline = timelineOf(state, args)
  const lo = int(args.in_frame, 'in_frame', 0)
  const hi = int(args.out_frame, 'out_frame', lo + 1)
  const tracks = chosenTracks(timeline, args)
  const story = storyline(timeline)
  const existing = new Set()
  for (const t of itemTracks(timeline)) for (const i of t.items) existing.add(i.id)
  const reserved = new Set(), removed = []
  let cutClip = false, cutAny = false
  for (const track of tracks) {
    const top = track === story ? Math.min(hi, end(track)) : hi
    if (lo >= top) continue
    blade(state, timeline, track, lo, reserved)
    blade(state, timeline, track, top, reserved)
    const kept = [], s = starts(track)
    let holeAt = null
    track.items.forEach((item, i) => {
      const start = s[i]
      if (lo <= start && start + item.duration_frames <= top && !linked(item)) {
        cutAny = true
        if (item.type === 'clip') { cutClip = true; if (existing.has(item.id)) removed.push(item.id) }
        if (holeAt === null) holeAt = kept.length
        return
      }
      if (ripple && isFree(track) && start >= top) item.record_start_frame -= hi - lo
      kept.push(item)
    })
    if (track === story && !ripple && holeAt !== null && holeAt < kept.length) {
      const gap = newId(state, 'g', reserved)
      reserved.add(gap)
      kept.splice(holeAt, 0, { id: gap, type: 'gap', duration_frames: top - lo })
    }
    track.items = kept
  }
  if (!(ripple ? cutAny : cutClip)) fail('nothing_in_range', `no clip lies in frames ${lo}..${hi - 1} of the chosen tracks`)
  // Items the range moved stay where it put them: re-anchor attached items, release orphans.
  const edges = pictureEdges(timeline)
  for (const track of tracks) {
    if (!isFree(track)) continue
    for (const item of track.items) {
      const attach = item.attach
      if (attach === undefined || attach === null) continue
      if (edges.has(attach.clip)) attach.offset_frames = item.record_start_frame - edges.get(attach.clip)[0]
      else item.attach = null
    }
  }
  if (ripple && tracks.includes(story)) {
    for (const marker of timeline.markers) {
      if (marker.attach_clip !== undefined && marker.attach_clip !== null) {
        if (edges.has(marker.attach_clip)) continue // an attached marker follows its clip (post-pass)
        marker.attach_clip = null
      }
      if (marker.frame >= hi) marker.frame -= hi - lo
      else if (marker.frame >= lo) marker.frame = lo
    }
  }
  const created = []
  for (const track of tracks) for (const item of track.items) if (item.type === 'clip' && !existing.has(item.id) && !linked(item)) created.push(item.id)
  return { op: args.op, removed, created, range: { in_frame: lo, out_frame: hi } }
}

export const opLiftRange = (state, args) => rangeEdit(state, args, false)
export const opExtractRange = (state, args) => rangeEdit(state, args, true)

export function opSlide(state, args, ctx) {
  checkArgs(args, ['clip', 'delta'])
  const timeline = timelineOf(state, args)
  const [track, index, item] = pictureOf(timeline, args.clip)
  if (track.role !== 'storyline') bad('slide moves a storyline clip (V1) between its neighbours')
  unlocked(track)
  if (index === 0 || index + 1 >= track.items.length) fail('not_adjacent', `${item.id} needs a neighbour on both sides to slide`)
  const left = track.items[index - 1], right = track.items[index + 1]
  notLinked(left); notLinked(right)
  const delta = int(args.delta, 'delta'), rate = timeline.rate
  const lo = Math.max(-(left.duration_frames - ctx.minFrames), -head(right, rate))
  const hi = Math.min(right.duration_frames - ctx.minFrames, tail(left, rate))
  const applied = clamp(delta, lo, hi)
  if (applied) for (const [n, edge] of [[left, 'out'], [right, 'in']]) if (n.type === 'clip') n.anchors[edge] = null
  shiftOut(left, applied, rate)
  shiftIn(right, applied, rate)
  return { op: 'slide', requested: delta, applied }
}

// Lane p6-cut (cut decision 13): the record frame where the last picture clip ends (0 without one).
export function pictureEnd(timeline) {
  let out = 0
  for (const track of videoTracks(timeline)) {
    const s = starts(track)
    track.items.forEach((item, i) => { if (item.type === 'clip') out = Math.max(out, s[i] + item.duration_frames) })
  }
  return out
}

// trim_to_picture {}: the song ends where the picture ends. Twin of ops_cut.py op_trim_to_picture.
export function opTrimToPicture(state, args) {
  checkArgs(args, [])
  const timeline = timelineOf(state, args)
  const stop = pictureEnd(timeline)
  const lane = timeline.tracks.find(t => t.kind === 'music')
  const legacy = Boolean(lane && lane.music !== null && lane.music !== undefined)
  const songs = audioTracks(timeline).filter(t => t.role === 'music').flatMap(track => track.items
    .filter(i => i.source.kind === 'media' && FILE_RE.test(i.source.ref)).map(item => [track, item]))
  if (!legacy && !songs.length) fail('no_music_lane', 'no song is placed on the timeline')
  if (stop === 0) fail('no_picture', 'the cut has no picture clip to trim the song to')
  const trimmed = [], removed = []
  let cut = 0
  if (legacy) {
    const music = lane.music
    const over = music.record_start_frame + music.duration_frames - stop
    if (over > 0) {
      if (music.record_start_frame >= stop) bad('the song starts after the picture ends')
      unlocked(lane)
      music.duration_frames -= over
      cut += over
      trimmed.push(lane.id)
    }
  }
  for (const [track, item] of songs) {
    const start = item.record_start_frame
    const over = start + item.duration_frames - stop
    if (over <= 0) continue
    unlocked(track)
    if (start >= stop) { track.items = track.items.filter(i => i !== item); removed.push(item.id); cut += item.duration_frames; continue }
    item.duration_frames -= over
    item.fade_in_frames = Math.min(item.fade_in_frames, item.duration_frames)
    item.fade_out_frames = Math.min(item.fade_out_frames, item.duration_frames - item.fade_in_frames)
    cut += over
    trimmed.push(item.id)
  }
  if (!cut) fail('nothing_to_trim', 'the song already ends with the picture')
  return { op: 'trim_to_picture', picture_end: stop, trimmed, removed, frames: cut }
}

const FILE_RE = /^file:[0-9a-f]{64}$/

export const CUT_OPS = { lift_range: opLiftRange, extract_range: opExtractRange, slide: opSlide, trim_to_picture: opTrimToPicture }
