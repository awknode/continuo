// Canvas drawing of a sound clip on A1-A3 (lane fs-a3). Called by timeline-draw.js for every sound
// track item in view. The tile: name strip (label, link mark, gain readout), the waveform of the
// clip's own source window (peaks from /projects/timeline/peaks, scaled by the clip gain), the fades
// as linear ramps (shaded outside), the gain line across the body and the two fade handles.
import { FADE_HANDLE, SOUND_STRIP, bodyBox, fadeX, gainText, gainY } from "./timeline-sound.js";
import { KEY_R, duckedSpans, keyDbAt, keysOf, levelY } from "./timeline-volume-keys.js";

const ROLE_FILL = { dialogue: 'take', music: 'media', effects: 'picture' }

function fit(ctx, text, max) {
  if (max <= 8) return ''
  if (ctx.measureText(text).width <= max) return text
  let lo = 0, hi = text.length
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + '…').width <= max) lo = mid; else hi = mid - 1 }
  return lo ? text.slice(0, lo) + '…' : ''
}

/** Two linked rings (the link mark), 12 x 8 px at (x, y). */
function linkMark(ctx, x, y, color) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.5
  ctx.beginPath(); ctx.arc(x + 4, y + 4, 3.2, 0, Math.PI * 2); ctx.stroke()
  ctx.beginPath(); ctx.arc(x + 9, y + 4, 3.2, 0, Math.PI * 2); ctx.stroke()
  ctx.restore()
}

/**
 * Paint one sound clip. `o` = { C (palette), view {start, ppf}, model, peaks (ref -> {peaks, bucketsPerSecond}),
 * selected, muted (track silent in the mix), stats }.
 */
function drawSoundClip(ctx, clip, x0, rowY, w, h, role, o) {
  const C = o.C
  const fill = clip.offline ? C.offline : C[ROLE_FILL[role]] || C.media
  ctx.save()
  ctx.globalAlpha = clip.enabled && !o.muted ? 1 : 0.45
  ctx.fillStyle = fill; ctx.fillRect(x0, rowY + 1, w, h - 2)
  ctx.beginPath(); ctx.rect(x0, rowY + 1, w, h - 2); ctx.clip()
  const body = bodyBox(rowY, h)
  // Waveform of the clip's window: source seconds at record frame f = in/source fps + (f - start)/fps.
  const lane = o.peaks && o.peaks.get(clip.ref)
  const keys = keysOf(clip, o.model.fps)
  // Ducked spans (lane fs-duck): shaded under the body where the key line is below 0 dB.
  const spans = duckedSpans(clip, o.model.fps)
  if (spans.length) {
    // The primary tint of the IN-OUT marks, full body height, edged where the duck starts and ends.
    ctx.fillStyle = C.marks || C.scrim
    for (const [a, b] of spans) ctx.fillRect((a - o.view.start) * o.view.ppf, body.top, (b - a) * o.view.ppf, body.h)
    ctx.fillStyle = C.marksLine || C.text2
    for (const [a, b] of spans) { ctx.fillRect(Math.round((a - o.view.start) * o.view.ppf), body.top + body.h - 2, Math.max(1, Math.round((b - a) * o.view.ppf)), 2) }
  }
  let drawnWave = 0
  if (lane && lane.peaks && lane.peaks.length && lane.bucketsPerSecond > 0 && !clip.offline) {
    const fps = o.model.fps, srcFps = clip.sourceRate.num / clip.sourceRate.den
    const lin = Math.pow(10, clip.gainDb / 20)
    const mid = body.top + body.h / 2, half = body.h / 2 - 1
    const a = Math.max(0, Math.floor(x0)), b = Math.min(o.width, Math.ceil(x0 + w))
    ctx.fillStyle = C.wave
    for (let px = a; px < b; px += 1) {
      const f0 = o.view.start + px / o.view.ppf, f1 = o.view.start + (px + 1) / o.view.ppf
      const s0 = clip.sourceIn / srcFps + (f0 - clip.start) / fps, s1 = clip.sourceIn / srcFps + (f1 - clip.start) / fps
      const k0 = Math.max(0, Math.floor(s0 * lane.bucketsPerSecond)), k1 = Math.min(lane.peaks.length - 1, Math.max(k0, Math.ceil(s1 * lane.bucketsPerSecond) - 1))
      if (k0 >= lane.peaks.length) break
      let lo = 0, hi = 0
      for (let k = k0; k <= k1; k += 1) { const p = lane.peaks[k]; if (p[0] < lo) lo = p[0]; if (p[1] > hi) hi = p[1] }
      // The fade envelope at this column (linear, as the export: gain k/n).
      const rel = f0 - clip.start
      let env = 1
      if (clip.fadeIn && rel < clip.fadeIn) env = Math.max(0, rel / clip.fadeIn)
      if (clip.fadeOut && rel > clip.duration - clip.fadeOut) env = Math.min(env, Math.max(0, (clip.duration - rel) / clip.fadeOut))
      if (keys.length) env *= Math.pow(10, keyDbAt(keys, f0) / 20)
      const top = Math.min(1, hi * lin * env), bot = Math.max(-1, lo * lin * env)
      const y0 = Math.round(mid - top * half), y1 = Math.round(mid - bot * half)
      ctx.fillRect(px, y0, 1, Math.max(1, y1 - y0)); drawnWave += 1
    }
  }
  // Fades: the area above the ramp is shaded; the ramp runs from the bottom corner to the handle.
  const f = fadeX(clip, x0, w, o.view.ppf)
  ctx.fillStyle = C.scrim
  if (clip.fadeIn) { ctx.beginPath(); ctx.moveTo(x0, rowY + 1); ctx.lineTo(f.in, rowY + 1); ctx.lineTo(x0, rowY + h - 1); ctx.closePath(); ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1 }
  if (clip.fadeOut) { ctx.beginPath(); ctx.moveTo(x0 + w, rowY + 1); ctx.lineTo(f.out, rowY + 1); ctx.lineTo(x0 + w, rowY + h - 1); ctx.closePath(); ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1 }
  ctx.strokeStyle = C.text2; ctx.lineWidth = 1
  if (clip.fadeIn) { ctx.beginPath(); ctx.moveTo(x0, rowY + h - 1); ctx.lineTo(f.in, rowY + 1); ctx.stroke() }
  if (clip.fadeOut) { ctx.beginPath(); ctx.moveTo(x0 + w, rowY + h - 1); ctx.lineTo(f.out, rowY + 1); ctx.stroke() }
  // Gain line; with volume keys the line follows them (clip gain + key level, dB-linear like the export).
  const gy = gainY(clip, rowY, h)
  const vline = []
  if (keys.length) {
    ctx.strokeStyle = o.gainDrag ? C.snap : C.text; ctx.lineWidth = o.gainDrag ? 2 : 1.5
    ctx.beginPath()
    const a = Math.max(Math.floor(x0) + 1, 0), b = Math.min(Math.ceil(x0 + w) - 1, o.width)
    for (let px = a; px <= b; px += 2) {
      const yy = levelY(clip.gainDb + keyDbAt(keys, o.view.start + px / o.view.ppf), rowY, h) + 0.5
      if (px === a) ctx.moveTo(px, yy); else ctx.lineTo(px, yy)
    }
    ctx.stroke()
    for (const k of keys) {
      const kx = (k.at - o.view.start) * o.view.ppf, ky = levelY(clip.gainDb + k.db, rowY, h)
      if (kx < x0 - 1 || kx > x0 + w + 1) continue
      ctx.beginPath(); ctx.arc(kx, ky + 0.5, KEY_R, 0, Math.PI * 2)
      ctx.fillStyle = k.auto ? C.scrim : C.text; ctx.fill()
      ctx.strokeStyle = o.keyDrag === k.source ? C.snap : C.text; ctx.lineWidth = 1.5; ctx.stroke()
      vline.push({ x: Math.round(kx), y: ky, db: k.db, auto: k.auto, source: k.source })
    }
  } else if (!(o.songLane && clip.gainDb === 0 && !o.gainDrag)) { ctx.fillStyle = o.gainDrag ? C.snap : C.text; ctx.fillRect(x0 + 1, gy, w - 2, o.gainDrag ? 2 : 1) }
  // Lane p8-cut (CUT-103): the song on its Music lane at 0 dB draws no flat line through its peaks (the line returns on
  // hover-drag and at any other gain); the gain stays draggable at the same place (hit-test is geometry, not paint).
  const gainLine = keys.length > 0 || !(o.songLane && clip.gainDb === 0 && !o.gainDrag)
  // Name strip.
  ctx.fillStyle = C.scrim; ctx.fillRect(x0 + 1, rowY + 2, w - 2, SOUND_STRIP)
  ctx.font = '600 12px "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'top'
  const gain = gainText(clip.gainDb)
  const gw = ctx.measureText(gain).width
  const linkW = clip.link ? 16 : 0
  const showGain = w - 10 - linkW - gw - 8 >= 24
  const room = w - 10 - linkW - (showGain ? gw + 8 : 0) - (FADE_HANDLE + 2)
  const name = fit(ctx, clip.label, room)
  ctx.fillStyle = C.text
  if (name) ctx.fillText(name, x0 + 5 + linkW + FADE_HANDLE + 2, rowY + 4)
  if (clip.link && w >= 30) linkMark(ctx, x0 + FADE_HANDLE + 5, rowY + 6, C.text)
  if (showGain) { ctx.fillStyle = C.text2; ctx.fillText(gain, x0 + w - gw - FADE_HANDLE - 6, rowY + 4) }
  // Fade handles: squares at the top corners (at the fade length).
  ctx.fillStyle = C.sel
  if (w >= 16) { ctx.fillRect(Math.round(f.in), rowY + 1, FADE_HANDLE, FADE_HANDLE); ctx.fillRect(Math.round(f.out) - FADE_HANDLE, rowY + 1, FADE_HANDLE, FADE_HANDLE) }
  ctx.restore()
  ctx.strokeStyle = o.selected ? C.sel : C.edge; ctx.lineWidth = o.selected ? 2 : 1
  ctx.strokeRect(x0 + 0.5, rowY + 1.5, Math.max(0, w - 1), h - 3)
  if (o.stats && o.stats.sounds) o.stats.sounds.push({ id: clip.id, x: Math.round(x0), y: Math.round(rowY), h: Math.round(h), w: Math.round(w * 10) / 10, gainY: gy, fadeIn: Math.round(f.in), fadeOut: Math.round(f.out), name, gain: showGain ? gain : '', link: Boolean(clip.link), wave: drawnWave, waveTop: body.top - rowY, waveH: body.h, gainLine, keys: vline, ducked: spans.map(([a, b]) => [Math.round((a - o.view.start) * o.view.ppf), Math.round((b - o.view.start) * o.view.ppf)]) })
}

export { drawSoundClip }
