# generation routes

Shoot providers, catalog, lifecycle and shared jobs. Loaded in order by `dashboard/plugin_api.py`; declarations execute in its public namespace. Preserve reload/monkeypatch semantics.

## Read only this first

- `models_1.py` (73 lines at F6).
- `lifecycle_1.py` (337 lines at F6).
- `gmi_submit_1.py` (316 lines at F6).

Open only the related provider/domain leaf after these entry points.
Tests covering this area: `tests/backend/test_route_loader.py`.

```bash
# Set HERMES_HOME to a scratch-only fixture home first.
python -m pytest tests/backend/test_route_loader.py -q
```

Cross-area route surface: `tests/backend/test_route_loader.py`. Root `AGENTS.md` has the full gates.
