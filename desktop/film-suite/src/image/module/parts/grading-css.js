// Grading (Adjust > Grading): the 3-Way view and the wheel sizes. Appended to the Image module's
// styles after the workstation rules, so these selectors override the single-wheel defaults.
export const GRADING_CSS = `
/* Light > Auto ("Tone  Auto"): the button ends where the slider tracks end (the reset column follows). */
.fw-autorow{display:grid;grid-template-columns:minmax(0,1fr) auto 22px;align-items:center;column-gap:2px;min-width:0}
.fw-autorow>.fw-dev-auto{min-width:56px}
.fw-grade>.fw-dev-wheel{width:min(100%,280px)}
/* Region and view tabs share the spare width evenly (flex); a small own padding keeps the names of
   the Color Mixer views inside a 220 px panel, so its rows stay on the panel's gutter. */
.fw .fw-seg.fw-grade-tabs>button{padding:0 2px}
.fw-grade.is-3way{row-gap:8px}
.fw-grade-dot{display:block;width:12px;height:12px;border-radius:50%;border:1px solid #c4c4ca;box-sizing:border-box}
.fw-grade-dot.is-shadows{background:#000}
.fw-grade-dot.is-midtones{background:#8c8c92}
.fw-grade-dot.is-highlights{background:#ececf0}
.fw-grade-dot.is-global{background:linear-gradient(90deg,#0c0c0e 50%,#ececf0 50%)}
.fw .fw-seg.fw-grade-tabs button[data-changed=false]:not([aria-pressed=true])>.fw-grade-dot{opacity:.55}
.fw-grade3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:16px;justify-self:stretch;min-width:0}
.fw-grade3-col{display:flex;flex-direction:column;align-items:stretch;gap:4px;min-width:0}
.fw-grade3-head{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;column-gap:2px;height:24px;min-width:0}
.fw-grade3-head>.fw-btn{grid-column:3;justify-self:start}
.fw-grade3-head>.fw-lbl{grid-column:2;min-width:0;overflow:hidden;text-overflow:ellipsis;line-height:18px;color:var(--fw-t3);cursor:default}
.fw-grade3-col.is-changed .fw-grade3-head>.fw-lbl{color:var(--fw-t1)}
.fw-grade3-head>.fw-btn{flex:none;width:22px;height:24px;min-width:0;padding:0;color:color-mix(in srgb,#f4f4f6 42%,transparent)}
.fw-grade3-head>.fw-btn:hover{color:var(--fw-t1)}
.fw-grade3-head>.fw-btn>.fw-ic{width:12px;height:12px}
.fw-grade3-head>.fw-btn.is-off{visibility:hidden}
.fw-grade3-col>.fw-dev-wheel{width:100%;margin-bottom:4px}
.fw-grade3-lum{display:flex;align-items:center;height:24px;min-width:0}
.fw-grade3-col>.fw-num{align-self:center;width:56px;height:22px;border-color:transparent;background:transparent;box-shadow:none}
.fw-grade3-col>.fw-num input{text-align:center;padding:0 2px}
.fw-grade3-col>.fw-num:hover,.fw-grade3-col>.fw-num:focus-within{border-color:var(--fw-line-2);background:var(--fw-s0)}
`
