"""Lane p5d-frm item 2 (from p5c-frm; PRJ-001, VID-057/061; Project charter decisions 1, 2, 4 and the write-sites line).

- A new project's output folder is <project folder>/output (created by the backend on first write).
- A legacy project whose Shoot state names an outputFolder keeps that folder (project "test": wan_tests2).
- The output folder is always one of the project's approved roots for its requests.
- A project Video submit without save_to lands in the output folder with a generated name.
- Audio stems and voice files go under the output folder (Stems/<song>/, Voice/), not "the first approved folder".
- Only the artist's hand changes it (PUT /projects/settings/output); Hermes is refused like a folder approval.
- p5d-frm: imported voice references stay where imports go (first approved folder; without one <project>/media), never
  the output folder; Hermes reads output_folder / output_folder_default through continuo_project_state and cannot
  change the legacy Video outputFolder through continuo_project_state_write; Media lists the output folder's files.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture
from tests.backend.helpers import repository_root


def _ref(api, project):
    return api.ProjectReference(project_id=project["project_id"])


def _state(api, project):
    return asyncio.run(api.projects_state(api.ProjectStateReadRequest(project_ref=_ref(api, project))))


def _project_dir(env):  # noqa: F811
    return env["approved"].parent / "project"


def test_a_new_project_reads_its_output_folder_as_project_output(env):  # noqa: F811
    api = env["api"]
    read = _state(api, env["project"])
    assert Path(read["output_folder"]) == _project_dir(env) / "output"
    assert read["output_folder_default"] is True


def test_a_legacy_state_output_folder_becomes_the_project_output_folder(env):  # noqa: F811
    api = env["api"]
    legacy = env["approved"] / "wan_tests2"  # the shape of project "test": C:\Users\artist\Videos\...\wan_tests2
    legacy.mkdir()
    read = _state(api, env["project"])
    state = dict(read["state"], outputFolder=str(legacy))
    asyncio.run(api.projects_state_write(api.ProjectStateWriteRequest(
        project_ref=_ref(api, env["project"]), expected_revision=read["revision"], state=state)))
    again = _state(api, env["project"])
    assert Path(again["output_folder"]) == legacy
    assert again["output_folder_default"] is False


def test_the_output_folder_is_an_approved_root_of_the_project(env):  # noqa: F811
    api = env["api"]
    out = _project_dir(env) / "output"
    out.mkdir()
    assert any(Path(root) == out for root in api._manifest_roots_of(_ref(api, env["project"])))
    # A request naming the output folder keeps it, for the artist and for Hermes (no folder_not_approved).
    assert [Path(r) for r in api._request_roots([str(out)], _ref(api, env["project"]))] == [out]
    token = api._FILM_CALLER.set("hermes")
    try:
        assert [Path(r) for r in api._request_roots([str(out)], _ref(api, env["project"]))] == [out]
    finally:
        api._FILM_CALLER.reset(token)


def test_a_project_submit_without_save_to_lands_in_the_output_folder(env):  # noqa: F811
    api = env["api"]
    request = api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id="p5c-frm-out-1", args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=[str(env["approved"])], project_id=env["project"]["project_id"], project_ref=_ref(api, env["project"]))
    directory, basename, project_id = api._v4_destination(request)
    assert Path(directory) == _project_dir(env) / "output"
    assert Path(directory).is_dir()
    assert basename.endswith(".mp4") and basename.startswith("ProjectA_video_")
    assert project_id == env["project"]["project_id"]


def test_stems_and_voice_write_under_the_output_folder(env):  # noqa: F811
    api = env["api"]
    out = Path(api._project_output_dir(str(_project_dir(env)), env["project"]["project_id"]))
    assert out == _project_dir(env) / "output"
    assert Path(api._voice_home([str(env["approved"])], out)) == out / "Voice"
    dashboard = repository_root() / "backend" / "film-suite" / "dashboard" / "routes"
    for unit in ("audio/stems_1.py", "projects/chain_1.py"):
        text = (dashboard / unit).read_text(encoding="utf-8")
        assert "roots[0]" not in text, unit  # never "the first approved folder" again
        assert "_project_output_dir(" in text, unit
    # Voice (p5d-frm): the generated take's folder is the output folder; only imports keep the first approved folder.
    voice = (dashboard / "voice" / "voice_1.py").read_text(encoding="utf-8")
    plan = voice[voice.index("def _voice_plan("):voice.index("def _voice_run_one(")]
    run = voice[voice.index("def _voice_run_one("):voice.index("def _voice_run_one(") + 900]
    assert "output = _project_output_dir(_directory, project_id, create=True)" in plan and '"output": str(output)' in plan
    assert '_voice_home(plan["roots"], plan.get("output"))' in run
    assert voice.count("roots[0]") == 1 and "return Path(roots[0]) / \"Voice\"" in voice


def test_the_artist_changes_and_resets_it_hermes_is_refused(env):  # noqa: F811
    api = env["api"]
    other = env["approved"] / "renders"
    other.mkdir()
    body = api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(other))
    token = api._FILM_CALLER.set("hermes")
    try:
        refused = asyncio.run(api.projects_settings_output(body))
    finally:
        api._FILM_CALLER.reset(token)
    assert refused["ok"] is False and refused["reason_code"] == "folder_not_approved"
    assert Path(_state(api, env["project"])["output_folder"]) == _project_dir(env) / "output"
    done = asyncio.run(api.projects_settings_output(body))
    assert done["ok"] is True and Path(done["output_folder"]) == other
    assert Path(_state(api, env["project"])["output_folder"]) == other
    # Inside the project folder it is stored relative, so a moved folder keeps it.
    inside = _project_dir(env) / "renders-in"
    inside.mkdir()
    asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(inside))))
    manifest = json.loads((_project_dir(env) / "project.json").read_text(encoding="utf-8"))
    assert manifest["output_folder"] == "renders-in"
    reset = asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=None)))
    assert reset["ok"] is True and Path(reset["output_folder"]) == _project_dir(env) / "output" and reset["output_folder_default"] is True


def _hermes(api, name, args):
    from tests.backend.test_p5_prj_media_roots import _tools
    return json.loads(asyncio.run(_tools().handlers_for(api)[name](args)))


def test_imported_voice_references_stay_in_the_media_folder_not_the_output_folder(env):  # noqa: F811
    api = env["api"]
    project_dir = _project_dir(env)
    # A project with an approved folder (legacy and imported): <first approved folder>/Voice.
    assert Path(api._voice_import_home(str(project_dir), [str(env["approved"])])) == env["approved"] / "Voice"
    # A new project without one: <project>/media/Voice (Project decision 1), made on first import.
    assert Path(api._voice_import_home(str(project_dir), [])) == project_dir / "media" / "Voice"
    assert (project_dir / "media").is_dir()
    out = Path(api._project_output_dir(str(project_dir), env["project"]["project_id"]))
    assert not Path(api._voice_import_home(str(project_dir), [])).is_relative_to(out)
    text = (repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "voice" / "voice_1.py").read_text(encoding="utf-8")
    body = text[text.index("def _voice_import(request"):text.index("def _voice_import(request") + 400]
    assert "_voice_import_home(directory, roots)" in body and "_project_output_dir(" not in body


def test_hermes_reads_the_output_folder_through_continuo_project_state(env):  # noqa: F811
    api = env["api"]
    answer = _hermes(api, "continuo_project_state", {"project_ref": {"project_id": env["project"]["project_id"]}})
    assert answer["ok"] is True, answer
    assert Path(answer["data"]["output_folder"]) == _project_dir(env) / "output"
    assert answer["data"]["output_folder_default"] is True


def test_hermes_cannot_change_the_legacy_output_folder_through_the_state_write(env):  # noqa: F811
    api = env["api"]
    read = _hermes(api, "continuo_project_state", {"project_ref": {"project_id": env["project"]["project_id"]}})["data"]
    elsewhere = env["approved"] / "elsewhere"
    elsewhere.mkdir()
    state = dict(read["state"], outputFolder=str(elsewhere))
    refused = _hermes(api, "continuo_project_state_write", {"project_ref": {"project_id": env["project"]["project_id"]},
                                                              "expected_revision": read["revision"], "state": state})
    assert refused["data"]["reason_code"] == "folder_not_approved", refused
    again = _hermes(api, "continuo_project_state", {"project_ref": {"project_id": env["project"]["project_id"]}})["data"]
    assert again["revision"] == read["revision"] and Path(again["output_folder"]) == _project_dir(env) / "output"
    # Any other field Hermes may write, with the output folder unchanged.
    same = dict(read["state"], prompt="harbour at dawn")
    written = _hermes(api, "continuo_project_state_write", {"project_ref": {"project_id": env["project"]["project_id"]},
                                                              "expected_revision": read["revision"], "state": same})
    assert written["ok"] is True and written["data"].get("reason_code") is None, written


def test_media_lists_the_files_of_the_output_folder(env):  # noqa: F811
    from PIL import Image
    api = env["api"]
    out = _project_dir(env) / "output"
    out.mkdir()
    Image.new("RGB", (8, 8), (200, 80, 40)).save(out / "take-still.png")
    listed = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["approved"])], "project_ref": {"project_id": env["project"]["project_id"]}})
    assert listed["ok"] is True, listed
    names = {asset["name"] for asset in listed["data"]["assets"]}
    assert {"still.png", "take-still.png"} <= names
