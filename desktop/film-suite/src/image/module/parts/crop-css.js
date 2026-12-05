// Edit > Crop panel: the W x H fields, the Angle row (develop row anatomy) and the tool row (Straighten, quarter turns, flips).
export const CROP_CSS = `
.fw-crop-angle{margin-top:2px}
.fw-crop-tools{display:flex;align-items:center;gap:4px;min-width:0}
.fw-crop-tools>.fw-btn.fw-btn-icon{width:28px;height:28px;min-width:0;padding:0}
.fw-crop-tools>.fw-btn[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.fw-crop-gap{flex:none;width:2px}
.fw-prow .fw-pctl.fw-crop-wh{gap:4px}
.fw-prow .fw-pctl.fw-crop-wh>.fw-num{flex:1 1 0;width:auto;min-width:0;margin-left:0}
.fw-crop-wh>.fw-wh-x:last-child{min-width:14px}
`
