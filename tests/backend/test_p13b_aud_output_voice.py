"""Lane p13b-aud item 4 (PRJ-001, Audio part): Voice takes land in the project's output folder after the artist changed it.

Reference: Project charter decision 2 and its write-sites line (generated results go to the project's output folder;
the default is <project>/output). The default is pinned by test_voice_routes.py::test_speak_one_line_three_times_publishes_three_sound_takes_in_media; this test sets the output folder by hand
(PUT /projects/settings/output -> projects_settings_output, a second folder inside the approved one) and then runs the
Audio write through the agent tools with the fake engine. On 9d818dfa the write sites already call
_project_output_dir (routes/voice/voice_1.py:344): the test is the evidence that it holds.
"""
from __future__ import annotations

import asyncio
from pathlib import Path

from tests.backend.test_voice_routes import api, env  # noqa: F401 - the module's fixtures (fake engine, project, ffmpeg)


def _set_output(env, folder: Path) -> None:  # noqa: F811
    api_ = env.api if hasattr(env, "api") else None
    assert api_ is not None
    done = asyncio.run(api_.projects_settings_output(api_.ProjectOutputWriteRequest(project_ref=api_.ProjectReference(project_id=env.ref["project_id"]), output_folder=str(folder))))
    assert done["ok"] is True and Path(done["output_folder"]) == folder, done

from tests.backend.test_voice_routes import _cast


def test_a_voice_take_lands_in_the_changed_output_folder(env):  # noqa: F811
    renders = env.folder / "renders"
    renders.mkdir()
    _set_output(env, renders)
    line, _fisher = _cast(env)
    out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1, values={"seed": 30, "temperature": 0.9})
    assert out["ok"], out
    env.settle()
    listed = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
    assert [t["state"] for t in listed] == ["ready"]
    published = Path(env.jobs.get_job(listed[0]["studio_job_id"]).published_path)
    assert published.suffix == ".flac" and published.is_relative_to(renders / "Voice"), published
    assert not (env.tmp / "project" / "output" / "Voice").exists()
