'use strict'
// Film Suite page-live section W11Video (lane w11-video, run with --only W11Video): P1 Video bugs.
// Item 1 (M-18): a fresh Video page never defaults to a paid model: the first Local catalog target is selected.
// /submit, /poll and the routes are fakes. No waits for time: each step waits for its own condition.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
  const page = PL.page, SH = '[data-slot="shoot"] '
  const errors0 = PL.errors.length
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' } if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh-target"] option', { timeout: 8000 }).catch(() => {})
  const model = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]
    return o ? { name: o.textContent, group: o.parentElement && o.parentElement.label, provider: o.dataset.provider, value: e.value, where: (document.querySelector(s + '[data-testid="fsh-model-where"]') || {}).textContent || '' } : null }, SH)
  // ---- Item 1 (M-18): fresh Video page (no stored choice) -> Local model, never FLUX 3 / a Cloud · paid entry.
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.parentElement && o.parentElement.label === 'Local') }, SH, { timeout: 6000 }).catch(() => {})
  const m1 = await model()
  await shot('w11-video-item1-fresh-default')
  PL.step(Boolean(m1) && m1.group === 'Local' && m1.provider === 'comfyui-local' && m1.name === 'MiniMax H3' && m1.where === 'Local' && m1.value === 'minimax-h3-frames-v1',
    `W11Video item 1: a fresh Video page selects the first Local model (MiniMax H3, Frames), never a paid one ${JSON.stringify(m1)}`)
  // ---- Item 1 + 3 (M-18 / M-83): Use in Shoot (Media detail "Use as opening frame") keeps the Local model and puts the
  // picture on keyframe 1 (old: FLUX 3 / Picture).
  const MD = '[data-testid="film-suite-media"] '
  const B = 'imgjob_' + 'b'.repeat(32)
  const kf1 = () => page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fsh-kf-track"]'); const c = t ? [...t.querySelectorAll('[title]')].map(e => e.title).filter(x => /\n/.test(x)) : []; return c[0] ? c[0].split('\n')[0] : null }, SH)
  await page.click('[data-testid="film-suite-media-tab"]', { timeout: 4000 }).catch(() => null)
  await page.click(MD + `[data-testid="media-tile"][data-id="${B}"]`, { timeout: 5000 }).catch(() => null)
  await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
  await page.click(MD + '[data-testid="media-opening-frame"]', { timeout: 4000 }).catch(() => null)
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 5000 }).catch(() => {})
  await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="fsh-kf-track"]'); return Boolean(t && [...t.querySelectorAll('[title]')].some(e => /\.png\n/.test(e.title))) }, SH, { timeout: 5000 }).catch(() => {})
  const m2 = await model(), k2 = await kf1()
  await shot('w11-video-item1-use-in-shoot')
  PL.step(Boolean(m2) && m2.group === 'Local' && m2.provider === 'comfyui-local', `W11Video item 1: Use in Shoot keeps a Local model (never FLUX 3) ${JSON.stringify(m2)}`)
  PL.step(Boolean(k2) && /\.png$/.test(k2), `W11Video item 3: Use in Shoot on MiniMax H3 puts the picture on keyframe 1 ${JSON.stringify(k2)}`)
  // ---- Item 3 (M-83): a picture handed over while FLUX (Picture) was chosen stays keyframe 1 after switching to MiniMax H3.
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  await pick.pickProvider('flux3-managed')
  await page.evaluate(() => { window.__fake.frameCalls = window.__fake.frameCalls || [] })
  await page.click('[data-testid="film-suite-media-tab"]', { timeout: 4000 }).catch(() => null)
  const C = 'imgjob_' + 'c'.repeat(32)
  await page.click(MD + `[data-testid="media-tile"][data-id="${C}"]`, { timeout: 5000 }).catch(() => null)
  await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
  await page.click(MD + '[data-testid="media-opening-frame"]', { timeout: 4000 }).catch(() => null)
  await page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'image_to_video' }, SH, { timeout: 5000 }).catch(() => {})
  const img3 = await page.evaluate(s => { const i = document.querySelector(s + '[data-testid="fsh-start"] input'); return i ? i.value : '' }, SH)
  await pick.pickTarget('minimax-h3-frames-v1')
  await page.waitForFunction(([s, v]) => { const t = document.querySelector(s + '[data-testid="fsh-kf-track"]'); return Boolean(v && t && [...t.querySelectorAll('[title]')].some(e => e.title.split('\n')[0] === v)) }, [SH, img3], { timeout: 4000 }).catch(() => {})
  const k3 = await kf1()
  await shot('w11-video-item3-flux-to-h3')
  PL.step(Boolean(img3) && k3 === img3, `W11Video item 3: switching the handed-over picture from FLUX (Picture) to MiniMax H3 keeps it as keyframe 1 ${JSON.stringify({ image: img3, keyframe1: k3 })}`)
  // ---- Item 4 (M-84): the typed H3 prompt (Frames) is saved into project state and is there after a reload.
  const PID = 'prj_' + '4'.repeat(32)
  await page.evaluate(pid => {
    const base = window.fakeRest
    const P = window.__p4 = { rev: 1, state: { approvedRoots: ['D:/lighthouse'], selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1' }, puts: [] }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/state' && opts.method === 'PUT') { const b = JSON.parse(JSON.stringify(opts.body)); P.puts.push({ rev: b.expected_revision, h3Prompt: b.state && b.state.h3Prompt })
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = b.state; return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: b.state } }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: JSON.parse(JSON.stringify(P.state)) }
      return base(url, opts)
    }
  }, PID)
  const openP4 = async () => { const st = await page.evaluate(() => ({ revision: window.__p4.rev, state: JSON.parse(JSON.stringify(window.__p4.state)) }))
    await require('../lib/shoot-project.cjs')(page, SH, { project: { project_id: PID, name: 'Lighthouse', revision: 1, approved_roots: ['D:/lighthouse'] }, shoot: st, directory: 'D:/lighthouse' }) }
  await openP4()
  await pick.pickTarget('minimax-h3-frames-v1')
  const PROMPT4 = '[Shot 4] Slow push-in on the lighthouse at dusk; the lamp turns on.'
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', PROMPT4).catch(() => null)
  await page.waitForFunction(p => window.__p4.puts.some(x => x.h3Prompt === p), PROMPT4, { timeout: 6000 }).catch(() => {})
  const saved4 = await page.evaluate(() => window.__p4.state.h3Prompt || '')
  // Reload: leave the project, then open it again from the backend's state.
  await page.evaluate(() => { window.__shootContext.set({ kind: 'none', project: null, contextEpoch: 7104 }) }).catch(() => {})
  await PL.decideNoProject().catch(() => {})
  await openP4()
  await page.waitForFunction(([s, p]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === p }, [SH, PROMPT4], { timeout: 5000 }).catch(() => {})
  const back4 = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e ? e.value : null }, SH)
  const dbg4 = await page.evaluate(() => ({ puts: window.__p4.puts.slice(-4), now: window.__p4.state.h3Prompt, target: window.__p4.state.selectedTargetId }))
  await shot('w11-video-item4-prompt-after-reload')
  PL.step(saved4 === PROMPT4 && back4 === PROMPT4, `W11Video item 4: the typed H3 prompt is saved into project state (h3Prompt) and survives a reload ${JSON.stringify({ saved: saved4, afterReload: back4, ...(back4 === PROMPT4 ? {} : dbg4) })}`)
  await page.evaluate(() => { window.__shootContext.set({ kind: 'none', project: null, contextEpoch: 7105 }) }).catch(() => {})
  await PL.decideNoProject().catch(() => {})
  // ---- Item 2 (M-1, owner decision): in a project, an output folder under no approved root blocks Generate with a named
  // reason; choosing it (Browse…) approves it through the project's roots update (PUT /projects/metadata), then save_to
  // lies under an approved root and the blocker is gone.
  const PID2 = 'prj_' + '2'.repeat(32)
  // A fresh page for item 2 (the item-4 project's workbench is gone with it).
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' } })
  await PL.install('full')
  await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
  await page.evaluate(pid => {
    const base = window.fakeRest
    const P = window.__p2 = { rev: 1, mrev: 1, roots: ['D:/lighthouse'], state: { approvedRoots: ['D:/lighthouse'], selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1', h3Prompt: '[Shot 2] The lamp turns.' }, meta: [] }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/metadata' && opts.method === 'PUT') { const b = JSON.parse(JSON.stringify(opts.body)); P.meta.push(b)
        if (b.expected_revision !== P.mrev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.mrev += 1; P.roots = b.approved_roots; return { project_id: pid, name: b.name, revision: P.mrev, approved_roots: b.approved_roots } }
      if (url === '/projects/state' && opts.method === 'PUT') { const b = JSON.parse(JSON.stringify(opts.body)); if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = b.state; return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: b.state } }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: JSON.parse(JSON.stringify(P.state)) }
      return base(url, opts)
    }
  }, PID2)
  await require('../lib/shoot-project.cjs')(page, SH, { project: { project_id: PID2, name: 'Lighthouse', revision: 1, approved_roots: ['D:/lighthouse'] }, shoot: { revision: 1, state: await page.evaluate(() => JSON.parse(JSON.stringify(window.__p2.state))) }, directory: 'D:/lighthouse' })
  await pick.pickTarget('minimax-h3-frames-v1')
  const genState = () => page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const root = document.querySelector(s + '[data-testid="fsh"]')
    return { disabled: g ? g.disabled : null, title: g ? (g.title || g.getAttribute('aria-label') || '') : '', named: /Output folder not approved/.test((root ? root.innerText : '') + ' ' + (g ? g.title : '')) } }, SH)
  // Lane p5c-frm (Project charter decision 2) replaces w11 item 2: Video has no output folder of its own, so there is nothing to
  // type or browse. A project whose saved Video state still names a folder under no approved root (D:/takes/lighthouse) is
  // neither blocked nor sends that folder: the backend writes into the project's output folder.
  await page.evaluate(() => { window.__p2.state = { ...window.__p2.state, outputFolder: 'D:/takes/lighthouse' } })
  const outSel = SH + '[data-testid="fsh-output-folder"]'
  await page.click(SH + '[data-testid="fsh-more"] .fim-blk-h', { timeout: 2000 }).catch(() => null)
  const g1 = await genState()
  await shot('w11-video-item2-no-folder')
  PL.step(await page.locator(outSel + ', ' + SH + '[data-testid="fsh-output-browse"], ' + SH + '[data-testid="fsh-output-name"]').count() === 0 && !g1.named && g1.title !== 'No output folder',
    `W11Video item 2 (p5c-frm): Video has no Output folder / Browse… / File name; no "Output folder not approved" block ${JSON.stringify(g1)}`)
  const meta2 = await page.evaluate(() => ({ puts: window.__p2.meta.length, roots: window.__p2.roots }))
  PL.step(meta2.puts === 0 && JSON.stringify(meta2.roots) === '["D:/lighthouse"]', `W11Video item 2 (p5c-frm): no folder is approved from Video (PUT /projects/metadata never sent) ${JSON.stringify(meta2)}`)
  await page.evaluate(() => { window.__shootContext.set({ kind: 'none', project: null, contextEpoch: 7202 }) }).catch(() => {})
  await PL.decideNoProject().catch(() => {})
  // ---- Item 5 (M-81 / U-59 / U-158): an agent write to Shoot state never jams the page. After "changed elsewhere",
  // Reload clears it (the agent's change lands, the artist's edit stays) and Generate works; Retry works too.
  const PID5 = 'prj_' + '5'.repeat(32)
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' } if (window.__fake) window.__fake.shootSubmits = [] })
  await PL.install('full')
  await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
  await page.evaluate(pid => {
    const base = window.fakeRest
    const P = window.__p5 = { rev: 1, state: { approvedRoots: ['D:/lighthouse'], outputFolder: 'D:/lighthouse/takes', selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1', h3Prompt: '[Shot 5] The lamp.', h3Duration: 5 }, puts: [] }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/state' && opts.method === 'PUT') { const b = JSON.parse(JSON.stringify(opts.body)); P.puts.push({ rev: b.expected_revision, h3Prompt: b.state && b.state.h3Prompt, h3Duration: b.state && b.state.h3Duration, jobs: Boolean(b.state && ((b.state.jobs || []).length || (b.state.pending || []).length)) })
        // Exactly project_store._validate_path_text: a path-text key holding null is refused (invalid_project).
        if (/"(keyframeSources|keyframeFits|saveTo|folder|input_image|input_video)":null/.test(JSON.stringify(b.state))) return { error: { code: 'invalid_project', message: 'Project request is invalid' } }
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = b.state; return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: b.state } }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: pid, revision: P.rev, updated_at: '2026-10-25T10:00:00Z', state: JSON.parse(JSON.stringify(P.state)) }
      return base(url, opts)
    }
  }, PID5)
  await require('../lib/shoot-project.cjs')(page, SH, { project: { project_id: PID5, name: 'Lighthouse', revision: 1, approved_roots: ['D:/lighthouse'] }, shoot: { revision: 1, state: await page.evaluate(() => JSON.parse(JSON.stringify(window.__p5.state))) }, directory: 'D:/lighthouse' })
  await pick.pickTarget('minimax-h3-frames-v1')
  const banner = () => page.evaluate(s => (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', SH)
  const agentWrite = change => page.evaluate(c => { const P = window.__p5; P.state = { ...P.state, ...c }; P.rev += 1 }, change)
  const typeAndConflict = async text => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text).catch(() => null)
    await page.waitForFunction(s => /changed elsewhere/.test((document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || ''), SH, { timeout: 6000 }).catch(() => {})
    return banner()
  }
  // The page's first save lands, then the agent writes the shot (continuo_suite_action / PUT /projects/state elsewhere).
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 5] The lamp turns on.').catch(() => null)
  await page.waitForFunction(() => window.__p5.puts.some(x => x.h3Prompt === '[Shot 5] The lamp turns on.' && x.rev === 1), null, { timeout: 6000 }).catch(() => {})
  await agentWrite({ outputFolder: 'D:/lighthouse/agent-takes' })
  const b0 = await typeAndConflict('[Shot 5] The lamp turns on at dusk.')
  await page.click(SH + '.fsh-banner[role="alert"] button:has-text("Reload")', { timeout: 3000 }).catch(() => null)
  await page.waitForFunction(s => !document.querySelector(s + '.fsh-banner[role="alert"]'), SH, { timeout: 5000 }).catch(() => {})
  const r1 = await page.evaluate(s => ({ banner: (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', saved: { prompt: window.__p5.state.h3Prompt, outputFolder: window.__p5.state.outputFolder }, rev: window.__p5.rev }), SH)
  await shot('w11-video-item5-after-reload')
  PL.step(/changed elsewhere/.test(b0) && !r1.banner && r1.saved.prompt === '[Shot 5] The lamp turns on at dusk.' && r1.saved.outputFolder === 'D:/lighthouse/agent-takes',
    `W11Video item 5: after an agent write, Reload clears "changed elsewhere": the agent's change (output folder) and the artist's prompt are both saved ${JSON.stringify({ before: b0.slice(0, 40), ...r1 })}`)
  const n5 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000 }).catch(() => null)
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n5, { timeout: 8000 }).catch(() => {})
  const sub5 = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  // Item 6 (found on the bench take): the saved job of a catalog take carries no null path text (project_store
  // _validate_path_text refuses keyframeSources/keyframeFits null: "Saving Shoot failed" after every H3 take).
  await page.waitForFunction(() => window.__p5.puts.some(x => x.jobs), null, { timeout: 6000 }).catch(() => {})
  const nul6 = await page.evaluate(() => { const P = window.__p5; const jobs = (P.state.jobs || []).concat(P.state.pending || []); const bad = []
    const walk = (v, k) => { if (v === null && ['keyframeSources', 'keyframeFits', 'saveTo', 'folder', 'input_image', 'input_video'].includes(k)) bad.push(k); else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk) }
    walk(jobs, ''); return { jobs: jobs.length, nullPaths: bad } })
  PL.step(nul6.jobs >= 1 && nul6.nullPaths.length === 0, `W11Video item 6: a saved H3 take carries no null path text the backend refuses ${JSON.stringify(nul6)}`)
  PL.step(Boolean(sub5) && sub5.target_id === 'minimax-h3-frames-v1' && sub5.args && sub5.args.prompt === '[Shot 5] The lamp turns on at dusk.' && sub5.save_to === '',
    `W11Video item 5: Generate works after Reload (the artist's prompt; p5c-frm: a project take names no folder, the backend's project output folder) ${JSON.stringify(sub5 && { target: sub5.target_id, prompt: sub5.args && sub5.args.prompt, save_to: sub5.save_to })}`)
  // Retry: another agent write, then Retry publishes the artist's version on the latest revision (old: same refusal again).
  await page.waitForFunction(() => { const P = window.__p5; const l = P.puts[P.puts.length - 1]; return l && l.rev === P.rev - 1 }, null, { timeout: 6000 }).catch(() => {})
  await agentWrite({ h3Seed: '77' })
  const b2 = await typeAndConflict('[Shot 5] Gulls cross the beam.')
  await page.click(SH + '.fsh-banner[role="alert"] button:has-text("Retry")', { timeout: 3000 }).catch(() => null)
  await page.waitForFunction(s => !document.querySelector(s + '.fsh-banner[role="alert"]'), SH, { timeout: 5000 }).catch(() => {})
  const r2 = await page.evaluate(s => ({ banner: (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', saved: window.__p5.state.h3Prompt }), SH)
  await shot('w11-video-item5-after-retry')
  PL.step(/changed elsewhere/.test(b2) && !r2.banner && r2.saved === '[Shot 5] Gulls cross the beam.', `W11Video item 5: Retry after "changed elsewhere" saves the artist's version on the latest revision and clears the banner ${JSON.stringify({ before: b2.slice(0, 40), ...r2 })}`)
  await page.evaluate(() => { window.__shootContext.set({ kind: 'none', project: null, contextEpoch: 7305 }) }).catch(() => {})
  //@@ITEMS@@
  PL.step(PL.errors.length === errors0, `W11Video: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
})
