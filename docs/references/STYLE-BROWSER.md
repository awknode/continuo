# Style browser (Image)

UI: `desktop/film-suite/src/image/styles/` — backend: `backend/film-suite/dashboard/routes/styles/` (see its README for the route shapes).

| File | Role |
|---|---|
| `style-api.js` | `/styles/*` calls, thumbnail cache (<= 60 ids per request, data URLs only), detail cache, category write with one retry on 409 |
| `style-grid.js` | virtualized grid: only rows in view + 2 overscan rows are in the DOM; arrow keys move, Enter applies |
| `style-browser.js` | dialog (search, categories, grid, detail, Apply) and the inspector `Style` section |
| `style-browser-css.js` | `--fw-*` tokens only, scoped under `.stb` / `.fim-style` |

## Behaviour

- Open: `Browse` in the inspector `Style` section, or `Browse styles…` in Ctrl+K. Esc closes.
- Apply sets only the style. The board's style text follows the user's prompt words
  (`words\n\nstyle`) in what Generate sends; prompt box, builder selections, mode,
  model, sampling, seed, size, LoRAs and references are untouched. One applied
  style per owner scope (project), held in memory like the other builder state.
- Restore ("Use these settings"): a recorded prompt that ends with the applied
  style text restores only the words before it; any other prompt is restored
  literally and the applied style is cleared, so the sent prompt matches the record.
- Categories (per project, only with a project open): create, rename, delete,
  assign/unassign from the detail, filter by category. Writes carry
  `expected_revision`; a 409 conflict reads again and retries once; a second
  conflict shows "Categories changed elsewhere. Try again." and reloads.
  Duplicate names show the backend's plain message.
- Loading: Hermes `GlyphSpinner`. A thumbnail that is missing or fails to decode
  is a neutral gradient tile.

## Templates

The project "Templates" UI was already removed in package 2 (no template
section, no tile strips). Package 6 removes the remaining wording that still
referred to it in the Image module (prompt section title "Your words", the
"they go last" placeholder, "N words sent"). Stored data is untouched: the
legacy catalog and the agent bridge refusal `image_templates_removed` stay.
No existing check asserted Templates UI being present, so no assertion changed.

## Check

`checks/style-browser.cjs` (fake `/styles` routes with 3,549 boards): Templates
gone, DOM bounded while scrolling to the last board, lazy thumbnail batches <= 60
with neutral placeholders, search, Esc, Apply-only-style (bridge snapshot of every
other field byte-identical, Generate payload), Clear, categories create / assign /
filter / unassign / rename / duplicate / 409 once / 409 twice / delete, palette entry.
