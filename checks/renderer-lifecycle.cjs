'use strict'

// Behaviour check: renderer lifecycle for provider/target state (Task 12).
// Runs against any candidate (plugin.js or its bundle) through the
// __filmSuiteTestHooks seam and the mounted classic pane in Chromium with a
// fake rest. No source text is read.
//   - the old storage key ('console') and old fields are read and written
//   - restored jobs poll through their own frozen provider/target and save_to
//   - Edit in Create restores provider/target before target-specific args
//   - a persisted queue schema version and a migration hold exist; held
//     items never auto-drain and survive a reload
//   - versioned entries carry one clientRequestId; a retry reuses it
//   - an interrupted legacy FLUX item restores as submission_unknown

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { hooks } = importCandidate(target)
const fn = name => { assert.equal(typeof hooks[name], 'function', `missing exported hook: ${name}`); return hooks[name] }
const plain = value => JSON.parse(JSON.stringify(value))
const H3 = { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: 'A literal shot', queueSchemaVersion: 2 }
const FLUX = { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', prompt: 'A flux prompt', mode: 'text_to_video', queueSchemaVersion: 2 }
const stored = m => m.page.evaluate(() => window.__storage.console)
const waitStored = (m, predicate, arg) => m.page.waitForFunction(([text, a]) => (0, eval)('(' + text + ')')(window.__storage.console || {}, a), [predicate.toString(), arg])

void runSuite('renderer-lifecycle', async check => {
  // ---- pure lifecycle helpers ---------------------------------------------
  await check('poll body routes by the frozen job identity, never the current form', () => {
    const body = fn('pollRequestBody')
    assert.deepEqual(plain(body({ id: 'p1', rowContract: 3, providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', saveTo: 'D:\\out' })),
      { id: 'p1', save_to: 'D:\\out', provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v' })
    assert.deepEqual(plain(body({ id: 'v4', rowContract: 4, expectedProjectId: 'prj_1', providerId: 'comfyui-local', targetId: 'x' })), { id: 'v4', expected_project_id: 'prj_1' })
    assert.deepEqual(plain(body({ id: 'f1', providerId: 'flux3-managed', targetId: 'text-to-video', restoredNoRowFlux: true, saveTo: 'D:\\old' })), { id: 'f1' })
  })
  await check('an interrupted legacy FLUX item restores as submission_unknown and is never retried', () => {
    const normalise = fn('normaliseRememberedJob')
    const restored = normalise({ id: 'legacy', status: 'Generating', name: 'Old clip' })
    assert.equal(restored.outcome, 'submission_unknown')
    assert.equal(restored.providerId, 'flux3-managed')
    assert.equal(fn('isActive')(restored), false, 'it does not keep polling')
    const migrated = fn('migrateQueue')({ queueSchemaVersion: 2, outgoing: { key: 'o', mode: 'text_to_video', args: { prompt: 'x' } } })
    assert.deepEqual(migrated.pending, [], 'a legacy outgoing is not auto-retried')
    assert.equal(migrated.heldQueue.length, 1)
  })
  await check('versioned in-flight entry is re-queued at the head with the same clientRequestId', () => {
    const outgoing = { key: 'o', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', clientRequestId: 'same-client-id', rowContract: 4, args: { prompt: 'x' } }
    const migrated = fn('migrateQueue')({ queueSchemaVersion: 2, outgoing, pending: [{ key: 'p', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', clientRequestId: 'p-id' }] })
    assert.deepEqual(migrated.pending.map(e => e.clientRequestId), ['same-client-id', 'p-id'])
    assert.equal(migrated.outgoing, null)
    assert.equal(migrated.queueSchemaVersion, 2)
  })
  await check('pre-upgrade queues are held, not drained', () => {
    const migrated = fn('migrateQueue')({ pending: [{ key: 'a', mode: 'text_to_video', args: { prompt: 'x' } }] })
    assert.equal(migrated.upgraded, true)
    assert.deepEqual(migrated.pending, [])
    assert.equal(migrated.heldQueue.length, 1)
  })

  // ---- storage key + legacy fields + schema version -------------------------
  {
    const m = await mount(target, { classic: true, seed: { console: { mode: 'text_to_video', prompt: 'Legacy prompt', jobs: [], pending: [] } } })
    try {
      await enterShoot(m)
      await check('the old storage key is read on mount', async () => {
        assert.ok((await m.page.evaluate(() => window.__reads)).includes('console'))
      })
      await check('the old storage key and legacy fields are written back', async () => {
        await m.page.locator('textarea').first().fill('Edited legacy prompt')
        await waitStored(m, s => s.prompt === 'Edited legacy prompt')
        const state = await stored(m)
        for (const field of ['mode', 'jobs', 'pending', 'prompt']) assert.ok(Object.prototype.hasOwnProperty.call(state, field), field)
        assert.equal(state.mode, 'text_to_video')
      })
      await check('the queue schema version is persisted', async () => assert.equal((await stored(m)).queueSchemaVersion, 2))
    } finally { await m.close() }
  }

  // ---- migration hold: never drains, survives reload --------------------------
  {
    const legacyPending = [{ key: 'held-1', mode: 'text_to_video', args: { prompt: 'Held prompt' }, name: 'Clip 1' }]
    const m = await mount(target, { classic: true, seed: { console: { ...FLUX, queueSchemaVersion: undefined, pending: legacyPending } } })
    let persisted
    try {
      await enterShoot(m)
      await m.page.waitForTimeout(600)
      await check('a pre-upgrade queued item is held for review and never auto-drains', async () => {
        assert.match(await m.renderedText(), /Held for review · 1/)
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/submit'))
      })
      await check('held queue is persisted', async () => {
        await waitStored(m, s => Array.isArray(s.heldQueue) && s.heldQueue.length === 1)
        persisted = await stored(m)
        assert.equal(persisted.heldQueue[0].key, 'held-1')
        assert.deepEqual(persisted.pending, [])
      })
    } finally { await m.close() }
    const again = await mount(target, { classic: true, seed: { console: persisted || {} } })
    try {
      await enterShoot(again)
      await again.page.waitForTimeout(600)
      await check('held queue is restored across reload and still does not drain', async () => {
        assert.match(await again.renderedText(), /Held for review · 1/)
        assert.ok(!(await again.sentRequests()).some(r => r.url === '/submit'))
      })
      await check('Discard ends the hold', async () => {
        await again.page.getByRole('button', { name: 'Discard held', exact: true }).click()
        await waitStored(again, s => Array.isArray(s.heldQueue) && s.heldQueue.length === 0)
        assert.doesNotMatch(await again.renderedText(), /Held for review/)
      })
    } finally { await again.close() }
  }

  // ---- restored jobs poll through their frozen identity ---------------------
  {
    const job = {
      id: 'prompt-77', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', rowContract: 3, status: 'running', outcome: 'accepted',
      name: 'Frozen', saveTo: 'D:\\frozen', startedAt: Date.now() - 30_000,
      entry: { key: 'e1', mode: 'text_to_video', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', args: { prompt: 'Frozen H3 prompt', duration_seconds: 7, seed: 11 }, folder: 'D:\\frozen', filename: 'take' }
    }
    const m = await mount(target, { classic: true, seed: { console: { ...FLUX, jobs: [job] } }, rest: async url => { if (url === '/poll') return { details: { id: 'prompt-77', status: 'running' } } } })
    try {
      await enterShoot(m)
      await check('restored job polls with its own provider/target and frozen save destination', async () => {
        const poll = () => m.page.evaluate(() => window.__requests.filter(r => r.url === '/poll'))
        // The poll ticker picks up a restored active job on its own cadence.
        await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/poll'), null, { timeout: 20000 })
        const body = (await poll())[0].body
        assert.deepEqual(body, { id: 'prompt-77', save_to: 'D:\\frozen', provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v' })
        assert.equal((await stored(m)).selectedProviderId, 'flux3-managed', 'polling does not touch the form selection')
      })
      await check('Edit in Create restores provider/target, then that target\'s own fields', async () => {
        await m.page.getByRole('button', { name: /Edit in Create/ }).first().click()
        await waitStored(m, s => s.selectedProviderId === 'comfyui-local' && s.h3Prompt === 'Frozen H3 prompt')
        const state = await stored(m)
        assert.equal(state.selectedTargetId, 'minimax-h3-t2v')
        assert.equal(state.h3Duration, 7)
        assert.equal(state.h3Seed, '11')
        assert.equal(state.prompt, 'A flux prompt', 'FLUX fields are not reinterpreted')
        assert.equal(state.outputFolder, 'D:\\frozen')
      })
      await check('lifecycle flow has no runtime errors', () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }

  // ---- M-197 (lane w11-fixa item 6): the take length of a project-state model (H3 Frames) is shot state ----------
  // Like its prompt (M-84) the length is written into the Shoot state (h3Duration), not only into the plugin-storage
  // draft, and it is the same after a reload from that state; a length kept in the draft before moves over once.
  {
    const FRAMES = { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1', h3Prompt: 'Frames words', h3Duration: 5, queueSchemaVersion: 2 }
    const durationField = m => m.page.locator('input[aria-label="Duration (s)"]').first()
    const m = await mount(target, { classic: true, seed: { console: FRAMES } })
    let persisted
    try {
      await enterShoot(m)
      await check('M-197: the Frames take length is written into the Shoot state (h3Duration), not only the target draft', async () => {
        await durationField(m).fill('8')
        await waitStored(m, s => s.h3Duration === 8)
        persisted = await stored(m)
        const drafts = await m.page.evaluate(() => window.__storage['filmSuite.shoot.targetDrafts'] || {})
        const kept = (drafts['comfyui-local|minimax-h3-frames-v1'] || {}).values || {}
        assert.equal(persisted.h3Duration, 8)
        assert.ok(!Object.prototype.hasOwnProperty.call(kept, 'duration_seconds'), JSON.stringify(kept))
      })
    } finally { await m.close() }
    const again = await mount(target, { classic: true, seed: { console: persisted || {} } })
    try {
      await enterShoot(again)
      await check('M-197: after a reload from that state the Frames length is 8 again', async () => {
        await again.page.waitForFunction(() => { const e = document.querySelector('input[aria-label="Duration (s)"]'); return e && e.value === '8' })
        assert.equal(await durationField(again).inputValue(), '8')
      })
    } finally { await again.close() }
    const legacy = await mount(target, { classic: true, seed: { console: FRAMES, 'filmSuite.shoot.targetDrafts': { 'comfyui-local|minimax-h3-frames-v1': { prompt: '', values: { duration_seconds: '9' }, media: {} } } } })
    try {
      await enterShoot(legacy)
      await check('M-197: a length kept in the plugin-storage draft before moves once into the Shoot state', async () => {
        await waitStored(legacy, s => s.h3Duration === 9)
        const drafts = await legacy.page.evaluate(() => window.__storage['filmSuite.shoot.targetDrafts'] || {})
        assert.ok(!Object.prototype.hasOwnProperty.call((drafts['comfyui-local|minimax-h3-frames-v1'] || {}).values || {}, 'duration_seconds'))
        assert.equal(await durationField(legacy).inputValue(), '9')
      })
    } finally { await legacy.close() }
  }

  // ---- one clientRequestId per entry, reused on retry -------------------------
  {
    const m = await mount(target, {
      classic: true,
      seed: { console: H3 },
      rest: async url => {
        if (url !== '/submit') return
        window.__state.submits = (window.__state.submits || 0) + 1
        if (window.__state.submits === 1) return { error: 'busy', reason_code: 'provider_busy' }
        return new Promise(() => {})
      }
    })
    try {
      await enterShoot(m)
      await m.page.waitForFunction(() => !document.querySelector('[data-testid="fsh-generate"]') && [...document.querySelectorAll('button')].some(b => /^Generate/.test(b.textContent.trim()) && !(b.disabled || b.getAttribute('aria-disabled') === 'true'))) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      await m.page.getByRole('button', { name: /^Generate/ }).first().click()
      await m.page.waitForFunction(() => window.__requests.filter(r => r.url === '/submit').length >= 2, null, { timeout: 15000 })
      await check('versioned submit carries a client_request_id and the H3 retry reuses the same client id', async () => {
        const bodies = (await m.sentRequests()).filter(r => r.url === '/submit').map(r => r.body)
        assert.equal(bodies[0].schema, 'studio.generation-request/1')
        assert.ok(typeof bodies[0].client_request_id === 'string' && bodies[0].client_request_id.length >= 16, bodies[0].client_request_id)
        assert.equal(bodies[1].client_request_id, bodies[0].client_request_id)
      })
      await check('the in-flight entry is persisted with that client id', async () => {
        const id = (await m.sentRequests()).find(r => r.url === '/submit').body.client_request_id
        await waitStored(m, (s, cid) => s.outgoing && s.outgoing.clientRequestId === cid, id)
      })
    } finally { await m.close() }
  }
})
