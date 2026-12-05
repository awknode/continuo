import { failureLine } from "../../shared/jobs/job-state.js";
import { Spinner, TakeCard } from "../../shared/ui/components/workstation.js";
// Migrated declarations: original text and comments preserved.
import { catalogArgsKey } from "../../catalog/targets/derive-provider-target.js";
import { samplingMatches } from "../parts/sampling-controls.js";
import { mediaThumbQuery } from "../../media/feed/normalize-media-item.js";
import { filmSuiteFirstSeen } from "../../page/jobs/film-suite-path.js";
import { countsAsLive, elapsedClock, generationDurationLabel, isActive, isFailed, ledgerSecondsToMilliseconds, normalizeStatus } from "../../shared/api/jobs/normalize-status.js";
import { rest } from "../../shared/api/runtime.js";
import { requestContext } from "../../project/context/request-context.js";
import { MODES, REASON_LABELS } from "../../shared/util/constants.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { cn, relativeTime, useQuery } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { durationText } from "../../timeline/view/timeline-model.js";
import { JOB_STATES, WILL_BE_CANCELLED, waitingLine } from "../../shared/jobs/job-state.js";
import { argsSeconds, secondsText } from "../parts/take-length.js";


// ---------------------------------------------------------------------------
// Film Suite · Shoot module (step 4a). The canvas-first Shoot layout: prompt
// and settings left, the take on a big stage, other takes right. It renders
// the SAME useShootWorkbench instance the classic pane uses (one per owning
// ShootPane), so it adds no queue, no poll loop and no submit path of its
// own: Generate calls wb.runSubmit, Cancel calls wb.cancelJob, the stage
// reads wb.jobs / wb.pending / wb.outgoing. The prompt is passed on exactly
// as typed (buildEntry only trims the ends, as the classic pane does).
// ---------------------------------------------------------------------------

const FSH_TAKES_LIMIT = 24
// Up to this many takes sit in a strip under the player; more get a rail.
const FSH_STRIP_MAX = 3
const FSH_FPS_ASSUMED = 24
const fshRatio = value => {
  const match = String(value || '').match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)/)
  const ratio = match ? Number(match[1]) / Number(match[2]) : NaN
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9
}
const fshPrompt = take => (take && take.kind !== 'job' ? (take.entry.args && take.entry.args.prompt) || '' : take && take.job ? take.job.prompt || (take.job.entry && take.job.entry.args && take.job.entry.args.prompt) || '' : '')
const fshArgs = take => (take && take.entry && take.entry.args) || (take && take.job && take.job.entry && take.job.entry.args) || {}
const fshEntry = take => (take ? (take.kind === 'job' ? take.job.entry : take.entry) || null : null)
const fshMs = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)
// The queue key starts with Date.now() taken when Generate was pressed, so
// every take has one clock that starts at submission and never restarts.
const fshSubmittedAt = take => {
  const entry = fshEntry(take)
  const fromKey = entry && typeof entry.key === 'string' ? fshMs(Number(entry.key.split('-')[0])) : null
  return fromKey || (take && take.job ? fshMs(take.job.startedAt) : null)
}
const FSH_OOM = /out of (video )?memory|\bOOM\b|out of VRAM|CUDA out of memory|allocation on device/i
const fshClip = (text, max = 48) => (String(text || '').length > max ? String(text).slice(0, max - 1).trimEnd() + '…' : String(text || ''))

// One place decides what a take IS right now; stage, rail and tests read it.
function fshTakeState(take) {
  if (!take) return 'empty'
  if (take.kind === 'queued') return 'queued'
  if (take.kind === 'sending') return 'sending'
  const job = take.job
  if (isFailed(job)) return 'failed'
  if (normalizeStatus(job.status) === 'waiting') return 'queued'
  if (job.savedPath) return 'done'
  if (isActive(job)) return 'running'
  return 'failed'
}

// Lane p13-vid (GEM-058, shared/jobs/job-state.js): a take's state word is the one job vocabulary (Waiting, Running,
// Done, Failed, Cancelled); a stopped take reads Cancelled, never Failed or Stopped. 'Sending' is the page's own
// moment before the job exists (no job state yet).
function fshStateWord(take) {
  const state = fshTakeState(take)
  // A take whose cancel is not settled reads as its Jobs row and Media tile do (shared/jobs/job-state.js).
  if ((state === 'queued' || state === 'running') && take.kind === 'job' && take.job.cancelPending === true) return WILL_BE_CANCELLED
  if (state === 'queued') return JOB_STATES.queued.word
  if (state === 'sending') return 'Sending'
  if (state === 'running') return normalizeStatus(take.job.status) === 'queued' ? JOB_STATES.queued.word : JOB_STATES.running.word
  if (state === 'failed') return normalizeStatus(take.job && take.job.status) === 'cancelled' || (take.job && take.job.outcome === 'cancelled') ? JOB_STATES.cancelled.word : JOB_STATES.failed.word
  if (state === 'done') return JOB_STATES.done.word
  return ''
}
const fshOrdinal = n => { const v = Number(n) || 0; const t = v % 100; return v + (t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th') }
// Lane w20-vid (VID-071; Resolve Clip Attributes: Duration is the media's own length): a finished take's measured
// length, its delivered frame count (mctx delivered_frames, counted from the decoded file) over its frame rate; null
// when the take carries no count (then the asked length is all there is).
function fshMeasured(take) {
  const job = take && take.kind === 'job' ? take.job : take && take.job ? take.job : null
  const frames = job && job.mctx && Number.isInteger(job.mctx.delivered_frames) && job.mctx.delivered_frames > 0 ? job.mctx.delivered_frames : null
  if (frames === null) return null
  const fps = Number(fshArgs(take).fps) > 0 ? Number(fshArgs(take).fps) : FSH_FPS_ASSUMED
  return { frames, seconds: frames / fps, text: `${(frames / fps).toFixed(2)} s` }
}

// Lane w20-vid (VID-037; shared/jobs/job-state.js FAILURE_LINE, R3 "finite named reason codes per cause"): a failed
// take's first line from the backend's reason code, never guessed from the details JSON (bench finding: an engine
// error read "The model could not be reached."). The run-time codes job-state.js does not list are named here.
const FSH_RUN_FAILURE = Object.freeze({
  execution_failed: 'The engine stopped with an error.',
  submission_unknown: 'The engine did not confirm the take.',
  cancelled: 'Cancelled.',
  workflow_drift: 'The model\u2019s setup changed.',
  unknown: 'The engine gave no reason.'
})
function fshFailureLine(code, job = null) {
  if (typeof code !== 'string' || !code) return null
  return failureLine(code, job) || (Object.prototype.hasOwnProperty.call(FSH_RUN_FAILURE, code) ? FSH_RUN_FAILURE[code] : null)
}

// Short state words for a tile; the stage line adds the clock and order.
// A take of the engine's line reads its place and the line's length as the Jobs row does ("Waiting · 2 of 3"); a take
// whose cancel is not settled reads "Will be cancelled".
const fshCancelPending = take => take && take.kind === 'job' && take.job && take.job.cancelPending === true
// The page's count of its live takes ("1 running · 4 waiting" beside the take name, "Video · 5" in the status bar):
// a take whose cancel is not settled is neither running nor waiting, as its tile, its Jobs row and the frame bar say.
// The page's own queued and sending takes have no job yet and always count.
const fshLiveCount = (activeJobs, pending) => (activeJobs || []).filter(countsAsLive).length + ((pending && pending.length) || 0)
function fshLiveLine(wb) {
  const counted = (wb.activeJobs || []).filter(countsAsLive)
  const running = counted.filter(job => job.status !== 'waiting').length + (wb.outgoing ? 1 : 0)
  const waiting = ((wb.pending && wb.pending.length) || 0) + counted.filter(job => job.status === 'waiting').length
  return [running ? `${running} running` : '', waiting ? `${waiting} waiting` : ''].filter(Boolean).join(' · ')
}
function fshTileLine(take, wb) {
  const state = fshTakeState(take)
  if ((state === 'queued' || state === 'running') && fshCancelPending(take)) return WILL_BE_CANCELLED
  if (state === 'queued') return take.kind === 'job' ? waitingLine(take.job.position, take.job.lineTotal) : `${fshStateWord(take)} · ${fshOrdinal(take.position)}`
  if (state === 'sending') return 'Sending…'
  if (state === 'running' || state === 'failed') return fshStateWord(take)
  const measured = fshMeasured(take)
  if (measured) return measured.text
  // a take sent with frames (a length on the model's grid) is that long, not its whole second
  const secs = argsSeconds(fshArgs(take), FSH_FPS_ASSUMED)
  return secs !== null ? `${secondsText(secs)} s` : 'Done'
}

function fshTakeLine(take, now, wb, ahead) {
  const state = fshTakeState(take)
  const since = fshSubmittedAt(take)
  const clock = since ? elapsedClock(now - since) : '–'
  // No place, no clock: it will be cancelled, not started or finished.
  if ((state === 'queued' || state === 'running') && fshCancelPending(take)) return WILL_BE_CANCELLED
  if (state === 'queued') {
    if (take.kind === 'job') return waitingLine(take.job.position, take.job.lineTotal)
    const after = ahead ? `starts after ${ahead.label}` : wb.heldByRun || wb.outgoing ? 'starts after the current take' : `starts in ${elapsedClock(wb.nextSlotMs)}`
    return `Waiting · ${fshOrdinal(take.position)} · ${after} · ${clock}`
  }
  if (state === 'sending') return `Sending… · ${clock}`
  const job = take.job
  if (state === 'running') {
    const hint = (wb.catalog || []).find(target => target.provider_id === job.providerId && target.id === job.targetId)?.eta_label || ''
    return `${fshStateWord(take)} · ${clock}${hint ? ` · usually ${hint}` : ''}`
  }
  if (state === 'failed') return REASON_LABELS[job.outcome] || 'Generation failed'
  const args = fshArgs(take)
  const secs = argsSeconds(args, FSH_FPS_ASSUMED)
  const measured = fshMeasured(take)
  return [measured ? measured.text : secs !== null ? `${secondsText(secs)} s` : '', generationDurationLabel(job) || (fshMs(job.startedAt) ? relativeTime(job.startedAt, now) : '')].filter(Boolean).join(' · ')
}

// Do the controls already hold exactly this take's request?
function fshControlsMatch(wb, entry) {
  if (!entry || !entry.args) return false
  const args = entry.args
  if (entry.providerId !== wb.selectedProviderId || entry.targetId !== wb.selectedTargetId) return false
  if (wb.targetUsesSamplingState) {
    return args.prompt === wb.h3Prompt.trim() && Number(args.duration_seconds) === Number(wb.h3Duration) &&
      String(args.seed) === String(wb.h3Seed).trim() && args.aspect_ratio === wb.h3Aspect && Number(args.megapixels) === Number(wb.h3Megapixels) &&
      samplingMatches(args, wb)
  }
  if (wb.targetIsCatalog) return Boolean(wb.catalogArgs) && catalogArgsKey(args) === catalogArgsKey(wb.catalogArgs)
  if (entry.mode !== wb.mode || (entry.mode !== 'text_to_video' && entry.mode !== 'image_to_video')) return false
  return args.prompt === wb.prompt.trim() && args.aspect_ratio === wb.aspectRatio &&
    (args.duration === 'auto' ? wb.durationSeconds === null : args.duration === wb.durationSeconds) &&
    args.generate_audio === wb.audio && args.grounding === wb.grounding && String(args.seed ?? '') === wb.seed.trim() &&
    (entry.mode === 'image_to_video' ? (args.input_image || '') === wb.image.trim() : true)
}

// Jobs the Jobs list says were running while this take ran. Only recorded
// times count (ledger start/finish, or when this page first saw a job that
// records none); a job without any time is left out, never guessed.
function fshConcurrentJobs(job, listed) {
  const end = fshMs(job.failedAt) || ledgerSecondsToMilliseconds(job.completedAt)
  const start = ledgerSecondsToMilliseconds(job.runningAt ?? job.queuedAt) || fshMs(job.startedAt)
  if (!end || !start || !Array.isArray(listed)) return []
  return listed.filter(other => {
    if (!other || other.jobId === job.id) return false
    const from = other.startedAt || other.createdAt || filmSuiteFirstSeen.get(other.jobId) || null
    if (!from) return false
    const active = other.state === 'running' || other.state === 'queued'
    const to = other.finishedAt || (active ? Infinity : null)
    if (!to) return false
    return from <= end && to >= start && (other.state === 'running' || other.finishedAt)
  })
}

// Lane p13b-vid item 3: a take whose ledger poster cannot be read (a take of a copied project: its ledger lives in
// another profile; /media/feed/poster answers media_not_found) shows frame 0 of its own file (/media/frame, the
// route Frame -> keyframe uses), so a take with a file never shows an empty box (Resolve / Premiere bins: a clip
// always has its poster frame).
function useFshPoster(ownerScope, id, file = null) {
  const enabled = typeof id === 'string' && id.startsWith('studio:')
  const thumb = useQuery({ ...mediaThumbQuery(ownerScope, { kind: 'video', id: enabled ? id : '' }), enabled: Boolean(rest) && enabled, retry: false })
  const path = file && typeof file.path === 'string' ? file.path : ''
  const fallback = useQuery({
    queryKey: ['film-suite', 'shoot', 'take-frame0', path],
    queryFn: async () => {
      const out = await rest('/media/frame', { method: 'POST', body: { path, frame: 0, fps: Number(file.fps) || FSH_FPS_ASSUMED, width: 320, ...requestContext(file.roots) }, timeoutMs: 60_000 })
      if (!out || out.error || typeof out.data_url !== 'string') throw new Error('unavailable')
      return out.data_url
    },
    enabled: Boolean(rest) && Boolean(path) && (!enabled || thumb.isError), retry: false, staleTime: Infinity
  })
  if (enabled && thumb.data) return thumb.data
  return fallback.data || ''
}

function FshPoster({ ownerScope, id, alt, file = null }) {
  const src = useFshPoster(ownerScope, id, file)
  return src ? jsx('img', { src, alt, draggable: false, className: 'fsh-poster-img' }) : null
}

const fshTime = (seconds, fps) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00'
  const whole = Math.floor(seconds)
  const hundredths = Math.floor((seconds - whole) * 100 + 1e-6)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`
}

/** SMPTE HH:MM:SS:FF at the clip's frame rate (charter Video 11; the Cut monitor's idiom, non-drop). */
const fshSmpte = (seconds, fps) => {
  const rate = Math.max(1, Math.round(Number(fps) || FSH_FPS_ASSUMED))
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * rate + 1e-6) : 0
  const pad = v => String(v).padStart(2, '0'), s = Math.floor(total / rate)
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}:${pad(total % rate)}`
}
/** A transport glyph (icon set, never a word). */
const fshGlyph = name => jsx(FwIcon, { name })

// The clip player: the picture fills the stage, the bar sits UNDER it (never
// over the picture), keyboard works while the player has focus.
function FshPlayer({ src, poster, label, fps, frames = null, onError }) {
  const videoRef = useRef(null)
  const wrapRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [loop, setLoop] = useState(true)
  const [muted, setMuted] = useState(false)
  const [note, setNote] = useState('')
  const rate = fps || FSH_FPS_ASSUMED
  // Lane p8-vid (VID-104, decision 13): the end is written as the last frame's timecode (124 frames -> 00:00:05:03),
  // like the IN window and the strip; the take's delivered frame count when known, else the clip's length.
  const lastIndex = Number.isInteger(frames) && frames > 0 ? frames - 1 : Math.max(0, Math.round(dur * rate) - 1)
  const endAt = lastIndex / rate
  const stepTitle = fps ? `1 frame (1/${fps} s)` : `1/${FSH_FPS_ASSUMED} s — the clip's frame rate is not recorded, ${FSH_FPS_ASSUMED} fps assumed`
  useEffect(() => { setT(0); setDur(0); setPlaying(false); setNote('') }, [src])
  useEffect(() => {
    if (!playing) return undefined
    let frame = 0
    const tick = () => { const v = videoRef.current; if (v) setT(v.currentTime); frame = requestAnimationFrame(tick) }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])
  const video = () => videoRef.current
  const toggle = () => {
    const v = video(); if (!v) return
    if (v.paused || v.ended) {
      const started = v.play()
      if (started && typeof started.catch === 'function') started.catch(error => setNote(`Playback was refused: ${error && error.message ? error.message : 'unknown reason'}`))
    } else v.pause()
  }
  const step = direction => {
    const v = video(); if (!v) return
    v.pause()
    const next = Math.min(Math.max(0, v.currentTime + direction / rate), Number.isFinite(v.duration) ? v.duration : Infinity)
    v.currentTime = next
    setT(next)
  }
  const fullscreen = () => {
    const node = wrapRef.current
    if (document.fullscreenElement) { void document.exitFullscreen().catch(() => {}); return }
    if (!node || typeof node.requestFullscreen !== 'function') { setNote('Fullscreen is not available here.'); return }
    let result
    try { result = node.requestFullscreen() } catch (error) { setNote(`Fullscreen was refused: ${error && error.message ? error.message : 'unknown reason'}`); return }
    if (result && typeof result.catch === 'function') result.then(() => setNote('')).catch(error => setNote(`Fullscreen was refused: ${error && error.message ? error.message : 'unknown reason'}`))
  }
  const seekTo = s => { const v = video(); if (!v) return; v.pause(); v.currentTime = s; setT(s) }
  const onKey = event => {
    const tag = event.target && event.target.tagName
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'INPUT') { event.preventDefault(); toggle() }
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && tag !== 'INPUT') { event.preventDefault(); step(event.key === 'ArrowLeft' ? -1 : 1) }
    else if ((event.key === 'Home' || event.key === 'End') && tag !== 'INPUT') { event.preventDefault(); seekTo(event.key === 'Home' ? 0 : endAt) }
    else if (event.key === 'l' || event.key === 'L') { event.preventDefault(); setLoop(value => !value) }
    else if (event.key === 'f' || event.key === 'F') { event.preventDefault(); fullscreen() }
  }
  // w39-p2-video: the bar speaks Cut's transport (TransportBar): ghost FwButtons, Cut's glyphs in Cut's order (To start ·
  // frame back · Play · frame forward · To end), Play the largest target, toggles with the house pressed look.
  const btn = (testid, icon, title, onClick, extra = {}) => jsx(FwButton, { variant: 'ghost', icon, className: 'fsh-tbtn', 'data-testid': testid, title, 'aria-label': title, onClick, ...extra }, testid)
  // The total is a LENGTH (DESIGN.md Time in text): the take's frame count (else the clip's) as "4 s 11 f".
  const frameCount = lastIndex + 1
  return jsxs('div', {
    ref: wrapRef, className: 'fsh-player', tabIndex: 0, 'data-testid': 'fsh-player', 'aria-label': `Clip player: ${label} · Space play · ← → one frame · L loop · F fullscreen`,
    onKeyDown: onKey,
    children: [
      jsx('div', { className: 'fim-rbox fsh-box', 'data-testid': 'fsh-box', 'data-state': 'done', children: jsx('video', {
        ref: videoRef, key: src, src, poster: poster || undefined, playsInline: true, preload: 'metadata', loop, muted, 'data-testid': 'fsh-video',
        'aria-label': label, onClick: toggle,
        onError, onPlay: () => setPlaying(true), onPause: () => { setPlaying(false); const v = video(); if (v) setT(v.currentTime) },
        onEnded: () => setPlaying(false),
        onLoadedMetadata: event => setDur(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0),
        onDurationChange: event => { if (Number.isFinite(event.currentTarget.duration)) setDur(event.currentTarget.duration) },
        onSeeked: event => setT(event.currentTarget.currentTime)
      }) }, 'box'),
      jsxs('div', { className: 'fsh-bar', 'data-testid': 'fsh-bar', children: [
        jsxs('span', { className: 'fsh-tc', 'data-testid': 'fsh-timecode', title: `Position (hours:minutes:seconds:frames at ${rate} fps) / length, ${frameCount} frames`, children: [
          jsx('span', { className: 'fsh-tc-now', children: fshSmpte(Math.min(t, endAt), rate) }, 'n'), ' / ',
          jsx('span', { className: 'fsh-tc-len', 'data-testid': 'fsh-tc-len', 'data-frames': frameCount, children: durationText(frameCount, { num: rate, den: 1 }) }, 'l')] }, 'tc'),
        jsxs('div', { className: 'fsh-tgrp', role: 'group', 'aria-label': 'Transport', children: [
          btn('fsh-to-start', 'stepb', 'Go to start (Home)', () => seekTo(0)),
          btn('fsh-step-back', 'chev-l', `Back ${stepTitle} (←)`, () => step(-1)),
          btn('fsh-play', playing ? 'pause' : 'play', playing ? 'Pause (Space)' : 'Play (Space)', toggle, { 'aria-pressed': playing }),
          btn('fsh-step-fwd', 'chev-r', `Forward ${stepTitle} (→)`, () => step(1)),
          btn('fsh-to-end', 'stepf', 'Go to end (End)', () => seekTo(endAt))] }, 'grp'),
        jsx('input', { type: 'range', className: 'fsh-scrub', 'data-testid': 'fsh-scrub', 'aria-label': 'Position', min: 0, max: dur || 0, step: 1 / rate, value: Math.min(t, dur || 0), disabled: !dur,
          onChange: event => { const v = video(); const next = Number(event.target.value); if (v && Number.isFinite(next)) { v.currentTime = next; setT(next) } } }, 'scrub'),
        btn('fsh-loop', 'loop', loop ? 'Loop is on (L)' : 'Loop is off (L)', () => setLoop(!loop), { 'aria-pressed': loop }),
        btn('fsh-mute', 'vol', muted ? 'Sound off — unmute' : 'Sound on — mute', () => setMuted(!muted), { 'aria-pressed': muted }),
        btn('fsh-fullscreen', 'fit', 'Fullscreen (F)', fullscreen)
      ] }, 'bar'),
      note ? jsx('p', { className: 'fsh-pnote', role: 'status', 'data-testid': 'fsh-player-note', children: note }, 'note') : null
    ]
  })
}

function FshTake({ take, wb, ownerScope, onPick, current }) {
  const state = fshTakeState(take)
  const prompt = fshPrompt(take)
  const glyph = state === 'failed'
    ? jsx('span', { className: 'fim-fail', 'aria-hidden': 'true', children: '✕' })
    : state === 'queued'
      ? jsx('span', { className: 'fsh-glyph', 'data-glyph': 'clock', 'aria-hidden': 'true', children: '◷' })
      : jsx('span', { className: 'fsh-glyph', 'data-glyph': 'spinner', 'aria-hidden': 'true', children: jsx(Spinner, { label: 'Running' }) })
  return jsxs(TakeCard, { skin: 'shoot',
    ref: node => {
      // Keep the shown take visible inside a horizontally scrolling strip;
      // only the strip scrolls, never the page.
      const strip = node && current ? node.parentElement : null
      if (!strip || strip.scrollWidth <= strip.clientWidth) return
      const left = node.offsetLeft - strip.offsetLeft
      if (left < strip.scrollLeft) strip.scrollLeft = left
      else if (left + node.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + node.offsetWidth - strip.clientWidth
    },
    type: 'button', className: cn('fim-take fsh-take', current && 'is-current'), 'data-testid': 'fsh-take', 'data-state': state, 'data-label': take.label, 'data-job-id': take.id, 'data-take': take.label, 'data-surface': 'rail',
    'aria-current': current ? 'true' : undefined, 'aria-label': `${take.label}: ${fshTileLine(take, wb)}. ${prompt}`, title: `${take.label} · ${fshTileLine(take, wb)}\n${prompt}`, onClick: () => onPick(take.id),
    // F3b K-B: the picture stays clean; name and status sit in a caption
    // under it on a calm ground. Current = blue ring + blue name.
    children: [
      jsx('span', { className: 'fsh-take-pic', children: state === 'done' ? jsx(FshPoster, { ownerScope, id: take.id, alt: prompt }) : jsxs('span', { className: 'fsh-take-state', children: [glyph, jsx('span', { className: 'fsh-take-word', children: fshTileLine(take, wb) }, 'w')] }) }, 'pic'),
      jsxs('span', { className: 'fsh-take-cap', 'data-testid': 'fsh-take-cap', children: [
        jsx('span', { className: 'fsh-take-label', children: take.label }, 'lbl'),
        state === 'done' ? jsx('span', { className: 'fsh-pill', children: fshTileLine(take, wb) }, 'pill') : null,
        state === 'done' && take.job && take.job.frozen ? jsx('span', { className: 'fsh-take-barely', 'data-testid': 'fsh-take-barely', title: 'This take barely moves', children: 'Barely moves' }, 'barely') : null
      ] }, 'cap')
    ]
  })
}

// A titled section without a collapse control: nothing here pretends to be
// a button it is not.
function FshSection({ id, title, aside, children, testid }) {
  return jsxs('section', { className: 'fim-blk fsh-sec', 'data-blk': id, 'data-testid': testid, children: [
    jsxs('div', { className: 'fim-blk-h fsh-sec-h', children: [jsx('span', { className: 'fim-label', children: title }, 't'), aside ? jsx('span', { className: 'fim-blk-sum', children: aside }, 's') : null] }, 'h'),
    jsx('div', { className: 'fim-blk-b', children }, 'b')
  ] })
}

function FshField({ label, children, wide }) {
  return jsxs('label', { className: cn('fim-field', wide && 'fsh-wide'), children: [jsx('span', { children: label }, 'l'), children] })
}

// One queued or held clip in the More section: what it is, what it says, and
// the actions the classic Jobs tab offers for it. No new behaviour lives here.
function FshQueueRow({ entry, kind, label, children }) {
  const modeLabel = MODES[entry.mode] ? MODES[entry.mode].label : ''
  const prompt = (entry.args && entry.args.prompt) || ''
  // The row's name is its take label (same words as the stage and the rail);
  // a held row from before the update has no take number and shows its mode.
  return jsxs('div', { className: 'fsh-qrow', 'data-testid': 'fsh-more-' + kind + '-row', 'data-key': entry.key, 'data-job-id': label ? 'queued:' + entry.key : undefined, 'data-take': label || undefined, 'data-surface': label ? 'queue' : undefined, children: [
    jsxs('div', { className: 'fsh-qrow-t', children: [
      label ? jsx('span', { className: 'fsh-qrow-n', children: label }, 'n') : null,
      modeLabel ? jsx('span', { className: 'fsh-qrow-m', children: modeLabel }, 'm') : null
    ] }, 't'),
    prompt ? jsx('p', { className: 'fsh-qrow-p', title: prompt, children: prompt }, 'p') : null,
    jsx('div', { className: 'fsh-qrow-a', children }, 'a')
  ] })
}

export { fshStateWord };
export { FSH_FPS_ASSUMED, FSH_OOM, fshCancelPending, fshFailureLine, fshLiveCount, fshLiveLine, fshMeasured, FSH_STRIP_MAX, FSH_TAKES_LIMIT, FshField, FshPlayer, FshPoster, FshQueueRow, FshSection, FshTake, fshArgs, fshClip, fshGlyph, fshSmpte, fshConcurrentJobs, fshControlsMatch, fshEntry, fshMs, fshOrdinal, fshPrompt, fshRatio, fshSubmittedAt, fshTakeLine, fshTakeState, fshTileLine, fshTime, useFshPoster };
