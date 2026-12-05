"""Lane w11-fixb item 3: every refusal of /submit carries its reason as its own field.

The M-2 mapping (health_scope_1.py) names the cause after a generic prefix
("Generation submission failed: The output folder is not an approved media folder").
The page showed that whole line, prefix and all (vocabulary gate word "request").
/submit now answers ``reason_text``: the reason alone, never a prefix, never the
word "request", never a path; ``error`` and ``reason_code`` stay as they were.
"""
from __future__ import annotations

import asyncio
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

PREFIX = "Generation submission failed"


class SubmitReasonTextTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def assert_bare(self, result: dict, reason: str) -> None:
        self.assertIn("error", result)
        self.assertEqual(result.get("reason_text"), reason)
        self.assertNotRegex(result["reason_text"], re.compile(r"request|Generation submission failed|:\s", re.I))

    def test_output_folder_outside_the_roots_answers_the_bare_reason(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            home = root / "home"
            home.mkdir()
            pictures = root / "stage" / "pictures"
            pictures.mkdir(parents=True)
            project = root / "proj"
            project.mkdir()
            recent = self.api.studio_core.RecentProjectStore(hermes_home=home)
            created = recent.create_project(project, "Lighthouse Clip", approved_roots=[str(pictures)])
            pid = created["project"]["project_id"]
            roots = self.api.studio_core.read_project(project, hermes_home=home)["approved_roots"]
            (project / "takes").mkdir()
            request = self.api.SubmitRequest(
                schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-frames-v1",
                client_request_id="w11-fixb-reason-1", args={"prompt": "a lighthouse", "duration_seconds": 4},
                save_to=str(project / "takes"), requested_basename="video.mp4", approved_roots=roots,
                project_id=pid, project_ref={"project_id": pid, "directory": str(project)},
            )
            with mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent), \
                    mock.patch.object(self.api, "_project_store_factory", return_value=recent.project_store), \
                    mock.patch.object(self.api, "_active_hermes_home", return_value=home), \
                    mock.patch.object(self.api, "_job_refusal_note", lambda *_: None):
                result = asyncio.run(self.api.submit(request))
        # error keeps its M-2 shape; the reason travels on its own.
        # Design change w35-ui-3 #19 (not a weakened check): the refusal names the refused folder, its side and its path.
        self.assertEqual(result["error"], f"{PREFIX}: The output folder “takes” is not an approved media folder (output: {project / 'takes'})")
        self.assertEqual(result["reason_code"], "output_folder_not_approved")  # lane p12-shl (BCK-023): its own code
        self.assert_bare(result, "The output folder “takes” is not an approved media folder")

    def test_hard_coded_refusals_answer_their_reason(self) -> None:
        base = dict(schema="studio.generation-request/1", provider_id="comfyui-local", args={"prompt": "p"})
        with mock.patch.object(self.api, "_job_refusal_note", lambda *_: None):
            wrong = asyncio.run(self.api.submit(self.api.SubmitRequest(**base, target_id="foreign-target", client_request_id="w11-fixb-reason-2")))
            no_id = asyncio.run(self.api.submit(self.api.SubmitRequest(**base, target_id="minimax-h3-t2v", client_request_id="")))
        self.assert_bare(wrong, "This provider does not offer that model")
        self.assert_bare(no_id, "Each take needs an id")

    def test_reason_text_of_every_route_shape(self) -> None:
        shape = self.api._submit_reason_text
        cases = {
            f"{PREFIX}: The output folder is not an approved media folder": "The output folder is not an approved media folder",
            "Generation request is invalid: The output folder is not an approved media folder": "The output folder is not an approved media folder",
            f"{PREFIX}: A chosen path runs through a link": "A chosen path runs through a link",
            # The generic refusal names no cause: plain words without the gate word. Lane p12-shl (BCK-023, P3 f3):
            # it never blames the model (was "The model did not accept these settings").
            f"{PREFIX}: Generation request is invalid": "Some settings are missing or not valid",
            "Generation request is invalid": "Some settings are missing or not valid",
            f"{PREFIX}: Provider is busy": "Provider is busy",
            "Each take needs an id": "Each take needs an id",
        }
        for error, expected in cases.items():
            with self.subTest(error=error):
                self.assertEqual(shape({"error": error, "reason_code": "invalid_request"}), expected)
        # Never a path; nothing for an accepted job.
        self.assertIsNone(shape({"error": f"{PREFIX}: C:/secret/x is bad"}))
        self.assertIsNone(shape({"details": {"id": "x"}}))


if __name__ == "__main__":
    unittest.main(verbosity=2)
