"""w22-dlv item 2 (BCK-213): the Sample film without ffmpeg / ffprobe says so, and leaves nothing half-built.

Reference: Resolve and Premiere check a required component before they use it and name it with its fix; Hermes' own
/dependencies names a state. Base 042e516f: without ffmpeg the sample answered "sample_media_unavailable" (the sample's
clips "could not be read"), and a 0-clip "Sample film" stayed in Recent as available, so the Start tile vanished.
"""
from __future__ import annotations

import asyncio
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared sample fixture


@pytest.mark.parametrize("missing", ["ffmpeg", "ffprobe"])
def test_a_missing_tool_is_named_before_anything_is_made(env, missing):  # noqa: F811
    api, call, tmp = env
    absent = tmp / "nowhere" / (missing + ".exe")
    with mock.patch.object(api, "FFMPEG_PATH" if missing == "ffmpeg" else "FFPROBE_PATH", absent):
        out = call("continuo_project_sample", parent=str(tmp / "Projects"))
        error = out["data"]["error"]
        assert error["code"] == "ffmpeg_missing" and error["missing"] == [missing], out
        assert error["message"] == f"{missing} not found", out
        assert error["fix"] == {"setting": "FFMPEG_PATH", "download": "https://ffmpeg.org/download.html"}, out
        # Nothing was made: no folder, no Recent entry (the Start tile stays for the retry).
        assert not (tmp / "Projects" / "Sample film").exists()
        assert call("continuo_projects_list")["data"]["projects"] == []
        deps = asyncio.run(api.film_suite_dependencies())
        assert deps["tools"][missing] is False and deps["missing_tools"] == [missing], deps
    # The fix applied (the tool found again): the retry builds the sample in the same folder name.
    again = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert again["ok"] and again["data"]["sample"]["clips"] == 6, again
    assert (tmp / "Projects" / "Sample film" / "project.json").is_file()
    deps = asyncio.run(api.film_suite_dependencies())
    assert deps["tools"] == {"ffmpeg": True, "ffprobe": True} and deps["missing_tools"] == [], deps


def test_a_failure_after_create_rolls_back_only_this_requests_folder(env):  # noqa: F811
    api, call, tmp = env
    first = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert first["ok"], first
    edited = tmp / "Projects" / "Sample film" / "my-notes.txt"
    edited.write_text("the artist's own file", encoding="utf-8")

    async def unreadable(_request):
        return {"footage": [], "errors": [{"code": "probe_failed"}]}

    with mock.patch.object(api, "projects_timeline_footage_add", unreadable):
        failed = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert failed["data"]["error"]["code"] == "sample_media_unavailable", failed
    # The half-built copy is gone from disk and from Recent; the earlier, edited sample is untouched.
    assert not (tmp / "Projects" / "Sample film 2").exists()
    assert edited.read_text(encoding="utf-8") == "the artist's own file"
    recent = call("continuo_projects_list")["data"]["projects"]
    assert [p["project_id"] for p in recent] == [first["data"]["project"]["project_id"]], recent
    assert all(p["available"] for p in recent), recent
    assert Path(tmp / "Projects" / "Sample film" / "project.json").is_file()
