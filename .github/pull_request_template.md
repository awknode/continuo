## What and why

<!-- What changes for the user or the code, and why. Name the issue. The base branch is `dev`. -->

Issue: #

## How it was tested

<!-- The commands you ran and their result (pass counts). For a platform or model run, the issue with the result. -->

## Checklist

- [ ] There is an issue for this change; a visible or UI change has a proposal labelled `needs design` that the maintainer approved.
- [ ] The change follows [DESIGN.md](https://github.com/realartsbro/continuo/blob/dev/DESIGN.md) where it touches the UI.
- [ ] New or changed behaviour has a test; the test fails without the change.
- [ ] `bash ci/run-tier.sh "core"` passes (and `"core or media"` with ffmpeg, if you touched media code).
- [ ] No test was deleted, skipped or loosened, and no line was added to `tests/known-failures.txt` without the cause.
- [ ] `python checks/privacy-guard.py` reports 0 findings: no personal paths, names, secrets or picture metadata.
- [ ] `desktop/film-suite/plugin.js` was rebuilt with `node tools/build.cjs`, not edited by hand (if `src/` changed).
- [ ] Everything is in English.
