import { ToolbarButton } from "../../shared/ui/components/workstation.js";
import { useMusicTransportLifecycle } from "./parts/use-music-transport-lifecycle.js";
import { useMusicTransportActions } from "./parts/use-music-transport-actions.js";
import { useMusicTimelineBridge } from "./parts/use-music-timeline-bridge.js";
// Migrated declarations: original text and comments preserved.

import { GroupLabel, Slider } from "../../shared/ui/primitives/slider.js";
import { mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { DURATION_MAX, FPS } from "../../shared/util/constants.js";
import { basename } from "../../shared/util/paths/is-url.js";
import { readGrantedDataUrl } from "../../shared/api/sdk-doors.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { MusicProPanel } from "../pro/music-bridge-snapshot.js";
import { formatMusicTime, musicEventsInRange, musicEvidenceDuration, musicTransportErrorMessage, musicTransportKeyboardAction } from "../transport/format-music-time.js";
import { musicLengthBounds, musicSelectionOptions, musicTransportSelectionSnapshot } from "../transport/music-transport-transition.js";
import { MusicOverview, MusicWaveform } from "../waveform/draw-music-envelope.js";
import { musicShortcut, musicShortcutStep } from "../transport/music-shortcuts.js";
import { musicMarkerKey } from "../markers/music-marker-keys.js";
import { musicAudio } from "../transport/music-audio-el.js";
import { musicSelectionMutation } from "../transport/music-transport-transition.js";
import { Button, CopyButton, EmptyState, Input } from "@hermes/plugin-sdk";
import React from "react";
import { jsx, jsxs } from "react/jsx-runtime";


function MusicTimeline({
  source,
  analysis,
  peaks,
  selection,
  approvedRoots,
  onPickTrack,
  onAnalysis,
  onPeaks,
  onSelection,
  onInsertTimestamp,
  onAddKeyframe,
  surfaceVisible = true,
  maxGenerationSeconds = DURATION_MAX,
  playheadRef = null,
  bridgeWindowId = null,
  bridgeProjectId = null,
  bridgeContextKey = 'no-project',
  bridgeContextEpoch = 'unknown',
  activeTab = 'music',
  workspaceNotice = null,
  variant = 'classic',
  timing = null
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [viewCenter, setViewCenter] = useState(0)
  const [playhead, setPlayhead] = useState(null)
  if (playheadRef && typeof playheadRef === 'object') playheadRef.current = playhead
  const [transport, setTransport] = useState({
    status: 'no_source',
    sourceToken: 0,
    mediaDuration: null,
    logicalTransportTime: 0,
    ready: false,
    playing: false,
    errorCode: null
  })
  const [followSuspended, setFollowSuspended] = useState(false)
  const [loopSelection, setLoopSelection] = useState(false)
  const audioRef = useRef(null)
  // Effects follows this element's clock to play its render in time (audio/audio-effects-live.js).
  useEffect(() => { const el = audioRef.current; musicAudio.current = el; return () => { if (musicAudio.current === el) musicAudio.current = null } })
  const transportRef = useRef(transport)
  const duration = musicEvidenceDuration(analysis)
  // L5-02: in the pro surface IN -> OUT is any range of the song (to loop, to mark);
  // the 5-20 s cap is only the length a take is generated with (generatedDuration).
  const selectionMax = variant === 'pro' ? Infinity : maxGenerationSeconds
  const lengthBounds = musicLengthBounds(duration, variant === 'pro' ? duration : maxGenerationSeconds)
  const selectionSnapshotRef = useRef(null)
  const currentSelection = musicTransportSelectionSnapshot(
    selection,
    duration,
    selectionMax,
    selectionSnapshotRef.current,
    musicSelectionOptions(variant)
  )
  selectionSnapshotRef.current = currentSelection
  const selectionRef = useRef(currentSelection)
  selectionRef.current = currentSelection
  const durationRef = useRef(duration)
  durationRef.current = duration
  const loopSelectionRef = useRef(loopSelection)
  loopSelectionRef.current = loopSelection
  const playIntentRef = useRef(0)
  const activePlayAttemptRef = useRef(null)
  const playAcceptanceRef = useRef(null)
  const rafRef = useRef(null)
  const scrubFrameRef = useRef(null)
  const surfaceWasVisibleRef = useRef(surfaceVisible)
  const [timeFields, setTimeFields] = useState({ in: '0:00.000', out: '0:05.000', length: '5.000' })
  const [dataPlaybackSrc, setDataPlaybackSrc] = useState('')
  const dataFallbackAttemptRef = useRef('')
  const hydrationSourceRef = useRef('')
  const bridgeSessionStartedAtRef = useRef(Date.now() / 1000)
  const bridgeProcessedActionsRef = useRef(new Set())
  const bridgeRevisionRef = useRef(0)
  const bridgeInputRef = useRef(null)
  const bridgePublishInFlightRef = useRef(false)
  const bridgeActionPollInFlightRef = useRef(false)
  const playing = transport.playing
  const audioReady = transport.ready
  const transportError = transport.errorCode ? musicTransportErrorMessage(transport.errorCode) : ''
  const viewSpan = duration ? Math.min(duration, Math.max(5, duration / Math.max(1, zoom))) : 5
  const viewStart = duration ? Math.min(Math.max(0, duration - viewSpan), Math.max(0, viewCenter - viewSpan / 2)) : 0
  const viewEnd = viewStart + viewSpan
  const rawLength = currentSelection ? currentSelection.end - currentSelection.start : 0
  const generatedDuration = Math.min(maxGenerationSeconds, Math.max(5, Math.round(rawLength)))
  const drift = generatedDuration - rawLength
  const tempo = analysis?.tempo_global
  const meter = analysis?.meter
  const tempoStatus = tempo?.status || (tempo?.bpm == null ? 'none' : 'fixed')
  const meterStatus = meter?.status || (meter?.value == null ? 'none' : 'fixed')
  const barCount =
    tempo?.bpm && tempoStatus === 'fixed' && meter?.value && meterStatus === 'fixed'
      ? Math.max(0, Math.round(rawLength / ((60 / tempo.bpm) * meter.value)))
      : null
  const approximateBars = barCount !== null && Number(tempo?.confidence) < 0.5
  const rebasedEvents = musicEventsInRange(analysis, currentSelection)
  const proxyPath = analysis?.proxy_path || ''
  const proxySrc = proxyPath ? mediaStreamUrl(proxyPath) : ''
  const playbackSrc = dataPlaybackSrc || proxySrc
  const proxySrcRef = useRef(playbackSrc)
  proxySrcRef.current = playbackSrc
  bridgeInputRef.current = {
    contextKey: bridgeContextKey,
    contextEpoch: bridgeContextEpoch,
    projectId: bridgeProjectId,
    activeTab,
    surfaceVisible,
    trackName: source ? basename(source) : null,
    trackSha256: analysis?.source_sha256 || analysis?.track_sha256 || null,
    analysisStatus: error && source && !analysis ? 'error' : busy && !analysis ? 'loading' : analysis ? 'ready' : 'none',
    analysisAvailable: Boolean(analysis),
    duration,
    selection: currentSelection,
    transport,
    notice: error
      ? { tone: 'error', text: error }
      : transportError
        ? { tone: 'error', text: transportError }
        : workspaceNotice || { tone: 'info', text: '' },
    music: timing ? { analysis, layers: timing.layers, timing } : undefined
  }
  useEffect(() => {
    if (dataFallbackAttemptRef.current === proxyPath) return
    dataFallbackAttemptRef.current = ''
    setDataPlaybackSrc('')
  }, [proxyPath])

  useEffect(() => {
    const fallback =
      dataFallbackAttemptRef.current === proxyPath ||
      !proxyPath ||
      (transport.errorCode !== 'media_invalid' && transport.errorCode !== 'media_error')
        ? null
        : proxyPath
    // Second try after the hermes-media:// stream failed: the proxy's bytes through the Hermes SDK
    // (ctx.files.readDataUrl, 16 MiB at most), only when it lies in a folder the artist granted Continuo.
    if (!fallback) return undefined
    dataFallbackAttemptRef.current = proxyPath
    let live = true
    void readGrantedDataUrl(fallback)
      .then(dataUrl => {
        if (live && typeof dataUrl === 'string' && dataUrl.startsWith('data:audio/')) setDataPlaybackSrc(dataUrl)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [proxyPath, transport.errorCode])

  const {
    cancelPendingScrub, commitTimeField, fitSelection, changeZoom,
    changeViewCenter, revealPlayhead, updateTransport
  } = useMusicTransportLifecycle({
    get currentSelection() { return currentSelection }, get duration() { return duration }, get surfaceVisible() { return surfaceVisible }, get playhead() { return playhead },
    get viewEnd() { return viewEnd }, get viewStart() { return viewStart }, get followSuspended() { return followSuspended }, get transport() { return transport },
    get viewCenter() { return viewCenter }, get playbackSrc() { return playbackSrc }, get scrubFrameRef() { return scrubFrameRef }, get audioRef() { return audioRef },
    get transportRef() { return transportRef }, get activePlayAttemptRef() { return activePlayAttemptRef }, get rafRef() { return rafRef }, get setTransport() { return setTransport },
    get setPlayhead() { return setPlayhead }, get surfaceWasVisibleRef() { return surfaceWasVisibleRef }, get setTimeFields() { return setTimeFields }, get applySelection() { return applySelection },
    get maxGenerationSeconds() { return selectionMax }, get setFollowSuspended() { return setFollowSuspended }, get setViewCenter() { return setViewCenter }, get setZoom() { return setZoom },
    get selectionRef() { return selectionRef }, get durationRef() { return durationRef }, get loopSelectionRef() { return loopSelectionRef }, get playIntentRef() { return playIntentRef }, get playModeRef() { return playModeRef },
    get setError() { return setError }, get playAcceptanceRef() { return playAcceptanceRef }, get proxySrcRef() { return proxySrcRef }, get proxySrc() { return proxySrc },
    get variant() { return variant }
  });


  const {
    analyze, stopAnalysis, showEngine, togglePlay, seek, nudgePlayhead,
    startScrub, moveScrub, endScrub, applySelection
  } = useMusicTransportActions({
    get analyse() { return analyse }, get setAnalyse() { return setAnalyse }, get analysePollRef() { return analysePollRef }, get peaksRef() { return peaksRef },
    get approvedRoots() { return approvedRoots }, get onAnalysis() { return onAnalysis }, get onPeaks() { return onPeaks }, get source() { return source },
    get analysis() { return analysis }, get surfaceVisible() { return surfaceVisible }, get currentSelection() { return currentSelection }, get duration() { return duration },
    get updateTransport() { return updateTransport }, get playhead() { return playhead }, get cancelPendingScrub() { return cancelPendingScrub }, get maxGenerationSeconds() { return selectionMax },
    get playModeRef() { return playModeRef }, get setPlayMode() { return setPlayMode }, get variant() { return variant },
    get onSelection() { return onSelection }, get setBusy() { return setBusy }, get setError() { return setError }, get hydrationSourceRef() { return hydrationSourceRef },
    get audioRef() { return audioRef }, get transportRef() { return transportRef }, get playIntentRef() { return playIntentRef }, get playAcceptanceRef() { return playAcceptanceRef },
    get activePlayAttemptRef() { return activePlayAttemptRef }, get setTransport() { return setTransport }, get setPlayhead() { return setPlayhead }, get scrubFrameRef() { return scrubFrameRef }
  });

  useMusicTimelineBridge({
    get surfaceVisible() { return surfaceVisible }, get setLayers() { return timing?.onLayers || null }, get layers() { return timing?.layers || null },
    get markAtPlayhead() { return markAtPlayhead }, get clearRange() { return clearRange }, get fitSelection() { return fitSelection },
    get analyze() { return analyze }, get stopAnalysis() { return stopAnalysis }, get analyse() { return analyse }, get showEngine() { return showEngine },
    get bridgeContextEpoch() { return bridgeContextEpoch }, get bridgeWindowId() { return bridgeWindowId }, get applySelection() { return applySelection }, get currentSelection() { return currentSelection },
    get revealPlayhead() { return revealPlayhead }, get seek() { return seek }, get togglePlay() { return togglePlay }, get bridgeRevisionRef() { return bridgeRevisionRef },
    get setLoopSelection() { return setLoopSelection }, get setSnapOn() { return setSnapOn }, get gridCorrect() { return timing?.onGridCorrect || null }, get markerKey() { return runMarkerKey }, get transportRef() { return transportRef }, get audioRef() { return audioRef }, get bridgePublishInFlightRef() { return bridgePublishInFlightRef },
    get bridgeInputRef() { return bridgeInputRef }, get bridgeActionPollInFlightRef() { return bridgeActionPollInFlightRef }, get bridgeSessionStartedAtRef() { return bridgeSessionStartedAtRef }, get bridgeProcessedActionsRef() { return bridgeProcessedActionsRef }
  });

  // P8: I / O set IN / OUT at the playhead (the same mutation as dragging the edge there).
  // fs-inout (pro): I past OUT clears OUT (IN-OUT runs to the end, OUT reads "–"); O before IN clears IN.
  const markAtPlayhead = side => {
    if (!currentSelection || !Number.isFinite(playhead)) return null
    const opts = musicSelectionOptions(variant)
    const frame = opts.minimum || 0
    const next = variant === 'pro'
      ? side === 'in'
        ? opts.normalizeSelection({ start: playhead, end: currentSelection.end > playhead + frame ? currentSelection.end : duration }, duration, selectionMax)
        : opts.normalizeSelection({ start: currentSelection.start < playhead - frame ? currentSelection.start : 0, end: playhead }, duration, selectionMax)
      : musicSelectionMutation(currentSelection, side === 'in' ? 'snap-in' : 'snap-out', playhead, duration, selectionMax, opts)
    const applied = next ? applySelection(next) : null
    return applied ? applied.selection : null
  }
  // Alt+X: no IN-OUT (the whole song), as in the source monitor.
  const clearRange = () => {
    if (!currentSelection || !duration) return null
    const applied = applySelection({ start: 0, end: duration })
    return applied ? applied.selection : null
  }
  const stepPlayhead = (direction, beat) => {
    const from = Number.isFinite(playhead) ? playhead : currentSelection?.start
    const next = musicShortcutStep(from, direction, beat, analysis?.beats, duration)
    return next === null ? null : seek(next)
  }
  // fs-music4 S4: markers, hot cues and bar jumps; the agent's verbs run the same function (by: hermes).
  // p13-aud item 2 (AUD-007): bar jumps go by the artist's bars (Bar 1 + meter, re-resolved) once they exist.
  // w32-fix5 AUD-151: with the meter unsure (the page's jumpReason) the detector's downbeats are no bars: jumps go by beats.
  const barAnalysis = Array.isArray(timing?.bars) && timing.bars.length ? { ...analysis, downbeats: timing.bars } : timing?.markers?.jumpReason ? { ...analysis, downbeats: [] } : analysis
  const runMarkerKey = (shortcut, by = 'artist') => musicMarkerKey(shortcut, { markers: timing?.markers, playhead: Number.isFinite(playhead) ? playhead : currentSelection?.start, analysis: barAnalysis, duration, seek, by })
  const handleTimelineKeyDown = event => {
    if (variant !== 'pro') {
      if (musicTransportKeyboardAction(event.key, event.target) !== 'toggle') return
      event.preventDefault()
      void togglePlay()
      return
    }
    // Pro surface: Space (song from the playhead), Shift+Space (IN -> OUT), L (loop), I, O,
    // Left/Right (Shift: one beat), F. Typing in a field keeps its keys.
    const shortcut = musicShortcut(event)
    if (!shortcut) return
    // A slider with focus (playhead, IN/OUT flag, overview) keeps its own arrows.
    if (shortcut.kind === 'step' && event.target && typeof event.target.getAttribute === 'function' && event.target.getAttribute('role') === 'slider') return
    event.preventDefault()
    if (shortcut.kind === 'toggle') void togglePlay('song')
    else if (shortcut.kind === 'range') void togglePlay('range')
    else if (shortcut.kind === 'loop') setLoopSelection(value => !value)
    else if (shortcut.kind === 'snap') setSnapOn(value => !value)
    else if (shortcut.kind === 'in' || shortcut.kind === 'out') markAtPlayhead(shortcut.kind)
    else if (shortcut.kind === 'clear') clearRange()
    else if (shortcut.kind === 'fit') fitSelection()
    else if (shortcut.kind === 'whole') changeZoom(1)
    else if (shortcut.kind === 'zoom') changeZoom(Math.max(1, Math.min(Math.max(1, duration / 5), zoom * (shortcut.direction > 0 ? 1.5 : 1 / 1.5))))
    else if (shortcut.kind === 'tool') { if (typeof timing?.onTool === 'function') timing.onTool(shortcut.id) }
    else if (shortcut.kind === 'step') stepPlayhead(shortcut.direction, shortcut.beat)
    else if (shortcut.kind === 'bar_one') { if (typeof timing?.onBarOneHere === 'function') timing.onBarOneHere() }
    else void runMarkerKey(shortcut)
  }

  // A click on the waveform leaves focus on the page: while Music is on screen the
  // same keys work from there too (as the Image module's keys do). Focus inside
  // the surface is handled by the region's onKeyDown above, so nothing runs twice.
  const shortcutRef = useRef(null)
  shortcutRef.current = handleTimelineKeyDown
  // L5-02: what the transport plays: 'song' (Space, from the playhead to the end) or 'range' (IN -> OUT).
  // Declared after the older hooks so their order (and the contract checks reading it) is unchanged.
  const [playMode, setPlayMode] = useState(null)
  const playModeRef = useRef('range')
  // L5-04: one visible Snap toggle (N); Alt inverts it for one drag.
  const [snapOn, setSnapOn] = useState(true)
  // fs-inout (E18): the song analysis on request: none | running (progress, Stop) | done; the engine choice.
  // Declared after the older hooks (their order is read by contract checks).
  const [analyse, setAnalyse] = useState({ status: 'none', progress: 0, jobId: null, engines: [], engine: '' })
  const analysePollRef = useRef(null)
  const peaksRef = useRef(null)
  useEffect(() => () => { if (analysePollRef.current) analysePollRef.current.live = false }, [source])
  // "ready" only with a real analysis; a song opened without one is "none" (running = "loading").
  if (analysis?.time_only) {
    bridgeInputRef.current.analysisStatus = error ? 'error' : analyse.status === 'running' ? 'loading' : 'none'
    bridgeInputRef.current.analysisAvailable = false
  } else if (analyse.status === 'running') bridgeInputRef.current.analysisStatus = 'loading'
  if (bridgeInputRef.current.music) bridgeInputRef.current.music.editor = { playMode: transport.playing ? playMode : null, loop: loopSelection, snap: snapOn }
  useEffect(() => {
    if (variant !== 'pro' || !surfaceVisible || typeof document === 'undefined') return undefined
    const onKey = event => {
      if (!(event.target === document.body || event.target === document.documentElement)) return
      if (shortcutRef.current) shortcutRef.current(event)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [variant, surfaceVisible])

  const stopToIn = async () => {
    if (!currentSelection) return
    if (transportRef.current.playing || audioRef.current?.paused === false) await togglePlay()
    seek(currentSelection.start)
  }
  // One <audio> element for both layouts: the transport contract owns exactly one media element.
  const audioElement = jsx('audio', { ref: audioRef, preload: 'metadata', className: 'hidden', 'aria-label': 'Music playback' }, 'audio')
  // One source of truth for "scrubbing is inert after a media error", shared by both layouts.
  const scrubGuard = { disabled: transport.status === 'error' }
  // Both layouts route IN/OUT edits through the same normalising mutation.
  const selectionWiring = { onSelectionChange: applySelection }
  if (variant === 'pro') {
    return jsxs('div', {
      className: 'mpro-root',
      role: 'region',
      tabIndex: 0,
      'aria-label': 'Music timeline',
      onKeyDown: handleTimelineKeyDown,
      children: [
        error || transportError ? jsx('p', { className: 'mpro-err', role: 'alert', children: error || transportError }) : null,
        analysis && currentSelection
          ? jsx(MusicProPanel, {
              analysis, peaks, duration, selection: currentSelection, viewStart, viewEnd, zoom, maxZoom: Math.max(1, duration / 5),
              snapOn, onSnap: () => setSnapOn(value => !value),
              playhead, playing, playMode: playing ? playMode : null, audioReady, loop: loopSelection, busy, source, playbackSrc, disabled: scrubGuard.disabled,
              maxGenerationSeconds, selectionMax, timeFields, lengthBounds, rawLength, generatedDuration, drift, tempo, meter, tempoStatus, meterStatus,
              followSuspended,
              onZoom: changeZoom, onFit: fitSelection, onViewCenter: changeViewCenter, onReveal: revealPlayhead, onSeek: seek,
              onSelectionChange: selectionWiring.onSelectionChange, onToggle: () => void togglePlay('range'), onPlaySong: () => void togglePlay('song'), onStop: () => void stopToIn(),
              onLoop: () => setLoopSelection(value => !value), onAnalyse: () => void analyze(),
              // p13b-aud item 2: a stored result of the chosen engine is shown at once; otherwise the choice is Analyse's engine.
              analyse, onAnalyseEngine: engine => ((analyse.stored || []).includes(engine) ? void showEngine(engine) : setAnalyse(current => ({ ...current, engine }))),
              onShowEngine: engine => void showEngine(engine), onStopAnalysis: () => void stopAnalysis(),
              onTimeFieldChange: (field, value) => setTimeFields(current => ({ ...current, [field]: value })),
              onTimeFieldCommit: commitTimeField, onNudgePlayhead: nudgePlayhead,
              onInsertTimestamp, onAddKeyframe, timing
            })
          : source
            ? jsxs('div', { className: 'mpro-wait', 'data-testid': 'mpro-wait', children: [
                // p12-audb finding 1: busy is /music/open (length, waveform, playback proxy), never an analysis; it says so.
                jsx('span', { 'data-testid': 'mpro-wait-text', children: busy ? 'Opening…' : error ? 'Analysis did not finish.' : 'This track has not been analysed.' }, 't'),
                busy ? null : jsx(ToolbarButton, { type: 'button', className: 'fim-btn', 'data-testid': 'mpro-analyse', onClick: () => void analyze(), children: error ? 'Retry' : 'Analyse' }, 'b')
              ] })
            : null,
        audioElement
      ]
    })
  }

  return jsxs('div', {
    className: 'flex flex-col gap-2',
    role: 'region',
    tabIndex: 0,
    'aria-label': 'Music timeline',
    onKeyDown: handleTimelineKeyDown,
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(Button, {
            type: 'button',
            variant: 'secondary',
            size: 'sm',
            onClick: onPickTrack,
            children: source ? 'Change track' : 'Choose track'
          }),
          source
            ? jsx('span', { className: 'min-w-0 flex-1 truncate text-xs', title: basename(source), children: basename(source) })
            : jsx('span', { className: 'text-xs text-(--ui-text-quaternary)', children: 'No track selected' }),
          source
            ? jsx(Button, {
                type: 'button',
                variant: 'text',
                size: 'micro',
                disabled: busy,
                onClick: () => void analyze(),
                children: busy ? 'Opening…' : analysis ? 'Re-analyse' : 'Analyse'
              })
            : null
        ]
      }),
      error || transportError ? jsx('p', { className: 'text-xs text-destructive', children: error || transportError }) : null,
      analysis && currentSelection
        ? jsxs(React.Fragment, {
            children: [
              jsx('div', {
                className: 'text-xs text-(--ui-text-quaternary)',
                children: 'Overview'
              }),
              jsx(MusicOverview, {
                duration,
                peaks: peaks?.peaks || [],
                bucketsPerSecond: peaks?.buckets_per_sec,
                viewStart,
                viewEnd,
                playhead,
                onViewCenter: changeViewCenter
              }),
              jsxs('div', {
                className: 'flex items-center gap-2',
                children: [
                  jsx('span', {
                    className: 'shrink-0 text-xs text-(--ui-text-quaternary)',
                    children: 'Detail'
                  }),
                  jsx(Slider, {
                    id: 'musicTimelineZoom',
                    value: zoom,
                    min: 1,
                    max: Math.max(1, duration / 5),
                    onChange: changeZoom,
                    ariaLabel: 'Music timeline zoom'
                  }),
                  jsx(Button, {
                    type: 'button',
                    variant: 'ghost',
                    size: 'micro',
                    onClick: fitSelection,
                    children: 'Fit selection'
                  }),
                  jsx('span', {
                    className: 'w-16 shrink-0 text-right text-xs tabular-nums text-(--ui-text-quaternary)',
                    children: `${formatMusicTime(viewSpan)} view`
                  }),
                  jsx(Button, {
                    type: 'button',
                    variant: 'ghost',
                    size: 'micro',
                    disabled: !followSuspended || !Number.isFinite(playhead),
                    onClick: revealPlayhead,
                    children: 'Reveal playhead'
                  })
                ]
              }),
              jsx(MusicWaveform, {
                duration,
                peaks: peaks?.peaks || [],
                bucketsPerSecond: peaks?.buckets_per_sec,
                analysis,
                selection: currentSelection,
                viewStart,
                viewEnd,
                playhead,
                onSelectionChange: selectionWiring.onSelectionChange,
                onScrubStart: startScrub,
                onScrubMove: moveScrub,
                onScrubEnd: endScrub,
                maxGenerationSeconds,
                disabled: scrubGuard.disabled
              }),
              jsxs('div', {
                className: 'grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums',
                children: [
                  jsxs('span', {
                    children: ['IN ', jsx('b', { children: formatMusicTime(currentSelection.start, true) })]
                  }),
                  jsxs('span', {
                    children: ['OUT ', jsx('b', { children: formatMusicTime(currentSelection.end, true) })]
                  }),
                  jsxs('span', { children: ['Selection ', jsx('b', { children: `${rawLength.toFixed(3)} s` })] }),
                  jsxs('span', { children: ['Generated ', jsx('b', { children: `${generatedDuration} s` })] }),
                  jsxs('span', {
                    className: drift ? 'text-(--ui-text-secondary)' : 'text-(--ui-text-quaternary)',
                    children: ['Drift ', jsx('b', { children: `${drift >= 0 ? '+' : ''}${drift.toFixed(3)} s` })]
                  }),
                  jsxs('span', {
                    className: approximateBars ? 'text-(--ui-text-quaternary)' : '',
                    title: approximateBars ? `Tempo confidence ${Number(tempo.confidence).toFixed(3)}` : undefined,
                    children: [
                      'Bars ',
                      jsx('b', { children: barCount === null ? '—' : `${approximateBars ? '~' : ''}${barCount}` })
                    ]
                  }),
                  jsxs('span', {
                    className: 'col-span-2 text-(--ui-text-quaternary)',
                    children: [
                      'Tempo ',
                      jsx('b', { children: tempo?.bpm == null ? '—' : Number(tempo.bpm).toFixed(2) }),
                      ` · ${tempoStatus} · confidence `,
                      jsx('b', { children: tempo?.confidence == null ? '—' : Number(tempo.confidence).toFixed(3) }),
                      ' · meter ',
                      jsx('b', {
                        children:
                          // p13b-aud item 1: the artist's meter first, the detector's after.
                          Number.isInteger(timing?.beatsPerBar) ? `${timing.beatsPerBar} beats/bar` : meterStatus === 'fixed' && meter?.value != null ? `${meter.value} beats/bar` : meterStatus
                      })
                    ]
                  }),
                  analysis?.identified_recording?.title
                    ? jsxs('span', {
                        className: 'col-span-2 text-(--ui-text-quaternary)',
                        children: [
                          'Identified exact recording · ',
                          jsx('b', { children: analysis.identified_recording.title })
                        ]
                      })
                    : null
                ]
              }),
              jsxs('div', {
                className: 'grid grid-cols-2 gap-1',
                children: [
                  ['in', 'In'],
                  ['out', 'Out'],
                  ['length', 'Length']
                ].map(([field, label]) =>
                  jsxs(
                    'label',
                    {
                      className: 'flex min-w-0 flex-col gap-0.5 text-xs text-(--ui-text-quaternary)',
                      children: [
                        label,
                        jsx(Input, {
                          size: 'xs',
                          type: field === 'length' ? 'number' : 'text',
                          min: field === 'length' ? lengthBounds.min : undefined,
                          max: field === 'length' ? lengthBounds.max : duration,
                          step: field === 'length' ? 1 : undefined,
                          value: timeFields[field],
                          'aria-label': `${label} time`,
                          onChange: event => setTimeFields(current => ({ ...current, [field]: event.target.value })),
                          onBlur: event => commitTimeField(field, event.target.value),
                          onKeyDown: event => {
                            if (event.key !== 'Enter') return
                            event.preventDefault()
                            commitTimeField(field, event.currentTarget.value)
                            event.currentTarget.blur()
                          }
                        })
                      ]
                    },
                    field
                  )
                )
              }),
              jsxs('div', {
                className: 'flex items-center gap-2',
                children: [
                  jsx(Button, {
                    type: 'button',
                    variant: 'secondary',
                    size: 'sm',
                    disabled: !audioReady,
                    onClick: () => void togglePlay(),
                    'aria-label': playing ? 'Pause selection' : 'Play selection',
                    'aria-pressed': playing,
                    children: playing ? 'Pause' : 'Play selection'
                  }),
                  jsx(Button, {
                    type: 'button',
                    variant: 'ghost',
                    size: 'micro',
                    disabled: !audioReady,
                    onClick: () => setLoopSelection(value => !value),
                    'aria-label': 'Loop selection',
                    'aria-pressed': loopSelection,
                    children: 'Loop'
                  }),
                  jsx('div', {
                    role: 'slider',
                    tabIndex: 0,
                    className: 'min-w-20 outline-none focus-visible:ring-1',
                    'aria-label': 'Playhead',
                    'aria-valuemin': 0,
                    'aria-valuemax': duration,
                    'aria-valuenow': Number.isFinite(playhead) ? playhead : undefined,
                    'aria-valuetext': Number.isFinite(playhead) ? formatMusicTime(playhead, true) : 'Not positioned',
                    onKeyDown: event => {
                      if (nudgePlayhead(event.key, event.shiftKey)) event.preventDefault()
                    },
                    children: playhead === null ? '—' : formatMusicTime(playhead, true)
                  }),
                  jsx(Button, {
                    type: 'button',
                    variant: 'ghost',
                    size: 'micro',
                    disabled: !audioReady,
                    onClick: () => seek(currentSelection.start),
                    'aria-label': 'Return to IN',
                    children: 'Return to IN'
                  }),
                  !audioReady
                    ? jsx('span', {
                        className: 'text-xs text-(--ui-text-quaternary)',
                        children: playbackSrc ? 'Loading audio…' : 'Song not analysed'
                      })
                    : null
                ]
              }),
              audioElement,
              jsx('div', {
                className: 'flex flex-col gap-1 border-t border-(--fw-line) pt-2',
                children: [
                  jsx(GroupLabel, { label: 'Musical events' }),
                  rebasedEvents.length
                    ? rebasedEvents.map((event, index) =>
                        jsxs(
                          'div',
                          {
                            className: 'flex items-center gap-1 border-b border-(--fw-line) py-1',
                            children: [
                              jsx(CopyButton, {
                                appearance: 'inline',
                                text: formatMusicTime(event.frame / FPS, true),
                                label: 'Copy shot timestamp',
                                showLabel: true,
                                iconClassName: 'hidden'
                              }),
                              jsx('span', {
                                className: 'min-w-0 flex-1 truncate text-xs',
                                children: `${event.label} · shot ${formatMusicTime(event.frame / FPS, true)}`
                              }),
                              jsx(Button, {
                                type: 'button',
                                variant: 'text',
                                size: 'micro',
                                onClick: () => onInsertTimestamp(event.frame / FPS),
                                children: 'Insert'
                              }),
                              jsx(Button, {
                                type: 'button',
                                variant: 'text',
                                size: 'micro',
                                onClick: () => onAddKeyframe(event),
                                children: 'Keyframe'
                              })
                            ]
                          },
                          `${event.kind}-${event.frame}-${index}`
                        )
                      )
                    : jsx('p', {
                        className: 'text-xs text-(--ui-text-quaternary)',
                        children: 'No detected events in this selection.'
                      })
                ]
              })
            ]
          })
        : jsx(EmptyState, {
            className: 'min-h-28',
            title: source ? 'Analyse this track' : 'Choose a track',
            description: source
              ? 'The timeline and playback proxy are created from the local track.'
              : 'Music stays local to this desktop backend.'
          })
    ]
  })
}

export { MusicTimeline };
