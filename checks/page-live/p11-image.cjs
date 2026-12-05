'use strict'
// Film Suite page-live section P11IMAGE (--only P11Image), lane p11-img: Replace defaults to 100 %
// (charter image, owner decision 1 changed: Replace at 70 % kept the old object). Same fake edit routes
// as P10IMAGE (the backend's capabilities and strength refusal). Proves the page default and the Hermes path.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const wait = (fn, arg, ms = 8000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => null)
  PL.frame = null; await PL.page.setViewportSize({ width: 256 + 1600, height: 1000 })
  await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
  await PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  // The fake edit routes (installed before Edit opens, so the capabilities read is this one).
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.p10 = { calls: [], refused: [], records: {} }
    const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
    const disc = (rgb) => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(300, 200, 60, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const op = (strength) => ({ available: true, strength })
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { fill: op(true), replace: op(true), remove: op(true), restyle: op(true), relight: op(false), outpaint: op(false) } },
      { family: 'flux2-klein', label: 'FLUX.2 Klein Edit', operations: { fill: op(false), replace: op(false), remove: op(false), restyle: op(false), relight: op(false), outpaint: op(false) } }] }
    const view = rec => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: rec.operation, state: 'done',
      variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: 'done', raw_state: 'published', result: 'available' })) })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (!url.startsWith('/image/edit') || url.startsWith('/image/edits/')) return prev(url, opts)
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = JSON.parse(JSON.stringify(opts.body || {}))
        // routes/image/edit_1.py + image_edit_contract.normalize_request: strength is a number 0..1
        if (b.strength !== undefined && b.strength !== null && (typeof b.strength !== 'number' || !(b.strength >= 0 && b.strength <= 1))) {
          S.p10.refused.push(b); const e = new Error('422: {"error":{"code":"invalid_edit_request","message":"Strength must be between 0 and 1"}}'); e.statusCode = 422; throw e
        }
        S.p10.calls.push(b)
        const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, operation: b.operation, seed: b.seed, jobs: Array.from({ length: b.variants }, () => 'imgjob_' + hex(16)) }
        S.p10.records[rec.id] = rec
        return view(rec)
      }
      const u = new URL(url, 'http://x'), rec = S.p10.records[u.searchParams.get('edit')]
      if (!rec) return prev(url, opts)
      if (u.pathname === '/image/edit/status') return view(rec)
      if (u.pathname === '/image/edit/result') return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: Number(u.searchParams.get('variant')), patch: { mime: 'image/png', png_b64: disc('0,200,0'), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } }
      return prev(url, opts)
    }
  })
  await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await PL.page.click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await PL.page.click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-emode-generate"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
  await PL.page.click(q('[data-testid="fw-sel-all"]'))
  await PL.page.fill(q('[data-testid="fw-gen-prompt"]'), 'a red boat')

  const gen = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).generative) || null)
  const row = () => PL.page.evaluate(s => {
    const r = document.querySelector(s + '[data-testid="fw-gen-strength"]')
    if (!r) return null
    const n = r.querySelector('[data-testid="fw-gen-strength-value"] input'), sl = r.querySelector('input[type="range"]')
    const h = r.getBoundingClientRect().height
    return { takes: r.dataset.takes, disabled: r.disabled, title: r.title, value: n ? n.value : null, invalid: n ? n.getAttribute('aria-invalid') : null, label: (r.querySelector('.fw-lbl') || {}).textContent, slider: sl ? sl.value : null, sliderOff: sl ? sl.matches(':disabled') : null, h: Math.round(h) }
  }, IM)
  const pickOp = async name => { await PL.page.click(q(`[data-testid="fw-gen-op"] button:text-is("${name}")`)); await wait(([s, n]) => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => x.textContent === n); return b && b.getAttribute('aria-pressed') === 'true' }, [IM, name]) }
  const pickModel = async fam => { await PL.page.selectOption(q('[data-testid="fw-gen-model"] select'), fam); await wait(([s, f]) => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.model === f }, [IM, fam]) }

  // 1. Owner decision 1 (changed): Replace defaults to 100 % like Photoshop Generative Fill; Restyle stays 70 %.
  const per = {}
  for (const name of ['Fill', 'Replace', 'Remove', 'Restyle']) { await pickOp(name); per[name] = await row() }
  PL.step(per.Replace && per.Replace.value === '100' && per.Replace.slider === '100' && per.Replace.takes === 'true' && !per.Replace.disabled
    && per.Fill && per.Fill.value === '100' && per.Remove && per.Remove.value === '100' && per.Restyle && per.Restyle.value === '70' && per.Restyle.slider === '70',
  'P11IMAGE Strength default: Replace 100 % (Fill 100, Remove 100, Restyle 70) ' + JSON.stringify(per))
  await pickOp('Replace')
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.operation === 'replace' && g.strength })
  const gs = await gen()
  PL.step(gs && gs.operation === 'replace' && gs.strength && gs.strength.value === 1 && gs.strength.takes === true,
    'P11IMAGE Hermes reads Replace strength 1 in state.develop.generative.strength ' + JSON.stringify(gs && gs.strength))

  // 2. Hermes generate_edit {replace} without strength: the request carries 1 (the 100 % graph), the layer no partial strength.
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
  const a1 = await agent('generate_edit', { operation: 'replace', prompt: 'a small red wooden fishing boat', target: 'the white boat' })
  await wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.length === 1 && g.layers[0].ready && !g.job })
  const body = await PL.page.evaluate(() => window.__fake.p10.calls[0] || null), g1 = await gen()
  PL.step(a1 && a1.ok && body && body.operation === 'replace' && (body.strength === 1 || body.strength === undefined) && body.options && body.options.target === 'the white boat'
    && g1 && g1.layers[0] && g1.layers[0].operation === 'replace' && g1.layers[0].strength === undefined,
  'P11IMAGE Hermes generate_edit {replace} without strength sends 100 %, the layer stores no partial strength ' + JSON.stringify({ ack: a1 && a1.ok, strength: body && body.strength, layer: g1 && g1.layers[0] }))
  await PL.shot('p11-image-replace-default')

  // 3. IMG-128 (p11-imgb): the FIRST marquee drag on a fresh stage lands where it was dragged. One pointer path
  // A -> B with no hover on the stage before it; the selection's bounds (Hermes state.edit.selection, Original px)
  // equal A..B, and History has exactly one new "Rectangle" row and no "Move selection".
  await PL.page.click(q('[data-ws="edit"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {})
  await PL.page.click(q('.fw-tool[data-tool="rect"]'))
  await wait(s => { const h = document.querySelector(s + '[data-testid="fw-edit-hit"]'); return h && h.dataset.tool === 'rect' }, IM)
  await PL.page.keyboard.press('Control+Shift+A')
  await PL.page.mouse.move(0, 0)
  const sel0 = await PL.page.evaluate(() => (((window.__fake.bridge.state || {}).edit || {}).selection) || null)
  const sx = await PL.page.evaluate(s => { const h = document.querySelector(s + '[data-testid="fw-edit-hit"]'); const r = h.getBoundingClientRect(); const g = h.dataset.geo.split(',').map(Number); return { left: r.left, top: r.top, gl: g[0], gt: g[1], k: g[2] } }, IM)
  const P = (x, y) => [sx.left + sx.gl + x * sx.k, sx.top + sx.gt + y * sx.k]
  const A = [150, 100], B = [330, 260]
  const rows0 = await PL.page.evaluate(() => ((window.__fake.bridge.state || {}).history || {}).rows || null)
  await PL.page.mouse.move(...P(...A), { steps: 1 })
  await PL.page.mouse.down()
  await PL.page.mouse.move(...P(...B), { steps: 6 })
  await PL.page.mouse.up()
  await wait(([a, b]) => { const e = ((window.__fake.bridge.state || {}).edit || {}).selection; return e && e.has && e.bounds && e.bounds.w === b[0] - a[0] }, [A, B])
  const sel1 = await PL.page.evaluate(() => (((window.__fake.bridge.state || {}).edit || {}).selection) || null)
  const b1 = sel1 && sel1.bounds
  PL.step(sx.k > 0 && b1 && b1.x === A[0] && b1.y === A[1] && b1.w === B[0] - A[0] && b1.h === B[1] - A[1] && sel1.area_px === (B[0] - A[0]) * (B[1] - A[1]),
    'P11IMAGE first marquee drag lands where dragged: bounds = A..B in picture px ' + JSON.stringify({ A, B, before: sel0 && sel0.bounds, after: b1, area: sel1 && sel1.area_px, rows0 }))
  // The bench's "offset first drag" (record c14532ed, bbox 590,310) was this: the same drag repeated starts
  // INSIDE the new selection, and the marquee in New mode moves the selection by the drag vector (Photoshop).
  const hist = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].map(r => r.textContent), IM)
  await PL.page.mouse.move(...P(...A), { steps: 1 })
  await PL.page.mouse.down()
  await PL.page.mouse.move(...P(...B), { steps: 6 })
  await PL.page.mouse.up()
  await wait(([a]) => { const e = ((window.__fake.bridge.state || {}).edit || {}).selection; return e && e.bounds && e.bounds.x !== a[0] }, [A])
  const sel2 = await PL.page.evaluate(() => (((window.__fake.bridge.state || {}).edit || {}).selection) || null)
  const b2 = sel2 && sel2.bounds
  PL.step(b2 && b2.x === A[0] + (B[0] - A[0]) && b2.y === A[1] + (B[1] - A[1]) && b2.w === b1.w && b2.h === Math.min(b1.h, 400 - b2.y) && (await hist()).slice(-2).join('|') === 'Rectangle|Move selection',
    'P11IMAGE the same drag repeated inside the selection moves it by the drag vector (the bench offset) ' + JSON.stringify({ after: b2, hist: (await hist()).slice(-3) }))
  PL.frame = null; PL.v2Mode = null
}
