// Lane panel: agent actions and snapshot of the Generate tab control panel.
// Every action calls the handler its control calls (panelBridgeRef is filled by
// the module on each render); the ack is what the pane then shows.
const PANEL_SEED_MODES = ['fixed', 'increment', 'decrement', 'random']

/** What the agent reads about the panel (omitted when the panel is not mounted). */
function panelSnapshot(pn) {
  if (!pn) return null
  const out = { seed_mode: pn.seedMode }
  if (pn.runSize && pn.sizeNow) out.size = { format: pn.runSize.format, width: pn.sizeNow.width, height: pn.sizeNow.height, mp: pn.mpNow, batch: pn.runSize.batch, aspect_lock: Boolean(pn.aspectLock) }
  return out
}

async function panelBridgeAction(name, p, pn, refuse) {
  if (!pn) return refuse('image_panel_unavailable', 'The Generate controls are not shown (open the Generate tab).')
  if (name === 'set_seed_mode') {
    if (!PANEL_SEED_MODES.includes(p.mode)) return refuse('image_seed_mode_invalid', `Seed mode “${p.mode}” is not offered.`)
    pn.setSeedMode(p.mode)
    return { ok: true, applied: { seed_mode: p.mode }, note: `seed after each run · ${p.mode}` }
  }
  if (name === 'set_size') {
    if (!pn.specV2) return refuse('image_size_fixed', 'This image engine renders 1024 × 1024 only.')
    const spec = pn.specV2
    if (p.aspect_lock !== undefined) pn.setAspectLock(Boolean(p.aspect_lock))
    if (p.format !== undefined && p.format !== 'custom' && !pn.formats.includes(p.format)) return refuse('image_size_invalid', `Format “${p.format}” is not offered (${pn.formats.join(', ')}).`)
    // A preset format with an MP target is one change (the format's ratio bounds the MP).
    if (p.format !== undefined && p.format !== 'custom') {
      const reach = pn.mpReachFor(p.format)
      if (p.mp !== undefined && !(p.mp >= pn.mpRange.min && p.mp <= reach)) return refuse('image_size_invalid', `Megapixels are ${pn.mpRange.min}–${reach} at ${p.format}.`)
      pn.setRunSize(p.mp !== undefined ? { format: p.format, mp: Math.round(p.mp * 100) / 100 } : { format: p.format })
    } else if (p.format === 'custom') pn.setRunSize({ format: 'custom', width: pn.sizeNow.width, height: pn.sizeNow.height })
    if (p.width !== undefined || p.height !== undefined) {
      const wv = p.width ?? pn.sizeNow.width, hv = p.height ?? pn.sizeNow.height
      if (![wv, hv].every(n => n >= spec.size.min_px && n <= spec.size.max_px)) return refuse('image_size_invalid', `Width and height are ${spec.size.min_px}–${spec.size.max_px} px.`)
      pn.setSize(wv, hv)
    }
    if (p.swap) pn.setSize(pn.sizeNow.height, pn.sizeNow.width)
    if (p.mp !== undefined && (p.format === undefined || p.format === 'custom')) {
      if (!(p.mp >= pn.mpRange.min && p.mp <= pn.mpRange.max)) return refuse('image_size_invalid', `Megapixels are ${pn.mpRange.min}–${pn.mpRange.max} at this aspect.`)
      pn.setMp(p.mp)
    }
    if (p.batch !== undefined) {
      if (!(Number.isInteger(p.batch) && p.batch >= spec.batch.min && p.batch <= spec.batch.max)) return refuse('image_size_invalid', `Batch is ${spec.batch.min}–${spec.batch.max}.`)
      pn.setRunSize({ batch: p.batch })
    }
    return { ok: true, applied: { ...p }, note: 'set size · ' + Object.keys(p).join(', ') }
  }
  return null
}

export { PANEL_SEED_MODES, panelBridgeAction, panelSnapshot }
