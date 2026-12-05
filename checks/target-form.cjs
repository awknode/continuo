'use strict'

// Behaviour check: provider/workflow selection and catalog-driven target
// controls (Task 13). Runs against any candidate (plugin.js or its bundle)
// through the __filmSuiteTestHooks seam and the mounted classic pane in
// Chromium with a fake rest. No source text is read.
//   - two selectors: Provider and Workflow / Model, driven by the catalog
//   - FLUX selection keeps its mode tabs and controls
//   - H3 renders the finite control schema read from the catalog (bounds and
//     options follow the catalog, not renderer constants)
//   - H3 hides grounding, version, keyframes, continuation, opening frame and
//     the optional-audio toggle; shows "Native generated audio" as text
//   - health badge says "Ready" for static-ready health, never
//     "generation healthy"
//   - H3 submit emits the versioned request contract with the literal prompt
//   - Generate creates/persists one client_request_id before dispatch
//   - switching targets retains each target's draft; the active form is
//     restored from storage on mount
//   - FLUX 63-second admission policy remains; H3 has no interval
//   - versioned destinations are directory + basename; projects require a
//     folder before Generate

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite, catalogs } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { hooks } = importCandidate(target)
const descriptorCatalog = catalogs().generation.providers.flatMap(provider => provider.targets.map(target => ({ ...target, provider_id: provider.id, provider_descriptor: provider })))
hooks.rememberGenerationCatalog?.(descriptorCatalog)
const fn = name => { assert.equal(typeof hooks[name], 'function', `missing exported hook: ${name}`); return hooks[name] }
const plain = value => JSON.parse(JSON.stringify(value))
const H3 = { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: '', queueSchemaVersion: 2 }
const FLUX = { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', prompt: '', mode: 'text_to_video', queueSchemaVersion: 2 }
const stored = m => m.page.evaluate(() => window.__storage.console)
const waitStored = (m, predicate, arg) => m.page.waitForFunction(([text, a]) => (0, eval)('(' + text + ')')(window.__storage.console || {}, a), [predicate.toString(), arg])
const buttons = m => m.page.evaluate(() => [...document.querySelectorAll('button')].map(b => ({ text: b.textContent.trim(), disabled: b.disabled })))
const generate = m => m.page.getByRole('button', { name: /^Generate/ }).first()
const labels = m => m.page.evaluate(() => [...document.querySelectorAll('label')].map(l => l.textContent.trim()))
const fields = m => m.page.evaluate(() => [...document.querySelectorAll('input,textarea,select')].map(e => ({ tag: e.tagName, label: e.getAttribute('aria-label') || '', placeholder: e.placeholder || '', min: e.min, max: e.max, type: e.type, options: e.tagName === 'SELECT' ? [...e.options].map(o => o.value) : null, value: e.value })))

void runSuite('target-form', async check => {
  // ---- pure destination helpers -------------------------------------------
  await check('project/projectless output gate', () => {
    const blocker = fn('generationOutputBlocker')
    const project = { project_id: 'prj_' + '1'.repeat(32) }
    // Maintainer review, spec change (Project decision 2, p5d-frm): a project without a folder of its own writes into the
    // project's output folder (the backend's), so an empty folder blocks nothing (was: 'No output folder').
    assert.equal(blocker(project, '', ''), '')
    assert.equal(blocker(project, '   ', ''), '')
    assert.equal(blocker(project, 'D:\\clips', ''), '')
    assert.equal(blocker(null, '', ''), '')
    assert.equal(blocker(null, '', 'shot'), 'File name without an output folder')
  })
  await check('directory/basename serialization', () => {
    const dest = (folder, name) => plain(fn('versionedOutputDestination')(folder, name))
    assert.deepEqual(dest('D:\\clips', 'shot'), { saveTo: 'D:\\clips', requestedBasename: 'shot.mp4' })
    assert.deepEqual(dest(' D:\\clips ', ''), { saveTo: 'D:\\clips', requestedBasename: 'video.mp4' })
    assert.deepEqual(dest('', ''), { saveTo: '', requestedBasename: '' })
    assert.deepEqual(dest('D:\\clips', 'shot.MP4'), { saveTo: 'D:\\clips', requestedBasename: 'shot.MP4' })
  })
  await check('selector label follows the provider: Workflow for this PC, Model otherwise', () => {
    const label = fn('targetSelectorLabel')
    assert.equal(label('comfyui-local'), 'Workflow')
    assert.equal(label('flux3-managed'), 'Model')
  })
  await check('health label is Ready for static-ready health and never "generation healthy"', () => {
    const label = fn('generationHealthLabel')
    const ready = { provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', state: 'ready_static' }
    assert.equal(label(ready, true, 'comfyui-local', 'minimax-h3-t2v'), 'Ready')
    for (const state of ['ready_static', 'unreachable', 'unverified_runtime', 'misconfigured'])
      assert.doesNotMatch(String(label({ ...ready, state }, true, 'comfyui-local', 'minimax-h3-t2v')), /generation healthy/i)
  })

  // ---- H3 form ------------------------------------------------------------
  {
    const m = await mount(target, { classic: true, seed: { console: { ...H3, h3Prompt: 'Restored H3 words' } }, rest: async url => { if (url === '/submit') return new Promise(() => {}) } })
    try {
      await enterShoot(m)
      await check('two selectors: Provider and Workflow, driven by the catalog', async () => {
        const l = await labels(m)
        assert.ok(l.includes('Provider'), JSON.stringify(l))
        assert.ok(l.includes('Workflow'), JSON.stringify(l))
        const selects = (await fields(m)).filter(f => f.tag === 'SELECT' && f.options && f.options.includes('comfyui-local'))
        const providers = [...new Set(catalogs().generation.providers.map(p => p.id))].sort()
        assert.deepEqual([...selects[0].options].sort(), providers)
      })
      await check('the active H3 form is restored from storage on mount', async () => {
        assert.equal(await m.page.locator('textarea').first().inputValue(), 'Restored H3 words')
      })
      await check('H3 renders the catalog control schema (bounds and options from the catalog)', async () => {
        const h3 = catalogs().generation.providers.flatMap(p => p.targets).find(t => t.id === 'minimax-h3-t2v')
        const byId = Object.fromEntries(h3.controls.map(c => [c.id, c]))
        const f = await fields(m)
        const duration = f.find(x => x.label === 'Duration (s)')
        assert.equal(Number(duration.min), byId.duration_seconds.min)
        assert.equal(Number(duration.max), byId.duration_seconds.max)
        const seed = f.find(x => x.label === 'Seed')
        assert.equal(Number(seed.max), byId.seed.max)
        assert.deepEqual(f.find(x => x.label === 'Aspect').options.filter(Boolean), byId.aspect_ratio.options)
      })
      await check('H3 hides unsupported FLUX controls and shows native audio as information', async () => {
        const text = await m.renderedText()
        const b = (await buttons(m)).map(x => x.text)
        for (const tab of ['Text', 'Image', 'Keyframes', 'Continue']) assert.ok(!b.includes(tab), `mode tab ${tab} is hidden`)
        assert.ok(!b.includes('Advanced'), 'grounding/version live behind Advanced, which is hidden')
        assert.doesNotMatch(text, /Grounding|Opening frame|Keyframes|Continue from|720p/)
        assert.ok(!(await m.page.locator('[role="switch"], input[type="checkbox"]').count()), 'no optional-audio toggle')
        assert.match(text, /Native generated audio/)
        // F3b correction 4: the literal-prompt promise is a tooltip, never visible copy.
        assert.doesNotMatch(text, /Sent word for word/)
        assert.ok(await m.page.locator('[title^="Sent word for word"]').count(), 'the literal-prompt promise is a tooltip')
      })
      await check('H3 health is not described as "generation healthy"', async () => {
        assert.doesNotMatch(await m.renderedText(), /generation healthy/i)
      })
      await check('H3 has no submit interval: Generate is available immediately', async () => {
        assert.equal(await generate(m).isDisabled(), false)
        assert.doesNotMatch(await m.renderedText(), /next in/)
      })
      await check('switching targets retains each target\'s draft independently', async () => {
        await m.page.locator('textarea').first().fill('H3 draft words')
        await m.page.locator('select[data-select="comfyui-local"]').first().selectOption('flux3-managed')
        await m.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Keyframes'))
        await m.page.locator('textarea').first().fill('Flux draft words')
        await m.page.locator('select[data-select="flux3-managed"]').first().selectOption('comfyui-local')
        await m.page.waitForFunction(() => document.querySelector('textarea') && document.querySelector('textarea').value === 'H3 draft words')
        await m.page.locator('select[data-select="comfyui-local"]').first().selectOption('flux3-managed')
        await m.page.waitForFunction(() => document.querySelector('textarea') && document.querySelector('textarea').value === 'Flux draft words')
        await m.page.locator('select[data-select="flux3-managed"]').first().selectOption('comfyui-local')
        await m.page.waitForFunction(() => document.querySelector('textarea') && document.querySelector('textarea').value === 'H3 draft words')
        await waitStored(m, s => s.drafts && Object.keys(s.drafts).length >= 2)
        const drafts = (await stored(m)).drafts
        const keys = Object.keys(drafts)
        assert.ok(keys.some(k => k.includes('comfyui-local') && k.includes('minimax-h3-t2v')), JSON.stringify(keys))
        assert.ok(keys.some(k => k.includes('flux3-managed')), JSON.stringify(keys))
      })
      await check('H3 submit: versioned request contract, literal prompt, catalog defaults', async () => {
        await generate(m).click()
        await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
        const body = (await m.sentRequests()).find(r => r.url === '/submit').body
        assert.equal(body.schema, 'studio.generation-request/1')
        assert.equal(body.provider_id, 'comfyui-local')
        assert.equal(body.target_id, 'minimax-h3-t2v')
        assert.equal(body.args.prompt, 'H3 draft words', 'the prompt is sent literally')
        assert.equal(body.args.duration_seconds, 5)
        assert.equal(body.args.aspect_ratio, '16:9 (Widescreen)')
        assert.equal(body.save_to, '')
        assert.equal(body.requested_basename, '')
      })
      await check('one client_request_id is created for the entry and persisted with it in flight', async () => {
        const request = (await m.sentRequests()).find(r => r.url === '/submit')
        const id = request.body.client_request_id
        assert.ok(typeof id === 'string' && id.length >= 16, id)
        await waitStored(m, (s, cid) => s.outgoing && s.outgoing.clientRequestId === cid, id)
      })
      await check('H3 flow has no runtime errors', () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }

  // ---- catalog drives bounds: a changed catalog changes the form -------------
  {
    const changed = plain(catalogs())
    for (const p of changed.generation.providers) for (const t of p.targets) if (t.id === 'minimax-h3-t2v') {
      for (const c of t.controls) {
        if (c.id === 'duration_seconds') { c.min = 3; c.max = 9 }
        if (c.id === 'aspect_ratio') { c.options = ['2:1 (Test)', '1:2 (Test)']; c.default = '2:1 (Test)' }
      }
    }
    const m = await mount(target, { classic: true, catalogs: changed, seed: { console: H3 } })
    try {
      await enterShoot(m)
      await check('no duplicated H3 bounds: changing the catalog changes the rendered controls', async () => {
        const f = await fields(m)
        const duration = f.find(x => x.label === 'Duration (s)')
        assert.equal(duration.min, '3')
        assert.equal(duration.max, '9')
        assert.deepEqual(f.find(x => x.label === 'Aspect').options.filter(Boolean), ['2:1 (Test)', '1:2 (Test)'])
        assert.doesNotMatch(await m.renderedText(), /21:9 \(Ultrawide\)/)
      })
    } finally { await m.close() }
  }

  // ---- FLUX form + admission interval ---------------------------------------
  // The first FLUX submit is refused (moderated) so no run holds the queue; the
  // second clip must then wait for the catalog admission interval.
  const fluxRest = new Function('url', "if (url === '/submit') return { error: 'Request Moderated' }")
  {
    const m = await mount(target, { classic: true, seed: { console: { ...FLUX, prompt: 'A flux prompt' } }, rest: fluxRest })
    try {
      await enterShoot(m)
      await check('FLUX selection keeps its mode tabs and controls', async () => {
        const b = (await buttons(m)).map(x => x.text)
        for (const tab of ['Text', 'Image', 'Keyframes', 'Continue', 'Advanced']) assert.ok(b.includes(tab), tab)
        assert.ok((await labels(m)).includes('Model'))
        assert.doesNotMatch(await m.renderedText(), /Native generated audio/)
      })
      await check('FLUX mode tabs switch the form (keyframes / continuation / opening frame)', async () => {
        await m.page.getByRole('button', { name: 'Keyframes', exact: true }).click()
        await waitStored(m, s => s.mode === 'keyframes_to_video')
        await m.page.getByRole('button', { name: 'Continue', exact: true }).click()
        await waitStored(m, s => s.mode === 'video_continuation')
        await m.page.getByRole('button', { name: 'Text', exact: true }).click()
        await waitStored(m, s => s.mode === 'text_to_video')
      })
      await check('FLUX keeps its catalog admission interval (63 s) after a submit', async () => {
        await generate(m).click()
        await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
        const body = (await m.sentRequests()).find(r => r.url === '/submit').body
        assert.equal(body.mode, 'text_to_video', 'FLUX keeps the legacy mode/args body')
        await m.page.locator('textarea').first().fill('A second flux prompt')
        await generate(m).click()
        await m.page.waitForFunction(() => /next in 1:0\d/.test(document.body.innerText))
        assert.equal((await m.sentRequests()).filter(r => r.url === '/submit').length, 1, 'the second clip waits for the interval')
      })
    } finally { await m.close() }
  }
  {
    const fast = plain(catalogs())
    for (const p of fast.generation.providers) for (const t of p.targets) if (t.id === 'text-to-video' && t.admission) t.admission.min_submit_interval_seconds = 7
    const m = await mount(target, { classic: true, catalogs: fast, seed: { console: { ...FLUX, prompt: 'A flux prompt' } }, rest: fluxRest })
    try {
      await enterShoot(m)
      await check('the admission interval is read from the catalog, not a renderer constant', async () => {
        await generate(m).click()
        await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
        await m.page.locator('textarea').first().fill('A second flux prompt')
        await generate(m).click()
        await m.page.waitForFunction(() => /next in 0:0\d/.test(document.body.innerText))
        assert.doesNotMatch(await m.renderedText(), /next in 1:0/)
      })
    } finally { await m.close() }
  }

  // ---- page surface health badge --------------------------------------------
  {
    const m = await mount(target, { seed: { 'filmSuite.page.module': 'shoot', console: H3 } })
    try {
      await enterShoot(m)
      await check('Shoot health badge says Ready for static-ready health', async () => {
        await m.page.waitForFunction(() => { const h = document.querySelector('[data-testid="fsh-health"]'); return Boolean(h) && h.dataset.tone === 'good' && h.textContent === '' }) // p0-fix item 2: a ready model shows no "Ready" word
        assert.doesNotMatch(await m.renderedText(), /generation healthy/i)
      })
    } finally { await m.close() }
  }

  // ---- project destination gate ---------------------------------------------
  {
    const project = { project_id: 'prj_' + 'a'.repeat(32), name: 'Gate Project', revision: 1, directory: 'D:\\projects\\gate' }
    const m = await mount(target, {
      classic: true,
      seed: { console: { ...H3, h3Prompt: 'Project words' } },
      session: JSON.stringify({ kind: 'project', project_id: project.project_id }),
      rest: new Function('url', `if (url === '/projects/open-recent' || url === '/projects/open') return { project: ${JSON.stringify(project)}, shoot: { revision: 1, state: ${JSON.stringify({ ...H3, h3Prompt: 'Project words' })} } }
        if (url === '/projects/state') return { revision: 2 }
        if (url === '/projects/metadata') return { project_id: ${JSON.stringify(project.project_id)}, revision: 2, approved_roots: (arguments[1] && arguments[1].body || {}).approved_roots }
        if (url === '/submit') return new Promise(() => {})`)
    })
    try {
      await m.page.waitForFunction(() => /Project: Gate Project/.test(document.body.innerText), null, { timeout: 15000 })
      await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/generation/health'))
      await m.page.waitForTimeout(200)
      await check('a project without its own folder: Generate is on, no output refusal, the submit sends no folder (the backend picks the project output folder)', async () => {
        // Maintainer review, spec change (Project decision 2, p5d-frm; was: Generate off with "No output folder", then a chosen folder).
        assert.doesNotMatch(await m.renderedText(), /No output folder/)
        await m.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Generate/.test(b.textContent.trim()) && !b.disabled))
        await generate(m).click()
        await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/submit'))
        const body = (await m.sentRequests()).find(r => r.url === '/submit').body
        assert.equal(body.save_to, '')
        assert.equal(body.requested_basename, '')
        assert.equal(body.project_id, project.project_id)
        assert.equal(body.project_ref && body.project_ref.project_id, project.project_id)
      })
    } finally { await m.close() }
  }
})
