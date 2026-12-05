import { FW_CSS } from "../shared/ui/theme.js";
// Layout of the planning layer on the Script page (lane w20-plan; board round 2 panels 1-3, 4/5/10; DESIGN.md
// "Planning layer"). Positions and sizes only; colours, borders, radii and type come from the tokens/blocks.
// The Script page does not load FW_CSS (GEM-088): the blocks the planning layer uses (segmented control in the bar;
// rows, labels, selects and number fields in the inspector) take their FW_CSS rules unchanged, scoped to the bar and the
// inspector, exactly as script-write.js takes the inspector's tab/section rules. Used, never restyled (DESIGN.md §3 rule 1).
const scoped = (re, scope) => FW_CSS.split('\n').filter(line => re.test(line))
  .map(line => { const at = line.indexOf('{'); return line.slice(0, at).split(',').map(x => scope + x.trim()).join(',') + line.slice(at) }).join('\n')
const PLANNING_BLOCKS_CSS = scoped(/^\.fw-seg\b[^{]*\{[^}]*\}$/, '.fss2-top ') + '\n' + scoped(/^\.fw-(prow|pctl|lbl|select|num)\b[^{]*\{[^}]*\}$/, '.fss2-insp ')
const PLANNING_CSS = PLANNING_BLOCKS_CSS + `
.fss2-top .fpl-views{flex:none;margin-left:12px;position:relative;padding:0;gap:0}
/* In the bar the segments stand at the bar's one control height (28, like Element and the icons): track without inset. */
.fss2-top .fpl-views>button{height:var(--fw-ctl-h);min-height:var(--fw-ctl-h)}
/* The title gives way before the view switch (the switch is a control; the title has its tooltip). */
.fss2-top .fss2-lead{flex:0 1 auto;min-width:0}
.fpl-board{grid-column:2;grid-row:2;min-width:0;min-height:0;overflow:auto;padding:12px 16px 24px;display:flex;flex-direction:column;gap:20px;background:var(--ui-bg-chrome)}
.fpl-board[hidden]{display:none}
.fss2-desk[hidden]{display:none}
.fpl-scene{display:flex;flex-direction:column;gap:8px;min-width:0}
.fpl-scene-h{display:flex;align-items:baseline;gap:8px;min-width:0;min-height:var(--fw-ctl-h-sm);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem)}
.fpl-scene-n{font-weight:600;font-variant-numeric:tabular-nums;flex:none}
.fpl-scene-t{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpl-scene-m{color:var(--ui-text-secondary);flex:none;font-variant-numeric:tabular-nums}
.fpl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:12px;align-items:start;min-width:0}
.fpl-card{display:flex;flex-direction:column;gap:4px;min-width:0;padding:0;margin:0;border:0;background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer;position:relative}
.fpl-card:focus-visible{outline:2px solid var(--fw-accent-ring,var(--ui-accent));outline-offset:2px}
.fpl-card.is-sel .fpl-frame{box-shadow:0 0 0 2px var(--ui-text-primary)}
.fpl-card.is-drop .fpl-frame{box-shadow:0 0 0 2px var(--fw-t2)}
.fpl-frame{position:relative;display:flex;align-items:center;justify-content:center;width:100%;aspect-ratio:16/9;overflow:hidden;background:var(--fw-track);border-radius:0;color:var(--fw-t3)}
.fpl-frame .fw-ic{width:1rem;height:1rem}
.fpl-img{width:100%;height:100%;object-fit:cover;display:block;border-radius:0}
.fpl-count{position:absolute;right:4px;bottom:4px;display:inline-flex;align-items:center;gap:2px;padding:1px 4px;line-height:var(--fw-lh,1rem);border-radius:var(--fw-r0);background:var(--fw-s3);color:var(--fw-t1);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fpl-l1{display:flex;gap:6px;align-items:baseline;min-width:0;white-space:nowrap}
.fpl-num{font-weight:600;font-variant-numeric:tabular-nums;flex:none}
.fpl-codes{color:var(--ui-text-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.fpl-l2{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ui-text-primary)}
.fpl-board.has-line{padding-top:calc(var(--fw-bar-h) + 12px)}
.fpl-add{color:var(--ui-text-secondary)}
.fpl-add-frame{background:transparent;box-shadow:inset 0 0 0 1px var(--fw-line-2);color:var(--ui-text-secondary)}
.fpl-add:hover .fpl-add-frame{background:var(--fw-hover,var(--fw-row-sel));color:var(--ui-text-primary)}
.fss2-shot-size{position:absolute;left:0;bottom:0;display:inline-flex;align-items:center;padding:0 4px;line-height:var(--fw-lh,1rem);border-radius:var(--fw-r0);background:var(--fw-row-sel);color:var(--ui-text-primary);font-variant-numeric:tabular-nums;pointer-events:none}
.fss2-shots.is-compact .fss2-shot-size{display:none}
.fpl-pics{display:flex;flex-direction:column;gap:6px}
/* w20-plan2 A3: one row per picture (thumb, role menu at full width, take-off), so the role reads in full. */
.fpl-pic{display:grid;grid-template-columns:72px minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0;font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
.fpl-pic .fpl-frame{cursor:default}
.fpl-pic .fw-select{width:100%;min-width:0}
.fpl-title-row{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto}
.fpl-title{flex:1 1 auto;min-width:0;height:var(--fw-ctl-h);box-sizing:border-box;padding:0 4px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:inherit;font:inherit;text-overflow:ellipsis}
.fpl-title:hover{border-color:var(--fw-line-2)}
.fpl-title:focus{outline:none;border-color:var(--fw-line-2);background:var(--fw-s0)}
.fpl-title[aria-invalid]{border-color:var(--fw-line-2)}
.fpl-pic-role{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpl-rows{display:flex;flex-direction:column;gap:4px}
.fpl-rows .fw-select{width:100%;min-width:0}
.fpl-lens{display:flex;gap:6px;min-width:0}
.fpl-lens .fw-select{flex:1 1 auto}
.fpl-rows .fw-prow-2>.fw-lbl{align-self:start}
.fpl-notes{width:100%;box-sizing:border-box;resize:vertical;padding:5px 6px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem)}
@container fss2 (max-width: 900px){.fpl-board{grid-column:1}.fss2-top .fpl-views{margin-left:6px}.fss2-top .fss2-lead .fss2-title{min-width:0}
  /* w20-plan2: with Previz the switch has three words; at the narrow bar they keep 4 px sides so Write · Board · Previz,
     Element, Undo/Redo, More and the inspector button stay inside 496 px (ScriptBoard top-bar step). */
  .fss2-top .fpl-views>button{padding:0 3px}
  /* w21-gatefix (W15Script 496: the merged bar overlapped "Script" with Write by 29 px): the bar's own 12 px gap
     already sets the switch apart from the name, so no extra margin; the empty spacer gives way to an auto margin
     (an empty flex item still costs one 12 px gap); the Element field keeps its words with tighter sides. */
  .fss2-top .fpl-views{margin-left:0}
  .fss2-top .fss2-gap{display:none}
  .fss2-top .fss2-gap+*{margin-left:auto}
  .fss2-top .fss2-elem{padding:0 4px 0 8px}
  .fss2-top .fss2-lead>.fss2-page-name{flex:none}}
`
export { PLANNING_CSS }
