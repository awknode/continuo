'use strict'
// Film Suite page-live section W27Model (--only W27Model), lane w27-model, HER-013: in the artist's window Hermes could
// not switch the Image model (no continuo_image_action verb, no state.commands row); the hand switches in the picker
// (Krea 2 -> Qwen-Image 2.1 -> P-H3-Image). Wanted: set_model {family, variant?, file?, surface?: create|edit} runs
// the picker's own path: the header and the visible fields follow, state.model names the model, set_seed then lands in
// the visible field; a "Not available" model is refused with the row's reason; Edit's Model select is set per
// operation and a measured-weak model (†) answers applied.warning; Ctrl+K has a "Choose model…" row that opens the
// picker. Reference: Photoshop / Lightroom scripting set the control the panel shows. Conditions only, no fixed waits.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const at = 'W27Model'
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const errors0 = PL.errors.length
  PL.frame = null
  await P().setViewportSize({ width: 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  // Item 2 runs on a synthetic LoRA tile and alias (the public catalog has none; the artist's preset names stay private).
  const cat = PL.imageCatalog, saved = { options: cat.options, axes: cat.axes, key_aliases: cat.key_aliases }
  cat.options = [...cat.options, { axis: 'lora', axis_label: 'LoRA', key: 'renamed_style_v2', label: 'Renamed Style v2', text: '', group: 'Krea 2 Turbo',
    strength: 0.9, file: 'krea2/example_renamed_style.safetensors', thumb_data_url: null }]
  cat.axes = cat.axes.includes('lora') ? cat.axes : [...cat.axes, 'lora']
  cat.key_aliases = { ...(cat.key_aliases || {}), lora: { ...((cat.key_aliases || {}).lora || {}), brandco_style: 'renamed_style_v2' } }
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await P().evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await wait(r => window.__fake.bridge.revision > r, rev) } return agentOnce(action, payload) }
  const published = () => P().evaluate(() => { const st = window.__fake.bridge.state; return st && st.model ? st.model : null })
  const header = () => P().evaluate(s => { const e = document.querySelector(s + '[data-testid="fim-model-line"]'); return e ? e.textContent : null }, IM)
  const shown = label => P().evaluate(([s, l]) => { const e = [...document.querySelectorAll(s + `input[aria-label="${l}"], ` + s + `select[aria-label="${l}"]`)].find(x => x.getClientRects().length); return e ? e.value : null }, [IM, label])
  const follows = (family, label) => wait(([f, l, s]) => { const st = window.__fake.bridge.state; const h = document.querySelector(s + '[data-testid="fim-model-line"]'); return Boolean(st && st.model && st.model.family === f && h && h.textContent === l) }, [family, label, IM], 4000).catch(() => {})

  await wait(() => { const st = window.__fake.bridge.state; return Boolean(st && st.context_key && st.model) }, null, 8000).catch(() => {})
  // 1) Krea 2 -> Qwen-Image 2.1: the header, the visible fields (Guidance) and state.model follow, as a click does.
  const m0 = await published()
  PL.step(Boolean(m0), `${at} 0: the page published its state with the active model ${JSON.stringify(m0 && m0.family)}`)
  if (!m0) return
  const a1 = await agent('set_model', { family: 'qwen_image_2_1' })
  await follows('qwen_image_2_1', 'Qwen-Image 2.1')
  const m1 = await published(), h1 = await header(), g1 = await shown('CFG') // Design change w35-ui GEM-219 (not a weakened check): Guidance reads CFG
  const recents1 = await P().evaluate(() => JSON.parse(JSON.stringify(window.__storage['filmSuite.image.modelRecents'] || null)))
  PL.step(Boolean(m0 && m0.family === 'krea2' && a1 && a1.ok && a1.applied.family === 'qwen_image_2_1' && a1.applied.model === 'Qwen-Image 2.1' && m1 && m1.family === 'qwen_image_2_1' && m1.uses_render_spec === false
    && h1 === 'Qwen-Image 2.1' && g1 !== null && Array.isArray(recents1) && recents1[0] === 'qwen_image_2_1'),
  `${at} 1 set_model Qwen-Image 2.1: the picker's header, its Guidance field, state.model and the picker's recents follow ${JSON.stringify({ m0: m0 && m0.family, a1, m1: m1 && { family: m1.family, label: m1.label }, h1, g1, recents1 })}`)
  await PL.shot('w27-model-qwen-1600')

  // 2) -> P-H3-Image: Megapixels shows (Qwen's Guidance is gone), then set_seed lands in the visible Seed.
  const a2 = await agent('set_model', { family: 'p_h3_image', variant: 'create' })
  await follows('p_h3_image', 'P-H3-Image')
  const mp2 = await shown('Megapixels'), g2 = await shown('CFG')
  const s2 = await agent('set_seed', { seed: 777 })
  await wait(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Seed"]')].find(x => x.getClientRects().length); return e && e.value === '777' }, IM).catch(() => {})
  const seed2 = await shown('Seed'), m2 = await published()
  PL.step(Boolean(a2 && a2.ok && a2.applied.variant === 'create' && mp2 !== null && g2 === null && s2 && s2.ok && seed2 === '777' && m2 && m2.family === 'p_h3_image' && (m2.fields.find(f => f.id === 'seed') || {}).value === 777),
    `${at} 2 set_model P-H3-Image: its fields show (Megapixels, no Guidance) and set_seed 777 lands in the visible Seed ${JSON.stringify({ a2, mp2, g2, s2, seed2 })}`)
  await PL.shot('w27-model-ph3-1600')

  // 3) A "Not available" model is refused with the row's own reason (its tooltip); unknown ids and bad presets too.
  await P().click(q('[data-testid="fim-family"]'))
  await P().click(q('[data-testid="fim-model-unavailable"]'))
  const row = await P().evaluate(s => { const e = document.querySelector(s + '[data-testid="fim-family-option"][data-family="gpt_image"]'); return e ? { reason: e.getAttribute('data-reason'), label: e.querySelector('.fim-model-opt-n').textContent } : null }, IM)
  await P().keyboard.press('Escape')
  const a3 = await agent('set_model', { family: 'gpt_image' })
  const a3b = await agent('set_model', { family: 'no_such_model' })
  const a3c = await agent('set_model', { family: 'qwen_image_2_1', variant: 'turbo' })
  const a3d = await agent('set_model', { family: 'qwen_image_2_1', file: 'krea2/krea2_turbo_int8_convrot.safetensors' })
  const m3 = await published()
  PL.step(Boolean(row && row.reason && a3 && !a3.ok && a3.reason_code === 'image_model_unavailable' && a3.message === `${row.label} cannot be picked: ${row.reason}`
    && a3b && a3b.reason_code === 'image_model_unknown' && a3c && a3c.reason_code === 'image_model_variant_unknown' && a3d && a3d.reason_code === 'image_control_not_offered' && m3 && m3.family === 'p_h3_image'),
  `${at} 3 refusals: GPT Image (Not available) is refused with the row's reason, unknown model / preset / a file on a catalog model too; the model stays P-H3-Image ${JSON.stringify({ row, a3, a3b, a3c, a3d })}`)

  // 4) Back to Krea 2 Raw with a Model file: the preset chip and the file chooser follow (render spec model again).
  const a4 = await agent('set_model', { family: 'krea2', variant: 'raw' })
  await follows('krea2', 'Krea 2')
  const raw4 = await P().evaluate(s => { const b = document.querySelector(s + '[data-testid="fim-presets"] [data-preset="raw"]'); return b ? b.getAttribute('aria-pressed') : null }, IM)
  const a4b = await agent('set_model', { family: 'krea2', file: 'no/such-file.safetensors' })
  const m4 = await published()
  PL.step(Boolean(a4 && a4.ok && a4.applied.variant === 'raw' && raw4 === 'true' && m4 && m4.family === 'krea2' && m4.uses_render_spec === true && a4b && a4b.reason_code === 'image_model_file_invalid'),
    `${at} 4 set_model Krea 2 Raw: the Raw chip is pressed and the state is the render-spec model again; an unlisted file is refused ${JSON.stringify({ a4, raw4, a4b })}`)

  // 5) Ctrl+K: the agent's commands (= palette rows) carry "Choose model…"; running it opens the picker.
  await wait(() => { const c = window.__fake.bridge.state.commands; return Array.isArray(c) && c.some(r => r.id === 'model') }, null, 4000).catch(() => {})
  const cmd = await P().evaluate(() => (window.__fake.bridge.state.commands || []).find(r => r.id === 'model') || null)
  const a5 = await agent('run_command', { id: 'model' })
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fim-family-list"]')), IM, 4000).catch(() => {})
  const open5 = await P().evaluate(s => Boolean(document.querySelector(s + '[data-testid="fim-family-list"]')), IM)
  await P().keyboard.press('Escape')
  PL.step(Boolean(cmd && cmd.label === 'Choose model…' && cmd.enabled && a5 && a5.ok && open5),
    `${at} 5 Ctrl+K: state.commands has "Choose model…" (enabled) and run_command opens the picker ${JSON.stringify({ cmd, a5, open5 })}`)

  // 6) Edit: the operation's Model select; a measured-weak model is chosen with its warning, an absent one refused.
  const WARN = 'Edit render matrix: the new object is cut off at the selection edge'
  await P().evaluate(warn => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#d9a67a'; g.fillRect(0, 0, 600, 400)
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] }
    const op = (available, extra = {}) => ({ available, ...extra })
    const all = { fill: op(true), replace: op(true), remove: op(true), restyle: op(true, { strength: true }), relight: op(true), outpaint: op(true) }
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'flux2-klein', label: 'FLUX.2 Klein Edit', operations: { ...all, fill: op(true, { warning: warn }) } },
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { ...all } },
      { family: 'flux3-klein', label: 'FLUX.3 Klein Edit', operations: { ...all, fill: op(false, { reason: 'fill is not measured' }) } }] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => (url.startsWith('/image/edit/capabilities') ? JSON.parse(JSON.stringify(caps)) : prev(url, opts))
  }, WARN)
  const e0 = await agent('set_model', { family: 'qwen-image-2.1', surface: 'edit' })
  // Raw's model file is missing in this fixture (Generate says so): back to Turbo, as the chip does.
  const t6 = await agent('set_model', { family: 'krea2', variant: 'turbo' })
  await wait(s => { const b = document.querySelector(s + '[data-testid="fim-presets"] [data-preset="turbo"]'); return b && b.getAttribute('aria-pressed') === 'true' }, IM, 4000).catch(() => {})
  PL.step(Boolean(t6 && t6.ok && t6.applied.variant === 'turbo'), `${at} 6a set_model Krea 2 Turbo ${JSON.stringify(t6)}`)
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a harbour at sunset')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
  const e1 = await agent('set_model', { family: 'flux2-klein', surface: 'edit' })
  await wait(s => { const e = document.querySelector(s + '[data-testid="fw-gen-model"] select'); return e && e.value === 'flux2-klein' }, IM, 4000).catch(() => {})
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.model === 'flux2-klein' }, null, 4000).catch(() => {})
  const sel6 = await P().evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-gen-model"] select'); return e ? e.value : null }, IM)
  const gen6 = await P().evaluate(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g ? g.model : null })
  const e2 = await agent('set_model', { family: 'flux3-klein', surface: 'edit' })
  const cmdEdit = await P().evaluate(() => (window.__fake.bridge.state.commands || []).find(r => r.id === 'model') || null)
  PL.step(Boolean(e0 && e0.reason_code === 'image_no_edit_picture' && e1 && e1.ok && e1.applied.surface === 'edit' && e1.applied.operation === 'fill' && e1.applied.warning === `FLUX.2 Klein Edit: ${WARN}`
    && sel6 === 'flux2-klein' && gen6 === 'flux2-klein' && e2 && e2.reason_code === 'image_model_unavailable' && e2.message === 'FLUX.3 Klein Edit: fill is not measured' && (!cmdEdit || cmdEdit.why === 'Edit is open')),
  `${at} 6 Edit: set_model sets the operation's Model select (FLUX.2 Klein † answers its warning), a model the operation does not run is refused with its reason ${JSON.stringify({ e0, e1, sel6, gen6, e2, cmdEdit })}`)
  await PL.shot('w27-model-edit-1600')
  // 8) Item 2 (owner default decision): the catalog names no other company; an old tile key still resolves.
  const b8 = await agent('select_tile', { axis: 'lora', key: 'brandco_style' })
  await wait(() => { const l = (window.__fake.bridge.state.selections || {}).lora; return Array.isArray(l) && l.some(t => t.key === 'renamed_style_v2') }, null, 4000).catch(() => {})
  const sel8 = await P().evaluate(() => (window.__fake.bridge.state.selections || {}).lora || null)
  const brand8 = await P().evaluate(async () => { const c = await window.fakeRest('/projects/image-producer/catalog', { method: 'POST', body: {} }); const opts = c && Array.isArray(c.options) ? c.options : null; return opts ? opts.filter(o => /brandco/i.test(`${o.key} ${o.label}`)).map(o => o.key) : null })
  PL.step(Boolean(b8 && b8.ok && b8.applied.key === 'renamed_style_v2' && Array.isArray(sel8) && sel8.some(t => t.key === 'renamed_style_v2' && t.label === 'Renamed Style v2') && Array.isArray(brand8) && brand8.length === 0),
    `${at} 8 brand names: select_tile lora brandco_style (old key) picks "Renamed Style v2" (renamed_style_v2); no tile key or label names another company ${JSON.stringify({ b8, sel8, brand8 })}`)
  Object.assign(cat, saved)
  PL.step(PL.errors.length === errors0, `${at} 7: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
