'use strict'
// Film Suite page-live section W15IMG (--only W15Img), lane w15-img. Every step is red on the base bundle (27a8ac8c).
// Measured against DESIGN.md §2 (Bar, Page skeleton) and the register rows IMG-111, IMG-114, IMG-117, GEM-049.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const fresh = async (size = { width: 1600, height: 1000 }) => {
    PL.frame = null
    await P().setViewportSize(size)
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  }
  const generate = async () => {
    await P().fill(q('textarea[aria-label="Prompt"]'), 'a quay at dawn, 35mm')
    await P().click(q('[data-testid="fim-generate"]'))
    await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, { timeout: 15000 })
  }
  const settled = () => P().waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || (a.effect && a.effect.getTiming().iterations === Infinity)), null, { timeout: 8000 })
  // The bar as DESIGN.md §2 measures it: height, the document name, Undo/Redo, framed actions.
  const bar = () => P().evaluate(s => {
    const b = document.querySelector(s + '[data-testid="fw-bar"]'); if (!b) return null
    const br = b.getBoundingClientRect()
    const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inBar: r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5 && r.width > 0, icon: Boolean(el.querySelector('svg')), title: el.title, text: el.textContent.trim() } }
    const title = b.querySelector('[data-testid="fw-doc-title"]')
    // A framed action: a visible border on a button that is no selector (aria-haspopup) and no segment of a track.
    const framed = [...b.querySelectorAll('button')].filter(x => x.getBoundingClientRect().width > 0 && !x.closest('.fw-seg') && !x.hasAttribute('aria-haspopup')).filter(x => {
      const cs = getComputedStyle(x); const w = parseFloat(cs.borderTopWidth) || 0
      const m = /rgba?\(([^)]+)\)/.exec(cs.borderTopColor); const alpha = m ? (m[1].split(',')[3] === undefined ? 1 : parseFloat(m[1].split(',')[3])) : 1
      return w > 0 && alpha > 0 && cs.borderTopStyle !== 'none'
    }).map(x => x.getAttribute('data-testid') || x.getAttribute('aria-label') || x.textContent.trim())
    return { h: Math.round(br.height), title: title && title.getBoundingClientRect().width > 0 ? title.textContent : null, undo: box(b.querySelector('[data-testid="fw-undo"]')), redo: box(b.querySelector('[data-testid="fw-redo"]')), framed, scrollW: b.scrollWidth - b.clientWidth }
  }, IM)
  const barOk = m => Boolean(m && m.h === 36 && m.title && m.undo && m.redo && m.undo.inBar && m.redo.inBar && m.undo.w === m.undo.h && m.redo.w === m.redo.h && m.undo.icon && m.redo.icon && !m.undo.text && !m.redo.text
    // Design change w36-disabled 1 Image (not a weakened check): an enabled side reads action + shortcut, an off side action · reason.
    && /^Undo( \((Ctrl\+Z|⌘Z)\)| · .+)$/.test(m.undo.title) && /^Redo( \((Ctrl\+Y|⇧⌘Z)\)| · .+)$/.test(m.redo.title) && m.framed.length === 0 && m.scrollW <= 0)

  // ---- Item 1 (IMG-111): document name + Undo/Redo icons in the bar, no framed actions; Create and Edit, 1600 and 496.
  for (const size of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    await fresh(size)
    await generate()
    await settled()
    const create = await bar()
    await P().click(q('[data-testid="fw-workspace"] [data-view="edit"]'))
    await P().waitForSelector(q('[data-testid="fim"][data-ws="edit"]'), { timeout: 8000 })
    await settled()
    const edit = await bar()
    PL.step(barOk(create) && barOk(edit) && /^a quay at dawn/i.test(create.title) && /· \d+ × \d+$/.test(edit.title),
      `W15IMG item 1 (IMG-111) at ${size.width}: the bar carries the document name and Undo/Redo as square ghost icons (Ctrl+Z / Ctrl+Y) inside the 36 px bar, 0 framed actions, in Create and Edit ${JSON.stringify({ create, edit })}`)
    await PL.shot(`w15img-1-bar-${size.width}`)
  }
  // ---- Item 2 (IMG-114): Edit without a picture is one designed empty stage: a drop target with one primary Open…,
  // no "No picture" sentence anywhere, an inspector without sections, no Export. Reference: Lightroom Develop / Photoshop
  // without a document (one empty canvas, Open; panels empty). Open… runs the import path (fake as routes/image import).
  const importFake = () => P().evaluate(() => {
    const S = window.__fake, prev = window.fakeRest
    S.imports = []; S.imported = {}
    window.hermesDesktop.getPathForFile = f => 'C:/Users/artist/Pictures/shoot/' + f.name
    window.hermesDesktop.selectPaths = async o => { (window.__picks = window.__picks || []).push(o); return ['C:/Users/artist/Pictures/shoot/opened.png'] }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/projects/image-producer/import') {
        S.imports.push(body)
        if (body.schema !== 'studio.image-import-request/1' || !/^imgop_[0-9a-f]{32}$/.test(body.operation_id || '') || (body.path == null) === (body.data_b64 == null)) return { error: { code: 'invalid_import', message: 'Needs exactly one of a file path or picture bytes' } }
        if (body.path && !(body.approved_roots || []).some(root => body.path.toLowerCase().startsWith(root.toLowerCase().replace(/\/$/, '') + '/'))) return { error: { code: 'path_refused', message: 'The file is outside the folders Continuo may read' } }
        const id = 'imgjob_' + (0xe0000 + S.imports.length).toString(16).padStart(32, '0')
        const c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d'); g.fillStyle = 'hsl(200,50%,50%)'; g.fillRect(0, 0, 240, 160)
        S.imported[id] = { mime_type: 'image/png', width: 240, height: 160, data_base64: c.toDataURL('image/png').split(',')[1] }
        return { schema: 'studio.image-producer-operation/1', kind: 'image_import_result', owner_scope: body.owner_scope, operation_id: body.operation_id, image_producer_job_id: id, state: 'published', replayed: false, width: 240, height: 160, imported: { file_name: body.path ? body.path.split('/').pop() : 'Pasted picture' }, render_spec: null }
      }
      if (url === '/projects/image-producer/picture' && S.imported[body.image_producer_job_id]) return { ...S.imported[body.image_producer_job_id], image_producer_job_id: body.image_producer_job_id }
      return prev(url, opts)
    }
  })
  const emptyEdit = () => P().evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]'))
    const probe = document.createElement('button'); probe.className = 'fw-btn fw-btn-primary'; probe.style.cssText = 'position:fixed;left:-99px'; root.appendChild(probe); const acc = getComputedStyle(probe).backgroundColor; probe.remove()
    const prim = [...root.querySelectorAll('button')].filter(b => vis(b) && getComputedStyle(b).backgroundColor === acc).map(b => b.getAttribute('data-testid') || b.textContent.trim())
    const stage = root.querySelector('[data-testid="fim-stage"]'), empty = root.querySelector('[data-testid="fw-edit-empty"]'), body = root.querySelector('[data-testid="image-workbench-body"]')
    const open = root.querySelector('[data-testid="fw-edit-open"]')
    const sr = stage.getBoundingClientRect(), orr = open ? open.getBoundingClientRect() : null
    return { ws: root.dataset.ws, noPicture: (root.innerText.match(/no picture/gi) || []).length, prim, openIn: Boolean(orr && orr.left >= sr.left && orr.right <= sr.right && orr.top >= sr.top && orr.bottom <= sr.bottom && open.closest('[data-testid="fw-edit-empty"]')),
      openTitle: open ? open.title : null, emptyText: empty ? empty.innerText.trim() : null, sections: body && vis(body) ? [...body.querySelectorAll('.fw-sec')].filter(vis).length : 0, bodyText: body && vis(body) ? body.innerText.trim() : '',
      export: [...root.querySelectorAll('[data-testid="fw-export-open"]')].filter(vis).length, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
  }, IM)
  for (const size of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    await fresh(size)
    await importFake()
    await P().click(q('[data-testid="fw-workspace"] [data-view="edit"]'))
    await P().waitForSelector(q('[data-testid="fim"][data-ws="edit"]'), { timeout: 8000 })
    await settled()
    const e = await emptyEdit()
    PL.step(e.ws === 'edit' && e.noPicture === 0 && e.prim.length === 1 && e.prim[0] === 'fw-edit-open' && e.openIn && e.emptyText === 'Open…' && /^Open a picture \((Ctrl\+O|⌘O)\)$/.test(e.openTitle || '') && e.sections === 0 && e.bodyText === '' && e.export === 0 && e.overflow <= 0,
      `W15IMG item 2 (IMG-114) at ${size.width}: Edit without a picture: one empty stage with one primary Open… (tooltip with shortcut), no "No picture", inspector without sections, no Export ${JSON.stringify(e)}`)
    await PL.shot(`w15img-2-empty-edit-${size.width}`)
    // On the base there is no Open… to click: the step is a named FAIL and the section goes on to the next item.
    if (size.width === 1600 && !(await P().locator(q('[data-testid="fw-edit-open"]')).count())) PL.step(false, 'W15IMG item 2: Edit without a picture has no Open… on the stage')
    else if (size.width === 1600) {
      await P().click(q('[data-testid="fw-edit-open"]'))
      await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="fw-layer-original"] img'); return i && i.naturalWidth === 240 }, IM, { timeout: 8000 })
      const after = await P().evaluate(s => ({ ws: document.querySelector(s + '[data-testid="fim"]').dataset.ws, picks: (window.__picks || []).length, imports: window.__fake.imports.map(b => b.path), export: Boolean(document.querySelector(s + '[data-testid="fw-export-open"]')) }), IM)
      PL.step(after.ws === 'edit' && after.picks === 1 && after.imports.length === 1 && after.imports[0] === 'C:/Users/artist/Pictures/shoot/opened.png' && after.export,
        `W15IMG item 2: Open… picks a file, imports it by path and opens it on the Edit stage; Export appears with the picture ${JSON.stringify(after)}`)
    }
  }
  // ---- Item 3 (IMG-117, GEM-018 on Image): at 496 the Create inspector sits under the stage with EVERY section header
  // reachable (collapsed; the prompt stays open), a header opens its section in the inspector sheet; the footer's sheet
  // buttons are ghost icons; the "more below" cue has no gradient (DESIGN.md: no gradient chrome; a hairline instead).
  // Reference: DESIGN.md §2 Page skeleton (below 900 px: inspector below the work); Lightroom mobile panels.
  const CREATE_SECS = ['fim-prompt', 'fw-refs', 'fim-generation', 'fim-style', 'fim-sampling']
  const regions = () => P().evaluate(([s, want]) => {
    const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]'))
    const stage = root.querySelector('[data-testid="fim-stage"]').getBoundingClientRect(), body = root.querySelector('[data-testid="image-workbench-body"]')
    const br = body.getBoundingClientRect()
    const secs = [...body.children].filter(vis).map(e => e.getAttribute('data-testid') || e.className.split(' ')[0])
    const heads = want.map(id => { const sec = body.querySelector(`[data-testid="${id}"]`), h = sec && sec.querySelector(':scope > .fw-sec-h'); if (!sec || !vis(sec)) return { id, shown: false }
      const hr = (h && vis(h) ? h : sec).getBoundingClientRect(); return { id, shown: true, below: hr.top >= stage.bottom - 1, h: Math.round(hr.height), open: sec.querySelector(':scope > .fw-sec-b') ? vis(sec.querySelector(':scope > .fw-sec-b')) : null } })
    const framed = [...root.querySelectorAll('[data-testid^="fw-sheet-btn-"]')].filter(vis).filter(b => { const cs = getComputedStyle(b); return parseFloat(cs.borderTopWidth) > 0 && !/rgba\([^)]*,\s*0\)|transparent/.test(cs.borderTopColor) }).map(b => b.getAttribute('data-testid'))
    const more = root.querySelector('[data-testid="fim-more"]')
    return { secs, heads, framed, scrollable: body.scrollHeight <= body.clientHeight + 1 || getComputedStyle(body).overflowY === 'auto', bodyBelow: br.top >= stage.bottom - 1, more: more ? getComputedStyle(more).backgroundImage : null, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
  }, [IM, CREATE_SECS])
  await fresh({ width: 496, height: 790 })
  await settled()
  const r496 = await regions()
  const allHeads = r496.heads.every(h => h.shown && h.below && h.h >= 24 && (h.id === 'fim-prompt' ? true : h.open !== true))
  PL.step(allHeads && r496.bodyBelow && r496.scrollable && r496.framed.length === 0 && r496.more === 'none' && r496.overflow <= 0,
    `W15IMG item 3 (IMG-117/GEM-018) at 496: under the stage the Create inspector shows Prompt and every section header collapsed (References, Generation, Style, Sampling), no framed sheet buttons, the more-cue without gradient ${JSON.stringify(r496)}`)
  await PL.shot('w15img-3-create-496')
  // A collapsed header opens its section: the inspector sheet with that section open (reachable, not only listed).
  if (r496.heads.some(h => h.id === 'fim-sampling' && h.shown)) {
    await P().click(q('[data-testid="fim-sampling"] > .fw-sec-h'))
    await P().waitForSelector(q('[data-testid="fim"][data-sheet="controls"]'), { timeout: 5000 })
    await settled()
    const opened = await P().evaluate(s => { const sec = document.querySelector(s + '[data-testid="fim-sampling"]'); const b = sec && sec.querySelector(':scope > .fw-sec-b'); const r = b && b.getBoundingClientRect(); return { sheet: document.querySelector(s + '[data-testid="fim"]').dataset.sheet, open: Boolean(b && b.getClientRects().length), h: r ? Math.round(r.height) : 0 } }, IM)
    PL.step(opened.sheet === 'controls' && opened.open && opened.h > 24, `W15IMG item 3: at 496 a collapsed header (Sampling) opens the inspector sheet with that section open ${JSON.stringify(opened)}`)
    await PL.shot('w15img-3-create-496-sampling')
  } else PL.step(false, `W15IMG item 3: the Sampling header is not on the page at 496 ${JSON.stringify(r496.heads)}`)
  await fresh({ width: 1600, height: 1000 })
  await settled()
  const cue = await P().evaluate(s => { const m = document.querySelector(s + '[data-testid="fim-more"]'); return m ? getComputedStyle(m).backgroundImage : null }, IM)
  PL.step(cue === 'none', `W15IMG item 3 (GEM-018): at 1600 the more-cue carries no gradient ${JSON.stringify(cue)}`)
}
