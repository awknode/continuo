"""Media marks (rating, reject, clip keep, tags) and the library view of
``POST /media/feed`` (type x mark facets, search, sort, cursor pages).

Marks live per owner scope: a project in ``state/media-marks.json`` written
with expected_revision (ProjectStore.read/write_media_marks), No project in the
profile's private plugin data. ``/media/marks/write`` takes many items in one
call; a picture's Keep stays the Image keep route.
"""
from __future__ import annotations

import asyncio
import importlib
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_media_feed_route import MediaFeedRouteTests as _FeedBase
from tests.backend.test_jobs_list_route import _PROJECT_ID

_PACKAGE_NAME = "media_marks_studio_core_tests"
_SCHEMA = "studio.media-marks/1"
_IMG = "imgjob_" + "a" * 32
_CLIP = "studio:11111111-2222-3333-4444-555555555555"


def _load_project_store():
    root = Path(__file__).resolve().parents[2]
    package_dir = root / "backend" / "film-suite" / "dashboard" / "studio_core"
    for name in list(sys.modules):
        if name == _PACKAGE_NAME or name.startswith(_PACKAGE_NAME + "."):
            sys.modules.pop(name, None)
    spec = importlib.util.spec_from_file_location(_PACKAGE_NAME, package_dir / "__init__.py", submodule_search_locations=[str(package_dir)])
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return importlib.import_module(_PACKAGE_NAME + ".project_store"), importlib.import_module(_PACKAGE_NAME + ".path_boundary")


project_store, path_boundary = _load_project_store()


class ProjectStoreMediaMarksTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "home").mkdir()
        self.directory = root / "projects" / "one"
        self.directory.mkdir(parents=True)
        self.store = project_store.ProjectStore(hermes_home=root / "home")
        self.project_id = self.store.create_project(self.directory, "Project A")["project"]["project_id"]

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_absent_marks_read_empty_without_writing(self) -> None:
        before = sorted(p.name for p in (self.directory / "state").iterdir())
        self.assertEqual(self.store.read_media_marks(self.directory, project_id=self.project_id),
                         {"exists": False, "revision": 0, "updated_at": None, "items": {}})
        self.assertEqual(sorted(p.name for p in (self.directory / "state").iterdir()), before)

    def test_write_creates_then_replaces_with_revision_and_keeps_shoot_state(self) -> None:
        shoot = (self.directory / "state" / "shoot.json").read_bytes()
        first = self.store.write_media_marks(self.directory, project_id=self.project_id, expected_revision=0, items={_IMG: {"rating": 4}})
        self.assertEqual(first["revision"], 1)
        second = self.store.write_media_marks(self.directory, project_id=self.project_id, expected_revision=1, items={_IMG: {"rating": 5}, _CLIP: {"kept": True}})
        self.assertEqual(second["revision"], 2)
        read = self.store.read_media_marks(self.directory, project_id=self.project_id)
        self.assertEqual(read["items"], {_IMG: {"rating": 5}, _CLIP: {"kept": True}})
        on_disk = json.loads((self.directory / "state" / "media-marks.json").read_text(encoding="utf-8"))
        self.assertEqual((on_disk["schema"], on_disk["project_id"], on_disk["revision"]), (_SCHEMA, self.project_id, 2))
        self.assertEqual((self.directory / "state" / "shoot.json").read_bytes(), shoot, "marks never touch the Shoot state")
        self.assertFalse([p for p in (self.directory / "state").iterdir() if p.name.endswith(".tmp")])

    def test_stale_revision_conflicts_without_overwrite(self) -> None:
        self.store.write_media_marks(self.directory, project_id=self.project_id, expected_revision=0, items={_IMG: {"rating": 2}})
        for stale in (0, 2):
            with self.subTest(stale=stale), self.assertRaises(path_boundary.ProjectError) as caught:
                self.store.write_media_marks(self.directory, project_id=self.project_id, expected_revision=stale, items={})
            self.assertEqual(caught.exception.code, "project_conflict")
        self.assertEqual(self.store.read_media_marks(self.directory, project_id=self.project_id)["items"], {_IMG: {"rating": 2}})

    def test_other_project_id_and_damaged_file_fail_closed(self) -> None:
        with self.assertRaises(path_boundary.ProjectError) as caught:
            self.store.read_media_marks(self.directory, project_id="prj_" + "7" * 32)
        self.assertEqual(caught.exception.code, "project_scope_mismatch")
        (self.directory / "state" / "media-marks.json").write_text('{"schema":"studio.media-marks/1","revision":"x"}', encoding="utf-8")
        with self.assertRaises(path_boundary.ProjectError):
            self.store.read_media_marks(self.directory, project_id=self.project_id)


class MediaMarksRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        home = Path(self.tmp.name) / "home"
        home.mkdir()
        patch = mock.patch.object(self.api, "_active_hermes_home", return_value=home)
        patch.start()
        self.addCleanup(patch.stop)

    def post(self, path: str, body: dict) -> httpx.Response:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)

        return asyncio.run(call())

    def read(self, scope: str = "film_owner:scratch") -> dict:
        return self.post("/media/marks/read", {"schema": _SCHEMA, "owner_scope": scope}).json()

    def write(self, revision: int, changes: list, scope: str = "film_owner:scratch") -> httpx.Response:
        return self.post("/media/marks/write", {"schema": _SCHEMA, "owner_scope": scope, "expected_revision": revision, "changes": changes})

    def test_many_items_in_one_call_and_partial_changes(self) -> None:
        self.assertEqual(self.read()["revision"], 0)
        first = self.write(0, [{"item_id": _IMG, "rating": 4, "tags": ["night", " Night ", "rain"]}, {"item_id": _CLIP, "kept": True, "rating": 2}])
        self.assertEqual(first.status_code, 200, first.text)
        body = first.json()
        self.assertEqual(body["revision"], 1)
        self.assertEqual(body["items"][_IMG], {"rating": 4, "tags": ["night", "rain"]})
        self.assertTrue(body["items"][_CLIP]["kept"])
        self.assertIsInstance(body["items"][_CLIP]["kept_at"], float)
        # A change names only the fields it sets; the rest stays.
        second = self.write(1, [{"item_id": _IMG, "rejected": True}]).json()
        self.assertEqual(second["items"][_IMG], {"rating": 4, "tags": ["night", "rain"], "rejected": True})
        # Clearing every field removes the entry (nothing is stored as an empty mark).
        third = self.write(2, [{"item_id": _IMG, "rating": 0, "rejected": False, "tags": []}, {"item_id": _CLIP, "kept": False, "rating": 0}]).json()
        self.assertEqual(third["items"], {})
        self.assertEqual(self.read()["revision"], 3)

    def test_stale_revision_is_a_conflict_and_changes_nothing(self) -> None:
        self.write(0, [{"item_id": _IMG, "rating": 3}])
        stale = self.write(0, [{"item_id": _IMG, "rating": 1}])
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()["error"]["code"], "media_marks_conflict")
        self.assertEqual(self.read()["items"][_IMG]["rating"], 3)

    def test_picture_keep_stays_with_image(self) -> None:
        response = self.write(0, [{"item_id": _IMG, "kept": True}])
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "picture_keep_is_image")
        self.assertEqual(self.read()["revision"], 0)

    def test_rejects_malformed_changes(self) -> None:
        for bad in (
            [{"item_id": "imgjob_xyz", "rating": 1}],
            [{"item_id": _IMG, "rating": 6}],
            [{"item_id": _IMG, "rating": True}],
            [{"item_id": _IMG, "tags": ["x" * 41]}],
            [{"item_id": _IMG, "colour": "red"}],
            [],
        ):
            with self.subTest(bad=bad):
                self.assertIn(self.write(0, bad).status_code, (400, 422))

    def test_project_scope_goes_through_the_project_store(self) -> None:
        calls = []

        class _Store:
            def read_media_marks(self, directory, *, project_id):
                calls.append(("read", directory, project_id))
                return {"exists": False, "revision": 0, "updated_at": None, "items": {}}

            def write_media_marks(self, directory, *, project_id, expected_revision, items):
                calls.append(("write", directory, project_id, expected_revision, items))
                return {"exists": True, "revision": expected_revision + 1, "updated_at": "t", "items": items}

        with mock.patch.object(self.api, "_recent_directory", return_value="D:/p"), \
                mock.patch.object(self.api, "_project_store_factory", return_value=_Store()):
            body = self.write(0, [{"item_id": _CLIP, "rating": 5}], scope="film_owner:" + _PROJECT_ID).json()
        self.assertEqual(body["revision"], 1)
        self.assertEqual(calls[-1][:4], ("write", "D:/p", _PROJECT_ID, 0))
        self.assertNotIn("D:/p", json.dumps(body), "the project folder never leaves the backend")


class MediaFeedLibraryViewTests(_FeedBase):
    """The feed answers the artist's view: facets, search, sort, pages."""

    def setUp(self) -> None:
        super().setUp()
        home = Path(self.tmp.name) / "home"
        home.mkdir()
        for patch in (mock.patch.object(self.api, "_active_hermes_home", return_value=home),
                      mock.patch.object(self.api, "_media_marks_project", return_value=None)):
            patch.start()
            self.addCleanup(patch.stop)

    def mark(self, changes: list) -> None:
        current = self.post("/media/marks/read", {"schema": _SCHEMA, "owner_scope": "film_owner:scratch"}).json()["revision"]
        response = self.post("/media/marks/write", {"schema": _SCHEMA, "owner_scope": "film_owner:scratch", "expected_revision": current, "changes": changes})
        self.assertEqual(response.status_code, 200, response.text)

    def library(self, n_images: int = 3, n_clips: int = 2) -> tuple[list[str], list[str]]:
        clips = []
        for i in range(n_clips):
            self.stores.clock[0] = 1_000.0 + i * 100
            clips.append(self.stores.video(f"c-{i}", f"clip {i} rooftop" if i == 0 else f"clip {i}", state="ready").studio_job_id)
        images = [self.published(f"op-{i}", f"picture {i}" + (" rooftop" if i == 1 else ""), digest="abcdef"[i])["image_producer_job_id"] for i in range(n_images)]
        return images, clips

    def ids(self, **over) -> list[str]:
        return [item["item_id"] for item in self.feed(**over)["items"]]

    def test_marks_are_merged_into_items(self) -> None:
        images, clips = self.library()
        self.mark([{"item_id": clips[0], "kept": True, "rating": 3, "tags": ["chase"]}, {"item_id": images[0], "rating": 5}])
        items = {i["item_id"]: i for i in self.feed()["items"]}
        self.assertTrue(items[clips[0]]["kept"])
        self.assertEqual((items[clips[0]]["rating"], items[clips[0]]["tags"]), (3, ["chase"]))
        self.assertEqual(items[images[0]]["rating"], 5)
        self.assertFalse(items[images[1]]["kept"])
        self.assertEqual((items[images[1]]["rating"], items[images[1]]["rejected"], items[images[1]]["tags"]), (0, False, []))

    def test_type_and_mark_combine_and_rejected_hide_by_default(self) -> None:
        images, clips = self.library()
        self.mark([{"item_id": clips[1], "kept": True}, {"item_id": images[2], "rejected": True}, {"item_id": images[0], "rating": 4}, {"item_id": clips[0], "rating": 2}])
        self.assertEqual(self.ids(kind="video", mark="kept"), [clips[1]], "kept videos: type x mark combine")
        self.assertNotIn(images[2], self.ids(), "rejected items are hidden by default")
        self.assertIn(images[2], self.ids(include_rejected=True))
        self.assertEqual(self.ids(mark="rejected"), [images[2]])
        self.assertEqual(set(self.ids(mark="rated", min_rating=2)), {images[0], clips[0]})
        self.assertEqual(self.ids(mark="rated", min_rating=3), [images[0]])
        counts = self.feed(mark="rated", min_rating=2)["counts"]
        self.assertEqual({k: counts[k] for k in ("all", "image", "video")}, {"all": 2, "image": 1, "video": 1}, "counts per type under the other facets")
        self.assertEqual({k: counts[k] for k in ("mark_any", "mark_kept", "mark_rated", "mark_rejected")},
                         {"mark_any": 4, "mark_kept": 1, "mark_rated": 2, "mark_rejected": 1}, "counts per mark under the other facets")
        self.assertEqual(self.feed(kind="video")["counts"]["mark_kept"], 1)
        self.assertEqual(self.feed(kind="video", mark="kept")["counts"]["everything"], 4, "everything = no type, no mark (rejected still hidden)")
        self.assertEqual(self.feed(kind="image")["counts"]["mark_kept"], 0)

    def test_search_over_prompt_name_and_tags(self) -> None:
        images, clips = self.library()
        self.mark([{"item_id": images[2], "tags": ["Rooftop set"]}])
        self.assertEqual(set(self.ids(query="ROOFTOP")), {images[1], clips[0], images[2]})
        self.assertEqual(self.ids(query="rooftop clip"), [clips[0]], "every word must match")
        self.assertEqual(self.ids(query="nothing-like-this"), [])

    def test_sorts_newest_oldest_rating_kept(self) -> None:
        images, clips = self.library(n_images=0, n_clips=4)
        newest = self.ids()
        self.assertEqual(newest, list(reversed(clips)))
        self.assertEqual(self.ids(sort="oldest"), clips)
        self.mark([{"item_id": clips[0], "rating": 5}, {"item_id": clips[2], "rating": 3}, {"item_id": clips[1], "kept": True}])
        self.assertEqual(self.ids(sort="rating"), [clips[0], clips[2], clips[3], clips[1]])
        self.assertEqual(self.ids(sort="kept")[0], clips[1])

    def test_cursor_pages_cover_everything_once_without_repeats(self) -> None:
        _, clips = self.library(n_images=0, n_clips=7)
        for sort in ("newest", "oldest", "rating"):
            with self.subTest(sort=sort):
                seen, before = [], None
                for _ in range(10):
                    body = self.feed(limit=3, sort=sort, **({"before": before} if before else {}))
                    seen += [i["item_id"] for i in body["items"]]
                    self.assertEqual(body["total"], 7)
                    if not body["has_more"]:
                        self.assertIsNone(body["next_before"])
                        break
                    before = body["next_before"]
                self.assertEqual(sorted(seen), sorted(clips))
                self.assertEqual(len(seen), len(set(seen)))

    def test_a_page_continues_after_its_last_item_even_if_that_item_left_the_view(self) -> None:
        _, clips = self.library(n_images=0, n_clips=5)
        first = self.feed(limit=2)
        last = first["items"][-1]["item_id"]
        self.mark([{"item_id": last, "rejected": True}])
        rest = [i["item_id"] for i in self.feed(limit=10, before=first["next_before"])["items"]]
        shown = [i["item_id"] for i in first["items"]]
        self.assertEqual(sorted(shown + rest), sorted(clips))
        self.assertFalse(set(shown) & set(rest))

    def test_bad_cursor_is_a_finite_error(self) -> None:
        self.library(n_images=0, n_clips=2)
        response = self.post("/media/feed", {"schema": "studio.media-feed/1", "owner_scope": "film_owner:" + _PROJECT_ID, "before": "not-a-cursor"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "media_cursor_invalid")
        newest = self.feed(limit=1)["next_before"]
        response = self.post("/media/feed", {"schema": "studio.media-feed/1", "owner_scope": "film_owner:" + _PROJECT_ID, "before": newest, "sort": "oldest"})
        self.assertEqual(response.status_code, 400, "a cursor belongs to one sort")

    def test_marks_unavailable_still_lists(self) -> None:
        images, _ = self.library(n_images=1, n_clips=0)
        with mock.patch.object(self.api, "_media_marks_read", side_effect=RuntimeError("down")):
            body = self.feed()
        self.assertEqual(body["marks"], "unavailable")
        self.assertEqual([i["item_id"] for i in body["items"]], images)

    def test_window_limited_reports_a_full_ledger_window(self) -> None:
        self.library(n_images=1, n_clips=1)
        self.assertFalse(self.feed()["window_limited"])
        with mock.patch.object(self.api, "_MEDIA_WINDOW", 1):
            self.assertTrue(self.feed()["window_limited"])

    # The base class's tests run again here with marks in place.


if __name__ == "__main__":
    unittest.main()
