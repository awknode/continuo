"""Lane p9-cut item 2 (CUT-105, maintainer review): Deliver's render gate. An offline picture clip inside the render range
blocks the check (ok false, one ``block`` item naming it, the reason Deliver's button shows); the same clip outside the
range (IN-OUT) does not block. The export check is the one gate Deliver and ``continuo_timeline_export_check`` read."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from fractions import Fraction

ROOT = Path(__file__).resolve().parents[2]
PKG = ROOT / "backend" / "film-suite" / "dashboard" / "timeline_export"


def _load():
    name = "p9_cut_timeline_export"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, PKG / "__init__.py", submodule_search_locations=[str(PKG)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _check():
    _load()
    return importlib.import_module("p9_cut_timeline_export.export_check")


class _Resolver:
    """Every take online at 24 fps except the refs named offline."""

    def __init__(self, offline: set[str]):
        self.offline = offline

    def resolve(self, source):
        if source["ref"] in self.offline:
            return None
        resolver = importlib.import_module("p9_cut_timeline_export.resolver")
        return resolver.SourceInfo(path=Path("x.mp4"), frames=240, rate=Fraction(24), width=1280, height=704, has_audio=False)

    def resolve_music(self, music):
        return None

    def resolve_sound(self, source):
        return None


def _doc():
    items = []
    for n, frames in enumerate((24, 24, 24), start=1):
        items.append({"id": f"c{n}", "type": "clip", "duration_frames": frames, "source": {"kind": "take", "ref": f"studio:{n:032x}"},
                      "source_in_frame": 0, "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": 240, "width": 1280, "height": 704, "has_audio": False},
                      "enabled": True, "label": f"Take {n}", "note": ""})
    timeline = {"id": "tl_1", "name": "Cut 1", "rate": {"num": 24, "den": 1}, "format": {"width": 1280, "height": 704},
                "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "items": items}], "markers": []}
    return {"state": {"active": "tl_1", "timelines": [timeline]}}


OFF = f"studio:{3:032x}"  # c3: record frames [48, 72)


def test_offline_picture_clip_in_range_blocks_with_its_reason():
    answer = _check().check_document(_doc(), _Resolver({OFF}))
    assert answer["ok"] is False and answer["blocking"] == 1
    block = [i for i in answer["items"] if i["severity"] == "block"]
    assert [(i["code"], i["clips"], i["message"]) for i in block] == [("offline", ["c3"], "Offline: 1 picture clip.")]


def test_offline_picture_clip_outside_the_range_does_not_block():
    answer = _check().check_document(_doc(), _Resolver({OFF}), rng=(0, 48))
    assert answer["ok"] is True and answer["blocking"] == 0
    assert not [i for i in answer["items"] if i["severity"] == "block"]


def test_range_touching_the_offline_clip_by_one_frame_blocks():
    answer = _check().check_document(_doc(), _Resolver({OFF}), rng=(0, 49))
    assert answer["ok"] is False and [i["clips"] for i in answer["items"] if i["severity"] == "block"] == [["c3"]]
