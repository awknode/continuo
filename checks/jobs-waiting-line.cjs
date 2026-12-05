'use strict'
// A waiting take in the Jobs list reads its place and the length of the engine's line ("Waiting · 3 of 12"), both
// counted over the same takes; without a total it keeps "Waiting · 3". Renders the real row function of
// src/page/jobs/film-suite-path.js in a vm with stubbed imports (as checks/m5-publication.cjs does).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
let source = fs.readFileSync('desktop/film-suite/src/page/jobs/film-suite-path.js', 'utf8')
source = source.replace(/^import .*;\s*$/gm, '').replace(/^export .*;\s*$/gm, '')
const element = (type, props) => ({ type, props })
const words = { queued: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
const context = { Map, Number, String, Boolean, Array, Object, Date, Set, ID: 'test',
  useValue: () => ({}), $shootTakeLabels: {}, shootTakeOf: () => '',
  cn: (...xs) => xs.filter(Boolean).join(' '), jobState: job => ({ word: words[job.state] || 'Waiting', glyph: 'clock' }),
  elapsedClock: () => '0:01', relativeTime: () => '', jsx: element, jsxs: element, Spinner: () => null }
vm.createContext(context)
// The row's words come from the shared job vocabulary (src/shared/jobs/job-state.js, no imports): loaded as it is.
vm.runInContext(fs.readFileSync('desktop/film-suite/src/shared/jobs/job-state.js', 'utf8').replace(/^export .*$/gm, ''), context)
const { normalizeListedJob, FilmSuiteJobRow } = vm.runInContext(source + '\n({normalizeListedJob, FilmSuiteJobRow})', context)
function find(node, testid) {
  if (Array.isArray(node)) return node.map(n => find(n, testid)).find(Boolean) || null
  if (!node || typeof node !== 'object' || !node.props) return null
  if (node.props['data-testid'] === testid || node.props.className === testid) return node
  return find(node.props.children, testid)
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (!node || typeof node !== 'object') return String(node || '')
  return text(node.props && node.props.children)
}
const row = raw => FilmSuiteJobRow({ job: normalizeListedJob(raw), now: 10000, onCancel: () => {}, canStop: () => true })
const status = raw => text(find(row(raw), 'fsp-job-status'))
const waiting = { job_id: 'studio:take-3', module: 'shoot', state: 'queued', raw_state: 'waiting', label: 'harbour', position: 3 }

assert.equal(status({ ...waiting, line_total: 12 }), 'Waiting · 3 of 12')
assert.equal(status(waiting), 'Waiting · 3') // no total known: the place alone
assert.equal(status({ ...waiting, line_total: 2 }), 'Waiting · 3') // a total below the place is no total
assert.equal(status({ ...waiting, line_total: 'many' }), 'Waiting · 3')
assert.equal(status({ ...waiting, waiting_total: 12 }), 'Waiting · 3') // the scope's count is not the line's length
assert.ok(find(row({ ...waiting, line_total: 12 }), 'film-suite-job-cancel'), 'a waiting take keeps its Stop')
console.log('jobs waiting line: passed')

// VID-211: a take whose cancel is not settled reads "Will be cancelled": no place, no total, no Stop.
const pending = { ...waiting, line_total: 12, cancel_pending: true, reason_text: 'This take is still being started.' }
assert.equal(status(pending), 'Will be cancelled')
assert.equal(find(row(pending), 'film-suite-job-cancel'), null, 'no Stop while the cancel is settled')
const started = { job_id: 'studio:take-4', module: 'shoot', state: 'running', raw_state: 'running', label: 'tram', cancel_pending: true }
assert.equal(status(started), 'Will be cancelled')
assert.equal(find(row(started), 'film-suite-job-cancel'), null)
assert.equal(status({ ...started, state: 'cancelled', raw_state: 'cancelled' }), 'Cancelled') // settled: the mark is gone
assert.equal(status({ ...waiting, cancel_pending: 'yes' }), 'Waiting · 3') // only a true mark counts
console.log('jobs will be cancelled: passed')
