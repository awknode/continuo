'use strict'
// Film Suite page-live section W24RestAudio (--only W24RestAudio), lane w24-rest, Audio History / Undo (maintainer review):
// every marker path (Marker tool click, the "+" in the Markers head, the M key) writes ONE History row and ONE Undo step;
// an IN–OUT change writes its History row like its Undo; a press 1 px beside the IN edge without a move leaves IN where it
// is (was 0:03.853 -> 0:03.891). Reference: Logic / Resolve - a marker is an edit in the undo history; grabbing a handle
// never moves it. Boot as W10Audio's opened project (markers live in the project's timeline). Red on 306caf0a.
module.exports = PL => async () => {
  const page = PL.page, at = 'W24RestAudio'
  const SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    const S = window.__w24a = { calls: [], tl: { revision: 1, state: { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
      tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] } }, hist: [] }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' }
      if (url === '/voice/history/read') return { entries: [] }
      if (url === '/voice/history/add') { S.hist.push({ text: b.text, by: b.by }); return { entry: { by: b.by || 'artist', text: b.text, at: Date.now() / 1000 } } }
      if (url === '/projects/timeline/read') return { exists: true, revision: S.tl.revision, updated_at: null, label: '', by: 'artist', state: S.tl.state }
      if (url === '/projects/timeline/apply') { S.calls.push(JSON.parse(JSON.stringify(b))); S.tl.revision += 1; return { revision: S.tl.revision, created: [] } }
      return base(url, opts)
    }
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
  PL.shootLive = true
  PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
  await PL.install('full', { before: [FAKE] })
  await page.evaluate(() => { window.__fake.unanalysed = false; window.__fake.analyseMs = 400; window.__fake.tm = { calls: [], by: {}, conflict: false } })
  await page.evaluate(p => {
    const session = new Map()
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
    const before = window.fakeRest
    window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
    window.__pickList = ['D:/harbour']; window.hermesDesktop.selectPaths = async () => ['D:/harbour']
    window.__changeShootContext('open-project')
  }, PROJECT)
  const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
  // As W10Audio: ask for the project start until it is on screen (the shell may still be mounting).
  for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForSelector('[data-testid="project-start"]', { timeout: 250 }).catch(() => {}); await page.evaluate(() => window.__changeShootContext('open-project')) }
  await chooser.click()
  await page.waitForSelector('[data-seg="music"]', { timeout: 6000 })
  await page.click('[data-seg="music"]')
  await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 8000 })
  await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
  await require('./audio-edit-open-song.cjs')(page, SH)
  await page.waitForSelector(SH + '[data-testid="aud-tool-marker"]', { timeout: 15000 })
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 15000 })
  const rows = () => page.evaluate(() => (window.__w24a.hist || []).map(h => h.by + ':' + h.text))
  const applies = () => page.evaluate(() => window.__w24a.calls.map(c => c.ops && c.ops[0] && c.ops[0].op))
  const histWhen = n => page.waitForFunction(k => window.__w24a.hist.length >= k, n, { timeout: 4000 }).then(() => true, () => false)
  const undoTitle = () => page.evaluate(s => (document.querySelector(s + '[data-testid="aud-undo-b"]') || {}).title || '', SH)
  const wb = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height } }, SH)
  // 1. Marker tool click.
  await page.click(SH + '[data-testid="aud-tool-marker"]')
  await page.mouse.click(wb.l + wb.w * 0.3, wb.t + wb.h / 2)
  await page.waitForFunction(() => window.__w24a.calls.length >= 1, null, { timeout: 4000 })
  await histWhen(1)
  await page.click(SH + '[data-testid="aud-tool-select"]')
  const r1 = await rows()
  // 2. The "+" in the Markers head.
  await page.click(SH + '[data-testid="mpro-marker-add"]')
  await page.waitForFunction(() => window.__w24a.calls.length >= 2, null, { timeout: 4000 })
  const plusLogged = await histWhen(2)
  const r2 = await rows(), u2 = await undoTitle()
  PL.step(r1.length === 1 && /^artist:Marker at /.test(r1[0]) && plusLogged && r2.length === 2 && /^artist:Marker at /.test(r2[1]) && /Marker at/.test(u2),
    `${at}: the Marker tool and the "+" each write one History row and one Undo step ${JSON.stringify({ r2, u2 })}`)
  // 3. The M key on the timeline.
  await page.mouse.click(wb.l + wb.w * 0.6, wb.t + wb.h / 2)
  await page.keyboard.press('m')
  await page.waitForFunction(() => window.__w24a.calls.length >= 3, null, { timeout: 4000 })
  const mLogged = await histWhen(3)
  const r3 = await rows()
  await page.click(SH + '[data-testid="aud-undo-b"]')
  await page.waitForFunction(() => window.__w24a.calls.length >= 4, null, { timeout: 4000 }).catch(() => {})
  const ops = await applies()
  PL.step(mLogged && r3.length === 3 && /^artist:Marker at /.test(r3[2]) && ops.slice(0, 4).join() === 'add_marker,add_marker,add_marker,remove_marker',
    `${at}: the M key writes one History row and Undo removes that marker ${JSON.stringify({ r3, ops })}`)
  // 4. An IN–OUT change writes its History row (one per gesture).
  const n4 = (await rows()).length
  await page.fill(SH + '[data-testid="mpro-in"]', '0:08'); await page.press(SH + '[data-testid="mpro-in"]', 'Enter')
  const inoutLogged = await page.waitForFunction(k => window.__w24a.hist.length > k && /IN–OUT 0:08/.test(window.__w24a.hist[window.__w24a.hist.length - 1].text), n4, { timeout: 4000 }).then(() => true, () => false)
  const r4 = await rows()
  PL.step(inoutLogged && r4.length === n4 + 1, `${at}: an IN–OUT change writes one History row with its author ${JSON.stringify(r4.slice(n4))}`)
  // 5. A press 2 px beside the IN edge (snapping off with Alt, IN off the beat like the owner's 0:03.853), without a move,
  // leaves IN where it is; a real drag still moves it.
  await page.fill(SH + '[data-testid="mpro-in"]', '0:08.370'); await page.press(SH + '[data-testid="mpro-in"]', 'Enter')
  await page.waitForFunction(s => document.querySelector(s + '[data-testid="mpro-in"]').value === '0:08.370', SH, { timeout: 3000 })
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  const inBefore = await page.inputValue(SH + '[data-testid="mpro-in"]')
  const h = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="mpro-h-in"]'); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(40, b.height / 2) } }, SH)
  await page.keyboard.down('Alt'); await page.mouse.move(h.x + 2, h.y); await page.mouse.down(); await page.mouse.up(); await page.keyboard.up('Alt')
  const inAfter = await page.inputValue(SH + '[data-testid="mpro-in"]')
  await page.mouse.move(h.x + 1, h.y); await page.mouse.down(); await page.mouse.move(h.x + 41, h.y, { steps: 4 }); await page.mouse.up()
  await page.waitForFunction(([s, v]) => document.querySelector(s + '[data-testid="mpro-in"]').value !== v, [SH, inBefore], { timeout: 3000 }).catch(() => {})
  const inDragged = await page.inputValue(SH + '[data-testid="mpro-in"]')
  PL.step(inAfter === inBefore && inDragged !== inBefore, `${at}: a press 2 px beside IN leaves it (${inBefore} -> ${inAfter}); a 40 px drag moves it (${inDragged})`)
}
