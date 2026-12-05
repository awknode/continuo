'use strict'
// Film Suite page-live section CROPB (its own shard, --only CropB): Edit > Crop P3b on R3's synthetic
// 600 x 400 picture (red disc r 100 at 300,200 on #777 grey, red square 520..560 x 20..60).
// Item 1 Straighten: the Angle slider (-45..45, 0.01, double-click resets), the Straighten tool (a line
// along a tilted horizon sets the angle), Constrain to image (no empty corner, pixel probe), the GPU
// turn, a radial mask that stays on the disc. Later items add their steps below.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  await PL.page.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const settle = (fn, arg, ms = 4000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const crop = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).crop) || null)
  const NOC = { x: 0, y: 0, w: 1, h: 1, angle: 0, rot: 0, flip: false, px: { x: 0, y: 0, w: 600, h: 400 } }
  const lastRows = n => PL.page.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent), [IM, n])
  const focus = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focus(); await PL.page.keyboard.press(k); await PL.page.waitForTimeout(150) }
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
  // The stage's mapping (data-geo: left, top, scale; data-view: the affine picture px -> view px, view w, h, framed).
  const stage = () => PL.page.evaluate(s => {
    const hit = document.querySelector(s + '[data-testid="fw-edit-hit"]'), r = hit.getBoundingClientRect()
    const [left, top, scale] = (hit.dataset.geo || '0,0,1').split(',').map(Number), v = hit.dataset.view ? hit.dataset.view.split(',').map(Number) : null
    return { x: r.left + left, y: r.top + top, s: scale, m: v ? v.slice(0, 6) : [1, 0, 0, 1, 0, 0], w: v ? v[6] : 600, h: v ? v[7] : 400, framed: v ? v[8] === 1 : false, has: Boolean(v) }
  }, IM)
  // Screen point of a view px (the turned picture as the stage lays it out).
  const scr = (G, vx, vy) => [G.x + vx * G.s, G.y + vy * G.s]
  // The visible stage pixel at a screen point: the topmost picture layer (develop render when on, else the Original) as composited.
  const shotPx = async pts => {
    const buf = await PL.page.screenshot({ type: 'png' })
    const { PNG } = require(require('path').join(process.env.NODE_PATH, 'pngjs'))
    const png = PNG.sync.read(buf)
    return pts.map(([x, y]) => { const i = (Math.round(y) * png.width + Math.round(x)) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] })
  }
  // A canvas PNG (the agent's view) decoded to measure sizes and pixels.
  const decode = (b64, pts) => PL.page.evaluate(async ([b64, pts]) => {
    const img = new Image(); img.src = b64.startsWith('data:') ? b64 : 'data:image/png;base64,' + b64; await img.decode()
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    return { w: c.width, h: c.height, px: pts.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data]) }
  }, [b64, pts])
  const near = (a, b, t) => Math.abs(a - b) <= t

  // ---- Item 1: the Angle row (slider + number, its reset) ----
  await key('r')
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-crop"]')), IM)
  const row0 = await PL.page.evaluate(s => {
    const r = document.querySelector(s + '[data-testid="fw-crop"] [data-control="angle"]'); if (!r) return null
    const sl = r.querySelector('input[type=range]'), n = r.querySelector('[data-testid="fw-crop-angle"] input')
    return { min: sl.min, max: sl.max, step: sl.step, value: sl.value, text: n ? n.value : null, h: Math.round(sl.getBoundingClientRect().height), lbl: r.querySelector('.fw-lbl').textContent }
  }, IM)
  PL.step(row0 && row0.min === '-45' && row0.max === '45' && row0.step === '0.01' && row0.value === '0' && row0.text === '0.00°' && row0.lbl === 'Angle',
    'CROPB Angle row: slider -45..45 in 0.01° steps at 0, the number reads 0.00° ' + JSON.stringify(row0))

  // Typing an angle turns the picture; the frame shrinks so no empty corner shows (Constrain to image).
  await PL.page.fill(q('[data-testid="fw-crop-angle"] input'), '10').catch(() => {}); await PL.page.keyboard.press('Enter')
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.angle === 10 }, null)
  const c1 = await crop(), r1 = await lastRows(1)
  // The largest 600 x 400 frame inside a 600 x 400 picture turned 10° (centre, same aspect, 1 px to spare):
  // s = min((300 - 1) / (300 cos + 200 sin), (200 - 1) / (300 sin + 200 cos)) = 0.7990 -> 479.4 x 319.6 px.
  const t10 = 10 * Math.PI / 180, sWant = Math.min(299 / (300 * Math.cos(t10) + 200 * Math.sin(t10)), 199 / (300 * Math.sin(t10) + 200 * Math.cos(t10)))
  PL.step(c1 && c1.angle === 10 && near(c1.w, sWant, 0.002) && near(c1.h, sWant, 0.002) && near(c1.x + c1.w / 2, 0.5, 1e-4) && c1.px && near(c1.px.w, 600 * sWant, 1) && JSON.stringify(r1) === '["Straighten"]',
    'CROPB Angle 10°: the frame keeps centre and aspect and shrinks to ' + (600 * sWant).toFixed(1) + ' × ' + (400 * sWant).toFixed(1) + ' px (Constrain to image), one "Straighten" row ' + JSON.stringify({ c1, r1, sWant }))
  // Pixel probe: in Crop mode the stage shows the turned picture; the four corners of the frame are picture, not the empty canvas.
  await PL.page.mouse.move(5, 5); await PL.page.waitForTimeout(200)
  let G = await stage()
  // 6 screen px inside each frame corner (past the 4 px corner bracket): picture grey #777 (119), never the canvas.
  const inset = 6 / G.s
  const cc1 = c1 || NOC
  const fr = { x0: cc1.x * G.w + inset, y0: cc1.y * G.h + inset, x1: (cc1.x + cc1.w) * G.w - inset, y1: (cc1.y + cc1.h) * G.h - inset }
  const corners = await shotPx([scr(G, fr.x0, fr.y0), scr(G, fr.x1, fr.y0), scr(G, fr.x0, fr.y1), scr(G, fr.x1, fr.y1), scr(G, 2, 2)])
  // Control: the picture's old corner (view 2, 2) lies off the turned picture, dimmed canvas (< 20).
  PL.step(G.has && !G.framed && corners.slice(0, 4).every(p => near(p[0], 119, 6) && near(p[2], 119, 6)) && corners[4][0] < 20,
    'CROPB no empty corner (pixel probe): 6 px inside each frame corner the stage shows the picture grey 119; the old picture corner, off the turned picture, is empty canvas ' + JSON.stringify({ corners, G: { s: G.s, w: G.w, h: G.h } }))
  await PL.shot('cropb-angle-10')

  // Double-click on the label resets the angle (one row), the frame returns to the whole picture.
  await PL.page.dblclick(q('[data-testid="fw-crop"] [data-control="angle"] .fw-lbl')).catch(() => {})
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return !c || !c.angle }, null)
  const c2 = await crop(), r2 = await lastRows(1)
  PL.step(!c2 && JSON.stringify(r2) === '["Straighten"]', 'CROPB double-click on Angle resets: no angle, the whole picture again ' + JSON.stringify({ c2, r2 }))

  // A slider drag is one History row and follows the pointer.
  const n3 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length, IM)
  const sl = await PL.page.locator(q('[data-testid="fw-crop"] [data-control="angle"] input[type=range]')).boundingBox().catch(() => null) || { x: 0, y: 0, width: 0, height: 0 }
  await PL.page.mouse.move(sl.x + sl.width / 2, sl.y + sl.height / 2); await PL.page.mouse.down()
  for (let i = 1; i <= 8; i += 1) { await PL.page.mouse.move(sl.x + sl.width / 2 + i * sl.width / 80, sl.y + sl.height / 2); await PL.page.waitForTimeout(16) }
  await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.angle >= 8 }, null)
  const c3 = await crop(), r3 = await lastRows(1), n3b = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length, IM)
  // 8 moves of 1/80 of the track = 1/10 of 90° = 9° (the thumb's own width costs a little).
  PL.step(c3 && c3.angle >= 8 && c3.angle <= 9.6 && JSON.stringify(r3) === '["Straighten"]' && n3b === n3 + 1,
    'CROPB Angle slider drag: ' + (c3 && c3.angle) + '° in one History row ' + JSON.stringify({ c3, r3, rows: [n3, n3b] }))
  await PL.page.dblclick(q('[data-testid="fw-crop"] [data-control="angle"] .fw-devrow-track')).catch(() => {})
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)

  // ---- Straighten tool: a line along a horizon tilted by atan(30 / 400) = 4.29° levels the picture ----
  await PL.page.click(q('[data-testid="fw-crop-level"]')).catch(() => {})
  const lvOn = await PL.page.getAttribute(q('[data-testid="fw-crop-level"]'), 'aria-pressed').catch(() => null)
  G = await stage()
  const [ax, ay] = scr(G, 100, 230), [bx, by] = scr(G, 500, 200)
  await PL.page.mouse.move(ax, ay); await PL.page.mouse.down()
  for (let i = 1; i <= 8; i += 1) { await PL.page.mouse.move(ax + (bx - ax) * i / 8, ay + (by - ay) * i / 8); await PL.page.waitForTimeout(16) }
  await PL.page.mouse.up(); await PL.page.waitForTimeout(300)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.angle }, null)
  const c4 = await crop(), r4 = await lastRows(1), lvOff = await PL.page.getAttribute(q('[data-testid="fw-crop-level"]'), 'aria-pressed').catch(() => null)
  const want4 = Math.round(Math.atan2(30, 400) * 180 / Math.PI * 100) / 100
  PL.step(lvOn === 'true' && c4 && near(c4.angle, want4, 0.06) && JSON.stringify(r4) === '["Straighten"]' && lvOff === 'false',
    'CROPB Straighten tool: the drawn line (rising 30 px over 400 px) sets the angle to +' + want4 + '° (measured ' + (c4 && c4.angle) + '°), one row, the tool ends ' + JSON.stringify({ c4, r4, lvOn, lvOff }))
  await PL.shot('cropb-straighten')

  // ---- GPU turn, exact pixels: the agent's view of the crop equals the turned picture ----
  const a5 = await agent('set_edit_crop', { angle: 30 })
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.angle === 30 }, null)
  const c5 = await crop()
  const v5 = await agent('view_edit', { edge: 2048 })
  const view5 = await PL.page.evaluate(() => { const v = Object.values(window.__fake.bridge.views || {}).slice(-1)[0]; return v ? v.data_url : null })
  // Picture px of the red disc centre (300, 200) and of the red square (540, 40) in the turned crop.
  const p5 = (c5 && c5.px) || NOC.px
  const fwd = (x, y) => { const t = 30 * Math.PI / 180, co = Math.cos(t), si = Math.sin(t), dx = x - 300, dy = y - 200; return [300 + co * dx - si * dy - p5.x, 200 + si * dx + co * dy - p5.y] }
  const m5 = view5 ? await decode(view5, [fwd(300, 200), fwd(300, 280), fwd(200, 120).map(v => v)]) : null
  PL.step(a5 && a5.ok && a5.applied.crop && a5.applied.crop.angle === 30 && c5 && c5.px && m5 && m5.w === c5.px.w && m5.h === c5.px.h && m5.px[0][0] > 170 && m5.px[0][1] < 80 && m5.px[1][0] > 170 && near(m5.px[2][0], 119, 12) && near(m5.px[2][1], 119, 12),
    'CROPB agent angle 30°: view_edit is the turned crop at ' + (c5 && c5.px && c5.px.w + ' × ' + c5.px.h) + ' px; the disc centre and a point 80 px below it are red, a grey point stays grey ' + JSON.stringify({ a5: a5 && a5.applied, m5, v5: v5 && v5.applied }))

  // ---- Masks stay on the picture: a radial mask at the disc centre (+1 EV) lights the disc after the turn ----
  await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [0.5, 0.5], rx: 0.08, ry: 0.08, feather: 0 }], local: { exposure: 1 } }] })
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 1, null)
  await PL.page.waitForTimeout(500)
  await agent('view_edit', { edge: 2048 })
  const view6 = await PL.page.evaluate(() => { const v = Object.values(window.__fake.bridge.views || {}).slice(-1)[0]; return v ? v.data_url : null })
  // Inside the mask (disc centre) the red is lifted; a red point outside the mask (80 px below, still on the disc) is not.
  const m6 = view6 ? await decode(view6, [fwd(300, 200), fwd(300, 280)]) : null
  PL.step(c5 && c5.angle === 30 && m6 && m5 && m6.px[0][0] >= 240 && m6.px[0][1] > m5.px[0][1] + 20 && near(m6.px[1][0], m5.px[1][0], 6),
    'CROPB mask registration: the radial mask (+1 EV at the picture centre) lights the disc centre where it lands after the 30° turn and leaves the rest of the disc ' + JSON.stringify({ inside: m6 && m6.px[0], outside: m6 && m6.px[1], before: m5 && m5.px }))
  await PL.shot('cropb-mask-30')
  await agent('set_develop_masks', { masks: [] })
  await agent('set_edit_crop', { crop: null, angle: 0 })
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)

  // ---- Item 2: Rotate 90° left / right, Flip horizontal / vertical (Lightroom Photo menu, C1 Rotation & Flip) ----
  // The red square (520..560 x 20..60, centre 540, 40) is the marker: it moves with each turn.
  const viewPx = async pts => { await agent('view_edit', { edge: 2048 }); const v = await PL.page.evaluate(() => { const x = Object.values(window.__fake.bridge.views || {}).slice(-1)[0]; return x ? x.data_url : null }); return v ? decode(v, pts) : null }
  await PL.page.click(q('[data-testid="fw-crop-rot-right"]')).catch(() => {})
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.rot === 1 }, null)
  const k1 = await crop(), kr1 = await lastRows(1)
  await PL.page.mouse.move(5, 5); await PL.page.waitForTimeout(250)
  G = await stage()
  // Clockwise: picture (x, y) -> (H - y, x) = (400 - 40, 540) = (360, 540) in the 400 x 600 turned picture.
  const kp1 = await shotPx([scr(G, 360, 540), scr(G, 40, 540)])
  const kv1 = await viewPx([[360, 540], [40, 540], [200, 300]])
  PL.step(k1 && k1.rot === 1 && k1.px && k1.px.w === 400 && k1.px.h === 600 && JSON.stringify(kr1) === '["Rotate right"]' && G.w === 400 && G.h === 600 && kp1[0][0] > 150 && kp1[0][1] < 90 && near(kp1[1][0], 119, 8)
    && kv1 && kv1.w === 400 && kv1.h === 600 && kv1.px[0][0] > 190 && kv1.px[0][1] < 70 && near(kv1.px[1][0], 119, 6) && kv1.px[2][0] > 190,
    'CROPB Rotate right: the picture is 400 × 600 on the stage and in view_edit, the red square moved to (360, 540), one "Rotate right" row ' + JSON.stringify({ k1, kr1, kp1, kv1 }))
  await PL.shot('cropb-rotate-right')
  // The Rotate row: five 28 px icon buttons in groups 1 + 2 + 2 on the panel's control edge, named for the action and key.
  const rowR = await PL.page.evaluate(s => {
    const b = [...document.querySelectorAll(s + '[data-testid="fw-crop"] .fw-crop-tools > .fw-btn')].map(x => { const r = x.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), n: x.getAttribute('aria-label'), tt: x.title } })
    const edge = [...document.querySelectorAll(s + '[data-testid="fw-crop"] .fw-prow > .fw-pctl')].map(x => Math.round(x.getBoundingClientRect().left))
    return { b, edge: [...new Set(edge)] }
  }, IM)
  const gaps = rowR.b.slice(1).map((x, i) => x.l - (rowR.b[i].l + rowR.b[i].w))
  PL.step(rowR.b.length === 5 && rowR.b.every(x => x.w === 28 && x.h === 28 && x.t === rowR.b[0].t && x.n && x.tt) && JSON.stringify(gaps) === '[10,4,10,4]' && rowR.edge.length === 1 && rowR.b[0].l === rowR.edge[0],
    'CROPB Rotate row: 5 buttons 28 × 28 on one line, gaps 10 · 4 · 10 · 4 px (groups Straighten | Rotate | Flip), on the control edge ' + JSON.stringify({ rowR, gaps }))
  // ] / [ in Crop turn again: right then left is back to one quarter turn; two lefts from there are three.
  await key(']')
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.rot === 2 }, null)
  const k2a = await crop()
  await key('[')
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.rot === 1 }, null)
  const k2 = await crop(), kr2 = await lastRows(2)
  await key('[')
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)
  const k3 = await crop()
  PL.step(k2a && k2a.rot === 2 && k2 && k2.rot === 1 && JSON.stringify(kr2) === '["Rotate right","Rotate left"]' && !k3, 'CROPB ] rotates right, [ left (one row each); Rotate left from a quarter turn is the picture as it was ' + JSON.stringify({ k2, kr2, k3 }))
  // Flip horizontal: the square moves to the left (600 - 540 = 60, 40); Flip vertical then: (60, 400 - 40 = 360).
  await PL.page.click(q('[data-testid="fw-crop-flip-h"]')).catch(() => {})
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.flip === true }, null)
  const k4 = await crop(), kv4 = await viewPx([[60, 40], [540, 40]])
  await PL.page.click(q('[data-testid="fw-crop-flip-v"]')).catch(() => {})
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.flip === false && c.rot === 2 }, null)
  const k5 = await crop(), kv5 = await viewPx([[60, 360], [60, 40]]), kr5 = await lastRows(2)
  PL.step(k4 && k4.flip === true && k4.rot === 0 && kv4 && kv4.px[0][0] > 190 && near(kv4.px[1][0], 119, 6) && k5 && k5.rot === 2 && kv5 && kv5.px[0][0] > 190 && near(kv5.px[1][0], 119, 6) && JSON.stringify(kr5) === '["Flip horizontal","Flip vertical"]',
    'CROPB Flip horizontal moves the square to (60, 40); Flip vertical then to (60, 360) (= a half turn); one row each ' + JSON.stringify({ k4, kv4, k5, kv5, kr5 }))
  // Masks follow: a radial mask on the square (+1 EV) lights the square where it now is.
  await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [540 / 600, 40 / 400], rx: 0.03, ry: 0.03, feather: 0 }], local: { exposure: 1 } }] })
  await settle(() => ((window.__fake.bridge.state.develop || {}).masks || []).length === 1, null)
  await PL.page.waitForTimeout(500)
  const kv6 = await viewPx([[60, 360], [300, 200]])
  PL.step(k5 && k5.rot === 2 && kv6 && kv5 && kv6.px[0][0] >= 240 && kv6.px[0][1] > kv5.px[0][1] + 20 && near(kv6.px[1][0], 204, 8),
    'CROPB mask follows the half turn: the radial mask set on the square (picture 540, 40) lights it at (60, 360) after the turn ' + JSON.stringify({ kv6, before: kv5 && kv5.px[0] }))
  await agent('set_develop_masks', { masks: [] })
  // The agent: rotate and flip in one call give the panel's result (a quarter turn left + mirror = rot 3 then flip).
  const a7 = await agent('set_edit_crop', { crop: null, rotate: 'left', flip: 'horizontal' })
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.rot !== 2 }, null)
  const k7 = await crop(), kr7 = await lastRows(1)
  await agent('set_edit_crop', { crop: null }); await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)
  await agent('set_edit_crop', { rotate: 'right' }); await agent('set_edit_crop', { rotate: 'right' }); await agent('set_edit_crop', { rotate: 'right' })
  await PL.page.click(q('[data-testid="fw-crop-flip-h"]')).catch(() => {})
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.flip }, null)
  const k8 = await crop()
  PL.step(a7 && a7.ok && k7 && JSON.stringify(kr7) === '["Reset crop + Rotate left + Flip horizontal (Hermes)"]' && k8 && k7 && k7.px && k8.px && k7.rot === k8.rot && k7.flip === k8.flip && k7.px.w === k8.px.w && k7.px.h === k8.px.h,
    'CROPB agent rotate + flip equals the panel: set_edit_crop {crop: null, rotate: left, flip: horizontal} = Reset crop, three Rotate right, Flip horizontal ' + JSON.stringify({ a7: a7 && a7.applied, k7, k8, kr7 }))
  await agent('set_edit_crop', { crop: null, angle: 0 })
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)

  // ---- Item 3: W x H fields in px (Photoshop / Capture One crop size); the aspect lock is kept ----
  // A missing field (an older bundle) fails the steps below; no key goes to whatever has focus then.
  const typeWH = async (which, v) => { const ok = await PL.page.fill(q(`[data-testid="fw-crop-${which}"] input`), String(v), { timeout: 2000 }).then(() => true, () => false); if (ok) await PL.page.keyboard.press('Tab'); await PL.page.waitForTimeout(200) }
  const wh = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-crop-size"] input')].map(i => i.value), IM)
  const wh0 = await wh()
  await typeWH('w', 300)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.w === 300 }, null)
  const s1 = await crop(), sr1 = await lastRows(1), wh1 = await wh()
  // Free: W 300 keeps H 400 and the centre (x 150..450).
  PL.step(JSON.stringify(wh0) === '["600","400"]' && s1 && s1.px && s1.px.x === 150 && s1.px.w === 300 && s1.px.y === 0 && s1.px.h === 400 && JSON.stringify(sr1) === '["Crop size"]' && JSON.stringify(wh1) === '["300","400"]',
    'CROPB W field: typing W 300 (free) gives a 300 × 400 px crop around the centre (x 150), the fields read 300 × 400, one "Crop size" row ' + JSON.stringify({ wh0, s1, sr1, wh1 }))
  // 16 : 9 locked: H 180 makes W 320 (= 180 x 16 / 9), centred on the frame centre (300, 200).
  await PL.page.selectOption(q('[data-testid="fw-crop-aspect"] select'), '16:9').catch(() => {}); await PL.page.waitForTimeout(200)
  await typeWH('h', 180)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.h === 180 }, null)
  const s2 = await crop(), wh2 = await wh()
  // A W larger than the picture with the lock: both sides shrink to fit (600 x 338, the 16 : 9 inside 600 x 400).
  await typeWH('w', 5000)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.w === 600 }, null)
  const s3 = await crop(), wh3 = await wh()
  PL.step(s2 && s2.px && s2.px.w === 320 && s2.px.h === 180 && s2.px.x === 140 && s2.px.y === 110 && JSON.stringify(wh2) === '["320","180"]' && s3 && s3.px && s3.px.w === 600 && Math.abs(s3.px.h - 338) <= 1 && JSON.stringify(wh3) === `["600","${s3.px.h}"]`,
    'CROPB H field with 16 : 9: H 180 gives 320 × 180 px centred at (300, 200); W 5000 is held to the picture, 600 × 338 px, aspect kept ' + JSON.stringify({ s2, wh2, s3, wh3 }))
  await PL.page.selectOption(q('[data-testid="fw-crop-aspect"] select'), 'free').catch(() => {}); await PL.page.waitForTimeout(150)
  // On a turned picture a size that would show an empty corner shrinks about its centre (Constrain to image).
  await agent('set_edit_crop', { crop: null, angle: 10 })
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.angle === 10 }, null)
  await typeWH('w', 590)
  await PL.page.waitForTimeout(300)
  const s4 = await crop()
  await PL.page.mouse.move(5, 5); await PL.page.waitForTimeout(200)
  G = await stage()
  const cc4 = s4 || NOC, in4 = 6 / G.s
  const k4p = await shotPx([scr(G, cc4.x * G.w + in4, cc4.y * G.h + in4), scr(G, (cc4.x + cc4.w) * G.w - in4, (cc4.y + cc4.h) * G.h - in4)])
  PL.step(s4 && s4.angle === 10 && s4.px && s4.px.w < 590 && s4.px.w > 470 && k4p.every(p => near(p[0], 119, 6)),
    'CROPB W 590 at 10°: the frame is held at ' + (s4 && s4.px && s4.px.w) + ' px so no empty corner shows (pixel probe 119 grey in two corners) ' + JSON.stringify({ s4, k4p }))
  // The agent: size {w, h} gives the panel's result (W then H typed, free aspect).
  await agent('set_edit_crop', { crop: null, angle: 0 })
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)
  await typeWH('w', 250); await typeWH('h', 150)
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.h === 150 }, null)
  const s5 = await crop()
  await agent('set_edit_crop', { crop: null })
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)
  const a6 = await agent('set_edit_crop', { size: { w: 250, h: 150 } })
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.h === 150 }, null)
  const s6 = await crop(), sr6 = await lastRows(1)
  PL.step(a6 && a6.ok && s5 && s6 && JSON.stringify(s5.px) === JSON.stringify(s6.px) && JSON.stringify(s6.px) === '{"x":175,"y":125,"w":250,"h":150}' && JSON.stringify(sr6) === '["Crop size (Hermes)"]',
    'CROPB agent size {w: 250, h: 150} equals typing W 250, H 150: 250 × 150 px at (175, 125) ' + JSON.stringify({ s5, s6, sr6, a6: a6 && a6.applied }))
  await PL.shot('cropb-size')
  // The Size row: W and H share the row equally from the control edge to the Aspect menu's right edge, the unit shows.
  const lw = await PL.page.evaluate(s => {
    const R = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) } }
    const f = [...document.querySelectorAll(s + '[data-testid="fw-crop-size"] > .fw-num')].map(R), sel = document.querySelector(s + '[data-testid="fw-crop-aspect"] select')
    const u = [...document.querySelectorAll(s + '[data-testid="fw-crop-size"] > .fw-wh-x')].map(e => e.textContent + ':' + R(e).w)
    return { f, sel: sel ? R(sel) : null, u }
  }, IM)
  PL.step(lw.f.length === 2 && lw.sel && lw.f[0].l === lw.sel.l && Math.abs(lw.f[0].w - lw.f[1].w) <= 1 && lw.f[1].r <= lw.sel.r && lw.u.length === 2 && lw.u[1].startsWith('px:') && Number(lw.u[1].split(':')[1]) > 8,
    'CROPB Size row: W and H equal width, from the control edge, inside the Aspect menu right edge, "px" shown ' + JSON.stringify(lw))
  await agent('set_edit_crop', { crop: null })
  await settle(() => !(window.__fake.bridge.state.develop || {}).crop, null)
  await key('Enter')
}
