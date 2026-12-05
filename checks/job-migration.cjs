'use strict'

// Behaviour check: backward-compatible job migration (plan Task 12).
//   - queue migration is a pure reducer (mount/reload/target-change fixtures)
//   - only legacy entries (no provider identity) derive FLUX
//   - persisted versioned targets are never silently downgraded to FLUX
//   - pending/outgoing remain held until explicit artist review
//   - partial/malformed identities fail closed and can never dispatch
//   - interrupted legacy FLUX restores as submission_unknown (the legacy
//     endpoint is not idempotent, so it is never auto-retried)
// Runs through __filmSuiteTestHooks and the mounted pane with a fake rest; no
// source text is read, so the check is target-agnostic.

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { hooks } = importCandidate(target)
const plain = v => JSON.parse(JSON.stringify(v))
const { migrateQueue, normaliseRememberedJob, generationSubmissionContract, generationIdentityState, deriveProviderTarget } = hooks

const targetOnly = { key: 'partial-h3', mode: 'text_to_video', targetId: 'minimax-h3-t2v', args: { prompt: 'H3' } }
const malformedIdentities = [
  { providerId: 123, targetId: 456 },
  { providerId: null, targetId: 'minimax-h3-t2v' },
  { providerId: 'comfyui-local', targetId: null },
  { providerId: '', targetId: '' },
  { providerId: '   ', targetId: '   ' },
  { providerId: ' \t ', targetId: 'minimax-h3-t2v' },
  { providerId: 'comfyui-local', targetId: '  ' },
  { providerId: {}, targetId: [] }
]
const neverSubmit = async url => (url === '/submit' ? new Promise(() => {}) : undefined)

void runSuite('job-migration', async check => {
  await check('identity classifier: absent / complete / malformed (whitespace is malformed)', () => {
    assert.strictEqual(generationIdentityState({}), 'absent')
    assert.strictEqual(generationIdentityState({ providerId: 'flux3-managed', targetId: 'text-to-video' }), 'complete')
    for (const identity of malformedIdentities) assert.strictEqual(generationIdentityState(identity), 'malformed', JSON.stringify(identity))
    assert.strictEqual(generationIdentityState(targetOnly), 'malformed')
  })
  await check('only truly identity-less entries derive FLUX; complete identities are kept', () => {
    assert.deepEqual(plain(deriveProviderTarget({ mode: 'text_to_video' })).providerId, 'flux3-managed')
    const h3 = plain(deriveProviderTarget({ providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }))
    assert.equal(h3.providerId, 'comfyui-local')
    assert.equal(h3.targetId, 'minimax-h3-t2v')
    const partial = plain(deriveProviderTarget(targetOnly))
    assert.notEqual(partial.providerId, 'flux3-managed', 'a partial identity is never upgraded to FLUX')
  })
  await check('migrateQueue is pure: it never mutates its input', () => {
    const input = { pending: [{ key: 'p', mode: 'text_to_video', args: {} }], outgoing: null, jobs: [] }
    const before = JSON.stringify(input)
    migrateQueue(input)
    assert.equal(JSON.stringify(input), before)
  })
  await check('legacy pending/outgoing move to the review hold on upgrade', () => {
    const migrated = migrateQueue({ pending: [{ key: 'p', mode: 'text_to_video', args: {} }], outgoing: { key: 'o', mode: 'text_to_video', args: {} }, jobs: [] })
    assert.equal(migrated.upgraded, true)
    assert.deepEqual(migrated.pending, [])
    assert.deepEqual(migrated.heldQueue.map(e => e.key), ['p', 'o'])
  })
  await check('a current-schema queue with complete identities is left untouched', () => {
    const entry = { key: 'h', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', args: {} }
    const migrated = migrateQueue({ queueSchemaVersion: 2, pending: [entry], heldQueue: [], jobs: [] })
    assert.deepEqual(migrated.pending.map(e => e.key), ['h'])
    assert.deepEqual(migrated.heldQueue, [])
  })
  await check('partial persisted pending/outgoing identities move to review hold', () => {
    const migrated = migrateQueue({ queueSchemaVersion: 2, pending: [targetOnly], heldQueue: [], jobs: [] })
    assert.deepEqual(migrated.pending, [])
    assert.deepEqual(plain(migrated.heldQueue), [targetOnly])
    const outgoing = migrateQueue({ queueSchemaVersion: 2, pending: [], outgoing: targetOnly, heldQueue: [], jobs: [] })
    assert.deepEqual(outgoing.pending, [])
    assert.equal(outgoing.heldQueue.length, 1)
    assert.equal(outgoing.heldQueue[0].targetId, 'minimax-h3-t2v')
  })
  await check('malformed persisted pending/outgoing identities move to review hold', () => {
    for (const [index, identity] of malformedIdentities.entries()) {
      const malformed = { key: `malformed-${index}`, mode: 'text_to_video', args: { prompt: 'malformed' }, ...identity }
      const migrated = migrateQueue({ queueSchemaVersion: 2, pending: [malformed], outgoing: malformed, heldQueue: [], jobs: [] })
      assert.deepEqual(migrated.pending, [])
      assert.equal(migrated.heldQueue.length, 2)
      assert.equal(migrated.heldQueue[0].key, malformed.key)
      assert.equal(migrated.heldQueue[1].key, malformed.key)
    }
  })
  await check('partial/malformed remembered jobs fail closed; identity-less legacy jobs stay FLUX submission_unknown', () => {
    const [partial] = migrateQueue({ queueSchemaVersion: 2, pending: [], heldQueue: [], jobs: [{ ...targetOnly, id: 'studio:partial', status: 'Generating' }] }).jobs.map(normaliseRememberedJob)
    assert.equal(partial.status, 'Error')
    assert.equal(partial.outcome, 'rejected_local')
    assert.equal(partial.providerId, undefined)
    assert.equal(partial.targetId, 'minimax-h3-t2v')
    const legacy = normaliseRememberedJob({ id: 'legacy', status: 'Generating' })
    assert.equal(legacy.providerId, 'flux3-managed')
    assert.equal(legacy.targetId, 'text-to-video')
    assert.equal(legacy.outcome, 'submission_unknown')
    for (const [index, identity] of malformedIdentities.entries()) {
      const job = normaliseRememberedJob({ id: `studio:malformed-${index}`, status: 'Generating', outcome: 'ready', ...identity })
      assert.equal(job.status, 'Error')
      assert.equal(job.outcome, 'rejected_local')
      assert.deepStrictEqual(job.providerId, identity.providerId)
      assert.deepStrictEqual(job.targetId, identity.targetId)
    }
  })
  await check('submission contract: legacy_flux / studio_versioned; incomplete identity throws', () => {
    assert.equal(generationSubmissionContract({}), 'legacy_flux')
    assert.equal(generationSubmissionContract({ providerId: 'flux3-managed', targetId: 'text-to-video' }), 'legacy_flux')
    assert.equal(generationSubmissionContract({ providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }), 'studio_versioned')
    assert.throws(() => generationSubmissionContract(targetOnly), /identity is incomplete/i)
    for (const identity of malformedIdentities) assert.throws(() => generationSubmissionContract(identity), /identity is incomplete/i)
  })

  // ---- mounted: legacy queue is held, never drained ------------------------
  {
    const seed = { console: { prompt: 'legacy words', pending: [{ key: 'p1', mode: 'text_to_video', args: { prompt: 'x' }, filename: 'leg.mp4' }], outgoing: { key: 'o1', mode: 'text_to_video', args: { prompt: 'y' }, filename: 'out.mp4' }, jobs: [] } }
    const m = await mount(target, { classic: true, seed, rest: neverSubmit })
    try {
      await enterShoot(m)
      await m.page.waitForTimeout(2500)
      await check('legacy pending + interrupted outgoing are held for review and never submitted', async () => {
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/submit'), 'no auto-drain')
        const s = (await m.storage()).console
        assert.deepEqual(s.heldQueue.map(e => e.key), ['p1', 'o1'])
        assert.deepEqual(s.pending, [])
        assert.equal(s.outgoing, null)
        assert.equal(s.queueSchemaVersion, 2)
      })
      await check('the review offers Resume/Discard per item and Discard held', async () => {
        const labels = await m.page.evaluate(() => [...document.querySelectorAll('button')].map(b => b.textContent.trim()))
        assert.ok(labels.includes('Discard held'))
        assert.equal(labels.filter(l => l === 'Resume').length, 2)
        assert.equal(labels.filter(l => l === 'Discard').length, 2)
      })
      await check('no runtime errors (legacy)', () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }

  // ---- mounted: partial remembered job ------------------------------------
  {
    const seed = { console: { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', queueSchemaVersion: 2, jobs: [{ id: 'studio:partial', status: 'Generating', targetId: 'minimax-h3-t2v', mode: 'text_to_video', startedAt: Date.now(), filename: 'part.mp4' }] } }
    const m = await mount(target, { classic: true, seed, rest: neverSubmit })
    try {
      await enterShoot(m)
      await m.page.waitForTimeout(2500)
      await check('a partial remembered job is terminalized locally and never polled', async () => {
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/poll'), 'no poll for an incomplete identity')
        const [job] = (await m.storage()).console.jobs
        assert.equal(job.status, 'Error')
        assert.equal(job.outcome, 'rejected_local')
        assert.equal(job.message, 'Saved generation identity is incomplete.')
        assert.ok(!('providerId' in job), 'no identity is invented')
      })
    } finally { await m.close() }
  }

  // ---- mounted: unavailable versioned target is retained, never downgraded -
  for (const [label, seedTarget, rest] of [
    ['missing from a loaded catalog', 'retired-target', neverSubmit],
    ['while the catalog is loading', 'minimax-h3-t2v', async url => (url === '/generation/catalog' ? new Promise(() => {}) : url === '/submit' ? new Promise(() => {}) : undefined)]
  ]) {
    const m = await mount(target, { classic: true, seed: { console: { selectedProviderId: 'comfyui-local', selectedTargetId: seedTarget, queueSchemaVersion: 2, h3Prompt: 'keep me' } }, rest })
    try {
      if (await m.page.locator('[data-seg="shoot"]').count()) await m.page.locator('[data-seg="shoot"]').click()
      const gate = m.page.locator('[data-testid="project-loose"]').or(m.page.getByRole('button', { name: 'Continue without a project', exact: true }))
      if (await gate.count()) await gate.click()
      await m.page.waitForFunction(() => [...document.querySelectorAll('footer')].some(f => /Target unavailable/.test(f.innerText)), null, { timeout: 10000 })
      await m.page.waitForTimeout(800)
      await check(`target ${label}: footer says Target unavailable and Generate is disabled`, async () => {
        const gen = await m.page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /^Generate/.test(b.textContent.trim())).map(b => b.disabled))
        assert.ok(gen.length && gen.every(Boolean))
      })
      await check(`target ${label}: persisted identity and draft are retained, not downgraded to FLUX`, async () => {
        const s = (await m.storage()).console
        assert.equal(s.selectedProviderId, 'comfyui-local')
        assert.equal(s.selectedTargetId, seedTarget)
        assert.equal(s.h3Prompt, 'keep me')
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/submit'))
      })
    } finally { await m.close() }
  }
})
