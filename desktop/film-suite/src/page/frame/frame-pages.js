// Etappe 1 · Rahmen R2 (approved, board E1v3-r2b): the suite's own bar at the bottom.
// Pages in the approved order. `module` is today's internal module id (never renamed);
// `label` is the approved name, used in the bar only. Deliver is the Cut module's Deliver
// sheet shown as a page of its own.
import React from "react";
import { useEffect, useState } from "../../shared/util/react.js";
import { atom } from "@hermes/plugin-sdk";

const FRAME_PAGES = Object.freeze([
  { id: 'script', module: 'script', label: 'Script', icon: 'script' },
  { id: 'music', module: 'music', label: 'Audio', icon: 'audio' },
  { id: 'image', module: 'image', label: 'Image', icon: 'image' },
  { id: 'shoot', module: 'shoot', label: 'Video', icon: 'video' },
  { id: 'timeline', module: 'timeline', label: 'Cut', icon: 'cut' },
  { id: 'deliver', module: 'timeline', label: 'Deliver', icon: 'deliver' }
])
const FRAME_PAGE_LABEL = Object.freeze(Object.fromEntries(FRAME_PAGES.map(page => [page.id, page.label])))
// Modules a saved page may restore to (Deliver restores as Cut: the sheet opens on request).
const FRAME_MODULE_IDS = Object.freeze(['script', 'music', 'image', 'shoot', 'timeline'])

// The Deliver page is the Cut module's Deliver sheet. The page asks for it through
// $deliverRequest ({ open, n }); the Cut module reports whether the sheet is open and
// whether there is anything to deliver through $deliverState (useDeliverPage below).
const $deliverRequest = atom(null)
const DELIVER_REQUEST_MS = 4_000
const $deliverState = atom({ open: false, available: false })

// ONE call inside the Cut module (its only registration line for the frame): mirror the
// sheet state and follow the bar's requests. `available` = the cut is read (clips or not).
// P3S-8 (FRM-027): Hermes mounts the suite twice when it is the main page and also open in a split tile. One
// module-global pair made the two Cut modules write each other's sheet state in a cycle (React #185): each suite
// instance now holds its own pair (DeliverScope, made by the page shell); the globals stay for a lone Cut.
let DeliverContext = null
const deliverContext = () => DeliverContext || (DeliverContext = React.createContext(null))
function useDeliverStores() { return React.useContext(deliverContext()) || { state: $deliverState, request: $deliverRequest } }
/** The page shell's own Deliver pair (one per suite instance). */
function useOwnDeliverStores() { const [stores] = useState(() => ({ state: atom({ open: false, available: false }), request: atom(null) })); return stores }
function DeliverScope({ stores, children }) { return React.createElement(deliverContext().Provider, { value: stores }, children) }
function useDeliverPage(deliver, setDeliver, available) {
  const { state: $deliverState, request: $deliverRequest } = useDeliverStores()
  useEffect(() => {
    const now = $deliverState.get()
    if (now.open !== deliver || now.available !== available) $deliverState.set({ open: deliver, available })
  }, [deliver, available, $deliverState])
  // A request made before the cut finished loading is answered once it can be.
  useEffect(() => {
    const apply = () => {
      const ask = $deliverRequest.get()
      if (!ask || ask.done) return
      // Only while the request is fresh (the cut may still be loading); later it is dropped.
      if (Date.now() - ask.n > DELIVER_REQUEST_MS) { ask.done = true; return }
      if (ask.open && !available) return
      ask.done = true
      setDeliver(Boolean(ask.open))
    }
    apply()
    return $deliverRequest.listen(apply)
  }, [available, $deliverRequest])
  useEffect(() => () => $deliverState.set({ open: false, available: false }), [$deliverState])
}

function requestDeliver(open, request = $deliverRequest) { request.set({ open: Boolean(open), n: Date.now() }) }

// The bar's 24 px icon set (same grid and stroke as shared/ui/icons.js FW_ICONS).
const FRAME_ICONS = {
  start: '<path d="M4 11.5L12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/>',
  script: '<path d="M7 3.5h7.5L18 7v13.5H7z"/><path d="M14.5 3.5V7H18M9.5 11h6M9.5 14h6M9.5 17h4"/>',
  audio: '<path d="M4 12h1.5M7.5 8v8M10.5 5v14M13.5 9v6M16.5 7v10M19.5 11v2"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 16l4.5-4.5 4 4 2.5-2.5 5 5"/><circle cx="15.5" cy="9.5" r="1.5"/>',
  video: '<rect x="3.5" y="6.5" width="12" height="11" rx="1"/><path d="M15.5 10.5l5-3v9l-5-3"/>',
  cut: '<circle cx="7" cy="17" r="2.5"/><circle cx="17" cy="17" r="2.5"/><path d="M8.8 15.2L17 4.5M15.2 15.2L7 4.5"/>',
  deliver: '<path d="M12 15V4.5M8 8.5l4-4 4 4"/><path d="M5 14v5.5h14V14"/>',
  project: '<rect x="3.5" y="5.5" width="17" height="13" rx="1"/><path d="M7 5.5v13M17 5.5v13M3.5 9h3.5M3.5 15h3.5M17 9h3.5M17 15h3.5"/>',
  media: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  column: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M9.5 5v14M13.5 10l2 2-2 2"/>',
  up: '<path d="M7 14l5-5 5 5"/>',
  // lane p5c-frm: the failed-job status glyph (Hermes' circle-alert: outline, never a filled dot) and Dismiss.
  failed: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.3"/>',
  dismiss: '<path d="M7 7l10 10M17 7L7 17"/>',
  gpu: '<rect x="4" y="7" width="16" height="10" rx="1"/><path d="M8 7V4.5M12 7V4.5M16 7V4.5M8 19.5V17M12 19.5V17M16 19.5V17"/>'
}

export { $deliverRequest, $deliverState, DeliverScope, FRAME_ICONS, FRAME_MODULE_IDS, FRAME_PAGES, FRAME_PAGE_LABEL, requestDeliver, useDeliverPage, useOwnDeliverStores };
