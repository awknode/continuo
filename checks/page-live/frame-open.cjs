'use strict'
// Film Suite page-live section W12Frame (lane w12-o-frame; run alone with --only W12Frame).
// Wave 12 optics, section 9 rule A (maintainer decision): selected / pressed / current = Hermes Tabs /
// SegmentedControl active (bg-background + shadow-xs/sm, text primary), never the accent; chrome neutral.
// Every claim is a computed value (background, border, box-shadow, colour, height) compared with the resolved
// Hermes token on the same page, at 1600 x 1000 and 496 x 790, dark and light. Items:
// - M-25 frame bar current page tab; M-27 frame bar surface = --ui-bg-chrome; M-26 Open Media = ghost button
// - M-32/M-33/M-34 Start Recent (current tile, neutral well, density)
// - M-158..M-163 Media column + library selections, AA, source tab height
// - M-205 Jobs: one row per refused take
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')

// In-page helpers: resolve a CSS colour/shadow expression on a probe in the given scope, read an element's paint.
const HELPERS = `(() => {
  window.__w12 = window.__w12 || {}
  window.__w12.resolve = (scope, prop, value) => { const host = document.querySelector(scope) || document.body; const d = document.createElement('div'); d.style.cssText = 'position:absolute;width:1px;height:1px;' + prop + ':' + value; host.appendChild(d); const v = getComputedStyle(d)[prop === 'background' ? 'backgroundColor' : prop === 'box-shadow' ? 'boxShadow' : 'color']; d.remove(); return v }
  window.__w12.paint = e => { if (!e) return null; const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return { bg: cs.backgroundColor, shadow: cs.boxShadow, border: cs.borderTopColor, bw: cs.borderTopWidth, bbw: cs.borderBottomWidth, bbc: cs.borderBottomColor, color: cs.color, outline: cs.outlineStyle, h: Math.round(r.height), w: Math.round(r.width) } }
})()`
const install = page => page.evaluate(HELPERS)
// Hermes shadow-xs / shadow-sm are black at a few per cent (Chromium prints color(srgb 0 0 0 / a) for color-mix).
const BLACK = /(?:rgba?\(0, 0, 0|color\(srgb 0 0 0)/
const transparent = c => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c) || /\/ 0\)$/.test(c)

const { mediaBin, mediaType } = require('../lib/media-filter.cjs') // w32-fix5 GEM-202: the funnel menu
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W12Frame'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const BAR = '[data-testid="frame-bar"]'
  const boot = async (size, mod = 'image') => {
    await setSize(PL, size)
    await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m }, mod)
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 77 }) }, PROJECT)
    await page.waitForSelector(BAR + ' .fsb-tab.is-on', { timeout: 8000 }).catch(() => {})
    await install(page)
  }

  // ---- M-25 / M-26 / M-27: the frame bar ------------------------------------
  for (const size of SIZES) {
    await boot(size)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const m = await page.evaluate(b => {
        const W = window.__w12, bar = document.querySelector(b)
        const tab = bar && bar.querySelector('.fsb-tab.is-on'), media = bar && bar.querySelector('[data-testid="film-suite-media-tab"]')
        return { bar: W.paint(bar), tab: W.paint(tab), media: W.paint(media),
          want: { chrome: W.resolve(b, 'background', 'var(--ui-bg-chrome)'), tertiary: W.resolve(b, 'background', 'var(--ui-bg-tertiary)'), sel: W.resolve(b, 'background', 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'),
            accent: W.resolve(b, 'background', 'var(--ui-accent)'), tint: W.resolve(b, 'background', 'var(--ui-control-active-background)'), primary: W.resolve(b, 'color', 'var(--ui-text-primary)') } }
      }, BAR)
      const tag = `${at} ${size.tag} ${mode}`
      PL.step(m.bar && m.bar.bg === m.want.chrome && m.bar.bg !== m.want.tertiary,
        `${tag} M-27: the frame bar is painted --ui-bg-chrome (Hermes chrome), not the accent-mixed --ui-bg-tertiary ${JSON.stringify({ bar: m.bar && m.bar.bg, want: m.want.chrome, tertiary: m.want.tertiary })}`)
      PL.step(m.tab && m.tab.bg === m.want.sel && m.tab.bg !== m.want.tint && m.tab.bg !== m.want.accent && !/inset/.test(m.tab.shadow) && BLACK.test(m.tab.shadow) && transparent(m.tab.border) && m.tab.color === m.want.primary,
        `${tag} M-25: the current page tab = Hermes Tabs active: background --fw-sel-bg (bg-background), shadow-xs, no tint, no border, no inset underline, text primary ${JSON.stringify({ tab: m.tab, sel: m.want.sel, tint: m.want.tint })}`)
      PL.step(m.media && transparent(m.media.bg) && transparent(m.media.border),
        `${tag} M-26: Open Media is a ghost button (no fill, no border) ${JSON.stringify(m.media)}`)
    }
    await theme(page, 'dark')
    // Open Media: its pressed state is the selection look, never the accent fill (a second primary).
    await page.click(BAR + ' [data-testid="film-suite-media-tab"]').catch(() => {})
    await page.waitForSelector(BAR + ' [data-testid="film-suite-media-tab"].is-on', { timeout: 5000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const o = await page.evaluate(b => { const W = window.__w12, e = document.querySelector(b + ' [data-testid="film-suite-media-tab"]')
        return { on: e && e.classList.contains('is-on'), p: W.paint(e), sel: W.resolve(b, 'background', 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'), accent: W.resolve(b, 'background', 'var(--ui-accent)') } }, BAR)
      PL.step(o.on && o.p.bg === o.sel && o.p.bg !== o.accent && transparent(o.p.border) && !/inset/.test(o.p.shadow) && BLACK.test(o.p.shadow),
        `${at} ${size.tag} ${mode} M-26: Open Media while the library is open = the selection look (bg-background + shadow), not the accent fill ${JSON.stringify(o)}`)
      if (size.tag === '1600') await PL.shot(`w12-frame-media-open-${size.tag}-${mode}`)
    }
    await theme(page, 'dark')
    await page.keyboard.press('Escape')
  }
  // ---- M-32 / M-33 / M-34: Start (Recent) ----------------------------------
  // Start from the bar with the project open: Recent = that project (current) + Loose work, two tiles.
  const recentOne = `(() => { const base = window.fakeRest; window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: [{ project_id: '${PROJECT.project_id}', name: '${PROJECT.name}', available: true }] }) : base(u, o) })()`
  const START = '[data-testid="project-start"]'
  for (const size of SIZES) {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, recentOne] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 77 }) }, PROJECT)
    await page.waitForSelector(BAR + ' [data-testid="frame-page-start"]', { timeout: 8000 }).catch(() => {})
    await page.click(BAR + ' [data-testid="frame-page-start"]').catch(() => {})
    await page.waitForSelector(START + ' .fss-tile.is-current', { timeout: 8000 }).catch(() => {})
    await install(page)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const s = await page.evaluate(([st, b]) => {
        const W = window.__w12, root = document.querySelector(st); if (!root) return null
        const cur = root.querySelector('.fss-tile.is-current'), other = [...root.querySelectorAll('.fss-tile')].find(t => t !== cur)
        const pic = cur && cur.querySelector('.fss-pic'), opic = other && other.querySelector('.fss-pic')
        const tiles = [...root.querySelectorAll('.fss-tile')], rr = root.getBoundingClientRect(), bar = document.querySelector(b)
        const lock = root.querySelector('[data-testid="start-lockup"]') || root.querySelector('.fss-lock')
        const lastBottom = Math.max(...tiles.map(t => t.getBoundingClientRect().bottom))
        const spread = c => { const m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(c) || /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return null; const v = [1, 2, 3].map(i => Number(m[i]) / (/srgb/.test(c) ? 1 : 255)); return Math.round((Math.max(...v) - Math.min(...v)) * 1000) / 1000 }
        return { n: tiles.length, tile: W.paint(cur), pic: W.paint(pic), opic: W.paint(opic), picSpread: spread(getComputedStyle(pic).backgroundColor),
          want: { sel: W.resolve(st, 'background', 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'), row: W.resolve(st, 'background', 'var(--fw-row-sel)'), base: W.resolve(st, 'background', 'var(--ui-bg-chrome)'), accent: W.resolve(st, 'background', 'var(--ui-accent)'), tertiary: W.resolve(st, 'background', 'var(--ui-bg-tertiary)') },
          top: lock ? Math.round(lock.getBoundingClientRect().top - rr.top) : null, below: Math.round((bar ? Math.min(bar.getBoundingClientRect().top, rr.bottom) : rr.bottom) - lastBottom) }
      }, [START, BAR])
      const tag = `${at} Start ${size.tag} ${mode}`
      PL.step(s && s.tile && s.tile.bg === s.want.row && s.tile.bg !== s.want.base && s.tile.shadow === 'none' && s.pic.border === s.opic.border && s.pic.border !== s.want.accent,
        `${tag} M-32 + w12-look2 (decision 4): the current Recent tile is a selected row (--fw-row-sel fill, no shadow; the selection look on the background measured Δ0-2), its picture border is the neutral one of the other tiles, no accent ${JSON.stringify(s && { tile: s.tile, pic: s.pic.border, other: s.opic.border, want: s.want })}`)
      PL.step(s && s.pic.bg !== s.want.tertiary && s.picSpread !== null && s.picSpread <= 0.02,
        `${tag} M-33: Recent picture placeholders lie on a neutral well (grey: channel spread <= 0.02), not the accent-mixed --ui-bg-tertiary ${JSON.stringify(s && { pic: s.pic.bg, spread: s.picSpread, tertiary: s.want.tertiary })}`)
      if (size.tag === '1600') {
        PL.step(s && s.n === 2 && s.below <= s.top + 24,
          `${tag} M-34: two Recent tiles at 1600 leave no empty band under them: the space below the tiles (${s && s.below}px) is at most the space above the lockup (${s && s.top}px) + 24 ${JSON.stringify(s && { n: s.n, top: s.top, below: s.below })}`)
        await PL.shot(`w12-start-${size.tag}-${mode}`)
      }
    }
    await theme(page, 'dark')
  }
  // ---- M-158..M-163: Media column and library ------------------------------
  // Every pressed / selected control on the column and the library: the selection look, no accent and no tint.
  const MD = '[data-testid="film-suite-media"]', COL = '[data-testid="media-column"]'
  const selScan = root => page.evaluate(([r, black]) => {
    const BLACK = new RegExp(black), W = window.__w12, host = document.querySelector(r); if (!host) return null
    const want = { sel: W.resolve(r, 'background', 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'), row: W.resolve(r, 'background', 'var(--fw-row-sel)'), accent: W.resolve(r, 'background', 'var(--ui-accent)'), tint: W.resolve(r, 'background', 'var(--ui-control-active-background)'), primary: W.resolve(r, 'color', 'var(--ui-text-primary)') }
    const acc = want.accent.replace(/\s/g, '')
    const els = [...host.querySelectorAll('[aria-pressed=true],[aria-selected=true]')].filter(e => e.getClientRects().length && !e.classList.contains('fmc-tile') && !e.classList.contains('fsp-m-tile'))
    // w12-look2 (decision 4): a library bin is a selected list row (--fw-row-sel, no shadow); every other pressed control the selection look.
    const bad = els.map(e => ({ id: e.dataset.testid || e.className, row: e.classList.contains('fml-bin'), p: W.paint(e) })).filter(x => (x.row ? x.p.bg !== want.row || x.p.shadow !== 'none' : x.p.bg !== want.sel || !BLACK.test(x.p.shadow)) || [x.p.border, x.p.bbc].some(c => c.replace(/\s/g, '') === acc) || x.p.color !== want.primary)
    return { n: els.length, ids: els.map(e => e.dataset.testid || e.getAttribute('aria-label') || e.className), bad: bad.slice(0, 6), want }
  }, [root, BLACK.source])
  for (const size of SIZES) {
    await boot(size)
    await page.waitForSelector(COL + ' [data-testid="media-col-item"]', { timeout: 8000 }).catch(() => {})
    if (size.tag === '1600') {
      await page.click(COL + ' [data-testid="media-col-item"] .fmc-tile').catch(() => {})
      await page.waitForSelector(COL + ' .fmc-cell.is-selected', { timeout: 5000 }).catch(() => {})
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
        // Changed by w32-fix5 GEM-202: the type filters are ticks in the funnel menu; the pressed control in the column is the
        // funnel itself while a filter is set (Kept here), with the same selection look.
        await mediaBin(page, 'kept', COL + ' ')
        const c = await selScan(COL)
        await mediaBin(page, 'all', COL + ' ')
        PL.step(c && c.ids.includes('media-col-filter') && c.bad.length === 0,
          `${at} column ${size.tag} ${mode} M-158: the column's pressed funnel and tile-size toggle when on = the selection look (bg-background + shadow, text primary), no tint, no accent ${JSON.stringify(c)}`)
        const t = await page.evaluate(c => { const cell = document.querySelector(c + ' .fmc-cell.is-selected'); if (!cell) return null
          const f = cell.querySelector('.fmc-frame'), a = getComputedStyle(f, '::after'), img = f.querySelector('img')
          return { ring: a.boxShadow, content: a.content, z: a.zIndex, frame: getComputedStyle(f).boxShadow, img: Boolean(img), primary: window.__w12.resolve(c, 'color', 'var(--ui-text-primary)'), accent: window.__w12.resolve(c, 'color', 'var(--ui-accent)') } }, COL)
        PL.step(t && t.content !== 'none' && t.ring.startsWith(t.primary) && /inset/.test(t.ring) && / 0px 0px 0px 2px inset$/.test(t.ring) && !t.ring.includes(t.accent),
          `${at} column ${size.tag} ${mode} M-163: the selected column tile carries a 2 px ring in --ui-text-primary drawn OVER the picture (::after), not the accent ${JSON.stringify(t)}`)
        await PL.shot(`w12-column-${size.tag}-${mode}`)
      }
      await theme(page, 'dark')
    }
    await page.click(BAR + ' [data-testid="film-suite-media-tab"]').catch(() => {})
    // The source tabs show once a folder is added (the folder picker, as the artist adds one).
    await page.waitForSelector(MD + ' [data-testid="media-add-folder"]', { timeout: 6000 }).catch(() => {})
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['D:/footage'] })
    const narrowLib = !(await page.locator(MD + ' [data-testid="media-bins"]').count())
    if (narrowLib) { if (await page.locator(MD + ' select[data-testid="media-lib-bin"]').count()) await page.selectOption(MD + ' select[data-testid="media-lib-bin"]', '+folder').catch(() => {}) }
    else if (!(await page.locator(MD + ' [data-folder="true"]').count())) await page.click(MD + ' [data-testid="media-add-folder"] >> nth=0').catch(() => {})
    await page.waitForFunction(m => document.querySelector(m + ' [data-folder="true"]') || [...((document.querySelector(m + ' select[data-testid="media-lib-bin"]') || {}).options || [])].some(o => o.value.startsWith('folder:')), MD, { timeout: 6000 }).catch(() => {})
    if (!narrowLib) await page.click(MD + ' [data-testid="media-bin"][data-bin="all"]').catch(() => {})
    await page.waitForSelector(MD + ' [data-testid="media-lib-view-grid"][aria-pressed="true"], ' + MD + ' [data-testid="media-lib-more"]', { timeout: 6000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      const l = await selScan(MD)
      const tag = `${at} library ${size.tag} ${mode}`
      // w36-media: the pressed controls are the view switch (and at 1600 the place row); Type is a select now.
      PL.step(l && (size.tag === '496' ? l.bad.length === 0 : l.ids.includes('media-lib-view-grid') && l.bad.length === 0),
        `${tag} M-159/M-160: view switch, tile size and places when on = the selection look, no tint, no accent border ${JSON.stringify(l)}`)
      const src = await page.evaluate(m => [...document.querySelectorAll(m + ' [data-testid="media-bin"], ' + m + ' [data-folder="true"], ' + m + ' select[data-testid="media-lib-bin"]')].map(b => Math.round(b.getBoundingClientRect().height)), MD)
      PL.step(src.length >= 1 && src.every(h => h >= 24), `${tag} M-162: the library places (sidebar rows, the place select at 496) are at least 24 px high ${JSON.stringify(src)}`)
      const a = await audit(page, MD)
      PL.step(a && a.n > 5 && a.lowC.length === 0, `${tag} M-161: every library text reaches AA (4.5) ${JSON.stringify(a && { n: a.n, minC: a.minC, low: a.lowC.slice(0, 8) })}`)
      // The inventory's AA failures (L-35) were text in the accent (Back) and in a 72 % base mix (captions, labels): skin-dependent.
      // Text tiers = Hermes (section 9.5): no library text in either colour, whatever the skin's accent.
      const tiers = await page.evaluate(m => { const W = window.__w12, root = document.querySelector(m)
        const accent = W.resolve(m, 'color', 'var(--ui-accent)'), mix = W.resolve(m, 'color', 'color-mix(in srgb,var(--ui-base,#e9e7e4) 72%,transparent)')
        const off = [...root.querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
          .filter(e => { const c = getComputedStyle(e).color; return c === accent || c === mix }).map(e => e.textContent.trim().slice(0, 24))
        return { off: off.slice(0, 8), n: off.length, accent, mix } }, MD)
      PL.step(tiers.n === 0, `${tag} M-161: no library text in the accent or the 72 % base mix (Hermes text tiers only) ${JSON.stringify(tiers)}`)
      if (size.tag === '1600') await PL.shot(`w12-library-${size.tag}-${mode}`)
    }
    await theme(page, 'dark')
    await page.keyboard.press('Escape')
  }
  // ---- M-205: Jobs, one row per refused take ---------------------------------
  // The backend refuses a Shoot submit (reason_text) and lists it as a failed job of the project (job_causes_1.py
  // _job_refusal_note / _job_refusals_for_scope: job_id refused_<hex>, raw_state refused, label = the prompt, error = the
  // reason); the workbench keeps the same take as its own failed card (local-…). The Jobs popover shows ONE row for the
  // take, with the backend's reason as one sentence; never a second row "It did not finish.".
  const CAUSE = 'A chosen path runs through a link'
  const REFUSING = `(() => { const base = window.fakeRest; window.__w12j = { submits: 0, lists: 0, refused: [] }
    window.fakeRest = (u, o) => {
      const b = (o && o.body) || {}
      if (u === '/submit') { window.__w12j.submits++
        const prompt = String((b.args && b.args.prompt) || '').split(' ').filter(Boolean).join(' ')
        window.__w12j.refused.push({ module: 'shoot', job_id: 'refused_' + String(window.__w12j.submits).padStart(32, '0'), state: 'failed', raw_state: 'refused', label: prompt, target_id: b.target_id || null, created_at: Date.now() / 1000, started_at: null, finished_at: Date.now() / 1000, error: '${CAUSE}' })
        return Promise.resolve({ error: 'Generation request is invalid: ${CAUSE}', reason_code: 'invalid_request', problem: 'save_to', reason_text: '${CAUSE}' }) }
      if (u === '/jobs/list') return Promise.resolve(base(u, o)).then(r => { if (window.__w12j.refused.length) window.__w12j.lists++; return { ...r, jobs: [...window.__w12j.refused, ...((r && r.jobs) || [])] } })
      if (u === '/projects/open-recent') return Promise.resolve({ project: { project_id: b.project_id, name: 'Lighthouse Clip', revision: 1, approved_roots: ['D:/lighthouse'] }, shoot: { revision: 1, state: { approvedRoots: ['D:/lighthouse'], outputFolder: 'D:/lighthouse/takes' } } })
      if (u === '/projects/recent') return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Lighthouse Clip', available: true }] })
      return base(u, o) } })()`
  {
    const SH = '[data-slot="shoot"] '
    await setSize(PL, SIZES[0])
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot' })
    PL.shootLive = false
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, REFUSING] })
    await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 }).catch(() => {})
    await page.click(START + ' [data-testid="project-recent"]').catch(() => {})
    await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 }).catch(() => {})
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'slow push-in on a white lighthouse at dusk')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]').catch(() => {})
    await page.waitForFunction(() => window.__w12j.submits >= 1, null, { timeout: 15000 }).catch(() => {})
    await page.waitForSelector(SH + '[data-testid="fsh-box"][data-state="failed"]', { timeout: 8000 }).catch(() => {})
    await page.click(BAR + ' [data-testid="film-suite-jobs-toggle"]').catch(() => {})
    // The ledger has been read with the refusal in it and the popover has rendered that read.
    const n0 = await page.evaluate(() => window.__w12j.lists)
    await page.waitForFunction(n => window.__w12j.lists > n, n0, { timeout: 12000 }).catch(() => {})
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    // This take's rows: the workbench's own (local-…) and the ledger's refusal (refused_…); the fixture's other failed jobs are counted apart.
    const j = await page.evaluate(() => { const all = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')]
      const rows = all.filter(r => r.dataset.module === 'shoot' && /^(local-|refused_)/.test(r.dataset.jobId || ''))
      return { submits: window.__w12j.submits, lists: window.__w12j.lists, n: rows.length, others: all.filter(r => r.dataset.state === 'failed' && !rows.includes(r)).length, sent: window.__w12j.refused.map(j => [j.label, j.target_id]), rows: rows.map(r => ({ id: r.dataset.jobId, label: r.dataset.take || (r.querySelector('.fsp-job-label') || {}).textContent, status: (r.querySelector('.fsp-job-status') || {}).textContent, raw: (r.querySelector('[data-testid="film-suite-job-details-raw"]') || {}).textContent || null })),
        failed: (document.querySelector('[data-testid="film-suite-jobs-toggle"]') || { dataset: {} }).dataset.failed } })
    // Changed by w24-rest (maintainer review): the refused take reads Refused (never Failed) and is not counted as failed; same exact status.
    PL.step(j.submits === 1 && j.lists >= 1 && j.n === 1 && j.rows[0].status === 'Refused · ' + CAUSE + '.' && !j.rows.some(r => /did not finish/.test(r.status)),
      `${at} M-205: one refused take = one Jobs row (the ledger's refused_… row merged into the take), status the backend's reason_text ${JSON.stringify(j)}`)
    PL.step(Number(j.failed) === j.others, `${at} M-205: the bar never counts the refused take (data-failed = the other failures only) ${JSON.stringify({ failed: j.failed, others: j.others })}`)
    await PL.shot('w12-jobs-refused-1600')
    await page.keyboard.press('Escape')
  }
  PL.frame = null
}
