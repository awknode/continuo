'use strict'
// Film Suite page-live section W14Rules (lane w14-shell item 1; run alone with --only W14Rules).
// One measured rule check for every page (GEM-001 / GEM-002 / GEM-003; VISION "Never" 1 and 2), a tool for every lane:
// - prose: visible text, placeholder, title and aria-label of each surface against the status / instruction list
//   (seeded from the rows' measured evidence and checks/no-instructions-src.cjs). Visible text and placeholders are
//   judged by the whole list; a title / aria-label (where a disabled control names its reason, GEM-002) only by the
//   instruction part (an imperative next step, "first", "try again").
// - disabled: every [disabled] / [aria-disabled="true"] control without a title, or with a title that only repeats
//   its own name (no reason).
// - navigation: a button whose click only switches the page (film-suite-page data-page changes, or the page goes
//   into Start / Media; the project and the dialogs stay as they were). The frame's own page tabs and Start are the navigation and exempt.
// Surfaces: the frame bar, Start, Media (the library), the Jobs popover, Script, Image, Cut, Deliver (never Audio or
// Video: their own waves), empty (Loose work) and with the demo project, at 1600 x 1000 and 496 x 790, dark and light.
// Writes $TMPDIR/rules.json (per surface counts + the hits). ASSERTS zero for the lane's surfaces (frame, Start,
// Media, Jobs); the other pages are reported for the page lanes (the owner turns them into asserts after the merge).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, setSize, theme } = require('../lib/frame-measure.cjs')

// The list (GEM-001): status sentences, next-step sentences and the brief's banned words. Each entry [name, regex].
const PROSE = [
  ['yet', /\byet\b/i], ['first', /\bfirst\b/i], ['try again', /\btry again\b/i], ['Nothing here', /\bNothing (?:here|to show|yet)\b/i],
  ['Write a prompt', /\bWrite a prompt\b/i], ['Add a picture to start', /\bAdd a picture to start\b/i], ['Ready', /^Ready\.?$/],
  ['Sent word for word', /\bSent word for word\b/i], ['Checking…', /^Checking(?:…|\.\.\.)$/], ['One at a time', /\bOne at a time\b/i],
  ['No … (empty-state status)', /^No [a-z][^·]*$/], ['Generating', /\bGenerating\b/], ['queued', /\bqueued\b/i], ['pane', /\bpane\b/i],
  ['an imperative sentence', /^(?:Choose|Pick|Select|Wait|Try|Use|Click|Press|Drag|Drop|Type|Open|Add|Write|Import|Create|Start|Finish|Save|Close|Stop)\b[^·()]*\.$/]
]
// For a title / aria-label: only the instruction part (a reason like "No project open" is what GEM-002 asks for).
const TIP = new Set(['first', 'try again', 'Write a prompt', 'Add a picture to start', 'Nothing here', 'yet', 'an imperative sentence'])

const SCAN = ([root, prose, tip]) => {
  const R = document.querySelector(root)
  if (!R) return null
  const rx = prose.map(([n, s, f]) => [n, new RegExp(s, f)])
  const shown = e => e.getClientRects().length && !e.closest('[hidden]') && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.fw-sr,[data-diagnostic],[data-user-text]')
  const name = e => (e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)
  const hits = []
  const judge = (where, text, el, only) => { const t = String(text || '').replace(/\s+/g, ' ').trim(); if (!t) return
    for (const [n, r] of rx) if ((!only || only.has(n)) && r.test(t)) { hits.push({ rule: n, where, text: t.slice(0, 80), at: name(el) }); break } }
  for (const e of R.querySelectorAll('*')) {
    if (e.tagName === 'STYLE' || e.tagName === 'SCRIPT' || !shown(e)) continue
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ')
    judge('text', own, e)
    if (e.placeholder) judge('placeholder', e.placeholder, e)
    const tset = new Set(tip)
    if (e.title) judge('title', e.title, e, tset)
    if (e.getAttribute('aria-label')) judge('aria-label', e.getAttribute('aria-label'), e, tset)
  }
  const disabled = [...R.querySelectorAll('button:disabled,input:disabled,select:disabled,textarea:disabled,[aria-disabled="true"]')].filter(shown).map(e => {
    const own = (e.textContent || '').replace(/\s+/g, ' ').trim()
    const title = (e.title || '').trim()
    return { at: name(e), title, own }
  }).filter(d => !d.title || d.title === d.own)
  return { prose: hits, disabled }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W14Rules'
  const fs = PL.fs, path = PL.path
  const PROJECT = { project_id: 'prj_' + '14'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: ['D:/harbour-demo'] }
  const views = scriptViews(PROJECT.name)
  const BAR = '[data-testid="frame-bar"]', START = '[data-testid="project-start"]', PG = '[data-testid="film-suite-page"]'
  const OWN = new Set(['frame', 'start', 'media', 'jobs'])
  const prose = PROSE.map(([n, r]) => [n, r.source, r.flags])
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const boot = async (size, withProject) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    // As W12Frame: Loose work first, then (the demo state) the project context the host restores.
    const noJobs = `(() => { const base = window.fakeRest; window.fakeRest = (u, o) => u === '/jobs/list' ? Promise.resolve({ schema: 'studio.jobs-list/1', owner_scope: (o.body || {}).owner_scope, jobs: [], sources: { image: 'ok', shoot: 'ok' } }) : base(u, o) })()`
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE].concat(withProject ? [] : [noJobs]) })
    if (withProject) await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 141 }) }, PROJECT)
    await page.waitForSelector(BAR, { timeout: 8000 })
    // At 496 the chip is the icon alone (frame decision 2): its title names the project.
    if (withProject) await page.waitForFunction(([b, n]) => ((document.querySelector(b + ' [data-testid="film-suite-project"]') || {}).title || '').includes(n), [BAR, PROJECT.name], { timeout: 8000 })
    await page.evaluate(() => { window.confirm = () => false })
  }
  const pageNow = () => page.evaluate(s => { const p = document.querySelector(s); return p ? { page: p.dataset.page, screen: p.dataset.screen } : null }, PG)
  // Deliver opens only over a cut with clips (context-shell openPage): without one its tab stays, and the page reports
  // 'deliver' as not reached (skipped[] in rules.json) instead of a timeout.
  const skipped = []
  const openPage = async (id, tag) => {
    if (id === 'deliver') {
      await page.click(`${BAR} [data-testid="frame-page-deliver"]`)
      const ok = await page.waitForFunction(s => (document.querySelector(s) || {}).dataset?.page === 'deliver', PG, { timeout: 4000 }).then(() => true, () => false)
      if (!ok) skipped.push(`deliver ${tag}: ${JSON.stringify(await pageNow())}`)
      await settle(); return ok
    }
    await page.click(`${BAR} [data-testid="frame-page-${id}"]`)
    await page.waitForFunction(([s, id]) => { const p = document.querySelector(s); return p && p.dataset.page === id && p.dataset.screen !== 'start' }, [PG, id], { timeout: 8000 })
      .catch(async e => { throw new Error(`open ${id}: ${JSON.stringify(await pageNow())} ${String(e).slice(0, 80)}`) })
    await settle(); return true
  }
  const out = {}
  const record = (surface, tag, res) => {
    const o = out[surface] = out[surface] || { prose: 0, disabled: 0, navigation: 0, hits: [] }
    if (!res) { o.missing = (o.missing || []).concat(tag); return }
    o.prose += res.prose.length; o.disabled += res.disabled.length
    for (const h of res.prose) o.hits.push({ tag, kind: 'prose', ...h })
    for (const d of res.disabled) o.hits.push({ tag, kind: 'disabled', ...d })
  }
  const scan = async (surface, root, tag) => record(surface, tag, await page.evaluate(SCAN, [root, prose, [...TIP]]))

  // The click probe: each enabled button of a surface, clicked once; a click whose only effect is another page.
  const probe = async (surface, root, back, tag) => {
    const list = await page.evaluate(r => [...document.querySelectorAll(r + ' button')].filter(b => b.getClientRects().length && !b.disabled && !b.closest('[hidden]')).map((b, i) => ({ i, id: b.getAttribute('data-testid') || '', label: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40) })), root)
    for (const b of list) {
      // The frame's navigation: the page tabs, Start and the Media tab (frame decision R2: Start + pages + Media).
      if (/^frame-page-/.test(b.id) || b.id === 'film-suite-media-tab') continue
      const before = await page.evaluate(([s, bar]) => { const p = document.querySelector(s), c = document.querySelector(bar + ' [data-testid="film-suite-project"]')
        return { page: p.dataset.page, screen: p.dataset.screen, project: c ? c.title : '', dialogs: document.querySelectorAll('[role="dialog"],[role="menu"]').length } }, [PG, BAR])
      const hit = await page.evaluate(([r, b]) => { const all = [...document.querySelectorAll(r + ' button')].filter(x => x.getClientRects().length && !x.disabled && !x.closest('[hidden]'))
        const el = (b.id && all.find(x => x.getAttribute('data-testid') === b.id)) || all.find(x => (x.getAttribute('aria-label') || x.textContent || '').trim().slice(0, 40) === b.label)
        if (!el) return false; el.click(); return true }, [root, b])
      if (!hit) continue
      await settle()
      const after = await page.evaluate(([s, bar]) => { const p = document.querySelector(s), c = document.querySelector(bar + ' [data-testid="film-suite-project"]')
        return { page: p.dataset.page, screen: p.dataset.screen, project: c ? c.title : '', dialogs: document.querySelectorAll('[role="dialog"],[role="menu"]').length } }, [PG, BAR])
      // Another page, or from the page into Start / Media. Closing an overlay back onto the same page (Media's Back,
      // Esc) closes its own surface and is not navigation (Lightroom: the loupe's close).
      const moved = after.page !== before.page || (before.screen === 'module' && after.screen !== 'module')
      if (moved && after.project === before.project && after.dialogs <= before.dialogs) {
        const o = out[surface] = out[surface] || { prose: 0, disabled: 0, navigation: 0, hits: [] }
        o.navigation += 1; o.hits.push({ tag, kind: 'navigation', at: b.id || b.label, from: before.page + '/' + before.screen, to: after.page + '/' + after.screen })
      }
      await page.keyboard.press('Escape')
      await back()
    }
  }

  for (const withProject of [false, true]) {
    for (const size of SIZES) {
      await boot(size, withProject)
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        await settle()
        const tag = `${withProject ? 'demo' : 'empty'} ${size.tag} ${mode}`
        await scan('frame', BAR, tag)
        // Jobs popover
        await page.click(`${BAR} [data-testid="film-suite-jobs-toggle"]`)
        await page.waitForSelector('[data-testid="film-suite-jobs"]', { timeout: 5000 })
        await page.waitForFunction(() => !document.querySelector('[data-testid="film-suite-jobs"] [aria-busy="true"]'), null, { timeout: 5000 })
        await settle()
        await scan('jobs', '[data-testid="film-suite-jobs"]', tag)
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => !document.querySelector('[data-testid="film-suite-jobs"]'), null, { timeout: 5000 })
        // Start
        await page.click(`${BAR} [data-testid="frame-page-start"]`)
        await page.waitForSelector(START, { timeout: 5000 })
        await settle()
        await scan('start', START, tag)
        await page.keyboard.press('Escape')
        await page.waitForFunction(s => !document.querySelector(s), START, { timeout: 5000 })
        // The pages
        for (const id of ['script', 'image', 'timeline', 'deliver']) {
          if (await openPage(id, tag)) await scan(id === 'timeline' ? 'cut' : id, '[data-testid="film-suite-work"]', tag)
        }
        // Media (the library)
        await page.click(`${BAR} [data-testid="film-suite-media-tab"]`)
        await page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 8000 })
        await settle()
        await scan('media', '[data-testid="film-suite-media"]', tag)
        await page.click(`${BAR} [data-testid="film-suite-media-tab"]`)
        await page.waitForFunction(() => !document.querySelector('[data-testid="film-suite-media"]'), null, { timeout: 5000 })
        await openPage('script')
      }
      if (size.tag === '1600') {
        // The click probe once per state (a page switch does not depend on size or theme).
        const tag = `${withProject ? 'demo' : 'empty'} 1600 dark`
        await theme(page, 'dark')
        await probe('frame', BAR, async () => { await page.evaluate(([s, bar]) => { const p = document.querySelector(s); if (p.dataset.screen === 'start' || p.dataset.page !== 'script') document.querySelector(bar + ' [data-testid="frame-page-script"]')?.click() }, [PG, BAR]); await settle() }, tag)
        for (const id of ['script', 'image', 'timeline', 'deliver']) {
          if (!(await openPage(id, tag))) continue
          await probe(id === 'timeline' ? 'cut' : id, '[data-testid="film-suite-work"]', async () => {
            const now = await pageNow()
            if (now.page !== id || now.screen === 'start' || now.screen === 'media') { await page.keyboard.press('Escape'); const n2 = await pageNow(); if (n2.page !== id || n2.screen === 'start' || n2.screen === 'media') await openPage(id) }
          }, tag)
        }
        await page.click(`${BAR} [data-testid="film-suite-media-tab"]`)
        await page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 8000 })
        await probe('media', '[data-testid="film-suite-media"]', async () => {
          if (!(await page.$('[data-testid="film-suite-media"]'))) { await page.click(`${BAR} [data-testid="film-suite-media-tab"]`); await page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 8000 }) }
        }, tag)
      }
    }
  }
  for (const o of Object.values(out)) o.hits = o.hits.slice(0, 60)
  const file = path.join(process.env.TMPDIR || require('os').tmpdir(), 'rules.json')
  fs.writeFileSync(file, JSON.stringify({ skipped, ...out }, null, 1))
  const counts = Object.fromEntries(Object.entries(out).map(([k, o]) => [k, { prose: o.prose, disabled: o.disabled, navigation: o.navigation }]))
  console.log(`${at}: rules.json ${file} ${JSON.stringify(counts)}`)
  for (const s of ['frame', 'start', 'media', 'jobs']) {
    const o = out[s] || { prose: -1, disabled: -1, navigation: -1, hits: [], missing: ['never scanned'] }
    const kinds = k => JSON.stringify(o.hits.filter(h => h.kind === k).slice(0, 6))
    PL.step(!o.missing && o.prose === 0, `${at} GEM-001 ${s}: no status or instruction prose (visible text, placeholder, title, aria-label), empty + demo, 1600 + 496, dark + light (${o.prose}) ${kinds('prose')}`)
    PL.step(!o.missing && o.disabled === 0, `${at} GEM-002 ${s}: every disabled control names its reason in its title (${o.disabled}) ${kinds('disabled')}`)
    PL.step(!o.missing && o.navigation === 0, `${at} GEM-003 ${s}: no button that only switches the page (${o.navigation}) ${kinds('navigation')}`)
  }
  for (const s of Object.keys(out).filter(k => !OWN.has(k))) console.log(`${at} report ${s}: prose ${out[s].prose}, disabled without reason ${out[s].disabled}, navigation-only ${out[s].navigation}`)
}
