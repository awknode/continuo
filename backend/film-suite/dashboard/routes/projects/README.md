# projects routes

Project list, state, references and film adoption. Loaded in order by `dashboard/plugin_api.py`; declarations execute in its public namespace. Preserve reload/monkeypatch semantics.

## Read only this first

- `routes_1.py` (101 lines at F6).
- `state_1.py` (43 lines at F6).
- `models_1.py` (191 lines at F6).

Open only the related provider/domain leaf after these entry points.
Tests covering this area: `tests/backend/test_project_routes.py`, `tests/backend/test_project_store.py`.

```bash
# Set HERMES_HOME to a scratch-only fixture home first.
python -m pytest tests/backend/test_project_routes.py tests/backend/test_project_store.py -q
```

Cross-area route surface: `tests/backend/test_route_loader.py`. Root `AGENTS.md` has the full gates.
