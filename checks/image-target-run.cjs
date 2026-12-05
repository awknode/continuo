'use strict'
// Lane w3-image item 2: Create on a catalog target - Generate × N (the target's run.batch, 1-8) and the
// LoRAs section showing only what run.loras allows. "rendered": rows are added from the engine's LoRA list
// and sent as {file, strength} with batch in /workflow-submit; "wired" (w39-face 6): offered the same, the evidence
// only as tooltip; "unsupported": "Not available" + the reason, no add, nothing sent. Run: node checks/image-target-run.cjs desktop/film-suite/plugin.js
const assert = require('assert')
const { mount, runSuite, decideNoProject } = require('./lib/mount.cjs')
const JOB = 'imgjob_' + '1'.repeat(32)
const controls = [{ id: 'steps', kind: 'integer', label: 'Steps', min: 1, max: 50, step: 1, default: 8 }]
const desc = (target, loras) => ({ descriptor_version: 1, target_id: target, availability: 'runnable', request_schema: 'studio.image-workflow-request/1', controls, media_roles: [],
  capabilities: { create: true, edit: false, effective_prompt: true }, output: { kind: 'image', format: 'png', size_policy: 'explicit' },
  run: { batch: { min: 1, max: 8, seed: 'seed + index' }, loras } })
const rendered = { state: 'rendered', available: true, family: 'Anima', max: 32, strength: { min: 0, max: 2 }, roles: ['model'], reason: 'Rendered with style-f on 2026-10-21' }
// Design change w39-face 6 (not a weakened check): a wired target without a render record is offered (state "wired"),
// its evidence only in the tooltip; an unsupported target keeps its reason and sends nothing.
const wired = { state: 'wired', available: true, family: 'FLUX.3 Klein', max: 32, strength: { min: 0, max: 2 }, roles: ['model'], reason: 'No render with a FLUX.3 Klein LoRA on record' }
// Changed by w39-p2-open: Ideogram 4 now takes LoRAs; this fixture row keeps exercising the unsupported state with the
// one technical reason the backend still gives (a subscription model has nothing local to load a LoRA into).
const unsupported = { state: 'unsupported', available: false, family: 'Ideogram 4', reason: 'GPT Image is made by your ChatGPT (Codex) subscription; it takes no LoRA' }
const variant = (id, label, target, loras) => ({ id, label, presets: [], files: {}, health: { state: 'ready', selectable: true }, suite_targets: [target], workflow: desc(target, loras) })
const catalog = { schema: 'studio.model-catalog/1', families: [
  { id: 'anima', label: 'Anima', kind: 'image', variants: [variant('create', 'Create', 'anima-create-v1', rendered)] },
  { id: 'flux3_klein', label: 'FLUX.3 Klein', kind: 'image', variants: [variant('create', 'Create', 'flux3-klein-create-v1', wired)] },
  { id: 'ideogram4', label: 'Ideogram 4', kind: 'image', variants: [variant('create', 'Create', 'ideogram4-create-v1', unsupported)] }
] }
const rest = new Function('url', 'opts', `
  if (url === '/models/catalog') return ${JSON.stringify(catalog)}
  if (url === '/projects/image-producer/workflow-health') return { state: 'ready_static', inference_tested: false }
  if (url === '/projects/image-producer/loras') return { state: 'ready', loras: [{ name: 'anima/anima-style-f.safetensors', label: 'anima-style-f', base_model: 'Anima', has_preview: false, triggers: [] }] }
  if (url === '/projects/image-producer/workflow-submit') return { image_producer_job_id: '${JOB}', target_id: opts.body.target_id, state: 'queued', request_contract: opts.body.schema, sent_prompt: null }
  if (url === '/projects/image-producer/status') return { image_producer_job_id: '${JOB}', state: 'published', request_contract: 'studio.image-workflow-request/1', sent_prompt: 'x', picture: 'available' }
  if (url === '/projects/image-producer/picture') return { mime_type: 'image/png', width: 2, height: 2, data_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwHwyBNAMDAE/vB/k0W6CYAAAAAElFTkSuQmCC' }
`)
void runSuite('image-target-run', async check => {
  const m = await mount(process.argv[2], { clock: true, seed: { 'filmSuite.page.module': 'image' }, rest })
  await decideNoProject(m)
  try {
    const pick = async id => { await m.page.getByTestId('fim-family').click(); await m.page.locator(`[data-family="${id}"]`).click(); await m.page.waitForTimeout(200) }
    await pick('anima')
    await check('Generate × N offers 1-8 from the target run block, beside Generate', async () => {
      const opts = await m.page.locator('[data-testid="fim-batch-n"] option').allTextContents()
      assert.deepEqual(opts, ['× 1', '× 2', '× 3', '× 4', '× 5', '× 6', '× 7', '× 8'])
      const g = await m.page.getByTestId('fim-generate').boundingBox(), n = await m.page.getByTestId('fim-batch-n').boundingBox()
      assert.ok(n.x >= g.x + g.width - 1 && Math.abs(n.y + n.height / 2 - (g.y + g.height / 2)) <= 4 && n.height >= 24, JSON.stringify({ g, n }))
      await m.page.locator('[data-testid="fim-batch-n"] select').selectOption('3')
    })
    await check('rendered LoRAs: the section adds rows from the engine list with strength', async () => {
      const sec = m.page.getByTestId('fim-target-lora')
      assert.equal(await sec.getAttribute('class').then(c => /is-rendered/.test(c)), true)
      await m.page.getByTestId('fim-target-lora-add').click()
      await m.page.locator('[data-testid="lora-browser"] [data-name="anima/anima-style-f.safetensors"], [data-testid="lora-row"]').first().waitFor({ timeout: 5000 }).catch(() => {})
      const add = m.page.locator('[data-testid="lora-browser"] button', { hasText: /^Add$/ }).first()
      if (await add.count()) await add.click(); else await m.page.locator('[data-testid="lora-browser"] [role="option"], [data-testid="lora-browser"] li').first().dblclick()
      await m.page.keyboard.press('Escape').catch(() => {})
      await m.page.getByTestId('fim-target-lora-row').first().waitFor({ timeout: 4000 })
      await m.page.getByTestId('fim-target-lora-strength').locator('input').fill('0.8'); await m.page.keyboard.press('Enter')
    })
    await m.page.getByTestId('fim-prompt').locator('textarea').fill('a painterly harbour')
    await m.page.waitForFunction(() => window.__requests.some(r => r.url.endsWith('/workflow-health')))
    await m.page.getByTestId('fim-generate').click()
    await m.page.waitForFunction(() => window.__requests.some(r => r.url.endsWith('/workflow-submit')))
    await check('the submit carries batch 3 and the LoRA {file, strength 0.8}', async () => {
      const body = await m.page.evaluate(() => window.__requests.find(r => r.url.endsWith('/workflow-submit')).body)
      assert.equal(body.batch, 3)
      assert.deepEqual(body.loras, [{ file: 'anima/anima-style-f.safetensors', strength: 0.8 }])
    })
    await pick('flux3_klein')
    await check('wired LoRAs: offered like rendered (Add, rows), the evidence line only as the tooltip, no prose', async () => {
      const sec = m.page.getByTestId('fim-target-lora')
      assert.equal(await sec.getAttribute('class').then(c => /is-wired/.test(c)), true)
      assert.equal(await m.page.getByTestId('fim-target-lora-add').count(), 1)
      assert.equal(await m.page.getByTestId('fim-target-lora-why').count(), 0)
      assert.equal(await m.page.getByTestId('fim-target-lora-evidence').getAttribute('title'), 'No render with a FLUX.3 Klein LoRA on record')
      assert.doesNotMatch(await sec.innerText(), /render|record|Not proven/i)
    })
    await pick('ideogram4')
    await check('unsupported LoRAs: "Not available" with the reason, no add, nothing sent', async () => {
      const why = m.page.getByTestId('fim-target-lora-why')
      if (!(await why.isVisible())) await m.page.getByTestId('fim-target-lora').locator('.fw-sec-h').click()
      assert.equal(await why.getAttribute('data-state'), 'unsupported')
      assert.match(await why.innerText(), /^Not available · GPT Image is made by your ChatGPT \(Codex\) subscription; it takes no LoRA/)
      assert.equal(await m.page.getByTestId('fim-target-lora-add').count(), 0)
      const n0 = await m.page.evaluate(() => window.__requests.filter(r => r.url.endsWith('/workflow-submit')).length)
      await m.page.getByTestId('fim-generate').click()
      await m.page.waitForFunction(n => window.__requests.filter(r => r.url.endsWith('/workflow-submit')).length > n, n0)
      const body = await m.page.evaluate(() => window.__requests.filter(r => r.url.endsWith('/workflow-submit')).at(-1).body)
      assert.equal(body.loras, undefined)
      assert.equal(body.target_id, 'ideogram4-create-v1')
    })
  } finally { await m.close() }
})
