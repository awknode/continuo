'use strict'
const assert = require('assert')
const { mount, enterShoot, runSuite, catalogs, importCandidate } = require('./lib/mount.cjs')
const fixture = catalogs()
const provider = { id: 'test-cloud', label: 'Catalog-only service', display_label: 'Catalog-only service', location: 'cloud', icon: 'cloud', descriptor_version: 1, targets: [{
  id: 'unseen-editor', label: 'Catalog-only director', descriptor_version: 1, input_kind: 'text_to_video', form_kind: 'controls', state_binding: 'catalog', request_contract: 'versioned', mode: 'text_to_video',
  capabilities: { keyframes: true, continuation: false, version: false, generated_audio: false, grounding: false, cancel: true }, cost: { kind: 'unknown', label: 'Test cost from catalog' }, eta_label: 'about 2 min', max_active: 1,
  admission: { max_active_studio_jobs: 1, min_submit_interval_seconds: 0 }, output: { kind: 'video' }, controls: [
    { id: 'prompt', kind: 'textarea', required: true, label: 'Prompt', summary_format: null },
    { id: 'camera_speed', kind: 'integer', min: 1, max: 9, step: 1, default: 3, label: 'Camera speed', summary_format: 'speed {value}' },
    { id: 'camera_style', kind: 'select', options: ['gentle', 'sharp'], default: 'gentle', label: 'Camera style', summary_format: '{value}' },
    { id: 'guide_picture', kind: 'image', max: 1, label: 'Guide picture', summary_format: null }
  ]
}] }
fixture.generation.providers.push(provider)
// 'filmSuite.shoot.sections': lane w10-video item 3, the sections start collapsed; the declared controls live inside Generation.
const seed = { 'filmSuite.shoot.sections': { generation: true }, console: { selectedProviderId: provider.id, selectedTargetId: provider.targets[0].id, queueSchemaVersion: 2 }, 'filmSuite.shoot.targetDrafts': { 'test-cloud|unseen-editor': { prompt: 'Test a catalog-only model', values: {}, media: {} } } }
void runSuite('catalog-only-model', async check => {
  await check('catalog image presentation keeps Media headings callable for both profiles and absent specs', () => {
    const { hooks } = importCandidate(process.argv[2])
    assert.match(hooks.mediaHeading({ kind: 'image', spec: { profile: 'turbo' } }, Date.now()), /^Picture · Krea 2 Turbo/)
    assert.match(hooks.mediaHeading({ kind: 'image', spec: { profile: 'raw' } }, Date.now()), /^Picture · Krea 2 Raw/)
    assert.match(hooks.mediaHeading({ kind: 'image' }, Date.now()), /^Picture/)
  })
  const m = await mount(process.argv[2], { catalogs: fixture, seed })
  try {
    await enterShoot(m)
    await check('unseen provider and target appear from fake catalog only', async () => {
      // Lane w10-video item 1 (board E10): no Runs on select; the Model option names its provider (title) in the Cloud · paid group.
      const opt = await m.page.evaluate(id => { const o = [...document.querySelectorAll('[data-testid="fsh-target"] option')].find(x => x.dataset.provider === id); return o && { group: o.closest('optgroup').label, title: o.title, text: o.textContent } }, provider.id)
      assert.ok(opt, 'the unseen provider has a Model entry')
      assert.match(opt.title, /Catalog-only service/)
      assert.match(opt.text, /Catalog-only director/)
      assert.equal(opt.group, 'Cloud · paid')
    })
    await check('two controls render declared types, defaults, bounds and options', async () => {
      const speed = m.page.locator('[data-testid="fsh-ctl-camera_speed"]')
      assert.equal(await speed.getAttribute('min'), '1'); assert.equal(await speed.getAttribute('max'), '9'); assert.equal(await speed.inputValue(), '3')
      assert.equal(await m.page.locator('[data-testid="fsh-ctl-camera_style"]').inputValue(), 'gentle')
    })
    await check('the declared media role renders without a provider switch', async () => {
      assert.equal(await m.page.locator('[data-slot-id="guide_picture"]').count(), 1)
      assert.match(await m.renderedText(), /Guide picture/)
    })
    await check('keyframe capability shows the existing editable keyframe editor', async () => {
      assert.equal(await m.page.locator('[data-testid="fsh-work"]').count(), 1)
      assert.match(await m.page.locator('[data-testid="fsh-work"]').innerText(), /keyframe/i)
    })
    await check('cost and time are declared data, not provider constants', async () => {
      assert.match(await m.page.locator('[data-testid="fsh-foot-line"]').innerText(), /Test cost from catalog/)
      assert.match(await m.page.locator('[data-testid="fsh-foot-line"]').getAttribute('title'), /2 min/)
    })
    await check('no renderer errors for the catalog-only model', () => assert.deepEqual(m.errors, []))
  } finally { await m.close() }
  const running = structuredClone(seed)
  running.console.jobs = [{ id: 'studio:test-owned', status: 'running', providerId: provider.id, targetId: provider.targets[0].id, providerJobId: 'test-prompt', rowContract: 4, expectedProjectId: null, outcome: 'accepted', startedAt: Date.now(), name: 'Catalog-only take' }]
  const live = await mount(process.argv[2], { catalogs: fixture, seed: running, rest: async (url, opts) => {
    if (url === '/cancel') return { details: { id: opts.body.id, status: 'cancelled', provider_id: 'test-cloud', target_id: 'unseen-editor' } }
    if (url === '/poll') return { details: { id: opts.body.id, status: 'running' } }
  } })
  try {
    await enterShoot(live)
    await live.page.locator('[data-testid="fsh-work-toggle"] button[data-view="take"]').click()
    await check('cancel capability shows a working Stop (Cancel) action for an owned take', async () => {
      await live.page.locator('[data-testid="fsh-cancel"]').click()
      await live.page.waitForFunction(() => window.__requests.some(request => request.url === '/cancel'))
      const request = (await live.sentRequests()).find(request => request.url === '/cancel')
      assert.deepEqual(request.body, { id: 'studio:test-owned', expected_project_id: null })
      await live.page.waitForFunction(() => (window.__storage.console.jobs || []).some(job => job.id === 'studio:test-owned' && job.status === 'cancelled'))
    })
    await check('no renderer errors for generic cancellation', () => assert.deepEqual(live.errors, []))
  } finally { await live.close() }
})
