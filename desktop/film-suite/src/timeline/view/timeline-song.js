// The song into the cut by hand (lane fs-t3, item 2; L2-04, L5-01). Music's "Use in cut" (and a drag
// of that button onto the Timeline's music lane, application/x-fs-song) sends the analysed song or its
// IN-OUT range here; the Timeline places it with the agent's own verb `place_music` through
// /projects/timeline/apply (one write, one undo step). Hash and map id only: never a path.
import { atom } from "@hermes/plugin-sdk";
import { formatTimecode } from "./timeline-model.js";

const SONG_DRAG = 'application/x-fs-song'
// { song: { trackSha256, mapId, seconds, name, range: { start, end } | null }, n }
const $timelineSongRequest = atom(null)
const SHA = /^[0-9a-f]{64}$/

/** A song Music can hand over, or null with the reason (what "Use in cut" says when it cannot). */
function songOf({ trackSha256, mapId, seconds, name = '', selection = null }) {
  if (!SHA.test(trackSha256 || '')) return { song: null, why: 'Song not analysed' }
  if (!SHA.test(mapId || '')) return { song: null, why: 'Tempo and meter are not read' }
  const total = Number(seconds)
  if (!(total > 0)) return { song: null, why: 'The length of the song is not known' }
  const s = selection && Number(selection.end) > Number(selection.start) ? { start: Math.max(0, Number(selection.start)), end: Math.min(total, Number(selection.end)) } : null
  return { song: { trackSha256, mapId, seconds: total, name: String(name || '').slice(0, 80), range: s && s.end > s.start ? s : null }, why: '' }
}

/** The ops of placing `song` at record frame `at` (0 = the start of the cut): place_music, frames at the cut rate. */
function songOps(model, song, { at = 0, whole = false } = {}) {
  const fps = model.rate.num / model.rate.den
  const range = !whole && song.range ? song.range : { start: 0, end: song.seconds }
  const sourceIn = Math.round(range.start * fps)
  const duration = Math.max(1, Math.floor(range.end * fps) - sourceIn)
  const op = { op: 'place_music', track_sha256: song.trackSha256, map_id: song.mapId, record_start_frame: Math.max(0, Math.round(at)), source_in_frame: sourceIn, duration_frames: duration }
  const what = song.name || 'the song'
  const span = !whole && song.range ? ` (${formatTimecode(sourceIn, model.rate).slice(3)}–${formatTimecode(sourceIn + duration, model.rate).slice(3)} of the song)` : ''
  return { ops: [op], label: `Place ${what}${span} at ${formatTimecode(model.startTc + op.record_start_frame, model.rate)}`.slice(0, 120) }
}

/** The song payload a "Use in cut" drag carries, or null. */
function readSongDrag(dataTransfer) {
  if (!dataTransfer || ![...(dataTransfer.types || [])].includes(SONG_DRAG)) return null
  try {
    const v = JSON.parse(dataTransfer.getData(SONG_DRAG) || 'null')
    if (!(v && SHA.test(v.trackSha256 || '') && SHA.test(v.mapId || '') && Number(v.seconds) > 0)) return null
    const song = songOf({ ...v, selection: v.range }).song
    return song && !v.range ? { ...song, range: null } : song
  } catch { return null }
}

export { $timelineSongRequest, SONG_DRAG, readSongDrag, songOf, songOps }
