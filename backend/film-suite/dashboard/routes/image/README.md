# image routes

Image generation, editing, preview and agent bridge. Loaded in order by `dashboard/plugin_api.py`; declarations execute in its public namespace. Preserve reload/monkeypatch semantics.

## Read only this first

- `producer_1.py` (706 lines at F6).
- `edit_1.py` (518 lines at F6).
- `producer_models_1.py` (163 lines at F6).

Open only the related provider/domain leaf after these entry points.
Tests covering this area: `tests/backend/test_image_edit.py`.

```bash
# Set HERMES_HOME to a scratch-only fixture home first.
python -m pytest tests/backend/test_image_edit.py -q
```

Cross-area route surface: `tests/backend/test_route_loader.py`. Root `AGENTS.md` has the full gates.

## Generic workflow admission

`workflow_1.py` adds two finite project routes: `workflow-health` checks the selected
branch without admitting/queueing anything; `workflow-submit` resolves each owned
reference via the existing producer job and verified-byte reader. The generic
contract/compiler binding lives in `generation/image_workflow_contract.py`; provider
execution lives in `generation/image_workflow_runtime.py`. Both share the existing
producer ledger, coordinator, stage owner context and publication collector.

The durable immutable snapshot includes target/API/manifest identity, compiled
branch inputs, ordered roles, uploaded-reference identity and declared output size.
Uploads happen only after durable admission. Idempotent operation replay does not
upload/submit again; a changed body under the same operation ID is a conflict.
History identity and the submitted graph must match before reading the effective
prompt output. `sent_prompt` is persisted on the job, while input prompt remains
separately recorded. Static readiness never means inference was tested.

New target paths are additive; legacy creation and crop-edit snapshots are not
repurposed. `tests/backend/test_image_catalog_workflow.py` exercises real stores
with an injected engine and both uploader module aliases isolated. Always put
pytest `--basetemp`, `TMP`, `TEMP`, `HERMES_HOME` and `LOCALAPPDATA` under scratch.
