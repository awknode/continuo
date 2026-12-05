"""Lane w47-p3 (#8): the film export and OTIO read a split clip's move.part.

The two halves of a split push-in, rendered, give the same pictures as the unsplit clip (within the encoder's +-2 grey
levels, the bar the range test uses); a range from inside a part continues the original move; OTIO keeps ``part`` in
film_suite.frame and its frame_span names the original move's domain.
"""
from __future__ import annotations

import json

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.test_timeline_frame_export import FFMPEG, FFPROBE, PUSH, _clip, _count, _doc, _frames, env  # noqa: F401
from tests.backend.test_timeline_ops import _load

ops, schema, _document = _load()
SPLIT = 20


def _halves(frame=PUSH, at=SPLIT, whole=48):
    left, right = _clip("L", "imgjob_portrait", frame, at), _clip("R", "imgjob_portrait", frame, whole - at)
    left["frame"] = {**frame, "move": {**frame["move"], "part": {"at": 0, "of": whole}}}
    right["frame"] = {**frame, "move": {**frame["move"], "part": {"at": at, "of": whole}}}
    return left, right


def test_the_split_by_the_algebra_is_the_document_this_test_renders():
    state = _doc([_clip("c1", "imgjob_portrait", PUSH, 48)])["state"]
    for item in state["timelines"][0]["tracks"][0]["items"]:
        item.update({"source_rate": {"num": 24, "den": 1}, "anchors": {"in": None, "out": None},
                     "media_info": {"frames": None, "width": 1080, "height": 1920, "has_audio": False}})
    after, _ = ops.apply_op(state, {"op": "split", "at_frame": SPLIT})
    got = [i["frame"] for i in after["timelines"][0]["tracks"][0]["items"]]
    assert got == [h["frame"] for h in _halves()]


def test_both_halves_render_the_unsplit_push_in(env):
    whole = env["film"](_doc([_clip("push", "imgjob_portrait", PUSH, 48)]), "p3-whole")
    split = env["film"](_doc(list(_halves())), "p3-split")
    assert _count(split) == 48
    a, b = _frames(whole, 0, 48), _frames(split, 0, 48)
    assert np.abs(a - b).max() <= 2, np.abs(a - b).max()


def test_the_halves_use_the_original_move_in_the_chain(env):
    render = support.submodule("render_film")
    plan = env["pkg"].build_plan(_doc(list(_halves())), env["resolver"])
    left, right = plan.storyline
    assert (left.frame_offset, left.frame_whole, right.frame_offset, right.frame_whole) == (0, 48, SPLIT, 48)
    chain = render._picture_chain(plan, right, pad=True)
    assert f"(in-1+{SPLIT})/47" in chain and "(1+0.08*" in chain  # the whole move 1000 -> 1080 over 48 frames


def test_a_range_inside_a_part_continues_the_original_move(env):
    whole = env["film"](_doc([_clip("push", "imgjob_portrait", PUSH, 48)]), "p3-whole2")
    cropped = support.submodule("export_range").crop_document(_doc(list(_halves())), 25, 35)
    piece = env["film"](cropped, "p3-range")
    assert _count(piece) == 10
    a, b = _frames(whole, 25, 10), _frames(piece, 0, 10)
    assert np.abs(a - b).max() <= 2, np.abs(a - b).max()


@pytest.mark.parametrize("method", ["plain", "range"])
def test_otio_metadata_names_part_and_its_domain(env, method):
    doc = _doc(list(_halves()))
    if method == "range":
        doc = support.submodule("export_range").crop_document(doc, 25, 35)
    plan = env["pkg"].build_plan(doc, env["resolver"])
    otio = support.submodule("export_otio")
    data = json.loads(otio.dumps(otio.build_otio(plan, {}, name="part")))
    metas = [c["metadata"]["film_suite"] for c in data["tracks"]["children"][0]["children"] if c.get("OTIO_SCHEMA", "").startswith("Clip.")]
    if method == "plain":
        assert [m["frame"]["move"]["part"] for m in metas] == [{"at": 0, "of": 48}, {"at": SPLIT, "of": 48}]
        assert [m["frame_span"] for m in metas] == [{"version": 1, "offset": 0, "whole": 48}, {"version": 1, "offset": SPLIT, "whole": 48}]
    else:
        assert [m["frame_span"] for m in metas] == [{"version": 1, "offset": 25, "whole": 48}]
        assert metas[0]["frame"]["move"]["part"] == {"at": SPLIT, "of": 48}


def test_an_unsplit_clip_reads_exactly_as_before(env):
    plan = env["pkg"].build_plan(_doc([_clip("push", "imgjob_portrait", PUSH, 48)]), env["resolver"])
    clip = plan.storyline[0]
    assert (clip.frame_offset, clip.frame_whole) == (0, None)
    assert clip.frame == PUSH
