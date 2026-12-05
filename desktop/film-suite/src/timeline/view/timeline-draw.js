// Canvas drawing of the timeline tracks (read-only view). One draw call paints
// the visible window only: ruler, marker row, picture tracks, music lane.
// Pure apart from the 2D context; the view measures it with performance.now.
import { drawMusicEnvelope } from "../../music/waveform/draw-music-envelope.js";
import { eventSeconds, formatTimecode, rulerTicks, speedText } from "./timeline-model.js";
import { drawSoundClip } from "./timeline-draw-sound.js";
import { soundRowLabel } from "./timeline-sound.js";
import { drawSubtitleRow } from "../subtitles/subtitles-track.js";
import { HERMES_MARK_SRC } from "../../shared/ui/hermes-mark-data.js";
import { hermesMarkVariant, hermesMarkVariantOf } from "../../shared/ui/hermes-mark.js";

// Lane w39-p2-mark: Hermes' change badge on a clip is the product's Nous mark (the same artwork and tile the DOM
// mark shows, hermes-mark.js), never a letter. One Image per variant, decoded once; until it is decoded the clip
// carries no badge (the dashed outline still says "Hermes"), and every listener (the tracks) repaints when it is.
const HERMES_MARK_PX = 14
const markImages = {}
const markListeners = new Set()
function hermesMarkImage(variant) {
  if (typeof Image !== 'function' || !HERMES_MARK_SRC[variant]) return null
  let m = markImages[variant]
  if (!m) {
    const img = new Image()
    m = markImages[variant] = { img, ready: false }
    const done = () => { if (m.ready || !img.naturalWidth) return; m.ready = true; for (const fn of [...markListeners]) fn() }
    img.onload = () => { if (typeof img.decode === 'function') img.decode().then(done, done); else done() }
    img.src = HERMES_MARK_SRC[variant]
  }
  return m.ready ? m.img : null
}
/** Call `fn` whenever a mark picture finishes decoding; returns the unsubscribe. */
function onHermesMarkReady(fn) { markListeners.add(fn); return () => markListeners.delete(fn) }
// The variant follows the ink the canvas palette resolved (C.sel = --ui-base): the rule hermes-mark.js applies.
function canvasMarkVariant() { return hermesMarkVariantOf(C.sel) || hermesMarkVariant() }
/** Draw the 14 px Nous mark with its top left at (x, y) (rounded to whole CSS px); false while the picture decodes. */
function drawHermesMark(ctx, x, y) {
  const mark = hermesMarkImage(canvasMarkVariant())
  if (!mark) return false
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(mark, Math.round(x), Math.round(y), HERMES_MARK_PX, HERMES_MARK_PX); ctx.restore()
  return true
}

const TL_ROWS = { ruler: 28, markers: 22, overlay: 44, storyline: 58, clipsound: 32, sound: 80, music: 72 }
// Board E5-A at 496 (lane w4-cutdel): V2 and the A1 clip-sound row are hidden and the tracks zoom: V1 and
// the music lane get these base heights (the splitter's extra still goes to V1 first).
const TL_ROWS_COMPACT = { storyline: 96, music: 88 }
const TL_HEAD_W = 56
const TL_COLORS = {
  bg: '#0e0e10', lane: '#141416', laneAlt: '#18181b', line: 'rgba(255,255,255,0.08)', line2: 'rgba(255,255,255,0.16)',
  text: 'rgba(244,244,246,0.94)', text2: 'rgba(244,244,246,0.80)', text3: 'rgba(244,244,246,0.64)',
  take: '#2b3a52', picture: '#3b3550', media: '#2f4440', offline: '#4a1f28', offlineLine: '#e75e78',
  sel: '#e6e6e8', wave: '#6f9ba6', section: '#26292c', sectionLine: '#4a4e52', downbeat: 'rgba(217,174,107,0.75)', beat: 'rgba(244,244,246,0.22)',
  marker: '#c08532', hermes: '#9e94d5', marks: 'rgba(44,95,230,0.22)', marksLine: '#7ea4ff', gap: '#0a0a0b',
  snap: '#f2c14e', limit: '#e75e78', scrim: 'rgba(10,10,12,0.82)', trim: '#55a583',
  edge: 'rgba(255,255,255,0.16)', musicBg: '#11181a', subtitle: '#3b3324'
}
// The palette of the current draw: the theme's tokens resolved by timeline-palette.js (item 3, L8-04),
// or these dark defaults when no palette is passed (Node checks, a host without tokens).
let C = TL_COLORS
// Ruler labels: offset from their tick past the playhead handle (half width 7 px + 5 px air), and
// kept this far from the right edge.
const RULER_LABEL_DX = 12, RULER_EDGE = 8
// Lane p13b-cut (CUT-117; Resolve Zoom to fit, Premiere Zoom to sequence): a view fitted to a range keeps this pad at both
// ends, so the playhead parked on the last frame (head 13 px) and the first ruler label stay whole.
const FIT_PAD = RULER_LABEL_DX + RULER_EDGE
// The name strip at the top of a clip tile (12 px text + 2 px above and below).
const NAME_STRIP_H = 17
// A clip label needs this much room; a narrower tile is named by the hover line instead (D10).
// A tile >= LABEL_MIN_PX whose poster leaves less room gets its name over the poster (scrim strip).
const LABEL_MIN_PX = 40
// The edge being trimmed is a bracket in the trim colour (Resolve / Premiere): a 3 px bar on the
// edge and 3 px ticks at its top and bottom pointing into the clip. A roll brackets both sides.
const BRACKET_W = 3, BRACKET_TICK = 8
// Hermes' changed clips: a dashed outline (6 on, 4 off, 2 px).
const HERMES_DASH = [6, 4], HERMES_DASH_W = 2
// Lane w3-cut / w4-cutdel item 3: a picture clip's own sound is drawn on its own row A1 under V1 (board
// E5-A: "A1 clip audio, off by default under music"), one band per clip at the clip's x; dimmed with
// "off" while the clip's sound is off (the default under music). A clip whose source rate differs from the cut's carries a rate badge ("48 fps"): it plays in
// real time, never silently converted.
const CLIP_WAVE_MIN_PX = 24, RATE_BADGE_MIN_PX = 30
const fpsText = r => { const f = r.num / r.den; return `${Number.isInteger(f) ? f : f.toFixed(3).replace(/0+$/, '')} fps` }

/** The clip's own sound as a waveform band (top..top+bandH, on the A1 row); answers the columns drawn. */
function drawClipWave(ctx, clip, x, top, w, bandH, lane, o) {
  if (!lane || !lane.peaks || !lane.peaks.length || !(lane.bucketsPerSecond > 0)) return 0
  const CLIP_WAVE_H = bandH, mid = top + CLIP_WAVE_H / 2, half = CLIP_WAVE_H / 2 - 1
  const fps = o.model.fps, srcFps = clip.sourceRate.num / clip.sourceRate.den
  ctx.save()
  ctx.beginPath(); ctx.rect(x + 1, top, Math.max(0, w - 2), CLIP_WAVE_H); ctx.clip()
  ctx.fillStyle = C.scrim; ctx.fillRect(x + 1, top, w - 2, CLIP_WAVE_H)
  ctx.globalAlpha = clip.audio === 'on' ? 1 : 0.5
  ctx.fillStyle = C.wave
  const a = Math.max(0, Math.floor(x + 1)), b = Math.min(o.width, Math.ceil(x + w - 1))
  let cols = 0
  for (let px = a; px < b; px += 1) {
    const f0 = o.view.start + px / o.view.ppf, f1 = o.view.start + (px + 1) / o.view.ppf
    // The clip's source seconds at these record frames (the sound plays in real time at its own rate).
    const s0 = clip.sourceIn / srcFps + (f0 - clip.start) / fps, s1 = clip.sourceIn / srcFps + (f1 - clip.start) / fps
    const k0 = Math.max(0, Math.floor(s0 * lane.bucketsPerSecond)), k1 = Math.min(lane.peaks.length - 1, Math.max(k0, Math.ceil(s1 * lane.bucketsPerSecond) - 1))
    if (k0 >= lane.peaks.length) break
    let lo = 0, hi = 0
    for (let k = k0; k <= k1; k += 1) { const p = lane.peaks[k]; if (p[0] < lo) lo = p[0]; if (p[1] > hi) hi = p[1] }
    const y0 = Math.round(mid - Math.min(1, hi) * half), y1 = Math.round(mid - Math.max(-1, lo) * half)
    ctx.fillRect(px, y0, 1, Math.max(1, y1 - y0)); cols += 1
  }
  ctx.globalAlpha = 1
  // Lane p8-cut (CUT-103): no "off" word per clip (it repeated on every band); an off band is drawn dimmed (50 %),
  // the inspector's Audio tab names the clip's sound state.
  ctx.restore()
  return cols
}

/** The rate badge of a clip at another frame rate than the cut (top right under the name strip). */
function drawRateBadge(ctx, clip, x, y, w, rate) {
  // A narrow tile keeps the number ("48"); the hover line and the inspector say "48 fps".
  const text = w >= 72 ? fpsText(clip.sourceRate) : fpsText(clip.sourceRate).replace(' fps', '')
  ctx.save()
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'middle'
  const tw = Math.ceil(ctx.measureText(text).width), bw = tw + 8, bh = 16
  const bx = Math.round(x + w - bw - 4), by = Math.round(y + NAME_STRIP_H + 4)
  ctx.fillStyle = C.scrim; ctx.fillRect(bx, by, bw, bh)
  ctx.strokeStyle = C.snap; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1)
  ctx.fillStyle = C.text; ctx.fillText(text, bx + 4, by + bh / 2 + 0.5)
  ctx.restore()
  void rate
  return { x: bx, y: by, w: bw, h: bh, text }
}

/** Draw "[" (edge 'in') or "]" (edge 'out') on the tile x..x+w. */
function drawBracket(ctx, x, y, w, h, edge) {
  const tick = Math.max(BRACKET_W, Math.min(BRACKET_TICK, Math.floor(w / 3)))
  const bx = edge === 'in' ? Math.round(x) : Math.round(x + w) - BRACKET_W
  const tx = edge === 'in' ? bx : Math.round(x + w) - tick
  ctx.fillStyle = C.trim
  ctx.fillRect(bx, y + 1, BRACKET_W, h - 2)
  ctx.fillRect(tx, y + 1, tick, BRACKET_W)
  ctx.fillRect(tx, y + h - 1 - BRACKET_W, tick, BRACKET_W)
}

// Extra height (monitor splitter) goes to V1 first, then the music lane; overlay rows keep their
// height so V1 stays where the eye expects it.
const TL_GROW = { storyline: 62, music: 48 }

/**
 * Row layout top to bottom: ruler, markers, overlays (V2...), storyline (V1), A1 (the V1 clips' own sound,
 * when a V1 clip has sound), sound tracks, music. `extra` px grow the rows. `compact` (pane <= 620 px,
 * board E5-A at 496): no V2 rows, no A1 clip-sound row, taller V1 and music.
 */
function trackRows(model, extra = 0, { compact = false, clipSound = true, markers = true, subs = null } = {}) {
  let left = Math.max(0, Math.floor(extra))
  // V1 takes up to TL_GROW.storyline first, then the music lane up to its share, then V1 the rest.
  const take = cap => { const n = Math.min(left, cap); left -= n; return n }
  let growStory = take(TL_GROW.storyline)
  // w11-cut M-99: with the song on its music track there is no M1 row; that track takes the Music lane's share.
  const songOn = model && model.music && model.music.onTrack ? model.music.id : ''
  let growMusic = take(TL_GROW.music)
  // w35-ui CUT-201 (maintainer review): at 496 V1 grew to ~340 px and a poster showed a sliver of sky; compact keeps V1 at
  // its base + TL_GROW.storyline and gives the rest to the music lane (the waveform reads better tall than a poster).
  if (compact) growMusic += left; else growStory += left
  // markers:false (lane p12-cutb, Deliver's read-only strip of a cut without markers): no empty Markers band.
  const rows = [{ key: 'ruler', label: '', h: TL_ROWS.ruler }, ...(markers ? [{ key: 'markers', label: 'Markers', h: TL_ROWS.markers }] : [])]
  // Lane w23-subs (CUT-173): the subtitle track ST1 above the picture tracks (Resolve, Premiere), when the cut has one.
  if (model && subs) rows.push(subs)
  if (model) {
    const overlays = compact ? [] : model.tracks.filter(t => t.role === 'overlay').reverse()
    for (const t of overlays) rows.push({ key: 'track:' + t.id, label: t.id, h: TL_ROWS.overlay, track: t })
    const story = model.tracks.find(t => t.role === 'storyline')
    if (story) rows.push({ key: 'track:' + story.id, label: story.id, h: (compact ? TL_ROWS_COMPACT.storyline : TL_ROWS.storyline) + growStory, track: story })
    // A1: the V1 clips' own sound (named "V1 sound" when a sound track is already called A1).
    if (story && clipSound && !compact && story.items.some(i => i.type === 'clip' && i.hasAudio && !i.still)) rows.push({ key: 'clipsound', label: model.tracks.some(t => t.id === 'A1') ? 'V1 sound' : 'A1', h: TL_ROWS.clipsound, story, clipSound: true })
    // Sound tracks A1-A3 under the picture (lane fs-a3): name + role, M / S / lock and the track gain.
    // Lane w11-cut M-99: the music-role track that holds the song IS the Music lane (musicLane: sections and beats on it).
    for (const t of model.tracks.filter(x => x.role === 'sound')) rows.push({ key: 'track:' + t.id, label: soundRowLabel(t), h: TL_ROWS.sound + (t.id === songOn ? growMusic : 0), track: t, sound: true, ...(t.id === songOn ? { musicLane: true } : {}) })
  }
  // The music lane gets the same lock / hide toggles as V1 / V2 (hide = enabled:false = muted;
  // lock refuses place_music / remove_music in the algebra). `lane` marks it as no picture track.
  const musicTrack = model && model.music ? { id: model.music.id || 'M1', locked: Boolean(model.music.locked), enabled: model.music.enabled !== false, lane: 'music' } : null
  // The empty M1 lane is not drawn while the song sits on its music track (one representation).
  if (!(model && model.music && model.music.onTrack)) rows.push({ key: 'music', label: 'Music', h: (compact ? TL_ROWS_COMPACT.music : TL_ROWS.music) + growMusic, ...(musicTrack ? { toggles: musicTrack } : {}) })
  let y = 0
  for (const r of rows) { r.y = y; y += r.h }
  return { rows, height: y }
}

function fitText(ctx, text, max) {
  if (max <= 8) return ''
  if (ctx.measureText(text).width <= max) return text
  let lo = 0, hi = text.length
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid) + '…').width <= max) lo = mid; else hi = mid - 1 }
  return lo ? text.slice(0, lo) + '…' : ''
}

// Lane p8-fix (charter cut 14): the body-high filmstrip puts pictures against both sides of a cut, where the edge
// stroke alone read 2.1-2.5:1. Resolve keeps a cut visible over pictures with ONE separator per cut: at the head of
// each clip's picture a 1 px hairline in the ink tone (it joins the two edge strokes into one line) and a 1 px keyline
// in the chrome tone between it and the picture. For a pixel of any luminance one of the two reads >= 3:1 (non-text),
// so the cut reads over any picture in every theme. A clip's tail meets the next clip's head separator, or the lane,
// against which the edge stroke reads (TLT).
function drawPictureSeparator(ctx, x, py, ph) {
  ctx.fillStyle = C.text; ctx.fillRect(Math.round(x + 1), py, 1, ph)
  ctx.fillStyle = C.bg; ctx.fillRect(Math.round(x + 2), py, 1, ph)
}

function drawClip(ctx, clip, x, y, w, h, opts) {
  const { posters, selected, hermes } = opts
  const fill = clip.offline ? C.offline : C[clip.kind] || C.media
  ctx.globalAlpha = clip.enabled ? 1 : 0.45
  ctx.fillStyle = fill
  ctx.fillRect(x, y + 1, w, h - 2)
  // Poster frame at the head of the tile (Resolve's filmstrip-off look): picture, no rounding.
  const poster = posters && !clip.offline ? posters.get(clip.ref) : null
  const badge = opts.hermes && w >= 18 ? 18 : 0
  let textX = x + 6
  // The poster keeps the base row height when the row grows (splitter), so the label keeps its room.
  const ph0 = Math.min(h, TL_ROWS.storyline) - 4
  // Lane p9-cut (charter cut 14): any tile wider than its two separator columns shows its picture (one cropped frame).
  const pw0 = poster && poster.width && w >= 8 ? Math.min(w - 2, Math.round(ph0 * (poster.width / poster.height))) : 0
  // Every tile >= LABEL_MIN_PX names itself in a strip across its top with the poster below it,
  // the way Resolve names a clip at the top of the tile over its thumbnail (the artist's median
  // clip is 24 f, ~115 px at a working zoom). The duration sits beside the poster when it fits.
  const strip = w >= LABEL_MIN_PX
  // Lane w10-cut item 4 (board E5-A): under the name strip a filmstrip, the clip's poster repeated frame by frame
  // across the whole tile (clipped to it).
  let filmstrip = 0, stripH = 0
  // w35-ui CUT-201: at 496 (compact) a tile narrower than one body-high frame shows the WHOLE frame (contain, centred in
  // the body), never a left slice of it ("Ines on her suitcase" read as sky). Wider panes keep cut decision 14 (body-high
  // filmstrip, last frame cropped).
  const top0 = strip ? NAME_STRIP_H : 0, bh0 = pw0 ? Math.max(ph0 - top0, h - 4 - top0) : 0
  const fitOne = pw0 && opts.compact && Math.round(bh0 * (poster.width / poster.height)) > w - 2
  if (fitOne) {
    const fw = Math.max(1, w - 2), fh = Math.max(1, Math.round(fw * (poster.height / poster.width)))
    const fy = y + 2 + top0 + Math.max(0, Math.round((bh0 - fh) / 2))
    ctx.save(); ctx.beginPath(); ctx.rect(x + 1, y + 2 + top0, w - 2, bh0); ctx.clip()
    ctx.drawImage(poster, x + 1, fy, fw, fh); filmstrip = 1
    ctx.restore()
    stripH = fh
    textX = x + w
  } else if (pw0) {
    // Lane p8-cut (CUT-103) + lane p9-cut (CUT-112, charter cut 14): the filmstrip fills the clip body at any row height
    // AND at any tile width (no empty block under a base-height poster in a narrow tile at the fit zoom); each frame keeps
    // the poster's aspect at the body's height, frames = ceil(width / frame width), the last one cropped, so a tile
    // narrower than two frame widths shows one cropped frame.
    const top = strip ? NAME_STRIP_H : 0
    const bh = Math.max(ph0 - top, h - 4 - top), bw = Math.max(8, Math.round(bh * (poster.width / poster.height)))
    ctx.save(); ctx.beginPath(); ctx.rect(x + 1, y + 2 + top, w - 2, bh); ctx.clip()
    for (let fx = x + 1; fx < x + w - 1; fx += bw + 1) { ctx.drawImage(poster, fx, y + 2 + top, bw, bh); filmstrip += 1 }
    ctx.restore()
    drawPictureSeparator(ctx, x, y + 2 + top, bh)
    stripH = bh
    textX = x + w
  }
  if (clip.offline) {
    ctx.strokeStyle = C.offlineLine; ctx.lineWidth = 1
    ctx.save(); ctx.beginPath(); ctx.rect(x, y + 1, w, h - 2); ctx.clip()
    for (let k = -h; k < w; k += 10) { ctx.beginPath(); ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); ctx.stroke() }
    ctx.restore()
  }
  ctx.strokeStyle = selected ? C.sel : C.edge
  ctx.lineWidth = selected ? 2 : 1
  ctx.strokeRect(x + 0.5, y + 1.5, Math.max(0, w - 1), h - 3)
  ctx.globalAlpha = 1
  let drawn = ''
  // Hermes' badge shares the strip (top right) when the name keeps >= 24 px; else it sits below.
  const shared = !strip || w - 10 - badge >= 24
  const badgeY = shared ? y + 3 : y + 3 + NAME_STRIP_H
  if (strip) {
    ctx.fillStyle = C.scrim
    ctx.fillRect(x + 1, y + 2, w - 2, NAME_STRIP_H)
    ctx.fillStyle = C.text
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif'
    ctx.textBaseline = 'top'
    drawn = fitText(ctx, clip.label, w - 10 - (shared ? badge : 0))
    if (drawn) ctx.fillText(drawn, x + 5, y + 4)
    const room = x + w - textX - 4 - badge
    if (room >= LABEL_MIN_PX && h >= 44) {
      ctx.font = '12px "Segoe UI", system-ui, sans-serif'
      ctx.fillStyle = clip.offline ? C.text : C.text3
      const sub = clip.offline ? 'Offline' : clip.still ? `Still · ${clip.duration} f` : `${clip.duration} f${clip.retime ? ' · ' + speedText(clip.retime) : ''}`
      const s = fitText(ctx, sub, room); if (s) ctx.fillText(s, textX, y + NAME_STRIP_H + 6)
    }
  }
  // Lane w3-cut: the rate badge (the clip's own sound is drawn on the A1 row, lane w4-cutdel item 3).
  if (opts.model && !clip.still && w >= RATE_BADGE_MIN_PX && (clip.sourceRate.num * opts.model.rate.den !== opts.model.rate.num * clip.sourceRate.den)) {
    const b = drawRateBadge(ctx, clip, x, y, w, opts.model.rate)
    if (opts.rates) opts.rates.push({ id: clip.id, ...b })
  }
  if (drawn && opts.labelled) opts.labelled.push(Math.round(w))
  // poster: 'drawn' (filmstrip or one frame) or 'tile' (no poster: the clip's neutral kind tile with its name).
  if (opts.tiles) opts.tiles.push({ id: clip.id, x: Math.round(x), y: Math.round(y), w: Math.round(w * 10) / 10, h: Math.round(h), text: drawn, strip, filmstrip, stripH, poster: pw0 ? 'drawn' : 'tile', fit: fitOne ? 'contain' : pw0 ? 'strip' : '' })
  // Lane w4-cutdel item 2 (board E5-A): what Hermes changed carries a dashed outline in the Hermes colour
  // (inside the tile, 2 px) besides its Nous mark (lane w39-p2-mark: never a letter); both go when the Hermes line is dismissed or undone.
  if (hermes) {
    ctx.save(); ctx.strokeStyle = C.hermes; ctx.lineWidth = HERMES_DASH_W; ctx.setLineDash(HERMES_DASH)
    ctx.strokeRect(x + 1 + HERMES_DASH_W / 2, y + 2 + HERMES_DASH_W / 2, Math.max(0, w - 2 - HERMES_DASH_W), h - 4 - HERMES_DASH_W); ctx.restore()
    // badge: 'mark' (the Nous mark drawn at bx, by, 14 px), 'pending' (the picture still decodes: no badge), false (no room).
    let badgeAt = w >= 18 ? 'pending' : false, bx = 0, by = 0
    const mark = w >= 18 ? hermesMarkImage(canvasMarkVariant()) : null
    if (mark) {
      // Whole CSS pixels, so the 14 px tile lands on the device grid at ratio 1 and 2 (crisp edges).
      bx = Math.round(x + w - 17); by = Math.round(badgeY)
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(mark, bx, by, HERMES_MARK_PX, HERMES_MARK_PX); ctx.restore()
      badgeAt = 'mark'
    }
    if (opts.hermesDrawn) opts.hermesDrawn.push({ id: clip.id, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), badge: badgeAt, ...(mark ? { bx, by, variant: canvasMarkVariant() } : {}) })
  }
}

/**
 * Paint the visible window. `view` = { start (frame at x=0), ppf (px per frame), width },
 * `music` = lane data ({ peaks, bucketsPerSecond, beats, downbeats, sections }) or null.
 * Returns the number of clip tiles painted.
 */
function drawTimeline(ctx, { model, view, rows, music, posters, selectedClip, selectedSet, selectedCut, selectedEdge, hermesIds, marks, drag, stats, palette = null, soundPeaks = null, subtitles = null, compact = false }) {
  C = palette || TL_COLORS
  const soloAny = Boolean(model && model.tracks.some(t => t.role === 'sound' && t.solo))
  const linkedIds = new Set(model ? model.tracks.filter(t => t.role === 'sound').flatMap(t => t.items.filter(i => i.link).map(i => i.link)) : [])
  const { width } = view
  const height = rows.height
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, width, height)
  if (!model) return 0
  const x = f => (f - view.start) * view.ppf
  const endFrame = view.start + width / view.ppf
  let painted = 0
  for (const row of rows.rows) {
    if (row.key === 'ruler') {
      ctx.fillStyle = C.lane; ctx.fillRect(0, row.y, width, row.h)
      if (marks && (marks.in !== null || marks.out !== null)) {
        const a = marks.in !== null ? marks.in : 0, b = marks.out !== null ? marks.out + 1 : model.total
        // Below the timecode labels only, so a mark never crosses a label.
        ctx.fillStyle = C.marks; ctx.fillRect(x(a), row.y + row.h - 8, (b - a) * view.ppf, 8)
        ctx.fillStyle = C.marksLine
        if (marks.in !== null) ctx.fillRect(Math.round(x(a)), row.y + row.h - 8, 2, 8)
        if (marks.out !== null) ctx.fillRect(Math.round(x(b)) - 2, row.y + row.h - 8, 2, 8)
      }
      const ticks = rulerTicks(view.start, endFrame, view.ppf, model.fps)
      ctx.fillStyle = C.line2
      for (const f of ticks.minor) ctx.fillRect(Math.round(x(f)), row.y + row.h - 6, 1, 6)
      ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'top'
      for (const f of ticks.major) {
        const px = Math.round(x(f))
        ctx.fillStyle = C.line2; ctx.fillRect(px, row.y + 8, 1, row.h - 8)
        // A label clears the playhead handle parked on its tick (13 px, centred: 7 px right of it)
        // and one that would come within RULER_EDGE of the right edge is not drawn (never a cut-off
        // timecode, never touching the pane edge).
        const label = formatTimecode(model.startTc + f, model.rate)
        // Lane p13b-cut: nor one that would start left of the lanes (base drew its tail, "00", at the left edge).
        const lw = ctx.measureText(label).width
        if (px + RULER_LABEL_DX >= 0 && px + RULER_LABEL_DX + lw <= width - RULER_EDGE) { ctx.fillStyle = C.text2; ctx.fillText(label, px + RULER_LABEL_DX, row.y + 6); if (stats && stats.ruler) stats.ruler.push({ x: px + RULER_LABEL_DX, w: Math.round(lw * 100) / 100, text: label }) }
      }
      ctx.fillStyle = C.line; ctx.fillRect(0, row.y + row.h - 1, width, 1)
      continue
    }
    if (row.key === 'subs') { drawSubtitleRow(ctx, row, { C, view, width, selected: subtitles ? subtitles.selected : null, preview: subtitles ? subtitles.preview : null, stats: stats && stats.subs }); continue }
    if (row.key === 'markers') {
      ctx.fillStyle = C.laneAlt; ctx.fillRect(0, row.y, width, row.h)
      ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'middle'
      for (const m of model.markers) {
        const px = x(m.frame)
        if (px < -200 || px > width + 8) continue
        ctx.fillStyle = m.by === 'hermes' ? C.hermes : m.color || C.marker
        if (m.duration) ctx.fillRect(px, row.y + row.h - 5, m.duration * view.ppf, 3)
        ctx.beginPath(); ctx.moveTo(px - 5, row.y + 3); ctx.lineTo(px + 5, row.y + 3); ctx.lineTo(px, row.y + 13); ctx.closePath(); ctx.fill()
        // Lane w39-p2-mark: a marker Hermes set carries the Nous mark before its name (the flag's purple is only the addition).
        let nameX = px + 8
        if (m.by === 'hermes') {
          const mx = Math.round(px + 8), my = Math.round(row.y + (row.h - HERMES_MARK_PX) / 2)
          const ok = drawHermesMark(ctx, mx, my)
          if (stats && stats.hermesMarkers) stats.hermesMarkers.push({ id: m.id, badge: ok ? 'mark' : 'pending', ...(ok ? { bx: mx, by: my, variant: canvasMarkVariant() } : {}) })
          nameX = px + 8 + HERMES_MARK_PX + 4
        }
        if (m.name) { ctx.fillStyle = C.text2; ctx.fillText(fitText(ctx, m.name, 180), nameX, row.y + row.h / 2) }
      }
      continue
    }
    if (row.track) {
      // A selected (or rolling) cut on V1 brackets both clips at it: "]" on the left, "[" on the right.
      const cutAt = drag && drag.cut !== null && drag.cut !== undefined ? drag.cut : selectedCut
      const storyCut = cutAt !== null && cutAt !== undefined && row.track.role === 'storyline' ? cutAt : null
      ctx.fillStyle = row.track.role === 'storyline' ? C.lane : C.laneAlt
      ctx.fillRect(0, row.y, width, row.h)
      if (row.sound) {
        const silent = row.track.mute || (soloAny && !row.track.solo)
        for (const item of row.track.items) {
          if (item.end < view.start || item.start > endFrame) continue
          const x0 = x(item.start), w = Math.max(1, item.duration * view.ppf)
          drawSoundClip(ctx, item, x0, row.y, w, row.h, row.track.soundRole, { C, view, model, width, peaks: soundPeaks, muted: silent, songLane: Boolean(row.musicLane), selected: selectedClip === item.id || (selectedSet && selectedSet.has(item.id)), gainDrag: drag && drag.gain === item.id, keyDrag: drag && drag.key && drag.key.clip === item.id ? drag.key.source : null, stats })
          const edge = selectedEdge && selectedEdge.id === item.id ? selectedEdge.edge : null
          if (edge) { drawBracket(ctx, x0, row.y, w, row.h, edge); if (stats && stats.brackets) stats.brackets.push({ id: item.id, edge }) }
          painted += 1
        }
        if (row.musicLane && music && model.music) drawSongMarks(ctx, model.music, row, music, model, view, x, width, endFrame, false)
        ctx.fillStyle = C.line; ctx.fillRect(0, row.y + row.h - 1, width, 1)
        continue
      }
      for (const item of row.track.items) {
        if (item.end < view.start || item.start > endFrame) continue
        const x0 = x(item.start), w = item.duration * view.ppf
        if (item.type === 'gap') { ctx.fillStyle = C.gap; ctx.fillRect(x0, row.y + 1, w, row.h - 2); continue }
        // A trimmed edge is not a selected clip: the tile keeps its plain outline, the edge gets the bracket.
        drawClip(ctx, item, x0, row.y, Math.max(1, w), row.h, { posters, compact, selected: selectedClip === item.id || (selectedSet && selectedSet.has(item.id)), hermes: hermesIds && hermesIds.has(item.id), labelled: stats && stats.labelled, tiles: stats && stats.tiles, hermesDrawn: stats && stats.hermes, peaks: soundPeaks, model, view, width, waves: stats && stats.clipWaves, rates: stats && stats.rates })
        if (linkedIds && linkedIds.has(item.id) && w >= 30) { ctx.save(); ctx.strokeStyle = C.text; ctx.lineWidth = 1.5; for (const dx of [4, 9]) { ctx.beginPath(); ctx.arc(x0 + w - 18 + dx, row.y + row.h - 9, 3.2, 0, Math.PI * 2); ctx.stroke() } ctx.restore(); if (stats && stats.links) stats.links.push(item.id) }
        const edge = selectedEdge && selectedEdge.id === item.id ? selectedEdge.edge
          : storyCut !== null && item.end === storyCut ? 'out' : storyCut !== null && item.start === storyCut ? 'in' : null
        if (edge) { drawBracket(ctx, x0, row.y, Math.max(1, w), row.h, edge); if (stats && stats.brackets) stats.brackets.push({ id: item.id, edge }) }
        painted += 1
      }
      // V1 transitions: a bowtie over the cut spanning its frames (Premiere / Resolve draw it so).
      if (row.track.role === 'storyline') for (const t of model.transitions || []) {
        const a = x(t.start), b = x(t.end), cx = x(t.cut)
        if (b < 0 || a > width) continue
        const top = row.y + 3, bot = row.y + row.h - 3
        ctx.save(); ctx.globalAlpha = 0.85; ctx.fillStyle = t.kind === 'dip_white' ? '#e8e8ea' : t.kind === 'dip_black' ? '#050506' : C.scrim
        ctx.beginPath(); ctx.moveTo(a, top); ctx.lineTo(b, bot); ctx.lineTo(b, top); ctx.lineTo(a, bot); ctx.closePath(); ctx.fill()
        ctx.globalAlpha = 1; ctx.strokeStyle = C.sel; ctx.lineWidth = 1; ctx.strokeRect(a + 0.5, top + 0.5, Math.max(1, b - a - 1), bot - top - 1)
        ctx.beginPath(); ctx.moveTo(cx + 0.5, top); ctx.lineTo(cx + 0.5, bot); ctx.stroke(); ctx.restore()
        if (stats && stats.transitions) stats.transitions.push({ id: t.id, kind: t.kind, x0: Math.round(a), x1: Math.round(b) })
      }
      ctx.fillStyle = C.line; ctx.fillRect(0, row.y + row.h - 1, width, 1)
      continue
    }
    if (row.key === 'clipsound') {
      // A1: each V1 clip with sound gets its band at the clip's x (linked: it moves and trims with the clip).
      ctx.fillStyle = C.laneAlt; ctx.fillRect(0, row.y, width, row.h)
      for (const item of row.story.items) {
        if (item.type !== 'clip' || !item.hasAudio || item.still || item.end < view.start || item.start > endFrame) continue
        const x0 = x(item.start), w = Math.max(1, item.duration * view.ppf)
        ctx.globalAlpha = item.enabled ? 1 : 0.45
        ctx.fillStyle = C.scrim; ctx.fillRect(x0, row.y + 2, w, row.h - 4)
        ctx.strokeStyle = C.edge; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, row.y + 2.5, Math.max(0, w - 1), row.h - 5)
        ctx.globalAlpha = 1
        if (!item.offline && w >= CLIP_WAVE_MIN_PX && soundPeaks) {
          const top = row.y + 3, bandH = row.h - 6
          const cols = drawClipWave(ctx, item, x0, top, w, bandH, soundPeaks.get(item.ref), { model, view, width })
          if (stats && stats.clipWaves) stats.clipWaves.push({ id: item.id, x: Math.round(x0), y: Math.round(top), w: Math.round(w), h: bandH, cols, audio: item.audio, word: '' })
        }
      }
      ctx.fillStyle = C.line; ctx.fillRect(0, row.y + row.h - 1, width, 1)
      continue
    }
    if (row.key === 'music') {
      ctx.fillStyle = C.lane; ctx.fillRect(0, row.y, width, row.h)
      const lane = model.music
      if (!lane || lane.empty) continue
      drawSongMarks(ctx, lane, row, music, model, view, x, width, endFrame, true)
      ctx.fillStyle = C.line; ctx.fillRect(0, row.y + row.h - 1, width, 1)
    }
  }
  if (drag) {
    const top = rows.rows[0].h
    // The edge at the end of its media (no more frames): drawn in the danger colour (FCP's red side).
    if (drag.drop !== null && drag.drop !== undefined) { ctx.fillStyle = C.marks; ctx.fillRect(0, drag.drop.y, width, drag.drop.h); ctx.fillStyle = C.marksLine; ctx.fillRect(Math.round(x(drag.drop.frame)) - 1, drag.drop.y, 3, drag.drop.h) }
    if (drag.limit !== null && drag.limit !== undefined) { ctx.fillStyle = C.limit; ctx.fillRect(Math.round(x(drag.limit)) - 2, top, 4, height - top) }
    // While snapped: a 2 px line through every row at the target.
    if (drag.snap !== null && drag.snap !== undefined) { ctx.fillStyle = C.snap; ctx.fillRect(Math.round(x(drag.snap)) - 1, 0, 2, height) }
    // A move on V1: where the clips will land (insert line).
    if (drag.insert !== null && drag.insert !== undefined) { ctx.fillStyle = C.sel; ctx.fillRect(Math.round(x(drag.insert)) - 1, top, 3, height - top) }
    // Marquee: the box being drawn.
    if (drag.box) { ctx.strokeStyle = C.sel; ctx.lineWidth = 1; ctx.strokeRect(drag.box.x + 0.5, drag.box.y + 0.5, drag.box.w, drag.box.h) }
  }
  if (marks && (marks.in !== null || marks.out !== null)) {
    const a = marks.in !== null ? marks.in : 0, b = marks.out !== null ? marks.out + 1 : model.total
    const top = rows.rows[0].h
    ctx.fillStyle = C.marks; ctx.fillRect(x(a), top, (b - a) * view.ppf, height - top)
  }
  return painted
}

// Sections (a bar along the top), beat and downbeat ticks of the song over its row: the M1 lane (with the waveform) or,
// lane w11-cut M-99, the music-role sound track that holds the song (its clip draws its own waveform).
function drawSongMarks(ctx, lane, row, music, model, view, x, width, endFrame, wave) {
  const a = Math.max(0, x(lane.start)), b = Math.min(width, x(lane.end))
  if (b <= a) return
  ctx.save(); ctx.beginPath(); ctx.rect(a, row.y, b - a, row.h); ctx.clip()
  if (wave) { ctx.fillStyle = C.musicBg; ctx.fillRect(a, row.y, b - a, row.h) }
  const songAt = f => (f - lane.start + lane.sourceIn) / model.fps
  const barH = 18
  if (music) {
    // Section bar
    const sections = Array.isArray(music.sections) ? music.sections : []
    ctx.font = '12px "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'middle'
    sections.forEach((s, i) => {
      const t0 = eventSeconds(s)
      if (t0 === null) return
      const next = sections[i + 1]
      const t1 = s && Number.isFinite(Number(s.end_seconds)) ? Number(s.end_seconds) : next ? eventSeconds(next) : (lane.end - lane.start + lane.sourceIn) / model.fps
      const sx = x(lane.start + t0 * model.fps - lane.sourceIn), ex = x(lane.start + t1 * model.fps - lane.sourceIn)
      ctx.fillStyle = C.section; ctx.fillRect(sx, row.y, ex - sx, barH)
      ctx.fillStyle = C.sectionLine; ctx.fillRect(Math.round(sx), row.y, 1, barH)
      const name = typeof s.label === 'string' ? s.label : typeof s.name === 'string' ? s.name : ''
      if (name) { ctx.fillStyle = C.text2; ctx.fillText(fitText(ctx, name, ex - sx - 8), sx + 5, row.y + barH / 2) }
    })
    if (wave) drawLaneWave(ctx, music, songAt(view.start), songAt(endFrame), width, row.y + barH, row.h - barH)
    const tick = (list, color, top, minPx) => {
      const pxPerBeat = list.length > 1 ? view.ppf * model.fps * Math.abs((eventSeconds(list[1]) || 0) - (eventSeconds(list[0]) || 0)) : Infinity
      if (pxPerBeat < minPx) return
      ctx.fillStyle = color
      for (const e of list) { const t = eventSeconds(e); if (t === null) continue; const px = x(lane.start + t * model.fps - lane.sourceIn); if (px >= a - 1 && px <= b + 1) ctx.fillRect(Math.round(px), row.y + top, 1, row.h - top) }
    }
    tick(Array.isArray(music.beats) ? music.beats : [], C.beat, barH + Math.round((row.h - barH) * 0.6), 5)
    tick(Array.isArray(music.downbeats) ? music.downbeats : [], C.downbeat, barH, 3)
  }
  ctx.restore()
}

function drawLaneWave(ctx, music, songStart, songEnd, width, y, h) {
  if (!music.peaks || !music.peaks.length || !music.bucketsPerSecond) return
  ctx.save(); ctx.translate(0, y)
  drawMusicEnvelope(ctx, { peaks: music.peaks, bucketsPerSecond: music.bucketsPerSecond, viewStart: songStart, viewEnd: songEnd, width, height: h, color: C.wave })
  ctx.restore()
}

export { FIT_PAD, LABEL_MIN_PX, TL_COLORS, TL_GROW, TL_HEAD_W, TL_ROWS, drawTimeline, onHermesMarkReady, trackRows }
