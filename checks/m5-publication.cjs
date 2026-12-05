'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
let source = fs.readFileSync('desktop/film-suite/src/page/jobs/film-suite-path.js', 'utf8')
source = source.replace(/^import .*;\s*$/gm, '').replace(/^export .*;\s*$/gm, '')
const element = (type, props) => ({ type, props })
const context = { Map, Number, String, Boolean, Array, Object, Date, Set, ID: 'test',
  useValue: () => ({}), $shootTakeLabels: {}, shootTakeOf: () => '',
  cn: (...xs) => xs.filter(Boolean).join(' '), jobState: () => ({word: 'Running', glyph: 'spinner'}),
  elapsedClock: () => '0:01', relativeTime: () => '', jsx: element, jsxs: element, Spinner: () => null }
vm.createContext(context)
const { normalizeListedJob, FilmSuiteJobRow } = vm.runInContext(source + '\n({normalizeListedJob, FilmSuiteJobRow})', context)
function text(node) {
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (!node || typeof node !== 'object') return String(node || '')
  return text(node.props && node.props.children)
}
function render(raw) { return text(FilmSuiteJobRow({job: normalizeListedJob(raw), now: 10000})) }
const base = {job_id: 'picture-1', module: 'image', state: 'done', raw_state: 'ingested', label: 'a picture'}
assert.match(render({...base, collect_error: 'TimeoutError', collect_code: 'publication-overdue'}), /Still saving into Media/) // w47-q4: the row names its code
assert.doesNotMatch(render(base), /Still saving into Media/)
assert.doesNotMatch(render({...base, module: 'shoot', collect_error: 'TimeoutError'}), /Still saving into Media/)
assert.doesNotMatch(render({...base, collect_error: 'ValueError'}), /Still saving into Media/)
console.log('publication row: passed')
