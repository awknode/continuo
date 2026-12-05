"""Lane p13b-aud item 4 (PRJ-001, Audio part): Stems added to Media land in the project's output folder after the artist changed it.

Reference: Project charter decision 2 and its write-sites line (generated results go to the project's output folder;
the default is <project>/output). The default is pinned by test_audio_stems.py::test_four_stems_through_the_agent_tools_measure_and_are_reused; this test sets the output folder by hand
(PUT /projects/settings/output -> projects_settings_output, a second folder inside the approved one) and then runs the
Audio write through the agent tools with the fake engine. On 9d818dfa the write sites already call
_project_output_dir (routes/audio/stems_1.py:239): the test is the evidence that it holds.
"""
from __future__ import annotations

import asyncio
from pathlib import Path

from tests.backend.test_audio_stems import api, env  # noqa: F401 - the module's fixtures (fake engine, project, ffmpeg)


def _set_output(env, folder: Path) -> None:  # noqa: F811
    api_ = env.api if hasattr(env, "api") else None
    assert api_ is not None
    done = asyncio.run(api_.projects_settings_output(api_.ProjectOutputWriteRequest(project_ref=api_.ProjectReference(project_id=env.ref["project_id"]), output_folder=str(folder))))
    assert done["ok"] is True and Path(done["output_folder"]) == folder, done


def test_stems_land_in_the_changed_output_folder(env, api):  # noqa: F811
    env.api = api
    renders = env.folder / "renders"
    renders.mkdir()
    _set_output(env, renders)
    roots = [str(env.folder)]
    started = env.call("continuo_audio_stems_start", path=str(env.song), approved_roots=roots, project_ref=env.ref, split="four")["data"]
    assert env.wait(started["job_id"])["status"] == "done"
    added = env.call("continuo_audio_stems_to_media", path=str(env.song), approved_roots=roots, split="four", project_ref=env.ref)["data"]
    names = sorted(p.name.split(" · ")[1] for p in (renders / "Stems" / "song").iterdir())
    assert names == ["Bass.flac", "Drums.flac", "Other.flac", "Vocals.flac"], names
    assert len(added["added"]) == 4
    # Nothing went to the default folder.
    assert not (env.folder.parent / "project" / "output" / "Stems").exists()
