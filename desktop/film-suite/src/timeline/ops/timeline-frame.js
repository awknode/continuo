// Per-clip framing in Cut (lane w46-d, issue #4; move.part lane w47-p3): the pure rules. Twin of
// backend/film-suite/dashboard/timeline/ops_frame.py + frame_math.py (check_frame, value_at, split_frame); the shared
// fixture suite tests/backend/fixtures/timeline/frame.json runs against both.
// Imports only the schema (like timeline-nest.js): timeline-schema.js imports this module (checkFrame).
//
// frame {fit?, zoom (permille of the fitted size, 1000..8000), x, y (permille of the frame from its
// centre, -1000..1000), move? {zoom, x, y, ease linear|smooth}}: move is the value on the clip's last
// frame, the clip's own zoom/x/y the value on its first.

import { FITS, fail } from './timeline-schema.js'

export const ZOOM_MIN = 1000, ZOOM_MAX = 8000, SHIFT_MAX = 1000
export const FRAME_EASES = ['linear', 'smooth']
export const NEUTRAL = Object.freeze({ zoom: 1000, x: 0, y: 0 })
const PARTS = ['zoom', 'x', 'y']
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isInt = v => typeof v === 'number' && Number.isInteger(v)
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

function values(part, path) {
  if (!isInt(part.zoom) || part.zoom < ZOOM_MIN || part.zoom > ZOOM_MAX) return `${path}.zoom: must be an integer in ${ZOOM_MIN}..${ZOOM_MAX}`
  for (const key of ['x', 'y']) if (!isInt(part[key]) || part[key] < -SHIFT_MAX || part[key] > SHIFT_MAX) return `${path}.${key}: must be an integer in ${-SHIFT_MAX}..${SHIFT_MAX}`
  return null
}

// Why `value` is not a valid clip frame (null when it is); `duration` (the clip's frames, when given) bounds move.part.
export function checkFrame(value, path, duration) {
  if (!isObj(value)) return `${path}: must be an object`
  const keys = Object.keys(value)
  if (has(value, 'part') && !has(value, 'move')) return `${path}.part: a part belongs to a move, and this clip has no move`
  if (!PARTS.every(k => has(value, k)) || keys.some(k => !['fit', 'zoom', 'x', 'y', 'move'].includes(k))) return `${path}: holds zoom, x, y and optionally fit and move`
  if (has(value, 'fit') && (typeof value.fit !== 'string' || !FITS.includes(value.fit))) return `${path}.fit: must be one of ${FITS.join('|')}`
  const own = values(value, path)
  if (own) return own
  if (has(value, 'move')) {
    const m = value.move
    if (!isObj(m) || Object.keys(m).filter(k => k !== 'part').sort().join() !== 'ease,x,y,zoom') return `${path}.move: holds zoom, x, y, ease and optionally part`
    if (typeof m.ease !== 'string' || !FRAME_EASES.includes(m.ease)) return `${path}.move.ease: must be one of ${FRAME_EASES.join('|')}`
    if (has(m, 'part')) { const why = checkPart(m.part, path + '.move.part', duration); if (why) return why }
    return values(m, path + '.move')
  }
  return null
}
function checkPart(part, path, duration) {
  if (!isObj(part) || Object.keys(part).sort().join() !== 'at,of') return `${path}: holds at and of`
  const { at, of } = part
  if (!isInt(at) || !isInt(of) || at < 0 || of < 1) return `${path}: at is a whole number from 0 and of a whole number from 1`
  if (isInt(duration) && at + duration > of) return `${path}: the clip's ${duration} frames from frame ${at} run past the move's ${of} frames`
  return null
}
export const checkFrameOrFail = (value, path, duration) => { const why = checkFrame(value, path, duration); if (why) fail('invalid_timeline', why) }

// floor(a / b) for BigInt (b > 0), like Python's //.
const floorDiv = (a, b) => { const q = a / b; return (a % b !== 0n && a < 0n) ? q - 1n : q }
const roundHalfUp = (num, den) => floorDiv(2n * num + den, 2n * den)

// The value on frame k (0-based) of a move from `start` (frame 0) to `end` (frame duration - 1), rounded
// half up to a whole permille. linear: t = k / (D - 1); smooth: 3 t^2 - 2 t^3.
export function valueAt(start, end, ease, k, duration) {
  if (duration <= 1 || k <= 0) return start
  if (k >= duration - 1) return end
  const n = BigInt(duration - 1), kk = BigInt(k), d = BigInt(end - start)
  if (ease === 'smooth') return start + Number(roundHalfUp(d * (3n * kk * kk * n - 2n * kk * kk * kk), n * n * n))
  return start + Number(roundHalfUp(d * kk, n))
}

// The exact share (0..1) of a move on record frame k of `duration` (the viewer draws it; the export's frame_math.progress).
export function progressAt(ease, k, duration) {
  if (duration <= 1 || k <= 0) return 0
  if (k >= duration - 1) return 1
  const t = k / (duration - 1)
  return ease === 'smooth' ? t * t * (3 - 2 * t) : t
}

// A split keeps the ORIGINAL move (lane w47-p3, #8): move.part {at, of} says this clip shows frames at .. of a move of
// `of` frames (zoom/x/y and move.zoom/x/y stay the original start and end). Without part a move runs over the clip.
// [frame index in the move, the move's frames] for frame `k` of a `duration`-frame clip.
export const partSpan = (move, k, duration) => (move && move.part ? [move.part.at + k, move.part.of] : [k, duration])

// The clip's frame on its record frame k (0-based): {fit, zoom, x, y} with the move applied (fit null = the cut's).
export function frameAt(frame, k, duration) {
  if (!frame) return { fit: null, ...NEUTRAL }
  const m = frame.move
  const out = { fit: frame.fit || null }
  const [i, whole] = partSpan(m, k, duration)
  for (const key of PARTS) out[key] = m ? valueAt(frame[key], m[key], m.ease, i, whole) : frame[key]
  return out
}

// The exact share of the move on the clip's record frame k (0 without a move), as the export draws it.
export function frameProgress(frame, k, duration) {
  const m = frame && frame.move
  if (!m) return 0
  const [i, whole] = partSpan(m, k, duration)
  return progressAt(m.ease, i, whole)
}

// A frame with move.part as a move of its own: start and end become the values on this clip's first and last frame
// (whole permille), part dropped. Any other frame comes back unchanged.
export function rebaseFrame(frame, duration) {
  if (!frame || !frame.move || !has(frame.move, 'part')) return frame
  const first = frameAt(frame, 0, duration), last = frameAt(frame, duration - 1, duration)
  const out = {}
  for (const key of Object.keys(frame)) if (key !== 'move') out[key] = frame[key]
  for (const key of PARTS) out[key] = first[key]
  out.move = { zoom: last.zoom, x: last.x, y: last.y, ease: frame.move.ease }
  return out
}

// Drop a move that goes nowhere; null for a frame that says nothing.
export function tidyFrame(frame) {
  if (frame.move && PARTS.every(k => frame.move[k] === frame[k])) delete frame.move
  if (!has(frame, 'fit') && !has(frame, 'move') && PARTS.every(k => frame[k] === NEUTRAL[k])) return null
  return frame
}

function put(item, frame) { if (frame === null) delete item.frame; else item.frame = frame }

// After a split (durations already set): both parts keep the original move; part names their frames of it.
export function splitFrame(left, right, whole) {
  const frame = left.frame
  if (!frame || !frame.move) return
  const [at, of] = partSpan(frame.move, 0, whole)
  left.frame = { ...frame, move: { ...frame.move, part: { at, of } } }
  right.frame = { ...frame, move: { ...frame.move, part: { at: at + left.duration_frames, of } } }
}

// The clip's in edge moved `applied` record frames later: its first frame is that much further into the move.
export function shiftPart(item, applied) {
  const part = item.frame && item.frame.move && item.frame.move.part
  if (part && applied) part.at += applied
}

// After any verb: a part whose clip now reaches outside the original move is rebased onto the clip.
export function fixParts(timeline) {
  if (!timeline) return
  for (const track of timeline.tracks || []) for (const item of track.items || []) {
    const part = item.type === 'clip' && item.frame && item.frame.move && item.frame.move.part
    if (part && (part.at < 0 || part.at + item.duration_frames > part.of)) put(item, tidyFrame(rebaseFrame(item.frame, item.duration_frames)))
  }
}
