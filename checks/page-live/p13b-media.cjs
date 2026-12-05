'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section P13bMedia (run alone with --only P13bMedia): lane p13b-med item 2.
// An approved folder on an unplugged drive shows offline in Media's "Your folders" (reference: DaVinci Resolve's Media
// Pool keeps offline media listed and marks it "Media offline"; nothing is relinked or removed). The contract is lane
// p13-prj's (branch p13/prj c6ee8c54): POST /projects/state answers `offline_roots`, /projects/open answers
// `folders[{path, state}]`; the fake answers exactly that shape. /media/list answers the backend's own error text for
// the folder that is not there ("An approved media root is not a folder.", routes/media/routes_1.py).
// Per width (1600, 496) and theme (dark, light):
//   a. the offline folder's row shows its name with the offline glyph, data-state=offline and the tooltip
//      "Offline · <path>"; the online folder's row stays as it was (folder glyph, its path in the tooltip);
//   b. its files are not a read error (no "could not be read" alert), the online folder's files are listed;
//   c. nothing is written (no POST other than reads while Media shows the folders);
//   d. the offline glyph is told from the folder glyph by colour (Δ ≥ 12 in a channel) and the row is not clipped.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'P13BMED'
  const ROOT = 'D:/harbour-copy'
  const GONE = 'E:/drive-b/stills'
  const PROJECT = { project_id: 'prj_' + '3b'.repeat(16), name: 'Harbour Demo', revision: 4, approved_roots: [ROOT, GONE] }
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const LIB = '[data-testid="film-suite-media"]'
  const GONE_TEXT = 'An approved media root is not a folder.'
  const FILES = (() => {
    const now = Date.now() / 1000, out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60, ref: 'folder:' + String(i).repeat(32) })
    return out
  })()
  const SEED = ([files, root, gone, goneText]) => {
    const S = window.__fake
    const M = window.__p13b = { calls: [] }
    S.mediaFiles = { [root]: files }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      M.calls.push({ url, method: opts.method || 'GET', roots: url === '/projects/state' && opts.method === 'PUT' ? ((b.state || {}).approvedRoots || null) : undefined })
      if (url === '/media/thumb' && String(b.path || '').startsWith(root + '/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/media/list') {
        // The backend: the server's folders; the unplugged one answers its error and no per_root entry.
        const assets = (S.mediaFiles[root] || []).slice()
        return { assets, errors: [goneText], summary: { files_found: assets.length, files_returned: assets.length, truncated: false, truncated_reason: null, max_depth: 4, per_root: [{ root, files_found: assets.length, dirs_skipped: 0 }], sounds_unread: 0 } }
      }
      if (url === '/projects/state' && (opts.method || 'GET') === 'POST') {
        // p13/prj c6ee8c54 settings_1.py _projects_state_with_output: approved_roots + offline_roots on the state read.
        return { revision: 1, state: {}, project_folder: 'D:/harbour-copy', approved_roots: [root, gone], offline_roots: [gone] }
      }
      return base(url, opts)
    }
  }
  const fg = '#1f2328', primary = '#0053fd'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef1f6;--ui-bg-tertiary:#f2f4f8;--ui-text-primary:${fg};--ui-text-secondary:#4b5057;--ui-text-tertiary:#62676e;--ui-stroke-primary:#d0d6e0;--ui-stroke-secondary:#dde2ea;--ui-stroke-tertiary:#e7ebf0;--ui-bg-elevated:#ffffff;--ui-bg-primary:#ffffff}`
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-p13b-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.p13bTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const boot = async w => {
    // 496: the Hermes split pane (PL.frame), as media-sound.cjs measures it.
    PL.frame = w === 496 ? { w: 496, h: 790 } : null
    await page.setViewportSize(w === 496 ? { width: 496 + 960, height: 790 } : { width: w, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
    PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript((() => { const views = scriptViews(PROJECT.name); return frameData({ views, script: { [PROJECT.project_id]: { revision: 1, view: views.imported } } }) })()), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, ROOT, GONE, GONE_TEXT])})`] })
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      // p13/prj c6ee8c54 _project_folders_answer: /projects/open answers each approved folder with its state.
      window.fakeRest = (url, opts) => url === '/projects/open'
        ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } }, folders: [{ path: p.approved_roots[0], state: 'online' }, { path: p.approved_roots[1], state: 'offline' }] })
        : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
    // The open project is the shared shoot context (at 496 the bar elides the project name).
    await page.waitForFunction(id => { const c = window.__shootContext && window.__shootContext.get(); return Boolean(c && c.kind === 'project' && c.project && c.project.project_id === id) }, PROJECT.project_id, { timeout: 8000 })
  }
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const openFolders = async w => {
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    // Enlarge (G) lays the library over the page (Media charter, approved design); at 496 the column is a drawer.
    if (w === 1600) { await page.waitForSelector(`${COL} [data-testid="media-col-filter"]`, { timeout: 10000 }); await MC.openLibrary(page) } else { await page.waitForSelector('[data-testid="fsh"]', { timeout: 10000 }); await page.keyboard.press('g') }
    await page.waitForSelector(LIB, { timeout: 8000 })
    // Design change w36-media P13B-place (not a weakened check): a folder is a sidebar place; at 496 the sidebar is the
    // one place select (was the media-bin-files / media-source-files switch at every width).
    const placeSel = `${LIB} select[data-testid="media-lib-bin"]`
    if (await page.locator(`${LIB} [data-testid="media-source-files"]`).count()) await page.click(`${LIB} [data-testid="media-source-files"]`)
    else await page.selectOption(placeSel, 'folder:' + ROOT)
    await page.waitForSelector(`${LIB} [data-testid="media-folder"][data-root="${GONE}"]`, { timeout: 8000 })
    await page.waitForSelector(`${LIB} [data-testid="media-file-tile"]`, { timeout: 8000 })
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 5000 })
  }
  const measure = () => page.evaluate(([lib, root, gone]) => {
    const row = r => document.querySelector(`${lib} [data-testid="media-folder"][data-root="${r}"]`)
    // The library's own box: at 496 it is the Hermes split pane at the right of the window (PL.frame).
    const pane = document.querySelector(lib).getBoundingClientRect()
    const info = r => {
      const e = row(r)
      if (!e) return null
      const glyph = e.querySelector('svg')
      const name = e.querySelector('.fsp-m-fold-n')
      const box = e.getBoundingClientRect(), list = e.closest('.fsp-m-folders').getBoundingClientRect()
      return { state: e.dataset.state, title: e.getAttribute('title'), name: name ? name.textContent : '', glyph: glyph ? glyph.dataset.testid : '',
        color: glyph ? getComputedStyle(glyph).color : '', nameClipped: name ? name.scrollWidth > name.clientWidth + 1 : true,
        inside: box.left >= list.left - 1 && box.right <= list.right + 1 && box.left >= pane.left - 1 && box.right <= pane.right + 1, sr: e.textContent }
    }
    return { gone: info(gone), online: info(root), alert: Boolean(document.querySelector(`${lib} [data-testid="media-files-error"]`)),
      tiles: document.querySelectorAll(`${lib} [data-testid="media-file-tile"]`).length, hscroll: (() => { const r = document.querySelector(lib); return Boolean(r && r.scrollWidth > r.clientWidth + 1) || document.documentElement.scrollWidth > window.innerWidth + 1 })() }
  }, [LIB, ROOT, GONE])
  const rgb = c => (String(c).match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number)
  const delta = (a, b) => { const x = rgb(a), y = rgb(b); return x.length === 3 && y.length === 3 ? Math.max(...x.map((v, i) => Math.abs(v - y[i]))) : 0 }

  for (const w of [1600, 496]) {
    await boot(w)
    await openFolders(w)
    const before0 = await page.evaluate(() => window.__p13b.calls.length)
    for (const [tn, css] of [['dark', ''], ['light', LIGHT]]) {
      await theme(css)
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 5000 })
      const m = await measure()
      // Writes since Media settled: any PUT/DELETE or a write-shaped route (folders, marks, settings, references).
      // Writes since Media settled: a folder, marks, settings or reference write, or a state save that drops the offline
      // folder (the Shoot workbench's own autosave of unchanged state is not Media's write and must keep the folder).
      const writes = await page.evaluate(([n, gone]) => window.__p13b.calls.slice(n).filter(c => (c.url === '/projects/state' && c.method === 'PUT') ? !(Array.isArray(c.roots) && c.roots.includes(gone)) : (c.method === 'PUT' || c.method === 'DELETE' || /(write|remove|approve|use|apply|stamp|save|settings|roots)/.test(c.url))).map(c => `${c.method} ${c.url} ${JSON.stringify(c.roots || null)}`), [before0, GONE])
      const g = m.gone || {}, o = m.online || {}
      PL.step(g.state === 'offline' && g.title === `Offline · ${GONE}` && g.name === 'stills' && g.glyph === 'media-folder-offline-glyph' && /offline/.test(g.sr) &&
        o.state === 'online' && o.glyph === 'media-folder-glyph' && String(o.title).startsWith(ROOT + '\n'),
      `${at} a ${w} ${tn}: the unplugged folder's row is "stills" with the offline glyph and the tooltip "Offline · ${GONE}"; the online folder's row is unchanged ${JSON.stringify({ gone: g, online: o })}`)
      PL.step(m.alert === false && m.tiles === FILES.length, `${at} b ${w} ${tn}: the offline folder's files are no read error (no alert); the online folder's ${FILES.length} files are listed ${JSON.stringify({ alert: m.alert, tiles: m.tiles })}`)
      PL.step(writes.length === 0, `${at} c ${w} ${tn}: nothing is written while Media shows the offline folder (no folder, mark or reference write; a state save keeps the offline folder approved) ${JSON.stringify(writes)}`)
      PL.step(delta(g.color, o.color) >= 12 && g.inside === true && o.inside === true && g.nameClipped === false && m.hscroll === false,
        `${at} d ${w} ${tn}: the offline glyph differs from the folder glyph by colour (Δ ${delta(g.color, o.color)} ≥ 12), both rows inside the list, name not clipped, no horizontal scroll ${JSON.stringify({ g: [g.color, g.inside, g.nameClipped], o: [o.color, o.inside], hscroll: m.hscroll })}`)
      await shot(`p13b-media-offline-${w}-${tn}`)
    }
    await theme('')
  }

  // e. MED-023 by hand under the Hermes host: the host's AppContextMenu (hermes-agent apps/desktop/src/app/context-menu/
  //    app-context-menu.tsx) listens on window in the capture phase and stops a right click on an <img> (its own image
  //    menu) unless the target is inside [data-hermes-context-menu-trigger] / [data-slot=context-menu-trigger]. The bench
  //    showed Chromium's "Copy image" menu on a column picture; here the same listener is installed and the picture of a
  //    column tile, a library tile and a folder-file tile must open Continuo's menu.
  {
    await boot(1600)
    await page.evaluate(() => { window.addEventListener('contextmenu', e => { const el = e.target instanceof Element ? e.target : null; const trig = el && el.closest('[data-hermes-context-menu-trigger], [data-slot="context-menu-trigger"]'); if (trig && !trig.hasAttribute('data-zone-body')) return; if (el && el.tagName === 'IMG') { e.stopPropagation(); window.__hostMenu = (window.__hostMenu || 0) + 1 } }, true) })
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    const colImg = `${COL} [data-testid="media-col-item"] .fmc-tile img`
    await page.waitForSelector(colImg, { timeout: 10000 })
    await page.click(colImg, { button: 'right' })
    const colMenu = await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 }).then(() => true, () => false)
    await page.keyboard.press('Escape')
    await openFolders(1600)
    const fileImg = `${LIB} [data-testid="media-file-tile"] img`
    await page.waitForSelector(fileImg, { timeout: 8000 })
    await page.click(fileImg, { button: 'right' })
    const fileMenu = await page.waitForSelector('[data-testid="media-col-menu-reference"]', { timeout: 3000 }).then(() => true, () => false)
    await page.keyboard.press('Escape')
    const host = await page.evaluate(() => window.__hostMenu || 0)
    PL.step(colMenu && fileMenu && host === 0, `${at} e: under the host's capture listener a right click on a column picture and a folder-file picture opens Continuo's menu ("Use as reference…"), the host's image menu never ${JSON.stringify({ colMenu, fileMenu, host })}`)
  }
}
