'use strict'
// Film Suite page-live section W23First (--only W23First), lane w23-first.
// BCK-216 (reference: Resolve / Final Cut open a new sample project finished, on the Edit page): Hermes opens a new
// Sample film the way it does in the app (continuo_project_sample, then continuo_suite_action open_project on its
// Recent tile). /projects/open-recent answers landing "timeline" for that first open only (backend:
// routes/projects/sample_1.py); the window lands on Cut and publishes page timeline to Hermes, exactly like Start's
// tile. A second open of the same project keeps the last page. Red on e7756461 (the Hermes path landed on the last
// page: Script in the artist's window, Image here).
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W23First'
  const SAMPLE = 'prj_' + 'e'.repeat(32)
  const FAKE = id => `(() => { const base = window.fakeRest; window.__w23 = { opens: 0 }
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: [{ project_id: '${id}', name: 'Sample film', available: true }] })
      : u === '/projects/open-recent' ? (window.__w23.opens += 1, Promise.resolve({ project: { project_id: o.body.project_id, name: 'Sample film', revision: 1 }, shoot: { revision: 1, state: {} }, ...(window.__w23.opens === 1 ? { landing: 'timeline' } : {}) }))
      : base(u, o) })()`
  // The agent as continuo_suite_action does it (start-bridge.cjs): enqueue, push the hint, wait for the ack.
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const last = () => page.evaluate(() => { const s = window.__fm.bridge.states; return s.length ? s[s.length - 1] : null })

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, FAKE(SAMPLE)] })
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.start && l.start.recent.length === 1 }, null, { timeout: 8000 })
  const r1 = await agent('open_project', { project_id: SAMPLE })
  // Signal: the published state names the project and a page other than start.
  await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id && l.page !== 'start' }, SAMPLE, { timeout: 8000 })
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.page === 'timeline' }, null, { timeout: 8000 }).catch(() => {})
  const s1 = await last()
  const tab1 = await page.evaluate(() => { const t = document.querySelector('[data-testid^="frame-page-"][aria-selected="true"]'); return t ? t.dataset.page : null })
  PL.step(r1 && r1.ok === true && s1.page === 'timeline' && tab1 === 'timeline',
    `${at} BCK-216: Hermes' open_project of a new Sample film lands on Cut like the Start tile (ack ${JSON.stringify(r1)}, published page ${s1 && s1.page}, selected tab ${tab1})`)
  await PL.shot('w23-first-hermes-sample-lands-cut')

  // The same project opened again (no landing): the window keeps the page it is on (Image here).
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, FAKE(SAMPLE), '(() => { window.__w23.opens = 1 })()'] })
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.start && l.start.recent.length === 1 }, null, { timeout: 8000 })
  const r2 = await agent('open_project', { project_id: SAMPLE })
  await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id && l.page !== 'start' }, SAMPLE, { timeout: 8000 })
  const s2 = await last()
  PL.step(r2 && r2.ok === true && s2.page === 'image', `${at} BCK-216: a later open keeps the last page (published page ${s2 && s2.page})`)
}
