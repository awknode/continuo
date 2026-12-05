"""Lane w20-plan2 contracts 1 and 4 (owner steer from the planning architecture review):
elements have immutable ids and names are aliases; a character and a place with the same name stay two elements; a
version (or element) a shot still references cannot be removed; a shot's element resolves to the element id and an
existing version (omitted = the first, fixed at write); a deleted script-derived element does not come back on read
(tombstone); old documents migrate (ids added), never reset. Routes as Hermes calls them.
"""
from __future__ import annotations

import json

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SCRIPT = "INT. HALL - NIGHT\n\nHALL waits.\n\nHALL\nHere.\n\nEXT. HARBOUR - DAWN\n\nMARA runs.\n\nMARA\nWait.\n"
S1 = "sh-0000000a"


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _els(env):  # noqa: F811
    return _d(env.call("continuo_elements_read", project_ref=env.ref))


def _ew(env, **a):  # noqa: F811
    return _d(env.call("continuo_elements_write", project_ref=env.ref, **a))


def _sp(env):  # noqa: F811
    return _d(env.call("continuo_shot_plan_read", project_ref=env.ref))


def _sw(env, **a):  # noqa: F811
    return _d(env.call("continuo_shot_plan_write", project_ref=env.ref, **a))


def _import(env):  # noqa: F811
    out = _d(env.call("continuo_script_import", project_ref=env.ref, expected_revision=0, by="hermes", format="fountain", text=SCRIPT))
    assert out.get("saved"), out


def test_same_name_character_and_place_stay_two_elements_with_ids(env):  # noqa: F811
    _import(env)
    hall = [e for e in _els(env)["elements"] if e["name"] == "HALL"]
    assert sorted(e["kind"] for e in hall) == ["character", "place"], hall
    assert len({e["id"] for e in hall}) == 2 and all(e["id"].startswith("el-") for e in hall)
    assert len({e["key"] for e in hall}) == 2


def test_ids_are_immutable_and_names_become_aliases(env):  # noqa: F811
    _import(env)
    read = _els(env)
    mara = next(e for e in read["elements"] if e["key"] == "mara")
    out = _ew(env, expected_revision=read["revision"], changes=[{"id": mara["id"], "name": "MARA KOVAC"}])
    assert out["ok"], out
    after = next(e for e in out["elements"] if e["id"] == mara["id"])
    assert after["name"] == "MARA KOVAC" and "mara" in after["aliases"] and "mara kovac" in after["aliases"]
    again = _els(env)
    assert [e for e in again["elements"] if e["kind"] == "character" and e["name"].startswith("MARA")] == [next(e for e in again["elements"] if e["id"] == mara["id"])], "the old seed name does not come back as a second element"


def test_a_referenced_version_and_element_cannot_be_removed(env):  # noqa: F811
    _import(env)
    read = _els(env)
    mara = next(e for e in read["elements"] if e["key"] == "mara")
    v1 = mara["versions"][0]["id"]
    out = _ew(env, expected_revision=read["revision"], changes=[{"id": mara["id"], "versions": [{"id": v1, "name": "dry", "pictures": []}, {"name": "wet", "pictures": []}]}])
    v2 = next(e for e in out["elements"] if e["id"] == mara["id"])["versions"][1]["id"]
    w = _sw(env, expected_revision=_sp(env)["revision"], changes=[{"shot": S1, "elements": [{"key": "mara", "version": v2}]}])
    assert w["ok"], w
    assert w["shots"][S1]["elements"] == [{"id": mara["id"], "key": "mara", "version": v2}]
    rev = _els(env)["revision"]
    drop = _ew(env, expected_revision=rev, changes=[{"id": mara["id"], "versions": [{"id": v1, "name": "dry", "pictures": []}]}])
    assert drop["ok"] is False and drop["reason_code"] == "version_in_use", drop
    gone = _ew(env, expected_revision=rev, remove=[mara["id"]])
    assert gone["ok"] is False and gone["reason_code"] == "element_in_use", gone
    bad = _sw(env, expected_revision=w["revision"], changes=[{"shot": S1, "elements": [{"key": "mara", "version": "v-00000000"}]}])
    assert bad["reason_code"] == "version_unknown", bad
    unknown = _sw(env, expected_revision=w["revision"], changes=[{"shot": S1, "elements": [{"key": "nobody"}]}])
    assert unknown["reason_code"] == "element_unknown", unknown
    first = _sw(env, expected_revision=w["revision"], changes=[{"shot": S1, "elements": [{"key": "mara"}]}])
    assert first["shots"][S1]["elements"][0]["version"] == v1, "an omitted version is fixed to the first at write"


def test_a_deleted_script_element_stays_deleted(env):  # noqa: F811
    _import(env)
    read = _els(env)
    harbour = next(e for e in read["elements"] if e["key"] == "harbour")
    assert _ew(env, expected_revision=read["revision"], remove=[harbour["id"]])["ok"]
    assert all(e["name"] != "HARBOUR" for e in _els(env)["elements"]), "the script does not seed it again"


def test_old_documents_gain_ids_and_keep_everything(env):  # noqa: F811
    state = env.directory / "state"
    state.mkdir(parents=True, exist_ok=True)
    (state / "elements.json").write_text(json.dumps({"schema": "studio.elements/1", "revision": 3, "elements": [
        {"key": "letter", "name": "LETTER", "kind": "prop", "versions": [{"id": "v-0000000a", "name": "sealed", "pictures": []}], "joined": [], "by": "artist", "at": None}]}), encoding="utf-8")
    read = _els(env)
    letter = next(e for e in read["elements"] if e["key"] == "letter")
    assert letter["id"].startswith("el-") and letter["versions"][0]["id"] == "v-0000000a" and read["revision"] >= 3
    assert _els(env)["elements"][0]["id"] == letter["id"], "the id is stored, not made up per read"
