// Lane w24-media (BCK-216 follow-up; the Media design study): a still that a clip was made from sits under its clip.
// Resolve keeps grabbed stills out of the Media Pool (the Gallery); Premiere pairs shot-01.png / shot-01.mp4 by name.
// The relation we hold is the file stem: a picture named <stem>.png beside a clip named <stem>.mp4 (the Sample film's
// drawn shots and their clips, a folder still and its render) is that clip's still. With Group takes on (the default)
// the still joins its clip's tile (a stills count on the clip, as a take's pictures stack); with it off the still
// follows its clip directly. Every item still counts in the footer and in Hermes' media.count, as a stacked take does.
const PICTURE_NAME = /^(.+)\.(png|jpe?g|webp|tiff?|bmp|exr|heic|avif)$/i
const CLIP_NAME = /^(.+)\.(mp4|mov|m4v|mkv|webm|avi|mxf)$/i

const nameOf = item => {
  if (!item) return ''
  const label = typeof item.label === 'string' ? item.label.trim() : ''
  if (label) return label
  return typeof item.path === 'string' ? item.path.split(/[\\/]/).pop() : ''
}
const stemOf = (item, re) => { const m = re.exec(nameOf(item)); return m ? m[1].toLowerCase() : '' }

/** ids of stills -> the id of their clip, among the given items (each clip takes at most its own stem's stills). */
function stillsOfClips(items) {
  const clips = new Map()
  for (const item of items) if (item && item.kind === 'video') { const s = stemOf(item, CLIP_NAME); if (s && !clips.has(s)) clips.set(s, item.id) }
  const out = new Map()
  if (!clips.size) return out
  for (const item of items) if (item && item.kind === 'image') { const s = stemOf(item, PICTURE_NAME); if (s && clips.has(s)) out.set(item.id, clips.get(s)) }
  return out
}

/** The order with every still moved directly after its clip (stable otherwise). */
function stillsUnderClips(items, map) {
  if (!map.size) return items
  const after = new Map()
  for (const item of items) if (map.has(item.id)) { const k = map.get(item.id); if (!after.has(k)) after.set(k, []); after.get(k).push(item) }
  const out = []
  for (const item of items) {
    if (map.has(item.id)) continue
    out.push(item)
    if (after.has(item.id)) out.push(...after.get(item.id))
  }
  return out
}

export { stillsOfClips, stillsUnderClips }
