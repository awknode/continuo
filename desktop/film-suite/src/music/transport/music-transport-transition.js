// Migrated declarations: original text and comments preserved.
import { DURATION_MAX, DURATION_MIN } from "../../shared/util/constants.js";


function musicTransportTransition(state, event, options) {
  const current = state && typeof state === 'object' ? state : {}
  const action = event && typeof event === 'object' ? event : {}
  const currentToken = Number.isInteger(current.sourceToken) ? current.sourceToken : 0
  if (action.type === 'source') {
    return {
      ...current,
      status: 'loading_metadata',
      sourceToken: currentToken + 1,
      mediaDuration: null,
      logicalTransportTime: 0,
      ready: false,
      playing: false,
      errorCode: null
    }
  }
  if (action.type === 'unmount') {
    return {
      ...current,
      status: 'no_source',
      sourceToken: currentToken + 1,
      mediaDuration: null,
      logicalTransportTime: 0,
      ready: false,
      playing: false,
      errorCode: null
    }
  }
  if (!options || typeof options.ownsSource !== 'function') return current
  if (!options.ownsSource(current, action.sourceToken)) return current
  if (action.type === 'loadedmetadata') {
    const validMedia = Number.isFinite(action.mediaDuration) && action.mediaDuration > 0
    const validEvidence = Number.isFinite(action.evidenceDuration) && action.evidenceDuration > 0
    if (!validEvidence) {
      return { ...current, status: 'error', ready: false, playing: false, errorCode: 'media_invalid' }
    }
    if (!validMedia) {
      if (action.mediaDuration !== 0) {
        return { ...current, status: 'error', ready: false, playing: false, errorCode: 'media_invalid' }
      }
      // Some local streamed media publishes loadedmetadata before Chromium has
      // resolved a non-zero duration. Keep the source in a finite loading state;
      // canplay carries the authoritative duration and performs the final check.
      return {
        ...current,
        status: 'loading_metadata',
        mediaDuration: null,
        ready: false,
        playing: false,
        errorCode: null
      }
    }
    const durationDifference = Math.abs(action.mediaDuration - action.evidenceDuration)
    const durationScale = Math.max(1, Math.abs(action.mediaDuration), Math.abs(action.evidenceDuration))
    const floatingTolerance = Math.min(1e-9, Number.EPSILON * durationScale * 8)
    if (durationDifference > 0.001 + floatingTolerance) {
      return {
        ...current,
        status: 'error',
        mediaDuration: action.mediaDuration,
        ready: false,
        playing: false,
        errorCode: 'media_mismatch'
      }
    }
    return {
      ...current,
      status: 'waiting_canplay',
      mediaDuration: action.mediaDuration,
      ready: false,
      playing: false,
      errorCode: null
    }
  }
  if (action.type === 'canplay' && (current.status === 'waiting_canplay' || current.status === 'loading_metadata')) {
    // Preserve the existing reducer contract for synthetic waiting_canplay
    // events that carry no measurements; real media wiring supplies both.
    if (action.mediaDuration === undefined && action.evidenceDuration === undefined) {
      return current.status === 'waiting_canplay'
        ? { ...current, status: 'ready_paused', ready: true, playing: false, errorCode: null }
        : current
    }
    const mediaDuration = Number.isFinite(action.mediaDuration) && action.mediaDuration > 0
      ? action.mediaDuration
      : current.mediaDuration
    const evidenceDuration = Number.isFinite(action.evidenceDuration) && action.evidenceDuration > 0
      ? action.evidenceDuration
      : null
    if (!Number.isFinite(mediaDuration) || mediaDuration <= 0 || evidenceDuration === null) {
      return { ...current, status: 'error', ready: false, playing: false, errorCode: 'media_invalid' }
    }
    const durationDifference = Math.abs(mediaDuration - evidenceDuration)
    const durationScale = Math.max(1, Math.abs(mediaDuration), Math.abs(evidenceDuration))
    const floatingTolerance = Math.min(1e-9, Number.EPSILON * durationScale * 8)
    if (durationDifference > 0.001 + floatingTolerance) {
      return {
        ...current,
        status: 'error',
        mediaDuration,
        ready: false,
        playing: false,
        errorCode: 'media_mismatch'
      }
    }
    return {
      ...current,
      status: 'ready_paused',
      mediaDuration,
      ready: true,
      playing: false,
      errorCode: null
    }
  }
  if (action.type === 'play_rejected' && (current.status === 'ready_paused' || current.status === 'playing')) {
    return { ...current, status: 'ready_paused', ready: true, playing: false, errorCode: 'media_play_rejected' }
  }
  if (action.type === 'play' && current.status === 'ready_paused') {
    return { ...current, status: 'playing', ready: true, playing: true, errorCode: null }
  }
  if (action.type === 'pause' && current.status === 'playing') {
    return { ...current, status: 'ready_paused', ready: true, playing: false }
  }
  if (action.type === 'ended' && current.status === 'playing') {
    return { ...current, status: 'ready_paused', ready: true, playing: false }
  }
  if (action.type === 'error') {
    return { ...current, status: 'error', ready: false, playing: false, errorCode: 'media_error' }
  }
  return current
}

// minimum: the shortest IN-OUT (5 s = the generation floor by default; the pro surface passes one frame).
function musicNormalizeSelection(selection, duration, maximum = Infinity, minimum = 5) {
  const total = Math.max(0, Number(duration) || 0)
  if (!Number.isFinite(total) || !total) return null
  const minSpan = Math.min(Number(minimum) > 0 ? Number(minimum) : 5, total)
  const requestedMaximum = Number(maximum)
  const maxSpan = Math.min(
    Math.max(minSpan, Number.isFinite(requestedMaximum) && requestedMaximum > 0 ? requestedMaximum : total),
    total
  )
  const requestedStart = Number(selection?.start)
  const requestedEnd = Number(selection?.end)
  let start = Math.min(total, Math.max(0, Number.isFinite(requestedStart) ? requestedStart : 0))
  let end = Math.min(
    total,
    Math.max(start, Number.isFinite(requestedEnd) ? requestedEnd : Math.min(total, maxSpan))
  )
  if (end - start < minSpan) {
    end = Math.min(total, start + minSpan)
    start = Math.max(0, end - minSpan)
  }
  if (end - start > maxSpan) end = start + maxSpan
  return { start, end }
}

function musicTransportSelectionSnapshot(selection, duration, maximum, previous, options) {
  if (!options || typeof options.normalizeSelection !== 'function') return null
  const next = options.normalizeSelection(selection, duration, maximum)
  if (!next) return null
  if (previous && previous.start === next.start && previous.end === next.end) return previous
  return next
}

function musicSelectionMutation(selection, mode, value, duration, maximum, options) {
  if (!options || typeof options.normalizeSelection !== 'function') return null
  const total = Number(duration)
  if (!Number.isFinite(total) || total <= 0) return null
  const current = options.normalizeSelection(selection, total, maximum)
  if (!current) return null
  const minimum = Math.min(Number(options.minimum) > 0 ? Number(options.minimum) : 5, total)
  const amount = Number(value)
  let candidate = current
  if (mode === "handle-in" || mode === "snap-in") {
    const nextStart = Number.isFinite(amount) ? amount : current.start
    candidate = { start: Math.min(current.end - minimum, Math.max(0, nextStart)), end: current.end }
  } else if (mode === "handle-out" || mode === "snap-out") {
    const nextEnd = Number.isFinite(amount) ? amount : current.end
    candidate = { start: current.start, end: Math.max(current.start + minimum, Math.min(total, nextEnd)) }
  } else if (mode === "range-nudge") {
    const delta = Number.isFinite(amount) ? amount : 0
    const width = current.end - current.start
    const nextStart = Math.min(Math.max(0, total - width), Math.max(0, current.start + delta))
    candidate = { start: nextStart, end: nextStart + width }
  } else if (mode === "range-pointer") {
    candidate = {
      start: Number(value?.start),
      end: Number(value?.end)
    }
  } else if (mode === "field-in") {
    candidate = { start: Number(value), end: current.end }
  } else if (mode === "field-out") {
    candidate = { start: current.start, end: Number(value) }
  } else if (mode === "field-length") {
    const length = Math.min(Number(maximum), Math.max(minimum, Number(value)))
    const end = Math.min(total, current.start + length)
    candidate = { start: Math.max(0, end - length), end }
  }
  return options.normalizeSelection(candidate, total, maximum)
}

function musicLengthBounds(duration, maximum = DURATION_MAX) {
  const total = Number(duration)
  if (!Number.isFinite(total) || total <= 0) return { min: 0, max: 0 }
  const capValue = Number(maximum)
  const cap = Number.isFinite(capValue) && capValue > 0 ? capValue : DURATION_MAX
  const min = Math.min(DURATION_MIN, total)
  return { min, max: Math.max(min, Math.min(total, cap)) }
}

// fs-inout: the pro surface's IN-OUT is a stored mark of any length down to one frame (E17: a 1.5 s range).
const MUSIC_PRO_MIN_SPAN = 1 / 24
const musicProNormalizeSelection = (selection, duration, maximum) => musicNormalizeSelection(selection, duration, maximum, MUSIC_PRO_MIN_SPAN)
/** The normaliser options of a surface: pro = one-frame minimum, classic = the 5 s generation floor. */
function musicSelectionOptions(variant) {
  return variant === 'pro' ? { normalizeSelection: musicProNormalizeSelection, minimum: MUSIC_PRO_MIN_SPAN } : { normalizeSelection: musicNormalizeSelection }
}

export { MUSIC_PRO_MIN_SPAN, musicSelectionOptions, musicLengthBounds, musicNormalizeSelection, musicSelectionMutation, musicTransportSelectionSnapshot, musicTransportTransition };
