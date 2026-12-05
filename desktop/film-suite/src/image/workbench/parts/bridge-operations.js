// Lane w47-q4 item 1 (w45-s23 High 3): Hermes authorship bound to the exact operations.
// When the Hermes tool hands this pane an action that makes jobs, the backend has already allocated one operation id
// per operation (one per Vary cell, one per edit or palette Generate) and stored them with its author grant; the action
// carries them as `operation_ids`. The bridge registers them here under the action id; every submit that names that
// action takes the next one, in order, so exactly those operations are Hermes'. A submit with no id left (or an action
// from a backend without ids) makes its own id, as a click does: the backend counts it as the artist's.
const BRIDGE_OPS = new Map()
const BRIDGE_OPS_MAX = 64
const OP_RE = /^imgop_[0-9a-f]{32}$/

/** Remember the ids an action carried (called once per action, before it runs). */
function registerBridgeOperations(actionId, ids) {
  if (typeof actionId !== 'string' || !actionId || !Array.isArray(ids)) return
  const list = ids.filter(id => typeof id === 'string' && OP_RE.test(id))
  if (!list.length) return
  BRIDGE_OPS.set(actionId, list.slice())
  while (BRIDGE_OPS.size > BRIDGE_OPS_MAX) BRIDGE_OPS.delete(BRIDGE_OPS.keys().next().value)
}

/** The operation id for one submit: the action's next pre-allocated id, else `fresh()` (a click's own id). */
function bridgeOperationId(actionId, fresh) {
  const list = typeof actionId === 'string' && actionId ? BRIDGE_OPS.get(actionId) : null
  if (list && list.length) {
    const id = list.shift()
    if (!list.length) BRIDGE_OPS.delete(actionId)
    return id
  }
  return fresh()
}

export { bridgeOperationId, registerBridgeOperations }
