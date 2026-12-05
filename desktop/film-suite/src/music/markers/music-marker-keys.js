// fs-music4 S4: what a marker key (or the agent's matching bridge verb) does. ONE
// function for both, so the key and the agent make the same edit; only `by`
// differs (artist / hermes), as the Timeline marker schema records it.
//   marker   M: a marker at the playhead (Shift+M: snapped to the nearest beat)
//   cue-set  Shift+1-9: hot cue N at the playhead (moved when it exists)
//   cue      1-9: the playhead to hot cue N
//   bars     Ctrl+arrows one bar, Alt+arrows the jump size; without bars, beats (and the reason)
import { musicBarJump, musicCueTime } from "./music-markers.js";

const beatList = analysis => (Array.isArray(analysis?.beats) ? analysis.beats : []).map(v => (typeof v === 'number' ? v : Number(v?.time))).filter(Number.isFinite)

async function musicMarkerKey(shortcut, { markers, playhead, analysis, duration, seek, by = 'artist' }) {
  if (!shortcut || !markers) return { ok: false, reason: 'music_marker_unavailable' }
  const at = Number.isFinite(playhead) ? playhead : null
  if (shortcut.kind === 'marker') {
    if (at === null) return { ok: false, reason: 'music_playhead_unavailable' }
    let time = at
    if (shortcut.snap) { const beats = beatList(analysis); if (beats.length) time = beats.reduce((best, b) => (Math.abs(b - at) < Math.abs(best - at) ? b : best), beats[0]) }
    return markers.addMarker(time, by)
  }
  if (shortcut.kind === 'cue-set') {
    if (at === null) return { ok: false, reason: 'music_playhead_unavailable' }
    return markers.setCue(shortcut.n, at, by)
  }
  if (shortcut.kind === 'cue') {
    const time = musicCueTime(markers.markers, shortcut.n)
    if (time === null) return { ok: false, reason: 'music_cue_unset' }
    const moved = seek(time)
    return moved ? { ok: true, time } : { ok: false, reason: 'music_transport_unavailable' }
  }
  if (shortcut.kind === 'bars') {
    const count = shortcut.count || (shortcut.many ? markers.jumpBars || 4 : 1)
    const jump = musicBarJump(at, shortcut.direction, count, analysis, duration)
    if (!jump) return { ok: false, reason: 'music_playhead_unavailable' }
    const moved = seek(jump.time)
    return moved ? { ok: true, time: jump.time, unit: jump.unit, count, reason: jump.reason } : { ok: false, reason: 'music_transport_unavailable' }
  }
  return { ok: false, reason: 'music_action_unsupported' }
}

export { musicMarkerKey };
