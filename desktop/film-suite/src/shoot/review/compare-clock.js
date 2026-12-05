// Take A/B (lane w5-review item 1): one clock for two <video> elements. Slot A is the master while it
// plays; slot B follows it (a playback-rate nudge for small drift, a seek for large drift), so the two
// presented frames stay within one frame while playing. Paused, both are seeked to the same frame and
// the clock waits until both have presented it (frame-exact while stepping). Loop IN-OUT is applied on
// the master's frame callback: at OUT both pause, seek to IN and start again together. The sound is ONE
// source (the shot's sound file, else slot A's own sound); both pictures are always muted when a sound
// file is given, so switching A|B never switches the sound.

const DRIFT_NUDGE = 0.35 // frames: from here B's playback rate is nudged
const DRIFT_SEEK = 2 // frames: from here B is seeked to A
const NUDGE = 0.08 // playback-rate offset of the nudge

const frameTime = (frame, fps) => (Math.max(0, frame) + 0.5) / fps
const timeFrame = (time, fps) => Math.max(0, Math.floor(time * fps + 1e-6))

class CompareClock {
  constructor({ fps, onFrame, onPlaying }) {
    this.fps = fps > 0 ? fps : 24
    this.a = null; this.b = null; this.sound = null
    this.frame = 0; this.playing = false; this.loop = false
    this.marks = { in: null, out: null }
    this.onFrame = onFrame || (() => {}); this.onPlaying = onPlaying || (() => {})
    this.raf = 0; this.token = 0; this.wrapping = false
  }

  attach(a, b, sound) {
    this.a = a; this.b = b; this.sound = sound && typeof sound.play === 'function' ? sound : null
    for (const v of [a, b]) if (v) { v.loop = false; v.preload = 'auto'; v.playsInline = true }
    if (b) b.muted = true
    if (a) a.muted = Boolean(this.sound)
  }

  get total() {
    const d = [this.a, this.b].map(v => (v && Number.isFinite(v.duration) ? v.duration : 0)).filter(Boolean)
    return d.length ? Math.max(1, Math.floor(Math.min(...d) * this.fps + 1e-6)) : 0
  }

  range() {
    const last = Math.max(0, this.total - 1)
    const lo = this.marks.in !== null ? Math.min(this.marks.in, last) : 0
    const hi = this.marks.out !== null ? Math.min(this.marks.out, last) : last
    return hi > lo ? [lo, hi] : [0, last]
  }

  async seek(frame, { wrap = false } = {}) {
    const last = Math.max(0, this.total - 1)
    const f = Math.max(0, Math.min(last || 0, Math.round(frame)))
    const token = ++this.token
    const wrapping = this.wrapping
    this.pause()
    if (wrap) this.wrapping = wrapping
    this.frame = f
    const t = frameTime(f, this.fps)
    await Promise.all([this.a, this.b].map(v => seekTo(v, t)))
    if (this.sound) this.sound.currentTime = f / this.fps
    if (token === this.token) this.onFrame(f)
    return f
  }

  step(dir) { return this.seek(this.frame + dir) }

  async play() {
    if (this.playing || !this.a || !this.b) return
    const [lo, hi] = this.range()
    if (this.frame >= hi || this.frame < lo) await this.seek(lo)
    else await this.seek(this.frame)
    this.playing = true
    this.onPlaying(true)
    this.a.playbackRate = 1; this.b.playbackRate = 1
    await Promise.all([this.a.play(), this.b.play(), this.sound ? this.sound.play() : null].map(p => (p && p.catch ? p.catch(() => {}) : p)))
    this.follow()
  }

  pause() {
    const was = this.playing || this.wrapping
    this.wrapping = false
    this.playing = false
    cancelAnimationFrame(this.raf)
    for (const v of [this.a, this.b, this.sound]) if (v && !v.paused) v.pause()
    if (this.a && this.b) { this.a.playbackRate = 1; this.b.playbackRate = 1 }
    if (was) { this.frame = timeFrame(this.a ? this.a.currentTime : 0, this.fps); this.onPlaying(false); this.onFrame(this.frame) }
  }

  toggle() { if (this.playing) this.pause(); else void this.play() }

  follow() {
    const tick = () => {
      if (!this.playing) return
      const a = this.a, b = this.b
      const fa = a.currentTime * this.fps
      const [lo, hi] = this.range()
      if (timeFrame(a.currentTime, this.fps) >= hi || a.ended) {
        // A pause (or any seek) during the wrap cancels it: the wrap only resumes if nothing else happened.
        if (this.loop) { this.playing = false; this.wrapping = true; void this.seek(lo, { wrap: true }).then(() => { if (this.wrapping) { this.wrapping = false; return this.play() } }); return }
        this.pause(); void this.seek(hi); return
      }
      const drift = fa - b.currentTime * this.fps
      if (Math.abs(drift) >= DRIFT_SEEK && !b.seeking) b.currentTime = a.currentTime
      else if (Math.abs(drift) >= DRIFT_NUDGE) b.playbackRate = 1 + Math.sign(drift) * NUDGE
      else if (b.playbackRate !== 1) b.playbackRate = 1
      if (this.sound && Math.abs(this.sound.currentTime - a.currentTime) > 0.08) this.sound.currentTime = a.currentTime
      const f = timeFrame(a.currentTime, this.fps)
      if (f !== this.frame) { this.frame = f; this.onFrame(f) }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  setMark(which) {
    const f = this.frame
    if (which === 'in') this.marks = { in: f, out: this.marks.out !== null && this.marks.out <= f ? null : this.marks.out }
    else this.marks = { in: this.marks.in !== null && this.marks.in >= f ? null : this.marks.in, out: f }
    return this.marks
  }

  clearMarks() { this.marks = { in: null, out: null }; return this.marks }

  destroy() { this.pause(); this.a = null; this.b = null; this.sound = null }
}

/** Seek one element and resolve when the new frame is presented (seeked + a decoded frame). */
function seekTo(video, time) {
  if (!video) return Promise.resolve()
  return new Promise(resolve => {
    let done = false
    const finish = () => { if (done) return; done = true; clearTimeout(timer); video.removeEventListener('seeked', onSeeked); resolve() }
    const onSeeked = () => {
      if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(() => finish())
      setTimeout(finish, 120)
    }
    const timer = setTimeout(finish, 3000)
    video.addEventListener('seeked', onSeeked)
    try { video.currentTime = time } catch { finish() }
    if (Math.abs(video.currentTime - time) < 1e-4 && !video.seeking && video.readyState >= 2) onSeeked()
  })
}

export { CompareClock, frameTime, timeFrame };
