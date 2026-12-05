'use strict'
// Film Suite page-live section ImageModels (lane img-models; run alone with --only ImageModels).
// Changed by w39-p2-open: every wired model with its files is offered; no render record is only a tooltip fact.
// /models/catalog answers the REAL projection (model_catalog.public_catalog) with the render evidence where
// Ideogram 4 never rendered, MOSS failed and FLUX.2 Klein T2I's model file is missing (PL.modelMode = 'evidence').
// - the picker offers the runnable families, Ideogram 4 among them with "No render through the Suite on record"
//   in its tooltip only; MOSS (failed) and FLUX.2 Klein (missing file) sit under "Not available (n)", disabled,
//   each saying why in its tooltip (never "Coming next" for a wired model)
// - a disabled row cannot be picked; Krea 2 stays the chosen family
// - the agent catalog (continuo_image_catalog.models) is the same projection: tests/backend/test_model_catalog_evidence.py
// Measured at 1600x1000 and 496x790, dark and light: rows >= 24 px, text >= 12 px, row text contrast.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const at = 'ImageModels'
  const fg = '#1f2328', primary = '#0053fd', seed = '#ffffff'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;--ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);--ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));--ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65;--ui-cyan:#4c7f8c;--ui-blue:#0053fd;--ui-purple:#9e94d5}html,body,#root{background:${seed};color:${fg}}`
  const theme = css => PL.page.evaluate(c => { document.querySelectorAll('style[data-im-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.imTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const cat = PL.modelCatalogs.evidence
  PL.step(Boolean(cat), `${at}: the harness serves the evidence projection of model_catalog.public_catalog (old backends have no load_evidence)`)
  if (!cat) return
  // What the backend says, independent of the renderer.
  const rendered = cat.families.filter(f => f.kind === 'image' && f.variants.some(v => v.suite_targets.length && v.evidence && v.evidence.availability === 'runnable')).map(f => f.id)
  const why = Object.fromEntries(cat.families.filter(f => f.kind === 'image').map(f => [f.id, (f.variants.find(v => v.evidence && v.evidence.availability === 'unavailable') || { evidence: {} }).evidence.reason || null]))
  const ideoNote = ((cat.families.find(f => f.id === 'ideogram4') || { variants: [] }).variants[0] || { evidence: {} }).evidence.reason
  PL.step(rendered.includes('ideogram4') && !rendered.includes('moss_image') && !rendered.includes('flux2_klein') && rendered.includes('krea2') && rendered.includes('anima') && ideoNote === 'No render through the Suite on record',
    `${at}: the projection offers every wired family with its files, Ideogram 4 without a render record included (${JSON.stringify({ rendered, ideoNote })})`)
  PL.step(why.ideogram4 === null && why.moss_image === 'Fails in the image engine: out of memory' && String(why.flux2_klein).startsWith('Missing model files: flux-2-klein-9b-kv-fp8.safetensors'),
    `${at}: each unavailable family carries its plain reason; Ideogram 4 is not unavailable ${JSON.stringify({ ideogram4: why.ideogram4, moss_image: why.moss_image, flux2_klein: why.flux2_klein })}`)

  const open = async () => {
    await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(200)
    // Narrow: the controls live in a sheet; open it (the same button core.cjs uses).
    const sheet = await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fim"]'); const b = document.querySelector(s + '[data-testid="fw-sheet-btn-controls"]'); return { on: f && f.dataset.sheet === 'controls', btn: Boolean(b && b.getClientRects().length) } }, IM)
    if (!sheet.on && sheet.btn) { await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
    if (!await PL.page.$(IM + '[data-testid="fim-family-list"]')) await PL.page.click(IM + '[data-testid="fim-family"]')
    await PL.page.waitForSelector(IM + '[data-testid="fim-family-list"]', { timeout: 3000 }).catch(() => {})
  }
  const read = () => PL.page.evaluate(s => {
    // rgb()/rgba() and the color(srgb r g b / a) form color-mix() computes to (0-1 channels).
    const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = c.match(/color\(srgb ([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
    const contrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
      let base = parse(getComputedStyle(document.body).backgroundColor) || [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fgc = over(parse(getComputedStyle(el).color), base); const a = lum(fgc), b = lum(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
    const rows = [...document.querySelectorAll(s + '[data-testid="fim-family-option"]')].map(b => { const r = b.getBoundingClientRect(); const n = b.querySelector('.fim-model-opt-n'); return { id: b.dataset.family, disabled: b.disabled, runnable: b.dataset.runnable, title: b.title, reason: b.dataset.reason || null, off: Boolean(b.closest('.is-off')), h: Math.round(r.height), w: Math.round(r.width), fs: n ? parseFloat(getComputedStyle(n).fontSize) : 0, c: n ? contrast(n) : 0, inView: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 } })
    const more = document.querySelector(s + '[data-testid="fim-model-unavailable"]')
    return { rows, more: more ? more.textContent.trim() : '', moreH: more ? Math.round(more.getBoundingClientRect().height) : 0, line: (document.querySelector(s + '[data-testid="fim-model-line"]') || { dataset: {} }).dataset.line }
  }, IM)

  for (const size of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = size.width
    PL.frame = null; await PL.page.setViewportSize(size)
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'evidence'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    for (const mode of ['dark', 'light']) {
      await theme(mode === 'light' ? LIGHT : null); await PL.page.waitForTimeout(150)
      await open()
      const shut = await read()
      const nUnavailable = cat.families.length - rendered.length
      PL.step(JSON.stringify(shut.rows.map(r => r.id)) === JSON.stringify(rendered) && shut.rows.every(r => !r.disabled && r.runnable === 'true') && shut.more === `Not available (${nUnavailable})` && shut.moreH >= 24,
        `${at} ${W} ${mode}: the picker offers exactly the rendered families; ${nUnavailable} others fold under "Not available" ${JSON.stringify({ ids: shut.rows.map(r => r.id), more: shut.more, moreH: shut.moreH })}`)
      if (!await PL.page.$(IM + '.fim-model-opts.is-off')) await PL.page.click(IM + '[data-testid="fim-model-unavailable"]')
      await PL.page.waitForTimeout(100)
      const all = await read()
      const off = Object.fromEntries(all.rows.filter(r => r.off).map(r => [r.id, r]))
      const ideo = all.rows.find(r => r.id === 'ideogram4')
      PL.step(['moss_image', 'flux2_klein'].every(id => off[id] && off[id].disabled && off[id].runnable === 'false') && !rendered.some(id => off[id]) && ideo && !ideo.off && !ideo.disabled && ideo.title.includes('No render through the Suite on record'),
        `${at} ${W} ${mode}: MOSS and FLUX.2 Klein are listed disabled under Not available; Ideogram 4 is offered with the fact in its tooltip ${JSON.stringify({ off: Object.keys(off), ideo })}`)
      PL.step(!off.ideogram4 &&
        off.moss_image && off.moss_image.reason === 'Fails in the image engine: out of memory' && off.flux2_klein && off.flux2_klein.reason.startsWith('Missing model files: flux-2-klein-9b-kv-fp8.safetensors') &&
        !off.flux2_klein.title.includes('. Missing:'),
        `${at} ${W} ${mode}: each disabled row says why (never rendered / fails in ComfyUI / missing files), not "Coming next" ${JSON.stringify({ i: off.ideogram4 && off.ideogram4.title, m: off.moss_image && off.moss_image.title, f: off.flux2_klein && off.flux2_klein.title })}`)
      const look = all.rows.filter(r => r.inView)
      PL.step(all.rows.every(r => r.h >= 24 && r.fs >= 12) && look.every(r => r.c >= (r.disabled ? 3 : 4.5)),
        `${at} ${W} ${mode}: every row >= 24 px and 12 px text; enabled text >= 4.5:1, disabled >= 3:1 ${JSON.stringify(all.rows.map(r => [r.id, r.h, r.fs, r.c]))}`)
      await PL.shot(`image-models-${W}-${mode}`)
      // A disabled row cannot be picked: the click changes nothing.
      const before = all.line
      await PL.page.click(IM + '[data-testid="fim-family-option"][data-family="moss_image"]', { force: true }).catch(() => {})
      await PL.page.waitForTimeout(150)
      const after = await PL.page.evaluate(s => ({ line: (document.querySelector(s + '[data-testid="fim-model-line"]') || { dataset: {} }).dataset.line, open: Boolean(document.querySelector(s + '[data-testid="fim-family-list"]')) }), IM)
      PL.step(after.line === before && String(after.line).startsWith('Krea 2'), `${at} ${W} ${mode}: clicking a disabled model picks nothing (${JSON.stringify({ before, after })})`)
      // Close the popover and fold Not available again, so the next pass starts from the shut state.
      if (await PL.page.$(IM + '.fim-model-opts.is-off')) await PL.page.click(IM + '[data-testid="fim-model-unavailable"]')
      await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(80)
      if (await PL.page.$(IM + '[data-testid="fim-family-list"]')) await PL.page.click(IM + '[data-testid="fim-family"]')
      await PL.page.waitForTimeout(80)
    }
    await theme(null)
  }
  PL.modelMode = 'ready'
}
