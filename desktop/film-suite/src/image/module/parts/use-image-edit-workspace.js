import { EmptySurface, FieldRow, Spinner } from "../../../shared/ui/components/workstation.js";
import { rest } from "../../../shared/api/runtime.js";
import { editB64, editErrText, editHex, editSha256 } from "./use-image-generative.js";
// Stage F3a: useImageEditWorkspace; preserve call position and hook order.
import { maskJob, maskJobBody, maskJobFailText, maskJobThrownText } from "../../api/mask-job.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { FwIcon } from "../../../shared/ui/icons.js";
import { FwButton, FwNumber, FwSection, FwSeg, FwSlider, FwTabs } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { FW_QM_KEY, FW_SM_KEY, fimAutoName } from "../../components/fim-model-header.js";
import { FW_TOOLS, FwEditStage } from "../../edit-stage/fw-edit-stage.js";
import { useImageDevelop } from "./use-image-develop.js";
import { useImageBox } from "../../box/use-image-box.js";
import { useImageOutput } from "../../output/use-image-output.js";
import { selAgentApi } from "../../selection/sel-agent.js";
import { SEL_OPTS_DEFAULT, SEL_XF_DEFAULT, selLbl } from "../../selection/sel-ui.js";
import { SEL_MODE_WORD, SEL_MODIFY, SEL_QM_COLOURS, SEL_QM_DEFAULT, SEL_SM_DEFAULT, SEL_SM_VIEWS, selArea, selAttach, selCanvas, selCombine, selCommit, selInvert, selJump, selStatsOf } from "../../selection/sel-history-max.js";
import { modChord, modKeys } from "../../../shared/util/constants.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

// Edit modes (mockup v3).
const EDIT_MODE_KEY = 'filmSuite.image.editMode'
export const EDIT_MODES = [
  { id: 'adjust', label: 'Adjust', icon: 'sliders', live: true, title: 'Adjust: the light of the whole picture' },
  { id: 'masks', label: 'Masks', icon: 'sel-add', live: true, title: 'Masks: adjust parts of the picture' },
  { id: 'generate', label: 'Generative', icon: 'spark', live: true, title: 'Generative: fill, replace or remove with the image engine' },
  { id: 'crop', label: 'Crop', icon: 'crop', live: true, title: 'Crop the picture (R)' }
]
const editModeLive = id => EDIT_MODES.some(m => m.id === id && m.live)

export function useImageEditWorkspace(ctx) {
  const [editMode, setEditModeState] = useState(() => { const v = storageGet(EDIT_MODE_KEY, 'adjust'); return editModeLive(v) ? v : 'adjust' })
  const setEditMode = id => { if (!editModeLive(id)) return false; setEditModeState(id); storageSet(EDIT_MODE_KEY, id); return true }
  // Develop (Light): values in the picture document, render on a canvas over the Original.
  const develop = useImageDevelop({ get selDoc() { return ctx.selDoc }, get getPixels() { return ctx.getPixels }, get selBump() { return ctx.selBump }, get editSha() { return ctx.editSha }, get bridgeRef() { return ctx.w.developBridgeRef }, get editMode() { return editMode }, get ownerScope() { return ctx.w.ownerScope }, get stageId() { return ctx.stageId }, setEditMode })
  const [objectJob, setObjectJob] = useState(null) // { state, x, y, text, label, mode, req } | { state: 'failed', text, req } | null
  const [objectWords, setObjectWords] = useState('')
  const [objectLast, setObjectLast] = useState(null) // { ms, prompt, coverage, label }
  const objectPointsRef = useRef({ key: '', points: [] })
  const objectSeqRef = useRef(0)
  const objectCanRun = Boolean(ctx.editPic && ctx.selDoc && ctx.stageId && ctx.w.ownerScope)
  const decodeMask = (b64, wPx, hPx) => new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = selCanvas(wPx, hPx), g = c.getContext('2d', { willReadFrequently: true })
        g.drawImage(img, 0, 0, wPx, hPx)
        const d = g.getImageData(0, 0, wPx, hPx).data, out = new Uint8Array(wPx * hPx)
        for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = d[j]
        resolve(out)
      } catch (error) { reject(error) }
    }
    img.onerror = () => reject(new Error('The mask could not be read'))
    img.src = `data:image/png;base64,${b64}`
  })
  const runMaskJob = async req => {
    if (!objectCanRun || (objectJob && objectJob.state === 'running')) return
    const seq = ++objectSeqRef.current
    const doc = ctx.selDoc
    setObjectJob({ state: 'running', x: req.at[0], y: req.at[1], text: req.wait, req })
    const body = maskJobBody(ctx.w.ownerScope, ctx.stageId, { mode: req.mode, ...req.body })
    const started = Date.now()
    const stale = () => seq !== objectSeqRef.current
    const fetchMask = payload => maskJob(payload, stale)
    try {
      const answer = await fetchMask(body)
      if (!answer || stale()) return
      if (answer.state === 'failed') { setObjectJob({ state: 'failed', text: maskJobFailText(answer.error, 'Object selection'), req }); return }
      if (answer.state !== 'done') { setObjectJob({ state: 'failed', text: maskJobFailText({ code: 'mask_job_timeout' }, 'Object selection'), req }); return }
      if (answer.empty || !answer.mask || !answer.mask.bbox) {
        setObjectJob({ state: 'failed', empty: true, text: req.mode === 'text' ? `Nothing found for “${req.body.text}”` : 'Nothing found there', req })
        return
      }
      const mask = await decodeMask(answer.mask.png_b64, doc.w, doc.h)
      if (seq !== objectSeqRef.current) return
      let next = req.invert ? selInvert(mask) : mask
      // Attached parts (stems, handles): the backend keeps only the largest region of a click/box
      // result; add the parts of the subject mask that touch the object and lie close to it.
      let attached = 0
      if ((req.mode === 'points' || req.mode === 'box') && ctx.selOpts.attach !== false) {
        try {
          const subj = await fetchMask({ ...body, mode: 'background', purpose: 'attach', points: undefined, box: undefined, text: undefined })
          if (seq !== objectSeqRef.current) return
          if (subj && subj.state === 'done' && subj.mask && subj.mask.png_b64 && !subj.empty) {
            const sm2 = await decodeMask(subj.mask.png_b64, doc.w, doc.h)
            const bb = answer.mask.bbox, r = Math.max(16, 0.08 * Math.hypot(bb[2], bb[3]))
            const joined = selAttach(next, sm2, doc.w, doc.h, r)
            attached = selArea(joined) - selArea(next)
            next = joined
          }
        } catch { /* the object alone is still a good selection */ }
      }
      next = selCombine(req.base !== undefined ? req.base : doc.mask, next, req.selMode)
      selCommit(doc, next, req.label + SEL_MODE_WORD[req.selMode])
      ctx.selBump()
      setObjectLast({ ms: typeof answer.ms === 'number' ? answer.ms : Date.now() - started, prompt: answer.prompt_id || '', coverage: answer.mask.coverage_pct, label: req.label, attached })
      setObjectJob(null)
    } catch (error) {
      if (seq !== objectSeqRef.current) return
      setObjectJob({ state: 'failed', text: maskJobThrownText(error, 'Object selection'), req })
    }
  }
  const objectCentre = () => [ctx.selDoc.w / 2, ctx.selDoc.h / 2]
  const runObjectClick = info => {
    if (!objectCanRun) return
    const key = `${ctx.stageId}`
    let points = objectPointsRef.current.key === key ? objectPointsRef.current.points : []
    if (info.box) {
      objectPointsRef.current = { key, points: [] }
      void runMaskJob({ mode: 'box', body: { box: info.box }, at: [info.box[0] + info.box[2] / 2, info.box[1] + info.box[3] / 2], wait: 'Finding the object…', label: 'Object box', selMode: info.mode })
      return
    }
    // Shift / Alt + click refine the same object (SAM points); a plain click starts a new one.
    const refine = (info.more || info.negative) && points.length
    points = refine ? [...points, { x: info.x, y: info.y, label: info.negative ? 0 : 1 }] : [{ x: info.x, y: info.y, label: 1 }]
    if (!points.some(p => p.label === 1)) return
    // The selection before the first click stays the base, so refining never stacks results.
    const first = refine ? objectPointsRef.current : { base: ctx.selDoc.mask, mode: info.mode }
    objectPointsRef.current = { key, points, base: first.base, mode: first.mode }
    void runMaskJob({ mode: 'points', body: { points: points.slice(-16) }, at: [info.x, info.y], wait: 'Finding the object…', label: refine ? `Object ${points.length} points` : 'Object', selMode: first.mode, base: first.base })
  }
  const selectSubject = () => void runMaskJob({ mode: 'background', body: {}, at: objectCentre(), wait: 'Finding the subject…', label: 'Subject', selMode: ctx.selOpts.mode })
  const selectBackground = () => void runMaskJob({ mode: 'background', body: {}, at: objectCentre(), wait: 'Finding the background…', label: 'Background', selMode: ctx.selOpts.mode, invert: true })
  const selectWords = () => { const text = objectWords.trim(); if (text) void runMaskJob({ mode: 'text', body: { text }, at: objectCentre(), wait: `Finding “${text}”…`, label: `Words “${text}”`, selMode: ctx.selOpts.mode }) }
  const objectRetry = () => { if (objectJob && objectJob.req) { const req = objectJob.req; setObjectJob(null); setTimeout(() => void runMaskJob(req), 0) } }
  const objectBusy = Boolean(objectJob && objectJob.state === 'running')
  const objectBar = ctx.editOn && (ctx.tool === 'object' || ctx.tool === 'rect' || ctx.tool === 'lasso') ? jsxs('div', { className: 'fw-topt fw-obj-bar', 'data-testid': 'fw-object-bar', children: [
    jsx(FwButton, { 'data-testid': 'fw-select-subject', disabled: !objectCanRun || objectBusy, title: 'Select subject', onClick: selectSubject, children: 'Select subject' }, 's'),
    jsx(FwButton, { 'data-testid': 'fw-select-background', disabled: !objectCanRun || objectBusy, title: 'Select background', onClick: selectBackground, children: 'Select background' }, 'b'),
    ctx.tool === 'object' ? jsx('input', { type: 'text', className: 'fw-input fw-obj-words', 'data-testid': 'fw-select-words', 'aria-label': 'Select by words', placeholder: 'Select by words…', value: objectWords, maxLength: 120, disabled: !objectCanRun || objectBusy, title: 'Select by words (Enter)', onChange: event => setObjectWords(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); selectWords() } else if (event.key === 'Escape') { event.currentTarget.blur() } } }, 'w') : null
  ] }, 'obj') : null
  const objectLine = objectJob && objectJob.state === 'failed'
    ? jsxs('div', { className: 'fw-obj-line', role: 'alert', 'data-testid': 'fw-object-error', children: [
        jsx('span', { className: 'fw-grow', children: objectJob.text }, 't'),
        objectJob.empty ? null : jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-object-retry', onClick: objectRetry, children: 'Retry' }, 'r'),
        jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Dismiss', title: 'Dismiss', onClick: () => setObjectJob(null) }, 'x')
      ] }, 'objline')
    : null
  const objectInfo = objectLast ? jsx('p', { className: 'fw-faint fw-num-t', 'data-testid': 'fw-object-last', title: objectLast.prompt ? `Engine run ${objectLast.prompt}` : undefined, children: `${objectLast.label}: found in ${(objectLast.ms / 1000).toFixed(1)} s · ${objectLast.coverage} % of the picture${objectLast.attached > 0 ? ` · attached parts +${objectLast.attached.toLocaleString('en-US')} px` : ''}` }, 'objlast') : null
  const selTools = ['rect', 'lasso', 'object', 'brush', 'eraser']
  const pickTool = id => {
    const item = FW_TOOLS.find(t => t.id === id)
    if (!item || !item.live) return
    if (item.edit && ctx.view !== 'edit') { ctx.setView('edit'); ctx.setCompare(null) }
    // A selection tool keeps the edit mode (Photoshop: selections work in every context); only the Masks tab opens Masks.
    ctx.setTool(id)
  }
  // The agent's selection actions and state.edit ride on the develop bridge while a picture is in Edit.
  if (ctx.w.developBridgeRef.current && ctx.selAgent) ctx.w.developBridgeRef.current.selection = selAgentApi(ctx.selAgent, pickTool, () => ctx.tool)
  const focusStage = () => { if (ctx.canvasRef.current) ctx.canvasRef.current.focus({ preventScroll: true }) }
  // Image Box (E19): the Box tool's boxes, option bar, inspector and agent face.
  const editGeo0 = { left: ctx.picLeft, top: ctx.picTop, scale: ctx.scale, picW: ctx.picW, picH: ctx.picH, boxW: ctx.box.w, boxH: ctx.box.h }
  const box = useImageBox({ selDoc: ctx.selDoc, editOn: ctx.editOn && !ctx.sm, tool: ctx.tool, geo: editGeo0, cropView: ctx.cropView, spaceRef: ctx.spaceRef, ownerScope: ctx.w.ownerScope, stageId: ctx.stageId,
    runBox: develop.genRunBox, genBusy: develop.genBusy, genStatus: develop.genStatus, pickTool, selArea: ctx.selAreaNow })
  if (ctx.w.developBridgeRef.current) ctx.w.developBridgeRef.current.box = box.agentApi
  // Upscale (rail) and Export… (File row): a new picture of the same work / a file in the project's exports.
  // M-43: Export writes the picture as Edit shows it: an edited picture is flattened like Accept as version
  // (develop, masks, shown layers, crop); an unedited one sends no pixels; a picture that cannot be drawn
  // yet is refused with the reason instead of silently writing the Original.
  const exportShown = async () => {
    const why = develop.acceptWhy || ''
    if (why.startsWith('Nothing to accept')) return { pixels: null }
    if (why && why !== 'Accept as version needs a picture from this project') return { why }
    const flat = await develop.flatten()
    if (!flat) return { why: 'The picture could not be drawn' }
    return { pixels: { png_b64: editB64(flat.bytes), sha256: await editSha256(flat.bytes), recipe: flat.recipe } }
  }
  const out = useImageOutput({ ownerScope: ctx.w.ownerScope, stageId: ctx.stageId, selDoc: ctx.selDoc, name: () => ctx.stageKeptAs || fimAutoName(ctx.stageTitle || ctx.stagePrompt), shown: exportShown,
    openResult: async (jobId, label) => { const picture = await ctx.w.fetchPicture(jobId); ctx.w.openVaryCell({ jobId, prompt: ctx.stagePrompt, spec: null, picture, keptAs: '' }); ctx.setView('edit'); void label } })
  // The agent's export_edit runs the same Export (continuo_image_action; agent result = UI result).
  if (ctx.w.developBridgeRef.current) ctx.w.developBridgeRef.current.output = out.agentApi
  const fileSection = ctx.editOn && !ctx.sm ? jsxs(FwSection, { id: 'file', testid: 'fw-file', title: 'File', fixed: true, children: [
    jsxs(FieldRow, { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: 'Picture' }, 'l'), jsx('div', { className: 'fw-pctl', children: out.exportButton }, 'c')] }, 'row'),
    out.exportPanel, out.upLine
  ] }, 'file') : null
  const editKey = event => {
    if (ctx.view !== 'edit') return false
    const k = String(event.key), lk = k.toLowerCase(), mod = event.ctrlKey || event.metaKey
    const run = fn => { event.preventDefault(); fn(); return true }
    // Enter / Esc finish Transform and Select and Mask also from their number fields (Photoshop).
    if (ctx.typing(event.target)) {
      if (ctx.xform && (k === 'Enter' || k === 'Escape')) { event.target.blur(); return run(k === 'Enter' ? ctx.xfCommit : ctx.xfCancel) }
      if (ctx.sm && (k === 'Enter' || k === 'Escape') && event.target.tagName === 'INPUT' && event.target.type !== 'text') { return run(k === 'Enter' ? ctx.smOk : ctx.smCancel) }
      return false
    }
    if (ctx.menu) { if (k === 'Escape') return run(() => { ctx.setMenu(null); focusStage() }); return false }
    if (ctx.modify) { if (k === 'Escape') return run(() => ctx.setModify(null)); if (k === 'Enter') return run(ctx.modOk); return false }
    if (ctx.qmOptsOpen && k === 'Escape') return run(() => ctx.setQmOptsOpen(false))
    if (ctx.xform) {
      if (k === 'Escape') return run(ctx.xfCancel)
      if (k === 'Enter') return run(ctx.xfCommit)
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]
      if (arrows && !mod) return run(() => { const s = event.shiftKey ? 10 : 1; ctx.setXform(x => (x ? { ...x, t: { ...x.t, tx: x.t.tx + arrows[0] * s, ty: x.t.ty + arrows[1] * s } } : x)) })
      return false
    }
    if (ctx.sm) {
      if (k === 'Escape') return run(ctx.smCancel)
      if (k === 'Enter') return run(ctx.smOk)
      if (mod && lk === 'z') return run(() => ctx.setSm(c => (c ? { ...c, base: ctx.selDoc.mask ? ctx.selDoc.mask.slice() : new Uint8Array(ctx.selDoc.w * ctx.selDoc.h), extra: null, rev: c.rev + 1 } : c)))
      if (mod || event.altKey) return false
      if (lk === 'f') return run(ctx.smCycle)
      if (lk === 'x') return run(() => ctx.smSet({ off: !ctx.sm.off }))
      if (lk === 'p') return run(() => ctx.smSet({ original: !ctx.sm.original }))
      if (lk === 'j') return run(() => ctx.smSet({ showEdge: !ctx.sm.showEdge }))
      if (lk === 'b') return run(() => ctx.smSet({ tool: 'brush' }))
      if (lk === 'r') return run(() => ctx.smSet({ tool: 'refine' }))
      const v = SEL_SM_VIEWS.find(item => item.key.toLowerCase() === lk)
      if (v && !event.shiftKey) return run(() => ctx.smSet({ view: v.id }))
      if (k === '[' || k === ']') return run(() => ctx.setSelOpt('size', Math.max(1, Math.min(1000, k === ']' ? Math.max(ctx.selOpts.size + 1, Math.round(ctx.selOpts.size * 1.1)) : Math.min(ctx.selOpts.size - 1, Math.round(ctx.selOpts.size / 1.1))))))
      return false
    }
    if (box.key(event)) return true
    if (ctx.stageApiRef.current && ctx.stageApiRef.current.key(event)) { event.preventDefault(); return true }
    // Ctrl+Alt+Shift+T / H / S / L in Adjust: the targeted adjustment tool (Lightroom).
    if (mod && event.altKey && event.shiftKey && editMode === 'adjust' && develop.tatKey && develop.tatKey(/^Key[A-Z]$/.test(event.code || '') ? event.code.slice(3).toLowerCase() : lk)) { event.preventDefault(); return true }
    if (mod && event.altKey && lk === 'r') return run(ctx.smOpen)
    if (mod && lk === 'z') return run(event.shiftKey ? ctx.selRedo : ctx.selUndo)
    if (mod && lk === 'y') return run(ctx.selRedo)
    if (mod && !event.shiftKey && !event.altKey && lk === 'o' && !ctx.selDoc && ctx.canOpenPicture) return run(() => ctx.openPicture())
    // Ctrl+Alt+Shift+C in Adjust: copy the groups last chosen in Copy… (Lightroom: copy without the dialog).
    if (mod && event.shiftKey && event.altKey && lk === 'c' && editMode === 'adjust' && develop.devCopyChosen) return run(develop.devCopyChosen)
    // Ctrl+Shift+C / V in Adjust: copy / paste the settings (Lightroom).
    if (mod && event.shiftKey && lk === 'c' && editMode === 'adjust' && develop.devCopy) return run(develop.devCopy)
    // Ctrl+U in Adjust: Auto tone (Lightroom).
    if (mod && !event.shiftKey && lk === 'u' && editMode === 'adjust' && develop.autoTone) return run(develop.autoTone)
    if (mod && event.shiftKey && lk === 'v' && editMode === 'adjust' && develop.devPaste) return run(develop.devPaste)
    // Ctrl/⌘+D is Hermes' default-profile key and Ctrl+Shift+I opens DevTools, so Deselect is
    // Ctrl/⌘+Shift+A and Invert Ctrl/⌘+I (GIMP, Krita); Reselect keeps Ctrl/⌘+Shift+D.
    if (mod && event.shiftKey && !event.altKey && lk === 'd') return run(ctx.selReselect)
    if (mod && event.shiftKey && !event.altKey && lk === 'a') return run(ctx.selNone)
    if (mod && !event.shiftKey && !event.altKey && lk === 'i') return run(ctx.selInv)
    if (mod && !event.shiftKey && !event.altKey && lk === 'a') return run(ctx.selAll)
    if (mod && lk === 'h') return run(() => ctx.setAntsHidden(v => !v))
    if (event.shiftKey && k === 'F6') return run(() => ctx.modOpen('feather'))
    if (mod || event.altKey) return false
    if (k === 'Escape' && editMode === 'masks' && develop.maskPickEnd && develop.maskPickEnd()) { event.preventDefault(); return true }
    if (k === 'Escape' && editMode === 'adjust' && develop.wbPickEnd && develop.wbPickEnd()) { event.preventDefault(); return true }
    if (k === '\\') return run(develop.toggleBefore)
    if (lk === 'r' && !event.shiftKey && ctx.selDoc) return run(() => setEditMode(editMode === 'crop' ? 'adjust' : 'crop'))
    if (editMode === 'crop' && lk === 'x' && !event.shiftKey) return run(develop.cropFlip)
    if (lk === 'x' && !event.shiftKey && ctx.selDoc) return run(() => pickTool('box'))
    // [ and ] in Crop: rotate left / right (the brush size keys rest; Lightroom's Ctrl+[ / ] are the panel keys here).
    if (editMode === 'crop' && (k === '[' || k === ']') && develop.cropRotate) return run(() => develop.cropRotate(k === ']' ? 'right' : 'left'))
    if (editMode === 'crop' && k === 'Enter') return run(() => setEditMode('adjust'))
    if (lk === 'o' && !event.shiftKey && editMode === 'masks') return run(develop.toggleMaskOverlay)
    if (lk === 'o' && event.shiftKey && editMode === 'masks') return run(develop.cycleMaskOverlay)
    if (lk === 'j' && !event.shiftKey && editMode === 'adjust') return run(develop.toggleClip)
    // W in Adjust: the white-balance picker (Lightroom's WB selector); elsewhere Object.
    if (lk === 'w' && !event.shiftKey && editMode === 'adjust' && develop.wbToggle) return run(develop.wbToggle)
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]
    if (arrows && ctx.selDoc && ctx.selDoc.mask && selTools.includes(ctx.tool) && !(event.target && event.target.getAttribute && /^(separator|slider|gridcell|tab|option|menuitem)$/.test(event.target.getAttribute('role') || ''))) return run(() => ctx.selNudge(arrows[0] * (event.shiftKey ? 10 : 1), arrows[1] * (event.shiftKey ? 10 : 1)))
    if ((k === '[' || k === ']' || k === '{' || k === '}') && editMode === 'masks' && develop.maskKey && develop.maskKey(k)) { event.preventDefault(); return true }
    if (k === '[' || k === ']') return run(() => ctx.setSelOpt('size', Math.max(1, Math.min(1000, k === ']' ? Math.max(ctx.selOpts.size + 1, Math.round(ctx.selOpts.size * 1.1)) : Math.min(ctx.selOpts.size - 1, Math.round(ctx.selOpts.size / 1.1))))))
    if (k === '{' || k === '}') return run(() => ctx.setSelOpt('hardness', Math.max(0, Math.min(100, ctx.selOpts.hardness + (k === '}' ? 25 : -25)))))
    if (lk === 'm') return run(() => { if (event.shiftKey && ctx.tool === 'rect') ctx.setSelOpt('shape', ctx.selOpts.shape === 'rect' ? 'ellipse' : 'rect'); pickTool('rect') })
    if (lk === 'l') return run(() => { if (event.shiftKey && ctx.tool === 'lasso') ctx.setSelOpt('lasso', ctx.selOpts.lasso === 'free' ? 'poly' : 'free'); pickTool('lasso') })
    if (lk === 'b' && !event.shiftKey) return run(() => pickTool('brush'))
    if (lk === 'e' && !event.shiftKey) return run(() => pickTool('eraser'))
    // w23-img: W picks the W group's current tool (Photoshop), Shift+W cycles Object <-> Magic wand.
    if (lk === 'w') return run(() => { const inGroup = ctx.tool === 'object' || ctx.tool === 'wand'; const was = ctx.tool === 'wand' || (!inGroup && ctx.selOpts.objKind === 'wand') ? 'wand' : 'object'; const next = event.shiftKey && inGroup ? (was === 'wand' ? 'object' : 'wand') : was; ctx.setSelOpt('objKind', next); pickTool(next) })
    if (lk === 'q' && !event.shiftKey) return run(() => ctx.setQuickMask(q => !q))
    return false
  }
  const editGeo = { left: ctx.picLeft, top: ctx.picTop, scale: ctx.scale, picW: ctx.picW, picH: ctx.picH, boxW: ctx.box.w, boxH: ctx.box.h }
  const modeOptions = [['new', 'sel-new', 'New selection'], ['add', 'sel-add', 'Add to selection (Shift)'], ['subtract', 'sel-sub', 'Subtract from selection (Alt)'], ['intersect', 'sel-int', 'Intersect with selection (Shift+Alt)']]
    .map(([id, icon, title]) => ({ id, icon, label: '', title, attrs: { 'aria-label': title, 'data-testid': `fw-mode-${id}` } }))
  const fwCheck = (label, checked, onChange, testid, title) => jsxs('label', { className: 'fw-check', title, children: [jsx('input', { type: 'checkbox', checked: Boolean(checked), 'data-testid': testid, onChange: event => onChange(event.target.checked) }, 'i'), jsx('span', { children: label }, 't')] })
  // Every setting's label resets it on a double-click (B-29); the value's name is its aria-label.
  const optNum = (label, title, testid, value, min, max, onCommit, step = 1, reset = null) => jsxs('div', { className: 'fw-topt', children: [reset ? selLbl(label, reset, testid + '-lbl') : jsx('span', { className: 'fw-lbl', title, children: label }, 'l'), jsx(FwNumber, { label: title, testid, value, min, max, step, integer: step >= 1, onCommit }, 'n')] }, testid)
  const optReset = key => () => ctx.setSelOpt(key, SEL_OPTS_DEFAULT[key])
  const brushOpts = [
    optNum('Size', 'Brush size ([ ])', 'fw-brush-size', ctx.selOpts.size, 1, 1000, n => ctx.setSelOpt('size', n), 1, optReset('size')),
    optNum('Hardness', 'Hardness ({ })', 'fw-brush-hard', ctx.selOpts.hardness, 0, 100, n => ctx.setSelOpt('hardness', n), 5, optReset('hardness')),
    optNum('Opacity', 'Brush opacity', 'fw-brush-opacity', ctx.selOpts.opacity ?? 100, 1, 100, n => ctx.setSelOpt('opacity', n), 5, optReset('opacity'))
  ]
  const wandOn = ctx.tool === 'wand' || (ctx.tool === 'object' && ctx.selOpts.objKind === 'wand') // w23-img: the wand is a rail tool
  const xfPct = v => Math.round(v * 1000) / 10
  const xfReset = key => () => ctx.setXform(x => (x ? { ...x, t: { ...x.t, [key]: SEL_XF_DEFAULT[key] } } : x))
  const editBar = ctx.editOn ? jsxs('div', { className: 'fw-topts', 'data-testid': 'fw-tool-options', 'data-tool': ctx.xform ? 'transform' : ctx.sm ? 'select-and-mask' : ctx.tool, children: ctx.xform ? [
    jsx('span', { className: 'fw-lbl fw-topt-title', children: 'Transform selection' }, 'h'),
    optNum('W %', 'Width %', 'fw-xf-w', xfPct(ctx.xform.t.sx), 1, 1000, n => ctx.setXform(x => ({ ...x, t: { ...x.t, sx: n / 100 } })), 0.1, xfReset('sx')),
    optNum('H %', 'Height %', 'fw-xf-h', xfPct(ctx.xform.t.sy), 1, 1000, n => ctx.setXform(x => ({ ...x, t: { ...x.t, sy: n / 100 } })), 0.1, xfReset('sy')),
    optNum('Angle °', 'Angle (Shift: 15°)', 'fw-xf-rot', Math.round(ctx.xform.t.rot * 1800 / Math.PI) / 10, -360, 360, n => ctx.setXform(x => ({ ...x, t: { ...x.t, rot: n * Math.PI / 180 } })), 0.1, xfReset('rot')),
    jsx(FwButton, { icon: 'x', 'data-testid': 'fw-xf-cancel', title: 'Cancel (Esc)', onClick: ctx.xfCancel, children: 'Cancel' }, 'c'),
    jsx(FwButton, { variant: 'primary', icon: 'check', 'data-testid': 'fw-xf-ok', title: 'Apply (Enter)', onClick: ctx.xfCommit, children: 'Apply' }, 'o')
  ] : ctx.sm ? [
    jsx('span', { className: 'fw-lbl fw-topt-title', children: 'Select and Mask' }, 'h'),
    jsx(FwSeg, { label: 'Select and Mask brush', testid: 'fw-sm-tool', options: [{ id: 'brush', label: 'Brush', title: 'Brush (B)' }, { id: 'refine', label: 'Refine edge', title: 'Refine edge (R)' }], value: ctx.sm.tool, onChange: id => ctx.smSet({ tool: id }) }, 'tool'),
    ...brushOpts.slice(0, 2)
  ] : box.on ? box.bar : [
    ['rect', 'lasso', 'object', 'wand'].includes(ctx.tool) ? jsx(FwSeg, { label: 'Selection mode', className: 'fw-modes', testid: 'fw-sel-mode', options: modeOptions, value: ctx.selOpts.mode, onChange: id => ctx.setSelOpt('mode', id) }, 'mode') : null,
    ctx.tool === 'rect' ? jsx(FwSeg, { label: 'Shape', testid: 'fw-sel-shape', options: [{ id: 'rect', label: 'Rectangle', title: 'Rectangle (Shift+M)' }, { id: 'ellipse', label: 'Ellipse', title: 'Ellipse (Shift+M)' }], value: ctx.selOpts.shape, onChange: id => ctx.setSelOpt('shape', id) }, 'shape') : null,
    ctx.tool === 'lasso' ? jsx(FwSeg, { label: 'Lasso type', testid: 'fw-sel-lasso', options: [{ id: 'free', label: 'Lasso', title: 'Lasso (Shift+L)' }, { id: 'poly', label: 'Polygon', title: 'Polygon lasso (Shift+L)' }], value: ctx.selOpts.lasso, onChange: id => ctx.setSelOpt('lasso', id) }, 'lasso') : null,
    ctx.tool === 'object' || ctx.tool === 'wand' ? jsx(FwSeg, { label: 'Object tool', testid: 'fw-obj-kind', options: [{ id: 'object', label: 'Object', title: 'Object (Shift+W)' }, { id: 'wand', label: 'Magic wand', title: 'Magic wand (Shift+W)' }], value: wandOn ? 'wand' : 'object', onChange: id => { ctx.setSelOpt('objKind', id); pickTool(id === 'wand' ? 'wand' : 'object') } }, 'kind') : null,
    wandOn ? optNum('Tolerance', 'Tolerance', 'fw-wand-tol', ctx.selOpts.tolerance ?? 32, 0, 255, n => ctx.setSelOpt('tolerance', n), 1, optReset('tolerance')) : null,
    wandOn ? fwCheck('Contiguous', ctx.selOpts.contiguous !== false, v => ctx.setSelOpt('contiguous', v), 'fw-wand-contig', 'Contiguous') : null,
    wandOn ? fwCheck('Anti-alias', ctx.selOpts.antialias !== false, v => ctx.setSelOpt('antialias', v), 'fw-wand-aa', 'Anti-alias') : null,
    ctx.tool === 'object' && !wandOn ? fwCheck('Attached parts', ctx.selOpts.attach !== false, v => ctx.setSelOpt('attach', v), 'fw-obj-attach', 'Attached parts') : null,
    ctx.tool === 'brush' || ctx.tool === 'eraser' ? brushOpts : null,
    wandOn ? null : objectBar
  ] }, 'topts') : null
  // w15-img item 2 (IMG-114; Lightroom Develop / Photoshop without a document): one empty stage that takes a dropped
  // file (the stage's import drop) and has one primary, Open… (Ctrl+O); no sentence, no second "No picture".
  const editEmpty = jsxs(EmptySurface, { skin: 'edit', className: 'fw-later fw-edit-empty', 'data-testid': 'fw-edit-empty', children: [
    jsx(FwIcon, { name: 'image', className: 'fw-edit-empty-ic' }, 'i'),
    jsx(FwButton, { variant: 'primary', icon: 'folder', 'data-testid': 'fw-edit-open', title: `Open a picture (${modChord('O')})`, disabled: !ctx.canOpenPicture, onClick: () => ctx.openPicture(), children: 'Open…' }, 'o')
  ] }, 'edit-empty')
  const stagePreview = ctx.sm ? (ctx.sm.original ? ctx.sm.base : ctx.smResult ? ctx.smResult.mask : null) : ctx.modify && ctx.modify.preview ? ctx.modMask : null
  const stagePreviewKey = ctx.sm ? `sm:${ctx.sm.rev}:${ctx.sm.radius}:${ctx.sm.smart}:${ctx.sm.smooth}:${ctx.sm.shift}:${ctx.sm.feather}:${ctx.sm.contrast}:${ctx.sm.original}` : ctx.modify ? `mod:${ctx.modify.kind}:${ctx.modify.px}` : ''
  const openMenu = info => {
    const root = ctx.w.rootRef.current
    if (!root || ctx.modify || ctx.xform || ctx.sm) return
    const r = root.getBoundingClientRect()
    ctx.setMenu({ x: info.clientX - r.left, y: info.clientY - r.top, inside: info.inside, rootW: r.width, rootH: r.height })
  }
  const editStage = ctx.editPic && ctx.selDoc && ctx.box.w
    ? jsx(FwEditStage, { doc: ctx.selDoc, ver: `${ctx.selDoc.key}:${ctx.selDoc.ver}`, picture: ctx.editPic, geo: editGeo, tool: ctx.sm ? 'brush' : ctx.tool, opts: ctx.selOpts, show: ctx.selShow, onCommit: ctx.selDo, apiRef: ctx.stageApiRef, focusStage, panOn: () => ctx.spaceRef.current || (!ctx.sm && (ctx.tool === 'hand' || ctx.tool === 'move')), spaceOn: () => ctx.spaceRef.current, objectJob, onObject: runObjectClick, preview: stagePreview, previewKey: stagePreviewKey, override: ctx.smOverride, xform: ctx.xform, onXform: t => ctx.setXform(x => (x ? { ...x, t } : x)), onMenu: openMenu, onBrushOpt: patch => ctx.setSelOptsMany(patch), getPixels: ctx.getPixels, antsOff: ctx.antsHidden, devRef: develop.devCanvasRef, devOn: develop.devOn, cutout: develop.devCutout, maskUi: editMode === 'masks' ? develop.maskUi : editMode === 'crop' ? develop.cropUi : editMode === 'adjust' ? develop.wbUi : null, cropShade: editMode === 'crop' ? null : develop.crop, maskOverlayRef: develop.maskOverlayRef, view: ctx.cropView }, 'edit-' + ctx.selDoc.key)
    : null
  // ---- the right-click menu (Photoshop / Krita) ----
  const menuItems = !ctx.menu ? [] : (ctx.menu.inside || ctx.selAreaNow) && ctx.selAreaNow ? [
    { id: 'deselect', label: 'Deselect', keys: modKeys('Shift A'), run: ctx.selNone },
    { id: 'inverse', label: 'Select inverse', keys: modKeys('I'), run: ctx.selInv },
    { sep: 1 },
    { id: 'feather', label: 'Feather…', keys: 'Shift F6', run: () => ctx.modOpen('feather') },
    { id: 'expand', label: 'Expand…', run: () => ctx.modOpen('expand') },
    { id: 'contract', label: 'Contract…', run: () => ctx.modOpen('contract') },
    { id: 'border', label: 'Border…', run: () => ctx.modOpen('border') },
    { id: 'smooth', label: 'Smooth…', run: () => ctx.modOpen('smooth') },
    { id: 'mask', label: 'Select and Mask…', keys: modKeys('Alt R'), run: ctx.smOpen },
    { id: 'transform', label: 'Transform selection', run: ctx.xfStart },
    { sep: 2 },
    { id: 'save', label: 'Save selection', run: ctx.selSave },
    ...(ctx.selDoc.saved.length ? ctx.selDoc.saved.slice(-4).map(item => ({ id: 'load:' + item.name, label: `Load “${item.name}”`, run: () => ctx.selLoad(item, 'new') })) : []),
    // WP3 T7: Fill / Remove / Replace / Layer via copy stay hidden until they ship (R4).
    { id: 'png', label: 'Save mask as PNG', run: () => void ctx.selExportPng() }
  ] : [
    { id: 'all', label: 'Select all', keys: modKeys('A'), run: ctx.selAll },
    { id: 'reselect', label: 'Reselect', keys: modKeys('Shift D'), why: ctx.selDoc && ctx.selDoc.lastSel ? '' : 'Nothing was deselected', run: ctx.selReselect },
    { id: 'subject', label: 'Select subject', why: objectCanRun && !objectBusy ? '' : 'A selection job is running', run: selectSubject },
    { id: 'background', label: 'Select background', why: objectCanRun && !objectBusy ? '' : 'A selection job is running', run: selectBackground },
    { id: 'mask', label: 'Select and Mask…', keys: modKeys('Alt R'), run: ctx.smOpen },
    ...(ctx.selDoc && ctx.selDoc.saved.length ? [{ sep: 1 }, ...ctx.selDoc.saved.slice(-4).map(item => ({ id: 'load:' + item.name, label: `Load “${item.name}”`, run: () => ctx.selLoad(item, 'new') }))] : [])
  ]
  const menuRef = useRef(null)
  useEffect(() => { if (ctx.menu && menuRef.current) { const first = menuRef.current.querySelector('[role=menuitem]:not([aria-disabled=true])'); if (first) first.focus() } }, [Boolean(ctx.menu)])
  const menuH = menuItems.reduce((n, item) => n + (item.sep ? 9 : 28), 8), menuW = 236
  const menuEl = ctx.menu ? [
    jsx('div', { className: 'fw-menu-scrim', 'data-testid': 'fw-menu-scrim', onPointerDown: () => ctx.setMenu(null), onContextMenu: event => { event.preventDefault(); ctx.setMenu(null) } }, 'mscrim'),
    // w20-img IMG-204: a right-click on the open menu is claimed too, so the host pane's Radix menu never opens over it.
    jsx('div', { ref: menuRef, className: 'fw-menu', role: 'menu', 'aria-label': 'Selection', 'data-testid': 'fw-menu', onContextMenu: event => event.preventDefault(), style: { left: Math.max(4, Math.min(ctx.menu.x, ctx.menu.rootW - menuW - 4)) + 'px', top: Math.max(4, Math.min(ctx.menu.y, ctx.menu.rootH - menuH - 4)) + 'px', width: menuW + 'px' },
      onKeyDown: event => {
        const items = [...event.currentTarget.querySelectorAll('[role=menuitem]:not([aria-disabled=true])')], at = items.indexOf(document.activeElement)
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); const n = items.length; if (n) items[(at + (event.key === 'ArrowDown' ? 1 : n - 1)) % n].focus() } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); ctx.setMenu(null); focusStage() } else if (event.key === 'Tab') event.preventDefault()
      },
      children: menuItems.map((item, i) => item.sep ? jsx('div', { className: 'fw-menu-sep', role: 'separator' }, 's' + i) : jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'data-cmd': item.id, 'aria-disabled': item.why ? 'true' : undefined, title: item.why || undefined, onClick: () => { if (item.why) return; ctx.setMenu(null); item.run(); if (!['feather', 'expand', 'contract', 'border', 'smooth'].includes(item.id)) focusStage() }, children: [
        jsx('span', { className: 'fw-grow', children: item.label }, 'l'), item.keys ? jsx('span', { className: 'fw-menu-k', children: item.keys }, 'k') : null
      ] }, item.id)) }, 'menu')
  ] : []
  // ---- Modify dialog (one labelled field, live preview, OK / Cancel) ----
  const modDef = ctx.modify ? SEL_MODIFY[ctx.modify.kind] : null
  const modArea = ctx.modMask ? selArea(ctx.modMask) : 0
  const modifyEl = ctx.modify ? jsxs('div', { className: 'fw-dlg fw-sel-dlg', role: 'dialog', 'aria-label': modDef.title, 'data-testid': 'fw-modify', 'data-kind': ctx.modify.kind, onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); ctx.modOk() } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); ctx.setModify(null) } }, children: [
    jsx('p', { className: 'fw-dlg-t', children: modDef.title }, 't'),
    jsxs('label', { className: 'fw-dlg-row', children: [selLbl(modDef.field, () => ctx.setModify(m => (m ? { ...m, px: modDef.px } : m)), 'fw-modify-lbl'), jsx(FwNumber, { label: modDef.field, testid: 'fw-modify-px', value: ctx.modify.px, min: 1, max: modDef.max, integer: true, onCommit: n => ctx.setModify(m => (m ? { ...m, px: n } : m)) }, 'n'), jsx('span', { className: 'fw-faint', children: 'px' }, 'u')] }, 'r'),
    jsxs('div', { className: 'fw-dlg-f', children: [
      fwCheck('Preview', ctx.modify.preview, v => ctx.setModify(m => ({ ...m, preview: v })), 'fw-modify-preview', 'Preview'),
      jsx('span', { className: 'fw-faint fw-num-t fw-grow', 'data-testid': 'fw-modify-area', title: modArea ? `${modArea.toLocaleString('en-US')} px selected` : undefined, children: modArea ? `≈ ${modArea.toLocaleString('en-US')} px selected` : '' }, 'a'),
      jsx(FwButton, { 'data-testid': 'fw-modify-cancel', title: 'Cancel (Esc)', onClick: () => ctx.setModify(null), children: 'Cancel' }, 'c'),
      jsx(FwButton, { variant: 'primary', 'data-testid': 'fw-modify-ok', title: 'OK (Enter)', disabled: !ctx.modMask, onClick: ctx.modOk, children: 'OK' }, 'o')
    ] }, 'f')
  ] }, 'modify') : null
  useEffect(() => { if (ctx.modify) { const el = ctx.w.rootRef.current && ctx.w.rootRef.current.querySelector('[data-testid="fw-modify-px"] input'); if (el) { el.focus(); el.select() } } }, [ctx.modify ? ctx.modify.kind : ''])
  // ---- Quick Mask Options (double-click the quick mask button) ----
  const qmEl = ctx.qmOptsOpen ? jsxs('div', { className: 'fw-dlg fw-sel-dlg', role: 'dialog', 'aria-label': 'Quick mask options', 'data-testid': 'fw-qm-options', children: [
    jsx('p', { className: 'fw-dlg-t', children: 'Quick mask options' }, 't'),
    jsxs('div', { className: 'fw-dlg-row', children: [selLbl('Colour shows', () => ctx.setQmOpt('indicates', SEL_QM_DEFAULT.indicates), 'fw-qm-indicates-lbl'), jsx(FwSeg, { label: 'Colour shows', testid: 'fw-qm-indicates', options: [{ id: 'masked', label: 'Masked areas', title: 'Masked areas' }, { id: 'selected', label: 'Selected areas', title: 'Selected areas' }], value: ctx.qmOpts.indicates, onChange: id => ctx.setQmOpt('indicates', id) }, 's')] }, 'i'),
    jsxs('div', { className: 'fw-dlg-row', children: [selLbl('Colour', () => ctx.setQmOpt('colour', SEL_QM_DEFAULT.colour), 'fw-qm-colour-lbl'), jsx('div', { className: 'fw-swatches fw-sel-swatches', role: 'group', 'aria-label': 'Quick mask colour', children: Object.entries(SEL_QM_COLOURS).map(([id, rgb]) => jsx('button', { type: 'button', className: 'fw-swatch', 'data-testid': `fw-qm-colour-${id}`, 'aria-pressed': ctx.qmOpts.colour === id, 'aria-label': id, title: id, style: { background: `rgb(${rgb.join(',')})` }, onClick: () => ctx.setQmOpt('colour', id) }, id)) }, 'sw')] }, 'c'),
    jsxs('div', { className: 'fw-dlg-row', children: [selLbl('Opacity', () => ctx.setQmOpt('opacity', SEL_QM_DEFAULT.opacity), 'fw-qm-opacity-lbl'), jsx(FwNumber, { label: 'Mask opacity', testid: 'fw-qm-opacity', value: ctx.qmOpts.opacity, min: 5, max: 100, step: 5, integer: true, onCommit: n => ctx.setQmOpt('opacity', n) }, 'n'), jsx('span', { className: 'fw-faint', children: '%' }, 'u')] }, 'o'),
    jsxs('div', { className: 'fw-dlg-f', children: [jsx('span', { className: 'fw-grow' }, 'g'), jsx(FwButton, { 'data-testid': 'fw-qm-reset', onClick: () => { ctx.setQmOptsState({ ...SEL_QM_DEFAULT }); storageSet(FW_QM_KEY, { ...SEL_QM_DEFAULT }) }, children: 'Reset' }, 'r'), jsx(FwButton, { variant: 'primary', 'data-testid': 'fw-qm-done', onClick: () => ctx.setQmOptsOpen(false), children: 'Done' }, 'd')] }, 'f')
  ] }, 'qm') : null
  const canvasOverlays = [modifyEl, qmEl, editMode === 'crop' ? develop.outpaintStage : null, box.overlay]
  // ---- Select and Mask panel (replaces the inspector while open) ----
  const smRow = (label, title, testid, value, min, max, step, key, unit) => jsxs(FieldRow, { className: 'fw-prow', children: [selLbl(`${label} · ${unit}`, () => ctx.smSet({ [key]: SEL_SM_DEFAULT[key] }), testid + '-lbl'), jsxs('div', { className: 'fw-pctl', children: [jsx(FwSlider, { label: `${label} slider`, min, max, step, value, onChange: n => ctx.smSet({ [key]: n }) }, 's'), jsx(FwNumber, { label, testid, value, min, max, step, integer: step >= 1, onCommit: n => ctx.smSet({ [key]: n }) }, 'n')] }, 'c')] }, key)
  const smOpacity = ctx.sm && ctx.smView ? (ctx.sm.opacity && ctx.sm.opacity[ctx.smView.id] != null ? ctx.sm.opacity[ctx.smView.id] : ctx.smView.opacity) : 0
  const smPanel = ctx.sm ? [
    jsxs(FwSection, { id: 'sm-view', testid: 'fw-sm-view', title: 'View', icon: 'eye', fixed: true, children: [
      jsx('div', { className: 'fw-sm-views', role: 'group', 'aria-label': 'View mode', 'data-testid': 'fw-sm-views', children: SEL_SM_VIEWS.map(v => jsxs('button', { type: 'button', className: 'fw-sm-v', 'aria-pressed': ctx.sm.view === v.id, 'data-view': v.id, title: `${v.label} (${v.key})`, onClick: () => ctx.smSet({ view: v.id }), children: [jsx('span', { className: cn('fw-sm-sw', 'is-' + v.id), 'aria-hidden': 'true' }, 's'), jsx('span', { children: v.label }, 't'), jsx('span', { className: 'fw-menu-k', children: v.key }, 'k')] }, v.id)) }, 'views'),
      ctx.smView && ctx.smView.id !== 'ants' && ctx.smView.id !== 'bw' ? jsxs(FieldRow, { className: 'fw-prow', children: [selLbl('Opacity · %', () => ctx.smSet({ opacity: { ...(ctx.sm.opacity || {}), [ctx.smView.id]: ctx.smView.opacity } }), 'fw-sm-opacity-lbl'), jsxs('div', { className: 'fw-pctl', children: [jsx(FwSlider, { label: 'View opacity slider', min: 0, max: 100, step: 1, value: Math.round(smOpacity * 100), onChange: n => ctx.smSet({ opacity: { ...(ctx.sm.opacity || {}), [ctx.smView.id]: n / 100 } }) }, 's'), jsx(FwNumber, { label: 'View opacity', testid: 'fw-sm-opacity', value: Math.round(smOpacity * 100), min: 0, max: 100, integer: true, onCommit: n => ctx.smSet({ opacity: { ...(ctx.sm.opacity || {}), [ctx.smView.id]: n / 100 } }) }, 'n')] }, 'c')] }, 'op') : null,
      ctx.smView && ctx.smView.id === 'overlay' ? jsxs(FieldRow, { className: 'fw-prow', children: [selLbl('Colour', () => ctx.smSet({ colour: SEL_SM_DEFAULT.colour }), 'fw-sm-colour-lbl'), jsx('div', { className: 'fw-swatches fw-sel-swatches', role: 'group', 'aria-label': 'Overlay colour', children: Object.entries(SEL_QM_COLOURS).map(([id, rgb]) => jsx('button', { type: 'button', className: 'fw-swatch', 'data-testid': `fw-sm-colour-${id}`, 'aria-pressed': String(ctx.sm.colour) === String(rgb), 'aria-label': id, title: id, style: { background: `rgb(${rgb.join(',')})` }, onClick: () => ctx.smSet({ colour: rgb }) }, id)) }, 'sw')] }, 'col') : null,
      jsxs('div', { className: 'fw-checks', children: [fwCheck('Show edge', ctx.sm.showEdge, v => ctx.smSet({ showEdge: v }), 'fw-sm-show-edge', 'Show edge (J)'), fwCheck('Show original', ctx.sm.original, v => ctx.smSet({ original: v }), 'fw-sm-original', 'Show original (P)')] }, 'chk')
    ] }, 'smv'),
    jsxs(FwSection, { id: 'sm-edge', testid: 'fw-sm-edge', title: 'Edge detection', icon: 'sliders', fixed: true, children: [
      smRow('Radius', 'Radius', 'fw-sm-radius', ctx.sm.radius, 0, 250, 1, 'radius', 'px'),
      fwCheck('Smart radius', ctx.sm.smart, v => ctx.smSet({ smart: v }), 'fw-sm-smart', 'Smart radius'),
      ctx.getPixels() ? null : jsx('p', { className: 'fw-faint', children: 'Reading the picture…' }, 'rd')
    ] }, 'sme'),
    jsxs(FwSection, { id: 'sm-global', testid: 'fw-sm-global', title: 'Global refinements', icon: 'sliders', fixed: true, children: [
      smRow('Smooth', 'Smooth', 'fw-sm-smooth', ctx.sm.smooth, 0, 100, 1, 'smooth', 'px'),
      smRow('Feather', 'Feather', 'fw-sm-feather', ctx.sm.feather, 0, 250, 1, 'feather', 'px'),
      smRow('Contrast', 'Contrast', 'fw-sm-contrast', ctx.sm.contrast, 0, 100, 1, 'contrast', '%'),
      smRow('Shift', 'Shift edge', 'fw-sm-shift', ctx.sm.shift, -100, 100, 1, 'shift', 'px')
    ] }, 'smg'),
    jsxs(FwSection, { id: 'sm-out', testid: 'fw-sm-out', title: 'Output', icon: 'layers', fixed: true, children: [
      jsxs(FieldRow, { className: 'fw-prow', children: [selLbl('Output to', () => ctx.smSet({ out: SEL_SM_DEFAULT.out }), 'fw-sm-output-lbl'), jsx('div', { className: 'fw-pctl', children: jsx(FwSeg, { label: 'Output to', fill: true, className: 'fw-sm-outseg', testid: 'fw-sm-output', options: [{ id: 'selection', label: 'Selection', title: 'Selection' }, { id: 'png', label: 'Mask PNG', title: 'Mask PNG' }], value: ctx.sm.out === 'layer' ? 'selection' : ctx.sm.out, onChange: id => ctx.smSet({ out: id }) }) }, 'c')] }, 'o'),
      jsx('p', { className: 'fw-faint fw-num-t', 'data-testid': 'fw-sm-area', children: ctx.smResult ? `${selArea(ctx.smResult.mask).toLocaleString('en-US')} px selected · soft edge ${(() => { let n = 0; for (const v of ctx.smResult.mask) if (v > 0 && v < 255) n++; return n.toLocaleString('en-US') })()} px` : '' }, 'a')
    ] }, 'smo')
  ] : null
  // G1 (approved): the modules sit in the rail beside the picture, so the inspector has one tab row.
  const editModes = ctx.editOn && !ctx.sm ? jsx('div', { className: 'fw-emodes', 'data-testid': 'fw-emodes', children: jsx(FwTabs, { label: 'Edit mode', tabs: EDIT_MODES.map(m => ({ id: m.id, label: m.label, icon: m.icon, title: m.title, disabled: !m.live })), value: box.on ? '' : editMode, onChange: id => { if (setEditMode(id)) { if (box.on) ctx.setTool('move'); ctx.setInspTab('controls') } }, tabTestid: 'fw-emode-' }) }, 'emodes') : null
  const editInsp0 = ctx.sm ? smPanel : box.on ? box.panel : editMode === 'crop' ? (develop.cropSection || []) : editMode === 'adjust' ? [develop.devSection || jsx(EmptySurface, { skin: 'hint', className: 'fw-faint', 'data-testid': 'fw-dev-empty', children: 'No picture' }, 'e')] : [
    ...(editMode === 'generate' ? develop.genSection || [] : develop.maskSection || []),
    jsxs(FwSection, { id: 'sel', testid: 'fw-sel', title: 'Selection', icon: 'rect', fixed: true, children: [
      jsx('p', { className: 'fw-faint fw-num-t fw-sel-line', 'data-testid': 'fw-sel-area', 'data-area': ctx.selAreaNow, 'data-soft': ctx.selDoc ? selStatsOf(ctx.selDoc).soft : 0, 'data-sum': ctx.selDoc ? selStatsOf(ctx.selDoc).sum : 0, title: ctx.selLine, children: ctx.selLine }, 'a'),
      jsxs('div', { className: 'fw-btnrow', children: [
        jsx(FwButton, { 'data-testid': 'fw-sel-all', disabled: !ctx.selDoc, title: `Select all (${modChord('A')})`, onClick: ctx.selAll, children: 'All' }, 'all'),
        jsx(FwButton, { 'data-testid': 'fw-sel-none', disabled: !ctx.selAreaNow, title: `Deselect (${modChord('Shift+A')})`, onClick: ctx.selNone, children: 'Deselect' }, 'none'),
        jsx(FwButton, { 'data-testid': 'fw-sel-invert', disabled: !ctx.selDoc, title: `Invert (${modChord('I')})`, onClick: ctx.selInv, children: 'Invert' }, 'inv'),
        jsx(FwButton, { 'data-testid': 'fw-sel-reselect', disabled: !(ctx.selDoc && ctx.selDoc.lastSel), title: ctx.selDoc && ctx.selDoc.lastSel ? `Reselect (${modChord('Shift+D')})` : 'Nothing was deselected', onClick: ctx.selReselect, children: 'Reselect' }, 'resel')
      ] }, 'cmds'),
      jsx('span', { className: 'fw-lbl fw-sel-cap', children: 'Modify · picture px' }, 'cap'),
      jsxs('div', { className: 'fw-btnrow fw-btnrow2', children: [
        jsx(FwButton, { 'data-testid': 'fw-sel-grow', disabled: !ctx.selAreaNow, title: 'Expand selection', onClick: () => ctx.modOpen('expand'), children: 'Expand…' }, 'g'),
        jsx(FwButton, { 'data-testid': 'fw-sel-shrink', disabled: !ctx.selAreaNow, title: 'Contract selection', onClick: () => ctx.modOpen('contract'), children: 'Contract…' }, 's'),
        jsx(FwButton, { 'data-testid': 'fw-sel-feather', disabled: !ctx.selAreaNow, title: 'Feather (Shift+F6)', onClick: () => ctx.modOpen('feather'), children: 'Feather…' }, 'f'),
        jsx(FwButton, { 'data-testid': 'fw-sel-border', disabled: !ctx.selAreaNow, title: 'Border selection', onClick: () => ctx.modOpen('border'), children: 'Border…' }, 'b'),
        jsx(FwButton, { 'data-testid': 'fw-sel-smooth', disabled: !ctx.selAreaNow, title: 'Smooth selection', onClick: () => ctx.modOpen('smooth'), children: 'Smooth…' }, 'm'),
        jsx(FwButton, { 'data-testid': 'fw-sel-transform', disabled: !ctx.selAreaNow, title: 'Transform selection', onClick: ctx.xfStart, children: 'Transform' }, 't')
      ] }, 'mods'),
      jsx(FwButton, { className: 'fw-btn-block', icon: 'sliders', 'data-testid': 'fw-sel-mask', disabled: !ctx.selDoc, title: `Select and Mask (${modChord('Alt+R')})`, onClick: ctx.smOpen, children: 'Select and Mask…' }, 'sm'),
      jsxs(FieldRow, { className: 'fw-prow', children: [selLbl('Show', () => ctx.setSelTint('outside'), 'fw-sel-tint-lbl'), jsx('div', { className: 'fw-pctl', children: jsx(FwSeg, { label: 'Selection display', fill: true, testid: 'fw-sel-tint-mode', options: [{ id: 'outside', label: 'Outside', title: 'Darken outside' }, { id: 'inside', label: 'Inside', title: 'Tint inside' }, { id: 'off', label: 'Off', title: 'Ants only' }], value: ctx.selTint, onChange: ctx.setSelTint }) }, 'c')] }, 'tint'),
      jsx(FwButton, { className: 'fw-btn-block', icon: 'quick', 'data-testid': 'fw-quick', 'aria-pressed': ctx.quickMask, title: 'Quick mask (Q)', onClick: () => ctx.setQuickMask(!ctx.quickMask), onDoubleClick: () => ctx.setQmOptsOpen(true), children: ctx.quickMask ? 'Quick mask on' : 'Quick mask' }, 'q')
    ] }, 'sel'),
    jsxs(FwSection, { id: 'saved', testid: 'fw-saved', title: 'Saved selections', icon: 'star', fixed: true, children: [
      jsxs(FieldRow, { className: 'fw-row', children: [
        jsx('input', { type: 'text', className: 'fw-input fw-grow', 'aria-label': 'Selection name', placeholder: ctx.selDoc ? `Selection ${ctx.selDoc.saved.length + 1}` : 'Name', value: ctx.savedName, maxLength: 60, disabled: !ctx.selDoc, onChange: event => ctx.setSavedName(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); ctx.selSave() } } }, 'n'),
        jsx(FwButton, { 'data-testid': 'fw-saved-save', disabled: !ctx.selAreaNow, title: 'Save selection', onClick: ctx.selSave, children: 'Save' }, 's')
      ] }, 'new'),
      ctx.selDoc && ctx.selDoc.saved.length
        ? jsx('ul', { className: 'fw-hist fw-saved-list', children: ctx.selDoc.saved.map(item => jsxs('li', { 'data-testid': 'fw-saved-row', children: [
            jsx('span', { className: 'fw-grow', title: `${item.name} · ${item.area.toLocaleString('en-US')} px`, children: item.name }, 'n'),
            jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-saved-load', title: `Load “${item.name}”`, onClick: () => ctx.selLoad(item), children: 'Load' }, 'l'),
            jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fw-saved-delete', 'aria-label': `Delete “${item.name}”`, title: `Delete “${item.name}”`, onClick: () => ctx.selDrop(item) }, 'd')
          ] }, item.name)) }, 'list')
        : jsx('p', { className: 'fw-faint', children: 'None' }, 'none')
    ] }, 'saved')
  ]
  const editInsp = [...(editInsp0 || []), fileSection]
  // ---- Accept as version (Krea / Invoke canvas Accept, Photoshop Flatten + Save as): the picture as
  // Edit shows it becomes a picture of the ledger (/image/compose), is kept - the next version of a kept
  // picture's work, else a new work - and opens here. The Original and its edits stay as they were.
  const [accept, setAccept] = useState(null) // { state: 'saving' } | { state: 'failed', text } | null
  const acceptSeq = useRef(0)
  const acceptWhy = accept && accept.state === 'saving' ? 'Saving the version' : ctx.w.running ? 'A picture is being made' : develop.acceptWhy || ''
  const acceptRun = async nameArg => {
    if (acceptWhy) return { ok: false, reason: acceptWhy }
    const seq = ++acceptSeq.current, scope = ctx.w.ownerScope, jobId = ctx.stageId
    const row = (ctx.w.keptRows || []).find(r => r.jobId === jobId) || null
    const name = (typeof nameArg === 'string' && nameArg.trim() ? nameArg.trim() : row ? row.label : fimAutoName(ctx.stageTitle || ctx.stagePrompt)).slice(0, 160)
    setAccept({ state: 'saving' })
    try {
      const flat = await develop.flatten()
      if (!flat) throw new Error('The picture could not be drawn')
      const body = { schema: 'studio.image-compose-request/1', owner_scope: scope, operation_id: 'imgop_' + editHex(16), source: { image_producer_job_id: jobId, ...(row ? { revision_id: row.revisionId } : {}) },
        kind: 'accept', png_b64: editB64(flat.bytes), sha256: await editSha256(flat.bytes), recipe: flat.recipe }
      const s = await rest('/image/compose', { method: 'POST', body, timeoutMs: 90_000 })
      if (!s || s.error) throw new Error((s && s.error && s.error.message) || 'The version could not be saved')
      if (s.state !== 'published') throw new Error(s.error || (s.state === 'failed' ? 'The image engine could not save the version' : 'The image engine did not answer in time'))
      const kept = await rest('/projects/image-producer/keep', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_keep', owner_scope: scope, image_producer_job_id: s.image_producer_job_id, name }, timeoutMs: 30_000 })
      if (!kept || kept.error) throw new Error((kept && kept.error && kept.error.message) || 'Could not keep the version')
      if (seq !== acceptSeq.current) return { ok: false, reason: 'Replaced' }
      await ctx.w.reloadContexts()
      const opened = { key: `${kept.context_id}/${kept.work_id}/${kept.revision_id}`, label: kept.name || name, savedAt: '', jobId: s.image_producer_job_id, revisionId: kept.revision_id, prompt: row ? row.prompt : ctx.stagePrompt, seed: null, width: flat.width, height: flat.height, render_spec: null }
      ctx.w.startFresh()
      const shown = ctx.w.openKept(opened)
      ctx.setView('edit')
      await shown
      setAccept(null)
      return { ok: true, job_id: s.image_producer_job_id, revision_id: kept.revision_id, name: opened.label, width: flat.width, height: flat.height }
    } catch (error) {
      const text = editErrText(error, 'The version could not be saved')
      if (seq === acceptSeq.current) setAccept({ state: 'failed', text })
      return { ok: false, reason: text }
    }
  }
  if (develop.bridgeExtra) develop.bridgeExtra.accept = acceptRun
  // Outpaint: a picture the Suite did not flatten (the engine's larger canvas) is kept the same way.
  const publishSeq = useRef(0)
  const publishRun = async ({ bytes, width, height, kind, name: nameArg, recipe }) => {
    if (ctx.w.running) return { ok: false, reason: 'A picture is being made' }
    const seq = ++publishSeq.current, scope = ctx.w.ownerScope, jobId = ctx.stageId
    if (!scope || !jobId) return { ok: false, reason: 'Outpaint needs a picture from this project' }
    const row = (ctx.w.keptRows || []).find(r => r.jobId === jobId) || null
    const name = (typeof nameArg === 'string' && nameArg.trim() ? nameArg.trim() : row ? row.label : fimAutoName(ctx.stageTitle || ctx.stagePrompt)).slice(0, 160)
    try {
      const body = { schema: 'studio.image-compose-request/1', owner_scope: scope, operation_id: 'imgop_' + editHex(16), source: { image_producer_job_id: jobId, ...(row ? { revision_id: row.revisionId } : {}) },
        kind, png_b64: editB64(bytes), sha256: await editSha256(bytes), recipe }
      const s = await rest('/image/compose', { method: 'POST', body, timeoutMs: 90_000 })
      if (!s || s.error) throw new Error((s && s.error && s.error.message) || 'The version could not be saved')
      if (s.state !== 'published') throw new Error(s.error || (s.state === 'failed' ? 'The image engine could not save the version' : 'The image engine did not answer in time'))
      const kept = await rest('/projects/image-producer/keep', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_keep', owner_scope: scope, image_producer_job_id: s.image_producer_job_id, name }, timeoutMs: 30_000 })
      if (!kept || kept.error) throw new Error((kept && kept.error && kept.error.message) || 'Could not keep the version')
      if (seq !== publishSeq.current) return { ok: false, reason: 'Replaced' }
      await ctx.w.reloadContexts()
      const opened = { key: `${kept.context_id}/${kept.work_id}/${kept.revision_id}`, label: kept.name || name, savedAt: '', jobId: s.image_producer_job_id, revisionId: kept.revision_id, prompt: row ? row.prompt : ctx.stagePrompt, seed: null, width, height, render_spec: null }
      ctx.w.startFresh()
      const shown = ctx.w.openKept(opened)
      ctx.setView('edit')
      await shown
      return { ok: true, job_id: s.image_producer_job_id, revision_id: kept.revision_id, name: opened.label, width, height }
    } catch (error) {
      return { ok: false, reason: editErrText(error, 'The version could not be saved') }
    }
  }
  if (develop.bridgeExtra) develop.bridgeExtra.publish = publishRun
  const acceptRow = ctx.editPic && ctx.selDoc ? jsxs('div', { className: 'fw-accept', 'data-testid': 'fw-accept', children: [
    jsx(FwButton, { large: true, className: 'fw-accept-btn', 'data-testid': 'fw-accept-run', disabled: Boolean(acceptWhy), title: acceptWhy || 'Save the picture as you see it as a new version and open it (the Original stays)', onClick: () => void acceptRun(), children: 'Accept as version' }, 'b'),
    accept ? jsxs('div', { className: 'fw-gen-job', 'data-testid': 'fw-accept-job', 'data-state': accept.state, role: accept.state === 'failed' ? 'alert' : 'status', children: [
      accept.state === 'failed' ? null : jsx(Spinner, { label: 'Saving', size: 'sm' }, 's'),
      jsx('span', { 'data-testid': 'fw-accept-text', children: accept.state === 'failed' ? accept.text : 'Saving the version…' }, 't'),
      accept.state === 'failed' ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-accept-close', title: 'Dismiss', onClick: () => setAccept(null), children: 'OK' }, 'x') : null
    ] }, 'job') : null
  ] }, 'accept') : null
  const layersPanel = jsx('div', { className: 'fw-dbody', 'data-testid': 'fw-layers', children: ctx.editPic && ctx.selDoc ? [
    jsx('ul', { className: 'fw-layers', children: [
      jsxs('li', { className: 'fw-layer', 'data-testid': 'fw-layer-selection', children: [
        jsx('span', { className: 'fw-layer-th is-sel', 'aria-hidden': 'true', children: jsx(FwIcon, { name: 'rect' }) }, 'i'),
        jsxs('span', { className: 'fw-layer-t', children: [jsx('b', { children: ctx.sm ? 'Select and Mask' : ctx.quickMask ? 'Quick mask' : 'Selection' }, 'b'), jsx('span', { className: 'fw-faint', children: objectBusy ? objectJob.text : ctx.selAreaNow ? `${Math.round(ctx.selAreaNow / (ctx.selDoc.w * ctx.selDoc.h) * 1000) / 10} % of the picture` : 'No selection' }, 's')] }, 't')
      ] }, 'sel'),
      jsxs('li', { className: 'fw-layer is-orig', 'data-testid': 'fw-layer-original', 'data-sha': ctx.editSha, children: [
        jsx('img', { className: 'fw-layer-th', src: ctx.editPic.src, alt: '', draggable: false }, 'i'),
        jsxs('span', { className: 'fw-layer-t', children: [jsx('b', { children: 'Original' }, 'b'), jsx('span', { className: 'fw-faint', children: `${ctx.selDoc.w} × ${ctx.selDoc.h} · locked` }, 's')] }, 't'),
        jsx('span', { className: 'fw-layer-lock', role: 'img', 'aria-label': 'Locked', title: 'Locked', children: jsx(FwIcon, { name: 'lock' }) }, 'l')
      ] }, 'orig')
    ] }, 'list'),
    acceptRow
  ] : null })
  const selHistoryPanel = jsx('div', { className: 'fw-dbody', 'data-testid': 'fw-sel-history', children: ctx.selDoc
    ? jsx('ul', { className: 'fw-hist', children: ctx.selDoc.hist.map((row, i) => jsx('li', { 'data-testid': 'fw-sel-hist-row', 'aria-current': i === ctx.selDoc.at ? 'true' : undefined, className: i > ctx.selDoc.at ? 'is-undone' : undefined, children: jsxs('button', { type: 'button', className: 'fw-hist-btn', title: i === ctx.selDoc.at ? 'The current state' : `Go back to “${row.label}”`, onClick: () => { if (selJump(ctx.selDoc, i)) ctx.selBump() }, children: [
        jsx(FwIcon, { name: i === 0 ? 'image' : row.kind === 'develop' ? 'sliders' : 'rect' }, 'i'), jsx('span', { className: 'fw-grow', children: row.label }, 'l')
      ] }) }, i)) })
    : null })
  // Switching between Create and Edit opens the inspector on its first tab (Settings / Properties).
  useEffect(() => { ctx.setInspTab('controls') }, [ctx.editOn])
  const editInfoPanel = jsx('div', { className: 'fw-dbody', 'data-testid': 'fw-info', children: ctx.editPic && ctx.selDoc ? [
    jsx('p', { className: 'fw-info-title', children: ctx.stageKeptAs || 'Picture on the canvas' }, 'h'),
    jsx('dl', { className: 'fw-meta select-text', children: [['Size', `${ctx.selDoc.w} × ${ctx.selDoc.h}`], ['Original', 'locked'], ['sha256', ctx.editSha || '…'], ['Selection', ctx.selLine]].flatMap(([k, v]) => [jsx('dt', { children: k }, k + 't'), jsx('dd', { title: v, 'data-testid': k === 'sha256' ? 'fw-info-sha' : undefined, className: k === 'sha256' ? 'fw-sha' : undefined, children: v }, k + 'd')]) }, 'kv'),
    objectInfo
  ] : null })
  return {
  objectCanRun, selectSubject, selectBackground, objectBusy,
  objectLine, pickTool, editKey, editBar,
  editEmpty, editStage, menuEl, canvasOverlays,
  editInsp, layersPanel, selHistoryPanel, editInfoPanel,
  editModes, editMode, upscaleRail: ctx.editOn ? [out.railButton, out.railMenu] : null, boxFoot: box.on && !ctx.sm ? box.foot : null, devReset: develop.devReset, genFoot: develop.genFoot, cropFoot: develop.cropFoot
  };
}
