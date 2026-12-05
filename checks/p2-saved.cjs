'use strict'
// Lane w47-p2 item 4: a Video state saved by 1.1.x (tests/fixtures/saved-video-1.1.x.json: the page's own
// pending list and the take in flight, queueSchemaVersion 2) loads in 1.2.0 without a version bump: the REAL
// migrateQueue keeps them sendable (not held), and the REAL drain sends each once, in saved order (the take in flight
// first), into /submit as normal takes while the first one runs; the saved list is empty afterwards.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const root = path.join(__dirname, '..', 'desktop/film-suite/src')
const load = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/^import .*;\s*$/gm, '').replace(/^export \{.*\};?\s*$/gm, '').replace('export function useShootSubmission', 'function useShootSubmission')
;(async () => {
  const effects = [], sent = [], jobs = []
  const box = { Date, Math, String, Number, Array, Boolean, Object, RegExp, Error, Set, Map,
    outcomeFor: () => 'accepted', useCallback: fn => fn, useEffect: fn => effects.push(fn),
    // The backend's shared line: the first take runs, every later one comes back waiting with its place.
    rest: async (url, opts) => { sent.push({ url, body: opts.body }); const n = sent.length
      return { details: n === 1 ? { id: 'studio:' + n, status: 'queued', provider_job_id: 'p1' } : { id: 'studio:' + n, status: 'waiting', position: n - 1, provider_job_id: null } } },
    generationSubmissionContract: () => 'studio_versioned', buildGenerationPayload: e => ({ prompt: e.args.prompt, client_request_id: e.clientRequestId, retry: e.providerBusyRetry }),
    continuationSubmissionHash: () => null, haptic: () => {}, generationHealthRetryPending: () => false }
  vm.createContext(box)
  const migration = load('catalog/legacy-state-migration.js')
  const versionOf = Number(/const QUEUE_SCHEMA_VERSION = (\d+)/.exec(migration)[1])
  assert.equal(versionOf, 2, 'QUEUE_SCHEMA_VERSION stays 2 (1.1.x states are not held for review)')
  const migrate = vm.runInContext(migration + '\nmigrateQueue', box)
  const hook = vm.runInContext(load('shoot/parts/use-shoot-submission.js') + '\nuseShootSubmission', box)
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tests', 'fixtures', 'saved-video-1.1.x.json'), 'utf8'))
  const migrated = migrate(saved)
  assert.equal(migrated.upgraded, false)
  assert.equal(migrated.heldQueue.length, 0, 'nothing is held for review')
  assert.equal(migrated.outgoing, null)
  assert.deepEqual(JSON.parse(JSON.stringify(migrated.pending.map(e => e.clientRequestId))), ['w47p2-saved-0001', 'w47p2-saved-0002', 'w47p2-saved-0003'])
  // heldByRun turns true once the first take runs: the drain must not wait for it (the backend line does).
  const ctx = { pending: Array.from(migrated.pending), heldQueue: migrated.heldQueue, heldByRun: false, sending: { current: false }, submitting: false, migrationHold: false,
    healthRetryUntilRef: { current: 0 }, lastSubmitAt: 0, submitIntervalMs: 0, lastPolled: { current: new Map() }, now: Date.now(),
    setOutgoing() {}, setPending(value) { ctx.pending = typeof value === 'function' ? value(ctx.pending) : value }, setSubmitting(value) { ctx.submitting = value }, setLastSubmitAt(value) { ctx.lastSubmitAt = value },
    applyPayload(id, payload) { jobs.push({ id, status: payload.details.status, position: payload.details.position }); ctx.heldByRun = true } }
  for (let i = 0; i < 8; i++) { effects.length = 0; hook(ctx); effects.forEach(effect => effect()); await new Promise(r => setTimeout(r, 10)) }
  assert.deepEqual(sent.map(s => s.url), ['/submit', '/submit', '/submit'], 'each saved take is sent once')
  assert.deepEqual(sent.map(s => s.body.client_request_id), ['w47p2-saved-0001', 'w47p2-saved-0002', 'w47p2-saved-0003'], 'saved order, same request ids')
  assert.ok(sent.every(s => s.body.retry === undefined), 'no page-only field rides into the request')
  assert.deepEqual(jobs.map(j => j.status + ':' + (j.position || '')), ['queued:', 'waiting:1', 'waiting:2'])
  assert.equal(ctx.pending.length, 0, 'the saved list is empty afterwards')
  console.log('w47-p2 saved 1.1.x Video state: passed')
})().catch(error => { console.error(error); process.exitCode = 1 })
