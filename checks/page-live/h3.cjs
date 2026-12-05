'use strict'
// Film Suite page-live section H3 (run alone with --only H3).
// The local sampling-v2 target in the Shoot page: Steps / Sampler / Scheduler
// beside the other catalog settings, catalog defaults, invalid Steps blocks
// Generate, per-target drafts (v1 keeps its exact six-field draft), the exact
// /submit args for v2 and for v1, persistence across a remount, Retry and
// "Use these settings" restoring the recorded sampling fields. /submit and
// /poll are the harness fakes; nothing is rendered.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const V1 = 'minimax-h3-t2v', V2 = 'minimax-h3-t2v-sampling-v2'
  const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
  const hshot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const ctl = id => SH + `[data-testid="fsh-ctl-${id}"]`
  const settings = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-settings"] [data-testid^="fsh-ctl-"]')].map(e => ({ id: e.dataset.testid.slice(8), label: e.getAttribute('aria-label') || '', value: e.value !== undefined ? e.value : e.textContent, options: e.tagName === 'SELECT' ? [...e.options].map(o => o.value + '=' + o.textContent) : null })), SH)
  const values = async () => Object.fromEntries((await settings()).map(x => [x.id, x.value]))
  const why = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const w = document.querySelector(s + '[data-testid="fsh-generate-why"]'); return { disabled: Boolean(g && (g.disabled || g.getAttribute('aria-disabled') === 'true')), why: w ? w.textContent : '' } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const target = async id => { await choose(SH + '[data-testid="fsh-target"]', id); await PL.page.waitForTimeout(350) }
  const enabled = () => PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  const stored = () => PL.page.evaluate(() => window.__storage.console || {})
  const settled = () => PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  // Geometry of the settings rows (P10 both sizes): every control >= 24 px high, text >= the type floor (checks/lib/type-scale.cjs), inside its section.
  const look = () => PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fsh-settings"]'); if (!sec) return null
    const R = sec.getBoundingClientRect(), rows = {}
    for (const id of ['steps', 'sampler_name', 'scheduler', 'megapixels']) {
      const e = document.querySelector(s + `[data-testid="fsh-ctl-${id}"]`); if (!e) { rows[id] = null; continue }
      const r = e.getBoundingClientRect(), row = e.closest('.fw-prow') || e.parentElement, lbl = row && row.querySelector('.fw-lbl'), cs = getComputedStyle(e)
      rows[id] = { h: Math.round(r.height), w: Math.round(r.width), font: parseFloat(cs.fontSize), labelFont: lbl ? parseFloat(getComputedStyle(lbl).fontSize) : null, label: lbl ? lbl.textContent : '', labelCut: lbl ? lbl.scrollWidth > lbl.clientWidth + 1 : null, inside: r.left >= R.left - 1 && r.right <= R.right + 1 }
    }
    // The Model select shows the whole target name (v2 is the longest local label).
    const sel = document.querySelector(s + '[data-testid="fsh-target"]'), scs = sel && getComputedStyle(sel), c2d = document.createElement('canvas').getContext('2d')
    // Chromium's computed `font` shorthand is empty: build it from the longhands.
    if (scs) c2d.font = `${scs.fontStyle} ${scs.fontWeight} ${scs.fontSize} ${scs.fontFamily}`
    const model = sel ? { text: sel.options[sel.selectedIndex].text, need: Math.ceil(c2d.measureText(sel.options[sel.selectedIndex].text).width), room: Math.floor(sel.clientWidth - parseFloat(scs.paddingLeft) - 18) } : null
    return { section: [Math.round(R.width), Math.round(R.height)], rows, model, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, SH)
  const lookOk = lk => lk && !lk.hscroll && lk.model && lk.model.need <= lk.model.room && Object.values(lk.rows).every(r => r && r.h >= 24 && r.font >= __typeFloor && r.labelFont >= __typeFloor && !r.labelCut && r.inside)

  const errors0 = PL.errors.length
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */ }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(600)

  // a) Both local targets are offered; v1 keeps exactly its four settings.
  // w3-video: the Model list is grouped Local / per provider; the local group lists exactly these, in catalog order.
  // Lane w10-video items 1-2 (board E10): the Local model is ONE entry, MiniMax H3; its targets are the Mode buttons (id = full catalog label in the tooltip).
  // Lane p5b-vid (charter Video decision 1): Mode is one switch from what H3 declares; every one of the seven targets is
  // still reached: Text (v1) with its sampling variant (v2) in the Sampling section, Keyframes, References, and Continue
  // whose Direction covers the three continuation targets (fs-obvb).
  const targets = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-mode-switch"] button')].map(b => b.dataset.mode + '=' + (b.dataset.targets || '')), SH)
  PL.step(JSON.stringify(targets) === JSON.stringify(['text=' + V1 + ' ' + V2, 'keyframes=minimax-h3-frames-v1', 'references=minimax-h3-references-v1', 'continue=minimax-h3-extend-mctx-v1 minimax-h3-prepend-mctx-v1 minimax-h3-bridge-mctx-v1']), `H3: Mode offers Text (v1 + the sampling target), Keyframes, References and Continue (the three continuation targets, fs-obvb) in the charter's order; every catalog target is covered once ${JSON.stringify(targets)}`)
  await target(V1) // lane w10-video: picking the provider selects the model's first mode (Frames); v1 is a Mode now
  const v1ids = (await settings()).map(x => x.id)
  PL.step(JSON.stringify(v1ids) === '["duration_seconds","aspect_ratio","megapixels","seed"]', `H3: v1 shows no Steps, Sampler or Scheduler ${JSON.stringify(v1ids)}`)

  const title = async () => PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-mode-switch"] button[aria-pressed="true"]'); return b ? b.title.split(' · ').slice(1).join(' · ') : '' }, SH) // lane w10-video / p5b-vid: the pressed Mode's tooltip keeps the selected target's whole catalog label
  // b) v2: the three sampling controls with catalog defaults and one-word labels.
  await target(V2)
  const t2 = await title()
  PL.step(t2 === 'MiniMax H3 · Text to Video · Sampling', `H3: the Model select's title keeps the whole catalog label ${JSON.stringify(t2)}`)
  const s2 = await settings(), by = Object.fromEntries(s2.map(x => [x.id, x]))
  PL.step(by.steps && by.steps.label === 'Steps' && by.steps.value === '20' && by.sampler_name && by.sampler_name.label === 'Sampler' && by.sampler_name.value === 'res_multistep' && by.scheduler && by.scheduler.label === 'Scheduler' && by.scheduler.value === 'simple',
    `H3: v2 shows Steps 20, Sampler res_multistep, Scheduler simple (catalog defaults, one word each) ${JSON.stringify(s2.map(x => x.id + '=' + x.label + ':' + x.value))}`)
  PL.step(by.megapixels && by.megapixels.value === '1' && JSON.stringify(by.megapixels.options) === '["0.5=Draft · 0.4 MP","1=Native · 0.98 MP"]' && JSON.stringify(by.sampler_name.options) === '["res_multistep=res_multistep","euler=euler"]' && JSON.stringify(by.scheduler.options) === '["simple=simple","beta=beta"]',
    `H3: v2 Megapixels = the one H3 list Draft/Native (p13-vid VID-005; default Native 1) and the catalog's sampler/scheduler options ${JSON.stringify([by.megapixels, by.sampler_name, by.scheduler].map(x => x && x.options))}`)
  const summary = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-settings"]'); return e ? e.textContent : '' }, SH)
  PL.step(!/sampler_name|steps 20/.test(summary), `H3: no raw control id appears as a label ${JSON.stringify(summary.slice(0, 160))}`)

  // c) Steps outside 1..100 (or empty / fractional) blocks Generate with a reason.
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '  Sampling take, literal words  ')
  await enabled()
  PL.step(!(await why()).disabled, 'H3: v2 with prompt and default settings can generate')
  for (const bad of ['101', '0', '', '1.5']) {
    await fillIn(ctl('steps'), bad); await PL.page.waitForTimeout(120)
    const w = await why()
    PL.step(w.disabled && w.why === 'Steps must be a whole number from 1 to 100', `H3: Steps ${JSON.stringify(bad)} disables Generate and says why ${JSON.stringify(w)}`)
  }
  await fillIn(ctl('steps'), '37')
  await choose(ctl('sampler_name'), 'euler'); await choose(ctl('scheduler'), 'beta'); await choose(ctl('megapixels'), '0.5')
  await PL.page.waitForTimeout(200)
  PL.step(!(await why()).disabled, 'H3: Steps 37 enables Generate again')

  // d) Measured screenshots, v2 at 1600x1000 and in the 496x790 split pane.
  for (const [w, h, tag] of [[1600, 1000, 'wide'], [496, 790, 'narrow']]) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
    if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(250) }
    await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-settings"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(150)
    const lk = await look()
    console.log(`H3 measure v2 ${w}x${h}: ${JSON.stringify(lk)}`)
    PL.step(lookOk(lk), `H3 ${w}x${h}: the Model select shows the whole name; the four v2 rows are >= 24 px high, text >= ${__typeFloor} px, labels whole, inside Settings, no horizontal scroll ${JSON.stringify(lk)}`)
    await hshot('h3-v2-' + tag)
    if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)

  // e) Per-target drafts: v1 shows its own fields, v2 comes back with its edits.
  await target(V1)
  const v1back = await settings()
  PL.step(!v1back.some(x => ['steps', 'sampler_name', 'scheduler'].includes(x.id)), `H3: back on v1 the sampling controls are gone ${JSON.stringify(v1back.map(x => x.id))}`)
  for (const [w, h, tag] of [[1600, 1000, 'wide'], [496, 790, 'narrow']]) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
    if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(250) }
    await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-settings"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(150)
    await hshot('h3-v1-' + tag)
    if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  await target(V2)
  const back = await values()
  PL.step(back.steps === '37' && back.sampler_name === 'euler' && back.scheduler === 'beta' && back.megapixels === '0.5', `H3: v1 -> v2 restores the v2 draft ${JSON.stringify(back)}`)
  await target(V1); await target(V2); await PL.page.waitForTimeout(500)
  const st = await stored(), dv1 = (st.drafts || {})['comfyui-local|' + V1], dv2 = (st.drafts || {})['comfyui-local|' + V2]
  PL.step(dv1 && JSON.stringify(Object.keys(dv1)) === '["kind","prompt","duration","seed","aspect","megapixels"]', `H3: the v1 draft keeps exactly its six legacy keys ${JSON.stringify(dv1)}`)
  PL.step(dv2 && JSON.stringify(Object.keys(dv2)) === '["kind","prompt","duration","seed","aspect","megapixels","steps","sampler_name","scheduler"]' && dv2.steps === '37' && dv2.sampler_name === 'euler' && dv2.scheduler === 'beta' && dv2.megapixels === '0.5',
    `H3: the v2 draft adds steps / sampler_name / scheduler as text ${JSON.stringify(dv2)}`)
  PL.step(st.selectedTargetId === V2 && st.h3Steps === '37' && st.h3Sampler === 'euler' && st.h3Scheduler === 'beta', `H3: Shoot state stores h3Steps / h3Sampler / h3Scheduler ${JSON.stringify({ t: st.selectedTargetId, s: st.h3Steps, a: st.h3Sampler, c: st.h3Scheduler })}`)

  // f) A remount (new document) shows the saved values.
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }); await PL.page.waitForTimeout(600)
  const re = await values(), reTarget = await PL.page.inputValue(SH + '[data-testid="fsh-target"]').catch(() => '')
  PL.step(reTarget === V2 && re.steps === '37' && re.sampler_name === 'euler' && re.scheduler === 'beta' && re.megapixels === '0.5', `H3: after a remount v2 shows the saved sampling values ${JSON.stringify({ reTarget, re })}`)

  // g) v1 take first: exactly its five keys, in order (byte-stable).
  await target(V1)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '  v1 literal take  ')
  await enabled(); await tap(SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 1, null, { timeout: 8000 }).catch(() => {})
  const b1 = await lastSub()
  PL.step(b1 && b1.target_id === V1 && JSON.stringify(b1.args) === JSON.stringify({ prompt: 'v1 literal take', duration_seconds: 5, seed: 1, aspect_ratio: '16:9 (Widescreen)', megapixels: 1 }), `H3: v1 /submit args are exactly the five legacy keys ${JSON.stringify(b1 && b1.args)}`)
  await settled()

  // h) v2 take: the eight keys, numbers as numbers, the edited sampling values.
  await target(V2)
  const v2prompt = await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]')
  await enabled(); await tap(SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 2, null, { timeout: 8000 }).catch(() => {})
  const b2 = await lastSub()
  const EXP = { prompt: v2prompt.trim(), duration_seconds: 5, seed: 1, aspect_ratio: '16:9 (Widescreen)', megapixels: 0.5, steps: 37, sampler_name: 'euler', scheduler: 'beta' }
  PL.step(b2 && b2.schema === 'studio.generation-request/1' && b2.provider_id === 'comfyui-local' && b2.target_id === V2 && JSON.stringify(b2.args) === JSON.stringify(EXP), `H3: v2 /submit args carry steps / sampler_name / scheduler ${JSON.stringify(b2 && b2.args)}`)
  await settled()

  // i) The v2 take fails (harness: takes after the first fail). Edit the controls,
  //    then Use these settings restores the take's sampling values; Retry resends it.
  const failTake = PL.page.locator(SH + '[data-testid="fsh-takes"] [data-testid="fsh-take"][data-state="failed"]')
  if (await failTake.count()) { await failTake.first().click(); await PL.page.waitForTimeout(300) }
  await fillIn(ctl('steps'), '88'); await choose(ctl('sampler_name'), 'res_multistep'); await choose(ctl('scheduler'), 'simple'); await PL.page.waitForTimeout(200)
  // w3-video: Use these settings and the match line sit in the Take tab.
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await PL.page.waitForTimeout(200)
  await tap(SH + '[data-testid="fsh-reuse"]'); await PL.page.waitForTimeout(400)
  const match = await PL.page.locator(SH + '[data-testid="fsh-matches"]').count()
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await PL.page.waitForTimeout(200)
  const reused = await values()
  PL.step(reused.steps === '37' && reused.sampler_name === 'euler' && reused.scheduler === 'beta' && reused.megapixels === '0.5', `H3: Use these settings puts the take's steps / sampler / scheduler back ${JSON.stringify(reused)}`)
  PL.step(match === 1, `H3: afterwards the controls hold the take's settings (match line shown) ${match}`)
  await fillIn(ctl('steps'), '64')
  const before = await subs()
  await tap(SH + '[data-testid="fsh-retry"]')
  await PL.page.waitForFunction(n => window.__fake.shootSubmits.length > n, before, { timeout: 8000 }).catch(() => {})
  const r = await PL.page.evaluate(n => { const s = window.__fake.shootSubmits; return { count: s.length - n, same: JSON.stringify(s[s.length - 1].args) === JSON.stringify(s[n - 1].args), target: s[s.length - 1].target_id, newId: s[s.length - 1].client_request_id !== s[n - 1].client_request_id, steps: s[s.length - 1].args.steps } }, before)
  PL.step(r.count === 1 && r.same && r.target === V2 && r.newId && r.steps === 37, `H3: Retry resends the recorded v2 args (steps 37, not the edited 64) with a new request id ${JSON.stringify(r)}`)
  await settled()
  // Frames and References (lane fs-h3u3): keyframe track, slots, barely-moving takes.
  await require('./h3c.cjs')(PL)()
  PL.step(PL.errors.length === errors0, `H3: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
