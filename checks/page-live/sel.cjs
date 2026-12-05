'use strict'
// Film Suite page-live section SEL (its own shard, --only Sel): the selection tools and the selection's
// agent actions on R3's synthetic 600 x 400 picture (red disc on #777 grey).
// 1. A selection tool never changes the edit mode (Photoshop: selections work in every context; the
//    selection drawn in Generative is the Generative area). Only the Masks tab opens Masks.
module.exports = PL => async ({ IM }) => {
  const q = s => IM + s
  const P = PL.page
  await P.setViewportSize({ width: 1920, height: 1080 }); await P.waitForTimeout(200)
  await P.click(q('[data-testid="fw-zoom-fit"]')).catch(() => {})
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const settle = (fn, arg, ms = 4000) => P.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const focus = () => P.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focus(); await P.keyboard.press(k); await P.waitForTimeout(70) }
  const emode = async id => { await P.click(q(`[data-testid="fw-emode-${id}"]`)); await settle(([s, id]) => { const t = document.querySelector(s + `[data-testid="fw-emode-${id}"]`); return t && t.getAttribute('aria-selected') === 'true' }, [IM, id]) }
  const now = () => P.evaluate(s => {
    const tab = document.querySelector(s + '[data-testid="fw-emodes"] [role=tab][aria-selected="true"]')
    const tool = document.querySelector(s + '.fw-tool[aria-pressed="true"]')
    return { mode: tab ? tab.dataset.testid.replace('fw-emode-', '') : null, tool: tool ? tool.dataset.tool : null }
  }, IM)
  const geo = () => P.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  const area = () => P.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-sel-area"]') || { dataset: {} }).dataset.area || 0), IM)

  // ---- 1. A-07: picking a selection tool keeps the edit mode -------------------------------------
  await key('Control+Shift+A')
  await emode('generate')
  await P.fill(q('[data-testid="fw-gen-prompt"]'), 'a green apple')
  const top0 = await P.evaluate(s => { const g = document.querySelector(s + '[data-testid="fw-gen"]'); return g ? Math.round(g.getBoundingClientRect().top) : null }, IM)
  await P.click(q('.fw-tool[data-tool="lasso"]')); await P.waitForTimeout(80)
  const afterClick = await now()
  await P.click(q('[data-testid="fw-sel-lasso"] button:nth-child(1)')).catch(() => {})
  const G = await geo(), at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  await P.mouse.move(...at(300 + 95, 200)); await P.mouse.down()
  for (let t = 0; t <= 40; t++) { const a = t / 40 * Math.PI * 2; await P.mouse.move(...at(300 + 95 * Math.cos(a), 200 + 90 * Math.sin(a))) }
  await P.mouse.up(); await P.waitForTimeout(150)
  const g1 = await P.evaluate(s => {
    const q = x => document.querySelector(s + x), run = q('[data-testid="fw-gen-run"]'), sel = q('[data-testid="fw-gen-area"] select'), g = q('[data-testid="fw-gen"]')
    return { gen: Boolean(g), top: g ? Math.round(g.getBoundingClientRect().top) : null, prompt: (q('[data-testid="fw-gen-prompt"]') || {}).value || '', areaPick: sel ? sel.value : null, run: run ? !run.disabled : null, why: run ? run.title : '', selSection: Boolean(q('[data-testid="fw-sel"]')) }
  }, IM)
  const a1 = await area(), m1 = await now()
  await settle(() => ((window.__fake.bridge.state.develop || {}).mode) === 'generate')
  const agentMode = await P.evaluate(() => (window.__fake.bridge.state.develop || {}).mode || null)
  await PL.shot('sel-generative-lasso')
  PL.step(afterClick.mode === 'generate' && afterClick.tool === 'lasso' && m1.mode === 'generate' && g1.gen && g1.top === top0 && g1.prompt === 'a green apple' && a1 > 20000 && a1 < 30000 && g1.areaPick === 'selection' && g1.run === true && g1.selSection && agentMode === 'generate',
    'SEL A-07 Generative with a typed prompt, then the Lasso (rail click) and a drawn loop: the mode, the prompt and the panel stay (no layout jump), the loop is the Generative area and Generate is ready ' + JSON.stringify({ afterClick, m1, g1, top0, area: a1, agentMode }))

  // Every selection tool, by rail click and by its key, in Generative (Relight too), Crop and Adjust.
  const tools = [['rect', 'm'], ['lasso', 'l'], ['brush', 'b'], ['eraser', 'e']]
  if (PL.R3_OBJECT) tools.push(['object', 'w'])
  const bad = [], seen = []
  const sweep = async (mode, keyed) => {
    for (const [id, k] of tools) {
      if (keyed && mode === 'adjust' && k === 'w') continue // W in Adjust is the white-balance picker
      if (keyed) await key(k); else { await P.click(q(`.fw-tool[data-tool="${id}"]`)); await P.waitForTimeout(60) }
      const n = await now()
      seen.push(`${mode}:${keyed ? k : id}=${n.mode}/${n.tool}`)
      if (n.mode !== mode || n.tool !== id) bad.push({ mode, via: keyed ? 'key ' + k : 'click', tool: id, got: n })
    }
  }
  await emode('crop'); await key('b'); const cropB = await now()
  await emode('adjust'); await key('e'); const adjE = await now()
  for (const mode of ['generate', 'crop', 'adjust', 'masks']) { await emode(mode); await sweep(mode, false); await sweep(mode, true) }
  await emode('generate'); await P.click(q('[data-testid="fw-gen-op"] button:nth-child(5)')); await P.waitForTimeout(80)
  const relightOn = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-gen-op"] button[aria-pressed="true"]') || {}).textContent || '', IM)
  await sweep('generate', true)
  const relightKept = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-gen-op"] button[aria-pressed="true"]') || {}).textContent || '', IM)
  await P.click(q('[data-testid="fw-gen-op"] button:nth-child(1)')).catch(() => {})
  PL.step(cropB.mode === 'crop' && cropB.tool === 'brush' && adjE.mode === 'adjust' && adjE.tool === 'eraser' && bad.length === 0 && relightOn === 'Relight' && relightKept === 'Relight' && seen.length >= 36,
    'SEL A-07 Crop + B and Adjust + E keep the mode; every selection tool by rail click and key keeps Generative, Relight, Crop, Adjust and Masks ' + JSON.stringify({ cropB, adjE, relightOn, relightKept, checked: seen.length, bad }))

  await key('Control+Shift+A'); await emode('masks')

  // ---- 2. A-11: the selection's agent actions give the same pixels as the UI ---------------------
  // Each op once through the UI (button / Modify dialog / Select and Mask), Ctrl+Z, then once through the
  // agent: the same mask bytes (crc32 in state.edit.selection, and the DOM's area and pixel sum), one row each.
  const agent = async (action, payload = {}) => {
    for (let tryNo = 0; tryNo < 3; tryNo++) {
      await P.waitForTimeout(450)
      const a = await P.evaluate(async ([action, payload]) => {
        const B = window.__fake.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
        for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
        return null
      }, [action, payload])
      if (!a || a.reason_code !== 'image_state_conflict') return a
    }
    return null
  }
  const mark = () => P.evaluate(s => {
    const e = document.querySelector(s + '[data-testid="fw-sel-area"]'), st = window.__fake.bridge.state, d = st.develop || {}, sel = st.edit ? st.edit.selection : null
    return { crc: sel ? sel.mask_crc32 : undefined, has: sel ? sel.has : undefined, feathered: sel ? sel.feathered : undefined, bounds: sel ? sel.bounds : undefined, area: e ? Number(e.dataset.area) : -1, sum: e ? Number(e.dataset.sum) : -1, at: d.history ? d.history.at : -1, row: d.history ? (d.history.steps.slice(-1)[0] || {}).label : '' }
  }, IM)
  // The bridge state follows a UI change by a debounced publish: wait for the DOM's pixel sum to show there.
  const synced = () => settle(s => { const e = document.querySelector(s + '[data-testid="fw-sel-area"]'), st = window.__fake.bridge.state; const cur = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].findIndex(r => r.getAttribute('aria-current') === 'true'); return e && st.edit && st.edit.selection && st.edit.selection.area_px === Number(e.dataset.area) && st.develop && st.develop.history && st.develop.history.at === cur }, IM, 3000)
  const modUi = async (id, px) => { await P.click(q(`[data-testid="${id}"]`), { timeout: 3000 }); await P.waitForSelector(q('[data-testid="fw-modify"]'), { timeout: 3000 }).catch(() => {}); await P.fill(q('[data-testid="fw-modify-px"] input'), String(px)); await P.waitForTimeout(120); await P.click(q('[data-testid="fw-modify-ok"]'), { timeout: 3000 }); await P.waitForTimeout(120) }
  await key('Control+Shift+A'); await emode('masks')
  await P.click(q('.fw-tool[data-tool="lasso"]')); await P.waitForTimeout(60)
  {
    const G2 = await geo(), at2 = (x, y) => [G2.x + x * G2.s, G2.y + y * G2.s]
    await P.mouse.move(...at2(300 + 120, 200)); await P.mouse.down()
    for (let t = 0; t <= 48; t++) { const a = t / 48 * Math.PI * 2, r = t % 6 < 3 ? 120 : 100; await P.mouse.move(...at2(300 + r * Math.cos(a), 200 + 0.7 * r * Math.sin(a))) }
    await P.mouse.up(); await P.waitForTimeout(150)
  }
  await synced()
  const base = await mark()
  const ops = [['all', null, () => P.click(q('[data-testid="fw-sel-all"]'), { timeout: 3000 })], ['none', null, () => P.click(q('[data-testid="fw-sel-none"]'), { timeout: 3000 })], ['invert', null, () => P.click(q('[data-testid="fw-sel-invert"]'), { timeout: 3000 })],
    ['grow', 12, () => modUi('fw-sel-grow', 12)], ['shrink', 7, () => modUi('fw-sel-shrink', 7)], ['feather', 5, () => modUi('fw-sel-feather', 5)], ['border', 6, () => modUi('fw-sel-border', 6)], ['smooth', 3, () => modUi('fw-sel-smooth', 3)]]
  const rows = [], badOps = []
  for (const [op, px, ui] of ops) {
    const b0 = await mark()
    const uiErr = await ui().then(() => null, e => String(e.message || e).split('\n')[0]); await synced(); const u = await mark()
    await key('Control+z'); await synced(); const back = await mark()
    const ack = await agent('set_edit_selection', px ? { op, px } : { op })
    await synced(); const a = await mark()
    const same = u.crc != null || op === 'none' ? u.crc === a.crc && u.area === a.area && u.sum === a.sum && u.row === a.row && u.at === b0.at + 1 && a.at === b0.at + 1 : false
    const r = { op, px, uiErr, ui: [u.crc, u.area, u.sum, u.row], agent: [a.crc, a.area, a.sum, a.row], back: back.sum === b0.sum, ack: ack ? (ack.ok ? 'ok' : ack.reason_code) : null, changed: u.sum !== b0.sum || op === 'all' }
    rows.push(r)
    if (uiErr || !same || !r.back || !ack || !ack.ok || !r.changed || (ack.applied && ack.applied.mask_crc32 !== a.crc)) badOps.push(r)
    // Every op starts from the drawn shape again (the UI path is the reference).
    await key('Control+z'); await synced()
  }
  const fe = rows.find(r => r.op === 'feather')
  PL.step(base.has === true && base.area > 20000 && badOps.length === 0 && rows.length === 8,
    'SEL A-11 set_edit_selection all / none / invert / grow / shrink / feather / border / smooth: the agent result has the same mask bytes (crc32), area, pixel sum and History row as the menu / Modify dialog result, one row each ' + JSON.stringify({ base: [base.crc, base.area], bad: badOps, rows: rows.map(r => `${r.op}${r.px ? ' ' + r.px : ''}: ${r.ui[0]}/${r.agent[0]} ${r.ack}`), feather: fe && fe.ui }))

  // Refusals the pane gives: a Modify op without a selection; out-of-range px reaches no pane (backend).
  const r00 = await mark()
  await key('Control+Shift+A'); await synced()
  const noSel = await agent('set_edit_selection', { op: 'grow', px: 4 })
  const st0 = await mark()
  await key('Control+z'); await synced()

  // Select and Mask: Radius 20, Feather 3, Shift edge -10 through the panel and OK, then through the agent.
  const fillNum = async (id, v) => { await P.fill(q(`[data-testid="${id}"] input`), String(v)); await P.waitForTimeout(150) }
  const r0 = await mark()
  await key('Control+Alt+r'); await P.waitForSelector(q('[data-testid="fw-sm-edge"]'), { timeout: 3000 }).catch(() => {})
  await fillNum('fw-sm-radius', 20); await fillNum('fw-sm-feather', 3); await fillNum('fw-sm-shift', -10); await P.waitForTimeout(250)
  await P.click(q('[data-testid="fw-sm-ok"]'), { timeout: 3000 }).catch(() => {}); await synced(); const ru = await mark()
  await key('Control+z'); await synced()
  const ra = await agent('refine_edit_selection', { radius: 20, feather: 3, shift: -10 }); await synced(); const rA = await mark()
  // apply false leaves Select and Mask open for the artist to see; cancel closes it, no change.
  await key('Control+z'); await synced(); const r1 = await mark()
  const open1 = await agent('refine_edit_selection', { radius: 8, apply: false })
  const shownOpen = await P.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-sm-edge"]')) && ((document.querySelector(s + '[data-testid="fw-sm-radius"] input') || {}).value || ''), IM)
  await synced(); const refining = await P.evaluate(() => { const e = window.__fake.bridge.state.edit; return e ? e.selection.refining : null })
  const cancel1 = await agent('refine_edit_selection', { cancel: true }); await synced(); const r2 = await mark()
  const closed = await P.evaluate(s => !document.querySelector(s + '[data-testid="fw-sm-edge"]'), IM)
  PL.step(ru.crc != null && ru.crc === rA.crc && ru.sum === rA.sum && ru.row === 'Select and Mask' && rA.row === 'Select and Mask' && ru.at === r0.at + 1 && rA.at === r0.at + 1 && ru.sum !== r0.sum && r0.crc === base.crc && r00.crc === base.crc && rA.feathered === true && ra && ra.ok
    && open1 && open1.ok && shownOpen === '8' && refining === true && cancel1 && cancel1.ok && closed && r2.crc === r1.crc && r2.at === r1.at && noSel && noSel.reason_code === 'image_no_selection' && st0.has === false,
    'SEL A-11 refine_edit_selection {radius 20, feather 3, shift -10} gives the mask bytes of Select and Mask + OK with the same fields (one "Select and Mask" row); apply false opens the panel with Radius 8, cancel closes it unchanged; a Modify op without a selection is refused ' + JSON.stringify({ ui: [ru.crc, ru.sum], agent: [rA.crc, rA.sum, ra && (ra.ok || ra.reason_code)], shownOpen, refining, cancel: cancel1 && (cancel1.ok || cancel1.reason_code), closed, unchanged: [r1.crc, r2.crc], noSel: noSel && noSel.reason_code }))

  // set_edit_tool: the rail tool, like a click; the edit mode stays (A-07).
  await emode('generate')
  const tl = await agent('set_edit_tool', { tool: 'lasso' }); await synced()
  const t1 = await now(), ts = await P.evaluate(() => { const e = window.__fake.bridge.state.edit; return e ? e.selection.tool : null })
  const tb = await agent('set_edit_tool', { tool: 'brush' }); await P.waitForTimeout(200); const t2 = await now()
  await emode('crop'); const tr = await agent('set_edit_tool', { tool: 'rect' }); await P.waitForTimeout(200); const t3 = await now()
  const tBad = await agent('set_edit_tool', { tool: 'crop' })
  PL.step(tl && tl.ok && t1.mode === 'generate' && t1.tool === 'lasso' && ts === 'lasso' && tb && tb.ok && t2.mode === 'generate' && t2.tool === 'brush' && tr && tr.ok && t3.mode === 'crop' && t3.tool === 'rect' && tBad && !tBad.ok,
    'SEL A-11 set_edit_tool picks the rail tool like a click and keeps the edit mode (Generative + lasso / brush, Crop + marquee); state.edit.selection.tool follows ' + JSON.stringify({ t1, ts, t2, t3, acks: [tl, tb, tr, tBad].map(a => a && (a.ok ? 'ok' : a.reason_code)) }))
  await PL.shot('sel-agent-tool')
  await emode('masks')

  // ---- 3. UI rules in the selection UI: B-10 swatches 24 x 24, B-18 Modify buttons whole, B-24 no help
  //         text and titles of at most 3 words + shortcut, B-29 every setting resets on a label double-click.
  await emode('masks'); await key('Control+Shift+A')
  const titles = async scope => P.evaluate(([s, scope]) => [...document.querySelectorAll(scope.map(x => s + x).join(', '))].flatMap(e => [e, ...e.querySelectorAll('[title]')]).filter(e => e.title && !e.classList.contains('fw-num-t') && !e.closest('[data-testid="fw-saved-row"] .fw-grow'))
    .map(e => e.title).filter((t, i, a) => a.indexOf(t) === i)
    .map(t => ({ t, words: t.replace(/ · double-click resets$/, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/“[^”]*”/g, 'X').trim().split(/\s+/).filter(Boolean).length })), [IM, scope])
  const helpLines = async scope => P.evaluate(([s, scope]) => [...document.querySelectorAll(scope.map(x => s + x + ' p.fw-faint, ' + s + x + ' .fw-topt-hint').join(', '))].filter(e => e.getClientRects().length && !e.dataset.testid && e.textContent.trim() && e.textContent.trim() !== 'None').map(e => e.textContent.trim()), [IM, scope])
  // A drawn rectangle so the Modify buttons are enabled.
  await P.click(q('.fw-tool[data-tool="rect"]')); await P.waitForTimeout(60)
  { const G3 = await geo(), at3 = (x, y) => [G3.x + x * G3.s, G3.y + y * G3.s]; await P.mouse.move(...at3(220, 120)); await P.mouse.down(); await P.mouse.move(...at3(380, 280), { steps: 6 }); await P.mouse.up(); await P.waitForTimeout(100) }
  const longT = [], help = []
  const collect = async (name, scope) => { for (const x of await titles(scope)) if (x.words > 3) longT.push(name + ': ' + x.t); help.push(...(await helpLines(scope)).map(t => name + ': ' + t)) }
  await collect('rail', ['[data-testid="fw-rail"] .fw-tool[data-tool="rect"]', '[data-testid="fw-rail"] .fw-tool[data-tool="lasso"]', '[data-testid="fw-rail"] .fw-tool[data-tool="object"]', '[data-testid="fw-rail"] .fw-tool[data-tool="brush"]', '[data-testid="fw-rail"] .fw-tool[data-tool="eraser"]', '[data-testid="fw-rail-quick"]'])
  await collect('selection', ['[data-testid="fw-sel"]', '[data-testid="fw-saved"]'])
  for (const t of ['rect', 'lasso', 'object', 'brush', 'eraser']) { await P.click(q(`.fw-tool[data-tool="${t}"]`)); await P.waitForTimeout(60); await collect('options ' + t, ['[data-testid="fw-tool-options"]']) }
  await P.click(q('.fw-tool[data-tool="object"]')); await P.click(q('[data-testid="fw-obj-kind"] button:nth-child(2)')).catch(() => {}); await P.waitForTimeout(60); await collect('options wand', ['[data-testid="fw-tool-options"]']); await P.click(q('[data-testid="fw-obj-kind"] button:nth-child(1)')).catch(() => {})
  // B-18: the Modify dialog at its narrowest content: every button text whole.
  const modGeo = async () => P.evaluate(s => { const d = document.querySelector(s + '[data-testid="fw-modify"]'); if (!d) return null
    const btn = id => { const b = d.querySelector(`[data-testid="${id}"]`), t = b.querySelector('.fw-btn-t') || b, r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), sw: t.scrollWidth, cw: t.clientWidth, right: Math.round(r.right) } }
    const dr = d.getBoundingClientRect(); return { cancel: btn('fw-modify-cancel'), ok: btn('fw-modify-ok'), right: Math.round(dr.right), help: [...d.querySelectorAll('p.fw-faint')].map(p => p.textContent) } }, IM)
  const mods = {}
  for (const id of ['fw-sel-grow', 'fw-sel-shrink', 'fw-sel-feather', 'fw-sel-border', 'fw-sel-smooth']) {
    await P.click(q(`[data-testid="${id}"]`), { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(120)
    await P.fill(q('[data-testid="fw-modify-px"] input'), '250').catch(() => {}); await P.waitForTimeout(150)
    mods[id] = await modGeo(); await collect('modify ' + id, ['[data-testid="fw-modify"]'])
    if (id === 'fw-sel-grow') await PL.shot('sel-modify-dialog')
    await P.keyboard.press('Escape'); await P.waitForTimeout(80)
  }
  const modBad = Object.entries(mods).filter(([, g]) => !g || g.cancel.sw > g.cancel.cw || g.ok.sw > g.ok.cw || g.cancel.h < 24 || g.ok.h < 24 || g.ok.right > g.right || g.help.length).map(([k, g]) => ({ k, g }))
  // B-10: Select and Mask's overlay swatches and the Quick mask options swatches.
  await key('Control+Alt+r'); await P.waitForSelector(q('[data-testid="fw-sm-edge"]'), { timeout: 3000 }).catch(() => {})
  await P.click(q('[data-testid="fw-sm-views"] [data-view="overlay"]')).catch(() => {}); await P.waitForTimeout(100)
  const sw = s0 => P.evaluate(([s, p]) => [...document.querySelectorAll(s + `[data-testid^="${p}"]`)].filter(e => e.classList.contains('fw-swatch')).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] }), [IM, s0])
  const smSw = await sw('fw-sm-colour-')
  await collect('select and mask', ['[data-testid="fw-sm-view"]', '[data-testid="fw-sm-edge"]', '[data-testid="fw-sm-global"]', '[data-testid="fw-sm-out"]', '[data-testid="fw-sm-cancel"]', '[data-testid="fw-sm-ok"]', '[data-testid="fw-tool-options"]'])
  // B-29 in Select and Mask: Radius 30 and Feather 4, then a double-click on each label.
  const smV = () => P.evaluate(s => ['radius', 'feather', 'opacity'].map(k => (document.querySelector(s + `[data-testid="fw-sm-${k}"] input`) || {}).value), IM)
  await P.fill(q('[data-testid="fw-sm-radius"] input'), '30'); await P.fill(q('[data-testid="fw-sm-feather"] input'), '4'); await P.fill(q('[data-testid="fw-sm-opacity"] input'), '20'); await P.waitForTimeout(150)
  const smSet = await smV()
  await PL.shot('sel-select-and-mask')
  for (const k of ['radius', 'feather', 'opacity']) { await P.dblclick(q(`[data-testid="fw-sm-${k}-lbl"]`), { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(100) }
  const smBack = await smV()
  await P.click(q('[data-testid="fw-sm-cancel"]')).catch(() => {}); await P.waitForTimeout(150)
  await P.dblclick(q('[data-testid="fw-quick"]')).catch(() => {}); await P.waitForTimeout(150)
  const qmSw = await sw('fw-qm-colour-')
  await collect('quick mask options', ['[data-testid="fw-qm-options"]'])
  await P.fill(q('[data-testid="fw-qm-opacity"] input'), '80').catch(() => {}); await P.waitForTimeout(80)
  const qm1 = await P.inputValue(q('[data-testid="fw-qm-opacity"] input')).catch(() => null)
  await P.dblclick(q('[data-testid="fw-qm-opacity-lbl"]'), { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(100)
  const qm2 = await P.inputValue(q('[data-testid="fw-qm-opacity"] input')).catch(() => null)
  await PL.shot('sel-quick-mask-options')
  await P.click(q('[data-testid="fw-qm-done"]')).catch(() => {}); await P.keyboard.press('q').catch(() => {}); await P.waitForTimeout(80)
  { const on = await P.getAttribute(q('[data-testid="fw-quick"]'), 'aria-pressed'); if (on === 'true') await P.click(q('[data-testid="fw-quick"]')) }
  // B-29: brush Size, Hardness, Opacity and the wand's Tolerance reset on a label double-click.
  await P.click(q('.fw-tool[data-tool="brush"]')); await P.waitForTimeout(60)
  const bv = () => P.evaluate(s => ['size', 'hard', 'opacity'].map(k => (document.querySelector(s + `[data-testid="fw-brush-${k}"] input`) || {}).value), IM)
  await P.fill(q('[data-testid="fw-brush-size"] input'), '77'); await P.fill(q('[data-testid="fw-brush-hard"] input'), '35'); await P.fill(q('[data-testid="fw-brush-opacity"] input'), '55'); await P.waitForTimeout(120)
  const bSet = await bv()
  await PL.shot('sel-brush-options')
  for (const k of ['size', 'hard', 'opacity']) { await P.dblclick(q(`[data-testid="fw-brush-${k}-lbl"]`), { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(80) }
  const bBack = await bv()
  const lblGeo = await P.evaluate(s => { const l = document.querySelector(s + '[data-testid="fw-brush-size-lbl"]'); if (!l) return null; const cs = getComputedStyle(l); return { fs: parseFloat(cs.fontSize), title: l.title } }, IM)
  await P.click(q('.fw-tool[data-tool="object"]')); await P.click(q('[data-testid="fw-obj-kind"] button:nth-child(2)')).catch(() => {}); await P.waitForTimeout(60)
  await P.fill(q('[data-testid="fw-wand-tol"] input'), '90').catch(() => {}); await P.waitForTimeout(60)
  const tol1 = await P.inputValue(q('[data-testid="fw-wand-tol"] input')).catch(() => null)
  await P.dblclick(q('[data-testid="fw-wand-tol-lbl"]'), { timeout: 3000 }).catch(() => {}); await P.waitForTimeout(80)
  const tol2 = await P.inputValue(q('[data-testid="fw-wand-tol"] input')).catch(() => null)
  await P.click(q('[data-testid="fw-obj-kind"] button:nth-child(1)')).catch(() => {})
  PL.step(smSw.length === 5 && smSw.every(([w, h]) => w >= 24 && h >= 24) && qmSw.length === 5 && qmSw.every(([w, h]) => w >= 24 && h >= 24),
    'SEL B-10 colour swatches in Select and Mask (overlay) and Quick mask options are at least 24 x 24 ' + JSON.stringify({ smSw, qmSw }))
  PL.step(Object.keys(mods).length === 5 && modBad.length === 0,
    'SEL B-18 every Modify dialog (Expand, Contract, Feather, Border, Smooth at 250 px) shows Cancel and OK whole (text scrollWidth <= clientWidth, 24 px high, inside the dialog) and no help line ' + JSON.stringify({ bad: modBad, expand: mods['fw-sel-grow'] }))
  PL.step(longT.length === 0 && help.length === 0,
    'SEL B-24 no explanatory text in the selection UI: no visible help lines, every title is at most 3 words plus its shortcut (rail, options bar for every tool, Selection, Saved, Modify, Select and Mask, Quick mask options) ' + JSON.stringify({ longT, help }))
  PL.step(bSet.join() === '77,35,55' && bBack.join() === '40,100,100' && smSet.join() === '30,4,20' && smBack.join() === '0,0,50' && qm1 === '80' && qm2 === '50' && tol1 === '90' && tol2 === '32' && lblGeo && lblGeo.fs >= __typeFloor && /double-click resets$/.test(lblGeo.title),
    'SEL B-29 a double-click on the label resets the setting: brush Size 77 -> 40, Hardness 35 -> 100, Opacity 55 -> 100; Select and Mask Radius 30 -> 0, Feather 4 -> 0, Opacity 20 -> 50; Quick mask Opacity 80 -> 50; wand Tolerance 90 -> 32 ' + JSON.stringify({ bSet, bBack, smSet, smBack, qm: [qm1, qm2], tol: [tol1, tol2], lblGeo }))
  await key('Control+Shift+A'); await P.click(q('.fw-tool[data-tool="rect"]')).catch(() => {})
  await key('Control+Shift+A')
}
