"""Lane w1-h3: the H3 freeze check, the compiled camera field and finishing as its own operation.

No ComfyUI: the client, uploads and the take store are faked.  The fixture clips are made with
ffmpeg in the test (a still grey clip and a moving test pattern).
"""

from __future__ import annotations

import asyncio
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.p5_prj_roots_fixture import approve_for_test
from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root

ROOT = repository_root()


def _clip(path: Path, source: str, frames: int = 24) -> Path:
    subprocess.run([str(ffmpeg_path()), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", source,
                    "-frames:v", str(frames), "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)], check=True, timeout=120)
    return path


STILL = "color=c=gray:s=320x240:r=24"
MOVING = "testsrc2=s=320x240:r=24"


def _row(job: str, target: str = "minimax-h3-frames-v1", state: str = "ready"):
    return type("Row", (), {"provider_id": "comfyui-local", "target_id": target, "state": state, "studio_job_id": job,
                            "request": {"args": {"prompt": "p"}}})()


class FreezeCheckTests(unittest.TestCase):
    """Item 1: act + hold_end (fs-cam2 m2.py) stored with the take; a frozen take is marked, never hidden."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name)
        cls.still = _clip(base / "still.mp4", STILL)
        cls.moving = _clip(base / "moving.mp4", MOVING)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        approve_for_test(self, self.api, self.dir.name)  # lane p5-prj: the artist approved the test folder
        self.root = Path(self.dir.name) / "facts"
        patcher = mock.patch.object(self.api, "_h3_facts_root", return_value=self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def measure(self, row, clip: Path) -> dict:
        class Ops:
            def saved_path_for_receipt(self, operation):
                return str(clip)

        with mock.patch.object(self.api, "_private_ops", return_value=Ops()):
            asyncio.run(self.api._h3_measure_take(row, object()))
        return self.api._h3m_module.read_take_facts(self.root, row.studio_job_id) or {}

    def ask(self, rows, job):
        store = type("Store", (), {"list_recent": lambda self, project_id, limit: rows})()
        with mock.patch.object(self.api, "_comfy_store", return_value=store):
            return asyncio.run(self.api.h3_take_freeze_check(
                self.api.H3TakeLineageRequest(owner_scope="film_owner:scratch", studio_job_id=job)))

    def test_locked_camera_with_small_moving_region_is_not_frozen(self) -> None:
        clip = _clip(Path(self.dir.name) / 'local.mp4',
                     'color=c=gray:s=320x240:r=24[bg];color=c=white:s=24x24:r=24[patch];[bg][patch]overlay=x=120+20*sin(n/2):y=80')
        check = self.measure(_row('studio:' + 'a' * 32), clip)['freeze_check']
        self.assertLess(check['act'], 1.0)
        self.assertEqual(check['verdict'], 'moving', check)
        still = self.measure(_row('studio:' + 'b' * 32), self.still)['freeze_check']
        self.assertEqual(still['verdict'], 'frozen')
        self.assertEqual(still['advice'], 'Little motion: check the take')

    def test_hold_end_separates_a_still_from_a_moving_clip(self) -> None:
        m = self.api._h3m_module
        ffmpeg = ffmpeg_path()
        self.assertLess(m.hold_end(self.still, ffmpeg), 1.0)
        self.assertGreater(m.hold_end(self.moving, ffmpeg), 6.6)

    def test_published_still_take_is_stored_frozen_and_moving_take_moving(self) -> None:
        still_job, moving_job = "studio:" + "1" * 32, "studio:" + "2" * 32
        still = self.measure(_row(still_job), self.still)["freeze_check"]
        moving = self.measure(_row(moving_job), self.moving)["freeze_check"]
        self.assertEqual((still["verdict"], still["frozen"]), ("frozen", True))
        self.assertLess(still["act"], 1.0)
        self.assertLess(still["hold_end"], 6.6)
        self.assertEqual((moving["verdict"], moving["frozen"]), ("moving", False))
        self.assertGreater(moving["act"], 1.0)
        self.assertGreater(moving["hold_end"], 6.6)
        self.assertEqual(still["act_below"], 1.0)
        self.assertTrue(still["advice"])
        self.assertIsNone(moving["advice"])
        # The public receipt projection carries the verdict; a frozen take still lists.
        self.assertEqual(self.api._h3m_module.public_take_facts(self.api._h3m_module.read_take_facts(self.root, still_job))["freeze_check"]["verdict"], "frozen")

    def test_route_reads_the_stored_verdict_and_never_hides_a_frozen_take(self) -> None:
        frozen_job, moving_job, fresh = "studio:" + "3" * 32, "studio:" + "4" * 32, "studio:" + "5" * 32
        rows = [_row(frozen_job), _row(moving_job), _row(fresh)]
        self.measure(rows[0], self.still)
        self.measure(rows[1], self.moving)
        frozen = self.ask(rows, frozen_job)
        self.assertEqual((frozen["verdict"], frozen["frozen"], frozen["measured"]), ("frozen", True, True))
        self.assertEqual(self.ask(rows, moving_job)["verdict"], "moving")
        self.assertEqual((self.ask(rows, fresh)["verdict"], self.ask(rows, fresh)["measured"]), ("unmeasured", False))
        self.assertIn("error", self.ask(rows, "studio:" + "9" * 32))
        self.assertIn("error", self.ask([_row(frozen_job, state="running")], frozen_job))
        # Reading twice measures nothing new: the route is read-only.
        with mock.patch.object(self.api._h3m_module, "hold_end", side_effect=AssertionError("read-only")):
            self.assertEqual(self.ask(rows, frozen_job)["verdict"], "frozen")

    def test_an_already_measured_take_gains_its_verdict_once(self) -> None:
        job = "studio:" + "6" * 32
        self.api._h3m_module.merge_take_facts(self.root, job, {"motion_activity": 0.2, "frozen": True, "motion_state": "measured"})
        facts = self.measure(_row(job), self.still)
        self.assertEqual((facts["freeze_check"]["act"], facts["freeze_check"]["verdict"]), (0.2, "frozen"))
        with mock.patch.object(self.api._h3m_module, "hold_end", side_effect=AssertionError("measured twice")):
            self.measure(_row(job), self.still)

    def test_agent_tool_names_the_route(self) -> None:
        import importlib.util

        spec = importlib.util.spec_from_file_location("w1_agent_tools", ROOT / "backend" / "film-suite" / "agent_tools.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        names = {name: path for name, _method, path, _d in module.ROUTE_TOOLS}
        self.assertEqual(names.get("continuo_take_freeze_check"), "/generation/take/freeze-check")



# --------------------------------------------------------------------------- item 2: camera field

# SHA-256 of json.dumps(compile_h3_conditioning_request(...), sort_keys=True) computed with the
# d33efec h3_conditioning.py (scratch golden.py) for requests without camera: the compile must not move.
D33EFEC_COMPILES = {
    "frames_t2v": "ef1f783dd1b5df6ddaa74a988e4fe214b64099d444dda8d7470141decc5884ab",
    "frames_first_mid_last": "73680f8d3a14c8074162e158147401e6f3b1e3f1ecef1b23743c4bb9d2b97839",
    "frames_sound": "99f8490d065c533d18ced28590c239f35477c14550ffc99bf2c920b1342de8ab",
    "refs_image_clip": "1948406f95e459a22699d546aec1890d32dad1449cbcf36a76c7eae3ae4d8fd8",
    "refs_audio": "8585a9a4bdf6f7f60f29d79d134736fa7756355fadfc3ded6c5c90a99bee41eb",
}
FRAMES, REFS = "minimax-h3-frames-v1", "minimax-h3-references-v1"


# Lane p12-vid (VID-005): the H3 canvas is the official adapt_canvas size (nodes_minimax_h3.py:54-67); Draft
# (0.4, saved 0.5) at 16:9 is 864x480 where the older ResolutionSelector formula gave 960x544. The regression pins below
# guard everything else byte for byte: the new size is asserted, then the old size is put back before the comparison.
P12_DRAFT_16_9, P12_OLD_0_5_16_9 = (864, 480), (960, 544)


def _p12_old_canvas(test, compiled, graph_only=False):
    import copy as _copy
    out = _copy.deepcopy(compiled)
    graph = out if graph_only else out["graph"]
    test.assertEqual((graph["8"]["inputs"]["width"], graph["8"]["inputs"]["height"]), P12_DRAFT_16_9)
    graph["8"]["inputs"]["width"], graph["8"]["inputs"]["height"] = P12_OLD_0_5_16_9
    if not graph_only and "canvas" in out:
        test.assertEqual((out["canvas"]["width"], out["canvas"]["height"]), P12_DRAFT_16_9)
        out["canvas"] = {"width": P12_OLD_0_5_16_9[0], "height": P12_OLD_0_5_16_9[1]}
    return out


def _scalars(**overrides):
    args = {"prompt": "[Shot 1] A red kite rises over a beach at dusk.", "duration_seconds": 5, "seed": 777,
            "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5, "steps": 12, "sampler_name": "er_sde", "scheduler": "beta"}
    args.update(overrides)
    return args


def _h3c():
    import importlib.util
    import sys

    spec = importlib.util.spec_from_file_location("w1_h3c", ROOT / "backend" / "film-suite" / "dashboard" / "generation" / "h3_conditioning.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["w1_h3c"] = module
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop("w1_h3c", None)
    return module


class CameraCompileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.m = _h3c()
        cls.profiles = {t: cls.m.load_h3_profile(t, ROOT / "workflows") for t in (FRAMES, REFS)}

    def compile(self, target, args):
        plan = self.m.validate_args(target, args)
        media = {item["key"]: {"name": f"{'%064x' % i}.{'png' if item['kind'] == 'image' else 'mp4'} [temp]", "sha256": "%064x" % i}
                 for i, item in enumerate(self.m.media_items(plan), start=1)}
        profile = self.profiles[target]
        return self.m.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=args, media=media)

    def test_without_camera_every_compile_is_byte_identical_to_d33efec(self) -> None:
        import hashlib
        import json

        cases = {
            "frames_t2v": (FRAMES, _scalars()),
            "frames_first_mid_last": (FRAMES, _scalars(keyframes=[{"source": "C:/m/first.png", "frame": 0}, {"source": "C:/m/mid.png", "frame": 61},
                                                                  {"source": "C:/m/last.png", "frame": 123}])),
            "frames_sound": (FRAMES, _scalars(sound_track={"source": "C:/m/t.wav"})),
            "refs_image_clip": (REFS, _scalars(reference_images=["C:/m/a.png"], reference_videos=["C:/m/b.mp4"])),
            "refs_audio": (REFS, _scalars(reference_images=["C:/m/a.png"], reference_audios=[{"source": "C:/m/v.wav", "role": "voice_of", "subject": 1}])),
        }
        for name, (target, args) in cases.items():
            with self.subTest(name):
                digest = hashlib.sha256(json.dumps(_p12_old_canvas(self, self.compile(target, args)), sort_keys=True).encode()).hexdigest()
                self.assertEqual(digest, D33EFEC_COMPILES[name])

    def test_arc_with_keyframe_compiles_alignment_line_and_one_camera_sentence(self) -> None:
        args = _scalars(prompt="[Shot 1] Live-action, cinematic. A bronze statue in a town square. Nobody speaks.",
                        keyframes=[{"source": "C:/m/first.png", "frame": 0}], camera={"move": "arc_shot", "direction": "left"})
        for target in (FRAMES, REFS):
            with self.subTest(target):
                prompt = self.compile(target, args)["graph"]["8"]["inputs"]["prompt"]
                line = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n"
                if target == FRAMES:
                    self.assertTrue(prompt.startswith(line))
                else:  # w41 F11: on References <Picture 1> is a reference picture and the keyframe an unlabelled guide
                    self.assertTrue(prompt.startswith("[Shot 1] The camera performs an Arc Shot"), prompt)
                    self.assertNotIn("<Picture 1>", prompt)
                self.assertIn("[Shot 1] The camera performs an Arc Shot to the left with large amplitude at slow speed: the subject stays centred "
                              "and turns to show its right side;", prompt)
                self.assertTrue(prompt.endswith("Live-action, cinematic. A bronze statue in a town square. Nobody speaks."))
                self.assertEqual(prompt.count("The camera performs"), 1)
                self.assertNotRegex(prompt, r"\[(Arc|Push|Shake)")

    def test_alignment_line_only_with_a_keyframe(self) -> None:
        prompt = self.compile(FRAMES, _scalars(camera={"move": "push_in"}))["graph"]["8"]["inputs"]["prompt"]
        self.assertEqual(prompt, "[Shot 1] The camera performs a Push In with large amplitude at slow speed: the subject grows much larger; "
                                 "edge objects slide out of frame. A red kite rises over a beach at dusk.")
        guide_only = self.compile(FRAMES, _scalars(camera={"move": "push_in"}, keyframes=[{"source": "C:/m/mid.png", "frame": 61}]))
        self.assertNotIn("<Picture 1>", guide_only["graph"]["8"]["inputs"]["prompt"])
        self.assertEqual(self.compile(FRAMES, _scalars(camera={"move": "push_in"}))["requested"]["camera"],
                         {"move": "push_in", "amplitude": "large", "speed": "slow"})

    def test_shake_is_large_and_fast_only_and_the_vocabulary_is_closed(self) -> None:
        shake = self.compile(FRAMES, _scalars(camera={"move": "shake"}))["graph"]["8"]["inputs"]["prompt"]
        self.assertIn("a Shake with large amplitude at fast speed", shake)
        self.assertNotIn("small amplitude", shake)
        for camera in ({"move": "shake", "amplitude": "small"}, {"move": "shake", "speed": "slow"}, {"move": "orbit"},
                       {"move": "arc_shot"}, {"move": "arc_shot", "direction": "up"}, {"move": "push_in", "direction": "left"},
                       {"move": "push_in", "lens": "50mm"}, "push in", {"move": "push_in", "amplitude": "medium"}):
            with self.subTest(camera=camera), self.assertRaises(self.m.H3ConditioningError):
                self.m.validate_args(FRAMES, _scalars(camera=camera))

    def test_one_camera_term_per_shot(self) -> None:
        for prompt in ("[Shot 1] The camera performs a Push In. A kite.", "[Shot 1] [Arc Shot left] A kite.",
                       "[Shot 1] A kite. [Shot 2] A beach."):
            with self.subTest(prompt), self.assertRaises(self.m.H3ConditioningError):
                self.m.validate_args(FRAMES, _scalars(prompt=prompt, camera={"move": "push_in"}))


class CameraRouteTests(unittest.TestCase):
    """The compiled prompt is part of request identity: the same camera is the same request."""

    @classmethod
    def setUpClass(cls) -> None:
        from tests.backend.test_h3_conditioning import H3RouteTests

        cls.base = H3RouteTests
        H3RouteTests.setUpClass()

    def setUp(self) -> None:
        self.case = self.base("test_comfy_assets_dispatches_per_target")
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.api = self.case.api

    def submit(self, args, crid):
        return self.case._submit(FRAMES, args, crid)

    def test_same_camera_same_request_other_camera_other_request(self) -> None:
        keyed = [{"source": str(self.case.root / "first.png"), "frame": 0}]
        first = self.submit(_scalars(keyframes=keyed, camera={"move": "arc_shot", "direction": "left"}), "cr-cam")
        self.assertIn("details", first, first)
        # The same camera spelled with its defaults is the same request: an exact retry, no second submit.
        again = self.submit(_scalars(keyframes=keyed, camera={"move": "arc_shot", "direction": "left", "amplitude": "large", "speed": "slow"}), "cr-cam")
        self.assertEqual(again["details"]["id"], first["details"]["id"])
        self.assertEqual(len(self.case.client.submit_bodies), 1)
        sent = self.case.client.submit_bodies[0]["prompt"]["8"]["inputs"]["prompt"]
        self.assertIn("The camera performs an Arc Shot to the left", sent)
        row = self.api._comfy_store().get_scoped(studio_job_id=first["details"]["id"], expected_project_id=None, field_present=True)
        self.assertEqual(row.request["args"]["prompt_compiled"], sent)
        self.assertEqual(row.request["args"]["camera"], {"move": "arc_shot", "direction": "left", "amplitude": "large", "speed": "slow"})
        # Another camera under the same client request id is a different request: refused, never resubmitted.
        other = self.submit(_scalars(keyframes=keyed, camera={"move": "arc_shot", "direction": "right"}), "cr-cam")
        self.assertIn("error", other)
        self.assertEqual(len(self.case.client.submit_bodies), 1)

    def test_without_camera_the_stored_identity_has_no_camera_keys(self) -> None:
        result = self.submit(_scalars(), "cr-nocam")
        row = self.api._comfy_store().get_scoped(studio_job_id=result["details"]["id"], expected_project_id=None, field_present=True)
        self.assertNotIn("camera", row.request["args"])
        self.assertNotIn("prompt_compiled", row.request["args"])
        self.assertEqual(self.case.client.submit_bodies[0]["prompt"]["8"]["inputs"]["prompt"], _scalars()["prompt"])



# --------------------------------------------------------------------------- item 3: finishing

FIN = "minimax-h3-finish-v1"


def _h3f():
    import importlib.util

    spec = importlib.util.spec_from_file_location("w1_h3f", ROOT / "backend" / "film-suite" / "dashboard" / "generation" / "h3_finish.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


FACTS = {"self_id": "a" * 64, "width": 960, "height": 544, "delivered_frames": 124, "pinned_head_frames": 0}


class FinishCompileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.m = _h3f()
        cls.profile = cls.m.load_profile(ROOT / "workflows")

    def compile(self, upscale, rife, facts=FACTS):
        plan = self.m.validate_args({"take": "studio:" + "1" * 32, "upscale": upscale, "rife": rife})
        return self.m.compile_request(graph=self.profile.graph, manifest=self.profile.manifest, plan=plan, facts=facts,
                                      staged="studio-h3/staged/abc_0.mp4")

    def test_pinned_graph_carries_the_rc2_finishing_nodes(self) -> None:
        graph, manifest = self.profile.graph, self.profile.manifest
        up = graph["42"]["inputs"]
        self.assertEqual((graph["42"]["class_type"], up["mode"], up["mode.megapixels"], up["align"]), ("MinimaxH3LatentUpscaler3D", "megapixels", 1.5, 32))
        self.assertEqual(up["model_name"], "minimax_h3_latent_upscaler_3d_fp16.safetensors")
        self.assertEqual((graph["51"]["class_type"], graph["51"]["inputs"]["multiplier"]), ("FrameInterpolate", 2))
        self.assertEqual(graph["50"]["inputs"]["model_name"], "rife_v4.26.safetensors")
        self.assertEqual(graph["40"]["class_type"], "H3LoadMCtx")
        self.assertIn("needs_padding_fix", manifest["capabilities"]["stages"]["temporal"])
        # Built as its own pinned workflow: the frames / references graphs are not touched.
        for target in ("minimax-h3-frames-v1", "minimax-h3-references-v1"):
            text = (ROOT / "workflows" / target / "workflow-api.json").read_text(encoding="utf-8")
            self.assertNotIn("MinimaxH3LatentUpscaler3D", text)
            self.assertNotIn("FrameInterpolate", text)

    def test_each_switch_combination_keeps_only_its_stages(self) -> None:
        upscale = self.compile(True, False)
        rife = self.compile(False, True)
        both = self.compile(True, True)
        classes = lambda c: {n["class_type"] for n in c["graph"].values()}  # noqa: E731
        self.assertIn("MinimaxH3LatentUpscaler3D", classes(upscale))
        self.assertNotIn("FrameInterpolate", classes(upscale))
        self.assertEqual(upscale["graph"]["18"]["inputs"]["fps"], 24.0)
        self.assertEqual(upscale["finish"]["canvas"], {"width": 1664, "height": 960})
        self.assertEqual((upscale["finish"]["frames"], upscale["finish"]["fps"]), (124, 24))
        self.assertNotIn("MinimaxH3LatentUpscaler3D", classes(rife))
        self.assertEqual(rife["graph"]["15"]["inputs"]["samples"], ["40", 2])
        self.assertEqual((rife["finish"]["canvas"], rife["finish"]["frames"], rife["finish"]["fps"]), ({"width": 960, "height": 544}, 247, 48))
        self.assertEqual({"MinimaxH3LatentUpscaler3D", "FrameInterpolate"} - classes(both), set())
        self.assertEqual((both["finish"]["canvas"]["width"] % 32, both["finish"]["canvas"]["height"] % 32), (0, 0))
        for compiled in (upscale, rife, both):
            for node_id, node in compiled["graph"].items():
                for value in node["inputs"].values():
                    if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                        self.assertIn(value[0], compiled["graph"], node_id)
            self.assertEqual(compiled["graph"]["40"]["inputs"]["clip"], "studio-h3/staged/abc_0.mp4")
            self.assertEqual(compiled["finish"]["source"], "a" * 64)

    def test_a_continuation_take_is_cut_to_its_delivered_span(self) -> None:
        compiled = self.compile(False, True, {**FACTS, "pinned_head_frames": 35, "delivered_frames": 55})
        self.assertEqual((compiled["graph"]["44"]["inputs"]["batch_index"], compiled["graph"]["44"]["inputs"]["length"]), (35, 55))
        self.assertAlmostEqual(compiled["graph"]["45"]["inputs"]["start_index"], 35 / 24, places=5)
        self.assertEqual(compiled["finish"]["frames"], 109)

    def test_arguments_are_closed(self) -> None:
        for args in ({"take": "studio:" + "1" * 32, "upscale": False, "rife": False},
                     {"take": "C:/x/take.mp4", "upscale": True, "rife": False},
                     {"take": "studio:" + "1" * 32, "upscale": True},
                     {"take": "studio:" + "1" * 32, "upscale": True, "rife": False, "temporal": "2x"},
                     {"take": "studio:" + "1" * 32, "upscale": 1, "rife": False}):
            with self.subTest(args=args), self.assertRaises(self.m.H3FinishError):
                self.m.validate_args(args)

    def test_drifted_graph_is_refused(self) -> None:
        with self.assertRaises(self.m.H3FinishError):
            self.m.load_profile(ROOT / "workflows", pins={**self.m._PINS, "api_sha256": "0" * 64})


class FinishRouteTests(unittest.TestCase):
    """POST /generation/take/finish: a new take linked to its source; the source pair is never changed."""

    @classmethod
    def setUpClass(cls) -> None:
        from tests.backend.test_h3_conditioning import H3RouteTests

        cls.base = H3RouteTests
        H3RouteTests.setUpClass()

    def setUp(self) -> None:
        import hashlib
        import json
        import struct

        self.case = self.base("test_comfy_assets_dispatches_per_target")
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.api = self.case.api
        self.facts_root = Path(self.case.tmp.name) / "facts"
        patcher = mock.patch.object(self.api, "_h3_facts_root", return_value=self.facts_root)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.take = self.case.root / "take.mp4"
        _clip(self.take, MOVING)
        self.take_bytes = self.take.read_bytes()
        self_id = hashlib.sha256(self.take_bytes).hexdigest()
        meta = {"format": "mctx_v1", "self_id": self_id, "parent_id": "", "relation": "", "pins": "[]", "delivered_frames": "124",
                "raw_frames": "124", "pinned_head_frames": "0", "pinned_tail_frames": "0", "parent_join_frame": "0",
                "width": "960", "height": "544", "fps": "24"}
        body = json.dumps({"__metadata__": meta, "video": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}).encode()
        self.sidecar = self.take.with_name("take.mctx.safetensors")
        self.sidecar.write_bytes(struct.pack("<Q", len(body)) + body + b"\x00" * 4)
        self.sidecar_bytes = self.sidecar.read_bytes()
        self.staged: list[tuple[str, bytes]] = []

        def upload(data, name):
            self.staged.append((name, data))
            return f"studio-h3/staged/{name}"

        self.api._h3x_upload = upload
        self.addCleanup(setattr, self.api, "_h3x_upload", None)
        self.api._h3x_release = lambda paths: list(paths)
        self.addCleanup(setattr, self.api, "_h3x_release", None)
        # A ready local H3 take of this scope whose published file is the take above.
        self.source_job = "studio:" + "e" * 32
        row = type("Row", (), {"studio_job_id": self.source_job, "row_contract": 4, "provider_id": "comfyui-local",
                               "target_id": "minimax-h3-frames-v1", "state": "ready", "project_id": None})()
        self.rows = {self.source_job: row}
        real_read = self.api._read_ledger_row
        patcher = mock.patch.object(self.api, "_read_ledger_row", side_effect=lambda job: self.rows.get(job) or real_read(job))
        patcher.start()
        self.addCleanup(patcher.stop)
        real_ops = self.api._private_ops

        class Ops:
            def __init__(inner):
                inner.real = real_ops()

            def load_for_job(inner, r):
                return ("source", r.studio_job_id) if r.studio_job_id in self.rows else inner.real.load_for_job(r)

            def saved_path_for_receipt(inner, op):
                return str(self.take) if isinstance(op, tuple) and op[0] == "source" else inner.real.saved_path_for_receipt(op)

            def __getattr__(inner, name):
                return getattr(inner.real, name)

        patcher = mock.patch.object(self.api, "_private_ops", side_effect=lambda: Ops())
        patcher.start()
        self.addCleanup(patcher.stop)

    def finish(self, crid, **switches):
        request = self.api.H3TakeFinishRequest(client_request_id=crid, studio_job_id=self.source_job, save_to=str(self.case.out),
                                               requested_basename="finished.mp4", approved_roots=[str(self.case.root)], **switches)
        import asyncio as _asyncio

        return _asyncio.run(self.api.h3_take_finish(request))

    def test_finish_submits_the_pinned_graph_and_links_the_new_take(self) -> None:
        result = self.finish("cr-fin", upscale=True, rife=True)
        self.assertIn("details", result, result)
        self.assertEqual(result["details"]["target_id"], FIN)
        self.assertEqual(len(self.case.client.submit_bodies), 1)
        graph = self.case.client.submit_bodies[0]["prompt"]
        self.assertEqual(graph["42"]["class_type"], "MinimaxH3LatentUpscaler3D")
        self.assertEqual(graph["40"]["inputs"]["clip"], "studio-h3/staged/" + self.staged[0][0])
        self.assertEqual([data for _n, data in self.staged], [self.take_bytes, self.sidecar_bytes])
        facts = self.api._h3m_module.read_take_facts(self.facts_root, result["details"]["id"])
        self.assertEqual(facts["finish"]["source_job"], self.source_job)
        self.assertEqual((facts["finish"]["relation"], facts["finish"]["upscale"], facts["finish"]["rife"], facts["finish"]["fps"]),
                         ("finishes", True, True, 48))
        self.assertEqual(self.api._h3_public_facts(result["details"]["id"])["finish"]["source"], facts["finish"]["source"])
        # The source take and its sidecar are untouched; it gains no facts.
        self.assertEqual((self.take.read_bytes(), self.sidecar.read_bytes()), (self.take_bytes, self.sidecar_bytes))
        self.assertIsNone(self.api._h3m_module.read_take_facts(self.facts_root, self.source_job))
        row = self.api._comfy_store().get_scoped(studio_job_id=result["details"]["id"], expected_project_id=None, field_present=True)
        self.assertEqual(row.request["args"], {"take": self.source_job, "sha256": facts["finish"]["source"], "upscale": True, "rife": True})
        self.assertNotIn(str(self.case.root), row.request_json)

    def test_same_switches_are_the_same_request(self) -> None:
        first = self.finish("cr-fin2", upscale=False, rife=True)
        again = self.finish("cr-fin2", upscale=False, rife=True)
        self.assertEqual(first["details"]["id"], again["details"]["id"])
        self.assertEqual(len(self.case.client.submit_bodies), 1)
        self.assertIn("error", self.finish("cr-fin2", upscale=True, rife=True))
        self.assertEqual(len(self.case.client.submit_bodies), 1)

    def test_refusals_never_reach_the_ledger(self) -> None:
        store = self.api._comfy_store()
        with mock.patch.object(store, "create_or_get_v4", wraps=store.create_or_get_v4) as create:
            self.assertIn("error", self.finish("cr-off", upscale=False, rife=False))
            self.sidecar.unlink()
            self.assertIn("error", self.finish("cr-nopair", upscale=True))
            self.sidecar.write_bytes(self.sidecar_bytes)
            self.take.write_bytes(self.take_bytes + b"x")
            self.assertIn("error", self.finish("cr-changed", upscale=True))
            self.take.write_bytes(self.take_bytes)
            self.rows[self.source_job].state = "running"
            self.assertIn("error", self.finish("cr-running", upscale=True))
            create.assert_not_called()
        self.assertEqual(self.case.client.submit_bodies, [])

    def test_finish_is_an_operation_not_a_shoot_model(self) -> None:
        import asyncio as _asyncio

        catalog = _asyncio.run(self.api.generation_catalog())
        ids = [t["id"] for p in catalog["providers"] for t in p["targets"]]
        self.assertNotIn(FIN, ids)
        self.assertEqual(self.api._generation_registry.resolve("comfyui-local", FIN).target_id, FIN)

    def test_agent_tool_names_the_route(self) -> None:
        import importlib.util

        spec = importlib.util.spec_from_file_location("w1_agent_tools_f", ROOT / "backend" / "film-suite" / "agent_tools.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        names = {name: path for name, _method, path, _d in module.ROUTE_TOOLS}
        self.assertEqual(names.get("continuo_take_finish"), "/generation/take/finish")



class FinishHealthTests(unittest.TestCase):
    """The finish target's node-schema fingerprint holds the DynamicCombo child mode.megapixels (runtime_policy fix)."""

    def test_fingerprint_matches_the_pinned_fixture_and_reads_the_nested_megapixels(self) -> None:
        import importlib.util
        import json

        spec = importlib.util.spec_from_file_location("w1_rp", ROOT / "backend" / "film-suite" / "dashboard" / "generation" / "runtime_policy.py")
        rp = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(rp)
        info = json.loads((ROOT / "tests" / "backend" / "fixtures" / "h3" / "object_info_pinned_0.41.0.json").read_text(encoding="utf-8"))
        manifest = json.loads((ROOT / "workflows" / FIN / "manifest.json").read_text(encoding="utf-8"))
        graph = json.loads((ROOT / "workflows" / FIN / "workflow-api.json").read_text(encoding="utf-8"))
        self.assertEqual(rp.derive_fingerprint(graph, manifest, info), manifest["schema_fingerprint"])
        entry = manifest["schema_fingerprint"]["nodes"]["MinimaxH3LatentUpscaler3D"]["mode.megapixels"]
        self.assertEqual((entry["type"], entry["within"], entry["covers"]), ("FLOAT", ["mode", "megapixels"], [1.5, 1.5]))
        self.assertIsNone(rp.schema_problem(manifest["schema_fingerprint"], info))
        narrowed = json.loads(json.dumps(info))
        options = narrowed["MinimaxH3LatentUpscaler3D"]["input"]["required"]["mode"][1]["options"]
        next(o for o in options if o["key"] == "megapixels")["inputs"]["required"]["megapixels"][1]["max"] = 1.0
        self.assertEqual(rp.schema_problem(manifest["schema_fingerprint"], narrowed), ("MinimaxH3LatentUpscaler3D", "mode.megapixels", "range_narrowed"))

    def test_health_route_checks_the_finish_models(self) -> None:
        import asyncio as _asyncio

        from tests.backend import test_h3_runtime_policy as rpt

        api = load_repository_plugin_api()
        models = {**rpt.MODELS, "latent_upscale_models": ["minimax_h3_latent_upscaler_3d_fp16.safetensors"],
                  "frame_interpolation": ["rife_v4.26.safetensors"]}

        class Client(rpt.Client):
            async def models(self, folder):
                return list(models.get(folder, []))

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(api, "_comfy_job_store", api._comfy_job_store_module.JobStore(Path(tmp) / "jobs.sqlite3")):
            with mock.patch.object(api._comfy_client_module, "ComfyUIClient", return_value=Client()):
                ready = _asyncio.run(api.generation_health(api.GenerationHealthRequest(provider_id="comfyui-local", target_id=FIN)))
            del models["frame_interpolation"]
            with mock.patch.object(api._comfy_client_module, "ComfyUIClient", return_value=Client()):
                missing = _asyncio.run(api.generation_health(api.GenerationHealthRequest(provider_id="comfyui-local", target_id=FIN)))
        self.assertEqual((ready["state"], ready["reason_code"]), ("ready_static", None), ready)
        self.assertEqual((missing["state"], missing["reason_code"]), ("misconfigured", "missing_model"))


if __name__ == "__main__":
    unittest.main()
