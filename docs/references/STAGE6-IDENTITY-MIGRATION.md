# Plugin identity and lossless state migration

Plugin/package identity is now `film-suite`; source/deployment:
`backend/film-suite/`, `desktop/film-suite/plugin.js` (generated from `src/`).
The operation routes (`/projects/*`, `/generation/*`, `/image/*`, `/music/*`,
`/media/*`, `/jobs/list`) are unchanged. Hermes derives `/api/plugins/<id>`
from the manifest and `ctx.rest`; repository proof scripts use the new id.
The installed Hermes loader was inspected: no hard-coded old id callers were
found in core (including core tools). We did not rename any provider target,
wire schema or job id. Legacy `flux3.music/*`, recipe schemas and `FLUX3_FFMPEG`/
`FLUX3_FFPROBE` environment aliases remain readable as compatibility contracts.

## Browser storage

Hermes SDK `contrib/plugin.ts::createPluginStorage` scopes raw JSON as
`hermes.plugin.<id>.<key>` in localStorage. `shared/api/legacy-plugin-migration.js`
performs copy-if-absent for **every** scoped legacy key, preserving unknown keys,
malformed bytes and existing new values; localStorage and sessionStorage are
covered. The scoped read wrapper falls back to legacy JSON when writes fail
(quota/privacy), while writes go only to the new scope. No legacy key is removed.
A success marker makes migration one-time; deliberate new-key deletion stays
deleted while legacy bytes remain. Failed migrations have no marker and retry.
Remount proof uses real browser persistence, not just an in-memory SDK stub.

Persisted suffixes (unchanged, only their host scope migrates):

- `console`: projectless Shoot setup, frozen jobs, queue/outgoing/pending, held queue, timestamps, media/music selections, approved roots, output destination.
- `filmSuite.shoot.{targetDrafts,safeArea,dockTab,moreOpen}`.
- `filmSuite.page.{module,jobsOpen}`.
- `filmSuite.media.{filter,sort,size,musicRoots}`.
- `filmSuite.image.{controlsOpen,modelFiles,runSize,dockTab,selectionTools,selectionShow,quickMaskOptions,modifyValues,selectAndMask,inspectorWidth,dockWidth,dockOpen,savedSelections}`.
- `filmSuite.film.added`: per-project film revision/binding book.
- Session context `hermes.film-suite.shoot-context/v1` is already neutral and
  remains byte-identical. In-memory selection documents/live previews are not
  persisted browser data. Desktop host plugin/layout decisions are host-owned,
  not Suite content; legacy contributions are retired with the old entry file.

## Backend state authority (read/write fallback, not unsafe tree copying)

`generation/legacy_plugin_migration.py::state_root` selects the existing legacy
surface if present, otherwise the new neutral surface. It creates/deletes
nothing and refuses ambiguous dual state. This is intentionally a lazy,
idempotent migration: absolute paths, Windows handles/ACLs, HMAC identities,
receipt signatures and SQLite WAL cannot be rewritten or copied blindly.
Legacy state remains authoritative and new profiles write neutral paths.
Never delete the legacy state roots while they are in use.

| Parent / surface | Content preserved through fallback | Call sites |
| --- | --- | --- |
| `HERMES_HOME/plugin-data/<id>` | path identity key/locks, project recents, image ledgers/owner ledger/materials, V4 private operations, image edit results, step history | `studio_core/path_boundary.py`, `project_store.py`, `private_operations.py`, image composition/enrollment; `generation/{job_store,image_job_store}.py`; Image edit/preview routes |
| `HERMES_HOME/<id>` | image contexts, receipt enrollment/pending/staging; Music evidence and Scratch | image composition/enrollment; Music evidence routes |
| `HERMES_HOME/cache/<id>` | staged video publication bytes | `generation/publishing.py` |
| `HERMES_HOME/plugins/<id>/image-bridge` | agent Image bridge state/actions | backend agent entry and Image bridge route |
| `HERMES_HOME/plugins/<id>/music-bridge` | agent Music bridge state/actions | backend agent entry and Music bridge route |
| Profile `<id>/analysis` and `<id>/prepared` | old music analysis results and prepared video references | `music_analysis.py`, Music evidence and Media preparation routes |

Analysis/preparation retain their historical LOCALAPPDATA/hermes locality;
only the id-derived root changes, with legacy read/write fallback. Verification
overrides LOCALAPPDATA as well as HERMES_HOME into scratch. Prepared references
accept both root names in the UI. Project-scoped `project.json`, `state/shoot.json`,
Music interpretation/evidence, picture documents/film bindings, output videos,
pictures, take recipes and `.studio-*` transaction files do not include the
plugin id and are NOT renamed/re-written. Their existing absolute references stay
valid because legacy private roots remain. Historical tombstone filenames are
accepted alongside newly neutral filenames.

## Installer transaction

- New plugin dirs only: `plugins/film-suite`, `desktop-plugins/film-suite`.
- Config YAML is parsed for token locations, not reserialized. Only exact
  plugin-list scalar values in enable/disable lists are replaced; unrelated
  comments, settings, BOM, encoding and newline bytes are unchanged. YAML
  aliases fail closed when migration is needed, rather than editing shared data.
- Config receives a durable backup **before** changes, inside the existing
  backup/recovery transaction; rollback restores exact prior bytes.
- Old Python dirs stay in place; the old id is no longer enabled. Both old desktop
  doors have `plugin.js` retained as `plugin.js.film-suite-disabled`, a name the
  host does not discover. Backups additionally preserve original entry bytes.
- Historical install manifests/backups remain in the old directory with their
  original relative paths and hashes; they belong to the old deployment, not
  the new target lineage. A pending legacy recovery blocks both install and
  dry-run before writes; recover it with its recorded original source commit.
- Dry-run verifies sources and prints targets/retirement guidance without
  recovery replay or any write.
- Desktop legacy code may be archived after acceptance. Do not remove old Python
  dirs if they still hold image/music bridge state; never remove legacy private
  roots merely because their name is old.

## Verification

`checks/plugin-identity-migration.cjs`: mounted settings restore, all scoped key
copy, new-value precedence, session persistence, quota fallback, prepared-path
compatibility and fresh-renderer disk persistence; no queue submit.
`tests/backend/test_plugin_identity_migration.py`: every root class, no overwrite,
config byte preservation. Installer fixture tests cover backup/retirement/rollback
and read-only dry-run. Existing project/receipt/ledger gates remain mandatory.
`scripts/check-legacy-identity.py` fails new legacy-id mentions outside the exact
line-hash inventory in `docs/references/legacy-identity-allowlist.json`. Generated
plugin.js is checked via source + `build --check`, never renderer text assertions.

The HTTP route snapshot is unchanged. Its 526-declaration AST gate is explicitly
re-anchored for the new module/logger identities, new `tool.plugin` metadata and
`state_root` calls; it still checks the full canonical AST and count. No other
route behaviour changes are allowed by this stage.
