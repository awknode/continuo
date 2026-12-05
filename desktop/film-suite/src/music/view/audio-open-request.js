// Lane p5d-med item 5 (AUD-057, REV-50): a sound of the project's folders opens in Audio from Media (double-click,
// Enter, the column menu's "Open in Audio", a drop on Audio, Hermes media_select while Audio is open). The Media side
// sets { path, n }; the Audio view takes it through the SAME commit its "Choose track…" picker uses
// (commitMusicTrackSelection: folder approval first, then the selection; the dirty-timing guard first) and clears it.
import { atom } from "@hermes/plugin-sdk";
import { $shootMediaFolders } from "../../shared/api/state.js";

const $audioOpenRequest = atom(null)
const SOUND_FILE_RE = /\.(wav|mp3|flac|opus|ogg|oga|m4a|aac)$/i
// The drag type a folder sound carries onto Audio (the same JSON as the cut's footage drag: { path, audio: true }).
const SOUND_DRAG = 'application/x-fs-footage'

/** Ask Audio to open one sound file; returns false when it is not a sound file path. */
function openSoundInAudio(path) {
  if (typeof path !== 'string' || !path || !SOUND_FILE_RE.test(path)) return false
  $audioOpenRequest.set({ path, n: Date.now() })
  return true
}

// Lane w36-audio item 2: a generated sound (a music or voice take, a Results tile) is opened as its file: the folder
// listing names the take a file belongs to (/media/list take_id, from the take's recipe sidecar). '' when not listed.
function takeSoundPath(studioJobId) {
  if (typeof studioJobId !== 'string' || !studioJobId) return ''
  const folders = $shootMediaFolders.get()
  const assets = folders && Array.isArray(folders.assets) ? folders.assets : []
  const hit = assets.find(a => a && a.kind === 'audio' && a.take_id === studioJobId && typeof a.path === 'string' && SOUND_FILE_RE.test(a.path))
  return hit ? hit.path : ''
}

/** Ask Audio to open one generated sound (a take id) as its file; false when its file is not listed. */
function openTakeInAudio(studioJobId) {
  return openSoundInAudio(takeSoundPath(studioJobId))
}

/** The sound path a drop on Audio carries, or ''. */
function droppedSoundPath(dataTransfer) {
  if (!dataTransfer || typeof dataTransfer.getData !== 'function') return ''
  try {
    const source = JSON.parse(dataTransfer.getData(SOUND_DRAG) || 'null')
    return source && source.audio && typeof source.path === 'string' && SOUND_FILE_RE.test(source.path) ? source.path : ''
  } catch { return '' }
}

export { $audioOpenRequest, SOUND_DRAG, SOUND_FILE_RE, droppedSoundPath, openSoundInAudio, openTakeInAudio, takeSoundPath }
