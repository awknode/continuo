"""w43: the song, scene and LaMa installers ran on the author's machine only.

They read their model files from a local folder and a ``candidates.json`` that never shipped, so on any other machine
they stopped at their first step and named no source.  Now ``scripts/engine_models.py`` pins every file (source at one
revision, bytes, sha256) and the installers fetch what is missing when the user runs them.  Nothing is fetched when
the plugin is installed.  No test here reaches the network: every opener is a fake.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"


def _load(name: str):
    spec = importlib.util.spec_from_file_location(f"w43_{name.replace('-', '_')}", SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def models():
    return _load("engine_models")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class _Response:
    def __init__(self, data: bytes, status: int = 200):
        self._data, self._pos, self.status = data, 0, status

    def read(self, n: int = -1) -> bytes:
        chunk = self._data[self._pos:] if n is None or n < 0 else self._data[self._pos:self._pos + n]
        self._pos += len(chunk)
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _opener(answers: dict, seen: list):
    """answers: url -> bytes | Exception.  A Range request gets the rest with status 206."""
    def open_(request, timeout=None):
        url = request.full_url
        start = request.get_header("Range")
        seen.append((url, start))
        answer = answers[url]
        if isinstance(answer, Exception):
            raise answer
        if start:
            return _Response(answer[int(start.removeprefix("bytes=").rstrip("-")):], 206)
        return _Response(answer)
    return open_


def _never(request, timeout=None):
    raise AssertionError(f"the network was asked for {request.full_url}")


def _table(files: dict[str, bytes], sources=("https://a.example/x/",)) -> dict:
    return {"m": {"sources": list(sources), "revision": "r", "licence": "x",
                  "files": {rel: (len(data), _sha(data)) for rel, data in files.items()}}}


# ---------------------------------------------------------------- the pinned table
def test_every_file_is_pinned_to_one_revision_with_size_and_sha256(models):
    assert set(models.SETS) == {"song", "scene", "face", "lama"}
    for name, folders in models.SETS.items():
        assert folders and all(folder in models.MODELS for folder in folders), name
    for folder, entry in models.MODELS.items():
        assert entry["licence"] and entry["revision"], folder
        for base in entry["sources"]:
            assert base.startswith("https://") and base.endswith("/"), base
            pinned = (re.search(r"huggingface\.co/[^/]+/[^/]+/resolve/[0-9a-f]{40}/", base)
                      or re.search(r"raw\.githubusercontent\.com/[^/]+/[^/]+/[0-9a-f]{40}/", base)
                      or re.search(r"github\.com/[^/]+/[^/]+/releases/download/[^/]+/$", base))
            assert pinned, f"{folder}: {base} names a branch, not one revision"
        for rel, (size, sha) in entry["files"].items():
            assert isinstance(size, int) and size > 0 and re.fullmatch(r"[0-9a-f]{64}", sha), (folder, rel)


def test_every_download_host_is_disclosed_as_fetched(models):
    data = json.loads((SCRIPTS / "catalog-disclosures.json").read_text(encoding="utf-8"))
    hosts = {re.match(r"https://([^/]+)/", base).group(1) for e in models.MODELS.values() for base in e["sources"]}
    assert hosts == {"huggingface.co", "raw.githubusercontent.com", "github.com"}
    for host in hosts:
        assert host in data["network_hosts"], f"{host} is fetched by an installer and not listed"
        assert host not in data["documentation_hosts"], f"{host} is fetched, so it is not 'never fetched'"
    assert "installer" in data["network_hosts"]["huggingface.co"]


def test_the_sizes_the_installers_announce(models):
    assert models.total_bytes("song") == sum(s for f in models.SETS["song"] for s, _ in models.MODELS[f]["files"].values())
    assert 4.5e9 < models.total_bytes("song") < 5.5e9      # SongFormer 2.8 GB + the aligner 1.8 GB + RMVPE + ADTOF
    assert 0.5e9 < models.total_bytes("scene") < 0.8e9
    assert models.gigabytes(4_960_514_693) == "5.0 GB" and models.gigabytes(5_423_900) == "5.4 MB"
    assert models.gigabytes(5_982) == "6 KB" and models.gigabytes(2) == "1 KB"


# ---------------------------------------------------------------- ensure()
def test_a_file_that_is_there_is_checked_and_kept_without_the_network(models, tmp_path):
    table = _table({"a.bin": b"one", "sub/b.bin": b"two"})
    for rel, data in (("a.bin", b"one"), ("sub/b.bin", b"two")):
        (tmp_path / "m" / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / "m" / rel).write_bytes(data)
    got = models.ensure(tmp_path, ("m",), opener=_never, log=lambda *_: None, models=table)
    assert got["m"]["a.bin"] == {"path": str(tmp_path / "m" / "a.bin"), "sha256": _sha(b"one")}
    assert Path(got["m"]["sub/b.bin"]["path"]).read_bytes() == b"two"


def test_a_missing_file_is_fetched_from_its_pinned_address_and_checked(models, tmp_path):
    table = _table({"a.bin": b"payload", "sub/b.bin": b"second"})
    seen: list = []
    answers = {"https://a.example/x/a.bin": b"payload", "https://a.example/x/sub/b.bin": b"second"}
    got = models.ensure(tmp_path, ("m",), opener=_opener(answers, seen), log=lambda *_: None, models=table)
    assert [url for url, _range in seen] == list(answers)
    assert (tmp_path / "m" / "sub" / "b.bin").read_bytes() == b"second"
    assert got["m"]["a.bin"]["sha256"] == _sha(b"payload")
    assert not list(tmp_path.rglob("*.part")), "a finished download leaves no part file"


def test_a_wrong_download_is_refused_and_the_next_source_is_tried(models, tmp_path):
    table = _table({"a.bin": b"payload"}, sources=("https://a.example/x/", "https://b.example/y/"))
    seen: list = []
    got = models.ensure(tmp_path, ("m",), log=lambda *_: None, models=table,
                        opener=_opener({"https://a.example/x/a.bin": b"tampered", "https://b.example/y/a.bin": b"payload"}, seen))
    assert [url for url, _range in seen] == ["https://a.example/x/a.bin", "https://b.example/y/a.bin"]
    assert Path(got["m"]["a.bin"]["path"]).read_bytes() == b"payload"
    with pytest.raises(SystemExit) as stop:
        models.ensure(tmp_path / "second", ("m",), log=lambda *_: None, models=_table({"a.bin": b"payload"}),
                      opener=_opener({"https://a.example/x/a.bin": b"tampered"}, []))
    assert "sha256" in str(stop.value) and "a.example" in str(stop.value)
    assert not list((tmp_path / "second").rglob("a.bin*")), "a refused download leaves nothing behind"


def test_an_interrupted_download_resumes_where_it_stopped(models, tmp_path):
    data = b"0123456789" * 50
    table = _table({"a.bin": data})
    (tmp_path / "m").mkdir()
    (tmp_path / "m" / "a.bin.part").write_bytes(data[:200])
    seen: list = []
    models.ensure(tmp_path, ("m",), opener=_opener({"https://a.example/x/a.bin": data}, seen), log=lambda *_: None, models=table)
    assert seen == [("https://a.example/x/a.bin", "bytes=200-")]
    assert (tmp_path / "m" / "a.bin").read_bytes() == data


def test_a_failed_download_is_tried_three_times_then_says_how_to_go_on(models, tmp_path, monkeypatch):
    monkeypatch.setattr(models, "RETRY_PAUSE_S", 0)
    table = _table({"a.bin": b"payload"})
    seen: list = []
    with pytest.raises(SystemExit) as stop:
        models.ensure(tmp_path, ("m",), opener=_opener({"https://a.example/x/a.bin": OSError("connection reset")}, seen),
                      log=lambda *_: None, models=table)
    assert len(seen) == 3
    assert "connection reset" in str(stop.value) and "again" in str(stop.value)


def test_a_connection_that_breaks_midway_is_resumed_in_the_same_run(models, tmp_path, monkeypatch):
    monkeypatch.setattr(models, "RETRY_PAUSE_S", 0)
    data = b"0123456789" * 40
    table = _table({"a.bin": data})
    seen: list = []

    class _Breaks(_Response):
        def read(self, n: int = -1) -> bytes:
            if self._pos >= 150:
                raise ConnectionResetError("reset by peer")
            return super().read(50)

    def open_(request, timeout=None):
        start = request.get_header("Range")
        seen.append(start)
        return _Breaks(data) if start is None else _Response(data[int(start.removeprefix("bytes=").rstrip("-")):], 206)

    models.ensure(tmp_path, ("m",), opener=open_, log=lambda *_: None, models=table)
    assert seen == [None, "bytes=150-"]
    assert (tmp_path / "m" / "a.bin").read_bytes() == data


def test_a_large_file_reports_its_progress(models, tmp_path, monkeypatch):
    monkeypatch.setattr(models, "PROGRESS_BYTES", 1 << 20)
    data = bytes(3 * (1 << 20) + 5)
    table = _table({"a.bin": data})
    lines: list = []
    models.ensure(tmp_path, ("m",), opener=_opener({"https://a.example/x/a.bin": data}, []), log=lines.append, models=table)
    assert [l.strip() for l in lines if " of " in l] == ["1.0 MB of 3.1 MB", "2.1 MB of 3.1 MB", "3.1 MB of 3.1 MB"]


def test_a_file_with_another_sha256_is_refused_and_never_replaced(models, tmp_path):
    table = _table({"a.bin": b"payload"})
    (tmp_path / "m").mkdir()
    (tmp_path / "m" / "a.bin").write_bytes(b"something else")
    with pytest.raises(SystemExit) as stop:
        models.ensure(tmp_path, ("m",), opener=_never, log=lambda *_: None, models=table)
    assert "sha256 mismatch" in str(stop.value)
    assert (tmp_path / "m" / "a.bin").read_bytes() == b"something else"


def test_no_download_lists_what_is_missing_with_its_address(models, tmp_path):
    table = _table({"a.bin": b"payload"})
    with pytest.raises(SystemExit) as stop:
        models.ensure(tmp_path, ("m",), download=False, opener=_never, log=lambda *_: None, models=table)
    text = str(stop.value)
    assert "https://a.example/x/a.bin" in text and str(tmp_path / "m" / "a.bin") in text and "--no-download" in text


def test_too_little_disk_space_stops_before_the_first_byte(models, tmp_path, monkeypatch):
    table = _table({"a.bin": b"payload"})
    monkeypatch.setattr(models.shutil, "disk_usage", lambda _p: type("U", (), {"free": 10})())
    with pytest.raises(SystemExit) as stop:
        models.ensure(tmp_path, ("m",), opener=_never, log=lambda *_: None, models=table)
    assert "disk space" in str(stop.value)


# ---------------------------------------------------------------- the installers
def _fill(models, root: Path, folders) -> dict:
    """A synthetic table with the real folder and file names, and the files written under ``root``."""
    table = {}
    for folder in folders:
        files = {}
        for rel in models.MODELS[folder]["files"]:
            data = f"{folder}/{rel}".encode()
            path = root / folder / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            files[rel] = (len(data), _sha(data))
        table[folder] = {**models.MODELS[folder], "files": files}
    return table


def test_song_installer_needs_no_candidates_list_and_records_the_files_in_place(models, tmp_path):
    inst = _load("install-song-engine")
    table = _fill(models, tmp_path, models.SETS["song"])
    out = inst.check_weights(tmp_path, opener=_never, models=table)
    assert set(out) == {"adtof", "rmvpe", "qwen3_aligner", "songformer"}
    rmvpe = out["rmvpe"]["files"]["rmvpe.onnx"]
    assert Path(rmvpe["path"]) == tmp_path / "rmvpe" / "rmvpe.onnx" and rmvpe["sha256"] == _sha(b"rmvpe/rmvpe.onnx")
    assert out["songformer"]["dir"] == str(tmp_path / "songformer") and out["qwen3_aligner"]["dir"] == str(tmp_path / "qwen3-forcedaligner-0.6b")
    assert out["songformer"]["revision"] == models.MODELS["songformer"]["revision"]
    (tmp_path / "adtof-pytorch" / "adtof_frame_rnn_pytorch_weights.pth").write_bytes(b"changed")
    with pytest.raises(SystemExit) as stop:
        inst.check_weights(tmp_path, opener=_never, models=table)
    assert "sha256 mismatch" in str(stop.value)


def test_scene_installer_takes_comfyuis_face_file_when_it_is_the_pinned_one_else_its_own(models, tmp_path, monkeypatch):
    inst = _load("install-scene-engine")
    table = _fill(models, tmp_path / "models", (*models.SETS["scene"], *models.SETS["face"]))
    face_rel = next(iter(models.MODELS["mediapipe-face"]["files"]))
    own = tmp_path / "models" / "mediapipe-face" / face_rel
    comfy = tmp_path / "comfy"
    monkeypatch.setattr(inst, "COMFY_ROOT", comfy)
    out = inst.check_weights(tmp_path / "models", opener=_never, models=table)
    assert Path(out["mediapipe"]["path"]) == own, "no ComfyUI copy: the installer's own"
    assert Path(out["nemotron"]["path"]) == tmp_path / "models" / "nemotron-3-diarization"
    assert Path(out["syncnet"]["path"]) == tmp_path / "models" / "syncnet-v2" / "auxiliary" / "syncnet_v2.model"
    assert out["nemotron"]["sha256"] == out["nemotron_model"]["sha256"]
    (comfy / inst.MEDIAPIPE).parent.mkdir(parents=True)
    (comfy / inst.MEDIAPIPE).write_bytes(own.read_bytes())
    out = inst.check_weights(tmp_path / "models", opener=_never, models=table)
    assert Path(out["mediapipe"]["path"]) == comfy / inst.MEDIAPIPE, "ComfyUI's own file, read in place"
    (comfy / inst.MEDIAPIPE).write_bytes(b"another build")
    out = inst.check_weights(tmp_path / "models", opener=_never, models=table)
    assert Path(out["mediapipe"]["path"]) == own, "a different file in ComfyUI is left alone and not used"


def test_scene_installer_says_what_measure_sync_still_needs(tmp_path, monkeypatch):
    inst = _load("install-scene-engine")
    monkeypatch.setattr(inst, "COMFY_ROOT", tmp_path / "none")
    assert "ComfyUI" in inst.sync_note() and "sync" in inst.sync_note()
    code = tmp_path / "comfy" / "comfy_extras" / "mediapipe" / "face_landmarker.py"
    code.parent.mkdir(parents=True)
    code.write_text("", encoding="utf-8")
    monkeypatch.setattr(inst, "COMFY_ROOT", tmp_path / "comfy")
    assert inst.sync_note() is None


def test_lama_installer_finds_its_python_and_its_model_without_arguments(models, tmp_path, monkeypatch):
    inst = _load("install-lama-engine")
    data = b"big-lama"
    table = {"big-lama": {**models.MODELS["big-lama"], "files": {"big-lama.pt": (len(data), _sha(data))}}}
    monkeypatch.setattr(inst, "MODEL_SHA256", _sha(data))
    monkeypatch.setattr(inst, "COMFY_ROOT", tmp_path / "comfy")
    seen: list = []
    url = models.MODELS["big-lama"]["sources"][0] + "big-lama.pt"
    got = inst.model_path(None, tmp_path / "models", opener=_opener({url: data}, seen), models=table)
    assert got == tmp_path / "models" / "big-lama" / "big-lama.pt" and got.read_bytes() == data and len(seen) == 1
    in_comfy = tmp_path / "comfy" / "models" / "inpaint" / "big-lama.pt"
    in_comfy.parent.mkdir(parents=True)
    in_comfy.write_bytes(data)
    assert inst.model_path(None, tmp_path / "other", opener=_never, models=table) == in_comfy, "ComfyUI's copy, read in place"
    assert inst.model_path(tmp_path / "mine.pt", tmp_path / "other", opener=_never, models=table) == tmp_path / "mine.pt"
    with pytest.raises(SystemExit) as stop:
        inst.venv_path(None, tmp_path / "engines" / "lama-inpaint")
    assert "install-scene-engine.py" in str(stop.value)
    scene = tmp_path / "engines" / "scene-analysis" / "venv"
    scene.mkdir(parents=True)
    assert inst.venv_path(None, tmp_path / "engines" / "lama-inpaint") == scene


@pytest.mark.parametrize("name", ["install-song-engine", "install-scene-engine", "install-lama-engine"])
def test_no_installer_depends_on_a_file_only_the_authors_machine_has(name):
    text = (SCRIPTS / f"{name}.py").read_text(encoding="utf-8")
    for local_only in ("candidates.json", "never downloaded", "NEVER downloaded", "artist's consent"):
        assert local_only not in text, f"{name}: {local_only}"
    assert "--no-download" in text and "engine_models" in text


def test_models_folder_keeps_an_existing_install_and_is_named_plainly_on_a_new_one(tmp_path, monkeypatch):
    for name in ("install-song-engine", "install-scene-engine"):
        inst = _load(name)
        monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / name))
        engines = tmp_path / name / "hermes" / "film-suite" / "engines"
        assert inst.default_models_dir() == engines / "models"
        (engines / "candidates").mkdir(parents=True)
        assert inst.default_models_dir() == engines / "candidates", "an install from before w43 keeps its files"


def test_the_catalog_ships_the_table_with_the_installers():
    text = (SCRIPTS / "build-catalog.py").read_text(encoding="utf-8")
    assert 'names += ["engine_env.py", "pinned_source.py", "engine_models.py"]' in text


def test_readme_states_the_download_of_each_engine_from_the_table(models):
    template = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    for key in ("{{SONG_MODELS}}", "{{SCENE_MODELS}}", "{{LAMA_MODELS}}"):
        assert key in template, key
    for stale in ("each a one-line install", "candidate model files", "LaMa downloads nothing", "provide the required TorchScript model"):
        assert stale not in template, stale
    build = (SCRIPTS / "build-catalog.py").read_text(encoding="utf-8")
    for key in ("SONG_MODELS", "SCENE_MODELS", "LAMA_MODELS", "SONG_ENV", "SCENE_ENV", "BEAT_ENV", "SONG_ENV_CPU", "SCENE_ENV_CPU"):
        assert f'"{key}"' in build and "{{" + key + "}}" in template, key
    measured = json.loads((SCRIPTS / "catalog-disclosures.json").read_text(encoding="utf-8"))["engine_environment_bytes_measured"]
    for engine in ("beat-this", "song-analysis", "scene-analysis"):
        assert measured[engine] > 1e9, engine  # an environment with torch is gigabytes, never the 0.16 GB once stated
    assert set(measured["cpu_only"]) == {"song-analysis", "scene-analysis"}


# ---------------------------------------------------------------- testing on other systems (README, issue forms)
def test_readme_asks_for_runs_on_macos_and_linux_and_states_each_download():
    template = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    section = template.split("\n### Testing on macOS and Linux\n", 1)[1].split("\n## ", 1)[0]
    flat = " ".join(section.split())
    assert "({{TREE_MB}} MB)" in flat and "({{DEPS_MB}} MB)" in flat, "the sizes are the build's own, not typed in"
    assert "[Optional analysis engines](#optional-analysis-engines)" in flat and "[Models](#models-optional)" in flat
    assert "Platform report" in flat and "changes no plugin file" in flat


def test_issue_forms_ship_a_platform_report_and_ask_for_any_operating_system():
    forms = ROOT / ".github" / "ISSUE_TEMPLATE"  # the forms build-catalog.py publishes (GitHub reads them on main)
    report = (forms / "platform-report.yml").read_text(encoding="utf-8")
    assert report.startswith("name: Platform report\n") and '\nlabels: ["platform"]\n' in report
    for field in ("Operating system and version", "hermes --version", "source_commit", "ffmpeg -version", "Steps run"):
        assert field in report, field
    bug = (forms / "bug.yml").read_text(encoding="utf-8")
    assert "Operating system and version" in bug and "Windows version" not in bug


def test_package_index_rows_name_the_hosts_the_files_come_from():
    hosts = json.loads((SCRIPTS / "catalog-disclosures.json").read_text(encoding="utf-8"))["network_hosts"]
    assert "files.pythonhosted.org" in hosts["pypi.org"] and "download-r2.pytorch.org" in hosts["download.pytorch.org"]
    assert "hf.co" in hosts["huggingface.co"] and "release-assets.githubusercontent.com" in hosts["github.com"]
    # uv fetches the lock's Python itself when the machine has none (seen on the empty stand).
    assert "Python 3.10" in hosts["releases.astral.sh"] and "uv" in hosts["releases.astral.sh"]


def test_measure_sync_without_comfyui_is_a_named_answer():
    """The landmarker code is ComfyUI's; without it the runner answers no_comfyui, the map carries it, the page names it."""
    dash = ROOT / "backend" / "film-suite" / "dashboard"
    runner = (dash / "scene_core" / "scene_runner.py").read_text(encoding="utf-8")
    assert '"reason": "no_comfyui"' in runner and 'not in ("comfy", "comfy_extras")' in runner
    spec = importlib.util.spec_from_file_location("w43_scene_engine", dash / "scene_core" / "scene_engine.py")
    engine = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(engine)
    built = engine.build_map({"parts": {"sync": {"available": False, "reason": "no_comfyui"}}, "errors": {}}, source={}, fps=24.0, n_frames=96)
    assert built["sync"] == {"available": False, "reason": "no_comfyui"}
    page = (ROOT / "desktop" / "film-suite" / "src" / "shoot" / "panel" / "take-sync.js").read_text(encoding="utf-8")
    assert "no_comfyui: 'No ComfyUI'" in page
    assert "no_face|no_sound|no_comfyui" in (ROOT / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
