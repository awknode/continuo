// fs-beat S2: ONE trust value for the detected tempo. The Music head (mpro facts),
// the Tempo & meter inspector and the bridge snapshot all read it, so they can never
// disagree again ("tempo unsure" in the head vs "sure" in the inspector).
//
// Evidence order: the analysis' own tempo status and confidence (calibrated on held-out
// data, backend music_core/beat_calibration.py); without an analysis, the evidence family
// status and the confidence of the candidate the grid uses.
const MUSIC_TEMPO_SURE = 0.5

// Short on purpose: every title in Music stays within 8 words (R-18, checks/page-live/music.cjs).
const MUSIC_TEMPO_REASONS = {
  tempo_changes: 'tempo changes',
  double_time_rival: 'half/double time?',
  weak_beats: 'weak beats',
  too_few_beats: 'too few beats',
  no_pulse: 'no steady pulse',
  low_confidence: 'low confidence',
  catalogue: 'catalogue unsure',
  steady: 'steady beats'
}

// The head's title: why it is not sure and where to fix it (<= 8 words).
function tempoTrustTitle(trust) {
  if (trust.reason_code === 'low_confidence' || !trust.reason) return `${trust.word === 'varies' ? 'Varies' : 'Unsure'}: low confidence`
  return `${trust.word === 'varies' ? 'Varies' : 'Unsure'}: ${trust.reason}`
}

function musicNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function musicSelectedTempoCandidate(evidence) {
  const tempo = evidence?.families?.tempo
  const rows = Array.isArray(tempo?.candidates) ? tempo.candidates : []
  return rows.find(row => row?.selected_for_grid === true) || rows[0] || null
}

function tempoTrust(analysis, evidence) {
  const global = analysis && typeof analysis.tempo_global === 'object' ? analysis.tempo_global : null
  const family = evidence?.families?.tempo || null
  const candidate = musicSelectedTempoCandidate(evidence)
  const bpm = musicNumber(global?.bpm) ?? musicNumber(candidate?.bpm)
  const status = global?.status || (family?.status === 'unavailable' ? 'none' : family?.status === 'ambiguous' ? 'ambiguous' : family ? 'fixed' : null)
  const confidence = global ? musicNumber(global.confidence) : musicNumber(candidate?.confidence)
  const code = typeof global?.reason === 'string' ? global.reason : null
  const out = (word, reasonCode) => ({ word, reason: MUSIC_TEMPO_REASONS[reasonCode] || '', reason_code: reasonCode, confidence })
  if (bpm === null || status === 'none' || status === null) return out('unknown', code || 'no_pulse')
  if (status === 'variable') return out('varies', code || 'tempo_changes')
  if (status === 'ambiguous') return out('unsure', code || (global?.source === 'recording_catalog' ? 'catalogue' : 'low_confidence'))
  if (confidence === null || confidence < MUSIC_TEMPO_SURE) return out('unsure', 'low_confidence')
  return out('sure', code || 'steady')
}

// The head's one word for a trust value ('' when sure: the BPM alone says it).
function tempoTrustNote(trust) {
  return trust.word === 'unsure' ? 'tempo unsure' : trust.word === 'varies' ? 'tempo varies' : ''
}

// Grid drawn dashed with "unsure" whenever the tempo or the meter is not sure (never hidden).
function musicGridUnsure(analysis, trust) {
  const meter = analysis?.meter
  return trust.word !== 'sure' || (meter?.status && meter.status !== 'fixed')
}

// "basic" when beats came from the librosa fallback (Beat This! engine not installed or failed).
function musicBeatEngineFact(analysis) {
  const engine = analysis?.engine
  if (!engine || typeof engine !== 'object') return null
  if (engine.id === 'beat_this') return { id: 'beat_this', decoder: engine.decoder || null, fallback: false, text: 'Beat This!' }
  return { id: 'librosa_v6', decoder: null, fallback: true, reason: engine.fallback_reason || null, text: 'basic beat finder' }
}

// p12-audb (AUD-019): the title of the one tempo readout (the Audio header): whose tempo it is, how sure, which engine.
function musicTempoTitle(trust, analysis, own = false) {
  if (own) return 'My tempo' // w20-song AUD-008: one word for the artist's tempo (UI standard: ✓ My tempo)
  const engine = musicBeatEngineFact(analysis)
  // p13-aud item 3: the "?" mark's reason lives in the title (the toolbar word is gone on the Audio page).
  const why = trust.word === 'unsure' || trust.word === 'varies' ? ` · ${trust.reason || 'low confidence'}` : ''
  return `Detected tempo · ${trust.word}${why}${engine && !engine.fallback ? ' · Beat This!' : ''}`
}

export { MUSIC_TEMPO_REASONS, MUSIC_TEMPO_SURE, musicBeatEngineFact, musicGridUnsure, musicTempoTitle, tempoTrust, tempoTrustNote, tempoTrustTitle }
