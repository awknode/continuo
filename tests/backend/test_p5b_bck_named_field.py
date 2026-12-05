"""Lane p5b-bck item 4 (BCK-032): /media/feed and /media/marks/read without ``schema`` name the field.

The base answered the named field only when the router was mounted WITHOUT a prefix (the unit test's
FastAPI app). The real app mounts the plugin router under /api/plugins/film-suite, so the route's path
was the prefixed one, the exact-path match missed, and the answer fell back to
``invalid_project / Project request is invalid`` (P3 f3, RE47962). These tests mount the router the way
hermes_cli/web_server_dashboard.py does (prefix /api/plugins/film-suite) and also the way the plugin
host child does (no prefix).
"""
from __future__ import annotations

import asyncio
import unittest

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

NAMED = {"error": {"code": "invalid_request", "field": "schema", "message": "The field schema is missing or invalid"}}


class NamedSchemaFieldUnderTheAppPrefixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def post(self, prefix: str, path: str, body: dict) -> httpx.Response:
        app = FastAPI()
        if prefix:
            app.include_router(self.api.router, prefix=prefix)
        else:
            app.include_router(self.api.router)

        async def call() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(prefix + path, json=body)

        return asyncio.run(call())

    def test_missing_schema_is_named_under_the_desktop_mount_prefix(self) -> None:
        for path in ("/media/feed", "/media/marks/read"):
            for prefix in ("/api/plugins/film-suite", ""):
                with self.subTest(path=path, prefix=prefix):
                    response = self.post(prefix, path, {"owner_scope": "film_owner:scratch"})
                    self.assertEqual(response.status_code, 422)
                    self.assertEqual(response.json(), NAMED)

    def test_wrong_schema_value_is_named_too(self) -> None:
        for path in ("/media/feed", "/media/marks/read"):
            with self.subTest(path=path):
                response = self.post("/api/plugins/film-suite", path, {"schema": "nope/1", "owner_scope": "film_owner:scratch"})
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json(), NAMED)

    def test_other_project_routes_keep_the_finite_project_answer(self) -> None:
        # Only the two named routes changed: a project route's bad body stays invalid_project under the prefix.
        response = self.post("/api/plugins/film-suite", "/media/marks/write", {"owner_scope": "film_owner:scratch"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json(), {"error": {"code": "invalid_project", "message": "Project request is invalid"}})


if __name__ == "__main__":
    unittest.main(verbosity=2)
