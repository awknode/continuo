"""Lane p13c-safe item 1: /recipe/stamp never writes into a copied project's old place while its re-base is pending.

p13-prjc made every destination writer refuse ``project_rebase_pending`` (OPEN QUESTION 1 there): the stamp still
embedded a recipe INTO a take file under the original and wrote its sidecar beside it. Now the legacy stamp path asks
``_rebase_pending_refusal(project_ref, path)`` before the confinement, and the V4 path (sidecar next to the take the
backend published, which lies at the old place when it was published before the copy was made) asks it for the
published file. Reference: DaVinci Resolve never writes into a copied project's old media links before relink.
Layout as the reviewer's probe10: orig/ (absolute roots + Z:/missing), copy/ = an Explorer copy, the copy open.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

MISSING = "Z:/missing"
MESSAGE = "Plug in Z:/missing to finish moving this project."
FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


def _tree(root: Path) -> dict[str, str]:
    return {str(f.relative_to(root)): hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob("*") if f.is_file()}


def _mp4(path: Path) -> None:
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x36:d=0.5",
                    "-c:v", "mpeg4", "-pix_fmt", "yuv420p", str(path)], check=True, capture_output=True)


def _layout(api, tmp_path: Path, *, offline: bool, recent_orig: bool):
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the layout needs an unmounted letter")
    hermes_home = tmp_path / "hh"
    hermes_home.mkdir()
    (tmp_path / "la").mkdir()
    recent = api.studio_core.RecentProjectStore(hermes_home=hermes_home)
    patches = [
        mock.patch.object(api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(api, "_image_film_root", return_value=mock.Mock()),
        mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}),
    ]
    for patch in patches:
        patch.start()
    orig = tmp_path / "orig" / "harbour-demo"
    orig.mkdir(parents=True)
    pid = recent.create_project(orig, "Harbour Demo")["project"]["project_id"]
    for sub in ("sound", "clips", "output"):
        (orig / sub).mkdir(exist_ok=True)
    _mp4(orig / "clips" / "shot1.mp4")
    manifest = json.loads((orig / "project.json").read_text(encoding="utf-8"))
    manifest["approved_roots"] = [str(orig), str(orig) + "\\sound"] + ([MISSING] if offline else [])
    (orig / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    if recent_orig:
        asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(orig))))
    copy = tmp_path / "copy" / "harbour-demo"
    shutil.copytree(orig, copy)
    opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(copy))))
    assert "error" not in opened, opened
    _mp4(copy / "output" / "take1.mp4")
    return patches, orig, copy, pid


@pytest.fixture(params=["recent", "no-recent"])
def copied(_api, tmp_path, request):
    patches, orig, copy, pid = _layout(_api, tmp_path, offline=True, recent_orig=request.param == "recent")
    yield _api, orig, copy, pid
    for patch in reversed(patches):
        patch.stop()


def _state_roots(api, pid, copy):
    state = asyncio.run(api.projects_state(api.ProjectStateReadRequest(
        project_ref=api.ProjectReference(project_id=pid, directory=str(copy)))))
    return list(state["approved_roots"]), state


def _entry(folder: Path) -> dict:
    return {"mode": "text_to_video",
            "args": {"prompt": "the harbour at dawn", "duration_seconds": 5, "seed": 7,
                     "aspect_ratio": "16:9 (Widescreen)", "megapixels": 1},
            "providerId": "comfyui-local", "targetId": "minimax-h3-t2v", "clientRequestId": "p13c-safe-1",
            "folder": str(folder), "saveTo": str(folder / "take.mp4")}


def _stamp(api, caller, pid, copy, path: Path, roots, job_id=None):
    request = api.RecipeStampRequest(path=str(path), recipe=_entry(path.parent), approved_roots=roots, job_id=job_id,
                                     project_ref=api.ProjectReference(project_id=pid, directory=str(copy)))
    token = api._FILM_CALLER.set(caller)
    try:
        return asyncio.run(api.recipe_stamp(request))
    finally:
        api._FILM_CALLER.reset(token)


def _sidecar(api, path: Path) -> Path:
    return api._sidecar_path(path)


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_a_stamp_into_a_take_at_the_old_place_is_refused(copied, caller):
    api, orig, copy, pid = copied
    roots, state = _state_roots(api, pid, copy)
    assert state["offline_roots"] == [MISSING], state
    take = orig / "clips" / "shot1.mp4"
    before = (_tree(orig), _tree(copy))
    for sent in (roots, []):
        answer = _stamp(api, caller, pid, copy, take, sent)
        assert answer.get("reason_code") == "project_rebase_pending", (sent, answer)
        assert answer.get("error") == MESSAGE, answer
        assert not answer.get("stamped"), answer
    assert not _sidecar(api, take).exists()
    assert (_tree(orig), _tree(copy)) == before


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_a_v4_take_published_at_the_old_place_gets_no_sidecar(copied, caller):
    """A take published into orig/output before the copy was made: the backend's own record names that file."""
    api, orig, copy, pid = copied
    roots, _state = _state_roots(api, pid, copy)
    published = orig / "output" / "take-before-copy.mp4"
    shutil.copyfile(orig / "clips" / "shot1.mp4", published)
    before = (_tree(orig), _tree(copy))
    row = SimpleNamespace(provider_job_id="prompt-1", row_contract=4, state="ready")
    with mock.patch.object(api, "_v4_take_file", return_value=(row, published)):
        answer = _stamp(api, caller, pid, copy, published, roots, job_id="studio:" + "5e" * 16)
    assert answer.get("reason_code") == "project_rebase_pending", answer
    assert answer.get("error") == MESSAGE, answer
    assert not _sidecar(api, published).exists()
    assert (_tree(orig), _tree(copy)) == before


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_a_take_in_the_copys_own_output_is_stamped_as_before(copied, caller):
    api, orig, copy, pid = copied
    roots, _state = _state_roots(api, pid, copy)
    take = copy / "output" / "take1.mp4"
    orig_before = _tree(orig)
    answer = _stamp(api, caller, pid, copy, take, roots)
    assert answer.get("stamped") is True, answer
    assert _sidecar(api, take).is_file()
    assert _tree(orig) == orig_before


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_with_every_folder_online_stamping_is_unchanged(_api, tmp_path, caller):
    patches, orig, copy, pid = _layout(_api, tmp_path, offline=False, recent_orig=True)
    try:
        roots, state = _state_roots(_api, pid, copy)
        assert state["offline_roots"] == [], state
        orig_before = _tree(orig)
        answer = _stamp(_api, caller, pid, copy, copy / "clips" / "shot1.mp4", roots)
        assert answer.get("stamped") is True, answer
        refused = _stamp(_api, caller, pid, copy, orig / "clips" / "shot1.mp4", roots)
        assert not refused.get("stamped") and refused.get("reason_code") != "project_rebase_pending", refused
        assert _tree(orig) == orig_before
    finally:
        for patch in reversed(patches):
            patch.stop()
