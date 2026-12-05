// Migrated declarations: original text and comments preserved.
import { MODES } from "../../shared/util/constants.js";


// The Shoot workbench: every piece of Shoot state, the catalog/health gates,
// the ONE submit drain loop and the ONE poll ticker. Exactly one instance runs
// per owning ShootPane ($shootOwner lease), whichever view renders it: the
// classic pane (ShootWorkspaceView) or the Film Suite canvas
// (FilmSuiteShootView) read the same returned object.
// A recorded request can be sent again only when it carries everything the
// submit path needs: a mode, the literal prompt and a frozen provider/target.
function shootEntryReplayable(entry) {
  return Boolean(
    entry && typeof entry === 'object' && MODES[entry.mode] &&
      // A continuation re-prepares its source clip against the current form;
      // that is not a replay of the recorded request.
      entry.mode !== 'video_continuation' && entry.args && typeof entry.args === 'object' &&
      typeof entry.args.prompt === 'string' && entry.args.prompt.trim() &&
      typeof entry.providerId === 'string' && entry.providerId && typeof entry.targetId === 'string' && entry.targetId
  )
}

export { shootEntryReplayable };
