'use strict'
// Continuo page-live section P5dFrame (lane p5d-frm; run alone with --only P5dFrame).
// Item 1 (FRM-001, frame decision 7): the route contribution carries the title "Continuo", so the Hermes panel tab
// (contributedRoutes reads c.title; without it Hermes humanizes "/film-suite" to "FILM SUITE") says Continuo.
// Conditions only (DOM attributes, published state, recorded requests), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, audit, noHScroll, setSize, theme } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P5dFrame'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const boot = async (size, extra = []) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, ...extra] })
  }

  // ---- item 1: the panel tab title ----
  await boot(SIZES[0])
  const routes = await page.evaluate(() => window.__registered.filter(c => c.area === 'routes').map(c => ({ id: c.id, title: c.title, path: c.data && c.data.path })))
  PL.step(routes.length === 1 && routes[0].path === '/film-suite' && routes[0].title === 'Continuo',
    `${at}: the route contribution carries title "Continuo" (Hermes panel tab; frame decision 7) ${JSON.stringify(routes)}`)

  // ---- item 3: project menu + Project settings (FRM-004, PRJ-003; frame decision 2) ----
  // The fake answers like the backend: /projects/recent (list_recent), POST /projects/state with the output folder,
  // the project folder and the approved folders (settings_1.py wrapper), PUT /projects/settings/output (artist only;
  // a missing folder is folder_missing; null = reset to <project>/output).
  const RECENT = [PROJECT, ...['Pier', 'Gulls', 'Ferry', 'Night bus', 'Lantern', 'Harbour B'].map((n, i) => ({ project_id: 'prj_' + String(i + 1).repeat(32), name: n, revision: 1, available: true }))]
  const PDIR = 'C:/Users/artist/Videos/Continuo/Harbour film'
  function SETTINGS_FAKE() {
    const base = window.fakeRest
    const S = window.__p5d = { puts: [], picks: [], revealed: [], output: null, recent: window.__p5dRecent, dir: window.__p5dDir }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/projects/recent') return { projects: JSON.parse(JSON.stringify(S.recent)) }
      if (url === '/projects/state' && (opts.method || 'GET') === 'POST') {
        const out = await base(url, opts).catch(() => ({}))
        return { ...(out || {}), revision: (out && out.revision) || 1, state: (out && out.state) || {}, output_folder: S.output || S.dir + '/output', output_folder_default: !S.output, project_folder: S.dir, approved_roots: ['D:/Footage/Harbour', 'D:/Stills'] }
      }
      if (url === '/projects/settings/output') {
        S.puts.push(JSON.parse(JSON.stringify(body)))
        if (body.output_folder !== null && !/^D:\/Renders/.test(String(body.output_folder))) return { ok: false, reason_code: 'folder_missing', message: 'That folder does not exist.' }
        S.output = body.output_folder
        return { ok: true, reason_code: null, message: null, output_folder: S.output || S.dir + '/output', output_folder_default: !S.output }
      }
      return base(url, opts)
    }
  }
  const CHIP = '[data-testid="frame-bar"] [data-testid="film-suite-project"]', MENU = '[data-testid="project-menu"]', SHEET = '[data-testid="project-settings"]'
  const bootP = async size => {
    await boot(size, [`window.__p5dRecent = ${JSON.stringify(RECENT)}; window.__p5dDir = ${JSON.stringify(PDIR)};`, SETTINGS_FAKE])
    // The harness defines window.hermesDesktop when the plugin loads: the desktop picker and Show in Explorer go on it here.
    await page.evaluate(() => { const S = window.__p5d; Object.assign(window.hermesDesktop, { selectPaths: async opts => { S.picks.push(opts); return ['D:/Renders/Harbour'] }, revealPath: p => { S.revealed.push(p) } }) })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 79 }), PROJECT)
    await page.waitForFunction(([c, n]) => { const b = document.querySelector(c); return b && b.getAttribute('aria-label') === `Project: ${n} · Change project` && !b.disabled }, [CHIP, PROJECT.name], { timeout: 8000 }).catch(() => {})
  }
  const menuLook = () => page.evaluate(([m, c]) => {
    const n = document.querySelector(m); if (!n) return null
    const r = n.getBoundingClientRect(), cs = getComputedStyle(n)
    const items = [...n.querySelectorAll('[role^="menuitem"]')].map(i => { const s = getComputedStyle(i), b = i.getBoundingClientRect(); return { t: (i.querySelector('.fpm-t') || i).textContent.trim(), ck: Boolean(i.querySelector('.fpm-ck svg')), cur: i.getAttribute('aria-current') === 'true', dis: i.getAttribute('aria-disabled') === 'true', bg: s.backgroundColor, color: s.color, h: Math.round(b.height), clip: i.querySelector('.fpm-t') ? i.querySelector('.fpm-t').scrollWidth > i.querySelector('.fpm-t').clientWidth + 1 : false } })
    const host = document.querySelector('[data-testid="film-suite-page"]').getBoundingClientRect()
    return { items, seps: n.querySelectorAll('[role="separator"]').length, radius: parseFloat(cs.borderTopLeftRadius) || 0, inside: r.left >= host.left - 0.5 && r.right <= host.right + 0.5 && r.top >= host.top - 0.5 && r.bottom <= host.bottom + 0.5, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      start: Boolean(document.querySelector('[data-testid="project-start"]')), focus: document.activeElement && document.activeElement.getAttribute('data-testid'), expanded: document.querySelector(c).getAttribute('aria-expanded') }
  }, [MENU, CHIP])
  for (const size of SIZES) {
    const Wd = size.tag
    await bootP(size)
    await page.click(CHIP)
    await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const M = await menuLook()
      const texts = M && M.items.map(i => i.t)
      PL.step(M && !M.start && M.expanded === 'true' && JSON.stringify(texts) === JSON.stringify(['Harbour film', 'Pier', 'Gulls', 'Ferry', 'Night bus', 'New project…', 'Open folder…', 'Project settings…', 'All projects']) && M.seps === 2,
        `${at} ${Wd} ${mode}: the project name opens the project menu (Start stays closed): five recent (the open one first, marked), separator, New project…, Open folder…, Project settings…, separator, All projects ${JSON.stringify({ texts, seps: M && M.seps, start: M && M.start })}`)
      const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim())
      // p5e-frm (frame decision 10): the open project is marked by the check glyph, not by a fill (replaces bg !== neighbour).
      PL.step(M && M.items[0].cur && M.items.filter(i => i.cur).length === 1 && M.items[0].ck && M.items.filter(i => i.ck).length === 1 && M.radius >= 2 && M.radius <= 4 && M.inside && M.items.every(i => i.h >= 24 && !i.clip) && !M.items.some(i => i.bg.includes(accent) || i.color.includes(accent)),
        `${at} ${Wd} ${mode}: the open project is marked by the check glyph (aria-current, no accent), radius 2-4, rows >= 24 px and unclipped, the menu inside the window ${JSON.stringify({ rect: M && M.rect, radius: M && M.radius, items: M && M.items.map(i => [i.cur, i.bg, i.h]) })}`)
      const a = await audit(page, MENU)
      PL.step(a && a.lowC.length === 0 && a.sizes.every(px => [11, 12, 14].includes(px)), `${at} ${Wd} ${mode}: menu text AA and 11/12/14 px ${JSON.stringify(a && { lowC: a.lowC, sizes: a.sizes })}`)
      await PL.shot(`p5d-frame-menu-${Wd}-${mode}`)
    }
    await page.keyboard.press('Escape')
    await page.waitForFunction(m => !document.querySelector(m), MENU, { timeout: 8000 }).catch(() => {})
    const esc = await page.evaluate(([m, c]) => ({ menu: Boolean(document.querySelector(m)), focus: document.activeElement === document.querySelector(c) }), [MENU, CHIP])
    PL.step(!esc.menu && esc.focus, `${at} ${Wd}: Esc closes the menu and focus returns to the project name ${JSON.stringify(esc)}`)
    // Project settings…: name, folder (Show in Explorer), output folder (Change… / Reset), approved folders (read-only).
    await page.click(CHIP); await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    await page.click(`${MENU} [data-testid="project-menu-settings"]`).catch(() => {})
    await page.waitForSelector(`${SHEET}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    const sheet = () => page.evaluate(s => {
      const n = document.querySelector(s); if (!n) return null
      const t = id => (n.querySelector(`[data-testid="${id}"]`) || {}).textContent || ''
      const host = document.querySelector('[data-testid="film-suite-page"]').getBoundingClientRect(), r = n.getBoundingClientRect()
      const btn = [...n.querySelectorAll('button')].map(b => { const c = getComputedStyle(b), q = b.getBoundingClientRect(); return { t: b.textContent.trim() || b.getAttribute('aria-label'), dis: b.disabled, h: Math.round(q.height), border: c.borderTopColor, clip: b.scrollWidth > b.clientWidth + 1 || q.right > r.right + 0.5 } })
      // p5e-frm (project decision 9): paths are cut in the middle to fit; the full path is data-path (and the tooltip).
      const full = id => { const e = n.querySelector(`[data-testid="${id}"]`); return e ? (e.dataset.path || e.textContent) : '' }
      // p6-name (PRJ-014): the name is a value field now (its value is the name).
      return { name: (n.querySelector('[data-testid="project-settings-name"]') || {}).value || '', folder: full('project-settings-folder'), output: full('project-settings-output'), roots: [...n.querySelectorAll('[data-testid="project-settings-roots"] [role="listitem"]')].map(li => { const p = li.querySelector('[data-path]'); return p ? p.dataset.path : li.textContent }), btn,
        labels: [...n.querySelectorAll('.fps-l')].map(l => l.textContent), rootH: [...n.querySelectorAll('[data-testid="project-settings-roots"] [role="listitem"]')].map(li => Math.round(li.getBoundingClientRect().height)), sheetH: Math.round(r.height), radius: parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0, inside: r.left >= host.left - 0.5 && r.right <= host.right + 0.5 && r.top >= host.top - 0.5, inputs: n.querySelectorAll('input,textarea,select').length }
    }, SHEET)
    const S0 = await sheet()
    PL.step(S0 && S0.name === PROJECT.name && S0.folder === PDIR && S0.output === PDIR + '/output' && JSON.stringify(S0.roots) === JSON.stringify(['D:/Footage/Harbour', 'D:/Stills']) && JSON.stringify(S0.labels) === JSON.stringify(['Name', 'Project folder', 'Output folder', 'File names', 'Approved folders']) && S0.inputs === 2 && S0.rootH.every(hh => hh <= 24) && S0.sheetH <= 400, // p6-name: Name + File names are the two value fields (+1 row of 28 px field + 20 px example) // p5e-frm (project decision 9): each folder path takes its own line, its actions under it (+2 x 28 px + Copy path)
      `${at} ${Wd}: Project settings shows Name (value field), Project folder, Output folder, File names (value field), Approved folders (read-only list) ${JSON.stringify(S0 && { name: S0.name, folder: S0.folder, output: S0.output, roots: S0.roots, labels: S0.labels, inputs: S0.inputs, rootH: S0.rootH, sheetH: S0.sheetH })}`)
    // p5e-frm (project decision 9): Copy path per folder; Reset only shown when the output folder differs from the default.
    PL.step(S0 && JSON.stringify(S0.btn.map(b => b.t)) === JSON.stringify(['Close', 'Show in Explorer', 'Copy path', 'Change…', 'Copy path']) && !S0.btn.find(b => b.t === 'Reset') && S0.btn.every(b => b.h >= 24 && b.border === 'rgba(0, 0, 0, 0)' && !b.clip) && S0.radius >= 2 && S0.radius <= 4 && S0.inside,
      `${at} ${Wd}: actions are frameless (Close, Show in Explorer, Copy path, Change…, Copy path; no Reset at the default), >= 24 px, unclipped; sheet radius 2-4 inside the window ${JSON.stringify(S0 && { btn: S0.btn, radius: S0.radius, inside: S0.inside })}`)
    for (const mode of ['dark', 'light']) { await theme(page, mode); const a = await audit(page, SHEET); PL.step(a && a.lowC.length === 0 && a.sizes.every(px => [11, 12, 14].includes(px)), `${at} ${Wd} ${mode}: settings text AA, 11/12/14 px ${JSON.stringify(a && { lowC: a.lowC, sizes: a.sizes })}`); await PL.shot(`p5d-frame-settings-${Wd}-${mode}`) }
    if (!S0) { PL.step(false, `${at} ${Wd}: Change…, Reset, Esc and All projects need the Project settings sheet (not shown)`); continue }
    await page.click(`${SHEET} [data-testid="project-settings-reveal"]`)
    await page.click(`${SHEET} [data-testid="project-settings-output-change"]`)
    await page.waitForFunction(s => ((document.querySelector(s + ' [data-testid="project-settings-output"]') || {}).dataset || {}).path === 'D:/Renders/Harbour', SHEET, { timeout: 8000 }).catch(() => {})
    const S1 = await sheet(), sent1 = await page.evaluate(() => ({ puts: window.__p5d.puts.slice(), revealed: window.__p5d.revealed.slice() }))
    PL.step(S1.output === 'D:/Renders/Harbour' && sent1.puts.length === 1 && JSON.stringify(sent1.puts[0]) === JSON.stringify({ project_ref: { project_id: PROJECT.project_id }, output_folder: 'D:/Renders/Harbour' }) && JSON.stringify(sent1.revealed) === JSON.stringify([PDIR]) && Boolean(S1.btn.find(b => b.t === 'Reset' && !b.dis)),
      `${at} ${Wd}: Change… sends PUT /projects/settings/output with the picked folder and shows it; Show in Explorer reveals the project folder ${JSON.stringify({ output: S1.output, sent1 })}`)
    await page.click(`${SHEET} [data-testid="project-settings-output-reset"]`)
    await page.waitForFunction(([s, d]) => ((document.querySelector(s + ' [data-testid="project-settings-output"]') || {}).dataset || {}).path === d + '/output', [SHEET, PDIR], { timeout: 8000 }).catch(() => {})
    const S2 = await sheet(), puts2 = await page.evaluate(() => window.__p5d.puts.slice())
    PL.step(S2.output === PDIR + '/output' && puts2.length === 2 && puts2[1].output_folder === null, `${at} ${Wd}: Reset sends output_folder null and shows <project>/output again ${JSON.stringify({ output: S2.output, puts2 })}`)
    await page.keyboard.press('Escape')
    await page.waitForFunction(s => !document.querySelector(s), SHEET, { timeout: 8000 }).catch(() => {})
    const esc2 = await page.evaluate(([s, c]) => ({ sheet: Boolean(document.querySelector(s)), focus: document.activeElement === document.querySelector(c) }), [SHEET, CHIP])
    PL.step(!esc2.sheet && esc2.focus, `${at} ${Wd}: Esc closes Project settings and focus returns to the project name ${JSON.stringify(esc2)}`)
    // All projects = Start.
    await page.click(CHIP); await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    await page.click(`${MENU} [data-testid="project-menu-all"]`).catch(() => {})
    await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
    PL.step(await page.locator('[data-testid="project-start"]').count() === 1 && await page.locator(MENU).count() === 0, `${at} ${Wd}: All projects opens Start`)
  }
  // Width sweep 496-1920 in 40 px steps (+ the split tile ~840): the bar and the open menu never clip, overlap or scroll.
  await bootP(SIZES[0])
  const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
  const bad = []
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(w0 => document.querySelector('[data-testid="frame-bar"]').getBoundingClientRect().width <= w0, w, { timeout: 8000 }).catch(() => {})
    await page.click(CHIP); await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 }).catch(() => {})
    const M = await menuLook(), h = await noHScroll(page)
    const bar = await page.evaluate(() => { const b = document.querySelector('[data-testid="frame-bar"]'); const r = b.getBoundingClientRect(); const kids = [...b.querySelectorAll('button')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect())
      const over = kids.some((a, i) => kids.some((c, j) => j > i && a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5)); return { over, out: kids.some(k => k.right > r.right + 0.5 || k.left < r.left - 0.5), scroll: b.scrollWidth > b.clientWidth + 1 } })
    if (!M || !M.inside || M.items.some(i => i.clip) || !h.ok || bar.over || bar.out || bar.scroll) bad.push({ w, inside: M && M.inside, clip: M && M.items.filter(i => i.clip).map(i => i.t), h, bar })
    await page.keyboard.press('Escape'); await page.waitForFunction(m => !document.querySelector(m), MENU, { timeout: 8000 }).catch(() => {})
  }
  PL.step(bad.length === 0, `${at}: width sweep ${widths.length} widths (496-1920 step 40 + 840): bar and project menu unclipped, no overlap, no page scroll ${JSON.stringify(bad.slice(0, 4))}`)
  // __P5D_ITEMS__
}
