'use strict'
// Film Suite page-live section W19G1fresh (lane w19-g1fresh; BCK-007, AUD-050, IMG-100, AUD-059).
// Fresh machine: Hermes' package manager prepares Continuo's Python dependencies after the first boot. The backend
// answers the named state (routes/shared/dependencies_1.py). The page shows it calm: a neutral status line, never a
// red alert; Audio keeps waveform + transport and only Analyse carries the state.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const at = 'W19G1fresh'
  PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
  // fix-141: after a section that leaves the page on about:blank (W18Amapd) there is no __storage to clear; seed through
  // PL.savedStorage (what install() boots with) instead of throwing.
  await PL.page.evaluate(() => { if (!window.__storage) return; for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false }
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
  await PL.page.evaluate(() => {
    const S = window.__fake, prev = window.fakeRest
    S.w19Imports = 0
    window.hermesDesktop.getPathForFile = f => 'C:/Users/artist/Pictures/shoot/' + f.name
    window.fakeRest = async (url, opts = {}) => {
      // Exactly the backend's fresh-boot answer (routes/shared/dependencies_1.py _image_film_error_response).
      if (url === '/projects/image-producer/import') { S.w19Imports += 1; return { error: { code: 'image_dependency_missing', message: window.__w19ImportMessage } } }
      return prev(url, opts)
    }
  })
  const dropPng = () => PL.page.evaluate(sel => {
    const el = document.querySelector(sel)
    const c = document.createElement('canvas'); c.width = 8; c.height = 8
    const bin = atob(c.toDataURL('image/png').split(',')[1]); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'fresh.png', { type: 'image/png' }))
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
    el.dispatchEvent(new DragEvent('dragenter', o)); el.dispatchEvent(new DragEvent('dragover', o)); el.dispatchEvent(new DragEvent('drop', o))
  }, IM + '[data-testid="fim-stage"]')
  const issue = () => PL.page.evaluate(s => {
    const e = document.querySelector(s + '.fim-issue')
    if (!e) return null
    const cs = getComputedStyle(e), m = cs.color.match(/[\d.]+/g).map(Number)
    return { text: e.textContent, role: e.getAttribute('role'), waiting: e.classList.contains('is-waiting'), rgb: m.slice(0, 3), redness: m[0] - Math.max(m[1], m[2]) }
  }, IM)

  // 1. Preparing: the import answer names the state; the line is neutral (role=status), not a red alert.
  await PL.page.evaluate(() => { window.__w19ImportMessage = 'Preparing picture import' })
  await dropPng()
  await PL.page.waitForFunction(s => { const e = document.querySelector(s + '.fim-issue'); return e && e.textContent === 'Preparing picture import' }, IM, { timeout: 8000 })
  const i1 = await issue()
  PL.step(i1 && i1.role === 'status' && i1.waiting && i1.redness < 40,
    at + ': a picture import during the fresh-boot preparation shows "Preparing picture import" as a neutral status line (role=status, not red) ' + JSON.stringify(i1))
  // w38-sdk: the combined state stays neutral at both supported page widths.
  for (const width of [1456, 496]) {
    await PL.page.setViewportSize({ width, height: 1000 })
    await PL.page.evaluate(() => { window.__w19ImportMessage = 'Preparing picture import, or restart Hermes' })
    await dropPng()
    await PL.page.waitForFunction(s => { const e = document.querySelector(s + '.fim-issue'); return e && e.textContent === 'Preparing picture import, or restart Hermes' }, IM, { timeout: 8000 })
    const combined = await issue()
    PL.step(combined && combined.role === 'status' && combined.waiting && combined.redness < 40,
      at + ': combined dependency state is neutral at ' + width + ' ' + JSON.stringify(combined))
  }
  await PL.shot('w19-image-preparing')

  // 2. A real failure stays an alert (the waiting look is only for the named dependency states).
  await PL.page.evaluate(() => { window.__w19ImportMessage = 'This picture\'s pixel format is not supported' })
  await dropPng()
  await PL.page.waitForFunction(s => { const e = document.querySelector(s + '.fim-issue'); return e && /pixel format/.test(e.textContent) }, IM, { timeout: 8000 })
  const i2 = await issue()
  PL.step(i2 && i2.role === 'alert' && !i2.waiting && i2.redness >= 40,
    at + ': any other import refusal stays a red alert ' + JSON.stringify(i2))

  // 3. After a restart is needed: same calm look, its own fact.
  await PL.page.evaluate(() => { window.__w19ImportMessage = 'Picture import installed \u00b7 active after a Hermes restart' })
  await dropPng()
  await PL.page.waitForFunction(s => { const e = document.querySelector(s + '.fim-issue'); return e && /active after a Hermes restart/.test(e.textContent) }, IM, { timeout: 8000 })
  const i3 = await issue()
  PL.step(i3 && i3.role === 'status' && i3.waiting && i3.redness < 40,
    at + ': "installed · active after a Hermes restart" is the same neutral status line ' + JSON.stringify(i3))
}
