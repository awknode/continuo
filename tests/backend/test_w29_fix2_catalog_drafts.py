"""Lane w29-fix2 item 1 (P2 VID-166): the Video page's catalog-target draft (prompt, values, media, sound) lives in the
project's shoot state (catalogDrafts), so a copied project keeps its Sound track (owner, Sample film 9: "From Music" put
harbour-pad.mp3 on the H3 Frames Sound track, but shoot.json kept drafts {} and the revision did not move).
Reference: M-84 (h3Prompt) and M-197 (h3Duration) already live in shoot state; Resolve / Premiere keep a clip's audio in
the project file. Files inside the project are stored relative to it (like musicTrack, w27-rows VID-154), readers get
absolute paths; a state without catalogDrafts keeps exactly its keys. Red on 97a7a88c, green on HEAD.
"""
from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from tests.backend.test_project_store import project_store

KEY = "comfyui-local|minimax-h3-frames-v1"


class CatalogDraftsInShootStateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "home").mkdir()
        self.directory = root / "Sample film 9"
        self.directory.mkdir()
        self.store = project_store.ProjectStore(hermes_home=root / "home")
        made = self.store.create_project(self.directory, "Sample film 9")
        (self.directory / "sound").mkdir()
        self.project_id = made["project"]["project_id"]
        self.revision = made["shoot"]["revision"]
        self.state = made["shoot"]["state"]

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _write(self, state):
        out = self.store.write_shoot_state(self.directory, project_id=self.project_id, expected_revision=self.revision, state=state)
        self.revision = out["revision"]
        return out

    def test_the_sound_track_is_stored_in_the_project_relative_and_read_back_absolute(self) -> None:
        pad = str(self.directory / "sound" / "harbour-pad.mp3")
        state = copy.deepcopy(self.state)
        state["catalogDrafts"] = {KEY: {"prompt": "", "values": {}, "media": {"keyframe_images": [str(self.directory / "sound" / "f.png")]},
                                        "sound": {"audios": [], "clipSound": [], "track": {"source": pad, "start": None, "end": None}}}}
        before = self.revision
        self._write(state)
        self.assertEqual(self.revision, before + 1)
        raw = json.loads((self.directory / "state" / "shoot.json").read_text(encoding="utf-8"))
        stored = raw["state"]["catalogDrafts"][KEY]
        self.assertEqual(stored["sound"]["track"]["source"], "sound/harbour-pad.mp3")
        self.assertEqual(stored["media"]["keyframe_images"], ["sound/f.png"])
        read = self.store.read_shoot_state(self.directory)["state"]["catalogDrafts"][KEY]
        self.assertEqual(Path(read["sound"]["track"]["source"]), Path(pad))
        # the same state again is no change (no revision)
        again = copy.deepcopy(state)
        out = self.store.write_shoot_state(self.directory, project_id=self.project_id, expected_revision=self.revision, state=again)
        self.assertEqual(out["revision"], self.revision)

    def test_a_state_without_drafts_keeps_its_keys_and_bad_drafts_are_refused(self) -> None:
        self.assertNotIn("catalogDrafts", self.state)
        for bad in ({"no-bar": {}}, {KEY: {"prompt": 3}}, {KEY: {"other": 1}}, {KEY: {"sound": []}}, []):
            state = copy.deepcopy(self.state)
            state["catalogDrafts"] = bad
            with self.subTest(bad=bad), self.assertRaises(Exception):
                self._write(state)


if __name__ == "__main__":
    unittest.main()
