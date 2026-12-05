"""w35-ui-3 (critic run 3 #19): a refused H3 Frames take names the path that was refused and whether it is input or output.

Critic run 3: a Frames take whose keyframe pointed outside the project's folders said "The output folder is not an
approved media folder"; replacing the keyframe let the same take run. The input check (validate_input) reuses the
output folder's boundary literal "path is outside approved roots", and the submit mapped that literal to the output
folder's sentence. Now an input names its role and file ("Keyframe 1 “old-still.png” ..."), the output names its
folder, each with the side (refused_side) and the full path (refused_path) for Details / Copy error.
"""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

PREFIX = "Generation submission failed"
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")


class RefusedPathTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def scene(self, tmp: str):
        root = Path(tmp)
        home = root / "home"
        home.mkdir()
        pictures = root / "stage" / "pictures"
        pictures.mkdir(parents=True)
        outside = root / "elsewhere"
        outside.mkdir()
        (outside / "old-still.png").write_bytes(PNG)
        (pictures / "new-still.png").write_bytes(PNG)
        project = root / "proj"
        project.mkdir()
        recent = self.api.studio_core.RecentProjectStore(hermes_home=home)
        created = recent.create_project(project, "Harbour", approved_roots=[str(pictures)])
        pid = created["project"]["project_id"]
        roots = self.api.studio_core.read_project(project, hermes_home=home)["approved_roots"]
        patches = [mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent),
                   mock.patch.object(self.api, "_project_store_factory", return_value=recent.project_store),
                   mock.patch.object(self.api, "_active_hermes_home", return_value=home)]
        return project, pid, roots, pictures, outside, patches

    def request(self, project, pid, roots, keyframe, save_to):
        return self.api.SubmitRequest(
            schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-frames-v1",
            client_request_id="w35-ui-3-19", save_to=str(save_to), requested_basename="take.mp4", approved_roots=roots,
            project_id=pid, project_ref={"project_id": pid, "directory": str(project)},
            args={"prompt": "a red circle", "duration_seconds": 4, "seed": 0, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.4,
                  "steps": 1, "sampler_name": "er_sde", "scheduler": "beta", "keyframes": [{"source": str(keyframe), "frame": 0}]})

    def test_a_keyframe_outside_the_folders_is_named_as_an_input(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, pictures, outside, patches = self.scene(tmp)
            request = self.request(project, pid, roots, outside / "old-still.png", pictures)
            with patches[0], patches[1], patches[2]:
                try:
                    self.api._h3_prepare_request(request)
                    self.fail("a keyframe outside the approved folders was admitted")
                except Exception as exc:  # noqa: BLE001
                    shown = self.api._v4_exception(exc, prefix=PREFIX)
        self.assertEqual(shown["reason_code"], "path_refused", shown)
        self.assertNotIn("output folder", shown["error"].lower())
        self.assertIn("Keyframe 1", shown["error"])
        self.assertIn("old-still.png", shown["error"])
        self.assertEqual(shown.get("refused_side"), "input", shown)
        self.assertEqual(Path(shown.get("refused_path")), outside / "old-still.png")
        # the reason the page shows (reason_text) names the file, never its folder path; the full path is in error
        self.assertEqual(shown.get("reason_text"), "Keyframe 1 “old-still.png” is not inside an approved media folder")
        self.assertIn(str(outside / "old-still.png"), shown["error"])
        self.assertIsNotNone(self.api._job_cause_text(shown["reason_text"]))  # Jobs keeps it as the refusal's cause

    def test_an_output_folder_outside_the_folders_is_named_as_the_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, pictures, _outside, patches = self.scene(tmp)
            (project / "takes").mkdir()
            request = self.request(project, pid, roots, pictures / "new-still.png", project / "takes")
            with patches[0], patches[1], patches[2]:
                try:
                    self.api._v4_destination(request)
                    self.fail("an output folder outside the approved folders was admitted")
                except Exception as exc:  # noqa: BLE001
                    shown = self.api._v4_exception(exc, prefix=PREFIX)
        self.assertEqual(shown["reason_code"], "output_folder_not_approved", shown)
        self.assertIn("“takes”", shown["error"])
        self.assertEqual(shown.get("refused_side"), "output", shown)
        self.assertEqual(Path(shown.get("refused_path")), project / "takes")

    def test_an_input_inside_the_folders_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, pictures, _outside, patches = self.scene(tmp)
            request = self.request(project, pid, roots, pictures / "new-still.png", pictures)
            with patches[0], patches[1], patches[2]:
                plan, _identity, resolved = self.api._h3_prepare_request(request)
        self.assertEqual(len(resolved), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
