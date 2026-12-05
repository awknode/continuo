// Lane w14-cut item 1 (GEM-087, owner decision D-1 Tafel 3): the Cut page's two side panels (the Media column on
// the left, the inspector on the right) resize with the shared pane frame exactly as Image does
// (shared/ui/components/panes.js: usePaneWidths + PaneSplitters, same limits, same handle, remembered widths).
// The column lives in the page row (context-shell) and the inspector inside the Cut module, so each publishes its
// shown width here and reads the other's: the work in the middle keeps >= 40 % of the whole row.
import { atom } from "@hermes/plugin-sdk";
import { FW_CANVAS_MIN_SHARE, FW_PANE_LIMITS, fwStoredWidth, usePaneWidths } from "../../shared/ui/components/panes.js";
import { storageSet } from "../../shared/api/storage.js";
import { useLayoutEffect, useState } from "../../shared/util/react.js";

const CUT_INSP_KEY = 'filmSuite.cut.inspectorWidth'
const CUT_MEDIA_KEY = 'filmSuite.cut.mediaWidth'
const CUT_INSP_DEFAULT = 272
const CUT_MEDIA_DEFAULT = 256
// { cut: the Cut module's width, insp: the docked inspector's width (0 = not docked), media: the docked column's width (0 = none) }
const $cutPanes = atom({ cut: 0, insp: 0, media: 0 })
const publish = patch => { const cur = $cutPanes.get(); if (Object.keys(patch).some(k => cur[k] !== patch[k])) $cutPanes.set({ ...cur, ...patch }) }

/** The Cut inspector's width: the row is the Cut module plus the docked Media column beside it. */
function useCutInspectorPane(cutW, docked, media) {
  const panes = usePaneWidths({ fwW: cutW + media, keys: { insp: CUT_INSP_KEY, dock: CUT_MEDIA_KEY }, defaults: () => ({ insp: CUT_INSP_DEFAULT, dock: CUT_MEDIA_DEFAULT }), fixed: media, inspOpen: docked, dockOpen: false })
  return { ...panes, width: docked && cutW ? panes.inspCss : CUT_INSP_DEFAULT }
}

/** The Media column's width on Cut: the row is the column plus the Cut module; the docked inspector is fixed. */
function useCutMediaPane(on, rowW, cuts) {
  const panes = usePaneWidths({ fwW: on ? rowW : 0, keys: { insp: CUT_INSP_KEY, dock: CUT_MEDIA_KEY }, defaults: () => ({ insp: CUT_INSP_DEFAULT, dock: CUT_MEDIA_DEFAULT }), fixed: cuts.insp, inspOpen: false, dockOpen: true })
  return { ...panes, width: on && rowW ? panes.dockCss : CUT_MEDIA_DEFAULT }
}

/** The width of the page row a docked column sits in (0 while off). */
function useRowWidth(ref, on) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const node = on && ref.current ? ref.current.closest('.fsp-row') : null
    if (!node) { setW(0); return undefined }
    const read = () => setW(node.clientWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [on])
  return w
}

// w32-fix5 GEM-203 (DESIGN.md Shared components 5; model: Cut's media-col-split): the Media column resizes on EVERY page
// with the column (Image, Video, Audio), its width remembered per page. The row is the column, the page's work and its
// right panel (measured: `fixed`); the work keeps >= 40 % of the row like Cut's.
const mediaKeyOf = page => (page === 'timeline' ? CUT_MEDIA_KEY : `filmSuite.${page}.mediaWidth`)
function useSideMediaPane(page, on, rowW, fixed) {
  const key = mediaKeyOf(page)
  const limits = FW_PANE_LIMITS
  const [sizes, setSizes] = useState({})
  const stored = Object.prototype.hasOwnProperty.call(sizes, key) ? sizes[key] : fwStoredWidth(key, limits.dock)
  const shown = stored || CUT_MEDIA_DEFAULT
  const dockMax = Math.max(limits.dock.min, Math.min(limits.dock.max, Math.floor(rowW * (1 - FW_CANVAS_MIN_SHARE)) - fixed))
  const dockCss = Math.min(shown, dockMax)
  const sizePane = (pane, value) => {
    if (pane !== 'dock') return
    const next = value === null ? null : Math.round(Math.max(limits.dock.min, Math.min(dockMax, value)))
    setSizes(cur => ({ ...cur, [key]: next })); storageSet(key, next)
  }
  return { narrow: false, limits, inspCss: 0, inspMax: 0, dockCss, dockMax, sizePane, width: on && rowW ? dockCss : CUT_MEDIA_DEFAULT }
}

/** The row's width and the page's right panel width (0 while off).
 * Owner run 137 (flicker): the panel width is the page's NOMINAL one, never measured. Measured, it fed back: a wider
 * column pushed Image under its 900 px container query, the panel dropped under the picture (full width), the column
 * shrank, the panel came back to the right, the column grew - the page flickered without end. The row's width does not
 * depend on the column, so a column sized from it settles in one pass. */
const SIDE_PANEL_W = { image: 256, shoot: 320, music: 256 }
function useRowAndPanel(ref, on, page) {
  const rowW = useRowWidth(ref, on)
  return [rowW, on && rowW ? (SIDE_PANEL_W[page] || 256) : 0]
}

// Lane w14-cut item 4 (GEM-003): the empty cut's "Add takes…" opens the Media column IN Cut. The column model
// publishes whether it is shown on Cut and takes the request (n) to show it.
const $cutColumn = atom({ shown: false })
const $cutColumnRequest = atom(0)

export { $cutColumn, $cutColumnRequest, $cutPanes, useRowWidth, CUT_INSP_DEFAULT, CUT_INSP_KEY, CUT_MEDIA_DEFAULT, CUT_MEDIA_KEY, publish as publishCutPanes, useCutInspectorPane, useCutMediaPane, useRowAndPanel, useSideMediaPane }
