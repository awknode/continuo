// Migrated declarations: original text and comments preserved.
import { FSH_COMPOSER_MAX, FSH_COMPOSER_MIN } from "../composer/fsh-prompt-max.js";
import { SEL, SEL_BG, SEL_SHADOW } from "../../timeline/view/sel-look.js";


const FSH_CSS = `
/* Video page (lane w3-video, board E12): one viewer, the strip under it, Shot · Take · History on the right. */
.fw.fsh{--fim-dim:var(--fw-t2);--fim-edge:var(--fw-line-2);--fw-insp-w:320px;--fsh-bar:var(--fw-bar-h,2.25rem);--fsh-cap:44px;--fsh-strip:0px;
  grid-template-columns:minmax(0,1fr) var(--fw-insp-w);grid-template-rows:var(--fw-bar-h,36px) minmax(0,1fr);grid-template-areas:"bar insp" "canvas insp";font-size:var(--fw-fs,.75rem)}
@container fim (min-width:1800px){.fw.fsh{--fw-insp-w:340px}}
.fw.fsh .fw-insp{border-right:0;border-left:1px solid var(--fw-line)}
.fw.fsh .fw-split[data-side=right]{left:calc(100% - var(--fw-insp-w))}
.fsh .fsh-rtabs{flex:none;height:var(--fw-bar-h,36px);box-sizing:border-box} /* w33-design GEM-201 point 9: the panel title row is 36 like every page */
.fsh .fw-insp>.fw-dbody{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px}
.fsh .fw-dbody.fsh-dock-history{padding:0}
.fsh-cmode{padding:8px 12px 0}
.fsh-cmode .fw-seg button{min-height:var(--fw-ctl-h,1.75rem)}
.fsh .fsh-sections>.fsh-sec{border-bottom:1px solid var(--fw-line)}
.fsh .fsh-sections .fsh-settings{padding:0;border-bottom:0}
.fsh .fsh-sec-reset{width:24px;height:var(--fw-ctl-h-sm,1.5rem);padding:0}
.fsh-h3x-loras{display:grid;gap:6px;min-width:0}
.fsh-h3x-lora{display:grid;grid-template-columns:minmax(0,1fr) 64px 28px;gap:4px;align-items:center}
.fsh .fsh-count-n{flex:none;width:64px;height:var(--fw-ctl-h)}
.fsh .fsh-foot .fsh-gen-row{display:flex;gap:6px;align-items:stretch}
.fsh-tk-camera{margin-top:8px}
.fsh .fsh-main{gap:4px}
.fsh .fim-label{font-size:var(--fw-fs,.75rem);color:var(--fw-t2)}
.fsh .fim-hint,.fsh .fim-blk-sum,.fsh .fim-field,.fsh .fim-btn,.fsh .fim-link,.fsh .fim-issue,.fsh .fim-rbox-empty{font-size:var(--fw-fs,.75rem)}
.fsh .fim-field{color:var(--fw-t2)}
.fsh .fim-field input,.fsh .fim-field select{height:var(--fw-ctl-h,1.75rem);font-size:var(--fw-fs,.75rem);border-color:var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1)}
.fsh .fim-btn{height:var(--fw-ctl-h,1.75rem);padding:0 10px;border-color:var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s3);color:var(--fw-t1)}
.fsh .fim-hint{color:var(--fw-t2)}
.fsh .fim-link{color:var(--fw-t2)}
/* inspector body: model head, composer, chips, media, mode, More */
.fsh .fw-insp-b{display:flex;flex-direction:column;gap:0;padding:0}
.fsh .fw-insp-b > .fsh-banner{margin:8px 12px 0}
.fsh-model{display:grid;gap:6px;padding:10px 12px 8px;border-bottom:1px solid var(--fw-line)}
.fsh-model-top{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}
.fsh-model-where{flex:none;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);white-space:nowrap}
.fsh .fw-seg.fsh-mode-switch,.fsh .fw-seg.fsh-direction{display:grid;grid-template-columns:repeat(auto-fit,minmax(64px,1fr));height:auto;gap:2px}
.fsh .fw-seg.fsh-mode-switch{height:var(--fw-ctl-h,1.75rem);grid-auto-rows:minmax(0,1fr)} /* w33-design point 9: Mode is a 28 px control */
.fsh .fw-seg.fsh-mode-switch>button{width:auto;min-width:0;min-height:0;white-space:nowrap}
.fsh .fsh-cdir{padding-top:4px}
.fsh .fw-seg.fsh-direction>button{width:auto;min-width:0;min-height:var(--fw-ctl-h-sm);white-space:nowrap;font-size:var(--fw-fs-meta,.6875rem)}
.fsh .fsh-model-sel{flex:1 1 0;width:auto;min-width:0;height:var(--fw-ctl-h,1.75rem);padding-left:8px;font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--fw-t1)}
.fsh-model-name{flex:1 1 auto;min-width:0;font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--fw-t1);white-space:nowrap}
.fsh-health{flex:none;font-size:var(--fw-fs,.75rem);color:var(--fw-t2);white-space:nowrap}
.fsh-health[data-tone=good]{color:var(--fw-ok)}
.fsh-health[data-tone=bad]{color:var(--fw-err)}
.fsh-runs{display:flex;align-items:center;gap:8px;min-width:0;color:var(--fw-t2)}
.fsh-runs .fw-select{flex:1 1 auto;width:auto}
.fsh-runtime-note{margin:0;font-size:var(--fw-fs,.75rem);line-height:1.4;color:var(--fw-t2);min-width:0}
.fsh .fim-prompt .fw-sec-b{gap:6px}
.fsh .fsh-composer textarea{field-sizing:content;min-height:${FSH_COMPOSER_MIN}px;max-height:${FSH_COMPOSER_MAX}px;overflow-y:auto}
.fsh-pmeta{min-height:18px;gap:8px;min-width:0}
.fsh .fsh-literal{margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fsh .fsh-literal.is-rewrite{color:var(--fw-warn)}
.fsh .fsh-count{flex:none}
.fsh-settings{display:grid;gap:6px;padding:8px 12px 8px;border-bottom:1px solid var(--fw-line);min-width:0}
.fsh-chips{display:grid;gap:6px;min-width:0}
/* F3b F-A: Shoot settings are property rows like Image (.fw-prow); the label column fits Shoot's labels. */
.fsh .fsh-chips .fw-prow{grid-template-columns:76px minmax(0,1fr)}
.fsh .fsh-chips .fw-prow.is-invalid .fw-input{border-color:var(--fw-err)}
.fsh .fsh-chips .fsh-ctl-why{flex:0 0 auto;margin-left:8px;color:var(--fw-err);font-size:var(--fw-fs);white-space:nowrap}
.fsh .fsh-chips .fw-pctl>.fw-input{flex:1 1 auto;width:auto}
.fsh .fsh-chips .fw-pctl>.fw-select,.fsh .fsh-chips .fw-pctl>.fw-fmt{flex:1 1 auto;width:auto}
.fsh .fsh-chips input[type=number]::-webkit-outer-spin-button,.fsh .fsh-chips input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.fw-unit{flex:none;color:var(--fw-t2);font-size:var(--fw-fs,.75rem)}
.fsh-seed .fw-btn{flex:none}
.fsh-seed .fw-pctl>.fw-input{text-align:left}
.fsh-seed-lock[aria-pressed=false]{color:var(--ui-text-secondary)}
.fsh-seed-lock[aria-pressed=true]{${SEL}}
.fsh-switches{display:grid;gap:4px;min-width:0;padding-left:84px}
.fsh-switch{display:flex;align-items:center;gap:8px;min-height:var(--fw-ctl-h-sm,1.5rem);color:var(--fw-t1);cursor:pointer;min-width:0}
.fsh-switch input{flex:none;appearance:none;-webkit-appearance:none;position:relative;width:30px;height:18px;margin:0;border-radius:9px;background:var(--fw-s3);box-shadow:inset 0 0 0 1px var(--fw-line-2);cursor:pointer;transition:background .12s}
.fsh-switch input::after{content:'';position:absolute;left:3px;top:3px;width:12px;height:12px;border-radius:50%;background:var(--fw-t2);transition:transform .12s}
.fsh-switch input:checked{background:${SEL_BG};box-shadow:${SEL_SHADOW}}
.fsh-switch input:checked::after{transform:translateX(12px);background:var(--ui-text-primary)}
.fsh-switch-t{min-width:0;font-size:var(--fw-fs,.75rem);overflow-wrap:anywhere}
.fsh .fsh-avoid{align-items:start}
.fsh .fsh-avoid>.fw-lbl{padding-top:5px}
.fsh-avoid textarea{field-sizing:content;width:100%;min-width:0;min-height:var(--fw-ctl-h);max-height:96px;margin:0;padding:4px 8px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);line-height:1.4;resize:none;box-shadow:inset 0 1px 1px rgb(0 0 0 / .35)}
/* Shoot P1b: inspector body with edge fades; the media section gives way (scrolls inside) before the body does */
.fsh-fs{position:relative;display:flex;flex-direction:column;min-height:0;min-width:0}
.fsh-fade{position:absolute;left:0;right:8px;height:26px;pointer-events:none;opacity:0;transition:opacity .12s;z-index:3}
.fsh-fade.is-top{top:0;background:linear-gradient(var(--fsh-fade-bg,var(--fw-s2)),transparent)}
.fsh-fade.is-bottom{bottom:0;background:linear-gradient(transparent,var(--fsh-fade-bg,var(--fw-s2)))}
.fsh-fs[data-fade~=top]>.fsh-fade.is-top,.fsh-fs[data-fade~=bottom]>.fsh-fade.is-bottom{opacity:1}
.fsh-insp-fs{flex:1 1 auto}
.fsh .fsh-insp-fs>.fw-insp-b{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden}
.fsh .fw-insp-b>*{flex:none}
.fsh .fw-insp-b>.fsh-media{flex:0 1 auto;min-height:150px;display:flex;flex-direction:column}
.fsh-media>.fw-sec-h{flex:none;padding-right:4px}
.fsh-media>.fsm-fs{flex:1 1 auto}
.fsh .fsm-body{flex:1 1 auto;min-height:0;align-content:start;overflow-y:auto;overflow-x:hidden;gap:6px;padding:6px 12px 8px;font-size:var(--fw-fs,.75rem)}
.fsm-paths{height:var(--fw-ctl-h-sm,1.5rem);padding:0 8px;font-weight:400;color:var(--fw-t2)}
.fsm-arrow{opacity:.9}
.fsm-paths[aria-pressed=true]{${SEL}}
.fsh .fsm-up{display:flex;align-items:center;gap:6px;margin:0;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsm-up .fw-ic,.fsm-line>.fw-ic{flex:none;width:14px;height:14px;color:var(--fw-t3)}
.fsm-busy{margin:0;color:var(--fw-t2)}
/* opening -> closing: one pair row */
.fsm-pair{display:grid;grid-template-columns:minmax(0,1fr) 16px minmax(0,1fr);grid-template-rows:auto auto auto;column-gap:4px;row-gap:4px;min-width:0}
.fsm-frame{display:contents}
.fsm-nm{grid-row:1;min-width:0;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsm-cell{grid-row:2;position:relative;min-width:0;aspect-ratio:16/9;border-radius:var(--fw-r1)}
.fsm-a{grid-column:1}.fsm-b{grid-column:3}
.fsm-arrow{grid-row:2;grid-column:2;align-self:center;justify-self:center;color:var(--fw-t3)}
.fsm-arrow .fw-ic{width:14px;height:14px}
.fsm-pathcell{display:contents}
.fsm-pair .fsm-path{grid-row:3;grid-column:1/-1}
.fsm-pair .fsm-path+.fsm-path{grid-row:4}
.fsm-cell.is-over,.fsm-refs.is-over,.fsm-drop.is-over,.fsm-line.is-over{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fsm-empty,.fsm-drop{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;min-width:0;margin:0;padding:0 8px;border:1px dashed var(--fw-line-2);border-radius:var(--fw-r1);background:transparent;color:var(--fw-t2);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;text-align:left}
.fsm-empty{flex-direction:column;gap:2px;text-align:center}
.fsm-empty span{white-space:normal;line-height:1.25}
.fsm-empty:hover,.fsm-drop:hover,.fsm-addt:hover:not(:disabled){border-color:color-mix(in srgb,#fff 30%,transparent);color:var(--fw-t1);background:var(--fw-hover)}
.fsm-empty .fw-ic,.fsm-drop .fw-ic,.fsm-addt .fw-ic{width:14px;height:14px;flex:none}
/* a placed file */
.fsm-item{position:relative;min-width:0}
.fsm-item.is-frame{width:100%;height:100%}
.fsm-pic{width:100%;height:100%;border-radius:var(--fw-r1);overflow:hidden;background:var(--fw-s0);box-shadow:0 0 0 1px var(--fw-line-2);display:grid;place-items:center}
.fsm-pic img{width:100%;height:100%;object-fit:cover;display:block}
.fsm-glyph{display:inline-flex;align-items:center;gap:4px;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums}
.fsm-glyph .fw-ic{width:16px;height:16px}
.fsm-x,.fsm-more{position:absolute;top:2px;z-index:2;width:24px;height:var(--fw-ctl-h-sm,1.5rem);display:inline-flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;border-radius:var(--fw-r2,4px);background:rgb(0 0 0 / .78);color:#f4f4f6;font:inherit;font-size:var(--fw-fs,.75rem);line-height:1;cursor:pointer;opacity:0;transition:opacity .1s}
.fsm-x{right:2px}
.fsm-more{left:2px}
.fsm-item:hover>.fsm-x,.fsm-item:hover>.fsm-more,.fsm-item:focus-within>.fsm-x,.fsm-item:focus-within>.fsm-more,.fsm-more[aria-expanded=true]{opacity:1}
.fsm-x:hover{background:var(--fw-err);color:#141618}
.fsm-more:hover{background:var(--fw-s3)}
.fsm-x:focus-visible,.fsm-more:focus-visible,.fsm-empty:focus-visible,.fsm-drop:focus-visible,.fsm-addt:focus-visible,.fsm-mi:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fsm-n{position:absolute;left:2px;bottom:2px;min-width:18px;height:18px;padding:0 4px;border-radius:var(--fw-r2,4px);background:rgb(0 0 0 / .78);color:#f4f4f6;font-size:var(--fw-fs,.75rem);line-height:18px;text-align:center;font-variant-numeric:tabular-nums;pointer-events:none}
@media (hover:none){.fsm-x,.fsm-more{opacity:1}}
/* references: one numbered tile row for both slots, the counters in the head line */
.fsm-refs{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;border-radius:var(--fw-r1)}
.fsm-group{display:contents}
.fsm-rl{order:0;flex:0 1 auto;min-width:0;color:var(--fw-t2);white-space:nowrap}
.fsm-refs>.fsm-rl{margin-right:auto}
.fsm-count{order:1;flex:none;color:var(--fw-t3);font-variant-numeric:tabular-nums;white-space:nowrap}
.fsm-group+.fsm-group>.fsm-count::before{content:'· ';color:var(--fw-t3)}
.fsm-break{order:2;flex:1 0 100%;height:0}
.fsm-item.is-tile{order:3;flex:none;width:60px;height:60px}
.fsm-item.is-tile.is-clip{width:96px}
.fsm-item.is-tile>.fsm-more{top:2px;left:auto;right:2px;width:24px;height:var(--fw-ctl-h-sm,1.5rem);opacity:1;background:rgb(0 0 0 / .62)}
.fsm-addt{order:3;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:2px;width:44px;height:60px;margin:0;padding:0;border:1px dashed var(--fw-line-2);border-radius:var(--fw-r1);background:transparent;color:var(--fw-t2);cursor:pointer}
.fsm-addt:disabled{opacity:.45;cursor:default}
.fsm-refs .fsm-path{order:4;flex:1 0 100%}
/* clip to continue or edit; sound */
.fsm-clip{display:grid;gap:4px;min-width:0;align-content:start;flex:none}
.fsm-rh{display:flex;align-items:baseline;gap:8px;min-width:0}
.fsm-clip .fsm-rl{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis}
.fsm-opt{flex:none;color:var(--fw-t3)}
/* Lane p9-vid (VID-111): the source take at the slot's width in its own aspect, its name under it. */
.fsm-take{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0}
.fsm-take-pic{width:100%;aspect-ratio:16/9;background:var(--fw-stage);overflow:hidden}
.fsm-take-pic video{display:block;width:100%;height:100%;object-fit:contain}
.fsm-take-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--fw-fs,.75rem)}
.fsm-drop{height:auto;min-height:30px;padding:4px 10px;justify-content:flex-start}
.fsm-drop span{min-width:0;white-space:normal;line-height:1.3}
.fsm-line{display:flex;align-items:center;gap:8px;min-width:0;min-height:var(--fw-ctl-h);flex-wrap:wrap;border-radius:var(--fw-r1)}
.fsm-line>.fsh-slot-name{flex:none;color:var(--fw-t2)}
.fsm-hint{flex:1 1 auto;min-width:0;color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsm-add{height:var(--fw-ctl-h-sm,1.5rem);padding:0 8px;font-weight:400}
.fsm-item.is-line{flex:1 1 auto;display:flex;align-items:center;gap:6px;min-width:0;height:var(--fw-ctl-h);padding:0 2px 0 8px;border-radius:var(--fw-r1);background:var(--fw-s0);box-shadow:0 0 0 1px var(--fw-line-2)}
.fsm-item.is-line>.fsm-x,.fsm-item.is-line>.fsm-more{position:static;flex:none;opacity:1;background:transparent;color:var(--fw-t2)}
.fsm-item.is-line>.fsm-more{order:2}
.fsm-item.is-line>.fsm-x{order:3}
.fsm-item.is-line>.fsm-x:hover{background:var(--fw-err);color:#141618}
.fsm-item.is-line>.fsm-more:hover{background:var(--fw-hover);color:var(--fw-t1)}
.fsm-ln{flex:1 1 auto;min-width:0;color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsm-len{flex:none;color:var(--fw-t2);font-variant-numeric:tabular-nums}
.fsm-line .fsm-path,.fsm-clip .fsm-path{flex:1 0 100%}
/* the ⋯ menu (fixed, placed next to its button) */
.fsm-menu{position:fixed;left:0;top:0;z-index:60;display:grid;min-width:168px;padding:4px;border-radius:var(--fw-r1);background:var(--fw-s3);box-shadow:var(--fw-shadow)}
.fsm-menu[hidden]{display:none}
.fsm-roles{display:grid;margin:2px 0;padding:2px 0;border-top:1px solid var(--fw-line);border-bottom:1px solid var(--fw-line)}
.fsm-mh{padding:4px 8px 2px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fsm-mi{display:flex;align-items:center;min-height:var(--fw-ctl-h,1.75rem);margin:0;padding:0 8px;border:0;border-radius:var(--fw-r2,4px);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;white-space:nowrap;cursor:pointer}
.fsm-mi:hover:not(:disabled){background:var(--fw-hover)}
.fsm-mi:disabled{color:var(--fw-t3);cursor:default}
.fsm-mi[aria-checked=true]::after{content:'✓';margin-left:auto;padding-left:12px;color:var(--ui-text-primary)}
.fsm-mi.is-danger{color:var(--fw-err)}
/* path / link fields (behind Paths…) */
.fsm-path{display:flex;gap:6px;min-width:0}
.fsm-path input{flex:1 1 auto;min-width:0;height:var(--fw-ctl-h);box-sizing:border-box;margin:0;padding:0 8px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);box-shadow:inset 0 1px 1px rgb(0 0 0 / .35)}
.fsm-path input::placeholder{color:var(--fw-t3)}
.fsm-use{height:var(--fw-ctl-h);padding:0 10px}
.fsh .fsh-privacy{color:var(--fw-t2)}
.fsh-modes{height:auto;flex-wrap:wrap}
.fsh .fsh-modes button{flex:1 1 auto;min-height:var(--fw-ctl-h-sm,1.5rem)}
.fsh .fim-blk{border:0;border-radius:0;background:transparent}
.fsh .fim-blk-h{height:var(--fw-bar-h,2.25rem);padding:0 12px;color:var(--fw-t1);font-weight:600;background:color-mix(in srgb,#fff 2.5%,transparent)}
.fsh .fim-blk-b{padding:8px 12px 12px}
/* footer: why + fix, Generate, one cost line, the GMI note */
.fsh .fsh-foot{flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:4px;padding:8px 12px 8px}
.fsh-foot .fsh-issue{margin:0;max-height:4.4em;overflow-y:auto;color:var(--fw-err)}
.fsh-why-row{display:flex;align-items:center;gap:6px;min-width:0}
.fsh .fsh-why-row.fw-sr{position:absolute;overflow:hidden;clip-path:inset(50%);white-space:nowrap;flex:none}
.fsh-why-row.is-empty{display:none}
.fsh .fsh-why-row .fw-why{flex:1 1 auto;order:0;text-align:left;color:var(--fw-t1)}
.fsh-fix{flex:none;height:var(--fw-ctl-h-sm,1.5rem);padding:0 8px;color:var(--fw-accent-ring);text-decoration:underline;text-underline-offset:2px}
.fsh .fw-generate{flex:none;width:100%}
/* viewer bar */
.fsh .fsh-vbar{gap:12px;min-width:0} /* w33-design GEM-201 point 1: groups by >= 12 px space */
/* w33-design: below 900 px the bar keeps every control (DESIGN.md Bar: nothing is dropped at 496): View is icon-only, the
   take's name gives way with an ellipsis. */
@container fim (max-width:899px){.fsh .fsh-vbar [data-testid=fsh-view] button{padding:0;width:var(--fw-ctl-h,1.75rem);min-width:var(--fw-ctl-h,1.75rem);gap:0}.fsh .fsh-vbar [data-testid=fsh-view] .fw-seg-t{display:none}.fsh .fsh-vbar [data-testid=fsh-work-toggle] button{padding:0 6px}.fsh .fsh-vbar>.fsh-vtitle{flex:1 1 0}}
.fsh-live{white-space:nowrap}
.fsh-vtitle{display:flex;align-items:baseline;gap:8px;flex:0 1 auto;min-width:0;overflow:hidden}
.fsh .fsh-vtitle .fsh-showing{flex:none;color:var(--fw-t1);font-weight:600;font-size:var(--fw-fs,.75rem)}
.fsh .fsh-vtitle .fsh-recorded{flex:0 1 auto;min-width:0;color:var(--fw-t2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:normal}
/* canvas: the take fills it; transport, caption and takes stay under the picture */
.fsh .fsh-canvas{background:var(--fw-s0)}
.fsh .fsh-stage{position:absolute;inset:0;padding:12px 16px 10px;display:flex;flex-direction:column;min-width:0;min-height:0}
.fsh-stage-in{display:flex;gap:16px;flex:1 1 auto;height:100%;min-width:0;min-height:0}
.fsh .fim-rbox.fsh-box,.fw.fsh.is-empty .fim-rbox.fsh-box,.fw.fsh .fim-rbox.fsh-box[data-state=empty]{border-color:var(--fw-line);background:#000}
/* lane p5e-vid (charter Video 11): no take = a calm black viewer (the box keeps the take's black above), no frame, no dashed box (also in work mode) */
.fsh.is-empty .fim-rbox.fsh-box,.fw.fsh .fim-rbox.fsh-box[data-state=empty]{border:0}
.fsh.is-safe .fsh-box::before,.fsh.is-safe .fsh-box::after{content:'';position:absolute;z-index:3;pointer-events:none;border:1px dashed color-mix(in srgb,#fff 55%,transparent)}
.fsh.is-safe .fsh-box::before{inset:5%}
.fsh.is-safe .fsh-box::after{inset:10%;border-color:color-mix(in srgb,#fff 35%,transparent)}
.fsh .fsh-caption{color:var(--fw-t2)}
/* dock */
.fsh .fsh-dock .fw-dbody{font-size:var(--fw-fs,.75rem)}
.fsh .fsh-dock .fw-meta dd{white-space:normal;overflow-wrap:anywhere;text-overflow:clip}
.fsh-bin-row.is-drag{cursor:grab}
.fsh-bin-row.is-drag:active{cursor:grabbing}
.fsh-bin-hint{white-space:normal}
.fsh .fsh-dock .fw-dtabs{height:var(--fw-bar-h,36px);box-sizing:border-box}
.fsh .fsh-safe[aria-pressed=true]{${SEL}}
.fsh-bin{display:grid;gap:8px;min-width:0}
.fsh-bin-list{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.fsh-bin-row{display:flex;align-items:center;gap:8px;min-width:0;padding:4px;border-radius:var(--fw-r1)}
.fsh-bin-row:hover{background:var(--fw-hover)}
.fsh-bin-pic{flex:none;width:64px;height:40px;border-radius:var(--fw-r2,4px);overflow:hidden;background:var(--fw-s0);box-shadow:0 0 0 1px var(--fw-line-2);display:grid;place-items:center;color:var(--fw-t3)}
.fsh-bin-img{width:100%;height:100%;object-fit:cover;display:block}
.fsh-bin-b{flex:1 1 auto;min-width:0;display:grid;gap:2px;justify-items:start}
.fsh-bin-l{max-width:100%;color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsh-bin-k{color:var(--fw-t3)}
.fsh-bin-use{height:var(--fw-ctl-h-sm,1.5rem);padding:0 8px}
.fsh-bin-issue{margin:0;color:var(--fw-err)}
.fsh-stack{display:flex;flex-direction:column;gap:8px}
.fsh-main{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;gap:10px}
.fsh-playarea{flex:1 1 auto;min-height:0;min-width:0;container-type:size;display:flex;justify-content:center;align-items:flex-start}
.fsh-frame{display:flex;flex-direction:column;gap:8px;min-width:0;width:min(100cqw,calc((100cqh - var(--fsh-cap) - var(--fsh-strip)) * var(--fsh-ar,1.7778)))}
.fsh.is-empty .fsh-frame{width:min(100cqw,calc(100cqh * var(--fsh-ar,1.7778)))}
.fsh[data-stage-state=done] .fsh-frame{width:min(100cqw,calc((100cqh - var(--fsh-cap) - var(--fsh-bar) - var(--fsh-strip)) * var(--fsh-ar,1.7778)))}
/* Lane w4-video item 5 (board E12): no empty band between the transport and the tools. The frame reserves
   the caption and the transport only when they are drawn, and the play area is as tall as the frame
   needs (width / aspect + transport + caption), so the strip follows right under the transport;
   it still shrinks when the height runs out (then the frame narrows, as before). */
.fsh .fsh-main{container-type:inline-size}
.fsh .fsh-caption:empty{display:none}
.fsh-done-note{margin:0;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsh .fsh-foot .fsh-cut{width:100%;flex:none}
.fsh .fsh-foot .fw-generate.is-quiet{min-height:var(--fw-ctl-h,1.75rem)}
.fsh-cut-why{white-space:normal}
.fw.fsh{--fsh-cap-now:0px;--fsh-bar-now:0px}
.fw.fsh.has-cap{--fsh-cap-now:calc(var(--fsh-cap) + 8px)}
.fw.fsh.has-bar{--fsh-bar-now:var(--fsh-bar)}
.fsh:not(.is-empty) .fsh-playarea{flex:0 1 auto;height:calc(100cqw / var(--fsh-ar,1.7778) + var(--fsh-bar-now) + var(--fsh-cap-now))}
.fsh:not(.is-empty) .fsh-frame{width:min(100cqw,calc((100cqh - var(--fsh-cap-now) - var(--fsh-bar-now)) * var(--fsh-ar,1.7778)))}
.fsh-frame>.fsh-takes.is-strip{margin-top:6px}
.fsh .fim-rbox.fsh-box{aspect-ratio:var(--fsh-ar,1.7778);width:100%;height:auto}
.fsh-player{display:flex;flex-direction:column;min-width:0;outline:none;border-radius:5px}
.fsh-player:focus-visible{box-shadow:0 0 0 2px var(--fw-accent-ring,#7ea4ff)}
.fsh-player:fullscreen{background:#000;justify-content:center}
.fsh-player:fullscreen .fsh-box{width:auto;height:calc(100% - var(--fsh-bar));margin:0 auto;border:0}
.fsh-player .fsh-box{border-radius:4px 4px 0 0}
.fsh .fsh-box video{width:100%;height:100%;object-fit:contain;background:#000;display:block;cursor:pointer}
.fsh-bar{flex:0 0 var(--fsh-bar);height:var(--fsh-bar);display:flex;align-items:center;gap:4px;padding:0 8px;border:1px solid var(--fw-line);border-top:0;border-radius:0 0 4px 4px;background:var(--fw-row-sel);min-width:0}
.fsh-pbtn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:var(--fw-ctl-h,1.75rem);padding:0 6px;border:1px solid transparent;border-radius:var(--fw-r1,3px);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs-title,.875rem);line-height:1;cursor:pointer}
.fsh-pbtn:hover{background:var(--fw-track);border-color:var(--fim-edge)}
.fsh-pbtn:focus-visible{outline:2px solid var(--fw-accent-ring,#7ea4ff);outline-offset:1px}
.fsh-pbtn[aria-pressed=true]{${SEL}}
.fsh-pbtn{width:var(--fw-ctl-h,1.75rem);min-width:0;padding:0}
.fsh-pbtn .fw-ic{width:1rem;height:1rem}
.fsh-pbtn[data-testid=fsh-play]{color:var(--ui-text-primary)}
.fsh-tc{flex:0 0 auto;font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums;color:var(--ui-text-primary);padding:0 6px;white-space:nowrap}
/* w39-p2-video: the transport in Cut's language (.tlt): timecode = Cut's .tlt-tc (14 px 600 tabular, --fw-t1), the
   total a quieter length (12 px 400 --fw-t2); ghost FwButtons 28 px (house control height) with 16 px glyphs, Play
   the largest target (32 px, 20 px glyph); toggles wear the house pressed look of .fw-btn (no own box). */
.fsh-bar .fsh-tc{font-size:var(--fw-fs-title,.875rem);font-weight:600;line-height:1;font-variant-numeric:tabular-nums;color:var(--fw-t1)}
.fsh-tc-len{font-weight:400;font-size:var(--fw-fs,.75rem);color:var(--fw-t2)}
.fsh-tgrp{display:flex;align-items:center;gap:2px;flex:0 0 auto}
.fsh-bar .fsh-tbtn{flex:0 0 auto;width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem);padding:0}
.fsh-bar .fsh-tbtn[data-testid=fsh-play],.fsh-bar .fsh-tbtn[data-testid=fsh-idle-play]{width:2rem;height:2rem}
.fsh-bar .fsh-tbtn[data-testid=fsh-play] .fw-ic,.fsh-bar .fsh-tbtn[data-testid=fsh-idle-play] .fw-ic{width:20px;height:20px}
.fsh-scrub{flex:1 1 auto;min-width:40px;accent-color:var(--fw-accent-ring,#7ea4ff);height:var(--fw-ctl-h,1.75rem);margin:0 4px}
.fsh-pnote{margin:4px 0 0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsh-caption{display:flex;flex-direction:column;gap:4px;min-width:0}
.fsh-cap-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;min-width:0}
.fsh-showing{flex:0 0 auto;font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--fw-accent-ring,#7ea4ff);white-space:nowrap}
.fsh-recorded{flex:1 1 auto;min-width:0;font-size:var(--fw-fs,.75rem);color:var(--fim-dim);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.fsh-cap-prompt{margin:0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.fsh-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0;align-items:center}
.fsh-barely{font-size:var(--fw-fs,.75rem);color:var(--fw-warn);white-space:nowrap}
.fsh-take-cap .fsh-take-barely{flex:none;color:var(--fw-warn);white-space:nowrap}
.fsh-match{font-size:var(--fw-fs,.75rem);color:var(--fim-dim);white-space:nowrap}
.fsh-media{position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center}
.fsh-media .fsh-poster-img{width:100%;height:100%;object-fit:contain}
.fsh-note{position:absolute;left:8px;right:8px;bottom:8px;padding:4px 8px;border-radius:var(--fw-r1,3px);background:#000c;color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem);text-align:center}
.fsh-wait{font-size:var(--fw-fs-title,.875rem);color:var(--ui-text-primary);text-align:center;padding:0 16px}
.fsh-glyph{display:inline-flex;align-items:center;justify-content:center;font-size:22px;line-height:1;color:var(--fw-accent-ring,#7ea4ff)}
.fsh-glyph[data-glyph=clock]{color:var(--ui-text-secondary)}
.fsh-failed{display:flex;flex-direction:column;gap:8px;align-items:center;width:100%;max-height:100%;overflow-y:auto;padding:14px 18px;text-align:center;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary);overflow-wrap:anywhere}
.fsh-failed b{font-size:var(--fw-fs-title,.875rem)}
.fsh-reason{margin:0;max-width:640px;font-size:var(--fw-fs-title,.875rem);color:var(--ui-text-primary)}
.fsh-hint{margin:0;max-width:min(60ch,100%);font-size:var(--fw-fs,.75rem);color:var(--ui-text-primary);border-left:2px solid var(--fw-accent-ring,#7ea4ff);padding:2px 0 2px 10px;text-align:left}
.fsh-fail-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center}
.fsh-why{font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsh-takes{display:flex;flex-direction:column;gap:6px;min-width:0;min-height:0}
.fsh-takes.is-strip{flex:0 0 auto}
.fsh-takes.is-strip .fsh-takes-l{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;padding-bottom:2px;scrollbar-width:thin}
.fsh-takes.is-strip .fsh-take{flex:0 0 160px;width:160px}
.fsh-takes.is-rail{flex:0 0 clamp(170px,15cqw,220px);width:clamp(170px,15cqw,220px);max-height:100%}
.fsh-takes.is-rail .fsh-takes-l{display:flex;flex-direction:column;gap:8px;overflow-y:auto;min-height:0;padding-right:2px;scrollbar-width:thin}
.fsh-take{aspect-ratio:auto;flex:0 0 auto;display:flex;flex-direction:column;height:auto;text-align:left}
.fsh-take-pic{position:relative;display:block;width:100%;aspect-ratio:16/9;overflow:hidden;background:#0a0a0b}
.fsh-take-cap{display:flex;align-items:baseline;gap:6px;min-width:0;height:22px;padding:0 6px;border-top:1px solid var(--fw-line,#ffffff14);background:var(--fw-s1,#0e0e10);font-size:var(--fw-fs,.75rem);line-height:22px}
.fsh-take.is-current{outline:2px solid var(--ui-text-primary);outline-offset:1px}
.fsh-take .fsh-poster-img{width:100%;height:100%;object-fit:cover;display:block}
.fsh-take-state{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;height:100%;color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem)}
.fsh-take-state .fsh-glyph{font-size:18px}
.fsh-take-label{flex:none;color:var(--ui-text-primary);font-weight:600;white-space:nowrap}
.fsh-take.is-current .fsh-take-label{color:var(--ui-text-primary)}
.fsh-take-cap .fsh-pill{flex:1 1 auto;min-width:0;color:var(--fw-t2,#a1a1aa);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.fsh .fsh-pill{font-size:var(--fw-fs,.75rem)}
.fsh-take[data-state=failed]{border-color:color-mix(in srgb,var(--ui-red,#e75e78) 55%,transparent)}
.fsh-take[data-state=failed] .fsh-take-word{color:var(--ui-red,#e75e78)}
.fsh-take[data-state=running],.fsh-take[data-state=sending]{border-style:solid;border-color:var(--fw-line-strong)}
.fsh-take[data-state=queued]{border-style:dashed;border-color:var(--fw-line-strong)}
/* F3b D-C: the next take, where it lands (card) and what it makes (dock block) */
.fsh-take.is-next{border-style:dashed;border-color:var(--fw-line-2,#ffffff29);background:transparent;cursor:default}
.fsh-take.is-next .fsh-take-pic{background:transparent}
.fsh-take.is-next .fsh-take-label{color:var(--fw-t2,#a1a1aa);font-weight:500}
.fsh-take.is-next .fsh-take-word{color:var(--fw-t3,#71717a)}
.fsh-next{display:grid;gap:4px;margin:0 0 12px;padding:8px 10px;border:1px dashed var(--fw-line-2,#ffffff29);border-radius:var(--fw-r1,4px)}
.fsh-next p{margin:0}
.fsh-next-h{display:flex;align-items:baseline;gap:8px;color:var(--fw-t1);font-weight:600}
.fsh-next-w{margin-left:auto;color:var(--fw-t3);font-weight:400;font-variant-numeric:tabular-nums}
.fsh-next-p{color:var(--fw-t2);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.fsh-next-m{color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fsh-next-sep{margin:0 0 6px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);text-transform:none}
.fsh-banner{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:7px 9px;border:1px solid var(--fim-edge);border-radius:var(--fw-r2,4px);background:var(--fw-track);font-size:var(--fw-fs,.75rem);color:var(--ui-text-primary)}
.fsh-banner span{flex:1 1 180px;min-width:0}
.fsh-work{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column;overflow-y:auto;overflow-x:hidden;padding:2px 6px 12px 0;scrollbar-width:thin;font-size:var(--fw-fs,.75rem)}
.fsh-work[hidden]{display:none}
.fsh-work-in.is-continue{max-width:960px}
.fsh-work-in{width:100%;max-width:1100px;margin:0;display:flex;flex-direction:column;gap:12px}
.fsh-wnote{margin:0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsh-work .truncate{white-space:normal!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:anywhere}
.fsh-work :is(button,input,p,span,label){font-size:var(--fw-fs,.75rem)!important}
.fsh-work :is([class*="text-(--ui-text-quaternary)"],[class*="text-(--ui-text-tertiary)"]){color:var(--ui-text-secondary)!important}
.fsh-work input{height:30px}
.fsh-more{margin:0;display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.fsh-classic{display:flex;flex-direction:column;height:100%;min-height:0}
.fsh-more-body{gap:12px}
.fsh-more-grp{display:flex;flex-direction:column;gap:6px;min-width:0;padding-bottom:10px;border-bottom:1px solid var(--fw-line)}
.fsh-more-grp:last-child{border-bottom:0;padding-bottom:0}
.fsh-more-h{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.fsh-more-line{margin:0;overflow-wrap:anywhere}
.fsh-folder{display:flex;align-items:flex-end;gap:8px;min-width:0}
.fsh-folder .fim-field{flex:1 1 auto}
.fsh-drop{display:flex;align-items:center;justify-content:center;min-height:44px;padding:6px 10px;border:1px dashed transparent;border-radius:var(--fw-r2,4px);color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem);text-align:center}
.fsh-drop:focus-visible{outline:2px solid var(--fw-accent-ring,#7ea4ff);outline-offset:1px}
.fsh-drop.is-over{border-color:var(--fw-accent-ring,#7ea4ff);color:var(--ui-text-primary);background:color-mix(in srgb,var(--fw-accent-ring,#7ea4ff) 12%,transparent)}
.fsh-qrow{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid var(--fw-line);border-radius:var(--fw-r2,4px);background:var(--fw-track);min-width:0}
.fsh-qrow-t{display:flex;align-items:baseline;gap:8px;min-width:0}
.fsh-qrow-n{flex:1 1 auto;min-width:0;font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--ui-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fsh-qrow-m{flex:0 0 auto;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsh-qrow-p{margin:0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.fsh-qrow-a{display:flex;flex-wrap:wrap;gap:6px}
.fsh-more-wrap{min-width:0}
.fsh-more-body .fim-btn{align-self:flex-start}
.fsh-more-h .fim-btn{align-self:auto}
.fsh-more-body .fsh-folder .fim-btn{align-self:flex-end;height:var(--fw-ctl-h,1.75rem)}
.fsh-side{height:100%;min-height:0;min-width:0}
.fsh-side[hidden]{display:none}
.fsh-classic-bar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:5px 10px;border-bottom:1px solid var(--fw-line);font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsh-classic-bar .fim-btn{display:inline-flex;align-items:center;height:22px;padding:0 9px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1,3px);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer}
.fsh-classic-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}

/* split pane (container < 900 px), as in Image: the take first, the prompt and
   Generate under it; Controls, Take or Bin open as ONE side sheet. */
@container fim (max-width:899px){
  .fw.fsh{grid-template-columns:minmax(0,1fr);grid-template-rows:var(--fw-bar-h,36px) minmax(0,1fr) auto;grid-template-areas:"bar" "canvas" "insp"}
  .fw.fsh .fw-insp{border-right:0;border-left:0;border-top:1px solid var(--fw-line-2)}
  .fw.fsh:not([data-sheet]) .fsh-rtabs{display:none}
  .fw.fsh[data-sheet] .fsh-rtabs{display:none}
  .fw.fsh[data-sheet=dock] .fw-insp{grid-area:auto;position:absolute;z-index:30;inset:0;border-top:0;box-shadow:var(--fw-shadow)}
  .fw.fsh:not([data-sheet=controls]) .fw-insp-b > .fsh-cmode{display:none}
  .fsh-st-lane{grid-template-columns:52px minmax(0,1fr)}
  .fsh-st-take{flex-basis:56px;width:56px;height:var(--fw-bar-h,2.25rem)}
  .fw.fsh:not([data-sheet=controls]) .fw-insp-b > :not(.fim-prompt):not(.fsh-model){display:none}
  .fw.fsh:not([data-sheet=controls]) .fsh-runs{display:none}
  /* the generic .fw narrow rule hides everything but the prompt; Shoot keeps the model head (select + health) */
  .fw.fsh:not([data-sheet=controls]) .fw-insp-b > .fsh-model{display:grid;padding:6px 8px;border-bottom:0}
  .fw.fsh:not([data-sheet=controls]) .fw-insp-b{flex:none;overflow:visible}
  .fw.fsh:not([data-sheet=controls]) .fsh-pmeta,.fw.fsh:not([data-sheet=controls]) .fsh-literal{display:none}
  .fw.fsh:not([data-sheet=controls]) .fsh-composer textarea{min-height:0;max-height:52px;padding:5px 8px}
  .fsh .fsh-foot{flex-direction:row;flex-wrap:wrap;align-items:center;padding:6px 8px;box-shadow:none}
  .fsh .fsh-foot .fw-sheetbtns{order:1}
  .fsh .fsh-foot .fw-generate{order:2;flex:1 1 auto;width:auto}
  .fsh .fsh-foot .fsh-issue,.fsh .fsh-foot .fsh-why-row,.fsh .fsh-foot .fw-meta-line{flex:1 1 100%}
  .fsh .fsh-foot .fw-meta-line{order:0}
  .fw.fsh[data-sheet=controls] .fw-insp{grid-area:auto;position:absolute;z-index:30;inset:0;border-top:0;box-shadow:var(--fw-shadow)}
  .fw.fsh[data-sheet=dock] .fw-dock{grid-area:auto;display:flex;position:absolute;z-index:30;inset:0;border-left:0;box-shadow:var(--fw-shadow)}
  .fsh .fsh-stage{padding:8px;overflow-y:auto}
  .fsh-takes.is-rail{flex:0 0 auto;width:auto;max-height:none}
  .fsh-stage-in{flex-direction:column;gap:8px}
  .fsh-takes.is-rail .fsh-takes-l{flex-direction:row;overflow-x:auto;overflow-y:hidden}
  .fsh-takes .fsh-take{flex:0 0 128px;width:128px}
  .fsh-bar{gap:2px;padding:0 4px}
  .fsh-pbtn{padding:0}
  .fsh-failed{padding:8px 10px;gap:6px}
  .fsh .fsh-safe .fw-btn-t,.fsh [data-testid=fsh-view] button{font-size:var(--fw-fs,.75rem)}
  .fsh .fsh-safe .fw-btn-t{display:none}
  .fsh .fsh-safe{width:var(--fw-ctl-h);padding:0}
}
/* Lane w10-video item 4: with the keyframe track open and no take, the viewer box fills the space above the strip. */
.fsh .fsh-playarea.is-idle{flex:1 1 auto;height:auto;min-height:120px;max-height:calc(100cqw / var(--fsh-ar,1.7778))}
/* Owner after merging p6-vid: with the keyframe overview row gone while the editor is open, the idle play area could
   grow taller than the picture at full width and leave a dead band above the transport (W12SC M-96). */
.fsh .fsh-playarea.is-idle .fsh-frame{width:min(100cqw,calc(100cqh * var(--fsh-ar,1.7778)))}
.fsh .fsh-playarea.is-idle .fsh-box{background:var(--fw-s1)}
/* Lane w10-video item 5: Generate and × N on one row; the line under it. */
.fsh .fsh-foot{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:4px}
.fsh .fsh-foot>:not(.fw-generate):not(.fsh-count-n):not(.fw-sheetbtns){grid-column:1/-1}
.fsh .fsh-foot>.fw-generate{grid-column:1;order:0;width:100%}
.fsh .fsh-foot>.fsh-count-n{grid-column:2;order:0;height:var(--fw-ctl-h,1.75rem);width:auto;min-width:56px}
.fsh .fsh-foot>.fsh-next-line{order:1}
@container fim (max-width:899px){
  .fsh .fsh-foot{display:grid;grid-template-columns:auto minmax(0,1fr) auto}
  .fsh .fsh-foot>.fw-sheetbtns{grid-column:1;order:0}
  .fsh .fsh-foot>.fw-generate{grid-column:2;order:0}
  .fsh .fsh-foot>.fsh-count-n{grid-column:3;order:0}
  .fsh .fsh-foot>.fsh-next-line{grid-column:1/-1;order:1}
}
/* Lane p8-vid (VID-109): the line never cuts a fact; when queue word, source take and frame do not fit it breaks to a second line. */
.fsh-next-line{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:0;margin:0;min-width:0;height:auto;white-space:normal;color:var(--fw-t2);font-size:var(--fw-fs,.75rem)}
.fsh-nl-g{display:contents}
.fsh-nl-a{flex:0 1 auto;min-width:0;overflow-wrap:normal;font-variant-numeric:tabular-nums}
.fsh-nl-d{white-space:pre}
.fsh-nl-a[data-row-start=true]>.fsh-nl-d{display:none}
.fsh-nl-a.is-join::before{content:' · ';white-space:pre}
.fsh-nl-a.is-join[data-row-start=true]::before{content:none}
.fsh-nl-s{position:absolute;opacity:0;pointer-events:none;white-space:pre}
.fsh-next-line>.fw-meta-lock{margin-inline:6px}
/* Lane w10-video item 7: polish. Pictures square; controls of the Continue trim >= 24 px; the source meta line AA. */
.fsh .fsh-work video,.fsh .fsh-work video *,.fsh .fsh-work :has(>video){border-radius:0!important}
.fsh .fsh-work-in.is-continue :is(button,input,select,[role=slider]){min-height:var(--fw-ctl-h-sm)}
.fsh .fsh-work-in.is-continue :is([class*="h-6"],[class*="h-4"],[class*="h-5"],[class*="h-[22px]"]):is(button,[role=slider]){min-height:var(--fw-ctl-h-sm);min-width:24px}
.fsh .fsh-work-in.is-continue input[type=range]{height:var(--fw-ctl-h-sm)}
.fsh .fsh-cont-src .fw-asset-hint,.fsh [data-testid=fsh-cont-src] .fw-asset-hint{color:var(--fw-t1);font-size:var(--fw-fs,.75rem)}
`

export { FSH_CSS };
