'use strict'
// Film Suite page-live section 4c2 (run alone with --only 4c2).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const SH = '[data-slot="shoot"] '
    // Changed by w17-ainsp item 2 (Tafel 2 D2.s2a; charta audio decision 14): the timing editor is the inspector's Tempo,
    // Meter and Bar 1 sections and every edit is stored at once (no Save / Discard, no fmu-timing card). Every step of
    // this section measures the same property as before on that surface, with Undo where Discard was.
    const MT = SH + '[data-testid="fmu-aside"] '
    const INSP = '[aria-label="Timing inspector"]'
    let twCss = ''
    try {
      const req = require('module').createRequire(PL.path.join(PL.NM, 'x.js'))
      const tw = req('@tailwindcss/node'), { Scanner } = req('@tailwindcss/oxide')
      const compiler = await tw.compile('@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n', { base: PL.NM, onDependency() {} })
      twCss = compiler.build(new Scanner({ sources: [] }).scanFiles([{ content: await PL.page.evaluate(() => Array.from(document.querySelectorAll('[class]'), node => node.getAttribute('class')).join(' ')), extension: 'js' }]))
    } catch (e) { console.log('note: Tailwind utilities not compiled for the 4c-2 screenshots: ' + (e && e.message)) }
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    if (twCss) await PL.page.addStyleTag({ content: twCss })
    await PL.page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForSelector(SH + '[data-testid="fmu"]', { timeout: 6000 })
    const pick = name => PL.page.evaluate(n => { window.hermesDesktop.selectPaths = async () => ['C:/music/' + n] }, name)
    const tmCalls = (url, method) => PL.page.evaluate(([u, m]) => window.__fake.tm.calls.filter(c => c.url === u && (!m || c.method === m)).length, [url, method || null])
    const tmLast = (url, method) => PL.page.evaluate(([u, m]) => { const a = window.__fake.tm.calls.filter(c => c.url === u && (!m || c.method === m)); return a.length ? a[a.length - 1].body : null }, [url, method || null])
    const badge = () => PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fmu-timing-state"]'); return b ? b.textContent : null }, SH)
    const tState = () => PL.page.getAttribute(SH + '[data-testid="fmu-timing-state"]', 'data-state').catch(() => null)
    const stateIs = st => PL.page.waitForFunction(([s, v]) => { const e = document.querySelector(s + '[data-testid="fmu-timing-state"]'); return e && e.getAttribute('data-state') === v }, [SH, st], { timeout: 9000 }).then(() => true, () => false)
    const putsAbove = n => PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation' && c.method === 'PUT').length > k, n, { timeout: 9000 }).then(() => true, () => false)
    const openSec = async id => { if (!(await PL.page.$(SH + `[data-blk="${id}"] .fw-sec-b`))) { await PL.page.click(SH + `[data-blk="${id}"] .fw-sec-h`); await PL.page.waitForSelector(SH + `[data-blk="${id}"] .fw-sec-b`, { timeout: 4000 }) } }
    const undo = () => PL.page.click(SH + '[data-testid="aud-undo-b"]')
    const bpmIn = MT + 'input[aria-label="BPM in beats per minute"]'
    const waitPreviews = n => PL.page.waitForFunction(k => window.__fake.tm.calls.filter(c => c.url === '/music/map/preview').length >= k, n, { timeout: 5000 }).then(() => true, () => false)
    const settle = () => PL.page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
    const toTiming = () => PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="aud-insp-timing"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH)
    const sized = (w, h) => PL.page.setViewportSize({ width: w, height: h }).then(() => PL.page.waitForFunction(x => innerWidth === x, w, { timeout: 4000 })).then(settle)
    const both = async name => { await toTiming(); await PL.shot(name + '-wide'); await sized(560, 900); await toTiming()
      const nh = await PL.noHScroll(); await PL.shot(name + '-narrow'); await sized(1600, 1000); return nh }
    const reach = async () => PL.page.evaluate(s => {
      const root = document.querySelector(s + '[data-testid="fmu-aside"]'); if (!root) return { err: 'no inspector' }
      const btns = [...root.querySelectorAll('[data-testid="aud-insp-edit"] button')].filter(b => b.getClientRects().length); const last = btns[btns.length - 1]
      last.scrollIntoView({ block: 'end' }); const r = last.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2
      const top = document.elementFromPoint(x, y)
      const foot = document.querySelector(s + '[data-testid="aud-insp-foot"]') || document.querySelector('[data-testid="frame-bar"]')
      const fb = foot ? foot.getBoundingClientRect().top : innerHeight
      return { label: (last.getAttribute('aria-label') || last.textContent).slice(0, 30), bottom: Math.round(r.bottom), footTop: Math.round(fb), ok: top === last || last.contains(top), clear: r.bottom <= fb + 1 } }, SH)
    const trackName = () => PL.page.textContent(SH + '[data-testid="fmu-track"]').catch(() => '')
    const tgrid = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="mpro-tgrid"]'); return g ? { kind: g.dataset.kind, bpm: g.dataset.bpm, beats: Number(g.dataset.beatsDrawn), bars: Number(g.dataset.barsDrawn), label: (document.querySelector(s + '[data-testid="mpro-tgrid-label"]') || {}).textContent || '', dashed: g.dataset.dashed === 'true' || /dash/.test(g.getAttribute('class') || '') || Boolean(g.querySelector('[stroke-dasharray]')), n: document.querySelectorAll(s + '[data-testid="mpro-tgrid"]').length } : null }, SH)
    const ack = PL.page

    // -- 1. the section after analysis ------------------------------------
    await pick('night-drive.wav')
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForSelector(MT + INSP, { timeout: 9000 })
    await settle()
    const t0 = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { head: (q('[data-blk="tempo"] .fw-sec-t') || {}).textContent || null, val: (q('[data-testid="aud-sec-tempo-v"]') || {}).textContent || null, old: Boolean(q('[data-testid="fmu-timing"]')) || /classic Music/.test(document.body.innerText) } }, SH)
    PL.step(await PL.page.locator(MT + '[data-blk="tempo"] ' + INSP).count() === 1 && t0.head === 'Tempo' && /^120(\.0)? BPM$/.test(t0.val || '') && !t0.old, `after analysis the inspector's Tempo section holds the real timing inspector ${JSON.stringify(t0)}; no old Tempo & meter card, no "classic Music" line`)
    PL.step(await tState() === 'default' && (await badge()) === 'Detected · nothing saved', `clean, nothing saved: the timing state reads "${await badge()}"`)
    PL.step(await tmCalls('/music/evidence/import-v6') === 1 && await tmCalls('/music/map/resolve') === 1 && await tmCalls('/music/interpretation/read') === 1 && await tmCalls('/music/evidence/read') === 1, 'the module loads evidence, map and the interpretation draft through the existing routes, once each')
    PL.step(await PL.page.locator(MT + 'button[aria-label="Save"], ' + MT + 'button[aria-label="Discard changes"]').count() === 0 && await tmCalls('/music/interpretation', 'PUT') === 0, 'untouched: no Save / Discard exist and nothing was written')
    PL.step(await PL.page.locator(SH + '[data-testid="fmu-draft"]').count() === 0, 'a clean draft adds no extra warning line to the module header')
    PL.step((await PL.page.getAttribute(bpmIn, 'placeholder')) === '120' && (await PL.page.inputValue(MT + 'select[aria-label="Tempo mode"]')) === 'inherit', 'the inspector shows the detected tempo (120 BPM, Mode Detected) from /music/evidence/read')

    // -- 2. edit -> preview, stored at once ---------------------------------
    const pv0 = await tmCalls('/music/map/preview'), put0 = await tmCalls('/music/interpretation', 'PUT')
    await PL.page.fill(bpmIn, '128'); await waitPreviews(pv0 + 1)
    const pvBody = await tmLast('/music/map/preview')
    PL.step(await tmCalls('/music/map/preview') >= pv0 + 1 && pvBody && pvBody.value.tempo.mode === 'fixed' && pvBody.value.tempo.bpm === 128 && pvBody.track_sha256 === 'a'.repeat(64), `typing 128 BPM calls /music/map/preview with the draft (mode ${pvBody && pvBody.value.tempo.mode}, bpm ${pvBody && pvBody.value.tempo.bpm})`)
    const stored1 = await putsAbove(put0) && await stateIs('saved')
    const putA = await tmLast('/music/interpretation', 'PUT')
    PL.step(stored1 && putA && putA.expected_revision === 0 && putA.value.tempo.bpm === 128 && putA.value.tempo.confirmed_by_artist === true && putA.value.meter.confirmed_by_artist === false && putA.track_sha256 === 'a'.repeat(64), `the edit is stored at once: one PUT /music/interpretation with expected_revision 0, 128 BPM, tempo confirmed, meter not (${JSON.stringify(putA && { rev: putA.expected_revision, bpm: putA.value.tempo.bpm })})`)
    PL.step(await tmCalls('/music/interpretation', 'PUT') === put0 + 1 && await PL.page.locator(SH + '[data-testid="fmu-draft"]').count() === 0, 'one edit = exactly one write; no module-header duplicate line')
    await settle()
    const tg1 = await tgrid()
    const headT1 = (await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="aud-tempo"]'); return e ? { text: e.textContent, own: e.dataset.own } : null }, SH))
    // Changed by w18-aedit item 2 (owner audit 2; board 2a one grid): on Audio Edit the stored timing is the one solid grid (the marks layer), no
    // dashed layer; its bars are 4 beats of 128 BPM (1.875 s) apart.
    const solid1 = await PL.page.evaluate(s => { const d = [...document.querySelectorAll(s + '[data-testid="mpro-marks"] .mpro-mk.is-down')].map(e => Number(e.dataset.t)); return { n: d.length, step: d.length > 1 ? Math.round((d[1] - d[0]) * 1000) / 1000 : null } }, SH)
    PL.step(tg1 === null && solid1.n === 3 && solid1.step === 2 /* the stored map's bars (the fake resolve returns bars 0/2/4) */ && headT1 && headT1.text === '128 BPM' && headT1.own === 'true', `the grid on the waveform follows the stored 128 BPM (one solid grid ${JSON.stringify(solid1)}) and the header tempo reads it (no prose line) ${JSON.stringify({ tg1, headT1 })}`)
    await openSec('meter'); await openSec('bar1')
    const pressedLook = await PL.page.evaluate(s => {
      const btns = [...document.querySelectorAll(s + '[data-testid="fmu-aside"] .mti .fw-seg button[aria-pressed]')]
      const on = btns.filter(b => b.getAttribute('aria-pressed') === 'true'), off = btns.filter(b => b.getAttribute('aria-pressed') === 'false')
      const look = b => { const c = getComputedStyle(b); return c.backgroundColor + '|' + c.boxShadow + '|' + c.color }
      const offLooks = new Set(off.map(look))
      return { on: on.length, off: off.length, distinct: on.length > 0 && on.every(b => !offLooks.has(look(b))) }
    }, SH)
    PL.step(pressedLook.on >= 2 && pressedLook.off >= 2 && pressedLook.distinct, `the selected value of each timing segmented control looks different from the unselected ones ${JSON.stringify(pressedLook)}`)
    const words = await PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fmu"]'); const out = []
      const bad = /artist|evidence|ghost/i
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) if (x.parentElement.tagName !== 'STYLE' && bad.test(x.textContent)) out.push('text:' + x.textContent.trim().slice(0, 50))
      for (const e of root.querySelectorAll('[aria-label],[title],[placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) { const v = e.getAttribute(a); if (v && bad.test(v)) out.push(a + ':' + v.slice(0, 50)) }
      return { n: root.textContent.length, out: out.slice(0, 6) } }, SH)
    PL.step(words.n > 200 && words.out.length === 0, `no visible text, aria-label, title or placeholder in the page Music module says "artist", "evidence" or "ghost" ${JSON.stringify(words.out)}`)
    // Every field has its visible row label and its unit inside the frame; the meter selects sit in the Beats row.
    const labels = await PL.page.evaluate(s => { const vis = e => { const r = e && e.getBoundingClientRect(); return Boolean(r && r.width > 0 && r.height > 0) }
      const ins = [...document.querySelectorAll(s + '[data-testid="fmu-aside"] .mti input')].map(el => { const row = el.closest('.fw-prow'); const sp = row && row.querySelector('.fw-lbl'); const u = el.closest('.fw-num') && el.closest('.fw-num').querySelector('.fw-num-u'); return { label: sp ? sp.textContent : null, visible: vis(sp), unit: u ? u.textContent : '', value: el.value || el.placeholder } })
      const sels = [...document.querySelectorAll(s + '[data-blk="meter"] .mti select')].map(el => { const row = el.closest('.fw-prow'); const sp = row && row.querySelector('.fw-lbl'); return { aria: el.getAttribute('aria-label'), row: sp ? sp.textContent : null, visible: vis(sp), options: [...el.options].filter(o => !o.disabled).map(o => o.value).join(',') } })
      return { ins, sels } }, SH)
    PL.step(labels.ins.map(l => l.label + (l.unit ? ' ' + l.unit : '')).join('|') === 'BPM BPM|Grid ms|Time' && /^(|\d+:\d\d\.\d{3})$/.test(labels.ins[2].value) /* Changed by w17-ainspb item 2: Bar 1 Time is m:ss.mmm (DESIGN Time in text), no 's' unit; its value is checked to be that clock */ && labels.ins.every(l => l.visible) && labels.sels.length === 2 && labels.sels.every(l => l.row === 'Beats' && l.visible) && labels.sels[0].aria === 'Beats per bar' && labels.sels[0].options === Array.from({ length: 32 }, (_, k) => k + 1).join(',') && labels.sels[1].aria === 'Note value' && labels.sels[1].options === '1,2,4,8,16', `every timing field has its visible label and unit (${labels.ins.map(l => l.label + ' ' + l.unit).join('|')}); the meter selects sit in the Beats row`)
    PL.step(await PL.page.locator(MT + 'button[aria-label="Use as my tempo"]').count() === 0 && /Reset tempo to detected/.test(await PL.page.getAttribute(MT + 'button[aria-label="Reset to detected tempo"]', 'title')) && await PL.page.locator(MT + 'button[aria-label="Reset to detected tempo"]').isEnabled(), 'one step: the edit is yours (no confirm button); the Reset icon goes back to detected and is enabled after the edit')
    const prim = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fmu"] .fw-btn-primary, ' + s + '[data-testid="fmu"] [data-primary="true"]')].filter(b => b.getClientRects().length).map(b => b.getAttribute('data-testid') || b.textContent), SH)
    PL.step(JSON.stringify(prim) === '["aud-use-in-cut"]', `the page's one primary is Use in Cut; the timing has no primary of its own (${JSON.stringify(prim)})`)
    const badges = await PL.page.evaluate(s => [...document.querySelectorAll(s + '*')].filter(e => e.children.length === 0 && /^(Unsaved changes|Not saved yet)$/.test(e.textContent.trim())).length, SH)
    PL.step(badges === 0, `no "Unsaved changes" / "Not saved yet" text anywhere: the edit is stored (${badges})`)
    const nhDirty = await both('music-timing')
    PL.step(nhDirty.scroll && nhDirty.page, `560x900 with the timing sections open: no horizontal scroll ${JSON.stringify(nhDirty.offenders)}`)

    // -- 3. undo (replaces Discard) ----------------------------------------
    const putB = await tmCalls('/music/interpretation', 'PUT')
    await undo()
    const undone = await putsAbove(putB) && await PL.page.waitForFunction(i => document.querySelector(i) && document.querySelector(i).value === '', bpmIn, { timeout: 6000 }).then(() => true, () => false)
    const putU = await tmLast('/music/interpretation', 'PUT')
    PL.step(undone && putU && putU.value.tempo.mode === 'inherit' && putU.value.tempo.bpm === null, `Undo stores the timing before the edit (tempo ${JSON.stringify(putU && putU.value.tempo && { mode: putU.value.tempo.mode, bpm: putU.value.tempo.bpm })}), the BPM field re-seeded empty`)
    PL.step(await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="mpro-tgrid"]'); return !g || g.dataset.bpm !== '128' }, SH, { timeout: 6000 }).then(() => true, () => false), 'Undo takes the 128 BPM grid off the waveform')

    // -- 4. redo writes the same body again ----------------------------------
    const putC = await tmCalls('/music/interpretation', 'PUT')
    await PL.page.click(SH + '[data-testid="aud-redo-b"]')
    const redone = await putsAbove(putC)
    const putR = await tmLast('/music/interpretation', 'PUT')
    PL.step(redone && putR && putR.value.tempo.bpm === 128 && putR.expected_revision === 2, `Redo stores 128 BPM again through the same expected_revision guard (rev ${putR && putR.expected_revision})`)
    PL.step(await stateIs('saved') && (await badge()) === 'Saved', 'after the write the timing state reads "Saved"')

    // -- 5. conflict ------------------------------------------------------
    await PL.page.evaluate(() => { window.__fake.tm.conflict = true })
    await PL.page.fill(bpmIn, '100')
    const confBox = PL.page.locator(MT + '[aria-label="Timing save conflict"]')
    PL.step(await stateIs('conflict') && (await badge()) === 'Conflict' && await confBox.count() === 1 && /Changed elsewhere/.test(await confBox.textContent()), 'a stubbed CAS conflict (music_conflict) shows the Conflict state with the recovery box in the Tempo section')
    PL.step(await PL.page.locator(MT + 'button[aria-label="Reload latest"]').isEnabled() && await PL.page.locator(MT + 'button[aria-label="Review latest and reapply"]').isEnabled(), 'Conflict offers Reload latest and Review latest and reapply')
    const nhConf = await both('music-timing-conflict')
    PL.step(nhConf.scroll && nhConf.page, `560x900 in the conflict state: no horizontal scroll ${JSON.stringify(nhConf.offenders)}`)
    { await sized(560, 900)
      const rc = await reach()
      PL.step(rc.ok && rc.clear, `560x900 conflict: the inspector's last control ("${rc.label}") scrolls fully into view, is the top-most thing at its centre and sits clear of the footer ${JSON.stringify(rc)}`)
      const rv = await PL.page.evaluate(s => { const b = document.querySelector(s + '[aria-label="Timing save conflict"] button[aria-label="Reload latest"]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const f = document.querySelector(s + '[data-testid="aud-insp-foot"]'); return { ok: t === b || b.contains(t), clear: !f || r.bottom <= f.getBoundingClientRect().top + 1 } }, SH)
      PL.step(rv.ok && rv.clear, `560x900 conflict: "Reload latest" can be reached and clicked (not covered by the footer) ${JSON.stringify(rv)}`)
      await sized(1600, 1000) }
    const rd0 = await tmCalls('/music/interpretation/read')
    await PL.page.click(MT + 'button[aria-label="Review latest and reapply"]')
    PL.step(await PL.page.waitForFunction(n => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation/read').length > n, rd0, { timeout: 6000 }).then(() => true, () => false) && await stateIs('dirty') && await confBox.count() === 0 && (await PL.page.inputValue(bpmIn)) === '100', 'Review latest and reapply re-reads the saved map once, clears the conflict and keeps the local edit (100 BPM)')
    await PL.page.fill(bpmIn, '101')
    PL.step(await stateIs('conflict'), 'the same conflict can come back with the next edit (the stub is still conflicting)')
    await PL.page.evaluate(() => { window.__fake.tm.conflict = false })
    const rd1 = await tmCalls('/music/interpretation/read')
    await PL.page.click(MT + 'button[aria-label="Reload latest"]')
    PL.step(await PL.page.waitForFunction(n => window.__fake.tm.calls.filter(c => c.url === '/music/interpretation/read').length > n, rd1, { timeout: 6000 }).then(() => true, () => false) && await stateIs('saved') && await PL.page.waitForFunction(i => document.querySelector(i) && document.querySelector(i).value === '128', bpmIn, { timeout: 6000 }).then(() => true, () => false) && await confBox.count() === 0, 'Reload latest adopts the saved map: Saved, the BPM field re-seeded to 128, conflict box gone')

    // -- 6. switching the track: nothing is left unsaved ---------------------
    const putM = await tmCalls('/music/interpretation', 'PUT')
    await PL.page.fill(bpmIn, '90')
    PL.step(await putsAbove(putM) && await stateIs('saved'), 'an edit right before a track change is stored at once (90 BPM)')
    const putM2 = await tmCalls('/music/interpretation', 'PUT')
    await pick('long-song.wav')
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForFunction(() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="mpro-total"]'); return e && e.textContent === '0:30.000' }, null, { timeout: 9000 })
    const dlg = PL.page.locator(SH + '[data-testid="fmu-controls"] [role="alertdialog"][aria-label="Unsaved timing changes"]')
    PL.step(await dlg.count() === 0 && (await trackName()) === 'long-song.wav' && await tmCalls('/music/interpretation', 'PUT') === putM2, 'the track changes without the unsaved-changes dialog (nothing is unsaved) and writes nothing more')
    await PL.page.waitForSelector(MT + INSP, { timeout: 9000 })
    PL.step(await PL.page.locator(INSP).count() === 1 && await PL.page.locator(MT + INSP).count() === 1, 'the new track gets a fresh timing draft in the same, single inspector')
    const putN = await tmCalls('/music/interpretation', 'PUT')
    await PL.page.fill(bpmIn, '140')
    const savedOk = await putsAbove(putN)
    const savedBody = await tmLast('/music/interpretation', 'PUT')
    PL.step(savedOk && savedBody && savedBody.value.tempo.bpm === 140 && savedBody.track_sha256 === 'b'.repeat(64), 'the 140 BPM edit is stored for the new track (its own sha)')

    // -- 7. one inspector, one timing grid; collapse; page switch ------------
    await settle()
    const one = () => PL.page.evaluate(([i]) => ({ insp: document.querySelectorAll(i).length, grids: document.querySelectorAll('[data-testid="mpro-tgrid"]').length }), [INSP])
    let o = await one()
    PL.step(o.insp === 1 && o.grids <= 1, `exactly one tempo inspector and at most one timing grid in the DOM on the Audio page ${JSON.stringify(o)}`)
    await PL.page.click(SH + '[data-blk="tempo"] .fw-sec-h')
    PL.step(await PL.page.waitForFunction(s => !document.querySelector(s + '[data-blk="tempo"] .fw-sec-b'), SH, { timeout: 4000 }).then(() => true, () => false) && /^140(\.0)? BPM$/.test((await PL.page.textContent(SH + '[data-testid="aud-sec-tempo-v"]')) || ''), 'collapsing the Tempo section keeps its value (140 BPM) in the head')
    await PL.page.click(SH + '[data-blk="tempo"] .fw-sec-h'); await PL.page.waitForSelector(bpmIn, { timeout: 4000 })
    PL.step((await PL.page.inputValue(bpmIn)) === '140', 'expanding again shows the stored value')
    PL.step(await PL.page.locator(SH + '[data-testid="fmu-classic"]').count() === 0, 'the Music module has no "Open classic Music" button any more (step 4)')
    await PL.page.click('[data-seg="shoot"]'); await PL.page.waitForFunction(s => !document.querySelector(s + '[data-testid="fmu"]') || !document.querySelector(s + '[data-testid="fmu"]').getClientRects().length, SH, { timeout: 6000 })
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-old"]').count() === 0 && await PL.page.locator(SH + '.fsh-classic-body').count() === 0, 'no old layout exists to show a second inspector')
    await PL.page.click('[data-seg="music"]'); await PL.page.waitForSelector(bpmIn, { timeout: 6000 })
    o = await one()
    PL.step(o.insp === 1 && (await PL.page.inputValue(bpmIn)) === '140', `Shoot -> Audio keeps the stored timing (140 BPM) in exactly one inspector ${JSON.stringify(o)}`)

    // -- 8. measured legibility and layout --------------------------------
    const fonts = await PL.page.evaluate(s => { const bad = []; let n = 0; const root = document.querySelector(s + '[data-testid="fmu-aside"]'); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let x = w.nextNode(); x; x = w.nextNode()) { if (!x.textContent.trim() || x.parentElement.closest('[hidden], .fw-sr, option, style')) continue; n += 1; const px = parseFloat(getComputedStyle(x.parentElement).fontSize); if (px < __typeFloor) bad.push(x.textContent.trim().slice(0, 24) + ' ' + px) }
      return { n, bad: bad.slice(0, 5) } }, SH)
    PL.step(fonts.n > 20 && fonts.bad.length === 0, `the Audio inspector: all ${fonts.n} text nodes are >= 12px ${JSON.stringify(fonts.bad)}`)
    const wide = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-blk="tempo"]').getBoundingClientRect(), b = document.querySelector(s + '[data-testid="aud-insp-edit"]'), m = document.querySelector(s + '[data-testid="fmu-aside"]').getBoundingClientRect(); return { l: r.left >= m.left - 1, r: r.right <= m.right + 1, w: Math.round(r.width), body: b.clientWidth } }, SH)
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const contrastOf = sel => PL.page.evaluate(([s, q]) => { const e = document.querySelector(s + q); const nums = x => (x.match(/[\d.]+/g) || []).map(Number); let bg = null
      for (let p = e; p && !bg; p = p.parentElement) { const n = nums(getComputedStyle(p).backgroundColor); if (n.length >= 3 && (n.length < 4 || n[3] > 0.5)) bg = n }
      const fg = nums(getComputedStyle(e).color); const a = fg.length > 3 ? fg[3] : 1; return { fg: [0, 1, 2].map(k => fg[k] * a + (bg || [23, 25, 27])[k] * (1 - a)), bg: (bg || [23, 25, 27]).slice(0, 3) } }, [SH, sel]).then(({ fg, bg }) => { const l1 = lum(fg), l2 = lum(bg); return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100 })
    const cHead = await contrastOf('[data-testid="aud-sec-tempo-v"]'), cLbl = await contrastOf('[data-blk="tempo"] .fw-lbl')
    PL.step(cHead >= 4.5 && cLbl >= 4.5, `Tempo section text is AA: head value ${cHead}:1, row label ${cLbl}:1 (>= 4.5)`)
    const leg = await PL.page.evaluate(s => { const r = e => e && e.getBoundingClientRect(); const l = r(document.querySelector(s + '[data-testid="mpro-tgrid-label"]')), w = r(document.querySelector(s + '[data-testid="mpro-wave"]')); const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      return l && w ? { inside: l.left >= w.left && l.right <= w.right && l.top >= w.top && l.bottom <= w.bottom, flags: ['in', 'out'].filter(h => hit(l, r(document.querySelector(s + '[data-testid="mpro-flag-' + h + '"]')))).length, px: parseFloat(getComputedStyle(document.querySelector(s + '[data-testid="mpro-tgrid-label"]')).fontSize) } : null }, SH)
    const tgKind = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="mpro-tgrid"]') || { dataset: {} }).dataset.kind || null, SH)
    PL.step(tgKind === null ? leg === null : leg && leg.inside && leg.flags === 0 && leg.px >= __typeFloor, `the grid legend sits on the waveform, clear of the IN/OUT flags, >= 12 px; Changed by w18-aedit item 2 (owner audit 3, board 2a has no legend): the saved timing is the grid itself and carries no legend chip (kind ${tgKind}) ${JSON.stringify(leg)}`)
    PL.step(wide.l && wide.r && wide.w >= 300 && wide.w >= wide.body - 1, `1600x1000: the Tempo section (the timing editor's section) sits inside the inspector column and fills its body (${wide.w} of ${wide.body} px)`)
    void ack
  }
