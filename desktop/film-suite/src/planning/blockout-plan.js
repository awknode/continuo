// "Use as blockout" (VID-214): the pure part of the hand-off from a Previz shot to Video. The take's length, frames,
// frame rate and canvas come from the backend's read of the chosen target (POST /generation/take-length, the same
// answer Hermes gets from continuo_take_length): the page holds no model's numbers, so a new video model needs a
// target description and no change here. The clip the Previz renders has exactly the take's canvas and frame count,
// so the model reads the camera move frame for frame and never cuts or stretches it.

/** The take a shot's blockout stands for on `target`: the shortest length the model renders that is not shorter than
 *  the shot, on the model's own frame grid, the model's aspect option nearest the shot camera's aspect, and the clip
 *  canvas. `ask(url, body)` is the backend read. `note` says in words when the take differs from the shot (longer, or
 *  shorter because the shot is longer than the model's longest take). A refusal is `{ refused: {reason_code,
 *  message} }` in words. */
async function blockoutPlan({ target, seconds, aspect, ask }) {
  const out = await Promise.resolve(ask('/generation/take-length', { target_id: target && target.id, seconds: Number(seconds) || 0, aspect: aspect || null }))
    .catch(e => ({ error: { message: String((e && e.message) || e) } }))
  if (!out || out.error) return { refused: { reason_code: 'take_length_unavailable', message: `The length of the take cannot be worked out: ${(out && out.error && out.error.message) || 'no answer'}.` } }
  if (out.known === false || out.reason_code) return { refused: { reason_code: out.reason_code || 'take_rules_unknown', message: out.message || 'The length of the take cannot be worked out.' } }
  if (!(out.width > 0 && out.height > 0 && out.frames > 0 && out.fps > 0)) {
    return { refused: { reason_code: 'take_canvas_unknown', message: out.canvas_note || 'The canvas of this model is not known before the render, so the camera clip cannot be made to fit it.' } }
  }
  // args: the exact length a submit sends (the whole second and, on a model that renders any length on its frame grid, the frames)
  return { duration_seconds: out.duration_seconds, aspect_ratio: out.aspect_ratio, megapixels: out.megapixels, fps: out.fps, frames: out.frames,
    width: out.width, height: out.height, seconds: out.seconds, holds_shot: out.holds_shot !== false, limit: out.limit || '', note: out.note || '',
    args: out.args && typeof out.args === 'object' ? { ...out.args } : { duration_seconds: out.duration_seconds } }
}

// The camera line of a plain prompt: one "Camera:" line naming the clip (the line Use as camera writes too).
const BLOCKOUT_CAMERA = 'follows the camera path and timing of <Video 1>, the camera-movement reference'

/** Index after the last non-empty line of a `heading:` section (a line of one word ending in ':' starts the next). */
function sectionEnd(lines, heading) {
  const start = lines.findIndex(line => line.trim().toLowerCase() === heading + ':')
  if (start < 0) return -1
  let end = start + 1
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t.endsWith(':') && !t.includes(' ')) break
    if (t) end = i + 1
  }
  return end
}

/** The prompt with the clip's lines. A six-field prompt gets the <Video 1> role in subject_definitions and its
 *  weak_reference line in retention_analysis (not added again when the section names <Video 1> already); any other
 *  prompt gets one "Camera:" line through `withCameraPart`, which replaces an earlier camera line whole. */
function withBlockoutLines(prompt, fragment, withCameraPart) {
  const text = String(prompt || '')
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(nl)
  if (sectionEnd(lines, 'subject_definitions') < 0) return withCameraPart(text, BLOCKOUT_CAMERA)
  for (const [heading, line] of [['subject_definitions', fragment.definition], ['retention_analysis', fragment.retention]]) {
    const end = sectionEnd(lines, heading)
    if (end < 0) { if (line) lines.push('', heading + ':', line); continue }
    const start = lines.findIndex(l => l.trim().toLowerCase() === heading + ':')
    if (line && !lines.slice(start, end).some(l => l.includes('<Video 1>'))) lines.splice(end, 0, line)
  }
  return lines.join(nl)
}

export { BLOCKOUT_CAMERA, blockoutPlan, withBlockoutLines }
