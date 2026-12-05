'use strict'
// Film Suite page-live section W26Refs (--only W26Refs), lane w26-player, IMG-215 (accept128/53-54): with one reference
// set, the collapsed References row read "none" while the open strip read "1/10". Wanted: the collapsed row shows the
// strip's count (Lightroom's collapsed panel head keeps its value); a model without reference slots still reads "none".
// The reference is set the way Hermes does it (add_reference, HER-016). Red on c1be1eae. Conditions only, no fixed waits.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const at = 'W26Refs'
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  PL.frame = null
  await P().setViewportSize({ width: 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await P().evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await wait(r => window.__fake.bridge.revision > r, rev) } return agentOnce(action, payload) }
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const head = () => P().evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-refs"]'); if (!sec) return null
    const open = Boolean(document.querySelector(s + '[data-testid="fim-refs-count"]'))
    return { open, sum: (sec.querySelector('.fw-sec-sum') || {}).textContent || '', count: (document.querySelector(s + '[data-testid="fim-refs-count"]') || {}).textContent || '' } }, IM)
  const toggle = () => P().click(q('[data-testid="fw-refs"] button'))
  // Krea (no reference slots), collapsed: "none".
  let h0 = await head()
  if (h0 && h0.open) { await toggle(); await wait(s => !document.querySelector(s + '[data-testid="fim-refs-count"]') && Boolean(document.querySelector(s + '[data-testid="fw-refs"] .fw-sec-sum')), IM).catch(() => {}); h0 = await head() }
  // Qwen-Image 2.1 Create: one reference by Hermes.
  await P().click(q('[data-testid="fim-family"]'))
  await P().click(q('[data-family="qwen_image_2_1"]'))
  await wait(() => { const st = window.__fake.bridge.state; return Boolean(st && st.references && st.references.length) })
  const kept = await P().evaluate(() => (window.__fake.bridge.state.kept || []).map(k => k.job_id))
  const a1 = await agent('add_reference', { job_id: kept[0] })
  await wait(() => { const st = window.__fake.bridge.state; return st.references[0].items.length === 1 })
  // Open: "1/N"; collapsed: the same count.
  if (!(await head()).open) { await toggle(); await wait(s => Boolean(document.querySelector(s + '[data-testid="fim-refs-count"]')), IM) }
  const h1 = await head()
  await toggle()
  await wait(s => !document.querySelector(s + '[data-testid="fim-refs-count"]'), IM)
  const h2 = await head()
  PL.step(Boolean(a1 && a1.ok && /^1\/\d+$/.test(h1.count) && h2 && !h2.open && h2.sum === h1.count),
    `${at} 1: with one reference set the collapsed References row shows the strip's count (${h1 && h1.count}), not "none" ${JSON.stringify({ a1: a1 && a1.ok, h1, h2 })}`)
  PL.step(Boolean(h0 && !h0.open && h0.sum === 'none'), `${at} 2: a model without reference slots reads "none" collapsed ${JSON.stringify(h0)}`)
  await PL.shot('w26-refs-collapsed-1600')
}
