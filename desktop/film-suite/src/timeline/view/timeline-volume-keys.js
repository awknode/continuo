// Volume automation on sound clips in the Timeline (lane fs-duck): pure geometry, hit testing and the
// ops of the direct manipulations on the volume line. No React, no DOM.
//
// A sound clip with volume_keys draws a volume line across its body: the clip gain + the key level
// (linear in dB between keys, held outside, exactly as the export renders it) on the same fader scale
// as the gain line, a dot per key (filled = a hand key, ring = an auto key from Duck under dialogue),
// and the ducked spans shaded. Gestures, each one agent verb on release (P12):
//   Alt+click on the line / body          add a key there (set_volume_key, the line's value)
//   drag a key                            move it (time and level: set_volume_key with from_frame)
//   double-click a key / Alt+click a key  remove it (remove_volume_key)
// A drag of a key previews through the ops twin; the readout says frame and dB.
import { gainPos, gainText, bodyBox, clampGain } from "./timeline-sound.js";

const KEY_R = 4        // px, a key dot's radius
const KEY_HIT = 7      // px around a key
const LINE_HIT = 5     // px around the volume line

/** The clip's keys with their record frame: [{ source, at, db, auto }] (record frame may be fractional). */
function keysOf(clip, fps) {
  const keys = Array.isArray(clip.volumeKeys) ? clip.volumeKeys : []
  const srcFps = clip.sourceRate.num / clip.sourceRate.den
  return keys.map(k => ({ source: k.source_frame, at: clip.start + (k.source_frame - clip.sourceIn) / srcFps * fps, db: Number(k.gain_db) || 0, auto: k.auto === true }))
}

/** dB of the key line at record frame f (linear in dB between keys, held outside); 0 without keys. */
function keyDbAt(keys, f) {
  if (!keys.length) return 0
  if (f <= keys[0].at) return keys[0].db
  for (let i = 0; i + 1 < keys.length; i += 1) {
    const a = keys[i], b = keys[i + 1]
    if (a.at <= f && f <= b.at) return b.at > a.at ? a.db + (b.db - a.db) * (f - a.at) / (b.at - a.at) : b.db
  }
  return keys[keys.length - 1].db
}

/** y of a level (clip gain + key dB) in the row, on the gain line's fader scale. */
function levelY(db, rowY, rowH) {
  const b = bodyBox(rowY, rowH)
  return Math.round(b.top + (1 - gainPos(clampGain(db))) * b.h)
}

/** dB (key level, relative to the clip gain) of a y in the row: the inverse of levelY, 0.1 dB steps. */
function dbOfY(clip, y, rowY, rowH) {
  const b = bodyBox(rowY, rowH)
  const pos = Math.max(0, Math.min(1, 1 - (y - b.top) / b.h))
  let total
  if (pos >= 0.75) total = (pos - 0.75) / 0.25 * 24
  else total = -60 + 60 * Math.sqrt(pos / 0.75)
  return clampGain(clampGain(total) - clip.gainDb)
}

/** Source frame of a record x (lane px) inside the clip, rounded; clamped to the sound. */
function sourceFrameAtX(clip, x, view, fps) {
  const f = view.start + x / view.ppf
  const srcFps = clip.sourceRate.num / clip.sourceRate.den
  const s = Math.round(clip.sourceIn + (f - clip.start) / fps * srcFps)
  return Math.max(0, Math.min(clip.frames === null ? s : clip.frames, s))
}

/**
 * Volume-line grabs on a sound clip with keys (or Alt on any sound clip):
 *   { kind: 'vkey', key }   a key dot
 *   { kind: 'vline' }       the volume line (Alt adds a key here)
 * null otherwise.
 */
function volumeHit(row, clip, view, x, y, fps, { alt = false } = {}) {
  if (!row || !clip || !clip.sound) return null
  const keys = keysOf(clip, fps)
  if (!keys.length && !alt) return null
  const x0 = (clip.start - view.start) * view.ppf, w = clip.duration * view.ppf
  if (x < x0 || x > x0 + w) return null
  for (const k of keys) {
    const kx = (k.at - view.start) * view.ppf, ky = levelY(clip.gainDb + k.db, row.y, row.h)
    if (Math.abs(x - kx) <= KEY_HIT && Math.abs(y - ky) <= KEY_HIT) return { kind: 'vkey', key: k }
  }
  const f = view.start + x / view.ppf
  const ly = levelY(clip.gainDb + keyDbAt(keys, f), row.y, row.h)
  if (alt) return { kind: 'vline' }
  if (Math.abs(y - ly) <= LINE_HIT) return { kind: 'vline' }
  return null
}

const dbText = db => gainText(db)

// ---- ops (agent verbs) ------------------------------------------------------------------

function addKeyOps(clip, sourceFrame, db) {
  return { ops: [{ op: 'set_volume_key', clip: clip.id, source_frame: sourceFrame, gain_db: clampGain(db) }], label: `Volume key ${clip.label} ${dbText(db)}` }
}
function moveKeyOps(clip, from, sourceFrame, db) {
  return { ops: [{ op: 'set_volume_key', clip: clip.id, source_frame: sourceFrame, gain_db: clampGain(db), ...(from !== sourceFrame ? { from_frame: from } : {}) }], label: `Volume key ${clip.label} ${dbText(db)}` }
}
const removeKeyOps = (clip, sourceFrame) => ({ ops: [{ op: 'remove_volume_key', clip: clip.id, source_frame: sourceFrame }], label: `Remove volume key of ${clip.label}` })

/** Duck under dialogue on a music track (every music track ducks: the verb is by role). */
function duckOps(params) {
  const p = {}
  for (const k of ['depth_db', 'attack_ms', 'release_ms', 'lookahead_ms', 'hold_ms']) if (params && params[k] !== undefined) p[k] = params[k]
  return { ops: [{ op: 'auto_duck', target_role: 'music', key_role: 'dialogue', ...p }], label: `Duck music under dialogue −${p.depth_db === undefined ? 12 : p.depth_db} dB` }
}
const unduckOps = track => ({ ops: [{ op: 'clear_volume_keys', track: track.id, auto_only: true }], label: `Ducking off on ${track.id}` })

/** The ducked spans of a clip (record frames, where the key line is below 0 dB): [[from, to], ...]. */
function duckedSpans(clip, fps) {
  const keys = keysOf(clip, fps)
  const out = []
  let open = null
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i]
    if (k.db < 0 && open === null) open = i > 0 ? keys[i - 1].at : clip.start
    if (k.db >= 0 && open !== null) { out.push([open, k.at]); open = null }
  }
  if (open !== null) out.push([open, clip.end])
  return out.map(([a, b]) => [Math.max(clip.start, a), Math.min(clip.end, b)]).filter(([a, b]) => b > a)
}

export { KEY_R, addKeyOps, dbOfY, dbText, duckOps, duckedSpans, keyDbAt, keysOf, levelY, moveKeyOps, removeKeyOps, sourceFrameAtX, unduckOps, volumeHit }
