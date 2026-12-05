// Migrated declarations: original text and comments preserved.
import { MUSIC_TIMING_MIXED_REGION_LIMIT } from "./music-timing-preview-debounce-ms.js";

const MUSIC_TIMING_METER_NUMERATOR_MIN = 1;
const MUSIC_TIMING_METER_NUMERATOR_MAX = 32;
const MUSIC_TIMING_METER_DENOMINATORS = [1, 2, 4, 8, 16];

function musicTimingMeterEvidenceStatement(evidenceMeter) {
  const family = evidenceMeter && typeof evidenceMeter === 'object' && !Array.isArray(evidenceMeter) ? evidenceMeter : null
  const candidates = family && Array.isArray(family.candidates) ? family.candidates : []
  for (const candidate of candidates) {
    const beatsPerBar = candidate && typeof candidate === 'object' ? candidate.beats_per_bar : null
    if (Number.isInteger(beatsPerBar) && beatsPerBar >= 1) {
      return `Detected: ${beatsPerBar} beats per bar · note value unsure`
    }
  }
  const legacy = family && family.legacy_selected && typeof family.legacy_selected === 'object' ? family.legacy_selected : null
  const legacyBeats = legacy ? legacy.beats_per_bar : null
  if (Number.isInteger(legacyBeats) && legacyBeats >= 1) {
    return `Detected: ${legacyBeats} beats per bar · note value unsure`
  }
  return 'No detected meter.'
}

function musicTimingFixedMeterLabel(numerator, denominator) {
  if (!Number.isInteger(numerator) || numerator < MUSIC_TIMING_METER_NUMERATOR_MIN || numerator > MUSIC_TIMING_METER_NUMERATOR_MAX) {
    return null
  }
  if (!MUSIC_TIMING_METER_DENOMINATORS.includes(denominator)) return null
  return `${numerator}/${denominator}`
}

function musicTimingNewMeterRegionId() {
  const alphabet = '0123456789abcdef'
  let suffix = ''
  for (let index = 0; index < 16; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * 16)]
  }
  return `meter.artist.${suffix}`
}

function musicTimingValidateMeterRegion(entry, duration) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('mixed meter region must be an object')
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
    throw new Error('mixed meter regions require a finite track duration')
  }
  const start = entry.start_seconds
  const end = entry.end_seconds
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0 || start > duration) {
    throw new Error('mixed meter region start_seconds must be finite song time in range')
  }
  if (typeof end !== 'number' || !Number.isFinite(end) || end < 0 || end > duration) {
    throw new Error('mixed meter region end_seconds must be finite song time in range')
  }
  if (!(start < end)) throw new Error('mixed meter region start_seconds must be before end_seconds')
  if (!Number.isInteger(entry.numerator) || entry.numerator < MUSIC_TIMING_METER_NUMERATOR_MIN || entry.numerator > MUSIC_TIMING_METER_NUMERATOR_MAX) {
    throw new Error('mixed meter region numerator must be an integer from 1 to 32')
  }
  if (!MUSIC_TIMING_METER_DENOMINATORS.includes(entry.denominator)) {
    throw new Error('mixed meter region denominator must be one of 1, 2, 4, 8, 16')
  }
  return { start_seconds: start, end_seconds: end, numerator: entry.numerator, denominator: entry.denominator }
}

function musicTimingAddMeterRegion(regions, entry, duration) {
  const current = Array.isArray(regions) ? regions.map(region => ({ ...region })) : []
  if (current.length >= MUSIC_TIMING_MIXED_REGION_LIMIT) {
    throw new Error('mixed meter supports at most 256 regions')
  }
  const validated = musicTimingValidateMeterRegion(entry, duration)
  current.push({ region_id: musicTimingNewMeterRegionId(), ...validated, confirmed_by_artist: false })
  current.sort((left, right) => left.start_seconds - right.start_seconds)
  return current
}

function musicTimingEditMeterRegion(regions, regionId, patch, duration) {
  if (!Array.isArray(regions)) throw new Error('mixed meter regions must be an array')
  const index = regions.findIndex(region => region && region.region_id === regionId)
  if (index < 0) throw new Error(`unknown mixed meter region: ${String(regionId)}`)
  const source = { ...(regions[index] || {}) }
  const merged = {
    start_seconds: patch && patch.start_seconds !== undefined ? patch.start_seconds : source.start_seconds,
    end_seconds: patch && patch.end_seconds !== undefined ? patch.end_seconds : source.end_seconds,
    numerator: patch && patch.numerator !== undefined ? patch.numerator : source.numerator,
    denominator: patch && patch.denominator !== undefined ? patch.denominator : source.denominator
  }
  const validated = musicTimingValidateMeterRegion(merged, duration)
  const next = regions.map(region => ({ ...(region || {}) }))
  next[index] = { ...source, ...validated, region_id: source.region_id }
  next.sort((left, right) => left.start_seconds - right.start_seconds)
  return next
}

function musicTimingRemoveMeterRegion(regions, regionId) {
  if (!Array.isArray(regions)) throw new Error('mixed meter regions must be an array')
  return regions.filter(region => !region || region.region_id !== regionId).map(region => ({ ...(region || {}) }))
}

const MUSIC_TIMING_BEAT_TOLERANCE = 1e-6;
const MUSIC_TIMING_SONG_TIME_DECIMALS = 9;

function musicTimingSequenceTimes(sequence) {
  if (!Array.isArray(sequence)) return []
  const times = []
  for (const entry of sequence) {
    const time = entry && typeof entry === 'object' ? entry.time_seconds : entry
    if (typeof time === 'number' && Number.isFinite(time)) times.push(time)
  }
  return times
}

function musicTimingSnapToSequence(sequence, playheadSeconds) {
  if (typeof playheadSeconds !== 'number' || !Number.isFinite(playheadSeconds)) {
    return { error: 'Playhead must be a finite song time.' }
  }
  const times = musicTimingSequenceTimes(sequence)
  if (times.length === 0) return { error: 'No beats are available to snap to.' }
  let best = Infinity
  for (const time of times) {
    const distance = Math.abs(time - playheadSeconds)
    if (distance < best) best = distance
  }
  const winners = times.filter(time => Math.abs(time - playheadSeconds) <= best + 1e-9)
  if (winners.length !== 1) {
    return { error: 'Nearest beat is tied.' }
  }
  return { time: winners[0], delta: winners[0] - playheadSeconds }
}

function musicTimingSnapAnnouncement(snap) {
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return null
  if (typeof snap.time !== 'number' || !Number.isFinite(snap.time)) return null
  if (typeof snap.delta !== 'number' || !Number.isFinite(snap.delta)) return null
  const position = snap.delta === 0 ? 'at the playhead' : `${Math.abs(snap.delta).toFixed(3)} s ${snap.delta < 0 ? 'before' : 'after'} playhead`
  return `Bar 1 snapped to ${snap.time.toFixed(3)} s · ${position}`
}

function musicTimingCanonicalSongTime(value, duration) {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return null
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!text) return null
  const parsed = Number(text)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > duration) return null
  const factor = 10 ** MUSIC_TIMING_SONG_TIME_DECIMALS
  const quantized = Math.round(parsed * factor) / factor
  return quantized === 0 ? 0 : quantized
}

function musicTimingDetectedAnchorError(anchorSeconds, sequence) {
  if (typeof anchorSeconds !== 'number' || !Number.isFinite(anchorSeconds)) {
    return 'Anchor must be a finite song time.'
  }
  const times = musicTimingSequenceTimes(sequence)
  if (times.length === 0) return 'No detected beats are available.'
  const matches = times.filter(time => Math.abs(time - anchorSeconds) <= MUSIC_TIMING_BEAT_TOLERANCE)
  if (matches.length === 0) return 'Anchor is off the detected grid; no preview was requested.'
  if (matches.length > 1) return `Anchor matches ${matches.length} detected beats.`
  return null
}

function musicGhostGridEvents(layer) {
  if (!layer || typeof layer !== 'object' || Array.isArray(layer)) return null
  return {
    beats: Array.isArray(layer.beats) ? layer.beats : [],
    downbeats: Array.isArray(layer.downbeats) ? layer.downbeats : [],
    bars: Array.isArray(layer.bars) ? layer.bars : []
  }
}

const MUSIC_TIMING_BEAT_UNIT_LABELS = {
  quarter: 'Quarter',
  eighth: 'Eighth',
  dotted_quarter: 'Dotted quarter',
  half: 'Half'
};

const MUSIC_TIMING_TEMPO_MODES = [
  { mode: 'inherit', label: 'Use detected' },
  { mode: 'fixed', label: 'Fixed' },
  { mode: 'variable', label: 'Variable' },
  { mode: 'no_pulse', label: 'Free time' }
];

const MUSIC_TIMING_METER_MODES = [
  { mode: 'inherit', label: 'Use detected' },
  { mode: 'fixed', label: 'Fixed' },
  { mode: 'mixed', label: 'Mixed' },
  { mode: 'none', label: 'No meter' }
];

const MUSIC_TIMING_DOWNBEAT_MODES = [
  { mode: 'inherit', label: 'Use detected' },
  { mode: 'anchor', label: 'At a time' },
  { mode: 'none', label: 'No bar 1' }
];

export { MUSIC_TIMING_BEAT_TOLERANCE, MUSIC_TIMING_BEAT_UNIT_LABELS, MUSIC_TIMING_DOWNBEAT_MODES, MUSIC_TIMING_METER_DENOMINATORS, MUSIC_TIMING_METER_MODES, MUSIC_TIMING_METER_NUMERATOR_MAX, MUSIC_TIMING_METER_NUMERATOR_MIN, MUSIC_TIMING_SONG_TIME_DECIMALS, MUSIC_TIMING_TEMPO_MODES, musicGhostGridEvents, musicTimingAddMeterRegion, musicTimingCanonicalSongTime, musicTimingDetectedAnchorError, musicTimingEditMeterRegion, musicTimingFixedMeterLabel, musicTimingMeterEvidenceStatement, musicTimingNewMeterRegionId, musicTimingRemoveMeterRegion, musicTimingSequenceTimes, musicTimingSnapAnnouncement, musicTimingSnapToSequence, musicTimingValidateMeterRegion };
