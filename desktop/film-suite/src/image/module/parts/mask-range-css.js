// Edit > Masks > Range: the range bar (the tones as a gradient, two handles, the band outside
// veiled with Smoothness as its soft edge). Handles hit within 12 px either side (24 px).
export const MASK_RANGE_CSS = `
.fw-devrow.fw-mask-rangerow{row-gap:4px;padding-bottom:4px}
.fw-mask-range-val{grid-area:n;justify-self:end;padding-right:6px;color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:22px;white-space:nowrap}
.fw-mask-range{grid-area:s;position:relative;height:18px;border-radius:2px;box-shadow:0 0 0 1px var(--fw-line-2);cursor:ew-resize;touch-action:none;margin:0}
.fw-mask-range-veil{position:absolute;top:0;bottom:0;background:rgba(18,18,20,.74);pointer-events:none}
.fw-mask-range-veil.is-soft-l{background:linear-gradient(90deg,rgba(18,18,20,.74),rgba(18,18,20,0))}
.fw-mask-range-veil.is-soft-r{background:linear-gradient(90deg,rgba(18,18,20,0),rgba(18,18,20,.74))}
.fw-mask-range-band{position:absolute;top:0;bottom:0;box-shadow:inset 0 0 0 1px var(--fw-accent);pointer-events:none}
.fw-mask-rangepick>.fw-grow{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw-mask-rangepick>.fw-btn{flex:none}
.fw-mask-range-h{position:absolute;top:-4px;bottom:-4px;width:4px;margin-left:-2px;border-radius:1px;background:#f4f4f6;box-shadow:0 0 0 1px rgba(0,0,0,.75);pointer-events:none}
`
