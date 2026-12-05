"""Hermes stays Hermes (lane w15-scr, SCR-072).

Reference: Final Draft 13 revision attribution / Google Docs suggestion author: the author of a change is who made
it, never the caller's claim. An agent tool call runs with ``_FILM_CALLER`` = "hermes" (agent_tools.py dispatch), so
every ``continuo_script_*`` write saves ``by: "hermes"`` with the label "Hermes: ..." even when the call says
``by: "artist"``. A page call (no marker) keeps the hand's ``by``.
"""
from __future__ import annotations

import asyncio
import json

from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_script_store import SCENE_ONE, SCENE_TWO  # noqa: F401
from tests.backend.test_script_store import api, mods, project  # noqa: F401  (fixtures)
from tests.backend.test_script_verbs import env  # noqa: F401  (fixture)


def _agent(env, name, **args):
    """The agent tool exactly as Hermes calls it (the env's call routes by="artist" to the page)."""
    args.setdefault("project_ref", env.ref)
    out = json.loads(asyncio.run(load_tools().handlers_for(env.api)[name](args)))
    assert out["ok"], out
    return out


def _rev(env):
    return env.call("continuo_script_read")["data"]["revision"]


def _top(env):
    return env.call("continuo_script_revisions")["data"]["revisions"][0]


def test_an_agent_write_that_claims_artist_saves_as_hermes(env):
    sid = env.call("continuo_script_scene_add", expected_revision=_rev(env), text=SCENE_ONE, by="artist")["data"]["scene"]
    out = _agent(env, "continuo_script_scene_add", expected_revision=_rev(env), text=SCENE_TWO, by="artist")
    top = _top(env)
    assert top["by"] == "hermes" and top["label"].startswith("Hermes: "), top
    _agent(env, "continuo_script_scene_write", expected_revision=_rev(env), scene=sid, text=SCENE_ONE + "\n\nShe sits.", by="artist")
    top = _top(env)
    assert top["by"] == "hermes" and top["label"].startswith("Hermes: "), top
    # The Hermes write is under review (its baseline is recorded) although the call claimed the artist.
    assert env.call("continuo_hermes_changes")["data"]["scenes"][sid] == SCENE_ONE


def test_agent_write_fountain_import_and_restore_save_as_hermes(env):
    _agent(env, "continuo_script_scene_add", expected_revision=_rev(env), text=SCENE_ONE, by="artist")
    first = _rev(env)
    out = _agent(env, "continuo_script_write", expected_revision=_rev(env), fountain=SCENE_ONE + "\n\n" + SCENE_TWO, by="artist")
    assert out["ok"], out
    assert (_top(env)["by"], _top(env)["label"][:8]) == ("hermes", "Hermes: ")
    out = _agent(env, "continuo_script_import", expected_revision=_rev(env), format="fountain", text=SCENE_TWO, by="artist")
    assert out["ok"], out
    assert (_top(env)["by"], _top(env)["label"][:8]) == ("hermes", "Hermes: ")
    out = _agent(env, "continuo_script_restore", expected_revision=_rev(env), revision=first, by="artist")
    assert out["ok"], out
    assert (_top(env)["by"], _top(env)["label"][:8]) == ("hermes", "Hermes: ")


def test_a_page_call_keeps_the_hands_by(env):
    # The page posts the same route without the agent marker: the hand stays the artist's, Hermes' page action
    # (by: "hermes", w15-scr page bridge) stays Hermes'.
    out = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=SCENE_ONE, by="artist")
    assert out["ok"], out
    top = _top(env)
    assert top["by"] == "artist" and not top["label"].startswith("Hermes"), top
    from tests.backend.script_hand import page_call
    out = page_call(env.api, "continuo_script_scene_add", {"project_ref": env.ref, "expected_revision": env.rev(), "text": SCENE_TWO, "by": "hermes"})
    assert out["ok"], out
    top = _top(env)
    assert top["by"] == "hermes" and top["label"].startswith("Hermes: "), top


def test_the_page_names_hermes_for_a_bridge_undo_and_the_hand_stays_artist(env):
    # The page's review post (no agent marker): by: "hermes" when Hermes asked through the page bridge
    # (script_hermes_undo / _undo_all); without it (the artist's ✕ / Undo all) the undo stays the artist's.
    from tests.backend.script_hand import page_call
    sid = env.call("continuo_script_scene_add", expected_revision=_rev(env), text=SCENE_ONE, by="artist")["data"]["scene"]
    for by, label in (("hermes", "Hermes: Undo Hermes change"), (None, "Undo Hermes change")):
        _agent(env, "continuo_script_scene_write", expected_revision=_rev(env), scene=sid, text=SCENE_ONE + "\n\nShe sits.")
        body = {"project_ref": env.ref, "undo": [{"scene": sid, "text": SCENE_ONE}], "expected_revision": _rev(env)}
        if by:
            body["by"] = by
        out = page_call(env.api, "continuo_hermes_changes", body)
        assert out["ok"], out
        top = _top(env)
        assert (top["by"], top["label"]) == (by or "artist", label), top
