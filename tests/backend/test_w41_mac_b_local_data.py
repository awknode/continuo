"""w41-mac-b item 1 (PR #2 by @ShawnCRMer, 6b2ee81): machine-local records do not live in the temp folder on macOS.

Every machine-local record (approved folders, folder grants, job authors, dismissed jobs, review decisions, output
consents, recipes, analysis / song-map / scene / stems / speech / subtitles / voice / music caches, posters, prepared
media, model hashes) is rooted at ``LOCALAPPDATA``; without it the temp folder, except on macOS, which empties its
per-user temp folder: there ``~/Library/Application Support``.  The engines and installers fall back to
``~/AppData/Local`` (Windows, Linux) and to the same ``~/Library/Application Support`` on macOS.

The rule lives once in ``dashboard/local_data`` (stdlib only, loaded by path).  The installers under ``scripts/`` stand
alone (a bare script folder) and keep an inline copy; they are tested here to answer exactly like the helper.
The platform is faked through ``sys.platform`` around each call; nothing here can prove a real Mac.
"""
from __future__ import annotations

import ast
import importlib.util
import os
import re
import sqlite3
import sys
import tempfile
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "backend" / "film-suite"
DASH = PACKAGE / "dashboard"
HELPER = "dashboard/local_data/__init__.py"
INSTALLERS = ("beat", "song", "scene", "lama", "speech")
ENGINE_OVERRIDES = ("FILM_SUITE_BEAT_ENGINE_DIR", "FILM_SUITE_SONG_ENGINE_DIR", "FILM_SUITE_SCENE_ENGINE_DIR",
                    "FILM_SUITE_INPAINT_ENGINE_DIR", "FILM_SUITE_SPEECH_ENGINE_DIR")


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture(scope="module")
def modules():
    found = {
        "lama": _load("w41macb_lama_engine", DASH / "inpaint_core" / "lama_engine.py"),
        "beat": _load("w41macb_beat_engine", DASH / "music_core" / "beat_engine.py"),
        "song": _load("w41macb_song_map", DASH / "music_core" / "song_map.py"),
        "scene": _load("w41macb_scene_engine", DASH / "scene_core" / "scene_engine.py"),
        "speech": _load("w41macb_speech", DASH / "timeline" / "speech.py"),
        "music_analysis": _load("w41macb_music_analysis", DASH / "music_analysis.py"),
        "agent": _load("w41macb_agent_init", PACKAGE / "__init__.py"),
    }
    for name in INSTALLERS:
        found[f"install-{name}"] = _load(f"w41macb_install_{name}", ROOT / "scripts" / f"install-{name}-engine.py")
    return found


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A fake home, no LOCALAPPDATA, no engine override; the temp folder is a known folder of its own."""
    user = tmp_path / "home"
    user.mkdir()
    temp = tmp_path / "temp"
    temp.mkdir()
    monkeypatch.setenv("HOME", str(user))
    monkeypatch.setenv("USERPROFILE", str(user))
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    for name in ENGINE_OVERRIDES:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(tempfile, "tempdir", str(temp))
    return user, temp


def _record_paths(api, modules, tmp_path) -> dict[str, Path]:
    """Every machine-local record site, called as the routes and tools call it."""
    song = tmp_path / "song.wav"
    song.write_bytes(b"RIFF" + b"\0" * 60)
    saved = api.music_analysis
    api.music_analysis = None  # the stdlib path of _music_open_paths (no analysis engine loaded)
    try:
        _sha, music_open, _proxy = api._music_open_paths(song)
    finally:
        api.music_analysis = saved
    paths = {
        "stems": api._audio_stems_dir("a" * 64, "vocals_rest"),
        "job authors": api._job_authors_path(),
        "jobs dismissed": api._jobs_dismissed_path("film_owner:" + "b" * 32),
        "model hashes": api._model_hash_cache_path(),
        "image recipes": api._image_job_recipes_dir(),
        "prepared": api.prepared_cache_dir(),
        "posters": api._media_poster_dir(),
        "music open": music_open,
        "music gen": api._music_gen_state_dir(),
        "song map": api._song_map_cache_dir(),
        "review": api._review_store().root,
        "output consents": api._output_consents().path,
        "subtitles": api._subtitles_asr_cache(),
        "speech cache": api._timeline_speech_cache_dir(),
        "footage index": api._timeline_footage_index("prj_" + "c" * 16).path,
        "scene": api._scene_cache_dir(),
        "loose work folders": api._loose_work_folders().path,
        "folder grants": api._folder_grants().path,
        "voice": api._voice_state_dir(),
        "analysis cache": modules["music_analysis"]._cache_dir(),
    }
    return paths


def _record_base(platform_name: str, user: Path, temp: Path) -> Path:
    return user / "Library" / "Application Support" if platform_name == "darwin" else temp


def _engine_base(platform_name: str, user: Path) -> Path:
    return user / ("Library/Application Support" if platform_name == "darwin" else "AppData/Local")


def _engine_paths(modules) -> dict[str, Path]:
    return {
        "lama": modules["lama"].engine_dir(),
        "beat": modules["beat"].engine_dir(),
        "song": modules["song"].engine_dir(),
        "scene": modules["scene"].engine_dir(),
        "speech": modules["speech"].engine_dir(),
        "install-beat": modules["install-beat"].default_engine_dir(),
        "install-song": modules["install-song"].default_engine_dir(),
        "install-song models": modules["install-song"].default_models_dir(),
        "install-scene": modules["install-scene"].default_engine_dir(),
        "install-scene models": modules["install-scene"].default_models_dir(),
        "install-scene hermes": modules["install-scene"].hermes_dir(),
        "install-lama": modules["install-lama"].default_engine_dir(),
        "install-lama models": modules["install-lama"].default_models_dir(),
        "install-speech": modules["install-speech"].default_engine_dir(),
    }


def _inside(path: Path, base: Path) -> bool:
    try:
        Path(os.path.normcase(os.path.abspath(path))).relative_to(os.path.normcase(os.path.abspath(base / "hermes")))
        return True
    except ValueError:
        return False


@pytest.mark.parametrize("platform_name", ["darwin", "linux"])
def test_every_record_resolves_under_the_platform_base(api, modules, home, tmp_path, monkeypatch, platform_name):
    user, temp = home
    monkeypatch.setattr(sys, "platform", platform_name)
    paths = _record_paths(api, modules, tmp_path)
    base = _record_base(platform_name, user, temp)
    wrong = {name: str(path) for name, path in paths.items() if not _inside(path, base)}
    assert wrong == {}, (platform_name, str(base))


def test_on_windows_records_and_engines_stay_where_they_are_today(api, modules, home, tmp_path):
    """No fake: this machine's own platform. Without LOCALAPPDATA the temp folder / ~/AppData/Local, as on the base."""
    if sys.platform == "darwin":
        pytest.skip("this assertion is for the real non-macOS platform")
    user, temp = home
    paths = _record_paths(api, modules, tmp_path)
    assert {n: str(p) for n, p in paths.items() if not _inside(p, temp)} == {}
    engines = _engine_paths(modules)
    assert {n: str(p) for n, p in engines.items() if not _inside(p, user / "AppData" / "Local")} == {}


def test_localappdata_wins_on_every_platform(api, modules, home, tmp_path, monkeypatch):
    local = tmp_path / "la"
    local.mkdir()
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    for platform_name in ("darwin", "linux", "win32"):
        monkeypatch.setattr(sys, "platform", platform_name)
        paths = {**_record_paths(api, modules, tmp_path), **_engine_paths(modules)}
        assert {n: str(p) for n, p in paths.items() if not _inside(p, local)} == {}, platform_name


@pytest.mark.parametrize("platform_name", ["darwin", "linux"])
def test_every_engine_and_installer_resolves_under_the_platform_base(modules, home, monkeypatch, platform_name):
    user, _temp = home
    monkeypatch.setattr(sys, "platform", platform_name)
    engines = _engine_paths(modules)
    base = _engine_base(platform_name, user)
    assert {n: str(p) for n, p in engines.items() if not _inside(p, base)} == {}
    names = {"lama": "lama-inpaint", "beat": "beat-this", "song": "song-analysis", "scene": "scene-analysis",
             "speech": "silero-vad"}
    for short, leaf in names.items():
        assert engines[short] == base / "hermes" / "film-suite" / "engines" / leaf
        assert engines[f"install-{short}"] == engines[short]  # the installer writes where the engine looks


def test_the_agent_tool_notes_hermes_jobs_under_application_support_on_macos(modules, home, monkeypatch):
    user, temp = home
    monkeypatch.setattr(sys, "platform", "darwin")
    modules["agent"]._note_hermes_image_jobs("generate", {"job_id": "imgjob_" + "d" * 32})
    db = user / "Library" / "Application Support" / "hermes" / "film-suite" / "job-authors.sqlite3"
    assert db.is_file()
    with sqlite3.connect(str(db)) as connection:
        assert connection.execute("SELECT by FROM job_authors").fetchall() == [("hermes",)]
    assert not (temp / "hermes").exists()


def test_the_helper_table(monkeypatch, tmp_path):
    helper = _load("w41macb_local_data", DASH / "local_data" / "__init__.py")
    user = tmp_path / "u"
    monkeypatch.setenv("HOME", str(user))
    monkeypatch.setenv("USERPROFILE", str(user))
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path / "t"))
    support = str(user / "Library" / "Application Support")
    rows = [
        # (platform, LOCALAPPDATA, records_base, engines_base)
        ("darwin", None, support, support),
        ("darwin", "", support, support),
        ("darwin", str(tmp_path / "la"), str(tmp_path / "la"), str(tmp_path / "la")),
        ("linux", None, str(tmp_path / "t"), str(user / "AppData" / "Local")),
        ("win32", None, str(tmp_path / "t"), str(user / "AppData" / "Local")),
        ("win32", str(tmp_path / "la"), str(tmp_path / "la"), str(tmp_path / "la")),
    ]
    for platform_name, local, records, engines in rows:
        monkeypatch.setattr(sys, "platform", platform_name)
        if local is None:
            monkeypatch.delenv("LOCALAPPDATA", raising=False)
        else:
            monkeypatch.setenv("LOCALAPPDATA", local)
        assert (helper.records_base(), helper.engines_base()) == (records, engines), (platform_name, local)


_BARE = re.compile(r"LOCALAPPDATA['\"]\)\s*or\s*_?tempfile\.gettempdir\(\)")


def test_no_site_outside_the_helper_reads_localappdata_or_falls_back_to_the_temp_folder():
    """A new ``LOCALAPPDATA or tempfile.gettempdir()`` (or any other read of LOCALAPPDATA) outside the helper fails."""
    # voice/asr.py reads LOCALAPPDATA for Hermes' own install folder (hermes-agent), not for a record of Continuo.
    allowed = {HELPER, "dashboard/voice/asr.py"}
    found = []
    for path in sorted(p for p in PACKAGE.rglob("*.py") if "__pycache__" not in p.parts):
        rel = path.relative_to(PACKAGE).as_posix()
        text = path.read_text(encoding="utf-8")
        if rel in allowed:
            continue
        # The ENV allowlist of dashboard/engine_process names the variable as a dict key, not as a read.
        tree = ast.parse(text)
        keys = {id(k) for n in ast.walk(tree) if isinstance(n, ast.Dict) for k in n.keys if k is not None}
        found += [f"{rel}:{n.lineno}" for n in ast.walk(tree)
                  if isinstance(n, ast.Constant) and n.value == "LOCALAPPDATA" and id(n) not in keys]
        found += [f"{rel}: {m.group(0)}" for m in _BARE.finditer(text)]
    assert found == []
    # The detector itself, on planted source.
    for planted in ('base = os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()',
                    "x = _os.environ.get('LOCALAPPDATA')  or  _tempfile.gettempdir()"):
        assert _BARE.search(planted), planted
        tree = ast.parse(planted)
        assert [n for n in ast.walk(tree) if isinstance(n, ast.Constant) and n.value == "LOCALAPPDATA"]


def test_the_installers_carry_the_one_inline_copy_each():
    """Each installer names the rule once (its _machine_local); every read of LOCALAPPDATA sits inside it."""
    for name in INSTALLERS:
        text = (ROOT / "scripts" / f"install-{name}-engine.py").read_text(encoding="utf-8")
        tree = ast.parse(text)
        defs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "_machine_local"]
        assert len(defs) == 1, name
        inside = range(defs[0].lineno, defs[0].end_lineno + 1)
        reads = [n.lineno for n in ast.walk(tree) if isinstance(n, ast.Constant) and n.value == "LOCALAPPDATA"]
        assert reads and all(line in inside for line in reads), (name, reads)
        assert "Application Support" in ast.get_source_segment(text, defs[0]), name
