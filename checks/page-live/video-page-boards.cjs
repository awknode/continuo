'use strict'
// Film Suite page-live section W10Video (lane w10-video, run with --only W10Video): the Video page to its
// approved boards E12 / E10 / E11 (w10-audit rows). Item 1: no "This PC", no "Runs on"; Model groups are
// Local and Cloud · paid, names only (where it runs is the group). Item 2: the catalog targets of one
// model_family are ONE model (MiniMax H3); Mode picks the target, continuations included; /submit still
// carries the target id (agent = UI). Items 3-7 below. /submit, /poll and the routes are fakes.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
  const page = PL.page, SH = '[data-slot="shoot"] '
  const FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1', EXT = 'minimax-h3-extend-mctx-v1'
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  const tap = sel => page.click(sel, { timeout: 3000 }).catch(() => null)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const errors0 = PL.errors.length
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = light => page.evaluate(([on, css]) => { let s = document.getElementById('w10v-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w10v-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }, [light, LIGHT])
  const size = async (w, h) => { await page.setViewportSize({ width: w, height: h }); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))) }
  const SIZES = [[1600, 1000], [496, 790]]
  const openShot = async w => { if (w < 900) { const on = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH); if (!on) await tap(SH + '[data-testid="fsh-sheet-btn-controls"]') } }
  const closeShot = async w => { if (w < 900) { const on = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH); if (on) await tap(SH + '[data-testid="fsh-sheet-btn-controls"]') } }

  await size(1600, 1000)
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' } if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  const { CHAIN_FAKE } = require('./chain-fake.cjs')
  const H3X = () => { const base = window.fakeRest; window.__w10 = { ctl: 0 }; window.fakeRest = async (url, opts = {}) => {
    if (url === '/generation/h3/controls') { window.__w10.ctl += 1; return { schema: 'studio.h3-controls/1', targets: ['minimax-h3-frames-v1', 'minimax-h3-references-v1'], engine: 'checked', count: { min: 1, max: 8 }, controls: [
      { id: 'turbo', section: 'sampling', kind: 'boolean', label: 'Turbo', default: true, state: 'available', evidence: { state: 'rendered' }, proof: 'rendered' },
      { id: 'recipe', section: 'sampling', kind: 'select', label: 'Recipe', default: 'native', options: [{ value: 'native', state: 'available', evidence: { state: 'untested' } }, { value: 'sandwich', state: 'available', evidence: { state: 'rendered' } }], proof: 'rendered' },
      { id: 'loras', section: 'loras', kind: 'lora_list', label: 'LoRAs', default: [], max: 8, state: 'available', files: ['h3/h3-style-h.safetensors'], evidence: { state: 'rendered' }, proof: 'rendered' },
      { id: 'cache', section: 'performance', kind: 'select', label: 'Cache', default: 'none', options: [{ value: 'none', state: 'available', evidence: { state: 'untested' } }, { value: 't8', state: 'available', evidence: { state: 'untested' } }], proof: 'untested' }] } }
    const r = await base(url, opts)
    if (url === '/submit' && r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false
    return r } }
  await PL.install('full', { before: [CHAIN_FAKE, H3X] })
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})
  await pick.pickTarget(FR)

  // ---- Item 1 + 2: Model = names in Local / Cloud · paid; no "This PC", no "Runs on"; Mode picks the target.
  const head = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), qa = sel => [...document.querySelectorAll(s + sel)]
    const root = q('[data-testid="fsh"]')
    return { groups: qa('[data-testid="fsh-target"] optgroup').map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.textContent)]),
      runsOn: Boolean(q('[data-testid="fsh-provider"]')) || /\bRuns on\b/.test(root ? root.innerText : ''), thisPc: /This PC/.test(root ? root.innerText : '') || qa('option').some(o => /This PC/.test(o.textContent)),
      where: (q('[data-testid="fsh-model-where"]') || {}).textContent || '', value: (q('[data-testid="fsh-target"]') || {}).value || '',
      mode: qa('[data-testid="fsh-mode-switch"] button').map(b => [b.textContent, b.dataset.target, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().height)]),
      dir: qa('[data-testid="fsh-direction"] button').map(b => [b.textContent, b.dataset.target, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().height)]) }
  }, SH)
  const h1 = await head()
  PL.step(JSON.stringify(h1.groups.map(g => g[0])) === '["Local","Cloud · paid"]' && JSON.stringify(h1.groups[0][1]) === '["MiniMax H3"]' && h1.groups[1][1].includes('FLUX 3') && h1.groups[1][1].includes('Wan 3.0') && h1.groups.every(g => g[1].every(t => !/·/.test(t))),
    `W10Video item 1: Model groups are Local and Cloud · paid, names only (MiniMax H3; FLUX 3, Wan 3.0) ${JSON.stringify(h1.groups)}`)
  PL.step(!h1.runsOn && !h1.thisPc && h1.where === 'Local', `W10Video item 1: no "Runs on" row, no "This PC" anywhere; the field says Local ${JSON.stringify({ runsOn: h1.runsOn, thisPc: h1.thisPc, where: h1.where })}`)
  const modes = h1.mode.map(m => m[0])
  // Lane p5b-vid (charter Video decision 1): Mode is one switch Text | Keyframes | References | Continue (what H3 declares);
  // Extend | Prepend | Fill gap are the Direction inside Continue, absent outside it.
  PL.step(JSON.stringify(modes) === '["Text","Keyframes","References","Continue"]' && (h1.mode.find(m => m[1] === FR) || [])[2] === 'true' && h1.mode.every(m => m[3] >= 24) && h1.dir.length === 0,
    `W10Video item 2: MiniMax H3 is one model; Mode = Text | Keyframes | References | Continue (from the catalog), Keyframes (Frames) on, >= 24 px, no Direction outside Continue ${JSON.stringify({ mode: h1.mode, dir: h1.dir })}`)
  await pick.pickTarget(EXT)
  const h2 = await head()
  await pick.pickTarget(FR)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 3] The red boat slips out of the harbour at dawn.').catch(() => null)
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n0 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await tap(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n0, { timeout: 8000 }).catch(() => {})
  const sub = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  PL.step(JSON.stringify(h2.groups) === JSON.stringify(h1.groups) && (h2.mode.find(m => m[0] === 'Continue') || [])[2] === 'true' && (h2.dir.find(m => m[1] === EXT) || [])[2] === 'true' && sub && sub.provider_id === 'comfyui-local' && sub.target_id === FR,
    `W10Video item 2: Continue · Direction Extend selects the Extend target inside the same model (the Model list is unchanged); Generate in Keyframes posts target_id ${FR} (the agent's continuo_video_submit id) ${JSON.stringify({ ext: [h2.mode.find(m => m[0] === 'Continue'), h2.dir.find(m => m[1] === EXT)], sub: sub && [sub.provider_id, sub.target_id] })}`)
  await pick.pickProvider('flux3-managed')
  const h3 = await head()
  PL.step(h3.where === 'Nous Portal' && !h3.runsOn && !h3.mode.length, `W10Video item 1: a cloud model names its provider in the field (no second select) ${JSON.stringify({ where: h3.where, runsOn: h3.runsOn })}`)
  await pick.pickTarget(FR)
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light); await openShot(w)
      const g = await page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="fsh-target"]'); const where = document.querySelector(s + '[data-testid="fsh-model-where"]'); const seg = [...document.querySelectorAll(s + '[data-testid="fsh-mode-switch"] button')]; const R = sel ? sel.getBoundingClientRect() : null
        return { sel: R ? [Math.round(R.width), Math.round(R.height)] : null, where: where ? Math.round(where.getBoundingClientRect().height) : 0, segMin: Math.min(...seg.map(b => Math.round(b.getBoundingClientRect().height))), segHidden: seg.filter(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(e && b.contains(e)) }).length, segOut: seg.filter(b => { const r = b.getBoundingClientRect(), p = b.closest('.fsh-cmode').getBoundingClientRect(); return r.right > p.right + 1 || r.left < p.left - 1 }).length } }, SH)
      await shot(`w10-video-model-${light ? 'light' : 'dark'}-${w}`)
      PL.step(g.sel && g.sel[1] >= 24 && g.sel[0] >= 120 && g.segMin >= 24 && g.segOut === 0 && g.segHidden === 0, `W10Video item 1/2 ${w} ${light ? 'light' : 'dark'}: Model select ${g.sel && g.sel.join('x')}, Mode buttons >= 24 px inside their row, none covered (hit test) ${JSON.stringify(g)}`)
      await closeShot(w)
    }
    await theme(false)
  }
  await size(1600, 1000)

  // ---- Item 3: eight sections, collapsed on open; Editing and Sequence from what the catalog / video-steps declare.
  const secs = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-sections"] > .fw-sec')].map(e => ({ id: e.dataset.blk, open: !e.classList.contains('is-collapsed'), sum: (e.querySelector('.fw-sec-sum') || {}).textContent || '', reset: Boolean(e.querySelector('.fsh-sec-reset')), h: Math.round((e.querySelector('.fw-sec-h') || e).getBoundingClientRect().height) })), SH)
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-sections"] > .fw-sec').length >= 6, SH, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fsh-sec-sequence"]')), SH, { timeout: 4000 }).catch(() => {})
  const s3 = await secs()
  PL.step(JSON.stringify(s3.map(x => x.id)) === '["generation","sampling","loras","upscale","finishing","editing","sequence","performance"]' && s3.every(x => !x.open && x.sum && !x.reset && x.h >= 24),
    `W10Video item 3: eight sections in board order, all collapsed on open, each with a one-line summary, no reset untouched ${JSON.stringify(s3)}`)
  const e3 = s3.find(x => x.id === 'editing') || {}, q3 = s3.find(x => x.id === 'sequence') || {}
  PL.step(e3.sum === 'Off' && q3.sum === 'Single shot', `W10Video item 3: Editing reads Off, Sequence reads Single shot ${JSON.stringify({ e3, q3 })}`)
  await tap(SH + '[data-testid="fsh-sec-editing"] .fw-sec-h')
  await page.waitForSelector(SH + '[data-testid="fsh-edit"]', { timeout: 3000 }).catch(() => {})
  const editOpts = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-edit"] option')].map(o => [o.value, o.textContent]), SH)
  await page.selectOption(SH + '[data-testid="fsh-edit"]', EXT, { timeout: 3000 }).catch(() => null)
  await page.waitForFunction(([s, id]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === id, [SH, EXT], { timeout: 3000 }).catch(() => {})
  const e4 = (await secs()).find(x => x.id === 'editing') || {}
  const mode4 = await pick.current()
  await tap(SH + '[data-testid="fsh-sec-reset-editing"]')
  await page.waitForFunction(([s, id]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === id, [SH, FR], { timeout: 3000 }).catch(() => {})
  const mode5 = await pick.current()
  PL.step(JSON.stringify(editOpts.map(o => o[1])) === '["Off","Extend","Prepend","Fill gap"]' && mode4 === EXT && e4.reset && mode5 === FR,
    `W10Video item 3: Editing holds Edit Off | Extend | Prepend | Fill gap (the catalog's continuation targets, = Mode); a change shows the reset, the reset returns to Frames ${JSON.stringify({ editOpts, mode4, reset: e4.reset, mode5 })}`)
  if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-seq-meta"]')), SH))) { await pick.pickTarget(FR); await tap(SH + '[data-testid="fsh-sec-sequence"] .fw-sec-h') }
  await page.waitForSelector(SH + '[data-testid="fsh-seq-meta"]', { timeout: 3000 }).catch(() => {})
  const seq = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-seq-meta"] dt')].map(d => [d.textContent, d.nextElementSibling.textContent]), SH)
  PL.step(JSON.stringify(seq) === '[["Run","Single shot"],["Marks","up to 2 · first and last"],["Motion guide","None"],["Frames","24 fps · 4–15 s"]]',
    `W10Video item 3: Sequence holds what the target's video-step manifest declares (Frames: 2 marks first/last, no motion guide) ${JSON.stringify(seq)}`)
  await shot('w10-video-sections-open-1600')
  await page.evaluate(() => { window.__storage['filmSuite.shoot.sections'] = {} })
  await pick.pickTarget(EXT)
  const s6 = await secs()
  await pick.pickTarget(FR)
  PL.step(!s6.some(x => x.id === 'sequence') && s6.some(x => x.id === 'editing'), `W10Video item 3: a target whose manifest declares no sequence (Extend) omits Sequence ${JSON.stringify(s6.map(x => x.id))}`)
  // Re-open: everything collapsed again for a fresh store.
  await page.evaluate(() => { delete window.__storage['filmSuite.shoot.sections'] })
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light); await openShot(w)
      const g = await page.evaluate(s => { const vis = e => e.getClientRects().length > 0; const hs = [...document.querySelectorAll(s + '[data-testid="fsh-sections"] .fw-sec-h')].filter(vis); const sums = [...document.querySelectorAll(s + '[data-testid="fsh-sections"] .fw-sec-sum')].filter(vis)
        return { n: hs.length, minH: Math.min(...hs.map(e => Math.round(e.getBoundingClientRect().height))), cut: sums.filter(e => e.scrollWidth > e.clientWidth + 1 && !e.title).length, font: Math.min(...sums.map(e => parseFloat(getComputedStyle(e).fontSize))) } }, SH)
      await shot(`w10-video-sections-${light ? 'light' : 'dark'}-${w}`)
      PL.step(g.n >= 8 && g.minH >= 24 && g.cut === 0 && g.font >= 11, `W10Video item 3 ${w} ${light ? 'light' : 'dark'}: 8 section heads >= 24 px, summaries >= 11 px, none cut without a tooltip ${JSON.stringify(g)}`)
      await closeShot(w)
    }
    await theme(false)
  }
  await size(1600, 1000)

  // ---- Item 4: under the viewer, always (also without a take): transport, tools, the track, the takes strip; no empty band.
  const under = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), qa = sel => [...document.querySelectorAll(s + sel)]
    const vis = e => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const R = e => e.getBoundingClientRect()
    const box = q('[data-testid="fsh-box"]'), stage = q('[data-testid="fsh-stage"]'), strip = q('[data-testid="fsh-strip"]'), bar = q('[data-testid="fsh-bar"]') || q('[data-testid="fsh-transport"]')
    const play = bar ? bar.querySelector('[data-testid="fsh-play"],[data-testid="fsh-idle-play"]') : null
    const last = strip ? [...strip.children].filter(vis).pop() : null
    const kids = strip ? [...strip.children].filter(vis).map(e => e.dataset.testid || e.className) : []
    return { box: vis(box) ? [Math.round(R(box).width), Math.round(R(box).height), Math.round(R(box).top)] : null, transport: vis(bar) && Boolean(play), barUnderBox: vis(bar) && vis(box) ? R(bar).top >= R(box).bottom - 1 : false,
      timecode: Boolean(bar && bar.querySelector('[data-testid="fsh-timecode"]')), scrub: Boolean(bar && bar.querySelector('[data-testid="fsh-scrub"]')),
      tools: qa('[data-testid="fsh-tools"] button').filter(vis).map(b => [b.dataset.testid, b.disabled || b.getAttribute('aria-disabled') === 'true', Math.round(R(b).height), Boolean(b.title)]), /* Design change w36-disabled 1 Video (not a weakened check): an off control is aria-disabled, focusable, and names why */
      lanes: qa('[data-testid="fsh-strip"] [data-testid^="fsh-lane-"]').filter(e => vis(e) && e.classList.contains('fsh-st-lane')).map(e => e.dataset.testid),
      takes: vis(q('[data-testid="fsh-takes"]')) ? [Math.round(R(q('[data-testid="fsh-takes"]')).height), q('[data-testid="fsh-takes"]').innerText.trim()] : null,
      order: kids, gap: stage && last ? Math.round(R(stage).bottom - (R(last).bottom + stage.scrollTop)) : null, reach: stage ? (stage.scrollHeight <= stage.clientHeight + 1 || /auto|scroll/.test(getComputedStyle(stage).overflowY)) : false, editorInStrip: Boolean(strip && strip.querySelector('[data-testid="fsh-work"]:not([hidden])')),
      // the largest vertical hole between consecutive visible blocks under the viewer (vision saw ~120 px inside the editor)
      hole: (() => { const blocks = [box, bar, ...(strip ? [...strip.children].filter(vis) : [])].filter(Boolean); const work = strip && strip.querySelector('[data-testid="fsh-work"]:not([hidden]) .fsh-work-in'); if (work) { const inner = [...work.querySelectorAll('*')].filter(vis); const b = Math.max(...inner.map(e => R(e).bottom)); blocks.push({ getBoundingClientRect: () => ({ top: R(work).top, bottom: b }) }) } const rs = blocks.map(e => e.getBoundingClientRect()).sort((a, b) => a.top - b.top); let h = 0, low = rs.length ? rs[0].bottom : 0; for (const r of rs.slice(1)) { h = Math.max(h, Math.round(r.top - low)); low = Math.max(low, r.bottom) } return h })(),
      prose: strip ? /No take|Write a prompt|Your clip plays/.test(strip.innerText) : false }
  }, SH)
  // lane p5e-vid (charter Video 11): Take and Audio lanes exist only with content (a take shown / a sound track).
  const ok4 = (u, w, take = Boolean(u.takes && u.takes[1] !== '')) => u.box && u.box[0] >= (w < 900 ? 200 : 360) && u.transport && u.barUnderBox && u.timecode && u.scrub && u.tools.length >= 6 && u.tools.every(t => t[2] >= 24 && t[3]) /* w33-design: Undo moved from the tools to the page bar (DESIGN.md Shared components 2) */
    && u.lanes.includes('fsh-lane-keys') === !u.editorInStrip && u.lanes.includes('fsh-lane-take') === take && !u.lanes.includes('fsh-lane-audio') && u.takes && u.takes[0] >= 40 && !u.prose && u.gap !== null && u.gap <= 24 && (u.gap >= -1 || u.reach) && u.hole <= 24
  await pick.pickTarget(FR)
  await page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-work"]:not([hidden])')), SH))) await tap(SH + '[data-testid="fsh-tool-editor"]')
  const u0 = await under()
  console.log('W10Video item 4 measure FR no take: ' + JSON.stringify(u0))
  PL.step(ok4(u0, 1600) && u0.editorInStrip, `W10Video item 4 1600 H3 Frames, keyframe track open: viewer, transport (play, timecode, scrubber) under it, >= 6 tool icons (Undo in the bar), track Keyframes only (Take / Audio lanes only with content, p5e-vid), takes strip (empty, no prose), gap to the stage end <= 24 px ${JSON.stringify(u0)}`)
  await shot('w10-video-under-frames-dark-1600')
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light)
      const u = await under()
      await shot(`w10-video-under-${light ? 'light' : 'dark'}-${w}`)
      // Lane w39-p2-icons: the row under the player, every tool its own pinned glyph (fails on the base bundle: Safe
      // area and Keyframe track drew one dashed frame).
      const gr = await require('../lib/glyph-row.cjs').glyphRow(page, SH + '[data-testid="fsh-tools"]', 'testid', require('../lib/glyph-row.cjs').VIDEO, 6)
      PL.step(gr.ok, `W10Video item 4 ${w} ${light ? 'light' : 'dark'}: Video tool row, ${gr.text}`)
      PL.step(ok4(u, w), `W10Video item 4 ${w} ${light ? 'light' : 'dark'} (keyframe track open): transport, tools, track, takes strip under the viewer, gap ${u.gap} px, largest hole ${u.hole} px ${JSON.stringify({ box: u.box, tools: u.tools.length, lanes: u.lanes, takes: u.takes, gap: u.gap })}`)
    }
    await theme(false)
  }
  await size(1600, 1000)
  // With a finished take: the player's transport, the take lane holds the take; gap still <= 24 px.
  await pick.pickTarget(FR)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 3] Gulls lift off the quay.').catch(() => null)
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n4 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await tap(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n4, { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return v && v.readyState >= 1 }, SH, { timeout: 8000 }).catch(() => {})
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light)
      const u = await under()
      const film = await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-lane-take"] .fsh-st-film')), SH)
      await shot(`w10-video-under-take-${light ? 'light' : 'dark'}-${w}`)
      PL.step(ok4(u, w) && film && u.takes[1] !== '', `W10Video item 4 ${w} ${light ? 'light' : 'dark'} (one take): player transport, take lane holds the take, takes strip has its tile, gap ${u.gap} px, largest hole ${u.hole} px ${JSON.stringify({ box: u.box, gap: u.gap, film, takes: u.takes })}`)
    }
    await theme(false)
  }
  await size(1600, 1000)

  // ---- Item 5: footer = Generate × N as one row, under it "Local · ~2 min · Take N" (next take from the strip; p5e-vid, charter Video 11).
  const foot = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), R = e => e.getBoundingClientRect()
    const g = q('[data-testid="fsh-generate"]'), n = q('[data-testid="fsh-count-n"]'), line = q('[data-testid="fsh-foot-line"]')
    const takes = document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length
    const vis = e => e && e.getClientRects().length > 0
    return { line: line ? line.innerText.replace(/\s+/g, ' ').trim() : '', title: line ? line.title : '', where: (q('[data-testid="fsh-foot-where"]') || {}).textContent || '', next: (q('[data-testid="fsh-foot-next"]') || {}).textContent || '', takes,
      oneRow: vis(g) && vis(n) ? Math.abs((R(g).top + R(g).bottom) / 2 - (R(n).top + R(n).bottom) / 2) <= 2 && R(n).left >= R(g).right - 1 : false, /* w33-design: one row = one centre line (footer primary 36, the count a 28 px control, DESIGN.md point 9) */ under: vis(g) && vis(line) ? R(line).top >= R(g).bottom - 1 : false,
      h: vis(n) ? [Math.round(R(g).height), Math.round(R(n).height)] : null, font: line ? parseFloat(getComputedStyle(line).fontSize) : 0, cut: line ? [...line.querySelectorAll('span')].some(e => e.scrollWidth > e.clientWidth + 1) && !line.title : false }
  }, SH)
  await pick.pickTarget(FR)
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light); await openShot(w)
      const f = await foot()
      await shot(`w10-video-footer-${light ? 'light' : 'dark'}-${w}`)
      // Design change w39-face 2 (not a weakened check): GEM-220, no place/time on the line (Image's footer); it reads "Take N".
      PL.step(f.where === '' && f.next === `Take ${f.takes + 1}` && /^Take \d+$/.test(f.line) && /^Local · Usually about \d+ min · Take \d+$/.test(f.title) && f.oneRow && f.under && f.h && f.h.every(x => x >= 24) && f.font >= 11 && !f.cut,
        `W10Video item 5 ${w} ${light ? 'light' : 'dark'}: Generate × N on one row, under it "${f.line}" (next take = strip + 1; place and time in the tooltip, w39-face 2) ${JSON.stringify(f)}`)
      await closeShot(w)
    }
    await theme(false)
  }
  await size(1600, 1000)
  await pick.pickProvider('gmi-cloud')
  const f2 = await foot()
  await pick.pickTarget(FR)
  // Design change w39-face 2 (not a weakened check): a cloud model still names its provider on the line (RunsOnChip rule);
  // its catalog time moves to the line's tooltip.
  PL.step(f2.where === 'GMI Cloud' && /^GMI Cloud · Usually about 3-6 min · Take \d+$/.test(f2.title) && /^Take \d+$/.test(f2.next), `W10Video item 5: a cloud model names its provider on the line and its catalog time in the tooltip ${JSON.stringify(f2)}`)

  // ---- Item 6: "Project changed elsewhere" only when the SHOT changed elsewhere, not when only approved_roots /
  // metadata moved (the backend's read repairs approvedRoots and bumps the shoot revision: reproduced here).
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['D:/harbour'], shoot: { revision: 1, state: { approvedRoots: ['D:/harbour'] } } }
  await page.evaluate(p => {
    const base = window.fakeRest
    const P = window.__p6 = { rev: 1, state: { approvedRoots: ['D:/harbour'] }, puts: [], reads: 0, otherShot: false }
    window.fakeRest = async (url, opts = {}) => {
      if (/^\/projects\//.test(url)) (P.urls = P.urls || []).push((opts.method || 'POST') + ' ' + url)
      // Exactly routes/projects/state_1.py: a stale expected_revision is refused with the route's project error
      // (helpers_1._project_error_response: code + the shared message); a write and a read answer project_id, revision, updated_at, state.
      if (url === '/projects/state' && opts.method === 'PUT') { const b = JSON.parse(JSON.stringify(opts.body)); P.puts.push({ rev: b.expected_revision, prompt: b.state && b.state.h3Prompt })
        if (!b.project_ref || b.project_ref.project_id !== p.project_id) return { error: { code: 'project_unavailable', message: 'Project is unavailable' } }
        if (!Number.isInteger(b.expected_revision) || b.expected_revision < 1) return { error: { code: 'invalid_project', message: 'Project request is invalid' } }
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = b.state; return { project_id: p.project_id, revision: P.rev, updated_at: '2026-10-24T10:00:00Z', state: b.state } }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) { P.reads += 1; return { project_id: p.project_id, revision: P.rev, updated_at: '2026-10-24T10:00:00Z', state: JSON.parse(JSON.stringify(P.state)) } }
      return base(url, opts)
    }
  }, PROJECT)
  // Harness hook (lane w10-fixa item 7): open the project through the real chooser so the workspace mounts in project context
  // and its shoot-state saves are PUT /projects/state (setting $shootContext alone left the workbench in No Project: no saves).
  await require('../lib/shoot-project.cjs')(page, SH, { project: { project_id: PROJECT.project_id, name: PROJECT.name, revision: PROJECT.revision, approved_roots: PROJECT.approved_roots }, shoot: PROJECT.shoot, directory: 'D:/harbour' })
  // The sampling target keeps its prompt in the shoot state (h3Prompt): a typed word is a shoot-state write.
  await pick.pickTarget('minimax-h3-t2v-sampling-v2')
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 6] Harbour wall.').catch(() => null)
  await page.waitForFunction(() => window.__p6.puts.length >= 1, null, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(() => { const P = window.__p6; return P.puts.length && P.puts[P.puts.length - 1].rev === P.rev - 1 }, null, { timeout: 6000 }).catch(() => {})
  const base6 = await page.evaluate(() => ({ rev: window.__p6.rev, state: window.__p6.state }))
  // Elsewhere: the project's folders change (metadata write) and a read repairs the mirror -> shoot revision + 1, shot unchanged.
  await page.evaluate(() => { const P = window.__p6; P.state = { ...P.state, approvedRoots: ['D:/harbour', 'D:/gulls'] }; P.rev += 1 })
  const puts0 = await page.evaluate(() => window.__p6.puts.length)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 6] The nets dry on the wall.').catch(() => null)
  await page.waitForFunction(n => { const P = window.__p6; return P.puts.length >= n + 2 || (P.puts.length > n && document.querySelector('[data-slot="shoot"] .fsh-banner[role="alert"]')) }, puts0, { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(() => { const P = window.__p6; const last = P.puts[P.puts.length - 1]; return last && last.rev === P.rev - 1 }, null, { timeout: 4000 }).catch(() => {})
  const r6 = await page.evaluate(s => ({ urls: (window.__p6.urls || []).slice(-6), testids: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh"]')].length, banner: (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', puts: window.__p6.puts.slice(-3), rev: window.__p6.rev, saved: window.__p6.state.h3Prompt || null }), SH)
  PL.step(!/changed elsewhere/.test(r6.banner) && r6.saved === '[Shot 6] The nets dry on the wall.', `W10Video item 6: only approved_roots moved elsewhere (shoot revision bumped, shot unchanged): no "Project changed elsewhere", the edit is saved on the new revision ${JSON.stringify({ base: base6.rev, ...r6 })}`)
  await shot('w10-video-conflict-roots-1600')
  // A real change of the shot elsewhere still shows the banner.
  await page.evaluate(() => { const P = window.__p6; P.state = { ...P.state, h3Prompt: 'Written in another window' }; P.rev += 1 })
  const puts1 = await page.evaluate(() => window.__p6.puts.length)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 6] Gulls over the nets.').catch(() => null)
  await page.waitForFunction(s => Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')), SH, { timeout: 8000 }).catch(() => {})
  const r7 = await page.evaluate(s => ({ banner: (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', remote: window.__p6.state.h3Prompt }), SH)
  PL.step(/changed elsewhere/.test(r7.banner) && r7.remote === 'Written in another window', `W10Video item 6: a real change of the shot elsewhere still keeps the banner (never overwritten silently) ${JSON.stringify({ ...r7, puts: puts1 })}`)
  // P3S-10 Video (register VID-084; P3 lane f8 measured: a Hermes write of the Video prompt never showed on the open page).
  // Reload clears the banner; then Hermes writes the shot (continuo_project_state_write -> PUT /projects/state, the route
  // announces shoot.changed by hermes). The open page shows Hermes' prompt within 2 s, no reload, no banner; a field the
  // artist changed since the last agreement keeps the artist's value (same three-way merge as Reload).
  await page.click(SH + '.fsh-banner[role="alert"] button').catch(() => {})
  await page.waitForFunction(s => !document.querySelector(s + '.fsh-banner[role="alert"]'), SH, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(() => { const P = window.__p6; const last = P.puts[P.puts.length - 1]; return last && last.rev === P.rev - 1 }, null, { timeout: 6000 }).catch(() => {})
  const hz0 = await page.evaluate(s => ({ banner: Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')), field: (document.querySelector(s + '[data-testid="fsh-prompt-input"]') || {}).value || '' }), SH)
  await page.evaluate(pid => { const P = window.__p6; P.state = { ...P.state, h3Prompt: 'Hermes: gulls lift off the quay at dawn.' }; P.rev += 1; window.__emit('shoot.changed', { v: 1, at: Date.now(), project_id: pid, by: 'hermes' }) }, PROJECT.project_id)
  const landed = await page.waitForFunction(s => ((document.querySelector(s + '[data-testid="fsh-prompt-input"]') || {}).value || '') === 'Hermes: gulls lift off the quay at dawn.', SH, { timeout: 2000 }).then(() => true).catch(() => false)
  const hz1 = await page.evaluate(s => ({ banner: (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', field: (document.querySelector(s + '[data-testid="fsh-prompt-input"]') || {}).value || '' }), SH)
  PL.step(!hz0.banner && landed && !hz1.banner, `W10Video P3S-10: Hermes' write of the shot (shoot.changed by hermes) shows in the open Video page within 2 s, no reload and no banner ${JSON.stringify({ hz0, hz1 })}`)
  await page.evaluate(() => { window.__shootContext.set({ kind: 'none', project: null, contextEpoch: 6107 }) }).catch(() => {})
  await PL.decideNoProject().catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})

  // ---- Item 7: polish. Continue trim controls >= 24 px, <video> previews radius 0, source meta AA >= 4.5 at >= 11 px,
  // the source-clip name with a tooltip, Voice & sound as label + value.
  await pick.pickProvider('flux3-managed')
  await tap(SH + '[data-testid="fsh-mode"] [data-mode="video_continuation"]')
  await page.waitForSelector(SH + '[data-testid="fsh-cont-src"]', { timeout: 4000 }).catch(() => {})
  await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['D:/clips/Studio_MiniMax_H3_frames_00003_long_harbour_name.mp4'] })
  await tap(SH + '[data-testid="fsh-cont-src"] button')
  await page.waitForSelector(SH + '[data-testid="fsh-work"] video', { timeout: 6000 }).catch(() => {})
  const aa = (fg, bg) => { const L = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }; const a = L(fg), b = L(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
  for (const [w, h] of SIZES) {
    await size(w, h)
    for (const light of [false, true]) {
      await theme(light); await openShot(w)
      const m = await page.evaluate(s => {
        const vis = e => e.getClientRects().length > 0
        // color(srgb r g b [/ a]) carries 0-1 channels (the surfaces mixed with color-mix): scale them to 0-255 like rgb(),
        // else a light surface reads as black (lane w10-fixa item 8: light measured 1.17 on a rgb(234,234,234) surface).
        const rgb = c => { const n = (c.match(/[\d.]+/g) || []).slice(0, 4).map(Number); return /^color\(srgb/.test(c) ? n.map((v, i) => (i < 3 ? v * 255 : v)) : n }
        const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > 0.9)) return c.slice(0, 3) } return [255, 255, 255] }
        const work = document.querySelector(s + '[data-testid="fsh-work"]')
        const ctl = work ? [...work.querySelectorAll('button,input:not([type=checkbox]),select,[role=slider]')].filter(vis).filter(e => e.getBoundingClientRect().height < 23.5).map(e => [e.getAttribute('aria-label') || e.dataset.testid || e.className.slice(0, 30), Math.round(e.getBoundingClientRect().height)]) : null
        const vids = work ? [...work.querySelectorAll('video')].map(v => { let r = 0; for (let n = v; n && n !== work; n = n.parentElement) { const cs = getComputedStyle(n); if (n === v || cs.overflow !== 'visible') r = Math.max(r, parseFloat(cs.borderTopLeftRadius) || 0) } return r }) : []
        const hint = document.querySelector(s + '[data-testid="fsh-video-hint"]'), name = document.querySelector(s + '[data-testid="fsh-video-name"]')
        const hs = hint ? getComputedStyle(hint) : null
        const snd = document.querySelector(s + '[data-testid="fsh-sound"]')
        return { ctl, vids, hint: hint ? { fg: rgb(hs.color).slice(0, 3), bg: bgOf(hint), font: parseFloat(hs.fontSize), text: hint.textContent } : null, name: name ? { title: name.title || (name.closest('[title]') || {}).title || '', cut: name.scrollWidth > name.clientWidth } : null, sound: Boolean(snd) }
      }, SH)
      const ratio = m.hint ? Math.round(aa(m.hint.fg, m.hint.bg) * 100) / 100 : 0
      await shot(`w10-video-continue-${light ? 'light' : 'dark'}-${w}`)
      PL.step(m.ctl && m.ctl.length === 0 && m.vids.length >= 1 && m.vids.every(r => r === 0) && m.hint && ratio >= 4.5 && m.hint.font >= 11 && m.name && /\.mp4$/.test(m.name.title),
        `W10Video item 7 ${w} ${light ? 'light' : 'dark'}: Continue trim controls >= 24 px (small: ${JSON.stringify(m.ctl)}), video radius ${JSON.stringify(m.vids)}, source meta ratio ${ratio} at ${m.hint && m.hint.font} px, clip name tooltip ${JSON.stringify(m.name)}`)
      await closeShot(w)
    }
    await theme(false)
  }
  await size(1600, 1000)
  await pick.pickTarget(FR)
  //@@ITEMS@@
  PL.step(PL.errors.length === errors0, `W10Video: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
})
