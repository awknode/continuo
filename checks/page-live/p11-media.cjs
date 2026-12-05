'use strict'
// Film Suite page-live section P11Media (run alone with --only P11Media): lane p11-med. A folder picture in the Media
// column never disconnects Hermes and opens on Image, by hand and by Hermes. The fake /media/list answers like the
// backend (every asset carries its path-free ref folder:<32 hex>); the fake /suite/bridge/state refuses a state like
// routes/shared/suite_bridge.py validate_state (checks/lib/frame-fake.cjs). Each step fails on the base bundle (1af1c1de).
//  1. A click on a folder picture: the published state is accepted and media.selected is the picture's ref (no path).
//  2. Hermes media_select on that ref runs the click: the same published media state; a path is no id (media_not_shown).
//  3. A folder picture opens on the Image stage by click (and so by Hermes' media_select), double-click, Enter and the
//     menu's "Open in Image" (on Image and from Video); the published Image state has result.has_picture and the
//     picture's job; the same file twice is one import.
const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P11MED'
  const ROOT = 'D:/harbour-demo'
  const PROJECT = { project_id: 'prj_' + '11'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT], shoot: { revision: 1, state: { approvedRoots: [ROOT] } } }
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const FILES = (() => {
    const now = Date.now() / 1000
    const out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/live107-kf${i}.png`, name: `live107-kf${i}.png`, kind: 'image', bytes: 600000 + i, modified: now - 3600 - i * 60 })
    return out
  })()
  const SEED = files => {
    window.__fake.mediaFiles = { 'D:/harbour-demo': files }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/harbour-demo/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      return base(url, opts)
    }
  }
  const boot = async (mod, size = { width: 1600, height: 1000 }) => {
    PL.frame = null
    await page.setViewportSize(size)
    await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false }, mod).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': mod, 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify(FILES)})`] })
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
      window.__pickList = ['D:/harbour-demo']; window.hermesDesktop.selectPaths = async () => ['D:/harbour-demo']
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
  }
  const go = async id => {
    await page.click(`${BAR} [data-testid="frame-page-${id}"]`)
    await page.waitForFunction(i => { const p = document.querySelector('[data-testid="film-suite-page"]'); const c = document.querySelector('[data-testid="media-column"]'); return p && p.dataset.page === i && c && c.dataset.page === i }, id, { timeout: 6000 })
  }
  const tile = path => `${COL} [data-testid="media-col-item"][data-job-id="${path}"]`
  const waitFiles = n => page.waitForFunction(([c, root, k]) => { const col = document.querySelector(c); return col && [...col.querySelectorAll('[data-testid="media-col-item"]')].filter(i => String(i.dataset.jobId || '').startsWith(root + '/')).length >= k }, [COL, ROOT, n], { timeout: 9000 })
  // The ref the listing gave a path (what the backend's /media/list answered the page).
  const refOf = path => page.evaluate(async p => { const out = await window.fakeRest('/media/list', { method: 'POST', body: { approved_roots: ['D:/harbour-demo'] } }); window.__fake.mediaListCalls.pop(); return ((out.assets || []).find(a => a.path === p) || {}).ref || null }, path)
  // Waits until the page published a state after `n` states (accepted or refused), then reads both.
  const published = n => page.waitForFunction(k => { const B = window.__fm.bridge; return B.states.length + (B.refused || []).length > k }, n, { timeout: 6000 })
  const tally = () => page.evaluate(() => { const B = window.__fm.bridge; return B.states.length + (B.refused || []).length })
  const refused = () => page.evaluate(() => (window.__fm.bridge.refused || []).slice())
  // Hermes' continuo_suite_action through the fake bridge (as suite_bridge enqueues it); resolves to the page's ack.
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    await new Promise(r => { const t = setInterval(() => { if (B.acks.find(y => y.action_id === id)) { clearInterval(t); r() } }, 20) })
    return B.acks.find(y => y.action_id === id).ack
  }, [action, payload])
  const selectedIs = id => page.waitForFunction(([c, i]) => { const e = document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${i}"]`); return e && e.classList.contains('is-selected') }, [COL, id], { timeout: 4000 })

  // ===== Item 1: a click on a folder picture publishes its path-free ref and the state is accepted =====
  await boot('image')
  await go('image')
  await waitFiles(3)
  const pick = FILES[0].path
  const ref = await refOf(pick)
  const before = await tally()
  await page.click(`${tile(pick)} .fmc-tile`)
  await published(before)
  await page.waitForFunction(([c, id]) => { const e = document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"]`); return e && e.classList.contains('is-selected') }, [COL, pick], { timeout: 4000 })
  const s1 = await lastBridge(page)
  const r1 = await refused()
  PL.step(/^folder:[0-9a-f]{32}$/.test(String(ref)) && s1 && s1.media && s1.media.selected === ref && !r1.length && !JSON.stringify(s1).includes(ROOT),
    `${at} item 1: a click on a folder picture leaves Hermes connected: the published state is accepted and media.selected is its ref ${JSON.stringify({ ref, selected: s1 && s1.media && s1.media.selected, refused: r1 })}`)
  await PL.shot('p11-med-1-click-1600')

  // ===== Item 2: Hermes media_select on the ref = the click =====
  const other = FILES[1].path
  await page.click(`${tile(other)} .fmc-tile`)
  await selectedIs(other)
  await page.waitForFunction(r => { const s = window.__fm.bridge.states; const m = s.length && s[s.length - 1].media; return m && m.selected && m.selected !== r }, ref, { timeout: 4000 })
  const ack = await agent('media_select', { id: ref })
  await selectedIs(pick)
  await page.waitForFunction(r => { const s = window.__fm.bridge.states; const m = s.length && s[s.length - 1].media; return m && m.selected === r }, ref, { timeout: 4000 })
  const s2 = await lastBridge(page)
  const byPath = await agent('media_select', { id: pick })
  PL.step(ack && ack.ok === true && ack.applied && ack.applied.selected === ref && s2 && JSON.stringify(s2.media) === JSON.stringify(s1.media) && !(await refused()).length && byPath && byPath.ok === false && byPath.reason_code === 'media_not_shown',
    `${at} item 2: Hermes media_select on the folder ref selects the picture like the click (same published media state); its path is no id ${JSON.stringify({ ack, click: s1 && s1.media, agent: s2 && s2.media, byPath })}`)

  // ===== Item 3: a folder picture opens on the Image stage =====
  const LB = '[data-testid="lightbox"]'
  const jobOf = path => page.evaluate(p => (window.__fm.importIds || {})[p] || null, path)
  const stageIs = path => page.waitForFunction(p => { const id = (window.__fm.importIds || {})[p]; const s = window.__fake.bridge.state; return Boolean(id && s && s.result && s.result.job_id === id && s.result.has_picture === true) }, path, { timeout: 6000 }).then(() => true, () => false)
  const imageState = () => page.evaluate(() => { const s = window.__fake.bridge.state; return s && s.result ? { job_id: s.result.job_id, has_picture: s.result.has_picture } : null })
  const importsOf = path => page.evaluate(p => window.__fm.imports.filter(i => i.path === p).length, path)
  // 3a. The click of item 1 and Hermes' media_select of item 2 (on kf0, last): kf0 stands on the stage.
  const onClick = await stageIs(pick)
  PL.step(onClick && (await importsOf(pick)) === 1 && /^imgjob_/.test(String(await jobOf(pick))),
    `${at} item 3: a click (and Hermes media_select) on a folder picture on Image puts it on the stage, imported once ${JSON.stringify({ state: await imageState(), job: await jobOf(pick), imports: await importsOf(pick), other: await importsOf(other) })}`)
  // 3b. Double-click on another folder picture: on the stage, not only the large view.
  const third = FILES[2].path
  await page.dblclick(`${tile(third)} .fmc-tile`)
  const onDbl = await stageIs(third)
  const lbDbl = await page.locator(LB).count()
  PL.step(onDbl && lbDbl === 0, `${at} item 3: a double-click on a folder picture on Image puts it on the stage ${JSON.stringify({ state: await imageState(), job: await jobOf(third), lightbox: lbDbl })}`)
  // 3c. Enter on a folder picture's tile.
  await page.focus(`${tile(other)} .fmc-tile`)
  await page.keyboard.press('Enter')
  const onEnter = await stageIs(other)
  const lbEnter = await page.locator(LB).count()
  PL.step(onEnter && lbEnter === 0 && (await importsOf(other)) === 1, `${at} item 3: Enter on a folder picture on Image puts it on the stage (no second import) ${JSON.stringify({ state: await imageState(), job: await jobOf(other), lightbox: lbEnter, imports: await importsOf(other) })}`)
  // 3d. The menu of a folder picture and of a library picture: "Open in Image" first; it opens kf0 again (no second import).
  const menuRows = async sel => { await page.click(sel, { button: 'right' }); await page.waitForSelector('[data-testid="media-col-menu"]', { timeout: 4000 }); return page.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-menu"] [role="menuitem"]')].map(b => b.textContent)) }
  const rows = await menuRows(`${tile(pick)} .fmc-tile`)
  await PL.shot('p11-med-3-menu-1600')
  await page.click('[data-testid="media-col-menu-image"]')
  const onMenu = await stageIs(pick)
  PL.step(rows[0] === 'Open in Image' && rows.includes('Open large') && onMenu && (await importsOf(pick)) === 1,
    `${at} item 3: a folder picture's menu has "Open in Image" and it puts the picture on the stage ${JSON.stringify({ rows, state: await imageState(), imports: await importsOf(pick) })}`)
  // 3e. From Video: "Open in Image" switches to Image with the picture on the stage.
  await go('shoot')
  const onVideo = await page.locator(`${tile(third)} .fmc-tile`).count()
  const rowsV = onVideo ? await menuRows(`${tile(third)} .fmc-tile`) : []
  if (onVideo) await page.click('[data-testid="media-col-menu-image"]')
  const toImage = await page.waitForFunction(() => { const p = document.querySelector('[data-testid="film-suite-page"]'); return p && p.dataset.page === 'image' }, null, { timeout: 6000 }).then(() => true, () => false)
  const onStageV = toImage && await stageIs(third)
  PL.step(onVideo === 1 && rowsV[0] === 'Open in Image' && toImage && onStageV && (await importsOf(third)) === 1,
    `${at} item 3: on Video a folder picture's "Open in Image" opens Image with it on the stage ${JSON.stringify({ onVideo, rowsV, toImage, state: await imageState() })}`)
  await PL.shot('p11-med-3-open-from-video-1600')
}
