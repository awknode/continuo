'use strict'
// Film Suite page-live section P13IMAGE (--only P13Image), lane p13-img, item 5 (GEM-043, Image part): the Image
// prompt and the Edit draft (operation, prompt, model, Strength) survive a page switch and a renderer reload.
// Reference: Video keeps its prompt over a reload (shoot/parts/use-shoot-catalog.js CATALOG_DRAFTS_KEY in plugin
// storage). A reload here is PL.install: a fresh page over the same plugin storage (window.__storage carried).
// Measured on base (P3 g): 'p3g persistence probe 2' survives a page switch, '' after a reload.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const wait = (fn, arg, ms = 8000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => null)
  const field = () => PL.page.evaluate(s => { const t = document.querySelector(s + 'textarea[aria-label="Prompt"]'); return t ? t.value : null }, IM)
  // The backend's capabilities (as P11IMAGE): Qwen-Image 2.1 takes Strength (image_edit_capabilities.v1.json),
  // installed before the plugin mounts (the page reads them once per session).
  const caps = () => {
    const op = strength => ({ available: true, strength })
    const body = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { fill: op(true), replace: op(true), remove: op(true), restyle: op(true), relight: op(false), outpaint: op(false) } }] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => (url.startsWith('/image/edit/capabilities') ? JSON.parse(JSON.stringify(body)) : prev(url, opts))
  }
  const fresh = async () => {
    await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full', { before: caps })
    await PL.page.waitForSelector(q('textarea[aria-label="Prompt"]'), { timeout: 8000 }).catch(() => {})
  }
  PL.frame = null; await PL.page.setViewportSize({ width: 256 + 1600, height: 1000 })
  await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  await fresh()

  // 1. Create: type a prompt, reload the renderer: the field holds it (and the stored draft is the typed text).
  const TEXT = 'p13 persistence probe: a lighthouse at dusk'
  await PL.page.fill(q('textarea[aria-label="Prompt"]'), TEXT)
  await wait(([s, t]) => { const d = (window.__storage || {})['filmSuite.image.promptDraft']; return d && Object.values(d).some(v => v && (v.intent === t || v.manualPrompt === t)) }, [IM, TEXT])
  const before = await field()
  await fresh()
  const after = await field()
  PL.step(before === TEXT && after === TEXT, 'P13IMAGE the typed Image prompt survives a renderer reload ' + JSON.stringify({ before, after }))

  // 2. Page switch and back: still there.
  await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'shoot' })
  await PL.install('full')
  await fresh()
  const back = await field()
  PL.step(back === TEXT, 'P13IMAGE the Image prompt survives a page switch (Video, then Image, both fresh mounts) ' + JSON.stringify({ back }))

  // 3. Clearing the field clears the draft: a reload then shows an empty field (no stale prompt comes back).
  await PL.page.fill(q('textarea[aria-label="Prompt"]'), '')
  await wait(() => { const d = (window.__storage || {})['filmSuite.image.promptDraft']; return !d || !Object.values(d).some(v => v && (v.intent || v.manualPrompt)) })
  await fresh()
  const cleared = await field()
  PL.step(cleared === '', 'P13IMAGE an emptied prompt stays empty after a reload ' + JSON.stringify({ cleared }))

  // 4. Edit (Generative): operation, prompt and Strength survive a reload; Hermes reads the same in its state.
  const picture = async () => {
  await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400)
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  await PL.page.click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, 15000)
  }
  await picture()
  const openGen = async () => {
    await PL.page.click(q('[data-ws="edit"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {})
    await PL.page.click(q('[data-testid="fw-emode-generate"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-prompt"]')), IM)
  }
  const genRead = () => PL.page.evaluate(s => {
    const p = document.querySelector(s + '[data-testid="fw-gen-prompt"]')
    const opB = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(b => b.getAttribute('aria-pressed') === 'true')
    const st = document.querySelector(s + '[data-testid="fw-gen-strength-value"] input')
    const g = ((window.__fake.bridge.state.develop || {}).generative) || {}
    return { prompt: p ? p.value : null, op: opB ? opB.textContent : null, strength: st ? st.value : null, agentOp: g.operation || null, agentPrompt: typeof g.prompt === 'string' ? g.prompt : null }
  }, IM)
  await openGen()
  await PL.page.click(q('[data-testid="fw-gen-op"] button:text-is("Restyle")'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="fw-gen-strength-value"] input'); return i && !i.disabled }, IM)
  await PL.page.fill(q('[data-testid="fw-gen-prompt"]'), 'a loose watercolour painting')
  const sl = q('[data-testid="fw-gen-strength-value"] input')
  await PL.page.fill(sl, '55'); await PL.page.press(sl, 'Enter')
  await wait(() => { const d = (window.__storage || {})['filmSuite.image.editDraft']; return d && Object.values(d).some(v => v && v.op === 'restyle' && v.prompt === 'a loose watercolour painting' && v.strengthBy && v.strengthBy.restyle === 55) })
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.operation === 'restyle' })
  const g0 = await genRead()
  await fresh()
  await picture() // a reload opens Image without a picture on the stage; the Edit draft waits for one
  await openGen()
  await wait(s => { const g = (window.__fake.bridge.state.develop || {}).generative; const i = document.querySelector(s + '[data-testid="fw-gen-strength-value"] input')
    return g && g.operation === 'restyle' && g.strength && g.strength.takes === true && i && !i.disabled }, IM)
  const g1 = await genRead()
  const gs1 = await PL.page.evaluate(() => (((window.__fake.bridge.state.develop || {}).generative) || {}).strength || null)
  PL.step(g0.op === 'Restyle' && g1.op === 'Restyle' && g1.prompt === 'a loose watercolour painting' && g1.strength === '55' && g1.agentOp === 'restyle'
    && gs1 && gs1.value === 0.55 && gs1.takes === true,
    'P13IMAGE the Edit operation, prompt and Strength survive a reload, and Hermes reads the same operation and Strength ' + JSON.stringify({ g0, g1, gs1 }))
  await PL.shot('p13-image-edit-draft-after-reload')
}
