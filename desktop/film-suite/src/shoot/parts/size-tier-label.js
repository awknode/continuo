// Lane p12-vid (VID-005): the video size options by their official names [PL docs.comfy.org minimax-h3]: Draft ~0.4 MP,
// Native 0.98 MP (the official adapt_canvas, ComfyUI comfy_extras/nodes_minimax_h3.py:54-67: 1344x768 at 16:9). The
// catalog may still carry the saved values 0.5 / 1.0, which the backend reads as Draft / Native (h3_conditioning.size_tier).
const SIZE_TIER_WORDS = { '0.4': 'Draft · 0.4 MP', '0.5': 'Draft · 0.4 MP', '0.98': 'Native · 0.98 MP', '1': 'Native · 0.98 MP' }
const SIZE_TIER_SHORT = { '0.4': 'Draft', '0.5': 'Draft', '0.98': 'Native', '1': 'Native' }

/** True when a megapixels control offers only the Draft / Native size tiers (official or saved legacy values). */
function isSizeTierControl(control) {
  const options = control && control.id === 'megapixels' && Array.isArray(control.options) ? control.options : []
  return options.length > 0 && options.every(o => Object.prototype.hasOwnProperty.call(SIZE_TIER_WORDS, String(Number(o))))
}

/** The option text: "Draft · 0.4 MP" / "Native · 0.98 MP" for the size tiers, else the fallback. */
function sizeTierText(control, option, fallback, short = false) {
  if (!isSizeTierControl(control)) return fallback
  const key = String(Number(option))
  return (short ? SIZE_TIER_SHORT : SIZE_TIER_WORDS)[key] || fallback
}

export { sizeTierText, isSizeTierControl }
