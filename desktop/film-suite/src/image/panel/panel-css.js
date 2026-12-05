// Lane panel: Generate tab control panel styles (appended after the shared workstation CSS).
// D1: one header anatomy. W-15: the inspector body reserves the '+' column for every section (FwSectionColumn in
// film-suite-image-module.js), so the old per-section margin for Prompt, References and Sampling is gone.
const PANEL_CSS = `
.fw-sec-meta{flex:none;font-variant-numeric:tabular-nums}
`

export { PANEL_CSS };
