"""Read-only Krea2 builder catalog route contract."""
import asyncio
import base64
import re
import unittest

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, private_builder_dir


class ImageBuilderCatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = load_repository_plugin_api()
        app = FastAPI()
        app.include_router(cls.api.router)
        cls.app = app

    def _with_private_catalog(self):
        """Serve the private overlay's builder folder (full presets) instead of the public, empty one."""
        folder = private_builder_dir()
        if folder is None:
            self.skipTest("needs the private Image Builder presets: set CONTINUO_PRIVATE_OVERLAY to the private overlay folder")
        from unittest import mock
        endpoint = next(r.endpoint for r in self.app.routes if getattr(r, "path", "") == "/projects/image-producer/catalog")
        namespace = endpoint.__globals__
        real, module_file = namespace["Path"], namespace["__file__"]

        class _RouteDir:  # Path(__file__).resolve().parent / "image_builder" -> the private folder
            parent = property(lambda self: self)

            def resolve(self):
                return self

            def __truediv__(self, other):
                return real(folder) if other == "image_builder" else real(module_file).resolve().parent / other

        def path(*args, **kwargs):
            return _RouteDir() if args and str(args[0]) == str(module_file) else real(*args, **kwargs)

        patcher = mock.patch.dict(namespace, {"Path": path})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_public_catalog_loads_empty(self):
        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test") as client:
                return await client.post("/projects/image-producer/catalog", json={"schema":"studio.image-producer-operation/1","kind":"image_producer_catalog"})
        response = asyncio.run(call())
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual((payload["schema"], payload["axes"], payload["options"]), ("studio.krea2-builder-catalog/1", [], []))

    def test_catalog_contains_axes_and_inline_tile_bytes(self):
        self._with_private_catalog()
        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test") as client:
                return await client.post("/projects/image-producer/catalog", json={"schema":"studio.image-producer-operation/1","kind":"image_producer_catalog"})
        response = asyncio.run(call())
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["schema"], "studio.krea2-builder-catalog/1")
        self.assertEqual(payload["axes"], ["character", "shot", "outfit", "scene", "style", "lora"])
        tiles = [item for item in payload["options"] if item.get("thumb_data_url")]
        self.assertGreaterEqual(len(tiles), 150)
        self.assertTrue(base64.b64decode(tiles[0]["thumb_data_url"].split(",",1)[1]).startswith(b"\xff\xd8"))
        self.assertNotIn("status", next(item for item in payload["options"] if str(item["key"]).startswith("nousgirl")))

    def test_catalog_labels_none_tiles_and_wording_flags(self):
        self._with_private_catalog()
        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test") as client:
                return await client.post("/projects/image-producer/catalog", json={"schema":"studio.image-producer-operation/1","kind":"image_producer_catalog"})
        options = asyncio.run(call()).json()["options"]
        by_key = {(item["axis"], item["key"]): item for item in options}
        # Display labels carry real umlauts; the source's ASCII spelling stays as source_label (the labels are the
        # artist's and live in the private overlay, so they are read by role here, never named).
        ascii_of = lambda text: text.translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue", "ß": "ss"}))
        umlauts = [item for item in options if re.search("[äöüÄÖÜß]", item["label"]) and item.get("source_label") and " · " not in item["label"]]
        self.assertGreaterEqual(len(umlauts), 5)
        for item in umlauts:
            self.assertEqual(ascii_of(item["label"]), item["source_label"], (item["axis"], item["key"]))
        # The two mascot blocks have distinct labels that say which block they are.
        mascot = [item["label"] for item in options if item["axis"] == "character" and str(item["key"]).startswith("nousgirl")]
        self.assertEqual(len(mascot), 2)
        self.assertEqual(len(set(mascot)), 2)
        self.assertTrue(all(" · " in label for label in mascot), mascot)
        # English names for the page come with the catalog (label_en), never from the renderer.
        self.assertGreaterEqual(sum(1 for item in options if item.get("label_en")), 50)
        self.assertTrue(all(item.get("label_en") != item["label"] for item in options if item.get("label_en")))
        for axis in ("character", "shot", "outfit", "scene", "style", "lora"):
            labels = [item["label"] for item in options if item["axis"] == axis]
            self.assertEqual(len(labels), len(set(labels)), axis)
        # One neutral tile first on every optional axis; Character has none.
        for axis in ("shot", "outfit", "scene", "style", "lora"):
            axis_options = [item for item in options if item["axis"] == axis]
            self.assertTrue(axis_options[0].get("neutral"), axis)
            self.assertEqual(sum(1 for item in axis_options if item.get("neutral")), 1, axis)
        self.assertFalse(any(item.get("neutral") for item in options if item["axis"] == "character"))
        # Nous Girl wording is flagged, never rewritten.
        shots = [item for item in options if item["axis"] == "shot" and item.get("text")]
        flagged = [item for item in shots if item.get("written_for_nous_girl")]
        self.assertTrue(flagged and all(re.search(r"\b(she|her|hers|herself)\b|\bhair\b", item["text"], re.I) for item in flagged))
        self.assertTrue(any(not item.get("written_for_nous_girl") for item in shots))

    def test_catalog_route_rejects_extra_fields(self):
        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test") as client:
                return await client.post("/projects/image-producer/catalog", json={"schema":"studio.image-producer-operation/1","kind":"image_producer_catalog","owner_scope":"film_owner:scratch"})
        self.assertEqual(asyncio.run(call()).status_code, 422)


if __name__ == "__main__":
    unittest.main()
