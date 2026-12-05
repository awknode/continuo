'use strict'
// Lane p5b-vid (charter Video gap 1, decisions 1 and 4; rows VID-058, VID-016, VID-056, VID-054), run with --only P5bVid.
// On the REAL catalog (local only): the 7-button target row is gone; ONE Mode switch lists exactly what MiniMax H3
// declares (Text · Keyframes · References · Continue, catalog/video-modes.js); Direction (Extend · Prepend · Fill gap)
// only under Continue; the sampling target is reached from the Sampling section and never changes Mode; the Model
// list holds one group Local with one option "MiniMax H3" (names only). The helper is unit-tested on a fake catalog
// whose model declares only Text. No waits for time: every step waits for its result.
const path = require('path')
const { pathToFileURL } = require('url')
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const page = PL.page
  const errors0 = PL.errors.length
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  const V1 = 'minimax-h3-t2v', V2 = 'minimax-h3-t2v-sampling-v2', FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1'
  const EXT = 'minimax-h3-extend-mctx-v1', PRE = 'minimax-h3-prepend-mctx-v1', BRI = 'minimax-h3-bridge-mctx-v1'
  const tap = sel => page.click(sel, { timeout: 3000 })
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-elevated:#ffffff;--background:#ffffff;--foreground:#17171a;color-scheme:light}'
  const theme = light => page.evaluate(([on, css]) => { let s = document.getElementById('p5bv-light'); if (on && !s) { s = document.createElement('style'); s.id = 'p5bv-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }, [light, LIGHT])
  const value = () => pick.current()

  // 0) The helper on a fake catalog: a model that declares only Text gets exactly [Text]; no Direction; no variant.
  const vm = await import(pathToFileURL(path.join(__dirname, '../../desktop/film-suite/src/catalog/video-modes.js')).href)
  const onlyText = vm.videoModes([{ id: 'fake-t2v', provider_id: 'fake', mode: 'text_to_video', input_kind: 'text_to_video', controls: [{ id: 'prompt' }] }])
  PL.step(JSON.stringify(onlyText.map(m => [m.id, m.label, m.target.id, m.variant])) === '[["text","Text","fake-t2v",null]]' && vm.continueDirections([{ id: 'fake-t2v', mode: 'text_to_video' }]).length === 0,
    `P5bVid 1: a model that declares only Text gets the one Mode Text, no Direction, no sampling variant ${JSON.stringify(onlyText.map(m => m.id))}`)
  const fake = vm.videoModes([
    { id: 'c', mode: 'video_continuation', continuation_role: 'bridge' }, { id: 'p', mode: 'image_to_video', input_kind: 'image_to_video' },
    { id: 's', mode: 'text_to_video', controls: [{ id: 'prompt' }, { id: 'steps' }] }, { id: 't', mode: 'text_to_video', controls: [{ id: 'prompt' }] }, { id: 'e', mode: 'video_continuation', continuation_role: 'extend' }])
  PL.step(JSON.stringify(fake.map(m => [m.label, m.target.id, m.variant && m.variant.id])) === '[["Text","t","s"],["Picture","p",null],["Continue","e",null]]' && JSON.stringify(vm.continueDirections(fake[2].targets).map(d => d.label)) === '["Extend","Fill gap"]',
    `P5bVid 1: modes come in the order Text · Picture · Keyframes · References · Continue; the target without sampling controls is Text, the other its variant; Direction lists only the declared roles ${JSON.stringify(fake.map(m => [m.label, m.target.id]))}`)

  // a) The real catalog at 1600: the row is gone, Mode is exactly what H3 declares.
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; Object.assign(window.__storage, { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot', 'filmSuite.shoot.sections': { generation: true } }) } })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  await page.waitForSelector(SH + '[data-testid="fsh-mode-switch"] button', { timeout: 5000 }).catch(() => {})
  const m0 = await pick.modeState()
  PL.step(!m0.oldRow && JSON.stringify(m0.mode.map(m => m[0])) === '["Text","Keyframes","References","Continue"]' && !m0.mode.some(m => /Sampling|Frames|Extend|Prepend|Fill gap/.test(m[0])),
    `P5bVid 1: no 7-button row (fsh-cat-mode); Mode = Text · Keyframes · References · Continue, exactly what MiniMax H3 declares (no Sampling, no directions) ${JSON.stringify(m0)}`)
  const md = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return { groups: [...e.querySelectorAll('optgroup')].map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.textContent)]), options: e.options.length } }, SH)
  PL.step(JSON.stringify(md.groups) === '[["Local",["MiniMax H3"]]]' && md.options === 1, `P5bVid 1: the Model list is one group Local with one option per model, "MiniMax H3", names only ${JSON.stringify(md)}`)
  // b) Direction only under Continue.
  await pick.pickTarget(FR)
  const m1 = await pick.modeState()
  PL.step((m1.mode.find(m => m[0] === 'Keyframes') || [])[2] === 'true' && m1.direction.length === 0, `P5bVid 1: Keyframes on, no Direction outside Continue ${JSON.stringify(m1)}`)
  await tap(SH + '[data-testid="fsh-mode-switch"] [data-mode="continue"]')
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-direction"] button').length > 0, SH, { timeout: 3000 }).catch(() => {})
  const m2 = await pick.modeState()
  PL.step((m2.mode.find(m => m[0] === 'Continue') || [])[2] === 'true' && JSON.stringify(m2.direction.map(d => [d[0], d[4]])) === JSON.stringify([['Extend', EXT], ['Prepend', PRE], ['Fill gap', BRI]]) && m2.direction[0][2] === 'true' && await value() === EXT && m2.direction.every(d => d[3] >= 24),
    `P5bVid 1: Continue shows Direction Extend · Prepend · Fill gap (the declared roles), Extend on, >= 24 px ${JSON.stringify(m2)}`)
  await shot('p5b-vid-continue-direction-1600')
  await tap(SH + '[data-testid="fsh-direction"] [data-direction="bridge"]')
  await page.waitForFunction(([s, t]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === t, [SH, BRI], { timeout: 3000 }).catch(() => {})
  const m3 = await pick.modeState()
  PL.step(await value() === BRI && (m3.mode.find(m => m[0] === 'Continue') || [])[2] === 'true', `P5bVid 1: Direction Fill gap selects the bridge target, Mode stays Continue ${JSON.stringify({ value: await value(), m3 })}`)
  // c) Sampling: the sampling target from the Sampling section; Mode stays Text.
  await tap(SH + '[data-testid="fsh-mode-switch"] [data-mode="text"]')
  await page.waitForFunction(([s, t]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === t, [SH, V1], { timeout: 3000 }).catch(() => {})
  const t0 = await value()
  await page.waitForSelector(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h', { timeout: 3000 }).catch(() => {})
  const hasSec = Boolean(await page.$(SH + '[data-testid="fsh-sec-sampling"]'))
  if (hasSec && !(await page.$(SH + '[data-testid="fsh-sampling-variant"]'))) await tap(SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h')
  await page.waitForSelector(SH + '[data-testid="fsh-sampling-variant"]', { timeout: 3000 }).catch(() => {})
  const sw0 = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-sampling-variant"]'); return e ? e.checked : null }, SH)
  if (sw0 !== null) await tap(SH + '[data-testid="fsh-sampling-variant"]')
  await page.waitForFunction(([s, t]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === t, [SH, V2], { timeout: 3000 }).catch(() => {})
  const m4 = await pick.modeState()
  const ctl = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid^="fsh-ctl-"]')].map(e => e.dataset.testid.slice(8)), SH)
  PL.step(t0 === V1 && hasSec && sw0 === false && await value() === V2 && (m4.mode.find(m => m[0] === 'Text') || [])[2] === 'true' && JSON.stringify(m4.mode.map(m => m[0])) === JSON.stringify(m0.mode.map(m => m[0])) && ['steps', 'sampler_name', 'scheduler'].every(id => ctl.includes(id)),
    `P5bVid 1: Text has a Sampling section whose switch selects the sampling target; Mode stays Text and unchanged; Steps / Sampler / Scheduler appear (catalog controls, Generation) ${JSON.stringify({ t0, hasSec, sw0, value: await value(), mode: m4.mode, ctl })}`)
  await tap(SH + '[data-testid="fsh-sampling-variant"]')
  await page.waitForFunction(([s, t]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === t, [SH, V1], { timeout: 3000 }).catch(() => {})
  PL.step(await value() === V1, `P5bVid 1: the switch off returns to the plain Text target ${JSON.stringify(await value())}`)
  await pick.pickTarget(RF)
  PL.step(await value() === RF && (await pick.modeState()).mode.find(m => m[0] === 'References')[2] === 'true', `P5bVid 1: References is its own Mode ${JSON.stringify(await value())}`)

  // d) Geometry: Mode and Direction >= 24 px, inside their row, not covered, at 1600 and 496, light and dark.
  await pick.pickTarget(EXT)
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h })
    for (const light of [false, true]) {
      await theme(light)
      const sheet = SH + '[data-testid="fsh-sheet-btn-controls"]'
      const narrow = w < 900
      if (narrow && await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet !== 'controls', SH)) { await tap(sheet); await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH, { timeout: 3000 }) }
      const g = await page.evaluate(s => {
        const btns = [...document.querySelectorAll(s + '[data-testid="fsh-mode-switch"] button, ' + s + '[data-testid="fsh-direction"] button')]
        return { n: btns.length, minH: Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().height))),
          out: btns.filter(b => { const r = b.getBoundingClientRect(), p = b.closest('.fsh-cmode').getBoundingClientRect(); return r.right > p.right + 1 || r.left < p.left - 1 }).length,
          covered: btns.filter(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(e && b.contains(e)) }).length,
          radius: [...new Set(btns.map(b => getComputedStyle(b).borderTopLeftRadius))] }
      }, SH)
      await shot(`p5b-vid-mode-${light ? 'light' : 'dark'}-${w}`)
      PL.step(g.n === 7 && g.minH >= 24 && g.out === 0 && g.covered === 0 && g.radius.every(r => parseFloat(r) <= 4), `P5bVid 1 ${w} ${light ? 'light' : 'dark'}: Mode (4) + Direction (3) buttons >= 24 px, inside their row, none covered, radius <= 4 px ${JSON.stringify(g)}`)
      if (narrow) { await tap(sheet); await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet !== 'controls', SH, { timeout: 3000 }) }
    }
    await theme(false)
  }
  await page.setViewportSize({ width: 1600, height: 1000 })

  // ---- Item 2 (VID-056, charter Video decision 4): no status prose in Video. In a project without an own output folder
  // Generate is on and sends the project's folder; no "No output folder" line or title; the footer shows no reason line.
  await pick.pickTarget(FR)
  const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['D:/harbour'] }
  await require('../lib/shoot-project.cjs')(page, SH, { project: PROJECT, shoot: { revision: 1, state: { approvedRoots: ['D:/harbour'], selectedProviderId: 'comfyui-local', selectedTargetId: FR, queueSchemaVersion: 2, outputFolder: '' } }, directory: 'D:/harbour' })
  const foot = () => page.evaluate(s => {
    const g = document.querySelector(s + '[data-testid="fsh-generate"]'), row = document.querySelector(s + '[data-testid="fsh-why-row"]'), r = document.querySelector(s + '[data-testid="fsh"]')
    const R = row ? row.getBoundingClientRect() : null
    // Design change w36-disabled 1 Video (not a weakened check): aria-disabled preserves keyboard reachability.
    return { disabled: g ? g.getAttribute('aria-disabled') === 'true' : null, title: g ? g.title : '', rowBox: R ? [Math.round(R.width), Math.round(R.height)] : null, prose: /No output folder|Saved to Downloads|From before the update|Ready\b/.test((r ? r.innerText : '') + ' ' + (g ? g.title : '')) }
  }, SH)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && g.getAttribute('aria-disabled') === 'true' }, SH, { timeout: 5000 }).catch(() => {})
  const f0 = await foot()
  PL.step(f0.disabled === true && f0.title === 'Generate · No prompt' /* Changed by w39-p2-detail2 (decided: the form Compare · No prompt uses) */ && !f0.prose && (!f0.rowBox || f0.rowBox[0] <= 1), `P5bVid 2: empty prompt = Generate disabled with its reason, no prose, no visible reason row ${JSON.stringify(f0)}`)
  const accessible = await page.evaluate(s => {
    const b = document.querySelector(s + '[data-testid="fsh-generate"]'), n = window.__fake.shootSubmits.length
    b.focus(); const e = new MouseEvent('click', { bubbles: true, cancelable: true }); b.dispatchEvent(e)
    return { disabled: b.disabled, aria: b.getAttribute('aria-disabled'), focus: document.activeElement === b, tip: b.title, prevented: e.defaultPrevented, unchanged: window.__fake.shootSubmits.length === n }
  }, SH)
  PL.step(!accessible.disabled && accessible.aria === 'true' && accessible.focus && accessible.tip === 'Generate · No prompt' /* Changed by w39-p2-detail2 (decided: the form Compare · No prompt uses) */ && accessible.prevented && accessible.unchanged, `P5bVid empty Generate stays reachable, names why, and cannot submit ${JSON.stringify(accessible)}`)
  if (accessible.focus) {
    const beforeKeys = await page.evaluate(() => window.__fake.shootSubmits.length)
    await page.keyboard.press('Enter'); await page.keyboard.press('Space')
    PL.step(await page.evaluate(n => window.__fake.shootSubmits.length === n, beforeKeys), 'P5bVid disabled Generate ignores Enter and Space')
  }
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'The red boat leaves the harbour.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !g.disabled && g.getAttribute('aria-disabled') !== 'true' }, SH, { timeout: 6000 }).catch(() => {})
  const f1 = await foot()
  await shot('p5b-vid-project-footer-1600')
  PL.step(f1.disabled === false && !f1.prose && f1.title === 'Generate (Ctrl+Enter)', `P5bVid 2: a project with no own output folder: Generate on, no "No output folder" line or title ${JSON.stringify(f1)}`)
  const n0 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await tap(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n0, { timeout: 8000 }).catch(() => {})
  const sub = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  // Maintainer review, spec change (Project decision 2, p5d-frm): in a project the page sends no folder; the backend writes into the
  // project's output folder by the project naming rule (was: save_to = the first approved folder + an MP4 name).
  PL.step(sub && sub.save_to === '' && sub.requested_basename === '' && sub.project_id === PROJECT.project_id && sub.project_ref && sub.project_ref.project_id === PROJECT.project_id, `P5bVid 2: the take goes to the project's output folder (no save_to, no name: the backend's rule) ${JSON.stringify(sub && { save_to: sub.save_to, name: sub.requested_basename, project: sub.project_id })}`)
  // ---- Item 3 (VID-054): "Video", never "Shoot", in visible text: no text node, aria-label, title or placeholder on
  // Video and on Image contains the word (ids, test ids and tool names stay; frame.cjs pins Image's "Use in Video").
  const shootWords = s => page.evaluate(root => {
    const r = document.querySelector(root); if (!r) return ['<no root ' + root + '>']
    const out = [], walk = document.createTreeWalker(r, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/\bShoot\b/.test(n.nodeValue) && n.parentElement && n.parentElement.getClientRects().length) out.push('text:' + n.nodeValue.trim())
    for (const e of r.querySelectorAll('[aria-label],[title],[placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) { const v = e.getAttribute(a); if (v && /\bShoot\b/.test(v)) out.push(a + ':' + v) }
    return out
  }, s)
  const v3 = await shootWords('[data-slot="shoot"]')
  const tabImage = '[data-testid="frame-page-image"]'
  if (await page.$(tabImage)) await tap(tabImage)
  await page.waitForFunction(() => { const e = document.querySelector('[data-slot="image"]'); return Boolean(e && e.getClientRects().length) }, null, { timeout: 8000 }).catch(() => {})
  const i3 = await shootWords('[data-slot="image"]')
  await shot('p5b-vid-image-1600')
  PL.step(v3.length === 0 && i3.length === 0, `P5bVid 3: no visible text, aria-label, title or placeholder says "Shoot" on Video or Image ${JSON.stringify({ video: v3, image: i3 })}`)
  PL.step(PL.errors.length === errors0, `P5bVid: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
