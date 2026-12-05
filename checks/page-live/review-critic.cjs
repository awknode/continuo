'use strict'
// Film Suite page-live section W35Crit (--only W35Crit): lane w35-ui items 8+, the independent reviewer's measured
// defects on install-139 (a review report). W35C_ITEMS picks items (default all).
// W35_SHOTS=<dir> writes one crop per item and size (W35_TAG before|after). Conditions only, no fixed waits.
const path = require('path')

module.exports = PL => async () => {
  const page = PL.page, at = 'W35Crit'
  const ITEMS = (process.env.W35C_ITEMS || '8,9,10,11,12,13,14,15').split(',')
  const SHOTS = process.env.W35_SHOTS || null
  const TAG = process.env.W35_TAG || 'after'
  const crop = async (name, sel) => {
    if (!SHOTS) return
    PL.fs.mkdirSync(SHOTS, { recursive: true })
    const box = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(innerWidth - Math.max(0, r.left), r.width), height: Math.min(innerHeight - Math.max(0, r.top), r.height) } }, sel)
    if (box && box.width > 2 && box.height > 2) await page.screenshot({ path: path.join(SHOTS, `${name}-${TAG}.png`), clip: box })
  }
  const SIZES = [{ tag: '1456', w: 1456, h: 900, frame: null }, { tag: '496', w: 496, h: 900, frame: { w: 496, h: 900 } }]
  const size = async s => { PL.frame = s.frame; await page.setViewportSize(s.frame ? { width: s.w + 960, height: s.h } : { width: s.w, height: s.h }) }
  const wait = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false)
  const SH = '[data-slot="shoot"] '
  const pick = require('./video-pick.cjs')(() => page, SH)

  // The Video page on MiniMax H3 Frames with N stills added through "Add images" (spread by the editor).
  const videoFrames = async (s, n) => {
    await size(s)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } })
    PL.shootLive = true
    await PL.install('full')
    await PL.decideNoProject()
    await wait(q => Boolean(document.querySelector(q + '[data-testid="fsh"]')), SH)
    await page.evaluate(() => { window.__picks = []; window.__pickList = null; window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickList || [] }
      const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#4a8'; g.fillRect(0, 0, 64, 36); const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url })
    await pick.pickProvider('comfyui-local').catch(() => {})
    await pick.choose(SH + '[data-testid="fsh-target"]', 'minimax-h3-frames-v1').catch(() => {})
    await wait(q => Boolean(document.querySelector(q + '[data-testid="fsh-kf-tl"]')), SH)
    await page.evaluate(n => { window.__pickList = Array.from({ length: n }, (_, i) => `D:/h3/still-${i + 1}.png`) }, n)
    await page.locator(SH + '[data-testid="fsh-work"] ' + require('../lib/video-ui.cjs').KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
    await wait(([q, n]) => document.querySelectorAll(q + '[data-testid="fsh-kf-marker"]').length >= n, [SH, n])
  }

  // ---- Item 8 (#1, P1): keyframe markers never overlap and each is hit by its own centre ----
  if (ITEMS.includes('8')) {
    for (const s of SIZES) {
      await videoFrames(s, 10)
      // the reviewer's case: markers close together (frames 0, 2, 4 ... packed at the start of the take)
      for (let i = 1; i <= 10; i++) {
        await page.locator(SH + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').nth(i - 1).click({ timeout: 3000 }).catch(() => null)
        await page.fill(SH + `[data-testid="fsh-work"] input[aria-label="Keyframe ${i} position in frames"]`, String((i - 1) * 2), { timeout: 3000 }).catch(() => null)
        await page.keyboard.press('Enter').catch(() => {})
      }
      await wait(q => { const f = [...document.querySelectorAll(q + '[data-testid="fsh-kf-marker"]')].map(e => Number(e.dataset.frame)); return f.length === 10 && f.filter(x => x <= 18).length >= 8 }, SH, 5000)
      const m = await page.evaluate(q => {
        const els = [...document.querySelectorAll(q + '[data-testid="fsh-kf-marker"]')]
        const boxes = els.map(e => { const r = e.getBoundingClientRect(); return { f: e.dataset.frame, l: r.left, r: r.right, t: r.top, b: r.bottom } })
        const overlaps = []
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b && b.t < a.b) overlaps.push(`${a.f}/${b.f}`) }
        const misses = els.map((e, i) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit && hit.closest('[data-testid="fsh-kf-marker"]') === e ? null : boxes[i].f }).filter(x => x !== null)
        const lane = document.querySelector(q + '[data-testid="fsh-kf-tl"]').getBoundingClientRect()
        const outside = boxes.filter(b => b.l < lane.left - 0.5 || b.r > lane.right + 0.5).map(b => b.f)
        return { n: boxes.length, overlaps, misses, outside, w: boxes.map(b => Math.round(b.r - b.l)) }
      }, SH)
      PL.step(m.n === 10 && m.overlaps.length === 0 && m.misses.length === 0 && m.outside.length === 0, `${at} 8 ${s.tag} (critic #1): 10 keyframes at frames 0-18: no two markers overlap, each marker's centre hits itself, all inside the lane ${JSON.stringify(m)}`)
      if (SHOTS) await crop(`item8-kf-${s.tag}`, SH + '[data-testid="fsh-kf-tl"]')
    }
  }

  // ---- Item 10 (#4 + run-1 CRT-001): the keyframe ruler's timecodes never collide (measured text boxes, first and
  // last included), at 1456 and 496, for 5 s and 15 s takes ----
  if (ITEMS.includes('10')) {
    for (const s of SIZES) {
      await videoFrames(s, 2)
      for (const secs of ['5', '15', '2']) {
        await page.fill(SH + '[data-testid="fsh-ctl-duration_seconds"]', secs, { timeout: 3000 }).catch(() => null)
        await page.keyboard.press('Tab').catch(() => {})
        await wait(q => document.querySelectorAll(q + '[data-testid="fsh-kf-rl"]').length >= 2, SH, 4000)
        const r = await page.evaluate(q => {
          const ls = [...document.querySelectorAll(q + '[data-testid="fsh-kf-rl"]')].map(e => { const b = e.getBoundingClientRect(); return { t: e.textContent, l: b.left, r: b.right } })
          const ruler = document.querySelector(q + '[data-testid="fsh-kf-ruler"]').getBoundingClientRect()
          const hits = []
          for (let i = 1; i < ls.length; i++) if (ls[i].l < ls[i - 1].r + 4) hits.push(`${ls[i - 1].t}|${ls[i].t}`)
          const out = ls.filter(x => x.l < ruler.left - 0.5 || x.r > ruler.right + 0.5).map(x => x.t)
          return { n: ls.length, hits, out, labels: ls.map(x => x.t) }
        }, SH)
        PL.step(r.n >= 2 && r.hits.length === 0 && r.out.length === 0, `${at} 10 ${s.tag} ${secs} s (critic #4): ruler timecodes keep >= 4 px between measured boxes, first and last inside the ruler ${JSON.stringify(r)}`)
      }
      if (SHOTS) await crop(`item10-ruler-${s.tag}`, SH + '[data-testid="fsh-kf-ruler"]')
    }
  }

  // ---- Item 9 (#2, P1): Image Edit at 496: adjusting keeps the picture visible (Properties open, Exposure has a box,
  // and the picture's stage is not covered by the sheet: >= 35 % of the picture's box is free and on screen) ----
  if (ITEMS.includes('9')) {
    const IM = '[data-slot="image"] '
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      await page.evaluate(() => { if (window.__fake) window.__fake.edits = {} }); PL.savedEdits = null
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      await PL.install('full')
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fim-model"][data-source="catalog"]')), IM)
      await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
        window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
      await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a red apple on grey').catch(() => {})
      await page.click(IM + '[data-testid="fim-generate"]').catch(() => {})
      await wait(q => { const i = document.querySelector(q + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
      await page.click(IM + '[data-ws="edit"]').catch(() => {})
      await page.click(IM + '[data-testid="fw-emode-adjust"]').catch(() => {})
      // open Properties the way the artist does (the sheet button at 496, the dock tab when wide)
      if (s.frame) { await page.click(IM + '[data-testid="fw-sheet-btn-controls"]').catch(() => {}); await wait(q => (document.querySelector(q + '[data-testid="fim"]') || { dataset: {} }).dataset.sheet === 'controls', IM, 3000) }
      else await page.click(IM + '[data-testid="fw-dock-tab-controls"]').catch(() => {})
      await wait(q => [...document.querySelectorAll(q + '.fw-devrow, [data-control="exposure"]')].some(e => e.getBoundingClientRect().width > 0), IM, 4000)
      const v = await page.evaluate(q => {
        const R = e => e.getBoundingClientRect()
        const ex = document.querySelector(q + '[data-control="exposure"]'), exr = ex ? R(ex) : null
        const pic = document.querySelector(q + '[data-testid="fim-stage"] canvas, ' + q + '[data-testid="fim-stage"] img'), pr = pic ? R(pic) : null
        const fim = document.querySelector(q + '[data-testid="fim"]'), fr = R(fim)
        if (!pr || !pr.width) return { exposure: exr && { w: Math.round(exr.width), h: Math.round(exr.height) }, pic: null }
        // sample a 12 x 12 grid over the picture's box (inside the page): a point is free when the topmost element there is the picture's own stage
        let free = 0, all = 0
        for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { const x = pr.left + (i + 0.5) * pr.width / 12, y = pr.top + (j + 0.5) * pr.height / 12; all++
          if (x < fr.left || x > fr.right || y < fr.top || y > fr.bottom) continue
          const hit = document.elementFromPoint(x, y); if (hit && hit.closest('[data-testid="fim-stage"]')) free++ }
        return { exposure: exr && { w: Math.round(exr.width), h: Math.round(exr.height) }, pic: { w: Math.round(pr.width), h: Math.round(pr.height) }, free: Math.round(free / all * 100), sheet: fim.dataset.sheet || '' }
      }, IM)
      PL.step(Boolean(v.exposure && v.exposure.w > 0 && v.exposure.h > 0 && v.pic && v.pic.w >= 80 && v.free >= 35), `${at} 9 ${s.tag} (critic #2): Edit > Adjust with Properties open: Exposure has a box and the picture stays visible (>= 35 % of it uncovered) ${JSON.stringify(v)}`)
      if (SHOTS) await crop(`item9-edit-${s.tag}`, IM + '[data-testid="fim"]')
    }
  }
  // ---- Item 11 (#3): Previz name tags never collide. The reviewer's set: the Sample film's harbour (wide shot, 24 mm)
  // with FERRYMAN and INES blocked by the sample, and FIGURE 3 added by "+ Figure" at the centre (0, 0). Measured tag
  // boxes: no two intersect (2 px air), at 1456 and 496. ----
  if (ITEMS.includes('11')) {
    const { harness } = require('./planning-review.cjs')
    const fsx = require('fs')
    const H = harness(PL, at)
    const SS = H.SS
    const pushBefore = PL.pushEvents
    const SAMPLE = fsx.readFileSync(path.join(__dirname, '..', '..', 'backend', 'film-suite', 'dashboard', 'samples', 'sample_film', 'script.fountain'), 'utf8').replace(/\r\n/g, '\n')
      .replace('It always left at seven.\n', 'It always left at seven.\n\nWIDE ON THE PIER\n')
    await H.start()
    try {
      for (const s of SIZES) {
        const { shots, real } = await H.mount({ tag: s.tag, w: s.w, h: s.h, frame: s.frame }, { fountain: SAMPLE })
        const scene = shots[0].scene, wide = shots.find(x => x.scene === scene && /PIER/.test(x.text))
        const figures = [
          { id: 'fig-00000001', name: 'FERRYMAN', element: null, version: null, pos: [-0.6, 0], yaw: 60, pose: 'stand' },
          { id: 'fig-00000002', name: 'INES', element: null, version: null, pos: [0.6, 0], yaw: -60, pose: 'sit' },
          { id: 'fig-00000003', name: 'FIGURE 3', element: null, version: null, pos: [0, 0], yaw: 0, pose: 'stand' }]
        await H.raw('POST', '/reset', { derived: real.derived, references: [], previz: { schema: 'studio.previz/1', revision: 0, scenes: { [scene]: { floor: { w: 8, d: 8 }, overrides: {}, kept: {}, boxes: [{ id: 'bx-0000000a', name: 'Back wall', pos: [0, 1.4, -3], size: [8, 2.8, 0.15], yaw: 0 }], figures } }, proposals: [] } })
        await H.plan('/projects/shot-plan/write', { expected_revision: (await H.doc()).revision, changes: [{ shot: wide.id, details: { size: 'EWS', lens: 24, dur: 4 } }] })
        await page.evaluate(() => window.__emit('media.changed', {}))
        await H.view('previz')
        await page.click(SS + `[data-testid="previz-cell"][data-shot="${wide.id}"]`).catch(() => {})
        await wait(q => document.querySelectorAll(q + '[data-testid="previz-tag"]').length >= 3, SS, 15000)
        await H.frames()
        const r = await page.evaluate(q => {
          const b = [...document.querySelectorAll(q + '[data-testid="previz-tag"]')].map(t => { const x = t.getBoundingClientRect(); return { t: t.textContent, l: x.left, r: x.right, y0: x.top, y1: x.bottom, place: t.dataset.place } })
          const hits = []
          for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const p = b[i], o = b[j]; if (p.l < o.r + 2 && o.l < p.r + 2 && p.y0 < o.y1 + 2 && o.y0 < p.y1 + 2) hits.push(`${p.t}|${o.t}`) }
          return { n: b.length, hits, tags: b.map(x => ({ t: x.t, x: Math.round(x.l), y: Math.round(x.y0), w: Math.round(x.r - x.l), place: x.place })) }
        }, SS)
        PL.step(r.n === 3 && r.hits.length === 0, `${at} 11 ${s.tag} (critic #3): FERRYMAN, INES and FIGURE 3 in the wide: three name tags, no two boxes within 2 px of each other ${JSON.stringify(r)}`)
        if (SHOTS) await crop(`item11-previz-${s.tag}`, SS + '[data-testid="previz-view"] .fpv-stage')
      }
    } finally { PL.pushEvents = pushBefore; H.stop() }
  }
  // ---- Item 12 (#6): Deliver's "Add to render queue" is not primary and does nothing while the check says Checking…;
  // once the check answers ok it is the primary again. The check route is held open by the fake. ----
  if (ITEMS.includes('12')) {
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const T = window.__tl
        if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (T && url === '/projects/timeline/export/check') { T.checks++; await new Promise(r => { T.release = r }); return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] } }
        if (T && url === '/projects/timeline/export') { T.adds++; return { error: { code: 'x', message: 'not in this check' } } }
        if (T && url.startsWith('/projects/timeline/export')) return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts) } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [FAKE] })
      await page.evaluate(state => { window.__tl = { state, checks: 0, adds: 0, release: null } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3512 }) }, PROJECT)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
      await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } }).catch(() => {})
      await page.keyboard.press('Control+m')
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl-deliver-go"]') && window.__tl.checks > 0), D)
      const read = () => page.evaluate(q => { const b = document.querySelector(q + '[data-testid="tl-deliver-go"]'), c = document.querySelector(q + '[data-testid="tl-deliver-check"]')
        return { check: c ? c.dataset.state : null, primary: b.classList.contains('fw-btn-primary'), ariaDisabled: b.getAttribute('aria-disabled'), disabled: b.disabled, title: b.title, bg: getComputedStyle(b).backgroundColor } }, D)
      const during = await read()
      await page.click(D + '[data-testid="tl-deliver-go"]', { timeout: 2000 }).catch(() => {})
      await page.keyboard.press('Control+Enter').catch(() => {})
      const adds = await page.evaluate(() => window.__tl.adds)
      PL.step(during.check === 'running' && !during.primary && (during.ariaDisabled === 'true' || during.disabled) && /Checking/.test(during.title) && adds === 0,
        `${at} 12 ${s.tag} (critic #6): while Checking… the queue action is not primary, not actionable (click + Ctrl+Enter add nothing) and says why ${JSON.stringify({ during, adds })}`)
      if (SHOTS) await crop(`item12-deliver-${s.tag}`, D + '[data-testid="tl-deliver-foot"]')
      await page.evaluate(() => { if (window.__tl.release) window.__tl.release() })
      await wait(q => { const c = document.querySelector(q + '[data-testid="tl-deliver-check"]'); return Boolean(c && c.dataset.state === 'ok') }, D)
      const after = await read()
      PL.step(after.check === 'ok' && after.primary && after.ariaDisabled !== 'true' && !after.disabled, `${at} 12 ${s.tag} (critic #6): the check answers ok: the queue action is the primary again ${JSON.stringify(after)}`)
    }
  }
  // ---- Item 13 (#15 + #9): the Jobs popover names an export once ("Export" + "Film", never "Export Export Film"), and
  // the bulk action says what it clears: failed and cancelled rows -> "Clear failed and cancelled"; only cancelled ->
  // "Clear cancelled". ----
  if (ITEMS.includes('13')) {
    const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
    const PROJECT = { project_id: 'prj_' + 'd'.repeat(32), name: 'Harbour Demo', revision: 1 }
    const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
    const FAKE = () => { const base = window.fakeRest; const D = window.__w35j = { only: null }
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/jobs/list') { const out = await base(url, opts), n = Date.now() / 1000
          const mk = (c, state, kind, number) => ({ module: 'export', job_id: 'tlexp_' + c.repeat(32), state, raw_state: state, kind, number, label: `Harbour-Demo · ${kind}`, progress: state === 'done' ? 1 : 0.3, stage: state, position: null, settings: { kind }, result_name: null, created_at: n - 60 * number, started_at: n - 60 * number, finished_at: null, error: state === 'cancelled' ? 'The export was cancelled.' : null, reason_code: state === 'cancelled' ? 'cancelled' : null, by: 'artist', dismissed: false })
          const rows = [mk('a', 'done', 'film', 1), mk('b', 'done', 'fcpxml', 2), mk('c', 'cancelled', 'film', 3)]
          const own = D.only === 'cancelled' ? (out.jobs || []).filter(j => j.state !== 'failed' && j.state !== 'refused') : (out.jobs || [])
          return { ...out, jobs: [...rows, ...own], sources: { ...(out.sources || {}), export: 'ok' } } }
        return base(url, opts) } }
    for (const s of SIZES) {
      for (const only of [null, 'cancelled']) {
        await size(s)
        await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
        PL.shootLive = false
        await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, FAKE] })
        await page.evaluate(([p, only]) => { window.__w35j.only = only; window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3513 }) }, [PROJECT, only])
        await wait(t => Boolean(document.querySelector(t)), TOGGLE)
        await page.click(TOGGLE).catch(() => {})
        await wait(p => Boolean(document.querySelector(p + ' [data-testid="film-suite-job"][data-job-id^="tlexp_c"]')), POP)
        const r = await page.evaluate(p => {
          const rows = [...document.querySelectorAll(p + ' [data-testid="film-suite-job"]')]
          const texts = rows.filter(li => li.dataset.module === 'export').map(li => (li.querySelector('.fsp-job-title') || li).textContent.replace(/\s+/g, ' ').trim())
          const c = document.querySelector(p + ' [data-testid="film-suite-jobs-clear"]')
          return { texts, clear: c ? c.textContent.trim() : null, states: [...new Set(rows.map(li => li.dataset.state))] }
        }, POP)
        const want = only ? 'Clear cancelled' : 'Clear failed and cancelled'
        PL.step(r.texts.length >= 3 && r.texts.every(t => !/Export\s*Export/.test(t)) && r.texts.some(t => /^Export\s*Film$/.test(t)) && r.clear === want,
          `${at} 13 ${s.tag}${only ? ' only cancelled' : ''} (critic #15, #9): export rows name Export once; the bulk action reads "${want}" ${JSON.stringify(r)}`)
        if (SHOTS && !only) await crop(`item13-jobs-${s.tag}`, POP)
      }
    }
  }
  // ---- Item 14 (#20 + #11): the Cut bar reads "Frame 0 f" (a visible gap between label and number); Deliver's offline
  // row names the clip it means ("Offline: 1 picture clip · Take 2"), its tooltip the hint. ----
  if (ITEMS.includes('14')) {
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const T = window.__tl
        if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: false, blocking: 1, warnings: 0, rate: { num: 24, den: 1 }, items: [{ code: 'offline', severity: 'block', clips: ['c_2'], fix: 'locate', message: 'Offline: 1 picture clip.', hint: 'The files moved; the export refuses offline sources.' }] }
        if (T && url.startsWith('/projects/timeline/export')) return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts) } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [FAKE] })
      await page.evaluate(state => { window.__tl = { state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3514 }) }, PROJECT)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
      const bar = await page.evaluate(q => { const l = document.querySelector(q + '[data-testid="tl-frame-label"]'), n = document.querySelector(q + '[data-testid="tl-frame-no"]')
        if (!l || !n) return null
        return { text: document.querySelector(q + '[data-testid="tl-bar"]').innerText.replace(/\n/g, ' | '), gap: Math.round(n.getBoundingClientRect().left - l.getBoundingClientRect().right), shown: l.getBoundingClientRect().width > 0 } }, TL)
      PL.step(Boolean(bar) && (!bar.shown || bar.gap >= 3), `${at} 14 ${s.tag} (critic #20): the Cut bar's "Frame" and its number keep >= 3 px between them ${JSON.stringify(bar)}`)
      if (SHOTS) await crop(`item14-bar-${s.tag}`, TL + '[data-testid="tl-bar"]')
      await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } }).catch(() => {})
      await page.keyboard.press('Control+m')
      await wait(q => { const c = document.querySelector(q + '[data-testid="tl-deliver-check"]'); return Boolean(c && c.dataset.state === 'blocked') }, D)
      const row = await page.evaluate(q => { const b = document.querySelector(q + '[data-testid="tl-deliver-blocked"]'); return b ? { text: b.textContent, title: (b.closest('li') || b).title } : null }, D)
      PL.step(Boolean(row) && /Take 2/.test(row.text) && /^Offline: 1 picture clip/.test(row.text), `${at} 14 ${s.tag} (critic #11): the offline row names the clip ${JSON.stringify(row)}`)
      if (SHOTS) await crop(`item14-offline-${s.tag}`, D + '[data-testid="tl-deliver-check"]')
    }
  }
  // ---- Item 15 (#17): Image after Stop: the stage shows the picture it showed before the stopped run (never a black
  // stage with a red "Cancelled"); "Cancelled" stays a quiet pill on it. ----
  if (ITEMS.includes('15')) {
    const IM = '[data-slot="image"] '
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      await PL.install('full')
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fim-model"][data-source="catalog"]')), IM)
      await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a red apple on grey').catch(() => {})
      await page.click(IM + '[data-testid="fim-generate"]').catch(() => {})
      await wait(q => { const i = document.querySelector(q + '[data-testid="image-result"] img'); return Boolean(i && i.naturalWidth > 0) }, IM, 15000)
      const first = await page.evaluate(q => document.querySelector(q + '[data-testid="image-result"] img').src.slice(-40), IM)
      await page.evaluate(() => { const S = window.__fake; S.holdAll = true; S.cancels = []; const before = window.fakeRest
        window.fakeRest = async (url, opts) => { if (url === '/projects/image-producer/cancel') { const b = (opts && opts.body) || {}; S.cancels.push(b); return { schema: 'studio.image-producer-operation/1', kind: 'image_producer_cancel_result', owner_scope: b.owner_scope, image_producer_job_id: b.image_producer_job_id, state: 'cancelled' } }
          if (url === '/projects/image-producer/status' && S.cancels.length) { const b = (opts && opts.body) || {}; return { image_producer_job_id: b.image_producer_job_id, state: 'cancelled' } }
          return before(url, opts) } })
      await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a stoppable pear').catch(() => {})
      await page.click(IM + '[data-testid="fim-generate"]').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fim-stop"]')), IM)
      await page.click(IM + '[data-testid="fim-stop"]').catch(() => {})
      await wait(q => !document.querySelector(q + '[data-testid="fim-stop"]') && window.__fake.cancels.length > 0, IM)
      await wait(q => { const i = document.querySelector(q + '[data-testid="image-result"] img'); return Boolean(i && i.naturalWidth > 0) }, IM, 5000)
      const r = await page.evaluate(q => { const box = document.querySelector(q + '[data-testid="image-result"]'), img = box && box.querySelector('img'), st = document.querySelector(q + '[data-testid="fim-stage-status"]'), pill = box && box.querySelector('.fim-pill')
        return { img: Boolean(img && img.naturalWidth > 0), src: img ? img.src.slice(-40) : null, status: st ? st.textContent : null, pill: pill ? pill.textContent : null } }, IM)
      await page.evaluate(() => { window.__fake.holdAll = false })
      PL.step(r.img && r.src === first && r.pill === 'Cancelled' && !r.status, `${at} 15 ${s.tag} (critic #17): after Stop the stage shows the previous picture again, "Cancelled" a quiet pill on it ${JSON.stringify(r)}`)
      if (SHOTS) await crop(`item15-image-${s.tag}`, IM + '[data-testid="fim"]')
    }
  }
  // ---- Item B (coverage3 "not reachable" → finding): the Audio Edit inspector shows no dead "Song map · none" row: without
  // a map there is no Song map section; with one it reads "N of M lanes". ----
  if (ITEMS.includes('B')) {
    const SHh = '[data-slot="shoot"] '
    const mapFake = () => { const base = window.fakeRest, tr = (id, name, kind, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'rms-librosa', version: '0.11.0' }, confidence: 1, data })
      const map = { schema: 'studio.song-map/1', track_sha256: 'b'.repeat(64), engine_sha256: 'e'.repeat(64), lyrics_sha256: null, duration: 30, clock: { unit: 'seconds', beats: [], downbeats: [], bars: [], bar_rule: '' }, tracks: [tr('sections', 'Sections', 'spans', []), tr('loudness_mix', 'Level', 'curve', { hop_s: 1, unit: 'dBFS', values: Array.from({ length: 30 }, () => -20) })] }
      window.fakeRest = async (url, opts = {}) => url.startsWith('/music/song-map?') ? { ok: true, schema: 'studio.song-map/1', track_sha256: map.track_sha256, map, engine: { installed: true, engine_sha256: map.engine_sha256 }, job: null } : base(url, opts) }
    for (const withMap of [false, true]) {
      PL.frame = null
      await page.setViewportSize({ width: 1456, height: 900 })
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      await PL.install('full')
      await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
      if (withMap) await page.evaluate(mapFake)
      await PL.decideNoProject()
      await page.click('[data-seg="music"]').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fmu"]')), SHh)
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
      await require('./audio-edit-open-song.cjs')(page, SHh)
      await wait(q => { const e = document.querySelector(q + '[data-testid="mpro"]'); return Boolean(e && e.dataset.analysis === 'done' && document.querySelector(q + '[data-testid="fmu-aside"] [data-blk="stems"]')) }, SHh, 15000)
      if (withMap) await wait(q => /lanes/.test((document.querySelector(q + '[data-testid="aud-sec-map-v"]') || {}).textContent || ''), SHh, 8000)
      const r = await page.evaluate(q => { const s = document.querySelector(q + '[data-testid="fmu-aside"] [data-blk="map"]')
        return { row: Boolean(s), value: s ? ((s.querySelector('[data-testid="aud-sec-map-v"]') || {}).textContent || '') : null, opens: s ? Boolean(s.querySelector('button.fw-sec-h')) : null } }, SHh)
      PL.step(withMap ? r.row && /^\d+ of \d+ lanes$/.test(r.value) : !r.row, `${at} B ${withMap ? 'with a map' : 'no map'}: ${withMap ? 'the Song map row reads N of M lanes' : 'no dead "Song map · none" row'} ${JSON.stringify(r)}`)
      if (SHOTS) await crop(`itemB-audio-${withMap ? 'map' : 'none'}`, SHh + '[data-testid="fmu-aside"]')
    }
  }
  // ---- Item A (critic run 3, OmniVoice Design "not reachable"): a character without a voice gets a description voice
  // from Voice > From Text (a description field is always there); the write casts it and the model list then offers
  // and picks OmniVoice · Description. ----
  if (ITEMS.includes('A')) {
    const SHa = '[data-slot="shoot"] ', AU = SHa + '[data-testid="fmu-create"] '
    const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/film'], shoot: { revision: 1, state: {} } }
    const FAKE = () => { const V = window.__w35v = { writes: [] }
      V.targets = [
        { id: 'omnivoice-clone-v1', label: 'OmniVoice · Clip', engine: 'omnivoice', engine_label: 'OmniVoice', operation: 'clone', voice_from: 'clip', direction: 'cues_only', words: { required: false }, cues: [], sample_rate: 24000, controls: [], media_label: 'OmniVoice', health: { ready: true, reasons: [] } },
        { id: 'omnivoice-design-v1', label: 'OmniVoice · Description', engine: 'omnivoice', engine_label: 'OmniVoice', operation: 'design', voice_from: 'description', direction: 'cues_only', words: null, cues: [], sample_rate: 24000, controls: [], media_label: 'OmniVoice', health: { ready: true, reasons: [] } }]
      V.state = { revision: 3, characters: { Fisher: 'voice_aaaaaaaaaaaa' },
        voices: [{ id: 'voice_aaaaaaaaaaaa', name: 'Fisher Ref', source: 'clip', clip: { ref: 'file:' + 'f'.repeat(64), name: 'fisher_ref.wav', in: 0, out: null }, words: 'The tide.', description: '', seed: null, profile: {} }],
        lines: [{ id: 'line_0123456789ab', character: 'Fisher', text: 'Your mother used to say.', direction: '' }, { id: 'line_0123456789ac', character: 'Mara', text: 'I stay here.', direction: '' }], takes: {} }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
        if (url.startsWith('/voice/')) {
          if (url === '/voice/state/read') return { schema: 'studio.voice-project/1', ...JSON.parse(JSON.stringify(V.state)) }
          if (url === '/voice/state/write') { V.writes.push(JSON.parse(JSON.stringify(b.state))); if (b.expected_revision !== V.state.revision) return { error: { code: 'voice_state_conflict', message: 'changed' } }; V.state = { ...b.state, revision: V.state.revision + 1 }; return { schema: 'studio.voice-project/1', ...JSON.parse(JSON.stringify(V.state)) } }
          if (url === '/voice/targets') return { schema: 'studio.voice-targets/1', targets: JSON.parse(JSON.stringify(V.targets)) }
          if (url === '/voice/takes') return { takes: [], revision: V.state.revision }
          if (url === '/voice/history/read') return { entries: [] }
          if (url === '/voice/history/add') return { entry: null }
          return { error: { code: 'invalid_voice_request', message: 'not faked' } }
        }
        if (url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: null, label: '', by: 'artist', state: {}, sources: [] }
        return prev(url, opts) } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      await PL.install('full', { before: FAKE })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3515 }) }, PROJECT)
      await page.click('[data-seg="music"]', { timeout: 3000 }).catch(() => {})
      await page.click(SHa + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 4000 }).catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="aud-line"] select')), AU)
      await page.selectOption(AU + '[data-testid="aud-line"] select', 'line_0123456789ac').catch(() => {})
      if (!(await page.locator(AU + '[data-testid="aud-voice-source"]').count())) await page.click(AU + '[data-testid="aud-sec-voice"] .fw-sec-h').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="aud-voice-source"]')), AU)
      await page.click(AU + '[data-testid="aud-voice-source"] button:has-text("Text")').catch(() => {})
      const field = await wait(q => Boolean(document.querySelector(q + '[data-testid="aud-voice-description"]')), AU, 3000)
      if (field) { await page.fill(AU + '[data-testid="aud-voice-description"]', 'A calm older woman, warm and low.'); await page.locator(AU + '[data-testid="aud-voice-description"]').blur() }
      await wait(() => window.__w35v.writes.length > 0, null, 4000)
      await wait(q => { const m = document.querySelector(q + '[data-testid="aud-model"]'); return Boolean(m && m.value === 'omnivoice-design-v1') }, AU, 4000)
      const r = await page.evaluate(q => { const V = window.__w35v, st = V.state, vid = st.characters.Mara, v = st.voices.find(x => x.id === vid), m = document.querySelector(q + '[data-testid="aud-model"]')
        return { field: Boolean(document.querySelector(q + '[data-testid="aud-voice-description"]')), writes: V.writes.length, cast: Boolean(v), source: v && v.source, description: v && v.description, idOk: Boolean(vid && /^voice_[0-9a-f]{12}$/.test(vid)), model: m && m.value, offers: m ? [...m.options].map(o => o.value) : [] } }, AU)
      PL.step(r.field && r.writes === 1 && r.cast && r.source === 'description' && r.idOk && r.description === 'A calm older woman, warm and low.' && r.model === 'omnivoice-design-v1' && r.offers.includes('omnivoice-design-v1'),
        `${at} A ${s.tag} (critic run 3, OmniVoice Design): From Text has a description field; a typed description makes and casts Mara's voice in one write; the model picks OmniVoice · Description ${JSON.stringify(r)}`)
      if (SHOTS) await crop(`itemA-voice-${s.tag}`, SHa + '[data-testid="fmu-create"]')
    }
  }
  // ---- Item C (artist, approved): the Video View segment shows only what exists: Player and Compare, no "Grid · Next
  // update" (no shipped placeholder, not even disabled). ----
  if (ITEMS.includes('C')) {
    for (const s of SIZES) {
      await videoFrames(s, 1)
      const r = await page.evaluate(q => { const g = document.querySelector(q + '[data-testid="fsh-view"]'); return g ? { buttons: [...g.querySelectorAll('button')].map(b => b.textContent.trim()), next: /Next update/i.test(g.outerHTML) } : null }, SH)
      PL.step(Boolean(r) && !r.buttons.includes('Grid') && !r.next && r.buttons.includes('Player') && r.buttons.includes('Compare'), `${at} C ${s.tag}: the Video View segment has no Grid placeholder ${JSON.stringify(r)}`)
      if (SHOTS) await crop(`itemC-view-${s.tag}`, SH + '[data-testid="fsh-view"]')
    }
  }
  // ---- Item D (GEM-229, artist): Deliver's render range as pro tools do it: ONE labelled select "Render" (Entire
  // timeline | In–Out range); below it one quiet read-only line In · Out · Duration, only for In–Out; without marks the
  // option is disabled with the reason in its title. The check body's range stays exactly as before. ----
  if (ITEMS.includes('D')) {
    const { theme } = require('../lib/frame-measure.cjs')
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const T = window.__tl, b = opts.body || {}
        if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (T && url === '/projects/timeline/export/check') { T.checks.push(JSON.parse(JSON.stringify(b))); return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] } }
        if (T && url.startsWith('/projects/timeline/export')) return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts) } }
    const read = () => page.evaluate(q => { const s = document.querySelector(q + '[data-testid="tl-deliver-range"]'), line = document.querySelector(q + '[data-testid="tl-deliver-range-line"]'), bar = document.querySelector(q + '[data-testid="tl-deliver-renderbar"]')
      const lab = s && (s.labels && s.labels[0] ? s.labels[0].textContent : s.getAttribute('aria-label'))
      return { tag: s ? s.tagName : null, label: lab, value: s ? s.value : null, options: s && s.options ? [...s.options].map(o => ({ v: o.value, t: o.textContent, dis: o.disabled, title: o.title })) : null,
        segButtons: bar ? bar.querySelectorAll('.fw-seg button').length : -1, inputs: bar ? bar.querySelectorAll('input').length : -1,
        line: line && line.getClientRects().length ? line.innerText.replace(/\s+/g, ' ').trim() : null, last: window.__tl.checks.length ? window.__tl.checks[window.__tl.checks.length - 1].range || null : null } }, D)
    for (const s of SIZES) {
      for (const mode of ['dark', 'light']) {
        await size(s)
        await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
        PL.shootLive = false
        await PL.install('full', { before: [FAKE] })
        await page.evaluate(state => { window.__tl = { state, checks: [] } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
        await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3516 }) }, PROJECT)
        await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
        await theme(page, mode)
        await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } }).catch(() => {})
        await page.keyboard.press('Control+m')
        await wait(q => Boolean(document.querySelector(q + '[data-testid="tl-deliver-range"]') && window.__tl.checks.length), D)
        const none = await read()
        // marks set at the playhead (I at 30, O at 89), as the artist does in the Cut / here with I and O
        await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(30))
        await page.click(D + '[data-testid="tl-deliver-tc"]').catch(() => {}); await page.keyboard.press('i')
        await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(89))
        await page.keyboard.press('o')
        if (none.tag === 'SELECT') await page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks').catch(() => {})
        else await page.click(D + '[data-testid="tl-deliver-range"] button:nth-child(2)').catch(() => {})
        await wait(() => { const c = window.__tl.checks[window.__tl.checks.length - 1]; return Boolean(c && c.range) }, null, 4000)
        const marks = await read()
        if (none.tag === 'SELECT') await page.selectOption(D + '[data-testid="tl-deliver-range"]', 'all').catch(() => {})
        await wait(() => { const c = window.__tl.checks[window.__tl.checks.length - 1]; return Boolean(c && !c.range) }, null, 4000)
        const all = await read()
        const opt = none.options || []
        PL.step(none.tag === 'SELECT' && none.label === 'Render' && none.segButtons === 0 && none.inputs === 0 && opt.length === 2 && opt[0].t === 'Entire timeline' && opt[1].t === 'In–Out range'
          && opt[1].dis && opt[1].title === 'Set In and Out in the Cut' && none.value === 'all' && none.line === null,
          `${at} D ${s.tag} ${mode} (GEM-229): one select "Render" (Entire timeline | In–Out range), no segment or typed fields; without marks In–Out is disabled with its reason; no range line ${JSON.stringify(none)}`)
        PL.step(marks.value === 'marks' && !(marks.options || [{}, {}])[1].dis && /^In 01:00:01:06 · Out 01:00:03:17 · Duration 00:00:02:12$/.test(marks.line || '') && JSON.stringify(marks.last) === JSON.stringify({ in_frame: 30, out_frame: 90 })
          && all.value === 'all' && all.line === null && all.last === null,
          `${at} D ${s.tag} ${mode} (GEM-229): In–Out shows one read-only line In · Out · Duration and sends the same range as before (30-90); Entire timeline hides the line and sends none ${JSON.stringify({ marks, all })}`)
        if (SHOTS) { await page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks').catch(() => {}); await wait(q => Boolean(document.querySelector(q + '[data-testid="tl-deliver-range-line"]')), D, 2000); await crop(`itemD-range-${s.tag}-${mode}`, D + '[data-testid="tl-deliver-renderbar"]') }
        await theme(page, 'dark')
      }
    }
  }
  // ---- Item 1 (critic run 3 #1, P1): the YuE draft (Style, Lyrics) survives Create -> Edit -> Create ----
  if (ITEMS.includes('1')) {
    const SHm = '[data-slot="shoot"] ', AU = SHm + '[data-testid="fmu-create"] '
    const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/film'], shoot: { revision: 1, state: {} } }
    const FAKE = () => { const ok = { ready: true, reasons: [] }
      const targets = [{ id: 'yue2-song-v1', label: 'YuE2 Song', engine: 'yue2', engine_label: 'YuE2', stages: [{ id: 'song', label: 'Song', output: 'audio' }], headroom_db: -6, media_label: 'YuE2', health: ok,
        controls: [{ id: 'prompt', label: 'Style', kind: 'text', default: '', max_chars: 600, required: true }, { id: 'lyrics', label: 'Lyrics', kind: 'text', default: '', max_chars: 8000, required: true }, { id: 'seed', label: 'Seed', kind: 'integer', default: 1, min: 0, max: 2147483647, step: 1 }] }]
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
        if (url === '/music/gen/targets') return { schema: 'studio.music-targets/1', targets: JSON.parse(JSON.stringify(targets)) }
        if (url === '/music/gen/takes') return { schema: 'studio.music-takes/1', takes: [] }
        if (url.startsWith('/voice/')) {
          if (url === '/voice/targets') return { schema: 'studio.voice-targets/1', targets: [{ id: 'drama3-clone-v1', label: 'Drama 3 · Clip', engine: 'drama3', engine_label: 'Drama 3', voice_from: 'clip', words: { required: false }, cues: [], controls: [], media_label: 'Drama 3', health: ok }] }
          if (url === '/voice/state/read') return { schema: 'studio.voice-project/1', revision: 1, characters: {}, voices: [], lines: [{ id: 'line_0123456789ab', character: 'Fisher', text: 'The tide turns.', direction: '' }], takes: {} }
          if (url === '/voice/takes') return { takes: [], revision: 1 }
          if (url === '/voice/history/read') return { entries: [] }
          return { error: { code: 'x', message: 'not faked' } }
        }
        if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: 1, updated_at: null, items: {} }
        return prev(url, opts) } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      await PL.install('full', { before: FAKE })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3517 }) }, PROJECT)
      await page.click('[data-seg="music"]', { timeout: 3000 }).catch(() => {})
      await page.click(SHm + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 4000 }).catch(() => {})
      await page.waitForSelector(AU + '[data-testid="aud"][data-state="ready"]', { timeout: 6000 }).catch(() => {})
      await page.waitForSelector(AU + '[data-testid="aud-model"] option[value="yue2-song-v1"]', { state: 'attached', timeout: 6000 }).catch(() => {})
      const selErr = await page.selectOption(AU + '[data-testid="aud-model"]', 'yue2-song-v1').then(() => '', e => String(e.message).slice(0, 200))
      await wait(q => Boolean(document.querySelector(q + '[data-testid="mus-ctl-lyrics"] textarea')), AU)
      await page.fill(AU + '[data-testid="mus-ctl-prompt"] textarea, ' + AU + '[data-testid="mus-ctl-prompt"] input', 'short test piano').catch(() => {})
      await page.fill(AU + '[data-testid="mus-ctl-lyrics"] textarea', '[verse]\nTest words').catch(() => {})
      const before = await page.evaluate(q => { const l = document.querySelector(q + '[data-testid="mus-ctl-lyrics"] textarea'), m = document.querySelector(q + '[data-testid="aud-model"]'); return { model: m && m.value, lyrics: l ? l.value : null } }, AU)
      await page.click(SHm + '[data-testid="aud-mode"] button:has-text("Edit")').catch(() => {})
      await wait(q => !document.querySelector(q + '[data-testid="mus-ctl-lyrics"] textarea'), AU, 4000)
      await page.click(SHm + '[data-testid="aud-mode"] button:has-text("Create")').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="mus-ctl-lyrics"] textarea')), AU)
      const r = await page.evaluate(q => { const p = document.querySelector(q + '[data-testid="mus-ctl-prompt"] textarea, ' + q + '[data-testid="mus-ctl-prompt"] input'), l = document.querySelector(q + '[data-testid="mus-ctl-lyrics"] textarea'), m = document.querySelector(q + '[data-testid="aud-model"]')
        return { selErr: '', model: m && m.value, style: p ? p.value : null, lyrics: l ? l.value : null, create: Boolean(document.querySelector(q + '[data-testid="mus-create"]')), anyCreate: document.querySelectorAll('[data-testid="mus-create"]').length, secs: [...document.querySelectorAll('[data-testid="mus-create"] .fw-sec')].map(e => e.dataset.blk).join(','), mode: [...document.querySelectorAll('[data-slot="shoot"] [data-testid="aud-mode"] button')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|') } }, AU)
      PL.step(r.model === 'yue2-song-v1' && r.style === 'short test piano' && r.lyrics === '[verse]\nTest words', `${at} 1 ${s.tag} (critic run 3 #1): YuE Style and Lyrics survive Create -> Edit -> Create ${JSON.stringify({ ...r, selErr, before })}`)
    }
  }
  // ---- Item 11r3 (critic run 3 #11, P2): an Ideogram picture is named by the artist's words, never by the JSON caption the
  // page builds from them. The fake answers like the backend (workflow_1.py / producer_1.py): the caption is the job's
  // prompt and sent_prompt (metadata), the words the page sent as ``title`` come back as the job's ``title``. ----
  if (ITEMS.includes('11r3')) {
    const IM = '[data-slot="image"] ', WORDS = 'A red circle on white'
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      const FAKE = () => { const base = window.fakeRest; const D = window.__w35t = { bodies: [] }; let n = 0
        window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
          if (url === '/projects/image-producer/workflow-health') return { state: 'ready_static', missing_classes: [], missing_files: [], schema_mismatches: [], inference_tested: false }
          if (url === '/projects/image-producer/workflow-submit') { D.bodies.push(JSON.parse(JSON.stringify(b))); n += 1
            const id = 'imgjob_' + ('e' + n).padStart(32, '0'); window.__fake.runs[id] = { prompt: b.prompt, seed: 0, render_spec: null, polls: 9, hue: 0 }
            D.jobs = { ...(D.jobs || {}), [id]: b }
            return { image_producer_job_id: id, state: 'queued', target_id: b.target_id, request_contract: b.schema, sent_prompt: null, ...(b.title ? { title: b.title } : {}) } }
          if (url === '/projects/image-producer/status' && D.jobs && D.jobs[b.image_producer_job_id]) { const j = D.jobs[b.image_producer_job_id]
            return { image_producer_job_id: b.image_producer_job_id, state: 'published', picture: 'available', render_spec: null, request_contract: 'studio.image-workflow-request/1', sent_prompt: j.prompt, ...(j.title ? { title: j.title } : {}) } }
          return base(url, opts) } }
      await PL.install('full', { before: [`(${FAKE})()`] })
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fim-model"][data-source="catalog"]')), IM)
      await wait(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return Boolean(st && st.context_key && st.model) })
      await page.evaluate(async () => { const B = window.__fake.bridge, id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''), now = Date.now() / 1000
        B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action: 'set_model', payload: { family: 'ideogram4', variant: 'create' }, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
        for (let i = 0; i < 200 && !B.acks[id]; i += 1) await new Promise(r => setTimeout(r, 50)) })
      await wait(q => { const h = document.querySelector(q + '[data-testid="fim-model-line"]'); return Boolean(h && h.textContent === 'Ideogram 4') }, IM)
      await page.fill(IM + 'textarea[aria-label="Prompt"]', WORDS).catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fim-generate"]:not([disabled])')), IM)
      await page.click(IM + '[data-testid="fim-generate"]').catch(() => {})
      await wait(q => { const i = document.querySelector(q + '[data-testid="image-result"] img'); return Boolean(i && i.naturalWidth > 0) }, IM, 15000)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fw-doc-title"]')), IM, 4000)
      const head = await page.evaluate(q => { const t = document.querySelector(q + '[data-testid="fw-doc-title"]'); return t ? t.textContent : null }, IM)
      await page.click(IM + 'button[data-testid="fim-keep"]').catch(() => {})
      await wait(() => window.__fake.keeps && window.__fake.keeps.length > 0, null, 4000)
      const r = await page.evaluate(() => { const b = (window.__w35t.bodies || [])[0] || {}; const k = (window.__fake.keeps || [])[0]
        return { title: b.title || null, caption: String(b.prompt || '').slice(0, 40), kept: k ? k.name : null } })
      PL.step(r.title === WORDS && r.caption.startsWith('{"high_level_description"') && head === WORDS && r.kept === WORDS,
        `${at} 11r3 ${s.tag} (critic run 3 #11): Ideogram sends the built caption as the prompt and the artist's words as the title; the picture is named and kept by the words ${JSON.stringify({ ...r, head })}`)
      if (SHOTS) await crop(`item11r3-ideogram-${s.tag}`, IM + '[data-testid="fw-doc"]')
    }
  }
  // ---- Item 12r3 (critic run 3 #12, P2): Jobs names YuE / RelayVSR / H3 Finish in words (the backend's shared
  // workflow_label, tests/backend/test_w35_ui_job_workflow_labels.py); the versioned id is only in the row's Details. ----
  if (ITEMS.includes('12r3')) {
    const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
    const PROJECT = { project_id: 'prj_' + 'c'.repeat(32), name: 'Harbour Demo', revision: 1 }
    const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/jobs/list') { const out = await base(url, opts), n = Date.now() / 1000
          const mk = (c, module, target, words, file) => ({ module, job_id: (module === 'music' ? 'mtake_' : 'job_') + c.repeat(12), state: 'done', raw_state: 'ready', label: file, result_name: file, target_id: target, workflow_label: words, created_at: n - 60, started_at: n - 60, finished_at: n - 30, error: null })
          const rows = [mk('a', 'music', 'yue2-song-v1', 'Local · YuE2 Song', 'Harbour-Demo_audio_free_5.flac'), mk('b', 'shoot', 'relayvsr-video-upscale-v1', 'Local · RelayVSR · Video upscale', 'Harbour-Demo_video_free_11.mp4'), mk('d', 'shoot', 'minimax-h3-finish-v1', 'Local · MiniMax H3 · Finish', 'Harbour-Demo_video_free_10.mp4')]
          return { ...out, jobs: [...rows, ...(out.jobs || [])] } }
        return base(url, opts) } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
      PL.shootLive = false
      await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, FAKE] })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3519 }) }, PROJECT)
      await wait(t => Boolean(document.querySelector(t)), TOGGLE)
      await page.click(TOGGLE).catch(() => {})
      await wait(p => document.querySelectorAll(p + ' [data-testid="film-suite-job"]').length >= 3, POP)
      const r = await page.evaluate(p => [...document.querySelectorAll(p + ' [data-testid="film-suite-job"]')].filter(li => /^(mtake|job)_/.test(li.dataset.jobId)).map(li => {
        const t = li.querySelector('.fsp-job-title'), id = li.querySelector('[data-testid="film-suite-job-workflow-id"]')
        return { title: t ? t.textContent.replace(/\s+/g, ' ').trim() : '', detailsId: id ? id.textContent : null } }), POP)
      const ids = ['yue2-song-v1', 'relayvsr-video-upscale-v1', 'minimax-h3-finish-v1']
      PL.step(r.length === 3 && r.every(x => !ids.some(i => x.title.includes(i)) && /^Local · /.test(x.title)) && ids.every(i => r.some(x => x.detailsId === i)),
        `${at} 12r3 ${s.tag} (critic run 3 #12): YuE, RelayVSR and H3 Finish rows read their workflow in words; the id sits in Details ${JSON.stringify(r)}`)
      if (SHOTS) await crop(`item12r3-jobs-${s.tag}`, POP)
    }
  }
  // ---- Item 8r3 (critic run 3 #8, P2): Fit to beats with a song on A1 Music. The real prerequisite is the song's beats
  // (its analysis on this computer: /music/evidence/import-v6 -> /music/map/resolve), not the lane. A song placed but
  // never analysed (the sample film's pad) must not be refused with "needs the song on the music lane"; the reason names
  // the missing analysis. With the analysis the button is enabled (W24RestSong proves the fit itself). ----
  if (ITEMS.includes('8r3')) {
    const { opsBundle } = require('./timeline-fake.cjs')
    const TL = '[data-slot="timeline"] ', ROOT = path.join(__dirname, '..', '..')
    const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
    const SHA = 'c'.repeat(64)
    const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    STATE.timelines[0].tracks.find(t => t.kind === 'music').music = null
    STATE.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: 720,
      source: { kind: 'media', ref: 'file:' + SHA }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 720, sample_rate: null, channels: null }, record_start_frame: 0,
      gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '' }] })
    const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
    const INJECT = new Function(opsBundle(PL.NM, ROOT))
    const FAKE = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const body = opts.body || {}, T = window.__tl
        if (T && body.track_sha256 === 'c'.repeat(64)) {
          if (url === '/music/evidence/import-v6') return window.__w35analysed ? { ok: true, evidence_id: 'e'.repeat(64) } : { ok: false, error: { code: 'music_evidence_missing', message: 'No analysis' } }
          if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 10, duration_seconds: 30, buckets: Array.from({ length: 10 }, () => [-0.5, 0.5]) } }
          if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap } }
        if (url.startsWith('/projects/subtitles/')) return { ok: false, reason_code: 'not_faked', message: 'not faked' }
        if (T && url.startsWith('/projects/timeline/')) {
          if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-09T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
          if (url === '/projects/timeline/revisions') return { revisions: [] }
          return { error: { code: 'invalid_op', message: 'not faked' } } }
        return base(url, opts) } }
    const out = {}
    for (const analysed of [false, true]) {
      PL.frame = null
      await page.setViewportSize({ width: 1456, height: 900 })
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [INJECT, FAKE] })
      await page.evaluate(([map, a]) => { window.__tlMap = map; window.__w35analysed = a }, [SAMPLE_CUT.map, analysed])
      await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], jobs: [], exports: [] } }, STATE)
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3520 }) }, PROJECT)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL)
      const btn = TL + '[data-testid="tl-tool-fit-beats"]'
      // Design change w36-disabled 1 Cut (merge-141, not a weakened check): an off tool is aria-disabled, focusable, and names why.
      await wait(([b, a]) => { const e = document.querySelector(b); const off = e && (e.disabled || e.getAttribute('aria-disabled') === 'true'); return Boolean(e && (a ? !off : off && !/Reading/.test(e.title || ''))) }, [btn, analysed])
      out[analysed ? 'analysed' : 'none'] = await page.evaluate(b => { const e = document.querySelector(b); return e ? { disabled: e.disabled || e.getAttribute('aria-disabled') === 'true', title: e.title } : null }, btn)
      if (SHOTS && !analysed) await crop('item8r3-fit', TL + '[data-testid="tl-tools"]')
    }
    const n = out.none || {}, a = out.analysed || {}
    PL.step(n.disabled === true && !/on the music lane/.test(n.title || '') && /not been analysed/.test(n.title || '') && /Song/.test(n.title || '') && a.disabled === false,
      `${at} 8r3 (critic run 3 #8): a song on A1 without analysis: Fit to beats names the missing analysis, never "needs the song on the music lane"; analysed: enabled ${JSON.stringify(out)}`)
  }
  // ---- Item 19r3 (critic run 3 #19, P2): a refused H3 Frames take names the refused path and its side. The fake answers
  // /submit as the backend now does for a keyframe outside the project's folders (tests/backend/test_w35_ui_refused_path.py):
  // path_refused, reason_text naming Keyframe 1 and its file, refused_side input. Stage and Jobs row show that reason,
  // never "Output folder not approved". ----
  if (ITEMS.includes('19r3')) {
    const WHY = 'Keyframe 1 \u201cstill-1.png\u201d is not inside an approved media folder'
    for (const s of SIZES) {
      await videoFrames(s, 1)
      await page.evaluate(why => { const base = window.fakeRest
        window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
          if (url === '/submit' && b.target_id === 'minimax-h3-frames-v1') return { error: `Generation submission failed: ${why} (input: D:/h3/still-1.png)`, reason_code: 'path_refused', reason_text: why, refused_side: 'input', refused_path: 'D:/h3/still-1.png' }
          return base(url, opts) } }, WHY)
      await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'A red circle slowly moves.').catch(() => {})
      await wait(q => { const g = document.querySelector(q + '[data-testid="fsh-generate"]'); return Boolean(g && !g.disabled) }, SH)
      await page.click(SH + '[data-testid="fsh-generate"]').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="fsh-fail-plain"]')), SH)
      const stage = await page.evaluate(q => { const e = document.querySelector(q + '[data-testid="fsh-fail-plain"]'); return e ? e.textContent : null }, SH)
      await page.click('[data-testid="film-suite-jobs-toggle"]').catch(() => {})
      await wait(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')].some(li => /^local-/.test(li.dataset.jobId || '')))
      const row = await page.evaluate(() => { const li = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')].find(l => /^local-/.test(l.dataset.jobId || '')); const st = li && li.querySelector('.fsp-job-status'); return st ? st.textContent : null })
      PL.step(stage === WHY && Boolean(row) && row.includes('Keyframe 1') && row.includes('still-1.png') && !/output folder/i.test(row + stage),
        `${at} 19r3 ${s.tag} (critic run 3 #19): the refused Frames take names Keyframe 1 and its file on the stage and in Jobs, never the output folder ${JSON.stringify({ stage, row })}`)
      if (SHOTS) await crop(`item19r3-jobs-${s.tag}`, '[data-testid="film-suite-jobs"]')
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  // ---- Item 2 (critic run 3 #2, P1): Script Write's File and View menus are reachable: the centre of every item is hit
  // by that item (elementFromPoint), not by the screenplay or the inspector ----
  if (ITEMS.includes('2')) {
    const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
    const SS = '[data-slot="script"] '
    const PROJECT = { project_id: 'prj_' + '3'.repeat(32), name: 'Harbour film', revision: 1 }
    const views = scriptViews(PROJECT.name)
    for (const s of [SIZES[0]]) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [seedScript(frameData({ views, script: { [PROJECT.project_id]: { revision: 1, view: views.imported } } })), FRAME_FAKE] })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3518 }) }, PROJECT)
      await page.click('[data-testid="frame-bar"] [data-testid="frame-page-script"]').catch(() => {})
      await wait(q => Boolean(document.querySelector(q + '[data-testid="script-file"]')), SS, 10000)
      const out = {}
      for (const [btn, menu] of [['script-file', 'script-file-menu'], ['script-view-menu-button', 'script-view-menu']]) {
        await page.click(SS + `[data-testid="${btn}"]`).catch(() => {})
        await wait(([q, m]) => Boolean(document.querySelector(q + `[data-testid="${m}"]`)), [SS, menu], 3000)
        out[menu] = await page.evaluate(([q, m]) => { const pop = document.querySelector(q + `[data-testid="${m}"]`); if (!pop) return { open: false }
          const items = [...pop.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], button')].filter(e => e.getClientRects().length)
          const miss = items.filter(e => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(hit && (hit === e || e.contains(hit))) }).map(e => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return `${e.textContent.trim().slice(0, 20)} -> ${h ? (h.dataset.testid || h.className || h.tagName) : 'none'}` })
          return { open: true, items: items.length, miss } }, [SS, menu])
        if (SHOTS) await crop(`item2-${menu}`, SS + '[data-testid="script-toolbar"]')
        await page.keyboard.press('Escape').catch(() => {})
        await wait(([q, m]) => !document.querySelector(q + `[data-testid="${m}"]`), [SS, menu], 2000)
      }
      PL.step(Object.values(out).every(o => o.open && o.items >= 2 && o.miss.length === 0), `${at} 2 ${s.tag} (critic run 3 #2): File and View menu items are hit by the pointer at their centre ${JSON.stringify(out)}`)
    }
  }
  // ---- Item 3 (critic run 3 #3, P1): Audio Edit's Stems section names the file Separate will process (the open source),
  // and Separate's tooltip names it too, so a different Media selection can never be mistaken for it ----
  if (ITEMS.includes('3')) {
    const SHs = '[data-slot="shoot"] '
    PL.frame = null
    await page.setViewportSize({ width: 1456, height: 900 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full')
    await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    await PL.decideNoProject()
    await page.click('[data-seg="music"]').catch(() => {})
    await wait(q => Boolean(document.querySelector(q + '[data-testid="fmu"]')), SHs)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SHs)
    await wait(q => { const e = document.querySelector(q + '[data-testid="mpro"]'); return Boolean(e && e.dataset.analysis === 'done') }, SHs, 15000)
    const sec = await page.$(SHs + '[data-testid="fmu-aside"] [data-blk="stems"] .fw-sec-h')
    if (sec && (await sec.getAttribute('aria-expanded')) !== 'true') await sec.click().catch(() => {})
    await wait(q => Boolean(document.querySelector(q + '[data-testid="aud-insp-separate"]')), SHs, 5000)
    const r = await page.evaluate(q => { const f = document.querySelector(q + '[data-testid="aud-insp-stems-file"]'), b = document.querySelector(q + '[data-testid="aud-insp-separate"]')
      return { file: f ? f.textContent : null, title: b ? b.title : null } }, SHs)
    PL.step(r.file === 'long-song.wav' && /long-song\.wav/.test(r.title || ''), `${at} 3 (critic run 3 #3): the Stems section names the open file and Separate's tooltip names what it processes ${JSON.stringify(r)}`)
    if (SHOTS) await crop('item3-stems', SHs + '[data-testid="fmu-aside"] [data-blk="stems"]')
  }
  PL.frame = null
}
