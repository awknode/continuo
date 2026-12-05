// Stale marker for generative layers (Lightroom "Update AI edits": an AI edit whose input changed is
// marked outdated and can be updated). A generative layer records `src`, a fingerprint of the input
// it was generated from: the Original (its published picture job, immutable bytes) and every visible
// generative layer below it (edit + variant, immutable published pixels). That identity is exactly
// the pixels below; develop is excluded (it applies above the layers), and a cutout below only
// changes alpha, never the colours the model sees. Pure: no DOM, no React.

const FNV_OFFSET = 0x811c9dc5, FNV_PRIME = 0x01000193

/** FNV-1a 32-bit of a string's UTF-16 code units, as 8 hex digits. */
export function fnv32(text) {
  let h = FNV_OFFSET
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, FNV_PRIME) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

/** The visible generative layers below layer `id` (all of them for a new layer, id 0), bottom first. */
export function lowerOf(layers, id = 0) {
  const at = id ? layers.findIndex(l => l.id === id) : -1
  return layers.slice(0, at < 0 ? layers.length : at).filter(l => l.on && l.op !== 'cutout' && l.edit)
}

/** The fingerprint of what a layer is generated from: the Original's job and the layers below. */
export const layerSrc = (pictureJob, lower) => fnv32(`${pictureJob || ''}|${lower.map(l => `${l.edit}|${l.variant}`).join(',')}`)

/** True when the input below a generative layer changed since it was generated. */
export const layerStale = (layers, l, pictureJob) => l.op !== 'cutout' && Boolean(l.src) && layerSrc(pictureJob, lowerOf(layers, l.id)) !== l.src
