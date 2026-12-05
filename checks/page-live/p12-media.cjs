'use strict'
// Film Suite page-live section P12Media (run alone with --only P12Media): lane p12-med.
// Item 1 (BCK-002, MED-017): after opening a moved project the Media column counts every file of its folders (the
//   fake /media/list answers like the backend from 906ec041 on: it lists the folders the PAGE sends, so a page that
//   keeps the previous place's roots shows "All media 0"; the backend now reads the server's list).
// Item 3 (MED-007, Keep part of VID-035), reference: a revision check answered 409 and shown, never silent
//   [VGD:19-20]; flag and stars separate (Lightroom, Media charter decision 3). The fake marks store answers like
//   routes/media/feed_1.py: a stale expected_revision is HTTP 409 media_marks_conflict (thrown as the host's rest
//   throws it: "409: {...}", statusCode 409).
//   a. a hand flag whose first write meets a 409 (Hermes wrote a rating meanwhile) ends set, Hermes' rating stays,
//      and both hold after a reload of the marks (a fresh boot of the page on the same store);
//   b. a Hermes write (store change + media.changed event) shows on the tile without a reload;
//   c. tile + K keeps a clip and it is still kept after a reload (data-kept=true);
//   d. a write that fails twice shows "Mark not saved" + Retry on that tile; Retry saves it.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P12MED'
  const ROOT = 'D:/harbour-copy'
  const OLD = 'D:/harbour-demo'
  const PROJECT = { project_id: 'prj_' + '12'.repeat(16), name: 'Harbour Demo', revision: 4, approved_roots: [ROOT] }
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const CLIP = 'studio:11111111-2222-3333-4444-555555555555'
  const PIC = 'imgjob_' + '9'.repeat(32)
  const FILES = (() => {
    const now = Date.now() / 1000, out = []
    for (let i = 0; i < 5; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60, ref: 'folder:' + String(i).repeat(32) })
    return out
  })()
  const SEED = ([files, root, old, kept]) => {
    const S = window.__fake
    // The store survives a reload of the page: the section carries it over like the backend's file on disk.
    const M = window.__p12 = kept || { revision: 1, items: {}, writes: [], conflicts: 0, failNext: 0, lists: [], raced: 0 }
    M.slowRead = null
    S.mediaFiles = { [root]: files }
    const base = window.fakeRest
    const conflict = () => { const e = new Error('409: {"error":{"code":"media_marks_conflict","message":"The marks changed meanwhile."}}'); e.statusCode = 409; return e }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith(root + '/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/media/list') {
        // The backend (lane p12-med item 2): the server's folders, whatever the page sends.
        M.lists.push(JSON.parse(JSON.stringify(b.approved_roots || [])))
        const assets = (S.mediaFiles[root] || []).slice()
        return { assets, errors: [], summary: { files_found: assets.length, files_returned: assets.length, truncated: false, truncated_reason: null, max_depth: 4, per_root: [{ root, files_found: assets.length, dirs_skipped: 0 }], sounds_unread: 0 } }
      }
      if (url === '/media/marks/read') {
        const answer = { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.items)) }
        // A read that left before a write and arrives after it (a poll or media.changed read in flight): it answers
        // the marks as they were when it left. The step releases it once the write is stored (a signal, not a time).
        if (M.slowRead === 'arm') { M.slowRead = 'held'; return new Promise(done => { M.release = () => { M.slowRead = 'done'; done(answer) } }) }
        // The read after a 409: Hermes' media.changed arrives while it runs (the backend emits on every marks write),
        // so a second read starts before this one answers.
        if (M.eventOnRead) { M.eventOnRead = false; M.raced += 1; window.__emit('media.changed', {}) }
        return answer
      }
      if (url === '/media/marks/write') {
        if (M.failNext > 0) { M.failNext -= 1; M.conflicts += 1; throw conflict() }
        if (b.expected_revision !== M.revision) { M.conflicts += 1; if (M.raceOnConflict) { M.raceOnConflict = false; M.eventOnRead = true } throw conflict() }
        M.writes.push(JSON.parse(JSON.stringify(b.changes || [])))
        for (const c of b.changes || []) { const m = { ...(M.items[c.item_id] || {}) }; for (const k of ['rating', 'rejected', 'kept', 'tags']) if (k in c) m[k] = c[k]; if (m.kept) m.kept_at = 1761730000; M.items[c.item_id] = m }
        M.revision += 1
        if (M.slowRead === 'held' && M.release) setTimeout(M.release, 0)
        return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.items)) }
      }
      return base(url, opts)
    }
  }
  const boot = async (mod = 'image', kept = null) => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
    PL.savedStorage = { 'filmSuite.page.module': mod, 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, ROOT, OLD, kept])})`] })
    await page.evaluate(([p, old]) => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      // The moved copy: the page still remembers the previous place's folder (what it held before the move).
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: [old] } } }) : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, [PROJECT, OLD])
    if (!kept) {
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      await chooser.waitFor({ timeout: 8000 })
      await chooser.click()
    } else {
      // The reload: the page comes back with the project it had open (the host restores the context).
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 91 }) }, PROJECT)
    }
    await page.waitForSelector(BAR, { timeout: 8000 })
    await page.waitForFunction(n => (document.querySelector('[data-testid="frame-bar"]') || {}).textContent.includes(n), PROJECT.name, { timeout: 8000 })
  }
  const tile = id => `${COL} [data-testid="media-col-item"][data-job-id="${id}"]`
  const tileState = id => page.evaluate(s => { const e = document.querySelector(s); return e ? { kept: e.dataset.kept, flag: Boolean(e.querySelector('[data-testid="media-col-kept"]')), stars: (e.querySelector('[data-testid="media-col-rating"]') || {}).textContent || '', failed: Boolean(e.querySelector('[data-testid="media-col-mark-failed"]')) } : null }, tile(id))
  const store = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__p12)))

  // ---- Item 1: Media counts every file of the moved project's folders.
  await boot('image')
  await page.waitForFunction(c => { const s = document.querySelector(c + ' [data-testid="media-col-filter"]') /* Changed by w32-fix5 GEM-202: the funnel holds the bins */; return s && document.querySelectorAll(c + ' [data-testid="media-col-item"][data-kind="image"]').length > 0 }, COL, { timeout: 10000 })
  const files = await page.evaluate(c => [...document.querySelectorAll(c + ' [data-testid="media-col-item"]')].filter(e => /^D:\/harbour-copy\//.test(e.dataset.jobId)).length, COL)
  PL.step(files === FILES.length, `${at} 1: after opening the moved copy the Media column shows every file of its folder (${files} of ${FILES.length})`)

  // ---- Item 3a: a hand flag that meets a 409 ends set; Hermes' rating stays; both hold after a reload.
  await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
  await page.waitForSelector(tile(CLIP) + ' .fmc-tile', { timeout: 8000 })
  // Hermes rates the clip (3 stars); its media.changed read is still in flight when the artist presses K.
  await page.evaluate(([clip]) => { const M = window.__p12; M.items[clip] = { rating: 3 }; M.revision += 1; M.slowRead = 'arm'; M.raceOnConflict = true; window.__emit('media.changed', {}) }, [CLIP])
  await page.waitForFunction(() => window.__p12.slowRead === 'held', null, { timeout: 6000 })
  await page.click(tile(CLIP) + ' .fmc-tile')
  await page.waitForFunction(s => { const t = document.querySelector(s + ' .fmc-tile'); return t && t.getAttribute('aria-pressed') === 'true' && document.activeElement === t }, tile(CLIP), { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForFunction(id => { const m = (window.__p12.items[id] || {}); return m.kept === true }, CLIP, { timeout: 6000 })
  await page.waitForFunction(() => window.__p12.slowRead === 'done', null, { timeout: 6000 })
  // The late read has landed (and every read it triggers); the tile must still show the flag.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.waitForFunction(s => { const e = document.querySelector(s); return e && e.querySelector('[data-testid="media-col-rating"]') }, tile(CLIP), { timeout: 6000 })
  const a1 = { tile: await tileState(CLIP), store: await store() }
  PL.step(a1.store.raced === 1 && a1.store.conflicts === 1 && a1.store.items[CLIP].kept === true && a1.store.items[CLIP].rating === 3 && a1.tile.kept === 'true' && a1.tile.flag && a1.tile.stars === '★★★' && !a1.tile.failed,
    `${at} 3a: the flag's first write met a 409 (Hermes rated meanwhile), the page read, put the flag on top and wrote again; a read that left before the write and landed after it does not take the flag away: kept and Hermes' 3 stars both stored and shown ${JSON.stringify({ tile: a1.tile, conflicts: a1.store.conflicts, raced: a1.store.raced, mark: a1.store.items[CLIP] })}`)

  // ---- Item 3c (+3a after reload): a fresh boot of the page on the same store shows kept + stars.
  await boot('shoot', a1.store)
  await page.waitForSelector(tile(CLIP) + ' .fmc-tile', { timeout: 8000 })
  await page.waitForFunction(s => { const e = document.querySelector(s); return e && e.dataset.kept === 'true' }, tile(CLIP), { timeout: 6000 })
  const c1 = await tileState(CLIP)
  PL.step(c1.kept === 'true' && c1.flag && c1.stars === '★★★', `${at} 3c: after a reload the clip kept by tile + K is still kept (data-kept=true, flag) and keeps its 3 stars ${JSON.stringify(c1)}`)

  // ---- Item 3b: a Hermes write reaches the open column without a reload (media.changed).
  await page.evaluate(([pic]) => { const M = window.__p12; M.items[pic] = { rating: 4 }; M.revision += 1; window.__emit('media.changed', {}) }, [PIC])
  await page.waitForFunction(s => { const e = document.querySelector(s + ' [data-testid="media-col-rating"]'); return e && e.textContent === '★★★★' }, tile(PIC), { timeout: 6000 })
  const b1 = await tileState(PIC)
  PL.step(b1.stars === '★★★★', `${at} 3b: Hermes' 4 stars on a picture show on its tile at once, without a reload ${JSON.stringify(b1)}`)

  // ---- Item 3d: a write that fails twice says so on the tile with Retry; Retry saves it.
  await page.evaluate(() => { window.__p12.failNext = 2 })
  await page.click(tile(CLIP) + ' .fmc-tile')
  await page.waitForFunction(s => { const t = document.querySelector(s + ' .fmc-tile'); return t && document.activeElement === t }, tile(CLIP), { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForSelector(tile(CLIP) + ' [data-testid="media-col-mark-failed"]', { timeout: 6000 })
  const d1 = { tile: await tileState(CLIP), text: await page.locator(tile(CLIP) + ' [data-testid="media-col-mark-failed"]').innerText(), store: await store() }
  PL.step(d1.tile.failed && /^Mark not saved\s*Retry$/.test(d1.text.trim()) && d1.store.items[CLIP].kept === true && d1.tile.kept === 'true',
    `${at} 3d: the unkeep that failed twice shows "Mark not saved" + Retry on its tile and the tile shows the stored mark (still kept), not the lost change ${JSON.stringify({ text: d1.text, tile: d1.tile })}`)
  await page.click(tile(CLIP) + ' [data-testid="media-col-mark-retry"]')
  await page.waitForFunction(id => !(window.__p12.items[id] || {}).kept, CLIP, { timeout: 6000 })
  await page.waitForFunction(s => { const e = document.querySelector(s); return e && e.dataset.kept === 'false' && !e.querySelector('[data-testid="media-col-mark-failed"]') }, tile(CLIP), { timeout: 6000 })
  const d2 = await tileState(CLIP)
  PL.step(d2.kept === 'false' && !d2.failed, `${at} 3d: Retry saves the unkeep; the failure line goes ${JSON.stringify(d2)}`)
  // ---- Lane p12-medb 3e: a failed mark stays on its tile when another tile's mark saves meanwhile (never silently gone).
  const CLIP2 = 'studio:22222222-3333-4444-5555-666666666666'
  await page.evaluate(id => { window.__fake.feedExtra = [{ kind: 'video', module: 'shoot', item_id: id, label: 'Harbour wide at dusk', prompt: 'Harbour wide at dusk', settings: { duration_seconds: 6, seed: 5 }, target_id: 'minimax-h3-t2v', finished_at: Date.now() / 1000 - 400, width: 1280, height: 720 }]; window.__emit('media.changed', {}) }, CLIP2)
  await page.waitForSelector(tile(CLIP2) + ' .fmc-tile', { timeout: 6000 })
  await page.evaluate(() => { window.__p12.failNext = 2 })
  await page.click(tile(CLIP) + ' .fmc-tile')
  await page.waitForFunction(s => { const t = document.querySelector(s + ' .fmc-tile'); return t && document.activeElement === t }, tile(CLIP), { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForSelector(tile(CLIP) + ' [data-testid="media-col-mark-failed"]', { timeout: 6000 })
  const writesBefore = (await store()).writes.length
  await page.click(tile(CLIP2) + ' .fmc-tile')
  await page.waitForFunction(s => { const t = document.querySelector(s + ' .fmc-tile'); return t && document.activeElement === t }, tile(CLIP2), { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForFunction(([s, n]) => window.__p12.writes.length > n && (document.querySelector(s) || { dataset: {} }).dataset.kept === 'true', [tile(CLIP2), writesBefore], { timeout: 6000 })
  const e1 = { clip: await tileState(CLIP), clip2: await tileState(CLIP2), store: await store() }
  PL.step(e1.clip2.kept === 'true' && e1.clip.failed && e1.clip.kept === 'false' && !e1.store.items[CLIP].kept,
    `${at} 3e: a second clip's keep saved; the first clip's keep that failed twice still shows "Mark not saved" + Retry on its tile ${JSON.stringify({ clip: e1.clip, clip2: e1.clip2 })}`)
  if (e1.clip.failed) {
    await page.click(tile(CLIP) + ' [data-testid="media-col-mark-retry"]')
    await page.waitForFunction(s => { const e = document.querySelector(s); return e && e.dataset.kept === 'true' && !e.querySelector('[data-testid="media-col-mark-failed"]') }, tile(CLIP), { timeout: 6000 })
  }
  const e2 = { clip: await tileState(CLIP), store: await store() }
  PL.step(e1.clip.failed && e2.clip.kept === 'true' && e2.store.items[CLIP].kept === true && (e2.store.items[CLIP2] || {}).kept === true,
    `${at} 3e: Retry then saves the first clip's keep and the second clip stays kept ${JSON.stringify({ clip: e2.clip, mark: e2.store.items[CLIP], clip2: e2.store.items[CLIP2] })}`)
  if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, 'p12-media-1600.png') }) }
}
