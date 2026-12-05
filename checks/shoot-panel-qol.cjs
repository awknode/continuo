'use strict'

// Behaviour check: Shoot identity, provider terminology and job-card quality
// of life. Runs against any candidate (plugin.js or its bundle) through the
// __filmSuiteTestHooks seam and the mounted pane in Chromium with a fake rest.
// No source text is read.

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite, catalogs } = require('./lib/paid-fixture.cjs').paidMountLib() /* lane p5-vid: kept FLUX/GMI logic on the test-only paid fixture */

const target = process.argv[2]
const { plugin, hooks } = importCandidate(target)
const descriptorCatalog = catalogs().generation.providers.flatMap(provider => provider.targets.map(target => ({ ...target, provider_id: provider.id, provider_descriptor: provider })))
hooks.rememberGenerationCatalog?.(descriptorCatalog)
const fn = name => { assert.equal(typeof hooks[name], 'function', `missing exported hook: ${name}`); return hooks[name] }
const H3 = { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: 'A literal shot', queueSchemaVersion: 2 }
const FLUX = { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', prompt: 'A flux prompt', mode: 'text_to_video', queueSchemaVersion: 2 }
const OWNED = { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued', outcome: 'accepted', name: 'Generation · 0001', requestedBasename: 'hero.mp4', targetLabel: 'H3', startedAt: Date.now() - 60_000, rowContract: 4, clientRequestId: 'c1', expectedProjectId: null }
const stored = m => m.page.evaluate(() => window.__storage.console)
const waitStored = (m, predicate, arg) => m.page.waitForFunction(([text, a]) => (0, eval)('(' + text + ')')(window.__storage.console || {}, a), [predicate.toString(), arg])
const notes = m => m.page.evaluate(() => window.__notes)
const shootTab = m => m.page.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"], [role="tab"][aria-selected="true"]')].map(b => b.textContent.trim()))

void runSuite('shoot-panel-qol', async check => {
  // ---- identity ----------------------------------------------------------
  await check('compatibility plugin id remains film-suite; inventory uses the suite name', () => {
    assert.equal(plugin.id, 'film-suite')
    assert.equal(plugin.name, 'Continuo')
    assert.doesNotMatch(plugin.name, /FLUX 3 Console/)
  })

  // ---- terminology helpers -----------------------------------------------
  await check('managed provider is Nous Portal; selector label follows provider semantics', () => {
    const label = fn('providerLabelFromCatalog')
    assert.equal(label(descriptorCatalog, 'flux3-managed'), 'Nous Portal')
    assert.equal(label(descriptorCatalog, 'comfyui-local'), 'Local') // maintainer decision (w10-video item 1)
    assert.equal(fn('targetSelectorLabel')('comfyui-local'), 'Workflow')
    assert.equal(fn('targetSelectorLabel')('flux3-managed'), 'Model')
  })
  await check('managed modes have one explicit target map', () => {
    assert.deepEqual({ ...hooks.FLUX_TARGET_BY_MODE }, {
      text_to_video: 'text-to-video', image_to_video: 'image-to-video', keyframes_to_video: 'keyframes-to-video', video_continuation: 'video-continuation'
    })
    assert.ok(Object.isFrozen(hooks.FLUX_TARGET_BY_MODE))
    for (const [mode, id] of Object.entries(hooks.FLUX_TARGET_BY_MODE)) assert.equal(fn('fluxTargetForMode')(mode), id)
  })
  await check('lifecycle text resolves from the frozen provider identity, never mislabels ComfyUI', () => {
    const dest = fn('generationDestinationLabel')
    assert.equal(dest({ providerId: 'comfyui-local', targetLabel: 'H3' }), 'H3')
    assert.equal(dest({ providerId: 'comfyui-local' }), 'ComfyUI')
    assert.equal(dest({ providerId: 'flux3-managed' }), 'FLUX 3')
    assert.equal(dest({ providerId: 'gmi-cloud' }), 'GMI Cloud')
  })

  // ---- generation duration contract --------------------------------------
  await check('generation duration label', () => {
    const durationLabel = fn('generationDurationLabel')
    assert.strictEqual(durationLabel({ runningAt: 100, completedAt: 165 }), 'Generated in 1:05')
    assert.strictEqual(durationLabel({ runningAt: '100', completedAt: '165' }), 'Generated in 1:05')
    assert.strictEqual(durationLabel({ queuedAt: 90, completedAt: 150 }), 'Generated in 1:00')
    assert.strictEqual(durationLabel({ runningAt: null, queuedAt: null, completedAt: 150 }), '')
    assert.strictEqual(durationLabel({ runningAt: '', queuedAt: '', completedAt: 150 }), '')
    assert.strictEqual(durationLabel({ runningAt: 200, completedAt: 199 }), '')
    assert.strictEqual(durationLabel({ runningAt: Infinity, completedAt: 300 }), '')
    for (const invalid of [false, true, [], [1], {}, '   ', 'not-a-number']) assert.strictEqual(durationLabel({ runningAt: invalid, completedAt: 1 }), '', `invalid start ${JSON.stringify(invalid)}`)
    assert.strictEqual(durationLabel({ runningAt: 0, completedAt: 1e308 }), '', 'overflowing numeric seconds')
    assert.strictEqual(durationLabel({ runningAt: 0, completedAt: '1e308' }), '', 'overflowing numeric-string seconds')
  })
  await check('receipt fields carry ledger timestamps, provider prompt id and requested basename', () => {
    const receipt = fn('receiptFields')({ details: { queued_at: 90, running_at: 100, completed_at: 165, provider_job_id: 'prompt-9', requested_basename: 'hero.mp4' } })
    assert.strictEqual(receipt.queuedAt, 90)
    assert.strictEqual(receipt.runningAt, 100)
    assert.strictEqual(receipt.completedAt, 165)
    assert.strictEqual(receipt.providerJobId, 'prompt-9')
    assert.strictEqual(receipt.requestedBasename, 'hero.mp4')
    assert.strictEqual(fn('generationDurationLabel')(receipt), 'Generated in 1:05')
    const camel = fn('receiptFields')({ details: { providerJobId: 'p-camel', requestedBasename: 'camel.mp4' } })
    assert.strictEqual(camel.providerJobId, 'p-camel')
    assert.strictEqual(camel.requestedBasename, 'camel.mp4')
  })

  // ---- targeted cancellation contract ------------------------------------
  await check('only owned, exactly-identified, queued/running ComfyUI jobs can be cancelled', () => {
    const canCancelJob = fn('canCancelJob')
    assert.strictEqual(canCancelJob({ id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' }), true)
    assert.strictEqual(canCancelJob({ id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'running' }), true)
    // Lane w46-a7 (VID-172): a take waiting in the backend's video line (no engine job yet) can be cancelled.
    assert.strictEqual(canCancelJob({ id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: null, status: 'waiting' }), true)
    assert.strictEqual(canCancelJob({ id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'waiting' }), false)
    assert.strictEqual(canCancelJob({ id: 'studio:owned', providerId: 'flux3-managed', targetId: 'text-to-video', status: 'waiting' }), false)
    for (const job of [
      { id: 'flux-foreign', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio: ', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:\t', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:\n', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:owned ', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:owned\t', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:owned\n', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:owned', providerId: 'flux3-managed', providerJobId: 'prompt-1', status: 'queued' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: '', status: 'queued' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: ' prompt-1 ', status: 'queued' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: '\tprompt-1\t', status: 'queued' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: '\nprompt-1\n', status: 'queued' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'submitting' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'ready' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 'cancelled' },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: ['queued'] },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: { toString: () => 'queued' } },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: new String('queued') },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: 1 },
      { id: 'studio:owned', providerId: 'comfyui-local', targetId: 'minimax-h3-t2v', providerJobId: 'prompt-1', status: null }
    ]) assert.strictEqual(canCancelJob(job), false, JSON.stringify(job))
  })

  // ---- mounted: Shoot module, labels, status bar -------------------------
  {
    const m = await mount(target, { seed: { 'filmSuite.page.module': 'shoot', console: H3 }, statusBar: true })
    try {
      await enterShoot(m)
      await check('Shoot is a Film Suite page module; no separate Shoot side pane is registered', async () => {
        assert.ok(await m.page.locator('[data-seg="shoot"]').count())
        const reg = await m.page.evaluate(() => window.__registered.map(c => `${c.area}:${c.id}`))
        assert.deepEqual(reg.filter(r => r.startsWith('routes:') || r.startsWith('panes') || r.startsWith('sidebar.pane')), ['routes:film-suite-page'], JSON.stringify(reg))
      })
      // Spec change (design pass): an idle status word means nothing, so the item renders nothing
      // while idle; the live 'Shoot · N' while work runs is checked below and stays required.
      await check('status bar shows nothing while idle', async () => {
        assert.equal((await m.page.locator('[data-statusbar="statusBar.right:status"]').innerText()).trim(), '')
      })
    } finally { await m.close() }
  }

  // ---- mounted classic: selectors, managed model field, mode/target ------
  {
    const m = await mount(target, { classic: true, seed: { console: FLUX } })
    try {
      await enterShoot(m)
      await check('managed model field names FLUX 3 and is read-only (not a duplicate mode selector)', async () => {
        const field = await m.page.evaluate(() => [...document.querySelectorAll('input')].filter(i => i.value === 'FLUX 3').map(i => ({ readOnly: i.readOnly })))
        assert.deepEqual(field, [{ readOnly: true }])
        const labels = await m.page.evaluate(() => [...document.querySelectorAll('label')].map(l => l.textContent.trim()))
        assert.ok(labels.includes('Model') && !labels.includes('Workflow / Model'), JSON.stringify(labels))
      })
      await check('provider options use catalog labels: Nous Portal and Local (the label is "Local"), never "FLUX 3"/"ComfyUI Local"/"This PC"', async () => {
        const options = await m.page.evaluate(() => [...document.querySelectorAll('select option')].map(o => o.textContent.trim()))
        assert.ok(options.includes('Nous Portal') && options.includes('Local') && !options.includes('This PC'), JSON.stringify(options))
        assert.ok(!options.includes('ComfyUI Local') && !options.includes('FLUX 3'), JSON.stringify(options))
      })
      await check('managed mode changes move the target identity with the mode', async () => {
        await m.page.getByRole('button', { name: 'Keyframes', exact: true }).click()
        await waitStored(m, s => s.mode === 'keyframes_to_video' && s.selectedTargetId === 'keyframes-to-video')
        await m.page.getByRole('button', { name: 'Image', exact: true }).click()
        await waitStored(m, s => s.mode === 'image_to_video' && s.selectedTargetId === 'image-to-video')
      })
      await check('switching to a workflow provider and back restores the managed target from the active mode', async () => {
        await m.page.locator('select[data-select="flux3-managed"]').first().selectOption('comfyui-local')
        await waitStored(m, s => s.selectedProviderId === 'comfyui-local')
        assert.ok((await m.page.evaluate(() => [...document.querySelectorAll('label')].map(l => l.textContent.trim()))).includes('Workflow'))
        await m.page.locator('select[data-select="comfyui-local"]').first().selectOption('flux3-managed')
        await waitStored(m, s => s.selectedProviderId === 'flux3-managed' && s.selectedTargetId === 'image-to-video' && s.mode === 'image_to_video')
      })
    } finally { await m.close() }
  }

  // ---- mounted classic: enqueue, job card, cancel, notifications ---------
  {
    const m = await mount(target, {
      classic: true,
      statusBar: true,
      seed: { console: { ...H3, jobs: [OWNED] } },
      rest: new Function('url', 'opts', `
        const S = window.__state
        const details = (id, status) => ({ id, status, provider_id: 'comfyui-local', target_id: 'minimax-h3-t2v', provider_job_id: 'prompt-1', requested_basename: 'hero.mp4' })
        if (url === '/submit') { S.submitted = (S.submitted || 0) + 1; return new Promise(() => {}) }
        if (url === '/cancel') { S.cancelBody = opts.body; return new Promise(r => { S.releaseCancel = () => r({ details: details('studio:owned', 'cancelled') }) }) }
        if (url === '/poll') { S.polledWhileCancelling = S.polledWhileCancelling || (S.cancelBody && !S.cancelled); return { details: details(opts.body.id, 'queued') } }
      `)
    })
    try {
      await enterShoot(m)
      await check('status bar shows a live count while jobs run', async () => {
        const bar = m.page.locator('[data-statusbar="statusBar.right:status"]')
        await m.page.waitForFunction(() => /(^|\n)Video · \d+$/.test(document.querySelector('[data-statusbar="statusBar.right:status"]').innerText.trim()))
        assert.ok(await bar.locator('[aria-label="Video running"]').count())
      })
      // Lane w47-p2 (A7 item 1): was "enqueue keeps the frozen job name in place (held behind the running job)" with
      // pending.length 1 and "1 waiting · after the current clip". The page no longer holds a take behind a running
      // one: Generate goes to /submit at once and the backend's shared line answers its place. The frozen name is in
      // place (the in-flight entry) and the tab does not move.
      await check('Generate while a take runs goes to /submit at once with the frozen job name; never forces the Jobs tab', async () => {
        const before = await shootTab(m)
        await m.page.getByRole('button', { name: /^Generate/ }).first().click()
        await m.page.waitForFunction(() => window.__state.submitted === 1)
        await waitStored(m, s => (s.pending || []).length === 0 && s.outgoing && /^Clip \d+$/.test(s.outgoing.name))
        assert.doesNotMatch(await m.renderedText(), /\b(queued|generating)\b|after the current clip/i)
        assert.deepEqual(await shootTab(m), before)
      })
      await check('submitting row names the frozen destination, not FLUX 3', async () => {
        assert.doesNotMatch(await m.renderedText(), /uploading to FLUX 3|Submitting to FLUX 3/i)
      })
      await m.page.getByRole('button', { name: 'Jobs', exact: true }).click()
      await check('job card uses the durable requested basename before the sequence fallback', async () => {
        const text = await m.renderedText()
        assert.match(text, /hero\.mp4/)
        assert.doesNotMatch(text, /Generation · 0001/)
      })
      await check('cancel sends only the owned Studio id with the project expectation', async () => {
        const cancel = m.page.getByRole('button', { name: 'Cancel', exact: true })
        if (!(await cancel.count())) throw new Error('no Cancel button; buttons: ' + JSON.stringify(await m.page.evaluate(() => [...document.querySelectorAll('button')].map(b => b.textContent.trim()))) + ' jobs: ' + JSON.stringify((await stored(m)).jobs))
        await cancel.first().click()
        await m.page.waitForFunction(() => window.__state.cancelBody)
        const body = await m.page.evaluate(() => window.__state.cancelBody)
        assert.deepEqual(body, fn('cancelRequestBody')(OWNED))
        assert.equal(body.id, 'studio:owned')
        assert.ok(!('provider_job_id' in body) && !('prompt_id' in body), JSON.stringify(body))
      })
      await check('cancel exposes its in-flight state and auto-poll pauses while cancellation owns the job', async () => {
        assert.ok(await m.page.getByRole('button', { name: /Cancelling…/ }).count())
        await m.page.waitForTimeout(2500)
        assert.equal(await m.page.evaluate(() => !!window.__state.polledWhileCancelling), false)
      })
      await check('the cancel receipt reuses the job reducer (card moves to Finished as Cancelled)', async () => {
        await m.page.evaluate(() => { window.__state.cancelled = true; window.__state.releaseCancel() })
        await waitStored(m, s => (s.jobs || []).some(j => j.id === 'studio:owned' && /cancel/i.test(j.status)))
        await m.page.waitForFunction(() => /Finished\n(Clear\n)?hero\.mp4\nCancelled/.test(document.body.innerText))
      })
      // Lane w47-p2: was "the released queued clip uploads ..." (sent after the cancel); it was sent at Generate.
      await check('the sent clip uploads to its frozen target label, not FLUX 3; nothing is sent twice', async () => {
        await m.page.waitForFunction(() => /Uploading to MiniMax H3 · Text to Video/.test(document.body.innerText))
        assert.equal(await m.page.evaluate(() => window.__state.submitted), 1)
        assert.doesNotMatch(await m.renderedText(), /Uploading to FLUX 3/i)
      })
    } finally { await m.close() }
  }

  // ---- provider-neutral failure / completion / error texts ---------------
  {
    const running = { ...OWNED, id: 'studio:run', status: 'running', providerJobId: 'prompt-2' }
    const m = await mount(target, {
      classic: true,
      seed: { console: { ...H3, jobs: [running, { ...running, id: 'studio:done', providerJobId: 'prompt-3', requestedBasename: 'done.mp4' }, { ...running, id: 'studio:gone', providerJobId: 'prompt-4', requestedBasename: 'gone.mp4' }] } },
      rest: new Function('url', 'opts', `
        if (url === '/poll' && opts.body.id === 'studio:run') return { error: 'remote exploded', details: { id: 'studio:run', status: 'failed' } }
        if (url === '/poll' && opts.body.id === 'studio:done') return { details: { id: 'studio:done', status: 'ready', saved_path: 'D:\\\\clips\\\\done.mp4', requested_basename: 'done.mp4' } }
        if (url === '/poll' && opts.body.id === 'studio:gone') throw 'socket closed'
      `)
    })
    try {
      await enterShoot(m)
      await m.page.waitForFunction(() => window.__notes.length >= 2, null, { timeout: 25000 })
      await check('failure and completion notifications are provider-neutral', async () => {
        const titles = (await notes(m)).map(n => n.title)
        assert.ok(titles.includes('Generation job failed'), JSON.stringify(titles))
        assert.ok(titles.includes('Generated clip ready'), JSON.stringify(titles))
        assert.ok(!titles.some(t => /FLUX 3/.test(String(t))), JSON.stringify(titles))
      })
      await check('a poll transport error is reported provider-neutrally', async () => {
        await m.page.waitForFunction(() => /Could not reach the generation provider\./.test(document.body.innerText), null, { timeout: 15000 })
        assert.doesNotMatch(await m.renderedText(), /Could not reach FLUX 3/)
      })
    } finally { await m.close() }
  }
  {
    const m = await mount(target, { classic: true, seed: { console: H3 }, rest: new Function('url', "if (url === '/submit') throw 'socket closed'") })
    try {
      await enterShoot(m)
      await m.page.getByRole('button', { name: /^Generate/ }).first().click()
      await check('a submit transport error is reported provider-neutrally', async () => {
        await m.page.waitForFunction(() => /Could not submit the generation request\./.test(document.body.innerText), null, { timeout: 15000 })
        assert.doesNotMatch(await m.renderedText(), /Could not submit to FLUX 3/)
      })
    } finally { await m.close() }
  }
  // ---- F3b: Shoot side panels resize like Image (shared pane frame) --------
  for (const seededWidth of [null, 340]) {
    const seed = { console: H3, ...(seededWidth ? { 'filmSuite.shoot.inspectorWidth': seededWidth } : {}) }
    const m = await mount(target, { seed, viewport: { width: 1600, height: 1000 } })
    try {
      await enterShoot(m)
      await m.page.locator('[data-testid="fsh"] [data-testid="fw-split-insp"]').waitFor()
      const widths = () => m.page.evaluate(() => ({
        insp: Math.round(document.querySelector('[data-testid="fsh-controls"]').getBoundingClientRect().width),
        // Design change w3-video / board E12 (not a weakened check): Shoot has ONE side column (Shot · Take · History,
        // right of the viewer); the old left dock is gone, so there is one splitter and no dock width.
        dock: document.querySelectorAll('[data-testid="fsh"] .fw-dock').length,
        now: Number(document.querySelector('[data-testid="fsh"] [data-testid="fw-split-insp"]').getAttribute('aria-valuenow'))
      }))
      const w0 = await widths()
      if (seededWidth) {
        await check('Shoot restores a remembered controls width', () => assert.equal(w0.insp, seededWidth))
        continue
      }
      await check('Shoot shows its one pane drag handle as a separator sized to the controls (no dock: E12)', async () => {
        assert.equal(await m.page.locator('[data-testid="fsh"] [role="separator"][data-testid^="fw-split-"]').count(), 1)
        assert.equal(await m.page.locator('[data-testid="fsh"] [data-testid="fw-split-dock"]').count(), 0)
        assert.equal(w0.dock, 0)
        assert.equal(w0.now, w0.insp)
      })
      const box = await m.page.locator('[data-testid="fsh"] [data-testid="fw-split-insp"]').boundingBox()
      // E12: the controls are the right column, so dragging their handle 60 px LEFT widens them by 60.
      await m.page.mouse.move(box.x + box.width / 2, box.y + 300); await m.page.mouse.down(); await m.page.mouse.move(box.x + box.width / 2 - 60, box.y + 300, { steps: 5 }); await m.page.mouse.up()
      const w1 = await widths()
      await check('dragging the Shoot controls handle widens the controls and remembers the width', async () => {
        assert.ok(Math.abs(w1.insp - w0.insp - 60) <= 1, JSON.stringify([w0, w1]))
        assert.equal((await m.storage())['filmSuite.shoot.inspectorWidth'], w1.insp)
      })
      // The keyboard step moves to the remaining handle: the controls column sits right of the viewer, so ArrowLeft widens it by 8.
      await m.page.focus('[data-testid="fsh"] [data-testid="fw-split-insp"]'); await m.page.keyboard.press('ArrowLeft')
      await check('the Shoot controls handle resizes from the keyboard', async () => assert.equal((await widths()).insp, w1.insp + 8))
      await m.page.dblclick('[data-testid="fsh"] [data-testid="fw-split-insp"]')
      await check('double-click resets the Shoot controls width', async () => assert.equal((await widths()).insp, w0.insp))
      await check('no renderer errors while resizing Shoot panes', () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }
  {
    const m = await mount(target, { classic: true, seed: { console: H3 }, rest: new Function('url', "if (url === '/submit') throw new Error('')") })
    try {
      await enterShoot(m)
      await m.page.getByRole('button', { name: /^Generate/ }).first().click()
      await check('an empty refusal falls back to a provider-neutral message', async () => {
        await m.page.waitForFunction(() => /Generation request was refused\./.test(document.body.innerText), null, { timeout: 15000 })
      })
    } finally { await m.close() }
  }
})
