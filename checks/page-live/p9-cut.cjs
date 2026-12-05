'use strict'
// Continuo page-live section P9Cut (lane p9-cut; run alone with --only P9Cut). Fixture checks/fixtures/timeline/sample-cut.json,
// reshaped per case; the fake apply runs the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, published
// state, canvas pixels, finished animations), never fixed waits. Items (P9_CUT_ITEMS, default all):
//   1 CUT-112 / CUT-103 (charter cut 14): at the fit zoom of a cut with narrow tiles (the artist's: 12 clips, ~20-90 px),
//     every V1 tile with a poster shows a body-high picture: measured down a pixel column of the canvas, the picture's
//     height = the clip body's height (+-1 px) at any tile width; offline tiles keep their neutral tile (no picture);
//     840 and 1600, dark and light
//   2 CUT-105 (maintainer review): with a block item in the check (one offline picture clip in range) Add to render queue is
//     disabled, visibly (label/fill contrast measured below the enabled button's), its tooltip names action + reason
//     ("Add to render queue: 1 picture clip offline"), Ctrl+Enter adds nothing; 840 and 1600, dark and light
//   3 PRJ-017: while the check has not answered, Writes shows no file name (never the old "Cut-1…" name; the line keeps
//     its height), then the project rule's name; a name the artist types shows at once, check pending or not
//   4 CUT-106 / CUT-107: every check row aligns the same way (mark top-aligned to the text's first line, every action on
//     its own line under its text, starting at the text's left edge: Locate… and Range: picture alike); Writes keeps the tail of
//     its names visible (middle cut: the package stamp reads whole), the full name in the tooltip; 1600, dark and light
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P9Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P9_CUT_ITEMS || '1,2,3,4').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const OFFLINE_ID = 'c_10'
  const sourcesOf = (state, offline = true) => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => offline && i.id === OFFLINE_ID
    ? { ref: i.source.ref, status: 'offline', reason: 'missing file' }
    : { ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') })
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/export/check') {
          ;(T.checks = T.checks || []).push(body)
          // The backend's answer for the cut: an offline picture clip inside the range blocks (export_check.py).
          const gone = (T.offline || []).filter(id => { if (!body.range) return true; const at = T.at[id]; return at && at[0] < body.range.out_frame && body.range.in_frame < at[1] })
          const items = gone.length ? [{ code: 'offline', severity: 'block', clips: gone, fix: 'locate', message: `Offline: ${gone.length} picture clip${gone.length > 1 ? 's' : ''}.`, hint: 'The files moved; the export refuses offline sources.' }] : []
          const answer = { schema: 'studio.timeline-export-check/1', ok: !gone.length, blocking: gone.length ? 1 : 0, warnings: 0, rate: { num: 24, den: 1 }, items, package_name: 'Harbour-Demo_deliver_free_1_20261030-120000', package_stamp: '20261030-120000' }
          // Item 3: a held answer (the check still running) until the step releases it.
          if (T.hold) return new Promise(r => { T.release = () => { T.hold = false; r(answer) } })
          return { schema: 'studio.timeline-export-check/1', ok: !gone.length, blocking: gone.length ? 1 : 0, warnings: 0, rate: { num: 24, den: 1 }, items, package_name: 'Harbour-Demo_deliver_free_1_20261030-120000', package_stamp: '20261030-120000' }
        }
        if (url === '/projects/timeline/export') { ;(T.exports = T.exports || []).push(body); return { error: { code: 'source_offline', message: 'not faked' } } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-30T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [{ revision: T.revision, label: '', by: 'artist', updated_at: '2026-10-30T12:00:00Z' }] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      // A 64x36 poster: magenta upper-left quarter on #6a8, so a pixel column finds the picture by its two colours.
      if (T && (url === '/media/feed/poster' || url === '/media/thumb')) { const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#6a8'; g.fillRect(0, 0, 64, 36); g.fillStyle = '#ee00ff'; g.fillRect(0, 0, 32, 18); return { schema: 'studio.media-feed/1', mime_type: 'image/png', data_base64: c.toDataURL('image/png').split(',')[1] } }
      return base(url, opts)
    }
  }
  const fg = '#1f2328', primary = '#0053fd'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef1f6;--ui-bg-tertiary:#f2f4f8;--ui-text-primary:${fg};--ui-text-secondary:#4b5057;--ui-text-tertiary:#62676e;--ui-stroke-primary:#d0d6e0;--ui-stroke-secondary:#dde2ea;--ui-stroke-tertiary:#e7ebf0;--ui-bg-elevated:#ffffff;--ui-bg-primary:#ffffff}`
  const THEMES = [['dark', ''], ['light', LIGHT]]
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.tlTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const boot = async (w, h, state, offline = true) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], checks: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [], offline: sources.filter(x => x.status === 'offline').map(x => state.timelines[0].tracks.flatMap(t => t.items || []).find(i => i.source && i.source.ref === x.ref).id), at: {} }
      let f = 0; for (const i of state.timelines[0].tracks.find(t => t.id === 'V1').items) { window.__tl.at[i.id] = [f, f + i.duration_frames]; f += i.duration_frames } }, [state, sourcesOf(state, offline), SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 9091 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  }
  // Finite animations only: a running spinner (infinite) never finishes.
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))))

  // The artist's cut (Harbour Demo at install 109): 12 takes of uneven length under the song, so at the fit zoom most tiles
  // are 20-90 px wide; c_10 is the one offline take.
  const DUR = [10, 14, 12, 18, 24, 16, 30, 20, 40, 14, 60, 120]
  const narrow = () => {
    const s = clone(SAMPLE_CUT.state), t = s.timelines[0]
    const v1 = t.tracks.find(x => x.id === 'V1')
    v1.items = v1.items.slice(0, 12).map((it, i) => ({ ...it, id: 'c_' + (i + 1), label: 'Take ' + (i + 1), duration_frames: DUR[i], source_in_frame: 0 }))
    t.tracks = t.tracks.filter(x => x.id !== 'V2')
    // the song keeps its 720 f (the map's length)
    t.markers = []
    return s
  }

  // ---- item 1: a body-high picture at every tile width (CUT-112, CUT-103, charter cut 14) ----
  if (ITEMS.includes('1')) for (const [name, css] of THEMES) for (const [w, h] of [[1600, 1000], [840, 1000]]) {
    await boot(w, h, narrow()); await theme(css)
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.tiles || '[]').filter(t => /^c_/.test(t.id)).length === 12 }, TL, { timeout: 6000 })
    // Posters arrive async (one read per clip): wait until every online tile wider than 24 px (the base's poster floor)
    // reports a drawn poster; the step below then asserts that narrower online tiles show theirs too.
    await page.waitForFunction(([s, off]) => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const t = JSON.parse(c.dataset.tiles || '[]').filter(x => /^c_/.test(x.id) && x.id !== off && x.w > 24); return t.length > 0 && t.every(x => x.poster === 'drawn') }, [TL, OFFLINE_ID], { timeout: 8000, polling: 100 })
    await settle()
    const m = await page.evaluate(([s, off]) => {
      const cv = document.querySelector(s + '[data-testid="tl-canvas"]'), cr = cv.getBoundingClientRect(), k = cv.width / cr.width, g = cv.getContext('2d')
      const l = document.querySelector(s + '[data-testid="tl-lanes"]').getBoundingClientRect()
      const row = [...document.querySelectorAll(s + '.tlv-head')].find(x => x.dataset.row === 'track:V1').getBoundingClientRect()
      const px = (cx, cy) => g.getImageData(Math.round((cx + (l.left - cr.left)) * k), Math.round(cy * k), 1, 1).data
      const isPic = d => Math.abs(d[0] - 0xee) + Math.abs(d[1]) + Math.abs(d[2] - 0xff) <= 60 || Math.abs(d[0] - 0x66) + Math.abs(d[1] - 0xaa) + Math.abs(d[2] - 0x88) <= 60
      const tiles = JSON.parse(cv.dataset.tiles || '[]').filter(t => /^c_/.test(t.id))
      return tiles.map(t => {
        // Measured, not read from tile data: the body = the V1 row inside the 2 px tile inset, under the 17 px name
        // strip when the tile has one; the picture = the span of poster pixels down the column 4 px into the tile.
        const top = (row.top - cr.top) + 2 + (t.strip ? 17 : 0), body = Math.round(row.height) - 4 - (t.strip ? 17 : 0)
        let first = -1, last = -1
        const cx = t.x + Math.min(4, Math.max(3, Math.floor(t.w / 2)))
        for (let yy = Math.floor(row.top - cr.top); yy < row.bottom - cr.top; yy += 1) { if (isPic(px(cx, yy))) { if (first < 0) first = yy; last = yy } }
        const picH = first < 0 ? 0 : last - first + 1
        return { id: t.id, w: t.w, strip: t.strip, poster: t.poster, offline: t.id === off, picH, body, firstAt: first < 0 ? -1 : Math.round(first - top) }
      })
    }, [TL, OFFLINE_ID])
    const pics = m.filter(t => t.poster === 'drawn')
    const missing = m.filter(t => !t.offline && t.w >= 8 && t.poster !== 'drawn')
    const narrowPics = pics.filter(t => t.w >= 20 && t.w <= 90)
    PL.step(narrowPics.length >= 4 && missing.length === 0 && pics.every(t => Math.abs(t.picH - t.body) <= 1 && Math.abs(t.firstAt) <= 1),
      `${at} 1 ${w} ${name}: every V1 tile with a poster shows a body-high picture at the fit zoom (${narrowPics.length} tiles 20-90 px, online tiles >= 8 px without a picture ${JSON.stringify(missing.map(t => t.id))}; id:width/picture h vs body h/offset ${JSON.stringify(pics.map(t => t.id + ':' + Math.round(t.w) + 'px/' + t.picH + 'vs' + t.body + '/' + t.firstAt))})`)
    const off = m.find(t => t.offline)
    PL.step(off && off.poster === 'tile' && off.picH === 0, `${at} 1 ${w} ${name}: the offline take keeps its neutral tile, no picture ${JSON.stringify(off)}`)
    await PL.shot(`p9-cut-narrow-${w}-${name}`)
  }

  // ---- item 2: Deliver blocks what it cannot render (CUT-105) ----
  const D = TL + '[data-testid="tl-deliver"] '
  const openDeliver = async () => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    await settle()
  }
  // The button's label against its own fill, as painted (any CSS colour syntax): WCAG contrast of the two colours.
  const goLook = () => page.evaluate(s => {
    const b = document.querySelector(s + '[data-testid="tl-deliver-go"]'); if (!b) return null
    const cs = getComputedStyle(b), c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })
    let el = b, bg = 'rgba(0, 0, 0, 0)'
    while (el && /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(bg)) { bg = getComputedStyle(el).backgroundColor; el = el.parentElement }
    const rgb = col => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillRect(0, 0, 1, 1); g.fillStyle = col; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3) }
    const lum = a => { const [r, gg, bb] = a.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }); return 0.2126 * r + 0.7152 * gg + 0.0722 * bb }
    const f = rgb(bg), t = rgb(cs.color), L1 = lum(f), L2 = lum(t)
    return { disabled: b.disabled, title: b.title, text: b.textContent, fill: f, label: t, contrast: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100, opacity: Number(cs.opacity), cursor: cs.cursor }
  }, D)
  if (ITEMS.includes('2')) for (const [name, css] of THEMES) for (const [w, h] of [[1600, 1000], [840, 1000]]) {
    await boot(w, h, narrow(), false); await theme(css)
    await openDeliver()
    const on = await goLook()
    await boot(w, h, narrow()); await theme(css)
    await openDeliver()
    const off = await goLook()
    PL.step(on && off && !on.disabled && off.disabled && off.title === 'Add to render queue: 1 picture clip offline' && off.text === 'Add to render queue' && off.contrast * off.opacity < on.contrast * on.opacity && off.cursor === 'not-allowed',
      `${at} 2 ${w} ${name}: one offline picture clip in range disables Add to render queue visibly (label/fill contrast ${off && off.contrast} x opacity ${off && off.opacity} below enabled ${on && on.contrast} x ${on && on.opacity}), tooltip "${off && off.title}" ${JSON.stringify({ on, off })}`)
    const n0 = await page.evaluate(() => window.__tl.exports.length)
    await page.keyboard.press('Control+Enter')
    // The queue add would POST /projects/timeline/export; wait for the next check-free frame pair and read what was sent.
    await settle()
    const sent = await page.evaluate(n => window.__tl.exports.length - n, n0)
    const note = await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="tl-deliver-note"]'); return n ? n.textContent : '' }, D)
    PL.step(sent === 0 && note === '', `${at} 2 ${w} ${name}: Ctrl+Enter with the blocked check adds nothing (exports sent ${sent}, note "${note}")`)
    await PL.shot(`p9-cut-deliver-blocked-${w}-${name}`)
  }

  // ---- item 3: Writes shows the rule name only (PRJ-017) ----
  const writes = () => page.evaluate(s => {
    const d = document.querySelector(s.trim()), w = d && d.querySelector('[data-testid="tl-deliver-writes"]')
    const into = d && d.querySelector('[data-testid="tl-deliver-into"]')
    return { text: w ? w.innerText : null, into: into ? into.textContent : null, h: w ? Math.round(w.getBoundingClientRect().height * 10) / 10 : 0, old: /Cut-1/.test(d ? [...d.querySelectorAll('[data-testid="tl-deliver-writes"], [data-testid="tl-deliver-files"]')].map(e => e.innerText + ' ' + [...e.querySelectorAll('[title]')].map(x => x.title).join(' ')).join(' ') : ''),
      check: (d.querySelector('[data-testid="tl-deliver-check"]') || {}).dataset ? d.querySelector('[data-testid="tl-deliver-check"]').dataset.state : null }
  }, D)
  // Writes is a row of the full settings column (at 840 Deliver is compact and shows no Writes line): 1600.
  if (ITEMS.includes('3')) for (const [name, css] of THEMES) for (const [w, h] of [[1600, 1000]]) {
    await boot(w, h, narrow(), false); await theme(css)
    await page.evaluate(() => { window.__tl.hold = true })
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    // The check is asked (and held): Deliver shows "Checking…".
    await page.waitForFunction(() => typeof window.__tl.release === 'function', null, { timeout: 6000 })
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="running"]', { timeout: 3000 })
    // Design change w39-face 1 (not a weakened check): measure the disclosed pending list.
    await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    await settle()
    const held = await writes()
    await page.evaluate(() => window.__tl.release())
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    await settle()
    const done = await writes()
    PL.step(held.text !== null && held.check === 'running' && !held.old && !/\.(mp4|mov)|-film-/.test(held.text) && held.h === done.h && done.h > 0,
      `${at} 3 ${w} ${name}: while the check runs Writes shows no file name (never the old name) and keeps its height (${held.h} vs ${done.h} px) ${JSON.stringify(held)}`)
    PL.step(/^into output\/Harbour-Demo_deliver_free_1_\d{8}-\d{6}$/.test(done.into) && !done.old, `${at} 3 ${w} ${name}: when the check answers Writes shows the project rule's name "${done.into}" ${JSON.stringify(done)}`)
    if (w === 1600) {
      // A typed name shows at once, also while a new check is held.
      await page.evaluate(() => { window.__tl.hold = true })
      await page.fill(D + '[data-testid="tl-deliver-name"]', 'Festival cut')
      await page.waitForFunction(s => /Festival-cut/.test((document.querySelector(s + '[data-testid="tl-deliver-into"]') || {}).textContent || ''), D, { timeout: 3000 })
      const typed = await writes()
      PL.step(/^Festival-cut\.mp4/.test(typed.text) && !typed.old, `${at} 3 ${w} ${name}: a typed name shows at once ${JSON.stringify(typed)}`)
      await page.evaluate(() => { if (window.__tl.release) window.__tl.release() })
    }
    await PL.shot(`p9-cut-deliver-writes-${w}-${name}`)
  }

  // ---- item 4: one alignment for the check rows, the Writes tail visible (CUT-106, CUT-107) ----
  // Owner after p9-cut: the artist's cut carries a sound track, so Writes lists audio/ (mix + stems) as live.
  const withSound = s => { s.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'dialogue', items: [] }); return s }
  if (ITEMS.includes('4')) for (const [name, css] of THEMES) {
    await boot(1600, 1000, withSound(narrow())); await theme(css)
    await openDeliver()
    // Design change w39-face 1 (not a weakened check): open Writes before measuring its path.
    await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    const g = await page.evaluate(s => {
      const d = document.querySelector(s.trim())
      const rows = [...d.querySelectorAll('ul[data-testid="tl-deliver-check"] > li')].map(li => {
        const r = li.getBoundingClientRect(), mark = li.querySelector('.tld-mark').getBoundingClientRect()
        const t = li.querySelector('.tld-ct'), rg = document.createRange(); rg.selectNodeContents(t); const line = rg.getClientRects()[0]
        const act = li.querySelector('button'), a = act ? act.getBoundingClientRect() : null
        const label = act ? (act.querySelector('.fw-btn-t') || act) : null, lr = document.createRange(); if (label) lr.selectNodeContents(label)
        const glyphs = label ? [...lr.getClientRects()].filter(x => x.width > 0) : []
        const ink = glyphs.length ? Math.min(...glyphs.map(x => x.left)) : null, own = act ? act.querySelector('svg') : null
        const start = own ? own.getBoundingClientRect().left : ink
        const tb = t.getBoundingClientRect()
        return { sev: li.dataset.sev, text: t.textContent, markTop: Math.round(mark.top - line.top), act: act ? act.textContent : '', actLeft: a ? Math.round(start - line.left) : null, below: a ? Math.round(a.top - tb.bottom) : null }
      })
      const into = d.querySelector('[data-testid="tl-deliver-into"]'), box = into.getBoundingClientRect()
      const stamp = /(\d{8}-\d{6})$/.exec(into.textContent)
      let visible = false
      if (stamp) {
        // The stamp's glyphs, measured where they are painted, inside every box that clips them.
        const walker = document.createTreeWalker(into, NodeFilter.SHOW_TEXT); let node, last = null; while ((node = walker.nextNode())) last = node
        const rg = document.createRange(); rg.setStart(last, Math.max(0, last.length - stamp[1].length)); rg.setEnd(last, last.length)
        const sr = rg.getBoundingClientRect(); let ok = sr.width > 0, el = last.parentElement
        while (ok && el && el !== d) { const cs = getComputedStyle(el); if (cs.overflow !== 'visible') { const b = el.getBoundingClientRect(); ok = sr.left >= b.left - 0.5 && sr.right <= b.right + 0.5 } ; el = el.parentElement }
        visible = ok
      }
      return { rows, into: into.textContent, title: into.title, clipped: into.scrollWidth > into.clientWidth + 1, visible, w: Math.round(box.width) }
    }, D)
    const acts = g.rows.filter(r => r.act)
    PL.step(g.rows.length >= 2 && g.rows.every(r => Math.abs(r.markTop) <= 1) && acts.length >= 2 && acts.every(r => Math.abs(r.actLeft) <= 1 && r.below >= -1),
      `${at} 4 1600 ${name}: every check row aligns the same way: mark on the text's first line, every action on its own line under its text, at the text's left edge ${JSON.stringify(g.rows)}`)
    PL.step(g.visible && g.title === g.into.replace(/^into /, '') && /^into output\/Harbour-Demo_deliver_free_1_\d{8}-\d{6}$/.test(g.into),
      `${at} 4 1600 ${name}: Writes keeps the package stamp visible (middle cut, ${g.w} px), the full name in the tooltip ${JSON.stringify({ into: g.into, title: g.title, clipped: g.clipped, visible: g.visible })}`)
    // Owner after p9-cut (CUT-107, PRJ-015): the files line starts with the first file's name and keeps its tail; a
    // text that does not fit ends in an ellipsis, never in a hard cut; an empty Name shows the name it writes.
    const w1 = await page.evaluate(s => {
      const d = document.querySelector(s.trim())
      const line = d.querySelector('[data-testid="tl-deliver-wfile"]') /* w17-pcut CUT-107: Writes is a list; the first file row; its title = the full path, so `first` below is its own name */
      const input = d.querySelector('input[data-testid="tl-deliver-name"]'), into = d.querySelector('[data-testid="tl-deliver-into"]')
      const nodes = [], walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let n; while ((n = walker.nextNode())) nodes.push(n)
      const text = nodes.map(x => x.data).join(''), first = (line.title || '').split('\n')[0].split('/').pop(), i0 = text.indexOf(first), end = i0 + first.length
      const painted = (i, j) => { let at = 0, any = false
        for (const node of nodes) { const a = Math.max(i, at), b = Math.min(j, at + node.length)
          if (a < b) { const rg = document.createRange(); rg.setStart(node, a - at); rg.setEnd(node, b - at)
            for (const r of rg.getClientRects()) { if (r.width <= 0) return false; any = true
              for (let el = node.parentElement; el && el !== d; el = el.parentElement) { const cs = getComputedStyle(el)
                if (cs.overflow !== 'visible') { const bx = el.getBoundingClientRect(); if (r.left < bx.left - 0.5 || r.right > bx.right + 0.5) return false } } } }
          at += node.length }
        return any }
      const hard = [line, ...line.querySelectorAll('*')].filter(el => [...el.childNodes].some(c => c.nodeType === 3 && c.data.trim()) && getComputedStyle(el).overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis').map(el => el.textContent)
      return { text, first, head: i0 >= 0 && painted(i0, i0 + Math.min(7, first.length)), tail: i0 >= 0 && painted(end - 10, end), hard, w: Math.round(line.getBoundingClientRect().width),
        value: input.value, placeholder: input.placeholder, rule: (into.title || '').split('/').pop() }
    }, D)
    PL.step(w1.first.length > 10 && w1.head && w1.tail && !w1.hard.length,
      `${at} 4 1600 ${name}: Writes' files line starts with the first file's name, keeps its tail, cuts nothing hard ${JSON.stringify(w1)}`)
    PL.step(w1.value === '' && w1.rule.startsWith('Harbour-Demo_deliver_free_1_') && w1.placeholder === w1.rule,
      `${at} 4 1600 ${name}: an empty Name shows the name it writes (the project rule's) ${JSON.stringify({ placeholder: w1.placeholder, rule: w1.rule })}`)
    await PL.shot(`p9-cut-deliver-rows-1600-${name}`)
  }
}
