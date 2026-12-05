'use strict'
// Film Suite page-live section Folders (run alone with --only Folders).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
    const SH = '[data-slot="shoot"] ', MD = '[data-testid="film-suite-media"] '
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    const now = Date.now() / 1000
    const FILES = {
      'D:/footage': [
        { path: 'D:/footage/a.png', name: 'a.png', kind: 'image', bytes: 210000, modified: now - 60 },
        { path: 'D:/footage/b.jpg', name: 'b.jpg', kind: 'image', bytes: 340000, modified: now - 120 },
        { path: 'D:/footage/short.mp4', name: 'short.mp4', kind: 'video', bytes: 2 * 1048576, modified: now - 30, duration: 5, fps: 24, frame_count: 120, stream_count: 1 },
        { path: 'D:/footage/long.mp4', name: 'long.mp4', kind: 'video', bytes: 120 * 1048576, modified: now - 300, duration: 40, fps: 24, frame_count: 960, stream_count: 1 }
      ],
      'E:/empty': []
    }
    const stubDesktop = () => PL.page.evaluate(files => {
      window.__fake.mediaFiles = files
      window.__picks = []; window.__pickNext = null
      window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] }
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 64, 64)
      const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
    }, FILES)
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    await PL.install('full')
    await stubDesktop()
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    const PROMPT = '  A slow dolly in — "keep it literal".  '
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', PROMPT)
    const st = () => PL.page.evaluate(() => { const p = document.querySelector('[data-testid="film-suite-page"]'); return { module: p.dataset.module, screen: p.dataset.screen } })
    const mode = () => PL.page.evaluate(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b ? b.dataset.mode : '' }, SH)
    const prompt = () => PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]')
    const stored = () => PL.page.evaluate(() => { const c = window.__storage.console || {}; return { roots: c.approvedRoots || null, audit: (c.mediaAudit || []).map(e => e.action + ' ' + e.root), image: c.image, video: c.video, keyframes: (c.keyframes || []).map(k => k.source) } })
    const chips = () => PL.page.evaluate(s => { const out = [...document.querySelectorAll(s + '[data-testid="media-filter"]')].map(b => b.dataset.filter + ':' + b.querySelector('b').textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')); const src = document.querySelector(s + '[data-testid="media-source-files"]'); if (src) out.push('files:' + document.querySelectorAll(s + '[data-folder="true"]').length + (src.getAttribute('aria-pressed') === 'true' ? '*' : '')) /* w36-media: the sidebar's folder rows */; return out }, MD)
    const toMedia = async () => { if ((await st()).screen !== 'media') await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(MD, { timeout: 4000 }); await PL.page.waitForTimeout(300) }
    const toFiles = async () => { await toMedia(); if (await PL.page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await PL.page.click(MD + '[data-testid="media-source-files"]'); if (await PL.page.locator(MD + '[data-testid="media-show-files"]').count()) await PL.page.click(MD + '[data-testid="media-show-files"]'); await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 4000 }).catch(() => {}) }
    const pick = async name => { await PL.page.click(MD + `[data-testid="media-file-tile"][data-id="D:/footage/${name}"]`); await PL.page.waitForTimeout(250) }
    const oneWorkbench = () => PL.page.evaluate(() => ({ slots: document.querySelectorAll('[data-slot="shoot"]').length, fsh: document.querySelectorAll('[data-testid="fsh"]').length, owner: Boolean(window.__shootOwner.get()) }))
    const measure = sel => PL.page.evaluate(s => {
      const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
        m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
      const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
      const ratio = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
        let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fgc = parse(getComputedStyle(el).color); if (!fgc) return 0; const fg = over(fgc, base); const a = lum(fg), b = lum(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
      const bad = []; let n = 0
      for (const root of document.querySelectorAll(s)) for (const e of root.querySelectorAll('*')) {
        if (e.closest('[hidden], video') || !e.getClientRects().length || ![...e.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())) continue
        if (e.closest('button') && e.closest('button').disabled) continue
        n += 1; const px = parseFloat(getComputedStyle(e).fontSize), c = ratio(e)
        const badge = e.closest('.fsp-m-badge')
        if ((badge ? px < 11 : px < __typeFloor) || c < 4.5) bad.push({ t: e.textContent.trim().slice(0, 20), px, c })
      }
      const small = [...document.querySelectorAll(s.split(',').map(x => x + ' button').join(','))].filter(b => b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(); return { t: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) } }).filter(b => b.w < 24 || b.h < 24)
      return { n, bad: bad.slice(0, 6), small: small.slice(0, 6) }
    }, sel)

    // a) no folder yet: no "Your folders" chip, but "Add folder…" is there.
    await toMedia()
    const wb0 = await oneWorkbench()
    PL.step(wb0.slots === 1 && wb0.fsh === 1 && wb0.owner, `Media reaches the page's ONE Shoot workbench (one slot, one canvas, lease held) ${JSON.stringify(wb0)}`)
    PL.step(!(await chips()).some(c => c.startsWith('files:')), `no folder approved: no "Your folders" filter ${JSON.stringify(await chips())}`)
    const addBtn = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-add-folder"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent, disabled: b.disabled, title: b.title, w: Math.round(r.width), h: Math.round(r.height), inView: r.right <= window.innerWidth && r.top >= 0 } }, MD)
    PL.step(addBtn && addBtn.text === 'Add folder…' && !addBtn.disabled && addBtn.inView && addBtn.h >= 24 && /only you, with the folder picker \(not Hermes\)/.test(addBtn.title) /* w10-shared item 3: same fact, tooltip without prose */, `"Add folder…" is reachable in Media and says who can add folders ${JSON.stringify(addBtn)}`)
    PL.step(((await PL.page.evaluate(() => window.__fake.mediaListCalls || [])).length) === 0, 'with no folder nothing is listed (no /media/list call)')

    // b) picker cancelled: nothing changes.
    await PL.page.click(MD + '[data-testid="media-add-folder"]'); await PL.page.waitForTimeout(400)
    const picks1 = await PL.page.evaluate(() => window.__picks), asks1 = await PL.page.evaluate(() => window.__folderRequests)
    // w39-p4-sdk: through the Hermes SDK (ctx.files.requestFolder): the app's own folder dialog, one folder, granted to Continuo.
    PL.step(picks1.length === 1 && picks1[0].directories === true && asks1.length === 1 && asks1[0].title === 'Choose a folder for Continuo', `"Add folder…" opens the app's folder dialog through ctx.files.requestFolder (one ask) ${JSON.stringify({ picks1, asks1 })}`)
    PL.step(!(await chips()).some(c => c.startsWith('files:')) && (await stored()).roots === null || ((await stored()).roots || []).length === 0, 'cancelling the picker adds nothing')

    // c) a folder is chosen: approved like the old Media tab, opened, but NOT read
    // (design change after the large-folder crash): the files come after "Show files".
    await PL.page.evaluate(() => { window.__pickNext = 'D:/footage' })
    await PL.page.click(MD + '[data-testid="media-add-folder"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-show-files"]', { timeout: 6000 }).catch(() => {})
    await PL.page.waitForTimeout(500)
    const ch1 = await chips()
    PL.step(ch1.includes('files:1*'), `after the picker: the sidebar lists 1 folder row and it is the place shown (w36-media) ${JSON.stringify(ch1)}`)
    PL.step((await PL.page.evaluate(() => (window.__fake.mediaListCalls || []).length)) === 0 && await PL.page.locator(MD + '[data-testid="media-file-tile"]').count() === 0, 'adding a folder reads nothing: no /media/list call and no tile before "Show files"')
    await PL.page.click(MD + '[data-testid="media-show-files"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 6000 }).catch(() => {})
    await PL.page.waitForTimeout(400)
    const lc = await PL.page.evaluate(() => (window.__fake.mediaListCalls || []).map(b => b.approved_roots))
    PL.step(lc.length === 1 && JSON.stringify(lc[0]) === '["D:/footage"]', `"Show files" asks /media/list once, for exactly the approved folder ${JSON.stringify(lc)}`)
    PL.step((await PL.page.textContent(MD + '[data-testid="media-files-shown"]').catch(() => '')) === '4 files · newest first', 'the line above the files counts the files (the folder pill above names the folder)')
    await PL.page.waitForFunction(() => ((window.__storage.console || {}).approvedRoots || []).includes('D:/footage'), null, { timeout: 5000 }).catch(() => {})
    const s1 = await stored()
    PL.step(JSON.stringify(s1.roots) === '["D:/footage"]' && s1.audit[0] === 'added D:/footage', `the folder is saved like the old Media tab did (approvedRoots + an "added" entry) ${JSON.stringify(s1)}`)
    const tiles = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => ({ id: t.dataset.id, kind: t.dataset.kind, name: t.querySelector('[data-testid="media-file-name"]').textContent, dur: (t.querySelector('[data-testid="media-file-duration"]') || {}).textContent || '', img: (() => { const i = t.querySelector('img'); return Boolean(i && i.naturalWidth > 0) })(), video: Boolean(t.querySelector('video')) })), MD)
    PL.step(JSON.stringify(tiles.map(t => t.name)) === '["short.mp4","a.png","b.jpg","long.mp4"]', `files are tiles, newest first ${JSON.stringify(tiles.map(t => t.name))}`)
    PL.step(tiles.filter(t => t.kind === 'image').every(t => t.img) && tiles.filter(t => t.kind === 'video').every(t => !t.video && /^\d+:\d\d$/.test(t.dur)) /* w36-media: the m:ss badge */, `pictures show the picture; videos show a placeholder and their length, no <video> in the grid ${JSON.stringify(tiles)}`)
    const fold = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-folder"]')].map(f => ({ root: f.dataset.root, text: f.textContent, title: f.title, glyph: Boolean(f.querySelector('svg[data-testid="media-folder-glyph"]')) })), MD)
    PL.step(fold.length === 1 && fold[0].text.startsWith('footage') && fold[0].glyph && /^D:\/footage\nAdded /.test(fold[0].title), `the folder list names the folder; the title gives the path and when it was added ${JSON.stringify(fold)}`)
    const take = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="media-file-tile"]').closest('[data-testid="film-suite-media"]').innerText, MD)
    PL.step(!/\bTake\b/.test(take.split('Your folders')[1] || ''), 'local files are files, never called "Take"')
    const look = await measure(MD + '[data-testid="media-folders"], ' + MD + '[data-testid="media-grid"][data-source="files"], ' + MD + '.fsp-m-top')
    PL.step(look.n > 8 && look.bad.length === 0 && look.small.length === 0, `Your folders: every text >= 12 px (badges >= 11 px) and AA, every button >= 24x24 ${JSON.stringify(look)}`)
    await PL.shot('media-folders-wide')
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
    const nh = await PL.noHScroll()
    PL.step(nh.scroll && nh.page && !nh.offenders.length, `560x900 Your folders: no horizontal scroll ${JSON.stringify(nh.offenders)}`)
    const nAdd = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-add-folder"]') || document.querySelector(s + 'select[data-testid="media-lib-bin"]'); const r = b.getBoundingClientRect(); const opt = b.tagName === 'SELECT' ? [...b.options].some(o => o.value === '+folder' && o.textContent === 'Add folder…') : true; return opt && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight }, MD)
    PL.step(nAdd, '560x900: "Add folder…" is reachable without scrolling (w36-media: an option of the place select)')
    await PL.shot('media-folders-narrow')
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)

    // d) the actions of a picture, a short video and a long video.
    await pick('a.png')
    const actA = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-actions"] button')].map(b => b.textContent), MD)
    PL.step(JSON.stringify(actA) === '["Use as opening frame","Add as keyframe","Open large","Show in folder"]', `a picture offers: opening frame, keyframe, large view, show in folder ${JSON.stringify(actA)}`)
    // w36-media: the inspector - head (name + "Picture · PNG"), preview, File rows (Size, File 205 KB) - HANDWRITING 17-19.
    const det = await PL.page.evaluate(s => { const d = document.querySelector(s + '[data-testid="media-inspector"]'); const i = d && d.querySelector('[data-testid="media-file-img"]'); return d ? { title: d.querySelector('[data-testid="media-file-title"]').textContent, line: (d.querySelector('.fw-ins-meta') || {}).textContent, meta: d.querySelector('[data-testid="media-file-meta"]').textContent, img: Boolean(i && i.naturalWidth > 0) } : null }, MD)
    PL.step(det && det.title === 'a.png' && det.line === 'Picture · PNG' && /File205 KB/.test(det.meta) && det.img, `the inspector shows the picture, its name, "Picture · PNG" and the file rows ${JSON.stringify(det)}`)
    const lookD = await measure(MD + '[data-testid="media-detail"]')
    PL.step(lookD.bad.length === 0 && lookD.small.length === 0, `file detail: text >= 12 px and AA, buttons >= 24x24 ${JSON.stringify(lookD)}`)
    const prim = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-detail"] .is-primary')].length, MD)
    PL.step(prim === 1, `one primary action in the file detail (${prim})`)
    await PL.shot('media-folder-file-detail-wide')
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
    const nd = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-file-opening-frame"]'); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { right: Math.round(r.right), vw: window.innerWidth, h: Math.round(r.height) } }, MD)
    PL.step(nd && nd.right <= nd.vw && nd.h >= 24, `560x900: the file detail's primary fits the width ${JSON.stringify(nd)}`)
    await PL.shot('media-folder-file-detail-narrow')
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    await pick('short.mp4')
    const actS = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-actions"] button')].map(b => b.textContent), MD)
    PL.step(JSON.stringify(actS) === '["Continue from this video","Open large","Show in folder"]' && await PL.page.locator(MD + '[data-testid="media-file-video"]').count() === 1, `a short video offers "Continue from this video" and plays in the detail ${JSON.stringify(actS)}`)
    await pick('long.mp4')
    const actL = await PL.page.evaluate(s => ({ b: [...document.querySelectorAll(s + '[data-testid="media-file-actions"] button')].map(b => b.textContent), why: (document.querySelector(s + '[data-testid="media-file-nocontinue"]') || {}).textContent || '' }), MD)
    PL.step(!actL.b.includes('Continue from this video') && /up to 15 s and 50\.0 MB; this one is longer than 15 s and larger than 50\.0 MB\./.test(actL.why), `a 40 s / 120 MB video has no continue action and says why ${JSON.stringify(actL)}`)

    // e) Show in folder: the desktop reveal, Media stays.
    await PL.page.evaluate(() => { window.__revealed.length = 0; window.__sdkRevealed.length = 0 })
    await PL.page.click(MD + '[data-testid="media-file-reveal"]'); await PL.page.waitForTimeout(200)
    // w39-p2-tester item 3: the reveal goes through the Hermes SDK verb (ctx.os.revealPath), which reaches the bridge.
    const rvSent = await PL.page.evaluate(() => ({ sdk: window.__sdkRevealed.slice(), bridge: window.__revealed.slice() }))
    PL.step(JSON.stringify(rvSent.sdk) === '["D:/footage/long.mp4"]' && JSON.stringify(rvSent.bridge) === '["D:/footage/long.mp4"]' && (await st()).screen === 'media', `Show in folder reveals that file through ctx.os.revealPath and stays in Media ${JSON.stringify(rvSent)}`)

    // f0) Lane w11-fixa (M-18 x Media hand-over, BUG): on the local default (a keyframe model) Use as opening frame keeps
    // the model, puts the picture on keyframe 1 with its thumbnail and name, and leaves the typed prompt byte for byte.
    const vp = require('./video-pick.cjs')(() => PL.page, SH)
    const h3Target = await vp.current()
    await pick('a.png')
    await PL.page.click(MD + '[data-testid="media-file-opening-frame"]')
    await PL.page.waitForFunction(s => { const k = document.querySelector(s + '[data-testid="fsh-kf-marker"]'); const i = k && k.querySelector('img'); return Boolean(k && k.dataset.source === 'D:/footage/a.png' && i && i.naturalWidth > 0) }, SH, { timeout: 4000 }).catch(() => {})
    const k1 = await PL.page.evaluate(s => { const ks = [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')]; const k = ks[0]; const i = k && k.querySelector('img'); const r = i && i.getBoundingClientRect()
      return k ? { n: ks.length, source: k.dataset.source, frame: k.dataset.frame, thumb: Boolean(i && i.naturalWidth > 0 && r.width > 20), label: k.getAttribute('aria-label') || '', flux: document.querySelectorAll(s + '[data-testid="fsh-mode"]').length } : null }, SH)
    PL.step((await st()).module === 'shoot' && await vp.current() === h3Target && h3Target !== '' && k1 && k1.flux === 0 && k1.source === 'D:/footage/a.png' && k1.frame === '0' && k1.thumb && /^Keyframe 1\b/.test(k1.label), `local default: Use as opening frame keeps the model (${h3Target}) and puts the picture on keyframe 1 with its thumbnail ${JSON.stringify(k1)}`)
    PL.step(await prompt() === PROMPT, 'local default: after Use as opening frame the prompt is unchanged, byte for byte')
    await toFiles(); await pick('b.jpg')
    await PL.page.click(MD + '[data-testid="media-file-keyframe"]')
    await PL.page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].some(k => k.dataset.source === 'D:/footage/b.jpg'), SH, { timeout: 4000 }).catch(() => {})
    const k2 = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(k => k.dataset.source), SH)
    PL.step(await vp.current() === h3Target && JSON.stringify(k2) === '["D:/footage/a.png","D:/footage/b.jpg"]', `local default: Add as keyframe keeps the model and fills the next keyframe ${JSON.stringify(k2)}`)
    PL.step(await prompt() === PROMPT, 'local default: after Add as keyframe the prompt is unchanged, byte for byte')
    // M-18 (w11-video item 1): the steps below are FLUX's Mode row (Opening frame / Keyframes / Continue a clip), so FLUX
    // is picked explicitly (Model list) and gets the same literal prompt, as on the FLUX default before M-18.
    await vp.pickProvider('flux3-managed')
    await PL.page.waitForSelector(SH + '[data-testid="fsh-mode"] [data-mode="text_to_video"]', { timeout: 8000 })
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', PROMPT)
    await toFiles()

    // f) Use as opening frame: the old tab's handler through the page's workbench; no staging call.
    await pick('a.png')
    await PL.page.click(MD + '[data-testid="media-file-opening-frame"]')
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'image_to_video' }, SH, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const f1 = { st: await st(), mode: await mode(), field: await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fsh-start"]'); return f ? { text: f.textContent, img: Boolean(f.querySelector('img')) } : null }, SH), prompt: await prompt() }
    PL.step(f1.st.module === 'shoot' && f1.st.screen === 'module' && f1.mode === 'image_to_video', `Use as opening frame lands in Shoot, mode Opening frame ${JSON.stringify(f1.st)} ${f1.mode}`)
    PL.step(f1.field && f1.field.text.includes('a.png') && f1.field.img, `the opening-frame field holds the file with its picture ${JSON.stringify(f1.field)}`)
    PL.step(f1.prompt === PROMPT, 'the Shoot prompt is unchanged, byte for byte')
    await PL.page.waitForFunction(() => (window.__storage.console || {}).image === 'D:/footage/a.png', null, { timeout: 4000 }).catch(() => {})
    PL.step((await stored()).image === 'D:/footage/a.png' && ((await PL.page.evaluate(() => window.__fake.frameCalls || [])).length) === 0, 'the saved Shoot state holds the local path itself (no staging call: it is already a local file)')

    // g) Add as keyframe.
    await toFiles(); await pick('b.jpg')
    await PL.page.click(MD + '[data-testid="media-file-keyframe"]')
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'keyframes_to_video' }, SH, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(400)
    const kfRows = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(i => i.dataset.source), SH) // R-12: pictures on the track
    PL.step((await st()).module === 'shoot' && await mode() === 'keyframes_to_video' && kfRows.includes('D:/footage/b.jpg') && await PL.page.locator(SH + '[data-testid="fsh-work"]').count() === 1, `Add as keyframe lands in Shoot, Keyframes, the file on a keyframe, editor in view ${JSON.stringify(kfRows)}`)
    PL.step(await prompt() === PROMPT, 'after Add as keyframe the prompt is unchanged')

    // h) Continue from this video (qualifying video only).
    await toFiles(); await pick('short.mp4')
    await PL.page.click(MD + '[data-testid="media-file-continue"]')
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'video_continuation' }, SH, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(500)
    const src = await PL.page.evaluate(s => [...document.querySelectorAll(s + 'input[aria-label="Source clip"]')].map(i => i.value), SH)
    PL.step((await st()).module === 'shoot' && await mode() === 'video_continuation' && JSON.stringify(src) === '["D:/footage/short.mp4"]' && await PL.page.locator(SH + '[data-testid="fsh-preflight"]').count() === 0, `Continue from this video lands in Shoot, Continue a clip, with that source and no size warning ${JSON.stringify(src)}`)
    PL.step(await prompt() === PROMPT, 'after Continue the prompt is unchanged')

    // i) Large view: the same lightbox; arrows move between files; its action works too.
    await toFiles(); await pick('a.png')
    await PL.page.click(MD + '[data-testid="media-file-large"]')
    await PL.page.waitForSelector('[data-testid="lightbox"]', { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const lb = await PL.page.evaluate(() => ({ title: (document.querySelector('[data-testid="lb-file-title"]') || {}).textContent, count: (document.querySelector('[data-testid="lb-count"]') || {}).textContent, img: (() => { const i = document.querySelector('[data-testid="lb-image"]'); return Boolean(i && i.naturalWidth > 0) })() }))
    PL.step(lb.title === 'a.png' && lb.count === '2 / 4' && lb.img, `Open large shows the file in the lightbox ${JSON.stringify(lb)}`)
    await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(250)
    PL.step((await PL.page.textContent('[data-testid="lb-file-title"]')) === 'b.jpg', 'the right arrow moves to the next file')
    await PL.page.click('[data-testid="lb-file-opening-frame"]')
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'image_to_video' }, SH, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    PL.step(await PL.page.locator('[data-testid="lightbox"]').count() === 0 && (await st()).module === 'shoot' && (await PL.page.textContent(SH + '[data-testid="fsh-start"]')).includes('b.jpg') && await prompt() === PROMPT, 'from the lightbox: closes, lands in Shoot with that picture as opening frame, prompt unchanged')

    // j) Remove a folder (with a confirmation) leaves a line saying so.
    await toMedia()
    await PL.page.evaluate(() => { window.__pickNext = 'E:/empty' })
    await PL.page.click(MD + '[data-testid="media-add-folder"]')
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-folder="true"]').length === 2 && ((window.__storage.console || {}).approvedRoots || []).length === 2, MD, { timeout: 4000 }).catch(() => {})
    // w36-media: each folder is a sidebar row; the one just added is the place shown, its bar above the files.
    PL.step((await chips()).some(c => c.startsWith('files:2')) && await PL.page.locator(MD + '[data-folder="true"][data-root="E:/empty"][aria-pressed="true"]').count() === 1 && await PL.page.locator(MD + '[data-testid="media-folder"][data-root="E:/empty"]').count() === 1, 'a second folder is listed in the sidebar and shown')
    await PL.page.click(MD + '[data-testid="media-folder"][data-root="E:/empty"] [data-testid="media-folder-remove"]'); await PL.page.waitForTimeout(200)
    const conf = await PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="media-folder-confirm"]'); const y = c && c.querySelector('[data-testid="media-folder-remove-yes"]'); return c ? { text: c.textContent, color: getComputedStyle(y).color, border: getComputedStyle(y).borderTopColor, red: getComputedStyle(document.documentElement).getPropertyValue('--ui-red').trim() } : null }, MD)
    PL.step(conf && /The files stay where they are; Continuo stops reading them\./.test(conf.text) && conf.color === 'rgb(231, 94, 120)' && conf.border === 'rgb(231, 94, 120)', `remove asks first, names what happens, and uses the danger colour ${JSON.stringify(conf)}`)
    PL.step((await stored()).roots.length === 2, 'nothing is removed before the confirmation')
    await PL.page.click(MD + '[data-testid="media-folder-remove-yes"]'); await PL.page.waitForTimeout(500)
    await PL.page.waitForFunction(() => ((window.__storage.console || {}).approvedRoots || []).length === 1, null, { timeout: 4000 }).catch(() => {})
    const s2 = await stored()
    const log = await PL.page.textContent(MD + '[data-testid="media-folder-log"]').catch(() => '')
    PL.step(JSON.stringify(s2.roots) === '["D:/footage"]' && s2.audit[0] === 'removed E:/empty', `removing saves like the old tab (approvedRoots + a "removed" entry) ${JSON.stringify(s2)}`)
    PL.step(/^Removed empty · /.test(log) && (await PL.page.evaluate(s => document.querySelectorAll(s + '[data-folder="true"]').length, MD)) === 1, `a line says the folder was removed (${log})`)

    // k) Reload, starting on Image: opening Media mounts the ONE workbench; the folder is still there.
    await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'image' })
    await PL.install('full')
    await stubDesktop()
    await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForTimeout(800)
    const wb1 = await oneWorkbench()
    PL.step(wb1.slots === 1 && wb1.fsh <= 1 && (await st()).module === 'image', `from Image, opening Media mounts exactly one (hidden) Shoot slot, never a second workbench ${JSON.stringify(wb1)}`)
    // The harness keeps no Shoot session across reloads: choose "No project" in Shoot once, then back to Media.
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser); the old detour through Shoot to reach it is gone
    await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="media-source-files"]')), MD, { timeout: 6000 }).catch(() => {})
    const wb2 = await oneWorkbench()
    PL.step(wb2.slots === 1 && wb2.fsh === 1, `still exactly one Shoot workbench ${JSON.stringify(wb2)}`)
    PL.step((await chips()).some(c => c.startsWith('files:1')) && (await PL.page.evaluate(() => (window.__fake.mediaListCalls || []).length)) === 0, `after a reload the approved folder is back (chip counts 1 folder) and nothing was read on its own ${JSON.stringify(await chips())}`)

    // l) Removing the last folder hides the filter; "Add folder…" stays.
    await PL.page.click(MD + '[data-testid="media-source-files"]'); await PL.page.waitForTimeout(300)
    await PL.page.click(MD + '[data-testid="media-folder-remove"]'); await PL.page.click(MD + '[data-testid="media-folder-remove-yes"]'); await PL.page.waitForTimeout(600)
    PL.step(!(await chips()).some(c => c.startsWith('files:')) && await PL.page.locator(MD + '[data-testid="media-add-folder"]').count() === 1, 'no folder left: the filter is gone, "Add folder…" stays')
    PL.step((await PL.page.evaluate(() => window.__fake.shootSubmits.length)) === 0 && ((await PL.page.evaluate(() => window.__fake.frameCalls || [])).length) === 0, 'nothing was submitted and nothing staged by any of these steps')
  })
