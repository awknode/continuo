"""Style browser routes (package 6): search, detail, thumbs, project categories."""
from __future__ import annotations

import asyncio
import gzip
import io
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

WEBP = b"RIFF\x1a\x00\x00\x00WEBPVP8 " + b"\x00" * 14


class StyleRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.styles = cls.api._styles_module
        cls.boards = cls.styles.boards
        cls.index = cls.boards.load_index()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.home = self.root / "hermes-home"
        self.home.mkdir()
        self.projects = self.root / "projects"
        self.projects.mkdir()
        self.recent = self.api.studio_core.RecentProjectStore(hermes_home=self.home)
        for patch in (
            mock.patch.object(self.api, "_active_hermes_home", return_value=self.home),
            mock.patch.object(self.api, "_recent_project_store_factory", return_value=self.recent),
            mock.patch.object(self.api, "_project_store_factory", return_value=self.recent.project_store),
            mock.patch.object(self.api, "_image_film_root", return_value=mock.Mock()),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        self.fetched: list[str] = []

    def post(self, path: str, payload: object, router=None):
        app = FastAPI()
        app.include_router(router or self.api.router)

        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=payload)

        return asyncio.run(call())

    def project(self, name: str = "ProjectA") -> str:
        directory = self.projects / name
        directory.mkdir()
        created = asyncio.run(self.api.projects_create(self.api.ProjectCreateRequest(directory=str(directory), name=name)))
        return created["project"]["project_id"]

    def thumb_router(self, fetch):
        return self.styles.create_style_router(
            hermes_home=lambda: self.home,
            state_root=lambda parent, *parts: self.api.state_root(parent, *parts),
            require_project=lambda project_id: None,
            fetch_thumb=fetch,
        )

    # ---- index and search ----------------------------------------------------
    def test_bundled_index_has_every_board_once_with_a_preview_path(self) -> None:
        boards = self.index["boards"]
        self.assertEqual(len(boards), 3549)
        self.assertEqual(len({board["id"] for board in boards}), 3549)
        self.assertTrue(all(self.boards.thumb_url(board) for board in boards))
        self.assertTrue(all(url.startswith("https://optim-images.krea.ai/") and url.endswith("-256.webp")
                            for url in map(self.boards.thumb_url, boards)))

    def test_empty_query_lists_the_whole_catalog_in_title_order(self) -> None:
        response = self.post("/styles/search", {"query": ""})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["total"], 3549)
        self.assertEqual(body["catalog_total"], 3549)
        titles = [item["title"].lower() for item in body["items"]]
        self.assertEqual(titles, sorted(titles))
        self.assertEqual(set(body["items"][0]), {"id", "title"})

    def test_search_requires_every_word_and_ranks_title_hits_first(self) -> None:
        body = self.post("/styles/search", {"query": "noir film"}).json()
        self.assertGreater(body["total"], 0)
        self.assertLess(body["total"], 3549)
        first = self.index["by_id"][body["items"][0]["id"]]
        self.assertIn("noir", first["title"].lower())
        for item in body["items"]:
            board = self.index["by_id"][item["id"]]
            text = " ".join(board["_search"].values())
            self.assertIn("noir", text)
            self.assertIn("film", text)
        self.assertEqual(self.post("/styles/search", {"query": "zzqqxxnotaword"}).json()["total"], 0)

    def test_search_rejects_oversized_or_mistyped_requests_finitely(self) -> None:
        for payload in ({"query": "x" * 201}, {"query": 5}, {"limit": 0}, {"limit": 4001}):
            response = self.post("/styles/search", payload)
            self.assertEqual(response.status_code, 422, payload)
            self.assertEqual(response.json(), {"error": {"code": "invalid_style_request", "message": "Style request is invalid"}})

    # ---- detail: style text only ---------------------------------------------
    def test_detail_style_is_treatment_only_without_subjects(self) -> None:
        subjects = ("woman", "man ", "girl", "person", "people", "figure", "child", "animal", "building")
        for board in self.index["boards"][::37]:
            body = self.post("/styles/detail", {"id": board["id"]}).json()
            self.assertEqual(body["id"], board["id"])
            self.assertTrue(body["style"])
            low = " " + body["style"].lower()
            for word in subjects:
                self.assertNotIn(" " + word, low, (board["title"], body["style"]))

    def test_detail_unknown_and_malformed_ids(self) -> None:
        unknown = self.post("/styles/detail", {"id": "00000000-0000-0000-0000-000000000000"})
        self.assertEqual(unknown.status_code, 404)
        self.assertEqual(unknown.json()["error"]["code"], "style_unknown")
        for bad in ("../../etc/passwd", "ABCDEF00-0000-0000-0000-000000000000", ""):
            self.assertEqual(self.post("/styles/detail", {"id": bad}).status_code, 422)

    # ---- thumbnails ------------------------------------------------------------
    def test_thumbs_fetch_once_then_serve_from_the_confined_cache(self) -> None:
        ids = [board["id"] for board in self.index["boards"][:3]]

        def fetch(url):
            self.fetched.append(url)
            return WEBP

        router = self.thumb_router(fetch)
        body = self.post("/styles/thumbs", {"ids": ids}, router).json()
        self.assertEqual(set(body["thumbs"]), set(ids))
        self.assertTrue(all(value.startswith("data:image/webp;base64,") for value in body["thumbs"].values()))
        self.assertEqual(len(self.fetched), 3)
        self.assertTrue(all(url.startswith("https://optim-images.krea.ai/") for url in self.fetched))
        cache = self.home / "plugin-data" / "film-suite" / "style-thumbs"
        self.assertEqual(sorted(path.name for path in cache.iterdir()), sorted(f"{i}-256.img" for i in ids))
        fresh = self.thumb_router(fetch)
        again = self.post("/styles/thumbs", {"ids": ids}, fresh).json()
        self.assertEqual(again, body)
        self.assertEqual(len(self.fetched), 3)

    def test_thumbs_refuse_non_images_and_unreachable_previews(self) -> None:
        board = self.index["boards"][5]["id"]
        html = self.post("/styles/thumbs", {"ids": [board]}, self.thumb_router(lambda url: b"<html>nope</html>")).json()
        self.assertEqual(html, {"thumbs": {board: None}})

        def down(url):
            raise OSError("offline")

        self.assertEqual(self.post("/styles/thumbs", {"ids": [board]}, self.thumb_router(down)).json(), {"thumbs": {board: None}})
        cache = self.home / "plugin-data" / "film-suite" / "style-thumbs"
        self.assertFalse(cache.exists() and any(cache.iterdir()))

    def test_thumbs_reject_traversal_ids_and_oversized_batches(self) -> None:
        router = self.thumb_router(lambda url: WEBP)
        self.assertEqual(self.post("/styles/thumbs", {"ids": ["../../x"]}, router).status_code, 422)
        self.assertEqual(self.post("/styles/thumbs", {"ids": [self.index["boards"][0]["id"]] * 61}, router).status_code, 422)
        self.assertEqual(self.post("/styles/thumbs", {"ids": []}, router).status_code, 422)

    def test_fetch_refuses_other_hosts(self) -> None:
        with self.assertRaises(self.boards.StyleBoardError):
            self.boards.fetch_thumb("https://example.com/a-256.webp")

    def test_thumb_cache_ignores_a_planted_symlink_or_oversized_file(self) -> None:
        board = self.index["boards"][9]
        cache_root = self.root / "cache"
        cache_root.mkdir()
        (cache_root / f"{board['id']}-256.img").write_bytes(b"\x00" * (self.boards.THUMB_MAX_BYTES + 10))
        calls = []
        cache = self.boards.ThumbCache(cache_root, lambda url: calls.append(url) or WEBP)
        self.assertTrue(cache.data_url(board).startswith("data:image/webp"))
        self.assertEqual(len(calls), 1)

    # ---- categories ------------------------------------------------------------
    def test_categories_create_rename_assign_delete_persist_per_project(self) -> None:
        first, second = self.project("One"), self.project("Two")
        a, b = self.index["boards"][0]["id"], self.index["boards"][1]["id"]
        empty = self.post("/styles/categories/read", {"project_id": first}).json()
        self.assertEqual(empty, {"revision": 0, "categories": []})
        created = self.post("/styles/categories/write", {"project_id": first, "expected_revision": 0,
                                                         "categories": [{"name": "  Night   exteriors ", "boards": [a, a, b]}]})
        self.assertEqual(created.status_code, 200)
        body = created.json()
        self.assertEqual(body["revision"], 1)
        category = body["categories"][0]
        self.assertEqual(category["name"], "Night exteriors")
        self.assertEqual(category["boards"], [a, b])
        self.assertRegex(category["id"], r"^cat_[0-9a-f]{12}$")
        renamed = self.post("/styles/categories/write", {"project_id": first, "expected_revision": 1,
                                                         "categories": [{"id": category["id"], "name": "Night", "boards": [b]}]}).json()
        self.assertEqual(renamed["categories"], [{"id": category["id"], "name": "Night", "boards": [b]}])
        self.assertEqual(self.post("/styles/categories/read", {"project_id": first}).json(), renamed)
        self.assertEqual(self.post("/styles/categories/read", {"project_id": second}).json(), {"revision": 0, "categories": []})
        deleted = self.post("/styles/categories/write", {"project_id": first, "expected_revision": 2, "categories": []}).json()
        self.assertEqual(deleted, {"revision": 3, "categories": []})
        stored = self.home / "plugin-data" / "film-suite" / "style-categories" / f"{first}.json"
        self.assertEqual(json.loads(stored.read_text(encoding="utf-8"))["revision"], 3)
        self.assertEqual([p.name for p in stored.parent.iterdir()], [stored.name])
        # The project folder itself is untouched by categories.
        self.assertFalse(any("style" in p.name for p in (self.projects / "One").rglob("*")))

    def test_categories_reject_stale_revision_duplicates_and_unknown_boards(self) -> None:
        project = self.project()
        ok = {"project_id": project, "expected_revision": 0, "categories": [{"name": "A", "boards": []}]}
        self.assertEqual(self.post("/styles/categories/write", ok).status_code, 200)
        stale = self.post("/styles/categories/write", ok)
        self.assertEqual((stale.status_code, stale.json()["error"]["code"]), (409, "style_categories_conflict"))
        dup = self.post("/styles/categories/write", {"project_id": project, "expected_revision": 1,
                                                     "categories": [{"name": "A"}, {"name": "a"}]})
        self.assertEqual((dup.status_code, dup.json()["error"]["code"]), (409, "style_category_exists"))
        unknown = self.post("/styles/categories/write", {"project_id": project, "expected_revision": 1,
                                                         "categories": [{"name": "B", "boards": ["00000000-0000-0000-0000-000000000000"]}]})
        self.assertEqual((unknown.status_code, unknown.json()["error"]["code"]), (404, "style_unknown"))
        for bad in ([{"name": ""}], [{"name": "x" * 61}], [{"name": "C", "boards": ["../x"]}], [{"name": "D", "path": "C:/"}]):
            response = self.post("/styles/categories/write", {"project_id": project, "expected_revision": 1, "categories": bad})
            self.assertEqual((response.status_code, response.json()["error"]["code"]), (422, "invalid_style_categories"), bad)
        self.assertEqual(self.post("/styles/categories/read", {"project_id": project}).json()["revision"], 1)

    def test_categories_need_a_known_project_and_never_take_a_directory(self) -> None:
        missing = self.post("/styles/categories/read", {"project_id": "prj_" + "0" * 32})
        self.assertEqual((missing.status_code, missing.json()["error"]["code"]), (404, "project_not_found"))
        self.assertEqual(self.post("/styles/categories/read", {"project_id": "../../x"}).status_code, 422)
        project = self.project()
        response = self.post("/styles/categories/read", {"project_id": project, "directory": str(self.root)})
        self.assertEqual(response.json(), {"revision": 0, "categories": []})
        self.assertNotIn(str(self.root), response.text)

    def test_corrupt_category_document_answers_unavailable_not_reset(self) -> None:
        project = self.project()
        self.post("/styles/categories/write", {"project_id": project, "expected_revision": 0, "categories": [{"name": "A"}]})
        stored = self.home / "plugin-data" / "film-suite" / "style-categories" / f"{project}.json"
        stored.write_bytes(b"{not json")
        response = self.post("/styles/categories/read", {"project_id": project})
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (503, "style_categories_unavailable"))
        write = self.post("/styles/categories/write", {"project_id": project, "expected_revision": 0, "categories": []})
        self.assertEqual(write.status_code, 503)
        self.assertEqual(stored.read_bytes(), b"{not json")

    def test_old_owned_temps_are_swept_and_foreign_files_kept(self) -> None:
        project = self.project()
        root = self.home / "plugin-data" / "film-suite" / "style-categories"
        root.mkdir(parents=True)
        old = root / (".cat-" + "a" * 32 + ".tmp")
        young = root / (".cat-" + "b" * 32 + ".tmp")
        foreign = root / "notes.txt"
        for path in (old, young, foreign):
            path.write_bytes(b"x")
        past = time.time() - 2 * 24 * 60 * 60
        os.utime(old, (past, past))
        self.post("/styles/categories/read", {"project_id": project})
        self.assertFalse(old.exists())
        self.assertTrue(young.exists() and foreign.exists())

    # ---- index build is reproducible ------------------------------------------
    def test_index_file_is_deterministic_gzip_of_sorted_json(self) -> None:
        packed = self.boards.INDEX_PATH.read_bytes()
        self.assertEqual(packed[4:8], b"\x00\x00\x00\x00")  # gzip mtime 0
        payload = json.loads(gzip.GzipFile(fileobj=io.BytesIO(packed)).read())
        self.assertEqual(payload["schema"], "studio.style-boards/1")
        self.assertEqual(payload["source"]["license"], "MIT")
        self.assertEqual(set(payload["boards"][0]), {"id", "title", "keywords", "axes", "prompt", "negative", "summary", "thumb"})


if __name__ == "__main__":
    unittest.main()
