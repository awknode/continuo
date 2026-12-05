'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section W14Cut (run alone with --only W14Cut): lane w14-cut.
// Items (W14C_ITEMS, default all): 1 = GEM-087 draggable Cut panels (inspector + Media column, shared panes.js frame
// as Image uses it), 2 = CUT-086 the Media column on Cut counts what the cut uses, 3 = CUT-023 the head after
// "Use in cut", 4 = GEM-003/002/001 every Cut button does its own work, every disabled one names its reason.
// Fixture: checks/fixtures/timeline/sample-cut.json; the fake apply runs the REAL ops twin (timeline-fake.cjs).
// No fixed waits: every step waits for a DOM attribute, a stored value or a published state.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { mediaBin, mediaType } = require('../lib/media-filter.cjs') // w32-fix5 GEM-202: the funnel menu
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/refs') return { refs: T.refs || [] }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return T.missing ? { exists: false } : { exists: true, revision: T.revision, updated_at: '2026-11-02T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [] }
        if (url === '/projects/timeline/apply') { const out = window.__tlApply(T, body); if (out.error) (T.errors = T.errors || []).push(out.error); return out }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const KEYS = { insp: 'filmSuite.cut.inspectorWidth', media: 'filmSuite.cut.mediaWidth' }
  const boot = async (vp, { state = SAMPLE_CUT.state, keep = false, project = PROJECT } = {}) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(keep => { if (!keep) for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false }, keep)
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(map => { window.__tlMap = map }, SAMPLE_CUT.map)
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [] } }, state)
    if (project) {
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1140 }) }, project)
      await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"], ' + TL + '[data-testid="tl"][data-state="empty"]', { timeout: 8000 })
    } else await page.waitForSelector(TL + '[data-testid="tl"]', { timeout: 8000 })
  }
  const ITEMS = process.env.W14C_ITEMS || '1,2,3,4,5'
  const box = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, sel)
  const stored = () => page.evaluate(k => ({ insp: window.__storage[k.insp], media: window.__storage[k.media] }), KEYS)
  const INSP = TL + '.tlv-main > .tli'
  const COL = '[data-testid="media-column"]'
  const HI = TL + '[data-testid="tl-split-insp"]', HM = COL + ' [data-testid="media-col-split"]'
  const widthIs = (sel, w) => page.waitForFunction(([s, w]) => { const e = document.querySelector(s); return e && Math.round(e.getBoundingClientRect().width) === w }, [sel, w], { timeout: 3000 }).catch(() => {})
  const drag = async (sel, dx) => {
    const b = await box(sel); if (!b) return
    await page.mouse.move(b.x + b.w / 2, b.y + 200); await page.mouse.down()
    await page.mouse.move(b.x + b.w / 2 + dx / 2, b.y + 200); await page.mouse.move(b.x + b.w / 2 + dx, b.y + 200); await page.mouse.up()
  }

  // ---- Item 1 (GEM-087): the Cut's inspector and Media column resize like Image's panes (panes.js) ----
  if (ITEMS.includes('1')) {
    await boot({ width: 1600, height: 1000 })
    await page.waitForSelector(COL, { timeout: 4000 }).catch(() => {})
    const h0 = await page.evaluate(([hi, hm]) => [hi, hm].map(s => { const e = document.querySelector(s); return e ? { title: e.title, role: e.getAttribute('role'), min: e.getAttribute('aria-valuemin'), max: e.getAttribute('aria-valuemax'), now: e.getAttribute('aria-valuenow') } : null }), [HI, HM])
    const i0 = await box(INSP), c0 = await box(COL)
    PL.step(h0[0] && h0[1] && h0[0].role === 'separator' && h0[0].title === 'Inspector width · Reset (double-click)' && h0[1].title === 'Media width · Reset (double-click)' && h0[0].min === '220' && h0[1].min === '200' && i0 && Math.round(i0.w) === 272 && c0 && Math.round(c0.w) === 256,
      `W14C 1 1600: Cut has a drag handle on the inspector and on the Media column (handles ${JSON.stringify(h0)}, inspector ${i0 && Math.round(i0.w)}, column ${c0 && Math.round(c0.w)})`)
    // Drag the inspector edge 100 px left: 372 px, stored under its own key; the handle sits on the inspector's edge.
    await drag(HI, -100); await widthIs(INSP, 372)
    const i1 = await box(INSP), hb = await box(HI), s1 = await stored()
    PL.step(i1 && Math.round(i1.w) === 372 && s1.insp === 372 && hb && Math.abs(hb.x + hb.w / 2 - i1.x) <= 1,
      `W14C 1 1600: dragging the inspector edge 100 px left makes it 372 px and stores it (width ${i1 && i1.w}, stored ${JSON.stringify(s1)}, handle mid ${hb && hb.x + hb.w / 2} vs edge ${i1 && i1.x})`)
    // Far left: the inspector stops at the shared max (520) or where the work would drop under 40 % of the page.
    await drag(HI, -900)
    await page.waitForFunction(s => { const e = document.querySelector(s); return e && Number(e.getAttribute('aria-valuenow')) === Number(e.getAttribute('aria-valuemax')) }, HI, { timeout: 3000 }).catch(() => {})
    const lim = await page.evaluate(([i, c]) => { const row = document.querySelector('[data-testid="film-suite-row"]').getBoundingClientRect(), ins = document.querySelector(i).getBoundingClientRect(), col = document.querySelector(c).getBoundingClientRect(); return { row: row.width, insp: ins.width, work: row.width - ins.width - col.width } }, [INSP, COL])
    PL.step(lim.insp <= 520 && lim.insp >= 220 && lim.work >= 0.4 * lim.row - 1,
      `W14C 1 1600: the inspector stops inside the shared limits and the work keeps >= 40 % of the page (${JSON.stringify(lim)})`)
    // Double-click resets to the default; the stored key is cleared.
    await page.dblclick(HI); await widthIs(INSP, 272)
    const i2 = await box(INSP), s2 = await stored()
    PL.step(i2 && Math.round(i2.w) === 272 && s2.insp == null, `W14C 1 1600: double-click restores 272 px and clears the key (width ${i2 && i2.w}, stored ${JSON.stringify(s2)})`)
    // Keys: ArrowLeft grows the right-hand inspector 8 px, Shift+ArrowLeft 32 px.
    await page.focus(HI); await page.keyboard.press('ArrowLeft'); await widthIs(INSP, 280)
    await page.keyboard.press('Shift+ArrowLeft'); await widthIs(INSP, 312)
    const i3 = await box(INSP)
    PL.step(i3 && Math.round(i3.w) === 312, `W14C 1 1600: ArrowLeft + Shift+ArrowLeft on the handle: 272 → 280 → 312 (${i3 && i3.w})`)
    // The Media column: drag its right edge 64 px right: 320 px, stored per page.
    await drag(HM, 64); await widthIs(COL, 320)
    const c1 = await box(COL), s3 = await stored()
    PL.step(c1 && Math.round(c1.w) === 320 && s3.media === 320, `W14C 1 1600: dragging the Media column edge 64 px right makes it 320 px and stores it (${c1 && c1.w}, ${JSON.stringify(s3)})`)
    await PL.shot('w14-cut-panels-dragged-1600')
    // Page switch: Image and back, both widths stay.
    await page.click('[data-testid="frame-page-image"]')
    await page.waitForSelector('[data-slot="timeline"][hidden]', { state: 'attached', timeout: 4000 }).catch(() => {})
    await page.click('[data-testid="frame-page-timeline"]').catch(() => {})
    await page.waitForSelector('[data-slot="timeline"]:not([hidden])', { timeout: 4000 }).catch(() => {})
    await widthIs(INSP, 312); await widthIs(COL, 320)
    const a = await box(INSP), b = await box(COL)
    PL.step(a && Math.round(a.w) === 312 && b && Math.round(b.w) === 320, `W14C 1 1600: after Image and back the widths stay (inspector ${a && a.w}, column ${b && b.w})`)
    // Reload (a new install of the page with the same storage): both widths stay.
    await boot({ width: 1600, height: 1000 }, { keep: true })
    await widthIs(INSP, 312); await widthIs(COL, 320)
    const a2 = await box(INSP), b2 = await box(COL)
    PL.step(a2 && Math.round(a2.w) === 312 && b2 && Math.round(b2.w) === 320, `W14C 1 1600: after a reload the widths stay (inspector ${a2 && a2.w}, column ${b2 && b2.w})`)
    // Narrow: no handle (the inspector is over the tracks below 900 px of Cut, the column is a drawer).
    for (const vp of [{ width: 860, height: 900 }, { width: 496, height: 790 }]) {
      await boot(vp, { keep: true })
      const n = await page.evaluate(([hi, hm]) => document.querySelectorAll(hi + ',' + hm).length, [HI, HM])
      PL.step(n === 0, `W14C 1 ${vp.width}: no resize handle while the page is narrow (${n})`)
    }
  }

  // ---- Item 2 (CUT-086): the Media column on Cut lists and counts what the cut uses (Harbour Demo shape: 17 clips,
  // 6 pictures, 1 song in the project's folders; the cut uses 7 of the clips as file:<sha256> and 5 takes). ----
  if (ITEMS.includes('2')) {
    const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const ROOTD = 'D:/harbour-demo'
    const HP = { project_id: 'prj_' + 'b7'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOTD, ROOTD + '/sound'], shoot: { revision: 1, state: { approvedRoots: [ROOTD, ROOTD + '/sound'] } } }
    const now = Date.now() / 1000
    const FILES = []
    for (let i = 0; i < 6; i++) FILES.push({ path: `${ROOTD}/pictures/still ${i + 1}.png`, name: `still ${i + 1}.png`, kind: 'image', bytes: 600000 + i, modified: now - 3600 - i * 60 })
    for (let i = 0; i < 17; i++) FILES.push({ path: `${ROOTD}/clips/frames_${String(i + 1).padStart(5, '0')}.mp4`, name: `frames_${String(i + 1).padStart(5, '0')}.mp4`, kind: 'video', bytes: 3000000 + i, modified: now - 7200 - i * 60, duration: 4.5, fps: 24, frame_count: 107 })
    FILES.push({ path: `${ROOTD}/sound/song-a.mp3`, name: 'song-a.mp3', kind: 'audio', bytes: 4000000, modified: now - 10800, duration: 182 })
    // The cut: 7 folder clips (file refs) then 5 takes on V1, as the Harbour Demo's timeline.json.
    const CUTSTATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    const v1 = CUTSTATE.timelines[0].tracks[0]
    const sha = i => (i + 1).toString(16).repeat(64).slice(0, 64)
    const SOURCES = []
    v1.items = v1.items.slice(0, 12).map((it, i) => {
      if (i >= 7) return it
      const ref = 'file:' + sha(i), p = FILES[6 + i].path
      SOURCES.push({ ref, kind: 'media', status: 'online', reason: null, source_rate: { num: 24, den: 1 }, media_info: { frames: 107, width: 1280, height: 720, has_audio: false }, footage: { name: FILES[6 + i].name, codec: 'h264', vfr: false }, stream_url: 'hermes-media://stream/' + encodeURIComponent(p) })
      return { ...it, source: { kind: 'media', ref }, label: FILES[6 + i].name }
    })
    const takeRefs = v1.items.slice(7).map(it => it.source.ref)
    for (const ref of takeRefs) SOURCES.push({ ref, kind: 'take', status: 'online', reason: null, source_rate: { num: 24, den: 1 }, media_info: { frames: 120, width: 1280, height: 720, has_audio: false }, stream_url: 'hermes-media://stream/' + encodeURIComponent('D:/takes/' + ref.slice(7, 15) + '.mp4') })
    CUTSTATE.timelines[0].tracks = CUTSTATE.timelines[0].tracks.filter(t => t.id !== 'V2')
    const REFS = [...new Set(CUTSTATE.timelines[0].tracks.flatMap(t => (t.items || []).filter(i => i.type === 'clip').map(i => i.source.ref)))].map(ref => ({ ref }))
    const SEED = ([files, sources, refs]) => {
      window.__fake.mediaFiles = { 'D:/harbour-demo': files, 'D:/harbour-demo/sound': [] }
      window.__w14Sources = sources
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/projects/timeline/refs') { (window.__w14RefCalls = window.__w14RefCalls || []).push(b); return { revision: 1, refs, ...(b.resolve ? { sources } : {}) } }
        if (url === '/media/thumb') { const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#357'; g.fillRect(0, 0, 64, 40); return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 } }
        return base(url, opts)
      }
    }
    for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
      const W = vp.width
      PL.frame = W === 496 ? { w: 496, h: vp.height } : null
      await page.setViewportSize(W === 496 ? { width: 496 + 960, height: vp.height } : vp)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'timeline', 'filmSuite.page.jobsOpen': false }
      await PL.install('full', { before: [INJECT, FAKE, seedScript(frameData({ views: scriptViews(HP.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, SOURCES, REFS])})`] })
      await page.evaluate(([state, sources]) => { window.__tl = { calls: [], revision: 1, state, sources, kept: {}, applied: [] } }, [CUTSTATE, SOURCES])
      await page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
        window.__pickList = ['D:/harbour-demo']; window.hermesDesktop.selectPaths = async () => ['D:/harbour-demo']
        window.__changeShootContext('open-project')
      }, HP)
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      await chooser.waitFor({ timeout: 8000 })
      await chooser.click()
      await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 })
      await page.click('[data-testid="frame-bar"] [data-testid="frame-page-timeline"]').catch(() => {})
      await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
      if (W === 496) {
        await page.click('[data-testid="frame-bar"] ' + MC.SHOW_COL).catch(() => {})
      }
      await page.waitForFunction(c => { const e = document.querySelector(c); return e && e.querySelectorAll('[data-testid="media-col-item"][data-in-cut="true"]').length >= 7 }, COL, { timeout: 8000 }).catch(() => {})
      const got = await page.evaluate(c => {
        const col = document.querySelector(c); if (!col) return null
        const items = [...col.querySelectorAll('[data-testid="media-col-item"]')]
        // Changed by w32-fix5 GEM-202: the In the cut count the funnel's Show entry prints (the column's data-bin-counts).
        const cutN = ((col.dataset.binCounts || '').split(',').find(x => x.startsWith('cut:')) || '').split(':')[1]
        const cutOpt = cutN !== undefined && cutN !== '' ? { textContent: `In the cut ${cutN}` } : null
        return { page: col.dataset.page, items: items.length, inCut: items.filter(e => e.dataset.inCut === 'true').length, takesInCut: items.filter(e => e.dataset.inCut === 'true' && /^studio:/.test(e.dataset.jobId || '')).length,
          count: (col.querySelector('[data-testid="media-col-count"]') || {}).textContent || '', cutBin: cutOpt ? cutOpt.textContent : null }
      }, COL)
      const s = await lastBridge(page)
      const media = s && s.media ? s.media : null
      PL.step(got && got.page === 'timeline' && got.inCut === 12 && got.takesInCut === 5 && got.items >= 29 && got.count.split(' · ')[0] === `${got.items} items` && !/0 of 0/.test(got.count) && got.cutBin === 'In the cut 12' && media && media.count === got.items && media.total === got.items,
        `W14C 2 ${W}: the Media column on Cut lists the 12 sources the cut uses (7 folder clips + 5 takes) and counts them with the 24 folder files and the results (the count is the list): ${JSON.stringify(got)}, Hermes reads ${JSON.stringify(media && { count: media.count, total: media.total })}`)
      // The bin "In the cut" lists exactly what the cut uses, and the footer says so.
      await mediaBin(page, 'cut', COL + ' ').catch(() => {})
      await page.waitForFunction(c => { const e = document.querySelector(c); return e && e.dataset.bin === 'cut' }, COL, { timeout: 3000 }).catch(() => {})
      const inBin = await page.evaluate(c => { const col = document.querySelector(c); return col ? { items: col.querySelectorAll('[data-testid="media-col-item"]').length, count: (col.querySelector('[data-testid="media-col-count"]') || {}).textContent || '' } : null }, COL)
      PL.step(inBin && inBin.items === 12 && inBin.count === '12 items', `W14C 2 ${W}: bin "In the cut": 12 tiles, footer "12 items" (${JSON.stringify(inBin)})`)
      await PL.shot(`w14-cut-media-column-${W}`)
    }
  }

  // ---- Item 3 (CUT-023): after "Use in Cut" from Audio the head shows the song's length and 1 clip; the viewer is a
  // black picture with no sentence. Audio's file path writes through the Cut's audio/add route (fake: the state as the
  // route leaves it) while Cut is hidden, then shows Cut. ----
  if (ITEMS.includes('3')) {
    const EMPTYCUT = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    EMPTYCUT.timelines[0].tracks = EMPTYCUT.timelines[0].tracks.map(t => t.kind === 'music' ? { ...t, music: null } : { ...t, items: [] })
    EMPTYCUT.timelines[0].markers = []; EMPTYCUT.timelines[0].transitions = []
    const SONG = 'file:' + 'c'.repeat(64)
    const WITHSONG = JSON.parse(JSON.stringify(EMPTYCUT))
    WITHSONG.timelines[0].tracks.push({ id: 'A3', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a1', type: 'clip', duration_frames: 4573,
      source: { kind: 'media', ref: SONG }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 4573, sample_rate: 48000, channels: 2 }, record_start_frame: 0, gain_db: 0,
      fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'song-a.mp3', note: '' }] })
    for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
      const W = vp.width
      await boot(vp, { state: EMPTYCUT })
      const before = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-length"]') || {}).textContent || '', TL)
      // Audio: the song goes to the Cut (the route writes; no event reaches the hidden page), then the Cut page shows.
      await page.click('[data-testid="frame-page-music"]')
      await page.waitForSelector('[data-slot="timeline"][hidden]', { state: 'attached', timeout: 4000 }).catch(() => {})
      await page.evaluate(st => { const T = window.__tl; T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = st; T.by = 'artist'; T.label = 'Add song-a.mp3' }, WITHSONG)
      await page.click('[data-testid="frame-page-timeline"]')
      await page.waitForFunction(s => /^Length 3 min 10 s 13 f$/.test((document.querySelector(s + '[data-testid="tl-length"]') || {}).textContent || ''), TL, { timeout: 3000 }).catch(() => {})
      const got = await page.evaluate(s => {
        const q = x => document.querySelector(s + x)
        const mon = q('[data-testid="tl-monitor"]')
        return { length: (q('[data-testid="tl-length"]') || {}).textContent || '', info: (q('[data-testid="tl-viewer-info"]') || {}).textContent || '',
          sentence: Boolean(q('[data-testid="tl-monitor-nothing"]')) || /No clip at the playhead/.test(mon ? mon.textContent : ''), nothing: mon ? mon.dataset.nothing || '' : null, tc: (q('[data-testid="tl-tc"]') || {}).textContent || '' }
      }, TL)
      // Design change w35-ui GEM-225 (not a weakened check): the viewer tab bar names no count; the Inspector head does (W17Pcut).
      PL.step(got.length === 'Length 3 min 10 s 13 f' && got.info === '' && !got.sentence && got.nothing === '1' && /^01:00:00:00/.test(got.tc),
        `W14C 3 ${W}: after Use in Cut the head shows the song's length and 1 clip, the viewer is black with the timecode and no sentence (before ${JSON.stringify(before)}, after ${JSON.stringify(got)})`)
      await PL.shot(`w14-cut-head-after-use-in-cut-${W}`)
    }
  }

  // ---- Item 4 (GEM-003 / GEM-002 / GEM-001): every Cut button does its own work, every disabled one names its reason,
  // no status prose. A DOM scan over the Cut slot (no project, empty cut, with clips; 1600 and 496); then the two empty
  // actions are clicked: each acts on Cut itself (the Media column opens in Cut, the folder picker opens in place). ----
  if (ITEMS.includes('4')) {
    const PROSE = ['No clip at the playhead', 'No project open', 'No jobs yet', 'Checking…', 'Reading the timeline…', 'Write a prompt', 'Nothing here yet', 'Add a picture to start']
    const NAV = ['tl-cut-open', 'tl-deliver-open']
    const scan = () => page.evaluate(([s, prose, nav]) => {
      const root = document.querySelector(s + '[data-testid="tl"]'); if (!root) return null
      const vis = e => e.getClientRects().length > 0
      const ctl = [...root.querySelectorAll('button, select, input, [role="button"], [role="menuitem"], [role="tab"]')].filter(vis)
      const dis = ctl.filter(e => e.disabled || e.getAttribute('aria-disabled') === 'true')
      const noWhy = dis.filter(e => !(e.title || '').trim()).map(e => e.dataset.testid || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30))
      const texts = [...root.querySelectorAll('*')].filter(vis).flatMap(e => [[...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''), e.title || '', e.getAttribute('aria-label') || '', e.getAttribute('placeholder') || ''])
      const hits = prose.filter(p => texts.some(t => t.includes(p)))
      const navHits = nav.filter(id => root.querySelector(`[data-testid="${id}"]`))
      return { state: root.dataset.state, controls: ctl.length, disabled: dis.length, noWhy, prose: hits, nav: navHits }
    }, [TL, PROSE, NAV])
    const EMPTYCUT = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    EMPTYCUT.timelines[0].tracks = EMPTYCUT.timelines[0].tracks.map(t => t.kind === 'music' ? { ...t, music: null } : { ...t, items: [] })
    EMPTYCUT.timelines[0].markers = []; EMPTYCUT.timelines[0].transitions = []
    const out = {}
    for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
      const W = vp.width
      for (const [what, opts] of [['no-project', { project: null }], ['empty', { state: EMPTYCUT }], ['clips', {}]]) {
        await boot(vp, opts)
        if (what === 'no-project') await page.waitForSelector(TL + '[data-testid="tl"][data-state="no-project"]', { timeout: 4000 }).catch(() => {})
        const r = await scan()
        out[`${what}-${W}`] = r
        PL.step(r && r.noWhy.length === 0 && r.prose.length === 0 && r.nav.length === 0,
          `W14C 4 ${W} ${what}: Cut has 0 disabled controls without a reason title, 0 status sentences, 0 page buttons (${JSON.stringify(r)})`)
        if (what === 'no-project') {
          // "Open project…" opens the project folder picker in place; the page stays Cut.
          await page.evaluate(() => { window.__w14Picks = 0; window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => { window.__w14Picks += 1; return [] } }) })
          const btn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-empty-action"]'); return b ? b.textContent : null }, TL)
          await page.click(TL + '[data-testid="tl-empty-action"]').catch(() => {})
          await page.waitForFunction(() => window.__w14Picks > 0, null, { timeout: 3000 }).catch(() => {})
          const after = await page.evaluate(() => ({ picks: window.__w14Picks, page: document.querySelector('[data-testid="film-suite-page"]').dataset.page }))
          PL.step(btn === 'Open project…' && after.picks === 1 && after.page === 'timeline', `W14C 4 ${W}: "${btn}" on the empty Cut opens the project folder picker in place, the page stays Cut (${JSON.stringify(after)})`)
          await PL.shot(`w14-cut-no-project-${W}`)
        }
        if (what === 'empty') {
          // The empty cut: with the Media column hidden, "Add takes…" shows it IN Cut (never the Media page); with the
          // column shown there is no button (the column is the place to take from).
          const col0 = await page.evaluate(([s, c]) => ({ btn: (document.querySelector(s + '[data-testid="tl-empty-action"]') || {}).textContent || null, col: Boolean(document.querySelector(c)) && document.querySelector(c).getClientRects().length > 0 }), [TL, COL])
          if (col0.col) {
            PL.step(col0.btn === null, `W14C 4 ${W}: the Media column is shown beside the empty cut, so V1 carries no button (${JSON.stringify(col0)})`)
            await page.click(MC.HIDE_COL).catch(() => {})
            await page.waitForFunction(s => document.querySelector(s + '[data-testid="tl-empty-action"]'), TL, { timeout: 3000 }).catch(() => {})
          }
          const btn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-empty-action"]'); return b ? { text: b.textContent, primary: b.classList.contains('fw-btn-primary'), title: b.title } : null }, TL)
          await page.click(TL + '[data-testid="tl-empty-action"]').catch(() => {})
          await page.waitForFunction(c => { const e = document.querySelector(c); return e && e.getClientRects().length > 0 }, COL, { timeout: 3000 }).catch(() => {})
          const after = await page.evaluate(([c]) => { const p = document.querySelector('[data-testid="film-suite-page"]'), e = document.querySelector(c); return { page: p.dataset.page, screen: p.dataset.screen, column: Boolean(e && e.getClientRects().length), colPage: e ? e.dataset.page : null } }, [COL])
          PL.step(btn && btn.text === 'Add takes…' && btn.primary && /Media column/.test(btn.title) && after.page === 'timeline' && after.screen === 'module' && after.column && after.colPage === 'timeline',
            `W14C 4 ${W}: "Add takes…" opens the Media column in Cut, never the Media page (button ${JSON.stringify(btn)}, after ${JSON.stringify(after)})`)
          await PL.shot(`w14-cut-empty-add-${W}`)
        }
      }
    }
    fs.writeFileSync(path.join(PL.scratch || process.env.TMPDIR || '.', 'w14-cut-dom-scan.json'), JSON.stringify(out, null, 1))
  }

  // ---- Width sweep (brief 4a.6): Cut with clips, 496–1920 px in 40 px steps plus the artist's split width (~840 px):
  // no horizontal page scroll, the panels and their handles inside the page row, the tracks never under the docked inspector. ----
  if (ITEMS.includes('5')) {
    const widths = []
    for (let w = 496; w <= 1920; w += 40) widths.push(w)
    widths.push(840)
    await boot({ width: 1600, height: 1000 })
    for (const W of widths) {
      await page.setViewportSize({ width: W, height: 900 })
      await page.waitForFunction(w => innerWidth === w, W, { timeout: 3000 }).catch(() => {})
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const g = await page.evaluate(([s, c]) => {
        const row = document.querySelector('[data-testid="film-suite-row"]'), rr = row.getBoundingClientRect()
        const R = e => e && e.getClientRects().length ? e.getBoundingClientRect() : null
        const insp = R(document.querySelector(s + '.tlv-main > .tli')), col = R(document.querySelector(c)), lanes = R(document.querySelector(s + '[data-testid="tl-lanes"]'))
        const hs = [...document.querySelectorAll(s + '[data-testid="tl-split-insp"], [data-testid="media-col-split"]')].map(R).filter(Boolean)
        const docked = Boolean(document.querySelector(c + '.is-docked'))
        return { scroll: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth, row: Math.round(rr.width),
          inside: [insp, docked ? col : null, ...hs].filter(Boolean).every(b => b.left >= rr.left - 5 && b.right <= rr.right + 5),
          overlap: Boolean(insp && lanes && lanes.right > insp.left + 1), handles: hs.length }
      }, [TL, COL])
      PL.step(!g.scroll && g.inside && !g.overlap, `W14C 5 ${W}: Cut fits the page (no page scroll ${!g.scroll}, panels + handles inside ${g.inside}, tracks never under the docked inspector ${!g.overlap}, handles ${g.handles})`)
    }
  }
}
