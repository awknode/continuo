"""Known recordings a user keeps on his own machine, beside the shipped ``known-recordings.v1.json``.

The shipped file holds published, citable facts about public recordings. Facts about a user's own mixes stay on his
machine: an optional file of the same shape (``flux3.known-recordings/1``) in the machine's Continuo data folder,
``<records base>/hermes/film-suite/known-recordings.local.json`` (``LOCALAPPDATA`` on Windows, see
``dashboard/local_data``). A local entry adds a recording the shipped file does not know; for a hash the shipped file
already names, the shipped entry stays. A missing or unreadable local file adds nothing and never hides a shipped fact.

Standalone (stdlib only): loaded by path from ``music_analysis.py`` and as ``music_core.local_recordings`` by the
evidence route.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Callable

LOCAL_NAME = "known-recordings.local.json"
SCHEMA = "flux3.known-recordings/1"
MAX_BYTES = 1 << 20  # the same bound the importer puts on a whole catalog
_SHA256 = re.compile(r"[0-9a-f]{64}")


def local_path(records_base: str, state_root: Callable[..., Path]) -> Path:
    """Where this machine keeps its own known recordings (the Continuo data folder under ``records_base``)."""
    return Path(state_root(Path(records_base) / "hermes")) / LOCAL_NAME


def local_recordings(path: Path) -> dict[str, dict[str, Any]]:
    """The SHA-keyed rows of the local file; empty when it is missing, too large, not the shape, or not JSON."""
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_BYTES:
            return {}
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        return {}
    if not isinstance(payload, dict) or payload.get("schema") != SCHEMA:
        return {}
    recordings = payload.get("recordings")
    if not isinstance(recordings, dict):
        return {}
    return {key: row for key, row in recordings.items()
            if isinstance(key, str) and _SHA256.fullmatch(key) and isinstance(row, dict)}


def with_local(shipped: dict[str, Any], path: Path, only: str | None = None) -> dict[str, Any]:
    """The shipped catalog document with the local rows added (``only``: just that recording's row, so one malformed
    local row cannot make another recording's import fail). The shipped document itself is not changed."""
    rows = local_recordings(path)
    if only is not None:
        rows = {only: rows[only]} if only in rows else {}
    shipped_rows = shipped.get("recordings") if isinstance(shipped, dict) else None
    if not rows or not isinstance(shipped_rows, dict):
        return shipped
    merged = dict(shipped_rows)
    for key, row in rows.items():
        merged.setdefault(key, row)
    return {**shipped, "recordings": merged}


__all__ = ["LOCAL_NAME", "SCHEMA", "local_path", "local_recordings", "with_local"]
