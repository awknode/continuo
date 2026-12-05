'use strict'
// Film Suite page-live section DEV: Edit > Light, Color, Color Mixer, Grading, Tone Curve, Detail and Effects (develop). Runs inside R3 after R3P, on its
// synthetic 600 x 400 picture (red disc on #777 grey). Proves: the six controls, a non-destructive
// render over the locked Original, one History row per gesture, Undo/Redo through the same
// history as the selection, and the agent path (state.develop, set_develop, reset_develop).
module.exports = PL => async ({ IM, sha, b64 }) => {
  const q = s => IM + s
  // w2-shell: the Media column (256 px) docks left of the page; the window grows by it so the Image
  // module keeps the 1920 px layout these steps measure (inspector 288 px from its 1800 px query).
  await PL.page.setViewportSize({ width: 1920 + 256, height: 1080 }); await PL.page.waitForTimeout(200)
  await PL.page.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  // Mockup v3: the Edit controls sit on the right with four modes; Generative and Crop are announced.
  const lay = await PL.page.evaluate(s => { const r = x => { const e = document.querySelector(s + x); return e && e.getClientRects().length ? e.getBoundingClientRect() : null }
    const ins = r('[data-testid="fim-controls"]'), st = r('[data-testid="fim-stage"]'), rail = r('[data-testid="fw-rail"]'), modes = document.querySelector(s + '[data-testid="fw-emodes"]')
    // w4-image (G1 approved): the modules sit in the rail beside the picture (icons, label as name/tooltip); no left dock.
    return { right: Boolean(ins && st && ins.left >= st.right - 1), inRail: Boolean(modes && modes.closest('[data-testid="fw-rail"]') && rail && rail.right <= st.left + 1), dock: Boolean(r('[data-testid="fw-dock"]')),
      modes: [...document.querySelectorAll(s + '[data-testid="fw-emodes"] [role=tab]')].map(t => t.getAttribute('aria-label') + (t.getAttribute('aria-disabled') === 'true' ? ':off' : '') + (t.getAttribute('aria-selected') === 'true' ? '*' : '')).join(),
      small: [...document.querySelectorAll(s + '[data-testid="fw-emodes"] [role=tab]')].filter(t => t.getBoundingClientRect().width < 24 || t.getBoundingClientRect().height < 24 || !t.title).length } }, IM)
  PL.step(lay.right && lay.inRail && !lay.dock && lay.small === 0 && lay.modes === 'Adjust,Masks*,Generative,Crop', 'DEV layout (G1): Edit controls on the right of the canvas, the modules Adjust · Masks · Generative · Crop in the rail beside the picture (>= 24 px, each with a tooltip), no left dock ' + JSON.stringify(lay))
  // Crop is a mode of its own: its panel replaces the selection tools.
  await PL.page.click(q('[data-testid="fw-emode-crop"]')); await PL.page.waitForTimeout(80)
  const stuck = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-emode-crop"]').getAttribute('aria-selected') === 'true' && Boolean(document.querySelector(s + '[data-testid="fw-crop"]')) && !document.querySelector(s + '[data-testid="fw-sel"]') ? 'true' : 'false', IM)
  await PL.page.click(q('[data-testid="fw-emode-adjust"]')); await PL.page.waitForTimeout(120)
  const adj = await PL.page.evaluate(s => ({ sel: Boolean(document.querySelector(s + '[data-testid="fw-sel"]')), light: Boolean(document.querySelector(s + '[data-testid="fw-dev-light"]')), kept: (window.__storage || {})['filmSuite.image.editMode'] }), IM)
  PL.step(stuck === 'true' && adj.light && !adj.sel && adj.kept === 'adjust', 'DEV Crop shows its panel without selection controls; Adjust shows Light and no selection controls, and the mode is remembered ' + JSON.stringify({ stuck, adj }))
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const focus = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focus(); await PL.page.keyboard.press(k); await PL.page.waitForTimeout(120) }
  const fillNum = async (id, v) => { await PL.page.fill(q(`[data-testid="fw-dev-${id}"] input`), String(v)); await PL.page.waitForTimeout(120) }
  const lastRows = n => PL.page.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), [IM, n])
  // Picture px of the develop canvas (WebGL, preserveDrawingBuffer) and of the Original <img>.
  const px = (x, y) => PL.page.evaluate(([s, x, y]) => {
    const read = el => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(el, 0, 0, 600, 400); return [...g.getImageData(x, y, 1, 1).data.slice(0, 3)] }
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), img = document.querySelector(s + '[data-testid="fw-edit-img"]')
    return { on: dev ? dev.dataset.on : null, vis: dev ? getComputedStyle(dev).visibility : null, w: dev ? dev.width : 0, dev: dev && dev.width ? read(dev) : null, img: img ? read(img) : null }
  }, [IM, x, y])
  const vals = () => PL.page.evaluate(s => Object.fromEntries(['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'].map(id => [id, (document.querySelector(s + `[data-testid="fw-dev-${id}"] input`) || {}).dataset.v])), IM)

  const ui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-light"]'), reset = document.querySelector(s + '[data-testid="fw-dev-reset"]')
    return { sec: Boolean(sec), labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sliders: sec ? sec.querySelectorAll('input[type=range]').length : 0, reset: reset ? reset.disabled : null, auto: (b => (b ? b.textContent + (b.disabled ? ':off' : ':on') : null))(sec && sec.querySelector('[data-testid="fw-dev-auto"]')),
      first: (document.querySelector(s + '[data-testid="fim-controls"] .fw-sec') || { dataset: {} }).dataset.blk }
  }, IM)
  const p0 = await px(150, 50)
  const hist = () => PL.page.evaluate(s => {
    const c = document.querySelector(s + '[data-testid="fw-dev-hist"]'), light = document.querySelector(s + '[data-testid="fw-dev-light"]')
    if (!c) return null
    const r = c.getBoundingClientRect(), d = window.__fake.bridge.state.develop || {}
    return { mean: Number(c.dataset.mean), high: Number(c.dataset.high), w: Math.round(r.width), h: Math.round(r.height), above: r.bottom <= light.getBoundingClientRect().top + 1, agent: d.histogram || null }
  }, IM)
  const hg0 = await hist()
  PL.step(ui.sec && ui.labels === 'Tone,Exposure,Contrast,Highlights,Shadows,Whites,Blacks' && ui.auto === 'Auto:on' && ui.sliders === 6 && ui.reset === true && ui.first === 'light' && p0.on === 'false' && p0.vis === 'hidden',
    'DEV Light: six controls on top of the Edit inspector; neutral = reset off and no render over the Original ' + JSON.stringify({ ui, on: p0.on, vis: p0.vis }))

  // Typing a value is one step; the render brightens the grey, the Original stays as it was.
  await fillNum('exposure', 1); await PL.page.waitForTimeout(150)
  const p1 = await px(150, 50), disc = await px(300, 200), r1 = await lastRows(1)
  await PL.page.waitForTimeout(500)
  const hg1 = await hist()
  PL.step(hg0 && hg1 && hg0.w >= 200 && hg0.h >= 80 && hg0.above && hg0.mean > 100 && hg0.mean < 140 && hg1.mean > hg0.mean + 20 && hg1.agent && Math.abs(hg1.agent.mean - hg1.mean) < 0.2,
    'DEV histogram above Light: the Original\'s levels at neutral, Exposure +1 moves them up; the agent reads the same mean ' + JSON.stringify({ hg0, hg1 }))
  PL.step(p1.on === 'true' && p1.vis === 'visible' && p1.w === 600 && p1.img.join() === '119,119,119' && p1.dev[0] >= 155 && p1.dev[0] <= 170 && Math.abs(p1.dev[0] - p1.dev[2]) <= 1 && JSON.stringify(r1) === '["Exposure*"]',
    'DEV Exposure +1 EV: the canvas renders the grey ~2x brighter in linear light (119 -> 155..170, still neutral), the Original <img> is unchanged, History gets one "Exposure" row ' + JSON.stringify({ img: p1.img, dev: p1.dev, r1 }))
  PL.step(disc.dev && disc.dev[0] > disc.dev[1] + 60 && disc.dev[0] > disc.img[0],
    'DEV the red disc stays red and gets brighter ' + JSON.stringify({ img: disc.img, dev: disc.dev }))

  // A slider drag is one History row however many values it passes.
  const box = await PL.page.locator(q('[data-testid="fw-dev-light"] input[aria-label="Contrast slider"]')).boundingBox()
  await PL.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await PL.page.mouse.down()
  for (let i = 1; i <= 10; i++) await PL.page.mouse.move(box.x + box.width / 2 + i * box.width / 40, box.y + box.height / 2)
  await PL.page.mouse.up(); await PL.page.waitForTimeout(150)
  const v2 = await vals(), r2 = await lastRows(3)
  PL.step(Number(v2.contrast) >= 40 && JSON.stringify(r2.slice(-2)) === '["Exposure","Contrast*"]',
    'DEV a contrast drag over many values is one "Contrast" History row ' + JSON.stringify({ contrast: v2.contrast, r2 }))

  // Undo / redo walk the one picture history (selection and develop together).
  await key('Control+z'); const u1 = await vals()
  await key('Control+z'); const u2 = await vals(), pu = await px(150, 50)
  await key('Control+y'); const y1 = await vals(), py = await px(150, 50)
  PL.step(u1.contrast === '0' && u1.exposure === '1' && u2.exposure === '0' && pu.on === 'false' && y1.exposure === '1' && py.on === 'true' && py.dev[0] === p1.dev[0],
    'DEV Ctrl+Z undoes contrast, then exposure (render hidden at neutral); Ctrl+Y redoes the same pixels ' + JSON.stringify({ u1: u1.contrast, u2: u2.exposure, y1: y1.exposure, py: py.dev }))
  await PL.shot('dev-1920-light')

  // Color: four controls below Light; Temp/Tint move the grey's balance, Vibrance/Saturation the
  // disc's chroma; a label double-click resets one; Reset all clears Light and Color in one step;
  // a folded group lists what changed.
  const cvals = () => PL.page.evaluate(s => Object.fromEntries(['temp', 'tint', 'vibrance', 'saturation'].map(id => [id, (document.querySelector(s + `[data-testid="fw-dev-color-${id}"] input`) || {}).dataset.v])), IM)
  const cui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-color"]'), secs = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-sec')].map(e => e.dataset.blk)
    // The track pseudo-element has no computed style to read: match the element against the rule.
    const rules = [...document.styleSheets].flatMap(x => { try { return [...x.cssRules] } catch { return [] } }).filter(r => /is-(temp|tint)::-webkit-slider-runnable-track/.test(r.selectorText || '') && /gradient/.test(r.cssText))
    const tr = id => { const e = sec && sec.querySelector(`input[aria-label="${id} slider"]`); if (!e) return 'missing'; const hit = rules.find(r => e.matches(r.selectorText.replace('::-webkit-slider-runnable-track', ''))); return hit ? e.dataset.track : null }
    return { sec: Boolean(sec), order: secs.join(), labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sliders: sec ? sec.querySelectorAll('input[type=range]').length : 0, temp: tr('Temp'), tint: tr('Tint'), vib: tr('Vibrance') }
  }, IM)
  PL.step(cui.sec && cui.order.startsWith('light,color') && cui.labels === 'WB,Temp,Tint,Vibrance,Saturation' && cui.sliders === 4 && cui.temp === 'temp' && cui.tint === 'tint' && cui.vib === null,
    'DEV Color: the WB row, then Temp, Tint, Vibrance, Saturation below Light; Temp and Tint show their colour scale as the track ' + JSON.stringify(cui))
  await PL.page.fill(q('[data-testid="fw-dev-color-temp"] input'), '60'); await key('Tab'); await PL.page.waitForTimeout(150)
  const ct = await px(150, 50), ctr = await lastRows(1)
  PL.step(ct.on === 'true' && ct.img.join() === '119,119,119' && ct.dev[0] > ct.dev[2] + 8 && JSON.stringify(ctr) === '["Temp*"]',
    'DEV Color Temp +60 warms the #777 grey (red above blue) over the unchanged Original, one "Temp" History row ' + JSON.stringify({ img: ct.img, dev: ct.dev, ctr }))
  await PL.page.fill(q('[data-testid="fw-dev-color-tint"] input'), '50'); await key('Tab'); await PL.page.waitForTimeout(150)
  const cn = await px(150, 50)
  PL.step(cn.dev[1] < ct.dev[1] - 3, 'DEV Color Tint +50 pulls green out of the grey (magenta) ' + JSON.stringify({ before: ct.dev, after: cn.dev }))
  const d0 = await px(300, 200)
  const sbox = await PL.page.locator(q('[data-testid="fw-dev-color"] input[aria-label="Saturation slider"]')).boundingBox()
  await PL.page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2); await PL.page.mouse.down()
  for (let i = 1; i <= 10; i++) await PL.page.mouse.move(sbox.x + sbox.width / 2 - i * sbox.width / 25, sbox.y + sbox.height / 2)
  await PL.page.mouse.up(); await PL.page.waitForTimeout(150)
  const cs = await cvals(), d1 = await px(300, 200), csr = await lastRows(2)
  const spread = p => Math.max(...p) - Math.min(...p)
  PL.step(Number(cs.saturation) <= -30 && spread(d1.dev) < spread(d0.dev) - 20 && JSON.stringify(csr) === '["Tint","Saturation*"]',
    'DEV Color a Saturation drag to the left greys the red disc, one "Saturation" History row ' + JSON.stringify({ sat: cs.saturation, before: d0.dev, after: d1.dev, csr }))
  await PL.page.fill(q('[data-testid="fw-dev-color-vibrance"] input'), '40'); await key('Tab'); await PL.page.waitForTimeout(150)
  await PL.page.dblclick(q('[data-testid="fw-dev-color"] [data-control="vibrance"] .fw-lbl')); await PL.page.waitForTimeout(150)
  const cv = await cvals()
  PL.step(cv.vibrance === '0' && cv.temp === '60' && cv.tint === '50', 'DEV Color double-clicking the Vibrance label resets only Vibrance ' + JSON.stringify(cv))
  await PL.page.fill(q('[data-testid="fw-dev-exposure"] input'), '0.5'); await key('Tab'); await PL.page.waitForTimeout(150)
  const foot = await PL.page.evaluate(s => {
    const f = document.querySelector(s + '.fw-insp-f-row'), cue = document.querySelector(s + '[data-testid="fim-more"]'), body = document.querySelector(s + '[data-testid="image-workbench-body"]')
    const vis = [...f.querySelectorAll('.fw-dev-foot')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    const rowR = document.querySelector(s + '[data-testid="fw-dev-light"] .fw-devrow').getBoundingClientRect().right, btnR = vis.length ? vis[vis.length - 1].getBoundingClientRect().right : 0
    const fr = f.getBoundingClientRect(), cr = cue.getBoundingClientRect(), w = vis.map(e => Math.round(e.getBoundingClientRect().width))
    return { kids: vis.map(e => e.textContent).join(), line: Boolean(document.querySelector(s + '[data-testid="fw-dev-line"]')), equal: w.length === 2 && Math.abs(w[0] - w[1]) <= 1,
      fill: w.length === 2 && w[0] + w[1] >= fr.width - 24 - 8 - 20, edge: Math.round(btnR - rowR), stray: [...f.children].filter(e => e !== cue && !e.classList.contains('fw-dev-foot-btns') && e.getClientRects().length).length, flush: Math.abs(cr.bottom - fr.top) <= 0.5, shadow: getComputedStyle(f).boxShadow, scrolls: body.scrollHeight > body.clientHeight + 8, cueOn: !cue.classList.contains('is-gone') && getComputedStyle(cue).opacity === '1' }
  }, IM)
  PL.step(foot.kids === 'Before,Reset all' && !foot.line && foot.equal && foot.fill && Math.abs(foot.edge) <= 1 && foot.stray === 0 && foot.flush && foot.shadow === 'none' && (!foot.scrolls || foot.cueOn),
    'DEV footer like Lightroom: two equal buttons (Before, Reset all) filling the row and ending on the panel content edge, no counter line, no shadow; the scroll cue sits flush on the footer edge ' + JSON.stringify(foot))
  await PL.page.click(q('[data-testid="fw-dev-color"] .fw-sec-h')); await PL.page.click(q('[data-testid="fw-dev-light"] .fw-sec-h')); await PL.page.waitForTimeout(120)
  const fold = await PL.page.evaluate(s => ['light', 'color'].map(g => { const e = document.querySelector(s + `[data-testid="fw-dev-${g}"]`); return { c: e.classList.contains('is-collapsed'), sum: (e.querySelector('.fw-sec-sum') || {}).textContent || '', rows: e.querySelectorAll('.fw-devrow').length } }), IM)
  PL.step(fold[0].c && fold[1].c && fold[0].sum === 'Exposure' && fold[1].sum === 'Temp · Tint · Saturation' && fold[0].rows === 0 && fold[1].rows === 0,
    'DEV folded Light and Color list their changed controls ' + JSON.stringify({ fold }))
  await PL.page.click(q('[data-testid="fw-dev-color"] .fw-sec-h')); await PL.page.click(q('[data-testid="fw-dev-light"] .fw-sec-h')); await PL.page.waitForTimeout(120)
  await PL.page.click(q('[data-testid="fw-dev-reset"]')); await PL.page.waitForTimeout(150)
  const ra = await cvals(), rl = await vals(), rp = await px(150, 50), rr0 = await lastRows(1)
  PL.step(Object.values(ra).every(v => v === '0') && rl.exposure === '0' && rp.on === 'false' && JSON.stringify(rr0) === '["Reset all*"]',
    'DEV Reset all clears Light and Color in one "Reset all" step and hides the render ' + JSON.stringify({ ra, exp: rl.exposure, rr0 }))
  await key('Control+z'); const rz = await cvals(), rzl = await vals()
  PL.step(rz.temp === '60' && rz.saturation === cs.saturation && rzl.exposure === '0.5', 'DEV Ctrl+Z brings both groups back at once ' + JSON.stringify({ rz, exp: rzl.exposure }))
  // Back to the state the agent steps below start from (Exposure +1, nothing else).
  for (let i = 0; i < 6; i++) await key('Control+z')
  const back = await vals(), cback = await cvals()
  PL.step(back.exposure === '1' && back.contrast === '0' && Object.values(cback).every(v => v === '0'), 'DEV undo walks the Color steps back to Exposure +1 ' + JSON.stringify({ back, cback }))

  await fillNum('exposure', 4); await PL.page.waitForTimeout(600)
  const hg2 = await hist()
  const stick = await PL.page.evaluate(s => {
    const body = document.querySelector(s + '[data-testid="fim-controls"] .fw-insp-b'), c = document.querySelector(s + '[data-testid="fw-dev-hist"]')
    const top0 = c.getBoundingClientRect().top; body.scrollTop = 600
    const top1 = c.getBoundingClientRect().top, scrolled = body.scrollTop; body.scrollTop = 0
    return { top0: Math.round(top0), top1: Math.round(top1), scrolled }
  }, IM)
  PL.step(hg2 && hg2.high > 5 && hg2.agent && hg2.agent.highlights_clipped > 5 && stick.scrolled > 100 && Math.abs(stick.top1 - stick.top0) <= 1,
    'DEV histogram: Exposure +4 clips the highlights (mark and agent), and it stays at the top while the panel scrolls ' + JSON.stringify({ high: hg2 && hg2.high, agent: hg2 && hg2.agent, stick }))
  await key('Control+z'); await PL.page.waitForTimeout(300)
  // Row anatomy (Camera Raw): label, signed value and a reset on top, the slider across the panel.
  await PL.page.waitForTimeout(600)
  const at0 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)
  const anat = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-light"]'), body = sec.querySelector('.fw-sec-b').getBoundingClientRect()
    const rowOf = id => sec.querySelector(`[data-control="${id}"]`)
    const vis = e => Boolean(e) && getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().width >= 20
    const ex = rowOf('exposure'), co = rowOf('contrast'), slider = ex.querySelector('input[type=range]').getBoundingClientRect()
    const lab = ex.querySelector('.fw-lbl').getBoundingClientRect(), num = ex.querySelector('.fw-num').getBoundingClientRect()
    // A label belongs to its own slider: nearer to it than to the slider above; the value text ends
    // where the slider ends (within the thumb's half-width).
    const coLab = co.querySelector('.fw-lbl').getBoundingClientRect(), coSl = co.querySelector('input[type=range]').getBoundingClientRect()
    const textRight = (() => { const i = ex.querySelector('.fw-num input'), ir = i.getBoundingClientRect(); return ir.right - parseFloat(getComputedStyle(i).paddingRight) })()
    const grouped = (coLab.top - slider.bottom) >= 2 * (coSl.top - coLab.bottom)
    const rs = ex.querySelector('[data-testid="fw-dev-exposure-reset"]').getBoundingClientRect(), rowR = ex.getBoundingClientRect().right
    const resetOut = rs.left >= num.right - 1 && Math.abs(rs.right - rowR) <= 1 && rs.left - textRight <= 12
    return { resetOut, resetGap: Math.round(rs.left - textRight), resetEdge: Math.round(rowR - rs.right), grouped, ownGap: Math.round(coSl.top - coLab.bottom), prevGap: Math.round(coLab.top - slider.bottom), endGap: Math.round(slider.right - textRight),
      text: ex.querySelector('.fw-num input').value, ctext: co.querySelector('.fw-num input').value,
      exReset: vis(ex.querySelector('[data-testid="fw-dev-exposure-reset"]')), coReset: vis(co.querySelector('[data-testid="fw-dev-contrast-reset"]')),
      share: slider.width / body.width, span: Math.round(slider.left - lab.left), below: slider.top >= Math.max(lab.bottom, num.bottom) - 1, inside: slider.right <= body.right + 1 && num.right <= body.right + 1,
      font: parseFloat(getComputedStyle(ex.querySelector('.fw-num input')).fontSize) }
  }, IM)
  PL.step(anat.text === '+1.00' && anat.ctext === '0' && anat.exReset && !anat.coReset && anat.share >= 0.8 && Math.abs(anat.span) <= 1 && anat.below && anat.inside && anat.font >= __typeFloor && anat.grouped && Math.abs(anat.endGap) <= 3 && anat.resetOut,
    'DEV row anatomy: the value reads "+1.00", a changed control shows its reset button, the slider runs under label and value across the panel ' + JSON.stringify(anat))
  await PL.page.click(q('[data-testid="fw-dev-exposure-reset"]')); await PL.page.waitForTimeout(150)
  const rb = await vals(), rbr = await lastRows(1)
  await fillNum('contrast', 30); await key('Tab')
  const cbox = await PL.page.locator(q('[data-testid="fw-dev-light"] input[aria-label="Contrast slider"]')).boundingBox()
  await PL.page.mouse.dblclick(cbox.x + cbox.width * 0.85, cbox.y + cbox.height / 2); await PL.page.waitForTimeout(150)
  const rd = await vals()
  PL.step(rb.exposure === '0' && JSON.stringify(rbr) === '["Exposure*"]' && rd.contrast === '0',
    'DEV the reset button puts one control back (one History row), and so does a double-click on its slider ' + JSON.stringify({ rb, rbr, contrast: rd.contrast }))
  // A group header's reset puts back that group only, in one step.
  await fillNum('exposure', 0.4); await key('Tab'); await fillNum('color-temp', 30); await key('Tab'); await fillNum('color-tint', -20); await key('Tab')
  const sr0 = await PL.page.evaluate(s => ['light', 'color', 'grading'].map(g => document.querySelector(s + `[data-testid="fw-dev-sec-reset-${g}"]`).disabled), IM)
  const rh = await PL.page.evaluate(s => {
    const lum = c => { const unit = c.startsWith('color('), m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g).map(Number), k = unit ? 255 : 1; return (m[3] === undefined ? 1 : m[3]) * k * (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) }
    const g = document.querySelector(s + '[data-testid="fw-dev-sec-reset-light"]'), gi = document.querySelector(s + '[data-testid="fw-dev-sec-reset-grading"]')
    const r = document.querySelector(s + '[data-testid="fw-dev-exposure-reset"]'), c = document.querySelector(s + '[data-testid="fw-dev-curve-reset"]')
    const size = e => Math.round(e.querySelector('svg').getBoundingClientRect().width)
    return { gVis: getComputedStyle(g).visibility, idleVis: getComputedStyle(gi).visibility, curveIdle: getComputedStyle(c).visibility, gSize: size(g), rSize: size(r), gLum: Math.round(lum(getComputedStyle(g).color)), rLum: Math.round(lum(getComputedStyle(r).color)) }
  }, IM)
  PL.step(rh.gVis === 'visible' && rh.idleVis === 'hidden' && rh.curveIdle === 'hidden' && rh.gSize >= 16 && rh.rSize <= 12 && rh.gLum - rh.rLum >= 50,
    'DEV resets: shown only when there is something to reset; a row reset is smaller and quieter than its group reset ' + JSON.stringify(rh))
  await PL.page.click(q('[data-testid="fw-dev-sec-reset-color"]')); await PL.page.waitForTimeout(150)
  const sc = await cvals(), sl = await vals(), srr = await lastRows(1)
  PL.step(JSON.stringify(sr0) === '[false,false,true]' && sc.temp === '0' && sc.tint === '0' && sl.exposure === '0.4' && JSON.stringify(srr) === '["Reset Color*"]',
    'DEV a group header reset clears that group only (Color), one "Reset Color" step; an untouched group has nothing to reset ' + JSON.stringify({ sr0, sc, exp: sl.exposure, srr }))
  // Before (\\ and the footer button): the canvas shows the Original until toggled back or changed.
  await key('Backslash'); await PL.page.waitForTimeout(600); const bf1 = await px(150, 50), bl1 = await PL.page.getAttribute(q('[data-testid="fw-dev-before"]'), 'aria-pressed'), bs1 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.before)
  await key('Backslash'); const bf2 = await px(150, 50)
  await PL.page.click(q('[data-testid="fw-dev-before"]')); await PL.page.waitForTimeout(120); const bf3 = await px(150, 50)
  await fillNum('exposure', 0.6); await key('Tab'); const bf4 = await px(150, 50), bp4 = await PL.page.getAttribute(q('[data-testid="fw-dev-before"]'), 'aria-pressed')
  PL.step(bf1.on === 'false' && bf1.vis === 'hidden' && bl1 === 'true' && bs1 === true && bf2.on === 'true' && bf3.on === 'false' && bf4.on === 'true' && bp4 === 'false',
    'DEV Before: \\ shows the Original (Before pressed, state.develop.before), \\ again or the button toggles it, a change ends it ' + JSON.stringify({ bf1: bf1.on, bl1, bs1, bf2: bf2.on, bf3: bf3.on, bf4: bf4.on, bp4 }))
  // Undo until the History is where it was (the bridge state follows after a short delay).
  for (let i = 0; i < 14; i++) { await PL.page.waitForTimeout(450); if ((await PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)) <= at0) break; await key('Control+z') }
  await PL.page.waitForTimeout(450)
  const bk = await vals(), bkc = await cvals(), at1 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)
  PL.step(at1 === at0 && bk.exposure === '1' && bk.contrast === '0' && bkc.temp === '0', 'DEV undo walks those steps back to Exposure +1 ' + JSON.stringify({ at0, at1, bk }))
  await PL.shot('dev-1920-color')

  // Grading: after Color. Each region leads with its strength; Hue (colour-wheel track) and
  // Luminance sit under it. The test picture's grey sits bright here (Exposure +1): a teal Shadows
  // tint leaves it alone, a teal Global tint moves it towards blue-green. History rows carry the
  // full name ("Shadows Hue"), not the short row label.
  const gst = async () => { await PL.page.waitForTimeout(700); return PL.page.evaluate(() => { const g = (window.__fake.bridge.state.develop || {}).grading || {}; return [g.shadowsSat, g.shadowsHue, g.globalSat, g.globalHue].join() }) }
  const gui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-grading"]'), wh = sec && sec.querySelector('[data-testid="fw-dev-wheel"]')
    const tabs = sec ? [...sec.querySelectorAll('[data-testid="fw-dev-grade-tabs"] button')] : []
    const r = wh ? wh.getBoundingClientRect() : null, cv = wh && wh.querySelector('canvas')
    // The ring: saturated colour near the rim, a dark neutral field inside.
    let ring = null, field = null
    if (cv) { const g = cv.getContext('2d'), n = cv.width, at = (x, y) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data]; const rr = n / 2 - n * 0.04, ang = d => [n / 2 + Math.cos(d * Math.PI / 180) * rr, n / 2 - Math.sin(d * Math.PI / 180) * rr]; ring = at(...ang(103)); field = at(n / 2 + n * 0.2, n / 2 + n * 0.1); var blue = at(...ang(343)) }
    return { sec: Boolean(sec), tabs: tabs.map(t => t.textContent + (t.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(), labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '',
      centre: (() => { const sl = sec.querySelector('[data-control="blending"] input[type=range]').getBoundingClientRect(); return r ? Math.round((r.left + r.width / 2) - (sl.left + sl.width / 2)) : null })(),
      resetCol: (() => { const a = sec.querySelector('[data-testid="fw-dev-wheel-reset"]').getBoundingClientRect(), b = sec.closest('.fw-insp').querySelector('[data-testid="fw-dev-exposure-reset"]').getBoundingClientRect(); return Math.round(a.right - b.right) })(),
      puckFill: wh ? getComputedStyle(wh.querySelector('[data-testid="fw-dev-wheel-puck"]')).backgroundColor : '',
      size: r ? [Math.round(r.width), Math.round(r.height)] : null, role: wh ? wh.getAttribute('role') : '', ring, field, blue: typeof blue === 'undefined' ? null : blue }
  }, IM)
  PL.step(gui.sec && gui.tabs === 'Shadows*,Midtones,Highlights,Global' && gui.labels === 'H,S,Luminance,Blending,Balance' && gui.size && gui.size[0] >= 180 && Math.abs(gui.centre) <= 1 && gui.resetCol === 0 && gui.puckFill === 'rgba(0, 0, 0, 0)' && gui.size[0] === gui.size[1] && gui.role === 'slider' &&
    gui.ring && gui.ring[0] >= 245 && gui.ring[0] > gui.ring[1] + 80 && gui.ring[0] > gui.ring[2] + 80 && gui.blue && gui.blue[2] > gui.blue[1] + 80 && gui.field && Math.max(...gui.field.slice(0, 3)) < 40,
    'DEV Grading: four region tabs, one colour wheel (hue ring, dark field), H / S readout, Luminance, Blending, Balance ' + JSON.stringify(gui))
  // Grey points of the test picture (the red disc sits under the Lights region; keep off it).
  const TP = [[120, 40], [140, 60], [160, 45], [180, 70], [130, 80]]
  const gnum = async (id, v) => { await PL.page.fill(q(`[data-testid="fw-dev-grading-${id}"] input`), String(v)); await key('Tab'); await PL.page.waitForTimeout(150) }
  const gavg = async () => { const ps = await Promise.all(TP.map(([x, y]) => px(x, y))); return [0, 1, 2].map(i => ps.reduce((a, p) => a + p.dev[i], 0) / ps.length) }
  const gtab = async z => { await PL.page.click(q(`[data-testid="fw-dev-grade-tabs"] button:nth-child(${['shadows', 'midtones', 'highlights', 'global'].indexOf(z) + 1})`)); await PL.page.waitForTimeout(120) }
  const gg0 = await gavg()
  await gnum('shadowsSat', 80); await gnum('shadowsHue', 190)
  const gg1 = await gavg()
  await gtab('global'); await gnum('globalSat', 60); await gnum('globalHue', 190)
  const gg2 = await gavg(), grr = await lastRows(4)
  const gmark = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-dev-grade-tabs"] button')].map(t => t.dataset.changed === 'true' ? 1 : 0).join(''), IM)
  const gdots = await PL.page.evaluate(s => { const tabs = [...document.querySelectorAll(s + '[data-testid="fw-dev-grade-tabs"] button')], lum = t => getComputedStyle(t).color.match(/\d+/g).slice(0, 3).reduce((a, v) => a + Number(v), 0)
    return { kids: tabs.reduce((a, t) => a + t.querySelectorAll('span').length + (getComputedStyle(t, '::after').content !== 'none' ? 1 : 0), 0), brighter: getComputedStyle(tabs[0]).color !== getComputedStyle(tabs[1]).color, c0: getComputedStyle(tabs[0]).color, c1: getComputedStyle(tabs[1]).color,
      // Visible contrast against the panel, not just a different value: changed vs untouched label luminance.
      vis: (() => { const L = c => { const u = c.startsWith('color('), m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g).map(Number); return (m[3] === undefined ? 1 : m[3]) * (u ? 255 : 1) * (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) }
        return Math.round(L(getComputedStyle(tabs[0]).color) - L(getComputedStyle(tabs[1]).color)) })(), bold: getComputedStyle(tabs[0]).fontWeight,
      // Even spacing: the gaps between neighbouring labels' text differ by at most 3 px and are >= 8 px.
      gaps: (() => { const t = tabs.map(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect() }); return t.slice(1).map((r, i) => Math.round(r.left - t[i].right)) })() } }, IM)
  const gpuck = await PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fw-dev-wheel"]').getBoundingClientRect(), p = document.querySelector(s + '[data-testid="fw-dev-wheel-puck"]').getBoundingClientRect(); return [(p.left + p.width / 2 - w.left) / w.width, (p.top + p.height / 2 - w.top) / w.height].map(v => Math.round(v * 100) / 100) }, IM)
  // Hue 190 at 60% (red at 103 deg like Resolve): 293 deg on screen, right of centre and well below, 0.6 * reach out.
  PL.step(Math.max(...[0, 1, 2].map(i => Math.abs(gg1[i] - gg0[i]))) < 1.5 && (gg2[2] - gg2[0]) > (gg0[2] - gg0[0]) + 8 && JSON.stringify(grr) === '["Shadows","Shadows Hue","Global","Global Hue*"]' && gmark === '1001' && gdots.kids === 0 && gdots.brighter && gdots.vis >= 60 && Number(gdots.bold) >= 600 && Math.min(...gdots.gaps) >= 8 && Math.max(...gdots.gaps) - Math.min(...gdots.gaps) <= 3 &&
    gpuck[0] > 0.57 && gpuck[0] < 0.64 && gpuck[1] > 0.71 && gpuck[1] < 0.78,
    'DEV Grading: typed teal Shadows tint leaves the bright grey, a Global one turns it blue-green; the tabs mark both regions, the puck sits at 190° ' + JSON.stringify({ gg0, gg1, gg2, grr, gmark, gdots, gpuck }))
  await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-dev-grading"]').scrollIntoView({ block: 'center' }), IM); await PL.shot('dev-1920-grading')
  // Keyboard: Tab from the selected region tab lands on the wheel with a visible accent ring (a
  // click does not show it); arrows move the puck as one History row, Home centres it.
  await PL.page.waitForTimeout(600)
  const kh = () => PL.page.evaluate(() => { const h = window.__fake.bridge.state.develop.history; return { at: h.at, n: h.first + h.steps.length } })
  const kAt0 = (await kh()).at
  const wclick = await PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fw-dev-wheel"]'); return w.matches(':focus-visible') }, IM)
  const press = async k => { await PL.page.keyboard.press(k); await PL.page.waitForTimeout(120) }
  await PL.page.focus(q('[data-testid="fw-dev-grade-tabs"] button[aria-pressed="true"]')); await press('Tab')
  const kring = await PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fw-dev-wheel"]'), cs = getComputedStyle(w), acc = getComputedStyle(document.querySelector(s + '[data-testid="fim"]')).getPropertyValue('--fw-accent').trim()
    const p = document.createElement('i'); p.style.color = acc; document.body.appendChild(p); const accRgb = getComputedStyle(p).color; p.remove()
    return { focused: document.activeElement === w, vis: w.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), offset: parseFloat(cs.outlineOffset), color: cs.outlineColor === accRgb, round: cs.borderRadius }
  }, IM)
  await PL.shot('dev-1920-wheel-focus')
  const kg = () => PL.page.evaluate(() => { const g = window.__fake.bridge.state.develop.grading; return g.globalSat + '/' + g.globalHue }), ks0 = await kg(), kh0 = await kh()
  for (let k = 0; k < 3; k++) await press('ArrowRight')
  await PL.page.waitForTimeout(600)
  const ks1 = await kg(), kh1 = await kh()
  await press('Home'); await PL.page.waitForTimeout(600)
  const ks2 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.grading.globalSat), kpuck = await PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fw-dev-wheel"]').getBoundingClientRect(), p = document.querySelector(s + '[data-testid="fw-dev-wheel-puck"]').getBoundingClientRect(); return Math.round(Math.hypot(p.left + p.width / 2 - w.left - w.width / 2, p.top + p.height / 2 - w.top - w.height / 2)) }, IM)
  PL.step(!wclick && kring.focused && kring.vis && kring.style === 'solid' && kring.width >= 2 && kring.offset >= 3 && kring.color && kring.round === '50%' && ks1 !== ks0 && kh1.n === kh0.n + 1 && ks2 === 0 && kpuck <= 1,
    'DEV Grading wheel by keyboard: Tab shows an accent ring around the wheel (a click does not); three arrow presses are one History row; Home centres the puck ' + JSON.stringify({ wclick, kring, ks0, ks1, kh0, kh1, ks2, kpuck }))
  for (let k = 0; k < 6 && (await kh()).at > kAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(600) }
  for (let i = 0; i < 4; i++) await key('Control+z')
  await PL.page.waitForTimeout(150)
  const gz = await gst()
  PL.step(gz === '0,0,0,0', 'DEV Ctrl+Z four times takes the Grading tints back ' + JSON.stringify(gz))
  // Drag like Resolve: grabbing off-centre does not jump the puck; the drag moves it relative
  // (100 px = 38% strength), one History row per drag; double-click puts it back.
  await gtab('shadows')
  const wb = await PL.page.locator(q('[data-testid="fw-dev-wheel"]')).boundingBox(), cx = wb.x + wb.width / 2, cy = wb.y + wb.height / 2
  await PL.page.mouse.move(cx + 50, cy - 40); await PL.page.mouse.down(); await PL.page.waitForTimeout(80)
  const gwj = await gst()
  for (let i = 1; i <= 10; i++) await PL.page.mouse.move(cx + 50 + i * 10, cy - 40)
  await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
  const gwd = await gst(), gwdr = await lastRows(1)
  await PL.page.mouse.dblclick(cx, cy); await PL.page.waitForTimeout(250)
  const gwdd = await gst()
  PL.step(gwj === '0,0,0,0' && gwd === '38,257,0,0' && JSON.stringify(gwdr) === '["Shadows Tint*"]' && gwdd.startsWith('0,'),
    'DEV Grading drag: no jump on grab, 100 px right = Shadows 38 at 257° (blue, right on the wheel), one "Shadows Tint" row; double-click resets ' + JSON.stringify({ gwj, gwd, gwdr, gwdd }))
  for (let i = 0; i < 2; i++) await key('Control+z')
  await PL.page.waitForTimeout(150)

  // Detail: Sharpening (Masking under it). Sharpening widens the step at the red disc's left edge
  // (x 200): the grey just outside gets lighter or the red just inside darker in luminance.
  const dui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-detail"]')
    return { sec: Boolean(sec), labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sub: sec ? [...sec.querySelectorAll('.fw-devrow.is-sub')].map(r => r.dataset.control).join() : '' }
  }, IM)
  PL.step(dui.sec && dui.labels === 'Sharpening,Masking,Noise,Detail,Color Noise,Detail,Smoothness' && dui.sub === 'sharpenMasking,nrDetail,nrColorDetail,nrColorSmoothness',
    'DEV Detail: Sharpening (Masking), Noise (Detail), Color Noise (Detail, Smoothness) ' + JSON.stringify(dui))
  const lum = v => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
  // The texture band is ~1 px wide here (0.18% of 600 px): the steepest neighbour step on x 192..208.
  const step = async () => { const ls = []; for (let x = 192; x <= 208; x++) ls.push(lum((await px(x, 200)).dev)); return Math.max(...ls.slice(1).map((v, i) => Math.abs(v - ls[i]))) }
  const ds0 = await step()
  await PL.page.fill(q('[data-testid="fw-dev-detail-sharpen"] input'), '150'); await key('Tab'); await PL.page.waitForTimeout(200)
  const ds1 = await step(), dsr = await lastRows(1)
  PL.step(Math.abs(ds1) > Math.abs(ds0) + 3 && JSON.stringify(dsr) === '["Sharpening*"]', 'DEV Sharpening 150 widens the edge step at the disc, one History row ' + JSON.stringify({ ds0, ds1, dsr }))
  await key('Control+z'); await PL.page.waitForTimeout(150)
  // Color Noise blurs the chromaticity: the red disc's colour bleeds into the grey just outside
  // its left edge (x 196) while that pixel's brightness stays.
  const cn0 = (await px(196, 200)).dev
  await PL.page.fill(q('[data-testid="fw-dev-detail-nrColor"] input'), '100'); await key('Tab'); await PL.page.waitForTimeout(400)
  const cn1 = (await px(196, 200)).dev, cnr = await lastRows(1)
  PL.step(cn1[0] - cn1[2] > cn0[0] - cn0[2] + 6 && Math.abs(lum(cn1) - lum(cn0)) < 4 && JSON.stringify(cnr) === '["Color Noise Reduction*"]',
    'DEV Color Noise 100 bleeds the disc red into the grey beside it at the same brightness, one History row ' + JSON.stringify({ cn0, cn1, cnr }))
  await key('Control+z'); await PL.page.waitForTimeout(400)
  const cn2 = (await px(196, 200)).dev
  PL.step(cn2.every((v, i) => Math.abs(v - cn0[i]) <= 1), 'DEV Ctrl+Z takes Color Noise back ' + JSON.stringify({ cn0, cn2 }))

  // Tone Curve: between Grading and Effects. Lights +60 lifts a midtone, leaves black and white;
  // Refine Saturation 0 pulls the colour the curve added back without moving the brightness.
  const tui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-curve"]')
    return { sec: Boolean(sec), head: sec ? (sec.querySelector('.fw-sec-h') || {}).textContent : '', labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sliders: sec ? sec.querySelectorAll('input[type=range]').length : 0 }
  }, IM)
  PL.step(tui.sec && /Tone Curve/.test(tui.head) && tui.labels === 'Highlights,Lights,Darks,Shadows,Shadow split,Midtone split,Highlight split,Refine Saturation' && tui.sliders === 8,
    'DEV Tone Curve: Highlights, Lights, Darks, Shadows, three splits and Refine Saturation ' + JSON.stringify(tui))
  // Every develop label fits its column (no ellipsis), and the long panel shows the scroll cue.
  const fit = await PL.page.evaluate(s => {
    const cut = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-devrow .fw-lbl')].filter(l => l.scrollWidth > l.clientWidth + 1).map(l => l.textContent)
    const body = document.querySelector(s + '[data-testid="image-workbench-body"]'), cue = document.querySelector(s + '[data-testid="fim-more"]')
    const scrolls = body.scrollHeight > body.clientHeight + 8, cs = getComputedStyle(cue)
    // W-15 (w15-img 11286e79, GEM-018): the cue is a 1 px hairline in the strong line colour, no gradient.
    return { cut, scrolls, cue: !cue.classList.contains('is-gone') && cs.display !== 'none' && parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle === 'solid' && cs.backgroundImage === 'none' }
  }, IM)
  PL.step(fit.cut.length === 0 && (!fit.scrolls || fit.cue), 'DEV every develop label fits, and a panel that scrolls shows the hairline cue (no gradient) ' + JSON.stringify(fit))
  // Probe the grey patches (a saturated red at 0.38 sits below the Lights region and stays put).
  const tgrey = async () => { const out = []; for (const [x, y] of TP) out.push((await px(x, y)).dev[1]); return out }
  const avg = v => v.reduce((s, x) => s + x, 0) / v.length
  const tg0 = await tgrey()
  await PL.page.fill(q('[data-testid="fw-dev-curve-lights"] input'), '60'); await key('Tab'); await PL.page.waitForTimeout(150)
  const tg1 = await tgrey(), tr1 = await lastRows(1), ton = (await px(140, 60)).on
  PL.step(ton === "true" && avg(tg1) > avg(tg0) + 4 && JSON.stringify(tr1) === '["Lights*"]',
    'DEV Tone Curve Lights +60 brightens the grey midtones, one "Lights" row ' + JSON.stringify({ tg0, tg1, tr1 }))
  await PL.page.fill(q('[data-testid="fw-dev-curve-refineSaturation"] input'), '0'); await key('Tab'); await PL.page.waitForTimeout(150)
  const tg2 = await tgrey()
  PL.step(Math.abs(avg(tg2) - avg(tg1)) <= 2.5, 'DEV Tone Curve Refine Saturation 0 keeps the brightness the curve set ' + JSON.stringify({ tg1, tg2 }))
  await key('Control+z'); await key('Control+z'); await PL.page.waitForTimeout(150)
  const tz = await PL.page.evaluate(s => ['lights', 'refineSaturation'].map(id => (document.querySelector(s + `[data-testid="fw-dev-curve-${id}"] input`) || {}).dataset.v), IM), tgz = await tgrey()
  PL.step(tz.join() === '0,100' && tgz.join() === tg0.join(), 'DEV Ctrl+Z twice takes Refine and Lights back ' + JSON.stringify({ tz, tgz }))

  // Point Curve: a square graph above the sliders with RGB / Red / Green / Blue. A click on the
  // diagonal adds a point; dragging it up brightens the greys as one History row; Red bends only
  // the red channel; double-click removes the point; the agent sets the same lists.
  const pg = async () => PL.page.evaluate(s => {
    const svg = document.querySelector(s + '[data-testid="fw-dev-curve-points"] .fw-curve-graph')
    if (svg) { const b = svg.getBoundingClientRect(); if (b.top < 0 || b.bottom > innerHeight) svg.scrollIntoView({ block: 'center' }) }
    const r = svg ? svg.querySelector('[data-testid="fw-dev-curve-plot"]').getBoundingClientRect() : null
    const seg = [...document.querySelectorAll(s + '[data-testid="fw-dev-curve-channel"] button')]
    return r && { x: r.left, y: r.top, w: r.width, h: r.height, pts: svg.querySelectorAll('.fw-curve-pt').length, label: svg.getAttribute('aria-label'), seg: seg.map(b => b.textContent).join(), on: (seg.find(b => b.getAttribute('aria-pressed') === 'true') || {}).textContent,
      first: svg.compareDocumentPosition(document.querySelector(s + '[data-testid="fw-dev-curve"] .fw-devrow')) & 4,
      // The graph, its bar and the slider rows end where the Light rows end; the end handles are drawn whole.
      fits: (() => { const edge = document.querySelector(s + '[data-testid="fw-dev-light"] .fw-devrow').getBoundingClientRect().right, ends = [svg, document.querySelector(s + '[data-testid="fw-dev-curve-reset"]'), document.querySelector(s + '[data-testid="fw-dev-curve"] .fw-devrow')].map(e => e.getBoundingClientRect().right)
        // Every control in the bar keeps its whole label (no ellipsis): rendered width >= max-content width.
        const whole = [...document.querySelectorAll(s + '.fw-curve-bar button')].every(b => { const c = b.cloneNode(true); c.style.width = 'max-content'; c.style.position = 'absolute'; c.style.visibility = 'hidden'; b.parentElement.appendChild(c); const need = c.getBoundingClientRect().width; c.remove(); return b.getBoundingClientRect().width + 0.5 >= need })
        return whole && ends.every(x => Math.abs(x - edge) <= 1) && getComputedStyle(svg).overflow === 'visible' })() }
  }, IM)
  // w2-shell: without the bottom strip the inspector is taller and scrolls elsewhere; bring the graph clear of the sticky histogram first.
  await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fw-dev-curve-points"]'); if (g) g.scrollIntoView({ block: 'center' }) }, IM); await PL.page.waitForTimeout(150)
  const g0r = await pg()
  PL.step(g0r && g0r.w >= 200 && Math.abs(g0r.w - g0r.h) <= 1 && g0r.pts === 2 && g0r.seg === 'RGB,Red,Green,Blue' && g0r.on === 'RGB' && g0r.first && g0r.fits,
    'DEV Point Curve: a square graph above the Tone Curve sliders, two end points, channels RGB / Red / Green / Blue ' + JSON.stringify(g0r))
  const gx = (r, x) => r.x + x * r.w, gy = (r, y) => r.y + (1 - y) * r.h
  const pc0 = await tgrey()
  await PL.page.mouse.move(gx(g0r, 0.5), gy(g0r, 0.5)); await PL.page.mouse.down()
  for (let k = 1; k <= 6; k++) await PL.page.mouse.move(gx(g0r, 0.5), gy(g0r, 0.5 + k * 0.03))
  await PL.page.mouse.up()
  // The bridge publish is debounced by 300 ms (use-image-bridge): wait for the published curve, not for a fixed time.
  // GEM-092: a slow page publishes mid-drag (0.62 = 4 of 6 moves); wait until the published middle point is the one
  // the graph draws after mouse-up (rect y -> plot units through the viewBox), not for any 3-point curve.
  await PL.page.waitForFunction(s => { const c = (window.__fake.bridge.state.develop || {}).curve, svg = document.querySelector(s + '[data-testid="fw-dev-curve-points"] .fw-curve-graph')
    const pts = svg ? [...svg.querySelectorAll('.fw-curve-pt')] : [], vb = svg ? svg.viewBox.baseVal : null
    if (!c || c.master.length !== 3 || pts.length !== 3 || !vb) return false
    const view = vb.width + 2 * vb.x, drawn = 1 - (parseFloat(pts[1].getAttribute('y')) + 3.5) / view
    return Math.abs(c.master[1][1] - drawn) < 1e-6 }, IM, { timeout: 4000 }).catch(() => {})
  const pc1 = await tgrey(), pr1 = await lastRows(2), g1r = await pg(), pdoc = await PL.page.evaluate(() => (window.__fake.bridge.state.develop || {}).curve)
  PL.step(g1r.pts === 3 && avg(pc1) > avg(pc0) + 8 && pr1[1] === 'Point Curve*' && pr1[0] !== 'Point Curve' && pdoc && pdoc.master.length === 3 && Math.abs(pdoc.master[1][1] - 0.68) < 0.03,
    'DEV Point Curve: click on the diagonal and drag up brightens the greys, one "Point Curve" row ' + JSON.stringify({ pc0, pc1, pr1, master: pdoc && pdoc.master }))
  const g1b = await pg()
  await PL.page.mouse.dblclick(gx(g1b, 0.5), gy(g1b, 0.68)); await PL.page.waitForTimeout(200)
  const g2r = await pg(), pc2 = await tgrey()
  PL.step(g2r.pts === 2 && pc2.join() === pc0.join(), 'DEV Point Curve: double-click removes the point and the greys return ' + JSON.stringify({ pts: g2r.pts, pc2 }))
  await PL.page.click(q('[data-testid="fw-dev-curve-channel"] button:nth-child(2)'))
  const red0 = (await px(140, 60)).dev, g2b = await pg()
  await PL.page.mouse.move(gx(g2b, 0.5), gy(g2b, 0.5)); await PL.page.mouse.down(); await PL.page.mouse.move(gx(g2b, 0.5), gy(g2b, 0.65)); await PL.page.mouse.up(); await PL.page.waitForTimeout(200)
  const red1 = (await px(140, 60)).dev, prr = await lastRows(1), g3r = await pg()
  PL.step(g3r.on === 'Red' && red1[0] > red0[0] + 5 && Math.abs(red1[1] - red0[1]) <= 1 && Math.abs(red1[2] - red0[2]) <= 1 && JSON.stringify(prr) === '["Point Curve Red*"]',
    'DEV Point Curve Red lifts only the red channel, one "Point Curve Red" row ' + JSON.stringify({ red0, red1, prr }))
  await PL.page.click(q('[data-testid="fw-dev-curve-reset"]')); await PL.page.waitForTimeout(150)
  const red2 = (await px(140, 60)).dev
  PL.step(red2.join() === red0.join(), 'DEV Point Curve Reset straightens the Red curve ' + JSON.stringify({ red0, red2 }))
  await PL.page.click(q('[data-testid="fw-dev-curve-channel"] button:nth-child(1)'))
  // Four rows: point + drag, removal, Red drag, Reset; undo them so the sections below start clean.
  for (let k = 0; k < 4; k++) await key('Control+z')
  await PL.page.waitForTimeout(150)
  // Pro curve: the picture's histogram sits behind the curve (tinted per channel); the end handles
  // are drawn whole inside the graph; hovering a point reads input -> output.
  const ch0 = await PL.page.evaluate(s => { const svg = document.querySelector(s + '[data-testid="fw-dev-curve-points"] .fw-curve-graph'), h = svg.querySelector('[data-testid="fw-dev-curve-hist"]'), b = svg.getBoundingClientRect()
    const pts = [...svg.querySelectorAll('.fw-curve-pt')].map(p => p.getBoundingClientRect()), d = h.getAttribute('d') || ''
    return { d: d.length, peak: (() => { const y = [...d.matchAll(/L[\d.]+ ([\d.]+)/g)].map(m => +m[1]); return y.length ? Math.min(...y) : 999 })(), fill: getComputedStyle(h).fill,
      whole: pts.every(p => p.left >= b.left - 0.5 && p.right <= b.right + 0.5 && p.top >= b.top - 0.5 && p.bottom <= b.bottom + 0.5), reset: (svg.closest('.fw-curve').querySelector('[data-testid="fw-dev-curve-reset"]') || {}).textContent }
  }, IM)
  await PL.page.click(q('[data-testid="fw-dev-curve-channel"] button:nth-child(2)'))
  const chR = await PL.page.evaluate(s => { const h = document.querySelector(s + '[data-testid="fw-dev-curve-hist"]'); return { d: h.getAttribute('d'), fill: getComputedStyle(h).fill } }, IM)
  await PL.page.click(q('[data-testid="fw-dev-curve-channel"] button:nth-child(1)'))
  const chM = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-dev-curve-hist"]').getAttribute('d'), IM)
  PL.step(ch0.d > 1000 && ch0.peak < 100 && chR.d !== chM.d && chR.fill !== ch0.fill && ch0.whole && ch0.reset === '',
    'DEV Point Curve: the histogram lies behind the curve and follows the channel (tinted), end handles drawn whole, Reset is the row reset icon ' + JSON.stringify({ ch0, chRfill: chR.fill }))
  await PL.page.waitForTimeout(600); const hAt0 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)
  const fade = await PL.page.evaluate(s => { const h = document.querySelector(s + '.fw-dev-hist'), a = getComputedStyle(h, '::after'); return { h: parseFloat(a.height), bg: a.backgroundImage.startsWith('linear-gradient'), pos: a.position } }, IM)
  PL.step(fade.h >= 24 && fade.bg && fade.pos === 'absolute', 'DEV content scrolling under the sticky histogram fades out (no hard cut) ' + JSON.stringify(fade))
  const c0 = await pg(), cg0 = await tgrey()
  await PL.page.mouse.move(gx(c0, 0.5), gy(c0, 0.5)); await PL.page.mouse.down()
  await PL.page.mouse.move(gx(c0, 0.5), gy(c0, 0.6)); await PL.page.mouse.move(gx(c0, 0.5), gy(c0, 0.62)); await PL.page.waitForTimeout(80)
  await PL.shot('dev-1920-curve')
  const crd = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-dev-curve-read"]') || {}).textContent || '', IM)
  // Off the bottom-left corner: the point goes (and the greys return) while still held.
  await PL.page.mouse.move(c0.x - 30, c0.y + c0.h + 30); await PL.page.waitForTimeout(150)
  const offHeld = await pg(), offG = await tgrey()
  // Back in before release: it returns. Then off again and released: gone.
  await PL.page.mouse.move(gx(c0, 0.5), gy(c0, 0.6)); await PL.page.waitForTimeout(150)
  const cbk = await pg()
  await PL.page.mouse.move(c0.x - 30, c0.y + c0.h + 30); await PL.page.mouse.up()
  // The bridge publish is debounced by 300 ms (use-image-bridge): wait for the published curve, not for a fixed time.
  await PL.page.waitForFunction(() => { const c = (window.__fake.bridge.state.develop || {}).curve; return c && c.master.length === 0 }, null, { timeout: 4000 }).catch(() => {})
  const cgn = await pg(), goneG = await tgrey(), gdoc = await PL.page.evaluate(() => (window.__fake.bridge.state.develop || {}).curve)
  PL.step(/^12[78] → 15[6-9]$/.test(crd) && offHeld.pts === 2 && offG.join() === cg0.join() && cbk.pts === 3 && cgn.pts === 2 && goneG.join() === cg0.join() && gdoc && gdoc.master.length === 0,
    'DEV Point Curve: a point dragged off the graph is removed (back in before release it returns); the readout shows input -> output while dragging ' + JSON.stringify({ crd, held: offHeld.pts, back: cbk.pts, gone: cgn.pts, master: gdoc && gdoc.master }))
  // The end points are the black and white points: dragged off they stay (clamped to the edge).
  const e0 = await pg()
  // Each move is awaited on its own frame and the result waited for (fixed sleeps lost the drag under gate load).
  await PL.page.mouse.move(gx(e0, 1), gy(e0, 1)); await PL.page.waitForTimeout(80); await PL.page.mouse.down(); await PL.page.waitForTimeout(80)
  await PL.page.mouse.move(e0.x + e0.w + 40, e0.y - 40, { steps: 4 }); await PL.page.waitForTimeout(80); await PL.page.mouse.move(gx(e0, 1), gy(e0, 0.9), { steps: 4 }); await PL.page.waitForTimeout(80); await PL.page.mouse.up()
  // Wait for the end value itself: two points already hold mid-drag, and the published state lags a frame
  // behind (it read 0.966, a value on the way from 1 to 0.9). A curve that settles elsewhere still fails.
  await PL.page.waitForFunction(() => { const c = (window.__fake.bridge.state.develop || {}).curve; return c && c.master.length === 2 && Math.abs(c.master[1][1] - 0.9) < 0.03 }, null, { timeout: 4000 }).catch(() => {})
  const e1 = await pg(), edoc = await PL.page.evaluate(() => (window.__fake.bridge.state.develop || {}).curve)
  PL.step(e1.pts === 2 && edoc && edoc.master.length === 2 && Math.abs(edoc.master[1][1] - 0.9) < 0.03,
    'DEV Point Curve: the white point dragged off the graph stays and moves (end points are never removed) ' + JSON.stringify({ pts: e1.pts, master: edoc && edoc.master }))
  await PL.page.waitForTimeout(600)
  for (let k = 0; k < 8 && (await PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)) > hAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(600) }

  // C1 Color Mixer (Lightroom HSL): below Color; Hue / Saturation / Luminance tabs over eight bands,
  // each slider's track in its band's colour. Red Saturation -100 greys the red disc and leaves the grey;
  // one History row; the Saturation tab is marked changed; the agent sets a band the same way.
  const mxs = () => PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-mixer"]'), secs = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-sec')].map(e => e.dataset.blk)
    const tabs = sec ? [...sec.querySelectorAll('[data-testid="fw-dev-mixer-tabs"] button')] : []
    const rng = sec ? [...sec.querySelectorAll('input[type=range]')] : []
    const tr = e => { const v = e.style.getPropertyValue('--trk'); return /gradient/.test(v) && e.classList.contains('is-band') }
    const rule = [...document.styleSheets].flatMap(x => { try { return [...x.cssRules] } catch { return [] } }).some(r => /is-band::-webkit-slider-runnable-track/.test(r.selectorText || '') && /--trk/.test(r.cssText))
    return { sec: Boolean(sec), order: secs.join(), tabs: tabs.map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '') + (b.dataset.changed === 'true' ? '!' : '')).join(),
      labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sliders: rng.length, tracks: rng.filter(tr).length, rule,
      red: rng[0] ? rng[0].style.getPropertyValue('--trk') : '', tabH: tabs[0] ? Math.round(tabs[0].getBoundingClientRect().height) : 0 }
  }, IM)
  const mx0 = await mxs()
  PL.step(mx0.sec && mx0.order.startsWith('light,color,mixer,grading') && mx0.tabs === 'Hue*,Saturation,Luminance,All' /* Design change lane tat: the All tab joins (Lightroom), not a weakened check */ && mx0.labels === 'Red,Orange,Yellow,Green,Aqua,Blue,Purple,Magenta' && mx0.sliders === 8 && mx0.tracks === 8 && mx0.rule && mx0.tabH >= 24,
    'C1 Color Mixer below Color: Hue · Saturation · Luminance tabs over eight bands, every track in its band colour ' + JSON.stringify(mx0))
  await PL.page.click(q('[data-testid="fw-dev-mixer-tabs"] button:nth-child(2)')); await PL.page.waitForTimeout(120)
  const mxd0 = await px(300, 200), mxg0 = await px(150, 50)
  await PL.page.fill(q('[data-testid="fw-dev-mixer-redSat"] input'), '-100'); await key('Tab'); await PL.page.waitForTimeout(250)
  const mxd1 = await px(300, 200), mxg1 = await px(150, 50), mxr = await lastRows(1), mx1 = await mxs()
  const mxSpread = v => Math.max(...v) - Math.min(...v)
  PL.step(mxd1.on === 'true' && mxSpread(mxd0.dev) > 60 && mxSpread(mxd1.dev) < mxSpread(mxd0.dev) / 3 && mxg1.dev.join() === mxg0.dev.join() && JSON.stringify(mxr) === '["Red Saturation*"]' && mx1.tabs === 'Hue,Saturation*!,Luminance,All!' /* lane tat: All is marked changed too */,
    'C1 Red Saturation -100 greys the red disc, leaves the grey, one "Red Saturation" row; the tab is marked changed ' + JSON.stringify({ disc: [mxd0.dev, mxd1.dev], grey: [mxg0.dev, mxg1.dev], mxr, tabs: mx1.tabs }))
  await key('Control+z'); await PL.page.waitForTimeout(200)
  await PL.page.fill(q('[data-testid="fw-dev-mixer-orangeSat"] input'), '-20'); await key('Tab'); await PL.page.waitForTimeout(200)
  await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-dev-mixer"]').scrollIntoView({ block: 'center' }), IM); await PL.shot('dev-1920-mixer')
  await key('Control+z'); await PL.page.waitForTimeout(150)
  const mxd2 = await px(300, 200)
  PL.step(mxd2.dev.join() === mxd0.dev.join(), 'C1 Ctrl+Z gives the red back ' + JSON.stringify({ disc: mxd2.dev }))
  await PL.page.click(q('[data-testid="fw-dev-mixer-tabs"] button:nth-child(1)')); await PL.page.waitForTimeout(120)

  // Effects: below the Tone Curve; Vignette and Grain carry indented sub-controls. Vignette darkens the
  // corners and leaves the centre; Grain varies the flat grey; both undo as one step each.
  const fui = await PL.page.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-effects"]'), secs = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-sec')].map(e => e.dataset.blk)
    const sub = sec ? [...sec.querySelectorAll('.fw-devrow.is-sub')] : []
    return { sec: Boolean(sec), order: secs.join(), labels: sec ? [...sec.querySelectorAll('.fw-lbl')].map(l => l.textContent).join() : '', sliders: sec ? sec.querySelectorAll('input[type=range]').length : 0,
      sub: sub.map(r => r.dataset.control).join(), indent: sub[0] ? getComputedStyle(sub[0]).paddingLeft : '' }
  }, IM)
  PL.step(fui.sec && fui.order.startsWith('light,color,mixer,grading,curve,detail,effects,presets') && fui.labels === 'Texture,Clarity,Dehaze,Vignette,Midpoint,Feather,Roundness,Highlights,Grain,Size,Roughness' && fui.sliders === 11 &&
    fui.sub === 'vigMidpoint,vigFeather,vigRoundness,vigHighlights,grainSize,grainRoughness' && fui.indent === '14px',
    'DEV Effects: Texture, Clarity, Dehaze, Vignette, Grain below Color; the Vignette and Grain shape controls are indented under them ' + JSON.stringify(fui))
  const fc0 = await px(6, 6), fm0 = await px(300, 200)
  await PL.page.fill(q('[data-testid="fw-dev-effects-vignette"] input'), '-60'); await key('Tab'); await PL.page.waitForTimeout(150)
  const fc1 = await px(6, 6), fm1 = await px(300, 200), vgr = await lastRows(1)
  PL.step(fc1.on === "true" && fc1.dev[0] < fc0.dev[0] - 20 && fm1.dev.join() === fm0.dev.join() && JSON.stringify(vgr) === '["Vignette*"]',
    'DEV Effects Vignette -60 darkens the corner, leaves the centre, one "Vignette" row ' + JSON.stringify({ corner: [fc0.dev, fc1.dev], centre: [fm0.dev, fm1.dev], vgr }))
  const greys = async () => { const out = []; for (const [x, y] of [[120, 40], [140, 60], [160, 45], [180, 70], [130, 80]]) out.push((await px(x, y)).dev[1]); return out }
  const g0 = await greys()
  await PL.page.fill(q('[data-testid="fw-dev-effects-grain"] input'), '60'); await key('Tab'); await PL.page.waitForTimeout(150)
  const g1 = await greys(), g2 = await greys()
  // The vignette is still on, so the grey is not flat: grain shows as an uneven change per pixel.
  const gd = g1.map((v, i) => v - g0[i])
  PL.step(new Set(gd).size > 2 && Math.max(...gd.map(Math.abs)) >= 3 && g1.join() === g2.join(),
    'DEV Effects Grain 60 moves neighbouring pixels by different amounts, and the grain stays put between renders ' + JSON.stringify({ g0, g1, gd }))
  await key('Control+z'); await key('Control+z'); await PL.page.waitForTimeout(150)
  const fz = await PL.page.evaluate(s => ['vignette', 'grain'].map(id => (document.querySelector(s + `[data-testid="fw-dev-effects-${id}"] input`) || {}).dataset.v), IM), cz = await px(6, 6)
  PL.step(fz.join() === '0,0' && cz.dev.join() === fc0.dev.join(), 'DEV Ctrl+Z twice takes Grain and Vignette back ' + JSON.stringify({ fz, corner: cz.dev }))
  // Impeccable gate: FS_DUMP_DIR=<dir> also writes this Edit screen as self-contained HTML.
  if (process.env.FS_DUMP_DIR) {
    const html = await PL.page.evaluate(() => {
      const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\n') } catch { return '' } }).join('\n')
      const root = document.documentElement.cloneNode(true)
      root.querySelectorAll('script,style,link[rel=stylesheet]').forEach(e => e.remove())
      const st = document.createElement('style'); st.textContent = css; (root.querySelector('head') || root).appendChild(st)
      return '<!doctype html>\n' + root.outerHTML
    })
    require('fs').mkdirSync(process.env.FS_DUMP_DIR, { recursive: true }); require('fs').writeFileSync(require('path').join(process.env.FS_DUMP_DIR, 'image-edit-light.html'), html)
  }

  // The agent drives the same document through the bridge.
  await PL.page.waitForTimeout(700)
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const st0 = await PL.page.evaluate(() => window.__fake.bridge.state.develop)
  const a1 = await agent('set_develop', { light: { shadows: 30, highlights: -40 } }); await PL.page.waitForTimeout(500)
  const v3 = await vals(), r3 = await lastRows(1), st1 = await PL.page.evaluate(() => window.__fake.bridge.state.develop)
  PL.step(st0 && st0.light.exposure === 1 && st0.neutral === false && a1 && a1.ok && a1.applied.changed && v3.shadows === '30' && v3.highlights === '-40' && JSON.stringify(r3) === '["Light (Hermes)*"]' && st1 && st1.light.shadows === 30,
    'DEV agent: state.develop shows the Light values; set_develop sets shadows/highlights like the sliders, one "Light (Hermes)" row, and the state follows ' + JSON.stringify({ st0, a1: a1 && a1.applied, r3 }))
  const a2 = await agent('reset_develop'); await PL.page.waitForTimeout(300)
  const v4 = await vals(), p4 = await px(150, 50)
  PL.step(a2 && a2.ok && a2.applied.reset === true && Object.values(v4).every(v => v === '0') && p4.on === 'false',
    'DEV agent: reset_develop returns every develop value to 0 and hides the render ' + JSON.stringify({ a2: a2 && a2.applied, v4 }))
  await key('Control+z'); const v5 = await vals()
  PL.step(v5.shadows === '30', 'DEV the agent reset is one undoable step ' + JSON.stringify(v5))

  // The agent reads the Edit History and walks it like Ctrl+Z / Ctrl+Y.
  await PL.page.waitForTimeout(500)
  const h0 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.history)
  const labels = h0.steps.map(s => s.label), last = h0.first + h0.steps.length - 1
  // Hermes' step replaced the undone Contrast; Ctrl+Z just undid the agent reset.
  PL.step(h0.at === last - 1 && labels.slice(-3).join() === 'Exposure,Light (Hermes),Reset all' && h0.steps.slice(-1)[0].kind === 'develop' && h0.steps[0].kind === 'selection',
    'DEV state.develop.history lists the Edit steps (selection and Light), at = the current one ' + JSON.stringify({ at: h0.at, tail: labels.slice(-4) }))
  const u = await agent('edit_undo'); const vu = await vals()
  const r = await agent('edit_redo'); const vr = await vals()
  const rr = await agent('edit_redo'); const vr2 = await vals()
  const bad = await agent('edit_redo')
  const jmp = await agent('edit_history_jump', { at: last - 2 }); const vj = await vals()
  const acks = await PL.page.evaluate(() => window.__fake.bridge.ackLog.slice(-3).map(a => a && (a.reason_code || a.ok)))
  PL.step(u && u.ok && u.applied.label === 'Exposure' && vu.exposure === '1' && vu.shadows === '0' && r && r.ok && vr.shadows === '30' && rr && rr.ok && Object.values(vr2).every(v => v === '0') && bad && !bad.ok && bad.reason_code === 'image_history_edge' && jmp && jmp.ok && jmp.applied.label === 'Exposure' && vj.exposure === '1' && vj.shadows === '0',
    'DEV agent edit_undo / edit_redo / edit_history_jump move the same History as the keys; redo past the end is refused ' + JSON.stringify({ u: u && u.applied, r: r && r.applied, rr: rr && rr.applied, jmp: jmp && jmp.applied, bad: bad && bad.reason_code, acks }))

  // The agent looks at the picture as it is shown: Light applied, scaled to the asked edge.
  await agent('edit_history_jump', { at: last - 1 })
  const m1 = await agent('set_edit_mode', { mode: 'masks' })
  const m1s = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-sel"]')), IM)
  const m2 = await agent('set_edit_mode', { mode: 'adjust' })
  const st2 = await PL.page.evaluate(() => { const B = window.__fake.bridge; const snap = B && B.lastState ? B.lastState() : null; return snap && snap.develop ? snap.develop.mode : null }).catch(() => null)
  PL.step(m1 && m1.ok && m1.applied.mode === 'masks' && m1s && m2 && m2.ok && m2.applied.mode === 'adjust', 'DEV agent set_edit_mode switches the Edit panel like a click ' + JSON.stringify({ m1: m1 && m1.applied, m2: m2 && m2.applied, st2 }))
  const view = await agent('view_edit', { edge: 300 })
  const vimg = await PL.page.evaluate(async () => {
    const B = window.__fake.bridge, v = Object.values(B.views).slice(-1)[0]
    if (!v) return null
    const img = new Image(); img.src = v.data_url; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    return { w: img.width, h: img.height, grey: [...g.getImageData(75, 25, 1, 1).data.slice(0, 3)], chars: v.data_url.length }
  })
  PL.step(view && view.ok && view.applied.rendered === true && view.applied.width === 300 && view.applied.height === 200 && view.applied.source_width === 600 && vimg && vimg.w === 300 && vimg.grey[0] > 135 && Math.abs(vimg.grey[0] - vimg.grey[2]) <= 4,
    'DEV agent view_edit hands over the shown picture (Light applied: the #777 grey is lifted, not 119) as a JPEG at the asked edge ' + JSON.stringify({ applied: view && view.applied, vimg }))
  await agent('edit_history_jump', { at: h0.at })  // back where the keys left it
  await PL.page.click(q('[data-testid="fw-dev-reset"]')); await PL.page.waitForTimeout(100)
  await PL.page.click(q('[data-testid="fw-dock-tab-layers"]')).catch(() => {}); await PL.page.waitForTimeout(100)
  const sha2 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-layer-original"]') || { dataset: {} }).dataset.sha, IM)
  PL.step(sha2 === sha, 'DEV the Original keeps its sha256 through every develop step')

  // Light is kept per picture: a fresh page (an app restart) reopens the picture with its Light;
  // the History starts over at "Open picture".
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  await fillNum('exposure', 0.75); await key('Tab'); await PL.page.waitForTimeout(200)
  // IMG-208 (lane w22-img2): the agent acts on the revision it READ. The hand's Exposure is published by the pane
  // 300 ms later (debounced); when that answer lands after the agent's read but before the pane takes the action,
  // the pane holds a newer revision and refuses image_state_conflict (order of answers, not time: under burn 64 in
  // 1 of 3 runs). Like a real agent (and GEM-092 for presets), read the state once it shows the hand's edit.
  await PL.page.waitForFunction(() => { const d = (window.__fake.bridge.state || {}).develop; return d && d.light && d.light.exposure === 0.75 }, null, { timeout: 6000 }).catch(() => {})
  // The order itself, made deterministic: an action carrying the revision from BEFORE that publish is refused
  // (the pane does not apply a stale request), and nothing of it is applied.
  const stale = await PL.page.evaluate(async () => {
    const B = window.__fake.bridge, id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''), now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action: 'set_develop', payload: { color: { temp: 77 } }, expected_revision: B.revision - 1, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  })
  const staleC = await cvals()
  PL.step(stale && stale.ok === false && stale.reason_code === 'image_state_conflict' && staleC.temp === '0',
    'IMG-208 order: an agent action read before the pane published the hand edit is refused image_state_conflict and changes nothing ' + JSON.stringify({ stale: stale && stale.reason_code, temp: staleC.temp }))
  // The agent sets Color through the same action; the state reports it.
  const ac = await agent('set_develop', { color: { temp: -40, vibrance: 25 } }); await PL.page.waitForTimeout(700)
  const acs = await PL.page.evaluate(() => window.__fake.bridge.state.develop), acr = await lastRows(1)
  PL.step(ac && ac.ok && ac.applied.changed && ac.applied.color.temp === -40 && ac.applied.light.exposure === 0.75 && acs.color && acs.color.temp === -40 && acs.color.vibrance === 25 && JSON.stringify(acr) === '["Color (Hermes)*"]',
    'DEV agent: set_develop {color} sets Temp/Vibrance like the sliders, one "Color (Hermes)" row; state.develop.color follows ' + JSON.stringify({ applied: ac && ac.applied, rc: ac && ac.reason_code, color: acs && acs.color, acr }))
  const am = await agent('set_develop', { mixer: { redHue: 40, blueLum: -30 } }); await PL.page.waitForTimeout(700)
  const ams = (await PL.page.evaluate(() => window.__fake.bridge.state.develop)) || {}, amr = await lastRows(1)
  PL.step(am && am.ok && am.applied.changed && am.applied.mixer.redHue === 40 && ams.mixer && ams.mixer.blueLum === -30 && ams.mixer.greenSat === 0 && JSON.stringify(amr) === '["Color Mixer (Hermes)*"]',
    'C1 agent: set_develop {mixer} sets bands, one "Color Mixer (Hermes)" row; state.develop.mixer follows ' + JSON.stringify({ applied: am && am.applied && am.applied.mixer && { redHue: am.applied.mixer.redHue }, amr }))
  await agent('reset_develop', { group: 'mixer' }); await PL.page.waitForTimeout(400)
  const ae = await agent('set_develop', { effects: { vignette: -30, grain: 20 } }); await PL.page.waitForTimeout(700)
  const aes = await PL.page.evaluate(() => window.__fake.bridge.state.develop), aer = await lastRows(1)
  PL.step(ae && ae.ok && ae.applied.changed && ae.applied.effects.vignette === -30 && ae.applied.effects.grain === 20 && aes.effects && aes.effects.vignette === -30 && aes.effects.vigMidpoint === 50 && JSON.stringify(aer) === '["Effects (Hermes)*"]',
    'DEV agent: set_develop {effects} sets Vignette/Grain, one "Effects (Hermes)" row; state.develop.effects follows ' + JSON.stringify({ applied: ae && ae.applied, effects: aes && aes.effects, aer }))
  await agent('set_develop', { effects: { vignette: 0, grain: 0 } }); await PL.page.waitForTimeout(300)
  const at = await agent('set_develop', { curve: { darks: -40, splitMid: 60 } }); await PL.page.waitForTimeout(700)
  const ats = (await PL.page.evaluate(() => window.__fake.bridge.state.develop)) || {}, atr = await lastRows(1)
  PL.step(at && at.ok && at.applied.changed && at.applied.curve.darks === -40 && at.applied.curve.splitMid === 60 && ats.curve && ats.curve.darks === -40 && ats.curve.refineSaturation === 100 && JSON.stringify(atr) === '["Tone Curve (Hermes)*"]',
    'DEV agent: set_develop {curve} sets Darks and a split, one "Tone Curve (Hermes)" row; state.develop.curve follows ' + JSON.stringify({ applied: at && at.applied, curve: ats.curve, atr }))
  await agent('set_develop', { curve: { darks: 0, splitMid: 50 } }); await PL.page.waitForTimeout(300)
  const ag = await agent('set_develop', { grading: { highlightsSat: 40, highlightsHue: 35, balance: 20 } }); await PL.page.waitForTimeout(700)
  const ags = (await PL.page.evaluate(() => window.__fake.bridge.state.develop)) || {}, agr = await lastRows(1)
  PL.step(ag && ag.ok && ag.applied.changed && ag.applied.grading.highlightsHue === 35 && ags.grading && ags.grading.highlightsSat === 40 && ags.grading.blending === 50 && JSON.stringify(agr) === '["Grading (Hermes)*"]',
    'DEV agent: set_develop {grading} tints the highlights, one "Grading (Hermes)" row; state.develop.grading follows ' + JSON.stringify({ applied: ag && ag.applied && ag.applied.grading, agr }))
  await agent('set_develop', { grading: { highlightsSat: 0, highlightsHue: 0, balance: 0 } }); await PL.page.waitForTimeout(700)
  const pac = await agent('set_develop', { curve: { master: [[0, 0], [0.5, 0.65], [1, 1]] } }); await PL.page.waitForTimeout(700)
  const pacs = ((await PL.page.evaluate(() => window.__fake.bridge.state.develop)) || {}).curve, pacr = await lastRows(1), pacg = await pg()
  PL.step(pac && pac.ok && pac.applied.changed && JSON.stringify(pac.applied.curve.master) === '[[0,0],[0.5,0.65],[1,1]]' && pacs && pacs.master.length === 3 && pacg.pts === 3 && JSON.stringify(pacr) === '["Tone Curve (Hermes)*"]',
    'DEV agent: set_develop {curve: {master}} bends the Point Curve, one "Tone Curve (Hermes)" row; the graph shows it ' + JSON.stringify({ applied: pac && pac.applied && pac.applied.curve, pacr, pts: pacg.pts }))
  await agent('set_develop', { curve: { master: [] } }); await PL.page.waitForTimeout(700)
  const ad = await agent('set_develop', { detail: { sharpen: 70, sharpenMasking: 20, nrLuminance: 40, nrColorSmoothness: 80 } }); await PL.page.waitForTimeout(700)
  const ads = (await PL.page.evaluate(() => window.__fake.bridge.state.develop)) || {}, adr = await lastRows(1)
  PL.step(ad && ad.ok && ad.applied.changed && ad.applied.detail.sharpen === 70 && ads.detail && ads.detail.sharpenMasking === 20 && ads.detail.nrLuminance === 40 && ads.detail.nrColorSmoothness === 80 && ads.detail.nrDetail === 50 && JSON.stringify(adr) === '["Detail (Hermes)*"]',
    'DEV agent: set_develop {detail} sets Sharpening/Masking, one "Detail (Hermes)" row; state.develop.detail follows ' + JSON.stringify({ applied: ad && ad.applied && ad.applied.detail, adr }))
  await agent('set_develop', { detail: { sharpen: 0, sharpenMasking: 0, nrLuminance: 0, nrColorSmoothness: 50 } }); await PL.page.waitForTimeout(700)
  // The agent resets one group and shows Before like the key; an untouched group has nothing to reset.
  const ab1 = await agent('set_develop_before', { on: true }); await PL.page.waitForTimeout(600)
  const abs1 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.before), abp1 = await px(150, 50)
  const ag0 = await agent('reset_develop', { group: 'detail' })
  const agl0 = await vals(), agc0 = await cvals()
  const ag1 = await agent('reset_develop', { group: 'color' }); await PL.page.waitForTimeout(600)
  const agc = await cvals(), agl = await vals(), agrr = await lastRows(1), abs2 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.before)
  PL.step(ab1 && ab1.ok && ab1.applied.before === true && abs1 === true && abp1.on === 'false' && ag0 && ag0.ok && ag0.applied.reset === false && ag1 && ag1.ok && ag1.applied.reset === true &&
    Object.values(agc0).some(v => v !== '0') && Object.values(agc).every(v => v === '0') && JSON.stringify(agl) === JSON.stringify(agl0) && JSON.stringify(agrr) === '["Reset Color*"]' && !abs2,
    'DEV agent: set_develop_before shows the Original; reset_develop {group} resets that group only (one "Reset Color" row) and ends Before ' + JSON.stringify({ ab1: ab1 && ab1.applied, ag0: ag0 && ag0.applied, ag1: ag1 && ag1.applied, agc, agl, agrr, abs1, abp1: abp1.on, abs2: Boolean(abs2) }))
  await key('Control+z'); await PL.page.waitForTimeout(700)
  // B3: each group's eye switches it off like Lightroom's panel switch: values kept, drawn neutral,
  // one History row; moving one of its values turns it on again; the agent has the same switch.
  const bh = () => PL.page.evaluate(() => window.__fake.bridge.state.develop.history.at)
  const bAt0 = await bh()
  await agent('reset_develop'); await agent('set_develop', { light: { exposure: 1 } }); await PL.page.waitForTimeout(700)
  const bOn = await px(150, 50)
  await PL.page.click(q('[data-testid="fw-dev-sec-on-light"]')); await PL.page.waitForTimeout(700)
  const bOff = await px(150, 50), bv = await vals(), br = await lastRows(1)
  const bs = await PL.page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-dev-light"]'), eye = document.querySelector(s + '[data-testid="fw-dev-sec-on-light"]'), d = window.__fake.bridge.state.develop
    const t = sec.querySelector('.fw-sec-t'), lum = c => { const u = c.startsWith('color('), m = c.replace(/^color\(srgb/, '').match(/[\d.]+/g).map(Number); return (m[3] === undefined ? 1 : m[3]) * (u ? 255 : 1) * (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) }
    return { off: d.off, pressed: eye.getAttribute('aria-pressed'), cls: sec.classList.contains('is-off'), dim: Math.round(lum(getComputedStyle(document.querySelector(s + '[data-testid="fw-dev-color"] .fw-sec-t')).color) - lum(getComputedStyle(t).color)),
      before: document.querySelector(s + '[data-testid="fw-dev-before"]').disabled, eyes: document.querySelectorAll(s + '.fw-dev-sec-on').length,
      eyeLit: Math.round(lum(getComputedStyle(eye).color) - lum(getComputedStyle(document.querySelector(s + '[data-testid="fw-dev-sec-on-color"]')).color)),
      bare: [eye, document.querySelector(s + '[data-testid="fw-dev-sec-on-color"]')].every(b => { const c = getComputedStyle(b); return c.backgroundColor === 'rgba(0, 0, 0, 0)' && (c.borderColor === 'rgba(0, 0, 0, 0)' || parseFloat(c.borderWidth) === 0) }) } }, IM)
  await PL.shot('dev-1920-group-off')
  await fillNum('exposure', 2); await PL.page.waitForTimeout(700)
  const bBack = await px(150, 50), bOff2 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.off || [])
  const ba = await agent('set_develop_group', { group: 'light', on: false }); await PL.page.waitForTimeout(700)
  const baOff = await px(150, 50), bas = await PL.page.evaluate(() => window.__fake.bridge.state.develop.off)
  await key('Control+z'); await PL.page.waitForTimeout(700)
  const bUndo = await px(150, 50)
  PL.step(bOn.on === 'true' && bOff.on === 'false' && bv.exposure === '1' && JSON.stringify(br) === '["Light off*"]' && JSON.stringify(bs.off) === '["light"]' && bs.pressed === 'false' && bs.cls && bs.dim >= 60 && bs.bare && bs.eyeLit >= 40 && bs.before && bs.eyes === 7 &&
    bBack.on === 'true' && JSON.stringify(bOff2) === '[]' && ba && ba.ok && ba.applied.changed === true && baOff.on === 'false' && JSON.stringify(bas) === '["light"]' && bUndo.on === 'true',
    'DEV group eye (Lightroom panel switch): off keeps the values and shows the picture without the group, one "Light off" row, dimmed title; moving Exposure turns it on; the agent switch is one undo step ' + JSON.stringify({ bOn: bOn.on, bOff: bOff.on, bv: bv.exposure, br, bs, bBack: bBack.on, bOff2, ba: ba && ba.applied, baOff: baOff.on, bas, bUndo: bUndo.on }))
  for (let k = 0; k < 10 && (await bh()) > bAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(500) }
  // B2: clipping on the picture like Lightroom: J (or the histogram's corner marks) paints clipped
  // highlights red and clipped shadows blue; a view only (no History row, the histogram and the
  // agent's view stay clean); Alt on a Light slider shows the threshold view while it is held.
  const b2CAt0 = await bh()
  const b2Census = () => PL.page.evaluate(s => {
    const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), c = document.createElement('canvas'); c.width = 600; c.height = 400
    const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); const d = g.getImageData(0, 0, 600, 400).data
    let red = 0, blue = 0, black = 0, n = 0
    for (let i = 0; i < d.length; i += 16) { n++; const r = d[i], gg = d[i + 1], b = d[i + 2]; if (r === 255 && gg === 0 && b === 0) red++; else if (r < 40 && gg > 100 && gg < 130 && b === 255) blue++; else if (r === 0 && gg === 0 && b === 0) black++ }
    const h = document.querySelector(s + '[data-testid="fw-dev-hist"]').dataset
    return { on: dev.dataset.on, red: Math.round(red / n * 100), blue: Math.round(blue / n * 100), black: Math.round(black / n * 100), high: Number(h.high), low: Number(h.low) } }, IM)
  await agent('reset_develop'); await agent('set_develop', { light: { exposure: 4, whites: 100 } }); await PL.page.waitForTimeout(700)
  const k0 = await b2Census(), b2CRows0 = await bh()
  await key('j'); await PL.page.waitForTimeout(700)
  const k1 = await b2Census(), b2CRows1 = await bh()
  const b2Cb = await PL.page.evaluate(s => { const hi = document.querySelector(s + '[data-testid="fw-dev-clip-high"]'), c = getComputedStyle(hi); return { st: window.__fake.bridge.state.develop.clipping, lo: document.querySelector(s + '[data-testid="fw-dev-clip-low"]').getAttribute('aria-pressed'), hi: hi.getAttribute('aria-pressed'), line: parseFloat(c.borderTopWidth), fill: c.backgroundColor !== 'rgba(0, 0, 0, 0)', size: Math.round(hi.getBoundingClientRect().width) } }, IM)
  await PL.shot('dev-1920-clipping')
  const b2Cv = await agent('view_edit', { edge: 256 })
  const b2CvRed = b2Cv && b2Cv.ok ? await PL.page.evaluate(async () => { const v = Object.values(window.__fake.bridge.views).slice(-1)[0]; const im = new Image(); im.src = v.data_url; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, n = 0; for (let i = 0; i < d.length; i += 4) { n++; if (d[i] > 230 && d[i + 1] < 40 && d[i + 2] < 40) r++ } return Math.round(r / n * 100) }).catch(() => -1) : -2
  await agent('reset_develop'); await agent('set_develop', { curve: { master: [[0, 0], [0.6, 0], [1, 1]] } }); await PL.page.waitForTimeout(700)
  const k2 = await b2Census()
  await key('j'); await PL.page.waitForTimeout(500)
  const k3 = await b2Census(), b2COff = await PL.page.evaluate(() => window.__fake.bridge.state.develop.clipping || null)
  await PL.page.click(q('[data-testid="fw-dev-clip-low"]')); await PL.page.waitForTimeout(500)
  const k4 = await b2Census()
  const b2Ca = await agent('set_develop_clipping', { shadows: false }); await PL.page.waitForTimeout(500)
  const k5 = await b2Census()
  // Alt held on the Blacks slider: the shadow threshold view (white, clipped channels dark) while it is held.
  const b2Tr = await PL.page.locator(q('input[aria-label="Blacks slider"]')).boundingBox()
  await PL.page.keyboard.down('Alt'); await PL.page.mouse.move(b2Tr.x + 2, b2Tr.y + b2Tr.height / 2); await PL.page.mouse.down(); await PL.page.waitForTimeout(400)
  const b2THeld = await PL.page.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); const d = g.getImageData(0, 0, 600, 400).data; let w = 0, n = 0; for (let i = 0; i < d.length; i += 16) { n++; if (d[i] === 255 && d[i + 1] === 0 && d[i + 2] === 0) w++ } return Math.round(w / n * 1000) / 10 }, IM)
  await PL.page.mouse.up(); await PL.page.keyboard.up('Alt'); await PL.page.waitForTimeout(500)
  const b2TUp = await b2Census()
  const b2TUpRed = await (() => PL.page.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); const d = g.getImageData(0, 0, 600, 400).data; let w = 0, n = 0; for (let i = 0; i < d.length; i += 16) { n++; if (d[i] === 255 && d[i + 1] === 0 && d[i + 2] === 0) w++ } return Math.round(w / n * 1000) / 10 }, IM))()
  PL.step(k0.high > 5 && k0.red === 0 && k1.red >= k0.high - 5 && k1.high === k0.high && b2CRows1 === b2CRows0 && JSON.stringify(b2Cb.st) === '{"shadows":true,"highlights":true}' && b2Cb.lo === 'true' && b2Cb.hi === 'true' && b2Cb.line === 0 && b2Cb.fill && b2Cb.size >= 24 && b2CvRed === 0 &&
    k2.low > 5 && k2.blue > 5 && k3.blue === 0 && k3.red === 0 && b2COff === null && k4.blue > 5 && b2Ca && b2Ca.ok && k5.blue === 0 && b2THeld > 2 && b2TUpRed === 0,
    'DEV B2 clipping (Lightroom J): clipped highlights red, clipped shadows blue over the picture; no History row; histogram and the agent view stay clean; corner mark and agent switch it; Alt on Blacks shows the threshold view (unclipped channels full, so the crushed disc reads pure red) only while held ' + JSON.stringify({ k0, k1, b2Cb, b2CvRed, k2, k3, b2COff, k4, b2Ca: b2Ca && b2Ca.applied, k5, b2THeld, b2TUpRed }))
  for (let k = 0; k < 10 && (await bh()) > b2CAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(500) }
  // White balance (Color > WB): the picker makes the clicked spot neutral (one "White Balance: Picked"
  // row), Auto is the grey world, As Shot (and the row's reset) is Temp 0 / Tint 0; a blown-out spot
  // is refused (develop-engine check); W toggles the picker, Esc ends it; the agent has every path.
  // Undone at the end (the reset too), so the checks after this one see the values from before.
  const wbAt0 = await bh(), wbKept = await PL.page.evaluate(() => JSON.stringify(window.__fake.bridge.state.develop.color))
  await agent('reset_develop'); await PL.page.waitForTimeout(500)
  const wbs = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-dev-wb"]'), d = window.__fake.bridge.state.develop || {}, hit = document.querySelector(s + '[data-testid="fw-edit-hit"]')
    const t = id => { const i = document.querySelector(s + `[data-testid="fw-dev-color-${id}"] input`); return i ? i.dataset.v : null }
    return { mode: r ? r.dataset.mode : null, sel: r ? r.querySelector('select').value : null, opts: r ? [...r.querySelectorAll('option')].map(o => o.textContent).join() : '', pressed: (document.querySelector(s + '[data-testid="fw-dev-wb-pick"]') || { getAttribute: () => null }).getAttribute('aria-pressed'),
      line: Boolean(document.querySelector(s + '[data-testid="fw-dev-wb-picking"]')), lineText: (document.querySelector(s + '[data-testid="fw-dev-wb-picking"]') || {}).textContent || '', tool: hit ? hit.dataset.tool : null, temp: t('temp'), tint: t('tint'), st: d.white_balance || null, color: d.color || null,
      reset: (document.querySelector(s + '[data-testid="fw-dev-wb-reset"]') || { getAttribute: () => 'none' }).getAttribute('aria-hidden'), inColor: Boolean(r && r.closest('[data-testid="fw-dev-color"]')), first: r ? r.parentElement.firstElementChild === r || r.previousElementSibling === null || !r.previousElementSibling.matches('.fw-devrow') : false,
      fits: r ? [...r.children].every(c => c.getBoundingClientRect().right <= r.getBoundingClientRect().right + 0.5) : false, h: r ? Math.round(r.getBoundingClientRect().height) : 0 } }, IM)
  const wg = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  const clickPic = async (x, y) => { await PL.page.mouse.click(wg.x + (x + 0.5) * wg.s, wg.y + (y + 0.5) * wg.s); await PL.page.waitForTimeout(500) }
  const w0 = await wbs()
  // A warm cast first (Temp +45), so the grey (#777) reads warm under it; the picker must undo exactly that.
  await agent('set_develop', { color: { temp: 45, tint: -20 } }); await PL.page.waitForTimeout(600)
  const wc = await px(150, 50)
  await PL.page.click(q('[data-testid="fw-dev-wb-pick"]'))
  await PL.page.waitForFunction(() => { const w = (window.__fake.bridge.state.develop || {}).white_balance; return w && w.picking === true }, null, { timeout: 4000 }).catch(() => {})
  const w1 = await wbs()
  await clickPic(150, 50)
  const w2 = await wbs(), wp = await px(150, 50), wr2 = await lastRows(1)
  PL.step(w0.inColor && w0.mode === 'as_shot' && w0.sel === 'as_shot' && w0.opts === 'As Shot,Auto,Daylight,Cloudy,Shade,Flash' && w0.pressed === 'false' && w0.reset === 'true' && w0.fits && w0.h >= 24 && w0.st && w0.st.mode === 'as_shot' && w0.st.picking === false &&
    wc.dev && wc.dev[0] > wc.dev[2] + 8 &&
    w1.pressed === 'true' && w1.line && w1.tool === 'object' && w1.st.picking === true &&
    w2.pressed === 'false' && !w2.line && w2.temp === '0' && w2.tint === '0' && w2.mode === 'as_shot' && JSON.stringify(wr2) === '["White Balance: Picked*"]' &&
    wp.on === 'false' && Math.max(...wp.img) - Math.min(...wp.img) === 0,
    'WB picker: a WB row heads Color (As Shot · Auto, picker, reset hidden at As Shot); with Temp +45 / Tint -20 the grey reads warm; the picker (crosshair, hint line) on that grey sets Temp/Tint back to 0/0 (the grey is the source white), one "White Balance: Picked" row, the picker closes ' + JSON.stringify({ w0, wc: wc.dev, w1: { pressed: w1.pressed, tool: w1.tool, st: w1.st }, w2: { temp: w2.temp, tint: w2.tint, mode: w2.mode }, wr2, wp: wp.on }))
  // On the red disc the picker must neutralise red: Temp and Tint both move, the disc's pixel turns greyish.
  await key('w'); await PL.page.waitForTimeout(150)
  const w3 = await wbs()
  const dRaw = await px(300, 200)
  await clickPic(300, 200)
  const w4 = await wbs(), dp = await px(300, 200), wr4 = await lastRows(1)
  PL.step(w3.pressed === 'true' && w4.pressed === 'false' && w4.mode === 'custom' && w4.sel === 'custom' && w4.opts === 'As Shot,Auto,Daylight,Cloudy,Shade,Flash,Custom' && Number(w4.temp) === -100 && Number(w4.tint) < -40 && w4.reset !== 'true' &&
    JSON.stringify(wr4) === '["White Balance: Picked*"]' && dp.on === 'true' && dRaw.img[0] - dRaw.img[2] > 100 && (dp.dev[0] - dp.dev[2]) < (dRaw.img[0] - dRaw.img[2]) - 15,
    'WB picker (W key) on the saturated red disc: beyond what Temp/Tint can neutralise, so Temp goes to its cool end and Tint toward green, the disc loses red (the agent path reports clamped below), mode Custom, reset shown, one row ' + JSON.stringify({ w4: { temp: w4.temp, tint: w4.tint, mode: w4.mode, opts: w4.opts }, dRaw: dRaw.img, dp: dp.dev, wr4 }))
  // Esc ends the picker without a change; the reset puts As Shot back (one row).
  // w17-pgem (GEM-096, as GEM-092): each stage waits for the published state (white_balance.picking / mode, the History
  // row), never for time: under load the page publishes later than any fixed wait.
  const wbIs = (fn, arg) => PL.page.waitForFunction(fn, [IM, arg], { timeout: 8000 }).then(() => true, () => false)
  await focus(); await PL.page.keyboard.press('w')
  const s5 = await wbIs(([s, a]) => { const w = (window.__fake.bridge.state.develop || {}).white_balance, b = document.querySelector(s + '[data-testid="fw-dev-wb-pick"]'); return Boolean(w && w.picking === true && b && b.getAttribute('aria-pressed') === 'true') })
  const w5 = await wbs(); const at5 = await bh()
  await focus(); await PL.page.keyboard.press('Escape')
  const s6 = await wbIs(([s, a]) => { const w = (window.__fake.bridge.state.develop || {}).white_balance, b = document.querySelector(s + '[data-testid="fw-dev-wb-pick"]'); return Boolean(w && w.picking === false && b && b.getAttribute('aria-pressed') === 'false' && !document.querySelector(s + '[data-testid="fw-dev-wb-picking"]')) })
  const w6 = await wbs(); const at6 = await bh()
  await PL.page.click(q('[data-testid="fw-dev-wb-reset"]'))
  const s7 = await wbIs(([s, at]) => { const d = window.__fake.bridge.state.develop || {}, w = d.white_balance, rows = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')], last = rows[rows.length - 1]
    return Boolean(w && w.mode === 'as_shot' && d.history && d.history.at !== at && last && last.textContent === 'White Balance: As Shot' && last.getAttribute('aria-current') === 'true') }, at6)
  const w7 = await wbs(), wr7 = await lastRows(1)
  PL.step(s5 && s6 && s7 && w5.pressed === 'true' && w6.pressed === 'false' && !w6.line && at6 === at5 && w6.temp === w4.temp && w7.temp === '0' && w7.tint === '0' && w7.mode === 'as_shot' && JSON.stringify(wr7) === '["White Balance: As Shot*"]',
    'WB Esc ends the picker without a change; the row reset returns to As Shot (0/0), one "White Balance: As Shot" row ' + JSON.stringify({ s5, s6, s7, w6: { pressed: w6.pressed, temp: w6.temp }, at5, at6, w7: { temp: w7.temp, mode: w7.mode }, wr7 }))
  // Auto (select): the grey world of grey + red disc pulls red down: Temp below 0 or Tint moves; the select says Auto.
  await PL.page.selectOption(q('[data-testid="fw-dev-wb"] select'), 'auto'); await PL.page.waitForTimeout(600)
  const w8 = await wbs(), wr8 = await lastRows(1), ap = await px(150, 50)
  PL.step(w8.mode === 'auto' && w8.sel === 'auto' && (Number(w8.temp) !== 0 || Number(w8.tint) !== 0) && JSON.stringify(wr8) === '["White Balance: Auto*"]' && ap.on === 'true' && ap.dev[2] > ap.dev[0] && w8.st.mode === 'auto',
    'WB Auto: grey world over the picture (grey + red disc) cools the grey a little (blue > red), mode Auto, one "White Balance: Auto" row ' + JSON.stringify({ temp: w8.temp, tint: w8.tint, ap: ap.dev, wr8 }))
  // The agent: as_shot, a spot (the grey: 0/0 after a cast), an area, the picker switch, and refusals.
  await agent('set_develop', { color: { temp: -30, tint: 25 } }); await PL.page.waitForTimeout(400)
  const aw1 = await agent('set_develop_white_balance', { x: 0.25, y: 0.125 }); await PL.page.waitForTimeout(500)
  const awr1 = await lastRows(1), aws1 = await wbs()
  const aw2 = await agent('set_develop_white_balance', { x: 0.45, y: 0.45, w: 0.1, h: 0.1 }); await PL.page.waitForTimeout(500)
  const aws2 = await wbs()
  const aw3 = await agent('set_develop_white_balance', { mode: 'as_shot' }); await PL.page.waitForTimeout(400)
  const aw4 = await agent('set_develop_white_balance', { mode: 'as_shot' })
  const aw5 = await agent('set_develop_white_balance', { picking: true }); await PL.page.waitForTimeout(200)
  const aws5 = await wbs()
  const aw6 = await agent('set_develop_white_balance', { picking: false }); await PL.page.waitForTimeout(200)
  const aws6 = await wbs()
  PL.step(aw1 && aw1.ok && aw1.applied.temp === 0 && aw1.applied.tint === 0 && aw1.applied.changed === true && JSON.stringify(awr1) === '["White Balance: Picked*"]' && aws1.mode === 'as_shot' &&
    aw2 && aw2.ok && aw2.applied.changed === true && aw2.applied.clamped === true && aws2.mode === 'custom' && Number(aws2.temp) === aw2.applied.temp && Number(aws2.tint) === aw2.applied.tint &&
    aw3 && aw3.ok && aw3.applied.changed === true && aw4 && aw4.ok && aw4.applied.changed === false && !aw4.note &&
    aw5 && aw5.ok && aw5.applied.picking === true && aws5.pressed === 'true' && aws5.st.picking === true && aw6 && aw6.ok && aw6.applied.picking === false && aws6.pressed === 'false',
    'WB agent: a spot on the grey undoes a cast (0/0, one "Picked" row), an area on the disc gives the Custom values the panel shows, as_shot twice changes once, picking switches the canvas picker ' + JSON.stringify({ aw1: aw1 && aw1.applied, aw2: aw2 && aw2.applied, aw3: aw3 && aw3.applied, aw4: aw4 && { a: aw4.applied, n: aw4.note }, aw5: aw5 && aw5.applied, aw6: aw6 && aw6.applied }))
  // Outside Adjust the agent's call brings Adjust back (like set_edit_light opens Generative).
  await PL.page.click(q('[data-testid="fw-emode-masks"]'))
  // The agent acts on the state it read: wait until the pane has published Masks.
  await PL.page.waitForFunction(() => (window.__fake.bridge.state.develop || {}).mode === 'masks', null, { timeout: 4000 }); await PL.page.waitForTimeout(300)
  const aw7 = await agent('set_develop_white_balance', { mode: 'auto' }); await PL.page.waitForTimeout(500)
  const aws7 = await wbs(), mode7 = await PL.page.evaluate(() => window.__fake.bridge.state.develop.mode)
  PL.step(aw7 && aw7.ok && aw7.applied.changed === true && mode7 === 'adjust' && aws7.mode === 'auto',
    'WB agent from Masks: the call opens Adjust and sets Auto ' + JSON.stringify({ aw7, mode7, m: aws7.mode, err: (PL.errors || []).slice(-3) }))
  for (let k = 0; k < 30 && (await bh()) > wbAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(300) }
  await PL.page.waitForTimeout(400)
  const wbBack = await PL.page.evaluate(() => JSON.stringify(window.__fake.bridge.state.develop.color))
  PL.step(wbBack === wbKept, 'WB: every white-balance step undoes back to the Color values before ' + JSON.stringify({ wbKept, wbBack }))
  // Presets (Adjust > Presets): a preset keeps the groups that were changed and Apply sets just
  // those (append); Copy takes every group, Paste (button, Ctrl+Shift+V) puts them all on the picture
  // (overwrite); each is one History row; Delete removes it; the agent has every operation.
  const prAt0 = await bh(), prKept = await PL.page.evaluate(() => JSON.stringify([window.__fake.bridge.state.develop.light, window.__fake.bridge.state.develop.color]))
  const prs = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-dev-presets"]'), d = window.__fake.bridge.state.develop || {}
    const v = id => { const i = document.querySelector(s + `[data-testid="${id}"] input`); return i ? i.dataset.v : null }
    const box = r ? r.getBoundingClientRect() : null, sec = document.querySelector(s + '[data-testid="fw-dev-presets-sec"]')
    return { sel: r && r.querySelector('select') ? r.querySelector('select').value : null, opts: r && r.querySelector('select') ? [...r.querySelectorAll('option')].map(o => o.textContent).join() : null, name: (document.querySelector(s + '[data-testid="fw-dev-preset-name"]') || {}).value ?? null,
      save: (document.querySelector(s + '[data-testid="fw-dev-preset-save"]') || {}).disabled ?? null, del: (document.querySelector(s + '[data-testid="fw-dev-preset-delete"]') || {}).disabled ?? null, paste: (document.querySelector(s + '[data-testid="fw-dev-paste"]') || {}).disabled ?? null,
      exp: v('fw-dev-exposure'), temp: v('fw-dev-color-temp'), st: d.presets || null, fits: Boolean(r && sec && [...sec.querySelectorAll('.fw-presetrow > *')].every(e => { const b = e.getBoundingClientRect(); return b.right <= box.right + 0.5 && b.left >= box.left - 0.5 && (e.matches('.fw-lbl') || b.height >= 24) })),
      kids: sec ? [...sec.querySelectorAll('.fw-presetrow > *')].map(e => { const b = e.getBoundingClientRect(); return [e.className.split(' ')[0], Math.round(b.left - box.left), Math.round(b.right - box.right), Math.round(b.height)] }) : null } }, IM)
  await agent('reset_develop'); await PL.page.waitForTimeout(400)
  await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-dev-presets-sec"]').scrollIntoView({ block: 'center' }), IM)
  // Design change w3-image item 2 (not a weakened check): the fixed File section (Export…) closes Edit's inspector; Presets is the last section before it.
  const prLast = await PL.page.evaluate(s => { const all = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-sec')]; return all.length >= 2 && all[all.length - 1].dataset.blk === 'file' && all[all.length - 2].dataset.blk }, IM)
  const pzp0 = await prs()
  await agent('set_develop', { color: { temp: 30 } }); await PL.page.waitForTimeout(400)
  await PL.page.click(q('[data-testid="fw-dev-preset-save"]')); await PL.page.waitForTimeout(150)
  const pzp1 = await prs()
  await PL.page.fill(q('[data-testid="fw-dev-preset-name"]'), '  Warm   look '); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(500)
  const pzp2 = await prs(), pzat2 = await bh()
  // One control column: the list and Copy start at the same x (label column 68 px + 2 px).
  // Design change lane history items 2 + 4 (not a weakened check): the Settings row gained Copy… and a File row
  // (Import…, Export…) follows (8 controls); list, Copy and Import… all start at x 70.
  const prCol = pzp0.kids && pzp0.kids.filter(k => k[0] !== 'fw-lbl').length === 8 ? [pzp0.kids[1][1], pzp0.kids[5][1], pzp0.kids[9][1]] : null
  PL.step(prLast === 'presets' && prCol && prCol[0] === 70 && prCol[1] === 70 && prCol[2] === 70 && pzp0.opts === 'No presets' && pzp0.save === true && pzp0.del === true && pzp0.fits && pzp1.name === 'Preset 1' && pzp2.name === null && pzp2.sel === 'Warm look' && pzp2.opts === 'None,Warm look' && pzp2.del === false && pzat2 === prAt0 + 2 &&
    pzp2.st && JSON.stringify(pzp2.st.names) === '["Warm look"]' && pzp2.st.current === 'Warm look',
    'Presets: one control column (list and Copy at x 70); Save is off while nothing is adjusted; + opens a name field ("Preset 1"), Enter saves the trimmed name; the list shows it as the current one, no History row ' + JSON.stringify({ prCol, pzp0, pzp1: pzp1.name, pzp2: { sel: pzp2.sel, opts: pzp2.opts, st: pzp2.st }, pzat2, prAt0 }))
  // Apply keeps the Light that is not in the preset (append).
  await agent('set_develop', { light: { exposure: 0.5 }, color: { temp: -20 } }); await PL.page.waitForTimeout(400)
  const pzp3 = await prs()
  await PL.page.selectOption(q('[data-testid="fw-dev-presets"] select'), 'Warm look'); await PL.page.waitForTimeout(500)
  const pzp4 = await prs(), pzr4 = await lastRows(1)
  await PL.shot('dev-1920-presets')
  PL.step(pzp3.sel === '' && pzp4.temp === '30' && pzp4.exp === '0.5' && pzp4.sel === 'Warm look' && JSON.stringify(pzr4) === '["Preset: Warm look*"]',
    'Presets: Apply sets the groups the preset kept (Color: Temp 30) and leaves Light (Exposure 0.5); one "Preset: Warm look" row ' + JSON.stringify({ pzp3: pzp3.sel, pzp4: { temp: pzp4.temp, exp: pzp4.exp, sel: pzp4.sel }, pzr4 }))
  // Copy, Reset all, Paste (Ctrl+Shift+V): every group comes back.
  await PL.page.click(q('[data-testid="fw-dev-copy"]'))
  await PL.page.waitForFunction(() => { const p = (window.__fake.bridge.state.develop || {}).presets; return p && p.copied === true }, null, { timeout: 4000 }).catch(() => {})
  const pzp5 = await prs()
  await agent('reset_develop'); await PL.page.waitForTimeout(400)
  await PL.page.click(q('[data-testid="fw-dev-exposure"] .fw-lbl')).catch(() => {})
  await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-edit-hit"]').focus(), IM).catch(() => {})
  await key('Control+Shift+v'); await PL.page.waitForTimeout(500)
  const pzp6 = await prs(), pzr6 = await lastRows(1)
  PL.step(pzp5.paste === false && pzp5.st.copied === true && pzp6.exp === '0.5' && pzp6.temp === '30' && JSON.stringify(pzr6) === '["Paste Settings*"]',
    'Settings: Copy, then Reset all, then Ctrl+Shift+V pastes every group back (Exposure 0.5, Temp 30), one "Paste Settings" row ' + JSON.stringify({ pzp5: pzp5.st, pzp6: { exp: pzp6.exp, temp: pzp6.temp }, pzr6 }))
  // The agent: save, apply (unknown is refused), delete; the panel follows.
  // GEM-092: the agent reads the revision of the published state; wait until the paste is published (Exposure 0.5,
  // Temp 30) so set_develop is not refused as image_state_conflict by a debounced publish that lands after the read.
  await PL.page.waitForFunction(() => { const d = window.__fake.bridge.state.develop || {}; return d.light && d.color && d.light.exposure === 0.5 && d.color.temp === 30 }, null, { timeout: 4000 }).catch(() => {})
  const pa0 = await agent('set_develop', { color: { temp: -40 } }); await PL.page.waitForTimeout(300)
  const pa1 = await agent('set_develop_preset', { op: 'save', name: 'Cool' }); await PL.page.waitForTimeout(300)
  const pa2 = await agent('set_develop_preset', { op: 'apply', name: 'Warm look' }); await PL.page.waitForTimeout(400)
  const pa2s = await prs()
  const pa3 = await agent('set_develop_preset', { op: 'apply', name: 'Nope' })
  const pa4 = await agent('set_develop_preset', { op: 'apply', name: 'Warm look' })
  const pa5 = await agent('set_develop_preset', { op: 'delete', name: 'Cool' }); await PL.page.waitForTimeout(300)
  const pa5s = await prs()
  PL.step(pa0 && pa0.ok && pa0.applied.changed === true && pa1 && pa1.ok && pa1.applied.name === 'Cool' && JSON.stringify(pa1.applied.groups) === '["light","color"]' && pa2 && pa2.ok && pa2.applied.changed === true && pa2s.temp === '30' &&
    pa3 && !pa3.ok && pa3.reason_code === 'image_preset_refused' && pa4 && pa4.ok && pa4.applied.changed === false && pa5 && pa5.ok && JSON.stringify(pa5s.st.names) === '["Warm look"]' && pa5s.opts === 'None,Warm look',
    'Presets agent: save keeps the changed groups (Light, Color), apply sets them, an unknown name is refused, a second apply changes nothing, delete removes it from the list ' + JSON.stringify({ pa0: pa0 && (pa0.reason_code || pa0.applied.changed), pa1: pa1 && pa1.applied, pa2: pa2 && pa2.applied, pa3: pa3 && pa3.reason_code, pa4: pa4 && pa4.applied, names: pa5s.st && pa5s.st.names }))
  // Delete in the panel (the current preset), then everything back.
  await PL.page.click(q('[data-testid="fw-dev-preset-delete"]'))
  await PL.page.waitForFunction(() => { const p = (window.__fake.bridge.state.develop || {}).presets; return p && p.names.length === 0 }, null, { timeout: 4000 }).catch(() => {})
  const pzp7 = await prs()
  for (let k = 0; k < 30 && (await bh()) > prAt0; k++) { await key('Control+z'); await PL.page.waitForTimeout(300) }
  await PL.page.waitForTimeout(400)
  const prBack = await PL.page.evaluate(() => JSON.stringify([window.__fake.bridge.state.develop.light, window.__fake.bridge.state.develop.color]))
  PL.step(pzp7.opts === 'No presets' && pzp7.st.names.length === 0 && prBack === prKept, 'Presets: the minus deletes the current preset; every preset step undoes back ' + JSON.stringify({ pzp7: pzp7.opts, st: pzp7.st, same: prBack === prKept }))
  // Folded groups are remembered (all pictures, after a remount).
  await PL.page.click(q('[data-testid="fw-dev-effects"] .fw-sec-h')); await PL.page.waitForTimeout(120)
  const closedKept = await PL.page.evaluate(() => JSON.stringify((window.__storage || {})['filmSuite.image.developClosed']))
  // The edits store writes 400 ms after the last change (sel-history-store SAVE_MS): wait for the stored entry, not for a fixed time.
  await PL.page.waitForFunction(h => Object.keys(window.__keptDev() || {}).includes(h), sha, { timeout: 6000 }).catch(() => {})
  const kept = await PL.page.evaluate(() => JSON.stringify(Object.keys(window.__keptDev() || {})))
  // Design change H1 (not a weakened check): the History is kept for a restart too (sel-history-store.js);
  // wait until it is stored, then expect the same rows and the same current row after the fresh page.
  // Lane img-persist: develop values and History are kept with the scope by the backend (the harness's
  // /image/edits fake survives install()), no longer in the plugin's localStorage.
  const histB = await PL.page.evaluate(() => window.__fake.bridge.state.develop.history)
  await PL.page.waitForFunction(([h, n, at]) => { const e = (window.__keptEntry(h) || {}).history; return e && e.rows.length === n && e.at === at }, [sha, histB.first + histB.steps.length, histB.at], { timeout: 6000 }).catch(() => {})
  const rowsB = await lastRows(5)
  await PL.install('full')
  await PL.page.evaluate(data => { window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: data } }, b64)
  await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await PL.page.click(q('[data-testid="fim-generate"]'))
  await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
  await PL.page.click(q('[data-ws="edit"]')); await PL.page.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {}); await PL.page.waitForTimeout(250)
  await PL.page.waitForFunction(([s, h]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha === h }, [IM, sha], { timeout: 4000 }).catch(() => {})
  await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="fw-dev-exposure"] input'); return i && i.dataset.v === '0.75' }, IM, { timeout: 4000 }).catch(() => {})
  await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */; await PL.page.waitForTimeout(150)
  const v9 = await vals(), c9 = await cvals(), rows9 = await lastRows(5), p9 = await px(75, 25), st9 = await PL.page.evaluate(() => { const d = window.__fake.bridge.state.develop || {}; return JSON.stringify({ g: d.grading, cv: d.curve, fx: d.effects }) })
  const fold9 = await PL.page.evaluate(s => ['light', 'effects'].map(g => document.querySelector(s + `[data-testid="fw-dev-${g}"]`).classList.contains('is-collapsed')), IM)
  PL.step(closedKept === '{"effects":true}' && JSON.stringify(fold9) === '[false,true]', 'DEV a folded group stays folded after a remount ' + JSON.stringify({ closedKept, fold9 }))
  PL.step(kept === JSON.stringify([sha]) && v9.exposure === '0.75' && v9.shadows === '0' && c9.temp === '-40' && c9.vibrance === '25' && p9.dev && p9.dev[2] > p9.dev[0] && JSON.stringify(rows9) === JSON.stringify(rowsB) && rows9.some(r => r.endsWith('*') || r.startsWith('~')) && p9.on === 'true' && p9.dev && p9.dev[0] > p9.img[0],
    'DEV Light and Color are kept per picture (sha256 key): after a fresh page the picture opens with both, rendered (cooler grey), and the History is the one before the restart (H1) ' + JSON.stringify({ kept, v9, c9, rows9, rowsB, p9, st9 }))
  await PL.page.click(q('[data-testid="fw-dev-reset"]')); await PL.page.waitForTimeout(700)
  const gone = await PL.page.evaluate(() => JSON.stringify(window.__keptDev() || {}))
  PL.step(gone === '{}', 'DEV a neutral picture leaves nothing stored ' + gone)
}
