'use strict'
// Film Suite page-live section W14Dlv (lane w14-dlv; run alone with --only W14Dlv): Deliver hands over by the standards.
// - GEM-066 one job per click (Resolve's render queue: one job per "Add to Render Queue" press; an identical press
//   while that job still waits shows it instead of a duplicate): a double click sends ONE request and makes one job;
//   Ctrl+Enter with the same settings + range selects the existing job and sends nothing.
// - GEM-087 Deliver panels (owner decision D-1 Tafel 3; in-product reference: Image's usePaneWidths + PaneSplitters):
//   added by item 6 below.
// The backend is faked as timeline-deliver.cjs fakes it: /projects/timeline/export answers the waiting/running job of
// the same request key (export_jobs.ExportJobs.start), /export/queue lists the jobs, /export/check passes.
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w14
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-02T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export') {
        T.posts.push(JSON.parse(JSON.stringify(body)))
        await new Promise(resolve => { T.release.push(resolve) }) // the add request stays in flight until the step releases it
        const key = JSON.stringify([body.kind, body.quality, body.range, body.folder, body.name, body.loudness, body.document && body.document.revision])
        let j = T.jobs.find(x => x.key === key && (x.state === 'waiting' || x.state === 'running'))
        if (!j) { T.number += 1; j = { key, job_id: 'tlexp_' + String(T.number).repeat(32).slice(0, 32), kind: body.kind, quality: body.quality, number: T.number, state: T.jobs.some(x => x.state === 'running') ? 'waiting' : 'running', progress: 0.1, stage: 'film', elapsed_ms: 1000, label: 'Cut 1 · ' + body.kind, position: null }; T.jobs.push(j) }
        const { key: _k, ...snap } = j
        return { schema: 'studio.timeline-export-job/1', ...snap }
      }
      if (T && url === '/projects/timeline/export/queue') {
        const waiting = T.jobs.filter(j => j.state === 'waiting')
        return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs.map(({ key, ...j }) => ({ ...j, position: j.state === 'waiting' ? waiting.indexOf(T.jobs.find(x => x.job_id === j.job_id)) + 1 : null })), running: (T.jobs.find(j => j.state === 'running') || {}).job_id || null, waiting: waiting.length }
      }
      if (T && url === '/projects/timeline/export/status') { const j = T.jobs.find(x => x.job_id === body.job_id); if (!j) return { error: { code: 'job_unknown', message: 'Export job is unknown' } }; const { key, ...snap } = j; return snap }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__w14 = { revision: 4, state, posts: [], jobs: [], number: 0, release: [] } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 914 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  }
  const openDeliver = async () => {
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    // Design change w35-ui item 12 (Deliver's add is pending while the source check runs, not a weakened check): the
    // press waits until the check has answered (no data-pending), as an artist's press would land
    await page.waitForSelector(D + '[data-testid="tl-deliver-go"]:not([disabled]):not([data-pending])', { timeout: 8000 })
  }
  const state = () => page.evaluate(s => ({
    posts: window.__w14.posts.length, pending: window.__w14.release.length, jobs: window.__w14.jobs.length,
    rows: [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => ({ n: j.dataset.number, st: j.dataset.state, mark: j.dataset.mark === '1' })),
    go: (document.querySelector(s + '[data-testid="tl-deliver-go"]') || {}).textContent || ''
  }), D)
  const release = () => page.evaluate(() => { const r = window.__w14.release.splice(0); for (const fn of r) fn() })

  // ---- Item 5 (GEM-066): one job per click ----
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp)
    await openDeliver()
    // A double click inside one task (no render in between, so the disabled attribute cannot stop the second press).
    await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-deliver-go"]'); b.click(); b.click() }, D)
    await page.waitForFunction(() => window.__w14.posts.length >= 1)
    const during = await state()
    await release()
    await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="tl-deliver-job"]').length >= 1 && window.__w14.release.length === 0, D)
    await page.waitForFunction(s => /Show Job/.test((document.querySelector(s + '[data-testid="tl-deliver-go"]') || {}).textContent || ''), D)
    await release()
    const after = await state()
    PL.step(during.posts === 1 && after.posts === 1 && after.jobs === 1 && after.rows.length === 1,
      `W14 ${W}: two presses while the add request is in flight (a double click inside one task) send one request and makes one job (requests in flight ${during.posts}, after ${after.posts}; jobs ${after.jobs}, rows ${JSON.stringify(after.rows)})`)
    // The same settings + range again while the job still renders: the existing job is selected, nothing is sent.
    await page.focus(D + '[data-testid="tl-deliver-go"]')
    await page.keyboard.press('Control+Enter')
    // Signal: either a second request is in flight (a duplicate) or the existing job row carries the selection mark.
    await page.waitForFunction(s => window.__w14.posts.length >= 2 || [...document.querySelectorAll(s + '[data-testid="tl-deliver-note"]')].some(e => /already render as Job 1/.test(e.textContent)), D)
    await release()
    const again = await state()
    PL.step(again.posts === 1 && again.jobs === 1 && again.rows.length === 1 && again.rows[0].mark && /Show Job 1/.test(again.go),
      `W14 ${W}: Add again with identical settings (Ctrl+Enter) keeps one job and selects it (requests ${again.posts}, rows ${JSON.stringify(again.rows)}, button "${again.go}")`)
    if (W === 1600) await PL.shot('w14-dlv-one-job-1600')
  }

  // ---- Item 6 (GEM-087, D-1 Tafel 3): Render settings and Render queue are draggable like Image's panels ----
  // Reference: Image's usePaneWidths + PaneSplitters (src/shared/ui/components/panes.js): limits inspector 220-520,
  // dock 200-480, the work keeps >= 40 % of the page, double-click resets, arrows 8 px (Shift 32), stored per pane.
  const KEYS = { set: 'filmSuite.deliver.settingsWidth', queue: 'filmSuite.deliver.queueWidth' }
  const SPL = { set: D + '[data-testid="tl-deliver-split-set"]', queue: D + '[data-testid="tl-deliver-split-queue"]' }
  const geo = () => page.evaluate(([s, keys]) => {
    const r = sel => { const e = document.querySelector(s + sel); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), w: Math.round(b.width), r: Math.round(b.right) } }
    const sp = id => { const e = document.querySelector(s + `[data-testid="${id}"]`); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { cx: Math.round(b.left + b.width / 2), cy: Math.round(b.top + b.height / 2), w: Math.round(b.width), now: Number(e.getAttribute('aria-valuenow')), min: Number(e.getAttribute('aria-valuemin')), max: Number(e.getAttribute('aria-valuemax')), title: e.title, label: e.getAttribute('aria-label'), role: e.getAttribute('role') } }
    return { box: r(''), set: r('[data-testid="tl-deliver-settings"]'), mid: r('[data-testid="tl-deliver-mid"]'), queue: r('[data-testid="tl-deliver-queue"]'),
      sSet: sp('tl-deliver-split-set'), sQueue: sp('tl-deliver-split-queue'), stored: { set: (window.__storage || {})[keys.set], queue: (window.__storage || {})[keys.queue] } }
  }, [D, KEYS])
  const settle = () => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'))
  const drag = async (sel, dx) => {
    const b = await page.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + dx / 2, b.y); await page.mouse.move(b.x + dx, b.y); await page.mouse.up()
    await settle()
  }
  await boot({ width: 1600, height: 1000 })
  await openDeliver()
  let g = await geo()
  PL.step(Boolean(g.sSet && g.sQueue) && g.sSet.role === 'separator' && g.set.w === 300 && g.queue.w === 320 && Math.abs(g.sSet.cx - g.set.r) <= 4 && Math.abs(g.sQueue.cx - g.queue.x) <= 4 && /Reset \(double-click\)/.test(g.sSet.title) && /Reset \(double-click\)/.test(g.sQueue.title),
    `W14 panels 1600: a drag handle on the Render settings edge and the Render queue edge, defaults 300 / 320 px, tooltips name the action ${JSON.stringify({ set: g.set, queue: g.queue, sSet: g.sSet, sQueue: g.sQueue })}`)
  if (g.sSet && g.sQueue) {
    await drag(SPL.set, 80); g = await geo()
    const a = { set: g.set.w, stored: g.stored.set, mid: g.mid.x }
    await drag(SPL.set, 600); g = await geo()
    const b = { set: g.set.w, max: g.sSet.max, mid: g.mid.w, box: g.box.w }
    PL.step(a.set === 380 && a.stored === 380 && a.mid === 380 && b.set === 520 && b.max === 520 && b.mid >= Math.floor(b.box * 0.4),
      `W14 panels 1600: dragging the settings edge 80 px widens it to 380 px (stored ${a.stored}); dragging far stops at the shared limit 520 px and the cut keeps ${b.mid} of ${b.box} px (>= 40 %) ${JSON.stringify({ a, b })}`)
    await page.dblclick(SPL.set); await settle(); g = await geo()
    const reset = { set: g.set.w, stored: g.stored.set }
    await page.focus(SPL.set); await page.keyboard.press('ArrowRight'); await settle()
    const k1 = (await geo()).set.w
    await page.keyboard.press('Shift+ArrowRight'); await settle()
    const k2 = (await geo()).set.w
    await page.keyboard.press('ArrowLeft'); await settle()
    const k3 = (await geo()).set.w
    PL.step(reset.set === 300 && (reset.stored === null || reset.stored === undefined) && k1 === 308 && k2 === 340 && k3 === 332,
      `W14 panels 1600: double-click restores 300 px (stored ${reset.stored}); ArrowRight +8 (${k1}), Shift+ArrowRight +32 (${k2}), ArrowLeft -8 (${k3})`)
    await drag(SPL.queue, -60); g = await geo()
    const q1 = { queue: g.queue.w, x: g.queue.x, stored: g.stored.queue }
    await drag(SPL.queue, 400); g = await geo()
    const q2 = { queue: g.queue.w, min: g.sQueue.min }
    PL.step(q1.queue === 380 && q1.stored === 380 && q1.x === 1220 && q2.queue === 200 && q2.min === 200,
      `W14 panels 1600: dragging the queue edge 60 px left widens the Render queue to 380 px (stored ${q1.stored}); dragging right stops at the shared minimum 200 px ${JSON.stringify({ q1, q2 })}`)
    await drag(SPL.queue, -140); await settle()
    const kept = await geo()
    // Page switch: Deliver closes (Esc) and opens again; then a restart (the plugin mounts again on the same storage).
    await page.keyboard.press('Escape'); await page.waitForSelector(D, { state: 'detached' })
    await openDeliver(); const back = await geo()
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__w14 = { revision: 4, state, posts: [], jobs: [], number: 0, release: [] } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 915 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await openDeliver(); const restarted = await geo()
    PL.step(kept.set.w === 332 && kept.queue.w === 340 && back.set.w === 332 && back.queue.w === 340 && restarted.set.w === 332 && restarted.queue.w === 340 && restarted.stored.set === 332 && restarted.stored.queue === 340,
      `W14 panels: the widths survive closing Deliver (${back.set.w} / ${back.queue.w}) and a restart (${restarted.set.w} / ${restarted.queue.w}), stored as ${JSON.stringify(restarted.stored)} under ${JSON.stringify(KEYS)}`)
    await PL.shot('w14-dlv-panels-dragged-1600')
  }
  // Below 900 px the page collapses as before: no handle (the split tile 496 and the split width 860).
  for (const vp of [{ width: 860, height: 900 }, { width: 496, height: 790 }]) {
    await boot(vp)
    await openDeliver()
    const n = await geo()
    PL.step(!n.sSet && !n.sQueue, `W14 panels ${vp.width}: no drag handle below 900 px ${JSON.stringify({ sSet: n.sSet, sQueue: n.sQueue, box: n.box })}`)
  }

  // ---- Width sweep (brief 4a.6): 496-1920 in 40 px steps + the split tile (840): nothing clipped, no page scroll, no overlap ----
  await boot({ width: 1600, height: 1000 })
  await openDeliver()
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const widths = []
  for (let w = 496; w <= 1920; w += 40) widths.push(w)
  widths.push(840)
  const bad = []
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 }); await frames(); await settle()
    const m = await page.evaluate(s => {
      const d = document.querySelector(s.trim()); if (!d) return { missing: true }
      const r = e => e && e.getBoundingClientRect()
      const set = r(d.querySelector('[data-testid="tl-deliver-settings"]')), mid = r(d.querySelector('[data-testid="tl-deliver-mid"]')), q = r(d.querySelector('[data-testid="tl-deliver-queue"]'))
      const wide = d.dataset.layout === 'wide'
      const clipped = [...d.querySelectorAll('.tld-lbl')].filter(e => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)
      return { layout: d.dataset.layout, page: document.documentElement.scrollWidth > document.documentElement.clientWidth, overlap: wide ? (set.right > mid.left + 1 || mid.right > q.left + 1) : false, inside: d.scrollWidth <= d.clientWidth + 1, clipped, handles: d.querySelectorAll('[role="separator"]').length, dw: Math.round(d.getBoundingClientRect().width) }
    }, D)
    const okW = !m.missing && !m.page && !m.overlap && m.inside && !m.clipped.length && (m.dw >= 900 || m.handles === 0)
    if (!okW) bad.push({ w, ...m })
  }
  PL.step(bad.length === 0, `W14 sweep: Deliver at ${widths.length} widths (496-1920 / 40 px + 840): no page scroll, no column overlap, no clipped label, no handle below 900 px ${JSON.stringify(bad)}`)
}

