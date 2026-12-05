'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section W24Media (--only W24Media), lane w24-media (CUT-180 polish, BCK-216 follow-up).
// Study a design study (Resolve: timeline symbol on the pool thumbnail, grabbed stills in the Gallery,
// not the pool; Premiere: sequence glyph, New Item > Sequence beside the items, Icon View sort by Name).
// M1 a cut tile reads as a cut: stacked edge, timeline glyph, the open cut marked "Open" (= Cut's selector), its length
//    in Cut's notation (never a sound's m:ss), the Cuts group's own "+" = Cut's New (same op, same name).
// M2 a still made into a clip (same file stem) sits under its clip: one tile per shot with Group takes on, the still
//    right after its clip with it off, Name sort pairs 01..06; the footer and Hermes' media.count agree.
// M3 width sweep 496-1920 (40 px): the column never clips a cut tile, its badges or the "+".
// The fake apply runs the REAL ops twin (timeline-fake.cjs), as W23Bins does. No fixed waits.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, fs = PL.fs
  const at = 'W24Media'
  const TL = '[data-slot="timeline"] '
  const COL = '[data-testid="media-column"] '
  const BAR = '[data-testid="frame-bar"]'
  const ROOT_DIR = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const FOLDER = 'D:/sample-film'
  const PROJECT = { project_id: 'prj_' + '24'.repeat(16), name: 'Sample film', revision: 1, approved_roots: [FOLDER], shoot: { revision: 1, state: { approvedRoots: [FOLDER] } } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT_DIR))
  // The fresh Sample film's Media as the backend lists it (sample_1.py): six clips in the project folder (/media/list,
  // modified at copy time, 01 newest-last as copied) and six imported pictures (/media/feed, label = file name, imported
  // after the clips: 01 first, so the feed's newest-first lists 06..01).
  const now = Date.now() / 1000
  const CLIPS = [1, 2, 3, 4, 5, 6].map(n => ({ path: `${FOLDER}/clips/shot-0${n}.mp4`, name: `shot-0${n}.mp4`, kind: 'video', bytes: 90000 + n, modified: now - 600 + n, duration: 4, fps: 24, frame_count: 96, stream_count: 1 }))
  const PAD = { path: `${FOLDER}/sound/harbour-pad.mp3`, name: 'harbour-pad.mp3', kind: 'audio', bytes: 400000, modified: now - 590, duration: 24, sample_rate: 44100, channels: 2 }
  const STILLS = [1, 2, 3, 4, 5, 6].map(n => ({ kind: 'image', module: 'image', item_id: 'imgjob_' + String(n).repeat(32), label: `shot-0${n}.png`, prompt: `shot-0${n}.png`, render_spec: null, width: 1280, height: 720,
    target_id: 'filmsuite-import-v1', finished_at: now - 300 + n, kept: false, kept_name: null, kept_at: null }))
  const SEED = ([files, stills, folder]) => {
    window.__fake.mediaFiles = { [folder]: files }
    window.__fake.feedOnly = stills
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}, T = window.__tl
      if (url === '/media/thumb' && String(b.path || '').startsWith(folder + '/')) {
        if (/\.mp3$/i.test(b.path)) { const e = new Error('404: {"error":"thumbnail unavailable"}'); e.statusCode = 404; throw e }
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#357'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      // The Sample film's feed: its imported pictures only (newest first, the backend's order), with bin counts.
      if (url === '/media/feed' && !b.mark) {
        const items = [...window.__fake.feedOnly].sort((x, y) => y.finished_at - x.finished_at)
        return { schema: 'studio.media-feed/1', owner_scope: b.owner_scope, items: items.slice(0, b.limit || 500), sources: { image: 'ok', shoot: 'ok' },
          bin_counts: { all: items.length, kept: 0, imported: items.length, rejected: 0, running: 0, failed: 0 } }
      }
      if (T && url === '/projects/timeline/read') {
        if (b.detail === 'cuts') return { detail: 'cuts', exists: true, revision: T.revision, active: T.state.active, cuts: window.__tlOps.cutsList(T.state) }
        return { exists: true, revision: T.revision, updated_at: '2026-11-07T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
      }
      if (T && url === '/projects/timeline/apply') {
        const out = window.__tlApply(T, b)
        if (!out.error && !b.dry_run) setTimeout(() => window.__emit('timeline.changed', { project_id: b.project_ref && b.project_ref.project_id, revision: T.revision }), 0)
        return out
      }
      if (T && url === '/projects/timeline/revisions') return { revisions: [] }
      if (T && url === '/projects/timeline/refs') return { refs: [], sources: [] }
      return base(url, opts)
    }
  }
  const twoCuts = () => {
    const s = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    s.timelines[0].name = 'Cut 1'
    const film = JSON.parse(JSON.stringify(s.timelines[0]))
    film.id = 'tl_2'; film.name = 'Film'; film.markers = []; film.transitions = []
    for (const t of film.tracks) { if (Array.isArray(t.items)) t.items = []; if (t.kind === 'music') t.music = null }
    s.timelines.push(film)
    return s
  }
  const boot = async (mod, width = 1600, view = null) => {
    PL.frame = null
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false }, mod).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': mod, 'filmSuite.page.jobsOpen': false, ...(view ? { 'filmSuite.mediaColumn.view': view } : {}) }
    await PL.install('full', { before: [INJECT, seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([[...CLIPS, PAD], STILLS, FOLDER])})`] })
    await page.evaluate(state => { window.__tl = { revision: 1, state, sources: [], kept: {}, applied: [], resolve: {} } }, twoCuts())
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
  }
  const go = async id => {
    await page.click(`${BAR} [data-testid="frame-page-${id}"]`)
    await page.waitForFunction(i => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === i }, id, { timeout: 6000 }).catch(() => {})
  }
  const cutTiles = () => page.evaluate(c => [...document.querySelectorAll(c + '[data-testid="media-cut"]')].map(e => {
    const pile = e.querySelector('[data-testid="media-cut-pile"]'), frame = e.querySelector('.fmc-frame')
    const before = pile ? getComputedStyle(pile, '::before') : null, after = pile ? getComputedStyle(pile, '::after') : null
    const fr = frame ? frame.getBoundingClientRect() : null, pr = pile ? pile.getBoundingClientRect() : null
    const kind = e.querySelector('[data-testid="media-cut-kind"]'), kr = kind ? kind.getBoundingClientRect() : null
    return { id: e.dataset.cutId, active: e.dataset.active, current: e.getAttribute('aria-current'), open: (e.querySelector('[data-testid="media-cut-open"]') || {}).textContent || '',
      len: (e.querySelector('[data-testid="media-cut-length"]') || {}).textContent || '', frames: Number(e.dataset.frames),
      // The stack: two cards peek above the poster, the poster keeps the grid's full width (= a clip tile's width).
      edge: Boolean(before && after && before.content !== 'none' && after.content !== 'none' && before.boxShadow !== 'none' && pr && fr && fr.top - pr.top >= 4 && Math.abs(pr.width - fr.width) < 0.5),
      frameW: fr ? Math.round(fr.width) : 0,
      kindCorner: kr && fr ? { right: Math.round(fr.right - kr.right), top: Math.round(kr.top - fr.top) } : null }
  }), COL)
  const sounds = () => page.evaluate(c => [...document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="audio"] [data-testid="media-col-duration"]')].map(e => e.textContent), COL)
  const nApplied = () => page.evaluate(() => window.__tl.applied.length)
  const lastOps = n => page.evaluate(k => window.__tl.applied.slice(k).map(a => a.ops), n)

  // ===== M1: cut tiles read as cuts =====
  await boot('timeline')
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"], ' + TL + '[data-testid="tl"][data-state="empty"]', { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 2 && document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="audio"]').length === 1, COL, { timeout: 9000 }).catch(() => {})
  const t1 = await cutTiles()
  const snd = await sounds()
  // The selector's value is the cut Cut shows: the one tile marked Open is that cut.
  const shown = await page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model ? f.__timelineEngine.model.id : null }, TL)
  const lenRe = /^(\d+ min \d\d s \d\d f|\d+ s \d\d f)$/
  const clipW = await page.evaluate(c => { const f = document.querySelector(c + '[data-testid="media-col-item"] .fmc-frame'); return f ? Math.round(f.getBoundingClientRect().width) : -1 }, COL)
  PL.step(t1.length === 2 && t1.every(t => t.edge && t.frameW === clipW) && t1.every(t => t.kindCorner && t.kindCorner.right <= 4 && t.kindCorner.top <= 4),
    `${at} M1a CUT-180: every cut tile is a stack (two cards above a full-width poster, ${clipW} px like a clip) with the timeline glyph in the top-right corner ${JSON.stringify(t1)}`)
  PL.step(t1.filter(t => t.open === 'Open').length === 1 && t1.find(t => t.open === 'Open').id === shown && t1.find(t => t.id === shown).current === 'true' && t1.filter(t => t.id !== shown).every(t => !t.open && t.current !== 'true'),
    `${at} M1b CUT-180: exactly the cut Cut shows (${shown}) is marked Open (aria-current) ${JSON.stringify(t1.map(t => [t.id, t.open, t.current]))}`)
  const cutLen = t1.find(t => t.id === 'tl_1')
  const want = cutLen ? (f => { const s = Math.floor(f / 24); return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s ${String(f % 24).padStart(2, '0')} f` : `${s} s ${String(f % 24).padStart(2, '0')} f` })(cutLen.frames) : ''
  PL.step(t1.length === 2 && t1.every(t => lenRe.test(t.len)) && cutLen.len === want && snd.length === 1 && /^\d+:\d\d$/.test(snd[0]) && t1.every(t => !/^\d+:\d\d$/.test(t.len)),
    `${at} M1c CUT-180: a cut's length is written as Cut writes a length (${JSON.stringify(t1.map(t => t.len))}, want ${want}), never as the m:ss of the sound beside it (${JSON.stringify(snd)})`)
  await PL.shot('w24-media-cuts-1600')
  // M1d: the group's "+" sends Cut's New: add_timeline with the next free "Cut N" and the shown cut's rate, then Cut shows it.
  const plus = await page.evaluate(c => { const b = document.querySelector(c + '[data-testid="media-cuts"] [data-testid="media-cut-new"]'); if (!b) return null; const r = b.getBoundingClientRect(), h = b.closest('.fmc-cutsh').querySelector('.fmc-dayh').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label'), sameRow: Math.abs((r.top + r.bottom) / 2 - (h.top + h.bottom) / 2) <= 2, border: getComputedStyle(b).borderTopColor, bg: getComputedStyle(b).backgroundColor } }, COL)
  let n = await nApplied()
  if (plus) await page.click(COL + '[data-testid="media-cut-new"]')
  await page.waitForFunction(k => window.__tl.applied.length > k, n, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 3, COL, { timeout: 6000 }).catch(() => {})
  const o1 = await lastOps(n)
  const t1d = await cutTiles()
  const newId = await page.evaluate(() => window.__tl.state.active)
  PL.step(Boolean(plus) && plus.w === plus.h && plus.w >= 24 && plus.label === 'New cut' && plus.sameRow && plus.bg === 'rgba(0, 0, 0, 0)'
    && o1.length === 1 && o1[0].length === 1 && o1[0][0].op === 'add_timeline' && o1[0][0].name === 'Cut 3' && JSON.stringify(o1[0][0].rate) === '{"num":24,"den":1}'
    && t1d.length === 3 && t1d.find(t => t.id === newId && t.open === 'Open'),
    `${at} M1d CUT-180: the Cuts group's "+" (square ghost icon in the header ${JSON.stringify(plus)}) sends Cut's New (${JSON.stringify(o1)}) and the new cut is the open one ${JSON.stringify(t1d.map(t => [t.id, t.open]))}`)
  // M1e: Cut's own New sends the same op for the next cut (one verb for hand and Hermes: continuo_timeline_apply add_timeline).
  n = await nApplied()
  if (!(await page.locator(TL + '[data-testid="tl-cut"]').count())) await page.click(TL + '[data-testid="tl-cut-select"]').catch(() => {})
  await page.click(TL + '[data-testid="tl-cut-new"]').catch(() => {})
  await page.waitForFunction(k => window.__tl.applied.length > k, n, { timeout: 6000 }).catch(() => {})
  const o2 = await lastOps(n)
  await page.click(TL + '[data-testid="tl-cut-close"]').catch(() => {})
  PL.step(o2.length === 1 && o2[0][0].op === 'add_timeline' && o2[0][0].name === 'Cut 4' && JSON.stringify(Object.keys(o2[0][0]).sort()) === JSON.stringify(Object.keys(o1[0][0]).sort()),
    `${at} M1e CUT-180: Cut's New and Media's "+" send the same verb with the same fields (${JSON.stringify(o2)} vs ${JSON.stringify(o1)})`)

  // ===== M2: stills under their clip (the fresh Sample film's 6 clips + 6 imported pictures of the same shots) =====
  const colItems = () => page.evaluate(c => [...document.querySelectorAll(c + '[data-testid="media-col-item"]')].map(e => ({ id: e.dataset.jobId.split('/').pop(), kind: e.dataset.kind, stills: Number(e.dataset.stills || 0), of: e.dataset.stillOf ? e.dataset.stillOf.split('/').pop() : '', badge: (e.querySelector('[data-testid="media-col-stills"]') || {}).textContent || '', icon: Boolean(e.querySelector('[data-testid="media-col-stills"] svg')), title: e.title })), COL)
  const nameOf = id => id.startsWith('imgjob_') ? `shot-0${id[7]}.png` : id
  const foot = () => page.evaluate(c => (document.querySelector(c + '[data-testid="media-col-count"]') || {}).textContent || '', COL)
  const bridgeMedia = async () => { const s = await lastBridge(page); return s && s.media ? s.media : null }
  await go('shoot')
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="video"]').length === 6, COL, { timeout: 9000 }).catch(() => {})
  const v1 = await colItems()
  const clipsV1 = v1.filter(i => i.kind === 'video'), picsV1 = v1.filter(i => i.kind === 'image')
  PL.step(v1.length === 6 && clipsV1.length === 6 && picsV1.length === 0 && clipsV1.every(c => c.stills === 1 && c.badge === '' && c.icon && c.title.includes(c.id.replace('.mp4', '.png'))),
    `${at} M2a BCK-216: with Group takes on (the default) each shot shows once: 6 clip tiles, each carrying its still (picture glyph, no count for one; the still's name in the tooltip), no second picture tile ${JSON.stringify(v1.map(i => [i.id, i.stills, i.badge]))}`)
  const f1 = await foot(), b1 = await bridgeMedia()
  // The footer counts every item of the shown types (6 clips + 6 stills; a still under its clip still counts, as a stacked
  // take's pictures do) of everything in the bin: All media = the feed's 6 imported pictures + the folder's 7 files.
  const m = /^(\d+) of (\d+) items/.exec(f1) || /^(\d+) items/.exec(f1)
  const shownN = m ? Number(m[1]) : -1, allN = m ? Number(m[2] || m[1]) : -1
  PL.step(shownN === 12 && allN === STILLS.length + CLIPS.length + 1 && b1 && b1.count === shownN && b1.total === allN,
    `${at} M2c BCK-216: the footer counts every item ("${f1}": ${shownN} shown of ${allN} = feed ${STILLS.length} + folder ${CLIPS.length + 1}) and Hermes reads the same numbers (media.count/total ${b1 && b1.count}/${b1 && b1.total})`)
  await PL.shot('w24-media-stills-grouped-1600')
  // Group takes off: every still is its own tile again, directly after its clip.
  await page.click(COL + '[data-testid="media-col-filter"]').catch(() => {}) // w36-media GEM-217: the view options sit in the Filter menu
  await page.waitForSelector('[data-testid="media-col-view-groupTakes"], [data-testid="media-col-opt-groupTakes"]', { timeout: 3000 }).catch(() => {})
  const optSel = await page.evaluate(() => { const e = document.querySelector('[data-testid="media-col-view-groupTakes"], [data-testid="media-col-opt-groupTakes"]'); return e ? '[data-testid="' + e.dataset.testid + '"]' : null })
  if (optSel) await page.click(optSel)
  await page.keyboard.press('Escape')
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-col-item"]').length === 12, COL, { timeout: 6000 }).catch(() => {})
  const v2 = await colItems()
  const pairs = v2.every((it, i) => it.kind !== 'image' || (i > 0 && v2[i - 1].kind === 'video' && it.of === v2[i - 1].id && nameOf(it.id) === v2[i - 1].id.replace('.mp4', '.png')))
  PL.step(Boolean(optSel) && v2.length === 12 && v2.filter(i => i.kind === 'image').length === 6 && pairs,
    `${at} M2b BCK-216: Group takes off shows each still as its own tile directly after its clip ${JSON.stringify(v2.map(i => i.id.slice(0, 14)))}`)
  // Name sort (Premiere's Icon View Name): 01..06 pair up by name; Hermes sets it with media_filter sort "name" too.
  await page.click(COL + '[data-testid="media-col-filter"]').catch(() => {}) // w36-media GEM-217: the view options sit in the Filter menu
  const sortSel = await page.evaluate(() => { const e = document.querySelector('[data-testid="media-col-sort"]'); return e ? [...e.options].map(o => o.value) : null })
  await page.keyboard.press('Escape')
  const agentAck = await page.evaluate(async () => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: 'media_filter', payload: { sort: 'name' }, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const x = B.acks.find(y => y.action_id === id); if (x) return x.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  })
  await page.waitForFunction(async () => { const s = window.__fm && window.__fm.bridge.states; return s && s.length && s[s.length - 1].media && s[s.length - 1].media.sort === 'name' }, null, { timeout: 6000 }).catch(() => {})
  const v3 = await colItems(), b3 = await bridgeMedia()
  const order3 = v3.map(i => nameOf(i.id))
  const wantOrder = ['harbour-pad.mp3', ...[1, 2, 3, 4, 5, 6].flatMap(n => [`shot-0${n}.mp4`, `shot-0${n}.png`])]
  PL.step(Array.isArray(sortSel) && sortSel.includes('name') && agentAck && agentAck.ok === true && b3 && b3.sort === 'name' && JSON.stringify(order3.filter(x => x !== 'harbour-pad.mp3')) === JSON.stringify(wantOrder.slice(1)),
    `${at} M2d: sort Name (column menu ${JSON.stringify(sortSel)}, Hermes media_filter ${JSON.stringify(agentAck)}) pairs 01..06 by name ${JSON.stringify(order3)}`)
  await PL.shot('w24-media-stills-name-1600')

  // ===== M3: width sweep 496-1920 in 40 px steps (and the Hermes split tile, ~840): nothing of a cut tile or a shot tile
  // clips or overlaps, the "+" stays in the header, the page never scrolls sideways. Light and dark, Cut page. =====
  await boot('timeline', 1600)
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 2, COL, { timeout: 9000 }).catch(() => {})
  const widths = []
  for (let w = 496; w <= 1920; w += 40) widths.push(w)
  widths.push(1920, 840)
  const bad = []
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(x => innerWidth === x, w)
    // rcfix2: the shell takes the new width a frame or two after the viewport (ResizeObserver): decide docked or drawer
    // only once its classes match that width (context-shell.js: FILM_SUITE_WIDE_PX 980, MEDIA_COLUMN_DOCK_PX 1156).
    await page.waitForFunction(() => { const f = document.querySelector('.fsp'); if (!f) return true; const cs = getComputedStyle(f), w = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return f.classList.contains('is-wide') === (w >= 980) && f.classList.contains('is-drawer-col') === (w < 1156) }, null, { timeout: 5000 })
    // Below the dock width the column is a drawer: open it as the artist does (the bar's Show Media).
    if (!(await page.locator(COL + '[data-testid="media-cut"]').count())) {
      await page.waitForSelector(MC.SHOW_COL, { timeout: 4000 }).catch(() => {})
      await page.click(MC.SHOW_COL).catch(() => {})
    }
    await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 2 && document.querySelectorAll(c + '[data-testid="media-col-item"][data-stills]').length === 6, COL, { timeout: 6000 }).catch(() => {})
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => null))))
    const r = await page.evaluate(c => {
      const col = document.querySelector(c.trim()), cr = col ? col.getBoundingClientRect() : null
      const out = { cuts: document.querySelectorAll(c + '[data-testid="media-cut"]').length, stills: document.querySelectorAll(c + '[data-testid="media-col-item"][data-stills]').length, hscroll: document.documentElement.scrollWidth > innerWidth, issues: [] }
      if (!cr) { out.issues.push('no column'); return out }
      const inside = (e, box, tag, vert = false) => { const r = e.getBoundingClientRect(); if (r.width && (r.left < box.left - 0.5 || r.right > box.right + 0.5 || (vert && (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)))) out.issues.push(tag + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' in ' + Math.round(box.left) + '..' + Math.round(box.right)) }
      const plus = col.querySelector('[data-testid="media-cut-new"]')
      if (!plus) out.issues.push('no +'); else inside(plus, cr, '+')
      for (const cell of col.querySelectorAll('[data-testid="media-cut"], [data-testid="media-col-item"][data-stills]')) {
        const fr = cell.querySelector('.fmc-frame').getBoundingClientRect()
        inside(cell.querySelector('.fmc-cutpile') || cell.querySelector('.fmc-frame'), cr, 'tile')
        const badges = [...cell.querySelectorAll('.fmc-frame > .fmc-badge')]
        for (const b of badges) { inside(b, fr, 'badge ' + b.textContent, true); if (b.scrollWidth > b.clientWidth + 1) out.issues.push('badge text cut ' + b.textContent) }
        for (let i = 0; i < badges.length; i++) for (let j = i + 1; j < badges.length; j++) { const a = badges[i].getBoundingClientRect(), b = badges[j].getBoundingClientRect(); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.issues.push('overlap ' + badges[i].textContent + '/' + badges[j].textContent) }
      }
      return out
    }, COL)
    if (r.cuts !== 2 || r.stills !== 6 || r.hscroll || r.issues.length) bad.push({ w, ...r })
  }
  // The same rules at the other tile sizes (View > Tile size S and L), at both ends of the sweep.
  for (const [tile, w] of [['s', 496], ['s', 1920], ['l', 496], ['l', 1920]]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(x => innerWidth === x, w)
    await page.waitForFunction(() => { const f = document.querySelector('.fsp'); if (!f) return true; const cs = getComputedStyle(f), w = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return f.classList.contains('is-wide') === (w >= 980) && f.classList.contains('is-drawer-col') === (w < 1156) }, null, { timeout: 5000 }) // rcfix2: as in the sweep above
    if (!(await page.locator(COL + '[data-testid="media-cut"]').count())) { await page.waitForSelector(MC.SHOW_COL, { timeout: 4000 }).catch(() => {}); await page.click(MC.SHOW_COL).catch(() => {}) }
    await page.click(COL + '[data-testid="media-col-filter"]').catch(() => {}) // w36-media GEM-217: the view options sit in the Filter menu
    await page.click(`[data-testid="media-col-tile-${tile}"]`).catch(() => {})
    await page.keyboard.press('Escape')
    await page.waitForFunction(t => (document.querySelector('.fmc') || { dataset: {} }).dataset.tile === t, tile, { timeout: 4000 }).catch(() => {})
    const r = await page.evaluate(c => {
      const issues = []
      for (const cell of document.querySelectorAll(c + '[data-testid="media-cut"], ' + c + '[data-testid="media-col-item"][data-stills]')) {
        const fr = cell.querySelector('.fmc-frame').getBoundingClientRect()
        const badges = [...cell.querySelectorAll('.fmc-frame > .fmc-badge')].filter(b => getComputedStyle(b).display !== 'none')
        for (const b of badges) { const r = b.getBoundingClientRect(); if (r.left < fr.left - 0.5 || r.right > fr.right + 0.5 || r.top < fr.top - 0.5 || r.bottom > fr.bottom + 0.5) issues.push('out ' + b.textContent); if (b.scrollWidth > b.clientWidth + 1) issues.push('cut ' + b.textContent) }
        for (let i = 0; i < badges.length; i++) for (let j = i + 1; j < badges.length; j++) { const x = badges[i].getBoundingClientRect(), y = badges[j].getBoundingClientRect(); if (x.left < y.right + 2 && y.left < x.right + 2 && x.top < y.bottom && y.top < x.bottom) issues.push('overlap ' + badges[i].textContent + '/' + badges[j].textContent + ' @' + Math.round(fr.width)) }
      }
      return { tile: (document.querySelector('.fmc') || { dataset: {} }).dataset.tile, issues }
    }, COL)
    if (r.tile !== tile || r.issues.length) bad.push({ w, ...r })
  }
  PL.step(bad.length === 0, `${at} M3 sweep ${widths[0]}-1920 in 40 px steps (+1920, +840): cut tiles, their badges, the "+" and the clip+still tiles fit the column at every width (and at tile sizes S and L: badges inside the poster, 2 px apart, never cut), no page side-scroll ${JSON.stringify(bad.slice(0, 6))}`)
  await page.setViewportSize({ width: 496, height: 790 })
  await PL.shot('w24-media-cut-496')
  await page.setViewportSize({ width: 1600, height: 1000 })
}
