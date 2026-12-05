'use strict'
// Film Suite page-live section COMP (its own shard, --only Comp), lane composite: AI edits work on
// what the artist sees (audit A-01, A-02, A-03, A-06), on R3's synthetic 600 x 400 picture (red disc
// #cc3333 r 100 at 300,200 on #777 grey). A fake /image/edit records every request body; its patches
// are discs of known colours, so the base PNG an edit sends is decoded in Node (pngjs) and read at
// exact pixels: what the stage shows must be what the edit model gets.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  const path = require('path')
  const { PNG } = require(path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
  await PL.page.setViewportSize({ width: 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  // UI actions never throw: on a bundle without the control the step after them reports FAIL.
  const clk = s => PL.page.click(q(s), { timeout: 3000 }).catch(() => {})
  const typ = (s, v) => PL.page.fill(q(s), v, { timeout: 3000 }).catch(() => {})
  const step = (fn, msg) => { let v = false; try { v = Boolean(fn()) } catch (e) { msg += ' [' + e.message + ']' } PL.step(v, msg) }
  const settle = (fn, arg, ms = 8000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const gen = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).generative) || null)
  const calls = () => PL.page.evaluate(() => window.__fake.cp.calls.length)
  const callAt = i => PL.page.evaluate(i => window.__fake.cp.calls[i] || null, i)
  // The base PNG of a request, decoded: size and RGBA at the given picture points.
  const baseAt = (b, pts) => { if (!b || !b.base) return null; const png = PNG.sync.read(Buffer.from(b.base.png_b64, 'base64')); return { w: png.width, h: png.height, px: pts.map(([x, y]) => [...png.data.slice((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)]) } }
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
  const near = (a, b, d = 3) => Array.isArray(a) && b.every((v, i) => Math.abs(a[i] - v) <= d)
  await clk('[data-testid="fw-zoom-fit"]')
  await clk('[data-testid="fw-dock-tab-layers"]')

  // Fake /image/edit: Fill answers a green disc (0,200,0) r 60 at 300,200; Restyle a blue disc
  // (0,0,200) r 40 at 150,100. Every body is recorded.
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.cp = { calls: [], records: {} }
    const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
    const disc = (rgb, cx, cy, r) => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const view = (rec, state) => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: rec.operation, state,
      variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: state === 'done' ? 'done' : 'running', raw_state: state === 'done' ? 'published' : 'running', result: state === 'done' ? 'available' : 'pending' })) })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (!url.startsWith('/image/edit') || url.startsWith('/image/edits/')) return prev(url, opts) // /image/edits/* is the kept-edits route (lane img-persist)
      const E = S.cp
      if (url.startsWith('/image/edit/capabilities')) { const ops = { fill: { available: true }, replace: { available: true }, remove: { available: true }, restyle: { available: true }, outpaint: { available: true }, relight: { available: true } }; return { schema: 'studio.image-edit-capabilities/1', families: [{ family: 'qwen-image-2.1', label: 'Qwen-Image Edit', operations: ops }] } }
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = opts.body || {}; E.calls.push(JSON.parse(JSON.stringify(b)))
        const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, operation: b.operation, n: b.variants, seed: b.seed, polls: 0, body: b }
        rec.jobs = Array.from({ length: rec.n }, () => 'imgjob_' + hex(16)); E.records[rec.id] = rec
        return view(rec, 'running')
      }
      const u = new URL(url, 'http://x'), rec = E.records[u.searchParams.get('edit')]
      if (!rec) return prev(url, opts)
      if (u.pathname === '/image/edit/status') { rec.polls += 1; return view(rec, rec.polls < 2 ? 'running' : 'done') }
      if (u.pathname === '/image/edit/result') {
        const v = Number(u.searchParams.get('variant'))
        if (rec.operation === 'outpaint' && S.cp.outpaint) return S.cp.outpaint(rec, v)
        return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: v, patch: { mime: 'image/png', png_b64: rec.operation === 'restyle' ? disc('0,0,200', 150, 100, 40) : disc('0,200,0', 300, 200, 60), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } }
      }
      return prev(url, opts)
    }
  })
  const layersReady = n => settle(([s, n]) => document.querySelectorAll(s + '[data-testid="fw-gen-layer"][data-ready="true"]').length === n && !document.querySelector(s + '[data-testid="fw-gen-job"]'), [IM, n], 12000)
  const runOp = async (nth, prompt, n) => {
    const before = await calls()
    await clk(`[data-testid="fw-gen-op"] button:nth-child(${nth})`); await PL.page.waitForTimeout(100)
    await typ('[data-testid="fw-gen-prompt"]', prompt)
    await clk('[data-testid="fw-gen-run"]')
    await settle(k => window.__fake.cp.calls.length > k, before)
    await layersReady(n)
    return callAt(before)
  }

  // ---- Item 1 · A-01: every generative edit works on the visible stack, not on the bare Original ----
  await clk('[data-testid="fw-emode-generate"]'); await PL.page.waitForTimeout(200)
  await clk('[data-testid="fw-sel-all"]'); await PL.page.waitForTimeout(80)
  const PTS = [[300, 200], [150, 100], [40, 380]]
  const c1 = await runOp(1, 'green grass', 1)
  const c2 = await runOp(4, 'oil painting', 2)
  const b2 = baseAt(c2, PTS)
  await PL.shot('comp-a01-chain')
  step(() => c1 && c1.operation === 'fill' && !c1.base && c2 && c2.operation === 'restyle' && c2.source.image_producer_job_id === c1.source.image_producer_job_id
    && b2 && b2.w === 600 && b2.h === 400 && near(b2.px[0], [0, 200, 0, 255]) && near(b2.px[1], [119, 119, 119, 255]) && near(b2.px[2], [119, 119, 119, 255]),
    'COMP A-01 Restyle after a visible Fill sends the composite as base: the Fill (0,200,0) at its spot 300,200, the Original elsewhere (grey 119); the first edit (no layers) sends no base ' + JSON.stringify({ c1: c1 && { op: c1.operation, base: Boolean(c1.base) }, b2 }))
  // A hidden layer is not in the base; a visible one above it is.
  await clk('[data-testid="fw-gen-layer"][data-layer="1"] [data-testid="fw-gen-layer-eye"]')
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.id === 1 && !l.on) })
  const c3 = await runOp(4, 'watercolour', 3)
  const b3 = baseAt(c3, PTS)
  step(() => b3 && near(b3.px[0], [204, 51, 51, 255]) && near(b3.px[1], [0, 0, 200, 255]) && near(b3.px[2], [119, 119, 119, 255]),
    'COMP A-01 with the Fill hidden the base shows the Original disc (204,51,51) at 300,200 and the visible Restyle layer (0,0,200) at 150,100: hidden layers stay out, visible ones go in ' + JSON.stringify({ b3 }))
  // Leave the document clean for the next items: delete the three layers.
  for (const id of [3, 2, 1]) await clk(`[data-testid="fw-gen-layer"][data-layer="${id}"] [data-testid="fw-gen-layer-delete"]`)
  await settle(s => !document.querySelector(s + '[data-testid="fw-gen-layer"]'), IM)

  // ---- Item 2 · A-03: Relight lights the composite (audit probe P6) ----
  // Fakes like relight.cjs: cylinder normals (x -1 left .. 1 right), the disc as depth and subject.
  await PL.page.evaluate(() => {
    const S = window.__fake
    const nrm = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'), im = g.createImageData(600, 400)
      for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) { const nx = (x + 0.5) / 300 - 1, nz = Math.sqrt(Math.max(0, 1 - nx * nx)), i = (y * 600 + x) * 4; im.data[i] = Math.round((nx + 1) * 127.5); im.data[i + 1] = 128; im.data[i + 2] = Math.round((nz + 1) * 127.5); im.data[i + 3] = 255 }
      g.putImageData(im, 0, 0); return c.toDataURL('image/png').split(',')[1] }
    const disc = bg => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 600, 400); g.fillStyle = bg === '#000' ? '#fff' : '#e6e6e6'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/geometry-job') return { schema: 'studio.image-geometry-job/1', owner_scope: b.owner_scope, state: 'done', picture: { sha256: 'x', width: 600, height: 400 }, normals: { png_b64: nrm(), width: 600, height: 400, convention: 'opengl' }, depth: { png_b64: disc('#282828'), width: 600, height: 400, convention: 'disparity' } }
      if (url === '/image/mask-job' && b.mode === 'background') return { schema: 'studio.image-mask-job/1', owner_scope: b.owner_scope, state: 'done', empty: false, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: 'background' }, mask: { png_b64: disc('#000'), width: 600, height: 400 } }
      return prev(url, opts)
    }
  })
  const devPx = pts => PL.page.evaluate(([s, pts]) => {
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]')
    if (!dev || !dev.width || dev.dataset.on !== 'true') return null
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400)
    return pts.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3))
  }, [IM, pts])
  const P6 = [[300, 200], [60, 200], [560, 300]]
  await clk('[data-testid="fw-sel-all"]'); await PL.page.waitForTimeout(80)
  await runOp(1, 'green grass', 1)
  await clk('[data-testid="fw-gen-op"] button:nth-child(5)'); await PL.page.waitForTimeout(150)
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.light && g.light.shape === 'ready' }, null, 10000)
  await agent('set_edit_light', { from: 'from the left', strength: 2 })
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.light && g.light.strength === 2 && g.light.from === 'from the left' })
  await PL.page.waitForTimeout(400)
  const on6 = await devPx(P6)
  await PL.shot('comp-a03-relight-over-fill')
  await agent('set_edit_light', { live: false })
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.light && g.light.live === false })
  await PL.page.waitForTimeout(400)
  const off6 = await devPx(P6)
  step(() => on6 && off6 && near(off6[0], [0, 200, 0]) && near(off6[1], [119, 119, 119]) && (Math.abs(on6[0][1] - off6[0][1]) >= 20 || Math.abs(on6[0][0] - off6[0][0]) >= 20) && on6[0][1] > on6[0][0] + 40 && Math.abs(on6[1][0] - off6[1][0]) >= 20,
    'COMP A-03 (probe P6) the live light lights the Fill patch like the rest: the patch at 300,200 changes with live on vs off (it stays green), the grey at 60,200 changes too ' + JSON.stringify({ on6, off6 }))
  await agent('set_edit_light', { live: true })
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.light && g.light.live === true && g.light.shape === 'ready' })
  await PL.page.waitForTimeout(400)
  const shownLit = await devPx(P6)
  const n6 = await calls()
  await clk('[data-testid="fw-gen-run"]')
  await settle(k => window.__fake.cp.calls.length > k, n6)
  const c6 = await callAt(n6), b6 = baseAt(c6, P6)
  await layersReady(2)
  step(() => c6 && c6.operation === 'relight' && b6 && b6.w === 600 && b6.h === 400 && shownLit && near(b6.px[0], [...shownLit[0], 255], 4) && b6.px[0][1] > b6.px[0][0] + 40 && near(b6.px[1], [...shownLit[1], 255], 4),
    'COMP A-03 Relight Generate sends the lit composite as base: at the Fill spot 300,200 the lit Fill (equal to the stage), not the old red disc; at 60,200 the lit grey ' + JSON.stringify({ shownLit, b6 }))
  for (const id of [2, 1]) await clk(`[data-testid="fw-gen-layer"][data-layer="${id}"] [data-testid="fw-gen-layer-delete"]`)
  await settle(s => !document.querySelector(s + '[data-testid="fw-gen-layer"]'), IM)
  await clk('[data-testid="fw-gen-op"] button:nth-child(1)')

  // ---- Item 3 · A-02 + A-06: Outpaint from what is shown (audit probe P7) ----
  // Fake outpaint: records the body; each variant's composite is the canvas (frame + margins) in one
  // colour (variant 0 green 0,160,0; variant 1 blue 0,0,200). Fake compose/keep/picture like genb.cjs.
  await PL.page.evaluate(() => {
    const S = window.__fake
    const solid = (rgb, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = `rgb(${rgb})`; g.fillRect(0, 0, w, h); return c.toDataURL('image/png').split(',')[1] }
    S.cp.outpaint = (rec, v) => {
      const c = rec.body.options.canvas
      // The frame is the base when one is sent (its size from the PNG header), else the Original.
      let fw = 600, fh = 400
      if (rec.body.base) { const bin = atob(rec.body.base.png_b64.slice(0, 64)); fw = (bin.charCodeAt(16) << 24 | bin.charCodeAt(17) << 16 | bin.charCodeAt(18) << 8 | bin.charCodeAt(19)) >>> 0; fh = (bin.charCodeAt(20) << 24 | bin.charCodeAt(21) << 16 | bin.charCodeAt(22) << 8 | bin.charCodeAt(23)) >>> 0 }
      const w = fw + c.left + c.right, h = fh + c.top + c.bottom
      return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: v, operation: 'outpaint', patch: { mime: 'image/png', png_b64: solid('0,0,0', 8, 8), width: w, height: h }, placement: { x: 0, y: 0, w, h },
        canvas: { margins: [c.left, c.top, c.right, c.bottom], width: w, height: h, source: { x: c.left, y: c.top, w: fw, h: fh } }, composite: { mime: 'image/png', png_b64: solid(v === 0 ? '0,160,0' : '0,0,200', w, h) } }
    }
    S.cpCompose = []
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/image/compose') {
        S.cpCompose.push({ kind: b.kind, recipe: b.recipe })
        const id = 'imgjob_d' + Array.from(crypto.getRandomValues(new Uint8Array(15)), x => x.toString(16).padStart(2, '0')).join('')
        S.runs[id] = { prompt: 'a red apple on grey', seed: 1, render_spec: null, polls: 9, hue: 0 }
        S.composed = S.composed || {}; S.composed[id] = b.png_b64
        return { schema: 'studio.image-compose-operation/1', kind: 'image_compose_status', owner_scope: b.owner_scope, operation_id: b.operation_id, image_producer_job_id: id, state: 'published', source: b.source, compose_kind: b.kind, width: 500, height: 400, picture_sha256: b.sha256, error: null }
      }
      if (url === '/projects/image-producer/picture' && S.composed && S.composed[b.image_producer_job_id]) { const img = new Image(); img.src = 'data:image/png;base64,' + S.composed[b.image_producer_job_id]; await img.decode(); return { mime_type: 'image/png', width: img.naturalWidth, height: img.naturalHeight, data_base64: S.composed[b.image_producer_job_id] } }
      return prev(url, opts)
    }
  })
  const opState = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).outpaint) || null)
  const stageOf = () => PL.page.evaluate(s => {
    const st = document.querySelector(s + '[data-testid="fw-op-stage"]'), img = st && st.querySelector('img'), cv = document.querySelector(s + '[data-testid="fim-stage"]')
    const out = { on: Boolean(st), variant: st ? st.dataset.variant : null, size: st ? st.dataset.size : null, count: (document.querySelector(s + '[data-testid="fw-op-count"]') || {}).textContent || null }
    if (img && img.naturalWidth) { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); out.nat = [img.naturalWidth, img.naturalHeight]; out.px = [...g.getImageData(250, 200, 1, 1).data].slice(0, 3)
      const r = img.getBoundingClientRect(), k = cv.getBoundingClientRect(); out.box = [Math.round(r.width), Math.round(r.height)]; out.inStage = r.left >= k.left - 0.5 && r.right <= k.right + 0.5 && r.top >= k.top - 0.5 && r.bottom <= k.bottom + 0.5; out.aspect = Math.round(r.width / r.height * 100) / 100 }
    out.thumbs = [...document.querySelectorAll(s + '[data-testid="fw-op-variant"]')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })
    const btns = ['fw-op-prev', 'fw-op-next', 'fw-op-stage-discard', 'fw-op-stage-accept', 'fw-op-discard'].map(id => { const e = document.querySelector(s + `[data-testid="${id}"]`); return e ? Math.round(e.getBoundingClientRect().height) : 0 })
    out.btnH = btns
    out.font = Math.min(...[...document.querySelectorAll(s + '.fw-op-stage-bar span')].map(e => parseFloat(getComputedStyle(e).fontSize)))
    return out
  }, IM)
  // P7 set-up: a visible Fill (green disc r 60 at 300,200), Exposure +1, a radial mask at 150,200, crop to the left half.
  await clk('[data-testid="fw-sel-all"]'); await PL.page.waitForTimeout(80)
  await runOp(1, 'green grass', 1)
  const e1 = await agent('set_develop', { light: { exposure: 1 } })
  const m1 = await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [0.25, 0.5], rx: 0.2, ry: 0.2 }], local: { exposure: 1 } }] })
  const k1 = await agent('set_edit_crop', { crop: { x: 0, y: 0, w: 0.5, h: 1 } })
  await clk('[data-testid="fw-emode-crop"]'); await PL.page.waitForTimeout(250)
  await typ('[data-testid="fw-op-left"] input', '100'); await PL.page.keyboard.press('Tab')
  await typ('[data-testid="fw-op-right"] input', '100'); await PL.page.keyboard.press('Tab')
  await typ('[data-testid="fw-op-variants"] input', '2'); await PL.page.keyboard.press('Tab'); await PL.page.waitForTimeout(150)
  const size7 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-op-size"]') || {}).textContent || '', IM)
  const n7 = await calls()
  await clk('[data-testid="fw-op-run"]')
  await settle(k => window.__fake.cp.calls.length > k, n7)
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return o && o.result && !o.job }, null, 12000)
  const c7 = await callAt(n7), b7 = baseAt(c7, [[270, 200], [40, 40], [299, 399]])
  step(() => e1 && e1.ok && m1 && m1.ok && k1 && k1.ok && size7 === '500 × 400 px' && c7 && c7.operation === 'outpaint' && JSON.stringify(c7.options.canvas) === JSON.stringify({ left: 100, top: 0, right: 100, bottom: 0 })
    && b7 && b7.w === 300 && b7.h === 400 && near(b7.px[0], [0, 200, 0, 255]) && near(b7.px[1], [119, 119, 119, 255]),
    'COMP A-02 (probe P7) crop left half + exposure +1 + Outpaint 100 px left/right: Canvas 500 x 400 px; the request sends the cropped composite (300 x 400, the visible Fill at 270,200, grey at 40,40) as base ' + JSON.stringify({ size7, canvas: c7 && c7.options.canvas, b7 }))
  // A-06: the picked variant on the stage at its full canvas; arrows cycle; thumbnails >= 96 px.
  await settle(s => { const i = document.querySelector(s + '[data-testid="fw-op-stage"] img'); return i && i.complete && i.naturalWidth === 500 }, IM)
  await PL.page.waitForTimeout(150)
  const s1 = await stageOf()
  await PL.shot('comp-a06-outpaint-stage')
  await PL.page.keyboard.press('ArrowRight')
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return o && o.result && o.result.variant === 1 })
  const s2 = await stageOf(), o2 = await opState()
  await PL.page.keyboard.press('ArrowLeft'); await PL.page.waitForTimeout(150)
  const s3 = await stageOf()
  step(() => s1.on && s1.size === '500x400' && s1.nat && s1.nat[0] === 500 && s1.nat[1] === 400 && near(s1.px, [0, 160, 0]) && s1.inStage && s1.aspect === 1.25 && s1.box[0] >= 600 && s1.count === '1 / 2'
    && s1.thumbs.length === 2 && s1.thumbs.every(t => t[0] >= 96 && t[1] >= 96) && s1.btnH.every(h => h >= 24) && s1.font >= __typeFloor
    && s2.variant === '1' && near(s2.px, [0, 0, 200]) && s2.count === '2 / 2' && o2 && o2.result && o2.result.variant === 1 && o2.result.shown === true && s3.variant === '0',
    'COMP A-06 the picked variant shows on the stage at its full 500 x 400 canvas (aspect 1.25, inside the stage), thumbnails >= 96 px, bar controls >= 24 px, text >= 12 px; → shows variant 2 (state.develop.outpaint reports it, shown true), ← goes back ' + JSON.stringify({ s1, s2: { v: s2.variant, px: s2.px, count: s2.count }, o2: o2 && o2.result }))
  // Discard (button) drops the result, the margins stay; the agent's discard_outpaint does the same.
  await clk('[data-testid="fw-op-stage-discard"]')
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return !o || !o.result })
  const s4 = await stageOf(), o4 = await opState()
  const a5 = await agent('outpaint_edit', { left: 100, right: 100, variants: 2 })
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return o && o.result && !o.job }, null, 12000)
  const c5 = await callAt((await calls()) - 1), b5 = baseAt(c5, [[270, 200]])
  const d5 = await agent('discard_outpaint', {})
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return !o || !o.result })
  const s5 = await stageOf(), o5 = await opState(), d6 = await agent('discard_outpaint', {})
  step(() => !s4.on && (!o4 || !o4.result) && (!o4 || JSON.stringify(o4.margins) === '[100,0,100,0]') && a5 && a5.ok && a5.applied.width === 500 && a5.applied.height === 400 && b5 && b5.w === 300 && near(b5.px[0], [0, 200, 0, 255])
    && d5 && d5.ok && !s5.on && (!o5 || !o5.result) && d6 && !d6.ok,
    'COMP A-06 Discard drops the result from the stage (margins kept); agent outpaint_edit uses the same path (500 x 400, the cropped composite as base); discard_outpaint equals the button; a second one is refused ' + JSON.stringify({ s4: s4.on, o4, a5: a5 && a5.applied, b5, d5, d6: d6 && d6.message }))
  // Accept: the new version opens at 500 x 400 with the develop state carried over: Exposure 1,
  // the mask moved by the crop offset and the margin (centre 150,200 -> (150 + 100) / 500 = 0.5).
  await agent('outpaint_edit', { left: 100, right: 100, variants: 2 })
  await settle(() => { const o = (window.__fake.bridge.state.develop || {}).outpaint; return o && o.result && !o.job }, null, 12000)
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-op-stage-accept"]')), IM)
  await clk('[data-testid="fw-op-stage-accept"]')
  await settle(s => { const t = (document.querySelector(s + '[data-testid="fw-layer-original"] .fw-faint') || {}).textContent || ''; return t.startsWith('500 × 400') }, IM, 12000)
  await settle(() => { const d = window.__fake.bridge.state.develop || {}; return d.light && d.light.exposure === 1 && !d.crop }, null, 8000)
  const d8 = await PL.page.evaluate(() => window.__fake.bridge.state.develop || {})
  const info8 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-layer-original"] .fw-faint') || {}).textContent || '', IM)
  const comp8 = await PL.page.evaluate(() => window.__fake.cpCompose.slice(-1)[0] || null)
  const mk = d8.masks && d8.masks[0] && d8.masks[0].components[0]
  step(() => info8.startsWith('500 × 400') && comp8 && comp8.kind === 'expand' && d8.light && d8.light.exposure === 1 && !d8.crop && !(d8.generative && d8.generative.layers && d8.generative.layers.length)
    && mk && mk.kind === 'radial' && Math.abs(mk.c[0] - 0.5) < 1e-4 && Math.abs(mk.c[1] - 0.5) < 1e-4 && Math.abs(mk.rx - 0.24) < 1e-4 && d8.masks[0].local.exposure === 1,
    'COMP A-02 Accept opens the 500 x 400 version with the develop state carried over: Exposure 1 kept, crop and layers in its pixels (none left), the mask moved by the crop offset and the margin (centre 0.5,0.5, radius kept in px: 0.24) ' + JSON.stringify({ info8, exposure: d8.light && d8.light.exposure, crop: d8.crop || null, mk, kind: comp8 && comp8.kind }))
  await PL.shot('comp-a02-accepted')
}
