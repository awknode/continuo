'use strict'
// Film Suite page-live section W24Rest (--only W24Rest), lane w24-rest.
// HER-016: Hermes adds and removes references of the Image Create strip with the hand's verbs and limits
// (add_reference / remove_reference); the strip on the page follows, state.references publishes it; refusals are named
// (not kept, duplicate, full, index). Reference: the strip's own Add… / × (image-target-controls.js). Red on 306caf0a.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const at = 'W24Rest'
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  PL.frame = null
  await P().setViewportSize({ width: 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  // Like a real agent: on image_state_conflict (the page just published a newer revision) re-read and send again.
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await P().evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await wait(r => window.__fake.bridge.revision > r, rev) } return agentOnce(action, payload) }
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])

  // ---- HER-016: a model with a reference strip (Qwen Image 2.1 Create, References 0..max) ----
  await P().click(q('[data-testid="fim-family"]'))
  await P().click(q('[data-family="qwen_image_2_1"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-refs"]')), IM)
  if (!(await P().evaluate(s => Boolean(document.querySelector(s + '[data-testid="fim-ref-add"]')), IM))) await P().click(q('[data-testid="fw-refs"] button'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fim-ref-add"]')), IM)
  await wait(() => { const st = window.__fake.bridge.state; return Boolean(st && st.references && st.references.length) })
  const pub0 = await P().evaluate(() => window.__fake.bridge.state.references)
  const kept = await P().evaluate(() => (window.__fake.bridge.state.kept || []).map(k => k.job_id))
  const slot = pub0 && pub0[0]
  PL.step(Boolean(slot && slot.surface === 'create' && slot.items.length === 0 && slot.max >= 2 && kept.length >= 2),
    `${at} HER-016: state.references publishes the empty strip with its limit ${JSON.stringify({ pub0, kept })}`)
  if (!slot || kept.length < 2) return
  const strip = () => P().evaluate(s => ({ n: document.querySelectorAll(s + '[data-testid="fim-ref"]').length, count: (document.querySelector(s + '[data-testid="fim-refs-count"]') || {}).textContent || '' }), IM)
  const a1 = await agent('add_reference', { job_id: kept[0] })
  await wait(([s, n]) => document.querySelectorAll(s + '[data-testid="fim-ref"]').length === n, [IM, 1])
  const a2 = await agent('add_reference', { job_id: kept[1], role: slot.roles[slot.roles.length - 1] })
  await wait(([s, n]) => document.querySelectorAll(s + '[data-testid="fim-ref"]').length === n, [IM, 2])
  await wait(() => { const r = window.__fake.bridge.state.references; return r && r[0].items.length === 2 })
  const s2 = await strip(), pub2 = await P().evaluate(() => window.__fake.bridge.state.references[0])
  PL.step(a1 && a1.ok && a2 && a2.ok && s2.n === 2 && s2.count === `2/${slot.max}` && pub2.items.map(i => i.job_id).join() === [kept[0], kept[1]].join() && pub2.items[1].role === slot.roles[slot.roles.length - 1],
    `${at} HER-016: Hermes add_reference x2 fills the page's strip in order (count ${s2.count}) and state.references follows ${JSON.stringify({ a1, a2, s2, pub2 })}`)
  const dup = await agent('add_reference', { job_id: kept[0] })
  const notKept = await agent('add_reference', { job_id: 'imgjob_' + '9'.repeat(32) })
  const badIndex = await agent('remove_reference', { index: 5 })
  PL.step(dup && dup.ok === false && dup.reason_code === 'image_refs_duplicate' && notKept && notKept.reason_code === 'image_refs_not_kept' && badIndex && badIndex.reason_code === 'image_refs_index_invalid' && (await strip()).n === 2,
    `${at} HER-016: named refusals (duplicate, not kept, index) change nothing ${JSON.stringify({ dup, notKept, badIndex })}`)
  const r1 = await agent('remove_reference', { index: 1 })
  await wait(([s, n]) => document.querySelectorAll(s + '[data-testid="fim-ref"]').length === n, [IM, 1])
  await wait(() => window.__fake.bridge.state.references[0].items.length === 1)
  const pub3 = await P().evaluate(() => window.__fake.bridge.state.references[0])
  PL.step(r1 && r1.ok && pub3.items.map(i => i.job_id).join() === kept[1],
    `${at} HER-016: remove_reference {index 1} removes the first picture like its × ${JSON.stringify({ r1, pub3 })}`)
  // The hand: the strip's × on the remaining picture uses the same verb; Hermes reads the empty strip.
  await P().click(q('[data-testid="fim-ref"] .fim-ref-x'))
  await wait(() => window.__fake.bridge.state.references[0].items.length === 0)
  PL.step((await strip()).n === 0, `${at} HER-016: the hand's × empties the strip and Hermes reads it`)
  const box = await agent('add_reference', { job_id: kept[0], surface: 'box' })
  PL.step(box && box.ok === false && box.reason_code === 'image_refs_none', `${at} HER-016: Box refuses references like its section (the box model takes none) ${JSON.stringify(box)}`)
  await PL.shot('w24rest-her016-strip')

  // ---- AUD-066: the lyrics draft (from the vocal stem) in the Audio inspector; the hand corrects a line; the corrected
  // text is stored as the artist's (one PUT /music/interpretation, the store Hermes reads) and the song map aligns it again
  // (one /music/song-map/start); the Words lane then shows the corrected line. Reference: Logic / Premiere transcripts. ----
  {
    const SH = '[data-slot="shoot"] '
    const SHA = 'b'.repeat(64)
    const DRAFT = 'Harbour lights are calling me\nover the water slow and low'
    const FIXED = 'Harbour lights are calling me home\nover the water slow and low'
    PL.frame = null
    await P().setViewportSize({ width: 1600, height: 1000 })
    await P().evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    await P().evaluate(([SHA, DRAFT]) => {
      const S = window.__fake
      const body = { tempo: { mode: 'inherit', selected_candidate_id: null, bpm: null, beat_unit: 'quarter', grid_source: 'inherit', confirmed_by_artist: false },
        meter: { mode: 'inherit', numerator: null, denominator: null, regions: [], confirmed_by_artist: false }, downbeat: { mode: 'inherit', anchor_seconds: null, confirmed_by_artist: false },
        sections: [], lyrics: { original_text: DRAFT, language: 'en', source: 'transcription_draft', text_sha256: '0'.repeat(64), lines: [], words: [] } }
      S.tm = { calls: [], by: { [SHA]: { exists: true, revision: 3, body } }, conflict: false }
      S.w24 = { starts: [], text: null }
      const lineOf = text => text.split('\n').map((t, i) => ({ t: 2 + 4 * i, end: 5 + 4 * i, bar: 1, text: t }))
      const map = text => ({ schema: 'studio.song-map/1', track_sha256: SHA, duration: 30, tracks: [
        { id: 'words', name: 'Words', kind: 'events', status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8,
          data: lineOf(text).flatMap(l => l.text.split(' ').map((w, k) => ({ t: l.t + 0.4 * k, end: l.t + 0.4 * k + 0.3, bar: 1, word: w, value: 0.9 }))), source: S.w24.text ? 'lyrics' : 'transcribed', lines: lineOf(text) }] })
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url.startsWith('/music/song-map?')) return { ok: true, schema: 'studio.song-map/1', track_sha256: SHA, map: map(S.w24.text || DRAFT), engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
        if (url === '/music/song-map/start') { S.w24.starts.push(b); const R = S.tm.by[SHA]; S.w24.text = R.body.lyrics.original_text; return { ok: true, job_id: 'smap_' + '1'.repeat(32), track_sha256: SHA, status: 'done', progress: 1, stage: 'done', kind: 'map', map: map(S.w24.text) } }
        return prev(url, opts)
      }
    }, [SHA, DRAFT])
    await PL.decideNoProject()
    await P().click('[data-seg="music"]')
    await P().waitForSelector(SH + '[data-testid="fmu"]')
    await P().evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(P(), SH)
    await wait(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && document.querySelector(s + '[data-testid="fmu-aside"] input[aria-label="BPM in beats per minute"]') }, SH, 15000)
    const hasSec = await P().evaluate(s => Boolean(document.querySelector(s + '[data-testid="aud-sec-lyrics"]')), SH)
    const v0 = await P().evaluate(s => (document.querySelector(s + '[data-testid="aud-sec-lyrics-v"]') || {}).textContent || '', SH)
    PL.step(hasSec && v0 === 'Draft · 2 lines', `${at} AUD-066: the Audio inspector has a Lyrics section; its value says the recognizer's draft and its line count ${JSON.stringify({ hasSec, v0 })}`)
    if (!hasSec) return
    if (!(await P().evaluate(s => Boolean(document.querySelector(s + '[data-testid="aud-lyrics"]')), SH))) await P().click(SH + '[data-testid="aud-sec-lyrics"] button')
    await wait(s => Boolean(document.querySelector(s + '[data-testid="aud-lyrics"]')), SH)
    const shown = await P().evaluate(s => document.querySelector(s + '[data-testid="aud-lyrics"]').value, SH)
    PL.step(shown === DRAFT, `${at} AUD-066: the draft text is shown for correction ${JSON.stringify(shown)}`)
    await P().fill(SH + '[data-testid="aud-lyrics"]', FIXED)
    await P().press(SH + '[data-testid="aud-lyrics"]', 'Control+Enter')
    await wait(([sha, fixed]) => { const R = window.__fake.tm.by[sha]; return R && R.body && R.body.lyrics && R.body.lyrics.original_text === fixed }, [SHA, FIXED])
    const stored = await P().evaluate(sha => window.__fake.tm.by[sha].body.lyrics, SHA)
    PL.step(stored.source === 'artist' && stored.language === 'en' && /^[0-9a-f]{64}$/.test(stored.text_sha256) && stored.text_sha256 !== '0'.repeat(64),
      `${at} AUD-066: the corrected line is stored as the artist's lyrics (the Interpretation Hermes reads) ${JSON.stringify(stored)}`)
    await wait(() => window.__fake.w24.starts.length === 1)
    await wait(s => [...document.querySelectorAll(s + '.smap-row[data-id="words"] [data-testid="words-lane"]')].some(e => /calling me home/.test(e.textContent || '') || /calling me home/.test(e.innerHTML)), SH)
    const lane = await P().evaluate(s => { const e = document.querySelector(s + '[data-testid="words-lane"]'); return e ? { source: e.dataset.source, lines: e.dataset.lines } : null }, SH)
    const v1 = await P().evaluate(s => (document.querySelector(s + '[data-testid="aud-sec-lyrics-v"]') || {}).textContent || '', SH)
    PL.step(lane && lane.source === 'lyrics' && lane.lines === '2' && v1 === '2 lines',
      `${at} AUD-066: one song-map run aligns the corrected text; the Words lane shows the corrected line ("calling me home") from the lyrics, the value drops "Draft" ${JSON.stringify({ lane, v1, starts: await P().evaluate(() => window.__fake.w24.starts.length) })}`)
    await PL.shot('w24rest-aud066-lyrics')
  }

  // ---- IMG-046 / HER-004 / GEM-056: a failed batch run, then Hermes sets batch 2 and generates (the artist's window,
  // Install 128). The stage shows the new run's grid with the seeds the pictures were made with, Hermes' state follows the
  // new job, nothing reads "queued", and Keep applies. Reference: ComfyUI queue / Lightroom grid (one state for all). ----
  {
    PL.frame = null
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
    await wait(() => Boolean(window.__fake.bridge && window.__fake.bridge.state && window.__fake.bridge.state.context_key))
    const r0 = await agent('set_manual_prompt', { text: 'The ferryman at the wheel, night rain' })
    const s0 = await agent('set_size', { batch: 2 })
    await P().evaluate(() => { window.__fake.failRun = 'execution_failed' })
    const g0 = await agent('generate')
    const failedSeen = await wait(() => { const j = window.__fake.bridge.state && window.__fake.bridge.state.job; return j && j.state === 'failed' }, null, 15000).then(() => true, () => false)
    if (!failedSeen) PL.step(false, `${at} IMG-046: the failed run never reached state failed ${JSON.stringify(await P().evaluate(() => ({ st: window.__fake.bridge.state && window.__fake.bridge.state.job, sub: window.__fake.submits.length })))} ${JSON.stringify({ r0, s0, g0 })}`)
    await P().evaluate(() => { window.__fake.failRun = '' })
    const g1 = await agent('generate')
    const newId = g1 && g1.applied && g1.applied.job_id
    await wait(id => { const st = window.__fake.bridge.state; return Boolean(st && st.result && st.result.job_id === id) }, newId, 15000).catch(() => {})
    await wait(s => document.querySelectorAll(s + '[data-testid="image-result"] img, ' + s + '.fim-grid img').length >= 2, IM, 15000).catch(() => {})
    const seen = await P().evaluate(([s, id]) => {
      const st = window.__fake.bridge.state, runs = window.__fake.runs || {}
      const sub = window.__fake.submits[window.__fake.submits.length - 1]
      const sum = (document.querySelector(s + '[data-testid="fim-caption"] .fim-sum') || {}).textContent || ''
      return { job: st.job && st.job.job_id, jobState: st.job && st.job.state, result: st.result && st.result.job_id, queued: Boolean(document.querySelector(s + '[data-testid="fim-queued"]')),
        grid: document.querySelector(s + '[data-testid="fim-caption"]') ? document.querySelector(s + '[data-testid="fim-caption"]').dataset.grid || '' : '', sum,
        sentSeed: sub && sub.render_spec && sub.render_spec.seed, keep: [...document.querySelectorAll(s + '[data-testid="fw-grid-keep"]')].filter(b => !b.disabled).length === 2 }
    }, [IM, newId])
    const seeds = seen.sentSeed != null ? `of ${seen.sentSeed}–${seen.sentSeed + 1}` : '?' // w39-p2-green3: the caption is "Picture N · seed S of a–b" (one seed word, the selected picture's)
    PL.step(r0 && r0.ok && s0 && s0.ok && g0 && g0.ok && g1 && g1.ok && seen.job === newId && seen.result === newId && !seen.queued && seen.grid === 'true' && seen.sum.includes(seeds) && seen.keep === true,
      `${at} IMG-046/HER-004: after a failed run, Hermes' batch-2 Generate shows its grid with the sent seeds; state.job/result follow the new job; nothing queued; Keep applies ${JSON.stringify({ g0, g1, seen, seeds })}`)
    await PL.shot('w24rest-img046-after-failed')
  }
}
