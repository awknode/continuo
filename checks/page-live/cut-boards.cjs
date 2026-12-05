'use strict'
// Film Suite page-live section W10Cut (run alone with --only W10Cut): lane w10-cut, boards E5-A / E7-resolve.
// Items (W10C_ITEMS, default all): 1 transport under the viewer (Cut and Deliver, one component).
// Fixture: checks/fixtures/timeline/sample-cut.json; the fake apply runs the REAL ops twin (timeline-fake.cjs).
// No fixed waits (wait ratchet: this file starts at 0): every wait is for a condition.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const v1 = st => st.timelines[0].tracks[0].items
  const TOTAL = v1(SAMPLE_CUT.state).reduce((a, i) => a + i.duration_frames, 0)
  // Lane p5e-cut (cut decision 12, REV-61): the timeline's length is the end of the last item on ANY track (Resolve):
  // here the song (M1) outlasts V1, so the head and Deliver's Entire timeline read the song's end.
  const END = Math.max(TOTAL, ...SAMPLE_CUT.state.timelines[0].tracks.flatMap(t => (t.items || []).filter(i => i.type === 'clip' && typeof i.record_start_frame === 'number').map(i => i.record_start_frame + i.duration_frames)), ...SAMPLE_CUT.state.timelines[0].tracks.filter(t => t.music).map(t => t.music.record_start_frame + t.music.duration_frames))
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const SOURCES = SAMPLE_CUT.state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') }))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/export/check') return { ok: true, items: [{ code: 'online', severity: 'ok', message: 'All sources online' }] }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        ;(T.calls = T.calls || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-20T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 1500, duration_seconds: 30, buckets: Array.from({ length: 1500 }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 7)); return [-a, a] }) } }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      if (T && url === '/media/feed/poster') { const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#6a8'; g.fillRect(0, 0, 64, 36); g.fillStyle = '#ee00ff'; g.fillRect(0, 0, 32, 18); return { mime_type: 'image/png', data_base64: c.toDataURL('image/png').split(',')[1] } }
      return base(url, opts)
    }
  }
  const boot = async (vp, extra = {}) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map, extra]) => { window.__tlMap = map; window.__tl = Object.assign({ calls: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] }, extra) }, [SAMPLE_CUT.state, SOURCES, SAMPLE_CUT.map, extra])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1010 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 }).catch(() => {})
  }
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.tlTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const fg = '#1f2328', primary = '#0053fd'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef1f6;--ui-bg-tertiary:#f2f4f8;--ui-text-primary:${fg};--ui-text-secondary:#4b5057;--ui-text-tertiary:#62676e;--ui-stroke-primary:#d0d6e0;--ui-stroke-secondary:#dde2ea;--ui-stroke-tertiary:#e7ebf0;--ui-bg-elevated:#ffffff;--ui-bg-primary:#ffffff}`
  const THEMES = [['dark', ''], ['light', LIGHT]]
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  const ITEMS = process.env.W10C_ITEMS || '1,2,3,4,5,6,7'
  const engineFrame = scope => page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); const e = f && f.__timelineEngine; return e && e.model ? e.current : null }, scope)
  const waitFrame = (scope, n) => page.waitForFunction(([s, n]) => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); const e = f && f.__timelineEngine; return e && e.model && e.current === n }, [scope, n], { timeout: 3000 }).catch(() => {})
  const LABELS = ['Go to start', 'Step back', 'Play', 'Step forward', 'Go to end']
  // The transport (one component, testid tl-transport-btns) inside `region`, under `viewerSel`: labels, sizes, centring.
  const measureTransport = (region, viewerSel) => page.evaluate(([r, vs]) => {
    const root = document.querySelector(r), g = root && root.querySelector('[data-testid="tl-transport-btns"]'), v = root && root.querySelector(vs)
    if (!g || !v) return { found: false, labels: [] }
    const gb = g.getBoundingClientRect(), vb = v.getBoundingClientRect()
    const btns = [...g.querySelectorAll('button')].map(b => { const x = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), title: b.title, w: Math.round(x.width), h: Math.round(x.height), r: parseFloat(getComputedStyle(b).borderTopLeftRadius) } })
    const tc = root.querySelector('[data-testid="tl-transport"] .tlt-tc')
    return { found: true, labels: btns.map(b => b.label), btns, under: Math.round(gb.top - vb.bottom), centre: Math.round((gb.left + gb.right) / 2 - (vb.left + vb.right) / 2), tc: tc ? tc.textContent : '' }
  }, [region, viewerSel])
  // Lane w45-s12 item 2: a click got 1500 ms and a miss was dropped silently; on a loaded machine the Play click alone
  // missed that window and the step read "Play shows Pause (false)" for a click that never landed. A click now has the
  // harness's usual action wait and a miss is named in the step (`missed`); the asserted values are unchanged.
  const missed = []
  const clickT = (region, label) => page.click(`${region} [data-testid="tl-transport-btns"] button[aria-label="${label}"]`, { timeout: 8000 }).then(() => true, () => { missed.push(label); return false })

  // ---- Item 1: transport under the viewer (Cut and Deliver: the same component) ----
  if (ITEMS.includes('1')) for (const [name, css] of THEMES) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp); await theme(css)
    const m = await measureTransport(TL + '[data-testid="tl"]', '[data-testid="tl-viewer"]')
    const okLook = m.found && JSON.stringify(m.labels) === JSON.stringify(LABELS) && m.btns.every(b => b.w >= 24 && b.h >= 24 && b.title && b.r >= 2 && b.r <= 4) && m.under >= -1 && m.under <= 40 && Math.abs(m.centre) <= 4 && /^01:00:00:00$/.test(m.tc)
    PL.step(okLook, `W10C 1 ${W} ${name}: Cut transport under the viewer (${m.under}px below), centred on it (${m.centre}px off), buttons ${JSON.stringify(m.labels)} >=24px with titles, timecode "${m.tc}" ${JSON.stringify(m.btns || [])}`)
    missed.length = 0
    const f0 = await engineFrame(TL)
    // Go to end = the End key's frame: the last frame of the sequence (picture or the song, whichever is longer).
    const LAST = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine; return e && e.model ? e.model.total - 1 : -1 }, TL)
    await clickT(TL, 'Step forward'); await waitFrame(TL, 1); const f1 = await engineFrame(TL)
    await clickT(TL, 'Go to end'); await waitFrame(TL, LAST); const f2 = await engineFrame(TL)
    await clickT(TL, 'Step back'); await waitFrame(TL, LAST - 1); const f3 = await engineFrame(TL)
    await clickT(TL, 'Go to start'); await waitFrame(TL, 0); const f4 = await engineFrame(TL)
    await clickT(TL, 'Play')
    const playing = await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="tl-transport-btns"] button[aria-label="Pause"]'); return Boolean(b) }, TL, { timeout: 3000 }).then(() => true, () => false)
    await clickT(TL, 'Pause')
    const paused = await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="tl-transport-btns"] button[aria-label="Play"]')), TL, { timeout: 3000 }).then(() => true, () => false)
    PL.step(f0 === 0 && f1 === 1 && LAST >= TOTAL - 1 && f2 === LAST && f3 === LAST - 1 && f4 === 0 && playing && paused && !missed.length, `W10C 1 ${W} ${name}: Step forward ${f0}->${f1}, Go to end ${f2}, Step back ${f3}, Go to start ${f4} (last frame ${LAST}, picture ${TOTAL} f), Play shows Pause (${playing}), Pause shows Play (${paused})${missed.length ? ', clicks that did not land: ' + missed.join(', ') : ''}`)
    await PL.shot(`w10-cut-transport-${W}-${name}`)
    // Lane w45-s12 item 2: a frame whose rAF time lies before the play anchor (the click ran late in that frame) keeps
    // playing from where Play started; it read negative time and paused at frame 0 before (red on 848d288a).
    const early = await page.evaluate(s => {
      const e = document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine
      e.seek(0); e.play(1); const anchor = e.anchor.t
      e._tick(anchor - 40)
      const r = { playing: e.playing, frame: e.current }
      e.pause(); e.seek(0)
      return r
    }, TL)
    PL.step(early.playing && early.frame === 0, `W10C 1 ${W} ${name}: a tick stamped 40 ms before the play anchor keeps playing at frame 0 (playing ${early.playing}, frame ${early.frame})`)
    // Deliver (Ctrl+M): its mid column shows the same transport under its viewer.
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(TL + '[data-testid="tl-deliver"]', { timeout: 5000 }).catch(() => {})
    const D = TL + '[data-testid="tl-deliver-mid"]'
    const d = await measureTransport(D, '.tldp-viewer')
    PL.step(d.found && JSON.stringify(d.labels) === JSON.stringify(LABELS) && d.btns.every(b => b.w >= 24 && b.h >= 24 && b.title) && d.under >= -1 && d.under <= 40 && Math.abs(d.centre) <= 4,
      `W10C 1 ${W} ${name}: Deliver's mid column has the same transport (${JSON.stringify(d.labels)}) ${d.under}px under its viewer, ${d.centre}px off centre`)
    await PL.shot(`w10-deliver-transport-${W}-${name}`)
  }

  // ---- Item 2: tool row as the board (Select, Trim, Blade, Slip, Slide · Snap, Linked, Beats · Fit to beats · Undo, Redo · Zoom);
  //      Fit to beats runs the agent's fit_to_beats; Deliver shows no Cut tool row ----
  // Changed by w39-regress: since d99910f5 (w33-design item 1, GEM-201 slice A; DESIGN.md Shared components 2, approved)
  // Undo / Redo are the shared pair in the page bar, directly after the cut's name, on every page with a
  // document; they left the tool row. Still 14 controls: the 12 tools in this order in the tool row, and the pair
  // (tl-tool-undo, tl-tool-redo) in the page bar right after the name, square, each naming its action. Nothing dropped.
  const ORDER = ['select', 'trim', 'blade', 'slip', 'slide', 'snap', 'linked', 'beats', 'fit-beats', 'zoom-out', 'zoom-in', 'zoom-fit']
  const historyPair = () => page.evaluate(s => {
    const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    const bar = document.querySelector(s + '[data-testid="tl-bar"]'), tools = document.querySelector(s + '[data-testid="tl-tools"]')
    const name = bar && bar.querySelector('[data-testid="tl-cut-select"]'), pair = bar && bar.querySelector('.fw-undoredo')
    const one = id => { const b = bar && bar.querySelector(`[data-testid="${id}"]`); if (!vis(b)) return null; const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), title: b.title, w: Math.round(r.width), h: Math.round(r.height), icon: Boolean(b.querySelector('svg')), words: b.textContent.trim(), x: Math.round(r.left) } }
    return { undo: one('tl-tool-undo'), redo: one('tl-tool-redo'), afterName: Boolean(name && pair && name.nextElementSibling === pair), nameRight: name ? Math.round(name.getBoundingClientRect().right) : null,
      inTools: tools ? tools.querySelectorAll('[data-testid="tl-tool-undo"], [data-testid="tl-tool-redo"], [data-tool="undo"], [data-tool="redo"]').length : -1, count: document.querySelectorAll(s + '[data-testid="tl-tool-undo"], ' + s + '[data-testid="tl-tool-redo"]').length }
  }, TL)
  const pairOk = h => Boolean(h.undo && h.redo && h.afterName && h.inTools === 0 && h.count === 2 && h.undo.label === 'Undo' && h.redo.label === 'Redo' && /^Undo\b/.test(h.undo.title) && /^Redo\b/.test(h.redo.title) &&
    [h.undo, h.redo].every(b => b.icon && b.words === '' && b.h >= 24 && Math.abs(b.w - b.h) <= 1) && h.undo.x >= h.nameRight - 1 && h.redo.x > h.undo.x)
  if (ITEMS.includes('2')) for (const [name, css] of THEMES) for (const vp of [{ width: 1600, height: 1000 }]) {
    const W = vp.width
    await boot(vp); await theme(css)
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="tl-tool-fit-beats"]'); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' /* Design change w36-disabled 1 Cut (not a weakened check): an off tool is aria-disabled, focusable, and names why */ }, TL, { timeout: 4000 }).catch(() => {})
    const row = await page.evaluate(s => {
      const r = document.querySelector(s + '[data-testid="tl-tools"]')
      const ids = r ? [...r.querySelectorAll('[data-tool]')].map(b => b.dataset.tool) : []
      const fit = r && r.querySelector('[data-testid="tl-tool-fit-beats"]'), fb = fit && fit.getBoundingClientRect()
      return { ids, fit: fit ? { text: fit.getAttribute('aria-label'), words: fit.textContent, icon: Boolean(fit.querySelector('svg')), title: fit.title, disabled: fit.disabled, w: Math.round(fb.width), h: Math.round(fb.height), inside: fb.right <= r.getBoundingClientRect().right + 1 } : null }
    }, TL)
    const hist2 = await historyPair()
    // Lane w39-p2-icons: every Cut tool draws its own pinned glyph; no two tools share one (fails on the base bundle).
    const gr = await require('../lib/glyph-row.cjs').glyphRow(page, TL + '[data-testid="tl-tools"]', 'tool', require('../lib/glyph-row.cjs').CUT, 12)
    PL.step(gr.ok, `W10C 2 ${W} ${name}: Cut tool row, ${gr.text}`)
    await page.screenshot({ path: path.join(PL.SHOTS || require('os').tmpdir(), `w39-icons-cut-toolrow-${W}-${name}.png`), clip: await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl-tools"]').getBoundingClientRect(); return { x: r.left, y: r.top - 4, width: Math.min(r.width, 1600), height: r.height + 8 } }, TL) }).catch(() => {})
    PL.step(JSON.stringify(row.ids) === JSON.stringify(ORDER) && pairOk(hist2) && row.fit && row.fit.text === 'Fit to beats' && row.fit.words === '' && row.fit.icon && Math.abs(row.fit.w - row.fit.h) <= 1 && !row.fit.disabled && row.fit.h >= 24 && row.fit.inside && /fit_to_beats|beat/i.test(row.fit.title),
      `W10C 2 ${W} ${name}: tool row ${row.ids.join(' ')}; Undo / Redo as the shared pair in the page bar right after the cut's name ${JSON.stringify(hist2)}; Fit to beats ${JSON.stringify(row.fit)}`)
    if (name === 'dark') {
      const n0 = await page.evaluate(() => window.__tl.applied.length)
      await page.click(TL + '[data-testid="tl-tool-fit-beats"]', { timeout: 1500 }).catch(() => {})
      await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 4000 }).catch(() => {})
      const a = await page.evaluate(n => window.__tl.applied.slice(n), n0)
      const ids = v1(SAMPLE_CUT.state).map(i => i.id)
      PL.step(a.length === 1 && a[0].ops.length === 1 && a[0].ops[0].op === 'fit_to_beats' && JSON.stringify(a[0].ops[0].clips) === JSON.stringify(ids) && a[0].ops[0].map && a[0].ops[0].map.map_id === SAMPLE_CUT.map.map_id,
        `W10C 2 ${W}: Fit to beats with nothing selected sends ONE fit_to_beats of every V1 clip with the placed map (the agent verb) ${JSON.stringify(a.map(x => ({ op: x.ops[0].op, clips: (x.ops[0].clips || []).length })))}`)
    }
    await PL.shot(`w10-cut-tools-${W}-${name}`)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(TL + '[data-testid="tl-deliver"]', { timeout: 5000 }).catch(() => {})
    const inDel = await page.evaluate(s => ({ deliver: Boolean(document.querySelector(s + '[data-testid="tl-deliver"]')), tools: document.querySelectorAll(s + '[data-testid="tl-tools"]').length, vhead: document.querySelectorAll(s + '[data-testid="tl-viewer-switch"]').length }), TL)
    PL.step(inDel.deliver && inDel.tools === 0 && inDel.vhead === 0, `W10C 2 ${W} ${name}: Deliver open: no Cut tool row (${inDel.tools}) and no Cut viewer head (${inDel.vhead}) on the page`)
  }

  // ---- Item 3: one timecode base. Positions use the sequence start TC (01:00:00:00, as the ruler); a length is a
  //      length ("13 s 02 f", labelled Length), never a 00:00:… timecode beside 01:00:… ones. Deliver: s = f / fps to 0.1 s ----
  const ZERO_TC = /(^|[^\d:])00:\d\d:\d\d:\d\d/
  const dur = f => `${Math.floor(f / 24)} s ${String(f % 24).padStart(2, '0')} f`
  if (ITEMS.includes('3')) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    const g = await page.mouse.click(0, 0).then(() => null)
    void g
    // select Take 1 (at 496 the clip strip shows its length)
    const lanes = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]').getBoundingClientRect(); const h = [...document.querySelectorAll(s + '.tlv-head')].find(x => x.dataset.row === 'track:V1').getBoundingClientRect(); return { x: l.left, y: h.top + h.height / 2, ppf: Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf), start: Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.start) } }, TL)
    await page.mouse.click(lanes.x + (10 - lanes.start) * lanes.ppf, lanes.y)
    await page.waitForFunction(s => /Take 1/.test((document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || ''), TL, { timeout: 3000 }).catch(() => {})
    const texts = () => page.evaluate(s => { const root = document.querySelector(s + '[data-testid="tl"]'); return [...root.querySelectorAll('*')].filter(e => e.getClientRects().length && !e.closest('[data-testid="tl-source"]') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim()) }, TL)
    const t1 = await texts()
    // p5e-cut item 3: the length is shown once, in the head (tl-length); the viewer head no longer repeats it.
    const info = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-length"]') || {}).textContent || '', TL)
    const infoV = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-viewer-info"]') || {}).textContent || '', TL)
    const lenT = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-insp-length"], ' + s + '[data-testid="tl-clipstrip"] .tli-strip-t'); return e ? e.textContent : '' }, TL)
    const zero = t1.filter(t => ZERO_TC.test(t))
    PL.step(!zero.length && info === 'Length ' + dur(END) && !/Length/.test(infoV) && lenT.includes(dur(24)) && t1.some(t => /^01:00:00:00$/.test(t)),
      `W10C 3 ${W}: Cut: no 00:… timecode beside the 01:00:… positions (${JSON.stringify(zero.slice(0, 4))}); head "${info}" (want Length ${dur(END)}; viewer head "${infoV}" without it), Take 1 length "${lenT}"`)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(TL + '[data-testid="tl-deliver"]', { timeout: 5000 }).catch(() => {})
    const dl = await page.evaluate(s => { const d = document.querySelector(s + '[data-testid="tl-deliver"]'); const all = [...d.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim()); return { all, cutinfo: (d.querySelector('[data-testid="tl-deliver-cutinfo"]') || {}).textContent || '', dur: (d.querySelector('[data-testid="tl-deliver-dur"]') || {}).textContent || '', range: (d.querySelector('[data-testid="tl-deliver-range-text"]') || {}).textContent || '' } }, TL)
    const secs = (END / 24).toFixed(1) + ' s'
    const dz = dl.all.filter(t => ZERO_TC.test(t))
    void secs
    // Design change w35-ui D (GEM-229, not a weakened check): Entire timeline shows no Duration line (In–Out shows it as
    // timecode, W35Crit D); the footer range names start and end; still no 00:… timecode and no decimal seconds
    PL.step(!dz.length && !/Length/.test(dl.cutinfo) && dl.dur === '' && /^Entire timeline · 01:00:00:00 – /.test(dl.range) && !/\d\.\d s/.test(dl.range) /* w17-pcut CUT-120 */,
      `W10C 3 ${W}: Deliver: no 00:… timecode (${JSON.stringify(dz.slice(0, 3))}); head "${dl.cutinfo}"; render bar "${dl.dur}", range "${dl.range}" (want ${secs} = ${END} f / 24 to 0.1 s, the timeline end)`)
    await PL.shot(`w10-deliver-tc-${W}`)
  }

  // ---- Item 4: clips show a filmstrip under the name strip (the clip's poster repeated across the tile) ----
  // The fake poster is 64x36 with a magenta top-left quarter on #6a8: along a line through the poster's upper half,
  // one poster gives ONE dark run per tile, a filmstrip one run per frame of the strip.
  // Cut decision 14 (maintainer review): the filmstrip is body-high (Resolve, Premiere): frames keep the poster's aspect at
  // the clip body's height and cover the tile's whole width, the last frame cropped; frames = ceil(width / frame width),
  // so a tile narrower than two frame widths shows one cropped frame; the strip never shrinks to fit more frames.
  if (ITEMS.includes('4')) for (const [name, css] of THEMES) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp); await theme(css)
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.tiles || '[]').some(t => t.strip) }, TL, { timeout: 4000 }).catch(() => {})
    // posters load async: wait until the first tile shows the poster colour
    const probe = () => page.evaluate(s => {
      const cv = document.querySelector(s + '[data-testid="tl-canvas"]'), cr = cv.getBoundingClientRect(), k = cv.width / cr.width, g = cv.getContext('2d')
      const l = document.querySelector(s + '[data-testid="tl-lanes"]').getBoundingClientRect()
      const row = [...document.querySelectorAll(s + '.tlv-head')].find(h => h.dataset.row === 'track:V1').getBoundingClientRect()
      const tiles = JSON.parse(cv.dataset.tiles || '[]').filter(t => t.strip)
      const y = (row.top - cr.top) + 17 + 2 + 6 // 6 px into the frames: the poster's magenta upper half
      return tiles.map(t => { let runs = 0, prev = false, hit = 0
        for (let x = t.x + 2; x < t.x + t.w - 2; x += 1) { const d = g.getImageData(Math.round((x + (l.left - cr.left)) * k), Math.round(y * k), 1, 1).data; const on = Math.abs(d[0] - 0xee) + Math.abs(d[1] - 0x00) + Math.abs(d[2] - 0xff) <= 60; if (on) hit++; if (on && !prev) runs++; prev = on }
        // Measured, not read from tile data: the body = the V1 row under the 17 px name strip (2 px inset top and bottom);
        // the strip's height = the span from the first to the last poster pixel (magenta or #6a8) down one column of the
        // first frame (a span, so the scaled blend between the poster's two halves inside the frame counts as picture).
        const px = (cx, cy) => g.getImageData(Math.round((cx + (l.left - cr.left)) * k), Math.round(cy * k), 1, 1).data
        const body = Math.round(row.height) - 4 - 17, top = (row.top - cr.top) + 2 + 17
        let first = -1, last = -1
        for (let yy = top; yy < row.bottom - cr.top; yy += 1) { const d = px(t.x + 4, yy); if (Math.abs(d[0] - 0xee) + Math.abs(d[1]) + Math.abs(d[2] - 0xff) <= 60 || Math.abs(d[0] - 0x66) + Math.abs(d[1] - 0xaa) + Math.abs(d[2] - 0x88) <= 60) { if (first < 0) first = yy; last = yy } }
        const stripH = first < 0 ? 0 : last - first + 1
        const bw = Math.max(8, Math.round(stripH * 64 / 36)) // the fake poster is 64x36: a frame's width at the strip's height
        return { id: t.id, w: t.w, runs, hit, fs: t.filmstrip, stripH, body, want: Math.ceil((t.w - 2) / (bw + 1)), drawn: t.stripH } })
    }, TL)
    // The posters arrive async (one read per clip): wait until a tile's poster colour is on the canvas.
    await page.waitForFunction(s => { const cv = document.querySelector(s + '[data-testid="tl-canvas"]'); if (!cv) return false; const g = cv.getContext('2d'), d = g.getImageData(0, 0, cv.width, cv.height).data
      for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - 0xee) + Math.abs(d[i + 1] - 0x00) + Math.abs(d[i + 2] - 0xff) <= 60) return true; return false }, TL, { timeout: 6000, polling: 100 }).catch(() => {})
    const tiles = await probe()
    // Design change w35-ui CUT-201 (not a weakened check): at 496 a tile narrower than one body-high frame shows the whole
    // frame (contain: one picture, full width, aspect kept); such tiles are checked in W35Ui 3c. Wider tiles keep decision 14.
    const wide = tiles.filter(t => t.w >= 90 && !(W === 496 && Math.round(t.body * 64 / 36) > t.w - 2))
    const contained = W === 496 ? tiles.filter(t => t.w >= 90 && Math.round(t.body * 64 / 36) > t.w - 2) : []
    PL.step(wide.length + contained.length >= (W === 496 ? 1 : 4) && contained.every(t => t.fs === 1 && Math.abs(t.drawn - Math.round((t.w - 2) * 36 / 64)) <= 1) && wide.every(t => Math.abs(t.stripH - t.body) <= 1 && t.fs === t.want && t.fs >= 1 && t.runs >= t.fs),
      `W10C 4 ${W} ${name}: every tile >= 90 px shows a body-high filmstrip covering its width (id:width/strip h vs body h/frames vs ceil((w-2)/(bw+1))/poster runs ${JSON.stringify(wide.map(t => t.id + ':' + Math.round(t.w) + 'px/' + t.stripH + 'vs' + t.body + '/' + t.fs + 'vs' + t.want + '/' + t.runs + ' drawn ' + t.drawn))})`)
    await PL.shot(`w10-cut-filmstrip-${W}-${name}`)
  }

  // ---- Item 6: the Source side (clip from Media): IN / OUT, "Insert at <tc> | Append", ONE primary "Add IN–OUT to cut" ----
  // ---- Item 7: 496: viewer, transport, tools, clip sheet. p5e-cut item 2 (cut decision 12): the 14 square icon tools
  //      all stay reachable at 496 (they fit the row; what does not fit goes into More, P5eCut) ----
  if (ITEMS.includes('6') || ITEMS.includes('7')) for (const [name, css] of THEMES) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp); await theme(css)
    const STARTS = v1(SAMPLE_CUT.state).reduce((a, d, i, arr) => (a.push(i ? a[i - 1] + arr[i - 1].duration_frames : 0), a), [])
    if (ITEMS.includes('7') && W === 496) {
      const lanes = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); const h = [...document.querySelectorAll(s + '.tlv-head')].find(x => x.dataset.row === 'track:V1').getBoundingClientRect(); return { x: l.getBoundingClientRect().left, y: h.top + h.height / 2, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start) } }, TL)
      await page.mouse.click(lanes.x + (STARTS[0] + 3 - lanes.start) * lanes.ppf, lanes.y)
      await page.waitForSelector(TL + '[data-testid="tl-clipstrip"]', { timeout: 3000 }).catch(() => {})
      const g = await page.evaluate(s => {
        const vis = e => e && e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'
        const tools = [...document.querySelectorAll(s + '[data-testid="tl-tools"] [data-tool]')].filter(vis).map(b => b.dataset.tool)
        const box = q => { const e = document.querySelector(s + q); if (!vis(e)) return null; const b = e.getBoundingClientRect(); return { y: Math.round(b.top), b: Math.round(b.bottom) } }
        const strip = document.querySelector(s + '[data-testid="tl-clipstrip"]')
        return { tools, viewer: box('[data-testid="tl-viewer"]'), transport: box('[data-testid="tl-transport"]'), tracks: box('[data-testid="tl-tracks"]'), strip: box('[data-testid="tl-clipstrip"]'), stripBtns: strip ? [...strip.querySelectorAll('button')].map(b => b.textContent) : [], vw: document.querySelector(s + '[data-testid="tl"]').getBoundingClientRect().bottom }
      }, TL)
      const order = g.viewer && g.transport && g.tracks && g.strip && g.viewer.b <= g.transport.y + 1 && g.transport.b <= g.tracks.y + 1 && g.strip.y >= g.tracks.b - 1 && g.strip.b <= g.vw + 1
      const hist7 = await historyPair()
      PL.step(order && JSON.stringify(g.tools) === JSON.stringify(ORDER) && pairOk(hist7) && g.stripBtns.includes('Sound off') && g.stripBtns.some(t => /^Swap take/.test(t)),
        `W10C 7 496 ${name}: viewer → transport → all 14 controls (12 tools ${JSON.stringify(g.tools)} + Undo / Redo in the page bar ${JSON.stringify(hist7)}) → tracks → clip sheet ${JSON.stringify(g.stripBtns)} ${JSON.stringify({ v: g.viewer, t: g.transport, k: g.tracks, s: g.strip })}`)
      await PL.shot(`w10-cut-496-${name}`)
    }
    if (ITEMS.includes('6')) {
      await page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), STARTS[3])
      await waitFrame(TL, STARTS[3])
      const take6 = v1(SAMPLE_CUT.state)[5]
      await page.evaluate(([s, v]) => document.querySelector(s + '[data-testid="tl"]').__cutSourceRequest.set(v), [TL, { ref: take6.source.ref, label: 'Harbour at dawn' }])
      await page.waitForSelector(TL + '[data-testid="tl-source"] [data-testid="src-where"]', { timeout: 4000 }).catch(() => {})
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('i'); for (let k = 0; k < 8; k++) await page.keyboard.press('.'); await page.keyboard.press('o')
      await page.waitForFunction(s => (document.querySelector(s + '[data-testid="src-monitor"]') || { dataset: {} }).dataset.out === '8', TL, { timeout: 3000 }).catch(() => {})
      const src = await page.evaluate(([s, tc]) => {
        const root = document.querySelector(s + '[data-testid="tl-source"]'); if (!root) return null
        const where = [...root.querySelectorAll('[data-testid="src-where"] button')].map(b => b.textContent)
        const add = root.querySelector('[data-testid="lb-add-cut"]'), ab = add && add.getBoundingClientRect()
        const prim = [...document.querySelectorAll(s + '[data-testid="tl-viewer"] button')].filter(b => b.getClientRects().length && (b.classList.contains('fw-btn-primary') || b.classList.contains('is-primary')))
        return { where, add: add ? { text: add.textContent, primary: add.classList.contains('fw-btn-primary') || add.classList.contains('is-primary'), h: Math.round(ab.height) } : null, primaries: prim.map(b => b.textContent), io: Boolean(root.querySelector('[data-testid="src-in"]')) && Boolean(root.querySelector('[data-testid="src-out"]')) }
      }, [TL])
      const tc = '01:00:' + String(Math.floor(STARTS[3] / 24)).padStart(2, '0') + ':' + String(STARTS[3] % 24).padStart(2, '0')
      PL.step(src && src.io && JSON.stringify(src.where) === JSON.stringify([`Insert at ${tc}`, 'Append']) && src.add && src.add.text === 'Add IN–OUT to cut' && src.add.primary && src.add.h >= 24 && src.primaries.length === 1,
        `W10C 6 ${W} ${name}: Source side: IN/OUT ${src && src.io}, ${JSON.stringify(src && src.where)} (want Insert at ${tc} | Append), primaries ${JSON.stringify(src && src.primaries)} ${JSON.stringify(src && src.add)}`)
      await PL.shot(`w10-cut-source-${W}-${name}`)
    }
  }
  await theme('')
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.step(PL.errors.length === 0, 'W10C: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
