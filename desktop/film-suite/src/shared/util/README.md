# shared/util

Shared constants and pure media/path helpers.

## Read only this first

- `constants.js` (141 lines at F6).
- `react.js` (6 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/desktop-baseline.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
