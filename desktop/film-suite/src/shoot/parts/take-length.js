// The take's own length on the model's frame grid (VID-214). "Use as blockout" (and Use these settings of a take that
// was rendered so) keeps the backend's answer of POST /generation/take-length in the target's draft as
// values.take_length = { args, frames, fps, seconds, note }: args is the exact length a submit sends (for H3 Frames /
// References {duration_seconds: 6, frames: 141}), the rest is what the page shows. The page holds no model numbers: it
// only repeats that answer. It holds while the length control still shows the whole second it came with; a change of
// the control drops it (the control is a whole second, so the take is then that second's own take).

/** The kept take length when it still goes with the length control's value, else null. */
function takeLengthOf(kept, durationText) {
  if (!kept || typeof kept !== 'object' || !kept.args || typeof kept.args !== 'object') return null
  const frames = Number(kept.frames), fps = Number(kept.fps), seconds = Number(kept.seconds)
  if (!(Number.isInteger(frames) && frames > 0 && fps > 0 && seconds > 0)) return null
  if (String(kept.args.duration_seconds ?? '') !== String(durationText ?? '').trim()) return null
  return { args: { ...kept.args }, frames, fps, seconds, note: typeof kept.note === 'string' ? kept.note : '' }
}

/** What a hand-off keeps from the backend's answer (the plan of blockout-plan.js). */
function keptTakeLength(plan) {
  if (!plan || !plan.args || !(Number(plan.frames) > 0)) return null
  return { args: { ...plan.args }, frames: Number(plan.frames), fps: Number(plan.fps), seconds: Number(plan.seconds), note: plan.note || '' }
}

/** A take's recorded args back into the draft (Use these settings): only when the take was sent with its frames. */
function keptFromArgs(args, fps) {
  const frames = Number(args && args.frames)
  if (!Number.isInteger(frames) || frames <= 0 || !(Number(fps) > 0) || args.duration_seconds === undefined) return null
  return { args: { duration_seconds: args.duration_seconds, frames }, frames, fps: Number(fps), seconds: frames / Number(fps), note: '' }
}

/** The length args a submit adds to the controls' own args (the controls already send duration_seconds). */
function takeLengthArgs(length) {
  if (!length) return {}
  const { duration_seconds: _second, ...extra } = length.args
  return extra
}

/** 5.875 -> '5.88', 6 -> '6', 5.2 -> '5.2' (as the backend writes it). */
const secondsText = value => (Math.round(Number(value) * 100) / 100).toFixed(2).replace(/\.?0+$/, '')

/** The length a take's args stand for in seconds: its frames over its fps when it was sent with frames. */
function argsSeconds(args, fps) {
  const frames = Number(args && args.frames)
  if (Number.isInteger(frames) && frames > 0 && Number(fps) > 0) return frames / Number(fps)
  const secs = Number(args && (args.duration_seconds ?? args.duration))
  return Number.isFinite(secs) ? secs : null
}

export { argsSeconds, keptFromArgs, keptTakeLength, secondsText, takeLengthArgs, takeLengthOf }
