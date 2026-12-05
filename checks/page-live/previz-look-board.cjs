'use strict'
// Film Suite page-live section W23Pvlook (lane w23-pvlook, VID-049: the Previz picture to the approved board 6a; run
// alone with --only W23Pvlook). Study: a design study. The REAL script modules, the REAL planning
// rules (harness of planning-review.cjs) and a real WebGL renderer on the committed Sample film (EXT. HARBOUR - DUSK) with the
// owner's acceptance shot lines; 1.2 = CLOSE ON THE FERRYMAN, CU 85 mm. No fixed waits: every step waits for a drawn
// canvas, a DOM state or the stored document.
//  1 light (a): the CU head has a lit and a shadow side (lit >= 1.6x shadow, Δ >= 40), the dusk key is warm (R-B >= 15),
//    the frame reports the rig ext-dusk; Light Night in the Set section is stored and redraws ext-night (darker sky).
//  2 matte (b): shown outside the frame <= 0.15 of the shown inside (dark and light), outside flat; Matte 50 % is stored
//    and lets more of the set through; back to the default 92 %.
//  3 mannequin (c): every figure in the view has the 17 named parts (head, nose, neck, chest, pelvis, arms, hands, legs,
//    feet); Pose Walk on 1.2 is stored as that shot's override and drawn with every part.
//  4 framing (d): the FERRYMAN CU keeps headroom (7-16 % of the frame height) and is still a close-up (head 50-67 %).
//  5 tags (e): every name tag is >= 11 px, clear of the frame line (fully inside with >= 8 px or fully outside), off
//    the head and, on a close size, out of the headroom; (f) the camera Height reads "1.57 m" (unit after the value) and the frame leaves no dead band above
//    the shot strip (<= 24 px).
//  6 Keep frame: the kept PNG is the view's frame (mean |Δ| < 6 per channel at 64 x 36).
//  7 496 light: the matte and tag rules hold in the narrow pane.
const fs = require('fs')
const path = require('path')
const { harness } = require('./planning-review.cjs')
const { theme, setSize } = require('../lib/frame-measure.cjs')

const ROOT = path.resolve(__dirname, '..', '..')
const SAMPLE = fs.readFileSync(path.join(ROOT, 'backend', 'film-suite', 'dashboard', 'samples', 'sample_film', 'script.fountain'), 'utf8').replace(/\r\n/g, '\n')
const SCRIPT = SAMPLE
  .replace('It always left at seven.\n', 'It always left at seven.\n\nWIDE ON THE PIER\n')
  .replace('It left at seven for forty years.\n', 'It left at seven for forty years.\n\nCLOSE ON THE FERRYMAN\n')
const PARTS = ['head', 'nose', 'neck', 'chest', 'pelvis', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR']

module.exports = PL => async () => {
  const H = harness(PL, 'W23Pvlook')
  const { page, SS, until, frames, settled, at } = H
  const pushBefore = PL.pushEvents
  await H.start()
  try {
    const { shots, real } = await H.mount({ tag: '1600', w: 1600, h: 1000, frame: null }, { fountain: SCRIPT })
    const scene = shots[0].scene
    const s1 = shots.filter(s => s.scene === scene)
    const wide = s1.find(s => /PIER/.test(s.text)), close = s1.find(s => /FERRYMAN/.test(s.text))
    await sampleSet(H, scene, real)
    await H.plan('/projects/shot-plan/write', { expected_revision: (await H.doc()).revision, changes: [
      { shot: wide.id, details: { size: 'WS', lens: 24, dur: 4 } }, { shot: close.id, details: { size: 'CU', lens: 85, dur: 2.5 } }] })
    await page.evaluate(() => window.__emit('media.changed', {}))
    await H.view('previz')
    await until(s => [...document.querySelectorAll(s + '[data-testid="previz-cell"] .fpl-codes')].map(e => e.textContent.split(' ')[0]).join(',') === 'WS,CU', SS, 15000)
    const drawnCount = () => page.evaluate(s => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'); return c ? Number(c.dataset.drawn) || 0 : 0 }, SS)
    const redrawn = n0 => until(([s, n]) => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'); return Boolean(c && Number(c.dataset.drawn) > n && f && f.dataset.figures) }, [SS, n0], 15000)
    const pick = async id => {
      const n0 = await drawnCount()
      await page.click(SS + `[data-testid="previz-cell"][data-shot="${id}"]`)
      await until(([s, id, n]) => { const v = document.querySelector(s + '[data-testid="previz-view"]'), c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]')
        return Boolean(v && v.dataset.shot === id && c && Number(c.dataset.drawn) > n && f && f.dataset.figures) }, [SS, id, n0], 15000)
      await frames()
    }
    const view = () => page.evaluate(s => { const f = document.querySelector(s + '[data-testid="previz-frame"]'), c = document.querySelector(s + '[data-testid="previz-canvas"]'); const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect()
      return { rect: { x: fr.left - cr.left, y: fr.top - cr.top, w: fr.width, h: fr.height }, light: f.dataset.light || null, matte: f.dataset.matte || null, figures: JSON.parse(f.dataset.figures) } }, SS)
    const rgbAt = pts => page.evaluate(([s, pts]) => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'), g = c.getContext('2d'), r = c.getBoundingClientRect(), sx = c.width / r.width
      return pts.map(([x, y]) => { const d = g.getImageData(Math.round(x * sx) - 2, Math.round(y * sx) - 2, 5, 5).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2] } return o.map(v => Math.round(v / (d.length / 4))) }) }, [SS, pts])
    const L = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    // the shown pixels (a screenshot of the stage, matte and tags included) inside vs outside the frame
    const matteRead = async () => {
      const box = await page.locator(SS + '[data-testid="previz-canvas"]').boundingBox()
      const png = (await page.screenshot({ clip: box })).toString('base64')
      return page.evaluate(async ([s, png]) => {
        const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]')
        const img = new Image(); await new Promise(r => { img.onload = r; img.src = 'data:image/png;base64,' + png })
        const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), W = Math.round(cr.width), Hh = Math.round(cr.height)
        const shown = document.createElement('canvas'); shown.width = W; shown.height = Hh; const g = shown.getContext('2d'); g.drawImage(img, 0, 0, W, Hh)
        const stats = (x, y, w, h) => { const d = g.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data; let t = 0, t2 = 0, k = d.length / 4; for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; t += l; t2 += l * l } const m = t / k; return { m, sd: Math.sqrt(Math.max(0, t2 / k - m * m)) } }
        const r = { x: fr.left - cr.left, y: fr.top - cr.top, w: fr.width, h: fr.height }
        const outs = [[0, 0, W, r.y - 3], [0, r.y + r.h + 3, W, Hh - r.y - r.h - 3], [0, r.y, r.x - 3, r.h], [r.x + r.w + 3, r.y, W - r.x - r.w - 3, r.h]].filter(b => b[2] > 3 && b[3] > 3)
        const tagBoxes = [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(t => t.getBoundingClientRect())
        const inside = stats(r.x + 4, r.y + 4, r.w - 8, r.h - 8)
        const o = outs.filter(b => !tagBoxes.some(t => t.left - cr.left < b[0] + b[2] && t.right - cr.left > b[0] && t.top - cr.top < b[1] + b[3] && t.bottom - cr.top > b[1])).map(b => stats(...b))
        return { inside: Number(inside.m.toFixed(1)), out: o.map(x => Number(x.m.toFixed(1))), sd: o.map(x => Number(x.sd.toFixed(1))), ratio: Number((Math.max(...o.map(x => x.m)) / Math.max(1, inside.m)).toFixed(3)) }
      }, [SS, png])
    }
    const tagsRead = () => page.evaluate(s => {
      const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'), cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), figs = JSON.parse(f.dataset.figures)
      return [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(t => { const b = t.getBoundingClientRect(), fig = figs.find(x => x.id === t.dataset.id), hd = fig.head
        const inside = b.left >= fr.left + 8 && b.right <= fr.right - 8 && b.top >= fr.top + 8 && b.bottom <= fr.bottom - 8
        const outside = b.bottom <= fr.top - 1 || b.top >= fr.bottom + 1 || b.right <= fr.left - 1 || b.left >= fr.right + 1
        const onHead = b.left - cr.left < hd.x1 && b.right - cr.left > hd.x0 && b.top - cr.top < hd.y1 && b.bottom - cr.top > hd.y0
        // a close size (head over a quarter of the frame): the tag stays out of the headroom above the head
        const close = (hd.y1 - hd.y0) > fr.height * 0.25
        const inHeadroom = close && b.left - cr.left < hd.x1 && b.right - cr.left > hd.x0 && b.bottom - cr.top > fr.top - cr.top && b.top - cr.top < hd.y0
        return { name: t.textContent, place: t.dataset.place || null, fs: parseFloat(getComputedStyle(t).fontSize), inside, outside, onHead: onHead || inHeadroom, top: Math.round(b.top - fr.top) } })
    }, SS)

    await pick(close.id)
    // ---- 4 framing (d)
    let v = await view()
    const fm = v.figures.find(f => f.name === 'FERRYMAN')
    const headroom = fm ? (fm.head.y0 - v.rect.y) / v.rect.h : -1, share = fm ? (fm.head.y1 - fm.head.y0) / v.rect.h : 0
    PL.step(Boolean(fm && fm.front) && headroom >= 0.07 && headroom <= 0.16 && share >= 0.5 && share <= 0.667,
      `${at} 4 (d): CLOSE ON THE FERRYMAN (CU 85 mm) keeps headroom ${(headroom * 100).toFixed(1)} % of the frame height (7-16 %; base 5.9 %), head ${(share * 100).toFixed(0)} % (50-67 %)`)
    // ---- w23-pvlook2 5: a neutral mannequin face (maintainer review; board 6a): the nose
    // stands out at most 0.3 of the head width, the brow at most 0.15 high (first pass 0.39 / 0.18; base had no face)
    {
      const face = await page.evaluate(s => JSON.parse(document.querySelector(s + '[data-testid="previz-frame"]').dataset.face || 'null'), SS)
      PL.step(Boolean(face) && face.nose > 0.12 && face.nose <= 0.3 && face.brow <= 0.15, `${at} pvlook2 5 face: nose ${face && face.nose} of the head width (0.12-0.3: small but it still points), brow ${face && face.brow} (<= 0.15)`)
    }
    // ---- 1 light (a)
    // (w23-pvlook2: the figures now turn toward each other, so the head's key and shadow sides are read along a line across
    // the head at mid height, 15 % in from each edge: its brightest and darkest samples. Changed by w23-pvlook2 (same bounds).)
    const headLine = fm ? Array.from({ length: 15 }, (_, i) => [fm.head.x0 + (fm.head.x1 - fm.head.x0) * (0.15 + 0.7 * i / 14), (fm.head.y0 + fm.head.y1) / 2]) : []
    const headPx = headLine.length ? await rgbAt(headLine) : []
    const byL = headPx.map((c, i) => ({ c, i })).sort((a, b) => L(a.c) - L(b.c))
    const [lit, shade] = byL.length ? [byL[byL.length - 1].c, byL[0].c] : [[0, 0, 0], [0, 0, 0]]
    const litPt = byL.length ? headLine[byL[byL.length - 1].i] : null
    const lL = L(lit), lS = L(shade)
    PL.step(v.light === 'ext-dusk' && lL >= 1.6 * lS && lL - lS >= 40 && lit[0] - lit[2] >= 15,
      `${at} 1 (a) EXT. HARBOUR - DUSK: rig ${v.light}; the CU head's key side ${Math.round(lL)} vs shadow side ${Math.round(lS)} (>= 1.6x, Δ >= 40), the key warm (R-B ${lit[0] - lit[2]} >= 15) ${JSON.stringify({ lit, shade })}`)
    await PL.shot('w23-pvlook-cu-1600-dark')
    // ---- w23-pvlook2 2: figure/ground separation and a rim (maintainer review): the lit side of the head vs the wall beside it ΔL >= 25; the shadow side's silhouette edge brighter than
    // the shadow side's inside (a rim from the opposite side)
    {
      const hd = fm.head, hy = (hd.y0 + hd.y1) / 2, litLeft = Boolean(litPt) && litPt[0] < (hd.x0 + hd.x1) / 2
      const wallX = litLeft ? hd.x0 - 40 : hd.x1 + 40
      const [wallC] = await rgbAt([[wallX, hy]])
      // the rim: the brightest of the outermost samples on the head's shadow side (its silhouette edge) vs the shadow core
      const edgeMax = Math.max(...(await rgbAt([0.02, 0.05, 0.08, 0.11].map(k => [litLeft ? hd.x1 - (hd.x1 - hd.x0) * k : hd.x0 + (hd.x1 - hd.x0) * k, hy]))).map(L))
      PL.step(L(lit) - L(wallC) >= 25 && edgeMax >= L(shade) + 20,
        `${at} pvlook2 2 separation: head lit side ${Math.round(L(lit))} vs the wall beside it ${Math.round(L(wallC))} (ΔL >= 25); rim on the shadow-side edge ${Math.round(edgeMax)} vs the shadow side ${Math.round(L(shade))} (>= +20) ${JSON.stringify({ wallC })}`)
    }
    // ---- 3 mannequin (c)
    const partsOk = figs => figs.length >= 1 && figs.every(f => PARTS.every(p => (f.parts || []).includes(p)))
    PL.step(partsOk(v.figures), `${at} 3 (c): every figure in the view is the articulated mannequin (${PARTS.length} parts) ${JSON.stringify(v.figures.map(f => ({ name: f.name, parts: (f.parts || []).length })))}`)
    // ---- 2 matte (b), dark and light
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await settled(); await frames()
      const m = await matteRead()
      PL.step(m.out.length >= 2 && m.ratio <= 0.15 && m.sd.every(x => x <= 8) && m.inside >= 30,
        `${at} 2 (b) ${mode}: outside the frame ${m.out} <= 0.15 x inside ${m.inside} (ratio ${m.ratio}; base ~0.3), outside flat (σ ${m.sd} <= 8)`)
      await PL.shot(`w23-pvlook-matte-1600-${mode}`)
    }
    await theme(page, 'dark'); await settled(); await frames()
    // ---- 5 tags (e) and text (f)
    const tags = await tagsRead()
    PL.step(tags.length >= 1 && tags.every(t => t.fs >= 11 && (t.inside || t.outside) && !t.onHead),
      `${at} 5 (e): name tags >= 11 px, clear of the frame line (inside >= 8 px or outside), off the head and its close-up headroom ${JSON.stringify(tags)}`)
    await H.openInspector()
    await until(s => Boolean(document.querySelector(s + '[data-testid="previz-height"] input')), SS)
    const txt = await page.evaluate(s => {
      const h = document.querySelector(s + '[data-testid="previz-height"]'), inp = h.querySelector('input'), pre = h.querySelector('.fw-num-pre')
      const f = document.querySelector(s + '[data-testid="previz-frame"]').getBoundingClientRect(), strip = document.querySelector(s + '[data-testid="previz-strip"]').getBoundingClientRect()
      return { value: inp.value, unit: pre ? pre.textContent : '', unitAfter: Boolean(pre) && pre.getBoundingClientRect().left >= inp.getBoundingClientRect().right - 1, gap: Math.round(strip.top - f.bottom) }
    }, SS)
    const mt = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="previz-matte"]'), i = m.querySelector('input'); return { value: i.value, invalid: i.getAttribute('aria-invalid') === 'true', clipped: i.scrollWidth > i.clientWidth + 1, hClipped: (x => x.scrollWidth > x.clientWidth + 1)(document.querySelector(s + '[data-testid="previz-height"] input')) } }, SS)
    txt.matte = mt
    PL.step(/^\d+(\.\d+)?$/.test(txt.value) && txt.unit === 'm' && txt.unitAfter && txt.gap >= 0 && txt.gap <= 24 && mt.value === '95' && !mt.invalid && !mt.clipped && !mt.hClipped,
      `${at} 5 (f): Height reads "${txt.value} ${txt.unit}" (the unit after the value; base "m 1.57"), the frame sits ${txt.gap} px above the strip (<= 24, no dead band); Matte reads ${mt.value} % (valid, nothing clipped) ${JSON.stringify(txt)}`)
    // ---- 1 Light Night (the artist's setting, stored like Hermes' continuo_previz_write {light})
    const bg0 = (await rgbAt([[v.rect.x + 10, v.rect.y + 10]]))[0]
    let n0 = await drawnCount()
    await page.selectOption(SS + '[data-testid="previz-light"]', 'night')
    await redrawn(n0)
    await until(s => (document.querySelector(s + '[data-testid="previz-frame"]') || {}).dataset.light === 'ext-night', SS, 10000)
    await frames()
    v = await view()
    const pv1 = await H.raw('GET', '/previz')
    const bg1 = (await rgbAt([[v.rect.x + 10, v.rect.y + 10]]))[0]
    PL.step(v.light === 'ext-night' && pv1.scenes[scene].light === 'night' && L(bg1) < L(bg0),
      `${at} 1 (a): Light Night is stored (${pv1.scenes[scene].light}) and redraws the rig ${v.light}; the sky darkens ${Math.round(L(bg0))} -> ${Math.round(L(bg1))}`)
    await PL.shot('w23-pvlook-night-1600-dark')
    n0 = await drawnCount()
    await page.selectOption(SS + '[data-testid="previz-light"]', 'auto')
    await until(s => (document.querySelector(s + '[data-testid="previz-frame"]') || {}).dataset.light === 'ext-dusk', SS, 10000)
    // ---- 2 Matte 50 % (the artist's opacity, Blender's slider)
    const m92 = await matteRead()
    await page.fill(SS + '[data-testid="previz-matte"] input', '50'); await page.press(SS + '[data-testid="previz-matte"] input', 'Enter')
    await until(s => (document.querySelector(s + '[data-testid="previz-frame"]') || {}).dataset.matte === '0.5', SS, 10000)
    await frames()
    const m50 = await matteRead(), pv2 = await H.raw('GET', '/previz')
    PL.step(pv2.scenes[scene].matte === 0.5 && m50.ratio > m92.ratio + 0.1,
      `${at} 2 (b): Matte 50 % is stored (${pv2.scenes[scene].matte}) and lets the set through (outside/inside ${m92.ratio} -> ${m50.ratio})`)
    await page.fill(SS + '[data-testid="previz-matte"] input', '95'); await page.press(SS + '[data-testid="previz-matte"] input', 'Enter')
    await until(s => (document.querySelector(s + '[data-testid="previz-frame"]') || {}).dataset.matte === '0.95', SS, 10000)
    // ---- 3 Pose Walk on 1.2 (that shot's override), drawn with every part
    const fid = fm.id
    n0 = await drawnCount()
    await page.selectOption(SS + `[data-testid="previz-figure"][data-id="${fid}"] [data-testid="previz-figure-pose"]`, 'walk')
    await until(([s, id]) => { const sel = document.querySelector(s + `[data-testid="previz-figure"][data-id="${id}"] [data-testid="previz-figure-pose"]`); return Boolean(sel && sel.value === 'walk') }, [SS, fid], 10000)
    await redrawn(n0); await frames()
    const pv3 = await H.raw('GET', '/previz'), ov = ((pv3.scenes[scene].overrides || {})[close.id] || {})[fid] || {}
    v = await view()
    PL.step(ov.pose === 'walk' && pv3.scenes[scene].figures.find(f => f.id === fid).pose === 'stand' && partsOk(v.figures),
      `${at} 3 (c): Pose Walk on ${close.number} is that shot's override (${ov.pose}; the scene's figure stays stand) and is drawn with every part`)
    await PL.shot('w23-pvlook-walk-1600-dark')
    await page.selectOption(SS + `[data-testid="previz-figure"][data-id="${fid}"] [data-testid="previz-figure-pose"]`, 'stand')
    await until(([s, id]) => { const sel = document.querySelector(s + `[data-testid="previz-figure"][data-id="${id}"] [data-testid="previz-figure-pose"]`); return Boolean(sel && sel.value === 'stand') }, [SS, fid], 10000)
    // ---- WS: the wide shot reads too (ground plane, both figures articulated, tags clear)
    await pick(wide.id)
    v = await view()
    const wtags = await tagsRead()
    PL.step(partsOk(v.figures) && v.figures.length === 2 && wtags.length === 2 && wtags.every(t => t.fs >= 11 && (t.inside || t.outside) && !t.onHead),
      `${at} 3/5 WS: both figures articulated, two tags clear of the frame line ${JSON.stringify(wtags)}`)
    await PL.shot('w23-pvlook-ws-1600-dark')
    // ---- w23-pvlook2 4: no two clones: each figure wears its band, nearer in hue to its own Plan tone than to the other's
    {
      const tones = await page.evaluate(s => Object.fromEntries([...document.querySelectorAll(s + '[data-testid="previz-plan-figure"]')].map(g => [g.dataset.id, g.dataset.tone])), SS)
      const hex = h => [1, 3, 5].map(i => parseInt(String(h || '#000000').slice(i, i + 2), 16))
      const hue = c => { const [r, g, b] = c.map(x => x / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; if (!d) return 0; const h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360 }
      const dh = (a, b) => Math.abs(((a - b + 540) % 360) - 180)
      const bands = []
      for (const f of v.figures) { const [c0] = f.band ? await rgbAt([[f.band.x, f.band.y]]) : [[0, 0, 0]]; bands.push({ name: f.name, rgb: c0, tone: tones[f.id] }) }
      const own = bands.map((b, i) => dh(hue(b.rgb), hue(hex(b.tone))) < dh(hue(b.rgb), hue(hex(bands[1 - i] && bands[1 - i].tone))))
      PL.step(bands.length === 2 && bands[0].tone && bands[1].tone && bands[0].tone !== bands[1].tone && own.every(Boolean),
        `${at} pvlook2 4 identity: each figure's band reads in its own Plan tone ${JSON.stringify(bands)}`)
    }
    // ---- w23-pvlook2 1: the key casts each figure onto the back wall (board 6a: a hard cast shadow, falloff across the
    // wall) and the figures stand on a contact shadow
    {
      // (a cast point hidden behind a figure in front of the wall is not the wall: those figures are left out)
      const onBody = q => v.figures.some(o => q.x >= o.body.x0 - 6 && q.x <= o.body.x1 + 6 && q.y >= o.body.y0 && q.y <= o.body.y1)
      const cast = v.figures.filter(f => f.wallCast && f.wallLit && !onBody(f.wallCast) && !onBody(f.wallLit))
      const rows = []
      for (const f of cast) { const [sc, lw] = await rgbAt([[f.wallCast.x, f.wallCast.y], [f.wallLit.x, f.wallLit.y]]); rows.push({ name: f.name, shadow: Math.round(L(sc)), lit: Math.round(L(lw)), ratio: Number((L(lw) / Math.max(1, L(sc))).toFixed(2)) }) }
      const feet = []
      for (const f of v.figures) { const ring = await rgbAt((f.ring || [f.feet]).map(q => [q.x, q.y])), [open] = await rgbAt([[f.litFloor.x, f.litFloor.y]]); feet.push({ name: f.name, feet: Math.round(Math.min(...ring.map(L))), open: Math.round(L(open)) }) }
      PL.step(rows.length >= 1 && rows.every(r => r.ratio >= 1.5) && feet.every(r => r.open >= r.feet * 1.3),
        `${at} pvlook2 1 key: each figure's cast shadow on the wall vs the lit wall beside it (>= 1.5x) ${JSON.stringify(rows)}; contact shadow on the ground 0.2 m around the feet (darkest) vs the lit open floor (>= 1.3x) ${JSON.stringify(feet)}`)
      // ---- w23-pvlook2 3: an exterior has a sky gradient to a horizon, warm on the sun's side (dusk)
      const hz = await page.evaluate(s => JSON.parse(document.querySelector(s + '[data-testid="previz-frame"]').dataset.horizon || 'null'), SS)
      let sky = null
      if (hz && hz.y > v.rect.y + 30 && hz.y < v.rect.y + v.rect.h) {
        const [zen, sun, away] = await rgbAt([[v.rect.x + v.rect.w / 2, v.rect.y + 6], [v.rect.x + 10, hz.y - v.rect.h * 0.12], [v.rect.x + v.rect.w - 10, hz.y - v.rect.h * 0.12]])
        sky = { zen, sun, away, horizonY: Math.round(hz.y - v.rect.y) }
      }
      const warm = c => c[0] - c[2]
      PL.step(Boolean(sky && hz.sky) && Math.abs(L(sky.sun) - L(sky.zen)) >= 12 && warm(sky.sun) >= warm(sky.zen) + 20 && warm(sky.sun) > warm(sky.away),
        `${at} pvlook2 3 EXT sky: a gradient to the horizon (frame top vs the sun-side horizon ΔL >= 12), the horizon warm on the low sun's side (R-B +20 over the zenith, warmer than the far side) ${JSON.stringify(sky)}`)
    }
    // ---- w23-pvlook2 6: every strip cell shows what the view shows for its shot (maintainer review): the cell's picture vs the view's frame, mean |Δ| < 6 per channel at 64 x 36
    {
      const rows = []
      for (const sh of s1) {
        await pick(sh.id)
        rows.push(await page.evaluate(([s, id]) => {
          const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'), cell = document.querySelector(s + `[data-testid="previz-cell"][data-shot="${id}"] [data-testid="previz-cell-canvas"]`)
          const cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), sx = c.width / cr.width
          const small = (src, ...r) => { const a = document.createElement('canvas'); a.width = 64; a.height = 36; a.getContext('2d').drawImage(src, ...r, 0, 0, 64, 36); return a.getContext('2d').getImageData(0, 0, 64, 36).data }
          const A = small(cell, 0, 0, cell.width, cell.height), B = small(c, (fr.left - cr.left) * sx, (fr.top - cr.top) * sx, fr.width * sx, fr.height * sx)
          let d = 0; for (let i = 0; i < A.length; i += 4) d += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])
          return { shot: id, d: Number((d / (A.length / 4) / 3).toFixed(2)) }
        }, [SS, sh.id]))
        // item 7: in every shot each tag keeps >= 4 px of air from every head box (never on top of a head)
        const tg = await tagsRead(), heads = (await view()).figures.filter(f => f.front).map(f => f.head)
        const boxes = await page.evaluate(s => { const cr = document.querySelector(s + '[data-testid="previz-canvas"]').getBoundingClientRect(); return [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(t => { const b = t.getBoundingClientRect(); return { x0: b.left - cr.left, x1: b.right - cr.left, y0: b.top - cr.top, y1: b.bottom - cr.top } }) }, SS)
        rows[rows.length - 1].tags = tg.length; rows[rows.length - 1].tagClear = boxes.every(b => heads.every(h => { const top = h.y0 - (h.y1 - h.y0) * 0.06 /* the drawn skull above the box */; return b.x1 + 4 <= h.x0 || b.x0 - 4 >= h.x1 || b.y1 + 4 <= top || b.y0 - 4 >= h.y1 })) && tg.every(t => (t.inside || t.outside) && t.fs >= 11)
      }
      PL.step(rows.length === s1.length && rows.every(r => r.d < 6), `${at} pvlook2 6 strip = view: each cell vs the view's frame for its shot (mean |Δ| < 6) ${JSON.stringify(rows)}`)
      PL.step(rows.every(r => r.tagClear), `${at} pvlook2 7 tags: in every shot each tag keeps 4 px of air from every drawn head (box + 6 % skull), >= 11 px, clear of the frame line ${JSON.stringify(rows.map(r => ({ shot: r.shot, tags: r.tags, clear: r.tagClear })))}`)
    }
    // ---- 6 Keep frame = the view's frame
    await pick(close.id)
    await page.click(SS + '[data-testid="previz-keep"]')
    await until(s => (document.querySelector(s + '[data-testid="previz-keep"]') || {}).dataset.state === 'kept', SS, 20000)
    const same = await page.evaluate(async s => {
      const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'), cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect(), sx = c.width / cr.width
      const img = new Image(); await new Promise(r => { img.onload = r; img.src = 'data:image/png;base64,' + window.__w20b.lastImport.b64 })
      const small = (src, ...r) => { const a = document.createElement('canvas'); a.width = 64; a.height = 36; a.getContext('2d').drawImage(src, ...r, 0, 0, 64, 36); return a.getContext('2d').getImageData(0, 0, 64, 36).data }
      const A = small(img, 0, 0, img.width, img.height), B = small(c, (fr.left - cr.left) * sx, (fr.top - cr.top) * sx, fr.width * sx, fr.height * sx)
      let d = 0; for (let i = 0; i < A.length; i += 4) d += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])
      return { d: Number((d / (A.length / 4) / 3).toFixed(2)), w: img.width, h: img.height }
    }, SS)
    PL.step(same.d < 6 && same.w === 1280 && same.h === 720, `${at} 6: Keep frame stores the view's frame (1280 x 720, mean |Δ| ${same.d} < 6 per channel at 64 x 36)`)
    // ---- 7 496 light
    await setSize(PL, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } })
    await theme(page, 'light'); await settled()
    // the stage resized: wait until the canvas is drawn at its new size (the frame from that draw)
    await until(s => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'); return Boolean(c && f && Math.abs(c.width - c.getBoundingClientRect().width) <= 1 && f.getBoundingClientRect().right <= c.getBoundingClientRect().right) }, SS, 15000)
    await frames()
    const m496 = await matteRead(), t496 = await tagsRead()
    PL.step(m496.ratio <= 0.15 && t496.every(t => t.fs >= 11 && (t.inside || t.outside) && !t.onHead),
      `${at} 7 496 light: matte ${m496.ratio} <= 0.15, tags clear ${JSON.stringify(t496)}`)
    await PL.shot('w23-pvlook-cu-496-light')
    await theme(page, 'dark')
  } finally {
    PL.pushEvents = pushBefore
    H.stop()
  }
}

// The set blocking gives scene 1 (previz.block): back wall, one standing figure per derived character, spread across.
async function sampleSet(H, scene, real) {
  const people = (real.derived.characters || []).filter(c => c.scenes.includes(scene)).map(c => c.name)
  const n = people.length, span = Math.min(3, 1.2 * (n - 1))
  const figures = people.map((name, i) => ({ id: 'fig-' + String(i + 1).padStart(8, '0'), name, element: null, version: null, pos: [n === 1 ? 0 : -span / 2 + span * i / (n - 1), n === 1 ? 0 : -0.3 * Math.abs(-span / 2 + span * i / (n - 1))], yaw: 0, pose: 'stand' }))
  // w23-pvlook2: as previz.block turns them (toward the others' centre, cheated 30 degrees to the room's front)
  for (const f of figures) { const o = figures.filter(g => g !== f); if (!o.length) continue; const cx = o.reduce((a, g) => a + g.pos[0], 0) / o.length - f.pos[0], cz = o.reduce((a, g) => a + g.pos[1], 0) / o.length - f.pos[1]; let a = Math.atan2(cx, cz) * 180 / Math.PI; a -= Math.sign(a) * Math.min(30, Math.abs(a)); f.yaw = Math.round(a * 10) / 10 }
  const set = { floor: { w: 8, d: 8 }, overrides: {}, kept: {}, boxes: [{ id: 'bx-0000000a', name: 'Back wall', pos: [0, 1.4, -3], size: [8, 2.8, 0.15], yaw: 0 }], figures }
  return H.raw('POST', '/reset', { derived: real.derived, references: [], previz: { schema: 'studio.previz/1', revision: 0, scenes: { [scene]: set }, proposals: [] } })
}
