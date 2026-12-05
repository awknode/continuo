'use strict'
// Lane p6-vid (charter Video decision 12, maintainer review: F3 closes end to end), run with --only P6Video.
//  1. A picture the Media column shows drops on the keyframe lane at the dropped frame: a generated picture (staged
//     like Use in Shoot) AND a picture file from an approved folder (VID-095/023). A clip is refused AT the drop spot
//     (role=status, gone after ~2 s), never as a lasting red sentence under the prompt (VID-093).
// The drag payload is the column's own: the tile's dragstart handler fills the DataTransfer, the lane gets that one.
// No waits for time: every step waits for its result (DOM attribute, stored state, the published bridge state).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const UI = require('../lib/video-ui.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P6Video'
  const SH = '[data-slot="shoot"] '
  const ui = UI(() => PL.page, SH)
  const ROOT = 'D:/demo-project'
  const PROJECT = { project_id: 'prj_' + '6a'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT], shoot: { revision: 1, state: { approvedRoots: [ROOT] } } }
  const COL = '[data-testid="media-column"]'
  const BAR = '[data-testid="frame-bar"]'
  const VEND = 'imgjob_' + 'b'.repeat(32)
  const STILL = `${ROOT}/pictures/still 1.png`
  const CLIP = `${ROOT}/clips/frames_00001.mp4`
  const FILES = (() => {
    const now = Date.now() / 1000
    const out = []
    for (let i = 0; i < 3; i++) out.push({ path: `${ROOT}/pictures/still ${i + 1}.png`, name: `still ${i + 1}.png`, kind: 'image', bytes: 600000 + i, modified: now - 3600 - i * 60 })
    for (let i = 0; i < 2; i++) out.push({ path: `${ROOT}/clips/frames_${String(i + 1).padStart(5, '0')}.mp4`, name: `frames_${String(i + 1).padStart(5, '0')}.mp4`, kind: 'video', bytes: 3000000 + i, modified: now - 7200 - i * 60, duration: 4.5, fps: 24, frame_count: 107, stream_count: 2 })
    return out
  })()
  const SEED = files => {
    window.__fake.mediaFiles = { 'D:/demo-project': files }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/demo-project/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      // The stored shot Hermes reads (continuo_project_state_read): every PUT /projects/state body, answered as the backend does.
      if (url === '/projects/state' && opts.method === 'PUT') { window.__fake.p6States = (window.__fake.p6States || []).concat([b.state]); return { revision: (b.expected_revision || 1) + 1, state: b.state } }
      if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 3) + 1 }
      return base(url, opts)
    }
  }
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const boot = async () => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
    PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify(FILES)})`] })
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
      window.__pickList = ['D:/demo-project']; window.hermesDesktop.selectPaths = async () => ['D:/demo-project']
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === 'shoot' }, null, { timeout: 6000 })
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
    const pick = require('./video-pick.cjs')(() => PL.page, SH)
    await pick.pickTarget('minimax-h3-frames-v1')
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#3a7fc0'; g.fillRect(0, 0, 160, 90)
      const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
    })
    if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-work"]:not([hidden])')), SH))) await page.click(SH + '[data-testid="fsh-tool-editor"]', { timeout: 3000 })
    await page.waitForSelector(SH + '[data-testid="fsh-work"]:not([hidden]) [data-testid="fsh-kf-track"]', { timeout: 5000 })
    await page.waitForFunction(([c, id, still]) => { const col = document.querySelector(c); return Boolean(col && col.querySelector(`[data-job-id="${id}"]`) && col.querySelector(`[data-job-id="${still}"]`)) }, [COL, VEND, STILL], { timeout: 9000 })
  }
  // Drag a column tile onto the keyframe lane at `frame`: the tile's own dragstart fills the DataTransfer.
  const dragTo = (id, frame) => page.evaluate(([c, s, id, frame]) => {
    const tile = [...document.querySelectorAll(c + ' [data-testid="media-col-item"]')].find(i => i.dataset.jobId === id)
    const btn = tile && tile.querySelector('button')
    const track = document.querySelector(s + '[data-testid="fsh-kf-track"]')
    const lane = document.querySelector(s + '[data-testid="fsh-kf-lane"]')
    const max = Number((document.querySelector(s + 'input[aria-label$="position in frames"]') || {}).max || 0)
    if (!btn || !track || !lane || !max) return { btn: Boolean(btn), track: Boolean(track), max }
    const dt = new DataTransfer()
    btn.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
    const l = lane.getBoundingClientRect(), r = track.getBoundingClientRect()
    const x = l.left + (frame / max) * l.width, y = r.bottom - 8
    for (const type of ['dragenter', 'dragover']) track.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }))
    const during = Boolean(document.querySelector(s + '[data-testid="fsh-kf-dropcell"]'))
    track.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }))
    return { types: [...dt.types], max, x: Math.round(x), during }
  }, [COL, SH, id, frame])
  // The last shot state the page stored for this project: what Hermes reads back.
  const stored = () => page.evaluate(() => { const l = (window.__fake.p6States || []).slice(-1)[0]; return ((l && l.keyframes) || []).map(k => [Number(k.frame), k.source]) })
  const storedHas = (pred, arg) => page.waitForFunction(([p, a]) => { const l = (window.__fake.p6States || []).slice(-1)[0]; return ((l && l.keyframes) || []).some(k => new Function('k', 'a', p)(k, a)) }, [pred, arg], { timeout: 6000 }).catch(() => {})
  const markers = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]), SH)
  const issue = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-issue"]'); return e && e.getClientRects().length ? e.textContent : '' }, SH)

  await boot()
  // (a) a generated picture from the column → staged like Use in Shoot → keyframe 1.
  // Changed by w20-vid (VID-079): on the untouched track the first picture fills the empty keyframe 1 (First · 0) at any
  // drop x (was: a new keyframe at the dropped frame 48 ±2 beside an empty First); exactly one keyframe, page + stored.
  // The dropped-frame rule stays asserted by 1b (the second picture at 96 ±2).
  const da = await dragTo(VEND, 48)
  await storedHas("return /\\.png$/i.test(k.source || '') && Number(k.frame) === 0", null)
  const sa = await stored()
  const ma = await markers()
  PL.step(Boolean(da.types && da.types.includes('application/x-fsh-bin') && sa.length === 1 && sa[0][0] === 0 && /\.png$/i.test(sa[0][1] || '') && ma.length === 1 && ma[0][0] === 0 && ma[0][1] === sa[0][1]), `${at} 1a: a generated picture dragged from the Media column onto the untouched track (x of frame 48) fills keyframe 1 at frame 0, page + stored state ${JSON.stringify({ da, sa, ma })}`)
  // (b) a picture FILE of the approved folder → the keyframe at the dropped frame, its own path.
  const db = await dragTo(STILL, 96)
  await storedHas('return k.source === a', STILL)
  const sb = await stored()
  const mb = await markers()
  const kb = sb.find(k => k[1] === STILL)
  PL.step(Boolean(kb && Math.abs(kb[0] - 96) <= 2 && mb.some(m => m[1] === STILL && m[0] === kb[0])), `${at} 1b: a picture file from the approved folder dragged from the Media column becomes the keyframe at the dropped frame (96 ±2) on the page and in the stored shot state ${JSON.stringify({ db, sb, mb })}`)
  const sk = sb.filter(k => k[1])
  PL.step(sk.length === 2 && sk.some(k => k[1] === STILL), `${at} 1b: the stored shot Hermes reads (continuo_project_state_read) names both pictures as keyframes ${JSON.stringify(sk)}`)
  await shot('p6-video-1-folder-keyframe-1600')
  // (c) a clip from the column → refused AT the drop spot (role=status), nothing under the prompt, gone again.
  const before = await stored()
  const dc = await dragTo(CLIP, 72)
  await page.waitForSelector(SH + '[data-testid="fsh-kf-refusal"]', { timeout: 3000 }).catch(() => {})
  const ref = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-kf-refusal"]'); const t = document.querySelector(s + '[data-testid="fsh-kf-track"]'); if (!e || !t) return null; const r = e.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { role: e.getAttribute('role'), text: e.textContent, frame: Number(e.dataset.frame), inside: r.left >= tr.left - 1 && r.right <= tr.right + 1 && r.top >= tr.top - 1 && r.bottom <= tr.bottom + 1 } }, SH)
  const under = await issue()
  await shot('p6-video-1-refused-clip-1600')
  PL.step(Boolean(ref && ref.role === 'status' && ref.text && Math.abs(ref.frame - 72) <= 2 && ref.inside && under === ''), `${at} 1c: a clip dropped on the keyframe lane is refused at the drop spot (role=status, frame 72 ±2, inside the lane), no red sentence under the prompt ${JSON.stringify({ dc, ref, under })}`)
  await page.waitForSelector(SH + '[data-testid="fsh-kf-refusal"]', { state: 'detached', timeout: 4000 }).catch(() => {})
  const gone = await page.evaluate(s => !document.querySelector(s + '[data-testid="fsh-kf-refusal"]'), SH)
  const after = await stored()
  PL.step(gone && JSON.stringify(after) === JSON.stringify(before) && (await issue()) === '', `${at} 1c: the refusal goes by itself and the keyframes are unchanged ${JSON.stringify({ gone, before, after })}`)

  // ---- Item 2 (VID-091/092): one time notation. Every position or length on the page is SMPTE at the model's fps;
  // the duration stands once next to the transport timecode; the keyframe overview row is hidden while the editor is open.
  const SMPTE = /^\d\d:\d\d:\d\d:\d\d$/
  const notation = () => page.evaluate(s => {
    const root = document.querySelector('[data-slot="shoot"]')
    const vis = e => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const bad = /\d+s \+ \d+f|Frame \d+ ·/
    const texts = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (bad.test(n.textContent) && vis(n.parentElement)) texts.push(n.textContent.trim())
    const attrs = [...root.querySelectorAll('[title],[aria-label],[aria-valuetext]')].map(e => [e.getAttribute('title') || '', e.getAttribute('aria-label') || '', e.getAttribute('aria-valuetext') || ''].join(' | ')).filter(t => bad.test(t))
    const q = sel => document.querySelector(s + sel)
    const keys = q('[data-testid="fsh-lane-keys"]')
    return { texts, attrs: attrs.slice(0, 6), nAttrs: attrs.length, tc: (q('[data-testid="fsh-timecode"]') || {}).textContent || '',
      ruler: [...document.querySelectorAll(s + '[data-testid="fsh-kf-rl"]')].filter(vis).map(e => e.textContent),
      insp: (q('[data-testid="fsh-kf-chosen"] [data-testid="fsh-kf-tc"]') || {}).textContent || '', inspFrame: Number((q('[data-testid="fsh-kf-chosen"] input[aria-label$="position in frames"]') || {}).value),
      fps: (q('[data-testid="fsh-kf-fps"]') || {}).textContent || '', keysRow: vis(keys) }
  }, SH)
  // select the folder keyframe so the inspector shows its position
  await page.click(SH + `[data-testid="fsh-kf-marker"][data-source="${STILL}"]`, { timeout: 3000 }).catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh-kf-chosen"]', { timeout: 3000 }).catch(() => {})
  for (const w of [1600, 840]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 })
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="fsh-kf-tl"]'); return t && Number(t.dataset.laidW) === t.clientWidth }, SH, { timeout: 3000 }).catch(() => {})
    const n = await notation()
    PL.step(n.texts.length === 0 && n.nAttrs === 0, `${at} 2 ${w}: no "5s + 03f" / "Frame N ·" anywhere on the page (text, title, aria-label) ${JSON.stringify(n)}`)
    PL.step(n.tc === '00:00:00:00 / 5 s 04 f', `${at} 2 ${w}: the transport shows the position (SMPTE at 24 fps) and once the length ("00:00:00:00 / 5 s 04 f" for 5 s H3, 124 f; Design change w39-p2-video (not a weakened check): the transport's total is the take's LENGTH (frames as "4 s 11 f"), the position stays SMPTE) ${JSON.stringify(n.tc)}`)
    PL.step(n.ruler.length >= 2 && n.ruler.every(t => SMPTE.test(t)) && SMPTE.test(n.insp) && n.insp === `00:00:${String(Math.floor(n.inspFrame / 24)).padStart(2, '0')}:${String(n.inspFrame % 24).padStart(2, '0')}` && !/\d\d:\d\d/.test(n.fps), `${at} 2 ${w}: ruler and keyframe inspector in SMPTE (the selected keyframe's frame at 24 fps); the keyframe bar does not repeat the duration ${JSON.stringify({ ruler: n.ruler, insp: n.insp, fps: n.fps })}`)
    PL.step(!n.keysRow, `${at} 2 ${w}: the keyframe overview row is hidden while the keyframe editor is open ${JSON.stringify(n.keysRow)}`)
    await shot(`p6-video-2-notation-${w}`)
  }

  // ---- Item 3 (VID-038/042, decision 6): Continue from this take is inline. A paired local H3 take: Continue puts it
  // in the IN window under the viewer (it plays there, ±1 frame moves exactly one frame), the model stays H3 (Extend),
  // Prepend keeps the take, Generate sends the Extend target with that take as its source.
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => {
    window.__p6c = { bySub: {} }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/submit' && body.provider_id === 'comfyui-local') {
        const r = await base(url, opts)
        if (r && r.details && window.__fake.shootJobs[r.details.id]) { window.__fake.shootJobs[r.details.id].fail = false; window.__p6c.bySub[r.details.id] = JSON.parse(JSON.stringify(body)) }
        return r
      }
      const r = await base(url, opts)
      if (url === '/poll' && r && r.details && r.details.status === 'ready' && window.__p6c.bySub[body.id]) {
        const sub = window.__p6c.bySub[body.id]
        const relation = sub.target_id === 'minimax-h3-extend-mctx-v1' ? 'extends' : 'root'
        const mctx = { self_id: (relation === 'root' ? 'a' : 'e').repeat(64), parent_id: '', parents: [], relation, pins: [], width: 960, height: 544, delivered_frames: 124, seams: {} }
        return { ...r, details: { ...r.details, mctx_state: 'paired', mctx, motion_activity: 4.3, frozen: false } }
      }
      return r
    }
  })
  const subs = () => page.evaluate(() => window.__fake.shootSubmits.length)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull lifts off the harbour wall.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n0 = await subs()
  await page.click(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n && Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), n0, { timeout: 25000 })
  await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 }).catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh-continue-take"]', { timeout: 6000 }).catch(() => {})
  const offer = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-continue-take"]'); return b ? { text: b.textContent, disabled: b.disabled } : null }, SH)
  await page.click(SH + '[data-testid="fsh-continue-take"]', { timeout: 3000 }).catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh-in"] video', { timeout: 5000 }).catch(() => {})
  await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-in"] video'); return v && v.readyState >= 1 }, SH, { timeout: 5000 }).catch(() => {})
  const inw = () => page.evaluate(s => {
    const w = document.querySelector(s + '[data-testid="fsh-in"]')
    const target = (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value || ''
    if (!w) return { target }
    const v = w.querySelector('video'), box = document.querySelector(s + '[data-testid="fsh-box"]')
    return { path: w.dataset.path, pos: Number(w.dataset.pos), out: Number(w.dataset.out), src: v ? v.currentSrc || v.getAttribute('src') || '' : '', t: v ? v.currentTime : -1, paused: v ? v.paused : null,
      tc: (w.querySelector('[data-testid="fsh-in-tc"]') || {}).textContent || '', outText: (w.querySelector('[data-testid="fsh-in-out"]') || {}).textContent || '',
      under: Boolean(box && w.getBoundingClientRect().top >= box.getBoundingClientRect().bottom - 1), dialog: Boolean(document.querySelector('[role="dialog"]')), target }
  }, SH)
  const c0 = await inw()
  // the Model / Direction controls sit on the Shot tab
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 }).catch(() => {})
  await page.waitForSelector(SH + '[data-testid="fsh-target"]', { timeout: 3000 }).catch(() => {})
  c0.target = (await inw()).target
  PL.step(Boolean(offer && !offer.disabled && c0.path && /\.mp4$/.test(c0.path) && /fsh\.local/.test(c0.src) && c0.under && !c0.dialog && c0.target === 'minimax-h3-extend-mctx-v1'),
    `${at} 3: Continue from this take puts the take in the IN window under the viewer (no popup), the model stays H3 (Extend) ${JSON.stringify({ offer, c0 })}`)
  PL.step(c0.out === 123 && c0.pos === 123 && c0.tc === '00:00:05:03 / 00:00:05:03' && c0.outText === 'IN 00:00:05:03', `${at} 3: OUT is the take's last frame (Extend holds the tail), SMPTE at 24 fps ${JSON.stringify(c0)}`)
  await page.click(SH + '[data-testid="fsh-in-play"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-in"] video'); const b = document.querySelector(s + '[data-testid="fsh-in-play"]'); return v && !v.paused && b && b.getAttribute('aria-pressed') === 'true' }, SH, { timeout: 4000 }).catch(() => {})
  const playing = await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-in"] video'); const b = document.querySelector(s + '[data-testid="fsh-in-play"]'); return { paused: v ? v.paused : null, pressed: b ? b.getAttribute('aria-pressed') : null } }, SH)
  PL.step(playing.paused === false && playing.pressed === 'true', `${at} 3: Play plays the take in the IN window ${JSON.stringify(playing)}`)
  await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-in-scrub"]'); if (!r) return; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '60'); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) }, SH)
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.pos) === 60 }, SH, { timeout: 3000 }).catch(() => {})
  const p60 = await inw()
  await page.click(SH + '[data-testid="fsh-in-back"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.pos) !== 60 }, SH, { timeout: 3000 }).catch(() => {})
  const p59 = await inw()
  await page.click(SH + '[data-testid="fsh-in-fwd"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.pos) === 60 }, SH, { timeout: 3000 }).catch(() => {})
  await page.click(SH + '[data-testid="fsh-in-fwd"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.pos) === 61 }, SH, { timeout: 3000 }).catch(() => {})
  const p61 = await inw()
  PL.step(p60.pos === 60 && p59.pos === 59 && p61.pos === 61 && p59.paused === true && Math.abs(p59.t - 59.5 / 24) < 1e-3 && Math.abs(p61.t - 61.5 / 24) < 1e-3 && p59.tc === '00:00:02:11 / 00:00:05:03',
    `${at} 3: back / forward 1 frame in the IN window move exactly one frame (60 → 59 → 61, video time at the frame centre, SMPTE) ${JSON.stringify({ p60, p59, p61 })}`)
  await shot('p6-video-3-continue-inline-1600')
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 }).catch(() => {})
  await page.click(SH + '[data-testid="fsh-direction"] [data-direction="prepend"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-prepend-mctx-v1', SH, { timeout: 3000 }).catch(() => {})
  const cp = await inw()
  PL.step(cp.target === 'minimax-h3-prepend-mctx-v1' && cp.path === c0.path && cp.out === 0, `${at} 3: Prepend keeps the take in the IN window (OUT = its first frame) ${JSON.stringify(cp)}`)
  await page.click(SH + '[data-testid="fsh-direction"] [data-direction="extend"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-extend-mctx-v1', SH, { timeout: 3000 }).catch(() => {})
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull glides over the boats.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n1 = await subs()
  await page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n1, { timeout: 8000 }).catch(() => {})
  const sub = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  PL.step(Boolean(sub && sub.target_id === 'minimax-h3-extend-mctx-v1' && sub.provider_id === 'comfyui-local' && sub.args && sub.args.source === c0.path && !('input_video' in sub.args)),
    `${at} 3: Generate sends the local Extend target with the take in the IN window as its source (no trimmed copy) ${JSON.stringify(sub && { t: sub.target_id, p: sub.provider_id, args: sub.args })}`)
}
