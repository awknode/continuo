'use strict'
// The Script toolbar for checks (lane p5c-scr, charter Script decision 5 revised): one way to reach a toolbar entry
// at every width. At 1600 the entries sit in the bar; at <= 900 px Import…, Export, View and Focus fold into More (⋯),
// whose menu carries the same test ids (script-export-menu, script-view-menu, script-typewriter, ...) plus
// script-more-import / script-more-focus. A base without More (the old row of buttons) is driven the old way.
//   const bar = scriptBar(page, SS)
//   await bar.open('export')   // the Export formats are on screen (data-format rows)
//   await bar.open('view')     // the View entries are on screen
//   await bar.click('import')  // Import… ; 'focus' Focus ; 'undo' / 'redo' / 'element' are always in the bar
//   await bar.drawer('scenes') // narrow: the Scenes drawer (or 'scene' = the inspector drawer)
const ID = { file: 'script-file', export: 'script-export', view: 'script-view-menu-button', import: 'script-import', focus: 'script-focus', undo: 'script-undo', redo: 'script-redo', element: 'script-element', more: 'script-more' }
const MENU = { export: 'script-export-menu', view: 'script-view-menu', more: 'script-more-menu', element: 'script-element-menu' }
const IN_MORE = { import: 'script-more-import', focus: 'script-more-focus' }
// w15-scr (GEM-084): at wide widths Import… and the exports sit in the bar's File menu (script-file-menu).
const IN_FILE = { import: 'script-import', export: 'script-export-menu' }

function scriptBar(page, SS) {
  const shown = id => page.evaluate(([s, i]) => { const e = document.querySelector(s + `[data-testid="script-toolbar"] [data-testid="${i}"]`); return Boolean(e && e.getClientRects().length && getComputedStyle(e).display !== 'none') }, [SS, id])
  const menuOn = id => page.evaluate(([s, i]) => Boolean(document.querySelector(s + `[data-testid="${i}"]`)), [SS, id])
  const wait = id => page.waitForSelector(SS + `[data-testid="${id}"]`, { timeout: 4000 }).then(() => true).catch(() => false)
  const viaMore = async () => { if (!(await menuOn(MENU.more))) await page.click(SS + `[data-testid="${ID.more}"]`); return wait(MENU.more) }
  return {
    /** Open a menu (export, view, element, more); true when its entries are on screen. */
    async open(which) {
      if (which === 'more') return viaMore()
      if (IN_FILE[which] && !(await shown(ID[which])) && (await shown(ID.file))) { if (!(await menuOn('script-file-menu'))) await page.click(SS + `[data-testid="${ID.file}"]`); return wait(MENU[which] || IN_FILE[which]) }
      if (which !== 'element' && !(await shown(ID[which])) && (await shown(ID.more))) return viaMore()
      if (!(await menuOn(MENU[which]))) await page.click(SS + `[data-testid="${ID[which]}"]`)
      return wait(MENU[which])
    },
    /** Click an action wherever it is (the bar, or its row in More at narrow widths). */
    async click(which) {
      if ((await shown(ID[which])) || !IN_MORE[which]) return page.click(SS + `[data-testid="${ID[which]}"]`)
      if (IN_FILE[which] && (await shown(ID.file))) { if (!(await menuOn('script-file-menu'))) await page.click(SS + `[data-testid="${ID.file}"]`); await wait(IN_FILE[which]); return page.click(SS + `[data-testid="${IN_FILE[which]}"]`) }
      await viaMore()
      return page.click(SS + `[data-testid="${IN_MORE[which]}"]`)
    },
    /** Narrow widths: open a drawer ('scenes' | 'scene') and wait for it. */
    async drawer(which) {
      const id = which === 'scenes' ? 'script-show-scenes' : 'script-show-scene'
      const pressed = await page.evaluate(([s, i]) => (document.querySelector(s + `[data-testid="${i}"]`) || {}).getAttribute?.('aria-pressed') === 'true', [SS, id])
      if (!pressed) await page.click(SS + `[data-testid="${id}"]`)
      return page.waitForFunction(([s, i]) => (document.querySelector(s + `[data-testid="${i}"]`) || {}).getAttribute?.('aria-pressed') === 'true' && document.getAnimations().every(a => a.playState !== 'running'), [SS, id], { timeout: 4000 }).then(() => true).catch(() => false)
    },
    shown
  }
}

module.exports = { scriptBar }
