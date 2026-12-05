"""Shared 1.1 cut for the fs-tlpro export tests (retime, freeze, transitions) on the synthetic sources.

V1 (24 fps, 106 frames):
  r1  take_a24 in 10, 30 f at 50 % (nearest)      record   0-30   shows 10,10,11,11,...,24,24
  r2  take_a24 in 50, 20 f reversed at 100 %       record  30-50   shows 69,68,...,50
  f1  take_a24 frame 30 held 12 f (freeze)         record  50-62
  b1  take_b48 in 20, 24 f (48 fps: 2 per frame)   record  62-86   shows 20,22,...,66
  a3  take_a24 in 60, 20 f                         record  86-106  shows 60..79
Transitions: x1 dissolve r1|r2 8 f centred (26-34), x2 dip to black f1|b1 6 f centred (59-65),
x3 dip to white b1|a3 4 f starting at the cut (86-90).
"""
from __future__ import annotations

import copy
from fractions import Fraction
from typing import Any

RATE = Fraction(24)


def _clip(ident: str, ref: str, source_in: int, duration: int, rate: int = 24, retime: dict | None = None, label: str = "") -> dict[str, Any]:
    item = {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "take", "ref": ref},
            "source_in_frame": source_in, "source_rate": {"num": rate, "den": 1},
            "media_info": {"frames": 100 if ref == "take_a24" else 120, "width": 1280, "height": 704, "has_audio": True},
            "audio": "off", "enabled": True, "label": label or ident, "note": "", "anchors": {"in": None, "out": None}}
    if retime is not None:
        item["retime"] = retime
    return item


def document(*, transitions: bool = True, width: int = 1280, height: int = 704, fit: str = "fit") -> dict[str, Any]:
    v1 = [
        _clip("r1", "take_a24", 10, 30, retime={"speed": {"num": 1, "den": 2}, "reverse": False, "sampling": "nearest"}, label="Slow"),
        _clip("r2", "take_a24", 50, 20, retime={"speed": {"num": 1, "den": 1}, "reverse": True, "sampling": "nearest"}, label="Back"),
        _clip("f1", "take_a24", 30, 12, retime={"speed": {"num": 0, "den": 1}, "reverse": False, "sampling": "nearest"}, label="Hold"),
        _clip("b1", "take_b48", 20, 24, rate=48, label="Fast"),
        _clip("a3", "take_a24", 60, 20, label="End"),
    ]
    tl = {"id": "tl_01", "name": "Cut Pro", "rate": {"num": 24, "den": 1}, "format": {"width": width, "height": height, "fit": fit},
          "start_tc_frame": 86400,
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": v1},
                     {"id": "V2", "kind": "video", "role": "overlay", "enabled": True, "locked": False, "items": []},
                     {"id": "M1", "kind": "music", "enabled": True, "locked": False, "music": None}],
          "transitions": [
              {"id": "x1", "kind": "dissolve", "left": "r1", "right": "r2", "duration_frames": 8, "alignment": "center"},
              {"id": "x2", "kind": "dip_black", "left": "f1", "right": "b1", "duration_frames": 6, "alignment": "center"},
              {"id": "x3", "kind": "dip_white", "left": "b1", "right": "a3", "duration_frames": 4, "alignment": "start"},
          ] if transitions else [],
          "markers": []}
    return {"schema": "studio.timeline/1.1", "project_id": "prj_" + "0" * 31 + "1", "revision": 3,
            "updated_at": "2026-10-21T12:00:00Z", "state": {"active": "tl_01", "timelines": [tl], "slots": []}}


def source_frame(clip: str, offset: int) -> tuple[str, int]:
    """Hand-written (not the export's code): the source frame each clip shows ``offset`` frames in."""
    if clip == "r1":
        return "take_a24", 10 + offset // 2  # 50 %: each source frame twice (floor)
    if clip == "r2":
        return "take_a24", 69 - offset  # reversed: from frame 69 down
    if clip == "f1":
        return "take_a24", 30
    if clip == "b1":
        return "take_b48", 20 + 2 * offset  # 48 fps source at 24: every 2nd frame
    if clip == "a3":
        return "take_a24", 60 + offset
    raise KeyError(clip)


STARTS = {"r1": 0, "r2": 30, "f1": 50, "b1": 62, "a3": 86}
# (start record frame, frames, kind, left, right)
TRANSITIONS = [(26, 8, "dissolve", "r1", "r2"), (59, 6, "dip_black", "f1", "b1"), (86, 4, "dip_white", "b1", "a3")]


def expected(frame: int, *, transitions: bool = True) -> tuple:
    """What record frame ``frame`` shows: ("src", ref, n) or ("mix", kind, k, D, (ref, n), (ref, n))."""
    for start, length, kind, left, right in (TRANSITIONS if transitions else []):
        if start <= frame < start + length:
            k = frame - start
            return ("mix", kind, k, length, source_frame(left, frame - STARTS[left]), source_frame(right, frame - STARTS[right]))
    clip = max((c for c in STARTS if STARTS[c] <= frame), key=lambda c: STARTS[c])
    return ("src", *source_frame(clip, frame - STARTS[clip]))


def mutate(doc: dict[str, Any], fn) -> dict[str, Any]:
    clone = copy.deepcopy(doc)
    fn(clone["state"]["timelines"][0])
    return clone
