# project

Project ownership, context epoch and film adoption.

## Read only this first

- `context/project-state-keys.js` (304 lines at F6).
- `chooser/project-chooser.js` (105 lines at F6).
- `film-book.js` (22 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/project-context.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
