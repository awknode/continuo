# shared/ui

Shared workstation controls, styles and theme.

## Read only this first

- `components/workstation.js` (57 lines at F6).
- `styles/workstation.js` (418 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/ui-adversary.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
