"""Lane p13-prjb finding 3 (cold review p13-prj Important 3): save_to is confined before any disk access.

Contract (p13-prjb-task.md, 3): Hermes can never make the backend touch a path outside the approved folders. At
f9e08a1c a ``save_to`` with a media suffix (``\\\\host\\share\\take.mp4``) was handed to ``os.path.isdir`` BEFORE the
folder boundary ran, so a crafted request made the backend reach an attacker's share. The boundary now runs first and
``save_to_not_folder`` is a check by name on the confined path. Reference: the boundary's own spelling rule (a network
path is refused by its text, never opened).
"""
from __future__ import annotations

import os
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture
from tests.backend.test_p13_prj_save_to import _as_hermes, _output, _submit

UNC = ["\\\\cr13-attacker\\share\\take.mp4", "//cr13-attacker/share/take.mp4"]


def _call_as(api, caller, fn):
    token = api._FILM_CALLER.set(caller)
    try:
        return fn()
    finally:
        api._FILM_CALLER.reset(token)


class _Spy:
    """Records every os.path.isdir / os.path.exists / os.stat call whose argument names a network path."""

    def __init__(self) -> None:
        self.touched: list[tuple[str, str]] = []
        self._isdir, self._exists, self._stat = os.path.isdir, os.path.exists, os.stat

    def _note(self, name, value) -> bool:
        text = os.fspath(value) if isinstance(value, (str, os.PathLike)) else ""
        if text.startswith(("\\\\", "//")) and not text.startswith("\\\\?\\"):
            self.touched.append((name, text))
            return True
        return False

    def isdir(self, value):
        return False if self._note("isdir", value) else self._isdir(value)

    def exists(self, value):
        return False if self._note("exists", value) else self._exists(value)

    def stat(self, value, *args, **kwargs):
        if self._note("stat", value):
            raise FileNotFoundError(value)
        return self._stat(value, *args, **kwargs)

    def patches(self):
        return [mock.patch("os.path.isdir", self.isdir), mock.patch("os.path.exists", self.exists),
                mock.patch("os.stat", self.stat)]


@pytest.mark.parametrize("caller", ["hermes", "artist"])
@pytest.mark.parametrize("save_to", UNC)
def test_a_network_save_to_is_refused_without_touching_it(env, caller, save_to):  # noqa: F811
    api, out = env["api"], _output(env)
    spy = _Spy()
    request = _submit(api, env, save_to, [str(out)], f"p13prjb-unc-{caller}-{save_to[:2]}")
    patches = spy.patches()
    for patch in patches:
        patch.start()
    try:
        with pytest.raises(ValueError) as caught:
            _call_as(api, caller, lambda: api._v4_destination(request))
    finally:
        for patch in reversed(patches):
            patch.stop()
    # the folder boundary's own refusal (base strength: what a network FOLDER save_to got at f9e08a1c)
    assert str(caught.value) == "path must be an absolute local path", caught.value
    assert spy.touched == [], spy.touched


def test_the_project_output_folder_is_still_admitted(env):  # noqa: F811
    api, out = env["api"], _output(env)
    directory, basename, _pid = _as_hermes(api, lambda: api._v4_destination(
        _submit(api, env, str(out), [str(out)], "p13prjb-out")))
    assert directory == out.absolute() and basename == "harbour.mp4"


@pytest.mark.parametrize("existing", [True, False])
def test_a_file_path_inside_output_is_still_save_to_not_folder(env, existing):  # noqa: F811
    api, out = env["api"], _output(env)
    take = out / "harbour.mp4"
    if existing:
        take.write_bytes(b"\x00" * 16)
    with pytest.raises(ValueError, match="^save_to is not a folder$"):
        _as_hermes(api, lambda: api._v4_destination(_submit(api, env, str(take), [str(out)], f"p13prjb-file-{existing}")))


def test_a_file_name_outside_the_approved_folders_gets_the_folder_refusal(env):  # noqa: F811
    api, out = env["api"], _output(env)
    foreign = Path(env["private"]) / "take.mp4"
    with pytest.raises(ValueError) as caught:
        _as_hermes(api, lambda: api._v4_destination(_submit(api, env, str(foreign), [str(out)], "p13prjb-foreign")))
    assert str(caught.value) != "save_to is not a folder", caught.value
