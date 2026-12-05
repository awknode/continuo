'use strict'
// The Video page's take strip and stage read a take as its Jobs row does: a waiting take "Waiting · 2 of 3" from its
// poll's place and the line's length ("Waiting · 2" without a length), a take whose cancel is not settled "Will be
// cancelled" (no place, no clock), and such a take has no Stop. The poll answer is applied by the real applyPayload of
// src/shoot/parts/use-shoot-jobs.js; the words come from the real fshTileLine / fshTakeLine / fshStateWord of
// src/shoot/takes/fsh-takes-limit.js, the gate from canCancelJob (bundled with esbuild, React and the SDK stubbed).
const assert = require('node:assert/strict')
const path = require('node:path')
const NM = require('../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
function load(files) {
  // One bundle for every module, so they share one module state (the catalog canCancelJob reads).
  const contents = files.map((f, i) => `export * as m${i} from ${JSON.stringify('./' + f)}`).join('\n')
  const code = esbuild.buildSync({ stdin: { contents, resolveDir: process.cwd(), loader: 'js' }, bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [NM],
    external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime', 'react-dom'], logLevel: 'silent' }).outputFiles[0].text
  const element = (type, props) => ({ type, props: props || {} })
  const sdk = { atom: v => ({ value: v, get: () => v, set: () => {}, listen: () => () => {} }), cn: (...x) => x.filter(Boolean).join(' '), useValue: a => (a ? a.value : null), relativeTime: () => '', useQuery: () => ({}),
    haptic: () => {}, host: { notify: () => {}, notifyError: () => {} } }
  const stub = new Proxy(sdk, { get: (t, k) => (k in t ? t[k] : k === '__esModule' ? false : () => null) })
  const react = { jsx: element, jsxs: element, Fragment: 'f', createElement: element, useState: v => [v, () => {}], useEffect: () => {}, useRef: () => ({}), useCallback: f => f, useMemo: f => f(), useLayoutEffect: () => {}, createContext: () => ({}), forwardRef: f => f, memo: f => f }
  react.default = react
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', code)(mod, mod.exports, id => (id === '@hermes/plugin-sdk' ? stub : id.startsWith('react') ? react : require(id)))
  return mod.exports
}
const loaded = load(['desktop/film-suite/src/shoot/takes/fsh-takes-limit.js', 'desktop/film-suite/src/shoot/parts/use-shoot-jobs.js', 'desktop/film-suite/src/shared/api/jobs/normalize-status.js', 'desktop/film-suite/src/catalog/descriptors.js'])
const T = loaded.m0, { useShootJobs } = loaded.m1, N = loaded.m2, D = loaded.m3
D.rememberGenerationCatalog([{ provider_id: 'comfyui-local', id: 'minimax-h3-t2v', capabilities: { cancel: true } }])

// The poll answer as the line route writes it (video_line_1.py _vq_receipt), applied by the page's own applyPayload.
let jobs = []
const ctx = { jobsRef: { current: jobs }, setJobs: fn => { jobs = typeof fn === 'function' ? fn(jobs) : fn; ctx.jobsRef.current = jobs }, approvedRoots: [], note: () => {}, activeProject: null }
const { applyPayload } = useShootJobs(ctx)
const entry = { key: '1700000000000-a', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', args: { prompt: 'harbour' } }
const apply = (id, details, extra = {}) => { applyPayload(id, { result: null, details: { id, provider_job_id: null, status: 'waiting', ...details }, reason_code: null, ...extra }, { entry }); return jobs.find(j => j.id === id) }
const take = job => ({ id: job.id, kind: 'job', job, label: 'Take 2' })
const wb = { catalog: [], heldByRun: false, outgoing: null, nextSlotMs: 0 }
const tile = job => T.fshTileLine(take(job), wb)
const stage = job => T.fshTakeLine(take(job), 1700000060000, wb, null)

const waiting = apply('studio:take-2', { position: 2, line_total: 3 })
assert.equal(tile(waiting), 'Waiting · 2 of 3')
assert.equal(stage(waiting), 'Waiting · 2 of 3')
assert.equal(tile(apply('studio:take-3', { position: 2 })), 'Waiting · 2') // no length known: the place alone
assert.equal(tile(apply('studio:take-4', { position: 3, line_total: 2 })), 'Waiting · 3') // a length below the place is none
assert.equal(N.canCancelJob(waiting), true, 'a waiting take keeps its Stop')
console.log('video strip waiting place of total: passed')

// VID-211: a take whose cancel is kept but not settled reads "Will be cancelled" on the strip and the stage, no Stop.
const pendingWait = apply('studio:take-5', { position: null }, { cancel_pending: true, reason_text: 'This take is still being started; the cancel is kept.' })
assert.equal(tile(pendingWait), 'Will be cancelled')
assert.equal(stage(pendingWait), 'Will be cancelled')
assert.equal(T.fshStateWord(take(pendingWait)), 'Will be cancelled')
assert.equal(N.canCancelJob(pendingWait), false, 'no Stop while the cancel is settled')
const pendingRun = apply('studio:take-6', { status: 'running', provider_job_id: 'p-6' }, { cancel_pending: true })
assert.equal(T.fshTakeState(take(pendingRun)), 'running')
assert.equal(tile(pendingRun), 'Will be cancelled')
assert.equal(stage(pendingRun), 'Will be cancelled') // no clock, no "usually" hint
assert.equal(N.canCancelJob(pendingRun), false)
// settled: the next poll carries no mark, and the take reads what it is
const settled = apply('studio:take-6', { status: 'cancelled', provider_job_id: 'p-6' }, { reason_code: 'cancelled' })
assert.equal(settled.cancelPending, false)
assert.equal(T.fshStateWord(take(settled)), 'Cancelled')
assert.equal(apply('studio:take-7', { position: 1, line_total: 1 }, { cancel_pending: 'yes' }).cancelPending, false) // only a true mark counts
console.log('video strip will be cancelled: passed')

// VID-211: the Video header's count beside the take name ("1 running · 4 waiting") counts no take whose cancel is not
// settled, as the frame bar and the tiles beside it do; the status bar's "Video · N" counts the same live work.
const live = (activeJobs, pending = [], outgoing = null) => T.fshLiveLine({ activeJobs, pending, outgoing })
const run1 = apply('studio:take-8', { status: 'running', provider_job_id: 'p-8' })
const wait2 = apply('studio:take-9', { position: 1, line_total: 2 }), wait3 = apply('studio:take-10', { position: 2, line_total: 2 })
assert.equal(live([run1, wait2, wait3]), '1 running · 2 waiting')
assert.equal(live([run1, pendingWait, wait2, wait3]), '1 running · 2 waiting', 'a waiting take that will be cancelled is not waiting')
assert.equal(live([pendingRun, wait2]), '1 waiting', 'a running take that will be cancelled is not running')
assert.equal(live([pendingWait], [{ key: 'q' }], { key: 'o' }), '1 running · 1 waiting') // the page's own sending and queued takes still count
assert.equal(live([pendingWait, pendingRun]), '')
assert.equal(T.fshLiveCount([run1, pendingWait, pendingRun, wait2], [{ key: 'q' }]), 3)
console.log('video header counts no take that will be cancelled: passed')

// VID-211: the bottom bar reads the jobs list (a row whose cancel is not settled carries cancel_pending, jobs_1.py); its
// running and waiting counts leave that row out, as the header and the tiles do. Real normalizeListedJob + jobsSummary.
const frame = load(['desktop/film-suite/src/page/jobs/film-suite-path.js', 'desktop/film-suite/src/page/frame/frame-bar.js'])
const listed = rows => rows.map(frame.m0.normalizeListedJob)
const row = (id, state, extra = {}) => ({ job_id: id, module: 'shoot', state, raw_state: state === 'queued' ? 'waiting' : state, label: id, ...extra })
const lineRows = [row('studio:r', 'running'), row('studio:w1', 'queued', { position: 1, line_total: 2 }), row('studio:w2', 'queued', { position: 2, line_total: 2 })]
const sumOf = rows => (s => ({ running: s.running, waiting: s.waiting }))(frame.m1.jobsSummary(listed(rows), 1700000000000))
assert.deepEqual(sumOf(lineRows), { running: 1, waiting: 2 })
assert.deepEqual(sumOf([...lineRows, row('studio:c', 'queued', { position: null, cancel_pending: true })]), { running: 1, waiting: 2 }, 'a listed take that will be cancelled is not waiting')
assert.deepEqual(sumOf([row('studio:c2', 'running', { cancel_pending: true }), lineRows[1]]), { running: 0, waiting: 1 }, 'nor running')
console.log('bottom bar counts no listed take that will be cancelled: passed')
