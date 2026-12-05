// Edit > Generative > Relight, stage 1 (H.1d): the live light on the picture's shape. The image
// engine reads the shape once per picture (surface normals, /image/geometry-job) and the subject
// (the AI subject mask); develop/relight-light.js lights the picture as shown (the Original with the
// visible generative layers, develop/composite.js, passed in as getPixels) while a control moves,
// and develop draws the lit picture. Generate sends the lit picture as the edit's base, so
// the edit model renders from the light the artist set (stage 2). Live off: words only.
// Stage 1b: up to three lights (develop/relight-rig.js), one selected at a time; its controls show.
import { FwButton, FwNumber, FwSelect, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { RELIGHT_LIGHTS_MAX, RELIGHT_LIGHT_CONTROLS, RELIGHT_SCENE_CONTROLS, RELIGHT_TONES, createRelightEngine, relightGeoSize, relightPrep, relightRig } from "../../develop/relight-light.js";
import { LIGHT_DEFAULT, LIGHT_DIRS, LIGHT_PRESET, LIGHT_TONES, RIG_DEFAULT, lightDirWord, lightState, padDir, rigIsDefault, rigLights, rigOn, rigScene, rigSelected, rigSet, rigWords, sameDir } from "../../develop/relight-rig.js";
import { relightColorRows, relightSwatch } from "./relight-color-picker.js";
import { geometryFailText, geometryJob } from "../../api/geometry-job.js";
import { maskJob, maskJobBody } from "../../api/mask-job.js";
import { GlyphSpinner } from "@hermes/plugin-sdk";
import { rgbaPng } from "../../develop/composite.js";
import { jsx, jsxs } from "react/jsx-runtime";

export { LIGHT_TONES, LIGHT_DIRS, lightDirWord, padDir }
export const LIGHT_TONE_LABEL = { 'warm golden': 'Warm golden', 'neutral white': 'Neutral white', 'cool blue': 'Cool blue', 'soft daylight': 'Soft daylight', 'dim, moody': 'Dim, moody' }
export const LIGHT_DIR_LABEL = { 'from the left': 'Left', 'from the right': 'Right', 'from the front': 'Front', 'from behind': 'Behind', 'from above': 'Above', 'from below': 'Below' }
const r3 = n => Math.round(n * 1000) / 1000
// The swatch of a light: its colour (sRGB hex).
const lightHex = l => l.color

// The shapes of a picture, read once per picture (both jobs are cached by the backend too).
const SHAPES = new Map()
const SHAPES_MAX = 4
const decodePng = (pngB64, w, h) => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => { try { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h); resolve(g.getImageData(0, 0, w, h).data) } catch (error) { reject(error) } }
  img.onerror = () => reject(new Error('The shape could not be read'))
  img.src = `data:image/png;base64,${pngB64}`
})
async function readShape(scope, pictureJob, w, h) {
  const [gw, gh] = relightGeoSize(w, h)
  const geo = await geometryJob(scope, pictureJob)
  if (!geo || geo.state !== 'done' || !geo.normals || !geo.normals.png_b64) throw Object.assign(new Error('no shape'), { failure: (geo && geo.error) || {} })
  // Without a subject the light treats the whole picture as one (no rim, no flattened background).
  let subject = null
  try {
    const m = await maskJob(maskJobBody(scope, pictureJob, { mode: 'background' }))
    if (m && m.state === 'done' && !m.empty && m.mask && m.mask.png_b64) {
      const px = await decodePng(m.mask.png_b64, gw, gh)
      subject = new Uint8Array(gw * gh)
      for (let i = 0; i < gw * gh; i++) subject[i] = px[i * 4]
    }
  } catch { subject = null }
  // The depth pass for the shadows (stage 1b; an answer without one lights without shadows).
  const depth = geo.depth && geo.depth.png_b64 ? await decodePng(geo.depth.png_b64, gw, gh) : null
  return relightPrep(await decodePng(geo.normals.png_b64, gw, gh), subject, gw, gh, depth)
}
const shapeFailText = error => {
  if (error && error.failure) return geometryFailText(error.failure)
  const raw = String((error && error.message) || error || '')
  if (/^404\b/.test(raw)) return 'Live light is not available in this version.'
  return geometryFailText({ code: /unreachable|ECONN|Failed to fetch/i.test(raw) ? 'comfyui_unreachable' : '' })
}

export function useImageRelight({ on, doc, scope, pictureJob, getPixels }) {
  const [rig, setRig] = useState(RIG_DEFAULT)
  // The colour picker of the selected light (open or not), and the hue it keeps while the colour has none.
  const [picker, setPicker] = useState(false)
  const [hue, setHue] = useState(30)
  const live = rig.live
  const [, bump] = useState(0)
  const key = doc && pictureJob ? `${pictureJob}:${doc.w}x${doc.h}` : ''
  const shape = key ? SHAPES.get(key) || null : null
  useEffect(() => {
    if (!on || !live || !key || !scope || SHAPES.has(key)) return
    const entry = { state: 'reading', prep: null, text: '' }
    SHAPES.set(key, entry)
    while (SHAPES.size > SHAPES_MAX) SHAPES.delete(SHAPES.keys().next().value)
    readShape(scope, pictureJob, doc.w, doc.h).then(prep => { entry.state = 'ready'; entry.prep = prep })
      .catch(error => { entry.state = 'failed'; entry.text = shapeFailText(error) })
      .finally(() => bump(n => n + 1))
  }, [on, live, key, scope, shape ? shape.state : ''])
  const retry = () => { if (key) SHAPES.delete(key); bump(n => n + 1) }
  // One change of the rig (a click, a drag, the agent): the same rule for all (relight-rig.js).
  const apply = p => setRig(r => rigSet(r, p).rig)
  const sel = Math.min(rig.sel, rig.lights.length - 1), L = rigSelected(rig), dir = L.dir
  const lit0 = rigOn(rig).length > 0

  // One GL context, made when the light first shows, gone with the panel's owner.
  const engRef = useRef({ engine: null, failed: false, src: null, prep: null, key: '', out: null })
  useEffect(() => () => { const e = engRef.current; if (e.engine) e.engine.dispose(); e.engine = null }, [])
  const ready = Boolean(shape && shape.state === 'ready')
  // With every light off the picture keeps its own light (Photoshop: the original light remains).
  const active = Boolean(on && live && ready && doc && !engRef.current.failed && lit0)
  const lightKey = JSON.stringify([rigLights(rig), rigScene(rig)])
  // The shown picture lit (RGBA at picture size), or null when the light is not showing.
  const lit = original => {
    if (!active || !original) return null
    const e = engRef.current
    if (e.src === original && e.prep === shape.prep && e.key === lightKey && e.out) return e.out
    try {
      if (!e.engine) e.engine = createRelightEngine(document.createElement('canvas'))
      e.engine.setPicture(original, doc.w, doc.h)
      e.engine.setGeometry(shape.prep)
      e.out = e.engine.render(relightRig(rigLights(rig), rigScene(rig)))
      e.src = original; e.prep = shape.prep; e.key = lightKey
      return e.out
    } catch { e.failed = true; e.out = null; return null }
  }
  // The edit's base: the lit composite (Original + visible layers) as PNG bytes (null: words only).
  const basePng = async () => {
    const px = doc ? lit(getPixels ? getPixels() : null) : null
    return px ? rgbaPng(px, doc.w, doc.h) : null
  }
  const reading = Boolean(on && live && key && scope && (!shape || shape.state === 'reading'))
  const waitWhy = reading ? 'Reading the shape of the picture' : !lit0 ? 'All lights off' : ''
  // The words of every light that is on (the edit model reads them), then the artist's own.
  const prompt = extra => [rigWords(rig), extra && extra.trim() ? extra.trim() : ''].filter(Boolean).join(', ')
  const word = lightDirWord(dir)
  const behind = dir[2] < 0

  // ---- panel ----
  const resetBtn = (label, testid, moved, onClick) => jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': testid, 'aria-label': `Reset ${label}`, title: `Reset ${label}`, tabIndex: moved ? 0 : -1, 'aria-hidden': moved ? undefined : 'true', onClick }, 'r')
  const pickRow = (label, testid, value, options, labels, set, moved, reset) => jsxs('div', { className: 'fw-prow', 'data-testid': testid, children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsxs('div', { className: 'fw-pctl', children: [jsx(FwSelect, { label, value, options, labels, onChange: set }, 's'), resetBtn(label, `${testid}-reset`, moved, reset)] }, 'c')] }, testid)
  // The lights (Photoshop Relight's light list): eye, swatch, name and side, remove; + adds one (at most 3).
  const full = rig.lights.length >= RELIGHT_LIGHTS_MAX
  const lightsRow = jsxs('div', { className: 'fw-light-lights', 'data-testid': 'fw-gen-lights', 'data-selected': String(sel + 1), children: [
    jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Lights' }, 'l'), jsxs('div', { className: 'fw-pctl', children: [
      jsx('span', { className: 'fw-grow' }, 'g'),
      // + first, the reset last: it stands in the reset column of every row below.
      jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fw-gen-light-add', 'aria-label': 'Add light', title: full ? `At most ${RELIGHT_LIGHTS_MAX} lights` : 'Add light', disabled: full, onClick: () => apply({ add: true }) }, 'a'),
      resetBtn('Lights', 'fw-gen-light-lights-reset', !rigIsDefault(rig), () => setRig(r => ({ ...r, lights: [LIGHT_DEFAULT], sel: 0 })))
    ] }, 'c')] }, 'h'),
    jsx('div', { className: 'fw-light-list', role: 'listbox', 'aria-label': 'Lights', children: rig.lights.map((l, i) => jsxs('div', { className: 'fw-light-item' + (i === sel ? ' is-sel' : '') + (l.on ? '' : ' is-off'), role: 'option', 'aria-selected': i === sel, 'data-testid': 'fw-gen-light-item', 'data-on': String(l.on), children: [
      jsx(FwButton, { variant: 'ghost', icon: l.on ? 'eye' : 'eye-off', 'data-testid': 'fw-gen-light-eye', 'aria-pressed': l.on, 'aria-label': `${l.on ? 'Turn off' : 'Turn on'} light ${i + 1}`, title: l.on ? 'Turn off' : 'Turn on', onClick: () => setRig(r => ({ ...rigSet(r, { light: i + 1, on: !l.on }).rig, sel: r.sel })) }, 'e'),
      jsxs('button', { type: 'button', className: 'fw-light-pick', 'data-testid': 'fw-gen-light-select', 'aria-pressed': i === sel, title: `Select light ${i + 1}`, onClick: () => apply({ light: i + 1 }), children: [
        jsx('span', { className: 'fw-light-sw', style: { background: lightHex(l) } }, 's'),
        jsx('span', { className: 'fw-light-name', children: `Light ${i + 1}` }, 'n'),
        jsx('span', { className: 'fw-light-side', children: LIGHT_DIR_LABEL[lightDirWord(l.dir)] }, 'd')
      ] }, 'p'),
      jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fw-gen-light-remove', 'aria-label': `Remove light ${i + 1}`, title: rig.lights.length > 1 ? 'Remove' : 'Relight needs at least one light', disabled: rig.lights.length <= 1, onClick: () => apply({ light: i + 1, remove: true }) }, 'x')
    ] }, i)) }, 'list')
  ] }, 'lights')
  const padRef = useRef({ drag: false })
  // The disc is the pad less the dot's radius (6 px) on each side, as drawn.
  const padAt = (l, r) => [r.left + 6 + ((l.dir[0] + 1) / 2) * (r.width - 12), r.top + 6 + ((1 - l.dir[1]) / 2) * (r.height - 12)]
  const fromPointer = (event, el) => { const r = el.getBoundingClientRect(); apply({ x: ((event.clientX - r.left - 6) / Math.max(1, r.width - 12)) * 2 - 1, y: 1 - ((event.clientY - r.top - 6) / Math.max(1, r.height - 12)) * 2 }) }
  const padKeys = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }
  const dotOf = (l, i) => jsx('span', { className: 'fw-light-pad-dot' + (l.dir[2] < 0 ? ' is-behind' : '') + (i === sel ? '' : ' is-other') + (l.on ? '' : ' is-off'), 'data-light': String(i + 1), style: { left: `calc(6px + ${(l.dir[0] + 1) / 2} * (100% - 12px))`, top: `calc(6px + ${(1 - l.dir[1]) / 2} * (100% - 12px))`, '--fw-light': lightHex(l) } }, i)
  const pad = jsx('div', { className: 'fw-light-pad', role: 'group', tabIndex: 0, 'aria-label': `Light ${sel + 1} direction: ${LIGHT_DIR_LABEL[word]}`, title: 'Light direction (arrow keys)', 'data-testid': 'fw-gen-light-pad', 'data-x': String(r3(dir[0])), 'data-y': String(r3(dir[1])),
    onPointerDown: event => {
      const el = event.currentTarget, r = el.getBoundingClientRect()
      el.setPointerCapture(event.pointerId); padRef.current.drag = true
      // A press on another light's dot selects that light (its drag follows); elsewhere the selected light moves there.
      const hit = rig.lights.findIndex((l, i) => { if (i === sel) return false; const [x, y] = padAt(l, r); return Math.hypot(x - event.clientX, y - event.clientY) <= 8 })
      if (hit >= 0) apply({ light: hit + 1 }); else fromPointer(event, el)
    },
    onPointerMove: event => { if (padRef.current.drag) fromPointer(event, event.currentTarget) },
    onPointerUp: () => { padRef.current.drag = false },
    onPointerCancel: () => { padRef.current.drag = false },
    onKeyDown: event => { const k = padKeys[event.key]; if (!k) return; event.preventDefault(); event.stopPropagation(); apply({ x: dir[0] + k[0], y: dir[1] + k[1] }) },
    // The selected light's dot first (the others smaller, in their colours).
    children: [dotOf(L, sel), ...rig.lights.map((l, i) => (i === sel ? null : dotOf(l, i)))] }, 'pad')
  const dirMoved = !sameDir(dir, LIGHT_DEFAULT.dir)
  const padRow = jsxs('div', { className: 'fw-prow fw-light-padrow', children: [jsx('span', { className: 'fw-lbl', children: 'Direction' }, 'l'), jsxs('div', { className: 'fw-pctl', children: [pad, resetBtn('Direction', 'fw-gen-light-pad-reset', dirMoved, () => apply({ x: LIGHT_DEFAULT.dir[0], y: LIGHT_DEFAULT.dir[1], behind: false }))] }, 'c')] }, 'padrow')
  const fmt = v => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '')
  const sliderRow = (value, set) => ([id, label, min, max, step, def]) => {
    const moved = value(id) !== def, reset = () => set(id, def)
    return jsxs(FieldRow, { className: 'fw-devrow' + (moved ? ' is-changed' : ''), 'data-control': id, children: [
      jsx('span', { className: 'fw-lbl', title: `${label} · double-click resets`, onDoubleClick: reset, children: label }, 'l'),
      jsx(FwNumber, { label, testid: `fw-gen-light-${id}`, steppers: false, value: value(id), min, max, step, format: fmt, onCommit: n => set(id, n) }, 'n'),
      resetBtn(label, `fw-gen-light-${id}-reset`, moved, reset),
      jsx('div', { className: 'fw-devrow-track', onDoubleClick: reset, children: jsx(FwSlider, { label: `${label} slider`, origin: def, min, max, step, value: value(id), onChange: n => set(id, n) }) }, 's')
    ] }, id)
  }
  const setVal = (id, n) => apply({ [id]: n })
  const liveRow = jsx('div', { className: 'fw-checks', children: jsxs('label', { className: 'fw-check', title: 'Show the light on the picture now; Generate renders from it', children: [jsx('input', { type: 'checkbox', checked: live, 'data-testid': 'fw-gen-light-live', onChange: event => apply({ live: event.target.checked }) }, 'i'), jsx('span', { children: 'Live light' }, 't')] }) }, 'live')
  const status = on && live && shape && shape.state === 'failed'
    ? jsxs('div', { className: 'fw-gen-job', 'data-testid': 'fw-gen-light-shape', 'data-state': 'failed', role: 'alert', children: [jsx('span', { children: shape.text }, 't'), jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-gen-light-retry', title: 'Read the shape again', onClick: retry, children: 'Retry' }, 'r')] }, 'shape')
    : reading ? jsxs('div', { className: 'fw-gen-job', 'data-testid': 'fw-gen-light-shape', 'data-state': 'running', role: 'status', children: [jsx(GlyphSpinner, {}, 's'), jsx('span', { children: 'Reading the shape…' }, 't')] }, 'shape')
      : on && live && engRef.current.failed ? jsx('p', { className: 'fw-faint', 'data-testid': 'fw-gen-light-shape', 'data-state': 'failed', children: 'Live light needs WebGL2' }, 'shape') : null
  const rows = on ? [
    lightsRow,
    // Light: the five tones as presets; a free colour shows "Custom" or its temperature.
    jsxs('div', { className: 'fw-prow', 'data-testid': 'fw-gen-light-tone', children: [jsx('span', { className: 'fw-lbl', children: 'Light' }, 'l'), jsxs('div', { className: 'fw-pctl', children: [
      jsx(FwSelect, { label: 'Light', value: L.tone, options: L.tone === 'custom' ? [...LIGHT_TONES, 'custom'] : LIGHT_TONES, labels: { ...LIGHT_TONE_LABEL, custom: L.kelvin ? `${L.kelvin} K` : 'Custom' }, onChange: v => { if (v !== 'custom') apply({ tone: v }) } }, 's'),
      resetBtn('Light', 'fw-gen-light-tone-reset', L.color !== LIGHT_DEFAULT.color, () => apply({ tone: LIGHT_DEFAULT.tone }))
    ] }, 'c')] }, 'tone'),
    // Color: the swatch (its hex or temperature) opens the colour picker of the selected light.
    jsxs('div', { className: 'fw-prow fw-light-colorrow', 'data-testid': 'fw-gen-light-color', children: [jsx('span', { className: 'fw-lbl', children: 'Color' }, 'l'), jsx('div', { className: 'fw-pctl', children: relightSwatch({ color: L.color, text: L.kelvin ? `${L.kelvin} K` : L.color, open: picker, index: sel + 1, onClick: () => setPicker(o => !o) }) }, 'c')] }, 'color'),
    picker ? relightColorRows({ light: L, hue, setHue, apply, resetBtn, moved: L.color !== LIGHT_DEFAULT.color, reset: () => apply({ tone: LIGHT_DEFAULT.tone }) }) : null,
    pickRow('From', 'fw-gen-light-dir', word, LIGHT_DIRS, LIGHT_DIR_LABEL, v => apply({ from: LIGHT_PRESET[v] ? v : 'from the left' }), dirMoved, () => apply({ from: 'from the left' })),
    live ? padRow : null,
    ...(live ? RELIGHT_LIGHT_CONTROLS.map(sliderRow(id => L[id], setVal)) : []),
    // Background only where the picture has a subject (without one, all of it is the subject).
    ...(live ? RELIGHT_SCENE_CONTROLS.filter(c => c[0] !== 'background' || (ready && shape.prep.hasSubject)).map(sliderRow(id => rig[id], setVal)) : []),
    liveRow,
    status
  ] : null

  // ---- agent ----
  // The selected light's fields at the top (as stage 1 named them), every light in `lights`.
  const agentState = () => ({ ...lightState(L), ...rigScene(rig), live, shape: !key || !live ? 'none' : !shape ? 'reading' : shape.state, selected: sel + 1, lights: rig.lights.map(lightState) })
  // Fields as set_edit_light names them (the backend bridge checked the ranges); one call, one change.
  const set = p => {
    const done = rigSet(rig, p)
    if (!done.ok) return { ok: false, reason: done.reason }
    setRig(done.rig)
    return { ok: true, from: lightDirWord(rigSelected(done.rig).dir), light: done.light, lights: done.rig.lights.length }
  }
  // What Accept as version records (the compose recipe): the lights that are on and the scene.
  const recipe = () => (active ? { lights: rig.lights.filter(l => l.on).map(l => ({ color: l.color, kelvin: l.kelvin, from: lightDirWord(l.dir), x: r3(l.dir[0]), y: r3(l.dir[1]), behind: l.dir[2] < 0, strength: l.strength, softness: l.softness })), ...rigScene(rig) } : null)
  return { rows, lit, basePng, active, waitWhy, prompt, tone: L.tone, word, agentState, set, recipe }
}
