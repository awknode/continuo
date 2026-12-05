'use strict'
// Film Suite page-live section RELIGHT (its own shard, --only Relight): Edit > Generative > Relight
// stage 1b on R3's synthetic 600 x 400 picture (red disc on #777 grey). A fake /image/geometry-job
// answers like routes/image/mask_1.py (normals of a cylinder: x from -1 at the left edge to 1 at the
// right, OpenGL colours); the subject mask job answers "nothing found" (the whole picture is lit as one).
// Proves the light rig (up to three lights, one selected, eye, add/remove), the agent path equal to
// the UI path, and the words Generate sends.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  await PL.page.setViewportSize({ width: 1920, height: 1080 }); await PL.page.waitForTimeout(200)
  // UI actions never throw: on a bundle without the control the step after them reports FAIL.
  const clk = s => PL.page.click(q(s), { timeout: 3000 }).catch(() => {})
  const pick = (s, v) => PL.page.selectOption(q(s), v, { timeout: 3000 }).catch(() => {})
  const typ = (s, v) => PL.page.fill(q(s), v, { timeout: 3000 }).catch(() => {})
  // A step whose condition throws (an older bundle without the field) reports FAIL with the reason.
  const step = (fn, msg) => { let v = false; try { v = Boolean(fn()) } catch (e) { msg += ' [' + e.message + ']' } PL.step(v, msg) }
  const gl = async () => (((await gen()) || {}).light) || {}
  await clk('[data-testid="fw-zoom-fit"]')
  const s0Hex = '#ffddad' // Warm golden [1, 0.72, 0.42] linear -> sRGB
  const settle = (fn, arg, ms = 6000) => PL.page.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const gen = () => PL.page.evaluate(() => ((window.__fake.bridge.state.develop || {}).generative) || null)
  const lw = (fn, ms = 4000) => settle(f => { const g = (window.__fake.bridge.state.develop || {}).generative; return Boolean(g && g.light && new Function('l', 'return ' + f)(g.light)) }, fn.toString().replace(/^l\s*=>\s*/, ''), ms)
  const px = (x, y) => PL.page.evaluate(([s, x, y]) => {
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]')
    if (!dev || !dev.width || dev.dataset.on !== 'true') return { on: dev ? dev.dataset.on : null, dev: null }
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400)
    return { on: 'true', dev: [...g.getImageData(x, y, 1, 1).data].slice(0, 3) }
  }, [IM, x, y])
  const lum = async (x, y) => { const p = await px(x, y); return p.dev ? Math.round((p.dev[0] + p.dev[1] + p.dev[2]) / 3) : null }
  // The whole lit picture (develop canvas) as a short digest: equal pictures, equal digests.
  const digest = () => PL.page.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); if (!dev || dev.dataset.on !== 'true') return null
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); const d = g.getImageData(0, 0, 600, 400).data
    let h = 2166136261; for (let i = 0; i < d.length; i += 4) { h ^= d[i] | (d[i + 1] << 8) | (d[i + 2] << 16); h = Math.imul(h, 16777619) >>> 0 } return h.toString(16) }, IM)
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
  const ui = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x), all = x => [...document.querySelectorAll(s + x)]
    const add = q('[data-testid="fw-gen-light-add"]')
    return { n: all('[data-testid="fw-gen-light-item"]').length, sel: (q('[data-testid="fw-gen-lights"]') || { dataset: {} }).dataset.selected || null,
      items: all('[data-testid="fw-gen-light-item"]').map(e => (e.getAttribute('aria-selected') === 'true' ? '*' : '') + e.querySelector('.fw-light-name').textContent + ':' + e.querySelector('.fw-light-side').textContent + (e.dataset.on === 'true' ? '' : ':off')).join(','),
      addDis: add ? add.disabled : null, addWhy: add ? add.title : null, rmDis: all('[data-testid="fw-gen-light-remove"]').map(b => b.disabled).join(),
      dots: all('[data-testid="fw-gen-light-pad"] .fw-light-pad-dot').length, run: (q('[data-testid="fw-gen-run"]') || {}).title || null, runDis: (q('[data-testid="fw-gen-run"]') || {}).disabled } }, IM)

  // Fakes: the shape (geometry + subject) and an edit submit that records the body and answers 503.
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.rl = { geo: 0, masks: 0, edits: [] }
    const nrm = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'), im = g.createImageData(600, 400)
      for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) { const nx = (x + 0.5) / 300 - 1, nz = Math.sqrt(Math.max(0, 1 - nx * nx)), i = (y * 600 + x) * 4; im.data[i] = Math.round((nx + 1) * 127.5); im.data[i + 1] = 128; im.data[i + 2] = Math.round((nz + 1) * 127.5); im.data[i + 3] = 255 }
      g.putImageData(im, 0, 0); return c.toDataURL('image/png').split(',')[1] }
    // The depth pass (MoGe disparity, 1 = near): the disc stands out of a flat grey wall.
    const dep = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#282828'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#e6e6e6'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    // The subject (BiRefNet in the image engine): the disc.
    const sub = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/geometry-job') { S.rl.geo += 1
        return { schema: 'studio.image-geometry-job/1', owner_scope: b.owner_scope, state: 'done', picture: { sha256: 'x', width: 600, height: 400 }, normals: { png_b64: nrm(), width: 600, height: 400, convention: 'opengl' }, depth: { png_b64: dep(), width: 600, height: 400, convention: 'disparity' } } }
      if (url === '/image/mask-job' && b.mode === 'background') { S.rl.masks += 1; return { schema: 'studio.image-mask-job/1', owner_scope: b.owner_scope, state: 'done', empty: false, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: 'background' }, mask: { png_b64: sub(), width: 600, height: 400 } } }
      if (url === '/image/edit/capabilities') return { schema: 'studio.image-edit-capabilities/1', families: [{ family: 'qwen-image-2.1', label: 'Qwen-Image Edit', operations: { relight: { available: true } } }] }
      if (url === '/image/edit' && opts.method === 'POST') { S.rl.edits.push({ operation: b.operation, prompt: b.prompt, base: Boolean(b.base) }); const e = new Error('503: {"error":{"code":"comfyui_unreachable","message":"The image engine is unreachable"}}'); e.statusCode = 503; throw e }
      return prev(url, opts)
    }
  })
  await clk(('[data-testid="fw-sel-none"]')).catch(() => {})
  await clk(('[data-testid="fw-emode-generate"]')); await PL.page.waitForTimeout(150)
  await clk(('[data-testid="fw-gen-op"] button:nth-child(5)')); await PL.page.waitForTimeout(150)
  await lw(l => l.shape === 'ready', 8000)
  await PL.page.waitForTimeout(300)

  // ---- 1. Up to three lights (Photoshop Relight: at least one, at most three; one selected) ----
  const u0 = await ui(), st0 = (await gl())
  const left0 = await lum(60, 200), right0 = await lum(540, 200)
  await clk(('[data-testid="fw-gen-light-add"]'))
  await lw(l => Array.isArray(l.lights) && l.lights.length === 2)
  await PL.page.waitForTimeout(200)
  const u1 = await ui(), st1 = (await gl()), right1 = await lum(540, 200)
  await PL.shot('relight-lights-two')
  step(() => u0.n === 1 && u0.addDis === false && u0.rmDis === 'true' && u0.dots === 1 && st0.lights && st0.lights.length === 1 && st0.selected === 1 && left0 - right0 >= 25
    && u1.n === 2 && u1.sel === '2' && u1.items === 'Light 1:Left,*Light 2:Right' && u1.rmDis === 'false,false' && u1.dots === 2
    && st1.selected === 2 && st1.lights[1].tone === 'neutral white' && st1.lights[1].from === 'from the right' && st1.lights[1].strength === 0.5 && st1.from === 'from the right' && right1 - right0 >= 8,
    'RELIGHT one light to start (its remove disabled); + adds Light 2 (neutral white from the other side, half strength), selects it, both dots on the sphere, and the right side brightens ' + JSON.stringify({ u0, u1, left0, right0, right1, sel: st1.selected, l2: st1.lights && st1.lights[1] }))

  // Selecting a light shows its controls; a control moves only that light.
  await clk(('[data-testid="fw-gen-light-item"]:nth-child(1) [data-testid="fw-gen-light-select"]'))
  await lw(l => l.selected === 1)
  const tone1 = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-gen-light-tone"] select').value, IM)
  await pick(('[data-testid="fw-gen-light-tone"] select'), { label: 'Cool blue' })
  await lw(l => l.lights[0].tone === 'cool blue')
  const st2 = (await gl())
  step(() => tone1 === 'warm golden' && st2.selected === 1 && st2.tone === 'cool blue' && st2.lights[0].tone === 'cool blue' && st2.lights[1].tone === 'neutral white',
    'RELIGHT selecting Light 1 shows its controls (Light = Warm golden); its colour changes only Light 1 ' + JSON.stringify({ tone1, lights: st2.lights }))

  // The eye: Light 1 off -> only Light 2 from the right lights the picture; all off -> the Original, Generate waits.
  await clk(('[data-testid="fw-gen-light-item"]:nth-child(1) [data-testid="fw-gen-light-eye"]'))
  await lw(l => l.lights[0].on === false); await PL.page.waitForTimeout(200)
  const l3 = await lum(60, 200), r3 = await lum(540, 200), st3 = (await gl()), u3 = await ui()
  await clk(('[data-testid="fw-gen-light-item"]:nth-child(2) [data-testid="fw-gen-light-eye"]'))
  await lw(l => l.lights[1].on === false); await PL.page.waitForTimeout(200)
  const off = await px(60, 200), u4 = await ui()
  step(() => r3 - l3 >= 15 && st3.selected === 1 && u3.items === '*Light 1:Left:off,Light 2:Right' && off.on === 'false' && u4.runDis === true && u4.run === 'All lights off',
    'RELIGHT the eye: Light 1 off leaves Light 2 from the right (right brighter), the selection stays; every light off shows the Original and Generate asks to turn a light on ' + JSON.stringify({ l3, r3, u3: u3.items, off, run: u4.run }))
  await agent('set_edit_light', { light: 1, on: true }); await agent('set_edit_light', { light: 2, on: true })
  await lw(l => l.lights.every(x => x.on))

  // At most three: the third light disables +, the agent's fourth is refused; at least one stays.
  await clk(('[data-testid="fw-gen-light-add"]')); await lw(l => l.lights.length === 3)
  const u5 = await ui(), a4 = await agent('set_edit_light', { add: true })
  await clk(('[data-testid="fw-gen-light-item"]:nth-child(3) [data-testid="fw-gen-light-remove"]')); await lw(l => l.lights.length === 2)
  const aR = await agent('set_edit_light', { light: 2, remove: true }); await lw(l => l.lights.length === 1)
  const aLast = await agent('set_edit_light', { remove: true }), u6 = await ui()
  step(() => u5.n === 3 && u5.addDis === true && u5.addWhy === 'At most 3 lights' && a4 && !a4.ok && /At most 3/.test(a4.message) && aR && aR.ok
    && aLast && !aLast.ok && /at least one light/.test(aLast.message) && u6.n === 1 && u6.rmDis === 'true',
    'RELIGHT at most three lights (+ disabled, the agent\'s fourth refused); remove by click and by agent; the last light stays ' + JSON.stringify({ u5, a4: a4 && a4.message, aR: aR && aR.ok, aLast: aLast && aLast.message, u6 }))

  // The agent result equals the UI result: the same two-light rig by clicks and by set_edit_light, same pixels.
  await clk(('[data-testid="fw-gen-light-lights-reset"]')).catch(() => {}); await lw(l => l.lights.length === 1 && l.tone === 'warm golden')
  await clk(('[data-testid="fw-gen-light-add"]')); await lw(l => l.lights.length === 2)
  await pick(('[data-testid="fw-gen-light-dir"] select'), { label: 'Above' }); await lw(l => l.lights[1].from === 'from above')
  await typ(('[data-testid="fw-gen-light-strength"] input'), '1.4'); await PL.page.keyboard.press('Tab'); await lw(l => l.lights[1].strength === 1.4)
  await PL.page.waitForTimeout(300)
  const dUi = await digest(), sUi = JSON.stringify((await gl()).lights)
  await clk(('[data-testid="fw-gen-light-lights-reset"]')); await lw(l => l.lights.length === 1)
  await PL.page.waitForTimeout(200)
  const dOne = await digest()
  const g1 = await agent('set_edit_light', { add: true }), g2 = await agent('set_edit_light', { light: 2, from: 'from above', strength: 1.4 })
  await lw(l => l.lights.length === 2 && l.lights[1].strength === 1.4); await PL.page.waitForTimeout(300)
  const dAg = await digest(), sAg = JSON.stringify((await gl()).lights)
  step(() => dUi && dAg === dUi && dOne !== dUi && sAg === sUi && g1 && g1.ok && g1.applied.light === 2 && g2 && g2.ok,
    'RELIGHT the agent equals the UI: add + Light 2 from above at strength 1.4 by clicks and by set_edit_light give the same lights and the same pixels ' + JSON.stringify({ dUi, dAg, dOne, same: sAg === sUi }))

  // The live light is deterministic: the same lights give the same pixels every time they are drawn
  // (a GPU whose division rounds either way from draw to draw flipped single pixels by one level).
  const reps = []
  for (let i = 0; i < 24; i += 1) {
    await agent('set_edit_light', { light: 2, strength: 1.39 }); await lw(l => l.lights[1].strength === 1.39)
    await agent('set_edit_light', { light: 2, strength: 1.4 }); await lw(l => l.lights[1].strength === 1.4); await PL.page.waitForTimeout(40)
    reps.push(await digest())
  }
  const repSet = [...new Set(reps)]
  step(() => reps.length === 24 && repSet.length === 1 && repSet[0] === dUi,
    'RELIGHT the live light is deterministic: Light 2 at 1.4 drawn 24 times gives the same pixels every time ' + JSON.stringify({ dUi, repSet, flips: reps.filter(d => d !== dUi).length }))

  // Generate sends the lit picture and the words of every light that is on.
  const nE = await PL.page.evaluate(() => window.__fake.rl.edits.length)
  await clk(('[data-testid="fw-gen-run"]'))
  await settle(n => window.__fake.rl.edits.length > n, nE)
  const sent = await PL.page.evaluate(n => window.__fake.rl.edits[n] || null, nE)
  await clk(('[data-testid="fw-gen-job-close"]')).catch(() => {})
  step(() => sent && sent.operation === 'relight' && sent.base === true && sent.prompt === 'warm golden light coming from the left and neutral white light coming from above',
    'RELIGHT Generate sends the lit picture as base and the words of both lights ' + JSON.stringify(sent))

  // The panel: the light list fits its column, rows >= 24 px, text >= 12 px.
  const geo = await PL.page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-gen"]'), r = sec.getBoundingClientRect()
    const items = [...document.querySelectorAll(s + '[data-testid="fw-gen-light-item"]')].map(e => { const b = e.getBoundingClientRect(), n = e.querySelector('.fw-light-name'); return { h: Math.round(b.height), right: Math.round(b.right), font: parseFloat(getComputedStyle(n).fontSize), clip: n.scrollWidth > n.clientWidth + 1 } })
    const btns = [...document.querySelectorAll(s + '[data-testid="fw-gen-lights"] button')].map(b => { const k = b.getBoundingClientRect(); return Math.round(Math.min(k.width, k.height)) })
    const over = [...sec.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > r.right + 0.5 }).length
    // The Lights reset stands in the same column as the resets of Light and From.
    const rx = id => { const e = document.querySelector(s + `[data-testid="${id}"]`); return e ? Math.round(e.getBoundingClientRect().right) : null }
    return { right: Math.round(r.right), items, minBtn: Math.min(...btns), over, resets: [rx('fw-gen-light-lights-reset'), rx('fw-gen-light-tone-reset'), rx('fw-gen-light-dir-reset')] } }, IM)
  await PL.shot('relight-lights-panel')
  step(() => geo.over === 0 && geo.items.length === 2 && geo.items.every(i => i.h >= 24 && i.font >= __typeFloor && !i.clip && i.right <= geo.right) && geo.minBtn >= 24 && geo.resets[0] !== null && geo.resets.every(x => x === geo.resets[0]),
    'RELIGHT the light list fits the Generative column: rows >= 24 px, names >= 12 px and unclipped, every button >= 24 px; the Lights reset lines up with the resets of Light and From ' + JSON.stringify(geo))
  await agent('set_edit_light', { light: 2, remove: true })

  // ---- 2. Free light colour: picker (field, hue, S/V, hex), Kelvin + presets; the five tones stay presets ----
  const pk = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x), sel = q('[data-testid="fw-gen-light-tone"] select')
    return { open: Boolean(q('[data-testid="fw-gen-light-picker"]')), color: (q('[data-testid="fw-gen-light-picker"]') || { dataset: {} }).dataset.color || null,
      tone: sel ? sel.options[sel.selectedIndex].textContent : null, tones: sel ? [...sel.options].map(o => o.textContent).join(',') : null,
      hex: (q('[data-testid="fw-gen-light-hex"]') || {}).value || null, h: (q('[data-testid="fw-gen-light-h"] input') || {}).value || null,
      kelvin: (q('[data-testid="fw-gen-light-kelvin"] input') || {}).value || null, presets: [...document.querySelectorAll(s + '[data-testid="fw-gen-light-kelvin-preset"] option')].map(o => o.textContent).join(','),
      sw: (() => { const e = q('[data-testid="fw-gen-light-swatch"] .fw-light-sw'); return e ? getComputedStyle(e).backgroundColor : null })() } }, IM)
  // A grey picture lit by a light of colour c: the lit side's channel ratio follows c (TINT 35 %).
  const tint = async () => { const p = await px(60, 200); return p.dev ? { r: p.dev[0], g: p.dev[1], b: p.dev[2] } : null }
  await clk('[data-testid="fw-gen-light-swatch"]')
  await settle(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-light-picker"]')), IM, 3000)
  const c0 = await pk(), t0 = await tint()
  await PL.shot('relight-color-picker')
  // The picker keeps the panel's grid: label column, control column, the reset column; the Light select shows its whole name; the swatch shows the colour.
  const pg = await PL.page.evaluate(s => {
    const q = x => document.querySelector(s + x), bx = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) } }
    const row = c => { const r = q(`[data-control="${c}"]`); return r ? { lbl: bx(r.querySelector('.fw-lbl')), reset: bx(r.querySelector('.fw-devrow-reset')), track: bx(r.querySelector('.fw-devrow-track')), num: bx(r.querySelector('.fw-num')) } : null }
    const sel = q('[data-testid="fw-gen-light-tone"] select'), cs = sel ? getComputedStyle(sel) : null, cv = document.createElement('canvas').getContext('2d')
    if (cs) cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const need = sel ? Math.ceil(cv.measureText(sel.options[sel.selectedIndex].textContent).width) : null, room = sel ? sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) : null
    const sw = q('[data-testid="fw-gen-light-swatch"] .fw-light-sw'), field = q('[data-testid="fw-gen-light-sv"]'), dot = q('.fw-light-sv-dot')
    return { need, room, swBg: sw ? getComputedStyle(sw).backgroundColor : null, hue: row('hue'), kelvin: row('kelvin'), strength: row('strength'), sv: bx(field), dot: bx(dot),
      hex: bx(q('[data-testid="fw-gen-light-hex"]')), preset: bx(q('[data-testid="fw-gen-light-kelvin-preset"] select')), from: bx(q('[data-testid="fw-gen-light-dir"] select')), tone: bx(sel), swatch: bx(q('[data-testid="fw-gen-light-swatch"]')), swText: bx(q('.fw-light-swatch-text')), swMore: bx(q('.fw-light-swatch-more')) } }, IM)
  step(() => pg.need <= pg.room && pg.swBg === 'rgb(255, 221, 173)' && pg.hue && pg.kelvin && pg.strength
    && ['hue', 'kelvin'].every(k => pg[k].lbl.l === pg.strength.lbl.l && pg[k].track.l === pg.strength.track.l && pg[k].track.r === pg.strength.track.r && pg[k].num.r === pg.strength.num.r)
    && pg.hue.reset && pg.hue.reset.r === pg.strength.reset.r && [pg.sv, pg.hex, pg.preset, pg.tone, pg.swatch].every(b => b && b.l === pg.from.l && b.r === pg.from.r)
    && pg.swText && pg.swMore && pg.swMore.l - pg.swText.r >= 8 && pg.swMore.r <= pg.swatch.r && pg.dot.b <= pg.sv.b && pg.dot.l >= pg.sv.l && pg.dot.r <= pg.sv.r,
    'RELIGHT the picker keeps the panel grid (Hue and Temp rows line up with Strength: label, number, reset, track), the field, hex and preset share the control column, the Light select shows "Warm golden" whole, the Color swatch (in the control column) shows the colour, the field marker stays inside ' + JSON.stringify(pg))
  // Hex entry: a saturated blue.
  await typ('[data-testid="fw-gen-light-hex"]', '#2060ff'); await PL.page.keyboard.press('Enter')
  await lw(l => l.color === '#2060ff'); await PL.page.waitForTimeout(250)
  const c1 = await pk(), t1 = await tint(), s1 = await gl()
  // The S/V field: a click at the right edge, half height -> full saturation, half brightness.
  const fb = await PL.page.locator(q('[data-testid="fw-gen-light-sv"]')).boundingBox().catch(() => null)
  if (fb) await PL.page.mouse.click(fb.x + fb.width - 1, fb.y + fb.height / 2)
  await lw(l => l.color !== '#2060ff'); const s2 = await gl()
  // Hue entry: 120 (green) keeps S and V.
  await typ('[data-testid="fw-gen-light-h"] input', '120'); await PL.page.keyboard.press('Tab')
  await lw(l => /^#..[89a-f].../.test(l.color) && l.color.slice(1, 3) < '20'); const s3 = await gl(), c3 = await pk()
  step(() => c0.open && c0.tones === 'Warm golden,Neutral white,Cool blue,Soft daylight,Dim, moody' && c0.hex === s0Hex && c1.tone === 'Custom' && s1.tone === 'custom' && s1.color === '#2060ff' && c1.sw === 'rgb(32, 96, 255)'
    && t0 && t1 && t1.b - t1.r >= 30 && t0.r > t0.b && s2.color && /^#[0-9a-f]{6}$/.test(s2.color) && Math.abs(parseInt(s2.color.slice(5, 7), 16) - 128) <= 3 && c3.h === '120°' && parseInt(s2.color.slice(1, 3), 16) <= 4 && parseInt(s3.color.slice(5, 7), 16) <= 4 && parseInt(s3.color.slice(1, 3), 16) <= 4 && parseInt(s3.color.slice(3, 5), 16) >= 120,
    'RELIGHT colour picker: the swatch opens it; the five tones are the presets; hex #2060ff makes the light blue ("Custom", the lit side turns blue), the field sets S 100 / V 50, Hue 120 keeps them ' + JSON.stringify({ c0, t0, c1: { tone: c1.tone, sw: c1.sw }, t1, s2: s2.color, s3: s3.color, h: c3.h }))

  // Kelvin: a preset and the temperature; the select says the temperature; a tone preset brings the stage-1 colour back.
  await pick('[data-testid="fw-gen-light-kelvin-preset"] select', '2850'); await lw(l => l.kelvin === 2850); await PL.page.waitForTimeout(250)
  const k1 = await pk(), tk1 = await tint(), sk1 = await gl()
  await typ('[data-testid="fw-gen-light-kelvin"] input', '9000'); await PL.page.keyboard.press('Tab'); await lw(l => l.kelvin === 9000); await PL.page.waitForTimeout(250)
  const k2 = await pk(), tk2 = await tint()
  await pick('[data-testid="fw-gen-light-tone"] select', { label: 'Cool blue' }); await lw(l => l.tone === 'cool blue')
  const k3 = await gl()
  step(() => k1.presets === 'Custom,Candle · 1900 K,Tungsten · 2850 K,Halogen · 3200 K,Fluorescent · 3800 K,Daylight · 5500 K,Overcast · 6500 K,Shade · 7500 K'.replace('Custom', '2850 K') && k1.tone === '2850 K' && k1.kelvin === '2850 K' && sk1.tone === 'custom'
    && tk1.r - tk1.b >= 25 && k2.tone === '9000 K' && tk2.b > tk2.r && k3.kelvin === null && k3.color === '#c4daff',
    'RELIGHT Kelvin: Tungsten 2850 K warms the lit side (R > B), 9000 K cools it (B > R), the Light select shows the temperature; picking Cool blue restores its preset colour ' + JSON.stringify({ k1: { tone: k1.tone, kelvin: k1.kelvin, presets: k1.presets }, tk1, k2: k2.tone, tk2, k3: { tone: k3.tone, color: k3.color, kelvin: k3.kelvin } }))

  // The agent equals the UI: kelvin 3200 by set_edit_light and by the preset give the same pixels; reset goes back to Warm golden.
  await pick('[data-testid="fw-gen-light-kelvin-preset"] select', '3200'); await lw(l => l.kelvin === 3200); await PL.page.waitForTimeout(250)
  const dK = await digest()
  await agent('set_edit_light', { tone: 'neutral white' }); await lw(l => l.tone === 'neutral white'); await PL.page.waitForTimeout(150)
  const aK = await agent('set_edit_light', { kelvin: 3200 }); await lw(l => l.kelvin === 3200); await PL.page.waitForTimeout(250)
  const dA = await digest()
  const aC = await agent('set_edit_light', { color: '#ff3366' }); await lw(l => l.color === '#ff3366')
  const sC = await gl(), cC = await pk()
  await clk('[data-testid="fw-gen-light-color-reset"]'); await lw(l => l.tone === 'warm golden')
  const sZ = await gl(), nE2 = await PL.page.evaluate(() => window.__fake.rl.edits.length)
  await agent('set_edit_light', { kelvin: 6500 }); await lw(l => l.kelvin === 6500)
  await clk('[data-testid="fw-gen-run"]'); await settle(n => window.__fake.rl.edits.length > n, nE2)
  const sentK = await PL.page.evaluate(n => window.__fake.rl.edits[n] || null, nE2)
  await clk('[data-testid="fw-gen-job-close"]')
  step(() => dK && dA === dK && aK && aK.ok && aC && aC.ok && sC.tone === 'custom' && cC.hex === '#ff3366' && sZ.color === s0Hex && sZ.kelvin === null && sentK && sentK.prompt === 'cool daylight light coming from the left',
    'RELIGHT the agent equals the UI (kelvin 3200 by preset and by set_edit_light: same pixels); color #ff3366 shows in the hex field; the colour reset gives Warm golden back; Generate words a 6500 K light as "cool daylight" ' + JSON.stringify({ dK, dA, sC: sC.color, hex: cC.hex, sZ: sZ.color, sentK }))
  await agent('set_edit_light', { tone: 'warm golden' })
  await clk('[data-testid="fw-gen-light-swatch"]')

  // ---- 3. Shadows from depth: the disc casts a shadow away from the light (light from above: below it) ----
  await agent('set_edit_light', { from: 'from above' }); await lw(l => l.from === 'from above'); await PL.page.waitForTimeout(250)
  const sh0 = await PL.page.evaluate(s => { const n = document.querySelector(s + '[data-testid="fw-gen-light-shadows"] input'); return n ? n.value : null }, IM)
  // The Shadows row keeps the grid of the Strength row (label, number, reset, track).
  const shRow = await PL.page.evaluate(s => { const bx = (r, x) => { const e = r && r.querySelector(x); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)] }
    return ['shadows', 'strength'].map(c => { const r = document.querySelector(s + `[data-control="${c}"]`); return r ? [bx(r, '.fw-lbl'), bx(r, '.fw-num'), bx(r, '.fw-devrow-reset'), bx(r, '.fw-devrow-track')] : null }) }, IM)
  const below = [await lum(300, 330), await lum(300, 70), await lum(100, 330)], s3a = await gl()
  await typ('[data-testid="fw-gen-light-shadows"] input', '0'); await PL.page.keyboard.press('Tab'); await lw(l => l.shadows === 0); await PL.page.waitForTimeout(250)
  const flat = [await lum(300, 330), await lum(300, 70), await lum(100, 330)]
  await PL.shot('relight-shadows-off')
  await clk('[data-testid="fw-gen-light-shadows-reset"]'); await lw(l => l.shadows === 0.6); await PL.page.waitForTimeout(250)
  await PL.shot('relight-shadows-on')
  step(() => sh0 === '0.60' && s3a.shadows === 0.6 && shRow[0] && shRow[1] && JSON.stringify(shRow[0]) === JSON.stringify(shRow[1]) && below[0] <= flat[0] - 15 && Math.abs(below[1] - flat[1]) <= 1 && Math.abs(below[2] - flat[2]) <= 1,
    'RELIGHT shadows from depth: light from above, the raised disc darkens the wall below it (Shadows 0.60 against 0), the wall above it and beside the shadow stay; the Shadows reset brings 0.60 back; the Shadows row lines up with Strength ' + JSON.stringify({ sh0, below, flat, shRow }))
  // The light from below throws it upwards (the cylinder faces up and down alike, so both sides are lit); the agent equals the UI.
  await agent('set_edit_light', { from: 'from below' }); await lw(l => l.from === 'from below'); await PL.page.waitForTimeout(250)
  const right = [await lum(300, 70), await lum(300, 330)]
  await agent('set_edit_light', { shadows: 0 }); await lw(l => l.shadows === 0); await PL.page.waitForTimeout(250)
  const rightFlat = [await lum(300, 70), await lum(300, 330)]
  await typ('[data-testid="fw-gen-light-shadows"] input', '0.9'); await PL.page.keyboard.press('Tab'); await lw(l => l.shadows === 0.9); await PL.page.waitForTimeout(250)
  const dShUi = await digest()
  await agent('set_edit_light', { shadows: 0.2 }); await lw(l => l.shadows === 0.2); await PL.page.waitForTimeout(150)
  const a9 = await agent('set_edit_light', { shadows: 0.9 }); await lw(l => l.shadows === 0.9); await PL.page.waitForTimeout(250)
  const dShAg = await digest()
  step(() => right[0] <= rightFlat[0] - 15 && Math.abs(right[1] - rightFlat[1]) <= 1 && a9 && a9.ok && dShUi && dShUi === dShAg,
    'RELIGHT the light from below throws the shadow above the disc (none below it); Shadows 0.9 by the field and by set_edit_light give the same pixels ' + JSON.stringify({ right, rightFlat, dShUi, dShAg }))
  await agent('set_edit_light', { from: 'from the left', shadows: 0.6 })

  // ---- 4. Background light share: its own slider; 0 keeps the background as shot, the subject keeps the light ----
  await lw(l => l.from === 'from the left' && l.shadows === 0.6); await PL.page.waitForTimeout(250)
  // Light adds in linear light: halfway between two sRGB levels.
  const linMid = (a, b) => { const dec = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }, enc = c => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055); return enc((dec(a) + dec(b)) / 2) }
  const bgRow = await PL.page.evaluate(s => { const n = document.querySelector(s + '[data-testid="fw-gen-light-background"] input'); return n ? n.value : null }, IM)
  const bg1 = [await lum(40, 40), await lum(560, 360), await lum(230, 200), await lum(370, 200)], sb1 = await gl()
  await typ('[data-testid="fw-gen-light-background"] input', '0'); await PL.page.keyboard.press('Tab'); await lw(l => l.background === 0); await PL.page.waitForTimeout(250)
  const bg0 = [await lum(40, 40), await lum(560, 360), await lum(230, 200), await lum(370, 200)], dBg0 = await digest()
  await PL.shot('relight-background-0')
  // The Original's wall (develop canvas off = the picture as shot): sRGB #777 = 119.
  await agent('set_edit_light', { background: 0.5 }); await lw(l => l.background === 0.5); await PL.page.waitForTimeout(250)
  const bgH = [await lum(40, 40), await lum(560, 360)]
  await agent('set_edit_light', { background: 1 }); await lw(l => l.background === 1); await PL.page.waitForTimeout(150)
  const aB = await agent('set_edit_light', { background: 0 }); await lw(l => l.background === 0); await PL.page.waitForTimeout(250)
  const dBgA = await digest()
  step(() => bgRow === '1.00' && sb1.background === 1 && Math.abs(bg0[0] - 119) <= 1 && Math.abs(bg0[1] - 119) <= 1 && Math.abs(bg1[0] - 119) >= 6 && Math.abs(bg0[2] - bg1[2]) <= 2 && Math.abs(bg0[3] - bg1[3]) <= 2
    && [0, 1].every(i => Math.abs(bgH[i] - linMid(bg0[i], bg1[i])) <= 3) && aB && aB.ok && dBg0 && dBgA === dBg0,
    'RELIGHT background share: Background 1.00 lights the wall like the subject, 0 keeps it as shot (#777 = 119) while the disc keeps its light, 0.5 is halfway in linear light; the field and set_edit_light give the same pixels ' + JSON.stringify({ bgRow, bg1, bg0, bgH, dBg0, dBgA }))
  await clk('[data-testid="fw-gen-light-background-reset"]'); await lw(l => l.background === 1)

  // ---- 5. Compose: Accept as version (agent accept_edit) sends the lit picture with every light; the recipe names them ----
  await PL.page.evaluate(() => {
    const S = window.__fake
    S.rlc = []
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url !== '/image/compose') return prev(url, opts)
      const b = opts.body || {}
      S.rlc.push({ kind: b.kind, recipe: b.recipe, png_b64: b.png_b64 })
      const id = 'imgjob_c' + Array.from(crypto.getRandomValues(new Uint8Array(15)), x => x.toString(16).padStart(2, '0')).join('')
      S.runs[id] = { prompt: 'a red apple on grey', seed: 1, render_spec: null, polls: 9, hue: 0 }
      return { schema: 'studio.image-compose-operation/1', kind: 'image_compose_status', owner_scope: b.owner_scope, operation_id: b.operation_id, image_producer_job_id: id, state: 'published', source: b.source, compose_kind: b.kind, width: 0, height: 0, picture_sha256: b.sha256, error: null }
    }
  })
  await agent('set_edit_light', { kelvin: 3200 }); await lw(l => l.kelvin === 3200)
  await agent('set_edit_light', { add: true }); await lw(l => (l.lights || []).length === 2)
  await agent('set_edit_light', { light: 2, color: '#4080ff', from: 'from the right', strength: 0.8 }); await lw(l => l.selected === 2 && l.color === '#4080ff')
  await agent('set_edit_light', { shadows: 0.8, background: 0.4 }); await lw(l => l.shadows === 0.8 && l.background === 0.4); await PL.page.waitForTimeout(300)
  const shown = await PL.page.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); if (!dev || dev.dataset.on !== 'true') return null
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); return [[60, 200], [540, 200], [300, 330], [230, 200], [40, 40]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)) }, IM)
  await PL.shot('relight-compose-shown')
  // Light 2 reaches the subject: its eye off darkens the disc's right side (a red surface under a blue light: little, but measurable).
  const d2on = await px(370, 200)
  await agent('set_edit_light', { light: 2, on: false }); await lw(l => (l.lights || [])[1] && l.lights[1].on === false); await PL.page.waitForTimeout(250)
  const d2off = await px(370, 200)
  await agent('set_edit_light', { light: 2, on: true }); await lw(l => l.lights[1].on === true); await PL.page.waitForTimeout(250)
  const acc = await agent('accept_edit', { name: 'Relit' })
  await settle(() => (window.__fake.rlc || []).length > 0, null, 10000)
  const sentC = await PL.page.evaluate(async () => {
    const c = (window.__fake.rlc || [])[0]; if (!c) return null
    const img = new Image(); img.src = 'data:image/png;base64,' + c.png_b64; await img.decode()
    const k = document.createElement('canvas'); k.width = img.naturalWidth; k.height = img.naturalHeight; const g = k.getContext('2d'); g.drawImage(img, 0, 0)
    return { kind: c.kind, w: img.naturalWidth, h: img.naturalHeight, recipe: c.recipe, at: [[60, 200], [540, 200], [300, 330], [230, 200], [40, 40]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)) }
  })
  const rl = sentC && sentC.recipe && sentC.recipe.light
  step(() => d2on.dev && d2off.dev && d2on.dev[0] >= d2off.dev[0] + 5 && acc && acc.ok && shown && sentC && sentC.kind === 'accept' && sentC.w === 600 && sentC.h === 400 && sentC.at.every((p, i) => p.every((v, j) => Math.abs(v - shown[i][j]) <= 2))
    && Math.abs(sentC.at[0][0] - 119) >= 6 && rl && rl.lights.length === 2 && rl.lights[0].kelvin === 3200 && rl.lights[1].color === '#4080ff' && rl.lights[1].from === 'from the right' && rl.lights[1].strength === 0.8
    && rl.shadows === 0.8 && rl.background === 0.4 && rl.contrast === 2.2 && rl.fill === 0.2,
    'RELIGHT compose: Light 2 lights the disc too (its eye off darkens the right side); Accept as version (agent accept_edit) sends the picture lit by both lights with shadows and background share (5 probes equal the shown pixels) and the recipe names the lights and the scene ' + JSON.stringify({ d2: [d2on.dev, d2off.dev], acc, shown, sent: sentC && { kind: sentC.kind, w: sentC.w, h: sentC.h, at: sentC.at }, light: rl }))
}
