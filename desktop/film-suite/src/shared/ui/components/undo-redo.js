// The page bar's Undo / Redo pair (DESIGN.md Shared components 2, approved Q8 A; lane w33-design GEM-201 slice A).
// Model: Image's doc head (image-doc-head.js, fw-undo / fw-redo): two square ghost icons directly after the document
// name, on every page with a document. One component, so every page shows the same pair in the same place; a page
// passes what its own history can do. A disabled side keeps its place and says why in its tooltip ("Undo · Nothing
// to undo", DESIGN.md Controls "Disabled").
import { jsx, jsxs } from "react/jsx-runtime";
import { FwButton } from "../primitives/slider.js";
import { IS_MAC } from "../../util/constants.js";

const UNDO_KEY = IS_MAC ? '⌘Z' : 'Ctrl+Z'
const REDO_KEY = IS_MAC ? '⇧⌘Z' : 'Ctrl+Shift+Z'

/** { undo: { can, what, run, testid }, redo: { can, what, run, testid } }; `what` names the step ("Bar 1 at 0:02.0"). */
export function UndoRedoPair({ undo = {}, redo = {}, className = '', testid }) {
  const tip = (word, side, key) => side.can ? `${word}${side.what ? ' ' + side.what : ''} (${key})` : `${word} (${key}) · Nothing to ${word.toLowerCase()}`
  return jsxs('span', { className: 'fw-undoredo' + (className ? ' ' + className : ''), role: 'group', 'aria-label': 'History', 'data-testid': testid, children: [
    jsx(FwButton, { variant: 'ghost', icon: 'undo', className: 'fw-btn-icon', 'aria-label': 'Undo', 'data-testid': undo.testid || 'fw-undo', title: undo.title || tip('Undo', undo, UNDO_KEY), 'aria-disabled': undo.can ? undefined : 'true', onClick: () => { if (undo.can && undo.run) undo.run() } }, 'u'),
    jsx(FwButton, { variant: 'ghost', icon: 'redo', className: 'fw-btn-icon', 'aria-label': 'Redo', 'data-testid': redo.testid || 'fw-redo', title: redo.title || tip('Redo', redo, REDO_KEY), 'aria-disabled': redo.can ? undefined : 'true', onClick: () => { if (redo.can && redo.run) redo.run() } }, 'r')
  ] })
}

export const UNDO_REDO_CSS = `
.fw-undoredo{display:inline-flex;align-items:center;gap:2px;flex:none}
.fw-undoredo .fw-btn{width:var(--fw-ctl-h,1.75rem);min-width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem);padding:0}
`
