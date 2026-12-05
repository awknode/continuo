'use strict'
// Film Suite page-live section W26Model (--only W26Model), lane w26-player, HER-089 (accept128/56 + maintainer review):
// the artist picks a model by hand in Image Create (Qwen-Image 2.1 Create: Seed 0, Steps 12, Guidance 1.5; P-H3-Image
// Create: Seed 0, Format 1:1, Megapixels 8, LoRA strength 1, Sampler euler). Hermes' set_seed 4242 answered ok but the
// state stayed the Krea render_spec (no model name) and the visible Seed stayed 0; set_size {mp: 2} on P-H3-Image was
// refused image_panel_unavailable. Wanted: continuo_image_state names the active model and reports its visible fields
// (state.model); every set_* writes the visible field of that model, or is refused naming it. Reference: Lightroom /
// Photoshop scripting set the control the panel shows; a value the tool does not offer is an error naming the tool.
// Conditions only, no fixed waits.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const at = 'W26Model'
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const errors0 = PL.errors.length
  PL.frame = null
  await P().setViewportSize({ width: 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await P().evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await wait(r => window.__fake.bridge.revision > r, rev) } return agentOnce(action, payload) }
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  // The visible field of the inspector (the FwNumber / FwSelect with the field's label), as the artist reads it.
  const field = label => P().evaluate(([s, l]) => { const e = [...document.querySelectorAll(s + `input[aria-label="${l}"], ` + s + `select[aria-label="${l}"]`)].find(x => x.getClientRects().length); return e ? e.value : null }, [IM, label])
  const published = () => P().evaluate(() => { const st = window.__fake.bridge.state; return st && st.model ? st.model : null })
  const fieldOf = (model, id) => (model && model.fields.find(f => f.id === id) || {}).value
  const pick = async family => {
    await P().click(q('[data-testid="fim-family"]'))
    await P().click(q(`[data-family="${family}"]`))
    // The hand's pick shows the model's own Seed field; the published state then follows (or, on a page that never
    // publishes the model, the steps below fail by name).
    await wait(s => [...document.querySelectorAll(s + 'input[aria-label="Seed"]')].some(x => x.getClientRects().length), IM)
    await wait(f => { const st = window.__fake.bridge.state; return Boolean(st && st.model && st.model.family === f) }, family, 4000).catch(() => {})
  }

  // 1) Qwen-Image 2.1 Create by hand: the state names it and its visible fields.
  await pick('qwen_image_2_1')
  const m1 = await published()
  const seen1 = { seed: await field('Seed'), steps: await field('Steps'), guidance: await field('CFG') } // Design change w35-ui GEM-219 (not a weakened check): the field reads CFG
  PL.step(Boolean(m1 && /Qwen-Image 2\.1/.test(m1.label) && m1.uses_render_spec === false && String(fieldOf(m1, 'seed')) === seen1.seed && String(fieldOf(m1, 'steps')) === seen1.steps && String(fieldOf(m1, 'cfg')) === seen1.guidance),
    `${at} 1 state: with Qwen-Image 2.1 picked by hand the state names it and reports its visible fields (Seed, Steps, Guidance) ${JSON.stringify({ model: m1 && { label: m1.label, family: m1.family, fields: m1.fields.map(f => f.id + '=' + f.value).slice(0, 8) }, seen1 })}`)
  // 2) set_seed 4242: the visible Seed shows 4242 and the state says so.
  const a2 = await agent('set_seed', { seed: 4242 })
  await wait(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Seed"]')].find(x => x.getClientRects().length); return e && e.value === '4242' }, IM).catch(() => {})
  await wait(() => { const st = window.__fake.bridge.state; return st && st.model && (st.model.fields.find(f => f.id === 'seed') || {}).value === 4242 }).catch(() => {})
  const seed2 = await field('Seed'), m2 = await published()
  PL.step(Boolean(a2 && a2.ok && seed2 === '4242' && fieldOf(m2, 'seed') === 4242 && /Qwen-Image 2\.1/.test(String(a2.applied && a2.applied.model))),
    `${at} 2 set_seed: Hermes' set_seed 4242 writes the visible Seed of Qwen-Image 2.1 and the state follows ${JSON.stringify({ a2, seed2, state: fieldOf(m2, 'seed') })}`)
  // 3) set_sampling steps/cfg write Steps and Guidance; a Turbo/Raw preset is refused naming the model.
  const a3 = await agent('set_sampling', { steps: 20, cfg: 2.5 })
  await wait(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length); return e && e.value === '20' }, IM).catch(() => {})
  const seen3 = { steps: await field('Steps'), guidance: await field('CFG') } // Design change w35-ui GEM-219 (not a weakened check): the field reads CFG
  const a3b = await agent('set_sampling', { profile: 'raw' })
  PL.step(Boolean(a3 && a3.ok && seen3.steps === '20' && seen3.guidance === '2.5' && a3b && !a3b.ok && a3b.reason_code === 'image_control_not_offered' && /Qwen-Image 2\.1/.test(a3b.message)),
    `${at} 3 set_sampling: Steps 20 and Guidance 2.5 land in the visible fields; profile raw is refused naming Qwen-Image 2.1 ${JSON.stringify({ a3, seen3, a3b })}`)
  await PL.shot('w26-model-qwen-hermes-set-1600')

  // 4) P-H3-Image Create by hand: set_size {mp: 2} writes the visible Megapixels (was image_panel_unavailable), Format 16:9.
  await pick('p_h3_image')
  const m4 = await published()
  const a4 = await agent('set_size', { mp: 2 })
  await wait(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Megapixels"]')].find(x => x.getClientRects().length); return e && e.value === '2' }, IM).catch(() => {})
  const a4b = await agent('set_size', { format: '16:9' })
  await wait(s => { const e = [...document.querySelectorAll(s + 'select[aria-label="Format"]')].find(x => x.getClientRects().length); return e && /^16:9/.test(e.value) }, IM).catch(() => {})
  const seen4 = { mp: await field('Megapixels'), format: await field('Format') }
  const m4b = await published()
  PL.step(Boolean(m4 && /P-H3-Image/.test(m4.label) && a4 && a4.ok && a4b && a4b.ok && seen4.mp === '2' && /^16:9/.test(seen4.format || '') && fieldOf(m4b, 'megapixels') === 2),
    `${at} 4 set_size: on P-H3-Image set_size {mp: 2} and {format: 16:9} write the visible Megapixels and Format (never image_panel_unavailable) ${JSON.stringify({ label: m4 && m4.label, a4, a4b, seen4, state: fieldOf(m4b, 'megapixels') })}`)
  // 5) Out of the model's range / a field it does not have: refused naming the model, nothing changes.
  const a5 = await agent('set_size', { mp: 0.5 })
  const a5b = await agent('set_size', { width: 1024 })
  const a5c = await agent('set_lora_strength', { file: 'x.safetensors', strength: 0.5 })
  await wait(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="LoRA strength"]')].find(x => x.getClientRects().length); return e && e.value === '0.5' }, IM).catch(() => {})
  const seen5 = { mp: await field('Megapixels'), lora: await field('LoRA strength') }
  PL.step(Boolean(a5 && !a5.ok && a5.reason_code === 'image_control_invalid' && /P-H3-Image/.test(a5.message) && a5b && !a5b.ok && /P-H3-Image/.test(a5b.message) && seen5.mp === '2' && a5c && a5c.ok && seen5.lora === '0.5'),
    `${at} 5 bounds: mp 0.5 (below 1) and width are refused naming P-H3-Image, Megapixels stays 2; LoRA strength writes its one visible field ${JSON.stringify({ a5, a5b, a5c, seen5 })}`)
  await PL.shot('w26-model-ph3-hermes-set-1600')
  PL.step(PL.errors.length === errors0, `${at} 6: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
