// Lane w30-fix3 item 1 (P1 VID-168): keyframe pictures of a catalog target are sent from their folders. A folder not yet
// approved is added when the artist acts (a picture placed on the track, Generate), never when the page opens (Resolve /
// Premiere change a project's media folders only on the artist's action). Pictures staged from Image stay in the app
// cache, which the backend reads without a folder (catalogKeyframeFolders leaves them out).
import { catalogKeyframeFolders } from "../../catalog/targets/catalog-keyframes.js";
import { basename } from "../../shared/util/paths/is-url.js";
import { useRef, useState } from "../../shared/util/react.js";

function useKeyframeFolders(wb) {
  const kfFolders = wb.keyframesControl ? catalogKeyframeFolders(wb.keyframes, wb.approvedRoots) : []
  const [kfAdding, setKfAdding] = useState(false)
  const kfGenerate = useRef(false)
  const addKeyframeFolders = async folders => {
    if (!folders.length) return true
    setKfAdding(true)
    try {
      const ok = await wb.commitApprovedRoots([...wb.approvedRoots, ...folders], { audit: () => folders.forEach(root => wb.recordMediaAudit('added', root)) })
      if (ok) wb.note(`Added the folder ${basename(folders[0]) || folders[0]}${folders.length > 1 ? ` and ${folders.length - 1} more` : ''} to your folders so Video can send the keyframes.`)
      return ok
    } finally { setKfAdding(false) }
  }
  const setKeyframesByHand = next => {
    wb.setKeyframes(next)
    if (typeof next !== 'function' && wb.keyframesControl) void addKeyframeFolders(catalogKeyframeFolders(next, wb.approvedRoots))
  }
  return { kfFolders, kfAdding, kfGenerate, addKeyframeFolders, setKeyframesByHand }
}

export { useKeyframeFolders };
