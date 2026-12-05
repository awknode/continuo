// fs-music4 S4: Music markers ARE Timeline markers (kind "music") in the project's
// timeline document (studio.timeline/1), not a second store. They are per song:
// the id carries the first 12 hex of the track sha ("music:<sha12>:m<k>" for a
// marker, "music:<sha12>:cue<N>" for hot cue N). A marker's frame is on the
// timeline: song frame + the music lane's offset when this song is on the lane
// (record_start_frame - source_in_frame), else the song frame itself.
// Pure: no React, no I/O. The edits are the Timeline's own verbs (add_marker,
// move_marker), so the Timeline, the agent's continuo_timeline_apply and Music
// read and write the same thing.
import { FPS } from "../../shared/util/constants.js";

const MUSIC_HOT_CUES = 9
const SHA_RE = /^[0-9a-f]{64}$/

const prefixOf = sha => (SHA_RE.test(String(sha || '')) ? `music:${sha.slice(0, 12)}:` : null)
const activeTimeline = state => (state && Array.isArray(state.timelines) ? state.timelines.find(t => t && t.id === state.active) || null : null)

/** Frames to add to a song frame to get the timeline frame (0 unless this song is on the music lane). */
function musicLaneOffset(timeline, sha) {
  const lane = timeline && Array.isArray(timeline.tracks) ? timeline.tracks.find(t => t && t.kind === 'music') : null
  const music = lane && lane.music
  return music && music.track_sha256 === sha ? (Number(music.record_start_frame) || 0) - (Number(music.source_in_frame) || 0) : 0
}

/** This song's markers on the active timeline, as song times, sorted: [{ id, time, frame, name, cue, by }]. */
function musicMarkersOf(state, sha) {
  const prefix = prefixOf(sha), timeline = activeTimeline(state)
  if (!prefix || !timeline || !Array.isArray(timeline.markers)) return []
  const offset = musicLaneOffset(timeline, sha)
  return timeline.markers
    .filter(m => m && m.kind === 'music' && typeof m.id === 'string' && m.id.startsWith(prefix) && Number.isInteger(m.frame) && m.frame - offset >= 0)
    .map(m => {
      const cue = /^cue([1-9])$/.exec(m.id.slice(prefix.length))
      return { id: m.id, frame: m.frame, time: (m.frame - offset) / FPS, name: String(m.name || ''), cue: cue ? Number(cue[1]) : null, by: m.by === 'hermes' ? 'hermes' : 'artist' }
    })
    .sort((a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id)))
}

const frameOf = (state, sha, time) => Math.max(0, Math.round(Math.max(0, Number(time) || 0) * FPS) + musicLaneOffset(activeTimeline(state), sha))

/** The op that adds a marker at a song time: { op: 'add_marker', ... } or null. */
function musicAddMarkerOp(state, sha, time, by = 'artist') {
  const prefix = prefixOf(sha), timeline = activeTimeline(state)
  if (!prefix || !timeline || !Number.isFinite(Number(time))) return null
  let next = 1
  for (const m of timeline.markers || []) { const k = /^m(\d{1,6})$/.exec(String(m && m.id || '').slice(prefix.length)); if (m && String(m.id).startsWith(prefix) && k) next = Math.max(next, Number(k[1]) + 1) }
  return { op: 'add_marker', id: `${prefix}m${next}`, frame: frameOf(state, sha, time), name: `Marker ${next}`, kind: 'music', by: by === 'hermes' ? 'hermes' : 'artist' }
}

/** The op that sets hot cue n (1-9) at a song time: add it, or move it when it exists. */
function musicSetCueOp(state, sha, n, time, by = 'artist') {
  const prefix = prefixOf(sha), timeline = activeTimeline(state)
  if (!prefix || !timeline || !Number.isInteger(n) || n < 1 || n > MUSIC_HOT_CUES || !Number.isFinite(Number(time))) return null
  const id = `${prefix}cue${n}`, frame = frameOf(state, sha, time)
  return (timeline.markers || []).some(m => m && m.id === id)
    ? { op: 'move_marker', id, frame }
    : { op: 'add_marker', id, frame, name: `Cue ${n}`, kind: 'music', by: by === 'hermes' ? 'hermes' : 'artist' }
}

/** Song time of hot cue n, or null. */
function musicCueTime(markers, n) {
  const hit = (Array.isArray(markers) ? markers : []).find(m => m.cue === n)
  return hit ? hit.time : null
}

/** Bar jump: the n-th downbeat after (direction 1) or before (-1) the time. Without bars: the n-th beat, with the reason. */
function musicBarJump(time, direction, bars, analysis, duration) {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return null
  const list = key => (Array.isArray(analysis?.[key]) ? analysis[key] : []).map(v => (typeof v === 'number' ? v : Number(v?.time))).filter(Number.isFinite).sort((a, b) => a - b)
  const downs = list('downbeats'), unit = downs.length ? 'bar' : 'beat'
  const marks = downs.length ? downs : list('beats')
  const count = Math.max(1, Math.round(Number(bars) || 1)), eps = 1e-4
  if (!marks.length) return { time, unit: 'none', reason: 'No beats in this song' }
  const ahead = direction > 0 ? marks.filter(t => t > time + eps) : marks.filter(t => t < time - eps).reverse()
  const target = ahead.length >= count ? ahead[count - 1] : direction > 0 ? duration : 0
  return { time: Math.min(duration, Math.max(0, target)), unit, reason: unit === 'beat' ? 'Meter unsure: jumps go by beats' : '' }
}

export { MUSIC_HOT_CUES, musicAddMarkerOp, musicBarJump, musicCueTime, musicLaneOffset, musicMarkersOf, musicSetCueOp };
