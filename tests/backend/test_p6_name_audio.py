"""Lane p6-name item 2b (PRJ-002, Project decision 10): voice takes and stems are named by the project rule.

- A voice take's file is <Project>_audio_free_<take>_<date>.flac when its ledger row is made (the job knows it).
- Stems added to Media are "<Project>_audio_free_<take>_<date> · <stem>.flac" (one take per separation added).
"""
from __future__ import annotations

import re
from pathlib import Path
from unittest import mock

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _project_dir(env):  # noqa: F811
    return env["approved"].parent / "project"


def test_a_voice_take_is_named_by_the_project_rule_when_it_starts(env):  # noqa: F811
    api = env["api"]
    out = api._project_output_dir(str(_project_dir(env)), env["project"]["project_id"], create=True)
    plan = {"directory": str(_project_dir(env)), "project_name": "ProjectA", "project_id": env["project"]["project_id"],
            "roots": [str(env["approved"])], "output": str(out), "values": {}, "warnings": [],
            "target": {"manifest": {"id": "voice-target", "engine": "omni"}},
            "line": {"character": "ANNA", "text": "Hello there"}, "voice": {"name": "Anna"}}
    seen = []
    store = mock.Mock()
    # w45-s6: a take's owner file is written beside the ledger before its row is made, and rows no live owner holds
    # are closed first; the stand-in ledger has a folder and no such rows.
    store.path = str(env["approved"].parent / "ledger" / "jobs.sqlite3")
    store.active_rows.return_value = []
    store.create_or_get_job.side_effect = lambda *a, **k: seen.append(k["requested_basename"]) or (_ for _ in ()).throw(RuntimeError("stop"))
    with mock.patch.object(api, "_comfy_store", return_value=store):
        for n in range(2):
            api._voice_run_one({"plan": plan, "seed": 1, "client_request_id": f"voice-{n}"})
    assert re.fullmatch(r"ProjectA_audio_free_1_\d{8}-\d{6}\.flac", seen[0]), seen
    assert re.fullmatch(r"ProjectA_audio_free_2_\d{8}-\d{6}\.flac", seen[1]), seen


def test_voice_plan_carries_the_project_for_the_rule():
    from tests.backend.helpers import repository_root
    text = (repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "voice" / "voice_1.py").read_text(encoding="utf-8")
    plan = text[text.index("def _voice_plan("):text.index("def _voice_run_one(")]
    assert '"directory": _directory' in plan and '"project_name": _voice_project_name(_directory, project_id)' in plan
