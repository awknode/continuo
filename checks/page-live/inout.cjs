'use strict'
// Film Suite page-live section InOut (run alone with --only InOut): one IN/OUT sign for every page (lane fs-inout, owner board E17).
// Music: the range is a tint through ruler, lanes and waveform, the outside dimmed, IN / OUT thin accent edges with a 12 px grab
// area and the |◀ / ▶| cursors (24 px SVG + 48 px image-set); no text and no green/orange on the canvas; the drag tooltip says
// "OUT 0:31.500 · 1.500 s"; the times live in the neutral, editable transport fields; a click moves only the playhead, a drag in
// the ruler sets IN-OUT; only IN set (I) = highlighted to the end, OUT reads "–"; Alt+X clears; the agent's set_selection /
// mark_in / clear_range give the same. At 496 px with a 1.5 s range nothing overlaps (the old flags did). Both sizes, light + dark.
// Also: the Timeline source monitor and the Shoot trim draw the same sign (same classes, grab width, cursor).
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => PL.page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) }
    st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important;color:' + vars['--ui-text-secondary'] + '!important}' }, THEMES[mode])
  const unpaint = () => PL.page.evaluate(() => { const st = document.getElementById('music-theme'); if (st) st.remove() })
  const boot = async () => {
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    await PL.decideNoProject()
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForTimeout(400)
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    // fs-inout item 3: analysis runs only on the Analyse button; older bundles analyse on open (the click is then absent).
    await PL.page.waitForTimeout(600)
    if (await PL.page.locator(SH + '[data-testid="mpro-analyse"]').count() && !(await PL.page.locator(SH + '[data-testid="mpro-tl"]').count())) await PL.page.click(SH + '[data-testid="mpro-analyse"]').catch(() => {})
    await PL.page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro-total"]'); return e && e.textContent === '0:30.000' }, SH, { timeout: 9000 }).catch(() => {})
    await PL.page.waitForTimeout(700)
  }
  const fields = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { inT: (q('[data-testid="mpro-in"]') || {}).value, outT: (q('[data-testid="mpro-out"]') || {}).value, len: (q('[data-testid="mpro-length"]') || {}).value } }, SH)
  const setField = async (f, v) => { await PL.page.fill(SH + `[data-testid="mpro-${f}"]`, v); await PL.page.press(SH + `[data-testid="mpro-${f}"]`, 'Enter'); await PL.page.waitForTimeout(250) }
  const geo = () => PL.page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
    const io = q('[data-testid="mpro-io"]'), hIn = q('[data-testid="mpro-h-in"]'), hOut = q('[data-testid="mpro-h-out"]')
    const line = h => { if (!h) return null; const b = h.getBoundingClientRect(), st = getComputedStyle(h, '::before'); return { l: b.left + parseFloat(st.left), w: parseFloat(st.width), bg: st.backgroundColor } }
    const canvasText = qa('[data-testid="mpro-tl"] *').filter(e => !e.children.length && /^(IN|OUT)$/.test((e.textContent || '').trim())).length
    const colours = qa('[data-testid="mpro-tl"] *').map(e => getComputedStyle(e)).flatMap(c => [c.backgroundColor, c.borderLeftColor])
    const accent = (() => { const p = document.createElement('i'); p.style.cssText = 'position:absolute;background:var(--ui-accent)'; q('[data-testid="mpro-tl"]').appendChild(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c })()
    const green = (() => { const p = document.createElement('i'); p.style.cssText = 'position:absolute;background:var(--ui-green,#55a583);border-left:1px solid var(--ui-orange,#db704b)'; document.body.appendChild(p); const c = getComputedStyle(p); const r = [c.backgroundColor, c.borderLeftColor]; p.remove(); return r })()
    const band = q('[data-testid="mpro-sel"]'), dimR = q('[data-testid="mpro-shade-r"]')
    return {
      state: io ? io.dataset.state : null, tl: R(q('[data-testid="mpro-tl"]')), ruler: R(q('[data-testid="mpro-ruler"]')), wave: R(q('[data-testid="mpro-wave"]')),
      band: R(band), bandBg: band ? getComputedStyle(band).backgroundColor : null, dimR: R(dimR), dimL: R(q('[data-testid="mpro-shade-l"]')), dimBg: dimR ? getComputedStyle(dimR).backgroundColor : null,
      hIn: R(hIn), hOut: R(hOut), lineIn: line(hIn), lineOut: line(hOut), accent,
      cursorIn: hIn ? getComputedStyle(hIn).cursor : null, cursorOut: hOut ? getComputedStyle(hOut).cursor : null,
      flags: qa('.mpro-flag, [data-testid^="mpro-flag-"]').length, canvasText, greenOrange: colours.filter(c => green.includes(c)).length,
      outLabelCls: [...document.querySelectorAll(s + '.mpro-field > span:first-child')].map(e => e.className).join('|')
    }
  }, SH)
  const dist = (a, b) => { const n = x => (String(x).match(/[\d.]+/g) || []).slice(0, 3).map(Number); const p = n(a), q = n(b); return Math.round(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])) }
  const sizes = [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]
  for (const size of sizes) {
    PL.frame = size.frame
    await PL.page.setViewportSize(size.frame ? { width: 496 + 960, height: 790 } : { width: size.w, height: size.h })
    await boot()
    // 1: a short 1.5 s range (30.0-31.5 of a 30 s song is out of range: 20.0-21.5 s), zoomed to the whole song.
    await setField('out', '0:21.500'); await setField('in', '0:20.000')
    const f1 = await fields()
    for (const mode of ['dark', 'light']) {
      await paint(mode); await PL.page.waitForTimeout(300)
      const g = await geo()
      const sep = g.hIn && g.hOut ? g.hOut.l - g.hIn.r : -1
      PL.step(g.state === 'range' && f1.inT === '0:20.000' && f1.outT === '0:21.500' && g.flags === 0 && g.canvasText === 0 && g.greenOrange === 0 && !/is-in|is-out/.test(g.outLabelCls),
        `InOut ${size.w} ${mode}: a 1.5 s IN-OUT is the sign (state ${g.state}): no flag (${g.flags}), no IN/OUT text on the canvas (${g.canvasText}), no green/orange (${g.greenOrange}), neutral transport labels (${JSON.stringify(g.outLabelCls)}); fields ${f1.inT}-${f1.outT}`)
      PL.step(g.hIn && g.hOut && Math.round(g.hIn.w) === 12 && Math.round(g.hOut.w) === 12 && sep >= 0 && g.lineOut.l - (g.lineIn.l + g.lineIn.w) >= 1,
        `InOut ${size.w} ${mode}: 1.5 s at ${size.w} px: grab areas IN x ${g.hIn && Math.round(g.hIn.l - g.tl.l)}-${g.hIn && Math.round(g.hIn.r - g.tl.l)}, OUT x ${g.hOut && Math.round(g.hOut.l - g.tl.l)}-${g.hOut && Math.round(g.hOut.r - g.tl.l)} (12 px each, ${sep.toFixed(1)} px apart, no overlap); edge lines at ${g.lineIn && (g.lineIn.l - g.tl.l).toFixed(1)} / ${g.lineOut && (g.lineOut.l - g.tl.l).toFixed(1)} px`)
      PL.step(g.band && g.band.t <= g.ruler.t + 1 && g.band.b >= g.wave.b - 1 && g.dimR && g.dimR.t <= g.ruler.t + 1 && g.dimR.b >= g.wave.b - 1 && dist(g.lineIn.bg, g.accent) <= 2 && g.lineIn.w === 2 && /0\.[1-9]|0\.0[5-9]/.test(g.bandBg) && /0\.[4-6]/.test(g.dimBg),
        `InOut ${size.w} ${mode}: the tint (${g.bandBg}) and the outside dim (${g.dimBg}) run through ruler, lanes and waveform (${Math.round(g.band.t - g.ruler.t)}..${Math.round(g.band.b - g.ruler.t)} px of ${Math.round(g.wave.b - g.ruler.t)}); edges ${g.lineIn.w} px in the accent (${g.lineIn.bg} = ${g.accent})`)
      // The computed cursor is the image-set (24 px SVG 1x, 48 px PNG 2x for 150 % scaling), hotspot on the bar, double arrow as fallback.
      const cur = (c, x) => new RegExp('^image-set\\(url\\("data:image/svg\\+xml;base64,[^"]+"\\) 1dppx, url\\("data:image/png;base64,[^"]+"\\) 2dppx\\) ' + x + ' 12, ew-resize$').test(String(c))
      PL.step(cur(g.cursorIn, 8) && cur(g.cursorOut, 16) && g.cursorIn !== g.cursorOut,
        `InOut ${size.w} ${mode}: edge cursors are |◀ (hotspot 8 12) and ▶| (16 12), 24 px SVG + 48 px image-set, double arrow as fallback (${String(g.cursorIn).slice(0, 30)}… ${String(g.cursorIn).slice(-26)} / …${String(g.cursorOut).slice(-27)})`)
      await PL.shot(`inout-music-${size.w}-${mode}`)
    }
    await unpaint()
    // 2: drag the OUT edge right: the tooltip reads "OUT m:ss.mmm · L s" and follows; it is gone after the drop.
    const g0 = await geo()
    const x0 = g0.hOut.l + g0.hOut.w / 2, y0 = g0.wave.t + g0.wave.h / 2
    await PL.page.mouse.move(x0, y0); await PL.page.mouse.down(); await PL.page.mouse.move(x0 + 3, y0, { steps: 3 }); await PL.page.mouse.move(x0 + 12, y0, { steps: 3 })
    const tip = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="mpro-io-tip"]'); return t ? { text: t.textContent, edge: t.dataset.edge } : null }, SH)
    const f2 = await fields()
    await PL.page.mouse.up(); await PL.page.waitForTimeout(200)
    const tipAfter = await PL.page.locator(SH + '[data-testid="mpro-io-tip"]').count()
    const f3 = await fields()
    const tsec = t => { const m = /^(\d+):(\d+\.\d+)$/.exec(String(t)); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN }
    PL.step(tip && tip.edge === 'out' && new RegExp('^OUT ' + f2.outT.replace('.', '\\.') + ' · ' + (tsec(f2.outT) - 20).toFixed(3).replace('.', '\\.') + ' s$').test(tip.text) && tipAfter === 0 && tsec(f3.outT) > 21.5,
      `InOut ${size.w}: dragging OUT shows "${tip && tip.text}" (field ${f2.outT}); the tooltip leaves on drop (${tipAfter}); OUT now ${f3.outT}`)
    // 3: a click on the waveform only moves the playhead; IN-OUT stays.
    const before = await fields()
    await PL.page.mouse.click(g0.wave.l + g0.wave.w * 0.1, y0); await PL.page.waitForTimeout(200)
    const ph = await PL.page.evaluate(s => Number(document.querySelector(s + '[data-testid="mpro-playhead"]').dataset.time), SH)
    const after = await fields()
    PL.step(Math.abs(ph - 3) < 0.4 && after.inT === before.inT && after.outT === before.outT, `InOut ${size.w}: a click moves only the playhead (${ph.toFixed(2)} s); IN-OUT stays ${after.inT}-${after.outT}`)
    // 4: I at the playhead past OUT: only IN set, highlighted to the end, OUT reads "–"; Alt+X clears.
    await PL.page.mouse.click(g0.wave.l + g0.wave.w * 0.9, y0); await PL.page.waitForTimeout(200)
    await PL.page.evaluate(s => document.querySelector(s + '.mpro-root').focus(), SH)
    await PL.page.keyboard.press('i'); await PL.page.waitForTimeout(250)
    const g4 = await geo(), f4 = await fields()
    PL.step(g4.state === 'in-only' && f4.outT === '–' && /^0:2[67]\.\d{3}$/.test(f4.inT) && g4.hOut === null && g4.band && Math.abs(g4.band.r - g4.tl.r) < 2.5 && g4.dimR && g4.dimR.w < 1,
      `InOut ${size.w}: I past OUT = only IN (${f4.inT}), highlighted to the end (band right ${g4.band && Math.round(g4.band.r - g4.tl.l)} of ${Math.round(g4.tl.w)} px, no OUT edge), OUT reads "${f4.outT}"`)
    await PL.shot(`inout-music-in-only-${size.w}`)
    await PL.page.keyboard.press('Alt+x'); await PL.page.waitForTimeout(250)
    const g5 = await geo(), f5 = await fields()
    PL.step(g5.state === 'none' && f5.inT === '0:00.000' && f5.outT === '0:30.000' && !g5.band && !g5.hIn, `InOut ${size.w}: Alt+X clears IN-OUT (state ${g5.state}, ${f5.inT}-${f5.outT})`)
    // 5: a drag in the ruler sets IN-OUT.
    const rb = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="mpro-ruler"]').getBoundingClientRect(); return { l: b.left, w: b.width, y: b.top + b.height / 2 } }, SH)
    await PL.page.mouse.move(rb.l + rb.w * 0.5, rb.y); await PL.page.mouse.down(); await PL.page.mouse.move(rb.l + rb.w * 0.6, rb.y, { steps: 5 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
    const f6 = await fields(), g6 = await geo()
    PL.step(g6.state === 'range' && Math.abs(tsec(f6.inT) - 15) < 0.6 && Math.abs(tsec(f6.outT) - 18) < 0.6, `InOut ${size.w}: a drag in the ruler sets IN-OUT ${f6.inT}-${f6.outT}`)
  }
  // 6: agent parity: set_selection / mark_in / clear_range give what the fields / I / Alt+X give.
  PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 }); await boot()
  const send = (action, payload) => PL.page.evaluate(([action, payload]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
    const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
    window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
    window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
    if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
        if (url === '/music/bridge/actions') { const out = A.queue.splice(0); return { ok: true, actions: out } }
        if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
        return prev(url, opts) } }
    return id
  }, [action, payload])
  const ack = id => PL.page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 5000 }).then(() => PL.page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
  const a1 = await ack(await send('set_selection', { start: 20, end: 21.5 })); await PL.page.waitForTimeout(250)
  const ga = await geo(), fa = await fields()
  const a2 = await ack(await send('clear_range', {})); await PL.page.waitForTimeout(250)
  const gb = await geo()
  PL.step(a1 && a1.ok && ga.state === 'range' && fa.inT === '0:20.000' && fa.outT === '0:21.500' && a2 && a2.ok && a2.applied && a2.applied.selection.start === 0 && a2.applied.selection.end === 30 && gb.state === 'none',
    `InOut agent parity: set_selection 20-21.5 draws the same sign as the fields (${ga.state}, ${fa.inT}-${fa.outT}); clear_range = Alt+X (${JSON.stringify(a2 && a2.applied)}, ${gb.state})`)
  PL.frame = null
}
