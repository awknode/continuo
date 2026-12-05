"""Lane p13-med item 3 (MED-023/029, Media charter owner decision 5): "Use as reference…" puts a NAME on a picture or
sound; the same name is the same reference (Resolve / Lightroom keywords: an existing word is reused, letter case and
spacing never make a second one). Stored in the project, read back by everyone; by hand and by Hermes the same route.
"""
from __future__ import annotations

import asyncio
import json

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401  (fixtures: an agent on a fresh project)

PIC = "imgjob_" + "a1" * 16
PIC2 = "imgjob_" + "b2" * 16
SOUND = "file:" + "c3" * 32


def _tool(env, tool, args):  # noqa: F811
    """The agent tool exactly as Hermes calls it (its args carry a field called name, so not env.call)."""
    return json.loads(asyncio.run(load_tools().handlers_for(env.api)[tool](args)))


def _use(env, name, item_id=PIC, kind="image", label="harbour.png"):  # noqa: F811
    out = _tool(env, "continuo_reference_use", {"project_ref": env.ref, "name": name, "item": {"id": item_id, "kind": kind, "label": label}})
    return out["data"] if "data" in out else out


def _read(env):  # noqa: F811
    out = env.call("continuo_references_read", project_ref=env.ref)
    return out["data"] if "data" in out else out


def test_a_new_project_has_no_references(env):  # noqa: F811
    read = _read(env)
    assert read["ok"] and read["references"] == [] and read["revision"] == 0, read


def test_the_same_name_twice_is_one_reference(env):  # noqa: F811
    first = _use(env, "MARA")
    again = _use(env, " mara ", item_id=PIC2, label="mara-2.png")
    assert first["ok"] and first["created"] is True, first
    assert again["ok"] and again["created"] is False and again["added"] is True, again
    read = _read(env)
    assert [r["name"] for r in read["references"]] == ["MARA"], read
    assert [i["id"] for i in read["references"][0]["items"]] == [PIC, PIC2]
    assert read["references"][0]["key"] == "mara"


def test_an_item_named_twice_under_one_name_stays_once(env):  # noqa: F811
    _use(env, "Harbour", item_id=SOUND, kind="audio", label="gulls.wav")
    twice = _use(env, "HARBOUR", item_id=SOUND, kind="audio", label="gulls.wav")
    assert twice["ok"] and twice["added"] is False, twice
    assert [len(r["items"]) for r in _read(env)["references"]] == [1]


def test_two_names_are_two_references_and_survive_on_disk(env):  # noqa: F811
    _use(env, "MARA")
    _use(env, "HARBOUR", item_id=SOUND, kind="audio")
    stored = json.loads((env.directory / "state" / "references.json").read_text(encoding="utf-8"))
    assert stored["schema"] == "studio.references/1" and [r["key"] for r in stored["references"]] == ["mara", "harbour"]
    assert stored["revision"] == 2


def test_hermes_is_named_as_the_author(env):  # noqa: F811
    _use(env, "MARA")
    assert _read(env)["references"][0]["items"][0]["by"] == "hermes"


def test_the_answer_carries_no_path(env):  # noqa: F811
    text = json.dumps(_use(env, "MARA"))
    assert str(env.directory) not in text and str(env.directory).replace("\\", "\\\\") not in text


def test_refusals_name_their_reason(env):  # noqa: F811
    assert _use(env, "   ")["reason_code"] == "name_empty"
    assert _use(env, "M" * 61)["reason_code"] == "name_too_long"
    assert _use(env, "MA\nRA")["reason_code"] == "name_invalid"
    assert _read(env)["references"] == [], "a refused name stores nothing"


def test_an_item_id_that_is_a_path_is_refused_before_anything_is_stored(env):  # noqa: F811
    out = _tool(env, "continuo_reference_use", {"project_ref": env.ref, "name": "MARA", "item": {"id": "C:/pictures/a.png", "kind": "image", "label": "a"}})
    assert out.get("ok") is False or (out.get("data") or {}).get("ok") is False, out
    assert _read(env)["references"] == []
