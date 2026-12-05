# Continuo — architecture principles

Written 2026-10-10, before the module split. The split is done; the principles and targets below still hold for every change.

## Why

Adding one HTTP video model (Wan 3.0 via GMI) took about a day of agent work. The provider itself was small; the cost came from:

- the whole desktop UI is authored in one ~24.8k-line `plugin.js`, so every worker reads thousands of lines before changing anything;
- Shoot hard-codes FLUX special cases (keyframes, continue, version) instead of reading capabilities from the catalog, so a new model needs new UI code;
- 14 of 19 renderer checks assert on source text (regex / indexOf), so any refactor breaks tests without breaking behaviour;
- the backend routes for every area live in one ~8.9k-line `plugin_api.py`.

## Principle

Film Suite is a model-agnostic studio. FLUX is one adapter among many, with no privileged position. Every feature that exists today only for FLUX (keyframes, continue from a take, version, generated audio, grounding) becomes a named catalog capability that any model may declare; the UI shows a feature because the selected model declares it, never because the model is FLUX. Code, routes, storage keys and the plugin id carry no model name.

## Target

1. **A model is data plus an adapter.** Adding a model means one provider adapter (backend, HTTP or ComfyUI) plus one catalog entry that declares its inputs (picture/clip/sound roles with limits), its controls (type, range, default, label) and its outputs. Image and Shoot render controls, media slots, cost/ETA, health and errors from the catalog. No model name appears in UI code.
2. **One component library.** Panels, fields, chips, media slots, player, take cards, queue, footer with Generate are shared components used by Image, Shoot and Music. A change to a component applies everywhere.
3. **Real modules.** Source under `desktop/film-suite/src/` (`shared/ui`, `shared/api`, `catalog`, `image`, `shoot`, `music`, `media`, `page`), bundled by esbuild into the single `plugin.js` Hermes loads. No file over ~800 lines.
4. **Behaviour tests.** Renderer checks drive the built page in Chromium and assert on what the user sees and what is sent to the backend, never on source text. Each area has a fast suite (≤ 3 min); the full suite runs before install.
5. **Backend by area.** `plugin_api.py` becomes a thin router; routes and logic move to `routes/{image,shoot,music,media,projects}.py`; providers stay in `generation/`.
6. **One map for agents.** `AGENTS.md` at the repo root: where each area lives, how to build, which fast suite to run, the install path.
7. **Plugin id `film-suite`** with a one-time migration of stored state from `film-suite`.

## Acceptance targets (measured, not judged)

- New HTTP model whose input types already exist: one worker run, under one hour, zero UI code, catalog-rendered controls and slots work in Shoot.
- A change inside one area (e.g. a Shoot control) reads under ~2,000 lines of source and runs only that area's fast suite before review.
- No renderer check reads `plugin.js` as text.
- Installed `plugin.js` behaviour unchanged at every stage (full suite green, real Wan take works).
