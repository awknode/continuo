'use strict'
// Film Suite page-live section Import (lane import, item 4; run alone with --only Import).
// A picture from disk or the clipboard lands on the stage as an owned picture:
// - an OS file dropped on the Generate canvas and on the Edit stage (path from the desktop
//   bridge; its folder is approved through Shoot's folder list, like a Shoot slot drop)
// - Ctrl+V of a picture on the clipboard (bytes, no path)
// - "Open picture…" from the command list (Ctrl+K) and from the Recent head (native picker)
// - a file dropped on a reference slot imports and fills that slot; reorder still works.
// The fake import route answers like POST /projects/image-producer/import (refuses a path
// outside approved_roots) and the picture route serves the imported job's own picture.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const at = 'Import'
  PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
  await PL.page.evaluate(() => {
    const S = window.__fake, prev = window.fakeRest
    S.imports = []; S.imported = {}; S.importKeys = {}
    const DIMS = { 'drop.png': [320, 200, 20], 'edit-drop.png': [200, 320, 140], 'opened.jpg': [360, 240, 260], 'recent.webp': [240, 360, 300], 'clip.png': [300, 300, 200], 'ref-a.png': [160, 160, 40], 'ref-b.png': [160, 160, 90], 'ref-c.png': [160, 160, 180] }
    const pic = (w, h, hue) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = `hsl(${hue},60%,50%)`; g.fillRect(0, 0, w, h); return { mime_type: 'image/png', width: w, height: h, data_base64: c.toDataURL('image/png').split(',')[1] } }
    window.hermesDesktop.selectPaths = async o => { (window.__picks = window.__picks || []).push(o); return window.__pickNext ? [window.__pickNext] : [] }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/projects/image-producer/import') {
        S.imports.push(body)
        if (body.schema !== 'studio.image-import-request/1' || !/^imgop_[0-9a-f]{32}$/.test(body.operation_id || '') || (body.path == null) === (body.data_b64 == null)) return { error: { code: 'invalid_import', message: 'Needs exactly one of a file path or picture bytes' } }
        const name = body.path ? body.path.split('/').pop() : (body.file_name || 'Pasted picture')
        if (body.path && !(body.approved_roots || []).some(root => body.path.toLowerCase().startsWith(root.toLowerCase().replace(/\/$/, '') + '/'))) return { error: { code: 'path_refused', message: 'The file is outside the folders Continuo may read' } }
        const key = body.path ? 'p:' + name : 'b:' + body.data_b64.length + ':' + body.data_b64.slice(-48)
        const [w, h, hue] = DIMS[name] || [256, 256, 0]
        let id = S.importKeys[key], replayed = Boolean(id)
        if (!id) { id = 'imgjob_' + (0xf0000 + S.imports.length).toString(16).padStart(32, '0'); S.importKeys[key] = id; S.imported[id] = pic(w, h, hue) }
        S.importKeys['n:' + name] = id // w39-p4-sdk: a drop imports bytes now; the checks find a job by its file name
        return { schema: 'studio.image-producer-operation/1', kind: 'image_import_result', owner_scope: body.owner_scope, operation_id: body.operation_id, image_producer_job_id: id, state: 'published', replayed, width: w, height: h, imported: { file_name: name }, render_spec: null }
      }
      if (url === '/projects/image-producer/picture' && S.imported[body.image_producer_job_id]) return { ...S.imported[body.image_producer_job_id], image_producer_job_id: body.image_producer_job_id }
      return prev(url, opts)
    }
  })
  // The shown picture: its natural size and the job the bridge reports (the agent's view of the stage).
  const stage = () => PL.page.evaluate(s => {
    const img = document.querySelector(s + '[data-testid="image-result"] img:not([data-testid="fw-live-img"])')
    const B = window.__fake.bridge, job = B && B.state && B.state.job
    return { w: img ? img.naturalWidth : 0, h: img ? img.naturalHeight : 0, job: job ? job.job_id : null, ws: document.querySelector(s + '[data-testid="fim"]').dataset.ws, issue: (document.querySelector(s + '.fim-issue') || {}).textContent || '' }
  }, IM)
  // Shown at its own size AND reported by the bridge as an imported job of that size.
  const waitShown = (w, h) => PL.page.waitForFunction(([s, w, h]) => { const i = document.querySelector(s + '[data-testid="image-result"] img:not([data-testid="fw-live-img"])'); const B = window.__fake.bridge, id = B.state && B.state.job && B.state.job.job_id, p = id && window.__fake.imported[id]
    return i && i.naturalWidth === w && i.naturalHeight === h && p && p.width === w && p.height === h }, [IM, w, h], { timeout: 8000 }).catch(() => {})
  const dropFile = (selector, name, { noPath = false } = {}) => PL.page.evaluate(([sel, name, noPath]) => {
    const el = document.querySelector(sel)
    if (!el) return false
    // w39-p4-sdk: each file name its own bytes (the backend keys an import on the bytes' sha256), the same name the same bytes.
    const c = document.createElement('canvas'); c.width = 8; c.height = 8; const hue = [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7); const g0 = c.getContext('2d'); g0.fillStyle = `hsl(${hue},70%,45%)`; g0.fillRect(0, 0, 8, 8)
    const bin = atob(c.toDataURL('image/png').split(',')[1]); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const file = new File([bytes], name, { type: 'image/png' }); if (noPath) file.__noPath = true
    const dt = new DataTransfer(); dt.items.add(file)
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
    el.dispatchEvent(new DragEvent('dragenter', o)); el.dispatchEvent(new DragEvent('dragover', o)); el.dispatchEvent(new DragEvent('drop', o))
    return true
  }, [selector, name, noPath])
  const newImports = n0 => PL.page.evaluate(n0 => window.__fake.imports.slice(n0).map(b => ({ path: b.path || null, roots: b.approved_roots || null, bytes: b.data_b64 ? b.data_b64.length : 0, file_name: b.file_name || null })), n0)
  const importsNow = () => PL.page.evaluate(() => window.__fake.imports.length)

  // 1. Drop on the Generate canvas: the folder joins Your folders (Shoot's list), the picture opens.
  let n0 = await importsNow()
  const overShown = await PL.page.evaluate(s => { const el = document.querySelector(s + '[data-testid="fim-stage"]'); const dt = new DataTransfer(); dt.items.add(new File(['x'], 'drop.png', { type: 'image/png' })); el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); return true }, IM)
  await PL.page.waitForTimeout(120)
  const overlay = await PL.page.evaluate(s => { const o = document.querySelector(s + '[data-testid="fw-import-drop"]'), st = document.querySelector(s + '[data-testid="fim-stage"]'); return { overlay: Boolean(o && o.getClientRects().length), text: o ? o.textContent : '', ring: Boolean(st && st.classList.contains('is-import-over')) } }, IM)
  if (overShown) await PL.shot('import-drop-over')
  await dropFile(q('[data-testid="fim-stage"]'), 'drop.png')
  await waitShown(320, 200)
  await PL.page.waitForTimeout(250)
  const s1 = await stage(), b1 = await newImports(n0)
  PL.step(!s1.issue && overlay.overlay && overlay.ring && /Drop to open/.test(overlay.text) && s1.w === 320 && s1.h === 200 && /^imgjob_[0-9a-f]{32}$/.test(s1.job || '') && b1.length === 1 && !b1[0].path && !b1[0].roots && b1[0].bytes > 20 && b1[0].file_name === 'drop.png' /* w39-p4-sdk: the SDK gives no location for a dropped file: its bytes are imported, no folder is approved */,
    at + ': a file dropped on the Generate canvas shows the drop target, imports its bytes (no path, no folder approved) and lands on the stage as an owned picture ' + JSON.stringify({ overlay, s1, b1 }))
  await PL.shot('import-dropped-generate')

  // 2. Ctrl+V: a picture on the clipboard is imported as bytes and opens.
  n0 = await importsNow()
  await PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  await PL.page.evaluate(s => {
    const c = document.createElement('canvas'); c.width = 6; c.height = 6; c.getContext('2d').fillRect(0, 0, 6, 6)
    const bin = atob(c.toDataURL('image/png').split(',')[1]); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'clip.png', { type: 'image/png' }))
    document.querySelector(s + '[data-testid="fim-stage"]').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }))
  }, IM)
  await waitShown(300, 300)
  await PL.page.waitForTimeout(200)
  const s2 = await stage(), b2 = await newImports(n0)
  // A paste into the prompt stays a text paste (no import).
  const n2 = await importsNow()
  await PL.page.evaluate(s => { const t = document.querySelector(s + 'textarea[aria-label="Prompt"]'); t.focus(); const dt = new DataTransfer(); dt.items.add(new File(['x'], 'clip.png', { type: 'image/png' })); t.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })) }, IM)
  await PL.page.waitForTimeout(200)
  const typedPaste = (await importsNow()) - n2
  PL.step(!s2.issue && s2.w === 300 && s2.h === 300 && s2.job && s2.job !== s1.job && b2.length === 1 && !b2[0].path && b2[0].bytes > 20 && b2[0].file_name === 'clip.png' && typedPaste === 0,
    at + ': Ctrl+V of a clipboard picture imports its bytes and lands it on the stage; a paste into the prompt imports nothing ' + JSON.stringify({ s2, b2, typedPaste }))

  // 3. "Open picture…": the command list (Ctrl+K) and the Recent head, both through the native picker.
  n0 = await importsNow()
  await PL.page.evaluate(() => { window.__pickNext = 'C:/Users/artist/Pictures/shoot/opened.jpg'; window.__picks = [] })
  // L8-02: the row of Hermes' palette (Ctrl/⌘+K) that Image registers while it is on screen.
  const cmd = await PL.page.evaluate(() => { const r = window.__paletteRows().find(x => x.id === 'film-suite.image.open-picture'); return r ? { label: r.label, disabled: r.detail ? 'true' : null } : null })
  if (cmd) await PL.page.evaluate(label => window.__runPalette(label), cmd.label)
  await waitShown(360, 240)
  await PL.page.waitForTimeout(200)
  const s3 = await stage(), b3 = await newImports(n0), picks3 = await PL.page.evaluate(() => (window.__picks || []).map(p => ({ title: p.title, ext: ((p.filters || [])[0] || {}).extensions, multiple: p.multiple })))
  n0 = await importsNow()
  await PL.page.evaluate(() => { window.__pickNext = 'C:/Users/artist/Pictures/shoot/recent.webp' })
  // Design change w36-media GEM-217 (approved): Import… left the column head; it is the Filter menu's last item (Ctrl+I too).
  await PL.page.click('[data-testid="media-col-filter"]').catch(() => {}); await PL.page.waitForSelector('[data-testid="media-col-import"]', { timeout: 3000 }).catch(() => {})
  const recentBtn = await PL.page.evaluate(() => { const b = document.querySelector('[data-testid="media-col-import"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), h: Math.round(r.height), font: parseFloat(getComputedStyle(b).fontSize), inHead: Boolean(b.closest('.fmc-head')), inMenu: Boolean(b.closest('[data-testid="media-col-filter-menu"]')) } })
  if (recentBtn) await PL.page.click('[data-testid="media-col-import"]')
  await waitShown(240, 360)
  await PL.page.waitForTimeout(200)
  const s4 = await stage(), b4 = await newImports(n0)
  PL.step(!s3.issue && cmd && cmd.label.includes('Open picture…') && !cmd.disabled && s3.w === 360 && s3.h === 240 && b3.length === 1 && b3[0].path === 'C:/Users/artist/Pictures/shoot/opened.jpg' && picks3.length === 1 && picks3[0].multiple === false && (picks3[0].ext || []).includes('tiff'),
    at + ': "Open picture…" in the command list opens the native picker (pictures only) and lands the chosen file on the stage ' + JSON.stringify({ cmd, s3, b3, picks3 }))
  PL.step(!s4.issue && recentBtn && recentBtn.text === 'Import…' && recentBtn.h >= 24 && !recentBtn.inHead && recentBtn.inMenu && s4.w === 240 && s4.h === 360 && b4.length === 1 && b4[0].path.endsWith('/recent.webp'),
    at + ': "Open picture…" through the Media column\'s Filter menu (Import…, >= 24 px; GEM-217: no longer in the head) opens the chosen file on the stage ' + JSON.stringify({ recentBtn, s4, b4 }))
  await PL.shot('import-recent-open')

  // 4. The same bytes again give the same job (backend idempotency, surfaced by the fake).
  n0 = await importsNow()
  await dropFile(q('[data-testid="fim-stage"]'), 'drop.png')
  await waitShown(320, 200)
  await PL.page.waitForTimeout(200)
  const s5 = await stage()
  PL.step(s5.job === s1.job && s5.w === 320, at + ': dropping the same file again opens the same owned picture (one job) ' + JSON.stringify({ first: s1.job, again: s5.job }))

  // 5. Drop on the Edit stage: the picture opens through the same open path.
  await PL.page.click(q('[data-ws="edit"]'), { timeout: 4000 }).catch(() => {})
  await PL.page.waitForTimeout(300)
  const inEdit = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fim"]').dataset.ws, IM)
  n0 = await importsNow()
  await dropFile(q('[data-testid="fim-stage"]'), 'edit-drop.png')
  await PL.page.waitForFunction(([s, n0]) => window.__fake.imports.length > n0 && window.__fake.bridge.state && window.__fake.bridge.state.job && Object.keys(window.__fake.imported).includes(window.__fake.bridge.state.job.job_id) && window.__fake.imported[window.__fake.bridge.state.job.job_id].width === 200, [IM, n0], { timeout: 8000 }).catch(() => {})
  await PL.page.waitForTimeout(250)
  const s6 = await stage(), b6 = await newImports(n0)
  const editPic = await PL.page.evaluate(() => { const B = window.__fake.bridge, id = B.state && B.state.job && B.state.job.job_id; return id && window.__fake.imported[id] ? [window.__fake.imported[id].width, window.__fake.imported[id].height] : null })
  // Integration with lane entry: the open path keeps Edit, so a picture dropped in Edit opens for editing.
  PL.step(inEdit === 'edit' && b6.length === 1 && !b6[0].path && b6[0].bytes > 20 && b6[0].file_name === 'edit-drop.png' && editPic && editPic.join() === '200,320' && s6.ws === 'edit',
    at + ': a file dropped on the Edit stage imports and opens on the Edit stage (the workspace stays Edit) ' + JSON.stringify({ inEdit, s6, b6, editPic }))
  await PL.shot('import-dropped-edit')
  await PL.page.click(q('[data-ws="generate"]')).catch(() => {})
  await PL.page.waitForTimeout(250)

  // 6. Reference slots (a catalog family with References): a dropped file fills the slot it lands on,
  //    the add slot appends, and the drag reorder of the slots keeps working.
  await PL.page.click(q('[data-testid="fim-family"]'), { timeout: 4000 }).catch(() => {})
  await PL.page.click(q('[data-family="qwen_image_2_1"]'), { timeout: 4000 }).catch(() => {})
  await PL.page.waitForTimeout(300)
  const refsSec = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-refs"]')), IM)
  if (refsSec && !(await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fim-ref-add"]')), IM))) await PL.page.click(q('[data-testid="fw-refs"] button')).catch(() => {})
  await PL.page.waitForSelector(q('[data-testid="fim-ref-add"]'), { timeout: 4000 }).catch(() => {})
  const refs = () => PL.page.evaluate(() => { const d = window.__storage['filmSuite.image.targetDrafts'] || {}; const k = Object.keys(d).find(x => /qwen/.test(x)); return k ? ((d[k].media || {}).references || []).map(r => r.image_producer_job_id) : [] })
  const idOf = name => PL.page.evaluate(name => window.__fake.importKeys['n:' + name] || null, name)
  await dropFile(q('[data-testid="fim-ref-add"]'), 'ref-a.png')
  await PL.page.waitForFunction(() => Object.keys(window.__fake.importKeys).includes('n:ref-a.png'), null, { timeout: 6000 }).catch(() => {})
  await PL.page.waitForTimeout(250)
  await dropFile(q('[data-testid="fim-ref-add"]'), 'ref-b.png')
  await PL.page.waitForFunction(() => Object.keys(window.__fake.importKeys).includes('n:ref-b.png'), null, { timeout: 6000 }).catch(() => {})
  await PL.page.waitForTimeout(250)
  const A = await idOf('ref-a.png'), Bid = await idOf('ref-b.png')
  const r1 = await refs()
  const shownAfterRefs = await stage()
  // Reorder by dragging slot 2 onto slot 1 (the existing REF_DRAG path).
  await PL.page.evaluate(s => {
    const els = [...document.querySelectorAll(s + '[data-testid="fim-ref"]')]
    if (els.length < 2) return
    const dt = new DataTransfer()
    els[1].dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
    els[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
    els[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, IM)
  await PL.page.waitForTimeout(250)
  const r2 = await refs()
  // A file dropped on a filled slot (slot 2) replaces that slot's picture.
  await dropFile(q('[data-testid="fim-ref"][data-index="1"]'), 'ref-c.png')
  await PL.page.waitForFunction(() => Object.keys(window.__fake.importKeys).includes('n:ref-c.png'), null, { timeout: 6000 }).catch(() => {})
  await PL.page.waitForTimeout(250)
  const C = await idOf('ref-c.png'), r3 = await refs()
  PL.step(refsSec && A && Bid && r1.join() === [A, Bid].join() && r2.join() === [Bid, A].join() && C && r3.join() === [Bid, C].join() && shownAfterRefs.job === s6.job,
    at + ': files dropped on the reference add slot import and fill it in order, the slot drag reorder still swaps them, a file dropped on a filled slot replaces it, and the stage picture stays ' + JSON.stringify({ refsSec, A, B: Bid, C, r1, r2, r3, stage: shownAfterRefs.job }))
  await PL.shot('import-ref-slots')
}
