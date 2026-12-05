"""Lane p13-prj item 1 (PRJ-018): Hermes saves a take into the project's output folder.

An agent tool call runs with ``_FILM_CALLER`` = "hermes". Hermes names the project and, at most, a subset of the
project's folders (often only the output folder it wants to write to, or none). ``_request_roots`` narrows that list
inside the server's list, so the request side of the manifest comparison in ``_v4_destination`` held only the
narrowed folders, while the manifest side held every approved folder: the sets differed and every explicit Hermes
save_to into the project was refused as ``folders_changed`` ("Media folders changed").

A ``save_to`` that names a FILE (the take's own path) is refused with its own code ``save_to_not_folder``, never
"Unknown generation error".
"""
from __future__ import annotations

import asyncio

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _submit(api, env, save_to, roots, crid, basename="harbour.mp4"):  # noqa: F811
    return api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id=crid, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=roots, project_id=env["project"]["project_id"],
        project_ref=api.ProjectReference(project_id=env["project"]["project_id"]),
        save_to=save_to, requested_basename=basename)


def _output(env):  # noqa: F811
    out = env["approved"].parent / "project" / "output"
    out.mkdir(exist_ok=True)
    return out


def _as_hermes(api, fn):
    token = api._FILM_CALLER.set("hermes")
    try:
        return fn()
    finally:
        api._FILM_CALLER.reset(token)


@pytest.mark.parametrize("roots_of", [
    lambda env, out: [str(out)],          # Hermes names only the folder it writes to
    lambda env, out: [],                  # Hermes names no folder: the project's own folders apply
])
def test_hermes_save_to_the_project_output_folder_is_admitted(env, roots_of):  # noqa: F811
    api, out = env["api"], _output(env)
    directory, basename, pid = _as_hermes(api, lambda: api._v4_destination(
        _submit(api, env, str(out), roots_of(env, out), "p13prj-1")))
    assert directory == out.absolute() and basename == "harbour.mp4"
    assert pid == env["project"]["project_id"]


def test_hermes_save_to_an_approved_folder_naming_only_that_folder_is_admitted(env):  # noqa: F811
    api = env["api"]
    _output(env)
    target = env["approved"] / "renders"
    target.mkdir()
    directory, _b, _p = _as_hermes(api, lambda: api._v4_destination(
        _submit(api, env, str(target), [str(env["approved"])], "p13prj-2")))
    assert directory == target.absolute()


def test_hermes_foreign_folder_is_still_refused_by_name(env):  # noqa: F811
    api = env["api"]
    _output(env)
    foreign = env["private"] / "out"
    foreign.mkdir()
    with pytest.raises(api._FolderNotApproved):
        _as_hermes(api, lambda: api._v4_destination(_submit(api, env, str(foreign), [str(env["private"])], "p13prj-3")))
    # Naming no foreign root does not open a foreign save_to either.
    with pytest.raises(ValueError, match="^path is outside approved roots$"):
        _as_hermes(api, lambda: api._v4_destination(_submit(api, env, str(foreign), [], "p13prj-4")))


@pytest.mark.parametrize("existing", [True, False])
def test_a_save_to_that_is_a_file_is_refused_save_to_not_folder(env, existing):  # noqa: F811
    api, out = env["api"], _output(env)
    take = out / "harbour.mp4"
    if existing:
        take.write_bytes(b"\x00" * 16)
    request = _submit(api, env, str(take), [str(out)], f"p13prj-5-{existing}")
    answer = _as_hermes(api, lambda: asyncio.run(_route(api)(request)))
    assert answer.get("reason_code") == "save_to_not_folder", answer
    assert "Unknown generation error" not in str(answer)
    assert answer["error"].endswith("The output must be a folder, not a file")
    assert api.generation.contract.public_reason("save_to_not_folder") == "The output must be a folder, not a file"


def _route(api):
    for route in api.router.routes:
        if getattr(route, "path", None) == "/submit" and "POST" in getattr(route, "methods", ()):
            return route.endpoint
    raise AssertionError("no /submit route")
