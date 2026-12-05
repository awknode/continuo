'use strict'
// Film Suite page-live section IMGOUT (--only ImgOut): lane w3-image item 2 - Upscale, Export, Batch and
// LoRAs on the page (backend from w1-imgout). In Edit: Upscale in the tool rail (2x / 4x; the result is a
// new picture opened in Edit), Export… in the File section (format, size, metadata; /image/export body).
// In Create on a catalog target: Generate × N from the target's run.batch, the LoRAs section showing only
// what run.loras allows (rendered -> rows sent with the request; untested -> "Not proven" + reason).
module.exports = PL => async ({ IM }) => {
  const P = PL.page
  const q = s => IM + s
  await P.setViewportSize({ width: 256 + 1600, height: 1000 }); await P.waitForTimeout(200)
  const settle = (fn, arg, ms = 6000) => P.waitForFunction(fn, arg, { timeout: ms }).catch(() => {})
  await P.evaluate(() => {
    const S = window.__fake
    S.out = { up: [], exp: [], status: 0 }
    const prev = window.fakeRest
    const UP = 'imgjob_' + 'u'.repeat(0) + 'abcdef0123456789abcdef0123456789'
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/upscale') { S.out.up.push(JSON.parse(JSON.stringify(b))); return { schema: 'studio.image-upscale-operation/1', image_producer_job_id: UP, state: 'queued', width: 600 * b.factor, height: 400 * b.factor } }
      if (url === '/projects/image-producer/status' && b.image_producer_job_id === UP) { S.out.status += 1; return { image_producer_job_id: UP, state: S.out.status < 2 ? 'running' : 'published', picture: 'available' } }
      if (url === '/projects/image-producer/picture' && b.image_producer_job_id === UP) { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 1200, 800); return { mime_type: 'image/png', width: 1200, height: 800, data_base64: c.toDataURL('image/png').split(',')[1] } }
      if (url === '/image/export') {
        S.out.exp.push(JSON.parse(JSON.stringify(b)))
        const w = b.size && b.size.mode === 'long_edge' ? b.size.value : 600, h = Math.round(w * 400 / 600)
        return { schema: 'studio.image-export-result/1', file: `exports/images/picture-${w}x${h}.${b.format === 'jpeg' ? 'jpg' : b.format === 'tiff' ? 'tif' : b.format}`, width: w, height: h, bit_depth: b.bit_depth || 8, format: b.format, metadata: b.metadata }
      }
      return prev(url, opts)
    }
  })

  // 1. Upscale in the rail: 2x / 4x menu, /image/upscale with the picture, the result opens in Edit.
  const rail = await P.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-upscale"]'); const r = b && b.getBoundingClientRect(); return b ? { w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label'), inRail: Boolean(b.closest('[data-testid="fw-rail"]')) } : null }, IM)
  await P.click(q('[data-testid="fw-upscale"]')); await P.waitForTimeout(150)
  const items = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-upscale-menu"] [role=menuitem]')].map(b => b.textContent), IM)
  await P.click(q('[data-testid="fw-upscale-2x"]'))
  await settle(() => window.__fake.out.status >= 2, null, 8000); await P.waitForTimeout(600)
  const ub = await P.evaluate(() => window.__fake.out.up[0] || null)
  // The new picture is a different picture (the fake answers it 1200 px wide).
  const after = await P.evaluate(s => ({ pic: Number((document.querySelector(s + '[data-testid="fw-layer-original"] .fw-faint') || { textContent: '' }).textContent.split(' ')[0]) || 0, ws: (document.querySelector(s + '[data-testid="fim"]') || { dataset: {} }).dataset.ws, job: (document.querySelector(s + '[data-testid="fw-upscale-job"]') || { dataset: {} }).dataset.state || 'gone' }), IM)
  PL.step(Boolean(rail) && rail.inRail && rail.w >= 24 && rail.h >= 24 && items.join() === 'Upscale 2×,Upscale 4×' && ub && ub.factor === 2 && /^imgjob_/.test(ub.source.image_producer_job_id) && /^imgop_[0-9a-f]{32}$/.test(ub.operation_id) && after.ws === 'edit' && after.job === 'gone' && after.pic === 1200,
    'IMGOUT Upscale sits in the Edit rail (2× / 4×); 2× posts /image/upscale for the picture and opens the new picture in Edit ' + JSON.stringify({ rail, items, ub: ub && { factor: ub.factor }, after }))

  // 2. Export… in the File section: settings -> the exact /image/export body; Reset only when changed.
  await P.click(q('[data-testid="fw-export-open"]')); await P.waitForTimeout(150)
  // w45-s15 item 2 (IMG-101): Export… clicked again while the form is open keeps it open (was: a toggle that hid it).
  await P.click(q('[data-testid="fw-export-open"]')); await P.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const stays = await P.evaluate(s => ({ form: Boolean(document.querySelector(s + '[data-testid="fw-export"]')), expanded: (document.querySelector(s + '[data-testid="fw-export-open"]') || { getAttribute: () => null }).getAttribute('aria-expanded') }), IM)
  PL.step(stays.form && stays.expanded === 'true', 'IMGOUT IMG-101: Export… clicked while the export form is open keeps it open ' + JSON.stringify(stays))
  const fmts = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-export-format"] option')].map(o => o.textContent).join(), IM)
  const reset0 = await P.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-export-reset"]')), IM)
  await P.click(q('[data-testid="fw-export-run"]')); await settle(() => window.__fake.out.exp.length >= 1, null)
  await P.selectOption(q('[data-testid="fw-export-format"] select'), 'tiff16')
  await P.selectOption(q('[data-testid="fw-export-size"] select'), 'long_edge')
  await P.fill(q('[data-testid="fw-export-long"] input'), '1200'); await P.keyboard.press('Enter')
  await P.click(q('[data-testid="fw-export-metadata"]'))
  const reset1 = await P.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-export-reset"]')), IM)
  await P.click(q('[data-testid="fw-export-run"]')); await settle(() => window.__fake.out.exp.length >= 2, null)
  await P.waitForTimeout(200)
  const eb = await P.evaluate(() => window.__fake.out.exp.map(b => ({ format: b.format, bit_depth: b.bit_depth, size: b.size, metadata: b.metadata, src: /^imgjob_/.test(b.source.image_producer_job_id), schema: b.schema })))
  const note = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-export-note"]') || {}).textContent, IM)
  PL.step(fmts === 'PNG 8-bit,PNG 16-bit,JPEG,WebP,TIFF 8-bit,TIFF 16-bit' && !reset0 && reset1 && eb.length === 2 &&
    JSON.stringify(eb[0]) === JSON.stringify({ format: 'png', bit_depth: 8, size: { mode: 'original' }, metadata: true, src: true, schema: 'studio.image-export-request/1' }) &&
    JSON.stringify(eb[1]) === JSON.stringify({ format: 'tiff', bit_depth: 16, size: { mode: 'long_edge', value: 1200 }, metadata: false, src: true, schema: 'studio.image-export-request/1' }) && /exports\/images\/picture-1200x800\.tif · 1200 × 800/.test(note || ''),
    'IMGOUT Export… in the File section: PNG 8/16, JPEG, WebP, TIFF 8/16; the default writes PNG 8 at original size with metadata; TIFF 16 at long edge 1200 without metadata sends exactly that; the file is named back; Reset appears only when changed ' + JSON.stringify({ fmts, reset0, reset1, eb, note }))
  await PL.shot('imgout-export')
  const geo = await P.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-file"]'); const ins = document.querySelector(s + '[data-testid="fim-controls"]').getBoundingClientRect(); const ctl = [...sec.querySelectorAll('button, select, input:not([type=checkbox])')].filter(e => e.offsetParent); return { small: ctl.filter(e => e.getBoundingClientRect().height < 24).length, clipped: [...sec.querySelectorAll('button, .fw-lbl, .fw-btn-t')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 0.5).map(e => e.textContent), out: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.right > ins.right + 0.5 || r.left < ins.left - 0.5 }).length } }, IM)
  PL.step(!geo.small && !geo.clipped.length && !geo.out, 'IMGOUT File section: controls >= 24 px, nothing clipped, inside the inspector ' + JSON.stringify(geo))
}
