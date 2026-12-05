// Snapping for hand edits (BUILD-SPEC R-snap). Pure: no React, no DOM.
// Targets in priority order: playhead, clip edges (all picture tracks), markers,
// section starts, downbeats, beats. Music events become record frames by the
// backend's rule (nearest frame, timeline/ops.py musicEventFrames).
// Threshold: trim 8 px / move 10 px on screen, capped at max(1, floor(clip/3)) frames, strict
// (a target must be closer than the reach), so an 8-frame clip never jumps 2 frames or more to
// a beat (PARITY §3, BUILD-SPEC T2b test 6).
import { eventSeconds } from "./timeline-model.js";

const SNAP_PX = { trim: 8, move: 10 }
const PRIORITY = { playhead: 0, edge: 1, marker: 2, section: 3, downbeat: 4, beat: 5 }

/** Record frame of a music event (seconds in the song): base + nearest frame. */
function musicEventFrame(music, seconds, fps) {
  return music.start - music.sourceIn + Math.floor(seconds * fps + 0.5)
}

/**
 * Every snap target of the model: [{ frame, kind, name }], sorted by frame then priority.
 * `skip` = clip ids whose own edges are not targets (the clip being edited).
 */
function snapTargets(model, { music = null, playhead = null, skip = [] } = {}) {
  if (!model) return []
  const out = []
  const add = (frame, kind, name) => { if (Number.isFinite(frame) && frame >= 0) out.push({ frame, kind, name }) }
  if (Number.isInteger(playhead)) add(playhead, 'playhead', 'playhead')
  for (const track of model.tracks) for (const item of track.items) {
    if (item.type !== 'clip' || skip.includes(item.id)) continue
    add(item.start, 'edge', `${item.label} start`)
    add(item.end, 'edge', `${item.label} end`)
  }
  for (const m of model.markers) add(m.frame, 'marker', m.name ? `marker ${m.name}` : 'marker')
  const lane = model.music
  if (lane && !lane.empty && music) {
    const inside = f => f >= lane.start && f <= lane.end
    const family = (list, kind, word) => (Array.isArray(list) ? list : []).forEach((e, i) => {
      const t = eventSeconds(e)
      if (t === null) return
      const f = musicEventFrame(lane, t, model.fps)
      if (inside(f)) add(f, kind, kind === 'section' && e && typeof e.label === 'string' && e.label ? `${e.label} start` : `${word} ${i + 1}`)
    })
    family(music.sections, 'section', 'section')
    family(music.downbeats, 'downbeat', 'downbeat')
    family(music.beats, 'beat', 'beat')
  }
  return out.sort((a, b) => a.frame - b.frame || PRIORITY[a.kind] - PRIORITY[b.kind])
}

/** The frame cap of a snap for a clip of `clipFrames` frames. */
const snapCap = clipFrames => Math.max(1, Math.floor(Math.max(0, clipFrames) / 3))

/**
 * Snap `frame` to the nearest target within the threshold. Returns { frame, target }:
 * target null = no snap (the pointer frame stands).
 */
function snapFrame(frame, targets, { ppf, clipFrames, kind = 'trim' }) {
  if (!(ppf > 0) || !targets || !targets.length) return { frame, target: null }
  const reach = Math.min((SNAP_PX[kind] || SNAP_PX.trim) / ppf, snapCap(clipFrames))
  let best = null
  for (const t of targets) {
    const d = Math.abs(t.frame - frame)
    if (d >= reach && d > 0) continue
    if (!best || d < best.d || (d === best.d && PRIORITY[t.kind] < PRIORITY[best.t.kind])) best = { d, t }
  }
  return best ? { frame: best.t.frame, target: best.t } : { frame, target: null }
}

export { SNAP_PX, musicEventFrame, snapCap, snapFrame, snapTargets }
