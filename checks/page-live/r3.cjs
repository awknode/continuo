'use strict'
// Film Suite page-live section R3 (run alone with --only R3).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
// `part`: 'selection' (the selection tools, R3B, R3P and the split view; the R3 shard) or 'develop'
// (the same set-up, then only Edit > Adjust, dev.cjs; the Dev shard). Both by default (a run without --only).
// Develop is its own shard so the gate's slowest shard stops growing with every Adjust feature.
module.exports = PL => async (part = 'both') => {
    const SEL = part === 'both' || part === 'selection', DEV = part === 'both' || part === 'develop', MASK = part === 'both' || part === 'masks', GEN = part === 'both' || part === 'generative', CROP = part === 'both' || part === 'crop'
    const IM = '[data-slot="image"] '
    const crypto = require('crypto')
    PL.frame = null; await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    // Image edits are kept by the (fake) backend since lane img-persist: start from an empty one too.
    await PL.page.evaluate(() => { if (window.__fake) window.__fake.edits = {} }); PL.savedEdits = null
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    // A synthetic 600 x 400 picture: a red disc on grey (no private pictures in checks).
    const b64 = await PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); g.fillRect(520, 20, 40, 40)
      const data = c.toDataURL('image/png').split(',')[1]; window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: data }; return data })
    const sha = crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex')
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a red apple on grey')
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    const rail0 = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-rail"] .fw-tool')].map(b => b.dataset.tool + (b.getAttribute('aria-disabled') === 'true' ? ':next' : ':on')).join(), IM)
    PL.step(rail0 === 'move:on,hand:on,rect:on,lasso:on' + (PL.R3_OBJECT ? ',object:on' : '') + ',wand:on,brush:on,eraser:on,box:on' /* w3-image: + Image Box (E19); Changed by w23-img: + the Magic wand rail tool (IMG-007) */, 'R3 rail: marquee, lasso, selection brush and eraser work; the rest say "Next update" ' + rail0)
    const tabsGen = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-insp-tabs"] [role=tab]')].map(t => t.textContent).join(), IM) // w4-image: G1 inspector tabs
    await PL.page.click(IM + '[data-ws="edit"]'); await PL.page.click(IM + '[data-testid="fw-emode-masks"]').catch(() => {}); await PL.page.waitForTimeout(250)
    const doc = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const o = q('[data-testid="fw-layer-original"]')
      return { edit: Boolean(q('[data-testid="fw-edit"]')), tabs: [...document.querySelectorAll(s + '[data-testid="fim-insp-tabs"] [role=tab]')].map(t => t.textContent + (t.getAttribute('aria-selected') === 'true' ? '*' : '')).join(), dock: Boolean(q('[data-testid="fw-dock"]')), modes: [...document.querySelectorAll(s + '[data-testid="fw-rail"] [data-testid="fw-emodes"] [role=tab]')].map(t => t.getAttribute('aria-label')).join(), sha: o ? o.dataset.sha : null, lock: Boolean(o && o.querySelector('[aria-label="Locked"]')), sel: Boolean(q('[data-testid="fw-layer-selection"]')), area: q('[data-testid="fw-sel-area"]') ? q('[data-testid="fw-sel-area"]').textContent : null } }, IM)
    await PL.page.waitForFunction(([s, h]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha === h }, [IM, sha], { timeout: 4000 }).catch(() => {})
    const sha1 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-layer-original"]') || { dataset: {} }).dataset.sha, IM)
    await PL.page.click(IM + '[data-testid="fw-dock-tab-layers"]'); await PL.page.waitForTimeout(80)
    const layersOn = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="fim-pane-layers"]'); return Boolean(p && !p.hidden && p.querySelector('[data-testid="fw-layer-original"]')) }, IM)
    PL.step(doc.edit && tabsGen === 'Settings,History' && doc.tabs === 'Properties*,Layers,History' && !doc.dock && doc.modes === 'Adjust,Masks,Generative,Crop' && layersOn && sha1 === sha && doc.lock && doc.sel && doc.area === 'No selection', 'R3 document (w4-image E19/G1): Edit opens the picture as the locked Original (sha256 of its bytes ' + sha.slice(0, 12) + '…); the inspector tabs are Settings · History in Create and Properties · Layers · History in Edit (Layers only in Edit, no left dock); the modules sit in the rail ' + JSON.stringify({ ...doc, sha1: (sha1 || '').slice(0, 12), tabsGen }))
    await PL.page.click(IM + '[data-testid="fw-dock-tab-layers"]'); await PL.page.waitForTimeout(100) // w4-image: Info sits under Layers
    PL.step(await PL.page.textContent(IM + '[data-testid="fw-info-sha"]').catch(() => '') === sha, 'R3 Info shows the full sha256 of the Original')
    await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]'); await PL.page.waitForTimeout(60) // w4-image: back to Properties
    if (part === 'tat') { await PL.sectionTat({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'hist') { await PL.sectionHist({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'relight') await PL.sectionRelight({ IM, sha, b64 })
    if (part === 'genb') { await PL.sectionGenB({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'maskb') { await PL.sectionMaskB({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'cropb') await PL.sectionCropB({ IM, sha, b64 })
    if (part === 'sel') await PL.sectionSel({ IM, sha, b64 })
    if (part === 'adj') await PL.sectionAdj({ IM, sha, b64 })
    if (part === 'nr') { await PL.sectionNr({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'comp') { await PL.sectionComp({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    if (part === 'box') { await require('./box.cjs')(PL)({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return } // lane w3-image: Image Box (E19)
    if (part === 'w11image') { await require('./image-fixes.cjs')(PL)({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return } // lane w11-image: M-43 export, M-44 Escape
    if (part === 'imgout') { await require('./imgout.cjs')(PL)({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return } // lane w3-image: Upscale + Export
    if (!SEL) { if (DEV) await PL.sectionDev({ IM, sha, b64 }); if (MASK) await PL.sectionMask({ IM, sha, b64 }); if (GEN) await PL.sectionGen({ IM, sha, b64 }); if (CROP) await PL.sectionCrop({ IM, sha, b64 }); PL.frame = null; PL.v2Mode = null; return }
    // 100 % so one screen px = one picture px.
    await PL.page.click(IM + '[data-testid="fw-zoom-100"]'); await PL.page.waitForTimeout(150)
    const geo = async () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
    let G = await geo()
    const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
    const area = () => PL.page.evaluate(s => Number(document.querySelector(s + '[data-testid="fw-sel-area"]').dataset.area), IM)
    const drag = async (from, to, mods = [], steps = 8) => { for (const m of mods) await PL.page.keyboard.down(m); await PL.page.mouse.move(...at(...from)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(...to), { steps }); await PL.page.mouse.up(); for (const m of mods) await PL.page.keyboard.up(m); await PL.page.waitForTimeout(60) }
    const tool = async id => { await PL.page.click(IM + `.fw-tool[data-tool="${id}"]`); await PL.page.waitForTimeout(60) }
    await tool('rect')
    const optsRect = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-tool-options"]'); return b ? [...b.querySelectorAll('button')].map(x => x.getAttribute('aria-label') || x.textContent).join('|') : '' }, IM)
    PL.step(/New selection\|Add to selection.*\|Subtract.*\|Intersect.*\|Rectangle\|Ellipse/.test(optsRect), 'R3 options bar for the marquee: New / Add / Subtract / Intersect + Rectangle / Ellipse ' + optsRect)
    const cursor = await PL.page.evaluate(s => getComputedStyle(document.querySelector(s + '[data-testid="fw-edit-hit"]')).cursor, IM)
    await drag([100, 100], [300, 250]); const a1 = await area()
    await drag([250, 200], [400, 300], ['Shift']); const a2 = await area()
    await drag([0, 0], [150, 150], ['Alt']); const a3 = await area()
    await drag([200, 0], [600, 400], ['Shift', 'Alt']); const a4 = await area()
    PL.step(cursor === 'crosshair' && a1 === 30000 && a2 === 42500 && a3 === 40000 && a4 === 27500, 'R3 marquee at 100 %: drag 200 × 150 = 30000 px; Shift adds (42500), Alt subtracts (40000), Shift+Alt intersects (27500); crosshair cursor ' + JSON.stringify({ cursor, a1, a2, a3, a4 }))
    const hist1 = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return q('[data-testid="fw-dock-tab-history"]') ? 1 : 0 }, IM)
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(80)
    const rows = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-pane-history"]:not([hidden]) [data-testid="fw-sel-hist-row"]')].map(r => r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), IM)
    PL.step(hist1 && JSON.stringify(rows) === JSON.stringify(['Open picture', 'Rectangle', 'Rectangle add', 'Rectangle subtract', 'Rectangle intersect*']), 'R3 History (inspector tab) names every selection step ' + JSON.stringify(rows))
    // Click without a drag in New mode deselects (Photoshop).
    await PL.page.mouse.click(...at(500, 50)); await PL.page.waitForTimeout(60)
    PL.step(await area() === 0, 'R3 a click without a drag deselects')
    // Undo / redo.
    await PL.page.keyboard.press('Control+z'); const u1 = await area(); await PL.page.keyboard.press('Control+z'); const u2 = await area()
    await PL.page.keyboard.press('Control+Shift+z'); const r1 = await area(); await PL.page.keyboard.press('Control+y'); const r2 = await area()
    PL.step(u1 === 27500 && u2 === 40000 && r1 === 27500 && r2 === 0, 'R3 Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y walk the history ' + JSON.stringify({ u1, u2, r1, r2 }))
    const rowsU = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), IM)
    await PL.page.keyboard.press('Control+z')
    const rowsU2 = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), IM)
    await PL.page.click(IM + '[data-testid="fw-sel-hist-row"]:nth-child(2) button'); const j = await area()
    PL.step(rowsU.length === 6 && rowsU2[5] === '~Deselect' && rowsU2[4].endsWith('*') && j === 30000, 'R3 History: undone steps turn faint, a click on a row jumps there ' + JSON.stringify({ rowsU2, j }))
    await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]'); await PL.page.waitForTimeout(60) // w4-image: back to Properties
    // Ellipse (M then Shift+M) and the keyboard.
    await PL.page.keyboard.press('Control+Shift+A'); await PL.page.locator(IM + '[data-testid="fim-stage"]').focus()
    await PL.page.keyboard.press('Shift+M'); await PL.page.waitForTimeout(60)
    const shape = await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fw-sel-shape"] [aria-pressed="true"]'); return g ? g.textContent : '' }, IM)
    await drag([100, 100], [300, 300]); const ae = await area()
    PL.step(shape === 'Ellipse' && Math.abs(ae - Math.PI * 10000) / (Math.PI * 10000) < 0.01, 'R3 Shift+M switches to the ellipse; a 200 px ellipse covers π·100² ± 1 % (' + ae + ')')
    // Shift during the drag (not before) = circle.
    await PL.page.keyboard.press('Control+Shift+A')
    await PL.page.mouse.move(...at(100, 100)); await PL.page.mouse.down(); await PL.page.keyboard.down('Shift'); await PL.page.mouse.move(...at(300, 200), { steps: 6 }); await PL.page.mouse.up(); await PL.page.keyboard.up('Shift'); await PL.page.waitForTimeout(60)
    const ac = await area()
    PL.step(Math.abs(ac - Math.PI * 10000) / (Math.PI * 10000) < 0.01, 'R3 Shift pressed during the drag constrains to a circle (' + ac + ')')
    await PL.page.keyboard.press('Shift+M'); await PL.page.keyboard.press('Control+Shift+A')
    // Lasso (L) freehand triangle and polygon square.
    await PL.page.keyboard.press('l'); await PL.page.waitForTimeout(60)
    await PL.page.mouse.move(...at(100, 100)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(300, 100), { steps: 20 }); await PL.page.mouse.move(...at(100, 300), { steps: 20 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(60)
    const al = await area()
    PL.step(await PL.page.evaluate(s => (document.querySelector(s + '.fw-tool[aria-pressed="true"]') || {}).dataset.tool, IM) === 'lasso' && Math.abs(al - 20000) / 20000 < 0.02, 'R3 L picks the lasso; a freehand triangle of 200 × 200 covers 20000 ± 2 % (' + al + ')')
    await PL.page.keyboard.press('Control+Shift+A'); await PL.page.click(IM + '[data-testid="fw-sel-lasso"] button:nth-child(2)')
    for (const p of [[50, 50], [250, 50], [250, 250], [50, 250]]) { await PL.page.mouse.click(...at(...p)); await PL.page.waitForTimeout(30) }
    await PL.page.mouse.move(...at(53, 52)); await PL.page.waitForTimeout(140)
    G = await geo()
    const ring = await PL.page.evaluate(([s, x, y]) => { const c = document.querySelector(s + '[data-testid="fw-ants"]'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const d = c.getContext('2d').getImageData(Math.round((x - r.left) * k) - 9, Math.round((y - r.top) * k) - 9, 19, 19).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n }, [IM, ...at(50, 50)])
    await PL.page.mouse.click(...at(52, 51)); await PL.page.waitForTimeout(60)
    const ap = await area()
    PL.step(ring > 30 && Math.abs(ap - 40000) / 40000 < 0.01, 'R3 polygon lasso: four clicks, a ring shows on the first corner when the pointer is near (' + ring + ' px), a click there closes it: 200 × 200 = 40000 ± 1 % (' + ap + ')')
    await PL.page.keyboard.press('Control+Shift+A')
    for (const p of [[50, 50], [250, 50], [250, 250]]) { await PL.page.mouse.click(...at(...p)); await PL.page.waitForTimeout(30) }
    await PL.page.keyboard.press('Backspace'); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(60)
    const ab = await area()
    await PL.page.mouse.click(...at(50, 50)); await PL.page.mouse.click(...at(250, 50)); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(60)
    PL.step(ab === 0 && await area() === 0, 'R3 polygon: Backspace removes the last corner (two corners do not close), Esc cancels')
    // Selection brush (B) and eraser (E), [ ] size.
    await PL.page.keyboard.press('b'); await PL.page.waitForTimeout(60)
    await PL.page.fill(IM + '[data-testid="fw-brush-size"] input', '20'); await PL.page.keyboard.press('Enter')
    const hard = await PL.page.inputValue(IM + '[data-testid="fw-brush-hard"] input').catch(() => '')
    await drag([100, 200], [300, 200], [], 30); const ab1 = await area()
    const expect = 200 * 20 + Math.PI * 100
    await PL.page.keyboard.press('e'); await drag([200, 150], [200, 250], [], 20); const ab2 = await area()
    PL.step(hard === '100' && Math.abs(ab1 - expect) / expect < 0.04 && ab1 - ab2 > 300 && ab1 - ab2 < 520, 'R3 brush 20 px paints a 200 px stroke ≈ 4314 px ± 4 % (' + ab1 + '), the eraser across it removes ≈ 400 px (' + (ab1 - ab2) + ')')
    await PL.page.locator(IM + '[data-testid="fim-stage"]').focus()
    await PL.page.keyboard.press(']'); const s1 = await PL.page.inputValue(IM + '[data-testid="fw-brush-size"] input'); await PL.page.keyboard.press('['); await PL.page.keyboard.press('['); const s2 = await PL.page.inputValue(IM + '[data-testid="fw-brush-size"] input')
    PL.step(s1 === '22' && s2 === '18', 'R3 ] and [ change the brush size by about 10 % (' + s1 + ', ' + s2 + ')')
    await PL.page.mouse.move(...at(400, 300)); await PL.page.waitForTimeout(120)
    const circ = await PL.page.evaluate(([s, x, y]) => { const c = document.querySelector(s + '[data-testid="fw-ants"]'); const r = c.getBoundingClientRect(); const k = c.width / r.width; const row = c.getContext('2d').getImageData(0, Math.round((y - r.top) * k), c.width, 1).data; const xs = []; for (let i = 0; i < c.width; i++) if (row[i * 4 + 3] > 0) xs.push(i); const cx = Math.round((x - r.left) * k); const near = xs.filter(v => Math.abs(v - cx) < 40); return near.length ? (Math.max(...near) - Math.min(...near)) / k : 0 }, [IM, ...at(400, 300)])
    PL.step(Math.abs(circ - 18 * G.s) <= 4, 'R3 the brush cursor is a circle of the brush size on screen (' + circ.toFixed(1) + ' px for 18 px at ' + Math.round(G.s * 100) + ' %)')
    // Grow / shrink / feather.
    await PL.page.keyboard.press('Control+Shift+A'); await tool('rect'); await drag([200, 150], [300, 250])
    const dlg = async (id, px) => { await PL.page.click(IM + '[data-testid="' + id + '"]'); await PL.page.fill(IM + '[data-testid="fw-modify-px"] input', String(px)); await PL.page.click(IM + '[data-testid="fw-modify-ok"]'); await PL.page.waitForTimeout(80) }
    await dlg('fw-sel-grow', 8); const ag = await area()
    await dlg('fw-sel-shrink', 8); const as = await area()
    const growX = 116 * 116 - 4 * (64 - Math.PI * 16)
    PL.step(Math.abs(ag - growX) / growX < 0.005 && Math.abs(as - 10000) / 10000 < 0.01, 'R3 Grow 8 px turns 100 × 100 into a rounded 116 × 116 (' + ag + ' ≈ ' + Math.round(growX) + '), Shrink 8 px brings it back (' + as + ')')
    await PL.page.click(IM + '[data-testid="fw-sel-tint-mode"] button:nth-child(2)')
    await dlg('fw-sel-feather', 12)
    const fe = await PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="fw-sel-tint"]'); const row = c.getContext('2d').getImageData(0, 200, c.width, 1).data; const m = []; for (let x = 0; x < c.width; x++) m.push(row[x * 4 + 3] / (0.35 * 255)); const lo = m.findIndex(v => v > 0.05), hi = m.findIndex(v => v > 0.95); return { band: hi - lo, mid: m[250] } }, IM)
    const af = await area()
    PL.step(fe.band >= 16 && fe.band <= 28 && fe.mid > 0.97 && Math.abs(af - 10000) / 10000 < 0.06, 'R3 Feather 12 px: the edge ramps 5 → 95 % over ' + fe.band + ' px (≈ 2 × 12), the centre stays selected, the 50 % area stays ≈ 10000 (' + af + ')')
    const hRows = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-3).map(r => r.textContent), IM)
    PL.step(JSON.stringify(hRows) === JSON.stringify(['Expand 8 px', 'Contract 8 px', 'Feather 12 px']), 'R3 History rows read "Expand 8 px", "Contract 8 px", "Feather 12 px" (Photoshop names) ' + JSON.stringify(hRows))
    // Invert.
    await PL.page.keyboard.press('Control+Shift+A'); await drag([0, 0], [300, 400]); await PL.page.keyboard.press('Control+i'); await PL.page.waitForTimeout(60)
    PL.step(await area() === 120000, 'R3 Ctrl+I inverts: the other half of 600 × 400 (120000 px)')
    // Tint modes (outside default, inside, off).
    const tintAt = (x, y) => PL.page.evaluate(([s, x, y]) => { const c = document.querySelector(s + '[data-testid="fw-sel-tint"]'); return { mode: c.dataset.mode, a: c.getContext('2d').getImageData(x, y, 1, 1).data[3], rgb: [...c.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)].join(',') } }, [IM, x, y])
    await PL.page.click(IM + '[data-testid="fw-sel-tint-mode"] button:nth-child(1)'); const tOut = [await tintAt(100, 100), await tintAt(500, 100)]
    await PL.page.click(IM + '[data-testid="fw-sel-tint-mode"] button:nth-child(2)'); const tIn = [await tintAt(100, 100), await tintAt(500, 100)]
    await PL.page.click(IM + '[data-testid="fw-sel-tint-mode"] button:nth-child(3)'); const tOff = await tintAt(100, 100)
    await PL.page.click(IM + '[data-testid="fw-sel-tint-mode"] button:nth-child(1)')
    PL.step(tOut[0].a === 89 && tOut[1].a === 0 && tIn[0].a === 0 && tIn[1].a === 89 && tOff.a === 0, 'R3 display: Outside darkens what is not selected at 35 %, Inside tints the selection, Off shows only the ants ' + JSON.stringify({ tOut, tIn, tOff }))
    // Marching ants: crisp, moving, at 25 / 100 / 400 %.
    await PL.page.keyboard.press('Control+Shift+A'); await drag([200, 100], [400, 300])
    const antsAt = async label => { await PL.page.waitForTimeout(120); G = await geo(); const cv = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(); return { y: r.top + r.height / 2 } }, IM)
      const p = [G.x + 200 * G.s, cv.y] // the left edge of the 200..400 selection, on screen at every zoom
      return PL.page.evaluate(([s, x, y, label]) => { const c = document.querySelector(s + '[data-testid="fw-ants"]'); const r = c.getBoundingClientRect(); const k = c.width / r.width
        const cx = Math.round((x - r.left) * k), cy = Math.round((y - r.top) * k); const col = c.getContext('2d').getImageData(Math.max(0, cx - 6), cy, 13, 1).data; let rows = 0; for (let i = 3; i < col.length; i += 4) if (col[i] > 0) rows++
        return { label, drawn: Number(c.dataset.drawn), rows, dash: Number(c.dataset.dash), sizeOk: Math.abs(c.width - Math.round(r.width * (window.devicePixelRatio || 1))) <= 1 } }, [IM, ...p, label]) }
    const z100 = await antsAt('100'); await PL.page.waitForTimeout(250); const z100b = await antsAt('100b')
    for (let i = 0; i < 7; i++) await PL.page.click(IM + '[data-testid="fw-zoom-in"]')
    await PL.page.waitForTimeout(120); const zz = await PL.page.textContent(IM + '[data-testid="fw-zoom-readout"]'); await PL.page.mouse.move(5, 5)
    const z400 = await antsAt('400')
    await PL.shot('r3-1600-ants-400')
    await PL.page.click(IM + '[data-testid="fw-zoom-100"]'); for (let i = 0; i < 6; i++) await PL.page.click(IM + '[data-testid="fw-zoom-out"]'); await PL.page.waitForTimeout(80)
    const z25 = await antsAt('25'); const zz25 = await PL.page.textContent(IM + '[data-testid="fw-zoom-readout"]')
    const crisp = [z100, z400, z25].every(z => z.drawn > 0 && z.rows >= 1 && z.rows <= 2 && z.sizeOk)
    PL.step(crisp && z100.dash !== z100b.dash && /^4\d\d%$/.test(zz) && /^2\d%$/.test(zz25) /* WP4: no space before % */, 'R3 marching ants trace the mask outline, 1–2 device px thick at 100 %, ' + zz + ' and ' + zz25 + ', and move ' + JSON.stringify({ z100, z100b: z100b.dash, z400, z25 }))
    await PL.page.click(IM + '[data-testid="fw-zoom-100"]'); await PL.page.waitForTimeout(100); G = await geo()
    // Quick mask (Q): red over what is not selected, the brush paints the selection, no ants.
    await PL.page.locator(IM + '[data-testid="fim-stage"]').focus(); await PL.page.keyboard.press('q'); await PL.page.waitForTimeout(100)
    const q1 = await tintAt(50, 50); const q1ants = await PL.page.evaluate(s => Number(document.querySelector(s + '[data-testid="fw-ants"]').dataset.drawn), IM)
    const qa0 = await area()
    await PL.page.keyboard.press('b'); await drag([50, 350], [150, 350], [], 12); const qa1 = await area()
    await PL.shot('r3-1600-quick-mask')
    const qBtn = await PL.page.evaluate(s => [document.querySelector(s + '[data-testid="fw-rail-quick"]').getAttribute('aria-pressed'), document.querySelector(s + '[data-testid="fw-quick"]').getAttribute('aria-pressed')].join(), IM)
    await PL.page.keyboard.press('q'); await PL.page.waitForTimeout(60)
    const q2 = await tintAt(50, 50)
    PL.step(q1.mode === 'quick' && q1.rgb === '255,40,40' && q1.a === 128 && q1ants === 0 && qa1 > qa0 + 1500 && qBtn === 'true,true' && q2.mode === 'outside', 'R3 Q: quick mask paints red 50 % over what is not selected (no ants), the brush adds to the selection (+' + (qa1 - qa0) + ' px), Q again returns to the ants ' + JSON.stringify({ q1, q1ants, qBtn, q2: q2.mode }))
    // Saved selections: save, deselect, load, delete.
    const before = await area()
    await PL.page.fill(IM + 'input[aria-label="Selection name"]', 'Apple'); await PL.page.click(IM + '[data-testid="fw-saved-save"]')
    await PL.page.keyboard.press('Control+Shift+A'); const none = await area()
    await PL.page.click(IM + '[data-testid="fw-saved-load"]'); const back = await area()
    const savedRows = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-saved-row"]')].map(r => r.textContent), IM)
    await PL.page.click(IM + '[data-testid="fw-saved-delete"]'); const savedAfter = await PL.page.locator(IM + '[data-testid="fw-saved-row"]').count()
    PL.step(none === 0 && back === before && savedRows.length === 1 && /^Apple/.test(savedRows[0]) && savedAfter === 0, 'R3 saved selections: Save "Apple", Deselect, Load brings back ' + back + ' px, Delete removes the row ' + JSON.stringify(savedRows))
    // History keeps at least 60 steps.
    for (let i = 0; i < 70; i++) await PL.page.keyboard.press('Control+i')
    const nRows = await PL.page.locator(IM + '[data-testid="fw-sel-hist-row"]').count()
    let undos = 0; for (let i = 0; i < 80; i++) { const a0 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"][aria-current="true"]')[0] ? [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].findIndex(r => r.getAttribute('aria-current') === 'true') : -1, IM); if (a0 <= 0) break; await PL.page.keyboard.press('Control+z'); undos++ }
    PL.step(nRows === 61 && undos === 60, 'R3 History keeps 60 steps (+ the opened picture): ' + nRows + ' rows, ' + undos + ' undos')
    // The Original never changed.
    await PL.page.click(IM + '[data-testid="fw-dock-tab-layers"]'); await PL.page.waitForTimeout(80)
    const after = await PL.page.evaluate(s => { const i = document.querySelector(s + '[data-testid="fw-edit-img"]'); return { src: i.src.split(',')[1], sha: document.querySelector(s + '[data-testid="fw-layer-original"]').dataset.sha } }, IM)
    PL.step(after.src === b64 && after.sha === sha, 'R3 the Original is byte-identical after every selection step (sha256 ' + sha.slice(0, 12) + '…)')
    await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]'); await PL.page.waitForTimeout(60) // w4-image: back to Properties
    // Screens for the design review: rectangle selection + layers, lasso at 400 %.
    await PL.page.keyboard.press('Control+Shift+A'); await tool('rect'); await drag([180, 90], [420, 310])
    await PL.shot('r3-1600-edit-rect')
    await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(250); G = await geo()
    await PL.shot('r3-1920-edit-rect-layers')
    // Design review (measured): every visible control text fits; the edit picture has square corners like its tint; the layer thumbnail keeps the picture's aspect; Grow/Shrink/Feather buttons say what they do; Edit's inspector holds only the selection.
    const rev = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const vis = e => e.getClientRects().length
      const clipped = [...document.querySelectorAll(s + '[data-testid="fim-controls"] button, ' + s + '[data-testid="fw-tool-options"] button, ' + s + '[data-testid="fw-layers"] *')].filter(e => vis(e) && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && !e.closest('[title]')).map(e => e.textContent.trim().slice(0, 20))
      const btnT = [...document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-btn')].filter(b => vis(b) && b.querySelector('.fw-btn-t')).filter(b => { const t = b.querySelector('.fw-btn-t'); return t.scrollWidth > t.clientWidth + 1 }).map(b => b.textContent.trim())
      const pic = q('[data-testid="image-result"]'), th = q('[data-testid="fw-layer-original"] img')
      return { clipped, btnT, radius: getComputedStyle(pic).borderTopLeftRadius, fit: th ? getComputedStyle(th).objectFit : null,
        grow: ['fw-sel-grow', 'fw-sel-shrink', 'fw-sel-feather'].map(id => (q('[data-testid="' + id + '"]') || {}).textContent || ''),
        gen: Boolean(q('[data-testid="fim-sampling"]') || q('[data-testid="fw-refs"]')) } }, IM)
    PL.step(rev.clipped.length === 0 && rev.btnT.length === 0, 'R3 review: no clipped text in the Edit inspector, options bar or Layers ' + JSON.stringify(rev.clipped.concat(rev.btnT)))
    PL.step(rev.radius === '0px' && rev.fit === 'contain', 'R3 review: the edit picture has square corners (its tint and ants are square) and the Original thumbnail keeps the picture aspect ' + JSON.stringify({ r: rev.radius, fit: rev.fit }))
    PL.step(rev.grow.join() === 'Expand…,Contract…,Feather…' && !rev.gen, 'R3 review: Expand… / Contract… / Feather… buttons say what they do and open a dialog; the Edit inspector holds the selection, not the generation settings ' + JSON.stringify(rev))
    await PL.page.keyboard.press('Control+Shift+A'); await tool('lasso'); await PL.page.click(IM + '[data-testid="fw-sel-lasso"] button:nth-child(1)')
    await PL.page.mouse.move(...at(220, 120)); await PL.page.mouse.down(); for (let t = 0; t <= 40; t++) { const a = t / 40 * Math.PI * 2; await PL.page.mouse.move(...at(300 + 95 * Math.cos(a), 200 + 90 * Math.sin(a))) } await PL.page.mouse.up(); await PL.page.waitForTimeout(80)
    for (let i = 0; i < 7; i++) await PL.page.click(IM + '[data-testid="fw-zoom-in"]')
    await PL.page.mouse.move(5, 5); await PL.page.waitForTimeout(200)
    await PL.shot('r3-1920-lasso-400')
    await PL.page.click(IM + '[data-testid="fw-zoom-fit"]'); await PL.page.waitForTimeout(100)
    await PL.page.locator(IM + '[data-testid="fim-stage"]').focus(); await PL.page.keyboard.press('q'); await PL.page.waitForTimeout(100)
    await PL.shot('r3-1920-quick-mask'); await PL.page.keyboard.press('q')
    if (typeof PL.sectionR3B === 'function') await PL.sectionR3B({ IM, geo, at: (x, y) => at(x, y), area, drag, tool, setG: g => { G = g } })
    await PL.sectionR3P({ IM, geo, b64, sha })
    if (DEV) await PL.sectionDev({ IM, sha, b64 })
    if (MASK) await PL.sectionMask({ IM, sha, b64 })
    if (GEN) await PL.sectionGen({ IM, sha, b64 })
    if (CROP) await PL.sectionCrop({ IM, sha, b64 })
    if (part === 'both') await PL.sectionTat({ IM, sha, b64 })
    if (part === 'both') await PL.sectionHist({ IM, sha, b64 })
    if (part === 'both') await PL.sectionCropB({ IM, sha, b64 })
    if (part === 'both') await PL.sectionSel({ IM, sha, b64 })
    if (part === 'both') await PL.sectionAdj({ IM, sha, b64 })
    // Split: Edit keeps the rail and the canvas; Layers is a side sheet tab.
    PL.frame = { w: 496, h: 790 }; await PL.page.setViewportSize({ width: 496 + 960, height: 790 })
    await PL.install('full'); await PL.page.waitForTimeout(400)
    await PL.page.click(IM + '[data-ws="edit"]').catch(() => {}); await PL.page.click(IM + '[data-testid="fw-emode-masks"]').catch(() => {}); await PL.page.waitForTimeout(200)
    const sp = await PL.page.evaluate(s => ({ rail: Boolean(document.querySelector(s + '[data-testid="fw-rail"]')), empty: Boolean(document.querySelector(s + '[data-testid="fw-edit-empty"]')), sheet: [...document.querySelectorAll(s + '[data-testid^="fw-sheet-btn-"]')].map(b => b.getAttribute('aria-label')).join() }), IM) // w4-image: one inspector sheet with its tabs
    PL.step(sp.rail && sp.empty && sp.sheet === 'Properties,Layers,History', 'R3 split 496: Edit without a picture says how to get one; the rail stays; Layers is a side-sheet tab ' + JSON.stringify(sp))
    PL.frame = null
    PL.v2Mode = null
  }
