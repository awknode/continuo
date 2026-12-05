'use strict'

// Behaviour check: continuation derivation provenance. The pure helpers
// (submission hash, prepare plan, parent advancement, owned prepare
// lifecycle) run through __filmSuiteTestHooks; the Shoot wiring (selection
// applied on top of a parent, probe -> prepare -> submit order, edit/target
// invalidation of an in-flight prepare, per-target drafts, playback prepare)
// is proven on the mounted pane in Chromium with a fake rest. No source text
// is read, so the check is target-agnostic.

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { hooks } = importCandidate(target)
const {
  continuationSubmissionHash,
  continuationPreparePlan,
  continuationParentAfterPrepare,
  invalidateContinuationPrepare,
  invalidateContinuationEdit,
  executeOwnedContinuationPrepare,
  prepareOwnedContinuationForEnqueue
} = hooks

assert.strictEqual(continuationSubmissionHash({ mode: 'text_to_video', args: {} }), null)
assert.strictEqual(
  continuationSubmissionHash({ mode: 'video_continuation', args: { input_video: 'https://example.com/clip.mp4' } }),
  null
)
assert.strictEqual(
  continuationSubmissionHash({
    mode: 'video_continuation',
    args: { input_video: 'C:\\cache\\verified.mp4' },
    parent: { prepared_sha256: 'a'.repeat(64) }
  }),
  'a'.repeat(64)
)
assert.throws(
  () => continuationSubmissionHash({ mode: 'video_continuation', args: { input_video: 'C:\\cache\\missing.mp4' } }),
  /byte-verified/
)
assert.throws(
  () =>
    continuationSubmissionHash({
      mode: 'video_continuation',
      args: { input_video: 'C:\\cache\\malformed.mp4' },
      parent: { prepared_sha256: 'not-a-hash' }
    }),
  /byte-verified/
)

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function ownedOptions(state, pending, events, busyName = 'busy') {
  const key = { source: state.source, gateEpoch: state.gateEpoch, editEpoch: state.editEpoch }
  return {
    key,
    isCurrent: current =>
      current.source === state.source &&
      current.gateEpoch === state.gateEpoch &&
      current.editEpoch === state.editEpoch,
    setBusy: value => events.push(`${busyName}:${value}`),
    request: () => pending.promise,
    onFulfilled: value => events.push(`fulfilled:${value}`),
    onRejected: error => events.push(`rejected:${error.message}`)
  }
}

async function testOwnedPrepareLifecycle() {
  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const pending = deferred()
    const events = []
    const running = executeOwnedContinuationPrepare(owner, ownedOptions(state, pending, events))
    assert.deepStrictEqual(events, ['busy:true'])
    pending.resolve('ok')
    assert.strictEqual((await running).status, 'fulfilled')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false', 'fulfilled:ok'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const pending = deferred()
    const events = []
    const running = executeOwnedContinuationPrepare(owner, ownedOptions(state, pending, events))
    pending.reject(new Error('owned failure'))
    assert.strictEqual((await running).status, 'rejected')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false', 'rejected:owned failure'])
  }

  for (const staleBy of ['source', 'gate', 'edit']) {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const pending = deferred()
    const events = []
    const running = executeOwnedContinuationPrepare(owner, ownedOptions(state, pending, events))
    if (staleBy === 'source') state.source = 'B'
    else if (staleBy === 'gate') state.gateEpoch = 2
    else state.editEpoch = 2
    pending.resolve('stale')
    assert.strictEqual((await running).status, 'stale')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false'])
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const pending = deferred()
    const events = []
    const running = executeOwnedContinuationPrepare(owner, ownedOptions(state, pending, events))
    invalidateContinuationPrepare(owner)
    invalidateContinuationPrepare(owner)
    pending.reject(new Error('late same-source draft failure'))
    assert.strictEqual((await running).status, 'stale')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false'])
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const first = deferred()
    const second = deferred()
    const events = []
    const firstRun = executeOwnedContinuationPrepare(owner, ownedOptions(state, first, events, 'quick'))
    const secondRun = executeOwnedContinuationPrepare(owner, ownedOptions(state, second, events, 'selected'))
    first.reject(new Error('late first failure'))
    assert.strictEqual((await firstRun).status, 'stale')
    assert.deepStrictEqual(events, ['quick:true', 'quick:false', 'selected:true'])
    second.resolve('second')
    assert.strictEqual((await secondRun).status, 'fulfilled')
    assert.deepStrictEqual(events, [
      'quick:true',
      'quick:false',
      'selected:true',
      'selected:false',
      'fulfilled:second'
    ])
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 1 }
    const pending = deferred()
    const events = []
    const options = ownedOptions(state, pending, events)
    options.onFulfilled = value => {
      invalidateContinuationPrepare(owner)
      events.push(`commit:${value}`)
    }
    const running = executeOwnedContinuationPrepare(owner, options)
    pending.resolve('prepared')
    assert.strictEqual((await running).status, 'fulfilled')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false', 'commit:prepared'])
  }

  {
    const owner = { current: null }
    const editEpoch = { current: 4 }
    const pending = deferred()
    const events = []
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const running = executeOwnedContinuationPrepare(owner, ownedOptions(state, pending, events))
    assert.strictEqual(invalidateContinuationEdit(owner, editEpoch), 5)
    assert.strictEqual(editEpoch.current, 5)
    pending.resolve('late range result')
    assert.strictEqual((await running).status, 'stale')
    assert.deepStrictEqual(events, ['busy:true', 'busy:false'])
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const probe = deferred()
    const events = []
    let prepares = 0
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: () => probe.promise,
      onProbed: issue => events.push(`probed:${issue.duration}`),
      prepare: async entry => {
        prepares += 1
        return { ...entry, prepared: true }
      },
      onFulfilled: value => events.push(`queued:${value.entry.args.input_video}`),
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    state.source = 'B'
    probe.resolve({ duration: 5, bytes: 10 })
    assert.strictEqual((await running).status, 'stale')
    assert.strictEqual(prepares, 0)
    assert.deepStrictEqual(events, ['submit:true', 'submit:false'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const prepareStarted = deferred()
    const prepared = deferred()
    const events = []
    let prepares = 0
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: async () => ({ duration: 5, bytes: 10 }),
      onProbed: issue => events.push(`probed:${issue.duration}`),
      prepare: () => {
        prepares += 1
        prepareStarted.resolve()
        return prepared.promise
      },
      onFulfilled: () => events.push('queued'),
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    await prepareStarted.promise
    state.source = 'B'
    prepared.resolve({ args: { input_video: 'prepared-A' } })
    assert.strictEqual((await running).status, 'stale')
    assert.strictEqual(prepares, 1)
    assert.deepStrictEqual(events, ['submit:true', 'probed:5', 'submit:false'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const events = []
    let prepares = 0
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: async () => {
        throw new Error('probe failed')
      },
      prepare: async entry => {
        prepares += 1
        return entry
      },
      onFulfilled: () => events.push('queued'),
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    assert.strictEqual((await running).status, 'rejected')
    assert.strictEqual(prepares, 0)
    assert.deepStrictEqual(events, ['submit:true', 'submit:false', 'error:probe failed'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const editEpoch = { current: 4 }
    const state = { source: 'A', gateEpoch: 1 }
    const probe = deferred()
    const events = []
    let prepares = 0
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state, editEpoch: editEpoch.current },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === editEpoch.current,
      setBusy: value => events.push(`submit:${value}`),
      probe: () => probe.promise,
      onProbed: () => events.push('probed'),
      prepare: async entry => {
        prepares += 1
        return entry
      },
      onFulfilled: () => events.push('queued'),
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    assert.strictEqual(invalidateContinuationEdit(owner, editEpoch), 5)
    probe.resolve({ duration: 5, bytes: 10 })
    assert.strictEqual((await running).status, 'stale')
    assert.strictEqual(prepares, 0)
    assert.deepStrictEqual(events, ['submit:true', 'submit:false'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const prepareStarted = deferred()
    const prepared = deferred()
    const events = []
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: async () => ({ duration: 5, bytes: 10 }),
      onProbed: () => events.push('probed'),
      prepare: () => {
        prepareStarted.resolve()
        return prepared.promise
      },
      onFulfilled: () => events.push('queued'),
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    await prepareStarted.promise
    state.gateEpoch = 2
    prepared.resolve({ args: { input_video: 'prepared-A' } })
    assert.strictEqual((await running).status, 'stale')
    assert.deepStrictEqual(events, ['submit:true', 'probed', 'submit:false'])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const submitProbe = deferred()
    const selectedPrepare = deferred()
    const events = []
    let submitPrepares = 0
    const submitRun = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: () => submitProbe.promise,
      prepare: async entry => {
        submitPrepares += 1
        return entry
      },
      onFulfilled: () => events.push('submit:queued'),
      onRejected: error => events.push(`submit:error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    const selectedRun = executeOwnedContinuationPrepare(
      owner,
      ownedOptions(state, selectedPrepare, events, 'selected')
    )
    submitProbe.resolve({ duration: 5, bytes: 10 })
    assert.strictEqual((await submitRun).status, 'stale')
    assert.strictEqual(submitPrepares, 0)
    assert.deepStrictEqual(events, ['submit:true', 'submit:false', 'selected:true'])
    selectedPrepare.resolve('selected-result')
    assert.strictEqual((await selectedRun).status, 'fulfilled')
    assert.deepStrictEqual(events, [
      'submit:true',
      'submit:false',
      'selected:true',
      'selected:false',
      'fulfilled:selected-result'
    ])
    assert.strictEqual(owner.current, null)
  }

  {
    const owner = { current: null }
    const state = { source: 'A', gateEpoch: 1, editEpoch: 4 }
    const events = []
    const running = prepareOwnedContinuationForEnqueue(owner, {
      entry: { mode: 'video_continuation', args: { input_video: 'A' } },
      key: { ...state },
      isCurrent: current =>
        current.source === state.source &&
        current.gateEpoch === state.gateEpoch &&
        current.editEpoch === state.editEpoch,
      setBusy: value => events.push(`submit:${value}`),
      probe: async () => ({ duration: 16, bytes: 60 }),
      onProbed: issue => events.push(`probed:${issue.path}:${issue.duration}:${issue.bytes}:${issue.exceedsLimits}`),
      prepare: async entry => ({ ...entry, args: { input_video: 'prepared-A' } }),
      onFulfilled: value => {
        assert.deepStrictEqual(JSON.parse(JSON.stringify(value.issue)), {
          path: 'A',
          duration: 16,
          bytes: 60,
          exceedsLimits: true
        })
        assert.strictEqual(owner.current, null)
        events.push(`queued:${value.entry.args.input_video}:${value.issue.duration}`)
      },
      onRejected: error => events.push(`error:${error.message}`),
      maxDuration: 15,
      maxBytes: 50
    })
    assert.strictEqual((await running).status, 'fulfilled')
    assert.deepStrictEqual(events, ['submit:true', 'probed:A:16:60:true', 'submit:false', 'queued:prepared-A:16'])
    assert.strictEqual(owner.current, null)
  }
}
const firstTrim = { start: 0, end: 1, inFrame: 0, outFrame: 23, in_frame: 0, out_frame: 23 }
const secondTrim = { start: 0.25, end: 0.75, inFrame: 6, outFrame: 17, in_frame: 6, out_frame: 17 }
const parent = {
  method: 'continuation',
  source_path: 'C:\\media\\original.mp4',
  prepared_path: 'C:\\cache\\first.mp4',
  prepared_sha256: 'f'.repeat(64),
  prepared_frame_count: 24,
  trim: firstTrim,
  job_id: 'root-job',
  file_sha256: 'stale-file-hash',
  unrelated: 'must-not-flatten'
}

const changed = continuationPreparePlan({
  mode: 'video_continuation',
  args: { input_video: 'C:\\cache\\first.mp4' },
  parent,
  continuation_selection: secondTrim
})
assert.strictEqual(changed.source, 'C:\\cache\\first.mp4')
assert.deepStrictEqual(JSON.parse(JSON.stringify(changed.trim)), secondTrim)
assert.strictEqual(changed.alreadyPrepared, false)

const wholePrepared = continuationPreparePlan({
  mode: 'video_continuation',
  args: { input_video: 'C:\\cache\\first.mp4' },
  parent,
  continuation_selection: firstTrim
})
assert.strictEqual(wholePrepared.alreadyPrepared, true)

const unverifiedPrepared = continuationPreparePlan({
  mode: 'video_continuation',
  args: { input_video: 'C:\\cache\\unverified.mp4' },
  parent: {
    method: 'continuation',
    prepared_path: 'C:\\cache\\unverified.mp4',
    prepared_frame_count: 24,
    trim: firstTrim
  },
  continuation_selection: firstTrim
})
assert.strictEqual(unverifiedPrepared.alreadyPrepared, false)

const unchanged = continuationPreparePlan({
  mode: 'video_continuation',
  args: { input_video: 'C:\\cache\\first.mp4' },
  parent
})
assert.deepStrictEqual(JSON.parse(JSON.stringify(unchanged.trim)), firstTrim)
assert.strictEqual(unchanged.alreadyPrepared, true)

const derivations = [
  {
    of: 'a'.repeat(64),
    op: 'prepare',
    params: { start: 0, end: 1, in_frame: 0, out_frame: 23, fps: 24, frame_accurate: true }
  },
  {
    of: 'b'.repeat(64),
    op: 'prepare',
    params: { start: 0.25, end: 0.75, in_frame: 6, out_frame: 17, fps: 24, frame_accurate: true }
  }
]
const advanced = continuationParentAfterPrepare(
  parent,
  'C:\\cache\\first.mp4',
  'C:\\cache\\second.mp4',
  secondTrim,
  { root_job_id: 'root-job', prepared_sha256: 'second-hash', frame_count: 12, derivations }
)
assert.deepStrictEqual(JSON.parse(JSON.stringify(advanced)), {
  method: 'continuation',
  job_id: 'root-job',
  source_path: 'C:\\cache\\first.mp4',
  prepared_path: 'C:\\cache\\second.mp4',
  prepared_sha256: 'second-hash',
  prepared_frame_count: 12,
  trim: secondTrim,
  derivations
})
assert.strictEqual(parent.prepared_path, 'C:\\cache\\first.mp4')
assert.strictEqual(parent.trim, firstTrim)
assert.strictEqual(advanced.file_sha256, undefined)
assert.strictEqual(advanced.unrelated, undefined)

// ---- mounted Shoot wiring --------------------------------------------------
const SHA_PARENT = 'f'.repeat(64)
const SHA_PREP = 'b'.repeat(64)
const seedParent = {
  method: 'continuation',
  source_path: 'C:\\clips\\orig.mp4',
  prepared_path: 'C:\\clips\\a.mp4',
  prepared_sha256: SHA_PARENT,
  prepared_frame_count: 240,
  trim: { start: 0, end: 10, inFrame: 0, outFrame: 239, in_frame: 0, out_frame: 239 },
  job_id: 'root-job'
}
const seed = { console: { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', queueSchemaVersion: 2, mode: 'video_continuation', video: 'C:\\clips\\a.mp4', parent: seedParent, prompt: 'go on', outputFolder: 'C:\\clips' } }
const continuationRest = new Function('url', 'opts', `
  const S = window.__state
  const b = (opts && opts.body) || {}
  if (url === '/media/probe') return S.probe || { fps: 24, frame_count: 240, duration: 10, bytes: 1000 }
  if (url === '/media/prepare') {
    const payload = { prepared_path: 'C:\\\\cache\\\\prep-' + b.in_frame + '.mp4', prepared_sha256: '${SHA_PREP}', frame_count: b.out_frame - b.in_frame + 1, duration: 5, bytes: 500, root_job_id: 'root-job', derivations: [{ of: '${SHA_PARENT}', op: 'prepare', params: {} }], in_frame: b.in_frame, out_frame: b.out_frame, fps: 24 }
    if (S.holdPrepare) return new Promise(res => { (S.prepares = S.prepares || []).push(() => res(payload)) })
    return payload
  }
  if (url === '/submit') return { error: 'Request Moderated' }
`)
const media = m => m.sentRequests().then(rs => rs.filter(r => /^\/(media\/(probe|prepare)|submit)$/.test(r.url)).map(r => ({ url: r.url, body: r.body })))
const generate = m => m.page.getByRole('button', { name: /^Generate/ }).first().click()
const nudgeIn = async m => { await m.page.locator('[role="slider"][aria-label="In frame"]').focus(); await m.page.keyboard.press('ArrowRight') }
async function mountContinuation(check, label, body) {
  const m = await mount(target, { classic: true, seed, rest: continuationRest })
  try {
    await enterShoot(m)
    await m.page.waitForSelector('[role="slider"][aria-label="Out frame"]', { timeout: 10000 })
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="Out frame"]').getAttribute('aria-valuenow') === '239')
    await body(m)
    await check(`${label}: no runtime errors`, () => assert.deepEqual(m.errors, []))
  } finally { await m.close() }
}

async function mountedWiring(check) {
  await mountContinuation(check, 'unchanged selection', async m => {
    await generate(m)
    await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
    await check('an unchanged selection of a byte-verified parent submits without re-preparing', async () => {
      const reqs = await media(m)
      assert.ok(!reqs.some(r => r.url === '/media/prepare'))
      const submit = reqs.find(r => r.url === '/submit').body
      assert.equal(submit.args.input_video, 'C:\\clips\\a.mp4')
      assert.equal(submit.input_media_sha256, SHA_PARENT, 'submit carries the verified prepared hash')
      assert.ok(Array.isArray(submit.approved_roots))
    })
    await check('enqueue probes the exact trimmed source before submitting', async () => {
      const reqs = await media(m)
      const lastProbe = reqs.map(r => r.url).lastIndexOf('/media/probe')
      assert.ok(lastProbe >= 0 && lastProbe < reqs.findIndex(r => r.url === '/submit'))
      assert.equal(reqs[lastProbe].body.path, 'C:\\clips\\a.mp4')
    })
  })

  await mountContinuation(check, 'changed selection', async m => {
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '1')
    await generate(m)
    await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'), null, { timeout: 10000 })
    const reqs = await media(m)
    await check('a changed selection on top of a parent is applied (selection is not dropped when a parent exists)', () => {
      const prepare = reqs.find(r => r.url === '/media/prepare')
      assert.ok(prepare, 'the new range is prepared')
      assert.equal(prepare.body.src, 'C:\\clips\\a.mp4')
      assert.equal(prepare.body.in_frame, 1)
      assert.equal(prepare.body.out_frame, 239)
    })
    await check('order is probe -> prepare -> submit, and submit uses the prepared file and its hash', () => {
      const order = reqs.map(r => r.url)
      const probe = order.lastIndexOf('/media/probe', order.indexOf('/media/prepare'))
      assert.ok(probe >= 0 && probe < order.indexOf('/media/prepare') && order.indexOf('/media/prepare') < order.indexOf('/submit'))
      const submit = reqs.find(r => r.url === '/submit').body
      assert.equal(submit.args.input_video, 'C:\\cache\\prep-1.mp4')
      assert.equal(submit.input_media_sha256, SHA_PREP)
    })
  })

  await mountContinuation(check, 'edit during prepare', async m => {
    await m.page.evaluate(() => { window.__state.holdPrepare = true })
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '1')
    await generate(m)
    await m.page.waitForFunction(() => (window.__state.prepares || []).length === 1, null, { timeout: 10000 })
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '2')
    await m.page.evaluate(() => window.__state.prepares[0]())
    await m.page.waitForTimeout(1500)
    await check('a range edit during an enqueue prepare makes its late result stale: nothing is queued or submitted', async () => {
      assert.ok(!(await media(m)).some(r => r.url === '/submit'))
      const s = (await m.storage()).console
      assert.deepEqual(s.pending || [], [])
      assert.ok(!s.outgoing)
    })
  })

  await mountContinuation(check, 'target change during prepare', async m => {
    await m.page.evaluate(() => { window.__state.holdPrepare = true })
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '1')
    await generate(m)
    await m.page.waitForFunction(() => (window.__state.prepares || []).length === 1, null, { timeout: 10000 })
    await m.page.locator('select[data-select="flux3-managed"]').selectOption('comfyui-local')
    await m.page.waitForFunction(() => window.__storage.console && window.__storage.console.selectedProviderId === 'comfyui-local', null, { timeout: 10000 })
    await m.page.evaluate(() => window.__state.prepares[0]())
    await m.page.waitForTimeout(1500)
    await check('a target change during an enqueue prepare makes its late result stale', async () => {
      assert.ok(!(await media(m)).some(r => r.url === '/submit'))
      assert.deepEqual((await m.storage()).console.pending || [], [])
    })
    await check('switching back restores the FLUX draft: source, parent and selection', async () => {
      await m.page.locator('select[data-select="comfyui-local"]').selectOption('flux3-managed')
      await m.page.waitForSelector('[role="slider"][aria-label="In frame"]', { timeout: 10000 })
      assert.match(await m.renderedText(), /a\.mp4/)
      await m.page.evaluate(() => { window.__state.holdPrepare = false })
      await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="Out frame"]').getAttribute('aria-valuenow') === '239')
      await generate(m)
      await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'), null, { timeout: 10000 })
      const submit = (await media(m)).find(r => r.url === '/submit').body
      assert.equal(submit.input_media_sha256, SHA_PARENT, 'the parent survived the target round-trip')
    })
  })

  await mountContinuation(check, 'playback', async m => {
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '1')
    await m.page.getByRole('button', { name: 'Play selected range', exact: true }).click()
    await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/media/prepare'), null, { timeout: 10000 })
    await check('Play selected range prepares exactly the selected frames and never submits', async () => {
      const prepare = (await media(m)).find(r => r.url === '/media/prepare').body
      assert.equal(prepare.in_frame, 1)
      assert.equal(prepare.out_frame, 239)
      await m.page.waitForTimeout(800)
      assert.ok(!(await media(m)).some(r => r.url === '/submit'))
      assert.deepEqual((await m.storage()).console.pending || [], [])
    })
  })

  await mountContinuation(check, 'prepare selected', async m => {
    await nudgeIn(m)
    await m.page.waitForFunction(() => document.querySelector('[role="slider"][aria-label="In frame"]').getAttribute('aria-valuenow') === '1')
    await m.page.getByRole('button', { name: 'Prepare selected range', exact: true }).click()
    await m.page.waitForFunction(() => /prep-1\.mp4/.test(document.body.innerText), null, { timeout: 10000 })
    await check('Prepare selected range adopts the prepared file and advances the parent', async () => {
      await m.page.waitForFunction(() => window.__storage.console && window.__storage.console.video === 'C:\\cache\\prep-1.mp4', null, { timeout: 10000 })
      const s = (await m.storage()).console
      assert.equal(s.video, 'C:\\cache\\prep-1.mp4')
      assert.equal(s.parent.prepared_path, 'C:\\cache\\prep-1.mp4')
      assert.equal(s.parent.prepared_sha256, SHA_PREP)
      assert.equal(s.parent.source_path, 'C:\\clips\\a.mp4')
      assert.equal(s.parent.job_id, 'root-job')
    })
  })
}

void runSuite('continuation derivation provenance', async check => {
  await check('owned prepare lifecycle and helper contracts', () => testOwnedPrepareLifecycle())
  await mountedWiring(check)
})
