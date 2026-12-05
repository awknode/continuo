// Lane w15-scr item 4 (GEM-087, owner decision D-1 Tafel 3): the Script page's two side panels (the scene list on the
// left, the inspector on the right) resize with the shared pane frame exactly as Image and Cut do
// (shared/ui/components/panes.js: usePaneWidths + PaneSplitters, the same limits, handle and remembered widths;
// in-product reference image/module/film-suite-image-module.js usePaneWidths / PaneSplitters, timeline-panes.js).
// The sheet keeps >= 40 % of the page (the shared rule) and never less than the paper's own width (decision 15:
// 60ch + paper margins + desk padding + a scrollbar = ~501 px), passed to the shared frame as its fixed part.
import { FW_CSS } from "../../shared/ui/theme.js";
import { FW_CANVAS_MIN_SHARE, PaneSplitters, useFrameWidth, usePaneWidths } from "../../shared/ui/components/panes.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";

const SCRIPT_INSP_KEY = 'filmSuite.script.inspectorWidth'
const SCRIPT_DOCK_KEY = 'filmSuite.script.dockWidth'
const SCRIPT_INSP_DEFAULT = 260
const SCRIPT_DOCK_DEFAULT = 240
const SHEET_MIN = 501
// Three columns from 1040 px (decision 15); below, the inspector is a drawer; <= 900 px both are.
const THREE_COLUMNS = 1040

/** The shared handle's own rules (the Script page does not load FW_CSS; the block is used, never restyled). */
const SPLIT_CSS = FW_CSS.split('\n').filter(line => line.startsWith('.fw-split')).join('\n')
const SCRIPT_PANES_CSS = SPLIT_CSS + `
.fss2-write>.fw-split[data-side=left]{left:var(--fss2-dock-w)}
.fss2-write>.fw-split[data-side=right]{left:calc(100% - var(--fss2-insp-w))}
.fss2-write>.fw-split{top:var(--fw-bar-h)}
.fss2-write.is-focus>.fw-split{display:none}
`

/** Widths, the grid style and the two handles for the Script page's root (rootRef = .fss2-write). */
function useScriptPanes(rootRef, focus, shown = true) {
  const fwW = useFrameWidth(rootRef)
  const three = fwW >= THREE_COLUMNS
  const inspOpen = three && !focus && shown, dockOpen = fwW > 900 && !focus
  const fixed = Math.max(0, SHEET_MIN - Math.floor(fwW * FW_CANVAS_MIN_SHARE))
  const panes = usePaneWidths({ fwW, keys: { insp: SCRIPT_INSP_KEY, dock: SCRIPT_DOCK_KEY }, defaults: () => ({ insp: SCRIPT_INSP_DEFAULT, dock: SCRIPT_DOCK_DEFAULT }), fixed, inspOpen, dockOpen })
  const style = fwW && dockOpen ? { '--fss2-dock-w': panes.dockCss + 'px', ...(inspOpen ? { '--fss2-insp-w': panes.inspCss + 'px' } : {}) } : undefined
  const splitters = PaneSplitters({ panes, fwW, inspOpen, dockOpen, flip: true, inspLabel: 'Inspector width', dockLabel: 'Scenes width', testids: ['script-split-insp', 'script-split-scenes'] })
  return { style, splitters, panes, three }
}

// w17-pgem (SCR-075, DESIGN.md §2 Inspector 1; reference Image's controlsOpen / FIM_CONTROLS_OPEN_KEY and Ctrl+[): the
// inspector hides at every width. From 1040 px the column (kept per profile; the sheet takes its room, the bar's
// panel-r icon brings it back); below 1040 px the drawer (panel 'scene') as before. `live.inspector` is what Hermes reads.
const SCRIPT_INSP_OPEN_KEY = 'filmSuite.script.inspectorOpen'
function useScriptInspector(rootRef, focus, panel, setPanel, live, liveChanged) {
  const [inspOpen, setOpen] = useState(() => storageGet(SCRIPT_INSP_OPEN_KEY, true) !== false)
  const sidePanes = useScriptPanes(rootRef, focus, inspOpen)
  const inspShown = sidePanes.three ? inspOpen : panel === 'scene'
  const setInspector = on => { if (sidePanes.three) { setOpen(on); storageSet(SCRIPT_INSP_OPEN_KEY, on) } else setPanel(on ? 'scene' : null) }
  live.setInspector = setInspector
  useEffect(() => { live.inspector = inspShown; liveChanged() }, [inspShown])
  return { sidePanes, inspOpen, inspShown, setInspector }
}

export { SCRIPT_DOCK_DEFAULT, useScriptInspector, SCRIPT_DOCK_KEY, SCRIPT_INSP_DEFAULT, SCRIPT_INSP_KEY, SCRIPT_PANES_CSS, useScriptPanes }
