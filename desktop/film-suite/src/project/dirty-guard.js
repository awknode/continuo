// Migrated declarations: original text and comments preserved.


// Music dirty-transition guard slot. The owning Shoot context selector
// (ShootPane) never touches timing drafts directly: ShootWorkspace registers
// one mount-bound guard here, and requestShootContextChange consults it before
// mutating identity. Unmount clears the slot so no stale guard survives.
let shootDirtyTransitionGuard = null
function registerShootDirtyGuard(guard) {
  shootDirtyTransitionGuard = typeof guard === 'function' ? guard : null
}
function unregisterShootDirtyGuard(guard) {
  if (shootDirtyTransitionGuard === guard) shootDirtyTransitionGuard = null
}

export { registerShootDirtyGuard, shootDirtyTransitionGuard, unregisterShootDirtyGuard };
