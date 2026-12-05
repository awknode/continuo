"""Take A/B review (lane w5-review item 1): comparisons, frame notes and decisions through the agent tools.

Real files: two short clips made with ffmpeg inside the project's approved folder; the decision record names
both files' sha256 (hashed by the route, never trusted from the caller). The store is append-only JSON Lines
per project: earlier lines are byte-identical after every later write. Blind comparisons shuffle the slots.
"""
from __future__ import annotations

import asyncio
import hashlib
import importlib.util
import json
import subprocess
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root

FFMPEG = ffmpeg_path()
pytestmark = pytest.mark.skipif(not FFMPEG.is_file(), reason="ffmpeg is required")


def _tools():
    spec = importlib.util.spec_from_file_location("test_review_agent_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    api = load_repository_plugin_api()
    root = tmp_path_factory.mktemp("review")
    media = root / "approved"
    media.mkdir()
    clips = {}
    for name, colour in (("take-a", "red"), ("take-b", "blue")):
        clips[name] = media / f"{name}.mp4"
        subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={colour}:s=64x36:r=24:d=1",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clips[name])], check=True)
    store = api.studio_core.RecentProjectStore(hermes_home=root / "home")
    directory = root / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Review project", approved_roots=[str(media)])
    project_id = created["project"]["project_id"]
    patches = [
        mock.patch.object(api, "_recent_project_store_factory", return_value=store),
        mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
        mock.patch.dict("os.environ", {"LOCALAPPDATA": str(root / "la")}),
    ]
    for patch in patches:
        patch.start()
    yield {"api": api, "tools": _tools(), "root": root, "clips": clips, "project_id": project_id, "media": media}
    for patch in patches:
        patch.stop()


def _call(env, name, body):
    out = json.loads(asyncio.run(env["tools"].handlers_for(env["api"])[name](body)))
    return out


def _start(env, blind=False, by="artist", shot="shot-3"):
    takes = [{"id": "take_a", "label": "Take 1", "path": str(env["clips"]["take-a"])}, {"id": "take_b", "label": "Take 2", "path": str(env["clips"]["take-b"])}]
    out = _call(env, "continuo_review_start", {"project_ref": {"project_id": env["project_id"]}, "shot": shot, "takes": takes, "blind": blind, "by": by})
    assert out["ok"] is True, out
    return out["data"]["comparison"]


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_review_tools_are_declared_with_their_routes(env):
    rows = {name: (method, path) for name, method, path, _d in env["tools"].ROUTE_TOOLS}
    assert rows["continuo_review_start"] == ("POST", "/projects/review/start")
    assert rows["continuo_review_read"] == ("POST", "/projects/review/read")
    assert rows["continuo_review_note"] == ("POST", "/projects/review/note")
    assert rows["continuo_review_decide"] == ("POST", "/projects/review/decide")
    schemas = env["tools"].schemas_for(env["api"])
    assert set(schemas["continuo_review_decide"]["parameters"]["properties"]["chosen"]["enum"]) == {"a", "b"}
    assert set(schemas["continuo_review_start"]["parameters"]["properties"]["by"]["enum"]) == {"artist", "hermes"}


def test_decision_record_names_both_files_notes_and_who(env):
    cmp_ = _start(env, by="hermes")
    assert cmp_["blind"] is False and cmp_["a"]["id"] == "take_a" and cmp_["b"]["id"] == "take_b"
    assert cmp_["a"]["sha256"] == _sha(env["clips"]["take-a"]) and cmp_["b"]["sha256"] == _sha(env["clips"]["take-b"])
    assert str(env["media"]) not in json.dumps(cmp_)
    ref = {"project_id": env["project_id"]}
    note = _call(env, "continuo_review_note", {"project_ref": ref, "comparison_id": cmp_["comparison_id"], "frame": 12, "text": "Hand pops  at the cut", "by": "hermes"})
    assert note["ok"] and note["data"]["note"]["frame"] == 12 and note["data"]["note"]["text"] == "Hand pops at the cut"
    out = _call(env, "continuo_review_decide", {"project_ref": ref, "comparison_id": cmp_["comparison_id"], "chosen": "b"})
    assert out["ok"], out
    d = out["data"]["decision"]
    assert d["take_ids"] == ["take_a", "take_b"] and d["sha256"] == [_sha(env["clips"]["take-a"]), _sha(env["clips"]["take-b"])]
    assert d["chosen"] == "take_b" and d["chosen_sha256"] == _sha(env["clips"]["take-b"]) and d["blind"] is False
    # w34-sec item 3 (scan finding 18): a decision made through the agent tool is Hermes' (it was "artist", the default).
    assert d["notes"] == [{"frame": 12, "text": "Hand pops at the cut", "by": "hermes"}] and d["by"] == "hermes" and d["at"] > 0
    again = _call(env, "continuo_review_decide", {"project_ref": ref, "comparison_id": cmp_["comparison_id"], "chosen": "a"})
    assert again["ok"] is False and again["data"]["error"]["code"] == "already_decided"
    read = _call(env, "continuo_review_read", {"project_ref": ref, "shot": "shot-3"})["data"]
    assert read["decisions"][0]["comparison_id"] == cmp_["comparison_id"]
    assert cmp_["comparison_id"] not in read["open"]


def test_store_is_append_only(env):
    path = Path(env["root"]) / "la"
    files = list(path.rglob(f"{env['project_id']}.jsonl"))
    assert len(files) == 1
    before = files[0].read_bytes()
    cmp_ = _start(env)
    _call(env, "continuo_review_note", {"project_ref": {"project_id": env["project_id"]}, "comparison_id": cmp_["comparison_id"], "frame": 3, "text": "x"})
    after = files[0].read_bytes()
    assert after.startswith(before) and len(after.splitlines()) == len(before.splitlines()) + 2
    assert all(json.loads(line)["schema"] == "studio.take-review/1" for line in after.splitlines())


def test_blind_shuffles_slots_and_records_blind(env):
    orders = set()
    for _ in range(24):
        cmp_ = _start(env, blind=True, shot="shot-blind")
        assert cmp_["blind"] is True and cmp_["picked"] == ["take_a", "take_b"]
        orders.add((cmp_["a"]["id"], cmp_["b"]["id"]))
    assert orders == {("take_a", "take_b"), ("take_b", "take_a")}  # 2**-23 chance of a false red
    decided = _call(env, "continuo_review_decide", {"project_ref": {"project_id": env["project_id"]}, "comparison_id": cmp_["comparison_id"], "chosen": "a"})["data"]["decision"]
    assert decided["blind"] is True and decided["chosen"] == cmp_["a"]["id"]


def test_refusals_are_finite(env, tmp_path):
    ref = {"project_id": env["project_id"]}
    outside = tmp_path / "elsewhere.mp4"
    outside.write_bytes(b"x")
    out = _call(env, "continuo_review_start", {"project_ref": ref, "takes": [{"id": "a", "path": str(outside)}, {"id": "b", "path": str(env["clips"]["take-b"])}]})
    assert out["ok"] is False and out["data"]["error"]["code"] == "take_outside_roots"
    same = _call(env, "continuo_review_start", {"project_ref": ref, "takes": [{"id": "a", "path": str(env["clips"]["take-a"])}, {"id": "a", "path": str(env["clips"]["take-a"])}]})
    assert same["data"]["error"]["code"] == "same_take"
    unknown = _call(env, "continuo_review_start", {"project_ref": ref, "takes": [{"id": "studio:00000000-0000-4000-8000-000000000000"}, {"id": "b", "path": str(env["clips"]["take-b"])}]})
    assert unknown["ok"] is False and unknown["data"]["error"]["code"] in {"take_unknown", "take_unreadable"}
    missing = _call(env, "continuo_review_note", {"project_ref": ref, "comparison_id": "cmp_" + "0" * 32, "frame": 1, "text": "x"})
    assert missing["data"]["error"]["code"] == "comparison_unknown"
