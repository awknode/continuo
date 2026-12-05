// Stage F3a: useImageSelection; preserve call position and hook order.
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { useEffect, useMemo, useRef, useState } from "../../../shared/util/react.js";
import { navView, navZoomAt } from "../../canvas-nav/canvas-nav.js";
import { cropStageView } from "./crop-stage.js";
import { FW_MOD_KEY, FW_QM_KEY, FW_SEL_OPTS_KEY, FW_SEL_TINT_KEY, FW_SM_KEY, fimAutoName } from "../../components/fim-model-header.js";
import { useImageEditsKeep } from "../../selection/sel-history-store.js";
import { selRefine } from "../../selection/sel-agent.js";
import { SEL_OPTS_DEFAULT } from "../../selection/sel-ui.js";
import { SEL_MODE_WORD, SEL_MODIFY, SEL_QM_COLOURS, SEL_QM_DEFAULT, SEL_SAVED_PER_PICTURE, SEL_SM_DEFAULT, SEL_SM_VIEWS, SEL_TINT_A, SEL_XF_ID, selAreaOf, selBBox, selCanvas, selCombine, selCommit, selDocFor, selDownload, selFull, selInvert, selJump, selMaskPng, selPack, selPersist, selRestore, selShift, selUnpack, selXform, usePicSha } from "../../selection/sel-history-max.js";

export function useImageSelection(ctx) {
  const picNatW = Math.max(1, Number((ctx.stagePicture && ctx.stagePicture.width) || (ctx.stageSpec && ctx.stageSpec.width) || 1024))
  const picNatH = Math.max(1, Number((ctx.stagePicture && ctx.stagePicture.height) || (ctx.stageSpec && ctx.stageSpec.height) || 1024))
  // Edit > Crop: the stage lays out the turned (and, outside Crop mode, cropped) picture; the document stays the Original.
  const cropView = cropStageView(ctx, picNatW, picNatH)
  const natW = cropView ? cropView.w : picNatW, natH = cropView ? cropView.h : picNatH
  const inset = ctx.box.w && ctx.box.w < 700 ? 4 : 24
  const fitScale = ctx.box.w > 2 * inset && ctx.box.h > 2 * inset ? Math.max(0.02, Math.min((ctx.box.w - 2 * inset) / natW, (ctx.box.h - 2 * inset) / natH)) : 0.25
  // Fill covers the canvas; Fit and Fill stay computed while the canvas resizes.
  const fillScale = ctx.box.w && ctx.box.h ? Math.max(ctx.box.w / natW, ctx.box.h / natH) : fitScale
  const viewOf = zoom => navView(zoom, fitScale, fillScale)
  const shown = viewOf(ctx.zoom)
  const scale = shown.scale
  const zoomPct = Math.round(scale * 100)
  const zoomText = `${zoomPct}%`
  // Zoom around a canvas point (wheel: the cursor); no point = the view centre.
  const zoomTo = (next, cursor) => ctx.setZoom(current => navZoomAt(viewOf(current), next, cursor, ctx.box, natW, natH))
  const zoomBy = (factor, cursor) => ctx.setZoom(current => { const v = viewOf(current); return navZoomAt(v, v.scale * factor, cursor, ctx.box, natW, natH) })
  const zoomFit = () => ctx.setZoom({ fit: true, fill: false, scale: 1, x: 0, y: 0 })
  const zoomFill = () => ctx.setZoom({ fit: true, fill: true, scale: 1, x: 0, y: 0 })
  const zoomActual = () => ctx.setZoom({ fit: false, fill: false, scale: 1, x: 0, y: 0 })
  const picW = natW * scale, picH = natH * scale
  // Whole px: the picture is placed at these, and every overlay maps clicks through them,
  // so an odd spare height (e.g. a taller Recent row) never shifts a click by half a pixel.
  const picLeft = Math.round((ctx.box.w - picW) / 2 + shown.x)
  const picTop = Math.round((ctx.box.h - picH) / 2 + shown.y)
  const canPan = ((ctx.view === 'result' && !ctx.compare) || ctx.view === 'edit') && Boolean(ctx.stagePicture)

  // ---- R3 Edit: the picture document and its selection ----------------------
  const editOn = ctx.view === 'edit'
  const editPic = editOn && ctx.stagePicture && ctx.stageId ? ctx.stagePicture : null
  const editSha = usePicSha(editPic ? editPic.src : '')
  const [selVer, setSelVer] = useState(0)
  const selDoc = editPic ? selDocFor(ctx.stageId, picNatW, picNatH) : null
  const [selOpts, setSelOptsState] = useState(() => ({ ...SEL_OPTS_DEFAULT, ...(storageGet(FW_SEL_OPTS_KEY, null) || {}) }))
  const setSelOpt = (key, value) => setSelOptsState(current => { const next = { ...current, [key]: value }; storageSet(FW_SEL_OPTS_KEY, next); return next })
  const setSelOptsMany = patch => setSelOptsState(current => { const next = { ...current, ...patch }; storageSet(FW_SEL_OPTS_KEY, next); return next })
  const [selTint, setSelTintState] = useState(() => { const v = storageGet(FW_SEL_TINT_KEY, 'outside'); return ['outside', 'inside', 'off'].includes(v) ? v : 'outside' })
  const setSelTint = v => { setSelTintState(v); storageSet(FW_SEL_TINT_KEY, v) }
  const [quickMask, setQuickMask] = useState(false)
  // Quick Mask Options (Photoshop: double-click the button): what the colour shows, colour, opacity.
  const [qmOpts, setQmOptsState] = useState(() => ({ ...SEL_QM_DEFAULT, ...(storageGet(FW_QM_KEY, null) || {}) }))
  const setQmOpt = (key, value) => setQmOptsState(current => { const next = { ...current, [key]: value }; storageSet(FW_QM_KEY, next); return next })
  const [qmOptsOpen, setQmOptsOpen] = useState(false)
  const [antsHidden, setAntsHidden] = useState(false)
  const [savedName, setSavedName] = useState('')
  const stageApiRef = useRef(null)
  const selBump = () => setSelVer(v => v + 1)
  const selDo = (mask, label, merge) => { if (!selDoc) return; selCommit(selDoc, mask, label, merge); selBump() }
  const selUndo = () => { if (selDoc && selJump(selDoc, selDoc.at - 1)) selBump() }
  const selRedo = () => { if (selDoc && selJump(selDoc, selDoc.at + 1)) selBump() }
  const selAll = () => selDoc && selDo(selFull(selDoc.w * selDoc.h), 'Select all')
  const selNone = () => { if (selDoc && selDoc.mask) selDo(null, 'Deselect') }
  const selInv = () => selDoc && selDo(selDoc.mask ? selInvert(selDoc.mask) : selFull(selDoc.w * selDoc.h), 'Invert')
  const selReselect = () => { if (selDoc && selDoc.lastSel) selDo(selDoc.lastSel, 'Reselect') }
  const selNudge = (dx, dy) => { if (selDoc && selDoc.mask) selDo(selShift(selDoc.mask, selDoc.w, selDoc.h, dx, dy), 'Nudge selection', true) }
  // Picture pixels for the magic wand and edge refinement (read once per picture).
  const pixRef = useRef({ src: '', data: null })
  const [pixTick, setPixTick] = useState(0)
  useEffect(() => {
    if (!editPic || pixRef.current.src === editPic.src) return
    const src = editPic.src, img = new Image()
    img.onload = () => { try { const c = selCanvas(picNatW, picNatH), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, picNatW, picNatH); pixRef.current = { src, data: g.getImageData(0, 0, picNatW, picNatH).data } } catch { pixRef.current = { src, data: null } } setPixTick(t => t + 1) }
    img.src = src
  }, [editPic ? editPic.src : ''])
  const getPixels = () => (editPic && pixRef.current.src === editPic.src ? pixRef.current.data : null)
  // Saved selections persist per picture (sha256 of the Original) in plugin storage.
  useEffect(() => {
    if (!selDoc || !editSha || selDoc.restoredFor === editSha) return
    selDoc.restoredFor = editSha
    void selRestore(editSha, selDoc).then(found => { if (found) selBump() })
  }, [editSha, selDoc ? selDoc.key : ''])
  // The edits (develop values + History) are kept with the project per picture (sel-history-store.js): a restart keeps Undo / Redo.
  useImageEditsKeep(selDoc, editSha, ctx.ownerScope, selBump)
  const persistSaved = () => { if (selDoc && editSha) void selPersist(editSha, selDoc) }
  const selSave = asName => {
    if (!selDoc || !selDoc.mask) return
    const base = (typeof asName === 'string' && asName.trim()) || savedName.trim() || `Selection ${selDoc.saved.length + 1}`
    const name = selDoc.saved.some(item => item.name === base) ? `${base} (${selDoc.saved.length + 1})` : base
    selDoc.saved = [...selDoc.saved, { name, packed: selPack(selDoc.mask), area: selAreaOf(selDoc) }].slice(-SEL_SAVED_PER_PICTURE)
    setSavedName(''); selBump(); persistSaved()
    return name
  }
  const selLoad = (item, mode) => { if (!selDoc) return; const m = mode || selOpts.mode; selDo(selCombine(selDoc.mask, selUnpack(item.packed, selDoc.w * selDoc.h), m), `Load “${item.name}”${SEL_MODE_WORD[m]}`) }
  const selDrop = item => { if (!selDoc) return; selDoc.saved = selDoc.saved.filter(x => x !== item); selBump(); persistSaved() }
  const [maskSaved, setMaskSaved] = useState('')
  const selExportPng = async mask => {
    const m = mask || (selDoc && selDoc.mask)
    if (!selDoc || !m) return
    const bytes = await selMaskPng(m, selDoc.w, selDoc.h)
    const name = `${fimAutoName(ctx.stageTitle || ctx.stagePrompt || 'picture').replace(/[^\w .-]+/g, '').trim().slice(0, 40) || 'picture'} mask ${selDoc.w}x${selDoc.h}.png`
    selDownload(bytes, name)
    setMaskSaved(`${name} · ${(bytes.length / 1024).toFixed(0)} KB · 8-bit grey`)
  }
  const selAreaNow = selDoc ? selAreaOf(selDoc) : 0
  const selBoxNow = selDoc && selDoc.mask ? selBBox(selDoc.mask, selDoc.w, selDoc.h) : null
  const selLine = !selDoc ? 'No picture' : selAreaNow
    ? `${selAreaNow.toLocaleString('en-US')} px · ${Math.round(selAreaNow / (selDoc.w * selDoc.h) * 1000) / 10} % · box ${selBoxNow[2]} × ${selBoxNow[3]} at ${selBoxNow[0]}, ${selBoxNow[1]}`
    : 'No selection'
  // ---- Modify dialogs (Select > Modify): one field in px, live preview on the canvas, OK / Cancel ----
  const [modify, setModify] = useState(null) // { kind, px, preview }
  const modOpen = kind => { if (!selDoc || !selDoc.mask) return; setMenu(null); setModify({ kind, px: storageGet(FW_MOD_KEY, {})[kind] || SEL_MODIFY[kind].px, preview: true }) }
  const modMask = useMemo(() => {
    if (!modify || !selDoc || !selDoc.mask || !(modify.px >= 1)) return null
    return SEL_MODIFY[modify.kind].run(selDoc.mask, selDoc.w, selDoc.h, modify.px)
  }, [modify && modify.kind, modify && modify.px, selDoc ? selDoc.key + ':' + selDoc.ver : ''])
  // The dialog's OK and the agent's set_edit_selection end here: the value is remembered, one History row.
  const modCommit = (kind, px, mask) => {
    storageSet(FW_MOD_KEY, { ...(storageGet(FW_MOD_KEY, {}) || {}), [kind]: px })
    selDo(mask, `${SEL_MODIFY[kind].label} ${px} px`)
  }
  const modOk = () => {
    if (!modify || !modMask) { setModify(null); return }
    modCommit(modify.kind, modify.px, modMask); setModify(null)
  }
  const modDefault = kind => (storageGet(FW_MOD_KEY, {}) || {})[kind] || SEL_MODIFY[kind].px
  const modApply = (kind, px) => { if (selDoc && selDoc.mask) { setModify(null); modCommit(kind, px, SEL_MODIFY[kind].run(selDoc.mask, selDoc.w, selDoc.h, px)) } }
  // ---- Transform Selection: box with 8 handles, rotate outside, Enter / Esc ----
  const [xform, setXform] = useState(null) // { box, t }
  const xfStart = () => {
    if (!selDoc || !selDoc.mask) return
    setMenu(null)
    let x0 = selDoc.w, y0 = selDoc.h, x1 = -1, y1 = -1
    for (let y = 0; y < selDoc.h; y++) { const row = y * selDoc.w; for (let x = 0; x < selDoc.w; x++) if (selDoc.mask[row + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y } }
    if (x1 < 0) return
    setXform({ box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], t: { ...SEL_XF_ID } })
  }
  const xfCommit = () => { if (!xform || !selDoc || !selDoc.mask) { setXform(null); return } const t = xform.t; const same = !t.tx && !t.ty && t.sx === 1 && t.sy === 1 && !t.rot; if (!same) selDo(selXform(selDoc.mask, selDoc.w, selDoc.h, xform.box, t), 'Transform selection'); setXform(null) }
  const xfCancel = () => setXform(null)
  // ---- Select and Mask workspace ----
  const [sm, setSm] = useState(null) // { base, extra, view, opacity: {}, radius, smart, smooth, feather, contrast, shift, showEdge, original, off, out, tool }
  const smFresh = patch => ({ ...SEL_SM_DEFAULT, ...(storageGet(FW_SM_KEY, null) || {}), ...patch, base: selDoc.mask ? selDoc.mask.slice() : new Uint8Array(selDoc.w * selDoc.h), extra: null, rev: 0, showEdge: false, original: false, off: false, tool: 'brush' })
  const smKeep = next => { const { base, extra, rev, showEdge, original, off, tool: smTool, ...keep } = next; void base; void extra; void rev; void showEdge; void original; void off; void smTool; storageSet(FW_SM_KEY, keep) }
  // A click passes its event: only the agent passes field values.
  const smOpen = () => smStart({})
  const smStart = patch => {
    if (!selDoc || !editPic) return
    setMenu(null); setModify(null); setXform(null); setQuickMask(false)
    const next = smFresh(patch)
    if (Object.keys(patch).length) smKeep(next)
    setSm(next)
  }
  const smSet = patch => setSm(current => { if (!current) return current; const next = { ...current, ...patch }; smKeep(next); return next })
  const smResult = useMemo(() => {
    if (!sm || !selDoc) return null
    return selRefine(sm.base, selDoc.w, selDoc.h, getPixels(), sm, sm.extra)
  }, [sm && sm.rev, sm && sm.radius, sm && sm.smart, sm && sm.smooth, sm && sm.shift, sm && sm.feather, sm && sm.contrast, Boolean(sm), pixTick])
  const smRef = useRef(null)
  smRef.current = sm
  const smCancel = () => { smRef.current = null; setSm(null) }
  // OK (button, Enter) and the agent's refine_edit_selection end here: one History row, the PNG if chosen.
  const smCommit = (mask, out) => {
    selDo(mask, 'Select and Mask')
    if (out === 'png') void selExportPng(mask)
    smRef.current = null; setSm(null)
  }
  const smOk = () => {
    if (!sm || !smResult) { setSm(null); return }
    smCommit(smResult.mask, sm.out)
  }
  // The agent: open Select and Mask (or change the open one) with `patch`; `apply` = OK.
  const smRun = (patch, apply) => {
    if (!selDoc || !editPic) return { ok: false, reason: 'No picture open in Edit' }
    const cur = smRef.current, next = cur ? { ...cur, ...patch } : smFresh(patch)
    const params = { radius: next.radius, smart: Boolean(next.smart), smooth: next.smooth, feather: next.feather, contrast: next.contrast, shift: next.shift, output: next.out === 'png' ? 'png' : 'selection' }
    const rgba = getPixels()
    if ((next.radius > 0 || next.extra) && !rgba) return { ok: false, reason: 'The picture is still being read' }
    smKeep(next)
    if (!apply) { if (cur) setSm(next); else smStart(patch); smRef.current = next; return { ok: true, params } }
    smCommit(selRefine(next.base, selDoc.w, selDoc.h, rgba, next, next.extra).mask, next.out)
    return { ok: true, params }
  }
  const smView = sm ? SEL_SM_VIEWS.find(v => v.id === sm.view) || SEL_SM_VIEWS[0] : null
  const smCycle = () => { if (sm) { const i = SEL_SM_VIEWS.findIndex(v => v.id === sm.view); smSet({ view: SEL_SM_VIEWS[(i + 1) % SEL_SM_VIEWS.length].id }) } }
  const smOverride = sm ? {
    hidden: sm.tool === 'refine',
    base: () => (sm.tool === 'refine' ? sm.extra || new Uint8Array(selDoc.w * selDoc.h) : sm.base),
    done: (mask, erase) => { void erase; setSm(current => (current ? (current.tool === 'refine' ? { ...current, extra: mask, rev: current.rev + 1 } : { ...current, base: mask, rev: current.rev + 1 }) : current)) }
  } : null
  // What the canvas shows: Select and Mask view, quick mask, or the tint.
  const selShow = (() => {
    if (sm) {
      if (sm.off) return { id: 'sm-off', fill: 'none', ants: false }
      const v = smView, op = sm.opacity && sm.opacity[v.id] != null ? sm.opacity[v.id] : v.opacity
      return { id: 'sm-' + v.id, fill: v.fill, colour: v.id === 'overlay' ? sm.colour || [255, 40, 40] : v.colour, opacity: op, where: 'outside', ants: v.id === 'ants', edge: sm.showEdge && smResult ? smResult.band : null }
    }
    if (quickMask) return { id: 'quick', fill: 'colour', colour: SEL_QM_COLOURS[qmOpts.colour] || SEL_QM_COLOURS.red, opacity: qmOpts.opacity / 100, where: qmOpts.indicates === 'selected' ? 'inside' : 'outside', ants: false, quick: true }
    if (selTint === 'off') return { id: 'off', fill: 'none' }
    return selTint === 'inside' ? { id: 'inside', fill: 'colour', colour: [44, 95, 230], opacity: SEL_TINT_A, where: 'inside' } : { id: 'outside', fill: 'colour', colour: [0, 0, 0], opacity: SEL_TINT_A, where: 'outside' }
  })()
  // ---- Context menu (right-click on the canvas) ----
  const [menu, setMenu] = useState(null) // { x, y, inside, at }
  void selVer
  return {
  natW, natH, inset, scale, cropView,
  zoomText, zoomTo, zoomFit, zoomActual,
  zoomBy, zoomFill, viewOf, fitScale, fillScale,
  picW, picH, picLeft, picTop,
  canPan, editOn, editPic, editSha,
  selDoc, selOpts, setSelOpt, setSelOptsMany,
  selTint, setSelTint, quickMask, setQuickMask,
  qmOpts, setQmOptsState, setQmOpt, qmOptsOpen,
  setQmOptsOpen, antsHidden, setAntsHidden, savedName,
  setSavedName, stageApiRef, selBump, selDo,
  selUndo, selRedo, selAll, selNone,
  selInv, selReselect, selNudge, getPixels,
  selSave, selLoad, selDrop, selExportPng,
  selAreaNow, selLine, modify, setModify,
  modOpen, modMask, modOk, xform,
  setXform, xfStart, xfCommit, xfCancel,
  sm, setSm, smOpen, smSet,
  smResult, smCancel, smOk, smView,
  smCycle, smOverride, selShow, menu,
  setMenu,
  // The agent's selection actions (selection/sel-agent.js) call these, the same handlers as the UI.
  selAgent: selDoc ? { doc: selDoc, selAll, selNone, selInv, modDefault, modApply, smRun, smCancel, refining: () => Boolean(smRef.current),
    // w23-img (IMG-007): Reselect, Quick mask, Transform selection, Save / Load selection for Hermes, on the same handlers
    selReselect, quickMask: () => quickMask, setQuickMask, selSave, selLoad, selXformApply: (t, label) => { if (selDoc && selDoc.mask) { const b = selBBox(selDoc.mask, selDoc.w, selDoc.h); if (b) selDo(selXform(selDoc.mask, selDoc.w, selDoc.h, b, t), label) } } } : null
  };
}
