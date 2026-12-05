// The Previz view of the Script page (lane w20-plan2 B2-B5; planning board round 2 panels 6a/6b/6c; DESIGN.md "Previz").
// One set per scene (POST /projects/previz/*), every shot a camera in it (the shot record's camera: the ONLY camera).
// Centre: the active shot's frame with the context around it, thirds, nothing else on the canvas; below: the scene's
// shots as a strip (one cell per shot, as wide as its duration, its own picture), the active cell drives the view.
// The inspector part (PrevizInspector) holds the top view (drag the camera, its target, figures and boxes), Camera
// (lens 18-135, height, Key Start | End for a moving shot), Figures (turn, pose, this shot only), Set (+ Box) and
// Keep frame (role Previz, a composition reference, never a keyframe). Hermes' changes are proposals: the Hermes line
// (mark, label, Undo, Dismiss) and a mark on the cells it touched.
import { useEffect, useLayoutEffect, useRef, useState } from "../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { rest } from "../shared/api/runtime.js";
import { usePluginEvent } from "../shared/api/plugin-events.js";
import { FwIcon } from "../shared/ui/icons.js";
import { HermesMark } from "../shared/ui/hermes-mark.js";
import { FwNumber, FwSection } from "../shared/ui/primitives/slider.js";
import { SHOT_VOCAB, durText, shotCodes } from "./shot-vocab.js";
import { shotOf } from "./shot-plan-store.js";
import { $planNotice, conflictAnswer, same, useRequestOrder } from "./plan-sync.js";
import { DEFAULT_CAMERA, defaultCamera, evaluate, figureTone, figureTones, frameSignature, sampleTimes } from "./previz-eval.js";

const loadRender = () => import("./previz-render.js");
const LENSES = [18, 24, 35, 50, 85, 135]
const MOVING = new Set(['dolly_in', 'dolly_out', 'truck', 'pedestal', 'crane', 'arc', 'pan', 'tilt', 'zoom', 'handheld'])
const r3 = v => Math.round(v * 1000) / 1000
// Canvas buffer sizes in picture pixels (what three.js renders into), not control heights.
const CELL_PX = { w: 160, h: 90 }, TOP_PX = { w: 256, h: 176 }

// Lane w20-plan2 (architecture review finding 3): reads and writes carry the request order of (project, scene): a late
// answer of another project or scene is dropped. writeSet takes set => patch (derived again from the fresh set after
// previz_conflict) or a fixed patch, sent again only when the parts it replaces did not change meanwhile; ``kept`` and
// ``overrides`` are per shot (merged by the server), so they never conflict.
function usePreviz(projectRef, scene, visible) {
  const [doc, setDoc] = useState(null)
  const ref = useRef(null)
  const pid = projectRef && projectRef.project_id
  const order = useRequestOrder(`${pid || ''}|${scene || ''}`)
  const read = async () => {
    if (!pid || !scene) return null
    const t = order.ticket()
    const out = await rest('/projects/previz/read', { method: 'POST', body: { project_ref: projectRef, scene }, timeoutMs: 20_000 }).catch(() => null)
    if (!order.live(t)) return null
    if (out && out.ok && order.show(t)) { ref.current = out; setDoc(out) }
    return out
  }
  useEffect(() => { ref.current = null; setDoc(null); if (visible) void read() }, [pid, scene, visible])
  usePluginEvent('media.changed', () => { if (visible) void read() })
  const call = async (path, body) => {
    const t = order.ticket()
    const out = await rest(`/projects/previz/${path}`, { method: 'POST', body: { project_ref: projectRef, ...body }, timeoutMs: 30_000 }).catch(e => ({ ok: false, reason_code: 'unreachable', message: String((e && e.message) || e) }))
    if (!order.live(t)) return { ok: false, reason_code: 'project_changed', message: 'Another project or scene is open now.' }
    if (out && out.ok && order.show(t)) { ref.current = out; setDoc(out); $planNotice.set('') }
    return out
  }
  const setOf = d => (d && d.scenes ? d.scenes[scene] : null)
  const writeSet = async patch => {
    const derive = typeof patch === 'function' ? patch : null
    let body = derive ? derive(setOf(ref.current)) : patch
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!body) return null
      const out = await call('write', { expected_revision: (ref.current && ref.current.revision) || 0, scene, set: body })
      if (!out || out.reason_code !== 'previz_conflict') return out
      const before = setOf(ref.current)
      const fresh = await read()
      if (!fresh || !fresh.ok) return out
      if (derive) { body = derive(setOf(fresh)); continue }
      const moved = ['floor', 'boxes', 'figures'].filter(k => k in body && !same(before && before[k], setOf(fresh) && setOf(fresh)[k]))
      if (moved.length) { const answer = conflictAnswer('previz_conflict', moved.map(k => `the set's ${k}`)); $planNotice.set(answer.message); return answer }
    }
    return { ok: false, reason_code: 'previz_conflict', message: 'The set kept changing; nothing was saved.' }
  }
  return { doc, read, call, writeSet, set: doc && doc.scenes ? doc.scenes[scene] : null }
}

/** The scene's set with its heading (w23-pvlook (a): the light follows INT/EXT and the time of the scene heading). */
function sceneSet(pv, data, scene) {
  if (!pv.set) return null
  const sc = data && data.state && data.state.scenes ? data.state.scenes[scene] : null
  const heading = String((sc && sc.text) || '').split('\n').find(l => l.trim()) || ''
  return { ...pv.set, heading: heading.trim() }
}
const MATTE = 0.95 // w23-pvlook (b): the passepartout's default opacity (Blender's slider; board 6a reads near opaque)
const matteOf = set => (set && Number.isFinite(set.matte) ? set.matte : MATTE)

/** The scene's shots with their record and the camera previz uses: the shot record's, else (w21-pv item 1) the
 *  default framing of its Size, Angle, Lens and Movement on the figures it names (``stored`` tells them apart). */
function sceneShots(data, plan, scene, cameras, set = null) {
  return ((data.derived && data.derived.shots) || []).filter(s => s.scene === scene).map(s => {
    const rec = shotOf(plan, s.id)
    const frame = { ...rec.details, text: s.text, elements: rec.elements }
    const stored = (cameras && cameras[s.id]) || rec.camera || null
    return { ...s, rec, frame, stored: Boolean(stored), camera: stored || (set ? defaultCamera(set, { id: s.id, frame }) : null), dur: Number(rec.details.dur) || 2.5 }
  })
}

/** A canvas that draws itself through the renderer when its inputs change (lazy three.js). */
function PvCanvas({ draw, deps, className, testid, width, height, onReady, children, ...rest }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    let gone = false
    const c = ref.current
    if (!c) return undefined
    void loadRender().then(R => { if (gone) return; const out = draw(R, c); c.dataset.drawn = String((Number(c.dataset.drawn) || 0) + 1); if (onReady) onReady(out) }).catch(() => { if (c) c.dataset.drawn = 'error' })
    return () => { gone = true }
  }, deps)
  return jsx('canvas', { ref, className, 'data-testid': testid, width, height, ...rest, children })
}

function HermesLine({ proposal, busy, error, onUndo, onDismiss }) {
  return jsxs('div', { className: 'fss2-hd fpv-hd', role: 'status', 'data-testid': 'previz-hermes', 'data-proposal': proposal.id, children: [
    jsx(HermesMark, { decorative: true, className: 'fss2-hd-mark' }, 'h'),
    jsxs('span', { className: 'fss2-hd-text', title: proposal.label, children: [jsx('span', { className: 'fss2-hd-at', children: 'Hermes' }, 'a'), ` ${proposal.label}`] }, 't'),
    error ? jsx('span', { className: 'fss2-hd-err', 'data-testid': 'previz-hermes-error', children: error }, 'e') : null,
    jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fss2-hd-txt', 'data-testid': 'previz-hermes-undo', disabled: busy, title: "Undo Hermes' change", onClick: onUndo, children: 'Undo' }, 'u'),
    jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': 'previz-hermes-dismiss', disabled: busy, 'aria-label': 'Dismiss', title: 'Dismiss (keep the change)', onClick: onDismiss, children: jsx(FwIcon, { name: 'x' }) }, 'x')
  ] })
}

/** The centre: view + strip. ``active`` = the shot whose camera drives the view. */
function PrevizView({ data, plan, scene, pv, active, onActive, playT, setPlayT, line, onKeep = null }) {
  const set = sceneSet(pv, data, scene)
  const cams = (pv.doc && pv.doc.cameras) || {}
  const shots = sceneShots(data, plan, scene, cams, set)
  const shot = shots.find(s => s.id === active) || shots[0] || null
  const wrap = useRef(null)
  const [size, setSize] = useState({ w: 960, h: 540 })
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setSize({ w: Math.max(64, Math.round(r.width)), h: Math.max(64, Math.round(r.height)) }) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [rect, setRect] = useState(null)
  const [hover, setHover] = useState(null)
  const stripRef = useRef(null)
  const [cellPx, setCellPx] = useState({ w: CELL_PX.w, h: CELL_PX.h })
  useLayoutEffect(() => { // the cells' CSS width x device pixels: the picture is drawn at the size it is shown
    const el = stripRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => { const c = el.querySelector('.fpv-cell-pics'); if (!c) return; const dpr = window.devicePixelRatio || 1, w = Math.max(64, Math.round(c.getBoundingClientRect().width * dpr)); setCellPx(p => (p.w === w ? p : { w, h: Math.round(w * 9 / 16) })) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [figs, setFigs] = useState([]) // w21-pv: where each figure lands (head box, tag point) in canvas pixels
  const [lightId, setLightId] = useState('')
  const [kit, setKit] = useState('') // w39-p2-previz: the kit pieces the view built (a page fact, no UI)
  const [horizon, setHorizon] = useState(null)
  const [face, setFace] = useState(null)
  const proposal = ((pv.doc && pv.doc.proposals) || []).filter(p => p.state === 'open').slice(-1)[0] || null
  const marked = new Set(proposal ? proposal.shots : [])
  const total = shots.reduce((s, x) => s + x.dur, 0) || 1
  const sig = JSON.stringify([set, shot && shot.camera, shot && shot.id])
  const sceneNumber = ((data.derived && data.derived.numbers) || {})[scene] || ''
  // w35-ui item 11: the tags of the figures in the frame, placed together so no two collide (placeTags)
  const shownTags = rect ? figs.filter(f => f.front && !f.covered /* w39-p2-previz: the set hides it */ && f.head.x1 >= rect.x && f.head.x0 <= rect.x + rect.w && f.head.y1 >= rect.y && f.head.y0 <= rect.y + rect.h && !hidden(f, figs)) : []
  const tagPlaces = rect ? placeTags(shownTags, rect) : new Map()
  return jsxs('div', { className: cn('fpv', line && 'has-line'), tabIndex: -1, onKeyDown: e => keepKey(e, () => { if (shot && onKeep) void onKeep(shot.id) }), 'data-testid': 'previz-view', 'data-scene': scene || undefined, 'data-shot': shot ? shot.id : undefined, children: [
    jsxs('div', { className: 'fpv-stage', ref: wrap, children: [
      set && shot ? jsx(PvCanvas, { className: 'fpv-canvas', testid: 'previz-canvas', width: size.w, height: size.h, 'data-t': String(playT), 'aria-label': `Shot ${shot.number} previz`,
        deps: [sig, size.w, size.h, playT], draw: (R, c) => R.viewInto(c, set, { id: shot.id, camera: shot.camera }, playT), onReady: out => { setKit((out && out.kit) || ''); setRect(out && out.rect); setHorizon((out && out.horizon) || null); setFace((out && out.face) || null); setFigs((out && out.figures) || []); setLightId((out && out.light) || '') } }, 'c') : null,
      // w23-pvlook (b) (Blender passepartout, Unreal Constrain Aspect Ratio): an opaque matte outside the gate, its
      // opacity the set's Matte (the artist's, default 0.92)
      rect ? jsxs('div', { className: 'fpv-frame', 'data-testid': 'previz-frame', 'data-light': lightId || undefined, 'data-kit': kit || undefined, 'data-horizon': horizon ? JSON.stringify(horizon) : undefined, 'data-face': face ? JSON.stringify(face) : undefined, 'data-matte': String(matteOf(set)), 'data-figures': JSON.stringify(figs.map(f => ({ id: f.id, name: f.name, front: f.front, head: f.head, feet: f.feet, shadow: f.shadow, floor: f.floor, cast: f.cast, litFloor: f.litFloor, lit: f.lit, shade: f.shade, edge: f.edge, band: f.band, ring: f.ring, wallCast: f.wallCast, wallLit: f.wallLit, body: f.body, parts: f.parts, depth: f.depth }))), style: { left: rect.x, top: rect.y, width: rect.w, height: rect.h, '--fpv-matte': `${Math.round(matteOf(set) * 100)}%` }, children: [
        jsx('span', { className: 'fpv-third fpv-v1' }, 'a'), jsx('span', { className: 'fpv-third fpv-v2' }, 'b'), jsx('span', { className: 'fpv-third fpv-h1' }, 'c'), jsx('span', { className: 'fpv-third fpv-h2' }, 'd')
      ] }, 'f') : null,
      // w21-pv item 2: a name tag at each figure in the frame (board 6a); w23-pvlook (e) (Shot Designer / Unreal: a name
      // never sits on the frame line): above the head inside the frame when it fits, else beside the head, else in the
      // matte just outside the frame's top edge.
      ...shownTags.map(f => {
        const at = tagPlaces.get(f.id)
        return jsx('span', { className: 'fpv-tag', 'data-testid': 'previz-tag', 'data-id': f.id, 'data-place': at.place, 'data-user-text': '1', style: { left: at.x, top: at.y }, children: f.name }, 'tag' + f.id) }),
      !shots.length ? jsx('div', { className: 'fpv-empty', 'data-testid': 'previz-empty', children: `Scene ${sceneNumber} · no shots` }, 'e') : null
    ] }, 'stage'),
    jsxs('div', { ref: stripRef, className: 'fpv-strip', role: 'listbox', 'aria-label': 'Shots', 'data-testid': 'previz-strip', children: shots.map(s => {
      const on = shot && s.id === shot.id
      const moving = Boolean(s.camera && s.camera.end)
      const kept = set && set.kept && set.kept[s.id]
      return jsxs('button', { type: 'button', role: 'option', 'aria-selected': on, className: cn('fpv-cell fw-b', on && 'is-on', marked.has(s.id) && 'is-hermes'), 'data-testid': 'previz-cell', 'data-shot': s.id, 'data-moving': moving ? 'true' : undefined, 'data-kept': kept ? 'true' : undefined,
        title: `Shot ${s.number}${shotCodes(s.rec.details) ? ' · ' + shotCodes(s.rec.details) : ''}`, onClick: () => { setPlayT(0); onActive(s.id) }, children: [
          // w21-pv item 5: one picture per shot, drawn at the cell's own pixel size (sharp); a moving shot shows Start, and
          // End while the pointer is on the cell's right half (the tag says which).
          jsxs('span', { className: 'fpv-cell-pics', onPointerMove: moving ? e => { const r = e.currentTarget.getBoundingClientRect(); setHover({ id: s.id, end: e.clientX - r.left > r.width / 2 }) } : undefined, onPointerLeave: moving ? () => setHover(null) : undefined, children: [
            set ? jsx(PvCanvas, { className: 'fpv-cell-c', testid: 'previz-cell-canvas', width: cellPx.w, height: cellPx.h, 'data-t': moving && hover && hover.id === s.id && hover.end ? '1' : '0',
              deps: [JSON.stringify([set, s.camera]), cellPx.w, moving && hover && hover.id === s.id && hover.end], draw: (R, c) => R.shotInto(c, set, { id: s.id, camera: s.camera }, moving && hover && hover.id === s.id && hover.end ? 1 : 0) }, 'a') : null,
            moving ? jsx('span', { className: 'fpv-cell-key', 'data-testid': 'previz-cell-key', children: hover && hover.id === s.id && hover.end ? 'End' : 'Start' }, 'k') : null
          ] }, 'p'),
          jsxs('span', { className: 'fpv-cell-l', children: [jsx('span', { className: 'fpl-num', children: s.number }, 'n'), jsx('span', { className: 'fpl-codes', children: shotCodes(s.rec.details) || durText(s.dur) }, 'c'), marked.has(s.id) ? jsx(HermesMark, { decorative: true, className: 'fpv-hmark' }, 'h') : null] }, 'l')
        ] }, s.id)
    }) }, 'strip')
  ] })
}

/** Top view: drag the camera (start or end key), its target, a figure or a box; positions in metres. */
function TopView({ set, shot, shots = [], keyName, onCamera, onFigure, onBox }) {
  const box = useRef(null)
  const map = useRef(null)
  const [drag, setDrag] = useState(null)
  const [, setTick] = useState(0)
  // w22-pv item 4 (board 6a Plan / pv3d.js: 11 px labels): the labels' size in viewBox units for 11.5 px as shown
  const [shownW, setShownW] = useState(256)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => { const w = Math.round(el.getBoundingClientRect().width); if (w > 0) setShownW(w) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cam = shot && shot.camera
  const k = cam ? (keyName === 'end' && cam.end ? cam.end : cam.start) : null
  const fit = [...((set && set.boxes) || []).filter(b => /wall/i.test(b.name)).map(b => [b.pos[0], b.pos[2]]), ...shots.filter(o => o.camera).flatMap(o => [o.camera.start, o.camera.end].filter(Boolean).flatMap(q => [[q.pos[0], q.pos[2]], [q.at[0], q.at[2]]]))]
  const draw = (R, c) => { map.current = R.topInto(c, set, { id: shot.id, camera: cam }, keyName === 'end' ? 1 : 0, { fit }); return map.current }
  const frame = evaluate(set, { id: shot && shot.id, camera: cam }, keyName === 'end' ? 1 : 0)
  const mk = (kind, id, x, z, label) => {
    const m = map.current
    if (!m) return null
    const [px, py] = m.toPx(x, z)
    return jsx('span', { className: cn('fpv-mk', 'is-' + kind), 'data-testid': `previz-top-${kind}`, 'data-id': id, style: { left: `${(px / 256) * 100}%`, top: `${(py / 176) * 100}%` }, title: label,
      onPointerDown: e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ kind, id }) } }, kind + id)
  }
  const move = e => {
    const c = box.current && box.current.querySelector('canvas')
    if (!drag || !map.current || !c) return
    const r = c.getBoundingClientRect()
    const [x, z] = map.current.toWorld((e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height))
    setDrag(d => ({ ...d, x: r3(x), z: r3(z) }))
  }
  const drop = () => {
    const d = drag
    setDrag(null)
    if (!d || d.x === undefined) return
    if (d.kind === 'camera') onCamera('camera', [d.x, d.z])
    else if (d.kind === 'target' && k) {
      // w21-pv item 4: the aim handle sits at the frustum's tip (never on a figure); dragging it turns the camera toward
      // the point, keeping the aim's distance (Shot Designer's rotate handle)
      const dx = d.x - k.pos[0], dz = d.z - k.pos[2], l = Math.hypot(dx, dz) || 1, dist = Math.hypot(k.at[0] - k.pos[0], k.at[2] - k.pos[2]) || 1
      onCamera('target', [r3(k.pos[0] + (dx / l) * dist), r3(k.pos[2] + (dz / l) * dist)])
    }
    else if (d.kind === 'figure') onFigure(d.id, [d.x, d.z])
    else if (d.kind === 'box') onBox(d.id, [d.x, d.z])
  }
  const live = (kind, id, x, z) => (drag && drag.kind === kind && drag.id === id && drag.x !== undefined ? [drag.x, drag.z] : [x, z])
  const [cx, cz] = k ? live('camera', 'cam', k.pos[0], k.pos[2]) : [0, 0]
  const [tx, tz] = k ? live('target', 'cam', k.at[0], k.at[2]) : [0, 0]
  // Markers sit in canvas pixels (256 x 176) scaled to the shown width: the layer is the canvas' own box.
  return jsxs('div', { className: 'fpv-top', ref: box, 'data-testid': 'previz-top', style: { '--fpv-plan-fs': `${(11.5 * 256 / shownW).toFixed(2)}px` }, onPointerMove: move, onPointerUp: drop, onPointerCancel: () => setDrag(null), children: [
    jsx(PvCanvas, { className: 'fpv-top-c', width: TOP_PX.w, height: TOP_PX.h, deps: [JSON.stringify([set, cam, keyName, fit])], draw, onReady: () => setTick(t => t + 1) }, 'c'),
    map.current ? jsxs('svg', { className: 'fpv-top-svg', viewBox: '0 0 256 176', 'aria-hidden': 'true', 'data-floor': map.current.floorPx ? JSON.stringify(map.current.floorPx) : undefined, children: [
      // w21-pv item 4 (board 6a Plan): walls and boxes as outlines, every camera of the scene with its frustum and number
      // (the active one bright), each figure as its initial with a facing tick.
      ...frame.boxes.map(b => { const [x, z] = live('box', b.id, b.pos[0], b.pos[2]); const [px, py] = map.current.toPx(x, z), sc = map.current.scale
        return jsx('rect', { className: cn('fpv-p-box', /wall/i.test(b.name) && 'is-wall'), 'data-testid': 'previz-plan-box', x: px - (b.size[0] * sc) / 2, y: py - (b.size[2] * sc) / 2, width: Math.max(1.5, b.size[0] * sc), height: Math.max(1.5, b.size[2] * sc), transform: `rotate(${-(b.yaw || 0)} ${px} ${py})` }, 'b' + b.id) }),
      ...shots.filter(o => o.camera).map(o => {
        const on = o.id === (shot && shot.id), ok = on ? k : o.camera.start
        const [x0, z0] = on ? [cx, cz] : [ok.pos[0], ok.pos[2]], [x1, z1] = on ? [tx, tz] : [ok.at[0], ok.at[2]]
        const [px, py] = map.current.toPx(x0, z0), [ax, ay] = map.current.toPx(x1, z1)
        // w22-pv item 4: the frustum stops short of the figure it aims at (it never covers a figure mark)
        const ang = Math.atan2(ay - py, ax - px), half = Math.atan(18 / (Number(o.camera.lens_mm) || 35)), L = Math.max(12, Math.min(on ? 34 : 22, Math.hypot(ax - px, ay - py) - 10))
        const pts = [[px, py], [px + Math.cos(ang - half) * L, py + Math.sin(ang - half) * L], [px + Math.cos(ang + half) * L, py + Math.sin(ang + half) * L]]
        return jsxs('g', { className: cn('fpv-p-cam', on && 'is-on'), 'data-testid': 'previz-plan-camera', 'data-shot': o.id, 'data-number': o.number, children: [
          jsx('polygon', { className: 'fpv-p-fr', points: pts.map(p => p.join(',')).join(' ') }, 'f'),
          on ? null : jsx('rect', { className: 'fpv-p-body', x: px - 3.5, y: py - 3.5, width: 7, height: 7 }, 'b'), // pv3d.js: every camera has its body
          jsx('text', { className: 'fpv-p-num', x: px - Math.cos(ang) * 13, y: py - Math.sin(ang) * 13, children: o.number }, 'n')
        ] }, 'c' + o.id)
      }),
      ...frame.figures.map((f, fi) => { const [x, z] = live('figure', f.id, f.pos[0], f.pos[1]); const [px, py] = map.current.toPx(x, z), a = (f.yaw || 0) * Math.PI / 180
        // w23-pvlook2 item 4: the figure's tone (its band in the picture) rings the Plan mark
        const tone = '#' + figureTones(frame.figures)[fi].toString(16).padStart(6, '0') // w39-p2-previz: the figure's own tone in every scene
        return jsxs('g', { className: 'fpv-p-fig', 'data-testid': 'previz-plan-figure', 'data-id': f.id, 'data-tone': tone, children: [
          jsx('line', { className: 'fpv-p-face', x1: px + Math.sin(a) * 7, y1: py + Math.cos(a) * 7, x2: px + Math.sin(a) * 17, y2: py + Math.cos(a) * 17 }, 'l'),
          jsx('circle', { className: 'fpv-p-dot', cx: px, cy: py, r: 7, style: { stroke: tone, strokeWidth: 2 } }, 'c'),
          jsx('text', { className: 'fpv-p-ini', x: px, y: py, children: String(f.name || 'F').trim().charAt(0).toUpperCase() }, 't')
        ] }, 'f' + f.id) }),
      cam && cam.end ? jsx('line', { x1: map.current.toPx(cam.start.pos[0], cam.start.pos[2])[0], y1: map.current.toPx(cam.start.pos[0], cam.start.pos[2])[1], x2: map.current.toPx(cam.end.pos[0], cam.end.pos[2])[0], y2: map.current.toPx(cam.end.pos[0], cam.end.pos[2])[1], className: 'fpv-path' }, 'p') : null
    ] }, 's') : null,
    ...frame.figures.map(f => { const [x, z] = live('figure', f.id, f.pos[0], f.pos[1]); return mk('figure', f.id, x, z, `${f.name || 'Figure'} · drag to place`) }),
    ...frame.boxes.filter(b => !/wall/i.test(b.name)).map(b => { const [x, z] = live('box', b.id, b.pos[0], b.pos[2]); return mk('box', b.id, x, z, `${b.name} · drag to move`) }),
    k ? (() => { // the handle at the frustum tip (34 plan px from the camera along the aim), or where it is dragged
      if (drag && drag.kind === 'target' && drag.x !== undefined) return mk('target', 'cam', drag.x, drag.z, 'Camera aim · drag to turn')
      const sc = map.current ? map.current.scale : 1, l = Math.hypot(k.at[0] - cx, k.at[2] - cz) || 1
      // w22-pv item 4: at the frustum tip, short of every figure mark (dot 7 + handle 6 + 3 plan px of air), never on one
      const clear = L => frame.figures.every(f => Math.hypot(cx + ((k.at[0] - cx) / l) * L - f.pos[0], cz + ((k.at[2] - cz) / l) * L - f.pos[1]) * sc >= 16)
      let L = Math.min(34 / sc, l * 0.55)
      while (L > 12 / sc && !clear(L)) L -= 1 / sc
      return mk('target', 'cam', cx + ((k.at[0] - cx) / l) * L, cz + ((k.at[2] - cz) / l) * L, 'Camera aim · drag to turn')
    })() : null,
    k ? mk('camera', 'cam', cx, cz, `Camera ${keyName === 'end' ? 'End' : 'Start'} · drag`) : null
  ] })
}

function PrevizInspector({ data, plan, scene, pv, shot: shotId, ownerScope, keyName, setKeyName, playT, setPlayT, onPlanWrite, onBlockout = null }) {
  const set = sceneSet(pv, data, scene)
  const cams = (pv.doc && pv.doc.cameras) || {}
  const shots = sceneShots(data, plan, scene, cams, set)
  const shot = shots.find(s => s.id === shotId) || shots[0] || null
  const [fold, setFold] = useState({})
  const open = id => fold[id] === undefined || !fold[id]
  const toggle = id => () => setFold(f => ({ ...f, [id]: open(id) }))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [menu, setMenu] = useState(false)
  useEffect(() => { if (!menu) return undefined; const off = e => { if (e.key === 'Escape') setMenu(false) }; window.addEventListener('keydown', off); return () => window.removeEventListener('keydown', off) }, [menu])
  useEffect(() => setNote(''), [shotId])
  if (!set || !shot) return jsx('div', { className: 'fpv-ins', 'data-testid': 'previz-inspector' })
  const cam = shot.camera || { ...DEFAULT_CAMERA, lens_mm: shot.rec.details.lens || DEFAULT_CAMERA.lens_mm }
  const moving = MOVING.has(shot.rec.details.move)
  const key = keyName === 'end' && moving ? 'end' : 'start'
  const k = key === 'end' ? (cam.end || cam.start) : cam.start
  // w22-pv SCR-080 (review codex3 F3): the camera carries the shot plan revision it was read at; a refusal (someone
  // changed the camera meanwhile) is shown, the page re-reads, nothing is overwritten.
  const writeCam = async next => {
    const out = await pv.call('camera', { shot: shot.id, camera: next, expected_revision: Math.max((pv.doc && pv.doc.shot_plan_revision) || 0, (plan && plan.revision) || 0) }) // the newest shot plan the page read (previz read or the plan store)
    if (out && out.ok === false) { setNote(out.message || 'Not saved'); if (out.reason_code === 'previz_conflict') void pv.read() }
    return out
  }
  // w22-pv SCR-083 (review codex3 F6): an existing figure is changed for the shot on view (its override), the scene
  // keeps its figure; a new figure is added to the scene.
  const writeFig = async figure => { const out = await pv.call('figure', { scene, shot: shot.id, figure }); if (out && out.ok === false) setNote(out.message || 'Not saved'); return out }
  const setKey = patch => { const nk = { pos: patch.pos || k.pos, at: patch.at || k.at }; return writeCam({ ...strip(cam), [key]: nk, ...(key === 'start' && moving && !cam.end ? { end: { pos: nk.pos.slice(), at: nk.at.slice() } } : {}) }) }
  const strip = c => { const { height_m: _h, ...rest } = c; return rest }
  const figs = set.figures || []
  const over = (set.overrides && set.overrides[shot.id]) || {}
  const sig = frameSignature(set, { id: shot.id, camera: shot.camera })
  const kept = set.kept && set.kept[shot.id]
  const fresh = Boolean(kept && kept.sig === sig)
  const keep = async () => {
    setBusy(true)
    try { const out = await keepFrame({ set, shot, ownerScope, plan, pv, onPlanWrite }); setNote(out.ok ? '' : out.message || 'Not kept') } finally { setBusy(false) }
  }
  // VID-214: Use as blockout (the same handler as Hermes' script_previz_blockout); its refusal is said under the footer.
  const blockout = async () => {
    setBusy(true)
    try { const out = await onBlockout(shot.id); setNote(out && out.ok ? '' : (out && out.message) || 'Not sent to Video') } finally { setBusy(false) }
  }
  const play = () => {
    if (playing) return
    setPlaying(true)
    const t0 = performance.now(), ms = Math.max(0.5, shot.dur) * 1000
    const step = now => { const t = Math.min(1, (now - t0) / ms); setPlayT(t); if (t < 1) requestAnimationFrame(step); else setPlaying(false) }
    requestAnimationFrame(step)
  }
  return jsxs('div', { className: 'fpv-ins', 'data-testid': 'previz-inspector', 'data-shot': shot.id, children: [
    jsx(FwSection, { id: 'pv-top', icon: 'grid', title: 'Plan', open: open('top'), onToggle: toggle('top'), testid: 'previz-sec-top', children: jsx(TopView, { set, shot, shots, keyName: key,
      onCamera: (what, [x, z]) => void setKey(what === 'camera' ? { pos: [x, k.pos[1], z] } : { at: [x, k.at[1], z] }),
      onFigure: (id, [x, z]) => void writeFig({ id, pos: [x, z] }),
      onBox: (id, [x, z]) => void pv.writeSet(s => (s ? { boxes: s.boxes.map(b => (b.id === id ? { ...b, pos: [x, b.pos[1], z] } : b)) } : null)) }) }, 'top'),
    jsx(FwSection, { id: 'pv-cam', icon: 'video', title: 'Camera', open: open('cam'), onToggle: toggle('cam'), testid: 'previz-sec-camera', children: jsxs('div', { className: 'fpl-rows', children: [
      moving ? jsxs('div', { className: 'fw-prow', 'data-testid': 'previz-row-key', children: [jsx('span', { className: 'fw-lbl', children: 'Key' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsxs('div', { className: 'fw-seg', role: 'group', 'aria-label': 'Key', 'data-testid': 'previz-key', children: ['start', 'end'].map(id => jsx('button', { type: 'button', className: 'fw-b', 'aria-pressed': key === id, 'data-key': id, onClick: () => { setKeyName(id); setPlayT(id === 'end' ? 1 : 0) }, children: id === 'end' ? 'End' : 'Start' }, id)) }) }, 'c')] }, 'key') : null,
      jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Lens' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsxs('select', { className: 'fw-select', 'aria-label': 'Lens', 'data-testid': 'previz-lens', value: LENSES.includes(cam.lens_mm) ? String(cam.lens_mm) : 'x', onChange: e => void (shot.stored ? writeCam({ ...strip(cam), lens_mm: Number(e.target.value) }) : onPlanWrite([{ shot: shot.id, details: { lens: Number(e.target.value) } }])), children: [
        ...LENSES.map(mm => jsx('option', { value: String(mm), children: `${mm} mm` }, mm)), LENSES.includes(cam.lens_mm) ? null : jsx('option', { value: 'x', children: `${cam.lens_mm} mm` }, 'x')] }) }, 'c')] }, 'lens'),
      jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Height' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsx(FwNumber, { label: 'Camera height in metres', testid: 'previz-height', value: r3(k.pos[1]), min: 0, max: 50, step: 0.05, prefix: 'm', className: 'fpv-unit-after', /* w21-pv bench: a unit inside the text ('2.5 m') parsed as NaN; w23-pvlook (f): the unit shows after the value ('1.57 m', FrameForge data boards), CSS order */ format: v => `${Number(v.toFixed(2))}`, onCommit: v => void setKey({ pos: [k.pos[0], v, k.pos[2]] }) }) }, 'c')] }, 'h'),
      // w21-pv item 4 (board 6a): Angle and Size are the shot record's; a change frames the shot again by its size.
      ...[['angle', 'Angle'], ['size', 'Size']].map(([field, label]) => jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsx('div', { className: 'fw-pctl', children: jsxs('select', { className: 'fw-select', 'aria-label': label, 'data-testid': `previz-${field}`, value: shot.rec.details[field] || (field === 'angle' ? 'eye' : ''),
        title: `${label} · frames the shot again`, onChange: e => void onPlanWrite([{ shot: shot.id, details: { [field]: e.target.value || null }, camera: null }]), children: [
          field === 'size' && !shot.rec.details.size ? jsx('option', { value: '', children: '—' }, '-') : null,
          ...SHOT_VOCAB[field].filter(([c]) => field !== 'size' || c !== 'INSERT').map(([c, w]) => jsx('option', { value: c, children: field === 'size' ? c : w }, c))] }) }, 'c')] }, field)),
      moving ? jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Move' }, 'l'), jsxs('div', { className: 'fw-pctl fpv-play', children: [
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': 'previz-play', 'aria-label': 'Play the move', title: `Play Start → End (${durText(shot.dur)})`, disabled: playing, onClick: play, children: jsx(FwIcon, { name: 'play' }) }, 'p'),
        jsx('span', { className: 'fpv-t', 'data-testid': 'previz-time', children: `${(playT * shot.dur).toFixed(1)} / ${durText(shot.dur)}` }, 't')] }, 'c')] }, 'mv') : null
    ] }) }, 'cam'),
    jsx(FwSection, { id: 'pv-figs', icon: 'users', title: 'Figures', open: open('figs'), onToggle: toggle('figs'), testid: 'previz-sec-figures', value: figs.length ? String(figs.length) : 'none', children: jsxs('div', { className: 'fpv-figs', children: [
      ...figs.map(f => { const o = over[f.id] || {}; const yaw = o.yaw !== undefined ? o.yaw : f.yaw; return jsxs('div', { className: 'fpv-fig', 'data-testid': 'previz-figure', 'data-id': f.id, children: [
        jsx('span', { className: 'fpl-el-n fpv-fig-n', 'data-user-text': '1', title: f.name || 'Figure', children: f.name || 'Figure' }, 'n'), // w22-pv item 6: one line, ellipsis + tooltip
        jsx(FwNumber, { label: `${f.name || 'Figure'} turn in degrees`, testid: 'previz-figure-yaw', value: Math.round(yaw), min: -180, max: 180, step: 15, format: v => `${v}°`, onCommit: v => void writeFig({ id: f.id, yaw: v }) }, 'y'),
        jsxs('select', { className: 'fw-select', 'aria-label': `${f.name} pose`, 'data-testid': 'previz-figure-pose', value: o.pose || f.pose, onChange: e => void writeFig({ id: f.id, pose: e.target.value }), children: [jsx('option', { value: 'stand', children: 'Stand' }, 's'), jsx('option', { value: 'sit', children: 'Sit' }, 't'), jsx('option', { value: 'walk', children: 'Walk' }, 'w')] }, 'p')
      ] }, f.id) }),
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fpv-add', 'data-testid': 'previz-add-figure', title: 'New figure', onClick: () => void pv.call('figure', { scene, figure: { name: `FIGURE ${figs.length + 1}`, pos: [0, 0], yaw: 0, pose: 'stand' } }), children: '+ Figure' }, 'a')
    ] }) }, 'figs'),
    jsx(FwSection, { id: 'pv-set', icon: 'layers', title: 'Set', open: open('set'), onToggle: toggle('set'), testid: 'previz-sec-set', value: `${(set.boxes || []).length} ${(set.boxes || []).length === 1 ? 'box' : 'boxes'}`, children: jsxs('div', { className: 'fpv-figs', children: [
      // w23-pvlook (a)(b): the set's Light (Auto = the heading's INT/EXT and time; FrameForge sun / Cine Tracer time of
      // day) and Matte (the passepartout's opacity; Blender's slider): the artist's settings, Hermes sets the same fields.
      jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Light' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsxs('select', { className: 'fw-select', 'aria-label': 'Light', 'data-testid': 'previz-light', value: set.light || 'auto', title: 'Light · the time of day of the set', onChange: e => void pv.writeSet({ light: e.target.value }), children: [
        jsx('option', { value: 'auto', children: `Auto · ${autoLight(set.heading)}` }, 'a'), ...['day', 'dawn', 'dusk', 'night'].map(t => jsx('option', { value: t, children: t[0].toUpperCase() + t.slice(1) }, t))] }) }, 'c')] }, 'light'),
      jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Matte' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsx(FwNumber, { label: 'Matte opacity outside the frame in percent', testid: 'previz-matte', value: Math.round(matteOf(set) * 100), min: 0, max: 100, step: 5, integer: true, prefix: '%', className: 'fpv-unit-after', /* bench: '92 %' as text parsed invalid (red) */ onCommit: v => void pv.writeSet({ matte: Math.round(v) / 100 }) }) }, 'c')] }, 'matte'),
      ...(set.boxes || []).map(b => jsxs('div', { className: 'fpv-fig', 'data-testid': 'previz-box', 'data-id': b.id, children: [jsx('span', { className: 'fpl-el-n', 'data-user-text': '1', children: b.name }, 'n'), jsx('span', { className: 'fpl-el-k', children: `${b.size.map(v => Number(v.toFixed(2))).join(' × ')} m` }, 's')] }, b.id)),
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fpv-add', 'data-testid': 'previz-add-box', title: 'New box', onClick: () => void pv.writeSet(s => ({ boxes: [...((s && s.boxes) || []), { name: `Box ${((s && s.boxes) || []).length + 1}`, pos: [0, 0.5, -1], size: [1, 1, 1], yaw: 0 }] })), children: '+ Box' }, 'a')
    ] }) }, 'set'),
    jsxs('div', { className: 'fpv-foot', children: [
      // w21-pv item 6: the footer exactly as board 6a: Keep frame (primary) | ✓ Frame kept (secondary, aria-disabled) |
      // Update frame (primary), More (Keep frame K; Use as blockout; Keep depth / Keep pose disabled: No control model),
      // the result line.
      jsxs('div', { className: 'fpv-foot-row', children: [
        jsxs('button', { type: 'button', className: cn('fw-btn', fresh ? 'fw-btn-secondary' : 'fw-btn-primary', 'fpv-keep'), 'data-testid': 'previz-keep', 'data-state': fresh ? 'kept' : kept ? 'stale' : 'none', 'aria-disabled': fresh || busy ? 'true' : undefined,
          title: fresh ? 'Keep frame (K) · Unchanged' : `${kept ? 'Update the previz frame' : 'Keep the previz frame'} of ${shot.number} (K)`, onClick: () => { if (!fresh && !busy) void keep() }, children: [fresh ? jsx(FwIcon, { name: 'check' }, 'i') : null, fresh ? 'Frame kept' : kept ? 'Update frame' : 'Keep frame'] }, 'k'),
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': 'previz-more', 'aria-label': 'More', 'aria-haspopup': 'menu', 'aria-expanded': menu, title: 'More', onClick: () => setMenu(m => !m), children: jsx(FwIcon, { name: 'more' }) }, 'm'),
        menu ? jsxs('div', { className: 'fw-menu fpv-menu', role: 'menu', 'data-testid': 'previz-more-menu', onKeyDown: e => { if (e.key === 'Escape') setMenu(false) }, children: [
          jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', autoFocus: true, onClick: () => { setMenu(false); if (!fresh) void keep() }, children: ['Keep frame', jsx('span', { className: 'fw-menu-k', children: 'K' }, 'k')] }, 'f'),
          onBlockout ? jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'data-testid': 'previz-blockout', 'aria-disabled': busy ? 'true' : undefined, title: `Send the camera move of ${shot.number} to Video as Reference clip 1, its kept frame as keyframe 1`, onClick: () => { setMenu(false); if (!busy) void blockout() }, children: ['Use as blockout', jsx('span', { className: 'fw-menu-k', children: 'Video' }, 'k')] }, 'b') : null,
          ...['Keep depth', 'Keep pose'].map(t => jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'aria-disabled': 'true', title: `${t} · No control model`, children: [t, jsx('span', { className: 'fw-menu-k', children: 'No control model' }, 'k')] }, t))
        ] }, 'menu') : null
      ] }, 'row'),
      kept ? jsx('p', { className: 'fpv-result', 'data-testid': 'previz-keep-result', children: `Previz frame of ${shot.number}${kept.at ? ' · ' + hhmm(kept.at) : ''}${fresh ? '' : ' · camera changed'}` }, 'r') : null,
      note ? jsx('span', { className: 'fss2-hd-err', 'data-testid': 'previz-keep-error', children: note }, 'n') : null
    ] }, 'foot')
  ] })
}

/** Keep frame: the shot at 1280 x (aspect) as a PNG -> an owned picture (the import route) -> the shot's picture with
 *  role Previz (replacing its previous previz frame) -> kept {item, sig} on the set. */
const hhmm = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
/** K keeps the frame of the active shot (the view or the strip has focus; never in a text field). */
const keepKey = (e, run) => { if ((e.key === 'k' || e.key === 'K') && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); run() } }

async function keepFrame({ set, shot, ownerScope, plan, pv, onPlanWrite }) {
  const R = await loadRender()
  const frame = evaluate(set, { id: shot.id, camera: shot.camera }, 0)
  const w = 1280, h = Math.round(w / frame.camera.aspect / 2) * 2
  const png = R.shotPng(set, { id: shot.id, camera: shot.camera }, w, h, 0, false)
  const op = 'imgop_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  const out = await rest('/projects/image-producer/import', { method: 'POST', timeoutMs: 120_000, body: { schema: 'studio.image-import-request/1', owner_scope: ownerScope, operation_id: op, data_b64: png, file_name: `Previz ${shot.number}.png` } }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
  if (!out || out.error || !out.image_producer_job_id) return { ok: false, reason_code: 'previz_keep_failed', message: (out && out.error && out.error.message) || 'The frame was not kept.' }
  const item = out.image_producer_job_id
  const old = set.kept && set.kept[shot.id] ? set.kept[shot.id].item : null
  // w20-plan2 (review finding 3): the frame joins the shot's pictures as ops (the previous kept frame leaves), so a
  // picture another writer added meanwhile stays.
  const ops = [...(old && old !== item ? [{ op: 'remove', item: old }] : []), { op: 'add', item, role: 'previz' }, { op: 'role', item, role: 'previz' }]
  const saved = await onPlanWrite([{ shot: shot.id, pictures_ops: ops }])
  if (saved && saved.ok === false) return { ok: false, reason_code: saved.reason_code || 'previz_keep_failed', message: saved.message || 'The frame was not kept.' }
  const sig = frameSignature(set, { id: shot.id, camera: shot.camera })
  const kept = await pv.writeSet({ kept: { [shot.id]: { item, sig, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') } } })
  return kept && kept.ok ? { ok: true, reason_code: null, message: null, applied: { shot: shot.id, item, role: 'previz', width: w, height: h } } : { ok: false, reason_code: (kept && kept.reason_code) || 'previz_keep_failed', message: (kept && kept.message) || 'The frame was not kept.' }
}

/** The normal pass of a shot at an explicit request -> /projects/previz/clip (an mp4 in media/; Use as blockout). */
async function renderNormalClip({ projectRef, set, shot, width, height, fps_num, fps_den, frames }) {
  const R = await loadRender()
  const list = sampleTimes(frames).map(t => R.shotPng(set, shot, width, height, t, true))
  const ids = (set.figures || []).map(f => ({ id: f.id, element: f.element || null, version: f.version || null }))
  return rest('/projects/previz/clip', { method: 'POST', timeoutMs: 600_000, body: { project_ref: projectRef, shot: shot.id, width, height, fps_num, fps_den, frames: list, sidecar: { instances: ids, camera: shot.camera } } })
}

/** A figure whose head centre is behind a nearer figure's body (bench: a CU showed the tag of the figure it hides). */
const hidden = (f, figs) => { const cx = (f.head.x0 + f.head.x1) / 2, cy = (f.head.y0 + f.head.y1) / 2
  return figs.some(o => o !== f && o.front && o.depth < f.depth && o.body && cx >= o.body.x0 && cx <= o.body.x1 && cy >= o.body.y0 && cy <= o.body.y1) }
/** Where a figure's name tag goes (w23-pvlook (e)): above the head inside the frame (8 px clear of the edge), else to the
 *  right or left of the head inside, else in the matte above the frame. Approximate tag box: 12 px text + padding. */
function tagAt(f, rect, name) {
  const w = String(name || '').length * 7.6 + 14, h = 20, m = 8, hy = (f.head.y0 + f.head.y1) / 2, cx = (f.head.x0 + f.head.x1) / 2
  const inside = (x, y) => x >= rect.x + m && x + w <= rect.x + rect.w - m && y >= rect.y + m && y + h <= rect.y + rect.h - m
  // w23-pvlook2 item 7: the head box's top is the skull's nominal top; the drawn skull rises a little above it, so a tag above
  // keeps 6 px plus 6 % of the head's height (bench 1.3: the tag sat 2 px over the skull)
  const above = { x: cx - w / 2, y: f.head.y0 - 6 - (f.head.y1 - f.head.y0) * 0.06 - h, place: 'above' }
  const clampX = x => Math.max(rect.x + m, Math.min(rect.x + rect.w - m - w, x))
  const right = { x: f.head.x1 + 12, y: hy - h / 2, place: 'beside' }, left = { x: f.head.x0 - 12 - w, y: hy - h / 2, place: 'beside' }
  // a close size (the head over a quarter of the frame): beside the head, so the tag never eats the headroom
  const close = (f.head.y1 - f.head.y0) > rect.h * 0.25
  const order = close ? [right, left, { ...above, x: clampX(above.x) }] : [{ ...above, x: clampX(above.x) }, right, left]
  for (const c of order) if (inside(c.x, c.y)) return c
  return { x: clampX(above.x), y: rect.y - 6 - h, place: 'off' }
}
/** w35-ui item 11 (critic run 2 #3, FERRYMAN / FIGURE 3 merged into one bar): every tag of the frame placed together,
 *  nearest figure first. A tag keeps its tagAt place when it is 4 px clear of the tags already placed and of every
 *  other head; otherwise the next free of: one or two rows higher, beside the head, rows in the matte above the frame. */
function placeTags(list, rect) {
  const h = 16, gap = 4, m = 8, done = [], out = new Map() // (w39-p2-previz2: an 11 px tag is 15 px high, 16 with air) gap 4: the width is estimated (7.6 px a letter), a real tag runs ~1 px wider
  const W = name => String(name || '').length * 7 + 10
  const box = (c, w) => ({ x0: c.x, x1: c.x + w, y0: c.y, y1: c.y + h })
  const hit = (a, b) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap
  const inside = b => b.x0 >= rect.x + m && b.x1 <= rect.x + rect.w - m && b.y0 >= rect.y + m && b.y1 <= rect.y + rect.h - m
  const outside = b => b.y1 <= rect.y - 1
  for (const f of [...list].sort((a, b) => a.depth - b.depth)) {
    const w = W(f.name), base = tagAt(f, rect, f.name)
    const heads = list.filter(o => o !== f).map(o => ({ x0: o.head.x0, x1: o.head.x1, y0: o.head.y0 - (o.head.y1 - o.head.y0) * 0.06, y1: o.head.y1 }))
    const clampX = x => Math.max(rect.x + m, Math.min(rect.x + rect.w - m - w, x))
    const hy = (f.head.y0 + f.head.y1) / 2
    // w39-p2-previz2 (bench 1.1: tags floated far above tiny figures and dominated the wide shot): a small figure (head
    // under 4 % of the frame) keeps its tag at its side, at head height, before any higher row: the tag stays anchored
    const small = (f.head.y1 - f.head.y0) < rect.h * 0.04
    const sides = [{ x: f.head.x1 + 6, y: hy - h / 2, place: 'beside' }, { x: f.head.x0 - 6 - w, y: hy - h / 2, place: 'beside' }]
    const cands = small ? [base, ...sides, ...[1].map(k => ({ ...base, y: base.y - k * (h + gap) })),
      ...[0, 1, 2, 3].map(k => ({ x: clampX(base.x), y: rect.y - 6 - h - k * (h + gap), place: 'off' }))] : [base, ...[1, 2].map(k => ({ ...base, y: base.y - k * (h + gap) })),
      { x: f.head.x1 + 12, y: hy - h / 2, place: 'beside' }, { x: f.head.x0 - 12 - w, y: hy - h / 2, place: 'beside' },
      ...[0, 1, 2, 3].map(k => ({ x: clampX(base.x), y: rect.y - 6 - h - k * (h + gap), place: 'off' }))]
    const ok = c => { const b = box(c, w); return (c.place === 'off' ? outside(b) : inside(b)) && !done.some(d => hit(b, d)) && !heads.some(d => hit(b, d)) }
    const pick = cands.find(ok) || cands.find(c => !done.some(d => hit(box(c, w), d))) || base
    done.push(box(pick, w)); out.set(f.id, pick)
  }
  return out
}
const autoLight = heading => { const h = String(heading || '').toUpperCase(), ext = /^\s*(EXT|E\/I)\b/.test(h) && !/INT\.?\s*\/\s*EXT/.test(h), t = /(DAWN|SUNRISE)/.test(h) ? 'Dawn' : /(DUSK|SUNSET|EVENING|MAGIC)/.test(h) ? 'Dusk' : /NIGHT/.test(h) ? 'Night' : /(DAY|NOON|MORNING|AFTERNOON)/.test(h) ? 'Day' : (ext ? 'Day' : 'Night'); return `${ext ? 'Ext' : 'Int'} ${t}` }

const PREVIZ_CSS = `
.fpv{grid-column:2;grid-row:2;min-width:0;min-height:0;display:grid;grid-template-rows:minmax(0,1fr) auto;background:var(--ui-bg-chrome)}
.fpv.has-line{padding-top:var(--fw-bar-h)}
.fpv-stage{position:relative;min-height:0;overflow:hidden}
.fpv-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.fpv-frame{position:absolute;outline:1px solid color-mix(in srgb,var(--fw-pic-hi) 45%,transparent);box-shadow:0 0 0 200vmax color-mix(in srgb,var(--fw-pic-lo) var(--fpv-matte,92%),transparent);pointer-events:none} /* w21-pv item 3: the matte outside the project frame (board 6b); w23-pvlook (b): the set's Matte (default 92 %: Blender passepartout, Unreal black bars; 72 % let the set read past the frame line) */
.fpv-third{position:absolute}
.fpv-v1,.fpv-v2{top:0;bottom:0;width:0;border-left:1px solid color-mix(in srgb,var(--fw-pic-hi) 14%,transparent)}.fpv-v1{left:calc(100% / 3)}.fpv-v2{left:calc(200% / 3)}
.fpv-h1,.fpv-h2{left:0;right:0;height:0;border-top:1px solid color-mix(in srgb,var(--fw-pic-hi) 14%,transparent)}.fpv-h1{top:calc(100% / 3)}.fpv-h2{top:calc(200% / 3)}
.fpv-tag{position:absolute;padding:0 4px;border-radius:var(--fw-r1);background:var(--fw-scrim);color:var(--fw-on-scrim);font-size:.6875rem;line-height:.9375rem;font-weight:500;letter-spacing:.02em;white-space:nowrap;pointer-events:none;opacity:.7} /* w39-p2-previz2: 11 px, a quieter scrim; was 12 px */ /* w23-pvlook (e): 12 px, placed by tagAt (never on the frame line) */
.fw-prow .fw-pctl > .fw-num.fpv-unit-after{width:112px}.fpv-unit-after .fw-num-pre{position:static;order:2;padding:0 4px 0 2px;display:flex;align-items:center}.fpv-unit-after input{order:1}.fpv-unit-after.has-pre input{padding-left:6px;padding-right:0}.fpv-unit-after button{order:3}
.fpv-empty{position:absolute;inset:0;display:grid;place-items:center;color:var(--ui-text-secondary)}
.fpv-strip{display:flex;gap:8px;padding:8px 12px 12px;overflow-x:auto;border-top:1px solid var(--fw-line);min-width:0}
.fpv-cell{flex:0 0 auto;width:min(12.5rem,calc((100% - 24px) / 3));min-width:6.5rem;display:flex;flex-direction:column;gap:4px;padding:0;border:0;background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fpv-cell-pics{position:relative;display:flex;min-width:0;outline:1px solid var(--fw-line);outline-offset:-1px}
.fpv-cell-c{flex:1 1 0;min-width:0;width:100%;aspect-ratio:16/9;display:block;background:var(--fw-track);border-radius:0}
.fpv-cell.is-on .fpv-cell-pics{box-shadow:0 0 0 2px var(--ui-text-primary)}
.fpv-cell-key{position:absolute;left:4px;bottom:4px;padding:0 4px;border-radius:var(--fw-r1);background:var(--fw-scrim);color:var(--fw-on-scrim);font-size:.6875rem;pointer-events:none}
.fpv-cell:not(.is-on):hover .fpv-cell-pics{box-shadow:0 0 0 1px var(--fw-line-2)}
.fpv-cell.is-hermes .fpv-cell-pics{box-shadow:0 0 0 1px var(--fw-line-2)}
.fpv-cell.is-on.is-hermes .fpv-cell-pics{box-shadow:0 0 0 2px var(--ui-text-primary)}
.fpv-cell-l{display:flex;gap:6px;align-items:center;min-width:0;white-space:nowrap}
.fpv-hmark{width:.875rem;height:.875rem;flex:none}
.fpv-ins{display:flex;flex-direction:column;min-width:0}
.fpv-top{position:relative;width:100%;touch-action:none}
.fpv-top-c{display:block;width:100%;aspect-ratio:256/176;border-radius:0}
.fpv-top-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.fpv-p-box{fill:color-mix(in srgb,var(--fw-pic-hi) 8%,transparent);stroke:color-mix(in srgb,var(--fw-pic-hi) 45%,transparent);stroke-width:1}.fpv-p-box.is-wall{fill:color-mix(in srgb,var(--fw-pic-hi) 55%,transparent);stroke:none}
.fpv-p-cam .fpv-p-fr{fill:color-mix(in srgb,var(--fw-pic-hi) 6%,transparent);stroke:color-mix(in srgb,var(--fw-pic-hi) 60%,transparent);stroke-width:1}.fpv-p-cam.is-on .fpv-p-fr{fill:color-mix(in srgb,var(--fw-pic-hi) 12%,transparent);stroke:var(--fw-pic-hi);stroke-width:1.5}
.fpv-p-body{fill:color-mix(in srgb,var(--fw-pic-hi) 60%,transparent)}
.fpv-p-num{fill:color-mix(in srgb,var(--fw-pic-hi) 85%,transparent);paint-order:stroke;stroke:var(--fw-pic-lo);stroke-width:3px;font-size:var(--fpv-plan-fs,.625rem);font-weight:600;text-anchor:middle;dominant-baseline:central}.fpv-p-cam.is-on .fpv-p-num{fill:var(--fw-pic-hi)}
.fpv-p-dot{fill:color-mix(in srgb,var(--fw-pic-hi) 86%,transparent);stroke:var(--fw-pic-lo);stroke-width:1}.fpv-p-ini{fill:var(--fw-pic-lo);font-size:var(--fpv-plan-fs,.5625rem);font-weight:700;text-anchor:middle;dominant-baseline:central}.fpv-p-face{stroke:var(--fw-pic-hi);stroke-width:2.5;stroke-linecap:round}
.fpv-ray{stroke:var(--ui-text-primary);stroke-width:1}
.fpv-path{stroke:var(--ui-text-primary);stroke-width:1;stroke-dasharray:3 3}
.fpv-mk{position:absolute;width:.75rem;height:.75rem;margin:-.375rem 0 0 -.375rem;border-radius:var(--fw-r2);background:var(--ui-text-secondary);box-shadow:0 0 0 1px var(--ui-bg-chrome);cursor:grab}
.fpv-mk.is-camera{background:var(--ui-text-primary);border-radius:var(--fw-r0)}
.fpv-mk.is-target{background:transparent;border-radius:var(--fw-r2);box-shadow:inset 0 0 0 2px var(--ui-text-primary);z-index:3;cursor:alias}
.fpv-mk.is-figure{z-index:2;width:1.125rem;height:1.125rem;margin:-.5625rem 0 0 -.5625rem;border-radius:var(--fw-r2);background:transparent;box-shadow:none} /* the SVG draws the figure; this is its drag handle */ /* a figure the camera aims at stays draggable (the aim sits on it) */
.fpv-mk.is-camera{z-index:4}
.fpv-mk.is-box{border-radius:var(--fw-r0);background:var(--fw-t3,var(--ui-text-secondary))}
.fpv-figs{display:flex;flex-direction:column;gap:6px}
.fpv-fig{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;min-height:var(--fw-ctl-h)}
.fpv-fig .fpv-fig-n{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;overflow-wrap:normal} /* w22-pv item 6 (DESIGN.md: a cut label ends in an ellipsis with its tooltip, never a mid-word break) */
.fpv-add{align-self:start}
.fpv-play{display:flex;align-items:center;gap:6px}
.fpv-t{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fpv-foot{position:relative;display:flex;flex-direction:column;gap:4px;padding:12px}
.fpv-foot-row{display:flex;gap:4px;align-items:center}.fpv-keep{flex:1 1 auto;gap:6px}.fpv-keep[aria-disabled=true]{cursor:default}
.fpv-menu{position:absolute;right:12px;bottom:calc(100% - 8px);z-index:20;min-width:15rem}
/* the Script page is not under .fw: the menu rows as .fw .fw-menu-i (workstation.js), scoped to this menu */
.fpv-menu .fw-menu-i{display:flex;align-items:center;justify-content:space-between;gap:12px;height:var(--fw-ctl-h);padding:0 10px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:default}
.fpv-menu .fw-menu-i:hover:not([aria-disabled=true]),.fpv-menu .fw-menu-i:focus-visible{background:var(--fw-sel-bg);outline:none}
.fpv-menu .fw-menu-i[aria-disabled=true]{color:var(--fw-t3)}
.fpv-menu .fw-menu-k{color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem)}
.fpv-result{margin:0;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem)}
@container fss2 (max-width: 900px){.fpv{grid-column:1}}
`

export { PREVIZ_CSS, HermesLine, PrevizInspector, PrevizView, keepFrame, renderNormalClip, sceneSet, sceneShots, usePreviz }
