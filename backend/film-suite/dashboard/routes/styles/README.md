# Style browser routes (masterplan package 6)

`browser.py` is an independently importable unit, unlike the `*_N.py`
composition units: `plugin_api.py` loads it by file path under a synthetic
module name (never registered in `sys.modules`) and includes the router that
`create_style_router(...)` returns. Dependencies are injected (active profile,
recent-project lookup), so the frozen F6 declaration set stays unchanged.

| Route | Body | Answer |
|---|---|---|
| `POST /styles/search` | `{query, limit}` | `{total, catalog_total, items:[{id,title}]}` |
| `POST /styles/detail` | `{id}` | `{id,title,keywords,axes,summary,style}` |
| `POST /styles/thumbs` | `{ids:[<=60]}` | `{thumbs:{id: data URL or null}}` |
| `POST /styles/categories/read` | `{project_id}` | `{revision, categories:[{id,name,boards}]}` |
| `POST /styles/categories/write` | `{project_id, expected_revision, categories}` | same, revision + 1 |

- Index: `generation/style_boards.py` reads the bundled
  `image_builder/style-boards.v1.json.gz` (built by `scripts/build-style-boards.py`).
- `style` is the board's transferable treatment only (subject phrasing removed).
- Thumbnails: local cache `plugin-data/film-suite/style-thumbs/`; a miss is one
  bounded HTTPS GET to the single preview host, no redirects, image magic checked.
- Categories: `generation/style_categories.py`, one document per project under
  `plugin-data/film-suite/style-categories/`, revision compare-and-swap, atomic
  replace. The project id must name a recent project; no path ever crosses.
- Errors are finite `{"error": {"code", "message"}}`; request-model failures
  answer 422 `invalid_style_request`.

Tests: `tests/backend/test_style_routes.py`. UI: `desktop/film-suite/src/image/styles/`.
