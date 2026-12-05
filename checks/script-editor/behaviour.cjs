'use strict'
// Behaviour half of checks/script-editor.cjs: headless Chromium over a test page that mounts
// only the editor module (page-entry.js) with a fake of the script verbs. Each step: keys in,
// the resulting scene Fountain out, exact.
const fs = require('fs'), path = require('path')

const DARK = ':root{--ui-base:#e9e7e4;--ui-text-primary:#e9e7e4f0;--ui-text-secondary:#e9e7e4bd;--ui-text-tertiary:#e9e7e48a;--ui-text-quaternary:#e9e7e45c;--ui-stroke-primary:#4a4e52;--ui-stroke-secondary:#3b3e40;--ui-stroke-tertiary:#2e3235;--ui-accent:#d9ae6b;--ui-bg-secondary:#26292c;--ui-bg-tertiary:#1f2225;--ui-bg-editor:#1f2225;--ui-bg-chrome:#15171a;--ui-control-hover-background:#86acfa19}html,body{background:#15171a;color:#e9e7e4f0}'
const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-text-quaternary:#17171a5c;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-accent:#0053fd;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-editor:#ffffff;--ui-bg-chrome:#f3f3f3;--ui-control-hover-background:#0053fd14}html,body{background:#f3f3f3;color:#17171af0}'
const BASE = 'html,body,#root{margin:0;height:100%;font:13px sans-serif}html{font-size:16px}'

const shared = { bundle: null, browser: null }
async function openPage(ctx, { width = 1600, height = 1000, theme = 'dark' } = {}) {
  const { NM, ROOT } = ctx
  const esbuild = require(path.join(NM, 'esbuild'))
  const { chromium } = require(path.join(NM, 'playwright'))
  if (!shared.bundle) {
    const built = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'checks/script-editor/page-entry.js')], bundle: true, write: false, format: 'iife', platform: 'browser', nodePaths: [NM], logLevel: 'silent' })
    shared.bundle = built.outputFiles[0].text
  }
  if (!shared.browser) shared.browser = await chromium.launch({ executablePath: process.env.CHROME_EXE, headless: true })
  const page = await shared.browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.route('**/*', route => route.request().url() === 'http://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<html><head></head><body><div id="root"></div></body></html>' }) : route.abort())
  await page.goto('http://editor.test/')
  await page.addStyleTag({ content: BASE + (theme === 'light' ? LIGHT : DARK) })
  await page.addScriptTag({ content: shared.bundle })
  await page.waitForFunction(() => window.ready)
  return { page, errors }
}

const fountain = page => page.evaluate(() => window.editor.fountain().map(s => s.text).join('\n\n'))

module.exports = async ctx => {
  const { check, want, assert } = ctx
  const sections = ['Flow', 'Complete', 'Undo', 'Hermes', 'Measure']
  if (!sections.some(want)) return
  try {
    for (const name of ['flow', 'complete', 'undo', 'hermes', 'measure']) {
      const file = path.join(__dirname, name + '.cjs')
      if (fs.existsSync(file)) await require(file)({ ...ctx, openPage: options => openPage(ctx, options), fountain, assert, fs, path })
    }
  } finally { if (shared.browser) await shared.browser.close(); shared.browser = null }
}
module.exports.openPage = openPage
