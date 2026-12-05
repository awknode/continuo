"""w23-first item 3 (BCK-205 prep): ROADMAP.md of the public repo, generated from the plan's release musts.

Reference: public roadmaps (GitHub's own public roadmap, Linear's Now/Next/Later): plain English, what works, what is in
progress, what is planned; no internal ids. scripts/build-roadmap.py reads the plan read-only; the catalog build ships it.
"""
from __future__ import annotations

import importlib.util
import re

from tests.backend.helpers import repository_root

REPO = repository_root()


def _module(name):
    spec = importlib.util.spec_from_file_location("w23_" + name.replace("-", "_"), REPO / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _row(rid, status, klasse="muss", spur="install", was_en=None, grund="A judge installs it on a fresh machine and it runs."):
    return {"id": rid, "status": status, "was": "Deutscher Text, nicht veröffentlicht.", "was_en": was_en,
            "roadmap": {"klasse": klasse, "spur": spur, "grund": grund}}


PLAN = {"roadmap_meta": {"spuren": [{"id": "install", "name": "Installs and runs on a fresh machine"},
                                    {"id": "video", "name": "Video"}]},
        "register": [_row("BCK-001", "erfuellt", was_en="The plugin installs from the catalog without a restart."),
                     _row("VID-002", "halb", spur="video", was_en="Every visible video setting changes the render."),
                     _row("VID-003", "offen", spur="video"),
                     _row("IMG-004", "fehlt", klasse="sollte", was_en="Not a must: never listed."),
                     _row("BCK-005", "halb", was_en="Read the owner's notes/requirements.md for the song (owner)."),
                     _row("BCK-006", "halb", was_en="Die Installation läuft.")]}


def test_now_next_later_from_the_musts_only():
    text = _module("build-roadmap").roadmap(PLAN)
    now, nxt, later = (text.index(h) for h in ("## Now", "## Next", "## Later"))
    assert now < nxt < later
    assert text.index("The plugin installs from the catalog without a restart.") < nxt
    assert nxt < text.index("Every visible video setting changes the render.") < later
    assert later < text.index("A new user installs it on a fresh machine and it runs.")
    assert "Not a must" not in text and "### Video" in text and "### Installs and runs on a fresh machine" in text
    assert "6 release" not in text and "5 release musts in the plan; 2 of them are internal working notes" in text


def test_no_ids_german_paths_or_private_names():
    text = _module("build-roadmap").roadmap(PLAN)
    assert not re.search(r"[A-Z]{3}-\d{3}|[äöüß]|requirements\.md|judge|nicht", text), text


def test_the_catalog_build_writes_it(tmp_path):
    import json
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps(PLAN), encoding="utf-8")
    out = tmp_path / "tree"
    out.mkdir()
    _module("build-catalog").write_roadmap(out, plan)
    assert (out / "ROADMAP.md").read_text(encoding="utf-8").startswith("# Roadmap\n")
