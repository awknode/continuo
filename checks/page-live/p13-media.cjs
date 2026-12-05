'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section P13Media (run alone with --only P13Media): lane p13-med.
// Item 2 (VID-100, MED-007; reference: Lightroom's grid flag = the Loupe's flag, one store; here the Take tab's Kept
//   writes /media/marks/write [{item_id: <take id>, kept}]): in a copied project the take has no ledger row, the column
//   lists its file (source 'file') with take_id from /media/list (routes/media/routes_1.py _media_folder_take_id).
//   a. tile selected + K writes exactly the Take tab's change [{item_id: take id, kept: true}], the tile shows the flag;
//   b. the menu's Keep is offered on that tile and unkeeps with the same write;
//   c. Hermes (continuo_media_marks_write + media.changed) keeps the take: the file tile shows the flag without reload;
//   d. a clip file without take_id offers no Keep (nothing to keep it under).
// Item 3 (MED-023, Media decision 4+5; reference: Resolve / Lightroom keywords: a name, not an object):
//   a. the column item menu (Continuo's own) offers "Use as reference…"; it opens one name field (no form) whose
//      suggestions include the script's characters (MARA from the fixture's derived.characters);
//   b. Enter stores /projects/references/use {name, item {id, kind, label}}; the tile shows the name;
//   c. a second picture named " mara " (other case and spaces) joins the SAME reference: one reference, two items;
//   d. a Hermes write (continuo_reference_use + media.changed) shows on its tile without a reload;
//   e. a right click on a library tile and on the large picture opens Continuo's menu (the native menu is prevented).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'P13MED'
  const ROOT = 'D:/harbour-copy'
  const OLD = 'D:/harbour-demo'
  const PROJECT = { project_id: 'prj_' + '13'.repeat(16), name: 'Harbour Demo', revision: 4, approved_roots: [ROOT] }
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const CLIP = 'studio:11111111-2222-3333-4444-555555555555'
  const PIC = 'imgjob_' + '9'.repeat(32)
  const FILES = (() => {
    const now = Date.now() / 1000, out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60, ref: 'folder:' + String(i).repeat(32) })
    out.push({ path: `${ROOT}/output/Harbour-Demo_video_free_2.mp4`, name: 'Harbour-Demo_video_free_2.mp4', kind: 'video', bytes: 5000, modified: now - 600, ref: 'folder:' + 'a'.repeat(32), take_id: 'studio:' + 'c3'.repeat(16) })
    out.push({ path: `${ROOT}/clips/phone.mp4`, name: 'phone.mp4', kind: 'video', bytes: 6000, modified: now - 700, ref: 'folder:' + 'b'.repeat(32) })
    return out
  })()
  const SEED = ([files, root, old, kept]) => {
    const S = window.__fake
    // The store survives a reload of the page: the section carries it over like the backend's file on disk.
    const M = window.__p13 = kept || { revision: 1, items: {}, writes: [], conflicts: 0, failNext: 0, lists: [], raced: 0 }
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
    await PL.install('full', { before: [seedScript((() => { const views = scriptViews(PROJECT.name); return frameData({ views, script: { [PROJECT.project_id]: { revision: 1, view: views.imported } } }) })()), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, ROOT, OLD, kept])})`] })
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
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const tile = id => `${COL} [data-testid="media-col-item"][data-job-id="${id}"]`
  const TAKEF = 'studio:' + 'c3'.repeat(16)
  const FILE = `${ROOT}/output/Harbour-Demo_video_free_2.mp4`
  const PHONE = `${ROOT}/clips/phone.mp4`
  const state = id => page.evaluate(s => { const e = document.querySelector(s); return e ? { kept: e.dataset.kept, flag: Boolean(e.querySelector('[data-testid="media-col-kept"]')) } : null }, tile(id))
  const store = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__p13)))

  await boot('image')
  await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
  await page.waitForSelector(tile(FILE) + ' .fmc-tile', { timeout: 10000 })
  // a. tile + K
  await page.click(tile(FILE) + ' .fmc-tile')
  await page.waitForFunction(s => { const t = document.querySelector(s + ' .fmc-tile'); return t && t.getAttribute('aria-pressed') === 'true' && document.activeElement === t }, tile(FILE), { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForFunction(s => (document.querySelector(s) || {}).dataset?.kept === 'true', tile(FILE), { timeout: 5000 })
  const a = { tile: await state(FILE), store: await store() }
  PL.step(a.store.writes.length === 1 && JSON.stringify(a.store.writes[0]) === JSON.stringify([{ item_id: TAKEF, kept: true }]) && a.store.items[TAKEF].kept === true && a.tile.flag,
    `${at} 2a: the copied take's file tile selected + K writes the Take tab's change [{item_id: <take id>, kept: true}] (one write), the store holds kept and the tile shows the flag ${JSON.stringify({ tile: a.tile, writes: a.store.writes })}`)
  await shot('p13-media-2a-keep-file-take-1600')
  // b. the menu's Keep unkeeps with the same write
  await page.click(tile(FILE) + ' .fmc-tile', { button: 'right' })
  await page.waitForSelector('[data-testid="media-col-menu-keep"]', { timeout: 3000 })
  const label = await page.textContent('[data-testid="media-col-menu-keep"]')
  await page.click('[data-testid="media-col-menu-keep"]')
  await page.waitForFunction(s => (document.querySelector(s) || {}).dataset?.kept === 'false', tile(FILE), { timeout: 5000 })
  const b = await store()
  PL.step(label === 'Unkeep' && b.writes.length === 2 && JSON.stringify(b.writes[1]) === JSON.stringify([{ item_id: TAKEF, kept: false }]) && b.items[TAKEF].kept === false,
    `${at} 2b: the tile menu offers Unkeep on the kept take file and writes [{item_id: <take id>, kept: false}] ${JSON.stringify({ label, writes: b.writes })}`)
  // c. Hermes keeps the take (the agent's marks write + media.changed): the file tile shows the flag without reload
  await page.evaluate(id => { const M = window.__p13; M.items[id] = { ...(M.items[id] || {}), kept: true, kept_at: 1761730000 }; M.revision += 1; window.__emit('media.changed', {}) }, TAKEF)
  await page.waitForFunction(s => (document.querySelector(s) || {}).dataset?.kept === 'true', tile(FILE), { timeout: 6000 })
  const c = await state(FILE)
  PL.step(c.kept === 'true' && c.flag, `${at} 2c: Hermes keeps the take by its id; the copied take's file tile shows the flag without a reload ${JSON.stringify(c)}`)
  // d. a clip file that is no take offers no Keep
  await page.click(tile(PHONE) + ' .fmc-tile', { button: 'right' })
  await page.waitForSelector('[data-testid="media-col-menu"]', { timeout: 3000 })
  const d = await page.evaluate(() => Boolean(document.querySelector('[data-testid="media-col-menu-keep"]')))
  await page.keyboard.press('Escape')
  PL.step(d === false, `${at} 2d: a folder clip that is no take offers no Keep ${JSON.stringify(d)}`)
  // ---- Item 3: Use as reference… with a name.
  const PICS = ['p0', 'p1', 'p2'].map(n => `${ROOT}/pictures/${n}.png`)
  const refs = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__fake.references || { revision: 0, references: [], uses: [] })))
  const refOf = id => page.evaluate(s => { const e = document.querySelector(s + ' [data-testid="media-col-ref"]'); return e ? e.textContent : '' }, tile(id))
  const name = async (id, typed, pickFirst = false) => {
    await page.click(tile(id) + ' .fmc-tile', { button: 'right' })
    await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 })
    await page.click('[data-testid="media-col-menu-reference"]')
    await page.waitForSelector('[data-testid="media-ref-name"]', { timeout: 3000 })
    await page.fill('[data-testid="media-ref-name"]', typed)
    if (pickFirst) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForSelector('[data-testid="media-ref-namer"]', { state: 'detached', timeout: 5000 })
  }
  // a. menu row + name field + script suggestions
  await page.click(tile(PICS[0]) + ' .fmc-tile', { button: 'right' })
  await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 })
  const rowText = await page.textContent('[data-testid="media-col-menu-reference"]')
  await page.click('[data-testid="media-col-menu-reference"]')
  await page.waitForSelector('[data-testid="media-ref-name"]', { timeout: 3000 })
  await page.fill('[data-testid="media-ref-name"]', 'ma')
  await page.waitForSelector('[data-testid="media-ref-option"]', { timeout: 3000 })
  const a3 = await page.evaluate(() => ({ fields: document.querySelectorAll('[data-testid="media-ref-namer"] input').length, opts: [...document.querySelectorAll('[data-testid="media-ref-option"]')].map(o => [o.textContent, o.dataset.source]) }))
  PL.step(rowText === 'Use as reference…' && a3.fields === 1 && a3.opts.some(([t, src]) => t === 'MARA' && src === 'script'), `${at} 3a: the item menu offers "Use as reference…"; it opens one name field whose suggestions hold the script's character MARA ${JSON.stringify({ rowText, ...a3 })}`)
  await shot('p13-media-3a-namer-1600')
  // b. pick MARA (first suggestion) + Enter: stored and shown
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-testid="media-ref-namer"]', { state: 'detached', timeout: 5000 })
  await page.waitForFunction(s => (document.querySelector(s + ' [data-testid="media-col-ref"]') || {}).textContent === 'MARA', tile(PICS[0]), { timeout: 5000 })
  const b3 = await refs()
  PL.step(b3.uses.length === 1 && JSON.stringify(b3.uses[0]) === JSON.stringify({ name: 'MARA', item: { id: 'folder:' + '0'.repeat(32), kind: 'image', label: 'p0.png' } }) && (await refOf(PICS[0])) === 'MARA',
    `${at} 3b: Enter stores /projects/references/use {name MARA, item {folder ref, image, label}} and the tile shows MARA ${JSON.stringify(b3.uses)}`)
  // c. the same name in another case and spacing = the same reference
  await name(PICS[1], '  mara ')
  await page.waitForFunction(s => (document.querySelector(s + ' [data-testid="media-col-ref"]') || {}).textContent === 'MARA', tile(PICS[1]), { timeout: 5000 })
  const c3 = await refs()
  PL.step(c3.references.length === 1 && c3.references[0].name === 'MARA' && c3.references[0].items.length === 2, `${at} 3c: a second picture named " mara " joins the same reference (one reference MARA, two items) ${JSON.stringify(c3.references)}`)
  await shot('p13-media-3c-one-reference-1600')
  // d. Hermes names the third picture HARBOUR: the tile shows it without a reload
  await page.evaluate(id => { const R = window.__fake.references; R.references.push({ name: 'HARBOUR', key: 'harbour', items: [{ id, kind: 'image', label: 'p2.png', by: 'hermes', at: '2026-11-01T12:00:00Z' }] }); R.revision += 1; window.__emit('media.changed', {}) }, 'folder:' + '2'.repeat(32))
  await page.waitForFunction(s => (document.querySelector(s + ' [data-testid="media-col-ref"]') || {}).textContent === 'HARBOUR', tile(PICS[2]), { timeout: 6000 })
  PL.step((await refOf(PICS[2])) === 'HARBOUR', `${at} 3d: Hermes' name (references write + media.changed) shows on its tile without a reload`)
  // e. the library and the large view: Continuo's menu, never Chromium's
  await MC.openLibrary(page)
  const LIB = '[data-testid="film-suite-media"]'
  await page.waitForSelector(LIB, { timeout: 8000 })
  await page.waitForSelector(`${LIB} [data-testid="media-tile"][data-kind="image"]`, { timeout: 8000 })
  const native = sel => page.evaluate(s => { const t = document.querySelector(s); if (!t) return null; const r = t.getBoundingClientRect(); const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 }); t.dispatchEvent(ev); return ev.defaultPrevented }, sel)
  const libPrevented = await native(`${LIB} [data-testid="media-tile"][data-kind="image"]`)
  const libMenu = await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 }).then(() => true)
  await page.keyboard.press('Escape')
  await page.dblclick(`${LIB} [data-testid="media-tile"][data-kind="image"]`)
  await page.waitForSelector('[data-testid="lightbox"] [data-testid="lb-image"]', { timeout: 8000 })
  const lbPrevented = await native('[data-testid="lightbox"] [data-testid="lb-image"]')
  const lbMenu = await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 }).then(() => true)
  await page.keyboard.press('Escape')
  PL.step(libPrevented === true && libMenu && lbPrevented === true && lbMenu, `${at} 3e: a right click on a library picture and on the large picture is Continuo's menu with "Use as reference…" (Chromium's prevented) ${JSON.stringify({ libPrevented, libMenu, lbPrevented, lbMenu })}`)
}
