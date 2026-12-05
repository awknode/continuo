'use strict'
// Film Suite page-live section P13BIMAGE (--only P13bImage), lane p13b-img item 3: a Hermes Replace reaches its layer
// on a picture that carries an older Replace layer the backend no longer knows. Bench (install of 9d818dfa, Harbour
// copy, live107-kf0 with two stored Replace layers from another home): generate_edit {replace} was acknowledged
// started:true, no POST /image/edit was sent, the job showed "The edit is unknown" (404 edit_unknown of
// routes/image/edit_1.py image_edit_result for the old layer). The stored layer has no result here, so it draws
// nothing (layers.js drawsNow) and is no input below the new edit; the page sends the edit from the Original.
// Reference: the page's own Generate (use-image-generative.js run), the same path for the hand and Hermes (charter F12).
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const wait = (fn, arg, ms = 8000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => null)
  const picture = () => PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#eee'; g.beginPath(); g.arc(300, 200, 60, 0, Math.PI * 2); g.fill()
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  // The edit routes as routes/image/edit_1.py: an unknown edit id answers 404 edit_unknown on status and result.
  const routes = () => PL.page.evaluate(() => {
    const S = window.__fake
    S.p13b = S.p13b || { calls: [], records: {} }
    const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
    const disc = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = 'rgb(200,30,30)'; g.beginPath(); g.arc(300, 200, 60, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const op = strength => ({ available: true, strength })
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { fill: op(true), replace: op(true), remove: op(true), restyle: op(true), relight: op(false), outpaint: op(false) } }] }
    const view = rec => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: rec.operation, state: 'done',
      variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: 'done', raw_state: 'published', result: 'available' })) })
    // as the desktop's IPC delivers it to a plugin (bench): the HTTP status only in the text, no statusCode
    const unknown = () => { throw new Error(`Error invoking remote method 'hermes:api': Error: 404: {"error":{"code":"edit_unknown","message":"The edit is unknown"}}`) }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (!url.startsWith('/image/edit') || url.startsWith('/image/edits/')) return prev(url, opts)
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = JSON.parse(JSON.stringify(opts.body || {}))
        S.p13b.calls.push(b)
        const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, operation: b.operation, seed: b.seed, jobs: Array.from({ length: b.variants }, () => 'imgjob_' + hex(16)), base: Boolean(b.base) }
        S.p13b.records[rec.id] = rec
        return view(rec)
      }
      const u = new URL(url, 'http://x'), rec = S.p13b.records[u.searchParams.get('edit')]
      if (u.pathname === '/image/edit/status') return rec ? view(rec) : unknown()
      if (u.pathname === '/image/edit/result') return rec ? { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: Number(u.searchParams.get('variant')), patch: { mime: 'image/png', png_b64: disc(), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } } : unknown()
      return prev(url, opts)
    }
  })
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    let ack = null
    for (let tries = 0; tries < 3; tries += 1) {
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      ack = null
      for (let i = 0; i < 200 && !ack; i += 1) { if (B.acks[id]) ack = B.acks[id]; else await new Promise(r => setTimeout(r, 50)) }
      if (!ack || ack.reason_code !== 'image_state_conflict') return ack
      await new Promise(r => setTimeout(r, 150))
    }
    return ack
  }, [action, payload])
  const gen = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).generative) || null)
  const openEdit = async () => {
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await picture(); await routes()
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a harbour at dusk')
    await PL.page.click(q('[data-testid="fim-generate"]'))
    await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
    await PL.page.click(q('[data-ws="edit"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {})
    await PL.page.click(q('[data-testid="fw-emode-generate"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
  }
  PL.frame = null; await PL.page.setViewportSize({ width: 256 + 1600, height: 1000 })
  await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await openEdit()

  // 0. The old Replace layer: one Hermes Replace on this install (stored with the picture in /image/edits).
  await PL.page.click(q('[data-testid="fw-sel-all"]'))
  const a0 = await agent('generate_edit', { operation: 'replace', prompt: 'a small red wooden fishing boat', target: 'the white boat', seed: 111 })
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.length === 1 && g.layers[0].ready && !g.job })
  await wait(() => Object.values(window.__fake.edits || {}).some(sc => Object.values(sc).some(e => e && JSON.stringify(e).includes('imgedit_'))))
  const g0 = await gen()

  // The picture reopens on another install: the stored layer stays, the backend holds no record of its edit.
  PL.savedEdits = await PL.page.evaluate(() => JSON.parse(JSON.stringify(window.__fake.edits || {})))
  await PL.install('full')
  await openEdit()
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.length === 1 })
  await PL.page.click(q('[data-testid="fw-sel-all"]'))
  await wait(() => Boolean(((window.__fake.bridge.state || {}).edit || {}).selection && window.__fake.bridge.state.edit.selection.has))
  const g1 = await gen()

  // 1. Hermes Replace on that picture: the POST is sent, the layer becomes ready, the job ends (no failure text).
  const a1 = await agent('generate_edit', { operation: 'replace', prompt: 'a small red wooden fishing boat', target: 'the white boat', model: 'qwen-image-2.1', seed: 111 })
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.length === 2 && g.layers[1].ready && !g.job }, null, 15000)
  const g2 = await gen()
  const calls = await PL.page.evaluate(() => window.__fake.p13b.calls.map(b => ({ operation: b.operation, seed: b.seed, base: Boolean(b.base), target: b.options && b.options.target })))
  const top = g2 && g2.layers[1]
  PL.step(a0 && a0.ok && g0 && g0.layers.length === 1 && g1 && g1.layers.length === 1 && g1.layers[0].ready === false
    && a1 && a1.ok && calls.length === 1 && calls[0].operation === 'replace' && calls[0].seed === 111 && calls[0].base === false && calls[0].target === 'the white boat'
    && g2 && !g2.job && top && top.ready === true && top.operation === 'replace' && top.stale === false,
  'P13BIMAGE Hermes Replace on a picture with an unknown older Replace layer is sent and ends as a ready layer ' + JSON.stringify({ a0: a0 && a0.ok, before: g1 && g1.layers, a1: a1 && { ok: a1.ok, applied: a1.applied, reason: a1.reason_code }, calls, job: g2 && g2.job, layers: g2 && g2.layers }))

  // 2. Fresh picture (no older layer): the same Hermes Replace is sent once and ends ready.
  await PL.page.evaluate(() => { window.__fake.edits = {} })
  PL.savedEdits = null
  await PL.install('full')
  await openEdit()
  await PL.page.click(q('[data-testid="fw-sel-all"]'))
  const a2 = await agent('generate_edit', { operation: 'replace', prompt: 'a small red wooden fishing boat', target: 'the white boat', model: 'qwen-image-2.1', seed: 7 })
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.length === 1 && g.layers[0].ready && !g.job }, null, 15000)
  const g3 = await gen()
  const calls3 = await PL.page.evaluate(() => window.__fake.p13b.calls.map(b => ({ operation: b.operation, seed: b.seed })))
  PL.step(a2 && a2.ok && calls3.length === 1 && calls3[0].seed === 7 && g3 && !g3.job && g3.layers.length === 1 && g3.layers[0].ready === true,
    'P13BIMAGE Hermes Replace on a fresh picture is sent once and ends as a ready layer ' + JSON.stringify({ a2: a2 && a2.ok, calls3, job: g3 && g3.job, layers: g3 && g3.layers }))
  await PL.shot('p13b-image-hermes-replace')
}
