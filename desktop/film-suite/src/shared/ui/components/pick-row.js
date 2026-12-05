// One inspector row for an applied item (WP8 B2/B5): drag handle, on/off,
// square preview, name (and an optional second line), remove. Style rows and
// LoRA rows use it, so both lists have the same metrics; extra controls (a
// LoRA's strength) go below the top line, aligned with the preview column
// (handle 16 + gap 6 + checkbox 14 + gap 6 = 42 px).
import { FwButton } from "../primitives/slider.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

// ids: test ids { row, on, name, remove }.
function FwPickRow({ handle, on, onToggle, toggleLabel, pic, name, nameTitle, sub, onRemove, removeLabel, ids = {}, rowProps, children, className }) {
  return jsxs('div', { ...rowProps, className: cn('fw-pick', !on && 'is-off', className), 'data-testid': ids.row, 'data-on': on ? 'true' : 'false', children: [
    jsxs('div', { className: 'fw-pick-top', children: [
      handle || jsx('span', { className: 'fw-pick-hgap', 'aria-hidden': 'true' }, 'h'),
      jsx('input', { type: 'checkbox', className: 'fw-cb', checked: on, 'aria-label': toggleLabel, 'data-testid': ids.on, title: on ? 'On' : 'Off: not sent', onChange: onToggle }, 'cb'),
      jsx('div', { className: 'fw-pick-pic', children: pic }, 'p'),
      jsxs('div', { className: 'fw-pick-n', children: [
        jsx('span', { className: 'fw-pick-name', 'data-testid': ids.name, title: nameTitle || name, children: name }, 'n'),
        sub ? jsx('span', { className: 'fw-pick-sub', children: sub }, 's') : null
      ] }, 'n'),
      jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-pick-x', 'aria-label': removeLabel, title: 'Remove', 'data-testid': ids.remove, onClick: onRemove }, 'x')
    ] }, 'top'),
    children ? jsx('div', { className: 'fw-pick-more', children }, 'more') : null
  ] })
}

const FW_PICK_CSS = `
.fw-pick{display:grid;gap:6px;min-width:0;padding:6px 6px 6px 2px;border:1px solid var(--fw-line);border-radius:2px;background:var(--fw-s1)}
.fw-pick-top{display:flex;align-items:center;gap:6px;min-width:0}
.fw-pick-hgap{flex:none;width:16px}
.fw-pick-pic{flex:none;width:36px;height:36px;overflow:hidden;border-radius:0;background:var(--fw-s3)}
.fw-pick-pic .stb-img{width:36px;height:36px;border-radius:0}
.fw-pick-pic img{display:block;width:100%;height:100%;object-fit:cover}
.fw-pick-n{flex:1 1 auto;display:flex;flex-direction:column;min-width:0}
.fw-pick-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:18px}
.fw-pick-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:17px}
.fw-pick-x{flex:none;width:28px;height:28px;padding:0}
.fw-pick-more{display:grid;gap:6px;min-width:0;padding-left:42px}
.fw-pick.is-off .fw-pick-pic,.fw-pick.is-off .fw-pick-n,.fw-pick.is-off .fw-pick-more{opacity:.5}
`

export { FW_PICK_CSS, FwPickRow };
