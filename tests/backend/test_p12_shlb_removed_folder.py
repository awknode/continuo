"""Lane p12-shlb item 4 (p12-shl open question 3): where "Path not absolute" comes from, measured.

p12-shl saw ``path_refused`` "Path not absolute" on the bench for "a removed approved folder". Measured
($SCR/item4-probe.log): the bench script wrote Windows paths in JS single-quoted strings ('C:\\Users\\artist\\...'
without doubled backslashes), so the request carried the drive-relative ``C:UserswillAppData...``;
studio_core/path_boundary.py:574 rightly raises "path must be an absolute local path" and
routes/generation/health_scope_1.py:56 maps that literal to "Path not absolute". The text is right for that input.
A real removed approved folder never reaches that literal: Hermes gets ``folder_not_approved``
(studio_core/approved_roots.py), the hand gets ``output_folder_not_approved`` when save_to lies in the removed
folder. This file pins both, so the two causes can never be swapped. Not a red-on-base test: it guards measured
behaviour (no code changed for item 4).
"""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


class RemovedFolderCauseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def submit(self, caller, save_to: str, roots: list[str]) -> dict:
        api = self.api
        tmp = self.tmp
        body = dict(schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
                    client_request_id="p12-shlb-" + str(abs(hash((caller, save_to, tuple(roots))))),
                    args={"prompt": "Harbour at dawn", "duration_seconds": 4}, project_id=self.pid,
                    project_ref={"project_id": self.pid, "directory": str(self.project)}, approved_roots=roots,
                    save_to=save_to, requested_basename="take.mp4")

        class Admitted(Exception):
            pass

        def admitted(*_a, **_k):
            raise Admitted()

        token = api._FILM_CALLER.set(caller)
        try:
            with mock.patch.object(api, "_recent_project_store_factory", return_value=self.recent), \
                    mock.patch.object(api, "_project_store_factory", return_value=self.recent.project_store), \
                    mock.patch.object(api, "_active_hermes_home", return_value=tmp / "home"), \
                    mock.patch.object(api, "_job_refusal_note", lambda *_: None), \
                    mock.patch.object(api, "_comfy_store", admitted):  # never past the destination: no engine
                try:
                    return asyncio.run(api.submit(api.SubmitRequest(**body)))
                except Admitted:
                    self.fail("the request was admitted past the destination check")
        finally:
            api._FILM_CALLER.reset(token)

    def setUp(self) -> None:
        self._dir = tempfile.TemporaryDirectory()
        self.tmp = Path(self._dir.name)
        (self.tmp / "home").mkdir()
        self.sound = self.tmp / "stage" / "sound"
        self.sound.mkdir(parents=True)
        self.removed = self.tmp / "stage" / "old"
        self.removed.mkdir()
        self.project = self.tmp / "proj"
        self.project.mkdir()
        self.recent = self.api.studio_core.RecentProjectStore(hermes_home=self.tmp / "home")
        self.pid = self.recent.create_project(self.project, "Harbour", approved_roots=[str(self.sound)])["project"]["project_id"]
        (self.project / "output").mkdir(exist_ok=True)

    def tearDown(self) -> None:
        self._dir.cleanup()

    def test_removed_folder_for_hermes_is_folder_not_approved_never_path_not_absolute(self) -> None:
        result = self.submit("hermes", str(self.removed), [str(self.sound), str(self.removed)])
        self.assertEqual(result.get("reason_code"), "folder_not_approved", result)
        self.assertNotIn("absolute", str(result))

    def test_save_into_removed_folder_by_hand_is_output_folder_not_approved(self) -> None:
        result = self.submit(None, str(self.removed), [str(self.sound), str(self.removed)])
        self.assertEqual(result.get("reason_code"), "output_folder_not_approved", result)
        # Design change w35-ui-3 #19 (not a weakened check): the refusal names the refused folder and its side.
        self.assertEqual(result.get("reason_text"), "The output folder “old” is not an approved media folder", result)
        self.assertEqual(result.get("refused_side"), "output", result)

    def test_drive_relative_path_is_path_not_absolute(self) -> None:
        # The bench script's mangled path (JS dropped the backslashes): C:Users... is drive-relative.
        mangled = str(self.project / "output").replace("\\", "")
        self.assertRegex(mangled, r"^[A-Za-z]:[^\\/]")
        result = self.submit(None, mangled, [str(self.sound)])
        self.assertEqual(result.get("reason_code"), "path_refused", result)
        self.assertEqual(result.get("reason_text"), "Path not absolute", result)


if __name__ == "__main__":
    unittest.main(verbosity=2)
