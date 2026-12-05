// Migrated declarations: original text and comments preserved.
import { usePluginEvent, usePushMode } from "../../shared/api/plugin-events.js";
import { rest } from "../../shared/api/runtime.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// --- R2 part B: live step preview (like KJNodes' Model Preview Override) ---
// GET /image/preview/live?job=…&scope=…&since=<rev> about 4×/s while a take
// runs; 'unchanged' answers are cheap. A backend without the route (404)
// turns the live view off for the session with one honest line.
const LIVE_POLL_MS = 250
const LIVE_POLL_IDLE_MS = 1000
const LIVE_MAX_POLLS = 4 * 60 * 30
// Weg A1 event mode: a read follows each preview.frame; with no frame event
// for 2 s while running, the timer reads every 1 s until events return.
const LIVE_EVENT_QUIET_MS = 2000
const fmtSeconds = ms => (ms == null ? '' : ms >= 60_000 ? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s` : ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`)
// The canvas overlay keeps only the step, the bar and the ETA; the dock holds
// the detail. At step N/N the sampler is done but the picture is not home
// yet: the engine decodes and saves it, so say that instead of 'ETA 0.0 s'.
function liveOverlayLine(live) {
  if (!live || !Number.isInteger(live.step) || !Number.isInteger(live.total) || !live.total) return ''
  const parts = [`Step ${live.step}/${live.total}`]
  if (live.step >= live.total) { if (live.state !== 'done') parts.push('Decoding…') }
  else if (live.eta_ms != null) parts.push(`ETA ${fmtSeconds(live.eta_ms)}`)
  return parts.join(' · ')
}
// Dock line: the preview size named as the preview, beside the picture size.
function liveSizeLine(live, spec) {
  const parts = []
  if (live && live.w && live.h) parts.push(`Preview ${live.w} × ${live.h}`)
  if (spec && spec.width && spec.height) parts.push(`${parts.length ? 'picture' : 'Picture'} ${spec.width} × ${spec.height}`)
  return parts.join(' · ')
}
// w46-eg E-b (IMG-225): one quiet line, here only. A picture on the canvas needs no reason; every catalog model gets
// the engine's own frames, so the KJNodes line is said only when no picture came at all, and a model whose
// sampling advanced without a picture (state no_preview) says so once.
const NO_LIVE_PICTURE = 'No live picture for this model. Steps only.'
function liveWhy(live, routeOff) {
  if (routeOff) return 'Live picture not available in this version'
  if (!live) return ''
  if (live.image_b64) return ''
  if (live.preview === 'unavailable') return 'No live picture on Local. Steps only.'
  if (live.state === 'connecting') return 'Connecting to the image engine…'
  if (live.state === 'no_preview') return NO_LIVE_PICTURE
  if (live.preview === 'node_missing') return 'No live picture: the Model Preview Override node (KJNodes) is not installed. Steps only.'
  return ''
}
function useLivePreview({ ownerScope, jobId, active, visible = true }) {
  const [live, setLive] = useState(null)
  const [routeOff, setRouteOff] = useState(false)
  const liveRef = useRef(null)
  const eventMode = usePushMode() === 'events'
  // In event mode the picture is read only while it can be seen.
  const reading = Boolean(active && (visible || !eventMode))
  const frameRef = useRef({ at: 0, now: null })
  usePluginEvent('preview.frame', payload => {
    if (payload.image_producer_job_id && payload.image_producer_job_id !== jobId) return
    frameRef.current.at = Date.now()
    if (frameRef.current.now) frameRef.current.now()
  })
  useEffect(() => {
    if (!reading || !jobId || !ownerScope || routeOff || !rest) return undefined
    if (liveRef.current && liveRef.current.image_producer_job_id !== jobId) { liveRef.current = null; setLive(null) }
    let stopped = false
    let timer = null
    let polls = 0
    let inFlight = false
    let again = false
    const tick = async () => {
      if (stopped) return
      if (inFlight) { again = true; return }
      if (timer) { clearTimeout(timer); timer = null }
      inFlight = true
      again = false
      polls += 1
      let wait = LIVE_POLL_MS
      try {
        const since = liveRef.current ? `&since=${liveRef.current.rev}` : ''
        const body = await rest(`/image/preview/live?job=${encodeURIComponent(jobId)}&scope=${encodeURIComponent(ownerScope)}${since}`, { method: 'GET', timeoutMs: 5_000 })
        if (stopped) return
        if (body && body.schema === 'studio.image-preview-live/1' && body.image_producer_job_id === jobId) {
          const prev = liveRef.current && liveRef.current.image_producer_job_id === jobId ? liveRef.current : null
          // R2d: an answer without a picture (done, decoding) keeps the last frame on the canvas.
          const fresh = !body.unchanged && !body.image_b64 && prev && prev.image_b64 ? { ...body, image_b64: prev.image_b64, mime: prev.mime, img_rev: prev.img_rev } : !body.unchanged && prev && body.image_b64 && body.image_b64 === prev.image_b64 ? { ...body, img_rev: prev.img_rev } : { ...body, img_rev: body.rev }
          const next = body.unchanged && liveRef.current ? { ...liveRef.current, state: body.state, preview: body.preview } : body.unchanged ? null : fresh
          if (next) { liveRef.current = next; setLive(next) }
          if (body.state === 'done' || body.state === 'error' || body.state === 'interrupted') { stopped = true; return }
          if (body.state === 'queued' || body.state === 'connecting') wait = LIVE_POLL_IDLE_MS
        }
      } catch (error) {
        if (stopped) return
        if ((error && error.statusCode === 404) || /^404\b/.test(String((error && error.message) || error))) {
          // Route missing (backend before the restart) or job gone.
          if (!liveRef.current) setRouteOff(true)
          stopped = true
          return
        }
        wait = LIVE_POLL_IDLE_MS
      } finally {
        inFlight = false
      }
      if (stopped) return
      if (again) { void tick(); return }
      if (eventMode) wait = Date.now() - frameRef.current.at < LIVE_EVENT_QUIET_MS ? LIVE_EVENT_QUIET_MS : LIVE_POLL_IDLE_MS
      if (polls < LIVE_MAX_POLLS) timer = setTimeout(tick, wait)
    }
    frameRef.current.now = eventMode ? () => void tick() : null
    void tick()
    return () => { stopped = true; frameRef.current.now = null; if (timer) clearTimeout(timer) }
  }, [reading, jobId, ownerScope, routeOff, eventMode])
  return { live, routeOff }
}

/** The two KJ-style mini graphs: sigma (dashed) + delta (accent) per step, and step time per step. */
function FwLiveGraphs({ live }) {
  const W = 220, H = 64, pad = 3
  const total = live && Number.isInteger(live.total) && live.total > 0 ? live.total : Math.max(1, (live && live.deltas ? live.deltas.length : 1))
  const sx = i => pad + (i / Math.max(1, total)) * (W - 2 * pad)
  const path = (values, offset, max) => values.map((v, i) => (v == null ? null : [sx(i + offset), H - pad - (max > 0 ? v / max : 0) * (H - 2 * pad)])).filter(Boolean).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const sigmas = (live && live.sigmas) || []
  const deltas = (live && live.deltas) || []
  const times = (live && live.step_times) || []
  const sMax = Math.max(0, ...sigmas.filter(v => v != null))
  const dMax = Math.max(0, ...deltas.filter(v => v != null))
  const tMax = Math.max(0, ...times.filter(v => v != null))
  // Step k is one model call at sigmas[k-1]: sigma and delta of step k share
  // x = sx(k-1); the marker, both dots and the readout use that same step.
  const r1 = v => Number(v.toFixed(1))
  const yOf = (v, max) => r1(H - pad - (max > 0 ? v / max : 0) * (H - 2 * pad))
  // Item 15: in the stored history the right end of the sigma axis (after the last
  // step, sigma[total]) is the final picture: the marker sits there and reads "Final".
  const final = Boolean(live && live.final)
  const stepNow = !final && live && Number.isInteger(live.step) && live.step > 0 ? live.step : 0
  const at = final ? r1(sx(total)) : stepNow ? r1(sx(stepNow - 1)) : null
  const sigAt = final ? (sigmas[total] != null ? sigmas[total] : null) : stepNow && sigmas[stepNow - 1] != null ? sigmas[stepNow - 1] : null
  const delAt = !final && stepNow && deltas[stepNow - 1] != null ? deltas[stepNow - 1] : null
  // Step time: one bar per step that has a time, edge to edge, scaled to the
  // slowest step, standing on a baseline.
  const timed = times.map((v, i) => ({ v, i })).filter(t => t.v != null)
  const gap = 2, bw = timed.length ? (W - 2 * pad - gap * (timed.length - 1)) / timed.length : 0
  const bars = timed.map((t, n) => jsx('rect', { x: (pad + n * (bw + gap)).toFixed(2), width: bw.toFixed(2), y: (H - pad - (tMax > 0 ? t.v / tMax : 0) * (H - 2 * pad - 1)).toFixed(2), height: ((tMax > 0 ? t.v / tMax : 0) * (H - 2 * pad - 1)).toFixed(2), className: 'fw-g-bar', 'data-testid': 'fw-g-bar', 'data-step': t.i + 1, 'data-ms': t.v }, t.i))
  const lastMs = timed.length ? timed[timed.length - 1].v : null
  const avgMs = live && live.avg_step_ms != null ? live.avg_step_ms : timed.length ? timed.reduce((a, t) => a + t.v, 0) / timed.length : null
  const timesCap = lastMs != null ? `last ${(lastMs / 1000).toFixed(2)} s${avgMs != null ? ` · avg ${(avgMs / 1000).toFixed(2)} s` : ''}` : '—'
  return jsxs('div', { className: 'fw-graphs', 'data-testid': 'fw-live-graphs', children: [
    jsxs('figure', { className: 'fw-graph', children: [
      jsxs('figcaption', { children: [jsxs('span', { className: 'fw-g-key is-sigma', children: [jsx('svg', { className: 'fw-g-sw', viewBox: '0 0 16 4', 'aria-hidden': 'true', children: jsx('line', { x1: 0, x2: 16, y1: 2, y2: 2, className: 'fw-g-sigma' }) }, 'sw'), 'sigma'] }, 's'), jsxs('span', { className: 'fw-g-key is-delta', children: [jsx('svg', { className: 'fw-g-sw', viewBox: '0 0 16 4', 'aria-hidden': 'true', children: jsx('line', { x1: 0, x2: 16, y1: 2, y2: 2, className: 'fw-g-delta' }) }, 'sw'), 'delta'] }, 'd'),
        jsx('span', { className: 'fw-grow' }, 'g'), jsx('span', { className: 'fw-num-t', 'data-testid': 'fw-g-readout', children: final ? 'Final' : stepNow && sigAt != null ? `Step ${stepNow} · σ ${sigAt.toFixed(3)}${delAt != null ? ` · Δ ${delAt.toFixed(3)}` : ''}` : '—' }, 'v')] }, 'c'),
      jsxs('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Sigma and delta per step, ${deltas.length} of ${total} steps`, children: [
        sigmas.length ? jsx('path', { d: path(sigmas, 0, sMax), className: 'fw-g-sigma', 'data-testid': 'fw-g-sigma', 'data-points': sigmas.length }, 's') : null,
        deltas.length ? jsx('path', { d: path(deltas, 0, dMax), className: 'fw-g-delta', 'data-testid': 'fw-g-delta', 'data-points': deltas.filter(v => v != null).length }, 'd') : null,
        at != null ? jsx('line', { x1: at, x2: at, y1: 0, y2: H, className: 'fw-g-at', 'data-testid': 'fw-g-at' }, 'a') : null,
        at != null && sigAt != null ? jsx('line', { x1: at, x2: at, y1: yOf(sigAt, sMax), y2: yOf(sigAt, sMax), className: 'fw-g-dot is-sigma', 'data-testid': 'fw-g-dot-sigma', 'data-value': sigAt }, 'ds') : null,
        at != null && delAt != null ? jsx('line', { x1: at, x2: at, y1: yOf(delAt, dMax), y2: yOf(delAt, dMax), className: 'fw-g-dot is-delta', 'data-testid': 'fw-g-dot-delta', 'data-value': delAt }, 'dd') : null
      ] }, 'svg')
    ] }, 'sd'),
    jsxs('figure', { className: 'fw-graph', children: [
      jsxs('figcaption', { children: [jsx('span', { children: 'Step time' }, 's'), jsx('span', { className: 'fw-grow' }, 'g'), jsx('span', { className: 'fw-num-t', 'data-testid': 'fw-g-times-cap', children: timesCap }, 'v')] }, 'c'),
      jsxs('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Time per step, ${bars.length} timed steps, ${timesCap}`, 'data-testid': 'fw-g-times', 'data-points': bars.length, children: [
        ...bars,
        jsx('line', { x1: pad, x2: W - pad, y1: H - pad + 0.5, y2: H - pad + 0.5, className: 'fw-g-base', 'data-testid': 'fw-g-base' }, 'base')
      ] }, 'svg')
    ] }, 'st')
  ] })
}

// R2d: a take's stored step history (GET /image/steps), one read per picture,
// frames read on demand while scrubbing. 404 'Not Found' = backend before the restart.
const STEP_HISTORY_CACHE = new Map()
const STEP_HISTORY_CACHE_MAX = 32
function stepSigma(hist, frame) {
  if (!hist || !frame) return null
  if (frame.sigma != null) return frame.sigma
  const sig = hist.sigmas || []
  const v = sig[Math.max(0, frame.step - 1)]
  return v == null ? null : v
}
function stepLabel(hist, frame) {
  if (!hist || !frame) return ''
  const sigma = stepSigma(hist, frame)
  return `Step ${frame.step} / ${hist.total != null ? hist.total : '?'}${sigma != null ? ` · σ ${sigma.toFixed(2)}` : ''}`
}
function useStepHistory({ ownerScope, jobId }) {
  const [, setTick] = useState(0)
  const [scrub, setScrub] = useState(null)
  const [frames, setFrames] = useState({ jobId: '', map: {} })
  useEffect(() => { setScrub(null) }, [jobId])
  useEffect(() => {
    if (!jobId || !ownerScope || !rest) return undefined
    const key = ownerScope + '|' + jobId
    const hit = STEP_HISTORY_CACHE.get(key)
    if (hit && (hit.state === 'ok' || hit.state === 'off' || (hit.state === 'none' && Date.now() - hit.at < 15_000) || hit.state === 'loading')) return undefined
    let stopped = false
    const put = value => {
      STEP_HISTORY_CACHE.set(key, { ...value, at: Date.now() })
      while (STEP_HISTORY_CACHE.size > STEP_HISTORY_CACHE_MAX) STEP_HISTORY_CACHE.delete(STEP_HISTORY_CACHE.keys().next().value)
      if (!stopped) setTick(n => n + 1)
    }
    put({ state: 'loading' })
    rest(`/image/steps?job=${encodeURIComponent(jobId)}&scope=${encodeURIComponent(ownerScope)}`, { method: 'GET', timeoutMs: 15_000 }).then(body => {
      const ok = body && body.schema === 'studio.image-step-history/1' && body.image_producer_job_id === jobId && Array.isArray(body.frames)
      put(ok && body.frames.length ? { state: 'ok', data: body } : { state: 'none' })
    }, error => {
      const text = String((error && error.message) || error)
      const off = ((error && error.statusCode === 404) || /^404\b/.test(text)) && /Not Found/.test(text)
      put({ state: off ? 'off' : 'none' })
    })
    return () => { stopped = true; const cur = STEP_HISTORY_CACHE.get(key); if (cur && cur.state === 'loading') STEP_HISTORY_CACHE.delete(key) }
  }, [jobId, ownerScope])
  const entry = jobId && ownerScope ? STEP_HISTORY_CACHE.get(ownerScope + '|' + jobId) || { state: 'loading' } : { state: 'idle' }
  const hist = entry.state === 'ok' ? entry.data : null
  const list = hist ? hist.frames : []
  const at = scrub && scrub.jobId === jobId && hist ? Math.max(0, Math.min(list.length - 1, scrub.i)) : -1
  const frame = at >= 0 ? list[at] : null
  // Frames are read on demand; the neighbours are read ahead so arrow keys feel instant.
  useEffect(() => {
    if (!hist || at < 0) return undefined
    const want = [at, at + 1, at - 1].filter(i => i >= 0 && i < list.length).map(i => list[i].step)
    for (const step of want) {
      const map = frames.jobId === jobId ? frames.map : {}
      if (map[step]) continue
      setFrames(cur => (cur.jobId === jobId ? { jobId, map: { ...cur.map, [step]: 'loading' } } : { jobId, map: { [step]: 'loading' } }))
      rest(`/image/steps?job=${encodeURIComponent(jobId)}&scope=${encodeURIComponent(ownerScope)}&step=${step}`, { method: 'GET', timeoutMs: 15_000 }).then(body => {
        const f = body && body.frame
        const src = f && f.image_b64 ? `data:${f.mime || 'image/jpeg'};base64,${f.image_b64}` : 'missing'
        setFrames(cur => (cur.jobId === jobId ? { jobId, map: { ...cur.map, [step]: src } } : cur))
      }, () => setFrames(cur => (cur.jobId === jobId ? { jobId, map: { ...cur.map, [step]: 'missing' } } : cur)))
    }
    return undefined
  }, [jobId, at, hist])
  const map = frames.jobId === jobId ? frames.map : {}
  const ready = v => v && v !== 'loading' && v !== 'missing'
  // While the next frame loads, the last loaded one stays (never a flash back to the final picture).
  const lastRef = useRef({ jobId: '', src: '', step: null })
  if (frame && ready(map[frame.step])) lastRef.current = { jobId, src: map[frame.step], step: frame.step }
  const shown = frame && lastRef.current.jobId === jobId && lastRef.current.src ? lastRef.current : null
  const go = i => { if (!hist) return; if (i >= list.length || i == null) setScrub(null); else setScrub({ jobId, i: Math.max(0, i) }) }
  return { state: entry.state, hist, list, at, frame, shown, label: stepLabel(hist, frame), go, back: () => setScrub(null), active: Boolean(frame) }
}

/** The final picture with the last live frame held on top until it has decoded, then a short crossfade. */
function FwSwapImg({ src, holdSrc, alt, onDone }) {
  const [ready, setReady] = useState(holdSrc ? '' : src)
  const [fading, setFading] = useState(false)
  useEffect(() => {
    if (!src) return undefined
    if (!holdSrc) { setReady(src); return undefined }
    let gone = false
    let timer = null
    const finish = () => { if (gone) return; setReady(src); setFading(true); timer = setTimeout(() => { if (!gone) { setFading(false); if (onDone) onDone() } }, 150) }
    const probe = new Image()
    probe.src = src
    ;(probe.decode ? probe.decode() : Promise.resolve()).then(finish, finish)
    return () => { gone = true; if (timer) clearTimeout(timer) }
  }, [src, holdSrc])
  const showPic = Boolean(src && ready === src)
  const showHold = Boolean(holdSrc && (!showPic || fading))
  return [
    showPic ? jsx('img', { src, alt: alt || 'Picture', draggable: false }, 'pic') : null,
    showHold ? jsx('img', { className: cn('fw-hold-img', showPic && 'is-out'), 'data-testid': 'fw-hold-img', src: holdSrc, alt: showPic ? '' : 'Last step of the take, the picture is on its way', draggable: false }, 'hold') : null
  ]
}

/** Info dock: the stored step history of the picture on the canvas, with a scrubber. */
function FwStepHistory({ steps, jobId }) {
  const n = steps.list.length
  const st = steps.state
  if (st === 'idle') return null
  const text = st === 'loading' ? 'Loading steps…' : st === 'off' ? 'Step history not available in this version' : 'No step history for this picture'
  if (!steps.hist) return jsxs('section', { className: 'fw-steps', 'data-testid': 'fw-steps', 'data-state': st, 'data-job': jobId, children: [
    jsx('p', { className: 'fw-steps-h', children: 'Steps' }, 'h'),
    jsx('p', { className: 'fw-faint', 'data-testid': 'fw-steps-none', children: text }, 't')
  ] })
  const hist = steps.hist
  const graphLive = { total: hist.total, sigmas: hist.sigmas, deltas: hist.deltas, step_times: hist.step_times, avg_step_ms: null, step: steps.frame ? steps.frame.step : hist.total, final: !steps.frame }
  // Like KJNodes' preview node: hovering the graphs shows that step on the
  // canvas, leaving them shows the final picture again. Arrow keys do the same
  // for the keyboard (Home = first step, Esc/End = final).
  const total = hist.total != null && hist.total > 0 ? hist.total : Math.max(1, n - 1)
  const nearest = k => { let best = 0; steps.list.forEach((f, i) => { if (Math.abs(f.step - k) < Math.abs(steps.list[best].step - k)) best = i }); return best }
  // The step under the pointer, measured on the graph it is over: sigma/delta
  // draws step k at x = 3 + (k-1)/total * 214; step-time draws one bar per timed step.
  const hoverAt = event => {
    const svg = event.target && event.target.closest ? event.target.closest('svg[role="img"]') : null
    if (!svg || !n) return
    const r = svg.getBoundingClientRect()
    let k
    if (svg.dataset.testid === 'fw-g-times') {
      const bars = [...svg.querySelectorAll('[data-testid="fw-g-bar"]')]
      if (!bars.length) return
      let best = bars[0], dist = Infinity
      for (const b of bars) { const br = b.getBoundingClientRect(); const d = Math.abs(event.clientX - (br.left + br.width / 2)); if (d < dist) { dist = d; best = b } }
      k = Number(best.dataset.step)
    } else {
      const x = ((event.clientX - r.left) / Math.max(1, r.width)) * 220
      // Past the last step (half way to the axis end) is the final picture.
      if (x >= 3 + ((total - 0.5) / total) * 214) { if (steps.at !== -1) steps.back(); return }
      k = Math.max(1, Math.min(total, Math.round(((x - 3) / 214) * total) + 1))
    }
    const i = nearest(k)
    if (i !== steps.at) steps.go(i)
  }
  const onKey = event => {
    const i = steps.at
    if (event.key === 'ArrowRight') { event.preventDefault(); steps.go(i < 0 ? n : i + 1) }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); steps.go(i < 0 ? n - 1 : Math.max(0, i - 1)) }
    else if (event.key === 'Home') { event.preventDefault(); steps.go(0) }
    else if (event.key === 'End' || event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); steps.back() }
  }
  return jsxs('section', { className: 'fw-steps', 'data-testid': 'fw-steps', 'data-state': 'ok', 'data-job': jobId, children: [
    jsxs('p', { className: 'fw-steps-h', children: ['Steps', jsx('span', { className: 'fw-faint fw-num-t', children: hist.total == null ? `${n} pictures` : n >= hist.total + 1 ? `${hist.total} steps` : `${hist.total} steps · ${n} kept` }, 'c')] }, 'h'),
    jsx('div', { className: 'fw-steps-hover', 'data-testid': 'fw-scrub', tabIndex: 0, role: 'group', 'aria-label': steps.frame ? `Step history, ${steps.label}` : 'Step history, final picture', 'data-step': steps.frame ? steps.frame.step : '', onPointerMove: hoverAt, onPointerLeave: steps.back, onBlur: steps.back, onKeyDown: onKey, children: jsx(FwLiveGraphs, { live: graphLive }, 'g') }, 'g')
  ] })
}

export { FwLiveGraphs, FwStepHistory, FwSwapImg, LIVE_MAX_POLLS, NO_LIVE_PICTURE, LIVE_POLL_IDLE_MS, LIVE_POLL_MS, STEP_HISTORY_CACHE, STEP_HISTORY_CACHE_MAX, fmtSeconds, liveOverlayLine, liveSizeLine, liveWhy, stepLabel, stepSigma, useLivePreview, useStepHistory };
