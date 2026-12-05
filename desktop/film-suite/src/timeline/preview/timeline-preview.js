// Preview option A (TIMELINE-INPUT.md §5): <video> elements per picture
// track that swap at cuts (three: the shown clip and the next two, pre-seeked), one <audio> for the music as the master clock,
// stills held in an <img>, gaps black. Frame-exact seeks use the Shoot
// continuation formula (frame + 0.5) / fps and requestVideoFrameCallback to
// read the frame really presented. Measured in PREVIEW-SPIKE.md: play() on a
// pre-seeked element presents seek + 1 after ~40-55 ms, so the idle element is
// started LEAD_FRAMES before its cut while still hidden.
// Measured on real takes (fs-t2 PLAYBACK.md): with two elements a clip after a short clip
// (8-12 f = 333-500 ms) came 1-3 frames late, because the idle element had only that clip's
// length to load another file, seek and decode (worst: the 48 fps take). A third element
// loads the clip after next, so every clip gets at least two clips' time to get ready.
//
// Imperative on purpose: the React monitor owns the DOM node, this engine owns
// the media elements inside it and never re-renders through React per frame.
import { itemAt, sourceFrameAt } from "../view/timeline-model.js";
import { applyLook, frameLook } from "./timeline-frame-view.js";

const LEAD_FRAMES = 1
const SLOTS = 3
const AHEAD = SLOTS - 1
// While playing, a picture off the clock by more than NUDGE_FRAMES plays a little faster or
// slower until it is back (no visible jump); beyond DRIFT_FRAMES it is re-seeked.
const NUDGE_FRAMES = 0.5
// Proportional: 1 frame off -> 30 % faster/slower, capped at 40 % (back on the clock within ~0.15 s).
const NUDGE_GAIN = 0.3
const NUDGE_MAX = 0.4
const DRIFT_FRAMES = 4

function makeLayer(root, track, z) {
  const layer = document.createElement('div')
  layer.className = 'tlp-layer'
  layer.dataset.track = track.id
  layer.style.zIndex = String(z)
  const slots = Array.from({ length: SLOTS }, (_, n) => {
    const el = document.createElement('video')
    el.muted = true; el.playsInline = true; el.preload = 'auto'
    el.className = 'tlp-media'; el.dataset.slot = String(n); el.style.visibility = 'hidden'
    el.setAttribute('aria-hidden', 'true')
    layer.appendChild(el)
    return { el, clipId: null, url: '', want: null, presented: null, cb: null }
  })
  const img = document.createElement('img')
  img.className = 'tlp-media'; img.alt = ''; img.style.visibility = 'hidden'; img.draggable = false
  layer.appendChild(img)
  const note = document.createElement('div')
  note.className = 'tlp-note'; note.hidden = true
  layer.appendChild(note)
  root.appendChild(layer)
  return { track, layer, slots, img, note, shown: null }
}

class TimelinePreviewEngine {
  constructor(root, { onFrame, onPlaying, onPresented } = {}) {
    this.root = root
    this.onFrame = onFrame || (() => {})
    this.onPlaying = onPlaying || (() => {})
    this.onPresented = onPresented || (() => {})
    this.model = null
    this.layers = []
    this.frame = 0
    this.speed = 0
    this.anchor = { t: 0, f: 0 }
    this.raf = 0
    this.urlOf = () => ''
    this.stillOf = () => ''
    this.audio = document.createElement('audio')
    this.audio.preload = 'auto'
    this.audio.className = 'tlp-audio'
    this.audio.dataset.testid = 'tl-music-audio'
    root.appendChild(this.audio)
    this.musicUrl = ''
    // The sound mix of A1-A3 + song + clip sound (timeline-sound-mix.js), the master clock while it plays.
    this.mix = null
    this._tick = this._tick.bind(this)
  }

  setModel(model, { urlOf, stillOf, musicUrl } = {}) {
    this.model = model
    if (urlOf) this.urlOf = urlOf
    if (stillOf) this.stillOf = stillOf
    // Picture tracks only: sound tracks A1-A3 play through the sound mix (timeline-sound-mix.js).
    const picture = model ? model.tracks.filter(t => t.role !== 'sound') : []
    const ids = picture.map(t => t.id).join('|')
    if (ids !== this.layers.map(l => l.track.id).join('|')) {
      for (const l of this.layers) { for (const s of l.slots) { s.el.removeAttribute('src'); s.el.load() } l.layer.remove() }
      this.layers = picture.map((t, i) => makeLayer(this.root, t, i + 1))
    } else this.layers.forEach((l, i) => { l.track = picture[i] })
    const url = musicUrl || ''
    if (url !== this.musicUrl) { this.musicUrl = url; if (url) this.audio.src = url; else this.audio.removeAttribute('src') }
    this.frame = Math.max(0, Math.min(this.frame, this.lastFrame()))
    this._render(false)
  }

  lastFrame() { return this.model ? Math.max(0, this.model.total - 1) : 0 }
  get playing() { return this.speed !== 0 }
  get current() { return Math.floor(this.frame + 1e-6) }

  seek(frame) {
    this.frame = Math.max(0, Math.min(this.lastFrame(), Math.round(frame)))
    this.anchor = { t: performance.now(), f: this.frame }
    if (this.playing && this._mixOn()) this.mix.start(this.frame, this.speed)
    if (this.playing && this.speed > 0) this._syncAudio(true)
    this._render(this.playing && this._rolling())
    this.onFrame(this.current)
  }

  _mixOn() { return Boolean(this.mix && this.mix.active) }
  // GEM-093: the mix's first sample is heard LEAD + outputLatency after start(); until then its clock holds the start
  // frame. The pictures wait too and start LEAD_FRAMES early (as _preroll does at a cut): started at play() they ran
  // 2-3 frames ahead of the mix and, under CPU load, the nudge took the first second to pull them back.
  _rolling() {
    if (!(this.speed > 0)) return false
    const m = this.mix, run = m && this._mixOn() && this.speed === 1 ? m.run : null
    if (!run || !m.ctx) return true
    return (run.t0 + (m.ctx.outputLatency || 0) - m.ctx.currentTime) * this.model.fps <= LEAD_FRAMES
  }

  play(speed = 1) {
    if (!this.model || !this.model.total) return
    if (this.current >= this.lastFrame() && speed > 0) this.frame = 0
    this.speed = speed
    this.anchor = { t: performance.now(), f: this.frame }
    if (this._mixOn()) this.mix.start(this.frame, speed)
    this._syncAudio(true)
    this._render(this._rolling())
    this.onPlaying(this.speed)
    if (!this.raf) this.raf = requestAnimationFrame(this._tick)
  }

  pause() {
    if (!this.speed) return
    this.speed = 0
    this.frame = this.current
    this.audio.pause()
    if (this.mix) this.mix.stop()
    for (const l of this.layers) for (const s of l.slots) s.el.pause()
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this._render(false)
    this.onPlaying(0)
    this.onFrame(this.current)
  }

  destroy() {
    this.pause()
    for (const l of this.layers) { for (const s of l.slots) { s.el.removeAttribute('src'); s.el.load() } l.layer.remove() }
    this.layers = []
    this.audio.removeAttribute('src'); this.audio.remove()
    if (this.mix) this.mix.destroy()
  }

  // -- clock --------------------------------------------------------------
  _musicRange() {
    const m = this.model && this.model.music
    // With the sound mix the song plays inside it (one graph); the <audio> stays quiet.
    return m && !m.empty && this.musicUrl && m.enabled && !this._mixOn() ? m : null
  }
  // The song becomes the master clock once its time really advances (play() has a start-up
  // latency during which currentTime stands still); until then the wall clock runs, and the
  // song is put on the wall clock once when it starts, so the playhead never steps back.
  _audioMaster(now) {
    const m = this._musicRange()
    const a = this.audio
    if (!(m && this.speed > 0 && !a.paused && a.readyState >= 2 && !a.seeking)) { this._audioRun = null; return false }
    const t = a.currentTime
    if (!this._audioRun) { this._audioRun = { t, locked: false }; return false }
    if (!this._audioRun.locked) {
      if (t === this._audioRun.t) return false
      this._audioRun.locked = true
      const wall = this.anchor.f + ((now - this.anchor.t) / 1000) * this.model.fps * this.speed
      const want = (wall - m.start + m.sourceIn) / this.model.fps
      if (Math.abs(t - want) * this.model.fps > 1) { a.currentTime = want; this._audioRun = null; return false }
    }
    return true
  }
  _syncAudio(force) {
    const m = this._musicRange()
    if (!m) { if (!this.audio.paused) this.audio.pause(); return }
    const inside = this.speed > 0 && this.frame >= m.start && this.frame < m.end
    if (!inside) { if (!this.audio.paused) this.audio.pause(); return }
    const want = (this.frame - m.start + m.sourceIn) / this.model.fps
    if (force || Math.abs(this.audio.currentTime - want) > DRIFT_FRAMES / this.model.fps) { this.audio.currentTime = want; this._audioRun = null }
    this.audio.playbackRate = this.speed
    if (this.audio.paused) { const p = this.audio.play(); if (p && p.catch) p.catch(() => {}) }
  }
  _clock(now) {
    const mixed = this._mixOn() && this.speed === 1 ? this.mix.frameNow() : null
    if (mixed !== null) { this.anchor = { t: now, f: mixed }; return mixed }
    if (this._audioMaster(now)) {
      const m = this.model.music
      const f = m.start + this.audio.currentTime * this.model.fps - m.sourceIn
      this.anchor = { t: now, f }
      return f
    }
    // Lane w45-s12 item 2: a rAF timestamp is the frame's start and can lie before the anchor play() or seek() took with
    // performance.now(); counted as negative time it read a frame before the anchor and the first tick paused playback
    // at frame 0 (more often the busier the machine). Time before the anchor is no time played.
    return this.anchor.f + (Math.max(0, now - this.anchor.t) / 1000) * this.model.fps * this.speed
  }
  _tick(now) {
    this.raf = 0
    if (!this.speed || !this.model) return
    let f = this._clock(now)
    if (f >= this.model.total || f < 0) {
      this.frame = f < 0 ? 0 : this.lastFrame()
      this.pause()
      return
    }
    const before = this.current
    this.frame = f
    if (this.speed > 0) this._syncAudio(false)
    this._render(this._rolling())
    if (this.current !== before) this.onFrame(this.current)
    this.raf = requestAnimationFrame(this._tick)
  }

  // -- pictures -----------------------------------------------------------
  _render(playing) {
    if (!this.model) return
    const frame = this.current
    for (const l of this.layers) this._renderLayer(l, frame, playing)
  }

  // The cut's fit (lane w46-d: the viewer follows Fit · Fill · Stretch like the export).
  _fit() { return (this.model && this.model.format && this.model.format.fit) || 'fit' }

  _nextClip(track, after) {
    for (const item of track.items) if (item.type === 'clip' && item.start >= after) return item
    return null
  }

  // The element that holds `clip` (or a free one for it). `keep` = elements reserved for other clips.
  _slotFor(l, clip, url, keep) {
    let slot = l.slots.find(s => s.clipId === clip.id && s.url === url)
    if (slot) return slot
    const busy = new Set([].concat(keep || []).filter(Boolean))
    slot = l.slots.find(s => !busy.has(s) && s.el.style.visibility === 'hidden') || l.slots.find(s => !busy.has(s)) || l.slots[0]
    slot.clipId = clip.id
    slot.want = null
    slot.presented = null
    if (slot.url !== url) { slot.url = url; slot.el.src = url }
    slot.el.dataset.clip = clip.id
    return slot
  }

  _seekSlot(slot, clip, sourceFrame) {
    if (slot.want === sourceFrame && !slot.el.seeking) return
    const fps = clip.sourceRate.num / clip.sourceRate.den
    slot.want = sourceFrame
    slot.el.currentTime = (sourceFrame + 0.5) / fps
    if (typeof slot.el.requestVideoFrameCallback === 'function') {
      if (slot.cb !== null && typeof slot.el.cancelVideoFrameCallback === 'function') slot.el.cancelVideoFrameCallback(slot.cb)
      const el = slot.el, id = clip.id
      slot.cb = el.requestVideoFrameCallback((_n, meta) => {
        slot.cb = null
        if (slot.clipId !== id) return
        const presented = Math.round(Number(meta && meta.mediaTime) * fps - 1e-6)
        slot.presented = Number.isFinite(presented) ? presented : null
        el.dataset.presented = String(slot.presented)
        this.onPresented()
      })
    }
  }

  _hideAll(l, keep) {
    for (const s of l.slots) if (s !== keep) { s.el.style.visibility = 'hidden'; s.el.dataset.shown = '' }
    if (keep !== l.img) { l.img.style.visibility = 'hidden'; l.img.dataset.shown = '' }
  }

  _renderLayer(l, frame, playing) {
    const item = itemAt(l.track, frame)
    const clip = item && item.type === 'clip' && item.enabled ? item : null
    l.layer.dataset.clip = clip ? clip.id : ''
    if (!clip || !l.track.enabled) {
      this._hideAll(l, null); l.note.hidden = true
      for (const s of l.slots) if (!s.el.paused) s.el.pause()
      this._preroll(l, frame, playing, null)
      return
    }
    const url = clip.offline || clip.still ? '' : this.urlOf(clip)
    if (clip.offline || (!clip.still && !url)) {
      this._hideAll(l, null)
      l.note.hidden = false
      l.note.textContent = clip.offline ? `${clip.label} · Offline` : `${clip.label} · not playable here`
      for (const s of l.slots) if (!s.el.paused) s.el.pause()
      this._preroll(l, frame, playing, null)
      return
    }
    l.note.hidden = true
    if (clip.still) {
      const src = this.stillOf(clip)
      if (src && l.img.getAttribute('src') !== src) l.img.src = src
      this._hideAll(l, l.img)
      l.img.style.visibility = src ? 'visible' : 'hidden'; l.img.dataset.shown = src ? '1' : ''
      l.img.dataset.clip = clip.id
      applyLook(l.img, frameLook(clip, frame, this._fit()))
      for (const s of l.slots) if (!s.el.paused) s.el.pause()
      this._preroll(l, frame, playing, null)
      return
    }
    const slot = this._slotFor(l, clip, url, [])
    const sf = sourceFrameAt(clip, frame, this.model.rate)
    const fps = clip.sourceRate.num / clip.sourceRate.den
    if (playing && !clip.retime) {
      // The exact clock position inside the clip (fractional), not the floored frame. No +0.5
      // here: that bias centres a paused seek inside its frame; while playing it would run the
      // picture half a frame ahead of the clock.
      const want = (sourceFrameAt(clip, frame, this.model.rate) + (this.frame - frame)) / fps
      if (slot.el.paused) { slot.el.playbackRate = this.speed; slot.el.currentTime = want; slot.want = sf; const p = slot.el.play(); if (p && p.catch) p.catch(() => {}) }
      else {
        const off = (slot.el.currentTime - want) * fps * Math.sign(this.speed)
        if (Math.abs(off) > DRIFT_FRAMES) { slot.el.currentTime = want; slot.want = sf; slot.el.playbackRate = this.speed }
        else slot.el.playbackRate = this.speed * (Math.abs(off) <= NUDGE_FRAMES ? 1 : 1 - Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, off * NUDGE_GAIN)))
      }
    } else {
      if (!slot.el.paused) slot.el.pause()
      this._seekSlot(slot, clip, sf)
    }
    slot.el.style.visibility = 'visible'; slot.el.dataset.shown = '1'
    applyLook(slot.el, frameLook(clip, frame, this._fit()))
    this._hideAll(l, slot)
    this._preroll(l, frame, playing, slot)
  }

  /** The upcoming playable clips of a track after `frame`, at most `count`. */
  _upcoming(track, frame, count) {
    const current = itemAt(track, frame)
    const out = []
    let after = current ? current.end : frame + 1
    while (out.length < count) {
      const next = this._nextClip(track, after)
      if (!next) break
      after = next.end
      if (next.offline || next.still || !next.enabled || !this.urlOf(next)) continue
      out.push(next)
    }
    return out
  }

  /** Idle elements load and pre-seek the next AHEAD clips; while playing the next one starts LEAD_FRAMES early, hidden. */
  _preroll(l, frame, playing, active) {
    const upcoming = this._upcoming(l.track, frame, AHEAD)
    const held = [active]
    upcoming.forEach((next, k) => {
      const slot = this._slotFor(l, next, this.urlOf(next), held)
      if (slot === active || held.includes(slot)) return
      held.push(slot)
      // The first frame presented after play() is the seeked frame + 1 (PREVIEW-SPIKE.md), so while
      // playing the next element waits LEAD_FRAMES before its in point and starts LEAD_FRAMES early.
      const lead = playing && this.speed > 0 && next.sourceIn >= LEAD_FRAMES ? LEAD_FRAMES : 0
      if (k === 0 && lead && frame >= next.start - lead) {
        slot.el.playbackRate = this.speed
        if (slot.el.paused) { const p = slot.el.play(); if (p && p.catch) p.catch(() => {}) }
        return
      }
      if (!slot.el.paused) slot.el.pause()
      this._seekSlot(slot, next, next.sourceIn - lead)
    })
  }

  /** Per track: { clip, sourceFrame (requested), presented (rVFC), element } for readouts and checks. */
  presentedState() {
    return this.layers.map(l => {
      const slot = l.slots.find(s => s.el.dataset.shown === '1') || null
      return { track: l.track.id, clip: l.layer.dataset.clip || null, want: slot ? slot.want : null, presented: slot ? slot.presented : null, still: l.img.dataset.shown === '1' }
    })
  }
}

export { DRIFT_FRAMES, LEAD_FRAMES, SLOTS, TimelinePreviewEngine }
