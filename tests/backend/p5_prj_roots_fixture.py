"""Lane p5-prj: approve folders the way the artist does, for tests that read files through routes.

Since p5-prj the backend decides which folders are approved (Project charter decision 4): a request's
approved_roots only narrow the server's list. Tests that read files of a temporary folder approve it here,
in the server-side Loose-work list (the same file PUT /projects/loose/folders writes), never by a bypass.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any


def approve_folders(api: Any, *folders: str | Path) -> list[str]:
    """Add ``folders`` to the Loose-work approved folders of the current LOCALAPPDATA; returns the list."""
    loose = api._loose_work_folders()
    current = loose.read()["approved_roots"] if loose.exists() else []
    roots = list(dict.fromkeys([*current, *(str(folder) for folder in folders)]))
    loose.write(roots, expected_revision=None)
    return roots


def approve_for_test(case: Any, api: Any, *folders: str | Path) -> list[str]:
    """unittest form: the Loose-work list of this test lives in its own temp folder and approves ``folders``.

    The real resolver still decides (request roots only narrow this list); only the list file's place is the
    test's, so tests never share or leak approvals.
    """
    from unittest import mock

    base = Path(folders[0]) if folders else Path(".")
    loose = api._approved_roots_module.LooseWorkFolders(base / ".p5-prj-loose" / api._approved_roots_module.LOOSE_FILE_NAME)
    loose.write([str(folder) for folder in folders], expected_revision=None)
    patcher = mock.patch.object(api, "_loose_work_folders", return_value=loose)
    patcher.start()
    case.addCleanup(patcher.stop)
    return loose.read()["approved_roots"]
