// The keyframe track (R-12, mockup vorlage/soll/shoot-*.png): toolbar, then the
// ruler in its own row, then the pictures on the track, then the selected
// keyframe's exact frame. Scoped to .fsh-kf and shipped with the editor, so the
// classic view gets the same look. Colours only through --ui-* / --dt-* (both
// themes); positions that must line up with the ruler are set inline in px.
// Sizes are rem: 72 px pictures = 4.5rem, 28 px controls = 1.75rem.
const KF_CSS = `
.fsh-kf{display:flex;flex-direction:column;gap:6px;min-width:0;--kf-line:var(--fw-line-strong);--kf-t1:var(--ui-text-primary);--kf-t2:var(--ui-text-secondary);--kf-acc:var(--dt-primary-solid);--kf-bg:var(--ui-bg-sidebar)}
.fsh-kf-bar{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;row-gap:4px;min-height:1.75rem}
.fsh-kf-title{font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--kf-t1);white-space:nowrap}
.fsh-kf-fps{font-size:var(--fw-fs,.75rem);color:var(--kf-t2);white-space:nowrap;font-variant-numeric:tabular-nums}
.fsh-kf-acts{display:flex;flex-wrap:wrap;gap:2px;margin-left:auto}
.fsh-kf-tl{position:relative;min-width:0;border:1px solid var(--kf-line);border-radius:var(--fw-r1);background:var(--kf-bg);user-select:none}
.fsh-kf-tl.is-over{border-color:var(--kf-acc)}
.fsh-kf-ruler{position:relative;height:1.5rem;border-bottom:1px solid var(--kf-line)}
.fsh-kf-track{position:relative;height:6.25rem}
.fsh-kf-track.is-below{height:7.5rem}
.fsh-kf-rl{position:absolute;top:3px;transform:translateX(-50%);font-size:var(--fw-fs,.75rem);line-height:1rem;white-space:nowrap;color:var(--kf-t2);font-variant-numeric:tabular-nums;pointer-events:none}
.fsh-kf-tk{position:absolute;bottom:0;width:1px;height:.3125rem;background:var(--kf-line);pointer-events:none}
.fsh-kf-grid{position:absolute;top:0;bottom:0;width:1px;background:var(--fw-line,var(--kf-line));pointer-events:none}
.fsh-kf-pin{position:absolute;bottom:0;width:2px;height:.375rem;margin-left:-1px;background:var(--kf-t2);pointer-events:none}
.fsh-kf-pin.is-sel{background:var(--ui-text-primary)}
.fsh-kf-used{position:absolute;top:0;bottom:0;background:var(--fw-hover);pointer-events:none}
.fsh-kf-end{position:absolute;top:0;bottom:0;width:3px;background:var(--fw-err);pointer-events:none}
.fsh-kf-card{position:absolute;top:.875rem;display:flex;flex-direction:column;align-items:center;gap:2px;margin:0;padding:0;border:0;background:transparent;color:var(--kf-t1);font:inherit;cursor:grab;touch-action:none}
.fsh-kf-card.is-start{align-items:flex-start}
.fsh-kf-card.is-end{align-items:flex-end}
.fsh-kf-card:active{cursor:grabbing}
.fsh-kf-card:hover{z-index:2}
.fsh-kf-card[aria-pressed=true]{z-index:3}
.fsh-kf-card:focus-visible{outline:none}
.fsh-kf-picwrap{position:relative;display:block}
.fsh-kf-pic{display:grid;place-items:center;height:4.625rem;box-sizing:border-box;overflow:hidden;border:1px solid var(--kf-line);background:var(--fw-track,var(--kf-bg));color:var(--kf-t2)}
.fsh-kf-pic img{display:block;width:100%;height:100%}
.fsh-kf-pic.is-empty{background:var(--fw-s1,var(--kf-bg))}
.fsh-kf-card[aria-pressed=true] .fsh-kf-pic{outline:2px solid var(--ui-text-primary);outline-offset:1px}
.fsh-kf-card:focus-visible .fsh-kf-pic{outline:2px solid var(--dt-ring,var(--kf-acc));outline-offset:1px}
.fsh-kf-card.is-bad .fsh-kf-pic{border-color:var(--fw-err)}
.fsh-kf-card.is-over .fsh-kf-pic{border-color:var(--kf-acc);border-style:dashed}
.fsh-kf-cap{display:flex;align-items:center;gap:4px;padding:0 6px;font-size:var(--fw-fs,.75rem);line-height:1rem;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--kf-t1)}
.fsh-kf-picwrap .fsh-kf-cap{position:absolute;left:1px;right:1px;bottom:1px;overflow:hidden;background:color-mix(in srgb,var(--ui-bg-sidebar) 82%,transparent)}
.fsh-kf-slot{position:absolute;top:.875rem;display:grid;place-items:center;height:4.625rem;box-sizing:border-box;margin:0;padding:0;border:1px solid color-mix(in srgb,var(--kf-t2) 70%,transparent);border-radius:0;background:var(--fw-s1,var(--kf-bg));color:var(--kf-t2);cursor:pointer;opacity:0}
/* lane p5e-vid: the free picture cell shows on hover / focus of the lane, never as a standing dashed box */
.fsh-kf-track:hover .fsh-kf-slot,.fsh-kf-slot:focus-visible,.fsh-kf-tl.is-over .fsh-kf-slot{opacity:1}
.fsh-kf-slot:hover,.fsh-kf-slot.is-over{border-color:var(--kf-acc);color:var(--kf-t1)}
.fsh-kf-slot:focus-visible{outline:2px solid var(--dt-ring,var(--kf-acc));outline-offset:1px}
.fsh-kf-dropcell{position:absolute;top:.875rem;height:4.625rem;box-sizing:border-box;display:flex;align-items:flex-end;justify-content:center;border:1px solid var(--kf-acc);background:color-mix(in srgb,var(--kf-acc) 14%,transparent);pointer-events:none;z-index:4}
.fsh-kf-menu{position:absolute;z-index:81;width:208px}
.fsh-kf-scrim{position:fixed}
.fsh-kf-refusal{position:absolute;top:.875rem;height:4.625rem;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:0 4px;overflow:hidden;text-align:center;font-size:var(--fw-fs-sm,.6875rem);color:var(--kf-t1);background:var(--fw-hover);border:1px solid var(--fw-line-strong);pointer-events:none;z-index:5}
.fsh-kf-card.is-narrow{overflow:hidden}
.fsh-kf-card.is-narrow .fsh-kf-cap{padding:0 2px;justify-content:center}
.fsh-kf-rl.is-first{transform:none}
.fsh-kf-rl.is-last{transform:translateX(-100%)}
.fsh-kf-drop{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--kf-acc);pointer-events:none}
.fsh-kf-insp{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;row-gap:4px;min-height:1.75rem;font-size:var(--fw-fs,.75rem);color:var(--kf-t2)}
.fsh-kf-ino{font-weight:600;color:var(--kf-t1);white-space:nowrap}
.fsh-kf-iname{min-width:0;max-width:18rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--kf-t1)}
.fsh-kf-tc{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-variant-numeric:tabular-nums}
.fsh-kf .fsh-kf-tc input{width:4rem;height:1.75rem;box-sizing:border-box;padding:0 6px;text-align:right;font-variant-numeric:tabular-nums}
.fsh-kf-iacts{display:flex;flex-wrap:wrap;gap:2px;margin-left:auto}
.fsh-kf .fsh-kf-acts button,.fsh-kf .fsh-kf-iacts button,.fsh-kf-warn button{min-height:1.75rem}
.fsh-kf-warn{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:2px 8px;border:1px solid var(--kf-line);border-radius:var(--fw-r1);font-size:var(--fw-fs,.75rem);color:var(--kf-t2)}
.fsh-kf-warn-t{flex:1 1 12rem;min-width:0}
`

export { KF_CSS };
