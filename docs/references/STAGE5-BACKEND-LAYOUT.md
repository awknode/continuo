# Backend area layout

## Entry point and compatibility boundary

Hermes still loads `backend/film-suite/dashboard/plugin_api.py` as an
arbitrarily named top-level API module and consumes its module-level `router`.
The entry point is now 168 lines; the extracted route units are at most 706
lines. No new route unit exceeds 800 lines.

`dashboard/routes/__init__.py` provides `load_area(relative_path, namespace)`.
The explicit sequence in `plugin_api.py` composes trusted local source units
in the **original top-level evaluation order**, using the API module's actual
global dictionary. This is an intentional compatibility boundary, not a normal
independently importable handler-module graph. Do not import the composition
units directly: their dependencies and exports belong to `plugin_api`.

Why retain this namespace during a mechanical extraction:

- Existing handlers and tests read/replace `plugin_api._something`, including
  immutable values, functions, caches, locks, and composition-root singletons.
  Every moved function reads those same facade attributes; no forwarding copies
  or stale cached references are introduced.
- `__file__` continues to refer to the dashboard API, preserving all sibling
  resource/package paths without changing provider loaders.
- The arbitrary API module name, Pydantic forward-reference resolution, lazy
  music-engine loading, synthetic dependency package registration, and reload
  cleanup remain unchanged. Source/trace filenames point at the actual area file.
- Image/Film reload closes the previous root and retains the original lock.

This stage splits source ownership/navigation while deliberately retaining
legacy global coupling. Moving to independently importable modules and explicit
injected services would be a separate behavioral refactor, not hidden in the split.

## Area map

All paths below are relative to `dashboard/routes/`. Numbered suffixes designate
AST-safe composition units, not alternate API versions.

| Area | Units | Responsibility |
|---|---|---|
| `shared/` | `bootstrap`, `bridges`, `validation`, `routers`, `errors`, `profile`, `constants`, `paths`, `responses` | Runtime imports/package loaders, finite validation/error mapping, active-profile/path helpers, shared constants |
| `generation/` | `bootstrap`, `models`, `lineage`, `recipe`, `recipe_routes`, `health_scope`, `managed_media`, `gmi_submit`, `managed_submit`, `lifecycle`, `comfy_catalog`, `model_catalog_bootstrap`, `model_catalog`, `jobs` | Shoot submit/poll/cancel, managed/Comfy/GMI route orchestration, health and catalogs, recipes/provenance, owned job list |
| `projects/` | `models`, `helpers`, `reference`, `routes`, `film_image`, `state` | Create/open/recent, authoritative project references, state/metadata, Image-to-Film operation handoffs |
| `media/` | `models`, `preparation`, `probe`, `routes`, `feed` | Trim/prepare/probe/frame/list/thumbnail, preparation/publication locks, owned media feed/posters |
| `image/` | `composition`, `producer_models`, `bridge`, `source_catalog`, `preview_bootstrap`, `producer`, `preview`, `mask`, `edit` | Trusted Image/Film root access, source/producer catalogs and lifecycle, renderer bridge, preview/steps, masks, edits |
| `music/` | `bridge`, `evidence`, `models`, `cache`, `analysis`, `interpretation` | Renderer bridge, evidence import/read, cache/proxy, analyze/peaks/waveform/map preview, interpretation read/write |

The six original routers and their registration order are unchanged. Some
Image/Media/Generation paths intentionally remain registered on
`project_router`, retaining its finite validation behavior; area ownership does
not change the router class or URL prefix. Providers remain in
`dashboard/generation/`, storage/security in `studio_core/` and `music_core/`.

## Size exceptions retained outside the route extraction

These pre-existing modules were not moved or rewritten. Splitting them here
would expand a route-only refactor into provider/storage/security/analysis
changes and invalidate its mechanical-move scope.

| Existing dashboard path | Lines | Reason retained |
|---|---:|---|
| `music_analysis.py` | 1931 | Lazy analysis engine; independent of HTTP route ownership |
| `generation/comfyui_provider.py` | 1084 | Provider adapter remains in provider package |
| `generation/contract.py` | 1218 | Existing generation contract/validation |
| `generation/image_contract.py` | 1178 | Existing image contract/validation |
| `generation/image_ingest.py` | 805 | Existing media ingestion boundary |
| `generation/image_job_store.py` | 1164 | Existing durable image ledger |
| `generation/job_store.py` | 3291 | Existing durable generation ledger/migrations |
| `generation/krea2_create_adapter.py` | 1011 | Provider adapter remains in provider package |
| `music_core/contracts.py` | 1850 | Existing music contract/validation |
| `music_core/import_v6.py` | 921 | Existing evidence importer |
| `music_core/resolver.py` | 1070 | Existing music resolver |
| `studio_core/path_boundary.py` | 3502 | Platform security/handle boundary; no semantic changes |
| `studio_core/private_operations.py` | 1365 | Existing private operation orchestration |
| `studio_core/project_store.py` | 2861 | Existing project storage/migrations |
| `studio_core/image_core/composition_root.py` | 1480 | Existing trusted resource ownership/lifetime |
| `studio_core/image_core/film_binding_store.py` | 1231 | Existing durable film bindings |
| `studio_core/image_core/image_store.py` | 1715 | Existing durable image state |
| `studio_core/image_core/preview_authority.py` | 1509 | Existing preview authorization boundary |
| `studio_core/image_core/receipt_key_enrollment.py` | 2203 | Existing receipt-key security boundary |

## Install and verification

- `scripts/verify-baseline.py --refresh` now automatically discovers the
  `routes` package and pins its complete recursive membership. The committed
  baseline is refreshed after a change to the package membership.
- The installer refuses to install the thin API if that package is missing from
  the recorded inventory, for both first installs and upgrades. Existing generic
  package copy/backup/rollback covers the new directory, also with
  `--no-workflows`. Package-local `.gitattributes` pins all route Python files
  to LF across Windows checkouts so recorded membership hashes remain stable.
- `tests/backend/route_surface_c599f7f.json` freezes the actual baseline:
  **63 unique method/path pairs**, rather than the initial estimate of 62.
- `test_route_surface.py` verifies exact surface, size/area structure, original
  declaration AST identity, and facade monkeypatch compatibility.
- `test_routes_package_install.py` verifies refresh discovery, omission refusal,
  membership, and the exact installed package destination, entirely in scratch.
- The existing trace-based root/lock test now derives its source path from the
  moved function's `co_filename`; its synchronization assertions are unchanged.

Run the suite with Hermes' own Python. If `TMPDIR` is inside the
active `HERMES_HOME`, ordinary temporary project/output fixtures become forbidden
profile descendants. Preserve that security rule and instead isolate the test
profile under scratch with `HERMES_HOME=<scratch>/stage5/isolated-test-profile`.
