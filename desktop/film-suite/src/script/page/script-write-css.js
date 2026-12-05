// The Script page Write's styles (moved out of script-write.js by lane p5c-scr to keep the module under 800 lines).
// The toolbar mirrors the Image bar (.fw-bar, .fw-btn ghost/field/icon of shared/ui/styles/workstation.js), scoped to
// .fss2-top because the Script page does not load FW_CSS.
const SCRIPT_WRITE_CSS = `
.fss2{container:fss2/inline-size;--fss2-strip-h:36px}
.fss2-write{flex:1 1 auto;display:grid;grid-template-columns:var(--fss2-dock-w,240px) minmax(0,1fr) var(--fss2-insp-w,260px);grid-template-rows:auto minmax(0,1fr) auto;min-height:0;min-width:0;position:relative}
.fss2-strip{grid-column:2;grid-row:3;position:relative;display:flex;gap:12px;align-items:flex-start;min-width:0;overflow-x:auto;overflow-y:hidden;padding:8px 12px;border-top:1px solid var(--fw-line);background:var(--ui-bg-chrome,transparent)}
/* Decision 17 (SCR-070): the act label sits above its cells without widening the group; placeActLabels() moves it
   past the previous label and sets its room (full name, or the shorter of two colliding names with an ellipsis). */
.fss2-strip-act{position:relative;display:flex;flex-direction:column;gap:2px;flex:none;min-width:0;padding-top:calc(1rem + 2px)}
.fss2-strip-actl{position:absolute;top:0;left:0;font-size:var(--fw-fs-meta,.6875rem);line-height:1rem;color:var(--ui-text-secondary);white-space:nowrap;width:max-content;overflow:hidden;text-overflow:ellipsis}
.fss2-strip-row{display:flex;gap:4px}
.fss2-strip-cell{position:relative;flex:none;display:block;padding:0;border:0;background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);cursor:pointer}
.fss2-strip-cell:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-strip-frame{display:block;width:100%;height:var(--fss2-strip-h);overflow:hidden;background:var(--fw-track);border-radius:0;box-sizing:border-box}
/* Maintainer review (decision 13 revised, SCR-067): a cell without picture is a filled neutral tile in the track tone; dashed marks only a drop target. */
.fss2-strip-cell.is-empty .fss2-strip-frame{background:var(--fw-track)}
.fss2-strip-cell:hover{background:var(--fw-hover)}
.fss2-strip-cell.is-on{background:var(--fw-row-sel);box-shadow:inset 0 -2px 0 var(--fw-tab-line)}
.fss2-strip-cell.is-on .fss2-strip-frame{background:color-mix(in srgb,var(--ui-base) 22%,var(--ui-bg-chrome))}
/* Multi-select (Hermes look A: a neutral fill + underline, never accent); a drop target shows where the scenes land
   (decision 13: dashed only while dragging). */
.fss2-strip-cell.is-sel{background:var(--fw-row-sel);box-shadow:inset 0 -2px 0 var(--fw-tab-line)}
.fss2-strip-cell.is-sel .fss2-strip-frame{background:color-mix(in srgb,var(--ui-base) 22%,var(--ui-bg-chrome))}
.fss2-strip-cell.is-drop-before{box-shadow:inset 2px 0 0 var(--fw-tab-line)}
.fss2-strip-cell.is-drop-after{box-shadow:inset -2px 0 0 var(--fw-tab-line)}
.fss2-strip-label{display:block;padding:2px 2px 0;line-height:1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;color:var(--ui-text-primary)}
.fss2-strip-place{color:var(--ui-text-primary)}
/* A cell too narrow for a word of its place shows its number only (never "13…"); the tooltip has the heading. */
.fss2-strip-cell{container-type:inline-size}
@container (max-width: 52px){.fss2-strip-place{display:none}}
.fss2-strip-frame .fss2-shot-img{width:100%;height:100%;object-fit:cover}
.fss2-strip-cell:hover .fss2-strip-frame{outline:1px solid var(--fw-line-strong)}
.fss2-strip-num{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-top{grid-column:1/-1;display:flex;align-items:center;gap:12px;height:var(--fw-bar-h);padding:0 8px 0 12px;border-bottom:1px solid var(--fw-line);background:var(--fw-s1);min-width:0;overflow:hidden}
.fss2-top .fw-btn,.fss2-top .fw-btn:hover{box-shadow:none}
.fss2-top .fw-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:var(--fw-ctl-h);min-width:0;padding:0 12px;border-radius:var(--fw-r1);border:1px solid transparent;background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);white-space:nowrap;cursor:pointer;transition:none}
.fss2-top .fw-btn:hover:not(:disabled){background:var(--fw-hover);color:var(--fw-t1)}
.fss2-top .fw-btn:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-top .fw-btn-icon{width:var(--fw-ctl-h);padding:0;color:var(--fw-t1)}
.fss2-top .fw-btn-field{background:var(--fw-s0);border-color:var(--fw-line-2);color:var(--fw-t1);font-weight:400;box-shadow:var(--dt-input-inset,none)}
.fss2-top .fw-btn-field:hover:not(:disabled){background:var(--fw-s0);border-color:color-mix(in srgb,var(--ui-base) 26%,transparent)}
.fss2-top .fw-btn[aria-pressed=true],.fss2-top .fw-btn[aria-expanded=true]{background:var(--fw-press);color:var(--fw-t1)}
.fss2-top .fw-ic{flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fss2-lead{display:flex;align-items:baseline;gap:8px;min-width:0;flex:0 1 auto;overflow:hidden}
.fss2-lead>.fss2-count{white-space:nowrap}
.fss2-grp{display:flex;align-items:center;gap:2px;flex:none}
.fss2-top .fw-btn-icon .fw-ic{width:1rem;height:1rem}
.fss2-top .fw-btn:disabled{background:transparent;color:var(--ui-text-secondary);opacity:.4}
.fss2-top .fw-btn-ghost:not(.fw-btn-icon){padding:0 8px;font-weight:400;color:var(--ui-text-primary)}
.fss2-menu-btn{gap:4px}
.fss2-chev{width:.875rem;height:.875rem;color:var(--ui-text-secondary)}
.fss2-elem{justify-content:space-between;gap:6px;padding:0 6px 0 10px}
.fss2-elem-v{display:inline-grid;text-align:left}
.fss2-elem-t{grid-area:1/1;white-space:nowrap}
.fss2-elem-t.is-ghost{visibility:hidden}
.fss2-elem-t.is-ghost::before{content:attr(data-label)}
.fss2-more{display:none}
.fss2-pop-grp{display:flex;flex-direction:column}
.fss2-page-name{font-weight:600;color:var(--ui-text-primary);white-space:nowrap}
.fss2-quiet{color:var(--ui-text-secondary)}
.fss2-desk .cm-content{box-shadow:0 0 0 1px var(--fw-line-strong)}
.fss2-insp-pane{display:flex;flex-direction:column;gap:6px;min-width:0}
.fss2-ilist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;min-width:0}
.fss2-ishot{display:grid;grid-template-columns:48px auto minmax(0,1fr);align-items:center;gap:6px;width:100%;min-height:var(--fw-ctl-h);padding:2px 4px 2px 0;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fss2-ishot:hover{background:var(--fw-hover,var(--fw-row-sel))}
.fss2-ishot:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-ishot-frame{display:block;width:48px;aspect-ratio:16/9;overflow:hidden;background:var(--fw-track);border-radius:0}
.fss2-ishot-frame.is-empty{display:flex;align-items:center;justify-content:center;color:var(--fw-t3,var(--ui-text-secondary))}
.fss2-ishot-frame.is-empty .fw-ic{width:.75rem;height:.75rem}
.fss2-ishot-num{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-ishot-label,.fss2-line-text,.fss2-hl{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* w39-words: a History label takes the row's room so its whole-word fit measures the width it may use. */
.fss2-hist .fw-hrow-what.fss2-hl{flex:1 1 auto}
.fss2-iline{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px;align-items:baseline;min-height:var(--fss2-row);color:var(--ui-text-primary)}
.fss2-line-who{font-size:var(--fw-fs-meta,.6875rem);font-weight:600;color:var(--ui-text-secondary)}
.fss2-hrow{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px;align-items:center;min-height:var(--fss2-row);color:var(--ui-text-primary)}
.fss2-who{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
/* Maintainer review (SCR-068, board E21): the document title is set apart from the page name by tone (secondary, regular weight). */
.fss2-title{font-weight:400;color:var(--ui-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.fss2-note{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fss2-gap{flex:1 1 auto}
.fss2-btn[aria-pressed="true"],.fss2-btn[aria-pressed="true"]:hover:not(:disabled){background:var(--fw-press);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fss2-menu{position:relative}
.fss2-pop{position:absolute;right:0;top:calc(100% + 4px);z-index:5;display:flex;flex-direction:column;min-width:180px;padding:4px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r2);background:var(--fw-row-sel);box-shadow:var(--fw-shadow)}
.fss2-item{height:var(--fw-ctl-h);padding:0 10px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fss2-item:hover,.fss2-item:focus-visible{background:var(--fw-hover,var(--fw-track))}
.fss2-item:disabled{color:var(--ui-text-secondary);cursor:default}
.fss2-item-row{display:flex;align-items:center;justify-content:space-between;gap:16px}
.fss2-key,.fss2-check{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-check{min-width:1em;text-align:right}
.fss2-pop-label{padding:6px 10px 2px;font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
/* Unlock scene numbers? (decision 17): asks once, in the menu's place. */
.fss2-ask{width:240px;padding:10px 12px 8px;gap:2px}
.fss2-ask-t{font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--ui-text-primary)}
.fss2-ask-m{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
.fss2-ask-b{display:flex;justify-content:flex-end;gap:4px;margin-top:8px}
.fss2-pop-left{right:auto;left:0}
.fss2-narrow,.fss2-top .fss2-narrow{display:none}
.fss2-scenes{grid-column:1;grid-row:2/4;flex:none;min-width:0;background:var(--ui-bg-chrome,transparent)}
.fss2-act-btn{display:flex;align-items:center;gap:4px;width:100%;min-height:var(--fw-ctl-h-sm);padding:0;margin:0;border:0;border-radius:var(--fw-r1);background:transparent;color:inherit;font:inherit;letter-spacing:inherit;text-transform:inherit;text-align:left;cursor:pointer}
.fss2-act-btn:hover{background:var(--fw-hover)}
.fss2-act-btn:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-act-chev{flex:none;width:.875rem;height:.875rem;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fss2-act{padding:6px 6px 2px;font-size:var(--fw-fs-meta,.6875rem);font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--ui-text-secondary)}
.fss2-aside{display:flex;align-items:center;min-height:var(--fss2-row);padding:0 12px 0 40px;color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem)}
.fss2-list li.is-drop-before{box-shadow:inset 0 2px 0 var(--dt-ring,var(--ui-accent))}
.fss2-list li.is-drop-after{box-shadow:inset 0 -2px 0 var(--dt-ring,var(--ui-accent))}
.fss2-desk{grid-column:2;grid-row:2;min-width:0;min-height:0;padding:0;overflow:hidden;display:block;--fss2-desk:color-mix(in srgb,var(--ui-base) 8%,var(--ui-bg-chrome));--fss2-paper:var(--ui-bg-editor,var(--fw-track));background:var(--fss2-desk)}
/* The page is a sheet on a desk (charter Script decision 12, board E21): the desk a step toward the theme's ink, the
   paper a step away from it (dark: darker than the desk; light: white on grey), pixel Δ >= 12 in both themes. */
@supports (color:oklch(from red calc(1 - round(l)) 0 0)){.fss2-desk{--fss2-paper:color-mix(in srgb,oklch(from var(--ui-base) calc(1 - round(l)) 0 0) 45%,var(--ui-bg-chrome))}}
.fss2-desk .sp-editor{height:100%;--sp-paper:var(--fss2-paper);--sp-desk:var(--fss2-desk);--sp-gap:1.5rem;--sp-hint:var(--ui-text-secondary);
  /* The desk shows beside the sheet too (decision 12): the page fits 100cqw - 3rem instead of - 1rem (editor/index.js); the
     60ch text block, its line and page breaks are unchanged (ch units), only the scale and the margins follow. */
  --sp-font:max(12px,min(1rem,calc((100cqw - 3rem) / 51)));--sp-ml:clamp(2ch,calc((100cqw - 3rem - 60ch) * .6),15ch);--sp-mr:clamp(2ch,calc((100cqw - 3rem - 60ch) * .4),10ch)}
/* Decision 15: never less than 2ch of paper inside each text edge (the 60ch block + 4ch = 461 px at 12 px Courier);
   the grid gives way before the sheet does (container queries below), so the desk keeps >= 12 px on both sides. */
.fss2-desk .sp-editor[data-page-size="a4"]{--sp-mr:clamp(2ch,calc((100cqw - 3rem - 60ch) * .4),7.7ch)}
.fss2-desk .sp-editor .sp-status{font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fss2-insp{grid-column:3;grid-row:2/4;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;padding:0;border-left:1px solid var(--fw-line)}
.fss2-insp-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.fss2-insp-t{font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--ui-text-primary)}
.fss2-label{margin-top:8px;font-size:var(--fw-fs-meta,.6875rem);font-weight:600;color:var(--ui-text-secondary)}
.fss2-summary{width:100%;min-height:var(--fw-ctl-h);field-sizing:content;resize:none;padding:5px 6px;margin:0 -6px;box-sizing:content-box;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);line-height:1rem;overflow-y:auto}
.fss2-insp .fss2-summary:hover{--fss2-sum-b:var(--fw-line-2,var(--fw-line-strong))}
.fss2-insp .fss2-summary:focus{--fss2-sum-b:var(--fw-line-strong);--fss2-sum-bg:var(--fw-s0,transparent)}
.fss2-label-row{display:flex;align-items:baseline;gap:4px;margin-top:8px;font-size:var(--fw-fs-meta,.6875rem)}
.fss2-label-row>.fss2-label{margin-top:0}
.fss2-label-n{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-insp-num{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-insp-h>.fss2-count{flex:none;white-space:nowrap}
.fss2-summary:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-names{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.fss2-name{display:inline-flex;min-width:0;max-width:100%}
.fss2-chip{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:100%;height:var(--fw-ctl-h-sm);padding:0 8px;border:0;border-radius:var(--fw-r1);background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fss2-chip:hover{background:var(--fw-hover)}
.fss2-chip:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-name[data-picture] .fss2-chip{padding-left:0}
.fss2-chip .fss2-pic{width:var(--fw-ctl-h-sm);height:var(--fw-ctl-h-sm)}
.fss2-place-ic{display:inline-flex;color:var(--ui-text-secondary)}
.fss2-place-ic .fw-ic{width:.875rem;height:.875rem;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fss2-pic{display:inline-block;width:var(--fw-ctl-h);height:var(--fw-ctl-h);overflow:hidden;background:var(--fw-track)}
.fss2-pic-img{width:100%;height:100%;object-fit:cover;display:block;border-radius:0}
.fss2-muted{margin:0;color:var(--ui-text-secondary)}
.fss2-shots{grid-column:2;grid-row:2;position:relative;min-width:0;min-height:0;overflow:hidden;pointer-events:none;z-index:1}
.fss2-shot{position:absolute;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:0;border:0;background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);text-align:left;pointer-events:auto}
button.fss2-shot{cursor:pointer}
button.fss2-shot:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-shot-frame{display:block;width:100%;aspect-ratio:16/9;overflow:hidden;background:var(--fw-track);border-radius:0}
.fss2-shot-img{width:100%;height:100%;object-fit:cover;display:block;border-radius:0}
.fss2-shot .fss2-shot-num{position:absolute;left:0;top:0;pointer-events:none}
.fss2-shot.is-empty{width:100%}

/* w20-plan (planning board round 2 panel 1): an empty shot is a calm solid tile, never dashed, never an outline to fill. */
.fss2-shot.is-empty>.fss2-shot-frame,.fss2-shot.is-empty>button.fss2-frame{border:0;background:var(--fw-track);box-sizing:border-box}
button.fss2-frame{display:flex;align-items:center;justify-content:center;padding:0;margin:0;color:var(--ui-text-secondary);font:inherit;cursor:pointer}
button.fss2-frame:hover{color:var(--ui-text-primary);border-color:var(--ui-text-secondary)}
button.fss2-frame:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-plus{font-size:var(--fw-fs-title,.875rem);line-height:1}
.fss2-shot-num{display:inline-flex;align-items:center;min-height:var(--fw-ctl-h-sm);padding:0 6px;border-radius:var(--fw-r1,2px);background:var(--fw-row-sel);color:var(--ui-text-primary);font-variant-numeric:tabular-nums}
/* w33-design GEM-210 (a): narrow = a real 28 px square thumbnail with the number on it, never a squeezed sliver. */
.fss2-shots.is-compact .fss2-shot{width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem)}
.fss2-shots.is-compact .fss2-shot-frame{flex:none;width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem);aspect-ratio:auto}
.fss2-shots.is-compact .fss2-shot-num{position:absolute;left:0;right:0;bottom:0;top:auto;min-width:0;min-height:0;padding:0 2px;justify-content:center;font-size:var(--fw-fs-meta,.6875rem);line-height:1.25;background:color-mix(in srgb,var(--ui-bg-chrome) 78%,transparent)}
/* Narrow: an empty shot is its solid tile with the number inside (the + needs more room than 28 px). */
.fss2-shots.is-compact .fss2-shot.is-empty .fss2-shot .fss2-shot-num,.fss2-shots.is-compact .fss2-shot.is-empty>.fss2-shot-num{background:transparent;inset:0;justify-content:center}
.fss2-shots.is-compact .fss2-plus{display:none}
.fss2-write.is-focus{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.fss2-write.is-focus>.fss2-top,.fss2-write.is-focus>.fss2-scenes,.fss2-write.is-focus>.fss2-insp{display:none}
.fss2-write.is-focus>.fss2-desk{grid-column:1;grid-row:1}
/* Decision 15, the order of giving way: the sheet needs 461 px (60ch + 2ch paper each side at 12 px Courier) + 2 x 12 px
   desk + a scrollbar = ~501 px. Three columns (240 + 260) therefore only from 1040 px; below that the inspector is a
   drawer (the bar's "Scene inspector" button), at <= 900 px the scene list too. */
.fss2-top .fss2-insp-btn{width:var(--fw-ctl-h);padding:0;color:var(--fw-t1)}
.fss2-top .fss2-insp-btn .fw-ic{width:1rem;height:1rem}
@container fss2 (max-width: 1039px){
  .fss2-write{grid-template-columns:var(--fss2-dock-w,240px) minmax(0,1fr)}
  .fss2-insp{display:none}
  .fss2-top .fss2-insp-btn{display:inline-flex;flex:none}
  .fss2-write.is-scene>.fss2-insp{display:flex;flex-direction:column;grid-column:2;grid-row:2;position:relative;z-index:4;width:min(85%,320px);min-height:0;box-shadow:var(--fw-shadow);background:var(--ui-bg-chrome);justify-self:end;border-left:1px solid var(--fw-line-strong)}
}
@container fss2 (max-width: 900px){
  .fss2-write{grid-template-columns:minmax(0,1fr)}
  .fss2-desk,.fss2-shots,.fss2-strip{grid-column:1}
  .fss2-narrow,.fss2-top .fss2-narrow{display:inline-flex}
  .fss2-scenes,.fss2-insp{display:none}
  /* Drawers share the page's grid cell (row 2), so they start exactly under the toolbar. */
  .fss2-write.is-scenes>.fss2-scenes,.fss2-write.is-scene>.fss2-insp{display:flex;flex-direction:column;grid-column:1;grid-row:2;position:relative;z-index:4;width:min(85%,320px);min-height:0;box-shadow:var(--fw-shadow);background:var(--ui-bg-chrome)}
  .fss2-write.is-scenes>.fss2-scenes{justify-self:start;border-right:1px solid var(--fw-line-strong)}
  .fss2-write.is-scene>.fss2-insp{justify-self:end;border-left:1px solid var(--fw-line-strong)}
  .fss2-top .fss2-count{display:none}
  .fss2-top .fss2-wide{display:none}
  .fss2-top .fss2-more{display:flex}
  .fss2-top{padding:0 6px}
  .fss2-top .fss2-narrow{padding:0 6px;flex:none}
  .fss2-top .fss2-menu{flex:none}
  .fss2-top .fss2-title{flex:0 1 auto;min-width:2em}
}
`

// After the shared block rules (script-write.js), so the Script layout rules below win at equal specificity.
const INSPECTOR_SCRIPT_CSS = `
/* GEM-088 (board D-1 Tafel 4a): the Script inspector on the shared blocks (fw-ins, fw-dtabs, fw-sec; the block rules
   come from FW_CSS through INSPECTOR_BLOCKS_CSS, scoped to .fss2-insp). Only the Script content is laid out here. */
.fss2-insp>.fw-ins{flex:1 1 auto;background:transparent}
.fss2-insp .fss2-insp-pane{gap:0}
.fss2-insp .fw-ins-head .fss2-insp-t{font:inherit;color:inherit}
.fss2-insp .fw-ins-meta>.fss2-count{white-space:nowrap}
.fss2-insp .fw-sec-b>.fss2-summary{margin:0;width:auto;box-sizing:border-box;padding:5px 6px}
.fss2-insp .fss2-ilines{font-size:var(--fw-fs,.75rem)}
.fss2-insp .fss2-ilines>.fss2-iline{display:contents}
.fss2-insp .fss2-ilines .fss2-line-who{font-size:var(--fw-fs-meta,.6875rem);font-weight:600;line-height:var(--fw-lh,1rem)}
.fss2-insp .fss2-ilines .fss2-line-text{white-space:normal;text-overflow:clip;display:block;overflow:hidden;line-height:var(--fw-lh,1rem)}
.fss2-insp .fw-dock-hide{display:inline-flex}
/* w17-pgem (SCR-076): Script sections carry at most one head action (Summary's reset): the action column reserves one
   28 px slot, as Cut reserves its one (timeline-inspector.js), so "3 · 1 place" stands whole at 260 px. */
.fss2-insp .fw-ins .fw-sec-gap{width:28px}
/* GEM-086 (board D-1 Tafel 1 H1, Cut's History tab): the rows share one set of columns (subgrid of the list), so the
   text starts on one x and the time ends on one edge whether a row offers Undo, Restore or nothing. */
.fss2-insp .fss2-hist{display:grid;grid-template-columns:.875rem minmax(0,1fr) auto auto;padding:4px 8px}
/* display: once another page has loaded FW_CSS, its .fw-hist > li (flex) outranks .fw-hrow (bench, install of d31433f8). */
.fss2-insp .fss2-hist>.fw-hrow{display:grid;grid-column:1/-1;grid-template-columns:subgrid}
/* w17-pgem (SCR-075): hidden from 1040 px, the sheet takes the inspector's column; the bar's icon brings it back. */
.fss2-write.no-insp{grid-template-columns:var(--fss2-dock-w,240px) minmax(0,1fr)}
.fss2-write.no-insp>.fss2-insp{display:none}
.fss2-write.no-insp .fss2-top .fss2-insp-btn{display:inline-flex;flex:none}
`

export { INSPECTOR_SCRIPT_CSS, SCRIPT_WRITE_CSS };
