# music

Music transport, timing and bridge actions.

## Read only this first

- `view/film-suite-music-view.js` (205 lines at F6).
- `timeline/parts/use-music-transport-actions.js` (184 lines at F6).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/music-transport-duration-race.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
