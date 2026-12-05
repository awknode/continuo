// "Use as blockout" (VID-214): what the Video page's Reference clips hold after a hand-off. The prompt names one camera
// clip (<Video 1>), so References keeps exactly one Previz blockout, the new one, as Reference clip 1. An earlier
// blockout is known by the backend's list (the clips of the project's media/ whose sidecar says kind camera_reference),
// which holds after a restart and for a clip Hermes made, never by its file name. The artist's own clips stay after
// it in their order; one that no longer fits is named, never dropped silently.

const samePath = p => String(p || '').replace(/\\/g, '/').toLowerCase()
const fileName = p => String(p || '').split(/[\\/]/).pop()

/** `current`: the slot's paths; `clip`: the new blockout; `blockouts`: every blockout clip of media/ (the backend's
 *  camera_references); `max`: what the slot holds. Answers the new list, the artist's clips that left for lack of room
 *  and the sentence that says so ('' when none left). */
function blockoutClips(current, clip, blockouts, max) {
  const earlier = new Set([clip, ...(Array.isArray(blockouts) ? blockouts : [])].map(samePath))
  const own = (Array.isArray(current) ? current : []).filter(p => p && !earlier.has(samePath(p)))
  const room = Math.max(0, (Number(max) || 1) - 1)
  const pushedOut = own.slice(room)
  const note = pushedOut.length
    ? `Reference clips hold at most ${max}: ${pushedOut.map(fileName).join(' and ')} left References to make room for the blockout.`
    : ''
  return { clips: [clip, ...own.slice(0, room)], pushedOut, note }
}

export { blockoutClips, fileName }
