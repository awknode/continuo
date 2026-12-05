# Security policy

## Reporting a vulnerability

Report security problems privately through GitHub: open the **Security** tab of this repository and choose
**Report a vulnerability** ([GitHub's guide](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
Only the maintainer sees the report. Do not open a public issue, pull request or discussion for a vulnerability.

Please include what you found, the steps to reproduce it, the Continuo build (`source_commit` in `BUILD-INFO.json` of
the installed plugin, or the commit on the `dev` branch), the Hermes version (`hermes --version`) and your operating
system. Leave out real secrets, personal files and private paths; describe them instead.

You get an answer in the report thread. A fix is released in the package (branch `main`) first, and the
advisory is published after that, with credit if you want it.

## In scope

- The Continuo plugin as built from the `dev` branch of this repository: the Python backend (`backend/film-suite/`), its routes and agent
  tools, the desktop page (`desktop/film-suite/`), the pinned workflows (`workflows/`), the installer
  (`scripts/install-local.py`) and the package build (`scripts/build-catalog.py`).
- Examples: reading or writing files outside the folders the artist approved, path traversal, a route or tool that
  reaches a network address it should not, leaking credentials or private paths into logs, exports or the package,
  bypassing an approval, unsafe handling of a project, recipe or workflow file, and anything in the GitHub workflows of
  this repository that could expose a token or run untrusted code.

## Out of scope

- Hermes Agent itself: report to [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent).
- ComfyUI, custom nodes and model files: report to their projects.
- What a model generates, and problems that need an attacker who already controls your machine or your Hermes home.

## Supported versions

Only the latest release of the package gets security fixes.
