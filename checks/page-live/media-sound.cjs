const { libTypesOn, libSetTypes, libOption } = require('../lib/media-filter.cjs') // w36-media: the library's one Type select
'use strict'
// Film Suite page-live section MediaSound (run alone with --only MediaSound): Media knows sound files
// (lane fs-msnd). The folder listing and the waveforms are the REAL backend's answers for real sound
// files (checks/fixtures/media-sound/listed.json + peaks.json, recorded from /media/list and
// /media/peaks by the lane); marks go through a store that plays POST /media/marks/read|write.
// Sound tiles (waveform in the tile's theme colours, name with ellipsis + full title, length, play /
// stop on hover or Space, Esc stops, one sound at a time), the "Sound" kind chips with counts, marks
// for sound (same store and keys: file:<sha256>), a generated sound in Results (kind audio, like a
// take), at 1600x1000 and in the 496x790 pane, dark and light. The marks the UI writes are pinned in
// checks/fixtures/media-sound/marks-write.json and replayed through the agent tools by
// tests/backend/test_media_sound_ui.py (P12).
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const MD = '[data-testid="film-suite-media"] ', SH = '[data-slot="shoot"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'media-sound')
  const LISTED = JSON.parse(fs.readFileSync(path.join(FIX, 'listed.json'), 'utf8'))
  const PEAKS = JSON.parse(fs.readFileSync(path.join(FIX, 'peaks.json'), 'utf8'))
  const RECORD = process.env.MSND_RECORD === '1'
  const SOUND_TAKE = 'studio:77777777-7777-4777-8777-777777777777'
  const LONG = 'D:/sound/long-song night drive with a much longer name than fits.mp3'
  const RAIN = 'D:/sound/rain bed.wav', DOOR = 'D:/sound/door slam.flac', BROKEN = 'D:/sound/broken.wav'
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  const fg = '#1f2328', primary = '#0053fd', seed = '#ffffff'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;--ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);--ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));--ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65;--ui-cyan:#4c7f8c;--ui-blue:#0053fd;--ui-purple:#9e94d5}html,body,#root{background:${seed};color:${fg}}`
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-ms-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.msTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)

  // REST fakes over the base harness: the recorded real listing (plus one picture and one video),
  // the recorded real peaks, a marks store with the backend's merge rules, a generated sound in the feed.
  const FAKE = ([listed, peaks, take]) => {
    const now = Date.now() / 1000
    const S = window.__fake
    const sound = listed.assets.map(a => ({ ...a, modified: now + a.modified }))
    const files = [...sound, { path: 'D:/sound/still.png', name: 'still.png', kind: 'image', bytes: 210000, modified: now - 30 }, { path: 'D:/sound/shot.mp4', name: 'shot.mp4', kind: 'video', bytes: 3145728, modified: now - 20, duration: 5, fps: 24, frame_count: 120, stream_count: 1 }]
    const M = window.__ms = { peaks: [], lists: [], writes: [], reads: 0, revision: 0, marks: {}, plays: [], pauses: 0 }
    S.feedExtra = [{ kind: 'audio', module: 'shoot', item_id: take, label: 'Sk: We missed the last bus.', prompt: 'Sk: We missed the last bus.', settings: { duration_seconds: 2.5, seed: 4 }, target_id: 'voice-local', finished_at: now - 10, has_file: true, kept: false, kept_name: null, kept_at: null }]
    HTMLMediaElement.prototype.play = function () { M.plays.push(String(this.src || '')); return Promise.resolve() }
    HTMLMediaElement.prototype.pause = function () { M.pauses += 1 }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/list') { M.lists.push(JSON.parse(JSON.stringify(b))); return { assets: (b.approved_roots || []).includes('D:/sound') ? JSON.parse(JSON.stringify(files)) : [], errors: [], summary: { ...listed.summary, files_found: files.length, files_returned: files.length } } }
      if (url === '/media/peaks') {
        M.peaks.push(JSON.parse(JSON.stringify(b)))
        if (b.studio_job_id) return b.studio_job_id === take ? { ...Object.values(peaks)[0], item_id: null } : { error: 'Media peaks failed: That sound is not in this project.' }
        const hit = sound.find(a => a.path === b.path)
        return hit && peaks[hit.item_id] ? peaks[hit.item_id] : { error: 'Media peaks failed: No sound could be read from this file.' }
      }
      if (url === '/media/marks/read') { M.reads += 1; return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: M.revision > 0, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.marks)) } }
      if (url === '/media/marks/write') {
        M.writes.push(JSON.parse(JSON.stringify(b)))
        if (b.expected_revision !== M.revision) return { error: { code: 'media_marks_conflict', message: 'changed' } }
        for (const c of b.changes) {
          const m = { ...(M.marks[c.item_id] || {}) }
          for (const k of ['rating', 'rejected', 'kept', 'tags']) if (k in c) m[k] = c[k]
          if ('kept' in c) m.kept_at = c.kept ? 1 : null
          const clean = Object.fromEntries(Object.entries(m).filter(([, v]) => !(v === null || v === false || v === 0 || (Array.isArray(v) && !v.length))))
          if (Object.keys(clean).length) M.marks[c.item_id] = clean; else delete M.marks[c.item_id]
        }
        M.revision += 1
        return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.marks)) }
      }
      return prev(url, opts)
    }
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full')
    await page.evaluate(FAKE, [LISTED, PEAKS, SOUND_TAKE])
    await page.evaluate(() => { window.__pickNext = 'D:/sound'; window.hermesDesktop.selectPaths = async () => (window.__pickNext ? [window.__pickNext] : []) })
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.click('[data-testid="film-suite-media-tab"]')
    await page.waitForSelector(MD, { timeout: 5000 }); await page.waitForTimeout(300)
  }
  const toFiles = async () => {
    // w36-media: at 496 the sidebar is the place select (Add folder… and the folder are its options)
    const narrowPlace = !(await page.locator(MD + '[data-testid="media-bins"]').count()) && await page.locator(MD + 'select[data-testid="media-lib-bin"]').count()
    if (narrowPlace) {
      const folderOpt = () => page.evaluate(s => { const o = [...document.querySelector(s + 'select[data-testid="media-lib-bin"]').options].find(x => x.value.startsWith('folder:')); return o ? o.value : null }, MD)
      if (!(await folderOpt())) { await page.selectOption(MD + 'select[data-testid="media-lib-bin"]', '+folder'); await page.waitForFunction(s => [...document.querySelector(s + 'select[data-testid="media-lib-bin"]').options].some(x => x.value.startsWith('folder:')), MD, { timeout: 4000 }).catch(() => {}) }
      const v = await folderOpt(); if (v) await page.selectOption(MD + 'select[data-testid="media-lib-bin"]', v)
    } else {
    if (!(await page.locator(MD + '[data-testid="media-source-files"]').count())) { await page.click(MD + '[data-testid="media-add-folder"]'); await page.waitForTimeout(700) }
    if (await page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await page.click(MD + '[data-testid="media-source-files"]')
    }
    if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
    if ((await libTypesOn(page, MD)).length !== 3) await libSetTypes(page, ['image', 'video', 'audio'], MD)
    await page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 6000 }).catch(() => {})
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="media-sound-wave"][data-state="ready"]').length >= 4, null, { timeout: 4000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  // One sound tile, measured: waveform pixels in its own ink colour, name / title, badge, sub line.
  const tileFacts = id => page.evaluate(([s, id]) => {
    const t = document.querySelector(s + `[data-testid="media-file-tile"][data-id="${id}"]`); if (!t) return null
    const cell = t.closest('li'), wave = t.querySelector('[data-testid="media-sound-wave"]'), svg = wave && wave.querySelector('svg')
    const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
    const wr = svg ? svg.getBoundingClientRect() : null
    const box = wr ? { x: Math.ceil(wr.left), y: Math.ceil(wr.top), w: Math.floor(wr.width) - 1, h: Math.floor(wr.height) - 1 } : null
    const vr = wave ? wave.getBoundingClientRect() : null
    const wbox = vr ? { x: Math.ceil(vr.left), y: Math.ceil(vr.top), w: Math.floor(vr.width) - 1, h: Math.floor(vr.height) - 1 } : null
    const fill = svg ? parse(getComputedStyle(svg.querySelector('path')).fill) : null
    const name = t.querySelector('[data-testid="media-file-name"]'), sub = t.querySelector('[data-testid="media-file-sub"]'), badge = t.querySelector('[data-testid="media-file-duration"]')
    const play = cell.querySelector('.fsp-snd-play'), pr = play && play.getBoundingClientRect(), fr = t.querySelector('.fsp-m-frame').getBoundingClientRect()
    const nr = name.getBoundingClientRect()
    return { kind: t.dataset.kind, item: t.dataset.item || '', state: wave ? wave.dataset.state : '', buckets: svg ? Number(svg.dataset.buckets) : 0, box, wbox, fill,
      wantInk: wave ? parse(getComputedStyle(wave).color) : null, bg: wave ? parse(getComputedStyle(wave).backgroundColor) : null,
      name: name.textContent, nameTitle: name.title, cut: name.scrollWidth > name.clientWidth + 1 || [...name.querySelectorAll('[data-part]')].some(p => p.scrollWidth > p.clientWidth + 1) /* w36-media: the middle cut (head gives way, the end stays) */, namePx: parseFloat(getComputedStyle(name).fontSize), nameInTile: nr.right <= fr.right + 1,
      sub: sub.textContent, subPx: parseFloat(getComputedStyle(sub).fontSize), badge: badge ? badge.textContent : '', badgePx: badge ? parseFloat(getComputedStyle(badge).fontSize) : 0,
      play: play ? { w: Math.round(pr.width), h: Math.round(pr.height), inFrame: pr.left >= fr.left && pr.right <= fr.right + 0.5 && pr.top >= fr.top && pr.bottom <= fr.bottom + 0.5, opacity: Number(getComputedStyle(play).opacity), pressed: play.getAttribute('aria-pressed'), label: play.getAttribute('aria-label'), title: play.title, disabled: play.disabled } : null,
      kept: t.dataset.kept, rating: Number(t.dataset.rating || 0), rejected: t.dataset.rejected === 'true', title: t.title }
  }, [MD, id])
  // Pillow-like pixel truth in Node: a screenshot of the wave box, decoded with pngjs. Ink = pixels within
  // 40 of the expected composited ink colour; cols = share of columns holding ink.
  const { PNG } = require('pngjs')
  // The background is read from the screenshot (a corner of the wave box, never under the contour);
  // the expected ink is the wave's computed colour over it.
  const pixels = async f => {
    if (!f || !f.wbox || !f.wbox.w) return { ink: 0, cols: 0, mean: [0, 0, 0], bgPx: [0, 0, 0], want: [0, 0, 0] }
    const png = PNG.sync.read(await page.screenshot({ clip: { x: f.wbox.x, y: f.wbox.y, width: f.wbox.w, height: f.wbox.h } }))
    const at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    const bgPx = at(2, 2), want = over(f.wantInk, bgPx)
    const x0 = f.box.x - f.wbox.x, y0 = f.box.y - f.wbox.y, seen = new Set(); let ink = 0; const mean = [0, 0, 0]
    for (let y = y0; y < y0 + f.box.h; y += 1) for (let x = x0; x < x0 + f.box.w; x += 1) { const px = at(x, y)
      if (px.every((v, k) => Math.abs(v - want[k]) <= 3)) { ink += 1; seen.add(x); for (let k = 0; k < 3; k += 1) mean[k] += px[k] } }
    return { ink, cols: Math.round(seen.size / f.box.w * 100) / 100, mean: ink ? mean.map(v => Math.round(v / ink)) : mean, bgPx, want: want.map(Math.round) }
  }
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 }
  const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))

  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    await toFiles()
    // The pixel read needs no hover play button over the wave: the pointer leaves the grid (the library's
    // controls moved "Show files" one row down, onto the tiles' rows at 496).
    await page.mouse.move(2, 2); await page.waitForTimeout(250)
    // --- 1. Sound files are tiles of kind audio with a waveform from /media/peaks (96 buckets). ---
    const kinds = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.id + ':' + t.dataset.kind), MD)
    const facts = {}
    for (const id of [RAIN, DOOR, LONG, BROKEN]) facts[id] = await tileFacts(id)
    // The library's tools sit above the grid (board E3-A); at 496 the second row of tiles is scrolled to before its pixels are read.
    await page.evaluate(([s, id]) => { const e = document.querySelector(s + `[data-testid="media-file-tile"][data-id="${id}"]`); if (e) e.scrollIntoView({ block: 'nearest' }) }, [MD, RAIN]); await page.waitForTimeout(150)
    facts[RAIN] = await tileFacts(RAIN)
    const rain = facts[RAIN]
    Object.assign(rain || {}, await pixels(rain))
    PL.step(kinds.filter(k => k.endsWith(':audio')).length === 5 && rain && rain.state === 'ready' && rain.buckets === 96 && rain.ink > 200 && rain.cols >= 0.9 && /^file:[0-9a-f]{64}$/.test(rain.item),
      `MSND ${W}: every sound file is a tile of kind audio; a real wav draws its 96-bucket waveform across the tile (${JSON.stringify({ kinds, rain: rain && { state: rain.state, buckets: rain.buckets, ink: rain.ink, cols: rain.cols, item: rain.item, box: rain.box, wbox: rain.wbox, grid: await page.evaluate(s => { const g = document.querySelector(s + '[data-testid="media-grid"]'); const r = g.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), st: g.scrollTop, vh: innerHeight } }, MD) } })})`)
    const asked = await page.evaluate(() => window.__ms.peaks.filter(b => b.path).map(b => b.path + '|' + b.buckets + '|' + JSON.stringify(b.approved_roots)).sort())
    PL.step(JSON.stringify(asked) === JSON.stringify([DOOR, 'D:/sound/line 3 take 2.wav', LONG, RAIN].sort().map(p => p + '|96|["D:/sound"]')),
      `MSND ${W}: one /media/peaks per readable sound file (96 buckets, the approved folders), none for the broken file ${JSON.stringify(asked)}`)
    // --- 2. Drawn in the tile's own theme colour (the wave's computed colour), readable on its background. ---
    const cr = rain ? contrast(rain.want, rain.bgPx) : 0
    PL.step(rain && rain.fill && rain.fill.slice(0, 3).every((v, i) => Math.abs(v - rain.wantInk[i]) <= 1) && rain.ink > 500 && cr >= 3,
      `MSND ${W} dark: the waveform is filled with the wave's theme colour ${JSON.stringify(rain && rain.wantInk)}: ${rain && rain.ink} px read ${JSON.stringify(rain && rain.mean)} on ${JSON.stringify(rain && rain.bgPx)}, contrast ${cr}:1 >= 3:1`)
    // --- 3. Name, length, line; the long name is cut with an ellipsis and whole in the title. ---
    const L = facts[LONG], D = facts[DOOR], B = facts[BROKEN]
    PL.step(L && L.nameTitle === path.basename(LONG) && L.title.startsWith(path.basename(LONG)) && (W === 496 ? L.cut : true) && L.nameInTile && L.namePx >= __typeFloor && L.subPx >= __typeFloor && L.badgePx >= 12,
      `MSND ${W}: a long name is cut in the middle inside the tile (its end stays) and is whole in its title (cut ${L && L.cut}, ${L && L.namePx} px)`)
    // Design change w36-media (GEM-232 / HANDWRITING 7-8): the length is the m:ss badge (as on video), line 2 is "Sound · format";
    // channels, rate and size are in the title (and the inspector).
    PL.step(D && D.badge === '0:01' && L.badge === '0:06' && rain.badge === '0:04' && rain.sub === 'Sound · WAV' && /stereo · 48 kHz · 750 KB/.test(rain.title) && /mono · 44\.1 kHz/.test(L.title) && !/ago/.test(rain.title),
      `MSND ${W}: length on the tile ("${D && D.badge}", "${L && L.badge}", "${rain && rain.badge}"), sound line "${rain && rain.sub}", channels and rate in the title`)
    PL.step(B && B.badge === 'Unreadable' && B.sub === 'No sound could be read from this file.' && /No sound could be read/.test(B.title) && B.state === 'none' && B.play && B.play.disabled && B.play.opacity === 0,
      `MSND ${W}: a broken sound file is listed with its plain reason and cannot be played ${JSON.stringify(B && { badge: B.badge, sub: B.sub, play: B.play })}`)
    // --- 4. Kind chips over the files: All 7 · Pictures 1 · Videos 1 · Sound 5; Sound shows only sound. ---
    // Design change w36-media (board v2): the folder's kind chips are the library's one Type select (no per-type counts:
    // the count lives on the place row). Sound sits beside the other types.
    const typeOpts = () => libOption(page, MD, 'media-lib-type', sel => page.evaluate(q => [...document.querySelector(q).options].map(o => o.value + ':' + o.textContent), sel))
    const c0 = await typeOpts()
    const all0 = await page.evaluate(s => document.querySelectorAll(s + '[data-testid="media-file-tile"]').length, MD)
    await libSetTypes(page, ['audio'], MD); await page.waitForTimeout(200)
    const shown = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.kind), MD)
    const chipH = await page.evaluate(s => Math.round((document.querySelector(s + 'select[data-testid="media-lib-type"]') || document.querySelector(s + '[data-testid="media-lib-more"]')).getBoundingClientRect().height), MD)
    const lineSound = await page.evaluate(s => ({ text: (document.querySelector(s + '[data-testid="media-files-shown"]') || {}).textContent || '', more: Boolean(document.querySelector(s + '[data-testid="media-files-more-top"]')) }), MD)
    PL.step(JSON.stringify(c0.slice(0, 4)) === JSON.stringify(['all:All types', 'image:Pictures', 'video:Videos', 'audio:Sound']) && all0 === 7 && shown.length === 5 && shown.every(k => k === 'audio') && chipH >= 24 && lineSound.text === '5 of 7 files match · newest first' && !lineSound.more,
      `MSND ${W}: "Sound" sits beside the other types in the one Type select; it shows only the 5 sound files, the line counts that view ${JSON.stringify({ c0, shown: shown.length, chipH, lineSound })}`)
    await PL.shot('msnd-tiles-' + W)
    // --- 5. Play / stop: shown on hover, one sound at a time, Space plays the selected tile, Esc stops. ---
    await page.hover(MD + `[data-testid="media-file-tile"][data-id="${RAIN}"]`); await page.waitForTimeout(150)
    const hov = await tileFacts(RAIN), idle = await tileFacts(DOOR)
    await page.click(MD + `li:has(> [data-id="${RAIN}"]) [data-testid="media-sound-play"]`); await page.waitForTimeout(150)
    const p1 = await tileFacts(RAIN)
    await page.click(MD + `li:has(> [data-id="${DOOR}"]) [data-testid="media-sound-play"]`, { force: true }); await page.waitForTimeout(150)
    const p2 = [await tileFacts(RAIN), await tileFacts(DOOR)]
    const plays = await page.evaluate(() => window.__ms.plays.map(u => decodeURIComponent(u)))
    PL.step(hov.play.opacity === 1 && idle.play.opacity === 0 && hov.play.w >= 24 && hov.play.h >= 24 && hov.play.inFrame && p1.play.pressed === 'true' && p2[0].play.pressed === 'false' && p2[1].play.pressed === 'true' && plays.length === 2 && plays[0].endsWith('/D:/sound/rain bed.wav') && plays[1].endsWith('/D:/sound/door slam.flac'),
      `MSND ${W}: play shows on hover (${hov.play.w}x${hov.play.h} px inside the picture), plays the file; playing another stops the first ${JSON.stringify({ hov: hov.play, idle: idle.play.opacity, plays })}`)
    await page.keyboard.press('Escape'); await page.waitForTimeout(150)
    const esc = await tileFacts(DOOR)
    await page.click(MD + `[data-testid="media-file-tile"][data-id="${RAIN}"]`); await page.waitForTimeout(150)
    await page.keyboard.press(' '); await page.waitForTimeout(150)
    const sp1 = await tileFacts(RAIN)
    await page.keyboard.press(' '); await page.waitForTimeout(150)
    const sp2 = await tileFacts(RAIN)
    PL.step(esc.play.pressed === 'false' && sp1.play.pressed === 'true' && sp2.play.pressed === 'false' && /Space/.test(sp2.play.title),
      `MSND ${W}: Esc stops; Space with the selected tile plays, Space again stops (title "${sp2.play.title}")`)
    // --- 6. Marks for sound: the same keys (1-5, K, X) and the same bar, written with the file's id. ---
    const det = await page.evaluate(s => { const d = document.querySelector(s + '[data-testid="media-detail"][data-kind="audio"]'); if (!d) return null; const r = d.getBoundingClientRect(); return { marks: Boolean(d.querySelector('[data-testid="media-marks"]')), keep: (d.querySelector('[data-testid="media-keep"]') || {}).textContent || '', wave: Boolean(d.querySelector('[data-testid="media-sound-wave-detail"] svg')), roles: [...d.querySelectorAll('[data-testid="media-sound-add-cut"]')].map(b => b.dataset.role), w: Math.round(r.width) } }, MD)
    PL.step(det && det.marks && det.keep.includes('Keep') && det.wave, `MSND ${W}: the detail of a sound shows its waveform, the marks bar and Keep ${JSON.stringify(det)}`)
    await page.keyboard.press('4'); await page.waitForTimeout(250)
    await page.keyboard.press('k'); await page.waitForTimeout(250)
    await page.fill(MD + '[data-testid="media-detail"] [data-testid="media-marks-tag-input"]', 'rain'); await page.keyboard.press('Enter'); await page.waitForTimeout(250)
    const w1 = await page.evaluate(() => window.__ms.writes.map(w => ({ scope: w.owner_scope, rev: w.expected_revision, changes: w.changes })))
    const m1 = await tileFacts(RAIN)
    PL.step(w1.length === 3 && w1.every(w => w.scope === 'film_owner:scratch') && JSON.stringify(w1.map(w => w.changes)) === JSON.stringify([[{ item_id: rain.item, rating: 4 }], [{ item_id: rain.item, kept: true }], [{ item_id: rain.item, tags: ['rain'] }]]) && m1.rating === 4 && m1.kept === 'true',
      `MSND ${W}: 4, K and a tag write three marks for the sound's file:<sha256> (same store, same keys); the tile shows 4 ★ and ★ ${JSON.stringify(w1.map(w => w.changes))}`)
    if (W === 1600 && (RECORD || !fs.existsSync(path.join(FIX, 'marks-write.json')))) fs.writeFileSync(path.join(FIX, 'marks-write.json'), JSON.stringify({ owner_scope: 'film_owner:scratch', writes: w1 }, null, 1) + '\n')
    const pinned = JSON.parse(fs.readFileSync(path.join(FIX, 'marks-write.json'), 'utf8'))
    PL.step(JSON.stringify(pinned.writes) === JSON.stringify(w1), `MSND ${W}: the UI's marks writes equal checks/fixtures/media-sound/marks-write.json (replayed through the agent tools by test_media_sound_ui.py)`)
    // Design change w36-media: Kept / Rejected are the sidebar's bins (they hold the folder files with that mark).
    const bin = async b => { if (await page.locator(MD + `[data-testid="media-bin"][data-bin="${b}"]`).count()) await page.click(MD + `[data-testid="media-bin"][data-bin="${b}"]`); else await page.selectOption(MD + 'select[data-testid="media-lib-bin"]', b); await page.waitForTimeout(250) }
    await bin('kept')
    const keptShown = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.id), MD)
    await toFiles(); await libSetTypes(page, ['audio'], MD); await page.waitForTimeout(150)
    await page.click(MD + `[data-testid="media-file-tile"][data-id="${RAIN}"]`); await page.keyboard.press('x'); await page.waitForTimeout(250)
    const afterX = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.id), MD)
    await bin('rejected')
    const rejShown = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.id + ':' + t.dataset.rejected), MD)
    PL.step(JSON.stringify(keptShown) === JSON.stringify([RAIN]) && !afterX.includes(RAIN) && JSON.stringify(rejShown) === JSON.stringify([RAIN + ':true']),
      `MSND ${W}: "Kept" shows the kept sound; X rejects it (hidden), "Rejected" brings it back ${JSON.stringify({ keptShown, afterX: afterX.length, rejShown })}`)
    await PL.shot('msnd-marks-' + W)
    // --- 7. A generated sound in Results: kind audio like a take, its waveform, the Sound chip, kind sent to /media/feed. ---
    await bin('all')
    // One state with the column (board E3-A): Type All shows the generated sound among the results.
    await libSetTypes(page, ['image', 'video', 'audio'], MD); await page.waitForTimeout(400)
    await page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${SOUND_TAKE}"]`, { timeout: 4000 }).catch(() => {})
    await page.waitForTimeout(400)
    const gen = await page.evaluate(([s, id]) => { const t = document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); if (!t) return null; const cv = t.querySelector('[data-testid="media-sound-wave"] svg')
      // Board E3-A (lane w4-library): the Sound type toggle of the library (was the Sound facet chip with a count).
      const chip = { textContent: 'Sound' } // read below through View options at 496
      return { kind: t.dataset.kind, wave: Boolean(cv), badge: (t.querySelector('[data-testid="media-tile-duration"]') || {}).textContent, sub: (t.querySelector('[data-testid="media-tile-sub"]') || {}).textContent, chip: chip ? chip.textContent : null, drag: t.draggable } }, [MD, SOUND_TAKE])
    if (gen) gen.chip = ((await typeOpts()).find(o => o.startsWith('audio:')) || '').slice(6) || null
    const genPeaks = await page.evaluate(id => window.__ms.peaks.filter(b => b.studio_job_id === id).map(b => b.owner_scope), SOUND_TAKE)
    if (gen && gen.chip) { await libSetTypes(page, ['audio'], MD); await page.waitForTimeout(400) }
    const feedKind = await page.evaluate(() => (window.__fake.lastFeedBody || {}).kind)
    const onlySound = await page.evaluate(([s, id]) => Boolean(document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`)) && [...document.querySelectorAll(s + '[data-testid="media-tile"]')].every(t => t.dataset.kind === 'audio'), [MD, SOUND_TAKE])
    await libSetTypes(page, ['image', 'video', 'audio'], MD)
    PL.step(gen && gen.kind === 'audio' && gen.wave && gen.badge === '0:03' && gen.sub === 'Sound · Generated' /* w36-media: m:ss badge; line 2 "Sound · source" */ && gen.chip === 'Sound' && feedKind === 'audio' && onlySound && gen.drag && genPeaks.length === 1 && genPeaks[0] === 'film_owner:scratch',
      `MSND ${W}: a finished generated sound shows in Results like a take (kind audio, waveform by its id, length; the Sound type alone asks the feed for kind audio and shows only sound; drags like a take) ${JSON.stringify({ gen, genPeaks, feedKind, onlySound })}`)
    // --- 8. Light theme: the same tiles, the waveform in the light theme's own ink, readable. ---
    await toFiles()
    await theme(LIGHT); await page.waitForTimeout(300)
    const lt = await tileFacts(DOOR)
    Object.assign(lt || {}, await pixels(lt))
    const lcr = lt ? contrast(lt.want, lt.bgPx) : 0
    PL.step(lt && lt.ink > 100 && lt.fill && lt.fill.slice(0, 3).every((v, i) => Math.abs(v - lt.wantInk[i]) <= 1) && lt.bgPx.every(v => v > 200) && lcr >= 3,
      `MSND ${W} light: the waveform follows the light theme by itself: ${lt && lt.ink} px read ${JSON.stringify(lt && lt.mean)} on a light ${JSON.stringify(lt && lt.bgPx)}, contrast ${lcr}:1 >= 3:1`)
    await PL.shot('msnd-light-' + W)
    await theme('')
  }
  PL.frame = null

  // --- 9. Record (MSND_REAL=<bridge.json>, not part of the gate: it needs ffmpeg and a real backend). A real
  // wav in an approved folder of a real project: the page's /media/list, /media/peaks, /media/marks/* and
  // /projects/timeline/* calls go to the REAL routes (scratch bridge = the agent tools' in-process dispatch,
  // other routes through the same router). It appears in Media as a sound tile with its real waveform, goes
  // onto A2 as Music through "Add to cut as", and the Timeline draws its waveform there. ---
  if (process.env.MSND_REAL) {
    const real = JSON.parse(fs.readFileSync(process.env.MSND_REAL, 'utf8'))
    const http = require('http')
    const post = (p, b, m) => new Promise((res, rej) => { const raw = JSON.stringify({ path: p, body: b, method: m || 'POST' }); const rq = http.request({ host: '127.0.0.1', port: real.port, path: '/call', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, r => { let d = ''; r.on('data', c => { d += c }); r.on('end', () => { try { res(JSON.parse(d)) } catch (e) { rej(e) } }) }); rq.on('error', rej); rq.end(raw) })
    await page.exposeFunction('__realCall', post).catch(() => {})
    const TL = '[data-slot="timeline"] '
    const PROJECT = { project_id: real.project_id, name: 'Real sound', revision: 1, approved_roots: [real.folder], shoot: { revision: 1, state: {} } }
    const REAL = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => (/^\/(media\/(list|peaks|marks\/)|projects\/timeline\/)/.test(url) ? window.__realCall(url, opts.body || {}, opts.method) : base(url, opts)) }
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [REAL] })
    await page.evaluate(([p, folder]) => { window.__pickNext = folder; window.hermesDesktop.selectPaths = async () => [window.__pickNext]; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 977 }) }, [PROJECT, real.folder])
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(800)
    await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(600)
    if (!(await page.locator(MD + '[data-testid="media-source-files"]').count())) { await page.click(MD + '[data-testid="media-add-folder"]'); await page.waitForTimeout(1500) }
    if (await page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await page.click(MD + '[data-testid="media-source-files"]').catch(() => {})
    if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
    const id = real.folder.replace(/\//g, '\\') + '\\night bed.wav'
    const sel = `[data-testid="media-file-tile"][data-kind="audio"]`
    await page.waitForSelector(MD + sel, { timeout: 30000 }).catch(() => {})
    await page.waitForSelector(MD + sel + ' [data-testid="media-sound-wave"][data-state="ready"]', { timeout: 30000 }).catch(() => {})
    const tile = await page.evaluate(([s, sel]) => { const t = document.querySelector(s + sel); if (!t) return null; const svg = t.querySelector('svg'); return { id: t.dataset.id, item: t.dataset.item, badge: (t.querySelector('[data-testid="media-file-duration"]') || {}).textContent, buckets: svg ? Number(svg.dataset.buckets) : 0, title: t.title } }, [MD, sel])
    await PL.shot('msnd-real-media-1600')
    if (tile) await page.click(MD + sel)
    await page.waitForTimeout(400)
    if (tile) await page.click(MD + '[data-testid="media-detail"] [data-testid="media-sound-add-cut"][data-role="music"]').catch(() => {})
    await page.waitForSelector(TL + '[data-testid="tl"]', { timeout: 10000 }).catch(() => {})
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.sounds || '[]').some(x => x.wave > 10) }, TL, { timeout: 30000 }).catch(() => {})
    await page.waitForTimeout(800)
    const cut = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return c ? JSON.parse(c.dataset.sounds || '[]') : null }, TL)
    const doc = await post('/projects/timeline/read', { project_ref: { project_id: real.project_id } })
    const a2 = doc && doc.state ? doc.state.timelines[0].tracks.find(t => t.id === 'A2') : null
    await PL.shot('msnd-real-timeline-1600')
    console.log('MSND real: ' + JSON.stringify({ tile, cut, a2: a2 && { role: a2.role, items: a2.items.map(i => ({ ref: i.source.ref, label: i.label, frames: i.duration_frames, at: i.record_start_frame })) } }))
    PL.step(Boolean(tile) && /^file:[0-9a-f]{64}$/.test(tile.item) && tile.badge === '0:03' /* w36-media: m:ss */ && tile.buckets === 96 && a2 && a2.role === 'music' && a2.items.length === 1 && a2.items[0].source.ref === tile.item && a2.items[0].label === 'night bed.wav' && Array.isArray(cut) && cut.some(x => x.name === 'night bed.wav' && x.wave > 10),
      `MSND real: a real wav of an approved folder appears in Media (kind audio, 3 s, 96-bucket waveform, ${tile && tile.item}), goes onto A2 as Music through "Add to cut as" (the cut holds ${a2 ? a2.items.length : 0} clip, same id) and the Timeline draws its waveform ${JSON.stringify(cut)}`)
  }
}
