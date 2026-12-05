'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section R2A (run alone with --only R2A).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    const lastSubmit = () => PL.page.evaluate(() => window.__fake.submits[window.__fake.submits.length - 1] || null)
    const paneW = () => PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const r = e => e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().width) : 0
      const m = document.querySelector('[data-testid="film-suite-module"]').getBoundingClientRect(), c = q('[data-testid="fim-stage"]').getBoundingClientRect(), fim = q('[data-testid="fim"]').getBoundingClientRect()
      const si = q('[data-testid="fw-split-insp"]'), sd = q('[data-testid="fw-split-dock"]')
      return { insp: r(q('[data-testid="fim-controls"]')), dock: r(q('[data-testid="fw-dock"]')), canvas: Math.round(c.width), fim: Math.round(fim.width), share: Math.round(c.width / fim.width * 100),
        si: si ? { now: Number(si.getAttribute('aria-valuenow')), max: Number(si.getAttribute('aria-valuemax')), role: si.getAttribute('role') } : null, sd: sd ? { now: Number(sd.getAttribute('aria-valuenow')), max: Number(sd.getAttribute('aria-valuemax')) } : null,
        stripI: Boolean(q('[data-testid="fw-strip-insp"]')), stripD: Boolean(q('[data-testid="fw-strip-dock"]')) } }, IM)
    const textCut = () => PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); const out = []
      for (const e of root.querySelectorAll('*')) { if (!e.getClientRects().length || e.closest('[hidden], style, select, option')) continue
        if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
        const cs = getComputedStyle(e); if (e.scrollWidth > e.clientWidth + 1 && cs.overflowX === 'hidden' && !e.closest('[title]')) out.push(e.textContent.trim().slice(0, 30)) }
      return out }, IM)
    for (const S of [{ tag: '1920', w: 1920, h: 1080 }, { tag: '1600', w: 1600, h: 1000 }, { tag: 'split', w: 496, h: 790, split: true }]) {
      PL.frame = S.split ? { w: S.w, h: S.h } : null
      await PL.page.setViewportSize(S.split ? { width: S.w + 960, height: S.h } : { width: S.w, height: S.h })
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'
      await PL.install('full')
      await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(400)
      const at = 'R2 ' + S.tag
      // ---- (1) resize ----
      if (!S.split) {
        // w4-image (E19/G1): one resizable pane, the inspector on the right; the left dock is gone (the Media column sits there).
        const p0 = await paneW()
        PL.step(p0.si && p0.si.role === 'separator' && p0.si.now === p0.insp && p0.insp === 300 && !p0.sd && p0.dock === 0, at + ': one drag handle (the inspector, a separator whose aria-valuenow is its width, 300 px), no dock handle ' + JSON.stringify(p0))
        const hb = await PL.page.locator(IM + '[data-testid="fw-split-insp"]').boundingBox()
        // The handle grows its pane away from the canvas: towards the screen edge its pane sits on (controls right).
        const gi = await PL.page.getAttribute(IM + '[data-testid="fw-split-insp"]', 'data-side').then(v => v === 'left' ? 1 : -1)
        await PL.page.mouse.move(hb.x + hb.width / 2, hb.y + 200); await PL.page.mouse.down(); await PL.page.mouse.move(hb.x + hb.width / 2 + 60 * gi, hb.y + 200, { steps: 5 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(150)
        const p1 = await paneW()
        PL.step(Math.abs(p1.insp - p0.insp - 60) <= 1 && p1.si.now === p1.insp, at + ': dragging the controls handle 60 px widens the controls by 60 px (' + p0.insp + ' -> ' + p1.insp + ')')
        const widenKey = gi === 1 ? 'ArrowRight' : 'ArrowLeft'
        await PL.page.focus(IM + '[data-testid="fw-split-insp"]'); await PL.page.keyboard.press(widenKey); await PL.page.keyboard.press(widenKey); await PL.page.waitForTimeout(100)
        const p2 = await paneW()
        PL.step(p2.insp === p1.insp + 16 && p2.si.now === p2.insp, at + ': two arrow presses away from the canvas on the focused handle widen the inspector by 16 px (' + p1.insp + ' -> ' + p2.insp + ')')
        const stored = await PL.page.evaluate(() => window.__storage['filmSuite.image.inspectorWidth'])
        PL.step(stored === p2.insp, at + ': the width is remembered under a namespaced key ' + JSON.stringify(stored))
        // Drag as far as it goes: the canvas keeps >= 40 % of the module.
        await PL.page.focus(IM + '[data-testid="fw-split-insp"]'); await PL.page.keyboard.press('End'); await PL.page.waitForTimeout(150)
        const p3 = await paneW()
        PL.step(p3.share >= 40 && p3.canvas >= Math.floor(p3.fim * 0.4) - 48, at + ': with the inspector at its maximum the canvas keeps its share (' + p3.share + '% of ' + p3.fim + ' px, insp ' + p3.insp + ')')
        await PL.shot('r2-' + S.tag + '-resize')
        // Reload: the width comes back.
        await PL.install('full'); await PL.page.waitForSelector(IM + '[data-testid="fw-split-insp"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(300)
        const p4 = await paneW()
        PL.step(p4.insp === p3.insp, at + ': after a remount the remembered width is back (' + p4.insp + ')')
        await PL.page.dblclick(IM + '[data-testid="fw-split-insp"]'); await PL.page.waitForTimeout(150)
        const p5 = await paneW()
        PL.step(p5.insp === p0.insp, at + ': double-click resets the width (' + p5.insp + ')')
        // Collapse to a strip and back with one click each (the inspector's x in its tab row, the strip's open button).
        await PL.page.click(IM + '[data-testid="fim-insp-collapse"]'); await PL.page.waitForTimeout(150)
        const p6 = await paneW()
        PL.step(p6.stripI && !p6.stripD && p6.insp === 0 && p6.dock === 0 && p6.share >= 80, at + ': the inspector collapses to an icon strip; the canvas takes the room (' + p6.share + '%)')
        await PL.page.click(IM + '[data-testid="fw-strip-insp-open"]'); await PL.page.waitForTimeout(150)
        const p7 = await paneW()
        PL.step(!p7.stripI && p7.insp === p0.insp, at + ': one click on the strip opens the inspector again (' + p7.insp + ')')
      } else {
        const sp = await PL.page.evaluate(s => ({ splits: [...document.querySelectorAll(s + '.fw-split, ' + s + '.fw-pstrip')].filter(e => e.getClientRects().length).length, sheetBtns: document.querySelectorAll(s + '[data-testid^="fw-sheet-btn-"]').length }), IM)
        PL.step(sp.splits === 0 && sp.sheetBtns === 2, at + ': the split pane keeps the side-sheet behaviour (no drag handles; Settings and History sheet buttons, w4-image G1) ' + JSON.stringify(sp))
        await PL.shot('r2-' + S.tag + '-resize')
      }
      // ---- (2) model file choice ----
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]')
      await PL.page.click(IM + '[data-testid="fim-model-file-toggle"]'); await PL.page.waitForTimeout(150)
      // WP6 M2: one boxed select per role; every file the engine lists (fake /model-files) joins the catalog files.
      await PL.page.waitForFunction(s => { const p = document.querySelector(s + '[data-testid="fim-model-files"]'); return p && p.dataset.live === 'ready' }, IM, { timeout: 4000 }).catch(() => {})
      const mf = await PL.page.evaluate(s => ({ mode: document.querySelector(s + '[data-testid="fim-model-files"]').dataset.mode, live: document.querySelector(s + '[data-testid="fim-model-files"]').dataset.live, files: [...document.querySelectorAll(s + '[data-testid="fim-model-file-select"][data-role="diffusion_model"] option')].map(b => b.dataset.file + ':' + (b.disabled ? 'off' : 'on') + ':' + b.selected), note: (document.querySelector(s + '[data-testid="fim-model-file-note"]') || {}).textContent || '' }), IM) // WP3 T6: the panel note is gone
      PL.step(mf.mode === 'choose' && mf.live === 'ready' && mf.files.includes('krea2_turbo_int8_convrot.safetensors:on:true') && mf.files.includes('krea2_raw_int8_convrot.safetensors:on:false') && mf.files.includes('krea2_turbo_bf16.safetensors:off:false') && mf.files.includes('my_finetune_v3.safetensors:on:false') && !/next update/i.test(mf.note), at + ': Model files offers every catalog file and every live engine file of each role; the missing one is listed but cannot be picked ' + JSON.stringify(mf))
      await PL.page.selectOption(IM + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]', 'krea2_raw_int8_convrot.safetensors'); await PL.page.waitForTimeout(150)
      const line = await PL.page.getAttribute(IM + '[data-testid="fim-model-line"]', 'data-line')
      PL.step(line === 'Krea 2 · Turbo · krea2_raw_int8_convrot', at + ': the header names the chosen file (' + line + ')')
      const mt = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fim-model-line"]'); return { title: e.title, text: e.textContent, cut: e.scrollWidth > e.clientWidth + 1 } }, IM)
      PL.step(/krea2_raw_int8_convrot\.safetensors/.test(mt.title) && !/krea2_/.test(mt.text), at + ': the model button carries the full file name only as its tooltip ' + JSON.stringify(mt))
      await PL.shot('r2-' + S.tag + '-model-file')
      // WP6: the model popover at this viewport (screenshot only).
      await PL.page.click(IM + '[data-testid="fim-family"]'); await PL.page.waitForTimeout(120); await PL.shot('r2-' + S.tag + '-model-popover'); await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(80)
      await PL.page.click(IM + '[data-testid="fim-model-file-toggle"]'); await PL.page.waitForTimeout(120)  // one panel at a time: reopen Model files
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]')
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a lighthouse in fog')
      const s0 = await PL.page.evaluate(() => window.__fake.submits.length)
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(n => window.__fake.submits.length > n, s0, { timeout: 5000 }).catch(() => {})
      const sub1 = await lastSubmit()
      PL.step(sub1 && sub1.render_spec.schema === 'studio.krea2-render-spec/2' && sub1.render_spec.files.diffusion_model === 'krea2_raw_int8_convrot.safetensors' && sub1.render_spec.files.text_encoder === 'qwen3vl_4b_fp8_scaled.safetensors' && sub1.render_spec.profile === 'turbo', at + ': the chosen file is in the submitted render spec v2 ' + JSON.stringify(sub1 && sub1.render_spec.files))
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
      const remembered = await PL.page.evaluate(() => window.__storage['filmSuite.image.modelFiles'])
      PL.step(remembered && remembered.turbo && remembered.turbo.diffusion_model === 'krea2_raw_int8_convrot.safetensors', at + ': the choice is remembered per preset ' + JSON.stringify(remembered))
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]')
      // WP6 M2: the default is the option marked default (the old Default link is the select itself).
      await PL.page.selectOption(IM + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]', 'krea2_turbo_int8_convrot.safetensors'); await PL.page.waitForTimeout(150)
      const line2 = await PL.page.getAttribute(IM + '[data-testid="fim-model-line"]', 'data-line')
      const remembered2 = await PL.page.evaluate(() => window.__storage['filmSuite.image.modelFiles'])
      PL.step(line2 === 'Krea 2 · Turbo · krea2_turbo_int8_convrot' && !(remembered2 && remembered2.turbo), at + ': the default file goes back to the preset file and clears the choice (' + line2 + ' ' + JSON.stringify(remembered2) + ')')
      // WP6 M2: a file only the engine lists (not in the catalog) is selectable and is what gets submitted.
      await PL.page.selectOption(IM + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]', 'my_finetune_v3.safetensors'); await PL.page.waitForTimeout(150)
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]')
      const sC = await PL.page.evaluate(() => window.__fake.submits.length)
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(n => window.__fake.submits.length > n, sC, { timeout: 5000 }).catch(() => {})
      const subC = await lastSubmit()
      PL.step(subC && subC.render_spec.files.diffusion_model === 'my_finetune_v3.safetensors' && subC.render_spec.files.vae === 'qwen_image_vae.safetensors', at + ': a custom engine file is selectable and submitted in render spec v2 ' + JSON.stringify(subC && subC.render_spec.files))
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]')
      if (!(await PL.page.locator(IM + '[data-testid="fim-model-files"]').count())) await PL.page.click(IM + '[data-testid="fim-model-file-toggle"]')
      await PL.page.selectOption(IM + '[data-testid="fim-model-file-select"][data-role="diffusion_model"]', 'krea2_turbo_int8_convrot.safetensors'); await PL.page.waitForTimeout(150)
      await PL.page.click(IM + '[data-testid="fim-model-file-toggle"]')
      // ---- (3) pictures per run + format -> render spec, grid ----
      await PL.page.selectOption(IM + 'select[aria-label="Format"]', '16:9')
      await PL.page.fill(IM + 'input[aria-label="Batch"]', '4'); await PL.page.waitForTimeout(100)
      // WP4: Size is now always-editable W × H fields; the megapixels ride in data-mp and the row tooltip.
      const ro = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-size-readout"]'); return [r.querySelector('input[aria-label="Width"]').value, r.querySelector('input[aria-label="Height"]').value].join(' × ') + ' · ' + r.dataset.mp }, IM)
      PL.step(ro === '1360 × 768 · 1.00 MP', at + ': format 16:9 reads 1360 × 768 with a megapixel readout (' + ro + ')')
      // A5: megapixel targets scale the format inside the catalog bounds; unreachable targets are off.
      // Item 3/E5 (lane panel): MP is a number field; "on" is its value, "off" the targets over its bound at this aspect.
      const mpRead = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-size-readout"]'); const m = document.querySelector(s + 'input[aria-label="Megapixels"]')
        const max = Number(m.getAttribute('aria-valuemax'))
        return { size: r.querySelector('input[aria-label="Width"]').value + 'x' + r.querySelector('input[aria-label="Height"]').value, on: String(Number(m.value)), off: [0.5, 1, 1.5, 2, 4].filter(mp => mp > max).join() } }, IM)
      const mpSet = async v => { await PL.page.fill(IM + 'input[aria-label="Megapixels"]', v); await PL.page.locator(IM + 'input[aria-label="Megapixels"]').blur(); await PL.page.waitForTimeout(100) }
      const mp1 = await mpRead()
      await mpSet('2')
      const mp2 = await mpRead()
      PL.step(mp1.on === '1' && mp1.off === '4' && mp2.size === '1936x1088' && mp2.on === '2', at + ': MP 2 makes 16:9 1936 × 1088, 4 MP is off at 16:9 ' + JSON.stringify([mp1, mp2]))
      await PL.page.locator(IM + 'input[aria-label="Megapixels"]').scrollIntoViewIfNeeded(); await PL.shot('r2-' + S.tag + '-mp')
      await PL.page.fill(IM + '[data-testid="fw-size-readout"] input[aria-label="Width"]', '1000'); await PL.page.press(IM + '[data-testid="fw-size-readout"] input[aria-label="Width"]', 'Enter'); await PL.page.waitForTimeout(100)
      await mpSet('1')
      const mpC = await mpRead()
      const fmtC = await PL.page.$eval(IM + 'select[aria-label="Format"]', e => e.value)
      PL.step(Math.abs(Number(mpC.on) - 1) <= 0.03 && fmtC === 'custom' && /^\d+x\d+$/.test(mpC.size) && Math.abs(mpC.size.split('x').reduce((a, b) => a * b) / 1048576 - 1) <= 0.03, at + ': a custom size keeps its aspect and moves to 1 MP ' + JSON.stringify([mpC, fmtC]))
      await PL.page.selectOption(IM + 'select[aria-label="Format"]', '16:9'); await PL.page.waitForTimeout(100)
      const mpBack = await mpRead()
      PL.step(mpBack.size === '1360x768' && mpBack.on === '1', at + ': back to 16:9 at 1 MP reads 1360 × 768 ' + JSON.stringify(mpBack))
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]')
      const s1 = await PL.page.evaluate(() => window.__fake.submits.length)
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(n => window.__fake.submits.length > n, s1, { timeout: 5000 }).catch(() => {})
      const sub2 = await lastSubmit()
      PL.step(sub2 && sub2.render_spec.batch_size === 4 && sub2.render_spec.width === 1360 && sub2.render_spec.height === 768 && sub2.width === 1360 && sub2.height === 768 && sub2.render_spec.batch_index === 0, at + ': batch 4 and 16:9 are in the submitted render spec ' + JSON.stringify(sub2 && { b: sub2.render_spec.batch_size, w: sub2.render_spec.width, h: sub2.render_spec.height }))
      await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fw-grid-tile"][data-state="done"]').length === 4, IM, { timeout: 20000 }).catch(() => {})
      const g = await PL.page.evaluate(s => { const t = [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')]; const c = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect()
        return { n: t.length, done: t.filter(e => e.dataset.state === 'done').length, inside: t.every(e => { const r = e.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1 }), ar: t.length ? Math.round(t[0].getBoundingClientRect().width / t[0].getBoundingClientRect().height * 100) / 100 : 0, cols: Number(document.querySelector(s + '[data-testid="fw-grid"]').dataset.cols) } }, IM)
      PL.step(g.n === 4 && g.done === 4 && g.inside && Math.abs(g.ar - 1.77) < 0.03, at + ': the canvas shows a grid of 4 pictures in 16:9, inside the canvas ' + JSON.stringify(g))
      // Hover shows the actions; Keep keeps exactly that picture.
      const t2 = PL.page.locator(IM + '[data-testid="fw-grid-tile"]').nth(1)
      await t2.hover(); await PL.page.waitForTimeout(200)
      const op = await t2.locator('.fw-gtile-acts').evaluate(e => getComputedStyle(e).opacity)
      PL.step(op === '1', at + ': hovering a picture shows its actions (opacity ' + op + ')')
      const vis = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')].map((t, i) => { const a = t.querySelector('.fw-gtile-acts'); const cs = a ? getComputedStyle(a) : null; return cs && Number(cs.opacity) > 0.05 && cs.visibility === 'visible' ? i : -1 }).filter(i => i >= 0), IM)
      const v1 = await vis()
      const selAt = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')].findIndex(t => t.getAttribute('aria-selected') === 'true'), IM)
      // P3S-7 spec change: the selected picture keeps its actions too; besides it only the hovered picture shows actions.
      PL.step(selAt >= 0 && JSON.stringify(v1) === JSON.stringify([...new Set([selAt, 1])].sort()), at + ': only the hovered picture (and the selected one) shows actions ' + JSON.stringify({ v1, selAt }))
      const acts = await t2.evaluate(t => { const a = t.querySelector('.fw-gtile-acts'); return { h: Math.round(a.getBoundingClientRect().height), btns: [...a.querySelectorAll('button')].map(b => ({ t: b.title, a: b.getAttribute('aria-label') || '', text: b.textContent.trim() })) } })
      PL.step(acts.h <= 48 && acts.btns.length >= 4 && acts.btns.every(b => b.t && b.a), at + ': every picture action has a tooltip and an aria-label; the action bar covers at most 48 px ' + JSON.stringify(acts))
      if (S.tag === '1600') await PL.shot('r2-' + S.tag + '-batch-grid-hover')
      const k0 = await PL.page.evaluate(() => window.__fake.keeps.length)
      const id2 = await t2.getAttribute('data-job')
      await t2.locator('[data-testid="fw-grid-keep"]').click()
      await PL.page.waitForFunction(n => window.__fake.keeps.length > n, k0, { timeout: 4000 }).catch(() => {})
      await PL.page.waitForTimeout(400)
      const kept = await PL.page.evaluate(([n, id]) => ({ n: window.__fake.keeps.length - n, id: (window.__fake.keeps[window.__fake.keeps.length - 1] || {}).image_producer_job_id === id }), [k0, id2])
      PL.step(kept.n === 1 && kept.id && await t2.getAttribute('aria-label').then(a => /kept/.test(a)), at + ': Keep on picture 2 keeps exactly picture 2 ' + JSON.stringify(kept))
      // Use these settings puts picture 3's seed back.
      const t3 = PL.page.locator(IM + '[data-testid="fw-grid-tile"]').nth(2)
      await t3.hover(); await t3.locator('[data-testid="fw-grid-restore"]').click(); await PL.page.waitForTimeout(150)
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]')
      const seedNow = await PL.page.inputValue(IM + 'input[aria-label="Seed"]')
      PL.step(seedNow === String(sub2.seed + 2), at + ': "Use these settings" on picture 3 puts its seed back (' + seedNow + ' = ' + (sub2.seed + 2) + ')')
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]')
      // Keyboard: arrows move between pictures, Enter opens one.
      await PL.page.focus(IM + '[data-testid="fw-grid-tile"]:nth-child(1)')
      await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(80)
      const f1 = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')].indexOf(document.activeElement), IM)
      await PL.page.keyboard.press(g.cols === 2 ? 'ArrowDown' : 'ArrowRight'); await PL.page.waitForTimeout(80)
      const f2 = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')].indexOf(document.activeElement), IM)
      PL.step(f1 === 1 && f2 === (g.cols === 2 ? 3 : 2), at + ': arrow keys move between pictures (' + f1 + ', ' + f2 + ')')
      await PL.page.focus(IM + '[data-testid="fw-grid-tile"]:nth-child(4)'); await PL.page.waitForTimeout(250)
      const v2 = await vis()
      // P3S-7 (IMG-066): at rest (mouse off the grid, no hover) no action button inside the selected tile has
      // computed opacity 0 or visibility hidden (button or any ancestor up to the tile). Red on a5fcdb9b (opacity 0 until hover).
      {
        await PL.page.mouse.move(2, 2); await PL.page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() })
        await PL.page.waitForFunction(s => !document.querySelector(s + '[data-testid="fw-grid-tile"]:hover') && !document.querySelector(s + '[data-testid="fw-grid-tile"].is-act') && !document.querySelector(s + '[data-testid="fw-grid"]').contains(document.activeElement), IM, { timeout: 2000 }).catch(() => {})
        await PL.page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="fw-grid-tile"][aria-selected="true"] .fw-gtile-acts'); return t && getComputedStyle(t).opacity === '1' }, IM, { timeout: 1500 }).catch(() => {})
        const rest = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-grid-tile"][aria-selected="true"]'); if (!t) return null
          const bad = []; const btns = [...t.querySelectorAll('button')]
          for (const b of btns) for (let x = b; x && x !== t.parentElement; x = x.parentElement) { const c = getComputedStyle(x); if (Number(c.opacity) === 0 || c.visibility === 'hidden') { bad.push((b.dataset.testid || b.getAttribute('aria-label')) + '@' + (x.className || x.tagName) + ':' + c.opacity + '/' + c.visibility); break } }
          return { n: btns.length, ids: btns.map(b => b.dataset.testid), bad, hover: Boolean(t.matches(':hover')), act: t.classList.contains('is-act'), focus: t.contains(document.activeElement) } }, IM)
        await PL.page.focus(IM + '[data-testid="fw-grid-tile"]:nth-child(4)')
        PL.step(rest && rest.n >= 3 && ['fw-grid-keep', 'fw-grid-restore', 'fw-grid-vary'].every(id => rest.ids.includes(id)) && rest.bad.length === 0 && !rest.hover && !rest.act && !rest.focus, at + ': P3S-7 the selected tile shows Keep, Use these settings and Vary at rest (no opacity 0 / visibility hidden without hover) ' + JSON.stringify(rest))
      }
      PL.step(v2.length === 1 && v2[0] === 3, at + ': with the mouse left on picture 3, focusing picture 4 shows only picture 4 actions ' + JSON.stringify(v2))
      const ring = await PL.page.evaluate(s => { const t = document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')[3]; const cs = getComputedStyle(t), af = getComputedStyle(t, '::after'); return { shadow: cs.boxShadow, outline: cs.outlineStyle, offset: cs.outlineOffset, after: af.boxShadow, sel: t.getAttribute('aria-selected') } }, IM)
      const outer = ring.shadow !== 'none' && ring.shadow.split(/,(?![^(]*\))/).some(x => !/inset/.test(x))
      PL.step(!outer && (ring.outline === 'none' || parseFloat(ring.offset) <= -2) && /inset/.test(ring.after) && (m => !!m && Math.max(+m[1], +m[2], +m[3]) - Math.min(+m[1], +m[2], +m[3]) <= 16 && +m[1] + +m[2] + +m[3] >= 540)(ring.after.match(/rgba?\((\d+), (\d+), (\d+)/)) && ring.sel === 'true', at + ': the selected picture has a neutral inset frame; nothing is drawn outside the tile ' + JSON.stringify(ring))
      if (!S.split) {
        await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForTimeout(150) // w4-image: Info is the top of the History tab
        const inf = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const dl = [...document.querySelectorAll(s + '[data-testid="fw-info"] dt')].reduce((o, dt) => (o[dt.textContent] = dt.nextElementSibling ? dt.nextElementSibling.textContent : '', o), {}); return { title: (q('[data-testid="fw-info-title"]') || {}).textContent || '', seed: dl.Seed || '' } }, IM)
        PL.step(inf.title === 'Picture 4 of 4 · seed ' + (sub2.seed + 3) && inf.seed === String(sub2.seed + 3), at + ': Info follows the selected picture and says which one ' + JSON.stringify(inf))
        await PL.page.click(IM + '[data-testid="fim-restore"]', { timeout: 3000 }).catch(() => {}); await PL.page.waitForTimeout(150)
        const seed4 = await PL.page.inputValue(IM + 'input[aria-label="Seed"]')
        PL.step(seed4 === String(sub2.seed + 3), at + ': Info "Use these settings" applies picture 4 (seed ' + seed4 + ')')
        await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]'); await PL.page.focus(IM + '[data-testid="fw-grid-tile"]:nth-child(4)'); await PL.page.waitForTimeout(150)
      }
      const sd = await PL.page.evaluate(s => ({ cap: (document.querySelector(s + '[data-testid="fim-caption"]') || {}).textContent || '', next: ((document.querySelector(s + '[data-testid="fw-batch"]') || { closest: () => null }).closest('.fw-prow') || {}).title || '' }), IM) // WP3 T10: next seeds live in the Batch row tooltip
      // WP3 T5: the caption is "Seeds a–b · n kept", no instructions.
      PL.step(sd.cap.includes(' of ' + sub2.seed + '–' + (sub2.seed + 3)) && /* w39-p2-wins item 4: the seed is named once; w39-p2-green3: that one seed is the selected picture's (IMG-066), the range follows bare */ (sd.cap.match(/seed/gi) || []).length === 1 && new RegExp('^Picture (\\d+) · seed (\\d+) of ').test(sd.cap) && (m => m && Number(m[2]) === sub2.seed + Number(m[1]) - 1)(/^Picture (\d+) · seed (\d+) of /.exec(sd.cap)) && !/hover a picture/.test(sd.cap) && (S.split && !sd.next ? true : /^Seeds \d+–\d+$/.test(sd.next)), at + ': the two seed ranges say which is which ' + JSON.stringify(sd))
      await PL.shot('r2-' + S.tag + '-batch-grid')
      const open3 = await PL.page.evaluate(s => document.activeElement.dataset.job, IM)
      await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(300)
      const onCanvas = await PL.page.evaluate(s => ({ grid: document.querySelectorAll(s + '[data-testid="fw-grid"]').length, img: Boolean(document.querySelector(s + '[data-testid="image-result"] img')) }), IM)
      PL.step(onCanvas.grid === 0 && onCanvas.img, at + ': Enter opens the focused picture on the canvas ' + JSON.stringify(onCanvas))
      // The Media column groups the take's pictures (w2-shell, was: the filmstrip's 4 joined thumbnails):
      // one tile with a stack badge and the count 4 (board E3-spalte); in the 496 tile the drawer opens for it.
      await PL.page.evaluate(() => { window.__fake.feedCalls = 0 }); await PL.page.waitForTimeout(200)
      if (S.split) { await PL.page.click(MC.SHOW_COL).catch(() => {}); await PL.page.waitForTimeout(300) }
      await PL.page.waitForFunction(() => document.querySelectorAll('[data-testid="media-col-item"][data-take-group][data-stack="4"]').length >= 1, null, { timeout: 25000 }).catch(() => {})
      const grp = await PL.page.evaluate(() => { const g = [...document.querySelectorAll('[data-testid="media-col-item"][data-take-group]')]; return { n: g.reduce((k, e) => k + (Number(e.dataset.stack) || 1), 0), groups: [...new Set(g.map(e => e.dataset.takeGroup))].length, stack: (g[0] && g[0].querySelector('[data-testid="media-col-stack"]') || {}).textContent || '', title: g[0] ? g[0].title : '' } })
      if (S.split) { await PL.page.click('[data-testid="media-col-close"]').catch(() => {}); await PL.page.waitForTimeout(200) }
      PL.step(grp.n >= 4 && grp.groups >= 1 && grp.stack === '4' && /4 pictures of one take/.test(grp.title), at + ': the Media column groups the pictures of the take (one tile, stack badge 4) ' + JSON.stringify(grp))
      void open3
      const cut = await textCut()
      PL.step(cut.length === 0, at + ': no clipped text without a title in the Image module ' + JSON.stringify(cut.slice(0, 6)))
    }
    // An older backend that offers v2 but rejects it: one honest line, the run goes out with the defaults.
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.v2Mode = 'reject'; await PL.install('full'); await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(400)
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'an old backend')
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
    const old = await PL.page.evaluate(s => ({ rejected: window.__fake.rejected.length, sent: (window.__fake.submits[window.__fake.submits.length - 1] || {}).render_spec, line: (document.querySelector(s + '[data-testid="fw-v2-off"]') || {}).textContent || '' }), IM)
    // WP3 T6: the fallback still happens, without the "Restart Hermes once" note.
    PL.step(old.rejected === 1 && old.sent && old.sent.schema === 'studio.krea2-render-spec/1' && old.sent.width === 1024 && old.line === '', 'R2 old backend: a rejected v2 spec is sent again as the default v1 spec once, with one honest line ' + JSON.stringify({ r: old.rejected, s: old.sent && old.sent.schema, line: old.line }))
    PL.v2Mode = null
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
