'use strict'
// Lane w16-tv (AUD-060, D-2 Tafel 2 MOVED "Change track -> dropped; songs open from the Media column"): the Audio page
// has no "Change track" button any more; AUD-055 (w45-s16): nor a "Choose track…" on the empty page. Every song arrives
// the way Media hands it over: a drop of a folder sound on
// Audio (application/x-fs-footage { path, audio: true }, droppedSoundPath in src/music/view/audio-open-request.js),
// which runs the SAME commit as the picker (dirty-timing guard, folder approval, selection). The path is the one the
// check put into hermesDesktop.selectPaths, so every caller keeps its own choice of song.
module.exports = async (page, scope) => {
  return page.evaluate(async s => {
    const picked = await window.hermesDesktop.selectPaths({ title: 'Choose music track' })
    const path = Array.isArray(picked) ? picked[0] : null
    if (!path) return
    const host = document.querySelector(s + '[data-testid="fmu"]')
    const dt = new DataTransfer()
    dt.setData('application/x-fs-footage', JSON.stringify({ path, audio: true }))
    host.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, scope)
}
