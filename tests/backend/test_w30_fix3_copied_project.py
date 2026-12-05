"""Lane w30-fix3 item 2 (P1 BCK-221): a project folder copied by the file system (same project_id) never breaks Image in
the original. The artist copied Sample film 10, opened the copy, then the original: Image said "Project is unavailable"
until Hermes restarted, because the Image/Film root kept one bundle per (project_id, folder identity) and
read_cached_project refused two bundles for one project_id. Reference: Resolve / Premiere keep one open project per
identity; FCP asks on relink. Here: opening a folder whose project_id is already open at another live location closes the
older location's bundle cleanly, so the open one is the one Image reads.
"""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from tests.backend.test_image_film_composition_root import _load_root


def test_open_original_copy_original_keeps_image_readable_in_each() -> None:
    _generation, studio, composition = _load_root()
    with tempfile.TemporaryDirectory() as temporary:
        base = Path(temporary)
        home = base / "hermes-home"
        original, copy = base / "Sample film 10", base / "Sample film 10 copy"
        original.mkdir()
        composition._active_hermes_home = lambda: home
        root = composition.ImageFilmCompositionRoot.open()
        try:
            store = studio.ProjectStore(boundary=studio.PathBoundary(hermes_home=home))
            store.create_project(original, "Sample film 10")
            project_id = store.read_project(original)["project_id"]
            shutil.copytree(original, copy)
            assert store.read_project(copy)["project_id"] == project_id

            first = root.open_project(original, expected_project_id=project_id)
            assert root.read_cached_project(project_id) is not None
            second = root.open_project(copy, expected_project_id=project_id)
            # The copy is the open project now: Image reads it.
            handoff = root.read_cached_project(project_id)
            assert handoff is not None
            assert second is not first
            third = root.open_project(original, expected_project_id=project_id)
            handoff = root.read_cached_project(project_id)
            assert handoff is not None
            assert third is not second
            # And back to the copy once more: still one readable project, never "unavailable".
            root.open_project(copy, expected_project_id=project_id)
            assert root.read_cached_project(project_id) is not None
            # The original's files are untouched by the copy's open (no write on open).
            assert store.read_project(original)["project_id"] == project_id
        finally:
            root.close()
