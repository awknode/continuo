// Develop (Adjust): the non-destructive Light, Color, Color Mixer, Grading, Tone Curve, Detail and Effects adjustments of the picture on the Edit canvas.
// The values live in the picture document (selDoc.dev) beside the selection, so one History and
// one Undo cover both. The Original is never changed; a canvas over it shows the render.
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { FwButton, FwNumber, FwSection, FwSeg, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { useCallback, useEffect, useRef, useState } from "../../../shared/util/react.js";
import { createDevelopEngine } from "../../develop/develop-engine.js";
import { DEVELOP_GROUPS, developChanged, developDefault, developEffective, developGroup, developGroupDiffers, developIsEmpty, developCrop, developSetCrop, developIsNeutral, developItems, developMasks, developOff, developRead, developSetLayers, developSet, developSetOn, developValues } from "../../develop/develop-doc.js";
import { masksDraw } from "../../develop/masks.js";
import { useImageMasks } from "./use-image-masks.js";
import { useImageGenerative } from "./use-image-generative.js";
import { useImageCrop } from "./use-image-crop.js";
import { useImageOutpaint } from "./use-image-outpaint.js";
import { outpaintCarryApply } from "../../develop/composite-carry.js";
import { useImageWhiteBalance } from "./use-image-white-balance.js";
import { useImageDevelopPresets } from "./use-image-develop-presets.js";
import { useImageTat } from "./use-image-tat.js";
import { cropGeom, cropPx } from "../../develop/crop.js";
import { cropRender } from "../../develop/crop-render.js";
import { CurveEditor } from "./curve-editor.js";
import { LIGHT_CONTROLS } from "../../develop/groups/light.js";
import { AUTO_IDS, autoTone, autoToneSamples } from "../../develop/auto-tone.js";
import { colorWbMatrix } from "../../develop/groups/color.js";
import { GRADE_ZONES, GradingWheels, useGradeWide } from "./grading-wheels.js";
import { MIXER_VIEWS } from "../../develop/groups/mixer.js";
// The Color Mixer's fourth tab: every band of every property at once.
const MIXER_ALL = ['all', 'All', 'All']
// Whether the four Color Mixer names (13 px, semibold so a change never flips it) overflow the
// section's content width; measured on the section body, whose width follows the panel only.
let mixMeasure = null
function mixNamesOverflow(body) {
  const bar = body.querySelector('[data-testid="fw-dev-mixer-tabs"]'), bs = bar ? [...bar.querySelectorAll('button')] : []
  if (!bs.length) return false
  const cs = getComputedStyle(bs[0]), px = v => parseFloat(v) || 0
  const pad = px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth)
  if (!mixMeasure) mixMeasure = document.createElement('canvas').getContext('2d')
  mixMeasure.font = `600 ${cs.fontSize} ${cs.fontFamily}`
  const gap = px(getComputedStyle(bar).columnGap)
  const need = [...MIXER_VIEWS, MIXER_ALL].reduce((n, [, l]) => n + Math.ceil(mixMeasure.measureText(l).width) + pad, 0) + (bs.length - 1) * gap
  const bcs = getComputedStyle(body), room = body.clientWidth - px(bcs.paddingLeft) - px(bcs.paddingRight)
  bar.dataset.need = String(Math.ceil(need))
  return room < need
}
// `ref` goes on an element inside the Color Mixer body; `short` is true while the names overflow.
function useMixShort() {
  const [short, setShort] = useState(false)
  const obsRef = useRef(null)
  const ref = useCallback(el => {
    if (obsRef.current) { obsRef.current.disconnect(); obsRef.current = null }
    const body = el && el.parentElement
    if (!body) return
    const read = () => { const s = mixNamesOverflow(body); setShort(v => (v === s ? v : s)) }
    read()
    if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(read); ro.observe(body); obsRef.current = ro }
  }, [])
  return { short, ref }
}
import { histogramOfCanvas, histogramOfPixels, paintHistogram } from "./develop-histogram.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { docDevelop, selJump } from "../../selection/sel-history-max.js";
import { $editsIssue } from "../../edits/image-edits-client.js";
import { useValue } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const NEUTRAL = developDefault()
// Keyboard steps on one control within this time are one History row (like nudges).
const KEY_MERGE_MS = 800
// Quiet time after the last change before the exact render replaces a draft (develop-engine render).
const SETTLE_MS = 180
// What the agent may see of the History: the newest rows, each label short.
const HIST_ROWS_MAX = 61
// The histogram follows a drag at most this often (it reads the canvas back); the settled picture always.
const HISTO_DRAG_MS = 100
// Develop values are kept per picture (keyed by the Original's sha256) with the project, like a catalog:
// sel-history-store.js useImageEditsKeep writes them with the History (backend studio.image-edits/1).
// Which groups are folded (one set for every picture, like Lightroom's panels): a view preference, kept locally.
const DEV_CLOSED_KEY = 'filmSuite.image.developClosed'
function devClosedRead() { const v = storageGet(DEV_CLOSED_KEY, null); return v && typeof v === 'object' ? Object.fromEntries(DEVELOP_GROUPS.filter(g => v[g.id] === true).map(g => [g.id, true])) : {} }
// The resting text of a value: fixed decimals of its step, a sign when the range has negatives, the unit for degrees.
const devText = c => v => { const n = Number(v); if (!Number.isFinite(n)) return ''; let s = (Object.is(n, -0) ? 0 : n).toFixed(c.step < 1 ? 2 : 0); if (c.min < 0 && n > 0) s = '+' + s; return c.unit === '°' ? s + '°' : s }

// The picture as it is shown now (develop render over the Original), scaled to `edge` px on its
// long side, as a JPEG data URL for the agent. Reads the GL canvas (preserveDrawingBuffer).
function captureEdit(doc, pixels, canvas, rendered, edge, crop) {
  const r = cropPx(crop, doc.w, doc.h) || { x: 0, y: 0, w: doc.w, h: doc.h }
  const scale = Math.min(1, edge / Math.max(r.w, r.h))
  const w = Math.max(1, Math.round(r.w * scale)), h = Math.max(1, Math.round(r.h * scale))
  let source = canvas
  if (!rendered) {
    source = document.createElement('canvas'); source.width = doc.w; source.height = doc.h
    source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), doc.w, doc.h), 0, 0)
  }
  // Turned and cut like the stage shows it (crop-render.js), then scaled to the edge.
  if (crop) source = cropRender(source, doc.w, doc.h, crop)
  const out = document.createElement('canvas'); out.width = w; out.height = h
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(source, crop ? 0 : r.x, crop ? 0 : r.y, r.w, r.h, 0, 0, w, h)
  return { data_url: out.toDataURL('image/jpeg', 0.85), width: w, height: h }
}

// Grain is stable per picture: its seed comes from the picture's sha256.
const grainSeed = sha => (typeof sha === 'string' && /^[0-9a-f]{8}/.test(sha) ? parseInt(sha.slice(0, 8), 16) : 0) >>> 0

export function useImageDevelop(ctx) {
  const doc = ctx.selDoc
  outpaintCarryApply(doc) // Outpaint's Accept carries the develop state to the new version (A-02)
  const dev = doc && doc.dev ? doc.dev : NEUTRAL
  // `neutral`: no adjustment and no mask; `plain`: nothing is drawn (every changed group is off, no mask draws).
  // Generative layers are not reset by Reset all (expensive pixels; deleted from their list), so they don't count here.
  const neutral = developIsEmpty(developSetCrop(developSetLayers(dev, []), null))
  const offIds = developOff(dev)
  // Preset hover preview (Adjust > Presets): a temporary document drawn instead of `dev`; never a
  // History row or a state change, and void as soon as the document changes.
  const [preview, setPreview] = useState(null)
  const pv = preview && doc && preview.key === doc.key && preview.ver === doc.ver ? preview : null
  const shown = pv ? developEffective(pv.dev) : offIds.length ? developEffective(dev) : dev
  const gestureRef = useRef({ pointer: false, id: '', at: 0 })
  // Before (\ key, footer button): the canvas shows the Original; any change ends it.
  const [before, setBefore] = useState(false)
  const commit = (next, label, merge) => { if (!doc) return false; docDevelop(doc, next, label, merge); ctx.selBump(); return true }
  // Generative layers sit under develop: develop draws from the Original with the visible layers over it.
  const gen = useImageGenerative({ doc, dev, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, mode: ctx.editMode, scope: ctx.ownerScope, pictureJob: ctx.stageId, getPixels: () => ctx.getPixels(), selAny: Boolean(ctx.selAreaNow) })
  const plain = ((neutral && !pv) || (developIsNeutral(shown) && !masksDraw(developMasks(pv ? pv.dev : dev)).length)) && !gen.drawn
  const pixels = doc ? gen.source(ctx.getPixels()) : null
  const engRef = useRef({ canvas: null, engine: null, pixels: null, failed: false })
  const showBefore = before && !plain
  // Clipping view (J, the histogram's corner marks): drawn over the picture, never part of it.
  // `thresh` while Alt is held on a Light slider: 4 the highlight threshold view, 8 the shadow one.
  const [clip, setClipState] = useState({ shadows: false, highlights: false })
  const [thresh, setThresh] = useState(0)
  const clipBits = showBefore ? 0 : thresh || (clip.shadows ? 1 : 0) | (clip.highlights ? 2 : 0)
  const idle = plain && !clipBits
  // While a control is dragged (or changes follow each other quickly) the engine draws a draft
  // that reuses the last planes; SETTLE_MS after the last change it draws the exact picture.
  const draw = () => {
    const e = engRef.current
    if (!e.engine || !doc || !pixels || idle) return
    const now = Date.now(), quick = gestureRef.current.pointer || now - (e.at || 0) < SETTLE_MS
    e.at = now
    clearTimeout(e.settle)
    try {
      if (e.pixels !== pixels) { e.engine.setPicture(pixels, doc.w, doc.h, grainSeed(ctx.editSha)); e.pixels = pixels }
      e.draft = quick
      e.engine.render(shown, { draft: quick, clip: clipBits })
      histoRef.current.schedule(quick)
      if (quick) e.settle = setTimeout(() => { e.at = 0; drawRef.current() }, SETTLE_MS)
    } catch { e.failed = true }
  }
  // The histogram: of the render while one shows, else of the Original (counted once per picture).
  const histoRef = useRef({ el: null, data: null, src: null, timer: 0, at: 0, update: null, schedule: null, curve: null })
  // Reads of the picture (histogram, the agent's view) see it without the clipping view.
  const clean = fn => {
    const e = engRef.current
    if (!clipBits || !e.engine) return fn()
    e.engine.render(shown, { draft: Boolean(e.draft) })
    try { return fn() } finally { e.engine.render(shown, { draft: Boolean(e.draft), clip: clipBits }) }
  }
  const showRender = () => { const e = engRef.current; return Boolean(e.engine && e.canvas && !plain && !e.failed && !showBefore && e.pixels === pixels) }
  histoRef.current.update = () => {
    const h = histoRef.current, e = engRef.current
    h.timer = 0; h.at = Date.now()
    if (!doc || !pixels) h.data = null
    else if (showRender()) { h.data = clean(() => histogramOfCanvas(e.canvas, doc.w, doc.h)); h.src = null }
    else if (h.src !== pixels) { h.data = histogramOfPixels(pixels, doc.w, doc.h); h.src = pixels }
    if (h.curve) h.curve()
    if (h.el) { paintHistogram(h.el, h.data); const d = h.data; h.el.dataset.low = d ? d.low.toFixed(2) : ''; h.el.dataset.high = d ? d.high.toFixed(2) : ''; h.el.dataset.mean = d ? d.mean.toFixed(1) : '' }
  }
  histoRef.current.schedule = quick => {
    const h = histoRef.current
    if (!quick) { clearTimeout(h.timer); h.update(); return }
    if (!h.timer) h.timer = setTimeout(() => h.update(), Math.max(0, HISTO_DRAG_MS - (Date.now() - h.at)))
  }
  const histoCanvasRef = useCallback(el => { const h = histoRef.current; h.el = el; if (el) h.update() }, [])
  const drawRef = useRef(draw)
  drawRef.current = draw
  // The stage owns the canvas element; the engine follows it (one GL context per mounted stage).
  const devCanvasRef = useCallback(el => {
    const e = engRef.current
    if (e.canvas === el) return
    if (e.engine) { e.engine.dispose(); e.engine = null }
    e.canvas = el; e.pixels = null
    if (!el) return
    try { e.engine = createDevelopEngine(el); e.failed = false } catch { e.failed = true }
    drawRef.current()
  }, [])
  useEffect(() => { draw() }, [doc ? doc.key : '', doc ? doc.ver : -1, pixels, clipBits])
  useEffect(() => { draw(); if (!pv) histoRef.current.update() }, [pv ? pv.name : ''])
  // Neutral and Before show the Original: no render runs, the histogram follows by itself.
  useEffect(() => { if (plain || showBefore || !doc) histoRef.current.update() }, [doc ? doc.key : '', plain, showBefore, pixels])
  useEffect(() => () => clearTimeout(histoRef.current.timer), [])
  // Reopening a picture brings its kept develop values and History back (sel-history-store.js,
  // useImageEditsKeep: with the project, one write per picture after the change settles).
  const sha = ctx.editSha
  const issues = useValue($editsIssue) || {}
  const keepIssue = sha && ctx.ownerScope ? issues[`${ctx.ownerScope}|${sha}`] || null : null
  useEffect(() => () => { const e = engRef.current; if (e.engine) e.engine.dispose(); e.engine = null; e.canvas = null }, [])

  // `how`: 'drag' (slider; a pointer drag is one step), 'type' (the number field), 'reset'.
  const setValue = (group, id, value, how) => {
    const g0 = developGroup(group), c = g0 && developItems(g0).find(x => x.id === id)
    if (!doc || !c) return
    const next = developSet(dev, group, id, value)
    if (!developGroupDiffers(next, dev, group)) return
    if (before) setBefore(false)
    const g = gestureRef.current, now = Date.now(), key = `${group}.${id}`
    const merge = how === 'drag' && g.id === key && (g.pointer || now - g.at < KEY_MERGE_MS)
    g.id = how === 'drag' ? key : ''; g.at = now
    commit(next, c.name || c.label, merge)
  }
  // Reset all: every group back to neutral in one undo step.
  // One group back to neutral (its header button): one undo step named after the group.
  const resetGroup = id => {
    const g = developGroup(id)
    if (!doc || !g) return false
    const next = developSetOn({ ...dev, [id]: { ...NEUTRAL[id] } }, id, true)
    if (!developGroupDiffers(next, dev, id)) return false
    if (before) setBefore(false)
    gestureRef.current.id = ''
    return commit(next, `Reset ${g.label}`, false)
  }
  // A group's eye: off keeps its values and draws it neutral; one History row ("Light off").
  const setGroupOn = (id, on) => {
    const g = developGroup(id)
    if (!doc || !g || offIds.includes(id) !== on) return false
    if (before) setBefore(false)
    gestureRef.current.id = ''
    return commit(developSetOn(dev, id, on), `${g.label} ${on ? 'on' : 'off'}`, false)
  }
  const toggleBefore = () => { if (before || !plain) setBefore(!before) }
  useEffect(() => { if (!showBefore && !plain) histoRef.current.update() }, [showBefore])
  // Grading: one wheel at a time (tabs); a puck drag sets strength and hue together, one History row per drag.
  const [gzone, setGzone] = useState('shadows')
  // Wide panel: Shadows, Midtones and Highlights side by side (3-Way); the region stays selected across the switch.
  const gwide = useGradeWide()
  // Color Mixer: one of Hue / Saturation / Luminance at a time over the eight bands (Lightroom HSL).
  const [mview, setMview] = useState('Hue')
  const mixFit = useMixShort()
  const zoneLabel = z => (GRADE_ZONES.find(x => x[0] === z) || ['', z])[1]
  const setWheel = (zone, sat, hue, how) => {
    if (!doc) return
    const next = developSet(developSet(dev, 'grading', `${zone}Sat`, sat), 'grading', `${zone}Hue`, hue)
    if (!developGroupDiffers(next, dev, 'grading')) return
    if (before) setBefore(false)
    const g = gestureRef.current, now = Date.now(), key = `grading.${zone}.wheel`
    const merge = how === 'drag' && g.id === key && (g.pointer || now - g.at < KEY_MERGE_MS)
    g.id = how === 'drag' ? key : ''; g.at = now
    commit(next, `${zoneLabel(zone)} Tint`, merge)
  }
  const resetZone = zone => {
    if (!doc) return
    const next = ['Sat', 'Hue', 'Lum'].reduce((v, k) => developSet(v, 'grading', `${zone}${k}`, 0), dev)
    if (!developGroupDiffers(next, dev, 'grading')) return
    if (before) setBefore(false)
    gestureRef.current.id = ''
    commit(next, `Reset ${zoneLabel(zone)}`, false)
  }
  // Auto tone (Light > Auto, Ctrl+U, the agent's auto_tone): the Light sliders from the picture under
  // its white balance (develop/auto-tone.js), one History row. It reads the picture, never the
  // sliders, so a second press finds the same values and adds no row. `ids`: only these sliders
  // (Shift+double-click on one, like Lightroom). Turns Light on when it was off.
  const autoMemo = useRef({ src: null, key: '', v: null })
  const autoValues = () => {
    if (!doc || !pixels) return null
    const c = developValues(dev, 'color'), a = autoMemo.current, key = `${c.temp}/${c.tint}`
    if (a.src !== pixels || a.key !== key) { a.src = pixels; a.key = key; a.v = autoTone(autoToneSamples(pixels, doc.w, doc.h, colorWbMatrix(c))) }
    return a.v
  }
  const runAuto = (ids = AUTO_IDS) => {
    const v = autoValues()
    if (!v) return { ok: false, reason: doc ? 'The picture is still loading' : 'No picture open in Edit' }
    let next = dev
    for (const id of ids) next = developSet(next, 'light', id, v[id])
    if (offIds.includes('light')) next = developSetOn(next, 'light', true)
    if (!developGroupDiffers(next, dev, 'light') && !offIds.includes('light')) return { ok: true, changed: false, light: developValues(dev, 'light') }
    if (before) setBefore(false)
    gestureRef.current.id = ''
    const one = ids.length === 1 ? LIGHT_CONTROLS.find(c => c.id === ids[0]) : null
    commit(next, one ? `Auto ${one.label}` : 'Auto Tone', false)
    return { ok: true, changed: true, light: developValues(next, 'light') }
  }
  const resetAll = () => { if (doc && !neutral) { if (before) setBefore(false); gestureRef.current.id = ''; const next = { ...dev, ...Object.fromEntries(DEVELOP_GROUPS.map(g => [g.id, { ...NEUTRAL[g.id] }])) }; delete next.off; delete next.masks; if (next.process) { next.process = { ...next.process }; delete next.process.masks } commit(next, 'Reset all', false) } }
  const THRESH = { exposure: 4, highlights: 4, whites: 4, shadows: 8, blacks: 8 }
  const startPointer = (event, group, id) => {
    const g = gestureRef.current
    g.pointer = true; g.id = ''
    const t = event && event.altKey && group === 'light' ? THRESH[id] || 0 : 0
    if (t) setThresh(t)
    window.addEventListener('pointerup', () => { g.pointer = false; if (t) setThresh(0) }, { once: true })
  }
  const setClip = next => setClipState(c => ({ shadows: next.shadows === undefined ? c.shadows : Boolean(next.shadows), highlights: next.highlights === undefined ? c.highlights : Boolean(next.highlights) }))
  // J like Lightroom: both on, or both off when both are on.
  const toggleClip = () => { const on = !(clip.shadows && clip.highlights); setClip({ shadows: on, highlights: on }) }

  // Masks (Edit > Masks): same document, same History, same render.
  const cr = useImageCrop({ doc, dev, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, mode: ctx.editMode, done: () => ctx.setEditMode('adjust') })
  const mk = useImageMasks({ doc, dev, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, mode: ctx.editMode, scope: ctx.ownerScope, pictureJob: ctx.stageId, pixels, bump: ctx.selBump, redraw: () => drawRef.current() })
  // The agent reads and sets the same values the sliders do (continuo_image_action).
  // extraRef: actions the edit workspace owns (Accept as version).
  const extraRef = useRef({ accept: null, publish: null })
  // Outpaint (Crop panel): a larger picture, kept as a new version through the workspace's publish.
  // White balance (Color > WB): As Shot, Auto and the picker set Temp and Tint.
  const wb = useImageWhiteBalance({ doc, dev, pixels, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, mode: ctx.editMode })
  // Targeted adjustment (Tone Curve, Color Mixer): drag on the picture; probes the engine at one pixel.
  const tatProbe = (x, y, m, exact) => { const e = engRef.current; if (!doc || !pixels || !e.engine || e.failed) return null; try { if (e.pixels !== pixels) { e.engine.setPicture(pixels, doc.w, doc.h, grainSeed(ctx.editSha)); e.pixels = pixels } return e.engine.probe(shown, x, y, m, !exact) } catch { return null } }
  const tat = useImageTat({ doc, dev, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, mode: ctx.editMode, probe: tatProbe, cropRect: () => cropPx(cr.crop, doc.w, doc.h), onStart: () => wb.pickEnd(), openGroup: id => { if (closed[id]) setClosed({ ...closed, [id]: false }) }, mixerView: mview, setMixerView: setMview })
  useEffect(() => { if (wb.wbUi) tat.end() }, [Boolean(wb.wbUi)])
  // Presets and Copy / Paste of the settings (every picture, kept in the app storage).
  const pr = useImageDevelopPresets({ doc, dev, commit, gestureRef, endBefore: () => { if (before) setBefore(false) }, preview: pv, setPreview })
  const op = useImageOutpaint({ doc, dev, crop: cr.crop, shown: () => gen.composite(), original: () => ctx.getPixels(), mode: ctx.editMode, scope: ctx.ownerScope, pictureJob: ctx.stageId, publish: p => (extraRef.current.publish ? extraRef.current.publish(p) : Promise.resolve({ ok: false, reason: 'No picture open in Edit' })) })
  if (ctx.bridgeRef) {
    const jump = at => { if (!selJump(doc, at)) return false; gestureRef.current.id = ''; ctx.selBump(); return true }
    ctx.bridgeRef.current = doc ? {
      snapshot: () => {
        const from = Math.max(0, doc.hist.length - HIST_ROWS_MAX)
        return { ...Object.fromEntries(DEVELOP_GROUPS.map(g => [g.id, developValues(dev, g.id)])), neutral, off: offIds, before: showBefore, clipping: { ...clip }, white_balance: wb.agentState(), presets: pr.agentState(), mode: ctx.editMode, ...(gen.layers.length || ctx.editMode === 'generate' ? { generative: gen.agentState() } : {}), ...(cr.crop ? { crop: { ...cr.crop, px: cropPx(cr.crop, doc.w, doc.h) } } : {}), ...(op.agentState() ? { outpaint: op.agentState() } : {}), ...(mk.masks.length ? { masks: mk.agentMasks(), mask_selected: mk.selected, mask_component: mk.component, mask_pins: mk.pinsShown, mask_overlay: mk.overlayState } : {}), ...(histoRef.current.data ? { histogram: { mean: Math.round(histoRef.current.data.mean * 10) / 10, shadows_clipped: Math.round(histoRef.current.data.low * 100) / 100, highlights_clipped: Math.round(histoRef.current.data.high * 100) / 100 } } : {}), history: {
          at: doc.at, first: from,
          steps: doc.hist.slice(from).map(row => ({ label: String(row.label || '').slice(0, 80), kind: row.kind === 'develop' ? 'develop' : 'selection' }))
        } }
      },
      undo: () => jump(doc.at - 1),
      redo: () => jump(doc.at + 1),
      jump: at => jump(at),
      position: () => ({ at: doc.at, count: doc.hist.length, label: String((doc.hist[doc.at] || {}).label || '').slice(0, 80) }),
      view: edge => {
        if (!pixels) return null
        const e = engRef.current, rendered = Boolean(e.engine && e.canvas && !plain && !e.failed)
        if (rendered) draw()
        const shot = () => captureEdit(doc, pixels, e.canvas, rendered, edge, cr.crop)
        return { ...(rendered ? clean(shot) : shot()), rendered, source_width: doc.w, source_height: doc.h }
      },
      // `values`: { light?: {...}, curve?: { master?: [[x, y], ...], ... }, ... }; one History row named after the groups touched.
      apply: values => {
        let next = dev
        const touched = DEVELOP_GROUPS.filter(g => values && values[g.id])
        for (const g of touched) for (const [id, value] of Object.entries(values[g.id])) next = developSet(next, g.id, id, value)
        const out = v => Object.fromEntries(DEVELOP_GROUPS.map(g => [g.id, developValues(v, g.id)]))
        const moved = touched.filter(g => developGroupDiffers(next, dev, g.id))
        if (!moved.length) return { changed: false, ...out(dev) }
        gestureRef.current.id = ''
        commit(next, `${moved.map(g => g.label).join(' + ')} (Hermes)`, false)
        return { changed: true, ...out(next) }
      },
      reset: () => { const was = !neutral; resetAll(); return was },
      resetGroup: id => resetGroup(id),
      setGroupOn: (id, on) => setGroupOn(id, on),
      autoTone: ids => runAuto(ids && ids.length ? ids : AUTO_IDS),
      clip: () => ({ ...clip }),
      setClip: next => setClip(next),
      setWb: p => wb.agentSet(p),
      setPreset: p => pr.agentSet(p),
      setMasks: list => mk.agentSet(list),
      selectMask: (id, k) => mk.agentSelect(id, k),
      setMaskPins: v => mk.setPins(v),
      setMaskOverlay: p => mk.setOverlayState(p),
      setCrop: c => cr.agentSet(c),
      generate: req => gen.start(req),
      setLight: p => gen.setLight(p),
      setEditModel: fam => gen.setEditModel(fam), // w27-model HER-013
      accept: name => (extraRef.current.accept ? extraRef.current.accept(name) : Promise.resolve({ ok: false, reason: 'No picture open in Edit' })),
      stopEdit: () => (gen.busy ? gen.stop() : op.busy ? op.stop() : Promise.resolve({ ok: false, reason: 'No edit is running' })),
      outpaint: req => (gen.busy ? { ok: false, reason: 'An edit is running' } : op.start(req)),
      acceptOutpaint: (variant, name) => op.accept(variant, name),
      discardOutpaint: () => op.discard(),
      removeBackground: () => gen.removeBackground(),
      setLayerMask: (id, p) => gen.setLayerMask(id, p),
      regenerate: (id, bridgeActionId) => gen.regenerate(id, bridgeActionId),
      setLayer: (id, p) => { if (!gen.layers.some(l => l.id === id)) return null; let changed = false; if (typeof p.variant === 'number') changed = gen.pick(id, p.variant) || changed; if (typeof p.on === 'boolean') changed = gen.setOn(id, p.on) || changed; if (p.delete === true) changed = gen.drop(id) || changed; return { changed } },
      before: () => showBefore,
      setBefore: on => { if (on && plain) return false; setBefore(Boolean(on)); return true },
      mode: () => ctx.editMode,
      setMode: id => ctx.setEditMode(id),
      targeted: p => tat.agentSet(p)
    } : null
  }

  const failed = engRef.current.failed
  // Accept as version: the picture exactly as Edit shows it (adjustments, masks, the shown generative
  // layers, the crop), flattened at full size into PNG bytes. The Original is not touched.
  const acceptWhy = !doc ? 'No picture open' : !ctx.ownerScope || !ctx.stageId ? 'Accept as version needs a picture from this project'
    : gen.busy ? 'An edit is running' : gen.pending ? 'Layers loading' : failed && !plain ? 'The adjustments cannot be drawn here'
    : plain && !cr.crop ? 'Nothing to accept' : ''
  const flatten = async () => {
    if (!doc || !pixels) return null
    const e = engRef.current, rendered = Boolean(e.engine && e.canvas && !plain && !e.failed)
    let src = null
    if (rendered) {
      if (e.pixels !== pixels) { e.engine.setPicture(pixels, doc.w, doc.h, grainSeed(ctx.editSha)); e.pixels = pixels }
      e.engine.render(shown, { draft: false }) // exact, no clipping view
      src = e.canvas
    } else {
      src = document.createElement('canvas'); src.width = doc.w; src.height = doc.h
      src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), doc.w, doc.h), 0, 0)
    }
    const r = cropPx(cr.crop, doc.w, doc.h) || { x: 0, y: 0, w: doc.w, h: doc.h }
    // The crop with its geometry (quarter turns, mirror, angle: bicubic on the GPU, crop-render.js).
    const out = cropRender(src, doc.w, doc.h, cr.crop)
    if (rendered) { e.at = 0; drawRef.current() }
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
    if (!blob) return null
    // The live light is in the pixels (gen.source); the recipe names its lights (Relight stage 1b).
    const lightRecipe = gen.lightRecipe ? gen.lightRecipe() : null
    const recipe = { adjusted: !developIsNeutral(shown), masks: developMasks(dev).length, layers: gen.recipe(), crop: cr.crop ? { ...r, ...(cropGeom(cr.crop) || {}) } : null, ...(lightRecipe ? { light: lightRecipe } : {}) }
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: r.w, height: r.h, recipe }
  }
  const [closed, setClosedState] = useState(devClosedRead)
  const setClosed = next => { const only = Object.fromEntries(Object.entries(next).filter(([, v]) => v === true)); setClosedState(only); storageSet(DEV_CLOSED_KEY, only) }
  const changed = doc ? developChanged(dev) : []
  // One control row (Camera Raw anatomy): label, value and its reset on top, the full-width slider
  // below. Label, slider and the reset button all reset the one control (double-click / click).
  // Testids: light keeps its bare ids (fw-dev-exposure); other groups are prefixed (fw-dev-color-temp).
  const tidOf = (g, c) => (g.id === 'light' ? `fw-dev-${c.id}` : `fw-dev-${g.id}-${c.id}`)
  const numField = (g, c, vals, key = 'n') => jsx(FwNumber, { label: c.name || c.label, testid: tidOf(g, c), steppers: false, value: vals[c.id], min: c.min, max: c.max, step: c.step, integer: c.step >= 1, format: devText(c), onCommit: n => setValue(g.id, c.id, n, 'type') }, key)
  const row = (g, vals) => c => {
    const name = c.name || c.label, tid = tidOf(g, c), moved = vals[c.id] !== c.def
    // Light: Shift+double-click sets the one slider by Auto (Lightroom); a plain double-click resets.
    const auto = g.id === 'light' && AUTO_IDS.includes(c.id)
    const reset = event => (auto && event && event.shiftKey ? runAuto([c.id]) : setValue(g.id, c.id, c.def, 'reset'))
    return jsxs(FieldRow, { className: 'fw-devrow' + (c.sub ? ' is-sub' : '') + (moved ? ' is-changed' : ''), 'data-control': c.id, children: [
      jsx('span', { className: 'fw-lbl', title: `${name}${c.unit && c.unit !== '°' ? ' (' + c.unit + ')' : ''} · double-click resets${auto ? ' · Shift+double-click: Auto' : ''}`, onDoubleClick: reset, children: c.label }, 'l'),
      numField(g, c, vals),
      jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': `${tid}-reset`, 'aria-label': `Reset ${name}`, title: `Reset ${name}`, tabIndex: moved ? 0 : -1, 'aria-hidden': moved ? undefined : 'true', onClick: () => setValue(g.id, c.id, c.def, 'reset') }, 'r'),
      jsx('div', { className: 'fw-devrow-track', onPointerDown: event => startPointer(event, g.id, c.id), onDoubleClick: reset, children: jsx(FwSlider, { label: `${name} slider`, origin: c.def, track: c.track || null, min: c.min, max: c.max, step: c.step, value: vals[c.id], gradient: c.gradient || null, onChange: n => setValue(g.id, c.id, n, 'drag') }) }, 's')
    ] }, c.id)
  }
  // Groups fold like Lightroom panels (remembered); the folded header says what changed; the
  // header's reset puts the one group back.
  // Grading: tabs for the four regions, the wheel, its Hue / Saturation readout and the region's
  // Luminance; Blending and Balance (shared by the regions) under them.
  const gradingBody = (g, vals) => {
    const ctl = id => g.controls.find(c => c.id === id)
    return [
      jsx(GradingWheels, { vals, zone: gzone, onZone: setGzone, onWheel: setWheel, onPointer: startPointer, onReset: resetZone, number: id => numField(g, ctl(id), vals, id),
        wide: gwide.wide, compact: gwide.compact, measureRef: gwide.ref, onLum: (z, n, how) => setValue('grading', `${z}Lum`, n, how), onLumPointer: (event, id) => startPointer(event, 'grading', id) }, 'wheels'),
      gwide.wide && gzone !== 'global' ? null : row(g, vals)({ ...ctl(`${gzone}Lum`), sub: undefined }),
      row(g, vals)(ctl('blending')),
      row(g, vals)(ctl('balance'))
    ]
  }
  // All (Lightroom): the 24 rows at once, grouped under Hue, Saturation and Luminance headings; a
  // heading's double-click resets its eight bands (one History row), like Lightroom's.
  const mixerBody = (g, vals) => [
    jsx(FwSeg, { label: 'Color Mixer view', fill: true, testid: 'fw-dev-mixer-tabs', className: 'fw-grade-tabs', value: mview, onChange: setMview,
      options: [...MIXER_VIEWS, MIXER_ALL].map(([, l, f]) => {
        const on = g.controls.some(c => (f === 'All' || c.id.endsWith(f)) && vals[c.id] !== c.def)
        // Too narrow for the four names (a 220 px panel): Hue / Sat / Lum / All, the name in the tooltip.
        return { id: f, label: mixFit.short ? f : l, attrs: { 'data-changed': on ? 'true' : 'false', title: on ? `${l}: adjusted` : mixFit.short ? l : undefined } }
      }) }, 'tabs'),
    // The rows sit in one box (display: contents) the targeted adjustment marks while it hovers.
    jsx('div', { className: 'fw-mix-rows', ref: el => { tat.mixer.rowsRef(el); mixFit.ref(el) }, children: mview === 'All'
      ? MIXER_VIEWS.flatMap(([, l, f]) => [
        jsx('div', { className: 'fw-mix-head', 'data-testid': `fw-dev-mixer-head-${f}`, title: `${l} · double-click resets`, onDoubleClick: () => resetMixerField(f, l), children: l }, 'h' + f),
        ...g.controls.filter(c => c.id.endsWith(f)).map(c => row(g, vals)({ ...c, label: c.label }))
      ])
      : g.controls.filter(c => c.id.endsWith(mview)).map(row(g, vals)) }, 'rows')
  ]
  const resetMixerField = (f, l) => {
    if (!doc) return
    const next = developValues(dev, 'mixer'), ids = Object.keys(next).filter(id => id.endsWith(f))
    const out = ids.reduce((v, id) => developSet(v, 'mixer', id, 0), dev)
    if (!developGroupDiffers(out, dev, 'mixer')) return
    if (before) setBefore(false)
    gestureRef.current.id = ''
    commit(out, `Reset ${l}`, false)
  }
  // Light's first row, like Lightroom's Basic panel "Tone  Auto": the button ends on the slider gutter.
  const autoRow = jsxs('div', { className: 'fw-autorow', children: [
    jsx('span', { className: 'fw-lbl', children: 'Tone' }, 'l'),
    jsx(FwButton, { className: 'fw-dev-auto', 'data-testid': 'fw-dev-auto', disabled: !pixels, title: 'Auto tone (Ctrl+U): Exposure, Contrast, Highlights, Shadows, Whites and Blacks from the picture, the widest tonal scale without clipping (one undo step)', onClick: () => runAuto(), children: 'Auto' }, 'a')
  ] }, 'auto')
  const groupSection = (g, last) => {
    const vals = developValues(dev, g.id), mine = changed.filter(x => x.group === g.id), open = !closed[g.id], off = offIds.includes(g.id)
    const eye = jsx(FwButton, { variant: 'ghost', icon: off ? 'eye-off' : 'eye', className: 'fw-dev-sec-on', 'data-testid': `fw-dev-sec-on-${g.id}`, 'aria-pressed': !off, 'aria-label': `${g.label} on`, title: off ? `Turn ${g.label} on` : `Turn ${g.label} off`, onClick: () => setGroupOn(g.id, off) }, 'on')
    return jsxs(FwSection, {
      id: g.id, testid: `fw-dev-${g.id}`, className: 'fw-dev-sec' + (off ? ' is-off' : ''), title: g.label, open, onToggle: () => setClosed({ ...closed, [g.id]: open }),
      summary: mine.length ? mine.map(x => x.control.name || x.control.label).join(' · ') : 'none',
      action: [jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-dev-sec-reset', 'data-testid': `fw-dev-sec-reset-${g.id}`, 'aria-hidden': mine.length ? undefined : 'true', tabIndex: mine.length ? 0 : -1, 'aria-label': `Reset ${g.label}`, title: mine.length ? `Reset ${g.label} (one undo step)` : `${g.label}: nothing to reset`, disabled: !mine.length, onClick: () => resetGroup(g.id) }, 'reset'), tat.button(g.id), eye],
      children: [
        // The point curves sit above the parametric sliders; a drag on the graph is one History row.
        g.points ? jsx('div', { className: 'fw-curve-wrap', onPointerDown: startPointer, children: jsx(CurveEditor, { values: vals, hist: histoRef.current, tat: tat.curve, onChange: (id, pts) => setValue(g.id, id, pts, 'drag'), onReset: id => setValue(g.id, id, [], 'reset') }) }, 'pts') : null,
        ...(g.id === 'grading' ? gradingBody(g, vals) : g.id === 'mixer' ? mixerBody(g, vals) : g.id === 'color' ? [...(wb.row || []), ...g.controls.map(row(g, vals))] : g.id === 'light' ? [autoRow, ...g.controls.map(row(g, vals))] : g.controls.map(row(g, vals))),
        last && failed ? jsx('p', { className: 'fw-faint', 'data-testid': 'fw-dev-failed', children: 'Preview unavailable: WebGL2 is off' }, 'f') : null
      ]
    }, g.id)
  }
  // Like Lightroom: the histogram heads the panel and stays in view while the groups scroll.
  const clipMark = (k, name) => jsx('button', { type: 'button', className: `fw-dev-clip is-${k === 'shadows' ? 'low' : 'high'}`, 'data-testid': `fw-dev-clip-${k === 'shadows' ? 'low' : 'high'}`, 'aria-pressed': clip[k], 'aria-label': `Show ${name} clipping`, title: `${name} clipping (J)`, onClick: () => setClip({ [k]: !clip[k] }) }, k)
  const histo = jsx('div', { className: 'fw-dev-hist', children: [jsx('canvas', { ref: histoCanvasRef, 'data-testid': 'fw-dev-hist', role: 'img', 'aria-label': 'Histogram' }, 'c'), clipMark('shadows', 'Shadow'), clipMark('highlights', 'Highlight')] }, 'hist')
  // The edits could not be kept with the project (conflict, offline, damaged, full): one line, never blocking;
  // the draft stays on the picture and in this computer's outbox.
  const keepLine = keepIssue ? jsx('p', { className: 'fw-dev-keep' + (keepIssue.kind === 'conflict' || keepIssue.kind === 'offline' ? '' : ' is-err'), role: 'status', 'data-testid': 'fw-dev-keep', 'data-kind': keepIssue.kind, title: keepIssue.title, children: keepIssue.text }, 'keep') : null
  // Presets and Copy / Paste close the list: Light stays the first group under the histogram.
  const devSection = doc ? [histo, keepLine, ...DEVELOP_GROUPS.map((g, i) => groupSection(g, i === DEVELOP_GROUPS.length - 1)), pr.section] : null

  // The pane's one reset (footer, like Reset all in the mockup); a label's double-click resets one.
  const devReset = doc ? [jsxs('div', { className: 'fw-dev-foot-btns', children: [
    jsx(FwButton, { large: true, className: 'fw-dev-foot', 'data-testid': 'fw-dev-before', 'aria-pressed': showBefore, children: 'Before', disabled: plain, title: showBefore ? 'Show the adjustments again (\\)' : 'Show the picture before the adjustments (\\)', onClick: toggleBefore }, 'dev-before'),
    jsx(FwButton, { large: true, className: 'fw-dev-foot', 'data-testid': 'fw-dev-reset', disabled: neutral, title: neutral ? 'Nothing to reset' : 'Reset every adjustment to zero (one undo step)', onClick: resetAll, children: 'Reset all' }, 'dev-reset')
  ] }, 'dev-foot')] : null
  return { autoTone: () => runAuto(), devCopy: pr.copy, devCopyChosen: pr.copyChosen, devPaste: pr.paste, wbUi: wb.wbUi || tat.ui, wbPickEnd: () => wb.pickEnd() || tat.end(), wbToggle: wb.toggle, tatKey: tat.key, devCanvasRef, devOn: Boolean(doc) && !idle && !failed && !showBefore, devCutout: Boolean(doc) && gen.cutout && !idle && !failed && !showBefore, outpaintStage: op.stage, devSection, devReset, toggleBefore, toggleClip, maskSection: mk.section, genSection: gen.section, genFoot: gen.foot, genRunBox: gen.runBox, genBusy: gen.busy, genStatus: gen.status, cropSection: [...(cr.section || []), ...(op.section || [])], cropFoot: cr.foot, cropUi: cr.cropUi, cropFlip: cr.flip, cropRotate: cr.rotate, crop: cr.crop, acceptWhy, flatten, bridgeExtra: extraRef.current, maskUi: mk.maskUi, maskOverlayRef: mk.overlayRef, toggleMaskOverlay: mk.toggleOverlay, cycleMaskOverlay: mk.cycleOverlay, maskPickEnd: mk.pickEnd, maskKey: mk.brushKey }
}
