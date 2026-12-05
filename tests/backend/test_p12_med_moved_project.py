"""Lane p12-med item 1 (BCK-002, MED-017, PRJ-004): a moved or copied project is whole at once.

Reference: Resolve "Change Source Folder" relinks by the original paths [RV-RL]; filmcraft finds a moved original
by its identity [FC-P:255-262]; Project charter decision 1: the manifest stores every path inside the project folder
relative to it, so a moved or copied folder is complete [CH-project].

On 906ec041 a project folder that arrives from another place (another machine, a reinstalled Hermes: no Recent
entry, the old folder gone) cannot be opened at all ("The project could not be opened"), because its manifest names
absolute folders that no longer exist; the page's request then lists "All media 0" and Cut shows every clip Offline.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
from pathlib import Path
from unittest import mock

import pytest
from PIL import Image

from tests.backend.helpers import load_repository_plugin_api, make_clip

PRE_WAVE_FILES = 24


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


class _Home:
    """One Hermes home: its own Recent list and its own LOCALAPPDATA (footage index, Loose-work list)."""

    def __init__(self, api, root: Path, name: str) -> None:
        self.api = api
        self.home = root / name / "home"
        self.la = root / name / "la"
        self.home.mkdir(parents=True)
        self.la.mkdir(parents=True)
        self.recent = api.studio_core.RecentProjectStore(hermes_home=self.home)
        self._patches = []

    def __enter__(self):
        self._patches = [
            mock.patch.object(self.api, "_recent_project_store_factory", return_value=self.recent),
            mock.patch.object(self.api, "_project_store_factory", return_value=self.recent.project_store),
            mock.patch.object(self.api, "_image_film_root", return_value=mock.Mock()),
            mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.la)}),
            mock.patch.object(self.api, "MEDIA_PROBE_CACHE", {}),
        ]
        for patch in self._patches:
            patch.start()
        return self

    def __exit__(self, *exc):
        for patch in reversed(self._patches):
            patch.stop()


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _timeline(api, refs: list[str]) -> dict:
    state = api._timeline_module("schema").default_state()
    state["timelines"][0]["tracks"][0]["items"] = [
        {"id": f"c{i + 1}", "type": "clip", "duration_frames": 24, "source": {"kind": "media", "ref": ref},
         "source_in_frame": 0, "source_rate": {"num": 25, "den": 1},
         "media_info": {"frames": 25, "width": 32, "height": 32, "has_audio": False}, "audio": "off",
         "enabled": True, "label": f"clip {i + 1}", "note": "", "anchors": {"in": None, "out": None}}
        for i, ref in enumerate(refs)]
    return state


def _make_project(api, home: _Home, folder: Path) -> dict:
    """The Harbour-Demo shape: clips/, pictures/, sound/; roots = the folder and its sound folder; two clips in Cut."""
    folder.mkdir(parents=True)
    created = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(folder), name="Harbour")))
    project = created["project"]
    for sub in ("clips", "pictures", "sound"):
        (folder / sub).mkdir()
    make_clip(folder / "clips" / "frames_00001.mp4", duration=1)
    make_clip(folder / "clips" / "frames_00002.mp4", duration=2)
    Image.new("RGB", (8, 8), (40, 80, 120)).save(folder / "pictures" / "still.png")
    (folder / "sound" / "song.mp3").write_bytes(b"ID3" + b"\0" * 64)
    meta = asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
        project_ref=api.ProjectReference(project_id=project["project_id"]), expected_revision=project["revision"],
        name="Harbour", approved_roots=[str(folder), str(folder / "sound")])))
    assert meta.get("revision"), meta
    added = api._timeline_footage_add(str(folder), project["project_id"],
                                      [str(folder / "clips" / "frames_00001.mp4"), str(folder / "clips" / "frames_00002.mp4")])
    assert not added["errors"], added
    refs = [row["ref"] for row in added["footage"]]
    store = home.recent.project_store
    store.write_timeline(folder, project_id=project["project_id"], expected_revision=0, state=_timeline(api, refs),
                         label="two clips", by="artist")
    return {"project_id": project["project_id"], "refs": refs}


def _media_names(api, project_id: str, roots: list[str]) -> list[str]:
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=roots, project_ref=api.ProjectReference(project_id=project_id))))
    return sorted(asset["name"] for asset in listed.get("assets", []))


def _sources(api, project_id: str) -> list[dict]:
    answer = asyncio.run(api.projects_timeline_refs(api.TimelineRefsRequest(
        project_ref=api.ProjectReference(project_id=project_id), resolve=True)))
    assert "sources" in answer, answer
    return answer["sources"]


def _media_files(folder: Path) -> list[str]:
    return sorted(p.name for sub in ("clips", "pictures", "sound") for p in (folder / sub).iterdir())


def test_a_project_moved_from_another_home_opens_whole(_api, tmp_path):
    api = _api
    old = tmp_path / "old-machine" / "Continuo" / "Harbour"
    with _Home(api, tmp_path, "first") as first:
        made = _make_project(api, first, old)
    new = tmp_path / "new-machine" / "Videos" / "Harbour"
    new.parent.mkdir(parents=True)
    shutil.copytree(old, new)
    shutil.rmtree(old)  # the old place is gone: another machine, an unplugged disk
    with _Home(api, tmp_path, "second"):
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(new))))
        assert "project" in opened, opened  # base: "approved roots are invalid" (the project could not be opened)
        manifest = json.loads((new / "project.json").read_text(encoding="utf-8"))
        assert manifest["approved_roots"] == [".", "sound"], "roots inside the project folder are stored relative"
        roots = list(opened["shoot"]["state"]["approvedRoots"])  # what the page sends after the open
        assert _media_names(api, made["project_id"], roots) == _media_files(new)
        sources = _sources(api, made["project_id"])
        assert [s["status"] for s in sources] == ["online", "online"], sources
        shoot = opened["shoot"]["state"]
        assert [os.path.normcase(r) for r in shoot["approvedRoots"]] == [os.path.normcase(str(new)), os.path.normcase(str(new / "sound"))]


def test_a_copied_project_lists_every_file_and_keeps_its_clips_online(_api, tmp_path):
    api = _api
    orig = tmp_path / "projects" / "Harbour"
    with _Home(api, tmp_path, "home") as home:
        made = _make_project(api, home, orig)
        copy = tmp_path / "projects" / "Harbour copy"
        shutil.copytree(orig, copy)
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(copy))))
        assert "project" in opened, opened
        assert _media_names(api, made["project_id"], list(opened["shoot"]["state"]["approvedRoots"])) == _media_files(copy)
        sources = _sources(api, made["project_id"])
        assert [s["status"] for s in sources] == ["online", "online"], sources
        facts = api._timeline_facts(home.recent.project_store.read_timeline(copy, project_id=made["project_id"])["state"], made["project_id"])
        assert facts and all(os.path.normcase(str(copy)) in os.path.normcase(f["path"] or "") for f in facts.values()), facts
        # The original stays as it was on disk (nothing is deleted).
        assert sorted(p.name for p in (orig / "clips").iterdir()) == ["frames_00001.mp4", "frames_00002.mp4"]


def test_a_pre_wave_project_with_absolute_paths_shows_all_24_files(_api, tmp_path):
    """MED-017: an old project (absolute roots, written before this wave) arrives at a new place with 24 files."""
    api = _api
    old = tmp_path / "Users" / "artist" / "Videos" / "Continuo" / "ProjectA"
    new = tmp_path / "archive" / "ProjectA"
    new.mkdir(parents=True)
    (new / "state").mkdir()
    (new / "pictures").mkdir()
    (new / "sound").mkdir()
    for i in range(PRE_WAVE_FILES - 1):
        Image.new("RGB", (8, 8), (i * 10 % 255, 80, 120)).save(new / "pictures" / f"{i:02d}.png")
    (new / "sound" / "song-a.mp3").write_bytes(b"ID3" + b"\0" * 64)
    manifest = {"schema": "hermes-film-project/v1", "project_id": "prj_" + "b7" * 16, "name": "ProjectA", "revision": 3,
                "created_at": "2026-10-01T10:00:00Z", "updated_at": "2026-10-01T10:05:00Z",
                "approved_roots": [str(old), str(old / "sound")]}
    (new / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    with _Home(api, tmp_path, "home"):
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(new))))
        assert "project" in opened, opened  # base: the project could not be opened
        names = _media_names(api, manifest["project_id"], list(opened["shoot"]["state"]["approvedRoots"]))
        assert len(names) == PRE_WAVE_FILES, names
        written = json.loads((new / "project.json").read_text(encoding="utf-8"))
        assert written["approved_roots"] == [".", "sound"]


def test_a_root_outside_the_project_stays_absolute_and_is_never_invented(_api, tmp_path):
    api = _api
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    folder = tmp_path / "p" / "Harbour"
    with _Home(api, tmp_path, "home") as home:
        made = _make_project(api, home, folder)
        meta = json.loads((folder / "project.json").read_text(encoding="utf-8"))
        asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
            project_ref=api.ProjectReference(project_id=made["project_id"]), expected_revision=meta["revision"],
            name="Harbour", approved_roots=[str(folder), str(outside)])))
        written = json.loads((folder / "project.json").read_text(encoding="utf-8"))
        assert written["approved_roots"] == [".", os.path.realpath(str(outside))]
        read = home.recent.project_store.read_project(folder, expected_project_id=made["project_id"])
        assert read["approved_roots"] == [str(folder), os.path.realpath(str(outside))], "callers receive absolute folders"


def test_a_project_from_another_place_opens_while_recent_holds_another_copy(_api, tmp_path):
    """The bench case: Recent names a copy of the same project here, and this copy arrives with the folders of a third
    place (another machine). The stored folders name the previous place, not the Recent entry."""
    api = _api
    with _Home(api, tmp_path, "home") as home:
        here = tmp_path / "here" / "Harbour"
        made = _make_project(api, home, here)
        arrived = tmp_path / "arrived" / "Harbour"
        shutil.copytree(here, arrived)
        elsewhere = tmp_path / "other-machine" / "Continuo" / "Harbour"
        manifest = json.loads((arrived / "project.json").read_text(encoding="utf-8"))
        manifest["approved_roots"] = [str(elsewhere), str(elsewhere / "sound")]
        (arrived / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(arrived))))
        assert "project" in opened, opened
        assert json.loads((arrived / "project.json").read_text(encoding="utf-8"))["approved_roots"] == [".", "sound"]
        assert _media_names(api, made["project_id"], list(opened["shoot"]["state"]["approvedRoots"])) == _media_files(arrived)


def test_a_copy_opened_in_the_same_home_finds_its_clips_inside_its_own_folders(_api, tmp_path):
    """The bench case: this home's footage index names the clips at the ORIGINAL copy (still there, still in Recent
    under another folder); the opened copy's clips are the same bytes inside its own folders -> online, at the copy."""
    api = _api
    with _Home(api, tmp_path, "home") as home:
        orig = tmp_path / "a" / "Harbour"
        made = _make_project(api, home, orig)
        arrived = tmp_path / "b" / "Harbour"
        shutil.copytree(orig, arrived)
        manifest = json.loads((arrived / "project.json").read_text(encoding="utf-8"))
        manifest["approved_roots"] = [str(tmp_path / "gone" / "Harbour"), str(tmp_path / "gone" / "Harbour" / "sound")]
        (arrived / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(arrived))))
        assert "project" in opened, opened
        facts = api._timeline_facts(home.recent.project_store.read_timeline(arrived, project_id=made["project_id"])["state"], made["project_id"])
        assert [f["status"] for f in facts.values()] == ["online", "online"], facts
        assert all(os.path.normcase(str(arrived)) in os.path.normcase(f["path"]) for f in facts.values()), facts
