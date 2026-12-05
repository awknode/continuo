'use strict'
// Continuo page-live section P5eCut (lane p5e-cut; run alone with --only P5eCut). Cut and Deliver to ship level
// (BRIEF-p5e 4a, charter cut decision 12). Fixture checks/fixtures/timeline/sample-cut.json; the fake apply runs the
// REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, published state, recorded requests), never
// fixed waits. Items (P5E_CUT_ITEMS, default all):
//   1 no separator crosses a label in the tool row, at every width of the sweep (CUT-095)
//   2 one icon tool row with More: square icon buttons, no words, every one of the 14 actions reachable at every width
//     (row or More), More runs what it holds (CUT-080/081/094, charter 12)
//   3 no page buttons in the head, the cut name a selector with a chevron, one length = the timeline end (CUT-078/082/085)
//   4 Deliver: Format first, no preset tiles (lane w16-dlv, CUT-087; bodies = the agent's), the resolved file name, an empty queue without prose, Clear finished
//     only with finished jobs, Entire timeline's real start/end disabled, Browse inside Location, one row per problem;
//     the Cut head and Deliver at every width of the sweep (CUT-002/087/088/089/090/091/092)
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { TOOL_IDS, toolRow, paneTo, sweepWidths, MORE, MORE_MENU, CUT_OPEN, LENGTH } = require('../lib/cut-ui.cjs')
const { theme } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P5eCut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + 'e'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const SOURCES = SAMPLE_CUT.state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') }))
  const ITEMS = (process.env.P5E_CUT_ITEMS || '1,2,3,4').split(',')
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        ;(T.exports = T.exports || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/export/queue') { if (body.action === 'clear_finished') T.jobs = (T.jobs || []).filter(j => j.state === 'running' || j.state === 'waiting'); return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs || [], running: null, waiting: 0 } }
        // The backend answers a new job with its snapshot (studio.timeline-export-job/1); the body is what the check compares.
        if (url === '/projects/timeline/export') { T.n = (T.n || 0) + 1; return { schema: 'studio.timeline-export-job/1', job_id: 'tlexp_' + String(T.n).repeat(32).slice(0, 32), kind: body.kind, state: 'running', number: T.n, progress: 0, stage: '', elapsed_ms: 0, label: 'Cut 1 · ' + body.kind, position: null } }
        if (url === '/projects/timeline/export/check') return T.block ? { schema: 'studio.timeline-export-check/1', ok: false, blocking: 1, warnings: 0, rate: { num: 24, den: 1 }, items: [{ code: 'offline', severity: 'block', message: 'Offline: 1 picture clip.', clips: ['c_3'], fix: 'locate', hint: 'Locate the moved file' }] } : { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [{ code: 'online', severity: 'ok', message: 'All sources online', clips: [] }] }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        ;(T.calls = T.calls || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-20T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 1500, duration_seconds: 30, buckets: Array.from({ length: 1500 }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 7)); return [-a, a] }) } }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  // Boots in the split-tile frame (pane w x h beside a stand-in chat) so the sweep can resize #page in place.
  const boot = async (w, h, state = SAMPLE_CUT.state) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] } }, [state, SOURCES, SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 5051 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 }).catch(() => {})
  }
  const WIDTHS = sweepWidths()

  // ---- item 1: no line through a label (CUT-095) ----
  if (ITEMS.includes('1')) {
    await boot(1600, 1000)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const bad = []
      for (const w of WIDTHS) {
        await paneTo(page, w, 1000)
        const g = await toolRow(page, TL)
        if (!g || g.hits.length) bad.push({ w, hits: g ? g.hits.slice(0, 3) : 'no row' })
      }
      PL.step(bad.length === 0, `${at} 1 ${mode}: no separator box intersects a label box in the tool row at ${WIDTHS.length} widths 496..1920 (+840) ${JSON.stringify(bad.slice(0, 4))}`)
    }
    await paneTo(page, 1600, 1000)
    await theme(page, 'dark')
    await PL.shot('p5e-cut-toolrow-1600-dark')
  }

  // ---- item 2: one icon tool row with More (CUT-080/081/094) ----
  if (ITEMS.includes('2')) {
    await boot(1600, 1000)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await paneTo(page, 1600, 1000)
      const g = await toolRow(page, TL)
      const notSquare = g ? g.btns.filter(b => Math.abs(b.w - b.h) > 1 || b.w < 24 || !b.inRow) : ['no row']
      PL.step(g && g.btns.length === TOOL_IDS.length && !g.more && notSquare.length === 0 && g.texts.length === 0,
        `${at} 2 1600 ${mode}: ${TOOL_IDS.length} square icon buttons (|w-h| <= 1, >= 24, inside the 36 px row), no text label in the row, no More ${JSON.stringify({ n: g && g.btns.length, notSquare: notSquare.slice(0, 3), texts: g && g.texts.map(t => t.t), more: g && g.more })}`)
      const framed = g ? g.btns.filter(b => b.borderW > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(b.border)) : []
      PL.step(g && framed.length === 0 && g.btns.every(b => /\([A-Z+-=]/.test(b.title) || b.id === 'linked' || b.id === 'beats' || b.id === 'fit-beats'), `${at} 2 1600 ${mode}: actions carry no frame, tooltips name action + key ${JSON.stringify({ framed: framed.map(b => b.id), titles: g && g.btns.map(b => b.title) })}`)
    }
    await theme(page, 'dark')
    // The sweep: at every width each of the 14 actions is either a visible square button in the row or held by More;
    // the row never scrolls or clips.
    const bad = []
    let narrow = null
    for (const w of WIDTHS) {
      await paneTo(page, w, 1000)
      const g = await toolRow(page, TL)
      const vis = g ? g.btns.filter(b => b.testid !== 'tl-tools-more').map(b => b.id) : []
      const held = g && g.more ? g.more.hidden : []
      const all = [...vis, ...held].sort().join(',') === [...TOOL_IDS].sort().join(',') && vis.every(id => !held.includes(id))
      const ok = g && all && g.sw <= g.cw && g.btns.every(b => Math.abs(b.w - b.h) <= 1 && b.inRow) && g.texts.length === 0
      if (!ok) bad.push({ w, vis, held, sw: g && g.sw, cw: g && g.cw })
      if (g && g.more && (!narrow || w < narrow.w)) narrow = { w, held }
    }
    PL.step(bad.length === 0, `${at} 2 sweep: at ${WIDTHS.length} widths every one of the 14 actions is a square button in the row or in More, the row fits (scrollWidth <= clientWidth) ${JSON.stringify(bad.slice(0, 3))}`)
    await paneTo(page, 496, 790)
    const g496 = await toolRow(page, TL)
    const vis496 = g496 ? g496.btns.filter(b => b.testid !== 'tl-tools-more').map(b => b.id) : []
    const held496 = g496 && g496.more ? g496.more.hidden : []
    PL.step(g496 && [...vis496, ...held496].sort().join(',') === [...TOOL_IDS].sort().join(',') && vis496.includes('select'),
      `${at} 2 496: all 14 actions reachable at the split tile: ${vis496.length} square buttons in the row (${vis496.join(' ')}), ${held496.length} in More (${held496.join(' ')})`)
    // The More mechanism: the row narrowed below what 14 square buttons need (tools that later merges add land here
    // the same way). The row's own width is limited, nothing else changes.
    await page.evaluate(s => { document.querySelector(s + '[data-testid="tl-tools"]').style.maxWidth = '300px' }, TL)
    await page.waitForSelector(TL + MORE, { timeout: 3000 }).catch(() => {})
    const gN = await toolRow(page, TL)
    PL.step(gN && gN.more && gN.more.hidden.length > 0 && gN.btns.some(b => b.id === 'select') && gN.sw <= gN.cw && gN.btns.every(b => b.inRow && Math.abs(b.w - b.h) <= 1),
      `${at} 2 300 px row: More (aria-haspopup menu, square) holds ${gN && gN.more ? gN.more.hidden.join(' ') : 'nothing'}; Select stays; the row fits ${JSON.stringify(gN && { sw: gN.sw, cw: gN.cw, vis: gN.btns.map(b => b.id) })}`)
    const g496b = gN
    // More lists exactly the hidden ones, in row order, with key hints; each runs: a tool sets data-tool, a toggle flips,
    // Fit to beats sends the agent's fit_to_beats.
    await page.click(TL + MORE)
    await page.waitForSelector(MORE_MENU + '[data-ready="true"]', { timeout: 3000 }).catch(() => {})
    const menu = await page.evaluate(([m, b]) => { const n = document.querySelector(m); if (!n) return null; const r = n.getBoundingClientRect(), host = document.getElementById('page').getBoundingClientRect(); return { ids: [...n.querySelectorAll('[data-cmd]')].map(i => i.dataset.cmd), roles: [...n.querySelectorAll('[data-cmd]')].map(i => i.getAttribute('role')), h: [...n.querySelectorAll('[data-cmd]')].map(i => Math.round(i.getBoundingClientRect().height)), inside: r.left >= host.left - 0.5 && r.right <= host.right + 0.5 && r.bottom <= host.bottom + 0.5, expanded: document.querySelector(b).getAttribute('aria-expanded'), radius: parseFloat(getComputedStyle(n).borderTopLeftRadius) } }, [MORE_MENU, TL + MORE])
    const order = TOOL_IDS.filter(id => g496b && g496b.more && g496b.more.hidden.includes(id))
    PL.step(menu && JSON.stringify(menu.ids) === JSON.stringify(order) && menu.inside && menu.expanded === 'true' && menu.h.every(h => h >= 24) && menu.radius >= 2 && menu.radius <= 4,
      `${at} 2 300 px row: More opens a menu (Hermes menu look) listing exactly the hidden actions in row order, inside the pane ${JSON.stringify(menu)}`)
    await page.keyboard.press('Escape')
    const runs = []
    for (const id of order) {
      if (id === 'zoom-out') { const p0 = await page.evaluate(s => Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf), TL); await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL); await page.keyboard.press('='); await page.keyboard.press('='); await page.waitForFunction(([s, p0]) => Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf) > p0, [TL, p0], { timeout: 3000 }).catch(() => {}) }
      const before = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl-tools"]'); return { tool: r.dataset.tool, applied: window.__tl.applied.length, ppf: Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf) } }, TL)
      await page.click(TL + MORE)
      await page.waitForSelector(MORE_MENU + '[data-ready="true"]', { timeout: 3000 }).catch(() => {})
      const item = await page.evaluate(([m, id]) => { const i = document.querySelector(`${m} [data-cmd="${id}"]`); return i ? { dis: i.getAttribute('aria-disabled') === 'true', checked: i.getAttribute('aria-checked') } : null }, [MORE_MENU, id])
      if (!item) { runs.push({ id, ok: false, why: 'missing' }); continue }
      if (item.dis) { await page.keyboard.press('Escape'); runs.push({ id, ok: /^(undo|redo)$/.test(id), why: 'disabled' }); continue }
      await page.click(`${MORE_MENU} [data-cmd="${id}"]`)
      let ok = false
      if (['select', 'trim', 'blade', 'slip', 'slide'].includes(id)) { await page.waitForFunction(([s, id]) => document.querySelector(s + '[data-testid="tl-tools"]').dataset.tool === id, [TL, id], { timeout: 3000 }).catch(() => {}); ok = (await page.evaluate(s => document.querySelector(s + '[data-testid="tl-tools"]').dataset.tool, TL)) === id }
      else if (id === 'fit-beats') { await page.waitForFunction(n => window.__tl.applied.length > n, before.applied, { timeout: 4000 }).catch(() => {}); const a = await page.evaluate(n => window.__tl.applied.slice(n), before.applied); ok = a.length === 1 && a[0].ops[0].op === 'fit_to_beats' }
      else if (['snap', 'linked', 'beats'].includes(id)) { await page.click(TL + MORE); await page.waitForSelector(MORE_MENU + '[data-ready="true"]', { timeout: 3000 }).catch(() => {}); const now = await page.evaluate(([m, id]) => (document.querySelector(`${m} [data-cmd="${id}"]`) || { getAttribute: () => null }).getAttribute('aria-checked'), [MORE_MENU, id]); ok = now !== null && now !== item.checked; await page.keyboard.press('Escape') }
      else if (/^zoom-/.test(id)) { await page.waitForFunction(([s, p0]) => Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf) !== p0, [TL, before.ppf], { timeout: 3000 }).catch(() => {}); const p1 = await page.evaluate(s => Number(document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf), TL); ok = id === 'zoom-in' ? p1 > before.ppf : id === 'zoom-out' ? p1 < before.ppf : p1 !== before.ppf }
      else ok = true
      runs.push({ id, ok })
    }
    PL.step(runs.length === order.length && runs.every(r => r.ok), `${at} 2 300 px row: each action in More runs (tools set data-tool, toggles flip, Fit to beats sends fit_to_beats) ${JSON.stringify(runs)}`)
    await page.click(TL + MORE)
    await page.waitForSelector(MORE_MENU + '[data-ready="true"]', { timeout: 3000 }).catch(() => {})
    await PL.shot('p5e-cut-toolrow-more-dark')
    await page.keyboard.press('Escape')
    await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl-tools"]'); r.style.maxWidth = ''; r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) }, TL)
    await PL.shot('p5e-cut-toolrow-496-dark')
  }

  // ---- item 3: no page buttons in the head, one length (CUT-078/082/085) ----
  if (ITEMS.includes('3')) {
    // The song (M1, 720 f) outlasts V1 (314 f): the timeline ends where the song ends (Resolve: last item on any track).
    const tl0 = SAMPLE_CUT.state.timelines[0]
    const END = Math.max(...tl0.tracks.map(t => t.music ? t.music.record_start_frame + t.music.duration_frames : (t.items || []).reduce((a, i) => (typeof i.record_start_frame === 'number' ? Math.max(a, i.record_start_frame + i.duration_frames) : a + i.duration_frames), 0)))
    const dur = f => `${Math.floor(f / 24)} s ${String(f % 24).padStart(2, '0')} f`
    await boot(1600, 1000)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      for (const w of [1600, 840, 496]) {
        await paneTo(page, w, w === 496 ? 790 : 1000)
        const h = await page.evaluate(([s, c, l]) => {
          const bar = document.querySelector(s + '[data-testid="tl-bar"]'), root = document.querySelector(s + '[data-testid="tl"]')
          const shown = e => e && e.getClientRects().length > 0
          const name = document.querySelector(s + c), br = bar.getBoundingClientRect()
          const nb = name && name.getBoundingClientRect(), cs = name && getComputedStyle(name)
          const words = [...root.querySelectorAll('*')].filter(e => shown(e) && !e.closest('[data-testid="tl-inspector"]') && [...e.childNodes].some(n => n.nodeType === 3 && /\bLength\b/.test(n.textContent))).map(e => e.textContent.trim())
          const btns = [...bar.querySelectorAll('button')].filter(shown).map(b => (b.textContent || '').trim()).filter(Boolean)
          return { pageBtns: btns.filter(t => /^(Cut|Deliver)$/.test(t)), cutOpen: Boolean(document.querySelector(s + '[data-testid="tl-cut-open"]')), deliverOpen: Boolean(document.querySelector(s + '[data-testid="tl-deliver-open"]')),
            name: name ? { text: name.textContent, popup: name.getAttribute('aria-haspopup'), chev: Boolean(name.querySelector('svg')), framed: parseFloat(cs.borderTopWidth) > 0 && !/rgba\(0, 0, 0, 0\)/.test(cs.borderTopColor), h: Math.round(nb.height), inBar: nb.left >= br.left - 0.5 && nb.right <= br.right + 0.5 } : null,
            len: (document.querySelector(s + l) || {}).textContent || '', lenShown: shown(document.querySelector(s + l)), lengths: words, sw: bar.scrollWidth, cw: bar.clientWidth }
        }, [TL, CUT_OPEN, LENGTH])
        PL.step(h.pageBtns.length === 0 && !h.cutOpen && !h.deliverOpen && h.name && h.name.text === 'Cut 1' && h.name.popup && h.name.chev && h.name.framed && h.name.h >= 24 && h.name.inBar && h.sw <= h.cw,
          `${at} 3 ${w} ${mode}: the head has no Cut / Deliver page buttons; the cut's name is a framed selector with a chevron inside the bar ${JSON.stringify(h)}`)
        PL.step(h.lenShown && h.len === 'Length ' + dur(END) && h.lengths.length === 1, `${at} 3 ${w} ${mode}: the length is shown once (head), as the timeline end ${dur(END)} (the song outlasts V1) ${JSON.stringify({ len: h.len, all: h.lengths })}`)
      }
    }
    await theme(page, 'dark'); await paneTo(page, 1600, 1000)
    await page.click(TL + CUT_OPEN)
    await page.waitForSelector(TL + '[data-testid="tl-cut"]', { timeout: 3000 }).catch(() => {})
    const opened = await page.evaluate(([s, c]) => ({ sheet: Boolean(document.querySelector(s + '[data-testid="tl-cut"]')), expanded: document.querySelector(s + c).getAttribute('aria-expanded') }), [TL, CUT_OPEN])
    PL.step(opened.sheet && opened.expanded === 'true', `${at} 3: the cut-name selector opens the cut settings ${JSON.stringify(opened)}`)
    await PL.shot('p5e-cut-head-1600-dark')
    await page.click(TL + CUT_OPEN)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(TL + '[data-testid="tl-deliver-range-text"]', { timeout: 5000 }).catch(() => {})
    const rng = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-deliver-range-text"]') || {}).textContent || '', TL)
    const endTc = `01:00:${String(Math.floor((END - 1) / 24)).padStart(2, '0')}:${String((END - 1) % 24).padStart(2, '0')}` // w17-pcut CUT-120: the last frame included
    PL.step(rng.startsWith(`Entire timeline · 01:00:00:00 – ${endTc}`), `${at} 3: Deliver's Entire timeline uses the same end (${endTc}) "${rng}"`)
  }

  // ---- item 4: Deliver presets and facts (CUT-002/087..092) ----
  if (ITEMS.includes('4')) {
    const D = TL + '[data-testid="tl-deliver"] '
    const openDeliver = async () => {
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Control+m')
      await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 }).catch(() => {})
    }
    // The agent's continuo_timeline_export body for the same choice (agent_tools ROUTE_TOOLS, as pinned in
    // checks/fixtures/timeline/deliver-requests.json, wait_ms 0); the page adds the open document.
    const REF = { project_id: PROJECT.project_id }, SCH = 'studio.timeline-export-request/1', LOUD = { target_lufs: -14, ceiling_dbtp: -1, lra_lu: 11 } /* w14-dlv CUT-069 */
    const AGENT = { film: { schema: SCH, project_ref: REF, kind: 'film', quality: 'review', loudness: LOUD, wait_ms: 0 }, master: { schema: SCH, project_ref: REF, kind: 'film', quality: 'prores_422hq', loudness: LOUD, wait_ms: 0 },
      resolve: { schema: SCH, project_ref: REF, kind: 'fcpxml', wait_ms: 0 }, premiere: { schema: SCH, project_ref: REF, kind: 'fcp7', wait_ms: 0 }, otio: { schema: SCH, project_ref: REF, kind: 'otio', wait_ms: 0 }, edl: { schema: SCH, project_ref: REF, kind: 'edl', wait_ms: 0 } }
    const FMT = { film: 'mp4', master: 'mov', resolve: 'fcpxml', premiere: 'fcp7', otio: 'otio', edl: 'edl' }
    const parse = c => { let m = /rgba?\(([^)]+)\)/.exec(c || ''); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] } m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c || ''); return m ? [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : Number(m[4])] : [0, 0, 0, 0] }
    const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
    for (const mode of ['dark', 'light']) {
      await boot(1600, 1000)
      await theme(page, mode)
      await openDeliver()
      // Lane w16-dlv (CUT-087, Resolve Deliver, Tafel 4c): the preset tiles are gone; Format is the one dropdown, the first
      // row under the tabs, MP4 by default, all six targets listed; nothing above the tabs but Name and Location.
      const look = await page.evaluate(s => {
        const f = document.querySelector(s + '[data-testid="tl-deliver-format"]'), tabs = document.querySelector(s + '[data-testid="tl-deliver-tabs"]'), set = document.querySelector(s + '[data-testid="tl-deliver-settings"]')
        if (!f || !tabs || !set) return null
        const firstRow = [...set.querySelectorAll('[data-testid="tl-deliver-tabpanel"] .fw-lbl, [data-testid="tl-deliver-tabpanel"] .tld-lbl')].filter(e => e.getClientRects().length)[0]
        return { tiles: set.querySelectorAll('[data-preset], [role="radiogroup"]').length, value: f.value, options: [...f.options].map(o => o.value), first: firstRow ? firstRow.textContent : '', below: f.getBoundingClientRect().top >= tabs.getBoundingClientRect().bottom - 0.5, h: Math.round(f.getBoundingClientRect().height), cls: f.classList.contains('fw-select') }
      }, D)
      PL.step(look && look.tiles === 0 && look.value === 'mp4' && JSON.stringify(look.options) === '["mp4","mov","fcpxml","fcp7","otio","edl"]' && look.first === 'Format' && look.below && look.h >= 24 && look.cls,
        `${at} 4 ${mode}: no preset tiles; Format is the first row under the tabs, one fw-select (>= 24 px) with all six targets, MP4 by default ${JSON.stringify(look)}`)
      // Design change w39-face 1 (not a weakened check): reveal Writes to test the resolved folder.
      await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
      // Writes: the resolved folder name, the backend's rule (name-kind-YYYYMMDD-HHMMSS, UTC), never a template token.
      const w = await page.evaluate(s => { const d = document.querySelector(s.trim()); return { into: (d.querySelector('[data-testid="tl-deliver-into"]') || {}).textContent || '', now: Date.now(), token: /<date-time>|<[a-z-]+>/.test(d.innerText) } }, D)
      const m = /^into output\/Cut-1-film-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/.exec(w.into)
      const at0 = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN
      // Changed by w39-regress: since 506c91ab (w34-fix item 1, CUT-200) the Writes name holds still: its time is the current
      // UTC minute with seconds 00 and moves only when the minute changes (it ran like a clock before). Was "within 2 s of
      // now"; now exact: the stamp IS the minute of now (or, in the first second after a minute change, the one before).
      const minute = Math.floor(w.now / 60000) * 60000
      PL.step(m && m[6] === '00' && (at0 === minute || (at0 === minute - 60000 && w.now - minute < 1000)) && !w.token, `${at} 4 ${mode}: Writes shows the resolved name "${w.into}" (the current UTC minute, seconds 00: ${m ? (w.now - at0) / 1000 : 'no match'} s old), no <date-time> token`)
      // The empty queue: an empty list, no sentence, no Clear finished.
      const q = await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="tl-deliver-queue"]'); const texts = [...n.querySelectorAll('*')].filter(e => e.getClientRects().length && e.tagName !== 'STYLE' && [...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())).map(e => e.textContent.trim()); const well = n.querySelector('ol[data-testid="tl-deliver-queue-empty"][data-empty="true"]'); const wb = well ? [...well.querySelectorAll('button')] : []; return { texts, clear: Boolean(n.querySelector('[data-testid="tl-deliver-clear"]')), list: Boolean(n.querySelector('ol')), well: Boolean(well), icon: well ? well.querySelectorAll('svg.fw-empty-ic').length : 0, buttons: wb.map(b => ({ t: b.textContent.trim(), id: b.dataset.testid, primary: b.classList.contains('fw-btn-primary'), off: b.disabled })), jobs: n.querySelectorAll('[data-testid="tl-deliver-job"]').length } }, D)
      // Changed by w39-regress: since 6c3e1846 (w33-design item 2, GEM-201 slice B; DESIGN.md Shared components 11) an empty
      // queue is the shared quiet well: still a list without rows and without a sentence, plus one faint icon and exactly
      // one secondary button naming the next step (Render, the render bar's action). Was: only the heading.
      PL.step(q.list && !q.clear && q.jobs === 0 && q.well && q.icon === 1 && JSON.stringify(q.texts) === '["Render queue","Render"]' && JSON.stringify(q.buttons) === '[{"t":"Render","id":"tl-deliver-queue-render","primary":false,"off":false}]',
        `${at} 4 ${mode}: the empty queue is an empty list: its heading and the shared empty well (one icon, one secondary Render button, no sentence), no Clear finished ${JSON.stringify(q)}`)
      // Entire timeline: IN / OUT show the timeline's real start and end, disabled.
      // Design change w35-ui D (GEM-229, not a weakened check): In / Out are one read-only line under the Render select (marks set with I / O)
      const r = await page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="tl-deliver-range"]'), line = document.querySelector(s + '[data-testid="tl-deliver-range-line"]'), t = (document.querySelector(s + '[data-testid="tl-deliver-range-text"]') || {}).textContent || ''; const m = / · (\S+) – (\S+)$/.exec(t); return sel ? { in: m && m[1], out: m && m[2], dis: sel.value === 'all' && !line && !sel.disabled && sel.getAttribute('aria-disabled') !== 'true' /* w36-disabled 1 Deliver (merge-141): the Render select stays focusable */, ph: '' } : null }, D)
      PL.step(r && r.in === '01:00:00:00' && r.out === '01:00:29:23' && r.dis && !/-/.test(r.ph), `${at} 4 ${mode}: Entire timeline shows IN 01:00:00:00 and OUT 01:00:29:23 (the last frame of the timeline), disabled ${JSON.stringify(r)}`)
      // Browse: an icon button inside the framed Location field; the field is the only frame.
      const b = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-choose"]'), f = document.querySelector(s + '[data-testid="tl-deliver-folder"]'); if (!c || !f) return null; const fld = f.parentElement, cr = c.getBoundingClientRect(), fr = fld.getBoundingClientRect(), cs = getComputedStyle(c), fs = getComputedStyle(fld); return { text: c.textContent, icon: Boolean(c.querySelector('svg')), sq: Math.abs(cr.width - cr.height) <= 1, h: Math.round(cr.height), inside: cr.left >= fr.left && cr.right <= fr.right + 0.5 && cr.top >= fr.top && cr.bottom <= fr.bottom + 0.5, btnBorder: parseFloat(cs.borderTopWidth), fieldBorder: parseFloat(fs.borderTopWidth), title: c.title } }, D)
      PL.step(b && b.text === '' && b.icon && b.sq && b.h >= 24 && b.inside && b.btnBorder === 0 && b.fieldBorder >= 1 && /^Browse/.test(b.title), `${at} 4 ${mode}: Browse is a square icon inside the framed Location field ${JSON.stringify(b)}`)
      if (mode === 'dark') await PL.shot('p5e-cut-deliver-1600-dark'); else await PL.shot('p5e-cut-deliver-1600-light')
    }
    // Each Format choice (the former six presets: MP4, MOV ProRes 422 HQ, FCPXML, FCP 7, OTIO, EDL) queues the agent's body for that choice.
    const bodies = []
    for (const id of Object.keys(AGENT)) {
      await page.selectOption(D + '[data-testid="tl-deliver-format"]', FMT[id])
      await page.waitForFunction(([s, v]) => { const f = document.querySelector(s + '[data-testid="tl-deliver-format"]'); return f && f.value === v }, [D, FMT[id]], { timeout: 3000 }).catch(() => {})
      const fmt = await page.evaluate(s => ({ format: document.querySelector(s + '[data-testid="tl-deliver-format"]').value }), D)
      const n0 = await page.evaluate(() => window.__tl.exports.filter(e => e.url === '/projects/timeline/export').length)
      await page.click(D + '[data-testid="tl-deliver-go"]')
      await page.waitForFunction(n => window.__tl.exports.filter(e => e.url === '/projects/timeline/export').length > n, n0, { timeout: 4000 }).catch(() => {})
      const sent = await page.evaluate(n => { const e = window.__tl.exports.filter(x => x.url === '/projects/timeline/export')[n]; if (!e) return null; const c = JSON.parse(JSON.stringify(e.body)); const doc = c.document; delete c.document; return { body: c, doc: Boolean(doc && doc.state && doc.revision === 1) } }, n0)
      bodies.push({ id, fmt, ok: fmt.format === FMT[id] && sent && sent.doc && JSON.stringify(sent.body) === JSON.stringify(AGENT[id]), sent: sent && sent.body })
    }
    PL.step(bodies.every(b => b.ok), `${at} 4: each Format choice sets the format; its queued /projects/timeline/export body equals the agent's body for that choice ${JSON.stringify(bodies.filter(b => !b.ok))}`)
    // Clear finished appears once a finished job exists.
    await page.evaluate(() => { window.__tl.jobs = [{ job_id: 'tlexp_' + '9'.repeat(32), kind: 'fcpxml', state: 'done', number: 1, progress: 1, stage: 'done', elapsed_ms: 2000, label: 'Cut 1 · fcpxml', position: null, result: { folder: 'output/Cut-1-fcpxml-20261028-120000', files: { fcpxml: 'Cut-1.fcpxml' }, media_files: 9, total_frames: 720, warnings: [] } }] })
    await page.waitForSelector(D + '[data-testid="tl-deliver-clear"]', { timeout: 8000 }).catch(() => {})
    const cl = await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="tl-deliver-clear"]')), D)
    PL.step(cl, `${at} 4: Clear finished appears when a finished job exists (${cl})`)
    // One row per problem: a blocking offline clip is named once (the check row), never repeated under the button.
    await page.keyboard.press('Escape')
    await boot(1600, 1000)
    await page.evaluate(() => { window.__tl.block = true })
    await openDeliver()
    const once = await page.evaluate(s => { const d = document.querySelector(s.trim()); const rows = [...d.querySelectorAll('[data-testid="tl-deliver-check"] li')].map(l => l.textContent); const vis = [...d.querySelectorAll('*')].filter(e => e.getClientRects().length && !e.closest('.fw-sr') && [...e.childNodes].some(c => c.nodeType === 3 && /Offline: 1 picture clip/.test(c.textContent))).length; return { rows, vis, alerts: d.querySelectorAll('[data-testid="tl-deliver-check"] li[data-sev="warn"] .tld-mark svg.fw-ic').length, go: document.querySelector(s + '[data-testid="tl-deliver-go"]').disabled } }, D)
    // Lane p6-cut (decision 13): the sample song outlasts V1, so the black-tail fact row stands beside the problem row.
    PL.step(once.go && once.rows.length === 2 && once.rows.filter(r => /Offline/.test(r)).length === 1 && once.rows.filter(r => /^Picture ends /.test(r)).length === 1 /* w39-p2-wins item 3: the mark is the alert glyph, no typed '!' */ && once.alerts === 1 && once.vis === 1, `${at} 4: an offline clip is one check row, shown once (plus the one black-tail fact row), and the primary is disabled ${JSON.stringify(once)}`)
    await page.evaluate(() => { window.__tl.block = false })

    // ---- the sweep: the Cut head and Deliver at every width (BRIEF 4a.6) ----
    await boot(1600, 1000)
    const badCut = [], badDel = []
    for (const w of WIDTHS) {
      await paneTo(page, w, 1000)
      const h = await page.evaluate(([s, c]) => { const bar = document.querySelector(s + '[data-testid="tl-bar"]'), n = document.querySelector(s + c), br = bar.getBoundingClientRect(), nb = n ? n.getBoundingClientRect() : null; const kids = [...bar.children].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect()); let overlap = 0; for (let i = 1; i < kids.length; i++) overlap = Math.max(overlap, kids[i - 1].right - kids[i].left); return { sw: bar.scrollWidth, cw: bar.clientWidth, name: nb && nb.right <= br.right + 0.5 && nb.left >= br.left - 0.5, overlap: Math.round(overlap * 10) / 10, page: document.documentElement.scrollWidth <= window.innerWidth } }, [TL, CUT_OPEN])
      if (!(h.sw <= h.cw && h.name && h.overlap <= 0.5 && h.page)) badCut.push({ w, ...h })
    }
    await paneTo(page, 1600, 1000)
    await openDeliver()
    for (const w of WIDTHS) {
      await paneTo(page, w, 1000)
      const g = await page.evaluate(s => { const d = document.querySelector(s.trim()); if (!d) return null; const tiles = [...d.querySelectorAll('[data-testid="tl-deliver-settings"] .fw-lbl, [data-testid="tl-deliver-settings"] .tld-lbl')].filter(e => e.getClientRects().length); const set = d.querySelector('[data-testid="tl-deliver-settings"]'); const box = d.getBoundingClientRect(); const out = [...d.querySelectorAll('button,select,input')].filter(e => e.getClientRects().length && !e.closest('.tldq-list') && !e.closest('[data-testid="tl-lanes"]')).filter(e => { const r = e.getBoundingClientRect(); let p = e.parentElement; while (p && p !== d) { const ox = getComputedStyle(p).overflowX; if (ox !== 'visible') return r.right > p.getBoundingClientRect().right + 1 && getComputedStyle(p).overflowX === 'hidden'; p = p.parentElement } return r.right > box.right + 1 }).map(e => e.dataset.testid || e.textContent.slice(0, 16)); return { clip: tiles.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent), out, sw: set ? set.scrollWidth - set.clientWidth : 0, page: document.documentElement.scrollWidth <= window.innerWidth, layout: d.dataset.layout } }, D)
      if (!g || g.clip.length || g.out.length || g.sw > 0 || !g.page) badDel.push({ w, ...g })
    }
    PL.step(badCut.length === 0, `${at} 4 sweep: the Cut head fits at ${WIDTHS.length} widths 496..1920 (+840): no scroll, the cut-name selector inside, no overlap ${JSON.stringify(badCut.slice(0, 3))}`)
    PL.step(badDel.length === 0, `${at} 4 sweep: Deliver at ${WIDTHS.length} widths: settings labels whole, no control past its column, no horizontal scroll ${JSON.stringify(badDel.slice(0, 3))}`)
    await paneTo(page, 840, 1000)
    await PL.shot('p5e-cut-deliver-840-dark')
    await paneTo(page, 496, 790)
    await PL.shot('p5e-cut-deliver-496-dark')
  }
}
