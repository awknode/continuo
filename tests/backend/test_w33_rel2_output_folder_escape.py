"""w33-rel2 item 0 (BCK-226, independent review S1): a project's output_folder text is never a filesystem grant.

A project folder can come from anywhere (a download, a colleague's drive). Its project.json names the output folder
as text. Before this fix that text became a write destination and an approved root as it stood: ``../x``, an
absolute folder elsewhere on this computer, or a junction inside the project pointing out of it. Now the output folder
is used only when it lies inside the project folder (links resolved), inside one of the project's approved folders,
or when the artist chose it on this computer in Project settings (a machine-local record, never in the project).
Otherwise every write there is refused with a plain reason that names the setting, and it is no approved root.
Reference: Resolve / Premiere open a foreign project with its render locations offline until re-linked here.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture
from tests.backend.test_p5d_frm_output import _project_dir, _ref, _state

REASON_WORDS = "Project settings"


def _set_manifest_output(env, value):  # noqa: F811
    path = _project_dir(env) / "project.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["output_folder"] = value
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def _outside(env):  # noqa: F811
    # A folder next to the project, outside it and outside its approved folders (tmp/unapproved).
    folder = env["approved"].parent / "unapproved"
    folder.mkdir(exist_ok=True)
    return folder


def _junction(env):  # noqa: F811
    import _winapi
    target = _outside(env)
    link = _project_dir(env) / "renders-link"
    _winapi.CreateJunction(str(target), str(link))
    return link


def _forms(env):  # noqa: F811
    return {
        "relative ../": lambda: "../unapproved",
        "absolute": lambda: str(_outside(env)),
        "junction": lambda: (_junction(env), "renders-link")[1],
    }


@pytest.fixture(params=["relative ../", "absolute", "junction"])
def escaped(request, env):  # noqa: F811
    if request.param == "junction" and os.name != "nt":
        pytest.skip("junctions are Windows only")
    _set_manifest_output(env, _forms(env)[request.param]())
    yield env
    link = _project_dir(env) / "renders-link"
    if link.exists() or os.path.lexists(link):
        os.rmdir(link)


def _nothing_outside(env):  # noqa: F811
    return sorted(p.name for p in _outside(env).iterdir())


def test_the_escaped_output_folder_is_no_approved_root(escaped):
    env = escaped
    api = env["api"]
    roots = [os.path.normcase(os.path.realpath(r)) for r in api._manifest_roots_of(_ref(api, env["project"]))]
    assert os.path.normcase(os.path.realpath(_outside(env))) not in roots, roots
    read = _state(api, env["project"])
    listed = [os.path.normcase(os.path.realpath(r)) for r in read.get("approved_roots") or []]
    assert os.path.normcase(os.path.realpath(_outside(env))) not in listed, listed


def test_a_kept_picture_is_never_written_outside_the_project(escaped):
    env = escaped
    api = env["api"]
    scope = "film_owner:" + env["project"]["project_id"]
    with pytest.raises(api.studio_core.ProjectError) as caught:
        api._image_keep_to_output(scope, "job-w33-1", b"\x89PNG not really")
    assert REASON_WORDS in str(caught.value), str(caught.value)
    assert _nothing_outside(env) == []


def test_a_video_submit_without_save_to_is_refused_with_the_setting_named(escaped):
    env = escaped
    api = env["api"]
    request = api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id="w33-rel2-bck226", args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=[str(env["approved"])], project_id=env["project"]["project_id"], project_ref=_ref(api, env["project"]))
    with pytest.raises(api.studio_core.ProjectError):
        api._v4_destination(request)
    answer = api._v4_exception(_caught(lambda: api._v4_destination(request)), prefix="Generation submission failed")
    assert answer["reason_code"] == "output_folder_not_approved", answer
    assert REASON_WORDS in answer["error"], answer
    assert _nothing_outside(env) == []


def _caught(fn):
    try:
        fn()
    except BaseException as exc:  # noqa: BLE001
        return exc
    raise AssertionError("no refusal")


def test_a_deliver_export_to_the_default_place_is_refused_with_the_setting_named(escaped):
    env = escaped
    api = env["api"]
    answer = asyncio.run(api.projects_timeline_export(api.TimelineExportRequest(
        schema="studio.timeline-export-request/1", project_ref=_ref(api, env["project"]), kind="edl",
        document={"schema": "studio.timeline/1", "timelines": []})))
    error = answer.get("error") or {}
    assert error.get("code") == "output_folder_not_approved", answer
    assert REASON_WORDS in error.get("message", ""), answer
    assert _nothing_outside(env) == []


def test_the_state_read_still_answers_and_names_the_refusal(escaped):
    env = escaped
    api = env["api"]
    read = _state(api, env["project"])
    assert "state" in read
    assert read.get("output_folder_default") is False
    assert REASON_WORDS in (read.get("output_folder_reason") or ""), read


# --- guards: what stays allowed -------------------------------------------------------------------------------


def test_an_outside_folder_the_artist_chose_on_this_computer_is_used(env):  # noqa: F811
    api = env["api"]
    out = _outside(env)
    done = asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(out))))
    assert done["ok"] is True, done
    name = api._image_keep_to_output("film_owner:" + env["project"]["project_id"], "job-w33-2", b"png bytes")
    assert (out / name).is_file()


def test_the_artists_choice_is_not_carried_by_the_project_file(env, tmp_path):  # noqa: F811
    """The consent lives on this computer, not in project.json: a second project naming the same folder is refused."""
    api = env["api"]
    out = _outside(env)
    asyncio.run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=_ref(api, env["project"]), output_folder=str(out))))
    other_dir = tmp_path / "other"
    other_dir.mkdir()
    other = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(other_dir), name="Stranger")))["project"]
    path = other_dir / "project.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["output_folder"] = str(out)
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    before = _nothing_outside(env)
    with pytest.raises(api.studio_core.ProjectError):
        api._image_keep_to_output("film_owner:" + other["project_id"], "job-w33-3", b"png")
    assert _nothing_outside(env) == before


def test_an_outside_folder_inside_an_approved_folder_is_used(env):  # noqa: F811
    api = env["api"]
    inside_approved = env["approved"] / "renders"
    inside_approved.mkdir()
    _set_manifest_output(env, str(inside_approved))
    name = api._image_keep_to_output("film_owner:" + env["project"]["project_id"], "job-w33-4", b"png")
    assert (inside_approved / name).is_file()


def test_a_relative_folder_inside_the_project_is_used(env):  # noqa: F811
    api = env["api"]
    (_project_dir(env) / "renders-in").mkdir()
    _set_manifest_output(env, "renders-in")
    name = api._image_keep_to_output("film_owner:" + env["project"]["project_id"], "job-w33-5", b"png")
    assert (_project_dir(env) / "renders-in" / name).is_file()
