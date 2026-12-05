'use strict'
// Candidate-bound browser harness. Never rewrite or slice the module under test.
const fs = require('fs')
const path = require('path')
const os = require('os')
const NM = require('../../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))
const SDK = require('./sdk.cjs')
const SDK_DOORS = require('./sdk-doors.cjs') // ctx.os / ctx.files as the host ships them (w39-p4-sdk)
const ZONE = require('./fixed-zone.cjs') // fixed TZ for this process; locale + timezoneId for every page
const ROOT = path.resolve(__dirname, '../..')
function workDir() { return fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'film-mount-')) }
function candidate(file) {
  if (!file) throw new Error('usage: node checks/<check>.cjs <target-plugin.js>')
  const target = path.resolve(file)
  if (!fs.existsSync(target)) throw new Error(`candidate not found: ${target}`)
  return target
}
function importCandidate(file) {
  const work = workDir()
  try {
    const sdk = path.join(work, 'sdk.js')
    fs.writeFileSync(sdk, SDK)
    const out = path.join(work, 'candidate.cjs')
    esbuild.buildSync({ entryPoints: [candidate(file)], outfile: out, bundle: true, platform: 'node', format: 'cjs', alias: { '@hermes/plugin-sdk': sdk }, nodePaths: [NM], logLevel: 'silent' })
    const module = require(out)
    if (!module.__filmSuiteTestHooks) throw new Error('Candidate must export __filmSuiteTestHooks; no source extraction fallback')
    return { plugin: module.default, hooks: module.__filmSuiteTestHooks }
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
}
// The REAL generation catalog (backend registry). One Python start per gate run (checks/lib/py-once.cjs), not
// one per mount; a fresh copy per call, so a check may edit its own.
const CATALOG_ARGS = ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); from dashboard.generation.registry import catalog_json; print(catalog_json())', path.join(ROOT, 'backend/film-suite')]
function generationCatalog() { return require('./py-once.cjs').pyJson('catalog fixture', CATALOG_ARGS) }
function catalogs() {
  const generation = generationCatalog()
  const image = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/film-suite/dashboard/image_builder/krea2-builder-catalog.v1.json'), 'utf8'))
  image.sampling = { samplers: ['euler'], schedulers: ['simple'], batch_max: 1 }
  return { generation, image }
}
async function mount(file, options = {}) {
  const work = workDir()
  let browser
  try {
    fs.writeFileSync(path.join(work, 'sdk.js'), SDK)
    fs.writeFileSync(path.join(work, 'entry.js'), `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as candidate from ${JSON.stringify(candidate(file))}
window.__navigated=[]; window.__notes=[]; window.__revealed=[]; window.__sdkRevealed=[]; window.__writes=[]; window.__reads=[]
window.hermesDesktop={ revealPath:p=>window.__revealed.push(p), selectPaths:async()=>window.__picked || [] }
window.__opened=[]
${SDK_DOORS}
const mem=window.__storage=window.__seedStorage || {}
const scopedKey=k=>'hermes.plugin.film-suite.'+k
const storage={get:(k,f)=>{window.__reads.push(k);if(window.__hostStorage){const raw=localStorage.getItem(scopedKey(k));try{return raw===null?f:JSON.parse(raw)}catch{return f}}return k in mem?mem[k]:f},set:(k,v)=>{if(window.__storageError)throw new Error('storage failed');mem[k]=v;if(window.__hostStorage)localStorage.setItem(scopedKey(k),JSON.stringify(v));window.__writes.push({k,v:structuredClone(v)})},remove:k=>{delete mem[k];if(window.__hostStorage)localStorage.removeItem(scopedKey(k))}}
const registered=window.__registered=[]
window.__opened=[]
const unregister=list=>()=>{for(const c of list){const i=registered.indexOf(c);if(i>=0)registered.splice(i,1)}}
window.__actions=[]
candidate.default.register({rest:(...a)=>window.fakeRest(...a), storage, os:{openExternal:async u=>{window.__opened.push(u);return true}, ...window.__sdkDoors.os}, files:window.__sdkDoors.files, registerMany:cs=>{registered.push(...cs);return unregister(cs)},register:c=>{registered.push(c);return unregister([c])},runAction:id=>{window.__actions.push(id);return{ok:true}},on:()=>()=>{}})
window.__runPalette=label=>{const c=registered.find(r=>r.area==='palette'&&r.data&&r.data.label===label);if(!c)return false;c.data.run();return true}
window.__hooks=candidate.__filmSuiteTestHooks;window.__plugin={id:candidate.default.id,name:candidate.default.name}
const route=registered.find(c=>c.area==='routes')
const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
const root=createRoot(document.getElementById('root'))
window.__unmount=()=>root.unmount()
const content=window.__classic?React.createElement(candidate.__filmSuiteTestHooks.ShootPane,{}):route.render()
// Opt-in: render registered status bar contributions next to the surface.
const bar=window.__statusBar?registered.filter(c=>String(c.area).startsWith('statusBar')).map(c=>React.createElement('div',{key:c.area+':'+c.id,'data-statusbar':c.area+':'+c.id},c.render())):[]
root.render(React.createElement(QueryClientProvider,{client},content,...bar))
// Opt-in test aid: render a single hook component in place of the surface.
window.__React=React
window.__renderTest=el=>root.render(React.createElement(QueryClientProvider,{client},el))
`)
    const built = await esbuild.build({ entryPoints: [path.join(work, 'entry.js')], write: false, bundle: true, format: 'iife', platform: 'browser', nodePaths: [NM], alias: { '@hermes/plugin-sdk': path.join(work, 'sdk.js') }, define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent' })
    browser = await chromium.launch({ executablePath: process.env.CHROME_EXE, headless: true })
    const context = await browser.newContext({ viewport: options.viewport || { width: 1600, height: 1000 }, ...ZONE.CONTEXT })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))
    // Absolutely no provider I/O: all browser network is denied except this document.
    await page.route('**/*', route => route.request().url() === 'http://film.test/' ? route.fulfill({ contentType: 'text/html', body: '<html><head></head><body><div id="root"></div></body></html>' }) : route.abort())
    await page.goto('http://film.test/')
    if (options.clock) await page.clock.install({ time: new Date('2026-10-10T12:00:00Z') })
    if (options.deterministic) await page.evaluate(() => {
      Date.now = () => 1791633600000
      Math.random = () => 0.3141592653589793
      crypto.randomUUID = () => '12345678-1234-4234-8234-123456789abc'
      crypto.getRandomValues = array => { for (let i = 0; i < array.length; i++) array[i] = (i * 17 + 3) % 256; return array }
    })
    if (options.rawStorage || options.hostStorage) await page.evaluate(({ raw, hostStorage }) => {
      window.__hostStorage = hostStorage
      for (const [key, value] of Object.entries(raw || {})) localStorage.setItem(key, value)
    }, { raw: options.rawStorage, hostStorage: !!options.hostStorage })
    const fixtures = options.catalogs || catalogs()
    await page.evaluate(({ seed, classic, fixtures, session, statusBar }) => {
      window.__seedStorage = seed; window.__classic = classic; window.__fixtures = fixtures; window.__statusBar = statusBar
      if (session) sessionStorage.setItem('hermes.film-suite.shoot-context/v1', session)
      window.__requests = []; window.__state = {}; window.__restOverride = null
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        const request = { url, method: opts.method || 'GET', body: structuredClone(body), time: Date.now(), storage: structuredClone(window.__storage || {}), signal: opts.signal, aborted: false }
        if (opts.signal) opts.signal.addEventListener('abort', () => { request.aborted = true })
        window.__requests.push(request)
        if (window.__restOverride) { const result = await window.__restOverride(url, opts); if (result !== undefined) return result }
        if (url === '/projects/recent') return { projects: [] }
        if (url === '/generation/catalog') return window.__fixtures.generation
        if (url === '/generation/health') return { provider_id: body.provider_id, target_id: body.target_id, state: 'ready_static', checks: {}, inference_tested: false }
        if (url === '/projects/image-producer/catalog') return window.__fixtures.image
        if (url === '/projects/image-producer/contexts') return { contexts: [] }
        if (url === '/jobs/list') return { jobs: [] }
        if (url === '/media/feed') return { schema: 'studio.media-feed/1', items: [], has_more: false }
        if (url === '/models/catalog') return { schema: 'studio.model-catalog/1', models: [], sampling: { samplers: ['euler'], schedulers: ['simple'] } }
        if (url === '/image/bridge/actions') return { actions: [] }
        if (url === '/image/bridge/state') return { revision: 1 }
        if (url === '/media') return { items: [] }
        if (url === '/music') return { tracks: [] }
        if (url === '/prefs') return { prefs: {} }
        if (url === '/submit' || url === '/projects/image-producer/submit') throw new Error('Test must explicitly fake submit response; no live generation')
        return {}
      }
    }, { seed: options.seed || {}, classic: !!options.classic, fixtures, session: options.session || null, statusBar: !!options.statusBar })
    const setRest = fn => page.evaluate(text => { window.__restOverride = (0, eval)('(' + text + ')') }, fn.toString())
    if (options.rest) await setRest(options.rest)
    await page.addStyleTag({ content: ':root{--ui-base:#e9e7e4;--ui-text-primary:#e9e7e4f0;--ui-text-secondary:#e9e7e4bd;--ui-text-tertiary:#e9e7e48a;--ui-text-quaternary:#e9e7e45c;--ui-stroke-primary:#4a4e52;--ui-stroke-secondary:#3b3e40;--ui-stroke-tertiary:#2e3235;--ui-accent:#d9ae6b;--ui-bg-secondary:#26292c;--ui-bg-tertiary:#1f2225;--ui-bg-quinary:#ffffff05;--ui-bg-chrome:#15171a;--ui-green:#55a583;--ui-yellow:#c08532;--ui-red:#e75e78;--ui-bg-sidebar:#010409;--ui-control-hover-background:#86acfa19;--ui-control-active-background:#83aafa20;--dt-primary-solid:#3b6acb;--dt-ring:#4a84fe;--dt-primary-solid-foreground:#fcfcfc}html,body,#root{margin:0;height:100%;font:13px sans-serif;background:#17191b;color:#eee}html{font-size:16px}button,input,textarea,select{font:inherit}.hidden{display:none}.flex{display:flex}.flex-col{flex-direction:column}' })
    await page.addScriptTag({ content: built.outputFiles[0].text })
    await page.waitForFunction(() => window.__registered?.length > 0)
    const sentRequests = () => page.evaluate(() => window.__requests.map(({signal,...r})=>r))
    const api = { page, errors, setRest, renderedText: () => page.locator('body').innerText(), sentRequests, storage: () => page.evaluate(() => window.__storage), unmount: () => page.evaluate(() => window.__unmount()), close: async () => { await browser.close(); fs.rmSync(work, { recursive: true, force: true }) } }
    return api
  } catch (e) { if (browser) await browser.close(); fs.rmSync(work, { recursive: true, force: true }); throw e }
}
async function decideNoProject(m) {
  // The suite-level project dialog is modal on first start; Image-only checks
  // answer it with "Continue without a project". Older baseline builds have no
  // such dialog over Image, so this is a no-op there.
  const gate = m.page.locator('[data-testid="project-loose"]').or(m.page.getByRole('button', { name: 'Continue without a project', exact: true }))
  await gate.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {})
  if (await gate.count()) { await gate.first().click(); await m.page.waitForTimeout(150) }
}
async function enterShoot(m) {
  // The project dialog is modal over the whole page now: decide first, then switch module.
  const gate = m.page.locator('[data-testid="project-loose"]').or(m.page.getByRole('button', { name: 'Continue without a project', exact: true }))
  if (await gate.count()) await gate.click()
  if (await m.page.locator('[data-seg="shoot"]').count()) await m.page.locator('[data-seg="shoot"]').click()
  // Baseline builds (submit-equivalence) still show the old chooser inside Shoot.
  if (await gate.count()) await gate.click()
  await m.page.waitForFunction(() => window.__requests.some(r=>r.url==='/generation/health'))
  await m.page.waitForTimeout(150)
}
async function runSuite(name, body) {
  let pass = 0, fail = 0
  const check = async (label, action) => { try { await action(); pass++; console.log(`ok: ${label}`) } catch (error) { fail++; console.error(`FAIL: ${label}: ${error.stack || error}`) } }
  try { await body(check) } catch (e) { fail++; console.error(`FAIL: harness: ${e.stack || e}`) }
  console.log(`${name}: PASS=${pass} FAIL=${fail}`)
  if (fail) process.exitCode = 1
}
module.exports = { mount, importCandidate, catalogs, generationCatalog, enterShoot, decideNoProject, runSuite, candidate, ROOT, NM }
