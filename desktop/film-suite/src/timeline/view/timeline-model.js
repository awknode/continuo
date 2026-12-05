// Timeline view model (read-only): a studio.timeline/1 document -> positioned
// items in integer record frames, plus the pure geometry the view, the preview
// and the readouts share. No React, no I/O: the document arrives through
// timeline-source.js (the one adapter the edit lane rewires after merging).
import { sourceMap } from "../ops/timeline-speed.js";

const FALLBACK_RATE = { num: 24, den: 1 }

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const int0 = v => (Number.isInteger(v) && v >= 0 ? v : 0)
const rateOf = r => (isObj(r) && Number.isInteger(r.num) && r.num > 0 && Number.isInteger(r.den) && r.den > 0 ? { num: r.num, den: r.den } : { ...FALLBACK_RATE })
const fpsOf = rate => rate.num / rate.den

// Source frames used by `frames` record frames (same rounding as the edit algebra: floor).
function recordToSource(recordFrames, sourceRate, rate) {
  return Math.floor((recordFrames * sourceRate.num * rate.den) / (sourceRate.den * rate.num))
}

/** SMPTE HH:MM:SS:FF (non-drop; integer rates, which is all v1 allows). */
function formatTimecode(frame, rate) {
  const fps = Math.max(1, Math.round(fpsOf(rate)))
  const total = Math.max(0, Math.round(Number(frame) || 0))
  const pad = v => String(v).padStart(2, '0')
  const seconds = Math.floor(total / fps)
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}:${pad(total % fps)}`
}

/** A length (lane w10-cut item 3): "32 s 15 f", "1 min 02 s 03 f" — never a timecode, so it cannot read as a
 * position beside the 01:00:00:00-based ones. */
function durationText(frames, rate) {
  const fps = Math.max(1, Math.round(fpsOf(rate)))
  const total = Math.max(0, Math.round(Number(frames) || 0))
  const s = Math.floor(total / fps), f = String(total % fps).padStart(2, '0')
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s ${f} f` : `${s} s ${f} f`
}

function eventSeconds(event) {
  if (typeof event === 'number') return Number.isFinite(event) ? event : null
  if (!isObj(event)) return null
  for (const key of ['time_seconds', 'time', 'start_seconds', 'start', 'at']) {
    const v = Number(event[key])
    if (event[key] !== undefined && event[key] !== null && Number.isFinite(v)) return v
  }
  return null
}

function clipItem(raw, start, rate, sources) {
  const source = isObj(raw.source) ? raw.source : {}
  const ref = typeof source.ref === 'string' ? source.ref : ''
  const fact = sources.get(ref) || null
  const info = isObj(raw.media_info) ? raw.media_info : {}
  const duration = Math.max(1, int0(raw.duration_frames))
  const still = source.kind === 'picture' || info.frames === null
  return {
    id: String(raw.id || ''), type: 'clip', start, duration, end: start + duration,
    kind: source.kind === 'take' || source.kind === 'picture' || source.kind === 'media' || source.kind === 'cut' ? source.kind : 'media',
    ref, still, sourceIn: int0(raw.source_in_frame), sourceRate: rateOf(raw.source_rate || rate),
    frames: Number.isInteger(info.frames) ? info.frames : null,
    width: Number.isInteger(info.width) ? info.width : null, height: Number.isInteger(info.height) ? info.height : null,
    audio: raw.audio === 'on' ? 'on' : 'off', enabled: raw.enabled !== false, hasAudio: info.has_audio === true,
    label: typeof raw.label === 'string' ? raw.label : '',
    // Lane w23-bins: a nested cut (kind cut) is part of the document: never offline.
    offline: source.kind === 'cut' ? false : Boolean(fact && fact.status === 'offline') || !ref,
    offlineReason: fact && fact.status === 'offline' ? String(fact.reason || '') : !ref ? 'no source' : '',
    streamUrl: fact && typeof fact.stream_url === 'string' ? fact.stream_url : '',
    // The artist's footage with a variable frame rate (a phone clip): the export conforms it by frame.
    vfr: Boolean(fact && fact.footage && fact.footage.vfr),
    // studio.timeline/1.1: constant speed {num, den} (0 = freeze), reverse, sampling; a speed curve (lane w6-tempo).
    retime: retimeOf(raw.retime),
    // Lane w46-d: the clip's own framing (fit, zoom, x, y, move), as the document holds it (validated by the ops twin).
    frame: isObj(raw.frame) && Number.isInteger(raw.frame.zoom) ? raw.frame : null,
    raw
  }
}

function retimeOf(raw) {
  if (!isObj(raw) || !isObj(raw.speed) || !Number.isInteger(raw.speed.num) || !Number.isInteger(raw.speed.den) || raw.speed.den < 1) return null
  const curve = Array.isArray(raw.curve) && raw.curve.length > 1 ? raw.curve : null
  return { speed: { num: raw.speed.num, den: raw.speed.den }, reverse: raw.reverse === true, sampling: typeof raw.sampling === 'string' ? raw.sampling : 'flow', freeze: raw.speed.num === 0 && !curve, curve }
}

/** "50 %", "200 % reverse", "Freeze": the speed words of a retimed clip ('' at 100 % forward). */
function speedText(retime) {
  if (!retime) return ''
  if (retime.freeze) return 'Freeze'
  if (retime.curve) return `${retime.curve.some(k => k.percent === 0) ? 'Ramp + hold' : 'Ramp'}${retime.reverse ? ' reverse' : ''}`
  const pct = Math.round((retime.speed.num * 1000) / retime.speed.den) / 10
  return `${pct} %${retime.reverse ? ' reverse' : ''}`
}

// Sound tracks A1-A3 (fs-a2 data model): roles and their words.
const SOUND_ROLES = { dialogue: 'Dialogue', music: 'Music', effects: 'Effects' }

/** One sound clip of A1-A3: record frames, source window, gain, fades, link / attach. */
function soundItem(raw, rate, sources) {
  const source = isObj(raw.source) ? raw.source : {}
  const ref = typeof source.ref === 'string' ? source.ref : ''
  const fact = sources.get(ref) || null
  const info = isObj(raw.media_info) ? raw.media_info : {}
  const start = int0(raw.record_start_frame), duration = Math.max(1, int0(raw.duration_frames))
  const gain = Number(raw.gain_db)
  return {
    id: String(raw.id || ''), type: 'clip', sound: true, start, duration, end: start + duration,
    kind: source.kind === 'take' ? 'take' : 'media', ref, still: false,
    sourceIn: int0(raw.source_in_frame), sourceRate: rateOf(raw.source_rate || rate),
    frames: Number.isInteger(info.frames) ? info.frames : null,
    sampleRate: Number.isInteger(info.sample_rate) ? info.sample_rate : null, channels: Number.isInteger(info.channels) ? info.channels : null,
    gainDb: Number.isFinite(gain) ? gain : 0, fadeIn: int0(raw.fade_in_frames), fadeOut: int0(raw.fade_out_frames),
    enabled: raw.enabled !== false, label: typeof raw.label === 'string' && raw.label ? raw.label : 'Sound',
    link: isObj(raw.link) && typeof raw.link.clip === 'string' ? raw.link.clip : null,
    attach: isObj(raw.attach) && typeof raw.attach.clip === 'string' ? raw.attach.clip : null,
    offline: Boolean(fact && fact.status === 'offline') || !ref,
    offlineReason: fact && fact.status === 'offline' ? String(fact.reason || '') : !ref ? 'no source' : '',
    loudness: fact && isObj(fact.audio) && isObj(fact.audio.loudness) ? fact.audio.loudness : null,
    // Volume automation (lane fs-duck): [{source_frame, gain_db, auto}] as the document has them.
    volumeKeys: Array.isArray(raw.volume_keys) ? raw.volume_keys.filter(k => isObj(k) && Number.isInteger(k.source_frame)).map(k => ({ source_frame: k.source_frame, gain_db: Number(k.gain_db) || 0, auto: k.auto === true })) : []
  }
}

/**
 * The active timeline of a document `state`, positioned. `sources` is the
 * resolver's path-free list ([{ref, status, reason, stream_url?}]); a ref the
 * resolver calls offline stays on the timeline, drawn as offline.
 */
function buildTimelineModel(state, sources = []) {
  if (!isObj(state) || !Array.isArray(state.timelines) || !state.timelines.length) return null
  const timeline = state.timelines.find(t => isObj(t) && t.id === state.active) || state.timelines[0]
  if (!isObj(timeline)) return null
  const rate = rateOf(timeline.rate)
  const facts = new Map((Array.isArray(sources) ? sources : []).filter(isObj).map(s => [String(s.ref), s]))
  const tracks = []
  let music = null
  let total = 0
  let picture = 0
  let clipNo = 0
  for (const track of Array.isArray(timeline.tracks) ? timeline.tracks : []) {
    if (!isObj(track)) continue
    if (track.kind === 'music') {
      const m = isObj(track.music) ? track.music : null
      if (m) {
        const start = int0(m.record_start_frame), duration = Math.max(1, int0(m.duration_frames))
        music = { id: String(track.id || 'M1'), trackSha256: String(m.track_sha256 || ''), mapId: String(m.map_id || ''), start, sourceIn: int0(m.source_in_frame), duration, end: start + duration, gainDb: Number(m.gain_db) || 0, enabled: track.enabled !== false, locked: track.locked === true, streamUrl: '' }
        const fact = facts.get(music.trackSha256)
        if (fact && typeof fact.stream_url === 'string') music.streamUrl = fact.stream_url
        total = Math.max(total, music.end)
      } else music = { id: String(track.id || 'M1'), empty: true, enabled: track.enabled !== false, locked: track.locked === true }
      continue
    }
    if (track.kind === 'audio') {
      const items = (Array.isArray(track.items) ? track.items : []).filter(r => isObj(r) && r.type === 'clip').map(r => soundItem(r, rate, facts)).sort((a, b) => a.start - b.start)
      for (const item of items) total = Math.max(total, item.end)
      const gain = Number(track.gain_db)
      tracks.push({ id: String(track.id || ''), role: 'sound', soundRole: SOUND_ROLES[track.role] ? track.role : 'dialogue', gainDb: Number.isFinite(gain) ? gain : 0,
        mute: track.mute === true, solo: track.solo === true, enabled: true, locked: track.locked === true, items,
        duck: isObj(track.duck) ? { ...track.duck } : null })
      continue
    }
    if (track.kind !== 'video') continue
    const storyline = track.role === 'storyline'
    const items = []
    let at = 0
    for (const raw of Array.isArray(track.items) ? track.items : []) {
      if (!isObj(raw)) continue
      if (raw.type === 'gap') {
        const duration = Math.max(1, int0(raw.duration_frames))
        if (storyline) { items.push({ id: String(raw.id || ''), type: 'gap', start: at, duration, end: at + duration }); at += duration }
        continue
      }
      if (raw.type !== 'clip') continue
      const start = storyline ? at : int0(raw.record_start_frame)
      const item = clipItem(raw, start, rate, facts)
      if (storyline) at = item.end
      items.push(item)
    }
    if (!storyline) items.sort((a, b) => a.start - b.start)
    for (const item of items) if (item.type === 'clip') { total = Math.max(total, item.end); picture = Math.max(picture, item.end) }
    tracks.push({ id: String(track.id || ''), role: storyline ? 'storyline' : 'overlay', enabled: track.enabled !== false, locked: track.locked === true, items })
  }
  // Number the clips in record order across tracks (Clip 1, Clip 2, ...) for labels and readouts.
  const allClips = tracks.filter(t => t.role !== 'sound').flatMap(t => t.items.filter(i => i.type === 'clip')).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
  for (const clip of allClips) { clipNo += 1; clip.no = clipNo; if (!clip.label) clip.label = `Clip ${clipNo}` }
  // Storyline first in the preview stack, overlays above it, sound tracks last (A1, A2, A3); the view draws V2 above V1.
  const rank = { storyline: 0, overlay: 1, sound: 2 }
  tracks.sort((a, b) => rank[a.role] - rank[b.role] || (a.role === 'sound' ? a.id.localeCompare(b.id) : 0))
  // Lane w11-cut item 1 (M-99, owner decision): one representation of the song. When the M1 lane is empty, the song is
  // the song clip (file:<sha256>) of the sound track with role music: that track IS the Music lane (sections, beats,
  // Fit to beats, the clock), and the empty M1 row is not drawn (onTrack). Twin of ops songOf().
  if (!music || music.empty) {
    const songTrack = tracks.find(t => t.role === 'sound' && t.soundRole === 'music' && t.items.some(i => /^file:[0-9a-f]{64}$/.test(i.ref)))
    const raw = songTrack ? (timeline.tracks.find(t => isObj(t) && t.id === songTrack.id) || { items: [] }).items.filter(r => isObj(r) && isObj(r.source) && /^file:[0-9a-f]{64}$/.test(r.source.ref)) : []
    const pinned = raw.find(r => typeof r.map_id === 'string') || raw[0]
    const item = pinned && songTrack.items.find(i => i.id === pinned.id)
    if (item) music = { id: songTrack.id, onTrack: item.id, trackSha256: item.ref.slice(5), mapId: typeof pinned.map_id === 'string' ? pinned.map_id : '',
      start: item.start, sourceIn: item.sourceIn, duration: item.duration, end: item.end, gainDb: item.gainDb, enabled: !songTrack.mute, locked: songTrack.locked, streamUrl: item.streamUrl || '' }
  }
  const markers = (Array.isArray(timeline.markers) ? timeline.markers : []).filter(isObj).map(m => ({ id: String(m.id || ''), frame: int0(m.frame), duration: int0(m.duration_frames), name: typeof m.name === 'string' ? m.name : '', kind: m.kind, color: typeof m.color === 'string' ? m.color : '', by: m.by === 'hermes' ? 'hermes' : 'artist' }))
  // The timeline's end as Resolve counts it (lane p5e-cut, cut decision 12, REV-61): the end of the last item on any
  // track (picture, sound, the song); markers are not items. Total also spans markers (scrolling).
  const end = total
  for (const m of markers) total = Math.max(total, m.frame + m.duration)
  return {
    id: String(timeline.id || ''), name: typeof timeline.name === 'string' ? timeline.name : 'Cut',
    rate, fps: fpsOf(rate), startTc: int0(timeline.start_tc_frame),
    format: isObj(timeline.format) ? { width: int0(timeline.format.width) || 1280, height: int0(timeline.format.height) || 704, fit: ['fill', 'stretch'].includes(timeline.format.fit) ? timeline.format.fit : 'fit' } : { width: 1280, height: 704, fit: 'fit' },
    transitions: (Array.isArray(timeline.transitions) ? timeline.transitions : []).filter(isObj).map(t => transitionItem(t, tracks)).filter(Boolean),
    // cutEnd: the end of the picture (what "fit" fits); total also spans the song and markers (scrolling).
    tracks, music, markers, total, length: end, cutEnd: picture, clipCount: allClips.length,
    // Lane w14-cut item 3 (CUT-023; Resolve's timeline header counts every clip of the timeline, sound included):
    // picture clips + sound clips (the song on its music-role track among them) + a song on the M1 lane.
    itemCount: allClips.length + tracks.filter(t => t.role === 'sound').reduce((n, t) => n + t.items.length, 0) + (music && !music.empty && !music.onTrack ? 1 : 0),
    // w17-pcut (CUT-124, maintainer review): sound clips on A1-A3 apart from the song (a song on its music track is the song).
    soundCount: tracks.filter(t => t.role === 'sound').reduce((n, t) => n + t.items.filter(x => !(music && music.onTrack && x.id === music.onTrack)).length, 0)
  }
}

// A V1 transition positioned: its frames before / after the cut (alignment centre | start | end).
function transitionItem(raw, tracks) {
  const story = tracks.find(t => t.role === 'storyline')
  const right = story ? story.items.find(i => i.id === raw.right) : null
  if (!right) return null
  const d = Math.max(1, int0(raw.duration_frames))
  const [before, after] = raw.alignment === 'start' ? [0, d] : raw.alignment === 'end' ? [d, 0] : [Math.floor(d / 2), d - Math.floor(d / 2)]
  return { id: String(raw.id || ''), kind: ['dip_black', 'dip_white'].includes(raw.kind) ? raw.kind : 'dissolve', left: String(raw.left || ''), right: right.id,
    cut: right.start, before, after, duration: d, start: right.start - before, end: right.start + after, alignment: raw.alignment === 'start' || raw.alignment === 'end' ? raw.alignment : 'center' }
}

/** The picture tracks (V1, V2) of a model; sound tracks A1-A3 are `soundTracks`. */
const pictureTracks = model => (model ? model.tracks.filter(t => t.role !== 'sound') : [])
const soundTracks = model => (model ? model.tracks.filter(t => t.role === 'sound') : [])

const storylineOf = model => (model ? model.tracks.find(t => t.role === 'storyline') || null : null)

/** The item of a track that owns record frame `frame` (clip or gap), or null. */
function itemAt(track, frame) {
  if (!track) return null
  for (const item of track.items) if (frame >= item.start && frame < item.end) return item
  return null
}

/** Source frame shown by `clip` at record frame `frame` (retime: speed, reverse, freeze; the export's
 *  PlanClip.source_frame_at: floor(offset * source_rate * speed / rate), reversed from the last frame). */
function sourceFrameAt(clip, frame, rate) {
  if (clip.still) return 0
  const last = clip.frames ? clip.frames - 1 : Infinity
  const r = clip.retime
  if (r && r.freeze) return Math.min(last, clip.sourceIn)
  if (r && r.curve && clip.raw) { // lane w6-tempo: the one mapping (timeline-speed.js, twin of speed_curve.py)
    const k = Math.max(0, Math.min(clip.duration - 1, frame - clip.start))
    return Math.max(0, Math.min(last, sourceMap({ ...clip.raw, duration_frames: clip.duration }, rate, k, 1)[0]))
  }
  const eff = r ? { num: clip.sourceRate.num * r.speed.num, den: clip.sourceRate.den * r.speed.den } : clip.sourceRate
  const offset = recordToSource(Math.max(0, frame - clip.start), eff, rate)
  if (r && r.reverse) {
    const used = Math.ceil((clip.duration * eff.num * rate.den) / (eff.den * rate.num))
    return Math.max(0, Math.min(last, clip.sourceIn + used - 1 - offset))
  }
  return Math.min(last, clip.sourceIn + offset)
}

/** Sorted unique edit points (every item start/end on every picture track, plus 0 and the end). */
function editPoints(model) {
  if (!model) return [0]
  const set = new Set([0, model.total])
  for (const track of model.tracks) for (const item of track.items) { if (item.type === 'clip' || track.role === 'storyline') { set.add(item.start); set.add(item.end) } }
  return [...set].sort((a, b) => a - b)
}

/** The storyline cuts: frames where one storyline item ends and the next begins. */
function storylineCuts(model) {
  const story = storylineOf(model)
  if (!story) return []
  const cuts = []
  for (let i = 1; i < story.items.length; i += 1) cuts.push({ frame: story.items[i].start, before: story.items[i - 1], after: story.items[i] })
  return cuts
}

/** Music events (seconds in the song) -> record frames (fractional) inside the placed range. */
function musicFrames(music, seconds, fps) {
  if (!music || music.empty || !Array.isArray(seconds)) return []
  const out = []
  for (const s of seconds) {
    const t = eventSeconds(s)
    if (t === null) continue
    const f = music.start + t * fps - music.sourceIn
    if (f >= music.start - 1e-6 && f <= music.end + 1e-6) out.push(f)
  }
  return out.sort((a, b) => a - b)
}

/** "lands n f after downbeat k" for a cut frame; k is 1-based over the song's downbeats. */
function cutLanding(cutFrame, music, downbeatSeconds, fps) {
  if (!music || music.empty || !Array.isArray(downbeatSeconds) || !downbeatSeconds.length) return null
  const frames = []
  downbeatSeconds.forEach((s, index) => { const t = eventSeconds(s); if (t !== null) frames.push({ index, frame: music.start + t * fps - music.sourceIn }) })
  frames.sort((a, b) => a.frame - b.frame)
  let prev = null
  for (const d of frames) { if (d.frame <= cutFrame + 1e-6) prev = d; else break }
  if (!prev) {
    const first = frames[0]
    if (!first) return null
    const n = Math.round(first.frame - cutFrame)
    return { offset: -n, downbeat: first.index + 1, text: `lands ${n} f before downbeat ${first.index + 1}` }
  }
  const n = Math.round(cutFrame - prev.frame)
  const next = frames.find(d => d.frame > prev.frame)
  if (next && Math.round(next.frame - cutFrame) === 0) return { offset: 0, downbeat: next.index + 1, text: `lands on downbeat ${next.index + 1}` }
  return { offset: n, downbeat: prev.index + 1, text: n === 0 ? `lands on downbeat ${prev.index + 1}` : `lands ${n} f after downbeat ${prev.index + 1}` }
}

// Ruler steps in frames (at 24 fps: 1 f ... 10 min). Labels need >= 72 px.
const RULER_STEPS = [1, 2, 4, 6, 12, 24, 48, 120, 240, 480, 720, 1440, 2880, 7200, 14400]
function rulerTicks(viewStart, viewEnd, pxPerFrame, fps) {
  if (!(pxPerFrame > 0) || !(viewEnd > viewStart)) return { major: [], minor: [] }
  const steps = RULER_STEPS.map(s => Math.max(1, Math.round((s * fps) / 24)))
  const major = steps.find(s => s * pxPerFrame >= 84) || steps[steps.length - 1]
  const minorStep = [...steps].reverse().find(s => s < major && major % s === 0 && s * pxPerFrame >= 8) || 0
  const out = { major: [], minor: [], step: major }
  for (let f = Math.max(0, Math.floor(viewStart / major) * major); f <= viewEnd; f += major) out.major.push(f)
  if (minorStep) for (let f = Math.max(0, Math.floor(viewStart / minorStep) * minorStep); f <= viewEnd; f += minorStep) if (f % major) out.minor.push(f)
  return out
}

/** Before -> after of an agent write, in the artist's words (clip number + what changed). */
function describeChange(beforeModel, afterModel) {
  const index = model => { const m = new Map(); if (model) for (const t of model.tracks) for (const i of t.items) if (i.type === 'clip') m.set(i.id, { ...i, track: t.id }); return m }
  const a = index(beforeModel), b = index(afterModel)
  const lines = [], ids = new Set()
  // w39-p2-detail2 (rule 5, a count says what it counts): new clips with one label on one track are ONE line. A freeze or a
  // blade cuts a clip into pieces that keep its label: "Lighthouse beam split into 3 pieces on V1", never two "added" lines.
  const before = new Set([...a.values()].map(c => c.track + '\u0000' + c.label))
  const added = new Map()
  for (const [id, clip] of b) if (!a.has(id)) { const k = clip.track + '\u0000' + clip.label; if (!added.has(k)) added.set(k, { clip, n: 0, at: lines.length }); added.get(k).n += 1 }
  const said = new Set()
  for (const [id, clip] of b) {
    const old = a.get(id)
    if (!old) {
      ids.add(id)
      const k = clip.track + '\u0000' + clip.label
      if (said.has(k)) continue
      said.add(k)
      const n = added.get(k).n
      lines.push(before.has(k) ? `${clip.label} split into ${n + 1} pieces on ${clip.track}` : n > 1 ? `${clip.label} added ${n} times on ${clip.track}` : `${clip.label} added on ${clip.track}`)
      continue
    }
    const parts = []
    if (old.duration !== clip.duration) parts.push(`${old.duration} f → ${clip.duration} f`)
    if (old.start !== clip.start) parts.push(`starts ${old.start} f → ${clip.start} f`)
    if (old.ref !== clip.ref) parts.push('other take')
    if (old.sourceIn !== clip.sourceIn) parts.push(`in ${old.sourceIn} f → ${clip.sourceIn} f`)
    if (old.enabled !== clip.enabled) parts.push(clip.enabled ? 'on' : 'off')
    if (parts.length) { lines.push(`${clip.label} ${parts.join(', ')}`); ids.add(id) }
  }
  for (const [id, clip] of a) if (!b.has(id)) lines.push(`${clip.label} removed`)
  // The picture's end (what an edit moves); the head's Length is the timeline end (lane p5e-cut).
  const lengthBefore = beforeModel ? beforeModel.cutEnd : 0, lengthAfter = afterModel ? afterModel.cutEnd : 0
  return { lines, ids, length: lengthBefore !== lengthAfter ? `length ${lengthBefore} f → ${lengthAfter} f` : '' }
}

export { speedText }
export { SOUND_ROLES, pictureTracks, soundTracks, buildTimelineModel, cutLanding, describeChange, durationText, editPoints, eventSeconds, formatTimecode, fpsOf, itemAt, musicFrames, rateOf, recordToSource, rulerTicks, sourceFrameAt, storylineCuts, storylineOf }
