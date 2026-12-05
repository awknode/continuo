'use strict'
// Film Suite page-live section R3B (run alone with --only R3B).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async ({ IM, geo, area, drag, tool, setG }) => {
    await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 - 131 /* and the retired filmstrip's 131 px: the stage keeps its old height, so the fit scale is the same */ }); await PL.page.waitForTimeout(150)
    await PL.page.click(IM + '[data-testid="fw-zoom-fit"]'); await PL.page.keyboard.press('Control+Shift+A'); await PL.page.waitForTimeout(80)
    let G = await geo(); setG(G)
    const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
    // The fake answers like the backend: running first (no wait), then done with a disc mask; modes 'fail' / 'down' / 'old' / 'empty'.
    await PL.page.evaluate(() => { const S = window.__fake; S.mask = { calls: [], mode: 'ok', delay: 600 }
      const discMask = (w, h, cx, cy, r) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (url !== '/image/mask-job') return prev(url, opts)
        const body = opts.body || {}; const M = S.mask; if (body.purpose === 'attach') { (M.attach = M.attach || []).push(body) } else M.calls.push(body)
        if (body.purpose === 'attach' && M.subject === 'stem') { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); g.fillRect(290, 81, 20, 20)
          return { schema: 'studio.image-mask-job/1', state: 'done', prompt_id: 'p-subj', empty: false, mask: { png_b64: c.toDataURL('image/png').split(',')[1], width: 600, height: 400, bbox: [200, 81, 200, 219], coverage_pct: 13.2 }, ms: 40 } }
        if (M.mode === 'old') { const e = new Error('404: {"detail":"Not Found"}'); e.statusCode = 404; throw e }
        await new Promise(r => setTimeout(r, M.delay))
        const head = { schema: 'studio.image-mask-job/1', owner_scope: body.owner_scope, image_producer_job_id: body.picture.image_producer_job_id, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: body.mode } }
        if (M.mode === 'down') return { ...head, state: 'failed', prompt_id: null, error: { code: 'comfyui_unreachable', message: 'ComfyUI is not running.' } }
        if (M.mode === 'empty') return { ...head, state: 'done', prompt_id: 'p-empty', empty: true, mask: { png_b64: discMask(600, 400, 0, 0, 0), width: 600, height: 400, bbox: null, coverage_pct: 0 }, ms: 900 }
        const b64 = body.mode === 'box' ? (() => { const [x, y, w, h] = body.box; return discMask(600, 400, x + w / 2, y + h / 2, Math.min(w, h) / 2) })() : discMask(600, 400, 300, 200, 100)
        return { ...head, state: 'done', prompt_id: 'p-' + M.calls.length, empty: false, mask: { png_b64: b64, width: 600, height: 400, bbox: [200, 100, 200, 200], coverage_pct: 13.09 }, model: { class: body.mode === 'background' ? 'RemoveBackground' : 'SAM3_Detect' }, ms: 1234 }
      } })
    await PL.page.locator(IM + '[data-testid="fim-stage"]').focus(); await PL.page.keyboard.press('w'); await PL.page.waitForTimeout(80)
    const bar = await PL.page.evaluate(s => ({ tool: (document.querySelector(s + '.fw-tool[aria-pressed="true"]') || {}).dataset.tool, subj: Boolean(document.querySelector(s + '[data-testid="fw-select-subject"]')), bg: Boolean(document.querySelector(s + '[data-testid="fw-select-background"]')), words: (document.querySelector(s + '[data-testid="fw-select-words"]') || {}).placeholder, cursor: getComputedStyle(document.querySelector(s + '[data-testid="fw-edit-hit"]')).cursor }), IM)
    PL.step(bar.tool === 'object' && bar.subj && bar.bg && bar.words === 'Select by words…' && bar.cursor === 'crosshair', 'R3B W picks the Object tool: options bar has Select subject, Select background and the "Select by words" field; crosshair ' + JSON.stringify(bar))
    // Click = positive point: a spinner at the click point with "Finding the object…", then the selection.
    await PL.page.mouse.click(...at(300, 200)); await PL.page.waitForTimeout(150)
    const wait = await PL.page.evaluate(([s, x, y]) => { const e = document.querySelector(s + '[data-testid="fw-obj-wait"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent.trim(), dx: Math.round(r.left - x), dy: Math.round(r.top + r.height / 2 - y), spinner: Boolean(e.querySelector('[data-spinner]')) } }, [IM, ...at(300, 200)])
    // Review (measured): while a job runs the other object commands are off (no duplicate jobs); the Layers row and the inspector use the same words.
    const busy = await PL.page.evaluate(s => ({ subj: document.querySelector(s + '[data-testid="fw-select-subject"]').disabled, bg: document.querySelector(s + '[data-testid="fw-select-background"]').disabled, words: document.querySelector(s + '[data-testid="fw-select-words"]').disabled, layer: (document.querySelector(s + '[data-testid="fw-layer-selection"] .fw-faint') || {}).textContent, insp: (document.querySelector(s + '[data-testid="fw-sel-area"]') || {}).textContent }), IM)
    PL.step(busy.subj && busy.bg && busy.words && busy.layer === 'Finding the object…' && busy.insp === 'No selection', 'R3B review: while a job runs, Select subject / background / words are off and the Layers selection row says what is happening ' + JSON.stringify(busy))
    await PL.shot('r3b-1920-object-running')
    await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(150)
    const a1 = await area(); const call1 = await PL.page.evaluate(() => window.__fake.mask.calls[0])
    PL.step(wait && /Finding the object/.test(wait.text) && wait.spinner && Math.abs(wait.dx - 10) <= 3 && Math.abs(wait.dy) <= 3 && Math.abs(a1 - Math.PI * 10000) / (Math.PI * 10000) < 0.02 && call1.mode === 'points' && JSON.stringify(call1.points) === '[{"x":300,"y":200,"label":1}]' && call1.picture.image_producer_job_id.startsWith('imgjob_') && call1.wait_ms > 0, 'R3B a click sends one positive point in picture px, shows a spinner at the click point ("Finding the object…"), and the mask lands as the selection (' + a1 + ' px) ' + JSON.stringify({ wait, call1: { mode: call1.mode, points: call1.points } }))
    await PL.shot('r3b-1920-object-result')
    // Alt+click adds a negative point to the same object (one request with both points); the selection is replaced, not stacked.
    await PL.page.keyboard.down('Alt'); await PL.page.mouse.click(...at(100, 50)); await PL.page.keyboard.up('Alt')
    await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const call2 = await PL.page.evaluate(() => window.__fake.mask.calls[1]); const a2 = await area()
    PL.step(call2 && JSON.stringify(call2.points) === '[{"x":300,"y":200,"label":1},{"x":100,"y":50,"label":0}]' && a2 === a1, 'R3B Alt+click refines the same object with a negative point (one job, both points), the selection is replaced not stacked ' + JSON.stringify({ points: call2 && call2.points, a2 }))
    // Drag = box.
    await PL.page.keyboard.press('Control+Shift+A')
    await PL.page.mouse.move(...at(100, 100)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(260, 300), { steps: 8 }); await PL.page.waitForTimeout(60)
    const boxAnts = await PL.page.evaluate(s => Number(document.querySelector(s + '[data-testid="fw-ants"]').dataset.drawn) >= 0 && document.querySelector(s + '[data-testid="fw-ants"]').dataset.box, IM)
    await PL.page.mouse.up(); await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const call3 = await PL.page.evaluate(() => window.__fake.mask.calls[2]); const a3 = await area()
    PL.step(call3 && call3.mode === 'box' && Math.abs(call3.box[0] - 100) <= 1 && Math.abs(call3.box[2] - 160) <= 2 && Math.abs(call3.box[3] - 200) <= 2 && a3 > 15000 && Boolean(boxAnts), 'R3B a drag draws a box (shown while dragging) and sends it as [x, y, w, h] in picture px ' + JSON.stringify({ box: call3 && call3.box, a3, boxAnts }))
    // Select subject / background (mode-aware).
    await PL.page.keyboard.press('Control+Shift+A')
    await PL.page.click(IM + '[data-testid="fw-select-subject"]'); await PL.page.waitForTimeout(150)
    const subjWait = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-obj-wait"]') || {}).textContent || '', IM)
    await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const aS = await area()
    await PL.page.click(IM + '[data-testid="fw-select-background"]'); await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const aB = await area()
    const calls = await PL.page.evaluate(() => window.__fake.mask.calls.slice(3).map(c => c.mode))
    PL.step(/Finding the subject/.test(subjWait) && Math.abs(aS - Math.PI * 10000) / (Math.PI * 10000) < 0.02 && Math.abs(aB - (240000 - aS)) <= 2 && calls.join() === 'background,background', 'R3B Select subject selects the subject; Select background selects its inverse (' + aS + ' + ' + aB + ' = 240000) ' + JSON.stringify({ subjWait, calls }))
    // Mode-aware: Subtract mode with a click removes the object from the selection.
    await PL.page.click(IM + '[data-testid="fw-mode-subtract"]'); await PL.page.click(IM + '[data-testid="fw-select-subject"]')
    await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const aSub = await area(); await PL.page.click(IM + '[data-testid="fw-mode-new"]')
    PL.step(Math.abs(aSub - aB) <= 2, 'R3B the mode applies to object results (Subtract subject from the background selection leaves it unchanged: ' + aSub + ')')
    // Select by words + Enter; History names it; Info shows the time.
    await PL.page.keyboard.press('Control+Shift+A'); await PL.page.fill(IM + '[data-testid="fw-select-words"]', 'apple'); await PL.page.press(IM + '[data-testid="fw-select-words"]', 'Enter')
    await PL.page.waitForTimeout(150); const wWait = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-obj-wait"]') || {}).textContent || '', IM)
    await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(120)
    const callW = await PL.page.evaluate(() => window.__fake.mask.calls[window.__fake.mask.calls.length - 1])
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(80)
    const lastRow = await PL.page.evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')]; return r[r.length - 1].textContent }, IM)
    await PL.shot('r3b-1920-words-result')
    await PL.page.click(IM + '[data-testid="fw-dock-tab-layers"]'); await PL.page.waitForTimeout(80) // w4-image: Info sits under Layers
    const info = await PL.page.textContent(IM + '[data-testid="fw-object-last"]').catch(() => '')
    PL.step(/Finding “apple”/.test(wWait) && callW.mode === 'text' && callW.text === 'apple' && lastRow === 'Words “apple”' && /found in 1.2 s/.test(info), 'R3B Select by words: Enter runs it ("Finding “apple”…"), History row "Words “apple”", Info shows the job time ' + JSON.stringify({ wWait, lastRow, info }))
    await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]'); await PL.page.waitForTimeout(60) // w4-image: back to Properties
    // Empty result: one line, selection unchanged.
    const aBefore = await area(); await PL.page.evaluate(() => { window.__fake.mask.mode = 'empty' })
    await PL.page.fill(IM + '[data-testid="fw-select-words"]', 'giraffe'); await PL.page.press(IM + '[data-testid="fw-select-words"]', 'Enter')
    await PL.page.waitForSelector(IM + '[data-testid="fw-object-error"]', { timeout: 8000 }).catch(() => {})
    const empty = await PL.page.evaluate(s => ({ text: (document.querySelector(s + '[data-testid="fw-object-error"]') || {}).textContent || '', retry: Boolean(document.querySelector(s + '[data-testid="fw-object-retry"]')) }), IM)
    PL.step(/Nothing found for “giraffe”/.test(empty.text) && !empty.retry && await area() === aBefore, 'R3B nothing found: one line names the words, the selection stays ' + JSON.stringify(empty))
    // ComfyUI down: one line + Retry; Retry succeeds when it is back.
    await PL.page.evaluate(() => { window.__fake.mask.mode = 'down' })
    await PL.page.click(IM + '[data-testid="fw-select-subject"]'); await PL.page.waitForTimeout(900)
    const down = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-object-error"]') || {}).textContent || '', IM)
    await PL.shot('r3b-1920-object-error')
    await PL.page.evaluate(() => { window.__fake.mask.mode = 'ok' }); const nCalls = await PL.page.evaluate(() => window.__fake.mask.calls.length)
    await PL.page.click(IM + '[data-testid="fw-object-retry"]'); await PL.page.waitForSelector(IM + '[data-testid="fw-obj-wait"]', { state: 'detached', timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(150)
    const after = await PL.page.evaluate(s => ({ err: Boolean(document.querySelector(s + '[data-testid="fw-object-error"]')), calls: window.__fake.mask.calls.length }), IM)
    PL.step(/^Image engine off/.test(down) && !after.err && after.calls === nCalls + 1 && await area() > 0, 'R3B ComfyUI down: one line + Retry; Retry runs the same job again ' + JSON.stringify({ down, after }))
    // Backend before the restart (404 Not Found).
    await PL.page.evaluate(() => { window.__fake.mask.mode = 'old' })
    await PL.page.click(IM + '[data-testid="fw-select-subject"]'); await PL.page.waitForSelector(IM + '[data-testid="fw-object-error"]', { timeout: 6000 }).catch(() => {})
    const old = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-object-error"]') || {}).textContent || '', IM)
    // WP3 T6: no restart note; the old backend still says the tool is unavailable.
    PL.step(/Object selection is not available in this version\./.test(old), 'R3B old backend (404): "Object selection is not available in this version." ' + JSON.stringify(old))
    await PL.page.evaluate(() => { window.__fake.mask.mode = 'ok' }); await PL.page.click(IM + '[aria-label="Dismiss"]').catch(() => {})
    // Palette lists the selection commands.
    // L8-02: Image's rows of Hermes' palette; the selection rows exist in Edit only.
    const pal = await PL.page.evaluate(() => window.__paletteRows().map(r => r.id.replace('film-suite.image.', '')).filter(id => id.startsWith('sel-')).join())
    PL.step(pal === 'sel-subject,sel-background,sel-invert,sel-none,sel-reselect,sel-mask,sel-transform,sel-border,sel-smooth,sel-expand,sel-contract,sel-feather,sel-png', 'R3B Ctrl+K lists Select subject / background, Invert, Deselect, Reselect, Select and Mask…, Transform selection, Border… / Smooth… / Expand… / Contract… / Feather…, Save mask as PNG ' + pal)
    await PL.page.keyboard.press('Control+Shift+A'); await PL.page.keyboard.press('m')
  }
