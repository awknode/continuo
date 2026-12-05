"""w21-pkg item 5 (BCK-211): a home whose inherited permission grants Modify (no WRITE_OWNER) can hold private state.

Reference: the review (finding 5): on an NTFS home
owned by the current user but with inherited Modify, ``SetNamedSecurityInfoW(OWNER | DACL | PROTECTED)`` returns 5
(access denied) because writing OWNER needs WRITE_OWNER even when the owner does not change, and project creation
failed (private_state_unavailable). The fix skips only the redundant OWNER write when the inspected owner already
equals the current user; the protected user+SYSTEM DACL and the verification stay exactly.

Both permission layouts, built with icacls on a real directory of this NTFS volume:
* Modify-only (inheritance removed, the user granted Modify, SYSTEM Full): must succeed and verify (RED on 66603d4d);
* Full control (the default LOCALAPPDATA layout): must succeed and verify, as before.
And the call itself: with an owner that is already the user the OWNER bit is not requested; with an owner that cannot
be confirmed it is requested as before.
"""
from __future__ import annotations

import os
import subprocess
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api



@pytest.fixture(scope="module")
def pb():
    api = load_repository_plugin_api()
    return api.studio_core.path_boundary


def _layout(root: Path, grant: str) -> None:
    user = os.environ["USERNAME"]
    run = subprocess.run(["icacls", str(root), "/inheritance:r", "/grant:r", f"{user}:(OI)(CI){grant}",
                          "/grant:r", "*S-1-5-18:(OI)(CI)F"], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr


@pytest.mark.parametrize("grant", ["M", "F"], ids=["inherited-modify", "inherited-full"])
def test_private_acl_applies_and_verifies_on_both_layouts(pb, tmp_path, grant):
    root = tmp_path / "home"
    root.mkdir()
    _layout(root, grant)
    directory, file = root / "private", root / "key.bin"
    directory.mkdir()
    file.write_bytes(b"k")
    assert pb._inspect_private_windows_acl(directory)["owner_sid"] == pb._current_user_sid_string()
    pb._set_private_windows_acl(directory, directory=True)
    pb._set_private_windows_acl(file, directory=False)
    for path in (directory, file):
        snap = pb._inspect_private_windows_acl(path)
        assert pb._verify_private_windows_acl(path) and snap["dacl_protected"], snap
        assert {ace["sid"] for ace in snap["aces"]} == {pb._current_user_sid_string(), "S-1-5-18"}, snap


def _recorded(pb, path, owner_sid):
    calls = []
    real_set, real_inspect = pb._SetNamedSecurityInfoW, pb._inspect_private_windows_acl

    def record(*args):
        calls.append(args[2])
        return real_set(*args)

    def inspect(p):
        snap = real_inspect(p)
        return {**snap, "owner_sid": owner_sid} if owner_sid is not None else snap

    with mock.patch.object(pb, "_SetNamedSecurityInfoW", record), mock.patch.object(pb, "_verify_private_windows_acl", return_value=False) as verify:
        verify.side_effect = [False, True]  # the fast path declines, the final verification accepts
        with mock.patch.object(pb, "_inspect_private_windows_acl", inspect):
            pb._set_private_windows_acl(path, directory=True)
    return calls


def test_owner_is_written_only_when_it_is_not_already_the_user(pb, tmp_path):
    path = tmp_path / "d"
    path.mkdir()
    same = _recorded(pb, path, None)
    assert len(same) == 1 and not same[0] & pb._OWNER_SECURITY_INFORMATION
    assert same[0] & pb._DACL_SECURITY_INFORMATION and same[0] & pb._PROTECTED_DACL_SECURITY_INFORMATION
    other = _recorded(pb, path, "S-1-5-32-544")
    assert len(other) == 1 and other[0] & pb._OWNER_SECURITY_INFORMATION and other[0] & pb._PROTECTED_DACL_SECURITY_INFORMATION
