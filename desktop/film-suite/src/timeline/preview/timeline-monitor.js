// Program monitor (preview option A) and the transport the module's keys drive.
// The engine (timeline-preview.js) owns the media elements; React owns the
// frame box, the playhead state, the marks and the speed readout.
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { editPoints, musicFrames } from "../view/timeline-model.js";
import { clipStreamUrl } from "../view/timeline-source.js";
import { TimelinePreviewEngine } from "./timeline-preview.js";
import { SoundMix } from "./timeline-sound-mix.js";
import { METER_CSS, SoundMeters } from "./timeline-meters.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";

const SPEEDS = [1, 2, 4]

// GEM-043 (lane w19-g2rel): the IN/OUT marks of a cut are kept per project and timeline in plugin storage
// ({ [markKey]: { in, out } }), so Cut and Deliver share them and they survive a page switch, Cut <-> Deliver, a
// plugin reload and a restart (Resolve and Premiere keep IN/OUT with the timeline). No markKey: memory only.
const CUT_MARKS_KEY = 'filmSuite.cut.marks'
const CUT_MARKS_MAX = 50
const NO_MARKS = { in: null, out: null }
const markInt = v => (Number.isInteger(v) && v >= 0 ? v : null)
function marksStored(markKey) {
  if (!markKey) return NO_MARKS
  const all = storageGet(CUT_MARKS_KEY, null)
  const m = all && typeof all === 'object' && !Array.isArray(all) ? all[markKey] : null
  return m && typeof m === 'object' ? { in: markInt(m.in), out: markInt(m.out) } : NO_MARKS
}
function marksStore(markKey, m) {
  if (!markKey) return
  const stored = storageGet(CUT_MARKS_KEY, null)
  const all = { ...(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}) }
  delete all[markKey]
  if (m.in !== null || m.out !== null) all[markKey] = { in: m.in, out: m.out }
  else if (!(stored && markKey in stored)) return
  const keys = Object.keys(all)
  for (const k of keys.slice(0, Math.max(0, keys.length - CUT_MARKS_MAX))) delete all[k]
  storageSet(CUT_MARKS_KEY, all)
}

function useTimelineTransport(model, { visible = true, markKey = '' } = {}) {
  const [frame, setFrame] = useState(0)
  const [speed, setSpeed] = useState(0)
  const [marksState, setMarksState] = useState(() => ({ key: markKey, marks: marksStored(markKey) }))
  // Another project or cut: its own stored marks (read during render, so no frame shows the old cut's marks).
  const marks = marksState.key === markKey ? marksState.marks : marksStored(markKey)
  const setMarks = useCallback(next => setMarksState(cur => {
    const base = cur.key === markKey ? cur.marks : marksStored(markKey)
    const m = typeof next === 'function' ? next(base) : next
    const clean = { in: markInt(m && m.in), out: markInt(m && m.out) }
    marksStore(markKey, clean)
    return { key: markKey, marks: clean }
  }), [markKey])
  const engineRef = useRef(null)
  const last = model ? Math.max(0, model.total - 1) : 0
  const clampF = f => Math.max(0, Math.min(last, Math.round(f)))
  const seek = useCallback(f => { const e = engineRef.current; if (e && e.model) e.seek(clampF(f)); else setFrame(clampF(f)) }, [last])
  const play = s => { const e = engineRef.current; if (e) e.play(s) }
  const pause = () => { const e = engineRef.current; if (e) e.pause() }
  // A hidden module never plays behind another surface.
  useEffect(() => { if (!visible) pause() }, [visible])
  // Without a markKey the marks belong to the shown cut only (memory); with one they are read per cut above.
  useEffect(() => { if (!markKey) setMarks({ in: null, out: null }) }, [model ? model.id : ''])
  const shuttle = dir => {
    const cur = engineRef.current ? engineRef.current.speed : 0
    if (cur && Math.sign(cur) === dir) { const at = SPEEDS.indexOf(Math.abs(cur)); play(dir * SPEEDS[Math.min(SPEEDS.length - 1, at + 1)]) } else play(dir)
  }
  const key = (event, { music } = {}) => {
    if (!model) return false
    const k = event.key
    const now = engineRef.current && engineRef.current.model ? engineRef.current.current : frame
    const step = to => { pause(); seek(to) }
    if (k === ' ' || k === 'Spacebar') { if (engineRef.current && engineRef.current.playing) pause(); else play(1); return true }
    if (k === 'k' || k === 'K') { pause(); return true }
    if (k === 'l' || k === 'L') { shuttle(1); return true }
    if (k === 'j' || k === 'J') { shuttle(-1); return true }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const dir = k === 'ArrowLeft' ? -1 : 1
      if (!event.shiftKey) { step(now + dir); return true }
      // Shift: previous/next beat of the placed song; without a song, one second (P8).
      const beats = music ? musicFrames(model.music, music.beats, model.fps).map(Math.round) : []
      const target = beats.length ? (dir < 0 ? [...beats].reverse().find(b => b < now) : beats.find(b => b > now)) : now + dir * Math.round(model.fps)
      if (target !== undefined) step(target)
      return true
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      const points = editPoints(model).filter(p => p <= last)
      const target = k === 'ArrowUp' ? [...points].reverse().find(p => p < now) : points.find(p => p > now)
      if (target !== undefined) step(target)
      return true
    }
    if (k === 'Home') { step(0); return true }
    // Lane p6-cut (cut decision 13, CUT-028): End goes to the timeline end = the head length (the last item on any
    // track, the song included); markers are not items and never move it.
    if (k === 'End') { step(Math.max(0, Math.min(last, (Number.isFinite(model.length) ? model.length : model.total) - 1))); return true }
    if (k === 'i' || k === 'I') { setMarks(m => ({ in: now, out: m.out !== null && m.out < now ? null : m.out })); return true }
    if (k === 'o' || k === 'O') { setMarks(m => ({ in: m.in !== null && m.in > now ? null : m.in, out: now })); return true }
    return false
  }
  return { frame: Math.min(frame, last), speed, marks, setMarks, seek, key, engineRef, setFrame, setSpeed, play, pause }
}

function TimelineMonitor({ model, transport, posters, musicUrl, label = '', nothing = false, project = null, overlay = null }) {
  const boxRef = useRef(null)
  const stillRef = useRef(posters.urls)
  stillRef.current = posters.urls
  useEffect(() => {
    const engine = new TimelinePreviewEngine(boxRef.current, {
      onFrame: f => { transport.setFrame(f); if (boxRef.current) boxRef.current.dataset.frame = String(f) },
      onPlaying: s => { transport.setSpeed(s); if (boxRef.current) boxRef.current.dataset.speed = String(s) },
      onPresented: () => { if (boxRef.current) boxRef.current.dataset.presented = JSON.stringify(engine.presentedState()) }
    })
    engine.mix = new SoundMix()
    transport.engineRef.current = engine
    // Test and agent-inspection hook: the live engine sits on its own DOM node (never serialised).
    boxRef.current.__timelineEngine = engine
    return () => { engine.destroy(); if (transport.engineRef.current === engine) transport.engineRef.current = null }
  }, [])
  useEffect(() => {
    const engine = transport.engineRef.current
    if (!engine) return
    engine.frame = transport.frame
    engine.mix.setModel(model, project)
    engine.setModel(model, { urlOf: clipStreamUrl, stillOf: clip => stillRef.current.get(clip.ref) || '', musicUrl: musicUrl || '' })
  }, [model, musicUrl, posters.version, project])
  const sound = model.tracks.filter(t => t.role === 'sound')
  const ratio = model.format.width / model.format.height
  // The clip under the playhead is named on the picture (the readout names the selection, D11).
  // Lane w14-cut item 3 (GEM-001, Resolve): nothing under the playhead is a black picture (the transport shows the
  // timecode), never a sentence; data-nothing tells tests and Hermes' readers.
  return jsxs('div', { className: sound.length ? 'tlv-monitor has-meters' : 'tlv-monitor', 'data-testid': 'tl-monitor', 'data-nothing': nothing ? '1' : undefined, children: [
    jsx('div', { ref: boxRef, className: 'tlv-frame', 'data-testid': 'tl-frame', role: 'img', 'aria-label': 'Program monitor', style: { aspectRatio: String(ratio), height: '100%', maxWidth: '100%' }, children: overlay }, 'f'),  // lane w23-subs: the subtitle picture over the frame
    label ? jsx('span', { className: 'tlv-mlabel', 'data-testid': 'tl-monitor-label', title: 'The clip under the playhead', children: label }, 'l') : null,
    sound.length ? jsx(SoundMeters, { engineRef: transport.engineRef, tracks: sound }, 'meters') : null,
    sound.length ? jsx('style', { children: METER_CSS }, 'mcss') : null
  ] })
}

export { TimelineMonitor, useTimelineTransport }
