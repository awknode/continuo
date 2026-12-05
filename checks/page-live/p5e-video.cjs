'use strict'
// Lane p5e-vid (charter Video decision 11, maintainer review; rows VID-050/084/085/086/088/089/057), run with --only P5eVideo.
// The empty Video page is a calm viewer, not a form: one fact line "Local · ~2 min · Take N" under Generate, a word
// counter only when the prompt has words, a black frameless viewer with icon transport and SMPTE timecode, lanes only
// with content, keyframes as picture slots with drag-drop, no "More" pseudo-section. No waits for time: every step
// waits for its result (DOM attribute, stored state, the end of CSS transitions).
const UI = require('../lib/video-ui.cjs')
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const page = PL.page
  const errors0 = PL.errors.length
  const ui = UI(() => PL.page, SH)
  const BASE = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
  const open = async seed => {
    // Leave the previous page before seeding (maintainer review, P5Vid race): a mounted page's debounced save could write
    // the previous shot over the seed.
    await page.goto('about:blank')
    PL.savedStorage = { ...seed }
    PL.shootLive = true
    await PL.install('full')
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }

  // ---- Item 1: the fact line under Generate and the word counter.
  await page.setViewportSize({ width: 1600, height: 1000 })
  await open(BASE)
  const f0 = await ui.factLine()
  // Design change w39-face 2 (not a weakened check): GEM-220, the footer matches Image's: no place, no time on the line
  // (the time is its tooltip); the line is exactly "Take N", N = takes + 1.
  const t0 = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-foot-line"]') || {}).title || '', SH)
  PL.step(/^Take \d+$/.test(f0.text) && f0.where === '' && !/Local|about|~|\s-\s/.test(f0.text) && f0.next === `Take ${f0.takes + 1}` && /^Local · Usually (about )?\d+(–\d+)? min · Take \d+$/.test(t0),
    `P5eVideo 1: under Generate exactly "Take N" (N = takes + 1); place and usual time only in its tooltip ${JSON.stringify({ ...f0, title: t0 })}`)
  const c0 = await ui.wordCounter()
  PL.step(c0 === '', `P5eVideo 1: an empty prompt shows no word counter (no "0 words") ${JSON.stringify(c0)}`)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'A slow dolly in')
  await page.waitForFunction(s => /4 words/.test((document.querySelector(s + '[data-testid="fsh-count"]') || {}).textContent || ''), SH, { timeout: 3000 }).catch(() => {})
  const c1 = await ui.wordCounter()
  PL.step(c1 === '4 words', `P5eVideo 1: a prompt with words shows "N words" ${JSON.stringify(c1)}`)
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '')
  await page.waitForFunction(s => !document.querySelector(s + '[data-testid="fsh-count"]'), SH, { timeout: 3000 }).catch(() => {})
  await shot('p5e-video-1-fact-line-1600')

  // ---- Item 2: the empty viewer is black and frameless; head = shot + spec; transport = square glyph buttons + SMPTE, disabled.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-elevated:#ffffff;--background:#ffffff;--foreground:#17171a;color-scheme:light}'
  const theme = light => page.evaluate(([on, css]) => { let s = document.getElementById('p5ev-light'); if (on && !s) { s = document.createElement('style'); s.id = 'p5ev-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove(); return Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))) }, [light, LIGHT])
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h })
    for (const light of [false, true]) {
      await theme(light)
      await page.waitForFunction(([s, ww]) => { const b = document.querySelector(s + '[data-testid="fsh-box"]'); return b && Math.abs(window.innerWidth - ww) < 2 && b.getClientRects().length > 0 }, [SH, w], { timeout: 3000 }).catch(() => {})
      const v = await ui.viewer()
      const tag = `${w} ${light ? 'light' : 'dark'}`
      PL.step(v.box && v.box.state === 'empty' && (v.box.style === 'none' || v.box.width === 0) && /^rgb\(0, 0, 0\)$/.test(v.box.bg),
        `P5eVideo 2 ${tag}: no take = a black viewer with no frame and no dashed box ${JSON.stringify(v.box)}`)
      PL.step(v.words.length === 0 && v.attrs.length === 0, `P5eVideo 2 ${tag}: no "−1f" / "+1f" / "0:00.00" anywhere on the page (text, title, aria-label); no "no take shown" in the transport ${JSON.stringify([v.words, v.attrs])}`)
      const ids = v.btns.map(b => b.id)
      PL.step(['fsh-idle-play', 'fsh-idle-back', 'fsh-idle-fwd'].every(id => ids.includes(id)) && v.btns.every(b => b.svg && b.text === '' && b.disabled && Math.abs(b.w - b.h) <= 1 && b.h >= 24) && (v.btns.find(b => b.id === 'fsh-idle-back') || {}).title === 'Back 1 frame (←) · No take to play' /* Design change w36-disabled 1 Video (not a weakened check): an off control is aria-disabled, focusable, and names why */,
        `P5eVideo 2 ${tag}: transport = square glyph buttons (play, back 1 frame, forward 1 frame), no words, disabled without a take, tooltip "Back 1 frame (←)" ${JSON.stringify(v.btns)}`)
      PL.step(v.tc === '00:00:00:00 / 5 s 04 f' /* Design change w39-p2-video 4e9dfd27 (not a weakened check): the position stays SMPTE, the total is the take's LENGTH (124 f = "5 s 04 f"), as P8Video item 4 pins */, `P5eVideo 2 ${tag}: SMPTE position 00:00:00:00 and once the length (p6-vid VID-091; 4e9dfd27: 00:00:00:00 / 5 s 04 f) ${JSON.stringify(v.tc)}`)
      PL.step(v.shot === 'Shot' && /^\d+(\.\d+)? s · \d+:\d+( · [\d.]+ MP)?$/.test(v.spec), `P5eVideo 2 ${tag}: the viewer head is the shot name and its spec ("Shot  5 s · 16:9 · 1 MP") ${JSON.stringify([v.shot, v.spec])}`)
      await shot(`p5e-video-2-empty-viewer-${w}-${light ? 'light' : 'dark'}`)
    }
    await theme(false)
  }
  await page.setViewportSize({ width: 1600, height: 1000 })

  // ---- Item 3: lanes only with content; the keyframe lane is picture slots; drag-drop sets a keyframe at the dropped frame.
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  await pick.pickTarget('minimax-h3-frames-v1')
  await page.evaluate(() => {
    // w39-p4-sdk: a picture dropped from outside Hermes has no location in the SDK: it is imported from its bytes
    // (one job per file name here) and staged for Video; the keyframe holds the staged path (fake stage route).
    const S = window.__fake, prev = window.fakeRest
    S.p5eImports = []
    const JOBS = { 'gull.png': 'imgjob_' + '0'.repeat(28) + 'a5e1', 'tern.png': 'imgjob_' + '0'.repeat(28) + 'a5e2' }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/projects/image-producer/import') {
        S.p5eImports.push({ file_name: body.file_name || null, path: body.path || null, bytes: body.data_b64 ? body.data_b64.length : 0 })
        return { schema: 'studio.image-producer-operation/1', kind: 'image_import_result', owner_scope: body.owner_scope, operation_id: body.operation_id, image_producer_job_id: JOBS[body.file_name] || JOBS['gull.png'], state: 'published', replayed: false, width: 160, height: 90, imported: { file_name: body.file_name }, render_spec: null }
      }
      return prev(url, opts)
    }
    const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#3a7fc0'; g.fillRect(0, 0, 160, 90)
    const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
  })
  if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-work"]:not([hidden])')), SH))) await page.click(SH + '[data-testid="fsh-tool-editor"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-work"]:not([hidden]) [data-testid="fsh-kf-track"]', { timeout: 5000 })
  const l0 = await ui.lanes()
  PL.step(JSON.stringify(l0.lanes) === '[]', `P5eVideo 3: without a take or a sound track the strip has no lane while the keyframe editor is open (no empty Take / Audio box; p6-vid VID-092: no overview row above the open editor) ${JSON.stringify(l0)}`)
  PL.step(l0.framedText.length === 0 && l0.danger === 0 && l0.dashed.length === 0, `P5eVideo 3: the keyframe lane has no framed text buttons ("Add images" / "Add keyframe" / "Choose picture"), no red-outlined Remove, no dashed box ${JSON.stringify(l0)}`)
  PL.step(l0.cards.length >= 1 && l0.cards.every(c => c.pic && c.cap && /\d+$/.test(c.cap) && c.picW > c.picH), `P5eVideo 3: each keyframe is a picture-shaped cell with its frame number under / on it ${JSON.stringify(l0.cards)}`)
  // drag a picture over the lane: the drop cell appears only while dragged, at the frame under the pointer
  const tb = await page.locator(SH + '[data-testid="fsh-kf-track"]').boundingBox()
  const geo = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="fsh-kf-lane"]').getBoundingClientRect(); return { l: l.left, w: l.width } }, SH)
  const maxF = await page.evaluate(s => Number((document.querySelector(s + 'input[aria-label$="position in frames"]') || {}).max || 0), SH)
  const want = 72, x = geo.l + (want / maxF) * geo.w, y = tb.y + tb.height - 8
  const before = await ui.dropCell()
  const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'gull.png', { type: 'image/png' })); return d })
  await page.dispatchEvent(SH + '[data-testid="fsh-kf-track"]', 'dragenter', { dataTransfer: dt, clientX: x, clientY: y })
  await page.dispatchEvent(SH + '[data-testid="fsh-kf-track"]', 'dragover', { dataTransfer: dt, clientX: x, clientY: y })
  await page.waitForSelector(SH + '[data-testid="fsh-kf-dropcell"]', { timeout: 3000 }).catch(() => {})
  const during = await ui.dropCell()
  await shot('p5e-video-3-drop-target-1600')
  await page.dispatchEvent(SH + '[data-testid="fsh-kf-track"]', 'drop', { dataTransfer: dt, clientX: x, clientY: y })
  await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png'), SH, { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(() => ((window.__storage.console || {}).keyframes || []).some(k => k.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png'), null, { timeout: 5000 }).catch(() => {})
  const after = await ui.dropCell()
  const placed = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]), SH)
  const stored = await page.evaluate(() => ((window.__storage.console || {}).keyframes || []).map(k => [Number(k.frame), k.source]))
  PL.step(!before && during && Math.abs(during.frame - want) <= 1 && during.w > during.h && !after, `P5eVideo 3: the drop target appears only while a picture is dragged over the lane (picture-shaped, at frame ${want}) and goes after the drop ${JSON.stringify({ before, during, after })}`)
  // Changed by w20-vid (VID-079): on the untouched track the first picture fills the empty keyframe 1 (First · 0),
  // never a new keyframe beside an empty First; the second picture lands at the dropped frame (the old assertion,
  // now on the second drop), on the page and in the stored shot state Hermes reads.
  const dt2 = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'tern.png', { type: 'image/png' })); return d })
  for (const type of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent(SH + '[data-testid="fsh-kf-track"]', type, { dataTransfer: dt2, clientX: x, clientY: y })
  await page.waitForFunction(() => ((window.__storage.console || {}).keyframes || []).some(k => k.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e20000000000000000000000000000a5e2.png'), null, { timeout: 5000 }).catch(() => {})
  const placed2 = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]), SH)
  const stored2 = await page.evaluate(() => ((window.__storage.console || {}).keyframes || []).map(k => [Number(k.frame), k.source]))
  const at = (placed2.find(p => p[1] === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e20000000000000000000000000000a5e2.png') || [])[0]
  const p5eImp = await page.evaluate(() => window.__fake.p5eImports.slice())
  PL.step(p5eImp.length === 2 && p5eImp.every(i => !i.path && i.bytes > 0) && JSON.stringify(p5eImp.map(i => i.file_name)) === '["gull.png","tern.png"]' && JSON.stringify(placed) === '[[0,"C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png"]]' && JSON.stringify(stored) === '[[0,"C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png"]]' && placed2.length === 2 && placed2.some(p => p[0] === 0 && p[1] === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png') && at !== undefined && Math.abs(at - want) <= 1 && stored2.some(k => k[1] === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e20000000000000000000000000000a5e2.png' && k[0] === at),
    `P5eVideo 3: the first dropped picture (imported from its bytes and staged for Video, w39-p4-sdk) fills keyframe 1 (frame 0), the second becomes the keyframe at the dropped frame, on the page and in the stored shot state Hermes reads ${JSON.stringify({ placed, stored, placed2, stored2 })}`)
  // the context menu: right-click a picture → Choose picture… / Remove keyframe; right-click the free track → Add keyframe at frame N
  const card = page.locator(SH + '[data-testid="fsh-kf-marker"][data-source="C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png"]')
  await card.click({ button: 'right' })
  await page.waitForSelector(SH + '[data-testid="fsh-kf-menu"]', { timeout: 3000 }).catch(() => {})
  const m1 = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-menu"] [role=menuitem]')].map(b => [b.dataset.cmd, b.textContent]), SH)
  await shot('p5e-video-3-context-menu-1600')
  await page.click(SH + '[data-testid="fsh-kf-menu"] [data-cmd="remove"]')
  await page.waitForFunction(() => !((window.__storage.console || {}).keyframes || []).some(k => k.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png'), null, { timeout: 5000 }).catch(() => {})
  const gone = await page.evaluate(s => ({ page: [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png'), stored: ((window.__storage.console || {}).keyframes || []).some(k => k.source === 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/0000000000000000000000000000a5e10000000000000000000000000000a5e1.png'), menu: Boolean(document.querySelector(s + '[data-testid="fsh-kf-menu"]')) }), SH)
  PL.step(JSON.stringify(m1.map(m => m[0])) === '["pick","remove"]' && !gone.page && !gone.stored && !gone.menu, `P5eVideo 3: right-click a keyframe → Choose picture… / Remove keyframe; Remove removes it on the page and in the stored state ${JSON.stringify({ m1, gone })}`)
  await page.evaluate(() => { window.__pickList = ['D:/p5e/quay.png']; window.hermesDesktop.selectPaths = async () => window.__pickList })
  await page.mouse.click(geo.l + (100 / maxF) * geo.w, tb.y + tb.height - 8, { button: 'right' })
  await page.waitForSelector(SH + '[data-testid="fsh-kf-menu"] [data-cmd="add"]', { timeout: 3000 }).catch(() => {})
  const m2 = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-menu"] [role=menuitem]')].map(b => [b.dataset.cmd, b.textContent]), SH)
  await page.click(SH + '[data-testid="fsh-kf-menu"] [data-cmd="add"]', { timeout: 3000 }).catch(() => {})
  await page.waitForFunction(() => ((window.__storage.console || {}).keyframes || []).some(k => k.source === 'D:/p5e/quay.png'), null, { timeout: 5000 }).catch(() => {})
  const addAt = await page.evaluate(() => ((window.__storage.console || {}).keyframes || []).filter(k => k.source === 'D:/p5e/quay.png').map(k => Number(k.frame)))
  PL.step(m2.length && /^Add keyframe at frame \d+$/.test(m2[0][1]) && addAt.length === 1 && Math.abs(addAt[0] - Number(m2[0][1].replace(/\D+/g, ''))) <= 0, `P5eVideo 3: right-click the free lane → "Add keyframe at frame N" adds the chosen picture there ${JSON.stringify({ m2, addAt })}`)

  // ---- Width sweep (BRIEF 4a.6): 496–1920 px in 40 px steps plus the artist's split width 840, keyframe track open:
  // no horizontal page scroll, viewer head / transport / fact line / keyframe bar not clipped, nothing overlaps in the transport.
  const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
  const bad = []
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 }).catch(() => {})
    // Owner: the keyframe cards are placed from the lane width the ResizeObserver reported (one render later than the
    // viewport): wait until every keyframe lane is laid out for its current width, then measure.
    await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-tl"]')].every(e => Number(e.dataset.laidW) === e.clientWidth), SH, { timeout: 3000 }).catch(() => {})
    const m = await ui.sweep()
    const ok = !m.hscroll && m.clipped.length === 0 && m.overlap.length === 0 && m.outside.length === 0
    if (!ok) bad.push({ w, ...m })
    PL.step(ok, `P5eVideo sweep ${w}: no page scroll, nothing clipped (viewer head, transport, fact line, keyframe bar), no overlap in the transport, nothing outside the stage ${JSON.stringify(m)}`)
    if (w === 840) await shot('p5e-video-sweep-840')
  }
  await page.setViewportSize({ width: 1600, height: 1000 })

  PL.step(PL.errors.length === errors0, `P5eVideo: no page errors ${JSON.stringify(PL.errors.slice(errors0))}`)
}
