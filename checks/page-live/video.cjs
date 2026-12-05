'use strict'
// Film Suite page-live section Video (lane w3-video, run with --only Video): the Video page to the
// approved boards E12 / E11 / E10. Right column Shot · Take · History (no Bin tab: a stored 'bin'
// opens Take); the Shot tab with Model grouped Local / per provider and the Model files icon, Mode
// Frames | References | Text, the collapsible sections fed from POST /generation/h3/controls
// (untested options read "Not proven" and are not the default; Sandwich is not a default; reset only
// when changed; no Editing / Sequence), Generate × N (count 2-8 in /submit, absent at 1). Under the
// viewer: tools as icons, keyframes as pictures (role + frame tooltip), the sound track with its name
// and a lock, takes as numbered pictures with a running progress line and the waiting ones as "+N";
// no seed, no status text and no "Barely moves" there. A picture dragged from the Media column lands
// on the keyframe track (what the Bin did). Take tab: seed in the recipe, kept + rating (Media marks),
// Use these settings, Continue from this take, Finish… (POST /generation/take/finish, upscale/RIFE)
// and the camera field (Arc L/R, Push In, Shake only; /submit camera). Agent parity: the descriptor
// request equals continuo_h3_controls'; Finish's body is the one continuo_take_finish takes; the
// marks are continuo_media_marks_write's. Measured at 1600x1000, 1280x800, 1024x768 and 496x790,
// dark and light. /submit, /poll, /generation/h3/controls, /generation/take/finish and /media/marks/*
// are fakes; nothing is rendered.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1'
  const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
  const settle = () => PL.page.waitForTimeout(500)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  const done = () => PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  const generate = async () => { await done(); const n = await subs(); await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}); await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, n, { timeout: 8000 }).catch(() => {}); return lastSub() } /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const errors0 = PL.errors.length

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  // The Bin tab's stored value of the old page: it must open Take now.
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'bin' }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(async () => {
    console.log('Video: no fsh; errors ' + JSON.stringify(PL.errors.slice(errors0, errors0 + 3)) + ' body ' + (await PL.page.evaluate(() => document.body.innerText.slice(0, 600))))
    await PL.page.screenshot({ path: PL.path.join(PL.SHOTS || '.', 'video-nofsh.png') }).catch(() => {})
  })
  const fakes = () => PL.page.evaluate(() => {
    window.__vid = { ctl: [], finish: [], marks: { revision: 0, items: {} }, markWrites: [] }
    const V = window.__vid
    const ev = s => (s ? { state: 'rendered', prompt_id: 'p', date: '2026-10-22' } : { state: 'untested' })
    // The backend's descriptor shape (h3_controls.descriptor): Sandwich rendered, Fast 0903 not, Shark unavailable.
    const descriptor = { schema: 'studio.h3-controls/1', targets: ['minimax-h3-frames-v1', 'minimax-h3-references-v1'], engine: 'checked', count: { min: 1, max: 8, seed: 'seed + index', proof: 'rendered' }, controls: [
      { id: 'turbo', section: 'sampling', kind: 'boolean', label: 'Turbo', default: true, state: 'available', evidence: ev(1), proof: 'rendered' },
      { id: 'turbo_strength', section: 'sampling', kind: 'number', label: 'Turbo LoRA strength', default: 0.8, min: 0, max: 2, step: 0.05, state: 'available', evidence: ev(0), proof: 'untested' },
      { id: 'recipe', section: 'sampling', kind: 'select', label: 'Recipe', default: 'native', options: [{ value: 'native', state: 'available', evidence: ev(0) }, { value: 'sandwich', state: 'available', evidence: ev(1) }, { value: 'fast_0903', state: 'available', evidence: ev(0) }, { value: 'custom', state: 'available', evidence: ev(0) }], proof: 'rendered' },
      // w46-b item 4 (VID-181): the drawn noise schedule row (h3_controls.descriptor row sigmas).
      { id: 'sigmas', section: 'sampling', kind: 'sigma_curve', label: 'Noise schedule', default: null, min: 0, max: 1, decimals: 6, schedulers: ['simple', 'beta'], state: 'available', evidence: ev(0), proof: 'untested' },
      // w46-b item 2 (VID-182): the pass list of recipe custom (h3_controls.descriptor row passes, live samplers from KSamplerSelect).
      { id: 'passes', section: 'sampling', kind: 'pass_list', label: 'Passes', default: [], max: 4, noise: { min: 0, max: 64, default: 1 }, noise_samplers: ['er_sde', 'lcm', 'dpmpp_3m_sde_gpu', 'euler_ancestral'], noise_end_samplers: ['lcm'], samplers: ['euler', 'er_sde', 'lcm', 'res_multistep', 'dpmpp_3m_sde_gpu'], state: 'available', evidence: ev(0), proof: 'untested' },
      { id: 'engine', section: 'sampling', kind: 'select', label: 'Engine', default: 'native', options: [{ value: 'native', state: 'available', evidence: ev(0) }, { value: 'shark', state: 'unavailable', reason: 'the engine lacks the node SharkSampler', evidence: ev(0) }], proof: 'untested' },
      { id: 'loras', section: 'loras', kind: 'lora_list', label: 'LoRAs', default: [], max: 8, strength: { min: 0, max: 2 }, state: 'available', files: ['h3/H3-motion-style-a.safetensors', 'h3/h3-style-h.safetensors'], evidence: ev(1), proof: 'rendered' },
      { id: 'attention', section: 'performance', kind: 'select', label: 'Attention', default: null, options: [{ value: 'comfy_kitchen', state: 'available', evidence: ev(1) }, { value: 'sage', state: 'available', evidence: ev(1) }, { value: 'pytorch', state: 'available', evidence: ev(0) }], proof: 'rendered' },
      { id: 'sparse', section: 'performance', kind: 'select', label: 'Sparse', default: 'off', options: [{ value: 'off', state: 'available', evidence: ev(0) }, { value: 'sla', state: 'available', evidence: ev(0) }], proof: 'untested' },
      { id: 'cache', section: 'performance', kind: 'select', label: 'Cache', default: 'none', options: [{ value: 'none', state: 'available', evidence: ev(0) }, { value: 't8', state: 'available', evidence: ev(0) }], proof: 'untested' }] }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = JSON.parse(JSON.stringify(opts.body || {}))
      if (url === '/generation/sound/check') return { limit_seconds: 15, min_seconds: 2, max_seconds: 15, items: (b.args && b.args.sound_track) ? [{ key: 'sound_track/0', seconds: 7, used_seconds: 5.2, start: 0, role: 'sound_track' }] : [], total_seconds: 0, problem: null, shot_seconds: 5.2 }
      if (url === '/generation/h3/controls') { V.ctl.push(b); const out = JSON.parse(JSON.stringify(descriptor)); if (b.steps && b.scheduler) out.curve = { steps: b.steps, scheduler: b.scheduler, sigma_shift_video: b.sigma_shift_video ?? 12, sigmas: [...Array.from({ length: b.steps }, (_, i) => Math.round((1 - i / b.steps) ** 0.5 * 1e6) / 1e6), 0] }; return out }
      if (url === '/generation/take/finish') { V.finish.push(b); const id = 'studio:' + 'f'.repeat(8) + '-0000-0000-0000-000000000000'; window.__fake.shootJobs[id] = { polls: 0, fail: false, prompt: 'finish', createdAt: Date.now() / 1000, finishedAt: null, state: 'running', error: null }; return { details: { id, status: 'queued', queued_at: Date.now() / 1000 } } }
      if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: V.marks.revision, updated_at: null, items: JSON.parse(JSON.stringify(V.marks.items)) }
      if (url === '/media/marks/write') { V.markWrites.push(b); for (const c of b.changes) { const m = { ...(V.marks.items[c.item_id] || {}) }; for (const k of ['rating', 'kept']) if (k in c) m[k] = c[k]; V.marks.items[c.item_id] = m } V.marks.revision += 1; return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, revision: V.marks.revision, items: JSON.parse(JSON.stringify(V.marks.items)) } }
      const r = await base(url, opts)
      if (url === '/submit' && r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false
      // A finished local H3 take carries its continuation pair (the backend's poll receipt), so Finish… is offered.
      if (url === '/poll' && r && r.details && r.details.saved_path) r.details = { ...r.details, mctx_state: 'paired', mctx: { self_id: 'm-' + b.id.slice(7, 15) } }
      return r
    }
  })
  await fakes()
  const panel = () => PL.page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), qa = sel => [...document.querySelectorAll(s + sel)]
    const tabs = qa('[data-testid="fsh-dock-tabs"] [role=tab]').map(t => [t.textContent, t.getAttribute('aria-selected')])
    return { tabs, bin: Boolean(q('[data-testid="fsh-dock-bin"]')) || Boolean(q('[data-testid="fw-dock-tab-bin"]')) || Boolean(q('[data-testid="fsh-sheet-btn-bin"]')), tab: (q('[data-testid="fsh-controls"]') || { dataset: {} }).dataset.tab,
      dock: Boolean(q('[data-testid="fsh-dock"]')), sections: qa('[data-testid="fsh-sections"] > .fw-sec').map(e => [e.dataset.blk, (e.querySelector('.fw-sec-sum') || {}).textContent || '', Boolean(e.querySelector('.fsh-sec-reset'))]),
      groups: qa('[data-testid="fsh-target"] optgroup').map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.value)]), files: Boolean(q('[data-testid="fsh-model-files"]')),
      mode: qa('[data-testid="fsh-mode-switch"] button').map(b => [b.textContent, b.getAttribute('aria-pressed')]), count: (q('[data-testid="fsh-count-n"]') || {}).value || null }
  }, SH)

  // 1) The right side: Shot · Take · History; the stored 'bin' opened Take; no Bin anywhere.
  const p0 = await panel()
  PL.step(JSON.stringify(p0.tabs.map(t => t[0])) === '["Shot","Take","History"]' && p0.tabs[1][1] === 'true' && !p0.bin && !p0.dock, `Video: the right column has the tabs Shot · Take · History; a stored 'bin' opens Take; there is no Bin tab or dock ${JSON.stringify(p0)}`)
  const stored = await PL.page.evaluate(() => window.__storage['filmSuite.shoot.dockTab'])
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await settle()
  await choose(SH + '[data-testid="fsh-target"]', FR); await PL.page.waitForTimeout(900)
  const p1 = await panel()
  const ctlReq = await PL.page.evaluate(() => window.__vid.ctl)
  // Lane w10-video items 1-2 (board E10), narrowed by VID-020 (p5-vid: paid video targets are not offered):
  // the Model list is the one group Local with the local model, no Cloud group and no Wan entry; Mode Frames | References | Text first.
  PL.step(JSON.stringify(p1.groups.map(g => g[0])) === '["Local"]' && JSON.stringify(p1.groups[0][1]) === JSON.stringify([FR]) && !p1.groups.some(g => /Cloud|paid/.test(g[0]) || g[1].includes('wan3-video')) && p1.files,
    `Video Shot: Model is one list, Local only (one entry per model; no Cloud · paid, no Wan), with the Model files icon ${JSON.stringify({ groups: p1.groups, files: p1.files, stored })}`)
  PL.step(JSON.stringify(p1.mode.map(m => m[0])) === '["Text","Keyframes","References","Continue"]' && p1.mode[1][1] === 'true', `Video Shot: Mode is Text | Keyframes | References | Continue (lane p5b-vid; Frames = Keyframes on) ${JSON.stringify(p1.mode)}`)
  const ids = p1.sections.map(x => x[0])
  // Lane w10-video item 3 (board E11): Editing and Sequence are built from what the catalog declares (Editing = the model's
  // continuation targets; Sequence = the video-step manifest, absent in this fake: omitted). All collapsed on open.
  PL.step(JSON.stringify(ids) === '["generation","sampling","loras","upscale","finishing","editing","performance"]' && p1.sections.every(x => !x[2]) && ctlReq.length >= 1 && JSON.stringify(ctlReq[0]) === '{}',
    `Video Shot: the sections are Generation · Sampling · LoRAs · Upscale · Finishing · Editing · Performance (Sequence omitted: no video-step manifest here), none shows a reset untouched, fed by POST /generation/h3/controls {} (the agent's continuo_h3_controls body) ${JSON.stringify({ sections: p1.sections, ctlReq })}`)
  const gen = p1.sections.find(x => x[0] === 'generation') || []
  const genSum = gen[1] || ''
  PL.step(/^5 s · 16:9/.test(genSum) && !/seed|Barely|queued|Generating/i.test(genSum), `Video Shot: Generation is collapsed on open and its summary is length · aspect · size, no seed ${JSON.stringify({ genSum, gen })}`)
  // Options as the backend reports them.
  await tap(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h'); await settle()
  const opts = await PL.page.evaluate(s => Object.fromEntries(['recipe', 'engine'].map(id => [id, [...document.querySelectorAll(s + `[data-testid="fsh-h3x-${id}"] option`)].map(o => [o.value, o.textContent, o.disabled, o.dataset.proof, o.title])])), SH)
  const recipeVal = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-h3x-recipe"]') || {}).value, SH)
  // Changed by w39-p2-open (was: the untested option's text reads "Fast 0903 · Not proven"): the option is offered like any
  // other, its text is the plain name, the fact is its tooltip only; still not the default; an engine-unavailable one is disabled.
  const fast = opts.recipe.find(o => o[0] === 'fast_0903') || []
  PL.step(recipeVal === 'native' && fast[1] === 'Fast 0903' && fast[2] === false && fast[3] === 'untested' && fast[4] === 'Fast 0903 · No render on record' &&
    opts.recipe.every(o => !/proven|record/i.test(o[1])) && (opts.recipe.find(o => o[0] === 'sandwich') || [])[1] === 'Sandwich' && (opts.engine.find(o => o[0] === 'shark') || [])[2] === true,
    `Video Sampling: the backend's options; an untested one is offered with the plain name and the fact as its tooltip, Sandwich is not the default (Native is), an unavailable one is disabled ${JSON.stringify({ recipeVal, opts })}`)
  // A change shows the reset; the reset returns the default; the submit carries only changed values.
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The red boat leaves the harbour at dawn.')
  await choose(SH + '[data-testid="fsh-h3x-recipe"]', 'sandwich'); await settle()
  await tap(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h'); await settle()
  const r1 = (await panel()).sections.find(x => x[0] === 'sampling') || []
  await tap(SH + '[data-testid="fsh-sec-reset-sampling"]'); await settle()
  const r2 = (await panel()).sections.find(x => x[0] === 'sampling') || []
  await tap(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h'); await settle()
  const recipeBack = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-h3x-recipe"]') || {}).value, SH)
  PL.step(r1[2] && /Sandwich/.test(r1[1]) && !r2[2] && recipeBack === 'native', `Video Sampling: a change shows the section's reset and its summary; reset brings Native back and hides the reset ${JSON.stringify({ r1, r2, recipeBack })}`)
  const plain = await generate()
  PL.step(plain && plain.target_id === FR && !('count' in plain.args) && !('recipe' in plain.args) && !('camera' in plain.args) && !('passes' in plain.args) && !('sigmas' in plain.args), `Video: an untouched H3 take sends no extra control, no count, no camera ${JSON.stringify(plain && Object.keys(plain.args))}`)
  // w46-b item 2 (VID-182): Passes > Custom shows editable pass rows; the steps must add up to Steps before Generate runs.
  await done()
  const passRows = () => PL.page.evaluate(s => ({ rows: [...document.querySelectorAll(s + '[data-testid="fsh-pass"]')].map(r => [(r.querySelector('[data-testid="fsh-pass-steps"]') || {}).value, (r.querySelector('[data-testid="fsh-pass-sampler"]') || {}).value, (r.querySelector('[data-testid="fsh-pass-noise"]') || {}).checked, (r.querySelector('[data-testid="fsh-pass-s-noise"]') || {}).value ?? null, (r.querySelector('[data-testid="fsh-pass-s-noise-end"]') || {}).value ?? null]),
    sum: (document.querySelector(s + '[data-testid="fsh-pass-sum"]') || {}).textContent || '', add: Boolean(document.querySelector(s + '[data-testid="fsh-pass-add"]')),
    samplers: [...document.querySelectorAll(s + '[data-testid="fsh-pass"] [data-testid="fsh-pass-sampler"]:first-of-type option')].map(o => o.value),
    gen: (g => g ? [g.getAttribute('aria-disabled') === 'true' || g.disabled, g.getAttribute('title') || ''] : null)(document.querySelector(s + '[data-testid="fsh-generate"]')) }), SH)
  const setSteps = v => PL.page.fill(SH + '[data-testid="fsh-ctl-steps"]', String(v), { timeout: 3000 }).catch(() => null)
  const openSec = async id => { const on = await PL.page.evaluate(([s, i]) => { const e = document.querySelector(s + `[data-testid="fsh-sec-${i}"]`); return Boolean(e && (e.open || e.getAttribute('aria-expanded') === 'true' || e.querySelector('[aria-expanded="true"]'))) }, [SH, id]); if (!on) { await tap(SH + `[data-testid="fsh-sec-${id}"] .fw-sec-h`); await settle() } }
  await openSec('generation')
  await setSteps(6); await settle()
  await openSec('sampling')
  await choose(SH + '[data-testid="fsh-h3x-recipe"]', 'custom'); await settle()
  const c0 = await passRows()
  PL.step(c0.rows.length === 1 && c0.rows[0][0] === '6' && c0.rows[0][2] === true && c0.add && /6 of 6/.test(c0.sum) && JSON.stringify(c0.samplers) === '["euler","er_sde","lcm","res_multistep","dpmpp_3m_sde_gpu"]',
    `Video Sampling: Passes > Custom starts with one pass over all steps (noise on), offers the engine's samplers and shows the sum against Steps ${JSON.stringify(c0)}`)
  await tap(SH + '[data-testid="fsh-pass-add"]'); await settle()
  const c1 = await passRows()
  PL.step(c1.rows.length === 2 && c1.gen && c1.gen[0] === true && /Generate · The passes add up to 7 steps; the shot has 6/.test(c1.gen[1]), `Video Sampling: a sum other than Steps blocks Generate with the reason ${JSON.stringify(c1)}`)
  await PL.page.fill(SH + '[data-testid="fsh-pass"]:nth-of-type(1) [data-testid="fsh-pass-steps"]', '3').catch(() => null)
  await PL.page.selectOption(SH + '[data-testid="fsh-pass"]:nth-of-type(1) [data-testid="fsh-pass-sampler"]', 'er_sde').catch(() => null)
  await PL.page.fill(SH + '[data-testid="fsh-pass"]:nth-of-type(2) [data-testid="fsh-pass-steps"]', '3').catch(() => null)
  await PL.page.selectOption(SH + '[data-testid="fsh-pass"]:nth-of-type(2) [data-testid="fsh-pass-sampler"]', 'lcm').catch(() => null); await settle()
  await PL.page.fill(SH + '[data-testid="fsh-pass"]:nth-of-type(2) [data-testid="fsh-pass-s-noise"]', '0.95').catch(() => null)
  await PL.page.fill(SH + '[data-testid="fsh-pass"]:nth-of-type(2) [data-testid="fsh-pass-s-noise-end"]', '0.9').catch(() => null); await settle()
  const c2 = await passRows()
  await shot('w46-video-passes-dark-1600')
  await tap(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h'); await settle()
  const sampSum = ((await panel()).sections.find(x => x[0] === 'sampling') || [])[1]
  const custom = await generate()
  const want = '[{"steps":3,"sampler":"er_sde","noise":true},{"steps":3,"sampler":"lcm","noise":false,"s_noise":0.95,"s_noise_end":0.9}]'
  PL.step(custom && custom.args.recipe === 'custom' && JSON.stringify(custom.args.passes) === want && c2.rows[1][2] === false && /6 of 6/.test(c2.sum) && /Custom/.test(sampSum || ''),
    `Video: Generate with 3 er_sde (noise) + 3 lcm (0.95 -> 0.9) sends recipe custom and those passes (continuo_video_submit's args) ${JSON.stringify({ c2, sampSum, args: custom && { recipe: custom.args.recipe, passes: custom.args.passes, steps: custom.args.steps } })}`)
  await done()
  await tap(SH + '[data-testid="fsh-sec-reset-sampling"]'); await settle()
  const c3 = await passRows()
  PL.step(c3.rows.length === 0, `Video Sampling: reset removes the passes with the recipe ${JSON.stringify(c3)}`)
  // w46-b item 4 (VID-181): Noise schedule: the scheduler's curve as ghost (read with {steps, scheduler, sigma_shift_video},
  // the agent tool's body), Drawn starts from it, a drag moves one point, the args carry sigmas, Match puts the curve back.
  await openSec('generation'); await setSteps(6); await settle()  // the Sampling reset above put Steps back to 12
  await openSec('sampling')
  const curveState = () => PL.page.evaluate(s => ({ ghost: Boolean(document.querySelector(s + '[data-testid="fsh-curve-ghost"]')), pts: [...document.querySelectorAll(s + '[data-testid="fsh-curve-pt"]')].map(p => Number(p.dataset.sigma)),
    on: (document.querySelector(s + '[data-testid="fsh-curve-on"]') || {}).checked, label: [...document.querySelectorAll(s + '[data-testid="fsh-sec-sampling"] .fw-lbl')].map(e => e.textContent) }), SH)
  await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fsh-curve-ghost"]')), SH, { timeout: 5000 }).catch(() => {})
  const k0 = await curveState(), curveReq = (await PL.page.evaluate(() => window.__vid.ctl)).filter(b => b.steps)
  await tap(SH + '[data-testid="fsh-curve-on"]')
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-curve-pt"]').length === 7, SH, { timeout: 5000 }).catch(() => {})
  const k1 = await curveState()
  const want0 = [1, 0.912871, 0.816497, 0.707107, 0.57735, 0.408248, 0]
  PL.step(k0.ghost && !k0.on && k0.pts.length === 0 && k0.label.includes('Noise schedule') && curveReq.length >= 1 && JSON.stringify(curveReq[curveReq.length - 1]) === '{"steps":6,"scheduler":"beta","sigma_shift_video":12}' && JSON.stringify(k1.pts) === JSON.stringify(want0),
    `Video Sampling: Noise schedule shows the scheduler's curve as a ghost (read like continuo_h3_controls {steps, scheduler, sigma_shift_video}); Drawn starts from it ${JSON.stringify({ k0, curveReq: curveReq.slice(-1), k1 })}`)
  const box = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="fsh-curve-pt"][data-step="3"]'); if (!p) return null; const r = p.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }, SH)
  if (box) { await PL.page.mouse.move(box[0], box[1]); await PL.page.mouse.down(); await PL.page.mouse.move(box[0], box[1] + 8, { steps: 4 }); await PL.page.mouse.up(); await settle() }
  const k2 = await curveState()
  await PL.page.keyboard.press('ArrowUp'); await settle()
  const k3 = await curveState()
  await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-curve"]'); if (e) e.scrollIntoView({ block: 'center' }) }, SH)
  await shot('w46-video-curve-dark-1600')
  const drawnTake = await generate()
  const sent = drawnTake && drawnTake.args.sigmas
  PL.step(k2.pts[3] < want0[3] && k2.pts[3] > want0[4] && k2.pts.filter((v, i) => i !== 3).every((v, i) => v === want0.filter((_, j) => j !== 3)[i]) && Math.abs(k3.pts[3] - k2.pts[3] - 0.01) < 1e-6 &&
    Array.isArray(sent) && JSON.stringify(sent) === JSON.stringify(k3.pts) && !('passes' in drawnTake.args),
    `Video: a drag moves one point down (between its neighbours), ArrowUp nudges it 0.01, Generate sends exactly the drawn sigmas ${JSON.stringify({ k2: k2.pts, k3: k3.pts, sent })}`)
  await done()
  await tap(SH + '[data-testid="fsh-curve-match"]'); await settle()
  const k4 = await curveState()
  PL.step(JSON.stringify(k4.pts) === JSON.stringify(want0), `Video Sampling: Match puts the scheduler's curve back ${JSON.stringify(k4.pts)}`)
  await tap(SH + '[data-testid="fsh-curve-on"]'); await settle()
  const k5 = await curveState()
  PL.step(!k5.on && k5.pts.length === 0, `Video Sampling: Drawn off sends the scheduler's curve again (no sigmas) ${JSON.stringify(k5)}`)
  // Generate × N
  await tap(SH + '[data-testid="fsh-sec-loras"] .fw-sec-h'); await settle()
  await tap(SH + '[data-testid="fsh-h3x-lora-add"]'); await settle()
  await choose(SH + '[data-testid="fsh-count-n"]', '3'); await settle()
  const many = await generate()
  PL.step(many && many.args.count === 3 && JSON.stringify(many.args.loras) === '[{"file":"h3/H3-motion-style-a.safetensors","strength":1}]', `Video: Generate × 3 sends count 3 and the added LoRA (the backend makes 3 takes, seed + i) ${JSON.stringify(many && { count: many.args.count, loras: many.args.loras })}`)
  await choose(SH + '[data-testid="fsh-count-n"]', '1'); await tap(SH + '[data-testid="fsh-sec-reset-loras"]'); await settle()
  await done(); await PL.page.waitForTimeout(800)

  // 2) Below the viewer.
  const strip = () => PL.page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), qa = sel => [...document.querySelectorAll(s + sel)]
    const st = q('[data-testid="fsh-strip"]')
    return { tools: qa('[data-testid="fsh-tools"] button').map(b => [b.dataset.testid, b.textContent.trim(), b.getAttribute('aria-label')]), takes: qa('[data-testid="fsh-strip"] [data-testid="fsh-take"]').map(t => [t.dataset.label, (t.querySelector('[data-testid="fsh-take-n"]') || {}).textContent, t.dataset.state, Boolean(t.querySelector('[data-testid="fsh-take-progress"]'))]),
      waiting: (q('[data-testid="fsh-take-waiting"]') || {}).textContent || '', text: st ? st.innerText : '', kfs: qa('[data-testid="fsh-lane-kf"]').map(e => [e.dataset.frame, e.title]), audio: (q('[data-testid="fsh-lane-audio-name"]') || {}).textContent || '', lock: Boolean(q('[data-testid="fsh-lane-lock"]')) }
  }, SH)
  const s1 = await strip()
  PL.step(s1.tools.length >= 1 && s1.tools.every(t => t[1] === '' && t[2]) && s1.takes.length >= 2 && s1.takes.every(t => /^\d+$/.test(t[1])) && !/seed|Barely|Waiting|Running|Done|queued|Generating/i.test(s1.text),
    `Video strip: tools are icons (a name only as label), takes are small pictures with their number, no seed / status text / "Barely moves" ${JSON.stringify(s1)}`)
  // Waiting takes as +N and a running take's progress line.
  await PL.page.evaluate(() => { window.__fake.shootHold = true })
  await generate(); await PL.page.waitForTimeout(300)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The red boat leaves the harbour, take two.')
  await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForTimeout(200)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The red boat leaves the harbour, take three.')
  await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForTimeout(600)
  const s2 = await strip()
  // Lane w47-p2 (A7 item 1): was 'the two waiting ones are "+2"' (one local "+N" tile); the takes now wait in the
  // backend's shared line and each is its own tile with no "+N" tile.
  PL.step(s2.waiting === '' && s2.takes.filter(t => t[2] === 'queued').length === 2 && s2.takes.some(t => t[2] === 'running' && t[3]), `Video strip: a running take shows its progress line, the two waiting ones are their own tiles in the shared line ${JSON.stringify({ waiting: s2.waiting, takes: s2.takes })}`)
  await shot('video-running-dark-1600')
  await PL.page.evaluate(() => { window.__fake.shootHold = false }); await done(); await PL.page.waitForTimeout(1500); await done()
  // A picture from the Media column onto the keyframe track (what the Bin's drag did).
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]'); await settle()
  const VEND = 'imgjob_' + 'b'.repeat(32)
  const dropped = await PL.page.evaluate(async ([s, id]) => {
    const tile = document.querySelector(`[data-testid="media-column"] [data-testid="media-col-item"][data-job-id="${id}"] button`)
    const track = document.querySelector(s + '[data-testid="fsh-kf-track"]')
    if (!tile || !track) return { tile: Boolean(tile), track: Boolean(track) }
    const dt = new DataTransfer(); tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
    const r = track.getBoundingClientRect(), x = r.left + r.width * 0.5, y = r.bottom - 6
    for (const type of ['dragenter', 'dragover', 'drop']) track.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }))
    return { tile: true, track: true, types: [...dt.types] }
  }, [SH, VEND])
  await PL.page.waitForTimeout(900)
  const staged = await PL.page.evaluate(() => (window.__fake.frameCalls || []).length)
  // Lane p6-vid (VID-092): the strip's keyframe row shows while the editor is closed (Show: Take).
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="take"]')
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-lane-kf"]').length >= 1, SH, { timeout: 5000 }).catch(() => {})
  const s3 = await strip()
  PL.step(dropped.types && dropped.types.includes('application/x-fsh-bin') && staged >= 1 && s3.kfs.length >= 1 && s3.kfs.every(k => /^(Opening frame|Closing frame|Keyframe \d+) · frame \d+$/.test(k[1])),
    `Video: a picture dragged from the Media column lands on the keyframe track (staged like Use in Shoot) and shows in the strip as a picture with role + frame in its tooltip ${JSON.stringify({ dropped, staged, kfs: s3.kfs })}`)
  // Sound track: name + lock.
  await PL.page.evaluate(() => { window.__picks = []; window.hermesDesktop.selectPaths = async () => ['D:/snd/Harbour Theme.wav'] })
  await tap(SH + '[data-testid="fsh-track-add"]'); await PL.page.waitForTimeout(700)
  const s4 = await strip()
  PL.step(s4.audio === 'Harbour Theme' && s4.lock, `Video strip: the audio lane shows the sound track's name with a lock at frame 0 ${JSON.stringify({ audio: s4.audio, lock: s4.lock })}`)
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="take"]'); await settle()

  // 3) Take tab.
  const firstDone = await PL.page.evaluate(s => { const t = [...document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]')][0]; return t ? t.dataset.jobId : null }, SH)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${firstDone}"]`).catch(() => null); await settle()
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle()
  const take = () => PL.page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const meta = [...document.querySelectorAll(s + '[data-testid="fsh-take-meta"] dt')].map(d => [d.textContent, d.nextElementSibling ? d.nextElementSibling.textContent : ''])
    const kb = q('[data-testid="fsh-take-kept"]')
    return { meta, kept: (q('[data-testid="fsh-take-kept"]') || {}).getAttribute ? q('[data-testid="fsh-take-kept"]').getAttribute('aria-pressed') : null, keepText: kb ? kb.textContent.trim() : null, keepPic: Boolean(kb && kb.classList.contains('fim-keep')), keepKey: kb ? kb.getAttribute('aria-keyshortcuts') : null, rating: (q('[data-testid="fsh-take-rating"]') || { dataset: {} }).dataset.rating,
      reuse: Boolean(q('[data-testid="fsh-reuse"]') || q('[data-testid="fsh-matches"]')), cont: Boolean(q('[data-testid="fsh-continue-take"]')), finish: Boolean(q('[data-testid="fsh-finish"]')),
      camera: [...document.querySelectorAll(s + '[data-testid="fsh-h3x-camera"] option')].map(o => o.textContent) }
  }, SH)
  const t0 = await take()
  PL.step(t0.meta.some(([k]) => k === 'Seed') && t0.meta.some(([k]) => k === 'Length') && t0.kept === 'false' && t0.reuse && t0.finish && JSON.stringify(t0.camera) === '["None","Arc left","Arc right","Push In","Shake"]',
    `Video Take: seed and length in the recipe, Kept, rating, Use these settings, Finish…, and the camera field with Arc L/R, Push In, Shake only ${JSON.stringify(t0)}`)
  // w39-p2-open: the take's Keep is the picture's control (FimKeepToggle, class fim-keep): "☆ Keep" -> "★ Kept", key K.
  PL.step(t0.keepPic && t0.keepText === '☆ Keep' && t0.keepKey === 'K', `Video Take: Keep is the picture's control (☆ Keep, key K) ${JSON.stringify([t0.keepPic, t0.keepText, t0.keepKey])}`)
  await tap(SH + '[data-testid="fsh-take-kept"]'); await PL.page.waitForTimeout(400)
  const tk = await take()
  await PL.shot('w39-video-take-kept')
  PL.step(tk.kept === 'true' && tk.keepText === '★ Kept', `Video Take: after Keep the control reads ★ Kept (pressed) ${JSON.stringify([tk.kept, tk.keepText])}`)
  await PL.page.focus(SH + '[data-testid="fsh-take-kept"]'); await PL.page.keyboard.press('k')
  await PL.page.waitForFunction(s => { const k = document.querySelector(s + '[data-testid="fsh-take-kept"]'); return k && k.getAttribute('aria-pressed') === 'false' && window.__vid.markWrites.length === 2 }, SH, { timeout: 5000 }).catch(() => {})
  const tu = await take()
  PL.step(tu.kept === 'false' && tu.keepText === '☆ Keep', `Video Take: K on the control unkeeps (the same key as on Image) ${JSON.stringify([tu.kept, tu.keepText])}`)
  await PL.page.keyboard.press('k')
  await PL.page.waitForFunction(s => { const k = document.querySelector(s + '[data-testid="fsh-take-kept"]'); return k && k.getAttribute('aria-pressed') === 'true' && window.__vid.markWrites.length === 3 }, SH, { timeout: 5000 }).catch(() => {})
  await tap(SH + '[data-testid="fsh-take-rating"] button:nth-child(4)'); await PL.page.waitForTimeout(500)
  const t1 = await take(), mw = await PL.page.evaluate(() => window.__vid.markWrites)
  // Changed by w39-p2-open: Keep, K (unkeep) and K (keep) are three kept writes before the rating write.
  PL.step(t1.kept === 'true' && t1.rating === '4' && mw.length === 4 && mw[0].changes[0].item_id === firstDone && mw[0].changes[0].kept === true && mw[1].changes[0].kept === false && mw[2].changes[0].kept === true && mw[3].changes[0].rating === 4,
    `Video Take: Kept and 4 stars are written as the take's Media marks (POST /media/marks/write, the agent's continuo_media_marks_write) ${JSON.stringify({ t1: [t1.kept, t1.rating], mw: mw.map(w => w.changes) })}`)
  await tap(SH + '[data-testid="fsh-finish"]'); await settle()
  await tap(SH + '[data-testid="fsh-finish-rife"]'); await settle()
  const n0 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, SH)
  await tap(SH + '[data-testid="fsh-finish-run"]'); await PL.page.waitForTimeout(900)
  const fin = await PL.page.evaluate(() => window.__vid.finish)
  const n1 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, SH)
  const keys = fin[0] ? Object.keys(fin[0]).sort().join() : ''
  PL.step(fin.length === 1 && fin[0].studio_job_id === firstDone && fin[0].upscale === true && fin[0].rife === true && /^approved_roots,client_request_id,(requested_basename,)?(save_to,)?studio_job_id,upscale,rife$|^approved_roots,client_request_id,.*rife.*$/.test(keys) && n1 === n0 + 1,
    `Video Take: Finish… (Upscale LBH 1.5 MP + RIFE 48 fps) posts /generation/take/finish with the take's id (continuo_take_finish's body) and the result is a new take ${JSON.stringify({ fin, n0, n1 })}`)
  await done(); await PL.page.waitForTimeout(800)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${firstDone}"]`).catch(() => null); await settle()
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle()
  const camSel = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-h3x-camera"]'); return e ? e.value : null }, SH)
  await choose(SH + '[data-testid="fsh-h3x-camera"]', 'arc_right'); await settle()
  console.log('Video camera field before/after: ' + camSel + ' / ' + await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-h3x-camera"]'); return e ? e.value : null }, SH))
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The red boat turns towards the lighthouse.')
  const cam = await generate()
  PL.step(cam && JSON.stringify(cam.args.camera) === '{"move":"arc_shot","direction":"right"}', `Video Take: the camera field sends camera {move: arc_shot, direction: right} (the backend's closed vocabulary) ${JSON.stringify(cam && cam.args.camera)}`)
  await done(); await PL.page.waitForTimeout(800)
  await tap(SH + '[data-testid="fw-dock-tab-history"]'); await settle()
  const hist = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-history-row"]')].map(r => r.innerText.replace(/\s+/g, ' ')), SH)
  PL.step(hist.length >= 3 && hist.some(h => /Finish · Take/.test(h)) && hist.some(h => /Generate · Take/.test(h)), `Video History: what was made here, newest first (Generate, Finish) ${JSON.stringify(hist.slice(0, 4))}`)
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  // w46-b item 2: Use these settings on the custom-pass take brings its passes back (h3xFromArgs reads the take's args).
  const customId = await PL.page.evaluate(() => { const a = window.__fake.shootSubmits; const i = a.findIndex(x => x.args && x.args.recipe === 'custom'); return i < 0 ? null : i })
  const customJob = customId === null ? null : customId === 0 ? 'studio:11111111-2222-3333-4444-555555555555' : 'studio:' + String(customId + 1).padStart(8, '0') + '-0000-0000-0000-000000000000' // the fake /submit's ids (film-suite-page-live.cjs)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${customJob}"]`).catch(() => null); await settle()
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle()
  await tap(SH + '[data-testid="fsh-reuse"]')
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  await openSec('sampling')
  await PL.page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-h3x-recipe"]') || {}).value === 'custom', SH, { timeout: 5000 }).catch(() => {})
  const back = await PL.page.evaluate(s => ({ recipe: (document.querySelector(s + '[data-testid="fsh-h3x-recipe"]') || {}).value, rows: [...document.querySelectorAll(s + '[data-testid="fsh-pass"]')].map(r => [(r.querySelector('[data-testid="fsh-pass-steps"]') || {}).value, (r.querySelector('[data-testid="fsh-pass-sampler"]') || {}).value, (r.querySelector('[data-testid="fsh-pass-noise"]') || {}).checked]) }), SH)
  PL.step(back.recipe === 'custom' && JSON.stringify(back.rows) === '[["3","er_sde",true],["3","lcm",false]]', `Video Take: Use these settings on the custom-pass take restores Custom and its passes ${JSON.stringify({ customId, customJob, back })}`)
  await shot('w46-video-passes-restored-dark-1600')
  const curveIdx = await PL.page.evaluate(() => { const a = window.__fake.shootSubmits; const i = a.findIndex(x => x.args && Array.isArray(x.args.sigmas)); return i < 0 ? null : i })
  const curveJob = curveIdx === null ? null : 'studio:' + String(curveIdx + 1).padStart(8, '0') + '-0000-0000-0000-000000000000'
  const curveSent = await PL.page.evaluate(i => i === null ? null : window.__fake.shootSubmits[i].args.sigmas, curveIdx)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${curveJob}"]`).catch(() => null); await settle()
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle()
  await tap(SH + '[data-testid="fsh-reuse"]')
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  await openSec('sampling')
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-curve-pt"]').length > 0, SH, { timeout: 5000 }).catch(() => {})
  const curveBack = (await curveState()).pts
  PL.step(Array.isArray(curveSent) && JSON.stringify(curveBack) === JSON.stringify(curveSent), `Video Take: Use these settings on the drawn take restores its noise schedule ${JSON.stringify({ curveJob, curveSent, curveBack })}`)
  await tap(SH + '[data-testid="fsh-curve-on"]'); await settle()
  await tap(SH + '[data-testid="fsh-curve-on"]'); await settle()
  // the passes again for the size sweep below (Use these settings on the custom take)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${customJob}"]`).catch(() => null); await settle()
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle()
  await tap(SH + '[data-testid="fsh-reuse"]')
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await settle()
  await openSec('sampling')
  await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-pass"]').length === 2, SH, { timeout: 5000 }).catch(() => {})

  // 4) Measured looks at four sizes, dark and light.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => { await PL.page.evaluate(([on, css]) => { let s = document.getElementById('vid-light'); if (on && !s) { s = document.createElement('style'); s.id = 'vid-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await PL.page.waitForTimeout(200) }
  const look = () => PL.page.evaluate(s => {
    const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const root = document.querySelector(s + '[data-testid="fsh"]')
    const R = root.getBoundingClientRect()
    const box = document.querySelector(s + '[data-testid="fsh-box"]') || document.querySelector(s + '.fsh-box')
    const b = box ? box.getBoundingClientRect() : null
    const scopes = [s + '[data-testid="fsh-controls"]', s + '[data-testid="fsh-strip"]']
    const ctl = scopes.flatMap(sc => [...document.querySelectorAll(sc + ' button,' + sc + ' select,' + sc + ' input:not([type=checkbox])')]).filter(vis).filter(e => !e.closest('.fsm-item') && !e.closest('[data-testid="fsh-take-rating"]'))
    const small = ctl.filter(e => e.getBoundingClientRect().height < 24).map(e => [e.dataset.testid || e.getAttribute('aria-label') || e.className, Math.round(e.getBoundingClientRect().height)])
    const clipped = scopes.flatMap(sc => [...document.querySelectorAll(sc + ' .fw-sec-t,' + sc + ' [role=tab],' + sc + ' .fsh-st-name,' + sc + ' .fw-lbl')]).filter(vis).filter(e => e.scrollWidth > e.clientWidth + 1 && !e.title).map(e => e.textContent)
    const out = scopes.flatMap(sc => [...document.querySelectorAll(sc + ' [data-testid]')]).filter(vis).filter(e => !e.closest('[data-testid="fsh-takes"]')).filter(e => { const r = e.getBoundingClientRect(); return r.right > R.right + 1 || r.left < R.left - 1 }).map(e => e.dataset.testid)
    // The takes row scrolls on its own (overflow-x): it must stay inside the page itself.
    const row = document.querySelector(s + '[data-testid="fsh-takes"]'); if (row) { const r = row.getBoundingClientRect(); if (r.right > R.right + 1 || r.left < R.left - 1) out.push('fsh-takes') }
    const texts = scopes.flatMap(sc => [...document.querySelectorAll(sc + ' span,' + sc + ' button,' + sc + ' p')]).filter(vis).filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    const words = (document.querySelector(s + '[data-testid="fsh"]').innerText || '')
    return { viewer: b ? [Math.round(b.width), Math.round(b.height)] : null, small, clipped, out, minText: Math.min(...texts.map(e => parseFloat(getComputedStyle(e).fontSize))), banned: /\bGenerating\b|\bqueued\b|\bpane\b/.test(words), hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, SH)
  for (const [w, h] of [[1600, 1000], [1280, 800], [1024, 768], [496, 790]]) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(500)
    for (const light of [false, true]) {
      await theme(light)
      if (w === 496) { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(300) }
      if (w === 1600 || w === 496) await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-passes"]'); if (e) e.scrollIntoView({ block: 'center' }) }, SH)
      const lk = await look()
      // w46-b: the restored Custom passes stay open in Sampling through every size, so the measure covers their rows.
      lk.passes = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-pass"]')].filter(e => e.getClientRects().length).length, SH)
      console.log(`Video measure ${w}x${h} ${light ? 'light' : 'dark'}: ${JSON.stringify(lk)}`)
      lk.curve = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-curve-svg"]'); if (!e) return null; const r = e.getBoundingClientRect(), c = e.closest('[data-testid="fsh"]').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), r.right <= c.right + 1] }, SH)
      if (w === 1600 || w === 496) PL.step(lk.curve && lk.curve[0] >= 200 && lk.curve[1] >= 70 && lk.curve[2], `Video ${w}x${h} ${light ? 'light' : 'dark'}: the noise schedule graph is whole inside the page ${JSON.stringify(lk.curve)}`)
      if (w === 1600 || w === 496) PL.step(lk.passes === 2, `Video ${w}x${h} ${light ? 'light' : 'dark'}: the two pass rows are on screen for the measure ${lk.passes}`)
      await shot(`video-shot-${light ? 'light' : 'dark'}-${w}`)
      PL.step(lk.viewer && lk.viewer[0] >= (w === 496 ? 200 : 360) && lk.small.length === 0 && lk.clipped.length === 0 && lk.out.length === 0 && lk.minText >= __typeFloor && !lk.banned && !lk.hscroll,
        `Video ${w}x${h} ${light ? 'light' : 'dark'}: viewer ${lk.viewer && lk.viewer.join('x')}, controls >= 24 px, no clipped label, nothing outside the page, text >= ${__typeFloor} px, none of the banned words ${JSON.stringify(lk)}`)
      if (w === 496) { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
    }
    await theme(false)
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  PL.step(PL.errors.length === errors0, `Video: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
