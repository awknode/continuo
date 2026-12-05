'use strict'
// Film Suite page-live section W24Edit (--only W24Edit), lane w24-edit. Reference: a design study.
// IMG-009 (the Edit matrix): Photoshop gives each generative operation its own model picker and leaves out a model
// that cannot do it (PS-GE); Invoke refuses before enqueue with the reason (INV-614). The fake
// /image/edit/capabilities answers like the backend after the matrix: FLUX.2 Klein cannot Remove (reason from the
// matrix). Proves: the Model list of Remove has no FLUX.2 Klein and its tooltip names the reason, the list of Fill
// still has it, the published state lists the operation's models, and Hermes' generate_edit {operation: remove,
// model: flux2-klein} is refused with the same reason and never reaches /image/edit. Red on 306caf0a.
// Item 1 (maintainer review): the Replace panel has no hint line and no Room for reflection (W23Img step 6 too).
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const WHY = 'Edit render matrix: a faint trace of the removed object stays'
  PL.frame = null
  await P().setViewportSize({ width: 256 + 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  await P().evaluate(why => {
    const S = window.__fake
    S.w24edit = { edit: [] }  // Changed by w24-edit2: own key (w24-models' shared fake reads S.w24 = {live, missing})
    const op = (available, extra = {}) => ({ available, ...extra })
    const all = { fill: op(true), replace: op(true), remove: op(true), restyle: op(true), relight: op(true), outpaint: op(true) }
    // routes/image/edit_1.py capabilities after the matrix: FLUX.2 Klein Remove refused with its measured reason
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { ...all } },
      { family: 'flux3-klein', label: 'FLUX.3 Klein Edit', operations: { ...all } },
      { family: 'flux2-klein', label: 'FLUX.2 Klein Edit', operations: { ...all, remove: op(false, { reason: why }) } }] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = JSON.parse(JSON.stringify(opts.body || {})); S.w24edit.edit.push(b)
        // image_edit_contract.normalize_request: an unavailable cell is refused with its reason
        if (b.operation === 'remove' && b.model && b.model.family === 'flux2-klein') { const e = new Error('422: {"error":{"code":"edit_not_available","message":"Remove is not available for FLUX.2 Klein Edit: ' + why + '"}}'); e.statusCode = 422; throw e }
        return { error: { code: 'w24_recorded', message: 'recorded' } }
      }
      return prev(url, opts)
    }
  }, WHY)
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
  if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  await P().click(q('[data-testid="fw-emode-generate"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
  await P().click(q('[data-testid="fw-sel-all"]'))
  const pickOp = async name => { await P().click(q(`[data-testid="fw-gen-op"] button:text-is("${name}")`)); await wait(([s, n]) => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => x.textContent === n); return b && b.getAttribute('aria-pressed') === 'true' }, [IM, name]) }
  const modelRow = () => P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-gen-model"]'); if (!r) return null; const sel = r.querySelector('select'); return { options: [...sel.options].map(o => o.value), value: sel.value, title: r.querySelector('.fw-pctl').title, off: r.dataset.off || null } }, IM)
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await new Promise(r => setTimeout(r, 300)) } return agentOnce(action, payload) }

  // 1. Fill: all three models; the artist picks FLUX.2 Klein.
  await pickOp('Fill')
  const fill = await modelRow()
  await P().selectOption(q('[data-testid="fw-gen-model"] select'), 'flux2-klein')
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.model === 'flux2-klein' })
  // 2. Remove: FLUX.2 Klein is not in the list; the tooltip names why; the published state lists Remove's models.
  await pickOp('Remove')
  const st = await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.operation === 'remove' ? g : null }).then(h => h.jsonValue())
  const remove = await modelRow()
  PL.step(fill && fill.options.join(',') === 'qwen-image-2.1,flux3-klein,flux2-klein' && !fill.off && remove && remove.options.join(',') === 'qwen-image-2.1,flux3-klein' && remove.value === 'qwen-image-2.1'
    && remove.title === `The edit model · FLUX.2 Klein Edit: ${WHY}` && remove.off === '1' && st.models.join(',') === 'qwen-image-2.1,flux3-klein' && st.model === 'qwen-image-2.1',
  'W24Edit IMG-009: the Model list follows the operation (Photoshop per-operation picker): Remove leaves out FLUX.2 Klein, the tooltip names the matrix reason, the agent state lists the same models ' + JSON.stringify({ fill, remove, st: st && { model: st.model, models: st.models } }))
  // 3. Back to Fill: the artist's pick comes back.
  await pickOp('Fill')
  const back = await modelRow()
  PL.step(back && back.value === 'flux2-klein', 'W24Edit IMG-009: the artist\'s model pick comes back with an operation it runs ' + JSON.stringify(back))
  // 4. Hermes asks Remove on FLUX.2 Klein: refused with the same reason, nothing reaches /image/edit.
  const before = await P().evaluate(() => window.__fake.w24edit.edit.length)
  const ack = await agent('generate_edit', { operation: 'remove', model: 'flux2-klein' })
  const after = await P().evaluate(() => window.__fake.w24edit.edit.length)
  PL.step(ack && ack.ok === false && ack.message === `FLUX.2 Klein Edit: ${WHY}` && after === before,
    'W24Edit IMG-009: generate_edit Remove on FLUX.2 Klein is refused with the matrix reason before any submit ' + JSON.stringify({ ack, before, after }))
  // 5. Item 1: the Replace panel is quiet (no hint line, no Room for reflection) and the agent state carries neither.
  await pickOp('Replace')
  await P().fill(q('[data-testid="fw-gen-target"]'), 'the disc')
  await P().fill(q('[data-testid="fw-gen-prompt"]'), 'a tiny red boat')
  const rst = await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.operation === 'replace' ? g : null }).then(h => h.jsonValue())
  const panel = await P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-gen"]'); return { hint: Boolean(r.querySelector('[data-testid="fw-gen-size-hint"]')), refl: Boolean(r.querySelector('[data-testid="fw-gen-reflection"]')), p: [...r.querySelectorAll('p')].map(x => x.textContent) } }, IM)
  PL.step(!panel.hint && !panel.refl && panel.p.length === 0 && !('hint' in rst) && !('reflection' in rst),
    'W24Edit item 1: Replace shows no hint line and no Room for reflection; the agent state has neither key ' + JSON.stringify({ panel, keys: Object.keys(rst) }))
  await PL.shot('w24edit-replace-1600')
}
