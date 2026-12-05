// Image Box (E19): boxes on the picture, the option bar, the Box inspector. Theme tokens only;
// pictures square, controls 2-4 px, no pills; the accent marks the selected box and the one action.
export const BOX_CSS = `
.fw{--fw-box-n:16px;--fw-box-h:8px;--fw-box-lh:20px;--fw-box-ta:64px;--fw-box-chip-lh:18px;--fw-box-desc:48px;--fw-box-sel:var(--fw-bar-h,36px)}
.fw-box-layer{position:absolute;inset:0;z-index:6;cursor:crosshair;touch-action:none}
.fw-box-layer.is-hidden .fw-box{display:none}
.fw-box{position:absolute;box-sizing:border-box;border:1px solid color-mix(in srgb,var(--fw-pic-hi,#fff) 85%,transparent);outline:1px solid color-mix(in srgb,var(--fw-pic-lo,#000) 55%,transparent);outline-offset:0;pointer-events:none}
.fw-box.is-sel{border:2px solid var(--fw-accent);outline:1px solid color-mix(in srgb,var(--fw-pic-lo,#000) 45%,transparent)}
.fw-box.is-target{border-style:dashed}
.fw-box.is-keep{border-color:color-mix(in srgb,var(--fw-ok) 85%,var(--fw-pic-hi,#fff))}
.fw-box.is-drawing{border:1px dashed var(--fw-accent)}
.fw-box-n{position:absolute;left:-1px;bottom:100%;margin-bottom:2px;min-width:16px;height:var(--fw-box-n);padding:0 4px;border-radius:var(--fw-r0);background:var(--fw-s1);color:var(--fw-t1);font-size:var(--fw-fs-meta,.6875rem);font-weight:600;line-height:var(--fw-lh,1rem);text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 1px var(--fw-line-2)}
.fw-box.is-sel .fw-box-n{background:var(--fw-accent);color:var(--fw-on-accent);box-shadow:none}
.fw-box-h{position:absolute;width:8px;height:var(--fw-box-h);margin:-4px 0 0 -4px;background:var(--fw-s0);border:1px solid var(--fw-accent);pointer-events:auto}
.fw-box-h.is-nw{left:0;top:0;cursor:nwse-resize}.fw-box-h.is-n{left:50%;top:0;cursor:ns-resize}.fw-box-h.is-ne{left:100%;top:0;cursor:nesw-resize}
.fw-box-h.is-e{left:100%;top:50%;cursor:ew-resize}.fw-box-h.is-se{left:100%;top:100%;cursor:nwse-resize}.fw-box-h.is-s{left:50%;top:100%;cursor:ns-resize}
.fw-box-h.is-sw{left:0;top:100%;cursor:nesw-resize}.fw-box-h.is-w{left:0;top:50%;cursor:ew-resize}
.fw-topts .fw-box-find{width:140px;flex:0 1 140px;height:var(--fw-ctl-h-sm,1.5rem)}
.fw-box-findnote{max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw-box-findnote.is-err,.fw-faint.is-err{color:var(--fw-err)}
.fw-box-composer{position:relative;min-width:0}
.fw-box-ta,.fw-box-mark{display:block;box-sizing:border-box;width:100%;margin:0;padding:6px 10px;font:inherit;font-size:var(--fw-fs,.75rem);line-height:var(--fw-box-lh);white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;letter-spacing:normal}
.fw .fw-box-ta{position:relative;z-index:0;min-height:var(--fw-box-ta);resize:none;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);overflow-y:auto}
.fw-box-ta:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:-1px}
.fw-box-mark{position:absolute;inset:0;z-index:1;border:1px solid transparent;background:transparent;border-radius:var(--fw-r1);color:transparent;overflow:hidden;pointer-events:none}
.fw-box-composer{background:var(--fw-s0);border-radius:var(--fw-r1)}
.fw-box-chip{position:relative}
.fw-box-chip-slot{color:transparent}
.fw-box-chip-t{position:absolute;z-index:1;left:-2px;right:-2px;top:-1px;bottom:-1px;display:flex;align-items:center;gap:0;overflow:hidden;white-space:nowrap;padding:0 3px;border-radius:var(--fw-r0);background:var(--fw-s2);box-shadow:inset 0 0 0 1px var(--fw-line-2);color:var(--fw-t1);font-size:var(--fw-fs-meta,.6875rem);line-height:var(--fw-box-chip-lh)}
.fw-box-chip-t b{display:inline-block;min-width:13px;margin-right:3px;border-radius:var(--fw-r0);background:var(--fw-s3);color:var(--fw-t1);font-weight:600;text-align:center}
.fw-box-chip.is-sel .fw-box-chip-t b{background:var(--fw-accent);color:var(--fw-on-accent)}
.fw-box-ta::selection{background:color-mix(in srgb,var(--fw-accent) 35%,transparent)}
.fw-box-final{display:grid;gap:6px;min-width:0;padding:8px;border:1px solid var(--fw-line);border-radius:var(--fw-r1);background:var(--fw-s1)}
.fw-box-final-h{display:flex;align-items:center;gap:8px;min-width:0}
.fw-box-final-h>.fw-lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-box-final-h>.fw-btn{flex:none}
.fw-box-final-t{margin:0;font-size:var(--fw-fs,.75rem);line-height:var(--fw-box-chip-lh);color:var(--fw-t1);white-space:pre-wrap;overflow-wrap:anywhere}
.fw-box-final-rows{margin:0;max-height:140px;overflow:auto;font-family:ui-monospace,Consolas,monospace;font-size:var(--fw-fs-meta,.6875rem);line-height:var(--fw-lh,1rem);color:var(--fw-t3);white-space:pre;overflow-wrap:normal}
.fw-box-rows{display:grid;gap:6px;min-width:0}
.fw-box-row{display:grid;grid-template-columns:24px minmax(0,1fr) 24px;grid-template-areas:"n i d" "t t t";gap:4px 6px;align-items:center;min-width:0;padding:4px;border-radius:var(--fw-r1);border:1px solid transparent}
.fw-box-row.is-sel{border-color:var(--fw-line-2);background:var(--fw-s1)}
.fw-box-num{grid-area:n;width:24px;height:var(--fw-ctl-h-sm,1.5rem);padding:0;border:1px solid var(--fw-line-2);border-radius:var(--fw-r0);background:var(--fw-s2);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;cursor:grab;font-variant-numeric:tabular-nums}
.fw-box-row.is-sel .fw-box-num{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.fw-box-num:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fw-box-intentsel{grid-area:i;min-width:0}
.fw-box-intentsel .fw-select{height:var(--fw-ctl-h-sm,1.5rem)}
.fw-box-del{grid-area:d;width:24px;height:var(--fw-ctl-h-sm,1.5rem)}
.fw .fw-box-desc{grid-area:t;display:block;box-sizing:border-box;width:100%;min-width:0;height:var(--fw-box-desc);margin:0;resize:none;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);padding:4px 8px;font:inherit;font-size:var(--fw-fs,.75rem);line-height:var(--fw-box-chip-lh);overflow:hidden}
.fw-box-n-sel{flex:none;width:64px}
/* w16-img item 2: a count select sits beside a footer primary (fw-btn-lg, 36): it takes that height, a control height
   in {24, 28, 30, 36} (DESIGN.md §2), never its own 32, also where the footer row does not stretch it. */
.fw-box-n-sel .fw-select{height:var(--fw-box-sel)}
.fw-box-local{flex:none;white-space:nowrap}
.fw-op-model{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-bottom:1px solid var(--fw-line);min-width:0}
.fw-op-model-top{display:flex;align-items:center;gap:8px;min-width:0}
.fw-op-model-sel{flex:1 1 auto;min-width:0}
.fw-op-model-sel .fw-select{width:100%;font-weight:600}
.fw-op-model-local{flex:none}
.fw-op-model-files{margin:0}
`
