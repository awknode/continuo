"""M-3 (lane w11-backend item 2): a moved or copied project re-bases its own paths.

On 58461805 opening a copy kept approved_roots, Shoot approvedRoots, the song
and every footage source on the OLD folder (U-1: all cut sources offline), and
opening a moved project failed outright because its roots no longer existed.
Now every path that lay under the old project folder is moved onto the new one;
a path outside it stays as it was (and shows offline with its old path).
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


class ProjectRebaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root / "hermes-home"
        self.home.mkdir()
        (self.root / "la").mkdir()
        self.recent = self.api.studio_core.RecentProjectStore(hermes_home=self.home)
        for patch in (
            mock.patch.object(self.api, "_recent_project_store_factory", return_value=self.recent),
            mock.patch.object(self.api, "_project_store_factory", return_value=self.recent.project_store),
            mock.patch.object(self.api, "_image_film_root", return_value=mock.Mock()),
            mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.root / "la")}),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        # The fixture project: its own folder and sound folder approved, plus one folder outside it.
        self.orig = self.root / "projects" / "harbour"
        self.orig.mkdir(parents=True)
        self.outside = self.root / "elsewhere"
        self.outside.mkdir()
        created = self.recent.create_project(self.orig, "Harbour")
        (self.orig / "sound").mkdir()
        (self.orig / "clips").mkdir()
        (self.orig / "sound" / "song.mp3").write_bytes(b"ID3" + b"\0" * 64)
        self.clip = self.orig / "clips" / "a.mp4"
        self.clip.write_bytes(b"\0" * 128)
        self.recent.project_store.write_metadata(
            self.orig, project_id=created["project"]["project_id"], expected_revision=created["project"]["revision"],
            name="Harbour", approved_roots=[str(self.orig), str(self.orig / "sound"), str(self.outside)])
        self.pid = created["project"]["project_id"]
        shoot = self.recent.project_store.read_shoot_state(self.orig, project_id=self.pid)
        state = dict(shoot["state"], musicTrack=str(self.orig / "sound" / "song.mp3"),
                     outputFolder=str(self.orig / "clips"), image=str(self.outside / "still.png"))
        self.recent.project_store.write_shoot_state(self.orig, project_id=self.pid,
                                                    expected_revision=shoot["revision"], state=state)
        index = self.api._timeline_footage_index(self.pid)
        stat = self.clip.stat()
        self.sha = "a" * 64
        index._write({self.sha: {"path": str(self.clip), "size": stat.st_size, "mtime_ns": stat.st_mtime_ns,
                                 "name": "a.mp4", "facts": {"kind": "video", "frames": 24}}})
        self.open(self.orig)

    def open(self, directory: Path) -> dict:
        result = asyncio.run(self.api.projects_open(self.api.ProjectOpenRequest(directory=str(directory))))
        self.assertIn("project", result, result)
        return result

    def assert_rebased(self, new: Path, opened: dict) -> None:
        manifest = json.loads((new / "project.json").read_text(encoding="utf-8"))
        want_roots = [str(new), str(new / "sound"), str(self.outside)]
        # lane p12-med item 1 (Project charter decision 1): folders inside the project are stored relative to it,
        # a folder outside it stays absolute; every reader receives the absolute folders.
        self.assertEqual(manifest["approved_roots"], [".", "sound", str(self.outside)])
        self.assertEqual(self.recent.project_store.read_project(new)["approved_roots"], want_roots)
        state = opened["shoot"]["state"]
        self.assertEqual(state["approvedRoots"], want_roots)
        self.assertEqual(state["musicTrack"], str(new / "sound" / "song.mp3"))
        self.assertEqual(state["outputFolder"], str(new / "clips"))
        self.assertEqual(state["image"], str(self.outside / "still.png"), "a path outside the project stays")
        on_disk = json.loads((new / "state" / "shoot.json").read_text(encoding="utf-8"))["state"]
        self.assertEqual(on_disk["approvedRoots"], want_roots)
        path, facts = self.api._timeline_footage_index(self.pid).locate("file:" + self.sha, want_roots)
        self.assertEqual(os.path.normcase(str(path)), os.path.normcase(str(new / "clips" / "a.mp4")))
        self.assertEqual(facts["frames"], 24)

    def test_a_copied_project_rebases_its_paths_onto_the_copy(self) -> None:
        copy = self.root / "projects" / "harbour copy"
        shutil.copytree(self.orig, copy)
        self.assert_rebased(copy, self.open(copy))
        # The original is untouched on disk and re-bases back when it is opened again.
        original = json.loads((self.orig / "project.json").read_text(encoding="utf-8"))
        self.assertEqual(original["approved_roots"], [".", "sound", str(self.outside)])
        self.assert_rebased(self.orig, self.open(self.orig))

    def test_a_moved_project_opens_and_rebases_its_paths(self) -> None:
        moved = self.root / "archive" / "harbour-2026"
        moved.parent.mkdir()
        os.rename(self.orig, moved)
        self.assert_rebased(moved, self.open(moved))

    def test_a_reopened_project_in_place_is_not_rewritten(self) -> None:
        before = (self.orig / "project.json").read_bytes()
        self.open(self.orig)
        self.assertEqual((self.orig / "project.json").read_bytes(), before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
