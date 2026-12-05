'use strict'
// Film Suite page-live section W24Models (lane w24-models; run alone with --only W24Models).
// P0 measured on Install 129: one model file moved to F: (ComfyUI still loads it through extra_model_paths) and EVERY
// project failed to open. References (a design study): Resolve/Premiere open a project with offline
// media and mark the item; ComfyUI keeps a saved workflow's missing model name in its loader and refuses at Queue.
// 3.  Start opens a project whose open answer names an Image module that could not come up (modules.image); the
//     Image page shows that state as its own value, Start shows no error.
// 4a. Picker: a chosen file the engine no longer lists stays the choice and shows as missing (file name in its tooltip).
// 4b. Generate with that file is refused with the backend's named reason (model_file_missing, file + folder) and is
//     never resent with other files.
// 4c. History/Info: the picture made with that file lists normally; its recipe line carries a small marker naming the file.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W24Models'
  const IM = '[data-slot="image"] '
  const MOVED = 'kroma-v0.3.1-turbo-opd-int8-convrot.safetensors'
  const HARBOUR = 'prj_' + '7'.repeat(32)

  // ---- 3. Start opens; Image names its state ----
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  const BROKEN = () => { const base = window.fakeRest; window.__w24 = { opens: [] }
    window.fakeRest = (u, o) => {
      if (u === '/projects/recent') return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Harbour Demo', available: true }] })
      if (u === '/projects/open-recent') { window.__w24.opens.push(o.body.project_id)
        return Promise.resolve({ project: { project_id: o.body.project_id, name: 'Harbour Demo', revision: 1 }, shoot: { revision: 1, state: {} },
          modules: { image: { state: 'unavailable', code: 'image_film_unavailable', message: 'Image and Film state is unavailable' } } }) }
      return base(u, o) } }
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, BROKEN] })
  await page.waitForSelector('[data-testid="project-start"] [data-testid="project-recent"]', { timeout: 8000 })
  await PL.shot('w24-start')
  await page.click('[data-testid="project-start"] [data-testid="project-recent"] >> nth=0')
  await page.waitForFunction(() => window.__w24.opens.length === 1 && !document.querySelector('[data-testid="project-start"]'), null, { timeout: 8000 }).catch(() => {})
  const s3 = await page.evaluate(() => ({ start: Boolean(document.querySelector('[data-testid="project-start"]')), opens: window.__w24.opens.length,
    project: (document.querySelector('[data-testid="film-suite-project"]') || {}).title || '' }))
  PL.step(!s3.start && s3.opens === 1 && /Harbour Demo/.test(s3.project),
    `${at} 3a: the project opens although its Image module could not come up (Start closes, no "could not be opened") ${JSON.stringify(s3)}`)
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fim-issue"]'); return e && e.textContent === 'Image and Film state is unavailable' }, IM, { timeout: 6000 }).catch(() => {})
  const i3 = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fim-issue"]'); return e ? e.textContent : null }, IM)
  PL.step(i3 === 'Image and Film state is unavailable', `${at} 3b: the Image page shows its own named state (a value, no instruction) ${JSON.stringify(i3)}`)
  await PL.shot('w24-image-module-state')

  // ---- 4. picker, Generate, history ----
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'
  await PL.install('full')
  await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
  await page.evaluate(m => { window.__fake.w24 = { live: ['krea2_raw_int8_convrot.safetensors', 'krea2_turbo_int8_convrot.safetensors', m], missing: [], refused: [] } }, MOVED)
  await page.click(IM + '[data-testid="fim-model-file-toggle"]')
  await page.waitForFunction(([s, m]) => { const p = document.querySelector(s + '[data-testid="fim-model-files"]'); return p && p.dataset.live === 'ready' && p.querySelector(`option[data-file="${m}"]`) }, [IM, MOVED], { timeout: 6000 })
  await page.selectOption(IM + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]', MOVED)
  await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a harbour crane at dawn')
  const n0 = await page.evaluate(() => window.__fake.submits.length)
  await page.click(IM + '[data-testid="fim-generate"]')
  await page.waitForFunction(n => window.__fake.submits.length > n, n0, { timeout: 6000 })
  await page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 })
  const made = await page.evaluate(() => window.__fake.submits[window.__fake.submits.length - 1].render_spec.files.diffusion_model)
  PL.step(made === MOVED, `${at} 4 setup: a picture made with ${MOVED} ${JSON.stringify(made)}`)

  // The artist moves the file away: ComfyUI no longer lists it.
  await page.evaluate(m => { window.__fake.w24.live = window.__fake.w24.live.filter(x => x !== m); window.__fake.w24.missing = [m] }, MOVED)
  if (!(await page.locator(IM + '[data-testid="fim-model-files"]').count())) await page.click(IM + '[data-testid="fim-model-file-toggle"]')
  const calls = await page.evaluate(() => window.__fake.modelFilesCalls || 0)
  await page.click(IM + '[data-testid="fim-model-files-refresh"]')
  await page.waitForFunction(([s, m]) => { const o = document.querySelector(s + `[data-testid="fim-model-file-select"][data-role="diffusion_model"] option[data-file="${m}"]`); return o && o.dataset.present === 'false' }, [IM, MOVED], { timeout: 6000 }).catch(() => {})
  const p4 = await page.evaluate(([s, m]) => { const sel = document.querySelector(s + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]'); const o = sel && sel.querySelector(`option[data-file="${m}"]`)
    return { value: sel ? sel.value : null, present: o ? o.dataset.present : null, title: o ? o.title : null, text: o ? o.textContent : null } }, [IM, MOVED])
  PL.step(p4.value === MOVED && p4.present === 'false' && p4.title === `${MOVED} · missing` && /missing$/.test(p4.text || ''),
    `${at} 4a: the picker keeps the chosen file and marks it missing, file name in its tooltip ${JSON.stringify(p4)}`)
  void calls
  await PL.shot('w24-picker-missing')
  await page.click(IM + '[data-testid="fim-model-file-toggle"]')

  await page.click(IM + '[data-testid="fw-dock-tab-history"]')
  // Info (top of History) reads the made picture's recipe once the picture is in.
  await page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.complete && i.naturalWidth > 0 && document.querySelector(s + '[data-testid="fw-info"] dl') }, IM, { timeout: 10000 }).catch(() => {})
  await page.waitForSelector(IM + '[data-testid="fw-info"] [data-testid="fim-missing-file"]', { timeout: 6000 }).catch(() => {})
  const h4 = await page.evaluate(s => { const mk = document.querySelector(s + '[data-testid="fw-info"] [data-testid="fim-missing-file"]'); const dd = mk && mk.closest('dd'); const r = mk && mk.getBoundingClientRect()
    return { file: mk ? mk.dataset.file : null, title: mk ? mk.title : null, row: dd ? dd.textContent : null, w: r ? Math.round(r.width) : 0,
      rows: document.querySelectorAll(s + '[data-testid="fw-history-row"]').length, info: (document.querySelector(s + '[data-testid="fw-info"]') || {}).textContent || '' } }, IM)
  PL.step(h4.file === MOVED && h4.title === `${MOVED} · missing` && h4.row === MOVED.replace(/\.safetensors$/, '') && h4.w > 0 && h4.w <= 8,
    `${at} 4c: the picture's recipe line carries a small marker naming the missing file (no prose) ${JSON.stringify(h4)}`)
  await PL.shot('w24-history-missing')
  await page.click(IM + '[data-testid="fw-dock-tab-controls"]')
  const n1 = await page.evaluate(() => ({ submits: window.__fake.submits.length, refused: window.__fake.w24.refused.length, rejected: window.__fake.rejected.length }))
  await page.click(IM + '[data-testid="fim-generate"]')
  await page.waitForFunction(n => window.__fake.w24.refused.length > n, n1.refused, { timeout: 6000 })
  await page.waitForFunction(([s, m]) => { const e = document.querySelector(s + '[data-testid="fim-issue"]'); return e && e.textContent.includes(m) }, [IM, MOVED], { timeout: 6000 }).catch(() => {})
  const g4 = await page.evaluate(([s, n]) => ({ issue: (document.querySelector(s + '[data-testid="fim-issue"]') || {}).textContent || '',
    submits: window.__fake.submits.length - n.submits, refused: window.__fake.w24.refused.length - n.refused, rejected: window.__fake.rejected.length - n.rejected,
    sent: window.__fake.w24.refused.length ? window.__fake.w24.refused[window.__fake.w24.refused.length - 1].render_spec.files.diffusion_model : null }), [IM, n1])
  PL.step(g4.issue === `Model file missing: ${MOVED} (diffusion_models)` && g4.refused === 1 && g4.submits === 0 && g4.rejected === 0 && g4.sent === MOVED,
    `${at} 4b: Generate is refused with the named reason (file + folder) and never resent with other files ${JSON.stringify(g4)}`)
  await PL.shot('w24-generate-refused')

}
