"""Lane p13c-safe item 2: the Media trim refusal at a copied project's old place names its reason.

p13-prjc made the trim destination refuse (``_confined_output_path`` raises ``_RebasePending``), but the route mapped
every RecipeError to ``{"error": "Media trim failed: ..."}`` with no code (OPEN QUESTION 2 there). Now the route
answers ``{"error": <message>, "reason_code": "project_rebase_pending"}``; ``_folder_refusal`` stays for
``_FolderNotApproved``. Layout as the reviewer's probe10 (orig/ + Explorer copy + Z:/missing offline).
"""
from __future__ import annotations

import asyncio

import pytest

from tests.backend.test_p13c_safe_recipe_stamp import (  # noqa: F401 - the shared fixtures
    MESSAGE,
    _api,
    _state_roots,
    _tree,
    copied,
)


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_a_trim_into_the_old_place_names_project_rebase_pending(copied, caller):
    api, orig, copy, pid = copied
    roots, _state = _state_roots(api, pid, copy)
    before = (_tree(orig), _tree(copy))
    ref = api.ProjectReference(project_id=pid, directory=str(copy))
    for dest in (orig / "clips" / "cr13-trim.mp4", orig / "output" / "cr13-trim.mp4"):
        request = api.MediaTrimRequest(src=str(orig / "clips" / "shot1.mp4"), start=0.0, end=0.2, dest=str(dest),
                                       approved_roots=roots, project_ref=ref)
        token = api._FILM_CALLER.set(caller)
        try:
            answer = asyncio.run(api.media_trim(request))
        finally:
            api._FILM_CALLER.reset(token)
        assert answer == {"error": MESSAGE, "reason_code": "project_rebase_pending"}, (dest, answer)
        assert not dest.exists()
    assert (_tree(orig), _tree(copy)) == before


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_a_trim_into_the_copys_own_output_still_writes(copied, caller):
    api, orig, copy, pid = copied
    roots, _state = _state_roots(api, pid, copy)
    orig_before = _tree(orig)
    dest = copy / "output" / "trim-own.mp4"
    request = api.MediaTrimRequest(src=str(copy / "output" / "take1.mp4"), start=0.0, end=0.2, dest=str(dest),
                                   approved_roots=roots, project_ref=api.ProjectReference(project_id=pid, directory=str(copy)))
    token = api._FILM_CALLER.set(caller)
    try:
        answer = asyncio.run(api.media_trim(request))
    finally:
        api._FILM_CALLER.reset(token)
    assert answer.get("trimmed") is True, answer
    assert dest.is_file()
    assert _tree(orig) == orig_before
