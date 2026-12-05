"""M-2 (lane w11-backend): every refusal reaches the artist with its own reason.

Port of a probe script that failed 4 times on 58461805: a
ProjectError, H3ConditioningError or H3MediaError on the submit path collapsed
into "Generation request is invalid"; the route's hard-coded refusals did the
same; /media/feed and /media/marks/read without ``schema`` answered
"invalid_project / Project request is invalid" (U-42: the wrong field).
"""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

PREFIX = "Generation submission failed"
GENERIC = f"{PREFIX}: Generation request is invalid"


class NamedRefusalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def shown(self, exc: BaseException) -> dict:
        return self.api._v4_exception(exc, prefix=PREFIX)

    def test_project_error_on_the_submit_path_is_named(self) -> None:
        ProjectError = self.api.studio_core.ProjectError
        cases = {
            ("invalid_project", "path is outside approved roots"): "The output folder is not an approved media folder",
            ("invalid_project", "media is outside approved roots"): "A chosen medium is not inside an approved media folder",
            ("invalid_project", "path must be a directory"): "The output folder is not a folder",
            ("project_not_found", "path does not exist"): "A chosen folder or file does not exist",
            ("invalid_project", "path is inside HERMES_HOME"): "Folder inside the Hermes data folder",
            ("project_not_found", "x"): "The project folder was not found",
        }
        codes = {"path is outside approved roots": "output_folder_not_approved", "media is outside approved roots": "path_refused",
                 "path must be a directory": "path_refused", "path does not exist": "project_folder_missing",
                 "path is inside HERMES_HOME": "path_refused", "x": "project_folder_missing"}
        for (code, message), expected in cases.items():
            with self.subTest(message=message):
                shown = self.shown(ProjectError(code, message))
                self.assertNotEqual(shown["error"], GENERIC)
                # lane p12-shl (BCK-023): each cause its own code (was: invalid_request for all).
                self.assertEqual(shown, {"error": f"{PREFIX}: {expected}", "reason_code": codes[message]})

    def test_h3_conditioning_and_media_errors_pass_their_fixed_text(self) -> None:
        for exc in (
            self.api._h3c_module.H3ConditioningError("aspect_ratio is not an approved preset"),
            self.api._h3m_module.H3MediaError("keyframe is outside approved roots"),
        ):
            with self.subTest(kind=type(exc).__name__):
                self.assertEqual(self.shown(exc), {"error": f"{PREFIX}: {exc}", "reason_code": "payload_invalid"})  # p12-shl

    def test_private_value_error_text_still_never_crosses(self) -> None:
        # lane p12-shl (BCK-023): the generic submit refusal is "settings missing or not valid", still path-free.
        self.assertEqual(self.shown(ValueError("C:/secret/path key=abc")),
                         {"error": f"{PREFIX}: Some settings are missing or not valid", "reason_code": "payload_invalid"})

    def test_page_output_folder_outside_the_roots_is_refused_by_name(self) -> None:
        # check_page_output_folder: the artist picked <project>/takes, which is no approved folder.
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
                client_request_id="w11-named-1", args={"prompt": "a lighthouse", "duration_seconds": 4},
                save_to=str(project / "takes"), requested_basename="video.mp4", approved_roots=roots,
                project_id=pid, project_ref={"project_id": pid, "directory": str(project)},
            )
            with mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent), \
                    mock.patch.object(self.api, "_project_store_factory", return_value=recent.project_store), \
                    mock.patch.object(self.api, "_active_hermes_home", return_value=home):
                try:
                    self.api._v4_destination(request)
                    self.fail("an output folder outside the approved folders was admitted")
                except Exception as exc:  # noqa: BLE001
                    shown = self.shown(exc)["error"]
        # Design change w35-ui-3 #19 (not a weakened check): the refusal names the refused folder, its side and its path.
        self.assertEqual(shown, f"{PREFIX}: The output folder “takes” is not an approved media folder (output: {project / 'takes'})")

    def test_hard_coded_submit_refusals_are_named(self) -> None:
        base = dict(schema="studio.generation-request/1", provider_id="comfyui-local", args={"prompt": "p"})
        wrong_target = self.api.SubmitRequest(**base, target_id="foreign-target", client_request_id="w11-named-2")
        result = asyncio.run(self.api._v4_submit_route(wrong_target))
        self.assertEqual(result, {"error": "This provider does not offer that model", "reason_code": "unknown_target"})
        no_id = self.api.SubmitRequest(**base, target_id="minimax-h3-t2v", client_request_id="")
        result = asyncio.run(self.api._v4_submit_route(no_id))
        self.assertEqual(result, {"error": "Each take needs an id", "reason_code": "request_id_missing"})  # p12-shl

    def test_media_routes_without_schema_name_the_missing_field(self) -> None:
        app = FastAPI()
        app.include_router(self.api.router)

        async def post(path: str, body: dict) -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)

        for path in ("/media/feed", "/media/marks/read"):
            with self.subTest(path=path):
                response = asyncio.run(post(path, {"owner_scope": "film_owner:scratch"}))
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json(), {"error": {"code": "invalid_request", "field": "schema",
                                                             "message": "The field schema is missing or invalid"}})


if __name__ == "__main__":
    unittest.main(verbosity=2)
