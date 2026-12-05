"""A7: a new private leaf must never open a second plugin id root.

The WP7 LoRA library resolved ``state_root(plugin-data, "lora-library")``
per leaf: the legacy leaf did not exist yet, so it chose
``plugin-data/film-suite/lora-library`` and created the Film Suite id root
beside the authoritative legacy id root (``LEGACY_ID``).  From then on every
whole-root resolution (``state_root(plugin-data)``) raised MigrationConflict,
so the style browser's thumbnails (and step history) failed with a 500.
"""
from __future__ import annotations

import asyncio
import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
WEBP = b"RIFF\x1a\x00\x00\x00WEBPVP8 " + b"\x00" * 14


def migration():
    path = ROOT / "backend/film-suite/dashboard/generation/legacy_plugin_migration.py"
    spec = importlib.util.spec_from_file_location("a7_migration_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# The legacy id comes from the migration module itself (F6 identity gate:
# no new literal mentions outside the inventoried files).
LEGACY = migration().LEGACY_ID


class LeafAuthorityTests(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)

    def test_new_leaf_follows_the_existing_legacy_root(self) -> None:
        mod = migration()
        (self.base / LEGACY / "style-thumbs").mkdir(parents=True)
        self.assertEqual(mod.state_root(self.base, "lora-library"), self.base / LEGACY / "lora-library")
        self.assertFalse((self.base / "film-suite").exists())
        # the whole root still resolves after the leaf was created
        (self.base / LEGACY / "lora-library").mkdir()
        self.assertEqual(mod.state_root(self.base), self.base / LEGACY)

    def test_engine_install_beside_the_legacy_root_is_not_a_second_state_tree(self) -> None:
        # Beat This! installs into <home>/film-suite/engines/beat-this. With the
        # artist's state still under the legacy id, the whole-root resolution raised
        # MigrationConflict and every project open failed with image_state_unavailable.
        mod = migration()
        (self.base / LEGACY / "receipt-key").mkdir(parents=True)
        (self.base / "film-suite" / "engines" / "beat-this").mkdir(parents=True)
        self.assertEqual(mod.state_root(self.base), self.base / LEGACY)
        self.assertEqual(mod.state_root(self.base, "receipt-key"), self.base / LEGACY / "receipt-key")
        self.assertEqual(mod.state_root(self.base, "new-leaf"), self.base / LEGACY / "new-leaf")
        # artist work beside the engines is still a conflict, never a silent pick
        (self.base / "film-suite" / "receipt-key").mkdir()
        with self.assertRaises(mod.MigrationConflict):
            mod.state_root(self.base)

    def test_new_profile_and_two_code_roots_keep_their_rule(self) -> None:
        mod = migration()
        self.assertEqual(mod.state_root(self.base, "x"), self.base / "film-suite" / "x")
        # plugins/: both id folders hold code; a leaf that exists nowhere goes to the current id
        for name in (LEGACY, "film-suite"):
            (self.base / name).mkdir()
            (self.base / name / "plugin.yaml").write_text("name: x\n")
        self.assertEqual(mod.state_root(self.base, "image-bridge"), self.base / "film-suite" / "image-bridge")
        (self.base / LEGACY / "image-bridge").mkdir()
        self.assertEqual(mod.state_root(self.base, "image-bridge"), self.base / LEGACY / "image-bridge")


class LegacyHomeRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.styles = cls.api._styles_module
        cls.index = cls.styles.boards.load_index()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name) / "home"
        self.legacy = self.home / "plugin-data" / LEGACY
        (self.legacy / "style-thumbs").mkdir(parents=True)
        self.board = self.index["boards"][0]["id"]
        (self.legacy / "style-thumbs" / f"{self.board}-256.img").write_bytes(WEBP)
        patch = mock.patch.object(self.api, "_active_hermes_home", return_value=self.home)
        patch.start()
        self.addCleanup(patch.stop)
        self.api._IMAGE_LORA_LIBRARIES.clear()
        self.addCleanup(self.api._IMAGE_LORA_LIBRARIES.clear)

    def thumbs(self):
        router = self.styles.create_style_router(
            hermes_home=lambda: self.home,
            state_root=lambda parent, *parts: self.api.state_root(parent, *parts),
            require_project=lambda project_id: None,
            fetch_thumb=lambda url: (_ for _ in ()).throw(AssertionError("network")),
        )
        app = FastAPI()
        app.include_router(router)

        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
                return await client.post("/styles/thumbs", json={"ids": [self.board]})
        return asyncio.run(call())

    def test_lora_cache_stays_in_the_legacy_root_and_style_thumbs_keep_loading(self) -> None:
        library = self.api._image_lora_library()
        self.assertEqual(library.root, self.legacy / "lora-library")
        library._dir()  # what the first LoRA list/thumb call does
        self.assertFalse((self.home / "plugin-data" / "film-suite").exists())
        response = self.thumbs()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["thumbs"][self.board].startswith("data:image/webp;base64,"))

    def test_style_thumbs_survive_a_stray_film_suite_root(self) -> None:
        # The live profile after the WP7 install: a stray cache-only id root.
        (self.home / "plugin-data" / "film-suite" / "lora-library").mkdir(parents=True)
        response = self.thumbs()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["thumbs"][self.board].startswith("data:image/webp;base64,"))


if __name__ == "__main__":
    unittest.main()
