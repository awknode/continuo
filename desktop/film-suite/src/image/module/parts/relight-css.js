// Relight stage 1b: the light list (Photoshop Relight's lights: eye, swatch, name, remove) and the
// sphere's dots per light. Appended to the Image module's style concatenation.
export const RELIGHT_CSS = `
.fw-light-lights{display:flex;flex-direction:column;gap:4px}
.fw-light-lights .fw-pctl>.fw-btn{width:24px;height:24px;min-width:24px;padding:0}
.fw-light-list{display:flex;flex-direction:column;gap:2px;margin-left:76px}
.fw-light-item{display:grid;grid-template-columns:24px minmax(0,1fr) 24px;align-items:center;min-height:28px;border-radius:var(--fw-r1);border:1px solid transparent}
.fw-light-item.is-sel{background:var(--fw-sel-bg);border-color:var(--fw-line-2)}
.fw-light-item>.fw-btn{width:24px;height:24px;min-width:0;padding:0}
.fw-light-pick{display:flex;align-items:center;gap:8px;min-width:0;height:26px;padding:0 4px;border:0;background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer;border-radius:var(--fw-r1)}
.fw-light-item.is-sel .fw-light-pick{color:var(--fw-t1);font-weight:600}
.fw-light-item.is-off .fw-light-pick{color:var(--fw-t3)}
.fw-light-sw{flex:none;width:14px;height:14px;border-radius:2px;box-shadow:0 0 0 1px var(--fw-line-2)}
.fw-light-item.is-off .fw-light-sw{opacity:.35}
.fw-light-name{white-space:nowrap}
.fw-light-side{margin-left:auto;color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-light-pad-dot.is-other{width:8px;height:8px;margin:-4px 0 0 -4px;background:var(--fw-light,var(--fw-t3));opacity:.85}
.fw-light-pad-dot.is-other.is-behind{background:transparent;box-shadow:inset 0 0 0 2px var(--fw-light,var(--fw-t3)),0 0 0 2px var(--fw-s0)}
.fw-light-pad-dot.is-off{opacity:.3}
.fw-light-swatch.fw-btn{flex:1 1 auto;min-width:0;height:28px;padding:0 8px;display:inline-flex;align-items:center;justify-content:flex-start;gap:8px;font-variant-numeric:tabular-nums}
.fw-light-swatch .fw-light-sw{width:16px;height:16px}
.fw-light-swatch>.fw-btn-t{display:flex;flex:1 1 auto;min-width:0;align-items:center;gap:8px}
.fw-light-swatch-text{color:var(--fw-t1);white-space:nowrap}
.fw-light-swatch-more{margin-left:auto;color:var(--fw-t3)}
.fw-light-swatch[aria-expanded=true]{box-shadow:0 0 0 1px var(--fw-pick)}
.fw-light-picker{display:flex;flex-direction:column;gap:6px;padding:4px 0}
.fw-light-picker .fw-prow>.fw-pctl,.fw-light-colorrow>.fw-pctl{padding-right:30px}
.fw-light-sv{position:relative;flex:1 1 auto;height:96px;border-radius:var(--fw-r1);box-shadow:0 0 0 1px var(--fw-line-2);cursor:crosshair;touch-action:none}
.fw-light-sv-dot{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;box-shadow:0 0 0 2px #fff,0 0 0 3px rgb(0 0 0 / .6);pointer-events:none}
.fw-light-picker .fw-pctl>.fw-num{flex:1 1 0;width:auto;margin-left:0}
.fw-light-picker .fw-pctl>.fw-input{flex:1 1 auto;min-width:0;height:28px;text-align:left;font-variant-numeric:tabular-nums}
`
