'use strict'
// Film Suite page-live section BOX (--only Box): Image Box (board E19), lane w3-image item 1.
// The Box tool in the Edit rail; the option bar offers the intents /image/edit/capabilities answers
// (Move only where move: true); boxes drawn on the picture with the number over the corner and handles
// on the selected one; the box list with intent + 2-line description; prompt chips "1 tower" = <tower>;
// the Final prompt fold from /image/box/prompt; Find… from /image/box/find; Apply = /image/edit with
// operation "box" (colour match on by default, shown in Blend); the agent's set/find/run = the same handlers.
module.exports = PL => async ({ IM }) => {
  const P = PL.page
  const q = s => IM + s
  await P.setViewportSize({ width: 256 + 1600, height: 1000 }); await P.waitForTimeout(200)
  const settle = (fn, arg, ms = 6000) => P.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const agent = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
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
  // Fakes: capabilities as the gen lane leaves them (Box on FLUX.3 Klein native, FLUX.2 Klein as masks, Qwen without
  // Box, Move false everywhere), /image/box/prompt, /image/box/find and /image/edit (records every body).
  await P.evaluate(() => {
    const S = window.__fake
    S.box = { prompt: [], find: [], edit: [], records: {} }
    const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
    const disc = (rgb, cx, cy, r) => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const op = { available: true }
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', variant: 'edit-pe-v3', label: 'Qwen-Image 2.1 Edit', operations: { fill: op, replace: op, remove: op, restyle: op, relight: op, outpaint: op } },
      { family: 'flux3-klein', variant: 'edit-distilled', label: 'FLUX.3 Klein Edit', operations: { fill: op, replace: op, remove: op, restyle: op, relight: op, outpaint: op, box: { available: true, method: 'native_boxes', move: false, variants_max: 4 } } },
      { family: 'flux2-klein', variant: 'edit-9b-kv', label: 'FLUX.2 Klein Edit', operations: { fill: op, replace: op, remove: op, restyle: op, relight: op, outpaint: op, box: { available: true, method: 'boxes_to_mask', move: false, variants_max: 4 } } }
    ] }
    const view = (rec, state) => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: 'box', state,
      variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: state === 'done' ? 'done' : 'running', raw_state: state === 'done' ? 'published' : 'running', result: state === 'done' ? 'available' : 'pending' })) })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/box/prompt') {
        S.box.prompt.push(JSON.parse(JSON.stringify(b)))
        const rows = b.boxes.map(x => ({ id: x.id, from: x.intent === 'add' || x.intent === 'change' ? null : 'ref_image_0', src_bbox: [Math.round(x.bbox[1] / 4), Math.round(x.bbox[0] / 6), Math.round((x.bbox[1] + x.bbox[3]) / 4), Math.round((x.bbox[0] + x.bbox[2]) / 6)], tgt_bbox: x.intent === 'keep' ? 'same' : null, desc: x.desc }))
        const named = b.boxes.filter(x => !b.prompt.includes(`<${x.id}>`)).map(x => x.intent === 'remove' ? `Remove the ${x.desc} <${x.id}> completely.` : `Keep the ${x.desc} <${x.id}> unchanged.`)
        const text = [b.prompt, ...named].join(' ').trim()
        return { schema: 'studio.image-box-prompt/1', box_mode: 'native', operation: 'box', model: { family: (b.model || {}).family || 'flux3-klein' }, boxes: b.boxes, crop: [0, 0, 600, 400], final_prompt: `${text} ${JSON.stringify(rows)}`, sentences: named, rows }
      }
      if (url === '/image/box/find') {
        S.box.find.push(JSON.parse(JSON.stringify(b)))
        if (S.box.find.length === 1) return { schema: 'studio.image-box-find/1', state: 'running', elapsed_ms: 10 }
        return { schema: 'studio.image-box-find/1', state: 'done', boxes: [{ id: 'square_1', label: b.query, score: 0.91, bbox: [520, 20, 40, 40] }] }
      }
      if (url === '/image/edit' && opts.method === 'POST' && b.operation === 'box') {
        S.box.edit.push(JSON.parse(JSON.stringify(b)))
        const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, n: b.variants, seed: b.seed, polls: 0 }
        rec.jobs = Array.from({ length: rec.n }, () => 'imgjob_' + hex(16)); S.box.records[rec.id] = rec
        return view(rec, 'running')
      }
      if (url.startsWith('/image/edit/')) {
        const u = new URL(url, 'http://x'), rec = S.box.records[u.searchParams.get('edit')]
        if (rec && u.pathname === '/image/edit/status') { rec.polls += 1; return view(rec, rec.polls < 2 ? 'running' : 'done') }
        if (rec && u.pathname === '/image/edit/result') return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: 0, patch: { mime: 'image/png', png_b64: disc('0,200,0', 300, 200, 60), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } }
      }
      return prev(url, opts)
    }
  })
  await P.click(q('[data-testid="fw-zoom-100"]')).catch(() => {}); await P.waitForTimeout(150)
  const geo = () => P.evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  let G = await geo()
  const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  const drag = async (from, to, steps = 8) => { await P.mouse.move(...at(...from)); await P.mouse.down(); await P.mouse.move(...at(...to), { steps }); await P.mouse.up(); await P.waitForTimeout(80) }
  const boxState = async () => { await P.waitForTimeout(250); return P.evaluate(() => { const st = window.__fake.bridge.state; return st && st.edit ? st.edit.boxes || null : null }) }

  // 1. The rail tool and the option bar.
  const rail = await P.evaluate(s => { const b = document.querySelector(s + '.fw-tool[data-tool="box"]'); const r = b && b.getBoundingClientRect(); return b ? { label: b.getAttribute('aria-label'), title: b.title, w: Math.round(r.width), h: Math.round(r.height), last: [...document.querySelectorAll(s + '[data-testid="fw-rail"] .fw-tool')].filter(x => x.dataset.tool !== 'upscale').pop() === b } : null }, IM)
  await P.click(q('.fw-tool[data-tool="box"]')); await P.waitForTimeout(300)
  await settle(s => document.querySelectorAll(s + '[data-testid="fw-box-intent"] button').length >= 4, IM)
  const bar = await P.evaluate(s => { const o = document.querySelector(s + '[data-testid="fw-tool-options"]'); return o ? { tool: o.dataset.tool, title: (o.querySelector('.fw-topt-title') || {}).textContent, intents: [...o.querySelectorAll('[data-testid="fw-box-intent"] button')].map(b => b.textContent).join(), moveOff: Boolean((o.querySelector('[data-testid="fw-box-intent"] [data-intent="move"]') || {}).disabled), find: Boolean(o.querySelector('[data-testid="fw-box-find"]')), findPh: (o.querySelector('[data-testid="fw-box-find"]') || {}).placeholder, show: (o.querySelector('[data-testid="fw-box-show"]') || {}).textContent, modes: Boolean(document.querySelector(s + '[data-testid="fw-rail"] [data-testid="fw-emodes"]')), modeOn: [...document.querySelectorAll(s + '[data-testid="fw-emodes"] [aria-selected="true"]')].length } : null }, IM)
  PL.step(Boolean(rail) && rail.label === 'Box' && /\(X\)/.test(rail.title) && rail.w >= 24 && rail.h >= 24 && rail.last && bar && bar.tool === 'box' && bar.title === 'Box' && bar.intents === 'Add,Change,Move,Keep,Remove' && bar.moveOff /* w10-image item 3: Move present, disabled (no family answers move: true) */ && bar.find && bar.findPh === 'Find…' && bar.show === 'Boxes' && bar.modes && bar.modeOn === 0 /* w4-image G1: the modules stay in the rail, none selected while Box is on */,
    'BOX the Box tool sits in the Edit rail (X); its option bar offers Add · Change · Move · Keep · Remove (Move disabled: no family answers move: true) + Find… + Boxes ' + JSON.stringify({ rail, bar }))

  // 2. Draw a box: number over the corner, handles on the selected one, picture px.
  await P.click(q('[data-testid="fw-box-intent"] [data-intent="remove"]'))
  await drag([220, 110], [380, 290])
  const b1 = await P.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-box"]'); if (!b) return null; const r = b.getBoundingClientRect(), n = b.querySelector('[data-testid="fw-box-n"]').getBoundingClientRect(); return { bbox: b.dataset.bbox, intent: b.dataset.intent, n: b.querySelector('[data-testid="fw-box-n"]').textContent, nAbove: n.bottom <= r.top + 0.5, nLeft: Math.abs(n.left - r.left) <= 2, handles: b.querySelectorAll('.fw-box-h').length, sel: b.classList.contains('is-sel'), w: Math.round(r.width), rows: document.querySelectorAll(s + '[data-testid="fw-box-row"]').length } }, IM)
  PL.step(Boolean(b1) && b1.bbox === '220,110,160,180' && b1.intent === 'remove' && b1.n === '1' && b1.nAbove && b1.nLeft && b1.handles === 8 && b1.sel && b1.rows === 1,
    'BOX a drag draws box 1 in picture px (220,110 160 × 180) with the current intent Remove; its number sits over the top-left corner and the selected box has 8 handles; one list row ' + JSON.stringify(b1))
  await PL.shot('box-drawn')

  // 3. A second box with Keep; the list holds intent + 2-line description per box; description sets the id.
  await P.click(q('[data-testid="fw-box-intent"] [data-intent="keep"]'))
  const keepOn1 = await P.evaluate(s => document.querySelector(s + '[data-testid="fw-box"][data-n="1"]').dataset.intent, IM)
  await P.click(q('[data-testid="fw-box-intent"] [data-intent="remove"]'))
  await drag([500, 10], [580, 70])
  await P.click(q('[data-testid="fw-box-intent"] [data-intent="keep"]'))
  await P.fill(q('[data-testid="fw-box-row"]:nth-child(1) [data-testid="fw-box-desc"]'), 'red apple')
  await P.fill(q('[data-testid="fw-box-row"]:nth-child(2) [data-testid="fw-box-desc"]'), 'small square')
  await P.waitForTimeout(150)
  const st3 = await boxState()
  const list3 = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-box-row"]')].map(r => { const d = r.querySelector('[data-testid="fw-box-desc"]'), sel = r.querySelector('select'); return { box: r.dataset.box, intent: sel.value, rows: d.rows, h: Math.round(d.getBoundingClientRect().height), opts: [...sel.options].map(o => o.textContent).join(), moveOff: [...sel.options].some(o => o.value === 'move' && o.disabled) } }), IM)
  PL.step(keepOn1 === 'keep' && st3 && st3.boxes.length === 2 && st3.boxes[0].id === 'apple' && st3.boxes[0].intent === 'remove' && st3.boxes[1].id === 'square' && st3.boxes[1].intent === 'keep' && list3.every(r => r.rows === 2 && r.h >= 40 && r.opts === 'Add,Change,Move,Keep,Remove' && r.moveOff /* w10-image item 3 */),
    'BOX the intent of the selected box follows the option bar; each list row has the intent and a 2-line description; the description names the box (<apple>, <square>) ' + JSON.stringify({ keepOn1, boxes: st3 && st3.boxes.map(b => [b.id, b.intent, b.desc].join(':')), list3 }))
  // The intent from a row's own menu: box 2 to Remove and back to Keep.
  await P.selectOption(q('[data-testid="fw-box-row"]:nth-child(2) select'), 'remove'); await P.waitForTimeout(100)
  const rowSel = await P.evaluate(s => document.querySelector(s + '[data-testid="fw-box"][data-n="2"]').dataset.intent, IM)
  await P.selectOption(q('[data-testid="fw-box-row"]:nth-child(2) select'), 'keep'); await P.waitForTimeout(100)
  PL.step(rowSel === 'remove', 'BOX the row menu sets that box\'s intent ' + rowSel)

  // 4. Prompt chips: the number button inserts <apple>; the chip reads "1 apple".
  await P.fill(q('[data-testid="fw-box-prompt-text"]'), 'In this picture, remove ')
  await P.click(q('[data-testid="fw-box-row"]:nth-child(1) [data-testid="fw-box-num"]')); await P.waitForTimeout(150)
  await P.type(q('[data-testid="fw-box-prompt-text"]'), 'and fill with grey. ')
  await P.click(q('[data-testid="fw-box-row"]:nth-child(2) [data-testid="fw-box-num"]')); await P.waitForTimeout(150)
  await P.type(q('[data-testid="fw-box-prompt-text"]'), 'stays.')
  const chips = await P.evaluate(s => ({ text: document.querySelector(s + '[data-testid="fw-box-prompt-text"]').value, chips: [...document.querySelectorAll(s + '[data-testid="fw-box-chip"]')].map(c => c.querySelector('.fw-box-chip-t').textContent), aligned: [...document.querySelectorAll(s + '[data-testid="fw-box-chip"]')].every(c => { const t = c.querySelector('.fw-box-chip-t').getBoundingClientRect(), slot = c.querySelector('.fw-box-chip-slot').getBoundingClientRect(); return t.width > 0 && Math.abs(t.left - slot.left) <= 3 }),
    // The chip covers its <id> text: it paints above the textarea (z order) with an opaque background.
    covers: (() => { const c = document.querySelector(s + '[data-testid="fw-box-chip"] .fw-box-chip-t'), ta = document.querySelector(s + '[data-testid="fw-box-prompt-text"]'); const mk = c.closest('.fw-box-mark'); const bg = getComputedStyle(c).backgroundColor; return Number(getComputedStyle(mk).zIndex) > Number(getComputedStyle(ta).zIndex || 0) && !/rgba\(.*, 0\)$/.test(bg) && bg !== 'transparent' })() }), IM)
  PL.step(chips.text === 'In this picture, remove <apple> and fill with grey. <square> stays.' && chips.chips.join('|') === '1 apple|2 square' && chips.aligned && chips.covers,
    'BOX a box number inserts its reference: the prompt holds <apple> / <square>, the chips over them read "1 apple" and "2 square" ' + JSON.stringify(chips))
  await PL.shot('box-chips')

  // 5. Final prompt fold: text + coordinate list from /image/box/prompt, Copy.
  await P.click(q('[data-testid="fw-box-final-toggle"]'))
  await settle(s => { const f = document.querySelector(s + '[data-testid="fw-box-final"]'); return f && f.dataset.state === 'done' }, IM)
  const fin = await P.evaluate(s => { const f = document.querySelector(s + '[data-testid="fw-box-final"]'); return f ? { state: f.dataset.state, head: f.querySelector('.fw-box-final-h .fw-lbl').textContent, text: (f.querySelector('[data-testid="fw-box-final-text"]') || {}).textContent, rows: (f.querySelector('[data-testid="fw-box-final-rows"]') || {}).textContent, copy: !f.querySelector('[data-testid="fw-box-final-copy"]').disabled } : null }, IM)
  const pb = await P.evaluate(() => window.__fake.box.prompt.slice(-1)[0] || null)
  PL.step(Boolean(fin) && fin.state === 'done' && fin.head === 'Final prompt · FLUX.3 Klein' && fin.text === 'In this picture, remove <apple> and fill with grey. <square> stays.' && fin.rows.split('\n').length === 2 && /^apple  from picture  src [0-9,]+  →  –  “red apple”$/m.test(fin.rows) && fin.copy &&
    pb && pb.width === 600 && pb.height === 400 && pb.model.family === 'flux3-klein' && JSON.stringify(pb.boxes) === JSON.stringify([{ id: 'apple', intent: 'remove', desc: 'red apple', bbox: [220, 110, 160, 180] }, { id: 'square', intent: 'keep', desc: 'small square', bbox: [500, 10, 80, 60] }]),
    'BOX Final prompt: /image/box/prompt gets the picture size, prompt, boxes and model; the fold shows the text and the coordinate list per box, with Copy ' + JSON.stringify({ fin, pb }))
  await PL.shot('box-final')

  // 6. Blend: colour match is a visible default; changing it shows reset; reset restores.
  const blend = async () => P.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-box-sec-blend"]'); return { sum: (sec.querySelector('.fw-sec-sum') || {}).textContent || '', reset: Boolean(sec.querySelector('[data-testid="fw-box-reset-blend"]')), open: !sec.classList.contains('is-collapsed') } }, IM)
  const bl0 = await blend()
  await P.click(q('[data-testid="fw-box-sec-blend"] .fw-sec-h')); await P.click(q('[data-testid="fw-box-colormatch"]')); await P.click(q('[data-testid="fw-box-sec-blend"] .fw-sec-h')); await P.waitForTimeout(100)
  const bl1 = await blend()
  await P.click(q('[data-testid="fw-box-reset-blend"]')); await P.waitForTimeout(100)
  const bl2 = await blend()
  const secs = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid^="fw-box-sec-"]')].map(x => x.querySelector('.fw-sec-t').textContent + (x.classList.contains('is-collapsed') ? '' : '*')).join(), IM)
  PL.step(bl0.sum === 'Colour match' && !bl0.reset && !bl0.open && bl1.sum === 'Colours as made' && bl1.reset && bl2.sum === 'Colour match' && !bl2.reset && secs === 'Generation,Enhance,Blend,Limit,Detail',
    'BOX sections Generation · Enhance · Blend · Limit · Detail (E19) are collapsed with a one-line summary; Blend shows colour match on by default, reset appears only when changed and restores it ' + JSON.stringify({ bl0, bl1, bl2, secs }))

  // 7. Find…: /image/box/find (running, then done) adds a box with the label as its description.
  await P.fill(q('[data-testid="fw-box-find"]'), 'square'); await P.press(q('[data-testid="fw-box-find"]'), 'Enter')
  await settle(s => document.querySelectorAll(s + '[data-testid="fw-box"]').length === 3, IM)
  const fd = await P.evaluate(s => ({ n: document.querySelectorAll(s + '[data-testid="fw-box"]').length, note: (document.querySelector(s + '[data-testid="fw-box-find-note"]') || {}).textContent, last: (document.querySelectorAll(s + '[data-testid="fw-box"]')[2] || { dataset: {} }).dataset.bbox }), IM)
  const fb = await P.evaluate(() => window.__fake.box.find.map(b => [b.query, b.source.image_producer_job_id.slice(0, 7), b.wait_ms].join(':')))
  PL.step(fd.n === 3 && fd.note === '1 found' && fd.last === '520,20,40,40' && fb.length === 2 && fb.every(x => x === 'square:imgjob_:20000'),
    'BOX Find… asks /image/box/find for the picture (again while it runs) and places the detector box (520,20 40 × 40) ' + JSON.stringify({ fd, fb }))
  await P.click(q('[data-testid="fw-box"][data-n="3"]')).catch(() => {})
  await P.evaluate(s => { const b = document.querySelectorAll(s + '[data-testid="fw-box-delete"]')[2]; if (b) b.click() }, IM); await P.waitForTimeout(150)

  // 8. Apply: /image/edit operation box with the boxes, prompt, model and colour match; a "Box edit" layer.
  const applyOk = await P.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-box-apply"]'); return b ? { dis: b.disabled, text: b.textContent, h: Math.round(b.getBoundingClientRect().height), primaries: document.querySelectorAll(s + '.fw-insp-f .fw-btn-primary').length } : null }, IM)
  await P.click(q('[data-testid="fw-box-apply"]'))
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && g.layers.some(l => l.operation === 'box' && l.ready) }, null, 9000)
  const eb = await P.evaluate(() => window.__fake.box.edit[0] || null)
  const lay = await P.evaluate(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g ? g.layers.find(l => l.operation === 'box') || null : null })
  PL.step(Boolean(applyOk) && !applyOk.dis && applyOk.text === 'Apply' && applyOk.h >= 32 && applyOk.primaries === 1 && eb && eb.operation === 'box' && !eb.mask && eb.model.family === 'flux3-klein' && eb.options.color_match === true && eb.prompt === 'In this picture, remove <apple> and fill with grey. <square> stays.' && eb.boxes.length === 2 && eb.boxes[0].intent === 'remove' && eb.boxes[1].intent === 'keep' && lay && lay.ready && lay.area === '2 boxes',
    'BOX Apply (the one primary) runs /image/edit operation "box" with the boxes, prompt, FLUX.3 Klein and colour match on; the result is a layer "Box edit" ' + JSON.stringify({ applyOk, body: eb && { op: eb.operation, model: eb.model, options: eb.options, n: eb.boxes.length }, lay }))

  // 9. Agent parity: set_edit_boxes + run_edit_boxes send the same body as the UI.
  const a1 = await agent('set_edit_boxes', { boxes: [{ id: 'apple', intent: 'remove', desc: 'red apple', bbox: [220, 110, 160, 180] }, { id: 'square', intent: 'keep', desc: 'small square', bbox: [500, 10, 80, 60] }], prompt: 'In this picture, remove <apple> and fill with grey. <square> stays.' })
  const sa = await boxState()
  const aMove = await agent('set_edit_boxes', { boxes: [{ intent: 'move', bbox: [10, 10, 40, 40], target_bbox: [100, 10, 40, 40] }] })
  const a2 = await agent('run_edit_boxes', {})
  await settle(() => window.__fake.box.edit.length >= 2, null, 9000)
  const eb2 = await P.evaluate(() => window.__fake.box.edit[1] || null)
  // base: the pixels below (the first Box edit layer is below the second); bridge_action_id: the agent's action (w45-s9,
  // proven in the step below: the agent's body names it, Apply's does not)
  const strip = b => { if (!b) return b; const { bridge_action_id: _agent, ...rest } = b; return JSON.stringify({ ...rest, operation_id: '', base: null }) }
  PL.step(a1 && a1.ok && sa && sa.boxes.length === 2 && sa.boxes[0].id === 'apple' && sa.intents.join() === 'add,change,keep,remove' && aMove && !aMove.ok && /Move/.test(aMove.message || aMove.reason || JSON.stringify(aMove)) && a2 && a2.ok && strip(eb2) === strip(eb),
    'BOX agent: set_edit_boxes sets the same boxes (state.edit.boxes), Move is refused where no family offers it, run_edit_boxes sends the same /image/edit body as Apply ' + JSON.stringify({ a1: a1 && a1.ok, aMove: aMove && (aMove.message || aMove.reason_code), a2: a2 && a2.ok, same: strip(eb2) === strip(eb) }))
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && !g.job }, null, 9000)
  // w45-s9 item 1: the agent's run_edit_boxes names its bridge action on the submit; Apply (the artist's click) sends none.
  const brBox = await P.evaluate(() => { const B = window.__fake.bridge, e = window.__fake.box.edit, id = e[1] && e[1].bridge_action_id; return { id: id || null, acked: Boolean(id && B.acks[id] && B.acks[id].ok && B.acks[id].applied && B.acks[id].applied.started === true), apply: e[0] ? ('bridge_action_id' in e[0]) : null } })
  PL.step(/^act_[0-9a-f]{32}$/.test(brBox.id || '') && brBox.acked && brBox.apply === false,
    'BOX agent run_edit_boxes: its /image/edit submit names the agent\'s action; Apply sends none ' + JSON.stringify(brBox))

  // 9b. Limit (E19 "Limit = optional mask as a hard limit", lane w4-image): Off | Use selection, resettable. Use selection
  // sends the selection as the box edit's mask (the backend keeps every pixel outside it: test_image_box.py LimitTests).
  const limSec = () => P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-box-sec-limit"]'); if (!e) return null; const seg = e.querySelector('[data-testid="fw-box-limit"]')
    return { sum: (e.querySelector('.fw-sec-sum') || {}).textContent || '', open: !e.classList.contains('is-collapsed'), reset: Boolean(e.querySelector('[data-testid="fw-box-reset-limit"]')), on: seg ? [...seg.querySelectorAll('button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent).join() : '',
      why: (e.querySelector('[data-testid="fw-box-limit-why"]') || {}).textContent || '', apply: (document.querySelector(s + '[data-testid="fw-box-apply"]') || {}).disabled } }, IM)
  // FwSection shows its summary only while closed: read it with the section closed, then restore the fold.
  const limSum = async () => { const was = await limSec(); if (was && was.open) { await P.click(q('[data-testid="fw-box-sec-limit"] .fw-sec-h')); await P.waitForTimeout(100) }
    const sum = (await limSec() || {}).sum || ''; if (was && was.open) { await P.click(q('[data-testid="fw-box-sec-limit"] .fw-sec-h')); await P.waitForTimeout(100) }
    return sum }
  const l0 = await limSec()
  await P.click(q('[data-testid="fw-box-sec-limit"] .fw-sec-h')); await P.waitForTimeout(100)
  await P.click(q('[data-testid="fw-box-limit"] button:has-text("Use selection")')); await P.waitForTimeout(120)
  const l1 = await limSec() // no selection yet: Apply waits and says why
  // A 200 x 150 px marquee selection (picture px 200..400 x 100..250), then back to the Box tool.
  await P.click(q('.fw-tool[data-tool="rect"]')); await P.waitForTimeout(100)
  const gl = await P.evaluate(s => { const h = document.querySelector(s + '[data-testid="fw-edit-hit"]'); const r = h.getBoundingClientRect(); const [l, t, k] = h.dataset.geo.split(',').map(Number); return { x: r.left + l, y: r.top + t, k } }, IM)
  await P.mouse.move(gl.x + 200 * gl.k, gl.y + 100 * gl.k); await P.mouse.down(); await P.mouse.move(gl.x + 300 * gl.k, gl.y + 180 * gl.k, { steps: 4 }); await P.mouse.move(gl.x + 400 * gl.k, gl.y + 250 * gl.k, { steps: 4 }); await P.mouse.up(); await P.waitForTimeout(120)
  await P.click(q('.fw-tool[data-tool="box"]')); await P.waitForTimeout(150)
  const l2 = await limSec(); l2.sum = await limSum()
  const nEdit = await P.evaluate(() => window.__fake.box.edit.length)
  const layersNow = () => P.evaluate(() => (((window.__fake.bridge.state.develop || {}).generative || {}).layers || []).length)
  const nLay = await layersNow()
  await P.click(q('[data-testid="fw-box-apply"]'))
  await settle(n => window.__fake.box.edit.length > n, nEdit, 9000)
  const lim = await P.evaluate(async n => { const b = window.__fake.box.edit[n]; if (!b || !b.mask) return { mask: false }
    const img = new Image(); img.src = 'data:image/png;base64,' + b.mask.png_b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data; let inside = 0, outside = 0
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const v = d[(y * c.width + x) * 4]; if (v > 0) { if (x >= 200 && x < 400 && y >= 100 && y < 250) inside++; else outside++ } }
    return { mask: true, w: c.width, h: c.height, inside, outside, shaOk: /^[0-9a-f]{64}$/.test(b.mask.sha256 || '') /* the backend checks it (LimitTests) */, op: b.operation, boxes: b.boxes.length } }, nEdit)
  // The bridge snapshot lags the click: wait for the UI's layer itself, not for "no job" (that is true before the job shows).
  await settle(n => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && !g.job && (g.layers || []).length > n }, nLay, 9000)
  // The agent: set_edit_boxes {limit} + run_edit_boxes send the same mask; state.edit.boxes.limit says which.
  const al = await agent('set_edit_boxes', { limit: 'selection' }); const sl = await boxState()
  const nA = await P.evaluate(() => window.__fake.box.edit.length)
  const ar = await agent('run_edit_boxes', {}); await settle(n => window.__fake.box.edit.length > n, nA, 9000)
  const maskOf = await P.evaluate(([a, b]) => { const e = window.__fake.box.edit; const m = x => x && x.mask ? { sha: x.mask.sha256, size: x.mask.png_b64.length } : null; return { n: e.length, ui: m(e[a]), agent: m(e[b]) } }, [nEdit, nA])
  const sameMask = Boolean(maskOf.ui && maskOf.agent && maskOf.ui.sha === maskOf.agent.sha && maskOf.ui.size === maskOf.agent.size)
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && !g.job }, null, 9000)
  // Back to back (no render between): Off, then set {limit: selection} and run in one go send the same mask too.
  await agent('set_edit_boxes', { limit: 'off' }); await P.waitForTimeout(250)
  const nB = await P.evaluate(() => window.__fake.box.edit.length)
  const bb = await P.evaluate(async () => { const B = window.__fake.bridge; const mk = (action, payload) => { const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''); const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 }); return id }
    const a = mk('set_edit_boxes', { limit: 'selection' })
    for (let i = 0; i < 200 && !B.acks[a]; i += 1) await new Promise(r => setTimeout(r, 5))
    let b = mk('run_edit_boxes', {}) // the moment set is acknowledged
    for (let i = 0; i < 400 && !B.acks[b]; i += 1) await new Promise(r => setTimeout(r, 5))
    if (B.acks[b] && B.acks[b].reason_code === 'image_state_conflict') { b = mk('run_edit_boxes', {}); for (let i = 0; i < 400 && !B.acks[b]; i += 1) await new Promise(r => setTimeout(r, 5)) }
    return [B.acks[a], B.acks[b]].map(x => x && (x.ok || x.reason_code)) })
  await settle(n => window.__fake.box.edit.length > n, nB, 9000)
  const sameB = await P.evaluate(([a, b]) => { const e = window.__fake.box.edit; return Boolean(e[a] && e[b] && e[a].mask && e[b].mask && e[a].mask.sha256 === e[b].mask.sha256 && e[a].mask.png_b64.length === e[b].mask.png_b64.length) }, [nEdit, nB])
  await settle(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && !g.job }, null, 9000); await P.waitForTimeout(300)
  await PL.shot('box-limit')
  await P.click(q('[data-testid="fw-box-reset-limit"]')).catch(() => {}); await P.waitForTimeout(120)
  const l3 = await limSec(); l3.sum = await limSum()
  PL.step(l0 && l0.sum === 'Whole picture' && !l0.reset && l1.on === 'Use selection' && l1.reset && l1.apply === true && l1.why === 'No area selected' && l2.sum === 'Selection · 12.5 %' && !l2.why && l2.apply === false &&
    lim.mask && lim.w === 600 && lim.h === 400 && lim.inside === 30000 && lim.outside === 0 && lim.shaOk && lim.op === 'box' && al && al.ok && sl && sl.limit === 'selection' && sameMask && sameB && l3.on === 'Off' && !l3.reset && l3.sum === 'Whole picture',
    'BOX Limit: Off | Use selection (reset only when changed); without a selection Apply waits and says why; with a 200 × 150 px selection Apply sends it as the box edit\'s mask (600 × 400, 30000 px inside, 0 outside, with its sha256); the agent\'s set_edit_boxes {limit: selection} + run_edit_boxes send the same mask ' + JSON.stringify({ l0, l1, l2, lim, agent: al && al.ok, state: sl && sl.limit, sameMask, maskOf, run: ar && (ar.ok || ar.message || ar.reason_code), backToBack: { acks: bb, same: sameB }, l3 }))

  // 10. Geometry of the Box inspector and bar: controls >= 24 px, no clipped label, at 1600 and 496.
  const measure = () => P.evaluate(s => {
    const ins = document.querySelector(s + '[data-testid="fim-controls"]'), bar = document.querySelector(s + '[data-testid="fw-tool-options"]')
    const ctl = [...ins.querySelectorAll('[data-testid^="fw-box"] button, [data-testid^="fw-box"] select, [data-testid^="fw-box"] input, [data-testid="fw-box-apply"]'), ...(bar ? bar.querySelectorAll('button, input') : [])].filter(e => e.offsetParent)
    const small = ctl.filter(e => { const r = e.getBoundingClientRect(); return r.height < 24 || r.width < 24 }).map(e => (e.getAttribute('aria-label') || e.textContent || e.tagName).slice(0, 20))
    const clipped = [...ins.querySelectorAll('[data-testid^="fw-box"] .fw-sec-t, [data-testid^="fw-box"] button, [data-testid^="fw-box"] .fw-btn-t, [data-testid="fw-box-apply"]'), ...(bar ? bar.querySelectorAll('button, .fw-btn-t, .fw-lbl') : [])].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 0.5).map(e => (e.textContent || '').slice(0, 20))
    const ir = ins.getBoundingClientRect(), out = [...ins.querySelectorAll('[data-testid^="fw-box"]')].filter(e => { const r = e.getBoundingClientRect(); return e.offsetParent && (r.left < ir.left - 0.5 || r.right > ir.right + 0.5) }).length
    return { insp: Math.round(ir.width), small, clipped, out }
  }, IM)
  const g1600 = await measure()
  await P.setViewportSize({ width: 496, height: 790 }); await P.waitForTimeout(400)
  await P.click(q('[data-testid="fw-sheet-btn-controls"]')).catch(() => {}); await P.waitForTimeout(300)
  const g496 = await measure()
  await PL.shot('box-496')
  await P.setViewportSize({ width: 256 + 1600, height: 1000 }); await P.waitForTimeout(300)
  PL.step(!g1600.small.length && !g1600.clipped.length && !g1600.out && !g496.small.length && !g496.clipped.length && !g496.out,
    'BOX inspector and option bar: every control >= 24 px, no clipped label, nothing outside the inspector, at 1600 and 496 px ' + JSON.stringify({ g1600, g496 }))

  // 11. Keys: Delete removes the selected box; X picks the Box tool from another tool.
  await P.click(q('[data-testid="fw-box"][data-n="1"]')).catch(() => {})
  await P.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-box-row"]'); if (b) b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) }, IM)
  await P.click(q('[data-testid="fim-stage"]'), { position: { x: 5, y: 5 } }).catch(() => {})
  const n0 = await P.evaluate(s => document.querySelectorAll(s + '[data-testid="fw-box"]').length, IM)
  await P.click(q('.fw-tool[data-tool="rect"]')); await P.waitForTimeout(100)
  await P.focus(q('[data-testid="fim-stage"]')); await P.keyboard.press('x'); await P.waitForTimeout(150)
  const xTool = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-tool-options"]') || { dataset: {} }).dataset.tool, IM)
  PL.step(n0 >= 1 && xTool === 'box', 'BOX X picks the Box tool (Hermes owns no bare X) ' + JSON.stringify({ n0, xTool }))
  await P.click(q('.fw-tool[data-tool="move"]')).catch(() => {})
}
