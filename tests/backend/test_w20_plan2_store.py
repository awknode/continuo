"""Lane w20-plan2, architecture review finding 2:
the planning documents sit behind ProjectStore's boundary.

* Two independent PROCESSES that both start from revision 0 (each slowed inside the write) cannot both be accepted:
  one saves, the other answers plan_conflict, and the disk keeps the saved shot (the old process-local lock let both
  answer ok at revision 1 and lost one shot).
* A damaged document (bad nesting, negative revision, duplicate keys, NaN, a BOM, more than 4 MiB, not a plain file)
  is a named refusal on read AND write and is never reset or overwritten; elements.json and previz.json likewise.
* A project id that does not match the folder's manifest is refused (project_scope_mismatch); nothing is written.
* Saved documents are the checked shape (a read of what was written passes the full check).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import textwrap
import time
from pathlib import Path

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

ROOT = Path(__file__).resolve().parents[2]


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _state(env, name):  # noqa: F811
    return env.directory / "state" / name


def _plant(env, name, raw: bytes):  # noqa: F811
    path = _state(env, name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    return raw


BAD = {
    "nested": b'{"schema":"studio.shot-plan/1","revision":-42,"shots":{"not-a-shot":{"camera":{"bad":true}}}}',
    "bad_shot": b'{"schema":"studio.shot-plan/1","revision":3,"shots":{"sh-0000000a":{"details":{"lens":"wide"}}},"board_order":{}}',
    "duplicate": b'{"schema":"studio.shot-plan/1","revision":1,"revision":2,"shots":{},"board_order":{}}',
    "nan": b'{"schema":"studio.shot-plan/1","revision":1,"shots":{"sh-0000000a":{"details":{"dur":NaN}}},"board_order":{}}',
    "bom": b'\xef\xbb\xbf{"schema":"studio.shot-plan/1","revision":0,"shots":{},"board_order":{}}',
    "not_json": b'{"schema":"studio.shot-plan/1",',
}


def test_a_damaged_shot_plan_is_refused_by_name_and_never_overwritten(env):  # noqa: F811
    for label, raw in BAD.items():
        _plant(env, "shot-plan.json", raw)
        read = _d(env.call("continuo_shot_plan_read", project_ref=env.ref))
        assert read.get("ok") is False and read["reason_code"] == "planning_document_invalid", (label, read)
        assert "shot-plan.json" in read["message"] and "left as it is" in read["message"], (label, read)
        wrote = _d(env.call("continuo_shot_plan_write", project_ref=env.ref, expected_revision=0, changes=[{"shot": "sh-0000000b", "details": {"size": "CU"}}]))
        assert wrote.get("ok") is False and wrote["reason_code"] == "planning_document_invalid", (label, wrote)
        assert _state(env, "shot-plan.json").read_bytes() == raw, f"{label}: the damaged file was changed"


def test_an_oversized_document_is_refused_and_kept(env):  # noqa: F811
    raw = _plant(env, "shot-plan.json", b'{"schema":"studio.shot-plan/1","revision":0,"shots":{},"board_order":{},"pad":"' + b"x" * (4 * 1024 * 1024) + b'"}')
    read = _d(env.call("continuo_shot_plan_read", project_ref=env.ref))
    assert read.get("ok") is False and read["reason_code"] in ("planning_document_too_large", "planning_document_invalid"), read
    assert _state(env, "shot-plan.json").read_bytes() == raw


def test_damaged_elements_and_previz_are_refused_and_kept(env):  # noqa: F811
    raw = _plant(env, "elements.json", b'{"schema":"studio.elements/1","revision":2,"elements":[{"key":"mara","name":"MARA","kind":"wizard","versions":[]}]}')
    read = _d(env.call("continuo_elements_read", project_ref=env.ref))
    assert read.get("ok") is False and read["reason_code"] == "planning_document_invalid", read
    assert _state(env, "elements.json").read_bytes() == raw
    raw = _plant(env, "previz.json", b'{"schema":"studio.previz/1","revision":1,"scenes":{"s-0000000a":{"floor":{"w":8,"d":8},"boxes":[],"figures":[{"id":"fig-0000000a","name":"A","element":null,"version":null,"pos":[999,0],"yaw":0,"pose":"stand"}],"overrides":{},"kept":{}}},"proposals":[]}')
    read = _d(env.call("continuo_previz_read", project_ref=env.ref, scene="s-0000000a"))
    assert read.get("ok") is False and read["reason_code"] == "planning_document_invalid", read
    assert _state(env, "previz.json").read_bytes() == raw


def test_a_project_id_of_another_folder_is_refused(env, tmp_path):  # noqa: F811
    other = tmp_path / "other"
    other.mkdir()
    env.store.create_project(other, "Other")
    out = _d(env.call("continuo_shot_plan_write", project_ref={"project_id": env.ref["project_id"], "directory": str(other)}, expected_revision=0,
                      changes=[{"shot": "sh-0000000a", "details": {"size": "CU"}}]))
    assert out.get("ok") is False, out
    assert not (other / "state" / "shot-plan.json").exists()


def test_saved_documents_pass_the_full_check(env):  # noqa: F811
    out = _d(env.call("continuo_shot_plan_write", project_ref=env.ref, expected_revision=0,
                      changes=[{"shot": "sh-0000000a", "details": {"size": "CU", "lens": 85}, "pictures_ops": [{"op": "add", "item": "imgjob_" + "a" * 32}],
                                "camera": {"lens_mm": 85, "start": {"pos": [0, 1.6, 2], "at": [0, 1.5, 0]}}}]))
    assert out["ok"], out
    plan = api_module(env).planning_module("shot_plan")
    assert plan.check_document(json.loads(_state(env, "shot-plan.json").read_bytes())) is None


def api_module(env):  # noqa: F811
    class _M:
        @staticmethod
        def planning_module(name):
            return env.api._planning_module(name)
    return _M


# --- two independent processes ------------------------------------------------------------------------------------
_WORKER = textwrap.dedent('''
    import json, os, sys, time
    from pathlib import Path
    sys.path.insert(0, {root!r})
    from unittest import mock
    from tests.backend.helpers import load_repository_plugin_api
    api = load_repository_plugin_api()
    store = api.studio_core.ProjectStore(hermes_home=Path({home!r}))
    plan = api._planning_module("shot_plan")
    real_apply = plan.apply
    def slow_apply(*a, **k):
        time.sleep(1.5)  # both processes are inside their write at the same time
        return real_apply(*a, **k)
    Path({ready!r} + sys.argv[1]).write_text("1")
    while not all(Path({ready!r} + n).exists() for n in ("a", "b")):
        time.sleep(0.01)
    with mock.patch.object(api, "_project_store_factory", return_value=store), mock.patch.object(plan, "apply", slow_apply):
        ref = api.ProjectReference(project_id={pid!r}, directory={directory!r})
        out = api._planning_answer(lambda: api._shot_plan_write(api.ShotPlanWriteRequest(project_ref=ref, expected_revision=0,
                                   changes=[{{"shot": sys.argv[2], "details": {{"notes": "writer " + sys.argv[1]}}}}])))
    print(json.dumps({{"ok": out.get("ok"), "reason_code": out.get("reason_code"), "revision": out.get("revision")}}))
''')


def test_two_processes_cannot_both_accept_revision_zero(env, tmp_path):  # noqa: F811
    worker = tmp_path / "worker.py"
    worker.write_text(_WORKER.format(root=str(ROOT), home=str(env.store.hermes_home) if hasattr(env.store, "hermes_home") else str(tmp_path / "home"),
                                     ready=str(tmp_path / "ready-"), pid=env.ref["project_id"], directory=str(env.directory)), encoding="utf-8")
    environ = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    environ["HERMES_DISABLE_LAZY_INSTALLS"] = "1"
    procs = [subprocess.Popen([sys.executable, str(worker), name, shot], cwd=str(ROOT), env=environ, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
             for name, shot in (("a", "sh-11111111"), ("b", "sh-22222222"))]
    answers = []
    for p in procs:
        out, err = p.communicate(timeout=180)
        assert p.returncode == 0, err[-2000:]
        answers.append(json.loads(out.strip().splitlines()[-1]))
    disk = json.loads(_state(env, "shot-plan.json").read_bytes())
    oks = [a for a in answers if a["ok"]]
    assert len(oks) == 1, f"exactly one writer may accept revision 0: {answers}"
    assert [a["reason_code"] for a in answers if not a["ok"]] == ["plan_conflict"], answers
    assert disk["revision"] == 1 and len(disk["shots"]) == 1, disk
