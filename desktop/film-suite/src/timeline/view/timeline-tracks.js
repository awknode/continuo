// The track area: canvas lanes (ruler, markers, V2, V1, music), DOM slider
// handle for the playhead, horizontal scroll, zoom, and hand editing (T2b):
// drag an edge (trim; ripple on V1), the cut itself (roll; Alt anywhere on the cut
// zone), Ctrl+drag a clip body (slip). The drag previews through the bundled ops twin;
// one apply is sent on release (R-commit). Geometry: x = (frame - start) * ppf.
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FIT_PAD, drawTimeline, onHermesMarkReady, trackRows } from "./timeline-draw.js";
import { formatTimecode, itemAt } from "./timeline-model.js";
import { dragOrigin, dragReadout, editLabel, editOp, hitAt, hitCursor, movingIds, rowAt } from "./timeline-hit.js";
import { snapFrame, snapTargets } from "./timeline-snap.js";
import { TrackToggles } from "./timeline-menu.js";
import { contextMenu, drop, dragOver, selIds, startMarquee, startMove, toggleSelect } from "./timeline-gestures.js";
import { resolvePalette, watchTheme } from "./timeline-palette.js";
import { SoundAdd, SoundHead } from "./timeline-sound-ui.js";
import { soundHit } from "./timeline-sound.js";
import { startFade, startGain } from "./timeline-sound-gestures.js";
import { volumeHit } from "./timeline-volume-keys.js";
import { addKeyAt, removeKey, startKeyDrag } from "./timeline-volume-gestures.js";
import { markerAt, startMarkerDrag } from "./timeline-pro-ui.js";
import { $subEdit, SubInlineEditor, SubsHead, SubsMenu, startSubDrag, subHit, subsRow } from "../subtitles/subtitles-track.js";

const PPF_MAX = 24
const DRAG_START_PX = 3
// A clip narrower than this on screen gets the "Z zooms to this clip" hint (C3 amendment).
const SMALL_CLIP_PX = 24
// The 496 view's first zoom over Fit (lane w4-cutdel item 1).
const COMPACT_ZOOM = 2

function clampStart(start, ppf, width, total) {
  const span = width / ppf
  const max = Math.max(0, total + Math.max(24, total * 0.05) - span)
  return Math.max(0, Math.min(max, start))
}

function TimelineTracks({ model, music, posters, playhead, onSeek, selection, onSelect, hermesIds, marks, viewRef, extra = 0, edit = null, empty = null, soundPeaks = null, project = null, compact = false, clipSound = true, readOnly = false, fitRange = null, children: extraKids = null, subs = null }) {
  const lanesRef = useRef(null)
  const canvasRef = useRef(null)
  const scrollRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [view, setView] = useState({ start: 0, ppf: 2, fitted: false })
  const [drag, setDrag] = useState(null) // { snap, limit, text } while an edit drag runs
  const [cursor, setCursor] = useState('default')
  const hoverRef = useRef(null)
  // The canvas palette from the running theme (item 3): resolved on mount and on every theme change.
  const [palette, setPalette] = useState(null)
  useLayoutEffect(() => {
    const read = () => setPalette(resolvePalette(lanesRef.current))
    read()
    return watchTheme(read)
  }, [])
  // Lane w39-p2-mark: the Nous mark on Hermes' clips is a picture; the canvas repaints once it has decoded.
  const [, setMarkTick] = useState(0)
  useEffect(() => onHermesMarkReady(() => setMarkTick(n => n + 1)), [])
  // Lane p12-cutb (owner answer 2): the read-only strip (Deliver) has no Markers row when the cut has no markers.
  const rows = trackRows(model, extra, { compact, clipSound, markers: !(readOnly && model && !model.markers.length), subs: subsRow(subs) })
  // Lane w23-subs: a cue being dragged on ST1 (local preview until the one write lands).
  const [subPreview, setSubPreview] = useState(null)
  const total = model ? Math.max(model.total, fitRange ? fitRange[1] : 0) : 0
  // Fit = the cut (picture), not the song behind it (D8); the scroll range still spans the song.
  // Lane p12-cutb (owner answer 3): Deliver fits its strip to the render range [a, b) instead (black tail included).
  const fitFrom = fitRange ? fitRange[0] : 0
  const fitFrames = fitRange ? Math.max(1, fitRange[1] - fitRange[0]) : model ? (model.cutEnd > 0 ? model.cutEnd : total) : 0
  // Lane p13b-cut (CUT-117; Resolve Zoom to fit, Premiere Zoom to sequence): a range fit keeps FIT_PAD at both ends, so the
  // playhead on OUT (its head included) and the ruler label at IN stay whole; the view starts FIT_PAD before IN.
  const fitPpf = w => Math.min(PPF_MAX, Math.max(0.02, (w - (fitRange ? 2 * FIT_PAD : 8)) / (fitRange ? fitFrames : Math.max(24, fitFrames))))
  const fitStart = w => (fitRange ? fitFrom - FIT_PAD / fitPpf(w) : fitFrom)
  // Lane p7-cut (CUT-100): the whole timeline to its end, the song included (Resolve's Fit). The opening view stays the
  // picture (clips readable); Fit the cut (Shift+Z) on a view already fitted to the picture fits the whole timeline.
  const allFrames = model ? Math.max(fitFrames, model.length || total) : 0
  const allPpf = w => Math.min(PPF_MAX, Math.max(0.02, (w - 8) / Math.max(24, allFrames)))

  useLayoutEffect(() => {
    const node = lanesRef.current
    if (!node || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(entries => setWidth(Math.floor(entries[0] ? entries[0].contentRect.width : node.clientWidth)))
    observer.observe(node)
    setWidth(Math.floor(node.clientWidth))
    return () => observer.disconnect()
  }, [])
  // First paint (and a new cut) fits the whole cut into the lanes; a resize keeps a fitted view fitted.
  const fitKey = model ? (project && project.project_id ? project.project_id + '/' : '') + model.id : ''
  // At 496 (compact, board E5-A) the first view zooms in: half the cut fills the lanes, from the playhead's
  // half (Fit, Shift+Z, still shows the whole cut).
  const firstView = w => {
    if (!compact || fitRange) return { start: fitStart(w), ppf: fitPpf(w), fitted: true }
    const ppf = Math.min(PPF_MAX, fitPpf(w) * COMPACT_ZOOM)
    return { start: clampStart(playhead - (w * 0.1) / ppf, ppf, w, total), ppf, fitted: false }
  }
  const fitRangeKey = fitRange ? fitRange[0] + '-' + fitRange[1] : ''
  useEffect(() => { if (width > 0 && model) setView(firstView(width)) }, [width > 0, fitKey, compact, fitRangeKey])
  useEffect(() => { if (width > 0 && model) setView(v => (v.fitted === 'all' ? { start: 0, ppf: allPpf(width), fitted: 'all' } : v.fitted ? { start: fitStart(width), ppf: fitPpf(width), fitted: true } : v)) }, [width])

  const zoom = (factor, around) => setView(v => {
    const ppf = Math.min(PPF_MAX, Math.max(fitPpf(width) / 4, v.ppf * factor))
    const anchor = around === undefined ? playhead : around
    const ax = (anchor - v.start) * v.ppf
    const inView = ax >= 0 && ax <= width
    const start = inView ? anchor - ax / ppf : anchor - width / (2 * ppf)
    return { start: clampStart(start, ppf, width, total), ppf, fitted: false }
  })
  const fit = () => setView(v => (v.fitted === true && allFrames > fitFrames ? { start: 0, ppf: allPpf(width), fitted: 'all' } : { start: 0, ppf: fitPpf(width), fitted: true }))
  // Zoom so frames [a, b) fill a third of the lanes, centred (Z: zoom to the selection).
  const zoomTo = (a, b) => {
    if (!width || !(b > a)) return
    const ppf = Math.min(PPF_MAX, Math.max(fitPpf(width) / 4, width / ((b - a) * 3)))
    setView({ start: clampStart((a + b) / 2 - width / (2 * ppf), ppf, width, total), ppf, fitted: false })
  }
  // Keep the playhead in view while it moves (page-turn, like Resolve).
  // Lane p13-cut (CUT-117; Resolve Deliver never re-fits at OUT): a view fitted to its range (Deliver's render range)
  // holds still while the playhead is inside that range, its last frame included (at < 2 px per frame the last
  // frame's x lies past width - 2 and the base page-turned there).
  useEffect(() => {
    if (!width) return
    setView(v => {
      const x = (playhead - v.start) * v.ppf
      if (x >= 0 && x <= width - 2) return v
      if (fitRange && v.fitted === true && playhead >= fitFrom && playhead < fitFrom + fitFrames) return v
      return { ...v, start: clampStart(playhead - width * 0.1 / v.ppf, v.ppf, width, total) }
    })
  }, [playhead, width])
  if (viewRef) viewRef.current = { zoomIn: () => zoom(1.5), zoomOut: () => zoom(1 / 1.5), fit, zoomTo, view, width, hovered: () => hoverRef.current }

  // Paint (measured around the draw call; the last time is on the canvas for checks).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !width) return
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1
    const w = Math.max(1, width), h = rows.height
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px'
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const stats = { ruler: [], labelled: [], tiles: [], brackets: [], sounds: [], links: [], transitions: [], clipWaves: [], rates: [], hermes: [], hermesMarkers: [], subs: [] }
    const t0 = performance.now()
    const painted = drawTimeline(ctx, {
      model, view: { start: view.start, ppf: view.ppf, width: w }, rows, music, posters: posters.images,
      selectedClip: selection && selection.kind === 'clip' ? selection.id : null, selectedSet: selection && selection.kind === 'clips' ? new Set(selection.ids) : null, selectedCut: selection && selection.kind === 'cut' ? selection.frame : null,
      selectedEdge: selection && selection.kind === 'edge' ? selection : null, hermesIds, marks, drag, stats, palette, soundPeaks,
      subtitles: { selected: selection && selection.kind === 'sub' ? selection.id : null, preview: subPreview }, compact
    })
    const ms = performance.now() - t0
    canvas.dataset.drawMs = ms.toFixed(3)
    canvas.dataset.painted = String(painted)
    // Test hook: the narrowest tile that got a label (D10: never below 40 px).
    canvas.dataset.labelMin = stats.labelled.length ? String(Math.min(...stats.labelled)) : ''
    // Test hook: every painted clip tile with its width and the name text drawn on it (D10).
    canvas.dataset.tiles = JSON.stringify(stats.tiles)
    // Test hook: the trim brackets drawn ([{ id, edge }]).
    canvas.dataset.brackets = JSON.stringify(stats.brackets)
    // Test hook: every painted sound clip (gain line y, fade handle x, name and gain drawn, waveform columns) and linked pictures.
    canvas.dataset.sounds = JSON.stringify(stats.sounds)
    canvas.dataset.links = JSON.stringify(stats.links)
    canvas.dataset.transitions = JSON.stringify(stats.transitions)
    // Test hook (lane w3-cut): picture clips' own-sound bands and rate badges as painted.
    canvas.dataset.clipWaves = JSON.stringify(stats.clipWaves)
    canvas.dataset.rates = JSON.stringify(stats.rates)
    // Test hook (lane w4-cutdel): the clips drawn with Hermes' dashed outline.
    canvas.dataset.hermes = JSON.stringify(stats.hermes)
    // Test hook (lane w39-p2-mark): Hermes' markers as painted ({ id, badge: 'mark' | 'pending', bx, by, variant }).
    canvas.dataset.hermesMarkers = JSON.stringify(stats.hermesMarkers)
    canvas.dataset.rows = JSON.stringify(rows.rows.map(r => r.key))
    // Test hook (lane p13b-cut): the ruler labels as painted ({ x, w, text }).
    canvas.dataset.ruler = JSON.stringify(stats.ruler)
    // Test hook (lane w23-subs): the ST1 cues as painted ({ id, x, w, start, end, text (the cue's lines), drawn (the text painted), sel, qc, by }).
    canvas.dataset.subs = JSON.stringify(stats.subs)
    canvas.dataset.draws = String(Number(canvas.dataset.draws || 0) + 1)
    // Test hook: the palette this frame was drawn with (resolved theme colours).
    canvas.dataset.palette = palette ? JSON.stringify({ bg: palette.bg, lane: palette.lane, text: palette.text, text2: palette.text2, edge: palette.edge, take: palette.take, sel: palette.sel, trim: palette.trim, wave: palette.wave, hermes: palette.hermes }) : ''
  })

  // Horizontal scroll bar <-> view start.
  // Lane p13b-cut: a padded fit may start before frame 0 (scroll 0) and end past the scroll range's end (+ FIT_PAD).
  const contentW = Math.max(width, Math.ceil((total + Math.max(24, total * 0.05)) * view.ppf) + (fitRange ? FIT_PAD : 0))
  useEffect(() => { const s = scrollRef.current, to = Math.max(0, view.start * view.ppf); if (s && Math.abs(s.scrollLeft - to) > 1) s.scrollLeft = to }, [view.start, view.ppf, contentW])
  const onScroll = event => { const left = event.currentTarget.scrollLeft; setView(v => (Math.abs(left - Math.max(0, v.start * v.ppf)) <= 1 ? v : { ...v, start: clampStart(left / v.ppf, v.ppf, width, total), fitted: false })) }
  const onWheel = event => {
    if (event.ctrlKey || event.metaKey) { event.preventDefault(); const r = lanesRef.current.getBoundingClientRect(); zoom(event.deltaY < 0 ? 1.25 : 0.8, view.start + (event.clientX - r.left) / view.ppf); return }
    const dx = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0
    if (dx) setView(v => ({ ...v, start: clampStart(v.start + dx / v.ppf, v.ppf, width, total), fitted: false }))
  }

  // Pointer: ruler scrubs; tracks select a clip, an edge or a cut, and drag edits them.
  const frameAt = clientX => { const r = lanesRef.current.getBoundingClientRect(); return Math.max(0, Math.min(Math.max(0, total - 1), Math.floor(view.start + (clientX - r.left) / view.ppf))) }
  const scrub = event => {
    const target = event.currentTarget
    onSeek(frameAt(event.clientX))
    if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
    const move = e => onSeek(frameAt(e.clientX))
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up) }
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up)
  }
  const local = event => { const r = lanesRef.current.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top } }
  const selectHit = hit => {
    if (hit.kind === 'cut') onSelect({ kind: 'cut', frame: hit.frame })
    else if (hit.kind === 'edge' && hit.item.type === 'clip') onSelect({ kind: 'edge', id: hit.item.id, edge: hit.edge })
    else if (hit.kind === 'body' && hit.item.type === 'clip') onSelect({ kind: 'clip', id: hit.item.id })
    else onSelect(null)
  }
  // One edit drag: frozen view and hit, local preview per move, one commit on release.
  const startEdit = (event, hit, mode, click = () => selectHit(hit)) => {
    // mode: false (trim / roll), true or 'slip' (slip the source), 'slide' (slide between neighbours).
    const slide = mode === 'slide', slip = mode === true || mode === 'slip' || slide
    const target = event.currentTarget
    const frozen = { start: view.start, ppf: view.ppf }
    const x0 = local(event).x
    const origin = slip ? null : dragOrigin(hit)
    const targets = !slip && edit.snapOn ? snapTargets(model, { music: edit.beatsOn === false ? null : music, playhead, skip: movingIds(model, hit) }) : []
    const clipFrames = hit.kind === 'cut' ? Math.min(hit.left.duration, hit.right.duration) : hit.item.duration
    let moved = false, last = null
    if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
    const compute = e => {
      const dx = local(e).x - x0
      if (!moved && Math.abs(dx) < DRAG_START_PX) return null
      // The drag picks what it edits: the selection shows it from the first move, not on release.
      if (!moved) selectHit(hit)
      moved = true
      const raw = Math.round(dx / frozen.ppf)
      let delta = raw, snap = null
      if (!slip) {
        const s = e.altKey ? { frame: origin + raw, target: null } : snapFrame(origin + raw, targets, { ppf: frozen.ppf, clipFrames, kind: 'trim' })
        delta = s.frame - origin; snap = s.target
      }
      const op = editOp(hit, delta, { slip: slip && !slide, slide, rate: model.rate })
      const clamp = op && op.delta ? edit.clamp(op) : { requested: 0, applied: 0 }
      return { op, clamp, snap }
    }
    const move = e => {
      const out = compute(e)
      if (!out) return
      last = out
      const { op, clamp, snap } = out
      if (clamp && clamp.applied) edit.preview([{ ...op, delta: clamp.applied }]); else edit.clearPreview()
      const limited = Boolean(clamp && clamp.applied !== clamp.requested)
      // A rolled cut is highlighted where it goes, not where it was.
      setDrag({ snap: snap ? snap.frame : null, limit: limited && !slip ? origin + clamp.applied : null, cut: hit.kind === 'cut' && !slip ? origin + ((clamp && clamp.applied) || 0) : null, text: dragReadout(hit, op, clamp, snap, model) })
    }
    const detach = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel) }
    const up = () => {
      detach(); setDrag(null)
      if (!moved) { click(); return }
      const out = last
      if (!out || !out.clamp || !out.clamp.applied) { edit.clearPreview(); return }
      const op = { ...out.op, delta: out.clamp.applied }
      selectHit(hit)
      void edit.commit([op], editLabel(hit, op))
    }
    const cancel = () => { detach(); setDrag(null); edit.clearPreview() }
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
  }
  const onPointerDown = event => {
    if (!model || event.button !== 0) return
    // Read-only (Deliver, lane p12-cut, charter cut decision 1): a press only moves the playhead.
    if (readOnly) { scrub(event); return }
    const { x, y } = local(event)
    const hit = hitAt(model, rows, view, x, y, { alt: event.altKey })
    // A marker's flag drags it (move_marker on release); a click elsewhere on the row scrubs.
    if (hit.kind === 'markers' && edit && edit.enabled) { const m = markerAt(model, view, x); if (m) { startMarkerDrag(gctx(), event, m, frameAt); return } }
    // A1 (the V1 clips' own sound): a click on a band selects its clip; elsewhere on the row it scrubs.
    if (hit.kind === 'clipsound') { const row = rowAt(rows, y), item = row ? itemAt(row.story, Math.floor(view.start + x / view.ppf)) : null; if (item && item.type === 'clip' && item.hasAudio) onSelect({ kind: 'clip', id: item.id }); else scrub(event); return }
    // Lane w23-subs: ST1. A cue's body drags it (move), its edges trim it (set_times), a click selects it; elsewhere scrubs.
    if (hit.kind === 'subs') { const sh = subs && subs.data ? subHit(subs.data, view, x) : null; if (sh && edit && edit.enabled && !subs.busy) startSubDrag({ ...gctx(), data: subs.data, apply: subs.apply, say: subs.say, setPreview: setSubPreview, onDrag: t => edit.onDrag && edit.onDrag(t) }, event, sh); else if (sh) onSelect({ kind: 'sub', id: sh.cue.id }); else scrub(event); return }
    if (hit.kind === 'ruler' || hit.kind === 'markers' || hit.kind === 'music' || hit.kind === 'none') { scrub(event); return }
    const ctrl = event.ctrlKey || event.metaKey
    const editable = edit && edit.enabled
    // A sound clip's gain line and fade handles come before its edges and body (direct manipulation).
    // Shift on the gain line = a fine drag (0.1 dB per px); elsewhere Shift+click keeps adding to the selection.
    // Volume keys (lane fs-duck) come first: a key dot drags (Alt+click removes it); Alt+click on a
    // sound clip adds a key; the volume line of a keyed clip is not the plain gain line.
    const vh = hit.item && hit.item.sound && editable && !ctrl && hit.kind !== 'edge' ? volumeHit(hit.row, hit.item, view, x, y, model.fps, { alt: event.altKey }) : null
    if (vh && hit.track.locked) { selectHit(hit); edit.say(`${hit.track.id} is locked`); return }
    if (vh && vh.kind === 'vkey') { if (event.altKey) removeKey(gctx(), hit, vh.key); else startKeyDrag(gctx(), event, hit, vh.key); return }
    if (vh && vh.kind === 'vline' && event.altKey) { addKeyAt(gctx(), event, hit); return }
    const keyed = hit.item && hit.item.sound && hit.item.volumeKeys && hit.item.volumeKeys.length
    const sh0 = hit.item && hit.item.sound && editable && !ctrl && !(keyed && vh) ? soundHit(hit.row, hit.item, view, x, y) : null
    const sh = sh0 && (!event.shiftKey || sh0.kind === 'gain') ? sh0 : null
    if (sh && hit.track.locked) { selectHit(hit); edit.say(`${hit.track.id} is locked`); return }
    if (sh && sh.kind === 'gain') { startGain(gctx(), event, hit); return }
    if (sh && sh.kind === 'fade') { startFade(gctx(), event, hit, sh.edge); return }
    const ctx = gctx()
    const isClip = hit.item && hit.item.type === 'clip'
    // The tool row (lane w3-cut): Blade cuts the clicked track there; Slip / Slide drag a body;
    // Trim never moves a body. Edges and cuts trim / roll with every tool but Blade.
    const tool = edit && edit.tool ? edit.tool : 'select'
    if (editable && isClip && !event.shiftKey && !ctrl && tool === 'blade' && (hit.kind === 'body' || hit.kind === 'edge') && !hit.track.locked) {
      const at = Math.round(view.start + x / view.ppf)
      if (at <= hit.item.start || at >= hit.item.end) { selectHit(hit); return }
      void edit.commit([{ op: 'split', at_frame: at, tracks: [hit.track.id] }], `Blade ${hit.item.label} at ${formatTimecode(model.startTc + at, model.rate)}`)
      return
    }
    if (editable && isClip && !event.shiftKey && !ctrl && hit.kind === 'body' && !hit.track.locked && !hit.item.sound) {
      if (tool === 'slide') { if (hit.track.role === 'storyline') startEdit(event, hit, 'slide'); else { selectHit(hit); edit.say('Slide moves a V1 clip between its neighbours') } return }
      if (tool === 'slip' && !hit.item.still) { startEdit(event, hit, 'slip'); return }
      if (tool === 'trim') { selectHit(hit); return }
    }
    // Shift+click adds; Ctrl+click toggles, Ctrl+drag slips (a Ctrl press decides on release).
    if (isClip && event.shiftKey) { toggleSelect(ctx, hit, { ctrl: false }); return }
    if (editable && hit.track && hit.track.locked && hit.kind !== 'empty') { selectHit(hit); edit.say(`${hit.track.id} is locked`); return }
    if (editable && (hit.kind === 'edge' || hit.kind === 'cut') && !ctrl) { startEdit(event, hit, false); return }
    if (editable && hit.kind === 'body' && ctrl && isClip && !hit.item.still) { startEdit(event, hit, true, () => toggleSelect(ctx, hit, { ctrl: true })); return }
    if (isClip && ctrl) { toggleSelect(ctx, hit, { ctrl: true }); return }
    if (editable && hit.kind === 'body' && isClip) { startMove(ctx, event, hit, () => selectHit(hit)); return }
    if (hit.kind === 'empty' || (hit.kind === 'body' && hit.item.type === 'gap')) { startMarquee(ctx, event, { x, y }); return }
    selectHit(hit)
  }
  const gctx = () => ({ model, rows, view, music: edit && edit.beatsOn === false ? null : music, playhead, selection, onSelect, edit, local, setDrag, selectHit })
  const onDoubleClick = event => {
    if (!model || !edit || !edit.enabled) return
    const { x, y } = local(event)
    const hit = hitAt(model, rows, view, x, y)
    // Lane w23-subs (FCP: double-click a caption types into it): the inline editor over the cue.
    if (hit.kind === 'subs') { const sh = subs && subs.data ? subHit(subs.data, view, x) : null; if (sh) { onSelect({ kind: 'sub', id: sh.cue.id }); $subEdit.set({ id: sh.cue.id }) } return }
    const vh = hit.item && hit.item.sound ? volumeHit(hit.row, hit.item, view, x, y, model.fps) : null
    if (vh && vh.kind === 'vkey' && !hit.track.locked) { removeKey(gctx(), hit, vh.key); return }
    if (vh) return // a keyed clip's line: double-click does not reset the clip gain under it
    const sh = hit.item && hit.item.sound ? soundHit(hit.row, hit.item, view, x, y) : null
    if (sh && sh.kind === 'gain' && !hit.track.locked && hit.item.gainDb !== 0) void edit.commit([{ op: 'set_gain', clip: hit.item.id, gain_db: 0 }], `Gain ${hit.item.label} 0 dB`)
  }

  // Hover names what is under the pointer (canvas text can be cut short on small tiles) and sets the cursor.
  const [hover, setHover] = useState('')
  const onPointerMove = event => {
    if (!model || event.buttons) return
    const { x, y } = local(event)
    const row = rowAt(rows, y)
    // Lane w23-subs: a cue on ST1 names itself (text, in, length) and its edges show the trim cursor.
    if (row && row.key === 'subs') { const sh = subs && subs.data ? subHit(subs.data, view, x) : null; const t = sh ? `${sh.cue.lines.join(' ')} · ${formatTimecode(model.startTc + sh.cue.start, model.rate)} · ${sh.cue.end - sh.cue.start} f${sh.cue.qc.length ? ' · over the rules' : ''} · Double-click types` : ''; if (t !== hover) setHover(t); const c = sh ? (sh.part === 'body' ? 'grab' : 'ew-resize') : 'default'; if (c !== cursor) setCursor(c); hoverRef.current = null; return }
    const item = row && (row.track || row.story) ? itemAt(row.track || row.story, Math.floor(view.start + x / view.ppf)) : null
    hoverRef.current = item && item.type === 'clip' ? item : null
    const vk = item && item.sound && item.volumeKeys && item.volumeKeys.length ? volumeHit(row, item, view, x, y, model.fps) : null
    const small = item && item.type === 'clip' && item.duration * view.ppf < SMALL_CLIP_PX
    const text = vk && vk.kind === 'vkey' ? `${item.label} · ${vk.key.auto ? 'Duck key' : 'Volume key'} ${vk.key.db === 0 ? '0 dB' : (vk.key.db > 0 ? '+' : '−') + Math.abs(vk.key.db) + ' dB'} · Remove (Alt+click, double-click)` : item && item.sound ? `${item.label} · ${item.offline ? 'Offline' : 'Sound'} · ${item.gainDb === 0 ? '0 dB' : (item.gainDb > 0 ? '+' : '−') + Math.abs(item.gainDb) + ' dB'} · ${item.duration} f · ${formatTimecode(model.startTc + item.start, model.rate)}${item.link ? ' · linked' : ''}` : item && item.type === 'clip' ? `${item.label} · ${item.offline ? 'Offline' : item.still ? 'Still' : item.kind === 'take' ? 'Take' : 'Media'} · ${item.duration} f · ${formatTimecode(model.startTc + item.start, model.rate)}${!item.still && item.sourceRate.num * model.rate.den !== model.rate.num * item.sourceRate.den ? ` · ${Math.round(item.sourceRate.num / item.sourceRate.den * 1000) / 1000} fps, plays in real time` : ''}${item.hasAudio && !item.still ? (item.audio === 'on' ? ' · sound on' : ' · sound off') : ''}${small ? ' · Z zooms to this clip' : ''}` : item && item.type === 'gap' ? `Gap · ${item.duration} f` : ''
    if (text !== hover) setHover(text)
    const h = edit && edit.enabled ? hitAt(model, rows, view, x, y, { alt: event.altKey }) : null
    const vh = h && h.item && h.item.sound && h.kind !== 'edge' ? volumeHit(h.row, h.item, view, x, y, model.fps, { alt: event.altKey }) : null
    const sh = h && h.item && h.item.sound && !vh ? soundHit(h.row, h.item, view, x, y) : null
    const c = !h ? 'default' : vh ? (vh.kind === 'vkey' ? (event.altKey ? 'pointer' : 'move') : event.altKey ? 'copy' : 'default') : sh ? (sh.kind === 'gain' ? 'ns-resize' : 'ew-resize') : hitCursor(h, { ctrl: event.ctrlKey || event.metaKey, tool: edit && edit.tool ? edit.tool : 'select' })
    if (c !== cursor) setCursor(c)
  }

  // The drag readout goes to the bar (one readout line, not two).
  const dragText = drag ? drag.text || '' : ''
  useEffect(() => { if (edit && edit.onDrag) edit.onDrag(dragText) }, [dragText])

  // Playhead: DOM slider handle (12+ px wide, full track height).
  const phX = Math.round((playhead - view.start) * view.ppf)
  const phShown = model && phX >= -6 && phX <= width + 6
  const dragHandle = event => { event.preventDefault(); event.stopPropagation(); scrub(event) }
  // Read-only (Deliver): the cut as one strip: no edit gestures, the playhead a plain line. Lane p12-cutb (owner answer 2,
  // Resolve's Deliver timeline): a plain name column (text only: no mute, lock or edit), one name per row.
  if (readOnly) return jsxs('div', { className: 'tlv-tracks is-ro', 'data-rows': rows.rows.map(r => r.key).join(' '), 'data-fit': fitRangeKey, children: [
    jsx('div', { className: 'tlv-ronames', 'data-testid': 'tl-ro-names', 'aria-hidden': 'true', children: rows.rows.map(r => jsx('div', { className: 'tlv-roname', 'data-row': r.key, style: { height: r.h + 'px' },
      children: r.key === 'ruler' ? '' : r.sound && r.track ? r.track.id : r.label }, r.key)) }, 'names'),
    jsxs('div', { ref: lanesRef, className: 'tlv-lanes', 'data-testid': 'tl-lanes', 'data-ppf': view.ppf.toFixed(4), 'data-start': view.start.toFixed(3), style: { height: rows.height + 'px' }, onPointerDown, onWheel, title: hover || undefined, onPointerMove, children: [
      jsx('canvas', { ref: canvasRef, className: 'tlv-canvas', 'data-testid': 'tl-canvas', role: 'img', 'aria-label': model ? `${model.name}: ${model.clipCount} clips, ${formatTimecode(model.total, model.rate)}` : 'Timeline' }, 'c'),
      phShown ? jsx('div', { className: 'tlv-ph', 'aria-hidden': 'true', style: { left: phX + 'px', height: rows.height + 'px' } }, 'ph') : null,
      extraKids
    ] }, 'lanes'),
    jsx('div', { ref: scrollRef, className: 'tlv-scroll', onScroll, children: jsx('div', { style: { width: contentW + 'px' } }) }, 'scroll')
  ] })
  return jsxs('div', { className: 'tlv-tracks', 'data-testid': 'tl-tracks', children: [
    jsx('div', { className: 'tlv-heads', children: rows.rows.map(r => r.sound
      ? jsx('div', { className: 'tlv-head', style: { height: r.h + 'px' }, 'data-row': r.key, 'data-sound': '1', children: jsx(SoundHead, { track: r.track, edit }) }, r.key)
      : jsxs('div', { className: 'tlv-head', style: { height: r.h + 'px' }, 'data-row': r.key, children: [
        r.key === 'subs' ? null : jsx('span', { className: 'tlv-head-t', children: r.key === 'ruler' ? '' : r.label }, 't'),
        r.key === 'ruler' && model && edit && edit.addSound ? jsx(SoundAdd, { model, edit, project, playhead }, 'sa') : null,
        r.key === 'ruler' && model && edit && subs && project ? jsx(SubsMenu, { subs, model, playhead, project, onSelect }, 'subs') : null,
        r.key === 'subs' && subs && subs.data ? jsx(SubsHead, { data: subs.data, subs, onSelect }, 'st') : null,
        (r.track || r.toggles) && edit && edit.onToggle ? jsx(TrackToggles, { track: r.track || r.toggles, onToggle: edit.onToggle }, 'g') : null
      ] }, r.key)) }, 'heads'),
    jsxs('div', { ref: lanesRef, className: 'tlv-lanes', 'data-testid': 'tl-lanes', 'data-drop': drag && drag.drop ? '1' : '', style: { height: rows.height + 'px', cursor }, onPointerDown, onPointerMove, onWheel, onDoubleClick, title: hover || undefined,
      onContextMenu: e => contextMenu(gctx(), e), onDragOver: e => dragOver(gctx(), e), onDragLeave: () => setDrag(d => (d && d.drop ? null : d)), onDrop: e => drop(gctx(), e),
      'data-tool': edit && edit.tool ? edit.tool : 'select', 'data-ppf': view.ppf.toFixed(4), 'data-start': view.start.toFixed(3), 'data-in': marks && marks.in !== null ? String(marks.in) : '', 'data-out': marks && marks.out !== null ? String(marks.out) : '',
      'data-drag': drag ? '1' : '', 'data-snap': drag && drag.snap != null ? String(drag.snap) : '', 'data-limit': drag && drag.limit != null ? String(drag.limit) : '', 'data-insert': drag && drag.insert != null ? String(drag.insert) : '', children: [
      jsx('canvas', { ref: canvasRef, className: 'tlv-canvas', 'data-testid': 'tl-canvas', role: 'img', 'aria-label': model ? `${model.name}: ${model.clipCount} clips, ${formatTimecode(model.total, model.rate)}` : 'Timeline' }, 'c'),
      // An empty cut: the drop hint sits in the V1 row (drops on it reach the lanes' handlers).
      empty ? (r => (r ? jsx('div', { className: 'tlv-drophint-row', style: { top: r.y + 'px', height: r.h + 'px' }, children: empty }, 'empty') : null))(rows.rows.find(x => x.track && x.track.role === 'storyline')) : null,
      phShown ? jsx('div', {
        className: 'tlv-ph', 'data-testid': 'tl-playhead', role: 'slider', tabIndex: 0,
        'aria-label': 'Playhead', 'aria-valuemin': 0, 'aria-valuemax': Math.max(0, total - 1), 'aria-valuenow': playhead,
        'aria-valuetext': formatTimecode(model.startTc + playhead, model.rate),
        title: 'Playhead (← → one frame)',
        style: { left: phX + 'px', height: rows.height + 'px' },
        onPointerDown: dragHandle,
        children: jsx('span', { className: 'tlv-ph-grab', 'data-testid': 'tl-playhead-grab' })
      }, 'ph') : null,
      subs && subs.data ? jsx(SubInlineEditor, { subs, rows, view }, 'subedit') : null
    ] }, 'lanes'),
    jsx('div', { ref: scrollRef, className: 'tlv-scroll', 'data-testid': 'tl-scroll', onScroll, children: jsx('div', { style: { width: contentW + 'px' } }) }, 'scroll')
  ] })
}

export { TimelineTracks }
