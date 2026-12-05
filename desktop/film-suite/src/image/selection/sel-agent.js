// Edit selection for the agent (A-11): set_edit_selection, set_edit_tool, refine_edit_selection and
// state.edit.selection. Every action calls the handler the menu, the Modify dialog's OK, the rail and
// Select and Mask's OK call; there is no second implementation of a selection op.
import { selCrc } from "../selection-crc.js";
import { SEL_MODIFY, selAreaOf, selBBox, selContrast, selFeather, selRefineEdge, selShiftEdge, selSmooth, selStatsOf } from "./sel-history-max.js";

// The agent's op names -> the Modify dialog kinds (Photoshop: Expand / Contract).
const SEL_AGENT_MODIFY = { grow: 'expand', shrink: 'contract', feather: 'feather', border: 'border', smooth: 'smooth' }
const SEL_AGENT_TOOLS = ['move', 'hand', 'rect', 'lasso', 'object', 'brush', 'eraser', 'box', 'wand'] // w23-img: wand
const SEL_REFINE_KEYS = ['radius', 'smart', 'smooth', 'feather', 'contrast', 'shift']

/** Select and Mask's result: edge detection, then Smooth, Shift edge, Feather, Contrast (the panel's order). */
function selRefine(base, W, H, rgba, p, extra) {
  let m = base, band = null
  if (p.radius > 0 && rgba) { const r = selRefineEdge(m, W, H, rgba, p.radius, p.smart, extra); m = r.mask; band = r.band } else if (extra && rgba) { const r = selRefineEdge(m, W, H, rgba, 1, false, extra); m = r.mask; band = r.band }
  if (p.smooth > 0) m = selSmooth(m, W, H, p.smooth)
  if (p.shift) m = selShiftEdge(m, W, H, p.shift)
  if (p.feather > 0) m = selFeather(m, W, H, p.feather)
  if (p.contrast > 0) m = selContrast(m, p.contrast)
  return { mask: m, band }
}

/** state.edit.selection: whether there is one, its box and area in Original px, soft edge, tool. */
function selAgentState(doc, tool, refining) {
  const area = selAreaOf(doc), box = doc.mask ? selBBox(doc.mask, doc.w, doc.h) : null
  return {
    has: area > 0,
    bounds: box ? { x: box[0], y: box[1], w: box[2], h: box[3] } : null,
    area_px: area,
    feathered: area > 0 && selStatsOf(doc).soft > 0,
    tool: SEL_AGENT_TOOLS.includes(tool) ? tool : 'move',
    refining: Boolean(refining),
    // A fingerprint of the mask bytes: the UI result and the agent result compare by it.
    mask_crc32: doc.mask ? selCrc(doc.mask) : null
  }
}

/**
 * The agent's selection actions. `s` is the selection hook's agent face (doc, selAll, selNone, selInv,
 * modDefault, modApply, smRun, smCancel, refining); `pickTool` is the rail's handler (keeps the mode, A-07).
 */
function selAgentApi(s, pickTool, toolNow) {
  const refuse = (reason_code, message) => ({ ok: false, reason_code, message, applied: null })
  const state = () => selAgentState(s.doc, toolNow(), s.refining())
  const done = (applied, note) => ({ ok: true, applied: { ...applied, ...state() }, note })
  return {
    state,
    select: p => {
      if (s.refining()) return refuse('image_selection_refining', 'Select and Mask is open; refine_edit_selection {cancel: true} or {} (OK) first.')
      if (p.op === 'all') { s.selAll(); return done({ op: 'all' }, 'selected all') }
      if (p.op === 'none') { s.selNone(); return done({ op: 'none' }, 'deselected') }
      if (p.op === 'invert') { s.selInv(); return done({ op: 'invert' }, 'inverted the selection') }
      // w23-img (IMG-007): Photoshop's Reselect, Quick Mask, Transform Selection, Save / Load Selection
      if (p.op === 'reselect') {
        if (!s.doc.lastSel) return refuse('image_nothing_to_reselect', 'Nothing was deselected.')
        s.selReselect(); return done({ op: 'reselect' }, 'reselected')
      }
      if (p.op === 'quick_mask') { const on = p.on === undefined ? !s.quickMask() : Boolean(p.on); s.setQuickMask(on); return done({ op: 'quick_mask', on }, on ? 'quick mask on' : 'quick mask off') }
      if (p.op === 'transform') {
        if (!s.doc.mask) return refuse('image_no_selection', 'Transform selection needs a selection.')
        const t = { tx: p.dx || 0, ty: p.dy || 0, sx: (p.scale_x ?? p.scale ?? 100) / 100, sy: (p.scale_y ?? p.scale ?? 100) / 100, rot: (p.rotate || 0) * Math.PI / 180 }
        s.selXformApply(t, 'Transform selection')
        return done({ op: 'transform' }, 'transformed the selection')
      }
      if (p.op === 'save') {
        if (!s.doc.mask) return refuse('image_no_selection', 'Save selection needs a selection.')
        const name = s.selSave(p.name || '')
        return done({ op: 'save', name, saved: s.doc.saved.map(item => item.name) }, `saved as ${name}`)
      }
      if (p.op === 'load') {
        const item = s.doc.saved.find(x => x.name === p.name)
        if (!item) return refuse('image_saved_selection_unknown', `No saved selection ${p.name}; saved: ${s.doc.saved.map(x => x.name).join(', ') || 'none'}.`)
        s.selLoad(item, p.mode || 'new')
        return done({ op: 'load', name: item.name, mode: p.mode || 'new' }, `loaded ${item.name}`)
      }
      const kind = SEL_AGENT_MODIFY[p.op]
      if (!kind) return refuse('image_selection_op_unknown', `No selection op ${p.op}.`)
      if (!s.doc.mask) return refuse('image_no_selection', `${SEL_MODIFY[kind].label} needs a selection.`)
      const px = p.px == null ? s.modDefault(kind) : p.px
      if (!(Number.isInteger(px) && px >= 1 && px <= SEL_MODIFY[kind].max)) return refuse('image_selection_px_invalid', `${SEL_MODIFY[kind].field} takes 1..${SEL_MODIFY[kind].max} px.`)
      s.modApply(kind, px)
      return done({ op: p.op, px }, `${SEL_MODIFY[kind].label} ${px} px`)
    },
    tool: p => {
      if (!SEL_AGENT_TOOLS.includes(p.tool)) return refuse('image_tool_unknown', `No rail tool ${p.tool}.`)
      pickTool(p.tool)
      return { ok: true, applied: { tool: p.tool }, note: `picked ${p.tool}` }
    },
    refine: p => {
      if (p.cancel) { const was = s.refining(); s.smCancel(); return done({ cancelled: was }, was ? 'closed Select and Mask' : null) }
      const patch = {}
      for (const k of SEL_REFINE_KEYS) if (p[k] !== undefined) patch[k] = p[k]
      if (p.output) patch.out = p.output
      const apply = p.apply !== false
      const out = s.smRun(patch, apply)
      if (!out.ok) return refuse('image_selection_refine_failed', out.reason)
      return done({ refine: out.params, applied: apply }, apply ? 'Select and Mask' : 'Select and Mask is open')
    }
  }
}

export { SEL_AGENT_MODIFY, SEL_AGENT_TOOLS, SEL_REFINE_KEYS, selAgentApi, selAgentState, selRefine };
