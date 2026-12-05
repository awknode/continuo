'use strict'
// No live install or provider I/O: use the existing candidate-bound page harness.
const fs = require('fs'), path = require('path'), assert = require('assert'), crypto = require('crypto')
const { execFileSync } = require('child_process')
const { mount, enterShoot, catalogs, ROOT, NM, candidate } = require('../checks/lib/mount.cjs')
const { PNG } = require(path.join(NM, 'pngjs'))
const revision = 'c599f7f6af346ad63d97c226daa280b75a20d770'
const output = path.resolve(process.argv[3] || path.join(process.env.TMPDIR, 'stage3a/visual'))
const target = candidate(process.argv[2])
fs.mkdirSync(output, { recursive: true })
const baseline = path.join(output, 'baseline.js')
const baselineBytes = execFileSync('git', ['show', `${revision}:desktop/film-suite/plugin.js`], { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 })
fs.writeFileSync(baseline, baselineBytes)
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const targetHash = sha(fs.readFileSync(target)), baselineHash = sha(baselineBytes)
function diff(a, b) {
  const x = PNG.sync.read(a), y = PNG.sync.read(b)
  assert.equal(x.width, y.width); assert.equal(x.height, y.height)
  let max = 0, pixels = 0, sum = 0
  for (let i = 0; i < x.data.length; i += 4) {
    let changed = false
    for (let c = 0; c < 4; c++) { const d = Math.abs(x.data[i+c] - y.data[i+c]); max = Math.max(max, d); sum += d; changed ||= d !== 0 }
    if (changed) pixels++
  }
  return { maxChannelDiff: max, changedPixels: pixels, meanChannelDiff: sum / x.data.length }
}
const states = [
  ['Image', 'image', { selectedProviderId: 'gmi-cloud', selectedTargetId: 'wan3-video' }],
  ['Shoot-Wan', 'shoot', { selectedProviderId: 'gmi-cloud', selectedTargetId: 'wan3-video' }],
  ['Shoot-H3', 'shoot', { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: 'A quiet camera movement' }],
  ['Music', 'music', { selectedProviderId: 'gmi-cloud', selectedTargetId: 'wan3-video' }],
  ['Media', 'media', { selectedProviderId: 'gmi-cloud', selectedTargetId: 'wan3-video' }]
]
async function capture(file, name, area, consoleState, viewport, fixtures, suffix) {
  const m = await mount(file, { deterministic: true, catalogs: fixtures, viewport, seed: { console: { queueSchemaVersion: 2, ...consoleState }, 'filmSuite.shoot.targetDrafts': { 'gmi-cloud|wan3-video': { prompt: 'A quiet camera movement', values: {}, media: {} } } } })
  try {
    await enterShoot(m)
    if (area === 'media') await m.page.locator('[data-testid="film-suite-media-tab"]').click()
    else if (area !== 'shoot') await m.page.locator(`[data-seg="${area}"]`).click()
    const selector = { image: '[data-testid="fim-stage"]', shoot: '[data-testid="fsh"]', music: '[data-testid="fmu"]', media: '[data-testid="media-grid"]' }[area]
    await m.page.locator(selector).waitFor({ state: 'visible' })
    await m.page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' })
    await m.page.waitForTimeout(350)
    await m.page.mouse.move(0, 0)
    assert.deepEqual(m.errors, [])
    const stem = `${name}-${viewport.width}x${viewport.height}-${suffix}`
    // Attribute order is not DOM semantics (forwardRef can reorder spread props).
    // Compare every element/text node and exact attribute value in canonical order.
    const dom = await m.page.locator('[data-testid="film-suite-page"]').evaluate(el => {
      const clone = el.cloneNode(true)
      for (const style of clone.querySelectorAll('style')) style.remove()
      for (const node of [clone, ...clone.querySelectorAll('*')]) {
        const attrs = [...node.attributes].map(a => [a.name, a.value]).sort(([a], [b]) => a.localeCompare(b))
        for (const attr of [...node.attributes]) node.removeAttribute(attr.name)
        for (const [name, value] of attrs) node.setAttribute(name, value)
      }
      return clone.outerHTML
    })
    const css = await m.page.locator('[data-testid="film-suite-page"] style').allTextContents()
    const state = await m.page.locator('[data-testid="film-suite-page"]').evaluate(el => ({ module: el.dataset.module, screen: el.dataset.screen, target: document.querySelector('[data-testid="fsh-target"]')?.value }))
    fs.writeFileSync(path.join(output, stem+'.dom.html'), dom)
    fs.writeFileSync(path.join(output, stem+'.state.json'), JSON.stringify(state, null, 2))
    const image = await m.page.screenshot({ path: path.join(output, stem+'.png'), animations: 'disabled' })
    const repeat = await m.page.screenshot({ path: path.join(output, stem+'-repeat.png'), animations: 'disabled' })
    return { image, dom, css, noise: diff(image, repeat), state }
  } finally { await m.close() }
}
// Calibrate the metric with known equal and one-pixel-different PNGs.
function verifyMetric() {
  const before = new PNG({ width: 2, height: 1 })
  before.data.fill(0)
  const after = new PNG({ width: 2, height: 1 })
  after.data.fill(0); after.data[0] = 7
  const a = PNG.sync.write(before), b = PNG.sync.write(after)
  assert.equal(diff(a, a).maxChannelDiff, 0)
  assert.equal(diff(a, b).maxChannelDiff, 7)
  assert.equal(diff(a, b).changedPixels, 1)
}
async function main() {
  verifyMetric()
  const fixtures = catalogs(), rows = []
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1600, height: 1000 }]) for (const [name, area, seed] of states) {
    const before = await capture(baseline, name, area, seed, viewport, fixtures, 'before')
    const after = await capture(target, name, area, seed, viewport, fixtures, 'after')
    const pixels = diff(before.image, after.image)
    const row = { name, viewport, ...pixels, noiseBefore: before.noise, noiseAfter: after.noise, domEqual: before.dom === after.dom, cssEqual: JSON.stringify(before.css) === JSON.stringify(after.css), state: after.state }
    rows.push(row); console.log(JSON.stringify(row))
  }
  assert.equal(sha(fs.readFileSync(baseline)), baselineHash, 'baseline bytes changed')
  assert.equal(sha(fs.readFileSync(target)), targetHash, 'candidate bytes changed')
  const failures = rows.filter(r => r.maxChannelDiff !== 0 || !r.domEqual || !r.cssEqual || r.noiseBefore.maxChannelDiff !== 0 || r.noiseAfter.maxChannelDiff !== 0)
  const report = { revision, baselineHash, candidateHash: targetHash, pass: rows.length - failures.length, fail: failures.length, maxChannelDiff: Math.max(...rows.map(r => r.maxChannelDiff)), rows }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)+'\n')
  console.log(`UI equivalence: PASS=${report.pass} FAIL=${report.fail} maxChannelDiff=${report.maxChannelDiff}; ${output}`)
  if (failures.length) process.exitCode = 1
}
main().catch(e => { console.error(e.stack); process.exitCode = 1 })
