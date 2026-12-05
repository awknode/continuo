'use strict'
const assert = require('assert')
const { mount, runSuite, decideNoProject } = require('./lib/mount.cjs')
const TARGET = 'test-picture-create'
const JOB = 'imgjob_' + '1'.repeat(32)
const SOURCE = 'imgjob_' + '2'.repeat(32)
const controls = [
  { id: 'iterations', kind: 'integer', label: 'Iterations', min: 2, max: 18, step: 2, default: 6 },
  { id: 'gain', kind: 'number', label: 'Gain', min: 0, max: 4, step: 0.25, default: 1.25 },
  { id: 'format', kind: 'select', label: 'Output format', options: ['square', 'portrait'], default: 'square' },
  { id: 'prompt_enhancer', kind: 'boolean', label: 'Enhance prompt', default: false },  // Changed by w17-img073 (IMG-073: an enhancer is a manual checkbox, off by default)
  { id: 'negative', kind: 'textarea', label: 'Negative prompt', default: '' }
]
const descriptor = { descriptor_version: 1, target_id: TARGET, availability: 'runnable', request_schema: 'studio.image-workflow-request/1', controls,
  media_roles: [{ id: 'references', label: 'References', kind: 'image', min: 0, max: 2, roles: ['identity', 'style'] }],
  capabilities: { create: true, edit: false, effective_prompt: true }, output: { kind: 'image', format: 'png', size_policy: 'explicit' } }
const variant = { id: 'create', label: 'Create', presets: [], files: {}, health: { state: 'ready', selectable: true }, suite_targets: [TARGET], workflow: descriptor }
const editVariant = { ...variant, id: 'edit', label: 'Edit', suite_targets: ['test-picture-edit'], workflow: { ...descriptor, target_id: 'test-picture-edit', capabilities: { create: false, edit: true, effective_prompt: true }, output: { ...descriptor.output, size_policy: 'first_reference' }, media_roles: [{ id: 'target', label: 'Edit target', kind: 'image', min: 1, max: 1, roles: ['target'] }, ...descriptor.media_roles] } }
const catalog = { schema: 'studio.model-catalog/1', families: [{ id: 'never-seen-picture', label: 'Unseen Picture', kind: 'image', variants: [variant, editVariant] }] }
const rest = new Function('url', 'opts', `
  if (url === '/models/catalog') return ${JSON.stringify(catalog)}
  if (url === '/projects/image-producer/contexts') return { contexts: [{ context_id: 'imgctx_'+'3'.repeat(32), works: [{ work_id: 'imgwork_'+'4'.repeat(32), title: 'Owned reference', saved_revisions: [{ revision_id: 'imgrev_'+'5'.repeat(32), image_producer_job_id: '${SOURCE}' }] }] }] }
  if (url === '/projects/image-producer/workflow-health') return { state: 'ready_static', inference_tested: false }
  if (url === '/projects/image-producer/workflow-submit') return { image_producer_job_id: '${JOB}', target_id: opts.body.target_id, state: 'queued', request_contract: opts.body.schema, sent_prompt: null }
  if (url === '/projects/image-producer/status') return { image_producer_job_id: '${JOB}', target_id: '${TARGET}', state: 'published', request_contract: 'studio.image-workflow-request/1', sent_prompt: 'ACTUAL request-owned output', picture: 'available' }
  if (url === '/projects/image-producer/picture') return { mime_type: 'image/png', width: 2, height: 2, data_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwHwyBNAMDAE/vB/k0W6CYAAAAAElFTkSuQmCC' }
`)
void runSuite('image-catalog-only-model', async check => {
  const m = await mount(process.argv[2], { clock: true, seed: { 'filmSuite.page.module': 'image' }, rest })
  await decideNoProject(m)  // suite-level project dialog is modal on first start
  try {
    await check('unhealthy descriptor family cannot be picked despite registered targets', async () => {
      const unhealthy = structuredClone(catalog)
      for (const v of unhealthy.families[0].variants) v.health = { state: 'missing', selectable: false, missing_files: ['fixture-required-model.bin'] }
      const blocked = await mount(process.argv[2], { seed: { 'filmSuite.page.module': 'image' }, rest: new Function('url', `if (url === '/models/catalog') return ${JSON.stringify(unhealthy)}`) })
      await decideNoProject(blocked)  // suite-level project dialog is modal on first start
      try {
        await blocked.page.getByTestId('fim-family').click()
        // WP6 M3: families that cannot run fold under "Not installed (n)"; open it to see the row.
        await blocked.page.getByTestId('fim-model-unavailable').click()
        assert.equal(await blocked.page.locator('[data-family="never-seen-picture"]').isEnabled(), false)
        assert.deepEqual(blocked.errors, [])
        assert.equal((await blocked.sentRequests()).filter(r => r.url.endsWith('/workflow-submit')).length, 0)
      } finally { await blocked.close() }
    })
    await m.page.getByTestId('fim-family').click()
    await check('catalog-only Image family is selectable', async () => {
      const option = m.page.locator('[data-family="never-seen-picture"]')
      assert.equal(await option.isEnabled(), true)
      await option.click()
      assert.match(await m.page.getByTestId('fim-family').innerText(), /Unseen Picture/)
    })
    await check('typed controls use descriptor defaults and bounds, not historical sampling', async () => {
      assert.equal(await m.page.getByRole('spinbutton', { name: 'Iterations', exact: true }).inputValue(), '6')
      assert.equal(await m.page.getByRole('spinbutton', { name: 'Iterations', exact: true }).getAttribute('aria-valuemax'), '18')  // WP6 M4: shared FwNumber (text field) carries its bounds as aria-valuemin/max
      assert.equal(await m.page.getByRole('spinbutton', { name: 'Gain', exact: true }).inputValue(), '1.25')
      // Changed by w17-img073 (IMG-073, artist's rule A-3192): the descriptor's enhancer starts unticked; ticking it is the only way on.
      assert.equal(await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).isChecked(), false)
      await m.page.getByRole('spinbutton', { name: 'Iterations', exact: true }).fill('10')
      await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).check()
      assert.equal(await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).isChecked(), true)
      await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).uncheck()
      await m.page.getByRole('combobox', { name: 'Output format', exact: true }).selectOption('portrait')
    })
    await check('ordered references bind owned job identities and declared roles', async () => {
      await m.page.getByTestId('fw-refs').locator('button').first().click()
      await m.page.getByRole('combobox', { name: 'Add References', exact: true }).selectOption(SOURCE)
      await m.page.getByRole('combobox', { name: 'References 1 role', exact: true }).selectOption('style')
    })
    // WP6 M4 screenshot of the target controls on shared widgets (only with SHOTS=dir).
    if (process.env.SHOTS) for (const [w, h] of [[1920, 1000], [900, 1000]]) { await m.page.setViewportSize({ width: w, height: h }); await m.page.waitForTimeout(150); await m.page.screenshot({ path: require('path').join(process.env.SHOTS, `wp6-target-controls-${w}.png`) }) }
    await check('branch-sensitive descriptor health gates Generate, never counts static readiness as inference', async () => {
      await m.page.getByTestId('fim-prompt').locator('textarea').fill('  Original text is NOT sent text.  ')
      await m.page.waitForFunction(() => window.__requests.some(r => r.url.endsWith('/workflow-health')))
      assert.equal(await m.page.getByTestId('fim-generate').getAttribute('aria-disabled'), null) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      const oldRest = rest;
      await m.setRest(new Function('url', 'opts', `if (url.endsWith('/workflow-health')) return { state: 'missing', inference_tested: false }; return (${oldRest.toString()})(url, opts)`))
      await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).check()
      await m.page.waitForFunction(() => window.__requests.filter(r => r.url.endsWith('/workflow-health')).at(-1)?.body.controls.prompt_enhancer === true)
      assert.equal(await m.page.getByTestId('fim-generate').getAttribute('aria-disabled'), 'true') /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      await m.setRest(rest)
      await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).uncheck()
      await m.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-testid="fim-generate"]'))) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    })
    await m.page.getByTestId('fim-generate').click()
    await m.page.waitForFunction(() => window.__requests.some(r => r.url.endsWith('/workflow-submit')))
    await check('generic submission preserves literal prompt and catalog values', async () => {
      const sent = (await m.sentRequests()).find(r => r.url.endsWith('/workflow-submit')).body
      assert.equal(sent.target_id, TARGET)
      assert.equal(sent.prompt, '  Original text is NOT sent text.  ')
      assert.equal(sent.controls.iterations, 10)
      assert.equal(sent.controls.prompt_enhancer, false)
      assert.equal(sent.controls.format, 'portrait')
      assert.deepEqual(sent.references, [{ image_producer_job_id: SOURCE, role: 'style' }])
      assert.equal('render_spec' in sent, false)
    })
    await m.page.getByTestId('fw-dock-tab-history').click() // w4-image: Info is the top of History
    await check('Info never labels original input as sent prompt while output is pending', async () => {
      assert.doesNotMatch(await m.page.getByTestId('fw-info-prompt').innerText(), /Original text/)
    })
    await m.page.clock.runFor(2000)
    await check('Info displays actual request-owned sent prompt after status', async () => {
      await m.page.getByTestId('fw-info-prompt').filter({ hasText: 'ACTUAL request-owned output' }).waitFor()
      assert.equal(await m.page.getByTestId('fw-info-prompt').innerText(), 'ACTUAL request-owned output')
      assert.deepEqual(m.errors, [])
    })
    await m.page.getByTestId('fw-dock-tab-controls').click() // w4-image: back to Settings (the presets live there)
    await check('descriptor Edit operation requires the target and orders it before references', async () => {
      await m.page.locator('[data-preset="edit"]').click()
      assert.equal(await m.page.getByTestId('fim-generate').getAttribute('aria-disabled'), 'true') /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      await m.page.getByRole('combobox', { name: 'Add Edit target', exact: true }).selectOption(SOURCE)
      await m.page.getByRole('combobox', { name: 'Add References', exact: true }).selectOption(SOURCE)
      await m.page.getByRole('combobox', { name: 'References 1 role', exact: true }).selectOption('identity')
      await m.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-testid="fim-generate"]'))) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      await m.page.getByTestId('fim-generate').click()
      await m.page.waitForFunction(() => window.__requests.filter(r => r.url.endsWith('/workflow-submit')).length === 2)
      const sent = (await m.sentRequests()).filter(r => r.url.endsWith('/workflow-submit')).at(-1).body
      assert.equal(sent.target_id, 'test-picture-edit')
      assert.deepEqual(sent.references, [{ image_producer_job_id: SOURCE, role: 'target' }, { image_producer_job_id: SOURCE, role: 'identity' }])
      assert.deepEqual(m.errors, [])
    })
  } finally { await m.close() }
})
