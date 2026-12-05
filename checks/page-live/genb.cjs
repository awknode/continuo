'use strict'
// Film Suite page-live section GENB (its own shard, --only GenB): Edit > Generative, lane generative.
// Item 1 - Remove background as a layer mask (Photoshop Remove Background): one action, the subject
// mask from a fake /image/mask-job (mode background, like BiRefNet's answer), a layer that is only a
// mask, transparency over a checkerboard, Invert / Feather / Density, hide / delete, Accept as version
// sends a PNG whose alpha equals the mask (decoded in Node with pngjs), the agent path equals the UI.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  const path = require('path')
  const { PNG } = require(path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
  await PL.page.setViewportSize({ width: 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  await PL.page.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const settle = (fn, arg, ms = 6000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const gen = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).generative) || null)
  const lastRow = () => PL.page.evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].pop(); return r ? r.textContent : '' }, IM)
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
  // The shown picture: the develop canvas (with its alpha) at picture size.
  const shown = (pts) => PL.page.evaluate(([s, pts]) => {
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), box = document.querySelector(s + '[data-testid="image-result"]')
    const img = box && box.querySelector('img')
    const out = { on: dev ? dev.dataset.on : null, cutout: box ? box.classList.contains('is-cutout') : null, imgHidden: img ? getComputedStyle(img).visibility === 'hidden' : null, bg: box ? getComputedStyle(box).backgroundImage.slice(0, 15) : '' }
    if (!dev || !dev.width || dev.dataset.on !== 'true') return out
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400)
    out.px = pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data])
    return out
  }, [IM, pts])
  // The fake subject mask: the red disc (centre 300,200, radius 100) white, the rest black; mode background like the route.
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.cut = { calls: [], mode: 'ok' }
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    const mask = c.toDataURL('image/png').split(',')[1]
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/mask-job' && b.mode === 'background' && S.cut.mode !== 'pass') {
        S.cut.calls.push(JSON.parse(JSON.stringify(b)))
        if (S.cut.mode === 'empty') return { schema: 'studio.image-mask-job/1', owner_scope: b.owner_scope, state: 'done', empty: true, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: 'background' } }
        return { schema: 'studio.image-mask-job/1', owner_scope: b.owner_scope, state: 'done', empty: false, prompt_id: 'p-cut', picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: 'background' }, mask: { png_b64: mask, width: 600, height: 400, bbox: [200, 100, 200, 200], coverage_pct: 13.1 } }
      }
      return prev(url, opts)
    }
  })
  // Item 2 fake /image/edit: records every request; the result is a 60 px disc (variant 0 green, 1 blue).
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.ed = { calls: [], records: {} }
    const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
    const disc = (rgb, cx, cy, r) => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const view = (rec, state) => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: rec.operation, state,
      variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: state === 'done' ? 'done' : 'running', raw_state: state === 'done' ? 'published' : 'running', result: state === 'done' ? 'available' : 'pending' })) })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (!url.startsWith('/image/edit') || url.startsWith('/image/edits/')) return prev(url, opts) // /image/edits/* is the kept-edits route (lane img-persist)
      const E = S.ed
      if (url.startsWith('/image/edit/capabilities')) { const ops = { fill: { available: true }, replace: { available: true }, remove: { available: true }, restyle: { available: true }, outpaint: { available: true }, relight: { available: true } }; return { schema: 'studio.image-edit-capabilities/1', families: [{ family: 'qwen-image-2.1', label: 'Qwen-Image Edit', operations: ops }] } }
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = opts.body || {}; E.calls.push(JSON.parse(JSON.stringify(b)))
        const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, operation: b.operation, n: b.variants, seed: b.seed, polls: 0 }
        rec.jobs = Array.from({ length: rec.n }, () => 'imgjob_' + hex(16)); E.records[rec.id] = rec
        return view(rec, 'running')
      }
      const u = new URL(url, 'http://x'), rec = E.records[u.searchParams.get('edit')]
      if (!rec) return prev(url, opts)
      if (u.pathname === '/image/edit/status') { rec.polls += 1; return view(rec, rec.polls < 2 ? 'running' : 'done') }
      if (u.pathname === '/image/edit/result') { const v = Number(u.searchParams.get('variant')); return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: v, patch: { mime: 'image/png', png_b64: disc(v === 0 ? '0,200,0' : '0,0,160', 300, 200, 60), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } } }
      return prev(url, opts)
    }
  })
  await PL.page.click(q('[data-testid="fw-emode-generate"]')); await PL.page.waitForTimeout(200)
  const b0 = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-gen-cutout"]'); const r = b && b.getBoundingClientRect(); return b ? { dis: b.disabled, t: b.textContent, title: b.title, h: Math.round(r.height) } : null }, IM)
  PL.step(Boolean(b0) && b0.dis === false && b0.t === 'Remove background' && b0.h >= 24, 'GENB Remove background is one button in Generative (Quick), live without a selection, >= 24 px ' + JSON.stringify(b0))
  await PL.page.click(q('[data-testid="fw-gen-cutout"]'))
  await settle(s => { const l = document.querySelector(s + '[data-testid="fw-gen-layer"][data-op="cutout"]'); return l && l.dataset.ready === 'true' }, IM)
  await settle(s => { const d = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); return d && d.dataset.on === 'true' }, IM)
  await PL.page.waitForTimeout(300)
  const p1 = await shown([[300, 200], [40, 40], [560, 360]])
  const row1 = await lastRow(), st1 = await gen()
  const lay = st1 && st1.layers.find(l => l.operation === 'remove_background')
  const call = await PL.page.evaluate(() => window.__fake.cut.calls[0] || null)
  PL.step(Boolean(call) && call.mode === 'background' && /^imgjob_/.test(call.picture.image_producer_job_id) && p1.cutout === true && p1.imgHidden === true && p1.bg.startsWith('linear-gradient') && p1.px && p1.px[0][3] === 255 && p1.px[0][0] > 150 && p1.px[1][3] === 0 && p1.px[2][3] === 0
    && row1 === 'Remove background' && lay && lay.on && lay.ready && lay.mask.invert === false && lay.mask.feather === 0 && lay.mask.density === 100,
    'GENB Remove background asks the mask job (mode background) and adds a layer mask: subject alpha 255, background alpha 0 over a checkerboard, the Original hidden, one History row ' + JSON.stringify({ call: call && call.mode, p1, row1, lay }))
  await PL.shot('genb-cutout')
  const thumb = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-gen-layer"][data-op="cutout"] [data-testid="fw-gen-layer-thumb"]'); const n = document.querySelector(s + '[data-testid="fw-gen-layer"][data-op="cutout"] .fw-gen-name'); return { thumb: t ? t.dataset.thumb : null, name: n ? n.textContent : '', rows: [...document.querySelectorAll(s + '[data-testid="fw-gen-mask"] .fw-lbl')].map(x => x.textContent).join(),
    // Geometry: every mask control stays inside the layer row (no overflow), controls >= 24 px, text >= 12 px.
    out: [...document.querySelectorAll(s + '[data-testid="fw-gen-mask"] .fw-num, ' + s + '[data-testid="fw-gen-mask"] .fw-btn, ' + s + '[data-testid="fw-gen-mask"] .fw-slider')].filter(e => { const r = e.getBoundingClientRect(), p = e.closest('[data-testid="fw-gen-layer"]').getBoundingClientRect(); return r.right > p.right + 0.5 || r.left < p.left - 0.5 }).length,
    small: [...document.querySelectorAll(s + '[data-testid="fw-gen-mask"] .fw-num, ' + s + '[data-testid="fw-gen-mask"] .fw-btn')].filter(e => e.getBoundingClientRect().height < 24).length,
    font: Math.min(...[...document.querySelectorAll(s + '[data-testid="fw-gen-mask"] .fw-lbl, ' + s + '[data-testid="fw-gen-mask"] input')].map(e => parseFloat(getComputedStyle(e).fontSize))) } }, IM)
  PL.step(thumb.thumb === 'true' && thumb.name === 'Background removed' && thumb.rows === 'Mask,Density,Feather' && thumb.out === 0 && thumb.small === 0 && thumb.font >= __typeFloor, 'GENB the layer row shows its mask thumbnail, "Background removed" and the mask rows Invert, Density, Feather, all inside the row (>= 24 px controls, >= 12 px text) ' + JSON.stringify(thumb))
  // Invert: the background shows, the subject hides.
  await PL.page.click(q('[data-testid="fw-gen-mask-invert"]')); await PL.page.waitForTimeout(400)
  const p2 = await shown([[300, 200], [40, 40]]), row2 = await lastRow()
  // Density 40 %: the hidden part keeps 60 % (alpha 153).
  await PL.page.click(q('[data-testid="fw-gen-mask-invert"]')); await PL.page.waitForTimeout(200)
  await PL.page.fill(q('[data-testid="fw-gen-mask-density-n"] input'), '40'); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(400)
  const p3 = await shown([[300, 200], [40, 40]])
  PL.step(p2.px && p2.px[0][3] === 0 && p2.px[1][3] === 255 && row2 === 'Invert layer mask' && p3.px && p3.px[0][3] === 255 && Math.abs(p3.px[1][3] - 153) <= 1,
    'GENB Invert swaps shown and hidden; Density 40 % leaves the hidden background at 60 % (alpha 153) ' + JSON.stringify({ p2: p2.px, row2, p3: p3.px }))
  // Feather 20 px (agent): the edge softens (a pixel on the rim is half), the centre stays.
  const a1 = await agent('set_layer_mask', { layer: lay.id, feather: 20, density: 100 })
  await PL.page.waitForTimeout(400)
  const p4 = await shown([[400, 200], [300, 200], [460, 200]]), st4 = await gen()
  const l4 = st4.layers.find(l => l.id === lay.id)
  PL.step(a1 && a1.ok && a1.applied.mask.feather === 20 && l4.mask.feather === 20 && l4.mask.density === 100 && p4.px && p4.px[0][3] > 60 && p4.px[0][3] < 200 && p4.px[1][3] === 255 && p4.px[2][3] === 0,
    'GENB agent set_layer_mask feather 20 softens the edge (rim alpha between) and equals the UI state ' + JSON.stringify({ a1, rim: p4.px }))
  await agent('set_layer_mask', { layer: lay.id, feather: 0 }); await PL.page.waitForTimeout(300)
  // Accept as version: the PNG sent keeps alpha, equal to the mask.
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.compose = { calls: [] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url !== '/image/compose') return prev(url, opts)
      const b = opts.body || {}
      S.compose.calls.push({ png_b64: b.png_b64, recipe: b.recipe, kind: b.kind })
      const id = 'imgjob_c' + Array.from(crypto.getRandomValues(new Uint8Array(15)), x => x.toString(16).padStart(2, '0')).join('')
      S.runs[id] = { prompt: 'a red apple on grey', seed: 1, render_spec: null, polls: 9, hue: 0 }
      S.composed = S.composed || {}; S.composed[id] = b.png_b64
      return { schema: 'studio.image-compose-operation/1', kind: 'image_compose_status', owner_scope: b.owner_scope, operation_id: b.operation_id, image_producer_job_id: id, state: 'published', source: b.source, compose_kind: b.kind, width: 600, height: 400, picture_sha256: b.sha256, error: null }
    }
    const prevPic = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/projects/image-producer/picture' && S.composed && S.composed[b.image_producer_job_id]) return { mime_type: 'image/png', width: 600, height: 400, data_base64: S.composed[b.image_producer_job_id] }
      return prevPic(url, opts)
    }
  })
  await PL.page.click(q('[data-testid="fw-dock-tab-layers"]')).catch(() => {})
  const acc = await agent('accept_edit', { name: 'Cut out' })
  await settle(() => window.__fake.compose.calls.length === 1, null, 8000)
  const sent = await PL.page.evaluate(() => window.__fake.compose.calls[0] || null)
  let alpha = null
  if (sent) {
    const png = PNG.sync.read(Buffer.from(sent.png_b64, 'base64'))
    const at = (x, y) => png.data[(y * png.width + x) * 4 + 3]
    let wrong = 0, n = 0
    for (let y = 0; y < png.height; y += 4) for (let x = 0; x < png.width; x += 4) { const d = Math.hypot(x + 0.5 - 300, y + 0.5 - 200); if (Math.abs(d - 100) < 2) continue; n++; if (at(x, y) !== (d < 100 ? 255 : 0)) wrong++ }
    alpha = { w: png.width, h: png.height, colorType: png.colorType, alphaFlag: png.alpha, centre: at(300, 200), corner: at(5, 5), wrong, n, recipe: sent.recipe }
  }
  PL.step(acc && acc.ok && alpha && alpha.w === 600 && alpha.h === 400 && alpha.colorType === 6 && alpha.centre === 255 && alpha.corner === 0 && alpha.wrong === 0 && alpha.recipe.layers[0].cutout && alpha.recipe.layers[0].density === 100,
    'GENB Accept as version sends a PNG with an alpha channel (colour type 6) whose alpha equals the mask at every sampled pixel off the rim ' + JSON.stringify({ acc: acc && acc.ok, alpha }))
  // Back on the Original's document: undo the accept's switch is not needed; the agent path from scratch.
  await settle(s => !document.querySelector(s + '[data-testid="fw-gen-layer"][data-op="cutout"]'), IM, 6000)
  const a2 = await agent('remove_background', {})
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.operation === 'remove_background' && l.ready) }, null, 8000)
  const st5 = await gen(), l5 = st5 && st5.layers.find(l => l.operation === 'remove_background')
  const a3 = await agent('remove_background', {})
  // Hide and delete like any layer (set_edit_layer), one History row each.
  await agent('set_edit_layer', { layer: l5.id, on: false }); await PL.page.waitForTimeout(300)
  const p6 = await shown([[40, 40]])
  await agent('set_edit_layer', { layer: l5.id, delete: true }); await PL.page.waitForTimeout(300)
  const st7 = await gen()
  PL.step(a2 && a2.ok && l5 && l5.ready && l5.mask.feather === 0 && a3 && !a3.ok && /already removed/.test(a3.message) && p6.cutout === false && !(st7 && st7.layers.some(l => l.operation === 'remove_background')),
    'GENB agent remove_background adds the same layer mask as the button; a second one is refused; hide shows the Original again, delete removes it ' + JSON.stringify({ a2: a2 && a2.ok, l5, a3: a3 && a3.message, p6, left: st7 && st7.layers.length }))
  // No subject: one alert, no layer.
  await PL.page.evaluate(() => { window.__fake.cut.mode = 'empty' })
  await PL.page.click(q('[data-testid="fw-emode-generate"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-gen-cutout"]'))
  await settle(s => { const j = document.querySelector(s + '[data-testid="fw-gen-job"]'); return j && j.dataset.state === 'failed' }, IM)
  const f = await PL.page.evaluate(s => { const j = document.querySelector(s + '[data-testid="fw-gen-job"]'); return { state: j && j.dataset.state, text: j && j.textContent, layers: document.querySelectorAll(s + '[data-testid="fw-gen-layer"][data-op="cutout"]').length } }, IM)
  await PL.page.click(q('[data-testid="fw-gen-job-close"]')).catch(() => {})
  await PL.page.evaluate(() => { window.__fake.cut.mode = 'pass' })
  PL.step(f.state === 'failed' && /No subject/.test(f.text) && f.layers === 0, 'GENB no subject found: one alert, no layer ' + JSON.stringify(f))

  // ---- Item 2: stale marker and Regenerate (Lightroom "Update AI edits") ----
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const genLayer = async (prompt, n) => {
    await PL.page.click(q('[data-testid="fw-sel-all"]')); await PL.page.waitForTimeout(80)
    await PL.page.fill(q('[data-testid="fw-gen-prompt"]'), prompt)
    await PL.page.click(q('[data-testid="fw-gen-run"]'))
    await settle(([s, n]) => document.querySelectorAll(s + '[data-testid="fw-gen-layer"][data-ready="true"]').length === n && !document.querySelector(s + '[data-testid="fw-gen-job"]'), [IM, n], 12000)
  }
  const rowsOf = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-gen-layer"]')].map(l => { const b = l.querySelector('[data-testid="fw-gen-layer-regen"]'); const r = b && b.getBoundingClientRect(); return { id: Number(l.dataset.layer), stale: l.dataset.stale, regen: b ? { title: b.title, label: b.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), inRow: r.right <= l.getBoundingClientRect().right + 0.5 } : null } }), IM)
  const baseAt = b => { if (!b || !b.base) return null; const png = PNG.sync.read(Buffer.from(b.base.png_b64, 'base64')); const at = (x, y) => [...png.data.slice((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)]; return { w: png.width, h: png.height, centre: at(300, 200), ring: at(380, 200), corner: at(40, 40) } }
  await genLayer('a green apple', 1)
  await genLayer('a hat', 2)
  const cc1 = await PL.page.evaluate(() => window.__fake.ed.calls.slice(0, 2))
  const sx0 = await gen(), rr0 = await rowsOf(), base1 = baseAt(cc1[1])
  PL.step(cc1.length === 2 && !cc1[0].base && base1 && base1.w === 600 && base1.centre[1] > 150 && base1.centre[0] < 60 && base1.centre[3] === 255 && base1.ring[0] > 150 && base1.ring[1] < 60 && base1.corner[3] === 0 && rr0.every(r => r.stale === 'false' && !r.regen) && sx0.layers.every(l => l.stale === false),
    'GENB a layer is generated from the pixels below it: the second edit sends the Original with layer 1 drawn in as its base (centre layer 1 green; outside it the Original as it is: the accepted cut-out, red ring, transparent corner); no layer is stale ' + JSON.stringify({ base1, rr0 }))
  // Hide the layer below: the upper layer is stale (icon + tooltip naming the action); show it again: fresh.
  await PL.page.click(q('[data-testid="fw-gen-layer"][data-layer="1"] [data-testid="fw-gen-layer-eye"]'))
  await settle(s => { const l = document.querySelector(s + '[data-testid="fw-gen-layer"][data-layer="2"]'); return l && l.dataset.stale === 'true' }, IM)
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.id === 2 && l.stale === true) }, null)
  const rr1 = await rowsOf(), sx1 = await gen()
  await PL.shot('genb-stale')
  const L2 = rr1.find(r => r.id === 2), L1 = rr1.find(r => r.id === 1)
  await PL.page.click(q('[data-testid="fw-gen-layer"][data-layer="1"] [data-testid="fw-gen-layer-eye"]'))
  await settle(s => { const l = document.querySelector(s + '[data-testid="fw-gen-layer"][data-layer="2"]'); return l && l.dataset.stale === 'false' }, IM)
  const rr2 = await rowsOf()
  PL.step(L2 && L2.stale === 'true' && L2.regen && L2.regen.title === 'Source changed \u2013 Regenerate' && L2.regen.label === 'Regenerate Fill \u201ca hat\u201d' && L2.regen.w >= 24 && L2.regen.h >= 24 && L2.regen.inRow && L1.stale === 'false' && !L1.regen
    && Boolean(sx1 && sx1.layers.some(l => l.id === 2 && l.stale === true)) && rr2.every(r => r.stale === 'false' && !r.regen),
    'GENB hiding the layer below marks the upper layer stale (Regenerate icon, tooltip "Source changed \u2013 Regenerate", >= 24 px, in the row); showing it again clears it ' + JSON.stringify({ L1, L2, rr2, agentLayers: sx1 && sx1.layers.map(l => [l.id, l.stale]) }))
  // Agent: hide layer 1, regenerate_layer 2 -> same operation, prompt, seed, variants, model and selection, from what lies below now (no layer -> no base).
  await agent('set_edit_layer', { layer: 1, on: false })
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.id === 2 && l.stale) }, null)
  const editBefore = await PL.page.evaluate(() => { const g = window.__fake.bridge.state.develop.generative; return g.layers.length })
  const aa4 = await agent('regenerate_layer', { layer: 2 })
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return window.__fake.ed.calls.length === 3 && g && !g.job && g.layers.some(l => l.id === 2 && l.stale === false && l.ready) }, null, 12000)
  const cc3 = await PL.page.evaluate(() => window.__fake.ed.calls[2] || null), sx3 = await gen(), rw3 = await lastRow()
  const same = (a, b) => a && b && a.operation === b.operation && a.prompt === b.prompt && a.seed === b.seed && a.variants === b.variants && (a.model || {}).family === (b.model || {}).family && a.mask.sha256 === b.mask.sha256
  PL.step(aa4 && aa4.ok && same(cc3, cc1[1]) && !cc3.base && sx3 && sx3.layers.length === editBefore && sx3.layers.some(l => l.id === 2 && l.stale === false) && rw3 === 'Regenerate Fill \u201ca hat\u201d',
    'GENB agent regenerate_layer re-runs the stored edit (same operation, prompt, seed, variants, model, selection sha256) into the same layer, from the pixels below now; one History row ' + JSON.stringify({ aa4: aa4 && aa4.ok, cc3: cc3 && { op: cc3.operation, prompt: cc3.prompt, seed: cc3.seed, base: Boolean(cc3.base) }, rw3 }))
  await agent('edit_undo', {})
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.id === 2 && l.stale === true) }, null)
  const uu1 = await gen()
  await agent('edit_redo', {})
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.id === 2 && l.stale === false) }, null)
  const uu2 = await gen()
  // UI: show layer 1 -> layer 2 is stale again; the row's Regenerate sends the same request as the agent, with layer 1 as base.
  await PL.page.click(q('[data-testid="fw-gen-layer"][data-layer="1"] [data-testid="fw-gen-layer-eye"]'))
  await settle(s => { const l = document.querySelector(s + '[data-testid="fw-gen-layer"][data-layer="2"]'); return l && l.dataset.stale === 'true' }, IM)
  await PL.page.click(q('[data-testid="fw-gen-layer"][data-layer="2"] [data-testid="fw-gen-layer-regen"]'))
  await settle(s => window.__fake.ed.calls.length === 4 && !document.querySelector(s + '[data-testid="fw-gen-job"]') && document.querySelector(s + '[data-testid="fw-gen-layer"][data-layer="2"]').dataset.stale === 'false', IM, 12000)
  const cc4 = await PL.page.evaluate(() => window.__fake.ed.calls[3] || null), rr4 = await rowsOf(), base4 = baseAt(cc4)
  // w45-s9 item 1: the agent's regenerate_layer names its bridge action on the submit; the row's Regenerate click and
  // the artist's own edits send none.
  const brRg = await PL.page.evaluate(() => { const B = window.__fake.bridge, c = window.__fake.ed.calls, id = c[2] && c[2].bridge_action_id; return { id: id || null, acked: Boolean(id && B.acks[id] && B.acks[id].ok && B.acks[id].applied && B.acks[id].applied.layer === 2), others: [0, 1, 3].map(i => c[i] ? ('bridge_action_id' in c[i]) : null) } })
  PL.step(/^act_[0-9a-f]{32}$/.test(brRg.id || '') && brRg.acked && brRg.others.every(x => x === false),
    'GENB agent regenerate_layer: its /image/edit submit names the agent\'s action; the row\'s Regenerate click and the artist\'s edits send none ' + JSON.stringify(brRg))
  PL.step(uu1 && uu1.layers.some(l => l.id === 2 && l.stale === true) && uu2 && uu2.layers.some(l => l.id === 2 && l.stale === false) && same(cc4, cc3) && base4 && base4.centre[1] > 150 && rr4.every(r => r.stale === 'false'),
    'GENB undo brings the stale layer back, redo the regenerated one; the row\'s Regenerate button sends the same edit as the agent (now with layer 1 below as base) and clears the stale state ' + JSON.stringify({ base4, rr4 }))
}
