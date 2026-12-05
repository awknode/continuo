# image

Picture generation, canvas editing, selection and previews.

## Read only this first

- `module/film-suite-image-module.js` (624 lines at F6).
- `module/parts/use-image-canvas.js` (243 lines at F6).
- `workbench/parts/use-image-generation.js` (389 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/image-pane.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.

## Catalog Image targets

`workbench/parts/use-image-target.js` binds family/variant/target, per-owner drafts,
typed controls, ordered media roles and branch-sensitive static health. Controls
render through `components/image-target-controls.js`; no model/provider names belong
in either component. Reuse Stage-3 descriptor fields from
`docs/references/STAGE3-CATALOG-CAPABILITIES.md`.

Workflow targets submit `studio.image-workflow-request/1` to
`/projects/image-producer/workflow-submit`, resolving references as owned producer
job IDs, not filesystem paths. Info displays `sent_prompt` from the request-owned
job receipt; before that output arrives it says “Not yet recorded”.
Legacy Image targets retain their executed request bodies unchanged.

Regression gates: `checks/image-catalog-only-model.cjs` (Create/Edit, typed controls,
ordered roles, health and actual prompt), `checks/image-submit-equivalence.cjs`
(whole legacy Turbo/Raw bodies versus `f5f2732`), and
`checks/proofs/image-catalog-model.cjs` (mounted real-catalog acceptance).
