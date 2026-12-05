'use strict'
// Film Suite page-live section W24RestPv (--only W24RestPv), lane w24-rest P1 (maintainer window, Sample film:
// Previz stuck on scene 3). With a shot of the LAST scene selected, clicking each scene in the strip moves stage, cards and
// the shot on view to that scene, like the strip's own highlight. Reference: Shot Designer / FrameForge (the scene list
// drives the set on view). Harness of planning-review.cjs (the REAL script modules and planning rules). Red on 306caf0a.
const { harness } = require('./planning-review.cjs')

module.exports = PL => async () => {
  const H = harness(PL, 'W24RestPv')
  const { page, SS, until, at } = H
  await H.start()
  try {
    const { shots } = await H.mount({ tag: '1600', w: 1600, h: 1000, frame: null })
    await H.view('previz')
    // Like the artist's window: the Previz opens on the last scene's shot (a shot of scene 3 selected).
    await until(s => document.querySelectorAll(s + '[data-testid="script-strip-cell"]').length > 0, SS, 10000)
    // Every scene of the strip, one without shots too (it shows itself: "Scene n · no shots").
    const scenes = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => c.dataset.scene), SS)
    const withShots = scenes.filter(id => shots.some(s => s.scene === id))
    const last = shots.filter(s => s.scene === withShots[withShots.length - 1])[0]
    await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${last.scene}"]`)
    await until(([s, id]) => { const v = document.querySelector(s + '[data-testid="previz-view"]'); return Boolean(v && v.dataset.scene === id) }, [SS, last.scene], 10000)
    const cell = await page.$(SS + `[data-testid="previz-cell"][data-shot="${last.id}"]`)
    if (cell) await cell.click()
    const seen = []
    for (const sid of scenes) {
      await page.click(SS + `[data-testid="script-strip-cell"][data-scene="${sid}"]`)
      const ok = await until(([s, id]) => { const v = document.querySelector(s + '[data-testid="previz-view"]'); return Boolean(v && v.dataset.scene === id) }, [SS, sid], 6000).then(() => true, () => false)
      const got = await page.evaluate(s => {
        const v = document.querySelector(s + '[data-testid="previz-view"]')
        const cells = [...document.querySelectorAll(s + '[data-testid="previz-cell"]')].map(c => c.dataset.shot)
        const on = document.querySelector(s + '[data-testid="script-strip-cell"][aria-current="true"]')
        return { stage: v && v.dataset.scene, shot: v && v.dataset.shot, cells, strip: on && on.dataset.scene }
      }, SS)
      const own = shots.filter(s => s.scene === sid).map(s => s.id)
      seen.push({ sid, ok, ...got, ownOk: got.cells.every(id => own.includes(id)) && (!own.length || own.includes(got.shot)) })
    }
    PL.step(scenes.length >= 3 && withShots.length >= 2 && seen.every(x => x.ok && x.stage === x.sid && x.strip === x.sid && x.ownOk),
      `${at} P1: with a shot of the last scene selected, each strip click moves Previz stage, cards and shot to that scene ${JSON.stringify(seen)}`)
    await PL.shot('w24rest-previz-scenes')
  } finally {
    H.stop()
  }
}
