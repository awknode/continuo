// fs-music4 S3: one-press grid corrections. Waltz and 6/8 tracking errors are
// exactly x2/3 / x1.5 (and 4:3 triplet readings x3/4 / x4/3), so each is one
// press; "Beat here" puts Bar 1 on the onset nearest the playhead; nudge shifts
// the grid by 10 ms. Every correction is a draft edit marked as the artist's
// (confirmed_by_artist: true), the same edit the agent's bridge verbs make.
// Pure: no React, no I/O.
import { MUSIC_TIMING_BPM_MAX, MUSIC_TIMING_BPM_MIN } from "./music-timing-preview-debounce-ms.js";

const MUSIC_TEMPO_FACTORS = [
  { id: '2/3', factor: 2 / 3, label: '×2/3', name: 'Two thirds' },
  { id: '3/4', factor: 3 / 4, label: '×3/4', name: 'Three quarters' },
  { id: '4/3', factor: 4 / 3, label: '×4/3', name: 'Four thirds' },
  { id: '3/2', factor: 3 / 2, label: '×1.5', name: 'One and a half' },
  // p12-aud item 5 (AUD-008): x1/2 and x2 for the agent's set_tempo_factor (the inspector has its own x1/2 x2 buttons).
  { id: '1/2', factor: 1 / 2, label: '×1/2', name: 'Half', agentOnly: true },
  { id: '2/1', factor: 2, label: '×2', name: 'Double', agentOnly: true }
]
// The bridge accepts the id or its plain number (1.5, 0.75) for the same factor.
const MUSIC_TEMPO_FACTOR_ALIASES = { '1.5': '3/2', '0.75': '3/4', '0.5': '1/2', '2': '2/1' }
const MUSIC_GRID_NUDGE_MS = 10
// "Beat here" snaps to an onset (accent), else a beat, within this distance of the playhead.
const MUSIC_BEAT_HERE_SNAP_SECONDS = 0.07

const round3 = value => Math.round(value * 1000) / 1000

/** The BPM every correction acts on (the inspector's tooltips and the click agree):
 * the draft's BPM, else the first detected candidate, else the analysis tempo. */
function musicGridCurrentBpm(draftBody, candidates, analysis) {
  const bpm = draftBody?.tempo?.bpm
  if (typeof bpm === 'number' && Number.isFinite(bpm)) return bpm
  const first = Array.isArray(candidates) && candidates.length ? candidates[0].bpm : null
  if (typeof first === 'number' && Number.isFinite(first)) return first
  const global = analysis?.tempo_global?.bpm
  return typeof global === 'number' && Number.isFinite(global) ? global : null
}

function musicTempoFactor(id) {
  const key = MUSIC_TEMPO_FACTOR_ALIASES[String(id)] || String(id)
  return MUSIC_TEMPO_FACTORS.find(entry => entry.id === key) || null
}

/** bpm x factor, rounded to 0.001, or null when out of the editable range. */
function musicTempoFactorBpm(bpm, factorId) {
  const entry = musicTempoFactor(factorId)
  if (!entry || typeof bpm !== 'number' || !Number.isFinite(bpm)) return null
  const next = round3(bpm * entry.factor)
  return next >= MUSIC_TIMING_BPM_MIN && next <= MUSIC_TIMING_BPM_MAX ? next : null
}

const fixedTempo = (tempo, bpm) => ({
  ...tempo, mode: 'fixed', bpm, selected_candidate_id: null,
  grid_source: tempo.grid_source === 'inherit' || tempo.grid_source === 'detected_beats' ? 'regular_grid' : tempo.grid_source,
  confirmed_by_artist: true
})

function musicTempoFactorBody(draftBody, currentBpm, factorId) {
  const bpm = musicTempoFactorBpm(currentBpm, factorId)
  if (!draftBody || !draftBody.tempo || bpm === null) return null
  return { ...draftBody, tempo: fixedTempo(draftBody.tempo, bpm) }
}

/** Shift the grid by ms: Bar 1 moves, the tempo is kept as a regular grid at the current BPM. */
function musicGridNudgeBody(draftBody, currentBpm, barOne, ms, duration) {
  if (!draftBody || !draftBody.tempo || !draftBody.downbeat) return null
  if (typeof currentBpm !== 'number' || !Number.isFinite(currentBpm)) return null
  const delta = Number(ms) / 1000
  if (!Number.isFinite(delta) || delta === 0) return null
  const from = Number.isFinite(barOne) ? barOne : 0
  const limit = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  const anchor = round3(Math.min(limit, Math.max(0, from + delta)))
  if (anchor === round3(from)) return null
  return { ...draftBody, tempo: fixedTempo(draftBody.tempo, round3(currentBpm)), downbeat: { mode: 'anchor', anchor_seconds: anchor, confirmed_by_artist: true } }
}

/** The onset (accent) nearest the playhead, else the nearest beat, within 70 ms; else the playhead itself. */
function musicBeatHereTime(playhead, analysis) {
  if (typeof playhead !== 'number' || !Number.isFinite(playhead)) return null
  const timeOf = value => (typeof value === 'number' ? value : value && Number.isFinite(Number(value.time)) ? Number(value.time) : null)
  const nearest = list => {
    let best = null
    for (const value of Array.isArray(list) ? list : []) {
      const time = timeOf(value)
      if (time === null) continue
      const distance = Math.abs(time - playhead)
      if (distance <= MUSIC_BEAT_HERE_SNAP_SECONDS && (!best || distance < best.distance)) best = { time, distance }
    }
    return best
  }
  const hit = nearest(analysis?.accents)
  if (hit) return { time: round3(hit.time), kind: 'accent' }
  const beat = nearest(analysis?.beats)
  if (beat) return { time: round3(beat.time), kind: 'beat' }
  return { time: round3(playhead), kind: 'playhead' }
}

function musicBeatHereBody(draftBody, currentBpm, playhead, analysis) {
  if (!draftBody || !draftBody.tempo || !draftBody.downbeat) return null
  if (typeof currentBpm !== 'number' || !Number.isFinite(currentBpm)) return null
  const at = musicBeatHereTime(playhead, analysis)
  if (!at) return null
  return { body: { ...draftBody, tempo: fixedTempo(draftBody.tempo, round3(currentBpm)), downbeat: { mode: 'anchor', anchor_seconds: at.time, confirmed_by_artist: true } }, at }
}

export { musicGridCurrentBpm, MUSIC_BEAT_HERE_SNAP_SECONDS, MUSIC_GRID_NUDGE_MS, MUSIC_TEMPO_FACTORS, musicBeatHereBody, musicBeatHereTime, musicGridNudgeBody, musicTempoFactor, musicTempoFactorBody, musicTempoFactorBpm };
