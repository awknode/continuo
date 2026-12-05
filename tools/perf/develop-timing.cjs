'use strict'
// Develop pipeline timings in the page-live Chromium (headless, the machine's GPU through ANGLE, as
// checks/film-suite-page-live.cjs launches it): every CPU stage of a render and the full render,
// each run REPEAT times, median reported. Never part of the gate (it measures, it does not judge).
//   node tools/perf/develop-timing.cjs <picture.png>... [--repeat 3] [--out log.txt]
// Needs CHROME_EXE and NODE_PATH (playwright, esbuild) like the page-live check.
const fs = require('fs'), path = require('path')
const NM = process.env.NODE_PATH.split(path.delimiter)[0]
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))
const ROOT = path.resolve(__dirname, '../..'), DEV = path.join(ROOT, 'desktop/film-suite/src/image/develop')
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv.splice(i, 2)[1] }
const REPEAT = Number(opt('--repeat', 3)), OUT = opt('--out', null), pics = argv
const ENTRY = `export * from './develop-engine.js'; export * from './develop-doc.js'; export * from './develop-math.js'
export { boxSigma, gaussian, guided, guidedFast } from './develop-planes.js'
export { applyNoiseReduction, noiseParams } from './groups/detail.js'
export { clarityPlane, texturePlane, darkPlane } from './groups/effects.js'
export { lightBase } from './groups/light.js'`
const lines = []; const log = s => { lines.push(s); console.log(s) }
void (async () => {
  const js = esbuild.buildSync({ stdin: { contents: ENTRY, resolveDir: DEV }, bundle: true, format: 'iife', globalName: 'DT', write: false, logLevel: 'error' }).outputFiles[0].text
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXE, headless: true })
  const page = await browser.newPage()
  await page.route('http://develop.timing/**', r => { const u = new URL(r.request().url()); if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>timing</title>' }); return r.fulfill({ contentType: 'image/png', body: fs.readFileSync(decodeURIComponent(u.pathname.slice(1))) }) })
  await page.goto('http://develop.timing/')
  await page.addScriptTag({ content: js })
  const gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) })
  log(`develop-timing ${new Date().toISOString()} repeat ${REPEAT} (median of the runs; all runs in brackets)`)
  log(`renderer: ${gpu}; cores ${require('os').cpus().length}; load: other lanes share the machine`)
  for (const file of pics) {
    const res = await page.evaluate(async ([src, REPEAT]) => {
      const img = new Image(); img.src = src; await img.decode()
      const w = img.naturalWidth, h = img.naturalHeight, c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const rgba = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)
      const set = (d, gr, k, v) => DT.developSet(d, gr, k, v)
      const NR = { nrLuminance: 100, nrDetail: 50, nrColor: 100, nrColorDetail: 50, nrColorSmoothness: 100 }
      let doc = DT.developDefault(); for (const [k, v] of Object.entries(NR)) doc = set(doc, 'detail', k, v)
      const p = DT.noiseParams(doc.detail)
      const out = {}, med = a => [...a].sort((x, y) => x - y)[a.length >> 1]
      const time = (name, fn) => { const runs = []; for (let i = 0; i < REPEAT; i++) { const t = performance.now(); fn(); runs.push(performance.now() - t) } out[name] = { med: med(runs), runs } }
      let lin = null
      time('cpu source rebuild (linearRec2020, white balance)', () => { lin = DT.linearRec2020(rgba, w, h, [[1.02, 0, 0], [0, 1, 0], [0, 0, 0.97]]) })
      time('NR luminance (guided, sigma ' + p.l.sigma.toFixed(2) + ')', () => DT.applyNoiseReduction(Float32Array.from(lin), w, h, { l: p.l, c: null }))
      time('NR colour (Gaussian x3, sigma ' + p.c.sigma.toFixed(2) + ')', () => DT.applyNoiseReduction(Float32Array.from(lin), w, h, { l: null, c: p.c }))
      let logL = null
      time('plane logL (log luminance)', () => { logL = DT.logLuminanceLinear(lin, w, h) })
      time('plane base (Highlights/Shadows: median + guidedFast)', () => DT.lightBase(logL, w, h))
      time('plane clarity (guidedFast)', () => DT.clarityPlane(logL, w, h))
      time('plane texture (Gaussian; also Sharpening)', () => DT.texturePlane(logL, w, h))
      time('plane dark (Dehaze: min RGB + Gaussian)', () => DT.darkPlane(lin, w, h))
      // Full renders through the engine; a 1-px readPixels waits for the GPU.
      const canvas = document.createElement('canvas'), eng = DT.createDevelopEngine(canvas), gl = canvas.getContext('webgl2'), px = new Uint8Array(4)
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      const fresh = (d, o) => { eng.setPicture(rgba, w, h, 1); sync(); const t = performance.now(); eng.render(d, o); sync(); return performance.now() - t }
      const runsOf = fn => { const runs = []; for (let i = 0; i < REPEAT; i++) runs.push(fn(i)); return { med: med(runs), runs } }
      out['full render, all neutral (GPU pass only)'] = runsOf(() => fresh(DT.developDefault()))
      const all = set(set(set(set(set(doc, 'light', 'shadows', 40), 'light', 'highlights', -30), 'effects', 'clarity', 30), 'effects', 'dehaze', 20), 'detail', 'sharpen', 40)
      out['full render, first: NR + base + clarity + texture + dark'] = runsOf(() => fresh(all))
      const lum = n => set(all, 'detail', 'nrLuminance', n)
      out['full render, NR Noise step (exact, not draft)'] = runsOf(i => { const t = performance.now(); eng.render(lum(60 + i)); sync(); return performance.now() - t })
      out[`full render, NR Noise step (draft${eng.info && eng.info().gpu ? '' : ': NR skipped'})`] = runsOf(i => { const t = performance.now(); eng.render(lum(80 + i), { draft: true }); sync(); return performance.now() - t })
      eng.render(lum(82)); sync() // settle the drafted source first: the step below changes a uniform only
      out['full render, Exposure step (uniform only)'] = runsOf(i => { const t = performance.now(); eng.render(set(lum(82), 'light', 'exposure', 0.1 * (i + 1))); sync(); return performance.now() - t })
      // NR alone (no plane needed), exact renders: the NR stage on the engine's path (GPU when float
      // targets exist) and on the CPU reference path.
      const info = eng.info ? eng.info() : { gpu: false }
      const only = (k, v) => set(DT.developDefault(), 'detail', k, v)
      out[`NR luminance step, exact, engine (${info.gpu ? 'GPU' : 'CPU'} path)`] = runsOf(i => { const t = performance.now(); eng.render(only('nrLuminance', 90 + i)); sync(); return performance.now() - t })
      out[`NR colour step, exact, engine (${info.gpu ? 'GPU' : 'CPU'} path)`] = runsOf(i => { const t = performance.now(); eng.render(set(only('nrColor', 90 + i), 'detail', 'nrColorSmoothness', 100)); sync(); return performance.now() - t })
      // A scripted NR drag as the UI draws it (draft renders, one per pointer move): Noise 20 -> 80
      // in 30 steps with Shadows, Clarity, Dehaze and Sharpening on (their planes are kept while
      // dragging). REPEAT drags; per drag the median and p95 frame, then the median over the drags.
      const drags = []
      for (let r = 0; r < REPEAT; r++) {
        eng.render(lum(20)); sync()
        const frames = []
        for (let i = 1; i <= 30; i++) { const t = performance.now(); eng.render(lum(20 + 2 * i), { draft: true }); sync(); frames.push(performance.now() - t) }
        const sorted = [...frames].sort((a, b) => a - b)
        drags.push({ med: med(frames), p95: sorted[Math.ceil(sorted.length * 0.95) - 1] })
      }
      const what = info.gpu ? 'NR on the GPU, exact' : 'NR skipped'
      out[`NR drag frame median (30 draft steps; ${what})`] = { med: med(drags.map(d => d.med)), runs: drags.map(d => d.med) }
      out[`NR drag frame p95 (30 draft steps; ${what})`] = { med: med(drags.map(d => d.p95)), runs: drags.map(d => d.p95) }
      // A Temp drag with the same planes on: on the GPU every draft rebuilds NR and the planes.
      const temps = []
      for (let r = 0; r < REPEAT; r++) {
        eng.render(lum(50)); sync()
        const frames = []
        for (let i = 1; i <= 30; i++) { const t = performance.now(); eng.render(set(lum(50), 'color', 'temp', i), { draft: true }); sync(); frames.push(performance.now() - t) }
        const sorted = [...frames].sort((a, b) => a - b)
        temps.push({ med: med(frames), p95: sorted[Math.ceil(sorted.length * 0.95) - 1] })
      }
      const tw = info.gpu ? 'NR and planes on the GPU, exact' : 'planes lag'
      out[`Temp drag frame median (30 draft steps; ${tw})`] = { med: med(temps.map(d => d.med)), runs: temps.map(d => d.med) }
      out[`Temp drag frame p95 (30 draft steps; ${tw})`] = { med: med(temps.map(d => d.p95)), runs: temps.map(d => d.p95) }
      out['settle after the drag (exact: NR + every plane)'] = runsOf(i => { const t = performance.now(); eng.render(lum(80 - i)); sync(); return performance.now() - t })
      eng.dispose()
      return { w, h, out }
    }, ['http://develop.timing/' + encodeURIComponent(path.resolve(file).replace(/\\/g, '/')), REPEAT])
    log(`\n${path.basename(file)}: ${res.w} x ${res.h} (${(res.w * res.h / 1e6).toFixed(1)} MP)`)
    for (const [k, v] of Object.entries(res.out)) log(`  ${v.med.toFixed(1).padStart(8)} ms  ${k}  [${v.runs.map(x => x.toFixed(1)).join(', ')}]`)
  }
  await browser.close()
  if (OUT) fs.writeFileSync(OUT, lines.join('\n') + '\n')
})().catch(e => { console.error(e); process.exit(1) })
