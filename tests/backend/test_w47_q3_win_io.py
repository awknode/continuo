"""Lane w47-q3: the Windows file-sharing race class on atomically replaced state files.

On Windows ``os.replace`` onto a file another thread holds open, and ``open()`` of a file that is being replaced, raise
PermissionError (WinError 5/32) for a moment. A full suite run lost a music take's state that way (KeyError 'takes' in
test_w45_s19, green alone). studio_core/win_io.py is the one retry rule; every replace in backend/ goes through it and
every read of a replaced state file does too. These tests pin the rule, a real two-thread stress through it, the found
case (music takes written by the worker while continuo_music_gen_takes reads), one more store (voice state), and a guard
that no bare ``os.replace(`` comes back.
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import repository_root
from tests.backend.test_voice_routes import FFMPEG, FFPROBE, _cast, api  # noqa: F401 - shared fixture
from tests.backend.test_voice_routes import env as voice_env  # noqa: F401
from tests.backend.test_w16_mus_routes import env as music_env  # noqa: F401

DASHBOARD = repository_root() / "backend" / "film-suite" / "dashboard"
WIN_IO_PATH = DASHBOARD / "studio_core" / "win_io.py"
WINDOWS = os.name == "nt"


def _load_win_io():
    spec = importlib.util.spec_from_file_location(f"w47_q3_win_io_{uuid.uuid4().hex[:8]}", WIN_IO_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def win_io():
    module = _load_win_io()
    module._WINDOWS = True  # the retry rule itself, on any host
    module._sleep = (sleeps := []).append
    module.sleeps = sleeps
    return module


def _sharing_violation() -> OSError:
    error = OSError(None, "The process cannot access the file because it is being used by another process", None, 32)
    if getattr(error, "winerror", None) != 32:
        pytest.skip("OSError.winerror exists only on Windows")
    return error


# --------------------------------------------------------------------------------------------------- the helper rule

def test_the_helper_is_small_stdlib_and_loaded_by_path():
    text = WIN_IO_PATH.read_text(encoding="utf-8")
    assert len(text.splitlines()) <= 120
    imports = set(re.findall(r"(?m)^(?:import|from) ([\w.]+)", text))
    assert imports <= {"__future__", "os", "time", "pathlib", "typing"}, imports
    generation_init = (DASHBOARD / "generation" / "__init__.py").read_text(encoding="utf-8")
    assert "win_io" not in generation_init


def test_replace_retries_a_permission_error_then_succeeds(win_io, tmp_path):
    with mock.patch.object(win_io.os, "replace", side_effect=[PermissionError(13, "denied"), PermissionError(13, "denied"), None]) as replace:
        win_io.replace(tmp_path / "a.tmp", tmp_path / "a.json")
    assert replace.call_count == 3
    assert win_io.sleeps == [0.001, 0.002]


def test_replace_retries_a_sharing_violation_by_winerror(win_io, tmp_path):
    with mock.patch.object(win_io.os, "replace", side_effect=[_sharing_violation(), None]) as replace:
        win_io.replace(tmp_path / "a.tmp", tmp_path / "a.json")
    assert replace.call_count == 2 and win_io.sleeps == [0.001]


def test_replace_gives_up_after_the_bound_and_raises_the_last_error(win_io, tmp_path):
    errors = [PermissionError(13, f"denied {n}") for n in range(len(win_io.DELAYS) + 1)]
    with mock.patch.object(win_io.os, "replace", side_effect=errors) as replace:
        with pytest.raises(PermissionError) as raised:
            win_io.replace(tmp_path / "a.tmp", tmp_path / "a.json")
    assert raised.value is errors[-1]
    assert replace.call_count == len(win_io.DELAYS) + 1
    assert win_io.sleeps == list(win_io.DELAYS)
    assert sum(win_io.sleeps) <= win_io.BUDGET_SECONDS <= 2.0
    assert win_io.sleeps[:4] == [0.001, 0.002, 0.004, 0.008]


@pytest.mark.parametrize("error", [FileNotFoundError(2, "gone"), OSError(28, "no space"), ValueError("bad"), IsADirectoryError(21, "dir")])
def test_replace_never_retries_other_errors(win_io, tmp_path, error):
    with mock.patch.object(win_io.os, "replace", side_effect=error) as replace:
        with pytest.raises(type(error)):
            win_io.replace(tmp_path / "a.tmp", tmp_path / "a.json")
    assert replace.call_count == 1 and win_io.sleeps == []


def test_off_windows_replace_is_the_plain_call(win_io, tmp_path):
    win_io._WINDOWS = False
    with mock.patch.object(win_io.os, "replace", side_effect=PermissionError(13, "denied")) as replace:
        with pytest.raises(PermissionError):
            win_io.replace(tmp_path / "a.tmp", tmp_path / "a.json")
    assert replace.call_count == 1 and win_io.sleeps == []


def test_reads_retry_a_permission_error_then_return_the_content(win_io, tmp_path):
    path = tmp_path / "state.json"
    path.write_text('{"a": 1}', encoding="utf-8")
    real_text, real_bytes = Path.read_text, Path.read_bytes
    calls = {"text": 0, "bytes": 0}

    def flaky_text(self, *args, **kwargs):
        calls["text"] += 1
        if calls["text"] == 1:
            raise PermissionError(13, "denied")
        return real_text(self, *args, **kwargs)

    def flaky_bytes(self):
        calls["bytes"] += 1
        if calls["bytes"] == 1:
            raise _sharing_violation() if WINDOWS else PermissionError(13, "denied")
        return real_bytes(self)
    with mock.patch.object(Path, "read_text", flaky_text), mock.patch.object(Path, "read_bytes", flaky_bytes):
        assert win_io.read_text(path, encoding="utf-8") == '{"a": 1}'
        assert win_io.read_bytes(path) == b'{"a": 1}'
    assert calls == {"text": 2, "bytes": 2} and win_io.sleeps == [0.001, 0.001]


def test_bounded_read_returns_at_most_the_limit(win_io, tmp_path):
    path = tmp_path / "big.bin"
    path.write_bytes(b"x" * 100)
    assert win_io.read_bytes(path, 11) == b"x" * 11
    assert win_io.read_bytes(path) == b"x" * 100


def test_reads_never_retry_a_missing_file_a_folder_or_a_decoding_error(win_io, tmp_path):
    with pytest.raises(FileNotFoundError):
        win_io.read_text(tmp_path / "missing.json")
    with pytest.raises(FileNotFoundError):
        win_io.read_bytes(tmp_path / "missing.json", 10)
    with pytest.raises(OSError):  # PermissionError on Windows, IsADirectoryError elsewhere: refused for good
        win_io.read_text(tmp_path)
    (tmp_path / "latin.txt").write_bytes(b"\xff\xfe\xfa")
    with pytest.raises(UnicodeDecodeError):
        win_io.read_text(tmp_path / "latin.txt", encoding="utf-8")
    assert win_io.sleeps == []


def test_a_missing_name_right_after_a_sharing_refusal_is_the_replace_in_flight(win_io, tmp_path):
    """Measured on Windows: a reader refused by a replace can next see FileNotFoundError for a moment (old file
    delete-pending, new one not yet renamed in). Only after a sharing refusal in the same call is that tried again."""
    path = tmp_path / "state.json"
    path.write_text("{}", encoding="utf-8")
    real_text = Path.read_text
    answers = iter([PermissionError(13, "denied"), FileNotFoundError(2, "gone"), None])

    def flaky(self, *args, **kwargs):
        answer = next(answers)
        if answer is not None:
            raise answer
        return real_text(self, *args, **kwargs)
    with mock.patch.object(Path, "read_text", flaky):
        assert win_io.read_text(path) == "{}"
    assert win_io.sleeps == [0.001, 0.002]


@pytest.mark.skipif(not WINDOWS, reason="the file-sharing refusal exists only on Windows; elsewhere the helper is the plain call")
def test_a_real_writer_and_reader_race_through_the_helper_loses_nothing(tmp_path):
    """One writer (temp + replace in a loop) and one reader for 2 s, both through the helper: no error at all."""
    module = _load_win_io()
    target = tmp_path / "state.json"
    target.write_text(json.dumps({"n": 0}), encoding="utf-8")
    errors: list[str] = []
    counts = {"writes": 0, "reads": 0}
    deadline = time.monotonic() + 2.0

    def writer():
        n = 0
        while time.monotonic() < deadline:
            n += 1
            temporary = tmp_path / f".state.{n}.tmp"
            try:
                temporary.write_text(json.dumps({"n": n, "pad": "x" * 2000}), encoding="utf-8")
                module.replace(temporary, target)
                counts["writes"] += 1
            except Exception as exc:  # noqa: BLE001 - counted, the assertion names it
                errors.append(f"write {type(exc).__name__}: {exc}")

    def reader():
        while time.monotonic() < deadline:
            try:
                assert isinstance(json.loads(module.read_text(target, encoding="utf-8"))["n"], int)
                assert json.loads(module.read_bytes(target))["n"] >= 0
                counts["reads"] += 1
            except Exception as exc:  # noqa: BLE001
                errors.append(f"read {type(exc).__name__}: {exc}")
    threads = [threading.Thread(target=writer), threading.Thread(target=reader)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)
    assert errors == [], (len(errors), errors[:5], counts)
    assert counts["writes"] > 50 and counts["reads"] > 50, counts


# --------------------------------------------------------------------------------- the found case and one more store

def _race(write_one, read_once, read_fast, seconds: float = 3.0, readers: int = 2, fast_readers: int = 1):
    """``write_one(i)`` in one thread for ``seconds``; meanwhile ``read_once()`` (the agent tool, as Hermes and the page
    call it) in ``readers`` threads and ``read_fast()`` (the very function the route reads the state file with) in a
    tight loop in ``fast_readers`` threads, so the replace really meets an open file. Each returns a problem or None."""
    written: list[str] = []
    write_errors: list[str] = []
    bad_answers: list[str] = []
    done = threading.Event()

    def writer():
        deadline = time.monotonic() + seconds
        index = 0
        try:
            # Under a loaded full suite a slow store wrote only 9 in 3 s: keep writing (at most 20 s more) until the
            # race has at least 20 writes, so the >= 20 floor below measures the race, not the machine's load.
            while index < 400 and (time.monotonic() < deadline or (len(written) < 20 and time.monotonic() < deadline + 20)):
                try:
                    written.append(write_one(index))
                except Exception as exc:  # noqa: BLE001 - a lost write, named by the assertion
                    write_errors.append(f"{type(exc).__name__}: {exc}")
                index += 1
        finally:
            done.set()

    def reader(read):
        while not done.is_set():
            try:
                problem = read()
            except Exception as exc:  # noqa: BLE001 - a lost read, named by the assertion
                problem = f"{type(exc).__name__}: {exc}"
            if problem:
                bad_answers.append(problem)
    threads = ([threading.Thread(target=writer)] + [threading.Thread(target=reader, args=(read_once,)) for _ in range(readers)]
               + [threading.Thread(target=reader, args=(read_fast,)) for _ in range(fast_readers)])
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(120)
    return written, write_errors, bad_answers


def _answer_problem(out: dict) -> str | None:
    if out.get("ok"):
        return None
    return json.dumps({"http_status": out.get("http_status"), "error": (out.get("data") or {}).get("error")})[:300]


def test_music_takes_written_by_the_worker_while_the_takes_route_reads_are_never_lost(music_env):  # noqa: F811
    """The found case: worker-state writes (_music_gen_update / _music_gen_set) in one thread while
    continuo_music_gen_takes reads in two: no failed answer, no lost write, every take reads back as written."""
    env = music_env
    api_ = env.api
    project_id = env.ref["project_id"]

    def write_one(index: int) -> str:
        take_id = f"mtake_{index:012x}"
        row = {"target_id": "sa3-small-music-v1", "state": "running", "stage": "main", "seed": index, "by": "artist",
               "values": {"prompt": "Calm guitar", "length": 2}, "created_at": 1_700_000_000 + index}
        api_._music_gen_update(project_id, lambda body: body["takes"].__setitem__(take_id, row))
        api_._music_gen_set(project_id, take_id, state="ready", code=None, error=None)  # the worker's own write (swallows)
        return take_id

    written, write_errors, bad = _race(write_one, lambda: _answer_problem(env.call("continuo_music_gen_takes", project_ref=env.ref)),
                                       lambda: None if isinstance(api_._music_gen_read(project_id)["takes"], dict) else "no takes")
    assert write_errors == [], (len(write_errors), write_errors[:3])
    assert bad == [], (len(bad), bad[:3])
    assert len(written) >= 20, len(written)
    stored = api_._music_gen_read(project_id)["takes"]
    assert sorted(stored) == sorted(written)
    lost = [take_id for take_id in written if stored[take_id]["state"] != "ready"]
    assert lost == [], f"{len(lost)} take states stayed running (a lost write)"
    listed = env.call("continuo_music_gen_takes", project_ref=env.ref)
    assert listed["ok"] and {t["take_id"]: t["state"] for t in listed["data"]["takes"]} == {t: "ready" for t in written}


def test_voice_state_written_while_the_voice_routes_read_is_never_lost(voice_env):  # noqa: F811
    """Same shape for the voice store (voice/store.py): backend-side take writes while the page reads the state."""
    env = voice_env
    api_ = env.api
    line, _fisher = _cast(env)
    project_id = env.ref["project_id"]

    def write_one(index: int) -> str:
        take_id = f"studio:{uuid.UUID(int=index + 1)}"
        take = {"line_id": line["id"], "selected": False, "gain_db": 0.0, "facts": {"state": "ready", "seed": index}}
        api_._voice_store_module.update(api_._voice_state_dir(), project_id, lambda body: body["takes"].__setitem__(take_id, take))
        return take_id

    written, write_errors, bad = _race(write_one, lambda: _answer_problem(env.call("continuo_voice_state_read", project_ref=env.ref)),
                                       lambda: None if isinstance(api_._voice_store_module.read(api_._voice_state_dir(), project_id)["takes"], dict)
                                       else "no takes")
    assert write_errors == [], (len(write_errors), write_errors[:3])
    assert bad == [], (len(bad), bad[:3])
    assert len(written) >= 20, len(written)
    state = env.call("continuo_voice_state_read", project_ref=env.ref)
    assert state["ok"], state
    assert sorted(state["data"]["takes"]) == sorted(written)


# ------------------------------------------------------------------------------------------------------- the guard

_EXEMPT = re.compile(r"#\s*win_io:\s*exempt\s*\(([^)]*\S[^)]*)\)")
# A bare os.replace, and Path.replace on the temp names this code base uses (str.replace takes a text, never these).
_BARE_REPLACE = re.compile(r"\bos\.replace\(|\b\w*(?:tmp|temp|temporary|part)\.replace\((?![\"'])")


def _bare_replaces(text: str) -> list[int]:
    return [number for number, line in enumerate(text.splitlines(), 1)
            if _BARE_REPLACE.search(line.split("#", 1)[0]) and not _EXEMPT.search(line)]


def test_the_guard_scanner_accepts_only_a_reasoned_exemption():
    sample = "\n".join([
        "os.replace(a, b)",
        "os.replace(a, b)  # win_io: exempt (own scratch file, nobody else opens it)",
        "os.replace(a, b)  # win_io: exempt ()",
        "_win_io.replace(a, b)",
        "part.replace(target)",
        "text.replace(\"~1\", \"/\")",
        "# os.replace( in a comment",
    ])
    assert _bare_replaces(sample) == [1, 3, 5]


def test_no_bare_os_replace_in_backend_outside_win_io():
    root = repository_root() / "backend"
    offenders = []
    for path in sorted(root.rglob("*.py")):
        if path == WIN_IO_PATH:
            continue
        for number in _bare_replaces(path.read_text(encoding="utf-8")):
            offenders.append(f"{path.relative_to(repository_root()).as_posix()}:{number}")
    assert offenders == [], "replace through studio_core/win_io.py (or mark '# win_io: exempt (<reason>)'): " + ", ".join(offenders)
