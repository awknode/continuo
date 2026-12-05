"""Script document studio.script/1 and its storage (lane script, item 1).

<project>/script/script.json holds the envelope; each revision is kept as
script.json.r<N>; a plain script.fountain is regenerated beside it after every save.
Bounds, invalid input, per-scene conflicts (same scene stale -> conflict with both
versions; a different scene -> no conflict), kept revisions and reading an old one.
"""
from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import sys

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def load_script_core():
    """dashboard/script loaded by path under the name the routes use (film_suite_script_core)."""
    name = "film_suite_script_core"
    if name not in sys.modules:
        directory = repository_root() / "backend" / "film-suite" / "dashboard" / "script"
        spec = importlib.util.spec_from_file_location(name, directory / "__init__.py", submodule_search_locations=[str(directory)])
        package = importlib.util.module_from_spec(spec)
        sys.modules[name] = package
        spec.loader.exec_module(package)
    return {part: importlib.import_module(f"{name}.{part}") for part in ("schema", "fountain", "ops", "store")}


@pytest.fixture
def mods(api):
    return load_script_core()


@pytest.fixture
def project(api, mods, tmp_path):
    store = api.studio_core.ProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, "Script test")
    return mods["store"].ScriptStore(store), directory, created["project"]["project_id"]


def change(mods, script, directory, pid, verb, args, expected, by="artist"):
    def mutate(state, _current, revision):
        return mods["ops"].apply(state, verb, args, expected_revision=expected, revision=revision, by=by)
    return script.change(directory, project_id=pid, expected_revision=expected, mutate=mutate, label=verb, by=by)


SCENE_ONE = "INT. KITCHEN - NIGHT\n\nMara waits.\n\nMARA (V.O.)\nWhere were you?"
SCENE_TWO = "EXT. STREET - DAY\n\nJonah runs.\n\nJONAH\nLate again.\n\nMARA (CONT'D)\nAs always."


def test_missing_script_reads_as_revision_zero(project):
    script, directory, pid = project
    assert script.read(directory, project_id=pid) == {
        "exists": False, "revision": 0, "updated_at": None, "label": "", "by": "artist", "state": None}
    assert script.revisions(directory, project_id=pid) == {"revision": 0, "revisions": []}


def test_round_trip_files_kept_revisions_and_plain_fountain(project, mods):
    script, directory, pid = project
    first = change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)
    assert first["saved"] and first["revision"] == 1
    s1 = first["result"]["scene"]
    second = change(mods, script, directory, pid, "scene_add", {"text": SCENE_TWO, "synopsis": "The chase."}, 1, by="hermes")
    s2 = second["result"]["scene"]
    folder = directory / "script"
    # Lane w14-scr (SCR-071): Hermes' save also writes the review record (the scene's text before Hermes, here "").
    assert sorted(p.name for p in folder.iterdir()) == ["review.json", "script.fountain", "script.json", "script.json.r1", "script.json.r2"]
    envelope = json.loads((folder / "script.json").read_text(encoding="utf-8"))
    assert set(envelope) == {"schema", "project_id", "revision", "updated_at", "label", "by", "state"}
    assert envelope["schema"] == "studio.script/1" and envelope["project_id"] == pid and envelope["by"] == "hermes"
    assert (folder / "script.json").read_bytes() == (folder / "script.json.r2").read_bytes()
    state = envelope["state"]
    assert state["order"] == [s1, s2]
    assert state["scenes"][s1]["text"] == SCENE_ONE and state["scenes"][s1]["revision"] == 1
    assert state["scenes"][s2]["synopsis"] == "The chase." and state["scenes"][s2]["by"] == "hermes"
    # The plain Fountain beside it: readable, no ids, the synopsis as "=", parses back to the same scenes.
    plain = (folder / "script.fountain").read_text(encoding="utf-8")
    assert "[[" not in plain and "= The chase." in plain
    back = mods["fountain"].parse(plain)
    assert [item["text"] for item in back["items"]] == [SCENE_ONE, SCENE_TWO]
    # Old revision readable; listing newest first with label and author.
    listed = script.revisions(directory, project_id=pid)
    assert [(r["revision"], r["by"]) for r in listed["revisions"]] == [(2, "hermes"), (1, "artist")]
    old = script.read_revision(directory, project_id=pid, revision=1)
    assert old["state"]["order"] == [s1]
    with pytest.raises(ValueError) as unknown:
        script.read_revision(directory, project_id=pid, revision=9)
    assert unknown.value.code == "revision_unknown"
    # No change, no revision.
    same = change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE}, 2)
    assert same["saved"] is False and same["revision"] == 2 and same["result"]["unchanged"] is True


def test_derived_characters_and_places_are_read_only_views(project, mods):
    script, directory, pid = project
    change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)
    change(mods, script, directory, pid, "scene_add", {"text": SCENE_TWO}, 1)
    state = script.read(directory, project_id=pid)["state"]
    derived = mods["schema"].derive(state, mods["fountain"].elements)
    assert [(c["name"], c["lines"], len(c["scenes"])) for c in derived["characters"]] == [("MARA", 2, 2), ("JONAH", 1, 1)]
    assert sorted(p["name"] for p in derived["places"]) == ["KITCHEN", "STREET"]
    assert "characters" not in state and "places" not in state


def test_same_scene_stale_conflicts_with_both_versions_other_scene_does_not(project, mods):
    script, directory, pid = project
    s1 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)["result"]["scene"]
    s2 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_TWO}, 1)["result"]["scene"]
    # Both read revision 2. The hand edits scene 1 -> revision 3.
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE + "\n\nShe sits."}, 2)
    # Hermes, still on revision 2, writes scene 2: different scene, no conflict.
    other = change(mods, script, directory, pid, "scene_write", {"scene": s2, "text": SCENE_TWO + "\n\nHe stops."}, 2, by="hermes")
    assert other["saved"] and other["revision"] == 4
    # Hermes, still on revision 2, writes scene 1: conflict, nothing saved, both versions shown.
    with pytest.raises(mods["ops"].ScriptConflict) as stale:
        change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": "INT. KITCHEN - NIGHT\n\nGone."}, 2, by="hermes")
    assert stale.value.code == "scene_conflict"
    assert stale.value.details["current"]["text"] == SCENE_ONE + "\n\nShe sits."
    assert stale.value.details["current"]["revision"] == 3 and stale.value.details["current"]["by"] == "artist"
    assert stale.value.details["proposed"] == {"text": "INT. KITCHEN - NIGHT\n\nGone."}
    assert script.read(directory, project_id=pid)["revision"] == 4
    # With the current revision the same write lands.
    assert change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": "INT. KITCHEN - NIGHT\n\nGone."}, 4, by="hermes")["revision"] == 5


def test_bounds_and_invalid_input_are_refused_and_nothing_is_saved(project, mods):
    script, directory, pid = project
    schema = mods["schema"]
    assert (schema.MAX_SCENES, schema.MAX_SCENE_TEXT_BYTES, mods["store"].MAX_BYTES) == (2000, 64 * 1024, 4 * 1024 * 1024)
    cases = [
        ({"text": "x" * (64 * 1024 + 1)}, "scene_too_large"),
        ({"text": "INT. A - DAY\n\nOne.\n\nINT. B - DAY\n\nTwo."}, "invalid_script"),  # two scenes in one
        ({"text": "INT. A - DAY #12#\n\nOne."}, "invalid_script"),  # numbers are not text
        ({"text": "[[s-0a1b2c3d]]\nINT. A - DAY"}, "invalid_script"),  # ids are not text
        ({"text": "# ACT ONE"}, "invalid_script"),
        ({"text": "/*\nINT. A - DAY\n*/"}, "invalid_script"),
        ({"text": "INT. A\x07"}, "invalid_script"),
        ({"text": "ok", "synopsis": "s" * 2001}, "invalid_script"),
    ]
    for args, code in cases:
        with pytest.raises(ValueError) as refused:
            change(mods, script, directory, pid, "scene_add", args, 0)
        assert refused.value.code == code, args
    assert not (directory / "script").exists()
    state = schema.default_state()
    state["scenes"] = {f"s-{i:08x}": {"text": "", "synopsis": "", "card": None, "number": None, "numbered": False,
                                       "omitted": False, "revision": 1, "by": "artist"} for i in range(2001)}
    with pytest.raises(ValueError):
        schema.validate_state(state)
    broken = [
        lambda s: s.update(extra=1),
        lambda s: s["order"].append("s-99999999"),
        lambda s: s["order"].extend([s["order"][0]]),
        lambda s: s["order"].append({"break": "act", "id": "a-1", "title": "X"}),
        lambda s: s["scenes"][s["order"][0]].update(color="pink"),
        lambda s: s["scenes"][s["order"][0]].update(number="12A"),  # number only while locked
        lambda s: s["scenes"][s["order"][0]].update(card={"x": float("inf"), "y": 0, "revision": 1}),
    ]
    good = schema.default_state()
    good["scenes"]["s-00000001"] = {"text": "INT. A - DAY", "synopsis": "", "card": None, "number": None, "numbered": False,
                                    "omitted": False, "revision": 1, "by": "artist"}
    good["order"] = ["s-00000001"]
    schema.validate_state(good)
    for breaker in broken:
        candidate = copy.deepcopy(good)
        breaker(candidate)
        with pytest.raises(ValueError):
            schema.validate_state(candidate)


def test_damaged_file_and_foreign_project_are_refused(project, mods, api, tmp_path):
    script, directory, pid = project
    change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)
    target = directory / "script" / "script.json"
    good = target.read_bytes()
    target.write_bytes(good[:-5])
    with pytest.raises(ValueError) as damaged:
        script.read(directory, project_id=pid)
    assert damaged.value.code == "invalid_script"
    target.write_bytes(good.replace(b'"revision":1,"updated_at"', b'"revision":1,"revision":1,"updated_at"', 1))
    with pytest.raises(ValueError):
        script.read(directory, project_id=pid)
    target.write_bytes(good)
    with pytest.raises(ValueError):
        script.read(directory, project_id="prj_" + "0" * 32)


def test_kept_revisions_are_capped(project, mods, monkeypatch):
    script, directory, pid = project
    monkeypatch.setattr(mods["store"], "KEEP_REVISIONS", 3)
    sid = change(mods, script, directory, pid, "scene_add", {"text": "INT. A - DAY"}, 0)["result"]["scene"]
    for n in range(1, 6):
        change(mods, script, directory, pid, "scene_write", {"scene": sid, "text": f"INT. A - DAY\n\nTake {n}."}, n)
    kept = sorted(p.name for p in (directory / "script").iterdir() if ".json.r" in p.name)
    assert kept == ["script.json.r4", "script.json.r5", "script.json.r6"]
