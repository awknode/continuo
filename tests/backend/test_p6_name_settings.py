"""Lane p6-name items 3 + 4 (PRJ-002/014, Project decisions 9 + 10): the template and the name, by hand and by Hermes.

- PUT /projects/settings/naming sets the template; continuo_project_naming_write is the same route for Hermes; a
  template without {take}/{date} is refused name_template_not_unique; null resets; /projects/state answers
  name_template, name_template_default and name_example (the next real name).
- POST /projects/rename changes the display name (manifest + recent list), never the folder; continuo_project_rename
  is the same route for Hermes; an empty name is refused name_invalid.
"""
from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

from tests.backend.test_p5_prj_media_roots import _api, _tools, env  # noqa: F401 - shared fixture


def _ref(api, env):  # noqa: F811
    return api.ProjectReference(project_id=env["project"]["project_id"])


def _hermes(api, name, args):
    return json.loads(asyncio.run(_tools().handlers_for(api)[name](args)))


def _state(api, env):  # noqa: F811
    return asyncio.run(api.projects_state(api.ProjectStateReadRequest(project_ref=_ref(api, env))))


def test_the_template_is_set_by_hand_and_by_hermes_and_refused_when_not_unique(env):  # noqa: F811
    api = env["api"]
    read = _state(api, env)
    assert read["name_template"] == "{project}_{page}_{scene}_{take}_{date}" and read["name_template_default"] is True
    assert re.fullmatch(r"ProjectA_image_free_1_\d{8}-\d{6}\.png", read["name_example"]), read["name_example"]
    out = asyncio.run(api.projects_settings_naming(api.ProjectNamingWriteRequest(project_ref=_ref(api, env), template="{project}-{page}-{take}")))
    assert out["ok"] is True and out["name_template"] == "{project}-{page}-{take}" and out["name_example"] == "ProjectA-image-1.png"
    refused = asyncio.run(api.projects_settings_naming(api.ProjectNamingWriteRequest(project_ref=_ref(api, env), template="{project}_{page}")))
    assert refused["ok"] is False and refused["reason_code"] == "name_template_not_unique"
    by_hermes = _hermes(api, "continuo_project_naming_write", {"project_ref": {"project_id": env["project"]["project_id"]}, "template": "{take}_{project}"})
    assert by_hermes["ok"] is True and by_hermes["data"]["name_example"] == "1_ProjectA.png", by_hermes
    hermes_refused = _hermes(api, "continuo_project_naming_write", {"project_ref": {"project_id": env["project"]["project_id"]}, "template": "{scene}"})
    assert hermes_refused["data"]["reason_code"] == "name_template_not_unique", hermes_refused
    state = _hermes(api, "continuo_project_state", {"project_ref": {"project_id": env["project"]["project_id"]}})
    assert state["data"]["name_template"] == "{take}_{project}" and state["data"]["name_template_default"] is False
    reset = asyncio.run(api.projects_settings_naming(api.ProjectNamingWriteRequest(project_ref=_ref(api, env), template=None)))
    assert reset["name_template_default"] is True


def test_rename_changes_the_display_name_never_the_folder_by_hand_and_by_hermes(env):  # noqa: F811
    api = env["api"]
    folder = env["approved"].parent / "project"
    before = sorted(p.name for p in folder.parent.iterdir())
    out = asyncio.run(api.projects_rename(api.ProjectRenameRequest(project_ref=_ref(api, env), name="Harbour film")))
    assert out["ok"] is True and out["name"] == "Harbour film" and out["folder_renamed"] is False
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["name"] == "Harbour film"
    assert sorted(p.name for p in folder.parent.iterdir()) == before
    recent = asyncio.run(api.projects_recent())
    names = {p["project_id"]: p["name"] for p in recent["projects"]}
    assert names[env["project"]["project_id"]] == "Harbour film", recent
    by_hermes = _hermes(api, "continuo_project_rename", {"project_ref": {"project_id": env["project"]["project_id"]}, "name": "Die Bootsverleiherin"})
    assert by_hermes["ok"] is True and by_hermes["data"]["name"] == "Die Bootsverleiherin", by_hermes
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["name"] == "Die Bootsverleiherin"
    empty = asyncio.run(api.projects_rename(api.ProjectRenameRequest(project_ref=_ref(api, env), name="   ")))
    assert empty["ok"] is False and empty["reason_code"] == "name_invalid"
    # The rule uses the new name.
    assert _state(api, env)["name_example"].startswith("Die-Bootsverleiherin_image_free_")
