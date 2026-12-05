// The Script page's Previz wiring (lane w20-plan2): kept outside script-write.js (that module sits at the 800-line
// source limit). One hook gives the page what the third view needs: the scene it works on (the selected shot's scene,
// else the caret scene, else the first scene with shots), the previz document of that scene, the active shot, the Key
// (Start | End) and the play time; the centre (PrevizView), the inspector tab content (PrevizInspector), the Hermes
// line of an open previz proposal, and the agent's Keep frame and Use as blockout verbs (script_previz_keep {shot},
// script_previz_blockout {shot}).
import { useEffect, useState, useRef } from "../shared/util/react.js";
import { jsx } from "react/jsx-runtime";
import { HermesLine, PREVIZ_CSS, PrevizInspector, PrevizView, keepFrame, renderNormalClip, sceneSet, sceneShots, usePreviz } from "./previz-view.js";
import { useAsBlockout } from "./previz-blockout.js";

const ok = applied => ({ ok: true, reason_code: null, message: null, applied })
const refuse = (reason_code, message) => ({ ok: false, reason_code, message, applied: null })

function usePrevizWire({ data, plan, live, view, shotSel, setShotSel, caretScene, projectRef, ownerScope, onPlanWrite, liveChanged }) {
  const shots = (data.derived && data.derived.shots) || []
  const selected = shots.find(s => s.id === shotSel)
  // Lane w24-rest (P1, maintainer window): the Scenes list and the strip move the caret; a shot selected in another
  // scene outranked it, so list and strip followed the click while stage, cards and inspector stayed on scene 3. The
  // latest intent wins: a caret move to another scene drops that selection (effect below); a scene without shots is
  // shown as itself ("Scene n · no shots"), never swapped for the first scene that has some.
  const scene = selected ? selected.scene : (caretScene || (shots[0] && shots[0].scene) || null)
  const on = view === 'previz'
  const pv = usePreviz(projectRef, scene, on)
  const [keyName, setKeyName] = useState('start')
  const [playT, setPlayT] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sceneList = sceneShots(data, plan, scene, (pv.doc && pv.doc.cameras) || {}, pv.set)
  const active = selected && selected.scene === scene ? selected.id : (sceneList[0] && sceneList[0].id) || null
  const caretSeenRef = useRef(caretScene)
  useEffect(() => {
    const moved = caretSeenRef.current !== caretScene
    caretSeenRef.current = caretScene
    if (on && moved && caretScene && selected && selected.scene !== caretScene) setShotSel(null)
  }, [caretScene, on])
  // Entering Previz with no shot selected selects the scene's first (the inspector shows its camera).
  useEffect(() => { if (on && !shotSel && active) setShotSel(active) }, [on, active])
  useEffect(() => { setKeyName('start'); setPlayT(0) }, [active])
  const proposal = on ? ((pv.doc && pv.doc.proposals) || []).filter(p => p.state === 'open').slice(-1)[0] || null : null
  const review = async action => {
    if (!proposal) return refuse('previz_nothing', 'No open Hermes change in this scene.')
    setBusy(true); setError('')
    try {
      const out = await pv.call('review', { action, proposal: proposal.id })
      if (!out || !out.ok) setError((out && out.message) || 'Not undone.')
      return out && out.ok ? ok({ proposal: proposal.id, state: out.state }) : refuse((out && out.reason_code) || 'previz_review_failed', (out && out.message) || 'Not undone.')
    } finally { setBusy(false) }
  }
  // Hermes: Keep frame on a shot (the same handler as the inspector's button); the page must show Previz.
  live.previzKeep = async id => {
    if (!on) return refuse('script_previz_closed', 'Previz is not the Script view now (script_view {view: previz}).')
    const s = sceneShots(data, plan, scene, (pv.doc && pv.doc.cameras) || {}, pv.set).find(x => x.id === id)
    if (!s || !pv.set) return refuse('script_shot_unknown', 'No such shot in the scene Previz shows.')
    return keepFrame({ set: sceneSet(pv, data, scene) /* w23-pvlook: with its heading (the light), like the view */, shot: s, ownerScope, plan, pv, onPlanWrite: changes => onPlanWrite(changes) })
  }
  // VID-214 Use as blockout: the same handler for the More menu item and for Hermes (script_previz_blockout {shot}).
  live.previzBlockout = async id => {
    const s = on ? sceneShots(data, plan, scene, (pv.doc && pv.doc.cameras) || {}, pv.set).find(x => x.id === id) : null
    return useAsBlockout({ on, shot: s, set: on ? sceneSet(pv, data, scene) : null, projectRef, ownerScope, renderNormalClip })
  }
  // The contract 5 seam for checks: render the normal clip of a shot at a request.
  live.previzNormalClip = async (id, request) => {
    const s = sceneShots(data, plan, scene, (pv.doc && pv.doc.cameras) || {}, pv.set).find(x => x.id === id)
    if (!s || !pv.set) return refuse('script_shot_unknown', 'No such shot in the scene Previz shows.')
    return renderNormalClip({ projectRef, set: sceneSet(pv, data, scene), shot: { id: s.id, camera: s.camera }, ...request })
  }
  useEffect(() => { live.previzScene = on ? scene : null; liveChanged() }, [on, scene])
  const centre = line => (on ? jsx(PrevizView, { data, plan, scene, pv, active, onActive: id => setShotSel(id), playT, setPlayT, line, onKeep: id => live.previzKeep(id) }, 'previz') : null)
  const inspector = () => jsx(PrevizInspector, { data, plan, scene, pv, shot: active, ownerScope, keyName, setKeyName, playT, setPlayT, onPlanWrite, onBlockout: id => live.previzBlockout(id) }, 'pvi')
  const line = proposal ? jsx(HermesLine, { proposal, busy, error, onUndo: () => void review('undo'), onDismiss: () => void review('dismiss') }, 'pvh') : null
  return { on, scene, active, centre, inspector, line, hasLine: Boolean(proposal) }
}

export { PREVIZ_CSS, usePrevizWire }
