'use strict'
// Lane w32-fix5 GEM-202: the Media column's filter lives in ONE funnel menu (Show = bins, Type = ticks, rating). Checks that
// set a bin or a type open the funnel, click the entry (the same testids as the old select / toggles), and close it again.
const open = async (page, scope) => {
  if (await page.locator(scope + '[data-testid="media-col-filter-menu"]').count()) return
  await page.click(scope + '[data-testid="media-col-filter"]')
  await page.waitForSelector(scope + '[data-testid="media-col-filter-menu"]', { timeout: 4000 })
}
const close = async (page, scope) => {
  if (!(await page.locator(scope + '[data-testid="media-col-filter-menu"]').count())) return
  await page.keyboard.press('Escape')
  await page.waitForFunction(s => !document.querySelector(s + '[data-testid="media-col-filter-menu"]'), scope, { timeout: 4000 })
}
/** Tick or untick one type (image | video | audio) as the old toggle did. */
async function mediaType(page, kind, scope = '') { await open(page, scope); await page.click(scope + `[data-testid="media-col-type-${kind}"]`); await close(page, scope) }
/** Set exactly these types (every type = no tick) through the ticks. */
async function mediaTypes(page, kinds, scope = '') {
  const all = ['image', 'video', 'audio'], want = all.filter(k => kinds.includes(k)), ticks = want.length === all.length ? [] : want
  await open(page, scope)
  for (const k of all) {
    const on = await page.getAttribute(scope + `[data-testid="media-col-type-${k}"]`, 'aria-checked') === 'true'
    if (on !== ticks.includes(k)) await page.click(scope + `[data-testid="media-col-type-${k}"]`)
  }
  await close(page, scope)
}
/** The old type toggle's meaning: the shown types XOR these kinds (never none), set exactly. */
async function mediaToggle(page, kinds, scope = '') {
  const cur = String(await page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="media-column"]')].find(e => e.getClientRects().length); return c ? c.dataset.types || '' : '' })).split(',').filter(Boolean)
  const next = ['image', 'video', 'audio'].filter(k => cur.includes(k) !== kinds.includes(k))
  await mediaTypes(page, next.length ? next : cur, scope)
}
/** Pick one bin (all | kept | cut | uncut | imported | running | failed | rejected) as the old select did. */
async function mediaBin(page, bin, scope = '') { await open(page, scope); await page.click(scope + `[data-testid="media-col-bin-${bin}"]`); await close(page, scope) }
/** The bin shown, read in the page (the Show group's data-value, or the column's data-bin). */
const MEDIA_BIN_JS = c => { const col = document.querySelector(c); return col ? col.getAttribute('data-bin') : null }
/** Lane w36-media (board v2): the library's Type is ONE select (All types | Pictures | Videos | Sound). Two types at
 *  once is "All types" now; the types shown are read from the select. */
const LIB_SEL = scope => scope + 'select[data-testid="media-lib-type"]'
async function libTypesOn(page, scope = '') {
  const v = await page.evaluate(s => { const e = document.querySelector(s); return e ? e.value : null }, LIB_SEL(scope))
  return v == null ? [] : v === 'all' ? ['image', 'video', 'audio'] : v.split('+')
}
async function libSetTypes(page, want, scope = '') {
  await openOptsIf(page, scope, LIB_SEL(scope))
  // A pair the select offers (the page's own, e.g. "Pictures + Videos") is picked as such; otherwise one type or All.
  const order = ['image', 'video', 'audio'], pair = order.filter(t => want.includes(t)).join('+')
  const has = await page.evaluate(([q, x]) => [...document.querySelector(q).options].some(o => o.value === x), [LIB_SEL(scope), pair])
  const v = want.length === 1 ? want[0] : want.length === 2 && has ? pair : 'all'
  await page.selectOption(LIB_SEL(scope), v)
  await closeOpts(page, scope)
}
/** Open View options when a control lives there (at 496 Type, Sort; always Rating, Tiles, Layers). */
async function openOptsIf(page, scope, sel) {
  if (await page.locator(sel).count()) return
  const b = page.locator(scope + '[data-testid="media-lib-more"]')
  if (await b.count()) { await b.first().click(); await page.waitForSelector(sel, { timeout: 3000 }).catch(() => {}) }
}
async function closeOpts(page, scope) {
  if (await page.locator(scope + '[data-testid="media-lib-more-menu"]').count()) await page.click(scope + '[data-testid="media-lib-more"]').catch(() => {})
}
async function libOption(page, scope, testid, run) {
  const sel = scope + `[data-testid="${testid}"]`
  await openOptsIf(page, scope, sel)
  const out = await run(sel)
  await closeOpts(page, scope)
  return out
}
/** The library's first folder as the place shown: the sidebar row (media-source-files), at 496 the place select's
 *  folder option; Add folder… when there is none yet. */
async function libToFolder(page, scope, wait = 700) {
  const SEL = scope + 'select[data-testid="media-lib-bin"]'
  if (!(await page.locator(scope + '[data-testid="media-bins"]').count()) && await page.locator(SEL).count()) {
    const opt = () => page.evaluate(q => { const o = [...document.querySelector(q).options].find(x => x.value.startsWith('folder:')); return o ? o.value : null }, SEL)
    if (!(await opt())) { await page.selectOption(SEL, '+folder'); await page.waitForFunction(q => [...document.querySelector(q).options].some(x => x.value.startsWith('folder:')), SEL, { timeout: 4000 }).catch(() => {}) }
    const v = await opt(); if (v) await page.selectOption(SEL, v)
    return
  }
  // The folder row shows at once; the add is done when the approved folder is saved (Video's save settles).
  if (!(await page.locator(scope + '[data-testid="media-source-files"]').count())) { await page.click(scope + '[data-testid="media-add-folder"]'); await page.waitForFunction(s => document.querySelector(s + '[data-testid="media-source-files"]') && ((window.__storage && window.__storage.console) || {}).approvedRoots && window.__storage.console.approvedRoots.length > 0, scope, { timeout: Math.max(wait, 4000) }).catch(() => {}) }
  if (await page.locator(scope + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await page.click(scope + '[data-testid="media-source-files"]')
}
module.exports = { mediaBin, mediaToggle, mediaType, mediaTypes, MEDIA_BIN_JS, libTypesOn, libSetTypes, libOption, libToFolder }
