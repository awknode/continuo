'use strict'
// Film Suite page-live section Load (run alone with --only Load).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const SH = '[data-slot="shoot"] ', MD = '[data-testid="film-suite-media"] '
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    const now = Date.now() / 1000
    const BIG = {}
    for (const root of ['D:/big-a', 'D:/big-b']) BIG[root] = Array.from({ length: 2000 }, (_, i) => {
      const n = (root.endsWith('a') ? 0 : 1) + i * 2, video = n % 2 === 1 && n % 4 === 1
      return video
        ? { path: `${root}/clip-${n}.mp4`, name: `clip-${n}.mp4`, kind: 'video', bytes: 3 * 1048576, modified: now - n, duration: 6, fps: 24, frame_count: 144, stream_count: 1 }
        : { path: `${root}/pic-${n}.png`, name: `pic-${n}.png`, kind: 'image', bytes: 200000, modified: now - n }
    })
    const stub = () => PL.page.evaluate(files => {
      window.__fake.mediaFiles = files
      window.__picks = []; window.__pickNext = null
      window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] }
      const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 16, 16)
      const url = c.toDataURL('image/png')
      const T = window.__thumbs = { active: 0, max: 0, paths: [] }
      window.hermesDesktop.readFileDataUrl = async p => { T.active += 1; T.max = Math.max(T.max, T.active); T.paths.push(p); await new Promise(r => setTimeout(r, 40)); T.active -= 1; return url }
    }, BIG)
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    await PL.install('full')
    await stub()
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    const st = () => PL.page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen)
    const toMedia = async () => { if ((await st()) !== 'media') await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(MD, { timeout: 4000 }); await PL.page.waitForTimeout(300) }
    const calls = () => PL.page.evaluate(() => (window.__fake.mediaListCalls || []).length)
    const chips = () => PL.page.evaluate(s => { const out = [...document.querySelectorAll(s + '[data-testid="media-filter"]')].map(b => b.dataset.filter + ':' + b.querySelector('b').textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')); const src = document.querySelector(s + '[data-testid="media-source-files"]'); if (src) out.push('files:' + document.querySelectorAll(s + '[data-folder="true"]').length + (document.querySelector(s + '[data-folder="true"][aria-pressed="true"]') ? '*' : '')) /* Design change w36-media LOAD-chip (not a weakened check): the sidebar's folder rows count the folders (was the source switch's title); '*' = a folder place is shown (the one just added) */; return out }, MD)
    const tiles = () => PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-file-tile"]').length, MD)
    const roots = () => PL.page.evaluate(() => ((window.__storage.console || {}).approvedRoots || []).slice())
    // Design change w36-media LOAD-place (not a weakened check): a folder is a sidebar place and the library shows one
    // folder at a time (Lightroom's Folders panel); the folder bar above the files names only the place shown.
    const toPlace = async root => { await PL.page.click(MD + `[data-folder="true"][data-root="${root}"]`); await PL.page.waitForSelector(MD + `[data-folder="true"][data-root="${root}"][aria-pressed="true"]`, { timeout: 4000 }) }
    const add = async root => { await PL.page.evaluate(r => { window.__pickNext = r }, root); await PL.page.click(MD + '[data-testid="media-add-folder"]'); await PL.page.waitForTimeout(500) }

    // a) opening Media reads nothing; adding two folders reads nothing.
    await toMedia()
    PL.step((await calls()) === 0, 'LOAD: opening Media does not call /media/list')
    await add('D:/big-a'); await add('D:/big-b')
    PL.step((await calls()) === 0 && (await tiles()) === 0, `LOAD: adding 2 folders reads nothing and shows no tile (${await calls()} calls)`)
    const ch = await chips()
    PL.step(ch.includes('files:2*'), `LOAD: the "Your folders" chip counts folders (2), not files ${JSON.stringify(ch)}`)
    PL.step((await PL.page.textContent(MD + '[data-testid="media-files-ask"]').catch(() => '')).includes('2 folders · files not read.') && await PL.page.locator(MD + '[data-testid="media-show-files"]').count() === 1, 'LOAD: an explicit "Show files" is offered with a plain line')
    // Leave and come back: still nothing read.
    await PL.page.click(MD + '[data-testid="media-back"]'); await PL.page.waitForTimeout(300); await toMedia()
    PL.step((await calls()) === 0 && (await tiles()) === 0, 'LOAD: leaving and reopening Media reads nothing')

    // b) Show files: at most 120 tiles, the shown-line, a live renderer.
    const t0 = Date.now()
    await PL.page.click(MD + '[data-testid="media-show-files"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 10000 }).catch(() => {})
    const showMs = Date.now() - t0
    const r0 = Date.now(); await PL.page.evaluate(() => 1); const rtt = Date.now() - r0
    PL.step(rtt < 1000, `LOAD: the renderer answers right after "Show files" (round trip ${rtt} ms; files on screen after ${showMs} ms)`)
    PL.step((await calls()) === 1, `LOAD: "Show files" asks /media/list exactly once (${await calls()})`)
    PL.step((await tiles()) === 120, `LOAD: 4,000 files -> exactly 120 tiles rendered (${await tiles()})`)
    const line = await PL.page.textContent(MD + '[data-testid="media-files-shown"]').catch(() => '')
    // Design change w36-media LOAD-place: the line counts the folder shown (D:/big-a: 2,000), was both folders (4,000).
    PL.step(line === '120 of 2,000 files shown · newest first', `LOAD: the shown-line says how many of how many (${line})`)
    PL.step((await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-grid"] video').length, MD)) === 0, 'LOAD: no <video> element inside the grid')
    // Design change w36-media LOAD-place: D:/big-a holds only pictures; the clips are in D:/big-b, so the video tiles
    // are read there (same rule: poster or clip glyph, never the grey placeholder, with the m:ss length badge; was ▶ 6 s).
    await toPlace('D:/big-b'); await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"][data-kind="video"]', { timeout: 4000 }).catch(() => {})
    const vph = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"][data-kind="video"]')].map(t => !t.querySelector('[data-testid="media-file-vidph"], .fsp-m-vidph') && Boolean(t.querySelector('img[data-poster="true"], [data-testid="media-file-clipglyph"]')) && /^\d+:\d\d$/.test((t.querySelector('[data-testid="media-file-duration"]') || {}).textContent || '')), MD)
    PL.step(vph.length > 0 && vph.every(Boolean), `LOAD: every video tile shows its poster frame (or the clip glyph when the backend has none; p5d-med item 3: never the grey ▶ placeholder) with its length (${vph.length} video tiles)`)
    await toPlace('D:/big-a'); await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="media-file-tile"][data-kind="video"]').length === 0, MD, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(1500)
    const near = await PL.page.evaluate(s => {
      const grid = document.querySelector(s + '[data-testid="media-grid"]'); const g = grid.getBoundingClientRect()
      const T = window.__thumbs; const far = []
      // Design change w36-media LOAD-place: only the shown folder's (D:/big-a) loads count; D:/big-b was visited for its clips.
      const paths = T.paths.filter(p => p.startsWith('D:/big-a/'))
      for (const p of paths) { const t = [...grid.querySelectorAll('[data-testid="media-file-tile"]')].find(x => x.dataset.id === p); if (!t) { far.push('no tile ' + p); continue } const r = t.getBoundingClientRect(); if (r.top > g.bottom + 260 || r.bottom < g.top - 260) far.push(p) }
      const pictures = grid.querySelectorAll('[data-testid="media-file-tile"][data-kind="image"]').length
      return { loads: paths.length, max: T.max, far: far.slice(0, 4), pictures }
    }, MD)
    PL.step(near.max >= 1 && near.max <= 6, `LOAD: at most 6 pictures load at once (peak ${near.max})`)
    PL.step(near.loads > 0 && near.loads < near.pictures && near.far.length === 0, `LOAD: pictures load only for tiles near the view (${near.loads} of ${near.pictures} picture tiles) ${JSON.stringify(near.far)}`)
    await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="media-grid"]'); g.scrollTop = g.scrollHeight }, MD)
    await PL.page.waitForTimeout(1500)
    const after = await PL.page.evaluate(() => ({ loads: window.__thumbs.paths.filter(p => p.startsWith('D:/big-a/')).length, max: window.__thumbs.max }))
    PL.step(after.loads > near.loads && after.max <= 6, `LOAD: scrolling loads the pictures that come into view, still at most 6 at once (${near.loads} -> ${after.loads}, peak ${after.max})`)

    // c) Show 120 more adds exactly 120.
    const more = await PL.page.textContent(MD + '[data-testid="media-files-more"]').catch(() => '')
    PL.step(more === 'Show 120 more', `LOAD: a "Show 120 more" button follows the last tile (${more})`)
    await PL.page.click(MD + '[data-testid="media-files-more"]'); await PL.page.waitForTimeout(400)
    PL.step((await tiles()) === 240 && (await PL.page.textContent(MD + '[data-testid="media-files-shown"]')).startsWith('240 of 2,000 files shown'), `LOAD: "Show 120 more" adds exactly 120 tiles (${await tiles()})`)
    PL.step((await calls()) === 1, 'LOAD: showing more reads nothing again')
    await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="media-grid"]'); g.scrollTop = 0 }, MD); await PL.page.waitForTimeout(500)
    await PL.shot('media-folders-load-wide')
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(500)
    const nh = await PL.noHScroll()
    PL.step(nh.scroll && nh.page && !nh.offenders.length, `LOAD 560x900: no horizontal scroll ${JSON.stringify(nh.offenders)}`)
    const narrowView = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-files-shown"]'); const r = b && b.getBoundingClientRect(); return { tiles: document.querySelectorAll(s + '[data-testid="media-file-tile"]').length, line: Boolean(r && r.bottom <= window.innerHeight && r.right <= window.innerWidth) } }, MD)
    PL.step(narrowView.tiles <= 240 && narrowView.line, `LOAD 560x900: the shown-line is in view and no more tiles exist (${JSON.stringify(narrowView)})`)
    await PL.shot('media-folders-load-narrow')
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)

    // d) a slow read can be cancelled; the late reply is ignored. An error says so plainly.
    await PL.page.evaluate(() => { window.__fake.mediaListDelay = 1500 })
    await PL.page.click(MD + '[data-testid="media-files-reread"]'); await PL.page.waitForTimeout(250)
    // F3b correction 4: the "large folders take a while" aside is the tooltip, not copy; the spinner glyph is not part of the sentence.
    const reading = await PL.page.textContent(MD + '[data-testid="media-files-reading"] .fsp-m-readtext').catch(() => '')
    const readingTitle = await PL.page.getAttribute(MD + '[data-testid="media-files-reading"] .fsp-m-readtext', 'title').catch(() => '')
    PL.step(/^Reading folders… \d+:\d\d$/.test(reading) && readingTitle === 'Large folders take a while' && await PL.page.locator(MD + '[data-testid="media-files-reading"] .fw-spin [data-spinner]').count() === 1, `LOAD: a slow read shows the Hermes spinner and a plain sentence with its clock (${reading} / ${readingTitle})`)
    await PL.page.click(MD + '[data-testid="media-files-cancel"]'); await PL.page.waitForTimeout(1800)
    PL.step(await PL.page.locator(MD + '[data-testid="media-files-reading"]').count() === 0 && (await tiles()) === 240, 'LOAD: Cancel stops waiting; the late reply changes nothing')
    await PL.page.evaluate(() => { window.__fake.mediaListDelay = 0; window.__fake.mediaListErrors = ['D:/big-b/broken.mp4: Could not inspect this media asset.'] })
    await PL.page.click(MD + '[data-testid="media-files-reread"]'); await PL.page.waitForTimeout(600)
    const err = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="media-files-error"]'); return e ? { text: e.textContent, diag: Boolean(e.querySelector('[data-diagnostic]')) } : null }, MD)
    PL.step(err && /^Your folders could not be read completely\. The files that could be read are shown\./.test(err.text) && err.diag, `LOAD: a read error says so in one plain sentence; the raw message sits under Details ${JSON.stringify(err)}`)
    await PL.page.evaluate(() => { window.__fake.mediaListErrors = null })
    const callsBefore = await calls()

    // e) Music never approves a folder silently.
    await PL.page.click(MD + '[data-testid="media-back"]'); await PL.page.waitForTimeout(200)
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForTimeout(500)
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/songs/night-drive.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH); await PL.page.waitForTimeout(800)
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] } })
    const mnote = await PL.page.textContent(SH + '[data-testid="fmu-folder-note"]').catch(() => '')
    PL.step(/^Folder added · songs/.test(mnote) && !/Music/.test(mnote), `LOAD: Audio says it added the song's folder in a short note (w10-audio item 8: "Folder added · songs" + Undo) (${mnote})`)
    PL.step(JSON.stringify(await roots()) === '["D:/big-a","D:/big-b","C:/songs"]', `LOAD: the folder is approved (analysis needs it) and nothing else changed ${JSON.stringify(await roots())}`)
    await PL.shot('music-folder-note-wide')
    await toMedia()
    if (await PL.page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await PL.page.click(MD + '[data-testid="media-source-files"]')
    await PL.page.waitForTimeout(300)
    await toPlace('C:/songs') // Design change w36-media LOAD-place: the Music folder's row shows when its place is shown
    const mp = await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="media-folder"][data-root="C:/songs"]'); return f ? { origin: f.dataset.origin, tag: (f.querySelector('[data-testid="media-folder-music"]') || {}).textContent, title: f.title } : null }, MD)
    PL.step(mp && mp.origin === 'music' && mp.tag === 'Music' && mp.title === 'C:/songs\nAdded for Music: night-drive.wav', `LOAD: the folder shows in Your folders with a Music tag and says why ${JSON.stringify(mp)}`)
    PL.step((await chips()).some(c => c.startsWith('files:3')) && (await calls()) === callsBefore && await PL.page.locator(MD + '[data-testid="media-show-files"]').count() === 1, `LOAD: the chip counts 3 folders; the new folder is not read on its own ("Show files" offered) ${JSON.stringify(await chips())}`)

    // f) drive root / home folder / parent of an added folder: asked first, no read after.
    await add('D:/')
    const ask1 = await PL.page.textContent(MD + '[data-testid="media-add-ask"]').catch(() => '')
    PL.step(/^This folder is large \(D: · whole drive\)\. Add anyway\?/.test(ask1), `LOAD: a whole drive is asked about first (${ask1})`)
    PL.step((await roots()).length === 3, 'LOAD: nothing is added before the answer')
    await PL.page.click(MD + '[data-testid="media-add-ask-no"]'); await PL.page.waitForTimeout(300)
    PL.step(await PL.page.locator(MD + '[data-testid="media-add-ask"]').count() === 0 && (await roots()).length === 3, 'LOAD: Cancel adds nothing')
    await add('C:/Users/artist')
    const ask2 = await PL.page.textContent(MD + '[data-testid="media-add-ask"]').catch(() => '')
    PL.step(/your home folder\)\. Add anyway\?/.test(ask2), `LOAD: the home folder is asked about first (${ask2})`)
    await PL.page.click(MD + '[data-testid="media-add-ask-yes"]'); await PL.page.waitForTimeout(600)
    PL.step((await roots()).includes('C:/Users/artist') && (await calls()) === callsBefore, `LOAD: "Add anyway" adds it, and nothing is read afterwards (${await calls()} calls)`)
    await add('E:/work/shots')
    await add('E:/work')
    const ask3 = await PL.page.textContent(MD + '[data-testid="media-add-ask"]').catch(() => '')
    PL.step(/it holds shots, which you already added/.test(ask3), `LOAD: a parent of an added folder is asked about first (${ask3})`)
    await PL.page.click(MD + '[data-testid="media-add-ask-no"]'); await PL.page.waitForTimeout(200)

    // g) after a reload: nothing read; removing a folder works without reading; > 8 folders fold.
    await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'shoot' })
    await PL.install('full'); await stub()
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await toMedia()
    if (await PL.page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await PL.page.click(MD + '[data-testid="media-source-files"]')
    await PL.page.waitForTimeout(300)
    PL.step((await calls()) === 0 && (await tiles()) === 0, 'LOAD: after a reload Media reads nothing and shows no tile')
    await toPlace('C:/songs') // Design change w36-media LOAD-place
    const music2 = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="media-folder"][data-root="C:/songs"] [data-testid="media-folder-music"]')), MD)
    PL.step(music2, 'LOAD: the Music tag survives a reload')
    const n0 = (await roots()).length
    await toPlace('C:/Users/artist') // Design change w36-media LOAD-place: Remove sits on the shown folder's row
    await PL.page.click(MD + '[data-testid="media-folder"][data-root="C:/Users/artist"] [data-testid="media-folder-remove"]'); await PL.page.click(MD + '[data-testid="media-folder-remove-yes"]'); await PL.page.waitForTimeout(600)
    PL.step((await roots()).length === n0 - 1 && !(await roots()).includes('C:/Users/artist') && (await calls()) === 0, `LOAD: removing a folder works without ever reading files (${await calls()} calls)`)
    for (const r of ['G:/a1', 'G:/a2', 'G:/a3', 'G:/a4', 'G:/a5', 'G:/a6']) await add(r)
    // Design change w36-media LOAD-fold (not a weakened check): every folder is its own sidebar row (Lightroom's Folders
    // panel scrolls), so nothing folds behind "+N more"; the intent stays: every folder is reachable and none is read.
    const total = (await roots()).length
    const rows = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-folder="true"]')].map(r => { const b = r.getBoundingClientRect(); return { root: r.dataset.root, h: Math.round(b.height) } }), MD)
    PL.step(total > 8 && rows.length === total && rows.every(r => r.h >= 24), `LOAD: more than 8 folders: the sidebar lists every folder as its own place (${total} folders) ${JSON.stringify(rows)}`)
    await toPlace('G:/a1')
    PL.step(await PL.page.locator(MD + '[data-testid="media-folder"][data-root="G:/a1"]').count() === 1, 'LOAD: a folder row opens that folder (its bar names it)')
    PL.step((await calls()) === 0 && (await PL.page.evaluate(() => window.__fake.shootSubmits.length)) === 0, 'LOAD: nothing was read on its own and nothing submitted')
  }
