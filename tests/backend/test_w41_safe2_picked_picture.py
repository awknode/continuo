"""Lane w41-safe2 (VID-173): a keyframe picture the artist picks from a folder the project does not know is taken by
itself (copied in as an owned picture); its folder is never approved by that pick. ``picked`` reads exactly the one
file, only for the page, never inside a folder taken back in Hermes Settings > Plugins, never a share path.
"""
from __future__ import annotations

import os
from pathlib import Path
from unittest import mock

import numpy as np

from tests.backend.test_image_import import ROUTE, ImportRouteTests, _png, _tree


class PickedPictureTests(ImportRouteTests):
    async def test_a_picked_picture_outside_every_root_is_imported_alone(self) -> None:
        path = self.write("look.png", _png(self.pixels), self.outside)
        sibling = self.write("other.png", _png(np.zeros((8, 8, 3))), self.outside)
        loose_before = self.api._loose_work_folders().read()["approved_roots"]
        r = await self.http.post(ROUTE, json=self.body(path=str(path), picked=True))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["state"], "published")
        self.assertEqual(r.json()["imported"]["file_name"], "look.png")
        # Nothing was approved: the Loose-work list is unchanged, and the sibling in the same folder is still refused
        # on the ordinary path (the request's folders narrow to the approved one, as in test_outside_every_root_is_refused).
        self.assertEqual(self.api._loose_work_folders().read()["approved_roots"], loose_before)
        self.assertNotIn(str(self.outside), loose_before)
        r2 = await self.local(sibling)
        self.assertEqual((r2.status_code, r2.json()["error"]["code"]), (422, "path_refused"), r2.text)

    async def test_picked_is_refused_for_hermes_revoked_folders_and_shares(self) -> None:
        path = self.write("look.png", _png(self.pixels), self.outside)
        tree = _tree(self.home)
        token = self.api._FILM_CALLER.set("hermes")
        try:
            r = await self.http.post(ROUTE, json=self.body(path=str(path), picked=True))
        finally:
            self.api._FILM_CALLER.reset(token)
        self.assertEqual(r.status_code, 403, r.text)
        grants = mock.Mock(); grants.revoked.return_value = [str(self.outside)]
        with mock.patch.object(self.api, "_folder_grants", return_value=grants):
            r = await self.http.post(ROUTE, json=self.body(path=str(path), picked=True))
        self.assertEqual(r.status_code, 403, r.text)
        for text in ("\\\\server\\share\\look.png", "//server/share/look.png", "look.png", str(Path(self.outside) / "missing.png")):
            r = await self.http.post(ROUTE, json=self.body(path=text, picked=True))
            self.assertEqual(r.status_code, 422, text)
            self.assertIn(r.json()["error"]["code"], ("path_refused", "file_missing"), text)
        r = await self.http.post(ROUTE, json=self.body(path=str(self.write("note.png", b"not a picture at all", self.outside)), picked=True))
        self.assertEqual(r.status_code, 422, r.text)
        self.assertEqual(_tree(self.home), tree)


del ImportRouteTests
