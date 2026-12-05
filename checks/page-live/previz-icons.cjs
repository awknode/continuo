'use strict'
// Film Suite page-live section W39Previz (lane w39-p2-previz; run alone with --only W39Previz). Study:
// a design study. The REAL script modules, the REAL planning rules (harness of planning-review.cjs) and a
// real WebGL renderer on the committed Sample film, with the sets Hermes' block now builds (planning/previz.py
// starting_set: the heading's place from the set kit). No fixed waits.
//  1 harbour 1.1: the view builds the kit pieces (pier, water, ferry), the picture is not the empty plane: the frame's
//    lower third (the water and pier) holds structure (luminance spread >= 9) and no figure tag sits on the frame line.
//  2 the set hides a figure: in the cabin scene, a camera outside the cabin (EWS on the ferry) shows no tag for the
//    figures inside it.
//  4 (w39-p2-previz2) the EWS name tags are small (<= 11.5 px) and anchored at their figures (box gap <= 12 px).
//  3 a seat of the set: a figure that sits on a suitcase draws no chair of its own (no 'chair' kit, the figure reports
//    its parts as before).
const { harness } = require('./planning-review.cjs')
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')
const SCRIPT = fs.readFileSync(path.join(ROOT, 'backend', 'film-suite', 'dashboard', 'samples', 'sample_film', 'script.fountain'), 'utf8').replace(/\r\n/g, '\n')
const B = (id, name, pos, size, yaw = 0) => ({ id: 'bx-' + String(id).padStart(8, '0'), name, pos, size, yaw })
const F = (id, name, pos, yaw, pose) => ({ id: 'fig-' + String(id).padStart(8, '0'), name, element: null, version: null, pos, yaw, pose })

module.exports = PL => async () => {
  const H = harness(PL, 'W39Previz')
  const { page, SS, until, frames, at } = H
  await H.start()
  try {
    const { shots, real } = await H.mount({ tag: '1600', w: 1600, h: 1000, frame: null }, { fountain: SCRIPT })
    const scenes = [...new Set(shots.map(s => s.scene))]
    // the sets planning/previz.py starting_set builds for these headings (the Sample film's blocking)
    const sets = {
      [scenes[0]]: { floor: { w: 8, d: 8 }, overrides: {}, kept: {}, boxes: [B(1, 'Water', [0, -1.2, -20], [100, 0.1, 100]), B(2, 'Pier', [0, -0.6, -3], [3.2, 1.2, 16]), B(3, 'Ferry', [0, 0.6, -14.2], [3.4, 3.6, 10.5], 90), B(4, 'Bollard', [1.35, 0.25, -1.2], [0.3, 0.5, 0.3]), B(5, 'Suitcase', [0.6, 0.225, -0.26], [0.62, 0.45, 0.26], -60)],
        figures: [F(1, 'FERRYMAN', [-0.6, -0.18], 60, 'stand'), F(2, 'INES', [0.6, -0.18], -60, 'sit')] },
      [scenes[2]]: { floor: { w: 4.4, d: 3.4 }, overrides: {}, kept: {}, boxes: [B(11, 'Cabin', [0, 1.2, 0], [4.4, 2.4, 3.4]), B(12, 'Cabin lamp', [-1.3, 1.95, -0.9], [0.32, 0.32, 0.32]), B(13, 'Ferry hull', [0, -0.65, 0.6], [5.6, 1.3, 13]), B(14, 'Water', [0, -1.3, 0], [100, 0.1, 100])],
        figures: [F(11, 'FERRYMAN', [-0.6, -0.18], 60, 'stand'), F(12, 'INES', [0.6, -0.18], -60, 'stand')] }
    }
    await H.raw('POST', '/reset', { derived: real.derived, references: [], previz: { schema: 'studio.previz/1', revision: 0, scenes: sets, proposals: [] } })
    const s1 = shots.filter(s => s.scene === scenes[0]), s3 = shots.filter(s => s.scene === scenes[2])
    await H.plan('/projects/shot-plan/write', { expected_revision: (await H.doc()).revision, changes: [
      { shot: s1[0].id, details: { size: 'EWS', lens: 24 }, camera: { lens_mm: 24, start: { pos: [6.8, 2.4, 15.7], at: [0, 0, -3] } } },
      { shot: s1[1].id, details: { size: 'CU', lens: 85 } },
      { shot: s3[1].id, details: { size: 'EWS', lens: 24 }, camera: { lens_mm: 24, start: { pos: [23.6, 5.4, 17.1], at: [0, 0, 0.6] } } }] })
    await page.evaluate(() => window.__emit('media.changed', {}))
    await H.view('previz')
    const pick = async id => {
      await page.click(SS + `[data-testid="previz-cell"][data-shot="${id}"]`).catch(() => {})
      await until(([s, id]) => { const v = document.querySelector(s + '[data-testid="previz-view"]'), f = document.querySelector(s + '[data-testid="previz-frame"]'); return Boolean(v && v.dataset.shot === id && f && f.dataset.figures) }, [SS, id], 15000)
      await frames()
    }
    const facts = () => page.evaluate(s => { const f = document.querySelector(s + '[data-testid="previz-frame"]'), c = document.querySelector(s + '[data-testid="previz-canvas"]'), cr = c.getBoundingClientRect(), fr = f.getBoundingClientRect()
      const g = c.getContext('2d'), sx = c.width / cr.width, x0 = (fr.left - cr.left) * sx, y0 = (fr.top - cr.top + fr.height * 0.7) * sx, w = fr.width * sx, h = fr.height * 0.28 * sx
      const d = g.getImageData(Math.round(x0 + 4), Math.round(y0), Math.round(w - 8), Math.round(h)).data; let t = 0, t2 = 0, k = d.length / 4
      for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; t += l; t2 += l * l }
      const sd = Math.sqrt(Math.max(0, t2 / k - (t / k) ** 2))
      const tags = [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(e => e.textContent)
      const tagBoxes = [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, fs: parseFloat(getComputedStyle(e).fontSize), x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height } })
      return { kit: (f.dataset.kit || '').split(',').filter(Boolean), sd: Math.round(sd * 10) / 10, tags, tagBoxes, figures: JSON.parse(f.dataset.figures) } }, SS)
    await pick(s1[0].id)
    const a = await facts()
    PL.step(['ferry', 'pier', 'water'].every(k => a.kit.includes(k)) && a.sd >= 9,
      `${at} w39 1 harbour 1.1 is built from the kit (${a.kit.join(',') || 'none'}) and the lower frame holds the pier and water (luminance sd ${a.sd} >= 9)`)
    // w39-p2-previz2 item 5 (bench 1.1: tags floated far above tiny figures): in the EWS every tag is at most 11.5 px
    // and anchored at its figure: its centre within 40 px of the figure's head centre (canvas px are CSS px here)
    const near = a.tagBoxes.filter(t => a.figures.some(g => g.id === t.id))
    const anchored = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="previz-canvas"]'), cr = c.getBoundingClientRect(), k = cr.width / c.width
      const figs = JSON.parse(document.querySelector(s + '[data-testid="previz-frame"]').dataset.figures)
      return [...document.querySelectorAll(s + '[data-testid="previz-tag"]')].map(e => { const r = e.getBoundingClientRect(), f = figs.find(g => g.id === e.dataset.id); if (!f) return { d: 999 }
        const x0 = cr.left + f.head.x0 * k, x1 = cr.left + f.head.x1 * k, y0 = cr.top + f.head.y0 * k, y1 = cr.top + f.head.y1 * k
        const gx = Math.max(0, x0 - r.right, r.left - x1), gy = Math.max(0, y0 - r.bottom, r.top - y1)
        return { fs: parseFloat(getComputedStyle(e).fontSize), d: Math.round(Math.hypot(gx, gy)) } }) }, SS)
    PL.step(anchored.length === 2 && anchored.every(t => t.fs <= 11.5 && t.d <= 12) && near.length === 2,
      `${at} w39 4 the EWS tags are small (<= 11.5 px) and anchored at their figures (tag box within 12 px of the head box): ${JSON.stringify(anchored)}`)
    await pick(s1[1].id)
    const b = await facts()
    const ines = b.figures.find(f => f.name === 'INES')
    PL.step(b.kit.includes('suitcase') && !b.kit.includes('chair') && Boolean(ines) && (ines.parts || []).length >= 17,
      `${at} w39 3 Ines sits on the set's suitcase without a chair of her own (kit ${b.kit.join(',') || 'none'}, ${ines ? (ines.parts || []).length : 0} parts)`)
    // to the cabin scene: its row in the Scenes list (the strip lists only the shown scene)
    await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${scenes[2]}"]`)
    await until(([s, id]) => Boolean(document.querySelector(s + `[data-testid="previz-cell"][data-shot="${id}"]`)), [SS, s3[1].id], 15000)
    await pick(s3[1].id)
    const c = await facts()
    // Changed on purpose by w39-p2-previz3 (bench 3.2: "a different boat"; not weakened): seen from outside, the cabin set
    // draws as the harbour's ferry (its deckhouse hides the figures), so the kit fact is ferry where it was cabin; the
    // step still requires the boat piece and no tag
    PL.step(c.kit.includes('ferry') && !c.kit.includes('hull') && c.tags.length === 0, `${at} w39 2 the ferry's deckhouse hides its figures from the EWS outside it: no tag (${JSON.stringify(c.tags)}), kit ${c.kit.join(',') || 'none'}`)
  } finally { await H.stop() }
}
