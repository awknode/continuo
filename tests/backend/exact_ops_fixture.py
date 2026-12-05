"""Lane w47-q4 item 1, w47-r2 item 1 (cold review H3): the operation ids a stand-in pane submits under a Hermes action.

The tool pre-allocates one operation id per operation and hands them to the pane on the action (image_bridge
enqueue_action ``operation_ids``); the real pane registers what the action carries (use-image-bridge.js
registerBridgeOperations) and every submit the action causes takes the next one (bridge-operations.js). A stand-in pane
does exactly that and nothing more: ``carry`` is called with each action row it sees, ``pane_operation`` gives the next
carried id for a submit the action causes on its own route (an edit action: /image/edit; a Vary or palette Generate: a
producer submit), else a fresh id of its own, which the backend treats as the artist's.

w47-r2: it never reads the grant record. The evidence that only the tool's ids are Hermes' must not come from the
record it is evidence about.
"""
from __future__ import annotations

import secrets
from typing import Any

SUBMIT_ACTIONS = ("vary", "run_command")


def _carried(holder: Any) -> dict[str, tuple[str, list[str]]]:
    return holder.__dict__.setdefault("_pane_carried", {})


def carry(holder: Any, row: dict[str, Any]) -> None:
    """Remember the ids an action row carried when the pane saw it (once per action, as registerBridgeOperations)."""
    action_id = row.get("action_id")
    ids = row.get("operation_ids")
    if type(action_id) is str and isinstance(ids, list) and ids and action_id not in _carried(holder):
        kind = "submit" if row.get("action") in SUBMIT_ACTIONS else "edit"
        _carried(holder)[action_id] = (kind, list(ids))


def pane_operation(holder: Any, action_id: str | None, kind: str) -> str:
    entry = _carried(holder).get(action_id) if action_id else None
    if entry is not None and entry[0] == kind and entry[1]:
        return entry[1].pop(0)
    return "imgop_" + secrets.token_hex(16)
