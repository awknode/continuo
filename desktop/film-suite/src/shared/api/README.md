# shared/api

Registration, REST bindings, storage and status helpers.

## Read only this first

- `runtime.js` (56 lines at F6).
- `storage.js` (36 lines at F6).
- `state.js` (55 lines at F6).
- `legacy-plugin-migration.js`: one-time host-scoped storage compatibility.

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/renderer-lifecycle.cjs desktop/film-suite/plugin.js
node checks/plugin-identity-migration.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
