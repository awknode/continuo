// Video page-live helper (lane w10-video, rebuilt by lane p5b-vid for charter Video decision 1): pick a model and a
// target the way the artist does. Model is one entry per model (data-targets lists its catalog targets, data-provider
// its provider). Mode (fsh-mode-switch) is ONE switch from what the model declares (Text · Picture · Keyframes ·
// References · Continue; a button's data-targets lists the targets it covers); inside Continue the Direction switch
// (fsh-direction, data-target) picks Extend / Prepend / Fill gap; a sampling variant is the switch in the Sampling
// section (fsh-sampling-variant). Every check that picks a Video target goes through here. No waits for time.
module.exports = (getPage, SH) => {
  const page = () => getPage()
  const sel = SH + '[data-testid="fsh-target"]'
  const optionFor = (attr, value) => page().evaluate(([s, a, v]) => { const o = [...document.querySelectorAll(s + ' option')].find(x => (x.getAttribute(a) || '').split(' ').includes(v)); return o ? o.value : null }, [sel, attr, value]).catch(() => null)
  const shown = b => page().evaluate(b => { const e = document.querySelector(b); return Boolean(e && e.getClientRects().length) }, b)
  const sheetBtn = SH + '[data-testid="fsh-sheet-btn-controls"]'
  // Under 900 px (the 496 pane) Mode lives in the Controls sheet: open it the artist's way; returns whether it opened it.
  const expose = async b => {
    if (await shown(b) || !(await page().$(sheetBtn))) return false
    await page().click(sheetBtn, { timeout: 3000 })
    await page().waitForFunction(b => { const e = document.querySelector(b); return Boolean(e && e.getClientRects().length) }, b, { timeout: 3000 })
    return true
  }
  const unexpose = async opened => { if (opened) { await page().click(sheetBtn, { timeout: 3000 }); await page().waitForFunction(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet !== 'controls', SH, { timeout: 3000 }) } }
  /** The selected target id: the Model option's value is the selected target of its model. */
  const current = () => page().evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return (e && e.value) || '' }, SH).catch(() => '')
  const pickProvider = async providerId => {
    const v = await optionFor('data-provider', providerId)
    if (v === null) return null
    const cur = await page().inputValue(sel).catch(() => '')
    const same = await page().evaluate(([s, p]) => { const e = document.querySelector(s); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider === p) }, [sel, providerId]).catch(() => false)
    if (!same && cur !== v) { await page().selectOption(sel, v, { timeout: 3000 }).catch(() => null); await page().waitForFunction(([s, p]) => { const e = document.querySelector(s); const o = e && e.options[e.selectedIndex]; return o && o.dataset.provider === p }, [sel, providerId], { timeout: 3000 }).catch(() => {}) }
    return v
  }
  const press = async btn => {
    if (await page().getAttribute(btn, 'aria-pressed') === 'true') return
    const opened = await expose(btn)
    await page().click(btn, { timeout: 3000 })
    await page().waitForFunction(b => { const e = document.querySelector(b); return e && e.getAttribute('aria-pressed') === 'true' }, btn, { timeout: 3000 })
    await unexpose(opened)
  }
  const pickTarget = async id => {
    const v = await optionFor('data-targets', id)
    if (v === null) return null
    const on = await page().evaluate(([s, t]) => { const e = document.querySelector(s); const o = e && e.options[e.selectedIndex]; return Boolean(o && (o.dataset.targets || '').split(' ').includes(t)) }, [sel, id]).catch(() => false)
    if (!on) { await page().selectOption(sel, v, { timeout: 3000 }).catch(() => null); await page().waitForFunction(([s, t]) => { const e = document.querySelector(s); const o = e && e.options[e.selectedIndex]; return o && (o.dataset.targets || '').split(' ').includes(t) }, [sel, id], { timeout: 3000 }).catch(() => {}) }
    if (await current() === id) return id
    // 1) Mode: the button that covers the target.
    const mode = await page().evaluate(([s, t]) => { const b = [...document.querySelectorAll(s + '[data-testid="fsh-mode-switch"] button')].find(x => (x.dataset.targets || '').split(' ').includes(t)); return b ? b.dataset.mode : null }, [SH, id])
    if (mode) {
      const btn = SH + `[data-testid="fsh-mode-switch"] [data-mode="${mode}"]`
      if (await page().getAttribute(btn, 'aria-pressed') !== 'true') { const opened = await expose(btn); await page().click(btn, { timeout: 3000 }); await page().waitForFunction(b => { const e = document.querySelector(b); return e && e.getAttribute('aria-pressed') === 'true' }, btn, { timeout: 3000 }); await unexpose(opened) }
    }
    if (await current() === id) return id
    // 2) Direction inside Continue.
    const dir = SH + `[data-testid="fsh-direction"] [data-target="${id}"]`
    if (await page().$(dir)) { await press(dir); return id }
    // 3) The sampling variant: the switch in the Sampling section (opened for it, closed again).
    const sw = SH + '[data-testid="fsh-sampling-variant"]'
    const head = SH + '[data-testid="fsh-sec-sampling"] .fw-sec-h'
    if (await page().$(head)) {
      const opened = await expose(head)
      const was = Boolean(await page().$(sw))
      if (!was) { await page().click(head, { timeout: 3000 }); await page().waitForSelector(sw, { timeout: 3000 }) }
      await page().click(sw, { timeout: 3000 })
      await page().waitForFunction(([s, t]) => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === t, [SH, id], { timeout: 3000 })
      if (!was) { await page().click(head, { timeout: 3000 }); await page().waitForFunction(b => !document.querySelector(b), sw, { timeout: 3000 }) }
      await unexpose(opened)
    }
    return id
  }
  /** Mode and Direction as the artist sees them: [[label, data-mode|data-direction, aria-pressed, height px, data-target]] each. */
  const modeState = () => page().evaluate(s => {
    const row = q => [...document.querySelectorAll(s + `[data-testid="${q}"] button`)].map(b => [b.textContent, b.dataset.mode || b.dataset.direction, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().height), b.dataset.target])
    return { mode: row('fsh-mode-switch'), direction: row('fsh-direction'), oldRow: Boolean(document.querySelector(s + '[data-testid="fsh-cat-mode"]')) }
  }, SH)
  /** The pressed Mode button's tooltip (the selected target's whole catalog label after "Mode word · "). */
  const modeTitle = () => page().evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-mode-switch"] button[aria-pressed="true"]'); return b ? b.title : '' }, SH)
  /** Drop-in for the sections' `choose(sel, value)`: a provider or target id picked through Model + Mode (lane w10-video
   *  items 1-2: there is no Runs on select, and a Model option is a model, not a target), anything else as before. */
  const choose = async (selector, value) => {
    if (/data-testid="fsh-provider"\]/.test(selector)) return pickProvider(value)
    if (/data-testid="fsh-target"\]/.test(selector)) return pickTarget(value)
    return page().selectOption(selector, value, { timeout: 3000 }).catch(() => null)
  }
  return { pickProvider, pickTarget, current, choose, modeState, modeTitle }
}
