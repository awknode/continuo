"""tests/conftest.py: the session isolation and the platform-only / tier / quarantine files (lane w48-os4)."""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

import tests.conftest as root_conftest


def test_the_session_profile_is_not_the_starting_profile() -> None:
    session = Path(os.environ[root_conftest.SESSION_ENV])
    assert session == root_conftest.SESSION and session.is_dir()
    for name in ("HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME",
                 "HERMES_HOME", "TMPDIR", "TEMP", "TMP"):
        assert Path(os.environ[name]).resolve().is_relative_to(session), name
    assert Path.home().resolve().is_relative_to(session)
    assert Path(tempfile.gettempdir()).resolve().is_relative_to(session)


def test_no_outer_suite_variable_reaches_a_test() -> None:
    # Every outer FILM_SUITE_* / COMFY* / HERMES_* / CONTINUO_* / XDG_* value that was dropped stays dropped: what a
    # test sees under such a name was set inside this session, never the starting value.
    for name, outer in root_conftest.DROPPED.items():
        assert name not in root_conftest.INPUTS
        if name in os.environ and name.upper() not in root_conftest.PROFILE_VARS:
            assert os.environ[name] != outer or name.startswith("FILM_SUITE_COMFY_NO_PROBE"), name


def test_the_session_home_holds_placeholder_model_files_only() -> None:
    models = Path.home() / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI" / "models"
    found = sorted(p.relative_to(models).as_posix() for p in models.rglob("*") if p.is_file())
    assert found == sorted(root_conftest.FIXTURE_MODELS)
    assert all((models / rel).stat().st_size < 64 for rel in found)


def test_platform_only_lines_parse_and_reject_unknown_platforms(tmp_path: Path) -> None:
    good = tmp_path / "platform-only.txt"
    good.write_text("# comment\ntests/backend/test_x.py::T::t | windows,macos | asserts drive letters\n", encoding="utf-8")
    assert root_conftest.load_platform_only(good) == {"tests/backend/test_x.py::T::t": ({"win32", "darwin"}, "asserts drive letters")}
    for bad in ("tests/x.py | solaris | why\n", "tests/x.py | windows |\n", "tests/x.py | windows\n"):
        (tmp_path / "bad.txt").write_text(bad, encoding="utf-8")
        with pytest.raises(pytest.UsageError):
            root_conftest.load_platform_only(tmp_path / "bad.txt")


def test_every_platform_only_and_known_failure_line_names_a_test_file_that_exists() -> None:
    root = root_conftest.ROOT
    entries = list(root_conftest.load_platform_only()) + [
        line.split(" | ")[0] for _n, line in root_conftest._lines(root_conftest.QUARANTINE_FILE)]
    for entry in entries:
        assert (root / entry.split("::")[0]).is_file(), entry


def test_the_platform_names_cover_the_ci_platforms() -> None:
    assert set(root_conftest.PLATFORMS.values()) == {"win32", "linux", "darwin"}
    assert sys.platform in root_conftest.PLATFORMS.values()


def test_every_tier_line_names_a_test_file_and_the_tiers_partition_the_suite() -> None:
    """Each test gets exactly one tier marker: tier_of picks one name per node id, so the union of the tiers is the suite
    and no test is in two. Here: every tiers.txt line names an existing file, and no prefix is listed twice."""
    root = root_conftest.ROOT
    seen: set[str] = set()
    for _number, line in root_conftest._lines(root_conftest.TIERS_FILE):
        prefix = line.split(" | ")[0].strip()
        assert prefix not in seen, prefix
        seen.add(prefix)
        assert (root / prefix.split("::")[0]).is_file(), prefix
    tiers = root_conftest.load_tiers()
    for prefix, tier in tiers.items():
        assert root_conftest.tier_of(prefix, tiers) == tier
    assert root_conftest.tier_of("tests/backend/test_not_listed_anywhere.py::t", tiers) == "core"


def test_a_shard_split_puts_every_test_file_in_exactly_one_shard() -> None:
    files = sorted(p.relative_to(root_conftest.ROOT).as_posix() for p in (root_conftest.TESTS / "backend").glob("test_*.py"))
    for count in (2, 3, 4):
        shards = [root_conftest.shard_of(f + "::t", count) for f in files]
        assert set(shards) == set(range(1, count + 1))
        # Every test of a file, whatever its class or parameters, is in the file's shard.
        assert all(root_conftest.shard_of(f + "::Other::t[param]", count) == s for f, s in zip(files, shards))
    assert root_conftest.parse_shard("") is None
    assert root_conftest.parse_shard("2/3") == (2, 3)
    for bad in ("0/3", "4/3", "2", "a/b", "2/0"):
        with pytest.raises(pytest.UsageError):
            root_conftest.parse_shard(bad)


def test_the_private_overlay_is_opt_in_only() -> None:
    # w48-os6: the installer reads CONTINUO_PRIVATE_OVERLAY by default; a test that builds its own fake repository and
    # installs it must never pick up the outer overlay. It is out of os.environ for every test that does not ask.
    assert "CONTINUO_PRIVATE_OVERLAY" in root_conftest.OPT_IN_INPUTS
    assert "CONTINUO_PRIVATE_OVERLAY" not in root_conftest.INPUTS
    assert "CONTINUO_PRIVATE_OVERLAY" not in os.environ


def test_the_private_overlay_fixture_puts_it_back_for_one_test(private_overlay: Path) -> None:
    assert Path(os.environ["CONTINUO_PRIVATE_OVERLAY"]) == private_overlay
    assert private_overlay.is_dir()
