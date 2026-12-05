'use strict'
// Develop engine vs the approved reference renders (checks/fixtures/develop): each case renders
// the source with the WebGL2 engine in Chromium and compares 8-bit pixels.
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert')
const { runSuite, ROOT, NM } = require('./lib/mount.cjs')
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))
const FIX = path.join(ROOT, 'checks/fixtures/develop')
// Tolerances per case: mean and 99.9th percentile of |Δ| over all channels (8-bit units).
// Measured at introduction: mean <= 0.005, max 1 (rounding at 8 bits). Tight on purpose: a
// wrong radius or curve moves only a few pixels by a few levels.
const MEAN_MAX = 0.02, P999_MAX = 1, MAX_MAX = 2
void runSuite('develop-engine', async check => {
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'develop-engine-'))
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXE, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const bundle = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/image/develop/develop-engine.js')], bundle: true, format: 'iife', globalName: 'DE', write: false, logLevel: 'error' }).outputFiles[0].text
    const docJs = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/image/develop/develop-doc.js')], bundle: true, format: 'iife', globalName: 'DD', write: false, logLevel: 'error' }).outputFiles[0].text
    const page = await browser.newPage()
    await page.setContent('<!doctype html><title>develop</title>')
    await page.addScriptTag({ content: bundle }); await page.addScriptTag({ content: docJs })
    const png = f => 'data:image/png;base64,' + fs.readFileSync(path.join(FIX, f)).toString('base64')
    // The groups and their controls come from the document (develop-doc.js), the one place they
    // are declared; cases, the agent tool and the backend bounds follow it.
    const CONTROLS = await page.evaluate(() => DD.DEVELOP_GROUPS.map(g => [g.id, g.controls.map(c => [c.id, c.min, c.max])]))
    const GROUP_IDS = CONTROLS.map(([id]) => id)
    const pixels = async f => page.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: Array.from(g.getImageData(0, 0, i.width, i.height).data) } }, png(f))
    const report = []
    // Sets: a portrait (an AI picture of the sample film) and a synthetic chart (ramps, saturated
    // hues, thin lines on blocks); checks/fixtures/develop/README.md says how they are rendered.
    for (const set of fs.readdirSync(FIX).filter(d => fs.statSync(path.join(FIX, d)).isDirectory()).sort()) {
      const src = await pixels(`${set}/source.png`)
      await page.evaluate(s => { if (window.eng) window.eng.dispose(); const c = document.createElement('canvas'); window.eng = DE.createDevelopEngine(c); window.eng.setPicture(new Uint8Array(s.d), s.w, s.h) }, src)
      const cases = JSON.parse(fs.readFileSync(path.join(FIX, set, 'cases.json'), 'utf8'))
      for (const c of cases) {
        await check(`${set}/${c.name} matches the approved reference`, async () => {
          const stray = Object.keys(c).filter(k => k !== 'name' && k !== 'masks' && !GROUP_IDS.includes(k))
          assert.deepEqual(stray, [], `case keys outside the develop groups: ${stray}`)
          // Render and compare in the page; only the statistics cross to Node (the pixel arrays used
          // to travel as JSON, two per case, and that was most of this check's time).
          const r = await page.evaluate(async ([groups, src, masks]) => {
            let d = DD.developDefault()
            for (const [g, vals] of Object.entries(groups)) for (const [k, v] of Object.entries(vals || {})) { const n = DD.developSet(d, g, k, v); if (n === d) throw new Error(`unknown control ${g}.${k}`); d = n }
            // Masks: the case's list read like a stored document; every key must survive the read.
            if (masks) {
              const read = DD.developRead({ schema: 'studio.image-develop/1', masks: masks.map((m, i) => ({ id: i + 1, ...m })) }).masks || []
              if (read.length !== masks.length) throw new Error('a mask was dropped')
              masks.forEach((m, i) => { for (const k of Object.keys(m.local)) if (read[i].local[k] !== m.local[k]) throw new Error(`mask local ${k} not read`); if (read[i].components.length !== m.components.length) throw new Error('a component was dropped') })
              d = DD.developSetMasks(d, read)
            }
            window.eng.render(d); const got = window.eng.read()
            const i = new Image(); i.src = src; await i.decode()
            const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0)
            const ref = g.getImageData(0, 0, i.width, i.height).data
            if (got.length !== ref.length) return { len: [got.length, ref.length] }
            // |Δ| is 0..255: a histogram gives the exact mean, percentile and max without a sort.
            const hist = new Uint32Array(256); let n = 0, sum = 0
            for (let k = 0; k < ref.length; k++) if (k % 4 !== 3) { const v = Math.abs(got[k] - ref[k]); hist[v]++; sum += v; n++ }
            const at = Math.floor(n * 0.999); let p999 = 0, acc = 0, max = 0
            for (let v = 0; v < 256; v++) { if (hist[v]) max = v; if (acc <= at) { acc += hist[v]; if (acc > at) p999 = v } }
            return { mean: sum / n, p999, max }
          }, [Object.fromEntries(GROUP_IDS.map(g => [g, c[g]])), png(`${set}/${c.name}.png`), c.masks || null])
          assert.ok(!r.len, `size ${r.len}`)
          const { mean, p999, max } = r
          report.push(`${set}/${c.name}: mean ${mean.toFixed(3)} p99.9 ${p999} max ${max}`)
          assert.ok(mean <= MEAN_MAX && p999 <= P999_MAX && max <= MAX_MAX, `mean ${mean.toFixed(3)} p99.9 ${p999} max ${max}`)
        })
      }
    }
    // Draft renders (a control being dragged) keep the planes of the last source when white balance
    // moves, so a Temp drag after Shadows does not rebuild them per step; the exact render after the
    // gesture must equal a fresh one bit for bit, and the draft must already show the new white balance.
    await check('a draft render keeps the planes, shows the new white balance, and the settled render is exact', async () => {
      const r = await page.evaluate(() => {
        const w = 96, h = 64, px = new Uint8Array(w * h * 4)
        for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0; px[i * 4] = (x * 5 + y) & 255; px[i * 4 + 1] = (y * 7) & 255; px[i * 4 + 2] = ((x ^ y) * 3) & 255; px[i * 4 + 3] = 255 }
        // Item 3 of lane nr (planes on the GPU) replaces the lagging draft on the GPU path: these
        // facts are kept for the CPU path ({ gpu: false }, where a draft still lags), and the GPU
        // draft must equal the fresh render bit for bit.
        const mk = (gpu = false) => { const e = DE.createDevelopEngine(document.createElement('canvas'), { gpu }); e.setPicture(px, w, h, 7); return e }
        const set = (d, g, k, v) => DD.developSet(d, g, k, v)
        const lit = set(set(set(DD.developDefault(), 'light', 'shadows', 60), 'light', 'highlights', -40), 'effects', 'clarity', 30)
        const warm = set(lit, 'color', 'temp', 40), nrWarm = set(warm, 'detail', 'nrLuminance', 40)
        const a = mk(); a.render(lit); const before = a.read()
        a.render(warm, { draft: true }); const draft = a.read()
        a.render(warm); const settled = a.read()
        const b = mk(); b.render(warm); const fresh = b.read()
        const c = mk(); c.render(warm); c.render(nrWarm, { draft: true }); const nrDraft = c.read(); c.render(nrWarm); const nrSettled = c.read()
        const d = mk(); d.render(nrWarm); const nrFresh = d.read()
        const diff = (x, y) => { let n = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) n++; return n }
        let redUp = 0; for (let i = 0; i < before.length; i += 4) redUp += draft[i] - before[i]
        const g = mk(true); g.render(lit); g.render(nrWarm, { draft: true }); const gDraft = g.read(), gInfo = g.info()
        const gf = mk(true); gf.render(nrWarm); const gFresh = gf.read()
        return { redUp, settled: diff(settled, fresh), nrSettled: diff(nrSettled, nrFresh), nrDraftDiffers: diff(nrDraft, nrFresh), draftVsFresh: diff(draft, fresh), gpuDraft: diff(gDraft, gFresh), gInfo }
      })
      assert.ok(r.redUp > 0, `draft shows the warmer white balance ${JSON.stringify(r)}`)
      assert.equal(r.settled, 0, `settled render equals a fresh render ${JSON.stringify(r)}`)
      assert.equal(r.nrSettled, 0, `settled noise-reduced render equals a fresh render ${JSON.stringify(r)}`)
      assert.ok(r.draftVsFresh > 0 && r.nrDraftDiffers > 0, `a draft really skips the plane rebuild ${JSON.stringify(r)}`)
      assert.deepEqual(r.gInfo, { gpu: true, nr: 'gpu', planes: 'gpu' }, `the GPU engine built NR and the planes on the GPU ${JSON.stringify(r)}`)
      assert.equal(r.gpuDraft, 0, `on the GPU a draft (new white balance and NR, base and clarity needed) equals a fresh render ${JSON.stringify(r)}`)
    })
    // White balance from the picture (white-balance.js): a grey under a known Temp/Tint cast is solved
    // back to the opposite whole steps and reads neutral; a blown or black spot is refused; Auto on a
    // cast grey world finds the same; a cast beyond the controls is reported as clamped.
    await check('the white-balance picker and Auto make a cast grey neutral; blown and black spots are refused', async () => {
      const wbJs = esbuild.buildSync({ stdin: { contents: "export * from './white-balance.js'; export { colorWbMatrix } from './groups/color.js'; export { mat3Apply, SRGB_TO_2020, srgbToLinear } from './develop-math.js'", resolveDir: path.join(ROOT, 'desktop/film-suite/src/image/develop') }, bundle: true, format: 'iife', globalName: 'WB', write: false, logLevel: 'error' }).outputFiles[0].text
      const W = new Function(wbJs + '; return WB')()
      const toByte = v => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
      // REC2020 -> sRGB linear (inverse of SRGB_TO_2020) to build 8-bit pixels of a cast grey.
      const inv = (() => { const m = W.SRGB_TO_2020, d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
        return [[m[1][1] * m[2][2] - m[1][2] * m[2][1], m[0][2] * m[2][1] - m[0][1] * m[2][2], m[0][1] * m[1][2] - m[0][2] * m[1][1]], [m[1][2] * m[2][0] - m[1][0] * m[2][2], m[0][0] * m[2][2] - m[0][2] * m[2][0], m[0][2] * m[1][0] - m[0][0] * m[1][2]], [m[1][0] * m[2][1] - m[1][1] * m[2][0], m[0][1] * m[2][0] - m[0][0] * m[2][1], m[0][0] * m[1][1] - m[0][1] * m[1][0]]].map(r => r.map(v => v / d)) })()
      const picture = (rgb, w = 40, h = 30) => { const px = new Uint8Array(w * h * 4), s = W.mat3Apply(inv, rgb).map(toByte); for (let i = 0; i < w * h; i++) px.set([s[0], s[1], s[2], 255], i * 4); return px }
      const neutralAfter = (rgb, v) => { const o = W.mat3Apply(W.colorWbMatrix({ temp: v.temp, tint: v.tint }) || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], rgb); return Math.max(...o) / Math.min(...o) }
      for (const [t, n] of [[40, 0], [-60, 0], [0, 30], [25, -45], [-35, -20]]) {
        const cast = W.mat3Apply(W.colorWbMatrix({ temp: t, tint: n }), [0.2, 0.2, 0.2])
        const s = W.wbSolve(cast)
        // Temp is a mired shift and Tint follows the locus normal, so the answer is not simply -t/-n: it
        // must point the other way and leave the grey neutral.
        const opp = (c, a) => (c === 0 ? Math.abs(a) <= 6 : Math.sign(a) === -Math.sign(c))
        assert.ok(opp(t, s.temp) && opp(n, s.tint) && !s.clamped, `solve ${t}/${n} -> ${JSON.stringify(s)}`)
        assert.ok(neutralAfter(cast, s) < 1.01, `neutral within 1 % after ${t}/${n}: ${neutralAfter(cast, s)}`)
        // The same cast as 8-bit pixels: the picker (spot) and Auto agree with the solve to one step.
        const px = picture(cast), p = W.wbPick(px, 40, 30, W.wbSpot(20, 15)), a = W.wbAuto(px, 40, 30)
        assert.ok(p && a && Math.abs(p.temp - s.temp) <= 1 && Math.abs(p.tint - s.tint) <= 1 && p.temp === a.temp && p.tint === a.tint, `pick/auto ${JSON.stringify({ p, a, s })}`)
      }
      const white = new Uint8Array(40 * 30 * 4).fill(255), black = new Uint8Array(40 * 30 * 4); for (let i = 3; i < black.length; i += 4) black[i] = 255
      assert.equal(W.wbPick(white, 40, 30, W.wbSpot(5, 5)), null, 'a blown spot is refused')
      assert.equal(W.wbPick(black, 40, 30, W.wbSpot(5, 5)), null, 'a black spot is refused')
      assert.equal(W.wbAuto(white, 40, 30), null, 'Auto on a blown picture is refused')
      // Half blown, half cast grey: the blown pixels do not pull the area's answer.
      const half = picture(W.mat3Apply(W.colorWbMatrix({ temp: 30, tint: 0 }), [0.2, 0.2, 0.2])); for (let i = 0; i < 40 * 15; i++) half.set([255, 255, 255, 255], i * 4)
      const area = W.wbPick(half, 40, 30, [0, 0, 40, 30]), lower = W.wbPick(half, 40, 30, W.wbSpot(20, 25))
      assert.ok(area && lower && area.temp === lower.temp && area.tint === lower.tint, `blown pixels take no part ${JSON.stringify({ area, lower })}`)
      // Pure red: beyond what Temp/Tint can neutralise.
      const red = W.wbSolve([0.5, 0.05, 0.05])
      assert.ok(red.clamped, `a saturated red is reported as clamped ${JSON.stringify(red)}`)
    })
    await check('the backend bounds every develop control exactly as the document does', async () => {
      // set_develop is validated twice: by backend/film-suite/dashboard/image_bridge.py before it
      // reaches the pane, then by the document. A group or bound only on one side drifts silently.
      const { spawnSync } = require('child_process')
      const python = process.env.HERMES_PYTHON || 'python'
      const code = 'import importlib.util as u, json, sys; s = u.spec_from_file_location("ib", sys.argv[1]); m = u.module_from_spec(s); s.loader.exec_module(m); print(json.dumps({"groups": {g: {k: list(v) for k, v in d.items()} for g, d in m.DEVELOP_GROUPS.items()}, "points": {g: list(v) for g, v in m.DEVELOP_POINTS.items()}, "max": m.DEVELOP_CURVE_POINTS_MAX}))'
      const res = spawnSync(python, ['-c', code, path.join(ROOT, 'backend/film-suite/dashboard/image_bridge.py')], { encoding: 'utf8' })
      assert.equal(res.status, 0, res.stderr)
      const { groups: py, points, max } = JSON.parse(res.stdout)
      const jsPoints = await page.evaluate(() => Object.fromEntries(DD.DEVELOP_GROUPS.filter(g => g.points).map(g => [g.id, g.points.map(p => p.id)])))
      assert.deepEqual(points, jsPoints, 'point curve items')
      assert.equal(max, await page.evaluate(() => DD.DEVELOP_CURVE_POINTS_MAX), 'point curve length')
      const js = Object.fromEntries(CONTROLS.map(([g, cs]) => [g, Object.fromEntries(cs.map(([k, lo, hi]) => [k, [lo, hi]]))]))
      assert.deepEqual(Object.keys(py), GROUP_IDS, 'group order')
      for (const g of GROUP_IDS) assert.deepEqual(py[g], js[g], `bounds of ${g}`)
    })
    await check('the document clamps and drops unknown values', async () => {
      const d = await page.evaluate(() => DD.developRead({ schema: 'studio.image-develop/1', light: { exposure: 99, contrast: 'x', bogus: 1 } }))
      assert.equal(d.light.exposure, 5); assert.equal(d.light.contrast, 0); assert.equal(d.light.bogus, undefined)
      const c = await page.evaluate(() => DD.developRead({ schema: 'studio.image-develop/1', color: { temp: -400, tint: 30, vibrance: 'x', hsl: 1 } }))
      assert.deepEqual(c.color, { temp: -100, tint: 30, vibrance: 0, saturation: 0 })
    })
    await check('a document from before the Color group reads Color as neutral', async () => {
      const d = await page.evaluate(() => { const r = DD.developRead({ schema: 'studio.image-develop/1', process: { light: 1 }, light: { exposure: 1 } }); return { r, neutral: DD.developGroupNeutral(r, 'color'), all: DD.developIsNeutral(r) } })
      assert.deepEqual(d.r.color, { temp: 0, tint: 0, vibrance: 0, saturation: 0 }); assert.equal(d.r.process.color, 1); assert.equal(d.neutral, true); assert.equal(d.all, false)
    })
    // Noise reduction on the GPU (gpu/nr-gpu.js) against the CPU reference (applyNoiseReduction, the
    // engine with { gpu: false }): 6 settings x 2 fixtures, on SwiftShader and on the machine's GPU
    // (ANGLE, as the app runs). Per pixel the largest channel |Δ| of the 8-bit output: at most 1 on
    // >= 99.9 % of pixels and at most 3 anywhere. The histogram of |Δ| is printed.
    const NR_SETTINGS = [
      ['lum30', { detail: { nrLuminance: 30 } }],
      ['lum80_detail0', { detail: { nrLuminance: 80, nrDetail: 0 } }],
      ['lum100_detail100', { detail: { nrLuminance: 100, nrDetail: 100 } }],
      ['col50', { detail: { nrColor: 50 } }],
      ['col100_smooth100', { detail: { nrColor: 100, nrColorSmoothness: 100 } }],
      ['both_wb_planes', { color: { temp: -30 }, light: { shadows: 40 }, effects: { clarity: 30, dehaze: 20 }, detail: { nrLuminance: 60, nrColor: 60, sharpen: 40 } }]
    ]
    // Planes on the GPU (gpu/planes-gpu.js) against the CPU reference, same rule and histogram:
    // every plane alone and mixed. The fixtures (0.1 MP) take the short paths (no median, guided
    // filter at full size), so each fixture also runs scaled to a 1600 px long edge, where the local
    // tone base has its median (2 px) and both guided filters run subsampled (resize down and up).
    const PLANE_SETTINGS = [
      ['shadows60_highlights-50', { light: { shadows: 60, highlights: -50 } }],
      ['clarity60', { effects: { clarity: 60 } }],
      ['texture-50_sharpen80', { effects: { texture: -50 }, detail: { sharpen: 80 } }],
      ['dehaze50', { effects: { dehaze: 50 } }],
      ['dehaze-40_wb', { color: { temp: 35, tint: -20 }, effects: { dehaze: -40 } }],
      ['all_planes_nr', { light: { shadows: 40, highlights: -30 }, effects: { clarity: -40, texture: 30, dehaze: 30 }, detail: { nrLuminance: 50, nrColor: 40 } }]
    ]
    const nrCompare = async (pg, label, settings = NR_SETTINGS, what = 'nr', edge = 0) => {
      const sets = fs.readdirSync(FIX).filter(d => fs.statSync(path.join(FIX, d)).isDirectory()).sort()
      for (const set of sets) {
        const r = await pg.evaluate(async ([src, settings, edge]) => {
          const i = new Image(); i.src = src; await i.decode()
          const s = edge ? edge / Math.max(i.width, i.height) : 1, w = Math.round(i.width * s), h = Math.round(i.height * s)
          const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, w, h)
          const px = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer)
          const gpu = DE.createDevelopEngine(document.createElement('canvas')), cpu = DE.createDevelopEngine(document.createElement('canvas'), { gpu: false })
          gpu.setPicture(px, w, h, 3); cpu.setPicture(px, w, h, 3)
          const out = []
          for (const [name, groups] of settings) {
            let d = DD.developDefault()
            for (const [gr, vals] of Object.entries(groups)) for (const [k, v] of Object.entries(vals)) d = DD.developSet(d, gr, k, v)
            gpu.render(d); const a = gpu.read(), ia = gpu.info(); cpu.render(d); const b = cpu.read(), ib = cpu.info()
            const hist = [0, 0, 0, 0, 0]
            for (let k = 0; k < a.length; k += 4) hist[Math.min(4, Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2])))]++
            out.push({ name, hist, n: w * h, size: w + 'x' + h, nr: ia.nr + '/' + ib.nr, planes: ia.planes + '/' + ib.planes })
          }
          gpu.dispose(); cpu.dispose()
          return out
        }, [png(`${set}/source.png`), settings, edge])
        const tag = what === 'nr' ? 'NR' : 'Planes'
        for (const x of r) await check(`${tag} on the GPU match${what === 'nr' ? 'es' : ''} the CPU reference (${label}, ${set}${edge ? '@' + edge : ''}/${x.name})`, async () => {
          report.push(`${what} gpu-vs-cpu ${label} ${set}@${x.size}/${x.name} [nr ${x.nr}, planes ${x.planes}]: |Δ| 0:${x.hist[0]} 1:${x.hist[1]} 2:${x.hist[2]} 3:${x.hist[3]} >3:${x.hist[4]} of ${x.n}`)
          assert.equal(x[what], 'gpu/cpu', `the GPU engine ran ${what} on the GPU, the reference on the CPU: ${JSON.stringify(x)}`)
          assert.ok((x.hist[0] + x.hist[1]) / x.n >= 0.999 && x.hist[3 + 1] === 0, `|Δ| histogram ${x.hist.join(',')}`)
        })
      }
    }
    const planesCompare = async (pg, label) => { await nrCompare(pg, label, PLANE_SETTINGS, 'planes'); await nrCompare(pg, label, PLANE_SETTINGS, 'planes', 1600) }
    await nrCompare(page, 'swiftshader')
    await planesCompare(page, 'swiftshader')
    const hw = await chromium.launch({ executablePath: process.env.CHROME_EXE, headless: true })
    try {
      const hp = await hw.newPage()
      await hp.setContent('<!doctype html><title>develop</title>')
      await hp.addScriptTag({ content: bundle }); await hp.addScriptTag({ content: docJs })
      report.push('nr gpu-vs-cpu machine renderer: ' + await hp.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) }))
      await nrCompare(hp, 'machine')
      await planesCompare(hp, 'machine')
    } finally { await hw.close() }
    // Without float render targets the engine runs NR on the CPU (the reference path) and draws
    // exactly what the CPU reference draws; with them a draft (a control being dragged) runs NR too.
    // The planes (local tone base, clarity, texture, dark) fall back the same way.
    await check('without EXT_color_buffer_float NR and the planes fall back to the CPU and equal the reference; a draft runs NR and the planes on the GPU', async () => {
      const r = await page.evaluate(() => {
        const w = 120, h = 80, px = new Uint8Array(w * h * 4)
        for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0, n = ((x * 7919 + y * 104729) % 23) - 11; px[i * 4] = Math.max(0, Math.min(255, 140 + n + (x > 60 ? 60 : 0))); px[i * 4 + 1] = Math.max(0, Math.min(255, 110 - n)); px[i * 4 + 2] = Math.max(0, Math.min(255, 90 + 2 * n)); px[i * 4 + 3] = 255 }
        let d = DD.developDefault(); d = DD.developSet(d, 'detail', 'nrLuminance', 70); d = DD.developSet(d, 'detail', 'nrColor', 60)
        for (const [g, k, v] of [['light', 'shadows', 50], ['effects', 'clarity', 40], ['effects', 'texture', 30], ['effects', 'dehaze', 30]]) d = DD.developSet(d, g, k, v)
        const d2 = DD.developSet(d, 'detail', 'nrLuminance', 90)
        const proto = WebGL2RenderingContext.prototype, orig = proto.getExtension
        proto.getExtension = function (n) { return n === 'EXT_color_buffer_float' ? null : orig.call(this, n) }
        let fb
        try { fb = DE.createDevelopEngine(document.createElement('canvas')) } finally { proto.getExtension = orig }
        const ref = DE.createDevelopEngine(document.createElement('canvas'), { gpu: false }), gpu = DE.createDevelopEngine(document.createElement('canvas'))
        for (const e of [fb, ref, gpu]) e.setPicture(px, w, h, 1)
        fb.render(d); const a = fb.read(), fbInfo = fb.info(); ref.render(d); const b = ref.read()
        let same = 0; for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++
        // A draft after a settled render: the CPU path skips NR (its old source), the GPU one is exact.
        gpu.render(d); gpu.render(d2, { draft: true }); const gd = gpu.read(), gInfo = gpu.info()
        const fresh = DE.createDevelopEngine(document.createElement('canvas')); fresh.setPicture(px, w, h, 1); fresh.render(d2); const gf = fresh.read()
        fb.render(d2, { draft: true }); const cd = fb.read()
        let gDiff = 0, cDiff = 0; for (let i = 0; i < gd.length; i++) { if (gd[i] !== gf[i]) gDiff++; if (cd[i] !== gf[i]) cDiff++ }
        for (const e of [fb, ref, gpu, fresh]) e.dispose()
        return { fbInfo, same, n: a.length, gInfo, gDiff, cDiff }
      })
      assert.deepEqual(r.fbInfo, { gpu: false, nr: 'cpu', planes: 'cpu' }, `fallback info ${JSON.stringify(r)}`)
      assert.equal(r.same, r.n, `the fallback draws the CPU reference bit for bit ${JSON.stringify(r)}`)
      assert.deepEqual(r.gInfo, { gpu: true, nr: 'gpu', planes: 'gpu' }, `GPU info ${JSON.stringify(r)}`)
      assert.equal(r.gDiff, 0, `a GPU draft with new NR (planes rebuilt from it) equals a fresh exact render ${JSON.stringify(r)}`)
      assert.ok(r.cDiff > 0, `the CPU draft still skips NR (so the case is not trivial) ${JSON.stringify(r)}`)
    })
    console.log(report.join('\n'))
  } finally { await browser.close(); fs.rmSync(work, { recursive: true, force: true }) }
})
