// Sound tracks A1-A3 in the Timeline (lane fs-a3): pure geometry, hit testing and the ops of the
// direct manipulations on a sound clip. No React, no DOM. Every gesture sends one agent verb
// (set_gain, set_fades, set_track, move with to_track, link_sound, unlink_sound, add_audio_track,
// remove_audio_track, place_audio) through /projects/timeline/apply (P12).
//
// A sound clip tile (row height h): the name strip on top (label + gain readout), the waveform
// below, the gain line across the body, the fade handles at the top corners (8 px squares at the
// fade length), the fades drawn as linear ramps from the clip's bottom corner to the handle.
import { SOUND_ROLES, formatTimecode } from "./timeline-model.js";

const GAIN_MIN = -60, GAIN_MAX = 24
const GAIN_PX = 0.5          // dB per px of a gain-line drag
const GAIN_PX_FINE = 0.1     // with Shift
const FADE_HANDLE = 8        // px, the square at a top corner
const GAIN_HIT = 4           // px either side of the gain line
const STRIP = 17             // name strip height (same as picture tiles)

/** dB -> 0.1 dB steps inside the verb's range (the document's own rule: whole dB as integers). */
function clampGain(db) {
  const t = Math.round(Math.max(GAIN_MIN, Math.min(GAIN_MAX, Number(db) || 0)) * 10)
  return t / 10
}

/** "−2.5 dB", "0 dB", "+1.5 dB" (U+2212 minus, like the other readouts). */
function gainText(db) {
  const v = clampGain(db)
  if (v === 0) return '0 dB'
  const s = Math.abs(v).toFixed(1).replace(/\.0$/, '')
  return `${v > 0 ? '+' : '−'}${s} dB`
}

/** Fader-like position of a gain (0 = bottom, 1 = top): 0 dB at 3/4, +24 at the top, -60 at the bottom. */
function gainPos(db) {
  const v = clampGain(db)
  if (v >= 0) return 0.75 + 0.25 * (v / GAIN_MAX)
  return 0.75 * Math.pow((v - GAIN_MIN) / -GAIN_MIN, 2)
}

/** The body of a sound tile below the name strip: { top, h }. */
function bodyBox(rowY, rowH) { return { top: rowY + STRIP + 2, h: Math.max(8, rowH - STRIP - 5) } }

/** The gain line's y in the row (lane-local px). */
function gainY(clip, rowY, rowH) {
  const b = bodyBox(rowY, rowH)
  return Math.round(b.top + (1 - gainPos(clip.gainDb)) * b.h)
}

/** The fade handles' x (lane-local px) of a clip drawn at x0 with width w and px per frame ppf. */
function fadeX(clip, x0, w, ppf) {
  return { in: x0 + Math.min(w, clip.fadeIn * ppf), out: x0 + w - Math.min(w, clip.fadeOut * ppf) }
}

/**
 * Sound-only grabs on a sound row, checked before edges and body:
 *   { kind: 'fade', edge: 'in' | 'out' }  a top-corner handle (or the handle where the fade ends)
 *   { kind: 'gain' }                      the gain line (+-GAIN_HIT px), away from the edges
 * Answers null when the pointer is on neither (edges / body / empty decide).
 */
function soundHit(row, clip, view, x, y) {
  if (!row || !clip || !clip.sound) return null
  const x0 = (clip.start - view.start) * view.ppf, w = clip.duration * view.ppf
  if (w < 16) return null
  const f = fadeX(clip, x0, w, view.ppf)
  const top = row.y + 1
  if (y >= top && y <= top + FADE_HANDLE + 4) {
    if (Math.abs(x - (f.in + FADE_HANDLE / 2)) <= FADE_HANDLE / 2 + 2) return { kind: 'fade', edge: 'in' }
    if (Math.abs(x - (f.out - FADE_HANDLE / 2)) <= FADE_HANDLE / 2 + 2) return { kind: 'fade', edge: 'out' }
  }
  const edge = Math.min(7, w / 3)
  if (x - x0 > edge && x0 + w - x > edge && Math.abs(y - gainY(clip, row.y, row.h)) <= GAIN_HIT) return { kind: 'gain' }
  return null
}

/** The gain a vertical drag of dy px gives (up = louder); Shift drags fine. */
function dragGain(start, dy, fine) {
  return clampGain(start - dy * (fine ? GAIN_PX_FINE : GAIN_PX))
}

/** The fade lengths a horizontal drag of a handle by dx px gives, clamped like the verb (sum <= duration). */
function dragFade(clip, edge, dx, ppf) {
  const frames = Math.round(dx / ppf)
  if (edge === 'in') {
    const v = Math.max(0, Math.min(clip.duration - clip.fadeOut, clip.fadeIn + frames))
    return { fade_in_frames: v }
  }
  const v = Math.max(0, Math.min(clip.duration - clip.fadeIn, clip.fadeOut - frames))
  return { fade_out_frames: v }
}

const roleWord = role => SOUND_ROLES[role] || 'Dialogue'

/** The row of a sound track: "A1 Dialogue". */
function soundRowLabel(track) { return `${track.id} ${roleWord(track.soundRole)}` }

// ---- ops (agent verbs) --------------------------------------------------------------------

const gainOps = (clip, db) => ({ ops: [{ op: 'set_gain', clip: clip.id, gain_db: clampGain(db) }], label: `Gain ${clip.label} ${gainText(db)}` })
const fadeOps = (clip, fades) => {
  const what = 'fade_in_frames' in fades ? `fade in ${fades.fade_in_frames} f` : `fade out ${fades.fade_out_frames} f`
  return { ops: [{ op: 'set_fades', clip: clip.id, ...fades }], label: `${clip.label} ${what}` }
}
const trackOps = (track, patch) => {
  const k = Object.keys(patch)[0], v = patch[k]
  const word = k === 'gain_db' ? `gain ${gainText(v)}` : k === 'role' ? roleWord(v) : k === 'mute' ? (v ? 'mute' : 'unmute') : k === 'solo' ? (v ? 'solo' : 'solo off') : v ? 'lock' : 'unlock'
  return { ops: [{ op: 'set_track', track: track.id, ...(k === 'gain_db' ? { gain_db: clampGain(v) } : patch) }], label: `${track.id} ${word}` }
}
const addTrackOps = role => ({ ops: [{ op: 'add_audio_track', role }], label: `Add sound track (${roleWord(role)})` })
const removeTrackOps = track => ({ ops: [{ op: 'remove_audio_track', track: track.id }], label: `Remove ${track.id}` })

/** Detach a picture clip's own sound to a sound track (track id, or a role whose track is made). */
function linkOps(picture, target) {
  const where = /^A[1-3]$/.test(target) ? { track: target } : { role: target }
  return { ops: [{ op: 'link_sound', clip: picture.id, ...where }], label: `Detach sound of ${picture.label} to ${where.track || roleWord(where.role)}` }
}
const unlinkOps = sound => ({ ops: [{ op: 'unlink_sound', clip: sound.id }], label: `Unlink ${sound.label}` })

/** A take (or registered file with sound) dropped on a sound track at a frame: place_audio (the route fills in its facts). */
function placeOps(model, source, track, frame) {
  const at = Math.max(0, Math.round(frame))
  return { ops: [{ op: 'place_audio', clip: { source: { kind: source.kind === 'media' ? 'media' : 'take', ref: source.ref }, label: String(source.label || '').slice(0, 200) }, at_frame: at, track: track.id }],
    label: `Place ${source.label || 'sound'} on ${track.id} at ${formatTimecode(model.startTc + at, model.rate)}` }
}

/** The sound track a sound clip id lives on, and the clip. */
function soundById(model, id) {
  for (const t of model ? model.tracks : []) if (t.role === 'sound') for (const c of t.items) if (c.id === id) return { track: t, item: c }
  return null
}

/** The sound clip linked to a picture clip, or null. */
function linkedSound(model, pictureId) {
  for (const t of model ? model.tracks : []) if (t.role === 'sound') for (const c of t.items) if (c.link === pictureId) return { track: t, item: c }
  return null
}

export {
  FADE_HANDLE, GAIN_MAX, GAIN_MIN, STRIP as SOUND_STRIP, addTrackOps, bodyBox, clampGain, dragFade, dragGain, fadeOps, fadeX,
  gainOps, gainPos, gainText, gainY, linkOps, linkedSound, placeOps, removeTrackOps, roleWord, soundById, soundHit, soundRowLabel,
  trackOps, unlinkOps
}
