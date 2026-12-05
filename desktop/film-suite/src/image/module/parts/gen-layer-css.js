// Edit > Generative: Remove background (layer mask) and the mask rows under its layer.
// Transparency shows as Photoshop's checkerboard: the Original is hidden under the develop canvas
// (which carries the alpha), the picture box paints the checkerboard behind it.
export const GEN_LAYER_CSS = `
.fw .fw-edit-pic.is-cutout{background-color:#cfcfcf;background-image:linear-gradient(45deg,#9a9a9a 25%,transparent 25%,transparent 75%,#9a9a9a 75%),linear-gradient(45deg,#9a9a9a 25%,transparent 25%,transparent 75%,#9a9a9a 75%);background-size:16px 16px;background-position:0 0,8px 8px}
.fw .fw-edit-pic.is-cutout img{visibility:hidden}
.fw .fw-gen-cutout-run{width:100%;justify-content:center}
.fw .fw-gen-lthumb.is-mask{background:#000}
.fw .fw-gen-mask{order:10;flex-basis:100%;display:flex;flex-direction:column;gap:2px;padding:0 0 6px 0}
.fw .fw-gen-mctl{display:grid;grid-template-columns:minmax(0,1fr) 64px;align-items:center;gap:8px;min-width:0}
.fw .fw-gen-mctl>.fw-num{width:64px;min-width:0;margin-left:0;color:var(--fw-t1)}
.fw .fw-gen-mctl>.fw-num input{color:var(--fw-t1)}
.fw .fw-gen-mask [data-testid=fw-gen-mask-invert][aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
.fw .fw-gen-strength{border:0;margin:0;padding:0;min-inline-size:0}
.fw .fw-gen-strength:disabled>.fw-lbl,.fw .fw-gen-strength:disabled>.fw-num,.fw .fw-gen-strength:disabled .fw-slider{opacity:.5;cursor:not-allowed}
`
