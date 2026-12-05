'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section W10Shared (lane w10-shared; run alone with --only W10Shared).
// Design fidelity of the shared surfaces (Media column, Media library, lightbox, Start), measured:
// 1. Vocabulary: no "This PC" (any case) in text, title, aria-label or placeholder of the shared surfaces;
//    the library's folder bin reads "Local files".
// 4. Pictures square: every picture (img, video, canvas >= 24 px) in the library grid, the detail preview and the
//    lightbox has radius 0 on itself and on every clipping ancestor up to the surface.
// 5. AA: every text of the library (bins, tools, grid captions, detail, Back) >= 4.5:1 in dark and light; fonts of
//    the library and the lightbox only 11/12/14 px (the extract chips were 13 px).
// 3. No explanatory prose on the shared surfaces: every sentence-like literal of src/media, src/page, src/project and
//    src/shared (checks/lib/shared-prose.cjs) is one of the kept notes below: failure / status notes shown after an
//    action, key legends, and the two Start lines the board B-start-s1 prints. Idle explanations became labels or
//    short tooltips; a new sentence fails here. The library's folder state reads as a label ("Not read").
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')
const { sharedProse } = require('../lib/shared-prose.cjs')
// 2. One counter truth: the column footer says what it counts ("6 of 7 results", plus "· N files" once the folders
//    are read) and its total is the library's All media count.
// 6. Running card: a running job in the column shows its own kind (picture / video / sound icon) or its live frame,
//    never only a clock; progress stays.
// 7. Start: the Loose work tile is a picture mosaic of its items when it has some (square cells, radius 0).
const KEPT_NOTES = [
  "media/control/control-viewer.js | O overlay · S side by side · 1 source · 2 layer · Space play · , . one frame · X reject · K keep · Esc close",
  "media/control/control-viewer.js | O overlay · S side by side · 1 source · 2 layer · X reject · K keep · Esc close",
  "media/control/media-control.js | Sent to Video: camera part of the prompt.",
  "media/lightbox/media-compare.js | Space play · J K L shuttle · , . one frame · I O set IN / OUT · Alt+X clear · Enter add · ← → results · Esc close",
  "media/lightbox/media-compare.js | The clip file could not be played here.",
  "media/view/film-suite-media.js | No pictures, videos or sound in your folders (PNG, JPEG, WebP, MP4, WAV, MP3, FLAC, Opus, Ogg, M4A, AAC).",
  "media/view/film-suite-media.js | The folder picker needs the Hermes desktop app.",
  "media/view/film-suite-media.js | The media list could not be read. It retries on its own.",
  "page/context-shell.js | Video is open in another Continuo view.",
  "page/context-shell.js | That item is not in the Media column with this bin and filter.",
  // Changed by w17-gatefix: the two short Hermes refusal notes of cut_inspector (cut_unavailable, cut_too_narrow), house style of the neighbours.
  "page/context-shell.js | Not on the Cut page.",
  "page/context-shell.js | Window too narrow.",
  "page/frame/frame-bar.js | The jobs list could not be read.",
  "page/jobs/film-suite-path.js | It took too long and was stopped.",
  "project/film-add/film-add-key.js | A reference picture for the film of N (a look to match, not a shot)",
  "project/film-add/film-add-key.js | It is not known whether the picture was added.",
  "project/film-add/film-add-key.js | Continuo did not answer, so nothing was added.",
  "project/film-add/film-add-key.js | The film changed while this was open, so nothing was added.",
  "project/film-add/film-add-key.js | The picture could not be added to the film.",
  "project/film-add/film-add-key.js | This picture can no longer be read, so it was not added.",
  "project/film-add/film-add-key.js | This waited too long and was not added.",
  "project/film-add/film-add-key.js | This was already closed, so nothing was added.",
  "project/film-add/film-add-key.js | This window may not change the film of this project.",
  "project/film-add/film-add-key.js | Too many pictures are being added at once.",
  "shared/util/media/by-frame.js | N is a video. An opening frame must be a PNG, JPEG, or WebP.",
  "shared/util/media/by-frame.js | N is an image. A source clip must be an MP4.",
  "shared/util/media/by-frame.js | N is not a PNG, JPEG, or WebP.",
  // lane p12-shl GEM-053: the named refusal lines of src/shared/jobs/job-state.js FAILURE_LINE, shown after a failed job (failure notes).
  "shared/jobs/job-state.js | File name not a valid MP4 name.",
  "shared/jobs/job-state.js | The take does not match the open project.",
  "shared/jobs/job-state.js | The project folder is unavailable right now.",
  "shared/jobs/job-state.js | A chosen folder or file cannot be used.",
  "shared/jobs/job-state.js | This provider does not offer that model.",
  "shared/jobs/job-state.js | This id was already used for another take.",
  "shared/jobs/job-state.js | Some settings are missing or not valid.",
  "shared/jobs/job-state.js | The model did not accept these settings."
  ]
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W10S'
  const MD = '[data-testid="film-suite-media"] '
  const now = Date.now() / 1000
  const FILES = { 'D:/footage': [
    { path: 'D:/footage/a.png', name: 'a.png', kind: 'image', bytes: 210000, modified: now - 60 },
    { path: 'D:/footage/short.mp4', name: 'short.mp4', kind: 'video', bytes: 2 * 1048576, modified: now - 30, duration: 5, fps: 24, frame_count: 120, stream_count: 1 },
    { path: 'D:/footage/song.wav', name: 'song.wav', kind: 'audio', bytes: 5 * 1048576, modified: now - 20, duration: 30 }
  ] }
  const stub = () => page.evaluate(files => {
    window.__fake.mediaFiles = files
    window.__pickNext = 'D:/footage'
    window.hermesDesktop.selectPaths = async () => (window.__pickNext ? [window.__pickNext] : [])
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 64, 64)
    const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
  }, FILES)
  // Every text node, title, aria-label and placeholder under the page that names "this PC".
  const thisPc = () => page.evaluate(() => {
    const root = document.querySelector('[data-testid="film-suite-page"]'); if (!root) return ['no page']
    const out = []
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) if (/this\s+pc/i.test(n.textContent) && n.parentElement.getClientRects().length && !n.parentElement.closest('style,script')) out.push('text:' + n.textContent.trim().slice(0, 60))
    for (const el of root.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) { const v = el.getAttribute(a); if (v && /this\s+pc/i.test(v)) out.push(a + ':' + v.slice(0, 60)) }
    return [...new Set(out)]
  })
  // Pictures and their clipping frames: radius must be 0 (DESIGN-PRINCIPLES: pictures square).
  const pictureRadius = sel => page.evaluate(s => {
    const root = document.querySelector(s); if (!root) return { n: 0, bad: ['no ' + s] }
    const rad = e => Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map(k => parseFloat(getComputedStyle(e)[k]) || 0))
    const pics = [...root.querySelectorAll('img, video, canvas')].filter(e => { const r = e.getBoundingClientRect(); return r.width >= 24 && r.height >= 24 })
    const bad = []
    for (const e of pics) {
      if (rad(e) > 0) { bad.push({ el: e.tagName + '.' + String(e.className).slice(0, 30), r: rad(e) }); continue }
      for (let a = e.parentElement; a && a !== root.parentElement; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if ((cs.overflow !== 'visible' || cs.overflowX !== 'visible') && rad(a) > 0) { bad.push({ el: e.tagName + ' in ' + String(a.className).slice(0, 30), r: rad(a) }); break }
      }
    }
    return { n: pics.length, bad }
  }, sel)
  // Which elements carry an off-scale font (for the step message).
  const offFonts = sel => page.evaluate(s => [...document.querySelectorAll(s + ' *')].filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && !e.closest('[hidden], [aria-hidden="true"]') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    .map(e => ({ t: e.textContent.trim().slice(0, 14), c: String(e.className).slice(0, 26), px: parseFloat(getComputedStyle(e).fontSize) })).filter(x => ![11, 12, 14].includes(x.px)).slice(0, 6), sel)
  const boot = async size => {
    await setSize(PL, size)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.shootLive = true
    await PL.install('full')
    await stub()
    await PL.decideNoProject()
    await page.waitForSelector('[data-testid="frame-bar"], [data-testid="film-suite-media-tab"]', { timeout: 8000 }).catch(() => {})
  }
  const openLibraryFiles = async () => {
    if (!(await page.locator(MD).count())) await page.keyboard.press('g')
    if (!(await page.locator(MD).count())) await page.click('[data-testid="film-suite-media-tab"]').catch(() => {})
    await page.waitForSelector(MD, { timeout: 6000 }).catch(() => {})
    if (!(await page.locator(MD + '[data-testid="media-bin-files"], ' + MD + '[data-folder="true"]').count())) {
      await page.click(MD + '[data-testid="media-add-folder"]').catch(() => {})
      await page.waitForSelector(MD + '[data-testid="media-bin-files"], ' + MD + '[data-folder="true"]', { timeout: 6000 }).catch(() => {})
    }
  }

  // ---- Item 3: prose (static, the bundle under test) ----
  const prose = sharedProse(process.argv[2]).filter(x => !KEPT_NOTES.includes(x))
  PL.step(prose.length === 0, `${at} item 3: no explanatory sentence in the shared surfaces beyond the kept failure/status notes (${prose.length}) ${JSON.stringify(prose.slice(0, 8))}`)
  for (const size of SIZES) {
    const W = size.tag
    await boot(size)
    await openLibraryFiles()
    // ---- Item 1: vocabulary ----
    if (!size.frame) {
      // w36-media: the sidebar's "Folders" group lists each folder by name (was the one "Local files" bin).
      const bin = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-bin-files"] .fml-binname'); if (b) return b.textContent; const h = [...document.querySelectorAll(s + '.fml-binh')].map(e => e.textContent); return h.includes('Folders') && document.querySelector(s + '[data-folder="true"]') ? 'Folders' : null }, MD)
      const hits = await thisPc()
      PL.step((bin === 'Local files' || bin === 'Folders') && hits.length === 0, `${at} ${W} item 1: the folders read "Folders" (each by its name) and the Media library says "this PC" nowhere (text, title, aria-label, placeholder) ${JSON.stringify({ bin, hits })}`)
    } else {
      const hits = await thisPc()
      PL.step(hits.length === 0, `${at} ${W} item 1: the narrow Media library says "this PC" nowhere ${JSON.stringify(hits)}`)
    }
    await PL.shot(`w10s-${W}-library`)
    // Back to the project results: a tile selected (detail preview), then the lightbox on it.
    await page.click(MD + '[data-testid="media-bin"][data-bin="all"]').catch(async () => { await page.selectOption(MD + '[data-testid="media-lib-bin"]', 'all').catch(() => {}) })
    await page.waitForSelector(MD + '[data-testid="media-tile"] img', { timeout: 6000 }).catch(() => {})
    if (!(await page.locator(MD + '[data-testid="media-tile"]').count())) await page.click(MD + '[data-testid="media-source-results"], ' + MD + '[data-testid="media-bin-all"]').catch(() => {})
    await page.click(MD + '[data-testid="media-tile"][data-id="imgjob_' + 'b'.repeat(32) + '"]').catch(() => {})
    await page.waitForSelector(MD + '.fsp-m-prev img', { timeout: 6000 }).catch(() => {})
    // ---- Item 4: pictures square ----
    const libR = await pictureRadius(MD.trim())
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.waitForFunction(() => true)
      // ---- Item 5: AA + type scale in the library ----
      const m = await audit(page, MD.trim(), { skipDisabled: true })
      const off = m ? await offFonts(MD.trim()) : ['none'] // icon glyphs (aria-hidden) are not type
      PL.step(m && m.n > 10 && m.lowC.length === 0 && off.length === 0, `${at} ${W} ${mode} item 5: every library text >= 4.5:1 (lowest ${m && m.minC}) and only 11/12/14 px ${JSON.stringify(m && { n: m.n, low: m.lowC.slice(0, 8), sizes: m.sizes, off })}`)
      await PL.shot(`w10s-${W}-${mode}-detail`)
    }
    await theme(page, 'dark')
    await page.dblclick(MD + '[data-testid="media-tile"][data-id="imgjob_' + 'b'.repeat(32) + '"]').catch(() => {})
    await page.waitForSelector('[data-testid="lightbox"] img', { timeout: 6000 }).catch(() => {})
    const lbR = await pictureRadius('[data-testid="lightbox"]')
    const lbM = await audit(page, '[data-testid="lightbox"]', { skipDisabled: true })
    const lbOff = lbM ? await offFonts('[data-testid="lightbox"]') : ['none']
    PL.step(libR.n >= 3 && libR.bad.length === 0 && lbR.n >= 1 && lbR.bad.length === 0, `${at} ${W} item 4: pictures square: ${libR.n} library pictures and ${lbR.n} lightbox pictures with radius 0 on themselves and their clipping frames ${JSON.stringify({ lib: libR.bad.slice(0, 6), lb: lbR.bad.slice(0, 6) })}`)
    PL.step(lbM && lbM.lowC.length === 0 && lbOff.length === 0, `${at} ${W} item 5/8: lightbox text only 11/12/14 px and >= 4.5:1 ${JSON.stringify(lbM && { sizes: lbM.sizes, low: lbM.lowC.slice(0, 6), off: lbOff })}`)
    await PL.shot(`w10s-${W}-lightbox`)
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="lightbox"]', { state: 'detached', timeout: 4000 }).catch(() => {})
    // ---- Item 2: one counter truth (library All media vs. column footer) ----
    const libAll = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-bin"][data-bin="all"] .fml-bincount'); const o = document.querySelector(s + '[data-testid="media-lib-bin"] option[value="all"]'); return b ? Number(b.textContent) : o ? Number((o.textContent.match(/(\d+)\s*$/) || [0, -1])[1]) : -1 }, MD)
    await page.keyboard.press('Escape')
    await page.waitForSelector(MD, { state: 'detached', timeout: 4000 }).catch(() => {})
    if (size.frame) { await page.click(MC.SHOW_COL).catch(() => {}); await page.waitForSelector('[data-testid="media-column"]', { timeout: 4000 }).catch(() => {}) }
    const col = await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); if (!c) return null; const f = c.querySelector('[data-testid="media-col-count"]')
      const run = c.querySelector('[data-testid="media-col-running"]'), fr = run && run.querySelector('.fmc-frame')
      return { foot: f ? f.textContent : null, title: f ? f.title : null, runTiles: c.querySelectorAll('[data-testid="media-col-running"]').length,
        run: run ? { kind: (fr.querySelector('[data-testid="media-col-run-kind"]') || { dataset: {} }).dataset.kind || null, pic: Boolean(fr.querySelector('img')), bar: Boolean(fr.querySelector('[role="progressbar"]')), icons: [...fr.querySelectorAll('svg')].length, job: run.dataset.jobId, ratio: Math.round(fr.getBoundingClientRect().width / fr.getBoundingClientRect().height * 100) / 100 } : null } })
    // lane p7-jobs (IMG-119): then " · N running", N = exactly the running tiles the column shows (none: no suffix).
    const m2 = col && /^(\d+) of (\d+) results( · \d+ files)?(?: · (\d+) running)?$/.exec(col.foot || '')
    PL.step(Boolean(m2) && Number(m2[2]) === libAll && Number(m2[4] || 0) === col.runTiles, `${at} ${W} item 2: the column footer says what it counts and its total is the library's All media (${libAll}) ${JSON.stringify(col && { foot: col.foot, title: col.title })}`)
    // ---- Item 6: running card ----
    PL.step(col && col.run && (col.run.pic || col.run.kind === 'image') && col.run.bar && col.run.ratio === 1.6, `${at} ${W} item 6: the running job card shows its kind (picture icon) or its own frame, plus progress, in the tiles' 16:10 frame ${JSON.stringify(col && col.run)}`)
    await PL.shot(`w10s-${W}-column`)
    // ---- Item 7: Start, Loose work mosaic ----
    for (let i = 0; i < 3 && !(await page.locator('[data-testid="project-loose"]').count()); i++) {
      if (await page.locator('[data-testid="media-column"].is-drawer').count()) await page.keyboard.press('Escape')
      await page.click('[data-testid="frame-page-start"]').catch(() => {})
      await page.waitForSelector('[data-testid="project-loose"]', { timeout: 4000 }).catch(() => {})
    }
    await page.waitForFunction(() => { const t = document.querySelector('[data-testid="project-loose"]'); return t && /\d+ items?/.test(t.textContent) }, null, { timeout: 6000 }).catch(() => {})
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-loose"] img').length > 0, null, { timeout: 4000 }).catch(() => {})
    const loose = await page.evaluate(() => { const t = document.querySelector('[data-testid="project-loose"]'); if (!t) return null; const pics = [...t.querySelectorAll('img')]
      return { sub: (t.querySelector('.fss-sub') || {}).textContent, imgs: pics.length, loaded: pics.filter(i => i.complete && i.naturalWidth > 0).length, cells: t.querySelectorAll('.fss-mosaic > span').length, rad: pics.map(i => parseFloat(getComputedStyle(i).borderTopLeftRadius) || 0) } })
    PL.step(loose && /· [1-9]\d* items?$/.test(loose.sub || '') && loose.imgs >= 1 && loose.loaded === loose.imgs && loose.cells === 4 && loose.rad.every(r => r === 0), `${at} ${W} item 7: Loose work with items is a 2×2 picture mosaic of them (radius 0) ${JSON.stringify(loose)}`)
    await PL.shot(`w10s-${W}-start`)
  }
  PL.frame = null
}
