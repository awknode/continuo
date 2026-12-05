// LoRA browser + inspector rows skin (WP7). Reuses the Style browser frame
// (.stb-*) and adds only what LoRAs need. Hermes workstation tokens only.
const LORA_BROWSER_CSS = `
.lrb-grid{padding:16px}
.lrb-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:12px}
.lrb .stb-tile.is-missing .stb-img{opacity:.45}
.lrb .stb-tile.is-missing .stb-tile-t{color:var(--fw-t3)}
.lrb-initials{position:absolute;inset:0;display:grid;place-items:center;color:var(--fw-t3);font-size:20px;font-weight:600;letter-spacing:.04em}
.lrb-tile-base{position:absolute;left:6px;bottom:6px;max-width:calc(100% - 12px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px;border-radius:2px;background:rgb(0 0 0 / .72);color:#f2f3f5;font-size:var(--fw-fs,.75rem);line-height:20px}
.lrb-facts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.lrb-base{flex:none;padding:0 8px;border-radius:2px;background:var(--fw-sel-bg);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:20px}
.lrb-file{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.lrb-examples{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.lrb-ex{margin:0;display:flex;flex-direction:column;gap:4px;min-width:0}
.lrb-ex img{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:0;background:var(--fw-s2);box-shadow:0 0 0 1px var(--fw-line)}
.lrb-ex figcaption{overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:17px;user-select:text}
.lrb-about{flex:none;margin:0;white-space:pre-line;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:1.5;user-select:text;max-height:220px;overflow-y:auto}
.lrb-civ{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.lrb-note{color:var(--fw-t3);font-size:var(--fw-fs,.75rem)}
.lrb .fw-lora-trigs{display:flex;flex-wrap:wrap;gap:4px}
.fw .fw-pick-pic .lrb-initials{font-size:var(--fw-fs,.75rem)}
.fw .fim-lr-str{display:grid;grid-template-columns:minmax(40px,1fr) 96px;align-items:center;gap:8px}
.fw .fw-insp-b{scroll-padding-bottom:28px}
.fw .fw-sec.fim-lora:not(.is-collapsed){margin-bottom:16px}
.fw .fim-model-more-b{display:flex;flex-direction:column;align-items:stretch;gap:4px}
.fw .fim-model-more-b .fim-model-copy{align-self:flex-start;border:1px solid var(--fw-line-2)}
.fw .fim-ref.is-add{position:relative}
.fw .fim-ref.is-add .fim-ref-pic{cursor:pointer}
.fw .fim-ref.is-add:hover .fim-ref-pic{border-color:var(--fw-t3);color:var(--fw-t1)}
.fw .fim-ref.is-add .fw-select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.fw .fim-ref.is-add .fw-select:disabled{cursor:not-allowed}
.fw .fim-ref.is-add:focus-within .fim-ref-pic{box-shadow:0 0 0 2px var(--fw-accent-ring)}
`

export { LORA_BROWSER_CSS };
