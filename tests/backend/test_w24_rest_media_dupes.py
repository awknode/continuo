"""w24-rest Image/Media (b): one tile per file. The same project folder reached through two roots with a
different spelling (case, separators, trailing slash) or a nested root lists each file once (Media showed 73
instead of 36, shot-01..06 twice). Reference: a file browser lists a file once, whatever path reached it."""
from __future__ import annotations

import asyncio
import os
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _list(api, roots):
    return asyncio.run(api.media_list(api.MediaListRequest(approved_roots=roots)))


def _tree(tmp_path: Path) -> Path:
    proj = tmp_path / "Proj"
    for i in range(1, 7):
        (proj / "pictures").mkdir(parents=True, exist_ok=True)
        (proj / "pictures" / f"shot-0{i}.png").write_bytes(b"x")
    return proj


@pytest.mark.parametrize("second", ["case", "sep", "slash", "nested"])
def test_one_asset_per_file_across_root_spellings(api, tmp_path, monkeypatch, second):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_la"))
    proj = _tree(tmp_path)
    first = str(proj)
    other = {
        "case": str(proj.parent / "proj") if os.name == "nt" else first,
        "sep": first.replace("\\", "/"),
        "slash": first + os.sep,
        "nested": str(proj / "pictures"),
    }[second]
    result = _list(api, [first, other])
    names = sorted(a["name"] for a in result["assets"])
    assert names == [f"shot-0{i}.png" for i in range(1, 7)]
    assert result["summary"]["files_found"] == 6 if "files_found" in result["summary"] else True
