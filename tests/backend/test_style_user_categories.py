"""WP8 ST1/ST2: per-user style categories with a built-in Favourites, and
thumbnails that are served from the disk cache without asking the network
again (a failed preview is not retried on every open)."""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

WEBP = b"RIFF\x1a\x00\x00\x00WEBPVP8 " + b"\x00" * 14
FAV = "cat_000000000000"


class StyleUserCategoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.styles = cls.api._styles_module
        cls.boards = cls.styles.boards
        cls.index = cls.boards.load_index()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name) / "hermes-home"
        self.home.mkdir()
        self.fetched: list[str] = []

    def router(self, fetch=None):
        def refuse(project_id):
            raise AssertionError("user categories must not need a project")

        return self.styles.create_style_router(
            hermes_home=lambda: self.home,
            state_root=lambda parent, *parts: self.api.state_root(parent, *parts),
            require_project=refuse,
            fetch_thumb=fetch or (lambda url: self.fetched.append(url) or WEBP),
        )

    def post(self, router, path: str, payload: object):
        app = FastAPI()
        app.include_router(router)

        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=payload)

        return asyncio.run(call())

    # ---- My categories -------------------------------------------------------
    def test_without_a_project_the_user_document_starts_with_favourites(self) -> None:
        body = self.post(self.router(), "/styles/categories/read", {}).json()
        self.assertEqual(body, {"revision": 0, "categories": [{"id": FAV, "name": "Favourites", "boards": []}]})
        # GET-style tolerance: unknown keys (the desktop adds ?profile=) are ignored.
        self.assertEqual(self.post(self.router(), "/styles/categories/read", {"profile": "default"}).json(), body)

    def test_user_categories_persist_per_user_and_keep_favourites(self) -> None:
        router = self.router()
        a, b = self.index["boards"][0]["id"], self.index["boards"][1]["id"]
        written = self.post(router, "/styles/categories/write", {
            "expected_revision": 0,
            "categories": [{"id": FAV, "name": "Favourites", "boards": [a]}, {"name": "Night", "boards": [b]}],
        })
        self.assertEqual(written.status_code, 200, written.text)
        body = written.json()
        self.assertEqual(body["revision"], 1)
        self.assertEqual(body["categories"][0], {"id": FAV, "name": "Favourites", "boards": [a]})
        self.assertEqual(body["categories"][1]["name"], "Night")
        stored = self.home / "plugin-data" / "film-suite" / "style-categories" / "user.json"
        self.assertEqual(json.loads(stored.read_text(encoding="utf-8"))["revision"], 1)
        self.assertEqual(self.post(self.router(), "/styles/categories/read", {}).json(), body)
        # Favourites cannot be dropped or renamed; it comes back unchanged first.
        again = self.post(router, "/styles/categories/write", {
            "expected_revision": 1, "categories": [{"id": body["categories"][1]["id"], "name": "Night", "boards": []}],
        }).json()
        self.assertEqual(again["categories"][0], {"id": FAV, "name": "Favourites", "boards": []})
        renamed = self.post(router, "/styles/categories/write", {
            "expected_revision": 2, "categories": [{"id": FAV, "name": "Loved", "boards": [b]}],
        }).json()
        self.assertEqual(renamed["categories"], [{"id": FAV, "name": "Favourites", "boards": [b]}])
        clash = self.post(router, "/styles/categories/write", {"expected_revision": 3, "categories": [{"name": "favourites"}]})
        self.assertEqual((clash.status_code, clash.json()["error"]["code"]), (409, "style_category_exists"))

    def test_project_categories_still_work_and_have_no_favourites(self) -> None:
        project = "prj_" + "a" * 32
        router = self.styles.create_style_router(
            hermes_home=lambda: self.home,
            state_root=lambda parent, *parts: self.api.state_root(parent, *parts),
            require_project=lambda project_id: None,
            fetch_thumb=lambda url: WEBP,
        )
        self.assertEqual(self.post(router, "/styles/categories/read", {"project_id": project}).json(), {"revision": 0, "categories": []})

    # ---- thumbnails: disk first, no refetch ------------------------------------
    def test_a_failed_preview_is_not_fetched_again_on_the_next_open(self) -> None:
        board = self.index["boards"][3]["id"]
        calls: list[str] = []

        def down(url):
            calls.append(url)
            raise OSError("offline")

        router = self.router(down)
        for _ in range(3):
            self.assertEqual(self.post(router, "/styles/thumbs", {"ids": [board]}).json(), {"thumbs": {board: None}})
        self.assertEqual(len(calls), 1)

    def test_a_cached_preview_is_served_from_disk_without_any_fetch(self) -> None:
        ids = [board["id"] for board in self.index["boards"][:4]]
        self.post(self.router(), "/styles/thumbs", {"ids": ids})
        self.assertEqual(len(self.fetched), 4)

        def never(url):
            raise AssertionError("a cached preview must not be fetched")

        body = self.post(self.router(never), "/styles/thumbs", {"ids": ids}).json()
        self.assertTrue(all(v and v.startswith("data:image/webp;base64,") for v in body["thumbs"].values()))

    def test_cached_only_answers_from_disk_and_leaves_uncached_ids_out(self) -> None:
        ids = [board["id"] for board in self.index["boards"][:3]]
        self.post(self.router(), "/styles/thumbs", {"ids": ids[:1]})
        self.fetched.clear()
        body = self.post(self.router(), "/styles/thumbs", {"ids": ids, "cached_only": True}).json()
        self.assertEqual(list(body["thumbs"]), ids[:1])
        self.assertEqual(self.fetched, [])

    def test_warm_job_fills_only_missing_previews_and_stops_at_its_limit(self) -> None:
        root = self.home / "thumbs"
        cache = self.boards.ThumbCache(root, lambda url: self.fetched.append(url) or WEBP)
        boards = self.index["boards"][:6]
        cache.data_url(boards[0])
        self.fetched.clear()
        report = cache.warm(self.index, [b["id"] for b in boards], limit=3)
        self.assertEqual(report, {"cached": 1, "fetched": 3, "missing": 0, "left": 2})
        self.assertEqual(len(self.fetched), 3)
        self.assertEqual(len(list(root.glob("*.img"))), 4)


if __name__ == "__main__":
    unittest.main()
