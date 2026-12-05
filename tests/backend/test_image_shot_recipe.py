"""The Script shot in an Image job's recipe (lane w6-link item 1).

An Image job started from the Script's "+ Frame" carries ``shot_id`` (the Script shot id,
``sh-xxxxxxxx``) in its ``studio.recipe/1`` record, written when the job is accepted. Keep reads
the shot from that record, never from the open window, and marks the kept picture
``shot:<id>`` in Media (the same mark "Assign to shot..." writes), so a reload between Generate and
Keep keeps the link. Real root, real ledger, real marks; only the provider is faked.
"""
from __future__ import annotations

import json
import secrets
import unittest

from tests.backend import test_image_render_spec_v2_routes as _base

SCHEMA, SCRATCH = _base.SCHEMA, _base.SCRATCH

_SHOT = "sh-0a1b2c3d"


class ImageShotRecipeTests(_base.RenderSpecV2RouteTests):
    # The base class's own cases run in their file; here only its real-root setUp is reused.
    test_run_of_four_publishes_four_pictures_each_keepable = None
    test_v2_file_choice_reaches_the_graph = None
    test_invalid_v2_is_refused_before_the_ledger = None
    test_v1_submit_answer_is_unchanged = None
    test_catalog_exposes_every_v2_limit = None

    def submit_shot(self, shot_id, seed=11, batch=1, op=None):
        spec = {**self.spec.default_spec_v2(seed, 1024, 1024), "batch_size": batch}
        body = {"schema": SCHEMA, "kind": "image_producer_submit", "owner_scope": SCRATCH,
                "operation_id": op or "imgop_" + secrets.token_hex(16), "prompt": "wide on the quay",
                "seed": seed, "width": 1024, "height": 1024, "render_spec": spec}
        if shot_id is not None:
            body["shot_id"] = shot_id
        return self.post("/projects/image-producer/submit", body)

    def publish(self, job_id):
        status = self.post("/projects/image-producer/status", {
            "schema": SCHEMA, "kind": "image_producer_status", "owner_scope": SCRATCH,
            "image_producer_job_id": job_id}).json()
        self.assertEqual(status["state"], "published", status)
        return status

    def keep(self, job_id, name):
        return self.post("/projects/image-producer/keep", {
            "schema": SCHEMA, "kind": "image_producer_keep", "owner_scope": SCRATCH,
            "image_producer_job_id": job_id, "name": name}).json()

    def marks(self):
        return self.post("/media/marks/read", {"schema": "studio.media-marks/1", "owner_scope": SCRATCH}).json()

    def test_recipe_round_trip_carries_the_shot_and_keep_assigns_it(self) -> None:
        body = self.submit_shot(_SHOT, batch=2).json()
        self.assertNotIn("error", body, body)
        jobs = [m["image_producer_job_id"] for m in body["run"]["jobs"]]
        # The recipe of every picture of the run names the shot (studio.recipe/1, read back by job id).
        for job_id in jobs:
            recipe = self.api._image_job_recipe_read(job_id)
            self.assertIsNotNone(recipe, job_id)
            self.assertEqual(recipe["schema"], "studio.recipe/1")
            self.assertEqual(recipe["job_id"], job_id)
            self.assertEqual(recipe["shot_id"], _SHOT)
            json.dumps(recipe)  # portable JSON, no paths
            self.assertNotIn(":\\", json.dumps(recipe))
        # The status answer names it too (what a reloaded page sees of the job).
        self.assertEqual(self.publish(jobs[1]).get("shot_id"), _SHOT)
        # "Reload": nothing of the window survives; Keep alone assigns the picture to the shot.
        kept = self.keep(jobs[1], "Wide quay")
        self.assertNotIn("error", kept, kept)
        self.assertEqual(kept.get("shot_id"), _SHOT)
        marks = self.marks()
        self.assertEqual(marks["items"].get(jobs[1], {}).get("tags"), ["shot:" + _SHOT], marks)
        self.assertNotIn(jobs[0], marks["items"])

    def test_keep_replaces_another_shot_tag_and_keeps_other_tags(self) -> None:
        body = self.submit_shot(_SHOT).json()
        job_id = body["image_producer_job_id"]
        self.publish(job_id)
        wrote = self.post("/media/marks/write", {"schema": "studio.media-marks/1", "owner_scope": SCRATCH, "expected_revision": 0,
                                                 "changes": [{"item_id": job_id, "tags": ["dawn", "shot:sh-ffffffff"]}]}).json()
        self.assertEqual(wrote["revision"], 1, wrote)
        self.assertEqual(self.keep(job_id, "Quay").get("shot_id"), _SHOT)
        self.assertEqual(self.marks()["items"][job_id]["tags"], ["dawn", "shot:" + _SHOT])

    def test_a_job_without_shot_has_none_and_keep_writes_no_mark(self) -> None:
        body = self.submit_shot(None).json()
        job_id = body["image_producer_job_id"]
        self.assertIsNone(self.api._image_job_recipe_read(job_id))
        self.assertNotIn("shot_id", self.publish(job_id))
        kept = self.keep(job_id, "Plain")
        self.assertNotIn("error", kept, kept)
        self.assertNotIn("shot_id", kept)
        self.assertEqual(self.marks()["items"], {})

    def test_replay_keeps_the_first_shot_and_a_bad_shot_is_refused(self) -> None:
        op = "imgop_" + secrets.token_hex(16)
        first = self.submit_shot(_SHOT, op=op).json()
        again = self.submit_shot(_SHOT, op=op).json()
        self.assertEqual(first["image_producer_job_id"], again["image_producer_job_id"])
        self.assertEqual(self.api._image_job_recipe_read(first["image_producer_job_id"])["shot_id"], _SHOT)
        for bad in ("shot", "sh-XYZ", "sh-0a1b2c3d4", "../sh-0a1b2c3d", 7):
            response = self.submit_shot(bad)
            self.assertEqual(response.status_code, 422, (bad, response.text))


if __name__ == "__main__":
    unittest.main()
