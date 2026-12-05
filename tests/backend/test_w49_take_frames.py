"""VID-214: a local H3 Frames / References take can be any length on the model's own frame grid, not only a whole second.

The official node takes ``length`` as a frame count snapped up to 17k+5 (107, 124, 141, ... 362 frames at 24 fps).
Continuo's length control takes whole seconds 4 to 15 and reaches 12 of those 16 lengths; the other four (141, 209, 260,
311) are reached through ``frames`` next to ``duration_seconds``. A request without ``frames`` renders exactly what it
rendered before (same frames, same durable identity); an off-grid or out-of-range ``frames`` and a ``duration_seconds``
that does not go with it are refused in words, never moved. The recipe of a take records the frames it was rendered at.
"""
from __future__ import annotations

import asyncio
import json
import unittest

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools
import tests.backend.test_h3_conditioning as h3t
from tests.backend.test_h3_conditioning import FRAMES, REFS, WORKFLOWS, _load, _media_for, _scalars

GRID = [107, 124, 141, 158, 175, 192, 209, 226, 243, 260, 277, 294, 311, 328, 345, 362]
WHOLE = {4: 107, 5: 124, 6: 158, 7: 175, 8: 192, 9: 226, 10: 243, 11: 277, 12: 294, 13: 328, 14: 345, 15: 362}
# The durable identity of a whole-second References request, computed on the base before frames existed.
BASE_IDENTITY = "8f649bfdfa99da9a78133f1a9dda3058a27f5ae609bcdcd79f1d1e7d0123d965"


@pytest.fixture(scope="module")
def h3c():
    return _load("t_w49_take_frames", "h3_conditioning.py")


def test_the_model_grid_is_the_modules_and_every_length_has_its_whole_second(h3c):
    assert h3c.frame_lengths() == GRID
    assert {s: h3c.effective_frames(s) for s in range(4, 16)} == WHOLE
    # the whole second that goes with a length: the shortest whole second whose take holds it
    assert [h3c.duration_for_frames(f) for f in (107, 124, 141, 158, 209, 260, 311, 362)] == [4, 5, 6, 6, 9, 11, 13, 15]


@pytest.mark.parametrize("target", [FRAMES, REFS])
def test_a_grid_length_renders_exactly_those_frames(h3c, target):
    profile = h3c.load_h3_profile(target, WORKFLOWS)
    for frames in GRID:
        args = _scalars(duration_seconds=h3c.duration_for_frames(frames), frames=frames)
        plan = h3c.validate_args(target, args)
        compiled = h3c.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=args,
                                                       media=_media_for(h3c, args, target))
        assert plan["effective_frames"] == compiled["effective_frames"] == compiled["graph"]["8"]["inputs"]["length"] == frames
        assert abs(h3c.shot_seconds(plan) - frames / 24) < 1e-9


@pytest.mark.parametrize("target", [FRAMES, REFS])
def test_a_whole_second_request_renders_what_it_rendered_before(h3c, target):
    profile = h3c.load_h3_profile(target, WORKFLOWS)
    for seconds, frames in WHOLE.items():
        args = _scalars(duration_seconds=seconds)
        compiled = h3c.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=args,
                                                       media=_media_for(h3c, args, target))
        assert compiled["graph"]["8"]["inputs"]["length"] == compiled["effective_frames"] == frames
        # frames equal to the whole second's own take is the same graph
        same = _scalars(duration_seconds=seconds, frames=frames)
        assert h3c.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=same,
                                                   media=_media_for(h3c, same, target))["graph"] == compiled["graph"]


def test_an_off_grid_or_out_of_range_length_is_refused_in_words(h3c):
    words = "frames must be a length H3 renders: 107, 124, 141, 158, 175, 192, 209, 226, 243, 260, 277, 294, 311, 328, 345 or 362"
    for frames in (140, 125, 90, 379, 141.0, "141", True, None):
        with pytest.raises(h3c.H3ConditioningError) as refused:
            h3c.validate_args(REFS, _scalars(duration_seconds=6, frames=frames))
        assert str(refused.value) == words, frames
    with pytest.raises(h3c.H3ConditioningError) as wrong:
        h3c.validate_args(REFS, _scalars(duration_seconds=7, frames=141))
    assert str(wrong.value) == "frames 141 goes with duration_seconds 6, not 7"
    with pytest.raises(h3c.H3ConditioningError) as whole:
        h3c.validate_args(REFS, _scalars(duration_seconds=5.875))
    assert str(whole.value) == "duration_seconds must be a whole number from 4 to 15"


def test_a_whole_second_request_keeps_its_durable_identity_and_frames_make_another():
    ri = _load("t_w49_take_frames_identity", "request_identity.py")
    source = {"path": "a" * 64, "sha256": "b" * 64}
    args = {"prompt": "[Shot 1] A red kite rises over a beach at dusk.", "duration_seconds": 6, "seed": 777,
            "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5, "steps": 12, "sampler_name": "er_sde", "scheduler": "beta",
            "keyframes": [{"frame": 0, "source": source}]}
    whole = ri.build_comfy_request_identity(client_request_id="cr-1", target_id=REFS, args=args, key=b"k" * 32)
    assert whole.request_hash == BASE_IDENTITY
    grid = ri.build_comfy_request_identity(client_request_id="cr-1", target_id=REFS, args={**args, "frames": 141}, key=b"k" * 32)
    assert grid.request_hash != BASE_IDENTITY and json.loads(grid.request_json)["args"]["frames"] == 141
    with pytest.raises(ri.RequestIdentityError):
        ri.build_comfy_request_identity(client_request_id="cr-1", target_id=REFS, args={**args, "frames": "141"}, key=b"k" * 32)


class TakeFramesRouteTests(unittest.TestCase):
    """The submit route renders the grid length and records it; the whole-second take is unchanged."""

    # the H3 route fixture (approved folder, fake engine, ready health), taken over without collecting its tests here
    setUp = h3t.H3RouteTests.setUp
    _submit = h3t.H3RouteTests._submit

    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def test_the_route_sends_141_frames_for_a_grid_take(self) -> None:
        key = [{"source": str(self.root / "first.png"), "frame": 0}]
        # refused before the ledger: a keyframe past the take's last frame (140), and an off-grid length
        late = self._submit(REFS, _scalars(duration_seconds=6, frames=141, keyframes=[{"source": str(self.root / "first.png"), "frame": 141}]), "cr-w49-late")
        self.assertIn("error", late)
        off = self._submit(REFS, _scalars(duration_seconds=6, frames=140, keyframes=key), "cr-w49-140")
        self.assertIn("frames must be a length H3 renders", json.dumps(off))
        self.assertEqual(self.client.submit_bodies, [])
        grid = self._submit(REFS, _scalars(duration_seconds=6, frames=141, keyframes=key), "cr-w49-141")
        self.assertIn("details", grid, grid)
        self.assertEqual(len(self.client.submit_bodies), 1)
        self.assertEqual(self.client.submit_bodies[0]["prompt"]["8"]["inputs"]["length"], 141)
        self.assertEqual(grid["details"]["effective_frames"], 141)
        row = self.api._comfy_store().get_scoped(studio_job_id=grid["details"]["id"], expected_project_id=None, field_present=True)
        self.assertEqual(row.request["args"]["frames"], 141)

    def test_the_route_sends_158_frames_for_six_whole_seconds_as_before(self) -> None:
        whole = self._submit(REFS, _scalars(duration_seconds=6, keyframes=[{"source": str(self.root / "first.png"), "frame": 0}]), "cr-w49-158")
        self.assertIn("details", whole, whole)
        self.assertEqual(self.client.submit_bodies[0]["prompt"]["8"]["inputs"]["length"], 158)
        self.assertEqual(whole["details"]["effective_frames"], 158)

    def test_the_sound_check_measures_the_grid_take(self) -> None:
        import subprocess
        from tests.backend.helpers import ffmpeg_path

        subprocess.run([str(ffmpeg_path()), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=9",
                        str(self.root / "line.wav")], check=True, timeout=60)
        handler = load_tools().handlers_for(self.api)["continuo_h3_sound_check"]
        out = json.loads(asyncio.run(handler({"target_id": FRAMES, "approved_roots": [str(self.root)],
                                              "args": {"duration_seconds": 6, "frames": 141, "sound_track": {"source": str(self.root / "line.wav")}}})))
        self.assertTrue(out["ok"], out)
        self.assertEqual(out["data"]["shot_seconds"], round(141 / 24, 3))
        self.assertEqual(out["data"]["items"][0]["used_seconds"], round(141 / 24, 3))


def test_the_recipe_records_the_frames_the_take_was_rendered_at_and_brings_them_back(tmp_path):
    api = load_repository_plugin_api()
    entry = {"mode": "references_to_video", "providerId": "comfyui-local", "targetId": REFS, "clientRequestId": "uuid-141",
             "folder": str(tmp_path), "saveTo": str(tmp_path / "take.mp4"),
             "args": {"prompt": "p", "duration_seconds": 6, "frames": 141, "seed": 7, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5,
                      "steps": 12, "sampler_name": "er_sde", "scheduler": "beta"}}
    grid = api._recipe_envelope(entry, job_id="job-141")
    assert (grid["duration_seconds"], grid["effective_frames"], grid["entry"]["args"]["frames"]) == (6, 141, 141)
    # a whole-second recipe of this target keeps exactly the fields it had (its manifest names no editor template, so
    # the stamp has carried no frame count for it)
    whole = api._recipe_envelope({**entry, "args": {k: v for k, v in entry["args"].items() if k != "frames"}}, job_id="job-158")
    assert (whole["duration_seconds"], whole["effective_frames"]) == (6, None) and "frames" not in whole["entry"]["args"]
    # an off-grid number in a stored entry is never recorded as the take's frames, nor moved to a grid length
    odd = api._recipe_envelope({**entry, "args": {**entry["args"], "frames": 140}}, job_id="job-140")
    assert odd["effective_frames"] is None
