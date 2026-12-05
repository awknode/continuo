# shoot

Catalog-driven video composition, queue and takes.

## Read only this first

- `workbench.js` (375 lines at F6).
- `parts/use-shoot-catalog.js` (426 lines at F6).
- `parts/use-shoot-submission.js` (389 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/model-agnostic.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
