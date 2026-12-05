// What used to be the bottom Recent strip is now the G1 Media column (media/column/media-column.js,
// lane w2-shell). Two page atoms stay here, shared by Image and the column:
// - $recentCurrent: the job id of the picture on the Image stage ('' when Image is not on
//   screen); the column marks that tile (aria-current) and scrolls it into view.
// - $recentOpenPicture: { run } while Image is on screen; the column's "Import…" on Image runs
//   it (the same native picker as "Open picture…" in the command list).
import { atom } from "@hermes/plugin-sdk";

const $recentCurrent = atom('')
const $recentOpenPicture = atom(null)

export { $recentCurrent, $recentOpenPicture };
