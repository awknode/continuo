'use strict'
// Lane w47-r2 item 2 (cold review w47 rounds 4-5, H2 page binding). The trust boundary the owner decided: the page is
// the artist's own Continuo page and is trusted not to forge; the guarantee is that it sends the operation ids the
// Hermes tool allocated for an action ONLY when it executes that action, never for anything the artist starts.
//
// This check runs the real page modules (esbuild bundle of the sources; only the REST door shared/api/runtime.js, React
// and the SDK are stand-ins) in a node vm and drives the artist's own Generate, Edit and Vary and the bridge's Hermes
// Generate / Edit / Vary through the same functions the buttons and the bridge call. Every operation id the page sends is
// recorded with who started it. It asserts: the artist's submits never carry a Hermes id, also while a Hermes action is
// pending, after a reload with a pending action, and on the retry after a failed submit; and no Hermes id is sent twice.
// Run: node checks/r2-page-binding.cjs
const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const NM = require('../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
const ROOT = path.resolve(__dirname, '..')
const SRC = 'desktop/film-suite/src/image'

const ENTRY = `
export { useImageGeneration } from './${SRC}/workbench/parts/use-image-generation.js'
export { registerBridgeOperations } from './${SRC}/workbench/parts/bridge-operations.js'
export { VaryOneSetting } from './${SRC}/vary/vary-max-cells.js'
export { useImageGenerative } from './${SRC}/module/parts/use-image-generative.js'
`
// The REST door is the only seam: every request the page sends goes to the harness.
const RUNTIME = `export const rest = (...a) => globalThis.__rest(...a)
export const store = { get: (k, f) => f, set() {} }
export const contribute = () => null
export const canRunAppAction = () => false
export const runAppAction = () => false
export default {}`

async function bundle() {
  const stub = { name: 'rest-door', setup(b) { b.onLoad({ filter: /shared[\\/]api[\\/]runtime\.js$/ }, () => ({ contents: RUNTIME, loader: 'js' })) } }
  const out = await esbuild.build({ stdin: { contents: ENTRY, resolveDir: ROOT }, bundle: true, write: false, format: 'cjs', platform: 'neutral',
    logLevel: 'silent', plugins: [stub], external: ['react', 'react/jsx-runtime', '@hermes/plugin-sdk', 'three', '@codemirror/*'] })
  return new vm.Script(`(function (module, exports, require) {\n${out.outputFiles[0].text}\n})`, { filename: 'w47-r2-page.cjs' })
}

// Hook hosts: each surface keeps its own slots across render() calls; effects never run (no timers, no polling).
// React's functions delegate to the host that is rendering now. jsx records the props of every element it is given,
// so a button's own onClick can be pressed.
let current = null
function host() {
  const slots = [], pressed = []
  let cursor = 0
  const slot = init => { const i = cursor++; if (!(i in slots)) slots[i] = init(); return slots[i] }
  return {
    slot, elements: pressed,
    render(fn) { const was = current; current = this; cursor = 0; pressed.length = 0; try { return fn() } finally { current = was } }
  }
}
const react = {
  useState: init => { const v = current.slot(() => ({ v: typeof init === 'function' ? init() : init })); return [v.v, n => { v.v = typeof n === 'function' ? n(v.v) : n }] },
  useRef: init => current.slot(() => ({ current: init })),
  useCallback: f => f, useMemo: f => f(), useEffect: () => {}, useLayoutEffect: () => {},
  useReducer: (r, s) => [s, () => {}], useContext: c => c && c._currentValue, useId: () => 'id',
  memo: c => c, forwardRef: c => c, createContext: v => ({ _currentValue: v }), createElement: () => null, Fragment: 'fragment'
}
react.default = react
const jsx = (type, props) => { if (current && props) current.elements.push(props); return null }

const fn = () => null
// The SDK's state atoms as checks/lib/sandbox.cjs stands them in; every component is a plain element.
const atom = value => { const a = { value, subs: new Set(), get: () => a.value, set: v => { a.value = v; a.subs.forEach(f => f()) }, listen: f => { a.subs.add(f); return () => a.subs.delete(f) } }; return a }
const sdk = new Proxy({}, { get: (_, name) => name === 'atom' ? atom : name === 'useValue' ? a => (a ? a.value : null) : name === 'cn' ? (...a) => a.filter(Boolean).join(' ')
  : name === 'host' ? { navigate() {}, notify() {}, notifyError() {} } : name === 'haptic' ? () => {} : name === '__esModule' ? false : fn })

function page(script, sent) {
  const ctx = vm.createContext({ console, setTimeout: (f) => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, queueMicrotask,
    URL, URLSearchParams, TextEncoder, TextDecoder, structuredClone, AbortController, performance, atob, btoa, crypto: globalThis.crypto,
    Blob, Response, requestAnimationFrame: () => 0, window: {}, navigator: {}, indexedDB: undefined })
  ctx.globalThis = ctx
  const mod = { exports: {} }
  const req = name => name === 'react' ? react : name === 'react/jsx-runtime' ? { jsx, jsxs: jsx, Fragment: 'fragment' } : name === '@hermes/plugin-sdk' ? sdk : {}
  script.runInContext(ctx)(mod, mod.exports, req)
  ctx.__rest = async (url, opts) => sent.route(url, opts)
  return { ...mod.exports }
}

// The backend the page talks to: answers a submit or an edit, or fails it on demand; records every operation id.
function backend() {
  const log = []
  let failNext = 0, n = 0
  const job = () => 'imgjob_' + String(++n).padStart(32, '0')
  return {
    log,
    failOnce() { failNext += 1 },
    async route(url, opts) {
      const body = (opts && opts.body) || {}
      if (/\/(submit|workflow-submit)$/.test(url) || url === '/image/edit') {
        log.push({ url, op: body.operation_id, action: body.bridge_action_id || null, who: sentBy.who })
        if (failNext) { failNext -= 1; throw new Error('Failed to fetch') }
        if (url === '/image/edit') return { edit_id: 'edit_' + n, state: 'failed', variants: [] }
        return { image_producer_job_id: job(), state: 'failed', render_spec: body.render_spec }
      }
      if (url.startsWith('/image/edit/status')) return { state: 'failed', variants: [] }
      if (url.endsWith('/status')) return { state: 'failed' }
      return {}
    }
  }
}
const sentBy = { who: 'artist' }
const hermesIds = n => Array.from({ length: n }, () => 'imgop_' + require('node:crypto').randomBytes(16).toString('hex'))
const actId = () => 'act_' + require('node:crypto').randomBytes(16).toString('hex')

// -- the three surfaces, each driven the way its button / the bridge drives it ------------------------------------------
function generation(p) {
  const ref = v => ({ current: v })
  const ctx = {
    ownerScope: 'film_owner:scratch', busy: false, varyRunning: false, effectivePrompt: 'a red apple', imageTarget: null, specV2Off: true,
    renderSpec: { schema: 'v1', seed: 3, width: 1024, height: 1024, batch_size: 1, loras: [] }, imageBasis: null, job: null, picture: null,
    operationRef: ref(''), pictureJobRef: ref(''), pollRef: ref(null), runJobsRef: ref([]), runFollowRef: ref(''), runPollRef: ref(null), pictureRetryRef: ref({}),
    catalog: null, compiled: { prompt: '', segments: [] }, selections: {}, selectedLoraOptions: [], loraStrengths: {}, samplingByProfile: {}, sampling: {},
    seedAdvanced: null, seed: 3, profile: 'turbo', sizeNow: { width: 1024, height: 1024 }, fileChoices: {}, styles: [], keptJobs: {},
    advanceSeed() {}, setPrompt() {}, setBusy(v) { ctx.busy = v }, setIssue() {}, setKeptAs() {}, setOpened() {}, setOpenedPicture() {}, setPicture() {},
    stopRun() {}, setRunJobs() {}, setJob(v) { ctx.job = null }, setSpecV2Off() {}, reloadContexts: async () => {}, reveal() {}, inRoot: () => null
  }
  const h = host(); const hook = h.render(() => p.useImageGeneration(ctx))
  return {
    artist: () => hook.submitGeneration(undefined),
    hermes: action => hook.submitGeneration({ bridgeActionId: action })
  }
}

function edit(p) {
  const w = 4, ht = 4
  const doc = { w, h: ht, key: 'doc', ver: 1, mask: new Uint8Array(w * ht).fill(255) }
  const props = { doc, dev: {}, commit: () => true, gestureRef: { current: {} }, endBefore() {}, mode: 'generate', scope: 'film_owner:scratch',
    pictureJob: 'imgjob_' + 'f'.repeat(32), getPixels: () => new Uint8ClampedArray(w * ht * 4), selAny: true }
  const h = host(); const gen = () => h.render(() => p.useImageGenerative(props))
  return {
    artist: async () => gen().run({ operation: 'remove' }), // the Generate button: run() of the panel, as the artist set it
    hermes: async action => gen().run({ operation: 'remove', bridgeActionId: action })
  }
}

function vary(p) {
  const bridgeRef = { current: null }
  const props = { catalog: null, selectedLoraOptions: [], manualEdit: false, current: { seed: 1, profile: 'turbo' }, ownerScope: 'film_owner:scratch',
    buildVariant: () => ({ prompt: 'a red apple', render_spec: { seed: 1, width: 1024, height: 1024 } }), fetchPicture: async () => null, keepJob: async () => '',
    onOpen() {}, blocked: false, bridgeRef, keptJobs: {} }
  const h = host(); const render = () => h.render(() => p.VaryOneSetting(props))
  const settle = async () => { for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r)) }
  return {
    // The Run button's own onClick (data-testid vary-run): the strip's variable and values.
    artist: async () => { render(); const button = h.elements.find(e => e['data-testid'] === 'vary-run'); assert.ok(button, 'no Run button'); button.onClick(); await settle() },
    hermes: async (action, values) => { render(); const r = bridgeRef.current.start('cfg', values || [2, 6], action); assert.ok(r.runId, JSON.stringify(r)); await settle() }
  }
}

;(async () => {
  const script = await bundle()
  let steps = 0, failed = 0
  const step = async (name, body) => {
    try { await body(); steps += 1; console.log('ok    ' + name) } catch (error) { failed += 1; console.log('FAIL  ' + name + ': ' + String(error.message).split(String.fromCharCode(10))[0]) }
  }
  const fresh = () => { const sent = backend(); const p = page(script, sent); return { sent, p } }
  const asArtist = async f => { sentBy.who = 'artist'; return f() }
  const asHermes = async f => { sentBy.who = 'hermes'; try { return await f() } finally { sentBy.who = 'artist' } }
  const pane = (p, ids) => { const a = actId(); p.registerBridgeOperations(a, ids); return a }
  const noHermesIdFromArtist = (sent, ids) => {
    assert.ok(sent.log.some(r => r.who === 'artist'), 'the artist sent nothing: the step proves nothing')
    for (const row of sent.log.filter(r => r.who === 'artist')) assert.ok(!ids.includes(row.op), `the artist sent a Hermes id: ${JSON.stringify(row)}`)
  }
  const neverTwice = (sent, ids) => { for (const id of ids) assert.ok(sent.log.filter(r => r.op === id).length <= 1, `${id} sent twice: ${JSON.stringify(sent.log)}`) }

  await step('Generate: the artist\'s click while a Hermes action is pending sends its own id', async () => {
    const { sent, p } = fresh(); const g = generation(p); const ids = hermesIds(1); const a = pane(p, ids)
    await asArtist(g.artist); await asHermes(() => g.hermes(a)); await asArtist(g.artist)
    noHermesIdFromArtist(sent, ids); neverTwice(sent, ids)
    assert.deepEqual(sent.log.filter(r => r.who === 'hermes').map(r => r.op), ids, 'the Hermes Generate sent the id its action carried')
  })
  await step('Generate: after a failed Hermes submit the artist\'s next Generate does not reuse its id', async () => {
    const { sent, p } = fresh(); const g = generation(p); const ids = hermesIds(1); const a = pane(p, ids)
    sent.failOnce(); await asHermes(() => g.hermes(a)); await asArtist(g.artist); await asArtist(g.artist)
    noHermesIdFromArtist(sent, ids); neverTwice(sent, ids)
  })
  await step('Generate: the artist\'s retry after its own failed submit replays its own id, never a Hermes one', async () => {
    const { sent, p } = fresh(); const g = generation(p); const ids = hermesIds(1); const a = pane(p, ids)
    sent.failOnce(); await asArtist(g.artist); await asArtist(g.artist)
    const mine = sent.log.map(r => r.op); assert.equal(mine[0], mine[1], 'a retry replays the same intent'); assert.ok(!ids.includes(mine[0]))
    await asHermes(() => g.hermes(a)); await asArtist(g.artist)
    noHermesIdFromArtist(sent, ids); neverTwice(sent, ids)
  })
  await step('Generate: after a reload with a pending action the artist\'s click sends its own id', async () => {
    const before = fresh(); const ids = hermesIds(1); pane(before.p, ids)
    const { sent, p } = fresh(); const g = generation(p); pane(p, ids) // the reloaded page sees the pending action again
    await asArtist(g.artist); noHermesIdFromArtist(sent, ids)
  })
  await step('Edit: the artist\'s edit while a Hermes edit is pending, and after a failed one, sends its own id', async () => {
    const { sent, p } = fresh(); const e = edit(p); const ids = hermesIds(1); const a = pane(p, ids)
    await asArtist(e.artist); sent.failOnce(); await asHermes(() => e.hermes(a)); await asArtist(e.artist)
    noHermesIdFromArtist(sent, ids); neverTwice(sent, ids)
    assert.deepEqual(sent.log.filter(r => r.who === 'hermes').map(r => r.op), ids)
  })
  await step('Vary: the artist\'s own Vary run never sends the ids of a pending Hermes Vary; each Hermes cell id once', async () => {
    const { sent, p } = fresh(); const v = vary(p); const ids = hermesIds(2); const a = pane(p, ids)
    await asArtist(v.artist); await asHermes(() => v.hermes(a, [2, 6])); await asArtist(v.artist)
    await asHermes(() => v.hermes(a, [3, 7])) // a second run under the same action: the ids are spent
    noHermesIdFromArtist(sent, ids); neverTwice(sent, ids)
    assert.deepEqual(sent.log.filter(r => r.who === 'hermes').slice(0, 2).map(r => r.op), ids, 'each cell sent its own carried id, in order')
  })
  console.log(`w47-r2 page binding: ${steps} passed, ${failed} failed`)
  if (failed) process.exitCode = 1
})().catch(error => { console.error(error); process.exitCode = 1 })
