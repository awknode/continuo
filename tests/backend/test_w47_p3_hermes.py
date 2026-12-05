"""Lane w47-p3 (#8), the Hermes path: continuo_timeline_apply splits a push-in and continuo_timeline_read shows both
parts' move.part truthfully; set_frame through the same tool rebases a part; the tool description names part."""
from __future__ import annotations

import re

from tests.backend.test_timeline_agent_revisions import api, env  # noqa: F401  (fixtures)
from tests.backend.helpers import repository_root


def _picture():
    return {"source": {"kind": "picture", "ref": "imgjob_" + "1" * 32}, "duration_frames": 48,
            "media_info": {"frames": None, "width": 1280, "height": 704, "has_audio": False}}


def test_hermes_splits_a_push_in_and_reads_both_parts(env):  # noqa: F811
    done = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[
        {"op": "append", "clip": _picture()}, {"op": "set_frame", "clip": "c1", "zoom": 1000, "move": {"zoom": 1080}},
        {"op": "split", "at_frame": 20}])
    assert done["ok"], done
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    items = read["state"]["timelines"][0]["tracks"][0]["items"]
    move = {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}
    assert [i["frame"] for i in items] == [
        {"zoom": 1000, "x": 0, "y": 0, "move": {**move, "part": {"at": 0, "of": 48}}},
        {"zoom": 1000, "x": 0, "y": 0, "move": {**move, "part": {"at": 20, "of": 48}}}]
    again = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1,
                     ops=[{"op": "set_frame", "clip": items[1]["id"], "y": 50}])
    assert again["ok"], again
    rebased = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]["timelines"][0]["tracks"][0]["items"][1]["frame"]
    assert "part" not in rebased["move"] and rebased["y"] == 50 and rebased["move"]["zoom"] == 1080 and 1000 < rebased["zoom"] < 1080


def test_the_apply_description_names_part_in_one_line():
    text = (repository_root() / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
    line = next(l for l in text.splitlines() if l.lstrip().startswith('("continuo_timeline_apply"'))
    assert re.search(r"move\.part \{at, of\}", line) and "rebases" in line
    assert "hands each part its share" not in line
