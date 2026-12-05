// The Image bar's document head (w10-image item 4, E19 top row; w15-img item 1, IMG-111, DESIGN.md §2 Bar):
// "<name> · W × H" whenever a picture is on the stage, and Undo / Redo on the Edit history as square ghost icons
// (the same steps as Ctrl+Z / Ctrl+Y and edit_undo / edit_redo). Create has no edit history: both stay disabled,
// in the same place in both workspaces (Photoshop / Lightroom keep the history arrows in the top bar).
import { jsx, jsxs } from "react/jsx-runtime";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { IS_MAC } from "../../shared/util/constants.js";

export function ImageDocHead({ selDoc, stagePicture, name, onUndo, onRedo }) {
  const histAt = selDoc ? selDoc.at : 0, histN = selDoc ? selDoc.hist.length : 0
  const docText = selDoc ? `${name} · ${selDoc.w} × ${selDoc.h}` : stagePicture ? name : ''
  return jsxs('div', { className: 'fw-dochead', 'data-testid': 'fw-doc', children: [
    docText ? jsx('span', { className: 'fw-doc-title', 'data-testid': 'fw-doc-title', title: docText, children: docText }, 't') : null,
    jsx(FwButton, { variant: 'ghost', icon: 'undo', className: 'fw-btn-icon', 'data-testid': 'fw-undo', 'aria-label': 'Undo', title: `Undo (${IS_MAC ? '⌘Z' : 'Ctrl+Z'})`, disabled: !selDoc || histAt <= 0, disabledReason: !selDoc ? 'Undo · No picture open in Edit' : histAt <= 0 ? 'Undo · Nothing to undo' : '', onClick: onUndo }, 'u'),
    jsx(FwButton, { variant: 'ghost', icon: 'redo', className: 'fw-btn-icon', 'data-testid': 'fw-redo', 'aria-label': 'Redo', title: `Redo (${IS_MAC ? '⇧⌘Z' : 'Ctrl+Y'})`, disabled: !selDoc || histAt >= histN - 1, disabledReason: !selDoc ? 'Redo · No picture open in Edit' : histAt >= histN - 1 ? 'Redo · Nothing to redo' : '', onClick: onRedo }, 'r')
  ] }, 'doc')
}
