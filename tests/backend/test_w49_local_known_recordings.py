"""Release guard (BCK-250): the user's own mixes are not in the shipped known recordings; an optional local file of the
same shape in the machine's Continuo data folder adds them, for the signal analysis and for the evidence import alike.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path

from tests.backend.helpers import repository_root

ROOT = repository_root()
DASH = ROOT / "backend" / "film-suite" / "dashboard"
SHIPPED = DASH / "known-recordings.v1.json"
# sha256 of the two private titles (lower-cased) and of their entry ids: the test names neither title.
PRIVATE_TITLES = {"7400fef35fa2e7616bebcb1d6d8c46f0c4c7a4606d0d20c47e21432925fa3c2e",
                  "95d35ec6469723252071e49cc8343b28598adc0325222a05bb6d7de5b9a94cb9"}
PRIVATE_KEYS = {"a36b388a35bddc3db1ff5634b5f55c8983e13361d28d1321ab95784755f7cf2e",
                "9ac1de4b23d0a3a5e93ccfe922c39daf6406651c1e7e5b0f47e5d1a9e6510504"}
LOCAL_SHA = "c" * 64


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _row(title: str) -> dict:
    return {"id": "my-own-mix", "title": title, "tempo": {"status": "fixed", "bpm": 120.0, "candidates": [
        {"bpm": 120.0, "basis": "artist", "source": "the user's own mix"}]}, "meter": {"status": "fixed", "value": 4}}


def test_the_shipped_file_names_neither_private_recording():
    doc = json.loads(SHIPPED.read_text(encoding="utf-8"))
    assert not PRIVATE_KEYS & set(doc["recordings"])
    titles = {hashlib.sha256(str(row.get("title", "")).lower().encode()).hexdigest() for row in doc["recordings"].values()}
    assert not PRIVATE_TITLES & titles
    low = SHIPPED.read_text(encoding="utf-8").lower()
    for n in (9, 32):  # the two titles' lengths: no substring of the file hashes to either
        assert not {hashlib.sha256(low[i:i + n].encode()).hexdigest() for i in range(len(low) - n + 1)} & PRIVATE_TITLES


def test_a_local_entry_is_found_by_the_analysis(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    ma = _load("w49_rg_music_analysis", DASH / "music_analysis.py")
    local = ma._local_recordings_path()
    assert local.parent.parent == tmp_path / "hermes" and local.name == "known-recordings.local.json"
    assert ma._known_recording(LOCAL_SHA) is None
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_text(json.dumps({"schema": "flux3.known-recordings/1", "description": "this machine only",
                                 "recordings": {LOCAL_SHA: _row("My own mix")}}), encoding="utf-8")
    assert ma._known_recording(LOCAL_SHA)["title"] == "My own mix"
    shipped = next(iter(json.loads(SHIPPED.read_text(encoding="utf-8"))["recordings"]))
    assert ma._known_recording(shipped) is not None  # the shipped facts stay


def test_a_local_entry_never_replaces_a_shipped_one_and_a_bad_file_adds_nothing(tmp_path):
    lr = _load("w49_rg_local_recordings", DASH / "music_core" / "local_recordings.py")
    shipped = json.loads(SHIPPED.read_text(encoding="utf-8"))
    known = next(iter(shipped["recordings"]))
    path = tmp_path / "known-recordings.local.json"
    path.write_text(json.dumps({"schema": "flux3.known-recordings/1", "description": "x",
                                "recordings": {known: _row("Replaced"), LOCAL_SHA: _row("Mine"), "BAD": _row("x")}}),
                    encoding="utf-8")
    merged = lr.with_local(shipped, path)
    assert merged["recordings"][known] == shipped["recordings"][known]
    assert merged["recordings"][LOCAL_SHA]["title"] == "Mine" and "BAD" not in merged["recordings"]
    assert lr.with_local(shipped, path, only=LOCAL_SHA)["recordings"].keys() == set(shipped["recordings"]) | {LOCAL_SHA}
    for bad in ("not json", json.dumps({"schema": "other/1", "recordings": {LOCAL_SHA: _row("x")}}), json.dumps([])):
        path.write_text(bad, encoding="utf-8")
        assert lr.with_local(shipped, path) is shipped
    assert lr.with_local(shipped, tmp_path / "missing.json") is shipped
