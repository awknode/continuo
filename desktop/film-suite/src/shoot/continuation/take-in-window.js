// Lane p6-vid (charter Video decision 6, VID-038/042): Continue is inline. The take being continued plays in the IN
// window under the viewer with its own transport (play, ±1 frame, Shift ±1 s); the playhead reads SMPTE at the take's
// frame rate. OUT is the edge the continuation graph holds (h3_continuation.window_for: the tail for Extend, the head
// for Prepend). Lane p7-vid (VID-097): Set OUT (O) moves it to the playhead; it is sent as args.source_frame and the
// backend snaps it onto the 17-frame latent grid (Extend down, Prepend up); OUT shows the frame actually used.
// Lane p12-vid (VID-038; P3: IN player empty, OUT frame wrong picture; reference: charter Video decisions 6/13, a source
// viewer parks on its picked frame like Resolve's source monitor): the picture parks on the frame the join really uses
// (the OUT label's frame, also after Prepend snaps it), re-seeked once the clip has loaded; Play from the parked frame
// plays the window the continuation holds (h3_continuation WINDOW = 39 frames: Extend the tail up to OUT, Prepend the
// head from OUT) and parks back on OUT; Play from a scrubbed frame plays on from there.
// Lane p13-vid (VID-038/117, maintainer review): the window's frame
// is the IN of the new take (where it continues from / leads into), so chip, set button, key and refusal say IN; the
// key is I like a source monitor's mark in (Resolve/Premiere). The data attributes keep their names (data-out).
import { mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { fshGlyph, fshTakeState } from "../takes/fsh-takes-limit.js";
import { formatFrameTimecode } from "./format-frame-timecode.js";
import { WINDOW, usedFrameAt, windowBound, windowFacts } from "./window-rule.js";
import { basename } from "../../shared/util/paths/is-url.js";
import { jsx, jsxs } from "react/jsx-runtime";

/** The take's frame a continuation really joins at, h3_continuation.used_source_frame (lane p9-vid: one rule,
 *  window-rule.js, proven equal to the backend on checks/fixtures/h3-window-rule.json); null = no room. */
function continueUsedFrame(mctx, role, frame, frames) {
  const f = windowFacts(mctx, frames)
  return usedFrameAt(f.head, f.tail, f.delivered, role === 'extend' ? 'tail' : 'head', frame)
}

/** The IN window: `path` = the take, `frames` = its frame count, `role` = extend | prepend | bridge;
 *  `outFrame` = the OUT the artist set (null = the take's edge), `used` = the frame the join really sits at. */
function TakeInWindow({ path, label, fps = 24, frames, role, outFrame = null, used = null, onOut = null, held = null }) {
  const videoRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const last = Math.max(1, Math.round(Number(frames) || 0) - 1)
  const edge = role === 'prepend' ? 0 : last
  const out = Number.isInteger(outFrame) && outFrame >= 0 && outFrame <= last ? outFrame : edge
  // The parked frame: where the join really sits (the OUT label), else the OUT the artist set / the take's edge.
  const park = Number.isInteger(used) && used >= 0 && used <= last ? used : out
  const [pos, setPos] = useState(park)
  const posRef = useRef(park)
  // While Play runs the continuation's window: the frame it stops at (then the picture parks on OUT again).
  const windowRef = useRef(null)
  // Frame centre; the last frame a quarter in: Chromium snaps a seek into the clip's last half frame to its end
  // (ended = true, so the picture is the end and the next Play restarts at 0).
  const seek = frame => { const v = videoRef.current; if (v) v.currentTime = (frame + (frame >= last ? 0.25 : 0.5)) / fps }
  const go = frame => { const next = Math.max(0, Math.min(last, Math.round(frame))); seek(next); posRef.current = next; setPos(next) }
  useEffect(() => { windowRef.current = null; go(park) }, [path, park])
  const setOut = () => { if (onOut && role !== 'bridge') onOut(pos === edge ? null : pos) }
  const parkAgain = () => { const v = videoRef.current; windowRef.current = null; if (v && !v.paused) v.pause(); go(park) }
  useEffect(() => {
    if (!playing) return undefined
    let raf = 0
    const tick = () => {
      const v = videoRef.current
      if (v) {
        const f = Math.max(0, Math.min(last, Math.floor(v.currentTime * fps)))
        if (windowRef.current !== null && f >= windowRef.current) { parkAgain(); return }
        posRef.current = f; setPos(f)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, fps, last, park])
  const toggle = () => {
    const v = videoRef.current; if (!v) return
    if (!(v.paused || v.ended)) { windowRef.current = null; v.pause(); return }
    if (posRef.current === park && role !== 'bridge') {
      // From the parked frame: the window the continuation holds (Extend: the tail up to OUT; Prepend: the head from OUT).
      const from = role === 'prepend' ? park : Math.max(0, park - (WINDOW - 1))
      windowRef.current = role === 'prepend' ? Math.min(last, park + WINDOW - 1) : park
      seek(from)
    } else windowRef.current = null
    const p = v.play(); if (p && typeof p.catch === 'function') p.catch(() => setPlaying(false))
  }
  const step = n => { const v = videoRef.current; windowRef.current = null; if (v) v.pause(); go(pos + n) }
  const onKey = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); step((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? fps : 1)) }
    else if (event.key === ' ' && event.target.tagName !== 'BUTTON') { event.preventDefault(); toggle() }
    else if ((event.key === 'i' || event.key === 'I') && onOut) { event.preventDefault(); setOut() }
  }
  const tc = frame => formatFrameTimecode(frame, fps)
  const btn = (testid, icon, title, onClick, extra = {}) => jsx('button', { type: 'button', className: 'fsh-pbtn fw-b', 'data-testid': testid, title, 'aria-label': title, onClick, ...extra, children: fshGlyph(icon) }, testid)
  const shownOut = Number.isInteger(used) ? used : out
  return jsxs('div', { className: 'fsh-in', 'data-testid': 'fsh-in', 'data-path': path, 'data-pos': pos, 'data-out': out, 'data-used': Number.isInteger(used) ? used : '', role: 'group', 'aria-label': `IN · ${label}`, tabIndex: 0, onKeyDown: onKey, children: [
    jsx('style', { children: TAKE_IN_CSS }, 'css'),
    jsx('div', { className: 'fsh-in-pic', children: jsx('video', { ref: videoRef, key: path, src: mediaStreamUrl(path), preload: 'auto', playsInline: true, muted: true, 'data-testid': 'fsh-in-video', 'aria-label': label,
      onLoadedData: () => { if (videoRef.current && videoRef.current.paused) seek(posRef.current) },
      onPlay: () => setPlaying(true), onPause: () => setPlaying(false), onEnded: () => { setPlaying(false); if (windowRef.current !== null) parkAgain() }, onClick: toggle }) }, 'pic'),
    jsxs('div', { className: 'fsh-bar fsh-in-bar', children: [
      jsx('span', { className: 'fsh-in-name', title: label, children: label }, 'n'),
      btn('fsh-in-play', playing ? 'pause' : 'play', playing ? 'Pause (Space)' : 'Play (Space)', toggle, { 'aria-pressed': playing }),
      btn('fsh-in-back', 'chev-l', 'Back 1 frame (←)', () => step(-1)),
      btn('fsh-in-fwd', 'chev-r', 'Forward 1 frame (→)', () => step(1)),
      jsx('span', { className: 'fsh-tc', 'data-testid': 'fsh-in-tc', title: `Hours:minutes:seconds:frames at ${fps} fps`, children: `${tc(pos)} / ${tc(last)}` }, 'tc'),
      // Lane p9-vid (VID-112): the held window (the frames OUT cannot sit at) is marked on the bar, so the artist sees
      // where OUT may go before Generate.
      jsxs('span', { className: 'fsh-in-track', children: [
        jsx('input', { type: 'range', className: 'fsh-scrub', 'data-testid': 'fsh-in-scrub', 'aria-label': 'Position', 'aria-valuetext': tc(pos), min: 0, max: last, step: 1, value: pos,
          onChange: event => { const v = videoRef.current; windowRef.current = null; if (v) v.pause(); go(Number(event.target.value)) } }, 's'),
        held ? jsx('span', { className: 'fsh-in-held', 'data-testid': 'fsh-in-held', 'data-first': held.from, 'data-last': held.to, title: `IN cannot sit at ${tc(held.from)}–${tc(held.to)}: no room for the window this take holds`,
          style: { left: `${(held.from / last) * 100}%`, width: `${((held.to - held.from) / last) * 100}%` } }, 'h') : null
      ] }, 'track'),
      onOut && role !== 'bridge' ? btn('fsh-in-set-out', 'place', 'Set IN at the playhead (I)', setOut, { disabled: pos === out }) : null,
      jsx('span', { className: 'fsh-tc fsh-in-out', 'data-testid': 'fsh-in-out', title: used === null && onOut && role !== 'bridge' ? 'Too close to the take\'s start: no room to continue from this frame' : role === 'prepend' ? 'The new take leads into this frame' : 'The new take continues from this frame', children: `IN ${tc(shownOut)}` }, 'o')
    ] }, 'bar')
  ] })
}

const TAKE_IN_CSS = `
.fsh-in{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0;outline:none}
.fsh-in:focus-visible{box-shadow:0 0 0 2px var(--fw-focus,var(--ui-accent,#4a8))}
.fsh-in-pic{position:relative;background:var(--fw-stage);aspect-ratio:16/9;width:100%;max-width:21.5rem;justify-self:center;overflow:hidden}
.fsh-in-pic video{display:block;width:100%;height:100%;object-fit:contain;background:var(--fw-stage)}
.fsh-in-bar{display:flex;align-items:center;gap:4px;min-width:0}
.fsh-in-name{font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary);padding:0 4px;white-space:nowrap}
.fsh-in-track{position:relative;display:flex;align-items:center;flex:1 1 auto;min-width:4rem}
.fsh-in-track .fsh-scrub{flex:1 1 auto;min-width:0;margin:0}
.fsh-in-held{position:absolute;bottom:0;top:calc(100% - 3px);background:var(--ui-text-tertiary);pointer-events:none}
.fsh-in-out{white-space:nowrap}
`

// Lane p6-vid (decision 6): on a Continue direction the take in its Take place plays inline in the IN window; the
// direction switch changes the target and keeps the take (startContinuation / the draft's source).
/** What Continue does now (lane p7-vid, VID-096/097): the source take, its label, the OUT frame and the frame used. */
function continueFacts(wb, takes, fps, argsOf) {
  const role = wb.selectedTarget && wb.selectedTarget.continuation_role
  const path = role ? ((wb.catalogMedia && wb.catalogMedia.source) || [])[0] || '' : ''
  if (!path) return null
  const take = takes.find(t => t.kind === 'job' && t.job && t.job.savedPath === path)
  const mctx = take && take.job.mctx
  const frames = (mctx && Number(mctx.delivered_frames)) || Math.round((Number(argsOf({ kind: 'job', job: take ? take.job : {} }).duration_seconds) || 5) * fps) + 1
  const last = Math.max(1, frames - 1)
  const picked = wb.continueOut && wb.continueOut.path === path && Number.isInteger(wb.continueOut.frame) ? wb.continueOut.frame : null
  const out = picked !== null && picked <= last ? picked : role === 'prepend' ? 0 : last
  const used = role === 'bridge' ? null : continueUsedFrame(mctx, role, out, frames)
  // Lane p9-vid (VID-112): the bound OUT may sit at (Extend: earliest, Prepend: latest) and the held part of the take.
  const bound = role === 'bridge' ? null : windowBound(windowFacts(mctx, frames), role === 'extend' ? 'tail' : 'head')
  const held = !bound ? null : bound.kind === 'min' ? (bound.frame > 0 ? { from: 0, to: bound.frame } : null) : (bound.frame < last ? { from: bound.frame, to: last } : null)
  const refused = role !== 'bridge' && used === null
  return { role, path, take, label: take ? take.label : basename(path), frames, picked, out, used, bound, held, refused }
}

// The line under Generate while continuing: "Extend Take 1 from 00:00:05:03 · +6 s" / "Lead into Take 1 at 00:00:00:00".
function continueLine(facts, fps, seconds) {
  if (!facts || (facts.role !== 'extend' && facts.role !== 'prepend')) return ''
  if (facts.refused) return continueBoundText(facts, fps)
  const at = formatFrameTimecode(Number.isInteger(facts.used) ? facts.used : facts.out, fps)
  const plus = Number(seconds) > 0 ? ` · +${Number(seconds)} s` : ''
  return facts.role === 'extend' ? `Extend ${facts.label} from ${at}${plus}` : `Lead into ${facts.label} at ${at}${plus}`
}

// Lane p9-vid (VID-112): an OUT inside the take's held window is refused before Generate, with the bound
// ("Extend Take 2: IN must be at 00:00:02:06 or later"; p13-vid: IN); the backend refuses the same frames (source_frame_out_of_range).
function continueBoundText(facts, fps) {
  const what = facts.role === 'extend' ? `Extend ${facts.label}` : `Lead into ${facts.label}`
  if (!facts.bound) return `${what}: the take is too short to continue`
  return `${what}: IN must be at ${formatFrameTimecode(facts.bound.frame, fps)} or ${facts.bound.kind === 'min' ? 'later' : 'earlier'}`
}
/** Why Generate is off while continuing ('' = not refused). */
function continueRefusal(facts, fps) {
  return facts && facts.refused ? continueBoundText(facts, fps) : ''
}

function takeInWindowNode(wb, takes, fps, argsOf) {
  const f = continueFacts(wb, takes, fps, argsOf)
  if (!f) return null
  const onOut = typeof wb.setContinueOut === 'function' ? frame => wb.setContinueOut(f.path, frame) : null
  return jsx(TakeInWindow, { path: f.path, label: f.label, fps, role: f.role, frames: f.frames, outFrame: f.picked, used: f.used, onOut, held: f.held }, 'in')
}
// The facts under Generate (lane p7-vid, VID-096/032): the Continue line, the Generate × N count (H3 Frames /
// References report it), and the takes of a running batch that still wait.
function footFacts(wb, takes, fps, argsOf, isCat, countable) {
  const contLine = continueLine(continueFacts(wb, takes, fps, argsOf), fps, isCat ? wb.catalogValue('duration_seconds') : '')
  const genCount = countable ? Math.max(1, Number(wb.h3x && wb.h3x.count) || 1) : 1
  const live = job => ['running', 'queued', 'sending'].includes(fshTakeState({ kind: 'job', job }))
  const batchWaiting = wb.jobs.reduce((sum, job) => sum + (Number(job.batchWaiting) > 0 && live(job) ? Number(job.batchWaiting) : 0), 0)
  return { contLine, genCount, batchWaiting }
}
export { TakeInWindow, continueFacts, continueLine, continueRefusal, continueUsedFrame, footFacts, takeInWindowNode };
