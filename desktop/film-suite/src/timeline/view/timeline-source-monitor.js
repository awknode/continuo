// Source monitor (lane fs-t4 item 3): a clip opened in Media's pick-for-the-cut mode (double-click,
// Enter, or the tile's large view) plays here with its own transport before it goes in, like the
// source monitor of Premiere / Resolve. Keys while it has focus or the large view is open:
//   Space play/pause · J K L reverse / pause / forward (again = faster) · , . one frame back / forward
//   I / O set IN / OUT at the current frame · Alt+X clears both · Enter adds (only IN-OUT when set).
// K here is pause (the NLE meaning), not Keep: Keep stays on its button in the large view.
// Insert / overwrite on , . (Premiere) is not used: , . already step frames in the large view.
// "Add to cut" sends only IN-OUT (source frames at the clip's rate, OUT inclusive); with the Timeline's
// playhead inside the cut the artist picks "Append" (end of V1) or "Insert at playhead".
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { INOUT_CSS, InoutRange } from "../../shared/inout/inout-range.js";
import { SEL } from "./sel-look.js";

import { rateOfFps } from "./timeline-rate.js";

const SPEEDS = [1, 2, 4]
const fpsOf = rate => rate.num / rate.den

/** "00:00:01:06": a source frame as HH:MM:SS:FF at the clip's own (rounded) rate, the NLE form. */
function sourceTime(frame, rate) {
  const base = Math.max(1, Math.round(fpsOf(rate)))
  const f = Math.max(0, Math.round(frame)), ff = f % base, s = Math.floor(f / base)
  const two = n => String(n).padStart(2, '0')
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(ff)}`
}

/**
 * The monitor. `source` is the cut source ({ kind, ref | path, label }); `clip` the playable path ('' =
 * nothing to play here: the whole clip can still go in). `place` is the Timeline's place (cutPlace);
 * `onAdd(sources, { where })` adds. `keyRef` receives the key handler (the large view calls it first).
 */
// `src` (lane w3-cut): a ready stream URL (the Cut's own Source side, Match frame) instead of a path; `at`
// the source frame it opens on (Match frame: the frame the cut shows).
// `rate` (lane p12-cut, GEM-045): the clip's exact rational from probe ({ num, den }); wins over the float `fps`.
function SourceMonitor({ source, clip, src = '', at = 0, fps, rate: exact = null, frames: knownFrames, poster, still = false, place, onAdd, keyRef, onError }) {
  // w39-p2-detail2 (capture item 1): a still is a picture, never a <video> of a PNG (that drew a black viewer).
  const picture = Boolean(still) || (source && source.kind === 'image') || /\.(png|jpe?g|webp|gif|bmp|tiff?)(\?|$)/i.test(String(clip || ''))
  const stillUrl = picture ? (poster || src || (clip ? mediaStreamUrl(clip) : '')) : ''
  const rate = exact && Number.isInteger(exact.num) && Number.isInteger(exact.den) && exact.num > 0 && exact.den > 0 ? { num: exact.num, den: exact.den } : rateOfFps(fps)
  const videoRef = useRef(null)
  const [frame, setFrameState] = useState(0)
  // The frame the keys act on: the element's clock while playing, else the last frame set here
  // (an element without data yet has no reliable currentTime).
  const frameRef = useRef(0)
  const setFrame = f => { frameRef.current = f; setFrameState(f) }
  const [total, setTotal] = useState(Number.isInteger(knownFrames) && knownFrames > 0 ? knownFrames : 0)
  const [speed, setSpeed] = useState(0)
  const [marks, setMarks] = useState({ in: null, out: null })
  const [where, setWhere] = useState(place && place.where === 'playhead' ? 'playhead' : 'end')
  const raf = useRef(0), revAt = useRef(null)
  useEffect(() => { setFrame(Math.max(0, at)); setMarks({ in: null, out: null }); setSpeed(0) }, [clip, src, at])
  const last = Math.max(0, total - 1)
  const toFrame = t => Math.max(0, Math.min(last, Math.floor(t * fpsOf(rate) + 1e-6)))
  const seek = f => { const v = videoRef.current; const to = Math.max(0, Math.min(last, f)); setFrame(to); if (v) v.currentTime = (to + 0.5) / fpsOf(rate) }
  const stop = () => { const v = videoRef.current; cancelAnimationFrame(raf.current); revAt.current = null; if (v && !v.paused) v.pause(); setSpeed(0) }
  const run = s => {
    const v = videoRef.current
    if (!v) return
    cancelAnimationFrame(raf.current)
    setSpeed(s)
    if (s > 0) { revAt.current = null; v.playbackRate = s; const p = v.play(); if (p && p.catch) p.catch(() => {}) } else {
      // Reverse: the element cannot play backwards; step the clock back by hand.
      v.pause(); revAt.current = { t: performance.now(), f: toFrame(v.currentTime) }
    }
    const tick = now => {
      const el = videoRef.current
      if (!el) return
      if (revAt.current) { const f = Math.round(revAt.current.f + (now - revAt.current.t) / 1000 * fpsOf(rate) * s); if (f <= 0) { seek(0); stop(); return } seek(f) } else setFrame(toFrame(el.currentTime))
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const shuttle = dir => { if (speed && Math.sign(speed) === dir) run(dir * SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(Math.abs(speed)) + 1)]); else run(dir) }
  const range = marks.in !== null || marks.out !== null ? { in: marks.in === null ? 0 : marks.in, out: marks.out === null ? last : marks.out } : null
  const length = range ? range.out - range.in + 1 : total
  const add = () => {
    const picked = range && total ? { ...source, in_frame: range.in, out_frame: range.out, rate } : { ...source }
    if (onAdd) onAdd([picked], { where: place && place.where === 'playhead' ? where : 'end' })
  }
  const key = event => {
    if (event.ctrlKey || event.metaKey) return false
    const k = event.key
    if (event.altKey) { if (k === 'x' || k === 'X') { setMarks({ in: null, out: null }); return true } return false }
    const now = speed && videoRef.current ? toFrame(videoRef.current.currentTime) : frameRef.current
    if (k === ' ' || k === 'Spacebar') { if (speed) stop(); else run(1); return true }
    if (k === 'k' || k === 'K') { stop(); return true }
    if (k === 'l' || k === 'L') { shuttle(1); return true }
    if (k === 'j' || k === 'J') { shuttle(-1); return true }
    if (k === ',' || k === '.') { stop(); seek(now + (k === ',' ? -1 : 1)); return true }
    // Lane w20-song (CUT-076; Resolve/Premiere: the active viewer owns the arrows): ← / → step the Source one frame
    // (Shift: one second); before, they fell through to the Cut playhead and keyboard IN/OUT landed on frame 0.
    if (!event.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { stop(); seek(now + (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? Math.max(1, Math.round(fpsOf(rate))) : 1)); return true }
    if (k === 'i' || k === 'I') { setMarks(m => ({ in: now, out: m.out !== null && m.out < now ? null : m.out })); return true }
    if (k === 'o' || k === 'O') { setMarks(m => ({ in: m.in !== null && m.in > now ? null : m.in, out: now })); return true }
    if (k === 'Enter') { add(); return true }
    return false
  }
  if (keyRef) keyRef.current = key
  const btn = (testid, text, title, onClick, extra = {}) => jsx('button', { type: 'button', className: cn('fsp-m-btn is-small fw-srcmon-btn', extra.on && 'is-on'), 'data-testid': testid, title, 'aria-label': title, 'aria-pressed': extra.on === undefined ? undefined : extra.on, onClick, children: text }, testid)
  const where2 = place && place.where === 'playhead'
  const addTitle = range
    ? `Add IN–OUT to cut (${length} frames, Enter): ${where2 && where === 'playhead' ? place.title.replace('Add to cut: ', '') : 'append at the end of ' + (place ? place.track : 'V1')}`
    : (where2 && where === 'end' ? `Add to cut: append at the end of ${place.track}` : place ? place.title : 'Add to cut')
  // fs-inout: the shared IN/OUT sign (E17) on the scrub bar, in seconds of the clip: IN at the start of its frame, OUT at the end
  // of its (inclusive) frame; only IN set = to the end. Dragging an edge moves IN / OUT by whole frames; a click only seeks.
  const rfps = fpsOf(rate), seconds = total / rfps
  const onEdge = (handle, t) => {
    const f = Math.max(0, Math.min(last, handle === 'in' ? Math.round(t * rfps) : Math.round(t * rfps) - 1))
    let next = marks
    if (handle === 'in') next = { in: Math.min(f, marks.out === null ? last : marks.out), out: marks.out }
    else next = { in: marks.in, out: Math.max(f, marks.in === null ? 0 : marks.in) }
    setMarks(next)
    const a = next.in === null ? 0 : next.in, b = next.out === null ? null : next.out + 1
    return { start: a / rfps, end: b === null ? null : b / rfps }
  }
  return jsxs('div', { className: 'fsp-srcmon', 'data-testid': 'src-monitor', 'data-frame': String(frame), 'data-in': marks.in === null ? '' : String(marks.in), 'data-out': marks.out === null ? '' : String(marks.out), 'data-frames': String(total), children: [
    picture && stillUrl
      ? jsx('div', { className: 'fsp-srcmon-v fsp-srcmon-none', 'data-testid': 'src-monitor-still', children: jsx('img', { src: stillUrl, alt: source && source.label ? source.label : '', draggable: false }) }, 'v')
      : clip || src
      ? jsx('video', { ref: videoRef, className: 'fsp-srcmon-v', 'data-testid': 'fsh-video', src: src || mediaStreamUrl(clip), poster: poster || undefined, playsInline: true, preload: 'auto', 'aria-label': `Source monitor: ${source.label || 'clip'}`,
          onLoadedMetadata: event => { const el = event.currentTarget, d = el.duration; if (!(knownFrames > 0) && Number.isFinite(d) && d > 0) setTotal(Math.max(1, Math.round(d * fpsOf(rate)))); if (frameRef.current > 0) el.currentTime = (frameRef.current + 0.5) / fpsOf(rate) },
          onEnded: () => stop(), onError: () => { if (onError) onError() } }, 'v')
      : jsx('div', { className: 'fsp-srcmon-v fsp-srcmon-none', 'data-testid': 'src-monitor-none', children: poster ? jsx('img', { src: poster, alt: '', draggable: false }) : 'Not playable here: the whole clip goes in' }, 'v'),
    (clip || src) && !picture ? jsxs('div', { className: 'fsp-srcmon-bar', 'data-testid': 'src-monitor-bar', children: [
      jsx('div', { className: 'fsp-srcmon-scrub', 'data-testid': 'src-monitor-scrub', role: 'slider', tabIndex: 0, 'aria-label': 'Source position', 'aria-valuemin': 0, 'aria-valuemax': last, 'aria-valuenow': frame,
        onPointerDown: event => { const r = event.currentTarget.getBoundingClientRect(); stop(); seek(Math.round(((event.clientX - r.left) / Math.max(1, r.width)) * last)) },
        children: [range && total ? jsx(InoutRange, { start: range.in / rfps, end: marks.out === null ? null : (range.out + 1) / rfps, duration: seconds, onEdge, testid: 'src-monitor-io', ids: { band: 'src-monitor-range' }, z: 1 }, 'r') : null,
          jsx('span', { className: 'fsp-srcmon-ph', style: { left: (total ? (frame / Math.max(1, last)) * 100 : 0) + '%' } }, 'p')] }, 's'),
      jsxs('div', { className: 'fsp-srcmon-row', children: [
        btn('src-play', speed ? '❚❚' : '▶︎', speed ? 'Pause (Space or K)' : 'Play (Space or L)', () => (speed ? stop() : run(1))),
        btn('src-back', '‹', 'Back one frame (,)', () => { stop(); seek(frameRef.current - 1) }),
        btn('src-fwd', '›', 'Forward one frame (.)', () => { stop(); seek(frameRef.current + 1) }),
        btn('src-in', 'I', 'Set IN at this frame (I)', () => key({ key: 'i' }), { on: marks.in !== null }),
        btn('src-out', 'O', 'Set OUT at this frame (O)', () => key({ key: 'o' }), { on: marks.out !== null }),
        jsx('span', { className: 'fsp-srcmon-tc', 'data-testid': 'src-monitor-tc', title: 'Current source frame (hours:minutes:seconds:frames)', children: `${sourceTime(frame, rate)}${speed && speed !== 1 ? ` · ${speed}×` : ''}` }, 't'),
        jsx('span', { className: 'fsp-srcmon-len', 'data-testid': 'src-monitor-len', title: range ? 'IN–OUT length (Alt+X clears)' : 'Clip length', children: range ? `IN–OUT ${length} f · ${sourceTime(length, rate)}` : total ? `${total} f · ${sourceTime(total, rate)}` : '' }, 'l')
      ] }, 'r')
    ] }, 'bar') : null,
    jsxs('div', { className: 'fsp-srcmon-add', children: [
      where2 ? jsxs('div', { className: 'fsp-m-sort', role: 'group', 'aria-label': 'Where it lands', 'data-testid': 'src-where', children: [
        jsx('button', { type: 'button', className: 'fw-srcmon-btn', 'aria-pressed': where === 'playhead', 'data-where': 'playhead', title: place.title.replace('Add to cut: ', 'Insert: '), onClick: () => setWhere('playhead'), children: place.tc ? `Insert at ${place.tc}` : 'Insert at playhead' }, 'p'),
        jsx('button', { type: 'button', className: 'fw-srcmon-btn', 'aria-pressed': where === 'end', 'data-where': 'end', title: `Append at the end of ${place.track}`, onClick: () => setWhere('end'), children: 'Append' }, 'e')
      ] }, 'w') : null,
      jsx('button', { type: 'button', className: 'fsp-m-btn is-cut is-primary fsp-m-addcut fw-srcmon-btn', 'data-testid': 'lb-add-cut', 'data-ref': source.ref || undefined, title: addTitle, onClick: add, children: range ? 'Add IN–OUT to cut' : 'Add to cut' }, 'a')
    ] }, 'add')
  ] })
}

const SOURCE_MONITOR_CSS = `
.fsp-srcmon{display:flex;flex-direction:column;gap:6px;width:100%;height:100%;min-height:0}
.fsp-srcmon-v{flex:1 1 auto;min-height:0;width:100%;object-fit:contain;background:var(--ui-bg-chrome);border-radius:0}
.fsp-srcmon-none{display:grid;place-items:center;color:var(--ui-text-secondary);font-size:var(--fw-fs,.8125rem)}
.fsp-srcmon-none img{max-width:100%;max-height:100%;object-fit:contain}
.fsp-srcmon-bar{display:flex;flex-direction:column;gap:4px;flex:none}
.fsp-srcmon-scrub{position:relative;block-size:calc(var(--fw-ctl-h,28px) / 1.75);background:var(--fw-track);border:1px solid var(--fw-line);border-radius:var(--fw-r1);cursor:pointer}
.fsp-srcmon-scrub:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}
${INOUT_CSS.replace(/\.io/g, '.fsp-srcmon-scrub .io')}
.fsp-srcmon-scrub .io-tip{top:auto;bottom:calc(100% + 4px)}
.fsp-srcmon-ph{position:absolute;top:-2px;bottom:-2px;width:2px;margin-left:-1px;background:var(--ui-text-primary);z-index:2;pointer-events:none}
.fsp-srcmon-row{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:var(--fw-fs,.8125rem)}
.fw-srcmon-btn{font-size:var(--fw-fs,.75rem)} /* own chrome on the Cut Source side too (w11-cut M-100), 12 px */
.fsp-srcmon-row .fsp-m-btn{min-inline-size:var(--fw-ctl-h,28px);min-block-size:calc(var(--fw-ctl-h,28px) - 4px)}
.fsp-srcmon-row .fsp-m-btn.is-on{${SEL}}
.fsp-srcmon-tc,.fsp-srcmon-len{font-variant-numeric:tabular-nums;color:var(--ui-text-secondary);white-space:nowrap}
.fsp-srcmon-tc{margin-left:6px}
.fsp-srcmon-len{margin-left:auto}
.fsp-srcmon-add{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none}
.fsp-srcmon-add .fsp-m-addcut{width:auto;min-block-size:var(--fw-ctl-h,28px);padding:0 14px}
/* The one primary of the Source side (board E5-A, lane w10-cut item 6): the Hermes accent. */
.fsp-srcmon-add .fsp-m-addcut.is-primary{margin-left:auto;background:var(--fw-accent,var(--dt-primary-solid));border-color:var(--fw-accent,var(--dt-primary-solid));color:var(--fw-on-accent,var(--dt-primary-solid-foreground))}
.fsp-srcmon-add .fsp-m-sort button{block-size:calc(var(--fw-ctl-h,28px) - 4px)}
`

export { SOURCE_MONITOR_CSS, SourceMonitor, rateOfFps, sourceTime }
