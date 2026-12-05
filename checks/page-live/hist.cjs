'use strict'
// Film Suite page-live section HIST (lane history): the History survives a restart (H1). Runs inside
// R3 on its synthetic 600 x 400 picture (red disc on #777 grey). A restart is a fresh page with the
// same plugin storage (PL.install), the picture generated again (same bytes, same sha256).
module.exports = PL => async ({ IM, sha, b64 }) => {
  const q = s => IM + s
  const P = PL.page
  // Lane img-persist: the History is kept with the scope by the backend (the harness's /image/edits fake,
  // which survives a restart); HK names the picture whose kept entry the checks read and damage.
  const HK = sha
  await P.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await P.waitForTimeout(200)
  const focus = () => P.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focus(); await P.keyboard.press(k); await P.waitForTimeout(150) }
  // A conflict (the pane published a newer revision between read and send) applies nothing: send again with the new revision.
  const agent = async (action, payload = {}) => { for (let i = 0; ; i++) { const a = await agent1(action, payload); if (!a || a.reason_code !== 'image_state_conflict' || i === 3) return a; await P.waitForTimeout(400) } }
  const agent1 = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const rowsDom = () => P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), IM)
  // The bridge state has caught up with the History list (same current row and length).
  const settle = async () => {
    await P.waitForFunction(s => { const rows = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')], at = rows.findIndex(r => r.getAttribute('aria-current') === 'true'), h = ((window.__fake.bridge.state || {}).develop || {}).history
      return h && h.at === at && h.first + h.steps.length === rows.length }, IM, { timeout: 6000 }).catch(() => {})
    await P.waitForTimeout(150)
  }
  // The stored History matches the list: its rows are the newest rows of the list and its position is the current row.
  const saved = async () => { await settle(); await P.waitForTimeout(600)
    await P.waitForFunction(([s, k]) => { const e = (window.__keptEntry(k) || {}).history, rows = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')], at = rows.findIndex(r => r.getAttribute('aria-current') === 'true')
      if (!e || !Array.isArray(e.rows)) return false; const off = rows.length - e.rows.length
      return off >= 0 && off + e.at === at && e.rows.every((r, i) => r[0] === rows[off + i].textContent) }, [IM, HK], { timeout: 6000 }).catch(() => {}) }
  const px = (x, y) => P.evaluate(([s, x, y]) => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); if (!dev || !dev.width || dev.dataset.on !== 'true') return null
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); return [...g.getImageData(x, y, 1, 1).data.slice(0, 3)] }, [IM, x, y])
  // Everything the picture document holds, as the artist and the agent see it.
  const snap = async () => {
    await P.click(q('[data-testid="fw-emode-masks"]')).catch(() => {}); await P.waitForTimeout(120)
    const s = await P.evaluate(s => { const d = (window.__fake.bridge.state || {}).develop || {}, a = document.querySelector(s + '[data-testid="fw-sel-area"]')
      return { light: d.light, color: d.color, effects: d.effects, crop: d.crop || null, masks: (d.masks || []).map(m => m.components.map(c => c.kind).join()), at: d.history ? d.history.at : -1,
        agentRows: d.history ? d.history.steps.map(x => x.label) : [], area: a ? a.dataset.area : null, sum: a ? a.dataset.sum : null, soft: a ? a.dataset.soft : null } }, IM)
    await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {}); await P.waitForTimeout(250)
    return { ...s, rows: await rowsDom(), p1: await px(150, 50), p2: await px(300, 200) }
  }
  const same = (a, b) => JSON.stringify({ ...a, saved: 0 }) === JSON.stringify({ ...b, saved: 0 })
  const reopen = async () => {
    await PL.install('full')
    await P.evaluate(data => { window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: data } }, b64)
    await P.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await P.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
    await P.click(q('[data-testid="fim-generate"]'))
    await P.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await P.click(q('[data-ws="edit"]')); await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
    await P.waitForFunction(([s, h]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha === h }, [IM, sha], { timeout: 6000 }).catch(() => {})
    await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */; await P.waitForTimeout(200)
  }
  const waitRows = n => P.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length === n, [IM, n], { timeout: 6000 }).catch(() => {})
  const geo = () => P.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  const drag = async (from, to, steps = 8) => { const G = await geo(); const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]; await P.mouse.move(...at(...from)); await P.mouse.down(); await P.mouse.move(...at(...to), { steps }); await P.mouse.up(); await P.waitForTimeout(80) }
  const tool = async id => { await P.click(q(`.fw-tool[data-tool="${id}"]`)); await P.waitForTimeout(80) }
  const stored = () => P.evaluate(k => { const d = window.__keptEntry(k), e = d && d.history; return e ? { rows: e.rows.length, at: e.at, masks: e.masks.length, chars: JSON.stringify(e).length, labels: e.rows.map(r => r[0]), doc: JSON.stringify(d).length } : null }, HK)

  await P.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */; await P.waitForTimeout(200)
  await settle(); await P.waitForTimeout(700)
  const base = (await rowsDom()).length
  // ---- H1: a History of every kind of row, the position inside it, then a restart ----
  await agent('set_develop', { light: { exposure: 0.5 } }); await settle()
  await P.click(q('[data-testid="fw-emode-masks"]')); await tool('rect'); await drag([100, 90], [320, 260])
  await key('Shift+F6'); await P.waitForSelector(q('[data-testid="fw-modify"]'), { timeout: 3000 }).catch(() => {})
  await P.fill(q('[data-testid="fw-modify-px"] input'), '8'); await P.waitForTimeout(100); await P.click(q('[data-testid="fw-modify-ok"]')); await settle()
  await agent('set_edit_crop', { crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }); await settle()
  await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [0.5, 0.5], rx: 0.2, ry: 0.2 }], local: { exposure: 0.5 } }] }); await settle()
  await agent('set_develop', { color: { temp: -30 } }); await settle()
  const top = await snap()
  await key('Control+z'); await key('Control+z'); await settle()
  const mid = await snap()
  await saved()
  const st1 = await stored()
  const tail = top.rows.slice(base).map(r => r.replace('*', '')).join('|')
  PL.step(tail === 'Light (Hermes)|Rectangle|Feather 8 px|Crop (Hermes)|Masks (Hermes)|Color (Hermes)' && Number(mid.soft) > 1000 && mid.crop && mid.masks.length === 0 && mid.rows[base + 3] === 'Crop (Hermes)*' && st1 && st1.rows === base + 6 && st1.at === base + 3,
    'HIST the History holds develop, selection (soft Feather), crop and mask rows; two Undos leave the position on "Crop" and the History is stored with that position ' + JSON.stringify({ tail, at: mid.at, soft: mid.soft, st1 }))
  await reopen(); await waitRows(top.rows.length); await settle()
  const back = await snap()
  await PL.shot('hist-1920-restored')
  PL.step(JSON.stringify(back.rows) === JSON.stringify(mid.rows) && JSON.stringify(back.agentRows) === JSON.stringify(mid.agentRows) && back.at === mid.at,
    'HIST after a restart the History lists the same rows, the undone tail stays greyed and the current row is "Crop" (agent state the same) ' + JSON.stringify({ rows: back.rows.slice(base), at: back.at }))
  PL.step(same(back, mid) && back.area === mid.area && back.sum === mid.sum && Number(back.soft) > 1000 && JSON.stringify(back.p1) === JSON.stringify(mid.p1) && JSON.stringify(back.p2) === JSON.stringify(mid.p2),
    'HIST after a restart the picture is in the same state: develop values, crop, the soft selection (area, sum) and the rendered pixels ' + JSON.stringify({ area: back.area, sum: back.sum, soft: back.soft, p1: back.p1, p2: back.p2, mid: { p1: mid.p1, p2: mid.p2 } }))
  await key('Control+Shift+z'); await key('Control+Shift+z'); await settle()
  const redo = await snap()
  await P.waitForTimeout(900); const u1 = await agent('edit_undo'); await settle(); await P.waitForTimeout(600); const u2 = await agent('edit_undo'); await settle()
  const undo = await snap()
  await P.waitForTimeout(600); await agent('edit_redo'); await settle(); await P.waitForTimeout(600); await agent('edit_redo'); await settle()
  PL.step(same(redo, top) && u1 && u1.ok && u2 && u2.ok && same(undo, mid),
    'HIST Undo and Redo behave after the restart as before it: Redo twice brings back the mask and Color rows exactly, the agent\'s edit_undo twice returns to the same "Crop" state ' + JSON.stringify({ u1: u1 && (u1.reason_code || u1.ok), u2: u2 && (u2.reason_code || u2.ok), redoAt: redo.at, topAt: top.at, undoAt: undo.at, temp: redo.color && redo.color.temp, masks: redo.masks }))
  // The agent's edits are kept the same way.
  await agent('set_develop', { effects: { vignette: -20 } }); await saved()
  const ag0 = await rowsDom()
  await reopen(); await waitRows(ag0.length); await settle()
  const ag1 = await snap()
  PL.step(ag1.rows[ag1.rows.length - 1] === 'Effects (Hermes)*' && ag1.rows.length === top.rows.length + 1 && ag1.effects && ag1.effects.vignette === -20,
    'HIST an agent edit is in the History after a restart too ("Effects (Hermes)", Vignette -20) ' + JSON.stringify({ last: ag1.rows.slice(-2), n: ag1.rows.length }))

  // ---- The History maximum (60 steps + the opened picture) holds for the stored History ----
  for (let k = 11; k <= 80; k++) { await P.fill(q('[data-testid="fw-dev-exposure"] input'), (k / 100).toFixed(2)); await P.keyboard.press('Tab'); await P.waitForTimeout(40) }
  await saved()
  const mx = await stored(), mxRows = await rowsDom()
  // Soft brush strokes next: every row holds a different soft selection (budget test after the restart).
  await P.evaluate(() => { window.__storage['filmSuite.image.selectionTools'] = { ...(window.__storage['filmSuite.image.selectionTools'] || {}), size: 60, hardness: 0, opacity: 100 } })
  await reopen(); await waitRows(61); await settle()
  const mx1 = await snap()
  await key('Control+z'); await settle()
  const mx2 = await snap()
  PL.step(mxRows.length === 61 && mx && mx.rows === 61 && mx.at === 60 && mx1.rows.length === 61 && mx1.light.exposure === 0.8 && mx2.light.exposure === 0.79 && mx2.rows[59] === 'Exposure*',
    'HIST the stored History keeps the History maximum (61 rows = 60 steps + start); after a restart the newest 61 rows are back and Undo goes 0.80 -> 0.79 ' + JSON.stringify({ dom: mxRows.length, mx, after: mx1.rows.length, e1: mx1.light.exposure, e2: mx2.light.exposure }))
  await key('Control+Shift+z'); await settle()

  // ---- Byte budget: 250,000 characters per picture; the oldest rows go first, the position stays ----
  await P.click(q('[data-testid="fw-emode-masks"]')); await tool('brush')
  for (let i = 0; i < 30; i++) { const x = 40 + (i * 97) % 500, y = 40 + (i * 61) % 300; await drag([x, y], [x + 40, y + 25], 6) }
  await saved()
  const bg = await stored(), bgDom = await snap()
  await reopen(); await waitRows(bg ? bg.rows : -1); await settle()
  const bg1 = await snap()
  await key('Control+z'); await settle()
  const bg2 = await snap()
  await key('Control+Shift+z'); await settle()
  PL.step(bg && bg.chars <= 250000 && bg.chars > 150000 && bg.doc > bg.chars && bg.doc <= 524288 && bg.rows < 61 && bg.at === bg.rows - 1 && bg.labels[bg.rows - 1] === 'Brush' && bg1.rows.length === bg.rows && bg1.rows[bg.rows - 1] === 'Brush*' && bg1.area === bgDom.area && bg1.sum === bgDom.sum && bg2.sum !== bg1.sum && bg2.rows[bg.rows - 2].endsWith('*'),
    'HIST byte budget: 30 soft brush selections exceed 250,000 characters, so the oldest rows are left out (' + (bg ? bg.rows : '?') + ' of 61 kept, ' + (bg ? bg.chars : '?') + ' chars); after a restart the current selection is exact and Undo steps back ' + JSON.stringify({ bg, area: [bgDom.area, bg1.area], sum: [bgDom.sum, bg1.sum, bg2.sum] }))

  // ---- Failure safety: a damaged or oversized History is ignored; the saved develop state opens ----
  const had1 = await P.evaluate(k => { const e = (window.__keptEntry(k) || {}).history; if (!e) return false; e.rows[0][0] = 'tampered'; return true }, HK)
  await reopen(); await P.waitForTimeout(800); await settle()
  const bad1 = await snap(), gone1 = await P.evaluate(k => !(window.__keptEntry(k) || {}).history, HK)
  await agent('set_develop', { light: { exposure: 0.6 } }); await saved()
  const had2 = await P.evaluate(k => { const e = (window.__keptEntry(k) || {}).history; if (!e) return false; e.masks.push('A'.repeat(260000)); return true }, HK)
  await reopen(); await P.waitForTimeout(800); await settle()
  const bad2 = await snap(), gone2 = await P.evaluate(k => !(window.__keptEntry(k) || {}).history, HK)
  PL.step(had1 && had2 && JSON.stringify(bad1.rows) === '["Open picture*"]' && bad1.light.exposure === 0.8 && gone1 && JSON.stringify(bad2.rows) === '["Open picture*"]' && bad2.light.exposure === 0.6 && gone2 && bad2.p1 && bad2.p1[0] > 119,
    'HIST a damaged History (sum mismatch) and an oversized one are ignored and removed; the picture opens with its saved develop state and a fresh History ' + JSON.stringify({ had1, had2, bad1: [bad1.rows, bad1.light.exposure, gone1], bad2: [bad2.rows, bad2.light.exposure, gone2, bad2.p1] }))

  // ---- Item 2: selective copy (Copy…): group checkboxes like presets, remembered; Paste overwrites only those ----
  const T = { timeout: 3000 }
  const ui = () => P.evaluate(s => { const d = (window.__fake.bridge.state || {}).develop || {}, p = document.querySelector(s + '[data-testid="fw-dev-copy-groups"]'), clip = (window.__storage || {})['filmSuite.image.developClipboard']
    return { open: Boolean(p), checked: p ? [...p.querySelectorAll('input[type=checkbox]')].filter(i => i.checked).map(i => i.dataset.group) : null, labels: p ? [...p.querySelectorAll('.fw-check span')].map(x => x.textContent).join() : null,
      clip: clip ? Object.keys(clip.groups) : null, st: d.presets ? d.presets.clipboard || null : null, kept: (window.__storage || {})['filmSuite.image.developCopyGroups'] || null,
      exp: d.light && d.light.exposure, temp: d.color && d.color.temp, vig: d.effects && d.effects.vignette } }, IM)
  const clipOf = () => P.evaluate(() => { const c = (window.__storage || {})['filmSuite.image.developClipboard']; return c ? JSON.stringify({ groups: c.groups, off: c.off }) : null })
  await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
  await agent('set_develop', { light: { exposure: 0.5 }, color: { temp: 30 }, effects: { vignette: -20 } }); await settle()
  await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-presets-sec"]'); if (e) e.scrollIntoView({ block: 'center' }) }, IM)
  await P.click(q('[data-testid="fw-dev-copysel"]'), T).catch(() => {}); await P.waitForTimeout(150)
  const sc0 = await ui()
  await P.click(q('[data-testid="fw-dev-copy-none"]'), T).catch(() => {})
  for (const g of ['light', 'effects']) await P.click(q(`[data-testid="fw-dev-copy-groups"] input[data-group="${g}"]`), T).catch(() => {})
  await P.waitForTimeout(100)
  const sc1 = await ui()
  await PL.shot('hist-1920-copy-groups')
  const geo2 = await P.evaluate(s => { const p = document.querySelector(s + '[data-testid="fw-dev-copy-groups"]'), ins = document.querySelector(s + '[data-testid="fim-controls"]'); if (!p) return null
    const r = p.getBoundingClientRect(), ir = ins.getBoundingClientRect(), rows = [...p.querySelectorAll('.fw-check')].map(e => e.getBoundingClientRect()), btns = [...p.querySelectorAll('.fw-btn')].map(e => e.getBoundingClientRect())
    const row = document.querySelector(s + '[data-testid="fw-dev-copy"]').parentElement, rb = row.getBoundingClientRect()
    const spans = [...p.querySelectorAll('.fw-check span, .fw-btn-t'), ...row.querySelectorAll('.fw-btn-t')]
    return { box: [Math.round(r.left), Math.round(r.right), Math.round(ir.left), Math.round(ir.right)], inside: r.left >= ir.left && r.right <= ir.right, minRow: Math.min(...rows.map(x => x.height)), minBtn: Math.min(...btns.map(x => x.height)), font: Math.min(...spans.map(e => parseFloat(getComputedStyle(e).fontSize))),
      clipped: spans.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent), radius: getComputedStyle(p).borderTopLeftRadius,
      rowBtns: [...row.querySelectorAll('.fw-btn')].map(e => { const b = e.getBoundingClientRect(); return [e.getAttribute('aria-label') || e.textContent, Math.round(b.width), Math.round(b.height), b.right <= rb.right + 0.5] }),
      changedW: [...p.querySelectorAll('.fw-check')].map(e => e.dataset.changed + ':' + getComputedStyle(e).fontWeight).join() } }, IM)
  await P.click(q('[data-testid="fw-dev-copy-go"]'), T).catch(() => {})
  await P.waitForFunction(() => { const p = ((window.__fake.bridge.state || {}).develop || {}).presets; return p && p.clipboard && p.clipboard.join() === 'light,effects' }, null, T).catch(() => {})
  const sc2 = await ui(), uiClip = await clipOf()
  PL.step(sc0.open && JSON.stringify(sc0.checked) === '["light","color","mixer","grading","curve","detail","effects"]' && sc0.labels === 'Light,Color,Color Mixer,Grading,Tone Curve,Detail,Effects' && JSON.stringify(sc1.checked) === '["light","effects"]' &&
    !sc2.open && JSON.stringify(sc2.clip) === '["light","effects"]' && JSON.stringify(sc2.st) === '["light","effects"]' && JSON.stringify(sc2.kept) === '["light","effects"]',
    'COPY… opens the group list (the preset groups, all checked the first time); None + Light + Effects, Copy puts only those on the clipboard (state.develop.presets.clipboard) and remembers the choice ' + JSON.stringify({ sc0, sc1: sc1.checked, sc2 }))
  PL.step(geo2 && geo2.inside && geo2.minRow >= 24 && geo2.minBtn >= 24 && geo2.font >= __typeFloor && geo2.clipped.length === 0 && ['2px', '3px', '4px'].includes(geo2.radius) && geo2.changedW === 'true:600,true:600,false:400,false:400,false:400,false:400,true:600' && geo2.rowBtns.length === 3 && geo2.rowBtns.every(b => b[2] >= 24 && b[3]) && geo2.rowBtns[1][0] === 'Copy…' && geo2.rowBtns[1][1] === 24,
    'COPY… (24 px chevron beside Copy) and its list: inside the inspector, rows and buttons >= 24 px, text >= 12 px, nothing clipped, control radius 2-4 px; changed groups (Light, Effects, Color) read semibold ' + JSON.stringify(geo2))
  // Paste overwrites only the copied groups (today's semantics), one row.
  await agent('reset_develop'); await settle(); await agent('set_develop', { color: { temp: -50 } }); await settle()
  await key('Control+Shift+v'); await settle()
  const sc3 = await ui(), r3 = (await rowsDom()).slice(-1)
  PL.step(sc3.exp === 0.5 && sc3.vig === -20 && sc3.temp === -50 && JSON.stringify(r3) === '["Paste Settings*"]',
    'COPY… then Ctrl+Shift+V pastes Light and Effects (Exposure 0.5, Vignette -20) and leaves Color (Temp -50); one "Paste Settings" row ' + JSON.stringify({ sc3, r3 }))
  // The choice is remembered: Copy… opens with Light + Effects; Esc closes; Ctrl+Alt+Shift+C copies it; Ctrl+Shift+C stays the full copy.
  await P.click(q('[data-testid="fw-dev-copysel"]'), T).catch(() => {}); await P.waitForTimeout(120)
  const sc4 = await ui()
  await P.focus(q('[data-testid="fw-dev-copy-groups"] input[data-group="light"]')).catch(() => {}); await P.keyboard.press('Escape'); await P.waitForTimeout(120)
  const sc5 = await ui()
  await key('Control+Shift+c'); await P.waitForTimeout(200)
  const sc6 = await ui()
  await key('Control+Alt+Shift+c'); await P.waitForTimeout(200)
  const sc7 = await ui()
  PL.step(JSON.stringify(sc4.checked) === '["light","effects"]' && !sc5.open && sc6.clip && sc6.clip.length === 7 && JSON.stringify(sc7.clip) === '["light","effects"]',
    'COPY… remembers Light + Effects; Esc closes the list; Ctrl+Shift+C stays the full copy (7 groups); Ctrl+Alt+Shift+C copies the remembered choice ' + JSON.stringify({ sc4: sc4.checked, sc5: sc5.open, sc6: sc6.clip, sc7: sc7.clip }))
  // The agent: copy with groups gives the same clipboard as the panel, and is remembered the same way.
  await agent('set_develop', { light: { exposure: 0.5 }, color: { temp: 30 }, effects: { vignette: -20 } }); await settle()
  await P.click(q('[data-testid="fw-dev-copysel"]'), T).catch(() => {}); await P.click(q('[data-testid="fw-dev-copy-none"]'), T).catch(() => {})
  for (const g of ['light', 'effects']) await P.click(q(`[data-testid="fw-dev-copy-groups"] input[data-group="${g}"]`), T).catch(() => {})
  await P.click(q('[data-testid="fw-dev-copy-go"]'), T).catch(() => {}); await P.waitForTimeout(200)
  const uiClip2 = await clipOf()
  await agent('set_develop', { grading: { blending: 50 } }); await P.waitForTimeout(700)
  const ac1 = await agent('set_develop_preset', { op: 'copy', groups: ['effects', 'light'] }); await P.waitForTimeout(300)
  const agClip = await clipOf(), sc8 = await ui()
  const ac2 = await agent('set_develop_preset', { op: 'copy', groups: ['color'] }); await P.waitForTimeout(300)
  await agent('reset_develop'); await settle()
  const ac3 = await agent('set_develop_preset', { op: 'paste' }); await settle()
  const sc9 = await ui()
  PL.step(ac1 && ac1.ok && JSON.stringify(ac1.applied.groups) === '["light","effects"]' && agClip === uiClip2 && JSON.stringify(sc8.kept) === '["light","effects"]' && ac2 && ac2.ok && ac3 && ac3.ok && ac3.applied.changed === true && JSON.stringify(ac3.applied.groups) === '["color"]' && sc9.temp === 30 && sc9.exp === 0 && sc9.vig === 0,
    'COPY… agent: set_develop_preset copy {groups} gives the same clipboard as the panel (byte-equal), paste then sets only Color (Temp 30) ' + JSON.stringify({ ac1: ac1 && ac1.applied, same: agClip === uiClip2, ac3: ac3 && ac3.applied, sc9 }))
  void uiClip
  await agent('reset_develop'); await settle()

  // ---- Item 3: preset hover preview: the picture shows the preset while its name is hovered; leaving restores exactly ----
  const pxAll = () => P.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'), on = dev && dev.dataset.on === 'true' && getComputedStyle(dev).visibility === 'visible'
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(on ? dev : document.querySelector(s + '[data-testid="fw-edit-img"]'), 0, 0, 600, 400)
    const at = (x, y) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]; return { on, grey: at(150, 50), disc: at(300, 200), corner: at(30, 370) } }, IM)
  const stateOf = () => P.evaluate(() => { const d = (window.__fake.bridge.state || {}).develop || {}; const { histogram, ...rest } = d; void histogram; return JSON.stringify(rest) })
  const noPrev = s => { const o = JSON.parse(s); if (o.presets) delete o.presets.preview; return JSON.stringify(o) }
  const presetOpts = () => P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-dev-presets"] select option')].map(o => o.value), IM)
  // A warm preset (Color + Effects), then a picture with only Light changed.
  await agent('set_develop', { color: { temp: 60 }, effects: { vignette: -40 } }); await settle()
  await agent('set_develop_preset', { op: 'save', name: 'Hover warm' }); await P.waitForTimeout(300)
  await agent('reset_develop'); await settle()
  await agent('set_develop', { light: { exposure: 0.3 } }); await settle(); await P.waitForTimeout(400)
  const hv0 = { px: await pxAll(), st: await stateOf(), rows: await rowsDom() }
  await P.click(q('[data-testid="fw-dev-presets"] select'), T).catch(() => {}); await P.waitForTimeout(200)
  const opts = await presetOpts()
  await P.hover(q('[data-testid="fw-dev-presets"] select option[value="Hover warm"]'), T).catch(() => {}); await P.waitForTimeout(500)
  const hv1 = { px: await pxAll(), st: await stateOf(), rows: await rowsDom(), prev: await P.evaluate(() => (((window.__fake.bridge.state || {}).develop || {}).presets || {}).preview || null) }
  // The picture with the hovered preset, captured while the pointer is on the name (a vocabulary scan first would move focus).
  if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await P.screenshot({ path: PL.path.join(PL.SHOTS, 'hist-1920-preset-hover.png') }) }
  const hv1b = await pxAll()
  await P.hover(q('[data-testid="fw-dev-presets"] select option[value=""]'), T).catch(() => {}); await P.waitForTimeout(500)
  const hv2 = { px: await pxAll(), st: await stateOf(), rows: await rowsDom() }
  await P.keyboard.press('Escape'); await P.waitForTimeout(200)
  PL.step(opts.includes('Hover warm') && hv1.px.on && hv0.px.grey[0] === hv0.px.grey[2] && hv1.px.grey[0] - hv1.px.grey[2] > 15 && hv1.px.corner[0] < hv0.px.corner[0] - 10 && hv1.prev === 'Hover warm' && noPrev(hv1.st) === hv0.st && JSON.stringify(hv1.rows) === JSON.stringify(hv0.rows),
    'PREVIEW hovering "Hover warm" in the open preset list draws it on the picture (warmer grey, darker vignette corner) with no History row and no value change; the agent sees presets.preview ' + JSON.stringify({ hv0: hv0.px, hv1: hv1.px, prev: hv1.prev, rows: [hv0.rows.length, hv1.rows.length], diff: [...new Set([...Object.keys(JSON.parse(hv0.st)), ...Object.keys(JSON.parse(hv1.st))])].filter(k => JSON.stringify(JSON.parse(hv0.st)[k]) !== JSON.stringify(JSON.parse(noPrev(hv1.st))[k])).map(k => [k, JSON.stringify(JSON.parse(hv0.st)[k]).slice(0, 120), JSON.stringify(JSON.parse(noPrev(hv1.st))[k]).slice(0, 120)]) }))
  PL.step(JSON.stringify(hv1b) === JSON.stringify(hv1.px) && JSON.stringify(hv1.px) !== JSON.stringify(hv0.px) && JSON.stringify(hv2.px) === JSON.stringify(hv0.px) && hv2.st === hv0.st && JSON.stringify(hv2.rows) === JSON.stringify(hv0.rows),
    'PREVIEW leaving the name restores the previewed picture exactly: same pixels at 3 probes, identical develop state, same History ' + JSON.stringify({ hv0: hv0.px, hv2: hv2.px }))
  // The agent: preview / preview_end give the same pixels as the hover and leave nothing behind.
  const ap1 = await agent('set_develop_preset', { op: 'preview', name: 'Hover warm' }); await P.waitForTimeout(500)
  const hv3 = { px: await pxAll(), st: await stateOf(), rows: await rowsDom() }
  await PL.shot('hist-1920-preset-preview-agent')
  const ap2 = await agent('set_develop_preset', { op: 'preview_end' }); await P.waitForTimeout(500)
  const hv4 = { px: await pxAll(), st: await stateOf(), rows: await rowsDom() }
  const ap3 = await agent('set_develop_preset', { op: 'preview', name: 'Nope' })
  PL.step(ap1 && ap1.ok && JSON.stringify(hv3.px) === JSON.stringify(hv1.px) && JSON.stringify(hv3.rows) === JSON.stringify(hv0.rows) && ap2 && ap2.ok && JSON.stringify(hv4.px) === JSON.stringify(hv0.px) && hv4.st === hv0.st && ap3 && !ap3.ok && ap3.reason_code === 'image_preset_refused',
    'PREVIEW agent: preview draws exactly the hover pixels without a History row, preview_end restores the picture and state exactly, an unknown preset is refused ' + JSON.stringify({ hv3: hv3.px, hv4: hv4.px, ap3: ap3 && ap3.reason_code }))
  // A change while previewing ends the preview (the edit applies to the picture's own values).
  await agent('set_develop_preset', { op: 'preview', name: 'Hover warm' }); await P.waitForTimeout(400)
  const hv5a = await P.evaluate(() => ((((window.__fake.bridge.state || {}).develop || {}).presets || {}).preview) || null)
  await agent('set_develop', { light: { exposure: 0 } }); await settle(); await P.waitForTimeout(300)
  const hv5 = await P.evaluate(() => { const d = (window.__fake.bridge.state || {}).develop || {}; return { prev: (d.presets || {}).preview || null, temp: d.color.temp, neutral: d.neutral } })
  PL.step(hv5a === 'Hover warm' && hv5.prev === null && hv5.temp === 0 && hv5.neutral === true, 'PREVIEW an edit during a preview ends it: the picture keeps its own values (Temp 0, neutral) ' + JSON.stringify({ hv5a, hv5 }))
  await agent('set_develop_preset', { op: 'delete', name: 'Hover warm' }); await settle()

  // ---- Item 4: preset files: Export… (one or all) through the app's download, Import… through the file picker ----
  const dlText = async click => { const [dl] = await Promise.all([P.waitForEvent('download', { timeout: 6000 }), click()]); return { name: dl.suggestedFilename(), text: PL.fs.readFileSync(await dl.path(), 'utf8') } }
  const names = () => P.evaluate(() => ((((window.__fake.bridge.state || {}).develop || {}).presets || {}).names) || [])
  const msg = () => P.evaluate(s => { const m = document.querySelector(s + '[data-testid="fw-dev-preset-msg"]'); return m ? { text: m.textContent, role: m.getAttribute('role'), color: getComputedStyle(m).color, font: parseFloat(getComputedStyle(m).fontSize) } : null }, IM)
  const pick = async text => { if (!(await P.$(q('[data-testid="fw-dev-preset-import"]')))) return; const before = await msg(); const [fc] = await Promise.all([P.waitForEvent('filechooser', { timeout: 4000 }), P.click(q('[data-testid="fw-dev-preset-import"]'))]); await fc.setFiles({ name: 'presets.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    // w39-p2-green4: the import's message and preset list render together; the bridge state follows on its 300 ms
    // publish (use-image-bridge.js scheduleBridgePublish). Wait for the new message, then for the published names to
    // equal the preset list on screen (was a fixed 400 ms, which under load read the names of before the import).
    await P.waitForFunction(([s, prev]) => { const m = document.querySelector(s + '[data-testid="fw-dev-preset-msg"]'), sel = document.querySelector(s + '[data-testid="fw-dev-presets"] select'), n = ((((window.__fake.bridge.state || {}).develop || {}).presets || {}).names)
      return Boolean(m && m.textContent !== prev && sel && Array.isArray(n)) && JSON.stringify([...sel.options].map(o => o.value).filter(Boolean)) === JSON.stringify(n) }, [IM, before ? before.text : null], { timeout: 6000 }).catch(() => {}) }
  await agent('set_develop', { color: { temp: 40 }, effects: { vignette: -20 }, curve: { master: [[0, 0], [0.5, 0.6], [1, 1]] } }); await settle()
  await agent('set_develop_preset', { op: 'save', name: 'Warm look' })
  await agent('reset_develop'); await settle(); await agent('set_develop', { light: { exposure: -0.4 } }); await settle()
  await agent('set_develop_preset', { op: 'save', name: 'Cool' }); await agent('reset_develop'); await settle()
  await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-presets-sec"]'); if (e) e.scrollIntoView({ block: 'center' }) }, IM)
  await P.click(q('[data-testid="fw-dev-preset-export"]'), T).catch(() => {}); await P.waitForTimeout(150)
  const ex0 = await P.evaluate(s => { const l = document.querySelector(s + '[data-testid="fw-dev-export-list"]'); return l ? [...l.querySelectorAll('input')].map(i => i.dataset.name + (i.checked ? '*' : '')) : null }, IM)
  // Captured directly with the list open (the vocabulary scan of PL.shot moves focus); PL.shot follows the measurement.
  if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await P.screenshot({ path: PL.path.join(PL.SHOTS, 'hist-1920-preset-export-open.png') }) }
  const geo4 = await P.evaluate(s => { const ins = document.querySelector(s + '[data-testid="fim-controls"]').getBoundingClientRect(), imp = document.querySelector(s + '[data-testid="fw-dev-preset-import"]')
    if (!imp) return { inside: false, minH: 0, clipped: ['no File row'], col: null }
    const row = imp.parentElement, R = e => e.getBoundingClientRect(), set = [...document.querySelectorAll(s + '[data-testid="fw-dev-presets-sec"] .fw-presetrow.has-sel:not(.is-file) > .fw-btn')]
    const exp = document.querySelector(s + '[data-testid="fw-dev-preset-export"]'), list = document.querySelector(s + '[data-testid="fw-dev-export-list"]')
    // Import… spans Copy + chevron, Export… sits exactly under Paste (left and right edges within 0.5 px).
    const hit = e => { if (!e) return false; const b = R(e); const t = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height, 40) / 2); return Boolean(t && e.contains(t)) && b.bottom <= innerHeight }
    const cols = set.length === 3 ? [R(imp).left - R(set[0]).left, R(imp).right - R(set[1]).right, R(exp).left - R(set[2]).left, R(exp).right - R(set[2]).right].map(v => Math.round(v * 2) / 2) : null
    const els = [...row.querySelectorAll('.fw-btn'), ...document.querySelectorAll(s + '[data-testid="fw-dev-export-list"] .fw-btn, ' + s + '[data-testid="fw-dev-export-list"] .fw-check')]
    return { inside: els.every(e => { const b = e.getBoundingClientRect(); return b.left >= ins.left && b.right <= ins.right }), minH: Math.min(...els.map(e => e.getBoundingClientRect().height)),
      clipped: [...row.querySelectorAll('.fw-btn-t'), ...document.querySelectorAll(s + '[data-testid="fw-dev-export-list"] span')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
      col: Math.round(row.querySelector('.fw-btn').getBoundingClientRect().left - row.getBoundingClientRect().left), cols, listOpen: Boolean(list && R(list).height > 48) && hit(list) && hit(list.querySelector('[data-testid="fw-dev-export-go"]')),
      w: [imp, exp, ...set].map(e => [Math.round(R(e).width), e.querySelector('.fw-btn-t') ? [e.querySelector('.fw-btn-t').scrollWidth, e.querySelector('.fw-btn-t').clientWidth] : null, getComputedStyle(e).paddingLeft]) } }, IM)
  await PL.shot('hist-1920-preset-export')
  await P.click(q('[data-testid="fw-dev-export-all"]'), T).catch(() => {})
  const f1 = await dlText(() => P.click(q('[data-testid="fw-dev-export-go"]'))).catch(e => ({ err: String(e).slice(0, 80) }))
  const d1 = f1.text ? JSON.parse(f1.text) : null, m1 = await msg()
  PL.step(JSON.stringify(ex0) === '["Cool*","Warm look*"]' && f1.name === 'Continuo presets (2).json' && d1 && d1.schema === 'studio.image-develop-presets/1' && d1.develop === 'studio.image-develop/1' && d1.presets.map(p => p.name).join() === 'Cool,Warm look' &&
    JSON.stringify(d1.presets[1].groups) === '{"color":{"temp":40},"curve":{"master":[[0,0],[0.5,0.6],[1,1]]},"effects":{"vignette":-20}}' && JSON.stringify(d1.presets[0].groups) === '{"light":{"exposure":-0.4}}' && m1 && m1.text === 'Exported 2 presets' && m1.role === 'status',
    'FILE Export… lists the presets (all checked without a current one); Export saves one JSON file through the download (schema studio.image-develop-presets/1, only the changed values) and says so ' + JSON.stringify({ ex0, name: f1.name, err: f1.err, presets: d1 && d1.presets, m1 }))
  PL.step(geo4.inside && geo4.minH >= 24 && geo4.clipped.length === 0 && geo4.col === 70 && JSON.stringify(geo4.cols) === '[0,0,0,0]' && geo4.listOpen, 'FILE row and Export… list: inside the inspector, controls >= 24 px, nothing clipped, Import… in the control column (x 70) spanning Copy + chevron, Export… exactly under Paste; the list is open in the screenshot ' + JSON.stringify(geo4))
  // One preset: the current one is checked first; the file is named after it.
  await agent('set_develop_preset', { op: 'apply', name: 'Warm look' }); await settle()
  await P.click(q('[data-testid="fw-dev-preset-export"]'), T).catch(() => {}); await P.waitForTimeout(150)
  const ex1 = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-dev-export-list"] input')].map(i => i.dataset.name + (i.checked ? '*' : '')), IM)
  const f2 = await dlText(() => P.click(q('[data-testid="fw-dev-export-go"]'))).catch(e => ({ err: String(e).slice(0, 80) }))
  const d2 = f2.text ? JSON.parse(f2.text) : null
  // The agent's export writes the same file.
  const fa = await dlText(() => agent('set_develop_preset', { op: 'export', names: ['Warm look'] })).catch(e => ({ err: String(e).slice(0, 80) }))
  PL.step(JSON.stringify(ex1) === '["Cool","Warm look*"]' && f2.name === 'Warm look.json' && d2 && d2.presets.length === 1 && d2.presets[0].name === 'Warm look' && fa.text === f2.text && fa.name === f2.name,
    'FILE Export… of one preset: the current preset is checked, the file is "Warm look.json"; the agent\'s export {names} downloads the byte-identical file ' + JSON.stringify({ ex1, f2: f2.name, fa: fa.name, err: fa.err, same: fa.text === f2.text }))
  await agent('reset_develop'); await settle()
  // Import: the same names get a suffix; the imported preset applies exactly like the original.
  await pick(f1.text)
  const n1 = await names(), m2 = await msg()
  await agent('set_develop_preset', { op: 'apply', name: 'Warm look (2)' }); await settle()
  const imp = await P.evaluate(() => { const d = window.__fake.bridge.state.develop; return JSON.stringify([d.color, d.effects, d.curve]) })
  await agent('reset_develop'); await settle(); await agent('set_develop_preset', { op: 'apply', name: 'Warm look' }); await settle()
  const orig = await P.evaluate(() => { const d = window.__fake.bridge.state.develop; return JSON.stringify([d.color, d.effects, d.curve]) })
  await agent('reset_develop'); await settle()
  PL.step(JSON.stringify(n1) === '["Cool","Cool (2)","Warm look","Warm look (2)"]' && m2 && m2.text === 'Imported Cool (2), Warm look (2)' && imp === orig,
    'FILE Import… reads the file through the file picker; names that exist get " (2)"; the imported "Warm look (2)" applies exactly like "Warm look" ' + JSON.stringify({ n1, m2: m2 && m2.text, same: imp === orig }))
  // Garbage, another version, a value out of range: refused with a visible error, nothing added.
  await pick('this is not json'); const g1 = await msg(), gn1 = await names()
  await pick(JSON.stringify({ ...d1, schema: 'studio.image-develop-presets/9' })); const g2 = await msg()
  await pick(JSON.stringify({ ...d1, presets: [{ name: 'Hot', groups: { light: { exposure: 9 } } }] })); const g3 = await msg()
  await pick(JSON.stringify({ schema: 'something/else' })); const g4 = await msg(), gn4 = await names()
  const g4vis = await P.evaluate(s => { const m = document.querySelector(s + '[data-testid="fw-dev-preset-msg"]'); if (!m) return false; const b = m.getBoundingClientRect(), t = document.elementFromPoint(b.left + 10, b.top + b.height / 2); return Boolean(t && m.contains(t)) && b.bottom <= innerHeight }, IM)
  await PL.shot('hist-1920-preset-import-error')
  PL.step(g4vis && g1 && g1.text === 'Not a preset file: it is not JSON' && g1.role === 'alert' && g1.color !== m2.color && g1.font >= __typeFloor && g2 && g2.text === 'This preset file version is not supported (studio.image-develop-presets/9)' && g3 && g3.text === 'Preset “Hot”: Light Exposure is out of range' && g4 && g4.text === 'Not a Continuo preset file' && JSON.stringify(gn1) === JSON.stringify(n1) && JSON.stringify(gn4) === JSON.stringify(n1),
    'FILE Import… refuses garbage, another version and an out-of-range value with a visible error (on screen, role alert, error colour, >= 12 px); nothing is added ' + JSON.stringify({ g4vis, g1, g2: g2 && g2.text, g3: g3 && g3.text, g4: g4 && g4.text }))
  // The agent's import: same checks, same renaming.
  const ai1 = await agent('set_develop_preset', { op: 'import', file: f2.text })
  const ai2 = await agent('set_develop_preset', { op: 'import', file: '{"schema":"studio.image-develop-presets/9"}' })
  const n2 = await names()
  PL.step(ai1 && ai1.ok && JSON.stringify(ai1.applied.names) === '["Warm look (3)"]' && JSON.stringify(ai1.applied.renamed) === '[{"from":"Warm look","to":"Warm look (3)"}]' && ai2 && !ai2.ok && ai2.reason_code === 'image_preset_refused' && /version is not supported/.test(ai2.message) && n2.includes('Warm look (3)'),
    'FILE agent import: a valid file is added with the next suffix (Warm look (3)) and reports the rename; another version is refused with the reason ' + JSON.stringify({ ai1: ai1 && ai1.applied, ai2: ai2 && [ai2.reason_code, ai2.message] }))
  for (const n of ['Cool', 'Cool (2)', 'Warm look', 'Warm look (2)', 'Warm look (3)']) await agent('set_develop_preset', { op: 'delete', name: n })
  await settle()
  // Leave the picture as found: nothing adjusted, nothing selected, nothing stored.
  await P.click(q('[data-testid="fw-dev-reset"]')).catch(() => {}); await key('Control+Shift+A'); await settle()
}
