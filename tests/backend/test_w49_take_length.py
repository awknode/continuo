"""VID-214: POST /generation/take-length and the Hermes tool continuo_take_length answer what a target renders.

The take of a wanted length is the shortest length the target can render that is not shorter than the wanted one, on
the target's own frame grid, with its canvas and frame rate. Every number comes from the target's own rules (for H3:
h3_conditioning.frame_lengths, effective_frames and canvas), never from a copy. For H3 that is any of its 16 grid
lengths (a 5.2 s shot is 141 frames, not the 158 of the next whole second), and ``args`` is the exact submit that
renders it. A second fake target with another grid (8k+1 frames at 16 fps) answers its own numbers through the same
code: the proof that the read holds no one model's numbers. Every call goes through the agent tool handler, which runs
the route in-process, so Hermes' answer is the route's.
"""
from __future__ import annotations

import asyncio
import json
import math
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

REF = "minimax-h3-references-v1"
SHOTS = (5.2, 6.0, 6.4, 7.96)
# The shots of the review and the take each becomes on H3's frame grid (frames needed = ceil(shot * 24)).
GRID_TAKES = {5.2: 141, 6.0: 158, 6.4: 158, 7.0: 175, 7.96: 192}


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture(scope="module")
def handlers(api):
    return load_tools().handlers_for(api)


def ask(handlers, **body):
    out = json.loads(asyncio.run(handlers["continuo_take_length"](body)))
    assert out["ok"], out
    return out["data"]


def test_the_references_take_is_the_shortest_grid_length_that_holds_the_shot(api, handlers):
    h3c = api._h3c_module
    grid = h3c.frame_lengths()
    for seconds, frames in GRID_TAKES.items():
        got = ask(handlers, target_id=REF, seconds=seconds, aspect="16:9")
        assert got["known"] is True and got["holds_shot"] is True, got
        assert got["frames"] == frames and frames in grid and frames >= seconds * 24, got
        # the shortest that holds it: the grid length before it is shorter than the shot
        assert grid.index(frames) == 0 or grid[grid.index(frames) - 1] < seconds * 24
        assert got["seconds"] == round(frames / 24, 3) and got["fps"] == 24
        assert (got["width"], got["height"]) == h3c.canvas("16:9 (Widescreen)", got["megapixels"]) == (864, 480)
        assert got["aspect_ratio"] == "16:9 (Widescreen)" and got["length_unit"] == "frames"
        # the exact submit: the whole second it goes with and the frames (explicit also when the second alone renders them)
        second = h3c.duration_for_frames(frames)
        assert got["duration_seconds"] == second and got["args"] == {"duration_seconds": second, "frames": frames}
    five = ask(handlers, target_id=REF, seconds=5.2, aspect="16:9")
    assert five["args"] == {"duration_seconds": 6, "frames": 141} and five["seconds"] == 5.875
    assert five["note"] == ("The shot is 5.2 s; the take is 5.88 s (141 frames), the shortest length MiniMax H3 · References "
                            "renders that holds the whole shot.")
    # the limit is the model's grid in words; no sentence calls the whole second the model's limit
    assert five["limit"] == ("MiniMax H3 · References renders a take of 107 to 362 frames at 24 fps, on its grid of every 17 "
                             "frames (107, 124, 141 … 362); a take is one of those lengths. Its length setting is a whole "
                             "second; the take's frames are sent next to it (args).")
    for got in (five, ask(handlers, target_id=REF, seconds=6.4, aspect="16:9")):
        assert "whole seconds only" not in got["note"] + got["limit"] and "model's limit" not in got["limit"]


def test_an_exact_take_has_no_note_and_the_aspect_and_size_are_the_targets(api, handlers):
    h3c = api._h3c_module
    eight = ask(handlers, target_id=REF, seconds=8, aspect="16:9")
    assert (eight["duration_seconds"], eight["frames"], eight["note"], eight["args"]) == (8, 192, "", {"duration_seconds": 8, "frames": 192})
    tall = ask(handlers, target_id=REF, seconds=6, aspect="9:16", megapixels=1.0)
    assert tall["aspect_ratio"] == "9:16 (Portrait Widescreen)" and tall["megapixels"] == 1.0
    assert (tall["width"], tall["height"]) == h3c.canvas("9:16 (Portrait Widescreen)", 1.0)
    odd = ask(handlers, target_id=REF, seconds=6.4, aspect="4:3")
    assert odd["aspect_ratio"] == "4:3 (Standard)" and (odd["width"], odd["height"]) == h3c.canvas("4:3 (Standard)", odd["megapixels"])


def test_a_shot_outside_the_models_range_says_so_in_words(handlers):
    long = ask(handlers, target_id=REF, seconds=20, aspect="9:16")
    assert long["holds_shot"] is False and long["duration_seconds"] == 15 and long["frames"] == 362
    assert long["note"] == ("The shot is 20 s; the longest take MiniMax H3 · References renders is 15.08 s (362 frames), "
                            "so the take ends 4.92 s before the shot does.")
    short = ask(handlers, target_id=REF, seconds=2.5, aspect="16:9")
    assert short["holds_shot"] is True and short["duration_seconds"] == 4 and short["frames"] == 107
    assert short["note"] == "The shot is 2.5 s; the shortest take MiniMax H3 · References renders is 4.46 s (107 frames)."


def test_every_target_with_a_length_answers_from_its_own_rules(api, handlers):
    h3x = api._h3x_module
    # Text to Video takes whole seconds only (its pinned graph sets seconds, no frame count): its take is the next one
    t2v = ask(handlers, target_id="minimax-h3-t2v", seconds=5.2, aspect="16:9")
    assert (t2v["duration_seconds"], t2v["frames"], t2v["fps"]) == (6, 158, 24) and t2v["width"] is None
    assert t2v["length_unit"] == "whole_seconds" and t2v["args"] == {"duration_seconds": 6}
    assert t2v["note"] == ("The shot is 5.2 s; the take is 6.58 s (158 frames, set as 6 s), the shortest length "
                           "MiniMax H3 · Text to Video renders that holds the whole shot.")
    assert t2v["canvas_note"] == "The engine sets the canvas from the aspect and size when it renders."
    extend = ask(handlers, target_id="minimax-h3-extend-mctx-v1", seconds=2.5)
    assert extend["frames"] == h3x.new_frames("extend", h3x.raw_frames("extend", extend["duration_seconds"])) >= 2.5 * 24
    assert extend["canvas_note"] == "A continuation keeps the canvas of the take it continues."


def test_an_unknown_target_or_a_bad_length_is_answered_in_words(handlers):
    nobody = ask(handlers, target_id="no-such-model", seconds=6)
    assert nobody == {"schema": "studio.take-length/1", "target_id": "no-such-model", "known": False, "reason_code": "take_target_unknown",
                      "message": "The length of a take on no-such-model cannot be worked out: no video model of that name is offered."}
    bad = ask(handlers, target_id=REF, seconds=-1)
    assert bad["reason_code"] == "take_length_invalid" and bad["message"] == "seconds must be a length in seconds above 0, for example 6.4."


def _fake_catalog(api, extra):
    real = api._generation_registry.catalog()
    providers = [dict(p, targets=list(p["targets"])) for p in real["providers"]]
    providers[0]["targets"].extend(extra)
    return {**real, "providers": providers}


FAKE = {"id": "fake-video-16fps-v1", "label": "Fake Video", "output": {"kind": "video", "fps": 16},
        "controls": [{"id": "duration_seconds", "kind": "integer", "min": 2, "max": 10, "step": 1, "default": 5},
                     {"id": "aspect_ratio", "kind": "select", "options": ["16:9", "1:1", "9:16"], "default": "16:9"}]}
FAKE_MANIFEST = {"capabilities": {
    "duration": {"min": 2, "max": 10, "request_type": "integer_seconds", "fps": 16,
                 "effective_frames": {"rule": "round_fps_then_align_modulo", "minimum_frames": 9, "modulus": 8, "remainder": 1}},
    "canvas": {"rule": "short_edge_multiple", "short_edge": 480, "multiple": 16}}}


def _grid_8k1(seconds: int) -> int:
    base = max(9, round(seconds * 16))
    return base + ((1 - base) % 8)


def test_a_second_model_with_another_grid_gives_its_own_numbers_through_the_same_read(api, handlers):
    manifests = {FAKE["id"]: FAKE_MANIFEST}
    original = api._take_length_manifest
    with mock.patch.object(api._generation_registry, "catalog", return_value=_fake_catalog(api, [FAKE])), \
            mock.patch.object(api, "_take_length_manifest", side_effect=lambda tid: manifests.get(tid) or original(tid)):
        rows = {s: ask(handlers, target_id=FAKE["id"], seconds=s, aspect="16:9") for s in SHOTS}
        square = ask(handlers, target_id=FAKE["id"], seconds=6.4, aspect="1:1")
        h3 = ask(handlers, target_id=REF, seconds=6.4, aspect="16:9")
    for s, got in rows.items():
        setting = got["duration_seconds"]
        assert got["fps"] == 16 and got["frames"] == _grid_8k1(setting) and (got["frames"] - 1) % 8 == 0
        assert got["frames"] >= s * 16 and (setting == 2 or _grid_8k1(setting - 1) < s * 16), got
        assert got["seconds"] == round(got["frames"] / 16, 3)
        assert (got["width"], got["height"]) == (848, 480) and got["aspect_ratio"] == "16:9"
    assert [(rows[s]["duration_seconds"], rows[s]["frames"]) for s in SHOTS] == [(6, 97), (6, 97), (7, 113), (8, 129)]
    assert (square["width"], square["height"]) == (480, 480)
    assert "Fake Video sets its length in whole seconds from 2 to 10 s and renders 33 to 161 frames at 16 fps" in rows[5.2]["limit"]
    assert h3["frames"] == 158 and h3["fps"] == 24  # the H3 target keeps its own numbers beside the fake one


def test_a_target_without_length_rules_is_answered_in_words(api, handlers):
    no_rule = {**FAKE, "id": "fake-no-rule-v1", "label": "No Rule"}
    no_length = {**FAKE, "id": "fake-still-v1", "label": "Still Model", "controls": FAKE["controls"][1:]}
    original = api._take_length_manifest
    with mock.patch.object(api._generation_registry, "catalog", return_value=_fake_catalog(api, [no_rule, no_length])), \
            mock.patch.object(api, "_take_length_manifest", side_effect=lambda tid: None if tid.startswith("fake-") else original(tid)):
        a = ask(handlers, target_id="fake-no-rule-v1", seconds=6)
        b = ask(handlers, target_id="fake-still-v1", seconds=6)
    assert a["known"] is False and a["message"] == "The length of a take on No Rule cannot be worked out: its workflow states no frame rule."
    assert b["known"] is False and b["message"] == "The length of a take on Still Model cannot be worked out: it has no length setting."


def test_a_model_that_takes_fractions_of_a_second_gets_no_whole_second_note(api):
    tl = api._take_length_module
    rules = tl.TargetRules(fps=24, settings=[2 + i * 0.25 for i in range(25)], whole_seconds=False, frames_for=lambda s: int(math.ceil(s * 24)))
    got = tl.answer(rules, {"id": "x", "label": "Quarter Model"}, 5.2)
    assert got["duration_seconds"] == 5.25 and got["frames"] == 126 and got["length_unit"] == "seconds"
    assert got["note"] == "The shot is 5.2 s; the take is 5.25 s (126 frames, 5.25 s), the shortest length Quarter Model renders that holds the whole shot."
