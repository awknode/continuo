// w39-face 4 (GEM-227, maintainer review): ONE Mute / Solo pair for every lane head (Cut's sound tracks, Audio's stems and its inspector rows).
// DESIGN.md "Head column": head buttons 24 px, order M then S; "Shared components": one component per recurring part;
// VISION Never 3: accent only on the one primary action, so pressed = the neutral selection look (SEL), never accent.
// Each page passes its own state, titles, testids and handlers; function and keys are the page's, the look is this one.
import { jsx, jsxs } from "react/jsx-runtime";
import { SEL } from "../../../timeline/view/sel-look.js";

const stop = e => e.stopPropagation()

/** mute / solo: { on, title, label, testid, run, attrs }; renders M then S as two 24 px borderless toggles. */
export function MuteSoloPair({ mute, solo, className = '' }) {
  const btn = (field, side, text) => jsx('button', {
    type: 'button', className: 'fw-ms', 'aria-pressed': Boolean(side.on), 'data-testid': side.testid, 'data-field': field,
    title: side.title, 'aria-label': side.label || side.title, onPointerDown: stop,
    onClick: e => { e.stopPropagation(); if (side.run) side.run() }, ...(side.attrs || {}), children: text
  }, field)
  return jsxs('span', { className: 'fw-ms-pair' + (className ? ' ' + className : ''), role: 'group', 'aria-label': 'Mute and solo', children: [
    btn('mute', mute, 'M'),
    btn('solo', solo, 'S')
  ] })
}

export const MUTE_SOLO_CSS = `
.fw-ms-pair{display:inline-flex;align-items:center;gap:2px;flex:none}
.fw-ms-pair .fw-ms{display:inline-grid;place-items:center;box-sizing:border-box;width:1.5rem;min-width:1.5rem;height:1.5rem;min-height:1.5rem;padding:0;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3,var(--ui-text-secondary));font:inherit;font-size:var(--fw-fs,.75rem)!important;font-weight:700;line-height:1;cursor:pointer}
.fw-ms-pair .fw-ms:hover{color:var(--fw-t1,var(--ui-text-primary));background:var(--fw-s3)}
.fw-ms-pair .fw-ms[aria-pressed=true],.fw-ms-pair .fw-ms[aria-pressed=true]:hover{${SEL}}
.fw-ms-pair .fw-ms:focus-visible{outline:2px solid var(--fw-accent);outline-offset:-2px}
`
