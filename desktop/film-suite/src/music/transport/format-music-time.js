// Migrated declarations: original text and comments preserved.
import { FPS, MAX_FRAME, MAX_KEYFRAMES } from "../../shared/util/constants.js";
import { byFrame, newKeyframe } from "../../shared/util/media/by-frame.js";

function formatMusicTime(seconds, precise = false) {
  const digits = precise ? 3 : 2
  const factor = 10 ** digits
  const total = Math.max(0, Math.round((Number(seconds) || 0) * factor))
  const minutes = Math.floor(total / (60 * factor))
  const remainder = ((total - minutes * 60 * factor) / factor).toFixed(digits).padStart(digits === 3 ? 6 : 5, '0')
  return `${minutes}:${remainder}`
}

function musicTimeRulerTicks(viewStart, viewEnd, drawableWidth, options = {}) {
  if (![viewStart, viewEnd, drawableWidth].every(Number.isFinite) || viewEnd <= viewStart || drawableWidth <= 0) return []
  const span = viewEnd - viewStart
  const targetSpacing = Number.isFinite(options.targetSpacingPx) && options.targetSpacingPx > 0
    ? options.targetSpacingPx
    : 72
  const maxTicks = Number.isInteger(options.maxTicks) && options.maxTicks > 1
    ? Math.min(120, options.maxTicks)
    : 120
  const idealStep = span / (drawableWidth / targetSpacing)
  const magnitude = 10 ** Math.floor(Math.log10(idealStep))
  const normalized = idealStep / magnitude
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  const firstIndex = Math.ceil((viewStart - step * 1e-9) / step)
  const lastIndex = Math.floor((viewEnd + step * 1e-9) / step)
  const label = typeof options.formatTime === 'function'
    ? options.formatTime
    : seconds => {
        const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000))
        const minutes = Math.floor(total / 60000)
        const remainder = ((total - minutes * 60000) / 1000).toFixed(3).padStart(6, '0')
        return `${minutes}:${remainder}`
      }
  const ticks = []
  for (let index = firstIndex; index <= lastIndex && ticks.length < maxTicks; index += 1) {
    const time = Number((index * step).toFixed(9))
    if (time < viewStart || time > viewEnd) continue
    ticks.push({ time, label: label(time) })
  }
  return ticks
}

function musicEventTime(event) {
  if (typeof event === 'number') return event
  if (!event || typeof event !== 'object') return null
  const value = event.time ?? event.start ?? event.at
  return Number.isFinite(Number(value)) ? Number(value) : null
}

function parseMusicTime(value, fallback = null) {
  const text = String(value ?? '').trim()
  if (!text) return fallback
  const timecode = text.match(/^(?:(\d+)\s*:\s*)?(\d+(?:\.\d+)?)$/)
  if (!timecode) return fallback
  const minutes = Number(timecode[1] || 0)
  const seconds = Number(timecode[2])
  return Number.isFinite(minutes) && Number.isFinite(seconds) ? minutes * 60 + seconds : fallback
}

function musicSnapEvents(analysis, duration) {
  const events = []
  const add = (value, kind, label, rank) => {
    const time = musicEventTime(value)
    if (time === null || time < 0 || time > duration) return
    events.push({ time, kind, label, rank })
  }
  ;(analysis?.sections || []).forEach((value, index) =>
    add(value, 'section', value?.label || `Section ${index + 1}`, 3)
  )
  ;(analysis?.downbeats || []).forEach(value => add(value, 'downbeat', 'Downbeat', 2))
  ;(analysis?.beats || []).forEach(value => add(value, 'beat', 'Beat', 1))
  return events.sort((left, right) => left.time - right.time || right.rank - left.rank)
}

function nearestMusicSnap(time, events, threshold) {
  let best = null
  for (const event of events) {
    const distance = Math.abs(event.time - time)
    if (distance > threshold) continue
    if (
      !best ||
      distance < best.distance - 1e-6 ||
      (Math.abs(distance - best.distance) <= 1e-6 && event.rank > best.event.rank)
    ) {
      best = { event, distance }
    }
  }
  return best
}

function musicEventsInRange(analysis, selection, options = {}) {
  if (!analysis || !selection) return []
  const limit = Number.isFinite(options?.limit) ? Math.max(1, options.limit) : 10
  const start = Number(selection.start) || 0
  const end = Number(selection.end) || start
  const events = []
  const add = (value, kind, label, salience = 0) => {
    const time = musicEventTime(value)
    if (time === null || time < start - 1e-6 || time > end + 1e-6) return
    const rank = { beat: 1, accent: 2, downbeat: 3, section: 4 }[kind] || 0
    events.push({ time, kind, label, salience: Number(salience) || 0, rank })
  }
  ;(analysis.beats || []).forEach(value => add(value, 'beat', 'Beat'))
  ;(analysis.downbeats || []).forEach(value => add(value, 'downbeat', 'Downbeat', 1))
  ;(analysis.accents || []).forEach(value => add(value, 'accent', 'Accent', value?.salience ?? value?.strength))
  ;(analysis.sections || []).forEach((value, index) => add(value, 'section', value?.label || `Section ${index + 1}`, 2))
  const byFrame = new Map()
  events
    .map(event => ({ ...event, frame: Math.max(0, Math.round((event.time - start) * FPS)) }))
    .forEach(event => {
      const previous = byFrame.get(event.frame)
      if (
        !previous ||
        event.rank > previous.rank ||
        (event.rank === previous.rank && event.salience > previous.salience)
      ) {
        byFrame.set(event.frame, event)
      }
    })
  const sorted = [...byFrame.values()].sort((left, right) => left.frame - right.frame)
  if (sorted.length <= limit) return sorted
  const mustKeep = new Map([[sorted[0].frame, sorted[0]]])
  sorted.filter(event => event.kind === 'section').forEach(event => mustKeep.set(event.frame, event))
  const remaining = sorted
    .filter(event => !mustKeep.has(event.frame))
    .sort((left, right) => right.salience - left.salience || right.rank - left.rank || left.frame - right.frame)
  remaining.slice(0, Math.max(0, limit - mustKeep.size)).forEach(event => mustKeep.set(event.frame, event))
  return [...mustKeep.values()].sort((left, right) => left.frame - right.frame)
}

// w24-rest (maintainer review): slots follow the shot the page will make - its last frame (the selected model's length) and
// its keyframe limit - never the song range (14 s of beats wrote 8 slots past a 5 s H3 shot's end).
function musicKeyframeSlots(rows, events, limits = {}) {
  const lastFrame = Number.isFinite(limits.maxFrame) && limits.maxFrame > 0 ? Math.min(MAX_FRAME, limits.maxFrame) : MAX_FRAME
  const most = Number.isInteger(limits.max) && limits.max > 0 ? Math.min(MAX_KEYFRAMES, limits.max) : MAX_KEYFRAMES
  const sourceRows = Array.isArray(rows) ? rows : []
  const manual = sourceRows
    .filter(row => row && typeof row.source === 'string' && row.source.trim())
    .map(row => ({ ...row, frame: Math.min(MAX_FRAME, Math.max(0, Math.round(Number(row.frame) || 0))) }))
  const emptyByFrame = new Map(
    sourceRows.filter(row => row && !row.source?.trim()).map(row => [Math.round(Number(row.frame) || 0), row])
  )
  const used = new Set(manual.map(row => Number(row.frame)))
  const next = [...manual]
  for (const event of Array.isArray(events) ? events : []) {
    const frame = Math.max(0, Math.round(Number(event.frame) || 0))
    if (frame > lastFrame || used.has(frame) || next.length >= most) continue
    used.add(frame)
    next.push(emptyByFrame.get(frame) || newKeyframe(frame))
  }
  return (next.length ? next : [newKeyframe(0)]).sort(byFrame).slice(0, Math.max(most, manual.length))
}

function musicEvidenceDuration(analysis) {
  const ownField = (owner, key) => {
    if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return { present: false }
    const descriptor = Object.getOwnPropertyDescriptor(owner, key)
    return descriptor
      ? { present: true, data: Object.prototype.hasOwnProperty.call(descriptor, 'value'), value: descriptor.value }
      : { present: false }
  }
  const strictDuration = value =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  const decodedField = ownField(analysis, 'decoded_audio')
  if (decodedField.present) {
    const decodedDuration = ownField(decodedField.value, 'duration_seconds')
    return decodedDuration.present && decodedDuration.data ? strictDuration(decodedDuration.value) : 0
  }
  const legacyDuration = ownField(analysis, 'duration')
  return legacyDuration.present && legacyDuration.data ? strictDuration(legacyDuration.value) : 0
}

function musicTransportErrorMessage(errorCode) {
  if (errorCode === 'media_mismatch') return 'Music audio does not match analyzed evidence. Re-analyze this track.'
  if (errorCode === 'media_invalid') return 'Music audio metadata is unavailable. Re-analyze this track.'
  if (errorCode === 'media_play_rejected') return 'The playback proxy could not be played.'
  if (errorCode === 'media_error') return 'Music playback is unavailable.'
  return 'Music playback is unavailable.'
}

function musicTransportMediaOut(selectionOut, mediaDuration) {
  if (!Number.isFinite(selectionOut) || selectionOut < 0) return null
  if (!Number.isFinite(mediaDuration) || mediaDuration <= 0) return null
  return Math.min(selectionOut, mediaDuration)
}

function musicTransportPlayPlan(logicalTransportTime, physicalTime, selectionStart, selectionEnd, evidenceDuration, mediaDuration, options) {
  if (!options || typeof options.mediaOut !== 'function') return null
  if (!Number.isFinite(logicalTransportTime) || !Number.isFinite(selectionStart) || !Number.isFinite(selectionEnd)) return null
  if (!Number.isFinite(evidenceDuration) || evidenceDuration <= 0) return null
  if (!Number.isFinite(mediaDuration) || mediaDuration <= 0) return null
  if (selectionStart < 0 || selectionEnd <= selectionStart || selectionEnd > evidenceDuration) return null
  const mediaOut = options.mediaOut(selectionEnd, mediaDuration)
  if (!Number.isFinite(mediaOut)) return null
  const clampedLogical = Math.min(evidenceDuration, Math.max(0, logicalTransportTime))
  const clampedPhysical = Number.isFinite(physicalTime) ? Math.min(mediaDuration, Math.max(0, physicalTime)) : null
  const shouldSeek =
    clampedLogical < selectionStart ||
    clampedLogical >= selectionEnd - 1e-6 ||
    (clampedPhysical !== null && mediaOut < selectionEnd && clampedPhysical >= mediaOut - 1e-6)
  const target = shouldSeek ? selectionStart : clampedLogical
  const seek = typeof options.seekLogical === 'function'
    ? options.seekLogical(target, evidenceDuration, mediaDuration)
    : null
  if (!seek) return null
  return { ...seek, shouldSeek }
}

function musicSeekLogical(position, evidenceDuration, mediaDuration) {
  if (!Number.isFinite(position)) return null
  if (!Number.isFinite(evidenceDuration) || evidenceDuration <= 0) return null
  if (!Number.isFinite(mediaDuration) || mediaDuration <= 0) return null
  const logicalTransportTime = Math.min(evidenceDuration, Math.max(0, position))
  return {
    logicalTransportTime,
    physicalTime: Math.min(logicalTransportTime, mediaDuration)
  }
}

function musicObservePhysical(physicalTime, selectionOut, mediaDuration, evidenceDuration, selectionPlayback, options) {
  if (!Number.isFinite(physicalTime) || physicalTime < 0) return null
  if (!Number.isFinite(evidenceDuration) || evidenceDuration <= 0) return null
  if (!options || typeof options.mediaOut !== 'function') return null
  const mediaOut = options.mediaOut(selectionOut, mediaDuration)
  if (mediaOut === null) return null
  const clampedPhysicalTime = Math.min(evidenceDuration, physicalTime)
  if (selectionPlayback && physicalTime >= mediaOut) {
    return Math.min(evidenceDuration, selectionOut)
  }
  return clampedPhysicalTime
}

function musicTransportSourceWiring(audio, source, sourceToken, options) {
  if (!audio || !options || typeof options.updateTransport !== 'function') return undefined
  const isCurrent = () => Boolean(
    (!options.currentAudio || options.currentAudio() === audio) &&
      (!options.transportRef || options.transportRef.current?.sourceToken === sourceToken)
  )
  const isPlayAccepted = () => {
    if (typeof options.isPlayAccepted === 'function') return options.isPlayAccepted(audio, sourceToken)
    if (!options.playAcceptanceRef) return true
    const accepted = options.playAcceptanceRef.current
    return Boolean(accepted && accepted.audio === audio && accepted.sourceToken === sourceToken)
  }
  options.invalidatePlay?.()
  audio.pause()
  audio.src = source || ''
  if (!source) return () => { options.invalidatePlay?.(); audio.pause() }
  const commit = (type, fields = {}) => {
    if (isCurrent()) options.updateTransport({ type, sourceToken, ...fields })
  }
  const onLoadedMetadata = () =>
    commit('loadedmetadata', {
      mediaDuration: audio.duration,
      evidenceDuration: options.evidenceDuration
    })
  const onCanPlay = () =>
    commit('canplay', {
      mediaDuration: audio.duration,
      evidenceDuration: options.evidenceDuration
    })
  const onPlay = () => {
    if (isCurrent() && isPlayAccepted()) commit('play')
  }
  const onPause = () => {
    if (isCurrent()) options.invalidatePlay?.()
    commit('pause')
  }
  const onEnded = () => {
    if (isCurrent()) options.onPlaybackStep?.(audio.currentTime, sourceToken)
  }
  const onTimeUpdate = () => {
    if (isCurrent()) options.onPlaybackStep?.(audio.currentTime, sourceToken)
  }
  const onError = () => commit('error')
  audio.addEventListener('loadedmetadata', onLoadedMetadata)
  audio.addEventListener('canplay', onCanPlay)
  audio.addEventListener('play', onPlay)
  audio.addEventListener('pause', onPause)
  audio.addEventListener('ended', onEnded)
  audio.addEventListener('timeupdate', onTimeUpdate)
  audio.addEventListener('error', onError)
  audio.load()
  return () => {
    options.invalidatePlay?.()
    audio.pause()
    audio.removeEventListener('loadedmetadata', onLoadedMetadata)
    audio.removeEventListener('canplay', onCanPlay)
    audio.removeEventListener('play', onPlay)
    audio.removeEventListener('pause', onPause)
    audio.removeEventListener('ended', onEnded)
    audio.removeEventListener('timeupdate', onTimeUpdate)
    audio.removeEventListener('error', onError)
  }
}

function musicTransportPlayAttempt(audio, transportRef, intentRef, sourceToken, updateTransport, setError, playAcceptanceRef) {
  const nextIntent = (Number.isInteger(intentRef?.current) ? intentRef.current : 0) + 1
  intentRef.current = nextIntent
  let cancelled = false
  const isAccepted = () => {
    if (!playAcceptanceRef) return true
    const accepted = playAcceptanceRef.current
    return Boolean(accepted && accepted.audio === audio && accepted.sourceToken === sourceToken && accepted.intent === nextIntent)
  }
  const ownsAttempt = () => Boolean(
    !cancelled &&
      transportRef?.current &&
      transportRef.current.sourceToken === sourceToken &&
      intentRef.current === nextIntent &&
      isAccepted()
  )
  const clearAcceptance = () => {
    const accepted = playAcceptanceRef?.current
    if (accepted && accepted.audio === audio && accepted.sourceToken === sourceToken && accepted.intent === nextIntent) {
      playAcceptanceRef.current = null
    }
  }
  const cancel = () => {
    cancelled = true
    if (intentRef.current === nextIntent) intentRef.current += 1
    clearAcceptance()
  }
  if (playAcceptanceRef) playAcceptanceRef.current = { audio, sourceToken, intent: nextIntent }
  let pending
  try {
    pending = audio.play()
  } catch (error) {
    pending = Promise.reject(error)
  }
  const promise = Promise.resolve(pending).then(
    () => {
      const owned = ownsAttempt()
      if (owned) {
        updateTransport({ type: 'play', sourceToken })
        setError('')
      }
      clearAcceptance()
      return { status: owned ? 'playing' : 'stale', intent: nextIntent }
    },
    () => {
      const owned = ownsAttempt()
      if (owned) {
        updateTransport({ type: 'play_rejected', sourceToken })
        audio.pause?.()
        setError('The playback proxy could not be played.')
      }
      clearAcceptance()
      return { status: owned ? 'rejected' : 'stale', intent: nextIntent }
    }
  )
  return { intent: nextIntent, cancel, promise }
}

function musicTransportPlaybackStep(state, physicalTime, selectionStart, selectionEnd, evidenceDuration, mediaDuration, loop, options) {
  if (!state || state.status !== 'playing' || !options) return null
  if (typeof options.mediaOut !== 'function' || typeof options.observePhysical !== 'function') return null
  if (!Number.isFinite(physicalTime) || !Number.isFinite(selectionStart) || !Number.isFinite(selectionEnd)) return null
  const mediaOut = options.mediaOut(selectionEnd, mediaDuration)
  if (!Number.isFinite(mediaOut)) return null
  const observed = options.observePhysical(
    physicalTime,
    selectionEnd,
    mediaDuration,
    evidenceDuration,
    true,
    { mediaOut: options.mediaOut }
  )
  if (!Number.isFinite(observed)) return null
  if (physicalTime >= mediaOut) {
    if (loop) {
      return {
        ...state,
        logicalTransportTime: selectionStart,
        physicalSeekTime: selectionStart,
        shouldPause: false,
        shouldContinue: true,
        shouldResume: true
      }
    }
    return {
      ...state,
      status: 'ready_paused',
      logicalTransportTime: selectionEnd,
      playing: false,
      physicalSeekTime: mediaOut,
      shouldPause: true,
      shouldContinue: false
    }
  }
  return {
    ...state,
    logicalTransportTime: observed,
    physicalSeekTime: null,
    shouldPause: false,
    shouldContinue: true
  }
}

function musicTransportContinuePlayback(audio, result, options) {
  if (!audio || !result || !result.shouldContinue || !result.shouldResume) return false
  if (Number.isFinite(result.physicalSeekTime)) audio.currentTime = result.physicalSeekTime
  if (options && typeof options.playAttempt === 'function') {
    options.playAttempt()
    return true
  }
  const pending = audio.play()
  if (pending && typeof pending.catch === 'function') pending.catch(() => undefined)
  return true
}

function musicTransportRafStep(state, physicalTime, selectionStart, selectionEnd, evidenceDuration, mediaDuration, loop, options) {
  if (!options || typeof options.playbackStep !== 'function') return null
  const next = options.playbackStep(
    state,
    physicalTime,
    selectionStart,
    selectionEnd,
    evidenceDuration,
    mediaDuration,
    loop,
    { mediaOut: options.mediaOut, observePhysical: options.observePhysical }
  )
  return next ? { ...next, displayOnly: true } : null
}

function musicTransportScrubTransition(state, event, evidenceDuration, mediaDuration, options) {
  const current = state && typeof state === 'object' ? state : {}
  const action = event && typeof event === 'object' ? event : {}
  if (!options || typeof options.seekLogical !== 'function') return current
  if (current.status === 'error') return current
  if (!Number.isFinite(evidenceDuration) || evidenceDuration <= 0) return current
  const logical = Number(action.position)
  if (action.type === 'begin') {
    return {
      ...current,
      status: current.ready ? 'ready_paused' : current.status,
      playing: false,
      scrubActive: true,
      pendingScrubTime: null,
      physicalSeekTime: null,
      seekScheduled: false
    }
  }
  if (!current.scrubActive) return current
  if (action.type === 'move') {
    if (!Number.isFinite(logical)) return current
    return {
      ...current,
      status: current.ready ? 'ready_paused' : current.status,
      playing: false,
      logicalTransportTime: Math.min(evidenceDuration, Math.max(0, logical)),
      pendingScrubTime: Math.min(evidenceDuration, Math.max(0, logical)),
      physicalSeekTime: null,
      seekScheduled: true
    }
  }
  if (action.type === 'frame' || action.type === 'end') {
    const target = action.type === 'end' ? logical : current.pendingScrubTime
    if (!Number.isFinite(target)) return { ...current, physicalSeekTime: null, seekScheduled: false }
    const result = options.seekLogical(target, evidenceDuration, mediaDuration)
    if (!result) return { ...current, scrubActive: action.type !== 'end', physicalSeekTime: null, seekScheduled: false }
    return {
      ...current,
      status: current.ready ? 'ready_paused' : current.status,
      playing: false,
      logicalTransportTime: result.logicalTransportTime,
      pendingScrubTime: action.type === 'end' ? null : null,
      physicalSeekTime: result.physicalTime,
      seekScheduled: false,
      scrubActive: action.type !== 'end'
    }
  }
  return current
}

function musicTransportSelectionEdit(state, selection, duration, maximum, options) {
  const current = state && typeof state === 'object' ? state : {}
  if (!options || typeof options.normalizeSelection !== 'function' || typeof options.seekLogical !== 'function') return null
  const normalized = options.normalizeSelection(selection, duration, maximum)
  if (!normalized) return null
  const logical = Number(current.logicalTransportTime)
  const outOfRange =
    !Number.isFinite(logical) ||
    logical < normalized.start ||
    (current.playing ? logical >= normalized.end : logical > normalized.end)
  if (!outOfRange) return { selection: normalized, transport: { ...current }, physicalSeekTime: null, shouldPause: false }
  const boundary = !Number.isFinite(logical) || logical < normalized.start ? normalized.start : normalized.end
  const seek = options.seekLogical(boundary, duration, current.mediaDuration)
  const nextTransport = {
    ...current,
    status: current.ready ? 'ready_paused' : current.status,
    logicalTransportTime: seek ? seek.logicalTransportTime : boundary,
    playing: false
  }
  return {
    selection: normalized,
    transport: nextTransport,
    physicalSeekTime: seek ? seek.physicalTime : null,
    shouldPause: true
  }
}

function musicTransportKeyboardStep(time, key, shiftKey, duration) {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return null
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  const delta = shiftKey ? 0.1 : 0.01
  const direction = key === 'ArrowRight' ? 1 : -1
  return Math.min(duration, Math.max(0, time + direction * delta))
}

function musicTransportKeyboardAction(key, target) {
  if (key !== ' ' && key !== 'Spacebar') return null
  let current = target && typeof target === 'object' ? target : null
  while (current) {
    const tagName = typeof current.tagName === 'string' ? current.tagName.toUpperCase() : ''
    const role = typeof current.getAttribute === 'function'
      ? current.getAttribute('role')
      : typeof current.role === 'string'
        ? current.role
        : ''
    const contentEditable = current.isContentEditable === true || String(current.contentEditable || '').toLowerCase() === 'true'
    const interactiveTag = ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'OPTION'].includes(tagName)
    const interactiveRole = [
      'button',
      'checkbox',
      'combobox',
      'listbox',
      'radio',
      'slider',
      'spinbutton',
      'switch',
      'textbox'
    ].includes(String(role).toLowerCase())
    if (contentEditable || interactiveTag || interactiveRole) return null
    current = current.parentElement || null
  }
  return 'toggle'
}

function musicTransportOverviewStep(viewCenter, key, shiftKey, viewSpan, duration) {
  if (![viewCenter, viewSpan, duration].every(Number.isFinite) || duration <= 0 || viewSpan <= 0) return null
  if (key === 'Home') return 0
  if (key === 'End') return duration
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  const delta = shiftKey ? viewSpan : Math.max(0.01, viewSpan / 2)
  const direction = key === 'ArrowRight' ? 1 : -1
  return Math.min(duration, Math.max(0, viewCenter + direction * delta))
}

function musicTransportRevealPlayhead(viewStart, viewEnd, playhead, duration) {
  if (![viewStart, viewEnd, playhead, duration].every(Number.isFinite) || duration <= 0 || viewEnd <= viewStart) return null
  const span = Math.min(duration, viewEnd - viewStart)
  const nextStart = Math.min(Math.max(0, duration - span), Math.max(0, Math.min(duration - span, playhead - span / 2)))
  return { viewStart: nextStart, viewEnd: nextStart + span, viewCenter: nextStart + span / 2 }
}

function musicTransportViewportFollow(viewStart, viewEnd, playhead, duration, playing, followSuspended, options) {
  if (![viewStart, viewEnd, playhead, duration].every(Number.isFinite) || duration <= 0 || viewEnd <= viewStart) return null
  const current = { viewStart, viewEnd, viewCenter: (viewStart + viewEnd) / 2, followSuspended: Boolean(followSuspended), revealAvailable: Boolean(followSuspended) }
  if (!playing || followSuspended || (playhead >= viewStart && playhead <= viewEnd)) return current
  if (!options || typeof options.reveal !== 'function') return current
  const next = options.reveal(viewStart, viewEnd, playhead, duration)
  if (!next) return current
  const span = viewEnd - viewStart
  const nextStart = playhead < viewStart ? playhead : playhead - span
  const boundedStart = Math.min(Math.max(0, duration - span), Math.max(0, nextStart))
  return { viewStart: boundedStart, viewEnd: boundedStart + span, viewCenter: boundedStart + span / 2, followSuspended: false, revealAvailable: false }
}

function musicTransportVisibilityTransition(state, event, selectionOut, evidenceDuration, mediaDuration, options) {
  const current = state && typeof state === 'object' ? state : {}
  const action = event && typeof event === 'object' ? event : {}
  if (!options || typeof options.observePhysical !== 'function' || typeof options.mediaOut !== 'function') return current
  if (action.type === 'hidden') {
    if (!current.playing) return { ...current, cancelAnimation: true, shouldResume: false }
    const observed = options.observePhysical(
      action.physicalTime,
      selectionOut,
      mediaDuration,
      evidenceDuration,
      true,
      { mediaOut: options.mediaOut }
    )
    return {
      ...current,
      status: 'ready_paused',
      playing: false,
      logicalTransportTime: Number.isFinite(observed) ? observed : current.logicalTransportTime,
      visibilityPaused: true,
      cancelAnimation: true,
      shouldResume: false
    }
  }
  if (action.type === 'visible') {
    return {
      ...current,
      visibilityPaused: false,
      cancelAnimation: false,
      republishLogicalTransportTime: current.logicalTransportTime,
      shouldResume: false
    }
  }
  return current
}

function musicTransportOwnsSource(state, sourceToken) {
  return Boolean(
    state &&
      Number.isInteger(state.sourceToken) &&
      Number.isInteger(sourceToken) &&
      state.sourceToken === sourceToken
  )
}

export { formatMusicTime, musicEventTime, musicEventsInRange, musicEvidenceDuration, musicKeyframeSlots, musicObservePhysical, musicSeekLogical, musicSnapEvents, musicTimeRulerTicks, musicTransportContinuePlayback, musicTransportErrorMessage, musicTransportKeyboardAction, musicTransportKeyboardStep, musicTransportMediaOut, musicTransportOverviewStep, musicTransportOwnsSource, musicTransportPlayAttempt, musicTransportPlayPlan, musicTransportPlaybackStep, musicTransportRafStep, musicTransportRevealPlayhead, musicTransportScrubTransition, musicTransportSelectionEdit, musicTransportSourceWiring, musicTransportViewportFollow, musicTransportVisibilityTransition, nearestMusicSnap, parseMusicTime };
