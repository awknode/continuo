"""w20-cat item 5 (BCK-204 steps 4 + 6; CATALOG.md #1, #20, #23): the manifest names requires_hermes and bounds every
dependency; no backend module hard-codes ``C:/ffmpeg``: ffmpeg/ffprobe come from the env override, then PATH, then the
system drive's ffmpeg folder (``generation/ffmpeg_locate.py``). LICENSE is the owner's decision (NEEDS OWNER) and is
not asserted here."""
from __future__ import annotations

import importlib.util
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend" / "film-suite"


def test_manifest_requires_hermes_and_bounded_dependencies():
    text = (BACKEND / "plugin.yaml").read_text(encoding="utf-8")
    assert re.search(r'^requires_hermes: ">=0\.22\.7"$', text, re.M), text[:400]
    deps = re.findall(r'^  - "([^"]+)"$', text.split("python_dependencies:", 1)[1], re.M)
    assert sorted(d.split(">=")[0] for d in deps) == ["httpx", "librosa", "numpy", "pillow", "soundfile"], deps  # Changed by owner merge W-22 (BCK-216): pillow declared
    for dep in deps:
        assert re.fullmatch(r"[a-z]+>=[0-9.]+,<[0-9.]+", dep), f"{dep}: needs a floor and an upper bound"
    # The floors admit Hermes core's own pins (H:pyproject.toml: numpy==2.5.4, httpx==0.28.1).
    assert "numpy>=1.26,<3" in deps and "httpx>=0.27,<1" in deps
    # BCK-007 rest (w34-fix): Hermes core overrides Pillow==13.0.0 (workspace pyproject override-dependencies); the
    # ceiling admits it, so a boot never logs pillow as "not installed" (it was <13 for the old 12.3.0 pin).
    assert "pillow>=10,<14" in deps


def test_no_hard_coded_ffmpeg_folder_in_backend_code():
    hits = []
    for path in sorted(BACKEND.rglob("*.py")):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith("tests/") or "__pycache__" in rel:
            continue
        for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("#", 1)[0]
            if re.search(r"""[rR]?["'][A-Za-z]:[\\/]+ffmpeg""", code):
                hits.append(f"{rel}:{i}: {line.strip()[:120]}")
    assert hits == [], "\n".join(hits)


def _locator():
    path = BACKEND / "dashboard" / "generation" / "ffmpeg_locate.py"
    spec = importlib.util.spec_from_file_location("w20_cat_ffmpeg_locate", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_ffmpeg_comes_from_override_then_path(monkeypatch, tmp_path):
    locate = _locator().locate
    for key in ("FLUX3_FFMPEG", "FLUX3_FFPROBE", "FFMPEG_PATH"):
        monkeypatch.delenv(key, raising=False)
    exe = ".exe" if os.name == "nt" else ""
    tool = tmp_path / "bin" / ("ffmpeg" + exe)
    tool.parent.mkdir()
    tool.write_bytes(b"")
    tool.chmod(0o755)
    monkeypatch.setenv("PATH", str(tool.parent))
    monkeypatch.setenv("SystemDrive", str(tmp_path / "nodrive"))
    assert Path(locate("ffmpeg")) == tool  # found on PATH, wherever it is
    assert locate("ffprobe") == "ffprobe" + exe  # neither override, PATH nor drive folder: the bare name (route says unavailable)
    monkeypatch.setenv("FFMPEG_PATH", str(tmp_path / "x" / ("ffmpeg" + exe)))
    assert Path(locate("ffprobe")) == tmp_path / "x" / ("ffprobe" + exe)
    monkeypatch.setenv("FLUX3_FFPROBE", "D:/tools/ffprobe.exe")
    assert locate("ffprobe") == "D:/tools/ffprobe.exe"


def test_route_constants_use_the_locator(monkeypatch):
    from tests.backend.helpers import load_repository_plugin_api
    monkeypatch.setattr(__import__("sys"), "path", list(__import__("sys").path))
    api = load_repository_plugin_api()
    expect = _locator().locate("ffmpeg")
    assert str(api.FFMPEG_PATH) == str(Path(expect))


CARD_SENTENCE = ("Film workstation for Hermes: script, image, video, audio, cut and deliver, "
                 "with Hermes working in the same project.")


def test_plugin_card_sentence_is_the_approved_one_and_survives_yaml(tmp_path):
    """w39-p2-detail item 0: the sentence Hermes shows under the plugin name (Capabilities > Plugins), approved by the
    artist. It holds ': ', so it must be a quoted scalar in the source AND in the catalog tree's generated manifest."""
    import yaml
    source = (BACKEND / "plugin.yaml").read_text(encoding="utf-8")
    assert yaml.safe_load(source)["description"] == CARD_SENTENCE
    spec = importlib.util.spec_from_file_location("w39_build_catalog", ROOT / "scripts" / "build-catalog.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    build.write_manifest(tmp_path, ["continuo_x"], "MIT")
    assert yaml.safe_load((tmp_path / "plugin.yaml").read_text(encoding="utf-8"))["description"] == CARD_SENTENCE
