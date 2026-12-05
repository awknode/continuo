// CSS of the shared inspector blocks (components/inspector.js) and the section grammar of board D-1 Tafel 4
// (lane w15-ui). Tokens only. Appended to FW_CSS, so every page that loads FW_CSS has it.
export const FW_INSPECTOR_CSS = `
.fw-ins{position:relative;display:flex;flex-direction:column;min-height:0;min-width:0;height:100%;background:var(--fw-s2);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:var(--fw-lh,1rem);font-variant-numeric:tabular-nums}
.fw-ins-row.is-title{align-items:center}
.fw-ins-title{min-width:0;color:var(--fw-t1);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-ins-b{display:flex;flex-direction:column;min-height:0}
.fw-ins-head{display:flex;align-items:baseline;gap:12px;min-width:0;padding:12px 12px 8px;border-bottom:1px solid var(--fw-line)}
.fw-ins-name{flex:1 1 auto;min-width:0;font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-ins-meta{flex:none;color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fw-ins-prow.is-top{align-items:start}
.fw-ins-prow.is-top>.fw-lbl{line-height:var(--fw-ctl-h)}
.fw-ins-prow>.fw-lbl{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-ins-ctl{min-width:0}
.fw-ins-prow .fw-ins-ctl>.fw-num{margin-left:0}
.fw-ins-prow .fw-ins-ctl>.fw-input{text-align:left}
.fw-ins-ctl>.fw-select{width:auto;max-width:100%}
.fw-ins-ctl>.fw-seg{flex:1 1 auto}
.fw-ins-val{display:flex;align-items:center;gap:6px;min-width:0;min-height:var(--fw-ctl-h);padding:0 11px;color:var(--fw-t1);font-variant-numeric:tabular-nums}
.fw-ins-val-t{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-ins-val.is-wrap{align-items:flex-start;padding-top:6px;padding-bottom:6px}
.fw-ins-val.is-wrap>.fw-ins-val-t{white-space:normal;overflow-wrap:break-word;line-height:var(--fw-lh,1rem)}
.fw-ins-val.is-wrap .fw-ins-seg{display:inline-block;max-width:100%;vertical-align:top;white-space:normal;overflow-wrap:anywhere}
.fw-ins-lock{flex:none;display:inline-flex;color:var(--fw-t3)}
.fw-ins-lock .fw-ic{width:.75rem;height:.75rem}
.fw-ins-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:fit-content(96px) minmax(0,1fr) auto;column-gap:8px;row-gap:4px;min-width:0}
.fw-ins-li{display:contents}
.fw-ins-li-n{grid-column:1;min-width:0;color:var(--fw-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-ins-li-t{grid-column:2;min-width:0;color:var(--fw-t1);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:break-word}
.fw-ins-li-m{grid-column:3;color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fw-ins-f{flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:4px}
.fw-ins-go{width:100%}
.fw-ins-result{margin:0;min-height:var(--fw-lh,1rem);color:var(--fw-t3);font-size:var(--fw-fs-meta,.6875rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw-sec-val{color:var(--fw-t2)}
.fw-sec-gap.is-2,.fw-ins .fw-sec-gap{width:60px}
.fw-sec-act>.fw-sec-reset{color:var(--fw-t3)}
.fw-sec-act>.fw-sec-reset:hover{color:var(--fw-t1)}
.fw-insp-b>.fw-sec:last-child,.fw-ins-b>.fw-sec:last-child{border-bottom:0}
.fw-ins .fw-sec-h>.fw-sec-sum{display:block}
`
