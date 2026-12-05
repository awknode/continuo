// Lane w12-o-shoot-cut item 5 (M-203): "Continue from this video" hands a FOREIGN clip (a file from Media / a folder)
// to Shoot. Only a catalog target of mode video_continuation WITHOUT a continuation_role takes any clip; a target with
// a role (Extend / Prepend / Bridge) continues the provider's own paired takes. Decided from catalog data only (no
// model names). When the chosen model has no such target the action is refused, never switched silently to another
// (paid / cloud) provider.
import { atom } from "@hermes/plugin-sdk";
import { currentGenerationCatalog, defaultGenerationTarget, providerDescriptor } from "./descriptors.js";

const LOCAL_CONTINUE_WHY = 'Local models continue their own takes'
const OTHER_CONTINUE_WHY = 'This model does not continue a clip'
// The model Shoot has chosen ({ providerId, targetId }), published by the one Shoot workbench; null = not mounted.
const $shootModelPick = atom(null)

function foreignContinuationTarget(catalog, providerId) {
  return (catalog || []).find(target => target && target.provider_id === providerId && target.mode === 'video_continuation' && !target.continuation_role) || null
}
// null when the chosen model continues a foreign clip; else the reason (title + Details of the disabled action).
function foreignContinuationBlock(catalog = currentGenerationCatalog(), providerId = null) {
  const list = catalog || []
  if (!list.length) return null
  const pick = providerId || (($shootModelPick.get() || {}).providerId) || ((defaultGenerationTarget(list) || {}).provider_id) || null
  if (!pick || foreignContinuationTarget(list, pick)) return null
  return providerDescriptor(pick, list).location === 'local' ? LOCAL_CONTINUE_WHY : OTHER_CONTINUE_WHY
}
export { $shootModelPick, LOCAL_CONTINUE_WHY, OTHER_CONTINUE_WHY, foreignContinuationBlock, foreignContinuationTarget };
