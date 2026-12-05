"""Lane w20-vid item 2 (VID-061): the output folder is a project setting, by default not the project folder itself,
taken into the approved folders, and Generate works with it, by hand and through Hermes.

Acceptance (register): set the project output folder to a folder outside the project (C:\\Users\\artist\\Videos\\...),
make a take -> the file goes there; Video has no folder field of its own; Hermes uses the same folder.
Reference: DaVinci Resolve Project Settings > Working Folders (one project-level folder every page writes to).
"""
from __future__ import annotations

import asyncio
from pathlib import Path

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture
from tests.backend.test_p5d_frm_output import _hermes, _project_dir, _ref, _state


def _videos(env):  # noqa: F811
    # A folder outside the project folder and outside its approved folders (the artist's Videos folder).
    out = env["approved"].parent / "Videos" / "Harbour takes"
    out.mkdir(parents=True)
    return out


def _submit(api, env, crid):  # noqa: F811
    read = _state(api, env["project"])
    return api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id=crid, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=list(read.get("approved_roots") or [str(env["approved"])]),
        project_id=env["project"]["project_id"], project_ref=_ref(api, env["project"]))


def test_the_default_output_folder_is_not_the_project_folder_itself(env):  # noqa: F811
    api = env["api"]
    read = _state(api, env["project"])
    assert Path(read["output_folder"]) != _project_dir(env)
    assert Path(read["output_folder"]).parent == _project_dir(env)


def test_the_artist_sets_an_outside_output_folder_and_it_becomes_an_approved_folder(env):  # noqa: F811
    api = env["api"]
    out = _videos(env)
    done = asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(out))))
    assert done["ok"] is True, done
    assert Path(done["output_folder"]) == out
    assert any(Path(root) == out for root in api._manifest_roots_of(_ref(api, env["project"])))
    # The page's next state read lists it among the approved folders, so its submit carries it.
    read = _state(api, env["project"])
    assert any(Path(root) == out for root in read.get("approved_roots") or []), read.get("approved_roots")


def test_a_hand_submit_without_save_to_lands_in_the_outside_output_folder(env):  # noqa: F811
    api = env["api"]
    out = _videos(env)
    asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(out))))
    directory, basename, project_id = api._v4_destination(_submit(api, env, "w20-vid-061-hand"))
    assert Path(directory) == out and basename.endswith(".mp4") and project_id == env["project"]["project_id"]


def test_hermes_reads_and_uses_the_same_output_folder(env):  # noqa: F811
    api = env["api"]
    out = _videos(env)
    asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(out))))
    answer = _hermes(api, "continuo_project_state", {"project_ref": {"project_id": env["project"]["project_id"]}})
    assert answer["ok"] is True, answer
    assert Path(answer["data"]["output_folder"]) == out, answer
    # Hermes reads the output folder among the approved folders it may name (the page reads the same answer).
    assert any(Path(root) == out for root in answer["data"]["approved_roots"]), answer["data"]["approved_roots"]
    token = api._FILM_CALLER.set("hermes")
    try:
        directory, _, _ = api._v4_destination(_submit(api, env, "w20-vid-061-hermes"))
    finally:
        api._FILM_CALLER.reset(token)
    assert Path(directory) == out
