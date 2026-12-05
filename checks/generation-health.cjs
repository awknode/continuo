'use strict'
// Execute exported helpers from the COMPLETE candidate module, plus mounted flow.
const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */
const { hooks } = importCandidate(process.argv[2])
const tests=[]
const check=(label,action)=>tests.push({label,action})
const loadFunction=name=>{assert.equal(typeof hooks[name],'function',`missing exported hook: ${name}`);return hooks[name]}
const loadFunctions=(names,result)=>{names.forEach(loadFunction);return loadFunction(result)}
check('health request targets the selected provider and workflow', () => {
  const request = loadFunction('generationHealthRequest')
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(request('comfyui-local', 'minimax-h3-t2v'))),
    {
      path: '/generation/health',
      options: {
        method: 'POST',
        body: {
          provider_id: 'comfyui-local',
          target_id: 'minimax-h3-t2v'
        }
      }
    }
  )
})

check('Generate stays blocked until static health is ready', () => {
  const blocks = loadFunctions(
    ['generationHealthMatches', 'generationHealthBlocks'],
    'generationHealthBlocks'
  )
  assert.strictEqual(blocks(null, 'comfyui-local', 'minimax-h3-t2v'), true)
  assert.strictEqual(
    blocks(
      { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'unverified_runtime' },
      'comfyui-local',
      'minimax-h3-t2v'
    ),
    true
  )
  assert.strictEqual(
    blocks(
      { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'unreachable' },
      'comfyui-local',
      'minimax-h3-t2v'
    ),
    true
  )
  assert.strictEqual(
    blocks(
      { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'ready_static' },
      'comfyui-local',
      'minimax-h3-t2v'
    ),
    false
  )
  assert.strictEqual(
    blocks(
      { provider_id: 'flux3-managed', target_id: 'text-to-video', state: 'ready_static' },
      'comfyui-local',
      'minimax-h3-t2v'
    ),
    true,
    'a ready result for the previous target must not unlock the new target'
  )
})

check('stale health cannot paint a ready label or green dot', () => {
  const label = loadFunctions(
    ['generationHealthMatches', 'generationHealthReasonLabel', 'generationHealthLabel'],
    'generationHealthLabel'
  )
  const tone = loadFunctions(
    ['generationHealthMatches', 'generationHealthTone'],
    'generationHealthTone'
  )
  const stale = { provider_id: 'flux3-managed', target_id: 'text-to-video', state: 'ready_static' }
  assert.strictEqual(
    label(stale, true, 'comfyui-local', 'minimax-h3-t2v'),
    'Checking…'
  )
  assert.strictEqual(tone(stale, 'comfyui-local', 'minimax-h3-t2v'), 'muted')
})

check('health labels stay finite and never render raw backend prose', () => {
  const label = loadFunctions(
    ['generationHealthMatches', 'generationHealthReasonLabel', 'generationHealthLabel'],
    'generationHealthLabel'
  )
  const current = {
    provider_id: 'comfyui-local',
    target_id: 'minimax-h3-t2v',
    state: 'misconfigured',
    reason_code: 'raw vendor path C:\\secret'
  }
  assert.strictEqual(
    label(current, true, 'comfyui-local', 'minimax-h3-t2v'),
    'Check unavailable'
  )
})

check('enqueue revalidates latest selection and health after async preparation', () => {
  const blocks = loadFunctions(
    ['generationHealthMatches', 'generationHealthBlocks', 'entryGenerationBlocked'],
    'entryGenerationBlocked'
  )
  const entry = { providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }
  const ready = {
    providerId: 'comfyui-local',
    targetId: 'minimax-h3-t2v',
    health: { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'ready_static' }
  }
  assert.strictEqual(blocks(entry, ready), false)
  assert.strictEqual(blocks(entry, { ...ready, targetId: 'another-target' }), true)
  assert.strictEqual(blocks(entry, { ...ready, health: { ...ready.health, state: 'unreachable' } }), true)
})

check('deferred continuation blocks a ready-nonready-ready health ABA', async () => {
  const guardedPrepare = loadFunctions(
    [
      'releaseOwnedContinuationPrepare',
      'executeOwnedContinuationPrepare',
      'prepareOwnedContinuationForEnqueue'
    ],
    'prepareOwnedContinuationForEnqueue'
  )
  const writeGate = loadFunction('writeGenerationGate')
  const entry = { providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }
  const gateRef = {
    current: {
      providerId: 'comfyui-local',
      targetId: 'minimax-h3-t2v',
      health: { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'ready_static' },
      epoch: 1
    }
  }
  const ownerRef = { current: null }
  let resolveProbe
  const deferred = new Promise(resolve => {
    resolveProbe = resolve
  })
  const startEpoch = gateRef.current.epoch
  let prepares = 0
  let fulfilled = 0
  let rejected = 0
  const pending = guardedPrepare(ownerRef, {
    entry,
    key: { source: 'A', gateEpoch: startEpoch, editEpoch: 1 },
    isCurrent: current => current.gateEpoch === gateRef.current.epoch,
    setBusy: () => {},
    probe: () => deferred,
    prepare: async value => {
      prepares += 1
      return value
    },
    onFulfilled: () => {
      fulfilled += 1
    },
    onRejected: () => {
      rejected += 1
    },
    maxDuration: 15,
    maxBytes: 50
  })
  writeGate(gateRef, 'comfyui-local', 'minimax-h3-t2v', {
    provider_id: 'comfyui-local',
    target_id: 'minimax-h3-t2v',
    state: 'unverified_runtime'
  })
  writeGate(gateRef, 'comfyui-local', 'minimax-h3-t2v', {
    provider_id: 'comfyui-local',
    target_id: 'minimax-h3-t2v',
    state: 'ready_static'
  })
  resolveProbe({ duration: 5, bytes: 10 })
  const result = await pending
  assert.ok(gateRef.current.epoch > startEpoch)
  assert.strictEqual(result.status, 'stale')
  assert.strictEqual(prepares, 0)
  assert.strictEqual(fulfilled, 0)
  assert.strictEqual(rejected, 0)

})

check('deferred continuation blocks a target A-B-A switch', async () => {
  const guardedPrepare = loadFunctions(
    [
      'releaseOwnedContinuationPrepare',
      'executeOwnedContinuationPrepare',
      'prepareOwnedContinuationForEnqueue'
    ],
    'prepareOwnedContinuationForEnqueue'
  )
  const writeGate = loadFunction('writeGenerationGate')
  const ready = targetId => ({
    provider_id: 'comfyui-local',
    target_id: targetId,
    state: 'ready_static'
  })
  const entry = { providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }
  const gateRef = {
    current: {
      providerId: entry.providerId,
      targetId: entry.targetId,
      health: ready(entry.targetId),
      epoch: 10
    }
  }
  const ownerRef = { current: null }
  let resolveProbe
  const deferred = new Promise(resolve => {
    resolveProbe = resolve
  })
  let prepares = 0
  const pending = guardedPrepare(ownerRef, {
    entry,
    key: { source: 'A', gateEpoch: gateRef.current.epoch, editEpoch: 1 },
    isCurrent: current => current.gateEpoch === gateRef.current.epoch,
    setBusy: () => {},
    probe: () => deferred,
    prepare: async value => {
      prepares += 1
      return value
    },
    onFulfilled: () => assert.fail('stale target switch must not fulfill'),
    onRejected: () => assert.fail('stale target switch must not reject'),
    maxDuration: 15,
    maxBytes: 50
  })
  writeGate(gateRef, entry.providerId, 'other-target', ready('other-target'))
  writeGate(gateRef, entry.providerId, entry.targetId, ready(entry.targetId))
  resolveProbe({ duration: 5, bytes: 10 })
  const result = await pending
  assert.strictEqual(result.status, 'stale')
  assert.strictEqual(prepares, 0)
})

check('identical ready health refresh does not invalidate a continuation', async () => {
  const guardedPrepare = loadFunctions(
    [
      'releaseOwnedContinuationPrepare',
      'executeOwnedContinuationPrepare',
      'prepareOwnedContinuationForEnqueue'
    ],
    'prepareOwnedContinuationForEnqueue'
  )
  const writeGate = loadFunction('writeGenerationGate')
  const entry = { providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }
  const ready = {
    provider_id: entry.providerId,
    target_id: entry.targetId,
    state: 'ready_static'
  }
  const gateRef = {
    current: {
      providerId: entry.providerId,
      targetId: entry.targetId,
      health: ready,
      epoch: 20
    }
  }
  const ownerRef = { current: null }
  let resolveProbe
  const deferred = new Promise(resolve => {
    resolveProbe = resolve
  })
  let prepares = 0
  let fulfilled = 0
  const pending = guardedPrepare(ownerRef, {
    entry,
    key: { source: 'A', gateEpoch: gateRef.current.epoch, editEpoch: 1 },
    isCurrent: current => current.gateEpoch === gateRef.current.epoch,
    setBusy: () => {},
    probe: () => deferred,
    prepare: async value => {
      prepares += 1
      return value
    },
    onFulfilled: () => {
      fulfilled += 1
    },
    onRejected: () => assert.fail('identical health refresh must not reject'),
    maxDuration: 15,
    maxBytes: 50
  })
  writeGate(gateRef, entry.providerId, entry.targetId, { ...ready })
  resolveProbe({ duration: 5, bytes: 10 })
  const result = await pending
  assert.strictEqual(gateRef.current.epoch, 20)
  assert.strictEqual(result.status, 'fulfilled')
  assert.strictEqual(prepares, 1)
  assert.strictEqual(fulfilled, 1)
})

check('target-change helper invalidates the gate before React setters run', () => {
  const changeTarget = loadFunctions(
    ['writeGenerationGate', 'setGenerationTargetIdentity'],
    'setGenerationTargetIdentity'
  )
  const gateRef = {
    current: {
      providerId: 'comfyui-local',
      targetId: 'minimax-h3-t2v',
      health: { state: 'ready_static' },
      epoch: 3
    }
  }
  const observed = []
  const observe = kind => value => {
    observed.push({ kind, value, gate: { ...gateRef.current } })
  }
  changeTarget(gateRef, observe('provider'), observe('target'), 'comfyui-local', 'other-target')
  assert.strictEqual(gateRef.current.targetId, 'other-target')
  assert.strictEqual(gateRef.current.health, null)
  assert.strictEqual(gateRef.current.epoch, 4)
  assert.strictEqual(observed.length, 2)
  assert.ok(observed.every(item => item.gate.targetId === 'other-target' && item.gate.health === null))

})

check('owned continuation blocks target and health ABA across probe and prepare', () => {
  const gateEpoch = loadFunction('generationGateEpoch')
  const gateChanged = loadFunctions(
    ['generationGateEpoch', 'generationGateChanged'],
    'generationGateChanged'
  )
  const writeGate = loadFunction('writeGenerationGate')
  const ready = targetId => ({
    provider_id: 'flux3-managed',
    target_id: targetId,
    state: 'ready_static'
  })
  const gateRef = {
    current: {
      providerId: 'flux3-managed',
      targetId: 'text-to-video',
      health: ready('text-to-video'),
      epoch: 30
    }
  }
  const snapshot = gateEpoch(gateRef)
  writeGate(gateRef, 'flux3-managed', 'other-target', ready('other-target'))
  writeGate(gateRef, 'flux3-managed', 'text-to-video', ready('text-to-video'))
  assert.strictEqual(gateChanged(gateRef, snapshot), true)

  const healthGateRef = {
    current: {
      providerId: 'flux3-managed',
      targetId: 'text-to-video',
      health: ready('text-to-video'),
      epoch: 40
    }
  }
  const healthSnapshot = gateEpoch(healthGateRef)
  writeGate(healthGateRef, 'flux3-managed', 'text-to-video', {
    ...ready('text-to-video'),
    state: 'unreachable',
    reason_code: 'unreachable'
  })
  writeGate(healthGateRef, 'flux3-managed', 'text-to-video', ready('text-to-video'))
  assert.strictEqual(gateChanged(healthGateRef, healthSnapshot), true)


})

check('old health success and failure callbacks cannot overwrite a new target gate', () => {
  const commitHealth = loadFunctions(
    ['writeGenerationGate', 'commitGenerationHealth'],
    'commitGenerationHealth'
  )
  const gateRef = {
    current: {
      providerId: 'comfyui-local',
      targetId: 'target-b',
      health: null,
      epoch: 50
    }
  }
  const staleReady = {
    provider_id: 'comfyui-local',
    target_id: 'target-a',
    state: 'ready_static'
  }
  const staleFailure = {
    ...staleReady,
    state: 'unreachable',
    reason_code: 'unreachable'
  }
  assert.strictEqual(
    commitHealth(gateRef, 'comfyui-local', 'target-a', staleReady, 50),
    false
  )
  assert.strictEqual(
    commitHealth(gateRef, 'comfyui-local', 'target-a', staleFailure, 50),
    false
  )
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(gateRef.current)),
    {
      providerId: 'comfyui-local',
      targetId: 'target-b',
      health: null,
      epoch: 50
    }
  )
  const currentReady = { ...staleReady, target_id: 'target-b' }
  assert.strictEqual(
    commitHealth(gateRef, 'comfyui-local', 'target-b', currentReady, 50),
    true
  )
  assert.strictEqual(gateRef.current.health.target_id, 'target-b')

  const abaRef = {
    current: {
      providerId: 'comfyui-local',
      targetId: 'target-a',
      health: staleReady,
      epoch: 60
    }
  }
  const oldEffectEpoch = abaRef.current.epoch
  const writeGate = loadFunction('writeGenerationGate')
  writeGate(abaRef, 'comfyui-local', 'target-b', null, true)
  writeGate(abaRef, 'comfyui-local', 'target-a', null, true)
  assert.strictEqual(
    commitHealth(abaRef, 'comfyui-local', 'target-a', staleReady, oldEffectEpoch),
    false
  )
  assert.strictEqual(abaRef.current.health, null)
})

check('static-health submit refusals are retryable queue states', () => {
  const retryable = loadFunction('generationHealthRetryable')
  assert.strictEqual(retryable({ reason_code: 'unverified_runtime' }), true)
  assert.strictEqual(retryable({ reason_code: 'unreachable' }), true)
  assert.strictEqual(retryable({ reason_code: 'unknown' }), true)
  assert.strictEqual(retryable({ reason_code: 'execution_failed' }), false)
})

check('health refusal disposition requeues without terminalizing on an exact 30s cadence', () => {
  const disposition = loadFunctions(
    ['generationHealthReasonLabel', 'generationHealthRetryable', 'generationHealthQueueDisposition'],
    'generationHealthQueueDisposition'
  )
  const waiting = loadFunction('generationHealthRetryPending')
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(disposition({ reason_code: 'unverified_runtime' }, 1000))),
    {
      requeue: true,
      terminal: false,
      retryAt: 31000,
      message: 'Runtime not verified'
    }
  )
  assert.strictEqual(waiting(30999, 31000), true)
  assert.strictEqual(waiting(31000, 31000), false)

})


void runSuite('generation-health', async check => {
  for(const t of tests) await check(t.label,t.action)
  const m=await mount(process.argv[2],{seed:{'filmSuite.page.module':'shoot',console:{selectedProviderId:'comfyui-local',selectedTargetId:'minimax-h3-t2v',h3Prompt:'A literal shot'}},rest: async (url,opts)=>{ if(url==='/generation/health'){window.__state.healthResolves ||= [];return new Promise(resolve=>window.__state.healthResolves.push({resolve,body:opts.body}))} }})
  try {
    await enterShoot(m)
    await check('mounted health request carries selected identity and blocks Generate while unresolved',async()=>{
      const requests=await m.sentRequests();assert.ok(requests.some(r=>r.url==='/generation/health'&&r.body.provider_id==='comfyui-local'&&r.body.target_id==='minimax-h3-t2v'));assert.ok(!requests.some(r=>r.url==='/health'));assert.equal(((await m.page.getByTestId('fsh-generate').isDisabled()) || (await m.page.getByTestId('fsh-generate').getAttribute('aria-disabled')) === 'true'),true)
    })
    // p0-fix item 2 (VISION Never 1, maintainer review): a ready model shows no status word; the health mark is quiet (tone good, no text) and Generate is enabled.
    await check('mounted ready health enables Generate and shows no status prose (no Ready, quiet health mark)',async()=>{
      await m.page.evaluate(()=>window.__state.healthResolves.forEach(({resolve,body})=>resolve({...body,state:'ready_static'})))
      await m.page.waitForFunction(()=>!(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-testid="fsh-generate"]'))) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      const hm=await m.page.evaluate(()=>{const h=document.querySelector('[data-testid="fsh-health"]');return h?{tone:h.dataset.tone,text:h.textContent}:null})
      assert.equal(hm&&hm.tone,'good');assert.equal(hm.text,'');assert.doesNotMatch(await m.renderedText(),/\bReady\b|generation healthy/)
    })
    await check('switch resets health; stale success cannot unlock another target; cleanup aborts',async()=>{
      // Lane w10-video item 1 (board E10): no Runs on select; the Model option of the FLUX provider (data-provider) is the switch.
      const flux=await m.page.evaluate(()=>[...document.querySelectorAll('[data-testid="fsh-target"] option')].find(o=>o.dataset.provider==='flux3-managed')?.value)
      assert.ok(flux,'the Model list has a FLUX entry')
      await m.page.getByTestId('fsh-target').selectOption(flux)
      await m.page.waitForFunction(()=>window.__state.healthResolves.some(r=>r.body.provider_id==='flux3-managed'))
      assert.equal(((await m.page.getByTestId('fsh-generate').isDisabled()) || (await m.page.getByTestId('fsh-generate').getAttribute('aria-disabled')) === 'true'),true)
      await m.page.evaluate(()=>window.__state.healthResolves.filter(r=>r.body.provider_id==='comfyui-local').forEach(({resolve,body})=>resolve({...body,state:'ready_static'})))
      assert.equal(((await m.page.getByTestId('fsh-generate').isDisabled()) || (await m.page.getByTestId('fsh-generate').getAttribute('aria-disabled')) === 'true'),true)
      await m.unmount();assert.ok((await m.sentRequests()).filter(r=>r.url==='/generation/health').every(r=>r.aborted))
    })
    await check('mounted health flow has no runtime errors',()=>assert.deepEqual(m.errors,[]))
  } finally { await m.close() }
})
