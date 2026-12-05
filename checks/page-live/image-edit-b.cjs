'use strict'
// Film Suite page-live section W24Edit2 (--only W24Edit2), lane w24-edit2. Reference: a design study.
// Decision 4 (maintainer rule): a model the matrix measured bad for an operation stays in that
// operation's Model list with a quiet mark (†) and its measured reason in the tooltip; it runs when chosen, by hand and
// by Hermes, and Hermes' answer carries the reason as a warning. The default model is the best measured one.
// Decision 1 (Photoshop Edit > Sky Replacement): Restyle in a Sky mask sends options.sky (the dialog's defaults unless
// Hermes gives values); a Restyle in any other area sends none. Red on 1cdbd6df.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const WARN = 'Edit render matrix: the new object is cut off at the selection edge'
  PL.frame = null
  await P().setViewportSize({ width: 256 + 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#d9a67a'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#553'; g.fillRect(0, 200, 600, 200)
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  await P().evaluate(warn => {
    const S = window.__fake
    S.w24e2 = { edit: [] }
    const op = (available, extra = {}) => ({ available, ...extra })
    const all = { fill: op(true), replace: op(true), remove: op(true), restyle: op(true, { strength: true }), relight: op(true), outpaint: op(true) }
    // routes/image/edit_1.py capabilities after w24-edit2: FLUX.2 Klein Fill offered with the matrix reason as warning
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'flux2-klein', label: 'FLUX.2 Klein Edit', operations: { ...all, fill: op(true, { warning: warn }) } },
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { ...all } },
      { family: 'flux3-klein', label: 'FLUX.3 Klein Edit', operations: { ...all } }] }
    const png = draw => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; draw(g); return c.toDataURL('image/png').split(',')[1] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/mask-capabilities') return { schema: 'studio.image-mask-capabilities/1', engine: 'on', kinds: { subject: { ok: true }, background: { ok: true }, object: { ok: true }, words: { ok: true }, sky: { ok: true } } }
      if (url === '/image/mask-job') {
        const body = opts.body || {}
        return { schema: 'studio.image-mask-job/1', owner_scope: body.owner_scope, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: body.mode }, state: 'done', prompt_id: 'p', empty: false,
          mask: { png_b64: png(g => g.fillRect(0, 0, 600, 200)), width: 600, height: 400, bbox: [0, 0, 600, 200], coverage_pct: 50 } }
      }
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = JSON.parse(JSON.stringify(opts.body || {})); S.w24e2.edit.push({ operation: b.operation, model: b.model, options: b.options, strength: b.strength })
        return { error: { code: 'w24e2_recorded', message: 'recorded' } }
      }
      return prev(url, opts)
    }
  }, WARN)
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a harbour at sunset')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
  if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  await P().click(q('[data-testid="fw-emode-generate"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
  await P().click(q('[data-testid="fw-sel-all"]'))
  const pickOp = async name => { await P().click(q(`[data-testid="fw-gen-op"] button:text-is("${name}")`)); await wait(([s, n]) => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => x.textContent === n); return b && b.getAttribute('aria-pressed') === 'true' }, [IM, name]) }
  const modelRow = () => P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-gen-model"]'); if (!r) return null; const sel = r.querySelector('select'); return { options: [...sel.options].map(o => o.value), labels: [...sel.options].map(o => o.textContent), value: sel.value, title: r.querySelector('.fw-pctl').title } }, IM)
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await new Promise(r => setTimeout(r, 300)) } return agentOnce(action, payload) }
  const edits = () => P().evaluate(() => window.__fake.w24e2.edit.slice())
  const settleJob = () => wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && (!g.job || g.job.state === 'failed') })

  // 1. Fill: FLUX.2 Klein stays in the list, marked, its reason in the tooltip; the default is the best measured model.
  await pickOp('Fill')
  const st = await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.operation === 'fill' && g.models && g.models.length === 3 ? g : null }).then(h => h.jsonValue())
  const fill = await modelRow()
  PL.step(fill && fill.options.join(',') === 'flux2-klein,qwen-image-2.1,flux3-klein' && fill.labels[0] === 'FLUX.2 Klein Edit †' && fill.labels[1] === 'Qwen-Image 2.1 Edit'
    && fill.value === 'qwen-image-2.1' && fill.title === `The edit model · FLUX.2 Klein Edit: ${WARN}` && st.models.join(',') === 'flux2-klein,qwen-image-2.1,flux3-klein'
    && st.model === 'qwen-image-2.1' && st.warnings && st.warnings['flux2-klein'] === `FLUX.2 Klein Edit: ${WARN}`,
  'W24Edit2 decision 4: a measured-bad model is offered, marked †, its reason in the tooltip and the agent state; the default is the best measured model ' + JSON.stringify({ fill, st: st && { model: st.model, models: st.models, warnings: st.warnings } }))
  // 2. Hermes asks Fill on FLUX.2 Klein: it runs (reaches /image/edit) and the answer carries the warning.
  const before = (await edits()).length
  const ack = await agent('generate_edit', { operation: 'fill', prompt: 'a red boat', model: 'flux2-klein' })
  await wait(n => window.__fake.w24e2.edit.length > n, before)
  await settleJob()
  const sent = (await edits()).slice(before)
  PL.step(ack && ack.ok === true && ack.applied && ack.applied.warning === `FLUX.2 Klein Edit: ${WARN}` && sent.length === 1 && sent[0].model.family === 'flux2-klein',
    'W24Edit2 decision 4: generate_edit Fill on FLUX.2 Klein runs and Hermes gets the measured reason as a warning, not a refusal ' + JSON.stringify({ ack, sent }))
  // 3. Hand: choose FLUX.2 Klein for Fill and run; it is sent.
  await P().selectOption(q('[data-testid="fw-gen-model"] select'), 'flux2-klein')
  await P().fill(q('[data-testid="fw-gen-prompt"]'), 'a red boat')
  const b2 = (await edits()).length
  await P().click(q('[data-testid="fw-gen-run"]'))
  await wait(n => window.__fake.w24e2.edit.length > n, b2)
  await settleJob()
  const hand = (await edits()).slice(b2)
  PL.step(hand.length === 1 && hand[0].model.family === 'flux2-klein' && hand[0].operation === 'fill',
    'W24Edit2 decision 4: the hand runs FLUX.2 Klein Fill when chosen ' + JSON.stringify(hand))
  // 4. A Sky mask: Restyle in it sends the Sky Replacement settings (Photoshop's dialog), a Restyle in the selection none.
  const m = await agent('set_develop_masks', { masks: [{ components: [{ kind: 'sky' }], local: { exposure: 0.01 } }] })
  await wait(() => { const ms = (window.__fake.bridge.state.develop || {}).masks; return ms && ms[0] && ms[0].components[0].status === 'found' })
  const b3 = (await edits()).length
  const a3 = await agent('generate_edit', { operation: 'restyle', prompt: 'a stormy violet evening sky', mask: 1, model: 'qwen-image-2.1' })
  await wait(n => window.__fake.w24e2.edit.length > n, b3)
  await settleJob()
  const a4 = await agent('generate_edit', { operation: 'restyle', prompt: 'a stormy violet evening sky', mask: 1, model: 'qwen-image-2.1', sky: { shift_edge: 0, lighting: 0, color: 0 } })
  await wait(n => window.__fake.w24e2.edit.length > n + 1, b3)
  await settleJob()
  const a5 = await agent('generate_edit', { operation: 'restyle', prompt: 'watercolour', mask: 'all', model: 'qwen-image-2.1' })
  await wait(n => window.__fake.w24e2.edit.length > n + 2, b3)
  await settleJob()
  const sky = (await edits()).slice(b3)
  PL.step(m && m.ok && a3 && a3.ok && a4 && a4.ok && a5 && a5.ok && sky.length === 3 && JSON.stringify(sky[0].options.sky) === '{}' && sky[0].strength === 0.7
    && JSON.stringify(sky[1].options.sky) === '{"shift_edge":0,"lighting":0,"color":0}' && !('sky' in sky[2].options),
  'W24Edit2 decision 1: Restyle in a Sky mask sends options.sky (defaults, or Hermes\' values), a whole-picture Restyle none ' + JSON.stringify(sky))
  await PL.shot('w24edit2-fill-1600')
}
