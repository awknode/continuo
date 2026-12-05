'use strict'
// Lane fs-pin: a ComfyUI update must not lock H3. Mounted Shoot against faked
// /generation/health answers (no backend, nothing rendered):
//   - an untested engine version with a matching node schema is Ready, Generate
//     is enabled, and one quiet line says the version is untested (no modal,
//     no accent colour; text >= the type floor, inside the model head, at
//     1600x1000 and in the 496x790 split pane)
//   - a tested version shows no such line
//   - schema drift names the node and input in the health label and blocks Generate
//   - the line and the label pass the vocabulary deny-list (no "ComfyUI", "workflow")
// Screenshots go to $SHOTS (default: $TMPDIR/shots) when set.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/mount.cjs')
const { MIN_TEXT_PX } = require('./lib/type-scale.cjs')

const target = process.argv[2]
const { hooks } = importCandidate(target)
const fn = name => { assert.equal(typeof hooks[name], 'function', `missing exported hook: ${name}`); return hooks[name] }
const SHOTS = process.env.SHOTS || ''
const UPDATED = { comfyui_version: '0.42.0', required_frontend_version: '1.56.3', installed_templates_version: '0.11.91', required_templates_version: '0.11.91' }
const TESTED = { comfyui_version: '0.41.0', required_frontend_version: '1.55.17', installed_templates_version: '0.11.86', required_templates_version: '0.11.86' }
const DENY = /\b(ComfyUI|workflow|target|schema|runtime|fingerprint|node_schema|unverified)\b/i
const ready = (runtime, tested) => ({ state: 'ready_static', checks: {}, inference_tested: false, reason_code: null, runtime, runtime_tested: tested })

void runSuite('h3-runtime-policy', async check => {
  await check('runtime note: untested ready health gets one line naming the version; tested, foreign or blocked health none', () => {
    const note = fn('generationRuntimeNote')
    const id = { provider_id: 'comfyui-local', target_id: 'minimax-h3-frames-v1' }
    assert.equal(note({ ...id, ...ready(UPDATED, false) }, 'comfyui-local', 'minimax-h3-frames-v1'),
      'Engine version 0.42.0 is untested with this model. The first take checks it.')
    assert.equal(note({ ...id, ...ready(TESTED, true) }, 'comfyui-local', 'minimax-h3-frames-v1'), '')
    assert.equal(note({ ...id, ...ready(UPDATED, false) }, 'comfyui-local', 'minimax-h3-references-v1'), '')
    assert.equal(note({ ...id, state: 'incompatible', reason_code: 'incompatible_node_schema', runtime: UPDATED, runtime_tested: false }, 'comfyui-local', 'minimax-h3-frames-v1'), '')
    assert.equal(note({ ...id, ...ready({ comfyui_version: '<b>x</b>' }, false) }, 'comfyui-local', 'minimax-h3-frames-v1'),
      'This engine version is not tested with this model. The first take checks it.')
    assert.equal(note({ ...id, state: 'ready_static' }, 'comfyui-local', 'minimax-h3-frames-v1'), '') // other providers: no flag, no line
  })
  await check('health label names the changed node and input; other reasons keep their label', () => {
    const label = fn('generationHealthLabel')
    const id = { provider_id: 'comfyui-local', target_id: 'minimax-h3-references-v1' }
    assert.equal(label({ ...id, state: 'incompatible', reason_code: 'incompatible_node_schema', reason_detail: 'MiniMaxH3ReferenceToVideo.ref_videos' }, false, 'comfyui-local', 'minimax-h3-references-v1'),
      'Engine update changed MiniMaxH3ReferenceToVideo · ref_videos')
    assert.equal(label({ ...id, state: 'incompatible', reason_code: 'missing_node', reason_detail: 'MiniMaxH3AddGuide' }, false, 'comfyui-local', 'minimax-h3-references-v1'),
      'Engine update changed MiniMaxH3AddGuide')
    assert.equal(label({ ...id, state: 'incompatible', reason_code: 'incompatible_node_schema', reason_detail: 'C:/x y' }, false, 'comfyui-local', 'minimax-h3-references-v1'),
      'Provider input schema is incompatible')
    assert.equal(label({ ...id, state: 'misconfigured', reason_code: 'missing_model', reason_detail: 'UNETLoader.unet_name' }, false, 'comfyui-local', 'minimax-h3-references-v1'),
      'Required model missing')
  })

  for (const [w, h, size] of [[1600, 1000, 'wide'], [496, 790, 'narrow']]) {
    let answer = null
    const m = await mount(target, {
      viewport: { width: w, height: h },
      seed: { 'filmSuite.page.module': 'shoot', console: { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1', h3Prompt: 'A red kite rises over a beach at dusk.' } },
      rest: async (url, opts) => { if (url === '/generation/health') return { ...(window.__healthAnswer || { state: 'ready_static', checks: {}, inference_tested: false }), provider_id: opts.body.provider_id, target_id: opts.body.target_id } }
    })
    const setHealth = async value => {
      await m.page.evaluate(v => { window.__healthAnswer = v }, value)
      // Re-check: switch the model away and back (the health check runs on every target change).
      // Lane w10-video items 1-2 (board E10): H3 is one Model entry; Mode picks the target (lane p5b-vid: the one Mode switch
      // fsh-mode-switch, a button per declared mode). Under 900 px Mode sits in the Controls sheet, so it opens there first.
      // Each press waits for its own result (aria-pressed), not for time.
      const mode = async id => {
        const btn = m.page.locator(`[data-testid="fsh-mode-switch"] [data-target="${id}"]`)
        if (!(await btn.isVisible())) await m.page.getByTestId('fsh-sheet-btn-controls').click()
        await btn.click()
        await m.page.waitForFunction(t => document.querySelector(`[data-testid="fsh-mode-switch"] [data-target="${t}"]`)?.getAttribute('aria-pressed') === 'true', id, { timeout: 5000 })
      }
      await mode('minimax-h3-references-v1')
      await m.page.waitForTimeout(250)
      await mode('minimax-h3-frames-v1')
      await m.page.getByTestId('fsh-prompt-input').fill('A red kite rises over a beach at dusk.')
      await m.page.waitForFunction(() => (h => Boolean(h) && (h.dataset.tone === 'good' || /Engine|Runtime|Provider/.test(h.textContent)))(document.querySelector('[data-testid="fsh-health"]')), null, { timeout: 5000 })
      await m.page.waitForTimeout(200)
    }
    const measure = () => m.page.evaluate(() => {
      const note = document.querySelector('[data-testid="fsh-runtime-note"]')
      const head = document.querySelector('[data-testid="fsh-model"]')
      const gen = document.querySelector('[data-testid="fsh-generate"]')
      const health = document.querySelector('[data-testid="fsh-health"]')
      if (!note) return { note: null, generateDisabled: gen ? gen.disabled : null, health: health ? (health.dataset.tone === 'good' && !health.textContent ? 'good' : health.textContent) : '', dialogs: document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length }
      const r = note.getBoundingClientRect(), H = head.getBoundingClientRect(), cs = getComputedStyle(note), t2 = (() => { /* the muted text colour (--fw-t2) resolved in the head itself: the .fsh-runs row it was read from went with Runs on (lane w10-video item 1) */ const p = document.createElement('i'); p.style.color = 'var(--fw-t2)'; head.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c })()
      return {
        note: note.textContent, font: parseFloat(cs.fontSize), color: cs.color, mutedColor: t2, weight: cs.fontWeight, bg: cs.backgroundColor, border: cs.borderTopWidth,
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], inside: r.left >= H.left - 1 && r.right <= H.right + 1 && r.top >= H.top - 1 && r.bottom <= H.bottom + 1,
        hscroll: document.documentElement.scrollWidth > innerWidth + 1, generateDisabled: gen ? gen.disabled : null, health: health ? (health.dataset.tone === 'good' && !health.textContent ? 'good' : health.textContent) : '',
        dialogs: document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length
      }
    })
    const shot = async name => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await m.page.screenshot({ path: path.join(SHOTS, `h3-runtime-${name}-${size}.png`) }) }
    try {
      await enterShoot(m)
      await check(`${size}: untested engine version with a matching schema is Ready, Generate enabled, one quiet line`, async () => {
        await setHealth(ready(UPDATED, false))
        answer = await measure()
        console.log(`  measured ${size}: ${JSON.stringify(answer)}`)
        assert.equal(answer.note, 'Engine version 0.42.0 is untested with this model. The first take checks it.')
        assert.equal(answer.health, 'good') // p0-fix item 2: ready = tone good, no "Ready" word
        assert.equal(answer.generateDisabled, false)
        assert.equal(answer.dialogs, 0)
        assert.ok(answer.font >= MIN_TEXT_PX, `font ${answer.font}`)
        assert.equal(answer.color, answer.mutedColor, 'the line uses the muted text colour, no accent')
        assert.ok(Number(answer.weight) < 600, `weight ${answer.weight}`)
        assert.equal(answer.bg, 'rgba(0, 0, 0, 0)')
        assert.equal(answer.border, '0px')
        assert.ok(answer.inside, `inside the model head ${JSON.stringify(answer.rect)}`)
        assert.equal(answer.hscroll, false)
        assert.doesNotMatch(answer.note, DENY)
        await shot('untested')
      })
      await check(`${size}: a tested version shows no line`, async () => {
        await setHealth(ready(TESTED, true))
        const now = await measure()
        assert.equal(now.note, null)
        assert.equal(now.health, 'good')
        assert.equal(now.generateDisabled, false)
        await shot('tested')
      })
      await check(`${size}: schema drift names node and input and blocks Generate`, async () => {
        await setHealth({ state: 'incompatible', checks: {}, inference_tested: false, reason_code: 'incompatible_node_schema', reason_detail: 'KSamplerSelect.sampler_name', runtime: UPDATED, runtime_tested: false })
        const now = await measure()
        assert.equal(now.note, null)
        assert.match(now.health, /Engine update changed KSamplerSelect · sampler_name/)
        // Changed by w39-regress: since c341aeee ("Explain and guard unavailable Video Generate", shared GenerateButton) an
        // off Generate with a reason is aria-disabled, focusable and titled "Generate · <reason>", not natively disabled
        // (`gen.disabled` is false for it). Blocked now means all of: aria-disabled, the exact title naming node and
        // input, a real click prevented, and no /submit sent (was: the disabled attribute alone).
        const submitsBefore = (await m.sentRequests()).filter(r => r.url === '/submit').length
        const off = await m.page.evaluate(() => { const b = document.querySelector('[data-testid="fsh-generate"]'); const click = new MouseEvent('click', { bubbles: true, cancelable: true }); b.dispatchEvent(click)
          return { native: b.disabled, aria: b.getAttribute('aria-disabled'), title: b.title, prevented: click.defaultPrevented, tab: b.tabIndex >= 0 } })
        // w39-rcfix (wait ratchet): wait for the event the step forbids, not a fixed time: resolve as soon as a further /submit
        // is recorded, else after the same 150 ms window the fixed wait gave it (as strict as before, no longer a blind sleep).
        await m.page.waitForFunction(n => window.__requests.filter(r => r.url === '/submit').length > n, submitsBefore, { timeout: 150 }).catch(() => null)
        assert.equal(off.native || off.aria === 'true', true, `Generate is off ${JSON.stringify(off)}`)
        assert.equal(off.native || off.title === 'Generate · Engine update changed KSamplerSelect · sampler_name', true, `the off Generate names action and reason ${JSON.stringify(off)}`)
        assert.equal(off.native || (off.prevented && off.tab), true, `the off Generate swallows its click and stays reachable ${JSON.stringify(off)}`)
        assert.equal((await m.sentRequests()).filter(r => r.url === '/submit').length, submitsBefore, 'a click on the blocked Generate sends no /submit')
        const why = await m.page.evaluate(() => document.querySelector('[data-testid="fsh-generate-why"]')?.textContent || '')
        assert.equal(why, 'Engine update changed KSamplerSelect · sampler_name')
        assert.doesNotMatch(now.health + ' ' + why, DENY)
        await shot('drift')
      })
      await check(`${size}: no runtime errors`, () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }
})
