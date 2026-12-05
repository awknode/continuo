// Timeline module styles. Hermes workstation tokens (--fw-*), pictures square,
// controls 2-4 px radius, text >= 13 px, controls >= 24 px.
import { FW_TOKENS } from "../../shared/ui/theme.js";
import { SEL } from "./sel-look.js";

const TIMELINE_CSS = `
.tlv{${FW_TOKENS};container-type:inline-size;container-name:tlv;position:relative;display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;overflow:hidden;background:var(--fw-s1);color:var(--fw-t2);font:400 var(--fw-fs,.75rem)/var(--fw-lh,1rem) var(--fw-font);font-variant-numeric:tabular-nums;outline:none}
.tlv:focus-visible{box-shadow:inset 0 0 0 2px var(--fw-accent-ring)}
.tlv-monitor{position:relative;flex:1 1 auto;min-height:120px;display:flex;align-items:center;justify-content:center;background:var(--fw-s0);overflow:hidden}
.tlv-frame{position:relative;background:#000;overflow:hidden}
.tlp-layer{position:absolute;inset:0}
.tlp-media{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}
.tlp-note{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:4px 10px;background:color-mix(in srgb,var(--ui-red,#e75e78) 18%,var(--ui-bg-chrome,#15171a));color:var(--ui-text-primary,#f4f4f6);font-size:var(--fw-fs,.75rem);border-radius:2px;white-space:nowrap}
.tlp-audio{display:none}
.tlv-bar{display:flex;align-items:center;gap:12px;flex:0 0 auto;min-width:0;height:var(--fw-bar-h,36px);box-sizing:border-box;padding:0 8px;border-bottom:1px solid var(--fw-line);background:var(--fw-s1)}
.tlv-bar .fw-undoredo{margin-left:-8px} /* directly after the name (4 px), like Image's doc head */
.tlv-bar>.tlv-frl+.tlv-fr{margin-left:-8px}
.tlv-tc{font:600 var(--fw-fs-title,.875rem)/1 var(--fw-font);font-variant-numeric:tabular-nums;color:var(--fw-t1);letter-spacing:.02em;white-space:nowrap}
.tlv-fr{color:var(--fw-t3);white-space:nowrap}
.tlv-frl{color:var(--fw-t3);white-space:nowrap} /* w35-ui item 14 (critic run 2 #20, "Frame0 f"): 12 px bar gap - 8 px = 4 px between label and number */
.tlv-sel{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t2)}
/* The edit readout is its own field: a rule and air after the playhead frame ("0 f" never runs into it). */
.tlv-sel:not(:empty){margin-left:4px;padding-left:10px;border-left:1px solid var(--fw-line-2)}
.tlv-bar .fw-btn{height:28px;flex:none}
/* The bar's buttons keep their labels whole ("Deliver" never becomes "De…"); the selection readout gives way. */
.tlv-bar .fw-btn-t{white-space:nowrap}
.tlv-bar .fw-btn-icon{width:28px}
.tlv-spacer{flex:1 1 auto}
.tlv-zoom{color:var(--fw-t3);white-space:nowrap;min-width:0;flex:none}
/* The cut-name selector (lane p5e-cut): a framed value field with a chevron, its width follows the name, capped. */
.tlv-bar .tlv-cutname{display:inline-flex;align-items:center;gap:4px;max-width:180px;min-width:0;flex:none;padding:0 6px 0 8px}
.tlv-cutname-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tlv-cutname-chev{width:12px;height:var(--tlv-chev,.75rem);flex:none;color:var(--fw-t3)}
.tlv-hermes{display:flex;align-items:center;gap:8px;flex:0 0 auto;min-height:32px;padding:3px 8px;background:color-mix(in srgb,var(--ui-purple,#9e94d5) 14%,var(--fw-s2));border-bottom:1px solid var(--fw-line);color:var(--fw-t1)}
.tlv-hmark{flex:none}
.tlv-htext{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tlv-hermes .fw-btn{flex:none;height:26px;padding:0 10px}
.tlv-hermes .fw-btn-icon{width:26px;padding:0}
.tlv-herr{color:var(--fw-err)}
.tlv-note{background:var(--fw-s2)}
.tlv-note[data-kind=conflict]{background:color-mix(in srgb,var(--fw-warn) 14%,var(--fw-s2))}
/* w8-agent: a refusal is read whole (it says the edit did not land), wrapping in a narrow pane. */
.tlv-note .tlv-htext{white-space:normal;overflow-wrap:anywhere}
.tlv-mnothing{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:calc(100% - 24px);color:var(--fw-t2);font-size:var(--fw-fs,.75rem);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.tlv-mlabel{position:absolute;left:8px;top:8px;max-width:calc(100% - 16px);padding:2px 6px;background:color-mix(in srgb,var(--fw-s0) 72%,transparent);color:var(--fw-t1);border-radius:var(--fw-r1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none}
.tlv-split{position:relative;flex:0 0 auto;margin:-24px 0 -4px;z-index:3;height:var(--fw-ctl-h);cursor:row-resize;touch-action:none;outline:none}
.tlv-split::before{content:"";position:absolute;left:0;right:0;bottom:5px;border-top:2px solid transparent}
.tlv-split::after{content:"";position:absolute;left:50%;width:32px;margin-left:-16px;bottom:9px;border-top:2px solid var(--fw-line-2);border-bottom:2px solid var(--fw-line-2);padding-top:2px}
.tlv-split:hover::before,.tlv-split:focus-visible::before{border-top-color:var(--fw-accent)}
.tlv-tracks{position:relative;flex:0 0 auto;display:grid;grid-template-columns:88px minmax(0,1fr);min-width:0;background:var(--fw-s1)}
.tlv-tracks.is-ro{grid-template-columns:72px minmax(0,1fr)}
.tlv-tracks.is-ro .tlv-scroll{grid-column:2}
.tlv-ronames{display:flex;flex-direction:column;border-right:1px solid var(--fw-line);background:var(--fw-s2)}
.tlv-roname{display:flex;align-items:center;padding:0 8px;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);font-weight:600;border-bottom:1px solid var(--fw-line);box-sizing:border-box;overflow:hidden;white-space:nowrap;user-select:none}
.tlv-heads{display:flex;flex-direction:column;border-right:1px solid var(--fw-line);background:var(--fw-s2)}
.tlv-head{display:flex;align-items:center;gap:2px;padding:0 2px 0 8px;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);font-weight:600;border-bottom:1px solid var(--fw-line);box-sizing:border-box;overflow:hidden;white-space:nowrap}
.tlv-head-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The music lane is tall: its name stands above its lock / mute toggles, whole ("Music" beside two toggles would cut to "M…"). */
.tlv-head[data-row=music]{flex-direction:column;align-items:flex-start;justify-content:center;gap:2px}
.tlv-head[data-row=music] .tlv-head-t{flex:none;max-width:100%}
.tlv-togs{display:flex;flex:none}
.tlv .tlv-tog{display:inline-grid;place-items:center;width:var(--fw-ctl-h);height:var(--fw-ctl-h);padding:0;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3);cursor:pointer}
.tlv .tlv-tog:hover{color:var(--fw-t1);background:var(--fw-s3)}
.tlv .tlv-tog[aria-pressed=true],.tlv .tlv-tog[aria-pressed=true]:hover{${SEL}}
.tlv .tlv-tog:focus-visible{outline:2px solid var(--fw-accent);outline-offset:-2px}
.tlv-menu{min-width:220px;max-width:280px;overflow-y:auto;box-sizing:border-box}
/* the menu items as in the workstation (that rule is scoped to .fw) */
.tlv .fw-menu-i{display:flex;align-items:center;gap:12px;height:var(--fw-ctl-h);padding:0 10px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:default}
.tlv .fw-menu-i:hover:not([aria-disabled=true]),.tlv .fw-menu-i:focus-visible{background:var(--fw-sel-bg);outline:none}
.tlv .fw-menu-i[aria-disabled=true]{color:var(--fw-t3);font-weight:400;cursor:not-allowed}
/* destructive items: the system's danger tone (fw-btn-danger / Shoot's fsm-mi.is-danger) */
.tlv .fw-menu-i.is-danger:not([aria-disabled=true]){color:var(--fw-err)}
.tlv-menu-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tlv-lanes[data-drop="1"]{outline:2px dashed var(--fw-accent);outline-offset:-2px}
.tlv-lanes{position:relative;min-width:0;overflow:hidden;cursor:default;touch-action:none}
.tlv-canvas{display:block}
.tlv-scroll{grid-column:2;height:14px;overflow-x:auto;overflow-y:hidden}
.tlv-scroll>div{height:1px}
/* The playhead line never covers a clip edge: only its head in the ruler takes the pointer (13 x 28). */
.tlv-ph{position:absolute;top:0;width:13px;margin-left:-6px;outline:none;z-index:2;pointer-events:none}
.tlv-ph-grab{position:absolute;left:0;top:0;width:13px;height:var(--fw-ctl-h);cursor:ew-resize;pointer-events:auto}
.tlv-ph::before{content:"";position:absolute;left:5px;top:0;bottom:0;width:2px;background:var(--ui-red,#e75e78)}
.tlv-ph::after{content:"";position:absolute;left:0;top:0;width:13px;height:13px;background:var(--ui-red,#e75e78);clip-path:polygon(0 0,100% 0,100% 55%,50% 100%,0 55%)}
.tlv-ph:focus-visible::before{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.tlv-empty-ic{width:32px;height:32px;color:var(--fw-t3)}
.tlv-empty{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}
.tlv-drophint-row{position:absolute;left:0;right:0;display:flex;padding:4px;box-sizing:border-box;pointer-events:none}
.tlv-drophint{flex:1 1 auto;min-width:0;display:flex;align-items:center;justify-content:center;gap:12px;border:1px dashed var(--fw-line-2);border-radius:var(--fw-r1);color:var(--fw-t3);overflow:hidden;white-space:nowrap}
.tlv-drophint-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.tlv-drophint .fw-btn{flex:none;pointer-events:auto}
.tlv-empty h2{margin:0;font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--fw-t1)}
.tlv-err{padding:6px 10px;color:var(--fw-err)}
@container tlv (max-width:620px){
  .tlv-bar{gap:12px;padding:0 4px}
  .tlv-tc{font-size:var(--fw-fs-title,.875rem)}
}
`

export { TIMELINE_CSS }
