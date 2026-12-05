'use strict'
// Film Suite page-live section Media2 (run alone with --only Media2).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
    const SH = '[data-slot="shoot"] ', MD = '[data-testid="film-suite-media"] '
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    const now = Date.now() / 1000
    const BIG = {}
    for (const root of ['D:/big-a', 'D:/big-b']) BIG[root] = Array.from({ length: 2000 }, (_, i) => {
      const n = (root.endsWith('a') ? 0 : 1) + i * 2, video = n % 4 === 1
      return video
        ? { path: `${root}/clip-${n}.mp4`, name: `clip-${n}.mp4`, kind: 'video', bytes: 3 * 1048576, modified: now - 100 - n, duration: 6, fps: 24, frame_count: 144, stream_count: 1 }
        : { path: `${root}/pic-${n}.png`, name: `pic-${n}.png`, kind: 'image', bytes: 200000, modified: now - 100 - n }
    })
    BIG['D:/big-a'].push({ path: 'D:/big-a/clip-new.mp4', name: 'clip-new.mp4', kind: 'video', bytes: 3 * 1048576, modified: now - 10, duration: 6, fps: 24, frame_count: 144, stream_count: 1 },
      { path: 'D:/big-a/clip-long.mp4', name: 'clip-long.mp4', kind: 'video', bytes: 3 * 1048576, modified: now - 20, duration: 40, fps: 24, frame_count: 960, stream_count: 1 },
      { path: 'D:/big-a/clip-odd.mp4', name: 'clip-odd.mp4', kind: 'video', bytes: 3 * 1048576, modified: now - 30, duration: 6, fps: 24, frame_count: 144, stream_count: 1 })
    // Deeper files (design change after the artist review): the caption names the subfolder.
    BIG['D:/big-b'].push({ path: 'D:/big-b/shots/pic-sub.png', name: 'pic-sub.png', kind: 'image', bytes: 200000, modified: now - 5 },
      { path: 'D:/big-b/shots/night exteriors and rain/pic-deep.png', name: 'pic-deep.png', kind: 'image', bytes: 200000, modified: now - 6 })
    const TOTAL = 4005
    const stub = gen => PL.page.evaluate(({ files, gen }) => {
      window.__fake.mediaFiles = files; window.__fake.mediaGen = gen; window.__fake.thumb = null; window.__fake.probeCalls = []; window.__fake.probeDelay = 0; window.__fake.probeFail = false; window.__fake.mediaListCalls = []
      window.__picks = []; window.__pickNext = null
      window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] }
      const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 16, 16)
      const url = c.toDataURL('image/png')
      const T = window.__thumbs = { active: 0, max: 0, paths: [] }
      window.hermesDesktop.readFileDataUrl = async p => { T.active += 1; T.max = Math.max(T.max, T.active); T.paths.push(p); await new Promise(r => setTimeout(r, 40)); T.active -= 1; return url }
    }, { files: BIG, gen })
    const boot = async gen => {
      await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'shoot' })
      PL.shootLive = true
      await PL.install('full'); await stub(gen)
      await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
      await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
      // M-203 (w12): on the Local default "Continue from this video" is off ("Local models continue their own takes",
      // asserted in W12ShootCut). This section measures the length probe of the action, so it picks the cloud
      // continuation model the way the artist would, as Folders does; FLUX is never the default.
      const picked = await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('flux3-managed')
      PL.step(picked !== null, 'MEDIA2: the cloud continuation model can be picked for the probe steps')
      if ((await PL.page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen)) !== 'media') await PL.page.click('[data-testid="film-suite-media-tab"]')
      await PL.page.waitForSelector(MD, { timeout: 4000 }); await PL.page.waitForTimeout(300)
    }
    const showFiles = async () => {
      if (await PL.page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await PL.page.click(MD + '[data-testid="media-source-files"]') // w36-media: the first folder row of the sidebar
      await PL.page.click(MD + '[data-testid="media-show-files"]')
      await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 10000 }).catch(() => {})
      await PL.page.waitForTimeout(1500)
    }
    const tiles = () => PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-file-tile"]').length, MD)
    const thumbs = () => PL.page.evaluate(() => ({ route: ((window.__fake.thumb || {}).calls || []).length, routeMax: (window.__fake.thumb || {}).max || 0, sizes: [...new Set(((window.__fake.thumb || {}).calls || []).map(c => c.size))], file: window.__thumbs.paths.length, fileMax: window.__thumbs.max }))
    const pick = async id => { await PL.page.click(MD + `[data-testid="media-file-tile"][data-id="${id}"]`); await PL.page.waitForTimeout(120) }
    const detail = () => PL.page.evaluate(s => { const d = document.querySelector(s + '[data-testid="media-detail"][data-source="file"]'); if (!d) return null; const b = d.querySelector('[data-testid="media-file-continue"]')
      return { meta: d.querySelector('[data-testid="media-file-meta"]').textContent, probe: d.querySelector('[data-testid="media-file-meta"]').dataset.probe, cont: b ? { disabled: b.disabled, title: b.title, text: b.textContent } : null, why: (d.querySelector('[data-testid="media-file-nocontinue"]') || {}).textContent || '', wait: (d.querySelector('[data-testid="media-file-continue-wait"]') || {}).textContent || '', err: d.querySelectorAll('.is-error,[role="alert"]').length } }, MD)

    // a) OLD backend: no summary, /media/thumb missing -> one failing call, then the pictures are read directly.
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.jobsOpen'] = false; window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] })
    await boot('old')
    // Results first: the source switch sits apart from the result chips; no chip counts folders.
    const res = await PL.page.evaluate(s => ({ src: Boolean(document.querySelector(s + '[data-testid="media-source"]')), chips: [...document.querySelectorAll(s + '[data-testid="media-filter"]')].map(b => b.dataset.filter) }), MD)
    PL.step(!res.src && !res.chips.includes('files'), `MEDIA2: with no folder there is no source switch and no folder chip ${JSON.stringify(res)}`)
    for (const r of ['D:/big-a', 'D:/big-b']) { await PL.page.evaluate(x => { window.__pickNext = x }, r); await PL.page.click(MD + '[data-testid="media-add-folder"]'); await PL.page.waitForTimeout(500) }
    // Design change w36-media (GEM-232, board v2 approved): no "Results | Your folders" switch. The places are the
    // sidebar (Library bins · Work · Folders), shown once; the bins count with the one count model (results + the
    // folder files in that bin), a folder row counts its files. Was: the source switch left of the result filters.
    await PL.page.click(MD + '[data-testid="media-bin"][data-bin="all"]'); await PL.page.waitForTimeout(250)
    const sw = await PL.page.evaluate(s => {
      const side = document.querySelector(s + '[data-testid="media-bins"]'), bar = document.querySelector(s + '[data-testid="media-lib-tools"]')
      const bins = [...document.querySelectorAll(s + '[data-testid="media-bin"]')], folders = [...document.querySelectorAll(s + '[data-folder="true"]')]
      return { src: Boolean(document.querySelector(s + '[data-testid="media-source"]')), side: Boolean(side), bar: Boolean(bar), barAbove: side && bar ? bar.getBoundingClientRect().bottom <= side.getBoundingClientRect().top + 1 : false, chips: bins.map(b => b.dataset.bin), folders: folders.length, pressed: [...bins, ...folders].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.bin || 'folder') }
    }, MD)
    PL.step(!sw.src && sw.side && sw.bar && sw.barAbove && !sw.chips.includes('files') && sw.folders === 2 && JSON.stringify(sw.pressed) === '["all"]', `MEDIA2: no Results | Your folders switch; the sidebar lists the bins and the two folders, one place pressed, the one bar above ${JSON.stringify(sw)}`)
    await PL.page.click(MD + '[data-testid="media-source-files"]'); await PL.page.waitForTimeout(250)
    // In a folder the bar keeps search, Type and Sort (Lightroom's Folders keep the Library filter); the rating filter
    // counts takes and stays in the result bins' View options.
    const inFiles = await PL.page.evaluate(s => ({ rating: document.querySelectorAll(s + '[data-testid="media-lib-rating"]').length, sort: document.querySelectorAll(s + '[data-testid="media-sort-select"]').length, search: document.querySelectorAll(s + '[data-testid="media-search"]').length, pressed: (document.querySelector(s + '[data-folder="true"][aria-pressed="true"]') || {}).textContent || '' }), MD)
    PL.step(inFiles.rating === 0 && inFiles.sort === 1 && inFiles.search === 1 && /big-a/.test(inFiles.pressed), `MEDIA2: in a folder the bar has search and sort, no rating filter; the folder row is the place pressed ${JSON.stringify(inFiles)}`)
    await showFiles()
    const o1 = await thumbs()
    PL.step(o1.route === 1 && o1.file > 0 && o1.fileMax <= 6, `MEDIA2 old backend: /media/thumb is tried once, then pictures are read directly, at most 6 at once ${JSON.stringify(o1)}`)
    const oldLine = await PL.page.textContent(MD + '[data-testid="media-files-shown"]')
    const oldSum = await PL.page.getAttribute(MD + '[data-testid="media-files-head"]', 'data-summary')
    PL.step(oldLine === `120 of ${BIG['D:/big-a'].length.toLocaleString('en-US')} files shown · newest first` /* w36-media: the line counts the folder shown */ && oldSum === 'none', `MEDIA2 old backend: the shown-line stays as before (${oldLine})`)
    await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="media-grid"]'); g.scrollTop = g.scrollHeight }, MD); await PL.page.waitForTimeout(1200)
    const o2 = await thumbs()
    PL.step(o2.route === 1 && o2.file > o1.file && o2.fileMax <= 6, `MEDIA2 old backend: scrolling reads more pictures without asking /media/thumb again ${JSON.stringify(o2)}`)
    // an old backend already sends durations: no probe on select
    await PL.page.evaluate(s => { document.querySelector(s + '[data-testid="media-grid"]').scrollTop = 0 }, MD); await pick('D:/big-a/clip-new.mp4')
    const od = await detail()
    PL.step(od && od.cont && !od.cont.disabled && /Length0:06/.test(od.meta) /* w36-media: the inspector's File rows */ && (await PL.page.evaluate(() => window.__fake.probeCalls.length)) === 0, `MEDIA2 old backend: a listed length is used as is, no probe ${JSON.stringify(od)}`)

    // b) NEW backend: summary + /media/thumb + /media/probe.
    await boot('new')
    await showFiles()
    const n1 = await thumbs()
    const pics = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-file-tile"][data-kind="image"]').length, MD)
    PL.step(n1.route > 0 && n1.file === 0 && n1.routeMax <= 6 && JSON.stringify(n1.sizes) === '[256]', `MEDIA2 new backend: pictures come from /media/thumb (size 256), never read whole, at most 6 at once ${JSON.stringify(n1)}`)
    PL.step(n1.route < pics && (await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-grid"] img').length, MD)) > 0, `MEDIA2 new backend: thumbnails load only near the view (${n1.route} of ${pics} pictures)`)
    const vidThumb = await PL.page.evaluate(() => ((window.__fake.thumb || {}).calls || []).filter(c => /\.mp4$/.test(c.path)).length)
    // p5d-med item 3 (MED-045) replaces "videos never ask /media/thumb": the backend answers a clip's poster frame, so a
    // clip near the view asks it (through the same 6-wide line), and no clip tile is a grey placeholder block.
    const vidph = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-file-vidph"], ' + s + '.fsp-m-vidph').length, MD)
    PL.step(vidThumb > 0 && vidph === 0, `MEDIA2 new backend: videos ask /media/thumb for their poster frame (${vidThumb} asks) and none is a grey placeholder (${vidph})`)
    const line = await PL.page.textContent(MD + '[data-testid="media-files-shown"]')
    // w36-media: the folder shown (big-a) - its listed share of the newest 500 and its own found count (per_root).
    PL.step(/^120 of the newest \d{3} files shown · 2,003 found \(only 2 folder levels are read\)$/.test(line), `MEDIA2 new backend: the truncation line is honest (${line})`)
    const lineTitle = await PL.page.getAttribute(MD + '[data-testid="media-files-shown"]', 'title')
    PL.step(/^big-a: 2,002 found\nbig-b: 2,000 found$/.test(lineTitle || '') || /big-a: 2,003 found/.test(lineTitle || ''), `MEDIA2: the line's title counts per folder (${JSON.stringify(lineTitle)})`)
    const t0 = Date.now(); await PL.page.evaluate(() => 1); const rtt = Date.now() - t0
    PL.step(rtt < 1000, `MEDIA2: renderer responsive after loading (round trip ${rtt} ms)`)
    // tiles: folder caption, "Your file" mark, ONE ▶ on videos, age title
    const tl = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].slice(0, 12).map(t => ({ id: t.dataset.id, kind: t.dataset.kind, origin: t.dataset.origin, folder: (t.querySelector('[data-testid="media-file-folder"]') || {}).textContent, mark: (t.querySelector('[data-testid="media-file-mark"]') || {}).textContent, plays: (t.textContent.match(/▶/g) || []).length, title: t.title })), MD)
    const top12 = tl.filter(t => !/\/shots\//.test(t.id))
    // Design change w36-media (GEM-232 / HANDWRITING 7): the folder is the sidebar place, the caption's second line is
    // "Type · format" (no path on the tile); the tile's title still says where it lies.
    PL.step(tl.length === 12 && tl.every(t => t.origin === 'file' && t.folder === undefined && t.title.includes('\nin D:/big-a')), `MEDIA2: a folder's tiles carry no folder caption (the sidebar row is the place); the title says the folder ${JSON.stringify(tl.slice(0, 3))}`)
    PL.step(tl.every(t => t.mark === undefined), `MEDIA2 (design change): under "Your folders" (only own files) no tile carries a "Your file" mark ${JSON.stringify(tl.map(t => t.mark).filter(Boolean))}`)
    await PL.page.click(MD + '[data-testid="media-bin-folder"]'); await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"][data-id="D:/big-b/shots/pic-sub.png"]', { timeout: 4000 }).catch(() => {})
    const sub = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].filter(t => /\/shots\//.test(t.dataset.id)).map(t => ({ id: t.dataset.id, cap: Boolean(t.querySelector('[data-testid="media-file-folder"]')), tileTitle: t.title })), MD)
    const subA = sub.find(t => t.id === 'D:/big-b/shots/pic-sub.png'), subB = sub.find(t => /pic-deep/.test(t.id))
    PL.step(subA && !subA.cap && /\nin D:\/big-b\/shots\n/.test(subA.tileTitle), `MEDIA2: a file in a subfolder: the title has the full path, no path on the tile ${JSON.stringify(subA)}`)
    PL.step(subB && !subB.cap && subB.tileTitle.includes('\nin D:/big-b/shots/night exteriors and rain\n'), `MEDIA2: a long subfolder path is whole in the title ${JSON.stringify(subB)}`)
    await PL.page.click(MD + '[data-testid="media-source-files"]'); await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"][data-id="D:/big-a/clip-new.mp4"]', { timeout: 4000 }).catch(() => {})
    // Design change w36-media (GEM-232 "video length badges"): a video tile carries one length badge (m:ss), no ▶.
    const lens = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"][data-kind="video"]')].slice(0, 6).map(t => [...t.querySelectorAll('[data-testid="media-file-duration"]')].map(b => b.textContent)), MD)
    PL.step(lens.length > 0 && lens.every(l => l.length <= 1 && l.every(x => /^\d+:\d\d$/.test(x))) /* unread lengths show no badge until probed (0:06 below) */ && tl.every(t => t.plays === 0), `MEDIA2: a video tile shows at most one length badge (m:ss) and no ▶ ${JSON.stringify(lens)}`)
    PL.step(tl.every(t => /\nmodified .+ ago$|\nmodified (just now|now)$/.test(t.title) || /\nmodified /.test(t.title)), `MEDIA2: a tile's title says when the file was modified ${JSON.stringify(tl[0].title)}`)
    const takeMark = await PL.page.evaluate(() => document.querySelectorAll('[data-testid="media-tile"] [data-testid="media-file-mark"]').length)
    PL.step(takeMark === 0, 'MEDIA2: takes never carry the "Your file" mark')
    await PL.page.evaluate(s => { const t = [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].find(x => /\/shots\//.test(x.dataset.id)); if (t) t.scrollIntoView({ block: 'center' }) }, MD); await PL.page.waitForTimeout(400)
    await PL.shot('folders-subpath-wide')
    await PL.page.evaluate(s => { document.querySelector(s + '[data-testid="media-grid"]').scrollTop = 0 }, MD); await PL.page.waitForTimeout(200)
    // Show more at the top, Rescan wording
    const top = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-files-more-top"]'); const r = b && b.getBoundingClientRect(); return b ? { text: b.textContent, inView: r.top >= 0 && r.bottom <= window.innerHeight, h: Math.round(r.height) } : null }, MD)
    PL.step(top && top.text === 'Show more' && top.inView && top.h >= 24, `MEDIA2: "Show more" sits in the top line, in view ${JSON.stringify(top)}`)
    await PL.page.click(MD + '[data-testid="media-files-more-top"]'); await PL.page.waitForTimeout(400)
    PL.step((await tiles()) === 240 && (await PL.page.textContent(MD + '[data-testid="media-files-shown"]')).startsWith('240 of the newest ') /* w36-media: the folder's share */, `MEDIA2: the top "Show more" adds 120 (${await tiles()})`)
    PL.step((await PL.page.textContent(MD + '[data-testid="media-files-reread"]')) === 'Rescan folders', 'MEDIA2: the re-read button says "Rescan folders"')
    // folder pill: glyph, Stop using on hover and focus, title
    const pill = MD + '[data-testid="media-folder"][data-root="D:/big-a"]'
    const xt = () => PL.page.evaluate(p => { const b = document.querySelector(p + ' [data-testid="media-folder-remove"]'); const t = b.querySelector('[data-testid="media-folder-remove-text"]'); return { shown: getComputedStyle(t).display !== 'none' && t.getClientRects().length > 0, text: t.textContent, title: b.title, aria: b.getAttribute('aria-label'), glyph: Boolean(document.querySelector(p + ' svg[data-testid="media-folder-glyph"]')) } }, pill)
    const x0 = await xt()
    await PL.page.hover(pill + ' [data-testid="media-folder-remove"]'); await PL.page.waitForTimeout(100)
    const x1 = await xt()
    await PL.page.mouse.move(5, 5); await PL.page.focus(pill + ' [data-testid="media-folder-remove"]'); await PL.page.keyboard.press('Shift+Tab'); await PL.page.keyboard.press('Tab'); await PL.page.waitForTimeout(100)
    const x2 = await xt()
    PL.step(!x0.shown && x1.shown && x2.shown && x1.text === 'Stop using' && x1.title === 'Remove folder (files stay on disk)' /* w10-shared item 3: tooltip without prose */ && x1.glyph, `MEDIA2: the folder pill has a folder glyph; its ✕ says "Stop using" on hover and focus, with the title ${JSON.stringify({ x0, x1, x2 })}`)
    const dup = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="media-files-shown"]').textContent.includes('folders'), MD)
    PL.step(!dup || /folder levels/.test(await PL.page.textContent(MD + '[data-testid="media-files-shown"]')), 'MEDIA2: the line does not repeat "in 2 folders" beside the pills')
    // probe on select: '…' and disabled-with-reason, then the length and the action
    await PL.page.evaluate(s => { document.querySelector(s + '[data-testid="media-grid"]').scrollTop = 0 }, MD)
    await PL.page.evaluate(() => { window.__fake.probeDelay = 700 })
    await pick('D:/big-a/clip-new.mp4')
    const p1 = await detail()
    PL.step(p1 && p1.probe === 'checking' && /Length…/.test(p1.meta) && p1.cont && p1.cont.disabled && p1.cont.title === 'Checking the video length…' && p1.wait === 'Checking the video length…' && p1.cont.text === 'Continue from this video', `MEDIA2: while the length is read: "…" and "Continue from this video" disabled with "Checking the video length…" ${JSON.stringify(p1)}`)
    await PL.shot('media-file-detail-video-wide')
    await PL.page.waitForTimeout(900)
    const p2 = await detail()
    PL.step(p2 && p2.probe === 'known' && /Length0:06/.test(p2.meta) && p2.cont && !p2.cont.disabled && !p2.wait && p2.err === 0, `MEDIA2: once read: the length shows and the action turns on ${JSON.stringify(p2)}`)
    const tileDur = await PL.page.textContent(MD + '[data-testid="media-file-tile"][data-id="D:/big-a/clip-new.mp4"] [data-testid="media-file-duration"]')
    PL.step(tileDur === '0:06' /* w36-media: the m:ss badge */, `MEDIA2: the tile shows the probed length too (${tileDur})`)
    await pick('D:/big-a/clip-long.mp4'); await PL.page.waitForTimeout(900)
    const p3 = await detail()
    PL.step(p3 && !p3.cont && /longer than 15 s/.test(p3.why) && /Length0:40/.test(p3.meta), `MEDIA2: a probed 40 s video has no continue action and says why ${JSON.stringify(p3)}`)
    await pick('D:/big-a/clip-new.mp4'); await pick('D:/big-a/clip-long.mp4'); await PL.page.waitForTimeout(300)
    const pc = await PL.page.evaluate(() => window.__fake.probeCalls.slice())
    PL.step(JSON.stringify(pc) === '["D:/big-a/clip-new.mp4","D:/big-a/clip-long.mp4"]', `MEDIA2: each video is probed once, only when selected ${JSON.stringify(pc)}`)
    await PL.page.evaluate(() => { window.__fake.probeFail = true; window.__fake.probeDelay = 0 })
    await pick('D:/big-a/clip-odd.mp4'); await PL.page.waitForTimeout(500)
    const p4 = await detail()
    PL.step(p4 && p4.probe === 'failed' && !/…/.test(p4.meta) && p4.err === 0 && p4.cont && p4.cont.disabled && /could not be read/.test(p4.cont.title) && /could not be read/.test(p4.wait), `MEDIA2: a failed probe shows no length and no error; the action stays disabled and says why ${JSON.stringify(p4)}`)
    await pick('D:/big-a/clip-new.mp4'); await PL.page.waitForTimeout(200)
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(500)
    const nh = await PL.noHScroll()
    PL.step(nh.scroll && nh.page && !nh.offenders.length, `MEDIA2 560x900: no horizontal scroll ${JSON.stringify(nh.offenders)}`)
    const nd = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-file-continue"]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { right: Math.round(r.right), vw: window.innerWidth, h: Math.round(r.height), disabled: b.disabled } }, MD)
    PL.step(nd && nd.right <= nd.vw && nd.h >= 24 && !nd.disabled, `MEDIA2 560x900: the video detail's action fits ${JSON.stringify(nd)}`)
    await PL.shot('media-file-detail-video-narrow')
    await PL.page.click(MD + '[data-testid="media-inspector-hide"], ' + MD + '[data-testid="media-detail-close"]').catch(() => {}); await PL.page.waitForTimeout(200) // w36-media: the inspector's Close
    await PL.page.evaluate(s => { document.querySelector(s + '[data-testid="media-grid"]').scrollTop = 0 }, MD); await PL.page.waitForTimeout(300)
    const ns = await PL.page.evaluate(s => { const a = (document.querySelector(s + '[data-testid="media-source-files"]') || document.querySelector(s + 'select[data-testid="media-lib-bin"]')) /* w36-media: the folder row, at 560 the place select */, t = document.querySelector(s + '[data-testid="media-files-more-top"]'); const r = a.getBoundingClientRect(), q = t && t.getBoundingClientRect(); return { src: r.right <= window.innerWidth && r.top >= 0, top: Boolean(q && q.bottom <= window.innerHeight && q.right <= window.innerWidth) } }, MD)
    PL.step(ns.src && ns.top, `MEDIA2 560x900: the folder place and the top "Show more" are in view ${JSON.stringify(ns)}`)
    await PL.shot('media-sources-narrow')
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(400)
    await PL.shot('media-sources-wide')

    // c) NEW backend answering raw JPEG bytes (the host's JSON-only door rejects them): one try, then the fallback.
    await boot('new-raw')
    await showFiles()
    const r1 = await thumbs()
    PL.step(r1.route === 1 && r1.file > 0 && r1.fileMax <= 6, `MEDIA2 raw-JPEG reply: /media/thumb once, then the pictures are read directly ${JSON.stringify(r1)}`)
    PL.step(PL.errors.length === 0, 'MEDIA2: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
  })
