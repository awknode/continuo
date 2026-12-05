'use strict'
// Film Suite page-live section W20Img (--only W20Img), lane w20-img.
// IMG-204 / IMG-007: a right-click on the Image Edit stage opens ONLY the suite menu. The Hermes host wraps every pane
// body in a Radix ContextMenu trigger (hermes-agent apps/desktop/src/components/pane-shell/tree/renderer/tree-group.tsx
// ZoneBodyMenu, data-zone-body) that opens the tab menu from every bubbling contextmenu whose default is not prevented
// (@radix-ui/react-context-menu composeEventHandlers) and then sets pointer-events:none on body. Bench w20 on 576677d1:
// the first right-click on the selection is claimed by the stage, but a right-click ON the open suite menu is not, so
// the tab menu opens over it and "Select inverse" cannot be clicked (bench F1, i007-two-menus.png). Here a bubble
// listener on window counts exactly what Radix would open on: an unprevented contextmenu from inside Image. It must
// stay 0 for right-clicks on the selection, on the open menu, on its scrim and on the canvas beside the picture, and
// "Select inverse" by click must invert (History "Invert"), three times. Red on 576677d1.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  PL.frame = null
  await P().setViewportSize({ width: 256 + 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-edit-hit"]')), IM)
  if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  // The host trigger stand-in: a bubble-phase listener on window (above every React root) counts what reaches it.
  await P().evaluate(() => { window.__w20host = []; window.addEventListener('contextmenu', e => { const t = e.target instanceof Element ? e.target : null; if (t && t.closest('[data-slot="image"]') && !e.defaultPrevented) window.__w20host.push(t.dataset.cmd || t.dataset.testid || t.className || t.tagName) }) })
  const geo = () => P().evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  await P().click(q('[data-testid="fw-zoom-100"]'))
  await wait(s => /100/.test((document.querySelector(s + '[data-testid="fw-zoom-readout"]') || {}).textContent || ''), IM)
  const G = await geo()
  const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  const area = () => P().evaluate(s => Number((document.querySelector(s + '[data-testid="fw-sel-area"]') || { dataset: {} }).dataset.area), IM)
  const lastRow = () => P().evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')]; return r.length ? r[r.length - 1].textContent : '' }, IM)
  const rowCount = () => P().evaluate(s => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length, IM)
  await P().locator(q('[data-testid="fim-stage"]')).focus(); await P().keyboard.press('m')
  await wait(s => { const h = document.querySelector(s + '[data-testid="fw-edit-hit"]'); return h && h.dataset.tool === 'rect' }, IM)
  // As R3: the Masks mode's Properties hold the selection line (fw-sel-area).
  await P().click(q('[data-testid="fw-emode-masks"]')); await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-sel-area"]')), IM)
  await P().locator(q('[data-testid="fim-stage"]')).focus(); await P().keyboard.press('m')
  await wait(s => { const h = document.querySelector(s + '[data-testid="fw-edit-hit"]'); return h && h.dataset.tool === 'rect' }, IM)
  await P().click(q('[data-testid="fw-mode-new"]')); await P().click(q('[data-testid="fw-sel-shape"] button:nth-child(1)'))
  await P().mouse.move(...at(100, 100)); await P().mouse.down(); await P().mouse.move(...at(300, 220), { steps: 8 }); await P().mouse.up()
  await wait(s => Number((document.querySelector(s + '[data-testid="fw-sel-area"]') || { dataset: {} }).dataset.area) > 0, IM)
  const a0 = await area()
  const results = []
  for (let i = 0; i < 3; i += 1) {
    const before = await area(); const rows0 = await rowCount()
    await P().mouse.click(...at(200, 160), { button: 'right' })
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-menu"] [data-cmd="inverse"]')), IM)
    // A second right-click on the open menu itself (on "Select inverse"): the bench case that opened the tab menu.
    const item = await P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-menu"] [data-cmd="inverse"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }, IM)
    await P().mouse.click(item[0], item[1], { button: 'right' })
    const host = await P().evaluate(() => window.__w20host.length)
    const body = await P().evaluate(() => getComputedStyle(document.body).pointerEvents)
    await P().click(q('[data-testid="fw-menu"] [data-cmd="inverse"]'))
    await wait(([s, n]) => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length === n + 1 && !document.querySelector(s + '[data-testid="fw-menu"]'), [IM, rows0])
    results.push({ before, after: await area(), row: await lastRow(), host, body })
  }
  await PL.shot('w20img-select-inverse-1600')
  // A right-click on the open menu's scrim (outside the menu) re-opens the menu at that point (Photoshop) and never
  // reaches the host either.
  await P().mouse.click(...at(200, 160), { button: 'right' })
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-menu"]')), IM)
  const scrim = await P().evaluate(s => { const m = document.querySelector(s + '[data-testid="fw-menu"]').getBoundingClientRect(); return [m.right + 40, m.top + 10] }, IM)
  await P().mouse.click(scrim[0], scrim[1], { button: 'right' })
  await wait(([s, x]) => { const m = document.querySelector(s + '[data-testid="fw-menu"]'); return m && Math.abs(m.getBoundingClientRect().left - x) > 20 }, [IM, scrim[0] - 40 - 236])
  await P().keyboard.press('Escape')
  await wait(s => !document.querySelector(s + '[data-testid="fw-menu"]'), IM)
  // The canvas beside the picture (the stage's grey) is Image's too.
  const side = await P().evaluate(s => { const c = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(), p = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return [Math.round((c.left + p.left) / 2), Math.round(c.top + c.height / 2), p.left - c.left] }, IM)
  if (side[2] > 8) await P().mouse.click(side[0], side[1], { button: 'right' })
  await P().keyboard.press('Escape')
  const hostAll = await P().evaluate(() => window.__w20host.slice())
  const want = [[a0, 240000 - a0], [240000 - a0, a0], [a0, 240000 - a0]]
  PL.step(results.length === 3 && results.every((r, i) => r.before === want[i][0] && r.after === want[i][1] && r.row === 'Invert' && r.host === 0 && r.body !== 'none') && hostAll.length === 0 && side[2] > 8 && a0 > 10000 && a0 < 40000,
    'W20Img IMG-204/IMG-007: right-click inside the selection opens only the suite menu (no unprevented contextmenu reaches the host pane trigger from the selection, the open menu, its scrim or the canvas beside the picture), and "Select inverse" by click inverts, History "Invert", 3 repeats ' + JSON.stringify({ results, hostAll }))
  PL.frame = null; PL.v2Mode = null
}
