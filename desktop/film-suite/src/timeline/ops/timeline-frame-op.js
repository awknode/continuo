// set_frame (lane w46-d, issue #4): one V1 picture clip's fit, zoom, position and a move over the
// whole clip. Twin of backend/film-suite/dashboard/timeline/ops_frame.py op_set_frame.

import { FITS, fail } from './timeline-schema.js'
import { bad, checkArgs, has, int, pictureOf, timelineOf, unlocked } from './timeline-lookup.js'
import { FRAME_EASES, NEUTRAL, SHIFT_MAX, ZOOM_MAX, ZOOM_MIN, rebaseFrame, tidyFrame } from './timeline-frame.js'

const shift = (value, name) => int(value, name, -SHIFT_MAX, SHIFT_MAX)

export function opSetFrame(state, args) {
  checkArgs(args, ['clip'], ['fit', 'zoom', 'x', 'y', 'move'])
  if (!['fit', 'zoom', 'x', 'y', 'move'].some(k => has(args, k))) bad('set_frame takes fit, zoom, x, y and/or move')
  const timeline = timelineOf(state, args)
  const [track, , item] = pictureOf(timeline, args.clip)
  if (track.role !== 'storyline') fail('not_framable', `${item.id} is on ${track.id}; framing is for picture clips on V1`)
  if (item.source.kind === 'cut') fail('not_framable', `${item.id} is a nested cut; it keeps the framing of its own clips`)
  unlocked(track)
  let frame = { ...(item.frame || NEUTRAL) }
  // lane w47-p3: a part of a split move becomes its own move when its zoom, position or move is edited
  if (['zoom', 'x', 'y', 'move'].some(k => has(args, k))) frame = { ...rebaseFrame(frame, item.duration_frames) }
  if (has(args, 'fit')) {
    if (args.fit === null) delete frame.fit
    else if (typeof args.fit !== 'string' || !FITS.includes(args.fit)) bad('fit must be ' + FITS.join(' | ') + ' or null')
    else frame.fit = args.fit
  }
  if (has(args, 'zoom')) frame.zoom = int(args.zoom, 'zoom', ZOOM_MIN, ZOOM_MAX)
  for (const key of ['x', 'y']) if (has(args, key)) frame[key] = shift(args[key], key)
  if (has(args, 'move')) {
    const move = args.move
    if (move === null) delete frame.move
    else {
      if (move === null || typeof move !== 'object' || Array.isArray(move) || Object.keys(move).some(k => !['zoom', 'x', 'y', 'ease'].includes(k))) bad('move must be {zoom?, x?, y?, ease?} or null')
      const old = frame.move || {}
      const pick = key => has(move, key) ? move[key] : has(old, key) ? old[key] : frame[key]
      const ease = has(move, 'ease') ? move.ease : has(old, 'ease') ? old.ease : 'smooth'
      if (typeof ease !== 'string' || !FRAME_EASES.includes(ease)) bad('move.ease must be ' + FRAME_EASES.join(' | '))
      frame.move = { zoom: int(pick('zoom'), 'move.zoom', ZOOM_MIN, ZOOM_MAX), x: shift(pick('x'), 'move.x'), y: shift(pick('y'), 'move.y'), ease }
    }
  }
  const ordered = {}
  for (const key of ['fit', 'zoom', 'x', 'y', 'move']) if (has(frame, key)) ordered[key] = frame[key]
  const tidy = tidyFrame(ordered)
  if (tidy === null) delete item.frame
  else item.frame = tidy
  return { op: 'set_frame', clip: item.id, frame: tidy === null ? null : { ...tidy } }
}

export const FRAME_OPS = { set_frame: opSetFrame }
