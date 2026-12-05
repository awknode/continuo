'use strict'
// Film Suite page-live section WP10 (run alone with --only WP10).
// A1: the action bar under the picture is always there, so idle, live preview
// and the finished picture share one stage box (±0 px); one button style for
// the picture actions, Clear last behind a divider and marked destructive.
// A6: a Recent click while Image is open opens that picture in Image
// (double-click: large view); a clip still goes to Media.
// Screenshots wp10-1920-{running,finished}.
const { mediaBin, mediaToggle, mediaType } = require('../lib/media-filter.cjs') // w32-fix5 GEM-202: the funnel menu
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    const box = () => PL.page.evaluate(s => { const r = e => { if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => Math.round(v * 10) / 10).join(',') }
      const pic = document.querySelector(s + '[data-testid="image-result"]')
      return { stage: r(document.querySelector(s + '[data-testid="fim-stage"]')), pic: r(pic), cap: r(document.querySelector(s + '[data-testid="fim-caption"]')), live: pic ? pic.dataset.live || '' : '' } }, IM)
    // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
    const bar = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-caption"] button, ' + s + '[data-testid="fim-caption"] .fim-keep')].filter(b => b.getClientRects().length).map(b => b.dataset.testid + ':' + ((b.disabled || b.getAttribute('aria-disabled') === 'true') ? 'off' : 'on')), IM)
    for (const S of [{ tag: '1920', w: 1920, h: 1080 }, { tag: '1600', w: 1600, h: 1000 }, { tag: 'split', w: 496, h: 790, split: true }]) {
      PL.frame = S.split ? { w: S.w, h: S.h } : null
      await PL.page.setViewportSize(S.split ? { width: S.w + 960, height: S.h } : { width: S.w, height: S.h })
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = 'kj'
      await PL.install('full')
      await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      const at = 'WP10 ' + S.tag
      const b0 = await box()
      const idleBar = await bar()
      PL.step(Boolean(b0.cap) && idleBar.includes('fim-keep:off') && idleBar.includes('fim-clear:off'), at + ': A1 the action bar is there before any picture, its actions disabled ' + JSON.stringify({ cap: b0.cap, idleBar }))
      await PL.page.evaluate(() => { window.__fake.holdAll = true })
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a harbour crane at dusk')
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); return l && /8\/8/.test(l.textContent) }, IM, { timeout: 15000 }).catch(() => {})
      await PL.page.waitForTimeout(250)
      const b1 = await box()
      const runBar = await bar()
      if (S.tag === '1920') await PL.shot('wp10-1920-running')
      await PL.page.evaluate(() => { window.__fake.holdAll = false })
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img:not([data-testid="fw-live-img"])', { timeout: 10000 }).catch(() => {})
      // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
      await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="fim-open-large"]'); return b && !(b.disabled || b.getAttribute('aria-disabled') === 'true') }, IM, { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      const b2 = await box()
      const doneBar = await bar()
      if (S.tag === '1920') await PL.shot('wp10-1920-finished')
      PL.step(b0.stage && b0.stage === b1.stage && b1.stage === b2.stage && b0.cap === b1.cap && b1.cap === b2.cap, at + ': A1 idle, running and finished share one stage box and one bar box (no layout jump) ' + JSON.stringify({ b0, b1, b2 }))
      PL.step(b1.live === 'picture' && Boolean(b1.pic) && b1.pic === b2.pic, at + ': A1 the live preview and the finished picture have the same box (±0 px) ' + JSON.stringify({ live: b1.pic, done: b2.pic }))
      PL.step(runBar.includes('fim-keep:off') && runBar.includes('fim-clear:off') && runBar.includes('fim-open-large:off') && doneBar.includes('fim-keep:on') && doneBar.includes('fim-clear:on') && doneBar.includes('fim-open-large:on'), at + ': A1 the same actions stay in place, disabled while running and enabled once the picture is home ' + JSON.stringify({ runBar, doneBar }))
      const sys = await PL.page.evaluate(s => { const cap = document.querySelector(s + '[data-testid="fim-caption"]'); const one = id => { const b = cap.querySelector('[data-testid="' + id + '"]'); if (!b || !b.getClientRects().length) return null; const c = getComputedStyle(b); return { look: [c.backgroundColor, c.borderTopColor, c.borderRadius, Math.round(b.getBoundingClientRect().height), c.fontWeight, c.fontSize, c.color].join('|'), icon: Boolean(b.querySelector('svg.fw-ic, [aria-hidden="true"]')) } }
        const acts = ['fim-keep', 'fim-use-in-shoot', 'fim-open-large'].map(one).filter(Boolean)
        const clear = cap.querySelector('[data-testid="fim-clear"]'), sep = cap.querySelector('.fw-cap-sep'); const cr = clear.getBoundingClientRect(), sr = sep ? sep.getBoundingClientRect() : null
        const others = [...cap.querySelectorAll('button')].filter(b => b !== clear && b.getClientRects().length).map(b => b.getBoundingClientRect().right)
        const rows = (cs => cs.sort((a, b) => a - b).filter((c, i, a) => i === 0 || c - a[i - 1] > 1.5).length)([...cap.children].filter(e => e.getClientRects().length && !e.matches('.fim-sum.is-empty')).map(e => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)) // centres within 1.5 px = one row
        return { looks: [...new Set(acts.map(a => a.look))], n: acts.length, icons: acts.every(a => a.icon), sep: Boolean(sr && sr.width >= 1 && sr.height >= 12 && sr.right <= cr.left && others.every(r => r <= sr.left)), clearLast: others.every(r => r <= cr.left), rows } }, IM)
      PL.step(sys.n >= 2 && sys.looks.length === 1 && sys.icons, at + ': A1 Keep, Use in Shoot and Open large share one button style, each with an icon ' + JSON.stringify(sys))
      PL.step(sys.sep && sys.clearLast && sys.rows === 1, at + ': A1 Close sits last, behind a divider, and the bar is one row ' + JSON.stringify(sys))
      await PL.page.hover(IM + '[data-testid="fim-clear"]'); await PL.page.waitForTimeout(300) // past the .12s colour transition
      const hov = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fim-clear"]'); return { color: getComputedStyle(b).color, text: b.textContent, icon: Boolean(b.querySelector('svg.fw-ic')), title: b.title } }, IM)
      await PL.page.mouse.move(1, 1)
      // Item 19: Clear became Close (the picture stays in Recent): not destructive, so no danger colour; an x icon and the word Close.
      PL.step(hov.color !== 'rgb(231, 94, 120)' && hov.text === 'Close' && hov.icon && hov.title === 'Close picture', at + ': A1 Close (item 19) is not marked destructive (hover colour ' + hov.color + '), reads Close with an x icon ' + JSON.stringify(hov))
      if (S.tag !== '1600') continue
      // ---- A6: Recent in Image ----
      const VEND = '[data-testid="media-col-item"][data-job-id="imgjob_' + 'b'.repeat(32) + '"] button' // w2-shell: Recent became the Media column (same click, new selector)
      await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]').catch(() => {}) /* w4-image: Info is the top of History */
      await PL.page.waitForSelector(VEND, { timeout: 5000 }).catch(() => {})
      const lbl = await PL.page.getAttribute(VEND, 'aria-label').catch(() => '')
      await PL.page.click(VEND)
      await PL.page.waitForFunction(s => { const p = document.querySelector(s + '[data-testid="fw-info-prompt"]'); return p && /Vending machine/.test(p.textContent) }, IM, { timeout: 5000 }).catch(() => {})
      await PL.page.waitForTimeout(250)
      const a6 = await PL.page.evaluate(s => ({ media: document.querySelectorAll('[data-testid="film-suite-media"]').length, hidden: document.querySelector('[data-slot="image"]').hidden, img: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), prompt: (document.querySelector(s + '[data-testid="fw-info-prompt"]') || {}).textContent || '', lb: document.querySelectorAll('[data-testid="lightbox"]').length }), IM)
      const b3 = await box()
      PL.step(a6.media === 0 && !a6.hidden && a6.img && a6.prompt === 'Vending machine, direct flash' && a6.lb === 0 && / in Image$/.test(lbl || ''), 'WP10 A6: with Image open a Recent picture click opens it on the Image canvas, not in Media ' + JSON.stringify({ ...a6, lbl }))
      PL.step(b3.stage === b2.stage && b3.cap === b2.cap, 'WP10 A6: opening a Recent picture does not move the stage or the bar ' + JSON.stringify({ before: b2.stage, after: b3.stage }))
      // Agent parity: open_result for the same kept picture shows the same prompt (its record, not "—").
      await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.waitForTimeout(250)
      const ag = await PL.page.evaluate(async () => { const B = window.__fake.bridge; let ack = null
        for (let tries = 0; tries < 3; tries += 1) { const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''); const now = Date.now() / 1000
          B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action: 'open_result', payload: { job_id: 'imgjob_' + 'b'.repeat(32) }, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
          for (let i = 0; i < 200 && !B.acks[id]; i += 1) await new Promise(r => setTimeout(r, 50)); ack = B.acks[id] || null
          if (!ack || ack.reason_code !== 'image_state_conflict') break; await new Promise(r => setTimeout(r, 150)) }
        return ack ? (ack.ok ? 'ok' : ack.reason_code) : null })
      await PL.page.waitForFunction(s => { const p = document.querySelector(s + '[data-testid="fw-info-prompt"]'); return p && /Vending machine/.test(p.textContent) }, IM, { timeout: 5000 }).catch(() => {})
      const agPrompt = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fw-info-prompt"]') || {}).textContent || '', IM)
      PL.step(ag === 'ok' && agPrompt === 'Vending machine, direct flash' && agPrompt === a6.prompt, 'WP10 A6: the agent\'s open_result of the same kept picture shows the same prompt ' + JSON.stringify({ ag, agPrompt }))
      await PL.page.dblclick(VEND)
      await PL.page.waitForSelector('[data-testid="lightbox"]', { timeout: 3000 }).catch(() => {})
      const lb = await PL.page.evaluate(() => { const l = document.querySelector('[data-testid="lightbox"]'); return l ? l.dataset.kind : null })
      PL.step(lb === 'image', 'WP10 A6: a double-click on a Recent picture still opens the large view (' + lb + ')')
      await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
      // w2-shell: on Image the column shows pictures; switch Videos on to reach the clip Recent listed beside them.
      await mediaToggle(PL.page, ['video']); await PL.page.waitForTimeout(200) /* Changed by w32-fix5 GEM-202: Type is a tick in the funnel menu */
      await PL.page.click('[data-testid="media-col-item"][data-kind="video"] >> nth=0 >> button')
      await PL.page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 3000 }).catch(() => {})
      const vm = await PL.page.evaluate(() => ({ media: document.querySelectorAll('[data-testid="film-suite-media"]').length, sel: document.querySelectorAll('[data-testid="film-suite-media"] [data-testid="media-tile"].is-selected[data-kind="video"]').length }))
      PL.step(vm.media === 1 && vm.sel === 1, 'WP10 A6: a clip in Recent still opens Media with that clip selected ' + JSON.stringify(vm))
      await PL.page.click('[data-testid="media-back"]').catch(() => {}); await PL.page.waitForTimeout(200)
      await mediaToggle(PL.page, ['video']).catch(() => {})
    }
    PL.frame = null; PL.liveMode = null; PL.v2Mode = null
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
}
