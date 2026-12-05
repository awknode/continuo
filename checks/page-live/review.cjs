'use strict'
// Film Suite page-live section Review (run alone with --only Review), lane w5-review item 1: Take A/B on the
// Video page's Take tab. Two takes are generated (fake /submit + /poll); their files are the frame-numbered
// H.264 fixtures checks/fixtures/timeline/tl-green.mp4 and tl-red.mp4 (frame number as 8 bits in the top band),
// so a pixel read of each <video> proves which frame it presents. Measured: stepping (←/→ and the buttons) the
// two presented frames differ by 0; while playing by <= 1 (sampled every animation frame); \ toggles A|B; loop
// IN-OUT returns to IN; Blind hides the names until Prefer; the decision body equals the agent's
// continuo_review_decide body; a note becomes a mark on the shot's track; a comparison Hermes started
// (continuo_review_start by hermes) is offered with Open. The /projects/review/* routes are faked with the
// answers of routes/projects/review_1.py (pinned by tests/backend/test_take_review.py).
const path = require('path')
module.exports = PL => async () => {
  const page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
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
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, R = window.__rv
      if (url === '/poll' && window.__fake && window.__fake.shootJobs[body.id]) window.__fake.shootJobs[body.id].fail = false
      // w6-link: the project's Media marks (feed_1.py /media/marks/read); a take assigned to a Script shot carries shot:<id>.
      if (R && url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: body.owner_scope, exists: true, revision: 1, updated_at: null, items: JSON.parse(JSON.stringify(R.marks || {})) }
      if (R && url.startsWith('/projects/review/')) {
        R.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        const sha = id => (id.includes('1111') ? 'a' : 'b').repeat(64)
        if (url === '/projects/review/start') {
          const t = body.takes.map(x => ({ id: x.id, label: x.label, sha256: sha(x.id) })); if (body.blind && R.swap) t.reverse()
          const c = { schema: 'studio.take-review/1', kind: 'comparison', comparison_id: 'cmp_' + String(R.list.length + 1).repeat(32).slice(0, 32), shot: body.shot, blind: body.blind, by: body.by, at: 1, a: t[0], b: t[1], picked: body.takes.map(x => x.id), notes: [], decision: null }
          R.list.unshift(c); return JSON.parse(JSON.stringify({ comparison: c }))
        }
        if (url === '/projects/review/read') return JSON.parse(JSON.stringify({ schema: 'studio.take-review/1', project_id: body.project_ref.project_id, comparisons: R.list, open: R.list.filter(c => !c.decision).map(c => c.comparison_id), decisions: R.list.filter(c => c.decision).map(c => c.decision) }))
        const c = R.list.find(x => x.comparison_id === body.comparison_id)
        if (!c) return { error: { code: 'comparison_unknown', message: 'That comparison is not in this project.' } }
        if (url === '/projects/review/note') { const n = { note_id: 'nte_' + c.notes.length, frame: body.frame, text: body.text, by: body.by, at: 2 }; c.notes.push(n); return { note: { ...n, kind: 'note', comparison_id: c.comparison_id } } }
        if (url === '/projects/review/decide') { if (c.decision) return { error: { code: 'already_decided', message: 'decided' } }
          const k = c[body.chosen]; c.decision = { kind: 'decision', comparison_id: c.comparison_id, take_ids: [c.a.id, c.b.id], sha256: [c.a.sha256, c.b.sha256], blind: c.blind, chosen_slot: body.chosen, chosen: k.id, chosen_sha256: k.sha256, notes: c.notes.map(n => ({ frame: n.frame, text: n.text, by: n.by })), by: body.by, at: 3 }; return { decision: c.decision } }
      }
      return base(url, opts)
    }
  }
  const tap = sel => page.click(sel, { timeout: 3000 }).catch(() => null)
  const settle = (ms = 400) => page.waitForTimeout(ms)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  const errors0 = PL.errors.length

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', { before: [CORS, FAKE] })
  await page.unroute(RX).catch(() => {}); await page.route(RX, fixture)
  await PL.decideNoProject()
  await page.evaluate(() => { window.__rv = { calls: [], list: [], swap: true } })
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 551 }) }, PROJECT); await settle(900)
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})
  const generate = async (n, text) => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text).catch(() => null)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await tap(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length >= n, n, { timeout: 25000 }).catch(() => {})
    await page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
    await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="done"]').length >= n, [SH, n], { timeout: 25000 }).catch(() => {})
    await settle(600)
  }
  // The local H3 target declares no submit interval (FLUX waits 63 s between takes).
  await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('comfyui-local'); await settle(500)
  await generate(1, '[Shot 3] The red boat slips out of the harbour.')
  await generate(2, '[Shot 3] The red boat slips out of the harbour, slower.')
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await settle(300)
  const takes = await page.evaluate(() => Object.entries(window.__fake.shootJobs).map(([id, j]) => [id, j.state]))
  const btn = await page.$(SH + '[data-testid="review-compare"]')
  const btnState = btn ? await btn.evaluate(b => ({ disabled: b.disabled, title: b.title })) : null
  PL.step(Boolean(btn) && !btnState.disabled, `Review: the Take tab offers Compare… with two finished takes ${JSON.stringify(takes)} ${JSON.stringify(btnState)}`)
  if (!btn) return

  // w6-link item 4: take B is assigned to Script shot sh-0a1b2c3d (Media mark): the review records that shot.
  await page.evaluate(ids => { window.__rv.marks = Object.fromEntries(ids.map(id => [id, { tags: ['dawn', 'shot:sh-0a1b2c3d'] }])) }, takes.map(t => t[0]))
  await page.evaluate(() => window.__emit && window.__emit('media.changed', {})); await settle(500)
  // 1) Blind comparison: names hidden until Prefer; backend shuffled (fake swaps); labels show only A / B.
  await tap(SH + '[data-testid="review-compare"]'); await settle(200)
  await page.check(SH + '[data-testid="review-blind"]').catch(() => null)
  await tap(SH + '[data-testid="review-start"]')
  await page.waitForSelector('[data-testid="review-view"]', { timeout: 5000 }).catch(() => {})
  const ready = () => page.waitForFunction(() => { const v = [...document.querySelectorAll('[data-testid="review-view"] video')]; return v.length === 2 && v.every(e => e.readyState >= 2 && !e.seeking) }, null, { timeout: 8000 }).catch(() => {})
  await ready(); await settle(500)
  const labels = () => page.evaluate(() => ['a', 'b'].map(s => (document.querySelector(`[data-testid="review-label-${s}"]`) || {}).textContent || ''))
  const blindLabels = await labels()
  const startBody = await page.evaluate(() => window.__rv.calls.find(c => c.url === '/projects/review/start').body)
  PL.step(blindLabels.join('|') === 'A|B' && startBody.blind === true && startBody.takes.length === 2 && startBody.by === 'artist',
    `Review blind: the panes read only "A" and "B" (${JSON.stringify(blindLabels)}); the start body = continuo_review_start ${JSON.stringify(startBody)}`)

  // Frames presented by each video: the fixture's 8 frame bits in the top band.
  const SAMPLE = () => {
    const c = window.__rvc || (window.__rvc = document.createElement('canvas')); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true })
    const out = {}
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
  const steps = []
  const keyStep = async key => { await page.keyboard.press(key); await page.waitForFunction(() => { const v = [...document.querySelectorAll('[data-testid="review-view"] video')]; return v.every(e => !e.seeking) }, null, { timeout: 3000 }).catch(() => {}); await settle(160); steps.push(await page.evaluate(SAMPLE)) }
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  for (let i = 0; i < 10; i++) await keyStep('ArrowRight')
  for (let i = 0; i < 3; i++) await keyStep('ArrowLeft')
  await tap('[data-testid="review-next"]'); await settle(250); steps.push(await page.evaluate(SAMPLE))
  const stepDiff = Math.max(...steps.map(s => Math.abs(s.a - s.b)))
  const stepClock = steps.every(s => s.a === s.clock)
  PL.step(stepDiff === 0 && stepClock && steps[9].clock === 10 && steps[12].clock === 7 && steps[13].clock === 8,
    `Review step: A and B present the same frame on every step (max diff ${stepDiff} frames, frame = clock ${stepClock}) ${JSON.stringify(steps.map(s => `${s.clock}:${s.a}/${s.b}`))}`)
  await shot('review-blind-split-dark-1600')

  // 2) Playing: both follow one clock; sampled on every animation frame for ~1.2 s.
  await page.evaluate(() => document.querySelector('[data-testid="review-view"]').__reviewClock.seek(0))
  await settle(300)
  await page.keyboard.press(' ')
  const play = await page.evaluate(SAMPLE => new Promise(resolve => {
    const fn = new Function('return (' + SAMPLE + ')()')
    const rows = []; const t0 = performance.now()
    const tick = () => { rows.push(fn()); if (performance.now() - t0 < 1200) requestAnimationFrame(tick); else resolve(rows) }
    requestAnimationFrame(tick)
  }), SAMPLE.toString())
  await page.keyboard.press(' '); await settle(300)
  const playDiff = Math.max(...play.map(r => Math.abs(r.a - r.b)))
  const moved = new Set(play.map(r => r.a)).size
  PL.step(playDiff <= 1 && moved >= 10, `Review play: while playing the two presented frames differ by <= 1 (max ${playDiff} over ${play.length} samples, ${moved} distinct frames shown)`)

  // 3) Loop IN-OUT: IN at 4, OUT at 12, play: the clock returns to IN and stays inside.
  await page.evaluate(() => document.querySelector('[data-testid="review-view"]').__reviewClock.seek(4)); await settle(200)
  await page.keyboard.press('i')
  await page.evaluate(() => document.querySelector('[data-testid="review-view"]').__reviewClock.seek(12)); await settle(200)
  await page.keyboard.press('o')
  await page.keyboard.press(' ')
  const loop = await page.evaluate(() => new Promise(resolve => { const rows = []; const t0 = performance.now(); const tick = () => { rows.push(Number(document.querySelector('[data-testid="review-view"]').dataset.frame)); if (performance.now() - t0 < 1500) requestAnimationFrame(tick); else resolve(rows) }; requestAnimationFrame(tick) }))
  await page.keyboard.press(' '); await settle(200)
  const wrapped = loop.some((f, i) => i > 0 && f < loop[i - 1])
  PL.step(wrapped && loop.every(f => f >= 4 && f <= 12) && Boolean(await page.$('[data-testid="review-range"]')),
    `Review loop: IN 4 - OUT 12 plays inside the range and returns to IN (${loop.length} reads, min ${Math.min(...loop)}, max ${Math.max(...loop)}, wrapped ${wrapped})`)

  // 4) \ toggles: one picture, A then B.
  const shown = []
  for (let i = 0; i < 3; i++) { await page.keyboard.press('\\'); await settle(120); shown.push(await page.evaluate(() => { const v = document.querySelector('[data-testid="review-view"]'); return v.dataset.mode + ':' + v.dataset.shown + ':' + ['a', 'b'].filter(s => getComputedStyle(document.querySelector(`[data-testid="review-pane-${s}"]`)).visibility === 'visible').join('') })) }
  PL.step(shown.join(' ') === 'toggle:a:a toggle:b:b toggle:a:a', `Review \\: the key switches to one picture and toggles A|B (${shown.join(' ')})`)
  const sound = await page.evaluate(() => ['a', 'b'].map(s => document.querySelector(`[data-testid="review-video-${s}"]`).muted))
  PL.step(sound[0] === false && sound[1] === true, `Review sound: one source plays (A's own sound without a shot sound file; B muted) ${JSON.stringify(sound)}`)
  await tap('[data-testid="review-mode-split"]'); await settle(200)

  // 5) Note on a frame -> a mark on the shot's track; the body is the agent's continuo_review_note body.
  await page.evaluate(() => document.querySelector('[data-testid="review-view"]').__reviewClock.seek(9)); await settle(250)
  await page.fill('[data-testid="review-note-text"]', 'Hand pops at the cut')
  await page.keyboard.press('Enter'); await settle(300)
  const noteBody = await page.evaluate(() => (window.__rv.calls.find(c => c.url === '/projects/review/note') || {}).body)
  const markF = await page.evaluate(() => [...document.querySelectorAll('[data-testid="review-mark"]')].map(m => Number(m.dataset.frame)))
  PL.step(noteBody && noteBody.frame === 9 && noteBody.text === 'Hand pops at the cut' && markF.join() === '9', `Review note: frame 9 note sent ${JSON.stringify(noteBody)} and drawn as a mark on the track at ${JSON.stringify(markF)}`)
  // w6-link item 4: the review recorded the Script shot of its linked take (no "shot" placeholder) ...
  PL.step(startBody.shot === 'sh-0a1b2c3d', `Review shot id: a review started from the UI records the Script shot the take is linked to ${JSON.stringify({ shot: startBody.shot })}`)
  // ... and its frame note is a mark in the shot strip under the viewer; a click opens the review at that frame.
  await page.evaluate(() => document.querySelector('[data-testid="review-view"]').__reviewClock.seek(2)); await settle(250)
  await tap('[data-testid="review-close"]'); await settle(300)
  await page.waitForSelector(SH + '[data-testid="fsh-lane-note"]', { timeout: 7000 }).catch(() => {})
  const stripNote = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-lane-note"]')].map(b => { const r = b.getBoundingClientRect(); const lane = b.closest('[data-testid="fsh-lane-notes"]').getBoundingClientRect(); return { frame: Number(b.dataset.frame), cmp: b.dataset.comparison, title: b.title, w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= lane.left - 0.5 && r.right <= lane.right + 0.5 } }), SH)
  const closedBefore = await page.evaluate(() => !document.querySelector('[data-testid="review-view"]'))
  await tap(SH + '[data-testid="fsh-lane-note"]')
  await page.waitForSelector('[data-testid="review-view"]', { timeout: 5000 }).catch(() => {}); await ready(); await settle(700)
  const reopened = await page.evaluate(() => { const v = document.querySelector('[data-testid="review-view"]'); return v ? { frame: Number(v.dataset.frame), clock: v.__reviewClock ? v.__reviewClock.frame : null } : null })
  PL.step(stripNote.length === 1 && stripNote[0].frame === 9 && /Hand pops at the cut/.test(stripNote[0].title) && stripNote[0].w >= 24 && stripNote[0].h >= 24 && stripNote[0].inside && closedBefore && reopened && reopened.frame === 9 && reopened.clock === 9,
    `Review strip: the frame note is a mark in the shot strip (>= 24 px, inside its lane); a click opens the review at frame 9 ${JSON.stringify({ stripNote, closedBefore, reopened })}`)

  // 6) Measure the view at 1600x1000 and 496x790, dark and light: controls >= 24 px, font sizes, inside the stage.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8}'
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await settle(500)
    // 496: the Take tab is a side sheet; the open comparison comes back when it mounts.
    if (w === 496 && !(await page.$('[data-testid="review-view"]'))) { await tap(SH + '[data-testid="fsh-sheet-btn-take"]'); await settle(600) }
    for (const light of [false, true]) {
      await page.evaluate(([on, css]) => { let s = document.getElementById('rv-light'); if (on && !s) { s = document.createElement('style'); s.id = 'rv-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await settle(150)
      const m = await page.evaluate(() => {
        const v = document.querySelector('[data-testid="review-view"]'), r = v.getBoundingClientRect()
        const ctl = [...v.querySelectorAll('button,input')].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().height))
        const texts = [...v.querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        const sizes = [...new Set(texts.map(e => parseFloat(getComputedStyle(e).fontSize)))]
        const out = [...v.querySelectorAll('button,input,video')].filter(e => { const b = e.getBoundingClientRect(); return e.getClientRects().length && (b.right > r.right + 1 || b.bottom > r.bottom + 1 || b.left < r.left - 1) }).length
        const pa = v.querySelector('[data-testid="review-pane-a"]').getBoundingClientRect()
        return { w: Math.round(r.width), h: Math.round(r.height), small: ctl.filter(x => x < 24), sizes, out, pane: [Math.round(pa.width), Math.round(pa.height)], banned: /Generating|queued|\bpane\b/i.test(v.innerText) }
      })
      console.log(`Review measure ${w} ${light ? 'light' : 'dark'}: ${JSON.stringify(m)}`)
      await shot(`review-${light ? 'light' : 'dark'}-${w}`)
      PL.step(m.small.length === 0 && m.sizes.every(s => [11, 12, 14].includes(s)) && m.out === 0 && m.pane[0] >= 100 && m.pane[1] >= 60 && !m.banned,
        `Review ${w}x${h} ${light ? 'light' : 'dark'}: controls >= 24 px, fonts ${JSON.stringify(m.sizes)}, nothing outside, panes ${m.pane.join('x')} ${JSON.stringify(m)}`)
    }
    await page.evaluate(() => { const s = document.getElementById('rv-light'); if (s) s.remove() })
  }
  await page.setViewportSize({ width: 1600, height: 1000 }); await settle(400)

  // 7) Prefer B: the decision body = continuo_review_decide; the names show after the choice.
  await tap('[data-testid="review-prefer-b"]'); await settle(300)
  const dec = await page.evaluate(() => (window.__rv.calls.find(c => c.url === '/projects/review/decide') || {}).body)
  const after = await labels()
  const chosen = await page.evaluate(() => (document.querySelector('[data-testid="review-chosen"]') || {}).textContent || '')
  PL.step(dec && dec.chosen === 'b' && dec.by === 'artist' && /^cmp_/.test(dec.comparison_id) && Object.keys(dec).sort().join() === 'by,chosen,comparison_id,project_ref' && after.every(t => /^[AB] · Take \d$/.test(t)) && /Preferred B · Take \d \(blind\)/.test(chosen),
    `Review prefer: decide body ${JSON.stringify(dec)}; names shown after the choice ${JSON.stringify(after)}; "${chosen}"`)
  await shot('review-decided-1600')
  // owner fix (w5 merge, board G1 "Compare = view switch"): while the A/B is open the View switch shows Compare; Esc returns to Player.
  const viewOf = () => page.evaluate(sel => { const g = document.querySelector(sel + '[data-testid="fsh-view"]'); const on = g && g.querySelector('[aria-pressed="true"],[aria-checked="true"],[data-state="on"],.is-on,[aria-selected="true"]'); return on ? (on.dataset.view || on.dataset.id || on.getAttribute('data-value') || on.textContent.trim()) : null }, SH)
  const vOpen = await viewOf()
  await page.keyboard.press('Escape'); await settle(300)
  const vClosed = await viewOf()
  PL.step(/compare/i.test(String(vOpen)) && /player/i.test(String(vClosed)), `Review view switch: Compare while the A/B is open, Player after Esc ${JSON.stringify({ vOpen, vClosed })}`)

  // 8) A comparison Hermes started (agent continuo_review_start by hermes) is offered with Open.
  await page.evaluate(() => { const R = window.__rv; R.list.unshift({ schema: 'studio.take-review/1', kind: 'comparison', comparison_id: 'cmp_' + '9'.repeat(32), shot: 'shot', blind: false, by: 'hermes', at: 4, a: { id: 'studio:11111111-2222-3333-4444-555555555555', label: 'Take 1', sha256: 'a'.repeat(64) }, b: { id: 'studio:00000002-0000-0000-0000-000000000000', label: 'Take 2', sha256: 'b'.repeat(64) }, picked: [], notes: [{ note_id: 'nte_h', frame: 20, text: 'Horizon tilts', by: 'hermes', at: 4 }], decision: null }) })
  await page.waitForSelector(SH + '[data-testid="review-open-pending"]', { timeout: 7000 }).catch(() => {})
  await tap(SH + '[data-testid="review-open-pending"]'); await settle(500)
  const hermes = await page.evaluate(() => ({ labels: ['a', 'b'].map(s => (document.querySelector(`[data-testid="review-label-${s}"]`) || {}).textContent), marks: [...document.querySelectorAll('[data-testid="review-mark"]')].map(m => m.dataset.frame + ':' + m.title) }))
  PL.step(hermes.labels.join('|') === 'A · Take 1|B · Take 2' && hermes.marks.length === 1 && /^20:.*Horizon tilts \(Hermes\)/.test(hermes.marks[0]), `Review agent: Hermes' comparison opens here with its note as a mark ${JSON.stringify(hermes)}`)
  await page.keyboard.press('Escape'); await settle(200)
  // w6-link item 4 agent parity: Hermes' note (continuo_review_note) is a mark in the shot strip too.
  await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-lane-note"]')].some(b => b.dataset.frame === '20'), SH, { timeout: 7000 }).catch(() => {})
  const hermesStrip = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-lane-note"]')].map(b => b.dataset.frame + ':' + b.title), SH)
  PL.step(hermesStrip.some(t => /^20:.*Horizon tilts \(Hermes\)/.test(t)) && hermesStrip.some(t => /^9:/.test(t)), `Review strip agent: Hermes' frame note shows in the shot strip beside the artist's ${JSON.stringify(hermesStrip)}`)
  // w28-fix item 1 (VID-162): with the A/B open, the View switch's Player closes it and shows the player (was a dead button).
  await tap(SH + '[data-testid="fsh-lane-note"][data-frame="9"]')
  await page.waitForSelector('[data-testid="review-view"]', { timeout: 5000 }).catch(() => {})
  const pOpen = { view: await page.evaluate(() => Boolean(document.querySelector('[data-testid="review-view"]'))), seg: await viewOf() }
  const playerBtn = await page.evaluateHandle(s => [...document.querySelectorAll(s + '[data-testid="fsh-view"] button')].find(b => b.textContent.trim() === 'Player') || null, SH)
  await playerBtn.asElement().click()
  await page.waitForFunction(() => !document.querySelector('[data-testid="review-view"]'), null, { timeout: 5000 }).catch(() => {})
  const pClosed = { view: await page.evaluate(() => Boolean(document.querySelector('[data-testid="review-view"]'))), seg: await viewOf(), compareDisabled: await page.evaluate(s => { const b = [...document.querySelectorAll(s + '[data-testid="fsh-view"] button')].find(x => x.textContent.trim() === 'Compare'); return b ? (b.disabled || b.getAttribute('aria-disabled') === 'true') : null }, SH) } /* Design change w36-disabled 1 Video (not a weakened check): an off control is aria-disabled, focusable, and names why */
  PL.step(pOpen.view && /compare/i.test(String(pOpen.seg)) && !pClosed.view && /player/i.test(String(pClosed.seg)) && pClosed.compareDisabled === true,
    `Review Player: the View switch's Player closes the open A/B and shows the player; Compare is disabled with no A/B ${JSON.stringify({ pOpen, pClosed })}`)
  PL.step(PL.errors.length === errors0, `Review: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
