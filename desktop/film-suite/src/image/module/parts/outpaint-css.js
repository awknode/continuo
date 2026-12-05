// Edit > Crop > Outpaint (lane composite, audit A-06): the picked variant on the stage at its full
// canvas with a bar for previous / next / Discard / Accept, and variant thumbnails >= 96 px.
export const OUTPAINT_CSS = `
.fw .fw-op-stage{position:absolute;inset:0;z-index:3;display:flex;align-items:center;justify-content:center;padding:16px 16px 88px;background:var(--fw-stage);outline:none}
.fw .fw-op-stage-pic{display:block;flex:none;width:min(calc(100cqw - 32px),calc((100cqh - 104px) * var(--fw-op-ar,1)));height:auto;border-radius:0;box-shadow:0 0 0 1px var(--fw-line)}
.fw .fw-op-stage-bar{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;height:40px;padding:0 8px;border-radius:var(--fw-r1);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);white-space:nowrap}
.fw .fw-op-stage-bar .fw-btn{height:var(--fw-ctl-h);min-width:var(--fw-ctl-h)}
.fw .fw-op-result .fw-gen-variants{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.fw .fw-op-result .fw-op-vthumb{width:100%;height:auto;min-height:96px;aspect-ratio:var(--fw-op-ar,1);padding:0}
.fw .fw-op-result .fw-op-vthumb img{width:100%;height:100%;object-fit:cover}
.fw .fw-op-result .fw-op-vthumb[aria-pressed=true]{box-shadow:0 0 0 2px var(--fw-s0),0 0 0 4px var(--fw-pick)}
.fw .fw-op-result .fw-btnrow .fw-op-accept{width:auto}
`
