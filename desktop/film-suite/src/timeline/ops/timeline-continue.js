// Continuation verb: place_with_parent (lane fs-obvb). Twin of
// backend/film-suite/dashboard/timeline/ops_continue.py; the shared fixtures
// tests/backend/fixtures/timeline/continue.json run against both.
//
// A MiniMax H3 continuation take (extend / prepend / bridge) joins its parent take at the
// source frames its .mctx header names (seams.exit / seams.entry):
//   extends  - the parent's out point moves to seams.exit, the take goes in right after it;
//   prepends - the parent's in point moves to seams.entry, the take goes in right before it;
//   bridges  - the first parent exits at seams.exit, the take plays whole, the second parent
//              (next) enters at seams.entry and moves to right after the take.
// One verb, one undo step, on the storyline. The take copies the parent's audio so the sound
// runs on across the join; the result names the record frame of every join.

import { fail, usedSourceFrames } from './timeline-schema.js'
import { toRec } from './timeline-time.js'
import { bad, checkArgs, has, int, isObj, moving, pictureOf, starts, timelineOf, unlocked } from './timeline-lookup.js'
import { makeClip } from './timeline-place.js'
import { shiftPart } from './timeline-frame.js'

const RELATIONS = ['extends', 'prepends', 'bridges']

function seam(seams, key) {
  if (!has(seams, key)) bad(`place_with_parent: seams.${key} is required for this relation`)
  return int(seams[key], `seams.${key}`, 0)
}

function storylineClip(timeline, id) {
  const [track, index, item] = pictureOf(timeline, id)
  if (track.role !== 'storyline') bad(`${id} is not on the storyline`)
  if (!moving(item)) bad(`${id} is a still; only a take has a continuation`)
  return [track, index, item]
}

const sourceOut = (item, rate) => item.source_in_frame + usedSourceFrames(item.duration_frames, item.source_rate, rate)

function exitAt(item, frame, rate) {
  if (!(item.source_in_frame < frame && frame <= item.media_info.frames)) {
    fail('out_of_range', `${item.id}: the join frame ${frame} is outside its frames ${item.source_in_frame + 1}..${item.media_info.frames}`)
  }
  const duration = toRec(frame - item.source_in_frame, item.source_rate, rate)
  if (duration < 1) fail('out_of_range', `${item.id} would be shorter than one frame`)
  if (duration !== item.duration_frames) item.anchors.out = null
  item.duration_frames = duration
}

function enterAt(item, frame, rate) {
  const out = sourceOut(item, rate)
  if (!(frame >= 0 && frame < out)) fail('out_of_range', `${item.id}: the join frame ${frame} is outside its frames 0..${out - 1}`)
  const duration = toRec(out - frame, item.source_rate, rate)
  if (duration < 1) fail('out_of_range', `${item.id} would be shorter than one frame`)
  if (frame !== item.source_in_frame) item.anchors.in = null
  shiftPart(item, item.duration_frames - duration) // lane w47-p3: the in edge moved inside a split move
  item.source_in_frame = frame
  item.duration_frames = duration
}

export function opPlaceWithParent(state, args) {
  checkArgs(args, ['clip', 'take', 'relation', 'seams'], ['next'])
  const timeline = timelineOf(state, args)
  const relation = args.relation
  if (!RELATIONS.includes(relation)) bad('relation must be extends, prepends or bridges')
  const seams = args.seams
  if (!isObj(seams) || Object.keys(seams).some(k => k !== 'exit' && k !== 'entry')) bad('seams is an object with exit and/or entry (source frames of the parent)')
  if (has(args, 'next') !== (relation === 'bridges')) bad('next (the second parent) is given for bridges only')
  const rate = timeline.rate
  const [track, index, parent] = storylineClip(timeline, args.clip)
  unlocked(track)
  const take = makeClip(state, timeline, args.take, false, 0, new Set())
  if (!moving(take)) bad('take: a continuation is a take with frames')
  take.audio = has(args.take, 'audio') ? args.take.audio : parent.audio
  if (relation === 'extends') {
    exitAt(parent, seam(seams, 'exit'), rate)
    track.items.splice(index + 1, 0, take)
  } else if (relation === 'prepends') {
    enterAt(parent, seam(seams, 'entry'), rate)
    track.items.splice(index, 0, take)
  } else {
    if (args.next === args.clip) bad('next is the second parent, not the first')
    const [, , second] = storylineClip(timeline, args.next)
    const exitFrame = seam(seams, 'exit'), entryFrame = seam(seams, 'entry')
    exitAt(parent, exitFrame, rate)
    enterAt(second, entryFrame, rate)
    track.items.splice(track.items.indexOf(second), 1)
    track.items.splice(track.items.indexOf(parent) + 1, 0, take, second)
  }
  const s = starts(track), at = new Map(track.items.map((item, i) => [item.id, s[i]]))
  const joins = relation === 'prepends' ? [at.get(parent.id)] : relation === 'extends' ? [at.get(take.id)] : [at.get(take.id), at.get(args.next)]
  return { op: 'place_with_parent', created: [take.id], joins }
}

export const CONTINUE_OPS = Object.freeze({ place_with_parent: opPlaceWithParent })
