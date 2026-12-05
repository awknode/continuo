"""Owner after p9-vid (open question 1): a project Video submit with an explicit save_to inside the project.

_request_roots adds the project's own output/ (and media/) folder to the request's roots, so the manifest check in
_v4_destination compared the extended request against the bare manifest and refused every explicit project output
("Media folders changed"), for Hermes and for a legacy outputFolder alike. Both sides now carry the same project
folders; a foreign root still diverges and is refused.
"""
from __future__ import annotations

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _submit(api, env, save_to, roots, crid):  # noqa: F811
    return api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id=crid, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=roots, project_id=env["project"]["project_id"],
        project_ref=api.ProjectReference(project_id=env["project"]["project_id"]),
        save_to=save_to, requested_basename="harbour.mp4")


def _output(env):  # noqa: F811
    out = env["approved"].parent / "project" / "output"
    out.mkdir(exist_ok=True)
    return out


def test_an_explicit_save_to_in_the_project_output_is_admitted_with_the_manifest_roots(env):  # noqa: F811
    api, out = env["api"], _output(env)
    directory, basename, _pid = api._v4_destination(_submit(api, env, str(out), [str(env["approved"])], "p9o-1"))
    assert directory == out.absolute() and basename == "harbour.mp4"


def test_naming_the_output_folder_among_the_roots_is_admitted_too(env):  # noqa: F811
    api, out = env["api"], _output(env)
    directory, _b, _p = api._v4_destination(_submit(api, env, str(out), [str(env["approved"]), str(out)], "p9o-2"))
    assert directory == out.absolute()


def test_a_save_to_in_an_approved_folder_is_admitted_while_output_exists(env):  # noqa: F811
    api = env["api"]
    _output(env)
    target = env["approved"] / "renders"
    target.mkdir()
    directory, _b, _p = api._v4_destination(_submit(api, env, str(target), [str(env["approved"])], "p9o-3"))
    assert directory == target.absolute()


def test_a_foreign_root_still_diverges_from_the_manifest(env):  # noqa: F811
    api = env["api"]
    _output(env)
    foreign = env["private"] / "out"
    foreign.mkdir()
    with pytest.raises(ValueError, match="approved roots do not match the project manifest"):
        api._v4_destination(_submit(api, env, str(foreign), [str(env["private"])], "p9o-4"))
    # A foreign folder next to the project's own is dropped from a project request (p5-prj); its save_to then lies
    # outside every approved root and is refused before any provider work.
    with pytest.raises(ValueError, match="^path is outside approved roots$"):
        api._v4_destination(_submit(api, env, str(foreign), [str(env["approved"]), str(env["private"])], "p9o-5"))
