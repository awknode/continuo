"""Lane w39-env item 1: one allowlist-based minimal environment for every child process.

Hermes loads the user's .env into its own process; a child that inherits the backend's environment (ffmpeg, ffprobe,
an engine's Python) sees every provider key.  ``dashboard/engine_process.child_env`` builds the child's environment
from an allowlist instead; ``engine_env`` is that environment for a foreign engine Python (p14-sam's isolation kept).
The variables are planted in this test process only; no .env file or credential store is read.
"""
from __future__ import annotations

import importlib.util
import os
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "backend" / "film-suite" / "dashboard"
PLANTED = {
    "OPENAI_API_KEY": "sk-planted-openai", "ANTHROPIC_API_KEY": "sk-planted-anthropic", "OPENROUTER_API_KEY": "planted",
    "GMI_API_KEY": "planted", "HF_TOKEN": "planted", "GITHUB_TOKEN": "planted", "FOO_TOKEN": "planted",
    "AWS_SECRET_ACCESS_KEY": "planted", "AWS_ACCESS_KEY_ID": "planted", "MY_SECRET": "planted", "DB_PASSWORD": "planted",
    "HERMES_SESSION_TOKEN": "planted", "HERMES_HOME": "planted", "HERMES_DESKTOP": "1", "HERMES_AGENT_ROOT": "planted",
    "HTTPS_PROXY": "http://user:pw@proxy.invalid:8080", "HTTP_PROXY": "http://user:pw@proxy.invalid:8080",
    "ALL_PROXY": "socks5://user:pw@proxy.invalid", "NO_PROXY": "planted",
    "PYTHONPATH": "planted", "PYTHONHOME": "planted", "VIRTUAL_ENV": "planted", "CONDA_PREFIX": "planted",
    "FFMPEG_PATH": "planted", "FILM_SUITE_COMFY_URL": "planted", "SOME_UNRELATED_SETTING": "planted",
}


def _helper():
    spec = importlib.util.spec_from_file_location("w39_env_engine_process", DASH / "engine_process" / "__init__.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def planted(monkeypatch):
    for name, value in PLANTED.items():
        monkeypatch.setenv(name, value)
    return PLANTED


def _fold(name: str) -> str:
    return name.upper() if os.name == "nt" else name


def test_nothing_planted_reaches_the_child_environment(planted):
    env = _helper().child_env()
    folded = {_fold(name) for name in env}
    assert not [name for name in planted if _fold(name) in folded]
    assert "planted" not in " ".join(env.values()) and "proxy.invalid" not in " ".join(env.values())


def test_every_variable_of_the_child_is_on_the_allowlist_and_has_a_reason(planted):
    helper = _helper()
    allowed = {_fold(name) for name in helper.ALLOWED}
    prefixes = tuple(_fold(prefix) for prefix in helper.ALLOWED_PREFIXES)
    env = helper.child_env()
    assert not [name for name in env if _fold(name) not in allowed and not _fold(name).startswith(prefixes)]
    for table in (helper.ALLOWED, helper.ALLOWED_PREFIXES, helper.ENGINE_ALLOWED, helper.DESKTOP_SESSION):
        assert all(isinstance(reason, str) and len(reason) >= 10 for reason in table.values())
        assert not [name for name in table if helper.refused(name)], "an allowlisted name is also a refused one"


def test_the_child_can_start_a_program_and_find_its_temp_folder(planted):
    env = _helper().child_env()
    folded = {_fold(name): value for name, value in env.items()}
    assert folded[_fold("PATH")] == os.environ["PATH"]
    temp = [name for name in ("TEMP", "TMP", "TMPDIR") if name in os.environ]
    assert temp, "this test process has no temp variable"
    assert all(folded[_fold(name)] == os.environ[name] for name in temp)
    if os.name == "nt":
        assert folded["SYSTEMROOT"] == os.environ["SystemRoot"]


def test_extra_is_passed_and_a_credential_in_extra_is_refused(planted):
    helper = _helper()
    env = helper.child_env({"OPENCV_LOG_LEVEL": "ERROR", "HF_HUB_OFFLINE": 1})
    assert env["OPENCV_LOG_LEVEL"] == "ERROR" and env["HF_HUB_OFFLINE"] == "1"
    for name in ("OPENAI_API_KEY", "Foo_Token", "hermes_home", "HERMES_SESSION_TOKEN", "PYTHONPATH", "https_proxy",
                 "MY_SECRET", "DB_PASSWORD", "X_AUTH", "SESSION_COOKIE", "GOOGLE_APPLICATION_CREDENTIALS", "APIKEY"):
        with pytest.raises(ValueError, match=re.escape(name)):
            helper.child_env({name: "x"})
        with pytest.raises(ValueError, match=re.escape(name)):
            helper.child_env(passthrough=[name])


def test_passthrough_copies_only_the_named_variables_that_are_set(planted):
    helper = _helper()
    env = helper.child_env(passthrough=["SOME_UNRELATED_SETTING", "NOT_SET_ANYWHERE_W39"])
    assert env["SOME_UNRELATED_SETTING"] == "planted" and "NOT_SET_ANYWHERE_W39" not in env
    assert "SOME_UNRELATED_SETTING" not in helper.child_env()


def test_windows_names_are_one_variable_whatever_their_case():
    helper = _helper()
    source = {"Path": r"C:\a", "SYSTEMROOT": r"C:\Windows", "temp": r"C:\t", "OpenAI_Api_Key": "k", "hermes_home": "h",
              "Lc_All": "C", "pythonpath": "p"}
    env = helper.child_env(environ=source, windows=True)
    assert env == {"Path": r"C:\a", "SYSTEMROOT": r"C:\Windows", "temp": r"C:\t", "Lc_All": "C"}
    env = helper.child_env({"PATH": r"C:\b"}, environ=source, windows=True)
    assert [name for name in env if name.upper() == "PATH"] == ["PATH"] and env["PATH"] == r"C:\b"
    # Two spellings in the source mapping (not possible in a real Windows environment): the first one wins, once.
    env = helper.child_env(environ={"Path": "1", "PATH": "2"}, windows=True)
    assert env == {"Path": "1"}


def test_posix_names_are_exact():
    helper = _helper()
    source = {"PATH": "/bin", "Path": "/other", "HOME": "/home/artist", "home": "/x", "LC_ALL": "C", "lc_all": "x", "TMPDIR": "/tmp",
              "OPENAI_API_KEY": "k", "openai_api_key": "k"}
    assert helper.child_env(environ=source, windows=False) == {"PATH": "/bin", "HOME": "/home/artist", "LC_ALL": "C", "TMPDIR": "/tmp"}


def test_the_file_manager_gets_the_desktop_session_and_nothing_else(planted, monkeypatch):
    helper = _helper()
    monkeypatch.setenv("DISPLAY", ":0")
    monkeypatch.setenv("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus")
    assert "DISPLAY" not in helper.child_env()
    env = helper.child_env(desktop=True)
    assert env["DISPLAY"] == ":0" and env["DBUS_SESSION_BUS_ADDRESS"].startswith("unix:")
    assert not [name for name in planted if _fold(name) in {_fold(key) for key in env}]


def test_the_engine_environment_keeps_the_python_isolation_and_is_minimal_too(planted, monkeypatch):
    helper = _helper()
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", "1")
    monkeypatch.setenv("HF_HOME", "D:/models/hf")
    monkeypatch.setenv("PYTHONUTF8", "1")
    env = helper.engine_env({"HF_HUB_OFFLINE": "1"})
    assert env["CUDA_VISIBLE_DEVICES"] == "1" and env["HF_HOME"] == "D:/models/hf" and env["HF_HUB_OFFLINE"] == "1"
    assert not [k for k in env if k.upper().startswith("PYTHON") or k.upper() in {"VIRTUAL_ENV", "CONDA_PREFIX", "__PYVENV_LAUNCHER__"}]
    assert not [name for name in planted if _fold(name) in {_fold(key) for key in env}]
    assert "CUDA_VISIBLE_DEVICES" not in helper.child_env(), "GPU selection is an engine matter, not ffmpeg's"
    assert helper.engine_command("py.exe", "r.py", flags=("-B",)) == ["py.exe", "-I", "-B", "r.py"]


def test_the_refusal_names_every_class_and_spares_ordinary_names():
    helper = _helper()
    for name in ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "HERMES_SESSION_TOKEN", "FOO_TOKEN", "foo_token", "HERMES_HOME",
                 "MY_SECRET", "SECRET_THING", "X_APIKEY", "A_PASSWORD", "HTTPS_PROXY", "http_proxy", "ALL_PROXY", "NO_PROXY",
                 "PYTHONPATH", "VIRTUAL_ENV", "SSH_AUTH_SOCK", "KEY"):
        assert helper.refused(name), name
    for name in ("PATH", "TEMP", "HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "OPENCV_LOG_LEVEL", "CUDA_VISIBLE_DEVICES",
                 "XAUTHORITY", "TOKENIZERS_PARALLELISM", "MONKEY", "KEYBOARD_LAYOUT", "GIT_TERMINAL_PROMPT"):
        assert helper.refused(name) is None, name
