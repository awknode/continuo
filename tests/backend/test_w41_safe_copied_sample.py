"""Lane w41-safe item 3 (PRJ-064): a copied Sample film folder opens as its own project.

Reference: Resolve / Final Cut name a duplicated project after its copy (w25-cutfix PRJ-063). On the base a folder
copied in the file manager carried its original's project.json: opening it reused the original's id, the Recent
list kept ONE row (the original's entry now pointed at the copy) and both folders wrote under one identity.
Now the copy gets its own id and its folder's name, Recent shows both, and the original keeps its id and files.
A MOVED project (the old place gone) keeps its id as before.
"""
from __future__ import annotations

import asyncio
import hashlib
import shutil

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared fixture (scratch home, ffmpeg)


def _hashes(folder):
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*")) if p.is_file()}


def test_a_copied_sample_opens_as_its_own_project(env):  # noqa: F811
    api, call, tmp = env
    made = call("continuo_project_sample", parent=str(tmp / "P"))
    assert made["ok"], made
    original_id = made["data"]["project"]["project_id"]
    original = tmp / "P" / "Sample film"
    copy = tmp / "P" / "Sample film copy"
    shutil.copytree(original, copy)
    before = _hashes(original)

    opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(copy))))
    copy_id = opened["project"]["project_id"]
    assert copy_id != original_id, opened  # base: the copy reused the original's id
    assert opened["project"]["name"] == "Sample film copy"

    rows = asyncio.run(api.projects_recent())["projects"]
    ids = sorted(r["project_id"] for r in rows)
    assert ids == sorted([original_id, copy_id]), rows  # base: one row
    # The original keeps its id and every file; it still opens as itself.
    assert _hashes(original) == before
    again = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(original))))
    assert again["project"]["project_id"] == original_id
    # The copy's own script and cut read under its new id (envelopes re-keyed, nothing lost).
    ref = api.ProjectReference(project_id=copy_id)
    script = asyncio.run(api.projects_script_read(api.ScriptReadRequest(project_ref=ref, view="structured")))
    assert script.get("exists") is True and len(script["state"]["order"]) >= 3, script
    ref0 = api.ProjectReference(project_id=original_id)
    script0 = asyncio.run(api.projects_script_read(api.ScriptReadRequest(project_ref=ref0, view="structured")))
    assert script0["state"]["order"] == script["state"]["order"]
    # Opening the copy again keeps its new id (it is no longer a copy of a live project).
    third = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(copy))))
    assert third["project"]["project_id"] == copy_id


def test_a_moved_project_keeps_its_id(env):  # noqa: F811
    api, call, tmp = env
    made = call("continuo_project_sample", parent=str(tmp / "P"))
    original_id = made["data"]["project"]["project_id"]
    moved = tmp / "Elsewhere" / "Sample film"
    moved.parent.mkdir()
    shutil.move(str(tmp / "P" / "Sample film"), str(moved))
    opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(moved))))
    assert opened["project"]["project_id"] == original_id, opened
