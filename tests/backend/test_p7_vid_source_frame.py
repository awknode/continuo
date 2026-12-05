"""Lane p7-vid item 4 (VID-097): Continue from an artist-chosen frame of the take.

The OUT frame the artist picks in the IN window is sent as ``args.source_frame``.  Extend continues AFTER that
frame (the held 39-frame window ends just past it, snapped DOWN onto the 17-frame latent grid); Prepend leads INTO
it (the window starts at it, snapped UP).  The pinned graph receives ``take_from=at_frame`` + the frame; the answer
and the poll name the frame actually used (``continuation.source_frame``); a frame that leaves no whole window is
refused with ``source_frame_out_of_range``; the identity includes it; the take file is never trimmed; the seams
``place_with_parent`` reads follow from the new take's pin (the parent is cut at the used frame).
No ComfyUI: the client, the staging upload and release are faked (same harness as test_h3_continuation).
"""

from __future__ import annotations

import json
import unittest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_h3_continuation import BRI, EXT, PRE, ContinuationRouteTests, _args

ROOT = repository_root()


class SourceFrameModuleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.x = cls.api._h3x_module

    def test_args_accept_a_whole_source_frame_for_extend_and_prepend_only(self) -> None:
        for target in (EXT, PRE):
            with self.subTest(target=target):
                plan = self.x.validate_args(target, _args(source="C:/t/a.mp4", source_frame=60))
                self.assertEqual(plan["source_frame"], 60)
                self.assertIsNone(self.x.validate_args(target, _args(source="C:/t/a.mp4"))["source_frame"])
        for bad in (-1, 1.5, "60", True, None):
            with self.subTest(bad=bad), self.assertRaises(self.x.H3ContinuationError) as caught:
                self.x.validate_args(EXT, _args(source="C:/t/a.mp4", source_frame=bad))
            self.assertEqual(caught.exception.reason_code, "source_frame_out_of_range")
        with self.assertRaises(self.x.H3ContinuationError):
            self.x.validate_args(BRI, _args(duration_seconds=3, source="C:/t/a.mp4", target="C:/t/b.mp4", source_frame=60))

    def test_extend_snaps_down_and_prepend_snaps_up_onto_the_grid(self) -> None:
        root = {"delivered_frames": 124, "pinned_head_frames": 0, "pinned_tail_frames": 0}
        # extend after frame 60: the window would end at 61; (61 - 39) % 17 = 5 -> down to 56 (last parent frame 55)
        self.assertEqual(self.x.window_for(root, "tail", 60), ("at_frame", 56))
        self.assertEqual(self.x.used_source_frame(root, "tail", 60), 55)
        # on the grid already: after frame 55 -> ends at 56, no move
        self.assertEqual(self.x.window_for(root, "tail", 55), ("at_frame", 56))
        # the last frame of a take that ends on the grid is the plain tail
        on_grid = {"delivered_frames": 141, "pinned_head_frames": 0, "pinned_tail_frames": 0}
        self.assertEqual(self.x.window_for(on_grid, "tail", 140), ("tail", 0))
        self.assertEqual(self.x.used_source_frame(on_grid, "tail", 140), 140)
        # prepend into frame 30: the window would end at 69; (69 - 39) % 17 = 13 -> up to 73 (the parent resumes at 34)
        self.assertEqual(self.x.window_for(root, "head", 30), ("at_frame", 73))
        self.assertEqual(self.x.used_source_frame(root, "head", 30), 34)
        self.assertEqual(self.x.window_for(root, "head", 0), ("head", 0))
        # a continuation take (35 held head) keeps the grid relative to its own latents
        cont = {"delivered_frames": 150, "pinned_head_frames": 35, "pinned_tail_frames": 0}
        take_from, frame = self.x.window_for(cont, "tail", 100)
        self.assertEqual(take_from, "at_frame")
        self.assertEqual((35 + frame - 39) % 17, 0)
        self.assertLessEqual(frame, 101)
        self.assertGreater(frame, 101 - 17)

    def test_a_frame_without_room_for_the_window_is_refused_by_name(self) -> None:
        root = {"delivered_frames": 124, "pinned_head_frames": 0, "pinned_tail_frames": 0}
        for side, frame in (("tail", 20), ("tail", 124), ("tail", -1), ("head", 100), ("head", 124)):
            with self.subTest(side=side, frame=frame), self.assertRaises(self.x.H3ContinuationError) as caught:
                self.x.window_for(root, side, frame)
            self.assertEqual(caught.exception.reason_code, "source_frame_out_of_range")
        self.assertIn("source_frame_out_of_range", self.api.V4_ROUTE_REASON_CODES)

    def test_compiled_graph_takes_the_window_at_the_frame(self) -> None:
        for target, side_frame, want in ((EXT, 60, ("at_frame", 56)), (PRE, 30, ("at_frame", 73))):
            with self.subTest(target=target):
                profile = self.x.load_profile(target, ROOT / "workflows")
                plan = self.x.validate_args(target, _args(source="C:/t/a.mp4", source_frame=side_frame))
                facts = [{"self_id": "a" * 64, "role": "source", "width": 960, "height": 544, "delivered_frames": 124,
                          "pinned_head_frames": 0, "pinned_tail_frames": 0}]
                compiled = self.x.compile_request(graph=profile.graph, manifest=profile.manifest, plan=plan, facts=facts,
                                                  staged=["studio-h3/staged/x_0.mp4"])
                g = compiled["graph"]
                self.assertEqual((g["50"]["inputs"]["take_from"], g["50"]["inputs"]["take_from_frame"]), want)
                used = 55 if target == EXT else 34
                self.assertEqual(compiled["continuation"]["source_frame"], used)
                changed = {(nid, key) for nid, node in g.items() for key, value in node["inputs"].items() if profile.graph[nid]["inputs"].get(key) != value}
                declared = {(p.split("/")[1], p.split("/")[3]) for p in profile.manifest["mutable_json_pointers"]}
                self.assertLessEqual(changed, declared)
        # without a chosen frame the answer still names the frame used (the tail / head of the take)
        profile = self.x.load_profile(EXT, ROOT / "workflows")
        plan = self.x.validate_args(EXT, _args(source="C:/t/a.mp4"))
        compiled = self.x.compile_request(graph=profile.graph, manifest=profile.manifest, plan=plan,
                                          facts=[{"self_id": "a" * 64, "role": "source", "width": 960, "height": 544, "delivered_frames": 141,
                                                  "pinned_head_frames": 0, "pinned_tail_frames": 0}], staged=["studio-h3/staged/x_0.mp4"])
        self.assertEqual(compiled["continuation"]["source_frame"], 140)

    def test_seams_cut_the_parent_at_the_used_frame(self) -> None:
        # The node pack records the at_frame window as the new take's 'before' pin (source_start = window end - 39);
        # with the whole masked window held at its head the parent exits right after the used frame (exit exclusive).
        end = self.x.window_for({"delivered_frames": 124, "pinned_head_frames": 0, "pinned_tail_frames": 0}, "tail", 60)[1]
        pins = [{"source_id": "a" * 64, "source_kind": "clip", "source_start": end - 39, "source_frames": 39, "place": "before", "mode": "masked"}]
        seams = self.x.mctx.seams(pins, 39, 0)
        self.assertEqual(seams["exit"]["frame"], self.x.used_source_frame({"delivered_frames": 124}, "tail", 60) + 1)


class SourceFrameRouteTests(ContinuationRouteTests):
    """The /submit path with source_frame (inherits the faked ComfyUI of ContinuationRouteTests)."""

    def test_extend_from_a_chosen_frame_sends_at_frame_and_names_the_used_frame(self) -> None:
        # the fake takes are 141-frame sidecars (delivered=141); after frame 100 -> window ends at 90 + 17k <= 101 -> 90
        result = self.submit(EXT, _args(source=str(self.takes["a"]), source_frame=100), "cr-sf-ext")
        self.assertIn("details", result, result)
        graph = self.client.submit_bodies[0]["prompt"]
        self.assertEqual((graph["50"]["inputs"]["take_from"], graph["50"]["inputs"]["take_from_frame"]), ("at_frame", 90))
        self.assertEqual(result["details"]["continuation"]["source_frame"], 89)
        self.assertEqual(self.uploads[0][1], self.takes["a"].read_bytes())  # never trimmed: the pair still verifies
        row = self.api._comfy_store().get_scoped(studio_job_id=result["details"]["id"], expected_project_id=None, field_present=True)
        self.assertEqual(row.request["args"]["source_frame"], 100)  # the identity names the chosen frame
        self.assertNotIn(str(self.root), json.dumps(result))

    def test_the_same_request_with_another_frame_is_another_identity(self) -> None:
        # one active job per target (admission): compare the durable identities the submit path computes
        def identity(frame):
            request = self.api.SubmitRequest(schema="studio.generation-request/1", provider_id="comfyui-local", target_id=EXT,
                                             args=_args(source=str(self.takes["a"]), **({} if frame is None else {"source_frame": frame})),
                                             client_request_id="cr-same", save_to=str(self.out), requested_basename="take.mp4",
                                             approved_roots=[str(self.root)])
            _plan, ident, _resolved = self.api._h3x_prepare_request(request)
            return self.api._v4_request_identity(request, None, ident)[1]
        self.assertEqual(len({identity(None), identity(100), identity(120)}), 3)
        self.assertEqual(identity(100), identity(100))

    def test_a_frame_without_room_is_refused_before_the_ledger(self) -> None:
        from unittest import mock
        store = self.api._comfy_store()
        with mock.patch.object(store, "create_or_get_v4", wraps=store.create_or_get_v4) as create:
            result = self.submit(PRE, _args(source=str(self.takes["a"]), source_frame=130), "cr-sf-bad")
            create.assert_not_called()
        self.assertEqual(result["reason_code"], "source_frame_out_of_range")
        self.assertEqual((self.uploads, self.client.submit_bodies), ([], []))


del ContinuationRouteTests  # run the inherited base tests only in their own file

if __name__ == "__main__":
    unittest.main()
