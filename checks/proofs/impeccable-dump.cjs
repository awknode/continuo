'use strict'
// Dumps the rendered Image screens (fake backend) as self-contained HTML for
// the impeccable detector: main inspector, LoRA browser, Style browser.
// Usage: node checks/proofs/impeccable-dump.cjs <plugin.js> <outDir>
const fs = require('fs')
const path = require('path')
const { mount, decideNoProject } = require('../lib/mount.cjs')
const [target, out] = process.argv.slice(2)
const SEED = { 'filmSuite.page.module': 'image' }
const dump = async (m, name) => {
  const html = await m.page.evaluate(() => {
    const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\n') } catch { return '' } }).join('\n')
    const root = document.documentElement.cloneNode(true)
    root.querySelectorAll('script,style,link[rel=stylesheet]').forEach(e => e.remove())
    const head = root.querySelector('head') || root.insertBefore(document.createElement('head'), root.firstChild)
    const st = document.createElement('style'); st.textContent = css; head.appendChild(st)
    return '<!doctype html>\n' + root.outerHTML
  })
  fs.writeFileSync(path.join(out, name + '.html'), html)
  await m.page.screenshot({ path: path.join(out, name + '.png') })
}
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const m = await mount(target, { seed: SEED })
  try {
    await decideNoProject(m)
    await m.page.setViewportSize({ width: 1600, height: 1000 })
    await m.page.getByTestId('fim-generate').waitFor()
    await m.page.waitForTimeout(500)
    await dump(m, 'image-main')
    for (const [sec, add, name] of [['fim-lora', 'fim-lora-add', 'lora-browser'], ['fim-style', 'fim-style-browse', 'style-browser']]) {
      const btn = m.page.locator(`[data-testid="${add}"]`)
      if (!(await btn.count())) await m.page.click(`[data-testid="${sec}"] .fw-sec-h`).catch(() => {})
      if (await btn.count()) { await btn.first().click().catch(() => {}); await m.page.waitForTimeout(800); await dump(m, name); await m.page.keyboard.press('Escape'); await m.page.waitForTimeout(300) }
      else console.log('no', add)
    }
  } finally { await m.close() }
  // E1: a run in flight with two queued behind it, Jobs open.
  let n = 0
  const rest = new Function('url', 'opts', `
    const b = (opts && opts.body) || {}
    window.__n = window.__n || 0
    if (url === '/projects/image-producer/submit') { window.__n += 1; return { image_producer_job_id: 'imgjob_' + String(window.__n).padStart(32, '0'), state: 'queued', render_spec: b.render_spec } }
    if (url === '/projects/image-producer/status') return { image_producer_job_id: b.image_producer_job_id, state: 'running' }
    if (url === '/jobs/list') return { schema: 'studio.jobs-list/1', owner_scope: b.owner_scope, sources: { image: 'ok', shoot: 'ok' }, jobs: Array.from({ length: window.__n }, (_, i) => ({ module: 'image', job_id: 'imgjob_' + String(i + 1).padStart(32, '0'), state: i ? 'queued' : 'running', raw_state: i ? 'queued' : 'running', label: ['A red pear', 'A green pear', 'A blue pear'][i] || 'A pear', created_at: 1, started_at: i ? null : 1, finished_at: null, error: null })) }
  `)
  const q = await mount(target, { seed: SEED, rest })
  try {
    await decideNoProject(q)
    await q.page.setViewportSize({ width: 1600, height: 1000 })
    for (const text of ['A red pear', 'A green pear', 'A blue pear']) {
      await q.page.getByTestId('fim-prompt').locator('textarea').first().fill(text)
      await q.page.waitForFunction(() => !document.querySelector('[data-testid="fim-generate"]').disabled, null, { timeout: 10000 })
      await q.page.getByTestId('fim-generate').click(); n += 1
      await q.page.waitForTimeout(400)
    }
    if (!(await q.page.$('[data-testid="film-suite-jobs"]'))) await q.page.click('[data-testid="film-suite-jobs-toggle"]').catch(() => {})
    await q.page.waitForTimeout(1500)
    await q.page.hover('[data-testid="film-suite-job"]').catch(() => {})
    await dump(q, 'image-queue')
    await q.page.locator('.fw-foot, [data-testid="fim-generate"]').last().screenshot({ path: path.join(out, 'image-queue-foot.png') }).catch(() => {})
  } finally { await q.close() }
  console.log('ok', n)
})().catch(e => { console.error(e); process.exit(1) })
