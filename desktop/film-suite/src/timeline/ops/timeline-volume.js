// Volume automation on sound clips and dialogue ducking by role (lane fs-duck).
// Twin of backend/film-suite/dashboard/timeline/ops_volume.py; the shared fixtures
// tests/backend/fixtures/timeline/volume.json run against both (byte-identical results).
// A sound clip's volume_keys [{source_frame, gain_db, auto}] rise strictly in its own source frames,
// so move / trim / roll / slip / split keep them on the same sound. gain_db adds to clip + track gain;
// linear in dB between keys, held outside them. auto_duck makes auto keys on every sound of
// target_role under the speech of every audible key_role sound; a re-run replaces only auto keys.

import { AUDIO_ROLES, GAIN_MAX_DB, GAIN_MIN_DB, fail, gainTenths, gainValue } from './timeline-schema.js'
import { audioTracks, bad, checkArgs, clipOf, has, int, isObj, moving, starts, timelineOf, trackOf, unlocked, videoTracks } from './timeline-lookup.js'

export const MAX_VOLUME_KEYS = 2000
export const DUCK_DEFAULTS = Object.freeze({ depth_db: 12, attack_ms: 250, release_ms: 600, lookahead_ms: 250, hold_ms: 500 })
const DUCK_LIMITS = { attack_ms: 5000, release_ms: 10000, lookahead_ms: 5000, hold_ms: 10000 }
const MAX_SPEECH_REGIONS = 20000, MAX_SPEECH_MS = 24 * 3600 * 1000

// Exact integer floor division (BigInt inside: products of rates and milliseconds exceed 2^53).
function floorDiv(n, d) {
  const a = BigInt(n), b = BigInt(d)
  const q = a / b
  return Number((a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q)
}
const roundDiv = (n, d) => floorDiv(2n * BigInt(n) + BigInt(d), 2n * BigInt(d)) // half up, d > 0

function soundOf(timeline, id) {
  const [track, , item] = clipOf(timeline, id)
  if (track.kind !== 'audio') bad(`${id} is a picture clip; volume keys are for sound clips`)
  return [track, item]
}

function keyGain(value, name = 'gain_db') {
  const t = gainTenths(value)
  if (t === null || t < GAIN_MIN_DB * 10 || t > GAIN_MAX_DB * 10) bad(`${name} must be a number in 0.1 dB steps in ${GAIN_MIN_DB}..${GAIN_MAX_DB}`)
  return t
}

function store(item, keys) {
  keys.sort((a, b) => a.source_frame - b.source_frame)
  if (keys.length > MAX_VOLUME_KEYS) fail('too_many_keys', `${item.id} would hold more than ${MAX_VOLUME_KEYS} volume keys`)
  if (keys.length) item.volume_keys = keys
  else delete item.volume_keys
}

const keysOf = item => (Array.isArray(item.volume_keys) ? item.volume_keys.map(k => ({ ...k })) : [])

// Add or replace a key at source_frame (a hand key); from_frame moves the key there.
export function opSetVolumeKey(state, args) {
  checkArgs(args, ['clip', 'source_frame', 'gain_db'], ['from_frame'])
  const [track, item] = soundOf(timelineOf(state, args), args.clip)
  unlocked(track)
  const frame = int(args.source_frame, 'source_frame', 0, item.media_info.frames)
  const tenths = keyGain(args.gain_db)
  let keys = keysOf(item)
  if (has(args, 'from_frame')) {
    const origin = int(args.from_frame, 'from_frame', 0)
    if (!keys.some(k => k.source_frame === origin)) fail('not_found', `${item.id} has no volume key at source frame ${origin}`)
    keys = keys.filter(k => k.source_frame !== origin)
  }
  keys = keys.filter(k => k.source_frame !== frame)
  keys.push({ source_frame: frame, gain_db: gainValue(tenths), auto: false })
  store(item, keys)
  return { op: 'set_volume_key', keys: keys.length }
}

export function opRemoveVolumeKey(state, args) {
  checkArgs(args, ['clip', 'source_frame'])
  const [track, item] = soundOf(timelineOf(state, args), args.clip)
  unlocked(track)
  const frame = int(args.source_frame, 'source_frame', 0)
  let keys = keysOf(item)
  if (!keys.some(k => k.source_frame === frame)) fail('not_found', `${item.id} has no volume key at source frame ${frame}`)
  keys = keys.filter(k => k.source_frame !== frame)
  store(item, keys)
  return { op: 'remove_volume_key', keys: keys.length }
}

// Every key (or only the auto ones) of one clip or of every clip on one track; a track's auto-only
// clear also forgets its duck (ducking off).
export function opClearVolumeKeys(state, args) {
  checkArgs(args, [], ['clip', 'track', 'auto_only'])
  const timeline = timelineOf(state, args)
  if (has(args, 'clip') === has(args, 'track')) bad('clear_volume_keys takes clip or track')
  const autoOnly = has(args, 'auto_only') ? args.auto_only : false
  if (typeof autoOnly !== 'boolean') bad('auto_only must be true or false')
  let track, items
  if (has(args, 'clip')) { const [t, item] = soundOf(timeline, args.clip); track = t; items = [item] } else {
    track = trackOf(timeline, args.track)
    if (track.kind !== 'audio') bad(`${args.track} is not a sound track`)
    items = [...track.items]
  }
  unlocked(track)
  if (has(args, 'track') && autoOnly) { // Off: the parameters stay, ducking is off until auto_duck (p12-cutb)
    const kept = {}
    for (const [k, v] of Object.entries(track.duck || { key_role: 'dialogue', ...DUCK_DEFAULTS })) if (k !== 'on') kept[k] = v
    track.duck = { ...kept, on: false }
  }
  let removed = 0
  for (const item of items) {
    const keys = keysOf(item)
    const kept = keys.filter(k => autoOnly && !k.auto)
    removed += keys.length - kept.length
    store(item, kept)
  }
  return { op: 'clear_volume_keys', removed }
}

// --- auto_duck ---------------------------------------------------------------------------

function speechOf(value) {
  if (!isObj(value)) bad('speech must be an object {source ref: [[start_ms, end_ms], ...]}')
  const out = new Map()
  let count = 0
  for (const [ref, regions] of Object.entries(value)) {
    if (!Array.isArray(regions)) bad(`speech[${ref}] must be a list of [start_ms, end_ms]`)
    let last = -1
    const parsed = []
    for (const r of regions) {
      if (!Array.isArray(r) || r.length !== 2 || !r.every(v => Number.isInteger(v)) || !(last <= r[0] && r[0] < r[1] && r[1] <= MAX_SPEECH_MS)) bad(`speech[${ref}] regions must be rising [start_ms, end_ms] pairs of integers`)
      last = r[1]
      parsed.push([r[0], r[1]])
    }
    count += parsed.length
    out.set(ref, parsed)
  }
  if (count > MAX_SPEECH_REGIONS) bad(`speech holds more than ${MAX_SPEECH_REGIONS} regions`)
  return out
}

/** Every audible sound of keyRole: {ref, record_start, duration, source_in, source_rate}. */
export function keySources(timeline, keyRole) {
  const out = []
  for (const track of audioTracks(timeline)) {
    if (track.role !== keyRole || track.mute) continue
    for (const item of track.items) if (item.enabled) out.push({ ref: item.source.ref, record_start: item.record_start_frame, duration: item.duration_frames, source_in: item.source_in_frame, source_rate: item.source_rate })
  }
  if (keyRole === 'dialogue') {
    for (const track of videoTracks(timeline)) {
      if (!track.enabled) continue
      const at = starts(track)
      track.items.forEach((item, index) => {
        if (item.type === 'clip' && item.enabled && item.audio === 'on' && moving(item) && item.media_info.has_audio) out.push({ ref: item.source.ref, record_start: at[index], duration: item.duration_frames, source_in: item.source_in_frame, source_rate: item.source_rate })
      })
    }
  }
  return out
}

function recordFrame(source, ms, rate, ceil) {
  const sn = BigInt(source.source_rate.num), sd = BigInt(source.source_rate.den)
  const numerator = (BigInt(ms) * sn - 1000n * BigInt(source.source_in) * sd) * BigInt(rate.num)
  const denominator = 1000n * sn * BigInt(rate.den)
  const step = ceil ? -floorDiv(-numerator, denominator) : floorDiv(numerator, denominator)
  return source.record_start + step
}

/** Record-frame regions [start, end) where a key sound holds speech, merged, sorted. */
export function speechFrames(timeline, keyRole, speech) {
  const rate = timeline.rate, regions = []
  for (const source of keySources(timeline, keyRole)) {
    if (!speech.has(source.ref)) fail('no_speech', `speech regions of ${source.ref} are missing`)
    const lo = source.record_start, hi = source.record_start + source.duration
    for (const [startMs, endMs] of speech.get(source.ref)) {
      const start = Math.max(lo, recordFrame(source, startMs, rate, false)), stop = Math.min(hi, recordFrame(source, endMs, rate, true))
      if (start < stop) regions.push([start, stop])
    }
  }
  regions.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged = []
  for (const [s, e] of regions) {
    if (merged.length && s <= merged[merged.length - 1][1]) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e)
    else merged.push([s, e])
  }
  return merged
}

const framesOfMs = (ms, rate) => roundDiv(BigInt(ms) * BigInt(rate.num), 1000n * BigInt(rate.den))

/** The duck envelope in record frames as [frame, tenths of dB] points, 0 outside the ducks. */
export function duckPoints(regions, params, rate) {
  const depth = params.depth_tenths
  const look = framesOfMs(params.lookahead_ms, rate), attack = framesOfMs(params.attack_ms, rate)
  const hold = framesOfMs(params.hold_ms, rate), release = framesOfMs(params.release_ms, rate)
  const ducks = []
  for (const [start, stop] of regions) {
    const down0 = start - look, down1 = down0 + attack, up0 = Math.max(stop + hold, down1)
    const last = ducks[ducks.length - 1]
    if (last && down0 <= last[3]) { last[2] = Math.max(last[2], up0); last[3] = last[2] + release; continue }
    ducks.push([down0, down1, up0, up0 + release])
  }
  const out = []
  for (const [d0, d1, u0, u1] of ducks) {
    for (const p of [[d0, 0], [d1, -depth], [u0, -depth], [u1, 0]]) {
      if (out.length && out[out.length - 1][0] === p[0]) out[out.length - 1] = p
      else out.push(p)
    }
  }
  return out
}

/** Tenths of dB of the envelope at a record frame (linear between points, rounded half up). */
export function valueAt(points, frame) {
  if (!points.length || frame <= points[0][0]) return points.length ? points[0][1] : 0
  for (let i = 0; i + 1 < points.length; i++) {
    const [f0, v0] = points[i], [f1, v1] = points[i + 1]
    if (f0 <= frame && frame <= f1) return f1 > f0 ? v0 + roundDiv((v1 - v0) * (frame - f0), f1 - f0) : v1
  }
  return points[points.length - 1][1]
}

function sourceFrame(item, record, rate) {
  const sn = BigInt(item.source_rate.num), sd = BigInt(item.source_rate.den)
  return item.source_in_frame + roundDiv(BigInt(record - item.record_start_frame) * sn * BigInt(rate.den), sd * BigInt(rate.num))
}

function clipKeys(item, points, rate) {
  const lo = item.record_start_frame, hi = item.record_start_frame + item.duration_frames
  const chosen = points.filter(([f]) => lo <= f && f <= hi)
  for (const edge of [lo, hi]) if (!chosen.some(([f]) => f === edge) && valueAt(points, edge)) chosen.push([edge, valueAt(points, edge)])
  chosen.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const keys = []
  for (const [frame, value] of chosen) {
    const sf = sourceFrame(item, frame, rate)
    if (sf < 0 || sf > item.media_info.frames) continue
    const key = { source_frame: sf, gain_db: gainValue(value), auto: true }
    if (keys.length && keys[keys.length - 1].source_frame === sf) keys[keys.length - 1] = key
    else keys.push(key)
  }
  return keys
}

function roleOf(value, name) {
  if (typeof value !== 'string' || !AUDIO_ROLES.includes(value)) bad(`${name} must be one of ` + AUDIO_ROLES.join(', '))
  return value
}

/** The run's parameters: the op's, else the target track's last run, else the defaults. */
export function duckParams(args, track = null) {
  const base = { ...DUCK_DEFAULTS }
  if (track && track.duck) for (const k of Object.keys(DUCK_DEFAULTS)) if (has(track.duck, k)) base[k] = track.duck[k]
  const depth = gainTenths(has(args, 'depth_db') ? args.depth_db : base.depth_db)
  if (depth === null || depth < 1 || depth > 600) bad('depth_db must be in 0.1..60')
  const out = { depth_db: gainValue(depth), depth_tenths: depth }
  for (const [name, maximum] of Object.entries(DUCK_LIMITS)) out[name] = int(has(args, name) ? args[name] : base[name], name, 0, maximum)
  return out
}

export function opAutoDuck(state, args) {
  checkArgs(args, [], ['target_role', 'key_role', 'depth_db', 'attack_ms', 'release_ms', 'lookahead_ms', 'hold_ms', 'speech'])
  const timeline = timelineOf(state, args)
  const targetRole = roleOf(has(args, 'target_role') ? args.target_role : 'music', 'target_role')
  const keyRole = roleOf(has(args, 'key_role') ? args.key_role : 'dialogue', 'key_role')
  if (targetRole === keyRole) bad('target_role and key_role must differ')
  const targets = audioTracks(timeline).filter(t => t.role === targetRole)
  if (!targets.length) fail('no_target', `the cut has no ${targetRole} sound track`)
  const regions = speechFrames(timeline, keyRole, speechOf(has(args, 'speech') ? args.speech : {}))
  const changed = [], skipped = []
  let autoKeys = 0, params = null
  for (const track of targets) {
    if (track.locked) { skipped.push(track.id); continue }
    params = duckParams(args, track)
    const points = duckPoints(regions, params, timeline.rate)
    for (const item of track.items) {
      const manual = keysOf(item).filter(k => !k.auto)
      const taken = new Set(manual.map(k => k.source_frame))
      const fresh = clipKeys(item, points, timeline.rate).filter(k => !taken.has(k.source_frame))
      const before = JSON.stringify(item.volume_keys)
      store(item, [...manual, ...fresh])
      autoKeys += fresh.length
      if (JSON.stringify(item.volume_keys) !== before) changed.push(item.id)
    }
    track.duck = { key_role: keyRole, depth_db: params.depth_db, attack_ms: params.attack_ms, release_ms: params.release_ms, lookahead_ms: params.lookahead_ms, hold_ms: params.hold_ms }
  }
  if (skipped.length === targets.length) fail('locked', `every ${targetRole} sound track is locked`)
  const used = { depth_db: params.depth_db, attack_ms: params.attack_ms, release_ms: params.release_ms, lookahead_ms: params.lookahead_ms, hold_ms: params.hold_ms }
  return { op: 'auto_duck', regions: regions.length, changed, auto_keys: autoKeys, skipped, params: used }
}

export const VOLUME_OPS = Object.freeze({
  set_volume_key: opSetVolumeKey, remove_volume_key: opRemoveVolumeKey, clear_volume_keys: opClearVolumeKeys, auto_duck: opAutoDuck,
})
