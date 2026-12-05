'use strict'
// Film Suite page-live section NR (lane nr, --only Nr): noise reduction on the GPU. Runs after the
// R3 set-up on its own synthetic 600 x 400 noisy picture (no private pictures in checks): a grey
// field and a red patch, both with deterministic per-channel noise. Proves: a Noise / Color Noise
// slider drag renders exactly while the pointer is down (the draft equals the settled render bit
// for bit and is already noise-reduced), the agent's set_develop with the same values draws the
// same pixels as the UI, and a Temp drag with every plane in use (local tone, clarity, texture,
// dehaze) is exact while dragging too (planes on the GPU).
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  const P = PL.page
  await P.setViewportSize({ width: 1920, height: 1080 })
  await PL.install('full')
  await P.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
  const nb64 = await P.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'), im = g.createImageData(600, 400), d = im.data
    let s = 12345; const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216 }
    for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) {
      const i = (y * 600 + x) * 4, red = x >= 320 && x < 520 && y >= 100 && y < 300, base = red ? [190, 60, 50] : [128, 128, 128]
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, Math.round(base[k] + (rnd() - 0.5) * 48)))
      d[i + 3] = 255
    }
    g.putImageData(im, 0, 0)
    const data = c.toDataURL('image/png').split(',')[1]; window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: data }; return data
  })
  const nsha = require('crypto').createHash('sha256').update(Buffer.from(nb64, 'base64')).digest('hex')
  await P.fill(q('textarea[aria-label="Prompt"]'), 'noisy patches')
  await P.click(q('[data-testid="fim-generate"]'))
  await P.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
  await P.click(q('[data-ws="edit"]')); await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
  await P.waitForFunction(([s, h]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha === h }, [IM, nsha], { timeout: 6000 }).catch(() => {})
  await P.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  await P.waitForTimeout(400)
  const st = () => P.evaluate(() => (window.__fake.bridge.state || {}).develop || null)
  const waitState = (fn, arg) => P.waitForFunction(([src, arg]) => { const d = (window.__fake.bridge.state || {}).develop; return Boolean(d) && new Function('d', 'arg', 'return (' + src + ')(d, arg)')(d, arg) }, [fn.toString(), arg], { timeout: 6000 }).catch(() => {})
  const agent = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  // Keep the develop canvas's pixels under `name` (in the page) and return the luminance standard
  // deviation of the flat grey field (x 40..280, y 40..360) and of the red patch (chroma: r - g).
  const grab = name => P.evaluate(([s, name]) => {
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]')
    if (!dev || dev.dataset.on !== 'true') return null
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400)
    const d = g.getImageData(0, 0, 600, 400).data; (window.__nrPx = window.__nrPx || {})[name] = d
    const sd = (x0, x1, y0, y1, f) => { let a = 0, b = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * 600 + x) * 4, v = f(d[i], d[i + 1], d[i + 2]); a += v; b += v * v; n++ } return Math.round(Math.sqrt(Math.max(0, b / n - (a / n) ** 2)) * 100) / 100 }
    return { grey: sd(40, 280, 40, 360, (r, gg, b) => 0.2126 * r + 0.7152 * gg + 0.0722 * b), chroma: sd(340, 500, 120, 280, (r, gg) => r - gg) }
  }, [IM, name])
  // Histogram of the largest channel |Δ| per pixel between two kept grabs: [0, 1, 2, 3, >3].
  const cmp = (a, b) => P.evaluate(([a, b]) => { const x = window.__nrPx[a], y = window.__nrPx[b], h = [0, 0, 0, 0, 0]; if (!x || !y) return null; for (let i = 0; i < x.length; i += 4) h[Math.min(4, Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])))]++; return h }, [a, b])
  // An exact render without noise reduction first (Exposure +0.3), so a later draft has an older
  // source to fall back on: the CPU path skips noise reduction in that draft.
  await agent('reset_develop'); await P.waitForTimeout(700)
  const nrAt0 = (await st() || { history: { at: -1 } }).history.at
  await agent('set_develop', { light: { exposure: 0.3 } })
  await waitState(d => d.light.exposure === 0.3); await P.waitForTimeout(700)
  const g0 = await grab('base')
  // Drag a Detail slider (pointer held) from its left end to 75 % of the track; returns the value.
  const holdDrag = async (label, testid) => {
    const sl = q(`input[aria-label="${label} slider"]`)
    await P.evaluate(sel => { const e = document.querySelector(sel); if (e) e.scrollIntoView({ block: 'center' }) }, sl)
    await P.waitForTimeout(150)
    const b = await P.locator(sl).boundingBox(), y = b.y + b.height / 2
    await P.mouse.move(b.x + b.width * 0.05, y); await P.mouse.down()
    for (let i = 1; i <= 12; i++) await P.mouse.move(b.x + b.width * (0.05 + 0.7 * i / 12), y)
    const v = Number(await P.getAttribute(q(`[data-testid="${testid}"] input`), 'data-v'))
    await waitState((d, a) => d.detail[a[0]] === a[1], [testid.replace('fw-dev-detail-', ''), v])
    // Longer than the settle time (180 ms): with the pointer down the engine keeps drawing drafts.
    await P.waitForTimeout(500)
    return v
  }
  // ---- 1. Noise: the draft while dragging is the exact render ----
  const vL = await holdDrag('Noise Reduction', 'fw-dev-detail-nrLuminance')
  const gD = await grab('lumDraft')
  await PL.shot('nr-1920-noise-drag')
  await P.mouse.up(); await P.waitForTimeout(800)
  const gE = await grab('lumExact'), hDE = await cmp('lumDraft', 'lumExact')
  PL.step(Boolean(g0 && gD && gE && hDE) && vL >= 50 && hDE[0] === 600 * 400 && gD.grey < g0.grey * 0.75,
    `NR Noise drag: with the pointer down the picture is already noise-reduced and equals the settled render bit for bit (|Δ| 0..3,>3 ${JSON.stringify(hDE)}; grey σ ${g0 && g0.grey} -> draft ${gD && gD.grey}, Noise ${vL})`)
  // ---- 2. The agent's set_develop with the drag's value draws the UI's pixels ----
  await agent('reset_develop', { group: 'detail' }); await waitState(d => d.detail.nrLuminance === 0); await P.waitForTimeout(700)
  const aL = await agent('set_develop', { detail: { nrLuminance: vL } })
  await waitState((d, v) => d.detail.nrLuminance === v, vL); await P.waitForTimeout(800)
  await grab('lumAgent'); const hAD = await cmp('lumAgent', 'lumDraft')
  PL.step(Boolean(aL && aL.ok && hAD) && hAD[0] === 600 * 400,
    `NR agent: set_develop {detail: {nrLuminance: ${vL}}} renders exactly the UI drag frame (|Δ| ${JSON.stringify(hAD)})`)
  // ---- 3. Color Noise: the same for the chroma blur ----
  await agent('reset_develop', { group: 'detail' }); await waitState(d => d.detail.nrLuminance === 0); await P.waitForTimeout(700)
  const vC = await holdDrag('Color Noise Reduction', 'fw-dev-detail-nrColor')
  const cD = await grab('colDraft')
  await P.mouse.up(); await P.waitForTimeout(800)
  const cE = await grab('colExact'), hCE = await cmp('colDraft', 'colExact')
  await agent('reset_develop', { group: 'detail' }); await waitState(d => d.detail.nrColor === 0); await P.waitForTimeout(700)
  const aC = await agent('set_develop', { detail: { nrColor: vC } })
  await waitState((d, v) => d.detail.nrColor === v, vC); await P.waitForTimeout(800)
  await grab('colAgent'); const hCA = await cmp('colAgent', 'colDraft')
  PL.step(Boolean(g0 && cD && cE && hCE && hCA && aC && aC.ok) && vC >= 50 && hCE[0] === 600 * 400 && hCA[0] === 600 * 400 && cD.chroma < g0.chroma * 0.75,
    `NR Color Noise drag: the draft is the exact render, the agent's set_develop {nrColor: ${vC}} draws the same pixels (draft vs settled ${JSON.stringify(hCE)}, agent vs draft ${JSON.stringify(hCA)}; red r-g σ ${g0 && g0.chroma} -> ${cD && cD.chroma})`)
  // ---- 4. Planes: a Temp drag with Shadows, Clarity, Texture and Dehaze on (their planes are built
  // from the white-balanced picture) renders exactly while the pointer is down ----
  await agent('reset_develop', { group: 'detail' }); await waitState(d => d.detail.nrColor === 0); await P.waitForTimeout(700)
  await agent('set_develop', { light: { shadows: 60, highlights: -40 }, effects: { clarity: 50, texture: 40, dehaze: 40 } })
  await waitState(d => d.effects.dehaze === 40 && d.light.shadows === 60); await P.waitForTimeout(800)
  await grab('plBase')
  const tl = q('input[aria-label="Temp slider"]')
  await P.evaluate(sel => { const e = document.querySelector(sel); if (e) e.scrollIntoView({ block: 'center' }) }, tl)
  await P.waitForTimeout(150)
  const tb = await P.locator(tl).boundingBox(), ty = tb.y + tb.height / 2
  await P.mouse.move(tb.x + tb.width / 2, ty); await P.mouse.down()
  for (let i = 1; i <= 12; i++) await P.mouse.move(tb.x + tb.width * (0.5 + 0.3 * i / 12), ty)
  const vT = Number(await P.getAttribute(q('[data-testid="fw-dev-color-temp"] input'), 'data-v'))
  await waitState((d, v) => d.color.temp === v, vT); await P.waitForTimeout(500)
  await grab('plDraft'); await PL.shot('nr-1920-temp-drag-planes')
  await P.mouse.up(); await P.waitForTimeout(900)
  await grab('plExact')
  const hPE = await cmp('plDraft', 'plExact'), hPB = await cmp('plDraft', 'plBase')
  await agent('reset_develop', { group: 'color' }); await waitState(d => d.color.temp === 0); await P.waitForTimeout(700)
  const aT = await agent('set_develop', { color: { temp: vT } })
  await waitState((d, v) => d.color.temp === v, vT); await P.waitForTimeout(900)
  await grab('plAgent'); const hPA = await cmp('plAgent', 'plDraft')
  PL.step(Boolean(hPE && hPB && hPA && aT && aT.ok) && vT >= 15 && hPE[0] === 600 * 400 && hPA[0] === 600 * 400 && hPB[4] > 10000,
    `NR planes: a Temp drag (to ${vT}) with Shadows, Clarity, Texture and Dehaze on renders exactly with the pointer down (draft vs settled ${JSON.stringify(hPE)}; agent set_develop vs draft ${JSON.stringify(hPA)}; draft vs before the drag, >3: ${hPB && hPB[4]})`)
  await agent('edit_history_jump', { at: Math.max(0, nrAt0) }); await P.waitForTimeout(400)
}
