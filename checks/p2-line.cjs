'use strict'
// Lane w47-p2 item 1 (red check of w47-m5): the REAL drain sends Generate to /submit while a take runs (no hold).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const source = fs.readFileSync(path.join(__dirname, '../desktop/film-suite/src/shoot/parts/use-shoot-submission.js'), 'utf8')
  .replace(/^import .*;\s*$/gm, '').replace('export function useShootSubmission', 'function useShootSubmission')
;(async () => {
  const requests = [], effects = []
  const sandbox = { Date, Math, String, Number, Array, Boolean, Object, RegExp, Error, Set,
    useCallback: fn => fn, useEffect: fn => effects.push(fn),
    rest: async (url, opts) => { requests.push({ url, body: opts.body }); return { details: { id: 'studio:waiting', status: 'waiting', position: 1, provider_job_id: null } } },
    generationSubmissionContract: () => 'studio_versioned', buildGenerationPayload: entry => ({ prompt: entry.args.prompt }),
    continuationSubmissionHash: () => null, haptic: () => {}, generationHealthRetryPending: () => false }
  vm.createContext(sandbox)
  const hook = vm.runInContext(source + '\nuseShootSubmission', sandbox)
  const entry = { key: 'legacy1', args: { prompt: 'one' } }
  const ctx = { pending: [entry], heldQueue: [], heldByRun: true, sending: { current: false }, submitting: false,
    healthRetryUntilRef: { current: 0 }, lastSubmitAt: 0, submitIntervalMs: 0,
    setOutgoing() {}, setPending() {}, setSubmitting() {}, setLastSubmitAt() {}, applyPayload() {}, lastPolled: { current: new Map() } }
  hook(ctx); effects.forEach(effect => effect())
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(requests.length, 1, 'waiting work is submitted even while a take runs')
  assert.equal(requests[0].url, '/submit')
  assert.equal(requests[0].body.prompt, 'one')
  console.log('w47-p2 line drain: passed')
})().catch(error => { console.error(error); process.exitCode = 1 })
