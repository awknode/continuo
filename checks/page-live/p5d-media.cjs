'use strict'
// Film Suite page-live section P5dMedia (run alone with --only P5dMedia): lane p5d-med, the artist's own material on
// every surface (ship review REV-9/13/15/16/35/50/62). The fake /media/list answers the old demo project's shape:
// 6 pictures, 17 clips and 1 song in D:/demo-project. Each step fails on the base bundle (d135eb40) with its value.
//  2. The Media column on Image, Video and Cut lists the folder files with the results, filtered by the page's
//     types, newest first; the footer counts what it shows ("N items", never "0 of 0 results"); Hermes reads the
//     same count (continuo_suite_state media.count/total) and media_select selects a folder file.
//  3. No grey placeholder block for a clip (media-file-vidph) in the column or the library: a poster frame.
//  4. The library's "Your folders" has the Results toolbar (search, sort with chevron, Grid / Loupe / Compare);
//     its bins count from the same source as the type chips (All media = every file shown).
//  5. A sound opens in Audio: double-click / Enter in the column, "Open in Audio" in its menu, draggable.
const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5DMED'
  const ROOT = 'D:/demo-project'
  const PROJECT = { project_id: 'prj_' + '5d'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT, ROOT + '/sound'], shoot: { revision: 1, state: { approvedRoots: [ROOT, ROOT + '/sound'] } } } // as the real demo project: the sound folder is a root of its own
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const MD = '[data-testid="film-suite-media"] '
  const FILES = (() => {
    // Changed by owner (gate after the w21 merges): before 04:00 the clips (dated 2 h back) fell into a 'Yesterday' group
    // below the fold (2 of 17 posters at 01:20). The files are dated from at least 04:00 today; same order and gaps.
    const early = new Date(); early.setHours(4, 0, 0, 0)
    const now = Math.max(Date.now(), early.getTime()) / 1000
    const out = []
    for (let i = 0; i < 6; i++) out.push({ path: `${ROOT}/pictures/still ${i + 1}.png`, name: `still ${i + 1}.png`, kind: 'image', bytes: 600000 + i, modified: now - 3600 - i * 60 })
    for (let i = 0; i < 17; i++) out.push({ path: `${ROOT}/clips/frames_${String(i + 1).padStart(5, '0')}.mp4`, name: `frames_${String(i + 1).padStart(5, '0')}.mp4`, kind: 'video', bytes: 3000000 + i, modified: now - 7200 - i * 60, duration: 4.5, fps: 24, frame_count: 107, stream_count: 2 })
    out.push({ path: `${ROOT}/sound/song-a.mp3`, name: 'song-a.mp3', kind: 'audio', bytes: 4000000, modified: now - 10800, duration: 182, sample_rate: 44100, channels: 2 })
    return out
  })()
  const SEED = files => {
    window.__fake.mediaFiles = { 'D:/demo-project': files, 'D:/demo-project/sound': [] }
    window.__fake.p5dThumbs = []
    // /media/thumb as the p5d backend answers it: a picture and a clip (poster frame) as a JPEG data URL; a sound
    // only with stored peaks (none here: 404 thumbnail unavailable).
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/demo-project/')) {
        window.__fake.p5dThumbs.push(b.path)
        if (/\.mp3$/i.test(b.path)) { const e = new Error('404: {"error":"thumbnail unavailable"}'); e.statusCode = 404; throw e }
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = /\.mp4$/i.test(b.path) ? '#357' : '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      return base(url, opts)
    }
  }
  const boot = async (mod, size = { width: 1600, height: 1000 }) => {
    PL.frame = null
    await page.setViewportSize(size)
    await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false }, mod).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': mod, 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify(FILES)})`] })
    // Open the project the way the artist does (the Shoot workbench takes the approved folders from /projects/open),
    // as w10-audio does; a bare context set leaves the workbench's approvedRoots empty.
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
      window.__pickList = ['D:/demo-project']; window.hermesDesktop.selectPaths = async () => ['D:/demo-project']
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
  }
  const go = async id => {
    await page.click(`${BAR} [data-testid="frame-page-${id}"]`)
    await page.waitForFunction(i => { const p = document.querySelector('[data-testid="film-suite-page"]'); const c = document.querySelector('[data-testid="media-column"]'); return p && p.dataset.page === i && c && c.dataset.page === i }, id, { timeout: 6000 }).catch(() => {})
  }
  // The column once the folder listing landed: its file items, the footer and the body box.
  const column = () => page.evaluate(([c, root]) => {
    const col = document.querySelector(c)
    if (!col) return null
    const items = [...col.querySelectorAll('[data-testid="media-col-item"]')]
    const files = items.filter(i => String(i.dataset.jobId || '').startsWith(root + '/'))
    // Changed by w32-fix5 GEM-202: the All media count the Show entry prints (the column's data-bin-counts).
    const allCount = ((col.dataset.binCounts || '').split(',').find(x => x.startsWith('all:')) || '').split(':')[1]
    const all = allCount !== undefined && allCount !== '' ? Number(allCount) : -1
    const body = col.querySelector('[data-testid="media-col-grid"]').getBoundingClientRect()
    const finished = files.map(i => Number(i.dataset.finished || 0))
    return { all, page: col.dataset.page, types: col.dataset.types, items: items.length, files: files.length, kinds: [...new Set(files.map(i => i.dataset.kind))].sort(),
      foot: (col.querySelector('[data-testid="media-col-count"]') || {}).textContent || '', runTiles: col.querySelectorAll('[data-testid="media-col-running"]').length, bodyH: Math.round(body.height),
      vidph: col.querySelectorAll('[data-testid="media-file-vidph"], .fsp-m-vidph').length,
      clipImgs: files.filter(i => i.dataset.kind === 'video' && i.querySelector('.fmc-frame img')).length, clips: files.filter(i => i.dataset.kind === 'video').length,
      drag: files.filter(i => i.querySelector('.fmc-tile').draggable).length, firstIds: files.slice(0, 3).map(i => i.dataset.jobId) }
  }, [COL, ROOT])
  const waitFiles = n => page.waitForFunction(([c, root, k]) => { const col = document.querySelector(c); return col && [...col.querySelectorAll('[data-testid="media-col-item"]')].filter(i => String(i.dataset.jobId || '').startsWith(root + '/')).length >= k }, [COL, ROOT, n], { timeout: 9000 }).catch(() => {})
  // The footer counts what it shows of everything in the bin (every type): "N items" when that is all, else "x of y items".
  // lane p7-jobs (IMG-119): then " · N running", N = exactly the running tiles the column shows (none: no suffix).
  const footOk = c => Boolean(c) && c.foot === (c.items === c.all ? `${c.items} items` : `${c.items} of ${c.all} items`) + (c.runTiles ? ` · ${c.runTiles} running` : '') && !/results/.test(c.foot)
  const bridgeMedia = async () => { const s = await lastBridge(page); return s && s.media ? s.media : null }
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const x = B.acks.find(y => y.action_id === id); if (x) return x.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])

  // ===== Item 2: the column lists the folder files on Image, Video and Cut =====
  await boot('image')
  await go('image')
  await waitFiles(6)
  const img = await column()
  const nImg = img ? img.items : -1
  PL.step(img && img.files === 6 && JSON.stringify(img.kinds) === '["image"]' && img.bodyH > 100 && footOk(img) && img.all === 29,
    `${at} item 2 Image: the column lists the 6 folder pictures with the results (body ${img && img.bodyH} px), the footer counts what it shows "${img && img.foot}" ${JSON.stringify(img)}`)
  const m1 = await bridgeMedia()
  PL.step(img && img.files === 6 && m1 && m1.count === nImg && m1.total === img.all, `${at} item 2 Image: Hermes reads the same count (continuo_suite_state media.count/total = ${m1 && m1.count}/${m1 && m1.total}, footer ${nImg}) ${JSON.stringify(m1)}`)
  const pick = img && img.firstIds[0]
  // Lane p11-med items 1-2 (MED-053): Hermes names a folder file by its path-free ref (the listing's folder:<32 hex>), never its path.
  const pickRef = await page.evaluate(async p => { const out = await window.fakeRest('/media/list', { method: 'POST', body: { approved_roots: ['D:/demo-project'] } }); window.__fake.mediaListCalls.pop(); return ((out.assets || []).find(a => a.path === p) || {}).ref || null }, pick)
  const sel = pickRef ? await agent('media_select', { id: pickRef }) : null
  await page.waitForFunction(([c, id]) => { const e = [...document.querySelectorAll(c + ' [data-testid="media-col-item"]')].find(i => i.dataset.jobId === id); return e && e.classList.contains('is-selected') }, [COL, pick], { timeout: 4000 }).catch(() => {})
  const selDom = await page.evaluate(([c, id]) => { const e = [...document.querySelectorAll(c + ' [data-testid="media-col-item"]')].find(i => i.dataset.jobId === id); return Boolean(e && e.classList.contains('is-selected')) }, [COL, pick])
  const m1b = await bridgeMedia()
  PL.step(sel && sel.ok === true && selDom && m1b && /^folder:[0-9a-f]{32}$/.test(String(pickRef)) && m1b.selected === pickRef, `${at} item 2: media_select on a folder file selects it in the column and Hermes reads it back ${JSON.stringify({ pick, pickRef, sel, selDom, selected: m1b && m1b.selected })}`)
  await go('shoot')
  await waitFiles(23)
  const vid = await column()
  PL.step(vid && vid.files === 23 && JSON.stringify(vid.kinds) === '["image","video"]' && footOk(vid) && vid.bodyH > 100,
    `${at} item 2 Video: pictures + clips of the folders (23) with the results, footer "${vid && vid.foot}" ${JSON.stringify(vid && { ...vid, firstIds: undefined })}`)
  PL.step(vid && vid.files === 23 && vid.drag === vid.files, `${at} item 2 Video: every folder file in the column is draggable like the library's file tiles (${vid && vid.drag} of ${vid && vid.files})`)
  await go('timeline')
  await waitFiles(24)
  const cut = await column()
  PL.step(cut && cut.files === 24 && JSON.stringify(cut.kinds) === '["audio","image","video"]' && footOk(cut) && cut.items === cut.all && cut.bodyH > 100,
    `${at} item 2 Cut: every folder file (24: pictures, clips, the song) with the results, footer "${cut && cut.foot}" ${JSON.stringify(cut && { ...cut, firstIds: undefined })}`)
  const m3 = await bridgeMedia()
  PL.step(cut && cut.files === 24 && m3 && m3.count === cut.items && m3.total === cut.items, `${at} item 2 Cut: Hermes count ${m3 && m3.count}/${m3 && m3.total} = footer ${cut && cut.items}`)
  // ===== Item 3: poster frames, no grey block (column) =====
  await page.waitForFunction(c => { const col = document.querySelector(c); return col && col.querySelectorAll('[data-kind="video"] .fmc-frame img').length >= 4 }, COL, { timeout: 9000 }).catch(() => {})
  const cut2 = await column()
  PL.step(cut2 && cut2.vidph === 0 && cut2.clipImgs >= 4, `${at} item 3 Cut column: clips show a poster frame (an <img>, ${cut2 && cut2.clipImgs} of ${cut2 && cut2.clips} loaded so far), no grey placeholder (media-file-vidph ${cut2 && cut2.vidph})`)
  await PL.shot('p5d-med-cut-column-1600')
  // ===== Item 4: the library's Your folders has the Results toolbar and one count =====
  await page.keyboard.press('g')
  await page.waitForSelector(MD, { timeout: 6000 }).catch(() => {})
  await page.click(MD + '[data-testid="media-bin-files"], ' + MD + '[data-testid="media-source-files"]').catch(() => {})
  await page.waitForFunction(m => document.querySelectorAll(m + '[data-testid="media-file-tile"]').length >= 20, MD, { timeout: 9000 }).catch(() => {})
  const lib = await page.evaluate(m => {
    const q = x => document.querySelector(m + x)
    const sort = q('[data-testid="media-sort-select"]')
    const chip = [...document.querySelectorAll(m + '[data-testid="media-file-kind"], ' + m + '[data-testid="media-filter"]')].map(b => b.textContent)
    const all = q('[data-testid="media-bin"][data-bin="all"] .fml-bincount')
    const files = q('[data-testid="media-bin-files-count"]') || q('[data-testid="media-source-files"] .fml-bincount') /* w36-media: the folder row's count */
    const chev = sort ? getComputedStyle(sort).backgroundImage !== 'none' || getComputedStyle(sort).appearance !== 'none' : false
    return { view: document.querySelector(m.trim()).dataset.view, search: Boolean(q('[data-testid="media-search"]')), sort: Boolean(sort), chev,
      views: [...document.querySelectorAll(m + '[data-testid^="media-lib-view-"]')].map(b => b.dataset.view), tiles: document.querySelectorAll(m + '[data-testid="media-file-tile"]').length,
      allCount: all ? Number(all.textContent) : null, filesCount: files ? Number(files.textContent) : null, chip,
      vidph: document.querySelectorAll(m + '[data-testid="media-file-vidph"], ' + m + '.fsp-m-vidph').length, posters: document.querySelectorAll(m + 'img[data-poster="true"]').length }
  }, MD)
  PL.step(lib.view === 'files' && lib.search && lib.sort && lib.chev && JSON.stringify(lib.views) === '["grid","list","loupe","compare"]' /* w36-media: + List (GEM-213) */,
    `${at} item 4 library Your folders: search, sort select (with its chevron) and Grid / List / Loupe / Side by side as in Results ${JSON.stringify(lib)}`)
  PL.step(lib.filesCount === 24 && lib.allCount === cut.all && lib.tiles === 24, `${at} item 4 one count: the folder bin counts its 24 files (the files shown: ${lib.tiles}); All media ${lib.allCount} = the column's All media ${cut && cut.all} ${JSON.stringify({ filesCount: lib.filesCount, allCount: lib.allCount, chip: lib.chip })}`)
  await page.fill(MD + '[data-testid="media-search"]', 'frames_0001')
  await page.waitForFunction(m => document.querySelectorAll(m + '[data-testid="media-file-tile"]').length < 20, MD, { timeout: 4000 }).catch(() => {})
  const found = await page.evaluate(m => [...document.querySelectorAll(m + '[data-testid="media-file-tile"]')].map(t => t.dataset.id.split('/').pop()), MD)
  PL.step(found.length === 8 && found.every(n => /^frames_0001\d\.mp4$/.test(n)), `${at} item 4: search in Your folders finds files by name ("frames_0001" -> ${JSON.stringify(found)})`)
  await page.fill(MD + '[data-testid="media-search"]', '')
  // ===== Item 3 (library): poster frames, no grey block =====
  await page.waitForFunction(m => document.querySelectorAll(m + 'img[data-poster="true"]').length >= 4, MD, { timeout: 9000 }).catch(() => {})
  const lib3 = await page.evaluate(m => ({ vidph: document.querySelectorAll(m + '[data-testid="media-file-vidph"], ' + m + '.fsp-m-vidph').length, posters: document.querySelectorAll(m + 'img[data-poster="true"]').length }), MD)
  PL.step(lib3.vidph === 0 && lib3.posters >= 4, `${at} item 3 library: clip tiles show their poster frame (${lib3.posters} loaded), no media-file-vidph block (${lib3.vidph})`)
  await PL.shot('p5d-med-library-files-1600')
  await page.click(MD + '[data-testid="media-grid"]', { position: { x: 4, y: 4 } }).catch(() => {})
  for (let i = 0; i < 3 && await page.locator(MD.trim()).count(); i++) { await page.keyboard.press('Escape'); await page.waitForSelector(MD.trim(), { state: 'detached', timeout: 2000 }).catch(() => {}) }
  // ===== Item 5: a sound opens in Audio (menu, double-click, Hermes) =====
  const SONG = ROOT + '/sound/song-a.mp3'
  const songSel = `${COL} [data-testid="media-col-item"][data-job-id="${SONG}"] .fmc-tile`
  await page.waitForSelector(songSel, { timeout: 6000 }).catch(() => {})
  await page.click(songSel, { button: 'right' }).catch(() => {})
  const menu5 = await page.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-menu"] [role="menuitem"]')].map(b => b.textContent))
  await page.keyboard.press('Escape')
  const drag5 = await page.evaluate(s => { const b = document.querySelector(s); return Boolean(b && b.draggable) }, songSel)
  const libGone = !(await page.locator(MD.trim()).count())
  PL.step(libGone && menu5.includes('Open in Audio') && drag5, `${at} item 5: the song's menu in the column has "Open in Audio" and the tile is draggable ${JSON.stringify({ libGone, menu5, drag5 })}`)
  await page.dblclick(songSel).catch(() => {})
  await page.waitForFunction(p => { const f = document.querySelector('[data-testid="fmu"]'); const pg = document.querySelector('[data-testid="film-suite-page"]'); return pg && pg.dataset.page === 'music' && f && f.dataset.track === p }, SONG, { timeout: 9000 }).catch(() => {})
  const open5 = await page.evaluate(() => ({ page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, track: (document.querySelector('[data-testid="fmu"]') || { dataset: {} }).dataset.track || null }))
  PL.step(open5.page === 'music' && open5.track === SONG, `${at} item 5: double-click on the song in the column opens it in Audio ${JSON.stringify(open5)}`)
  await PL.shot('p5d-med-audio-open-1600')
  PL.frame = null
}
