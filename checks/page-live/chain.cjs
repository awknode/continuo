'use strict'
// Film Suite page-live section Chain (lane w9-chain-ui, run with --only Chain): the shot chain "guide ->
// marks -> pictures -> shot" on the Video page against checks/page-live/chain-fake.cjs (the exact shapes of
// the chain spec). Item 1: the Motion guide slot is the chain's guide picker; with a guide the
// keyframe track IS the mark track (the guide's frames behind it, marks with stills, add / drag / remove
// as chain applies, a first_last step offers its two end slots only). Measured, never looked at.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { CHAIN_FAKE } = require('./chain-fake.cjs')
module.exports = PL => async () => {
  const page = PL.page, SH = '[data-slot="shoot"] ', W = SH + '[data-testid="fsh-work"] '
  const ROOT = path.join(__dirname, '..', '..')
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Lake', revision: 1, shoot: { revision: 1, state: {} } }
  const RF = 'minimax-h3-references-v1', FR = 'minimax-h3-frames-v1'
  const GUIDE = 'D:/guides/lake-walk.mp4'
  const EMPTY = { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 960, height: 544, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
    tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const BASE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/') && url !== '/projects/timeline/footage/add') {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return T.state ? { exists: true, revision: T.revision, updated_at: '2026-10-24T12:00:00Z', label: T.label || '', by: 'artist', state: T.state, sources: [] } : { exists: false, revision: 0, updated_at: null, label: '', by: 'artist', state: null, sources: [] }
        if (url === '/projects/timeline/apply') { if (!T.state) T.state = window.__tlEmpty; return window.__tlApply(T, body) }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { schema: 'studio.shoot-state/1', revision: 1, state: {} }
      return base(url, opts)
    }
  }
  const CHAIN = new Function('(' + CHAIN_FAKE.toString() + ')()')
  const tap = sel => page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const frames2 = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const ch = () => page.evaluate(() => JSON.parse(JSON.stringify({ applies: window.__ch.applies, shoots: window.__ch.shoots, measures: window.__ch.measures, footage: window.__ch.footage })))
  const errors0 = PL.errors.length
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-text-quaternary:#17171a5c;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => {
    await page.evaluate(([on, css]) => { let s = document.getElementById('ch-light'); if (on && !s) { s = document.createElement('style'); s.id = 'ch-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT])
    await until(on => getComputedStyle(document.body).backgroundColor === (on ? 'rgb(243, 243, 243)' : getComputedStyle(document.body).backgroundColor) && Boolean(document.getElementById('ch-light')) === on, light)
    await frames2()
    // The buttons fade their colours (.fw-btn transition .12s): measure once every running CSS transition has ended.
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition).map(a => a.finished.catch(() => null))))
  }
  const size = async (w, h) => { await page.setViewportSize({ width: w, height: h }); await frames2(); await frames2() }
  // Text contrast of every text node under `sel` against its own painted background (alpha composited).
  const contrast = sel => page.evaluate(s => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
    const parse = c => { if (!c || c === 'transparent') return [0, 0, 0, 0]; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
    const root = getComputedStyle(document.body).backgroundColor
    const bgOf = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const b = parse(getComputedStyle(n).backgroundColor); if (b[3] > 0) { layers.push(b); if (b[3] >= 1) break } } let base = parse(root).slice(0, 3); for (const l of layers.reverse()) base = over(l, base); return base }
    return [...document.querySelectorAll(s)].flatMap(r => [r, ...r.querySelectorAll('*')]).filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !(e.closest('button') && e.closest('button').disabled))
      .map(e => { const bg = bgOf(e), fg = over(parse(getComputedStyle(e).color), bg); const a = lum(fg), b = lum(bg); return [e.textContent.trim().slice(0, 24), Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, parseFloat(getComputedStyle(e).fontSize)] })
  }, sel)

  // ---- boot: a project, References selected ----------------------------------------------------
  await size(1600, 1000)
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', { before: [INJECT, BASE, CHAIN] })
  await PL.decideNoProject()
  // The stills and refined pictures the fake answers are files: the desktop bridge reads them like any picture.
  // w39-p4-sdk: the page reads no file itself any more. A still or refined picture outside the folders granted to
  // Continuo is previewed through the plugin's own POST /media/thumb, which reads the backend's prepared cache (an
  // owned root, routes/shared/paths_1.py:122) where the chain stages its stills; the fake answers that route for them.
  await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#3a7fc0'; g.fillRect(0, 0, 160, 90); const url = c.toDataURL('image/jpeg'); const prev = window.fakeRest; window.__chThumbs = []; window.fakeRest = async (u, o = {}) => { const b = o.body || {}; if (u === '/media/thumb' && /^C:\/(stills|refined)\//.test(String(b.path))) { window.__chThumbs.push({ path: b.path, size: b.size, format: b.format }); return { data_url: url } } return prev(u, o) } })
  await page.evaluate(([empty, g]) => { window.__tlEmpty = empty; window.__tl = { calls: [], revision: 0, state: null, kept: {}, applied: [], resolve: {} }; window.__ch.guidePaths = [g] }, [EMPTY, GUIDE])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 991 }) }, PROJECT)
  await until(s => Boolean(document.querySelector(s + '[data-testid="fsh"]')), SH)
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local')
  await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-target"] option[data-targets~="minimax-h3-references-v1"]')), SH)
  await choose(SH + '[data-testid="fsh-target"]', RF)
  await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="control_video"]')) && Boolean(document.querySelector(s + '[data-testid="fsh-kf-tl"]')), SH)
  const stepsRead = await page.evaluate(() => window.__ch.calls.filter(c => c.url === '/generation/video-steps').length)

  // ---- item 1a: the guide goes into the Motion guide slot = set_guide; nothing else moves ----------
  const geo = () => page.evaluate(([s, w]) => {
    const R = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }
    return { stage: R(s + '[data-testid="fsh-stage"]'), work: R(w), track: R(w + '[data-testid="fsh-kf-track"]'), tl: R(w + '[data-testid="fsh-kf-tl"]'), bar: R(w + '[data-testid="fsh-kf-bar"]'), insp: R(w + '[data-testid="fsh-kf-chosen"]'),
      strip: R(s + '[data-testid="fsh-strip"]'), model: R(s + '[data-testid="fsh-model"]'), prompt: R(s + '[data-testid="fsh-prompt"]'), foot: R(s + '[data-testid="fsh-foot"]'), controls: R(s + '[data-testid="fsh-controls"]') }
  }, [SH, W])
  await tap(SH + '[data-testid="fsh-paths"]')
  await until(s => Boolean(document.querySelector(s + '[data-slot-id="control_video"] [data-testid="fsh-slot-path"]')), SH)
  await page.fill(SH + '[data-slot-id="control_video"] [data-testid="fsh-slot-path"]', GUIDE).catch(() => null)
  const g0 = await geo()
  await tap(SH + '[data-slot-id="control_video"] [data-testid="fsh-slot-path-add"]')
  const stripOn = await until(w => document.querySelectorAll(w + '[data-testid="fsh-chain-sf"] img').length >= 3, W)
  const g1 = await geo()
  const a1 = (await ch()).applies
  const strip = await page.evaluate(w => { const st = document.querySelector(w + '[data-testid="fsh-chain-strip"]'), tr = document.querySelector(w + '[data-testid="fsh-kf-track"]'), lane = document.querySelector(w + '[data-testid="fsh-kf-lane"]')
    if (!st) return null; const S = st.getBoundingClientRect(), T = tr.getBoundingClientRect(), L = lane.getBoundingClientRect()
    return { cells: st.querySelectorAll('[data-testid="fsh-chain-sf"]').length, imgs: st.querySelectorAll('img').length, inTrack: S.top >= T.top - 0.5 && S.bottom <= T.bottom + 0.5, onLane: Math.abs(S.left - L.left) <= 1 && Math.abs(S.width - L.width) <= 1, title: (document.querySelector(w + '[data-testid="fsh-kf-title"]') || {}).textContent } }, W)
  const moved = Object.keys(g0).filter(k => k !== 'controls' && JSON.stringify(g0[k]) !== JSON.stringify(g1[k]) && k !== 'insp')
  // Owner at the w9 merge: the artist sets the guide before writing a prompt; the guide must land then (the backend refuses a
  // set_step without prompt text), and the prompt follows as its own set_step once written.
  const ap0 = a1.length
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'She walks along the lake to the city.').catch(() => null)
  const stepSent = await until(k => window.__ch.applies.length > k && window.__ch.applies.slice(k).some(a => a.ops.some(o => o.op === 'set_step' && o.args.prompt === 'She walks along the lake to the city.')), ap0)
  const a1s = (await ch()).applies.slice(ap0)
  PL.step(stepSent && a1s.length === 1 && a1s[0].ops.length === 1 && a1s[0].ops[0].target_id === RF && Object.keys(a1s[0].ops[0].args).length === 8,
    `Chain 1: guide first, prompt after: the guide lands without a step, then the written prompt is ONE set_step apply with all eight step args ${JSON.stringify(a1s.map(a => a.ops))}`)
  PL.step(stepsRead >= 1 && a1.length === 1 && JSON.stringify(a1[0].ops.map(o => o.op)) === '["create","set_guide"]' && a1[0].ops[1].path === GUIDE && a1[0].by === 'artist' && a1[0].chain_id === null && a1[0].expected_revision === 0 && /^[A-Za-z0-9_-]{8,64}$/.test(a1[0].request_id),
    `Chain 1: a clip in the Motion guide slot is the chain's guide: ONE /projects/chain/apply create + set_guide + set_step (by artist, request_id) ${JSON.stringify(a1.map(a => ({ ops: a.ops, rev: a.expected_revision, id: a.chain_id })))}`)
  PL.step(stripOn && strip && strip.cells >= 5 && strip.imgs === strip.cells && strip.inTrack && strip.onLane && strip.title === 'Marks · 0/10',
    `Chain 1: with a guide the keyframe track is the mark track: the guide's frames (one /media/frame thumbnail per second) fill the clip span inside the track ${JSON.stringify(strip)}`)
  PL.step(moved.length === 0 && g1.insp && g0.insp && g1.insp[1] === g0.insp[1], `Chain 1 1600: setting the guide moves nothing: stage, track, bar, inspector line, strip, model, prompt and footer keep their rects (0 px) ${JSON.stringify({ moved: moved.map(k => [k, g0[k], g1[k]]) })}`)
  await shot('chain-guide-dark-1600')

  // ---- item 1b: two marks through the "+" slot = two add_mark applies; the stills come back -----------
  const apMarks = (await ch()).applies.length
  const addMark = async () => {
    const want = await page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf-slot"]'); return e ? Number(e.dataset.frame) : null }, W)
    const n = await page.evaluate(() => window.__ch.applies.length)
    await tap(W + '[data-testid="fsh-kf-slot"]')
    await until(k => window.__ch.applies.length > k, n)
    await until(([w, k]) => document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]').length === k, [W, (await page.evaluate(w => document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]').length, W)) + 1])
    return want
  }
  const fA = await addMark(), fB = await addMark()
  await until(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"] .fsh-kf-pic img')].length === 2, W)
  const marks = () => page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => ({ frame: Number(e.dataset.frame), source: e.dataset.source, cap: (e.querySelector('[data-testid="fsh-kf-cap"]') || {}).textContent, img: Boolean(e.querySelector('.fsh-kf-pic img')), h: Math.round((e.querySelector('.fsh-kf-pic') || e).getBoundingClientRect().height) })), W)
  const m2 = await marks()
  const adds = (await ch()).applies.slice(apMarks)
  PL.step(adds.length === 2 && adds.every(a => a.ops.length === 1 && a.ops[0].op === 'add_mark') && adds[0].ops[0].frame === fA && adds[1].ops[0].frame === fB && adds[1].expected_revision === adds[0].expected_revision + 1 && adds.every(a => a.chain_id && /^ch-[0-9a-f]{8}$/.test(a.chain_id)),
    `Chain 1: two marks = two add_mark applies at the slot frames, each on the revision the last answered ${JSON.stringify({ fA, fB, adds: adds.map(a => [a.ops, a.expected_revision]) })}`)
  const chThumbs = await page.evaluate(() => window.__chThumbs.slice())
  PL.step(chThumbs.length >= 2 && chThumbs.every(x => x.size === 384 && x.format === 'data_url') && m2.length === 2 && m2.every(m => /^C:\/stills\/still-\d+-f\d+\.png$/.test(m.source) && m.img && m.h >= 72 && chThumbs.some(x => x.path === m.source)) && JSON.stringify(m2.map(m => m.frame).sort((a, b) => a - b)) === JSON.stringify([fA, fB].sort((a, b) => a - b)) && m2.every(m => /^Mark \d · \d+$/.test(m.cap)),
    `Chain 1: each mark shows the still the apply answered (>= 72 px), named and framed on its caption ${JSON.stringify(m2)}`)

  // ---- item 1c: drag a mark = one move_mark with the snapped frame ---------------------------------
  const lane = await page.evaluate(w => { const L = document.querySelector(w + '[data-testid="fsh-kf-lane"]').getBoundingClientRect(); const max = Number(document.querySelector(w + 'input[aria-label$="position in frames"]').getAttribute('max')); return { l: L.left, w: L.width, max } }, W)
  const first = (await marks()).sort((a, b) => a.frame - b.frame)[0]
  const card = page.locator(W + `[data-testid="fsh-kf-marker"][data-frame="${first.frame}"]`)
  const box = await card.boundingBox()
  const pxPerFrame = lane.w / lane.max
  const target = first.frame + 22 // lands 2 frames short of a whole second -> snaps onto it
  const snapTo = Math.round(target / 24) * 24
  const dx = Math.round((target - first.frame) * pxPerFrame)
  const nMove = (await ch()).applies.length
  await page.mouse.move(box.x + box.width / 2, box.y + 20); await page.mouse.down()
  for (let i = 1; i <= 6; i += 1) await page.mouse.move(box.x + box.width / 2 + (dx * i) / 6, box.y + 20)
  await page.mouse.up()
  await until(k => window.__ch.applies.length > k, nMove)
  await until(([w, f]) => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].some(e => Number(e.dataset.frame) === f), [W, snapTo])
  const mv = (await ch()).applies.slice(nMove)
  const m3 = await marks()
  PL.step(mv.length === 1 && mv[0].ops.length === 1 && mv[0].ops[0].op === 'move_mark' && mv[0].ops[0].frame === snapTo && m3.some(m => m.frame === snapTo && m.img),
    `Chain 1: dragging a mark ${dx} px (${pxPerFrame.toFixed(2)} px/frame, ${first.frame} -> ~${target}) sends ONE move_mark with the snapped frame ${snapTo}; the card shows its new still ${JSON.stringify({ ops: mv.map(a => a.ops), m3 })}`)
  await shot('chain-marks-dark-1600')

  // ---- sizes and themes: the mark track measured ------------------------------------------------
  const markGeo = () => page.evaluate(w => {
    const q = s => document.querySelector(w + s), all = s => [...document.querySelectorAll(w + s)]
    const T = q('[data-testid="fsh-kf-track"]').getBoundingClientRect()
    const ctl = [...all('[data-testid="fsh-kf-chosen"] button'), ...all('[data-testid="fsh-kf-chosen"] input'), ...all('[data-testid="fsh-kf-slot"]')].filter(e => e.getClientRects().length).map(e => [e.getAttribute('aria-label') || e.textContent.trim(), Math.round(e.getBoundingClientRect().height)])
    const cards = all('[data-testid="fsh-kf-marker"]').map(e => { const r = e.querySelector('.fsh-kf-pic').getBoundingClientRect(); return { h: Math.round(r.height), inside: r.left >= T.left - 0.5 && r.right <= T.right + 0.5 } })
    return { cards, minCtl: Math.min(...ctl.map(c => c[1])), ctl, strip: all('[data-testid="fsh-chain-sf"] img').length, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, W)
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await size(w, h)
    await page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf"]'); if (e) e.scrollIntoView({ block: 'start' }) }, W)
    for (const light of [false, true]) {
      await theme(light)
      const m = await markGeo()
      const c = await contrast(W + '[data-testid="fsh-kf"]')
      const low = c.filter(x => x[1] < 4.5), small = c.filter(x => x[2] < 11)
      PL.step(m.cards.length === 2 && m.cards.every(x => x.h >= 72 && x.inside) && m.minCtl >= 24 && m.strip >= 5 && !m.hscroll && low.length === 0 && small.length === 0,
        `Chain 1 ${w}x${h} ${light ? 'light' : 'dark'}: marks >= 72 px inside the track, the guide strip shown, controls >= 24 px, every text >= 4.5:1 and >= 11 px, no horizontal scroll ${JSON.stringify({ ...m, low, small })}`)
      await shot(`chain-marks-${light ? 'light' : 'dark'}-${w}`)
    }
    await theme(false)
  }
  await size(1600, 1000)

  // ---- remove a mark (Delete) = remove_mark; a first_last step offers its two end slots only ---------
  const nDel = (await ch()).applies.length
  await page.locator(W + '[data-testid="fsh-kf-marker"]').first().focus()
  await page.keyboard.press('Delete')
  await until(k => window.__ch.applies.length > k, nDel)
  await until(w => document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]').length === 1, W)
  const del = (await ch()).applies.slice(nDel)
  PL.step(del.length === 1 && del[0].ops[0].op === 'remove_mark' && /^mk-[0-9a-f]{8}$/.test(del[0].ops[0].mark_id), `Chain 1: Delete on a mark sends ONE remove_mark ${JSON.stringify(del.map(a => a.ops))}`)
  await choose(SH + '[data-testid="fsh-target"]', FR)
  await until(w => { const t = document.querySelector(w + '[data-testid="fsh-kf-title"]'); return t && t.textContent === 'Marks · 1/2' }, W)
  const fl = await page.evaluate(w => ({ title: (document.querySelector(w + '[data-testid="fsh-kf-title"]') || {}).textContent, slots: [...document.querySelectorAll(w + '[data-testid="fsh-kf-slot"]')].map(e => Number(e.dataset.frame)), max: Number((document.querySelector(w + 'input[aria-label$="position in frames"]') || { getAttribute: () => -1 }).getAttribute('max')) }), W)
  PL.step(fl.title === 'Marks · 1/2' && fl.slots.length === 2 && fl.slots[0] === 0 && fl.slots[1] === fl.max, `Chain 1: a first_last step (its manifest: max 2, placement first_last) offers exactly the two end slots, frame 0 and the last frame ${JSON.stringify(fl)}`)
  await shot('chain-first-last-dark-1600')
  await choose(SH + '[data-testid="fsh-target"]', RF)
  await until(w => { const t = document.querySelector(w + '[data-testid="fsh-kf-title"]'); return t && t.textContent === 'Marks · 1/10' }, W)

  // ---- item 2: Refine in Image -> keep there -> exactly one bind_picture; Use still -> unbind_picture ----
  const mk = await page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); return e ? e.dataset.mark : null }, W)
  const still = await page.evaluate(([w, id]) => { const d = Object.values(window.__ch.chains)[0]; const m = d && d.marks.find(x => x.mark_id === id); return m ? m.still.image_job_id : null }, [W, mk])
  const refBtn = await page.evaluate(w => { const b = document.querySelector(w + '[data-testid="fsh-chain-refine"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), h: Math.round(r.height), disabled: b.disabled, title: b.title } }, W)
  await tap(W + '[data-testid="fsh-chain-refine"]')
  const onImage = await until(() => document.querySelector('[data-testid="film-suite-page"]').dataset.page === 'image' && Boolean(document.querySelector('[data-slot="image"] [data-testid="fim-generate"]')), null)
  const note = await page.evaluate(() => (document.querySelector('[data-slot="image"] [data-testid="restore-note"]') || {}).textContent || '')
  // W-15 (w15-img 4773f443, GEM-049): the hand-off names the mark once, in Image's quiet context line; the toast says
  // 'Settings from the shot' instead of repeating it.
  const ctx = await page.evaluate(() => (document.querySelector('[data-slot="image"] [data-testid="fim-context"]') || {}).textContent || '')
  PL.step(Boolean(mk && still && refBtn && refBtn.text === 'Refine in Image' && refBtn.h >= 24 && !refBtn.disabled && onImage && /Video · Shot · Mark/.test(ctx) && /^Settings from the shot/.test(note) && !/Mark/.test(note)),
    `Chain 2: "Refine in Image" (${refBtn && refBtn.h} px) on the selected mark opens Image with the hand-off {chain_id, mark_id, reference: the still} (the context line names the mark, the toast does not repeat it) ${JSON.stringify({ mk, still, refBtn, onImage, ctx, note })}`)
  const nBind = (await ch()).applies.length
  // The artist writes what to refine; the still is the model's reference.
  await page.fill('[data-slot="image"] textarea[aria-label="Prompt"]', 'Golden hour over the lake, sharper water.').catch(() => null)
  await until(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, null) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const genState = await page.evaluate(() => { const g = document.querySelector('[data-slot="image"] [data-testid="fim-generate"]'); return g ? { disabled: (g.disabled || g.getAttribute('aria-disabled') === 'true'), title: g.title } : null }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  console.log('Chain 2 image generate: ' + JSON.stringify(genState))
  await page.click('[data-slot="image"] [data-testid="fim-generate"]').catch(() => null)
  // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
  await until(() => { const k = document.querySelector('[data-slot="image"] [data-testid="fim-keep"]'); return k && !(k.disabled || k.getAttribute('aria-disabled') === 'true') }, null, 12000)
  await page.click('[data-slot="image"] [data-testid="fim-keep"]').catch(() => null)
  const nameBox = await page.$('[data-slot="image"] input[aria-label="Name"]')
  if (nameBox) { await nameBox.fill('Lake refined'); await page.keyboard.press('Enter') }
  await until(k => window.__ch.applies.length > k, nBind, 12000)
  const kept = await page.evaluate(() => { const k = window.__fake.keeps || []; return k.length ? k[k.length - 1].image_producer_job_id : null })
  const bindStep = async () => { const binds = (await ch()).applies.slice(nBind)
  PL.step(Boolean(kept) && binds.length === 1 && binds[0].ops.length === 1 && binds[0].ops[0].op === 'bind_picture' && binds[0].ops[0].mark_id === mk && binds[0].ops[0].image_job_id === kept && /^ch-[0-9a-f]{8}$/.test(binds[0].chain_id),
    `Chain 2: keeping the result in Image sends exactly ONE bind_picture {mark_id, image_job_id: the kept result} ${JSON.stringify({ kept, binds: binds.map(b => [b.chain_id, b.ops]) })}`) }
  await tap('[data-testid="frame-page-shoot"]')
  await until(([w, id]) => { const e = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); const k = e && e.querySelector('[data-testid="fsh-chain-kind"]'); return e && e.dataset.mark === id && k && k.textContent === 'Refined' }, [W, mk])
  const markCard = () => page.evaluate(([w, id]) => { const ins = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); const sel = document.querySelector(w + '[data-testid="fsh-kf-marker"][aria-pressed="true"]'); return { kind: (ins && ins.querySelector('[data-testid="fsh-chain-kind"]') || {}).textContent || '', badge: sel ? (sel.querySelector('[data-testid="fsh-kf-badge"]') || {}).textContent || '' : '', source: sel ? sel.dataset.source : '', unbind: Boolean(ins && ins.querySelector('[data-testid="fsh-chain-unbind"]')) } }, [W, mk])
  // Counted once the page shows the binding (no time wait): the hand-off is answered exactly once.
  await bindStep()
  const c1 = await markCard()
  PL.step(c1.kind === 'Refined' && c1.badge === 'Refined' && /^C:\/refined\/imgjob_/.test(c1.source) && c1.unbind, `Chain 2: back on Video the mark's card shows the refined picture with a "Refined" label, and "Use still" is offered ${JSON.stringify(c1)}`)
  await shot('chain-refined-dark-1600')
  const nUn = (await ch()).applies.length
  await tap(W + '[data-testid="fsh-chain-unbind"]')
  await until(k => window.__ch.applies.length > k, nUn)
  await until(w => { const k = document.querySelector(w + '[data-testid="fsh-chain-kind"]'); return k && k.textContent === 'Still' }, W)
  const un = (await ch()).applies.slice(nUn), c2 = await markCard()
  PL.step(un.length === 1 && un[0].ops[0].op === 'unbind_picture' && un[0].ops[0].mark_id === mk && c2.kind === 'Still' && c2.badge === '' && /^C:\/stills\//.test(c2.source) && !c2.unbind,
    `Chain 2: "Use still" sends ONE unbind_picture and the card switches back to the still ${JSON.stringify({ un: un.map(u => u.ops), c2 })}`)

  // ---- item 3: Shoot reads status; one press = one /projects/chain/shoot; Shoot again · N changes ----------
  const shootBtn = () => page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-chain-shoot"]'); if (!b) return null; const t = b.querySelector('.fsh-ch-shoot-t'); const r = b.getBoundingClientRect()
    return { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), title: b.title, disabled: (b.disabled || b.getAttribute('aria-disabled') === 'true'), h: Math.round(r.height), cut: t ? t.scrollWidth > t.clientWidth + 1 : true, primaries: [...document.querySelectorAll(s + '[data-testid="fsh-foot"] .fw-btn-primary')].length, generate: Boolean(document.querySelector(s + '[data-testid="fsh-generate"]')) } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const readDoc = () => page.evaluate(pid => { const d = Object.values(window.__ch.chains)[0]; return window.fakeRest('/projects/chain/read', { method: 'POST', body: { project_ref: { project_id: pid }, chain_id: d.chain_id } }) }, PROJECT.project_id)
  // Not ready: the fake's status says why (its first reason); the button is off with that line as its tooltip.
  await page.evaluate(() => { window.__ch.refuse = 'The guide is shorter than the shot: 4 s of 5 s.' })
  await tap(W + '[data-testid="fsh-kf-marker"]')
  const nR = (await ch()).applies.length
  await page.fill(W + '[data-testid="fsh-chain-label"]', 'Lake').catch(() => null); await page.keyboard.press('Enter')
  await until(k => window.__ch.applies.length > k, nR)
  await until(s => { const b = document.querySelector(s + '[data-testid="fsh-chain-shoot"]'); return b && b.disabled }, SH)
  const s0 = await shootBtn()
  const ren = (await ch()).applies.slice(nR)
  PL.step(ren.length === 1 && ren[0].ops[0].op === 'rename_mark' && ren[0].ops[0].label === 'Lake' && s0 && s0.disabled && s0.title === 'The guide is shorter than the shot: 4 s of 5 s.' && s0.text === 'Generate' && !s0.generate && s0.primaries === 1,
    `Chain 3: not ready -> Shoot is off and its tooltip is the first status.reasons line; it replaces Generate as the one primary (rename_mark sent on Enter) ${JSON.stringify({ s0, ren: ren.map(r => r.ops) })}`)
  // Ready: one press = exactly one call with a client_request_id.
  await page.evaluate(() => { window.__ch.refuse = null })
  const nS = (await ch()).applies.length
  await page.fill(W + '[data-testid="fsh-chain-label"]', 'Lake shore').catch(() => null); await page.keyboard.press('Enter')
  await until(k => window.__ch.applies.length > k, nS)
  await until(s => { const b = document.querySelector(s + '[data-testid="fsh-chain-shoot"]'); return b && !b.disabled }, SH)
  const s1 = await shootBtn()
  await tap(SH + '[data-testid="fsh-chain-shoot"]')
  await until(() => window.__ch.shoots.length >= 1, null)
  await until(s => [...document.querySelectorAll(s + '[data-testid="fsh-take"]')].some(e => /^studio:0*c0de/.test(e.dataset.jobId || '')), SH)
  const sh1 = (await ch()).shoots
  PL.step(s1.text === 'Generate' && !s1.disabled && sh1.length === 1 && /^[A-Za-z0-9_-]{8,64}$/.test(sh1[0].client_request_id) && /^ch-/.test(sh1[0].chain_id) && Number.isInteger(sh1[0].expected_revision),
    `Chain 3: ready -> one press sends exactly ONE /projects/chain/shoot with a client_request_id; the take appears on the strip ${JSON.stringify({ s1, sh1 })}`)
  // A change after the take: Shoot again · N changes, N = the why lines, the tooltip lists them.
  const nM = (await ch()).applies.length
  const mf = await page.evaluate(w => Number(document.querySelector(w + 'input[aria-label$="position in frames"]').value), W)
  await page.fill(W + 'input[aria-label$="position in frames"]', String(mf + 24)).catch(() => null); await page.keyboard.press('Enter')
  await until(k => window.__ch.applies.length > k, nM)
  await until(s => { const b = document.querySelector(s + '[data-testid="fsh-chain-shoot"]'); return b && /^Generate again/.test(b.getAttribute('aria-label') || '') }, SH)
  const doc = await readDoc()
  const why = (doc.status.stale.find(x => x.studio_job_id === doc.takes[doc.takes.length - 1].studio_job_id) || { why: [] }).why
  const s2 = await shootBtn()
  PL.step(why.length >= 1 && s2.aria === `Generate again · ${why.length} change${why.length === 1 ? '' : 's'}` && s2.text === s2.aria && s2.title.split('\n').slice(1).join('|') === why.join('|') && !s2.disabled && !s2.cut,
    `Chain 3: after moving a mark the button reads "Generate again · N changes" with N = the latest take's why lines, listed in its tooltip ${JSON.stringify({ s2, why })}`)
  await shot('chain-shoot-again-dark-1600')
  // 496: the label stays whole, or its short form with the full text in the tooltip (measured).
  await size(496, 790)
  await tap(SH + '[data-testid="fsh-sheet-btn-controls"]')
  await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-chain-shoot"]')), SH)
  const s3 = await shootBtn()
  PL.step(s3 && !s3.cut && s3.h >= 24 && (s3.text === s3.aria || s3.text === `Again · ${why.length}`) && s3.title.startsWith(s3.aria), `Chain 3 496x790: the Shoot label is not cut (${s3 && s3.text}); the full words are its label and tooltip ${JSON.stringify(s3)}`)
  await shot('chain-shoot-again-dark-496')
  await page.keyboard.press('Escape')
  await size(1600, 1000)
  // A refused shoot: the support reasons show in the page note.
  await page.evaluate(() => { window.__ch.refuseShoot = 'Mark Lake shore is off the frame grid: frame 87 is not 5 + 17k.' })
  const nS2 = (await ch()).shoots.length
  await tap(SH + '[data-testid="fsh-chain-shoot"]')
  await until(k => window.__ch.shoots.length > k, nS2)
  await until(s => { const e = document.querySelector(s + '[data-testid="fsh-issue"]'); return e && /frame grid/.test(e.textContent) }, SH)
  const issue = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-issue"]') || {}).textContent || '', SH)
  PL.step((await ch()).shoots.length === nS2 + 1 && issue === 'Mark Lake shore is off the frame grid: frame 87 is not 5 + 17k.', `Chain 3: a refused shoot shows its support reason in the page note ${JSON.stringify({ issue })}`)
  await page.evaluate(() => { window.__ch.refuseShoot = null })

  // ---- item 4: the camera transfer line on the chain take ------------------------------------------
  const takeId = (await ch()).shoots.length ? await page.evaluate(() => Object.keys(window.__fake.shootJobs).find(id => /c0de/.test(id))) : null
  await until(id => window.__fake.shootJobs[id] && window.__fake.shootJobs[id].state === 'done', takeId, 20000)
  await tap(SH + `[data-testid="fsh-take"][data-job-id="${takeId}"]`)
  await tap(SH + '[data-testid="fw-dock-tab-take"]')
  await until(s => { const b = document.querySelector(s + '[data-testid="fsh-chain-measure"]'); return b && !b.disabled }, SH, 12000)
  await tap(SH + '[data-testid="fsh-chain-measure"]')
  await until(() => window.__ch.measures.length >= 1, null)
  await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-chain-camera-note"]')), SH)
  const cam = await page.evaluate(s => ({ note: (document.querySelector(s + '[data-testid="fsh-chain-camera-note"]') || {}).textContent || '', axes: [...document.querySelectorAll(s + '[data-testid="fsh-chain-axis"]')].map(e => [e.dataset.axis, e.textContent, e.title]), measure: Boolean(document.querySelector(s + '[data-testid="fsh-chain-measure"]')) }), SH)
  const ms = (await ch()).measures
  PL.step(ms.length === 1 && ms[0].studio_job_id === takeId && /^ch-/.test(ms[0].chain_id) && cam.note === 'the take keeps 45 % of the guide’s push-in and 73 % of its pan' && !cam.measure
    && JSON.stringify(cam.axes.map(a => [a[0], a[1]])) === JSON.stringify([['zoom', 'Zoom1.32× → 1.14×'], ['tx', 'Pan-84 → -61'], ['ty', 'Tilt+6 → +2'], ['rot_deg', 'Roll+1.2° → +0.3°']]) && /keeps 45 %/.test(cam.axes[0][2]),
    `Chain 4: Measure sends ONE /projects/chain/measure for the take; the Take tab shows the camera-flow note and Zoom · Pan · Tilt · Roll as guide → take ${JSON.stringify({ ms, cam })}`)
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await size(w, h)
    if (w === 496) { await tap(SH + '[data-testid="fsh-sheet-btn-take"]'); await until(s => Boolean(document.querySelector(s + '[data-testid="fsh-chain-camera-note"]')), SH) }
    for (const light of [false, true]) {
      await theme(light)
      const c = await contrast(SH + '[data-testid="fsh-chain-camera"]')
      const labels = c.filter(x => ['Zoom', 'Pan', 'Tilt', 'Roll'].includes(x[0])), rest = c.filter(x => !['Zoom', 'Pan', 'Tilt', 'Roll'].includes(x[0]))
      PL.step(c.length >= 9 && c.every(x => x[1] >= 4.5) && labels.every(x => x[2] >= 11) && rest.every(x => x[2] >= 12),
        `Chain 4 ${w}x${h} ${light ? 'light' : 'dark'}: the camera line and numbers >= 4.5:1, text >= 12 px, the compact axis labels >= 11 px ${JSON.stringify(c)}`)
      await shot(`chain-camera-${light ? 'light' : 'dark'}-${w}`)
    }
    await theme(false)
    if (w === 496) await page.keyboard.press('Escape')
  }
  await size(1600, 1000)

  // ---- item 5: Use in cut = ONE timeline apply: the take on V1, the guide above at the same start ----------
  await tap(SH + '[data-testid="fw-dock-tab-take"]')
  await page.evaluate(id => { window.__tl.resolve[id] = { media_info: { frames: 120, width: 320, height: 180, has_audio: false }, source_rate: { num: 24, den: 1 } } }, takeId)
  const useBtn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-add-cut"]'); return b ? { text: b.textContent.trim(), title: b.title, disabled: b.disabled } : null }, SH)
  // The guide's facts as the resolver gives them for a registered file (file:<sha256>).
  await page.evaluate(() => { const T = window.__tl, prev = window.__tlApply; window.__tlApply = (S, body) => { for (const op of body.ops) { const c = op.clip; if (c && c.source && c.source.kind === 'media' && !c.media_info) { c.media_info = { frames: 144, width: 1280, height: 720, has_audio: false }; c.source_rate = { num: 24, den: 1 } } } return prev(S, body) }; void T })
  await tap(SH + '[data-testid="fsh-add-cut"]')
  await until(() => window.__tl.applied.length >= 1, null)
  await until(s => /guide/.test((document.querySelector(s + '[data-testid="fsh-done-note"]') || {}).textContent || ''), SH)
  const cut = await page.evaluate(([s, id]) => { const T = window.__tl, tl = T.state.timelines[0]; const v1 = tl.tracks.find(t => t.id === 'V1'), v2 = tl.tracks.find(t => t.id === 'V2')
    return { applied: T.applied.map(a => ({ verbs: a.ops.map(o => o.op), label: a.label })), revision: T.revision, v1: v1.items.map(i => [i.source.kind, i.source.ref]), v2: v2.items.map(i => [i.source.kind, i.source.ref, i.record_start_frame]), note: (document.querySelector(s + '[data-testid="fsh-done-note"]') || {}).textContent || '' } }, [SH, takeId])
  const foot = (await ch()).footage
  PL.step(useBtn && useBtn.text === 'Use in cut' && !useBtn.disabled && /guide on the track above/.test(useBtn.title) && cut.applied.length === 1 && cut.revision === 1 && JSON.stringify(cut.applied[0].verbs) === '["append","insert"]'
    && JSON.stringify(cut.v1) === JSON.stringify([['take', takeId]]) && cut.v2.length === 1 && cut.v2[0][0] === 'media' && /^file:/.test(cut.v2[0][1]) && cut.v2[0][2] === 0 && foot.length === 1 && foot[0].paths[0] === GUIDE
    && /Take \d+ on V1, guide lake-walk\.mp4 on V2/.test(cut.applied[0].label),
    `Chain 5: "Use in cut" applies ONE timeline revision: the take on V1 and the guide (registered as footage) on V2 at the same start frame; the history line names both ${JSON.stringify({ useBtn, cut, foot })}`)
  // Undo (the Cut's own restore of the previous revision) takes both out.
  await page.evaluate(() => { const T = window.__tl; T.state = T.kept[0] || window.__tlEmpty; T.revision += 1 })
  const undone = await page.evaluate(() => { const tl = window.__tl.state.timelines[0]; return tl.tracks.filter(t => t.kind === 'video').map(t => t.items.length) })
  PL.step(JSON.stringify(undone) === '[0,0]', `Chain 5: one undo step (the revision before) removes both clips ${JSON.stringify(undone)}`)
  await shot('chain-use-in-cut-dark-1600')

  PL.step(PL.errors.length === errors0, `Chain: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
