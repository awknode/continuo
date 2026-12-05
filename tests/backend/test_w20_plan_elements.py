"""Lane w20-plan item 6: elements with versions (studio.elements/1, state/elements.json; planning board round 2 panels
4/5/10). An element (character, place, prop) is one record with freely named versions, each with ordered pictures (the
first = primary). Characters and places come from the script, Media names (Use as reference…) seed version 1 and later
pictures under a name join it once, durably; props are added by hand. Hand and Hermes use the same routes
(continuo_elements_read / _write). Nothing is required.
"""
from __future__ import annotations

import asyncio
import json

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

PIC = "imgjob_" + "a1" * 16
PIC2 = "imgjob_" + "b2" * 16
SCRIPT = "EXT. HARBOUR - DAWN\n\nMARA comes down the steps.\n\nMARA\nYou kept the boat.\n"


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _use(env, name, item):  # noqa: F811
    """continuo_reference_use as Hermes calls it (its args carry a field called name, so not env.call)."""
    return json.loads(asyncio.run(load_tools().handlers_for(env.api)["continuo_reference_use"]({"project_ref": env.ref, "name": name, "item": item})))


def _read(env):  # noqa: F811
    return _d(env.call("continuo_elements_read", project_ref=env.ref))


def _write(env, **args):  # noqa: F811
    return _d(env.call("continuo_elements_write", project_ref=env.ref, **args))


def test_tools_are_registered_at_the_end():
    names = [row[0] for row in load_tools().ROUTE_TOOLS]
    assert names.index("continuo_elements_read") > names.index("continuo_shot_plan_write")
    assert "continuo_elements_write" in names


def test_empty_project_has_no_elements(env):  # noqa: F811
    read = _read(env)
    assert read["ok"] and read["schema"] == "studio.elements/1" and read["elements"] == [] and read["revision"] == 0, read


def test_script_characters_and_places_appear_with_one_unnamed_version(env):  # noqa: F811
    imported = _d(env.call("continuo_script_import", project_ref=env.ref, expected_revision=0, by="hermes", format="fountain", text=SCRIPT))
    assert imported.get("saved"), imported
    els = {e["key"]: e for e in _read(env)["elements"]}
    assert els["mara"]["kind"] == "character" and els["mara"]["name"] == "MARA"
    assert els["harbour"]["kind"] == "place"
    assert len(els["mara"]["versions"]) == 1 and els["mara"]["versions"][0]["name"] == "" and els["mara"]["versions"][0]["pictures"] == []


def test_media_names_seed_version_one_and_later_pictures_join_once(env):  # noqa: F811
    _use(env, "MARA", {"id": PIC, "kind": "image", "label": "m"})
    el = next(e for e in _read(env)["elements"] if e["key"] == "mara")
    assert el["versions"][0]["pictures"] == [PIC]
    v1 = el["versions"][0]["id"]
    out = _write(env, expected_revision=_read(env)["revision"], changes=[{"key": "mara", "kind": "character", "versions": [
        {"id": v1, "name": "raincoat", "pictures": [PIC]}, {"name": "wet", "pictures": []}]}])
    assert out["ok"], out
    _use(env, "Mara", {"id": PIC2, "kind": "image", "label": "m2"})
    el = next(e for e in _read(env)["elements"] if e["key"] == "mara")
    assert [v["name"] for v in el["versions"]] == ["raincoat", "wet"]
    assert el["versions"][0]["pictures"] == [PIC, PIC2], "a later Media name joins the first version"
    rev = _read(env)["revision"]
    out = _write(env, expected_revision=rev, changes=[{"key": "mara", "versions": [{"id": v1, "name": "raincoat", "pictures": [PIC]}, el["versions"][1]]}])
    assert out["ok"], out
    assert next(e for e in _read(env)["elements"] if e["key"] == "mara")["versions"][0]["pictures"] == [PIC], "taken off stays off"
    stored = json.loads((env.directory / "state" / "elements.json").read_text(encoding="utf-8"))
    assert stored["schema"] == "studio.elements/1"


def test_a_prop_by_hand_and_refusals(env):  # noqa: F811
    out = _write(env, expected_revision=0, changes=[{"key": "Letter", "name": "LETTER", "kind": "prop", "versions": [{"name": "sealed", "pictures": [PIC]}]}])
    assert out["ok"], out
    el = next(e for e in out["elements"] if e["key"] == "letter")
    assert el["kind"] == "prop" and el["versions"][0]["id"].startswith("v-") and el["versions"][0]["pictures"] == [PIC]
    assert _write(env, expected_revision=0, changes=[{"key": "x", "kind": "prop"}])["reason_code"] == "elements_conflict"
    rev = out["revision"]
    assert _write(env, expected_revision=rev, changes=[{"key": "x", "kind": "crowd"}])["reason_code"] == "kind_unknown"
    assert _write(env, expected_revision=rev, changes=[{"key": "x", "kind": "prop", "versions": [{"name": "a", "pictures": ["../x"]}]}])["reason_code"] == "picture_invalid"
    assert _write(env, expected_revision=rev, changes=[{"key": "x", "kind": "prop", "versions": []}])["reason_code"] == "versions_empty"
    assert _write(env, expected_revision=rev, remove=["letter"])["ok"]
    assert all(e["key"] != "letter" for e in _read(env)["elements"])
