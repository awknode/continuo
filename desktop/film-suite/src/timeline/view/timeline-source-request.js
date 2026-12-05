// Source request from Media (board E5-A, lane w4-cutdel item 5): when Cut is the open page, a clip picked in
// the Media column or the library opens on the Cut viewer's Source side (IN / OUT, Insert / Append, as for
// Match frame). The Media side sets { ref, label } (the library lane, like $timelineCutRequest); the Cut module
// reads it, opens the clip and clears the atom. ref: a Shoot take (studio:...), an Image picture (imgjob_...)
// or a registered file (file:<sha256>); never a path.
import { atom } from "@hermes/plugin-sdk";

const $cutSourceRequest = atom(null)

/** The cut source kind of a ref ('take' | 'picture' | 'media'), or '' when the ref is not one. */
function sourceKindOf(ref) {
  if (typeof ref !== 'string') return ''
  if (/^studio:/.test(ref)) return 'take'
  if (/^imgjob_[0-9a-f]{32}$/.test(ref)) return 'picture'
  if (/^file:[0-9a-f]{64}$/.test(ref)) return 'media'
  return ''
}

// Lane w11-cut item 2 (M-100): a folder clip (a video or picture file of the project's approved folders, not yet
// registered) opened while Cut is the page goes to the Source side, not the lightbox: { path, label, still }. The Cut
// module registers it (footage/add, file:<sha256>) and opens it there. Sound files keep the lightbox (no picture).
// Returns true when the request was made (the caller then shows the Cut page instead of the lightbox).
function openFileInCut(file) {
  if (!file || typeof file.path !== 'string' || !file.path || (file.kind !== 'video' && file.kind !== 'image')) return false
  $cutSourceRequest.set({ path: file.path, label: String(file.label || file.name || '').slice(0, 80), still: file.kind === 'image', n: Date.now() })
  return true
}

export { $cutSourceRequest, openFileInCut, sourceKindOf }
