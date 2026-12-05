'use strict'

// Behaviour check: provider/target state lives in the renderer without changing
// the visible FLUX form (Task 12) and public job cards stay finite (Task 14).
// Runs against any candidate (plugin.js or its bundle): pure helpers come from
// the exported __filmSuiteTestHooks seam, the rest is the mounted pane in
// Chromium talking to a fake rest. No source text is read.
//   - catalog is fetched after mount with an abort guard; while it is in
//     flight the target counts as unavailable
//   - only legacy state/jobs that lack provider identity default to FLUX
//   - a persisted versioned target that is unavailable stays retained, says
//     so and disables Generate (never a silent FLUX form)
//   - selected provider/target is stored separately from frozen job identity
//   - no provider-specific target id is baked in: a renamed catalog target
//     behaves the same
//   - one status helper normalizes legacy title-case statuses
//   - job cards show finite reason labels, rate-limit/busy stay distinct
//     queue states, and raw vendor prose only sits behind a diagnostic action

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite, catalogs } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { hooks } = importCandidate(target)
const fn = name => { assert.equal(typeof hooks[name], 'function', `missing exported hook: ${name}`); return hooks[name] }
const plain = value => JSON.parse(JSON.stringify(value))

const H3 = { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: 'A literal shot' }
const FLUX = { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', prompt: 'A literal flux shot', mode: 'text_to_video' }
const failedJob = {
  id: 'studio:failed', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', status: 'failed', outcome: 'failed_remote',
  rawVendorDetail: 'VENDOR-PROSE C:/secret/path', rawMessage: 'VENDOR-PROSE', message: 'VENDOR-PROSE', name: 'Failing', startedAt: Date.now() - 60_000, rowContract: 4
}
const moderatedJob = { ...failedJob, id: 'studio:mod', status: 'moderated', outcome: 'moderated', name: 'Moderated one' }
const queuedJob = {
  id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued', outcome: 'accepted',
  name: 'Owned', requestedBasename: 'hero.mp4', providerLabel: 'This PC', targetLabel: 'H3', startedAt: Date.now() - 60_000, rowContract: 4, clientRequestId: 'c1'
}
// Changed by w39-regress: since c341aeee ("Explain and guard unavailable Video Generate", 09.11.; shared GenerateButton,
// src/shared/ui/components/workstation.js) an off Generate with a reason is no longer `disabled` but aria-disabled="true":
// it stays focusable, its title reads "Generate · <reason>", and its click is swallowed. The old `b.disabled` read
// was false for that button. Off now means, for every Generate button: natively disabled, OR aria-disabled with a
// "Generate · <reason>" title; AND a real click on it is prevented and sends no /submit (was: the attribute alone).
const generateDisabled = async m => {
  const before = (await m.sentRequests()).filter(r => r.url === '/submit').length
  const seen = await m.page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /^Generate/.test(b.textContent.trim())).map(b => {
    const off = b.disabled || (b.getAttribute('aria-disabled') === 'true' && /^Generate · \S/.test(b.title))
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    b.dispatchEvent(click)
    return { off, guarded: b.disabled || click.defaultPrevented }
  }))
  // w39-rcfix (wait ratchet): wait for the event the step forbids, not a fixed time: resolve as soon as a further /submit
  // is recorded, else after the same 150 ms window the fixed wait gave it (as strict as before, no longer a blind sleep).
  await m.page.waitForFunction(n => window.__requests.filter(r => r.url === '/submit').length > n, before, { timeout: 150 }).catch(() => null)
  const after = (await m.sentRequests()).filter(r => r.url === '/submit').length
  return seen.length > 0 && seen.every(b => b.off && b.guarded) && after === before
}

void runSuite('provider-state', async check => {
  // ---- pure helpers -------------------------------------------------------
  await check('legacy items without identity derive FLUX; versioned identity is kept', () => {
    const derive = fn('deriveProviderTarget')
    assert.deepEqual(plain(derive({})), { providerId: 'flux3-managed', targetId: 'text-to-video' })
    assert.deepEqual(plain(derive({ status: 'Ready' })), { providerId: 'flux3-managed', targetId: 'text-to-video' })
    assert.deepEqual(plain(derive({ providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' })), { providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' })
    const migrated = fn('migrateQueue')({ queueSchemaVersion: 2, jobs: [{ id: 'old' }, { id: 'new', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v' }] })
    assert.deepEqual(migrated.jobs.map(j => j.providerId + '/' + j.targetId), ['flux3-managed/text-to-video', 'comfyui-local/minimax-h3-t2v'])
  })
  await check('status compatibility helper normalizes legacy title-case and lowercase alike', () => {
    const normalize = fn('normalizeStatus')
    assert.equal(normalize('Ready'), 'ready')
    assert.equal(normalize('ready'), 'ready')
    assert.equal(normalize('Request Moderated'), 'moderated')
    assert.equal(normalize('Canceled'), 'cancelled')
    assert.equal(normalize('Error'), 'failed')
    assert.equal(normalize(''), '')
  })
  await check('job predicates route through the helper (title-case and lowercase judged identically)', () => {
    const isActive = fn('isActive'), isFailed = fn('isFailed')
    for (const ready of ['Ready', 'ready']) {
      assert.equal(isActive({ status: ready, savedPath: 'D:\\a.mp4' }), false, `${ready} with a saved file is terminal`)
      assert.equal(isActive({ status: ready }), true, `${ready} without savedPath keeps polling`)
    }
    for (const failed of ['Failed', 'failed', 'Request Moderated', 'moderated', 'Cancelled', 'cancelled']) {
      assert.equal(isFailed({ status: failed }), true, failed)
      assert.equal(isActive({ status: failed }), false, failed)
    }
    assert.equal(isActive({ status: 'running' }), true)
  })
  await check('provider label resolves from the catalog', () => {
    const label = fn('providerLabelFromCatalog')
    const flat = []
    for (const p of catalogs().generation.providers) for (const t of p.targets) flat.push({ ...t, provider_id: t.provider_id || p.id, provider_label: t.provider_label || p.label, provider_descriptor: p })
    assert.ok(flat.length > 0, 'fixture catalog has targets')
    // A provider the renderer has never heard of is labelled from the catalog.
    flat.push({ id: 'acme-t2v', provider_id: 'acme-cloud', provider_label: 'Acme Render Farm' })
    assert.equal(label(flat, 'acme-cloud'), 'Acme Render Farm')
    assert.equal(label(flat.filter(t => t.provider_id !== 'acme-cloud'), 'acme-cloud'), 'acme-cloud', 'unknown provider without catalog entry falls back to its id')
    // Known providers keep their artist-facing names.
    assert.equal(label(flat, 'comfyui-local'), 'Local') // maintainer decision (w10-video item 1)
    assert.equal(label(flat, 'flux3-managed'), 'Nous Portal')
    const renamed = structuredClone(flat)
    for (const item of renamed.filter(t => t.provider_id === 'comfyui-local')) item.provider_descriptor.display_label = 'My render workstation'
    assert.equal(label(renamed, 'comfyui-local'), 'My render workstation', 'descriptor copy wins even for a historical provider')
  })

  // ---- catalog fetch: after mount, aborted on unmount, in-flight = unavailable
  {
    const m = await mount(target, {
      classic: true,
      seed: { console: H3 },
      rest: async url => { if (url === '/generation/catalog') return new Promise(resolve => { (window.__state.catalog ||= []).push(resolve) }) }
    })
    try {
      const gate = m.page.locator('[data-testid="project-loose"]').or(m.page.getByRole('button', { name: 'Continue without a project', exact: true }))
      if (await gate.count()) await gate.click()
      await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/generation/catalog'))
      await m.page.waitForTimeout(150)
      await check('catalog endpoint is fetched after mount with an abort signal', async () => {
        const signals = await m.page.evaluate(() => window.__requests.filter(r => r.url === '/generation/catalog').map(r => Boolean(r.signal)))
        assert.ok(signals.length >= 1)
        assert.ok(signals.some(Boolean), 'a catalog request carries an AbortSignal')
      })
      await check('an in-flight catalog is treated as unavailable (Generate disabled, nothing sent)', async () => {
        assert.equal(await generateDisabled(m), true)
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/submit'))
      })
      await check('unmount aborts the catalog request; a late response is ignored without errors', async () => {
        await m.unmount()
        assert.ok((await m.sentRequests()).filter(r => r.url === '/generation/catalog').some(r => r.aborted), 'unmount aborts the catalog request')
        await m.page.evaluate(fixtures => window.__state.catalog.forEach(resolve => resolve(fixtures)), catalogs().generation)
        await m.page.waitForTimeout(100)
        assert.deepEqual(m.errors, [])
      })
    } finally { await m.close() }
  }

  // ---- persisted unavailable versioned target ---------------------------------
  for (const classic of [true, false]) {
    const surface = classic ? 'classic pane' : 'Film Suite Shoot'
    const m = await mount(target, { classic, seed: { 'filmSuite.page.module': 'shoot', console: { ...H3, selectedTargetId: 'retired-target-v9', jobs: [failedJob, moderatedJob] } } })
    try {
      await enterShoot(m)
      await check(`${surface}: unavailable persisted target is retained and says so`, async () => {
        assert.match(await m.renderedText(), classic ? /Target unavailable/ : /This model is not available/)
        const state = (await m.storage()).console
        assert.equal(state.selectedTargetId, 'retired-target-v9', 'selection is not silently replaced')
        assert.equal(state.selectedProviderId, 'comfyui-local')
      })
      await check(`${surface}: unavailable target disables Generate`, async () => {
        assert.equal(await generateDisabled(m), true)
        assert.ok(!(await m.sentRequests()).some(r => r.url === '/submit'))
      })
      await check(`${surface}: failure badges use finite reason language`, async () => {
        const text = await m.renderedText()
        assert.match(text, /Generation failed/)
        if (classic) assert.match(text, /Moderated/, 'moderation stays distinguishable')
      })
      await check(`${surface}: raw vendor prose is not rendered directly in the card`, async () => {
        assert.doesNotMatch(await m.renderedText(), /VENDOR-PROSE|C:\/secret/)
      })
      if (!classic) {
        await check('raw vendor detail is retained only behind an explicit diagnostic action', async () => {
          // Design change w3-video / board E12 (not a weakened check): the take is a numbered strip tile named "Take N, failed".
          await m.page.getByRole('button', { name: /^Take \d+, failed$/ }).first().click()
          await m.page.waitForTimeout(200)
          assert.doesNotMatch(await m.renderedText(), /VENDOR-PROSE/)
          const diagnostics = await m.page.evaluate(() => [...document.querySelectorAll('[data-diagnostic]')].map(e => ({ tag: e.tagName, text: e.textContent })))
          assert.ok(diagnostics.some(d => d.tag === 'DETAILS' && /VENDOR-PROSE/.test(d.text)), 'collapsed details hold the retained detail')
          assert.ok(diagnostics.some(d => d.tag === 'BUTTON' && /Copy error/.test(d.text)), 'copy diagnostic action exists')
          const stored = (await m.storage()).console.jobs.find(j => j.id === 'studio:failed')
          assert.equal(stored.rawVendorDetail, 'VENDOR-PROSE C:/secret/path', 'raw vendor detail is retained in state')
        })
      }
      await check(`${surface}: no runtime errors`, () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }

  // ---- selected identity is separate from frozen job identity ---------------
  {
    const m = await mount(target, { classic: true, seed: { console: { ...H3, jobs: [queuedJob] } } })
    try {
      await enterShoot(m)
      // The fixture row is old persisted data (providerLabel 'This PC', stored before the label became "Local").
      await check('job card shows the provider and target labels captured at submission; an old stored "This PC" is shown as "Local"', async () => {
        const text = await m.renderedText()
        assert.match(text, /Local · H3/)
        assert.doesNotMatch(text, /This PC/)
        assert.equal((await m.storage()).console.jobs.find(j => j.id === 'studio:owned').providerLabel, 'This PC', 'the stored row itself is not rewritten')
      })
      await check('switching the selected provider never rewrites a frozen job identity', async () => {
        await m.page.locator('select[data-select="comfyui-local"]').first().selectOption('flux3-managed')
        await m.page.waitForFunction(() => window.__storage.console && window.__storage.console.selectedProviderId === 'flux3-managed')
        const state = (await m.storage()).console
        const job = state.jobs.find(j => j.id === 'studio:owned')
        assert.equal(job.providerId, 'comfyui-local')
        assert.equal(job.targetId, 'minimax-h3-t2v')
        assert.match(await m.renderedText(), /Local · H3/)
      })
      await check('the FLUX form keeps its mode tabs after switching to FLUX', async () => {
        const buttons = await m.page.evaluate(() => [...document.querySelectorAll('button')].map(b => b.textContent.trim()))
        for (const tab of ['Text', 'Image', 'Keyframes', 'Continue']) assert.ok(buttons.includes(tab), tab)
      })
    } finally { await m.close() }
  }

  // ---- frozen entries carry identity; rate-limit and busy stay queue states --
  for (const [label, error, words] of [
    ['rate limiting', 'You can only make one attempt per minute', /took another submission first/],
    ['provider busy', 'You already have a generation running', /one clip at a time/]
  ]) {
    const m = await mount(target, { classic: true, seed: { console: FLUX }, rest: new Function('url', `if (url === '/submit') return { error: ${JSON.stringify(error)} }`) })
    try {
      await enterShoot(m)
      await m.page.getByRole('button', { name: /^Generate/ }).first().click()
      await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
      // Persistence is debounced; wait for the requeued entry to be stored.
      await m.page.waitForFunction(() => (window.__storage.console?.pending || []).length === 1 && window.__storage.console.lastSubmitAt > 0)
      await check(`${label} stays distinguishable: the entry is requeued with its frozen identity, not failed`, async () => {
        assert.match(await m.renderedText(), words)
        const state = (await m.storage()).console
        assert.equal(state.pending.length, 1)
        assert.equal(state.pending[0].providerId, 'flux3-managed')
        assert.equal(state.pending[0].targetId, 'text-to-video')
        assert.deepEqual(state.jobs, [])
      })
    } finally { await m.close() }
  }

  // ---- no hardcoded provider-specific target id -----------------------------
  {
    const renamed = plain(catalogs())
    for (const p of renamed.generation.providers) for (const t of p.targets) if (t.id === 'minimax-h3-t2v') t.id = 'acme-renamed-t2v'
    const m = await mount(target, { classic: true, catalogs: renamed, seed: { console: { ...H3, selectedTargetId: 'acme-renamed-t2v' } } })
    try {
      await enterShoot(m)
      await check('no provider-specific target id is baked into the renderer (renamed catalog target behaves the same)', async () => {
        const health = (await m.sentRequests()).filter(r => r.url === '/generation/health').map(r => r.body.target_id)
        assert.ok(health.includes('acme-renamed-t2v'), JSON.stringify(health))
        assert.doesNotMatch(await m.renderedText(), /Target unavailable/)
        const controls = await m.page.evaluate(() => [...document.querySelectorAll('[data-testid^="fsh-ctl-"]')].map(e => e.dataset.testid).sort())
        assert.deepEqual(controls, ['fsh-ctl-aspect_ratio', 'fsh-ctl-duration_seconds', 'fsh-ctl-megapixels', 'fsh-ctl-seed'])
      })
    } finally { await m.close() }
  }
})
