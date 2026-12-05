'use strict'

// w27-catalog item 3 (maintainer decision: a user's own LoRAs show in the LoRA browser; nothing of ours is
// listed or suggested). Mounts the Image page with the PUBLISHED builder catalog (the tree's
// dashboard/image_builder/krea2-builder-catalog.v1.json, passed with --catalog) and a fake LoRA library that answers
// like the tree's /projects/image-producer/loras on a fresh install: the user's files from ComfyUI's models/loras,
// nothing else. What must hold:
// - the LoRA browser lists exactly the user's LoRAs (no catalog row, no "not installed" suggestion);
// - picking one adds a row and Generate sends it in render_spec.loras with its exact file name.
// Usage: node checks/catalog-user-loras.cjs <plugin.js> [--catalog <tree catalog json>] [--shots <dir>]
// w28-fix (gate 189: run-gate.sh calls every top-level check as `node <check> plugin.js`): without --catalog the check
// derives the published tree catalog itself, with the strip scripts/build-catalog.py strip_characters applies to the
// repo catalog (options [], axes without an option dropped, palette and key_aliases dropped). The repo catalog passed
// as --catalog keeps the artist's own LoRAs by design and must fail here.

const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { mount, runSuite, decideNoProject, generationCatalog } = require('./lib/mount.cjs')

const target = process.argv[2]
const arg = name => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : null }
const CATALOG = arg('--catalog')
const SHOTS = arg('--shots')
if (!target) throw new Error('usage: node checks/catalog-user-loras.cjs <plugin.js> [--catalog <tree catalog json>] [--shots <dir>]')
const REPO_CATALOG = path.join(__dirname, '..', 'backend', 'film-suite', 'dashboard', 'image_builder', 'krea2-builder-catalog.v1.json')
/** The published tree's builder catalog, as build-catalog.py strip_characters writes it. */
function treeCatalog() {
  const catalog = JSON.parse(fs.readFileSync(REPO_CATALOG, 'utf8'))
  catalog.options = []
  catalog.axes = (catalog.axes || []).filter(axis => catalog.options.some(o => o.axis === axis))
  delete catalog.palette; delete catalog.key_aliases
  return catalog
}
const USER = ['my_ink_style.safetensors', 'people/portrait_light_v3.safetensors']

const fakeRest = (url, opts) => {
  const S = window.__state
  const body = (opts && opts.body) || {}
  if (url === '/projects/image-producer/loras') return { schema: 'studio.image-loras/1', state: 'ready', loras: [
    { name: 'my_ink_style.safetensors', installed: true, known: false, label: 'my_ink_style', base_model: 'Krea 2', triggers: ['inkwash'], has_preview: false, civitai: 'none', folder: '' },
    { name: 'people/portrait_light_v3.safetensors', installed: true, known: false, label: 'portrait_light_v3', base_model: 'Krea 2', triggers: ['soft key light'], has_preview: false, civitai: 'none', folder: 'people' }
  ] }
  if (url === '/projects/image-producer/lora-thumbs') return { thumbs: Object.fromEntries((body.names || []).map(n => [n, null])) }
  if (url === '/projects/image-producer/lora-info') return { name: body.name, civitai: 'none', examples: [], triggers: [], base_model: 'Krea 2', link: null }
  if (url === '/projects/image-producer/submit') {
    S.submits = (S.submits || []).concat([body])
    return { image_producer_job_id: 'imgjob_' + String(S.submits.length).padStart(32, '0'), state: 'queued', render_spec: body.render_spec }
  }
  if (url === '/projects/image-producer/status') return { image_producer_job_id: body.image_producer_job_id, state: 'failed' }
  return undefined
}
const MODEL_CATALOG = { schema: 'studio.model-catalog/1', families: [
  { id: 'krea2', label: 'Krea 2', kind: 'image', variants: [{ id: 'turbo', label: 'Turbo', presets: [], files: {}, health: { state: 'ready', selectable: true }, suite_targets: ['krea2-turbo'] }] }
] }
const q = id => `[data-testid="${id}"]`

void runSuite('w27-catalog-user-loras', async check => {
  const image = CATALOG ? JSON.parse(fs.readFileSync(CATALOG, 'utf8')) : treeCatalog()
  image.sampling = { samplers: ['euler'], schedulers: ['simple'], batch_max: 1 }
  const rest = new Function('url', 'opts', `if (url === '/models/catalog') return ${JSON.stringify(MODEL_CATALOG)}\nreturn (${fakeRest.toString()})(url, opts)`)
  const m = await mount(target, { seed: { 'filmSuite.page.module': 'image' }, rest, catalogs: { generation: generationCatalog(), image } })
  try {
    await decideNoProject(m)
    await m.page.getByTestId('fim-generate').waitFor()
    await check('the LoRA browser lists exactly the user\'s ComfyUI LoRAs, nothing bundled or not installed', async () => {
      if (!(await m.page.locator(q('fim-lora-add')).count())) await m.page.click(q('fim-lora') + ' .fw-sec-h')
      await m.page.click(q('fim-lora-add'))
      await m.page.locator(q('lrb-tile')).first().waitFor()
      const tiles = await m.page.$$eval(q('lrb-tile'), els => els.map(e => ({ name: e.dataset.name, missing: e.classList.contains('is-missing') })))
      assert.deepEqual(tiles.map(t => t.name).sort(), [...USER].sort(), JSON.stringify(tiles))
      assert.ok(tiles.every(t => !t.missing), 'no "not installed" suggestion')
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await m.page.screenshot({ path: path.join(SHOTS, 'w27-lora-browser-user-only-1600.png') }) }
    })
    await check('picking a user LoRA applies it: Generate sends its exact file name', async () => {
      await m.page.click(`[data-testid="lrb-tile"][data-name="${USER[1]}"]`)
      await m.page.click(q('lrb-add'))
      await m.page.waitForFunction(() => document.querySelector('[data-testid="lrb-add"]').textContent === 'Added')
      await m.page.keyboard.press('Escape')
      await m.page.locator(q('lora-browser')).waitFor({ state: 'detached' })
      const rows = await m.page.$$eval(q('fim-lora-row'), els => els.map(e => e.dataset.file))
      assert.deepEqual(rows, [USER[1]])
      await m.page.fill(q('fim-prompt') + ' textarea', 'a lighthouse at dusk')
      await m.page.click(q('fim-generate'))
      await m.page.waitForFunction(() => (window.__state.submits || []).length > 0)
      const sub = await m.page.evaluate(() => window.__state.submits[0])
      assert.deepEqual(sub.render_spec.loras.map(l => l.file), [USER[1]])
    })
    assert.deepEqual(m.errors, [])
  } finally { await m.close() }
})
