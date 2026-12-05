"""Lane p5-prj (HER-012): generation routes take approved folders from the server, never from the request."""
from __future__ import annotations

from tests.backend.test_p5_prj_media_roots import _api, _hermes, env  # noqa: F401 - shared fixture


def test_hermes_submit_naming_a_foreign_folder_is_refused_before_anything_runs(env):  # noqa: F811
    answer = _hermes(env["api"], "continuo_video_submit", {
        "schema": "studio.generation-request/1", "provider_id": "comfyui-local", "target_id": "minimax-h3-t2v",
        "client_request_id": "p5-prj-foreign", "args": {"prompt": "x"},
        "save_to": str(env["private"]), "approved_roots": [str(env["private"])]})
    assert answer["ok"] is False
    assert answer["data"]["reason_code"] == "folder_not_approved"


def test_hermes_recipe_read_and_sound_check_refuse_a_foreign_folder(env):  # noqa: F811
    still = str(env["private"] / "still.png")
    read = _hermes(env["api"], "continuo_recipe_read", {"path": still, "approved_roots": [str(env["private"])]})
    assert read["ok"] is False and read["data"]["reason_code"] == "folder_not_approved"
    check = _hermes(env["api"], "continuo_h3_sound_check", {
        "target_id": "minimax-h3-references-v1", "args": {"duration_seconds": 5}, "approved_roots": [str(env["private"])]})
    assert check["ok"] is False and check["data"]["reason_code"] == "folder_not_approved"


def test_artist_recipe_read_in_a_dropped_folder_is_refused(env):  # noqa: F811
    api = env["api"]
    api._loose_work_folders().write([], expected_revision=None)
    import asyncio
    answer = asyncio.run(api.recipe_read(api.RecipeReadRequest(
        path=str(env["private"] / "still.png"), approved_roots=[str(env["private"])])))
    assert answer["recipe"] is None and answer["reason_code"] == "folder_not_approved"
