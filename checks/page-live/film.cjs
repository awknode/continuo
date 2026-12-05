'use strict'
// Film Suite page-live section Film (run alone with --only Film).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] ', MD = '[data-testid="film-suite-media"] '
    const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Night Market', revision: 1, shoot: { revision: 1, state: {} } }
    const film = () => PL.page.evaluate(() => { const F = window.__fake.film || { calls: [], invalid: [], revision: 0, bindings: [] }; return { calls: F.calls.map(c => c.url.replace('/projects/film-image/', '')), bodies: F.calls, invalid: F.invalid, revision: F.revision, bindings: F.bindings.length } })
    const setProject = p => PL.page.evaluate(p => { window.__shootContext.set(p ? { kind: 'project', project: p, contextEpoch: 900 } : { kind: 'no-project', project: null }) }, p)
    const state = s => PL.page.evaluate(s => { const e = document.querySelector(s); return e ? e.dataset.state : null }, s)
    const boot = async (carry) => {
      const keep = carry ? await PL.page.evaluate(() => window.__fake.film || null) : null
      await PL.page.evaluate(() => { window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full')
      if (keep) await PL.page.evaluate(k => { window.__fake.film = k }, keep)
      await PL.page.waitForSelector('[data-testid="media-col-item"][data-kept="true"]', { timeout: 8000 }).catch(() => {}) // w4-image: kept pictures in the Media column
    }
    // Lane w14-img item 1 (IMG-083, Image owner decision 8): Image never assigns, so Add to film… lives only on the Media detail;
    // the same flow (no project, preview, cancel, confirm once, reload, refusal, 560 px) is asserted there, as strict as on the Image stage.
    const KEPT_ID = { 'Kept apple': 'imgjob_' + 'e'.repeat(32), 'Vending keep': 'imgjob_' + 'b'.repeat(32) }
    const openKept = async name => { if (await PL.page.locator(MD + '[data-testid="media-tile"]').count() === 0) await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${KEPT_ID[name]}"]`, { timeout: 5000 }); await PL.page.click(MD + `[data-testid="media-tile"][data-id="${KEPT_ID[name]}"]`); await PL.page.waitForSelector(MD + '[data-testid="media-film"]', { timeout: 5000 }) }
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage)) delete window.__storage[k] })
    await boot(false)
    await setProject(null)
    await openKept('Kept apple')
    // a) no project: disabled, with the reason as title and as visible text
    const np = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-film-add"]'), w = document.querySelector(s + '[data-testid="media-film-why"]'); return b ? { text: b.textContent, disabled: b.disabled, title: b.title, why: w && w.textContent, whyShown: Boolean(w && w.getClientRects().length) } : null }, MD)
    PL.step(np && np.text === 'Add to film…' && np.disabled && np.title === 'No project open' && np.why === np.title && np.whyShown, `FILM: without a project "Add to film…" is disabled and says why ${JSON.stringify(np)}`)
    PL.step((await film()).calls.length === 0, 'FILM: without a project nothing asks the film')
    // b) with a project: the action opens a panel that says what and where
    // opening a project changes whose pictures the stage shows: open it again
    await setProject(PROJECT); await PL.page.waitForTimeout(400)
    await openKept('Kept apple')
    const en = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-film-add"]'); return b ? { disabled: b.disabled, cls: b.className } : null }, MD)
    PL.step(en && !en.disabled && !/is-primary/.test(en.cls), `FILM: with a project "Add to film…" is an enabled secondary action ${JSON.stringify(en)}`)
    await PL.page.click(MD + '[data-testid="media-film-add"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-film-panel"][data-phase="ready"]', { timeout: 5000 }).catch(() => {})
    const pn = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="media-film-panel"]'); if (!p) return null; const img = p.querySelector('img'); const c = p.querySelector('[data-testid="media-film-confirm"]')
      return { phase: p.dataset.phase, name: p.querySelector('[data-testid="media-film-name"]').textContent, where: p.querySelector('[data-testid="media-film-where"]').textContent, thumb: Boolean(img && img.naturalWidth > 0), confirm: c && c.textContent, confirmOn: c && !c.disabled, primaries: p.querySelectorAll('.is-primary').length, text: p.textContent,
        small: [...p.querySelectorAll('*')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < __typeFloor).map(e => e.textContent.slice(0, 20)) } }, MD)
    PL.step(pn && pn.phase === 'ready' && pn.name === 'Kept apple' && pn.where === 'A reference picture for the film of Night Market (a look to match, not a shot)' && pn.thumb && pn.confirm === 'Add to film' && pn.confirmOn && pn.primaries === 1 && /Nothing new is generated/.test(pn.text), `FILM: the panel shows what (picture + name) and where, with one primary "Add to film" ${JSON.stringify(pn && { ...pn, text: undefined })}`)
    PL.step(pn && pn.small.length === 0, `FILM C1: every text in the panel is >= 12 px ${JSON.stringify(pn && pn.small)}`)
    const lay = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="media-film-panel"]'), d = document.querySelector(s + '[data-testid="media-detail"]'); const r = p.getBoundingClientRect(), dr = d.getBoundingClientRect(); const bs = [...p.querySelectorAll('.fsp-film-acts button')].map(b => Math.round(b.getBoundingClientRect().height)); const sib = [...p.parentElement.parentElement.children].filter(e => e !== p.parentElement && e.getClientRects().length).map(e => e.getBoundingClientRect()).filter(q => q.bottom > r.top + 1 && q.top < r.bottom - 1); return { inside: r.left >= dr.left - 0.5 && r.right <= dr.right + 0.5, heights: bs, beside: sib.length } }, MD)
    PL.step(lay.inside && lay.heights.length >= 2 && new Set(lay.heights).size === 1 && lay.beside === 0, `FILM: the panel gets its own row inside the Media detail, nothing beside it; its buttons are equally tall ${JSON.stringify(lay)}`)
    const f1 = await film()
    const pv = f1.bodies.find(c => c.url.endsWith('/preview'))
    PL.step(JSON.stringify(f1.calls) === '["preview"]' && f1.invalid.length === 0 && pv && pv.body.target_scope.project_id === PROJECT.project_id && pv.body.source_revision_id === 'imgrev_' + '1'.repeat(32) && pv.body.source_work_id === 'imgwork_' + '1'.repeat(32) && pv.body.source_context_id === 'imgctx_' + 'a'.repeat(32) && pv.body.label === 'Kept apple' && pv.body.expected_revision === 0, `FILM: opening the panel asks one preview (contract-exact body, nothing written) ${JSON.stringify(f1.calls)}`)
    await PL.shot('image-add-to-film-wide')
    // c) Cancel gives the offer back (preview/cancel with the same token); nothing is added
    await PL.page.click(MD + '[data-testid="media-film-cancel"]'); await PL.page.waitForTimeout(300)
    const f2 = await film()
    const cx = f2.bodies.find(c => c.url.endsWith('/preview/cancel'))
    PL.step(JSON.stringify(f2.calls) === '["preview","preview/cancel"]' && cx && cx.body.preview_token === (await PL.page.evaluate(() => Object.keys(window.__fake.film.previews)[0])) && (await PL.page.evaluate(() => Object.values(window.__fake.film.previews)[0].state)) === 'cancelled' && f2.bindings === 0 && f2.invalid.length === 0 && (await state(MD + '[data-testid="media-film"]')) === 'idle', `FILM: Cancel calls preview/cancel with the offer's token, nothing is added ${JSON.stringify(f2.calls)}`)
    // d) confirm: prepare -> execute -> status, each exactly once, even on a double click
    await PL.page.click(MD + '[data-testid="media-film-add"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-film-panel"][data-phase="ready"]', { timeout: 5000 }).catch(() => {})
    await PL.page.evaluate(() => { window.__fake.film.execDelay = 600 })
    const before = (await film()).calls.length
    await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-film-confirm"]'); b.click(); b.click() }, MD)
    await PL.page.waitForTimeout(250)
    const mid = await PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="media-film-confirm"]'), x = document.querySelector(s + '[data-testid="media-film-cancel"]'); return c ? { text: c.textContent, disabled: c.disabled, cancelOff: x && x.disabled } : null }, MD)
    PL.step(mid && mid.text === 'Adding…' && mid.disabled && mid.cancelOff, `FILM: while adding the button says "Adding…" and nothing can be clicked twice ${JSON.stringify(mid)}`)
    await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-film-confirm"]'); if (b) b.click() }, MD)
    await PL.page.waitForSelector(MD + '[data-testid="media-film"][data-state="added"]', { timeout: 6000 }).catch(() => {})
    const f3 = await film()
    const after = f3.calls.slice(before)
    PL.step(JSON.stringify(after) === '["prepare","execute","status"]' && f3.bindings === 1 && f3.revision === 1 && f3.invalid.length === 0, `FILM: one confirm runs prepare -> execute -> status in order, exactly once (double click included) ${JSON.stringify(after)}`)
    const ex = f3.bodies.find(c => c.url.endsWith('/execute')), pr = f3.bodies.find(c => c.url.endsWith('/prepare'))
    PL.step(ex && pr && ex.body.operation_id && pr.body.payload.preview_token === ex.body.payload.preview_token && ex.body.owner_scope === 'film_owner:' + PROJECT.project_id && ex.body.context_id === ex.body.operation_intent.source_context_id, 'FILM: execute carries the prepared operation and the same offer (owner, context, intent agree)')
    const added = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="media-film-in"]'); return e ? { text: e.textContent, title: e.title } : null }, MD)
    PL.step(added && /^✓ Added to film · \d{1,2}:\d{2}/.test(added.text) && /^Added to the film of .+ at \d{1,2}:\d{2}(?: [AP]M)?$/.test(added.title), `FILM: afterwards it says "Added to film" with the time ${JSON.stringify(added)}`)
    // e) reload: the film is asked (inspect) and the picture shows "In film"
    await boot(true)
    await setProject(PROJECT)
    await openKept('Kept apple')
    await PL.page.waitForTimeout(400)
    const f4 = await film()
    const rl = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="media-film-in"]'); return { state: (document.querySelector(s + '[data-testid="media-film"]') || {}).dataset?.state, text: e && e.textContent, add: Boolean(document.querySelector(s + '[data-testid="media-film-add"]')) } }, MD)
    PL.step(rl.state === 'in' && rl.text === '✓ In film' && !rl.add && f4.calls.includes('inspect') && f4.invalid.length === 0, `FILM: after a reload the picture shows "In film" (read from inspect), no action ${JSON.stringify(rl)}`)
    // f) Media: the same state on the detail; another kept picture offers the action
    if (await PL.page.locator(MD).count() === 0) await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector(MD, { timeout: 4000 }) // lane w14-img: openKept already shows Media
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="imgjob_${'e'.repeat(32)}"]`); await PL.page.waitForTimeout(500)
    PL.step((await state(MD + '[data-testid="media-film"]')) === 'in', 'FILM: Media detail of the added picture shows "In film" too')
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="imgjob_${'b'.repeat(32)}"]`); await PL.page.waitForTimeout(500)
    await PL.page.waitForSelector(MD + '[data-testid="media-film-add"]', { timeout: 4000 }).catch(() => {})
    await PL.page.click(MD + '[data-testid="media-film-add"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-film-panel"][data-phase="ready"]', { timeout: 5000 }).catch(() => {})
    const mp = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="media-film-panel"]'); if (!p) return null; const r = p.getBoundingClientRect(), d = document.querySelector(s + '[data-testid="media-detail"]').getBoundingClientRect(), c = p.querySelector('[data-testid="media-film-confirm"]').getBoundingClientRect(); return { name: p.querySelector('[data-testid="media-film-name"]').textContent, where: p.querySelector('[data-testid="media-film-where"]').textContent, inside: r.left >= d.left - 1 && r.right <= d.right + 1, confirmInView: c.top >= d.top && c.bottom <= Math.min(d.bottom, window.innerHeight), bottom: Math.round(r.bottom), detailBottom: Math.round(d.bottom) } }, MD)
    const mv = (await film()).bodies.filter(c => c.url.endsWith('/preview')).pop()
    PL.step(mp && mp.name === 'Vending keep' && mp.where === 'A reference picture for the film of Night Market (a look to match, not a shot)' && mp.inside && mp.confirmInView && mv.body.expected_revision === 1 && mv.body.source_revision_id === 'imgrev_' + '2'.repeat(32), `FILM: Media detail opens the same panel for another kept picture (the film's current version is used) ${JSON.stringify(mp)}`)
    await PL.shot('media-add-to-film-wide')
    // g) error: one plain sentence + Details; nothing executed
    await PL.page.evaluate(() => { window.__fake.film.fail = { route: '/projects/film-image/prepare', reason: 'image_source_unavailable', status: 'failed' } })
    const nExec = (await film()).calls.filter(c => c === 'execute').length
    await PL.page.click(MD + '[data-testid="media-film-confirm"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-film-error"]', { timeout: 5000 }).catch(() => {})
    const er = await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="media-film-error"]'), d = document.querySelector(s + '[data-testid="media-film-details"]'); return m ? { text: m.textContent, role: m.getAttribute('role'), details: d && d.textContent, detailsHidden: Boolean(d && d.closest('details') && !d.closest('details').open && d.closest('[data-diagnostic]')), retry: Boolean(document.querySelector(s + '[data-testid="media-film-retry"]')) } : null }, MD)
    const f5 = await film()
    PL.step(er && er.text === 'This picture can no longer be read, so it was not added.' && er.role === 'alert' && /image_source_unavailable/.test(er.details) && er.detailsHidden && er.retry && f5.calls.filter(c => c === 'execute').length === nExec && f5.bindings === 1, `FILM: a refusal is one plain sentence, the code only under Details, nothing added ${JSON.stringify(er)}`)
    await PL.page.click(MD + '[data-testid="media-film-cancel"]'); await PL.page.waitForTimeout(200)
    // h) 560 x 900: the Image stage panel fits
    // (lane w14-img: the 560 px panel is the Media detail's; Image carries no Add to film)
    // a take clicked beside an open picture compares; close the stage first, then open

    await openKept('Vending keep')
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(400)
    await PL.page.click(MD + '[data-testid="media-film-add"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-film-panel"][data-phase="ready"]', { timeout: 5000 }).catch(() => {})
    const nf = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="media-film-panel"]'); if (!p) return null; p.scrollIntoView({ block: 'nearest' }); const r = p.getBoundingClientRect(); const bs = [...p.querySelectorAll('button')].map(b => { const q = b.getBoundingClientRect(); return { w: Math.round(q.width), h: Math.round(q.height), right: Math.round(q.right) } }); return { right: Math.round(r.right), left: Math.round(r.left), vw: window.innerWidth, bs } }, MD)
    const nh = await PL.noHScroll()
    PL.step(nf && nf.left >= 0 && nf.right <= nf.vw && nf.bs.every(b => b.h >= 24 && b.w >= 24 && b.right <= nf.vw) && nh.scroll && nh.page && !nh.offenders.length, `FILM 560x900: the panel and its buttons fit, no horizontal scroll ${JSON.stringify({ nf, off: nh.offenders })}`)
    await PL.shot('image-add-to-film-narrow')
    await PL.page.click(MD + '[data-testid="media-film-cancel"]'); await PL.page.waitForTimeout(200)
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    PL.step((await film()).invalid.length === 0, `FILM: every film request matched the backend's request models ${JSON.stringify((await film()).invalid.slice(0, 1))}`)
    PL.step(PL.errors.length === 0, 'FILM: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
  }
