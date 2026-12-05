// Timeline verbs for sequence format, retime / freeze and transitions (studio.timeline/1.1).
// Twin of backend/film-suite/dashboard/timeline/ops_pro.py; the shared fixture suites
// tests/backend/fixtures/timeline/{format,retime,transitions}.json run against both.
// A retimed clip's own sound plays along at one speed of 50 .. 200 % forward (pitch-corrected at
// export, lane w6-tempo); a ramp, hold, reverse or freeze turns it off. A linked sound still refuses.

import {
  ALIGNMENTS, FITS, MAX_SPEED, SAMPLINGS, TRANSITION_KINDS, clipSourceFrames, effectiveRate, fail, frozen,
  handles, reversedClip, soundFollows, transitionSplit,
} from './timeline-schema.js'
import {
  allIds, audioTracks, bad, checkArgs, clone, has, int, isFree, itemTracks, moving, newId, pictureOf, sortOverlay,
  starts, storyline, timelineOf, unlocked,
} from './timeline-lookup.js'
import { splitItem } from './timeline-place.js'
import { EASES, checkKeys, durationFor, keyRows, keysOf, qOf, sourceMap, speedAtRounded } from './timeline-speed.js'
import { musicEventFrames } from './timeline-music.js'

// Measured: flow beats blend and nearest on 6 of 6 real takes at 50 %.
const DEFAULT_SAMPLING = 'flow'
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a }

function speedOf(args) {
  if (has(args, 'speed') === has(args, 'percent')) bad('set_retime takes speed {num, den} or percent')
  let num, den
  if (has(args, 'percent')) { num = int(args.percent, 'percent', 0, MAX_SPEED * 100); den = 100 }
  else {
    const s = args.speed
    if (s === null || typeof s !== 'object' || Array.isArray(s) || Object.keys(s).sort().join() !== 'den,num') bad('speed must be {num, den}')
    num = int(s.num, 'speed.num', 0, 1000000); den = int(s.den, 'speed.den', 1, 1000000)
  }
  if (num === 0) return { num: 0, den: 1 }
  if (num > MAX_SPEED * den || num * 100 < den) bad('speed must be 1 % .. 10 000 %')
  const k = gcd(num, den)
  return { num: num / k, den: den / k }
}

function pictureOn(state, args) {
  const timeline = timelineOf(state, args)
  const [track, index, item] = pictureOf(timeline, args.clip)
  unlocked(track)
  if (!moving(item)) bad(`${item.id} is a still; a still has no speed`)
  for (const t of audioTracks(timeline)) for (const s of t.items) {
    if (s.link && s.link.clip === item.id) fail('linked', `${item.id} has its sound linked on ${t.id} (sound is not retimed yet)`)
  }
  return [timeline, track, index, item]
}

function setSpeed(item, speed, reverse, sampling) {
  if (speed.num === speed.den && !reverse) delete item.retime
  else item.retime = { speed, reverse: speed.num ? reverse : false, sampling }
  if (item.retime !== undefined && !soundFollows(item)) item.audio = 'off' // lane w6-tempo: 50 .. 200 % forward keeps its sound
}

const recFloor = (frames, item, rate) => { const e = effectiveRate(item); return Number(BigInt(frames) * BigInt(e.den) * BigInt(rate.num) / (BigInt(e.num) * BigInt(rate.den))) }

export function opSetRetime(state, args) {
  checkArgs(args, ['clip'], ['speed', 'percent', 'reverse', 'sampling'])
  const [timeline, track, , item] = pictureOn(state, args)
  const rate = timeline.rate, old = item.retime || {}
  const reverse = has(args, 'reverse') ? args.reverse : has(old, 'reverse') ? old.reverse : false
  if (typeof reverse !== 'boolean') bad('reverse must be true or false')
  const sampling = has(args, 'sampling') ? args.sampling : has(old, 'sampling') ? old.sampling : DEFAULT_SAMPLING
  if (!SAMPLINGS.includes(sampling)) bad('sampling must be ' + SAMPLINGS.join(' | '))
  if (old.curve && !has(args, 'speed') && !has(args, 'percent')) {
    // Reverse / sampling on a clip with a speed curve: the curve stays, the source range too.
    item.retime = { ...old, reverse, sampling }
    return { op: 'set_retime', duration_frames: item.duration_frames, speed: clone(old.speed), reverse: reversedClip(item) }
  }
  const speed = has(args, 'speed') || has(args, 'percent') ? speedOf(args) : has(old, 'speed') ? old.speed : { num: 1, den: 1 }
  if (speed.num === 0) bad('a freeze is freeze_frame')
  if (frozen(item)) bad(`${item.id} is a freeze frame; trim changes its length`)
  const shown = clipSourceFrames(item, rate)
  setSpeed(item, speed, reverse, sampling)
  item.duration_frames = Math.max(1, recFloor(shown, item, rate))
  if (isFree(track)) sortOverlay(track)
  return { op: 'set_retime', duration_frames: item.duration_frames, speed: clone(speed), reverse: reversedClip(item) }
}

export function opFitToFill(state, args) {
  checkArgs(args, ['clip', 'duration_frames'], ['sampling'])
  const [timeline, , , item] = pictureOn(state, args)
  const rate = timeline.rate
  if (frozen(item)) bad(`${item.id} is a freeze frame; trim changes its length`)
  const duration = int(args.duration_frames, 'duration_frames', 1)
  const shown = clipSourceFrames(item, rate), src = item.source_rate
  const num = shown * rate.num * src.den, den = duration * rate.den * src.num, k = gcd(num, den)
  const speed = { num: num / k, den: den / k }
  if (speed.num > MAX_SPEED * speed.den || speed.num * 100 < speed.den) bad('fit to fill needs 1 % .. 10 000 %')
  const sampling = has(args, 'sampling') ? args.sampling : item.retime && item.retime.sampling ? item.retime.sampling : DEFAULT_SAMPLING
  if (!SAMPLINGS.includes(sampling)) bad('sampling must be ' + SAMPLINGS.join(' | '))
  setSpeed(item, speed, reversedClip(item), sampling)
  item.duration_frames = duration
  return { op: 'fit_to_fill', speed: clone(speed) }
}

export function opFreezeFrame(state, args) {
  checkArgs(args, ['clip', 'at_frame', 'duration_frames'])
  const [timeline, track, index, item] = pictureOn(state, args)
  if (track.role !== 'storyline') bad('freeze_frame holds a frame on the storyline (V1)')
  const rate = timeline.rate
  const duration = int(args.duration_frames, 'duration_frames', 1)
  const start = starts(track)[index]
  const at = int(args.at_frame, 'at_frame', start, start + item.duration_frames - 1)
  const offset = at - start
  let frame
  if (frozen(item)) frame = item.source_in_frame
  else if (keysOf(item)) frame = sourceMap(item, rate, offset, 1)[0]
  else {
    const e = effectiveRate(item)
    const step = Number(BigInt(offset) * BigInt(e.num) * BigInt(rate.den) / (BigInt(e.den) * BigInt(rate.num)))
    const last = item.source_in_frame + clipSourceFrames(item, rate) - 1
    frame = reversedClip(item) ? last - step : item.source_in_frame + step
  }
  const reserved = new Set()
  let insertAt = index
  const created = []
  if (offset) { created.push(splitItem(state, timeline, track, index, at, reserved)); insertAt = index + 1 }
  const hold = clone(track.items[index])
  hold.id = newId(state, 'c', reserved)
  Object.assign(hold, { duration_frames: duration, source_in_frame: frame, audio: 'off', retime: { speed: { num: 0, den: 1 }, reverse: false, sampling: 'nearest' }, anchors: { in: null, out: null } })
  track.items.splice(insertAt, 0, hold)
  return { op: 'freeze_frame', created: [hold.id, ...created], source_frame: frame }
}

function cutAfter(timeline, left) {
  const track = storyline(timeline)
  const index = track.items.findIndex(i => i.id === left)
  if (index < 0) fail('not_found', `clip ${left} is not on the storyline`)
  const item = track.items[index]
  if (item.type !== 'clip' || index + 1 >= track.items.length || track.items[index + 1].type !== 'clip') fail('not_adjacent', `${left} has no clip right after it on V1`)
  return [item, track.items[index + 1]]
}

// Readable refusals before validation: the handles each side needs.
function checkTransition(timeline, tr) {
  const items = storyline(timeline).items
  const left = items.find(i => i.id === tr.left), right = items.find(i => i.id === tr.right)
  const [before, after] = transitionSplit(tr)
  const haveLeft = handles(left, timeline.rate)[1], haveRight = handles(right, timeline.rate)[0]
  if (haveLeft < after) fail('no_handles', `${left.label || left.id} has ${haveLeft} frames after its out point; this transition needs ${after}.`)
  if (haveRight < before) fail('no_handles', `${right.label || right.id} has ${haveRight} frames before its in point; this transition needs ${before}.`)
}

function transitionArgs(args, current) {
  const out = { ...current }
  for (const [key, options] of [['kind', TRANSITION_KINDS], ['alignment', ALIGNMENTS]]) {
    if (has(args, key)) { if (typeof args[key] !== 'string' || !options.includes(args[key])) bad(`${key} must be ` + options.join(' | ')); out[key] = args[key] }
  }
  if (has(args, 'duration_frames')) out.duration_frames = int(args.duration_frames, 'duration_frames', 1, 100000)
  return out
}

function sortTransitions(timeline) {
  const order = new Map(storyline(timeline).items.map((item, i) => [item.id, i]))
  timeline.transitions.sort((a, b) => (order.has(a.left) ? order.get(a.left) : 1 << 30) - (order.has(b.left) ? order.get(b.left) : 1 << 30))
}

export function opAddTransition(state, args) {
  checkArgs(args, ['left', 'kind', 'duration_frames'], ['alignment', 'id'])
  const timeline = timelineOf(state, args)
  unlocked(storyline(timeline))
  const [left, right] = cutAfter(timeline, args.left)
  if (timeline.transitions.some(t => t.left === left.id)) bad(`the cut after ${left.id} already has a transition (set_transition changes it)`)
  const id = args.id || newId(state, 'x')
  if (allIds(state).has(id)) bad(`transition id ${id} is already used`)
  const tr = transitionArgs(args, { id, left: left.id, right: right.id, kind: 'dissolve', duration_frames: 1, alignment: 'center' })
  checkTransition(timeline, tr)
  timeline.transitions.push(tr)
  sortTransitions(timeline)
  return { op: 'add_transition', created: [id] }
}

function transitionOf(timeline, id) {
  const t = timeline.transitions.find(x => x.id === id)
  if (!t) fail('not_found', `transition ${id} does not exist`)
  return t
}

export function opSetTransition(state, args) {
  checkArgs(args, ['id'], ['kind', 'duration_frames', 'alignment'])
  const timeline = timelineOf(state, args)
  unlocked(storyline(timeline))
  const t = transitionOf(timeline, args.id)
  Object.assign(t, transitionArgs(args, t))
  checkTransition(timeline, t)
  return { op: 'set_transition' }
}

export function opRemoveTransition(state, args) {
  checkArgs(args, ['id'])
  const timeline = timelineOf(state, args)
  unlocked(storyline(timeline))
  const t = transitionOf(timeline, args.id)
  timeline.transitions = timeline.transitions.filter(x => x !== t)
  return { op: 'remove_transition', removed: [args.id] }
}

// After an edit: a transition stays on its cut. A split of the left clip hands the cut to the new
// part before the right clip; a cut that is gone (moved, deleted, lifted) takes its transition along.
export function fitTransitions(timeline, before) {
  if (!timeline.transitions.length) return
  const items = storyline(timeline).items
  const position = new Map(items.map((item, i) => [item.id, i]))
  const kept = []
  for (const t of timeline.transitions) {
    const right = position.get(t.right)
    if (right === undefined || right === 0 || items[right].type !== 'clip' || items[right - 1].type !== 'clip') continue
    const left = items[right - 1]
    if (left.id !== t.left) {
      const old = position.get(t.left)
      if (before.has(left.id) || old === undefined || old !== right - 2 || JSON.stringify(items[old].source) !== JSON.stringify(left.source)) continue
    }
    t.left = left.id
    kept.push(t)
  }
  timeline.transitions = kept
  sortTransitions(timeline)
}

export function opSetFormat(state, args) {
  checkArgs(args, [], ['width', 'height', 'fit', 'rate'])
  const timeline = timelineOf(state, args)
  if (!['width', 'height', 'fit', 'rate'].some(k => has(args, k))) bad('set_format takes width, height, fit and/or rate')
  const fmt = timeline.format
  for (const key of ['width', 'height']) {
    if (!has(args, key)) continue
    const v = int(args[key], key, 16, 8192)
    if (v % 2) bad(`${key} must be even`)
    fmt[key] = v
  }
  if (has(args, 'fit')) { if (typeof args.fit !== 'string' || !FITS.includes(args.fit)) bad('fit must be ' + FITS.join(' | ')); fmt.fit = args.fit }
  if (has(args, 'rate')) {
    const r = args.rate
    if (r === null || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).sort().join() !== 'den,num') bad('rate must be {num, den}')
    int(r.num, 'rate.num', 1, 1000000); int(r.den, 'rate.den', 1, 1000000)
    if (r.num !== timeline.rate.num || r.den !== timeline.rate.den) {
      if (itemTracks(timeline).some(t => t.items.some(i => i.type === 'clip')) || timeline.tracks.some(t => t.kind === 'music' && t.music !== null)) fail('not_empty', 'the cut holds clips; its rate is fixed once clips are in (make a new cut at that rate)')
      timeline.rate = clone(r)
    }
  }
  return { op: 'set_format', format: clone(fmt), rate: clone(timeline.rate) }
}

// Rename a marker or change its note / colour (move_marker moves it, remove_marker removes it).
export function opSetMarker(state, args) {
  checkArgs(args, ['id'], ['name', 'note', 'color'])
  const timeline = timelineOf(state, args)
  if (!['name', 'note', 'color'].some(k => has(args, k))) bad('set_marker takes name, note and/or color')
  const marker = timeline.markers.find(m => m.id === args.id)
  if (!marker) fail('not_found', `marker ${args.id} does not exist`)
  for (const key of ['name', 'note', 'color']) {
    if (!has(args, key)) continue
    if (typeof args[key] !== 'string') bad(`${key} must be text`)
    marker[key] = args[key]
  }
  return { op: 'set_marker' }
}

// A copy of a cut (clips, transitions, markers; new ids in the copy), named `name`, made active.
export function opDuplicateTimeline(state, args) {
  checkArgs(args, ['name'], ['source', 'id', 'activate'])
  const source = timelineOf(state, { timeline: has(args, 'source') ? args.source : state.active })
  const id = args.id || newId(state, 'tl_')
  if (allIds(state).has(id)) bad(`timeline id ${id} is already used`)
  const copy = clone(source)
  copy.id = id; copy.name = args.name
  const reserved = new Set([id]), renamed = new Map()
  const take = (old, prefix) => { const n = newId(state, prefix, reserved); reserved.add(n); renamed.set(old, n) }
  for (const track of copy.tracks) for (const item of track.items || []) take(item.id, item.type === 'gap' ? 'g' : track.kind === 'audio' ? 'a' : 'c')
  for (const m of copy.markers) take(m.id, 'm')
  for (const t of copy.transitions) take(t.id, 'x')
  for (const track of copy.tracks) for (const item of track.items || []) {
    item.id = renamed.get(item.id)
    for (const key of ['attach', 'link']) if (item[key] !== undefined && item[key] !== null) item[key].clip = renamed.get(item[key].clip)
  }
  for (const m of copy.markers) { m.id = renamed.get(m.id); if (m.attach_clip !== undefined && m.attach_clip !== null) m.attach_clip = renamed.get(m.attach_clip) }
  for (const t of copy.transitions) { t.id = renamed.get(t.id); t.left = renamed.get(t.left); t.right = renamed.get(t.right) }
  state.timelines.push(copy)
  if (!has(args, 'activate') || args.activate === true) state.active = id
  return { op: 'duplicate_timeline', created: [id] }
}

export const PRO_OPS = {
  set_format: opSetFormat, set_retime: opSetRetime, fit_to_fill: opFitToFill, freeze_frame: opFreezeFrame,
  add_transition: opAddTransition, set_transition: opSetTransition, remove_transition: opRemoveTransition,
  set_marker: opSetMarker, duplicate_timeline: opDuplicateTimeline,
}

// --- speed curves (lane w6-tempo; twin of ops_pro.py; the mapping is timeline-speed.js) -----------

function curveItem(state, args) {
  const out = pictureOn(state, args)
  if (frozen(out[3])) bad(`${out[3].id} is a freeze frame; a freeze has no speed curve`)
  return out
}

function currentKeys(item) {
  const keys = keysOf(item)
  if (keys) return clone(keys)
  const speed = (item.retime && item.retime.speed) || { num: 1, den: 1 }
  if ((speed.num * 100) % speed.den) bad(`${item.id} runs at ${speed.num}/${speed.den}, not a whole percent`)
  return [{ frame: 0, percent: (speed.num * 100) / speed.den, ease: 'linear' }]
}

const easeOf = v => { if (!EASES.includes(v)) bad('ease must be ' + EASES.join(' | ')); return v }

function keyArgs(raw, name) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 200) bad(`${name} must be a list of 1..200 keys`)
  return raw.map((k, i) => {
    const ks = k && typeof k === 'object' && !Array.isArray(k) ? Object.keys(k) : null
    if (!ks || !ks.includes('frame') || !ks.includes('percent') || ks.some(x => !['frame', 'percent', 'ease'].includes(x))) bad(`${name}[${i}] must be {frame, percent, ease?}`)
    return { frame: int(k.frame, `${name}[${i}].frame`, 0), percent: int(k.percent, `${name}[${i}].percent`, 0, 10000), ease: easeOf(has(k, 'ease') ? k.ease : 'linear') }
  })
}

function applyCurve(timeline, track, item, keys, sampling, verb) {
  const rate = timeline.rate
  const shown = clipSourceFrames(item, rate)
  const reverse = reversedClip(item)
  sampling = sampling || (item.retime && item.retime.sampling) || DEFAULT_SAMPLING
  if (!SAMPLINGS.includes(sampling)) bad('sampling must be ' + SAMPLINGS.join(' | '))
  keys = [...keys].sort((a, b) => a.frame - b.frame)
  if ((verb === 'set_speed_curve' || verb === 'remove_speed_key') && new Set(keys.map(k => k.percent)).size === 1 && keys[0].frame === 0) keys = [{ frame: 0, percent: keys[0].percent, ease: 'linear' }]
  if (keys.length === 1) {
    if (keys[0].frame !== 0) bad('a single key sits on frame 0')
    if (keys[0].percent === 0) bad('a whole-clip hold is freeze_frame')
    const k = gcd(keys[0].percent, 100)
    setSpeed(item, { num: keys[0].percent / k, den: 100 / k }, reverse, sampling)
    item.duration_frames = Math.max(1, recFloor(shown, item, rate))
  } else {
    const why = checkKeys(keys, 'keys')
    if (why) fail('invalid_op', why)
    item.retime = { speed: { num: 1, den: 1 }, reverse, sampling, curve: keys }
    item.audio = 'off'
    item.duration_frames = durationFor(keys, qOf(item.source_rate, rate), shown)
    if (keys[keys.length - 1].frame >= item.duration_frames) fail('speed_curve', `the key at frame ${keys[keys.length - 1].frame} would lie past the clip's end (${item.duration_frames} frames at these speeds)`)
  }
  if (isFree(track)) sortOverlay(track)
  return { op: verb, clip: item.id, duration_frames: item.duration_frames, keys: keyRows(item, rate) }
}

function keyIndex(keys, frame) {
  frame = int(frame, 'frame', 0)
  const i = keys.findIndex(k => k.frame === frame)
  if (i < 0) fail('not_found', `no speed key at frame ${frame} (keys at ${keys.map(k => k.frame).join(', ')})`)
  return i
}

export function opSetSpeedCurve(state, args) {
  checkArgs(args, ['clip', 'keys'], ['sampling'])
  const [timeline, track, , item] = curveItem(state, args)
  return applyCurve(timeline, track, item, keyArgs(args.keys, 'keys'), has(args, 'sampling') ? args.sampling : null, 'set_speed_curve')
}

export function opAddSpeedKey(state, args) {
  checkArgs(args, ['clip', 'frame'], ['percent', 'ease'])
  const [timeline, track, , item] = curveItem(state, args)
  const keys = currentKeys(item)
  const frame = int(args.frame, 'frame', 1, item.duration_frames - 1)
  if (keys.some(k => k.frame === frame)) fail('exists', `a speed key already sits at frame ${frame}; move_speed_key changes it`)
  const percent = has(args, 'percent') ? int(args.percent, 'percent', 0, 10000) : speedAtRounded(keys, frame)
  const before = keys.filter(k => k.frame < frame).reduce((a, k) => (k.frame > a.frame ? k : a))
  keys.push({ frame, percent, ease: easeOf(has(args, 'ease') ? args.ease : before.ease) })
  return applyCurve(timeline, track, item, keys, null, 'add_speed_key')
}

export function opMoveSpeedKey(state, args) {
  checkArgs(args, ['clip', 'frame'], ['to_frame', 'percent', 'ease'])
  if (!['to_frame', 'percent', 'ease'].some(k => has(args, k))) bad('move_speed_key names to_frame, percent or ease')
  const [timeline, track, , item] = curveItem(state, args)
  const keys = currentKeys(item)
  const index = keyIndex(keys, args.frame), key = keys[index]
  if (has(args, 'to_frame')) {
    const to = int(args.to_frame, 'to_frame', 0)
    if (index === 0 && to !== 0) bad("the first key stays on the clip's first frame")
    const low = index ? keys[index - 1].frame + 1 : 0
    const high = index + 1 < keys.length ? keys[index + 1].frame - 1 : 2 ** 40
    if (to < low || to > high) fail('out_of_range', `the key can move between frames ${low} and ${high} (its neighbours)`)
    key.frame = to
  }
  if (has(args, 'percent')) key.percent = int(args.percent, 'percent', 0, 10000)
  if (has(args, 'ease')) key.ease = easeOf(args.ease)
  return applyCurve(timeline, track, item, keys, null, 'move_speed_key')
}

export function opRemoveSpeedKey(state, args) {
  checkArgs(args, ['clip', 'frame'])
  const [timeline, track, , item] = curveItem(state, args)
  const keys = currentKeys(item)
  const index = keyIndex(keys, args.frame)
  if (index === 0) bad('the first key stays (set its speed instead)')
  keys.splice(index, 1)
  return applyCurve(timeline, track, item, keys, null, 'remove_speed_key')
}

export function opAddHold(state, args) {
  checkArgs(args, ['clip', 'frame', 'duration_frames'])
  const [timeline, track, , item] = curveItem(state, args)
  const keys = currentKeys(item)
  const frame = int(args.frame, 'frame', 0, item.duration_frames - 1)
  const length = int(args.duration_frames, 'duration_frames', 1, 100000)
  const after = speedAtRounded(keys, frame)
  const segment = keys.filter(k => k.frame <= frame).reduce((a, k) => (k.frame > a.frame ? k : a))
  if (after === 0) fail('exists', `the clip already holds at frame ${frame}`)
  const out = keys.filter(k => k.frame < frame)
  out.push({ frame, percent: 0, ease: 'linear' }, { frame: frame + length, percent: after, ease: segment.ease })
  for (const k of keys) if (k.frame > frame) out.push({ ...k, frame: k.frame + length })
  return applyCurve(timeline, track, item, out, null, 'add_hold')
}

export function opSnapSpeedKey(state, args) {
  checkArgs(args, ['clip', 'frame', 'grid', 'map'], ['every'])
  if (!['beat', 'downbeat', 'section'].includes(args.grid)) bad('grid must be beat, downbeat or section')
  const [timeline, track, index, item] = curveItem(state, args)
  const keys = currentKeys(item)
  const k = keyIndex(keys, args.frame)
  if (k === 0) bad("the first key stays on the clip's first frame")
  const start = starts(track)[index]
  const every = int(has(args, 'every') ? args.every : 1, 'every', 1, 1024)
  const low = start + keys[k - 1].frame + 1
  const high = start + (k + 1 < keys.length ? keys[k + 1].frame - 1 : item.duration_frames - 1)
  const events = musicEventFrames(timeline, args.map, args.grid).filter(e => e.index % every === 0 && low <= e.frame && e.frame <= high)
  if (!events.length) fail('no_beat', `no ${args.grid} between the key's neighbours (frames ${low}..${high})`)
  const here = start + keys[k].frame
  const best = events.reduce((a, e) => { const da = Math.abs(a.frame - here), de = Math.abs(e.frame - here); return de < da || (de === da && e.frame < a.frame) ? e : a })
  keys[k].frame = best.frame - start
  const out = applyCurve(timeline, track, item, keys, null, 'snap_speed_key')
  out.beat = { kind: args.grid, index: best.index, frame: best.frame, residual_ppm: best.residual_ppm }
  return out
}

Object.assign(PRO_OPS, {
  set_speed_curve: opSetSpeedCurve, add_speed_key: opAddSpeedKey, move_speed_key: opMoveSpeedKey,
  remove_speed_key: opRemoveSpeedKey, add_hold: opAddHold, snap_speed_key: opSnapSpeedKey,
})

const CURVE_VERBS = new Set(['set_speed_curve', 'add_speed_key', 'move_speed_key', 'remove_speed_key', 'add_hold', 'snap_speed_key', 'set_retime', 'fit_to_fill', 'slip', 'swap_take'])
const CURVE_NEW_OK = new Set(['append', 'insert', 'overwrite', 'duplicate_timeline', 'place_with_parent', 'add_timeline'])

/** Clip id -> [source frame its first record frame shows, its keys] for clips with a speed curve. */
export function curveHeads(timeline) {
  const out = new Map()
  for (const track of (timeline && timeline.tracks) || []) for (const item of track.items || []) {
    if (item.type === 'clip' && item.retime && item.retime.curve) out.set(item.id, [sourceMap(item, timeline.rate, 0, 1)[0], JSON.stringify(item.retime.curve)])
  }
  return out
}

/** Speed keys count from a clip's first frame: an edit that moves that frame's source is refused. */
export function curveGuard(before, timeline, verb) {
  if (CURVE_VERBS.has(verb) || !timeline) return
  for (const [id, [head, keys]] of curveHeads(timeline)) {
    if (!before.has(id)) {
      if (CURVE_NEW_OK.has(verb)) continue
      fail('speed_curve', `${verb} would cut a clip with a speed curve`)
    }
    const [h0, k0] = before.get(id)
    if (h0 !== head || k0 !== keys) fail('speed_curve', `${id} has a speed curve (its keys count from its first frame); ${verb} would move that frame`)
  }
}
