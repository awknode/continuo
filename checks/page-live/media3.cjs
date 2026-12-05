'use strict'
// Film Suite page-live section Media3 (run alone with --only Media3): Media as a
// library you can cull. Board E3-A (lane w4-library): the R-09 facets became the library's
// bins (All / Kept / Imported / Running / Failed / Rejected) x type toggles x rating + search +
// four sorts, one state with the Media column (stored), marks for pictures AND videos (0-5, X, K; many items in one write),
// paging past 120 without layout jumps, R-04 one meaning per lightbox key, and
// agent parity (the same /media/feed body returns exactly the grid's tiles).
// The REST fakes below play a library backend (POST /media/feed with view
// fields and a cursor, POST /media/marks/read|write) over the base harness.
const { libTypesOn, libSetTypes } = require('../lib/media-filter.cjs')
module.exports = PL => async () => {
  const MD = '[data-testid="film-suite-media"] ', LB = '[data-testid="lightbox"]'
  const N_PIC = 200, N_CLIP = 100, TOTAL = N_PIC + N_CLIP
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  const fakeLibrary = () => PL.page.evaluate(({ N_PIC, N_CLIP }) => {
    const S = window.__fake
    const now = Date.now() / 1000
    const hex = (n, w) => n.toString(16).padStart(w, '0')
    const L = S.lib = { calls: [], writes: [], revision: 0, marks: {}, items: [] }
    for (let i = 0; i < N_PIC + N_CLIP; i += 1) {
      const clip = i % 3 === 2 && L.items.filter(x => x.kind === 'video').length < N_CLIP
      const at = now - 60 - i * 37
      L.items.push(clip
        ? { kind: 'video', module: 'shoot', item_id: 'studio:' + hex(i, 8) + '-0000-4000-8000-' + hex(i, 12), label: `Clip ${i} ${i % 10 === 2 ? 'harbour night' : 'street'}`, prompt: `Clip ${i} ${i % 10 === 2 ? 'harbour night' : 'street'}, slow push in`, settings: { duration_seconds: 6, seed: i }, target_id: 'minimax-h3-t2v', finished_at: at, has_file: true, kept: false, kept_name: null, kept_at: null }
        : { kind: 'image', module: 'image', item_id: 'imgjob_' + hex(i, 32), label: `Picture ${i}`, prompt: `Picture ${i} ${i % 10 === 1 ? 'harbour night' : 'rooftop'} study`, render_spec: { schema: 'studio.krea2-render-spec/1', profile: 'turbo', steps: 8, cfg: 1, sampler: 'euler', scheduler: 'simple', negative: '', seed: i, width: 1024, height: 1024, batch_size: 1, loras: [] }, width: 1024, height: 1024, target_id: 'krea2-turbo-t2i-create', finished_at: at, kept: i % 25 === 0, kept_name: i % 25 === 0 ? `Kept ${i}` : null, kept_at: i % 25 === 0 ? at : null })
    }
    // The real backend's rules (routes/media/feed_1.py), small: merge marks, facet, search, sort, cursor.
    const merged = () => L.items.map(it => { const m = L.marks[it.item_id] || {}; const o = { ...it, rating: m.rating || 0, rejected: m.rejected === true, tags: m.tags || [] }; if (it.kind === 'video' && m.kept) { o.kept = true; o.kept_at = m.kept_at || null } return o })
    const match = (it, b, skipKind, skipMark) => {
      if (!skipKind && b.kind && b.kind !== 'all' && it.kind !== b.kind) return false
      const mark = skipMark ? 'any' : (b.mark || 'any')
      if (mark === 'rejected') { if (!it.rejected) return false } else if (it.rejected && !b.include_rejected) return false
      if (mark === 'kept' && !it.kept) return false
      if (mark === 'rated' && !(it.rating >= (b.min_rating || 1))) return false
      const terms = String(b.query || '').toLowerCase().split(/\s+/).filter(Boolean)
      const hay = [it.prompt, it.label, it.kept_name || '', ...it.tags].join(' ').toLowerCase()
      return terms.every(t => hay.includes(t))
    }
    const order = (list, sort) => {
      const seq = new Map(list.map((x, i) => [x.item_id, i]))
      const t = x => x.finished_at || 0
      const newest = (a, b) => t(b) - t(a) || seq.get(a.item_id) - seq.get(b.item_id)
      if (sort === 'oldest') return [...list].sort((a, b) => -newest(a, b))
      if (sort === 'rating') return [...list].sort((a, b) => (b.rating - a.rating) || newest(a, b))
      if (sort === 'kept') return [...list].sort((a, b) => (Number(b.kept) - Number(a.kept)) || newest(a, b))
      return [...list].sort(newest)
    }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/feed') {
        L.calls.push(JSON.parse(JSON.stringify(b)))
        const all = merged()
        const counts = { all: all.filter(x => match(x, b, true)).length, image: all.filter(x => match(x, b, true) && x.kind === 'image').length, video: all.filter(x => match(x, b, true) && x.kind === 'video').length, everything: all.filter(x => match(x, { ...b, kind: 'all', mark: 'any' })).length }
        for (const m of ['any', 'kept', 'rated', 'rejected']) counts['mark_' + m] = all.filter(x => match(x, { ...b, mark: m })).length
        const ordered = order(all.filter(x => match(x, b)), b.sort || 'newest')
        let start = 0
        if (b.before) { const at = ordered.findIndex(x => x.item_id === b.before); start = at + 1 }
        const limit = b.limit || 120
        const page = ordered.slice(start, start + limit)
        const more = start + page.length < ordered.length
        return { schema: 'studio.media-feed/1', owner_scope: b.owner_scope, sources: { image: 'ok', shoot: 'ok' }, items: page, total: ordered.length, counts, has_more: more, next_before: more ? page[page.length - 1].item_id : null, marks: 'ok', window_limited: false }
      }
      if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: L.revision > 0, revision: L.revision, updated_at: null, items: JSON.parse(JSON.stringify(L.marks)) }
      if (url === '/media/marks/write') {
        L.writes.push(JSON.parse(JSON.stringify(b)))
        // P3S-5: like the real host, a 409 reaches the page as a thrown "409: {...}" (statusCode 409), not as a body.
        if (b.expected_revision !== L.revision) { L.conflicts = (L.conflicts || 0) + 1; const e = new Error('409: {"error":{"code":"media_marks_conflict","message":"The marks changed meanwhile."}}'); e.statusCode = 409; throw e }
        for (const c of b.changes) {
          if ('kept' in c && c.item_id.startsWith('imgjob_')) return { error: { code: 'picture_keep_is_image', message: 'x' } }
          const m = { ...(L.marks[c.item_id] || {}) }
          for (const k of ['rating', 'rejected', 'kept', 'tags']) if (k in c) m[k] = c[k]
          if ('kept' in c) m.kept_at = c.kept ? Date.now() / 1000 : null
          const clean = Object.fromEntries(Object.entries(m).filter(([, v]) => !(v === null || v === false || v === 0 || (Array.isArray(v) && !v.length))))
          if (Object.keys(clean).length) L.marks[c.item_id] = clean; else delete L.marks[c.item_id]
        }
        L.revision += 1
        return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: L.revision, updated_at: null, items: JSON.parse(JSON.stringify(L.marks)) }
      }
      return prev(url, opts)
    }
  }, { N_PIC, N_CLIP })
  const boot = async (keepStorage = false) => {
    // fix-141: also forget the page the previous section left (Media2 ends on Video, whose column types are the pair
    // Pictures + Videos): Media3 starts on the default page as when it runs alone.
    if (!keepStorage) await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) if (k.startsWith('filmSuite.media') || k === 'filmSuite.page.module') delete window.__storage[k] })
    await PL.install('full', { before: () => {} })
    await fakeLibrary()
    await PL.page.evaluate(() => { window.__fake.extraJobs = [] })
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-tile"]', { timeout: 10000 })
    await PL.page.waitForTimeout(700)
  }
  const tiles = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-tile"]')].map(t => ({ id: t.dataset.id, kind: t.dataset.kind, kept: t.dataset.kept, rating: Number(t.dataset.rating || 0), rejected: t.dataset.rejected === 'true' })), MD)
  const lastFeed = () => PL.page.evaluate(() => { const c = window.__fake.lib.calls.filter(b => 'kind' in b); return c[c.length - 1] })
  const settle = async (ms = 500) => PL.page.waitForTimeout(ms)
  // Board E3-A: the type toggles and the bins replace the facet chips (same filters, one state with the column).
  const type = kind => MD + `[data-testid="media-lib-type-${kind}"]`
  const bin = id => MD + `[data-testid="media-bin"][data-bin="${id}"]`
  // Design change w36-media (board v2): Type is one select (All types | Pictures | Videos | Sound); two types = All types.
  const typesOn = () => libTypesOn(PL.page, MD)
  const setTypes = async want => { await libSetTypes(PL.page, want, MD); await settle(250) }

  await boot()
  await setTypes(['image', 'video'])

  // 1. R-09 on the library: bins (Project), type toggles, rating, four sorts and a search field.
  await PL.page.click(MD + '[data-testid="media-lib-more"]'); await PL.page.waitForSelector(MD + '[data-testid="media-lib-rating"]', { timeout: 3000 }).catch(() => {}) // w36-media: Rating sits in View options
  const groups = await PL.page.evaluate(s => {
    const bins = [...document.querySelectorAll(s + '[data-testid="media-bin"]')].map(b => b.dataset.bin)
    const typesEl = [...((document.querySelector(s + 'select[data-testid="media-lib-type"]') || {}).options || [])].map(o => o.value).filter(v => v !== 'all')
    const sorts = [...document.querySelectorAll(s + '[data-testid="media-sort-select"] option')].map(o => o.value)
    const search = document.querySelector(s + '[data-testid="media-search"]')
    return { bins, types: typesEl, rating: Boolean(document.querySelector(s + '[data-testid="media-lib-rating"]')), sorts, search: search ? { ph: search.placeholder, aria: search.getAttribute('aria-label') } : null }
  }, MD)
  PL.step(JSON.stringify(groups.bins) === '["all","kept","imported","rejected","running","failed"]' /* design change w36-media: sidebar groups Library (All, Kept, Imported, Rejected) · Work (Running, Failed) */ && JSON.stringify(groups.types) === '["image","video","audio"]' && groups.rating && JSON.stringify(groups.sorts) === '["newest","oldest","rating","kept","name"]' /* Changed by w24-media: + Name; same exact list */ && groups.search && /Search/.test(groups.search.ph),
    `MEDIA3 R-09: the library has the bins All / Kept / Imported / Rejected / Running / Failed (no project: no cut bins), the type select, a rating filter, four sorts and a search field ${JSON.stringify(groups)}`)
  await PL.page.click(MD + '[data-testid="media-lib-more"]')
  await setTypes(['video'])
  await PL.page.click(bin('kept')); await settle()
  const pressed = await PL.page.evaluate(s => [(document.querySelector(s + 'select[data-testid="media-lib-type"]') || {}).value, ...[...document.querySelectorAll(s + '[data-testid="media-bin"][aria-pressed="true"]')].map(b => b.dataset.bin)], MD)
  PL.step(JSON.stringify(pressed) === '["video","kept"]' && (await tiles()).length === 0, `MEDIA3: Videos and the Kept bin combine (both pressed at once); no clip is kept yet ${JSON.stringify(pressed)}`)
  const body1 = await lastFeed()
  PL.step(body1.kind === 'video' && body1.mark === 'kept' && body1.limit === 120 && body1.sort === 'newest', `MEDIA3 agent parity: the feed is asked for the same view (kind/mark/sort, limit 120) ${JSON.stringify(body1)}`)
  await PL.page.click(bin('all')); await settle()

  // 2. Marks on a clip: K keeps and K again unkeeps (closes the video half of R-05); 4 rates.
  const clip = (await tiles()).find(t => t.kind === 'video')
  await PL.page.click(MD + `[data-testid="media-tile"][data-id="${clip.id}"]`); await settle(200)
  await PL.page.keyboard.press('k'); await settle(600)
  const w1 = await PL.page.evaluate(() => window.__fake.lib.writes.slice())
  const kt = await PL.page.evaluate(([s, id]) => document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`).dataset.kept, [MD, clip.id])
  const dKeep = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-detail"] [data-testid="media-keep"]'); return b ? { tag: b.tagName, text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), title: b.title } : null }, MD)
  PL.step(w1.length === 1 && JSON.stringify(w1[0].changes) === JSON.stringify([{ item_id: clip.id, kept: true }]) && kt === 'true' && dKeep && dKeep.tag === 'BUTTON' && dKeep.text === 'Kept' /* design change w36-media approval 2: Keep is the flag icon, no star */ && dKeep.pressed === 'true' && /\(K\)/.test(dKeep.title), `MEDIA3 R-05: K keeps a clip through /media/marks/write; the tile turns kept, the detail shows a pressed "★ Kept" toggle ${JSON.stringify({ w1, kt, dKeep })}`)
  await PL.page.keyboard.press('k'); await settle(600)
  const w2 = await PL.page.evaluate(() => window.__fake.lib.writes.slice(-1)[0])
  PL.step(JSON.stringify(w2.changes) === JSON.stringify([{ item_id: clip.id, kept: false }]) && w2.expected_revision === 1, `MEDIA3: K again unkeeps the clip (a toggle), against the new revision ${JSON.stringify(w2)}`)
  await PL.page.keyboard.press('4'); await settle(600)
  const rated = await PL.page.evaluate(([s, id]) => { const t = document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); const b = t.querySelector('[data-testid="media-tile-rating"]'); const bar = document.querySelector(s + '[data-testid="media-detail"] [data-testid="media-marks"]'); return { tile: t.dataset.rating, badge: b ? b.textContent : null, bar: bar ? bar.dataset.rating : null } }, [MD, clip.id])
  PL.step(rated.tile === '4' && rated.badge === '★ 4' /* design change w36-media: the rating sits on the type line as ★ n */ && rated.bar === '4', `MEDIA3: 4 rates the selected clip; the tile badge and the detail's rating show 4 ${JSON.stringify(rated)}`)
  await PL.shot('media3-marks-wide')

  // 3. Many items in one write: select three, press 5.
  await setTypes(['image', 'video'])
  await PL.page.click(MD + '[data-testid="media-select"]')
  const three = (await tiles()).filter(t => t.kind === 'image').slice(0, 3).map(t => t.id)
  for (const id of three) await PL.page.click(MD + `[data-testid="media-tile"][data-id="${id}"]`)
  const nw = await PL.page.evaluate(() => window.__fake.lib.writes.length)
  await PL.page.keyboard.press('5'); await settle(600)
  const batch = await PL.page.evaluate(n => window.__fake.lib.writes.slice(n), nw)
  PL.step(batch.length === 1 && batch[0].changes.length === 3 && batch[0].changes.every(c => c.rating === 5 && three.includes(c.item_id)), `MEDIA3: three picked results are rated in ONE /media/marks/write call ${JSON.stringify(batch.map(b => b.changes))}`)
  // X rejects the three; they leave the view (rejected are hidden by default) and Rejected shows them.
  await PL.page.keyboard.press('x'); await settle(800)
  const after = await tiles()
  PL.step(three.every(id => !after.some(t => t.id === id)), `MEDIA3: X rejects the picked results; rejected results are hidden from the default view`)
  await PL.page.click(MD + '[data-testid="media-select"]')
  await PL.page.click(bin('rejected')); await settle()
  const rej = await tiles()
  PL.step(rej.length === 3 && rej.every(t => t.rejected && three.includes(t.id)) && (await lastFeed()).mark === 'rejected', `MEDIA3: the Rejected bin shows exactly them ${JSON.stringify(rej.map(t => t.id.slice(-4)))}`)
  await PL.page.click(MD + `[data-testid="media-tile"][data-id="${three[0]}"]`); await PL.page.keyboard.press('x'); await settle(600)
  PL.step(!(await tiles()).some(t => t.id === three[0]), 'MEDIA3: X on a rejected result brings it back (it leaves the Rejected view)')
  await PL.page.click(bin('all')); await settle()

  // P3S-5 (MED-007): Hermes writes a mark (continuo_media_marks_write = the route, no push event reaches this
  // window); the artist then rates another result by hand. The hand write meets a 409, re-reads and re-applies
  // on the new revision: both marks survive in the store and the page shows both without a reload.
  // Red on a5fcdb9b (the thrown 409 dropped the hand mark; the page stayed on the old revision).
  {
    const pics = (await tiles()).filter(t => t.kind === 'image' && !t.rejected && !t.rating)
    const agentId = pics[0].id, handId = pics[1].id
    const r0 = await PL.page.evaluate(() => window.__fake.lib.revision)
    await PL.page.evaluate(id => { const L = window.__fake.lib; L.marks[id] = { ...(L.marks[id] || {}), rating: 3 }; L.revision += 1 }, agentId)
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${handId}"]`)
    await PL.page.keyboard.press('2')
    await PL.page.waitForFunction(([s, a, h]) => { const q = id => document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); return q(a) && q(h) && q(a).dataset.rating === '3' && q(h).dataset.rating === '2' }, [MD, agentId, handId], { timeout: 8000 }).catch(() => {})
    const st = await PL.page.evaluate(([s, a, h]) => { const L = window.__fake.lib; const q = id => document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); return { store: { a: (L.marks[a] || {}).rating || 0, h: (L.marks[h] || {}).rating || 0 }, rev: L.revision, conflicts: L.conflicts || 0, shown: { a: q(a) ? q(a).dataset.rating : null, h: q(h) ? q(h).dataset.rating : null }, alert: [...document.querySelectorAll(s + '[role="alert"]')].map(e => e.textContent).join('|') } }, [MD, agentId, handId])
    PL.step(st.store.a === 3 && st.store.h === 2 && st.rev === r0 + 2 && st.conflicts >= 1 && st.shown.a === '3' && st.shown.h === '2' && !st.alert, `MEDIA3 P3S-5: an agent mark then a hand rating: the 409 is re-read and re-applied, both survive and both show without a reload ${JSON.stringify(st)}`)
    // An agent write alone reaches the open page (safety-net read; no reload, no hand action).
    const lone = pics[2].id
    await PL.page.evaluate(id => { const L = window.__fake.lib; L.marks[id] = { ...(L.marks[id] || {}), rating: 4 }; L.revision += 1 }, lone)
    const t0 = Date.now()
    await PL.page.waitForFunction(([s, id]) => { const t = document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); return t && t.dataset.rating === '4' }, [MD, lone], { timeout: 25000 }).catch(() => {})
    const seen = await PL.page.evaluate(([s, id]) => { const t = document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`); return t ? t.dataset.rating : null }, [MD, lone])
    PL.step(seen === '4', `MEDIA3 P3S-5: a mark written by Hermes alone shows on the open page without a reload (${seen} after ${Date.now() - t0} ms)`)
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${lone}"]`) // leave the hand pick where it was (single selection)
  }
  // 4. Search + sort + reload.
  await PL.page.fill(MD + '[data-testid="media-search"]', 'harbour night'); await settle(700)
  const found = await tiles()
  const want = await PL.page.evaluate(() => window.__fake.lib.items.filter(x => /harbour night/.test(x.prompt) && !(window.__fake.lib.marks[x.item_id] || {}).rejected).length)
  PL.step(found.length > 0 && found.length === Math.min(120, want) && (await lastFeed()).query === 'harbour night', `MEDIA3: search over prompts sends query and shows the ${found.length} matches (${want} in the library)`)
  await PL.page.fill(MD + '[data-testid="media-search"]', ''); await settle(500)
  await PL.page.selectOption(MD + '[data-testid="media-sort-select"]', 'oldest'); await settle(700)
  const oldest = (await tiles())[0].id
  const realOldest = await PL.page.evaluate(() => { const r = window.__fake.lib.items.filter(x => !(window.__fake.lib.marks[x.item_id] || {}).rejected); return r[r.length - 1].item_id })
  const sorts = await PL.page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="media-sort-select"]'); return [...sel.options].map(o => o.value + (o.value === sel.value ? '*' : '')) }, MD)
  PL.step(oldest === realOldest && JSON.stringify(sorts) === '["newest","oldest*","rating","kept","name"]' /* Changed by w24-media: + Name; same exact list */ && (await lastFeed()).sort === 'oldest', `MEDIA3: four sorts; Oldest puts the oldest result first ${JSON.stringify(sorts)}`)
  await PL.page.selectOption(MD + '[data-testid="media-sort-select"]', 'rating'); await settle(700)
  const top = (await tiles()).slice(0, 3)
  const wantTop = await PL.page.evaluate(() => Object.entries(window.__fake.lib.marks).filter(([, m]) => !m.rejected && m.rating).map(([, m]) => m.rating).sort((a, b) => b - a))
  PL.step(wantTop.length >= 2 && JSON.stringify(top.slice(0, wantTop.length).map(t => t.rating)) === JSON.stringify(wantTop.slice(0, 3)), `MEDIA3: Rating puts the best-rated first ${JSON.stringify({ top: top.map(t => t.rating), wantTop })}`)
  await setTypes(['image'])
  await PL.page.fill(MD + '[data-testid="media-search"]', 'picture'); await settle(500)
  await boot(true)
  const restored = await PL.page.evaluate(s => ({ pressed: [(document.querySelector(s + 'select[data-testid="media-lib-type"]') || {}).value], q: document.querySelector(s + '[data-testid="media-search"]').value, sort: { sort: document.querySelector(s + '[data-testid="media-sort-select"]').value } }), MD)
  PL.step(JSON.stringify(restored.pressed) === '["image"]' && restored.q === 'picture' && restored.sort && restored.sort.sort === 'rating', `MEDIA3: type, search and sort survive a reload ${JSON.stringify(restored)}`)
  // Agent parity: the same body an agent sends (continuo_media_feed) returns exactly the tiles.
  const parity = await PL.page.evaluate(async s => { const calls = window.__fake.lib.calls.filter(b => 'kind' in b); const body = calls[calls.length - 1]; const r = await window.fakeRest('/media/feed', { body }); return { agent: r.items.map(i => i.item_id), ui: [...document.querySelectorAll(s + '[data-testid="media-tile"]')].map(t => t.dataset.id), total: r.total } }, MD)
  PL.step(parity.agent.length > 0 && JSON.stringify(parity.agent) === JSON.stringify(parity.ui), `MEDIA3 agent parity: the feed body the grid used returns exactly the grid's ${parity.ui.length} tiles in order`)
  await PL.page.click(bin('all')); await PL.page.fill(MD + '[data-testid="media-search"]', ''); await setTypes(['image', 'video', 'audio']); await settle(300)
  await PL.page.selectOption(MD + '[data-testid="media-sort-select"]', 'newest'); await settle(700)
  PL.step((await PL.page.evaluate(s => document.querySelector(s + '[data-testid="media-search"]').value, MD)) === '' && (await lastFeed()).kind === 'all' && (await lastFeed()).mark === 'any' && (await lastFeed()).query === '', 'MEDIA3: All media + every type + an empty search clears type, mark and search (kind all, mark any)')

  // 5. Facet look: chip height, text size, radius (no pills) and the search field.
  const look = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-bin"], ' + s + '[data-testid^="media-lib-"] button, ' + s + '[data-testid^="media-lib-type-"], ' + s + '[data-testid="media-search"], ' + s + '[data-testid="media-sort-select"]')].map(e => { const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return { id: e.dataset.bin || e.dataset.type || e.dataset.view || e.dataset.testid || 'search', h: Math.round(r.height), px: parseFloat(cs.fontSize), rad: parseFloat(cs.borderTopLeftRadius) } }), MD)
  PL.step(look.length >= 12 && look.every(e => e.h >= 24 && e.px >= __typeFloor && e.rad <= 4), `MEDIA3 1600: bins, type toggles, views, search and sort are >= 24 px high, >= 12 px text, radius <= 4 px ${JSON.stringify(look.filter(e => e.h < 24 || e.px < __typeFloor || e.rad > 4))}`)

  // 6. Paging past 120: Load more appends below, nothing above moves.
  const t0 = await tiles()
  const cell = await PL.page.evaluate(s => { const c = document.querySelector(s + '[data-testid="media-more-cell"]'); const b = c && c.querySelector('[data-testid="media-more"]'); return c ? { count: c.querySelector('[data-testid="media-more-count"]').textContent, btn: b ? b.textContent : null, h: b ? Math.round(b.getBoundingClientRect().height) : 0 } : null }, MD)
  const shownTotal = TOTAL // the reload above started a fresh fake library (no marks)
  PL.step(t0.length === 120 && cell && cell.count === `120 of ${shownTotal}` && cell.btn === 'Load 120 more' && cell.h >= 24, `MEDIA3: the first page shows 120 of ${shownTotal} with "Load 120 more" after the last tile ${JSON.stringify(cell)}`)
  // No layout jump: with Load more in view, the tile above it stays where it was.
  const anchor = t0[119].id
  await PL.page.evaluate(s => document.querySelector(s + '[data-testid="media-more"]').scrollIntoView({ block: 'end' }), MD); await settle(200)
  const pos = () => PL.page.evaluate(([s, id]) => Math.round(document.querySelector(s + `[data-testid="media-tile"][data-id="${id}"]`).getBoundingClientRect().top), [MD, anchor])
  const p0 = await pos()
  await PL.page.click(MD + '[data-testid="media-more"]'); await settle(900)
  const t1 = await tiles()
  const p1 = await pos()
  PL.step(t1.length === 240 && JSON.stringify(t1.slice(0, 120).map(t => t.id)) === JSON.stringify(t0.map(t => t.id)) && p1 === p0 && (await lastFeed()).before === t0[119].id, `MEDIA3: Load more appends the next 120 below with the last tile as cursor; the 120th tile stays at y=${p0} (${p1})`)
  await PL.page.click(MD + '[data-testid="media-more"]'); await settle(900)
  const t2 = await tiles()
  const end = await PL.page.evaluate(s => ({ cell: (document.querySelector(s + '[data-testid="media-more-cell"]') || {}).textContent || '', btn: Boolean(document.querySelector(s + '[data-testid="media-more"]')) }), MD)
  PL.step(t2.length === shownTotal && new Set(t2.map(t => t.id)).size === shownTotal && !end.btn, `MEDIA3: every result is reachable, each once (${t2.length}); no Load more after the last page`)
  // The large view finds an item from a later page.
  const late = t2[200].id
  await PL.page.dblclick(MD + `[data-testid="media-tile"][data-id="${late}"]`); await PL.page.waitForSelector(LB, { timeout: 4000 }).catch(() => {})
  const lbc = await PL.page.evaluate(() => (document.querySelector('[data-testid="lb-count"]') || {}).textContent || '')
  PL.step(lbc === `201 / ${shownTotal}`, `MEDIA3: a result from the third page opens in the large view at its place (${lbc})`)
  // 7. Marks in the large view: 3 rates, arrows move, the key line names the keys.
  const nw2 = await PL.page.evaluate(() => window.__fake.lib.writes.length)
  await PL.page.keyboard.press('3'); await settle(600)
  const lw = await PL.page.evaluate(n => window.__fake.lib.writes.slice(n), nw2)
  const lbm = await PL.page.evaluate(() => { const m = document.querySelector('[data-testid="lb-marks"]'); return { rating: m && m.dataset.rating, keys: document.querySelectorAll('[data-testid="lb-keys"]').length, rate3: (m && m.querySelector('[data-rate="3"]') || {}).title, rej: (document.querySelector('[data-testid="lb-marks-reject"]') || {}).title, keep: (document.querySelector('[data-testid="lb-keep"]') || {}).title } })
  PL.step(lw.length === 1 && JSON.stringify(lw[0].changes) === JSON.stringify([{ item_id: late, rating: 3 }]) && lbm.rating === '3' && lbm.keys === 0 && /\(0\)|\(3\)/.test(lbm.rate3 || '') && /\(X\)/.test(lbm.rej || '') && /\(K\)/.test(lbm.keep || ''), `MEDIA3: 3 in the large view rates the shown result; no key line (w15-shell MED-051), the mark keys are in the tooltips ${JSON.stringify({ lbm })}`)
  await PL.page.keyboard.press('ArrowRight'); await settle(300)
  PL.step((await PL.page.textContent('[data-testid="lb-count"]')) === `202 / ${shownTotal}`, 'MEDIA3: → moves to the next result')
  await PL.shot('media3-lightbox-wide')
  await PL.page.keyboard.press('Escape'); await settle(300)

  // 8. Split pane 496 x 790: facets wrap, nothing scrolls sideways, the search stays usable.
  await PL.page.setViewportSize({ width: 496, height: 790 }); await settle(600)
  const nh = await PL.noHScroll()
  const nlook = await PL.page.evaluate(s => { const els = [...document.querySelectorAll(s + '[data-testid^="media-lib-type-"], ' + s + '[data-testid="media-lib-bin"], ' + s + '[data-testid="media-search"], ' + s + '[data-testid="media-sort-select"]')]; return { inside: els.every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.width > 20 }), min: Math.min(...els.map(e => e.getBoundingClientRect().height)), px: Math.min(...els.map(e => parseFloat(getComputedStyle(e).fontSize))), searchW: Math.round(document.querySelector(s + '[data-testid="media-search"]').getBoundingClientRect().width) } }, MD)
  PL.step(nh.scroll && nh.page && !nh.offenders.length && nlook.inside && nlook.min >= 24 && nlook.px >= __typeFloor && nlook.searchW >= 120, `MEDIA3 496x790: no horizontal scroll; the bin list, every type toggle, the search (${nlook.searchW} px) and the sort lie inside, >= 24 px, >= 12 px text ${JSON.stringify({ off: nh.offenders, nlook })}`)
  await PL.shot('media3-facets-narrow')
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await settle(400)
  await PL.shot('media3-facets-wide')

  // 9. R-04: in the large view of a clip, ←/→ always move between items and , / . step frames.
  const now = Date.now() / 1000
  await PL.page.evaluate(n => { window.__fake.mediaFiles = { 'D:/cuts': [
    { path: 'D:/cuts/a.mp4', name: 'a.mp4', kind: 'video', bytes: 1e6, modified: n - 10, duration: 5, fps: 24, frame_count: 120, stream_count: 1 },
    { path: 'D:/cuts/b.mp4', name: 'b.mp4', kind: 'video', bytes: 1e6, modified: n - 20, duration: 5, fps: 24, frame_count: 120, stream_count: 1 }] }; window.__fake.mediaGen = 'old'
    window.hermesDesktop.selectPaths = async () => ['D:/cuts'] }, now)
  await PL.page.click(MD + '[data-testid="media-add-folder"]'); await settle(800)
  // fix-141: open THE folder just added (D:/cuts) - after another section an earlier folder is the first row
  // (media-source-files), and the library shows one folder place at a time (w36-media).
  if (await PL.page.locator(MD + '[data-folder="true"][data-root="D:/cuts"][aria-pressed="true"]').count() === 0) await PL.page.click(MD + '[data-folder="true"][data-root="D:/cuts"]')
  await PL.page.click(MD + '[data-testid="media-show-files"]').catch(() => {}); await PL.page.waitForSelector(MD + '[data-testid="media-file-tile"][data-id="D:/cuts/a.mp4"]', { timeout: 8000 }).catch(() => {})
  await PL.page.dblclick(MD + '[data-testid="media-file-tile"][data-id="D:/cuts/a.mp4"]').catch(() => {})
  await PL.page.waitForFunction(() => { const v = document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]'); return v && v.readyState >= 1 }, null, { timeout: 8000 }).catch(() => {})
  const titles = await PL.page.evaluate(() => ({ back: (document.querySelector('[data-testid="lightbox"] [data-testid="fsh-step-back"]') || {}).title, fwd: (document.querySelector('[data-testid="lightbox"] [data-testid="fsh-step-fwd"]') || {}).title, prev: (document.querySelector('[data-testid="lb-prev"]') || {}).title, next: (document.querySelector('[data-testid="lb-next"]') || {}).title }))
  PL.step(titles.back === 'Back one frame (,)' && titles.fwd === 'Forward one frame (.)' && /^Previous \(←\)( · |$)/.test(titles.prev) && /^Next \(→\)( · |$)/.test(titles.next) /* Design change w36-disabled 1 Media (not a weakened check): an off control is aria-disabled, focusable, and names why */, `MEDIA3 R-04: each key has one meaning and its tooltip says it: frame step , / ., results ← / → ${JSON.stringify(titles)}`)
  await PL.page.evaluate(() => { document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime = 1 }); await settle(300)
  await PL.page.focus(LB + ' [data-testid="fsh-player"]')
  const c0 = await PL.page.textContent('[data-testid="lb-count"]')
  const v0 = await PL.page.evaluate(() => document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime)
  await PL.page.keyboard.press('.'); await settle(300)
  const v1 = await PL.page.evaluate(() => document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime)
  PL.step(Math.abs(v1 - v0 - 1 / 24) < 0.02 && (await PL.page.textContent('[data-testid="lb-count"]')) === c0, `MEDIA3 R-04: . steps one frame forward (${v0.toFixed(3)} -> ${v1.toFixed(3)}) and stays on the item`)
  await PL.page.keyboard.press(','); await settle(300)
  const v2 = await PL.page.evaluate(() => document.querySelector('[data-testid="lightbox"] [data-testid="fsh-video"]').currentTime)
  PL.step(Math.abs(v2 - v0) < 0.02, `MEDIA3 R-04: , steps one frame back (${v2.toFixed(3)})`)
  await PL.page.focus(LB + ' [data-testid="fsh-player"]')
  await PL.page.keyboard.press('ArrowRight'); await settle(400)
  const c1 = await PL.page.textContent('[data-testid="lb-count"]')
  PL.step(c0 === '1 / 2' && c1 === '2 / 2', `MEDIA3 R-04: → moves to the next item even with the player focused (${c0} -> ${c1})`)
  await PL.shot('media3-lightbox-clip-wide')
  await PL.page.keyboard.press('Escape'); await settle(200)
  PL.step(PL.errors.length === 0, 'MEDIA3: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
