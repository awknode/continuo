// Catalog descriptors are the only authority for current model presentation.
let currentCatalog = []

function rememberGenerationCatalog(catalog) {
  currentCatalog = Array.isArray(catalog) ? catalog : []
  return currentCatalog
}
function providerDescriptor(providerId, catalog = currentCatalog) {
  return (catalog || []).find(target => target.provider_id === providerId)?.provider_descriptor || {}
}
function targetDescriptor(providerId, targetId, catalog = currentCatalog) {
  return (catalog || []).find(target => target.provider_id === providerId && target.id === targetId) || null
}
function targetForMode(catalog, providerId, mode) {
  return (catalog || []).find(target => target.provider_id === providerId && target.mode === mode) || null
}
function controlSummary(control, value) {
  if (!control?.summary_format || value === undefined || value === null || value === '' || value === false) return ''
  let text = control.option_labels?.[String(value)] || String(value)
  if (control.summary_strip_annotation) text = text.replace(/ \(.*\)$/, '')
  return control.summary_format.replaceAll('{value}', text).replaceAll('{label}', control.label || control.id)
}
const currentGenerationCatalog = () => currentCatalog
// Lane w11-video item 1 (M-18): the default model is local, never paid/cloud. The first target of a provider whose
// catalog location is local, its Frames target first (the first Mode of the board, E10); null when there is none.
function defaultGenerationTarget(catalog = currentCatalog, blocked = () => false) {
  const local = (catalog || []).filter(target => target && providerDescriptor(target.provider_id, catalog).location === 'local' && !blocked(target))
  return local.find(target => target.mode === 'keyframes_to_video' && !target.continuation_role) || local[0] || null
}
export { defaultGenerationTarget, currentGenerationCatalog, rememberGenerationCatalog, providerDescriptor, targetDescriptor, targetForMode, controlSummary };
