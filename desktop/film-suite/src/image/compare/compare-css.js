// Compare (two-up / wipe) and Survey (N-up) on the Image canvas.
// Pictures have square corners; controls 2-4 px; text 13 px.
const COMPARE_CSS = `
.fcmp{position:absolute;inset:0;outline:none;overflow:hidden;background:var(--fw-stage);touch-action:none}
.fcmp-pane{position:absolute;top:0;overflow:hidden;cursor:grab;background:var(--fw-stage)}
.fcmp.is-zoomed .fcmp-pane:active{cursor:grabbing}
.fcmp.is-side .fcmp-pane.is-active::after{content:'';position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 1px var(--fw-line-2)}
.fcmp-pic{position:absolute;margin:0;border:0;border-radius:0;box-shadow:0 0 0 1px var(--fw-line);background:#0a0a0b;overflow:visible}
.fcmp-pic img{display:block;width:100%;height:100%;object-fit:fill;border-radius:0;pointer-events:none;user-select:none}
.fcmp-pic.is-px img{image-rendering:pixelated}
.fcmp-empty{position:absolute;inset:0;display:grid;place-items:center;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fcmp-wipe-b{position:absolute;inset:0;pointer-events:none}
.fcmp-wipe-line{position:absolute;top:0;bottom:0;width:0;z-index:2}
.fcmp-wipe-line::before{content:'';position:absolute;top:0;bottom:0;left:-1px;width:2px;background:var(--fw-pick);box-shadow:0 0 0 1px rgb(8 8 10 / .55);pointer-events:none}
.fcmp-wipe-h{position:absolute;top:50%;left:-14px;width:28px;height:28px;margin-top:-14px;display:grid;place-items:center;border-radius:4px;background:var(--fw-s2);color:var(--fw-t1);box-shadow:0 0 0 1px var(--fw-line-2),0 2px 6px rgb(0 0 0 / .4);cursor:ew-resize;outline:none;touch-action:none}
.fcmp-wipe-h:focus-visible{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.fcmp-wipe-h svg{width:14px;height:14px}
.fcmp-label{position:absolute;left:8px;top:8px;z-index:3;max-width:calc(100% - 16px);box-sizing:border-box;padding:2px 8px;border-radius:3px;background:rgb(8 8 10 / .78);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.fcmp-label.is-right{left:auto;right:8px}
.fcmp-label b{font-weight:600}
.fcmp.is-slider .fcmp-label{max-width:calc(50% - 24px)}
.fw .fw-seg.fcmp-mode button{flex:none;width:auto;padding:0 10px}
.fcmp-zoom{min-width:44px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);text-align:right}
.fsv{position:absolute;inset:0;display:grid;gap:${8}px;justify-content:center;align-content:center;padding:12px;outline:none}
.fsv-cell{position:relative;overflow:hidden;border-radius:0;background:var(--fw-s1);outline:none;cursor:default}
.fsv-cell::after{content:'';position:absolute;inset:0;z-index:2;pointer-events:none;box-shadow:inset 0 0 0 1px var(--fw-line)}
.fsv-cell.is-active::after{box-shadow:inset 0 0 0 2px var(--fw-pick),inset 0 0 0 3px rgb(8 8 10 / .7)}
.fsv-cell img{display:block;width:100%;height:100%;object-fit:contain;border-radius:0;user-select:none}
.fsv-wait{position:absolute;inset:0;display:grid;place-items:center;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fsv-n{position:absolute;left:6px;top:6px;z-index:1;min-width:20px;height:20px;box-sizing:border-box;padding:0 5px;border-radius:3px;background:rgb(8 8 10 / .78);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);font-weight:600;line-height:20px;text-align:center}
.fsv-label{position:absolute;left:32px;top:6px;z-index:1;max-width:calc(100% - 64px);box-sizing:border-box;padding:0 6px;border-radius:3px;background:rgb(8 8 10 / .78);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsv-acts{position:absolute;right:6px;bottom:6px;z-index:3;display:flex;gap:4px;opacity:0;visibility:hidden;transition:opacity .12s,visibility 0s .12s}
.fsv-cell:hover .fsv-acts,.fsv-cell.is-active .fsv-acts,.fsv-cell:focus-within .fsv-acts{opacity:1;visibility:visible;transition:opacity .12s}
.fsv-acts .fw-btn{background:rgb(8 8 10 / .78)}
`

export { COMPARE_CSS };
