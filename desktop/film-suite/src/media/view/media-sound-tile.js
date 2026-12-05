// Media sound helpers (lane fs-msnd; the tile itself moved into the w36-media library grid): the kind / mark
// filter of the artist's folder files, and "open this sound in Audio".
import { openSoundInAudio } from "../../music/view/audio-open-request.js";
import { requestPage } from "../../page/page-request.js";
import { isSound, soundMarkItem } from "./media-sound.js";
// Opens Audio with the sound (the frame's one page handler, then the Audio view's picker commit).
const openSoundOnAudio = path => { if (openSoundInAudio(path)) requestPage('music') }

function fileMatches(file, view, marks) {
  const m = isSound(file) ? soundMarkItem(file, marks) : null
  if (view.mark === 'rejected') { if (!(m && m.rejected)) return false } else if (m && m.rejected) return false
  if (view.mark === 'kept' && !(m && m.kept)) return false
  return !view.kind || file.kind === view.kind
}

export { fileMatches, openSoundOnAudio }
