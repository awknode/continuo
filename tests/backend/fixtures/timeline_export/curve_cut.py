"""Curved clips for the interchange tests (lane w7-export): one fixture per curve shape.

Every clip is on V1 of a 24 fps cut over a 24 fps (or 48 fps) take of 300 frames; its duration is
the one the algebra gives (``speed_curve.duration_for``, the source range it reads kept), so the
plan is what the Cut page would hand the export. Names are the clip labels.
"""
from __future__ import annotations

from fractions import Fraction
from pathlib import Path

from . import support

FRAMES = 300
K = lambda frame, percent, ease="linear": {"frame": frame, "percent": percent, "ease": ease}  # noqa: E731

# label: (source_in, source frames read, source rate, reverse, sampling, keys)
CLIPS = {
    "Ramp": (40, 60, 24, False, "nearest", [K(0, 100), K(24, 25), K(40, 200)]),
    "Hold": (120, 30, 24, False, "blend", [K(0, 100), K(10, 0), K(22, 100)]),
    "Step": (160, 40, 24, False, "nearest", [K(0, 50, "step"), K(16, 200, "step"), K(24, 100)]),
    "Smooth": (200, 50, 24, False, "flow", [K(0, 40, "smooth"), K(30, 160, "smooth"), K(44, 100)]),
    "Back": (10, 24, 24, True, "nearest", [K(0, 200), K(12, 50)]),
    "Edge": (0, 40, 24, False, "nearest", [K(0, 25), K(20, 300)]),  # ramps from the asset's first frame
    "Tail": (252, 48, 48, False, "nearest", [K(0, 50), K(10, 150, "smooth"), K(20, 100)]),  # 48 fps, ends on the asset's last frame
}


def items() -> list[dict]:
    sc = support.submodule("model").speed_curve()
    out = []
    for label, (source_in, reads, src_rate, reverse, sampling, keys) in CLIPS.items():
        q = Fraction(src_rate, 24)
        duration = sc.duration_for(keys, q, reads)
        out.append({"id": label.lower(), "type": "clip", "duration_frames": duration,
                    "source": {"kind": "take", "ref": f"take{src_rate}"}, "source_in_frame": source_in,
                    "source_rate": {"num": src_rate, "den": 1}, "audio": "off", "enabled": True, "label": label,
                    "note": "", "anchors": {"in": None, "out": None},
                    "retime": {"speed": {"num": 1, "den": 1}, "reverse": reverse, "sampling": sampling, "curve": keys}})
    return out


def document(extra: list[dict] | None = None) -> dict:
    tl = {"id": "tl_01", "name": "Curves", "rate": {"num": 24, "den": 1}, "format": {"width": 640, "height": 360, "fit": "fit"},
          "start_tc_frame": 86400,
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": items() + (extra or [])},
                     {"id": "V2", "kind": "video", "role": "overlay", "enabled": True, "locked": False, "items": []},
                     {"id": "M1", "kind": "music", "enabled": True, "locked": False, "music": None}],
          "transitions": [], "markers": []}
    return {"schema": "studio.timeline/1.1", "project_id": "prj_" + "0" * 31 + "1", "revision": 1,
            "updated_at": "2026-10-24T12:00:00Z", "state": {"active": "tl_01", "timelines": [tl], "slots": []}}


def plan(root: Path, extra: list[dict] | None = None):
    """(plan, remuxes): sources are empty placeholder files (the writers never decode them)."""
    pkg = support.load_package()
    resolver_module = support.submodule("resolver")
    root.mkdir(parents=True, exist_ok=True)
    infos, remuxes = {}, {}
    for rate in (24, 48):
        path = root / f"take{rate}.mp4"
        path.write_bytes(b"")
        infos[f"take{rate}"] = resolver_module.SourceInfo(path, FRAMES, Fraction(rate), 640, 360, False)
        remuxes[f"take{rate}"] = path
    return pkg.build_plan(document(extra), pkg.MappingResolver(infos)), remuxes


def expected(clip, rate: Fraction = Fraction(24)) -> list[int]:
    """The source frame every record frame shows: speed_curve.source_map, the one mapping."""
    sc = support.submodule("model").speed_curve()
    item = {"duration_frames": clip.duration, "source_in_frame": clip.source_in,
            "source_rate": {"num": clip.source_rate.numerator, "den": clip.source_rate.denominator},
            "retime": {"speed": {"num": 1, "den": 1}, "reverse": clip.retime.reverse, "curve": clip.keys()}}
    return sc.source_map(item, {"num": rate.numerator, "den": rate.denominator})
