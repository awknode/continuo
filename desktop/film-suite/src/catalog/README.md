# catalog

Catalog projections and legacy state normalization.

## Read only this first

- `descriptors.js` (24 lines at F6).
- `targets/derive-provider-target.js` (328 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/catalog-only-model.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
