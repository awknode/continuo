"""w45 lane s8 item 2: no test writes machine-local records outside its own session temp.

tests/backend/conftest.py points LOCALAPPDATA (the product's records base, dashboard/local_data) at a folder of the
session's own temp before any test module loads the plugin, refuses every write into the machine's own record roots
and fails the test that tried. These tests prove it in this session and, for a deliberately unisolated test, in a
planted pytest run with the guard copied beside it (as test_leak_guard does).
"""
from __future__ import annotations

import importlib.util
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

import pytest

from tests.backend import conftest

ROOT = Path(__file__).resolve().parents[2]
GUARD = Path(__file__).with_name("conftest.py")


def _local_data():
    spec = importlib.util.spec_from_file_location("w45_s8_iso_local_data", ROOT / "backend" / "film-suite" / "dashboard" / "local_data" / "__init__.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_records_base_in_effect_is_the_sessions_own_temp():
    session = conftest.SESSION_RECORDS
    assert os.environ["LOCALAPPDATA"] == session
    assert os.environ[conftest.SESSION_RECORDS_ENV] == session
    assert conftest.records_outside_session() is None
    assert Path(session).is_dir()
    assert Path(session).resolve().is_relative_to(Path(tempfile.gettempdir()).resolve())
    # the product answers the same base for its records and its engines
    local = _local_data()
    assert Path(local.records_base()).resolve() == Path(session).resolve()
    assert Path(local.engines_base()).resolve() == Path(session).resolve()
    # the machine's own record roots are not under it
    assert not any(root.startswith(os.path.normcase(os.path.abspath(session))) for root in conftest.MACHINE_RECORDS)


def test_the_guard_names_a_records_base_outside_the_session(tmp_path):
    assert conftest.records_outside_session({"LOCALAPPDATA": str(tmp_path)}, extra_roots=(tmp_path,)) is None
    assert conftest.records_outside_session({"LOCALAPPDATA": ""}) == "<unset>"
    machine = "Q:/not-a-temp/AppData/Local" if sys.platform == "win32" else "/not-a-temp/AppData/Local"
    assert conftest.records_outside_session({"LOCALAPPDATA": machine}) == machine


def test_what_the_machine_gives_comes_through_its_own_variable():
    """The agent code is named by HERMES_AGENT_ROOT (read from the starting environment), never by the records base."""
    agent = os.environ.get("HERMES_AGENT_ROOT", "")
    assert agent.strip()
    assert not Path(agent).resolve().is_relative_to(Path(conftest.SESSION_RECORDS).resolve())
    assert os.environ.get(conftest.MACHINE_ENGINES_ENV)


def _planted(tmp_path: Path, body: str) -> subprocess.CompletedProcess[str]:
    """One planted pytest run: the guard copied beside a test module; the child starts with LOCALAPPDATA on a
    'machine' folder outside its temp, as a starter without isolation would."""
    machine, temp, root = tmp_path / "machine", tmp_path / "temp", tmp_path / "planted"
    for folder in (machine, temp, root):
        folder.mkdir()
    shutil.copyfile(GUARD, root / "conftest.py")
    (root / "test_planted.py").write_text(textwrap.dedent(body), encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTEST_") and k != conftest.SESSION_RECORDS_ENV}
    env.update({"LOCALAPPDATA": str(machine), "TMP": str(temp), "TEMP": str(temp), "TMPDIR": str(temp),
                "W45_S8_MACHINE": str(machine), conftest.MACHINE_ENGINES_ENV: str(tmp_path / "engines")})
    return subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-rA", str(root)],
                          cwd=str(tmp_path), capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=180, env=env)


def test_an_unisolated_write_into_the_machine_records_is_refused_and_fails_loudly(tmp_path):
    result = _planted(tmp_path, """
        import os, sqlite3
        from pathlib import Path

        def test_isolated_by_construction():
            assert os.environ["LOCALAPPDATA"] != os.environ["W45_S8_MACHINE"]

        def test_writes_the_machine_job_author_table():
            table = Path(os.environ["W45_S8_MACHINE"]) / "hermes" / "film-suite" / "job-authors.sqlite3"
            try:  # a product that swallows the error still fails the test
                table.parent.mkdir(parents=True, exist_ok=True)
                sqlite3.connect(str(table)).close()
            except OSError:
                pass

        def test_points_the_records_base_at_the_machine():
            os.environ["LOCALAPPDATA"] = os.environ["W45_S8_MACHINE"]
    """)
    out = result.stdout + result.stderr
    assert result.returncode != 0, out
    assert "PASSED planted/test_planted.py::test_isolated_by_construction" in out, out
    assert "test_writes_the_machine_job_author_table reached the machine's own records" in out, out
    assert "os.mkdir " in out and os.path.join("hermes", "film-suite") in out, out  # the first write, named
    assert "test_points_the_records_base_at_the_machine reached the machine's own records" in out, out
    assert "outside this session's own temp" in out
    # nothing landed in the machine folder
    assert [p for p in (tmp_path / "machine").rglob("*") if p.is_file()] == []
    assert not (tmp_path / "machine" / "hermes" / "film-suite").exists()


def test_a_test_that_points_the_base_at_its_own_temp_still_works(tmp_path):
    result = _planted(tmp_path, """
        import os, sqlite3
        from pathlib import Path
        from unittest import mock

        def test_own_folder(tmp_path):
            with mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}):
                table = Path(os.environ["LOCALAPPDATA"]) / "hermes" / "film-suite" / "job-authors.sqlite3"
                table.parent.mkdir(parents=True)
                sqlite3.connect(str(table)).close()
                assert table.is_file()
    """)
    out = result.stdout + result.stderr
    assert result.returncode == 0, out
    assert "1 passed" in out
    assert [p for p in (tmp_path / "machine").rglob("*") if p.is_file()] == []
