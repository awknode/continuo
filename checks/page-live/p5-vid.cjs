'use strict'
// Lane p5-vid (VID-020, charter Video decision 2; maintainer review): Video runs local only.
// On the REAL catalog (backend registry, PAID_VIDEO_TARGETS_OFFERED = False): the Model list holds only "Local";
// an old shot stored on Wan 3.0 (GMI Cloud) opens on MiniMax H3 without a write, its Wan take stays listed under
// "GMI Cloud"; an old shot stored on FLUX 3 (Nous Portal) opens on H3 too. No waits for time.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const page = PL.page
  const errors0 = PL.errors.length
  const model = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); if (!e) return null
    const o = e.options[e.selectedIndex]
    return { groups: [...e.querySelectorAll('optgroup')].map(g => g.label), options: [...e.options].map(x => x.dataset.provider + '=' + x.textContent), provider: o ? o.dataset.provider : '', value: e.value } }, SH)
  const open = async seed => {
    // Maintainer review: leave the previous page before seeding. Seeding window.__storage of a still-mounted page raced its
    // debounced save (use-shoot-persistence), which could write the previous shot back over the seed before install read
    // it (gate 141 and 104 under load: "jobs":[] on comfyui-local). Same seed, same assertions.
    await page.goto('about:blank')
    PL.savedStorage = { ...seed }
    await PL.install('full')
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  const BASE = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
  // a) fresh page: the Model list holds one group, "Local", and nothing paid.
  await page.setViewportSize({ width: 1600, height: 1000 })
  await open(BASE)
  const m0 = await model()
  PL.step(m0 && JSON.stringify(m0.groups) === '["Local"]' && m0.options.length > 0 && m0.options.every(o => o.startsWith('comfyui-local=')) && !m0.options.some(o => /FLUX|Wan|Nous|GMI/.test(o)),
    `P5VID a: the Model list holds only the group Local, no FLUX 3 / Wan 3.0 ${JSON.stringify(m0)}`)
  await PL.shot('p5-vid-a-model-local-only')
  // b) an old shot stored on Wan 3.0 with one finished Wan take: opens on MiniMax H3, the Wan take stays listed, no write.
  const WAN_TAKE = { id: 'studio:wan-old-take', providerId: 'gmi-cloud', targetId: 'wan3-video', status: 'Ready', outcome: 'accepted', name: 'Old Wan take', providerLabel: 'GMI Cloud', targetLabel: 'Wan 3.0', savedPath: 'D:/takes/old-wan.mp4', rowContract: 4, clientRequestId: 'wan-old-1', startedAt: Date.now() - 600000, finishedAt: Date.now() - 300000 }
  const WAN_STATE = { selectedProviderId: 'gmi-cloud', selectedTargetId: 'wan3-video', mode: 'text_to_video', prompt: '', jobs: [WAN_TAKE], pending: [], heldQueue: [], queueSchemaVersion: 2, drafts: { 'gmi-cloud|wan3-video': { prompt: 'Old Wan words', values: {}, media: {} } } }
  await open({ ...BASE, console: WAN_STATE })
  const m1 = await model()
  const take = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].map(t => ({ id: t.dataset.jobId, state: t.dataset.state, label: t.dataset.label })), SH)
  const stored = await page.evaluate(() => { const c = window.__storage.console || {}; return { provider: c.selectedProviderId, target: c.selectedTargetId, jobs: (c.jobs || []).map(j => j.id + '/' + j.providerId) } })
  PL.step(m1 && m1.provider === 'comfyui-local' && /^minimax-h3/.test(m1.value) && JSON.stringify(m1.groups) === '["Local"]',
    `P5VID b: an old shot stored on Wan 3.0 opens on MiniMax H3 (Local); Wan is not in the list ${JSON.stringify(m1)}`)
  PL.step(take.some(t => t.id === WAN_TAKE.id && t.state === 'done'), `P5VID b: its Wan take stays listed and playable (done) ${JSON.stringify(take)}`)
  PL.step(stored.provider === 'gmi-cloud' && stored.target === 'wan3-video' && JSON.stringify(stored.jobs) === '["studio:wan-old-take/gmi-cloud"]',
    `P5VID b: opening wrote nothing the artist did not make (the stored shot still names Wan 3.0 and its take) ${JSON.stringify(stored)}`)
  await PL.shot('p5-vid-b-old-wan-opens-on-h3')
  // c) the first change of the artist is saved as always, on the local model.
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'A lamp turns on')
  await page.waitForFunction(() => (window.__storage.console || {}).selectedProviderId === 'comfyui-local', null, { timeout: 5000 }).catch(() => {})
  const after = await page.evaluate(() => { const c = window.__storage.console || {}; return { provider: c.selectedProviderId, jobs: (c.jobs || []).map(j => j.id) } })
  PL.step(after.provider === 'comfyui-local' && after.jobs.includes(WAN_TAKE.id), `P5VID c: the artist's first change saves the local model and keeps the Wan take ${JSON.stringify(after)}`)
  // d) an old shot stored on FLUX 3 (Nous Portal) opens on MiniMax H3 too.
  await open({ ...BASE, console: { selectedProviderId: 'flux3-managed', selectedTargetId: 'text-to-video', mode: 'text_to_video', prompt: 'Old FLUX words', jobs: [], pending: [], heldQueue: [], queueSchemaVersion: 2 } })
  const m2 = await model()
  PL.step(m2 && m2.provider === 'comfyui-local' && JSON.stringify(m2.groups) === '["Local"]' && await page.locator(SH + '[data-testid="fsh-mode"] [data-mode="text_to_video"]').count() === 0,
    `P5VID d: an old shot stored on FLUX 3 opens on MiniMax H3; no FLUX Mode row ${JSON.stringify(m2)}`)
  // e) the fake /submit refuses a paid provider exactly like the backend.
  const refused = await page.evaluate(() => window.fakeRest('/submit', { method: 'POST', body: { schema: 'studio.generation-request/1', provider_id: 'gmi-cloud', target_id: 'wan3-video', client_request_id: 'p5', args: { prompt: 'x' } } }))
  PL.step(refused && refused.reason_code === 'paid_target_not_offered' && refused.error === 'Paid models are not offered.', `P5VID e: /submit to gmi-cloud is refused with paid_target_not_offered ${JSON.stringify(refused)}`)
  PL.step(PL.errors.length === errors0, `P5VID: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
