// Audio page, Effects: hearing the effects on the timeline. The chain runs on the engine, so the sound is a render, not
// a live process; to feel live, a render starts by itself after each lane or rack edit, and the timeline's Play hears
// the latest one. A hidden voice plays the render locked to the timeline's own <audio> clock (play, pause, seek, loop,
// rate), with the timeline's element muted: the transport keeps its source and state, and a newer render swaps in at
// the same moment without a stop. Original hears the song as it is (A/B).
import { atom } from "@hermes/plugin-sdk";
import { useEffect, useRef } from "../shared/util/react.js";
import { musicAudio } from "../music/transport/music-audio-el.js";

const DRIFT = 0.06  // seconds the voice may run apart from the timeline before it is put back
// What the timeline's Play hears: 'effects' (the latest render) or 'original'.
const $hear = atom('effects')

/** A voice that follows the timeline's <audio>. load(): Promise<Blob | null> for the render to hear; key changes when
 *  a newer render should swap in; on = whether to hear it. */
function useLiveVoice({ key, load, on }) {
  const voice = useRef(null)   // { el, url, key }
  const main = useRef(null)    // the timeline element it follows, and whether it was muted before
  useEffect(() => {
    let live = true
    const drop = v => { if (!v) return; v.el.pause(); v.el.removeAttribute('src'); try { v.el.load() } catch { /* already detached */ } URL.revokeObjectURL(v.url) }
    const releaseMain = () => {
      const m = main.current; main.current = null
      if (m && m.el) { for (const [type, fn] of m.handlers) m.el.removeEventListener(type, fn); m.el.muted = m.wasMuted }
    }
    const release = () => { releaseMain(); drop(voice.current); voice.current = null }
    if (!on || !key) { release(); return () => { live = false } }
    if (voice.current && voice.current.key === key) return () => { live = false }
    void Promise.resolve(load()).then(blob => {
      const el0 = musicAudio.current
      if (!live || !blob || !el0) return
      const url = URL.createObjectURL(blob)
      const el = new Audio(url)
      el.preload = 'auto'
      const sync = () => {
        const m = musicAudio.current, v = voice.current
        if (!m || !v) return
        v.el.playbackRate = m.playbackRate || 1
        if (Math.abs(v.el.currentTime - m.currentTime) > DRIFT) { try { v.el.currentTime = m.currentTime } catch { /* not seekable yet */ } }
        if (m.paused && !v.el.paused) v.el.pause()
        if (!m.paused && v.el.paused) void v.el.play().catch(() => {})
      }
      el.addEventListener('canplay', () => {
        if (!live) { drop({ el, url }); return }
        const old = voice.current
        voice.current = { el, url, key }
        try { el.currentTime = el0.currentTime } catch { /* not seekable yet */ }
        if (!main.current || main.current.el !== el0) {
          releaseMain()
          const handlers = ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'timeupdate', 'ended'].map(type => [type, sync])
          for (const [type, fn] of handlers) el0.addEventListener(type, fn)
          main.current = { el: el0, wasMuted: el0.muted, handlers }
          el0.muted = true
        }
        sync()
        if (old && old.el !== el) drop(old)
      }, { once: true })
    })
    return () => { live = false }
  }, [key, on])
  useEffect(() => () => {
    const m = main.current
    if (m && m.el) { for (const [type, fn] of m.handlers) m.el.removeEventListener(type, fn); m.el.muted = m.wasMuted }
    if (voice.current) { voice.current.el.pause(); URL.revokeObjectURL(voice.current.url) }
    main.current = null; voice.current = null
  }, [])
}

export { $hear, useLiveVoice }
