'use strict'
// Film Suite page-live section W14IMG (--only W14Img), lane w14-img. Every step is red on the base bundle (3bdf7d76).
// Item 1 (IMG-083, GEM-049; charter Image owner decision 8, maintainer review): Image makes and keeps, it never assigns.
// No "Use in Video"/"Use in Shoot", "Add to film…" or "Use as …" on the page or in the agent's state.commands; a
// Hermes run_command for a removed row answers the named refusal image_command_unknown. Reference: Lightroom /
// Photoshop have no "place into layout" action; the layout tool pulls the file (InDesign Place, Resolve Media Pool).
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const ASSIGN = /use in video|use in shoot|add to film|use as /i
  const agent = async (action, payload = {}) => {
    for (let tryNo = 0; tryNo < 3; tryNo++) {
      await P().waitForFunction(() => Boolean(window.__fake.bridge && window.__fake.bridge.state), null, { timeout: 8000 })
      const a = await P().evaluate(async ([action, payload]) => {
        const B = window.__fake.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
        for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
        return null
      }, [action, payload])
      if (!a || a.reason_code !== 'image_state_conflict') return a
    }
    return null
  }
  // Every word the Image page offers: visible text, titles, aria-labels (palette rows come from state.commands).
  const words = () => P().evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); if (!root) return null
    return [root.innerText, ...[...root.querySelectorAll('[title],[aria-label]')].map(e => (e.title || '') + ' ' + (e.getAttribute('aria-label') || ''))].join(' | ') }, IM)
  const commands = () => P().evaluate(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return st && Array.isArray(st.commands) ? st.commands.map(c => ({ id: c.id, label: c.label })) : null })
  const palette = () => P().evaluate(() => window.__paletteRows().filter(r => r.id.startsWith('film-suite.image.')).map(r => r.label))

  const frames = () => P().evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const fresh = async (size = { width: 1600, height: 1000 }) => {
    PL.frame = null
    await P().setViewportSize(size)
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  }
  await fresh()

  // ---- Item 1: a finished picture, then the same picture kept: no assignment anywhere.
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a quay at dawn, 35mm')
  await P().click(q('[data-testid="fim-generate"]'))
  await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, { timeout: 15000 })
  // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
  await P().waitForFunction(s => { const k = document.querySelector(s + '[data-testid="fim-keep"]'); return k && !(k.disabled || k.getAttribute('aria-disabled') === 'true') }, IM, { timeout: 8000 })
  const done = { words: await words(), cmds: await commands(), pal: await palette() }
  await P().click(q('[data-testid="fim-keep"]'))
  await P().waitForFunction(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return Boolean(st && Array.isArray(st.commands) && st.commands.some(c => c.id === 'keep' && c.why)) }, null, { timeout: 8000 })
  const kept = { words: await words(), cmds: await commands(), pal: await palette() }
  const hits = o => ({ dom: (o.words || '').match(new RegExp(ASSIGN.source, 'gi')) || [], cmds: (o.cmds || []).filter(c => ASSIGN.test(c.label) || c.id === 'shoot' || c.id === 'film').map(c => c.id), pal: o.pal.filter(l => ASSIGN.test(l)) })
  const h1 = hits(done), h2 = hits(kept)
  PL.step(done.cmds && kept.cmds && !h1.dom.length && !h1.cmds.length && !h1.pal.length && !h2.dom.length && !h2.cmds.length && !h2.pal.length,
    'W14IMG item 1 (IMG-083/GEM-049): a finished and a kept picture carry no assignment action (page text/titles/labels, palette rows, agent state.commands) ' + JSON.stringify({ finished: h1, kept: h2 }))
  const shootAck = await agent('run_command', { id: 'shoot' })
  const filmAck = await agent('run_command', { id: 'film' })
  PL.step(shootAck && shootAck.ok === false && shootAck.reason_code === 'image_command_unknown' && filmAck && filmAck.ok === false && filmAck.reason_code === 'image_command_unknown' && (await P().evaluate(() => (window.__fake.frameCalls || []).length)) === 0,
    'W14IMG item 1: Hermes run_command "shoot" / "film" answers the named refusal image_command_unknown and stages nothing ' + JSON.stringify({ shoot: shootAck && shootAck.reason_code, film: filmAck && filmAck.reason_code }))
  await PL.shot('w14img-1-kept-1600')
  // ---- Item 2 (IMG-048, owner decision 5, maintainer review):
  // a style's text and a LoRA's trigger words are text in the prompt field; off takes exactly that text out, on puts
  // it back, and the prompt sent is the field byte for byte. Reference: Fooocus / A1111 styles write into the prompt.
  // The style and LoRA routes as routes/image/styles_1.py and image-producer/loras answer (shape only, fake I/O).
  // A fresh page per item, so each item's steps run on the base bundle too (counter-check).
  await fresh()
  await P().evaluate(() => {
    const prev = window.fakeRest
    const board = { id: '00000000-0000-5000-8000-000000000001', title: 'Harbour Noir' }
    const ink = { name: 'styles/Ink Wash v2.safetensors', installed: true, known: false, label: 'Ink Wash', base_model: 'Krea 2', triggers: ['inkwash'], has_preview: false, civitai: 'none', folder: 'styles' }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/styles/search') return { query: b.query, total: 1, catalog_total: 1, items: [board] }
      if (url === '/styles/detail') return { id: board.id, title: board.title, keywords: ['grain'], axes: [], summary: 'S', style: 'Palette: deep teal shadows. Lighting: low key.' }
      if (url === '/styles/thumbs') return { thumbs: {} }
      if (url === '/styles/categories/read') return { revision: 0, categories: [{ id: 'cat_000000000000', name: 'Favourites', boards: [] }] }
      if (url === '/projects/image-producer/loras') return { schema: 'studio.image-loras/1', state: 'ready', loras: [ink] }
      if (url === '/projects/image-producer/lora-thumbs') return { thumbs: {} }
      if (url === '/projects/image-producer/lora-info') return { ...ink, schema: 'studio.image-lora-info/1', thumb: null, examples: [], tags: [], description: '', link: null }
      return prev(url, opts)
    }
  })
  const field = () => P().inputValue(q('textarea[aria-label="Prompt"]'))
  const WORDS = 'a quay at dawn, 35mm'
  await P().fill(q('textarea[aria-label="Prompt"]'), WORDS)
  await P().click(q('[data-testid="fim-style-browse"]'))
  await P().waitForSelector(q('[data-testid="stb-tile"]'), { timeout: 8000 })
  await P().click(q('[data-testid="stb-tile"]'))
  await P().waitForFunction(s => { const b = document.querySelector(s + '[data-testid="stb-apply"]'); return b && !b.disabled }, IM, { timeout: 8000 })
  await P().click(q('[data-testid="stb-apply"]'))
  await P().click(q('[data-testid="stb-close"]'))
  const STYLE = 'Palette: deep teal shadows. Lighting: low key.'
  await P().waitForFunction(([s, t]) => { const a = document.querySelector(s + 'textarea[aria-label="Prompt"]'); return a && a.value.includes(t) }, [IM, STYLE], { timeout: 5000 })
  const styleOn = await field()
  const mark = await P().evaluate(s => { const m = document.querySelector(s + '[data-testid="fim-prompt-style"]'); return m ? m.textContent : null }, IM)
  await P().click(q('[data-testid="fim-style-row"] [data-testid="fim-style-on"]'))
  await P().waitForFunction(([s, t]) => !document.querySelector(s + 'textarea[aria-label="Prompt"]').value.includes(t), [IM, STYLE], { timeout: 5000 })
  const styleOff = await field()
  await P().click(q('[data-testid="fim-style-row"] [data-testid="fim-style-on"]'))
  await P().waitForFunction(([s, t]) => document.querySelector(s + 'textarea[aria-label="Prompt"]').value.includes(t), [IM, STYLE], { timeout: 5000 })
  const styleBack = await field()
  PL.step(styleOn === WORDS + '\n\n' + STYLE && mark === STYLE && styleOff === WORDS && styleBack === styleOn,
    'W14IMG item 2 (IMG-048): a style writes its text into the prompt (marked as its span); off takes exactly that text out, on puts it back ' + JSON.stringify({ styleOn, mark, styleOff, styleBack }))
  // LoRA: added from the browser, its trigger word put in by a click (never silently); off = the word is gone.
  if (!(await P().locator(q('[data-testid="fim-lora-add"]')).isVisible().catch(() => false))) await P().click(q('[data-testid="fim-lora"] .fw-sec-h'))
  await P().click(q('[data-testid="fim-lora-add"]'))
  await P().waitForSelector(q('[data-testid="lrb-tile"][data-name="styles/Ink Wash v2.safetensors"]'), { timeout: 8000 })
  await P().click(q('[data-testid="lrb-tile"][data-name="styles/Ink Wash v2.safetensors"]'))
  await P().click(q('[data-testid="lrb-add"]'))
  await P().waitForFunction(s => (document.querySelector(s + '[data-testid="lrb-add"]') || {}).textContent === 'Added', IM, { timeout: 5000 })
  await P().keyboard.press('Escape')
  await P().waitForSelector(q('[data-testid="lora-browser"]'), { state: 'detached', timeout: 5000 })
  const silent = await field()
  await P().click(q('[data-testid="fim-lora-row"] [data-testid="fim-lora-trigger"][data-word="inkwash"]'))
  await P().waitForFunction(s => document.querySelector(s + 'textarea[aria-label="Prompt"]').value.includes('inkwash'), IM, { timeout: 5000 })
  const loraOn = await field()
  await P().click(q('[data-testid="fim-lora-row"] [data-testid="fim-lora-on"]'))
  await P().waitForFunction(s => document.querySelector(s + '[data-testid="fim-lora-row"]').dataset.on === 'false', IM, { timeout: 5000 })
  await frames() // the row's commit, then the prompt effect it triggers
  const loraOff = await field()
  await P().click(q('[data-testid="fim-lora-row"] [data-testid="fim-lora-on"]'))
  await P().waitForFunction(s => document.querySelector(s + '[data-testid="fim-lora-row"]').dataset.on === 'true', IM, { timeout: 5000 })
  await frames() // the row's commit, then the prompt effect it triggers
  const loraBack = await field()
  PL.step(silent === styleOn && loraOn === WORDS + ', inkwash\n\n' + STYLE && loraOff === styleOn && loraBack === loraOn,
    'W14IMG item 2 (IMG-048): a LoRA adds nothing silently; its trigger word is prompt text; switched off the word leaves the prompt, on it comes back ' + JSON.stringify({ silent, loraOn, loraOff, loraBack }))
  const n0 = await P().evaluate(() => window.__fake.submits.length)
  await P().click(q('[data-testid="fim-generate"]'))
  await P().waitForFunction(n => window.__fake.submits.length > n, n0, { timeout: 8000 })
  const sent = await P().evaluate(() => window.__fake.submits[window.__fake.submits.length - 1].prompt)
  PL.step(sent === loraBack, 'W14IMG item 2: the prompt sent is the visible field, byte for byte ' + JSON.stringify({ sent, field: loraBack }))
  await PL.shot('w14img-2-style-lora-1600')
  // ---- Item 3 (IMG-058, maintainer decision 2; SwarmUI / InvokeAI show the image's seed, ComfyUI's
  // "control after generate" is the mode): mode Random, seed 42, Generate × 2. After the run the Seed field shows the
  // seed of the SELECTED picture (from its recipe), never the number rolled for the next run; selecting picture 2
  // shows its seed 43. The mode menu sits in the seed row next to New seed.
  await fresh()
  const seedRow = () => P().evaluate(s => { const f = document.querySelector(s + '[data-testid="fw-seed"]'), r = document.querySelector(s + '[data-testid="fw-seed-roll"]'), m = document.querySelector(s + '[data-testid="fw-seed-mode"]')
    if (!f) return null; const top = e => e ? Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2) : null
    return { value: f.value, next: f.dataset.next, mode: m ? m.dataset.mode : null, oneRow: Boolean(r && m) && top(f) === top(r) && top(r) === top(m) && r.parentElement === m.parentElement } }, IM)
  if (!(await P().locator(q('[data-testid="fw-seed"]')).isVisible().catch(() => false))) await P().click(q('[data-testid="fim-generation"] .fw-sec-h'))
  await P().waitForSelector(q('[data-testid="fw-seed"]'), { timeout: 5000 })
  await P().click(q('[data-testid="fw-seed-mode"]'))
  await P().click('[role="menuitemradio"][data-mode="random"], [role="menuitem"][data-mode="random"]')
  await P().fill(q('[data-testid="fw-seed"]'), '42'); await P().press(q('[data-testid="fw-seed"]'), 'Tab')
  await P().selectOption(q('[data-testid="fim-batch-n"] select'), '2')
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a quay at dawn, 35mm')
  const before = await seedRow()
  const s0 = await P().evaluate(() => window.__fake.submits.length)
  await P().click(q('[data-testid="fim-generate"]'))
  await P().waitForFunction(n => window.__fake.submits.length > n, s0, { timeout: 8000 })
  await P().waitForFunction(s => { const t = [...document.querySelectorAll(s + '.fw-gtile')]; return t.length === 2 && t.every(e => e.querySelector('img')) }, IM, { timeout: 15000 })
  const sub = await P().evaluate(() => { const b = window.__fake.submits[window.__fake.submits.length - 1]; return { seed: b.seed, batch: b.render_spec && b.render_spec.batch_size } })
  await frames()
  const after = await seedRow()
  await P().click(q('.fw-gtile:nth-child(2)'))
  await frames()
  const second = await seedRow()
  const recipes = await P().evaluate(() => Object.values(window.__fake.runs).slice(-2).map(r => r.render_spec && r.render_spec.seed))
  PL.step(before && before.oneRow && before.mode === 'random' && sub.seed === 42 && sub.batch === 2 && JSON.stringify(recipes) === '[42,43]'
    && after.value === '42' && after.next !== '42' && second.value === '43',
    'W14IMG item 3 (IMG-058): mode Random beside New seed; after a run the Seed field shows the selected picture\'s recipe seed (42, picture 2: 43), not the next rolled seed ' + JSON.stringify({ before, sub, recipes, after, second }))
  await PL.shot('w14img-3-seed-1600')
  // ---- Item 4 (IMG-066, GEM-066; owner decisions 3 and 4; Lightroom grid: the info panel follows the selected cell,
  // a flag is a toggle on the cell): continues on item 3's grid of 2. The caption names the SELECTED picture and its
  // seed (picture 2 -> seed 43); the tile's keep control is a labelled toggle (Temporary / Saved, aria-pressed) whose
  // Saved state is the project's keep; a double click on Generate starts exactly one job.
  const cap = () => P().evaluate(s => { const c = document.querySelector(s + '[data-testid="fim-caption"] .fim-sum'); return c ? c.textContent : null }, IM)
  await P().click(q('.fw-gtile:nth-child(1)')); await frames()
  const cap1 = await cap()
  await P().click(q('.fw-gtile:nth-child(2)')); await frames()
  const cap2 = await cap()
  const keepBtn = () => P().evaluate(s => { const b = document.querySelector(s + '.fw-gtile:nth-child(2) [data-testid="fw-grid-keep"]'); return b ? { label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), title: b.title } : null }, IM)
  const k0 = await keepBtn()
  const keeps0 = await P().evaluate(() => window.__fake.keeps.length)
  await P().click(q('.fw-gtile:nth-child(2) [data-testid="fw-grid-keep"]'))
  await P().waitForFunction(n => window.__fake.keeps.length > n, keeps0, { timeout: 5000 })
  await P().waitForFunction(s => { const b = document.querySelector(s + '.fw-gtile:nth-child(2) [data-testid="fw-grid-keep"]'); return b && b.getAttribute('aria-pressed') === 'true' }, IM, { timeout: 5000 })
  const k1 = await keepBtn()
  PL.step(/Picture 2\b/.test(cap2 || '') && /seed 43\b/.test(cap2 || '') && /Picture 1\b/.test(cap1 || '') && /seed 42\b/.test(cap1 || '') && [cap1, cap2].every(c => (c.match(/seed/gi) || []).length === 1) /* w39-p2-wins b8f32734: the seed is named once */
    && k0 && k0.label === 'Temporary' && /save in the project/.test(k0.title) && k0.pressed === 'false' && k1 && k1.label === 'Saved' && k1.pressed === 'true',
    'W14IMG item 4 (IMG-066): the caption follows the selected picture (picture + seed); the tile keep is a Temporary/Saved toggle ' + JSON.stringify({ cap1, cap2, k0, k1 }))
  const g0 = await P().evaluate(() => window.__fake.submits.length)
  await P().dblclick(q('[data-testid="fim-generate"]'))
  await P().waitForFunction(n => window.__fake.submits.length > n, g0, { timeout: 8000 })
  await P().waitForFunction(s => { const t = [...document.querySelectorAll(s + '.fw-gtile')]; return t.length === 2 && t.every(e => e.querySelector('img')) }, IM, { timeout: 15000 })
  const jobs = (await P().evaluate(() => window.__fake.submits.length)) - g0
  PL.step(jobs === 1, 'W14IMG item 4 (GEM-066): a double click on Generate starts one job (' + jobs + ')')
  await PL.shot('w14img-4-grid-1600')
}
