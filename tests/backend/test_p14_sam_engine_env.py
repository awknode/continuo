"""Lane p14-sam item 1 (AUD-062): every foreign engine python starts through one helper, isolated from the backend.

Found live: the song map failed on every track ("No module named numpy._core._multiarray_umath") because its
runner inherited the backend's PYTHONPATH (the plugin dependency env with NumPy 2.4.3).  Each test runs one of the
six call sites against a stand-in engine (this interpreter + a tiny runner that imports numpy and answers the
site's result schema) with PYTHONPATH pointing at a folder whose numpy/cv2 raise on import and PYTHONHOME set to a
folder that is not a Python home.  A site that passes either variable on fails.
"""
from __future__ import annotations

import base64
import importlib.util
import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "backend" / "film-suite" / "dashboard"
POISON = "POISONED-BY-BACKEND-PYTHONPATH"
SITES = {"inpaint_core/lama_engine.py", "music_core/beat_engine.py", "music_core/song_map.py",
         "scene_core/scene_engine.py", "scene_core/camera_flow.py", "voice/asr.py"}


def _load(rel: str):
    spec = importlib.util.spec_from_file_location("p14_sam_" + re.sub(r"\W", "_", rel), DASH / rel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def poisoned(tmp_path, monkeypatch):
    poison = tmp_path / "backend-site-packages"
    for name in ("numpy", "cv2"):
        (poison / name).mkdir(parents=True)
        (poison / name / "__init__.py").write_text(f"raise ImportError({POISON!r})\n", encoding="utf-8")
    home = tmp_path / "not-a-python-home"
    home.mkdir()
    monkeypatch.setenv("PYTHONPATH", str(poison))
    monkeypatch.setenv("PYTHONHOME", str(home))
    monkeypatch.setenv("PYTHONSTARTUP", str(poison / "numpy" / "__init__.py"))
    return tmp_path


def _runner(folder: Path, answer: str) -> Path:
    """A runner that reads its request from stdin, imports numpy (must be the engine's own) and prints ``answer``."""
    path = folder / "runner.py"
    path.write_text("import json, sys\nimport numpy\nsys.stdin.read()\nprint(json.dumps(" + answer + "))\n", encoding="utf-8")
    return path


def _engine(folder: Path, schema: str, answer: str, **extra) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    record = {"schema": schema, "python": sys.executable, "runner": str(_runner(folder, answer)), **extra}
    (folder / "engine.json").write_text(json.dumps(record), encoding="utf-8")
    return folder


def test_lama_inpaint_runs_its_engine_isolated(poisoned, monkeypatch):
    lama = _load("inpaint_core/lama_engine.py")
    model = poisoned / "big-lama.pt"
    model.write_bytes(b"m")
    png = base64.b64encode(b"filled").decode()
    folder = _engine(poisoned / "lama", lama.ENGINE_SCHEMA,
                     f"{{'schema': {lama.RESULT_SCHEMA!r}, 'image_png_b64': {png!r}, 'device': 'cpu', 'wall_ms': 1}}", model=str(model))
    monkeypatch.setenv("FILM_SUITE_INPAINT_ENGINE_DIR", str(folder))
    assert lama.inpaint(b"i", b"m", device="cpu")["image_png"] == b"filled"


def test_beat_this_runs_its_engine_isolated(poisoned, monkeypatch):
    beat = _load("music_core/beat_engine.py")
    folder = _engine(poisoned / "beat", beat.ENGINE_SCHEMA,
                     f"{{'schema': {beat.RESULT_SCHEMA!r}, 'ok': True, 'beats': [0.5, 1.0], 'downbeats': [0.5]}}", checkpoint="final0.ckpt")
    monkeypatch.setenv("FILM_SUITE_BEAT_ENGINE_DIR", str(folder))
    out = beat.run(poisoned / "song.wav", device="cpu")
    assert out["ok"] is True, out
    assert out["beats"] == [0.5, 1.0]


def test_song_map_runs_its_engine_isolated(poisoned):
    song = _load("music_core/song_map.py")
    folder = _engine(poisoned / "song", song.ENGINE_SCHEMA,
                     f"{{'schema': {song.RESULT_SCHEMA!r}, 'ok': True, 'device': 'cpu', 'tasks': {{'drums': {{'wall_s': 0.1}}}}}}")
    record = json.loads((folder / "engine.json").read_text(encoding="utf-8"))
    out = song.run_engine(record, audio_path=str(poisoned / "song.wav"), beats=[0.5], stems={}, lyrics=None, device="cpu")
    assert out["ok"] is True, out
    assert out["tasks"] == {"drums": {"wall_s": 0.1}}


def test_scene_engine_runs_its_engine_isolated(poisoned, monkeypatch):
    scene = _load("scene_core/scene_engine.py")
    folder = _engine(poisoned / "scene", scene.ENGINE_SCHEMA,
                     f"{{'schema': {scene.RESULT_SCHEMA!r}, 'ok': True, 'device': 'cpu', 'parts': {{'cuts': []}}}}")
    monkeypatch.setenv("FILM_SUITE_SCENE_ENGINE_DIR", str(folder))
    out = scene.run(poisoned / "clip.mp4", device="cpu")
    assert out["ok"] is True, out
    assert out["parts"] == {"cuts": []}


def test_camera_flow_runs_the_scene_engine_python_isolated(poisoned):
    """The stand-in python has no OpenCV: isolated, the engine answers its own "No module named 'cv2'"; with the
    backend's PYTHONPATH it would import the poisoned cv2, and with PYTHONHOME it would not start at all."""
    flow = _load("scene_core/camera_flow.py")
    folder = _engine(poisoned / "scene-flow", "studio.scene-engine/1", "{}")
    with pytest.raises(ValueError, match=r"No module named 'cv2'"):
        flow.run(poisoned / "clip.mp4", folder)


def test_asr_probe_and_transcribe_run_isolated(poisoned, monkeypatch):
    asr = _load("voice/asr.py")
    monkeypatch.setenv("HERMES_AGENT_ROOT", str(poisoned / "no-agent"))
    monkeypatch.setattr(asr, "_SCRIPT", "import json, sys\nimport numpy\n"
                        "print(json.dumps({'language': 'de', 'text': sys.argv[2] + ' \u00fcber', 'words': []}, ensure_ascii=False))\n")
    assert asr.python_with_whisper() == sys.executable
    assert asr.transcribe(poisoned / "take.wav", model="base") == {"language": "de", "text": "base \u00fcber", "words": []}


def test_every_engine_python_goes_through_the_one_helper():
    helper = DASH / "engine_process" / "__init__.py"
    assert helper.is_file(), "no dashboard/engine_process"
    users, bypasses = set(), []
    bypass = re.compile(r"subprocess\.(run|Popen)\(\s*\[\s*(record\[\"python\"\]|str\(python\)|python\b|candidate\b)"
                        r"|startswith\(\"PYTHON\"\)|\"PYTHONPATH\"|_FOREIGN_PYTHON_ENV|def runner_env")
    for path in DASH.rglob("*.py"):
        rel = path.relative_to(DASH).as_posix()
        if rel.startswith("engine_process/"):
            continue
        text = path.read_text(encoding="utf-8")
        if "engine_command(" in text:
            users.add(rel)
        bypasses += [f"{rel}: {m.group(0)}" for m in bypass.finditer(text)]
    assert users == SITES
    assert bypasses == []


def test_the_helper_strips_every_python_variable_and_isolates(monkeypatch):
    helper = _load("engine_process/__init__.py")
    monkeypatch.setenv("PYTHONPATH", "x")
    monkeypatch.setenv("PYTHONUTF8", "1")
    monkeypatch.setenv("VIRTUAL_ENV", "v")
    env = helper.engine_env({"HF_HUB_OFFLINE": "1"})
    assert not [k for k in env if k.upper().startswith("PYTHON") or k.upper() in {"VIRTUAL_ENV", "CONDA_PREFIX"}]
    assert env["HF_HUB_OFFLINE"] == "1"
    assert helper.engine_command("py.exe", "r.py") == ["py.exe", "-I", "r.py"]
