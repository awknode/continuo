# music routes

Analysis, cached evidence, interpretation and agent bridge. Loaded in order by `dashboard/plugin_api.py`; declarations execute in its public namespace. Preserve reload/monkeypatch semantics.

## Read only this first

- `analysis_1.py` (173 lines at F6).
- `evidence_1.py` (218 lines at F6).
- `models_1.py` (73 lines at F6).

Open only the related provider/domain leaf after these entry points.
Tests covering this area: `tests/backend/test_music_agent_bridge.py`, `tests/backend/test_music_analysis_v6.py`, `tests/backend/test_music_bridge.py`, `tests/backend/test_music_compatibility.py`.

```bash
# Set HERMES_HOME to a scratch-only fixture home first.
python -m pytest tests/backend/test_music_agent_bridge.py tests/backend/test_music_analysis_v6.py tests/backend/test_music_bridge.py tests/backend/test_music_compatibility.py -q
```

Cross-area route surface: `tests/backend/test_route_loader.py`. Root `AGENTS.md` has the full gates.
