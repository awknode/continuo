// Migrated declarations: original text and comments preserved.
import { FPS, MUSIC_SNAP_PX } from "../../shared/util/constants.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { musicProTextWidth } from "../text-measure.js";
import { formatMusicTime, musicEventTime, musicSnapEvents, musicTimeRulerTicks, musicTransportOverviewStep, nearestMusicSnap } from "../transport/format-music-time.js";
import { musicSelectionMutation, musicSelectionOptions } from "../transport/music-transport-transition.js";
import { InoutRange } from "../../shared/inout/inout-range.js";
import { musicBeatEngineFact, musicGridUnsure, tempoTrust, tempoTrustNote, tempoTrustTitle } from "../timing/tempo-trust.js";
import { MusicAccentTicks, MusicBarOneHandle, MusicEnergyLane, MusicTimingGrid, musicAccentRows, musicEnergyRows, musicKeyFact } from "./music-layers.js";
import { MusicMarkerAdd, MusicMarkerFlags, MusicMarkerLines, MusicMarkerList, MusicMarkerSection, musicMarkerHeadValue } from "../markers/music-marker-ui.js";
import { SongMapRows, TrackBarLines, TrackFoot, TrackHead, smapHide, smapSetHidden, useSmapHidden } from "../map/song-map-rows.js";
import { songParts, songPartsAsSections } from "../markers/song-parts.js";
import { musicInkLuminance, useThemeKey } from "./use-theme-key.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
const AUDIO_LANES_KEY = 'filmSuite.audio.lanesNarrowDefault'
import { audioBarLines, audioBarNumbers, audioBeatsShown, audioMinGap, audioPartLabel, audioPartShort, audioRulerTicks } from "../view/audio-lanes.js";
import { MusicProCanvas, musicProEnvelope } from "./music-pro-canvas.js";
import { audioAnalysisSection } from "./audio-analysis-section.js";
import { AUDIO_PEAK_FILL, AudioLevelMeter, audioBarAt, audioBarBeat, audioBarsFrom, audioLevelAt, audioPartsNumbered, audioPeakGain, useFillHeight } from "../../audio/audio-board2.js";
import { MusicProOverview } from "./music-pro-overview.js";

// w10-audio item 8 (owner): one BPM style on the Audio page, as the header: "120 BPM", "120.5 BPM".
const musicBpmText = bpm => `${Math.round(Number(bpm) * 10) / 10} BPM`

/** w10-audio item 6 (E18): the engine Analyse offers and its hint, from the backend's engine list only: the chosen one
 * if it is installed, else the list's installed default (Beat This! when installed); hint "Local", plus "about N s" when
 * the list carries an estimate (seconds_estimate). Pure, so the page and the checks read the same rule. */
function musicAnalyseChoice(engines, chosen) {
  const list = Array.isArray(engines) ? engines : []
  const usable = id => list.some(e => e.id === id && e.installed !== false)
  const engine = (chosen && usable(chosen) ? chosen : '') || (list.find(e => e.default && e.installed !== false) || {}).id || (list.find(e => e.installed !== false) || {}).id || chosen || 'librosa'
  const estimate = Number((list.find(e => e.id === engine) || {}).seconds_estimate)
  return { engine, hint: estimate > 0 ? `Local · about ${Math.max(1, Math.round(estimate))} s` : 'Local' }
}

// Heights of the ruler and the marker row (mpro-css.js .mpro-ruler, music-marker-ui.js .mpro-mrow).
const MUSIC_RULER_H = 46
const MUSIC_MARKER_ROW_H = 22
// w16-tv item 2: the Audio page's ruler (28) and event lanes (22), DESIGN.md Time view.
const AUDIO_RULER_H = 28
const AUDIO_EVENT_H = 22
import { CopyButton } from "@hermes/plugin-sdk";
import { FwIcon } from "../../shared/ui/icons.js";
import React from "react";
import { jsx, jsxs } from "react/jsx-runtime";


import { createMusicBridgeWindowId, musicBridgeSnapshot } from "./music-bridge-state.js";

// Labels that would collide are dropped; a label that would leave the lane on
// the right is right-aligned to its tick instead of being clipped.
function musicProPlaceLabels(items, width) {
  const placed = []
  let lastRight = -Infinity
  items.forEach(item => {
    const labelWidth = item.width
    // One rule for every label: 4 px right of its tick; if that would leave the lane, 4 px left of it.
    let side = 'right'
    let left = item.x + 4
    if (left + labelWidth > width) {
      left = item.x - 4 - labelWidth
      side = 'left'
    }
    if (left < 0) left = 0
    if (left < lastRight + 6) return
    placed.push({ ...item, left, side })
    lastRight = left + labelWidth
  })
  return placed
}

// Ruler labels drop the '.000' on whole seconds (0:05, not 0:05.000).
function formatMusicRulerTime(seconds) {
  const text = formatMusicTime(seconds, true)
  return text.endsWith('.000') ? text.slice(0, -4) : text
}

function MusicProIcon({ name }) {
  const paths = {
    play: 'M4 3l9 5-9 5z',
    pause: 'M4 3h3v10H4zM9 3h3v10H9z',
    stop: 'M4 4h8v8H4z',
    loop: 'M3 7V6a2 2 0 012-2h6l-1.5-1.5M13 9v1a2 2 0 01-2 2H5l1.5 1.5'
  }
  const stroke = name === 'loop'
  return jsx('svg', {
    width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false',
    children: jsx('path', { d: paths[name], fill: stroke ? 'none' : 'currentColor', stroke: stroke ? 'currentColor' : 'none', strokeWidth: stroke ? 1.6 : 0, strokeLinecap: 'round', strokeLinejoin: 'round' })
  })
}

/** "1 section · 4 bars · 16 beats": the count line of the selection, singular where it is one. p13b-aud item 1: the rows
 * are "Bar N", so the count says bars too (Serato/Rekordbox count bars, never "downbeats"). */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const musicCountsText = counts => [plural(counts.sections, 'section'), plural(counts.downbeats, 'bar'), plural(counts.beats, 'beat')].join(' · ')

function musicProEventRows(analysis, selection, includeBeats) {
  const counts = { sections: 0, downbeats: 0, beats: 0, accents: 0 }
  if (!analysis || !selection) return { rows: [], counts }
  const start = Number(selection.start) || 0
  const end = Number(selection.end) || start
  const rank = { section: 0, downbeat: 1, accent: 2, beat: 3 }
  const rows = []
  // ONE boundary rule for every count and row: half-open [IN, OUT). The IN
  // moment belongs to the selection, the OUT moment does not.
  const push = (value, kind, label, countKey) => {
    const time = musicEventTime(value)
    if (time === null || time < start - 1e-6 || time >= end - 1e-6) return
    counts[countKey] += 1
    rows.push({ time, kind, label, tag: '', frame: Math.max(0, Math.round((time - start) * FPS)), rank: rank[kind] })
  }
  ;(analysis.sections || []).forEach((value, index) => push(value, 'section', value?.label || `Section ${index + 1}`, 'sections'))
  ;(analysis.downbeats || []).forEach((value, index) => push(value, 'downbeat', `Bar ${index + 1}`, 'downbeats'))
  ;(analysis.accents || []).forEach(value => push(value, 'accent', 'Accent', 'accents'))
  ;(analysis.beats || []).forEach(value => push(value, 'beat', 'Beat', 'beats'))
  // A section that starts on a bar is a tag on that bar's row, not a second row.
  const bars = rows.filter(row => row.kind === 'downbeat')
  const merged = new Set()
  rows.filter(row => row.kind === 'section').forEach(section => {
    const bar = bars.find(item => Math.abs(item.time - section.time) < 0.03 && !item.tag)
    if (!bar) return
    bar.tag = section.label
    bar.tagTime = section.time
    merged.add(section)
  })
  const shown = rows
    .filter(row => !merged.has(row))
    .filter(row => includeBeats || (row.kind !== 'beat' && row.kind !== 'accent'))
    .sort((left, right) => left.time - right.time || left.rank - right.rank)
  return { rows: shown, counts: { ...counts, tagged: merged.size } }
}

function MusicProPanel({
  analysis, peaks, duration, selection, viewStart, viewEnd, zoom, maxZoom, playhead, playing, audioReady,
  loop, busy, source, playbackSrc, disabled, maxGenerationSeconds, timeFields, lengthBounds, rawLength,
  generatedDuration, drift, tempo, meter, tempoStatus, meterStatus, followSuspended,
  onZoom, onFit, onViewCenter, onReveal, onSeek, onSelectionChange, onToggle, onStop, onLoop, onAnalyse,
  onTimeFieldChange, onTimeFieldCommit, onNudgePlayhead, onInsertTimestamp, onAddKeyframe, timing = null,
  playMode = null, onPlaySong = null, selectionMax = maxGenerationSeconds, snapOn = true, onSnap = null,
  analyse = null, onAnalyseEngine = null, onStopAnalysis = null, onShowEngine = null
}) {
  // fs-inout (E18): before an analysis the surface is time only; "Beats and sections" offers Analyse (engine
  // choice), while it runs a progress line over the waveform and "Analysing · 40 %" with Stop.
  const timeOnly = Boolean(analysis?.time_only)
  const analyseRunning = analyse?.status === 'running'
  const analysePct = Math.round(Math.max(0, Math.min(1, Number(analyse?.progress) || 0)) * 100)
  const tlRef = useRef(null)
  const drag = useRef(null)
  const snapTimer = useRef(null)
  const [width, setWidth] = useState(0)
  const [snapNotice, setSnapNotice] = useState('')
  const [showBeats, setShowBeats] = useState(false)
  // w16-tv item 1 (Tafel 2a tool row; Cut's "Beats" snap toggle): Snap to beats decides whether bars and beats are snap
  // targets; sections always are. The Audio page's tool row (timing.toolRow) replaces the old toolbar there.
  const [snapBeats, setSnapBeats] = useState(true)
  const audioRow = typeof timing?.toolRow === 'function'
  // w16-tv item 2 (Tafel 2 MOVED "lane eyes -> Lanes menu"): the song map reports its rows so the menu names every lane.
  const [mapTracks, setMapTracks] = useState([])
  const [hoverKey, setHoverKey] = useState(null)
  const [selectedKey, setSelectedKey] = useState(null)
  // View layers (accents, energy): on by default, the agent can set them too (bridge set_layers).
  // w18-aedit item 2 (owner audit 3; board 2a has no accents strip): accents and energy are off unless chosen in Lanes.
  const layers = timing?.layers || { accents: false, energy: false }
  // w7-spur: tracks the artist (or the agent) hid: map rows and the sections band share one list; Energy is the view layer.
  const hiddenTracks = useSmapHidden()
  const bandHidden = hiddenTracks.includes('sections')
  const energyHidden = layers.energy === false && (analysis?.energy || []).length > 0
  const extraHidden = (bandHidden ? 1 : 0) + (energyHidden ? 1 : 0)
  const barsShown = !hiddenTracks.includes('bars')
  const markersShown = !hiddenTracks.includes('markers')
  const toggleTrack = id => (hiddenTracks.includes(id) ? smapSetHidden(hiddenTracks.filter(x => x !== id)) : smapHide(id))
  // DESIGN.md Audio (owner decision): below 900 px Audio starts with sections, bars/beats and markers; every other lane is
  // one click away in the Lanes menu. Applied once per machine, before the artist chose lanes himself.
  const rootRef = useRef(null)
  useEffect(() => {
    if (!audioRow || !mapTracks.length || !rootRef.current || storageGet(AUDIO_LANES_KEY, false)) return
    storageSet(AUDIO_LANES_KEY, true)
    // The module's width (the same box the 900 px container rule of the page reads), never the work column's.
    const host = (rootRef.current.closest && rootRef.current.closest('.fim')) || rootRef.current
    if (host.getBoundingClientRect().width >= 900) return
    smapSetHidden([...new Set([...hiddenTracks, ...mapTracks.map(t => t.id)])])
    if (energyRows.length) timing?.onLayers?.({ ...layers, energy: false })
  }, [audioRow, mapTracks.length])
  const showEveryTrack = () => { smapSetHidden([]); if (energyHidden) timing?.onLayers?.({ ...layers, energy: true }) }
  const keyFact = useMemo(() => musicKeyFact(analysis), [analysis])
  // p13-aud item 2 (AUD-007): the artist's bars (Bar 1 + meter, re-resolved) number the ruler and draw the bar lines;
  // without them the analysis' downbeats.
  // Lane w30-fix3 item 5 (AUD-155, beat120-sample.wav: downbeats on every beat from 14.26 s numbered 1-81 in 48 s): the
  // detector's downbeats number bars only with a confirmed meter (fixed, or beats per bar the artist set); with the meter
  // ambiguous the page shows beats only ("Beats only · meter unsure"), as Logic shows no bars without a time signature.
  const meterConfirmed = meterStatus === 'fixed' || Number.isInteger(timing?.beatsPerBar)
  const barList = Array.isArray(timing?.bars) && timing.bars.length ? timing.bars : meterConfirmed ? analysis?.downbeats : []
  const accentRows = useMemo(() => musicAccentRows(analysis), [analysis])
  const energyRows = useMemo(() => musicEnergyRows(analysis), [analysis])
  const barOneSnap = (time, step = 0) => {
    const list = (timing?.sequence || []).filter(Number.isFinite).sort((a, b) => a - b)
    if (!list.length) return null
    let best = 0
    list.forEach((value, index) => { if (Math.abs(value - time) < Math.abs(list[best] - time)) best = index })
    return list[Math.max(0, Math.min(list.length - 1, best + step))]
  }
  // w10-audio item 4 (E15 ④, principle 4): the Audio Edit page gives the waveform a fixed 220 px (timing.waveHeight);
  // with stems the lanes under it share that height. Other surfaces keep 140 px.
  const waveH = Number(timing?.waveHeight) > 0 ? Math.round(Number(timing.waveHeight)) : 140
  // w25-audio2 item 1 (board 2): on Audio Edit the waveform fills the lane area (>= waveH) and is drawn to the song's peak.
  const waveRef = useRef(null)
  const waveFillH = useFillHeight(waveRef, waveH, typeof timing?.toolRow === 'function')
  const span = Math.max(0.001, viewEnd - viewStart)
  const selectionWidth = Math.max(0, selection.end - selection.start)
  const rate = peaks?.buckets_per_sec
  const peakRows = peaks?.peaks || []
  const waveFill = typeof timing?.toolRow === 'function' ? Math.min(4, audioPeakGain(peakRows)) * AUDIO_PEAK_FILL / 2 : 0.4
  const xAt = time => ((time - viewStart) / span) * width
  const wholeSong = viewEnd - viewStart >= duration - 0.01

  useEffect(() => () => clearTimeout(snapTimer.current), [])
  useEffect(() => {
    const host = tlRef.current
    if (!host) return undefined
    const measure = () => setWidth(Math.max(1, Math.round(host.clientWidth)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  const timeAt = clientX => {
    const box = tlRef.current?.getBoundingClientRect()
    const left = (box?.left || 0) + (tlRef.current?.clientLeft || 0)
    const ratio = width ? (clientX - left) / width : 0
    return Math.min(viewEnd, Math.max(viewStart, viewStart + ratio * span))
  }
  const snapTime = (time, off) => {
    // Alt inverts the Snap toggle for one drag.
    if (off === snapOn || !width) return time
    const threshold = Math.min((MUSIC_SNAP_PX / width) * span, Math.max(0.001, selectionWidth / 2 - 0.001))
    const snapped = nearestMusicSnap(time, snapEvents, threshold)
    if (snapped) {
      setSnapNotice(`Snapped to ${snapped.event.label} · ${formatMusicTime(snapped.event.time, true)}`)
      clearTimeout(snapTimer.current)
      snapTimer.current = setTimeout(() => setSnapNotice(''), 1800)
    }
    return snapped ? snapped.event.time : time
  }
  const mutate = (mode, value) => {
    const next = musicSelectionMutation(selection, mode, value, duration, selectionMax, musicSelectionOptions('pro'))
    if (next) onSelectionChange(next)
    return next
  }

  const onMove = event => {
    const state = drag.current
    if (!state || disabled) return
    const time = timeAt(event.clientX)
    if (state.mode === 'seek') {
      onSeek(time)
    } else if (state.mode === 'in') {
      mutate('snap-in', snapTime(time, state.snapOff))
    } else if (state.mode === 'out') {
      mutate('snap-out', snapTime(time, state.snapOff))
    } else if (state.mode === 'mark') {
      // fs-inout: a drag in the ruler sets IN-OUT (a stored mark); a click only moves the playhead.
      if (!state.moved && Math.abs(event.clientX - state.startX) < 3) return
      state.moved = true
      const a = snapTime(state.at, state.snapOff), b = snapTime(time, state.snapOff)
      mutate('range-pointer', { start: Math.min(a, b), end: Math.max(a, b) })
    } else if (state.mode === 'slide') {
      // w20-song AUD-010 (Logic's cycle area, Resolve's ruler IN-OUT): a drag inside the set range moves it whole.
      if (!state.moved && Math.abs(event.clientX - state.startX) < 3) return
      state.moved = true
      const d = Math.min(duration - state.end0, Math.max(-state.start0, time - state.at))
      mutate('range-pointer', { start: state.start0 + d, end: state.end0 + d })
    }
  }
  const onUp = event => {
    const state = drag.current
    drag.current = null
    if (!state) return
    if ((state.mode === 'mark' || state.mode === 'slide') && !state.moved) onSeek(timeAt(event.clientX))
    state.target?.releasePointerCapture?.(event.pointerId)
  }
  const begin = (mode, event, extra = {}) => {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    const host = tlRef.current
    const time = timeAt(event.clientX)
    drag.current = { mode, target: host, startX: event.clientX, snapOff: Boolean(event.altKey), moved: false, at: time, ...extra }
    host?.setPointerCapture?.(event.pointerId)
    if (mode === 'seek') onSeek(time)
  }
  // Click (and drag) on the waveform moves the playhead only; IN-OUT stays as it is.
  // w4-audio (E15 ②): the Edit page's tool column picks what a press on the waveform does (Select seeks, Range drags
  // IN-OUT like the ruler, Marker adds a marker there); without it (other surfaces) a press only seeks.
  const onWavePointerDown = event => {
    // p13-aud (bench finding): a song opened from Media leaves focus on the Media tile and begin() prevents the default
    // focus move, so B / M / L reached nothing; a press on the waveform puts the keys on the timeline (as a DAW's arrange).
    const region = event.currentTarget && event.currentTarget.closest ? event.currentTarget.closest('[role="region"]') : null
    if (region && typeof region.focus === 'function') region.focus({ preventScroll: true })
    const tool = timing?.tool || 'select'
    if (tool === 'range') return begin('mark', event)
    begin('seek', event)
    if (tool === 'marker' && timing?.onMarkerAt) timing.onMarkerAt(timeAt(event.clientX))
  }
  const onEdge = (handle, time) => mutate(handle === 'in' ? 'snap-in' : 'snap-out', time)
  const nudgeHandle = (handle, event) => {
    if (disabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const time = handle === 'in' ? selection.start : selection.end
    const delta = (event.shiftKey ? 0.1 : 0.01) * (event.key === 'ArrowRight' ? 1 : -1)
    mutate(handle === 'in' ? 'snap-in' : 'snap-out', snapTime(time + delta, event.altKey))
  }

  // Ruler: time labels (m:ss.mmm) and bar numbers (downbeats), collision-free.
  const ruler = useMemo(() => {
    if (!width) return { ticks: [], labels: [], bars: [] }
    // w16-tv item 2 (Tafel 2a; DESIGN.md Time view): on the Audio page the ruler is m:ss only, labels >= 84 px apart and
    // minor ticks >= 8 px (the Cut ruler's rule); the bar numbers are a lane of their own (barNumbers below).
    if (audioRow) {
      const t = audioRulerTicks(viewStart, viewEnd, width)
      const at = time => ((time - viewStart) / (viewEnd - viewStart)) * width
      const labels = musicProPlaceLabels(t.major.map(m => ({ ...m, x: at(m.time), width: musicProTextWidth(m.label) })), width)
      return { ticks: [...t.major.map(m => ({ time: m.time, major: true })), ...t.minor.map(time => ({ time, major: false }))], labels, bars: [] }
    }
    const labelWidth = musicProTextWidth('0:00.000')
    const ticks = musicTimeRulerTicks(viewStart, viewEnd, width, { formatTime: formatMusicRulerTime, targetSpacingPx: labelWidth + 34 })
    const labels = musicProPlaceLabels(ticks.map(tick => ({ ...tick, x: ((tick.time - viewStart) / (viewEnd - viewStart)) * width, width: musicProTextWidth(tick.label) })), width)
    const downbeats = (barList || []).map((value, index) => ({ time: musicEventTime(value), index })).filter(item => item.time !== null && item.time >= viewStart && item.time <= viewEnd)
    const gap = downbeats.length > 1 ? ((downbeats[1].time - downbeats[0].time) / (viewEnd - viewStart)) * width : Infinity
    const verbose = gap >= 72
    const bars = musicProPlaceLabels(downbeats.map(item => {
      const label = verbose ? `bar ${item.index + 1}` : String(item.index + 1)
      return { time: item.time, label, x: ((item.time - viewStart) / (viewEnd - viewStart)) * width, width: musicProTextWidth(label) - 2 }
    }), width)
    return { ticks, labels, bars }
  }, [barList, viewStart, viewEnd, width, audioRow])
  // w18-aedit2 item 1: counted from Bar 1 (the artist's anchor or the first detected bar), never a number before it.
  const barOneAt = Number.isFinite(Number(timing?.barOne)) && timing?.barOne !== null ? Number(timing.barOne) : null
  // w25-audio2 item 2 (Logic LCD Bar.Beat; counted as the Bars lane counts): bar starts from Bar 1, the pickup before it.
  const barsFrom = useMemo(() => audioBarsFrom((barList || []).map(musicEventTime), barOneAt), [barList, barOneAt])
  const barNumbers = useMemo(() => (audioRow && (barList || []).length ? audioBarNumbers((barList || []).map(musicEventTime), viewStart, viewEnd, width, n => musicProTextWidth(String(n)), barOneAt) : []), [audioRow, barList, viewStart, viewEnd, width, barOneAt])

  // Beat/downbeat markers on the waveform (culled when they would touch).
  const markers = useMemo(() => {
    if (!width) return { beats: [], dots: [], beatMode: 'none', beatGap: Infinity, downbeats: [], beatCount: 0, downbeatCount: 0, culledBeats: false }
    const inView = values => (values || []).map(musicEventTime).filter(time => time !== null && time >= viewStart && time <= viewEnd)
    const inSelection = time => time >= selection.start - 1e-6 && time < selection.end - 1e-6
    const beats = inView(analysis?.beats)
    const downbeats = inView(barList)
    const gap = list => (list.length > 1 ? ((list[1] - list[0]) / (viewEnd - viewStart)) * width : Infinity)
    // L5-04: beats are never silently culled. >= 5 px apart: ticks; 2-5 px: a 1 px dotted row;
    // closer: nothing is drawn and a chip says so. Snapping uses only what is drawn.
    // w17-aedit item 1 (AUD-064): on the Audio page the beat rule reads the narrowest beat gap in view, not the first.
    const beatGap = audioRow ? audioMinGap(beats, viewStart, viewEnd, width) : gap(beats)
    // w16-tv item 2 (AUD-064; DESIGN.md grid thinning): on the Audio page beat lines only at >= 12 px, bar lines at >= 8 px,
    // otherwise every 2^n-th bar, so a whole song never lays a dense raster over its waveform.
    const beatMode = !beats.length ? 'none' : audioRow ? (audioBeatsShown(beatGap) ? 'ticks' : 'hidden') : beatGap >= 5 ? 'ticks' : beatGap >= 2 ? 'dots' : 'hidden'
    const showDown = gap(downbeats) >= 4
    // w25-audio2 item 1 (board 2, deliberate; Logic thins its grid with the ruler): on Audio Edit the bar lines stand where
    // the Bars lane's numbers stand, never a barcode at song zoom.
    const downShown = audioRow ? (barNumbers.length ? barNumbers.map(b => b.t) : audioBarLines((barList || []).map(musicEventTime), viewStart, viewEnd, width)) : showDown ? downbeats : []
    return { beats: beatMode === 'ticks' ? beats : [], dots: beatMode === 'dots' ? beats : [], beatMode, beatGap, downbeats: downShown, beatCount: beats.filter(inSelection).length, downbeatCount: downbeats.filter(inSelection).length, culledBeats: beatMode === 'hidden' }
  }, [analysis, barList, viewStart, viewEnd, width, selection.start, selection.end, audioRow, barNumbers])
  // The timing grid (preview / your timing) follows the same thinning on the Audio page.
  const gridLayer = useMemo(() => {
    const layer = timing?.layer || null
    if (!audioRow || !layer || !width) return layer
    const beatGap = audioMinGap(layer.beats || [], viewStart, viewEnd, width)
    return { ...layer, beats: audioBeatsShown(beatGap) ? layer.beats : [], bars: audioBarLines(layer.bars, viewStart, viewEnd, width) }
  }, [timing?.layer, audioRow, viewStart, viewEnd, width])
  // w7-spur: the bar lines through every track are the downbeats the waveform draws (culled the same way).
  const barLines = markers.downbeats
  // Mounted before the analysis too: the rows start their map when the Analyse job they watch ends.
  const mapRows = Boolean(timing?.songMap)
  // Snap targets: sections always; downbeats and beats only while they are drawn at this zoom.
  const snapEvents = useMemo(() => musicSnapEvents(analysis, duration).filter(event =>
    // w16-tv item 2: on the Audio page a bar is a snap target only where its line is drawn (thinned grid, L5-04 rule).
    event.kind === 'section' || ((!audioRow || snapBeats) && (event.kind === 'downbeat' ? (audioRow ? markers.downbeats.some(t => Math.abs(t - event.time) < 1e-6) : markers.downbeats.length > 0) : markers.beatMode === 'ticks' || markers.beatMode === 'dots'))
  ), [analysis, duration, markers.beatMode, markers.downbeats.length, audioRow, snapBeats])
  // L5-04: with no bars (meter unsure) the beats stand alone; the ruler says why.
  const noBars = !(barList || []).length && (analysis?.beats || []).length > 0 && meterStatus !== 'fixed'

  // w18-aedit item 3 (AUD-133; Logic's Arrangement track): on the Audio page the band, the Markers list and the bridge read
  // ONE list of named parts (timing.parts: the song map's sections, else "Part N"); other surfaces keep the analysis.
  const partList = useMemo(() => (audioRow ? (Array.isArray(timing?.parts) ? timing.parts : songParts({ basic: analysis?.sections, duration }).parts) : null), [audioRow, timing?.parts, analysis, duration])
  // w25-audio2 item 3 (Logic's Arrangement track): on Audio Edit parts are numbered per kind (Verse 1, Verse 2) and keep one
  // hue per kind; the band, the Marks list and Hermes read the same names.
  const partsNamed = useMemo(() => (partList ? audioPartsNumbered(partList) : null), [partList])
  const sectionList = partsNamed ? partsNamed.map(p => ({ time: p.time, end: p.end, label: p.name })) : analysis?.sections
  const sectionBands = useMemo(() => {
    if (partsNamed) return partsNamed.map(p => ({ ...p, label: p.name })).filter(item => item.end > viewStart && item.time < viewEnd)
    const list = (analysis?.sections || []).map((value, index) => ({ time: musicEventTime(value), label: value?.label || `Section ${index + 1}`, end: Number(value?.end) })).filter(item => item.time !== null).sort((a, b) => a.time - b.time)
    return list.map((item, index) => {
      const next = list[index + 1]
      const end = Number.isFinite(item.end) && item.end > item.time ? item.end : next ? next.time : duration
      return { ...item, end: Math.min(duration, end), index }
    }).filter(item => item.end > viewStart && item.time < viewEnd)
  }, [partsNamed, analysis, duration, viewStart, viewEnd])

  // p13b-aud item 1: the events list and its counts read the artist's bars (Bar 1 + meter) before the analysis' downbeats,
  // so one row per drawn bar line (reference: Serato/Rekordbox, every readout follows the edited grid).
  const eventAnalysis = useMemo(() => (Array.isArray(timing?.bars) && timing.bars.length && analysis ? { ...analysis, downbeats: timing.bars } : analysis), [analysis, timing?.bars])
  const { rows, counts } = useMemo(() => musicProEventRows(eventAnalysis, selection, showBeats), [eventAnalysis, selection, showBeats])
  const activeKey = hoverKey ?? selectedKey
  const clampPct = time => Math.max(0, Math.min(100, ((time - viewStart) / span) * 100))
  const playheadVisible = Number.isFinite(playhead) && playhead >= viewStart && playhead <= viewEnd
  const playheadOffscreen = Number.isFinite(playhead) && !playheadVisible
  // w17-aedit item 3 (AUD-075; charta audio decision 15): one bar count = the analysed downbeats inside IN–OUT, the list
  // the Bars lane draws; never length x BPM (that gave "194.2 bars" next to a Bars lane of 187 on a real 4:24 song).
  const barsValue = (barList || []).length ? (barList || []).map(musicEventTime).filter((t, i, all) => t !== null && t >= selection.start - 1e-6 && t < selection.end - 1e-6 && !(i > 0 && all[i - 1] !== null && t - all[i - 1] < 1e-6)).length : null
  // fs-beat S2: one trust value (tempo-trust.js) for the head, the inspector and the bridge.
  const trust = timing?.trust || tempoTrust(analysis, null)
  const lowConfidence = trust.word !== 'sure'
  const trustNote = tempoTrustNote(trust)
  const gridUnsure = musicGridUnsure(analysis, trust)
  const engineFact = musicBeatEngineFact(analysis)
  const barsText = barsValue === null ? '' : `${barsValue} ${barsValue === 1 ? 'bar' : 'bars'}`
  const barsTitle = 'Bars in IN–OUT · analysed downbeats'
  const selectionIsWhole = selectionWidth >= duration - 0.01
  // The list follows the playhead: the last bar (else section) at or before it, inside [IN, OUT).
  const listRef = useRef(null)
  const [moreBelow, setMoreBelow] = useState(false)
  const playPos = Number.isFinite(playhead) && playhead >= selection.start - 1e-6 && playhead < selection.end ? playhead : null
  const currentIndex = useMemo(() => {
    if (playPos === null) return -1
    let bar = -1
    let section = -1
    rows.forEach((row, index) => {
      if (row.time > playPos + 1e-6) return
      if (row.kind === 'downbeat') bar = index
      else if (row.kind === 'section') section = index
    })
    return bar >= 0 ? bar : section
  }, [rows, playPos])
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    setMoreBelow(list.scrollTop + list.clientHeight < list.scrollHeight - 2)
    if (!playing || currentIndex < 0) return
    const row = list.children[currentIndex]
    if (!row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
  }, [currentIndex, playing, rows.length])
  const tempoTitle = tempo?.bpm == null
    ? 'No tempo was detected for this track.'
    : `Detected tempo · ${trust.word}${engineFact && !engineFact.fallback ? ' · Beat This!' : ''}`
  const engineTitle = engineFact?.fallback ? (engineFact.reason === 'not_installed' ? 'Basic beats · Beat This! is not installed' : 'Basic beats · Beat This! failed') : ''
  // p13b-aud item 1: the meter the artist set (by hand or by Hermes) is the toolbar's fact, never the detector's guess.
  const meterText = Number.isInteger(timing?.beatsPerBar)
    ? `${timing.beatsPerBar} beats/bar`
    : meterStatus === 'fixed' && meter?.value != null
    ? `${meter.value} beats/bar`
    : meterStatus === 'ambiguous' && Number.isInteger(meter?.candidates?.[0]?.value) ? `${meter.candidates[0].value} beats/bar · unsure` : `Meter ${meterStatus === 'none' ? '—' : meterStatus}`
  const fieldInput = (field, label, extra = {}) =>
    jsx('input', {
      className: 'mpro-in',
      type: 'text',
      inputMode: 'decimal',
      autoComplete: 'off',
      spellCheck: false,
      'data-testid': `mpro-${field}`,
      'aria-label': `${label} time`,
      value: timeFields[field],
      onChange: event => onTimeFieldChange(field, event.target.value),
      onBlur: event => onTimeFieldCommit(field, event.target.value),
      onKeyDown: event => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        onTimeFieldCommit(field, event.currentTarget.value)
        event.currentTarget.blur()
      },
      ...extra
    })

  // The Tempo & meter inspector (timing.aside) is a column of THIS panel: beside
  // the work column at full size, below the sticky waveform in the split pane.
  // One DOM position for both sizes, so a resize never remounts the editor.
  const aside = timing?.aside || null
  const markerList = timing?.markers?.markers || []
  const markerRow = Boolean(timing?.markers && (!timing.markers.unavailable || markerList.length))
  const engines = Array.isArray(analyse?.engines) ? analyse.engines : []
  // w10-audio item 6 (E18): the engine list says which is the default (Beat This! when installed); never hard-coded.
  // The hint is facts only: "Local", plus "about N s" when the backend gives an estimate (seconds_estimate).
  const { engine, hint: engineHint } = musicAnalyseChoice(engines, analyse?.engine)
  const analyseBox = source && (timeOnly || analyseRunning) && !aside && !audioRow
    ? jsx('aside', { className: 'mpro-aside mpro-ab', 'data-testid': 'mpro-analyse-box', 'data-state': analyseRunning ? 'running' : 'none', 'aria-label': 'Beats and sections', children: jsxs('section', { className: 'mpro-ab-in', children: [
        jsx('h3', { className: 'mpro-ab-title', children: 'Beats and sections' }, 'h'),
        analyseRunning
          ? jsxs('div', { className: 'mpro-ab-row', role: 'status', 'data-testid': 'mpro-analyse-status', children: [
              jsx('span', { className: 'mpro-ab-run', children: `Analysing · ${analysePct} %` }, 't'),
              jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-analyse-stop', title: 'Stop the analysis (nothing is kept)', onClick: onStopAnalysis, children: 'Stop' }, 's')
            ] }, 'run')
          : jsxs(React.Fragment, { children: [
              jsx('select', { className: 'fw-select', 'data-testid': 'mpro-engine', 'aria-label': 'Beat engine', value: engine, onChange: event => onAnalyseEngine?.(event.target.value), children: (engines.length ? engines : [{ id: 'librosa', label: 'librosa', installed: true }]).map(e => jsx('option', { value: e.id, disabled: e.installed === false, children: e.installed === false ? `${e.label} (not installed)` : e.label }, e.id)) }, 'e'),
              jsx('button', { type: 'button', className: 'fim-btn mpro-btn mpro-ab-go', 'data-testid': 'mpro-analyse', disabled: busy || Boolean(analyse?.error), title: analyse?.error || 'Find tempo, meter, bar 1, beats and sections', onClick: onAnalyse, children: 'Analyse' }, 'a'),
              jsx('p', { className: 'mpro-note', 'data-testid': 'mpro-analyse-hint', title: 'Runs on this machine; the result is kept for this file', children: engineHint }, 'n')
            ] }, 'idle'),
        jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-beat-here-off', disabled: true, title: 'Beat here needs the analysis', children: 'Beat here' }, 'bh')
      ] }) }, 'ab')
    : null
  // w17-ainsp item 1 (Tafel 2 D2.s2a/s2b1-2 `songSecs` Analysis section: Model select in the Local group + Model files,
  // Run Analyse/Stop, Shown; reference: the Image inspector's rows): the Analysis section of the Audio inspector. Same
  // testids and handlers as the old analyse box (mpro-analyse-box, mpro-engine, mpro-analyse, mpro-analyse-stop) and
  // the old Analysis row (mpro-engine-shown, mpro-analyse = Re-analyse, fmu-map-retry).
  // w18-aedit item 5 (AUD-137): the Analysis section is built in audio-analysis-section.js (source-size cap; same testids).
  const audioAnalysis = audioRow && source ? audioAnalysisSection({ source, engines, engine, engineHint, engineFact, engineTitle, analyseRunning, analysePct, timeOnly, busy, analyse, timing, onAnalyse, onAnalyseEngine, onStopAnalysis, onShowEngine }) : null
  const zoomIn = () => onZoom(Math.min(Math.max(1, maxZoom), zoom * 1.5))
  const zoomOut = () => onZoom(Math.max(1, zoom / 1.5))
  const toolRow = audioRow ? timing.toolRow({
    snap: snapOn, onSnap, snapBeats: timeOnly ? null : snapBeats, onSnapBeats: () => setSnapBeats(value => !value),
    zoom: { canIn: zoom < maxZoom - 1e-6, canOut: zoom > 1 + 1e-6, onIn: zoomIn, onOut: zoomOut, canFit: !(wholeSong && selectionIsWhole), onFit, canWhole: !wholeSong, onWhole: () => onZoom(1) },
    lanes: [
      ...((barList || []).length ? [{ id: 'bars', name: 'Bars', shown: barsShown, toggle: () => toggleTrack('bars') }] : []),
      ...(markerRow ? [{ id: 'markers', name: 'Markers', shown: markersShown, toggle: () => toggleTrack('markers') }] : []),
      { id: 'sections', name: 'Sections', shown: !bandHidden, toggle: () => toggleTrack('sections') },
      ...(energyRows.length ? [{ id: 'energy', name: 'Energy', shown: layers.energy !== false, toggle: () => timing?.onLayers?.({ ...layers, energy: layers.energy === false }) }] : []),
      ...(accentRows.length ? [{ id: 'accents', name: 'Accents', shown: layers.accents !== false, toggle: () => timing?.onLayers?.({ ...layers, accents: layers.accents === false }) }] : []),
      ...mapTracks.map(t => ({ id: t.id, name: t.name, shown: !hiddenTracks.includes(t.id), toggle: () => toggleTrack(t.id) }))
    ],
    extra: playheadOffscreen ? jsx('button', { type: 'button', className: 'fw-tlbtn atr-b', 'data-testid': 'mpro-reveal', 'aria-label': 'Reveal playhead', title: 'Show the playhead', onClick: onReveal, children: jsx(FwIcon, { name: 'place' }) }, 'reveal') : null
  }) : null
  // w16-tv item 3 (Tafel 2 MOVED "Events in selection list -> inspector Markers, next phase"): the full-width list leaves
  // the work column; the Markers list (Add, jump size, rows) sits in the inspector column until the next phase.
  // w17-ainspb item 3: the inspector's Markers section (Tafel 2 marksList): body = the list, action = the head's '+' (M).
  const markerBlock = audioRow && timing?.markers
    ? { body: jsx(MusicMarkerSection, { kit: timing.markers, onSeek, playhead, sections: sectionList, bars: barList, beats: analysis?.beats, barStarts: barsFrom.bars, pickup: barOneAt !== null ? (analysis?.downbeats || []).map(musicEventTime).filter(t => t !== null && t < barOneAt - 1e-3) : [] }, 'markers'), action: jsx(MusicMarkerAdd, { kit: timing.markers }, 'mk-add'),
      // w17-ainspc item 4: the head counts the rows of these same lists on the list's current segment (Tafel 2 "4 sections").
      value: musicMarkerHeadValue({ markers: timing.markers.markers || [], sections: sectionList, bars: barList, beats: analysis?.beats, barStarts: barsFrom.bars }) }
    : null
  // The Song map head value: the lanes the work surface shows of the song map's lanes (Tafel 2a "10 of 11 lanes").
  const songMapValue = mapTracks.length ? `${mapTracks.filter(t => !hiddenTracks.includes(t.id)).length} of ${mapTracks.length} lanes` : ''
  // w17-ainsp item 1: the Audio inspector gets named parts (Tafel 2 D2.s2a section order is the inspector's own):
  // analysis {state, value, body}, timing (the Tempo · Meter · Bar 1 editor, once the song is analysed), markers.
  const asideParts = audioRow && source ? { analysis: audioAnalysis, timing: aside, markers: markerBlock, songMap: songMapValue } : null
  const inspectorBody = audioRow ? asideParts : aside || analyseBox
  // w16-tv item 3 (Tafel 2a transport; DESIGN.md Transport; reference Cut's TransportBar .tlt, after Resolve/Logic):
  // 36 px, timecode left 14/600 tabular, ghost icons centred (To start · Play/Pause Space · Play IN–OUT Shift+Space ·
  // Loop L), IN · OUT · Length as typed fields at the right (E17). Same handlers and testids as before.
  const tbtn = (testid, icon, label, title, onClick, extra = {}) => jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': testid, disabled: !audioReady, 'aria-label': label, title, onClick, ...extra, children: jsx(FwIcon, { name: icon }) }, testid)
  const songOn = playMode === 'song' && playing, rangeOn = playing && playMode !== 'song'
  // w32-fix5 AUD-151: no pickup "before Bar 1" while the song has no bars (meter unsure).
  const pickupEnd = !noBars && barsFrom.bars.length && barOneAt !== null && barOneAt > 0.05 ? barOneAt : 0
  if (audioRow && timing) timing.barStarts = barsFrom.bars
  if (audioRow && timing && partsNamed) timing.readoutSections = { pickup: pickupEnd, sections: partsNamed.slice(0, 64).map(p => ({ name: String(p.name).slice(0, 40), time: Math.round(p.time * 1000) / 1000, bar: audioBarAt(p.time, barsFrom.bars) })) }
  const barBeatNow = audioBarBeat(playhead, barsFrom.bars, Number.isInteger(timing?.beatsPerBar) ? timing.beatsPerBar : 4)
  const levelNow = audioRow && playing ? audioLevelAt(peakRows, rate, playhead, Math.min(4, audioPeakGain(peakRows))) : 0
  // What Hermes reads beside the page (music.readout): the same Bar.Beat and level the transport shows.
  if (audioRow && timing) timing.readout = { bar_beat: timeOnly ? null : barBeatNow, level: playing ? Math.round(levelNow * 1000) / 10 : null, ...(timing.readoutSections || {}) }
  const audioTransport = audioRow ? jsxs('div', { className: 'tlt atl', 'data-testid': 'mpro-transport', role: 'group', 'aria-label': 'Transport', children: [
    jsxs('span', { className: 'tlt-tc mpro-timecode', 'data-testid': 'mpro-timecode', title: 'Playhead', children: [
      jsx('b', { 'data-testid': 'mpro-time', children: Number.isFinite(playhead) ? formatMusicTime(playhead, true) : '—' }, 'cur'),
      // w25-audio2 item 2 (Logic's LCD: Bar.Beat beside the time): '–' before Bar 1 (pickup) or without bars.
      timeOnly ? null : jsx('span', { className: 'aud-bb', 'data-testid': 'aud-barbeat', title: 'Bar.Beat', children: barBeatNow }, 'bb'),
      jsx('span', { className: 'fw-sr', 'data-testid': 'mpro-total', children: formatMusicTime(duration, true) }, 'tot'),
      // w25-audio2 item 2 (Resolve Fairlight: a meter beside the transport): the file's level at the playhead while playing.
      jsx(AudioLevelMeter, { level: levelNow, playing }, 'meter')
    ] }, 'tc'),
    jsxs('div', { className: 'tlt-btns', role: 'group', 'aria-label': 'Transport buttons', children: [
      tbtn('mpro-stop', 'to-start', 'To start', 'To start · back to IN (Home)', onStop),
      onPlaySong ? tbtn('mpro-play-song', songOn ? 'pause' : 'play', songOn ? 'Pause' : 'Play', songOn ? 'Pause (Space)' : 'Play from the playhead (Space)', onPlaySong, { 'aria-pressed': songOn, 'aria-keyshortcuts': 'Space' }) : null,
      tbtn('mpro-play', rangeOn ? 'pause' : 'play-io', rangeOn ? 'Pause IN–OUT' : 'Play IN–OUT', rangeOn ? 'Pause (Shift+Space)' : 'Play IN–OUT (Shift+Space)', onToggle, { 'aria-pressed': rangeOn, 'aria-keyshortcuts': 'Shift+Space' }),
      tbtn('mpro-loop', 'loop', 'Loop IN–OUT', loop ? 'Loop IN–OUT: on (L)' : 'Loop IN–OUT: off (L)', onLoop, { 'aria-pressed': loop, 'aria-keyshortcuts': 'L' })
    ] }, 'btns'),
    jsxs('div', { className: 'tlt-end mpro-range', role: 'group', 'aria-label': 'Selection', children: [
      jsxs('label', { className: 'mpro-field', children: [jsx('span', { children: 'IN' }, 't'), jsx('span', { className: 'fw-num is-bare', children: fieldInput('in', 'In') }, 'n')] }, 'fin'),
      jsxs('label', { className: 'mpro-field', title: selection.end >= duration - 1e-6 && selection.start > 0 ? 'OUT not set: IN–OUT runs to the end (O sets it)' : undefined, children: [jsx('span', { children: 'OUT' }, 't'), jsx('span', { className: 'fw-num is-bare', children: fieldInput('out', 'Out') }, 'n')] }, 'fout'),
      jsxs('label', { className: 'mpro-field', children: [jsx('span', { children: 'Length' }, 't'), jsx('span', { className: 'fw-num is-bare', title: barsValue === null ? 'Length (m:ss.mmm)' : `Length (m:ss.mmm) · ${barsText}`, children: fieldInput('length', 'Length', { 'data-min': lengthBounds.min, 'data-max': lengthBounds.max }) }, 'n')] }, 'flen'),
      barsValue === null ? null : jsx('span', { className: 'mpro-derived', 'data-testid': 'mpro-derived', children: jsx('span', { 'data-testid': 'mpro-bars', title: barsTitle, children: barsText }, 'bars') }, 'derived')
    ] }, 'end')
  ] }) : null
  const inspectorEl = timing?.inspector && inspectorBody ? timing.inspector(inspectorBody) : null
  return jsxs('div', { ref: rootRef, className: `mpro${inspectorEl || (!timing?.inspector && (aside || analyseBox)) ? ' has-aside' : ''}${audioRow ? ' is-audio' : ''}`, 'data-testid': 'mpro', 'data-analysis': timeOnly ? (analyseRunning ? 'running' : 'none') : 'done', children: [jsxs('div', { className: 'mpro-col', 'data-testid': 'mpro-col', children: [
    toolRow || jsxs('div', { className: 'mpro-bar', 'data-testid': 'mpro-bar', children: [
      jsxs('span', { className: 'mpro-facts select-text', 'data-testid': 'mpro-facts', children: [
        // R-17: one truthful status. When tempo & meter could not be read for editing, the fact says "detected" here and the toolbar offers one "Read tempo again".
        timeOnly ? jsx('span', { 'data-testid': 'mpro-length', title: 'Length of the song', children: formatMusicTime(duration, true) }, 'len') : null,
        // p12-aud item 4 (AUD-019; charter audio maintainer decision 1): on the Audio page (timing) the tempo
        // and the key are read once, in the header; the toolbar keeps only what the header does not say.
        timeOnly || timing ? null : jsx('span', { title: tempoTitle, 'data-testid': 'mpro-tempo', children: tempo?.bpm == null ? 'Tempo —' : `${timing?.unavailable ? 'Tempo: detected ' : ''}${musicBpmText(tempo.bpm)}` }, 'tempo'),
        // p13-aud item 3 (AUD-061): on the Audio page the header's "120? BPM" is the one mark; no word without a number.
        lowConfidence && tempo?.bpm != null && !timing ? jsx('span', { className: 'mpro-note is-warn', 'data-testid': 'mpro-lowconf', title: tempoTrustTitle(trust), children: timing?.unavailable ? `(${trust.word})` : trustNote }, 'lc') : null,
        timeOnly ? null : jsx('span', { 'data-testid': 'mpro-meter', title: 'Beats per bar', children: meterText }, 'meter'),
        engineFact?.fallback ? jsx('span', { className: 'mpro-note', 'data-testid': 'mpro-engine', title: engineTitle, children: engineFact.text }, 'eng') : null,
        keyFact && !timing ? jsxs('span', { className: `mpro-key ${keyFact.sure ? 'is-sure' : 'is-unsure'}`, 'data-testid': 'mpro-key', 'data-sure': keyFact.sure ? 'true' : 'false', title: keyFact.sure ? 'Detected key' : 'Detected key · unsure', children: [`Key ${keyFact.text}`, keyFact.sure ? null : jsx('span', { className: 'mpro-note is-warn', 'data-testid': 'mpro-key-unsure', children: ' · unsure' }, 'u')] }, 'key') : null,
        analysis?.identified_recording?.title ? jsx('span', { className: 'mpro-note', title: 'Exact recording identified in the catalogue', children: analysis.identified_recording.title }, 'rec') : null
      ] }),
      jsx('span', { className: 'mpro-grow' }),
      playheadOffscreen
        ? jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-reveal', title: 'Show the playhead', onClick: onReveal, children: 'Reveal playhead' }, 'reveal')
        : null,
      jsx('label', { className: 'mpro-zoom', children: [
        jsx('span', { children: 'Zoom' }, 't'),
        jsx('input', { type: 'range', 'data-testid': 'mpro-zoom', 'aria-label': 'Music timeline zoom', min: 1, max: Math.max(1, maxZoom), step: 0.1, value: Math.min(zoom, Math.max(1, maxZoom)), disabled: maxZoom <= 1.001, onChange: event => onZoom(Number(event.target.value)) }, 'r')
      ] }, 'zoom'),
      onSnap ? jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-snap-toggle', 'aria-pressed': snapOn, 'aria-keyshortcuts': 'N', title: snapOn ? 'Snap is on: beats, bars, sections (N)' : 'Snap is off (N)', onClick: onSnap, children: 'Snap' }, 'snap') : null,
      jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-fit', disabled: wholeSong && selectionIsWhole, title: wholeSong && selectionIsWhole ? 'The selection already fills the view' : 'Zoom to the selection (F)', 'aria-keyshortcuts': 'F', onClick: onFit, children: 'Fit selection' }, 'fit'),
      jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-whole', disabled: wholeSong, title: wholeSong ? 'The whole song is already in view' : 'Show the whole song', onClick: () => onZoom(1), children: 'Whole song' }, 'whole'),
      accentRows.length ? jsxs('label', { className: 'fw-check mpro-check', title: 'Accents on the waveform (height = strength)', children: [jsx('input', { type: 'checkbox', 'data-testid': 'mpro-accents-toggle', checked: layers.accents !== false, onChange: () => timing?.onLayers?.({ ...layers, accents: layers.accents === false }) }, 'i'), jsx('span', { children: 'Accents' }, 't')] }, 'acc') : null,
      energyRows.length ? jsxs('label', { className: 'fw-check mpro-check', title: 'Energy curve under the waveform', children: [jsx('input', { type: 'checkbox', 'data-testid': 'mpro-energy-toggle', checked: layers.energy !== false, onChange: () => timing?.onLayers?.({ ...layers, energy: layers.energy === false }) }, 'i'), jsx('span', { children: 'Energy' }, 't')] }, 'en') : null,
      // One "ask again" action: when tempo & meter could not be read it reads them again, otherwise it re-runs the analysis.
      timing?.unavailable
        ? jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'fmu-map-retry', title: 'Read tempo and meter again', onClick: timing.onRetry, children: 'Read tempo again' }, 'rt')
        : source && !timeOnly && !analyseRunning ? jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-analyse', disabled: busy, title: 'Analyse the track again', onClick: onAnalyse, children: busy ? 'Analysing…' : 'Re-analyse' }, 'an') : null,
      // p13b-aud item 2 (maintainer decision): the select names the engine whose analysis is shown; another engine
      // shows its stored result without analysing, or Analyse when it has none.
      source && !timeOnly && !analyseRunning && onShowEngine && engines.length > 1
        ? jsx('select', { className: 'fw-select', 'data-testid': 'mpro-engine-shown', 'aria-label': 'Beat engine shown', title: 'Analysis shown', value: engine, disabled: busy, onChange: event => onShowEngine(event.target.value), children: engines.map(e => jsx('option', { value: e.id, disabled: e.installed === false, children: e.label }, e.id)) }, 'es')
        : null
    ] }),
    // w10-audio item 3 (E15 ③): on the Audio Edit page (an inspector) the overview strip is always above the waveform;
    // dragging it scrolls, the wheel on it zooms. Elsewhere it shows while zoomed in only.
    wholeSong && !timing?.inspector
      ? null
      : jsx(MusicProOverview, { duration, peaks: peakRows, rate, viewStart, viewEnd, playhead, onViewCenter, zoom, maxZoom, onZoom, height: audioRow ? 24 : 44, fill: waveFill }, 'ov'),
    jsxs('div', { className: timing?.tools ? 'mpro-tlrow' : 'mpro-tlrow is-plain', 'data-testid': 'mpro-tlrow', children: [timing?.tools || null, jsxs('div', { className: 'mpro-tl', ref: tlRef, 'data-testid': 'mpro-tl', onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, 'data-view-start': viewStart.toFixed(3), 'data-view-end': viewEnd.toFixed(3), children: [
      analyseRunning ? jsx('div', { className: 'mpro-progress', 'data-testid': 'mpro-progress', role: 'progressbar', 'aria-label': 'Analysing', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': analysePct, style: { width: `${analysePct}%` } }, 'prog') : null,
      jsxs('div', { className: 'mpro-trk is-ruler', 'data-testid': 'trk-ruler', children: [audioRow ? jsx('div', { className: 'mpro-hd', 'data-testid': 'trk-head', 'data-id': 'time', 'aria-hidden': 'true' }, 'hd') /* w18-aedit2 item 5: board 2a's ruler gutter is blank */ : jsx(TrackHead, { id: 'time', name: 'Time' }, 'hd'), jsxs('div', {
        className: 'mpro-ruler', role: 'slider', tabIndex: 0, 'data-testid': 'mpro-ruler', 'aria-label': 'Playhead',
        'aria-valuemin': 0, 'aria-valuemax': duration, 'aria-valuenow': Number.isFinite(playhead) ? playhead : undefined,
        'aria-valuetext': Number.isFinite(playhead) ? formatMusicTime(playhead, true) : 'Not positioned',
        title: 'Playhead · ←/→ frame, Shift beat',
        onPointerDown: event => { const t = timeAt(event.clientX); begin(!selectionIsWhole && t > selection.start && t < selection.end ? 'slide' : 'mark', event, { start0: selection.start, end0: selection.end }) },
        onKeyDown: event => {
          if (event.key === ' ') { event.preventDefault(); if (event.shiftKey || !onPlaySong) onToggle(); else onPlaySong(); return }
          if (onNudgePlayhead(event.key, event.shiftKey)) event.preventDefault()
        },
        children: [
          ruler.ticks.map(tick => jsx('i', { className: tick.major === false ? 'mpro-tick is-minor' : 'mpro-tick', style: { left: `${xAt(tick.time)}px` } }, `t${tick.time}`)),
          ruler.labels.map(item => jsx('span', { className: 'mpro-rl', 'data-testid': 'mpro-rl', 'data-side': item.side, 'data-x': item.x.toFixed(2), style: { left: `${item.left}px`, width: `${item.width}px` }, children: item.label }, `l${item.time}`)),
          ruler.bars.map(item => jsx('span', { className: 'mpro-bl', 'data-testid': 'mpro-bl', title: `Downbeat ${item.label}`, style: { left: `${item.left}px`, width: `${item.width}px` }, children: item.label }, `b${item.time}`)),
          // w32-fix5 AUD-151: on Audio Edit the note has its own place, the empty Bars lane (the 28 px ruler cut it to a quarter).
          noBars && !audioRow ? jsx('span', { className: 'mpro-bl mpro-nobars', 'data-testid': 'mpro-nobars', title: 'Set beats per bar in Tempo & meter', children: 'Beats only · meter unsure' }, 'nb') : null,
          // The playhead head lives in its own strip at the top of the ruler (above the labels), never over a label.
          playheadVisible ? jsx('i', { className: 'mpro-ph-head', 'data-testid': 'mpro-playhead-head', style: { left: `${xAt(playhead)}px` } }, 'phh') : null
        ]
      }, 'r')] }, 'trk-ruler'),
      // fs-music5: markers get their own row under the ruler (never over a time or bar label) once a project can hold them.
      // w16-tv item 2 (Tafel 2a; DESIGN.md "a bar scale is a lane of its own, numbers only"): the Bars lane, 22 px.
      // w32-fix5 AUD-151 (Logic: no time signature, no bar ruler numbers): with the meter unsure the lane holds only the note.
      audioRow && barsShown && noBars ? jsxs('div', { className: 'mpro-trk', 'data-testid': 'trk-barsl', children: [jsx(TrackHead, { id: 'bars', name: 'Bars' }, 'hd'), jsx('div', { className: 'mpro-lane mpro-barsl', 'data-testid': 'aud-bars-lane', 'aria-label': 'Bars', children: [
        jsx('span', { className: 'mpro-nobars', 'data-testid': 'mpro-nobars', title: 'Set beats per bar in Tempo & meter', children: 'Beats only · meter unsure' }, 'nb')
      ] }, 'l')] }, 'barsl') : null,
      audioRow && barsShown && barList && barList.length ? jsxs('div', { className: 'mpro-trk', 'data-testid': 'trk-barsl', children: [jsx(TrackHead, { id: 'bars', name: 'Bars' }, 'hd'), jsx('div', { className: 'mpro-lane mpro-barsl', 'data-testid': 'aud-bars-lane', 'aria-label': 'Bars', children: [
        // w18-aedit item 1 (owner audit 1; kit laneInner 'bars': a tick only where a number stands, the number 3 px right of it).
        jsx(TrackBarLines, { bars: barNumbers.map(b => b.t), viewStart, viewEnd, width }, 'g'),
        ...barNumbers.map(b => jsx('span', { className: 'mpro-barn', 'data-testid': 'aud-bar-n', 'data-t': b.t, style: { left: `${Math.round(b.x) + 3}px` }, children: String(b.n) }, `n${b.n}`)),
        // w18-aedit item 1 (owner audit 8; Logic: the bar ruler carries bar 1): the Bar 1 handle sits in this lane at bar 1.
        timing?.onBarOne ? jsx(MusicBarOneHandle, { time: timing.barOne, viewStart, viewEnd, width, timeAt, snap: barOneSnap, onCommit: timing.onBarOne, disabled: Boolean(timing.barOneDisabled) }, 'b1') : null
      ] }, 'l')] }, 'barsl') : null,
      // w18-aedit (board 2a has no empty Markers lane; 2b shows it once a marker exists): on Audio Edit the lane shows with markers.
      markerRow && (!audioRow || (markersShown && markerList.length > 0)) ? jsxs('div', { className: 'mpro-trk', 'data-testid': 'trk-markers', children: [jsx(TrackHead, { id: 'markers', name: 'Markers' }, 'hd'), jsx(MusicMarkerFlags, { markers: markerList, viewStart, viewEnd, width }, 'f')] }, 'mflags') : null,
      // w7-spur: the sections live in this band only (the map's Sections row is not drawn again); its head hides it.
      bandHidden ? null : jsxs('div', { className: 'mpro-trk', 'data-testid': 'trk-sections', children: [jsx(TrackHead, { id: 'sections', name: 'Sections', onHide: audioRow ? null : smapHide }, 'hd'), jsx('div', { className: 'mpro-lane', 'data-testid': 'mpro-sections', 'aria-label': 'Sections', 'data-source': partList ? (Array.isArray(timing?.parts) && timing.partsSource ? timing.partsSource : 'analysis') : undefined, children: sectionBands.length
        ? [audioRow ? jsx(TrackBarLines, { bars: barLines, viewStart, viewEnd, width }, 'g') : null, ...sectionBands.map(band => {
            const left = clampPct(Math.max(band.time, viewStart))
            const right = clampPct(Math.min(band.end, viewEnd))
            // w18-amapc item 2: a part too narrow for "Xxx…" shows its initial, centred with 2 px sides (Logic's Arrangement).
            const boxPx = (Math.max(0, right - left) / 100) * width
            const partText = audioRow ? audioPartLabel(band.label, boxPx - 12, musicProTextWidth, boxPx, 6) : band.label
            // w18-amapd D2: the two-letter short form sits in a label chip (--fw-hover, 2 px radius, 1 px padding), centred.
            const initialOnly = audioRow && partText !== '' && partText === audioPartShort(band.label) && partText !== band.label
            return jsx('button', {
              type: 'button', className: `fw-b mpro-sec ${band.index % 2 ? 'is-odd' : ''}${band.hue ? ' aud-sec' : ''}`, 'data-testid': 'mpro-section', 'data-kind': band.kind || undefined, title: `${band.label} · ${audioRow ? formatMusicTime(band.time, true) : formatMusicRulerTime(band.time)}`, // w18-amapd D2: every part "<Name> · m:ss.mmm"
              style: { left: `${left}%`, width: `${Math.max(0, right - left)}%`, ...(band.hue ? { '--aud-hue': `var(${band.hue},var(--ui-text-secondary))` } : {}), ...(initialOnly ? { padding: '0 2px', justifyContent: 'center' } : {}) }, onClick: () => onSeek(band.time),
              // A click moves the playhead and leaves focus where it was, so Space then plays from here (L5-02).
              onMouseDown: event => event.preventDefault(),
              // w18-aedit2 item 2: the full name, >= 3 letters + "…", or no text (the boundary stays, the tooltip names it).
              'data-label': band.label,
              children: jsx('span', { className: initialOnly ? 'mpro-sec-chip' : undefined, 'data-testid': initialOnly ? 'mpro-sec-chip' : undefined, children: partText })
            }, `s${band.index}`)
          })]
        : jsx('span', { className: 'mpro-lane-empty', children: 'No sections detected' }) }, 'l')] }, 'trk-sec'),
      // w25-audio2 item 3 (Logic: the count-in before bar 1 is never a negative bar): the stretch before Bar 1 is shaded through
      // the lanes, unnumbered.
      audioRow && pickupEnd > viewStart ? jsx('div', { className: 'aud-pickup', 'data-testid': 'aud-pickup', 'data-end': pickupEnd.toFixed(3), title: `Pickup · ${formatMusicTime(pickupEnd, true)} before Bar 1`, style: { top: `${AUDIO_RULER_H}px`, width: `${Math.max(0, xAt(Math.min(pickupEnd, viewEnd)))}px` } }, 'pickup') : null,
      jsxs('div', { className: 'mpro-stage', 'data-testid': 'mpro-stage', children: [
      jsx(TrackHead, { id: 'waveform', name: 'Waveform' }, 'hd'),
      jsxs('div', {
        className: 'mpro-wave', 'data-testid': 'mpro-wave', ref: waveRef, onPointerDown: onWavePointerDown, 'data-fill': audioRow ? waveFill.toFixed(3) : undefined, style: audioRow ? { '--aud-wave-h': `${waveH}px` } : waveH !== 140 ? { height: `${waveH}px` } : undefined,
        children: [
          jsx(MusicProCanvas, { peaks: peakRows, rate, viewStart, viewEnd, width, height: waveFillH, fill: waveFill }, 'cv'),
          layers.accents !== false ? jsx(MusicAccentTicks, { accents: accentRows, viewStart, viewEnd, width }, 'acc') : null,
          // w18-aedit item 2 (owner audit 2): once the artist's timing is saved it IS the grid (drawn solid, once); the dashed
          // layer is only the unsaved preview while editing.
          // w18-aedit item 2 (owner audit 2; board 2a draws one grid): on Audio Edit the artist's saved timing IS the grid the marks
          // below draw (timing.bars = its bar lines); the dashed layer and its legend are only the unsaved preview.
          !audioRow || gridLayer?.kind !== 'saved' ? jsx(MusicTimingGrid, { layer: gridLayer, viewStart, viewEnd, width }, 'tg') : null,
          // w32-fix5 AUD-151: no "Bar 1" flag on Audio Edit while the song has no bars (meter unsure); B and Tempo & meter set it.
          timing?.onBarOne && !(audioRow && barsShown && barList && barList.length) && !(audioRow && noBars) ? jsx(MusicBarOneHandle, { time: timing.barOne, viewStart, viewEnd, width, timeAt, snap: barOneSnap, onCommit: timing.onBarOne, disabled: Boolean(timing.barOneDisabled) }, 'b1') : null,
          jsx('div', { className: 'mpro-marks', 'data-testid': 'mpro-marks', 'data-beat-mode': markers.beatMode, 'data-beats': markers.beatCount, 'data-downbeats': markers.downbeatCount, 'data-beats-drawn': markers.beats.length, 'data-downbeats-drawn': markers.downbeats.length, children: [
            markers.beats.map(time => jsx('i', { className: 'mpro-mk is-beat', 'data-kind': 'beat', 'data-t': time, style: { left: `${xAt(time)}px` } }, `b${time}`)),
            markers.dots.length ? jsx('span', { className: 'mpro-beatrow', 'data-testid': 'mpro-beatrow', 'data-beats': markers.dots.length, children: markers.dots.map(time => jsx('i', { className: 'mpro-bdot', 'data-t': time, style: { left: `${Math.round(xAt(time))}px` } }, `d${time}`)) }, 'row') : null,
            markers.downbeats.map(time => jsx('i', { className: `mpro-mk is-down${gridUnsure ? ' is-unsure' : ''}`, 'data-kind': 'downbeat', 'data-t': time, title: gridUnsure ? 'Bar · unsure' : undefined, style: { left: `${xAt(time)}px` } }, `d${time}`))
          ] }, 'mk'),
          markers.beatMode === 'hidden' && !audioRow ? jsx('span', { className: 'mpro-beatchip', 'data-testid': 'mpro-beats-hidden', title: 'Zoom in to see each beat', children: 'Beats hidden · zoom in' }, 'bh') : null,
          typeof timing?.overWave === 'function' ? timing.overWave({ viewStart, viewEnd, duration }) : null  // drawn over the sound (Effects automation)
        ]
      }),
      ] }),
      // w10-audio item 4/5 (E15 ⑤): the stem lanes right under the waveform, in the same 220 px.
      typeof timing?.underWave === 'function' ? jsx('div', { 'data-testid': 'trk-stems', children: timing.underWave({ viewStart, viewEnd, duration, Head: TrackHead }) }, 'stems') : null,
      layers.energy !== false && energyRows.length ? jsxs('div', { className: 'mpro-trk', 'data-testid': 'trk-energy', children: [jsx(TrackHead, { id: 'energy', name: 'Energy', onHide: audioRow ? null : () => timing?.onLayers?.({ ...layers, energy: false }) }, 'hd'), jsx(MusicEnergyLane, { energy: energyRows, viewStart, viewEnd, width, bars: audioRow ? null : barLines, height: audioRow ? 32 : 22 }, 'en')] }, 'en') : null,
      // w6-song: the song map's tracks as rows on this clock (same viewStart / viewEnd / width as the waveform).
      // w7-spur: they scroll under the fixed ruler, band and waveform; "+ N hidden" sits at the foot of the head column.
      mapRows
        ? jsx(SongMapRows, { source, approvedRoots: timing.songMap.approvedRoots, projectId: timing.songMap.projectId, analyse, analysed: !timeOnly, viewStart, viewEnd, width, bars: audioRow ? [] : barLines, extraHidden, onShowAll: showEveryTrack, lanesMenu: audioRow, onTracks: audioRow ? setMapTracks : null }, 'smap')
        : audioRow ? null : jsx(TrackFoot, { count: extraHidden, onShowAll: showEveryTrack }, 'foot'),
      // fs-music5: each marker is a thin line down through the lanes (1 px, marker colour; IN / OUT are 3 px green / orange).
      jsx(MusicMarkerLines, { markers: markerList, viewStart, viewEnd, width, top: audioRow ? AUDIO_RULER_H + (barsShown && barList && barList.length ? AUDIO_EVENT_H : 0) + (markerRow && markersShown && markerList.length > 0 ? AUDIO_EVENT_H : 0) : MUSIC_RULER_H + (markerRow ? MUSIC_MARKER_ROW_H : 0) }, 'mlines'),
      // fs-inout: the shared IN/OUT sign (E17) through ruler, lanes and waveform: tint inside, dim outside, thin accent edges.
      jsx(InoutRange, {
        start: selection.start, end: selection.end >= duration - 1e-6 ? null : selection.end, duration, viewStart, viewEnd, disabled,
        onEdge, snap: (time, event) => snapTime(time, event.altKey), nudge: nudgeHandle, testid: 'mpro-io',
        ids: { band: 'mpro-sel', dimL: 'mpro-shade-l', dimR: 'mpro-shade-r', in: 'mpro-h-in', out: 'mpro-h-out', tip: 'mpro-io-tip' }
      }, 'io'),
      playheadVisible
        ? jsx('div', { className: 'mpro-ph', 'data-testid': 'mpro-playhead', 'data-time': Number(playhead).toFixed(3), style: { left: `${xAt(playhead)}px` }, 'aria-hidden': 'true' }, 'ph')
        : null
    ] }, 'tl')] }),
    audioRow ? audioTransport : jsxs('div', { className: 'mpro-transport', 'data-testid': 'mpro-transport', role: 'group', 'aria-label': 'Transport', children: [
      // L5-02: two ways to listen. Song plays from the playhead to the end (Space); Play plays IN -> OUT (Shift+Space), looped with Loop (L).
      onPlaySong ? jsxs('button', { type: 'button', className: 'fim-btn mpro-btn mpro-play', 'data-testid': 'mpro-play-song', disabled: !audioReady, onClick: onPlaySong, 'aria-label': playMode === 'song' ? 'Pause song' : 'Play song from the playhead', 'aria-pressed': playMode === 'song', 'aria-keyshortcuts': 'Space', title: playMode === 'song' ? 'Pause (Space)' : 'Play the song from the playhead (Space)', children: [jsx(MusicProIcon, { name: playMode === 'song' ? 'pause' : 'play' }, 'i'), jsx('span', { children: playMode === 'song' ? 'Pause' : 'Song' }, 't')] }, 'song') : null,
      jsxs('button', { type: 'button', className: 'fim-btn mpro-btn mpro-play', 'data-testid': 'mpro-play', disabled: !audioReady, onClick: onToggle, 'aria-label': playing && playMode !== 'song' ? 'Pause selection' : 'Play selection', 'aria-pressed': playing && playMode !== 'song', 'aria-keyshortcuts': 'Shift+Space', title: playing && playMode !== 'song' ? 'Pause (Shift+Space)' : 'Play IN → OUT (Shift+Space)', children: [jsx(MusicProIcon, { name: playing && playMode !== 'song' ? 'pause' : 'play' }, 'i'), jsx('span', { children: playing && playMode !== 'song' ? 'Pause' : 'IN → OUT' }, 't')] }, 'play'),
      jsxs('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-stop', disabled: !audioReady, onClick: onStop, 'aria-label': 'Return to IN', title: 'Stop and return to IN', children: [jsx(MusicProIcon, { name: 'stop' }, 'i'), jsx('span', { children: 'Stop' }, 't')] }, 'stop'),
      jsxs('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-loop', disabled: !audioReady, onClick: onLoop, 'aria-label': 'Loop selection', 'aria-pressed': loop, 'aria-keyshortcuts': 'L', title: loop ? 'Loop IN → OUT is on (L)' : 'Loop IN → OUT (L)', children: [jsx(MusicProIcon, { name: 'loop' }, 'i'), jsx('span', { children: loop ? 'Loop on' : 'Loop' }, 't')] }, 'loop'),
      jsxs('span', { className: 'mpro-timecode', 'data-testid': 'mpro-timecode', children: [
        jsx('b', { 'data-testid': 'mpro-time', children: Number.isFinite(playhead) ? formatMusicTime(playhead, true) : '—' }, 'cur'),
        jsx('span', { className: 'mpro-sep', children: ' / ' }, 'sep'),
        jsx('span', { 'data-testid': 'mpro-total', title: 'Song length', children: formatMusicTime(duration, true) }, 'tot')
      ] }),
      !audioReady ? jsx('span', { className: 'mpro-note', children: playbackSrc ? 'Loading audio…' : 'Song not analysed' }, 'wait') : null,
      jsx('span', { className: 'mpro-grow' }),
      jsxs('span', { className: 'mpro-range', role: 'group', 'aria-label': 'Selection', children: [
      jsxs('label', { className: 'mpro-field', children: [jsx('span', { children: 'IN' }, 't'), fieldInput('in', 'In')] }, 'fin'),
      jsxs('label', { className: 'mpro-field', title: selection.end >= duration - 1e-6 && selection.start > 0 ? 'OUT not set: IN–OUT runs to the end (O sets it)' : undefined, children: [jsx('span', { children: 'OUT' }, 't'), fieldInput('out', 'Out')] }, 'fout'),
      jsxs('label', { className: 'mpro-field', children: [jsx('span', { children: 'Length' }, 't'), fieldInput('length', 'Length', { 'data-min': lengthBounds.min, 'data-max': lengthBounds.max }), jsx('span', { className: 'mpro-unit', title: 'Length in seconds', children: 's' }, 'u')] }, 'flen')
      ] }, 'range'),
      jsx('span', { className: 'mpro-derived select-text', 'data-testid': 'mpro-derived', children: [
        barsValue === null ? null : jsx('span', { 'data-testid': 'mpro-bars', title: barsTitle, children: barsText }, 'bars'),
        // p13-aud item 3 (AUD-061): a generation length applies to a clip made for the generator, never to a song on Audio.
        Math.abs(drift) > 0.0005 && !timing ? jsx('span', { 'data-testid': 'mpro-clip', title: `The generator takes whole seconds (${Math.min(maxGenerationSeconds, 5)}–${maxGenerationSeconds} s): the clip is made ${generatedDuration} s long, so its end shifts by ${drift >= 0 ? '+' : ''}${drift.toFixed(3)} s.`, children: `Generated as ${generatedDuration} s (${drift >= 0 ? '+' : ''}${drift.toFixed(2)} s)` }, 'clip') : null
      ] }, 'derived')
    ] }),
    snapNotice ? jsx('p', { className: 'mpro-note', 'aria-live': 'polite', 'data-testid': 'mpro-snap', children: snapNotice }, 'snap') : null,
    audioRow ? null : jsxs('section', { className: 'mpro-events', 'data-testid': 'mpro-events', 'aria-label': 'Musical events', 'data-beats': counts.beats, 'data-downbeats': counts.downbeats, 'data-sections': counts.sections, children: [
      jsxs('div', { className: 'mpro-ev-head', children: [
        jsx('h3', { className: 'fim-label', children: 'Events in selection' }, 'h'),
        jsx('span', { className: 'mpro-counts select-text', 'data-testid': 'mpro-counts', children: musicCountsText(counts) }, 'c'),
        jsx('span', { className: 'mpro-grow' }, 'g'),
        // F3b T-C: a view option in a bar is a checkbox with a fixed word.
        jsxs('label', { className: 'fw-check mpro-check', children: [
          jsx('input', { type: 'checkbox', 'data-testid': 'mpro-beats-toggle', checked: showBeats, disabled: !counts.beats && !counts.accents, onChange: () => setShowBeats(value => !value) }, 'i'),
          jsx('span', { children: 'Beats' }, 't')
        ] }, 'tg')
      ] }),
      rows.length
        ? jsxs('div', { className: 'mpro-ev-wrap', children: [jsx('div', { className: 'mpro-ev-list', role: 'list', ref: listRef, 'data-testid': 'mpro-ev-list', tabIndex: 0, 'aria-label': 'Events in the selection (scrolls)', onScroll: event => { const l = event.currentTarget; setMoreBelow(l.scrollTop + l.clientHeight < l.scrollHeight - 2) }, children: rows.map((row, index) => {
            const key = `${row.kind}-${row.time}-${index}`
            const active = activeKey === key
            return jsxs('div', { className: `mpro-ev is-${row.kind} ${active ? 'is-active' : ''} ${index === currentIndex ? 'is-current' : ''}`, role: 'listitem', 'data-testid': 'mpro-ev', 'data-kind': row.kind, 'data-current': index === currentIndex ? 'true' : 'false', 'aria-current': index === currentIndex ? 'true' : undefined, onMouseEnter: () => setHoverKey(key), onMouseLeave: () => setHoverKey(null), children: [
              jsxs('button', { type: 'button', className: 'mpro-ev-main', 'aria-pressed': selectedKey === key, title: 'Select and move the playhead here', onFocus: () => setSelectedKey(key), onMouseDown: event => event.preventDefault(), onClick: () => { setSelectedKey(key); onSeek(row.time) }, children: [
                jsx('i', { className: 'mpro-dot', 'aria-hidden': 'true' }, 'd'),
                jsx('span', { className: 'mpro-ev-label', 'data-testid': 'mpro-ev-label', children: row.label }, 'l'),
                jsx('span', { className: 'mpro-ev-time', 'data-testid': 'mpro-ev-time', title: 'Song time', children: formatMusicTime(row.time, true) }, 't'),
                Math.abs(row.time - row.frame / FPS) > 0.0005 ? jsx('span', { className: 'mpro-ev-time is-shot', title: 'Time inside the shot (counted from IN)', children: `shot ${formatMusicTime(row.frame / FPS, true)}` }, 's') : null,
                row.tag ? jsx('span', { className: 'mpro-tag', 'data-testid': 'mpro-ev-tag', title: `Section starts here · ${formatMusicTime(row.tagTime, true)}`, children: row.tag }, 'g') : null
              ] }, 'm'),
              active
                ? jsxs('span', { className: 'mpro-ev-actions', children: [
                    jsx(CopyButton, { appearance: 'inline', text: formatMusicTime(row.frame / FPS, true), label: 'Copy shot timestamp', showLabel: true, iconClassName: 'hidden' }, 'c'),
                    jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-ev-insert', title: 'Insert the shot time into the Video prompt', onClick: () => onInsertTimestamp(row.frame / FPS), children: 'Insert' }, 'i'),
                    jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-ev-keyframe', title: 'Add a keyframe at this time', onClick: () => onAddKeyframe(row), children: 'Keyframe' }, 'k')
                  ] }, 'a')
                : null
            ] }, key)
          }) }), moreBelow ? jsx('span', { className: 'mpro-more', 'data-testid': 'mpro-more', 'aria-hidden': 'true', children: 'More below ↓' }, 'mb') : null] })
        : jsx('p', { className: 'mpro-note', children: timeOnly ? 'Bars, beats and sections appear after Analyse.' : 'No detected events in this selection.' })
    ] }),
    audioRow ? null : jsx(MusicMarkerList, { kit: timing?.markers || null, onSeek }, 'markers')
  ] }, 'col'),
  // w17-ainsp item 1: with an inspector the page renders it (Song · History, or nothing while hidden: the work widens).
  timing?.inspector ? inspectorEl
    : aside ? jsx('aside', { className: 'mpro-aside fmu-aside', 'data-testid': 'fmu-aside', 'aria-label': 'Tempo & meter', children: aside }, 'aside') : analyseBox
  ] })
}

export { musicAnalyseChoice, MusicProCanvas, MusicProIcon, MusicProOverview, MusicProPanel, createMusicBridgeWindowId, formatMusicRulerTime, musicBridgeSnapshot, musicCountsText, musicProEnvelope, musicProEventRows, musicProPlaceLabels };
