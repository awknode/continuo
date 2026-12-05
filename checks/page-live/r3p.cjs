'use strict'
// Film Suite page-live section R3P (run alone with --only R3P).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async ({ IM, geo, b64, sha }) => {
    await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(200)
    const q = s => IM + s
    let G = await geo()
    const regeo = async () => { await PL.page.waitForTimeout(150); G = await geo(); return G }
    const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
    const sel = () => PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-sel-area"]'); if (!e) return { area: -1, soft: -1, sum: -1, box: null }; const m = /box (\d+) × (\d+) at (\d+), (\d+)/.exec(e.textContent || ''); return { area: Number(e.dataset.area), soft: Number(e.dataset.soft), sum: Number(e.dataset.sum), box: m ? m.slice(1).map(Number) : null } }, IM)
    const drag = async (from, to, mods = [], steps = 8) => { for (const m of mods) await PL.page.keyboard.down(m); await PL.page.mouse.move(...at(...from)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(...to), { steps }); await PL.page.mouse.up(); for (const m of mods) await PL.page.keyboard.up(m); await PL.page.waitForTimeout(90) }
    const focus = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
    const key = async k => { await focus(); await PL.page.keyboard.press(k); await PL.page.waitForTimeout(70) }
    const rows = n => PL.page.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => r.textContent), [IM, n])
    const tintPx = (x, y) => PL.page.evaluate(([s, x, y]) => { const c = document.querySelector(s + '[data-testid="fw-sel-tint"]'); const d = c.getContext('2d').getImageData(x, y, 1, 1).data; return { mode: c.dataset.mode, ver: c.dataset.ver, rgb: [d[0], d[1], d[2]].join(','), a: d[3] } }, [IM, x, y])
    const z100 = async () => { await PL.page.click(q('[data-testid="fw-zoom-100"]')); await regeo() }
    const zoomBy = async (n, id) => { await PL.page.click(q('[data-testid="fw-zoom-100"]')); for (let i = 0; i < n; i++) await PL.page.click(q(`[data-testid="${id}"]`)); await PL.page.mouse.move(5, 5); await regeo() }
    const fillNum = async (testid, v) => { await PL.page.fill(q(`[data-testid="${testid}"] input`), String(v)); await PL.page.waitForTimeout(80) }
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
    await z100(); await key('Control+Shift+A'); await key('m')
    await PL.page.click(q('[data-testid="fw-mode-new"]')); await PL.page.click(q('[data-testid="fw-sel-shape"] button:nth-child(1)'))
    // 1. Drag inside a selection with the marquee moves the outline by exactly the drag (picture px) at about 25 / 100 / 400 %.
    const moveAt = async (label, zoom, a, b, by) => {
      await zoom(); await key('Control+Shift+A'); await drag(a, b)
      const before = await sel(); const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      await PL.page.mouse.move(...at(...mid)); await PL.page.waitForTimeout(80)
      const cur = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-edit-hit"]'); return { hover: e.dataset.hover, cursor: /url\(/.test(e.style.cursor) } }, IM)
      await PL.page.mouse.move(...at(a[0] - 30, a[1] + 5)); await PL.page.waitForTimeout(80)
      const out = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.hover, IM)
      await drag(mid, [mid[0] + by[0], mid[1] + by[1]])
      const after = await sel()
      return { label, zoom: await PL.page.textContent(q('[data-testid="fw-zoom-readout"]')), dx: after.box[2] - before.box[2], dy: after.box[3] - before.box[3], same: after.area === before.area, cur, out }
    }
    const m100 = await moveAt('100', z100, [100, 100], [200, 180], [40, 30])
    const m25 = await moveAt('25', () => zoomBy(6, 'fw-zoom-out'), [100, 100], [200, 180], [40, 32])
    const m400 = await moveAt('400', () => zoomBy(6, 'fw-zoom-in'), [260, 170], [300, 200], [12, 9])
    PL.step(m100.dx === 40 && m100.dy === 30 && m400.dx === 12 && m400.dy === 9 && Math.abs(m25.dx - 40) <= 2 && Math.abs(m25.dy - 32) <= 2 && [m100, m25, m400].every(m => m.same && m.cur.hover === 'move-sel' && m.cur.cursor && m.out === ''),
      'P1 marquee: dragging inside the selection moves the outline by the drag in picture px at ' + [m25.zoom, m100.zoom, m400.zoom].join(' / ') + ' (area unchanged); the cursor is the move-selection arrow inside and the crosshair outside ' + JSON.stringify([m25, m100, m400]))
    await z100()
    const hrow = await rows(1)
    PL.step(hrow[0] === 'Move selection', 'P1 History names the step "Move selection" ' + JSON.stringify(hrow))
    // Lasso and polygon move the same way (the polygon only between shapes).
    await key('l'); await PL.page.click(q('[data-testid="fw-sel-lasso"] button:nth-child(1)')); await key('Control+Shift+A')
    await PL.page.mouse.move(...at(100, 100)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(200, 100), { steps: 10 }); await PL.page.mouse.move(...at(200, 200), { steps: 10 }); await PL.page.mouse.move(...at(100, 200), { steps: 10 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(80)
    const l0 = await sel(); await drag([150, 150], [175, 160]); const l1 = await sel()
    PL.step(l1.box[2] - l0.box[2] === 25 && l1.box[3] - l0.box[3] === 10 && l1.area === l0.area, 'P1 lasso: dragging inside the selection moves it too (+25, +10) ' + JSON.stringify({ l0: l0.box, l1: l1.box }))
    await key('m')
    // 2. Shift after the move started constrains to 45° steps.
    await key('Control+Shift+A'); await drag([100, 100], [200, 180]); const s0 = await sel()
    await PL.page.mouse.move(...at(150, 140)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(160, 141), { steps: 3 }); await PL.page.keyboard.down('Shift'); await PL.page.mouse.move(...at(190, 145), { steps: 6 }); await PL.page.mouse.up(); await PL.page.keyboard.up('Shift'); await PL.page.waitForTimeout(80)
    const s1 = await sel()
    PL.step(s1.box[2] - s0.box[2] === 40 && s1.box[3] === s0.box[3] && s1.area === s0.area, 'P2 Shift while moving the outline keeps it on a 45° line (dx 40, dy 0) ' + JSON.stringify({ s0: s0.box, s1: s1.box }))
    // 3. Arrow keys nudge 1 px, Shift+arrow 10 px; consecutive nudges are one History row; one undo takes them back.
    const n0 = await sel(); const nrows0 = (await rows(100)).length
    await key('ArrowRight'); await key('ArrowRight'); await key('ArrowRight'); await key('Shift+ArrowDown'); await key('ArrowLeft')
    const n1 = await sel(); const nrows1 = await rows(100)
    await key('Control+z'); const n2 = await sel()
    PL.step(n1.box[2] - n0.box[2] === 2 && n1.box[3] - n0.box[3] === 10 && n1.area === n0.area && nrows1.length === nrows0 + 1 && nrows1[nrows1.length - 1] === 'Nudge selection' && n2.box[2] === n0.box[2] && n2.box[3] === n0.box[3],
      'P3 arrows nudge the selection 1 px, Shift+arrow 10 px (+2, +10), five nudges are one History row "Nudge selection", one Ctrl+Z takes them back ' + JSON.stringify({ n0: n0.box, n1: n1.box, n2: n2.box }))
    // 4. Space while drawing a marquee repositions the shape (Photoshop).
    await key('Control+Shift+A'); await focus()
    await PL.page.mouse.move(...at(100, 100)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(150, 150), { steps: 5 })
    await PL.page.keyboard.down('Space'); await PL.page.mouse.move(...at(200, 180), { steps: 5 }); await PL.page.keyboard.up('Space'); await PL.page.mouse.move(...at(250, 230), { steps: 5 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(80)
    const sp = await sel()
    PL.step(sp.area === 10000 && sp.box.join() === '100,100,150,130', 'P4 Space while drawing moves the marquee: the shape keeps its size and starts at 150, 130 (100 × 100) ' + JSON.stringify(sp))
    // 5. Right-click menu inside / outside a selection, keyboard, effects.
    await PL.page.evaluate(() => { window.__blobs = []; const orig = URL.createObjectURL.bind(URL); URL.createObjectURL = b => { window.__blobs.push(b); return orig(b) } })
    const menuAt = async (x, y) => { await PL.page.mouse.click(...at(x, y), { button: 'right' }); await PL.page.waitForTimeout(150); return PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="fw-menu"]'); if (!m) return null; const r = m.getBoundingClientRect(), f = document.querySelector(s + '[data-testid="fim"]').getBoundingClientRect(); return { items: [...m.querySelectorAll('[role=menuitem]')].map(b => b.dataset.cmd + (b.getAttribute('aria-disabled') === 'true' ? ':off' : '')), next: [...m.querySelectorAll('[aria-disabled=true]')].map(b => b.title).filter(t => /Next update/.test(t)).length, focus: document.activeElement && document.activeElement.dataset.cmd, inside: r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom, clipped: [...m.querySelectorAll('span')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) } }, IM) }
    const mIn = await menuAt(150, 180)
    await PL.shot('r3p-1920-menu-inside')
    // WP3 T7: Fill / Remove / Replace / Layer via copy are hidden until they ship, so no "Next update" items.
    PL.step(mIn && mIn.items.join() === 'deselect,inverse,feather,expand,contract,border,smooth,mask,transform,save,png' && mIn.next === 0 && mIn.focus === 'deselect' && mIn.inside && !mIn.clipped.length,
      'P5 right-click inside a selection: Deselect, Select inverse, Feather…, Expand…, Contract…, Border…, Smooth…, Select and Mask…, Transform selection, Save selection, Save mask as PNG; Fill / Remove / Replace / Layer via copy disabled "Next update"; focus on the first item; inside the module ' + JSON.stringify(mIn))
    await PL.page.keyboard.press('ArrowDown'); await PL.page.waitForTimeout(40)
    const f2 = await PL.page.evaluate(() => document.activeElement && document.activeElement.dataset.cmd)
    await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(100)
    const inv = await sel()
    PL.step(f2 === 'inverse' && inv.area === 240000 - 10000 && !(await PL.page.$(q('[data-testid="fw-menu"]'))), 'P5 ArrowDown moves to "Select inverse", Enter runs it (230000 px) and closes the menu ' + JSON.stringify({ f2, area: inv.area }))
    await menuAt(400, 300); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(80)
    const escClosed = !(await PL.page.$(q('[data-testid="fw-menu"]')))
    await PL.page.click(q('[data-testid="fw-sel-none"]')); await PL.page.waitForTimeout(60)
    const mOut = await menuAt(400, 300)
    PL.step(escClosed && mOut && mOut.items.join() === 'all,reselect,subject,background,mask', 'P5 Esc closes the menu; without a selection it offers Select all, Reselect, Select subject, Select background, Select and Mask… ' + JSON.stringify(mOut && mOut.items))
    await PL.page.click(q('[data-testid="fw-menu"] [data-cmd="reselect"]')); await PL.page.waitForTimeout(80)
    const rs = await sel()
    PL.step(rs.area === 230000 && (await rows(1))[0] === 'Reselect', 'P5 Reselect in the menu brings back the deselected selection (230000 px), History "Reselect" ' + JSON.stringify(rs))
    // Reselect by keys (Ctrl+Shift+D) and Krita's Ctrl+Shift+A deselect.
    await key('Control+Shift+a'); const ra0 = await sel(); await key('Control+Shift+d'); const ra1 = await sel()
    PL.step(ra0.area === 0 && ra1.area === 230000, 'P5 Ctrl+Shift+A deselects, Ctrl+Shift+D reselects ' + JSON.stringify([ra0.area, ra1.area]))
    // Ctrl+H hides the outline, again shows it.
    const antsN = () => PL.page.evaluate(s => Number(document.querySelector(s + '[data-testid="fw-ants"]').dataset.drawn), IM)
    await key('Control+h'); await PL.page.waitForTimeout(150); const h0 = await antsN(); await key('Control+h'); await PL.page.waitForTimeout(150); const h1 = await antsN()
    PL.step(h0 === 0 && h1 > 0, 'P5 Ctrl+H hides the marching ants and shows them again ' + JSON.stringify([h0, h1]))
    // 6. Transform Selection: handles scale (corner = proportional), typed W / H / angle, Enter applies, Esc cancels; soft stays soft.
    await key('Control+Shift+A'); await drag([250, 150], [350, 250])
    await menuAt(300, 200); await PL.page.click(q('[data-testid="fw-menu"] [data-cmd="transform"]')); await PL.page.waitForTimeout(120)
    const xbar = await PL.page.evaluate(s => ({ tool: document.querySelector(s + '[data-testid="fw-tool-options"]').dataset.tool, w: document.querySelector(s + '[data-testid="fw-xf-w"] input').value }), IM)
    await PL.page.mouse.move(...at(350, 250)); await PL.page.waitForTimeout(80)
    const hcur = await PL.page.evaluate(s => [document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.hover, getComputedStyle(document.querySelector(s + '[data-testid="fw-edit-hit"]')).cursor], IM)
    await PL.page.mouse.move(...at(300, 200)); await PL.page.waitForTimeout(60)
    const mcur = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.hover, IM)
    await PL.page.mouse.move(...at(420, 300)); await PL.page.waitForTimeout(60)
    const rcur = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.hover, IM)
    await drag([350, 250], [450, 350], [], 10)
    await PL.shot('r3p-1920-transform')
    const xw = await PL.page.inputValue(q('[data-testid="fw-xf-w"] input'))
    await key('Enter'); const t1 = await sel()
    PL.step(xbar.tool === 'transform' && xbar.w === '100' && hcur[0] === 'xf-nwse' && hcur[1] === 'nwse-resize' && mcur === 'xf-move' && rcur === 'xf-rotate' && xw === '200' && t1.box.join() === '200,200,250,150' && Math.abs(t1.area - 40000) <= 400 && (await rows(1))[0] === 'Transform selection',
      'P6 Transform selection: the options bar shows W / H / angle; corner handle = resize cursor, inside = move, outside = rotate; dragging the corner by 100 px doubles the box (W 200 %), Enter applies: 200 × 200 at 250, 150 (' + t1.area + ' px) ' + JSON.stringify({ xbar, hcur, mcur, rcur, xw, box: t1.box }))
    await PL.page.click(q('[data-testid="fw-sel-transform"]')); await PL.page.waitForTimeout(80)
    await fillNum('fw-xf-w', 50); await PL.page.press(q('[data-testid="fw-xf-w"] input'), 'Enter'); await PL.page.waitForTimeout(100); const t2 = await sel()
    await PL.page.click(q('[data-testid="fw-sel-transform"]')); await PL.page.waitForTimeout(80)
    await fillNum('fw-xf-rot', 90); await PL.page.press(q('[data-testid="fw-xf-rot"] input'), 'Enter'); await PL.page.waitForTimeout(100); const t3 = await sel()
    await PL.page.click(q('[data-testid="fw-sel-transform"]')); await PL.page.waitForTimeout(80)
    await drag([350, 250], [500, 380]); await key('Escape'); const t4 = await sel()
    PL.step(t2.box[0] === 100 && t2.box[1] === 200 && t3.box[0] === 200 && t3.box[1] === 100 && Math.abs(t3.area - t2.area) <= 300 && t4.area === t3.area && t4.box.join() === t3.box.join(),
      'P6 typed W 50 % halves the width (' + t2.box.slice(0, 2).join(' × ') + '), angle 90° swaps width and height (' + t3.box.slice(0, 2).join(' × ') + ', area kept), Esc cancels a drag ' + JSON.stringify({ t2: t2.box, t3: t3.box, t4: t4.box }))
    // 7. Modify dialogs: separate labelled fields, live preview, Cancel / OK, values in px.
    await key('Control+Shift+A'); await drag([250, 150], [350, 250])
    const openMod = async id => { await PL.page.click(q(`[data-testid="${id}"]`)); await PL.page.waitForSelector(q('[data-testid="fw-modify"]'), { timeout: 3000 }).catch(() => {}); return PL.page.evaluate(s => { const d = document.querySelector(s + '[data-testid="fw-modify"]'); return d ? { kind: d.dataset.kind, title: d.querySelector('.fw-dlg-t').textContent, field: d.querySelector('.fw-dlg-row .fw-lbl').textContent, focused: document.activeElement === d.querySelector('[data-testid="fw-modify-px"] input') } : null }, IM) }
    const dE = await openMod('fw-sel-grow'); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(60)
    const dC = await openMod('fw-sel-shrink'); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(60)
    PL.step(dE && dC && dE.field === 'Expand by' && dC.field === 'Contract by' && dE.title === 'Expand selection' && dC.title === 'Contract selection' && dE.focused, 'P7 Expand… and Contract… are separate dialogs with their own labelled field (focused on open) ' + JSON.stringify({ dE, dC }))
    const before7 = await tintPx(244, 200)
    await openMod('fw-sel-grow'); await fillNum('fw-modify-px', 12); await PL.page.waitForTimeout(120)
    const prev7 = await tintPx(244, 200); const prevArea = await PL.page.textContent(q('[data-testid="fw-modify-area"]'))
    await PL.shot('r3p-1920-modify-expand')
    await PL.page.click(q('[data-testid="fw-modify-cancel"]')); await PL.page.waitForTimeout(100)
    const cancel7 = await tintPx(244, 200); const c7 = await sel()
    const growX = 124 * 124 - 4 * (144 - Math.PI * 36)
    PL.step(before7.a === 89 && /^p:/.test(prev7.ver) && prev7.a === 0 && Math.abs(Number(prevArea.replace(/\D/g, '')) - growX) / growX < 0.005 && /^d:/.test(cancel7.ver) && cancel7.a === 89 && c7.area === 10000,
      'P7 Expand 12 px previews live on the canvas (6 px outside the edge turns from darkened to selected, the dialog shows ' + prevArea + '), Cancel leaves the selection as it was ' + JSON.stringify({ before7, prev7, cancel7, area: c7.area }))
    await openMod('fw-sel-grow'); await fillNum('fw-modify-px', 12); await PL.page.click(q('[data-testid="fw-modify-ok"]')); await PL.page.waitForTimeout(100); const e7 = await sel()
    await openMod('fw-sel-shrink'); await fillNum('fw-modify-px', 12); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(100); const k7 = await sel()
    const r7 = await rows(2)
    PL.step(Math.abs(e7.area - growX) / growX < 0.005 && Math.abs(k7.area - 10000) / 10000 < 0.01 && JSON.stringify(r7) === '["Expand 12 px","Contract 12 px"]', 'P7 OK applies Expand 12 px (' + e7.area + '), Enter applies Contract 12 px (' + k7.area + '); History names both ' + JSON.stringify(r7))
    await key('Control+Shift+A'); await drag([250, 150], [350, 250])
    await openMod('fw-sel-border'); await fillNum('fw-modify-px', 10); await PL.page.click(q('[data-testid="fw-modify-ok"]')); await PL.page.waitForTimeout(100); const b7 = await sel()
    const inBand = await tintPx(250, 200), centre = await tintPx(300, 200)
    PL.step(Math.abs(b7.area - 4000) / 4000 < 0.04 && inBand.a === 0 && centre.a === 89, 'P7 Border 10 px selects a 10 px band on the edge (' + b7.area + ' ≈ 4000 px; the centre is no longer selected) ' + JSON.stringify({ inBand, centre }))
    await key('Control+Shift+A'); await drag([250, 150], [350, 250]); await key('b'); await fillNum('fw-brush-size', 6); await PL.page.mouse.click(...at(120, 120)); await PL.page.waitForTimeout(80); await key('m')
    const sm0 = await sel()
    await openMod('fw-sel-smooth'); await fillNum('fw-modify-px', 4); await PL.page.click(q('[data-testid="fw-modify-ok"]')); await PL.page.waitForTimeout(100); const sm1 = await sel()
    const speck = await tintPx(120, 120)
    PL.step(sm0.area > 10020 && speck.a === 89 && Math.abs(sm1.area - 10000) / 10000 < 0.02, 'P7 Smooth 4 px removes a 6 px speck (' + sm0.area + ' → ' + sm1.area + ' px) and keeps the rectangle ' + JSON.stringify(speck))
    await key('Control+Shift+A'); await drag([250, 150], [350, 250])
    await key('Shift+F6'); await PL.page.waitForSelector(q('[data-testid="fw-modify"][data-kind="feather"]'), { timeout: 3000 }).catch(() => {})
    await fillNum('fw-modify-px', 10); await PL.page.waitForTimeout(150)
    const rampPrev = await PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="fw-sel-tint"]'); const d = c.getContext('2d').getImageData(225, 200, 50, 1).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 2 && d[i] < 87) n++; return n }, IM)
    await PL.shot('r3p-1920-modify-feather')
    await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(80); const fC = await sel()
    await key('Shift+F6'); await fillNum('fw-modify-px', 10); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(120); const fO = await sel()
    PL.step(rampPrev >= 12 && fC.soft === 0 && fO.soft > 1500 && (await rows(1))[0] === 'Feather 10 px', 'P7 Shift+F6 opens Feather…: the soft edge previews on the canvas (' + rampPrev + ' ramp px on one row), Esc keeps the hard selection, Enter feathers it (' + fO.soft + ' soft px)')
    // 8. Soft-mask fidelity: move, nudge, save/load, invert, transform and the mask PNG keep the 8-bit values.
    const f0 = await sel()
    await drag([300, 200], [320, 210]); const f1 = await sel()
    await key('ArrowLeft'); const f2b = await sel()
    await PL.page.fill(q('input[aria-label="Selection name"]'), 'Soft'); await PL.page.click(q('[data-testid="fw-saved-save"]')); await key('Control+Shift+A'); await PL.page.click(q('[data-testid="fw-saved-load"]')); await PL.page.waitForTimeout(80); const f3 = await sel()
    await key('Control+i'); const f4 = await sel(); await key('Control+i')
    await PL.page.click(q('[data-testid="fw-saved-delete"]')).catch(() => {})
    PL.step(f1.sum === f0.sum && f1.soft === f0.soft && f2b.sum === f0.sum && f3.sum === f0.sum && f3.soft === f0.soft && f4.soft === f0.soft && f4.sum === 255 * 240000 - f0.sum,
      'P8 a feathered selection keeps every 8-bit value through Move, Nudge, Save/Load and Invert (sum ' + f0.sum + ', ' + f0.soft + ' soft px) ' + JSON.stringify({ f1: f1.sum, f2: f2b.sum, f3: f3.sum, f4soft: f4.soft }))
    await menuAt(310, 205); await PL.page.click(q('[data-testid="fw-menu"] [data-cmd="png"]')); await PL.page.waitForTimeout(400)
    const png = await PL.page.evaluate(async () => { const b = window.__blobs[window.__blobs.length - 1]; if (!b) return null; const u = new Uint8Array(await b.arrayBuffer()); const dv = new DataView(u.buffer); const bmp = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let sum = 0, soft = 0; for (let i = 0; i < d.length; i += 4) { sum += d[i]; if (d[i] > 0 && d[i] < 255) soft++ } return { type: b.type, sig: String.fromCharCode(u[1], u[2], u[3]), w: dv.getUint32(16), h: dv.getUint32(20), depth: u[24], colour: u[25], sum, soft, bytes: u.length } })
    const fNow = await sel()
    PL.step(png && png.sig === 'PNG' && png.w === 600 && png.h === 400 && png.depth === 8 && png.colour === 0 && png.sum === fNow.sum && png.soft === fNow.soft, 'P8 Save mask as PNG writes the mask R4 edits consume: 8-bit greyscale (colour type 0) at picture size 600 × 400, every value equal to the selection (sum and soft count match) ' + JSON.stringify(png))
    await PL.page.click(q('[data-testid="fw-sel-transform"]')); await PL.page.waitForTimeout(80); await fillNum('fw-xf-w', 200); await fillNum('fw-xf-h', 200); await key('Enter'); const f5 = await sel()
    PL.step(f5.soft > fNow.soft * 1.5 && Math.abs(f5.area - 4 * fNow.area) / (4 * fNow.area) < 0.03, 'P8 Transform 200 % keeps the feather soft and scales it (' + fNow.soft + ' → ' + f5.soft + ' soft px, area ×' + (f5.area / fNow.area).toFixed(2) + ')')
    // 9. Select and Mask: workspace, 7 view modes with measured pixels, edge detection, global refinements, output.
    await key('Control+Shift+A'); await key('Shift+M'); await drag([190, 90], [410, 310]); await key('Shift+M')
    const ell = await sel()
    await key('Control+Alt+r'); await PL.page.waitForTimeout(250)
    const ws = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { sections: ['fw-sm-view', 'fw-sm-edge', 'fw-sm-global', 'fw-sm-out'].map(id => Boolean(q(`[data-testid="${id}"]`))), sel: Boolean(q('[data-testid="fw-sel"]')), gen: Boolean(q('[data-testid="fim-generate"]')), ok: Boolean(q('[data-testid="fw-sm-ok"]')), cancel: Boolean(q('[data-testid="fw-sm-cancel"]')), bar: q('[data-testid="fw-tool-options"]').dataset.tool, layerOut: q('[data-testid="fw-sm-output"]') ? [...q('[data-testid="fw-sm-output"]').querySelectorAll('button')].map(b => b.textContent + ((b.disabled || b.getAttribute('aria-disabled') === 'true') ? ':off' : '')).join() : '', later: (q('[data-testid="fw-sm-out-later"]') || {}).textContent || '' } }, IM) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    PL.step(ws.sections.every(Boolean) && !ws.sel && !ws.gen && ws.ok && ws.cancel && ws.bar === 'select-and-mask' && ws.layerOut === 'Selection,Mask PNG' && !ws.later, /* WP3 T7: no "next update" output note */ 'P9 Ctrl+Alt+R opens Select and Mask: View, Edge detection, Global refinements, Output (Selection · Mask PNG; "New layer with layer mask: next update") replace the inspector; OK / Cancel replace Generate ' + JSON.stringify(ws))
    const expectV = { onion: [['255,255,255', 128], [null, 0]], ants: [[null, 0], [null, 0]], overlay: [['255,40,40', 128], [null, 0]], black: [['0,0,0', 255], [null, 0]], white: [['255,255,255', 255], [null, 0]], bw: [['0,0,0', 255], ['255,255,255', 255]], layers: [['255,255,255', 255], [null, 0]] }
    const views = {}
    for (const v of Object.keys(expectV)) {
      await PL.page.click(q(`[data-testid="fw-sm-views"] [data-view="${v}"]`)); await PL.page.waitForTimeout(120)
      const o = await tintPx(50, 350), i = await tintPx(300, 200), ants = await antsN()
      const [eo, ei] = expectV[v]
      views[v] = { mode: o.mode, out: o.rgb + '/' + o.a, in: i.rgb + '/' + i.a, ants, ok: o.mode === 'sm-' + v && Math.abs(o.a - eo[1]) <= 1 && (!eo[0] || o.rgb === eo[0]) && Math.abs(i.a - ei[1]) <= 1 && (!ei[0] || i.rgb === ei[0]) && (v !== 'ants' || ants > 0) }
      if (v === 'overlay' || v === 'onion' || v === 'bw' || v === 'black') await PL.shot('r3p-1920-sm-' + v)
    }
    PL.step(Object.values(views).every(v => v.ok), 'P9 every view mode renders measurable pixels (outside / inside the selection): onion skin checker 50 %, marching ants only the outline, overlay red 50 % (the quick mask red), on black, on white, black & white mask, on layers checker ' + JSON.stringify(views))
    await PL.page.click(q('[data-testid="fw-sm-views"] [data-view="overlay"]')); await fillNum('fw-sm-opacity', 30); await PL.page.waitForTimeout(100); const op30 = await tintPx(50, 350)
    await focus(); await PL.page.keyboard.press('f'); await PL.page.waitForTimeout(100); const cyc = (await tintPx(50, 350)).mode
    await PL.page.keyboard.press('x'); await PL.page.waitForTimeout(100); const off = (await tintPx(50, 350)).mode; await PL.page.keyboard.press('x'); await PL.page.keyboard.press('v'); await PL.page.waitForTimeout(100)
    PL.step(Math.abs(op30.a - 77) <= 1 && cyc === 'sm-black' && off === 'sm-off', 'P9 Opacity 30 % (alpha ' + op30.a + '), F cycles to the next view (' + cyc + '), X shows the picture without the view (' + off + ')')
    const smArea = async () => { await PL.page.waitForTimeout(250); const t = await PL.page.textContent(q('[data-testid="fw-sm-area"]')); const m = /([\d,]+) px selected · soft edge ([\d,]+) px/.exec(t) || []; return { area: Number(String(m[1] || '-1').replace(/,/g, '')), soft: Number(String(m[2] || '-1').replace(/,/g, '')) } }
    const disc = Math.PI * 10000
    const e0 = await smArea(); await fillNum('fw-sm-radius', 20); const e1 = await smArea()
    await PL.shot('r3p-1920-sm-radius')
    PL.step(Math.abs(e0.area - ell.area) <= 2 && Math.abs(e1.area - disc) / disc < 0.03, 'P9 Radius 20 px: the edge follows the picture colours, the 110 px ellipse snaps to the 100 px red disc (' + e0.area + ' → ' + e1.area + ' ≈ ' + Math.round(disc) + ')')
    const bandRow = () => PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="fw-sel-tint"]'); const d = c.getContext('2d').getImageData(0, 200, 600, 1).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] === 0) n++; return n }, IM)
    await PL.page.click(q('[data-testid="fw-sm-views"] [data-view="ants"]')); await PL.page.click(q('[data-testid="fw-sm-show-edge"]')); await PL.page.waitForTimeout(200)
    const band0 = await bandRow(); const cen = await tintPx(300, 200)
    await PL.page.click(q('[data-testid="fw-sm-smart"]')); await PL.page.waitForTimeout(250); const band1 = await bandRow()
    await PL.page.click(q('[data-testid="fw-sm-smart"]')); await PL.page.click(q('[data-testid="fw-sm-show-edge"]')); await PL.page.click(q('[data-testid="fw-sm-views"] [data-view="overlay"]')); await PL.page.waitForTimeout(150)
    PL.step(band0 >= 70 && band0 <= 90 && cen.a === 217 && band1 < band0 && band1 > 20, 'P9 Show edge shows only the refinement band (' + band0 + ' px on one row for radius 20, the rest dark); Smart radius narrows it where the picture is flat (' + band1 + ' px)')
    await fillNum('fw-sm-radius', 0); await fillNum('fw-sm-shift', -10); const g1 = await smArea(); await fillNum('fw-sm-shift', 0)
    await fillNum('fw-sm-feather', 8); const g2 = await smArea(); await fillNum('fw-sm-contrast', 100); const g3 = await smArea(); await fillNum('fw-sm-contrast', 0); await fillNum('fw-sm-feather', 0)
    const r100 = Math.PI * 100 * 100
    PL.step(Math.abs(g1.area - r100) / r100 < 0.03 && g2.soft > 1500 && g3.soft < g2.soft * 0.1, 'P9 Shift edge −10 px shrinks the 110 px ellipse to ≈ 100 px (' + g1.area + ' ≈ ' + Math.round(r100) + '), Feather 8 softens it (' + g2.soft + ' soft px), Contrast 100 % hardens it again (' + g3.soft + ')')
    await key('b'); await fillNum('fw-brush-size', 20); const bb0 = await smArea(); await drag([500, 330], [540, 330], [], 8); const bb1 = await smArea()
    PL.step(bb1.area - bb0.area > 900 && bb1.area - bb0.area < 1400, 'P9 the Select and Mask brush paints into the selection (+' + (bb1.area - bb0.area) + ' px for a 40 px stroke of 20 px)')
    await key('Escape'); await PL.page.waitForTimeout(150); const smC = await sel()
    const back = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-sel"]')) && !document.querySelector(s + '[data-testid="fw-sm-view"]'), IM)
    PL.step(back && smC.area === ell.area && smC.sum === ell.sum, 'P9 Esc cancels Select and Mask: the selection is unchanged and the inspector is back ' + JSON.stringify({ area: smC.area }))
    await key('Control+Alt+r'); await PL.page.waitForTimeout(200); await fillNum('fw-sm-radius', 20); await PL.page.waitForTimeout(250)
    await PL.page.click(q('[data-testid="fw-sm-output"] button:nth-child(2)')); const nb = await PL.page.evaluate(() => window.__blobs.length)
    await PL.page.click(q('[data-testid="fw-sm-ok"]')); await PL.page.waitForTimeout(400); const smO = await sel()
    const smPng = await PL.page.evaluate(n => window.__blobs.length > n, nb)
    PL.step(Math.abs(smO.area - disc) / disc < 0.03 && (await rows(1))[0] === 'Select and Mask' && smPng, 'P9 OK with output "Mask PNG": the refined selection becomes the selection (' + smO.area + ' px), History "Select and Mask", and the mask PNG is written')
    await PL.page.click(q('[data-testid="fw-sm-output"] button:nth-child(1)')).catch(() => {})
    await fillNum('fw-sm-radius', 0).catch(() => {})
    // 10. Quick Mask options: double-click the rail button; colour shows selected areas, green, 70 %.
    await PL.page.dblclick(q('[data-testid="fw-rail-quick"]')); await PL.page.waitForSelector(q('[data-testid="fw-qm-options"]'), { timeout: 3000 }).catch(() => {})
    await PL.page.click(q('[data-testid="fw-qm-colour-green"]')); await fillNum('fw-qm-opacity', 70); await PL.page.click(q('[data-testid="fw-qm-indicates"] button:nth-child(2)')); await PL.page.waitForTimeout(120)
    const qi = await tintPx(300, 200), qo = await tintPx(50, 350)
    await PL.shot('r3p-1920-quick-mask-options')
    const qStored = await PL.page.evaluate(() => JSON.stringify(window.__storage['filmSuite.image.quickMaskOptions']))
    await PL.page.click(q('[data-testid="fw-qm-reset"]')); await PL.page.click(q('[data-testid="fw-qm-done"]')); await PL.page.waitForTimeout(80)
    const qr = await tintPx(50, 350); await key('q')
    const near = (rgb, want) => rgb.split(',').every((v, i) => Math.abs(Number(v) - want[i]) <= 2)
    PL.step(qi.mode === 'quick' && near(qi.rgb, [0, 200, 80]) && Math.abs(qi.a - 179) <= 2 && qo.a === 0 && /"colour":"green"/.test(qStored) && /"opacity":70/.test(qStored) && qr.rgb === '255,40,40' && qr.a === 128,
      'P10 Quick mask options (double-click): colour on the selected areas, green at 70 % (' + qi.rgb + '/' + qi.a + '), kept in plugin storage; Reset returns to red 50 % over the masked areas ' + JSON.stringify({ qo, qr, qStored }))
    // 11. Brush opacity and Alt+right-drag size / hardness.
    await key('Control+Shift+A'); await key('b'); await fillNum('fw-brush-size', 20); await fillNum('fw-brush-hard', 100); await fillNum('fw-brush-opacity', 50)
    await PL.page.mouse.click(...at(100, 300)); await PL.page.waitForTimeout(100); const bo = await sel()
    await fillNum('fw-brush-opacity', 100); await fillNum('fw-brush-hard', 50)
    PL.step(bo.soft > 280 && bo.soft < 340 && Math.abs(bo.sum / bo.soft - 127.5) <= 1, 'P11 brush opacity 50 % paints half-selected pixels (' + bo.soft + ' px at ' + (bo.sum / bo.soft).toFixed(1) + ' of 255)')
    await PL.page.mouse.move(...at(300, 300)); await PL.page.keyboard.down('Alt'); await PL.page.mouse.down({ button: 'right' })
    await PL.page.mouse.move(G.x + 300 * G.s + 20, G.y + 300 * G.s - 10, { steps: 4 }); await PL.page.waitForTimeout(80)
    await PL.shot('r3p-1920-brush-size-drag')
    await PL.page.mouse.move(G.x + 300 * G.s + 40, G.y + 300 * G.s - 20, { steps: 4 }); await PL.page.mouse.up({ button: 'right' }); await PL.page.keyboard.up('Alt'); await PL.page.waitForTimeout(150)
    const bsz = [await PL.page.inputValue(q('[data-testid="fw-brush-size"] input')), await PL.page.inputValue(q('[data-testid="fw-brush-hard"] input'))]
    const noMenu = !(await PL.page.$(q('[data-testid="fw-menu"]')))
    PL.step(bsz[0] === '100' && bsz[1] === '60' && noMenu, 'P11 Alt+right-drag: right 40 px = size 20 → 100 px, up 20 px = hardness 50 → 60 %; no menu opens ' + JSON.stringify(bsz))
    await fillNum('fw-brush-size', 40); await fillNum('fw-brush-hard', 100)
    // 12. Magic wand (Shift+W): tolerance, contiguous, anti-alias.
    await key('Control+Shift+A'); await key('w'); await key('Shift+W'); await PL.page.waitForTimeout(80)
    const wbar = await PL.page.evaluate(s => ({ kind: (document.querySelector(s + '[data-testid="fw-obj-kind"] [aria-pressed="true"]') || {}).textContent, tol: document.querySelector(s + '[data-testid="fw-wand-tol"] input').value, tool: document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.tool }), IM)
    await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForTimeout(150); const w1 = await sel()
    await PL.shot('r3p-1920-magic-wand')
    await PL.page.click(q('[data-testid="fw-wand-contig"]')); await key('Control+Shift+A'); await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForTimeout(150); const w2 = await sel()
    await PL.page.click(q('[data-testid="fw-wand-contig"]')); await fillNum('fw-wand-tol', 255); await key('Control+Shift+A'); await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForTimeout(150); const w3 = await sel()
    await fillNum('fw-wand-tol', 32); await key('Control+Shift+A'); await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForTimeout(150); const w1b = await sel()
    PL.step(wbar.kind === 'Magic wand' && wbar.tol === '32' && wbar.tool === 'wand' && Math.abs(w1.area - disc) / disc < 0.02 && Math.abs(w2.area - (disc + 1600)) / (disc + 1600) < 0.02 && w3.area === 240000 && w1.soft > 0,
      'P12 Magic wand: a click on the red disc selects it (' + w1.area + ' ≈ ' + Math.round(disc) + ', anti-aliased edge ' + w1.soft + ' px); Contiguous off adds the separate red square (' + w2.area + '); tolerance 255 selects everything ' + JSON.stringify(wbar))
    await drag([300, 200], [330, 200]); const w4 = await sel()
    PL.step(w1b.area === w1.area && w4.box[2] - w1b.box[2] === 30 && w4.area === w1b.area, 'P12 dragging inside a wand selection moves it like the marquee (+30 px)')
    await key('Shift+W')
    // 13. Attached parts: a click result keeps a stem that the backend cut off (subject mask, cached).
    await PL.page.evaluate(() => { const M = window.__fake.mask; M.subject = 'stem'; M.attach = []; M.mode = 'ok' })
    await key('Control+Shift+A'); await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForSelector(q('[data-testid="fw-obj-wait"]'), { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(150)
    const at1 = await sel(); const ac = await PL.page.evaluate(() => window.__fake.mask.attach.map(b => b.mode + '/' + b.purpose))
    const stemOn = await tintPx(300, 90)
    await PL.page.click(q('[data-testid="fw-dock-tab-layers"]')); await PL.page.waitForTimeout(80); const infoA = await PL.page.textContent(q('[data-testid="fw-object-last"]')).catch(() => ''); await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')) /* w4-image: back to Properties */
    await PL.page.click(q('[data-testid="fw-obj-attach"]')); await key('Control+Shift+A'); await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForSelector(q('[data-testid="fw-obj-wait"]'), { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(150)
    const at2 = await sel(); const ac2 = await PL.page.evaluate(() => window.__fake.mask.attach.length)
    await PL.page.click(q('[data-testid="fw-obj-attach"]')); await PL.page.evaluate(() => { window.__fake.mask.subject = null })
    PL.step(ac.join() === 'background/attach' && at1.area - at2.area >= 360 && at1.area - at2.area <= 440 && stemOn.a === 0 && Math.abs(at2.area - disc) / disc < 0.02 && ac2 === 1 && /attached parts \+/.test(infoA),
      'P13 Attached parts (default on): the object click keeps the 20 × 20 px stem that touches it (+' + (at1.area - at2.area) + ' px, one subject job), Info says so; off = the bare object (' + at2.area + ') ' + JSON.stringify({ ac, infoA }))
    await key('m')
    // 14. Layers: the Original row says "Original" and the size; the hash lives only in Info.
    await PL.page.click(q('[data-testid="fw-dock-tab-layers"]')); await PL.page.waitForTimeout(80)
    const lay = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fw-layer-original"]').textContent, IM)
    PL.step(lay === 'Original600 × 400 · locked' && !/[0-9a-f]{8}/.test(lay), 'P14 the Original layer row reads "Original · 600 × 400 · locked" without the hash ' + JSON.stringify(lay))
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')); await PL.page.waitForTimeout(60) // w4-image: back to Properties
    // 15. Edit has no Generate. WP3 C7: no dead Fill; Edit's one primary action is Save mask (live when something is selected).
    const foot = await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fw-edit-export"]'); return { gen: Boolean(document.querySelector(s + '[data-testid="fim-generate"]')), fill: Boolean(document.querySelector(s + '[data-testid="fw-edit-fill"]')), exp: f ? f.textContent : null, primary: document.querySelectorAll(s + '.fw-insp-f .fw-btn-primary').length, next: /next update/i.test(document.querySelector(s + '.fw-insp-f').textContent) } }, IM)
    await PL.shot('r3p-1920-edit-footer')
    await PL.page.click(q('[data-ws="generate"]')); await PL.page.waitForTimeout(150)
    const genBack = Boolean(await PL.page.$(q('[data-testid="fim-generate"]')))
    await PL.page.click(q('[data-ws="edit"]')); await PL.page.click(q('[data-testid="fw-emode-masks"]')).catch(() => {}); await PL.page.waitForTimeout(200)
    PL.step(!foot.gen && !foot.fill && foot.exp === 'Save mask' && foot.primary === 1 && !foot.next && genBack, 'P15 Edit shows no Generate; its primary button is Save mask, no dead Fill; Generate is back in Generate ' + JSON.stringify(foot))
    // 16. Saved selections persist per picture (sha256) across a reload.
    await z100(); await key('Control+Shift+A'); await drag([150, 120], [330, 260])
    const keepA = await sel()
    await PL.page.fill(q('input[aria-label="Selection name"]'), 'Apple'); await PL.page.click(q('[data-testid="fw-saved-save"]')); await PL.page.waitForTimeout(300)
    const stored = await PL.page.evaluate(h => { const all = window.__storage['filmSuite.image.savedSelections'] || {}; const e = all[h]; return e ? { names: e.items.map(i => i.name), w: e.w, h: e.h, chars: JSON.stringify(all).length } : null }, sha)
    await PL.install('full')
    await PL.page.evaluate(d => { window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: d } }, b64)
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey'); await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await PL.page.click(q('[data-ws="edit"]')); await PL.page.click(q('[data-testid="fw-emode-masks"]')).catch(() => {}); await PL.page.waitForSelector(q('[data-testid="fw-saved-row"]'), { timeout: 6000 }).catch(() => {})
    const rowsAfter = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-saved-row"]')].map(r => r.textContent), IM)
    await PL.page.click(q('[data-testid="fw-saved-load"]')).catch(() => {}); await PL.page.waitForTimeout(100); const loaded = await sel()
    PL.step(stored && stored.names.join() === 'Apple' && stored.w === 600 && stored.chars < 3000000 && rowsAfter.length === 1 && /^Apple/.test(rowsAfter[0]) && loaded.area === keepA.area && loaded.sum === keepA.sum,
      'P16 saved selections persist per picture: "Apple" is in plugin storage under the Original\u2019s sha256 and comes back after a reload with the same ' + loaded.area + ' px ' + JSON.stringify({ stored, rowsAfter }))
    await PL.page.click(q('[data-testid="fw-saved-delete"]')).catch(() => {}); await PL.page.waitForTimeout(200)
    const gone = await PL.page.evaluate(h => !((window.__storage['filmSuite.image.savedSelections'] || {})[h]), sha)
    PL.step(gone, 'P16 deleting the last saved selection removes the picture from plugin storage')
    // 17. Every overlay of this pass stays inside the module and shows no clipped text (1600 too).
    await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1600, height: 1000 }); await PL.page.waitForTimeout(250); await regeo(); await z100()
    await key('m'); await key('Control+Shift+A'); await drag([250, 150], [350, 250])
    const fits = {}
    const measure = async name => { fits[name] = await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fim"]').getBoundingClientRect(); const els = [...document.querySelectorAll(s + '[data-testid="fw-menu"], ' + s + '[data-testid="fw-modify"], ' + s + '[data-testid="fw-qm-options"], ' + s + '[data-testid="fim-controls"]')]; return els.map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid, inside: r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1, clipped: [...e.querySelectorAll('button span, .fw-lbl, .fw-dlg-t, .fw-check span')].filter(x => x.getClientRects().length && x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.slice(0, 24) + ' ' + x.scrollWidth + '>' + x.clientWidth) } }) }, IM) }
    await menuAt(340, 240); await measure('menu'); await PL.page.keyboard.press('Escape')
    await PL.page.click(q('[data-testid="fw-sel-feather"]')); await measure('feather'); await PL.page.keyboard.press('Escape')
    await PL.page.dblclick(q('[data-testid="fw-rail-quick"]')); await measure('quick'); await PL.page.click(q('[data-testid="fw-qm-done"]')); await key('q')
    await key('Control+Alt+r'); await PL.page.waitForTimeout(200); await measure('select-and-mask'); await PL.shot('r3p-1600-select-and-mask')
    const seg = await PL.page.evaluate(s => { const clip = e => e.scrollWidth > e.clientWidth + 1; const out = []
      for (const b of document.querySelectorAll(s + '[data-testid="fw-sm-output"] button, ' + s + '[data-testid="fim-insp-tabs"] [role=tab], ' + s + '[data-testid="fw-tool-options"] .fw-lbl')) { if (!b.getClientRects().length) continue; const r = b.getBoundingClientRect(); const p = b.closest('.fw-seg, .fw-tabs, .fw-topt'); const pr = p ? p.getBoundingClientRect() : r; if (clip(b) || r.right > pr.right + 1) out.push(b.textContent + ' ' + Math.round(b.scrollWidth) + '>' + Math.round(b.clientWidth)) }
      const sec = document.querySelector(s + '[data-testid="fw-sm-out"]'); const sr = sec ? sec.getBoundingClientRect() : null
      for (const b of document.querySelectorAll(s + '[data-testid="fw-sm-output"] button')) { const r = b.getBoundingClientRect(); if (sr && r.right > sr.right - 8) out.push('segment past its section: ' + b.textContent + ' ' + Math.round(r.right) + '>' + Math.round(sr.right - 8)) }
      const x = document.querySelector(s + '[data-testid="fim-insp-collapse"]'); /* w4-image: the tab row is the inspector's */ const xr = x ? x.getBoundingClientRect() : null
      for (const t of document.querySelectorAll(s + '[data-testid="fim-insp-tabs"] [role=tab]')) { const r = t.getBoundingClientRect(); if (xr && r.right > xr.left) out.push('tab under the close button: ' + t.textContent) }
      const lbl = [...document.querySelectorAll(s + '[data-testid="fw-tool-options"] .fw-topt')].map(t => { const l = t.querySelector('.fw-lbl'), n = t.querySelector('.fw-num'); return l && n ? Math.round(n.getBoundingClientRect().left - l.getBoundingClientRect().right) : 99 })
      return { out, gaps: lbl } }, IM)
    await key('Escape')
    PL.step(seg.out.length === 0 && seg.gaps.every(g => g >= 4), 'Review: at 1600 in Select and Mask no Output segment, inspector tab or options-bar label is cut off, and every options-bar label keeps ≥ 4 px to its field ' + JSON.stringify(seg))
    await key('m'); await measure('selection')
    const bad = Object.entries(fits).flatMap(([k, list]) => list.filter(x => !x.inside || x.clipped.length).map(x => k + ':' + x.id + JSON.stringify(x.clipped)))
    PL.step(bad.length === 0, 'P17 at 1600: the menu, the dialogs and the Select and Mask panel stay inside the module with no clipped text ' + JSON.stringify(bad))
    // Review (cold design review of the 1920 shots, each finding measured):
    const rv = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const why = q('[data-testid="fw-edit-why"]'); const hist = q('[data-testid="fw-sel-history"]') || q('[data-testid="fw-layers"]'); return { whyClip: why ? why.scrollWidth > why.clientWidth + 1 : null, whyText: why ? why.textContent : '', dockScroll: hist ? getComputedStyle(hist).overflowY : '' } }, IM)
    // WP3 T7: the Edit footer note ("Fill … arrive with the next update") is gone; nothing in the footer can be cut off.
    PL.step(rv.whyClip !== true && !/next update/i.test(rv.whyText), 'Review: the Edit footer line is not cut off ' + JSON.stringify(rv))
    await key('Control+Shift+A'); await drag([250, 150], [350, 250]); await PL.page.click(q('[data-testid="fw-sel-feather"]')); await fillNum('fw-modify-px', 10); await PL.page.waitForTimeout(100)
    const modLbl = await PL.page.textContent(q('[data-testid="fw-modify-area"]')); await PL.page.keyboard.press('Escape')
    PL.step(/^≈ [\d,]+ px selected$/.test(modLbl), 'Review: the number in a Modify dialog says what it is ("≈ … px selected") ' + JSON.stringify(modLbl))
    await PL.page.click(q('[data-testid="fw-sel-transform"]')); await PL.page.waitForTimeout(100)
    const xfb = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { ok: (q('[data-testid="fw-xf-ok"]') || {}).textContent, cancel: (q('[data-testid="fw-xf-cancel"]') || {}).textContent, units: [...q('[data-testid="fw-tool-options"]').querySelectorAll('.fw-lbl')].map(l => l.textContent).join('|'), line: q('[data-testid="fw-sel-area"]').textContent } }, IM)
    await key('Escape')
    PL.step(xfb.ok === 'Apply' && xfb.cancel === 'Cancel' && /W %/.test(xfb.units) && /Angle °/.test(xfb.units), 'Review: Transform has labelled Cancel / Apply buttons and units on W % / H % / Angle ° ' + JSON.stringify(xfb))
    await key('Control+Alt+r'); await PL.page.waitForTimeout(200)
    const smr = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { pressed: [...document.querySelectorAll(s + '.fw-rail .fw-tool[aria-pressed="true"]')].map(b => b.dataset.tool), locked: q('[data-testid="fw-rail"]').dataset.locked, barOpacity: Boolean(q('[data-testid="fw-tool-options"] [data-testid="fw-brush-opacity"]')), labels: [...q('[data-testid="fim-controls"]').querySelectorAll('.fw-prow > .fw-lbl')].map(l => l.textContent).join('|') } }, IM)
    await key('Escape')
    PL.step(smr.pressed.length === 0 && smr.locked === 'true' && !smr.barOpacity && /Radius · px/.test(smr.labels) && /Contrast · %/.test(smr.labels) && /Opacity · %/.test(smr.labels), 'Review: in Select and Mask the rail shows no other tool as active (locked), the brush has no opacity (Photoshop), every value names its unit ' + JSON.stringify(smr))
    await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await PL.page.waitForTimeout(200)
    await key('Control+Shift+A')
  }
