"""Lane w25-cutfix item 1 (CUT-182, Install 130, Sample film 2): Deliver said "ready · All 4 sources online" while
Cut showed the clip "Lighthouse still" offline (its picture renamed) and Hermes' export check blocked.

Measured on the artist's project (read only): the page checked IN-OUT 67-162, the offline still sits at 216-264, so
the range check did not block (CUT-105, maintainer review: an offline clip outside the render range does not block) - but
the page then claimed every source online. Reference: DaVinci Resolve keeps listing a timeline's offline media
whatever the render range is, and refuses to render a range that needs it.

* the check answers an offline clip outside the range as a warning item ``offline_outside`` (never silently);
* the renderer re-checks every source file of the plan right before it renders (a job that waited in the queue,
  a file renamed after the check) and refuses offline sources like Resolve, before anything is written.
"""
from __future__ import annotations

import importlib
import importlib.util
import sys
from fractions import Fraction
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
PKG = ROOT / "backend" / "film-suite" / "dashboard" / "timeline_export"
NAME = "w25_cutfix_timeline_export"


def _load():
    if NAME in sys.modules:
        return sys.modules[NAME]
    spec = importlib.util.spec_from_file_location(NAME, PKG / "__init__.py", submodule_search_locations=[str(PKG)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[NAME] = module
    spec.loader.exec_module(module)
    return module


def _sub(name):
    _load()
    return importlib.import_module(f"{NAME}.{name}")


class _Resolver:
    def __init__(self, files: dict[str, Path], offline: set[str] = frozenset()):
        self.files, self.offline = files, set(offline)

    def resolve(self, source):
        ref = source["ref"]
        if ref in self.offline:
            return None
        info = _sub("resolver").SourceInfo
        still = ref.endswith("still")
        return info(path=self.files[ref], frames=None if still else 240, rate=None if still else Fraction(24), width=64, height=36, has_audio=False)

    def resolve_music(self, music):
        return None

    def resolve_sound(self, source):
        return None


def _doc():
    """Rough cut 2 of the sample: three clips and the Lighthouse still last (216-264)."""
    items = []
    for n, (ref, frames) in enumerate((("clip1", 72), ("clip2", 48), ("clip3", 96), ("lighthouse-still", 48)), start=10):
        items.append({"id": f"c{n}", "type": "clip", "duration_frames": frames, "source": {"kind": "media", "ref": ref},
                      "source_in_frame": 0, **({} if ref.endswith("still") else {"source_rate": {"num": 24, "den": 1}}),
                      "media_info": {"frames": None if ref.endswith("still") else 240, "width": 64, "height": 36, "has_audio": False},
                      "enabled": True, "label": ref, "note": ""})
    timeline = {"id": "tl_2", "name": "Rough cut 2", "rate": {"num": 24, "den": 1}, "format": {"width": 64, "height": 36},
                "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "items": items}], "markers": []}
    return {"state": {"active": "tl_2", "timelines": [timeline]}}


def _files(tmp_path):
    out = {}
    for ref in ("clip1", "clip2", "clip3", "lighthouse-still"):
        f = tmp_path / (ref + (".png" if ref.endswith("still") else ".mp4"))
        f.write_bytes(b"x")
        out[ref] = f
    return out


def test_offline_still_outside_the_range_is_named_not_hidden(tmp_path):
    answer = _sub("export_check").check_document(_doc(), _Resolver(_files(tmp_path), {"lighthouse-still"}), rng=(67, 162))
    assert answer["ok"] is True and answer["blocking"] == 0  # CUT-105: the range does not need it
    outside = [i for i in answer["items"] if i["code"] == "offline_outside"]
    assert [(i["severity"], i["clips"], i["message"]) for i in outside] == [("warn", ["c13"], "Offline: 1 picture clip, outside the range.")]
    assert answer["warnings"] == 1


def test_offline_still_inside_the_whole_timeline_blocks(tmp_path):
    answer = _sub("export_check").check_document(_doc(), _Resolver(_files(tmp_path), {"lighthouse-still"}))
    assert answer["ok"] is False
    assert [(i["code"], i["clips"], i["message"]) for i in answer["items"] if i["severity"] == "block"] == [("offline", ["c13"], "Offline: 1 picture clip.")]
    assert not [i for i in answer["items"] if i["code"] == "offline_outside"]


def test_all_online_has_no_offline_items(tmp_path):
    answer = _sub("export_check").check_document(_doc(), _Resolver(_files(tmp_path)), rng=(67, 162))
    assert answer["ok"] is True and not [i for i in answer["items"] if i["code"].startswith("offline")]


def test_renderer_refuses_a_source_renamed_after_the_plan(tmp_path):
    files = _files(tmp_path)
    plan = _sub("model").build_plan(_doc(), _Resolver(files))
    files["lighthouse-still"].rename(tmp_path / "renamed.png")  # the artist renames the still while the job waits
    package = _sub("export_package")
    errors = _sub("errors")
    with pytest.raises(errors.ExportError) as caught:
        package.export_package(plan, tmp_path / "out", "film", ffmpeg=Path("ffmpeg-not-called"), ffprobe=Path("ffprobe-not-called"))
    assert caught.value.code == "source_offline"
    assert caught.value.message == "Offline: 1 picture clip."
    assert not (tmp_path / "out").exists() or not any((tmp_path / "out").iterdir())  # nothing written, no partial folder


def test_real_sample_renamed_still_is_named_by_the_check_and_refused_by_the_render(tmp_path, monkeypatch):
    """The artist's case on real material: a Sample film, its shot-04 picture (shot-04.jpg since w39-p2-sampleB) added as a still clip at the end of the
    cut, then moved out of the project's folders (a rename inside them relinks by content). The route check (Deliver's and continuo_timeline_export_check) names it outside IN-OUT and
    blocks the entire timeline; the export of the entire timeline is refused source_offline (nothing rendered)."""
    from tests.backend.test_w21_pkg_sample import env as _env_fixture  # noqa: F401
    import asyncio
    import json
    from unittest import mock
    from tests.backend.helpers import load_repository_plugin_api
    from tests.backend.test_agent_route_tools import load_tools
    from tests.backend.test_w21_pkg_sample import FFMPEG, FFPROBE, SAMPLE
    api = load_repository_plugin_api()
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    with mock.patch.object(api, "_recent_project_store_factory", return_value=store), \
            mock.patch.object(api, "_project_store_factory", return_value=store.project_store), \
            mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE):
        handlers = load_tools().handlers_for(api)

        def call(name, **args):
            return json.loads(asyncio.run(handlers[name](args)))

        out = call("continuo_project_sample", parent=str(tmp_path / "Projects"))
        assert out["ok"], out
        ref = {"project_id": out["data"]["project"]["project_id"]}
        folder = tmp_path / "Projects" / "Sample film"
        still = folder / "pictures" / "shot-04.jpg"
        still.parent.mkdir(exist_ok=True)
        still.write_bytes((SAMPLE / "pictures" / "shot-04.jpg").read_bytes())
        added = call("continuo_timeline_footage_add", project_ref=ref, paths=[str(still)])
        assert added["ok"] and added["data"]["footage"], added
        doc = call("continuo_timeline_read", project_ref=ref)["data"]
        cut_end = sum(i["duration_frames"] for t in doc["state"]["timelines"][0]["tracks"] if t.get("role") == "storyline" for i in t["items"])
        f = added["data"]["footage"][0]
        applied = call("continuo_timeline_apply", project_ref=ref, expected_revision=doc["revision"], label="Lighthouse still",
                       ops=[{"op": "append", "clip": {"source": {"kind": "media", "ref": f["ref"]}, "label": "Lighthouse still", "duration_frames": 48}}])
        assert applied["ok"], applied
        doc = call("continuo_timeline_read", project_ref=ref)["data"]
        # Out of the project's folders: a rename INSIDE them relinks by content (footage.py, CUT-079), as Resolve does.
        (tmp_path / "away").mkdir()
        still.rename(tmp_path / "away" / "shot-04-renamed.jpg")
        document = {"project_id": ref["project_id"], "revision": doc["revision"], "state": doc["state"]}
        ranged = call("continuo_timeline_export_check", project_ref=ref, document=document, range={"in_frame": 0, "out_frame": cut_end})["data"]
        assert ranged["ok"] is True and [i["code"] for i in ranged["items"] if i["code"].startswith("offline")] == ["offline_outside"], ranged
        whole = call("continuo_timeline_export_check", project_ref=ref, document=document)["data"]
        assert whole["ok"] is False and [(i["code"], i["message"]) for i in whole["items"] if i["severity"] == "block"] == [("offline", "Offline: 1 picture clip.")], whole
        export = call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=ref, kind="film", document=document, wait_ms=20000)
        assert (export.get("data") or {}).get("error", {}).get("code") == "source_offline" or "source_offline" in json.dumps(export), export
        assert not any((folder / "output").glob("*/*.mp4")) if (folder / "output").exists() else True
