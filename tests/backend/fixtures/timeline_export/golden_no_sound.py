"""Golden interchange text + film ffmpeg argv of the cut-mixed fixture (no sound tracks).

Run with the package of a given tree on sys.path: ``python golden_no_sound.py <repo root> <out.json>``.
No media is read: a MappingResolver gives fixed facts with fixed fake paths, run_ffmpeg is
replaced by a recorder, so the argv the film render would run is captured exactly.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import sys
from fractions import Fraction
from pathlib import Path
from unittest import mock

ROOT = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2])
PKG_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "timeline_export"
NAME = "golden_tlx"
spec = importlib.util.spec_from_file_location(NAME, PKG_DIR / "__init__.py", submodule_search_locations=[str(PKG_DIR)])
pkg = importlib.util.module_from_spec(spec)
sys.modules[NAME] = pkg
spec.loader.exec_module(pkg)
mod = lambda name: importlib.import_module(f"{NAME}.{name}")  # noqa: E731
resolver = mod("resolver")
render = mod("render_film")

MEDIA = Path("C:/golden/media")
FIXTURE = ROOT / "tests" / "backend" / "fixtures" / "timeline_export" / "cut-mixed.json"
document = json.loads(FIXTURE.read_text(encoding="utf-8").replace("MUSIC_SHA", "a" * 64))
infos = {
    "take_a24": resolver.SourceInfo(MEDIA / "take a24.mp4", 100, Fraction(24), 1280, 704, True),
    "take_b48": resolver.SourceInfo(MEDIA / "take_b48.mp4", 120, Fraction(48), 1280, 704, True),
    "media_c24": resolver.SourceInfo(MEDIA / "overlay_c24.mp4", 30, Fraction(24), 480, 480, False),
    "pic_43": resolver.SourceInfo(MEDIA / "still_4x3.png", None, None, 960, 720, False),
}
music = {"a" * 64: resolver.MusicInfo(MEDIA / "music.wav", Fraction(6), 48000, 2)}
plan = pkg.build_plan(document, pkg.MappingResolver(infos, music))
remuxes = {ref: Path("C:/golden/pkg/media") / f"{ref}.mp4" for ref, info in infos.items() if not info.is_still}
out: dict = {}
out["fcpxml"] = mod("export_fcpxml").build_fcpxml(plan, remuxes, project_name=plan.name, event_name=plan.name).text
out["fcp7"] = mod("export_fcp7").build_fcp7(plan, remuxes, name=plan.name).text
out["otio"] = mod("export_otio").dumps(mod("export_otio").build_otio(plan, remuxes, name=plan.name))
out["edl"] = mod("export_edl").build_edl(plan, remuxes, title=plan.name)

calls: list[list[str]] = []
work = Path("C:/golden/work")


def fake_run(args, on_frame=None, should_cancel=None, what=""):
    calls.append([str(a) for a in args])
    if on_frame is not None and "-frames:v" in args:
        on_frame(int(args[args.index("-frames:v") + 1]))
    Path(args[-1]).parent.mkdir(parents=True, exist_ok=True)
    Path(args[-1]).write_bytes(b"")


def normal(argv: list[str], film: Path) -> list[str]:
    text = json.dumps(argv)
    for form in (str(work), work.as_posix()):
        text = text.replace(json.dumps(form)[1:-1], "<work>")
    temp = [a for a in argv if a.endswith(".mp4") and Path(a).name.startswith(".film.")]
    for name in temp:
        text = text.replace(json.dumps(name)[1:-1], "<temp>")
    return json.loads(text)


import tempfile  # noqa: E402

with tempfile.TemporaryDirectory() as scratch:
    film = Path(scratch) / "film.mp4"
    work = Path(scratch) / "work"
    checked: list[list[str]] = []  # w45 CUT-207: the segments whose picture parameters are compared before the concat
    with mock.patch.object(render, "run_ffmpeg", side_effect=fake_run), mock.patch.object(render, "count_frames", return_value=plan.total_frames), \
            mock.patch.object(render, "check_segment_parameters", side_effect=lambda _p, segs, **_stop: checked.append([Path(s).name for s in segs])):
        render.render_film(plan, film, ffmpeg=Path("ffmpeg"), ffprobe=Path("ffprobe"), quality="lossless", work_dir=work)
    out["film_argv"] = [normal(call, film) for call in calls]
    out["segment_check"] = checked
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
print(OUT, len(calls))
