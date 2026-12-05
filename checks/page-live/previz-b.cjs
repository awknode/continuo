'use strict'
// Film Suite page-live section W22Pv (lane w22-pv: Previz polish to the approved board 6a/6b/6c and SCR-078 on the
// Sample film; run alone with --only W22Pv). The REAL script modules and the REAL planning rules behind the page
// (harness of planning-review.cjs), a real WebGL renderer. The script is the committed Sample film's (the judge's first
// minutes) plus the owner's acceptance shot lines. No fixed waits: every step waits for a drawn canvas, a DOM state
// or the stored document.
// 1 SCR-078: "A FERRYMAN (70s)" introduces FERRYMAN: Write marks FERRYMAN once (never "A FERRYMAN"), Board lists the
//   characters INES and FERRYMAN only, Previz figures from the script are INES and FERRYMAN only.
const fs = require('fs')
const path = require('path')
const { harness } = require('./planning-review.cjs')
const { theme } = require('../lib/frame-measure.cjs')

const ROOT = path.resolve(__dirname, '..', '..')
const SAMPLE = fs.readFileSync(path.join(ROOT, 'backend', 'film-suite', 'dashboard', 'samples', 'sample_film', 'script.fountain'), 'utf8').replace(/\r\n/g, '\n')
// Acceptance on Install 127: shot lines in every scene.
const SCRIPT = SAMPLE
  .replace('It always left at seven.\n', 'It always left at seven.\n\nWIDE ON THE PIER\n')
  .replace('It left at seven for forty years.\n', 'It left at seven for forty years.\n\nCLOSE ON THE FERRYMAN\n')
  .replace('suitcase in hand.\n', 'suitcase in hand.\n\nWIDE SHOT\n')
  .replace('The engine coughs, then holds.\n', 'The engine coughs, then holds.\n\nTWO SHOT\n')

module.exports = PL => async () => {
  const H = harness(PL, 'W22Pv')
  const { page, SS, until, frames, settled, at } = H
  const pushBefore = PL.pushEvents
  await H.start()
  const drawn = (sel, n = 1) => until(([s, n]) => { const c = document.querySelector(s); return Boolean(c && Number(c.dataset.drawn) >= n) }, [sel, n], 15000)
  try {
    const size = { tag: '1600', w: 1600, h: 1000, frame: null }
    const { shots, real } = await H.mount(size, { fountain: SCRIPT })
    // ---- 1 SCR-078 (Write, Board, Previz)
    const names = real.derived.characters.map(c => c.name).sort()
    await until(s => document.querySelectorAll(s + '.sp-intro').length > 0, SS)
    const marks = await page.evaluate(s => [...document.querySelectorAll(s + '.sp-intro')].map(e => ({ name: e.dataset.character, text: e.textContent })), SS)
    PL.step(JSON.stringify(names) === '["FERRYMAN","INES"]' && JSON.stringify(marks.map(m => m.name).sort()) === '["FERRYMAN","INES"]' && marks.every(m => m.text === m.name),
      `${at} 1 Write: the Sample film derives INES and FERRYMAN only; "A FERRYMAN (70s)" marks FERRYMAN, never "A FERRYMAN" ${JSON.stringify({ names, marks })}`)
    await PL.shot('w22-pv-1-write-1600-dark')
    await H.view('board')
    await H.openInspector()
    await until(s => document.querySelectorAll(s + '[data-testid="plan-element"][data-kind="character"]').length >= 1, SS)
    const els = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="plan-element"][data-kind="character"] .fpl-el-n')].map(e => e.textContent).sort(), SS)
    PL.step(JSON.stringify(els) === '["FERRYMAN","INES"]', `${at} 1 Board: the character elements are INES and FERRYMAN only ${JSON.stringify(els)}`)
    await PL.shot('w22-pv-1-board-1600-dark')
    // Previz: the scene's figures as blocking makes them (one per derived character, previz_1.py people).
    const scene = shots[0].scene
    await sampleSet(H, scene, real)
    await page.evaluate(() => window.__emit('media.changed', {}))
    await H.view('previz')
    await drawn(SS + '[data-testid="previz-canvas"]')
    await until(s => document.querySelectorAll(s + '[data-testid="previz-figure"]').length > 0, SS)
    const figs = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="previz-figure"] .fpl-el-n')].map(e => e.textContent).sort(), SS)
    PL.step(JSON.stringify(figs) === '["FERRYMAN","INES"]', `${at} 1 Previz: the figures blocked from the script are INES and FERRYMAN (one ferryman) ${JSON.stringify(figs)}`)
    await frames()
    await PL.shot('w22-pv-1-previz-1600-dark')
    await items2to7(PL, H, shots, scene)
  } finally {
    PL.pushEvents = pushBefore
    H.stop()
  }
}

// ---- items 2-7 on the Sample film's scene 1: 1.1 WIDE ON THE PIER (WS 24 mm Dolly in), 1.2 CLOSE ON THE FERRYMAN
// (CU 85 mm, the owner's acceptance shot), no stored camera (the page's default framing).
async function items2to7(PL, H, shots, scene) {
  const { page, SS, until, frames, settled, at } = H
  const s1 = shots.filter(s => s.scene === scene)
  const wide = s1.find(s => /PIER/.test(s.text)), close = s1.find(s => /FERRYMAN/.test(s.text))
  await H.plan('/projects/shot-plan/write', { expected_revision: (await H.doc()).revision, changes: [
    { shot: wide.id, details: { size: 'WS', move: 'dolly_in', lens: 24, dur: 4 } }, { shot: close.id, details: { size: 'CU', lens: 85, dur: 2.5 } }] })
  await page.evaluate(() => window.__emit('media.changed', {}))
  await until(s => [...document.querySelectorAll(s + '[data-testid="previz-cell"] .fpl-codes')].map(e => e.textContent.split(' ')[0]).join(',') === 'WS,CU', SS, 10000)
  const pick = async id => {
    const n0 = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'); return c ? Number(c.dataset.drawn) || 0 : 0 }, SS)
    await page.click(SS + `[data-testid="previz-cell"][data-shot="${id}"]`)
    await until(([s, id, n]) => { const v = document.querySelector(s + '[data-testid="previz-view"]'), c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]')
      return Boolean(v && v.dataset.shot === id && c && Number(c.dataset.drawn) > n && f && f.dataset.figures) }, [SS, id, n0], 15000)
    await until(([s, id]) => [...document.querySelectorAll(s + '[data-testid="previz-cell-canvas"]')].every(c => Number(c.dataset.drawn) >= 1), [SS, id], 15000)
    await frames()
  }
  const lumAt = (sel, pts) => page.evaluate(([s, pts]) => { const c = document.querySelector(s), g = c.getContext('2d'), r = c.getBoundingClientRect(), sx = c.width / r.width
    return pts.map(([x, y]) => { const d = g.getImageData(Math.round(x * sx) - 2, Math.round(y * sx) - 2, 5, 5).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return Math.round(t / (d.length / 4)) }) }, [sel, pts])
  const view = () => page.evaluate(s => { const f = document.querySelector(s + '[data-testid="previz-frame"]'), c = document.querySelector(s + '[data-testid="previz-canvas"]'); const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect()
    return { rect: { x: fr.left - cr.left, y: fr.top - cr.top, w: fr.width, h: fr.height }, figures: JSON.parse(f.dataset.figures) } }, SS)
  await pick(close.id)
  // ---- 3 framing on the page: the 85 mm CU reads as a close-up (head 1/2-2/3 of the frame height, chin above the bottom).
  const cu = await view(), fm = cu.figures.find(f => f.name === 'FERRYMAN')
  const share = fm ? (fm.head.y1 - fm.head.y0) / cu.rect.h : 0, chin = fm ? (fm.head.y1 - cu.rect.y) / cu.rect.h : 1
  PL.step(Boolean(fm && fm.front && share >= 0.55 && share <= 0.667 && chin <= 0.97 && fm.head.y0 >= cu.rect.y),
    `${at} 3: CLOSE ON THE FERRYMAN (CU 85 mm) is a close-up: head ${(share * 100).toFixed(0)} % of the frame height (0.55-2/3), chin at ${(chin * 100).toFixed(0)} % (above the bottom edge)`)
  // ---- 2 matte (board 6a, board.css .pb-pv-frame 0 0 0 9999px rgb(10 11 13 / .62-.68)): outside the 16:9 frame the
  // shown picture is at most 0.36 of the rendered one (clearly dimmed), inside untouched (>= 0.95); the screenshot's
  // luminance inside next to the frame edge is >= 2.5x the luminance just outside it.
  for (const mode of ['dark', 'light']) {
    await theme(page, mode); await settled(); await frames()
    const box = await page.locator(SS + '[data-testid="previz-canvas"]').boundingBox()
    const png = (await page.screenshot({ clip: box })).toString('base64')
    const m = await page.evaluate(async ([s, png]) => {
      const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]')
      const img = new Image(); await new Promise(r => { img.onload = r; img.src = 'data:image/png;base64,' + png })
      const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), W = Math.round(cr.width), Hh = Math.round(cr.height)
      const shown = document.createElement('canvas'); shown.width = W; shown.height = Hh; const gs = shown.getContext('2d'); gs.drawImage(img, 0, 0, W, Hh)
      const raw = document.createElement('canvas'); raw.width = W; raw.height = Hh; const gr = raw.getContext('2d'); gr.drawImage(c, 0, 0, W, Hh)
      const lum = (g, x, y, w, h) => { const d = g.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return t / (d.length / 4) }
      const r = { x: fr.left - cr.left, y: fr.top - cr.top, w: fr.width, h: fr.height }
      const outs = [[0, 0, W, r.y - 3], [0, r.y + r.h + 3, W, Hh - r.y - r.h - 3], [0, r.y, r.x - 3, r.h], [r.x + r.w + 3, r.y, W - r.x - r.w - 3, r.h]].filter(b => b[2] > 4 && b[3] > 4)
      const ratio = b => (lum(gs, ...b) + 1) / (lum(gr, ...b) + 1)
      // the edge pair: 12 px bands inside and outside the frame's bottom edge (the figure continues across it)
      const edge = (lum(gs, r.x + r.w * 0.3, r.y + r.h - 15, r.w * 0.4, 12) + 1) / (lum(gs, r.x + r.w * 0.3, r.y + r.h + 3, r.w * 0.4, 12) + 1)
      return { out: outs.map(ratio).map(v => Number(v.toFixed(2))), inside: Number(ratio([r.x + r.w * 0.1, r.y + r.h * 0.1, r.w * 0.8, r.h * 0.8]).toFixed(2)), edge: Number(edge.toFixed(2)) }
    }, [SS, png])
    PL.step(m.out.length >= 2 && m.out.every(v => v <= 0.36) && m.inside >= 0.95 && m.edge >= 2.5,
      `${at} 2 ${mode}: outside the frame clearly dimmed (shown/rendered ${m.out} <= 0.36), inside untouched (${m.inside}), across the bottom edge ${m.edge}x (>= 2.5) ${JSON.stringify(m)}`)
    await PL.shot(`w22-pv-2-matte-1600-${mode}`)
  }
  await theme(page, 'dark'); await settled(); await frames()
  // ---- 5 light (board 6a / pv3d.js: one shadow-casting key + fill): the CU shows form, the lit side of the head >= 25
  // brighter than its shadow side; in the WS each figure throws a cast shadow on the floor >= 18 darker than the floor
  // on its lit side.
  const hf = (await view()).figures.find(f => f.name === 'FERRYMAN')
  const hw = hf.head.x1 - hf.head.x0, hy = hf.head.y0 + (hf.head.y1 - hf.head.y0) * 0.3
  const [lit, dark] = await lumAt(SS + '[data-testid="previz-canvas"]', [[hf.head.x0 + hw * 0.2, hy], [hf.head.x1 - hw * 0.2, hy]])
  const form = Math.max(lit, dark) - Math.min(lit, dark)
  await pick(wide.id)
  const ws = await view()
  const casts = ws.figures.filter(f => f.cast && f.litFloor)
  const fl = casts.length ? await lumAt(SS + '[data-testid="previz-canvas"]', casts.flatMap(f => [[f.cast.x, f.cast.y], [f.litFloor.x, f.litFloor.y]])) : []
  const pairs = casts.map((f, i) => ({ name: f.name, cast: fl[2 * i], lit: fl[2 * i + 1] }))
  PL.step(form >= 40 && pairs.length === 2 && pairs.every(p => p.cast <= p.lit - 18 && p.cast >= 12) /* a shadow with detail, never crushed black */,
    `${at} 5: the key shapes the CU head (sides ${lit} / ${dark}, Δ ${form} >= 40) and casts a floor shadow beside each figure in the WS (>= 18 darker than the lit floor, >= 12: not crushed) ${JSON.stringify(pairs)}`)
  await PL.shot('w22-pv-5-light-ws-1600-dark')
  // ---- 7 strip: each cell shows the shot's 16:9 frame (the frame crop of the view), not the whole viewport.
  const s7 = await page.evaluate(([s, id]) => {
    const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'), cell = document.querySelector(s + `[data-testid="previz-cell"][data-shot="${id}"] [data-testid="previz-cell-canvas"]`)
    const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), sx = c.width / cr.width, cb = cell.getBoundingClientRect()
    const small = (src, x, y, w, h) => { const a = document.createElement('canvas'); a.width = 48; a.height = 27; a.getContext('2d').drawImage(src, x, y, w, h, 0, 0, 48, 27); return a.getContext('2d').getImageData(0, 0, 48, 27).data }
    const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return d / (a.length / 4) / 3 }
    const cellPx = small(cell, 0, 0, cell.width, cell.height)
    const frameD = diff(cellPx, small(c, (fr.left - cr.left) * sx, (fr.top - cr.top) * sx, fr.width * sx, fr.height * sx)), wholeD = diff(cellPx, small(c, 0, 0, c.width, c.height))
    return { frameD: Number(frameD.toFixed(1)), wholeD: Number(wholeD.toFixed(1)), aspect: Number((cb.width / cb.height).toFixed(3)), canvasAspect: Number((cell.width / cell.height).toFixed(3)) }
  }, [SS, wide.id])
  PL.step(s7.frameD < 6 && s7.wholeD > s7.frameD + 4 && Math.abs(s7.aspect - 16 / 9) < 0.02 && Math.abs(s7.canvasAspect - 16 / 9) < 0.02,
    `${at} 7: the 1.1 cell is the frame (|Δ| to the frame crop ${s7.frameD} < 6, to the whole viewport ${s7.wholeD}), 16:9 shown and drawn ${JSON.stringify(s7)}`)
  // Changed by owner merge W-22: the Sample film now seeds its own previz cameras (BCK-214, w22-dlv), so the scene
  // holds 5, not 2; every camera is still checked one by one.
  // ---- 4 Plan at the inspector (board 6a Plan / pv3d.js topInto: 11 px labels): no camera, aim handle or camera number
  // on a figure mark; camera numbers and figure initials >= 11 px as shown; every camera with a frustum (area > 40 px²);
  // every mark and label inside the Plan.
  await pick(close.id)
  await H.openInspector()
  await until(s => document.querySelectorAll(s + '[data-testid="previz-plan-camera"]').length >= 2 && document.querySelectorAll(s + '[data-testid="previz-plan-figure"]').length === 2, SS, 10000)
  await frames()
  const plan = await page.evaluate(s => {
    const top = document.querySelector(s + '[data-testid="previz-top"]'), tb = top.getBoundingClientRect()
    const R = e => { const b = e.getBoundingClientRect(); return { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom } }
    const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
    const px = t => t.getScreenCTM().a * parseFloat(getComputedStyle(t).fontSize)
    const dots = [...document.querySelectorAll(s + '[data-testid="previz-plan-figure"] circle')].map(R)
    const ini = [...document.querySelectorAll(s + '[data-testid="previz-plan-figure"] text')].map(t => ({ t: t.textContent, px: Number(px(t).toFixed(1)) }))
    const cams = [...document.querySelectorAll(s + '[data-testid="previz-plan-camera"]')].map(g => { const p = g.querySelector('polygon').getAttribute('points').split(' ').map(q => q.split(',').map(Number)); const area = Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2 * Math.pow(g.getScreenCTM().a, 2)
      const m = g.getScreenCTM(), sp = p.map(([x, y]) => [m.a * x + m.e, m.d * y + m.f])
      const inTri = (x, y) => { const s = (a, b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); const d1 = s(sp[0], sp[1]), d2 = s(sp[1], sp[2]), d3 = s(sp[2], sp[0]); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) }
      const covers = [...document.querySelectorAll(s + '[data-testid="previz-plan-figure"] circle')].some(c => { const b = c.getBoundingClientRect(); return inTri(b.left + b.width / 2, b.top + b.height / 2) || inTri(b.left + b.width / 2, b.bottom) })
      const n = g.querySelector('text'); return { num: n.textContent, px: Number(px(n).toFixed(1)), area: Math.round(area), label: R(n), poly: R(g.querySelector('polygon')), covers, body: Boolean(g.querySelector('rect')) || g.classList.contains('is-on') } })
    const handles = [...top.querySelectorAll('[data-testid="previz-top-camera"],[data-testid="previz-top-target"]')].map(e => ({ id: e.dataset.testid, r: R(e) }))
    const onFig = [...handles.map(h => ({ what: h.id, r: h.r })), ...cams.map(c => ({ what: 'number ' + c.num, r: c.label }))].filter(h => dots.some(d => hit(h.r, d))).map(h => h.what)
    const all = [...dots, ...cams.flatMap(c => [c.label, c.poly]), ...handles.map(h => h.r)]
    // inside the drawn floor area (the svg's data-floor, viewBox units -> px), not only inside the Plan's box
    const svg = top.querySelector('svg'), fl = svg && svg.dataset.floor ? JSON.parse(svg.dataset.floor) : null, sc = svg ? svg.getBoundingClientRect().width / 256 : 1, sr = svg ? svg.getBoundingClientRect() : tb
    const fb = fl ? { x0: sr.left + fl.x0 * sc, y0: sr.top + fl.y0 * sc, x1: sr.left + fl.x1 * sc, y1: sr.top + fl.y1 * sc } : { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }
    const outside = all.filter(b => b.x0 < Math.max(tb.left, fb.x0) - 0.5 || b.x1 > Math.min(tb.right, fb.x1) + 0.5 || b.y0 < Math.max(tb.top, fb.y0) - 0.5 || b.y1 > Math.min(tb.bottom, fb.y1) + 0.5).length
    return { width: Math.round(tb.width), ini, cams: cams.map(c => ({ num: c.num, px: c.px, area: c.area, covers: c.covers, body: c.body })), onFig, outside, floor: Boolean(fl), out: all.filter(b => b.x0 < Math.max(tb.left, fb.x0) - 0.5 || b.x1 > Math.min(tb.right, fb.x1) + 0.5 || b.y0 < Math.max(tb.top, fb.y0) - 0.5 || b.y1 > Math.min(tb.bottom, fb.y1) + 0.5).map(b => [b.x0 - tb.left, b.y0 - tb.top, b.x1 - tb.left, b.y1 - tb.top].map(Math.round)), fb: [fb.x0 - tb.left, fb.y0 - tb.top, fb.x1 - tb.left, fb.y1 - tb.top].map(Math.round) }
  }, SS)
  PL.step(plan.onFig.length === 0 && plan.ini.length === 2 && plan.ini.every(i => i.px >= 11) && plan.cams.length >= 2 && plan.cams.every(c => c.px >= 11 && c.area > 40 && !c.covers && c.body) && plan.floor && plan.outside === 0,
    `${at} 4: Plan (${plan.width} px): nothing on a figure mark (${plan.onFig}), initials and camera numbers >= 11 px, every camera with a body and a frustum that covers no figure, all marks inside the floor area ${JSON.stringify(plan)}`)
  await PL.shot('w22-pv-4-plan-1600-dark')
  // ---- 6 inspector: figure names never break mid-word (one line; a cut name ends in an ellipsis and carries a tooltip).
  const names = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="previz-figure"] .fpl-el-n')].map(e => { const cs = getComputedStyle(e), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4
    const cut = e.scrollWidth > e.clientWidth + 1; return { t: e.textContent, lines: Math.round(e.getBoundingClientRect().height / lh), cut, ell: cs.textOverflow, tip: e.title || (e.closest('[title]') || {}).title || '' } }), SS)
  const insW = await page.evaluate(s => Math.round(document.querySelector(s + '[data-testid="script-inspector"]').getBoundingClientRect().width), SS)
  PL.step(names.length === 2 && names.every(n => n.lines === 1 && (!n.cut || (n.ell === 'ellipsis' && n.tip === n.t))),
    `${at} 6: figure names at the ${insW} px inspector stay on one line (cut = ellipsis + tooltip) ${JSON.stringify(names)}`)
  await PL.shot('w22-pv-6-inspector-1600-dark')
  // ---- SCR-083 (review codex3 F6): the figure controls change the figure for the shot on view (its override), never
  // the scene's figure behind the other shots; SCR-080: a camera write carries the shot plan's revision.
  const fid = await page.evaluate(s => document.querySelector(s + '[data-testid="previz-figure"]').dataset.id, SS)
  const n0 = await page.evaluate(() => window.__w20b.calls.length)
  await page.selectOption(SS + `[data-testid="previz-figure"][data-id="${fid}"] [data-testid="previz-figure-pose"]`, 'sit')
  const sent = await until(([n, id]) => window.__w20b.calls.slice(n).some(c => c.url === '/projects/previz/figure' && c.body.figure.id === id && c.body.figure.pose === 'sit'), [n0, fid])
  const call = await page.evaluate(([n, id]) => window.__w20b.calls.slice(n).find(c => c.url === '/projects/previz/figure' && c.body.figure.id === id), [n0, fid])
  const pvDoc = await H.raw('GET', '/previz')
  const sc = pvDoc.scenes[scene], fig = sc.figures.find(f => f.id === fid), ov = ((sc.overrides || {})[close.id] || {})[fid] || {}
  PL.step(sent && call && call.body.shot === close.id && fig.pose === 'stand' && ov.pose === 'sit',
    `${at} SCR-083: Pose Sit on shot ${close.number} writes that shot's override (shot ${call && call.body.shot}), the scene's figure stays ${fig.pose}, override ${JSON.stringify(ov)}`)
  const h0 = await page.evaluate(() => window.__w20b.calls.length)
  await page.fill(SS + '[data-testid="previz-height"] input', '1.4'); await page.press(SS + '[data-testid="previz-height"] input', 'Enter')
  const camSent = await until(n => window.__w20b.calls.slice(n).some(c => c.url === '/projects/previz/camera'), h0)
  const camCall = await page.evaluate(n => window.__w20b.calls.slice(n).find(c => c.url === '/projects/previz/camera'), h0)
  const planRev = (await H.doc()).revision
  PL.step(camSent && camCall && Number.isInteger(camCall.body.expected_revision) && (await H.doc()).shots[close.id].camera && Math.abs((await H.doc()).shots[close.id].camera.start.pos[1] - 1.4) < 1e-6,
    `${at} SCR-080: the Height edit sends the shot plan revision (${camCall && camCall.body.expected_revision}) and is stored (plan revision ${planRev})`)
}

// The set blocking gives scene 1 (previz.block): back wall, one standing figure per derived character, spread across.
async function sampleSet(H, scene, real) {
  const people = (real.derived.characters || []).filter(c => c.scenes.includes(scene)).map(c => c.name)
  const n = people.length, span = Math.min(3, 1.2 * (n - 1))
  const figures = people.map((name, i) => ({ id: 'fig-' + String(i + 1).padStart(8, '0'), name, element: null, version: null, pos: [n === 1 ? 0 : -span / 2 + span * i / (n - 1), n === 1 ? 0 : -0.3 * Math.abs(-span / 2 + span * i / (n - 1))], yaw: 0, pose: 'stand' }))
  const set = { floor: { w: 8, d: 8 }, overrides: {}, kept: {}, boxes: [{ id: 'bx-0000000a', name: 'Back wall', pos: [0, 1.4, -3], size: [8, 2.8, 0.15], yaw: 0 }], figures }
  return H.raw('POST', '/reset', { derived: real.derived, references: [], previz: { schema: 'studio.previz/1', revision: 0, scenes: { [scene]: set }, proposals: [] } })
}
