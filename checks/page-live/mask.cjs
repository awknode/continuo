'use strict'
// Film Suite page-live section MASK (its own shard, --only Mask): Edit > Masks on R3's synthetic
// 600 x 400 picture (red disc on #777 grey). Proves: the mask list and its + menu, a radial mask
// drawn by the engine only inside its shape (picture px), the red overlay of the selected mask,
// a handle drag moves the shape (one History row), local sliders with reset, Amount and Invert,
// components (Subtract), Undo/Redo, the eye, delete, and the agent path (state.develop.masks,
// set_develop_masks).
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  await PL.page.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-emode-masks"]')); await PL.page.waitForTimeout(150)
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const state = () => PL.page.evaluate(() => window.__fake.bridge.state.develop || {})
  const settle = (fn, arg, ms = 4000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const lastRows = n => PL.page.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), [IM, n])
  // Picture px of the develop canvas and of the overlay canvas (stretched to 600 x 400).
  const px = (x, y) => PL.page.evaluate(([s, x, y]) => {
    const read = el => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(el, 0, 0, 600, 400); return [...g.getImageData(x, y, 1, 1).data] }
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), ov = document.querySelector(s + '[data-testid="fw-mask-ov"]')
    return { on: dev ? dev.dataset.on : null, dev: dev && dev.width && dev.dataset.on === 'true' ? read(dev).slice(0, 3) : null, ov: ov && ov.width ? read(ov) : null, ovMask: ov ? ov.dataset.mask : null }
  }, [IM, x, y])
  const geo = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])

  // Empty list; + opens a menu with the two shapes.
  const e0 = await PL.page.evaluate(s => ({ none: Boolean(document.querySelector(s + '[data-testid="fw-masks-none"]')), sel: Boolean(document.querySelector(s + '[data-testid="fw-sel"]')), first: (document.querySelector(s + '[data-testid="fim-controls"] .fw-sec') || { dataset: {} }).dataset.blk }), IM)
  await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.waitForTimeout(80)
  const menu = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-mask-new-menu"] [role=menuitem]')].map(b => b.textContent).join(), IM)
  await PL.shot('mask-ai-menu')
  const heads = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-mask-new-menu"] .fw-menu-h')].map(b => b.textContent).join(), IM)
  const menuGeo = await PL.page.evaluate(s => { const r = e => { const b = document.querySelector(s + e).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] }; const cs = getComputedStyle(document.querySelector(s + '[data-testid="fw-mask-new-menu"] .fw-menu-h')), ci = getComputedStyle(document.querySelector(s + '[data-testid="fw-mask-new-menu"] .fw-menu-i')), cm = getComputedStyle(document.querySelector(s + '[data-testid="fw-mask-new-menu"]')); return { menu: r('[data-testid="fw-mask-new-menu"]'), plus: r('[data-testid="fw-mask-new"]'), h: [cs.fontSize, cs.fontWeight, cs.color, cs.textTransform], i: [ci.fontSize, ci.fontWeight, ci.color], shadow: cm.boxShadow, pos: cm.position, bg: cm.backgroundColor } }, IM)

  PL.step(e0.none && e0.sel && e0.first === 'masks' && // Design change lane masks (not a weakened check): Drawn now starts with Brush; the order stays asserted.
    menu === 'Subject,Sky,Background,Object…,Words…,Brush,Linear Gradient,Radial Gradient,Color Range,Luminance Range,Depth Range' && heads === 'Automatic,Drawn,Range' && menuGeo.pos === 'relative' && menuGeo.menu[2] - menuGeo.menu[0] > 250 && Math.abs(menuGeo.menu[2] - menuGeo.plus[2]) < 24 && menuGeo.h[1] === '600',
    'MASK panel: Masks on top of the Masks mode (selection tools below), none yet; + offers Automatic (Subject, Sky, Background, Object, Words) then Drawn (Brush, Linear, Radial), then Range (Color, Luminance, Depth); in the panel flow at its full width (not floating over the tools), headings bold ' + JSON.stringify({ e0, menu, heads, menuGeo }))

  // A radial mask starts centred; with no local value it draws nothing, the overlay shows it in red.
  await PL.page.click(q('[data-testid="fw-mask-new-menu"] [data-kind="radial"]'))
  await settle(s => { const o = document.querySelector(s + '[data-testid="fw-mask-ov"]'); return o && o.dataset.mask === '1' }, IM)
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 1, null)
  const c0 = await px(300, 200), k0 = await px(30, 30), r0 = await lastRows(1)
  const st0 = await state()
  PL.step(c0.ov && c0.ov[0] === 255 && c0.ov[3] >= 120 && k0.ov && k0.ov[3] === 0 && c0.on === 'false' && JSON.stringify(r0) === '["New Radial Gradient*"]' && st0.masks && st0.masks.length === 1 && st0.mask_selected === 1,
    'MASK new radial: red overlay inside (alpha ' + (c0.ov && c0.ov[3]) + '), clear outside, no render while its sliders are 0; one "New Radial Gradient" row; the agent sees it ' + JSON.stringify({ c: c0.ov, k: k0.ov, on: c0.on, r0, n: st0.masks && st0.masks.length }))

  // Exposure +1 inside the mask: the disc at the centre brightens; a corner and just outside the radius do not.
  await PL.page.fill(q('[data-testid="fw-mask-local-exposure"] input'), '1'); await PL.page.keyboard.press('Enter')
  await settle(s => { const d = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); return d && d.dataset.on === 'true' }, IM)
  await PL.page.waitForTimeout(400)
  const in1 = await px(300, 200), out1 = await px(30, 30), edge1 = await px(300 + 0.18 * 600 + 20, 200), r1 = await lastRows(1)
  PL.step(in1.dev && out1.dev && in1.dev[0] > 240 && in1.dev[1] > 60 && Math.abs(out1.dev[0] - 119) <= 1 && Math.abs(edge1.dev[0] - 119) <= 1 && JSON.stringify(r1) === '["Mask 1 Exposure*"]',
    'MASK Exposure +1 acts only inside the radial: the disc brightens, the corner and just outside the radius stay 119; one "Mask 1 Exposure" row ' + JSON.stringify({ in1: in1.dev, out1: out1.dev, edge1: edge1.dev, r1 }))

  // Drag the centre handle 150 px left (screen px at Fit): the brightening follows; one row.
  let G = await geo()
  const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  const [hx, hy] = at(300, 200)
  await PL.page.mouse.move(hx, hy); await PL.page.mouse.down(); await PL.page.waitForTimeout(60)
  for (let i = 1; i <= 6; i++) { await PL.page.mouse.move(hx - i * 25 * G.s, hy); await PL.page.waitForTimeout(40) }
  await PL.page.mouse.up()
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && Math.abs(m.components[0].c[0] - 0.25) < 0.01 }, null)
  await PL.page.waitForTimeout(400)
  const st2 = await state(), mv = await px(150, 200), old = await px(440, 200), r2 = await lastRows(2)
  PL.step(st2.masks && Math.abs(st2.masks[0].components[0].c[0] - 0.25) < 0.01 && mv.dev && mv.dev[0] > 150 && old.dev && Math.abs(old.dev[0] - 119) <= 1 && JSON.stringify(r2) === '["Mask 1 Exposure","Shape Mask 1*"]',
    'MASK dragging the centre handle moves the shape (c.x 0.5 -> 0.25) and the render follows (grey at x 150 brightens, x 440 is back to 119); one "Shape Mask 1" row for the whole drag ' + JSON.stringify({ c: st2.masks && st2.masks[0].components[0].c, mv: mv.dev, r2 }))

  // Amount 0 draws nothing; Invert moves the effect outside; Reset on the local group.
  await PL.page.fill(q('[data-testid="fw-mask-amount"] input'), '0'); await PL.page.keyboard.press('Enter')
  await settle(s => document.querySelector(s + '[data-testid="fw-dev-canvas"]').dataset.on === 'false', IM)
  const a0 = await px(150, 200)
  await PL.page.click(q('[data-testid="fw-mask-amount-reset"]'))
  await PL.page.click(q('[data-testid="fw-mask-invert"]'))
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.invert === true && m.amount === 100 }, null)
  await PL.page.waitForTimeout(500)
  const inv = await px(150, 200), invOut = await px(560, 360)
  PL.step(a0.on === 'false' && inv.dev && invOut.dev && Math.abs(inv.dev[0] - 119) <= 2 && invOut.dev[0] > 150,
    'MASK Amount 0 draws nothing; its reset brings 100; Invert moves the brightening outside the shape (centre 119, far corner brighter) ' + JSON.stringify({ a0: a0.on, inv: inv.dev, invOut: invOut.dev }))

  // Components: Subtract a linear gradient (menu), the list shows "− Linear Gradient", and the
  // selected component's handles are the linear ones.
  await PL.page.click(q('[data-testid="fw-mask-invert"]'))
  await PL.page.click(q('[data-testid="fw-mask-subtract"]')); await PL.page.waitForTimeout(80)
  await PL.page.click(q('[data-testid="fw-mask-op-menu"] [data-kind="linear"]'))
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.components.length === 2 }, null)
  const comps = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-mask-comp"]')].map(c => c.dataset.op + ':' + c.dataset.kind + (c.getAttribute('aria-current') === 'true' ? '*' : '')).join(), IM)
  const st3 = await state(), r3 = await lastRows(1)
  PL.step(comps === 'add:radial,subtract:linear*' && st3.masks[0].components[1].op === 'subtract' && JSON.stringify(r3) === '["Mask 1 Subtract Linear Gradient*"]',
    'MASK Subtract adds a linear component to Mask 1 (listed under it, selected for its handles); one History row ' + JSON.stringify({ comps, r3 }))

  // Undo twice brings back one radial, Redo twice the two shapes (the shared Edit history).
  const focus = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  await focus(); await PL.page.keyboard.press('Control+z'); await PL.page.waitForTimeout(120); await PL.page.keyboard.press('Control+z')
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.components.length === 1 && m.invert === true }, null)
  const u = await state()
  await focus(); await PL.page.keyboard.press('Control+Shift+z'); await PL.page.waitForTimeout(120); await PL.page.keyboard.press('Control+Shift+z')
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.components.length === 2 }, null)
  const rd = await state()
  PL.step(u.masks && u.masks[0].components.length === 1 && u.masks[0].invert === true && rd.masks && rd.masks[0].components.length === 2 && rd.masks[0].invert === false,
    'MASK Undo / Redo step through mask changes in the Edit history ' + JSON.stringify({ undo: u.masks && [u.masks[0].components.length, u.masks[0].invert], redo: rd.masks && [rd.masks[0].components.length, rd.masks[0].invert] }))

  // Overlay modes: Mask draws the weight white on black over everything, Edge only the outline
  // (radius 0.3 of 600 = 180 px around 300,200); Shift+O steps Red -> Mask -> Edge -> Red.
  const ovMode = () => PL.page.evaluate(s => { const o = document.querySelector(s + '[data-testid="fw-mask-ov"]'), b = document.querySelector(s + '[data-testid="fw-mask-ov-mode"] [aria-pressed=true]'); return [o && o.dataset.mode, b && b.dataset.mode] }, IM)
  await PL.page.click(q('[data-testid="fw-mask-ov-mode"] [data-mode="mask"]')); await settle(s => document.querySelector(s + '[data-testid="fw-mask-ov"]').dataset.mode === 'mask', IM)
  const ovCount = () => PL.page.evaluate(s => { const el = document.querySelector(s + '[data-testid="fw-mask-ov"]'), d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data; let white = 0, black = 0, opaque = 0, shown = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 255) opaque++; if (d[i + 3] > 0) shown++; if (d[i] > 200 && d[i + 1] > 200 && d[i + 3] === 255) white++; if (d[i] < 30 && d[i + 3] === 255) black++; if (d[i] < 30 && d[i + 3] > 0) dark++ } return { white, black, opaque, shown, dark, n: d.length / 4 } }, IM)
  const mC = await ovCount()
  await PL.page.click(q('[data-testid="fw-mask-ov-mode"] [data-mode="edge"]')); await settle(s => document.querySelector(s + '[data-testid="fw-mask-ov"]').dataset.mode === 'edge', IM)
  const eC = await ovCount()
  await PL.shot('mask-ov-edge')
  await focus(); await PL.page.keyboard.press('Shift+O'); await settle(s => document.querySelector(s + '[data-testid="fw-mask-ov"]').dataset.mode === 'red', IM)
  const back = await ovMode(); await focus(); await PL.page.keyboard.press('Shift+O'); await PL.page.waitForTimeout(150); const next = await ovMode()
  await PL.page.click(q('[data-testid="fw-mask-ov-mode"] [data-mode="red"]')); await settle(s => document.querySelector(s + '[data-testid="fw-mask-ov"]').dataset.mode === 'red', IM)
  PL.step(mC.opaque === mC.n && mC.white > 1000 && mC.black > 1000 && eC.white > 100 && eC.dark > 100 && eC.white + eC.dark === eC.shown && eC.shown < mC.white && back[0] === 'red' && back[1] === 'red' && next[0] === 'mask' && next[1] === 'mask',
    'MASK overlay modes: Mask = opaque white on black; Edge = only a thin outline, white inside with a dark rim outside (reads on red too); Shift+O steps Edge -> Red -> Mask ' + JSON.stringify({ mC, eC, back, next }))
  // O hides the overlay; the eye turns the mask off (nothing drawn), on again.
  await focus(); await PL.page.keyboard.press('o')
  await settle(s => { const o = document.querySelector(s + '[data-testid="fw-mask-ov"]'); return o && !o.dataset.mask }, IM)
  const ovOff = await px(150, 200)
  await focus(); await PL.page.keyboard.press('o')
  await PL.page.click(q('[data-testid="fw-mask-on"]'))
  await settle(s => document.querySelector(s + '[data-testid="fw-dev-canvas"]').dataset.on === 'false', IM)
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.on === false }, null)
  const eyeOff = await px(150, 200), st4 = await state()
  await PL.page.click(q('[data-testid="fw-mask-on"]'))
  await settle(s => document.querySelector(s + '[data-testid="fw-dev-canvas"]').dataset.on === 'true', IM)
  PL.step(ovOff.ovMask === '' && (!ovOff.ov || ovOff.ov[3] === 0) && eyeOff.on === 'false' && st4.masks && st4.masks[0].on === false,
    'MASK O hides the red overlay; the eye turns the mask off (no render) and on ' + JSON.stringify({ ov: ovOff.ovMask, eye: eyeOff.on, st: st4.masks && st4.masks[0].on }))

  // The agent replaces the list: a linear sky mask (temp -40) next to the kept one; ids kept/new.
  await settle(() => { const m = ((window.__fake.bridge.state.develop || {}).masks || [])[0]; return m && m.on === true }, null)
  await PL.page.waitForTimeout(300)
  const keep = (await state()).masks[0]
  const a1 = await agent('set_develop_masks', { masks: [{ id: keep.id, components: keep.components, local: { exposure: 1 } }, { name: 'Sky', components: [{ kind: 'linear', a: [0.5, 0], b: [0.5, 0.5] }], local: { temp: -40 } }] })
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 2, null)
  await PL.page.waitForTimeout(500)
  const st5 = await state(), sky = await px(560, 10), r5 = await lastRows(1)
  PL.step(a1 && a1.ok && a1.applied.masks === 2 && st5.masks[0].id === keep.id && st5.masks[1].id === keep.id + 1 && st5.masks[1].name === 'Sky' && sky.dev && sky.dev[2] > sky.dev[0] + 10 && JSON.stringify(r5) === '["Masks (Hermes)*"]',
    'MASK agent set_develop_masks: keeps Mask 1 by id, adds "Sky" (next id), the top turns cooler (blue > red), one "Masks (Hermes)" row ' + JSON.stringify({ a1, ids: st5.masks && st5.masks.map(m => m.id), sky: sky.dev, r5 }))

  // Masks alone (global sliders untouched) are kept with the picture like any develop change.
  await settle(() => { const all = window.__keptDev() || {}; return Object.values(all).some(v => v && v.dev && Array.isArray(v.dev.masks) && v.dev.masks.length === 2) }, null)
  const kept = await PL.page.evaluate(() => Object.values(window.__keptDev() || {}).map(v => v && v.dev && v.dev.masks ? v.dev.masks.length : 0))
  PL.step(kept.includes(2), 'MASK masks alone are saved with the picture (kept with the project), so reopening keeps them ' + JSON.stringify({ kept }))
  // Delete both from the panel: the list is empty, nothing is drawn; Reset all also clears masks.
  for (let i = 0; i < 2; i++) { await PL.page.click(q('[data-testid="fw-mask-delete"]')); await PL.page.waitForTimeout(100) }
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-masks-none"]')), IM)
  await settle(() => !(window.__fake.bridge.state.develop || {}).masks, null)
  const st6 = await state(), d6 = await px(300, 200)
  await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [0.5, 0.5], rx: 0.2, ry: 0.2 }], local: { exposure: 1 } }] })
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 1, null)
  await agent('reset_develop')
  await settle(() => !(window.__fake.bridge.state.develop || {}).masks, null)
  const st7 = await state()
  PL.step(!st6.masks && d6.on === 'false' && !st7.masks && st7.neutral === true,
    'MASK deleting every mask leaves nothing drawn; Reset all clears masks too ' + JSON.stringify({ after: Boolean(st6.masks), on: d6.on, reset: Boolean(st7.masks), neutral: st7.neutral }))

  {
  // ---- AI masks: found by the image engine (fake /image/mask-job), kept by sha256 ----
  // The fake: background (= subject) and points find the disc (300, 200, r 100), words "sky" the
  // top 80 px, other words nothing; mode 'down' = the engine is off.
  await PL.page.evaluate(() => { const S = window.__fake; S.aim = { calls: [], mode: 'ok' }
    const png = draw => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; draw(g); return c.toDataURL('image/png').split(',')[1] }
    const disc = (x, y, r) => png(g => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill() })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/image/mask-capabilities') { S.aim.capsAsked = (S.aim.capsAsked || 0) + 1; if (!S.aim.caps) throw new Error('404 Not Found'); return S.aim.caps }
      if (url !== '/image/mask-job') return prev(url, opts)
      const body = opts.body || {}; S.aim.calls.push(body)
      await new Promise(r => setTimeout(r, 300))
      const head = { schema: 'studio.image-mask-job/1', owner_scope: body.owner_scope, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: body.mode } }
      if (S.aim.mode === 'down') return { ...head, state: 'failed', prompt_id: null, error: { code: 'comfyui_unreachable', message: 'ComfyUI is not running.' } }
      if (body.mode === 'text' && body.text !== 'sky') return { ...head, state: 'done', empty: true, mask: { png_b64: png(() => {}), width: 600, height: 400, bbox: null, coverage_pct: 0 } }
      const b64 = body.mode === 'text' ? png(g => g.fillRect(0, 0, 600, 80)) : body.mode === 'box' ? disc(body.box[0] + body.box[2] / 2, body.box[1] + body.box[3] / 2, Math.min(body.box[2], body.box[3]) / 2) : disc(300, 200, 100)
      return { ...head, state: 'done', prompt_id: 'p', empty: false, mask: { png_b64: b64, width: 600, height: 400, bbox: [200, 100, 200, 200], coverage_pct: 13 } }
    } })
  const calls = () => PL.page.evaluate(() => window.__fake.aim.calls.map(b => b.mode + (b.text ? ':' + b.text : '') + (b.points ? ':' + JSON.stringify(b.points) : '') + (b.box ? ':' + b.box.join('/') : '')))
  const kAt = (m, k = 0) => `((((window.__fake.bridge.state.develop || {}).masks) || [])[${m}] || { components: [] }).components[${k}] || {}`
  await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.waitForTimeout(80)
  await PL.page.click(q('[data-testid="fw-mask-new-menu"] [data-kind="subject"]'))
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-mask-comp-finding"]')), IM, 1500)
  const finding = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-mask-comp-finding"]')), IM)
  await settle(new Function(`return (${kAt(0)}).status === 'found'`), null)
  await PL.page.waitForTimeout(350)
  const s1 = await state(), in1 = await px(300, 200), out1 = await px(20, 20), edge0 = await px(404, 200), c1 = await calls()
  const k1 = s1.masks && s1.masks[0].components[0]
  PL.step(finding && k1 && k1.kind === 'subject' && k1.status === 'found' && !('seg' in k1) && in1.ov && in1.ov[3] > 100 && out1.ov && out1.ov[3] === 0 && edge0.ov[3] === 0 && JSON.stringify(c1) === '["background"]',
    'MASK AI Subject: a spinner while finding, then the found subject is the red overlay (inside red, outside and just past the edge clear); one background job; the agent sees status found and no sha ' + JSON.stringify({ finding, k1, in: in1.ov, out: out1.ov, edge: edge0.ov, calls: c1 }))
  // Grow moves the found outline by up to 3 % of the long edge (600 px: 18 px), exactly, no new job:
  // +100 reaches x 410 (disc edge at 400), -100 clears x 390; back to 0 restores the disc.
  const growTo = async v => { await PL.page.fill(q('[data-testid="fw-mask-grow"] input'), String(v)); await PL.page.keyboard.press('Enter'); await settle(new Function(`return (${kAt(0)}).grow === ${v}`), null); await PL.page.waitForTimeout(350) }
  await growTo(100); const g1 = await px(410, 200), g1far = await px(425, 200)
  await growTo(-100); const g2 = await px(390, 200), g2in = await px(370, 200)
  await growTo(0); const g3 = await px(390, 200), cg = await calls(), rowsG = await lastRows(3)
  PL.step(g1.ov[3] > 100 && g1far.ov[3] === 0 && g2.ov[3] === 0 && g2in.ov[3] > 100 && g3.ov[3] > 100 && cg.length === 1 && rowsG.every(r => /Subject Grow\*?$/.test(r)),
    'MASK AI Grow: +100 moves the subject outline out 18 px (x 410 red, x 425 clear), -100 in (x 390 clear, x 370 red), 0 restores it; no new job; History rows "Subject Grow" ' + JSON.stringify({ g1: g1.ov, g1far: g1far.ov, g2: g2.ov, g2in: g2in.ov, g3: g3.ov, calls: cg.length, rowsG }))
  // Each row shows its mask in grey (white = full): the found disc is white, the grey ground black;
  // Grow is drawn there too.
  const thumb = (x, y) => PL.page.evaluate(([s, x, y]) => { const t = [...document.querySelectorAll(s + '[data-testid="fw-mask-thumb"]')].pop(); if (!t || !t.width) return null; const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(t, 0, 0, 600, 400); const b = t.getBoundingClientRect(); return { v: g.getImageData(x, y, 1, 1).data[0], tw: t.width, box: [Math.round(b.width), Math.round(b.height)] } }, [IM, x, y])
  const tIn = await thumb(300, 200), tOut = await thumb(20, 20)
  await growTo(-100); await PL.page.waitForTimeout(200); const tShr = await thumb(395, 200); await growTo(0)
  PL.step(tIn && tIn.v > 220 && tOut.v < 30 && tIn.tw === 48 && tIn.box[0] === 40 && tIn.box[1] === 28 && tShr.v < 30,
    'MASK list preview: the row shows its mask (48 px drawn into 40 x 28): disc white, ground black, and Grow -100 pulls the edge in there too ' + JSON.stringify({ tIn, tOut, tShr }))
  // Edge +100 softens the outline (just outside gets alpha); the same request is not asked again.
  await PL.page.fill(q('[data-testid="fw-mask-edge"] input'), '100'); await PL.page.keyboard.press('Enter')
  await settle(new Function(`return (${kAt(0)}).edge === 100`), null)
  await PL.page.waitForTimeout(350)
  const edge1 = await px(404, 200), c2 = await calls(), rows2 = await lastRows(1)
  PL.step(edge1.ov && edge1.ov[3] > 0 && c2.length === 1 && /Subject Edge\*$/.test(rows2[0] || ''), 'MASK AI Edge +100 feathers the found subject (x 404 gets alpha), no new job, one History row ' + JSON.stringify({ edge: edge1.ov, calls: c2.length, rows2 }))
  // Words from the panel: + > Words… opens a field; Find adds the shape and asks for "sky" (top 80 px).
  // Refine Edge then snaps that straight, soft-free band to the picture: the grey above the red
  // disc (no edge in the picture there) keeps alpha, measured against Refine 0.
  await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.waitForTimeout(80)
  await PL.page.click(q('[data-testid="fw-mask-new-menu"] [data-kind="words"]')); await PL.page.waitForTimeout(80)
  await PL.page.fill(q('[data-testid="fw-mask-words-input"]'), '  sky  '); await PL.page.keyboard.press('Enter')
  await settle(new Function(`return (${kAt(1)}).status === 'found'`), null)
  await PL.page.waitForTimeout(350)
  const sw = await state(), sk = sw.masks && sw.masks[1] && sw.masks[1].components[0], skyIn = await px(300, 40), skyOut = await px(300, 120), cw = await calls()
  await PL.page.fill(q('[data-testid="fw-mask-refine"] input'), '100'); await PL.page.keyboard.press('Enter')
  await settle(() => ((((window.__fake.bridge.state.develop || {}).masks) || [])[1] || {}).refine === 100, null)
  await PL.page.waitForTimeout(400)
  const rIn = await px(300, 40), rDisc = await px(300, 150), cw2 = await calls(), rowsW = await lastRows(1)
  PL.step(sk && sk.kind === 'words' && sk.text === 'sky' && sk.status === 'found' && cw[cw.length - 1] === 'text:sky' && skyIn.ov[3] > 100 && skyOut.ov[3] === 0 && rIn.ov[3] > 60 && cw2.length === cw.length && /Refine Edge\*$/.test(rowsW[0] || ''),
    'MASK AI Words… from the panel: the field finds "sky" (trimmed), the top band is red, below it clear; Refine Edge 100 keeps the flat grey selected, no new job, one History row ' + JSON.stringify({ sk, calls: cw.slice(-1), skyIn: skyIn.ov, skyOut: skyOut.ov, refIn: rIn.ov, refDisc: rDisc.ov, rowsW }))
  await PL.page.click(q('[data-testid="fw-mask-row"][data-id="2"] [data-testid="fw-mask-delete"]'))
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 1, null)
  await PL.page.click(q('[data-testid="fw-mask-row"][data-id="1"] [data-testid="fw-mask-pick"]')); await PL.page.waitForTimeout(100)
  // Object: + > Object… then a click on the picture is a point, Alt+click a point left out.
  await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.waitForTimeout(80)
  await PL.page.click(q('[data-testid="fw-mask-new-menu"] [data-kind="object"]')); await PL.page.waitForTimeout(80)
  await PL.shot('mask-ai-object-pick')
  const picking = await PL.page.evaluate(s => ({ line: (document.querySelector(s + '[data-testid="fw-mask-picking"] .fw-grow') || {}).textContent || '', tool: (document.querySelector(s + '[data-testid="fim-stage"]') || { dataset: {} }).dataset.tool }), IM)
  const G = await geo(), n0 = (await calls()).length
  await PL.page.mouse.click(G.x + 300.5 * G.s, G.y + 200.5 * G.s)
  await settle(new Function(`return (${kAt(1)}).status === 'found'`), null)
  const c3 = await calls(), s3 = await state()
  await PL.page.keyboard.down('Alt'); await PL.page.mouse.click(G.x + 350.5 * G.s, G.y + 200.5 * G.s); await PL.page.keyboard.up('Alt')
  await settle(new Function(`const k = ${kAt(1)}; return k.points && k.points.length === 2 && k.status === 'found'`), null)
  const c4 = await calls(), s4 = await state()
  const p1 = s3.masks && s3.masks[1] && s3.masks[1].components[0], p2 = s4.masks && s4.masks[1] && s4.masks[1].components[0]
  PL.step(picking.line === 'No object picked' && p1 && p1.kind === 'object' && p1.points.length === 1 && Math.abs(p1.points[0].x - 0.5) < 0.004 && c3.length === n0 + 1 && c3[n0] === 'points:[{"x":300,"y":200,"label":1}]' && p2 && p2.points && p2.points[1].label === 0 && /^points:\[\{"x":300,"y":200,"label":1\},\{"x":35[01],"y":200,"label":0\}\]$/.test(c4[n0 + 1] || '') && s4.masks.length === 2,
    'MASK AI Object: + > Object… asks for a click; a click on the picture is a kept point (picture px 300, 200), Alt+click a point left out (label 0) on the same shape, each found again ' + JSON.stringify({ picking, p1, p2, calls: c4.slice(n0) }))
  await PL.page.locator(IM + '[data-testid="fim-stage"]').focus(); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(80)
  const picked = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-mask-picking"]')), IM)
  // Words that find nothing fail with a reason and a Retry; the engine off says so.
  const keep2 = (await state()).masks, n1 = (await calls()).length
  const aw = await agent('set_develop_masks', { masks: [...keep2.map(m => ({ id: m.id, components: m.components.map(k => { const c = { ...k }; delete c.status; delete c.reason; return c }), local: m.local })), { name: 'Dog', components: [{ kind: 'words', text: 'a dog' }], local: { exposure: 1 } }] })
  await settle(new Function(`return (${kAt(2)}).status === 'failed'`), null)
  const s5 = await state(), c5 = await calls()
  await PL.shot('mask-ai-failed')
  const rowGeo = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-mask-row"]')].map(r => { const f = r.querySelector('.fw-faint'), t = r.querySelector('[data-testid="fw-mask-thumb"]'), b = r.querySelector('.fw-mask-pick>b'); const lh = parseFloat(getComputedStyle(f).lineHeight) || 18; return { h: Math.round(r.getBoundingClientRect().height), lines: Math.round(f.getBoundingClientRect().height / lh), textW: Math.round(f.getBoundingClientRect().width), thumbTop: Math.round(t.getBoundingClientRect().top - r.getBoundingClientRect().top) } }), IM)

  const retry = await PL.page.evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fw-mask-row"]')][2]; return r ? { btn: Boolean(r.querySelector('[data-testid="fw-mask-retry"]')), text: r.querySelector('.fw-faint').textContent } : null }, IM)
  await PL.page.evaluate(() => { window.__fake.aim.mode = 'down' })
  const rc = await PL.page.click(q('[data-testid="fw-mask-row"][data-id="3"] [data-testid="fw-mask-retry"]'), { timeout: 3000 }).then(() => 'ok', e => String(e.message).slice(0, 200))
  await settle(new Function(`return (${kAt(2)}).reason === 'Image engine off'`), null)
  const s6 = await state(), c6 = await calls()
  await PL.page.evaluate(() => { window.__fake.aim.mode = 'ok' })
  const w5 = s5.masks && s5.masks[2] && s5.masks[2].components[0], w6 = s6.masks && s6.masks[2] && s6.masks[2].components[0]
  PL.step(rowGeo.length === 3 && rowGeo.every(r => r.lines === 1 && r.h === rowGeo[0].h && r.thumbTop === rowGeo[0].thumbTop),
    'MASK list rows keep one height: a long failure reads on one line (full text in its tooltip), every preview sits at the same place ' + JSON.stringify(rowGeo))
  PL.step(!picked && aw && aw.ok && s5.masks[0].components[0].status === 'found' && s5.masks[1].components[0].status === 'found' && c5.length === n1 + 1 && c5[n1] === 'text:a dog' && w5 && w5.status === 'failed' && w5.reason === 'Nothing found for these words.' && retry && retry.btn && retry.text === 'Nothing found for these words.' && c6.length === n1 + 2 && w6 && w6.reason === 'Image engine off',
    'MASK AI words via the agent: the kept AI shapes keep their found answer (no new job), "a dog" finds nothing -> failed: its row (not selected) says why and offers Retry; Retry with the engine off says so; Esc ended Object ' + JSON.stringify({ picked, aw: aw && aw.ok, calls: c5, w5, retry, w6, rc, c6: c6.length }))
  // The saved picture holds only the sha of a found answer (small); the PNG is kept by mask-segs.js.
  await settle(() => { const all = window.__keptDev() || {}; return Object.values(all).some(v => v && v.dev && Array.isArray(v.dev.masks) && v.dev.masks.length === 3) }, null)
  const kept2 = await PL.page.evaluate(() => {
    const all = Object.values(window.__keptDev() || {}).find(v => v && v.dev && v.dev.masks && v.dev.masks.length === 3)
    const k = all && all.dev.masks[0].components[0]
    return { seg: k && k.seg, segFor: k && k.segFor, chars: JSON.stringify(all || {}).length }
  })
  // The store itself on a file:// page (the desktop renderer's origin; about:blank has no IndexedDB):
  // put, then a fresh page (new module memory) loads it back from IndexedDB and samples it.
  const segSrc = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../desktop/film-suite/src/image/develop/mask-segs.js'), 'utf8') + '\nwindow.__segs = { segPut, segLoad, segReady, segSample }\n'
  const blank = require('node:path').join(process.env.TMPDIR || require('node:os').tmpdir(), 'fs-segs-probe.html')
  require('node:fs').writeFileSync(blank, '<html><body></body></html>')
  const ctx2 = await PL.page.context().browser().newContext()
  const open2 = async () => { const p = await ctx2.newPage(); await p.goto(require('node:url').pathToFileURL(blank).href); await p.addScriptTag({ type: 'module', content: segSrc }); await p.waitForFunction(() => Boolean(window.__segs)); return p }
  const pa = await open2()
  const put = await pa.evaluate(async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 60, 40); g.fillStyle = '#fff'; g.fillRect(0, 0, 30, 40); const b64 = c.toDataURL('image/png').split(',')[1]; await window.__segs.segPut('a'.repeat(64), b64); await new Promise(r => setTimeout(r, 300)); return window.__segs.segReady('a'.repeat(64)) })
  await pa.close()
  const pb = await open2()
  const back = await pb.evaluate(async () => { const S = window.__segs, sha = 'a'.repeat(64), before = S.segReady(sha), ok = await S.segLoad(sha), out = new Float32Array(6 * 4); S.segSample(sha, 6, 4, out); return { before, ok, left: out[0], right: out[5], gone: await S.segLoad('b'.repeat(64)) } })
  await ctx2.close()
  PL.step(/^[0-9a-f]{64}$/.test(kept2.seg || '') && /^[0-9a-f]{8}$/.test(kept2.segFor || '') && kept2.chars < 4000 && put && back.before === false && back.ok === true && back.left === 1 && back.right === 0 && back.gone === false,
    'MASK AI answers are kept by sha256: the saved picture holds only the sha (small); on the desktop origin the PNG survives a reload (IndexedDB) and samples back, an unknown sha is reported gone ' + JSON.stringify({ kept2, put, back }))
  // What the engine can run: asked when the + menu opens. Words lacking a node is held back with its
  // reason, Subject stays; the engine off holds every AI kind back; no answer (404) holds nothing back.
  const menuOff = () => PL.page.evaluate(s => Object.fromEntries([...document.querySelectorAll(s + '[data-testid="fw-mask-new-menu"] [role=menuitem]')].map(b => [b.dataset.kind, b.getAttribute('aria-disabled') === 'true' ? b.title : ''])), IM)
  const openMenu = async () => { if (await PL.page.$(q('[data-testid="fw-mask-new-menu"]'))) await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.click(q('[data-testid="fw-mask-new"]')); await PL.page.waitForTimeout(300) }
  const askedA = await PL.page.evaluate(() => window.__fake.aim.capsAsked || 0)
  await PL.page.evaluate(() => { window.__fake.aim.caps = { schema: 'studio.image-mask-capabilities/1', engine: 'on', kinds: { subject: { ok: true }, background: { ok: true }, object: { ok: true }, words: { ok: false, missing: 'CLIPTextEncode node' }, sky: { ok: false, missing: 'CLIPTextEncode node' } } } })
  await openMenu(); const capOn = await menuOff()
  await PL.page.click(q('[data-testid="fw-mask-new-menu"] [data-kind="words"]'), { force: true }); await PL.page.waitForTimeout(80)
  const wordsHeld = await PL.page.evaluate(s => !document.querySelector(s + '[data-testid="fw-mask-words-input"]'), IM)
  await PL.page.keyboard.press('Escape')
  await PL.page.evaluate(() => { window.__fake.aim.caps = { schema: 'studio.image-mask-capabilities/1', engine: 'off', kinds: {} } })
  await openMenu(); const capOff = await menuOff(); await PL.page.keyboard.press('Escape')
  await PL.page.evaluate(() => { window.__fake.aim.caps = null })
  await openMenu(); const capNone = await menuOff(); await PL.page.keyboard.press('Escape')
  const askedB = await PL.page.evaluate(() => window.__fake.aim.capsAsked || 0)
  if (await PL.page.$(q('[data-testid="fw-mask-new-menu"]'))) await PL.page.click(q('[data-testid="fw-mask-new"]'))
  PL.step(capOn.words === 'Needs CLIPTextEncode node in the image engine.' && capOn.sky === capOn.words && capOn.subject === '' && capOn.object === '' && capOn.radial === '' && wordsHeld &&
    capOff.subject === 'Image engine off' && capOff.words === 'Image engine off' && capOff.radial === '' && Object.values(capNone).every(v => v === '') && askedB - askedA >= 3,
    'MASK AI capabilities: the + menu asks the engine; a kind lacking a part is held back with what it needs, the engine off holds back every AI kind (not the shapes), no answer holds nothing back ' + JSON.stringify({ capOn, capOff, capNone, asked: askedB - askedA }))
  await agent('reset_develop')
  await settle(() => !(window.__fake.bridge.state.develop || {}).masks, null)
  }
}
