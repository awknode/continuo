// A picture dropped from outside Hermes onto a Video target (keyframes, Opening frame, a picture slot). The Hermes
// plugin SDK gives no location for a dropped file, so its bytes take the existing routes: imported like a picture
// dropped on Image (POST /projects/image-producer/import, it lands in Media › Imported), then staged for Video like
// "Use in Shoot" (POST /projects/image-producer/stage-opening-frame), which answers the confined path Video sends.
// Sounds and clips have no such route: the caller says so (DROP_NO_PATH).
import { importPicture } from "../../image/import/import-api.js";
import { stageOpeningFrame } from "../../image/components/fim-model-header.js";
import { imageOwnerScope } from "../../image/builder-model/status-poll-limit.js";
import { contextProject } from "../../project/context/request-context.js";
import { $mediaFeedStale } from "../../shared/api/state.js";
import { droppedPictures, setDropStager } from "../../shared/util/paths/drop-stage.js";

/** Picked pictures (paths from the open dialog) outside the project's folders: taken alone, their folder is not added. */
const stagePickedPictures = (paths, ownerScope) => stageDroppedPictures(paths, ownerScope, { picked: true })

/** Import and stage dropped pictures; resolves { paths, labels, error }. `ownerScope` defaults to the page's context. */
async function stageDroppedPictures(files, ownerScope = imageOwnerScope(contextProject()), { picked = false } = {}) {
  const paths = [], labels = {}
  let error = ''
  for (const file of files) {
    try {
      // picked: `file` is the path of one picture the artist chose in the open dialog (w41-safe2 VID-173).
      const picture = await importPicture(ownerScope, picked ? { path: file, picked: true } : { file })
      const staged = await stageOpeningFrame(ownerScope, picture.jobId)
      if (staged.error) { error = staged.error; continue }
      paths.push(staged.path)
      labels[staged.path] = (picked ? String(file).split(/[\/]/).pop() : file.name) || picture.label || ''
    } catch (failure) {
      error = String((failure && failure.message) || failure)
    }
  }
  if (paths.length) $mediaFeedStale.set($mediaFeedStale.get() + 1)
  return { paths, labels, error }
}

setDropStager(stageDroppedPictures)

export { droppedPictures, stageDroppedPictures, stagePickedPictures };
