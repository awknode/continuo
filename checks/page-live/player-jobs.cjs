'use strict'
// Film Suite page-live section W26Jobs (--only W26Jobs), lane w26-player, GEM-056 (accept128/59): Sample film 2 lists
// 37 jobs (image 20, shoot 2, export 13, music 1); the Jobs popover showed 9 image rows, cut at the bottom by the GPU
// footer, no wheel scroll, no scrollbar. Wanted: the popover stays inside the window above the bar at every width
// 496-1920 px (40 px steps) in dark and light, its list scrolls with the wheel to the LAST job (Video takes, Deliver
// renders, the Song map) and shows a scrollbar, and no row hides under the GPU footer. Reference: Resolve's render
// queue / Media Encoder's queue and Hermes' own session list scroll inside their panel with a visible scrollbar.
// Conditions only, no fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')

function W26_FAKE() {
  const base = window.fakeRest
  const D = window.__w26j = { extra: [] }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      return { ...out, jobs: D.extra.slice(), counts: { running: D.extra.filter(j => j.state === 'running').length, waiting: 0, failed: D.extra.filter(j => j.state === 'failed').length } }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page, at = 'W26Jobs'
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Sample film 2', revision: 1 }
  const SCOPE = 'film_owner:' + PROJECT.project_id
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const now = Date.now() / 1000
  const hex = n => n.toString(16).padStart(32, '0')
  const base = { error: null, reason_code: null, by: 'artist', dismissed: false }
  // The artist's list, oldest last: 20 image (one running, one stale failure), 2 Video takes, 13 Deliver renders, 1 song map.
  const JOBS = []
  for (let i = 0; i < 20; i++) JOBS.push({ ...base, module: 'image', job_id: 'imgjob_' + hex(0xa00 + i), state: i === 0 ? 'running' : 'done', raw_state: i === 0 ? 'running' : 'collected', label: 'An old ferryman in the evening light ' + i,
    target_id: i % 3 ? 'krea2-turbo-t2i-create' : 'qwen-image-2.1-edit-pe-v3', workflow_label: i % 3 ? 'Local · Krea 2' : 'Local · Qwen-Image 2.1 Edit', model_label: i % 3 ? 'Krea 2 Turbo' : null,
    result_name: `Sample-film_image_free_${i}_20261107-18${String(i).padStart(2, '0')}00.png`, created_at: now - 60 - i * 300, started_at: now - 59 - i * 300, finished_at: i === 0 ? null : now - 40 - i * 300 })
  for (let i = 0; i < 2; i++) JOBS.push({ ...base, module: 'shoot', job_id: `studio:b43ae1fa-0000-4000-8000-00000000000${i}`, state: 'done', raw_state: 'ready', label: 'He lays the rope down on the planks ' + i, target_id: 'minimax-h3-t2v', workflow_label: 'Local · MiniMax H3',
    result_name: `Sample-film_video_free_${i + 2}_20261106-2210${i}0.mp4`, created_at: now - 7000 - i * 200, started_at: now - 6990 - i * 200, finished_at: now - 6860 - i * 200, by: 'hermes' })
  for (let i = 0; i < 13; i++) JOBS.push({ ...base, module: 'export', job_id: 'export_' + hex(0xe00 + i), state: 'done', raw_state: 'done', label: 'Cut 1 · H.264', target_id: null, workflow_label: null,
    result_name: `Sample-film_deliver_free_${i + 1}_20261107-09${String(i).padStart(2, '0')}00.mp4`, created_at: now - 9000 - i * 400, started_at: now - 8999 - i * 400, finished_at: now - 8900 - i * 400 })
  JOBS.push({ ...base, module: 'music', job_id: 'songmap_' + hex(0x5), state: 'done', raw_state: 'done', label: 'Song map · song-a.mp3', target_id: null, workflow_label: null, result_name: null, created_at: now - 20000, started_at: now - 19990, finished_at: now - 19900 })
  const LAST = JOBS[JOBS.length - 1].job_id

  const measure = () => page.evaluate(([pop, toggle]) => {
    const p = document.querySelector(pop); if (!p) return null
    const body = p.querySelector('.fsb-pop-body'), gpu = p.querySelector('[data-testid="frame-gpu"]'), bar = document.querySelector(toggle).closest('.fsb')
    const R = e => e.getBoundingClientRect()
    const pr = R(p), br = R(body), gr = R(gpu), barR = R(bar)
    const rows = [...p.querySelectorAll('[data-testid="film-suite-job"]')]
    // The rows the body shows fully (between its top and the GPU footer's top).
    const shown = rows.filter(r => { const x = R(r); return x.top >= br.top - 0.5 && x.bottom <= Math.min(br.bottom, gr.top) + 0.5 }).length
    return { rows: rows.length, modules: [...new Set(rows.map(r => r.dataset.module || (r.closest('[data-module]') || { dataset: {} }).dataset.module || ''))],
      top: Math.round(pr.top), bottom: Math.round(pr.bottom), barTop: Math.round(barR.top), vh: innerWidth && innerHeight, left: Math.round(pr.left), right: Math.round(pr.right), vw: innerWidth,
      bodyBottom: Math.round(br.bottom), gpuTop: Math.round(gr.top), scrollH: body.scrollHeight, clientH: body.clientHeight, scrollTop: body.scrollTop,
      scrollbar: getComputedStyle(body).scrollbarWidth, thumb: getComputedStyle(body).scrollbarColor, overflowY: getComputedStyle(body).overflowY, shown, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, [POP, TOGGLE])

  const open = async (size, mode) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, W26_FAKE] })
    await page.evaluate(([p, rows]) => { window.__w26j.extra.push(...rows); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 261 }) }, [PROJECT, JOBS])
    await page.evaluate(scope => window.__emit('jobs.changed', { owner_scope: scope, reason: 'state' }), SCOPE)
    await page.waitForSelector(`${TOGGLE}[data-running="1"]`, { timeout: 8000 })
    await theme(page, mode)
    await page.click(TOGGLE)
    await page.waitForFunction(([pop, n]) => document.querySelectorAll(pop + ' [data-testid="film-suite-job"]').length === n, [POP, JOBS.length], { timeout: 8000 }).catch(() => {})
  }

  // 1) 1600 dark: every job is a row; the wheel scrolls the list to the last job (the song map), a scrollbar shows,
  //    the last row sits fully above the GPU footer.
  await open({ tag: '1600', w: 1600, h: 1000, frame: null }, 'dark')
  const m0 = await measure()
  PL.step(Boolean(m0 && m0.rows === JOBS.length), `${at} 1 rows: the popover holds every job of the project (image 20, Video takes 2, Deliver renders 13, song map 1) ${JSON.stringify(m0 && { rows: m0.rows })}`)
  PL.step(Boolean(m0 && m0.scrollH > m0.clientH && m0.scrollbar !== 'none' && !/^(auto|transparent)/.test(m0.thumb) && m0.bottom <= m0.barTop + 0.5 && m0.top >= 0 && m0.bodyBottom <= m0.gpuTop + 0.5),
    `${at} 2 frame: the list is a scroll area with a drawn scrollbar (scrollbar-width not none, a thumb colour; headless Chromium hides scrollbars, so the style that draws it is read), the popover sits inside the window above the bar, the GPU footer is under the list ${JSON.stringify(m0)}`)
  if (m0) {
    const box = await page.locator(POP + ' .fsb-pop-body').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 40; i++) {
      const done = await page.evaluate(([pop, id]) => { const b = document.querySelector(pop + ' .fsb-pop-body'), r = document.querySelector(`${pop} [data-testid="film-suite-job"][data-job-id="${id}"]`); return b && r && r.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 0.5 }, [POP, LAST])
      if (done) break
      const before = await page.evaluate(pop => document.querySelector(pop + ' .fsb-pop-body').scrollTop, POP)
      await page.mouse.wheel(0, 400)
      const moved = await page.waitForFunction(([pop, t]) => document.querySelector(pop + ' .fsb-pop-body').scrollTop !== t, [POP, before], { timeout: 2000 }).then(() => true, () => false)
      if (!moved) break
    }
  }
  const wheeled = await page.evaluate(pop => document.querySelector(pop + ' .fsb-pop-body').scrollTop, POP)
  PL.step(wheeled > 0, `${at} 3a wheel: the wheel over the list scrolls it ${JSON.stringify({ scrollTop: wheeled })}`)
  const last = await page.evaluate(([pop, id]) => { const b = document.querySelector(pop + ' .fsb-pop-body'), g = document.querySelector(pop + ' [data-testid="frame-gpu"]'), r = document.querySelector(`${pop} [data-testid="film-suite-job"][data-job-id="${id}"]`)
    if (!b || !r) return null; const x = r.getBoundingClientRect(); return { scrollTop: b.scrollTop, rowBottom: Math.round(x.bottom), bodyBottom: Math.round(b.getBoundingClientRect().bottom), gpuTop: Math.round(g.getBoundingClientRect().top), text: r.textContent.slice(0, 60) } }, [POP, LAST])
  PL.step(Boolean(last && last.scrollTop > 0 && last.rowBottom <= Math.min(last.bodyBottom, last.gpuTop) + 0.5),
    `${at} 3b wheel: the wheel scrolls the list to the last job (the song map), fully above the GPU footer ${JSON.stringify(last)}`)
  const names = await page.evaluate(pop => [...document.querySelectorAll(pop + ' [data-testid="film-suite-job"] .fsp-job-title')].map(e => e.textContent), POP)
  PL.step(!names.some(n => /qwen-image-2\.1-edit-pe-v3/.test(n)), `${at} 4 names: no row reads a workflow id ${JSON.stringify(names.filter(n => /qwen/i.test(n)).slice(0, 3))}`)
  await PL.shot('w26-jobs-1600-dark')
  await page.keyboard.press('Escape')

  // 2) Width sweep 496-1920 (40 px), dark at every width, light at 496 / 840 / 1600 / 1920: inside the window, above the
  //    bar, scrollable with a scrollbar, at least 3 full rows, no page scroll sideways.
  const bad = []
  let checked = 0
  const widths = []
  for (let w = 496; w <= 1920; w += 40) widths.push(w)
  widths.push(1920)
  await open({ tag: '1600', w: 1600, h: 1000, frame: null }, 'dark')
  for (const w of [...new Set(widths)]) {
    for (const mode of ['dark', 'light']) {
      if (mode === 'light' && ![496, 856, 1576, 1920].includes(w)) continue
      await page.setViewportSize({ width: w, height: w < 900 ? 790 : 1000 })
      await theme(page, mode)
      await page.waitForFunction(([pop, ww]) => innerWidth === ww && document.querySelector(pop) && document.getAnimations().length === 0, [POP, w], { timeout: 4000 }).catch(() => {})
      const m = await measure()
      checked += 1
      const okW = m && m.rows === JOBS.length && m.top >= 0 && m.bottom <= m.barTop + 0.5 && m.right <= m.vw + 0.5 && m.left >= -0.5 && m.scrollH > m.clientH && m.scrollbar !== 'none' && !/^(auto|transparent)/.test(m.thumb) && m.shown >= 3 && m.bodyBottom <= m.gpuTop + 0.5 && !m.hscroll
      if (!okW) bad.push({ w, mode, m })
      if (w === 496 && mode === 'light') await PL.shot('w26-jobs-496-light')
    }
  }
  await page.keyboard.press('Escape')
  PL.step(bad.length === 0 && checked >= 40, `${at} 5 sweep: at ${checked} width/theme points (496-1920, 40 px, dark + light) the popover fits, scrolls with a scrollbar, >= 3 full rows ${JSON.stringify(bad.slice(0, 3))}`)
  PL.frame = null
}
