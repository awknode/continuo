// Style browser skin. Hermes workstation tokens only (--fw-*), scoped under
// .stb so nothing leaks into the rest of the Image module.
const STYLE_BROWSER_CSS = `
.stb-scrim{position:absolute;inset:0;z-index:70;background:rgb(0 0 0 / .66)}
.stb{position:absolute;z-index:75;inset:24px;display:grid;grid-template-columns:200px minmax(0,1fr) 340px;grid-template-rows:48px minmax(0,1fr);
  grid-template-areas:"head head head" "cats grid detail";border-radius:var(--fw-r2);background:var(--fw-s1);box-shadow:var(--fw-shadow);overflow:hidden;color:var(--fw-t3)}
@container fim (max-width:1280px){.stb{inset:12px;grid-template-columns:176px minmax(0,1fr) 296px}}
@container fim (max-width:900px){.stb{inset:0;border-radius:0;grid-template-columns:minmax(0,1fr);grid-template-rows:48px auto minmax(0,1fr) minmax(0,40%);grid-template-areas:"head" "cats" "grid" "detail"}
  .stb-detail{border-left:0;border-top:1px solid var(--fw-line)}.stb-detail-b .stb-img{width:min(100%,160px)}.stb-detail.is-empty{display:none}.stb-cats{border-right:0;border-bottom:1px solid var(--fw-line);max-height:132px}}
.stb-head{grid-area:head;display:flex;align-items:center;gap:8px;padding:0 8px 0 16px;border-bottom:1px solid var(--fw-line-2);background:var(--fw-s2)}
.stb-title{flex:none;color:var(--fw-t1);font-weight:600;font-size:var(--fw-fs-title,.875rem)}
.stb-q{position:relative;flex:0 1 420px;display:flex;align-items:center;min-width:120px;margin:0 8px 0 12px}
.stb-q .fw-ic{position:absolute;left:8px;width:16px;height:16px;color:var(--fw-t3);pointer-events:none}
.stb-q .fw-input{padding-left:30px}
.stb-count{flex:none;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums;white-space:nowrap}
.stb-cats{grid-area:cats;display:flex;flex-direction:column;min-height:0;overflow-y:auto;padding:8px 6px;gap:2px;border-right:1px solid var(--fw-line);background:var(--fw-s1)}
.stb-cats-h{display:flex;align-items:center;gap:4px;height:28px;padding:8px 6px 0 8px;color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem);font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.stb-cat{position:relative;display:flex;align-items:center;gap:6px;min-width:0;height:30px;padding:0 8px;border-radius:var(--fw-r1);color:var(--fw-t3)}
.stb-cat:hover{background:var(--fw-hover)}
.stb-cat[aria-current=true]{background:var(--fw-sel-bg);color:var(--fw-t1);font-weight:600}
.stb-cat-pick{flex:1 1 auto;display:flex;align-items:center;gap:6px;min-width:0;height:100%;border:0;background:transparent;color:inherit;font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer;padding:0}
.stb-cat-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stb-cat-n{flex:none;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums}
.stb-cat-acts{position:absolute;right:2px;top:3px;display:none;gap:0;border-radius:var(--fw-r1);background:var(--fw-s3)}
.stb-cat:hover .stb-cat-acts,.stb-cat:focus-within .stb-cat-acts{display:flex}
.stb-cat:hover .stb-cat-n,.stb-cat:focus-within .stb-cat-n{visibility:hidden}
.stb-cat-acts .fw-btn{width:24px;height:24px;padding:0}
.stb-cat-acts .fw-ic{width:14px;height:14px}
.stb-cat-edit{display:flex;gap:4px;padding:2px 0}
.stb-cat-edit .fw-input{height:28px}
.stb-cats-err{margin:4px 8px;color:var(--fw-err);font-size:var(--fw-fs,.75rem)}
.stb-grid{grid-area:grid;position:relative;min-height:0;overflow-y:auto;overflow-x:hidden;background:var(--fw-s0)}
.stb-grid:focus-visible{outline:2px solid var(--fw-accent-ring);outline-offset:-2px}
.stb-space{position:relative;width:100%}
.stb-row{position:absolute;left:0;right:0;display:grid;gap:12px;padding:0 16px}
.stb-tile{display:flex;flex-direction:column;gap:6px;min-width:0;padding:0;border:0;background:transparent;color:var(--fw-t3);font:inherit;text-align:left;cursor:pointer}
.stb-img{position:relative;width:100%;aspect-ratio:1/1;border-radius:0;overflow:hidden;background:var(--fw-s2);box-shadow:0 0 0 1px var(--fw-line)}
.stb-img img{display:block;width:100%;height:100%;object-fit:cover}
.stb-img.is-none{background:linear-gradient(135deg,var(--fw-s2),var(--fw-s3))}
.stb-tile:hover .stb-img{box-shadow:0 0 0 1px var(--fw-line-2)}
.stb-tile[aria-selected=true] .stb-img{box-shadow:0 0 0 2px var(--fw-pick)}
.stb-tile:focus-visible{outline:none}.stb-tile:focus-visible .stb-img{box-shadow:0 0 0 2px var(--fw-accent-ring)}
.stb-tile-t{min-width:0;height:32px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:var(--fw-fs,.75rem);line-height:16px}
.stb-tile[aria-selected=true] .stb-tile-t{color:var(--fw-t1)}
.stb-on{position:absolute;top:6px;right:6px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--fw-accent);color:var(--fw-on-accent)}
.stb-on .fw-ic{width:12px;height:12px}
.stb-cell{position:relative;min-width:0}
.stb-cell > .stb-tile{width:100%}
.stb-fav{position:absolute;top:4px;left:4px;display:grid;place-items:center;width:26px;height:26px;padding:0;border:0;border-radius:2px;background:rgb(0 0 0 / .55);color:#f2f3f5;cursor:pointer;opacity:0;transition:opacity .12s}
.stb-fav .fw-ic{width:14px;height:14px}
.stb-cell:hover .stb-fav,.stb-fav:focus-visible,.stb-fav[aria-pressed=true]{opacity:1}
.stb-fav[aria-pressed=true]{color:#f2c94c}
.stb-fav[aria-pressed=true] .fw-ic{fill:currentColor}
.stb-fav:hover{background:rgb(0 0 0 / .75)}
.stb-cat-ic{flex:none;width:14px;height:14px;color:var(--fw-t3)}
.stb-wait{position:absolute;inset:0;display:grid;place-items:center;color:var(--fw-t3)}
.stb-empty{position:absolute;inset:0;display:grid;place-items:center;color:var(--fw-t3)}
.stb-detail{grid-area:detail;display:flex;flex-direction:column;min-height:0;border-left:1px solid var(--fw-line);background:var(--fw-s1)}
.stb-detail-b{flex:1 1 auto;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:16px 16px 24px}
.stb-detail-b .stb-img{flex:none;border-radius:0}
.stb-cats-none{margin:2px 8px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.stb-detail-t{margin:0;color:var(--fw-t1);font-size:var(--fw-fs-title,.875rem);font-weight:600;line-height:1.3}
.stb-kw{display:flex;flex-wrap:wrap;gap:4px}
.stb-kw span{padding:1px 8px;border-radius:2px;background:var(--fw-s3);color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:20px}
.stb-lbl{color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem);font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.stb-text{margin:0;display:grid;gap:6px;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:1.5;user-select:text}
.stb-text b{color:var(--fw-t1);font-weight:600}
.stb-incat{display:flex;flex-wrap:wrap;gap:4px}
.stb-incat .fw-btn{height:26px;padding:0 10px;border-color:var(--fw-line-2)}
.stb-incat .fw-btn[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.stb-incat .fw-ic{width:14px;height:14px}
.stb-detail-f{flex:none;display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid var(--fw-line)}
.stb-detail-f .fw-btn-primary{flex:1 1 auto}
.stb-err{color:var(--fw-err);font-size:var(--fw-fs,.75rem)}
.fim-style-none{color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
`

export { STYLE_BROWSER_CSS };
