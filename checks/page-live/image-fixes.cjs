'use strict'
// Film Suite page-live section W11Image (--only W11Image): lane w11-image.
// M-44: the Upscale menu closes on Escape and leaves nothing that blocks the rail; every other Image
// popover in Edit (zoom presets, Masks > New mask, Copy… groups) closes on Escape in the same step.
// M-43: Export (hand and agent) writes the picture as Edit shows it (develop included).
module.exports = PL => async ({ IM, b64 }) => {
  const P = PL.page
  const q = s => IM + s
  await P.setViewportSize({ width: 256 + 1600, height: 1000 })
  await P.waitForSelector(q('[data-testid="fw-upscale"]'), { timeout: 6000 }).catch(() => {})
  const gone = sel => P.waitForFunction(s => !document.querySelector(s), q(sel), { timeout: 1500 }).then(() => true).catch(() => false)
  const there = sel => P.waitForSelector(q(sel), { timeout: 1500 }).then(() => true).catch(() => false)
  // Which element gets a click at the centre of a rail tool (the tool itself, or something covering it).
  const hitRail = id => P.evaluate(([s, id]) => { const b = document.querySelector(s + `.fw-tool[data-tool="${id}"]`); if (!b) return 'missing'; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && (e === b || b.contains(e)) ? 'tool' : (e ? e.className || e.tagName : 'none') }, [IM, id])

  // ---- M-43: Export (hand and agent) writes the picture as Edit shows it ----
  await P.evaluate(() => {
    const S = window.__fake; S.w11 = { exp: [] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/export') { S.w11.exp.push(JSON.parse(JSON.stringify(b))); return { schema: 'studio.image-export-result/1', file: `exports/images/w11-${S.w11.exp.length}.png`, width: 600, height: 400, bit_depth: 8, format: b.format, metadata: b.metadata, shown: Boolean(b.pixels) } }
      return prev(url, opts)
    }
  })
  // Mean RGB of a PNG (base64) and of the on-screen develop render, drawn at the picture's size.
  const meanOf = b64 => P.evaluate(async b64 => { if (!b64) return null; const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; const m = [0, 0, 0]; for (let k = 0; k < d.length; k += 4) { m[0] += d[k]; m[1] += d[k + 1]; m[2] += d[k + 2] } return m.map(v => Math.round(v / (d.length / 4) * 10) / 10) }, b64)
  const screenMean = () => P.evaluate(s => { const dev = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); if (!dev || dev.dataset.on !== 'true') return null; const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.drawImage(dev, 0, 0, 600, 400); const d = g.getImageData(0, 0, 600, 400).data; const m = [0, 0, 0]; for (let k = 0; k < d.length; k += 4) { m[0] += d[k]; m[1] += d[k + 1]; m[2] += d[k + 2] } return m.map(v => Math.round(v / (d.length / 4) * 10) / 10) }, IM)
  await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
  await P.waitForSelector(q('[data-testid="fw-dev-exposure"] input'), { timeout: 4000 }).catch(() => {})
  const orig = await meanOf(b64)
  await P.click(q('[data-testid="fw-dev-exposure"] input')).catch(() => {})
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '1').catch(() => {}); await P.keyboard.press('Tab')
  await P.waitForFunction(s => { const d = document.querySelector(s + '[data-testid="fw-dev-canvas"]'); return d && d.dataset.on === 'true' }, IM, { timeout: 4000 }).catch(() => {})
  const screen = await screenMean()
  await P.click(q('[data-testid="fw-export-open"]')).catch(() => {})
  await P.click(q('[data-testid="fw-export-run"]')).catch(() => {})
  await P.waitForFunction(() => window.__fake.w11.exp.length >= 1, null, { timeout: 8000 }).catch(() => {})
  await P.waitForFunction(s => { const n = document.querySelector(s + '[data-testid="fw-export-note"]'); return n && n.dataset.state !== 'saving' }, IM, { timeout: 4000 }).catch(() => {})
  const hand = await P.evaluate(() => { const b = window.__fake.w11.exp[0]; return b ? { b64: b.pixels ? b.pixels.png_b64 : null, sha: b.pixels ? b.pixels.sha256 : null, adjusted: b.pixels ? b.pixels.recipe.adjusted : null } : null })
  const note = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-export-note"]') || {}).textContent || '', IM)
  const handMean = await meanOf(hand && hand.b64)
  const shaOk = Boolean(hand && hand.b64) && require('crypto').createHash('sha256').update(Buffer.from(hand.b64, 'base64')).digest('hex') === hand.sha
  // The agent: export_edit through the pane bridge (same Export).
  const agent = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    let ack = null
    for (let tries = 0; tries < 3; tries += 1) {
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      ack = null
      await new Promise(r => { const t0 = Date.now(); const tick = () => { if (B.acks[id] || Date.now() - t0 > 10000) r(); else requestAnimationFrame(tick) }; tick() })
      ack = B.acks[id] || null
      if (!ack || ack.reason_code !== 'image_state_conflict') return ack
      const rev = B.revision
      await new Promise(r => { const t0 = Date.now(); const tick = () => { if (B.revision !== rev || Date.now() - t0 > 2000) r(); else requestAnimationFrame(tick) }; tick() })
    }
    return ack
  }, [action, payload])
  const ack = await agent('export_edit', { format: 'png8' })
  const agentBody = await P.evaluate(() => { const b = window.__fake.w11.exp[1]; return b ? { b64: b.pixels ? b.pixels.png_b64 : null } : null })
  const agentMean = await meanOf(agentBody && agentBody.b64)
  const d = (a, b) => (a && b ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : 999)
  const lift = screen && orig ? screen[0] - orig[0] : 0
  // Pillow reads the same bytes after the run (w11-image-export-hand.png / -agent.png in TMPDIR).
  const fs = require('fs'), path = require('path')
  for (const [n, b] of [['hand', hand && hand.b64], ['agent', agentBody && agentBody.b64], ['original', b64]]) if (b && process.env.TMPDIR) fs.writeFileSync(path.join(process.env.TMPDIR, `w11-image-export-${n}.png`), Buffer.from(b, 'base64'))
  PL.step(Boolean(hand && hand.b64) && shaOk && hand.adjusted === true && lift > 20 && d(handMean, screen) <= 2 && d(handMean, orig) > 20 && Boolean(ack && ack.ok) && Boolean(agentBody && agentBody.b64) && d(agentMean, handMean) <= 0.5 && /as shown/.test(note),
    'W11 M-43 Exposure +1: Export (hand) and export_edit (agent) send the picture as Edit shows it; its mean RGB equals the screen render, not the Original ' + JSON.stringify({ orig, screen, handMean, agentMean, shaOk, adjusted: hand && hand.adjusted, ack: ack && { ok: ack.ok, code: ack.reason_code }, note }))
  await PL.shot('w11-image-export')

  // ---- M-44: Upscale menu: open by click (focus stays where the click left it), Escape closes it ----
  const esc = {}
  await P.click(q('[data-testid="fw-upscale"]'))
  const upOpen = await there('[data-testid="fw-upscale-menu"]')
  await P.keyboard.press('Escape')
  esc.upscale = upOpen && await gone('[data-testid="fw-upscale-menu"]')
  const hitAfter = await hitRail('hand')
  await P.click(q('.fw-tool[data-tool="hand"]'), { timeout: 2000 }).catch(() => {})
  const handOn = await P.evaluate(s => { const b = document.querySelector(s + '.fw-tool[data-tool="hand"]'); return Boolean(b && b.getAttribute('aria-pressed') === 'true') }, IM)
  // Open again and leave it by a click on the rail: the menu closes and that click reaches its tool.
  await P.click(q('[data-testid="fw-upscale"]'), { timeout: 2000 }).catch(() => {})
  const reopen = await there('[data-testid="fw-upscale-menu"]')
  const hitMove = await hitRail('move')
  await P.click(q('.fw-tool[data-tool="move"]'), { timeout: 2000 }).catch(() => {})
  const awayClosed = reopen && await gone('[data-testid="fw-upscale-menu"]')
  const moveOn = await P.evaluate(s => { const b = document.querySelector(s + '.fw-tool[data-tool="move"]'); return Boolean(b && b.getAttribute('aria-pressed') === 'true') }, IM)
  const pressed = await P.evaluate(s => [...document.querySelectorAll(s + '.fw-tool[aria-pressed="true"]')].map(b => b.dataset.tool).join(), IM)
  // Zoom presets (readout menu).
  await P.click(q('[data-testid="fw-zoom-readout"]')).catch(() => {})
  const zOpen = await there('[data-testid="fw-zoom-menu"]')
  await P.keyboard.press('Escape')
  esc.zoom = zOpen && await gone('[data-testid="fw-zoom-menu"]')
  // Masks > New mask: the shape menu.
  await P.click(q('[data-testid="fw-emode-masks"]')).catch(() => {})
  await P.click(q('[data-testid="fw-mask-new"]')).catch(() => {})
  const mOpen = await there('[data-testid="fw-mask-new-menu"]')
  await P.keyboard.press('Escape')
  esc.maskNew = mOpen && await gone('[data-testid="fw-mask-new-menu"]')
  // Adjust > Copy… groups.
  await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {})
  await P.click(q('[data-testid="fw-dev-copysel"]')).catch(() => {})
  const cOpen = await there('[data-testid="fw-dev-copy-groups"]')
  await P.keyboard.press('Escape')
  esc.copyGroups = cOpen && await gone('[data-testid="fw-dev-copy-groups"]')
  const scrims = await P.evaluate(s => document.querySelectorAll(s + '.fw-up-scrim').length, IM)
  PL.step(Object.values(esc).every(Boolean) && Object.keys(esc).length === 4 && hitAfter === 'tool' && handOn && awayClosed && moveOn && !scrims,
    'W11 M-44 Escape closes the Upscale menu (focus where the click left it) and every Edit popover (zoom presets, New mask, Copy… groups); afterwards a rail click reaches its tool; a click on the rail closes the open menu and selects that tool ' + JSON.stringify({ esc, hitAfter, handOn, awayClosed, hitMove, moveOn, pressed, scrims }))
  await PL.shot('w11-image-esc')

}
