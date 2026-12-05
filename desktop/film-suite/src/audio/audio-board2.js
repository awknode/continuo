// Lane w25-audio2 (Audio board 2, AUD-067, approved; DESIGN.md Time view "Audio board 2"): the work surface
// rules the board added, kept out of music-bridge-snapshot.js (source-size cap).
//   Waveform  fills the free height of the lane area (>= 220 px), never an empty band under the lanes (Audition / RX:
//             the editor IS the waveform); peaks scaled to the song's loudest point (Audition / RX vertical scale).
//   Grid      bar lines stand where the Bars lane numbers stand (Logic thins its grid with the ruler), so a whole song
//             never reads as a barcode.
import { useEffect, useRef, useState } from "../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

const AUDIO_PEAK_FILL = 0.94          // the loudest point of the song reaches 94 % of the lane height
const peakGainCache = new WeakMap()

/** 1 / the song's loudest absolute peak (1 when silent or unknown): the gain that puts the loudest point at the lane's edge. */
function audioPeakGain(peaks) {
  if (!Array.isArray(peaks) || !peaks.length) return 1
  if (peakGainCache.has(peaks)) return peakGainCache.get(peaks)
  let top = 0
  for (const p of peaks) {
    const a = Array.isArray(p) ? Math.max(Math.abs(Number(p[0]) || 0), Math.abs(Number(p[1]) || 0)) : Math.abs(Number(p) || 0)
    if (a > top) top = a
  }
  const gain = top > 1e-4 ? 1 / Math.min(1, top) : 1
  peakGainCache.set(peaks, gain)
  return gain
}

/** The element's own height in px (at least `min`), followed with a ResizeObserver: the waveform canvas draws at the height
 * the lane area gives it. `on` false: always `min`. */
function useFillHeight(ref, min, on = true) {
  const [h, setH] = useState(min)
  useEffect(() => {
    const el = ref.current
    if (!on || !el || typeof ResizeObserver !== 'function') { setH(min); return undefined }
    const measure = () => setH(Math.max(min, Math.round(el.clientHeight || 0)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, min, on])
  return on ? h : min
}

// Items 2 and 3 (board 2 additions; Logic's LCD shows Bar.Beat beside the time, its bar ruler counts from bar 1 and a
// count-in before it is never a negative bar; Resolve Fairlight's meter sits beside the transport).

/** Bar starts counted from Bar 1 (the same rule as the Bars lane numbers, audioBarNumbers): with `barOne` the count starts
 * at the first downbeat on it (1 ms), else bar 1 is drawn AT the anchor and a downbeat closer than half a bar after it is
 * not a bar of its own. Returns { bars: [t...], pickup: [t...] } (pickup = downbeats before Bar 1). */
function audioBarsFrom(times, barOne = null) {
  const list = (times || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  if (barOne === null || barOne === undefined || !Number.isFinite(Number(barOne))) return { bars: list, pickup: [] }
  const one = Number(barOne)
  const gaps = list.slice(1).map((t, i) => t - list[i]).filter(g => g > 1e-6).sort((a, b) => a - b)
  const half = gaps.length ? gaps[Math.floor(gaps.length / 2)] / 2 : 0
  const after = list.filter(t => t >= one - 1e-3)
  const bars = after.length && Math.abs(after[0] - one) <= 1e-3 ? after : [one, ...after.filter(t => t - one >= half)]
  return { bars, pickup: list.filter(t => t < one - 1e-3) }
}

/** "Bar.Beat" at time t ("12.3"); "–" before Bar 1 (a pickup is never bar 0 or a negative bar) or without bars. */
function audioBarBeat(t, bars, beatsPerBar = 4) {
  const time = Number(t)
  if (!Array.isArray(bars) || !bars.length || !Number.isFinite(time) || time < bars[0] - 1e-6) return '–'
  let i = 0
  while (i + 1 < bars.length && bars[i + 1] <= time + 1e-6) i += 1
  const len = i + 1 < bars.length ? bars[i + 1] - bars[i] : i > 0 ? bars[i] - bars[i - 1] : 0
  const bpb = Number.isInteger(beatsPerBar) && beatsPerBar > 0 ? beatsPerBar : 4
  const beat = len > 0 ? Math.min(bpb, Math.floor(((time - bars[i]) / len) * bpb + 1e-6) + 1) : 1
  return `${i + 1}.${beat}`
}

/** The bar a time lies in (1-based, counted from Bar 1); null before Bar 1. */
function audioBarAt(t, bars) {
  const s = audioBarBeat(t, bars)
  return s === '–' ? null : Number(s.split('.')[0])
}

// Sections as Logic's Arrangement track: a kind that repeats is numbered (Verse 1, Verse 2), each kind keeps one hue from
// the theme palette (sound cyan, markers yellow and Hermes purple stay theirs).
const AUDIO_PART_HUES = ['--ui-blue', '--ui-green', '--ui-orange', '--ui-red']
function audioPartsNumbered(parts) {
  const list = Array.isArray(parts) ? parts : []
  const kindOf = p => String(p.label || '').trim().toLowerCase().replace(/\s+\d+$/, '')
  const total = {}, seen = {}, hue = {}
  list.forEach(p => { const k = kindOf(p); total[k] = (total[k] || 0) + 1; if (!(k in hue)) hue[k] = Object.keys(hue).length })
  return list.map(p => { const k = kindOf(p); seen[k] = (seen[k] || 0) + 1
    return { ...p, kind: k, n: seen[k], name: total[k] > 1 && !/\s\d+$/.test(p.label) ? `${p.label} ${seen[k]}` : p.label, hue: AUDIO_PART_HUES[hue[k] % AUDIO_PART_HUES.length] } })
}

/** The file's level at t (0..1, the peak envelope's half range over +-25 ms, scaled by the song's peak gain). */
function audioLevelAt(peaks, rate, t, gain = 1) {
  if (!Array.isArray(peaks) || !peaks.length || !(rate > 0) || !Number.isFinite(Number(t))) return 0
  const a = Math.max(0, Math.floor((t - 0.025) * rate)), b = Math.min(peaks.length - 1, Math.ceil((t + 0.025) * rate))
  let top = 0
  for (let i = a; i <= b; i += 1) { const p = peaks[i]; const v = Array.isArray(p) ? (Math.abs(Number(p[1]) || 0) + Math.abs(Number(p[0]) || 0)) / 2 : Math.abs(Number(p) || 0); if (v > top) top = v }
  return Math.max(0, Math.min(1, top * gain))
}

/** The transport's level meter (Resolve Fairlight: beside the transport): a neutral bar with a peak-hold tick; empty while
 * stopped. Level in dBFS-like scale: 0..1 linear drawn on a -48..0 dB ramp. */
function AudioLevelMeter({ level = 0, playing = false }) {
  const hold = useRef({ v: 0, at: 0 })
  const db = v => (v > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(v) + 48) / 48)) : 0)
  const now = Date.now()
  const shown = playing ? db(level) : 0
  if (!playing) hold.current = { v: 0, at: 0 }
  else if (shown >= hold.current.v || now - hold.current.at > 1200) hold.current = { v: shown, at: now }
  const pct = Math.round(shown * 1000) / 10, peak = Math.round(hold.current.v * 1000) / 10
  return jsxs('span', { className: 'aud-meter', role: 'meter', 'aria-label': 'Level', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'data-testid': 'aud-meter', 'data-level': pct, 'data-playing': playing ? 'true' : 'false', title: 'Level (peak of the file at the playhead)', children: [
    jsx('i', { className: 'aud-meter-f', style: { width: `${pct}%` } }, 'f'),
    playing && peak > 0 ? jsx('i', { className: 'aud-meter-p', style: { left: `${peak}%` } }, 'p') : null
  ] })
}

// >= 900 px: the waveform stage takes every px the other lanes leave (never below its 220 px); the song map rows keep
// their own height and scroll when they do not fit. Below 900 px the module scrolls and the waveform keeps 220 px.
const AUDIO_BOARD2_CSS = `
.mpro.is-audio .mpro-wave{height:var(--aud-wave-h,13.75rem)}
.aud-meter{position:relative;flex:none;width:4rem;height:.375rem;border-radius:var(--fw-r0,2px);background:var(--fw-track,var(--fw-line));overflow:hidden}
.aud-meter-f{position:absolute;left:0;top:0;bottom:0;background:var(--fw-t2,var(--ui-text-secondary))}
.aud-meter-p{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--fw-t1,var(--ui-text-primary))}
.mpro.is-audio .atl .tlt-tc{display:inline-flex;align-items:center;gap:12px}
/* A narrow transport (Logic's compact LCD): the meter becomes a 3 px strip under timecode and Bar.Beat and takes no width
   of its own, so IN · OUT · Length keep their room (AUD-075). */
@container atl (max-width: 1000px){.mpro.is-audio .atl .tlt-tc{gap:2px 6px;flex-wrap:wrap;align-content:center}.mpro.is-audio .atl .aud-meter{flex:1 0 100%;width:auto;height:.1875rem}}
.mpro.is-audio .atl .aud-bb{font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums;color:var(--fw-t2,var(--ui-text-secondary));min-width:4.5ch}
.mpro.is-audio .mpro-sec.aud-sec{border-left:1px solid color-mix(in srgb,var(--aud-hue) 55%,transparent);background:color-mix(in srgb,var(--aud-hue) 18%,transparent);color:var(--fw-t1,var(--ui-text-primary))}
.mpro.is-audio .mpro-sec.aud-sec:hover{background:color-mix(in srgb,var(--aud-hue) 28%,transparent)}
.aud-pickup{position:absolute;top:0;bottom:0;left:0;pointer-events:none;z-index:1;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--ui-base,#888) 10%,transparent) 0 4px,transparent 4px 8px)}
.mmk-row.has-bar{grid-template-columns:minmax(0,1fr) 3.5ch 68px}
.mmk-row>.mmk-b{color:var(--fw-t2);text-align:right}
@container fim (min-width: 900px){
.mpro.is-audio .mpro-tl>.mpro-stage{flex:1 0 auto;display:flex;flex-direction:column;min-height:var(--aud-wave-h,13.75rem)}
.mpro.is-audio .mpro-stage>.mpro-wave{flex:1 1 auto;height:auto;min-height:var(--aud-wave-h,13.75rem)}
.mpro.is-audio .mpro-tl>.smap{flex:0 1 auto;min-height:0}
.mpro.is-audio .mpro-tl .smap-rows{flex:0 1 auto;background:none}
}
/* Item 4 (DESIGN.md Inspector footer; board 2: Use in Cut pinned under the inspector body at every height): below 900 px
   the module scrolls and the inspector sits under the lanes; its footer sticks to the bottom of the visible pane. */
@container fim (max-width: 899px){
.fim.fmu .aei.mpro-aside{overflow:visible}
.fim.fmu{scroll-padding-bottom:calc(var(--aud-foot-h,0px) + 4px)} /* w26-gatefix: the sticky footer's height (audio-edit-inspector.js useFootClearance) */
.fim.fmu .aei .fw-insp-f{position:sticky;bottom:0;z-index:7;background:var(--fw-s2,var(--ui-bg-elevated,var(--ui-bg-chrome)));border-top:1px solid var(--fw-line)}
}
`

export { AUDIO_BOARD2_CSS, AUDIO_PART_HUES, AUDIO_PEAK_FILL, AudioLevelMeter, audioBarAt, audioBarBeat, audioBarsFrom, audioLevelAt, audioPartsNumbered, audioPeakGain, useFillHeight }
