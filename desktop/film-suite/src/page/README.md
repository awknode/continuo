# page

Page navigation, project context and jobs.

## Read only this first

- `context-shell.js`: the page, its slots and the one page handler (bar, keys, agent).
- `frame/`: the Continuo bar R2 (`frame-bar.js`), pages and Deliver request (`frame-pages.js`), jobs of every kind + GPU line (`frame-jobs.js`), the agent page bridge (`frame-bridge.js`).

Then open only the imported leaf involved in the change, not every area module.
Fast behaviour gate from the repo root:

```bash
node checks/project-session-lifecycle.cjs desktop/film-suite/plugin.js
```

Build first (`node tools/build.cjs`). Full coverage: `bash checks/run-bundle-parity.sh`.
Read root `AGENTS.md` for backend mapping, contracts and install rules.
