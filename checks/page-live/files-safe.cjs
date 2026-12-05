'use strict'
// Lane w41-safe (run alone with --only W41Safe): files and folders, nothing lost.
// MED-102: the page reports the host's folder grants (PUT /projects/folder-grants) on start, after a grant and when a
// grant was taken back in Hermes Settings > Plugins (the page reads the list again on focus / every 15 s), so the
// backend reads a revoked folder in no project.
// Lane w41-safe2: the shared boot (checks/lib/open-project.cjs) opens a project whose folders are also granted.
const { openProject } = require('../lib/open-project.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W41Safe'
  const until = (fn, arg, ms = 6000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  await page.evaluate(() => { window.__grants = [{ id: 'grant-1', name: 'granted', path: 'C:/media/granted' }, { id: 'grant-2', name: 'other', path: 'C:/media/other' }] }).catch(() => {})
  await PL.install('full')
  const reports = () => page.evaluate(() => (window.__fake.calls || []).filter(u => u === '/projects/folder-grants').length)
  const first = await until(() => (window.__fake.calls || []).includes('/projects/folder-grants'), null, 8000)
  const state0 = await page.evaluate(() => window.__fake && window.__fake.grants ? JSON.parse(JSON.stringify(window.__fake.grants)) : null)
  PL.step(first && state0 && JSON.stringify(state0.granted) === '["C:/media/granted","C:/media/other"]',
    `${at} MED-102: on start the page reports the host's grants to the backend ${JSON.stringify(state0)}`)
  // Hermes Settings > Plugins > Revoke: the host forgets grant-1; the page reads the list again when it comes back into view.
  const n0 = await reports()
  await page.evaluate(() => { window.__grants = window.__grants.filter(g => g.id !== 'grant-1'); window.dispatchEvent(new Event('focus')) })
  const second = await until(n => (window.__fake.calls || []).filter(u => u === '/projects/folder-grants').length > n, n0, 6000)
  const state1 = await page.evaluate(() => JSON.parse(JSON.stringify(window.__fake.grants)))
  PL.step(second && JSON.stringify(state1.granted) === '["C:/media/other"]' && JSON.stringify(state1.revoked) === '["C:/media/granted"]',
    `${at} MED-102: after a revoke in Settings the page reports the shorter list; the backend marks the folder revoked ${JSON.stringify(state1)}`)
  // Nothing changed: no further report (one small read, no write).
  // The page must have read the list again (the fake door counts its reads) before "no report" means anything.
  const n1 = await reports()
  const r1 = await page.evaluate(() => window.__folderReads || 0)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const readAgain = await until(n => (window.__folderReads || 0) > n, r1, 6000)
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  PL.step(readAgain && (await reports()) === n1, `${at} MED-102: an unchanged grant list is read again and not reported again (${n1} reports, read again ${readAgain})`)

  // w41-safe2 item 1: the shared boot. Start > Open folder… goes through the app's folder dialog (ctx.files.requestFolder);
  // the project opens, its folder joins the grants the person made before (one more folder granted here).
  {
    const ROOT = 'D:/harbour'
    const PROJECT = { project_id: 'prj_' + '41'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
    const { grants } = await openProject(PL, { project: PROJECT, granted: ['D:/stills'] })
    const seen = await page.evaluate(() => ({ opened: window.__fake.opened, asked: window.__folderRequests.length, page: (document.querySelector('[data-testid="film-suite-page"]') || { dataset: {} }).dataset.page, bar: Boolean(document.querySelector('[data-testid="frame-bar"]')) }))
    PL.step(seen.bar && JSON.stringify(seen.opened) === JSON.stringify([ROOT]) && seen.asked === 1 && JSON.stringify(grants.map(g => g.path)) === JSON.stringify(['D:/stills', ROOT]),
      `${at} boot: Open folder… asks the app's folder dialog once, opens the project in it, and both folders are granted ${JSON.stringify({ ...seen, grants })}`)
  }

  // MED-101: a picture in a GRANTED folder whose bytes are not a picture (17 bytes of text named broken.png). The
  // backend answers 404 "thumbnail unavailable", the page falls back to the host's granted read, which hands the
  // bytes back as a data:image/png URL unchecked. The tile shows the house placeholder ("Unavailable", as in a
  // project-approved folder), never the browser's broken-image icon; its good neighbours keep their pictures.
  {
    const ROOT = 'D:/granted'
    const PROJECT = { project_id: 'prj_' + '42'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
    const now = Date.now() / 1000
    const FILES = [
      { path: ROOT + '/still 1.png', name: 'still 1.png', kind: 'image', bytes: 600000, modified: now - 60 },
      { path: ROOT + '/broken.png', name: 'broken.png', kind: 'image', bytes: 17, modified: now - 120 },
      { path: ROOT + '/still 2.png', name: 'still 2.png', kind: 'image', bytes: 600001, modified: now - 180 }
    ]
    const SEED = (files, root) => {
      window.__fake.mediaFiles = { [root]: files }
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/media/thumb' && String(b.path || '').startsWith(root + '/')) {
          if (/broken\.png$/.test(b.path)) { const e = new Error('404: {"error":"thumbnail unavailable"}'); e.statusCode = 404; throw e }
          const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
          return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
        }
        return base(url, opts)
      }
    }
    // The host's granted read: the file's bytes as a data URL, whatever they are (17 bytes of text here).
    const DISK = () => { window.hermesDesktop.readFileDataUrl = async q => (/broken\.png$/.test(q) ? 'data:image/png;base64,' + btoa('this is not a png') : null) }
    await openProject(PL, { project: PROJECT, before: [`(${SEED})(${JSON.stringify(FILES)}, ${JSON.stringify(ROOT)})`], after: [DISK] })
    const MD = '[data-testid="film-suite-media"] '
    await page.keyboard.press('g')
    await page.waitForSelector(MD, { timeout: 6000 }).catch(() => {})
    await page.click(MD + '[data-testid="media-bin-files"], ' + MD + '[data-testid="media-source-files"]').catch(() => {})
    await until(m => document.querySelectorAll(m + '[data-testid="media-file-tile"]').length >= 3, MD, 9000)
    // Settled: the placeholder, or an <img> the browser finished trying (complete) for the broken file.
    await until(m => { const t = [...document.querySelectorAll(m + '[data-testid="media-file-tile"]')].find(x => /broken\.png$/.test(x.dataset.id || '')); const i = t && t.querySelector('img'); return Boolean(t && (t.querySelector('[data-testid="media-file-unreadable"]') || (i && i.complete))) }, MD, 9000)
    await until(m => { const t = [...document.querySelectorAll(m + '[data-testid="media-file-tile"]')].find(x => /broken\.png$/.test(x.dataset.id || '')); return Boolean(t && t.querySelector('[data-testid="media-file-unreadable"]')) }, MD, 3000)
    const all = await page.evaluate(m => [...document.querySelectorAll(m + '[data-testid="media-file-tile"]')].map(t => {
      const img = t.querySelector('img'), ph = t.querySelector('.fsp-thumb-empty'), r = t.getBoundingClientRect()
      return { name: String(t.dataset.id || '').split('/').pop(), img: Boolean(img), decoded: img ? img.complete && img.naturalWidth > 0 : null, ph: ph ? ph.textContent : null, h: Math.round(r.height), w: Math.round(r.width) }
    }), MD)
    const broken = all.find(t => t.name === 'broken.png'), good = all.filter(t => /^still/.test(t.name))
    const reads = await page.evaluate(() => (window.__fileReads || []).map(r => r.rel))
    await PL.shot('w41-safe2-med101-broken-tile-1600-dark')
    PL.step(Boolean(broken) && !broken.img && broken.ph === 'Unavailable' && reads.includes('broken.png') && good.length === 2 && good.every(t => t.img && t.decoded) && new Set(all.map(t => t.h)).size === 1,
      `${at} MED-101: the undecodable picture of a granted folder shows the house placeholder "Unavailable" (no broken-image icon); its neighbours show their pictures; same tile size ${JSON.stringify({ all, reads })}`)
  }

  // VID-175: a refused drop on the Sound track (MiniMax H3 Frames) is a fact AT the Sound track, not the line above
  // Generate (fsh-issue). Two refusals: a file from outside Hermes (no path in the drop) and a link that is no sound.
  {
    const SH = '[data-slot="shoot"] '
    const PROJECT = { project_id: 'prj_' + '43'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: ['D:/harbour'] }
    await openProject(PL, { project: PROJECT })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    const pick = require('./video-pick.cjs')(() => page, SH)
    await pick.choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local')
    await pick.choose(SH + '[data-testid="fsh-target"]', 'minimax-h3-frames-v1')
    await page.waitForSelector(SH + '[data-testid="fsh-sound-track"]', { timeout: 6000 })
    const dropOn = (kind) => page.evaluate(([s, k]) => {
      const el = document.querySelector(s + '[data-testid="fsh-sound-track"]')
      const dt = new DataTransfer()
      if (k === 'file') dt.items.add(new File(['x'], 'line-take.wav', { type: 'audio/wav' }))
      else dt.setData('text/uri-list', 'https://example.invalid/still.png')
      el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
    }, [SH, kind])
    const where = () => page.evaluate(s => {
      const track = document.querySelector(s + '[data-testid="fsh-sound-track"]')
      const r = track.querySelector('[data-testid="fsh-sound-refused"]')
      const issue = document.querySelector(s + '[data-testid="fsh-issue"]')
      const tb = track.getBoundingClientRect(), rb = r ? r.getBoundingClientRect() : null
      return { atTrack: r ? r.textContent : null, inside: Boolean(rb && rb.top >= tb.top && rb.bottom <= tb.bottom + 1 && rb.left >= tb.left - 1 && rb.right <= tb.right + 1), issue: issue ? issue.textContent : null, track: (track.querySelector('[data-testid="fsh-sound-track-item"]') || { dataset: {} }).dataset.path || null }
    }, SH)
    await dropOn('file')
    await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-sound-track"] [data-testid="fsh-sound-refused"]')), SH, 4000)
    const w1 = await where()
    await PL.shot('w41-safe2-vid175-track-refusal-1600-dark')
    PL.step(w1.atTrack === 'Files dropped from outside Hermes cannot be placed here' && w1.inside && !w1.issue && !w1.track,
      `${at} VID-175: a file dropped from outside Hermes on the Sound track is refused at the Sound track (inside its block), not above Generate ${JSON.stringify(w1)}`)
    await dropOn('link')
    await until(s => { const r = document.querySelector(s + '[data-testid="fsh-sound-track"] [data-testid="fsh-sound-refused"]'); return Boolean(r && !/outside Hermes/.test(r.textContent)) }, SH, 4000)
    const w2 = await where()
    PL.step(Boolean(w2.atTrack) && !/outside Hermes/.test(w2.atTrack) && w2.inside && !w2.issue && !w2.track,
      `${at} VID-175: a link that is no sound is refused at the Sound track too, with its own reason; the track stays empty ${JSON.stringify(w2)}`)
    const gone = await until(s => !document.querySelector(s + '[data-testid="fsh-sound-refused"]'), SH, 5000)
    PL.step(gone, `${at} VID-175: the refusal leaves by itself (a fact for the moment, no lasting line)`)
  }

  // VID-173 (w39-p4-walk F5): a keyframe picture chosen from a folder the project does not know is taken by itself
  // (imported + staged for Video, the dropped-picture path); the folder does NOT join the project's approved_roots
  // (no PUT /projects/metadata, the Media folder list unchanged). A picture of an approved folder keeps its path.
  {
    const SH = '[data-slot="shoot"] '
    const ROOT = 'D:/harbour', OTHER = 'D:/elsewhere/gull.png', INSIDE = ROOT + '/quay.png'
    const PROJECT = { project_id: 'prj_' + '44'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
    const SEED = () => {
      const base = window.fakeRest
      const W = window.__w173 = { meta: [], imports: [], stages: [] }
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/projects/metadata' && opts.method === 'PUT') { W.meta.push(JSON.parse(JSON.stringify(b.approved_roots || []))); return { revision: (b.expected_revision || 3) + 1, approved_roots: b.approved_roots } }
        if (url === '/projects/image-producer/import') {
          W.imports.push({ path: b.path || null, picked: b.picked === true, roots: b.approved_roots || null })
          // As routes/image/import_1.py: `picked` reads the one file; otherwise a path needs an approved root holding it.
          if (b.path && !b.picked && !(b.approved_roots || []).some(r => String(b.path).startsWith(r + '/'))) { const e = new Error('422: {"error":{"code":"path_refused","message":"The file is outside the folders Continuo may read"}}'); e.statusCode = 422; throw e }
          return { schema: 'studio.image-producer-operation/1', kind: 'image_import_result', owner_scope: b.owner_scope, operation_id: b.operation_id, image_producer_job_id: 'imgjob_' + '0'.repeat(28) + 'a173', state: 'published', replayed: false, width: 160, height: 90, imported: { file_name: String(b.path || '').split('/').pop() }, render_spec: null }
        }
        if (url === '/projects/image-producer/stage-opening-frame') { W.stages.push(b.image_producer_job_id) }
        // The project's Video state as routes/projects/state_1.py keeps it (w30-fix3's fake), so the save succeeds.
        if (url === '/projects/state') { W.rev = (W.rev || 3) + (opts.method === 'PUT' ? 1 : 0); if (opts.method === 'PUT') W.state = JSON.parse(JSON.stringify(b.state || {})); return { project_id: b.project_ref && b.project_ref.project_id, revision: W.rev, updated_at: '2026-11-14T12:00:00Z', state: JSON.parse(JSON.stringify(W.state || {})) } }
        return base(url, opts)
      }
    }
    await openProject(PL, { project: PROJECT, before: [`(${SEED})()`] })
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    const pick = require('./video-pick.cjs')(() => page, SH)
    await pick.choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local')
    await pick.choose(SH + '[data-testid="fsh-target"]', 'minimax-h3-frames-v1')
    if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-work"]:not([hidden])')), SH))) await page.click(SH + '[data-testid="fsh-tool-editor"]', { timeout: 3000 })
    await page.waitForSelector(SH + '[data-testid="fsh-work"]:not([hidden]) [data-testid="fsh-kf-track"]', { timeout: 5000 })
    const roots = () => page.evaluate(() => { const c = window.__storage.console || {}; return { stored: c.approvedRoots || null, media: [...document.querySelectorAll('[data-testid="media-col-folder"], [data-testid="media-source-folder"]')].map(e => e.textContent) } })
    const before = await roots()
    const addAt = async (picked, frameShare) => {
      await page.evaluate(p => { window.hermesDesktop.selectPaths = async () => [p] }, picked)
      const tb = await page.locator(SH + '[data-testid="fsh-kf-track"]').boundingBox()
      const lane = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="fsh-kf-lane"]').getBoundingClientRect(); return { l: l.left, w: l.width } }, SH)
      await page.mouse.click(lane.l + frameShare * lane.w, tb.y + tb.height - 8, { button: 'right' })
      await page.waitForSelector(SH + '[data-testid="fsh-kf-menu"] [data-cmd="add"]', { timeout: 3000 })
      await page.click(SH + '[data-testid="fsh-kf-menu"] [data-cmd="add"]')
    }
    const sources = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => e.dataset.source).filter(Boolean), SH)
    await addAt(OTHER, 0.5)
    // Settled: the keyframe holds the picture (its own path on the base, or the staged copy) and, on the base, the
    // folder write that followed it has landed.
    await until(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].some(e => /prepared/.test(e.dataset.source || '') || e.dataset.source === 'D:/elsewhere/gull.png'), SH, 6000)
    await until(() => window.__w173.meta.length > 0, null, 2500)
    const after = await roots(), src1 = await sources(), w1 = await page.evaluate(() => JSON.parse(JSON.stringify(window.__w173)))
    await PL.shot('w41-safe2-vid173-keyframe-taken-1600-dark')
    PL.step(w1.meta.length === 0 && JSON.stringify(after.stored) === JSON.stringify(before.stored) && !JSON.stringify(after).includes('elsewhere')
      && w1.imports.length === 1 && w1.imports[0].path === OTHER && w1.imports[0].picked && w1.stages.length === 1 && src1.some(s => /prepared/.test(s)) && !src1.includes(OTHER),
      `${at} VID-173: a keyframe chosen from a folder the project does not know is taken alone (imported + staged); D:/elsewhere joins no approved_roots ${JSON.stringify({ before, after, src1, w1 })}`)
    await addAt(INSIDE, 0.85)
    await until(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source === 'D:/harbour/quay.png'), SH, 6000)
    const src2 = await sources(), w2 = await page.evaluate(() => JSON.parse(JSON.stringify(window.__w173)))
    PL.step(src2.includes(INSIDE) && w2.imports.length === 1 && w2.meta.length === 0,
      `${at} VID-173: a keyframe of an approved folder keeps its own path (no import, no folder write) ${JSON.stringify({ src2, imports: w2.imports.length, meta: w2.meta })}`)
  }
}
