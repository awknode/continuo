"""w32-rel item 1 (BCK-224, independent review R2): a failed Sample film build removes only what it made.

The sample folder is new, but it is visible while the build runs: the artist (or another tool) can put a file into it.
The old rollback called shutil.rmtree on the whole folder. Reference: an installer's rollback (MSI, Resolve's project
library) removes the files it wrote and leaves everything else; a folder that still holds foreign files stays, and the
answer says why. Unchanged sample copies and the project's own documents are removed; anything else stays.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest import mock

from tests.backend.test_w21_pkg_sample import SAMPLE, env  # noqa: F401 - the shared fixture


def _failing_plan(api, extra):
    async def plan(ref, target, manifest):
        extra(Path(target))
        return api._sample_error("sample_unavailable", "The sample shots could not be written.")
    return plan


def test_foreign_files_added_during_the_build_survive_a_failed_build(env):  # noqa: F811
    api, call, tmp = env

    def intrude(target: Path) -> None:
        (target / "my unrelated notes.txt").write_text("valuable", encoding="utf-8")
        (target / "clips" / "my own clip.mp4").write_bytes(b"artist footage")
        # A sample copy the artist changed is no longer the sample's file.
        (target / "sound" / "harbour-pad.mp3").write_bytes(b"artist edit of the pad")

    with mock.patch.object(api, "_sample_plan", _failing_plan(api, intrude)):
        out = call("continuo_project_sample", parent=str(tmp / "P"))
    assert not out["ok"], out
    folder = tmp / "P" / "Sample film"
    assert (folder / "my unrelated notes.txt").read_text(encoding="utf-8") == "valuable"
    assert (folder / "clips" / "my own clip.mp4").read_bytes() == b"artist footage"
    assert (folder / "sound" / "harbour-pad.mp3").read_bytes() == b"artist edit of the pad"
    # What the sample made is gone: its unchanged clips and the project's own files.
    assert not (folder / "project.json").exists() and not (folder / "clips" / "shot-01.mp4").exists()
    assert not (folder / "state").exists() and not (folder / "script").exists()
    # Not in Recent, and the answer says the folder was kept and why (path-free: the folder's name only).
    assert call("continuo_projects_list")["data"]["projects"] == []
    text = json.dumps(out)
    assert "Sample film" in text and "kept" in text and "did not make" in text and str(tmp) not in text, out


def test_a_failed_build_without_foreign_files_leaves_no_folder(env):  # noqa: F811
    api, call, tmp = env
    with mock.patch.object(api, "_sample_plan", _failing_plan(api, lambda _t: None)):
        out = call("continuo_project_sample", parent=str(tmp / "P"))
    assert not out["ok"], out
    assert not (tmp / "P" / "Sample film").exists()
    assert "kept" not in json.dumps(out)
    assert call("continuo_projects_list")["data"]["projects"] == []


def test_rollback_alone_never_removes_a_file_it_did_not_make(env, tmp_path):  # noqa: F811
    """The reviewer's probe: a foreign file in the target, rollback called directly -> the file and folder stay."""
    api, _call, _tmp = env
    target = tmp_path / "Sample film"
    target.mkdir()
    foreign = target / "my unrelated notes.txt"
    foreign.write_text("valuable", encoding="utf-8")
    kept = asyncio.run(asyncio.to_thread(api._sample_rollback, target, None))
    assert foreign.read_text(encoding="utf-8") == "valuable" and target.is_dir()
    assert kept is True
