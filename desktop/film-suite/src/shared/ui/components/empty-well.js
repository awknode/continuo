// The empty area (DESIGN.md Shared components 11, approved Q6 A; lane w33-design GEM-201 slice B).
// One quiet well for every empty place: a faint icon (--fw-t3) and exactly one button naming the next step
// ("Import…"), no title, no sentence. A place whose next step is elsewhere on the page passes no action and shows the
// icon only (still no sentence). Nearest earlier model: Deliver's empty render queue.
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../icons.js";
import { FwButton } from "../primitives/slider.js";

/** { icon, action: { label, title, run, testid } | null, testid, className, as } */
export function EmptyWell({ icon = 'image', action = null, testid, className = '', as = 'div', ...rest }) {
  return jsxs(as, { ...rest, className: 'fw-empty' + (className ? ' ' + className : ''), 'data-testid': testid, 'data-empty': 'true', children: [
    jsx(FwIcon, { name: icon, className: 'fw-empty-ic' }, 'i'),
    // w35-ui item 7: the label is the button's children; it went as jsx's 3rd argument (the key), so every well's button was blank.
    action ? jsx(FwButton, { variant: 'secondary', 'data-testid': action.testid, title: action.title || action.label, onClick: action.run, children: action.label }, 'a') : null
  ] })
}

export const EMPTY_WELL_CSS = `
.fw-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:calc(4 * var(--fw-ctl-h-sm,1.5rem));padding:16px 8px;margin:0;list-style:none;color:var(--fw-t3)}
.fw-empty>.fw-empty-ic{width:var(--fw-ctl-h-sm,1.5rem);height:var(--fw-ctl-h-sm,1.5rem);color:var(--fw-t3);opacity:.7}
/* w33-design GEM-201 point 12 (DESIGN.md Controls "Disabled"): every disabled suite control drops to 40 % in place, one rule. */
.fw-tlbtn:disabled,.fw-tlbtn[aria-disabled=true],.fsh-pbtn:disabled,.fsh-star:disabled,.fw-select:disabled,.fw-select[aria-disabled=true],.fw-input:disabled,.fw-input[aria-disabled=true],.fw-seg button:disabled,.fw-seg button[aria-disabled=true],.fsb-project:disabled,.fsh-scrub:disabled,.fsh-scrub[aria-disabled=true],.fsh-pbtn[aria-disabled=true],.fsh-star[aria-disabled=true]{opacity:.4!important}
`
