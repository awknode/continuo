'use strict'
// Whole executed Image submit bodies against the pre-model-proof renderer.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { mount, runSuite, ROOT, decideNoProject } = require('./lib/mount.cjs')
const revision = 'f5f2732'
const scratch = fs.mkdtempSync(path.join(process.env.TMPDIR, 'image-submit-equivalence-'))
// The historical renderers' bodies (f5f2732 plain, 97f40e3 styled) were recorded once from the history by this same
// mount (fixtures/submit-equivalence-history.v1.json), so this holds in any history.
const HISTORY = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'submit-equivalence-history.v1.json'), 'utf8'))['image-submit-equivalence']
assert.equal(HISTORY.plain.revision, revision)
async function record(file, profile) {
  const m = await mount(file, { deterministic: true, seed: { 'filmSuite.page.module': 'image' }, rest: async url => { if (url === '/projects/image-producer/submit') return new Promise(() => {}) } })
  await decideNoProject(m)  // suite-level project dialog is modal on first start
  try {
    await m.page.getByTestId('fim-presets').locator(`[data-preset="${profile}"]`).click()
    await m.page.getByTestId('fim-prompt').locator('textarea').fill('  A red pear. Keep "literal text".  ')
    await m.page.getByTestId('fim-generate').click()
    await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/projects/image-producer/submit'))
    assert.deepEqual(m.errors, [])
    return JSON.stringify((await m.sentRequests()).find(r => r.url === '/projects/image-producer/submit').body)
  } finally { await m.close() }
}
// In the page: a one-board style backend; submit never answers (body capture only).
const styleRest = async (url, opts) => {
  const body = (opts && opts.body) || {}
  const id = '00000000-0000-5000-8000-000000000001'
  if (url === '/projects/image-producer/submit') return new Promise(() => {})
  if (url === '/styles/search') return { query: body.query, total: 1, catalog_total: 1, items: [{ id, title: 'Amber Noir' }] }
  if (url === '/styles/detail') return { id, title: 'Amber Noir', keywords: [], axes: [], summary: 'S', style: 'Palette: amber and soot.\nLighting: low key, hard rim.  ' }
  if (url === '/styles/thumbs') return { thumbs: Object.fromEntries(body.ids.map(i => [i, null])) }
  if (url === '/styles/categories/read') return { revision: 0, categories: [] }
  return undefined
}
async function recordStyled(file, profile) {
  const m = await mount(file, { deterministic: true, seed: { 'filmSuite.page.module': 'image' }, rest: styleRest })
  await decideNoProject(m)
  try {
    await m.page.getByTestId('fim-presets').locator(`[data-preset="${profile}"]`).click()
    const area = m.page.getByTestId('fim-prompt').locator('textarea')
    await area.fill('  A red pear. Keep "literal text".  ')
    await m.page.getByTestId('fim-style-browse').click()
    await m.page.getByTestId('stb-tile').first().click()
    await m.page.waitForFunction(() => document.querySelector('[data-testid="stb-apply"]') && !document.querySelector('[data-testid="stb-apply"]').disabled)
    await m.page.getByTestId('stb-apply').click()
    await m.page.waitForFunction(() => document.querySelector('[data-testid="stb-apply"]').textContent === 'Applied')
    await m.page.getByTestId('stb-close').click()
    const field = await area.inputValue()
    await m.page.getByTestId('fim-generate').click()
    await m.page.waitForFunction(() => window.__requests.some(r => r.url === '/projects/image-producer/submit'))
    assert.deepEqual(m.errors, [])
    return { field, body: JSON.stringify((await m.sentRequests()).find(r => r.url === '/projects/image-producer/submit').body) }
  } finally { await m.close() }
}
void runSuite('image-submit-equivalence', async check => {
  for (const profile of ['turbo', 'raw']) await check(`${profile}: whole request body byte-identical to ${revision}`, async () => {
    const previous = HISTORY.plain.previous[profile]
    const current = await record(process.argv[2], profile)
    assert.equal(current, previous)
    fs.writeFileSync(path.join(scratch, profile + '.json'), current)
  })
  // WP5: the style text moved from a submit-time append into the prompt field.
  // Same typed words + same applied style must send the same body as the lane
  // base (97f40e3, the last renderer that appended at submit).
  assert.equal(HISTORY.styled.revision, '97f40e3')
  for (const profile of ['turbo', 'raw']) await check(`${profile}: prompt + applied style sends the body of 97f40e3 byte for byte`, async () => {
    const previous = HISTORY.styled.previous[profile]
    const current = await recordStyled(process.argv[2], profile)
    assert.equal(current.body, previous.body)
    // The field now holds exactly what is sent (the old field held only the words).
    assert.equal(current.field, JSON.parse(current.body).prompt)
    assert.equal(previous.field, '  A red pear. Keep "literal text".  ')
    fs.writeFileSync(path.join(scratch, profile + '-style.json'), current.body)
  })
  console.log('Evidence: ' + scratch)
})
