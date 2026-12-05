// Targeted adjustment (use-image-tat.js, curve-editor.js, the Color Mixer All view): the header
// button, the input marker on the curve graph and the All view's property headings.
export const TAT_CSS = `
.fw-dev-sec .fw-sec-hw:has(.fw-dev-sec-tat) .fw-sec-gap{width:90px}
.fw .fw-sec-act>.fw-btn.fw-dev-sec-tat{background:transparent;border-color:transparent;color:var(--fw-t3)}
.fw .fw-sec-act>.fw-btn.fw-dev-sec-tat:hover{color:var(--fw-t1)}
.fw .fw-sec-act>.fw-btn.fw-dev-sec-tat[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.fw-curve-tat-line{stroke:var(--fw-accent);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke}
.fw-curve-tat-dot{fill:var(--fw-accent);stroke:#fff;stroke-width:1.5;vector-effect:non-scaling-stroke}
`
// Color Mixer: the rows box adds no layout; a band the hovered pixel feeds shows an accent bar at
// the row's left edge, as opaque as the band's weight.
export const TAT_MIX_CSS = `
.fw-mix-rows{display:contents}
.fw-devrow[data-tat]::after{content:'';position:absolute;left:-8px;top:2px;bottom:2px;width:3px;border-radius:1px;background:var(--fw-accent);opacity:var(--tat-w,1)}
`
// Color Mixer All: a property heading above each group of eight rows (13 px, like a label, semibold).
export const MIX_ALL_CSS = `
.fw-mix-head{font-size:var(--fw-fs,.75rem);line-height:24px;font-weight:600;color:var(--fw-t3);cursor:default;user-select:none}
.fw-mix-head:not(:first-child){margin-top:6px;padding-top:6px;border-top:1px solid var(--fw-line)}
`
