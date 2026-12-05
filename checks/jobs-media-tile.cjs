'use strict'
// The Media column's running tile of a take whose cancel is not settled reads "Will be cancelled", the Jobs row's words:
// no clock, no progress bar, no "Waiting". A waiting or running take keeps its badge. Renders the real RunningTile of
// src/media/column/media-column.js (bundled with esbuild, React and the SDK stubbed) from rows normalised by the Jobs
// list's own normalizeListedJob, the one read both surfaces share.
const assert = require('node:assert/strict')
const path = require('node:path')
const NM = require('../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
function load(file) {
  const code = esbuild.buildSync({ entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [NM],
    external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime', 'react-dom'], logLevel: 'silent' }).outputFiles[0].text
  const element = (type, props) => ({ type, props: props || {} })
  const sdk = { atom: v => ({ value: v, get: () => v, set: () => {}, listen: () => () => {} }), cn: (...x) => x.filter(Boolean).join(' '), useValue: a => (a ? a.value : null), relativeTime: () => '', useQuery: () => ({}) }
  const stub = new Proxy(sdk, { get: (t, k) => (k in t ? t[k] : k === '__esModule' ? false : () => null) })
  const react = { jsx: element, jsxs: element, Fragment: 'f', createElement: element, useState: v => [v, () => {}], useEffect: () => {}, useRef: () => ({}), useCallback: f => f, useMemo: f => f(), useLayoutEffect: () => {}, createContext: () => ({}), forwardRef: f => f, memo: f => f }
  react.default = react
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', code)(mod, mod.exports, id => (id === '@hermes/plugin-sdk' ? stub : id.startsWith('react') ? react : require(id)))
  return mod.exports
}
const find = (node, test) => {
  if (Array.isArray(node)) return node.map(n => find(n, test)).find(Boolean) || null
  if (!node || typeof node !== 'object' || !node.props) return null
  if (test(node)) return node
  return find(node.props.children, test)
}
const text = node => (Array.isArray(node) ? node.map(text).join('') : !node || typeof node !== 'object' ? (typeof node === 'string' ? node : '') : text(node.props && node.props.children))
const { RunningTile } = load('desktop/film-suite/src/media/column/media-column.js')
const { normalizeListedJob } = load('desktop/film-suite/src/page/jobs/film-suite-path.js')
assert.equal(typeof RunningTile, 'function', 'media-column.js exports its running tile')
const tile = raw => { const job = normalizeListedJob(raw); return RunningTile({ job, jobs: [job], now: 100000, takeLabels: {}, showNames: false }) }
const badge = node => find(node, n => n.props['data-testid'] === 'media-col-run-word')
const glyph = node => find(node, n => n.props['data-testid'] === 'media-col-run-kind')
const bar = node => find(node, n => n.props.role === 'progressbar')
const waiting = { job_id: 'studio:take-3', module: 'shoot', state: 'queued', raw_state: 'waiting', label: 'harbour', position: 3, line_total: 12, created_at: 90 }
const running = { job_id: 'studio:take-4', module: 'shoot', state: 'running', raw_state: 'running', label: 'tram', started_at: 40 }

// The waiting and running tiles as before: "Waiting" without a bar, the clock with its bar.
assert.equal(text(badge(tile(waiting))), 'Waiting')
assert.equal(bar(tile(waiting)), null)
assert.equal(text(badge(tile(running))), '1:00')
assert.ok(glyph(tile(waiting)) && glyph(tile(running)), 'waiting and running tiles keep their kind glyph')
assert.ok(bar(tile(running)), 'a running take keeps its progress bar')
console.log('media tile waiting and running: passed')

// VID-211 on the Media column: waiting or already started, a take whose cancel is kept reads "Will be cancelled".
for (const raw of [waiting, running]) {
  const node = tile({ ...raw, cancel_pending: true, reason_text: 'This take is still being started; the cancel is kept.' })
  assert.equal(text(badge(node)), 'Will be cancelled', raw.state)
  assert.equal(bar(node), null, 'no progress bar for a take that will be cancelled')
  assert.equal(glyph(node), null, 'its words take the kind glyph\'s place, so they never sit over it')
  assert.equal(node.props['data-cancel-pending'], 'true')
  assert.match(String(node.props.title), /Will be cancelled/)
}
assert.equal(text(badge(tile({ ...waiting, cancel_pending: 'yes' }))), 'Waiting') // only a true mark counts
console.log('media tile will be cancelled: passed')
