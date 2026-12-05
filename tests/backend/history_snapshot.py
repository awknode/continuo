"""Outputs of earlier committed module versions, read from fixtures/history_snapshot.v1.json.

Byte-identity guards compare today's compile with what an earlier revision compiled. That revision's
output was taken once from the history (the request a test sends -> sha256 of
json.dumps(compile(request), sort_keys=True), and the whole graph where a test reads its structure), so
the guards hold in a repository with any history, or none. A test that sends a request the snapshot
does not hold fails with a KeyError naming it: the snapshot is extended from the history, never edited
by hand.
"""
from __future__ import annotations

import copy
import hashlib
import json

from tests.backend.helpers import repository_root

SNAPSHOT_PATH = repository_root() / "tests" / "backend" / "fixtures" / "history_snapshot.v1.json"
SNAPSHOT = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))


def request_key(value) -> str:
    return json.dumps(value, sort_keys=True)


def dumps_sha256(graph) -> str:
    """sha256 of json.dumps(graph, sort_keys=True): what the byte-identity guards compare."""
    return hashlib.sha256(json.dumps(graph, sort_keys=True).encode()).hexdigest()


class Recorded:
    """An earlier revision's adapter as recorded: ``sha256(request)`` and, where kept, ``compile(request)``."""

    def __init__(self, revision: str) -> None:
        self.revision = revision

    def sha256(self, request) -> str:
        return SNAPSHOT["compile_sha256"][self.revision][request_key(request)]

    def compile(self, request):
        return copy.deepcopy(SNAPSHOT["graphs"][self.revision][request_key(request)])


def h3_compile(revision: str, target: str, args: dict) -> dict:
    """{"media", "before"}: the media map and compile result of h3_conditioning at ``revision`` for (target, args)."""
    return copy.deepcopy(SNAPSHOT["h3"][revision][json.dumps([target, args], sort_keys=True)])
