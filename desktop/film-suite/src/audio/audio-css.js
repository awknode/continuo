import { HISTORY_ROW_CSS } from "../shared/ui/components/history-row.js";
// Audio page, Create (lane w3-audio): the look. Workstation tokens only (dark and light follow the theme).
import { FW_TOKENS } from "../shared/ui/theme.js";

const AUDIO_CSS = HISTORY_ROW_CSS + `
.aud{--aud-tick:6px;--aud-row:52px;--aud-lane:44px;--aud-facts-lh:15px;--aud-words-row:34px;--aud-ta:64px;${FW_TOKENS};--fw-insp-w:256px;container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr) var(--fw-insp-w,256px);grid-template-rows:minmax(0,1fr);height:100%;min-height:0;min-width:0;background:var(--fw-s1);color:var(--ui-text-secondary);font:400 var(--fw-fs,.75rem)/var(--fw-lh,1rem) var(--fw-font);font-variant-numeric:tabular-nums}
.aud-main{display:flex;flex-direction:column;min-width:0;min-height:0}
.aud-head{display:flex;align-items:center;flex-wrap:nowrap;gap:12px;box-sizing:border-box;height:var(--fw-bar-h);padding:0 8px;border-bottom:1px solid var(--fw-line);min-width:0;flex:none;overflow:hidden}
.aud-head>.fw-seg,.fmu-head>.fw-seg{flex:none}
.aud-line{flex:0 1 220px;min-width:120px}
.aud-status{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t3);text-align:right}
.aud-body{flex:1 1 auto;min-height:0;overflow:auto;padding:0 12px 12px}
.aud-ruler{position:sticky;top:0;z-index:2;display:grid;grid-template-columns:var(--aud-lbl,88px) minmax(0,1fr) 112px;height:var(--fw-ctl-h-sm,1.5rem);background:var(--fw-s1);border-bottom:1px solid var(--fw-line)}
.aud-ticks{position:relative;min-width:0}
.aud-tick{position:absolute;bottom:0;height:var(--aud-tick);border-left:1px solid var(--fw-line-2)}
.aud-tick>span{position:absolute;bottom:7px;left:3px;color:var(--fw-t3);white-space:nowrap}
.aud-row{display:grid;grid-template-columns:var(--aud-lbl,88px) minmax(0,1fr) 112px;align-items:center;min-height:var(--aud-row);border-bottom:1px solid var(--fw-line);position:relative;cursor:default}
.aud-row.is-take{cursor:pointer}
.aud-row.is-selected{background:var(--fw-row-sel);box-shadow:none} /* p0-fix item 3: neutral row fill, no accent */
.aud-row:focus-visible{outline:2px solid var(--fw-accent);outline-offset:-2px}
.aud-lbl{display:flex;align-items:center;gap:6px;padding-left:10px;color:var(--fw-t1);white-space:nowrap;overflow:hidden}
.aud-flag{color:var(--fw-accent);font-size:var(--fw-fs-title,.875rem)}
.aud-lane{position:relative;height:var(--aud-lane);min-width:0;overflow:hidden;border-radius:0}
.aud-lane .fsp-snd-wave{position:absolute;inset:0;color:var(--fw-t3);background:transparent}
.aud-lane .fsp-snd-svg{left:0;right:0;width:100%;top:8%;height:84%}
.aud-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(90deg,var(--fw-line) 1px,transparent 1px);background-size:var(--aud-step,25%) 100%}
/* w18-acre2: a selected take keeps its wave colour; selection is the row's neutral fill (board 2c). */
.aud-row.is-take:hover:not(.is-selected){background:var(--fw-hover)}
.aud-row.is-failed .aud-lane{background:repeating-linear-gradient(135deg,transparent 0 6px,color-mix(in srgb,var(--fw-err) 18%,transparent) 6px 8px)}
.aud-wait{position:absolute;left:0;right:0;top:50%;border-top:1px dashed var(--fw-line-2)}
.aud-run{position:absolute;inset:12px 0;border:1px dashed var(--fw-line-2);border-radius:var(--fw-r0,2px)}
.aud-fill{position:absolute;left:0;top:0;bottom:0;background:color-mix(in srgb,var(--fw-accent) 18%,transparent);border-right:2px solid var(--fw-accent)}
.aud-pct{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--fw-t1);font-weight:600}
.aud-facts{display:flex;flex-direction:column;align-items:flex-end;padding:0 8px 0 10px;color:var(--fw-t3);white-space:nowrap;line-height:var(--aud-facts-lh);min-width:0;overflow:hidden}
.aud-facts>span{max-width:100%;overflow:hidden;text-overflow:ellipsis}
.aud-facts b{color:var(--fw-t1);font-weight:600;font-size:var(--fw-fs,.75rem)}
.aud-words{display:flex;flex-wrap:wrap;gap:4px;padding:4px 0 4px 2px;min-width:0}
.aud-row.is-words{min-height:var(--aud-words-row)}
.aud-word{padding:1px 6px;border-radius:var(--fw-r0,2px);background:color-mix(in srgb,var(--ui-base) 7%,transparent);color:var(--fw-t1)}
.aud-cue{color:var(--fw-t3);font-style:italic}
.aud-words.is-timed{display:block;position:relative;align-self:stretch;margin:4px 0;padding:0;overflow:hidden}
.aud-words.is-timed .aud-word{position:absolute;top:0;bottom:0;min-width:2px;padding:0 2px;display:flex;align-items:center;overflow:hidden;white-space:nowrap;text-overflow:clip;box-shadow:inset 1px 0 0 var(--fw-accent);border-radius:0}
.aud-drop{margin:10px 0 0;padding:12px;min-height:var(--fw-ctl-h-sm);box-sizing:border-box;border:1px dashed transparent;border-radius:var(--fw-r0,2px);color:var(--fw-t3);text-align:center}
.aud-drop.is-over{border-color:var(--fw-accent);color:var(--fw-t1);background:color-mix(in srgb,var(--fw-accent) 8%,transparent)}
.aud-empty{padding:28px 12px;color:var(--fw-t3);text-align:center}
.aud-transport{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:6px 12px;border-top:1px solid var(--fw-line-2);flex:none;min-width:0}
.aud-clock{color:var(--fw-t1);white-space:nowrap}
.aud-insp{display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--fw-s2);border-left:1px solid var(--fw-line);position:relative}
.aud-insp .fw-tabs{height:var(--fw-bar-h,2.25rem);flex:none;border-bottom:1px solid var(--fw-line);padding:0 8px}
.aud-insp-b{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;padding-bottom:12px}
.aud-f{display:grid;gap:4px;min-width:0}
.aud-f-row{grid-template-columns:minmax(0,1fr) 96px;align-items:center}
.aud-f>label,.aud-k{color:var(--fw-t3);cursor:default;user-select:none}
.aud-ta{width:100%;min-height:var(--aud-ta);resize:vertical;border-radius:var(--fw-r0,2px);border:1px solid var(--fw-line-2);background:var(--fw-s0);color:var(--fw-t1);padding:6px 8px;font:inherit;font-size:var(--fw-fs,.75rem)!important;line-height:var(--fw-lh,1rem);box-sizing:border-box}
.aud-in{height:var(--fw-ctl-h);min-height:var(--fw-ctl-h-sm,1.5rem);width:100%;box-sizing:border-box;border-radius:var(--fw-r0,2px);border:1px solid var(--fw-line-2);background:var(--fw-s0);color:var(--fw-t1);padding:0 8px;font:inherit;font-size:var(--fw-fs,.75rem)!important}
.aud-why{color:var(--fw-t1);text-decoration:underline dotted;text-underline-offset:3px}
.aud-note{color:var(--fw-t3)}
.aud-err{color:var(--fw-err)}
.aud-check{display:flex;align-items:center;gap:8px;color:var(--ui-text-secondary);min-height:var(--fw-ctl-h-sm,1.5rem)}
.aud-sec-b{display:grid;gap:8px;padding:0 12px 12px;min-width:0}
.aud-sec-b .fw-pctl>.aud-in,.aud-sec-b .fw-pctl>.fw-select,.aud-sec-b .fw-pctl>.fw-seg,.aud-sec-b .fw-pctl>.aud-ta{flex:1 1 auto;width:100%;min-width:0;box-sizing:border-box}
.aud-sec-b .fw-prow-2>.fw-pctl{flex-direction:column;align-items:stretch}
.aud-v{color:var(--fw-t1);min-width:0;overflow-wrap:anywhere;padding-left:9px}
.aud-ta-s{min-height:var(--fw-ctl-h)}
.aud-words-act{display:flex;gap:4px;width:100%}
.aud-words-act>.fw-btn-secondary{flex:1 1 auto;min-width:0;white-space:nowrap}
/* w36-disabled GEM-204: an off field keeps its place at 40 %, focusable, the reason in its tooltip. */
.aud .aud-in[aria-disabled=true],.aud .aud-ta[aria-disabled=true]{opacity:.4;cursor:default}
.aud [aria-invalid=true].aud-ta,.aud [aria-invalid=true].fw-select,.aud [aria-invalid=true].aud-in{border-color:var(--fw-warn);box-shadow:inset 2px 0 0 var(--fw-warn)}
.aud [data-missing=true]>.fw-lbl{color:var(--fw-warn)}
.aud-foot{flex:none;display:grid;gap:6px;padding:10px 12px;border-top:1px solid var(--fw-line-2);background:var(--fw-s2)}
.aud-foot-i{display:flex;justify-content:space-between;color:var(--fw-t3);white-space:nowrap}
.aud-gen{display:flex;gap:6px}
.aud-gen>.fw-btn-primary{flex:1 1 auto}
.aud-gen>.fw-select{width:64px;flex:none;height:var(--fw-bar-h,2.25rem)}
.aud-stars{display:inline-flex;gap:2px}
.aud-stars>button{min-width:24px;min-height:var(--fw-ctl-h-sm,1.5rem);border:0;border-radius:var(--fw-r0,2px);background:transparent;color:var(--fw-t3);padding:0 2px;font:inherit;font-size:var(--fw-fs-title,.875rem);cursor:pointer}
.aud-stars>button[aria-pressed=true]{color:var(--fw-accent)}
.aud-take-text{margin:0;color:var(--fw-t1)}
.aud-kv{display:grid;grid-template-columns:72px minmax(0,1fr);gap:4px 8px}
.aud-kv>span:nth-child(odd){color:var(--fw-t3)}
.aud-kv>span:nth-child(even){color:var(--fw-t1);overflow-wrap:anywhere}
.aud-hist{display:grid;padding:8px 12px;gap:6px}
/* w33-design GEM-231: rows are the shared fw-hrow (history-row.js). */
.aud.is-narrow{display:flex;flex-direction:column;overflow-y:auto;overflow-x:hidden}
.aud.is-narrow .aud-main,.aud.is-narrow .aud-insp{flex:none}
.aud.is-narrow .aud-body{overflow:visible}
.aud.is-narrow .aud-insp{border-left:0;border-top:1px solid var(--fw-line-2)}
.aud.is-narrow .aud-insp-b{overflow:visible}
.aud.is-narrow .aud-foot{position:sticky;bottom:0;z-index:3;box-shadow:0 -12px 16px -8px var(--fw-cast)}
.aud.is-narrow .aud-row,.aud.is-narrow .aud-ruler{grid-template-columns:56px minmax(0,1fr) 84px}
.aud.is-narrow .aud-lbl{padding-left:4px}
.aud.is-narrow .aud-status{display:none}
.aud.is-narrow .aud-head{padding:0 6px}
/* w18-acre2: Create shows the Edit tool row's View group only; the model dropdown + folder without a heading. */
.aud .atr-g[data-group=Tool],.aud .atr-g[data-group=Snapping],.aud .atr-b[data-tool=fit]{display:none}
.aud .atr{margin:0}
.aud-model-b{display:grid;gap:8px;padding:4px 0}
`

export { AUDIO_CSS }
