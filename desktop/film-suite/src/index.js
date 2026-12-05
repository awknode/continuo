/**
 * Film Suite — a model-agnostic image, video and music workstation.
 *
 * Built on the SDK's own primitives (Button, Input, Select, Switch,
 * SegmentedControl, Badge, StatusDot, Tip, CopyButton, GlyphSpinner) so the
 * pane inherits the app's control chrome, focus rings, radii, and theming
 * instead of re-specifying them. Layout follows DESIGN.md: flat, no
 * card-in-card, hairlines only where a list genuinely needs one.
 *
 * Local files go through the Hermes plugin SDK only (shared/api/runtime.js):
 * `ctx.os.pickOpenPath` (one file), `ctx.files.requestFolder` (a folder the
 * artist grants), `ctx.files.readDataUrl` (previews inside granted folders) and
 * the SDK's reveal verb (`ctx.os`, one door in shared/api/runtime.js). A dropped file has no location in the SDK: pictures come
 * in by their bytes, other files say so.
 *
 * Plain ESM with jsx()/jsxs() — no JSX syntax, and nothing imported beyond
 * @hermes/plugin-sdk, react, and react/jsx-runtime. Credentials never reach
 * this file; the Python backend delegates to provider-specific adapters.
 */

// Source entry; Hermes loads the generated single-file ESM bundle.
export { __filmSuiteTestHooks } from "./page/test-hooks.js";
export { default } from "./shared/api/runtime.js";
