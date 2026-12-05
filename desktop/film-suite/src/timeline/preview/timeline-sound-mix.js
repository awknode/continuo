// The Timeline's preview sound mix (lane fs-a3): A1-A3, the song lane and the picture clips' own sound
// through ONE Web Audio graph, mixed the way the export mixes (dashboard/timeline_export/render_mix.py):
//   source -> clip GainNode (clip gain, linear fades: gain k/n over the fade) -> track GainNode (track
//   gain; 0 when the track is silent) -> track AnalyserNode (meter) -> master GainNode -> master
//   AnalyserNode -> destination.
// Silent as the export: a muted track is out; when any sound track is solo, only solo tracks sound
// (the song lane and the clip sound are left out too); a muted (disabled) song lane is out.
// The sound comes from /projects/timeline/peaks {sound: true} (FLAC, decoded once per source): the
// desktop's hermes-media:// door is not CORS-enabled, so a stream URL cannot feed Web Audio.
// While the mix plays it is the transport's master clock (frame = start + (ctx time - t0) x fps), so
// the picture follows the sound. renderOffline() runs the same graph in an OfflineAudioContext.
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { keyDbAt, keysOf } from "../view/timeline-volume-keys.js";

const RATE = 48000
const LEAD = 0.06 // s between start() and the first scheduled sample
const SONG = 'M1', CLIPS = 'V'
const buffers = new Map() // project|ref -> Promise<AudioBuffer|null>

const KEY_STEP = 0.25 // frames between gain points when a clip has volume keys (~10 ms at 24 fps)
const dbToLin = db => Math.pow(10, (Number(db) || 0) / 20)
const b64 = text => { const bin = atob(text); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i); return out.buffer }

/** Every sound the mix plays: { key, track, ref, start, end, sourceIn (s), gainDb, fadeIn, fadeOut } in record frames. */
function mixSources(model) {
  if (!model) return { sources: [], tracks: [] }
  const sound = model.tracks.filter(t => t.role === 'sound')
  const solo = sound.some(t => t.solo)
  const out = [], tracks = []
  const fps = model.fps
  for (const t of sound) {
    const audible = !t.mute && (!solo || t.solo)
    tracks.push({ id: t.id, gainDb: t.gainDb, audible })
    for (const c of t.items) {
      if (!c.enabled || c.offline || !c.ref) continue
      out.push({ key: c.id, track: t.id, ref: c.ref, start: c.start, end: c.end, sourceIn: c.sourceIn * c.sourceRate.den / c.sourceRate.num, gainDb: c.gainDb, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
        keys: keysOf(c, fps).map(k => ({ at: k.at, db: k.db })) })
    }
  }
  const m = model.music
  tracks.push({ id: SONG, gainDb: m && !m.empty ? m.gainDb : 0, audible: Boolean(m && !m.empty && m.enabled !== false && !solo) })
  // w11-cut M-99: a song on its music track already plays as that track's clip (one representation, no second voice).
  if (m && !m.empty && !m.onTrack && m.trackSha256) out.push({ key: 'song', track: SONG, ref: m.trackSha256, start: m.start, end: m.end, sourceIn: m.sourceIn / fps, gainDb: 0, fadeIn: 0, fadeOut: 0 })
  tracks.push({ id: CLIPS, gainDb: 0, audible: !solo })
  for (const t of model.tracks) if (t.role !== 'sound' && t.enabled) for (const c of t.items) {
    if (c.type !== 'clip' || !c.enabled || c.offline || c.still || c.audio !== 'on' || !c.ref) continue
    out.push({ key: c.id, track: CLIPS, ref: c.ref, start: c.start, end: c.end, sourceIn: c.sourceIn * c.sourceRate.den / c.sourceRate.num, gainDb: 0, fadeIn: 0, fadeOut: 0 })
  }
  return { sources: out, tracks }
}

/** The clip gain (linear) at record frame f (fractional): clip gain x the linear fade envelope x the volume keys. */
function clipGainAt(s, f) {
  const rel = f - s.start, dur = s.end - s.start
  let env = 1
  if (s.fadeIn && rel < s.fadeIn) env = Math.max(0, rel / s.fadeIn)
  if (s.fadeOut && rel > dur - s.fadeOut) env = Math.min(env, Math.max(0, (dur - rel) / s.fadeOut))
  return dbToLin(s.gainDb + (s.keys && s.keys.length ? keyDbAt(s.keys, f) : 0)) * env
}

/** Build the graph on `ctx` playing record frames from `from`, the first sample at ctx time `t0`. */
function buildGraph(ctx, model, getBuffer, from, t0, { analysers = true } = {}) {
  const fps = model.fps
  const { sources, tracks } = mixSources(model)
  const master = ctx.createGain()
  const masterMeter = analysers ? ctx.createAnalyser() : null
  if (masterMeter) { masterMeter.fftSize = 2048; master.connect(masterMeter); masterMeter.connect(ctx.destination) } else master.connect(ctx.destination)
  const trackNodes = new Map()
  for (const t of tracks) {
    const g = ctx.createGain(); g.gain.value = t.audible ? dbToLin(t.gainDb) : 0
    const meter = analysers ? ctx.createAnalyser() : null
    if (meter) { meter.fftSize = 2048; g.connect(meter); meter.connect(master) } else g.connect(master)
    trackNodes.set(t.id, { gain: g, meter, audible: t.audible })
  }
  const playing = []
  for (const s of sources) {
    if (s.end <= from) continue
    const buffer = getBuffer(s.ref)
    if (!buffer) continue
    const node = ctx.createBufferSource(); node.buffer = buffer
    const g = ctx.createGain()
    const first = Math.max(from, s.start)
    const when = t0 + (first - from) / fps
    const offset = s.sourceIn + (first - s.start) / fps
    const length = (s.end - first) / fps
    if (offset >= buffer.duration) continue
    // Gain automation in context time: the value at the first frame, then linear ramps over the fades.
    const at = f => t0 + (f - from) / fps
    g.gain.setValueAtTime(clipGainAt(s, first), when)
    const fi = s.start + s.fadeIn, fo = s.end - s.fadeOut
    if (s.fadeIn && first < fi && !(s.keys && s.keys.length)) g.gain.linearRampToValueAtTime(clipGainAt(s, fi), at(fi))
    if (s.keys && s.keys.length) {
      // Volume keys (lane fs-duck): dB-linear between keys like the export, so the gain is set every
      // KEY_STEP frames along the clip (fades included); the export's mix is the reference.
      for (let f = Math.ceil(first / KEY_STEP) * KEY_STEP; f < s.end; f += KEY_STEP) g.gain.linearRampToValueAtTime(clipGainAt(s, f), at(f))
      g.gain.linearRampToValueAtTime(clipGainAt(s, s.end), at(s.end))
    } else if (s.fadeOut) { if (first < fo) g.gain.setValueAtTime(clipGainAt(s, fo), at(fo)); g.gain.linearRampToValueAtTime(0, at(s.end)) }
    node.connect(g); g.connect(trackNodes.get(s.track).gain)
    node.start(when, offset, Math.min(length, buffer.duration - offset))
    playing.push(node)
  }
  return { master, masterMeter, trackNodes, playing }
}

class SoundMix {
  constructor() {
    this.ctx = null; this.model = null; this.project = null; this.graph = null
    this.run = null // { from, t0 }
    this.ready = new Map() // project|ref -> decoded stereo AudioBuffer
  }

  /** Mono buffers play on both channels at their own level: upmix mono -> stereo by copying (no -3 dB). */
  static stereo(buffer) {
    if (buffer.numberOfChannels !== 1) return buffer
    const out = new AudioBuffer({ length: buffer.length, numberOfChannels: 2, sampleRate: buffer.sampleRate })
    const d = buffer.getChannelData(0); out.copyToChannel(d, 0); out.copyToChannel(d, 1)
    return out
  }

  setModel(model, project) {
    this.model = model; this.project = project
    if (!this.active) return
    const pid = this.pid()
    for (const s of mixSources(model).sources) {
      const key = pid + '|' + s.ref
      if (!buffers.has(key)) buffers.set(key, this.fetchBuffer(s.ref).catch(() => null))
      void buffers.get(key).then(b => { if (b) this.ready.set(key, b) })
    }
  }

  pid() { const ref = musicProjectRef(this.project); return ref ? ref.project_id : '' }

  async fetchBuffer(ref) {
    const projectRef = musicProjectRef(this.project)
    if (!rest || !projectRef) return null
    const out = await rest('/projects/timeline/peaks', { method: 'POST', body: { project_ref: projectRef, ref, buckets_per_second: 10, sound: true }, timeoutMs: 300_000 })
    if (!out || !out.sound || typeof out.sound.data_base64 !== 'string') return null
    const decoder = new OfflineAudioContext(1, 1, RATE)
    return SoundMix.stereo(await decoder.decodeAudioData(b64(out.sound.data_base64)))
  }

  buffer(ref) { return this.ready.get(this.pid() + '|' + ref) || null }
  /** The mix plays a cut with sound tracks A1-A3 (then the song lane and the clip sound too); a cut
   *  without them keeps the song <audio> as before. */
  get active() { return Boolean(this.model && this.model.tracks.some(t => t.role === 'sound')) }
  /** Every source of the cut decoded (the transport waits for this before the first play, at most 3 s). */
  whenReady() { const pid = this.pid(); return Promise.all(mixSources(this.model).sources.map(s => buffers.get(pid + '|' + s.ref) || Promise.resolve(null))) }

  context() {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE })
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  /** Start at record frame `from` (only forward at x1: other speeds are silent, like the shuttle). */
  start(from, speed) {
    this.stop()
    if (!this.model || speed !== 1 || !this.active) return null
    const ctx = this.context()
    const t0 = ctx.currentTime + LEAD
    this.graph = buildGraph(ctx, this.model, ref => this.buffer(ref), from, t0)
    this.run = { from, t0 }
    return this.run
  }

  /** The record frame the mix is at now (the transport's master clock), or null when not playing. */
  frameNow() {
    if (!this.run || !this.ctx) return null
    // What is heard now left the graph outputLatency ago: the picture shows that frame.
    const t = this.ctx.currentTime - (this.ctx.outputLatency || 0) - this.run.t0
    return this.run.from + Math.max(0, t) * this.model.fps
  }

  stop() {
    if (this.graph) { for (const n of this.graph.playing) { try { n.stop() } catch { /* not started */ } n.disconnect() } this.graph.master.disconnect() }
    this.graph = null; this.run = null
  }

  /** Peak levels (dBFS, -Infinity when silent) of every track meter and the master: { A1, A2, A3, master }. */
  levels() {
    const g = this.graph
    if (!g) return null
    const read = an => { if (!an) return -Infinity; const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); let p = 0; for (const v of d) { const a = Math.abs(v); if (a > p) p = a } return p > 0 ? 20 * Math.log10(p) : -Infinity }
    const out = { master: read(g.masterMeter) }
    for (const [id, n] of g.trackNodes) out[id] = n.audible ? read(n.meter) : -Infinity
    return out
  }

  /** The same graph rendered offline: stereo Float32 channels of record frames [from, to) at 48 kHz. */
  async renderOffline(from, to) {
    const frames = Math.max(1, Math.round((to - from) / this.model.fps * RATE))
    const ctx = new OfflineAudioContext(2, frames, RATE)
    buildGraph(ctx, this.model, ref => this.buffer(ref), from, 0, { analysers: false })
    const out = await ctx.startRendering()
    return [out.getChannelData(0), out.getChannelData(1)]
  }

  destroy() { this.stop(); if (this.ctx) { void this.ctx.close().catch(() => {}); this.ctx = null } }
}

export { SoundMix, buildGraph, clipGainAt, mixSources }
