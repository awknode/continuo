"""Lane p13c-safe item 3: the Image export of a copied project lands under the copy, never at the old place.

Evidence (routes/image/export_1.py ``_image_export_write``): the folder is ``<project>/exports/images`` where
``<project>`` is ``_recent_directory(_recent_project_store_factory(), project_id)`` (:114, :120-121): the Recent entry
of this project id, which the store keeps once per id and replaces on every open, so it is the folder the artist opened
(the copy). It never resolves through an approved root, so it cannot name the original while the re-base is pending,
and the project's own folder always admits under the p13-prjc rule. This test pins that (no product change).
"""
from __future__ import annotations

import pytest

from tests.backend.test_p13c_safe_recipe_stamp import (  # noqa: F401 - the shared fixtures
    _api,
    _state_roots,
    _tree,
    copied,
)


def test_an_export_from_the_copy_lands_under_the_copy_and_the_original_is_unchanged(copied):
    api, orig, copy, pid = copied
    _roots, state = _state_roots(api, pid, copy)
    assert state["offline_roots"] == ["Z:/missing"], state  # the re-base is pending
    entries, _snapshot = api._recent_project_store_factory()._read_entries()
    assert [e["directory"] for e in entries if e["project_id"] == pid] == [str(copy)]
    orig_before = _tree(orig)
    for n in (1, 2):
        relative = api._image_export_write(pid, "harbour.png", b"\x89PNG-pinned")
        assert relative == ("exports/images/harbour.png" if n == 1 else "exports/images/harbour-2.png")
        assert (copy / relative).read_bytes() == b"\x89PNG-pinned"
    assert _tree(orig) == orig_before
    assert not (orig / "exports").exists()
