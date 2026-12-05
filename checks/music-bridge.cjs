'use strict'

// Shared runtime loader, deliberately colocated in this owned check. esbuild
// resolves the candidate module; the harness never reads or slices its text.
const assert = require('assert')
const path = require('path')
const builds = new Map()
function loadRuntime(target, context = {}) {
  const resolved = path.resolve(target)
  let code = builds.get(resolved)
  if (!code) {
    const esbuild = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'esbuild'))
    code = esbuild.buildSync({ entryPoints: [resolved], bundle: true, write: false,
      format: 'cjs', platform: 'node', external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'], logLevel: 'silent' }).outputFiles[0].text
    builds.set(resolved, code)
  }
  let hooks
  const stub = () => null
  const element = (type, props = {}, key) => {
    if (hooks) {
      for (const name of ['MusicWaveform', 'MusicOverview', 'GroupLabel', 'Slider']) {
        if (type === hooks[name] && context[name]) return context[name](props)
      }
    }
    const jsx = context.jsx || ((type, props, key) => ({ type, props: { ...props, ...(key === undefined ? {} : { key }) } }))
    return jsx(type, props, key)
  }
  // Preserve React's real forwardRef type contract when loading shared UI modules.
  // Hook dispatch remains fixture-owned; this adds no fake hook slots.
  const forwardRef = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'react')).forwardRef
  const react = { Fragment: 'fragment', createElement: element, memo: component => component, forwardRef,
    useState: (...args) => (context.useState || (v => [typeof v === 'function' ? v() : v, stub]))(...args),
    useRef: (...args) => (context.useRef || (v => ({ current: v })))(...args),
    useMemo: (...args) => (context.useMemo || (f => f()))(...args),
    useCallback: (...args) => (context.useCallback || (f => f))(...args),
    useEffect: (...args) => (context.useEffect || stub)(...args),
    useLayoutEffect: (...args) => (context.useEffect || stub)(...args) }
  const atom = initial => { let value = initial; const listeners = new Set(); return {
    get: () => value, set: next => { value = next; listeners.forEach(f => f(value)) },
    listen: f => { listeners.add(f); return () => listeners.delete(f) } } }
  const sdk = new Proxy({ atom, useValue: a => a.get(), useQuery: () => ({ data: null, isLoading: false, refetch: stub }),
    cn: (...parts) => parts.filter(Boolean).join(' '), icons: new Proxy({}, { get: () => stub }),
    host: { navigate: stub, notify: stub, notifyError: stub },
    ROUTES_AREA: 'routes', PALETTE_AREA: 'palette', SIDEBAR_NAV_AREA: 'sidebar.nav' }, {
    get: (object, name) => name in object ? object[name] : (...args) => (context[name] || stub)(...args)
  })
  const module = { exports: {} }
  const requireStub = name => {
    if (name === 'react') return react
    if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element }
    if (name === '@hermes/plugin-sdk') return sdk
    throw new Error('Unexpected runtime import: ' + name)
  }
  const environment = { window: {}, document: {}, setTimeout, clearTimeout, setInterval, clearInterval, ...context }
  // Candidate functions execute as module bindings with their real dependency
  // closures. Only host globals and SDK/React boundaries are stand-ins.
  new Function('require', 'module', 'exports', 'environment', 'with (environment) { ' + code + '\n }')(requireStub, module, module.exports, environment)
  hooks = module.exports.__filmSuiteTestHooks
  assert.ok(hooks, 'candidate must expose the runtime test seam')
  const registrations = []
  module.exports.default.register({ rest: context.rest || (() => Promise.resolve({})),
    storage: context.storage || { get: (key, fallback) => fallback, set: stub, remove: stub },
    registerMany: rows => registrations.push(...rows), register: row => registrations.push(row), on: () => stub })
  return { hooks, plugin: module.exports.default, registrations }
}
// Mount the shipped hook with deterministic state slots. Effects are opt-in;
// no provider, timer, installation, or network is involved in a fixture.
function mountWorkbench(target, props = {}, context = {}) {
  const slots = []; let cursor = 0; let wb
  const hooksContext = { ...context,
    useState: initial => {
      const i = cursor++
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial }
      return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next }]
    },
    useRef: initial => { const i = cursor++; if (!slots[i]) slots[i] = { value: { current: initial } }; return slots[i].value },
    useMemo: factory => factory(), useCallback: callback => callback, useEffect: () => {} }
  const runtime = loadRuntime(target, hooksContext)
  const render = () => { cursor = 0; wb = runtime.hooks.useShootWorkbench(props); return wb }
  render()
  return { ...runtime, render, get wb() { return wb }, slots }
}
module.exports = { loadRuntime, mountWorkbench }

if (require.main === module) {
  const target = process.argv[2]
  if (!target) { console.error('usage: node checks/music-bridge.cjs <target-plugin.js>'); process.exit(2) }
  const { hooks } = loadRuntime(target)
const snapshot = hooks.musicBridgeSnapshot({
  contextKey: 'no-project',
  contextEpoch: 'ctx_1',
  projectId: null,
  activeTab: 'music',
  surfaceVisible: true,
  trackName: 'song.mp3',
  trackSha256: 'a'.repeat(64),
  analysisStatus: 'ready',
  analysisAvailable: true,
  duration: 12.5,
  selection: { start: 1, end: 6 },
  transport: {
    status: 'ready_paused',
    ready: true,
    playing: false,
    logicalTransportTime: 1,
    mediaDuration: 12.5,
    errorCode: null
  },
  notice: { tone: 'info', text: 'Ready' }
})
assert.deepStrictEqual(snapshot.track, { selected: true, name: 'song.mp3', sha256: 'a'.repeat(64) })
assert.strictEqual(snapshot.transport.ready, true)
assert.strictEqual(snapshot.selection.end, 6)
assert.strictEqual(snapshot.schema, 'studio.music-ui-state/1')
console.log('music bridge contract: PASS')
}
