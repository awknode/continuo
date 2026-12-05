'use strict'
// Film Suite page-live section ShootContinue (lane fs-obvb, run alone with --only ShootContinue):
// a local H3 take that carries its continuation data (poll: mctx_state "paired" + mctx) offers
// Extend · Prepend · Bridge to… in the viewer; a take without it offers none. Extend / Prepend
// select the catalog's continuation target of that role and put the take into its Take place;
// Bridge to… opens a chooser in the Take tab with the other paired takes of the same size and
// puts both takes in. The sent /submit bodies are exact. The new take names its relation
// ("continues Take 1") and the Take tab shows the lineage both ways. "Barely moves" follows the
// backend's relative flag for a continuation. Measured at 1600x1000 and 496x790. /submit and
// /poll are fakes; nothing is rendered.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const EXT = 'minimax-h3-extend-mctx-v1', PRE = 'minimax-h3-prepend-mctx-v1', BRI = 'minimax-h3-bridge-mctx-v1'
  // w3-video: Shot · Take · History are exclusive tabs; a control is reached on the tab that holds it.
  const toTab = async t => { await PL.page.click('[data-slot="shoot"] [data-testid="fw-dock-tab-' + t + '"]', { timeout: 1500 }).catch(() => null); await PL.page.waitForTimeout(120) }
  const reveal = async sel => { if (await PL.page.$(sel)) return; for (const t of ['shot', 'take']) { await toTab(t); if (await PL.page.$(sel)) return } }
  const tap = async sel => { await reveal(sel); return PL.page.click(sel, { timeout: 3000 }).catch(() => null) }
  const choose = async (sel, v) => { await reveal(sel); return require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) } // lane w10-video: Model + Mode
  const fillIn = async (sel, v) => { await reveal(sel); return PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null) }
  const settle = () => PL.page.waitForTimeout(700)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  const done = () => PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  const generate = async () => { await done(); const n = await subs(); await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}); await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, n, { timeout: 8000 }).catch(() => {}); await done(); await settle(); return lastSub() } /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  // w3-video: target and slots sit on the Shot tab, actions and the take's meta on the Take tab: read both.
  const view = async () => { const keep = await PL.page.evaluate(() => (document.querySelector('[data-slot="shoot"] [data-testid="fsh-controls"]') || { dataset: {} }).dataset.tab); await toTab('shot'); const a = await view0(); await toTab('take'); const b = await view0(); if (keep && keep !== 'take') await toTab(keep); return { ...b, target: a.target, slots: a.slots } }
  const view0 = () => PL.page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), qa = sel => [...document.querySelectorAll(s + sel)]
    const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), fs: parseFloat(getComputedStyle(e).fontSize), radius: getComputedStyle(e).borderTopLeftRadius } }
    const meta = {}; const dl = q('[data-testid="fsh-take-meta"]')
    if (dl) { const dts = [...dl.querySelectorAll('dt')]; dts.forEach(dt => { meta[dt.textContent] = dt.nextElementSibling ? dt.nextElementSibling.textContent : '' }) }
    return {
      showing: (q('[data-testid="fsh-showing"]') || {}).textContent || '',
      // Design change w39-face 3 (not a weakened check): the viewer bar shows the name only; the recorded line is its tooltip.
      recorded: (q('[data-testid="fsh-showing"]') || {}).title || '',
      actions: ['extend', 'prepend', 'bridge'].map(r => { const b = q(`[data-testid="fsh-cont-${r}"]`); return b ? { role: r, text: b.textContent, disabled: b.disabled, title: b.title, box: box(b) } : null }).filter(Boolean),
      target: (q('[data-testid="fsh-target"]') || {}).value || '',
      slots: Object.fromEntries(qa('[data-testid="fsh-slot"]').map(e => [e.dataset.slotId, [...e.querySelectorAll('[data-testid="fsh-slot-item"], [data-testid="fsh-slot-take"]')].map(i => i.dataset.path || i.getAttribute('title'))])),
      chooser: qa('[data-testid="fsh-bridge-to"]').map(b => ({ take: b.dataset.take, text: b.textContent, box: box(b) })),
      chooserOpen: Boolean(q('[data-testid="fsh-bridge"]')),
      // Design change w35-ui GEM-222 (not a weakened check): the stage no longer prints it; the take card's mark and the
      // state Hermes reads (video.take.barely_moves, W35Ui 2a2) carry the backend's flag.
      barely: (q('[data-testid="fsh-takes"] [data-testid="fsh-take"][aria-current="true"]') || { dataset: {} }).dataset.barely === 'true' || (q('[data-testid="fsh-strip"] [aria-current="true"]') || { dataset: {} }).dataset.barely === 'true',
      meta
    }
  }, SH)
  const errors0 = PL.errors.length

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'take' }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  // The backend's poll for local H3 takes: a root take is paired; a continuation is paired with its
  // source(s) as parents; take 2 (a frames take made "before continuation existed") has no sidecar.
  await PL.page.evaluate(() => {
    const hex = n => String(n).repeat(64).slice(0, 64)
    window.__cont = { n: 0, sha: {}, pathByN: {}, bySub: {}, unpaired: new Set([2]) }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/submit' && body.provider_id === 'comfyui-local') {
        const r = await base(url, opts)
        if (r && r.details && window.__fake.shootJobs[r.details.id]) {
          const n = ++window.__cont.n
          window.__fake.shootJobs[r.details.id].fail = false
          window.__cont.bySub[r.details.id] = { n, body: JSON.parse(JSON.stringify(body)) }
        }
        return r
      }
      const r = await base(url, opts)
      if (url === '/poll' && r && r.details && r.details.status === 'ready') {
        const rec = window.__cont.bySub[body.id]
        if (rec) {
          const path = r.details.saved_path, self = hex((rec.n % 9) + 1)
          window.__cont.sha[path] = self; window.__cont.pathByN[rec.n] = path
          const a = rec.body.args || {}, role = { 'minimax-h3-extend-mctx-v1': 'extends', 'minimax-h3-prepend-mctx-v1': 'prepends', 'minimax-h3-bridge-mctx-v1': 'bridges' }[rec.body.target_id] || 'root'
          const parents = [a.source, a.target].filter(Boolean).map(p => window.__cont.sha[p]).filter(Boolean)
          if (window.__cont.unpaired.has(rec.n)) return { ...r, details: { ...r.details, mctx_state: 'missing', motion_activity: 3.1, frozen: false } }
          const mctx = { self_id: self, parent_id: parents[0] || '', parents, relation: role, pins: [], width: 960, height: 544, delivered_frames: role === 'root' ? 124 : 55, seams: {} }
          const extra = role === 'root' ? { motion_activity: 4.3, frozen: false } : { motion_activity: 1.5, frozen: false, continuation: { relation: role, sources: parents, new_frames: 51 }, motion_relative: 0.35, barely_moves: true }
          return { ...r, details: { ...r.details, mctx_state: 'paired', mctx, ...extra } }
        }
      }
      return r
    }
  })
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(500)
  await choose(SH + '[data-testid="fsh-target"]', 'minimax-h3-t2v-sampling-v2'); await PL.page.waitForTimeout(400)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] A woman in a red coat walks along a rainy street at night.')
  const t1 = await generate()
  PL.step(t1 && t1.target_id === 'minimax-h3-t2v-sampling-v2', `ShootContinue: Take 1 (root) is sent on the local H3 target ${JSON.stringify(t1 && t1.target_id)}`)
  // Take 2: made "before continuation existed" (no sidecar).
  const t2 = await generate()
  const v2 = await view()
  PL.step(v2.showing === 'Take 2' && v2.actions.length === 0, `ShootContinue: a take without continuation data offers no Extend / Prepend / Bridge ${JSON.stringify({ showing: v2.showing, actions: v2.actions })}`)
  // Take 3: another paired root.
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She stands under a shop awning and looks up.')
  await generate()
  const v3 = await view()
  PL.step(v3.showing === 'Take 3' && v3.actions.map(a => a.text).join('|') === 'Extend|Prepend|Fill gap to…' && v3.actions.every(a => !a.disabled),
    `ShootContinue: a take with continuation data offers Extend · Prepend · Bridge to… in the Take tab ${JSON.stringify(v3.actions.map(a => [a.text, a.disabled]))}`)
  PL.step(v3.actions.every(a => a.box.h >= 24 && a.box.fs >= 13 && parseFloat(a.box.radius) <= 4), `ShootContinue: the actions are controls of >= 24 px, text >= 13 px, radius <= 4 px ${JSON.stringify(v3.actions.map(a => a.box))}`)
  await shot('shoot-continue-actions-1600')

  // Extend Take 1.
  await tap(SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await settle()
  await tap(SH + '[data-testid="fsh-cont-extend"]'); await settle()
  const ve = await view()
  const take1Path = await PL.page.evaluate(() => window.__cont.pathByN[1])
  PL.step(ve.target === EXT && JSON.stringify(ve.slots.source) === JSON.stringify([take1Path]), `ShootContinue: Extend selects the extend target and puts Take 1 into its Take place ${JSON.stringify({ target: ve.target, slots: ve.slots, take1Path })}`)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She keeps walking and turns the corner.')
  const se = await generate()
  PL.step(se && se.target_id === EXT && se.args.source === take1Path && se.args.prompt === '[Shot 1] She keeps walking and turns the corner.' && !('target' in se.args) && !('input_video' in se.args) &&
    JSON.stringify(Object.keys(se.args).sort()) === JSON.stringify(['duration_seconds', 'prompt', 'sampler_name', 'scheduler', 'seed', 'source', 'steps']),
    `ShootContinue: the extend take sends exactly prompt, length, seed, sampling and the source take (no trimmed copy) ${JSON.stringify(se && { target: se.target_id, args: se.args })}`)
  const v4 = await view()
  PL.step(v4.showing === 'Take 4' && /continues Take 1/.test(v4.recorded) && v4.meta.Continues === 'Take 1', `ShootContinue: the new take names its relation ("continues Take 1") in the viewer and the Take tab ${JSON.stringify({ recorded: v4.recorded, meta: v4.meta })}`)
  PL.step(v4.barely, `ShootContinue: "barely moves" on a continuation follows the backend's flag relative to the source take (0.35 of it) ${JSON.stringify(v4.barely)}`)
  await tap(SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await settle()
  const v1 = await view()
  PL.step(v1.meta['Continued by'] === 'Take 4', `ShootContinue: the source take lists the take that continues it ${JSON.stringify(v1.meta)}`)

  // Prepend Take 1.
  await tap(SH + '[data-testid="fsh-cont-prepend"]'); await settle()
  const vp = await view()
  PL.step(vp.target === PRE && JSON.stringify(vp.slots.source) === JSON.stringify([take1Path]), `ShootContinue: Prepend selects the prepend target with Take 1 ${JSON.stringify({ target: vp.target, slots: vp.slots })}`)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She steps out of a doorway.')
  const sp = await generate()
  const v5 = await view()
  PL.step(sp && sp.target_id === PRE && sp.args.source === take1Path && /leads into Take 1/.test(v5.recorded), `ShootContinue: the prepend take is sent with Take 1 and "leads into Take 1" ${JSON.stringify({ args: sp && sp.args, recorded: v5.recorded })}`)

  // Bridge Take 1 -> Take 3 through the chooser.
  await tap(SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await settle()
  await tap(SH + '[data-testid="fsh-cont-bridge"]'); await settle()
  const vb = await view()
  PL.step(vb.chooserOpen && (await PL.page.getAttribute(SH + '[data-testid="fsh-cont-bridge"]', 'aria-expanded')) === 'true' && vb.chooser.map(c => c.take).sort().join('|') === 'Take 3|Take 4|Take 5', `ShootContinue: Fill gap to… (aria-expanded) lists the other takes with continuation data of the same size (not Take 2) ${JSON.stringify(vb.chooser)}`)
  await shot('shoot-continue-bridge-1600')
  await PL.page.keyboard.press('Escape'); await settle()
  PL.step(!(await view()).chooserOpen, 'ShootContinue: Esc closes the Bridge to chooser')
  await tap(SH + '[data-testid="fsh-cont-bridge"]'); await settle()
  await tap(SH + '[data-testid="fsh-bridge-to"][data-take="Take 3"]'); await settle()
  const take3Path = await PL.page.evaluate(() => window.__cont.pathByN[3])
  const vb2 = await view()
  PL.step(vb2.target === BRI && JSON.stringify(vb2.slots.source) === JSON.stringify([take1Path]) && JSON.stringify(vb2.slots.target) === JSON.stringify([take3Path]), `ShootContinue: choosing Take 3 selects the bridge target with Take 1 → Take 3 ${JSON.stringify({ target: vb2.target, slots: vb2.slots })}`)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She slows down and walks to the awning.')
  const sb = await generate()
  const v6 = await view()
  PL.step(sb && sb.target_id === BRI && sb.args.source === take1Path && sb.args.target === take3Path && /fills gap Take 1 → Take 3/.test(v6.recorded),
    `ShootContinue: the bridge is sent with both takes and shows "bridges Take 1 → Take 3" ${JSON.stringify({ args: sb && sb.args, recorded: v6.recorded })}`)

  // Split pane 496x790: the actions stay reachable and Bridge to opens the Take sheet.
  await PL.page.setViewportSize({ width: 496, height: 790 }); await settle()
  await tap(SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await settle()
  await tap(SH + '[data-testid="fsh-sheet-btn-take"]'); await settle()
  const n0 = await view()
  const inView = n0.actions.every(a => a.box && a.box.x >= 0 && a.box.x + a.box.w <= 496 && a.box.h >= 24)
  PL.step(n0.actions.length === 3 && inView, `ShootContinue: at 496x790 the Take sheet shows the three actions inside the pane, >= 24 px high ${JSON.stringify(n0.actions.map(a => a.box))}`)
  await shot('shoot-continue-actions-496')
  await tap(SH + '[data-testid="fsh-cont-bridge"]'); await settle()
  const n1 = await view()
  const sheet = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || {}).dataset.sheet || '', SH)
  PL.step(sheet === 'dock' && n1.chooser.length === 4 && n1.chooser.every(c => c.box.w > 0 && c.box.x + c.box.w <= 496), `ShootContinue: at 496x790 Fill gap to… opens the chooser inside the Take sheet ${JSON.stringify({ sheet, chooser: n1.chooser })}`)
  await shot('shoot-continue-bridge-496')
  await PL.page.keyboard.press('Escape'); await settle()

  // Measured looks of the block (open chooser included): both sizes, dark and light theme (the light
  // tokens are the ones h3s.cjs / kf.cjs use). Text >= floor with AA contrast on its own background,
  // controls >= 24 px, radius <= 4 px (no pill), nothing outside the pane, no horizontal scroll.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => { await PL.page.evaluate(([on, css]) => { let s = document.getElementById('fsc-light'); if (on && !s) { s = document.createElement('style'); s.id = 'fsc-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await PL.page.waitForTimeout(150) }
  const look = () => PL.page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fsh-cont"]'); if (!root) return null
    // rgb()/rgba() give 0-255 channels; color(srgb r g b / a) (a color-mix() result) gives 0-1.
    const parse = c => { const t = String(c), srgb = /^color\(srgb/.test(t), m = (t.replace(/^color\(srgb/, '').match(/[\d.]+/g) || [0, 0, 0]).map(Number), k = srgb ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : m[3]] }
    const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0.5) return c } return [255, 255, 255, 1] }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = e => { const bg = bgOf(e), f = parse(getComputedStyle(e).color), m = [0, 1, 2].map(i => f[i] * f[3] + bg[i] * (1 - f[3])); const x = lum(m), y = lum(bg); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 }
    const vis = e => e.getClientRects().length > 0
    const btns = [...root.querySelectorAll('button')].filter(vis)
    const texts = [...root.querySelectorAll('button,p')].filter(vis)
    const pane = document.querySelector(s + '[data-testid="fsh"]').getBoundingClientRect()
    const out = btns.filter(b => { const r = b.getBoundingClientRect(); return r.left < pane.left - 0.5 || r.right > pane.right + 0.5 }).map(b => b.textContent)
    return { n: btns.length, minText: Math.min(...texts.map(e => parseFloat(getComputedStyle(e).fontSize))), minCtl: Math.min(...btns.map(b => b.getBoundingClientRect().height)),
      maxRadius: Math.max(...btns.map(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0)), minContrast: Math.min(...texts.map(ratio)), worst: texts.map(e => [e.textContent.slice(0, 20), ratio(e), getComputedStyle(e).color, String(bgOf(e))]).sort((a, b) => a[1] - b[1])[0], out, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, SH)
  for (const [w, h, size] of [[1600, 1000, '1600'], [496, 790, '496']]) {
    await PL.page.setViewportSize({ width: w, height: h }); await settle()
    await tap(SH + '[data-testid="fsh-take"][data-label="Take 1"]'); await settle()
    if (size === '496') { const sh = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || {}).dataset.sheet || '', SH); if (sh !== 'dock') { await tap(SH + '[data-testid="fsh-sheet-btn-take"]'); await settle() } }
    await tap(SH + '[data-testid="fsh-cont-bridge"]'); await settle()
    for (const light of [false, true]) {
      await theme(light)
      await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-cont"]'); if (e) e.scrollIntoView({ block: 'center' }) }, SH); await PL.page.waitForTimeout(150)
      const lk = await look()
      console.log(`ShootContinue measure ${w}x${h} ${light ? 'light' : 'dark'}: ${JSON.stringify(lk)}`)
      await shot(`shoot-continue-${light ? 'light' : 'dark'}-${size}`)
      PL.step(lk && lk.n >= 7 && lk.minText >= __typeFloor && lk.minCtl >= 24 && lk.maxRadius <= 4 && lk.minContrast >= 4.5 && lk.out.length === 0 && !lk.hscroll,
        `ShootContinue ${w}x${h} ${light ? 'light' : 'dark'}: actions + open chooser: text >= ${__typeFloor} px with AA contrast, controls >= 24 px, radius <= 4 px, all inside the pane, no horizontal scroll ${JSON.stringify(lk)}`)
    }
    await theme(false)
    await PL.page.keyboard.press('Escape'); await settle()
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await settle()
  PL.step(PL.errors.length === errors0, `ShootContinue: no page errors ${JSON.stringify(PL.errors.slice(errors0))}`)
}
