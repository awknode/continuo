# media routes

Approved files, thumbnails, preparation and feed. Loaded in order by `dashboard/plugin_api.py`; declarations execute in its public namespace. Preserve reload/monkeypatch semantics.

## Read only this first

- `routes_1.py` (600 lines at F6).
- `models_1.py` (112 lines at F6).
- `feed_1.py` (240 lines at F6).

Open only the related provider/domain leaf after these entry points.
Tests covering this area: `tests/backend/test_media_feed_route.py`, `tests/backend/test_media_list_bounds.py`.

```bash
# Set HERMES_HOME to a scratch-only fixture home first.
python -m pytest tests/backend/test_media_feed_route.py tests/backend/test_media_list_bounds.py -q
```

Cross-area route surface: `tests/backend/test_route_loader.py`. Root `AGENTS.md` has the full gates.
