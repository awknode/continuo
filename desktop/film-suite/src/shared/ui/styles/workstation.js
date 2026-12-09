// Shared workstation tokens and cascade, unchanged from Stage 2.
// Lane w12-look2 (owner decision 1): the neutral tiers. In the Nous skin every Hermes fill/stroke tier
// (--ui-bg-primary..quinary, --ui-stroke-*, --ui-control-*-background, --ui-row-*) is an accent mix, so Film Suite
// never paints one: every track, well, hover, stroke and selected row is --ui-base over the surface. Defined once
// here (--fw-press = a pressed toggle outside a track: the neutral Hermes control-active fill, 10 % over whatever
// surface it sits on); FW_TOKENS carries them and the page shell sets them on :root for surfaces outside a token scope.
import { FW_INSPECTOR_CSS } from './inspector.js'
import { HERMES_MARK_CSS } from '../hermes-mark.js'
const FW_NEUTRAL = `--fw-track:color-mix(in srgb,var(--ui-base) 8%,var(--ui-bg-chrome));--fw-hover:color-mix(in srgb,var(--ui-base) 5%,var(--ui-bg-chrome));--fw-row-sel:color-mix(in srgb,var(--ui-base) 9%,var(--ui-bg-chrome));--fw-line:color-mix(in srgb,var(--ui-base) 12%,transparent);--fw-line-strong:color-mix(in srgb,var(--ui-base) 22%,transparent);--fw-press:color-mix(in srgb,var(--ui-base) 10%,transparent)`
const FW_TOKENS = `${FW_NEUTRAL};--fw-fs:.75rem;--fw-fs-meta:.6875rem;--fw-fs-title:.875rem;--fw-lh:1rem;--fw-s0:var(--ui-bg-sidebar);--fw-s1:var(--ui-bg-chrome);--fw-s2:color-mix(in srgb,var(--ui-base) 4%,var(--ui-bg-chrome));--fw-s3:color-mix(in srgb,var(--ui-base) 9%,var(--ui-bg-chrome));--fw-stage:oklch(from var(--ui-bg-sidebar) l 0 0);--fw-line-2:var(--fw-line-strong);--fw-t1:var(--ui-text-primary);--fw-t3:var(--ui-text-secondary);--fw-t2:var(--ui-text-secondary);--fw-accent:var(--dt-primary-solid);--fw-accent-hover:color-mix(in srgb,var(--dt-primary-solid) 88%,var(--ui-base));--fw-accent-ring:var(--dt-ring);--fw-pick:var(--ui-base);--fw-on-accent:var(--dt-primary-solid-foreground);--fw-ok:var(--ui-green);--fw-warn:var(--ui-yellow);--fw-err:var(--ui-red);--fw-sel-bg:var(--background,var(--dt-background,var(--ui-bg-chrome)));--fw-sel-shadow:0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent);--fw-sel-track:var(--fw-track);--fw-tab-line:color-mix(in srgb,currentColor 40%,transparent);--fw-r0:2px;--fw-r1:3px;--fw-r2:4px;--fw-r-track:5px;--fw-ctl-h:28px;--fw-ctl-h-sm:24px;--fw-bar-h:36px;--fw-scrim:rgb(0 0 0 / .72);--fw-on-scrim:#f4f4f6;--fw-pic-hi:#fff;--fw-pic-lo:#000;--fw-on-warn:#111;--fw-on-err:#fff;--fw-hermes:var(--ui-purple,#9e94d5);--fw-on-hermes:#0e0e10;--fw-shadow:var(--shadow-md);--fw-cast:rgb(0 0 0 / .45);--fw-rim:rgb(8 8 10 / .7);--fw-font:var(--font-sans)`

// Host cell for Hermes Desktop's GlyphSpinner (shared Spinner component).
const FW_SPIN_CSS = `.fw-spin{display:inline-flex;align-items:center;justify-content:center;flex:none;line-height:1;color:var(--ui-accent);font-size:var(--fw-fs-title,.875rem)}
.fw-spin[data-size=sm]{font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fw-spin[data-size=lg]{font-size:20px}
.fw-spin[data-size=xl]{font-size:30px}
`
// Shared FormatField (components/format.js) and model-fixed values.
const FW_FORMAT_CSS = `
.fw-fmt{position:relative;display:flex;align-items:center;flex:1 1 auto;min-width:0}
.fw-fmt-stack{display:grid;gap:6px;flex:1 1 auto;min-width:0}
.fw-seed-stack{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;flex:1 1 auto;min-width:0}
.fw-wh{display:flex;align-items:center;gap:4px;min-width:0}
.fw-wh .fw-num{flex:1 1 0;width:auto;min-width:0}
.fw-wh-x{color:var(--fw-t3);flex:none}
.fw-wh .fw-wh-fixed{flex:1 1 0;width:auto;min-width:0;text-align:right;font-variant-numeric:tabular-nums}
.fw-num.is-bare input{padding:0 8px}
.fw-seed{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0}
.fw-seed > .fw-input{flex:1 1 auto;width:auto;min-width:0;text-align:right;font-variant-numeric:tabular-nums}
.fw-seed > .fw-btn{flex:none}
.fw-seed-modes{flex:none;width:auto}
.fw-prow.fw-prow-2{align-items:start}
.fw-prow.fw-prow-2 > .fw-lbl{line-height:var(--fw-ctl-h)}
.fw .fw-seg.fw-seed-modes button{min-width:0;padding:0 4px}
.fw-seed-modes button:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:-1px}
.fw .fw-size-tool{flex:none;width:24px;height:var(--fw-ctl-h);padding:0;border:1px solid var(--fw-line-2);border-style:solid;background:var(--fw-s0);color:var(--fw-t3)}
.fw .fw-size-tool:hover{color:var(--fw-t1);background:var(--fw-hover)}
.fw .fw-size-tool[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.fw .fw-size-tool[aria-pressed=true]:hover{background:var(--fw-sel-bg)}
.fw-num.has-pre{position:relative}
.fw-num-pre{position:absolute;left:4px;top:0;bottom:0;display:flex;align-items:center;font-size:var(--fw-fs,.75rem);color:var(--fw-t3);pointer-events:none}
.fw-num.has-pre input{padding-left:14px;padding-right:2px}
.fw-wh:has(.fw-size-tool){gap:2px}
.fw-prow .fw-pctl > .fw-num{width:96px;flex:none;margin-left:auto}
.fw-fixed{display:inline-flex;align-items:center;gap:6px;min-width:0;color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-fixed-ic{flex:none;width:14px;height:14px}
.fw-insp-f>.fw-meta-line{flex:1 1 100%;order:-2}
.fw-meta-line{display:flex;align-items:center;flex-wrap:nowrap;gap:8px;margin:0;min-width:0;height:18px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:18px;white-space:nowrap}
.fw-meta-cost{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-toast{position:absolute;left:50%;bottom:16px;z-index:6;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100% - 32px);min-height:32px;padding:4px 4px 4px 12px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:18px;white-space:nowrap}
.fw-toast-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-toast-miss{min-width:0;color:var(--fw-t3);overflow:hidden;text-overflow:ellipsis}
.fw-meta-eta{flex:none;margin-left:auto}
.fw-meta-lock{flex:none;display:inline-flex;align-items:center;color:var(--fw-warn)}
.fw-meta-lock .fw-ic{width:14px;height:14px}
.fw-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.fw-readout{min-width:0;color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`
const FW_CSS = FW_SPIN_CSS + FW_FORMAT_CSS + HERMES_MARK_CSS /* w33-design GEM-207: the mark's rule on every page */ + `
.fw{${FW_TOKENS};--fw-insp-w:256px;--fw-dock-w:224px;--fw-rail-w:44px;position:relative;display:grid;height:100%;min-height:0;min-width:0;overflow:hidden;
  grid-template-columns:var(--fw-insp-w) var(--fw-rail-w) minmax(0,1fr) var(--fw-dock-w);grid-template-rows:40px minmax(0,1fr) auto;
  grid-template-areas:"insp rail bar dock" "insp rail canvas dock" "insp rail cap dock";
  background:var(--fw-s1);color:var(--fw-t3);font:400 var(--fw-fs,.75rem)/var(--fw-lh,1rem) var(--fw-font);font-variant-numeric:tabular-nums}
@container fim (min-width:1800px){.fw{--fw-insp-w:288px;--fw-dock-w:280px;--fw-rail-w:48px}}
.fw.no-controls{grid-template-columns:var(--fw-insp-w) var(--fw-rail-w) minmax(0,1fr) var(--fw-dock-w)}
.fw.no-controls .fw-insp{display:none}
.fw.no-dock .fw-dock{display:none}
/* Mockup v3: the controls on the right, the panels (Layers, History, Info) on the left */
.fw.is-right{grid-template-columns:var(--fw-dock-w) var(--fw-rail-w) minmax(0,1fr) var(--fw-insp-w);grid-template-areas:"dock rail bar insp" "dock rail canvas insp" "dock rail cap insp"}
.fw.is-right .fw-insp,.fw.is-right .fw-pstrip-insp{border-right:0;border-left:1px solid var(--fw-line)}
.fw.is-right .fw-dock,.fw.is-right .fw-pstrip-dock{border-left:0;border-right:1px solid var(--fw-line)}
.fw.is-right .fw-split[data-side=left]{left:var(--fw-dock-w)}
.fw.is-right .fw-split[data-side=right]{left:calc(100% - var(--fw-insp-w))}
/* Edit modes: Adjust · Masks · Generative · Crop, the dock tab look */
.fw-emodes{flex:none;display:flex;align-items:stretch;height:36px;padding:0 8px;border-bottom:1px solid var(--fw-line)}
.fw-tab[aria-disabled=true]{color:var(--fw-t3);opacity:.72;cursor:default;font-weight:500}
.fw-tab[aria-disabled=true]:hover{color:var(--fw-t3)}
/* Develop rows (Camera Raw anatomy): label · value · reset on top, the slider across the panel below */
.fw-dev-sec>.fw-sec-b{gap:10px}
.fw-devrow{position:relative;display:grid;grid-template-columns:minmax(0,1fr) 56px 22px;grid-template-areas:"l n r" "s s .";align-items:center;column-gap:2px;min-width:0}
.fw-devrow>.fw-lbl{grid-area:l;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:18px;color:var(--fw-t3);cursor:default}
.fw-devrow>.fw-num{grid-area:n;width:56px;height:24px;border-width:0;background:transparent;box-shadow:none}
.fw-devrow>.fw-num.fw-num input{padding:0 2px 0 4px}
.fw-devrow>.fw-num:hover,.fw-devrow>.fw-num:focus-within{box-shadow:inset 0 0 0 1px var(--fw-line-2);background:var(--fw-s0)}
.fw-devrow>.fw-btn.fw-devrow-reset{grid-area:r;width:22px;height:24px;min-width:0;padding:0;justify-self:end;color:color-mix(in srgb,var(--ui-base) 42%,transparent)}
.fw-devrow-reset>.fw-ic,.fw-curve-reset>.fw-ic{width:12px;height:12px}
.fw-sec-act>.fw-dev-sec-reset{color:var(--fw-t3)}
.fw-sec-act>.fw-dev-sec-reset:hover{color:var(--fw-t1)}
.fw-sec-act>.fw-dev-sec-reset:disabled{visibility:hidden}
.fw-dev-sec .fw-sec-gap{width:60px}
.fw .fw-sec-act>.fw-btn.fw-dev-sec-on,.fw .fw-sec-act>.fw-btn.fw-dev-sec-on[aria-pressed]{background:transparent;border-color:transparent;color:var(--fw-t3)}
.fw .fw-sec-act>.fw-btn.fw-dev-sec-on:hover,.fw .fw-dev-sec.is-off .fw-sec-act>.fw-btn.fw-dev-sec-on{color:var(--fw-t1)}
.fw-dev-sec.is-off .fw-sec-t{color:var(--ui-text-tertiary)}
.fw-dev-sec.is-off>.fw-sec-b{opacity:.4;filter:grayscale(1)}
.fw-devrow>.fw-btn.fw-devrow-reset:hover{color:var(--fw-t1)}
.fw-devrow:not(.is-changed)>.fw-devrow-reset{visibility:hidden}
.fw-devrow-track{grid-area:s;display:flex;min-width:0}
/* 24 px hit zone, 16 px footprint: the track stays where it was (centred in the padded content box) */
.fw-devrow-track>.fw-slider{box-sizing:border-box;height:24px;padding:1px 0 7px;margin:-1px 0 -7px}
.fw-devrow.is-sub{padding-left:14px}
.fw-devrow.is-sub::before{content:'';position:absolute;left:4px;top:-2px;bottom:-2px;border-left:1px solid var(--fw-line-2)}
.fw-devrow.is-sub>.fw-lbl{color:var(--fw-t3)}
.fw-devrow.is-changed>.fw-lbl,.fw-devrow.is-sub.is-changed>.fw-lbl{color:var(--fw-t1)}
.fw-curve-wrap{min-width:0}
.fw-dev-hist{position:sticky;top:0;z-index:2;padding:8px 12px;background:var(--fw-s2);border-bottom:1px solid var(--fw-line)}
.fw-dev-hist::after{content:"";position:absolute;left:0;right:0;top:100%;height:28px;margin-top:1px;pointer-events:none;background:linear-gradient(var(--fw-s2) 20%,transparent)}
.fw-dev-hist>.fw-dev-clip{position:absolute;top:9px;width:24px;height:24px;padding:0;margin:0;background:transparent;border:0;border-radius:2px;cursor:pointer}
.fw-dev-hist>.fw-dev-clip.is-low{left:13px}
.fw-dev-hist>.fw-dev-clip.is-high{right:13px}
.fw-dev-hist>.fw-dev-clip:hover{background:color-mix(in srgb,var(--ui-base) 8%,transparent)}
.fw-dev-hist>.fw-dev-clip[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw-dev-hist>.fw-dev-clip:focus-visible{outline:2px solid var(--fw-accent);outline-offset:1px}
.fw-dev-hist>canvas{display:block;width:100%;height:88px;background:var(--fw-s0);border:1px solid var(--fw-line-2);border-radius:2px}
.fw-grade{display:grid;grid-template-columns:minmax(0,1fr) 24px;justify-items:center;row-gap:10px;min-width:0}
.fw-grade>*{grid-column:1}
.fw-grade>.fw-seg{grid-column:1/-1}
.fw .fw-seg.fw-grade-tabs{width:100%;height:32px;padding:2px}
.fw .fw-seg.fw-grade-tabs>button{flex:1 1 auto;width:auto;min-width:0;padding:0 6px}
.fw .fw-seg.fw-grade-tabs button[data-changed=false]:not([aria-pressed=true]),.fw-curve-bar .fw-seg button[data-changed=false]:not([aria-pressed=true]){color:color-mix(in srgb,var(--ui-base) 64%,transparent)}
.fw .fw-seg.fw-grade-tabs button[data-changed=true]:not([aria-pressed=true]),.fw-curve-bar .fw-seg button[data-changed=true]:not([aria-pressed=true]){color:var(--fw-t1);font-weight:600}
.fw-dev-wheel{position:relative;width:min(100%,208px);aspect-ratio:1;border-radius:50%;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none}
.fw .fw-dev-wheel:focus-visible{outline:2px solid var(--fw-accent);outline-offset:4px}
.fw-dev-wheel>canvas{display:block;width:100%;height:100%;pointer-events:none}
.fw-dev-wheel-knob{position:absolute;width:14px;height:14px;transform:translate(-50%,-50%);border-radius:50%;background:transparent;border:2px solid var(--fw-pick);box-shadow:0 0 0 1px rgba(0,0,0,.7),inset 0 0 0 1px rgba(0,0,0,.5);pointer-events:none}
.fw-dev-wheel-read{position:relative;justify-self:stretch;display:flex;justify-content:center;align-items:center;gap:6px}
.fw-dev-wheel-read>.fw-lbl+.fw-num+.fw-lbl{margin-left:10px}
.fw-dev-wheel-read>.fw-lbl{color:var(--fw-t3)}
.fw-dev-wheel-read>.fw-num{width:60px;height:26px}
.fw-dev-wheel-read>.fw-btn{position:absolute;right:-24px;top:50%;margin-top:-12px;width:22px;height:24px;min-width:0;padding:0;color:var(--fw-t3)}
.fw-dev-wheel-read>.fw-btn.is-off{visibility:hidden}
.fw-curve{display:flex;min-width:0;flex-direction:column;gap:8px;padding:2px 0 10px}
.fw-curve-bar{display:flex;align-items:center;gap:8px}
.fw-curve-bar .fw-seg{flex:1 1 0;min-width:0}
.fw-curve-bar>button{flex:none}
.fw-curve-bar .fw-seg button{flex:1 0 auto;width:auto;padding:0 6px}
.fw-curve-box{position:relative;min-width:0}
.fw-curve-graph{display:block;width:100%;aspect-ratio:1;touch-action:none;cursor:crosshair;outline:none;overflow:visible}
.fw-curve-bg{fill:var(--fw-s0);stroke:var(--fw-line-2);stroke-width:1;vector-effect:non-scaling-stroke}
.fw-curve-hist{fill:var(--ui-base);opacity:.15}
.fw-curve-graph[data-channel=red] .fw-curve-hist{fill:#e2726f;opacity:.24}
.fw-curve-graph[data-channel=green] .fw-curve-hist{fill:#74c27a;opacity:.24}
.fw-curve-graph[data-channel=blue] .fw-curve-hist{fill:#6f9de6;opacity:.28}
.fw-curve-graph.is-off{cursor:default}
.fw-curve-read{position:absolute;top:8px;left:8px;padding:0 4px;border-radius:var(--fw-r1);background:color-mix(in srgb,var(--fw-s1) 86%,transparent);font-size:var(--fw-fs,.75rem);line-height:16px;font-variant-numeric:tabular-nums;color:var(--fw-t3);pointer-events:none}
.fw-curve-graph:focus-visible{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.fw-curve-grid{stroke:var(--fw-line);stroke-width:1;vector-effect:non-scaling-stroke}
.fw-curve-diag{stroke:var(--fw-line-2);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke}
.fw-curve-line{fill:none;stroke-width:1.5;vector-effect:non-scaling-stroke}
.fw-curve-ghost{fill:none;stroke-width:1;opacity:.45;vector-effect:non-scaling-stroke}
.fw-curve-pt{fill:var(--fw-s0);stroke:var(--fw-t1);stroke-width:1.5;vector-effect:non-scaling-stroke;cursor:grab}
.fw-curve-pt.is-hover{fill:var(--fw-t3)}
.fw-curve-pt.is-sel{fill:var(--fw-t1)}
.fw-curve-bar>.fw-curve-reset{width:22px;height:24px;min-width:0;padding:0;color:color-mix(in srgb,var(--ui-base) 42%,transparent)}
.fw-curve-bar>.fw-curve-reset.is-idle{visibility:hidden}
.fw-curve-bar>.fw-curve-reset:hover{color:var(--fw-t1)}
/* R1.5: collapsed panes as icon strips, drag handles between panes */
.fw-pstrip{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0;min-width:0;min-height:0;background:var(--fw-s2)}
.fw-pstrip-insp{grid-area:insp;border-right:1px solid var(--fw-line)}
.fw-pstrip-dock{grid-area:dock;border-left:1px solid var(--fw-line)}
.fw-pstrip .fw-btn{width:28px;padding:0}
.fw-split{position:absolute;z-index:20;top:0;bottom:0;width:8px;margin-left:-4px;cursor:col-resize;touch-action:none;outline:none}
.fw-split[data-side=left]{left:var(--fw-insp-w)}
.fw-split[data-side=right]{left:calc(100% - var(--fw-dock-w))}
.fw-split::after{content:'';position:absolute;top:0;bottom:0;left:3px;width:2px;background:transparent;transition:background .12s}
.fw-split:hover::after,.fw-split:focus-visible::after{background:var(--fw-accent-ring)}
.fw .fw-split:focus-visible{outline:none}
.fw-split::before{content:'';position:absolute;top:50%;left:3px;width:2px;height:24px;margin-top:-12px;border-radius:1px;background:var(--fw-line-2)}
.fw-dock-hide{flex:none;align-self:center}
/* R2: results grid on the canvas, actions on hover / focus */
.fw-grid{position:absolute;inset:0;display:grid;gap:8px;justify-content:center;align-content:center;padding:8px}
.fw-gtile{position:relative;overflow:hidden;border-radius:0;background:var(--fw-s1);outline:none}
.fw-gtile::after{content:'';position:absolute;inset:0;z-index:2;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 1px var(--fw-line)}
.fw-gtile.is-kept::after{box-shadow:inset 0 0 0 1px var(--fw-pick)}
.fw-gtile.is-sel::after{box-shadow:inset 0 0 0 2px var(--fw-pick),inset 0 0 0 3px var(--fw-rim)}
.fw .fw-gtile:focus-visible{outline:none}
.fw-gtile img{display:block;width:100%;height:100%;object-fit:contain}
.fw-gtile-wait{position:absolute;inset:0;display:grid;place-items:center;padding:8px;text-align:center;color:var(--fw-t3)}
.fw-gtile-n{position:absolute;left:6px;top:6px;min-width:20px;height:20px;padding:0 5px;border-radius:4px;background:rgb(8 8 10 / .78);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);font-weight:600;line-height:20px;text-align:center}
.fw-gtile .fim-star{position:absolute;right:6px;top:6px}
.fw-gtile-acts{position:absolute;left:0;right:0;bottom:0;z-index:1;display:flex;flex-wrap:nowrap;gap:4px;max-height:48px;padding:14px 6px 6px;background:linear-gradient(transparent,rgb(8 8 10 / .82) 45%);opacity:0;visibility:hidden;transition:opacity .12s,visibility 0s .12s}
.fw-gtile.is-act .fw-gtile-acts{opacity:1;visibility:visible;transition:opacity .12s}
.fw-gtile-acts .fw-btn{background:rgb(14 14 16 / .88);border-color:var(--fw-line-2);color:var(--fw-t1)}
.fw-gtile-acts .fw-btn-icon{width:var(--fw-ctl-h);padding:0}
.fw .fim-model-pick{display:flex;align-items:center;gap:6px;width:100%;min-height:26px;padding:2px 6px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fw .fim-model-pick:hover:not(:disabled){background:var(--fw-hover)}
.fw .fim-model-pick[aria-checked=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw .fim-model-pick:disabled{cursor:not-allowed;color:var(--fw-t3)}
.fw .fim-model-pick .fim-model-fname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw .fim-model-pick .fim-model-fstate{flex:none}
.fw .fw-link:disabled{color:var(--fw-t3);text-decoration:none;cursor:default}
/* R2 part B: live step preview (picture crossfades in, KJ-style line and graphs) */
.fw .fw-live{background:var(--fw-s0)}
.fw-live-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;animation:fw-xfade .22s ease-out}
@keyframes fw-xfade{from{opacity:.35}to{opacity:1}}
.fw-hold-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1;pointer-events:none}
.fw-hold-img.is-out{animation:fw-fadeout .14s linear forwards}
@keyframes fw-fadeout{from{opacity:1}to{opacity:0}}
.fw-step-ov{position:absolute;inset:0;z-index:2;pointer-events:none}
.fw-step-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:var(--fw-stage)}
.fw-gtile .fw-step-cap{bottom:6px;height:24px;padding:0 8px}
.fw-steps{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:8px;margin-top:4px;padding-top:8px;border-top:1px solid var(--fw-line)}
.fw-steps>*{min-width:0}
.fw-steps-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0;color:var(--fw-t1);font-weight:600}
.fw-steps-h .fw-faint{font-weight:400;white-space:nowrap}
.fw-steps-hover{cursor:crosshair;border-radius:var(--fw-r1);outline:none}
.fw-steps-hover:focus-visible{box-shadow:0 0 0 1px var(--fw-accent)}
.fw-livecap{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100% - 20px);height:32px;padding:0 12px;border-radius:var(--fw-r2);background:rgb(14 14 16 / .9);box-shadow:0 0 0 1px var(--fw-line-2);color:var(--fw-on-scrim);white-space:nowrap;font-variant-numeric:tabular-nums}
.fw-livecap-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-livebar{flex:none;width:72px;height:4px;border-radius:2px;background:var(--fw-s3);overflow:hidden}
.fw-livebar i{display:block;height:100%;background:var(--fw-t3)}
.fw-live-why{position:absolute;left:12px;right:12px;top:10px;margin:0;padding:6px 10px;border-radius:var(--fw-r1);background:rgb(14 14 16 / .86);color:var(--fw-t3);text-align:center}
.fw-gtile-live{position:absolute;left:6px;right:6px;bottom:6px;padding:2px 6px;border-radius:4px;background:rgb(8 8 10 / .82);color:var(--fw-t1);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-graphs{display:grid;gap:8px}
.fw-graph{margin:0;padding:6px 8px 8px;border-radius:var(--fw-r1);background:var(--fw-s1);border:1px solid var(--fw-line)}
.fw-graph figcaption{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;margin-bottom:4px;color:var(--fw-t3)}
.fw-graph figcaption .fw-num-t{white-space:nowrap}
.fw-graph svg{display:block;width:100%;height:64px}
.fw-num-t{font-variant-numeric:tabular-nums}
.fw-g-key{display:inline-flex;align-items:center;gap:4px}
.fw-graph .fw-g-sw{display:inline-block;flex:none;width:16px;height:4px;overflow:visible}
.fw-g-key.is-sigma{color:var(--fw-t3)}
.fw-g-key.is-delta{color:var(--fw-accent-ring)}
.fw-g-sigma{fill:none;stroke:var(--fw-t3);stroke-width:1.5;stroke-dasharray:4 3;vector-effect:non-scaling-stroke}
.fw-g-delta{fill:none;stroke:var(--fw-accent-ring);stroke-width:1.75;vector-effect:non-scaling-stroke}
.fw-g-at{stroke:var(--fw-line-2);stroke-width:1;vector-effect:non-scaling-stroke}
.fw-g-bar{fill:var(--fw-t3)}
.fw-g-base{stroke:var(--fw-t3);stroke-width:1;vector-effect:non-scaling-stroke}
.fw-g-dot{stroke-width:6;stroke-linecap:round;vector-effect:non-scaling-stroke}
.fw-g-dot.is-sigma{stroke:var(--fw-t3)}
.fw-g-dot.is-delta{stroke:var(--fw-accent-ring)}
.fw-info-title{margin:0 0 8px;color:var(--fw-t1);font-weight:600;font-variant-numeric:tabular-nums}
.fw *{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:var(--fw-line-2) transparent}
.fw :focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fw-ic{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fw-grow{flex:1 1 auto;min-width:0}
.fw-faint{margin:0;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fw-row{display:flex;align-items:center;gap:8px;min-width:0}
/* button: primary / secondary / ghost / danger (+ icon-only) */
.fw-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:var(--fw-ctl-h);min-width:0;padding:0 12px;border-radius:var(--fw-r1);border:1px solid transparent;background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;white-space:nowrap;cursor:pointer;transition:background .12s,color .12s,border-color .12s}
.fw-btn:hover:not(:disabled):not([aria-disabled=true]){background:var(--fw-hover);color:var(--fw-t1)}
/* w17-pgem (GEM-095, DESIGN.md Controls "Disabled"): place, size and tooltip stay; the resting ink drops to 40 %. */
.fw-btn:disabled,.fw-btn[aria-disabled=true]{cursor:not-allowed;color:var(--fw-t3);opacity:.4}
/* w17-gatefix (design-states selection-invisible on Video's pressed Keyframe track; DESIGN.md "selection neutral, look A"): a pressed
   button that is also disabled keeps its pressed fill whole (opacity would fade the fill to dE 3); only its ink drops to 40 %. */
.fw-btn[aria-pressed=true]:disabled,.fw-btn[aria-pressed=true][aria-disabled=true]{opacity:1;color:color-mix(in srgb,var(--ui-text-primary) 40%,transparent)}
.fw-btn-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-btn-primary{background:var(--fw-accent);color:var(--fw-on-accent);transition:none}
.fw-btn-primary:hover:not(:disabled):not([aria-disabled=true]){background:var(--fw-accent-hover);color:var(--fw-on-accent)}
.fw-btn-primary:disabled,.fw-btn-primary[aria-disabled=true]{opacity:.4} /* w33-design GEM-201 point 12: 40 % in place, the primary keeps its fill */
.fw-btn-secondary{background:var(--fw-s3);border-color:var(--fw-line);color:var(--fw-t1)}
.fw-btn-secondary:hover:not(:disabled){background:var(--fw-s3);border-color:var(--fw-line-2)}
/* field button: a readout or search that opens something; it looks like an input */
.fw-btn-field{background:var(--fw-s0);border-color:var(--fw-line-2);color:var(--fw-t1);font-weight:400;box-shadow:var(--dt-input-inset,none)}
.fw-btn-field:hover:not(:disabled){background:var(--fw-s0);border-color:color-mix(in srgb,var(--ui-base) 26%,transparent)}
.fw-btn-danger{border-color:color-mix(in srgb,var(--fw-err) 55%,transparent);color:var(--fw-err)}
.fw-btn-icon{width:var(--fw-ctl-h);padding:0}
.fw-btn-lg{height:36px;font-size:var(--fw-fs-title,.875rem)}
.fw-btn-block{width:100%}
.fw-btn[aria-pressed=true],.fw-btn[aria-pressed=true]:hover:not(:disabled):not([aria-disabled=true]){background:var(--fw-press);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fw-kbd{flex:none;font-weight:400;font-size:var(--fw-fs,.75rem);opacity:.85;padding-left:8px;border-left:1px solid currentColor}
.fim-queued{opacity:1;font-variant-numeric:tabular-nums}
.fw-btn-lg.fim-stop{flex:0 0 36px;width:36px;height:36px}
.fw-link{flex:none;border:0;background:transparent;padding:0;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
/* segmented control: ONE selected style (raised fill + 46 % line + full text + bold) */
.fw-seg,.fw .fim-model-chips{display:inline-flex;align-items:stretch;flex:none;gap:2px;padding:2px;height:var(--fw-ctl-h);border-radius:var(--fw-r-track);background:var(--fw-sel-track);border:0}
.fw-seg.is-fill,.fw .fim-model-chips{display:flex;width:100%;flex:1 1 auto}
.fw-seg-item{display:flex;flex:none}
.fw-seg.is-fill > .fw-seg-item{min-width:0}
.fw-seg.is-fill > button,.fw-seg.is-fill > .fw-seg-item,.fw .fim-model-chips > button{flex:1 1 0}
.fw-seg button,.fw .fim-model-chips > button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:28px;width:100%;height:auto;min-height:24px;margin:0;padding:0 10px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:500;white-space:nowrap;cursor:pointer}
.fw-seg button:hover:not(:disabled),.fw .fim-model-chips > button:hover{color:var(--fw-t1)}
.fw-seg button[aria-pressed=true],.fw .fim-model-chips > button[aria-pressed=true]{background:var(--fw-sel-bg);border-color:transparent;box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
/* Image: the selected look of the rest of the suite; the accent is only for the one action (w10-image item 8). */
[data-image-workbench] .fw-seg button[aria-pressed=true],[data-image-workbench] .fim-model-chips > button[aria-pressed=true]{background:var(--fw-sel-bg);border-color:transparent;box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
[data-image-workbench] .fw-seg button[aria-pressed=true]:hover:not(:disabled),[data-image-workbench] .fim-model-chips > button[aria-pressed=true]:hover{background:var(--fw-sel-bg);color:var(--fw-t1)}
.fw .fim-model-chips > button[aria-pressed=true]::before{content:none}
.fw-seg button:disabled,.fw-seg button[aria-disabled=true]{color:var(--fw-t3);cursor:not-allowed}
.fw-seg.fw-mp-seg button{min-width:0;padding:0 2px;font-variant-numeric:tabular-nums}
.fw-seg.fw-mp-seg button:disabled{opacity:.45}
/* fields: input, select (themed, no native look), number with stepper, slider */
.fw-input,.fw-select{height:var(--fw-ctl-h);min-width:0;width:100%;border-radius:var(--fw-r1);border:1px solid var(--fw-line-2);background:var(--fw-s0);color:var(--fw-t1);padding:0 10px;font:inherit;font-size:var(--fw-fs,.75rem);box-shadow:var(--dt-input-inset,none)}
.fw-input:hover,.fw-select:hover{border-color:color-mix(in srgb,var(--ui-base) 26%,transparent)}
.fw .fw-input:focus,.fw .fw-input:focus-visible{outline:none;border-color:color-mix(in srgb,var(--ui-base) 46%,transparent)}
.fw-select{appearance:none;-webkit-appearance:none;padding-right:28px;cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23b5b5ba' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 8px center}
.fw-select option{background:var(--fw-s3);color:var(--fw-t1)}
/* The host keeps color-scheme: light on :root in dark mode too, and its surface colors can be see-through (glass), so the
   native option list drew white text on white. In dark mode the list takes the opaque system colors of the dark scheme. */
:root.dark select,:root.dark option,:root.dark optgroup{color-scheme:dark}
:root.dark select option,:root.dark select optgroup{background-color:Canvas!important;color:CanvasText!important}
:root.dark select option:checked{background-color:SelectedItem!important;color:SelectedItemText!important}
.fw-num{display:inline-flex;align-items:stretch;flex:none;width:96px;height:var(--fw-ctl-h);border-radius:var(--fw-r1);border:1px solid var(--fw-line-2);background:var(--fw-s0);overflow:hidden;box-shadow:var(--dt-input-inset,none)}
.fw-num:focus-within{outline:2px solid var(--fw-accent-ring);outline-offset:0}
.fw-num input{flex:1 1 auto;width:100%;min-width:0;height:auto;margin:0;border:0;border-radius:0;background:transparent;color:var(--fw-t1);padding:0 6px;font:inherit;font-size:var(--fw-fs,.75rem);text-align:right;font-variant-numeric:tabular-nums;outline:none;box-shadow:none}
.fw-num input[aria-invalid=true]{color:var(--fw-err)}
.fw-num button{flex:none;width:22px;padding:0;border:0;border-left:1px solid var(--fw-line);border-radius:0;background:transparent;color:var(--fw-t3);display:grid;place-items:center;cursor:pointer}
.fw-num button:hover{color:var(--fw-t1);background:var(--fw-hover)}
.fw-num .fw-ic{width:14px;height:14px}
.fw-slider{-webkit-appearance:none;appearance:none;flex:1 1 auto;width:100%;min-width:40px;height:24px;margin:0;padding:0;border:0;background:transparent;--v:50%;--fw-slider-fill:var(--fw-accent)}
.fw-slider::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(90deg,var(--fw-slider-fill) var(--v),var(--fw-s3) var(--v))}
.fw-slider::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:var(--fw-t1);border:2px solid var(--fw-s1);box-shadow:0 0 0 1px var(--fw-line-2)}
.fw-slider.is-bipolar::-webkit-slider-runnable-track{background:linear-gradient(90deg,var(--fw-s3) var(--a),var(--fw-slider-fill) var(--a),var(--fw-slider-fill) var(--b),var(--fw-s3) var(--b))}
.fw-slider.is-temp::-webkit-slider-runnable-track{background:linear-gradient(90deg,#4f78a8,#7a7a7a 50%,#b39a4a)}
.fw-slider.is-tint::-webkit-slider-runnable-track{background:linear-gradient(90deg,#5f9a5c,#7a7a7a 50%,#a2609a)}
.fw-slider.is-band::-webkit-slider-runnable-track{background:var(--trk)}
.fw-slider.is-hue::-webkit-slider-runnable-track{background:linear-gradient(90deg,#a85a5a,#a8a05a 16.7%,#5aa85a 33.3%,#5aa8a8 50%,#5a5aa8 66.7%,#a85aa8 83.3%,#a85a5a)}
.fw-slider:focus-visible{outline:none}
.fw-slider:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.fw-prow{display:grid;grid-template-columns:68px minmax(0,1fr);align-items:center;gap:8px;min-height:var(--fw-ctl-h)}
.fw-pctl{display:flex;align-items:center;gap:8px;min-width:0}
.fw-lbl{color:var(--fw-t3);font-size:var(--fw-fs,.75rem);white-space:nowrap}
.fw-field{display:grid;gap:4px;min-width:0}
.fw-pctl > .fw-input{text-align:right;font-variant-numeric:tabular-nums}
/* tabs */
.fw-tabs{display:flex;align-items:stretch;gap:4px;min-width:0;height:100%;overflow:hidden}
.fw-tab{display:inline-flex;align-items:center;flex:0 1 auto;min-width:0;height:100%;padding:0 8px;border:0;border-radius:0;background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;box-shadow:inset 0 -2px 0 transparent;cursor:pointer;white-space:nowrap}
.fw-tab:hover{color:var(--fw-t1)}
.fw-tab[aria-selected=true]{color:var(--fw-t1);box-shadow:inset 0 -2px 0 var(--fw-tab-line)}
/* panel section */
.fw-sec{border-bottom:1px solid var(--fw-line);min-width:0}
.fw-sec-h{display:flex;align-items:center;gap:8px;width:100%;height:30px;padding:0 8px 0 12px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;text-align:left;white-space:nowrap;cursor:pointer}
.fw-sec-h:hover{background:var(--fw-hover)}
.fw-sec-h.is-fixed{cursor:default}
.fw-sec-h.is-fixed:hover{background:transparent}
.fw-sec-hw{position:relative}
.fw-sec-act{position:absolute;top:1px;right:28px;display:flex;align-items:center;gap:2px}
.fw-sec-gap{flex:none;width:32px;margin-left:auto}
.fw-sec-sum + .fw-sec-gap{margin-left:0}
.fw-sec-gap + .fw-sec-chev{margin-left:0}
.fw-sec-chev.is-blank{display:block;flex:none;width:16px;height:16px}
.fw-sec-act .fw-btn{width:28px;height:28px;padding:0}
.fw-sec-ic{color:var(--fw-t3)}
.fw-sec-sum{flex:1 1 auto;min-width:0;margin-left:auto;text-align:right;color:var(--fw-t3);font-weight:400;overflow:hidden;text-overflow:ellipsis}
.fw-sec-chev{margin-left:auto;color:var(--fw-t3);transform:rotate(180deg);transition:transform .15s}
.fw-sec-sum + .fw-sec-chev{margin-left:0}
.fw-sec.is-collapsed .fw-sec-chev{transform:none}
.fw-sec-b{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:8px 12px 12px;min-width:0}
/* A media field never widens its panel: a long name ends in an ellipsis (full path in the tooltip). */
.fw-asset-drop,.fw-asset-body,.fw-asset-name-row{min-width:0}
.fw-asset-body{flex:1 1 0}
.fw-asset-drop>:first-child{flex:0 0 56px;width:56px;min-width:0;overflow:hidden}
.fw-asset-drop>:first-child>img{width:100%;height:100%;object-fit:cover}
.fw-asset-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* inspector */
.fw-insp{grid-area:insp;position:relative;display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--fw-s2);border-right:1px solid var(--fw-line)}
/* M-79: the narrowest inspector (220 px) cuts nothing: the model row wraps (family on its own line), a head shows no summary (the open section shows the values). */
.fw-insp{container:fw-insp/inline-size}
@container fw-insp (max-width:260px){.fw .fim-model-top{flex-wrap:wrap;row-gap:4px}.fw .fim-model-top .fim-model-fam{flex:1 0 100%}.fw .fim-model-top .fim-model-chips{flex:1 1 auto}.fw-sec-h>.fw-sec-sum{display:none}.fw-sec-h>.fw-sec-sum+.fw-sec-gap{margin-left:auto}}
.fw-insp-b{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable}
.fw-cue{position:absolute;left:0;right:10px;bottom:100%;height:16px;margin-bottom:1px;pointer-events:none;background:linear-gradient(transparent,var(--fw-cast));transition:opacity .2s}
.fw-cue.is-gone{opacity:0}
.fw-insp-f.fw-insp-f-row{box-shadow:none}
/* W-15 (DESIGN.md Inspector 6, control heights 24/28/30/36): a count select beside the footer primary takes the
   row's height (the primary's 36), never its own 32. */
.fw-insp-f>.fim-batch-n{align-self:stretch}
.fw-insp-f>.fim-batch-n .fw-select{height:100%}
.fw-dev-foot-btns{flex:1 1 auto;display:flex;gap:8px;min-width:0;overflow:hidden;scrollbar-gutter:stable}
.fw-dev-foot-btns>.fw-dev-foot{flex:1 1 0;min-width:0}
.fw-insp-f{flex:none;position:relative;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:12px;border-top:1px solid var(--fw-line-2);background:var(--fw-s2);box-shadow:none}
/* w17-pgem (GEM-094): the shadow only while content runs on under the footer (data-under, components/inspector.js). */
.fw-insp-f[data-under]:not(.fw-insp-f-row){box-shadow:0 -12px 16px -8px var(--fw-cast)}
.fw-why{flex:1 1 100%;order:-1;min-width:0;color:var(--fw-t1);font-size:var(--fw-fs,.75rem);text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-why:empty{display:none}
.fw-generate{flex:1 1 auto}
.fw-sheetbtns,.fw-sheet-h{display:none}
.fw-composer{position:relative;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0)}
.fw-composer:focus-within{border-color:color-mix(in srgb,var(--ui-base) 46%,transparent)}
.fw .fw-composer textarea{display:block;width:100%;min-height:62px;margin:0;border:0;border-radius:var(--fw-r1);background:transparent;resize:none;padding:8px 10px;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);line-height:1.5;outline:none;box-shadow:none}
.fw-composer.is-clipped::after{content:'';position:absolute;left:1px;right:1px;bottom:1px;height:24px;border-radius:0 0 var(--fw-r1) var(--fw-r1);background:linear-gradient(transparent,var(--fw-s0));pointer-events:none}
.fw .fim-issue{font-size:var(--fw-fs,.75rem)}
.fw .iwb-restore{margin:8px 12px;font-size:var(--fw-fs,.75rem)}
.fw-lora{display:grid;grid-template-columns:minmax(0,1fr) minmax(40px,1fr) 96px;align-items:center;gap:8px}
.fw-lora-trigs{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.fw .fw-trig{display:inline-flex;align-items:center;gap:4px;max-width:100%;height:24px;margin:0;padding:0 8px 0 6px;border:1px solid var(--fw-line-2);border-radius:3px;background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer}
.fw .fw-trig:hover{color:var(--fw-t1);background:var(--fw-hover)}
.fw .fw-trig:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fw .fw-trig[aria-pressed=true]{color:var(--fw-t1);background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw-trig .fw-ic{flex:none;width:14px;height:14px}
.fw-trig-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw-composer.has-style textarea,.fw-pmark{scrollbar-gutter:stable}
.fw .fw-composer.has-style textarea{position:relative;z-index:1}
.fw-pmark{position:absolute;inset:0;overflow:hidden;margin:0;padding:8px 10px;border:0;color:transparent;font:inherit;font-size:var(--fw-fs,.75rem);line-height:1.5;white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;pointer-events:none}
.fw-pmark-style{color:transparent;background:transparent;border-radius:0;padding:2px 0;box-shadow:-4px 0 0 0 var(--fw-s0),-6px 0 0 0 color-mix(in srgb,var(--fw-accent-ring) 75%,transparent);-webkit-box-decoration-break:clone;box-decoration-break:clone}
.fim-pgrip{position:absolute;right:0;bottom:0;z-index:2;display:grid;place-items:end;padding:0 3px 3px 0;box-sizing:border-box;width:24px;height:24px;color:var(--fw-t3);cursor:ns-resize;touch-action:none;outline:none}
.fim-pgrip:hover,.fim-pgrip:focus-visible{color:var(--fw-t1)}
.fim-pgrip:focus-visible{box-shadow:inset 0 0 0 2px var(--fw-accent-ring)}
.fw-lora-name{color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-span{grid-column:1 / -1}
/* model header (package 2), restyled; WP6 M1: one row, boxed button, popover */
.fw .fim-model{position:relative;padding:12px;gap:8px;border-bottom:1px solid var(--fw-line-2);background:var(--fw-s2)}
.fw .fim-model-top{display:flex;align-items:center;gap:6px;min-width:0;padding:0;border:0;background:transparent}
.fw .fim-model-fam{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:space-between;gap:6px;min-width:72px;height:var(--fw-ctl-h);margin:0;padding:0 8px 0 10px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;cursor:pointer}
.fw .fim-model-fam:hover{background:var(--fw-hover)}
.fw .fim-model-fam[aria-expanded=true]{border-color:var(--fw-accent-ring)}
.fw .fim-model-fam .fim-chev{flex:none;width:14px;height:14px;color:var(--fw-t3);transform:rotate(0deg)}
.fw .fim-model-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw .fim-model-top .fim-model-dot{margin:0 -4px}
.fw .fim-model-top .fim-model-chips{flex:0 0 auto;min-width:0;width:auto}
.fw .fim-model-chips > button{min-width:max-content}
.fw .fim-model-files-btn{flex:none;width:var(--fw-ctl-h);padding:0}
.fw .fim-model-files-btn[aria-expanded=true]{box-shadow:0 0 0 1px var(--fw-accent-ring)}
.fw .fim-model-health{color:var(--fw-err)}
.fw .fim-model-k,.fw .fim-model-fstate,.fw .fim-model-note{color:var(--fw-t3)}
.fw .fim-model-pop{position:absolute;z-index:40;left:12px;right:12px;top:calc(12px + var(--fw-ctl-h) + 4px);display:flex;flex-direction:column;gap:4px;max-height:min(420px,60vh);padding:6px;border-radius:var(--fw-r2);background:var(--fw-s3);box-shadow:var(--fw-shadow),0 0 0 1px var(--fw-line-2);overflow:auto}
.fw .fim-model-search{position:relative;display:flex;align-items:center}
.fw .fim-model-search .fw-ic{position:absolute;left:8px;width:14px;height:14px;color:var(--fw-t3);pointer-events:none}
.fw .fim-model-search .fw-input{padding-left:28px}
.fw .fim-model-opts{display:flex;flex-direction:column;gap:1px}
.fw .fim-model-opt{flex-direction:row;align-items:center;gap:8px;min-height:30px;padding:0 8px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fw .fim-model-opt:hover:not(:disabled){background:var(--fw-hover)}
.fw .fim-model-opt[aria-selected=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw .fim-model-opt:disabled{border-style:solid;border-color:transparent;color:var(--fw-t3);cursor:not-allowed}
.fw .fim-model-opt .fim-model-ic{flex:none;width:16px;height:16px;color:var(--fw-t3)}
.fw .fim-model-opt-n{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw .fim-model-on{flex:none;width:14px;height:14px;color:var(--fw-t1);stroke-width:2}
.fw .fim-model-more{display:flex;align-items:center;gap:4px;margin-top:2px;padding-top:4px;border-top:1px solid var(--fw-line)}
.fw .fim-model-more-h{flex:1 1 auto;display:flex;align-items:center;gap:6px;height:28px;padding:0 6px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fw .fim-model-more-h:hover{background:var(--fw-hover);color:var(--fw-t1)}
.fw .fim-model-more-h .fw-ic{width:16px;height:16px;color:var(--fw-t1)}
.fw .fim-model-copy{flex:none;height:28px;font-weight:500;color:var(--fw-t3)}
.fw .fim-model-panel{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s3)}
.fw .fim-model-ftools{display:flex;gap:6px}
.fw .fim-model-ftools .fw-btn{flex:none;width:var(--fw-ctl-h);padding:0}
.fw .fim-model-panel .fim-model-role{display:flex;flex-direction:column;align-items:stretch;gap:2px}
.fw .fim-model-panel .fim-model-role > .fw-pctl{width:100%}
/* WP6 M4: reference slots */
.fw .fim-refs{display:flex;flex-direction:column;gap:6px}
.fw .fim-refs-h{display:flex;align-items:center;justify-content:space-between}
.fw .fim-refs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}
.fw .fim-ref{display:flex;flex-direction:column;gap:4px;min-width:0}
.fw .fim-ref.is-over .fim-ref-pic{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.fw .fim-ref-pic{position:relative;display:grid;place-items:center;aspect-ratio:1;border-radius:0;background:var(--fw-s0);border:1px solid var(--fw-line-2);overflow:hidden;color:var(--fw-t3);cursor:grab}
.fw .fim-ref.is-add .fim-ref-pic{cursor:default}
.fw .fim-ref-pic img{width:100%;height:100%;object-fit:cover}
.fw .fim-ref-n{position:absolute;left:4px;top:4px;min-width:18px;height:18px;padding:0 4px;border-radius:2px;background:rgb(0 0 0 / .7);color:#fff;font-size:var(--fw-fs,.75rem);line-height:18px;text-align:center}
.fw .fim-ref-x,.fw .fim-ref-up{position:absolute;top:2px;width:24px;height:24px;padding:0}
.fw .fim-ref-x{right:2px}
.fw .fim-ref-up{right:28px}
.fw .fim-ref .fw-select{height:26px;font-size:var(--fw-fs,.75rem)}
.fw .fim-target-wide{grid-template-columns:minmax(0,1fr);gap:4px}
.fw .fim-target-bool{grid-template-columns:minmax(0,1fr) auto}
.fw .fim-target-bool > .fw-lbl{overflow:hidden;text-overflow:ellipsis}
.fw .fim-target-check input{width:16px;height:16px}
.fw .fim-target-text{height:auto;min-height:52px;padding:6px 10px;resize:vertical;line-height:1.5}
/* rail */
.fw-rail{grid-area:rail;display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px 0;background:var(--fw-s1);border-right:1px solid var(--fw-line);min-height:0;overflow:hidden}
.fw-tool{width:36px;height:36px}
.fw-tool .fw-ic{width:18px;height:18px}
.fw-tool[aria-disabled=true]{opacity:.4}
.fw-rail-sep{flex:none;width:24px;height:1px;margin:3px 0;background:var(--fw-line-2)}
.fw-rail-q{width:36px;height:36px;margin-top:auto}
.fw-rail-q[aria-pressed=true],.fw-tool[aria-pressed=true]{background:var(--fw-press);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fw-rail-q .fw-ic{width:18px;height:18px}
/* R3 edit canvas: Original + selection tint at source size, ants at screen size */
.fw-edit{position:absolute;inset:0}
.fw-edit-pic{pointer-events:none}
.fw-dev-canvas{position:absolute;pointer-events:none;border-radius:0;image-rendering:auto}
.fw-mask-ov{position:absolute;pointer-events:none;border-radius:0;image-rendering:auto}
.fw-masks,.fw-mask-comps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.fw-mask-row{min-height:36px;padding:2px 2px 2px 4px;gap:8px}
.fw-mask-thumb{flex:none;box-sizing:border-box;width:40px;height:28px;object-fit:contain;border:1px solid var(--fw-line-2);border-radius:0;background:var(--fw-s0);image-rendering:auto}
.fw-mask-row.is-off .fw-mask-thumb{opacity:.45}
.fw-gen-field{display:flex;flex-direction:column;gap:4px}
/* Five operations share the panel width: one row while the full names fit, otherwise they wrap to a second
   row (never cut, never wider than the panel). The body's one column never grows past the panel either: one
   too-wide row used to widen every row of the Generative body (bench, 1400 px window: 6 px past the edge). */
.fw-gen>.fw-sec-b{grid-template-columns:minmax(0,1fr)}
.fw-gen-opwrap{min-width:0}
.fw .fw-seg.is-fill[data-testid=fw-gen-op] > button{flex:1 1 auto;width:auto;min-width:0;padding:0 6px}
/* Too narrow for one row (measured, use-image-generative opNamesOverflow): area operations above, whole-picture below. */
.fw .fw-seg.is-fill.is-rows2[data-testid=fw-gen-op]{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));height:auto}
.fw .fw-seg.is-rows2[data-testid=fw-gen-op] > button{grid-column:span 2;padding:0 4px}
.fw .fw-seg.is-rows2[data-testid=fw-gen-op] > button:nth-child(n+4){grid-column:span 3}
.fw-pctl>.fw-btn.fw-devrow-reset{flex:none;width:22px;height:24px;min-width:0;padding:0;color:color-mix(in srgb,var(--ui-base) 42%,transparent)}
.fw-pctl>.fw-btn.fw-devrow-reset:hover{color:var(--fw-t1)}
.fw-pctl>.fw-devrow-reset[aria-hidden=true]{visibility:hidden}
/* Color > WB: label, As Shot / Auto, the picker and its reset on one row (the slider rows' columns). */
.fw-wbrow{display:grid;grid-template-columns:minmax(0,1fr) 112px 24px 22px;align-items:center;column-gap:2px;min-width:0;min-height:var(--fw-ctl-h)}
.fw-wbrow>.fw-lbl{min-width:0;line-height:18px;color:var(--fw-t3);cursor:default}
.fw-wbrow>.fw-select{height:24px}
.fw-wbrow>.fw-btn.fw-wb-pick{width:24px;height:24px;min-width:0;padding:0;color:var(--fw-t1)}
.fw-wbrow>.fw-btn.fw-wb-pick .fw-ic{width:16px;height:16px}
.fw-wbrow>.fw-btn.fw-devrow-reset{width:22px;height:24px;min-width:0;padding:0;justify-self:end;color:color-mix(in srgb,var(--ui-base) 42%,transparent)}
.fw-wbrow>.fw-btn.fw-devrow-reset:hover{color:var(--fw-t1)}
.fw-wbrow>.fw-devrow-reset[aria-hidden=true]{visibility:hidden}
/* Adjust > Presets: label column, the list (or the name being typed), two icon buttons; Copy / Paste. */
.fw-presetrow{display:grid;grid-template-columns:68px minmax(0,1fr) 24px 24px;align-items:center;column-gap:2px;min-width:0;min-height:var(--fw-ctl-h)}
.fw-presetrow.is-copy{grid-template-columns:68px minmax(0,1fr) minmax(0,1fr)}
.fw-presetrow.is-copy>.fw-btn+.fw-btn{margin-left:6px}
.fw-presetrow>.fw-lbl{min-width:0;color:var(--fw-t3);cursor:default}
.fw-presetrow>.fw-select,.fw-presetrow>.fw-input{height:24px;min-width:0;width:100%;text-align:left}
.fw-presetrow>.fw-btn.fw-btn-icon{width:24px;height:24px;min-width:0;padding:0}
.fw-presetrow>.fw-btn:not(.fw-btn-icon){min-width:0;height:24px}
.fw-light-padrow{align-items:start}
.fw-light-padrow>.fw-pctl{align-items:start}
.fw-light-pad{position:relative;flex:none;width:112px;height:112px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:radial-gradient(circle closest-side at center,var(--fw-s1) 0,var(--fw-s1) calc(100% - 7px),var(--fw-line-2) calc(100% - 6px),var(--fw-s0) calc(100% - 5px));cursor:crosshair;touch-action:none;outline:none}
.fw-light-pad:focus-visible{border-color:var(--fw-t3)}
.fw-light-pad-dot{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--fw-t1);box-shadow:0 0 0 2px var(--fw-s0);pointer-events:none}
.fw-light-pad-dot.is-behind{background:transparent;box-shadow:inset 0 0 0 2px var(--fw-t1),0 0 0 2px var(--fw-s0)}
.fw .fw-gen-text{display:block;width:100%;min-height:52px;margin:0;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t1);padding:6px 10px;font:inherit;font-size:var(--fw-fs,.75rem);line-height:1.45;resize:vertical;outline:none}
.fw .fw-gen-text:focus-visible{border-color:var(--fw-t3)}
.fw-gen-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fw-gen-job{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:28px;font-size:var(--fw-fs,.75rem);color:var(--fw-t3)}
.fw-gen-stop{margin-left:auto}
.fw-accept{display:grid;gap:6px;margin-top:10px;padding-top:10px;border-top:1px solid var(--fw-line)}
.fw-accept-btn{width:100%}
.fw-gen-lives{flex-basis:100%;display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:4px}
.fw-gen-live{margin:0;display:flex;flex-direction:column;gap:2px;min-width:0}
.fw-gen-live img,.fw-gen-live-empty{display:block;width:100%;aspect-ratio:1;object-fit:contain;background:var(--fw-s0);border-radius:0}
.fw-gen-live figcaption{font-size:var(--fw-fs,.75rem);color:var(--fw-t3);font-variant-numeric:tabular-nums}
.fw-gen-job[data-state=failed]{color:var(--fw-t1)}
.fw-gen-list{display:flex;flex-direction:column;gap:2px}
.fw-gen-layer{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:36px;padding:2px}
.fw-gen-variants{order:9;flex-basis:100%;display:flex;gap:4px;padding:0 0 4px 72px}
.fw .fw-gen-lthumb{flex:none;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border:1px solid var(--fw-line-2);background:var(--fw-s0)}
.fw .fw-gen-lthumb img{display:block;max-width:100%;max-height:100%;border-radius:0}
.fw .fw-gen-layer[data-on=false] .fw-gen-lthumb img{opacity:.45}
.fw .fw-gen-vthumb{position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;margin:0;padding:1px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s0);color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer}
.fw .fw-gen-vthumb img{display:block;max-width:100%;max-height:100%;border-radius:0}
.fw .fw-gen-vthumb[data-thumb=true] span{position:absolute;left:2px;bottom:1px;padding:0 3px;background:color-mix(in srgb,var(--fw-s0) 70%,transparent);color:var(--fw-t1);line-height:16px}
.fw .fw-gen-vthumb:hover:not(:disabled){border-color:var(--fw-t3)}
.fw .fw-gen-vthumb[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw .fw-gen-vthumb:disabled{cursor:default;color:var(--fw-t3)}
.fw .fw-gen-vthumb:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fw-gen-layer[data-on=false] .fw-gen-name{color:var(--fw-t3)}
.fw-gen-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--fw-fs,.75rem)}
.fw-mask-row[aria-current=true]{background:var(--fw-s3)}
.fw-mask-row.is-off .fw-mask-pick{color:var(--fw-t3)}
.fw-mask-pick{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;flex:1;min-width:0;min-height:28px;padding:0;border:0;background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fw-mask-pick>b{font-weight:500}
.fw-mask-pick>span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--fw-fs,.75rem)}
.fw-mask-comp{display:flex;align-items:center;gap:6px;min-height:28px;padding:0 2px 0 22px;border-radius:var(--fw-r1)}
.fw-mask-comp>.fw-mask-pick{flex-direction:row;align-items:center;color:var(--fw-t3)}
.fw-mask-comp[aria-current=true]{background:var(--fw-s2)}
.fw-mask-comp[aria-current=true]>.fw-mask-pick{color:var(--fw-t1);font-weight:500}
.fw-mask-op{width:14px;text-align:center;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fw .fw-menu.fw-mask-menu{position:relative;z-index:3;align-self:stretch}
.fw-mask-ops>.fw-btn{flex:1}
.fw-menu-h{padding:8px 10px 2px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);font-weight:600}
.fw-mask-pickline{display:flex;align-items:center;gap:6px;min-height:28px;padding:2px 2px 2px 8px;border-radius:var(--fw-r1);background:var(--fw-s2);color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.fw-mask-pickline>.fw-input{min-width:0}
.fw-mask-st{display:inline-grid;place-items:center;flex:none;width:24px;height:24px;color:var(--fw-t3)}
.fw .fw-mask-st.is-failed{color:var(--fw-err)}
.fw-dev-canvas.is-px{image-rendering:pixelated}
.fw .fw-edit-pic img{image-rendering:auto}
.fw .fw-edit-pic.is-px img,.fw-sel-tint.is-px{image-rendering:pixelated}
.fw-sel-tint{position:absolute;pointer-events:none}
.fw-sel-ants{position:absolute;left:0;top:0;pointer-events:none}
.fw-edit-hit{position:absolute;inset:0;touch-action:none}
.fw-edit-hit[data-tool=rect],.fw-edit-hit[data-tool=lasso],.fw-edit-hit[data-tool=object]{cursor:crosshair}
.fw-edit-hit[data-tool=brush],.fw-edit-hit[data-tool=eraser]{cursor:crosshair}
.fw-canvas[data-tool=hand] .fw-edit-hit{cursor:grab}
.fw-obj-wait [data-spinner],.fw-obj-wait .glyph-spinner{color:var(--fw-accent-ring)}
.fw-obj-wait{position:absolute;z-index:3;display:flex;align-items:center;gap:6px;transform:translate(10px,-50%);padding:4px 8px;border-radius:var(--fw-r1);background:rgb(8 8 10 / .86);box-shadow:0 0 0 1px var(--fw-line-2);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);white-space:nowrap;pointer-events:none}
/* options bar per tool */
.fw-topts{display:flex;align-items:center;gap:8px;min-width:0;padding-left:8px;border-left:1px solid var(--fw-line)}
.fw-topt{display:flex;align-items:center;gap:6px;flex:none}
.fw-topt .fw-num{width:84px}
.fw-topt-hint{white-space:nowrap}
.fw-obj-bar{gap:6px;padding-left:8px;border-left:1px solid var(--fw-line)}
.fw-obj-words{width:180px;flex:none}
.fw-edit-wrap{position:absolute;inset:0}
.fw-obj-line{position:absolute;z-index:4;left:12px;right:12px;top:10px;display:flex;align-items:center;gap:8px;max-width:640px;margin:0 auto;padding:4px 4px 4px 12px;border-radius:var(--fw-r1);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1);font-size:var(--fw-fs,.75rem)}
.fw-obj-line::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:var(--fw-err)}
.fw-modes button{padding:0 6px;min-width:30px}
.fw-modes .fw-ic{width:16px;height:16px}
/* inspector selection */
.fw-btnrow{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.fw-op-result{display:flex;flex-direction:column;gap:6px;padding-top:6px}
.fw-op-result .fw-gen-variants{order:0;padding:0}
.fw .fw-op-accept{width:100%;flex:none;height:var(--fw-ctl-h)}
.fw-btnrow.fw-btnrow2{grid-template-columns:repeat(2,minmax(0,1fr))}
.fw-btnrow .fw-btn{padding:0 6px}
.fw-selops{display:grid;grid-template-columns:76px repeat(2,minmax(0,1fr));gap:6px;align-items:center}
.fw-selops .fw-num{width:100%}
.fw-selops .fw-span2{grid-column:span 2}
.fw-sel-cap{margin-top:2px}
/* selection parity: context menu, modify dialogs, Select and Mask, quick mask options */
.fw-menu-scrim{position:absolute;inset:0;z-index:80}
.fw-menu{position:absolute;z-index:81;display:flex;flex-direction:column;padding:4px;border-radius:var(--fw-r2);background:var(--fw-s3);box-shadow:var(--fw-shadow),0 0 0 1px var(--fw-line-2)}
.fw .fw-menu-i{display:flex;align-items:center;gap:12px;height:28px;padding:0 10px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:default}
.fw .fw-menu-i:hover:not([aria-disabled=true]),.fw .fw-menu-i:focus-visible{background:var(--fw-sel-bg);outline:none}
.fw .fw-menu-i[aria-disabled=true]{color:var(--fw-t3)}
.fw-menu-k{flex:none;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums}
.fw-menu-sep{height:1px;margin:4px 6px;background:var(--fw-line-2)}
.fw-dlg{position:absolute;z-index:60;top:12px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:10px;width:min(340px,calc(100% - 24px));padding:14px 16px;border-radius:var(--fw-r2);background:var(--fw-s3);box-shadow:var(--fw-shadow),0 0 0 1px var(--fw-line-2);color:var(--fw-t1);font-size:var(--fw-fs,.75rem)}
.fw-dlg-t{margin:0;font-weight:600;font-size:var(--fw-fs-title,.875rem)}
.fw-dlg-row{display:flex;align-items:center;gap:8px}
.fw-dlg-row > .fw-lbl{width:96px;flex:none}
.fw-dlg-row .fw-num{width:96px}
.fw-dlg-f{display:flex;align-items:center;gap:8px;margin-top:2px}
.fw-check{display:inline-flex;align-items:center;gap:6px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);white-space:nowrap;cursor:pointer}
.fw-check input{width:14px;height:14px;margin:0;accent-color:var(--fw-accent)}
/* Shared dark checkbox (WP7 carry-over): token colours, no native light box. */
.fw .fw-cb,.fw .fw-check input[type=checkbox]{appearance:none;-webkit-appearance:none;flex:none;display:inline-grid;place-items:center;width:14px;height:14px;margin:0;border:1px solid var(--fw-line-2);border-radius:3px;background:var(--fw-s0);cursor:pointer}
.fw .fw-cb:hover,.fw .fw-check input[type=checkbox]:hover{border-color:var(--fw-t3)}
.fw .fw-cb:checked,.fw .fw-check input[type=checkbox]:checked{border-color:var(--fw-accent);background:var(--fw-accent)}
.fw .fw-cb:checked::after,.fw .fw-check input[type=checkbox]:checked::after{content:"";width:7px;height:3px;margin-top:-2px;border-left:2px solid var(--fw-on-accent);border-bottom:2px solid var(--fw-on-accent);transform:rotate(-45deg)}
.fw .fw-cb:focus-visible,.fw .fw-check input[type=checkbox]:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fw .fw-cb:disabled,.fw .fw-check input[type=checkbox]:disabled{opacity:.5;cursor:not-allowed}
.fw-checks{display:flex;flex-wrap:wrap;gap:6px 14px}
.fw-swatches{display:flex;gap:6px}
.fw .fw-swatch{width:20px;height:20px;padding:0;border:0;border-radius:2px;box-shadow:0 0 0 1px var(--fw-line-2);cursor:pointer}
.fw .fw-swatch[aria-pressed=true]{box-shadow:0 0 0 2px var(--fw-s3),0 0 0 4px var(--fw-t1)}
.fw-sm-views{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.fw .fw-sm-v{display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fw .fw-sm-v:hover{background:var(--fw-hover);color:var(--fw-t1)}
.fw .fw-sm-v[aria-pressed=true]{background:var(--fw-sel-bg);color:var(--fw-t1);box-shadow:var(--fw-sel-shadow)}
.fw-sm-v > span:nth-child(2){flex:1 1 auto}
.fw-sm-sw{flex:none;width:22px;height:14px;border-radius:2px;box-shadow:0 0 0 1px var(--fw-line-2);background:#777}
.fw-sm-sw.is-onion,.fw-sm-sw.is-layers{background:repeating-conic-gradient(#fff 0 25%,#c8c8c8 0 50%) 0 0/8px 8px}
.fw-sm-sw.is-onion{box-shadow:inset 6px 0 0 #9a6b5a,0 0 0 1px var(--fw-line-2)}
.fw-sm-sw.is-ants{background:transparent;box-shadow:none;border:1px dashed var(--fw-t3)}
.fw-sm-sw.is-overlay{background:linear-gradient(90deg,#9a6b5a 50%,#d9473f 50%)}
.fw-sm-sw.is-black{background:linear-gradient(90deg,#9a6b5a 50%,#000 50%)}
.fw-sm-sw.is-white{background:linear-gradient(90deg,#9a6b5a 50%,#fff 50%)}
.fw-sm-sw.is-bw{background:linear-gradient(90deg,#fff 50%,#000 50%)}
.fw-topt-title{font-weight:600;color:var(--fw-t1)}
.fw .fw-edit-why{flex:1 1 100%;white-space:normal;overflow:visible}
.fw-rail[data-locked=true] .fw-tool{opacity:.45}
.fw-edit-fill-w{flex:1 1 auto;display:flex}
.fw .fw-edit-fill{flex:1 1 auto}
.fw-edit-hit[data-tool=wand]{cursor:crosshair}
.fw-edit-hit[data-hover=xf-nwse]{cursor:nwse-resize}
.fw-edit-hit[data-hover=xf-nesw]{cursor:nesw-resize}
.fw-edit-hit[data-hover=xf-ew]{cursor:ew-resize}
.fw-edit-hit[data-hover=xf-ns]{cursor:ns-resize}
.fw-sec .fw-row > .fw-input{flex:1 1 auto;min-width:0;width:auto}
.fw-sec .fw-row > .fw-btn{flex:none}
.fw .fw-pic.fw-edit-pic{border-radius:0}
.fw-sel-line{font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-saved-list > li{padding-right:0}
.fw-hist > li.is-undone{opacity:.5}
/* layers */
.fw-layers{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.fw-layer{display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 6px;border-radius:var(--fw-r1);min-width:0}
.fw-layer.is-orig{background:var(--fw-sel-bg);box-shadow:inset 0 0 0 1px var(--fw-line-2)}
.fw-layer-th{flex:none;width:36px;height:36px;border-radius:0;object-fit:contain;background:var(--fw-s0);box-shadow:0 0 0 1px var(--fw-line-2)}
.fw-layer-th.is-sel{display:grid;place-items:center;background:var(--fw-s0);color:var(--fw-t3)}
.fw-layer-t{display:grid;min-width:0;flex:1 1 auto}
.fw-layer-t b{color:var(--fw-t1);font-weight:600}
.fw-layer-t .fw-faint{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.fw-layer-lock{flex:none;display:grid;place-items:center;width:24px;height:24px;color:var(--fw-t3)}
.fw-sha{font-family:ui-monospace,Consolas,monospace;font-size:var(--fw-fs,.75rem);word-break:break-all;white-space:normal}
/* options bar */
.fw-bar{grid-area:bar;display:flex;align-items:center;gap:12px;min-width:0;padding:0 8px;border-bottom:1px solid var(--fw-line);background:var(--fw-s1);overflow:hidden}
.fw-agent{min-width:0;max-width:40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-zoom{display:flex;align-items:center;gap:2px;flex:none;padding-left:8px;border-left:1px solid var(--fw-line)}
.fw-zoomv{min-width:64px;padding:0 8px}
.fw-zoom-x{padding:0 8px;font-weight:400}
.fw-cmd{flex:none;gap:8px;color:var(--fw-t3)}
/* canvas */
.fw-canvas{grid-area:canvas;position:relative;min-width:0;min-height:0;overflow:hidden;background:var(--fw-stage);container-type:size;outline:none}
.fw-canvas[data-tool=hand]{cursor:grab}
.fw-canvas[data-tool=hand]:active{cursor:grabbing}
.fw .fw-pic{position:absolute;aspect-ratio:auto;border-radius:0;background:var(--fw-s0);border:0;box-shadow:0 0 0 1px var(--fw-line)}
.fw .fw-pic img{width:100%;height:100%;object-fit:contain}
.fw.is-empty .fw-pic{background:transparent;box-shadow:none;border:1px dashed var(--fw-line-2)}
.fw .fw-pic.is-running{box-shadow:0 0 0 1px var(--fw-t3)}
.fw .fim-wait>:first-child{color:var(--fw-t3)}
.fw .fsh-box .fim-wait,.fw .fsh-box .fim-wait>:first-child{color:var(--fw-on-scrim)}
.fw-later{position:absolute;inset:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;margin:0;text-align:center;color:var(--fw-t3)}
.fw-later b{color:var(--fw-t1);font-size:var(--fw-fs-title,.875rem)}
.fw-cmp{position:absolute;inset:12px 24px;display:flex;gap:12px;align-items:flex-start;justify-content:center}
.fw .fim-cmp-cap{color:var(--fw-t3);max-width:min(100cqh - 48px,(100cqw - 60px) / 2)}
.fw .fw-cmp .fim-rbox{width:min(100cqh - 48px,(100cqw - 60px) / 2);border:0;box-shadow:0 0 0 1px var(--fw-line)}
.fw-vary{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;padding:12px 16px}
.fw-vary[hidden]{display:none}
.fw-vary .iwb-vary{border:0;padding:0;background:transparent}
.fw-vary .iwb-grid{max-width:calc((100cqh - 190px) * var(--cols,2));margin:0 auto;width:100%}
.fw .iwb-label,.fw .iwb-hint,.fw .iwb-note,.fw .iwb-frozen,.fw .iwb-frozen b,.fw .iwb-cell-state{color:var(--fw-t3)}
.fw .iwb-note,.fw .iwb-frozen,.fw .iwb-cell-state,.fw .iwb-hint{font-size:var(--fw-fs,.75rem)}
.fw .iwb-cell-foot{flex-wrap:wrap;row-gap:3px}
.fw .iwb-cell-label{flex:0 0 auto;max-width:100%}
/* picture actions under the canvas */
.fw-cap{grid-area:cap;position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;min-height:44px;box-sizing:border-box;padding:7px 8px 7px 12px;border-top:1px solid var(--fw-line);background:var(--fw-s1)}
.fw-cap > :not(.fim-sum):not(.fim-frame-issue){flex:none}
.fw-cap > .fsp-film.has-panel{order:1}
/* Add to film… without a project: the reason shares the row (ellipsized, full text in the button's title) instead of pushing Close onto a second row. */
.fw-cap > .fsp-film:not(.has-panel){flex:1 1 0;flex-wrap:nowrap;min-width:0}
.fw-cap > .fsp-film:not(.has-panel) > .fsp-film-btn{flex:none}
.fw-cap > .fsp-film:not(.has-panel) > .fsp-film-why{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* narrow bar: the picture actions keep their icons and lose their words (title + aria-label stay) */
.fw-cap{container:fw-cap/inline-size}
@container fw-cap (max-width:560px){.fw-cap > .fw-btn:not(.fw-cap-clear):has(.fw-ic){width:var(--fw-ctl-h);padding:0}.fw-cap > .fw-btn:not(.fw-cap-clear):has(.fw-ic) .fw-btn-t{display:none}.fw .fw-cap .fim-sum{flex:1 1 0;min-width:0}}
.fw-cap-sep{flex:none;width:1px;height:20px;margin:0 6px;background:var(--fw-t3)}
.fw .fw-cap-clear:hover:not(:disabled){color:var(--fw-err);background:color-mix(in srgb,var(--fw-err) 12%,transparent)}
.fw-cap .fim-frame-issue{position:absolute;left:12px;right:12px;bottom:calc(100% + 4px);margin:0;padding:4px 8px;background:var(--fw-s2);border:1px solid var(--fw-line)}
/* w2-shell: the Media column takes 256 px left of the page; the summary yields before the actions wrap to a second row. */
.fw .fim-sum{flex:1 1 96px;min-width:0;color:var(--fw-t3)}
.fw .fim-sum b{color:var(--fw-t1)}
.fw .fim-keep{display:inline-flex;align-items:center;gap:8px;height:var(--fw-ctl-h);padding:0 12px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);font-weight:600}
.fw .fim-keep:hover:not(:disabled):not([aria-disabled=true]){background:var(--fw-hover);color:var(--fw-t1)}
.fw .fim-keep:disabled,.fw .fim-keep[aria-disabled=true]{cursor:not-allowed;color:var(--fw-t3);opacity:1}
.fw .fim-keep.is-small{height:24px;padding:0 8px}
.fw .fim-keep.is-kept{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw .fim-keep.is-kept span{color:var(--ui-yellow)}
.fw .fim-star{color:#f3c969;background:rgb(8 8 10 / .78)}
/* dock */
.fw-dock{grid-area:dock;display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--fw-s2);border-left:1px solid var(--fw-line)}
.fw-dtabs{flex:none;display:flex;align-items:stretch;height:36px;padding:0 4px 0 8px;border-bottom:1px solid var(--fw-line);container:fw-dtabs/inline-size}
.fw-tab[data-icon] .fw-ic{display:none}
@container fw-dtabs (max-width:259px){.fw-tab[data-icon] .fw-ic{display:block;width:16px;height:16px}.fw-tab[data-icon] .fw-tab-l{display:none}}
.fw-dbody{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-content:start;padding:8px 12px 12px}
.fw-meta{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 12px;margin:0}
.fw-meta dt{color:var(--fw-t3)}
.fw-meta dd{margin:0;min-width:0;color:var(--fw-t1);text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw-missing-dot{display:inline-block;width:6px;aspect-ratio:1;margin-left:6px;border-radius:50%;background:var(--fw-warn);vertical-align:middle}
.fw-prompt-read{margin:0;max-height:120px;overflow-y:auto;padding:8px;border-radius:var(--fw-r1);background:var(--fw-s1);border:1px solid var(--fw-line);color:var(--fw-t3);white-space:pre-wrap;overflow-wrap:anywhere}
.fw-hist{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.fw-hist > li{display:flex;align-items:center;gap:8px;min-height:30px;padding:0 4px;border-radius:var(--fw-r1);color:var(--fw-t1);min-width:0}
.fw-hist > li > .fw-grow{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-hist > li[aria-current=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw-hist-btn{display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:30px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.fw-hist-btn:disabled{cursor:default}
.fw-hist-btn .fw-grow{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-hist-th{flex:none;width:28px;height:28px;border-radius:0;object-fit:cover;box-shadow:0 0 0 1px var(--fw-line-2)}
.fw .fw-ic.is-kept{color:var(--ui-yellow);fill:currentColor}
.fw-kept-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.fw .fim-take{border-color:var(--fw-line);border-radius:0}
.fw .fim-take[aria-current=true]{box-shadow:0 0 0 2px var(--fw-pick)}
.fw-take-shoot{width:100%;height:auto;min-height:24px;padding:2px 6px;font-weight:400;white-space:normal;line-height:1.25}
/* split pane (container < 900 px): canvas first; the inspector shrinks to the
   prompt + Generate under the canvas, and inspector or dock open as ONE side sheet. */
@container fim (max-width:899px){
  .fw,.fw.no-controls,.fw.is-right{--fw-rail-w:40px;grid-template-columns:var(--fw-rail-w) minmax(0,1fr);grid-template-rows:34px minmax(0,1fr) auto auto;grid-template-areas:"rail bar" "rail canvas" "rail cap" "rail insp"}
  .fw.no-controls .fw-insp{display:flex}
  .fw-ctl-toggle,.fw-zoom-x,.fw-cmd .fw-btn-t,.fw-cmd .fw-kbd{display:none}
  .fw-cmd{width:var(--fw-ctl-h);padding:0}
  .fw-tool{width:32px;height:32px}
  .fw-bar{gap:12px;padding:0 6px}
  .fw-ws button{padding:0 8px}
  .fw-zoom{padding-left:4px}
  .fw-zoomv{min-width:64px}
  .fw-cap{padding:7px 4px 7px 8px}
  .fw .fim-sum{flex:1 1 0;min-width:96px}
  .fw-insp,.fw.is-right .fw-insp{border-right:0;border-left:0;border-top:1px solid var(--fw-line-2)}
  .fw:not([data-sheet=controls]) .fw-insp-b{flex:0 0 auto;overflow:hidden}
  .fw:not([data-sheet=controls]) .fw-insp-b > :not(.fim-prompt):not(.iwb-restore){display:none}
  .fw:not([data-sheet=controls]) .fim-prompt > .fw-sec-h,.fw:not([data-sheet=controls]) [data-testid=image-action-bar]{display:none}
  .fw:not([data-sheet=controls]) .fim-prompt > .fw-sec-b{padding:6px 8px 0;gap:2px}
  /* w15-ui (DESIGN.md §2 Inspector 3): the prompt is the only section shown here, so it is the last: no rule under it. */
  .fw:not([data-sheet=controls]) .fw-insp-b > .fim-prompt{border-bottom:0}
  .fw:not([data-sheet=controls]) .fw-composer:not(.is-open) textarea{min-height:0;max-height:52px;overflow-y:auto!important;padding:5px 8px}
  .fw:not([data-sheet=controls]) .fw-cue{display:none}
  .fw-insp-f{flex-wrap:nowrap;padding:6px 8px;box-shadow:none}
  .fw-why{flex:1 1 auto;order:0;text-align:right}
  .fw-why:empty{display:block}
  .fw-generate{flex:0 0 auto}
  .fw:not([data-sheet=controls]) .fw-insp-f>.fw-meta-line{display:none}
  .fw-sheetbtns{display:flex;gap:2px;flex:none}
  .fw[data-sheet=controls] .fw-insp{grid-area:auto;position:absolute;z-index:30;inset:0 0 0 var(--fw-rail-w);border-top:0;box-shadow:var(--fw-shadow)}
  .fw[data-sheet=controls] .fw-insp-f{flex-wrap:wrap}
  .fw[data-sheet=controls] .fw-why{flex:1 1 100%;order:-1;text-align:center}
  /* w35-ui item 9 (critic #2, P1): in Edit, adjusting must keep the picture in view: Properties open as a split under the
     canvas (the inspector's grid row, at most 55 % of the page), never a sheet over the picture. */
  .fw[data-ws=edit][data-sheet=controls] .fw-insp{position:relative;grid-area:insp;inset:auto;z-index:auto;max-height:55cqh;min-height:0;box-shadow:none;border-top:1px solid var(--fw-line-2)}
  .fw[data-ws=edit][data-sheet=controls] .fw-insp-b{flex:1 1 auto;min-height:0;overflow:auto}
  .fw-dock{display:none}
  .fw-split,.fw-pstrip{display:none}
  .fw[data-sheet=dock] .fw-dock{grid-area:auto;display:flex;position:absolute;z-index:30;inset:0 0 0 var(--fw-rail-w);border-left:0;box-shadow:var(--fw-shadow)}
  .fw[data-sheet=dock] .fw-dtabs{display:none}
  .fw[data-sheet] .fw-sheet-h{display:flex;flex:none;align-items:center;gap:8px;height:44px;padding:0 8px;border-bottom:1px solid var(--fw-line-2);background:var(--fw-s1)}
  .fw-later{inset:8px}
}
@container fim (max-width:459px){
  .fw-cap .fim-sum{display:none}
  .fw-cap{padding:7px 4px;gap:2px}
  .fw-cmp{inset:8px}
  .fw .fw-cmp .fim-rbox{width:min(100cqh - 40px,(100cqw - 28px) / 2)}
  .fw .fim-cmp-cap{max-width:min(100cqh - 40px,(100cqw - 28px) / 2)}
}
`+ FW_INSPECTOR_CSS
export { FW_SPIN_CSS, FW_TOKENS, FW_NEUTRAL, FW_CSS };
