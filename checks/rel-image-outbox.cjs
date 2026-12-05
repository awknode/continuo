'use strict'
// Lane w21-rel IMG-210 (review codex2-architecture finding 1, probe_image_outbox.cjs): the Image edits outbox is
// work, not a preference. With the host storage full (every set throws) and the backend offline, the page must
// never say the edits are "kept on this computer", the History store must not count the version as handled, and
// the client must answer where the edits are. With working storage the old promise stands (kept + outbox).
// Runs the REAL modules (esbuild bundle of src/), only the host store, REST, React and the SDK atom are stand-ins.
// usage: node checks/rel-image-outbox.cjs [src dir]   (default: this checkout's desktop/film-suite/src; the gate passes
// plugin.js as argv[2], which is not a directory and so selects the default)
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const NM = require('../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
const ARG = process.argv[2] && fs.existsSync(process.argv[2]) && fs.statSync(process.argv[2]).isDirectory() ? process.argv[2] : null
const SRC = path.resolve(ARG || path.join(__dirname, '..', 'desktop', 'film-suite', 'src'))

// Only the host runtime is replaced at build time; the SDK, React and CodeMirror stay external and are
// answered by the sandbox's require (the import graph of the History store reaches far into the page).
const RUNTIME = 'export const rest = (...a) => globalThis.__rest(...a); export const store = { get: (k, f) => globalThis.__store.get(k, f), set: (k, v) => globalThis.__store.set(k, v), remove: k => globalThis.__store.remove(k) }; export const os = null; export const canRunAppAction = () => false; export const runAppAction = () => false; export const contribute = () => null'
const entry = `
export * as client from ${JSON.stringify(path.join(SRC, 'image/edits/image-edits-client.js').split(path.sep).join('/'))}
export * as hist from ${JSON.stringify(path.join(SRC, 'image/selection/sel-history-store.js').split(path.sep).join('/'))}
`
let code = null
const build = () => esbuild.build({
  stdin: { contents: entry, resolveDir: SRC, loader: 'js' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime', '@codemirror/*', '@lezer/*'], loader: { '.json': 'json' },
  plugins: [{ name: 'runtime', setup(b) {
    b.onResolve({ filter: /runtime\.js$/ }, a => (path.resolve(a.resolveDir, a.path).split(path.sep).join('/').endsWith('shared/api/runtime.js') ? { path: 'runtime', namespace: 'stub' } : undefined))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: RUNTIME, loader: 'js' }))
  } }]
}).then(r => { code = r.outputFiles[0].text })
const deep = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : deep()), apply: () => deep(), construct: () => deep() })
const atom = v => { const l = new Set(); return { get: () => v, set: n => { v = n; l.forEach(f => f(v)) }, listen: f => { l.add(f); return () => l.delete(f) } } }

// One fresh module world per scenario: storage mode 'full' (every set throws) or 'ok'; REST always offline.
function world(mode) {
  const mem = {}
  const timers = []
  const effects = []
  const refs = []
  let cursor = 0
  const ctx = {
    console, Date, Math, JSON, Promise, Map, Set, Array, Object, String, Number, Boolean, Error, Uint8Array, Uint32Array, TextEncoder, TextDecoder,
    CompressionStream: globalThis.CompressionStream, DecompressionStream: globalThis.DecompressionStream, Blob: globalThis.Blob, Response: globalThis.Response, btoa: globalThis.btoa, atob: globalThis.atob,
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null },
    __rest: async () => { throw new Error('Backend offline') },
    __store: { get: (k, f) => (k in mem ? mem[k] : f), set: (k, v) => { if (mode === 'full') throw new Error('QuotaExceededError: storage full'); mem[k] = v }, remove: k => { delete mem[k] } },
    __hooks: { useRef: v => { const i = cursor++; if (!refs[i]) refs[i] = { current: v }; return refs[i] }, useEffect: (f, deps) => { effects.push(f) } }
  }
  ctx.globalThis = ctx; ctx.window = ctx; ctx.document = deep(); ctx.navigator = {}; ctx.addEventListener = () => {}; ctx.removeEventListener = () => {}
  vm.createContext(ctx)
  const react = { createElement: () => null, Fragment: 'f', forwardRef: f => f, memo: f => f, createContext: v => ({ _v: v }), useContext: c => c && c._v,
    useRef: v => ctx.__hooks.useRef(v), useEffect: (f, d) => ctx.__hooks.useEffect(f, d), useState: v => [typeof v === 'function' ? v() : v, () => {}], useMemo: f => f(), useCallback: f => f, useLayoutEffect: () => {} }
  const req = name => name === 'react' ? { ...react, default: react } : name === 'react/jsx-runtime' ? { jsx: () => null, jsxs: () => null, Fragment: 'f' }
    : name === '@hermes/plugin-sdk' ? new Proxy({ atom, useValue: a => a.get() }, { get: (o, k) => (k in o ? o[k] : deep()) }) : deep()
  const module = { exports: {} }
  vm.runInContext('(function (require, module, exports) {' + code + '\n})', ctx)(req, module, module.exports)
  ctx.__mods = module.exports
  // Mount = run the hook once and every effect it registered (no cleanup: the picture stays open).
  const mount = args => { cursor = 0; effects.length = 0; ctx.__mods.hist.useImageEditsKeep(...args); for (const f of effects.splice(0)) f() }
  const fire = async () => { for (const t of timers.splice(0)) if (t.f) await t.f() }
  return { ctx, mem, mount, fire, timers, ...ctx.__mods }
}
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r)) }

const scope = 'film_owner:prj_' + 'a'.repeat(32), sha = 'b'.repeat(64)
const results = []
const step = (ok, text) => { results.push({ ok, text }); console.log((ok ? 'PASS ' : 'FAIL ') + text) }

build().then(async () => {
  // ---- 1. The review probe, unchanged: full storage + offline backend ----
  {
    const w = world('full')
    const ok = await w.client.editsSave(scope, sha, { develop: { exposure: 1 }, history: null })
    const issue = w.client.editsIssueOf(scope, sha), outbox = w.client.editsDebug().outbox
    const held = typeof w.client.editsHeld === 'function' ? w.client.editsHeld(scope, sha) : '(no editsHeld)'
    console.log('FULL_STORAGE_AND_OFFLINE_BACKEND ' + JSON.stringify({ save_returned: ok, outbox, issue, held }))
    step(ok === false && outbox.length === 0 && Boolean(issue) && !/kept/i.test(issue.text + ' ' + issue.title) && issue.kind === 'unsaved',
      'IMG-210 full storage + offline: nothing is kept anywhere and the line says so (never "kept"): ' + JSON.stringify(issue))
    step(held === 'unsaved', 'IMG-210 full storage + offline: the client answers where the edits are: unsaved (' + held + ')')
  }
  // ---- 2. Working storage + offline: the old promise stands (kept on this computer, one outbox entry) ----
  {
    const w = world('ok')
    const ok = await w.client.editsSave(scope, sha, { develop: { exposure: 1 }, history: null })
    const issue = w.client.editsIssueOf(scope, sha), outbox = w.client.editsDebug().outbox
    const held = typeof w.client.editsHeld === 'function' ? w.client.editsHeld(scope, sha) : '(no editsHeld)'
    step(ok === false && outbox.length === 1 && issue && issue.kind === 'offline' && issue.text === 'Not saved · kept on this computer' && held === 'kept',
      'IMG-210 storage ok + offline: the draft is in the outbox, the line says kept on this computer, held = kept ' + JSON.stringify({ outbox: outbox.length, issue: issue && issue.text, held }))
  }
  // ---- 3. History store: an unsaved version is not marked handled (keptVer stays behind ver) ----
  for (const mode of ['full', 'ok']) {
    const w = world(mode)
    const d = { key: 'doc1', w: 4, h: 4, hist: [{ label: 'Open picture', packed: null, dev: null }], at: 0, dev: null, mask: null, ver: 1 }
    w.ctx.__store.get = (k, f) => (k === 'filmSuite.image.editsMigrated' ? { at: 1 } : (k in w.mem ? w.mem[k] : f))
    w.mount([d, sha, scope, () => {}])
    await settle()
    assert.strictEqual(d.histState, 'ready', 'the picture opened (' + d.histState + ')')
    d.ver += 1 // a change (e.g. Exposure) after the open
    w.mount([d, sha, scope, () => {}])
    await w.fire(); await settle()
    const handled = d.keptVer === d.ver
    if (mode === 'full') step(!handled, 'IMG-210 History store, full storage + offline: the changed version stays dirty (keptVer ' + d.keptVer + ', ver ' + d.ver + ')')
    else step(handled, 'IMG-210 History store, storage ok + offline: the version kept on this computer counts as handled (keptVer ' + d.keptVer + ', ver ' + d.ver + ')')
    if (mode === 'full') {
      // The bridge asks where the edits are after a Hermes action (applied vs saved).
      const settled = typeof w.hist.editsSettle === 'function' ? await w.hist.editsSettle(scope) : '(no editsSettle)'
      step(settled && settled.saved === 'unsaved' && settled.sha === sha, 'IMG-210 bridge: editsSettle names the open picture\'s edits unsaved for the ack ' + JSON.stringify(settled))
    }
  }
  const failed = results.filter(r => !r.ok).length
  console.log(failed ? `w21-rel-image-outbox: ${failed} of ${results.length} FAILED` : `w21-rel-image-outbox: all ${results.length} passed`)
  process.exitCode = failed ? 1 : 0
}).catch(e => { console.error(e); process.exitCode = 1 })
