// lane w20-plan2: the hidden normal-clip export of the open Script page's Previz (contract 5 seam; no UI). It calls the
// page's own live handler (script-write.js live.previzNormalClip, set by planning/previz-wire.js).
import { scriptLiveHandle } from "./script-write.js";

const previzNormalClip = (shot, request) => {
  const live = scriptLiveHandle()
  return live.previzNormalClip ? live.previzNormalClip(shot, request) : Promise.resolve({ ok: false, reason_code: 'script_previz_closed', message: 'Previz is not the Script view now.' })
}

export { previzNormalClip }
