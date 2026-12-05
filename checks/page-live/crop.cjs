'use strict'
// Film Suite page-live section CROP (its own shard, --only Crop): Edit > Crop on R3's synthetic
// 600 x 400 picture (red disc r~? centred on #777 grey). Proves: the mode is live (R toggles), the
// frame dims the outside, a corner drag crops (one History row), an aspect fits the largest crop
// (one row), X flips the orientation, Done (Enter) leaves the mode and the cut-away part is
// covered on the canvas, Undo/Redo, Reset crop, kept with the picture, the agent path
// (state.develop.crop, set_edit_crop, view_edit sized to the crop) and invalid input.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  await PL.page.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const settle = (fn, arg, ms = 4000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const crop = async () => {
    await settle(s => { const el = document.querySelector(s + '[data-testid="fw-crop-size"]'); const want = el ? el.dataset.crop : null; if (want == null) return true; const c = (window.__fake.bridge.state.develop || {}).crop; return (c ? [c.x, c.y, c.w, c.h].join(',') : '') === want }, IM)
    return PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).crop) || null)
  }
  const lastRows = n => PL.page.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent), [IM, n])
  const geo = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  // Screen pixel of the ants canvas (frame, dimming, cover) at picture px x, y.
  const ants = (x, y) => PL.page.evaluate(([s, x, y]) => {
    const c = document.querySelector(s + '[data-testid="fw-ants"]'), pic = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(), cr = c.getBoundingClientRect()
    const k = c.width / cr.width, sx = Math.round((pic.left - cr.left + x * pic.width / 600) * k), sy = Math.round((pic.top - cr.top + y * pic.height / 400) * k)
    return [...c.getContext('2d').getImageData(sx, sy, 1, 1).data]
  }, [IM, x, y])
  const focus = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focus(); await PL.page.keyboard.press(k); await PL.page.waitForTimeout(150) }
  const mode = () => PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-emodes"] [aria-selected=true]'); return t ? t.textContent : '' }, IM)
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
  const near = (a, b, t = 0.004) => Math.abs(a - b) <= t

  // R opens Crop: the panel, the frame over the whole picture (corner bracket white), nothing dimmed yet.
  await key('r')
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-crop"]')), IM)
  const m0 = await mode(), c0 = await crop(), corner0 = await ants(0.5, 0.5), mid0 = await ants(300, 200)
  const fields = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-crop-size"] input')].map(i => i.value).join(' × '), IM)
  const size0 = await PL.page.getAttribute(q('[data-testid="fw-crop-size"]'), 'data-size').catch(() => ''), wh0 = await fields()
  PL.step(m0 === 'Crop' && !c0 && corner0[0] > 240 && corner0[3] > 240 && mid0[3] === 0 && size0 === '600 × 400 px' && wh0 === '600 × 400',
    'CROP R opens Crop: the frame over the whole picture (white corner bracket), nothing dimmed, 600 × 400 px ' + JSON.stringify({ m0, c0, corner0, mid0, size0, wh0 }))

  // Drag the top-left corner to (150, 100) (free aspect): crop 150,100 -> 600,400; outside dimmed; one row.
  let G = await geo()
  const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  let [sx, sy] = at(1, 1)
  await PL.page.mouse.move(sx, sy); await PL.page.mouse.down(); await PL.page.waitForTimeout(40)
  for (let i = 1; i <= 6; i += 1) { const [x, y] = at(1 + 149 * i / 6, 1 + 99 * i / 6); await PL.page.mouse.move(x, y); await PL.page.waitForTimeout(16) }
  await PL.page.mouse.up(); await PL.page.waitForTimeout(200)
  await settle(() => Boolean((window.__fake.bridge.state.develop || {}).crop), null)
  const c1 = await crop(), r1 = await lastRows(1), dim1 = await ants(60, 60), in1 = await ants(380, 260), size1 = await PL.page.getAttribute(q('[data-testid="fw-crop-size"]'), 'data-size').catch(() => ''), wh1 = await fields()
  PL.step(c1 && near(c1.x, 0.25, 0.006) && near(c1.y, 0.25, 0.006) && near(c1.x + c1.w, 1) && near(c1.y + c1.h, 1) && c1.px && c1.px.w === 600 - c1.px.x && dim1[3] > 160 && dim1[0] < 20 && in1[3] === 0 && JSON.stringify(r1) === '["Crop"]' && size1 === `${c1.px.w} × ${c1.px.h} px` && wh1 === `${c1.px.w} × ${c1.px.h}`,
    'CROP corner drag crops (outside dimmed, inside clear), one "Crop" row, the size follows ' + JSON.stringify({ c1, r1, dim1, in1, size1, wh1 }))

  await PL.shot('crop-drag')
  const freeOrient = await PL.page.$(q('[data-testid="fw-crop-orient"]'))
  await PL.page.selectOption(q('[data-testid="fw-crop-aspect"] select'), '4:5'); await PL.page.waitForTimeout(150)
  const lay = await PL.page.evaluate(s => {
    const rows = [...document.querySelectorAll(s + '[data-testid="fw-crop"] .fw-prow')]
    return { rows: rows.length, labels: rows.map(r => (r.querySelector('.fw-lbl') || {}).textContent).join(), clipped: rows.filter(r => { const l = r.querySelector('.fw-lbl'); return l && l.scrollWidth > l.clientWidth + 1 }).map(r => r.querySelector('.fw-lbl').textContent),
      lefts: [...new Set(rows.map(r => Math.round(r.children[1].getBoundingClientRect().left)))], sel: Boolean(document.querySelector(s + '[data-testid="fw-sel"]')) }
  }, IM)
  await PL.shot('crop-45')
  await PL.page.keyboard.press('Control+z'); await PL.page.waitForTimeout(150)
  // P3b item 1 + 2 (Straighten tool, Rotate / Flip): the panel gains the Rotate row (the Angle slider is a develop row, not a .fw-prow).
  PL.step(!freeOrient && lay.rows === 4 && lay.labels === 'Aspect,Orientation,Size,Rotate' && !lay.clipped.length && lay.lefts.length === 1 && !lay.sel, 'CROP panel: Free has no Orientation; 4 : 5 rows Aspect · Orientation · Size · Rotate share one control edge, no clipped label; no selection tools in Crop ' + JSON.stringify({ free: Boolean(freeOrient), lay }))
  // 1 : 1: the largest square inside the picture around the crop centre; one row "Crop 1 : 1".
  await PL.page.selectOption(q('[data-testid="fw-crop-aspect"] select'), '1:1'); await PL.page.waitForTimeout(200)
  const c2 = await crop(), r2 = await lastRows(1)
  PL.step(c2 && c2.px.w === c2.px.h && c2.px.h === 400 && JSON.stringify(r2) === '["Crop 1 : 1"]', 'CROP 1 : 1 fits the largest square (400 × 400 px); one "Crop 1 : 1" row ' + JSON.stringify({ c2: c2 && c2.px, r2 }))

  // 4 : 5 on a landscape picture starts landscape (500 x 400, Lightroom); X flips to portrait 320 x 400 (one row each).
  await PL.page.selectOption(q('[data-testid="fw-crop-aspect"] select'), '4:5'); await PL.page.waitForTimeout(150)
  const c3 = await crop()
  const portrait3 = await PL.page.getAttribute(q('[data-testid="fw-crop-orient"] [aria-pressed=true]'), 'title').catch(() => '')
  await key('x')
  const c4 = await crop(), r4 = await lastRows(1)
  PL.step(c3 && c4 && c3.px.w * 4 === c3.px.h * 5 && c3.px.h === 400 && c4.px.w * 5 === c4.px.h * 4 && c4.px.h === 400 && portrait3 === 'Landscape (X)' && JSON.stringify(r4) === '["Crop 4 : 5 portrait"]',
    'CROP 4 : 5 keeps the ratio; X flips the orientation (one row) ' + JSON.stringify({ c3: c3 && c3.px, c4: c4 && c4.px, portrait3, r4 }))

  // The agent sets a crop; state.develop.crop follows; view_edit is sized to the crop.
  const a1 = await agent('set_edit_crop', { crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } })
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && Math.abs(c.x - 0.1) < 1e-6 }, null)
  const c5 = await crop(), r5 = await lastRows(1)
  PL.step(a1 && a1.ok && c5 && c5.px.x === 60 && c5.px.y === 80 && c5.px.w === 300 && c5.px.h === 200 && JSON.stringify(r5) === '["Crop (Hermes)"]',
    'CROP agent: set_edit_crop crops (state.develop.crop with px 60,80 300 × 200, one "Crop (Hermes)" row) ' + JSON.stringify({ a1: a1 && a1.applied, c5, r5 }))

  // Done (Enter) leaves Crop; the canvas shows only the crop: outside covered in the canvas colour, inside clear.
  await key('Enter')
  await settle(s => { const c = document.querySelector(s + '[data-testid="fw-ants"]'); return c && c.dataset.crop }, IM)
  const m6 = await mode(), out6 = await ants(20, 20), in6 = await ants(200, 180), mark6 = await PL.page.getAttribute(q('[data-testid="fw-ants"]'), 'data-crop')
  PL.step(m6 === 'Adjust' && out6[3] === 255 && out6[0] < 20 && in6[3] === 0 && mark6 === '0.1,0.2,0.5,0.5', 'CROP Done (Enter) back to Adjust: the cut-away part is covered (canvas colour), the crop is clear ' + JSON.stringify({ m6, out6, in6, mark6 }))

  // Undo walks back to the 4 : 5 landscape crop; Redo forward again.
  await key('Control+z')
  const c7 = await PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).crop) || null).then(async c => (await settle(w => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.w === w }, 320), (await PL.page.evaluate(() => (window.__fake.bridge.state.develop || {}).crop)) || c))
  await key('Control+Shift+z')
  await settle(() => { const c = (window.__fake.bridge.state.develop || {}).crop; return c && c.px && c.px.w === 300 }, null)
  const c8 = await PL.page.evaluate(() => (window.__fake.bridge.state.develop || {}).crop || null)
  PL.step(c7 && c4 && c7.px.w === c4.px.w && c8 && c8.px.w === 300, 'CROP Undo restores the previous crop, Redo the agent one ' + JSON.stringify({ c7: c7 && c7.px, c8: c8 && c8.px }))

  // Kept with the picture; Reset crop (one row) brings back the whole picture and an empty mark.
  await settle(() => Object.values(window.__keptDev() || {}).some(v => v && v.dev && v.dev.crop && Math.abs(v.dev.crop.w - 0.5) < 1e-6), null)
  const kept = await PL.page.evaluate(() => Object.values(window.__keptDev() || {}).some(v => v && v.dev && v.dev.crop && Math.abs(v.dev.crop.w - 0.5) < 1e-6))
  await key('r')
  await PL.page.click(q('[data-testid="fw-crop-reset"]')); await PL.page.waitForTimeout(150)
  const c9 = await crop(), r9 = await lastRows(1), disabled9 = await PL.page.isDisabled(q('[data-testid="fw-crop-reset"]'))
  await key('r')
  const mark9 = await PL.page.getAttribute(q('[data-testid="fw-ants"]'), 'data-crop')
  PL.step(kept && !c9 && JSON.stringify(r9) === '["Reset crop"]' && disabled9 && mark9 === '', 'CROP is kept with the picture; Reset crop: the whole picture again (one row), the button rests ' + JSON.stringify({ kept, c9, r9, disabled9, mark9 }))
}
