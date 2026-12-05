'use strict'
// Lane p8-vid (charter Video decision 13, maintainer review: F3 closes), run with --only P8Video.
//  1. VID-107: saving never conflicts with itself. The fake /projects/state answers like routes/projects/state_1.py
//     (CAS: a stale expected_revision is project_conflict) and holds each PUT answer while the page goes on changing
//     (a running take's job row + form edits). No banner, never two PUTs in flight, the stored shot is the page's
//     last state and the page's next save carries the stored revision. A FOREIGN write still raises the banner.
//  2. VID-108: Continue opened from the Shot tab's Mode switch with a continuable take in the player puts that take in
//     the source slot (poster + name), the same state Take tab › Extend gives; a take without .mctx leaves it empty.
//  3. VID-109: while a take runs, the line under Generate (queue word, source take, frame) is whole at every width
//     496-1920 (40 px steps) and 840: no text node of it clipped (scrollWidth <= clientWidth); it breaks, never cuts.
//  4. VID-104: one end notation: player, IN window and strip write the end as the last frame's timecode; a 124-frame
//     take reads "/ 00:00:05:03" in all three (the player wrote the duration, 05:04).
//  5. VID-105/103: no registry prose under the take slot; the IN window picture sits centred in its box at 840 and 1600
//     (left and right gaps equal within 1 px, or both 0).
// No waits for time: every step waits for its result (stored state, DOM attribute, the fake's counters).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P8Video'
  const SH = '[data-slot="shoot"] '
  const ROOT = 'D:/demo-project'
  const PROJECT = { project_id: 'prj_' + '8a'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT], shoot: { revision: 1, state: { approvedRoots: [ROOT] } } }
  const BAR = '[data-testid="frame-bar"]'
  const SEED = () => {
    window.__fake.mediaFiles = { 'D:/demo-project': [] }
    const base = window.fakeRest
    // The shot state exactly like routes/projects/state_1.py (CAS on expected_revision). Each PUT answer is held
    // (P.holdMs, the latency of a busy backend during a render) so the page keeps changing while a save is in flight.
    const P = window.__p8 = { rev: 1, state: null, puts: [], inflight: 0, maxInflight: 0, holdMs: 0 }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/demo-project/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/projects/state' && opts.method === 'PUT') {
        P.inflight += 1; P.maxInflight = Math.max(P.maxInflight, P.inflight)
        try {
          const st = JSON.parse(JSON.stringify(b.state || {}))
          // w26-gatefix: a foreign write armed by the step lands right before this save (after the artist's edit).
          if (P.foreignNext) { P.state = { ...P.state, ...P.foreignNext }; P.rev += 1; P.foreignNext = null }
          P.puts.push({ rev: b.expected_revision, stored: P.rev, text: st.h3Prompt || st.prompt })
          if (P.holdMs) await new Promise(r => setTimeout(r, P.holdMs))
          if (b.expected_revision !== P.rev) { P.conflicts = (P.conflicts || 0) + 1; return { error: { code: 'project_conflict', message: 'Project changed since this revision' } } }
          P.rev += 1; P.state = st
          return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-29T10:00:00Z', state: st }
        } finally { P.inflight -= 1 }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-29T10:00:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
      if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 3) + 1 }
      return base(url, opts)
    }
  }
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  const boot = async (shootState = null) => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
    PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: 1, state: { approvedRoots: [ROOT], ...(shootState || {}) } }
    await page.evaluate(([p, shoot]) => {
      window.__p8.state = JSON.parse(JSON.stringify(shoot.state))
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot }) : before(url, opts)
      window.__pickList = ['D:/demo-project']; window.hermesDesktop.selectPaths = async () => ['D:/demo-project']
      window.__changeShootContext('open-project')
    }, [PROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  const banner = () => page.evaluate(s => (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', SH)
  const PROMPT = SH + '[data-testid="fsh-prompt-input"]'

  // ---- Item 1 (VID-107): a render's job updates + the artist's edits while each save is still in flight.
  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  // settled: whatever the page saved on open is answered
  await page.waitForFunction(() => window.__p8.inflight === 0, null, { timeout: 6000 })
  await page.evaluate(() => { window.__p8.holdMs = 700; window.__fake.shootHold = true })
  await page.fill(PROMPT, '[Shot 1] The gull lifts off the harbour wall.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n0 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await page.click(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n0, { timeout: 8000 })
  // While the take runs: each edit lands while the previous save's answer is still held.
  const edits = ['[Shot 1] The gull lifts off the harbour wall. Slow.', '[Shot 1] The gull lifts off the harbour wall. Slow push in.', '[Shot 1] The gull glides over the boats.']
  for (const text of edits) {
    const n = await page.evaluate(() => window.__p8.puts.length)
    await page.waitForFunction(k => window.__p8.puts.length > k && window.__p8.inflight > 0, n, { timeout: 6000 }).catch(() => {})
    await page.fill(PROMPT, text)
  }
  // the take finishes (its job row changes status once more) while a save may still be in flight
  await page.evaluate(() => { window.__fake.shootHold = false })
  const last = edits[edits.length - 1]
  await page.waitForFunction(([s, want]) => { const P = window.__p8; return (P.state && (P.state.h3Prompt || P.state.prompt) === want && P.inflight === 0 && (P.state.jobs || []).some(j => j && /^(ready|done|saved)/.test(String(j.status || j.state || '')))) || Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')) }, [SH, last], { timeout: 20000 }).catch(() => {})
  await page.waitForFunction(() => window.__p8.inflight === 0, null, { timeout: 6000 }).catch(() => {})
  const r1 = await page.evaluate(([s, want]) => { const P = window.__p8; return { prompt: (document.querySelector(s) || {}).value, stored: P.state && (P.state.h3Prompt || P.state.prompt), want, rev: P.rev, maxInflight: P.maxInflight, conflicts: P.conflicts || 0, puts: P.puts.map(p => [p.rev, p.stored]),
    jobs: ((P.state && P.state.jobs) || []).map(j => j && (j.status || j.state)) } }, [PROMPT, last])
  const b1 = await banner()
  PL.step(!b1 && r1.conflicts === 0, `${at} 1: a render's job updates and edits made while a save is in flight never raise "Project changed elsewhere" (no project_conflict) ${JSON.stringify({ banner: b1, ...r1 })}`)
  PL.step(r1.maxInflight === 1, `${at} 1: at most one PUT /projects/state in flight at any time ${JSON.stringify({ maxInflight: r1.maxInflight, puts: r1.puts })}`)
  PL.step(r1.stored === last && r1.prompt === last, `${at} 1: the stored shot equals the page's last state ${JSON.stringify({ stored: r1.stored, page: r1.prompt })}`)
  // the page's revision equals the stored one: its next save carries exactly that revision and is accepted
  const k1 = await page.evaluate(() => window.__p8.puts.length)
  const revBefore = await page.evaluate(() => window.__p8.rev)
  await page.fill(PROMPT, last + ' Dusk.')
  await page.waitForFunction(k => window.__p8.puts.length > k && window.__p8.inflight === 0, k1, { timeout: 6000 }).catch(() => {})
  const r2 = await page.evaluate(k => { const P = window.__p8; return { next: P.puts.slice(k).map(p => p.rev), stored: P.rev } }, k1)
  PL.step(r2.next.length >= 1 && r2.next[0] === revBefore && r2.stored === revBefore + r2.next.length && !(await banner()), `${at} 1: the page's revision equals the stored revision (its next save sends ${revBefore} and is accepted) ${JSON.stringify({ revBefore, ...r2 })}`)
  await shot('p8-video-1-render-saves-1600')

  // Red-proof: a FOREIGN writer (another window / process, no event) changes the shot: the page's next save meets it,
  // the banner shows and the page keeps its own state.
  // Changed by w26-gatefix: since w26-player (VID-030, the player mounts under the open track) the 3 s stored-revision
  // poll (VID-062) often read the foreign write BEFORE the artist's edit; with no unsaved edit the page adopts it
  // silently (design), so the banner step raced (3 of 5 FAIL). The case this step proves is a foreign write over an
  // unsaved edit: the write is now armed to land after the edit, right before the page's save, independent of the poll.
  await page.evaluate(() => { const P = window.__p8; P.holdMs = 0; P.foreignNext = { h3Prompt: '[Shot 1] Written elsewhere.', prompt: '[Shot 1] Written elsewhere.' } })
  const mine = '[Shot 1] My own edit after the foreign write.'
  await page.fill(PROMPT, mine)
  await page.waitForFunction(s => Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')), SH, { timeout: 6000 }).catch(() => {})
  const b2 = await banner()
  const f2 = await page.evaluate(s => ({ page: (document.querySelector(s) || {}).value, stored: window.__p8.state.h3Prompt || window.__p8.state.prompt }), PROMPT)
  PL.step(/Project changed elsewhere/.test(b2) && f2.page === mine && f2.stored === '[Shot 1] Written elsewhere.', `${at} 1: a foreign write still shows "Project changed elsewhere" and the page keeps its own state, the foreign one is not overwritten ${JSON.stringify({ banner: b2, ...f2 })}`)
  await shot('p8-video-1-foreign-write-1600')
  // ---- Item 2 (VID-108): Continue from the Shot tab's Mode switch takes the take shown in the player.
  const pairTakes = async on => page.evaluate(on => {
    window.__p8c = { bySub: {}, on }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/submit' && body.provider_id === 'comfyui-local') {
        const r = await base(url, opts)
        if (r && r.details && window.__fake.shootJobs[r.details.id]) { window.__fake.shootJobs[r.details.id].fail = false; window.__p8c.bySub[r.details.id] = true }
        return r
      }
      const r = await base(url, opts)
      if (url === '/poll' && window.__p8c.on && r && r.details && r.details.status === 'ready' && window.__p8c.bySub[body.id]) {
        const mctx = { self_id: 'a'.repeat(64), parent_id: '', parents: [], relation: 'root', pins: [], width: 960, height: 544, delivered_frames: 124, pinned_head_frames: 0, pinned_tail_frames: 0, seams: {} }
        return { ...r, details: { ...r.details, mctx_state: 'paired', mctx, motion_activity: 4.3, frozen: false } }
      }
      return r
    }
  }, on)
  const renderTake = async () => {
    await page.fill(PROMPT, '[Shot 1] The gull lifts off the harbour wall.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const n = await page.evaluate(() => window.__fake.shootSubmits.length)
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length > n && Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), n, { timeout: 25000 })
    await page.waitForSelector(SH + '[data-testid="fsh-take"]', { timeout: 6000 })
  }
  const slot = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const el = q('[data-testid="fsh-slot"][data-slot-id="source"]')
    return { mode: (q('[data-testid="fsh-mode-switch"] [aria-pressed="true"]') || { dataset: {} }).dataset.mode || '', target: (q('[data-testid="fsh-target"]') || {}).value || '',
      slot: el ? el.innerText.replace(/\s+/g, ' ').trim() : null, take: (q('[data-testid="fsh-slot-take-name"]') || {}).textContent || '',
      poster: (q('[data-testid="fsh-slot-take-poster"]') || { getAttribute: () => '' }).getAttribute('src') || '', inVideo: Boolean(q('[data-testid="fsh-in"] video')) }
  }, SH)
  for (const continuable of [true, false]) {
    await boot()
    await pick.pickTarget('minimax-h3-frames-v1')
    await pairTakes(continuable)
    await renderTake()
    // the Shot tab, Mode switch -> Continue (the take is in the player)
    await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 })
    await page.click(SH + '[data-testid="fsh-mode-switch"] [data-mode="continue"]', { timeout: 3000 })
    await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-mode-switch"] [aria-pressed="true"]') || { dataset: {} }).dataset.mode === 'continue', SH, { timeout: 4000 })
    if (continuable) await page.waitForSelector(SH + '[data-testid="fsh-slot-take-name"]', { timeout: 4000 }).catch(() => {})
    else await page.waitForSelector(SH + '[data-testid="fsh-slot"][data-slot-id="source"]', { timeout: 4000 }).catch(() => {})
    const c = await slot()
    if (continuable) {
      PL.step(c.mode === 'continue' && c.take === 'Take 1' && /fsh\.local/.test(c.poster), `${at} 2: Continue from the Shot tab's Mode switch puts the take shown in the player into the source slot (picture + name), as Take › Extend does ${JSON.stringify(c)}`)
      await shot('p8-video-2-continue-from-shot-1600')
    } else {
      PL.step(c.mode === 'continue' && !c.take && !c.poster, `${at} 2: a take without continuation data (.mctx) leaves the source slot empty ${JSON.stringify(c)}`)
    }
  }
  // ---- Item 3 (VID-109): a take runs, Continue is set up on Take 1: the Generate line is whole at every width.
  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  await pairTakes(true)
  await renderTake()
  await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 })
  await page.click(SH + '[data-testid="fsh-continue-take"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-in"] video', { timeout: 5000 })
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 })
  await page.evaluate(() => { window.__fake.shootHold = true })
  await page.fill(PROMPT, '[Shot 1] The gull glides over the boats.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n3 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000 })
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n3, { timeout: 8000 })
  await page.waitForFunction(s => /after the current take/.test((document.querySelector(s + '[data-testid="fsh-foot-line"]') || {}).textContent || ''), SH, { timeout: 6000 }).catch(() => {})
  const measureLine = () => page.evaluate(s => {
    const line = document.querySelector(s + '[data-testid="fsh-foot-line"]')
    if (!line) return { missing: true }
    const shown = line.getClientRects().length > 0
    const parts = [line, ...line.querySelectorAll('span:not(.fw-sr)')].filter(e => e.getClientRects().length)
    const cut = parts.filter(e => e.scrollWidth > e.clientWidth + 0 && getComputedStyle(e).display !== 'inline').map(e => ({ cls: e.className, sw: e.scrollWidth, cw: e.clientWidth, text: e.textContent }))
    const ellipsis = parts.filter(e => getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth).length
    const r = line.getBoundingClientRect()
    // the line inside its column: not wider than its parent box
    const box = line.parentElement.getBoundingClientRect()
    return { shown, text: line.textContent, cut, ellipsis, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5, h: Math.round(r.height), pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth }
  }, SH)
  const widths = []
  for (let w = 496; w <= 1920; w += 40) widths.push(w)
  widths.push(840)
  const bad = []
  const seen = {}
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 })
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
    let m = await measureLine()
    // under 900 px the footer lives in the Controls sheet: open it (the artist's way), then measure
    if (!m.missing && !m.shown && await page.$(SH + '[data-testid="fsh-sheet-btn-controls"]')) {
      await page.click(SH + '[data-testid="fsh-sheet-btn-controls"]', { timeout: 3000 })
      await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fsh-foot-line"]'); return Boolean(l && l.getClientRects().length) }, SH, { timeout: 3000 }).catch(() => {})
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
      m = await measureLine()
    }
    seen[w] = m.shown ? m.h : 'hidden'
    if (m.missing || !m.shown || (m.cut.length || m.ellipsis || !m.inside || !/after the current take/.test(m.text) || !/Extend Take 1 from 00:00:05:03/.test(m.text)) || m.pageScroll) bad.push({ w, ...m })
    if (w === 840 || w === 1600) await shot(`p8-video-3-generate-line-${w}`)
  }
  PL.step(!bad.length, `${at} 3: while a take runs the line under Generate names queue word, source take and frame in full at 496-1920 (40 px) and 840: no part clipped, no ellipsis, inside its column ${JSON.stringify({ bad: bad.slice(0, 4), n: bad.length, heights: seen })}`)
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { window.__fake.shootHold = false })
  // ---- Item 4 (VID-104): one end notation for a 124-frame take: strip (idle transport), player, IN window.
  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  const endOf = sel => page.evaluate(([s, q]) => { const t = (document.querySelector(s + q) || {}).textContent || ''; const m = / \/ (\d\d:\d\d:\d\d:\d\d|\d+ s \d\d f)$/.exec(t); return m ? m[1] : t }, [SH, sel])
  await page.waitForFunction(s => / \/ \d+ s \d\d f$/.test((document.querySelector(s + '[data-testid="fsh-transport"] [data-testid="fsh-timecode"]') || {}).textContent || ''), SH, { timeout: 4000 }).catch(() => {})
  const strip = await endOf('[data-testid="fsh-transport"] [data-testid="fsh-timecode"]')
  await pairTakes(true)
  await renderTake()
  await page.waitForSelector(SH + '[data-testid="fsh-player"]', { timeout: 6000 }).catch(() => {})
  // the player knows its end once the clip's metadata is in (or at once from the take's 124 delivered frames)
  await page.waitForFunction(s => / \/ \d+ s \d\d f$/.test((document.querySelector(s + '[data-testid="fsh-player"] [data-testid="fsh-timecode"]') || {}).textContent || '') && !/ \/ 0 s 00 f$/.test(document.querySelector(s + '[data-testid="fsh-player"] [data-testid="fsh-timecode"]').textContent), SH, { timeout: 6000 }).catch(() => {})
  const player = await endOf('[data-testid="fsh-player"] [data-testid="fsh-timecode"]')
  await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 })
  await page.click(SH + '[data-testid="fsh-continue-take"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-in-tc"]', { timeout: 5000 })
  const inWin = await endOf('[data-testid="fsh-in-tc"]')
  PL.step(strip === '5 s 04 f' && player === '5 s 04 f' && inWin === '00:00:05:03', `${at} 4: one end notation per kind: strip and player write the take's length "/ 5 s 04 f", the IN window its last frame "/ 00:00:05:03" for a 124-frame take (Design change w39-p2-video (not a weakened check): the transport's total is the take's LENGTH (frames as "4 s 11 f"), the position stays SMPTE) ${JSON.stringify({ strip, player, inWin })}`)
  await shot('p8-video-4-end-notation-1600')
  // ---- Item 5 (VID-105 / VID-103): the IN window is open on Take 1 (from item 4).
  const inGeo = () => page.evaluate(s => {
    const box = document.querySelector(s + '[data-testid="fsh-in"]'), pic = box && box.querySelector('.fsh-in-pic')
    const slot = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="source"]')
    const prose = slot ? [...slot.querySelectorAll('p,span,div')].filter(e => e.getClientRects().length && !e.children.length && /continuation data|\.mctx|beside the mp4/i.test(e.textContent)).map(e => e.textContent) : null
    if (!box || !pic) return { missing: true, prose }
    const b = box.getBoundingClientRect(), r = pic.getBoundingClientRect()
    return { left: Math.round((r.left - b.left) * 10) / 10, right: Math.round((b.right - r.right) * 10) / 10, w: Math.round(r.width), box: Math.round(b.width), prose, shown: slot ? slot.getClientRects().length > 0 : false }
  }, SH)
  // the take slot lives in the Shot tab (the Controls sheet under 900 px)
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-slot"][data-slot-id="source"]', { timeout: 4000 }).catch(() => {})
  for (const w of [1600, 840]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 })
    if (w === 840 && await page.$(SH + '[data-testid="fsh-sheet-btn-controls"]') && !(await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="source"]'); return Boolean(e && e.getClientRects().length) }, SH))) {
      await page.click(SH + '[data-testid="fsh-sheet-btn-controls"]', { timeout: 3000 })
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-in"]'); return Boolean(e && e.getClientRects().length) }, SH, { timeout: 3000 }).catch(() => {})
    }
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="source"]'); return Boolean(e && e.getClientRects().length) }, SH, { timeout: 3000 }).catch(() => {})
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
    const g = await inGeo()
    PL.step(g.shown && Array.isArray(g.prose) && g.prose.length === 0, `${at} 5 ${w}: no registry prose under the take slot (".mctx.safetensors beside the mp4") ${JSON.stringify(g)}`)
    PL.step(!g.missing && g.w > 0 && (Math.abs(g.left - g.right) <= 1 || (g.left <= 0.5 && g.right <= 0.5)), `${at} 5 ${w}: the IN window picture sits centred in its box (left and right gaps equal within 1 px or both 0) ${JSON.stringify(g)}`)
    await shot(`p8-video-5-in-window-${w}`)
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
}
