'use strict'
// Film Suite page-live section W19G2rel (lane w19-g2rel; run alone with --only W19G2rel).
// Must group 2, "nothing gets lost, nothing crashes". One numbered block per item, in task order.
// 1. PRJ-061: after a Hermes restart the first GET /projects/recent answers "Gateway starting (deadline)". Start used to
//    set recent=[] and never read again (only Loose work, Hermes open_project: project_not_recent). Now Start reads
//    again until the list arrives: tiles appear with no action, Hermes open_project opens the tile, and the reads stop
//    after the first list (no polling after success; 1c runs before the open, as the open project's 10 s rename poll
//    is a separate, older read).
// 2. FRM-014 (regression guard, not a red step): the split crash (React #185 with Deliver on the main page) was fixed by
//    d81d5a49 (maintainer review: one Deliver pair per suite instance) before base 576677d1. On the bench (install 124 =
//    576677d1, Harbour Demo with Cut 1, Deliver main, Open in split > Right) 6 + 5 attempts gave 0 errors. This step
//    repeats that sequence 5 times at the FRM-014 split width 496 px (SplitTwo uses 560) and counts React errors.
// 4. IMG-103: the Create prompt is per project. Typed in project A, the switch to project B shows B's own (empty)
//    prompt, back in A the typed text is there again; the stored drafts hold A's text under A only.
// 5. GEM-043 (measured on the bench: every other draft field already survives): the Cut IN/OUT marks. An IN set on
//    Deliver survives Deliver -> Cut -> Deliver, Cut sees the same IN (its timeline range), and a renderer reload
//    keeps it; the stored marks are per project and timeline.
// 3. IMG-104: a home copied with cp -r loses the receipt-key file's private ACL; the backend now answers
//    image_state_not_private with its own text, and Start shows that text instead of the blanket line.
const path = require('path')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W19G2rel'
  const HARBOUR = 'prj_' + '7'.repeat(32), TEST = 'prj_' + '9'.repeat(32)
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])

  // ---- 1. PRJ-061 ----
  PL.frame = null
  const STARTING = () => { const base = window.fakeRest; window.__g2 = { reads: [], opens: [], beats: [] }
    window.fakeRest = (u, o) => {
      if (u === '/projects/recent') {
        window.__g2.reads.push(Date.now())
        if (window.__g2.reads.length === 1) return Promise.reject(new Error('Gateway starting (deadline)'))
        return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Harbour Demo', available: true }, { project_id: 'prj_' + '9'.repeat(32), name: 'test', available: true }] })
      }
      if (u === '/suite/bridge/state') window.__g2.beats.push(Date.now())
      if (u === '/projects/open-recent') { window.__g2.opens.push(o.body.project_id); return Promise.resolve({ project: { project_id: o.body.project_id, name: 'Harbour Demo', revision: 1 }, shoot: { revision: 1, state: {} } }) }
      return base(u, o) } }
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, STARTING] })
  // Changed by w21-pkg (BCK-212): an empty Recent now shows two tiles at once (Sample film + Loose work), so the wait reads
  // the project tiles the second read brings, not any two tiles.
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-start"] [data-testid="project-recent"]').length >= 2, null, { timeout: 8000 }).catch(() => {})
  const t1 = await page.evaluate(() => ({ names: [...document.querySelectorAll('[data-testid="project-start"] .fss-tile .fss-name')].map(n => n.textContent), reads: window.__g2.reads.length }))
  PL.step(t1.names.includes('Harbour Demo') && t1.names.includes('test') && t1.reads === 2,
    `${at} 1a PRJ-061: the first /projects/recent answers "Gateway starting", Start reads again by itself and shows the Recent tiles (two reads, no action) ${JSON.stringify(t1)}`)
  await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.start && l.start.recent.length === 2 }, null, { timeout: 6000 }).catch(() => {})
  // 1c. No polling after success: on Start, with no project open (the 10 s rename poll runs only for an open project),
  // wait for a published state at least 9 s after the last read (past the longest 8 s retry): the reads stay at two.
  await page.waitForFunction(() => { const g = window.__g2, last = g.reads[g.reads.length - 1]; return g.beats.some(b => b - last >= 9000) }, null, { timeout: 40000 }).catch(() => {})
  const n1 = await page.evaluate(() => { const g = window.__g2, last = g.reads[g.reads.length - 1]; return { reads: g.reads.length, beatAfter: Math.max(...g.beats) - last } })
  PL.step(n1.reads === 2 && n1.beatAfter >= 9000,
    `${at} 1c PRJ-061: after the list arrived the reads stop (no polling after success) ${JSON.stringify(n1)}`)
  const r1 = await agent('open_project', { project_id: HARBOUR })
  await page.waitForFunction(id => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.project && l.project.project_id === id }, HARBOUR, { timeout: 6000 }).catch(() => {})
  const s1 = await page.evaluate(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return { page: l && l.page, project: l && l.project && l.project.project_id, opens: window.__g2.opens.slice(), reads: window.__g2.reads.length } })
  PL.step(r1 && r1.ok === true && s1.project === HARBOUR && s1.opens.length === 1 && s1.opens[0] === HARBOUR,
    `${at} 1b PRJ-061: Hermes open_project opens the Recent tile after the retried read (not project_not_recent) ${JSON.stringify({ r1, s1 })}`)

  // ---- 2. FRM-014 (regression guard) ----
  const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const CUTFAKE = () => { const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => { const T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-05T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts) } }
  const react = from => PL.errors.slice(from).filter(e => /#185|Maximum update depth|Minified React error/i.test(e))
  const tries = []
  try {
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [CUTFAKE] })
    await page.evaluate(state => { window.__tl = { revision: 4, state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(() => { window.__shootContext.set({ kind: 'project', project: { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }, contextEpoch: 1914 }) })
    await page.waitForSelector('#page [data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    for (let k = 0; k < 5; k++) {
      await page.click('#page [data-testid="frame-page-deliver"]', { timeout: 5000 }).catch(() => {})
      await page.waitForFunction(() => { const r = document.querySelector('#page [data-testid="film-suite-page"]'); return r && r.dataset.page === 'deliver' }, null, { timeout: 6000 }).catch(() => {})
      const e0 = PL.errors.length
      await page.evaluate(() => window.__setSplit({ w: 496 }))
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="film-suite-page"]').length === 2, null, { timeout: 8000 }).catch(() => {})
      await page.waitForSelector('#split [data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
      const pages = await page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-page"]')].map(r => (r.closest('#split') ? 'split:' : 'main:') + r.dataset.page))
      tries.push({ pages: pages.join(','), react: react(e0).length })
      await page.evaluate(() => window.__setSplit(null))
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="film-suite-page"]').length === 1, null, { timeout: 8000 }).catch(() => {})
    }
  } finally {
    await page.evaluate(() => { window.__split = null; if (window.__setSplit) window.__setSplit(null) }).catch(() => {})
  }
  PL.step(tries.length === 5 && tries.every(x => x.react === 0 && x.pages === 'main:deliver,split:timeline'),
    `${at} 2 FRM-014: Deliver on the main page with a cut, the split opens at 496 px, 5 attempts: no React error (#185), main stays on Deliver, split on Cut ${JSON.stringify(tries)}`)

  // ---- 4. IMG-103 ----
  {
    const A = { project_id: 'prj_' + 'a'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
    const B = { project_id: 'prj_' + 'b'.repeat(32), name: 'Bench A', revision: 1, shoot: { revision: 1, state: {} } }
    const TA = 'harbour at dusk, portrait'
    const PROMPT = '[data-slot="image"] textarea[aria-label="Prompt"]'
    const field = () => page.evaluate(s => { const t = document.querySelector(s); return t ? t.value : null }, PROMPT)
    const to = async (p, n) => {
      await page.evaluate(([p, n]) => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: n }), [p, n])
      await page.waitForFunction(id => { const c = document.querySelector('[data-testid="film-suite-project"]'); return c && c.textContent.includes(id) }, p.name, { timeout: 6000 }).catch(() => {})
      await page.waitForSelector(PROMPT, { timeout: 8000 }).catch(() => {})
    }
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'
    await page.setViewportSize({ width: 1600, height: 1000 })
    await PL.install('full')
    await to(A, 1901)
    await page.fill(PROMPT, TA)
    await page.waitForFunction(([t, s]) => { const d = (window.__storage || {})['filmSuite.image.promptDraft']; return d && d[s] && (d[s].intent === t || d[s].manualPrompt === t) }, [TA, 'film_owner:' + A.project_id], { timeout: 6000 }).catch(() => {})
    await to(B, 1902)
    await page.waitForFunction(([s, t]) => { const x = document.querySelector(s); return x && x.value !== t }, [PROMPT, TA], { timeout: 4000 }).catch(() => {})
    const inB = await field()
    await to(A, 1903)
    await page.waitForFunction(([s, t]) => { const x = document.querySelector(s); return x && x.value === t }, [PROMPT, TA], { timeout: 4000 }).catch(() => {})
    const backA = await field()
    const drafts = await page.evaluate(() => { const d = (window.__storage || {})['filmSuite.image.promptDraft'] || {}; return Object.fromEntries(Object.entries(d).map(([k, v]) => [k.slice(-6), (v && (v.manualPrompt || v.intent)) || ''])) })
    PL.step(inB === '' && backA === TA && drafts[A.project_id.slice(-6)] === TA && !(B.project_id.slice(-6) in drafts),
      `${at} 4 IMG-103: a prompt typed in project A does not appear in project B after a switch, and comes back in A ${JSON.stringify({ inB, backA, drafts })}`)
  }

  // ---- 5. GEM-043 Cut IN/OUT ----
  {
    const PRJ = { project_id: 'prj_' + 'c'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
    // Design change w35-ui D (GEM-229, not a weakened check): no typed IN field; IN is set with I at the playhead and read
    // from the In–Out line (Entire timeline: the footer range's start)
    const IN = '[data-testid="tl-deliver-renderbar"]'
    const go = async p => { await page.click('#page [data-testid="frame-page-' + p + '"]', { timeout: 5000 }).catch(() => {}); await page.waitForFunction(p => { const r = document.querySelector('#page [data-testid="film-suite-page"]'); return r && r.dataset.page === p }, p, { timeout: 6000 }).catch(() => {}) }
    const boot = async () => {
      PL.frame = null // a previous section (W16Dlv) can leave the 496 px frame: Deliver is then compact (no IN field)
      PL.shootLive = false
      await PL.install('full', { before: [CUTFAKE] })
      await page.evaluate(state => { window.__tl = { revision: 4, state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1905 }) }, PRJ)
      await page.waitForSelector('#page [data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    }
    const inVal = () => page.evaluate(() => { const l = document.querySelector('[data-testid="tl-deliver"] [data-testid="tl-deliver-range-line"]'); if (l) return ((/^In (\S+)/.exec(l.textContent)) || [])[1] || null; const t = (document.querySelector('[data-testid="tl-deliver"] [data-testid="tl-deliver-range-text"]') || {}).textContent || ''; return ((/ · (\S+) – /.exec(t)) || [])[1] || null })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    await page.setViewportSize({ width: 1600, height: 1000 })
    await boot()
    await go('deliver')
    await page.waitForSelector(IN, { timeout: 6000 }).catch(() => {})
    const whole = await inVal()
    // As in w16-dlv: OUT at the playhead (O) makes IN – OUT choosable, then the IN field takes a typed time.
    await page.click('[data-testid="tl-deliver"] [data-testid="tl-deliver-strip"]', { position: { x: 400, y: 10 } }).catch(() => {})
    await page.keyboard.press('o')
    await page.waitForSelector('[data-testid="tl-deliver"] [data-testid="tl-deliver-range"]:not([disabled]):not([aria-disabled="true"]) option[value="marks"]:not([disabled])' /* w36-disabled 1 Deliver (merge-141): the select is reachable and In–Out enabled */, { state: 'attached', timeout: 4000 }).catch(() => {})
    await page.selectOption('[data-testid="tl-deliver"] [data-testid="tl-deliver-range"]', 'marks').catch(() => {})
    await page.evaluate(() => document.querySelector('[data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(48))
    await page.click('[data-testid="tl-deliver"] [data-testid="tl-deliver-tc"]').catch(() => {}); await page.keyboard.press('i')
    await page.waitForSelector('[data-testid="tl-deliver-in-line"]', { timeout: 4000 }).catch(() => {})
    await page.waitForFunction(() => { const l = document.querySelector('[data-testid="tl-deliver"] [data-testid="tl-deliver-range-line"]'); return Boolean(l && /^In 01:00:02:00 /.test(l.textContent)) }, null, { timeout: 3000 }).catch(() => {})
    const set = await inVal()
    const inIs = () => page.waitForFunction(() => { const l = document.querySelector('[data-testid="tl-deliver"] [data-testid="tl-deliver-range-line"]'); return Boolean(l && /^In 01:00:02:00 /.test(l.textContent)) }, null, { timeout: 3000 }).catch(() => {})
    await go('timeline'); await go('deliver')
    await page.waitForSelector(IN, { timeout: 6000 }).catch(() => {})
    await inIs()
    const afterCut = await inVal()
    await boot(); await go('deliver')
    await page.waitForSelector(IN, { timeout: 6000 }).catch(() => {})
    await inIs()
    const afterReload = await inVal()
    const stored = await page.evaluate(() => (window.__storage || {})['filmSuite.cut.marks'] || null)
    PL.step(whole === '01:00:00:00' && set === '01:00:02:00' && afterCut === '01:00:02:00' && afterReload === '01:00:02:00'
      && stored && Object.keys(stored).length === 1 && Object.keys(stored)[0].startsWith(PRJ.project_id + '/') && Object.values(stored)[0].in === 48 && Number.isInteger(Object.values(stored)[0].out),
      `${at} 5 GEM-043: an IN set on Deliver (01:00:02:00) survives Deliver -> Cut -> Deliver and a renderer reload, stored per project/timeline ${JSON.stringify({ whole, set, afterCut, afterReload, stored })}`)
  }

  // ---- 3. IMG-104 ----
  {
    const MSG = 'Image state files lost their private access rights (copied home folder)'
    const COPIED = () => { const base = window.fakeRest
      window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: [{ project_id: 'prj_' + 'd'.repeat(32), name: 'Harbour Demo', available: true }] })
        : u === '/projects/open-recent' ? Promise.resolve({ error: { code: 'image_state_not_private', message: 'Image state files lost their private access rights (copied home folder)' } })
        : base(u, o) }
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
    await page.setViewportSize({ width: 1600, height: 1000 })
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, COPIED] })
    await page.waitForSelector('[data-testid="project-start"] .fss-tile', { timeout: 8000 }).catch(() => {})
    await page.click('[data-testid="project-start"] .fss-tile >> nth=0').catch(() => {})
    await page.waitForFunction(() => /could not be opened|private access/.test((document.querySelector('[data-testid="project-start"]') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {})
    const s3 = await page.evaluate(() => { const r = document.querySelector('[data-testid="project-start"]'); return { named: r ? r.textContent.includes('Image state files lost their private access rights (copied home folder)') : false, generic: r ? r.textContent.includes('The project could not be opened.') : false } })
    PL.step(s3.named && !s3.generic, `${at} 3 IMG-104: opening a project on a copied home shows the named cause, not the blanket line ${JSON.stringify(s3)}`)
    void MSG
  }
}
