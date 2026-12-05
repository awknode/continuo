'use strict'
// Film Suite page-live section W10Image (--only W10Image), lane w10-image: the Image page (Create, Edit + Box)
// brought to its approved board (E19 / G1 correction). One block per audit row; every block measures
// at 1600x1000 and in the 496x790 pane, and the look rows in light and dark. No fixed waits (wait ratchet 0).
module.exports = PL => async () => {
  const P = PL.page
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const THEMES = require('./music-themes.cjs')
  const settle = (fn, arg, ms = 6000) => P.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  const paint = mode => P.evaluate(vars => { document.querySelectorAll('style[data-im-theme]').forEach(e => e.remove()); if (!vars) return; const st = document.createElement('style'); st.dataset.imTheme = 'x'; st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}'; document.head.appendChild(st) }, mode ? THEMES[mode] : null)
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  const open = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await P.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await P.fill(q('textarea[aria-label="Prompt"]'), 'a lighthouse on a headland at dusk')
    await P.click(q('[data-testid="fim-generate"]'))
    await P.waitForSelector(q('[data-testid="image-result"] img'), { timeout: 10000 }).catch(() => {})
  }

  for (const vp of SIZES) {
    const W = vp.width
    await open(vp)

    // ---- item 1: the mode row is Create | Edit; Compare is a view toggle beside the zoom ----
    const m1 = () => P.evaluate(s => {
      const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
      const ws = [...document.querySelectorAll(s + '[data-testid="fw-workspace"] button')].filter(vis).map(b => b.textContent.trim())
      const cmp = document.querySelector(s + '[data-testid="fw-bar"] [data-testid="fw-view-compare"]')
      const zoom = document.querySelector(s + '[data-testid="fw-bar"] .fw-zoom')
      const host = cmp ? (cmp.closest('.fw-view-cmp') || cmp) : null
      return { ws, cmp: vis(cmp), label: cmp ? cmp.getAttribute('aria-label') : null, pressed: cmp ? cmp.getAttribute('aria-pressed') : null, title: host ? host.title || cmp.title : '',
        besideZoom: Boolean(host && zoom && host.nextElementSibling === zoom), dataWs: (document.querySelector(s + '[data-testid="fim"]') || { dataset: {} }).dataset.ws }
    }, IM)
    const a = await m1()
    await PL.shot(`w10-image-mode-${W}`)
    PL.step(JSON.stringify(a.ws) === '["Create","Edit"]' && a.cmp && a.label === 'Compare' && a.pressed === 'false' && a.besideZoom && a.dataWs === 'generate',
      `W10 IMAGE ${W} item 1: the mode row holds only Create | Edit; Compare is a view toggle right before the zoom ` + JSON.stringify(a))
    if (a.cmp) {
      await P.click(q('[data-testid="fw-view-compare"]'))
      await settle(s => (document.querySelector(s + '[data-testid="fim"]') || { dataset: {} }).dataset.ws === 'compare', IM)
      const b = await m1()
      await PL.shot(`w10-image-compare-${W}`)
      await P.click(q('[data-testid="fw-view-compare"]'))
      await settle(s => (document.querySelector(s + '[data-testid="fim"]') || { dataset: {} }).dataset.ws === 'generate', IM)
      const c = await m1()
      PL.step(b.dataWs === 'compare' && b.pressed === 'true' && JSON.stringify(b.ws) === '["Create","Edit"]' && c.dataWs === 'generate' && c.pressed === 'false',
        `W10 IMAGE ${W} item 1: the Compare toggle opens Compare and a second press goes back to Create ` + JSON.stringify({ on: b, off: c }))
    } else PL.step(false, `W10 IMAGE ${W} item 1: no Compare view toggle to press`)
  }
  await paint(null)

  // ---- Create (item 6, 7, 8): footer × N + time line, section order, Sampling collapsed, header radius, 496 reach, one primary ----
  const createLook = () => P.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]'))
    const gen = root.querySelector('[data-testid="fim-generate"]'); const foot = gen ? gen.parentElement : null
    const nSel = foot ? [...foot.querySelectorAll('select')].find(x => /^× \d+$/.test((x.options[x.selectedIndex] || {}).textContent || '')) : null
    const line = root.querySelector('[data-testid="fim-run-line"]')
    const order = [...root.querySelectorAll('[data-testid="image-workbench-body"] > section.fw-sec, [data-testid="image-workbench-body"] > .fim-model')].map(e => e.classList.contains('fim-model') ? 'Model' : (e.querySelector('.fw-sec-t') || {}).textContent)
    const samp = root.querySelector('[data-testid="fim-sampling"]')
    const heads = [...root.querySelectorAll('[data-testid="image-workbench-body"] .fw-sec-h')].filter(vis).map(h => parseFloat(getComputedStyle(h).borderTopLeftRadius))
    const probe = document.createElement('button'); probe.className = 'fw-btn fw-btn-primary'; probe.style.cssText = 'position:fixed;left:-99px'; root.appendChild(probe); const acc = getComputedStyle(probe).backgroundColor; probe.remove()
    const prim = [...root.querySelectorAll('button')].filter(b => vis(b) && getComputedStyle(b).backgroundColor === acc).map(b => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 16))
    const tabs = root.querySelector('[data-testid="fim-insp-tabs"]'), model = root.querySelector('[data-testid="fim-model"]')
    return { nSel: nSel ? [...nSel.options].map(o => o.textContent).slice(0, 3).join(',') : null, nH: nSel ? Math.round(nSel.getBoundingClientRect().height) : 0, line: line && vis(line) ? line.textContent : null,
      order: order.join(' · '), sampOpen: samp ? !samp.classList.contains('is-collapsed') : null, sampSum: samp ? ((samp.querySelector('.fw-sec-sum') || {}).textContent || '') : '',
      heads: [...new Set(heads)], prim, tabs: vis(tabs), model: vis(model), hidden1px: [...root.querySelectorAll('[data-testid="fw-bar"] *')].filter(e => e.clientWidth > 0 && e.scrollWidth > 10 * e.clientWidth).length, hiddenWhat: [...root.querySelectorAll('[data-testid="fw-bar"] *')].filter(e => e.clientWidth > 0 && e.scrollWidth > 10 * e.clientWidth).map(e => String(e.className || e.tagName).slice(0, 40) + ' ' + e.clientWidth + '/' + e.scrollWidth) }
  }, IM)
  for (const vp of SIZES) {
    const W = vp.width
    await open(vp)
    await P.evaluate(() => { const now = Date.now() / 1000; window.__fake.extraJobs = [12, 14, 9].map((d, i) => ({ module: 'image', job_id: 'imgjob_' + '9'.repeat(31) + i, state: 'done', raw_state: 'published', label: 'Timed take ' + i, target_id: 'krea2-turbo', created_at: now - 600, started_at: now - 600 + i * 60, finished_at: now - 600 + i * 60 + d, error: null })).concat([{ module: 'image', job_id: 'imgjob_' + '8'.repeat(32), state: 'done', raw_state: 'published', label: 'Imported picture', target_id: 'filmsuite-import-v1', created_at: now - 30, started_at: now - 30, finished_at: now - 29, error: null }]) })
    await settle(s => Boolean(document.querySelector(s + '[data-testid="fim-generate"]')), IM, 9000) // w35-ui GEM-220: no run line to wait for
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await P.mouse.move(1, 1)
      const c = await createLook()
      await PL.shot(`w10-image-create-${W}-${mode}`)
      // Design change w35-ui GEM-220 (not a weakened check): the artist dropped "Local · about 12 s"; the footer
      // is Generate × N like the other pages' (the estimate stays on the Jobs chip, W25Imgfix 1b).
      PL.step(c.nSel === '× 1,× 2,× 3' && c.nH >= 24 && c.line === null,
        `W10 IMAGE ${W} ${mode} item 6: the Create footer holds Generate × N and no time line ` + JSON.stringify({ nSel: c.nSel, nH: c.nH, line: c.line }))
      if (W === 1600) PL.step(c.order === 'Model · Prompt · References · Generation · Style · LoRA · Sampling' && c.sampOpen === false && /steps/.test(c.sampSum),
        `W10 IMAGE ${W} ${mode} item 6: sections in the board order, Sampling collapsed with its summary ` + JSON.stringify({ order: c.order, sampOpen: c.sampOpen, sampSum: c.sampSum }))
      PL.step((W === 496 || (c.heads.length > 0 && c.heads.every(r => r >= 2 && r <= 4))) && c.hidden1px === 0 && (W === 1600 || (c.tabs && c.model)),
        `W10 IMAGE ${W} ${mode} item 7: section headers radius 2-4 px, no hidden 1-px prose box in the bar${W === 496 ? ', inspector tabs and model row reachable at 496' : ''} ` + JSON.stringify({ heads: c.heads, hidden1px: c.hidden1px, hiddenWhat: c.hiddenWhat, tabs: c.tabs, model: c.model }))
      PL.step(c.prim.length === 1 && c.prim[0] === 'Generate', `W10 IMAGE ${W} ${mode} item 8: one accent-painted button in Create (Generate) ` + JSON.stringify(c.prim))
    }
    await paint(null)
    await P.evaluate(() => { window.__fake.extraJobs = [] })
  }

  // ---- Edit + Box (items 2, 3, 4, 5, 8) ----
  const boxFakes = () => P.evaluate(() => {
    const op = { available: true }
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'qwen-image-2.1', variant: 'edit-pe-v3', label: 'Qwen-Image 2.1 Edit', operations: { fill: op, replace: op, remove: op } },
      { family: 'flux3-klein', variant: 'edit-distilled', label: 'FLUX.3 Klein Edit', operations: { fill: op, replace: op, remove: op, box: { available: true, method: 'native_boxes', move: false, variants_max: 4, refs_max: 0 } } },
      { family: 'flux2-klein', variant: 'edit-9b-kv', label: 'FLUX.2 Klein Edit', operations: { fill: op, replace: op, remove: op, box: { available: true, method: 'boxes_to_mask', move: false, variants_max: 4, refs_max: 0 } } }] }
    const prev = window.fakeRest
    if (!prev.__w10) { window.fakeRest = async (url, opts = {}) => (url.startsWith('/image/edit/capabilities') ? JSON.parse(JSON.stringify(caps)) : prev(url, opts)); window.fakeRest.__w10 = true }
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] }
  })
  const boxLook = () => P.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]'))
    const r = e => e ? e.getBoundingClientRect() : null
    const body = root.querySelector('[data-testid="image-workbench-body"]')
    const blocks = body ? [...body.children].filter(vis).map(e => e.dataset.testid || e.className) : []
    const move = root.querySelector('[data-testid="fw-box-intent"] [data-intent="move"]')
    const moveWrap = move ? (move.closest('.fw-seg-item') || move) : null
    const rowSel = root.querySelector('[data-testid="fw-box-row"] select')
    const mo = rowSel ? [...rowSel.options].find(o => o.value === 'move') : null
    const bar = root.querySelector('[data-testid="fw-bar"]'), opts = root.querySelector('[data-testid="fw-tool-options"]'), insp = root.querySelector('[data-testid="fim-controls"]')
    const undo = root.querySelector('[data-testid="fw-bar"] [data-testid="fw-undo"]'), redo = root.querySelector('[data-testid="fw-bar"] [data-testid="fw-redo"]'), title = root.querySelector('[data-testid="fw-bar"] [data-testid="fw-doc-title"]')
    const probe = document.createElement('button'); probe.className = 'fw-btn fw-btn-primary'; probe.style.cssText = 'position:fixed;left:-99px'; root.appendChild(probe); const acc = getComputedStyle(probe).backgroundColor; probe.remove()
    const prim = [...root.querySelectorAll('button')].filter(b => vis(b) && getComputedStyle(b).backgroundColor === acc).map(b => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 16))
    const ob = r(opts), ib = r(insp), bb = r(bar)
    return { first: blocks[0] || null, blocks: blocks.slice(0, 5).join(','), model: (() => { const m = body && body.querySelector('[data-testid="fw-op-model"]'); return m ? { name: (m.querySelector('select') || {}).value || '', local: /Local/.test(m.textContent), files: Boolean(m.querySelector('[data-testid="fw-op-model-files"]')) } : null })(),
      refs: vis(root.querySelector('[data-testid="fim-controls"] [data-testid="fw-refs"]')),
      move: move ? { disabled: move.disabled, title: moveWrap.title || '' } : null, rowMove: mo ? { disabled: mo.disabled } : null,
      undo: undo ? { vis: vis(undo), dis: undo.disabled || undo.getAttribute('aria-disabled') === 'true', label: undo.getAttribute('aria-label') } : null, redo: redo ? { vis: vis(redo), dis: redo.disabled || redo.getAttribute('aria-disabled') === 'true' } : null, /* Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled, not disabled */ title: title && vis(title) ? title.textContent : null,
      optsRight: ob ? Math.round(ob.right) : null, optsLeft: ob ? Math.round(ob.left) : null, inspLeft: ib ? Math.round(ib.left) : null, barRight: bb ? Math.round(bb.right) : null, inspBelow: Boolean(ib && bb && ib.top >= bb.bottom - 1),
      barOver: bar ? bar.scrollWidth - bar.clientWidth : null, optsOver: opts ? opts.scrollWidth - opts.clientWidth : null, prim,
      nat: (() => { const o = root.querySelector('[data-testid="fw-layer-original"] .fw-faint'); return o ? o.textContent.split(' · ')[0] : '' })(),
      hist: [...root.querySelectorAll('[data-testid="fw-sel-hist-row"]')].findIndex(x => x.getAttribute('aria-current') === 'true') }
  }, IM)
  for (const vp of SIZES) {
    const W = vp.width
    await boxFakes(); await open(vp); await boxFakes()
    await P.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await P.click(q('[data-ws="edit"]'))
    await settle(s => document.querySelector(s + '[data-testid="fw-layer-original"]'), IM)
    // item 4: Undo / Redo in the bar on the Edit history (Select all = one step).
    await P.focus(q('[data-testid="fim-stage"]')); await P.keyboard.press('Control+A')
    await settle(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].length >= 2, IM)
    const u0 = await boxLook()
    if (u0.undo && !u0.undo.dis) await P.click(q('[data-testid="fw-undo"]'))
    await settle(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].findIndex(x => x.getAttribute('aria-current') === 'true') === 0, IM, 3000)
    const u1 = await boxLook()
    if (u1.redo && !u1.redo.dis) await P.click(q('[data-testid="fw-redo"]'))
    await settle(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].findIndex(x => x.getAttribute('aria-current') === 'true') === 1, IM, 3000)
    const u2 = await boxLook()
    PL.step(Boolean(u0.undo && u0.redo) && u0.undo.vis && !u0.undo.dis && u0.redo.dis && u0.hist === 1 && u1.hist === 0 && !u1.redo.dis && u2.hist === 1 && /^.+ · \d+ × \d+$/.test(u0.title || '') && u0.title.endsWith(` · ${u0.nat}`),
      `W10 IMAGE ${W} item 4: the bar has "<name> · W × H" (the picture's own size), Undo and Redo on the Edit history (Select all, Undo, Redo) ` + JSON.stringify({ title: u0.title, undo: u0.undo, redo: u0.redo, hist: [u0.hist, u1.hist, u2.hist] }))
    await P.click(q('.fw-tool[data-tool="box"]'))
    await settle(s => document.querySelectorAll(s + '[data-testid="fw-box-intent"] button').length >= 4, IM)
    if (W === 496) { await P.click(q('[data-testid="fw-sheet-btn-controls"]')).catch(() => {}); await settle(s => (document.querySelector(s + '[data-testid="fim"]') || { dataset: {} }).dataset.sheet === 'controls', IM, 3000) }
    await P.click(q('[data-testid="fw-box-add"]')).catch(() => {})
    await settle(s => document.querySelector(s + '[data-testid="fw-box-row"]'), IM)
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await P.mouse.move(1, 1)
      const b = await boxLook()
      await PL.shot(`w10-image-box-${W}-${mode}`)
      if (mode === 'dark') {
        PL.step(b.first === 'fw-op-model' && Boolean(b.model) && b.model.name === 'flux3-klein' && b.model.local && b.model.files && /fw-op-model,fw-box-prompt,fw-box-list,fw-refs/.test(b.blocks) && b.refs,
          `W10 IMAGE ${W} item 2: the Edit (Box) inspector starts with the model row (FLUX.3 Klein · Local · Model files), then Prompt, Boxes, References ` + JSON.stringify({ blocks: b.blocks, model: b.model, refs: b.refs }))
        PL.step(Boolean(b.move) && b.move.disabled && /Move/.test(b.move.title) && Boolean(b.rowMove) && b.rowMove.disabled,
          `W10 IMAGE ${W} item 3: Move is in the options bar and the box intent select, disabled with a tooltip (no box model answers move: true) ` + JSON.stringify({ move: b.move, rowMove: b.rowMove }))
        PL.step(W === 496 ? b.optsOver <= 1 && b.optsRight <= b.barRight + 1 : b.optsRight <= b.inspLeft + 1 && b.barOver <= 1 && b.optsOver <= 1,
          `W10 IMAGE ${W} item 5: the Box options bar fits over the picture ` + JSON.stringify({ optsLeft: b.optsLeft, optsRight: b.optsRight, inspLeft: b.inspLeft, barRight: b.barRight, barOver: b.barOver, optsOver: b.optsOver }))
      }
      PL.step(b.prim.length === 1 && b.prim[0] === 'Apply', `W10 IMAGE ${W} ${mode} item 8: one accent-painted button in Edit + Box (Apply) ` + JSON.stringify(b.prim))
    }
    await paint(null)
    if (W === 1600) {
      // item 5 at every width 1024..1600 (Edit + Box)
      const fits = []
      for (const w of [1440, 1280, 1156, 1024]) {
        await P.setViewportSize({ width: w, height: 900 })
        await settle(x => { const o = document.querySelector(x[0] + '[data-testid="fw-tool-options"]'); return o && Math.abs(window.innerWidth - x[1]) < 1 }, [IM, w], 2000)
        const g = await boxLook(); fits.push([w, g.optsRight, g.inspBelow ? g.barRight : g.inspLeft, g.barOver, g.optsOver])
      }
      PL.step(fits.every(([, r, l, bo, oo]) => r <= l + 1 && bo <= 1 && oo <= 1), 'W10 IMAGE item 5: the Box options bar ends left of the inspector (or inside the bar where the inspector sits under the picture) at 1440, 1280, 1156, 1024 [w, right, limit, barOver, optsOver] ' + JSON.stringify(fits))
    }
  }
  PL.frame = null
}
