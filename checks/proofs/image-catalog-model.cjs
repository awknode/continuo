'use strict'
// Mounted acceptance of the shared Image descriptor binding. No live I/O.
// Usage: node checks/proofs/image-catalog-model.cjs desktop/film-suite/plugin.js
const assert = require('assert')
const { spawnSync } = require('child_process')
const { mount, catalogs, runSuite, ROOT } = require('../lib/mount.cjs')
const python = process.env.HERMES_PYTHON || 'python'
const script = 'import importlib.util,json,sys; from pathlib import Path; p=Path(sys.argv[1])/"backend/film-suite/dashboard/generation/model_catalog.py"; s=importlib.util.spec_from_file_location("proof_catalog",p); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); c=m.load_catalog(); found={k:{"names":set()} for k in m.FOLDER_KINDS}; [found[v["folder"]]["names"].update(v["names"]) for f in c["families"] for a in f["variants"] for v in a["files"].values()]; print(json.dumps(m.public_catalog(c,found,set(m.required_classes(c)),"offline")))'
const result = spawnSync(python, ['-c', script, ROOT], { encoding: 'utf8' })
if (result.status !== 0) throw new Error(result.stderr)
const publicCatalog = JSON.parse(result.stdout)
const family = publicCatalog.families.find(f => f.id === 'qwen_image_2_1')
const descriptors = family.variants.map(v => v.workflow)
void runSuite('image-catalog-model-acceptance', async check => {
  for (const advertised of [false, true]) {
    const projected = structuredClone(publicCatalog)
    if (advertised) {
      // Retain the original advertised-target axis as a catalog-only regression.
      // It does not register or execute any production route.
      const qwen = projected.families.find(f => f.id === family.id)
      for (const variant of qwen.variants) variant.suite_targets = [variant.workflow.target_id]
    }
    const fake = new Function('url', 'opts', `if (url === '/models/catalog') return ${JSON.stringify(projected)}`)
    const m = await mount(process.argv[2], { seed: { 'filmSuite.page.module': 'image' }, catalogs: catalogs(), rest: fake })
    try {
      await m.page.getByTestId('fim-family').waitFor()
      await m.page.getByTestId('fim-family').click()
      const option = m.page.locator(`[data-testid="fim-family-option"][data-family="${family.id}"]`)
      await check(`catalog ${advertised ? 'advertised' : 'actual'}: family appears, health cannot be blamed on missing files`, async () => {
        assert.equal(await option.count(), 1)
        assert.equal(projected.families.find(f => f.id === family.id).variants.every(v => v.health.state === 'ready'), true)
        assert.match(await option.innerText(), /Qwen-Image 2.1/)
      })
      for (const descriptor of descriptors) {
        await check(`${descriptor.target_id} (${advertised ? 'advertised' : 'actual'}): family can be selected in Image`, async () => {
          if (!(await option.count())) await m.page.getByTestId('fim-family').click()
          assert.equal(await option.isEnabled(), true, 'Image still disables this catalog family')
          await option.click()
          const variant = projected.families.find(f => f.id === family.id).variants.find(v => v.workflow.target_id === descriptor.target_id)
          await m.page.locator(`[data-preset="${variant.id}"]`).click()
          assert.equal(await m.page.locator(`[data-preset="${variant.id}"]`).getAttribute('aria-pressed'), 'true')
          assert.match(await m.page.getByTestId('fim-family').innerText(), /Qwen-Image 2.1/)
        })
        await check(`${descriptor.target_id} (${advertised ? 'advertised' : 'actual'}): enhancer control is visible`, async () => {
          assert.ok(await m.page.getByRole('checkbox', { name: 'Enhance prompt', exact: true }).count()
            || await m.page.getByRole('switch', { name: 'Enhance prompt', exact: true }).count()
            || await m.page.getByRole('button', { name: 'Enhance prompt', exact: true }).count(), 'Declared enhancer control is absent')
        })
      }
      await check(`catalog ${advertised ? 'advertised' : 'actual'}: no renderer error and no generation request`, async () => {
        assert.deepEqual(m.errors, [])
        assert.equal((await m.sentRequests()).filter(r => r.url === '/submit' || r.url.endsWith('/submit') || r.url.endsWith('/workflow-submit')).length, 0)
      })
    } finally { await m.close() }
  }
})
