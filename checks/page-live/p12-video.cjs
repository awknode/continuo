'use strict'
// Film Suite page-live section P12Video (run alone with --only P12Video), lane p12-vid.
// Item 1 (VID-035): Take A/B per the MAI Video Compare reference (ComfyUI-MAINodes README.md:1037-1060,
// web/video_compare.js:643-659, :387): Shift+arrows step 12 frames, F flickers A against B, i/o set the loop and a
// double-click on the track resets it to the whole clip, Enter keeps the verdict (B in split, per MAI) through the
// same /projects/review/decide body the agent's continuo_review_decide sends, and the kept verdict shows on the
// Take tab again after a reload (read back from /projects/review/read, which also carries Hermes' decisions).
// The takes are the frame-numbered fixtures checks/fixtures/timeline/tl-green.mp4 / tl-red.mp4 (48 frames, frame
// number as 8 bits in the top band), so a pixel read proves the presented frame. No fixed waits: every step waits
// for a published DOM attribute or a recorded request.
const path = require('path')
module.exports = PL => async () => {
  const at = 'P12Video'
  const page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const PROJECT = { project_id: 'prj_' + '12'.repeat(16), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const RX = /http:\/\/fsh\.local\/stream\/.*clips.*\.mp4/
  const fixture = route => {
    const url = decodeURIComponent(route.request().url())
    const body = fs.readFileSync(path.join(FIX, /11111111/.test(url) ? 'tl-red.mp4' : 'tl-green.mp4'))
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
  }
  const CORS = () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get() { return desc.get.call(this) }, set(v) { if (/clips/.test(decodeURIComponent(String(v)))) this.crossOrigin = 'anonymous'; desc.set.call(this, v) } })
    const set = Element.prototype.setAttribute
    Element.prototype.setAttribute = function (name, value) { if (name === 'src' && this instanceof HTMLMediaElement && /clips/.test(decodeURIComponent(String(value)))) this.crossOrigin = 'anonymous'; return set.call(this, name, value) }
  }
  // /projects/review/* exactly like routes/projects/review_1.py (pinned by tests/backend/test_take_review.py); the
  // list lives in node between page loads (the backend outlives a reload) and is handed to each fresh page.
  const store = { list: [] }
  const FAKE = () => {
    const base = window.fakeRest
    window.__rv = { calls: [], list: window.__rvSeed || [] }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, R = window.__rv
      if (url === '/poll' && window.__fake && window.__fake.shootJobs[body.id]) window.__fake.shootJobs[body.id].fail = false
      if (url.startsWith('/projects/review/')) {
        R.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        const sha = id => (id.includes('1111') ? 'a' : 'b').repeat(64)
        if (url === '/projects/review/start') {
          const t = body.takes.map(x => ({ id: x.id, label: x.label, sha256: sha(x.id) }))
          const c = { schema: 'studio.take-review/1', kind: 'comparison', comparison_id: 'cmp_' + String(R.list.length + 1).repeat(32).slice(0, 32), shot: body.shot, blind: body.blind, by: body.by, at: 1, a: t[0], b: t[1], picked: body.takes.map(x => x.id), notes: [], decision: null }
          R.list.unshift(c); return JSON.parse(JSON.stringify({ comparison: c }))
        }
        if (url === '/projects/review/read') return JSON.parse(JSON.stringify({ schema: 'studio.take-review/1', project_id: body.project_ref.project_id, comparisons: R.list, open: R.list.filter(c => !c.decision).map(c => c.comparison_id), decisions: R.list.filter(c => c.decision).map(c => c.decision) }))
        const c = R.list.find(x => x.comparison_id === body.comparison_id)
        if (!c) return { error: { code: 'comparison_unknown', message: 'That comparison is not in this project.' } }
        if (url === '/projects/review/decide') { if (c.decision) return { error: { code: 'already_decided', message: 'decided' } }
          const k = c[body.chosen]; c.decision = { kind: 'decision', comparison_id: c.comparison_id, take_ids: [c.a.id, c.b.id], sha256: [c.a.sha256, c.b.sha256], blind: c.blind, chosen_slot: body.chosen, chosen: k.id, chosen_sha256: k.sha256, notes: [], by: body.by, at: 3 }; return { decision: c.decision } }
        return { error: { code: 'invalid_request', message: 'unknown review route' } }
      }
      return base(url, opts)
    }
  }
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `${at} ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`); await page.setViewportSize({ width: 1600, height: 1000 }) } }
  const errors0 = PL.errors.length
  const view = '[data-testid="review-view"]'
  const attr = (name) => page.evaluate(([v, n]) => { const e = document.querySelector(v); return e ? e.dataset[n] : null }, [view, name])
  const boot = async ({ fresh }) => {
    // Full width, never a split frame a section before this one left behind (P7Jobs/P5cFrame end at 840).
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    if (fresh) await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full', { before: [CORS, `window.__rvSeed = ${JSON.stringify(store.list)}`, FAKE] })
    await page.unroute(RX); await page.route(RX, fixture)
    await PL.decideNoProject()
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1212 }) }, PROJECT)
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  }
  const generate = async (n, text) => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length >= n, n, { timeout: 25000 })
    await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="done"]').length >= n, [SH, n], { timeout: 25000 })
  }
  const ready = () => page.waitForFunction(v => { const e = document.querySelector(v); const vs = e ? [...e.querySelectorAll('video')] : []; return vs.length === 2 && vs.every(x => x.readyState >= 2 && !x.seeking) && e.__reviewClock && e.__reviewClock.total > 0 }, view, { timeout: 8000 })
  const SAMPLE = () => {
    const c = window.__p12c || (window.__p12c = document.createElement('canvas')); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true }); const out = {}
    for (const s of ['a', 'b']) {
      const v = document.querySelector(`[data-testid="review-video-${s}"]`)
      g.fillStyle = '#000'; g.fillRect(0, 0, 128, 72); g.drawImage(v, 0, 0, 128, 72)
      const d = g.getImageData(0, 0, 128, 72).data
      let bits = 0; for (let k = 0; k < 8; k++) if (d[(12 * 128 + 16 * k + 8) * 4] > 128) bits |= 1 << k
      out[s] = bits
    }
    out.clock = Number(document.querySelector('[data-testid="review-view"]').dataset.frame)
    return out
  }
  const seek = async f => { await page.evaluate(([v, f]) => document.querySelector(v).__reviewClock.seek(f), [view, f]); await page.waitForFunction(([v, f]) => document.querySelector(v).dataset.frame === String(f), [view, f], { timeout: 4000 }) }
  const press = async (key, frame) => { await page.keyboard.press(key); await page.waitForFunction(([v, f]) => { const e = document.querySelector(v); return e.dataset.frame === String(f) && [...e.querySelectorAll('video')].every(x => !x.seeking) }, [view, frame], { timeout: 4000 }); return page.evaluate(SAMPLE) }

  // ---- Item 1 (VID-035): A/B keys per MAI, Enter keeps the verdict, the verdict after a reload.
  await guarded('1', async () => {
    await boot({ fresh: true })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    await generate(1, '[Shot 4] The ferry turns at the harbour light.')
    await generate(2, '[Shot 4] The ferry turns at the harbour light, wider.')
    await page.click(SH + '[data-testid="fw-dock-tab-take"]')
    await page.waitForSelector(SH + '[data-testid="review-compare"]:not([disabled])', { timeout: 6000 })
    await page.click(SH + '[data-testid="review-compare"]')
    await page.click(SH + '[data-testid="review-start"]')
    await page.waitForSelector(view, { timeout: 5000 }); await ready()
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
  })
  // Each key is its own step (red on the base one by one); they share the open comparison.
  await guarded('1 Shift+arrows', async () => {
    // Shift+→ / Shift+← step 12 frames (MAI video_compare.js:645-646); both pictures present the same frame.
    await seek(0)
    const s1 = await press('Shift+ArrowRight', 12)
    const s2 = await press('Shift+ArrowRight', 24)
    const s3 = await press('Shift+ArrowLeft', 12)
    const s4 = await press('ArrowRight', 13)
    PL.step([s1, s2, s3, s4].map(s => `${s.clock}:${s.a}/${s.b}`).join(' ') === '12:12/12 24:24/24 12:12/12 13:13/13',
      `${at} 1 Shift+arrows: Shift steps 12 frames, a plain arrow 1; A and B present the clock's frame ${JSON.stringify([s1, s2, s3, s4])}`)

  })
  await guarded('1 F', async () => {
    // F flickers A against B in one picture (MAI :647-651: flip mode, 250 ms); F again stops on one side.
    await page.keyboard.press('f')
    await page.waitForFunction(v => document.querySelector(v).dataset.flicker === '1', view, { timeout: 3000 })
    const flick = await page.evaluate(v => new Promise(resolve => { const e = document.querySelector(v); const rows = []; const t0 = performance.now()
      const tick = () => { rows.push([Math.round(performance.now() - t0), e.dataset.mode, e.dataset.shown, ['a', 'b'].filter(s => getComputedStyle(document.querySelector(`[data-testid="review-pane-${s}"]`)).visibility === 'visible').join('')]); if (performance.now() - t0 < 1100) requestAnimationFrame(tick); else resolve(rows) }
      requestAnimationFrame(tick) }), view)
    const changes = flick.filter((r, i) => i > 0 && r[2] !== flick[i - 1][2]).length
    const oneVisible = flick.every(r => r[1] === 'toggle' && r[3] === r[2])
    await page.keyboard.press('F')
    await page.waitForFunction(v => document.querySelector(v).dataset.flicker === '0', view, { timeout: 3000 })
    const still = await page.evaluate(v => new Promise(resolve => { const e = document.querySelector(v); const rows = []; const t0 = performance.now()
      const tick = () => { rows.push(e.dataset.shown); if (performance.now() - t0 < 700) requestAnimationFrame(tick); else resolve(rows) }; requestAnimationFrame(tick) }), view)
    PL.step(changes >= 3 && changes <= 6 && oneVisible && new Set(still).size === 1,
      `${at} 1 F: one picture alternates A|B every ~250 ms (${changes} switches in 1.1 s, only the shown side visible ${oneVisible}); F again holds one side ${JSON.stringify({ still: [...new Set(still)], first: flick.slice(0, 3) })}`)
    await page.click('[data-testid="review-mode-split"]')
    await page.waitForFunction(v => document.querySelector(v).dataset.mode === 'split', view, { timeout: 3000 })

  })
  await guarded('1 loop', async () => {
    if (await attr('mode') !== 'split') await page.click('[data-testid="review-mode-split"]')
    // i / o set the loop from the playhead; a double-click on the track resets it to the whole clip (MAI :387).
    await seek(6); await page.keyboard.press('i')
    await seek(30); await page.keyboard.press('o')
    await page.waitForSelector('[data-testid="review-range"]', { timeout: 3000 })
    const before = await page.evaluate(v => ({ ...document.querySelector(v).__reviewClock.marks }), view)
    await page.dblclick('[data-testid="review-track"]')
    await page.waitForFunction(() => !document.querySelector('[data-testid="review-range"]'), null, { timeout: 3000 })
    const afterMarks = await page.evaluate(v => { const c = document.querySelector(v).__reviewClock; return { marks: { ...c.marks }, range: c.range(), total: c.total } }, view)
    PL.step(before.in === 6 && before.out === 30 && afterMarks.marks.in === null && afterMarks.marks.out === null && afterMarks.range[0] === 0 && afterMarks.range[1] === afterMarks.total - 1,
      `${at} 1 loop: i/o set IN 6 / OUT 30 from the playhead; a double-click on the track resets the loop to the whole clip ${JSON.stringify({ before, afterMarks })}`)

  })
  await guarded('1 Enter', async () => {
    // Enter keeps the verdict: in split the B side (MAI :658 stars pair[1]); the body = continuo_review_decide.
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.__rv.calls.some(c => c.url === '/projects/review/decide'), null, { timeout: 4000 })
    await page.waitForSelector('[data-testid="review-chosen"]', { timeout: 4000 })
    const dec = await page.evaluate(() => window.__rv.calls.find(c => c.url === '/projects/review/decide').body)
    const chosen = await page.evaluate(() => document.querySelector('[data-testid="review-chosen"]').textContent)
    PL.step(dec.chosen === 'b' && dec.by === 'artist' && Object.keys(dec).sort().join() === 'by,chosen,comparison_id,project_ref' && /^Preferred B · Take \d$/.test(chosen),
      `${at} 1 Enter: the verdict is kept for the B side with the agent's decide body ${JSON.stringify(dec)}; "${chosen}"`)
    await shot('p12-video-1-ab-decided-1600')
    await page.keyboard.press('Escape')
    await page.waitForFunction(v => !document.querySelector(v), view, { timeout: 3000 })
  })
  // Bench finding (copied Harbour Demo): a take without a ledger row in this Hermes home was refused ("not a finished
  // take of this project"); the start body now names each take's file too ({id, label, path}, review_1.py ReviewTake).
  await guarded('1 paths', async () => {
    const body = await page.evaluate(() => window.__rv.calls.find(c => c.url === '/projects/review/start').body)
    PL.step(body.takes.length === 2 && body.takes.every(t => /^studio:/.test(t.id) && /clips.*\.mp4$/.test(String(t.path || '')) && Object.keys(t).sort().join() === 'id,label,path'),
      `${at} 1 paths: Compare names each take's file so a copied project compares without a ledger row ${JSON.stringify(body.takes)}`)
  })
  await guarded('1 reload', async () => {
    if (await page.$(view)) { await page.keyboard.press('Escape'); await page.waitForFunction(v => !document.querySelector(v), view, { timeout: 3000 }) }
    store.list = await page.evaluate(() => JSON.parse(JSON.stringify(window.__rv.list)))

    // The reload: a fresh page; the Take tab shows the kept verdict read back from /projects/review/read.
    await boot({ fresh: false })
    await page.click(SH + '[data-testid="fw-dock-tab-take"]')
    await page.waitForSelector(SH + '[data-testid="review-verdict"]', { timeout: 8000 })
    const verdict = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="review-verdict"]'); return { text: e.textContent, slot: e.dataset.slot, cmp: e.dataset.comparison } }, SH)
    PL.step(verdict.slot === 'b' && /^Preferred B · Take \d$/.test(verdict.text) && verdict.cmp === store.list[0].comparison_id,
      `${at} 1 reload: after a reload the Take tab shows the kept verdict ${JSON.stringify(verdict)}`)
    await shot('p12-video-1-verdict-after-reload-1600')
  })
  // ---- Item 2 (VID-038, charter decisions 6/13): Continue shows and plays its source in the IN window. A paired
  // local H3 take (the 48-frame fixture tl-red.mp4, delivered_frames 48, 8 pinned head frames so its tail sits on the
  // 17-frame grid like a real 124-frame take): Continue → the IN picture presents the take's last frame (pixel bits),
  // Play plays the take's tail there (the 39 frames the continuation holds, h3_continuation WINDOW) and stops back on
  // OUT; on Prepend the picture is the frame the join really uses (the OUT label's frame); the line under Generate
  // names the source take and that frame.
  const IN = SH + '[data-testid="fsh-in"]'
  const inBits = () => page.evaluate(s => {
    const v = document.querySelector(s + '[data-testid="fsh-in-video"]'); if (!v || v.readyState < 2) return null
    const c = window.__p12i || (window.__p12i = document.createElement('canvas')); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 72); g.drawImage(v, 0, 0, 128, 72)
    const d = g.getImageData(0, 0, 128, 72).data
    let bits = 0; for (let k = 0; k < 8; k++) if (d[(12 * 128 + 16 * k + 8) * 4] > 128) bits |= 1 << k
    let lit = 0; for (let i = 0; i < d.length; i += 4) lit = Math.max(lit, d[i], d[i + 1], d[i + 2])
    return { bits, lit, t: v.currentTime, paused: v.paused, pos: Number(v.closest('[data-testid="fsh-in"]').dataset.pos) }
  }, SH)
  const inState = () => page.evaluate(s => { const w = document.querySelector(s); const v = w && w.querySelector('video'); return v ? { pos: w.dataset.pos, used: w.dataset.used, out: w.dataset.out, t: v.currentTime, ready: v.readyState, seeking: v.seeking, paused: v.paused } : null }, IN)
  const settledIn = async frame => {
    const ok = await page.waitForFunction(([s, f]) => { const w = document.querySelector(s); const v = w && w.querySelector('video'); return Boolean(v && v.readyState >= 2 && !v.seeking && v.paused && Number(w.dataset.pos) === f && Math.min(Math.round(v.duration * 24) - 1, Math.floor(v.currentTime * 24)) === f) }, [IN, frame], { timeout: 6000 }).then(() => true, () => false)
    if (!ok) throw new Error(`the IN window did not settle on frame ${frame}: ${JSON.stringify(await inState())}`)
  }
  await guarded('2 setup', async () => {
    await boot({ fresh: true })
    await page.evaluate(() => {
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        if (url === '/submit' && body.provider_id === 'comfyui-local') { const r = await base(url, opts); if (r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false; return r }
        const r = await base(url, opts)
        if (url === '/poll' && r && r.details && r.details.status === 'ready') {
          const mctx = { self_id: 'c'.repeat(64), parent_id: '', parents: [], relation: 'root', pins: [], width: 128, height: 72, delivered_frames: 48, pinned_head_frames: 8, pinned_tail_frames: 0, seams: {} }
          return { ...r, details: { ...r.details, mctx_state: 'paired', mctx } }
        }
        return r
      }
    })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    await generate(1, '[Shot 5] The gull lifts off the harbour wall.')
    await page.click(SH + '[data-testid="fw-dock-tab-take"]')
    await page.waitForSelector(SH + '[data-testid="fsh-continue-take"]:not([disabled])', { timeout: 6000 })
    await page.click(SH + '[data-testid="fsh-continue-take"]')
    await page.waitForSelector(IN + ' video', { timeout: 6000 })
  })
  await guarded('2 poster', async () => {
    await settledIn(47)
    const p = await inBits()
    const out = await page.evaluate(s => document.querySelector(s + ' [data-testid="fsh-in-out"]').textContent, IN)
    PL.step(p && p.bits === 47 && p.lit > 128 && out === 'IN 00:00:01:23', `${at} 2 poster: Continue shows the source take's last frame in the IN window (frame bits ${p && p.bits}, lit ${p && p.lit}), OUT ${out} ${JSON.stringify(p)}`)
    await shot('p12-video-2-continue-poster-1600')
  })
  await guarded('2 play', async () => {
    await page.click(IN + ' [data-testid="fsh-in-play"]')
    const seen = await page.evaluate(s => new Promise(resolve => {
      const v = document.querySelector(s + ' video'); const rows = []; const t0 = performance.now()
      const tick = () => { rows.push([Math.floor(v.currentTime * 24), v.paused]); if (performance.now() - t0 < 2400) requestAnimationFrame(tick); else resolve(rows) }
      requestAnimationFrame(tick)
    }), IN)
    await settledIn(47)
    const end = await inBits()
    const frames = seen.filter(r => !r[1]).map(r => r[0])
    const distinct = new Set(frames).size
    PL.step(frames.length > 0 && Math.min(...frames) >= 8 && Math.min(...frames) <= 10 && distinct >= 20 && end.bits === 47 && end.paused,
      `${at} 2 play: Play plays the take's tail in the IN window (frames ${frames.length ? Math.min(...frames) : '-'}–${frames.length ? Math.max(...frames) : '-'}, ${distinct} distinct while playing) and stops back on OUT (bits ${end.bits})`)
  })
  await guarded('2 out', async () => {
    // Prepend: OUT is the take's head, snapped UP onto the 17-frame grid (h3_continuation._window_at, window-rule.js):
    // with 8 pinned head frames the join really sits at frame 9. The picture must be the frame the OUT label names.
    await page.click(SH + '[data-testid="fw-dock-tab-shot"]')
    await page.click(SH + '[data-testid="fsh-direction"] [data-direction="prepend"]')
    await page.waitForFunction(s => { const w = document.querySelector(s); return Boolean(w && w.dataset.used === '9') }, IN, { timeout: 4000 })
    await settledIn(9)
    const p = await inBits()
    const label = await page.evaluate(s => document.querySelector(s + ' [data-testid="fsh-in-out"]').textContent, IN)
    const line = await page.evaluate(s => { const e = [...document.querySelectorAll(s + '*')].find(x => x.children.length === 0 && /^Lead into Take \d+ at /.test(x.textContent)); return e ? e.textContent : '' }, SH)
    PL.step(p.bits === 9 && label === 'IN 00:00:00:09' && /^Lead into Take \d+ at 00:00:00:09/.test(line),
      `${at} 2 out: the IN picture is the frame the join uses (bits ${p.bits}) = the OUT label "${label}"; the line under Generate names the source take and that frame "${line}"`)
    await shot('p12-video-2-continue-out-1600')
  })
  // ---- Item 3 (VID-005): the H3 size menu offers the official sizes by name [PL docs.comfy.org minimax-h3]: Draft
  // ~0.4 MP and Native 0.98 MP (1344x768 = the official adapt_canvas); the catalog's saved values 0.5 / 1.0 are what the
  // backend reads as Draft / Native (h3_conditioning.size_tier), so the submitted value stays a catalog value.
  await guarded('3 sizes', async () => {
    await boot({ fresh: true })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    const sec = SH + '[data-testid="fsh-sec-generation"]'
    await page.waitForSelector(sec, { timeout: 6000 })
    if (!(await page.$(SH + '[data-testid="fsh-ctl-megapixels"]'))) await page.click(sec + ' button[aria-expanded]')
    await page.waitForSelector(SH + '[data-testid="fsh-ctl-megapixels"]', { timeout: 4000 })
    const menu = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-ctl-megapixels"]'); return { tag: e.tagName, value: e.value, options: [...e.querySelectorAll('option')].map(o => [o.value, o.textContent]) } }, SH)
    await shot('p12-video-3-size-menu-1600')
    // Collapsed, the section's one-line summary names the size.
    await page.click(sec + ' button[aria-expanded="true"]')
    await page.waitForSelector(sec + ' .fw-sec-sum', { timeout: 4000 })
    menu.summary = await page.evaluate(s => document.querySelector(s + ' .fw-sec-sum').textContent, sec)
    PL.step(menu.tag === 'SELECT' && JSON.stringify(menu.options) === JSON.stringify([['0.5', 'Draft · 0.4 MP'], ['1', 'Native · 0.98 MP']]) && /(^| · )Draft( · |$)/.test(menu.summary) && !/MP/.test(menu.summary),
      `${at} 3 sizes: the size menu offers only the official H3 sizes by name and the Generation summary names Draft ${JSON.stringify(menu)}`)
  })
  PL.step(PL.errors.length === errors0, `${at}: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
