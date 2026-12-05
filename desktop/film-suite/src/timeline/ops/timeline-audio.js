// Sound-track verbs (A1-A3): place, gain, fades, track settings, a take's own sound linked.
// Twin of backend/film-suite/dashboard/timeline/ops_audio.py; the shared fixtures
// tests/backend/fixtures/timeline/audio.json run against both. Sound clips sit on kind 'audio'
// tracks at their own record frames (like V2), so move / trim / roll / slip / split / delete are
// the picture verbs unchanged; this module adds what only sound has.

import { AUDIO_ROLES, GAIN_MAX_DB, GAIN_MIN_DB, MAX_AUDIO_TRACKS, fail, gainTenths, gainValue, newAudioTrack } from './timeline-schema.js'
import { toRec } from './timeline-time.js'
import { VOLUME_OPS } from './timeline-volume.js'
import {
  allIds, audioTracks, bad, checkArgs, clipOf, clone, has, int, isObj, moving, newId, pictureOf,
  sortOverlay, starts, timelineOf, trackOf, unlocked,
} from './timeline-lookup.js'

const SOUND_FIELDS = ['id', 'source', 'source_in_frame', 'duration_frames', 'source_rate', 'media_info', 'gain_db', 'fade_in_frames', 'fade_out_frames', 'enabled', 'label', 'note']

function gainOf(value, name = 'gain_db') {
  const t = gainTenths(value)
  if (t === null || t < GAIN_MIN_DB * 10 || t > GAIN_MAX_DB * 10) bad(`${name} must be a number in 0.1 dB steps in ${GAIN_MIN_DB}..${GAIN_MAX_DB}`)
  return gainValue(t)
}

function soundOf(timeline, id) {
  const found = clipOf(timeline, id)
  if (found[0].kind !== 'audio') bad(`${id} is a picture clip; this verb is for sound clips`)
  return found
}

function audioTrackOf(timeline, id) {
  const track = trackOf(timeline, id)
  if (track.kind !== 'audio') bad(`${id} is not a sound track`)
  return track
}

function addTrack(timeline, role, id = null) {
  if (audioTracks(timeline).length >= MAX_AUDIO_TRACKS) fail('track_full', `a cut holds at most ${MAX_AUDIO_TRACKS} sound tracks (A1-A3)`)
  const used = new Set(timeline.tracks.map(t => t.id))
  let free = null
  for (let n = 1; n <= MAX_AUDIO_TRACKS + 1 && free === null; n++) if (!used.has(`A${n}`)) free = `A${n}`
  const track = newAudioTrack(id || free, role)
  timeline.tracks.push(track)
  return track
}

function roleOf(value) {
  if (typeof value !== 'string' || !AUDIO_ROLES.includes(value)) bad('role must be one of ' + AUDIO_ROLES.join(', '))
  return value
}

function overlaps(track, start, stop) {
  const hit = track.items.find(i => i.record_start_frame < stop && start < i.record_start_frame + i.duration_frames)
  return hit ? hit.id : null
}

export function opAddAudioTrack(state, args) {
  checkArgs(args, ['role'], ['id'])
  const timeline = timelineOf(state, args)
  const id = has(args, 'id') ? args.id : null
  if (id !== null && allIds(state).has(id)) bad(`track id ${id} is already used`)
  const track = addTrack(timeline, roleOf(args.role), id)
  return { op: 'add_audio_track', created: [track.id] }
}

export function opRemoveAudioTrack(state, args) {
  checkArgs(args, ['track'])
  const timeline = timelineOf(state, args)
  const track = unlocked(audioTrackOf(timeline, args.track))
  if (track.items.length) fail('not_empty', `${track.id} still holds ${track.items.length} sound clips`)
  timeline.tracks = timeline.tracks.filter(t => t !== track)
  return { op: 'remove_audio_track', removed: [track.id] }
}

// Track settings: role, gain_db, mute, solo, locked (a locked track still mixes and can be unlocked).
export function opSetTrack(state, args) {
  checkArgs(args, ['track'], ['role', 'gain_db', 'mute', 'solo', 'locked'])
  const timeline = timelineOf(state, args)
  const track = audioTrackOf(timeline, args.track)
  if (!['role', 'gain_db', 'mute', 'solo', 'locked'].some(k => has(args, k))) bad('set_track takes role, gain_db, mute, solo and/or locked')
  if (has(args, 'role')) track.role = roleOf(args.role)
  if (has(args, 'gain_db')) track.gain_db = gainOf(args.gain_db)
  for (const key of ['mute', 'solo', 'locked']) {
    if (!has(args, key)) continue
    if (typeof args[key] !== 'boolean') bad(`${key} must be true or false`)
    track[key] = args[key]
  }
  return { op: 'set_track' }
}

// `track` by id, else the first sound track of `role` (made when the cut has room).
function targetTrack(timeline, args) {
  if (has(args, 'track')) return audioTrackOf(timeline, args.track)
  const role = roleOf(has(args, 'role') ? args.role : 'dialogue')
  return audioTracks(timeline).find(t => t.role === role) || addTrack(timeline, role)
}

function makeSound(state, timeline, spec, start, reserved) {
  if (!isObj(spec)) bad('clip must be an object')
  for (const key of Object.keys(spec)) if (!SOUND_FIELDS.includes(key)) bad(`clip: unknown field ${key}`)
  for (const key of ['source', 'media_info']) if (!has(spec, key)) bad(`clip: missing field ${key}`)
  const id = spec.id || newId(state, 'a', reserved)
  if (allIds(state).has(id) || reserved.has(id)) bad(`clip id ${id} is already used`)
  const info = spec.media_info
  if (!isObj(info)) bad('clip: media_info must be an object')
  const pick = (k, d) => (has(spec, k) ? spec[k] : d)
  const field = k => (has(info, k) ? info[k] : null)
  const item = {
    id, type: 'clip', duration_frames: 0, source: clone(spec.source),
    source_in_frame: pick('source_in_frame', 0), source_rate: clone(pick('source_rate', timeline.rate)),
    media_info: { frames: field('frames'), sample_rate: field('sample_rate'), channels: field('channels') },
    record_start_frame: start, gain_db: gainOf(pick('gain_db', 0)),
    fade_in_frames: pick('fade_in_frames', 0), fade_out_frames: pick('fade_out_frames', 0),
    enabled: pick('enabled', true), label: pick('label', ''), note: pick('note', ''),
  }
  const rate = item.source_rate, frames = item.media_info.frames
  if (!Number.isInteger(frames) || !Number.isInteger(item.source_in_frame) || !isObj(rate)
      || ['num', 'den'].some(k => !Number.isInteger(rate[k]) || rate[k] < 1)) bad('clip: media_info.frames, source_in_frame or source_rate is invalid')
  item.duration_frames = has(spec, 'duration_frames') ? spec.duration_frames : toRec(frames - item.source_in_frame, item.source_rate, timeline.rate)
  return item
}

// A sound file or a take's sound on A1-A3 at at_frame (free time only; attach follows a picture).
export function opPlaceAudio(state, args) {
  checkArgs(args, ['clip', 'at_frame'], ['track', 'role', 'attach'])
  const timeline = timelineOf(state, args)
  if (has(args, 'track') && has(args, 'role')) bad('place_audio takes track or role, not both')
  const at = int(args.at_frame, 'at_frame', 0)
  const track = unlocked(targetTrack(timeline, args))
  const item = makeSound(state, timeline, args.clip, at, new Set())
  if (has(args, 'attach') && args.attach !== null) {
    const [targetTrackOf, targetIndex] = pictureOf(timeline, args.attach)
    item.attach = { clip: args.attach, offset_frames: at - starts(targetTrackOf)[targetIndex] }
  }
  const stop = Number.isInteger(item.duration_frames) ? at + item.duration_frames : at
  const hit = overlaps(track, at, stop)
  if (hit !== null) fail('overlap', `${item.id} would overlap ${hit} on ${track.id}`)
  track.items.push(item)
  sortOverlay(track)
  return { op: 'place_audio', track: track.id, created: [item.id] }
}

export function opSetGain(state, args) {
  checkArgs(args, ['clip', 'gain_db'])
  const [track, , item] = soundOf(timelineOf(state, args), args.clip)
  unlocked(track)
  item.gain_db = gainOf(args.gain_db)
  return { op: 'set_gain', gain_db: item.gain_db }
}

// Fade lengths in frames, clamped so both fades fit in the clip (the answer names what applied).
export function opSetFades(state, args) {
  checkArgs(args, ['clip'], ['fade_in_frames', 'fade_out_frames'])
  const [track, , item] = soundOf(timelineOf(state, args), args.clip)
  unlocked(track)
  if (!has(args, 'fade_in_frames') && !has(args, 'fade_out_frames')) bad('set_fades takes fade_in_frames and/or fade_out_frames')
  const duration = item.duration_frames
  let fadeIn = int(has(args, 'fade_in_frames') ? args.fade_in_frames : item.fade_in_frames, 'fade_in_frames', 0)
  let fadeOut = int(has(args, 'fade_out_frames') ? args.fade_out_frames : item.fade_out_frames, 'fade_out_frames', 0)
  if (has(args, 'fade_in_frames')) {
    fadeIn = Math.min(fadeIn, duration - Math.min(fadeOut, duration))
    fadeOut = Math.min(fadeOut, duration - fadeIn)
  } else fadeOut = Math.min(fadeOut, duration - fadeIn)
  item.fade_in_frames = fadeIn; item.fade_out_frames = fadeOut
  return { op: 'set_fades', fade_in_frames: fadeIn, fade_out_frames: fadeOut }
}

// A picture clip's own sound onto a sound track, linked (moves, trims, splits and goes with it).
// The picture's `audio` becomes 'off': the sound is now the linked clip, never twice.
export function opLinkSound(state, args) {
  checkArgs(args, ['clip'], ['track', 'role', 'gain_db'])
  const timeline = timelineOf(state, args)
  if (has(args, 'track') && has(args, 'role')) bad('link_sound takes track or role, not both')
  const [pictureTrack, index, picture] = pictureOf(timeline, args.clip)
  unlocked(pictureTrack)
  if (!moving(picture) || !picture.media_info.has_audio) fail('no_sound', `${picture.id} has no sound of its own`)
  if (picture.retime !== undefined && picture.retime !== null) fail('retimed', `${picture.id} changes speed; its sound is not retimed yet`)
  for (const track of audioTracks(timeline)) {
    for (const item of track.items) {
      if (item.link !== undefined && item.link !== null && item.link.clip === picture.id) fail('already_linked', `${picture.id} is linked to ${item.id} on ${track.id}`)
    }
  }
  const track = unlocked(targetTrack(timeline, args))
  const start = starts(pictureTrack)[index]
  const item = makeSound(state, timeline, {
    source: { kind: picture.source.kind, ref: picture.source.ref },
    source_in_frame: picture.source_in_frame, duration_frames: picture.duration_frames,
    source_rate: picture.source_rate, media_info: { frames: picture.media_info.frames },
    gain_db: has(args, 'gain_db') ? args.gain_db : 0, label: picture.label,
  }, start, new Set())
  item.link = { clip: picture.id, offset_frames: 0 }
  const hit = overlaps(track, start, start + item.duration_frames)
  if (hit !== null) fail('overlap', `${item.id} would overlap ${hit} on ${track.id}`)
  track.items.push(item)
  sortOverlay(track)
  picture.audio = 'off'
  return { op: 'link_sound', track: track.id, created: [item.id] }
}

export function opUnlinkSound(state, args) {
  checkArgs(args, ['clip'])
  const [track, , item] = soundOf(timelineOf(state, args), args.clip)
  unlocked(track)
  if (item.link === undefined || item.link === null) bad(`${item.id} is not linked`)
  item.link = null
  return { op: 'unlink_sound' }
}

export const AUDIO_OPS = Object.freeze({
  add_audio_track: opAddAudioTrack, remove_audio_track: opRemoveAudioTrack, set_track: opSetTrack,
  place_audio: opPlaceAudio, set_gain: opSetGain, set_fades: opSetFades,
  link_sound: opLinkSound, unlink_sound: opUnlinkSound,
  ...VOLUME_OPS, // volume keys + auto_duck (lane fs-duck, timeline-volume.js)
})
