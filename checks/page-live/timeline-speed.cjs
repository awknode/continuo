'use strict'
// Film Suite page-live section TlSpeed (run alone with --only TlSpeed): the speed lane in the Cut
// inspector's Clip tab (lane w6-tempo). Fixture: short-film-like cut (checks/fixtures/timeline/sample-cut.json,
// 12 V1 clips, takes of 361 f, a song with a beat every 12 f). The fake /projects/timeline/apply runs
// the REAL ops twin in the page (page-live/timeline-fake.cjs), so every gesture is read back from the
// document the algebra produced, and the same op list is replayed through the twin as Hermes would
// send it: drag result = agent result (P12).
// Covered: the lane under the clip (one key at 100 %), Alt+click adds a key, a drag moves it in time
// and speed (move_speed_key), a drag near a beat with snapping on lands ON the beat (0 frames off,
// snap_speed_key), Hold adds a flat segment on the 0 % line (add_hold), Delete removes the selected
// key, the shape buttons, Reset; 1600 x 1000 and 496 x 790 (inspector over the tracks), dark and light
// (readout text >= 4.5:1; keys >= 10 px; controls >= 24 px).
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const LENS = SAMPLE_CUT.state.timelines[0].tracks[0].items.map(i => i.duration_frames)
  const STARTS = LENS.reduce((a, d, i) => (a.push(i ? a[i - 1] + LENS[i - 1] : 0), a), [])
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const MAP = SAMPLE_CUT.map
  const deep = v => JSON.stringify(v)
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
      if (T && url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 10, duration_seconds: 30, buckets: Array.from({ length: 10 }, () => [-0.5, 0.5]) } }
      if (T && url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-23T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/revisions') return { revision: T.revision, revisions: [{ revision: T.revision, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist' }] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async (vp, state) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([st, map]) => { window.__tlMap = map; window.__tl = { calls: [], revision: 1, state: st, kept: {}, applied: [] } }, [state, MAP])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 917 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForTimeout(400)
  }
  const settle = async () => {
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="tl"]'); return e && e.dataset.revision === String(window.__tl.revision) && !e.dataset.busy }, TL, { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(200)
  }
  const doc = () => page.evaluate(() => { const t = window.__tl; return { revision: t.revision, state: t.state, applied: t.applied.map(a => ({ ops: a.ops, by: a.by, label: a.label })) } })
  const lastOps = async () => { const d = await doc(); const a = d.applied[d.applied.length - 1]; return a ? a.ops : null }
  const clipOf = (st, id) => st.timelines[0].tracks[0].items.find(i => i.id === id)
  // The agent's result for the same ops on the state before the gesture (the twin the backend matches).
  const agent = (before, ops) => page.evaluate(([st, o]) => { try { return window.__tlOps.applyOps(st, o).state } catch (e) { return { error: e.code } } }, [before, ops])
  const geo = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
    let y = r.top
    for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh, mid: y + hh / 2 }; y += hh }
    return { x: r.left, y: r.top, w: r.width, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
  }, TL)
  const seek = f => page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), f).then(() => page.waitForTimeout(80))
  // The lane: its box and every key's centre (page px), frames and percents; the hold segments.
  const lane = () => page.evaluate(s => {
    const svg = document.querySelector(s + '[data-testid="tl-speed-lane"]'); if (!svg) return null
    const r = svg.getBoundingClientRect(), pad = Number(svg.dataset.pad), top = Number(svg.dataset.top), frames = Number(svg.dataset.frames)
    const keys = [...svg.querySelectorAll('[data-testid="tl-speed-key"]')].map(c => { const b = c.getBoundingClientRect(); return { frame: Number(c.dataset.frame), percent: Number(c.dataset.percent), x: b.left + b.width / 2, y: b.top + b.height / 2, d: Math.round(b.width), sel: c.getAttribute('aria-selected') === 'true' } })
    const holds = [...svg.querySelectorAll('[data-testid="tl-speed-hold"]')].map(l => ({ from: Number(l.dataset.start), to: Number(l.dataset.end), y1: Number(l.getAttribute('y1')), y2: Number(l.getAttribute('y2')) }))
    const beats = [...svg.querySelectorAll('.tls-beat')].map(l => Number(l.dataset.beat))
    const ctl = [...document.querySelectorAll(s + '[data-testid="tl-speed"] button')].filter(b => b.getClientRects().length).map(b => ({ t: b.textContent, h: Math.round(b.getBoundingClientRect().height) }))
    const ro = document.querySelector(s + '[data-testid="tl-speed-readout"]')
    const box = document.querySelector(s + '[data-testid="tl-inspector"]').getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, pad, top, frames, keys, holds, beats, ctl, readout: ro ? ro.textContent : '', inside: r.left >= box.left - 1 && r.right <= box.right + 1,
      zeroY: r.top + pad + (1 - 0 / top) * (r.height - 2 * pad) }
  }, TL)
  const px = (L, f, p) => ({ x: L.x + L.pad + (f / Math.max(1, L.frames - 1)) * (L.w - 2 * L.pad), y: L.y + L.pad + (1 - p / L.top) * (L.h - 2 * L.pad) })
  const selectClip = async k => {
    const g = await geo()
    await page.mouse.click(g.x + (STARTS[k] + Math.min(LENS[k] / 2, 6) - g.start) * g.ppf, g.rows['track:V1'].mid)
    await page.waitForTimeout(200)
    if (!(await page.$(TL + '[data-testid="tl-inspector"]'))) {
      await page.waitForSelector(TL + '[data-testid="tl-strip-details"]', { timeout: 3000 }).catch(() => {})
      await page.click(TL + '[data-testid="tl-strip-details"]').catch(() => {}); await page.waitForTimeout(250)
    }
    await page.waitForSelector(TL + '[data-testid="tl-speed-lane"]', { timeout: 3000 }).catch(() => {})
  }
  const drag = async (a, b, mods = []) => {
    for (const m of mods) await page.keyboard.down(m)
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3, { steps: 3 })
    await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up()
    for (const m of mods) await page.keyboard.up(m)
    await settle()
  }

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, SAMPLE_CUT.state)
    // The longest clip at 1600 (54 f); at 496 the first long clip on screen (Take 3, 36 f).
    const K = W === 1600 ? LENS.indexOf(Math.max(...LENS)) : 2
    const id = SAMPLE_CUT.state.timelines[0].tracks[0].items[K].id
    await selectClip(K)
    let L = await lane()
    PL.step(L && L.inside && L.keys.length === 1 && L.keys[0].frame === 0 && L.keys[0].percent === 100 && /100 %/.test(L.readout) && L.keys[0].d >= 10 && L.ctl.every(c => c.h >= 24) && L.beats.length > 0,
      `TLS ${W}: the Clip tab shows the speed lane under ${id} (inside the inspector): one key at 100 %, readout "${L && L.readout}", key ${L && L.keys[0] && L.keys[0].d} px, controls >= 24 px, ${L && L.beats.length} beats drawn`)
    if (W === 1600) await PL.shot('timeline-speed-lane-1600'); else await PL.shot('timeline-speed-lane-496')
    // 1. Alt+click in the middle adds a key at the curve's speed (add_speed_key) = the agent's result.
    let before = (await doc()).state
    const mid = Math.floor(L.frames / 2)
    let p = px(L, mid, 100)
    await page.keyboard.down('Alt'); await page.mouse.click(p.x, p.y + 12); await page.keyboard.up('Alt'); await settle()
    let ops = await lastOps(), d = await doc()
    let added = ops && ops[0].op === 'add_speed_key' ? ops[0].frame : null
    let want = await agent(before, ops || [])
    PL.step(ops && ops.length === 1 && ops[0].op === 'add_speed_key' && ops[0].clip === id && Math.abs(added - mid) <= 1 && deep(want) === deep(d.state) && d.applied.every(a => a.by === 'artist'),
      `TLS ${W}: Alt+click adds a speed key at ${added} f (add_speed_key); the document equals the agent's result for the same op ${deep(ops)}`)
    // 2. Drag that key down to ~50 % and a few frames left: move_speed_key (time and speed) = agent result.
    L = await lane(); before = d.state
    let key = L.keys.find(k => k.frame === added)
    const to = Math.max(2, added - 4)
    await drag({ x: key.x, y: key.y }, px(L, to, 50))
    ops = await lastOps(); d = await doc(); want = await agent(before, ops || [])
    const moved = clipOf(d.state, id).retime && clipOf(d.state, id).retime.curve
    PL.step(ops && ops[0].op === 'move_speed_key' && ops[0].frame === added && moved && moved.length === 2 && Math.abs(moved[1].percent - 50) <= 3 && deep(want) === deep(d.state),
      `TLS ${W}: dragging the key sends move_speed_key ${deep(ops && ops[0])}; curve ${deep(moved)}; drag result = agent result`)
    // 3. Snapping (N is on): drag the key to 2 px off a beat -> it lands ON the beat (0 frames off).
    L = await lane(); before = d.state
    const start = STARTS[K]
    const beat = L.beats.map(b => b - start).filter(f => f > 1 && f < L.frames - 1 && f !== moved[1].frame).reduce((a, f) => (Math.abs(f - to) < Math.abs(a - to) ? f : a))
    key = L.keys.find(k => k.frame === moved[1].frame)
    const near = px(L, beat, moved[1].percent)
    await drag({ x: key.x, y: key.y }, { x: near.x + 2, y: near.y }, ['Shift'])
    ops = await lastOps(); d = await doc(); want = await agent(before, ops || [])
    const snapped = clipOf(d.state, id).retime.curve[1]
    PL.step(ops && ops.some(o => o.op === 'snap_speed_key') && start + snapped.frame === beat + start && snapped.frame === beat && (beat + start) % 12 === 0 && deep(want) === deep(d.state),
      `TLS ${W}: a key dropped 2 px from the beat at record ${beat + start} lands on it (key frame ${snapped.frame}, 0 frames off; snap_speed_key in the same apply ${deep(ops && ops.map(o => o.op))})`)
    // 4. Hold at the playhead: a flat segment on the 0 % line (add_hold, 1 s = 24 f).
    await seek(start + 3)
    before = d.state
    await page.click(TL + '[data-testid="tl-speed-hold-add"]'); await settle()
    ops = await lastOps(); d = await doc(); want = await agent(before, ops || [])
    L = await lane()
    const hold = L && L.holds[0]
    const fit = await page.evaluate(s => { const svg = document.querySelector(s + '[data-testid="tl-speed-lane"]'), r = svg.getBoundingClientRect(); return [...svg.querySelectorAll('[data-testid="tl-speed-key"]')].map(c => { const b = c.getBoundingClientRect(); return b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 }) }, TL)
    PL.step(fit.length === 4 && fit.every(Boolean), `TLS ${W}: every key dot (also the hold's at 0 %) lies fully inside the lane ${deep(fit)}`)
    PL.step(ops && deep(ops) === deep([{ op: 'add_hold', clip: id, frame: 3, duration_frames: 24 }]) && hold && hold.from === 3 && hold.to === 27 && hold.y1 === hold.y2 && Math.abs(L.y + hold.y1 - L.zeroY) < 1 && /hold/.test(L.readout) && deep(want) === deep(d.state),
      `TLS ${W}: Hold sends add_hold {frame 3, 24 f}; the lane draws a flat segment ${deep(hold)} on the 0 % line; readout "${L && L.readout}"`)
    if (W === 1600) await PL.shot('timeline-speed-hold-1600'); else await PL.shot('timeline-speed-hold-496')
    // 5. Select the last key, Step shape, then Delete removes it (remove_speed_key).
    L = await lane()
    const last = L.keys[L.keys.length - 1]
    await page.mouse.click(last.x, last.y); await page.waitForTimeout(120)
    before = (await doc()).state
    await page.click(TL + '[data-testid="tl-speed-ease"] [data-ease="smooth"]'); await settle()
    ops = await lastOps(); d = await doc()
    const eased = clipOf(d.state, id).retime.curve.find(k => k.frame === last.frame)
    PL.step(ops && deep(ops) === deep([{ op: 'move_speed_key', clip: id, frame: last.frame, ease: 'smooth' }]) && eased && eased.ease === 'smooth' && deep(await agent(before, ops)) === deep(d.state),
      `TLS ${W}: Smooth on the selected key sends move_speed_key ease smooth (${deep(eased)})`)
    L = await lane()
    const sel = L.keys.find(k => k.frame === last.frame)
    await page.mouse.click(sel.x, sel.y); await page.waitForTimeout(80)
    before = d.state
    await page.keyboard.press('Delete'); await settle()
    ops = await lastOps(); d = await doc()
    PL.step(ops && deep(ops) === deep([{ op: 'remove_speed_key', clip: id, frame: last.frame }]) && !clipOf(d.state, id).retime.curve.some(k => k.frame === last.frame) && deep(await agent(before, ops)) === deep(d.state) && d.state.timelines[0].tracks[0].items.length === SAMPLE_CUT.state.timelines[0].tracks[0].items.length,
      `TLS ${W}: Delete removes the selected key (remove_speed_key), not the clip`)
    // 6. Light theme: the readout and the lane follow the theme; readout text >= 4.5:1.
    const LIGHT = `:root{--theme-fg:#1f2328;--ui-base:#1f2328;--ui-accent:#196d31;--ui-bg-chrome:#ffffff;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef0f2;--ui-bg-tertiary:#f3f4f6;--ui-text-primary:#1f2328;--ui-text-secondary:#3d434a;--ui-text-tertiary:#59636e;--ui-text-quaternary:#818b98;--ui-stroke-primary:#d1d9e0;--ui-stroke-secondary:#dfe4ea;--ui-stroke-tertiary:#eceff3}html,body,#root{background:#ffffff;color:#1f2328}`
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') await page.evaluate(css => { const st = document.createElement('style'); st.dataset.tlTheme = 'light'; st.textContent = css; document.head.appendChild(st) }, LIGHT)
      await page.waitForTimeout(150)
      const c = await page.evaluate(s => {
        const root = document.querySelector(s + '[data-testid="tl-speed"]'); if (!root) return null
        const cv = document.createElement('canvas').getContext('2d')
        const rgb = c => { cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const p = cv.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2]] }
        const lum = p => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]) }
        const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100 }
        const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return rgb(c) } return [255, 255, 255] }
        const texts = [...root.querySelectorAll('.tli-k,.tli-v,button')].filter(e => e.getClientRects().length && e.textContent.trim() && !e.disabled).map(e => ({ t: e.textContent.slice(0, 14), r: ratio(rgb(getComputedStyle(e).color), bgOf(e)), fs: parseFloat(getComputedStyle(e).fontSize) }))
        const svg = root.querySelector('svg')
        return { bg: Math.round(lum(bgOf(svg)) * 100) / 100, min: Math.min(...texts.map(x => x.r)), small: texts.filter(x => x.fs < 11).map(x => x.t), worst: texts.sort((a, b) => a.r - b.r).slice(0, 2) }
      }, TL)
      PL.step(c && c.min >= 4.5 && c.small.length === 0 && (theme === 'light' ? c.bg > 0.6 : c.bg < 0.3), `TLS ${W} ${theme}: the speed lane follows the theme (lane background luminance ${c && c.bg}); its text >= 4.5:1 (lowest ${c && c.min} ${deep(c && c.worst)}), none under 11 px`)
      await PL.shot(`timeline-speed-${theme}-${W}`)
    }
    await page.evaluate(() => document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()))
    // 7. Reset: one speed of 100 % again (the retime goes; the clip has its old length).
    before = (await doc()).state
    // w17-pcut (CUT-122, Tafel 4): Reset is the Speed section's reset icon (the lane's text button is gone), same op.
    await page.click(TL + '[data-testid="tl-insp-sec-speed-reset"]'); await settle()
    ops = await lastOps(); d = await doc()
    PL.step(ops && deep(ops) === deep([{ op: 'set_speed_curve', clip: id, keys: [{ frame: 0, percent: 100 }] }]) && clipOf(d.state, id).retime === undefined && clipOf(d.state, id).duration_frames === LENS[K] && deep(await agent(before, ops)) === deep(d.state),
      `TLS ${W}: Reset sends set_speed_curve [{0, 100}]: the retime goes, ${id} is ${clipOf(d.state, id).duration_frames} f again`)
    const verbs = [...new Set(d.applied.flatMap(a => a.ops.map(o => o.op)))]
    const unknown = await page.evaluate(v => v.filter(x => !(x in window.__tlOps.OPS)), verbs)
    PL.step(unknown.length === 0 && d.applied.every(a => a.by === 'artist'), `TLS ${W}: every gesture wrote an agent verb (${verbs.join(', ')}) as the artist`)
  }
}
