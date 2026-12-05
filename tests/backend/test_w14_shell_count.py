"""Lane w14-shell item 2 (FRM-008, MED-046): one count source. Start's Recent card shows GET /projects/recent
item_count; Media's All media counts the folder files /media/list finds for the same project. Reference: DaVinci
Resolve's Project Manager tile shows the item count its Media Pool shows. The two numbers are the same server counter:
item_count == /media/list summary.files_found, whatever the script holds and however deep the files lie."""
from __future__ import annotations

import asyncio

from PIL import Image

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _row(api, project):
    return next(p for p in asyncio.run(api.projects_recent())["projects"] if p["project_id"] == project["project_id"])


def _listed(api, project):
    ref = api.ProjectReference(project_id=project["project_id"])
    out = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[], project_ref=ref)))
    assert isinstance(out, dict) and "summary" in out, out
    return out["summary"]["files_found"]


def test_start_count_is_the_media_list_counter(env):  # noqa: F811
    api, approved = env["api"], env["approved"]
    (approved / "clips").mkdir()
    for i in range(3):
        (approved / "clips" / f"take_{i}.mp4").write_bytes(b"\x00" * 64)
    (approved / "room.mp3").write_bytes(b"ID3" + b"\x00" * 60)
    Image.new("RGB", (8, 8)).save(approved / "clips" / "frame.png")
    (approved / "notes.txt").write_text("no media")
    listed = _listed(api, env["project"])
    assert listed == 6  # still.png + 3 clips + a sound + a picture
    assert _row(api, env["project"])["item_count"] == listed


def test_scenes_do_not_change_the_start_count(env):  # noqa: F811
    api = env["api"]
    before = _row(api, env["project"])["item_count"]
    ref = api.ProjectReference(project_id=env["project"]["project_id"])
    fountain = "INT. HARBOUR - DAY\n\nGulls.\n\nEXT. PIER - NIGHT\n\nWind.\n"
    out = asyncio.run(api.projects_script_write(api.ScriptWriteRequest(project_ref=ref, expected_revision=0, fountain=fountain)))
    assert not (isinstance(out, dict) and out.get("error")), out
    assert _row(api, env["project"])["item_count"] == before == _listed(api, env["project"])
