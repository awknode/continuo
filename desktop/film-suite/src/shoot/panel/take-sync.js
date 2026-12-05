// Video page, Take tab: the Sync row (lane w6-scene item 4). The take's sync from the scene engine
// (POST /scene/analyse + /scene/map, the agent's continuo_scene_analyse / continuo_scene_read, the same
// JSON): "+2 f · 83 ms" (sound late is +), "Offset only" on songs or when a property cannot be measured,
// "Not installed" without the engine. Drift and frozen-mouth windows become marks on the take's scrub bar
// (click = jump the take there). "Measure sync" runs the engine once; a map Hermes measured shows as well.
import { projectRefForContext } from "../../project/context/project-state-keys.js";
import { $shootContext } from "../../shared/api/state.js";
import { useValue } from "@hermes/plugin-sdk";
import { rest } from "../../shared/api/runtime.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

const REASON = { music: 'song: confidence is not usable, only the offset', foreign: 'the sound does not match the mouth', drift_not_measurable: 'too little speech to measure drift' }

const UNAVAILABLE = { no_face: 'No face', no_sound: 'No sound', no_comfyui: 'No ComfyUI' }

/** The row's text from a studio.scene-map/1 sync block (one function for the row, its tooltip and the agent). */
function syncSummary(map) {
  if (!map) return { state: 'none', text: 'Not measured', tip: 'Measure sync with the scene engine' }
  if (map.engine && map.engine.state === 'not_installed') return { state: 'not_installed', text: 'Not installed', tip: 'The scene engine is not installed on this machine' }
  const s = map.sync
  if (!s) return { state: 'none', text: 'Not measured', tip: 'Measure sync with the scene engine' }
  if (!s.available) return { state: 'unavailable', text: UNAVAILABLE[s.reason] || 'No sound', tip: s.reason === 'no_comfyui' ? 'Sync needs the ComfyUI folder' : 'Sync needs a face and sound' }
  const extra = []
  if (s.foreign) extra.push('Foreign sound')
  else if (s.offset_only) extra.push('Offset only')
  if (s.drift && s.drift.found) extra.push(`drift ${s.drift.frames > 0 ? '+' : ''}${Number(s.drift.frames).toFixed(1).replace(/\.0$/, '')} f`)
  if (s.frozen && s.frozen.length) extra.push(`still mouth ×${s.frozen.length}`)
  const tip = ['Sound vs picture, + = sound late', s.offset_only && REASON[s.offset_only_reason] ? `Offset only: ${REASON[s.offset_only_reason]}` : ''].filter(Boolean).join(' · ')
  return { state: s.foreign ? 'foreign' : s.offset_only ? 'offset_only' : 'ok', text: [s.text, ...extra].join(' · '), tip }
}

/** Still-mouth windows as seconds ranges on the take's clock. Drift belongs to the whole take: it is
 * named in the Sync row, never a mark (a full-length mark read as a second progress bar and hid the windows). */
function syncMarks(map) {
  const s = map && map.sync
  if (!s || !s.available) return []
  return (s.frozen || []).map(f => ({ kind: 'frozen', start: f.start.s, end: f.end.s, label: `Still mouth ${f.start.s.toFixed(2)}–${f.end.s.toFixed(2)} s` }))
}

/** The Video page's own slot this Sync row sits in (our `.fsp-slot`, else the `.fsh` frame): the scrub bar and the
 * player are looked up there, never from `document` (catalog rule 8). */
function shootScope(row) {
  return row && row.closest ? (row.closest('.fsp-slot') || row.closest('.fsh')) : null
}

/** Plain-DOM marks over the shown take's scrub bar (the player belongs to the Video page). */
function useScrubMarks(marks, duration, rowRef) {
  useEffect(() => {
    const scope = shootScope(rowRef.current)
    const scrub = scope && scope.querySelector('[data-testid="fsh-scrub"]')
    if (!scrub || !marks.length || !(duration > 0)) return undefined
    const host = scrub.parentElement
    const layer = document.createElement('div')
    layer.className = 'fsh-sync-marks'
    layer.dataset.testid = 'fsh-sync-marks'
    const place = () => {
      const a = scrub.getBoundingClientRect(), b = host.getBoundingClientRect()
      Object.assign(layer.style, { left: `${a.left - b.left}px`, top: `${a.top - b.top - 6}px`, width: `${a.width}px` })
    }
    for (const m of marks) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `fsh-sync-mark is-${m.kind}`
      el.dataset.testid = 'fsh-sync-mark'
      el.dataset.kind = m.kind
      el.dataset.start = String(m.start)
      el.title = m.label
      el.setAttribute('aria-label', m.label)
      el.style.left = `${(Math.max(0, m.start) / duration) * 100}%`
      el.style.width = `${Math.max(0.6, ((Math.min(duration, m.end) - m.start) / duration) * 100)}%`
      el.addEventListener('click', () => {
        const video = scope.querySelector('[data-testid="fsh-video"]')
        if (video) { video.pause(); video.currentTime = m.start }
      })
      layer.appendChild(el)
    }
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative'
    host.appendChild(layer)
    place()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    if (ro) ro.observe(host)
    return () => { if (ro) ro.disconnect(); layer.remove() }
  }, [JSON.stringify(marks), duration])
}

/** The Take tab's Sync row of a done take. */
function FshTakeSync({ wb, job }) {
  const [map, setMap] = useState(null)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  // The Video page's project: the workbench's, else the page context's (as Compare… reads it).
  const context = useValue($shootContext)
  const ref = projectRefForContext(wb.activeProject || (context && context.project) || null)
  const id = job && job.id
  useEffect(() => {
    if (!ref || !id) return undefined
    let live = true
    void rest('/scene/map', { method: 'POST', body: { project_ref: ref, take_id: id } }).then(out => { if (live && out && out.map) setMap(out.map) }).catch(() => {})
    return () => { live = false }
  }, [id, ref && ref.project_id])
  const [dur, setDur] = useState(0)
  const rowRef = useRef(null)
  useEffect(() => {
    const scope = shootScope(rowRef.current)
    const video = scope && scope.querySelector('[data-testid="fsh-video"]')
    if (!video) return undefined
    const read = () => setDur(Number.isFinite(video.duration) ? video.duration : 0)
    read(); video.addEventListener('loadedmetadata', read); video.addEventListener('durationchange', read)
    return () => { video.removeEventListener('loadedmetadata', read); video.removeEventListener('durationchange', read) }
  }, [id])
  useScrubMarks(syncMarks(map), dur || (map && map.clock ? map.clock.seconds : 0), rowRef)
  if (!ref || !id) return null
  const measure = async () => {
    if (busy) return
    setBusy(true); setIssue('')
    try {
      let out = await rest('/scene/analyse', { method: 'POST', body: { project_ref: ref, take_id: id, parts: ['sync', 'motion'], refresh: Boolean(map && map.sync) }, timeoutMs: 60_000 })
      for (let i = 0; out && out.state === 'running' && out.job_id && i < 900; i++) {
        await new Promise(r => setTimeout(r, 1000))
        out = await rest('/scene/map', { method: 'POST', body: { job_id: out.job_id } })
      }
      if (out && out.map) setMap(out.map)
      else setIssue((out && out.error && out.error.message) || 'Sync could not be measured.')
    } catch (error) {
      setIssue(String((error && error.message) || error))
    } finally { setBusy(false) }
  }
  const sum = syncSummary(map)
  // One key/value row like the Take facts (fw-meta grid: key left, value right), then the action as a button.
  return jsxs('div', { ref: rowRef, className: 'fsh-sync', 'data-testid': 'fsh-take-sync', 'data-state': busy ? 'measuring' : sum.state, children: [
    jsxs('dl', { className: 'fw-meta fsh-sync-row', children: [
      jsx('dt', { className: 'fsh-sync-k', children: 'Sync' }, 'k'),
      jsx('dd', { className: 'fsh-sync-v', 'data-testid': 'fsh-take-sync-value', title: sum.tip, children: busy ? 'Measuring…' : sum.text }, 'v')] }, 'kv'),
    sum.state === 'not_installed' ? null : jsx(FwButton, { 'data-testid': 'fsh-take-sync-measure', disabled: busy, title: 'Measure sound vs picture with the scene engine', onClick: () => void measure(), children: 'Measure sync' }, 'b'),
    issue ? jsx('span', { className: 'fsh-why', role: 'alert', 'data-testid': 'fsh-take-sync-issue', children: issue }, 'e') : null
  ] })
}

const FSH_SYNC_CSS = `
.fsh-sync{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;width:100%}
.fsh-sync-row{width:100%}
.fsh-sync-v{font-variant-numeric:tabular-nums}
.fsh-sync[data-state="foreign"] .fsh-sync-v{color:var(--fw-warn)}
.fsh-sync .fw-btn{min-height:var(--fw-ctl-h,1.75rem)}
.fsh-sync-marks{position:absolute;height:.375rem;pointer-events:none;z-index:2}
.fsh-sync-mark{position:absolute;top:0;height:.375rem;min-width:4px;padding:0;border:0;border-radius:var(--fw-r0,2px);pointer-events:auto;cursor:pointer;background:var(--fw-warn);box-shadow:0 0 0 1px var(--fw-on-warn)}
.fsh-sync-mark:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
`

export { FSH_SYNC_CSS, FshTakeSync, syncMarks, syncSummary };
