// Migrated declarations: original text and comments preserved.
import { FwIcon } from "../../shared/ui/icons.js";
import { DURATION_MAX, FPS } from "../../shared/util/constants.js";
import { useState } from "../../shared/util/react.js";
import { musicTimingDetectedBeatsPerBar } from "../timing/music-timing-detected.js";
import { MUSIC_TIMING_BEAT_UNIT_LABELS, MUSIC_TIMING_DOWNBEAT_MODES, MUSIC_TIMING_METER_DENOMINATORS, MUSIC_TIMING_METER_MODES, MUSIC_TIMING_METER_NUMERATOR_MAX, MUSIC_TIMING_TEMPO_MODES, musicGhostGridEvents, musicTimingAddMeterRegion, musicTimingCanonicalSongTime, musicTimingDetectedAnchorError, musicTimingMeterEvidenceStatement, musicTimingRemoveMeterRegion, musicTimingSnapAnnouncement, musicTimingSnapToSequence } from "../timing/music-timing-meter-numerator-min.js";
import { musicGhostDraftLayer, musicGhostPreviewLabel, musicGhostRefreshLabel, musicGhostSavedLabel, musicGhostSavedLayer, musicTimingBeatUnitChoices, musicTimingHalfDoubleBpm, musicTimingParseBpm, musicTimingTempoCandidates } from "../timing/music-timing-preview-debounce-ms.js";
import { tempoTrust } from "../timing/tempo-trust.js";
import { MUSIC_GRID_NUDGE_MS, MUSIC_TEMPO_FACTORS, musicTempoFactorBpm } from "../timing/grid-corrections.js";
import { musicNormalizeSelection } from "../transport/music-transport-transition.js";
import { jsx, jsxs } from "react/jsx-runtime";


// w17-ainspb item 2 (DESIGN Time in text: Audio writes positions as m:ss.mmm): the Bar 1 field reads and writes that one
// format, the same as its section head; a plain number of seconds is still accepted when typed.
const barClock = v => { const t = Number(v); if (v === null || v === undefined || v === '' || !Number.isFinite(t) || t < 0) return ''; const ms = Math.round(t * 1000); return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}` }
const barSeconds = text => { const m = /^\s*(\d+):([0-5]?\d(?:\.\d*)?)\s*$/.exec(String(text)); return m ? String(Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000) / 1000) : String(text).trim() }

function MusicTimingInspector({
  draftBody,
  evidence,
  playheadRef,
  durationSeconds,
  sequenceTimes,
  onEdit,
  dirty = false,
  saveEligibility = null,
  saveTarget = null,
  saveBusy = false,
  saveConflict = null,
  recoveryBusy = false,
  mapRefreshPending = false,
  onSave,
  onDiscard,
  onReloadLatest,
  onReviewLatest,
  onRetryMapRefresh,
  trust = null,
  onGridCorrect = null,
  detectedBarOne = null,
  detectedBeatsPerBar = null,
  onSaveSoon = null,
  which = 'tempo'
}) {
  const tempo = draftBody && typeof draftBody === 'object' && draftBody.tempo && typeof draftBody.tempo === 'object' ? draftBody.tempo : null
  const meter = draftBody && typeof draftBody === 'object' && draftBody.meter && typeof draftBody.meter === 'object' ? draftBody.meter : null
  const downbeat = draftBody && typeof draftBody === 'object' && draftBody.downbeat && typeof draftBody.downbeat === 'object' ? draftBody.downbeat : null
  const [bpmText, setBpmText] = useState(tempo && tempo.bpm !== null && tempo.bpm !== undefined ? String(tempo.bpm) : '')
  const [bpmError, setBpmError] = useState('')
  const [numeratorText, setNumeratorText] = useState(meter && meter.numerator !== null && meter.numerator !== undefined ? String(meter.numerator) : '')
  const [denominatorText, setDenominatorText] = useState(meter && meter.denominator !== null && meter.denominator !== undefined ? String(meter.denominator) : '')
  const [meterError, setMeterError] = useState('')
  const [anchorText, setAnchorText] = useState(downbeat && downbeat.anchor_seconds !== null && downbeat.anchor_seconds !== undefined ? barClock(downbeat.anchor_seconds) : '')
  const [anchorError, setAnchorError] = useState('')
  const [barError, setBarError] = useState('')
  const [barNotice, setBarNotice] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const [gridMs, setGridMs] = useState(0)
  if (!tempo || !meter || !downbeat || typeof onEdit !== 'function') return null
  const duration = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0
  const recoveryDisabled = saveBusy === true || recoveryBusy === true
  const readPlayhead = () => {
    if (typeof playheadRef === 'number' && Number.isFinite(playheadRef)) return playheadRef
    const current = playheadRef && typeof playheadRef === 'object' ? playheadRef.current : null
    return typeof current === 'number' && Number.isFinite(current) ? current : null
  }
  const commitTempo = nextTempo => onEdit({ ...draftBody, tempo: { ...tempo, ...nextTempo } })
  const commitMeter = nextMeter => onEdit({ ...draftBody, meter: { ...meter, ...nextMeter } })
  const commitDownbeat = nextDownbeat => onEdit({ ...draftBody, downbeat: { ...downbeat, ...nextDownbeat } })
  const commitTempoMode = mode => {
    if (mode === 'fixed') {
      commitTempo({
        mode,
        bpm: tempo.bpm !== null && tempo.bpm !== undefined ? tempo.bpm : musicTimingParseBpm(bpmText),
        grid_source: tempo.grid_source === 'inherit' ? 'regular_grid' : tempo.grid_source,
        confirmed_by_artist: true
      })
      return
    }
    if (mode === 'no_pulse') {
      commitTempo({ mode, selected_candidate_id: null, bpm: null, grid_source: 'inherit', confirmed_by_artist: true })
      return
    }
    if (mode === 'variable') {
      commitTempo({ mode, bpm: null, grid_source: tempo.grid_source === 'regular_grid' ? 'inherit' : tempo.grid_source, confirmed_by_artist: true })
      return
    }
    commitTempo({ mode, bpm: null, confirmed_by_artist: false })
  }
  const commitBpmText = text => {
    setBpmText(text)
    if (!text.trim()) {
      setBpmError('')
      return
    }
    const parsed = musicTimingParseBpm(text)
    if (parsed === null) {
      setBpmError('BPM outside 20–400.')
      return
    }
    setBpmError('')
    commitTempo({ mode: 'fixed', bpm: parsed, grid_source: tempo.grid_source === 'inherit' ? 'regular_grid' : tempo.grid_source, confirmed_by_artist: true })
  }
  const resetTempo = () => {
    setBpmText('')
    setBpmError('')
    onEdit({
      ...draftBody,
      tempo: { mode: 'inherit', selected_candidate_id: null, bpm: null, beat_unit: tempo.beat_unit, grid_source: 'inherit', confirmed_by_artist: false }
    })
  }
  const commitMeterMode = mode => {
    if (mode === 'fixed') {
      commitMeter({
        mode,
        numerator: meter.numerator !== null && meter.numerator !== undefined ? meter.numerator : 4,
        denominator: meter.denominator !== null && meter.denominator !== undefined ? meter.denominator : 4,
        regions: [],
        confirmed_by_artist: true
      })
      return
    }
    if (mode === 'mixed') {
      const regions = Array.isArray(meter.regions) ? meter.regions : []
      if (!regions.length) {
        setMeterError('Mixed needs at least one region.')
        return
      }
      setMeterError('')
      commitMeter({ mode, numerator: null, denominator: null, regions, confirmed_by_artist: true })
      return
    }
    setMeterError('')
    commitMeter({ mode, numerator: null, denominator: null, regions: [], confirmed_by_artist: mode !== 'inherit' })
  }
  const commitFixedMeterText = (nextNumeratorText, nextDenominatorText) => {
    setNumeratorText(nextNumeratorText)
    setDenominatorText(nextDenominatorText)
    const numerator = Number(nextNumeratorText.trim())
    const denominator = Number(nextDenominatorText.trim())
    if (!Number.isInteger(numerator) || numerator < 1 || numerator > 32 || ![1, 2, 4, 8, 16].includes(denominator)) {
      setMeterError('Beats per bar outside 1–32 or beat value not 1, 2, 4, 8 or 16.')
      return
    }
    setMeterError('')
    commitMeter({ mode: 'fixed', numerator, denominator, regions: [], confirmed_by_artist: true })
  }
  const resetMeter = () => {
    setNumeratorText('')
    setDenominatorText('')
    setMeterError('')
    onEdit({
      ...draftBody,
      meter: { mode: 'inherit', numerator: null, denominator: null, regions: [], confirmed_by_artist: false }
    })
  }
  const addRegionAtPlayhead = () => {
    const playhead = readPlayhead()
    if (playhead === null) {
      setMeterError('Playhead is not available.')
      return
    }
    if (duration <= 0) {
      setMeterError('Song not analysed.')
      return
    }
    const snap = musicTimingSnapToSequence(sequenceTimes, playhead)
    if (snap.error) {
      setMeterError(snap.error)
      return
    }
    const end = Math.min(snap.time + 4, duration)
    if (!(end > snap.time)) {
      setMeterError('No room for a region at the playhead.')
      return
    }
    try {
      const next = musicTimingAddMeterRegion(
        Array.isArray(meter.regions) ? meter.regions : [],
        { start_seconds: snap.time, end_seconds: end, numerator: 4, denominator: 4 },
        duration
      )
      setMeterError('')
      commitMeter({ mode: 'mixed', numerator: null, denominator: null, regions: next, confirmed_by_artist: true })
    } catch (error) {
      setMeterError(error && error.message ? error.message : 'Region is invalid.')
    }
  }
  const snapBarOne = () => {
    const playhead = readPlayhead()
    if (playhead === null) {
      setBarError('Playhead is not available.')
      setBarNotice('')
      return
    }
    const snap = musicTimingSnapToSequence(sequenceTimes, playhead)
    if (snap.error) {
      setBarError(snap.error)
      setBarNotice('')
      return
    }
    setBarError('')
    commitDownbeat({ mode: 'anchor', anchor_seconds: snap.time, confirmed_by_artist: true })
    setBarNotice(musicTimingSnapAnnouncement(snap))
  }
  const commitAnchorText = text => {
    setAnchorText(text)
    if (!text.trim()) {
      setAnchorError('')
      return
    }
    const seconds = barSeconds(text)
    if (tempo.grid_source === 'detected_beats') {
      const parsed = Number(seconds)
      const detectedAnchorProblem = musicTimingDetectedAnchorError(parsed, sequenceTimes)
      if (detectedAnchorProblem) {
        setAnchorError(detectedAnchorProblem)
        return
      }
      setAnchorError('')
      commitDownbeat({ mode: 'anchor', anchor_seconds: parsed, confirmed_by_artist: true })
      return
    }
    const canonical = musicTimingCanonicalSongTime(seconds, duration)
    if (canonical === null) {
      setAnchorError('Time outside the track.')
      return
    }
    setAnchorError('')
    commitDownbeat({ mode: 'anchor', anchor_seconds: canonical, confirmed_by_artist: true })
    setBarNotice(`Bar 1 set to ${barClock(canonical)} · grid re-phased`)
  }
  const resetDownbeat = () => {
    setAnchorText('')
    setAnchorError('')
    setBarError('')
    setBarNotice('')
    onEdit({
      ...draftBody,
      downbeat: { mode: 'inherit', anchor_seconds: null, confirmed_by_artist: false }
    })
  }
  const candidates = musicTimingTempoCandidates(evidence)
  const evidenceMeter = evidence && typeof evidence === 'object' && evidence.families && typeof evidence.families === 'object' ? evidence.families.meter : null
  const sectionClass = 'flex flex-col gap-1'
  const hintClass = 'text-xs text-(--ui-text-secondary)'
  const errorClass = 'text-xs text-(--ui-text-secondary)'
  const rowClass = 'mti-row'
  // R-15: one step. An edited value IS the artist's choice (confirmed_by_artist
  // rides along with the edit); Reset returns to the detected value. Save still
  // goes through the same expected_revision write, so a conflict is caught as before.
  const mine = { confirmed_by_artist: true }
  // The value ÷2 / ×2 act on: what the field holds, else the draft, else the detected tempo.
  const currentBpm = musicTimingParseBpm(bpmText) ?? (Number.isFinite(tempo.bpm) ? tempo.bpm : candidates.length ? candidates[0].bpm : null)
  const half = musicTimingHalfDoubleBpm(currentBpm, 'half')
  const double = musicTimingHalfDoubleBpm(currentBpm, 'double')
  // M-124: x1/2 and x2 are one-press corrections like Rekordbox's: the tempo is written at once
  // (/music/interpretation, the agent's continuo_music_interpretation_write) as soon as its preview is back.
  const setFixedBpm = bpm => {
    setBpmText(String(bpm))
    setBpmError('')
    const grid_source = tempo.grid_source === 'inherit' ? 'regular_grid' : tempo.grid_source
    // A regular grid needs a Bar 1 (music_core contracts): a song with no detected downbeat gets Bar 1 on its first beat.
    const timeOf = v => Number(v && typeof v === 'object' ? (v.time_seconds ?? v.time) : v)
    const firstBeat = Number.isFinite(detectedBarOne) ? detectedBarOne : Array.isArray(sequenceTimes) && sequenceTimes.length ? timeOf(sequenceTimes[0]) : null
    // The contract reads Bar 1 from the Evidence downbeats family (not from the map), so that family decides.
    const evDown = evidence && evidence.families && evidence.families.downbeats
    const noDetectedBarOne = evDown ? (evDown.status === 'unavailable' || !Array.isArray(evDown.events) || !evDown.events.length) : detectedBarOne === null
    const needsBarOne = grid_source === 'regular_grid' && downbeat.mode === 'inherit' && noDetectedBarOne && Number.isFinite(firstBeat)
    const nextTempo = { ...tempo, mode: 'fixed', bpm, ...mine, grid_source }
    const next = needsBarOne
      ? onEdit({ ...draftBody, tempo: nextTempo, downbeat: { mode: 'anchor', anchor_seconds: Math.round(firstBeat * 1000) / 1000, confirmed_by_artist: true } })
      : commitTempo(nextTempo)
    if (needsBarOne) setAnchorText(barClock(Math.round(firstBeat * 1000) / 1000))
    if (next && typeof onSaveSoon === 'function') onSaveSoon()
  }
  // fs-beat S2: the candidate the grid uses shows the ONE trust word the head shows (tempo-trust.js).
  const shared = trust || tempoTrust(null, evidence)
  const inUse = candidates.find(c => tempo.selected_candidate_id && c.candidate_id === tempo.selected_candidate_id) || candidates.find(c => c.selected_for_grid) || candidates[0]
  const regionRows = (Array.isArray(meter.regions) ? meter.regions : []).map(region => jsxs('div', {
    className: rowClass,
    children: [
      jsx('p', {
        className: hintClass,
        children: `${region.start_seconds}–${region.end_seconds} s · ${region.numerator}/${region.denominator}`
      }, `region-${region.region_id}`),
      jsx('button', {
        type: 'button',
        className: 'fw-btn fw-btn-ghost mti-t',
        'aria-label': `Remove region ${region.region_id}`,
        title: 'Remove this meter region',
        onClick: () => commitMeter({ mode: 'mixed', regions: musicTimingRemoveMeterRegion(meter.regions, region.region_id) }),
        children: 'Remove'
      }, `remove-${region.region_id}`)
    ]
  }, `mixed-${region.region_id}`))
  // fs-music5: with "Use detected" and nothing typed the selects show the detected beats per bar (greyed);
  // the note value is not detected (it does not change the grid), so it reads "?" with that reason in its title.
  const detectedBeats = musicTimingDetectedBeatsPerBar(evidenceMeter) ?? (Number.isInteger(detectedBeatsPerBar) ? detectedBeatsPerBar : null)
  const showDetectedMeter = meter.mode === 'inherit' && !numeratorText && !denominatorText && detectedBeats !== null && detectedBeats <= MUSIC_TIMING_METER_NUMERATOR_MAX
  const numeratorValue = meter.mode === 'fixed' && Number.isInteger(meter.numerator) ? meter.numerator : (Number(numeratorText) || (showDetectedMeter ? detectedBeats : ''))
  const denominatorValue = meter.mode === 'fixed' && Number.isInteger(meter.denominator) ? meter.denominator : (Number(denominatorText) || '')
  const setMeterPart = (part, value) => {
    const numerator = part === 'numerator' ? value : (Number(numeratorValue) || 4)
    const denominator = part === 'denominator' ? value : (Number(denominatorValue) || 4)
    setNumeratorText(String(numerator)); setDenominatorText(String(denominator)); setMeterError('')
    commitMeter({ mode: 'fixed', numerator, denominator, regions: [], ...mine })
  }
  // w17-ainsp item 2 (Tafel 2 D2.s2a `tempoBody`; charta audio decision 14 "every edit is stored at once, one undo step";
  // reference: Logic's / Ableton's tempo and signature fields store on change, Undo takes them back): the timing editor
  // as three inspector parts on the shared blocks (fw-prow label column, fw-select, fw-num with unit and steppers,
  // fw-seg in look A, ghost icon buttons). No Save / Discard: the page stores every edit (onEdit) itself.
  const part = which || 'tempo'
  const row = (label, children, key, extra = {}) => jsxs('div', { className: 'fw-prow', ...extra, children: [jsx('span', { className: 'fw-lbl', title: extra.title, children: label }, 'l'), jsx('div', { className: 'fw-pctl mti-ctl', children }, 'c')] }, key)
  const ghost = (key, icon, label, title, onClick, extra = {}) => jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'aria-label': label, title, onClick, ...extra, children: jsx(FwIcon, { name: icon }) }, key)
  const textBtn = (key, text, label, title, onClick, extra = {}) => jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost mti-t', 'aria-label': label, title, onClick, ...extra, children: text }, key)
  const segOf = (key, label, items) => jsx('div', { className: 'fw-seg is-fill', role: 'group', 'aria-label': label, children: items.map(it => jsx('button', { type: 'button', className: 'fw-seg-b', 'aria-pressed': it.on, 'aria-label': it.aria, title: it.title || it.text, onClick: it.onClick, children: it.text }, it.id)) }, key)
  const num = ({ id, value, label, unit, onText, down, up, placeholder, key, testid }) => jsxs('span', { className: 'fw-num mti-num', 'data-testid': testid, children: [
    jsx('input', { id, value, inputMode: 'decimal', 'aria-label': label, placeholder, onChange: event => onText(String(event.target.value)) }, 'i'),
    unit ? jsx('span', { className: 'fw-num-u', 'aria-hidden': 'true', children: unit }, 'u') : null,
    down ? jsx('button', { type: 'button', className: 'fw-num-b', 'aria-label': down.label, title: down.label, disabled: down.disabled, onClick: down.onClick, children: jsx(FwIcon, { name: 'minus' }) }, 'd') : null,
    up ? jsx('button', { type: 'button', className: 'fw-num-b', 'aria-label': up.label, title: up.label, disabled: up.disabled, onClick: up.onClick, children: jsx(FwIcon, { name: 'plus' }) }, 'p') : null
  ] }, key)
  const conflictBox = saveConflict
    ? jsxs('div', { className: 'mti-conflict', role: 'alert', 'aria-label': 'Timing save conflict', children: [
        jsx('span', { className: 'mti-meta', children: 'Changed elsewhere' }, 'm'),
        typeof onReloadLatest === 'function' ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary', 'aria-label': 'Reload latest', disabled: recoveryDisabled, onClick: onReloadLatest, children: 'Reload latest' }, 'r') : null,
        typeof onReviewLatest === 'function' ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost mti-t', 'aria-label': 'Review latest and reapply', disabled: recoveryDisabled, onClick: onReviewLatest, children: 'Review' }, 'v') : null
      ] }, 'conflict')
    : null
  const retry = mapRefreshPending === true && typeof onRetryMapRefresh === 'function'
    ? row('Map', jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary', 'aria-label': 'Retry Map refresh', disabled: recoveryDisabled, onClick: onRetryMapRefresh, children: 'Retry' }), 'retry')
    : null
  // The one unsure mark at the tempo (AUD-009): the trust the head shows; its reason in the tooltip.
  const unsure = shared && shared.word !== 'sure'
    ? jsx('span', { className: 'mti-unsure-mark', 'data-testid': 'mti-unsure', role: 'img', 'aria-label': 'Tempo unsure', title: `Unsure${shared.reason ? `: ${shared.reason}` : ''}`, children: '?' }, 'unsure')
    : null
  const shownBpm = bpmText || (tempo.mode === 'inherit' && inUse ? String(Math.round(Number(inUse.bpm) * 10) / 10) : '')
  const stepBpm = delta => { const base = musicTimingParseBpm(bpmText) ?? currentBpm; if (base === null) return; commitBpmText(String(Math.round((base + delta) * 10) / 10)) }
  const factorBtn = entry => { const next = musicTempoFactorBpm(currentBpm, entry.id); return { entry, next, onClick: () => { setMoreOpen(false); const r = onGridCorrect('factor', entry.id); if (r && r.ok) { setBpmText(String(r.body.tempo.bpm)); setBpmError('') } } } }
  if (part === 'tempo') return jsxs('div', { className: 'mti mti-part', 'data-part': 'tempo', 'data-trust': shared && shared.word ? (shared.word === 'unknown' ? 'unsure' : shared.word) : undefined, 'aria-label': 'Timing inspector', children: [
    conflictBox,
    row('Mode', jsx('select', { className: 'fw-select', 'aria-label': 'Tempo mode', title: 'Tempo mode', value: tempo.mode, onChange: event => commitTempoMode(event.target.value), children: MUSIC_TIMING_TEMPO_MODES.map(entry => jsx('option', { value: entry.mode, children: entry.mode === 'inherit' ? 'Detected' : entry.mode === 'no_pulse' ? 'Free time' : entry.label }, entry.mode)) }), 'mode'),
    row('BPM', [
      num({ id: 'timing-bpm', key: 'bpm', value: bpmText, placeholder: shownBpm, label: 'BPM in beats per minute', unit: 'BPM', onText: commitBpmText,
        down: { label: 'Slower by 0.1 BPM', onClick: () => stepBpm(-0.1), disabled: currentBpm === null }, up: { label: 'Faster by 0.1 BPM', onClick: () => stepBpm(0.1), disabled: currentBpm === null } }),
      unsure,
      jsx('span', { className: 'fw-grow' }, 'g'),
      ghost('reset', 'restore', 'Reset to detected tempo', 'Reset tempo to detected', resetTempo, { disabled: tempo.mode === 'inherit' && !tempo.confirmed_by_artist })
    ], 'bpm'),
    bpmError ? jsx('p', { className: 'mti-err', role: 'alert', children: bpmError }, 'bpm-error') : null,
    typeof onGridCorrect === 'function'
      ? row('Fix', [
          textBtn('half', '×½', `Half tempo from ${currentBpm} BPM`, half === null ? 'Half tempo is out of range' : `Half tempo: ${half} BPM (Shift+-)`, () => { if (half !== null) setFixedBpm(half) }, { disabled: half === null }),
          textBtn('double', '×2', `Double tempo from ${currentBpm} BPM`, double === null ? 'Double tempo is out of range' : `Double tempo: ${double} BPM (Shift+=)`, () => { if (double !== null) setFixedBpm(double) }, { disabled: double === null }),
          jsxs('span', { className: 'mti-more', children: [
            ghost('more', 'more', 'More ratios', 'More ratios: ×2/3, ×3/4, ×4/3, ×1.5', () => setMoreOpen(o => !o), { 'aria-expanded': moreOpen, 'aria-haspopup': 'menu', 'data-testid': 'mti-more' }),
            moreOpen ? jsx('div', { className: 'fw-menu mti-menu', role: 'menu', 'data-testid': 'mti-factors', children: MUSIC_TEMPO_FACTORS.filter(entry => !entry.agentOnly).map(e => { const f = factorBtn(e); return jsx('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i mti-icon', 'data-factor': e.id, 'aria-label': `${e.name} tempo from ${currentBpm} BPM`, title: f.next === null ? `${e.name} is out of range` : `${e.name}: ${f.next} BPM`, disabled: f.next === null, onClick: f.onClick, children: f.next === null ? e.label : `${e.label} · ${f.next}` }, e.id) }) }, 'menu') : null
          ] }, 'more'),
          // Lane w20-song (AUD-008; FILM-SUITE-UI-STANDARD.md:205 "Use as my tempo / ✓ My tempo", Rekordbox/Serato lock
          // the grid): the detected tempo becomes yours in one press (fixed at the shown BPM, stored at once like x1/2);
          // once yours the same place reads "✓ My tempo" (Reset goes back to detected).
          jsx('span', { className: 'fw-grow' }, 'g'),
          tempo.confirmed_by_artist && tempo.mode === 'fixed'
            ? jsx('span', { className: 'mti-meta', 'data-testid': 'mti-my-tempo', 'data-mine': 'true', title: `My tempo: ${currentBpm} BPM`, children: '✓ My tempo' }, 'mine')
            : textBtn('mine', 'Use as my tempo', 'Use as my tempo', currentBpm === null ? 'No tempo to use' : `Use ${currentBpm} BPM as my tempo`, () => { if (currentBpm !== null) setFixedBpm(currentBpm) }, { disabled: currentBpm === null, 'data-testid': 'mti-my-tempo', 'data-mine': 'false' })
        ], 'fix')
      : null,
    row('Beat', jsx('select', { className: 'fw-select', 'aria-label': 'Beat unit', title: 'Beat unit', value: tempo.beat_unit || 'quarter', onChange: event => commitTempo({ beat_unit: event.target.value, ...mine }), children: musicTimingBeatUnitChoices().primary.map(unit => jsx('option', { value: unit, children: MUSIC_TIMING_BEAT_UNIT_LABELS[unit] || unit }, unit)) }), 'beat'),
    typeof onGridCorrect === 'function'
      ? row('Grid', [
          num({ id: 'timing-grid', key: 'grid', testid: 'mti-grid-shift', value: String(gridMs), label: 'Grid offset in milliseconds', unit: 'ms',
            onText: text => { const v = Math.round(Number(text)); if (!Number.isFinite(v) || v === gridMs || Math.abs(v - gridMs) > 1000) return; const r = onGridCorrect('nudge', v - gridMs); if (r && r.ok) { setGridMs(v); setBpmText(String(r.body.tempo.bpm)); setAnchorText(barClock(r.body.downbeat.anchor_seconds)) } },
            down: { label: `Shift grid earlier by ${MUSIC_GRID_NUDGE_MS} ms`, onClick: () => { const r = onGridCorrect('nudge', -MUSIC_GRID_NUDGE_MS); if (r && r.ok) { setGridMs(m => m - MUSIC_GRID_NUDGE_MS); setBpmText(String(r.body.tempo.bpm)); setAnchorText(barClock(r.body.downbeat.anchor_seconds)) } } },
            up: { label: `Shift grid later by ${MUSIC_GRID_NUDGE_MS} ms`, onClick: () => { const r = onGridCorrect('nudge', MUSIC_GRID_NUDGE_MS); if (r && r.ok) { setGridMs(m => m + MUSIC_GRID_NUDGE_MS); setBpmText(String(r.body.tempo.bpm)); setAnchorText(barClock(r.body.downbeat.anchor_seconds)) } } } }),
          jsx('span', { className: 'fw-grow' }, 'g'),
          ghost('beat-here', 'metronome', 'Beat here', 'Beat here at the playhead (B)', () => { const r = onGridCorrect('beat_here'); if (r && r.ok) { setBpmText(String(r.body.tempo.bpm)); setAnchorText(barClock(r.body.downbeat.anchor_seconds)) } })
        ], 'grid')
      : null,
    retry
  ] }, 'timing-tempo')
  if (part === 'meter') return jsxs('div', { className: 'mti mti-part', 'data-part': 'meter', 'aria-label': 'Meter', children: [
    // w17-ainspb item 2: 'None' as in Bar 1's modes, so all four fit whole at 340 px; its tooltip keeps 'No meter'.
    row('Mode', segOf('meter-modes', 'Meter mode', MUSIC_TIMING_METER_MODES.map(entry => ({ id: entry.mode, text: entry.mode === 'inherit' ? 'Detected' : entry.mode === 'none' ? 'None' : entry.label, title: entry.label, aria: `Meter mode ${entry.mode}`, on: meter.mode === entry.mode, onClick: () => commitMeterMode(entry.mode) }))), 'mode'),
    row('Beats', [
      jsx('select', { className: `fw-select mti-select${showDetectedMeter ? ' is-detected' : ''}`, 'aria-label': 'Beats per bar', title: showDetectedMeter ? `Detected: ${detectedBeats} beats per bar` : musicTimingMeterEvidenceStatement(evidenceMeter) || 'Beats per bar', value: numeratorValue, 'data-detected': showDetectedMeter ? 'true' : undefined,
        onChange: event => setMeterPart('numerator', Number(event.target.value)),
        children: [numeratorValue === '' ? jsx('option', { value: '', disabled: true, children: '–' }, 'none') : null, ...Array.from({ length: MUSIC_TIMING_METER_NUMERATOR_MAX }, (_, i) => jsx('option', { value: i + 1, children: String(i + 1) }, `n${i + 1}`))] }, 'numerator'),
      jsx('span', { className: 'mti-slash', 'aria-hidden': 'true', children: '/' }, 'slash'),
      jsx('select', { className: `fw-select mti-select${showDetectedMeter ? ' is-detected' : ''}`, 'aria-label': 'Note value', title: showDetectedMeter && denominatorValue === '' ? 'Note value: not detected (grid needs none)' : 'Note value', value: denominatorValue, 'data-detected': showDetectedMeter ? 'true' : undefined,
        onChange: event => setMeterPart('denominator', Number(event.target.value)),
        children: [denominatorValue === '' ? jsx('option', { value: '', disabled: true, children: '–' }, 'none') : null, ...MUSIC_TIMING_METER_DENOMINATORS.map(value => jsx('option', { value, children: String(value) }, `d${value}`))] }, 'denominator'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      ghost('reset', 'restore', 'Reset to detected meter', 'Reset meter to detected', resetMeter, { disabled: meter.mode === 'inherit' && !meter.confirmed_by_artist })
    ], 'beats'),
    ...regionRows,
    meter.mode === 'mixed' ? row('Region', textBtn('region-add', 'Add at playhead', 'Add region at playhead', 'Start a meter region at the playhead', addRegionAtPlayhead), 'region') : null,
    meterError ? jsx('p', { className: 'mti-err', role: 'alert', children: meterError }, 'meter-error') : null
  ] }, 'timing-meter')
  return jsxs('div', { className: 'mti mti-part', 'data-part': 'bar1', 'aria-label': 'Bar 1', children: [
    row('Mode', segOf('bar1-modes', 'Bar 1 mode', MUSIC_TIMING_DOWNBEAT_MODES.map(entry => ({ id: entry.mode, text: entry.mode === 'inherit' ? 'Detected' : entry.mode === 'none' ? 'None' : entry.label, aria: `Bar 1: ${entry.label}`, on: downbeat.mode === entry.mode,
      onClick: () => commitDownbeat(entry.mode === 'anchor' ? { mode: 'anchor', anchor_seconds: downbeat.anchor_seconds, ...mine } : { mode: entry.mode, anchor_seconds: null, confirmed_by_artist: entry.mode !== 'inherit' }) }))), 'mode'),
    row('Time', [
      num({ id: 'timing-anchor', key: 'anchor', value: anchorText, label: 'Bar 1 song time in seconds', onText: commitAnchorText,
        placeholder: downbeat.mode === 'inherit' && Number.isFinite(detectedBarOne) ? barClock(detectedBarOne) : '' }),
      jsx('span', { className: 'fw-grow' }, 'g'),
      tempo.grid_source === 'detected_beats' ? ghost('snap', 'beat-here', 'Set bar 1 at playhead', 'Bar 1 at the beat nearest the playhead (B)', snapBarOne) : null,
      ghost('reset', 'restore', 'Reset bar 1 to detected', 'Reset Bar 1 to detected', resetDownbeat, { disabled: downbeat.mode === 'inherit' && !downbeat.confirmed_by_artist })
    ], 'time', { title: downbeat.mode === 'inherit' && Number.isFinite(detectedBarOne) ? `Detected: Bar 1 at ${barClock(detectedBarOne)}` : undefined }),
    anchorError ? jsx('p', { className: 'mti-err', role: 'alert', children: anchorError }, 'anchor-error') : null,
    barError ? jsx('p', { className: 'mti-err', role: 'alert', children: barError }, 'bar-error') : null,
    barNotice ? jsx('p', { className: 'fw-sr', role: 'status', children: barNotice }, 'bar-notice') : null
  ] }, 'timing-bar1')
}

// w17-ainsp item 2: the parts' own layout (positions and sizes only; the blocks' look comes from FW_CSS).
const MTI_CSS = `
.mti-part{display:flex;flex-direction:column;gap:8px;min-width:0}
.mti-ctl{min-width:0}
.mti-ctl>.fw-select{flex:1 1 auto;width:auto;min-width:0}
.mti-ctl>.fw-select.mti-select{flex:0 1 64px}
.mti-ctl>.fw-num{width:120px;flex:none}
/* The BPM / Grid / Time field: value + unit + two steppers (the shared .fw-prow rule sizes a bare 96 px field). */
.aei .fw-prow .mti-ctl.fw-pctl>.fw-num{flex:1 1 auto;width:auto;min-width:136px;max-width:176px;margin-left:0} /* w17-ainspb item 2: the value takes the room left of unit + steppers */
.mti-ctl>.fw-seg{flex:1 1 auto}
/* w17-ainspb item 2: every segment shows its whole label ("No meter" at 340 px): width by label, tight padding. */
.aei .mti-ctl>.fw-seg.is-fill>button{flex:1 1 auto;width:auto;min-width:0;padding:0 4px}
.aei .mti-ctl>.fw-btn-icon,.aei .mti-more>.fw-btn-icon{flex:none}
.fw-num>.fw-num-u{flex:none;display:flex;align-items:center;padding-right:6px;color:var(--fw-t3)}
.mti-t{min-width:var(--fw-ctl-h);padding:0 6px;font-variant-numeric:tabular-nums}
.mti-unsure-mark{flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--fw-ctl-h-sm);height:var(--fw-ctl-h-sm);color:var(--fw-warn);font-weight:600}
.mti-more{position:relative;display:inline-flex}
.mti-menu{position:absolute;right:0;top:100%;z-index:10;display:flex;flex-direction:column;min-width:160px;padding:4px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s3)}
.mti-menu>.fw-menu-i{height:var(--fw-ctl-h);padding:0 8px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);text-align:left;font:inherit;cursor:pointer}
.mti-menu>.fw-menu-i:hover:not(:disabled){background:var(--fw-hover)}
.mti-menu>.fw-menu-i:disabled{opacity:.4;cursor:default}
.mti-slash{color:var(--fw-t3)}
.mti-err{margin:0;color:var(--fw-t2)}
.mti-meta{color:var(--fw-t3)}
.mti-conflict{display:flex;align-items:center;gap:8px}
.mti-select.is-detected{color:var(--fw-t2)}
`

function MusicGhost({ saved, preview, draftBody, previewPending }) {
  const savedLabel = musicGhostSavedLabel(saved)
  const previewLabel = musicGhostPreviewLabel(preview)
  const refreshLabel = previewPending === true ? musicGhostRefreshLabel(draftBody) : null
  if (!savedLabel && !previewLabel && !refreshLabel) return null
  const lines = []
  if (savedLabel) lines.push(jsx('p', { className: 'text-xs text-(--ui-text-secondary)', children: savedLabel }, 'ghost-saved'))
  const savedEvents = musicGhostGridEvents(musicGhostSavedLayer(saved))
  if (savedEvents) lines.push(jsx('p', { className: 'text-xs text-(--ui-text-secondary)', children: `${savedEvents.beats.length} beats · ${savedEvents.downbeats.length} downbeats · ${savedEvents.bars.length} bars` }, 'ghost-saved-events'))
  if (previewLabel) lines.push(jsx('p', { className: 'text-xs text-(--ui-text-secondary)', children: previewLabel }, 'ghost-preview'))
  const previewEvents = musicGhostGridEvents(musicGhostDraftLayer(preview))
  if (previewEvents) lines.push(jsx('p', { className: 'text-xs text-(--ui-text-secondary)', children: `${previewEvents.beats.length} beats · ${previewEvents.downbeats.length} downbeats · ${previewEvents.bars.length} bars` }, 'ghost-preview-events'))
  // What the unsaved edit would change, from the two resolved layers (never invented): tempo and event counts.
  const savedLayerNow = musicGhostSavedLayer(saved)
  const draftLayerNow = musicGhostDraftLayer(preview)
  if (savedLayerNow && draftLayerNow) {
    const bpmOf = layer => (layer.tempo && typeof layer.tempo === 'object' && Number.isFinite(layer.tempo.bpm) ? layer.tempo.bpm : null)
    const before = bpmOf(savedLayerNow)
    const after = bpmOf(draftLayerNow)
    const changes = []
    if (before !== after) {
      changes.push(before !== null && after !== null ? `Tempo ${before} → ${after} BPM` : `Tempo ${before === null ? 'none' : `${before} BPM`} → ${after === null ? 'none' : `${after} BPM`}`)
    }
    if (savedEvents && previewEvents) {
      if (savedEvents.beats.length !== previewEvents.beats.length) changes.push(`Beats ${savedEvents.beats.length} → ${previewEvents.beats.length}`)
      if (savedEvents.downbeats.length !== previewEvents.downbeats.length) changes.push(`Downbeats ${savedEvents.downbeats.length} → ${previewEvents.downbeats.length}`)
      if (savedEvents.bars.length !== previewEvents.bars.length) changes.push(`Bars ${savedEvents.bars.length} → ${previewEvents.bars.length}`)
    }
    lines.push(jsx('p', { className: 'text-xs text-(--ui-text-primary)', 'data-testid': 'ghost-diff', children: changes.length ? `Change: ${changes.join(' · ')}` : 'No difference from the saved map.' }, 'ghost-diff'))
  }
  if (refreshLabel) lines.push(jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: refreshLabel }, 'ghost-refresh'))
  return jsx('div', { className: 'flex flex-col gap-0.5', children: lines }, 'ghost')
}

function normalizeMusicSelection(selection, duration, maximum = DURATION_MAX) {
  return musicNormalizeSelection(selection, duration, Number(maximum) || DURATION_MAX)
}

function nudgeMusicSelection(selection, mode, delta, duration) {
  const total = Math.max(0, Number(duration) || 0)
  const start = Math.min(total, Math.max(0, Number(selection?.start) || 0))
  const end = Math.min(total, Math.max(start, Number(selection?.end) || start))
  const amount = Number(delta) || 0
  if (mode === 'range') {
    const width = end - start
    const nextStart = Math.min(Math.max(0, total - width), Math.max(0, start + amount))
    return { start: nextStart, end: nextStart + width }
  }
  if (mode === 'in') return { start: Math.max(0, Math.min(end - 1 / FPS, start + amount)), end }
  if (mode === 'out') return { start, end: Math.min(total, Math.max(start + 1 / FPS, end + amount)) }
  return { start, end }
}

export { MTI_CSS, MusicGhost, MusicTimingInspector, normalizeMusicSelection, nudgeMusicSelection };
