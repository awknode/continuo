'use strict'
module.exports = PL => async () => {
  for (const width of [1456, 496]) {
    await PL.page.setViewportSize({ width, height: 1000 })
    await PL.install('full')
    await PL.page.waitForFunction(() => (window.__sessionCalls || []).length >= 1, null, { timeout: 5000 }).catch(() => {})
    const result = await PL.page.evaluate(() => ({ calls: window.__sessionCalls || [], notes: window.__notes, text: document.body.innerText }))
    PL.step(result.calls.length === 1 && result.calls[0].method === 'POST', `W38Session: one POST on mount ${width}: ${JSON.stringify(result.calls)}`)
    PL.step(!result.text.includes('session fixture refusal') && !result.notes.some(n => String(n.message || n).includes('session fixture refusal')), `W38Session: refusal remains invisible ${width}`)
  }
}
