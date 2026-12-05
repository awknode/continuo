// Reusable fake hook dispatcher: re-renders a hook/component function with
// slot-ordered state, deps-aware memo/effects and explicit flushing.
function createDispatcher() {
  const slots = []
  const pending = []
  let cursor = 0
  let dirty = false
  const depsEqual = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const api = {
    slots,
    get dirty() { return dirty },
    useState(initial) {
      const i = cursor++
      if (!slots[i]) slots[i] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      const slot = slots[i]
      if (!slot.setter) slot.setter = next => { const v = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(v, slot.value)) { slot.value = v; dirty = true } }
      return [slot.value, slot.setter]
    },
    useReducer(reducer, initial) {
      const [v, set] = api.useState(initial)
      return [v, action => set(prev => reducer(prev, action))]
    },
    useRef(initial) {
      const i = cursor++
      if (!slots[i]) slots[i] = { kind: 'ref', value: { current: initial } }
      return slots[i].value
    },
    useMemo(factory, deps) {
      const i = cursor++
      const prev = slots[i]
      if (!prev || !deps || !depsEqual(prev.deps, deps)) slots[i] = { kind: 'memo', deps, value: factory() }
      return slots[i].value
    },
    useCallback(cb, deps) { return api.useMemo(() => cb, deps) },
    useEffect(effect, deps) {
      const i = cursor++
      const prev = slots[i]
      if (!prev || !deps || !depsEqual(prev.deps, deps)) {
        slots[i] = { kind: 'effect', deps, cleanup: prev && prev.cleanup }
        pending.push({ i, effect })
      }
    },
    useLayoutEffect(effect, deps) { return api.useEffect(effect, deps) },
    useContext(ctx) { return ctx && ctx._currentValue },
    useId() { const i = cursor++; if (!slots[i]) slots[i] = { kind: 'id', value: ':r' + i + ':' }; return slots[i].value },
    run(fn, ...args) {
      cursor = 0
      pending.length = 0
      dirty = false
      const out = fn(...args)
      for (const { i, effect } of pending.splice(0)) {
        if (typeof slots[i].cleanup === 'function') slots[i].cleanup()
        slots[i].cleanup = effect() || undefined
      }
      return out
    },
    unmount() {
      for (const s of slots) if (s && s.kind === 'effect' && typeof s.cleanup === 'function') { s.cleanup(); s.cleanup = undefined }
    }
  }
  return api
}
module.exports = { createDispatcher }
