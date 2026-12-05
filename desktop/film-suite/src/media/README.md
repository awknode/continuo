# media

Approved-root files, media feed and lightbox.

## Read only this first

- `view/film-suite-media.js` (453 lines at F6).
- `feed/normalize-media-item.js` (415 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/shoot-panel-qol.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
