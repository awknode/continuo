// Adjust > Presets: Copy… (the group list under the Settings row) and the three-button Settings row.
export const DEV_PRESETS_CSS = `
.fw-presetrow.is-copy.has-sel{grid-template-columns:68px minmax(0,1fr) 24px minmax(0,1fr)}
.fw-presetrow.is-copy.has-sel>.fw-btn+.fw-btn{margin-left:0}
.fw-presetrow.is-copy.has-sel>.fw-btn:last-child{margin-left:6px}
.fw-presetrow.is-copy.has-sel>.fw-btn[aria-expanded=true]{background:var(--fw-press);color:var(--fw-t1)}
.fw-presetrow.is-copy.has-sel>.fw-btn[aria-expanded=true] .fw-ic{transform:rotate(180deg)}
.fw-copysel{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;margin:4px 0 2px;padding:6px 8px 8px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-s1)}
.fw-copysel-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px;padding-left:2px}
.fw-copysel .fw-check{min-width:0;min-height:24px}
.fw-copysel .fw-check>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fw-copysel .fw-check[data-changed=false]{color:var(--fw-t3)}
.fw-copysel .fw-check[data-changed=true]{color:var(--fw-t1);font-weight:600}
.fw-presetrow.is-file>.fw-lbl+.fw-btn{grid-column:2 / span 2}
.fw-presetrow.has-sel>.fw-btn:not(.fw-btn-icon){padding:0 8px}
.fw-preset-msg{margin:2px 0 0 70px;min-width:0;overflow:hidden;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:24px;white-space:nowrap;text-overflow:ellipsis}
.fw-preset-msg.is-err{color:var(--fw-err)}
.fw-copysel-f{display:flex;align-items:center;gap:6px}
/* The preset list opens as a styled picker (customizable select) so hovering a name can preview it. */
.fw-preset-sel,.fw-preset-sel::picker(select){appearance:base-select}
.fw-preset-sel::picker-icon{display:none}
.fw-preset-sel::picker(select){margin-top:2px;padding:4px;border:0;border-radius:var(--fw-r2);background:var(--fw-s3);color:var(--fw-t1);box-shadow:var(--fw-shadow),0 0 0 1px var(--fw-line-2)}
.fw-preset-sel option{display:flex;align-items:center;min-height:24px;padding:0 10px;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font-size:var(--fw-fs,.75rem)}
.fw-preset-sel option:hover,.fw-preset-sel option:focus-visible{background:var(--fw-hover)}
.fw-preset-sel option::checkmark{display:none}
.fw-preset-sel option:checked{font-weight:600}
.fw-copysel-f>.fw-btn{flex:none;height:24px;min-width:0;padding:0 8px}
/* Edits not kept with the project yet (lane img-persist): one line under the histogram, never blocking. */
.fw-dev-keep{margin:0;padding:4px 12px;min-width:0;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:1.67;overflow-wrap:anywhere}
.fw-dev-keep.is-err{color:var(--fw-err)}
`
