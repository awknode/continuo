"""Lane p12-shl item 1 (BCK-023): every /submit refusal names its cause with its own finite code.

Reference: R3 BCK-023 (class C) "finite named reason codes per cause"; the contract's own rule
(generation/contract.py: one finite, vendor-free mapping code -> plain text). P3 f3 (RE47962.md:23,38)
measured on 906ec041: every refusal answered ``reason_code: invalid_request``, "No output folder" was
shown for a missing file name and "The model did not accept these settings" for missing settings the
model never saw. Here each cause gets its own code, and the plain text comes from the code.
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
ROOT = Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard"


class ReasonCodeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.contract = cls.api.generation.contract

    # -- the finite table ---------------------------------------------------------------------------
    def test_each_refusal_cause_has_its_own_code_and_plain_text(self) -> None:
        expected = {
            "output_folder_missing": "No output folder",
            "output_name_missing": "Output file name missing",
            "output_name_invalid": "File name not a valid MP4 name",
            "folders_changed": "Media folders changed",
            "output_folder_not_approved": "Output folder not approved",
            "folders_invalid": "Approved media folders invalid",
            "project_mismatch": "The take does not match the open project",
            "project_folder_missing": "The project folder was not found",
            "project_unavailable": "The project folder is unavailable right now",
            "path_refused": "A chosen folder or file cannot be used",
            "unknown_target": "This provider does not offer that model",
            "request_id_missing": "Each take needs an id",
            "request_id_conflict": "This id was already used for another take",
            "payload_invalid": "Some settings are missing or not valid",
            "settings_rejected": "The model did not accept these settings",
            "save_to_not_folder": "The output must be a folder, not a file",  # lane p13-prj item 1 (PRJ-018)
            "project_folder_offline": "A project folder is offline",  # lane p13-prjb finding 1
            "project_rebase_pending": "Moving this project is not finished",  # lane p13-prjc finding 1
            "queue_full": "200 takes are waiting; this one was not added",  # lane w46-a: the video line's bound
        }
        codes = self.contract.REFUSAL_REASON_CODES
        self.assertEqual(set(codes), set(expected))
        for code, text in expected.items():
            with self.subTest(code=code):
                self.assertEqual(self.contract.public_reason(code), text)
                self.assertNotRegex(text, re.compile(r"request|invalid_|ComfyUI|stack|[\\/]", re.I))
        # The ledger's finite set is unchanged (its SQLite CHECK is built from it): refusal codes never enter it.
        self.assertFalse(set(codes) & set(self.contract.REASON_CODES))

    # -- the refusal paths of /submit ---------------------------------------------------------------
    def submit(self, **over) -> dict:
        body = dict(schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
                    client_request_id="p12-shl-1", args={"prompt": "a lighthouse", "duration_seconds": 4})
        body.update(over)
        with mock.patch.object(self.api, "_job_refusal_note", lambda *_: None):
            return asyncio.run(self.api.submit(self.api.SubmitRequest(**body)))

    def assert_refusal(self, result: dict, code: str) -> None:
        self.assertEqual(result.get("reason_code"), code, result)
        self.assertEqual(result.get("reason_text"), self.contract.public_reason(code), result)

    def test_unknown_provider_target_pair(self) -> None:
        self.assert_refusal(self.submit(target_id="foreign-target"), "unknown_target")

    def test_missing_take_id(self) -> None:
        self.assert_refusal(self.submit(client_request_id=""), "request_id_missing")

    def project(self, tmp: str, roots_extra: bool = False):
        root = Path(tmp)
        home = root / "home"
        home.mkdir()
        pictures = root / "stage" / "pictures"
        pictures.mkdir(parents=True)
        other = root / "stage" / "other"
        other.mkdir(parents=True)
        project = root / "proj"
        project.mkdir()
        recent = self.api.studio_core.RecentProjectStore(hermes_home=home)
        created = recent.create_project(project, "Harbour", approved_roots=[str(pictures)])
        pid = created["project"]["project_id"]
        roots = self.api.studio_core.read_project(project, hermes_home=home)["approved_roots"]
        patches = (
            mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent),
            mock.patch.object(self.api, "_project_store_factory", return_value=recent.project_store),
            mock.patch.object(self.api, "_active_hermes_home", return_value=home),
        )
        return project, pid, roots, pictures, other, patches

    def run_patched(self, patches, **over) -> dict:
        with patches[0], patches[1], patches[2]:
            return self.submit(**over)

    def test_folder_given_but_no_file_name_is_not_called_no_output_folder(self) -> None:
        # P3 f3 wrong cause (a): "No output folder" for a missing file name.
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, pictures, _other, patches = self.project(tmp)
            result = self.run_patched(patches, save_to=str(pictures), requested_basename="", approved_roots=roots,
                                      project_id=pid, project_ref={"project_id": pid, "directory": str(project)})
        self.assert_refusal(result, "output_name_missing")

    def test_bad_file_name(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, pictures, _other, patches = self.project(tmp)
            result = self.run_patched(patches, save_to=str(pictures), requested_basename="clip.mov", approved_roots=roots,
                                      project_id=pid, project_ref={"project_id": pid, "directory": str(project)})
        self.assert_refusal(result, "output_name_invalid")

    def test_output_folder_outside_the_approved_folders(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, _pictures, _other, patches = self.project(tmp)
            (project / "takes").mkdir()
            result = self.run_patched(patches, save_to=str(project / "takes"), requested_basename="v.mp4",
                                      approved_roots=roots, project_id=pid,
                                      project_ref={"project_id": pid, "directory": str(project)})
        self.assertEqual(result.get("reason_code"), "output_folder_not_approved", result)
        # The boundary's own literal stays the finer reason; the code is no longer the catch-all.
        # Design change w35-ui-3 #19 (not a weakened check): the refusal names the refused folder and its side.
        self.assertEqual(result.get("reason_text"), "The output folder “takes” is not an approved media folder")
        self.assertEqual(result.get("refused_side"), "output", result)

    def test_project_folder_gone(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            project, pid, roots, _pictures, _other, patches = self.project(tmp)
            result = self.run_patched(patches, save_to="", requested_basename="", approved_roots=roots, project_id=pid,
                                      project_ref={"project_id": pid, "directory": str(Path(tmp) / "gone")})
        self.assertEqual(result.get("reason_code"), "project_folder_missing", result)

    def test_scope_mismatch(self) -> None:
        result = self.submit(project_id="prj_" + "0" * 32, project_ref=None, save_to="", requested_basename="")
        self.assert_refusal(result, "project_mismatch")

    # -- exception mapping (no English message matching for the code) -------------------------------
    def test_destination_literals_map_to_codes(self) -> None:
        cases = {
            "project output destination is invalid": "output_folder_missing",
            "output directory and basename must be supplied together": "output_name_missing",
            "requested basename is invalid": "output_name_invalid",
            "approved roots do not match the project manifest": "folders_changed",
            "an explicit output requires an approved root": "output_folder_not_approved",
            "approved roots are invalid": "folders_invalid",
            "project scope is invalid": "project_mismatch",
        }
        for literal, code in cases.items():
            with self.subTest(literal=literal):
                shown = self.api._v4_exception(ValueError(literal), prefix=PREFIX)
                self.assertEqual(shown["reason_code"], code)
                self.assertEqual(shown["error"], f"{PREFIX}: {self.contract.public_reason(code)}")

    def test_generic_settings_error_on_submit_is_payload_invalid_not_model_rejection(self) -> None:
        # P3 f3 wrong cause (b): missing args read "The model did not accept these settings".
        shown = self.api._v4_exception(ValueError("C:/secret key=1"), prefix=PREFIX)
        self.assertEqual(shown, {"error": f"{PREFIX}: Some settings are missing or not valid", "reason_code": "payload_invalid"})
        self.assertEqual(self.api._submit_reason_text(shown), "Some settings are missing or not valid")
        for exc in (self.api._h3c_module.H3ConditioningError("aspect_ratio is not an approved preset"),
                    self.api._h3m_module.H3MediaError("keyframe is outside approved roots")):
            with self.subTest(kind=type(exc).__name__):
                self.assertEqual(self.api._v4_exception(exc, prefix=PREFIX)["reason_code"], "payload_invalid")

    def test_project_errors_map_to_codes(self) -> None:
        ProjectError = self.api.studio_core.ProjectError
        cases = {
            ("invalid_project", "path is outside approved roots"): "output_folder_not_approved",
            ("invalid_project", "media is outside approved roots"): "path_refused",
            ("project_not_found", "x"): "project_folder_missing",
            ("project_unavailable", "x"): "project_unavailable",
            ("invalid_project", "project identity does not match"): "project_mismatch",
        }
        for (code, message), expected in cases.items():
            with self.subTest(message=message):
                self.assertEqual(self.api._v4_exception(ProjectError(code, message), prefix=PREFIX)["reason_code"], expected)

    # -- no submit refusal path names a cause with the catch-all ------------------------------------
    def test_no_submit_refusal_path_returns_bare_invalid_request(self) -> None:
        sources = {name: (ROOT / "routes" / "generation" / name).read_text(encoding="utf-8")
                   for name in ("managed_submit_1.py", "health_scope_1.py")}
        for name, text in sources.items():
            with self.subTest(file=name):
                self.assertNotRegex(text, r"_v4_named\(\s*\"(?![a-z_]+\")")  # first argument is a code
                for code in re.findall(r"_v4_named\(\s*\"([a-z_]+)\"", text):
                    self.assertIn(code, self.contract.REFUSAL_REASON_CODES)
        self.assertNotIn("_SUBMIT_REASON_PLAIN", sources["health_scope_1.py"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
