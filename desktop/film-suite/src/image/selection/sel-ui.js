// Selection UI (lane selection, B-10 / B-18 / B-29): the defaults a double-click on a label restores,
// the label that does it, and the selection's own CSS (appended to the module's style concatenation).
import { jsx } from "react/jsx-runtime";

// The tool options as they start (use-image-selection.js reads the stored ones over these).
const SEL_OPTS_DEFAULT = { mode: 'new', shape: 'rect', lasso: 'free', size: 40, hardness: 100, opacity: 100, objKind: 'object', tolerance: 32, contiguous: true, antialias: true, attach: true }
const SEL_XF_DEFAULT = { sx: 1, sy: 1, rot: 0 }

/** A setting's label: double-click resets the setting (like every develop row). */
function selLbl(label, onReset, testid, className) {
  return jsx('span', { className: className ? 'fw-lbl ' + className : 'fw-lbl', 'data-testid': testid, title: `${label} · double-click resets`, onDoubleClick: onReset, children: label }, 'l')
}

// B-10: colour swatches are 24 x 24 like every control; B-18: the dialog's buttons never shrink.
const SEL_CSS = `
.fw .fw-sel-swatches .fw-swatch{width:24px;height:24px}
.fw .fw-sel-dlg .fw-dlg-f > .fw-btn{flex:none}
.fw .fw-sel-dlg .fw-dlg-f > .fw-grow{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw .fw-sel-dlg .fw-dlg-row > .fw-lbl,.fw .fw-topts .fw-topt > .fw-lbl[data-testid]{cursor:default}
`

export { SEL_CSS, SEL_OPTS_DEFAULT, SEL_XF_DEFAULT, selLbl };
