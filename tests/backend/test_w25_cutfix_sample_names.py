"""Lane w25-cutfix item 6 (PRJ-063, Install 130): Start's Recent showed three tiles all named "Sample film" (folders
Sample film / Sample film 2 / Sample film 8); the artist opened the wrong one. Reference: Resolve's Project Manager
and Final Cut name a duplicated project after its copy ("Sample film 2"). A sample copy takes its folder's name, and
Recent rows that share a name carry their folder name (the folder only, never a path) for a second line.
"""
from __future__ import annotations

import asyncio

from tests.backend.test_w21_pkg_sample import env  # noqa: F401 - the shared fixture (scratch home, ffmpeg)


def test_second_sample_is_named_after_its_folder(env):  # noqa: F811
    _api, call, tmp = env
    first = call("continuo_project_sample", parent=str(tmp / "Projects"))
    second = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert first["ok"] and second["ok"], (first, second)
    assert first["data"]["project"]["name"] == "Sample film"
    assert second["data"]["project"]["name"] == "Sample film 2"


def test_recent_rows_with_equal_names_carry_their_folder_name(env):  # noqa: F811
    api, call, tmp = env
    store = api._recent_project_store_factory()
    for folder in ("Sample film", "Sample film 8"):
        (tmp / "P" / folder).mkdir(parents=True)
        store.create_project(str(tmp / "P" / folder), "Sample film")
    (tmp / "P" / "Other").mkdir()
    store.create_project(str(tmp / "P" / "Other"), "Harbour")
    rows = asyncio.run(api.projects_recent())["projects"]
    same = sorted(r.get("folder") for r in rows if r["name"] == "Sample film")
    assert same == ["Sample film", "Sample film 8"], rows
    assert all("folder" not in r for r in rows if r["name"] == "Harbour")
    assert not any("\\" in str(r.get("folder", "")) or "/" in str(r.get("folder", "")) for r in rows)
