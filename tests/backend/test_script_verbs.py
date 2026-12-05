"""Script verbs through the agent tools (lane script, item 2).

Every hand action has exactly one tool, each takes expected_revision and by, and goes
through the same in-process HTTP route the UI will call. Covered: read (structured and
Fountain with [[id]] notes), scene add/write/omit/delete, move (index, before/after,
several keeping their relative order), aside out/in, act break add/rename/remove, card
place, numbers lock/unlock (12A style), title page, full-script write by id notes, and
the visible conflict (HTTP 409 with current + proposed).
"""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools
from tests.backend.script_hand import page_call

SCRIPT_TOOLS = {
    "continuo_script_read", "continuo_script_revisions", "continuo_script_scene_add", "continuo_script_scene_write",
    "continuo_script_scene_omit", "continuo_script_scene_delete", "continuo_script_move", "continuo_script_aside",
    "continuo_script_break_add", "continuo_script_break_rename", "continuo_script_break_remove",
    "continuo_script_card_place", "continuo_script_numbers", "continuo_script_title_page", "continuo_script_write",
    "continuo_script_import", "continuo_script_export",
    "continuo_script_restore",  # lane w10-script item 3: History Undo/Restore
    "continuo_script_page_size",  # lane p5-scr: US Letter / A4 (charter decision 4)
}


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Script")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()
    state = {"rev": 0}

    def call(name, **args):
        args.setdefault("project_ref", ref)
        # w15-scr (SCR-072): an agent tool call is always Hermes' revision; the artist's hand is the page's call.
        result = page_call(api, name, args) if args.get("by") == "artist" else json.loads(asyncio.run(handlers[name](args)))
        data = result.get("data") or {}
        if result["ok"] and isinstance(data.get("revision"), int) and data.get("saved"):
            state["rev"] = data["revision"]
        return result

    def rev():
        return state["rev"]

    yield SimpleNamespace(api=api, ref=ref, call=call, rev=rev, directory=directory)
    for patch in patches:
        patch.stop()


def add(env, text, by="artist", **extra):
    out = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=text, by=by, **extra)
    assert out["ok"], out
    return out["data"]["scene"]


def order(env):
    return env.call("continuo_script_read")["data"]["state"]["order"]


def test_every_hand_action_has_one_tool_with_revision_and_author(api):
    tools = load_tools()
    names = {name for name, *_ in tools.ROUTE_TOOLS if name.startswith("continuo_script_")}
    assert names == SCRIPT_TOOLS
    schemas = tools.schemas_for(api)
    for name in names - {"continuo_script_read", "continuo_script_revisions", "continuo_script_export"}:
        props = schemas[name]["parameters"]["properties"]
        assert "expected_revision" in props and "by" in props, name
        assert set(props["by"]["enum"]) == {"artist", "hermes"} if "enum" in props["by"] else True
    entries = [entry for entry in tools.ROUTE_TOOLS if entry[0] in names]
    positions = [tools.ROUTE_TOOLS.index(entry) for entry in entries]
    assert positions == list(range(positions[0], positions[0] + len(entries))), "one contiguous block"
    # Appended after every row that existed at 924321d (82 rows); later lanes may append after it.
    assert positions[0] >= 82, "appended after the existing rows"


def test_add_write_read_structured_and_fountain_with_ids(env):
    s1 = add(env, "INT. KITCHEN - NIGHT\n\nMara waits.")
    s2 = add(env, "EXT. STREET - DAY\n\nJONAH\nLate.", by="hermes")
    s0 = add(env, "INT. HALL - DAY\n\nFirst.", at={"index": 0})
    assert order(env) == [s0, s1, s2]
    read = env.call("continuo_script_read", view="both")["data"]
    assert read["revision"] == 3 and read["by"] == "artist"
    assert read["derived"]["numbers"] == {s0: "1", s1: "2", s2: "3"}
    assert read["derived"]["characters"] == [{"name": "JONAH", "scenes": [s2], "lines": 1, "speaks": [s2], "introduced": None}]
    text = read["fountain"]
    assert text.index(f"[[{s0}]]") < text.index(f"[[{s1}]]") < text.index(f"[[{s2}]]")
    assert f"[[{s1}]]\nINT. KITCHEN - NIGHT #2#\n\nMara waits." in text
    wrote = env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=s1, text="INT. KITCHEN - NIGHT\n\nMara sits.", synopsis="She waits.", by="hermes")
    assert wrote["ok"] and wrote["data"]["scene_state"]["by"] == "hermes" and wrote["data"]["scene_state"]["revision"] == 4
    revisions = env.call("continuo_script_revisions")["data"]["revisions"]
    assert [r["label"] for r in revisions][:2] == ["Hermes: write scene", "add scene"]


def test_stale_same_scene_is_a_409_with_both_versions_and_other_scene_lands(env):
    s1 = add(env, "INT. A - DAY\n\nOne.")
    s2 = add(env, "INT. B - DAY\n\nTwo.")
    seen = env.rev()
    hand = env.call("continuo_script_scene_write", expected_revision=seen, scene=s1, text="INT. A - DAY\n\nOne, by hand.")
    assert hand["ok"]
    agent_other = env.call("continuo_script_scene_write", expected_revision=seen, scene=s2, text="INT. B - DAY\n\nTwo, by Hermes.", by="hermes")
    assert agent_other["ok"] and agent_other["data"]["saved"]
    stale = env.call("continuo_script_scene_write", expected_revision=seen, scene=s1, text="INT. A - DAY\n\nOne, by Hermes.", by="hermes")
    assert stale["ok"] is False and stale["http_status"] == 409
    error = stale["data"]["error"]
    assert error["code"] == "scene_conflict" and error["retryable"] is True
    assert error["details"]["current"]["text"] == "INT. A - DAY\n\nOne, by hand."
    assert error["details"]["proposed"] == {"text": "INT. A - DAY\n\nOne, by Hermes."}
    read = env.call("continuo_script_read")["data"]["state"]
    assert read["scenes"][s1]["text"] == "INT. A - DAY\n\nOne, by hand."


def test_move_keeps_relative_order_and_takes_before_after_index(env):
    ids = [add(env, f"INT. ROOM {n} - DAY") for n in range(1, 6)]
    moved = env.call("continuo_script_move", expected_revision=env.rev(), items=[ids[3], ids[0]], at={"after": ids[4]})
    assert moved["ok"] and moved["data"]["items"] == [ids[0], ids[3]], "their order in the script, not the order given"
    assert order(env) == [ids[1], ids[2], ids[4], ids[0], ids[3]]
    env.call("continuo_script_move", expected_revision=env.rev(), items=[ids[4]], at={"before": ids[1]})
    assert order(env) == [ids[4], ids[1], ids[2], ids[0], ids[3]]
    env.call("continuo_script_move", expected_revision=env.rev(), items=[ids[3]], at={"index": 0})
    assert order(env) == [ids[3], ids[4], ids[1], ids[2], ids[0]]
    stale = env.call("continuo_script_move", expected_revision=env.rev() - 1, items=[ids[0]], at={"index": 0})
    assert stale["http_status"] == 409 and stale["data"]["error"]["code"] == "order_conflict"
    assert stale["data"]["error"]["details"]["current"]["order"] == order(env)
    bad = env.call("continuo_script_move", expected_revision=env.rev(), items=[ids[0]], at={"after": ids[0]})
    assert bad["data"]["error"]["code"] == "not_found"


def test_aside_out_and_back_and_add_straight_to_aside(env):
    a, b, c = (add(env, f"INT. {n} - DAY") for n in "ABC")
    out = env.call("continuo_script_aside", expected_revision=env.rev(), scenes=[b])
    assert out["ok"] and out["data"]["aside"] == [b]
    read = env.call("continuo_script_read", view="fountain")["data"]
    assert read["derived"]["aside"] == [b] and read["derived"]["numbers"] == {a: "1", c: "2"}
    assert read["fountain"].rstrip().endswith("*/") and f"/*\n[[{b}]]\nINT. B - DAY" in read["fountain"]
    moving_aside = env.call("continuo_script_move", expected_revision=env.rev(), items=[b])
    assert moving_aside["data"]["error"]["code"] == "not_in_order"
    back = env.call("continuo_script_aside", expected_revision=env.rev(), scenes=[b], aside=False, at={"before": a})
    assert back["ok"] and order(env) == [b, a, c]
    d = add(env, "INT. D - DAY", aside=True)
    assert d not in order(env)
    assert env.call("continuo_script_read")["data"]["derived"]["aside"] == [d]


def test_act_breaks_add_rename_remove(env):
    a, b = add(env, "INT. A - DAY"), add(env, "INT. B - DAY")
    added = env.call("continuo_script_break_add", expected_revision=env.rev(), title="ACT TWO", at={"before": b})
    bid = added["data"]["break"]
    assert order(env) == [a, {"break": "act", "id": bid, "title": "ACT TWO"}, b]
    assert env.call("continuo_script_break_rename", expected_revision=env.rev(), **{"break": bid}, title="ACT II")["ok"]
    text = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    assert f"[[{bid}]]\n# ACT II" in text
    moved = env.call("continuo_script_move", expected_revision=env.rev(), items=[bid], at={"index": 0})
    assert moved["ok"] and order(env)[0]["id"] == bid
    assert env.call("continuo_script_break_remove", expected_revision=env.rev(), **{"break": bid})["ok"]
    assert order(env) == [a, b]


def test_card_place_has_its_own_revision(env):
    a = add(env, "INT. A - DAY")
    seen = env.rev()
    placed = env.call("continuo_script_card_place", expected_revision=seen, scene=a, x=120.5, y=-40)
    assert placed["ok"] and placed["data"]["card"] == {"x": 120.5, "y": -40, "revision": seen + 1}
    # Editing the text with the revision read before the card moved is no conflict.
    assert env.call("continuo_script_scene_write", expected_revision=seen, scene=a, text="INT. A - NIGHT")["ok"]
    stale = env.call("continuo_script_card_place", expected_revision=seen, scene=a, x=0, y=0, by="hermes")
    assert stale["http_status"] == 409 and stale["data"]["error"]["code"] == "card_conflict"
    cleared = env.call("continuo_script_card_place", expected_revision=env.rev(), scene=a, clear=True)
    assert cleared["ok"] and env.call("continuo_script_read")["data"]["state"]["scenes"][a]["card"] is None


def test_numbers_lock_new_scene_gets_12A_omit_keeps_number_delete_refused(env):
    ids = [add(env, f"INT. ROOM {n} - DAY") for n in range(1, 4)]
    locked = env.call("continuo_script_numbers", expected_revision=env.rev(), locked=True)
    assert locked["data"]["numbers"] == {ids[0]: "1", ids[1]: "2", ids[2]: "3"}
    new = add(env, "INT. NEW - DAY", at={"after": ids[1]})
    numbers = env.call("continuo_script_read")["data"]["derived"]["numbers"]
    assert numbers[new] == "2A" and numbers[ids[2]] == "3"
    omitted = env.call("continuo_script_scene_omit", expected_revision=env.rev(), scene=ids[1])
    assert omitted["ok"] and omitted["data"]["number"] == "2"
    text = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    assert f"[[{ids[1]}]]\n.OMITTED #2#" in text
    refused = env.call("continuo_script_scene_delete", expected_revision=env.rev(), scene=ids[1])
    assert refused["data"]["error"]["code"] == "scene_numbered"
    forced = env.call("continuo_script_scene_delete", expected_revision=env.rev(), scene=ids[1], force=True)
    assert forced["ok"] and ids[1] not in order(env)
    never = add(env, "INT. SCRATCH - DAY", aside=True)
    assert env.call("continuo_script_scene_delete", expected_revision=env.rev(), scene=never)["ok"]
    unlocked = env.call("continuo_script_numbers", expected_revision=env.rev(), locked=False)
    assert unlocked["data"]["numbers"] == {ids[0]: "1", new: "2", ids[2]: "3"}


def test_title_page_and_full_script_write_maps_by_id_notes(env):
    a, b = add(env, "INT. A - DAY\n\nOne."), add(env, "INT. B - DAY\n\nTwo.")
    assert env.call("continuo_script_title_page", expected_revision=env.rev(), entries=[{"key": "Title", "value": "Night Shift"}])["ok"]
    full = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    assert full.startswith("Title: Night Shift\n\n")
    # Hermes swaps the scenes, edits b, adds one without a note, adds an act break, drops a.
    edited = (f"Title: Night Shift\n\n# ACT ONE\n\n[[{b}]]\nINT. B - DAY #1#\n\nTwo, rewritten.\n\n"
              "INT. C - NIGHT\n\nA new scene.\n")
    wrote = env.call("continuo_script_write", expected_revision=env.rev(), fountain=edited, by="hermes")
    assert wrote["ok"], wrote
    data = wrote["data"]
    assert data["changed"] == [b] and len(data["created"]) == 1 and data["set_aside"] == [a]
    state = env.call("continuo_script_read")["data"]["state"]
    c = data["created"][0]
    assert [item if isinstance(item, str) else item["title"] for item in state["order"]] == ["ACT ONE", b, c]
    assert state["scenes"][b]["text"] == "INT. B - DAY\n\nTwo, rewritten." and state["scenes"][a]["text"] == "INT. A - DAY\n\nOne."
    # Reading it back and writing it unchanged is no change.
    again = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    same = env.call("continuo_script_write", expected_revision=env.rev(), fountain=again, by="hermes")
    assert same["ok"] and same["data"]["saved"] is False


def test_full_script_write_conflicts_only_on_scenes_changed_since(env):
    a, b = add(env, "INT. A - DAY\n\nOne."), add(env, "INT. B - DAY\n\nTwo.")
    seen = env.rev()
    full = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    env.call("continuo_script_scene_write", expected_revision=seen, scene=a, text="INT. A - DAY\n\nOne, by hand.")
    only_b = full.replace("Two.", "Two, by Hermes.")
    assert env.call("continuo_script_write", expected_revision=seen, fountain=only_b, by="hermes")["ok"]
    both = full.replace("One.", "One, by Hermes.")
    stale = env.call("continuo_script_write", expected_revision=seen, fountain=both, by="hermes")
    assert stale["http_status"] == 409
    conflict = stale["data"]["error"]["details"]["conflicts"]
    assert [c["scene"] for c in conflict] == [a] and conflict[0]["current"]["text"] == "INT. A - DAY\n\nOne, by hand."
