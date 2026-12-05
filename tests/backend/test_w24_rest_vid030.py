"""Lane w24-rest VID-030/VID-035 root: a take Hermes made (Contract 4, published by the backend) is a take WITH a file.

The artist's window (Install 129): continuo_media_feed listed both Hermes-made H3 takes with ``has_file: false`` while the
files exist in the project's output folder, and the Jobs popover read "Done · not loaded". A Contract-4 ledger row never
carries ``published_path`` (the file is the one its private operation record published, re-verified by size and sha256:
``_shoot_take_ledger``), so ``bool(record.published_path)`` was False for every V4 take, by hand or by Hermes. Now the
feed asks the same resolver Media's player and poster use. Reference: one source of truth for a take's file
(``_shoot_take`` already serves /media/feed/poster and the player). Red on 306caf0a.
"""
from __future__ import annotations

from unittest import mock

from tests.backend import test_p13b_med_publish_stamp as stamp


class HermesTakeHasItsFile(stamp.PublicationStampTests):
    def _feed(self, ops) -> dict:
        with mock.patch.object(self.api, "_private_ops", return_value=ops), \
                mock.patch.object(self.api, "_comfy_store", return_value=self.store):
            return self.post("/media/feed", {"schema": "studio.media-feed/1", "owner_scope": f"film_owner:{stamp._PROJECT_ID}",
                                              "include_rejected": True})

    def test_a_published_v4_take_lists_with_its_file(self) -> None:
        clip = self.clip()
        updated, ops = self.publish(stamp._TAKE, clip)
        self.assertEqual(updated.state, "ready")
        self.assertIsNone(updated.published_path, "a V4 row keeps its file in the operation record, not the ledger")
        feed = self._feed(ops)
        self.assertIn("items", feed, feed)
        take = next(item for item in feed["items"] if item["item_id"] == stamp._TAKE)
        self.assertIs(take["has_file"], True, take)

    def test_a_v4_take_whose_file_is_gone_lists_without_it(self) -> None:
        clip = self.clip()
        _updated, ops = self.publish(stamp._TAKE, clip)
        clip.unlink()
        feed = self._feed(ops)
        self.assertIn("items", feed, feed)
        take = next(item for item in feed["items"] if item["item_id"] == stamp._TAKE)
        self.assertIs(take["has_file"], False, take)

